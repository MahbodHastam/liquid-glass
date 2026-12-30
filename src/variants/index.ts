import type { GlassVariant } from '../core/variants'
import clear from './clear'
import diamonds from './diamonds'
import facets from './facets'
import flutes from './flutes'
import frosted from './frosted'
import hammered from './hammered'
import honeycomb from './honeycomb'
import prisms from './prisms'
import pyramids from './pyramids'
import rain from './rain'
import rings from './rings'
import silkRipple from './silk-ripple'
import water from './water'
import waves from './waves'

/** Every built-in variant by name, in the order galleries show them. New ones go here. */
export const variants = {
  clear,
  frosted,
  flutes,
  waves,
  'silk-ripple': silkRipple,
  prisms,
  pyramids,
  diamonds,
  honeycomb,
  hammered,
  facets,
  rain,
  water,
  rings,
} satisfies Record<string, GlassVariant>

export { defineGlassVariant } from '../core/variants'
export type { GlassVariant, GlassVariantName } from '../core/variants'
export { NOISE } from './noise'
