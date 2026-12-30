import { defineGlassVariant } from '../core/variants'

/** Six-sided cells, each of them a lens. */
export default defineGlassVariant({
  name: 'honeycomb',
  defaults: { patternSize: 30, patternDepth: 0.5 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  // the nearer one of two grids of cell centres
  const vec2 grid = vec2(1.0, 1.7320508);
  vec2 a = mod(p, grid) - grid * 0.5;
  vec2 b = mod(p - grid * 0.5, grid) - grid * 0.5;
  vec2 c = dot(a, a) < dot(b, b) ? a : b;
  float edge = 0.5 - max(abs(c.x), dot(abs(c), grid * 0.5));
  return vec3(c * 2.0 * smoothstep(0.0, aa * 2.0, edge), 0.5 * (smoothstep(0.0, 0.05 + aa, edge) - 1.0));
}
`,
})
