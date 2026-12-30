import type { GlassParams } from './params'
import clear from '../variants/clear'
import frosted from '../variants/frosted'

/** A style of glass: a relief pressed into the surface, default params, or both. */
export interface GlassVariant {
  /** Shown in error messages. For a built-in variant, also the value of the `variant` prop. */
  name: string
  /** Params this variant looks best with. Props win over them. */
  defaults?: Omit<GlassParams, 'radius'>
  /**
   * GLSL ES 3.00 that defines `vec3 surface(vec2 p, float aa)`.
   *
   * `p` is the position in pattern cells: 1 is `patternSize` px, the origin is the middle of the lens,
   * y points down. `aa` is the size of a pixel in the same unit, to soften hard edges with.
   *
   * Returns the tilt of the glass in xy, about -1 to 1, pointing the way the surface faces, and
   * shade in z, from -1 (dark) to 1 (light). Refraction, colour fringes, light and rotation are
   * worked out from that. Functions before it may have any name but `main` and `toUv`.
   */
  surface?: string
}

type BuiltIns = (typeof import('../variants'))['variants']
/** Built-in variants, by name. */
export type GlassVariantName = keyof BuiltIns

/** For type inference; returns the variant as it is. */
/* @__NO_SIDE_EFFECTS__ */
export function defineGlassVariant(variant: GlassVariant): GlassVariant {
  return variant
}

/** Needed on the first render, or an extra request would not be worth it. */
const eager: Record<string, GlassVariant> = { clear, frosted }
let builtIns: Record<string, GlassVariant> | undefined
let loading: Promise<void> | undefined

/** The variant if it can be used right away, or undefined if it has to be loaded first. */
export function findVariant(v: GlassVariantName | GlassVariant): GlassVariant | undefined {
  return typeof v === 'string' ? (eager[v] ?? builtIns?.[v]) : v
}

/** Get a variant by name. The built-in ones share a file, which is fetched once. Unknown: clear glass. */
export async function loadVariant(v: GlassVariantName | GlassVariant): Promise<GlassVariant> {
  if (!findVariant(v)) {
    loading ??= import('../variants').then(
      (m) => void (builtIns = m.variants),
      () => void (loading = undefined), // offline: try again next time
    )
    await loading
  }
  const found = findVariant(v)
  if (!found && process.env.NODE_ENV !== 'production')
    console.warn(`[liquid-glass] variant "${v as string}" is unknown or could not be loaded`)
  return found ?? clear
}
