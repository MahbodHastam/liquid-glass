import type { GlassVariant } from '../core/variants'

/** Sandblasted glass: shapes and colours come through, details don't. */
export default {
  name: 'frosted',
  defaults: { blur: 14, frost: 0.5 },
} satisfies GlassVariant
