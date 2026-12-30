import { defineGlassVariant } from '../core/variants'

/** Upright ridges with flat sides, which show everything twice. */
export default defineGlassVariant({
  name: 'prisms',
  defaults: { patternSize: 26, patternDepth: 0.45 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  float t = fract(p.x) * 2.0 - 1.0;
  float edge = min(abs(t), 1.0 - abs(t));
  return vec3(sign(t) * smoothstep(0.0, aa * 2.0, edge), 0.0, 0.0);
}
`,
})
