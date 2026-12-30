import type { InjectionKey, ShallowRef } from 'vue'
import type { CaptureLoader } from '../core/backdrop/snapshot'
import type { BackdropSource } from '../core/backdrop/types'
import type { GlassParams } from '../core/params'
import type { ReducedMotionMode } from '../core/preferences'
import type { QualitySetting } from '../core/quality'
import type { GlassVariant, GlassVariantName } from '../core/variants'

export interface LiquidGlassConfig {
  /** Default quality for every lens. Default 'auto'. */
  quality?: QualitySetting
  /** Cap on canvas device-pixel ratio. Default 1.5. */
  maxDpr?: number
  /** Default reduced-motion behaviour. Default 'auto'. */
  reducedMotion?: ReducedMotionMode
  /** Default style of glass. Default 'clear'. */
  variant?: GlassVariantName | GlassVariant
  /** How long the glass takes to fade in over the CSS fallback, ms. 0 turns it off. Default 600. */
  reveal?: number
  /** Default effect parameters merged under each lens's props. */
  defaults?: GlassParams
  /**
   * Loader for the DOM snapshot backend used by <LiquidGlassBackdrop>. Default: snapDOM, fetched when
   * the first backdrop mounts. False turns snapshots off; lenses in a backdrop use the CSS fallback.
   */
  capture?: CaptureLoader | false
  /** Register <LiquidGlass> and <LiquidGlassBackdrop> globally. Default true. */
  components?: boolean
}

export const DEFAULT_REVEAL = 600

export const CONFIG_KEY: InjectionKey<LiquidGlassConfig> = Symbol('liquid-glass-config')

export interface BackdropContext {
  source: ShallowRef<BackdropSource | null>
}

export const BACKDROP_KEY: InjectionKey<BackdropContext> = Symbol('liquid-glass-backdrop')
