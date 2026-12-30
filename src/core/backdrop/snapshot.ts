import type { FallbackReason } from '../preferences'
import type { LiveLayers } from './live'
import type { BackdropSource, MotionLevel, UvRect } from './types'
import { CANVAS_ATTR, LAYER_ATTR, LENS_ATTR, SNAP_ATTR } from './attrs'
import { settled, wait, watchScroll } from './calm'
import { devWarn, Emitter, MAX_TEXTURE_EDGE } from './types'

export interface CaptureOptions {
  /** Output pixels per CSS px. */
  scale: number
  /** CSS selector of nodes to hide from the capture (lenses that render from this snapshot). */
  exclude: string
  backgroundColor: string | null
  embedFonts: boolean
  /**
   * Set when `el` is a moving part of the backdrop, captured on its own. Capture it at rest
   * (visible, opacity 1, no transform on `el` itself), windowed to this box in CSS px relative to
   * its untransformed border box. Return the canvas with the box it covers.
   */
  layer?: LayerBox
}

export interface LayerBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Rasterise `el` into a canvas. Implemented by `@mahbodhastam/liquid-glass/snapdom`. For a `layer`
 * capture, a bare canvas is taken to cover exactly the border box.
 */
export type CaptureFn = (
  el: HTMLElement,
  opts: CaptureOptions,
) => Promise<HTMLCanvasElement | { canvas: HTMLCanvasElement; box: LayerBox }>

/** Lazy loader so the capture library is only fetched when a snapshot source is used. */
export type CaptureLoader = () => Promise<{
  capture: CaptureFn
  /** The backend handles `CaptureOptions.layer`. Without it, moving elements stay as captured. */
  layers?: boolean
}>

export interface SnapshotOptions {
  loader: CaptureLoader
  /** Capture resolution multiplier on top of min(dpr, maxDpr). Default 0.5 — blur hides it. */
  scale?: number
  maxDpr?: number
  /** Largest texture edge the GPU accepts, in px. Read at capture time. Default 4096. */
  maxEdge?: () => number | undefined
  /** Re-capture on DOM mutations inside the container (debounced). Default false. */
  observeMutations?: boolean
  embedFonts?: boolean
  /** Follow elements that move inside the container. Default true. */
  live?: boolean
  /** Selector for elements to treat as moving, on top of the ones found automatically. */
  layers?: string
}

/** Ceiling even when the GPU allows more: memory grows with area, and the capture needs a 2D canvas too. */
const MAX_EDGE_CEILING = 8192
/** Safari/iOS refuse canvases above 16 777 216 px, so stay under it. */
const MAX_AREA = 16_000_000

/** Coalescing async queue: one run in flight, at most one queued behind it. */
export class CoalescingQueue {
  runs = 0
  private inFlight: Promise<void> | null = null
  private queued = false

  constructor(private readonly job: () => Promise<void>) {}

  trigger(): Promise<void> {
    if (this.inFlight) {
      this.queued = true
      return this.inFlight
    }
    const run = async (): Promise<void> => {
      do {
        this.queued = false
        this.runs++
        await this.job()
      } while (this.queued)
    }
    this.inFlight = run().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }
}

function resolveBackground(el: Element | null): string | null {
  while (el) {
    const bg = getComputedStyle(el).backgroundColor
    if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg) && !/\/\s*0\)$/.test(bg))
      return bg
    el = el.parentElement
  }
  return '#ffffff'
}

/**
 * Backdrop from a rasterised DOM subtree. The whole container is captured once, in container
 * coordinates; scrolling only moves the lens rect within that texture (no re-capture/upload).
 * Elements that move are left out of that capture and composited on top (see LiveLayers).
 */
export class SnapshotSource implements BackdropSource {
  failure: FallbackReason | null = null
  cssSize = { width: 0, height: 0 }
  live: LiveLayers | null = null
  private canvas: HTMLCanvasElement | null = null
  private dirty = false
  private rect: DOMRectReadOnly | null = null
  private emitter = new Emitter()
  private cleanups: Array<() => void> = []
  private queue: CoalescingQueue
  private backend: ReturnType<CaptureLoader> | null = null
  private disposed = false
  /** The next capture re-rasterises the moving parts too. */
  private full = true

  constructor(
    readonly container: HTMLElement,
    private readonly opts: SnapshotOptions,
  ) {
    this.queue = new CoalescingQueue(() => this.capture())
    watchScroll()
    this.watch()
    this.invalidate()
  }

  /** Resolves when the queued capture(s) finish. */
  invalidate(): Promise<void> {
    this.full = true
    return this.recapture()
  }

  /** Capture the still part again, keeping the rasters of moving parts that are up to date. */
  private recapture(): Promise<void> {
    if (this.disposed || this.failure) return Promise.resolve()
    return this.queue.trigger()
  }

  /** Content of `nodes` changed: redo only the moving parts they are in, or the still part. */
  private changed(nodes: Iterable<Node>): boolean {
    let still = false
    for (const n of nodes) still = !this.live?.restale(n) || still
    return still
  }

  private async capture(): Promise<void> {
    if (this.disposed) return
    try {
      this.backend ??= this.opts.loader()
      const { capture, layers } = await this.backend
      if (layers && this.opts.live !== false && !this.live) {
        const { LiveLayers } = await import('./live')
        if (this.disposed) return
        this.live = new LiveLayers(this.container, {
          capture,
          layers: this.opts.layers,
          embedFonts: this.opts.embedFonts ?? false,
          onChange: () => this.emitter.emit(),
          onDiscover: () => this.recapture(),
        })
      }
      // Replacing a snapshot can wait; a stall in the middle of a scroll is worse than old pixels.
      if (this.canvas) await settled()
      // glass that is part of the page would stay half faded in
      while (
        !this.disposed &&
        this.container.querySelector(`:not([${SNAP_ATTR}]) > [${CANVAS_ATTR}=reveal]`)
      )
        await wait(50)
      if (this.disposed) return
      const r = this.container.getBoundingClientRect()
      if (!r.width || !r.height) return
      const dpr = Math.min(globalThis.devicePixelRatio || 1, this.opts.maxDpr ?? 1.5)
      let scale = (this.opts.scale ?? 0.5) * dpr
      const edge = Math.min(this.opts.maxEdge?.() || MAX_TEXTURE_EDGE, MAX_EDGE_CEILING)
      scale = Math.min(
        scale,
        edge / Math.max(r.width, r.height),
        Math.sqrt(MAX_AREA / (r.width * r.height)),
      )
      const { full } = this
      this.full = false
      // wanted scale, not the capped one: moving parts are small, so they can stay sharp on tall pages
      await this.live?.scan((this.opts.scale ?? 0.5) * dpr, full)
      const shot = await capture(this.container, {
        scale,
        exclude: this.live?.size ? `[${SNAP_ATTR}],[${LAYER_ATTR}]` : `[${SNAP_ATTR}]`,
        backgroundColor: resolveBackground(this.container),
        embedFonts: this.opts.embedFonts ?? false,
      })
      if (this.disposed) return
      this.canvas = 'canvas' in shot ? shot.canvas : shot
      this.live?.commit()
      this.cssSize = { width: r.width, height: r.height }
      this.dirty = true
      this.emitter.emit()
    } catch (err) {
      if (process.env.NODE_ENV !== 'production')
        devWarn(`DOM snapshot failed; falling back to CSS. ${String(err)}`)
      this.fail('capture-failed')
    }
  }

  private watch(): void {
    const el = this.container
    let t: ReturnType<typeof setTimeout> | undefined
    const debounced =
      (ms: number, fn = () => this.invalidate()) =>
      () => {
        clearTimeout(t)
        t = setTimeout(fn, ms)
      }
    this.cleanups.push(() => clearTimeout(t))

    if (typeof ResizeObserver !== 'undefined') {
      let first = true
      const onResize = debounced(150)
      const ro = new ResizeObserver(() => {
        if (first) {
          // RO fires once on observe; the constructor already captured
          first = false
          return
        }
        onResize()
      })
      ro.observe(el)
      this.cleanups.push(() => ro.disconnect())
    }

    // <img> load events don't bubble but are visible in the capture phase
    const reload = debounced(100, () => this.recapture())
    const onLoad = (e: Event) => {
      if (this.changed([e.target as Node])) reload()
    }
    el.addEventListener('load', onLoad, true)
    this.cleanups.push(() => el.removeEventListener('load', onLoad, true))

    if (typeof document !== 'undefined' && document.fonts?.status === 'loading') {
      let alive = true
      document.fonts.ready.then(() => {
        if (alive) this.invalidate()
      })
      this.cleanups.push(() => {
        alive = false
      })
    }

    if (this.opts.observeMutations && typeof MutationObserver !== 'undefined') {
      const onMut = debounced(250, () => this.recapture())
      const mo = new MutationObserver((records) => {
        const nodes = new Set<Node>()
        for (const r of records) {
          const at = r.target instanceof Element ? r.target : r.target.parentElement
          // ignore changes made by/inside glass elements (our own canvases and state attrs), our
          // own markers, and class/style changes that move a layer rather than repaint it
          if (
            at?.closest(`[${LENS_ATTR}]`) ||
            r.attributeName === LAYER_ATTR ||
            (r.attributeName && at?.hasAttribute(LAYER_ATTR))
          )
            continue
          nodes.add(r.target)
        }
        if (nodes.size && this.changed(nodes)) onMut()
      })
      mo.observe(el, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      })
      this.cleanups.push(() => mo.disconnect())
    }
  }

  getTexImageSource(): TexImageSource | null {
    return this.canvas
  }

  consumeDirty(): boolean {
    const d = this.dirty
    this.dirty = false
    return d
  }

  measure(): void {
    this.rect = this.container.getBoundingClientRect()
    this.live?.sync(this.rect)
  }

  touch(el: Element, a?: Animation): MotionLevel {
    return this.live?.touch(el, a) ?? 0
  }

  uvRect(lens: DOMRectReadOnly): UvRect | null {
    const r = this.rect
    const { width, height } = this.cssSize
    if (!r || !width || !height) return null
    return [
      (lens.left - r.left) / width,
      (lens.top - r.top) / height,
      lens.width / width,
      lens.height / height,
    ]
  }

  subscribe(fn: () => void): () => void {
    return this.emitter.subscribe(fn)
  }

  fail(reason: FallbackReason): void {
    if (this.failure) return
    this.failure = reason
    if (reason === 'tainted') {
      if (process.env.NODE_ENV !== 'production')
        devWarn(
          'DOM snapshot contains cross-origin pixels without CORS; WebGL cannot read it. Falling back to CSS.',
        )
    }
    this.emitter.emit()
  }

  dispose(): void {
    this.disposed = true
    for (const c of this.cleanups) c()
    this.cleanups = []
    this.emitter.clear()
    this.live?.dispose()
    this.canvas = null
  }
}
