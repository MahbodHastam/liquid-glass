import { defineGlassVariant } from '../core/variants'
import { NOISE } from './noise'

/** Cut crystal: flat faces at random angles. */
export default defineGlassVariant({
  name: 'facets',
  defaults: { patternSize: 44, patternDepth: 0.5 },
  surface:
    NOISE +
    /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 cell = floor(p);
  vec2 face = cell;
  float first = 9.0;
  float second = 9.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = cell + vec2(x, y);
      float d = distance(p, at + random(at));
      if (d < first) {
        second = first;
        first = d;
        face = at;
      } else {
        second = min(second, d);
      }
    }
  }
  return vec3((random(face + 7.0) - 0.5) * 2.0 * smoothstep(0.0, aa * 3.0, second - first), 0.0);
}
`,
})
