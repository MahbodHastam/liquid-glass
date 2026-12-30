import { defineGlassVariant } from '../core/variants'

/** Ribs that wind from side to side. */
export default defineGlassVariant({
  name: 'waves',
  defaults: { patternSize: 26, patternDepth: 0.45 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  float t = fract(p.x + 0.6 * sin(p.y * 0.9)) * 2.0 - 1.0;
  float seam = smoothstep(1.0 - aa * 3.0, 1.0, abs(t));
  vec2 across = vec2(1.0, 0.54 * cos(p.y * 0.9));
  return vec3(across * t * (1.0 - seam), -0.35 * pow(abs(t), 8.0));
}
`,
})
