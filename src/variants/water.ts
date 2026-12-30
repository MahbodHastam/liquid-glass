import { defineGlassVariant } from '../core/variants'
import { NOISE } from './noise'

/** The surface of a calm pool. */
export default defineGlassVariant({
  name: 'water',
  defaults: { patternSize: 72, patternDepth: 0.35 },
  surface:
    NOISE +
    /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 q = p + 0.6 * noise(p * 0.7 + 3.0).xy;
  return vec3(-noise(q).xy - 0.3 * noise(p * 2.3 + 5.0).xy, 0.0);
}
`,
})
