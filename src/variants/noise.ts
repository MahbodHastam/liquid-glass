/**
 * Helpers to put in front of a `surface`.
 *
 * `vec2 random(vec2 p)`: 0–1, the same for the same p.
 * `vec3 noise(vec2 p)`: smooth bumps about 1 apart. Slope in xy, height (0–1) in z.
 */
export const NOISE = /* glsl */ `
vec2 random(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

vec3 noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = random(i).x;
  float b = random(i + vec2(1, 0)).x;
  float c = random(i + vec2(0, 1)).x;
  float k = a - b - c + random(i + 1.0).x;
  return vec3(du * (vec2(b, c) - a + k * u.yx), a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y);
}
`
