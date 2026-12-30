import { defineGlassVariant } from '../core/variants'

/** Reeded glass: upright half-round ribs, each of them a lens. */
export default defineGlassVariant({
  name: 'flutes',
  defaults: { patternSize: 18, patternDepth: 0.55 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  float t = fract(p.x) * 2.0 - 1.0;
  float seam = smoothstep(1.0 - aa * 3.0, 1.0, abs(t));
  return vec3(t * (1.0 - seam), 0.0, -0.4 * pow(abs(t), 8.0));
}
`,
})
