/* ============================================================
   postfx-kernel.js — effect library + effect stack panel for the
   Interactive Article Studio. Classic script; load AFTER aframe.min.js and
   post-processing.js (which owns rendering and the IAS_FX runtime).

   Ported from the buildings generator (3d/registry.js EFFECTS, 3d/postfx.js
   SHADERS, 3d/fxlib.js LIB_SHADERS, 3d/glsl.js HELPERS, 3d/effects.js
   factories). Each kernel effect is a GLSL fragment body; its uniforms are
   generated from the registry params (number -> float, color -> vec3 in
   display sRGB, bool -> bool, select -> int index) plus tDiffuse,
   resolution, time and vUv. gbuffer effects also get tNormal (view normals
   0..1), tDepth, cameraNear, cameraFar, projInv, viewInv, sunDir and the
   helpers linDepth, edgeAt, viewPos, worldPos, camPos, isSky.
   ============================================================ */
(function () {
  "use strict";
  const FX = window.IAS_FX;
  if (!FX || !FX.register || typeof AFRAME === "undefined") {
    console.error("postfx-kernel.js must be loaded after aframe.min.js and post-processing.js");
    return;
  }
  const { N, C, S, B } = FX.P;

  /* ---- GLSL helpers (glsl.js HELPERS, fxlib.js FX_LIB / GBUF_EXTRA, postfx.js GBUF) ---- */
  const HELPERS = `#define PI 3.14159265359
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;
  const FX_LIB = `
float fxIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float fxBayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float fxBayer4(vec2 a) { return fxBayer2(0.5 * a) * 0.25 + fxBayer2(a); }
float fxBayer8(vec2 a) { return fxBayer4(0.5 * a) * 0.25 + fxBayer2(a); }
vec3 fxHsv(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
vec3 fxToYiq(vec3 c) { return mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c; }
vec3 fxFromYiq(vec3 c) { return mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * c; }
vec3 fxLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
// Golden-angle disc blur, radius in pixels.
vec3 fxBlur(vec2 uv, float r) {
  vec3 acc = texture2D(tDiffuse, uv).rgb;
  if (r < 0.5) return acc;
  for (int i = 1; i < 24; i++) {
    float fi = float(i), a = fi * 2.39996, rr = sqrt(fi / 24.0) * r;
    acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * rr / resolution).rgb;
  }
  return acc / 24.0;
}
// Bright part of the image around uv (for glows, flares, streaks).
vec3 fxBright(vec2 uv, float th) { return max(texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb - th, 0.0); }
// The same, compressed so a sun at 50x white flares like a lamp at 2x instead of flooding the frame.
vec3 fxBrightSoft(vec2 uv, float th) { vec3 b = fxBright(uv, th); return b / (1.0 + luma(b)); }
/* Generalized Kuwahara filter with polynomial sector weights (Kyprianidis et al. 2011):
   smooths flat areas into brush-like patches while keeping edges. radius 1..6 px. */
vec3 fxKuwahara(vec2 uv, float radius) {
  float rad = clamp(radius, 1.0, 6.0);
  int R = int(ceil(rad));
  float zeta = 2.0 / rad, eta = (zeta + 0.8365) / 0.3014;
  vec3 m[8]; vec3 s[8]; float W[8]; float w[8];
  for (int k = 0; k < 8; k++) { m[k] = vec3(0.0); s[k] = vec3(0.0); W[k] = 0.0; }
  for (int j = -6; j <= 6; j++) {
    for (int i = -6; i <= 6; i++) {
      if (abs(i) > R || abs(j) > R) continue;
      vec2 v = vec2(float(i), float(j)) / rad;
      if (dot(v, v) > 1.0) continue;
      vec3 c = texture2D(tDiffuse, uv + vec2(float(i), float(j)) / resolution).rgb;
      float sum = 0.0, z, vxx, vyy;
      vxx = zeta - eta * v.x * v.x; vyy = zeta - eta * v.y * v.y;
      z = max(0.0, v.y + vxx); w[0] = z * z; sum += w[0];
      z = max(0.0, -v.x + vyy); w[2] = z * z; sum += w[2];
      z = max(0.0, -v.y + vxx); w[4] = z * z; sum += w[4];
      z = max(0.0, v.x + vyy); w[6] = z * z; sum += w[6];
      vec2 r = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
      vxx = zeta - eta * r.x * r.x; vyy = zeta - eta * r.y * r.y;
      z = max(0.0, r.y + vxx); w[1] = z * z; sum += w[1];
      z = max(0.0, -r.x + vyy); w[3] = z * z; sum += w[3];
      z = max(0.0, -r.y + vxx); w[5] = z * z; sum += w[5];
      z = max(0.0, r.x + vyy); w[7] = z * z; sum += w[7];
      float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-5);
      for (int k = 0; k < 8; k++) { float wk = w[k] * g; m[k] += c * wk; s[k] += c * c * wk; W[k] += wk; }
    }
  }
  vec3 outc = vec3(0.0); float ow = 0.0;
  for (int k = 0; k < 8; k++) {
    vec3 mk = m[k] / max(W[k], 1e-5);
    vec3 sk = abs(s[k] / max(W[k], 1e-5) - mk * mk);
    float sig = min(1000.0 * (sk.r + sk.g + sk.b), 60.0);
    float wk = 1.0 / (1.0 + sig * sig * sig * sig);
    outc += mk * wk; ow += wk;
  }
  return outc / max(ow, 1e-5);
}
// Four-color retro palettes, dark to light.
vec3 fxPalette(int p, int k) {
  vec3 g[4];
  if (p == 0) { g[0] = vec3(0.059, 0.220, 0.059); g[1] = vec3(0.188, 0.384, 0.188); g[2] = vec3(0.545, 0.675, 0.059); g[3] = vec3(0.608, 0.737, 0.059); }
  else if (p == 1) { g[0] = vec3(0.114, 0.169, 0.325); g[1] = vec3(0.494, 0.145, 0.325); g[2] = vec3(1.0, 0.0, 0.302); g[3] = vec3(1.0, 0.8, 0.667); }
  else if (p == 2) { g[0] = vec3(0.0); g[1] = vec3(0.333, 1.0, 1.0); g[2] = vec3(1.0, 0.333, 1.0); g[3] = vec3(1.0); }
  else if (p == 3) { g[0] = vec3(0.176, 0.106, 0.306); g[1] = vec3(0.639, 0.2, 0.42); g[2] = vec3(0.949, 0.561, 0.231); g[3] = vec3(1.0, 0.898, 0.639); }
  else if (p == 4) { g[0] = vec3(0.043, 0.114, 0.2); g[1] = vec3(0.184, 0.365, 0.541); g[2] = vec3(0.561, 0.757, 0.89); g[3] = vec3(0.949, 0.984, 1.0); }
  else { g[0] = vec3(0.067); g[1] = vec3(0.29); g[2] = vec3(0.612); g[3] = vec3(0.933); }
  return g[k];
}
// Thermal palettes: 0 ironbow, 1 rainbow, 2 white hot.
vec3 fxHeat(int p, float t) {
  t = clamp(t, 0.0, 1.0);
  if (p == 1) return fxHsv(vec3(0.7 * (1.0 - t), 0.9, 0.25 + 0.75 * smoothstep(0.0, 0.3, t)));
  if (p == 2) return vec3(t);
  vec3 a = vec3(0.0, 0.0, 0.06), b = vec3(0.29, 0.06, 0.48), c = vec3(0.79, 0.19, 0.29), d = vec3(0.96, 0.65, 0.14), e = vec3(1.0, 1.0, 0.88);
  if (t < 0.25) return mix(a, b, t * 4.0);
  if (t < 0.5) return mix(b, c, t * 4.0 - 1.0);
  if (t < 0.75) return mix(c, d, t * 4.0 - 2.0);
  return mix(d, e, t * 4.0 - 3.0);
}
`;
  const GBUF = `uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform float cameraNear, cameraFar;
float linDepth(vec2 uv) { float d = texture2D(tDepth, uv).x; return (cameraNear * cameraFar) / (cameraFar - d * (cameraFar - cameraNear)); }
float edgeAt(vec2 uv, float px) {
  vec2 o = px / resolution;
  vec3 n0 = texture2D(tNormal, uv).xyz; float d0 = linDepth(uv);
  float e = 0.0;
  vec2 offs[4] = vec2[4](vec2(o.x, 0.0), vec2(-o.x, 0.0), vec2(0.0, o.y), vec2(0.0, -o.y));
  for (int i = 0; i < 4; i++) {
    vec3 n = texture2D(tNormal, uv + offs[i]).xyz; float d = linDepth(uv + offs[i]);
    e = max(e, length(n - n0) * 1.4);
    e = max(e, abs(d - d0) / max(min(d, d0), 1e-3) * 6.0);
  }
  return smoothstep(0.25, 0.7, e);
}
`;
  const GBUF_EXTRA = `uniform mat4 projInv;
uniform mat4 viewInv;
uniform vec3 sunDir;
vec3 viewPos(vec2 uv, float d) { vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
vec3 worldPos(vec2 uv, float d) { return (viewInv * vec4(viewPos(uv, d), 1.0)).xyz; }
vec3 camPos() { return viewInv[3].xyz; }
bool isSky(vec2 uv) { return texture2D(tDepth, uv).x >= 0.99999; }
`;

  /* ---- Kernel effect bodies (postfx.js SHADERS + fxlib.js LIB_SHADERS) ---- */
  const SHADERS = {
    vignette: `vec4 c = texture2D(tDiffuse, vUv);
  vec2 d = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  float r = length(d) * 1.25;
  float v = smoothstep(0.85 - softness * 0.7, 0.85 + softness * 0.35, r) * amount;
  gl_FragColor = vec4(mix(c.rgb, color, v), c.a);`,

    chromatic: `vec2 d = vUv - 0.5;
  vec4 c = texture2D(tDiffuse, vUv);
  float r = texture2D(tDiffuse, vUv - d * amount * 2.0).r, b = texture2D(tDiffuse, vUv + d * amount * 2.0).b;
  gl_FragColor = vec4(r, c.g, b, c.a);`,

    lens_distortion: `vec2 p = vUv - 0.5;
  float r2 = dot(p * vec2(resolution.x / resolution.y, 1.0), p * vec2(resolution.x / resolution.y, 1.0));
  vec2 uv = 0.5 + p * (1.0 + distortion * r2) / (zoom * (1.0 + max(distortion, 0.0) * 0.25));
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  else gl_FragColor = texture2D(tDiffuse, uv);`,

    fisheye: `float aspect = resolution.x / resolution.y;
  vec2 p = vUv - 0.5; p.x *= aspect;
  float r = length(p), pw = 0.001 + strength * 2.2, bind = 0.5 * length(vec2(aspect, 1.0));
  vec2 q = r > 0.0 ? normalize(p) * tan(r * pw) * bind / tan(bind * pw) : p;
  q.x /= aspect;
  vec2 uv = 0.5 + q;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  else gl_FragColor = texture2D(tDiffuse, uv);`,

    tilt_shift: `float d = max(0.0, abs(vUv.y - focus) - band);
  float rad = blur * smoothstep(0.0, 0.25, d);
  vec4 acc = texture2D(tDiffuse, vUv); float w = 1.0;
  for (int i = 1; i < 32; i++) {
    float fi = float(i), a = fi * 2.39996, rr = sqrt(fi / 32.0) * rad;
    acc += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * rr / resolution); w += 1.0;
  }
  gl_FragColor = acc / w;`,

    grade: `vec4 c = texture2D(tDiffuse, vUv);
  vec3 col = c.rgb * exp2(exposure);
  col *= vec3(1.0 + 0.12 * temperature + 0.04 * tint, 1.0 - 0.06 * tint, 1.0 - 0.12 * temperature + 0.04 * tint);
  col = col * gain + lift * (1.0 - col);
  col = pow(max(col, 0.0), vec3(1.0 / gamma));
  col = (col - 0.5) * (1.0 + contrast) + 0.5;
  col = mix(vec3(luma(col)), col, 1.0 + saturation);
  vec2 d = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  col *= 1.0 - vignette * smoothstep(0.2, 0.95, length(d) * 1.15);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);`,

    hue_saturation: `vec4 c = texture2D(tDiffuse, vUv);
  float a = radians(hue);
  vec3 k = vec3(0.57735);
  vec3 col = c.rgb * cos(a) + cross(k, c.rgb) * sin(a) + k * dot(k, c.rgb) * (1.0 - cos(a));
  col = mix(vec3(luma(col)), col, 1.0 + saturation);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);`,

    brightness_contrast: `vec4 c = texture2D(tDiffuse, vUv);
  vec3 col = c.rgb + brightness;
  col = contrast > 0.0 ? (col - 0.5) / (1.0 - contrast * 0.99) + 0.5 : (col - 0.5) * (1.0 + contrast) + 0.5;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);`,

    sepia: `vec4 c = texture2D(tDiffuse, vUv);
  vec3 s = vec3(dot(c.rgb, vec3(0.393, 0.769, 0.189)), dot(c.rgb, vec3(0.349, 0.686, 0.168)), dot(c.rgb, vec3(0.272, 0.534, 0.131)));
  gl_FragColor = vec4(mix(c.rgb, min(s, 1.0), amount), c.a);`,

    duotone: `vec4 c = texture2D(tDiffuse, vUv);
  vec3 col = mix(dark, light, smoothstep(0.0, 1.0, luma(c.rgb)));
  gl_FragColor = vec4(mix(c.rgb, col, amount), c.a);`,

    posterize: `vec4 c = texture2D(tDiffuse, vUv);
  float n = max(levels - 1.0, 1.0);
  gl_FragColor = vec4(floor(c.rgb * n + 0.5) / n, c.a);`,

    invert: `vec4 c = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(mix(c.rgb, 1.0 - c.rgb, amount), c.a);`,

    sharpen: `vec2 o = 1.0 / resolution;
  vec4 c = texture2D(tDiffuse, vUv);
  vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, o.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, o.y)).rgb + texture2D(tDiffuse, vUv + vec2(o.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(o.x, 0.0)).rgb;
  gl_FragColor = vec4(clamp(c.rgb + amount * (4.0 * c.rgb - n), 0.0, 1.0), c.a);`,

    sobel: `vec2 o = 1.0 / resolution;
  float tl = luma(texture2D(tDiffuse, vUv + vec2(-o.x, o.y)).rgb), t = luma(texture2D(tDiffuse, vUv + vec2(0.0, o.y)).rgb), tr = luma(texture2D(tDiffuse, vUv + o).rgb);
  float l = luma(texture2D(tDiffuse, vUv - vec2(o.x, 0.0)).rgb), r = luma(texture2D(tDiffuse, vUv + vec2(o.x, 0.0)).rgb);
  float bl = luma(texture2D(tDiffuse, vUv - o).rgb), b = luma(texture2D(tDiffuse, vUv - vec2(0.0, o.y)).rgb), br = luma(texture2D(tDiffuse, vUv + vec2(o.x, -o.y)).rgb);
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br, gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  float e = clamp(sqrt(gx * gx + gy * gy) * strength, 0.0, 1.0);
  vec4 c = texture2D(tDiffuse, vUv);
  vec3 edges = invert ? vec3(1.0 - e) : vec3(e);
  gl_FragColor = vec4(mix(edges, invert ? c.rgb * (1.0 - e) : c.rgb + e, blend), c.a);`,

    ascii: `vec2 px = vUv * resolution;
  vec2 cellp = floor(px / size) * size;
  vec3 c = texture2D(tDiffuse, (cellp + size * 0.5) / resolution).rgb;
  float g = luma(c);
  int n = 4096;
  if (g > 0.15) n = 65600;
  if (g > 0.25) n = 332772;
  if (g > 0.35) n = 15255086;
  if (g > 0.45) n = 23385164;
  if (g > 0.55) n = 15252014;
  if (g > 0.65) n = 13199452;
  if (g > 0.78) n = 11512810;
  vec2 p = mod(px / (size * 0.5), 2.0) - vec2(1.0);
  p = floor(p * vec2(-4.0, 4.0) + 2.5);
  float ch = 0.0;
  if (clamp(p.x, 0.0, 4.0) == p.x && clamp(p.y, 0.0, 4.0) == p.y) { int a = int(round(p.x) + 5.0 * round(p.y)); if (((n >> a) & 1) == 1) ch = 1.0; }
  gl_FragColor = vec4((colored ? c * 1.2 : color) * ch, 1.0);`,

    kaleidoscope: `float aspect = resolution.x / resolution.y;
  vec2 p = vUv - 0.5; p.x *= aspect;
  float r = length(p), a = atan(p.y, p.x) + radians(angle), tau = 2.0 * PI / sides;
  a = mod(a, tau); a = abs(a - tau * 0.5);
  p = r * vec2(cos(a), sin(a)); p.x /= aspect;
  gl_FragColor = texture2D(tDiffuse, clamp(0.5 + p, 0.0, 1.0));`,

    heat_haze: `vec2 q = vUv * scale + vec2(0.0, time * speed);
  vec2 off = vec2(vnoise(q) - 0.5, vnoise(q + 17.3) - 0.5) * 2.0 * amount;
  gl_FragColor = texture2D(tDiffuse, clamp(vUv + off, 0.0, 1.0));`,

    ripple: `vec2 p = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  float r = length(p);
  vec2 dir = r > 0.0 ? p / r : vec2(0.0);
  float w = sin(r * frequency - time * speed * 2.0) * amount * smoothstep(0.0, 0.1, r);
  gl_FragColor = texture2D(tDiffuse, clamp(vUv + dir * w, 0.0, 1.0));`,

    glitch: `float t = floor(time * speed);
  vec2 blk = floor(vUv * resolution / blockSize);
  float h = hash12(vec2(blk.y, t));
  vec2 uv = vUv;
  if (h < amount * 0.35) uv.x += (hash12(vec2(blk.y * 7.1, t + 3.0)) - 0.5) * amount * 0.25;
  if (hash12(blk + t) < amount * 0.08) uv = floor(uv * resolution / blockSize) * blockSize / resolution;
  float split = amount * 0.02 * (hash12(vec2(t, 9.0)) - 0.5);
  vec4 c = texture2D(tDiffuse, uv);
  c.r = texture2D(tDiffuse, uv + vec2(split, 0.0)).r;
  c.b = texture2D(tDiffuse, uv - vec2(split, 0.0)).b;
  if (hash12(blk * 1.7 + t * 3.0) < amount * 0.03) c.rgb = 1.0 - c.rgb;
  gl_FragColor = c;`,

    scanlines: `vec4 c = texture2D(tDiffuse, vUv);
  float s = 0.5 + 0.5 * sin((vUv.y * count + time * speed) * 2.0 * PI);
  gl_FragColor = vec4(c.rgb * (1.0 - strength * s), c.a);`,

    crt: `vec2 p = vUv * 2.0 - 1.0;
  vec2 off = abs(p.yx) * curvature;
  p += p * off * off;
  vec2 uv = p * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 col = texture2D(tDiffuse, uv).rgb;
  float s = 0.5 + 0.5 * sin(uv.y * resolution.y * PI / 1.5);
  col *= mix(1.0, 0.4 + 0.6 * s, scan);
  int m = int(mod(gl_FragCoord.x, 3.0));
  vec3 mk = m == 0 ? vec3(1.0, 0.6, 0.6) : m == 1 ? vec3(0.6, 1.0, 0.6) : vec3(0.6, 0.6, 1.0);
  col *= mix(vec3(1.0), mk * 1.25, mask);
  col *= mix(1.0, pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.3), vignette);
  col *= 1.0 - flicker * (0.5 + 0.5 * sin(time * 110.0));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    pixelate: `vec2 cell = max(size, 1.0) / resolution;
  gl_FragColor = texture2D(tDiffuse, cell * (floor(vUv / cell) + 0.5));`,

    dither: `const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  vec2 cell = floor(gl_FragCoord.xy / scale);
  vec3 c = texture2D(tDiffuse, (cell * scale + scale * 0.5) / resolution).rgb;
  if (mono) c = vec3(luma(c));
  int i = int(mod(cell.x, 4.0)) + 4 * int(mod(cell.y, 4.0));
  float th = (B[i] + 0.5) / 16.0 - 0.5;
  float n = max(levels - 1.0, 1.0);
  gl_FragColor = vec4(clamp(floor(c * n + th + 0.5) / n, 0.0, 1.0), 1.0);`,

    depth_fog: `vec4 c = texture2D(tDiffuse, vUv);
  float d = texture2D(tDepth, vUv).x;
  float f = d >= 0.99999 ? amount : smoothstep(start, max(end, start + 0.01), linDepth(vUv)) * amount;
  gl_FragColor = vec4(mix(c.rgb, color, f), c.a);`,

    god_rays: `vec4 c = texture2D(tDiffuse, vUv);
  vec2 delta = (vUv - lightUv) * density / 60.0;
  vec2 uv = vUv; float illum = 1.0; vec3 acc = vec3(0.0);
  for (int i = 0; i < 60; i++) {
    uv -= delta;
    vec2 cu = clamp(uv, 0.0, 1.0);
    float sky = step(0.99999, texture2D(tDepth, cu).x);
    vec3 s = texture2D(tDiffuse, cu).rgb;
    float b = max(0.0, luma(s) - threshold) / (1.0 - threshold + 1e-3);
    float near = smoothstep(0.7, 0.0, distance(cu * vec2(resolution.x / resolution.y, 1.0), lightUv * vec2(resolution.x / resolution.y, 1.0)));
    acc += s * b * b * mix(0.25, 1.0, sky) * near * illum;
    illum *= decay;
  }
  gl_FragColor = vec4(c.rgb + acc / 60.0 * strength * lightOn, c.a);`,

    pencil: `vec3 src = texture2D(tDiffuse, vUv).rgb;
  float L = luma(src);
  vec2 px = vUv * resolution;
  float sp = 7.0 / hatchDensity, a = radians(hatchAngle);
  float grain = 0.5 * vnoise(px * 0.7) + 0.5 * vnoise(px * 0.23);
  float h = 0.0;
  for (int k = 0; k < 3; k++) {
    float ang = a + float(k) * 1.05, s = sp * (k == 2 ? 0.7 : 1.0);
    vec2 dir = vec2(cos(ang), sin(ang));
    float v = dot(px, vec2(-dir.y, dir.x)) + vnoise(px * 0.06 + float(k) * 7.0) * 2.0;
    float f = abs(fract(v / s) - 0.5) * s;
    float line = 1.0 - smoothstep(0.45, 1.3, f);
    float th = k == 0 ? smoothstep(0.88, 0.6, L) : k == 1 ? smoothstep(0.62, 0.36, L) : smoothstep(0.38, 0.12, L);
    h = max(h, line * th);
  }
  h *= (0.6 + 0.4 * vnoise(px * 0.015)) * smoothstep(0.1, 0.55, grain + 0.25 * (1.0 - paperGrain));
  vec3 paper = paperColor * (1.0 - paperGrain * 0.14 * grain);
  vec3 tinted = mix(vec3(luma(src)), src, 1.4) * 0.9;
  vec3 lead = mix(pencilColor, tinted, colorAmount);
  vec3 col = mix(paper, lead, clamp(h * 0.85, 0.0, 1.0));
  col = mix(col, col * mix(vec3(1.0), clamp(src / max(L, 0.08), 0.0, 1.6), 0.6), colorAmount * 0.6);
  float e = edgeAt(vUv, lineThickness) * lineStrength * (0.75 + 0.25 * grain);
  col = mix(col, pencilColor * 0.9, clamp(e, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);`,

    rain_on_lens: `float aspect = resolution.x / resolution.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  float t = time * speed;
  vec2 off = vec2(0.0); float inDrop = 0.0, edge = 0.0;
  // Small beads that form and evaporate in place.
  {
    float sc = 16.0 / size;
    vec2 q = p * sc, id = floor(q), f = fract(q) - 0.5;
    float h = hash12(id * 1.37 + 4.0);
    float life = fract(t * 0.06 + h * 7.0);
    float on = step(h, amount * 0.8) * smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.6, life);
    vec2 c = (vec2(hash12(id + 1.3), hash12(id + 8.1)) - 0.5) * 0.5;
    float r = (0.1 + 0.18 * hash12(id + 5.5)) * on;
    vec2 d = f - c;
    float m = r > 0.0 ? smoothstep(r, r * 0.6, length(d)) : 0.0;
    off -= d / sc * m * 2.5; inDrop = max(inDrop, m); edge = max(edge, m * smoothstep(0.3, 1.0, length(d) / max(r, 1e-4)));
  }
  // Bigger drops that run down in columns, leaving a trail of beads.
  float cols = 9.0 / size;
  float cx = floor(p.x * cols);
  for (int k = 0; k < 2; k++) {
    float h = hash12(vec2(cx, 3.0 + float(k) * 11.0));
    if (h > amount) continue;
    float y = 1.15 - fract(t * (0.04 + 0.07 * h) + h + float(k) * 0.5) * 1.4;
    float x = (cx + 0.5 + 0.22 * sin(y * 11.0 + h * 6.0)) / cols;
    float r = 0.022 * size * (0.8 + 0.4 * h);
    vec2 d = (p - vec2(x, y)) * vec2(1.0, 0.85);
    float m = smoothstep(r, r * 0.65, length(d));
    off -= d * m * 2.5; inDrop = max(inDrop, m); edge = max(edge, m * smoothstep(0.35, 1.0, length(d) / r));
    float above = p.y - y;
    if (above > 0.0 && above < 0.3) {
      float by = above * 45.0 / size, bead = fract(by) - 0.5;
      float br = r * 0.35 * (0.5 + 0.5 * hash12(vec2(cx, floor(by))));
      vec2 bd = vec2(p.x - x, bead * 0.4 / (45.0 / size) * 2.5);
      float bm = step(0.45, hash12(vec2(cx * 3.0, floor(by)))) * smoothstep(br, br * 0.5, length(bd)) * smoothstep(0.3, 0.05, above);
      off -= bd * bm * 2.0; inDrop = max(inDrop, bm);
    }
  }
  off.x /= aspect;
  vec3 base = texture2D(tDiffuse, vUv).rgb;
  vec3 fogged = base;
  if (blur > 0.0) {
    vec3 acc = base; float rad = blur * 7.0;
    for (int i = 1; i < 12; i++) { float fi = float(i), a = fi * 2.39996, rr = sqrt(fi / 12.0) * rad; acc += texture2D(tDiffuse, clamp(vUv + vec2(cos(a), sin(a)) * rr / resolution, 0.0, 1.0)).rgb; }
    fogged = mix(base, acc / 12.0 * 0.92 + 0.06, clamp(blur * 1.2, 0.0, 1.0) * clamp(amount * 1.5, 0.0, 1.0));
  }
  vec3 drop = texture2D(tDiffuse, clamp(vUv + off, 0.0, 1.0)).rgb * 1.04;
  drop *= 1.0 - 0.3 * edge;
  gl_FragColor = vec4(clamp(mix(fogged, drop, inDrop), 0.0, 1.0), 1.0);`,

    rain_overlay: `vec4 c = texture2D(tDiffuse, vUv);
  float aspect = resolution.x / resolution.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  float a = radians(angle);
  vec2 q = vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a));
  float acc = 0.0;
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float cols = 70.0 + fl * 55.0;
    float x = q.x * cols, cx = floor(x);
    float h = hash12(vec2(cx, fl * 7.0 + 1.0));
    if (h > density) continue;
    float sp = (1.2 + 1.3 * hash12(vec2(cx, fl + 20.0)) + fl * 0.4) * speed;
    float s = fract(q.y * (1.6 + fl * 0.6) / streak + time * sp + h * 13.0);
    float seg = smoothstep(0.0, 0.03, s) * (1.0 - smoothstep(0.03, 0.3, s));
    float lx = abs(fract(x) - 0.5 - (hash12(vec2(cx, fl + 40.0)) - 0.5) * 0.6);
    float line = smoothstep(0.12 + fl * 0.05, 0.0, lx);
    acc += line * seg * (0.55 + 0.45 * h) * (1.0 - fl * 0.25);
  }
  vec3 sc = mix(vec3(0.82, 0.87, 0.95), c.rgb + 0.4, 0.3);
  gl_FragColor = vec4(clamp(mix(c.rgb, sc, clamp(acc * brightness * 1.6, 0.0, 1.0)), 0.0, 1.0), c.a);`,

    underwater: `float t = time * speed;
  vec2 uv = vUv + distortion * 0.012 * vec2(sin(vUv.y * 17.0 + t * 1.7) + 0.5 * sin(vUv.x * 29.0 + t * 2.3), cos(vUv.x * 14.0 + t * 1.3) + 0.5 * sin(vUv.y * 23.0 - t * 1.9));
  vec3 c = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
  vec3 tint = mix(c, c * color * 1.9, amount * 0.85);
  float depth = amount * (0.25 + 0.5 * (1.0 - vUv.y));
  tint = mix(tint, color * (0.3 + 0.7 * vUv.y), depth);
  vec2 cp = vUv * vec2(resolution.x / resolution.y, 1.0) * 5.0;
  float cst = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 w = cp * (1.0 + fi * 0.6) + vec2(vnoise(cp * 0.8 + t * 0.35 + fi * 5.0), vnoise(cp * 0.8 - t * 0.3 + 3.0 + fi)) * 2.2;
    float v = 0.5 * (sin(w.x * 2.0 + t * (1.0 + fi * 0.3)) + sin(w.y * 2.3 - t * 0.8));
    cst += pow(1.0 - abs(v), 7.0);
  }
  tint += vec3(0.75, 1.0, 0.95) * cst * 0.3 * caustics * (0.35 + 0.65 * vUv.y) * (0.4 + luma(c));
  vec2 d = vUv - 0.5;
  tint *= 1.0 - amount * 0.35 * smoothstep(0.25, 0.75, length(d));
  gl_FragColor = vec4(clamp(tint, 0.0, 1.0), 1.0);`,

    wind_streaks: `float a = radians(angle);
  vec2 dir = vec2(cos(a), sin(a));
  float aspect = resolution.x / resolution.y;
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  vec3 acc = vec3(0.0);
  vec2 sdir = dir / vec2(aspect, 1.0);
  for (int i = 0; i < 12; i++) { float fi = float(i) / 11.0 - 0.8; acc += texture2D(tDiffuse, clamp(vUv + sdir * fi * streak * 0.025 * amount, 0.0, 1.0)).rgb; }
  vec3 col = mix(c, acc / 12.0, amount * 0.8);
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  float across = dot(p, vec2(-dir.y, dir.x)) * 110.0;
  float row = floor(across);
  float h = hash12(vec2(row, 1.7));
  float along = dot(p, dir) * 2.5 / streak - time * speed * (1.5 + 2.0 * h) + h * 10.0;
  float seg = fract(along);
  float on = step(hash12(vec2(row, floor(along))), 0.2 + 0.3 * amount);
  float sk = on * smoothstep(0.1, 0.9, seg) * (1.0 - smoothstep(0.9, 0.96, seg));
  float line = smoothstep(0.35, 0.0, abs(fract(across) - 0.5));
  col += vec3(1.0) * sk * line * amount * 0.45 * (0.5 + h);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    lightning: `vec4 c = texture2D(tDiffuse, vUv);
  float rate = frequency / 10.0;
  float f = 0.0;
  if (rate > 0.001) {
    float x = time * rate, slot = floor(x);
    float start = hash12(vec2(slot, 3.7)) * 0.6;
    float on = step(hash12(vec2(slot, 9.1)), 0.9);
    float s = (fract(x) - start) / rate;
    if (s >= 0.0) f = on * (exp(-s * 14.0) + 0.7 * step(0.1, s) * exp(-max(s - 0.1, 0.0) * 18.0) + 0.45 * step(0.22, s) * exp(-max(s - 0.22, 0.0) * 9.0));
  }
  float k = f * brightness;
  vec3 col = c.rgb * (1.0 + k * 0.9) + color * k * (0.25 + 0.35 * vUv.y);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);`,

    toon: `vec4 c = texture2D(tDiffuse, vUv);
  float e = lineThickness > 0.0 ? edgeAt(vUv, lineThickness) * lineStrength : 0.0;
  gl_FragColor = vec4(mix(c.rgb, lineColor, clamp(e, 0.0, 1.0)), c.a);`,

    lens_flare: `vec4 c = texture2D(tDiffuse, vUv);
  float aspect = resolution.x / resolution.y;
  vec2 tc = 1.0 - vUv;
  vec2 gv = (vec2(0.5) - tc) * spacing;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (float(i) >= ghosts) break;
    vec2 o = tc + gv * float(i);
    float w = pow(max(1.0 - length((vec2(0.5) - o) * vec2(aspect, 1.0)) / (0.7071 * aspect), 0.0), 6.0);
    vec2 dir = normalize(gv + 1e-5) * chroma;
    float br = 3.0 + float(i) * 2.0;
    vec3 s = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      vec2 j = vec2(cos(float(k) * 1.5708 + 0.4), sin(float(k) * 1.5708 + 0.4)) * br / resolution;
      s += vec3(fxBrightSoft(o + j - dir, threshold).r, fxBrightSoft(o + j, threshold).g, fxBrightSoft(o + j + dir, threshold).b);
    }
    vec3 hue = fxHsv(vec3(fract(0.08 + float(i) * 0.17), 0.45, 1.0));
    acc += s * 0.25 * w * hue;
  }
  vec2 hd = vec2(0.5) - tc; hd.x *= aspect;
  vec2 hv = normalize(hd + 1e-5) * haloWidth; hv.x /= aspect;
  vec2 ho = tc + hv;
  float hw = pow(max(1.0 - length((vec2(0.5) - ho) * vec2(aspect, 1.0)) / (0.7071 * aspect), 0.0), 4.0);
  vec2 hdir = normalize(hv + 1e-5) * chroma * 2.0;
  vec3 hs = vec3(fxBrightSoft(ho - hdir, threshold).r, fxBrightSoft(ho, threshold).g, fxBrightSoft(ho + hdir, threshold).b);
  acc += hs * hw * halo;
  gl_FragColor = vec4(c.rgb + acc * fxLin(tint) * strength, c.a);`,

    anamorphic: `vec4 c = texture2D(tDiffuse, vUv);
  float dith = fxIGN(gl_FragCoord.xy);
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int i = -24; i <= 24; i++) {
    float f = (float(i) + dith - 0.5) / 24.0;
    float w = exp(-abs(f) * 4.0);
    acc += fxBrightSoft(vUv + vec2(f * streak * 0.5, 0.0), threshold) * w; ws += w;
  }
  float l = luma(acc / ws);
  gl_FragColor = vec4(c.rgb + fxLin(color) * l * 3.0 * strength, c.a);`,

    bokeh_dof: `float scale = aperture * focus * 2.0;
  float d0 = linDepth(vUv);
  float c0 = clamp(abs(1.0 / focus - 1.0 / d0) * scale, 0.0, 1.0) * maxBlur;
  vec3 col = texture2D(tDiffuse, vUv).rgb;
  float tot = 1.0, rad = 1.0, ang = fxIGN(gl_FragCoord.xy) * 6.2832;
  for (int i = 0; i < 180; i++) {
    if (rad >= maxBlur) break;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * rad / resolution;
    vec3 sc = texture2D(tDiffuse, tc).rgb;
    float sd = linDepth(tc);
    float ss = clamp(abs(1.0 / focus - 1.0 / sd) * scale, 0.0, 1.0) * maxBlur;
    if (sd > d0) ss = clamp(ss, 0.0, c0 * 2.0);
    float pr = 1.0;
    if (blades >= 3.0) { float seg = 6.2832 / floor(blades); pr = cos(PI / floor(blades)) / cos(mod(ang + rotation * 0.01745, seg) - seg * 0.5); }
    float m = smoothstep(rad / pr - 0.5, rad / pr + 0.5, ss);
    col += mix(col / tot, sc, m); tot += 1.0;
    ang += 2.39996; rad += 1.0 / rad;
  }
  gl_FragColor = vec4(col / tot, 1.0);`,

    height_fog: `vec4 c = texture2D(tDiffuse, vUv);
  float d = texture2D(tDepth, vUv).x;
  bool sky = d >= 0.99999;
  vec3 ro = camPos();
  vec3 wp = worldPos(vUv, sky ? 0.9999 : d);
  vec3 rd = wp - ro; float dist = length(rd); rd /= max(dist, 1e-4);
  if (sky) dist = 400.0;
  dist = max(dist - start, 0.0);
  float k = max(falloff, 0.001);
  float base = density * exp(clamp(-(ro.y - baseHeight) * k, -30.0, 30.0));
  float amt = abs(rd.y) < 1e-4 ? base * dist : base * (1.0 - exp(clamp(-dist * rd.y * k, -30.0, 30.0))) / (rd.y * k);
  float f = 1.0 - exp(-max(amt, 0.0));
  if (sky) f *= skyAmount;
  vec3 sd = normalize(sunDir + vec3(0.0, 1e-4, 0.0));
  float sg = pow(max(dot(rd, sd), 0.0), 8.0) * sunGlow;
  vec3 fc = fxLin(color) + fxLin(sunColor) * sg;
  gl_FragColor = vec4(mix(c.rgb, fc, clamp(f, 0.0, 1.0)), c.a);`,

    painterly: `vec2 px = vUv * resolution;
  vec2 uv = vUv + (vec2(vnoise(px * 0.08), vnoise(px * 0.08 + 19.1)) - 0.5) * strokes * 3.0 / resolution;
  vec3 col = fxKuwahara(uv, radius);
  col = mix(vec3(luma(col)), col, 1.0 + saturation);
  float weave = 0.5 + 0.5 * sin(px.x * 1.7) * sin(px.y * 1.7);
  float grain = vnoise(px * 0.9);
  col *= 1.0 - canvas * (0.07 * weave + 0.06 * grain);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    watercolor: `vec2 px = vUv * resolution;
  vec2 wob = vec2(fbm(px * 0.012), fbm(px * 0.012 + 7.3)) - 0.5;
  vec2 uv = vUv + wob * bleed * 14.0 / resolution;
  vec3 col = fxKuwahara(uv, radius);
  vec2 o = 2.0 / resolution;
  float gx = luma(texture2D(tDiffuse, uv + vec2(o.x, 0.0)).rgb) - luma(texture2D(tDiffuse, uv - vec2(o.x, 0.0)).rgb);
  float gy = luma(texture2D(tDiffuse, uv + vec2(0.0, o.y)).rgb) - luma(texture2D(tDiffuse, uv - vec2(0.0, o.y)).rgb);
  float edge = smoothstep(0.02, 0.25, length(vec2(gx, gy)));
  col *= 1.0 - edgeDarkening * 0.45 * edge;
  float g = fbm(px * 0.35);
  col = mix(col, col * col, granulation * 0.5 * g);
  float l = luma(col);
  col = mix(col, paperColor, whiteness * smoothstep(0.7, 1.0, l));
  float paper = fbm(px * 0.08) * 0.6 + vnoise(px * 0.7) * 0.4;
  col *= mix(vec3(1.0), paperColor, 0.5) * (0.94 + 0.08 * paper);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    ink_comic: `vec2 px = vUv * resolution;
  vec2 jit = vec2(vnoise(px * 0.05), vnoise(px * 0.05 + 11.0)) - 0.5;
  float e = edgeAt(vUv + jit * wobble * 3.0 / resolution, lineThickness);
  vec3 src = texture2D(tDiffuse, vUv).rgb;
  float L = luma(src);
  float n = max(levels - 1.0, 1.0);
  float Lq = floor(L * n + 0.5) / n;
  vec3 bands = src * (Lq / max(L, 1e-3));
  bands = mix(vec3(luma(bands)), bands, 1.0 + saturation);
  float sp = 6.0 / hatchDensity;
  float v1 = dot(px, vec2(0.7071, 0.7071)) + jit.x * 4.0;
  float v2 = dot(px, vec2(0.7071, -0.7071)) + jit.y * 4.0;
  float l1 = 1.0 - smoothstep(0.5, 1.3, abs(fract(v1 / sp) - 0.5) * sp);
  float l2 = 1.0 - smoothstep(0.5, 1.3, abs(fract(v2 / sp) - 0.5) * sp);
  float h = l1 * smoothstep(0.5, 0.25, L) + l2 * smoothstep(0.28, 0.08, L);
  if (isSky(vUv)) h = 0.0;
  vec3 col = mix(bands, inkColor, clamp(h * hatching, 0.0, 1.0) * 0.85);
  col = mix(col, inkColor, clamp(e * 1.2, 0.0, 1.0));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    one_bit: `vec2 cell = floor(gl_FragCoord.xy / scale);
  vec2 cuv = (cell * scale + scale * 0.5) / resolution;
  float L = luma(texture2D(tDiffuse, cuv).rgb) + brightness;
  L = clamp((L - 0.5) * (1.0 + contrast) + 0.5, 0.0, 1.0);
  float t = pattern == 0 ? fxBayer8(cell) : pattern == 1 ? fxIGN(cell) : abs(fract(dot(cell, vec2(0.7071)) / 4.0) - 0.5) * 2.0;
  float b = L > t ? 1.0 : 0.0;
  if (lines > 0.0) b = mix(b, 0.0, step(0.5, edgeAt(cuv, lineThickness) * lines));
  gl_FragColor = vec4(mix(dark, light, b), 1.0);`,

    palette: `vec2 cell = floor(gl_FragCoord.xy / pixelSize);
  vec3 src = texture2D(tDiffuse, (cell * pixelSize + pixelSize * 0.5) / resolution).rgb;
  float L = clamp((luma(src) - 0.5) * (1.0 + contrast) + 0.5, 0.0, 1.0);
  float v = L * 3.0 + (fxBayer4(cell) - 0.5) * dither;
  int k = int(clamp(floor(v + 0.5), 0.0, 3.0));
  gl_FragColor = vec4(fxPalette(palette, k), 1.0);`,

    neon_edges: `vec4 c = texture2D(tDiffuse, vUv);
  float e = edgeAt(vUv, thickness);
  vec3 ec = fxLin(color);
  if (colorMode == 1) ec = fxLin(texture2D(tNormal, vUv).rgb) * 1.5;
  else if (colorMode == 2) { vec3 wp = worldPos(vUv, texture2D(tDepth, vUv).x); ec = fxLin(0.5 + 0.5 * cos(6.2832 * (wp.y * 0.15 + wp.x * 0.05 + time * 0.1 + vec3(0.0, 0.33, 0.67)))); }
  gl_FragColor = vec4(c.rgb * (1.0 - darken) + ec * e * intensity, c.a);`,

    hologram: `float t = time;
  vec2 uv = vUv;
  float row = floor(uv.y * 60.0), tick = floor(t * 8.0);
  uv.x += step(0.97, hash12(vec2(row, tick))) * glitch * (hash12(vec2(tick, 3.0)) - 0.5) * 0.08;
  vec3 src = texture2D(tDiffuse, uv).rgb;
  bool sky = isSky(uv);
  vec3 n = texture2D(tNormal, uv).xyz * 2.0 - 1.0;
  float fr = pow(1.0 - clamp(abs(n.z), 0.0, 1.0), 2.0);
  vec3 col = color * (0.2 + 1.1 * luma(src));
  if (!sky) col += color * fr * rim;
  col *= 1.0 - scanlines * 0.45 * (0.5 + 0.5 * sin(vUv.y * resolution.y * 0.5 - t * 12.0));
  col += color * smoothstep(0.015, 0.0, abs(fract(vUv.y - t * 0.15) - 0.5)) * 0.35;
  col *= 1.0 - flicker * 0.35 * step(0.8, hash12(vec2(floor(t * 20.0), 1.0)));
  if (sky) col *= 1.0 - fade;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    thermal: `vec3 src = fxBlur(vUv, 1.5);
  float near = isSky(vUv) ? 0.0 : 1.0 - clamp(linDepth(vUv) / max(range, 0.1), 0.0, 1.0);
  float h = mix(luma(src), near, heatFromDepth);
  if (isSky(vUv)) h *= 0.3;
  h = clamp((h - 0.5) * contrast + 0.5, 0.0, 1.0);
  h += (hash12(gl_FragCoord.xy + fract(time * 13.0) * 300.0) - 0.5) * grain * 0.12;
  gl_FragColor = vec4(fxHeat(palette, h), 1.0);`,

    night_vision: `vec3 src = texture2D(tDiffuse, vUv).rgb;
  float glow = max(luma(fxBlur(vUv, 6.0)) * gain - 0.6, 0.0);
  float L = 1.0 - exp(-(luma(src) * gain + glow * 1.2) * 1.6);
  L += (hash12(gl_FragCoord.xy + fract(time * 43.0) * 400.0) - 0.5) * grain * 0.35;
  L = pow(smoothstep(0.02, 1.0, L), 1.6);
  L *= 0.93 + 0.07 * sin(vUv.y * resolution.y * 1.2);
  vec3 col = color * L + vec3(0.06, 0.12, 0.06) * L * L;
  vec2 d = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  float m = 1.0;
  if (scope == 1) m = smoothstep(0.49, 0.44, length(d));
  else if (scope == 2) m = max(smoothstep(0.4, 0.36, length(d - vec2(0.24, 0.0))), smoothstep(0.4, 0.36, length(d + vec2(0.24, 0.0))));
  gl_FragColor = vec4(clamp(col * m, 0.0, 1.0), 1.0);`,

    scan_pulse: `vec4 c = texture2D(tDiffuse, vUv);
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.99999) { gl_FragColor = c; return; }
  vec3 wp = worldPos(vUv, d);
  float dist = length(wp.xz - vec2(centerX, centerZ));
  float r = mod(time, max(interval, 0.1)) * speed;
  float trail = step(dist, r) * smoothstep(width, 0.0, r - dist);
  float front = smoothstep(width * 0.12 + 0.02, 0.0, abs(r - dist));
  float fadeOut = 1.0 - smoothstep(maxDistance * 0.6, maxDistance, r);
  vec3 gq = wp / max(gridSize, 0.01);
  vec3 gl3 = abs(fract(gq - 0.5) - 0.5) / max(fwidth(gq), vec3(1e-4));
  float g = 1.0 - clamp(min(min(gl3.x, gl3.y), gl3.z), 0.0, 1.0);
  gl_FragColor = vec4(c.rgb + color * (front * 1.2 + trail * 0.3 + g * grid * trail) * fadeOut, c.a);`,

    film_look: `float t = floor(time * 24.0);
  vec2 uv = vUv + (vec2(vnoise(vec2(t * 0.37, 1.0)), vnoise(vec2(2.0, t * 0.41))) - 0.5) * weave * 4.0 / resolution;
  vec3 c = texture2D(tDiffuse, uv).rgb;
  vec3 hb = vec3(0.0);
  for (int i = 0; i < 16; i++) { float fi = float(i) + 0.5, a = fi * 2.39996, r = sqrt(fi / 16.0) * 14.0; hb += fxBright(uv + vec2(cos(a), sin(a)) * r / resolution, 0.7); }
  c += halationColor * luma(hb / 16.0) * halation * 2.5;
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
  c = fade + c * (1.0 - fade);
  c *= vec3(1.0 + 0.06 * warmth, 1.0, 1.0 - 0.08 * warmth);
  vec2 gp = gl_FragCoord.xy / grainSize + t * 17.0;
  vec3 g = vec3(vnoise(gp), vnoise(gp + 31.7), vnoise(gp + 57.3)) - 0.5;
  g = mix(vec3(g.r), g, 0.35);
  float L = luma(c);
  c += g * grain * 0.3 * (4.0 * L * (1.0 - L) + 0.15);
  vec2 d = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  c *= 1.0 - vignette * smoothstep(0.3, 1.0, length(d) * 1.2);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);`,

    vhs: `float t = time;
  vec2 uv = vUv;
  float line = floor(uv.y * resolution.y * 0.5);
  uv.x += (hash12(vec2(line, floor(t * 30.0))) - 0.5) * jitter * 4.0 / resolution.x;
  float band = 1.0 - fract(t * 0.07);
  float inBand = smoothstep(0.06, 0.0, abs(uv.y - band)) * tracking;
  uv.x += inBand * (vnoise(vec2(uv.y * 200.0, t * 20.0)) - 0.5) * 0.04;
  float hs = smoothstep(0.035, 0.0, uv.y) * amount;
  uv.x += hs * (0.02 + 0.015 * sin(uv.y * 400.0 + t * 50.0));
  vec3 yiq = fxToYiq(texture2D(tDiffuse, uv).rgb);
  vec2 ch = vec2(0.0);
  for (int i = 0; i < 8; i++) ch += fxToYiq(texture2D(tDiffuse, uv + vec2((float(i) - 2.0) * bleed * 3.0 / resolution.x, 0.0)).rgb).yz;
  yiq.yz = mix(yiq.yz, ch / 8.0, bleed) * (1.0 - 0.25 * amount);
  vec3 col = fxFromYiq(yiq);
  col += (hash12(gl_FragCoord.xy + fract(t * 7.0) * 500.0) - 0.5) * snow * 0.25;
  col += inBand * snow * step(0.7, hash12(vec2(gl_FragCoord.x * 0.05, floor(t * 30.0) + gl_FragCoord.y))) * 0.6;
  col = mix(col, col * vec3(1.03, 0.97, 1.06) + 0.03, amount);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    frost: `float aspect = resolution.x / resolution.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  vec2 q = abs(vUv - 0.5) * 2.0;
  float se = pow(pow(q.x, 4.0) + pow(q.y, 4.0), 0.25);
  float n = fbm(p * 6.0);
  float mask = smoothstep(1.0 - reach * 1.2, 1.1, se + (n - 0.5) * 0.6) * amount;
  vec2 off = (vec2(fbm(p * 25.0 + 3.1), fbm(p * 25.0 + 8.7)) - 0.5) * 0.03 * mask;
  vec3 base = fxBlur(clamp(vUv + off, 0.0, 1.0), blur * 10.0 * mask);
  float cr = fbm(p * 40.0);
  vec3 col = mix(base, color, mask * 0.4 + crystals * mask * smoothstep(0.55, 0.75, cr) * 0.5);
  col += color * crystals * mask * step(0.995, hash12(floor(p * resolution.y * 0.5))) * 0.6;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);`,

    snow_overlay: `vec4 c = texture2D(tDiffuse, vUv);
  float aspect = resolution.x / resolution.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  float acc = 0.0;
  for (int k = 0; k < 4; k++) {
    float fl = float(k);
    float sc = (3.0 + fl * 3.0) / size;
    vec2 q = p * sc;
    q.y += time * speed * (0.12 + 0.05 * fl) * sc;
    q.x += time * wind * 0.1 * sc + sin(time * 0.7 + fl) * 0.3;
    vec2 id = floor(q), f = fract(q) - 0.5;
    float h = hash12(id + fl * 17.3);
    if (h > density) continue;
    vec2 o = (vec2(hash12(id + 3.1 + fl), hash12(id + 7.7 + fl)) - 0.5) * 0.6;
    o.x += sin(time * (1.0 + h) + h * 6.28) * 0.15;
    float r = (0.06 + 0.06 * hash12(id + 1.9)) * (1.0 + (3.0 - fl) * 0.35);
    float soft = r * (0.25 + (3.0 - fl) * 0.22);
    acc += smoothstep(r, r - soft, length(f - o)) * (0.5 + 0.5 * h) * (0.55 + 0.15 * fl);
  }
  gl_FragColor = vec4(mix(c.rgb, vec3(0.96, 0.97, 1.0), clamp(acc * brightness, 0.0, 1.0)), c.a);`,

    sharpen_cas: `vec2 o = 1.0 / resolution;
  vec4 e4 = texture2D(tDiffuse, vUv);
  vec3 b = texture2D(tDiffuse, vUv + vec2(0.0, o.y)).rgb, d = texture2D(tDiffuse, vUv - vec2(o.x, 0.0)).rgb, e = e4.rgb;
  vec3 f = texture2D(tDiffuse, vUv + vec2(o.x, 0.0)).rgb, h = texture2D(tDiffuse, vUv - vec2(0.0, o.y)).rgb;
  vec3 mn = min(min(min(d, e), min(f, b)), h), mx = max(max(max(d, e), max(f, b)), h);
  vec3 amp = sqrt(clamp(min(mn, 2.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
  vec3 w = amp * (-1.0 / mix(8.0, 5.0, amount));
  gl_FragColor = vec4(clamp((b * w + d * w + f * w + h * w + e) / (1.0 + 4.0 * w), 0.0, 1.0), e4.a);`,

  };
  const GBUFFER_FX = new Set(["depth_fog","god_rays","pencil","toon","bokeh_dof","height_fog","ink_comic","one_bit","neon_edges","hologram","thermal","scan_pulse"]);
  const EXTRA_UNIFORMS = {"god_rays":"uniform vec2 lightUv;\nuniform float lightOn;\n"};

  /* ---- Registry entries (registry.js EFFECTS) ---- */
  const DEFS = [
    { id: "bloom", label: "Bloom", cat: "Light and lens", stage: "hdr", desc: "Glow around bright and emissive parts.",
      params: [N("strength", "Strength", 0, 3, 0.6, 0.01), N("radius", "Radius", 0, 1, 0.4, 0.01), N("threshold", "Threshold", 0, 2, 0.85, 0.01)] },
    { id: "selective_bloom", label: "Emissive glow", cat: "Light and lens", stage: "hdr", desc: "Bloom only from emissive (glowing) materials; the rest stays crisp.",
      params: [N("strength", "Strength", 0, 5, 1.5, 0.01), N("radius", "Radius", 0, 1, 0.5, 0.01)] },
    { id: "ao", label: "Ambient occlusion (GTAO)", cat: "Light and lens", stage: "hdr", desc: "Soft contact shadows in creases.",
      params: [N("radius", "Radius", 0.01, 2, 0.3, 0.01), N("intensity", "Intensity", 0, 2, 1, 0.01), N("thickness", "Thickness", 0.1, 10, 1, 0.1)] },
    { id: "god_rays", label: "God rays", cat: "Light and lens", stage: "ldr", desc: "Light shafts streaming from the sun or main light across the screen.",
      params: [N("strength", "Strength", 0, 2, 0.6, 0.01), N("decay", "Decay", 0.8, 1, 0.96, 0.005), N("density", "Length", 0.1, 1.5, 0.8, 0.01), N("threshold", "Brightness threshold", 0, 1, 0.75, 0.01)] },
    { id: "depth_fog", label: "Depth fog", cat: "Light and lens", stage: "ldr", desc: "Fades distant things into a color, measured from the camera.",
      params: [C("color", "Color", "#c9d3df"), N("start", "Start distance", 0, 200, 5, 0.5), N("end", "End distance", 1, 500, 40, 0.5), N("amount", "Amount", 0, 1, 0.8, 0.01)] },
    { id: "vignette", label: "Vignette", cat: "Light and lens", stage: "ldr", desc: "Darkens (or tints) the corners.",
      params: [N("amount", "Amount", 0, 1, 0.5, 0.01), N("softness", "Softness", 0.05, 1, 0.5, 0.01), C("color", "Color", "#000000")] },
    { id: "chromatic", label: "Chromatic aberration", cat: "Light and lens", stage: "ldr", desc: "Lens color fringes growing toward the edges.",
      params: [N("amount", "Amount", 0, 0.05, 0.006, 0.0005)] },
    { id: "lens_distortion", label: "Lens distortion", cat: "Light and lens", stage: "ldr", desc: "Barrel (positive) or pincushion (negative) bending.",
      params: [N("distortion", "Distortion", -1, 1, 0.25, 0.01), N("zoom", "Zoom", 0.5, 1.5, 1, 0.01)] },
    { id: "fisheye", label: "Fisheye", cat: "Light and lens", stage: "ldr", desc: "Strong wide-angle bulge.",
      params: [N("strength", "Strength", 0, 1, 0.5, 0.01)] },
    { id: "tilt_shift", label: "Tilt-shift", cat: "Light and lens", stage: "ldr", desc: "Sharp horizontal band, blurred above and below (miniature look).",
      params: [N("focus", "Focus height", 0, 1, 0.5, 0.01), N("band", "Sharp band", 0, 0.5, 0.12, 0.01), N("blur", "Blur (px)", 0, 20, 6, 0.5)] },
    { id: "afterimage", label: "Motion trails", cat: "Light and lens", stage: "ldr", desc: "Moving things leave fading trails (a cheap motion blur).",
      params: [N("damp", "Trail length", 0, 0.99, 0.9, 0.01)] },
    { id: "grade", label: "Color grading", cat: "Color", stage: "ldr", desc: "Exposure, contrast, saturation, warmth, tint, lift/gamma/gain, vignette.",
      params: [N("exposure", "Exposure", -2, 2, 0, 0.01), N("contrast", "Contrast", -1, 1, 0, 0.01), N("saturation", "Saturation", -1, 1, 0, 0.01), N("temperature", "Warmth", -1, 1, 0, 0.01), N("tint", "Tint", -1, 1, 0, 0.01), N("lift", "Lift (shadows)", -0.5, 0.5, 0, 0.01), N("gamma", "Gamma (midtones)", 0.2, 3, 1, 0.01), N("gain", "Gain (highlights)", 0, 2, 1, 0.01), N("vignette", "Vignette", 0, 1, 0, 0.01)] },
    { id: "lut", label: "Color look (LUT)", cat: "Color", stage: "ldr", desc: "3D lookup table: a built-in look or an imported .cube file.",
      params: [S("look", "Look", ["teal_orange","warm_film","cool_night","bleach_bypass","noir"], "teal_orange"), N("intensity", "Intensity", 0, 1, 1, 0.01)] },
    { id: "hue_saturation", label: "Hue and saturation", cat: "Color", stage: "ldr", desc: "Rotates hues and changes color strength.",
      params: [N("hue", "Hue shift (degrees)", -180, 180, 0, 1), N("saturation", "Saturation", -1, 1, 0, 0.01)] },
    { id: "brightness_contrast", label: "Brightness and contrast", cat: "Color", stage: "ldr", desc: "Simple brightness and contrast.",
      params: [N("brightness", "Brightness", -1, 1, 0, 0.01), N("contrast", "Contrast", -1, 1, 0, 0.01)] },
    { id: "sepia", label: "Sepia", cat: "Color", stage: "ldr", desc: "Old brown photo tone.",
      params: [N("amount", "Amount", 0, 1, 0.8, 0.01)] },
    { id: "duotone", label: "Duotone", cat: "Color", stage: "ldr", desc: "Maps dark to one color and light to another.",
      params: [C("dark", "Dark color", "#1d1147"), C("light", "Light color", "#ffcf6e"), N("amount", "Amount", 0, 1, 1, 0.01)] },
    { id: "posterize", label: "Posterize", cat: "Color", stage: "ldr", desc: "Reduces colors to a few flat levels.",
      params: [N("levels", "Levels", 2, 32, 6, 1)] },
    { id: "invert", label: "Invert", cat: "Color", stage: "ldr", desc: "Negative image.",
      params: [N("amount", "Amount", 0, 1, 1, 0.01)] },
    { id: "pencil", label: "Pencil sketch", cat: "Stylize", stage: "ldr", desc: "Hand-drawn look: outlines from shape edges and cross-hatching by brightness on paper.",
      params: [N("lineStrength", "Line strength", 0, 2, 1, 0.01), N("lineThickness", "Line thickness", 0.5, 4, 1.2, 0.1), N("hatchDensity", "Hatch density", 0.2, 3, 1, 0.01), N("hatchAngle", "Hatch angle", 0, 180, 45, 1), C("paperColor", "Paper color", "#f3eee2"), C("pencilColor", "Pencil color", "#2c2c33"), N("colorAmount", "Color amount", 0, 1, 0, 0.01), N("paperGrain", "Paper grain", 0, 1, 0.5, 0.01)] },
    { id: "toon", label: "Toon shading", cat: "Stylize", stage: "ldr", desc: "Cel shading: flat light bands on every material plus ink outlines.",
      params: [N("steps", "Light bands", 2, 6, 3, 1), N("lineThickness", "Line thickness", 0, 4, 1.2, 0.1), N("lineStrength", "Line strength", 0, 2, 1, 0.01), C("lineColor", "Line color", "#111111")] },
    { id: "sobel", label: "Edge detect", cat: "Stylize", stage: "ldr", desc: "Sobel edges of the image; invert for dark lines on white.",
      params: [N("strength", "Strength", 0, 3, 1, 0.01), N("blend", "Mix with image", 0, 1, 0, 0.01), B("invert", "Dark lines on white", false)] },
    { id: "halftone", label: "Halftone", cat: "Stylize", stage: "ldr", desc: "Printed color dots.",
      params: [S("shape", "Shape", ["dot","ellipse","line","square"], "dot"), N("radius", "Dot size", 1, 25, 4, 0.5), N("scatter", "Scatter", 0, 1, 0, 0.01), N("blending", "Mix with image", 0, 1, 1, 0.01), B("greyscale", "Black and white", false)] },
    { id: "dotscreen", label: "Dot screen", cat: "Stylize", stage: "ldr", desc: "Black and white newspaper dots.",
      params: [N("scale", "Scale", 0.1, 4, 1, 0.01), N("angle", "Angle", 0, 180, 30, 1)] },
    { id: "ascii", label: "ASCII art", cat: "Stylize", stage: "ldr", desc: "Draws the image with text characters.",
      params: [N("size", "Cell size (px)", 4, 32, 10, 1), B("colored", "Keep colors", true), C("color", "Text color", "#66ff88")] },
    { id: "kaleidoscope", label: "Kaleidoscope", cat: "Stylize", stage: "ldr", desc: "Mirrors the image into symmetric wedges.",
      params: [N("sides", "Sides", 2, 16, 6, 1), N("angle", "Angle", 0, 360, 0, 1)] },
    { id: "sharpen", label: "Sharpen", cat: "Stylize", stage: "ldr", desc: "Crisper detail.",
      params: [N("amount", "Amount", 0, 3, 0.6, 0.01)] },
    { id: "heat_haze", label: "Heat haze", cat: "Distort", stage: "ldr", desc: "Wobbling air like heat or underwater.",
      params: [N("amount", "Amount", 0, 0.05, 0.006, 0.0005), N("scale", "Scale", 1, 40, 10, 0.5), N("speed", "Speed", 0, 5, 1, 0.01)] },
    { id: "ripple", label: "Water ripple", cat: "Distort", stage: "ldr", desc: "Circular waves spreading from the center.",
      params: [N("amount", "Amount", 0, 0.05, 0.008, 0.0005), N("frequency", "Frequency", 1, 80, 30, 0.5), N("speed", "Speed", 0, 10, 2, 0.01)] },
    { id: "rgb_shift", label: "RGB shift", cat: "Distort", stage: "ldr", desc: "Splits red and blue channels apart in one direction.",
      params: [N("amount", "Amount", 0, 0.02, 0.003, 0.0005), N("angle", "Angle", 0, 360, 0, 1)] },
    { id: "glitch", label: "Glitch", cat: "Distort", stage: "ldr", desc: "Digital tearing, block shifts, and color splits.",
      params: [N("amount", "Amount", 0, 1, 0.4, 0.01), N("blockSize", "Block size (px)", 4, 128, 32, 1), N("speed", "Speed", 0, 20, 6, 0.5)] },
    { id: "rain_on_lens", label: "Rain on the lens", cat: "Weather", stage: "ldr", desc: "Water drops on the lens that refract the image and run down.",
      params: [N("amount", "Amount", 0, 1, 0.6, 0.01), N("size", "Drop size", 0.2, 3, 1, 0.01), N("blur", "Fog behind drops", 0, 1, 0.3, 0.01), N("speed", "Run speed", 0, 3, 1, 0.01)] },
    { id: "rain_overlay", label: "Rain streaks", cat: "Weather", stage: "ldr", desc: "Falling rain streaks over the image, slanted by angle.",
      params: [N("density", "Density", 0, 1, 0.5, 0.01), N("angle", "Angle (degrees)", -60, 60, 10, 1), N("speed", "Speed", 0, 3, 1, 0.01), N("streak", "Streak length", 0.1, 3, 1, 0.01), N("brightness", "Brightness", 0, 1, 0.5, 0.01)] },
    { id: "underwater", label: "Underwater", cat: "Weather", stage: "ldr", desc: "Blue-green tint with depth falloff, moving caustic light, and wobble.",
      params: [C("color", "Water color", "#1f7f8f"), N("amount", "Amount", 0, 1, 0.7, 0.01), N("caustics", "Caustics", 0, 1, 0.5, 0.01), N("distortion", "Wobble", 0, 1, 0.3, 0.01), N("speed", "Speed", 0, 3, 1, 0.01)] },
    { id: "wind_streaks", label: "Wind streaks", cat: "Weather", stage: "ldr", desc: "Speed lines and motion smear along the wind angle.",
      params: [N("amount", "Amount", 0, 1, 0.5, 0.01), N("angle", "Angle (degrees)", 0, 360, 0, 1), N("streak", "Streak length", 0.1, 3, 1, 0.01), N("speed", "Speed", 0, 3, 1, 0.01)] },
    { id: "lightning", label: "Lightning", cat: "Weather", stage: "ldr", desc: "Random bright flashes over time, like a thunderstorm.",
      params: [N("frequency", "Flashes per 10 s", 0, 10, 2, 0.1), N("brightness", "Brightness", 0, 3, 1.2, 0.01), C("color", "Color", "#dfe6ff")] },
    { id: "film", label: "Film grain", cat: "Retro", stage: "ldr", desc: "Animated grain and scanlines.",
      params: [N("intensity", "Intensity", 0, 1, 0.35, 0.01), B("grayscale", "Black and white", false)] },
    { id: "scanlines", label: "Scanlines", cat: "Retro", stage: "ldr", desc: "Horizontal TV lines.",
      params: [N("count", "Line count", 50, 1200, 400, 1), N("strength", "Strength", 0, 1, 0.3, 0.01), N("speed", "Scroll speed", 0, 10, 0, 0.1)] },
    { id: "crt", label: "CRT screen", cat: "Retro", stage: "ldr", desc: "Curved old monitor with scanlines, RGB mask, and flicker.",
      params: [N("curvature", "Curvature", 0, 0.5, 0.15, 0.01), N("scan", "Scanlines", 0, 1, 0.35, 0.01), N("mask", "RGB mask", 0, 1, 0.25, 0.01), N("vignette", "Vignette", 0, 1, 0.4, 0.01), N("flicker", "Flicker", 0, 0.2, 0.03, 0.005)] },
    { id: "pixelate", label: "Pixelate", cat: "Retro", stage: "ldr", desc: "Big square pixels over the finished image.",
      params: [N("size", "Pixel size", 1, 48, 6, 1)] },
    { id: "pixel_art", label: "Pixel art render", cat: "Retro", stage: "render", desc: "Renders the scene at low resolution with crisp edge highlights.",
      params: [N("pixelSize", "Pixel size", 1, 16, 4, 1), N("normalEdges", "Normal edges", 0, 2, 0.3, 0.01), N("depthEdges", "Depth edges", 0, 1, 0.4, 0.01)] },
    { id: "dither", label: "Dither", cat: "Retro", stage: "ldr", desc: "Ordered dithering with few colors, like old computers.",
      params: [N("levels", "Levels", 2, 16, 4, 1), N("scale", "Pixel size", 1, 8, 2, 1), B("mono", "Black and white", false)] },
    { id: "fxaa", label: "Anti-aliasing (FXAA)", cat: "Quality", stage: "ldr", desc: "Fast edge smoothing.",
      params: [] },
    { id: "lens_flare", label: "Lens flare", cat: "Light and lens", stage: "hdr", desc: "Ghost reflections and a halo ring from the brightest lights, mirrored through the center.",
      params: [N("strength", "Strength", 0, 3, 0.6, 0.01), N("threshold", "Threshold", 0, 4, 1.2, 0.05), N("ghosts", "Ghosts", 1, 8, 4, 1), N("spacing", "Ghost spacing", 0.05, 0.8, 0.35, 0.01), N("halo", "Halo", 0, 2, 0.6, 0.01), N("haloWidth", "Halo size", 0.2, 0.8, 0.45, 0.01), N("chroma", "Color split", 0, 0.03, 0.008, 0.0005), C("tint", "Tint", "#ffd9b0")] },
    { id: "anamorphic", label: "Anamorphic streaks", cat: "Light and lens", stage: "hdr", desc: "Long horizontal light streaks from highlights, like a cinema lens.",
      params: [N("strength", "Strength", 0, 3, 0.7, 0.01), N("threshold", "Threshold", 0, 4, 1, 0.05), N("streak", "Length", 0.05, 1, 0.4, 0.01), C("color", "Color", "#7fb2ff")] },
    { id: "bokeh_dof", label: "Bokeh depth of field", cat: "Light and lens", stage: "hdr", desc: "Photographic lens blur with round or bladed bokeh discs; focus is the camera distance to the subject.",
      params: [N("focus", "Focus distance", 0.1, 200, 6, 0.1), N("aperture", "Blur amount", 0, 3, 1, 0.05), N("maxBlur", "Max blur (px)", 2, 24, 14, 0.5), N("blades", "Aperture blades (0 = round)", 0, 9, 0, 1), N("rotation", "Blade rotation", 0, 90, 0, 1)] },
    { id: "height_fog", label: "Height fog", cat: "Light and lens", stage: "hdr", desc: "Fog that pools near the ground and thins with height, glowing toward the sun.",
      params: [C("color", "Fog color", "#b8c6d6"), N("density", "Density", 0, 1, 0.03, 0.005), N("falloff", "Thins with height", 0.01, 2, 0.35, 0.01), N("baseHeight", "Fog height", -50, 50, 0, 0.1), N("start", "Start distance", 0, 100, 0, 0.5), N("sunGlow", "Sun glow", 0, 2, 0.8, 0.01), C("sunColor", "Sun color", "#ffd9a0"), N("skyAmount", "Fog on the sky", 0, 1, 0.4, 0.01)] },
    { id: "painterly", label: "Oil painting", cat: "Stylize", stage: "ldr", desc: "Brush-stroke painting (Kuwahara filter) with canvas texture.",
      params: [N("radius", "Brush size", 1, 6, 4, 0.5), N("strokes", "Stroke wobble", 0, 1, 0.4, 0.01), N("saturation", "Saturation", -0.5, 1, 0.15, 0.01), N("canvas", "Canvas texture", 0, 1, 0.35, 0.01)] },
    { id: "watercolor", label: "Watercolor", cat: "Stylize", stage: "ldr", desc: "Soft washes that bleed, darken at their edges, and settle into paper grain.",
      params: [N("radius", "Wash size", 1, 6, 3, 0.5), N("bleed", "Bleed", 0, 1, 0.5, 0.01), N("edgeDarkening", "Edge darkening", 0, 1, 0.6, 0.01), N("granulation", "Granulation", 0, 1, 0.5, 0.01), N("whiteness", "Paper in highlights", 0, 1, 0.4, 0.01), C("paperColor", "Paper color", "#f7f3ea")] },
    { id: "ink_comic", label: "Ink comic", cat: "Stylize", stage: "ldr", desc: "Moebius-style comic: wobbly ink outlines, flat color bands, and hatching in the shadows.",
      params: [N("lineThickness", "Line thickness", 0.5, 4, 1.5, 0.1), N("wobble", "Hand-drawn wobble", 0, 1, 0.5, 0.01), N("levels", "Color bands", 2, 8, 4, 1), N("saturation", "Saturation", -1, 1, 0.2, 0.01), N("hatchDensity", "Hatch density", 0.3, 3, 1, 0.01), N("hatching", "Hatching", 0, 1, 0.7, 0.01), C("inkColor", "Ink color", "#1a1a1f")] },
    { id: "one_bit", label: "One-bit dither", cat: "Stylize", stage: "ldr", desc: "Two colors only, dithered like an old Mac game, with ink outlines.",
      params: [C("dark", "Dark", "#2b2a22"), C("light", "Light", "#e6e3cf"), S("pattern", "Pattern", ["bayer","noise","lines"], "bayer"), N("scale", "Pixel size", 1, 4, 1, 1), N("contrast", "Contrast", -1, 1, 0.2, 0.01), N("brightness", "Brightness", -0.5, 0.5, 0, 0.01), N("lines", "Outlines", 0, 1, 0.8, 0.01), N("lineThickness", "Line thickness", 0.5, 3, 1, 0.1)] },
    { id: "palette", label: "Retro palette", cat: "Stylize", stage: "ldr", desc: "Four-color palettes (Game Boy, PICO, CGA, and more) with dithering and big pixels.",
      params: [S("palette", "Palette", ["gameboy","pico","cga","sunset","ice","noir"], "gameboy"), N("pixelSize", "Pixel size", 1, 8, 3, 1), N("dither", "Dither", 0, 1, 0.6, 0.01), N("contrast", "Contrast", -1, 1, 0, 0.01)] },
    { id: "neon_edges", label: "Neon edges", cat: "Stylize", stage: "hdr", desc: "Glowing lines on every shape edge (add bloom after it); colors can follow normals or cycle.",
      params: [C("color", "Color", "#22e5ff"), S("colorMode", "Color from", ["single","normals","rainbow"], "single"), N("thickness", "Thickness", 0.5, 4, 1.2, 0.1), N("intensity", "Brightness", 0, 10, 3, 0.1), N("darken", "Darken the rest", 0, 1, 0.7, 0.01)] },
    { id: "hologram", label: "Hologram", cat: "Stylize", stage: "ldr", desc: "Blue projected look: rim glow, moving scanlines, flicker, and glitches.",
      params: [C("color", "Color", "#3ad8ff"), N("rim", "Rim glow", 0, 3, 1.2, 0.01), N("scanlines", "Scanlines", 0, 1, 0.5, 0.01), N("flicker", "Flicker", 0, 1, 0.3, 0.01), N("glitch", "Glitch", 0, 1, 0.3, 0.01), N("fade", "Hide background", 0, 1, 0.6, 0.01)] },
    { id: "thermal", label: "Thermal camera", cat: "Stylize", stage: "ldr", desc: "Heat-camera colors from brightness and nearness.",
      params: [S("palette", "Palette", ["ironbow","rainbow","white_hot"], "ironbow"), N("heatFromDepth", "Heat from nearness", 0, 1, 0.4, 0.01), N("range", "Range (m)", 1, 200, 30, 0.5), N("contrast", "Contrast", 0.2, 3, 1.2, 0.01), N("grain", "Sensor noise", 0, 1, 0.3, 0.01)] },
    { id: "night_vision", label: "Night vision", cat: "Stylize", stage: "ldr", desc: "Amplified green image with sensor noise and an optional scope.",
      params: [N("gain", "Gain", 0.5, 4, 1, 0.01), N("grain", "Noise", 0, 1, 0.5, 0.01), C("color", "Phosphor color", "#62ff7a"), S("scope", "Scope", ["none","circle","binocular"], "none")] },
    { id: "scan_pulse", label: "Scan pulse", cat: "Stylize", stage: "ldr", desc: "A sonar ring sweeps across every surface from a point, revealing a world grid.",
      params: [C("color", "Color", "#00ffc8"), N("centerX", "Center X", -100, 100, 0, 0.1), N("centerZ", "Center Z", -100, 100, 0, 0.1), N("speed", "Speed (m/s)", 0.1, 30, 4, 0.1), N("interval", "Repeat every (s)", 0.5, 20, 4, 0.1), N("width", "Trail length (m)", 0.05, 10, 1.5, 0.05), N("maxDistance", "Reach (m)", 1, 300, 25, 0.5), N("grid", "Grid", 0, 1, 0.5, 0.01), N("gridSize", "Grid size (m)", 0.1, 10, 1, 0.05)] },
    { id: "film_look", label: "Film look", cat: "Retro", stage: "ldr", desc: "Film emulation: red halation around highlights, midtone grain, gate weave, faded blacks.",
      params: [N("grain", "Grain", 0, 1, 0.35, 0.01), N("grainSize", "Grain size", 0.5, 3, 1.2, 0.1), N("halation", "Halation", 0, 1, 0.5, 0.01), C("halationColor", "Halation color", "#ff5a2a"), N("weave", "Gate weave", 0, 1, 0.3, 0.01), N("fade", "Faded blacks", 0, 0.3, 0.06, 0.005), N("warmth", "Warmth", -1, 1, 0.1, 0.01), N("vignette", "Vignette", 0, 1, 0.35, 0.01)] },
    { id: "vhs", label: "VHS tape", cat: "Retro", stage: "ldr", desc: "Videotape: smeared color, a rolling tracking band, line jitter, and tape noise.",
      params: [N("amount", "Amount", 0, 1, 0.7, 0.01), N("bleed", "Color bleed", 0, 1, 0.6, 0.01), N("tracking", "Tracking band", 0, 1, 0.3, 0.01), N("jitter", "Line jitter", 0, 1, 0.3, 0.01), N("snow", "Tape noise", 0, 1, 0.4, 0.01)] },
    { id: "frost", label: "Frost", cat: "Weather", stage: "ldr", desc: "Ice crystals growing in from the edges of a frozen lens.",
      params: [N("amount", "Amount", 0, 1, 0.6, 0.01), N("reach", "Reach", 0, 1, 0.5, 0.01), N("blur", "Blur behind ice", 0, 1, 0.6, 0.01), N("crystals", "Crystals", 0, 1, 0.6, 0.01), C("color", "Ice color", "#dff4ff")] },
    { id: "snow_overlay", label: "Snow on screen", cat: "Weather", stage: "ldr", desc: "Falling snowflakes in layers, big and soft up close.",
      params: [N("density", "Density", 0, 1, 0.5, 0.01), N("size", "Flake size", 0.2, 3, 1, 0.01), N("speed", "Fall speed", 0, 3, 1, 0.01), N("wind", "Wind", -1, 1, 0.2, 0.01), N("brightness", "Brightness", 0, 1, 0.8, 0.01)] },
    { id: "sharpen_cas", label: "Sharpen (adaptive)", cat: "Quality", stage: "ldr", desc: "AMD contrast-adaptive sharpening: crisp detail without halos.",
      params: [N("amount", "Amount", 0, 1, 0.5, 0.01)] },
  ];

  /* ---- Effects written for the studio (no three.js pass available here) ---- */
  // Screen-space ambient occlusion from the normal/depth buffer (16 spiral samples).
  SHADERS.ao = `vec4 c = texture2D(tDiffuse, vUv);
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.99999) { gl_FragColor = c; return; }
  vec3 p = viewPos(vUv, d0);
  vec3 n = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
  float rPx = clamp(radius * 0.5 * resolution.y / max(projInv[1][1] * -p.z, 1e-4), 2.0, 80.0);
  float ang0 = fxIGN(gl_FragCoord.xy) * 6.2832;
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    float fi = float(i) + 0.5;
    float a = ang0 + fi * 2.39996;
    vec2 suv = vUv + vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * rPx / resolution;
    if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) continue;
    float sd = texture2D(tDepth, suv).x;
    if (sd >= 0.99999) continue;
    vec3 v = viewPos(suv, sd) - p;
    float dist = length(v);
    float h = max(dot(n, v) / max(dist, 1e-4) - 0.08, 0.0);
    occ += h * clamp(1.0 - (dist - radius) / max(radius * thickness, 1e-3), 0.0, 1.0);
  }
  float ao = clamp(1.0 - occ / 16.0 * 1.6 * intensity, 0.0, 1.0);
  gl_FragColor = vec4(c.rgb * ao, c.a);`;
  GBUFFER_FX.add("ao");
  // The built-in LUT looks (postfx.js LOOKS) evaluated directly instead of through a 3D texture.
  SHADERS.lut = `vec4 c = texture2D(tDiffuse, vUv);
  vec3 x = clamp(c.rgb, 0.0, 1.0);
  float l = luma(x);
  vec3 o;
  if (look == 0) { o = vec3(x.r + (l - 0.5) * 0.18 + 0.02, x.g + (l - 0.5) * 0.02, x.b - (l - 0.5) * 0.28 + 0.03); o = 0.5 + (o - 0.5) * 1.12; }
  else if (look == 1) { o = vec3(0.1 + x.r * 0.92, 0.07 + x.g * 0.88, 0.05 + x.b * 0.78); o = o * (1.0 - 0.08 * o); }
  else if (look == 2) { o = vec3(l * 0.55 + x.r * 0.2, l * 0.7 + x.g * 0.2, l * 0.95 + x.b * 0.25 + 0.04) * 0.85; }
  else if (look == 3) { vec3 m = x * 0.45 + l * 0.55; o = 0.5 + (m - 0.5) * 1.35; }
  else { float k = 0.5 + (l - 0.5) * 1.5; o = vec3(k, k, k * 0.98); }
  gl_FragColor = vec4(mix(c.rgb, clamp(o, 0.0, 1.0), intensity), c.a);`;

  for (const d of DEFS) {
    if (d.id === "ao") { d.label = "Ambient occlusion (SSAO)"; d.desc = "Soft contact shadows in creases, from the depth and normal buffers."; }
    if (d.id === "lut") { d.label = "Color look"; d.desc = "Built-in color looks (teal and orange, warm film, cool night, bleach bypass, noir)."; }
  }

  /* ---- Kernel materials ---- */
  const VS = "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
  const DEG = Math.PI / 180;
  const srgb = (hex, out) => { const n = parseInt(String(hex).slice(1), 16) || 0; return (out || new THREE.Vector3()).set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  const glslType = (p) => (p.type === "color" ? "vec3" : p.type === "bool" ? "bool" : p.type === "select" ? "int" : "float");
  function kernelSource(id, params) {
    const gb = GBUFFER_FX.has(id);
    let decl = "uniform sampler2D tDiffuse;\nuniform vec2 resolution;\nuniform float time;\nvarying vec2 vUv;\n";
    for (const p of params) decl += "uniform " + glslType(p) + " " + p.id + ";\n";
    return decl + (EXTRA_UNIFORMS[id] || "") + HELPERS + FX_LIB + (gb ? GBUF + GBUF_EXTRA : "") + "void main() {\n  " + SHADERS[id] + "\n}\n";
  }
  function kernelMaterial(id, params) {
    const u = { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2(1, 1) }, time: { value: 0 } };
    for (const p of params) u[p.id] = { value: p.type === "color" ? srgb(p.default) : p.type === "select" ? Math.max(0, p.options.indexOf(p.default)) : p.default };
    if (GBUFFER_FX.has(id)) Object.assign(u, {
      tNormal: { value: null }, tDepth: { value: null }, cameraNear: { value: 0.1 }, cameraFar: { value: 100 },
      projInv: { value: new THREE.Matrix4() }, viewInv: { value: new THREE.Matrix4() }, sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.5) },
    });
    if (id === "god_rays") { u.lightUv = { value: new THREE.Vector2(0.5, 0.8) }; u.lightOn = { value: 0 }; }
    // highp: the studio's renderer runs with precision "low", too coarse for hashes and depth math.
    return new THREE.ShaderMaterial({ name: "iasfx_" + id, uniforms: u, vertexShader: VS, fragmentShader: kernelSource(id, params), precision: "highp", depthTest: false, depthWrite: false });
  }
  function setKernelUniforms(mat, params, values) {
    for (const p of params) {
      const u = mat.uniforms[p.id];
      if (!u) continue;
      const v = values[p.id];
      if (p.type === "color") srgb(v, u.value);
      else if (p.type === "select") u.value = Math.max(0, p.options.indexOf(v));
      else if (p.type === "bool") u.value = !!v;
      else u.value = Number(v);
    }
  }

  /* ---- Scene light helpers (sun direction, god-ray source) ---- */
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _fwd = new THREE.Vector3();
  function mainLight(scene) {
    let best = null;
    scene.traverse((o) => { if (o.isDirectionalLight && o.visible && (!best || o.intensity > best.intensity)) best = o; });
    return best;
  }
  function sunDirection(scene, out) {
    const l = mainLight(scene);
    if (!l) return out.set(0.3, 0.8, 0.5).normalize();
    l.getWorldPosition(_a); l.target.getWorldPosition(_b);
    out.copy(_a).sub(_b);
    return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0.3, 0.8, 0.5).normalize();
  }
  function lightScreenPos(ctx, outUv) {
    const cam = ctx.camera, dir = sunDirection(ctx.scene, _b);
    cam.getWorldPosition(_a);
    const p = _a.addScaledVector(dir, Math.min(cam.far * 0.5, 1000)).project(cam);
    outUv.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    cam.getWorldDirection(_fwd);
    return THREE.MathUtils.smoothstep(dir.dot(_fwd), 0, 0.35);
  }

  /* ---- Selective (emissive-only) bloom, from effects.js ---- */
  class SelectiveBloomPass extends Pass {
    constructor(scene, camera, w, h) {
      super();
      this.scene = scene; this.camera = camera;
      this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 1.5, 0.5, 0);
      this.combine = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, tBloom: { value: null } }, vertexShader: VS, precision: "highp",
        fragmentShader: "uniform sampler2D tDiffuse, tBloom;\nvarying vec2 vUv;\nvoid main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb + texture2D(tBloom, vUv).rgb, c.a); }" });
      this.quad = new FullScreenQuad(this.combine);
      this.black = new THREE.MeshBasicMaterial({ color: 0x000000 });
      this.glow = new WeakMap();
    }
    glowFor(m) {
      if (Array.isArray(m)) return m.map((x) => this.glowFor(x));
      const k = m && m.emissive ? (m.emissive.r + m.emissive.g + m.emissive.b) * (m.emissiveIntensity == null ? 1 : m.emissiveIntensity) : 0;
      if (k <= 0.001) return this.black;
      let g = this.glow.get(m);
      if (!g) { g = new THREE.MeshBasicMaterial({ toneMapped: false }); this.glow.set(m, g); }
      g.color.copy(m.emissive).multiplyScalar(m.emissiveIntensity == null ? 1 : m.emissiveIntensity);
      g.side = m.side;
      return g;
    }
    render(renderer, writeBuffer, readBuffer) {
      const s = this.scene, bg = s.background, fog = s.fog, swaps = [], hidden = [];
      s.background = null; s.fog = null;
      s.traverse((o) => {
        if (!o.visible || o === s) return;
        // editor gizmo: hide, never swap its materials (see iasIsEditorHelper in post-processing.js)
        if (window.iasIsEditorHelper && window.iasIsEditorHelper(o)) { if (o.isMesh) { hidden.push(o); o.visible = false; } return; }
        if (o.isPoints || o.isLine || o.isSprite || (o.isMesh && FX.hasShaderMaterial(o.material))) { hidden.push(o); o.visible = false; }
        else if (o.isMesh) { swaps.push([o, o.material]); const g = this.glowFor(o.material); if (window.iasSwapMaterial) window.iasSwapMaterial(o, g); else o.material = g; }
      });
      const oc = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha();
      try {
        renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(s, this.camera);
      } finally {
        for (const [o, m] of swaps) o.material = m;
        for (const o of hidden) o.visible = true;
        s.background = bg; s.fog = fog; renderer.setClearColor(oc, oa);
      }
      this.bloom.render(renderer, null, this.rt, 0, false);
      this.combine.uniforms.tDiffuse.value = readBuffer.texture;
      this.combine.uniforms.tBloom.value = this.bloom.renderTargetsHorizontal[0].texture;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.quad.render(renderer);
    }
    setSize(w, h) { this.rt.setSize(w, h); this.bloom.setSize(w, h); }
    dispose() { this.rt.dispose(); this.bloom.dispose(); this.combine.dispose(); this.black.dispose(); }
  }

  /* ---- Toon material swap (effects.js toonFor); splats and other shader materials are skipped ---- */
  const toonMats = new WeakMap(), grads = new Map();
  function gradientMap(steps) {
    if (grads.has(steps)) return grads.get(steps);
    const d = new Uint8Array(steps);
    for (let i = 0; i < steps; i++) d[i] = Math.round(40 + (215 * i) / Math.max(1, steps - 1));
    const t = new THREE.DataTexture(d, steps, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    grads.set(steps, t);
    return t;
  }
  function toonFor(m, steps) {
    if (Array.isArray(m)) return m.map((x) => toonFor(x, steps));
    if (!m || m.isShaderMaterial || m.isShadowMaterial || m.isMeshBasicMaterial || m.isMeshToonMaterial || !m.color) return m;
    let t = toonMats.get(m);
    if (!t) { t = new THREE.MeshToonMaterial(); toonMats.set(m, t); }
    t.color.copy(m.color);
    if (m.emissive) t.emissive.copy(m.emissive); else t.emissive.setRGB(0, 0, 0);
    t.emissiveIntensity = m.emissiveIntensity == null ? 1 : m.emissiveIntensity;
    if (t.map !== (m.map || null) || t.vertexColors !== !!m.vertexColors) { t.map = m.map || null; t.vertexColors = !!m.vertexColors; t.needsUpdate = true; }
    t.opacity = m.opacity; t.transparent = m.transparent; t.alphaTest = m.alphaTest || 0; t.side = m.side; t.wireframe = !!m.wireframe;
    t.gradientMap = gradientMap(steps);
    return t;
  }

  /* ---- Factories for effects backed by passes in post-processing.js ---- */
  const HALFTONE_SHAPES = { dot: 1, ellipse: 2, line: 3, square: 4 };
  const shaderPass = (shader) => { const p = new ShaderPass(shader); p.material.precision = "highp"; return p; };
  const F = {
    bloom: { cost: 2, create: (c, p) => new UnrealBloomPass(new THREE.Vector2(c.w, c.h), p.strength, p.radius, p.threshold), set: (x, p) => { x.strength = p.strength; x.radius = p.radius; x.threshold = p.threshold; } },
    selective_bloom: { cost: 3, create: (c) => new SelectiveBloomPass(c.scene, c.camera, c.w, c.h), set: (x, p) => { x.bloom.strength = p.strength; x.bloom.radius = p.radius; } },
    // hdr: never the last pass, so its MeshBasicMaterial copy is never sRGB-encoded twice.
    afterimage: { stage: "hdr", create: (c, p) => new AfterimagePass(p.damp), set: (x, p) => { x.uniforms.damp.value = p.damp; } },
    film: { create: (c, p) => new FilmPass(p.intensity, p.intensity * 0.3, 648, p.grayscale),
      set: (x, p) => { x.uniforms.nIntensity.value = p.intensity; x.uniforms.sIntensity.value = p.intensity * 0.3; x.uniforms.grayscale.value = !!p.grayscale; } },
    rgb_shift: { create: () => shaderPass(RGBShiftShader), set: (x, p) => { x.uniforms.amount.value = p.amount; x.uniforms.angle.value = p.angle * DEG; } },
    halftone: { create: (c) => new HalftonePass(c.w, c.h, {}),
      set: (x, p) => { const u = x.uniforms; u.shape.value = HALFTONE_SHAPES[p.shape] || 1; u.radius.value = p.radius; u.scatter.value = p.scatter; u.blending.value = p.blending; u.greyscale.value = p.greyscale; } },
    dotscreen: { create: () => shaderPass(DotScreenShader), set: (x, p) => { x.uniforms.angle.value = p.angle * DEG; x.uniforms.scale.value = p.scale; } },
    fxaa: { create: () => shaderPass(FXAAShader), resize: (x, w, h) => x.uniforms.resolution.value.set(1 / w, 1 / h) },
    pixel_art: { cost: 3, create: (c, p) => new RenderPixelatedPass(Math.round(p.pixelSize), c.scene, c.camera, { normalEdgeStrength: p.normalEdges, depthEdgeStrength: p.depthEdges }),
      set: (x, p) => { if (x.pixelSize !== Math.round(p.pixelSize)) x.setPixelSize(Math.round(p.pixelSize)); x.normalEdgeStrength = p.normalEdges; x.depthEdgeStrength = p.depthEdges; } },
  };
  const COST = { bokeh_dof: 4, painterly: 4, watercolor: 4, ao: 3, lens_flare: 3, anamorphic: 3, god_rays: 3, tilt_shift: 2, rain_on_lens: 2, film_look: 2,
    frost: 2, thermal: 2, night_vision: 2, ink_comic: 2, pencil: 2, toon: 2, underwater: 2, vhs: 2 };
  function kernelFactory(id, def) {
    const gb = GBUFFER_FX.has(id);
    return {
      gbuffer: gb,
      create: () => new ShaderPass(kernelMaterial(id, def.params)),
      set: (x, p) => setKernelUniforms(x.material, def.params, p),
      resize: (x, w, h) => x.material.uniforms.resolution.value.set(w, h),
      frame: (x, c) => {
        const u = x.material.uniforms;
        u.time.value = c.time;
        if (gb && c.gb) {
          u.tNormal.value = c.gb.texture; u.tDepth.value = c.gb.depthTexture;
          u.cameraNear.value = c.camera.near; u.cameraFar.value = c.camera.far;
          u.projInv.value.copy(c.camera.projectionMatrixInverse); u.viewInv.value.copy(c.camera.matrixWorld);
          sunDirection(c.scene, u.sunDir.value);
        }
        if (id === "god_rays") u.lightOn.value = lightScreenPos(c, u.lightUv.value);
      },
    };
  }
  let registered = 0;
  for (const def of DEFS) {
    const hooks = F[def.id] || (SHADERS[def.id] ? kernelFactory(def.id, def) : null);
    if (!hooks) { console.warn("postfx-kernel: no implementation for " + def.id); continue; }
    const full = Object.assign({}, def, { cost: COST[def.id] || 1 }, hooks);
    if (def.id === "toon") full.materialSwap = (ctx, p) => {
      const steps = Math.round(p.steps), swaps = [];
      ctx.scene.traverse((o) => {
        if (!o.isMesh || !o.visible || FX.isSky(o)) return;
        const t = toonFor(o.material, steps);
        if (t !== o.material) { swaps.push([o, o.material]); o.material = t; }
      });
      return () => { for (const [o, m] of swaps) o.material = m; };
    };
    FX.register(full);
    registered++;
  }
  FX.kernelCount = registered;
  FX.kernelSource = kernelSource; // for debugging / static checks

  /* ============================================================
     PRESETS
     ============================================================ */
  FX.PRESETS = {
    Noir: [{ type: "lut", params: { look: "noir" } }, { type: "grade", params: { contrast: 0.2, vignette: 0.35 } }, { type: "film", params: { intensity: 0.3, grayscale: true } }],
    VHS: [{ type: "vhs", params: {} }, { type: "scanlines", params: { strength: 0.18, count: 480 } }, { type: "chromatic", params: { amount: 0.004 } }],
    "Golden hour": [{ type: "bloom", params: { strength: 0.25, radius: 0.4, threshold: 0.95 } }, { type: "grade", params: { exposure: -0.05, temperature: 0.6, saturation: 0.15, contrast: 0.08 } }, { type: "vignette", params: { amount: 0.35, color: "#2a1405" } }],
    Comic: [{ type: "ink_comic", params: {} }, { type: "sharpen", params: { amount: 0.3 } }],
    Dreamy: [{ type: "bloom", params: { strength: 0.45, radius: 0.7, threshold: 0.9 } }, { type: "tilt_shift", params: { blur: 4, band: 0.18 } }, { type: "grade", params: { saturation: 0.2, lift: 0.06, contrast: -0.1 } }],
    "Game Boy": [{ type: "palette", params: { palette: "gameboy", pixelSize: 3 } }],
  };
  const PRESET_KEY = "iasfx-presets";
  function userPresets() {
    try { const o = JSON.parse(localStorage.getItem(PRESET_KEY) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; }
    catch (e) { return {}; }
  }
  function storeUserPresets(o) {
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(o)); return true; } catch (e) { return false; }
  }

  /* ============================================================
     EFFECT STACK PANEL
     IAS_FX.mountPanel(container, sceneEl) builds the editor UI into
     container. It edits the scene's post-processing="stack: ..." attribute,
     and re-reads it when the component reports an outside change (project
     load, undo, etc.).
     ============================================================ */
  const CSS = `
.iasfx{font-family:var(--font-ui,"Inter Tight",system-ui,sans-serif);color:var(--ink,#1a202c);font-size:13px}
.iasfx button{font:inherit;cursor:pointer;border:1px solid var(--rule,#d9dde3);background:var(--paper,#fff);color:var(--ink,#1a202c);border-radius:6px;padding:5px 9px;line-height:1.2}
.iasfx button:hover{border-color:var(--accent-2,#2E8C99)}
.iasfx button:focus-visible,.iasfx input:focus-visible,.iasfx select:focus-visible,.iasfx [tabindex]:focus-visible{outline:2px solid var(--accent-2,#2E8C99);outline-offset:2px}
.iasfx .iasfx-primary{background:var(--accent,#D6452F);border-color:var(--accent,#D6452F);color:#fff;font-weight:600}
.iasfx .iasfx-primary:hover{filter:brightness(1.05);border-color:var(--accent,#D6452F)}
.iasfx-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}
.iasfx-bar select{flex:1 1 120px;width:auto!important;margin:0!important;padding:5px 8px!important;font-size:13px!important}
.iasfx-cost{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--ink,#4a5568);margin:4px 0 10px}
.iasfx-cost b{font-family:var(--font-mono,"JetBrains Mono",monospace);font-weight:600;padding:2px 7px;border-radius:999px;background:var(--accent-2,#2E8C99);color:#fff}
.iasfx-cost b[data-level="medium"]{background:var(--ochre,#E3B23C);color:#1a1a1a}
.iasfx-cost b[data-level="high"]{background:var(--danger,#C0392B);color:#fff}
.iasfx-gallery{border:1px solid var(--rule,#d9dde3);border-radius:8px;background:var(--paper,#fff);box-shadow:0 8px 24px rgba(0,0,0,.12);padding:8px;margin-bottom:10px}
.iasfx-gallery input[type=search]{width:100%;box-sizing:border-box;margin:0 0 6px!important;padding:6px 8px!important;font-size:13px!important}
.iasfx-chips{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}
.iasfx-chips button,#effects-panel .iasfx-chips button{width:auto;flex:0 0 auto;margin:0;padding:2px 9px;border-radius:999px;font-size:11.5px;line-height:1.5}
.iasfx-chips button[aria-pressed=true]{background:var(--accent-2,#2E8C99);border-color:var(--accent-2,#2E8C99);color:#fff}
.iasfx-glist{max-height:300px;overflow-y:auto}
.iasfx-glist h5{font-size:11px;letter-spacing:.06em;text-transform:uppercase;margin:8px 2px 4px;color:var(--ink,#4a5568);opacity:.75}
.iasfx-gitem{display:block;width:100%;text-align:left;margin:0 0 4px;border-color:transparent!important;background:var(--paper-2,#f5f6f8)!important}
.iasfx-gitem:hover{border-color:var(--accent-2,#2E8C99)!important}
.iasfx-gitem strong{display:block;font-weight:600}
.iasfx-gitem span{display:block;font-size:11.5px;opacity:.75;margin-top:2px}
.iasfx-list{list-style:none;margin:0;padding:0}
.iasfx-row{border:1px solid var(--rule,#d9dde3);border-radius:8px;margin-bottom:6px;background:var(--paper,#fff)}
.iasfx-row.iasfx-off .iasfx-name{opacity:.45;text-decoration:line-through}
.iasfx-row.iasfx-drop{border-color:var(--accent,#D6452F);box-shadow:0 -2px 0 var(--accent,#D6452F)}
.iasfx-row.iasfx-dragging{opacity:.4}
.iasfx-head{display:flex;align-items:center;gap:4px;padding:5px 6px}
.iasfx-handle{cursor:grab;padding:2px 3px;color:var(--ink,#718096);opacity:.6;user-select:none;font-size:14px;line-height:1}
.iasfx-name{flex:1;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.iasfx-name small{font-weight:400;opacity:.6;margin-left:4px;font-size:11px}
.iasfx-head button,#effects-panel .iasfx-head button{width:auto;flex:0 0 auto;margin:0;padding:2px 6px;font-size:12px;min-width:24px}
#effects-panel .iasfx-name{flex:1 1 auto;min-width:40px}
.iasfx-head button[aria-pressed=true].iasfx-solo{background:var(--ochre,#E3B23C);border-color:var(--ochre,#E3B23C);color:#1a1a1a}
.iasfx-head button[aria-pressed=true].iasfx-onoff{background:var(--accent-2,#2E8C99);border-color:var(--accent-2,#2E8C99);color:#fff}
.iasfx-caret{border-color:transparent!important;background:transparent!important}
.iasfx-body{padding:4px 10px 10px;border-top:1px solid var(--rule,#e2e8f0)}
.iasfx-desc{font-size:12px;opacity:.75;margin:4px 0 8px!important}
.iasfx-param{margin-bottom:8px}
.iasfx-param .iasfx-ph{display:flex;justify-content:space-between;align-items:center;gap:6px}
.iasfx-param label{margin:0!important;text-transform:none!important;letter-spacing:0!important;font-size:12px!important;font-weight:500}
.iasfx-param input[type=number]{width:72px!important;margin:0!important;padding:2px 6px!important;font-family:var(--font-mono,"JetBrains Mono",monospace);font-size:12px!important;text-align:right}
.iasfx-param input[type=range]{width:100%;margin:4px 0 0}
.iasfx-param select{margin:2px 0 0!important;padding:4px 6px!important;font-size:12.5px!important}
.iasfx-param input[type=color]{width:44px;height:26px;padding:0;border:1px solid var(--rule,#d9dde3);border-radius:4px;background:none}
.iasfx-check{display:flex!important;align-items:center;gap:6px}
.iasfx-empty{font-size:12.5px;opacity:.7;text-align:center;padding:14px 4px;border:1px dashed var(--rule,#d9dde3);border-radius:8px}
.iasfx-mix{border-bottom:1px dashed var(--rule,#e2e8f0);padding-bottom:6px}
`;
  function injectCss() {
    if (document.getElementById("iasfx-style")) return;
    const st = document.createElement("style");
    st.id = "iasfx-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null) el.appendChild(typeof k === "string" ? document.createTextNode(k) : k);
    return el;
  }
  const pretty = (s) => String(s).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const decimals = (step) => { const s = String(step); return s.includes("e-") ? Number(s.split("e-")[1]) : s.includes(".") ? s.split(".")[1].length : 0; };

  FX.mountPanel = function (container, sceneEl) {
    if (!container || !sceneEl) return null;
    injectCss();
    let list = FX.readStack(sceneEl);
    let lastJson = FX.stringifyStack(list);
    let expanded = new WeakSet(list.length === 1 ? [list[0]] : []);
    let galleryOpen = false, filterCat = "", query = "", dragFrom = -1;
    const uid = "iasfx" + Math.random().toString(36).slice(2, 7);

    function commit(rerender) {
      lastJson = FX.stringifyStack(list);
      const comp = sceneEl.components && sceneEl.components["post-processing"];
      if (comp && comp.setList) comp.setList(list);
      else sceneEl.setAttribute("post-processing", { effect: "none", stack: lastJson });
      if (rerender) render(); else updateCost();
    }
    sceneEl.addEventListener("postfx-stack-changed", (ev) => {
      const incoming = (ev.detail && ev.detail.list) || [];
      if (FX.stringifyStack(incoming) === lastJson) return;
      list = incoming; lastJson = FX.stringifyStack(list); expanded = new WeakSet();
      render();
    });

    const root = h("div", { class: "iasfx" });
    container.innerHTML = "";
    container.appendChild(root);

    // Toolbar
    const addBtn = h("button", { type: "button", class: "iasfx-primary", "aria-expanded": "false", "aria-controls": uid + "-gallery", text: "+ Add effect",
      onclick: () => { galleryOpen = !galleryOpen; render(); if (galleryOpen) { const s = root.querySelector("input[type=search]"); if (s) s.focus(); } } });
    const presetSel = h("select", { "aria-label": "Apply a preset (replaces the stack)", onchange: (e) => applyPreset(e.target.value) });
    const saveBtn = h("button", { type: "button", "aria-label": "Save the current stack as a preset", text: "Save preset", onclick: savePreset });
    const delBtn = h("button", { type: "button", "aria-label": "Delete a saved preset", text: "Delete preset", onclick: deletePreset });
    const clearBtn = h("button", { type: "button", "aria-label": "Remove all effects", text: "Clear", onclick: () => { if (!list.length) return; list = []; commit(true); } });
    const costEl = h("b", { "data-level": "none", text: "none" });
    const bar1 = h("div", { class: "iasfx-bar" }, addBtn, clearBtn);
    const bar2 = h("div", { class: "iasfx-bar" }, presetSel, saveBtn, delBtn);
    const cost = h("div", { class: "iasfx-cost", title: "Rough estimate: effects that re-render the scene, read the depth/normal buffer, or loop over many samples cost more." }, h("span", { text: "GPU cost" }), costEl);
    const costNote = h("small", { class: "iasfx-cost-note", hidden: true }); // filled from ias-perf.js
    const galleryHost = h("div", { id: uid + "-gallery" });
    const listEl = h("ol", { class: "iasfx-list", "aria-label": "Effect stack, applied top to bottom" });
    root.append(bar1, bar2, cost, costNote, galleryHost, listEl);
    if (window.IAS_PERF && IAS_PERF.on) IAS_PERF.on("tier", () => render());

    function fillPresets() {
      presetSel.innerHTML = "";
      presetSel.appendChild(h("option", { value: "", text: "Presets…" }));
      const g1 = h("optgroup", { label: "Built-in looks" });
      for (const name of Object.keys(FX.PRESETS)) g1.appendChild(h("option", { value: "b:" + name, text: name }));
      presetSel.appendChild(g1);
      const mine = userPresets(), names = Object.keys(mine);
      if (names.length) {
        const g2 = h("optgroup", { label: "My presets" });
        for (const name of names) g2.appendChild(h("option", { value: "u:" + name, text: name }));
        presetSel.appendChild(g2);
      }
      delBtn.disabled = !names.length;
    }
    function applyPreset(v) {
      presetSel.value = "";
      if (!v) return;
      const src = v.startsWith("b:") ? FX.PRESETS[v.slice(2)] : userPresets()[v.slice(2)];
      if (!src) return;
      list = FX.normalizeStack(JSON.parse(JSON.stringify(src)));
      expanded = new WeakSet();
      commit(true);
    }
    // In-page notices and dialogs (IAS.toast / IAS.dialog): no window.alert / prompt, which
    // Electron does not support (prompt) and which block the calm UI.
    function fxNotice(msg, kind) {
      if (window.IAS && IAS.toast) IAS.toast(msg, kind || "warning");
      else console.warn("[postfx] " + msg);
    }
    function savePreset() {
      if (!list.length) { fxNotice("Add some effects first.", "info"); return; }
      if (!(window.IAS && IAS.promptDialog)) { fxNotice("The studio is still loading. Try again in a moment.", "info"); return; }
      IAS.promptDialog({ title: "Save effects preset", label: "Preset name", placeholder: "e.g. Night newsroom", ok: "Save preset" }).then((raw) => {
        const name = (raw || "").trim().slice(0, 40);
        if (!name) return;
        const mine = userPresets();
        mine[name] = FX.normalizeStack(list);
        if (!storeUserPresets(mine)) fxNotice("Could not save the preset (browser storage is unavailable).");
        else fxNotice("Saved preset “" + name + "”.", "success");
        fillPresets();
      });
    }
    function deletePreset() {
      const mine = userPresets(), names = Object.keys(mine);
      if (!names.length) return;
      if (!(window.IAS && IAS.dialog)) { fxNotice("The studio is still loading. Try again in a moment.", "info"); return; }
      const sel = h("select", { "aria-label": "Preset to delete", style: "width:100%;margin:0 0 20px;padding:6px 8px;font:inherit" },
        ...names.map((n) => h("option", { value: n, text: n })));
      IAS.dialog({ top: true, title: "Delete a saved preset", text: "Pick the preset to remove from this computer.", body: sel,
        buttons: [{ label: "Cancel", value: null }, { label: "Delete preset", value: "del", kind: "danger", autofocus: true }] }).then((v) => {
        if (v !== "del") return;
        const now = userPresets(), name = sel.value;
        if (!name || !(name in now)) return;
        delete now[name];
        storeUserPresets(now);
        fillPresets();
        fxNotice("Deleted preset “" + name + "”.", "info");
      });
    }
    function updateCost() {
      const c = FX.estimateCost(list);
      costEl.textContent = c.level;
      costEl.setAttribute("data-level", c.level);
      const note = window.IAS_PERF && IAS_PERF.costNote ? IAS_PERF.costNote(c.level) : "";
      costNote.textContent = note;
      costNote.hidden = !note;
    }

    function renderGallery() {
      galleryHost.innerHTML = "";
      addBtn.setAttribute("aria-expanded", String(galleryOpen));
      if (!galleryOpen) return;
      const search = h("input", { type: "search", placeholder: "Search effects", "aria-label": "Search effects", value: query });
      const chips = h("div", { class: "iasfx-chips", role: "group", "aria-label": "Filter by category" });
      const glist = h("div", { class: "iasfx-glist" });
      const chip = (cat, label) => h("button", { type: "button", "aria-pressed": String(filterCat === cat), text: label,
        onclick: () => { filterCat = cat; renderGallery(); } });
      chips.append(chip("", "All"), ...FX.CATS.map((c) => chip(c, c)));
      const fillList = () => {
        glist.innerHTML = "";
        const q = query.trim().toLowerCase();
        let any = false;
        for (const cat of FX.CATS) {
          if (filterCat && filterCat !== cat) continue;
          const defs = Object.values(FX.EFFECTS).filter((d) => d.cat === cat && (!q || (d.label + " " + d.desc + " " + d.id).toLowerCase().includes(q)));
          if (!defs.length) continue;
          any = true;
          glist.appendChild(h("h5", { text: cat }));
          for (const d of defs) glist.appendChild(h("button", { type: "button", class: "iasfx-gitem", "aria-label": "Add " + d.label, onclick: () => addEffect(d.id) },
            h("strong", { text: d.label }), h("span", { text: d.desc })));
        }
        if (!any) glist.appendChild(h("p", { class: "iasfx-desc", text: "No effects match." }));
      };
      search.addEventListener("input", () => { query = search.value; fillList(); });
      search.addEventListener("keydown", (e) => { if (e.key === "Escape") { galleryOpen = false; render(); addBtn.focus(); } });
      fillList();
      galleryHost.appendChild(h("div", { class: "iasfx-gallery", role: "dialog", "aria-label": "Add an effect" }, search, chips, glist));
    }
    function addEffect(type) {
      if (list.length >= FX.MAX_EFFECTS) { fxNotice("At most " + FX.MAX_EFFECTS + " effects."); return; }
      const def = FX.EFFECTS[type];
      const e = { type, on: true, params: FX.readParams(def, {}) };
      list.push(e);
      expanded.add(e);
      galleryOpen = false;
      commit(true);
    }
    function move(from, to) {
      if (to < 0 || to >= list.length || from === to) return;
      const [e] = list.splice(from, 1);
      list.splice(to, 0, e);
      commit(true);
      const btn = listEl.children[to] && listEl.children[to].querySelector(from < to ? ".iasfx-down" : ".iasfx-up");
      if (btn && !btn.disabled) btn.focus();
    }

    function paramControl(entry, def, p, values) {
      const id = uid + "-" + list.indexOf(entry) + "-" + p.id;
      const set = (v) => { entry.params = entry.params || {}; entry.params[p.id] = v; commit(false); };
      if (p.type === "number") {
        const dec = Math.min(decimals(p.step), 4);
        const range = h("input", { type: "range", id, min: p.min, max: p.max, step: p.step, value: values[p.id] });
        const numIn = h("input", { type: "number", min: p.min, max: p.max, step: p.step, value: Number(values[p.id]).toFixed(dec), "aria-label": p.label + " value" });
        range.addEventListener("input", () => { const v = Number(range.value); numIn.value = v.toFixed(dec); set(v); });
        numIn.addEventListener("change", () => { const v = FX.coerce(p, numIn.value); numIn.value = Number(v).toFixed(dec); range.value = v; set(v); });
        return h("div", { class: "iasfx-param" }, h("div", { class: "iasfx-ph" }, h("label", { for: id, text: p.label }), numIn), range);
      }
      if (p.type === "color") {
        const inp = h("input", { type: "color", id, value: values[p.id] });
        inp.addEventListener("input", () => set(inp.value));
        return h("div", { class: "iasfx-param" }, h("div", { class: "iasfx-ph" }, h("label", { for: id, text: p.label }), inp));
      }
      if (p.type === "bool") {
        const inp = h("input", { type: "checkbox", id });
        inp.checked = !!values[p.id];
        inp.addEventListener("change", () => set(inp.checked));
        return h("div", { class: "iasfx-param" }, h("label", { class: "iasfx-check", for: id }, inp, p.label));
      }
      const sel = h("select", { id });
      for (const o of p.options) sel.appendChild(h("option", { value: o, text: pretty(o) }));
      sel.value = values[p.id];
      sel.addEventListener("change", () => set(sel.value));
      return h("div", { class: "iasfx-param" }, h("label", { for: id, text: p.label }), sel);
    }

    function row(entry, i) {
      const def = FX.EFFECTS[entry.type];
      const label = def ? def.label : entry.type + " (unavailable)";
      const open = expanded.has(entry);
      const li = h("li", { class: "iasfx-row" + (entry.on === false ? " iasfx-off" : ""), "data-index": i });
      const handle = h("span", { class: "iasfx-handle", "aria-hidden": "true", title: "Drag to reorder", text: "⋮⋮" });
      handle.addEventListener("pointerdown", () => { li.draggable = true; });
      handle.addEventListener("pointerup", () => { li.draggable = false; });
      li.addEventListener("dragstart", (e) => { dragFrom = i; li.classList.add("iasfx-dragging"); try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); } catch (err) { /* ignore */ } });
      li.addEventListener("dragend", () => { li.draggable = false; li.classList.remove("iasfx-dragging"); dragFrom = -1; });
      li.addEventListener("dragover", (e) => { if (dragFrom < 0) return; e.preventDefault(); li.classList.add("iasfx-drop"); });
      li.addEventListener("dragleave", () => li.classList.remove("iasfx-drop"));
      li.addEventListener("drop", (e) => { e.preventDefault(); li.classList.remove("iasfx-drop"); if (dragFrom >= 0) move(dragFrom, i); });
      const caret = h("button", { type: "button", class: "iasfx-caret", "aria-expanded": String(open), "aria-label": (open ? "Collapse " : "Expand ") + label, text: open ? "▾" : "▸",
        onclick: () => { if (open) expanded.delete(entry); else expanded.add(entry); render(); const b = listEl.children[i] && listEl.children[i].querySelector(".iasfx-caret"); if (b) b.focus(); } });
      const onoff = h("button", { type: "button", class: "iasfx-onoff", "aria-pressed": String(entry.on !== false), "aria-label": "Enable " + label, title: "On / off", text: entry.on !== false ? "On" : "Off",
        onclick: () => { entry.on = entry.on === false; commit(true); focusIn(i, ".iasfx-onoff"); } });
      const solo = h("button", { type: "button", class: "iasfx-solo", "aria-pressed": String(!!entry.solo), "aria-label": "Solo " + label, title: "Solo: show only soloed effects", text: "S",
        onclick: () => { if (entry.solo) delete entry.solo; else entry.solo = true; commit(true); focusIn(i, ".iasfx-solo"); } });
      const up = h("button", { type: "button", class: "iasfx-up", "aria-label": "Move " + label + " up", title: "Move up", text: "↑", disabled: i === 0, onclick: () => move(i, i - 1) });
      const down = h("button", { type: "button", class: "iasfx-down", "aria-label": "Move " + label + " down", title: "Move down", text: "↓", disabled: i === list.length - 1, onclick: () => move(i, i + 1) });
      const rm = h("button", { type: "button", "aria-label": "Remove " + label, title: "Remove", text: "×",
        onclick: () => { list.splice(i, 1); commit(true); focusIn(Math.min(i, list.length - 1), ".iasfx-caret"); } });
      const slow = def && window.IAS_PERF && IAS_PERF.effectWarning ? IAS_PERF.effectWarning(def) : ""; // ias-perf.js
      const name = h("span", { class: "iasfx-name", title: def ? def.desc : "" }, label, def ? h("small", { text: def.cat }) : null,
        slow ? h("small", { class: "iasfx-slow", text: slow }) : null);
      li.appendChild(h("div", { class: "iasfx-head" }, handle, caret, name, onoff, solo, up, down, rm));
      if (open) {
        const body = h("div", { class: "iasfx-body" });
        if (def) {
          body.appendChild(h("p", { class: "iasfx-desc", text: def.desc }));
          if (def.stage !== "render") {
            const mixP = { id: "mix", label: "Mix with input", type: "number", min: 0, max: 1, step: 0.01, default: 1 };
            const wrap = paramControl(entry, def, mixP, { mix: entry.mix == null ? 1 : entry.mix });
            // The mix control writes entry.mix, not a param.
            const rng = wrap.querySelector("input[type=range]"), num = wrap.querySelector("input[type=number]");
            const setMix = (v) => { if (v >= 1) delete entry.mix; else entry.mix = v; commit(false); };
            const fresh = (el) => { const c = el.cloneNode(true); el.replaceWith(c); return c; };
            const r2 = fresh(rng), n2 = fresh(num);
            r2.addEventListener("input", () => { const v = Number(r2.value); n2.value = v.toFixed(2); setMix(v); });
            n2.addEventListener("change", () => { const v = Math.min(1, Math.max(0, Number(n2.value) || 0)); n2.value = v.toFixed(2); r2.value = v; setMix(v); });
            wrap.classList.add("iasfx-mix");
            body.appendChild(wrap);
          }
          const values = FX.readParams(def, entry.params);
          if (!def.params.length) body.appendChild(h("p", { class: "iasfx-desc", text: "No settings." }));
          for (const p of def.params) body.appendChild(paramControl(entry, def, p, values));
        } else body.appendChild(h("p", { class: "iasfx-desc", text: "This effect needs postfx-kernel.js; it is kept but not rendered." }));
        li.appendChild(body);
      }
      return li;
    }
    function focusIn(i, sel) {
      const b = listEl.children[i] && listEl.children[i].querySelector(sel);
      if (b) b.focus();
    }
    function render() {
      renderGallery();
      listEl.innerHTML = "";
      if (!list.length) listEl.appendChild(h("li", { class: "iasfx-empty", text: "No effects yet. Use “+ Add effect” or pick a preset." }));
      list.forEach((e, i) => listEl.appendChild(row(e, i)));
      updateCost();
    }
    fillPresets();
    render();
    return { refresh: () => { list = FX.readStack(sceneEl); lastJson = FX.stringifyStack(list); render(); } };
  };
})();
