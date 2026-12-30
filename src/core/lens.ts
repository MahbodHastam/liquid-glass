import type { BackdropSource, UvRect } from './backdrop/types'
import type { InteractiveOptions } from './jelly'
import type { ResolvedParams } from './params'
import type { FallbackReason, ReducedMotionMode } from './preferences'
import type { QualitySetting, QualityTier } from './quality'
import type { Renderer } from './renderer'
import type { GlassVariant } from './variants'
import { Jelly, resolveInteractive } from './jelly'
import { parseColor } from './params'
import clear from '../variants/clear'

export interface LensStatus {
  webgl: boolean
  reason: FallbackReason | null
  /** The glass is still fading in (see `reveal`), so what is under the canvas can be seen. */
  revealing?: boolean
}

export interface LensOptions {
  /** Visible per-lens canvas the renderer copies pixels into. Fills the host (inset: 0). */
  canvas: HTMLCanvasElement
  /** Element whose computed border-radius is used when radius is 'auto', and pointer target. */
  host: HTMLElement
  source: BackdropSource | null
  params: ResolvedParams
  /** Default: clear glass. While null, nothing is drawn; use it until `loadVariant` is done. */
  variant?: GlassVariant | null
  quality?: QualitySetting
  reducedMotion?: ReducedMotionMode
  /** Give in to presses and drags like jelly. */
  interactive?: boolean | InteractiveOptions
  /** How long the glass takes to fade in and take shape, ms. Default 0: it is there at once. */
  reveal?: number
  onStatus?: (s: LensStatus) => void
}

/** One glass element. Holds layout + param state; the shared Renderer does the GL work. */
export class Lens {
  // layout of the canvas (CSS px)
  cssW = 0
  cssH = 0
  /** How far the canvas sticks out of the host, so that the glass can bulge. 0 at rest. */
  bleed = 0
  rect: DOMRectReadOnly | null = null
  uv: UvRect | null = null
  autoRadius = 0
  visible = true

  dirty = true
  needsMeasure = true
  sizeDirty = true
  ready = false
  /** Time of the last draw, for the frame cap on moving backdrops. */
  drawnAt = 0
  /** How far the reveal has come, 0–1. */
  revealed = 0
  /** How far the backdrop is smeared while it scrolls past, CSS px. */
  smear: [number, number] = [0, 0]

  tint: [number, number, number, number] = [0, 0, 0, 0]
  jelly: Jelly | null = null
  status: LensStatus = { webgl: false, reason: null }
  ctx: CanvasRenderingContext2D | ImageBitmapRenderingContext | null = null
  pw = 0
  ph = 0

  source: BackdropSource | null
  params: ResolvedParams
  variant: GlassVariant | null
  quality: QualitySetting
  reducedMotion: ReducedMotionMode
  readonly reveal: number
  readonly canvas: HTMLCanvasElement
  readonly host: HTMLElement
  private onStatus?: (s: LensStatus) => void
  private destroyed = false

  constructor(
    private readonly renderer: Renderer,
    o: LensOptions,
  ) {
    this.canvas = o.canvas
    this.host = o.host
    this.source = o.source
    this.params = o.params
    this.variant = o.variant === undefined ? clear : o.variant
    this.tint = parseColor(o.params.tint)
    this.quality = o.quality ?? renderer.config.quality
    this.reducedMotion = o.reducedMotion ?? 'auto'
    this.reveal = o.reveal ?? 0
    this.onStatus = o.onStatus
    this.readRadius()
    this.setInteractive(o.interactive)
  }

  get tier(): QualityTier {
    return this.quality === 'auto' ? this.renderer.autoTier : this.quality
  }

  setParams(p: ResolvedParams): void {
    if (p.tint !== this.params.tint) this.tint = parseColor(p.tint)
    const radiusChanged = p.radius !== this.params.radius
    this.params = p
    if (radiusChanged) this.readRadius()
    this.invalidate()
  }

  setVariant(v: GlassVariant | null): void {
    this.variant = v
    this.invalidate()
  }

  setSource(s: BackdropSource | null): void {
    if (s === this.source) return
    const prev = this.source
    this.source = s
    this.renderer.onLensSourceChange(this, prev)
  }

  setQuality(q: QualitySetting): void {
    this.quality = q
    this.sizeDirty = true
    this.renderer.evaluate(this)
  }

  setReducedMotion(m: ReducedMotionMode): void {
    this.reducedMotion = m
    this.renderer.evaluate(this)
  }

  setInteractive(v: boolean | InteractiveOptions | undefined): void {
    const options = resolveInteractive(v)
    if (options && this.jelly) {
      this.jelly.options = options
      return
    }
    if (!options && !this.jelly) return
    this.jelly?.destroy()
    this.setBleed(0)
    this.jelly =
      options &&
      new Jelly(
        this.host,
        options,
        () => this.renderer.policyFor(this).allowPointer,
        () => this.renderer.request(),
      )
    this.invalidate()
  }

  /** @internal Move the jelly on. True while it is still moving. */
  wobble(now: number): boolean {
    const { jelly } = this
    if (!jelly?.active) return false
    // what is under the canvas during the reveal can't bend with it
    const bend = this.status.webgl && !this.status.revealing && !jelly.clipped
    const moving = jelly.step(now, bend)
    this.setBleed(moving && bend ? jelly.bleed : 0)
    this.dirty = this.needsMeasure = true
    return moving
  }

  /** Only while it moves: a canvas that sticks out can make the page scroll sideways. */
  private setBleed(b: number): void {
    if (b === this.bleed) return
    // the ResizeObserver would be a frame late
    this.cssW += (b - this.bleed) * 2
    this.cssH += (b - this.bleed) * 2
    this.bleed = b
    this.sizeDirty = true
    const size = `calc(100% + ${b * 2}px)`
    Object.assign(this.canvas.style, {
      inset: `${-b}px`,
      width: size,
      height: size,
      borderRadius: b ? '0' : 'inherit',
    })
  }

  /** The shorter side of the glass, CSS px. */
  get minSide(): number {
    return Math.min(this.cssW, this.cssH) - this.bleed * 2
  }

  /** Re-read layout and (for snapshot sources) re-capture. */
  refresh(): Promise<void> {
    this.readRadius()
    this.needsMeasure = true
    this.sizeDirty = true
    this.invalidate()
    return Promise.resolve(this.source?.invalidate()).then(() => {})
  }

  /**
   * The element may have moved without scrolling/resizing (e.g. a style binding changed).
   * Costs one rect read next frame; redraws only if the backdrop mapping changed.
   */
  relayout(): void {
    this.needsMeasure = true
    this.renderer.request()
  }

  /** Mark for redraw on the next frame. */
  invalidate(): void {
    this.dirty = true
    this.renderer.request()
  }

  /** @internal */
  setStatus(s: LensStatus): void {
    const { webgl, reason, revealing } = this.status
    if (s.webgl === webgl && s.reason === reason && s.revealing === revealing) return
    this.status = s
    this.onStatus?.(s)
  }

  /** @internal */
  resize(w: number, h: number): void {
    if (w === this.cssW && h === this.cssH) return
    this.cssW = w
    this.cssH = h
    this.sizeDirty = true
    this.needsMeasure = true
    if (this.params.radius === 'auto') this.readRadius()
    this.invalidate()
  }

  readRadius(): void {
    if (this.params.radius !== 'auto' || typeof getComputedStyle === 'undefined') return
    const r = getComputedStyle(this.host).borderTopLeftRadius
    const v = Number.parseFloat(r) || 0
    this.autoRadius = r.endsWith('%') ? (v / 100) * this.minSide : v
  }

  get radiusPx(): number {
    return this.params.radius === 'auto' ? this.autoRadius : this.params.radius
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.jelly?.destroy()
    this.onStatus = undefined
    this.renderer.removeLens(this)
  }
}
