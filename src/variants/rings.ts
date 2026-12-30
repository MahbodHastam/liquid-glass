import { defineGlassVariant } from '../core/variants'

/** Round ribs around the middle, like a drop that just fell. */
export default defineGlassVariant({
  name: 'rings',
  defaults: { patternSize: 26, patternDepth: 0.45 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  float r = length(p);
  float t = fract(r + 0.5) * 2.0 - 1.0; // a round bump in the middle
  float seam = smoothstep(1.0 - aa * 3.0, 1.0, abs(t));
  return vec3(p / max(r, 0.01) * t * (1.0 - seam), 0.0);
}
`,
})
