import { defineGlassVariant } from '../core/variants'

/** A grid of four-sided pyramids. */
export default defineGlassVariant({
  name: 'pyramids',
  defaults: { patternSize: 30, patternDepth: 0.45 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 c = fract(p) * 2.0 - 1.0;
  vec2 a = abs(c);
  // which pair of sides this is, softened along the diagonals
  float side = smoothstep(-aa * 2.0, aa * 2.0, a.x - a.y);
  float inside = smoothstep(0.0, aa * 3.0, 1.0 - max(a.x, a.y));
  vec2 tilt = mix(vec2(0.0, sign(c.y)), vec2(sign(c.x), 0.0), side);
  return vec3(tilt * inside, 0.6 * (inside - 1.0));
}
`,
})
