import { defineGlassVariant } from '../core/variants'
import { NOISE } from './noise'

/** Beaten glass: uneven round dents. */
export default defineGlassVariant({
  name: 'hammered',
  defaults: { patternSize: 30, patternDepth: 0.5 },
  surface:
    NOISE +
    /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 cell = floor(p);
  vec2 sum = vec2(0.0);
  float weight = 1e-6;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = cell + vec2(x, y);
      vec2 r = p - at - 0.15 - 0.7 * random(at); // from the middle of that dent
      float w = exp(-14.0 * dot(r, r));
      sum += r * w;
      weight += w;
    }
  }
  return vec3(sum / weight * 2.2, 0.0);
}
`,
})
