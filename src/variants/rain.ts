import { defineGlassVariant } from '../core/variants'
import { NOISE } from './noise'

/** Water running down a pane. */
export default defineGlassVariant({
  name: 'rain',
  defaults: { patternSize: 16, patternDepth: 0.5 },
  surface:
    NOISE +
    /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 q = p * vec2(1.0, 0.16);
  q.x += 0.7 * noise(q * vec2(0.5, 1.3)).z;
  vec2 slope = noise(q).xy + 0.35 * noise(q * 2.1 + 9.0).xy;
  return vec3(-slope * vec2(1.0, 0.27), 0.0);
}
`,
})
