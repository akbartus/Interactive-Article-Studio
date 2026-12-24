/**
 * FreeSplatter: images in, 3D Gaussians out.
 *
 * A port of free-splatter.cpp's engine — a patch tokenizer, a plain pre-norm
 * transformer over all views jointly, and a head that emits one Gaussian per
 * input pixel. It shares this project's GGUF reader and its WebGPU device, but
 * nothing else: there is no KV cache, no sampler, no tokenizer, and the graph
 * runs once rather than autoregressively.
 *
 * Written against the C++ source rather than from memory. The details that are
 * easy to get wrong and impossible to notice — the channel layout, which
 * channels get which activation, the pixel-unshuffle order, the SH residual —
 * are all transcribed, and the functions below are the specification the WGSL
 * kernels are tested against.
 *
 * Channel layout for the 23-channel scene checkpoint:
 *
 *   0:3    xyz          passed through
 *   3:15   spherical harmonics, DC first; passed through
 *   15     opacity      sigmoid
 *   16:19  scale        smin + (smax - smin) * sigmoid
 *   19:23  rotation     quaternion (w, x, y, z), L2-normalised
 */

/** Per-channel activation, applied in place to one Gaussian's parameters. */
export function activateGaussian(g, off, gaussianChannels, scaleMin, scaleMax) {
  // Opacity.
  g[off + 15] = 1 / (1 + Math.exp(-g[off + 15]));
  // Scale: a sigmoid mapped into [scaleMin, scaleMax] rather than an exp, which
  // keeps a mis-predicted logit from producing a Gaussian the size of the scene.
  for (let c = 16; c < 19; c++) {
    g[off + c] = scaleMin + (scaleMax - scaleMin) / (1 + Math.exp(-g[off + c]));
  }
  // Rotation: a unit quaternion. The epsilon matters — an all-zero prediction
  // is possible and would otherwise divide by zero.
  let ss = 0;
  for (let c = 19; c < 23; c++) ss += g[off + c] * g[off + c];
  const inv = 1 / (Math.sqrt(ss) + 1e-12);
  for (let c = 19; c < 23; c++) g[off + c] *= inv;
  return g;
}

/** The SH DC scaling constant: 1 / (2 * sqrt(pi)). */
export const SH_C0 = 0.28209479177387814;

/**
 * Rearrange head logits into per-pixel Gaussians.
 *
 * The head emits, for each token, `patch * patch * channels` values ordered
 * (p, q, c) — the pixel within the patch, then the channel. This is the
 * "unshuffle" that turns those back into an image-shaped array, and it is the
 * step with the most opportunity for a silent transposition.
 *
 * With `shResidual`, the input image's own colour is folded into the SH DC term
 * (channels 3:6), so the network predicts a residual rather than absolute
 * colour.
 *
 * @param {Float32Array} logits  [U * S], value j of token s at j + U*s
 * @param {Float32Array} images  view-major NCHW, [N, C, IMG, IMG]
 * @param {object} cfg
 * @returns {Float32Array} [N*IMG*IMG, channels], row ((n*IMG + h)*IMG + w)
 */
export function unshuffleHead(logits, images, cfg) {
  const { nViews: N, imageSize: IMG, patchSize: P, gaussianChannels: Gc,
          inChannels: C, shResidual } = cfg;
  const G = IMG / P;                 // patches per side
  const TPV = G * G;                 // tokens per view
  const U = P * P * Gc;              // values per token
  const S = N * TPV;

  const out = new Float32Array(N * IMG * IMG * Gc);
  for (let s = 0; s < S; s++) {
    const n = (s / TPV) | 0, t = s % TPV;
    const hp = (t / G) | 0, wp = t % G;
    for (let j = 0; j < U; j++) {
      const p = (j / (P * Gc)) | 0;
      const q = ((j / Gc) | 0) % P;
      const c = j % Gc;
      const hh = hp * P + p, ww = wp * P + q;
      let val = logits[j + U * s];
      if (shResidual && c >= 3 && c < 6) {
        // The image channel matching this SH component, centred and scaled into
        // SH space.
        const px = images[(((n * C) + (c - 3)) * IMG + hh) * IMG + ww];
        val += (px - 0.5) / SH_C0;
      }
      out[((n * IMG + hh) * IMG + ww) * Gc + c] = val;
    }
  }
  return out;
}

/**
 * Encode one Gaussian as a 32-byte antimatter15 `.splat` record.
 *
 * Two conversions are folded in, and both are easy to omit:
 *  - the engine works in OpenCV convention (y down, z forward) while viewers
 *    expect OpenGL (y up), a 180-degree rotation about X;
 *  - the quaternion is remapped to match, then quantised around 128.
 *
 * Layout: pos[3]f32, scale[3]f32, rgba[4]u8, rot[4]u8.
 */
export function encodeSplatRecord(out, at, pos, scale, quatWxyz, rgb, opacity) {
  const dv = new DataView(out.buffer, out.byteOffset + at, 32);
  const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const u8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;

  dv.setFloat32(0, pos[0], true);
  dv.setFloat32(4, -pos[1], true);
  dv.setFloat32(8, -pos[2], true);
  dv.setFloat32(12, scale[0], true);
  dv.setFloat32(16, scale[1], true);
  dv.setFloat32(20, scale[2], true);
  out[at + 24] = u8(c01(rgb[0]) * 255);
  out[at + 25] = u8(c01(rgb[1]) * 255);
  out[at + 26] = u8(c01(rgb[2]) * 255);
  out[at + 27] = u8(c01(opacity) * 255);

  // (w, x, y, z) -> (-x, w, -z, y), then renormalise and quantise.
  const q = [-quatWxyz[1], quatWxyz[0], -quatWxyz[3], quatWxyz[2]];
  const nrm = Math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2 + q[3] ** 2) + 1e-12;
  for (let c = 0; c < 4; c++) out[at + 28 + c] = u8((q[c] / nrm) * 128 + 128);
}

/** SH degree 0 to linear RGB: the DC term plus the constant offset. */
export function shDcToRgb(dc0, dc1, dc2) {
  return [0.5 + SH_C0 * dc0, 0.5 + SH_C0 * dc1, 0.5 + SH_C0 * dc2];
}

/**
 * Write a full `.splat` file from activated Gaussians.
 *
 * Gaussians whose opacity is below `minOpacity` are dropped: the head emits one
 * per pixel, most of which are background the network has already marked
 * transparent, and keeping them costs 32 bytes each for nothing.
 */
export function writeSplat(gaussians, cfg, { minOpacity = 0.02, trimPercentile = 'auto' } = {}) {
  const Gc = cfg.gaussianChannels;
  const count = gaussians.length / Gc;
  let keep = [];
  for (let r = 0; r < count; r++) {
    if (gaussians[r * Gc + 15] >= minOpacity) keep.push(r);
  }
  /* Optional distance trim.
   *
   * One gaussian per pixel per view means every background pixel becomes a
   * splat, and background DEPTH is the least reliable thing the network
   * predicts: those land far behind the subject and form a shell around it.
   * Dropping the farthest `1 - trimPercentile` of the cloud removes the shell
   * and leaves the subject. Measured from the MEDIAN centre, because the mean
   * is already dragged outward by the very points being trimmed.
   *
   * trimPercentile = 1 keeps everything, which is right for a scene
   * reconstruction where the "background" is the subject. */
  /* 'auto' = run the detectors with no percentile cap; a number = also cap
   * at that fraction; 'off' = keep everything. */
  if (trimPercentile !== 'off' && keep.length > 64) {
    const at = (r, k) => gaussians[r * Gc + k];
    const med = (k) => { const a = keep.map((r) => at(r, k)).sort((p, q) => p - q); return a[a.length >> 1]; };
    const c = [med(0), med(1), med(2)];
    const d = keep.map((r) => Math.hypot(at(r, 0) - c[0], at(r, 1) - c[1], at(r, 2) - c[2]));
    const sorted = [...d].sort((a, b) => a - b);
    const far = sorted[sorted.length - 1] || 1;
    let cut = null;

    /* One gaussian per pixel per view means every background pixel becomes a
     * splat, and background depth is the least reliable thing the network
     * predicts. Those form a shell around the subject. Two shapes of shell,
     * needing two different tests — the first version only had the first, and
     * missed a reported case badly.
     *
     * 1. A DISTANT shell leaves a radial gap: nothing physical sits between
     *    the subject and it, so the sorted radii jump. */
    {
      const lo = Math.floor(sorted.length * 0.25), hi = Math.floor(sorted.length * 0.98);
      let best = 1;
      for (let i = lo; i < hi - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        if (a <= 1e-6) continue;
        const ratio = b / a;
        if (ratio > best) { best = ratio; if (ratio >= 2) cut = (a + b) / 2; }
      }
    }

    /* 2. An ADJACENT shell — a backdrop a little behind the subject, which is
     *    what a tabletop capture produces — has no gap at all, and can be most
     *    of the cloud, so a percentile cannot reach it either. But the radial
     *    histogram still shows the subject as one hump and the shell as
     *    another, with a VALLEY between them. Cut at the deepest valley that
     *    has real mass on both sides. */
    if (cut === null) {
      const B = 64, h = new Float64Array(B);
      for (const r of d) h[Math.min(B - 1, Math.floor(r / far * B))]++;
      const sm = new Float64Array(B);
      for (let i = 0; i < B; i++) sm[i] = (h[Math.max(0, i - 1)] + h[i] + h[Math.min(B - 1, i + 1)]) / 3;
      let peak = 0;
      for (let i = 1; i < B; i++) if (sm[i] > sm[peak]) peak = i;
      let bestI = -1, bestScore = 0;
      for (let i = peak + 2; i < B - 2; i++) {
        let after = 0;
        for (let j = i + 1; j < B; j++) if (sm[j] > after) after = sm[j];
        if (after <= 0) continue;
        const score = (Math.min(sm[peak], after) - sm[i]) / Math.max(1e-9, sm[peak]);
        if (score > bestScore) { bestScore = score; bestI = i; }
      }
      // 0.35 is the shallowest valley worth acting on; below it the cloud is
      // continuous and cutting would eat the subject
      if (bestI >= 0 && bestScore >= 0.35) cut = (bestI + 1) / B * far;
    }

    // 3. an explicit percentile always wins, so the control can override both
    if (typeof trimPercentile === 'number' && trimPercentile > 0 && trimPercentile < 1)
      cut = Math.min(cut ?? Infinity, sorted[Math.floor(sorted.length * trimPercentile)] ?? Infinity);

    if (cut !== null && isFinite(cut)) keep = keep.filter((_, i) => d[i] <= cut);
  }
  const out = new Uint8Array(keep.length * 32);
  let at = 0;
  for (const row of keep) {
    const g = row * Gc;
    encodeSplatRecord(
      out, at,
      [gaussians[g], gaussians[g + 1], gaussians[g + 2]],
      [gaussians[g + 16], gaussians[g + 17], gaussians[g + 18]],
      [gaussians[g + 19], gaussians[g + 20], gaussians[g + 21], gaussians[g + 22]],
      shDcToRgb(gaussians[g + 3], gaussians[g + 4], gaussians[g + 5]),
      gaussians[g + 15]);
    at += 32;
  }
  return out;
}
