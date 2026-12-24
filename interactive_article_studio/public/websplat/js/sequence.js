/* =====================================================================
 *  WebSplat — FlipBook GS
 *  Video (or photos) -> per-frame Depth Anything V2 depth -> feed-forward
 *  3D Gaussian splat -> a playable .splat SEQUENCE (the SHARP-analog "4D"
 *  flipbook we discussed).
 *
 *  IMPORTANT — what this stage is and is NOT:
 *   - It is FEED-FORWARD, single-image-per-frame, exactly like SHARP: each
 *     frame becomes an independent splat by unprojecting its depth map. There
 *     is no per-frame "training" because a single view under-constrains a
 *     Gaussian optimizer (it would overfit that one camera and look wrong from
 *     any other angle). Training needs multiple views — that is what the
 *     Trainer stage (index.html) is for.
 *   - Output frames are written in the SAME .splat byte layout WebSplat'
 *     own exporter uses (32 bytes/gaussian: xyz f32, scale f32x3, RGBA u8,
 *     quaternion u8x4), so they open in Simple GS viewer, SuperSplat, etc.
 *
 *  Depth Anything model files are NOT bundled (they are ~50–350 MB). Place
 *  small.onnx / medium.onnx / large.onnx next to this page. See
 *  docs/STAGES.md.
 * ===================================================================== */
'use strict';

const $ = id => document.getElementById(id);
const SIZE = 518;                         // Depth Anything working resolution
const CXc = SIZE / 2, CYc = SIZE / 2;
const MODEL_FILES = { small: 'small.onnx', medium: 'medium.onnx', large: 'large.onnx' };
const MODEL_CACHE = 'depth-model-v1';     // Cache Storage bucket (survives reloads)

const focalFromFov = fovDeg => 0.5 * SIZE / Math.tan(fovDeg * Math.PI / 360);

const state = {
  frames: [],        // [{imageData}] cover-cropped to SIZE
  splats: [],        // [{buf:ArrayBuffer, count:int}]
  view: null,        // three.js viewer handle
  xform: null,       // shared recenter/scale so the sequence doesn't jump
  playing: false,
  idx: 0,
  fps: 8
};

/* ---------------------------------------------------------------- UI */
const BUILD = '8b41f7d206';   // must match data-seq-build on <body>; mismatch = stale cache
const T0 = performance.now();
const LOG_MAX = 800;
let logLines = 0;
/* Live activity log. Every stage reports here, with an elapsed timestamp, so
 * you can see exactly what the pipeline is doing (and where it stalls). */
function log(msg, level) {
  const el = $('log');
  const t = ((performance.now() - T0) / 1000).toFixed(2).padStart(8, ' ');
  const tag = level === 'warn' ? ' ! ' : level === 'ok' ? ' + ' : '   ';
  const line = t + 's' + tag + msg;
  if (el) {
    el.textContent += line + '\n';
    logLines++;
    if (logLines > LOG_MAX) {
      const keep = el.textContent.split('\n').slice(-LOG_MAX);
      el.textContent = keep.join('\n'); logLines = LOG_MAX;
    }
    const auto = $('autoscroll');
    if (!auto || auto.checked) el.scrollTop = el.scrollHeight;
    const c = $('logCount'); if (c) c.textContent = logLines + ' lines';
  }
  (level === 'warn' ? console.warn : console.log)('[sequence]', msg);
}
/* The log can scroll out of view, so hard failures also get a banner that is
 * impossible to miss. */
function showError(msg) {
  const b = $('errBanner');
  if (b) { b.textContent = msg; b.hidden = false; }
  log(msg, 'warn');
}
function hideError() { const b = $('errBanner'); if (b) b.hidden = true; }
/* Never let one missing element abort a whole handler: a build mismatch used to
 * throw mid-way through generate(), leaving some buttons enabled and others not
 * with the reason buried in a log the user could not scroll to. */
function setDisabled(id, v) {
  const e = $(id);
  if (e) e.disabled = v;
  else log(`UI element #${id} is missing — sequence.html and sequence.js look out of sync`, 'warn');
}
function on(id, ev, fn) {
  const e = $(id);
  if (e) e.addEventListener(ev, fn);
  else log(`cannot bind "${ev}" on #${id} — element missing`, 'warn');
}
function clearLog() { const el = $('log'); if (el) el.textContent = ''; logLines = 0; const c = $('logCount'); if (c) c.textContent = '0 lines'; }
const setStatus = (m, frac) => { $('statusLine').textContent = m; if (frac !== undefined) $('bar').firstElementChild.style.width = (frac * 100).toFixed(1) + '%'; };
const tick = () => new Promise(r => setTimeout(r, 0));
const MB = b => (b / 1048576).toFixed(2) + ' MB';
// coarse disparity statistics + banding check (a quantized/int8 model collapses
// the map to a handful of levels, which reconstructs as flat stacked slabs)
function dispStats(disp) {
  let mn = Infinity, mx = -Infinity, sum = 0, n = 0;
  const seen = new Set();
  for (let i = 0; i < disp.length; i += 7) {
    const v = disp[i]; if (v < mn) mn = v; if (v > mx) mx = v; sum += v; n++;
    if (seen.size <= 64) seen.add(Math.round(v * 255));
  }
  return { mn, mx, mean: sum / Math.max(1, n), bands: seen.size };
}

/* =====================================================================
 *  1. Depth Anything: persistent cache + WebGPU session + inference
 *     (loader mirrors the reference app; the model is fetched exactly once
 *     and served from Cache Storage thereafter)
 * ===================================================================== */
async function loadModelBuffer(url) {
  const key = new URL(url, location.href).href;
  const secure = typeof caches !== 'undefined' && window.isSecureContext;
  let cache = null;
  if (secure) { try { cache = await caches.open(MODEL_CACHE); } catch (e) { cache = null; } }
  if (cache) {
    const hit = await cache.match(key);
    if (hit) {
      const buf = await hit.arrayBuffer();
      const want = +(hit.headers.get('X-Model-Length') || 0);
      if (!want || buf.byteLength === want) {
        log(`model cache HIT: ${url} (${MB(buf.byteLength)}) — no download needed`, 'ok');
        return buf;
      }
      log(`model cache entry for ${url} was truncated — re-downloading`, 'warn');
      await cache.delete(key);
    }
    try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) {}
  }
  log(`model cache MISS: fetching ${url} …`);
  const res = await fetch(key, { cache: 'no-store' });
  if (!res.ok) throw new Error(`could not fetch ${url}: ${res.status} ${res.statusText} — is the .onnx file next to this page?`);
  const total = +(res.headers.get('Content-Length') || 0);
  let buf;
  if (res.body) {
    const reader = res.body.getReader(); const chunks = []; let done = 0;
    for (;;) { const r = await reader.read(); if (r.done) break; chunks.push(r.value); done += r.value.byteLength;
      setStatus(total ? `Downloading ${url}… ${(done / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB (one time)` : `Downloading ${url}… ${(done / 1048576).toFixed(0)} MB (one time)`, total ? done / total : undefined); }
    const u8 = new Uint8Array(done); let o = 0; for (const c of chunks) { u8.set(c, o); o += c.byteLength; } buf = u8.buffer;
  } else buf = await res.arrayBuffer();
  if (cache) { try { await cache.put(key, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.byteLength), 'X-Model-Length': String(buf.byteLength) } })); log(`depth model: ${(buf.byteLength / 1048576).toFixed(0)} MB downloaded and cached`); } catch (e) { log(`depth model: downloaded but could NOT be cached (${e.message || e})`); } }
  return buf;
}

let sessionPromise = null, sessionModel = null;
function modelName() { return ($('modelSel') && MODEL_FILES[$('modelSel').value]) ? $('modelSel').value : 'medium'; }
function getSession() {
  if (!sessionPromise) {
    const want = modelName(); sessionModel = want;
    sessionPromise = (async () => {
      ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 2);
      const url = MODEL_FILES[want];
      log(`loading depth model "${want}" (${url}) …`);
      const model = await loadModelBuffer(url);
      log(`model bytes ready (${MB(model.byteLength)}) — creating inference session…`);
      if (navigator.gpu) {
        try {
          const s = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all', enableMemPattern: true, enableCpuMemArena: false, executionMode: 'sequential', logSeverityLevel: 3 });
          setBackend('WebGPU');
          log(`depth backend: WebGPU · model "${want}"`, 'ok');
          log(`  graph inputs: [${s.inputNames.join(', ')}] · outputs: [${s.outputNames.join(', ')}]`);
          return s;
        } catch (e) { log('WebGPU init failed (' + (e.message || e) + ') — falling back to WASM'); }
      } else log('WebGPU unavailable — using WASM');
      ort.env.wasm.proxy = true;
      const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 });
      setBackend('WASM');
      log(`depth backend: WASM, ${ort.env.wasm.numThreads} threads · model "${want}" (expect ~5-15 s / frame)`, 'warn');
      log(`  graph inputs: [${s.inputNames.join(', ')}] · outputs: [${s.outputNames.join(', ')}]`);
      return s;
    })();
  }
  return sessionPromise;
}
async function switchModel() {
  const want = modelName();
  if (want === sessionModel && sessionPromise) return;
  if (sessionPromise) { try { const s = await sessionPromise; if (s && s.release) await s.release(); } catch (e) {} }
  sessionPromise = null; sessionModel = null;
  log(`depth model set to "${want}" (${MODEL_FILES[want]})`);
}

function toModelInput(imageData, imagenet) {
  const n = SIZE * SIZE, d = imageData.data, out = new Float32Array(n * 3);
  const mean = imagenet ? [0.485, 0.456, 0.406] : [0, 0, 0];
  const std = imagenet ? [0.229, 0.224, 0.225] : [1, 1, 1];
  for (let i = 0; i < n; i++) {
    out[i] = (d[i * 4] / 255 - mean[0]) / std[0];
    out[i + n] = (d[i * 4 + 1] / 255 - mean[1]) / std[1];
    out[i + 2 * n] = (d[i * 4 + 2] / 255 - mean[2]) / std[2];
  }
  return out;
}
function resampleDisp(src, sw, sh) {
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) { const sy = Math.min(sh - 1, (y * sh / SIZE) | 0);
    for (let x = 0; x < SIZE; x++) { const sx = Math.min(sw - 1, (x * sw / SIZE) | 0); out[y * SIZE + x] = src[sy * sw + sx]; } }
  return out;
}
// -> Float32Array(SIZE*SIZE) normalized to [0,1], 1 = NEAR (Depth Anything
//    regresses larger-is-nearer disparity, so we min-max and keep that sense)
let loggedShape = false;
async function runDepth(imageData) {
  const session = await getSession();
  const inputName = session.inputNames[0], outputName = session.outputNames[0];
  const imagenet = inputName === 'pixel_values';
  if (!loggedShape) log(`  input "${inputName}" [1,3,${SIZE},${SIZE}] · normalization: ${imagenet ? 'ImageNet mean/std' : 'raw /255'}`);
  const input = new ort.Tensor(toModelInput(imageData, imagenet), [1, 3, SIZE, SIZE]);
  const result = await session.run({ [inputName]: input });
  const t = result[outputName];
  const oh = t.dims[t.dims.length - 2], ow = t.dims[t.dims.length - 1];
  if (!loggedShape) { log(`  output "${outputName}" dims [${t.dims.join(',')}]${(ow !== SIZE || oh !== SIZE) ? ' — resampling to ' + SIZE + 'x' + SIZE : ''}`); loggedShape = true; }
  let raw = new Float32Array(t.data.buffer, t.data.byteOffset, ow * oh);
  if (ow !== SIZE || oh !== SIZE) raw = resampleDisp(raw, ow, oh);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < raw.length; i++) { const v = raw[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const disp = new Float32Array(raw.length), inv = 1 / Math.max(hi - lo, 1e-9);
  for (let i = 0; i < raw.length; i++) disp[i] = (raw[i] - lo) * inv;
  return disp;
}

/* =====================================================================
 *  2. Image + video ingestion (cover-crop to SIZE; sharpest frame / slice)
 * ===================================================================== */
async function loadSquare(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
  return coverCrop(src, src.width, src.height);
}
function coverCrop(src, w, h) {
  const s = Math.min(w, h), cv = document.createElement('canvas');
  cv.width = SIZE; cv.height = SIZE;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}
function focusScore(imgData) {   // variance of Laplacian (sharpness)
  const { data, width: w, height: h } = imgData, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; sum += l; sum2 += l * l; n++; }
  if (!n) return 0; const mean = sum / n; return sum2 / n - mean * mean;
}
function seekVideo(video, t) {
  return new Promise(res => { let done = false; const fin = () => { if (done) return; done = true; video.removeEventListener('seeked', fin); res(); };
    video.addEventListener('seeked', fin); try { video.currentTime = t; } catch (e) { fin(); } setTimeout(fin, 2500); });
}
function videoDuration(video) {
  return new Promise(res => { if (isFinite(video.duration) && video.duration > 0) return res(video.duration);
    const on = () => { video.removeEventListener('timeupdate', on); video.currentTime = 0; res(video.duration); };
    video.addEventListener('timeupdate', on); try { video.currentTime = 1e101; } catch (e) { res(video.duration); } setTimeout(() => res(video.duration), 3000); });
}
async function videoToFrames(file, count, onProg) {
  const url = URL.createObjectURL(file), video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
  video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
  document.body.appendChild(video);
  try {
    video.src = url;
    await new Promise((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(new Error('could not decode that video')); setTimeout(() => rej(new Error('video metadata timed out')), 20000); });
    const dur = await videoDuration(video);
    if (!isFinite(dur) || dur <= 0) throw new Error('video length unknown — try re-exporting the clip');
    log(`video "${file.name}": ${dur.toFixed(2)} s, ${video.videoWidth}x${video.videoHeight} — extracting ${count} frames`);
    state.srcDuration = dur;
    const CAND = 3, frames = [];
    const scores = [];
    for (let i = 0; i < count; i++) {
      const t0 = dur * i / count, t1 = dur * (i + 1) / count;
      let best = null, bestS = -1;
      for (let c = 0; c < CAND; c++) {
        const t = Math.min(t0 + (t1 - t0) * (c + 0.5) / CAND, Math.max(0, dur - 0.04));
        await seekVideo(video, t);
        let img; try { img = coverCrop(video, video.videoWidth || 1280, video.videoHeight || 720); } catch (e) { continue; }
        const s = focusScore(img);
        if (s > bestS) { bestS = s; best = img; }
        if (onProg) onProg(i + (c + 1) / CAND, count);
      }
      if (best) { frames.push(best); scores.push(bestS); }
      if (onProg) onProg(i + 1, count);
      if (count <= 40 || (i % 10 === 0) || i === count - 1)
        log(`  slice ${i + 1}/${count} @ ${(dur * (i + 0.5) / count).toFixed(2)}s · sharpness ${bestS.toFixed(0)}`);
    }
    if (frames.length < 1) throw new Error('could not extract usable frames');
    const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
    const worst = Math.min.apply(null, scores);
    log(`video -> ${frames.length} frames (sharpest of ${CAND} candidates per slice) · mean sharpness ${mean.toFixed(0)}, worst ${worst.toFixed(0)}`, 'ok');
    if (worst < mean * 0.25) log('  at least one slice is much blurrier than the rest — that part of the clip moved too fast; a slower pass helps', 'warn');
    return frames;
  } finally { video.removeAttribute('src'); try { video.load(); } catch (e) {} video.remove(); URL.revokeObjectURL(url); }
}

/* =====================================================================
 *  3. CORE (unit-tested): depth map -> Gaussians -> .splat bytes
 *     - inverse-depth unprojection through the estimated focal length
 *     - adaptive depth-discontinuity culling  (kills the fg→bg "curtain")
 *     - grazing-normal culling                (kills silhouette streaks)
 *     - optional normal-oriented anisotropic disks (better off-axis)
 * ===================================================================== */
/* ---- optional edge-aware depth cleanup -------------------------------
 * A monocular depth net blurs across object boundaries; the RGB image knows
 * exactly where those boundaries are. Median first (Hirschmuller 2008) to kill
 * isolated spikes without moving edges, then a joint bilateral (Kopf et al.)
 * that re-weights each pixel by neighbours of SIMILAR COLOUR, so depth edges
 * snap to colour edges. Together they remove most of the fg->bg smearing. */
function medianDisp3(disp) {
  const out = Float32Array.from(disp), v = new Float32Array(9);
  for (let y = 1; y < SIZE - 1; y++)
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x; let k = 0;
      for (let dy = -1; dy <= 1; dy++) { const r = i + dy * SIZE; v[k++] = disp[r - 1]; v[k++] = disp[r]; v[k++] = disp[r + 1]; }
      for (let a = 1; a < 9; a++) { const t = v[a]; let b = a - 1; while (b >= 0 && v[b] > t) { v[b + 1] = v[b]; b--; } v[b + 1] = t; }
      out[i] = v[4];
    }
  return out;
}
function sharpenDispByColor(disp, rgb) {
  const lum = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < lum.length; i++) lum[i] = 0.299 * rgb[i * 4] + 0.587 * rgb[i * 4 + 1] + 0.114 * rgb[i * 4 + 2];
  const sigma = 16, wLUT = new Float32Array(256);
  for (let i = 0; i < 256; i++) wLUT[i] = Math.exp(-(i * i) / (2 * sigma * sigma));
  const out = new Float32Array(disp.length), r = 2;
  for (let y = 0; y < SIZE; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(SIZE - 1, y + r);
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x, l0 = lum[i];
      const x0 = Math.max(0, x - r), x1 = Math.min(SIZE - 1, x + r);
      let acc = 0, wsum = 0;
      for (let yy = y0; yy <= y1; yy++) { const row = yy * SIZE;
        for (let xx = x0; xx <= x1; xx++) { const j = row + xx;
          const w = wLUT[Math.min(255, Math.abs(lum[j] - l0) | 0)]; acc += disp[j] * w; wsum += w; } }
      out[i] = acc / wsum;
    }
  }
  return out;
}
/* Reshape the normalized disparity before unprojection. gamma < 1 lifts distant
 * detail, gamma > 1 pushes it away; the result is re-normalized to [0,1] so the
 * near/far trims keep a consistent meaning. */
function shapeDisp(disp, gamma) {
  if (!(gamma > 0) || Math.abs(gamma - 1) < 1e-6) return disp;
  const out = new Float32Array(disp.length);
  for (let i = 0; i < disp.length; i++) out[i] = Math.pow(Math.max(0, disp[i]), gamma);
  return out;
}

function quatFromNormal(nx, ny, nz) {
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  let hx = 0, hy = 0, hz = 1; if (Math.abs(nz) > 0.9) { hx = 1; hy = 0; hz = 0; }
  let d = hx * nx + hy * ny + hz * nz;
  let t1x = hx - d * nx, t1y = hy - d * ny, t1z = hz - d * nz;
  const t1l = Math.hypot(t1x, t1y, t1z) || 1; t1x /= t1l; t1y /= t1l; t1z /= t1l;
  const t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x;
  const m00 = t1x, m01 = t2x, m02 = nx, m10 = t1y, m11 = t2y, m12 = ny, m20 = t1z, m21 = t2z, m22 = nz;
  const tr = m00 + m11 + m22, sq = v => Math.sqrt(Math.max(0, v));
  let qw, qx, qy, qz;
  if (tr > 0) { let s = sq(tr + 1) * 2 || 1e-8; qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { let s = sq(1 + m00 - m11 - m22) * 2 || 1e-8; qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s; }
  else if (m11 > m22) { let s = sq(1 + m11 - m00 - m22) * 2 || 1e-8; qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s; }
  else { let s = sq(1 + m22 - m00 - m11) * 2 || 1e-8; qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s; }
  const ql = Math.hypot(qw, qx, qy, qz);
  if (!(ql > 1e-8) || !Number.isFinite(ql)) return [1, 0, 0, 0];
  return [qw / ql, qx / ql, qy / ql, qz / ql];
}
function unprojectFrame(disp, rgb, opt) {
  const f = opt.focal, stride = opt.stride || 2;
  const dscale = opt.dscale ?? 0.9, dshift = opt.dshift ?? 0.12;
  const oriented = opt.oriented !== false, thinFactor = opt.thin ?? 0.25, scaleMul = opt.scaleMul ?? 1.4;
  const near = opt.dropFar ?? 0.03;          // disparity below this = sky/background, discard
  const nearMax = opt.dropNear ?? 1.01;      // disparity above this = too close, discard
  const edgeMul = opt.edgeMul ?? 3;          // higher = more tolerant of depth steps
  const grazeCos = opt.grazeCos ?? 0.18;     // higher = cull more near-tangent surface
  const zExag = opt.zExag ?? 1;              // relief exaggeration about a depth pivot
  const gs = [];
  for (let i = 0; i < disp.length - 1; i += 13) gs.push(Math.abs(disp[i + 1] - disp[i]));
  gs.sort((a, b) => a - b);
  const gCut = Math.min(0.09, Math.max(0.008, gs[(gs.length * 0.985) | 0] * edgeMul));
  // pivot for relief exaggeration: the depth at the frame's mean disparity, so
  // scaling happens ABOUT the subject instead of about the camera
  let dsum = 0, dn = 0;
  for (let i = 0; i < disp.length; i += 7) { dsum += disp[i]; dn++; }
  const zPivot = 1 / Math.max(0.04, dshift + dscale * (dsum / Math.max(1, dn)));
  const zAt = (x, y) => {
    const d = disp[y * SIZE + x];
    const zi = Math.max(0.04, dshift + dscale * d);
    let z = 1 / zi;
    if (zExag !== 1) z = Math.max(1e-4, zPivot + (z - zPivot) * zExag);
    return z;
  };
  // each sample stays on its own viewing ray, so exaggerating relief never
  // shears the image — only the distance along the ray changes
  const Pt = (x, y) => { const z = zAt(x, y); return [(x - CXc) / f * z, -(y - CYc) / f * z, -z, z]; };
  const xyz = [], col = [], scl = [], quat = [];
  const wantSrc = opt.wantSrc !== false;   // per-gaussian source pixel index (for scene flow)
  const src = wantSrc ? [] : null;
  let culledFar = 0, culledEdge = 0, culledGraze = 0;
  for (let y = 0; y < SIZE - stride; y += stride) {
    for (let x = 0; x < SIZE - stride; x += stride) {
      const i = y * SIZE + x, d = disp[i];
      if (d < near || d > nearMax) { culledFar++; continue; }
      const dxv = disp[i + stride], dyv = disp[i + stride * SIZE];
      if (Math.abs(d - dxv) > gCut || Math.abs(d - dyv) > gCut) { culledEdge++; continue; }
      const p = Pt(x, y), px = Pt(x + stride, y), py = Pt(x, y + stride);
      const ux = px[0] - p[0], uy = px[1] - p[1], uz = px[2] - p[2];
      const vx = py[0] - p[0], vy = py[1] - p[1], vz = py[2] - p[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nn = Math.hypot(nx, ny, nz), pp = Math.hypot(p[0], p[1], p[2]);
      if (nn > 1e-12 && pp > 1e-12) { const cosang = Math.abs(nx * p[0] + ny * p[1] + nz * p[2]) / (nn * pp); if (cosang < grazeCos) { culledGraze++; continue; } }
      const z = p[3], tang = z * stride / f * scaleMul;
      xyz.push(p[0], p[1], p[2]);
      col.push(rgb[i * 4], rgb[i * 4 + 1], rgb[i * 4 + 2]);
      if (src) src.push(i);
      if (oriented && nn > 1e-12) { scl.push(tang, tang, tang * thinFactor); const q = quatFromNormal(nx, ny, nz); quat.push(q[0], q[1], q[2], q[3]); }
      else { scl.push(tang, tang, tang); quat.push(1, 0, 0, 0); }
    }
  }
  return { xyz, col, scl, quat, src, count: xyz.length / 3, culledFar, culledEdge, culledGraze, gCut };
}
const clamp255 = v => Math.max(0, Math.min(255, Math.round(v)));
// 32 bytes/gaussian, identical to WebSplat exportSplat():
//   [0..11] xyz f32 · [12..23] scale f32x3 · [24..27] RGBA u8 · [28..31] quat u8x4
function packSplat(g, opacity) {
  const N = g.count, buf = new ArrayBuffer(N * 32), f32 = new Float32Array(buf), u8 = new Uint8Array(buf);
  const ob = clamp255((opacity ?? 0.92) * 255);
  for (let j = 0; j < N; j++) {
    const o = j * 32, of = o / 4;
    f32[of] = g.xyz[3 * j]; f32[of + 1] = g.xyz[3 * j + 1]; f32[of + 2] = g.xyz[3 * j + 2];
    f32[of + 3] = g.scl[3 * j]; f32[of + 4] = g.scl[3 * j + 1]; f32[of + 5] = g.scl[3 * j + 2];
    u8[o + 24] = clamp255(g.col[3 * j]); u8[o + 25] = clamp255(g.col[3 * j + 1]); u8[o + 26] = clamp255(g.col[3 * j + 2]); u8[o + 27] = ob;
    let qw = g.quat[4 * j], qx = g.quat[4 * j + 1], qy = g.quat[4 * j + 2], qz = g.quat[4 * j + 3];
    const n = Math.hypot(qw, qx, qy, qz) || 1; qw /= n; qx /= n; qy /= n; qz /= n;
    u8[o + 28] = clamp255((qw * 0.5 + 0.5) * 255); u8[o + 29] = clamp255((qx * 0.5 + 0.5) * 255);
    u8[o + 30] = clamp255((qy * 0.5 + 0.5) * 255); u8[o + 31] = clamp255((qz * 0.5 + 0.5) * 255);
  }
  return buf;
}

/* =====================================================================
 *  4. store-only ZIP writer (validated against `unzip`) — one download for
 *     the whole sequence
 * ===================================================================== */
function crc32(bytes) {
  let table = crc32.t;
  if (!table) { table = crc32.t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function makeZip(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let offset = 0;
  const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
    const local = new Uint8Array(lh.length + name.length + data.length); local.set(lh, 0); local.set(name, lh.length); local.set(data, lh.length + name.length); chunks.push(local);
    const ch = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset));
    const cent = new Uint8Array(ch.length + name.length); cent.set(ch, 0); cent.set(name, ch.length); central.push(cent);
    offset += local.length;
  }
  let cenSize = 0; for (const c of central) cenSize += c.length; const cenStart = offset;
  const end = new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(files.length), u16(files.length), u32(cenSize), u32(cenStart), u16(0)));
  const out = new Uint8Array(offset + cenSize + end.length); let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; } for (const c of central) { out.set(c, p); p += c.length; } out.set(end, p);
  return out;
}
function download(blob, name) { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000); }

/* =====================================================================
 *  5. three.js preview — splats as camera-facing soft points. This is a
 *     PREVIEW only (no depth sort / anisotropy). The exported .splat carries
 *     the real oriented gaussians for a proper splat renderer.
 * ===================================================================== */
/* =====================================================================
 *  5. REAL SPLAT PREVIEW (not a point cloud)
 *
 *  Each gaussian is drawn as an instanced quad whose 2D extent comes from the
 *  projected 3D covariance, exactly as a 3DGS rasteriser does:
 *      Sigma3d = R diag(scale^2) R^T          (world)
 *      Sigma2d = J W Sigma3d W^T J^T          (screen, pixels)
 *  with W the camera rotation and J the Jacobian of the perspective divide.
 *  The quad is then oriented along Sigma2d's eigenvectors and shaded with a
 *  gaussian falloff, so an edge-on splat renders as a thin streak and a
 *  face-on one as a round disk — which is the whole visual difference between
 *  real splats and a point cloud.
 *
 *  Constants (the 4.0 covariance inflation, sqrt(2*lambda) axes, +/-2 quad and
 *  exp(-dot) falloff) are kept identical to splaTV's shader so the preview and
 *  the exported .splatv look the same.
 *
 *  Splats are alpha-blended front-to-back with no depth buffer, so they must be
 *  depth-sorted; a 16-bit counting sort re-runs only when the camera actually
 *  moves. Data lives in a float texture (4 texels per splat) and the sort only
 *  rewrites a per-instance index, which is far cheaper than reordering it all.
 * ===================================================================== */
const PREVIEW_CAP = 220000;      // splats drawn in the preview; exports are unaffected

/* =====================================================================
 *  5. REAL SPLAT PREVIEW (not a point cloud)
 *
 *  Each gaussian is an instanced quad sized from its PROJECTED 3D covariance:
 *      Sigma3d = R diag(scale^2) R^T          (world)
 *      Sigma2d = J W Sigma3d W^T J^T          (screen, pixels)
 *  The quad is aligned to Sigma2d's eigenvectors and shaded with a gaussian
 *  falloff, so an edge-on splat is a thin streak and a face-on one a disk.
 *
 *  Deliberately the most conservative GPU path available: plain instanced
 *  attributes (no data texture, so no float-texture support question), default
 *  GLSL1 ShaderMaterial (no GLSL3, no texelFetch, no three.js preamble
 *  collisions). Depth sorting permutes the attribute arrays directly, which
 *  costs a little more per sort than re-indexing but removes an entire class of
 *  driver-dependent failure.
 * ===================================================================== */
const SPLAT_VS = `
precision highp float;
attribute vec4 iPos;      // centre.xyz, opacity
attribute vec3 iScale;
attribute vec4 iQuat;     // w, x, y, z
attribute vec3 iColor;
uniform vec2 uFocal;
uniform vec2 uViewport;
uniform float uSizeMul;
varying vec4 vColor;
varying vec2 vQuad;
// GLSL ES 1.00 has neither transpose() nor a mat3(mat4) constructor
mat3 tr3(mat3 m) {
  return mat3(vec3(m[0][0], m[1][0], m[2][0]),
              vec3(m[0][1], m[1][1], m[2][1]),
              vec3(m[0][2], m[1][2], m[2][2]));
}
void main() {
  vec4 cam = modelViewMatrix * vec4(iPos.xyz, 1.0);
  float zc = -cam.z;
  if (zc < 0.02) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec4 clip = projectionMatrix * cam;
  float lim = 1.3 * clip.w;
  if (clip.x < -lim || clip.x > lim || clip.y < -lim || clip.y > lim) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

  vec4 q = iQuat;
  vec3 sc = iScale * uSizeMul;
  mat3 S = mat3(sc.x, 0.0, 0.0,  0.0, sc.y, 0.0,  0.0, 0.0, sc.z);
  // written row-wise; GLSL reads these as columns, giving R^T, which is what
  // transpose(M)*M below needs in order to produce R diag(s^2) R^T
  mat3 R = mat3(
    1.0 - 2.0*(q.z*q.z + q.w*q.w), 2.0*(q.y*q.z - q.x*q.w),       2.0*(q.y*q.w + q.x*q.z),
    2.0*(q.y*q.z + q.x*q.w),       1.0 - 2.0*(q.y*q.y + q.w*q.w), 2.0*(q.z*q.w - q.x*q.y),
    2.0*(q.y*q.w - q.x*q.z),       2.0*(q.z*q.w + q.x*q.y),       1.0 - 2.0*(q.y*q.y + q.z*q.z));
  mat3 M = S * R;
  mat3 Vrk = 4.0 * tr3(M) * M;
  // columns chosen so transpose(J) is the standard 2x3 perspective Jacobian
  mat3 J = mat3(
    uFocal.x / zc, 0.0, uFocal.x * cam.x / (zc * zc),
    0.0, uFocal.y / zc, uFocal.y * cam.y / (zc * zc),
    0.0, 0.0, 0.0);
  mat3 W3 = mat3(modelViewMatrix[0].xyz, modelViewMatrix[1].xyz, modelViewMatrix[2].xyz);
  mat3 T = tr3(W3) * J;
  mat3 cov2d = tr3(T) * Vrk * T;

  float mid = 0.5 * (cov2d[0][0] + cov2d[1][1]);
  float rad = length(vec2(0.5 * (cov2d[0][0] - cov2d[1][1]), cov2d[0][1]));
  float l1 = mid + rad, l2 = mid - rad;
  if (l2 < 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec2 dir = normalize(vec2(cov2d[0][1], l1 - cov2d[0][0]));
  vec2 major = min(sqrt(2.0 * l1), 1024.0) * dir;
  vec2 minor = min(sqrt(2.0 * l2), 1024.0) * vec2(dir.y, -dir.x);

  vColor = vec4(iColor, iPos.w);
  vQuad = position.xy;
  vec2 centre = clip.xy / clip.w;
  gl_Position = vec4(centre + (position.x * major + position.y * minor) / uViewport, 0.0, 1.0);
}`;

const SPLAT_FS = `
precision highp float;
varying vec4 vColor;
varying vec2 vQuad;
void main() {
  float A = -dot(vQuad, vQuad);
  if (A < -4.0) discard;                       // clip the quad to ~2 sigma
  float B = exp(A) * vColor.a;                 // gaussian falloff
  gl_FragColor = vec4(B * vColor.rgb, B);      // premultiplied, front-to-back
}`;

function ensureViewer() {
  if (state.view) return state.view;
  const canvas = $('viewer');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 200); camera.position.set(0, 0.25, 3.0);
  const controls = new THREE.OrbitControls(camera, canvas); controls.enableDamping = true;
  const scene = new THREE.Scene();

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: { uFocal: { value: new THREE.Vector2(600, 600) },
                uViewport: { value: new THREE.Vector2(1, 1) },
                uSizeMul: { value: 1 } },
    vertexShader: SPLAT_VS, fragmentShader: SPLAT_FS,
    /* DoubleSide is REQUIRED, not cosmetic. The quad is offset by
     *     p.x * major + p.y * minor
     * and minor is major's direction rotated -90 degrees, so that basis has
     * determinant -|major||minor| — negative for every splat. Every quad is
     * therefore emitted clockwise, and three.js's default FrontSide enables
     * gl.CULL_FACE, which silently discards all of them: draw calls issue,
     * triangles count, the shader links, and not one fragment survives.
     * splaTV never enables CULL_FACE, which is why the same maths works there. */
    side: THREE.DoubleSide,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneMinusDstAlphaFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneMinusDstAlphaFactor, blendDstAlpha: THREE.OneFactor
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  /* three.js reports shader failures through console.error, invisible to anyone
   * not watching devtools. Mirror them into the activity log. */
  if (!console.__seqHooked) {
    console.__seqHooked = true;
    const origErr = console.error.bind(console);
    console.error = function (...args) {
      try {
        const txt = args.map(a => (typeof a === 'string' ? a : (a && a.message) || '')).join(' ');
        if (/THREE|shader|GLSL|WebGL/i.test(txt)) log('GPU: ' + txt.slice(0, 900), 'warn');
      } catch (e) {}
      origErr(...args);
    };
  }

  const v = { renderer, camera, controls, scene, material, geo, mesh,
              cap: 0, count: 0, centres: null, order: null, lastRow: null,
              src: null, attr: null };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    const H = canvas.height, W = canvas.width;
    // three.js uses a vertical FOV, so fx == fy == H / (2 tan(fov/2))
    const f = H / (2 * Math.tan(camera.fov * Math.PI / 360));
    material.uniforms.uFocal.value.set(f, f);
    material.uniforms.uViewport.value.set(W, H);
  }
  (function loop() {
    resize(); controls.update(); maybeSort(v); renderer.render(scene, camera);
    if (v.wantDiag) { v.wantDiag = false; try { diagnoseRender(v); } catch (e) { log('render diagnostic failed: ' + (e.message || e), 'warn'); } }
    requestAnimationFrame(loop);
  })();

  on('resetCam', 'click', () => { camera.position.set(0, 0.25, 3.0); controls.target.set(0, 0, 0); controls.update(); });
  on('psize', 'input', e => material.uniforms.uSizeMul.value = parseFloat(e.target.value));
  state.view = v; return v;
}

// grow the instance buffers to hold at least n splats
function ensureCapacity(v, n) {
  if (v.cap >= n) return;
  v.cap = n;
  v.src = { pos: new Float32Array(n * 4), scale: new Float32Array(n * 3),
            quat: new Float32Array(n * 4), color: new Float32Array(n * 3) };
  v.attr = {
    pos: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    scale: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3),
    quat: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
    color: new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
  };
  v.geo.setAttribute('iPos', v.attr.pos);
  v.geo.setAttribute('iScale', v.attr.scale);
  v.geo.setAttribute('iQuat', v.attr.quat);
  v.geo.setAttribute('iColor', v.attr.color);
  v.centres = new Float32Array(n * 3);
  v.order = new Uint32Array(n);
}

/* 16-bit counting sort on view depth, then permute the instance attributes into
 * that order. Re-runs only when the camera has actually moved. */
function maybeSort(v) {
  if (!v.count || !v.centres) return;
  v.camera.updateMatrixWorld();
  const vp = new THREE.Matrix4().multiplyMatrices(v.camera.projectionMatrix, v.camera.matrixWorldInverse);
  const e = vp.elements, row = [e[2], e[6], e[10]];
  if (v.lastRow && Math.hypot(row[0] - v.lastRow[0], row[1] - v.lastRow[1], row[2] - v.lastRow[2]) < 0.01) return;
  v.lastRow = row;
  const N = v.count, C = v.centres, BINS = 65536;
  if (!v._depth || v._depth.length < N) v._depth = new Int32Array(N);
  if (!v._counts) { v._counts = new Uint32Array(BINS); v._starts = new Uint32Array(BINS); }
  const depth = v._depth, counts = v._counts, starts = v._starts;
  counts.fill(0);
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < N; i++) {
    const d = ((row[0] * C[3 * i] + row[1] * C[3 * i + 1] + row[2] * C[3 * i + 2]) * 4096) | 0;
    depth[i] = d; if (d < mn) mn = d; if (d > mx) mx = d;
  }
  const inv = mx > mn ? (BINS - 1) / (mx - mn) : 0;
  for (let i = 0; i < N; i++) { depth[i] = ((depth[i] - mn) * inv) | 0; counts[depth[i]]++; }
  starts[0] = 0;
  for (let i = 1; i < BINS; i++) starts[i] = starts[i - 1] + counts[i - 1];
  const order = v.order;
  for (let i = 0; i < N; i++) order[starts[depth[i]]++] = i;   // ascending = nearest first

  const s = v.src, a = v.attr;
  const ap = a.pos.array, asc = a.scale.array, aq = a.quat.array, ac = a.color.array;
  for (let k = 0; k < N; k++) {
    const i = order[k], p4 = k * 4, p3 = k * 3, s4 = i * 4, s3 = i * 3;
    ap[p4] = s.pos[s4]; ap[p4 + 1] = s.pos[s4 + 1]; ap[p4 + 2] = s.pos[s4 + 2]; ap[p4 + 3] = s.pos[s4 + 3];
    aq[p4] = s.quat[s4]; aq[p4 + 1] = s.quat[s4 + 1]; aq[p4 + 2] = s.quat[s4 + 2]; aq[p4 + 3] = s.quat[s4 + 3];
    asc[p3] = s.scale[s3]; asc[p3 + 1] = s.scale[s3 + 1]; asc[p3 + 2] = s.scale[s3 + 2];
    ac[p3] = s.color[s3]; ac[p3 + 1] = s.color[s3 + 1]; ac[p3 + 2] = s.color[s3 + 2];
  }
  a.pos.needsUpdate = a.scale.needsUpdate = a.quat.needsUpdate = a.color.needsUpdate = true;
}

function computeXform() {
  let mnx = 1e9, mny = 1e9, mnz = 1e9, mxx = -1e9, mxy = -1e9, mxz = -1e9, cx = 0, cy = 0, cz = 0, n = 0;
  for (const s of state.splats) { const f = new Float32Array(s.buf); const N = s.buf.byteLength / 32;
    for (let j = 0; j < N; j++) { const b = j * 8, x = f[b], y = f[b + 1], z = f[b + 2];
      cx += x; cy += y; cz += z; n++;
      if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y; if (z < mnz) mnz = z; if (z > mxz) mxz = z; } }
  if (!n) return { cx: 0, cy: 0, cz: 0, s: 1 };
  const ext = Math.max(mxx - mnx, mxy - mny, mxz - mnz, 1e-6);
  return { cx: cx / n, cy: cy / n, cz: cz / n, s: 2.4 / ext };
}


function showSplatFrame(idx) {
  const v = ensureViewer(), s = state.splats[idx];
  if (!s) return;
  const X = state.xform || { cx: 0, cy: 0, cz: 0, s: 1 };
  const dv = new DataView(s.buf), N = s.buf.byteLength / 32;
  const step = N > PREVIEW_CAP ? Math.ceil(N / PREVIEW_CAP) : 1;
  const M = Math.ceil(N / step);
  ensureCapacity(v, M);

  const src = v.src, C = v.centres;
  for (let j = 0, i = 0; i < N; i += step, j++) {
    const o = i * 32, p4 = j * 4, p3 = j * 3;
    const x = (dv.getFloat32(o, true) - X.cx) * X.s;
    const y = (dv.getFloat32(o + 4, true) - X.cy) * X.s;
    const z = (dv.getFloat32(o + 8, true) - X.cz) * X.s;
    src.pos[p4] = x; src.pos[p4 + 1] = y; src.pos[p4 + 2] = z;
    src.pos[p4 + 3] = dv.getUint8(o + 27) / 255;
    C[p3] = x; C[p3 + 1] = y; C[p3 + 2] = z;
    // scales share the view normalisation applied to positions
    src.scale[p3] = dv.getFloat32(o + 12, true) * X.s;
    src.scale[p3 + 1] = dv.getFloat32(o + 16, true) * X.s;
    src.scale[p3 + 2] = dv.getFloat32(o + 20, true) * X.s;
    src.quat[p4] = dv.getUint8(o + 28) / 255 * 2 - 1;
    src.quat[p4 + 1] = dv.getUint8(o + 29) / 255 * 2 - 1;
    src.quat[p4 + 2] = dv.getUint8(o + 30) / 255 * 2 - 1;
    src.quat[p4 + 3] = dv.getUint8(o + 31) / 255 * 2 - 1;
    src.color[p3] = dv.getUint8(o + 24) / 255;
    src.color[p3 + 1] = dv.getUint8(o + 25) / 255;
    src.color[p3 + 2] = dv.getUint8(o + 26) / 255;
  }
  v.count = M;
  v.geo.instanceCount = M;
  v.lastRow = null;                         // force a re-sort (which uploads the attributes)
  maybeSort(v);
  if (!v.diagDone) { v.diagDone = true; v.wantDiag = true; }

  $('frameLabel').textContent = `frame ${idx + 1} / ${state.splats.length} · ${M.toLocaleString()} splats` +
    (step > 1 ? ` (of ${N.toLocaleString()}, preview thinned ${step}×)` : '');
  $('frameRange').value = String(idx); state.idx = idx;
}

function diagnoseRender(v) {
  const gl = v.renderer.getContext();
  const W = v.renderer.domElement.width, H = v.renderer.domElement.height;
  const caps = v.renderer.capabilities;
  log(`=== render check ===`, 'ok');
  log(`  WebGL2 ${caps.isWebGL2} · drawing buffer ${W}x${H} · max texture ${caps.maxTextureSize}`);
  const names = ['iPos', 'iScale', 'iQuat', 'iColor'].map(n => { const at = v.geo.getAttribute(n); return n + ':' + (at ? at.count : 'MISSING'); });
  log(`  instances ${v.geo.instanceCount} · ${names.join(' ')}`);
  // draw calls actually issued last frame — separates "never submitted" from "drew nothing visible"
  const inf = v.renderer.info.render;
  log(`  draw calls ${inf.calls} · triangles ${inf.triangles} · scene children ${v.scene.children.length} · mesh visible ${v.mesh.visible}`,
      inf.calls ? undefined : 'warn');
  const sideName = { 0: 'FrontSide (culls back faces)', 1: 'BackSide', 2: 'DoubleSide' }[v.material.side] || v.material.side;
  log(`  material side ${sideName} · GL CULL_FACE ${gl.isEnabled(gl.CULL_FACE)} · blending ${v.material.blending}`,
      gl.isEnabled(gl.CULL_FACE) ? 'warn' : undefined);
  let prog = null;
  try { prog = v.renderer.properties.get(v.material).currentProgram; } catch (e) {}
  if (prog && prog.program) {
    const ok = gl.getProgramParameter(prog.program, gl.LINK_STATUS);
    const info = (gl.getProgramInfoLog(prog.program) || '').trim();
    log(`  shader linked: ${ok}${info ? ' · ' + info.slice(0, 400) : ''}`, ok ? undefined : 'warn');
  } else {
    log(`  no GL program bound to the material` + (inf.calls ? ' (but draw calls were issued)' : ' and no draw calls were issued'), 'warn');
  }
  const gerr = gl.getError();
  if (gerr) log(`  GL error code ${gerr}`, 'warn');
  // sample the centre of the canvas
  const n = 64, x0 = Math.max(0, (W - n) >> 1), y0 = Math.max(0, (H - n) >> 1);
  const buf = new Uint8Array(n * n * 4);
  gl.readPixels(x0, y0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let lit = 0, maxA = 0;
  for (let i = 0; i < n * n; i++) { const al = buf[i * 4 + 3]; if (al > 2 || buf[i * 4] > 2 || buf[i * 4 + 1] > 2 || buf[i * 4 + 2] > 2) lit++; if (al > maxA) maxA = al; }
  log(`  centre ${n}x${n} pixels written: ${lit} / ${n * n} (max alpha ${maxA})`, lit ? 'ok' : 'warn');
  if (!lit) log(`  nothing reached the framebuffer — see any GPU/shader lines above`, 'warn');
}

/* Measure what is actually being drawn, for the CURRENT camera: projects each
 * sampled gaussian's 3D covariance to screen and reports the distribution of
 * ellipse aspect ratios. Aspect 1.0 everywhere means round blobs; >1 means real
 * anisotropic splats. Uses the same maths as the shader, on the CPU. */
function inspectSplats() {
  const v = state.view, s = state.splats[state.idx];
  if (!v || !s || !v.count) { log('nothing to inspect — generate a sequence first', 'warn'); return; }
  v.wantDiag = true;                        // also re-run the framebuffer check
  v.camera.updateMatrixWorld();
  const e = v.camera.matrixWorldInverse.elements;           // model matrix is identity
  const W = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];   // row-major 3x3
  const t = [e[12], e[13], e[14]];
  const f = v.material.uniforms.uFocal.value.x;
  const A = v.texData, N = v.count;
  const stride = Math.max(1, Math.ceil(N / 8000));
  const aspects = [], scale3d = [];
  let behind = 0;
  for (let j = 0; j < N; j += stride) {
    const b = j * 16;
    const c = [A[b], A[b + 1], A[b + 2]];
    const sc = [A[b + 4], A[b + 5], A[b + 6]];
    const q = [A[b + 8], A[b + 9], A[b + 10], A[b + 11]];
    scale3d.push(Math.max(sc[0], sc[1], sc[2]) / Math.max(1e-9, Math.min(sc[0], sc[1], sc[2])));
    const cam = [W[0] * c[0] + W[1] * c[1] + W[2] * c[2] + t[0],
                 W[3] * c[0] + W[4] * c[1] + W[5] * c[2] + t[1],
                 W[6] * c[0] + W[7] * c[1] + W[8] * c[2] + t[2]];
    const zc = -cam[2];
    if (zc < 0.02) { behind++; continue; }
    const L = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    const w = q[0] / L, x = q[1] / L, y = q[2] / L, z = q[3] / L;
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
               2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
               2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    // Sigma3d = R diag(s^2) R^T, then Sigma_cam = W Sigma3d W^T
    const S3 = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++)
      S3[r * 3 + cc] = R[r * 3] * sc[0] * sc[0] * R[cc * 3] + R[r * 3 + 1] * sc[1] * sc[1] * R[cc * 3 + 1] + R[r * 3 + 2] * sc[2] * sc[2] * R[cc * 3 + 2];
    const WS = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) { let v2 = 0; for (let k = 0; k < 3; k++) v2 += W[r * 3 + k] * S3[k * 3 + cc]; WS[r * 3 + cc] = v2; }
    const SC = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) { let v2 = 0; for (let k = 0; k < 3; k++) v2 += WS[r * 3 + k] * W[cc * 3 + k]; SC[r * 3 + cc] = v2; }
    const J = [f / zc, 0, f * cam[0] / (zc * zc), 0, f / zc, f * cam[1] / (zc * zc)];
    const JS = new Array(6).fill(0);
    for (let r = 0; r < 2; r++) for (let cc = 0; cc < 3; cc++) { let v2 = 0; for (let k = 0; k < 3; k++) v2 += J[r * 3 + k] * SC[k * 3 + cc]; JS[r * 3 + cc] = v2; }
    const C = new Array(4).fill(0);
    for (let r = 0; r < 2; r++) for (let cc = 0; cc < 2; cc++) { let v2 = 0; for (let k = 0; k < 3; k++) v2 += JS[r * 3 + k] * J[cc * 3 + k]; C[r * 2 + cc] = v2; }
    const mid = 0.5 * (C[0] + C[3]), rad = Math.hypot(0.5 * (C[0] - C[3]), C[1]);
    const l1 = mid + rad, l2 = Math.max(1e-12, mid - rad);
    aspects.push(Math.sqrt(l1 / l2));
  }
  if (!aspects.length) { log('inspect: every sampled splat is behind the camera', 'warn'); return; }
  aspects.sort((a, b) => a - b);
  scale3d.sort((a, b) => a - b);
  const pct = p => aspects[Math.min(aspects.length - 1, Math.floor(aspects.length * p))];
  const over = aspects.filter(a => a > 1.2).length / aspects.length * 100;
  log(`=== splat check (frame ${state.idx + 1}, ${aspects.length.toLocaleString()} sampled, current camera) ===`, 'ok');
  log(`  3D axis ratio (max/min scale): median ${scale3d[scale3d.length >> 1].toFixed(2)}  ` +
      `— 1.00 would mean spheres i.e. a point cloud`);
  log(`  projected ellipse aspect: median ${pct(0.5).toFixed(2)} · 90th ${pct(0.9).toFixed(2)} · max ${aspects[aspects.length - 1].toFixed(2)}`);
  log(`  ${over.toFixed(1)}% of splats project more elongated than 1.2:1`);
  if (scale3d[scale3d.length >> 1] < 1.05)
    log(`  these are ISOTROPIC — switch "Normal-oriented disks" on and regenerate`, 'warn');
  else if (pct(0.9) < 1.2)
    log(`  the gaussians are anisotropic in 3D but you are viewing near the capture axis, ` +
        `where surface disks face you and so project as circles. Orbit 45-70° to see them stretch.`);
  else
    log(`  anisotropy is visible from this angle — these are rendering as real splats`);
}

/* playback */
let playTimer = null;
function play() { if (!state.splats.length) return; state.playing = true; $('playBtn').textContent = 'Pause';
  const step = () => { if (!state.playing) return; state.idx = (state.idx + 1) % state.splats.length; showSplatFrame(state.idx); playTimer = setTimeout(step, 1000 / state.fps); }; playTimer = setTimeout(step, 1000 / state.fps); }
function pause() { state.playing = false; $('playBtn').textContent = 'Play'; if (playTimer) clearTimeout(playTimer); }

/* =====================================================================
 *  6. Orchestration
 * ===================================================================== */
/* Read the depth-shaping panel. These reshape the geometry BEFORE it becomes
 * gaussians, which is the only place the 2.5D limitation can be steered. */
function depthOpts() {
  const num = (id, dflt) => { const el = $(id); const v = el ? parseFloat(el.value) : NaN; return Number.isFinite(v) ? v : dflt; };
  return {
    dscale: num('dScaleRange', 0.9),
    dshift: num('dShiftRange', 0.12),
    gamma: num('dGammaRange', 1),
    dropFar: num('trimFarRange', 0.03),
    dropNear: num('trimNearRange', 1.01),
    edgeMul: num('edgeMulRange', 3),
    grazeCos: num('grazeRange', 0.18),
    zExag: num('zExagRange', 1),
    scaleMul: num('splatSizeRange', 1.4),
    cleanup: !!($('cleanupChk') && $('cleanupChk').checked)
  };
}
function resetDepthOpts() {
  const D = { dScaleRange: 0.9, dShiftRange: 0.12, dGammaRange: 1, trimFarRange: 0.03,
              trimNearRange: 1.01, edgeMulRange: 3, grazeRange: 0.18, zExagRange: 1, splatSizeRange: 1.4 };
  for (const k in D) { const el = $(k); if (el) { el.value = String(D[k]); el.dispatchEvent(new Event('input', { bubbles: false })); } }
  const c = $('cleanupChk'); if (c) c.checked = false;
  log('depth options reset to defaults');
  scheduleLiveRebuild(true);          // one rebuild covering all the resets (incl. cleanup off)
}

/* Everything the unprojection + packing needs, read live from the controls.
 * Depth-Anything inference does NOT depend on any of these, which is what makes
 * live editing cheap: the disparity maps are cached and only re-unprojected. */
function splatBuildOpts() {
  return Object.assign({
    focal: focalFromFov(parseFloat($('fovRange').value)),
    stride: parseInt($('detailSel').value, 10),
    oriented: $('orientedChk').checked,
    thin: parseFloat($('thinRange').value),
    opacity: parseFloat($('opacityRange').value)
  }, depthOpts());
}
// disparity after optional cleanup (cached) then the live gamma curve
function shapedDisp(i) {
  const o = depthOpts();
  const base = state.dispBase[i];
  return (o.gamma !== 1) ? shapeDisp(base, o.gamma) : base;
}
// rebuild ONE frame's gaussians from its cached disparity (fast: no ONNX)
function rebuildFrame(i, o) {
  o = o || splatBuildOpts();
  const disp = shapedDisp(i);
  const g = unprojectFrame(disp, state.frames[i].data, o);
  state.splats[i] = { buf: packSplat(g, o.opacity), count: g.count };
  return g;
}
// recompute the cleaned disparity for every frame (the expensive median+bilateral);
// only needed when the cleanup toggle changes
function recomputeCleanup() {
  const on = !!($('cleanupChk') && $('cleanupChk').checked);
  for (let i = 0; i < state.dispRaw.length; i++)
    state.dispBase[i] = on ? sharpenDispByColor(medianDisp3(state.dispRaw[i]), state.frames[i].data) : state.dispRaw[i];
}
// rebuild the WHOLE sequence from cached disparities, then refresh preview + sizes
async function rebuildAll(reason) {
  if (!state.dispRaw || !state.dispRaw.length) return;
  const t0 = performance.now();
  const o = splatBuildOpts();
  const NF = state.dispRaw.length;
  for (let i = 0; i < NF; i++) { rebuildFrame(i, o); if ((i & 15) === 15) await tick(); }
  state.xform = computeXform();
  showSplatFrame(state.idx);
  updateOutputEstimate();
  state.dirty = false;
  const total = state.splats.reduce((a, x) => a + x.count, 0);
  log(`rebuilt ${NF} frames from cached depth (${reason || 'params changed'}) · ` +
      `${total.toLocaleString()} gaussians · ${((performance.now() - t0) / 1000).toFixed(2)}s`, 'ok');
}
/* Live editing: update the visible frame instantly, then debounce a full-sequence
 * rebuild so playback and exports reflect the new params without re-running depth. */
let liveTimer = null;
function scheduleLiveRebuild(cleanupChanged) {
  updateOutputEstimate();
  if (!state.dispRaw || !state.dispRaw.length) return;    // nothing generated yet
  state.dirty = true;
  if (cleanupChanged) recomputeCleanup();
  // instant feedback on the current frame only
  try { rebuildFrame(state.idx); showSplatFrame(state.idx); } catch (e) { log('live preview failed: ' + (e.message || e), 'warn'); }
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { liveTimer = null; rebuildAll('live edit').catch(e => log('rebuild failed: ' + (e.message || e), 'warn')); }, 350);
}
// exports call this so a mid-debounce edit is always flushed into state.splats first
async function flushLiveRebuild() {
  if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
  if (state.dirty) { setStatus('applying latest depth settings…'); await rebuildAll('export flush'); }
}

/* ---- output size ------------------------------------------------------
 * ONE control. "Detail" picks how many of each frame's gaussians are written:
 * 1 in 1 (full), 1 in 2, 1 in 4, 1 in 8. Nothing in memory is touched — the
 * generated sequence is decimated only as it is written — so you can switch
 * presets and re-export as often as you like without regenerating.
 *
 * A .splatv also has a hard ceiling: its texture is 4096 texels wide and the
 * GPU limit is 16384 rows, i.e. 16.7M gaussians. If a preset would exceed
 * that, the writer thins further on its own rather than producing a file no
 * GPU can load. */
const SIZE_PRESETS = { full: 1, half: 2, quarter: 4, tiny: 8 };
const TEX_ROW_LIMIT = 16384, GAUSSIANS_PER_ROW = 1024;
const SPLATV_MAX_GAUSSIANS = TEX_ROW_LIMIT * GAUSSIANS_PER_ROW;

function reduceStep() {
  const el = $('sizeSel');
  return (el && SIZE_PRESETS[el.value]) || 1;
}
/* Every frame is kept — a flipbook with holes in it is not a flipbook. The
 * only reduction is spatial: take 1 gaussian in `step` from each frame. */
function selectFrames(stepOverride) {
  const step = stepOverride || reduceStep();
  return state.splats.map((f, i) => ({
    buf: f.buf, count: f.count, step, keep: Math.ceil(f.count / step), index: i
  }));
}
/* Raise `step` until the sequence fits inside the .splatv texture limit. */
function fittedStep() {
  let step = reduceStep();
  for (;;) {
    let v = 0;
    for (const f of state.splats) v += Math.ceil(f.count / step);
    if (v <= SPLATV_MAX_GAUSSIANS || step >= 4096) return step;
    step *= 2;
  }
}
// take every `step`-th 32-byte record
function decimateSplat(buf, count, step) {
  const src = new Uint8Array(buf);
  if (step <= 1) return src;
  const keep = Math.ceil(count / step), out = new Uint8Array(keep * 32);
  let j = 0;
  for (let i = 0; i < count; i += step) { out.set(src.subarray(i * 32, i * 32 + 32), j * 32); j++; }
  return out;
}
const splatvBytesFor = V => 8 + 1200 + 65536 * Math.ceil(V / GAUSSIANS_PER_ROW);   // header + json + padded texture
function fmtBytes(b) { return b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB'); }
/* Live readout so a size can be dialled in before spending the export. */
function updateOutputEstimate() {
  const el = $('sizeEst'); if (!el) return;
  if (!state.splats.length) { el.textContent = 'Generate a sequence to see output sizes.'; return; }
  const want = reduceStep(), step = fittedStep();
  const sel = selectFrames(step);
  let keep = 0; for (const f of sel) keep += f.keep;
  const rawTotal = state.splats.reduce((a, x) => a + x.count, 0);
  const zipBytes = keep * 32 + sel.length * 110 + 220;
  el.innerHTML = `${sel.length} frames · ${keep.toLocaleString()} of ${rawTotal.toLocaleString()} gaussians` +
    ` &nbsp;→&nbsp; <b>.splatv ${fmtBytes(splatvBytesFor(keep))}</b> · .zip ${fmtBytes(zipBytes)}` +
    (step > want ? ` <i>(auto-thinned a further ${step / want}× to fit the GPU texture limit)</i>` : '');
}

const MAX_FRAMES = 2000;      // hard ceiling; the slider stops earlier, the number box goes all the way
function framesWanted() {
  const n = $('framesNum');
  let v = parseInt(n ? n.value : '12', 10);
  if (!Number.isFinite(v)) v = 12;
  return Math.max(2, Math.min(MAX_FRAMES, v));
}
/* Keep the slider, the number box and the label in agreement. The slider covers
 * the comfortable range; typing in the box can exceed it for long clips. */
function syncFrames(src) {
  const r = $('framesRange'), n = $('framesNum'), lab = $('framesVal');
  if (!r || !n) return;
  let v = parseInt((src === 'num' ? n.value : r.value), 10);
  if (!Number.isFinite(v)) v = 12;
  v = Math.max(2, Math.min(MAX_FRAMES, v));
  const rMax = parseInt(r.max, 10);
  n.value = String(v);
  r.value = String(Math.min(rMax, v));
  if (lab) lab.textContent = v + (v > rMax ? ' (typed)' : '');
  updateEstimate();
}
/* Live cost estimate. Gaussian count scales with (SIZE/stride)^2, and each one
 * is 32 bytes in the .splat format, so the sequence's memory footprint is
 * predictable before you spend minutes generating it. */
function updateEstimate() {
  const el = $('memEst'); if (!el) return;
  const sel = $('detailSel'); const stride = sel ? parseInt(sel.value, 10) : 2;
  const n = state.frames.length || framesWanted();
  const perFrame = Math.pow(SIZE / stride, 2) * 0.80 * 32;      // ~80% survive culling
  const totalMB = perFrame * n / 1048576;
  el.textContent = `~${Math.round(perFrame / 1048576 * 100) / 100} MB/frame · ~${totalMB < 1024 ? totalMB.toFixed(0) + ' MB' : (totalMB / 1024).toFixed(2) + ' GB'} for ${n} frames`;
  el.style.color = totalMB > 700 ? 'var(--red)' : 'var(--ink-3)';
}

const isVideoFile = f => (f.type && f.type.startsWith('video/')) || /\.(mp4|m4v|mov|webm|ogv|avi|mkv|3gp)$/i.test(f.name || '');

async function ingest(fileList) {
  const picked = Array.from(fileList); if (!picked.length) return;
  setStatus('Preparing frames…'); pause();
  const videos = picked.filter(isVideoFile), stills = picked.filter(f => !isVideoFile(f));
  log(`ingest: ${picked.length} file(s) selected — ${videos.length} video, ${stills.length} image`);
  const t0 = performance.now();
  const frames = [];
  for (const f of stills.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    frames.push(await loadSquare(f));
    if (stills.length <= 40 || frames.length % 10 === 0) log(`  loaded image ${frames.length}/${stills.length}: ${f.name}`);
  }
  for (const v of videos) {
    const n = framesWanted();
    const fr = await videoToFrames(v, n, (d, t) => setStatus(`Extracting frames: ${Math.min(t, Math.round(d))} / ${t}`, d / t));
    frames.push(...fr);
  }
  if (!frames.length) { setStatus('No usable frames.'); log('ingest produced no usable frames', 'warn'); return; }
  state.frames = frames;
  renderStrip(frames);
  $('genBtn').disabled = false;
  log(`ingest done: ${frames.length} frame(s) at ${SIZE}x${SIZE} in ${((performance.now() - t0) / 1000).toFixed(1)}s`, 'ok');
  updateEstimate();
  setStatus(`${frames.length} frame(s) ready. Set options, then Generate splat sequence.`);
}
function renderStrip(frames) {
  const el = $('strip'); el.innerHTML = '';
  frames.forEach((im, i) => { const c = document.createElement('canvas'); c.width = 72; c.height = 72;
    const tmp = document.createElement('canvas'); tmp.width = SIZE; tmp.height = SIZE; tmp.getContext('2d').putImageData(im, 0, 0);
    c.getContext('2d').drawImage(tmp, 0, 0, 72, 72); c.title = 'frame ' + (i + 1); el.appendChild(c); });
}

async function generate() {
  if (!state.frames.length) return;
  setDisabled('genBtn', true); pause(); hideError();
  try {
  const t0 = performance.now();
  const focal = focalFromFov(parseFloat($('fovRange').value));
  const stride = parseInt($('detailSel').value, 10);
  const oriented = $('orientedChk').checked;
  const thin = parseFloat($('thinRange').value);
  const opacity = parseFloat($('opacityRange').value);
  const dOpt = depthOpts();
  log(`=== generating splat sequence: ${state.frames.length} frame(s) ===`);
  log(`  focal ${focal.toFixed(0)}px (${$('fovRange').value}° FOV) · stride ${stride} · ` +
      `${oriented ? 'oriented disks, thinness ' + thin : 'isotropic blobs'} · opacity ${opacity} · model "${modelName()}"`);
  log(`  depth: 1/z = ${dOpt.dshift} + ${dOpt.dscale}*d · gamma ${dOpt.gamma} · relief x${dOpt.zExag} · ` +
      `trim far<${dOpt.dropFar} near>${dOpt.dropNear} · edge x${dOpt.edgeMul} · graze ${dOpt.grazeCos} · ` +
      `splat size x${dOpt.scaleMul} · cleanup ${dOpt.cleanup ? 'ON' : 'off'}`);
  state.splats = [];
  state.dispRaw = [];        // raw Depth Anything disparity per frame (cached; ONNX only runs here)
  state.dispBase = [];       // disparity after optional cleanup (cached; recomputed on cleanup toggle)
  const NF = state.frames.length;
  const cleanupOn = dOpt.cleanup;
  let totalBytes = 0, warnedBands = false, warnedEdge = false;
  const bo = splatBuildOpts();
  for (let i = 0; i < NF; i++) {
    setStatus(`Depth + splat: frame ${i + 1} / ${NF}` + (i === 0 && !sessionPromise ? ' (first frame loads the depth model)' : ''), i / NF);
    await tick();

    const tD = performance.now();
    const raw = await runDepth(state.frames[i]);
    const depthMs = performance.now() - tD;
    state.dispRaw[i] = raw;
    state.dispBase[i] = cleanupOn ? sharpenDispByColor(medianDisp3(raw), state.frames[i].data) : raw;

    const disp = shapedDisp(i);
    const st = dispStats(disp);
    if (!warnedBands && st.bands < 24) {
      log(`depth map has only ~${st.bands} distinct levels — the model looks quantized/banded, which reconstructs as flat stacked slabs. Prefer an fp32/fp16 export over an int8-quantized one.`, 'warn');
      warnedBands = true;
    }

    const tU = performance.now();
    const g = unprojectFrame(disp, state.frames[i].data, bo);
    const unprojMs = performance.now() - tU;
    const buf = packSplat(g, bo.opacity);
    state.splats.push({ buf, count: g.count });
    totalBytes += buf.byteLength;

    log(`frame ${i + 1}/${NF}: ${g.count.toLocaleString()} splats · depth ${depthMs.toFixed(0)}ms, unproject ${unprojMs.toFixed(0)}ms · ${MB(buf.byteLength)}`, 'ok');
    log(`   disparity min ${st.mn.toFixed(3)} max ${st.mx.toFixed(3)} mean ${st.mean.toFixed(3)} · edge cut ${g.gCut.toFixed(4)}`);
    log(`   culled: ${g.culledEdge.toLocaleString()} depth-edge, ${g.culledGraze.toLocaleString()} grazing, ${g.culledFar.toLocaleString()} far/sky · running total ${MB(totalBytes)}`);
    if (!warnedEdge && g.gCut >= 0.0899) {
      warnedEdge = true;
      log(`   edge cut is pinned at its 0.09 ceiling, so depth-step culling is as permissive as it can be ` +
          `and foreground→background "curtains" survive. Lower "Edge tolerance" (try 1.0) to actually cut them.`, 'warn');
    }

    if (i === 0 && NF > 1) {
      const projected = buf.byteLength * NF;
      log(`   projected sequence size ~${MB(projected)} for ${NF} frames`);
      if (projected > 700 * 1048576)
        log(`   that is a lot of RAM to hold at once — consider a coarser "Point detail" or fewer frames if the tab gets sluggish`, 'warn');
    }
    await tick();
  }
  state.dirty = false;
  log(`depth cached — the shaping controls now edit the sequence LIVE without re-running depth`, 'ok');

  log(`computing shared recenter/scale across ${state.splats.length} frames…`);
  state.xform = computeXform();
  log(`   center (${state.xform.cx.toFixed(3)}, ${state.xform.cy.toFixed(3)}, ${state.xform.cz.toFixed(3)}) · view scale ${state.xform.s.toFixed(4)}`);
  state.idx = 0; showSplatFrame(0);
  $('frameRange').max = String(state.splats.length - 1);
  $('frameRange').disabled = state.splats.length < 2;
  $('playBtn').disabled = state.splats.length < 2;
  setDisabled('exportFrameBtn', false);
  setDisabled('exportZipBtn', false);
  setDisabled('exportSplatvBtn', false);
  updateOutputEstimate();
  const dt = ((performance.now() - t0) / 1000).toFixed(1);
  const total = state.splats.reduce((s, x) => s + x.count, 0);
  log(`SEQUENCE COMPLETE: ${state.splats.length} frames, ${total.toLocaleString()} gaussians, ${MB(totalBytes)} in ${dt}s ` +
      `(${(parseFloat(dt) / Math.max(1, NF)).toFixed(2)}s per frame)`, 'ok');
  setStatus(`Done: ${state.splats.length} splat frames, ${total.toLocaleString()} gaussians total, in ${dt}s.`, 1);
  const splatvBtn = $('exportSplatvBtn');
  log(`export buttons: .splat ${$('exportFrameBtn') ? 'ready' : 'MISSING'} · ` +
      `.zip ${$('exportZipBtn') ? 'ready' : 'MISSING'} · ` +
      `.splatv ${splatvBtn ? (splatvBtn.disabled ? 'STILL DISABLED' : 'ready') : 'MISSING'}`);
  } finally { setDisabled('genBtn', false); }
}

/* =====================================================================
 *  7. Export
 * ===================================================================== */
async function exportCurrent() {
  await flushLiveRebuild();
  const s = state.splats[state.idx]; if (!s) return;
  const name = `frame_${String(state.idx).padStart(3, '0')}.splat`;
  log(`exporting ${name}: ${s.count.toLocaleString()} gaussians, ${MB(s.buf.byteLength)}`, 'ok');
  download(new Blob([s.buf], { type: 'application/octet-stream' }), name);
}
async function exportZip() {
  if (!state.splats.length) return;
  await flushLiveRebuild();
  const tz = performance.now();
  const step = reduceStep(), sel = selectFrames(step);
  log(`packing ${sel.length} frames into a zip` + (step > 1 ? ` (1 gaussian in ${step})` : '') + '…');
  const files = sel.map((f, i) => ({ name: `frame_${String(i).padStart(3, '0')}.splat`, data: decimateSplat(f.buf, f.count, f.step) }));
  const manifest = { format: 'splat', bytesPerGaussian: 32, build: BUILD,
    sourceDurationSeconds: state.srcDuration || null,
    reduction: { keepOneGaussianIn: step },
    frames: sel.map((f, i) => ({ file: `frame_${String(i).padStart(3, '0')}.splat`, gaussians: f.keep, sourceFrame: f.index })),
    note: 'Per-frame feed-forward 3DGS from Depth Anything (SHARP-analog). Play frames in order for the 4D sequence.' };
  files.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
  const zip = makeZip(files);
  log(`zip ready: ${files.length} entries, ${MB(zip.length)} in ${((performance.now() - tz) / 1000).toFixed(1)}s`, 'ok');
  download(new Blob([zip], { type: 'application/zip' }), 'splat_sequence.zip');
}

/* =====================================================================
 *  7b. .splatv EXPORT — a BOOK FLIP (4DGS container for splaTV)
 *
 *  Format (read off splaTV's hybrid.js loader):
 *    [u32 magic = 0x674b][u32 jsonByteLength][json][texdata]
 *    json = [{ type:"splat", size, texwidth, texheight, cameras:[…] }]
 *    texwidth = 1024*4, texheight = ceil(4*V / texwidth)
 *
 *  Each gaussian owns 16 uint32 (4 RGBA32UI texels). The shader addresses them
 *  as texel ((i & 1023) << 2) | k on row (i >> 10), which is exactly linear
 *  16*i packing, so a flat write is correct.
 *
 *    0..2  f32 x, y, z                     (base position)
 *    3     half2(rot0=qw, rot1=qx)
 *    4     half2(rot2=qy, rot3=qz)
 *    5     half2(scaleX, scaleY)           LINEAR scale (already exp'd)
 *    6     half2(scaleZ, 0)
 *    7     u8 r, g, b, a
 *    8..12 half2 motion_0..8               (cubic trajectory — all zero here)
 *    13,14 half2 omega_0..3                (rotation rate — zero here)
 *    15    half2(trbf_center, trbf_scale)  LINEAR temporal width
 *
 *  ---- Why this is a flipbook, not a cross-fade -------------------------
 *  splaTV's temporal model is a Spacetime Gaussian:
 *      dt       = time - trbf_center
 *      topacity = exp(-(dt / trbf_scale)^2)      culled below 0.02
 *  A gaussian window can never be flat-topped, so ANY overlap between
 *  neighbouring frames double-exposes the scene — two slightly different
 *  depth maps composited on top of each other. That is what made the old
 *  output look smeared and "smashed": temporal width was 1.4 frames, static
 *  gaussians were held 1.25x wider still, and the frames were spaced by an
 *  inverse-sine curve that crowded them near the turnarounds.
 *
 *  Here each frame owns an exclusive slot of width 1/N centred at
 *  (i + 0.5)/N, and trbf_scale is chosen so the RBF hits splaTV's own 0.02
 *  cull threshold exactly at the slot edge:
 *      exp(-(halfSlot / s)^2) = 0.02   ->   s = halfSlot / sqrt(-ln 0.02)
 *  So no two frames are ever lit at the same instant. One page at a time.
 *
 *  The bundled viewer goes one better: the JSON carries `frameOffsets` /
 *  `frameCounts`, so it draws ONLY the active frame's slice of the index
 *  buffer at full opacity — a genuine hard cut, and roughly N times less
 *  vertex work per rendered frame, which is what gets playback comfortably
 *  past 30 fps. Stock splaTV ignores those keys and still plays the file
 *  correctly through the RBF above.
 * ===================================================================== */
const _fv = new Float32Array(1), _iv = new Int32Array(_fv.buffer);
function floatToHalf(float) {          // exact port of splaTV's floatToHalf
  _fv[0] = float;
  const f = _iv[0];
  const sign = (f >> 31) & 0x0001, exp = (f >> 23) & 0x00ff;
  let frac = f & 0x007fffff, newExp;
  if (exp == 0) newExp = 0;
  else if (exp < 113) {
    newExp = 0; frac |= 0x00800000; frac = frac >> (113 - exp);
    if (frac & 0x01000000) { newExp = 1; frac = 0; }
  } else if (exp < 142) newExp = exp - 112;
  else { newExp = 31; frac = 0; }
  return (sign << 15) | (newExp << 10) | (frac >> 13);
}
const packHalf2x16 = (x, y) => (floatToHalf(x) | (floatToHalf(y) << 16)) >>> 0;

/* splaTV renders with +Z forward / +Y down (its projection has w = z and a
 * negated fy). Our gaussians are three.js style: -Z forward, +Y up. A 180°
 * rotation about X converts between them — a proper rotation (det +1), so it
 * composes cleanly onto each gaussian's quaternion instead of mirroring it. */
const flipPos = (x, y, z) => [x, -y, -z];
const flipQuat = (w, x, y, z) => [-x, w, -z, y];   // q' = (0,1,0,0) (x) q

// dt at which splaTV's exp(-(dt/s)^2) crosses its own 0.02 cull threshold
const RBF_CUTOFF = Math.sqrt(-Math.log(0.02));     // 1.97824...

/* Seconds the flipbook should take for one pass. Real time if we know the
 * source clip's length, otherwise the preview's own playback rate. */
function playbackDuration(N) {
  if (state.srcDuration > 0) return state.srcDuration;
  const fps = Math.max(1, state.fps || 8);
  return N / fps;
}

function buildSplatv() {
  if (!state.splats.length) throw new Error('no sequence generated yet');
  const want = reduceStep(), step = fittedStep();
  const frames = selectFrames(step);
  const N = frames.length;
  if (step > want) log(`splatv: preset asked for 1-in-${want} but 1-in-${step} is needed to stay under the GPU texture limit`, 'warn');

  // frame f occupies indices [offsets[f], offsets[f] + counts[f]) in the texture
  const offsets = new Array(N), counts = new Array(N);
  let vertexCount = 0;
  for (let i = 0; i < N; i++) { offsets[i] = vertexCount; counts[i] = frames[i].keep; vertexCount += frames[i].keep; }

  let rawTotal = 0;
  for (const f of state.splats) rawTotal += f.count;
  log(`splatv: ${N} frames · ${rawTotal.toLocaleString()} gaussians raw -> ${vertexCount.toLocaleString()} written (1 in ${step})`);

  const texwidth = 1024 * 4;
  const texheight = Math.ceil((4 * vertexCount) / texwidth);
  if (texheight > TEX_ROW_LIMIT) throw new Error(`texture would be ${texheight} rows, over the ${TEX_ROW_LIMIT} GPU limit — pick a smaller size preset`);
  const texdata = new Uint32Array(texwidth * texheight * 4);
  const texdata_c = new Uint8Array(texdata.buffer);
  const texdata_f = new Float32Array(texdata.buffer);
  log(`splatv: texture ${texwidth} x ${texheight} RGBA32UI = ${MB(texdata.byteLength)}`);
  {
    let seqBytes = 0;
    for (const f of state.splats) seqBytes += f.buf.byteLength;
    const peak = seqBytes + texdata.byteLength * 2;   // sequence + texture + blob copy
    log(`splatv: peak memory ~${MB(peak)} (sequence ${MB(seqBytes)} + texture + blob)`);
    if (peak > 1200 * 1048576)
      log(`that is over ~1.2 GB — if the tab dies, pick a smaller size preset or regenerate at a coarser Point detail`, 'warn');
  }

  /* ---- flipbook timing: one exclusive slot per frame -------------------- */
  const slot = 1 / N;
  const trbfScale = (slot * 0.5) / RBF_CUTOFF;
  const centers = new Array(N);
  for (let i = 0; i < N; i++) centers[i] = (i + 0.5) * slot;
  const duration = playbackDuration(N);
  log(`splatv timing: BOOK FLIP — ${N} frames, slot ${slot.toFixed(5)} of the timeline each, ` +
      `trbf_scale ${trbfScale.toFixed(6)} (frames never overlap)`);
  log(`  the bundled viewer plays this in ${duration.toFixed(2)} s = ${(N / duration).toFixed(1)} fps, and the ` +
      `duration is adjustable there`);
  if (N > 512) log(`splatv: ${N} frames pushes trbf_center past half-float resolution. The bundled viewer is ` +
                   `unaffected (it selects frames by index), but stock splaTV may blur frames together`, 'warn');

  let j = 0;
  for (let fi = 0; fi < N; fi++) {
    const t = centers[fi];
    const dv = new DataView(frames[fi].buf);
    const cnt = frames[fi].count, fstep = frames[fi].step;
    for (let i = 0; i < cnt; i += fstep) {
      const o = i * 32, b = 16 * j;
      const P = flipPos(dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true));
      texdata_f[b + 0] = P[0]; texdata_f[b + 1] = P[1]; texdata_f[b + 2] = P[2];

      const Q = flipQuat(dv.getUint8(o + 28) / 255 * 2 - 1, dv.getUint8(o + 29) / 255 * 2 - 1,
                         dv.getUint8(o + 30) / 255 * 2 - 1, dv.getUint8(o + 31) / 255 * 2 - 1);
      texdata[b + 3] = packHalf2x16(Q[0], Q[1]);
      texdata[b + 4] = packHalf2x16(Q[2], Q[3]);

      // our .splat already stores LINEAR scale, which is what the shader wants
      texdata[b + 5] = packHalf2x16(dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true));
      texdata[b + 6] = packHalf2x16(dv.getFloat32(o + 20, true), 0);

      texdata_c[4 * (b + 7) + 0] = dv.getUint8(o + 24);
      texdata_c[4 * (b + 7) + 1] = dv.getUint8(o + 25);
      texdata_c[4 * (b + 7) + 2] = dv.getUint8(o + 26);
      texdata_c[4 * (b + 7) + 3] = dv.getUint8(o + 27);

      // every frame is an independent snapshot: no trajectory, no spin
      texdata[b + 8] = 0; texdata[b + 9] = 0; texdata[b + 10] = 0;
      texdata[b + 11] = 0; texdata[b + 12] = 0;
      texdata[b + 13] = 0; texdata[b + 14] = 0;

      texdata[b + 15] = packHalf2x16(t, trbfScale);
      j++;
    }
  }

  // splaTV needs cameras[0] or its loader throws. Our gaussians live in the
  // capture camera's own frame, so an identity camera at the origin looks
  // straight at the scene. The stored width/fx pair defines the horizontal
  // field of view; the viewer rescales it to whatever canvas it has.
  const fov = parseFloat($('fovRange').value) || 55;
  const REFW = 1600, REFH = 900;
  const fx = 0.5 * REFW / Math.tan(fov * Math.PI / 360);
  const cameras = [{
    id: 0, img_name: 'websplat', width: REFW, height: REFH,
    position: [0, 0, 0],
    rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    fx: fx, fy: fx
  }];
  /* Extra keys are ignored by stock splaTV (its loader only reads type/size/
   * texwidth/texheight/cameras); the bundled viewer uses them to draw exactly
   * one frame at a time and to set the playback duration. */
  const json = new TextEncoder().encode(JSON.stringify([{
    type: 'splat', size: texdata.byteLength, texwidth, texheight, cameras,
    websplat: { build: BUILD, mode: 'flipbook', frames: N,
                  frameOffsets: offsets, frameCounts: counts,
                  durationSeconds: Math.round(duration * 1000) / 1000,
                  sourceDurationSeconds: state.srcDuration || null,
                  gaussiansPerFrame: Math.round(vertexCount / N) }
  }]));
  const magic = new Uint32Array(2);
  magic[0] = 0x674b;
  magic[1] = json.length;
  const blob = new Blob([magic.buffer, json, texdata.buffer], { type: 'application/octet-stream' });
  return { blob, vertexCount, texwidth, texheight, frames: N, duration,
           bytes: 8 + json.length + texdata.byteLength };
}

async function exportSplatv() {
  if (!state.splats.length) return;
  await flushLiveRebuild();
  const t0 = performance.now();
  try {
    log(`=== building .splatv (book-flip 4DGS for splaTV) ===`);
    const r = buildSplatv();
    log(`splatv ready: ${r.vertexCount.toLocaleString()} gaussians over ${r.frames} frames, ` +
        `${MB(r.bytes)} in ${((performance.now() - t0) / 1000).toFixed(1)}s`, 'ok');
    log(`  open it on the Viewer tab — it plays one frame at a time, so it stays fast and sharp.`);
    download(r.blob, 'sequence.splatv');
  } catch (e) {
    log('splatv export failed: ' + (e.message || e), 'warn');
    setStatus('splatv export failed: ' + (e.message || e));
  }
}

/* =====================================================================
 *  8. Wiring
 * ===================================================================== */
function setBackend(name) { const el = $('backendName'); if (el) el.textContent = name; }
function bindRange(id, valId, fmt) { const r = $(id), v = $(valId); if (!r || !v) return; const upd = () => v.textContent = fmt ? fmt(r.value) : r.value; r.addEventListener('input', upd); upd(); }

window.addEventListener('DOMContentLoaded', () => {
  if (!navigator.gpu) setBackend('WASM (no WebGPU)'); else setBackend('WebGPU (ready)');
  on('fileInput', 'change', function () { ingest(this.files).catch(e => { setStatus('Error: ' + (e.message || e)); showError('Could not read those files: ' + (e.message || e)); }); });
  on('genBtn', 'click', () => generate().catch(e => { console.error(e); setStatus('Error: ' + (e.message || e)); showError('Generation failed: ' + (e.message || e)); }));
  on('modelSel', 'change', switchModel);
  on('playBtn', 'click', () => state.playing ? pause() : play());
  on('frameRange', 'input', function () { pause(); showSplatFrame(parseInt(this.value, 10)); });
  on('exportFrameBtn', 'click', exportCurrent);
  on('exportZipBtn', 'click', exportZip);
  on('exportSplatvBtn', 'click', exportSplatv);
  on('resetDepthBtn', 'click', resetDepthOpts);
  on('inspectBtn', 'click', inspectSplats);
  bindRange('dScaleRange', 'dScaleVal');
  bindRange('dShiftRange', 'dShiftVal');
  bindRange('dGammaRange', 'dGammaVal');
  bindRange('trimFarRange', 'trimFarVal');
  bindRange('trimNearRange', 'trimNearVal');
  bindRange('edgeMulRange', 'edgeMulVal');
  bindRange('grazeRange', 'grazeVal');
  bindRange('zExagRange', 'zExagVal', v => 'x' + v);
  bindRange('splatSizeRange', 'splatSizeVal', v => 'x' + v);
  // LIVE editing: these re-derive gaussians from cached depth (no ONNX re-run)
  const liveIds = ['fovRange', 'detailSel', 'orientedChk', 'thinRange', 'opacityRange',
    'dScaleRange', 'dShiftRange', 'dGammaRange', 'zExagRange',
    'trimFarRange', 'trimNearRange', 'edgeMulRange', 'grazeRange', 'splatSizeRange'];
  for (const id of liveIds) {
    const el = $(id); if (!el) { log(`live control #${id} missing`, 'warn'); continue; }
    const ev = (el.tagName === 'SELECT' || el.type === 'checkbox') ? 'change' : 'input';
    el.addEventListener(ev, () => scheduleLiveRebuild(false));
  }
  on('cleanupChk', 'change', () => scheduleLiveRebuild(true));   // cleanup toggle: recompute the expensive filter
  // depth-overlay "show tips" reveals the per-control hints without bloating the panel
  on('ovTips', 'change', () => { const b = $('depthOvBody'); if (b) b.classList.toggle('show-tips', $('ovTips').checked); });
  on('sizeSel', 'change', updateOutputEstimate);
  on('framesRange', 'input', () => syncFrames('range'));
  on('framesNum', 'input', () => syncFrames('num'));
  on('framesNum', 'change', () => syncFrames('num'));
  on('clearLogBtn', 'click', clearLog);   // detailSel is handled by the live-rebuild wiring
  bindRange('fovRange', 'fovVal', v => v + '°');
  bindRange('thinRange', 'thinVal');
  bindRange('opacityRange', 'opacityVal');
  bindRange('fpsRange', 'fpsVal', v => (state.fps = parseInt(v, 10), v + ' fps'));
  syncFrames('range');
  ensureViewer();

  // startup banner: environment facts worth knowing before anything fails
  const htmlBuild = document.body.getAttribute('data-seq-build');
  log(`WebSplat FlipBook GS · JS build ${BUILD} · HTML build ${htmlBuild || 'unstamped'}`);
  if (htmlBuild && htmlBuild !== BUILD)
    showError(`Stale cache: this page is build ${htmlBuild} but sequence.js is ${BUILD}. ` +
              `Hard-reload (Ctrl/Cmd + Shift + R) — otherwise newer buttons stay disabled.`);
  log(`working resolution ${SIZE}x${SIZE}`);
  log(`  WebGPU: ${navigator.gpu ? 'available' : 'NOT available (will use WASM — much slower)'}`);
  log(`  secure context: ${window.isSecureContext ? 'yes' : 'NO — model caching disabled; serve over http://localhost or https://'}`);
  log(`  hardware threads: ${navigator.hardwareConcurrency || 'unknown'}`);
  if (!window.isSecureContext) log('running from file:// will break WebGPU and the model cache — use a local server', 'warn');
  if (typeof ort === 'undefined') log('onnxruntime-web did not load — check the CDN <script> tag / your network', 'warn');
  if (typeof THREE === 'undefined') log('three.js did not load — the preview will not render', 'warn');
});
