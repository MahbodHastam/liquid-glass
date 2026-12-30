/** Fullscreen triangle from gl_VertexID, no vertex buffers. v_uv: (0,0) bottom-left. */
export const FULLSCREEN_VERT = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** Dual-filter downsample: 5 bilinear taps. u_halfpx = 0.5 / sourceSize * offset. */
export const BLUR_DOWN_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_halfpx;
in vec2 v_uv;
out vec4 o;
void main() {
  vec2 h = u_halfpx;
  vec4 s = texture(u_src, v_uv) * 4.0;
  s += texture(u_src, v_uv - h);
  s += texture(u_src, v_uv + h);
  s += texture(u_src, v_uv + vec2(h.x, -h.y));
  s += texture(u_src, v_uv - vec2(h.x, -h.y));
  o = s * 0.125;
}`

/** Dual-filter upsample: 8 bilinear taps. u_halfpx = 0.5 / sourceSize * offset. */
export const BLUR_UP_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_halfpx;
in vec2 v_uv;
out vec4 o;
void main() {
  vec2 h = u_halfpx;
  vec4 s = texture(u_src, v_uv + vec2(-h.x * 2.0, 0.0));
  s += texture(u_src, v_uv + vec2(-h.x, h.y)) * 2.0;
  s += texture(u_src, v_uv + vec2(0.0, h.y * 2.0));
  s += texture(u_src, v_uv + vec2(h.x, h.y)) * 2.0;
  s += texture(u_src, v_uv + vec2(h.x * 2.0, 0.0));
  s += texture(u_src, v_uv + vec2(h.x, -h.y)) * 2.0;
  s += texture(u_src, v_uv + vec2(0.0, -h.y * 2.0));
  s += texture(u_src, v_uv + vec2(-h.x, -h.y)) * 2.0;
  o = s / 12.0;
}`

/**
 * Glass pass. Works in lens-local CSS px (origin top-left, y down).
 * Taps per pixel: 1 (no aberration), 3 (aberration) or 4 (motion). Defines: ABERRATION, FROST,
 * JELLY, MOTION, SURFACE. While moving, the smear covers the colour split at the rim, so MOTION leaves
 * that out. With SURFACE, the `surface` function of a variant (see variants.ts) comes before this.
 */
export const GLASS_FRAG = /* glsl */ `
uniform sampler2D u_tex;      // blurred (or sharp) backdrop, row 0 = top
uniform vec2  u_size;         // lens size, CSS px
uniform vec4  u_uvRect;       // lens rect in backdrop UV (x, y, w, h)
uniform vec4  u_tint;         // straight alpha
uniform vec2  u_motion,       // smear, CSS px
              u_lightDir;     // unit, y down, points toward the light
uniform float u_radius,       // corner radius, CSS px
              u_corner,       // exponent of the superellipse through the corner, 2 for a round lens
              u_depth,        // how deep the glass is, CSS px
              u_zoom,
              u_aberration,   // spread of the refractive index between red and blue
              u_frost,
              u_light,
              u_edgeGlow,
              u_edgeWidth,    // CSS px
              u_opacity;
#ifdef JELLY
uniform float u_bleed;        // canvas around the lens on each side, CSS px
uniform vec2  u_pull;         // stretch, CSS px
uniform vec4  u_touch;        // finger: x, y from the centre, strength, radius
#endif
#ifdef SURFACE
uniform vec4  u_pattern;      // cos and sin of its angle, cell size in CSS px, depth
#endif
in vec2 v_uv;
out vec4 o;

vec2 toUv(vec2 px) {
  return u_uvRect.xy + px / u_size * u_uvRect.zw;
}

void main() {
  vec2 px = vec2(v_uv.x, 1.0 - v_uv.y) * u_size;
  vec2 mid = u_size * 0.5;
  vec2 half_ = mid;
  vec2 at = px - mid; // on screen
  vec2 c = at;        // the same bit of glass before it was stretched

#ifdef JELLY
  // The side away from the pull stays and the near side goes all the way. What is in between
  // stretches, more so toward the pull, and gets thinner across.
  half_ -= u_bleed;
  float len = length(u_pull);
  if (len > 0.01) {
    vec2 dir = u_pull / len;
    float reach = length(half_ * dir);
    float along = dot(at, dir);
    float s = (along + reach + 0.35 * len) / (2.0 * reach + len); // 0 at the far side, 1 at the near one
    float k = clamp(s, 0.0, 1.0);
    float thin = min(min(0.24, 0.3 * len / reach), 7.0 / length(half_ * dir.yx)) * (0.5 + 0.9 * k);
    s += 0.4 * min(1.0, len / reach) * k * (1.0 - k);
    c = (at - along * dir) * (1.0 + thin) + dir * (s * 2.0 - 1.0) * reach;
  }
#endif
  float r = min(u_radius, min(half_.x, half_.y));

  // rounded-box SDF, CSS px, negative inside
  vec2 q = abs(c) - half_ + r;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;

  // The glass is one dome from edge to edge. 'e' is 0 along its spine and 1 at the outline. In the
  // corners it is a superellipse: at the outline it goes through the rounded corner, and further in
  // it gets rounder, so that no crease runs from the corner to the middle.
  float R = min(half_.x, half_.y);
  vec2 g = max(abs(c) - half_ + R, 0.0) / R;
  float m = max(g.x, g.y);
  float p = mix(min(u_corner, 2.5), u_corner, m * m * m * m);
  vec2 gp = pow(g, vec2(p));
  float sum = gp.x + gp.y + 1e-9;
  float e = pow(sum, 1.0 / p);
  vec2 n = gp / max(g, 1e-4) * e / sum * sign(c); // outward: the gradient of e, times R
  e = min(e, 1.0 - 1.0 / (R + 1.0)); // the slope is infinite at 1

  // height of the dome, (1 - e^2.5)^(1 / 2.5): between a circle and a squircle. The slope is its derivative.
  float e15 = e * sqrt(e);
  float t = 1.0 - e15 * e;
  float h = pow(t, 0.4);
  vec2 tilt = n * u_depth / R * e15 * h / t;
#ifdef SURFACE
  // the relief of the variant, in the glass itself (so it stretches with it) and flat at the rim
  mat2 turn = mat2(u_pattern.x, u_pattern.y, -u_pattern.y, u_pattern.x);
  vec3 relief = surface(c * turn / u_pattern.z, fwidth(px.x) / u_pattern.z);
  relief *= u_pattern.w * smoothstep(0.0, min(10.0, R * 0.3), -d);
  relief.xy = turn * relief.xy;
  tilt += relief.xy;
#endif
  vec3 N = normalize(vec3(tilt, 1.0));
  h = u_depth * (h + 1.0); // on a slab as deep as the dome is high

  // Where light falling straight onto the glass ends up behind it, by Snell's law: refract() for red,
  // green and blue at once. Glass bends blue more than red.
  vec3 eta = 1.0 / (1.5 + vec3(-u_aberration, 0.0, u_aberration));
  vec3 s = eta * N.z - sqrt(1.0 - eta * eta * (1.0 - N.z * N.z));
  vec3 bend = s / (eta - s * N.z) * h;

  float aa = max(fwidth(d), 1e-4);
  float mask = clamp(0.5 - d / aa, 0.0, 1.0);

  vec2 sp = mid + at / u_zoom;
  vec2 grain = fract(floor(px) * vec2(123.34, 456.21));
  grain += dot(grain, grain + 45.32);
  float noise = fract(grain.x * grain.y);

#ifdef MOTION
  // jittered, so that wide steps turn into fine grain and not into ghost images
  sp += N.xy * bend.g;
  vec3 col = vec3(0.0);
  for (float i = noise; i < 4.0; i++)
    col += texture(u_tex, toUv(sp + u_motion * (i * 0.25 - 0.5))).rgb * 0.25;
#elif defined(ABERRATION)
  vec3 col = vec3(
    texture(u_tex, toUv(sp + N.xy * bend.r)).r,
    texture(u_tex, toUv(sp + N.xy * bend.g)).g,
    texture(u_tex, toUv(sp + N.xy * bend.b)).b);
#else
  vec3 col = texture(u_tex, toUv(sp + N.xy * bend.g)).rgb;
#endif

#ifdef FROST
  col += (noise - 0.5) * u_frost * 0.16;
#endif

  col = mix(col, u_tint.rgb, u_tint.a);

  // specular rim: strong toward the light, softer on the opposite side
  float band = 1.0 - smoothstep(0.0, 2.0 + R * 0.05, -d);
  float facing = dot(n, u_lightDir);
  float spec = pow(max(facing, 0.0), 3.0) + 0.35 * pow(max(-facing, 0.0), 3.0);
  col += spec * band * u_light * 1.2;
#ifdef SURFACE
  col += (dot(relief.xy, u_lightDir) * 0.25 + relief.z * 0.4) * u_light;
#endif

  // inner edge glow
  col += u_edgeGlow * 0.5 * (1.0 - smoothstep(0.0, u_edgeWidth, -d));

#ifdef JELLY
  // light spreading from the finger
  vec2 f = (at - u_touch.xy) / u_touch.w;
  col += u_touch.z * (0.07 + 0.38 * exp(-dot(f, f)));
#endif

  float a = mask * u_opacity;
  o = vec4(clamp(col, 0.0, 1.0) * a, a);
}`

/** What a glass program is compiled for. */
export interface GlassFeatures {
  aberration?: boolean
  frost: boolean
  jelly?: boolean
  motion?: boolean
  /** The `surface` of a variant. */
  surface?: string
}

/** What comes before GLASS_FRAG. Also identifies the program: equal features give equal strings. */
export function glassFragHead(f: GlassFeatures): string {
  return `#version 300 es\n${Object.entries(f)
    .map(([k, on]) => (on ? `#define ${k.toUpperCase()}\n` : ''))
    .join('')}precision highp float;\n${f.surface ?? ''}\n`
}
