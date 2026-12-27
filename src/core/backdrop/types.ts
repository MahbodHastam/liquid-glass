import type { Target } from '../gl'
import type { Lens } from '../lens'
import type { FallbackReason } from '../preferences'

/** Lens rect expressed in backdrop UV space: [x, y, w, h], (0,0) = top-left of the texture. */
export type UvRect = [number, number, number, number]

/** 0: doesn't concern this backdrop. 1: moving, but not behind a lens yet. 2: moving behind a lens. */
export type MotionLevel = 0 | 1 | 2

/** A dual-filter blur pyramid over one texture. */
export interface Chain {
  levels: Target[]
  passes: number
  offset: number
  valid: boolean
}

/** A texture the renderer can blur. */
export interface Blurrable {
  tex: WebGLTexture | null
  w: number
  h: number
  chains: Map<string, Chain>
}

/** The moving parts of a backdrop, composited per lens. See LiveLayers. */
export interface LiveBackdrop {
  /** False while nothing in the backdrop moves; lenses then sample the plain snapshot. */
  readonly active: boolean
  /** Texels per CSS px of the composited regions. */
  readonly scale: number
  /** Did anything behind this lens change since it was last composed? */
  changed: (lens: Lens) => boolean
  /** Draw what is behind the lens into its own small texture. Null while shaders compile. */
  compose: (
    gl: WebGL2RenderingContext,
    lens: Lens,
    base: WebGLTexture,
    passes: number,
    margin: number,
  ) => { src: Blurrable; uv: UvRect } | null
  drop: (gl: WebGL2RenderingContext | null, lens: Lens) => void
  /** Free GPU objects, or just forget them when the context is gone. */
  release: (gl: WebGL2RenderingContext | null) => void
}

/**
 * Where a lens's backdrop pixels come from. The renderer owns the GL texture; a source
 * only supplies a TexImageSource and maps page rects into its UV space.
 */
export interface BackdropSource {
  /** CSS-px size of what the texture covers (used to convert CSS blur radii to texels). */
  readonly cssSize: { width: number; height: number }
  /** Set when the source cannot be used; lenses on it fall back to CSS. */
  readonly failure: FallbackReason | null
  /** Pixels to upload, or null while not ready. */
  getTexImageSource: () => TexImageSource | null
  /** True if the pixels changed since the last call. */
  consumeDirty: () => boolean
  /** Re-read the source's own page rect. Called only inside a scheduled frame (layout read). */
  measure: () => void
  /** Map a lens's page rect (from getBoundingClientRect) into this source's UV space. */
  uvRect: (rect: DOMRectReadOnly) => UvRect | null
  /** Force a re-read of pixels (e.g. app-driven <canvas> changed, or `refresh()`). */
  invalidate: () => void
  /** Notified whenever the source needs a frame (new pixels, layout, failure). */
  subscribe: (fn: () => void) => () => void
  /** Called by the renderer when an upload throws (tainted canvas / CORS). */
  fail: (reason: FallbackReason) => void
  dispose: () => void
  /** `el` may have moved. Says how much that matters to the lenses on this source. */
  touch?: (el: Element, a?: Animation) => MotionLevel
  /** Present when parts of the backdrop can move on their own. */
  readonly live?: LiveBackdrop | null
}

/** Small helper shared by sources. */
export class Emitter {
  private fns = new Set<() => void>()
  subscribe(fn: () => void): () => void {
    this.fns.add(fn)
    return () => this.fns.delete(fn)
  }

  emit(): void {
    for (const fn of this.fns) fn()
  }

  clear(): void {
    this.fns.clear()
  }
}

/**
 * Dev-only warning. Call sites wrap it in `if (process.env.NODE_ENV !== 'production')`
 * (Vue's esm-bundler convention) so bundlers drop the message strings in production.
 */
export function devWarn(msg: string): void {
  console.warn(`[liquid-glass] ${msg}`)
}

/** Texture edge, in px, that every WebGL2 GPU supports; backdrops are scaled down to fit it. */
export const MAX_TEXTURE_EDGE = 4096
