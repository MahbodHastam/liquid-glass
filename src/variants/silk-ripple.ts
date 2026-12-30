import { defineGlassVariant } from '../core/variants'

/** Long soft folds that sway a little, like silk. */
export default defineGlassVariant({
  name: 'silk-ripple',
  defaults: { patternSize: 34, patternAngle: 12, patternDepth: 0.4 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  float fold = sin(6.2832 * (p.x + 0.35 * sin(p.y * 0.55)));
  return vec3(fold, fold * 0.19 * cos(p.y * 0.55), 0.0);
}
`,
})
