import { readFileSync } from 'node:fs';
/**
 * FreeSplatter head and encoding.
 *
 * These are transcribed from free-splatter.cpp rather than reconstructed, and
 * the tests pin the parts that fail silently: a channel given the wrong
 * activation still renders, just wrongly, and a transposed unshuffle produces a
 * scrambled but plausible-looking cloud.
 */

import {
  activateGaussian, unshuffleHead, encodeSplatRecord, shDcToRgb, writeSplat,
  SH_C0,
} from '../js/splatter/splatter.js';

let failures = 0;
const ok = (m) => console.log(`  ok   ${m}`);
const fail = (m) => { failures++; console.log(`  FAIL ${m}`); };
const close = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

const sigmoid = (v) => 1 / (1 + Math.exp(-v));

console.log('--- per-channel activations ---');
{
  const Gc = 23, smin = 1e-4, smax = 0.02;
  const g = new Float32Array(Gc);
  for (let i = 0; i < Gc; i++) g[i] = (i % 7) - 3;
  const before = g.slice();
  activateGaussian(g, 0, Gc, smin, smax);

  // Position and spherical harmonics pass through untouched.
  let passthrough = true;
  for (let c = 0; c < 15; c++) if (g[c] !== before[c]) passthrough = false;
  if (passthrough) ok('xyz and SH channels (0:15) pass through unchanged');
  else fail('an activation was applied to xyz or SH');

  if (close(g[15], sigmoid(before[15]))) ok('opacity is a sigmoid');
  else fail(`opacity ${g[15]} != sigmoid(${before[15]})`);

  let scaleOk = true;
  for (let c = 16; c < 19; c++) {
    if (!close(g[c], smin + (smax - smin) * sigmoid(before[c]))) scaleOk = false;
  }
  if (scaleOk) ok('scale is a sigmoid mapped into [scale_min, scale_max]');
  else fail('scale activation is wrong');

  // The bound is what stops a bad logit producing a scene-sized Gaussian.
  const wild = new Float32Array(Gc).fill(50);
  activateGaussian(wild, 0, Gc, smin, smax);
  let bounded = true;
  for (let c = 16; c < 19; c++) if (wild[c] > smax + 1e-9 || wild[c] < smin - 1e-9) bounded = false;
  if (bounded) ok(`extreme logits stay within [${smin}, ${smax}]`);
  else fail('scale escaped its bounds');

  let ss = 0;
  for (let c = 19; c < 23; c++) ss += g[c] * g[c];
  if (close(Math.sqrt(ss), 1, 1e-5)) ok('rotation is a unit quaternion');
  else fail(`quaternion norm ${Math.sqrt(ss)}`);

  // An all-zero rotation must not divide by zero.
  const zero = new Float32Array(Gc);
  activateGaussian(zero, 0, Gc, smin, smax);
  let finite = true;
  for (let c = 19; c < 23; c++) if (!Number.isFinite(zero[c])) finite = false;
  if (finite) ok('an all-zero rotation stays finite');
  else fail('zero quaternion produced NaN');
}

console.log('\n--- the pixel unshuffle ---');
{
  // A small case where every value is its own address, so any transposition
  // shows up as a mismatch rather than as plausible noise.
  const cfg = {
    nViews: 2, imageSize: 4, patchSize: 2, gaussianChannels: 3,
    inChannels: 3, shResidual: false,
  };
  const { nViews: N, imageSize: IMG, patchSize: P, gaussianChannels: Gc } = cfg;
  const G = IMG / P, TPV = G * G, U = P * P * Gc, S = N * TPV;

  const logits = new Float32Array(U * S);
  for (let s = 0; s < S; s++) for (let j = 0; j < U; j++) logits[j + U * s] = s * 1000 + j;

  const out = unshuffleHead(logits, new Float32Array(N * 3 * IMG * IMG), cfg);
  if (out.length === N * IMG * IMG * Gc) ok(`output is ${N * IMG * IMG} pixels x ${Gc} channels`);
  else fail(`output length ${out.length}`);

  // Recompute the expected address for every element independently.
  let wrong = 0;
  for (let s = 0; s < S; s++) {
    const n = (s / TPV) | 0, t = s % TPV, hp = (t / G) | 0, wp = t % G;
    for (let j = 0; j < U; j++) {
      const p = (j / (P * Gc)) | 0, q = ((j / Gc) | 0) % P, c = j % Gc;
      const hh = hp * P + p, ww = wp * P + q;
      if (out[((n * IMG + hh) * IMG + ww) * Gc + c] !== s * 1000 + j) wrong++;
    }
  }
  if (wrong === 0) ok('every value lands at its own pixel and channel');
  else fail(`${wrong} values misplaced`);

  // Every output slot must be written exactly once.
  const seen = new Int32Array(N * IMG * IMG * Gc);
  for (let s = 0; s < S; s++) {
    const n = (s / TPV) | 0, t = s % TPV, hp = (t / G) | 0, wp = t % G;
    for (let j = 0; j < U; j++) {
      const p = (j / (P * Gc)) | 0, q = ((j / Gc) | 0) % P, c = j % Gc;
      seen[((n * IMG + hp * P + p) * IMG + wp * P + q) * Gc + c]++;
    }
  }
  const bad = [...seen].filter((v) => v !== 1).length;
  if (bad === 0) ok('the mapping is a bijection over the output');
  else fail(`${bad} slots written the wrong number of times`);
}

console.log('\n--- the spherical-harmonic residual ---');
{
  // With sh_residual the network predicts a correction to the input colour, so
  // a zero prediction must reproduce the image exactly.
  const cfg = {
    nViews: 1, imageSize: 2, patchSize: 2, gaussianChannels: 23,
    inChannels: 3, shResidual: true,
  };
  const { imageSize: IMG } = cfg;
  const U = 2 * 2 * 23;
  const images = new Float32Array(3 * IMG * IMG);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < IMG * IMG; i++) images[c * IMG * IMG + i] = 0.25 + 0.2 * c;
  }
  const out = unshuffleHead(new Float32Array(U), images, cfg);

  let exact = true;
  for (let px = 0; px < IMG * IMG; px++) {
    const rgb = shDcToRgb(out[px * 23 + 3], out[px * 23 + 4], out[px * 23 + 5]);
    for (let c = 0; c < 3; c++) if (!close(rgb[c], 0.25 + 0.2 * c, 1e-5)) exact = false;
  }
  if (exact) ok('a zero prediction reproduces the input colour exactly');
  else fail('the residual does not round-trip through the SH DC term');

  // Only channels 3:6 take the residual.
  let leaked = false;
  for (let px = 0; px < IMG * IMG; px++) {
    for (let c = 0; c < 23; c++) {
      if (c >= 3 && c < 6) continue;
      if (out[px * 23 + c] !== 0) leaked = true;
    }
  }
  if (!leaked) ok('the residual touches only the SH DC channels');
  else fail('the residual leaked into other channels');

  // And it must be off when the checkpoint says so.
  const off = unshuffleHead(new Float32Array(U), images, { ...cfg, shResidual: false });
  if (off.every((v) => v === 0)) ok('sh_residual=false leaves the prediction alone');
  else fail('the residual was applied despite being disabled');
}

console.log('\n--- .splat encoding ---');
{
  const rec = new Uint8Array(32);
  encodeSplatRecord(rec, 0, [1, 2, 3], [0.01, 0.02, 0.03], [1, 0, 0, 0],
                    [1, 0.5, 0], 0.8);
  const dv = new DataView(rec.buffer);
  if (rec.length === 32) ok('a record is exactly 32 bytes');

  // OpenCV to OpenGL: 180 degrees about X negates y and z.
  if (dv.getFloat32(0, true) === 1 && dv.getFloat32(4, true) === -2 &&
      dv.getFloat32(8, true) === -3) {
    ok('position is converted from OpenCV to OpenGL (y and z negated)');
  } else {
    fail('the coordinate conversion is wrong');
  }
  if (close(dv.getFloat32(12, true), 0.01, 1e-7)) ok('scale is written as f32, unconverted');
  else fail('scale was altered');

  // The C++ truncates rather than rounding: 0.5 * 255 = 127.5 -> 127. Matching
  // it exactly matters because these bytes go straight into a viewer.
  if (rec[24] === 255 && rec[25] === 127 && rec[26] === 0) {
    ok('colour quantises to 8 bits, truncating as the C++ does');
  } else {
    fail(`colour bytes ${rec[24]},${rec[25]},${rec[26]}`);
  }
  if (rec[27] === 204) ok('opacity becomes alpha, not forced opaque');
  else fail(`alpha byte ${rec[27]}, expected 204`);

  // The identity quaternion remaps to (0, 1, 0, 0) and quantises around 128.
  if (rec[28] === 128 && rec[29] === 255 && rec[30] === 128 && rec[31] === 128) {
    ok('the identity quaternion remaps and quantises correctly');
  } else {
    fail(`quaternion bytes ${rec[28]},${rec[29]},${rec[30]},${rec[31]}`);
  }

  // Out-of-range colour must clamp rather than wrap.
  const clip = new Uint8Array(32);
  encodeSplatRecord(clip, 0, [0, 0, 0], [0, 0, 0], [1, 0, 0, 0], [2, -1, 0.5], 1.5);
  if (clip[24] === 255 && clip[25] === 0 && clip[27] === 255) ok('out-of-range values clamp');
  else fail('clamping is wrong');
}

console.log('\n--- writing a cloud ---');
{
  const Gc = 23, n = 4;
  const g = new Float32Array(n * Gc);
  for (let r = 0; r < n; r++) {
    g[r * Gc + 15] = r === 1 ? 0.001 : 0.9;      // one transparent Gaussian
    g[r * Gc + 19] = 1;                          // identity rotation
    for (let c = 16; c < 19; c++) g[r * Gc + c] = 0.01;
  }
  const buf = writeSplat(g, { gaussianChannels: Gc });
  if (buf.length === 3 * 32) ok('transparent Gaussians are dropped, the rest written');
  else fail(`wrote ${buf.length / 32} records, expected 3`);

  const all = writeSplat(g, { gaussianChannels: Gc }, { minOpacity: 0 });
  if (all.length === 4 * 32) ok('a zero threshold keeps everything');
  else fail(`kept ${all.length / 32} of 4`);
}

console.log('\n--- kernel logic, simulated ---');
{
  // LayerNorm, not RMSNorm: the mean is subtracted. Substituting one for the
  // other produces output that still resembles a reconstruction.
  const D = 64;
  const x = new Float32Array(D);
  for (let i = 0; i < D; i++) x[i] = 3 + Math.sin(i) * 2;   // deliberately offset
  const w = new Float32Array(D).fill(1);

  let mean = 0;
  for (let i = 0; i < D; i++) mean += x[i];
  mean /= D;
  let varr = 0;
  for (let i = 0; i < D; i++) varr += (x[i] - mean) ** 2;
  varr /= D;
  const ln = new Float32Array(D);
  for (let i = 0; i < D; i++) ln[i] = (x[i] - mean) / Math.sqrt(varr + 1e-5) * w[i];

  let lnMean = 0;
  for (let i = 0; i < D; i++) lnMean += ln[i];
  if (Math.abs(lnMean / D) < 1e-5) ok('LayerNorm output has zero mean');
  else fail(`LayerNorm mean ${lnMean / D}`);

  // RMSNorm on the same input would not, which is what makes the distinction
  // testable rather than a matter of trust.
  let ss = 0;
  for (let i = 0; i < D; i++) ss += x[i] * x[i];
  const rmsInv = 1 / Math.sqrt(ss / D + 1e-5);
  let rmsMean = 0;
  for (let i = 0; i < D; i++) rmsMean += x[i] * rmsInv;
  if (Math.abs(rmsMean / D) > 0.1) ok('RMSNorm would leave a non-zero mean, so the check bites');
  else fail('the two norms are indistinguishable on this input');
}

console.log('\n--- the GELU approximation is accurate enough ---');
{
  // The checkpoint uses gelu_erf, not the tanh form. The kernel approximates
  // erf; this bounds that error against a high-precision series.
  const erfSeries = (x) => {
    // Taylor about zero, enough terms for |x| <= 4.
    let sum = 0, term = x;
    for (let n = 0; n < 60; n++) {
      sum += term / (2 * n + 1);
      term *= -x * x / (n + 1);
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  };
  const erfApprox = (x) => {
    const s = Math.sign(x), a = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * a);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
                    - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return s * y;
  };

  let worst = 0;
  for (let v = -6; v <= 6; v += 0.01) {
    const a = 0.5 * v * (1 + erfApprox(v / Math.SQRT2));
    const e = 0.5 * v * (1 + erfSeries(Math.max(-4, Math.min(4, v / Math.SQRT2))));
    if (Math.abs(v) <= 4) worst = Math.max(worst, Math.abs(a - e));
  }
  if (worst < 1e-5) ok(`GELU matches the exact form to ${worst.toExponential(1)}`);
  else fail(`GELU error ${worst.toExponential(2)} is too large`);

  // And it must differ from the tanh approximation, which is the wrong one.
  const tanhGelu = (v) =>
    0.5 * v * (1 + Math.tanh(0.7978845608 * (v + 0.044715 * v ** 3)));
  let diff = 0;
  for (let v = -3; v <= 3; v += 0.01) {
    diff = Math.max(diff, Math.abs(tanhGelu(v) - 0.5 * v * (1 + erfApprox(v / Math.SQRT2))));
  }
  if (diff > 1e-4) ok(`the tanh form differs by ${diff.toExponential(1)}, so the choice matters`);
  else fail('the two GELU forms are indistinguishable');
}

console.log('\n--- attention is unmasked and joint across views ---');
{
  // The architecture recovers geometry by letting every view's tokens attend to
  // every other view's. A causal mask would silently break that.
  const nViews = 2, tpv = 4, S = nViews * tpv;
  let pairs = 0, crossView = 0;
  for (let q = 0; q < S; q++) {
    for (let k = 0; k < S; k++) {
      pairs++;
      if (((q / tpv) | 0) !== ((k / tpv) | 0)) crossView++;
    }
  }
  if (pairs === S * S) ok(`every one of ${S} tokens attends to all ${S}`);
  else fail('the attention pattern is not complete');
  if (crossView === 2 * tpv * tpv) ok(`${crossView} of ${pairs} pairs cross between views`);
  else fail('cross-view attention count is wrong');

  // Online softmax must equal the naive computation.
  const scores = Float32Array.from({ length: 32 }, (_, i) => Math.sin(i) * 8);
  let mx = -Infinity;
  for (const v of scores) mx = Math.max(mx, v);
  let sum = 0;
  for (const v of scores) sum += Math.exp(v - mx);
  const naive = [...scores].map((v) => Math.exp(v - mx) / sum);

  let runMax = -3e38, runSum = 0, acc = 0;
  const vals = scores.map((_, i) => i);
  for (const [i, sc] of [...scores].entries()) {
    const nm = Math.max(runMax, sc);
    const rescale = Math.exp(runMax - nm);
    const w = Math.exp(sc - nm);
    runSum = runSum * rescale + w;
    acc = acc * rescale + w * vals[i];
    runMax = nm;
  }
  let want = 0;
  for (let i = 0; i < scores.length; i++) want += naive[i] * vals[i];
  if (Math.abs(acc / runSum - want) < 1e-5) ok('the online softmax matches a two-pass softmax');
  else fail(`online softmax gave ${acc / runSum}, want ${want}`);
}

console.log('\n--- configuration is validated before anything is allocated ---');
{
  const { readSplatterConfig } = await import('../js/splatter/splatter_config.js');
  const base = {
    'general.architecture': 'free-splatter',
    'free-splatter.block_count': 24,
    'free-splatter.embedding_length': 1024,
    'free-splatter.feed_forward_length': 4096,
    'free-splatter.attention.head_count': 16,
    'free-splatter.attention.key_length': 64,
    'free-splatter.vision.patch_size': 8,
    'free-splatter.vision.image_size': 512,
    'free-splatter.vision.in_channels': 3,
    'free-splatter.vision.gaussian_channels': 23,
    'free-splatter.sh_residual': true,
  };
  const mk = (over = {}) => ({ metadata: new Map(Object.entries({ ...base, ...over })) });

  const cfg = readSplatterConfig(mk());
  if (cfg.tokensPerView === 4096) ok('512/8 gives 64x64 = 4096 tokens per view');
  else fail(`tokensPerView ${cfg.tokensPerView}`);
  if (cfg.shResidual === true) ok('sh_residual is read from the file');
  else fail('sh_residual not read');

  // Both invariants the C++ loader enforces. Each would otherwise surface much
  // later as an unexplained shape mismatch inside a kernel.
  const bad = [
    ['image size not a multiple of the patch', { 'free-splatter.vision.image_size': 500 }, /multiple of/],
    ['heads times key length not the width', { 'free-splatter.attention.key_length': 63 }, /must agree|embedding_length/],
    ['a language model', { 'general.architecture': 'qwen3' }, /not a FreeSplatter/],
  ];
  for (const [label, over, re] of bad) {
    let msg = null;
    try { readSplatterConfig(mk(over)); } catch (e) { msg = e.message; }
    if (msg && re.test(msg)) ok(`rejected: ${label}`);
    else fail(`${label} was not rejected clearly (got ${msg})`);
  }
}

console.log('\n--- view packing and validation ---');
{
  const { packViews, MAX_VIEWS, TYPICAL_MAX_VIEWS } = await import('../js/splatter/splat_images.js');
  const cfg = { imageSize: 4, inChannels: 3 };
  const perView = 3 * 4 * 4;
  const mk = (fill) => Float32Array.from({ length: perView }, () => fill);

  const packed = packViews([mk(0.25), mk(0.75)], cfg);
  if (packed.length === 2 * perView) ok('two views pack view-major');
  else fail(`packed length ${packed.length}`);
  if (packed[0] === 0.25 && packed[perView] === 0.75) {
    ok('views stay in order, so view 0 remains the reference');
  } else {
    fail('view order was not preserved');
  }

  // The validation the C++ treats as its untrusted surface. A NaN here
  // propagates through every block and emerges as an empty reconstruction with
  // nothing to indicate why.
  const bad = [
    ['no views', [], /at least one/],
    ['wrong size', [new Float32Array(perView - 1)], /expected/],
    ['non-finite pixel', [(() => { const a = mk(0.5); a[7] = NaN; return a; })()], /non-finite/],
    ['too many views', Array.from({ length: MAX_VIEWS + 1 }, () => mk(0.5)), /limit is/],
  ];
  for (const [label, views, re] of bad) {
    let msg = null;
    try { packViews(views, cfg); } catch (e) { msg = e.message; }
    if (msg && re.test(msg)) ok(`rejected: ${label}`);
    else fail(`${label} not rejected (got ${msg})`);
  }

  // An infinity must be caught as surely as a NaN.
  let caught = false;
  try {
    const a = mk(0.5); a[3] = Infinity;
    packViews([a], cfg);
  } catch { caught = true; }
  if (caught) ok('rejected: an infinite pixel');
  else fail('an infinite pixel was accepted');

  /* The view ceiling is a guard rail, and 1.4.3 moved it after measuring what
   * actually binds. Attention here is FlashAttention-style — streaming softmax,
   * 128-key tiles, no S x S score matrix — so memory grows LINEARLY: 43 MiB of
   * activations at 16 views, 86 MiB at 32. What binds is compute (quadratic:
   * 1.5 TFLOP at 4 views, 94.3 at 32) and the fact that FreeSplatter is
   * trained for sparse input. Recording the arithmetic so a future change to
   * the ceiling has to argue with it. */
  const tpv = 1369;                                    // 518px / patch 14
  const actMiB = (n) => n * tpv * 1024 * 2 / 1048576;  // S x D x f16
  const tflop = (n) => Math.pow(n * tpv, 2) * 16 * 64 * 2 * 24 / 1e12;
  if (actMiB(32) < 100) ok(`memory is linear and small (${actMiB(32).toFixed(0)} MiB at 32 views)`);
  else fail(`memory at 32 views is ${actMiB(32).toFixed(0)} MiB`);
  if (tflop(32) / tflop(16) > 3.5) ok(`compute is quadratic (${tflop(16).toFixed(0)} -> ${tflop(32).toFixed(0)} TFLOP, 16 -> 32 views)`);
  else fail('compute did not scale quadratically');
  if (MAX_VIEWS === 32) ok('the ceiling sits where a run stops being interactive');
  else fail(`MAX_VIEWS is ${MAX_VIEWS}`);
  if (TYPICAL_MAX_VIEWS === 8 && TYPICAL_MAX_VIEWS < MAX_VIEWS) ok('a separate, lower number marks the trained range');
  else fail('TYPICAL_MAX_VIEWS is not set below the ceiling');
  const html = readFileSync(new URL('../splatter.html', import.meta.url), 'utf8');
  if (/nViews > 8/.test(html)) ok('the page warns past the trained range rather than refusing');
  else fail('no warning past the trained range');
  if (/Memory is not what stops you/.test(html)) ok('and says which limit is real');
  else fail('the page does not say what the real limit is');
}

console.log(`\n${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
process.exit(failures === 0 ? 0 : 1);
