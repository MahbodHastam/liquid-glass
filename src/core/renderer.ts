import type { BackdropSource, Blurrable, Chain, MotionLevel, UvRect } from './backdrop/types'
import type { Program, Target } from './gl'
import type { LensOptions } from './lens'
import type { MotionTracker } from './motion'
import type { MotionPolicy, UserPreferences } from './preferences'
import type { QualitySetting, QualityTier, TierSettings } from './quality'
import type { GlassFeatures } from './shaders'
import { createProgram, createTarget, createTexture, deleteTarget, pollProgram } from './gl'
import { Lens } from './lens'
import { trackMotion } from './motion'
import { blurPlan, NO_MODIFIERS, toShaderParams } from './params'
import {
  DEFAULT_PREFERENCES,
  motionPolicy,
  preferences,
  REDUCED_MOTION_REFRACTION_SCALE,
} from './preferences'
import { AdaptiveQuality, initialTier, readDeviceHints, TIERS } from './quality'
import { Scheduler } from './scheduler'
import { BLUR_DOWN_FRAG, BLUR_UP_FRAG, FULLSCREEN_VERT, GLASS_FRAG, glassFragHead } from './shaders'
import clear from '../variants/clear'

export interface RendererConfig {
  /** Upper bound on canvas device-pixel ratio. Default 1.5. */
  maxDpr: number
  /** Default quality for lenses that don't set one. Default 'auto'. */
  quality: QualitySetting
  /**
   * How pixels reach each lens canvas. 'auto'/'bitmap': OffscreenCanvas transferToImageBitmap
   * → bitmaprenderer (zero-copy) where supported. 'copy': drawImage into a 2D canvas, which can
   * force a GPU readback per draw. See docs/perf.md.
   */
  present?: 'auto' | 'bitmap' | 'copy'
}

export interface RendererStats {
  rafRequests: number
  frames: number
  draws: number
  uploads: number
  blurPasses: number
  /** Taps per pixel of the most recent glass draw. */
  tapsPerPixel: number
  /** Main-thread ms spent inside frames (CPU side, incl. any readback stalls). */
  cpuMs: number
}

interface SourceState extends Blurrable {
  hasPixels: boolean
  pending: boolean
  lenses: Set<Lens>
  unsub: () => void
}

/** Frames to keep measuring after the last sign of motion, so the resting position is never missed. */
const SETTLE_FRAMES = 3
/** Longest smear, and the shortest one worth drawing, in CSS px. */
const SMEAR_MAX = 64
const SMEAR_MIN = 3
/** Longest step of a reveal, in ms. Pages are busy while they load, and a stall must not skip it. */
const REVEAL_STEP_MS = 50
/** How often to look at motion that is not behind any lens, in ms. */
const FAR_POLL_MS = 100

const config: RendererConfig = { maxDpr: 1.5, quality: 'auto', present: 'auto' }

/** Set global renderer defaults (used by the Vue plugin / Nuxt module). Undefined values are skipped. */
export function configureRenderer(c: Partial<RendererConfig>): void {
  Object.assign(config, Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)))
}

let instance: Renderer | null = null

/** The page-wide shared renderer (created lazily). Browser only. */
export function getRenderer(): Renderer {
  instance ??= new Renderer(config)
  return instance
}

/** For tests/devtools: the live renderer, if any. */
export function peekRenderer(): Renderer | null {
  return instance
}

/**
 * One WebGL2 context for the whole page. Off-DOM canvas; each lens owns a visible 2D canvas
 * that receives its pixels via drawImage only when that lens changed.
 */
export class Renderer {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly present: 'bitmap' | 'copy'
  gl: WebGL2RenderingContext | null = null
  failed = false
  lost = false
  autoTier: QualityTier
  stats: RendererStats = {
    rafRequests: 0,
    frames: 0,
    draws: 0,
    uploads: 0,
    blurPasses: 0,
    tapsPerPixel: 0,
    cpuMs: 0,
  }

  private lenses = new Set<Lens>()
  private sources = new Map<BackdropSource, SourceState>()
  private scheduler: Scheduler
  private adaptive: AdaptiveQuality
  private prefs: UserPreferences = { ...DEFAULT_PREFERENCES }
  private parallel = false
  private down: Program | null = null
  private up: Program | null = null
  private glass = new Map<string, Program>()
  private vao: WebGLVertexArrayObject | null = null
  private cleanups: Array<() => void> = []
  private ro: ResizeObserver | null = null
  private io: IntersectionObserver | null = null
  private dpr = 1
  private disposed = false
  private motion: MotionTracker | null = null
  /** Frames left in which every lens is measured. */
  private settle = 0
  /** The page scrolled since the last frame. */
  private scrolled = false

  constructor(readonly config: RendererConfig) {
    this.scheduler = new Scheduler((now, dt) => this.frame(now, dt))
    this.autoTier = initialTier(readDeviceHints())
    this.adaptive = new AdaptiveQuality(this.autoTier, undefined, undefined, (t) => {
      this.autoTier = t
      for (const l of this.lenses) {
        if (l.quality === 'auto') {
          l.sizeDirty = true
          this.evaluate(l)
        }
      }
    })
    const canBitmap =
      typeof OffscreenCanvas !== 'undefined' &&
      typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function' &&
      typeof OffscreenCanvas.prototype.addEventListener === 'function'
    this.present = config.present === 'copy' || !canBitmap ? 'copy' : 'bitmap'
    this.canvas =
      this.present === 'bitmap' ? new OffscreenCanvas(256, 256) : document.createElement('canvas')
    this.canvas.width = 256
    this.canvas.height = 256
    this.initContext()
    if (this.gl)
      this.motion = trackMotion(
        (el, a) => this.touch(el, a),
        (level) => this.wake(level),
      )
    this.listen()
  }

  private initContext(): void {
    const gl = (this.canvas as HTMLCanvasElement).getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
    })
    if (!gl) {
      this.failed = true
      return
    }
    this.gl = gl
    this.buildResources()
  }

  private buildResources(): void {
    const gl = this.gl!
    // extensions must be re-enabled after a context restore
    this.parallel = !!gl.getExtension('KHR_parallel_shader_compile')
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    this.down = createProgram(gl, FULLSCREEN_VERT, BLUR_DOWN_FRAG, this.parallel)
    this.up = createProgram(gl, FULLSCREEN_VERT, BLUR_UP_FRAG, this.parallel)
  }

  private listen(): void {
    const on = <K extends string>(
      t: EventTarget,
      type: K,
      fn: EventListener,
      opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn, opts)
      this.cleanups.push(() => t.removeEventListener(type, fn, opts))
    }

    on(this.canvas, 'webglcontextlost', (e) => {
      e.preventDefault()
      this.lost = true
      this.glass.clear()
      this.down = this.up = null
      for (const [src, s] of this.sources) {
        s.tex = null
        s.chains.clear()
        s.hasPixels = false
        src.live?.release(null)
      }
      for (const l of this.lenses) this.evaluate(l)
    })
    on(this.canvas, 'webglcontextrestored', () => {
      this.lost = false
      this.buildResources()
      for (const s of this.sources.values()) s.pending = true
      for (const l of this.lenses) {
        l.ready = false
        l.dirty = true
        this.evaluate(l)
      }
      this.request()
    })

    const remeasure = () => {
      this.touch(document.documentElement)
      this.settle ||= 1
      this.request()
    }
    // capture: catches scrolling in any nested scroller too
    on(
      window,
      'scroll',
      (e) => {
        // reveal-on-scroll libraries start animating just after the scroll frame
        this.settle = SETTLE_FRAMES
        this.scrolled = true
        if (e.target instanceof Element) this.touch(e.target)
        this.request()
      },
      { passive: true, capture: true },
    )
    on(window, 'resize', remeasure, { passive: true })
    on(document, 'visibilitychange', () => {
      if (document.hidden) this.scheduler.pause()
      else this.scheduler.resume()
    })

    // device-pixel-ratio changes (zoom, moving windows between screens)
    let unDpr = () => {}
    const watchDpr = () => {
      this.dpr = window.devicePixelRatio || 1
      const mql = window.matchMedia(`(resolution: ${this.dpr}dppx)`)
      const onChange = () => {
        unDpr()
        watchDpr()
        for (const l of this.lenses) l.sizeDirty = true
        this.request()
      }
      mql.addEventListener('change', onChange, { once: true })
      unDpr = () => mql.removeEventListener('change', onChange)
    }
    if (typeof window.matchMedia === 'function') watchDpr()
    this.cleanups.push(() => unDpr())

    this.cleanups.push(
      preferences.subscribe((p) => {
        this.prefs = p
        for (const l of this.lenses) this.evaluate(l)
      }),
    )

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((entries) => {
        for (const e of entries) {
          const lens = this.byCanvas(e.target)
          // the page changed height: something above a lens may have pushed it
          if (!lens) remeasure()
          const box = e.contentBoxSize?.[0]
          if (lens)
            lens.resize(
              box ? box.inlineSize : e.contentRect.width,
              box ? box.blockSize : e.contentRect.height,
            )
        }
      })
      this.ro.observe(document.body)
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            const lens = this.byCanvas(e.target)
            if (!lens) continue
            lens.visible = e.isIntersecting
            if (lens.visible) {
              lens.needsMeasure = true
              this.request()
            }
          }
        },
        { rootMargin: '64px' },
      )
    }
  }

  private wake(level: MotionLevel): void {
    if (level === 2) {
      this.settle = SETTLE_FRAMES
      this.request()
    } else if (level) {
      // nothing on screen changes yet, so only check now and then whether it has come closer
      this.settle ||= 1
      this.scheduler.later(FAR_POLL_MS)
    }
  }

  /** `el` may have moved: a lens, something around one, or something behind one. */
  private touch(el: Element, a?: Animation): MotionLevel {
    let level: MotionLevel = 0
    for (const l of this.lenses) {
      if (l.visible && el !== l.canvas && el.contains(l.canvas)) level = 2
    }
    for (const src of this.sources.keys())
      level = Math.max(level, src.touch?.(el, a) ?? 0) as MotionLevel
    return level
  }

  private byCanvas(el: Element): Lens | undefined {
    return [...this.lenses].find((l) => l.canvas === el)
  }

  /** Tear down everything. Called automatically when the last lens is removed. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.scheduler.dispose()
    this.motion?.dispose()
    for (const c of this.cleanups) c()
    this.cleanups = []
    this.ro?.disconnect()
    this.io?.disconnect()
    for (const [src, s] of this.sources) {
      s.unsub()
      src.live?.release(null)
    }
    this.sources.clear()
    const gl = this.gl
    if (gl && !gl.isContextLost()) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    this.gl = null
    if (instance === this) instance = null
  }

  get lensCount(): number {
    return this.lenses.size
  }

  addLens(o: LensOptions): Lens {
    const lens = new Lens(this, o)
    this.lenses.add(lens)
    lens.ctx =
      this.present === 'bitmap'
        ? lens.canvas.getContext('bitmaprenderer')
        : lens.canvas.getContext('2d')
    this.ro?.observe(lens.canvas)
    this.io?.observe(lens.canvas)
    if (lens.source) this.attachSource(lens, lens.source)
    this.evaluate(lens)
    this.request()
    return lens
  }

  /** @internal */
  removeLens(lens: Lens): void {
    if (!this.lenses.delete(lens)) return
    this.ro?.unobserve(lens.canvas)
    this.io?.unobserve(lens.canvas)
    if (lens.source) this.detachSource(lens, lens.source)
    if (this.lenses.size === 0) this.dispose()
  }

  /** @internal */
  onLensSourceChange(lens: Lens, prev: BackdropSource | null): void {
    if (prev) this.detachSource(lens, prev)
    if (lens.source) this.attachSource(lens, lens.source)
    lens.needsMeasure = true
    lens.dirty = true
    this.evaluate(lens)
    this.request()
  }

  private attachSource(lens: Lens, src: BackdropSource): void {
    let s = this.sources.get(src)
    if (!s) {
      const state: SourceState = {
        tex: null,
        w: 0,
        h: 0,
        hasPixels: false,
        pending: true,
        chains: new Map(),
        lenses: new Set(),
        unsub: () => {},
      }
      state.unsub = src.subscribe(() => {
        state.pending = true
        for (const l of state.lenses) {
          l.needsMeasure = true
          if (src.failure) this.evaluate(l)
        }
        this.request()
      })
      this.sources.set(src, state)
      s = state
    }
    s.lenses.add(lens)
  }

  private detachSource(lens: Lens, src: BackdropSource): void {
    const s = this.sources.get(src)
    if (!s) return
    s.lenses.delete(lens)
    const gl = this.lost ? null : this.gl
    src.live?.drop(gl, lens)
    if (s.lenses.size) return
    s.unsub()
    src.live?.release(gl)
    if (gl) {
      gl.deleteTexture(s.tex)
      for (const c of s.chains.values()) c.levels.forEach((t) => deleteTarget(gl, t))
    }
    this.sources.delete(src)
  }

  policyFor(lens: Lens): MotionPolicy {
    return motionPolicy(this.prefs, lens.reducedMotion)
  }

  /** Recompute whether a lens renders with WebGL or falls back, and notify on change. */
  evaluate(lens: Lens): void {
    const policy = this.policyFor(lens)
    const reason = this.failed
      ? 'no-webgl2'
      : this.lost
        ? 'context-lost'
        : (policy.fallback ??
          (lens.tier === 'off' ? 'quality-off' : !lens.source ? 'no-source' : lens.source.failure))
    if (reason) {
      lens.ready = false
      lens.setStatus({ webgl: false, reason })
      return
    }
    // eligible: status flips to webgl only after the first successful present
    if (lens.status.reason) {
      lens.setStatus({ webgl: false, reason: null })
    }
    lens.dirty = true
    lens.needsMeasure = true
    this.request()
  }

  request(): void {
    if (!this.disposed) this.scheduler.request()
    this.stats.rafRequests = this.scheduler.rafRequests
  }

  private frame(now: number, dt: number): boolean {
    const t0 = performance.now()
    try {
      // before anything is measured, and also for lenses on the CSS fallback
      let wobbling = false
      for (const l of this.lenses) wobbling = l.wobble(now) || wobbling
      return this.frameInner(now, dt) || wobbling
    } finally {
      this.stats.cpuMs += performance.now() - t0
    }
  }

  private frameInner(now: number, dt: number): boolean {
    this.stats.frames = this.scheduler.frames
    const gl = this.gl
    if (!gl || this.lost || this.disposed) return false

    if (!pollProgram(gl, this.down!, this.parallel) || !pollProgram(gl, this.up!, this.parallel))
      return true
    let again = false

    const active: Lens[] = []
    for (const l of this.lenses) {
      if (l.status.reason === null && l.source) active.push(l)
    }
    if (!active.length) return false
    // slow frames while the page loads say nothing about the device
    if (dt && !active.some((l) => l.status.revealing)) this.adaptive.record(dt)
    // motion blur has to be ready before anyone scrolls, and is never waited for
    for (const l of active) if (l.variant && !this.smearProgram(l)) again = true

    // ---- motion. With no lens on screen there is nothing to follow, so nothing keeps running.
    const onScreen = active.some((l) => l.visible)
    const moving = (onScreen && this.motion?.poll()) || 0
    if (moving === 2) this.settle = SETTLE_FRAMES
    if (this.settle) {
      for (const l of active) l.needsMeasure = true
    }
    this.settle = onScreen ? Math.max(0, this.settle - 1) : 0

    // ---- reads (layout) first: sources, then lens rects
    const measured = new Set<BackdropSource>()
    for (const l of active) {
      if (!l.needsMeasure || !l.visible) continue
      const src = l.source!
      if (!measured.has(src)) {
        src.measure()
        measured.add(src)
      }
      l.rect = l.canvas.getBoundingClientRect()
      const uv = src.uvRect(l.rect)
      l.needsMeasure = false
      if (this.smear(l, uv)) l.dirty = l.needsMeasure = again = true
      if (!sameUv(uv, l.uv)) {
        l.uv = uv
        l.dirty = true
      }
      if (!l.dirty && src.live?.changed(l)) {
        // only the backdrop moved, so a slower rate goes unnoticed behind the blur
        if (now - l.drawnAt < 1000 / settings(l).liveFps - 4) {
          l.needsMeasure = again = true
        } else {
          l.dirty = true
        }
      }
    }

    this.scrolled = false

    for (const l of active) {
      if (!l.sizeDirty) continue
      const dpr = Math.min(this.dpr, this.config.maxDpr, settings(l).dpr)
      const pw = Math.max(1, Math.round(l.cssW * dpr))
      const ph = Math.max(1, Math.round(l.cssH * dpr))
      if (pw !== l.pw || ph !== l.ph) {
        l.canvas.width = l.pw = pw
        l.canvas.height = l.ph = ph
        l.dirty = true
      }
      l.sizeDirty = false
    }

    // ---- uploads before draws
    for (const [src, s] of this.sources) {
      if (!s.pending) continue
      s.pending = false
      if (src.failure) continue
      const forced = !s.hasPixels
      if (!src.consumeDirty() && !forced) continue
      const img = src.getTexImageSource()
      if (!img) {
        s.pending = forced // retry next notification
        continue
      }
      s.tex ??= createTexture(gl)
      gl.bindTexture(gl.TEXTURE_2D, s.tex)
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
      } catch {
        src.fail('tainted')
        continue
      }
      const w = (img as { width: number }).width || (img as HTMLVideoElement).videoWidth
      const h = (img as { height: number }).height || (img as HTMLVideoElement).videoHeight
      if (w !== s.w || h !== s.h) {
        for (const c of s.chains.values()) c.levels.forEach((t) => deleteTarget(gl, t))
        s.chains.clear()
      }
      s.w = w
      s.h = h
      s.hasPixels = true
      this.stats.uploads++
      for (const c of s.chains.values()) c.valid = false
      for (const l of s.lenses) l.dirty = true
    }

    for (const l of active) {
      // one that leaves the screen during its reveal is finished there
      if (
        !l.dirty ||
        !(l.visible || l.status.revealing) ||
        !l.uv ||
        !l.cssW ||
        !l.cssH ||
        !l.ctx ||
        !l.variant
      )
        continue
      const s = this.sources.get(l.source!)
      if (!s?.hasPixels || !s.tex) continue
      const tier = settings(l)
      const policy = this.policyFor(l)
      const shader = toShaderParams(l.params, l.radiusPx, l.tint, {
        ...NO_MODIFIERS,
        refractionScale: policy.dampWarp ? REDUCED_MOTION_REFRACTION_SCALE : 1,
        flattenZoom: policy.dampWarp,
        noAberration: !tier.aberration,
        noFrost: !tier.frost,
      })
      const features: GlassFeatures = {
        aberration: shader.aberration > 0,
        frost: shader.frost > 0,
        jelly: !!l.jelly,
        surface: l.variant.surface,
      }
      const smear = isSmeared(l) && !l.jelly?.active ? this.smearProgram(l) : null
      const smearing = !!smear?.ready
      const prog = smearing ? smear : this.glassProgram(features)
      if (!prog) {
        again = true
        continue
      }
      if (prog.failed && l.variant.surface) {
        // a mistake in the variant is no reason to go without glass
        if (process.env.NODE_ENV !== 'production')
          console.error(`[liquid-glass] variant "${l.variant.name}" does not compile, using clear`)
        l.variant = clear
        again = true
        continue
      }
      if (prog.failed) {
        this.failed = true
        this.evaluate(l)
        continue
      }

      const live = l.source!.live?.active ? l.source!.live : null
      const texelsPerCss = live ? live.scale : s.w / Math.max(1, l.source!.cssSize.width)
      const plan = blurPlan(l.params.blur * texelsPerCss)
      if (plan.passes > 0) plan.passes = Math.max(1, plan.passes + tier.blurPassBias)
      // How far outside its own box the lens can sample. The dome isn't in here: it only bends inward,
      // and by less than the lens is wide. A pattern bends every way, by up to 0.3 of the thickness.
      const relief = l.variant.surface ? depthPx(l, shader.refraction) * 0.6 * shader.pattern[3] : 0
      const region = live?.compose(
        gl,
        l,
        s.tex,
        plan.passes,
        6 + l.params.blur * 2 + relief + (smearing ? SMEAR_MAX / 2 : 0),
      )
      if (live && !region) {
        again = true
        continue
      }
      const tex = this.blurred(gl, region?.src ?? s, plan.passes, plan.offset)
      if (!tex) continue

      l.revealed =
        !l.reveal || !l.visible
          ? 1
          : l.ready
            ? Math.min(1, l.revealed + Math.min(now - l.drawnAt, REVEAL_STEP_MS) / l.reveal)
            : 0
      const revealing = l.revealed < 1
      again ||= revealing
      // Flat glass looks like the CSS fallback, so it fades in first. Then it takes shape.
      shader.opacity *= ease(Math.min(1, l.revealed * 2))
      const shape = policy.dampWarp ? 1 : ease(l.revealed)
      for (const k of ['refraction', 'light', 'edgeGlow'] as const) shader[k] *= shape
      shader.zoom = 1 + (shader.zoom - 1) * shape
      this.drawGlass(gl, l, prog, tex, region?.uv ?? l.uv, shader)
      l.drawnAt = now
      this.stats.tapsPerPixel = smearing ? 4 : features.aberration ? 3 : 1
      l.dirty = revealing
      l.ready = true
      l.setStatus({ webgl: true, reason: null, revealing })
    }
    if (this.settle) return true
    if (moving) this.wake(moving)
    return again
  }

  /**
   * Follow how far the backdrop moved under the lens in this frame. The distance per frame, not per
   * second, is what the eye would see as a step, so a dropped frame gets a longer smear by itself.
   * True while the lens has to be drawn for it, including once more, sharp, at the end.
   */
  private smear(l: Lens, uv: UvRect | null): boolean {
    const was = isSmeared(l)
    const { width, height } = l.source!.cssSize
    const amount =
      this.scrolled && uv && l.uv && !this.policyFor(l).dampWarp ? l.params.motionBlur : 0
    // half way each frame: phones report scrolling unevenly, and this also eases back to sharp
    l.smear = [width, height].map((size, i) => {
      const moved = amount && (uv![i]! - l.uv![i]!) * size * amount
      return (l.smear[i]! + Math.max(-SMEAR_MAX, Math.min(SMEAR_MAX, moved))) / 2
    }) as [number, number]
    return was || isSmeared(l)
  }

  private smearProgram(l: Lens): Program | null {
    return this.glassProgram({ frost: true, motion: true, surface: l.variant!.surface })
  }

  /** Null while it compiles. */
  private glassProgram(f: GlassFeatures): Program | null {
    const gl = this.gl!
    const key = glassFragHead(f)
    let p = this.glass.get(key)
    if (!p) {
      p = createProgram(gl, FULLSCREEN_VERT, key + GLASS_FRAG, this.parallel) ?? undefined
      if (!p) return null
      this.glass.set(key, p)
    }
    return pollProgram(gl, p, this.parallel) ? p : null
  }

  private blurred(
    gl: WebGL2RenderingContext,
    s: Blurrable,
    passes: number,
    offset: number,
  ): WebGLTexture | null {
    if (passes === 0) return s.tex
    const key = `${passes}:${offset}`
    let c = s.chains.get(key)
    if (!c) {
      const levels: Target[] = []
      for (let i = 1; i <= passes; i++) {
        const t = createTarget(gl, Math.max(1, s.w >> i), Math.max(1, s.h >> i))
        if (!t) return null
        levels.push(t)
      }
      c = { levels, passes, offset, valid: false }
      s.chains.set(key, c)
    }
    if (!c.valid) {
      this.runBlur(gl, s, c)
      c.valid = true
    }
    return c.levels[0]!.tex
  }

  /** Dual-filter blur: down to 1/2^n, back up to 1/2. Cached until the source changes. */
  private runBlur(gl: WebGL2RenderingContext, s: Blurrable, c: Chain): void {
    const down = this.down!
    const up = this.up!
    gl.activeTexture(gl.TEXTURE0)
    gl.useProgram(down.prog)
    gl.uniform1i(down.uniforms.u_src!, 0)
    let srcTex = s.tex
    let sw = s.w
    let sh = s.h
    for (const t of c.levels) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo)
      gl.viewport(0, 0, t.w, t.h)
      gl.bindTexture(gl.TEXTURE_2D, srcTex)
      gl.uniform2f(down.uniforms.u_halfpx!, (0.5 / sw) * c.offset, (0.5 / sh) * c.offset)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      this.stats.blurPasses++
      srcTex = t.tex
      sw = t.w
      sh = t.h
    }
    gl.useProgram(up.prog)
    gl.uniform1i(up.uniforms.u_src!, 0)
    for (let i = c.levels.length - 2; i >= 0; i--) {
      const src = c.levels[i + 1]!
      const dst = c.levels[i]!
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo)
      gl.viewport(0, 0, dst.w, dst.h)
      gl.bindTexture(gl.TEXTURE_2D, src.tex)
      gl.uniform2f(up.uniforms.u_halfpx!, (0.5 / src.w) * c.offset, (0.5 / src.h) * c.offset)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      this.stats.blurPasses++
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  private drawGlass(
    gl: WebGL2RenderingContext,
    l: Lens,
    p: Program,
    tex: WebGLTexture,
    uv: UvRect,
    sp: ReturnType<typeof toShaderParams>,
  ): void {
    const { pw, ph, cssW, cssH, jelly, minSide } = l
    const c = this.canvas
    if (this.present === 'bitmap') {
      // the transferred bitmap is the whole canvas, so match the lens exactly
      if (c.width !== pw) c.width = pw
      if (c.height !== ph) c.height = ph
    } else if (c.width < pw || c.height < ph) {
      // grow-only, rounded to limit reallocations
      c.width = Math.max(c.width, Math.ceil(pw / 128) * 128)
      c.height = Math.max(c.height, Math.ceil(ph / 128) * 128)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, pw, ph)
    gl.useProgram(p.prog)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    const u = p.uniforms
    gl.uniform1i(u.u_tex!, 0)
    const values: Record<string, readonly number[]> = {
      u_size: [cssW, cssH],
      u_uvRect: uv,
      u_radius: [sp.radius],
      // its diagonal has to end where that of the rounded corner does
      u_corner: [
        -1 / Math.log2(1 - 0.2929 * Math.min(1, Math.max(0.15, (sp.radius / minSide) * 2))),
      ],
      u_depth: [depthPx(l, sp.refraction)],
      u_zoom: [sp.zoom],
      u_aberration: [sp.aberration * 0.1],
      u_motion: l.smear,
      u_frost: [sp.frost],
      u_light: [sp.light],
      u_lightDir: sp.lightDir,
      u_edgeGlow: [sp.edgeGlow],
      u_edgeWidth: [1 + sp.edgeWidth * minSide * 0.12],
      u_tint: sp.tint,
      u_opacity: [sp.opacity],
      u_pattern: sp.pattern,
      u_bleed: [l.bleed],
      // a clipped lens has no room to bend, there the element itself is stretched
      u_pull: (l.bleed && jelly?.pull) || [0, 0],
      u_touch: [...(jelly?.touch ?? [0, 0]), jelly?.glow ?? 0, Math.max(44, minSide * 0.7)],
    }
    // variants leave out what they don't use; a missing location is ignored
    for (const k in values)
      gl[`uniform${values[k]!.length as 1 | 2 | 4}fv`](u[k] ?? null, values[k]!)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    this.stats.draws++

    if (this.present === 'bitmap') {
      ;(l.ctx as ImageBitmapRenderingContext).transferFromImageBitmap(
        (c as OffscreenCanvas).transferToImageBitmap(),
      )
    } else {
      const ctx = l.ctx as CanvasRenderingContext2D
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(c, 0, c.height - ph, pw, ph, 0, 0, pw, ph)
    }
  }
}

function settings(l: Lens): TierSettings {
  return TIERS[l.tier as 'low'] ?? TIERS.low
}

/** Smoothstep. */
function ease(x: number): number {
  return x * x * (3 - 2 * x)
}

function isSmeared(l: Lens): boolean {
  return Math.hypot(...l.smear) > SMEAR_MIN
}

/** Depth of the glass. It stops growing with the lens, or a large one would bend beyond recognition. */
function depthPx(l: Lens, refraction: number): number {
  return refraction * Math.min(l.minSide / 2, 80)
}

function sameUv(a: readonly number[] | null, b: readonly number[] | null): boolean {
  return a === b || (!!a && !!b && a.every((v, i) => Math.abs(v - b[i]!) < 1e-6))
}
