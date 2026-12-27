import type { Program, Target } from '../gl'
import type { Lens } from '../lens'
import type { Homography } from './matrix'
import type { CaptureFn, LayerBox } from './snapshot'
import type { Blurrable, Chain, LiveBackdrop, MotionLevel, UvRect } from './types'
import { createProgram, createTarget, createTexture, deleteTarget, pollProgram } from '../gl'
import { LAYER_ATTR, SNAP_ATTR } from './attrs'
import { spareTime } from './calm'
import { localMatrix, place, transformList } from './matrix'

/** Elements that libraries and authors mark as animated before they move. */
const MARKED = '[data-aos],[data-lg-live]'
const MAX_LAYERS = 64
/** Largest single layer raster, and what all of them may hold together (RGBA, so 4 bytes each). */
const MAX_LAYER_AREA = 4_000_000
const MAX_TOTAL_AREA = 10_000_000
const MAX_LAYER_EDGE = 4096
/** Layers this close to a lens, in screens, keep their raster, and get one even during a scroll... */
const SCREENS_NEAR = 1
/** ...and at rest the ones up to here are prepared as well, as long as there is memory to spare. */
const SCREENS_AHEAD = 8
/** Frames a layer is still measured after its last sign of motion. */
const HOT_FRAMES = 4
/** Moving elements this close to a lens, in CSS px, are followed at full rate. */
const NEAR_PX = 120

/** Stack level of ordinary flow content: above z-index -1, below everything positioned. */
const FLOW = -0.5

const MOVES = /^(?:transform|translate|rotate|scale|opacity|left|top|right|bottom|margin|inset)/

export const LAYER_VERT = /* glsl */ `#version 300 es
uniform mat3 u_m;     // unit quad -> clip space, homogeneous
uniform vec4 u_uv;    // uv offset, uv size
out vec2 v_uv;
void main() {
  vec2 p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  v_uv = u_uv.xy + p * u_uv.zw;
  vec3 h = u_m * vec3(p, 1.0);
  gl_Position = vec4(h.xy, 0.0, h.z);
}`

export const LAYER_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform float u_alpha;
in vec2 v_uv;
out vec4 o;
void main() {
  o = texture(u_src, v_uv) * u_alpha;
}`

/** [left, top, right, bottom] in container CSS px. */
type Bounds = [number, number, number, number]

interface Layer {
  el: HTMLElement
  id: string
  cs: CSSStyleDeclaration
  parent: Layer | null
  /** Ancestors that aren't layers but still fade or turn this one. */
  ups: CSSStyleDeclaration[]
  /** Ancestors that clip it. */
  clips: Element[]
  /** fixed/sticky: scrolling moves it within the container. */
  pinned: boolean
  hot: number
  // placement, refreshed by measure()
  w: number
  h: number
  m: Homography | null
  linear: DOMMatrix | null
  alpha: number
  bounds: Bounds
  clip: Bounds | null
  key: string
  stamp: number
  // raster
  box: LayerBox | null
  canvas: HTMLCanvasElement | null
  tex: WebGLTexture | null
  area: number
  stale: boolean
  failed: boolean
  /** The still part has been captured without it, so it can be drawn. */
  shown: boolean
}

interface Region extends Blurrable {
  /** The layer this lens is inside of, if any. */
  group: Layer | null
  target: Target | null
  bounds: Bounds
  margin: number
  sig: string | null
}

export interface LiveOptions {
  capture: CaptureFn
  layers?: string
  embedFonts: boolean
  /** Something is ready to be drawn. */
  onChange: () => void
  /** An element that is baked into the still part has started to move. */
  onDiscover: () => void
}

function gap(a: Bounds, b: Bounds): number {
  return Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3])
}

const motionCache = new WeakMap<Animation, boolean>()

/** Does this animation move or fade its target (rather than, say, change its colour)? */
export function movesTarget(a: Animation): boolean {
  let v = motionCache.get(a)
  if (v === undefined) {
    const prop = (a as CSSTransition).transitionProperty
    const props = prop
      ? [prop]
      : (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k))
    v = props.some((p) => MOVES.test(p))
    motionCache.set(a, v)
  }
  return v
}

/** Furthest any shadow in a computed box-shadow reaches past the box, in px (capped). */
export function shadowReach(v: string): number {
  if (!v || v === 'none') return 0
  let max = 0
  for (const one of v.split(/,(?![^(]*\))/)) {
    const [x = 0, y = 0, blur = 0, spread = 0] = (
      one.replace(/\([^)]*\)/g, '').match(/-?[\d.]+px/g) ?? []
    ).map(Number.parseFloat)
    max = Math.max(max, Math.abs(x) + blur + spread, Math.abs(y) + blur + spread)
  }
  return Math.min(80, Math.ceil(max))
}

/**
 * The moving parts of a snapshot. Works like the browser's own compositor: each moving element is
 * rasterised once, at rest, into a texture. While it moves, only its transform, position and
 * opacity are read, and the textures are drawn at those positions on the GPU. No capture happens
 * per frame.
 *
 * Compositing is done per lens, into a texture just large enough for what that lens can see, so
 * the cost follows the size of the glass and not the size of the page.
 */
export class LiveLayers implements LiveBackdrop {
  scale = 1
  private layers: Layer[] = []
  private byEl = new Map<Element, Layer>()
  private regions = new Map<Lens, Region>()
  /** Seen moving, so they get a layer in the next scan. */
  private found = new WeakSet<Element>()
  /** Seen moving while still baked into the snapshot, waiting to come close to a lens. */
  private waiting = new Set<HTMLElement>()
  private trash: WebGLTexture[] = []
  private rect: DOMRectReadOnly | null = null
  private prog: Program | null = null
  private parallel = false
  private pumping = false
  private disposed = false
  private ids = 0
  /** What a raster takes on this device, in ms. Unknown until the first one. */
  private cost = Infinity

  constructor(
    private readonly root: HTMLElement,
    private readonly o: LiveOptions,
  ) {}

  get size(): number {
    return this.layers.length
  }

  get active(): boolean {
    return this.layers.some((l) => l.shown) && !this.prog?.failed
  }

  // ------------------------------------------------------------ finding layers

  /** Decide which elements get their own layer, before the still part is captured without them. */
  async scan(scale: number, full: boolean): Promise<void> {
    this.scale = scale
    const first = !this.layers.some((l) => l.shown)
    const animated = new Set<Element>()
    for (const a of this.root.getAnimations?.({ subtree: true }) ?? []) {
      const e = a.effect as KeyframeEffect | null
      if (e?.target && !e.pseudoElement && movesTarget(a)) animated.add(e.target)
    }
    const picked = new Set<HTMLElement>()
    const stacked: HTMLElement[] = []
    const marked = this.o.layers ? `${MARKED},${this.o.layers}` : MARKED
    const walk = (parent: Element, hidden: boolean) => {
      for (const el of parent.children) {
        if (!(el instanceof HTMLElement) || el.hasAttribute(SNAP_ATTR)) continue
        const cs = getComputedStyle(el)
        if (cs.display === 'none') continue
        const invisible = cs.visibility === 'hidden'
        const moves =
          this.found.has(el) ||
          animated.has(el) ||
          el.matches(marked) ||
          cs.position === 'fixed' ||
          cs.position === 'sticky' ||
          cs.opacity === '0' || // waiting to be revealed
          (invisible && !hidden) ||
          /transform|translate|rotate|scale|opacity/.test(cs.willChange)
        if (moves && picked.size < MAX_LAYERS && el.offsetWidth * el.offsetHeight > 16)
          picked.add(el)
        else if (stackLevel(el) !== FLOW) stacked.push(el)
        walk(el, invisible)
      }
    }
    walk(this.root, false)
    this.addCovering(picked, stacked)

    const next = [...picked].sort(paintOrder)
    const byEl = new Map<Element, Layer>()
    const regrouped: HTMLElement[] = []
    for (const el of next) {
      const known = this.byEl.get(el)
      byEl.set(el, known ?? this.createLayer(el))
      if (!known) regrouped.push(el)
    }
    for (const l of this.layers) {
      if (byEl.has(l.el)) continue
      this.discard(l)
      regrouped.push(l.el)
    }
    this.byEl = byEl
    this.layers = next.map((el) => byEl.get(el)!)
    for (const l of this.layers) this.link(l, full)
    // A layer's raster leaves out the layers inside it, so it is outdated once one of those comes or
    // goes: the element would be drawn twice, or (a reveal that has ended) not at all.
    const outdated = new Set<Layer>()
    for (const el of regrouped) {
      const around = this.enclosing(el.parentElement)
      if (!around) continue
      around.stale = true
      around.failed = false
      outdated.add(around)
    }

    // Replacing a snapshot: have the new layers ready first, so nothing blinks out of the glass.
    if (!first) {
      this.rect = this.root.getBoundingClientRect()
      for (const l of this.layers) this.measure(l)
      for (const l of this.layers) {
        if ((!l.shown || outdated.has(l)) && this.distance(l) < NEAR_PX) await this.raster(l)
      }
    }
  }

  /** The snapshot without the layers is in place, so they can be drawn on top of it. */
  commit(): void {
    for (const l of this.layers) {
      l.shown = true
      l.hot = HOT_FRAMES
    }
  }

  /**
   * A still element that paints over a moving one has to be drawn after it, so it becomes a layer
   * too (browsers do the same and call it overlap promotion). Candidates are positioned or
   * otherwise stacked elements, plus the moving element's neighbours for when it has a z-index
   * below normal content.
   */
  private addCovering(picked: Set<HTMLElement>, stacked: HTMLElement[]): void {
    const rects = new Map<Element, DOMRect>()
    const rectOf = (el: Element) => {
      let r = rects.get(el)
      if (!r) rects.set(el, (r = el.getBoundingClientRect()))
      return r
    }
    const inPicked = (el: Element, over: Element) => {
      for (let p = el.parentElement; p && p !== this.root; p = p.parentElement) {
        if (picked.has(p as HTMLElement) && !p.contains(over)) return true
      }
      return false
    }
    // a Set visits items added while iterating, so promoted elements are checked as well
    for (const el of picked) {
      const r = rectOf(el)
      const near = [...stacked]
      if (stackLevel(el) < 0) {
        for (let a: Element = el; a !== this.root && a.parentElement; a = a.parentElement)
          near.push(...Array.from(a.parentElement.children).filter((s) => s instanceof HTMLElement))
      }
      for (const s of near) {
        if (picked.size >= MAX_LAYERS) return
        if (picked.has(s) || s.hasAttribute(SNAP_ATTR)) continue
        const q = rectOf(s)
        if (
          q.width &&
          q.height &&
          q.left < r.right &&
          q.right > r.left &&
          q.top < r.bottom &&
          q.bottom > r.top &&
          !s.contains(el) &&
          !el.contains(s) &&
          paintOrder(el, s) < 0 &&
          !inPicked(s, el)
        ) {
          picked.add(s)
        }
      }
    }
  }

  private createLayer(el: HTMLElement): Layer {
    const id = String(++this.ids)
    el.setAttribute(LAYER_ATTR, id)
    return {
      el,
      id,
      cs: getComputedStyle(el),
      parent: null,
      ups: [],
      clips: [],
      pinned: false,
      hot: HOT_FRAMES,
      w: 0,
      h: 0,
      m: null,
      linear: null,
      alpha: 0,
      bounds: [0, 0, 0, 0],
      clip: null,
      key: '',
      stamp: 0,
      box: null,
      canvas: null,
      tex: null,
      area: 0,
      stale: true,
      failed: false,
      shown: false,
    }
  }

  /** Refresh what a layer inherits from its ancestors. */
  private link(l: Layer, full: boolean): void {
    l.parent = null
    l.ups = []
    l.clips = []
    l.hot = HOT_FRAMES
    const { position } = l.cs
    l.pinned = position === 'fixed' || position === 'sticky'
    for (let a = l.el.parentElement; a && a !== this.root; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (position !== 'fixed' && cs.overflow !== 'visible') l.clips.push(a)
      if (l.parent) continue
      const up = this.byEl.get(a)
      if (up) l.parent = up
      else if (cs.opacity !== '1' || localMatrix(cs)) l.ups.push(cs)
    }
    for (let p = l.parent; p; p = p.parent) l.pinned ||= p.pinned
    if (full) {
      l.stale = true
      l.failed = false
    }
  }

  private discard(l: Layer): void {
    l.el.removeAttribute(LAYER_ATTR)
    if (l.tex) this.trash.push(l.tex)
  }

  // ------------------------------------------------------------ following motion

  touch(el: Element, a?: Animation): MotionLevel {
    if (el.contains(this.root)) {
      // everything moves together; only a layout change can shift the layers within the backdrop
      if (!a) {
        for (const l of this.layers) l.hot = HOT_FRAMES
      }
      return 0
    }
    if (!(el instanceof HTMLElement) || !this.root.contains(el) || el.closest(`[${SNAP_ATTR}]`))
      return 0
    let level: MotionLevel = 0
    for (const l of this.layers) {
      if (!el.contains(l.el)) continue
      l.hot = HOT_FRAMES
      if (level < 2) {
        level = this.distance(l) < NEAR_PX ? 2 : 1
      }
    }
    if (this.byEl.has(el) || this.found.has(el)) return level
    const s = el.style
    if (a ? movesTarget(a) : s.transform || s.translate || s.rotate || s.scale || s.opacity) {
      this.waiting.add(el)
      return level || 1
    }
    return level
  }

  /** Re-read the layers that may have moved. Runs in the layout-read phase of a frame. */
  sync(rect: DOMRectReadOnly): void {
    this.rect = rect
    for (const l of this.layers) {
      if (l.hot || l.pinned) {
        this.measure(l)
        if (l.hot) l.hot--
      }
    }
    if (this.waiting.size) this.checkWaiting(rect)
    this.pump()
  }

  private checkWaiting(rect: DOMRectReadOnly): void {
    let any = false
    for (const el of this.waiting) {
      if (!el.isConnected) {
        this.waiting.delete(el)
        continue
      }
      const r = el.getBoundingClientRect()
      if (
        this.nearest([
          r.left - rect.left,
          r.top - rect.top,
          r.right - rect.left,
          r.bottom - rect.top,
        ]) >
        innerHeight / 2
      ) {
        continue
      }
      this.waiting.delete(el)
      this.found.add(el)
      // items of one list tend to animate alike; one new snapshot then covers all of them
      if (el.className) {
        for (const s of el.parentElement?.children ?? []) {
          if (s.className === el.className) this.found.add(s)
        }
      }
      any = true
    }
    if (any) this.o.onDiscover()
  }

  private measure(l: Layer): void {
    const { el, cs } = l
    const root = this.rect!
    const r = el.getBoundingClientRect()
    const x = r.left - root.left
    const y = r.top - root.top
    l.w = el.offsetWidth
    l.h = el.offsetHeight
    l.alpha = cs.visibility === 'visible' ? Number(cs.opacity) * (l.parent?.alpha ?? 1) : 0
    // ancestors' rotation and scale; their translation is already in the rect
    let up = l.parent?.linear ?? null
    for (let i = l.ups.length - 1; i >= 0; i--) {
      l.alpha *= Number(l.ups[i]!.opacity)
      const m = localMatrix(l.ups[i]!)
      if (m) up = up?.multiply(m) ?? m
    }
    const own = localMatrix(cs)
    const m = own && up ? up.multiply(own) : (own ?? up)
    l.linear = m && new DOMMatrix([m.a, m.b, m.c, m.d, 0, 0])
    const placed = place(
      l.w,
      l.h,
      {
        x,
        y,
        width: r.width,
        height: r.height,
      },
      m,
    )
    l.m = placed?.m ?? null
    if (!placed || (placed.back && cs.backfaceVisibility === 'hidden')) l.alpha = 0

    l.clip = null
    for (const c of l.clips) {
      const q = c.getBoundingClientRect()
      const b: Bounds = [
        q.left - root.left,
        q.top - root.top,
        q.right - root.left,
        q.bottom - root.top,
      ]
      l.clip = l.clip
        ? [
            Math.max(l.clip[0], b[0]),
            Math.max(l.clip[1], b[1]),
            Math.min(l.clip[2], b[2]),
            Math.min(l.clip[3], b[3]),
          ]
        : b
    }
    // the raster can reach past the border box (shadows, overflowing content)
    const sx = r.width / (l.w || 1)
    const sy = r.height / (l.h || 1)
    const b = l.box
    const left = Math.max(0, -(b?.x ?? 0)) * sx
    const top = Math.max(0, -(b?.y ?? 0)) * sy
    l.bounds = [
      x - left,
      y - top,
      x + r.width + (b ? Math.max(0, b.x + b.width - l.w) * sx : 0),
      y + r.height + (b ? Math.max(0, b.y + b.height - l.h) * sy : 0),
    ]
    const key = `${l.m?.map((v) => v.toFixed(4))}|${l.alpha.toFixed(3)}|${l.clip}`
    if (key !== l.key) {
      l.key = key
      l.stamp++
    }
  }

  /** Distance from the closest lens on screen, in CSS px. Zero or less when behind it. */
  private nearest(b: Bounds): number {
    let min = Infinity
    for (const [lens, r] of this.regions) {
      if (lens.visible) min = Math.min(min, gap(b, r.bounds))
    }
    return min
  }

  private distance(l: Layer): number {
    return this.nearest(l.bounds)
  }

  // ------------------------------------------------------------ rasterising

  /** The innermost layer that `node` is painted into, if any. */
  private enclosing(node: Node | null): Layer | null {
    for (let n = node; n && n !== this.root; n = n.parentNode) {
      const l = this.byEl.get(n as Element)
      if (l) return l
    }
    return null
  }

  /** `node` was repainted. True if a layer covers it, so the still part is unaffected. */
  restale(node: Node): boolean {
    const l = this.enclosing(node)
    if (!l) return false
    l.stale = true
    l.failed = false
    this.pump()
    return true
  }

  private totalArea(): number {
    return this.layers.reduce((n, l) => n + l.area, 0)
  }

  /** Closest layer to a lens that still needs a raster. */
  private nextRaster(near = this.totalArea() > MAX_TOTAL_AREA * 0.7): Layer | null {
    let best: Layer | null = null
    let min = innerHeight * (near ? SCREENS_NEAR : SCREENS_AHEAD)
    for (const l of this.layers) {
      if (!l.stale || l.failed || !l.m) continue
      const d = this.distance(l)
      if (d < min) {
        min = d
        best = l
      }
    }
    return best
  }

  /** Rasterise what is needed, one layer per idle period, so that no frame is held up for long. */
  private async pump(): Promise<void> {
    if (this.pumping || !this.nextRaster()) return
    this.pumping = true
    for (;;) {
      await spareTime(this.cost, () => this.disposed || !!this.nextRaster(true))
      const l = !this.disposed && this.nextRaster()
      if (!l) break
      await this.raster(l)
      this.o.onChange()
    }
    this.pumping = false
  }

  private async raster(l: Layer): Promise<void> {
    const { el, cs } = l
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (!w || !h || !l.stale) return
    l.stale = false
    const open = cs.overflow === 'visible'
    const reach = Math.max(
      shadowReach(cs.boxShadow),
      open
        ? 16 // shadows of the children
        : 0,
    )
    const layer: LayerBox = {
      x: -reach,
      y: -reach,
      width: (open ? Math.max(w, el.scrollWidth) : w) + reach * 2,
      height: (open ? Math.max(h, el.scrollHeight) : h) + reach * 2,
    }
    const t0 = performance.now()
    try {
      const shot = await this.o.capture(el, {
        scale: Math.min(
          this.scale,
          MAX_LAYER_EDGE / Math.max(layer.width, layer.height),
          Math.sqrt(MAX_LAYER_AREA / (layer.width * layer.height)),
        ),
        exclude: `[${SNAP_ATTR}],[${LAYER_ATTR}="${l.id}"] [${LAYER_ATTR}]`,
        backgroundColor: null,
        embedFonts: this.o.embedFonts,
        layer,
      })
      if (this.disposed) return
      const took = performance.now() - t0
      this.cost = this.cost === Infinity ? took : (this.cost + took) / 2
      const { canvas, box } =
        'canvas' in shot
          ? shot
          : {
              canvas: shot,
              box: { x: 0, y: 0, width: w, height: h },
            }
      l.canvas = canvas
      l.box = box
      l.area = canvas.width * canvas.height
      l.hot = HOT_FRAMES
      l.stamp++
      this.evict()
    } catch {
      l.failed = true // only this element is missing from the glass
    }
  }

  /** Over budget: forget rasters that are far from every lens. They come back when needed. */
  private evict(): void {
    let total = this.totalArea()
    for (const l of this.layers) {
      if (total <= MAX_TOTAL_AREA) return
      if (!l.area || this.distance(l) <= innerHeight * SCREENS_NEAR) continue
      total -= l.area
      this.forget(l)
    }
  }

  private forget(l: Layer): void {
    if (l.tex) this.trash.push(l.tex)
    l.tex = l.canvas = null
    l.area = 0
    l.stale = true
    l.stamp++
  }

  // ------------------------------------------------------------ drawing

  private region(lens: Lens): Region {
    let r = this.regions.get(lens)
    if (!r) {
      r = {
        tex: null,
        w: 0,
        h: 0,
        chains: new Map<string, Chain>(),
        target: null,
        group: null,
        bounds: [0, 0, 0, 0],
        margin: 60,
        sig: null,
      }
      this.regions.set(lens, r)
    }
    r.group = null
    for (const l of this.layers) {
      // layers are in paint order, so the last match is the innermost
      if (l.el.contains(lens.canvas)) r.group = l
    }
    if (lens.rect && this.rect) {
      const x = lens.rect.left - this.rect.left
      const y = lens.rect.top - this.rect.top
      r.bounds = [
        x - r.margin,
        y - r.margin,
        x + lens.rect.width + r.margin,
        y + lens.rect.height + r.margin,
      ]
    }
    return r
  }

  private behind(r: Region): Layer[] {
    return this.layers.filter(
      (l) =>
        l.shown && l.m && l.alpha > 0.002 && (l.tex || l.canvas) && gap(l.bounds, r.bounds) < 0,
    )
  }

  /**
   * The browser already fades a lens together with the element it sits in. So the lens has to see
   * that element, and whatever it is made of, at full strength, or it would fade twice.
   */
  private alphaFor(l: Layer, group: Layer | null): number {
    return group && (l.el.contains(group.el) || group.el.contains(l.el))
      ? Math.min(1, l.alpha / group.alpha)
      : l.alpha
  }

  changed(lens: Lens): boolean {
    if (!this.active) return false
    const r = this.region(lens)
    return signature(this.behind(r)) !== r.sig
  }

  compose(
    gl: WebGL2RenderingContext,
    lens: Lens,
    base: WebGLTexture,
    passes: number,
    margin: number,
  ): { src: Blurrable; uv: UvRect } | null {
    if (!this.prog) {
      this.parallel = !!gl.getExtension('KHR_parallel_shader_compile')
      this.prog = createProgram(gl, LAYER_VERT, LAYER_FRAG, this.parallel)
    }
    const p = this.prog
    if (!p || !pollProgram(gl, p, this.parallel) || p.failed || !this.rect) return null
    for (const t of this.trash) gl.deleteTexture(t)
    this.trash = []

    this.region(lens).margin = Math.ceil(margin)
    const r = this.region(lens)
    const k = this.scale
    // Texels sit on a grid fixed to the page, not to the lens, so a moving lens doesn't shimmer.
    const cell = 1 << passes
    const x0 = Math.floor((r.bounds[0] * k) / cell) * cell
    const y0 = Math.floor((r.bounds[1] * k) / cell) * cell
    const needW = (Math.ceil(((r.bounds[2] - r.bounds[0]) * k) / cell) + 1) * cell
    const needH = (Math.ceil(((r.bounds[3] - r.bounds[1]) * k) / cell) + 1) * cell
    const fits = (have: number, need: number) =>
      have >= need && have <= need * 2 && have % cell === 0
    if (!r.target || !fits(r.w, needW) || !fits(r.h, needH)) {
      this.freeRegion(gl, r)
      r.target = createTarget(gl, needW, needH)
      if (!r.target) return null
      r.tex = r.target.tex
      r.w = needW
      r.h = needH
    }
    const { w, h } = r

    const behind = this.behind(r)
    for (const l of behind) this.upload(gl, l)

    gl.bindFramebuffer(gl.FRAMEBUFFER, r.target.fbo)
    gl.viewport(0, 0, w, h)
    gl.useProgram(p.prog)
    gl.activeTexture(gl.TEXTURE0)
    const u = p.uniforms
    gl.uniform1i(u.u_src!, 0)

    const pageW = this.rect.width * k
    const pageH = this.rect.height * k
    gl.bindTexture(gl.TEXTURE_2D, base)
    gl.uniformMatrix3fv(u.u_m!, false, [2, 0, 0, 0, 2, 0, -1, -1, 1])
    gl.uniform4f(u.u_uv!, x0 / pageW, y0 / pageH, w / pageW, h / pageH)
    gl.uniform1f(u.u_alpha!, 1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    if (behind.length) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniform4f(u.u_uv!, 0, 0, 1, 1)
      for (const l of behind) {
        if (!l.tex) continue
        if (l.clip) {
          const [cl, ct, cr, cb] = l.clip
          const sx = Math.round(cl * k) - x0
          const sy = Math.round(ct * k) - y0
          gl.enable(gl.SCISSOR_TEST)
          gl.scissor(
            sx,
            sy,
            Math.max(0, Math.round(cr * k) - x0 - sx),
            Math.max(0, Math.round(cb * k) - y0 - sy),
          )
        }
        gl.bindTexture(gl.TEXTURE_2D, l.tex)
        gl.uniformMatrix3fv(
          u.u_m!,
          false,
          clipMatrix(l.m!, l.box!, (2 * k) / w, (2 * k) / h, (-2 * x0) / w - 1, (-2 * y0) / h - 1),
        )
        gl.uniform1f(u.u_alpha!, this.alphaFor(l, r.group))
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.disable(gl.SCISSOR_TEST)
      }
      gl.disable(gl.BLEND)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    for (const c of r.chains.values()) c.valid = false
    r.sig = signature(behind)
    const x = r.bounds[0] + r.margin
    const y = r.bounds[1] + r.margin
    return {
      src: r,
      uv: [
        (x * k - x0) / w,
        (y * k - y0) / h,
        ((r.bounds[2] - r.margin - x) * k) / w,
        ((r.bounds[3] - r.margin - y) * k) / h,
      ],
    }
  }

  private upload(gl: WebGL2RenderingContext, l: Layer): void {
    if (!l.canvas) return
    l.tex ??= createTexture(gl)
    gl.bindTexture(gl.TEXTURE_2D, l.tex)
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, l.canvas)
    } catch {
      this.forget(l)
      l.failed = true
    }
    l.canvas = null // the pixels live on the GPU now
  }

  // ------------------------------------------------------------ cleanup

  private freeRegion(gl: WebGL2RenderingContext | null, r: Region): void {
    if (gl) {
      if (r.target) deleteTarget(gl, r.target)
      for (const c of r.chains.values()) c.levels.forEach((t) => deleteTarget(gl, t))
    }
    r.target = r.tex = null
    r.chains.clear()
    r.sig = null
  }

  drop(gl: WebGL2RenderingContext | null, lens: Lens): void {
    const r = this.regions.get(lens)
    if (r) this.freeRegion(gl, r)
    this.regions.delete(lens)
  }

  release(gl: WebGL2RenderingContext | null): void {
    for (const r of this.regions.values()) this.freeRegion(gl, r)
    for (const l of this.layers) {
      if (l.tex) this.forget(l)
    }
    if (gl) {
      for (const t of this.trash) gl.deleteTexture(t)
      gl.deleteProgram(this.prog?.prog ?? null)
    }
    this.trash = []
    this.prog = null
  }

  dispose(): void {
    this.disposed = true
    for (const l of this.layers) l.el.removeAttribute(LAYER_ATTR)
    this.layers = []
    this.byEl.clear()
    this.waiting.clear()
  }
}

function signature(layers: Layer[]): string {
  return layers.map((l) => `${l.id}:${l.stamp}`).join()
}

/** Column-major mat3 taking the unit quad over `box` to clip space: x' = ax·X + bx, y' = ay·Y + by. */
export function clipMatrix(
  m: Homography,
  box: LayerBox,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number[] {
  const out: number[] = []
  const cols: Array<[number, number, number]> = [
    [box.width, 0, 0],
    [0, box.height, 0],
    [box.x, box.y, 1],
  ]
  for (const [x, y, z] of cols) {
    const X = m[0] * x + m[1] * y + m[2] * z
    const Y = m[3] * x + m[4] * y + m[5] * z
    const W = m[6] * x + m[7] * y + m[8] * z
    out.push(ax * X + bx * W, ay * Y + by * W, W)
  }
  return out
}

/**
 * Where an element paints among its siblings: its z-index if that applies, 0 for other positioned
 * or stacking elements, and just below 0 for ordinary flow content.
 */
function stackLevel(el: Element): number {
  const cs = getComputedStyle(el)
  const positioned = !!cs.position && cs.position !== 'static'
  const z = Number.parseInt(cs.zIndex)
  if (
    !Number.isNaN(z) &&
    (positioned || /flex|grid/.test(getComputedStyle(el.parentElement!).display))
  )
    return z
  const set = (v: string) => !!v && v !== 'none'
  return positioned ||
    cs.opacity.startsWith('0') ||
    set(cs.filter) ||
    set(cs.translate) ||
    /transform|opacity/.test(cs.willChange) ||
    transformList(cs)
    ? 0
    : FLOW
}

function domOrder(a: Element, b: Element): number {
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

/** Paint order of any two elements, judged at the level where their ancestors split. */
export function paintOrder(a: Element, b: Element): number {
  if (a.contains(b)) return -1
  if (b.contains(a)) return 1
  let common = a.parentElement
  while (common && !common.contains(b)) common = common.parentElement
  // the outermost element that takes part in stacking decides for everything inside it
  const level = (el: Element) => {
    let out = FLOW
    for (let e: Element | null = el; e && e !== common; e = e.parentElement) {
      const s = stackLevel(e)
      if (s !== FLOW) out = s
    }
    return out
  }
  return level(a) - level(b) || domOrder(a, b)
}
