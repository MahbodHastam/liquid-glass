import { defineGlassVariant } from '../core/variants'

/** Quilted glass: a slanted grid of cushions. */
export default defineGlassVariant({
  name: 'diamonds',
  defaults: { patternSize: 30, patternAngle: 45, patternDepth: 0.5 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  vec2 c = fract(p) * 2.0 - 1.0;
  float edge = 1.0 - max(abs(c.x), abs(c.y));
  return vec3(c * smoothstep(0.0, aa * 3.0, edge), 0.55 * (smoothstep(0.0, 0.12 + aa, edge) - 1.0));
}
`,
})
