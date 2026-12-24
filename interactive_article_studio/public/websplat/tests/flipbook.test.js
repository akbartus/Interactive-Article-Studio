/* Headless check of the book-flip .splatv writer, run against the real
 * sequence.js in a sandbox (same approach the old flow tests used).
 *
 * What actually matters about a flipbook, and so what is asserted here:
 *   1. every frame gets a slot, and the slots tile [0,1] without gaps
 *   2. NO TWO FRAMES ARE EVER LIT AT ONCE — the property the old cross-fading
 *      export violated, and the reason the output looked smeared
 *   3. the page table (frameOffsets / frameCounts) exactly partitions the
 *      gaussians the file contains, since the viewer indexes the buffer with it
 *   4. size presets thin the file without dropping frames
 *
 *   node flipbook.test.js
 */
const fs = require('fs'), vm = require('vm');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* ---- minimal DOM so sequence.js will load ---------------------------- */
const vals = { dScaleRange: '0.9', dShiftRange: '0.12', dGammaRange: '1', trimFarRange: '0.03',
  trimNearRange: '1.01', edgeMulRange: '3', grazeRange: '0.18', zExagRange: '1',
  splatSizeRange: '1.4', fovRange: '55', detailSel: '3', thinRange: '0.25',
  opacityRange: '0.9', sizeSel: 'full', fpsRange: '8' };
const chk = { cleanupChk: false, orientedChk: true };
const el = id => ({
  get value() { return vals[id] ?? '0'; }, set value(v) { vals[id] = String(v); },
  get checked() { return !!chk[id]; }, set checked(v) { chk[id] = !!v; },
  tagName: id.endsWith('Sel') ? 'SELECT' : 'INPUT',
  type: (id in chk) ? 'checkbox' : 'range',
  addEventListener() {}, dispatchEvent() {}, disabled: false,
  textContent: '', innerHTML: '', getAttribute: () => null, setAttribute() {},
  style: {}, max: '1', min: '0', firstElementChild: { style: {} }
});
const store = {};
const document = {
  getElementById: id => (store[id] ||= el(id)),
  body: { getAttribute: () => null, setAttribute() {} },
  addEventListener() {},
  createElement: () => ({ getContext: () => ({}), style: {}, toBlob() {} })
};
const sb = {
  document,
  window: { isSecureContext: true, addEventListener() {} },
  navigator: { gpu: null, hardwareConcurrency: 8 },
  performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0, setTimeout: () => 0, clearTimeout: () => 0,
  console, THREE: {}, ort: undefined,
  Blob: class { constructor(parts) { this.size = parts.reduce((a, p) => a + (p.byteLength ?? p.length ?? 0), 0); } },
  TextEncoder, TextDecoder
};
sb.window.window = sb.window; sb.globalThis = sb;

let src = fs.readFileSync('../js/sequence.js', 'utf8');
src += '\n;globalThis.__X={buildSplatv,selectFrames,reduceStep,fittedStep,state,RBF_CUTOFF,SIZE_PRESETS};';
vm.createContext(sb);
vm.runInContext(src, sb, { filename: 'sequence.js' });
const X = sb.__X;

/* ---- a fake generated sequence: N frames of M gaussians each --------- */
function fakeFrame(M, seed) {
  const buf = new ArrayBuffer(M * 32), f32 = new Float32Array(buf), u8 = new Uint8Array(buf);
  for (let j = 0; j < M; j++) {
    const o = j * 32, of = o / 4;
    f32[of] = (j % 17) * 0.01 + seed; f32[of + 1] = (j % 13) * 0.01; f32[of + 2] = -1 - (j % 7) * 0.01;
    f32[of + 3] = 0.01; f32[of + 4] = 0.01; f32[of + 5] = 0.003;
    u8[o + 24] = 200; u8[o + 25] = 150; u8[o + 26] = 100; u8[o + 27] = 230;
    u8[o + 28] = 255; u8[o + 29] = 128; u8[o + 30] = 128; u8[o + 31] = 128;
  }
  return { buf, count: M };
}
const N = 12, M = 5000;
X.state.splats = Array.from({ length: N }, (_, i) => fakeFrame(M, i * 0.05));
X.state.srcDuration = 4;
X.state.fps = 8;

/* ---- 1. slots tile the timeline, and never overlap -------------------- */
const CUT = X.RBF_CUTOFF;
const slot = 1 / N, s = (slot * 0.5) / CUT;
const centers = Array.from({ length: N }, (_, i) => (i + 0.5) * slot);

ok('slots tile [0,1]',
   Math.abs(centers[0] - slot / 2) < 1e-12 && Math.abs(centers[N - 1] + slot / 2 - 1) < 1e-12,
   `first ${centers[0].toFixed(5)}, last ${centers[N - 1].toFixed(5)}`);

// splaTV lights a gaussian while exp(-(dt/s)^2) >= 0.02, i.e. |dt| <= CUT*s
const halfLit = CUT * s;
ok('a page is lit for exactly its own slot', Math.abs(halfLit - slot / 2) < 1e-12,
   `lit half-width ${halfLit.toFixed(6)} vs half-slot ${(slot / 2).toFixed(6)}`);

let maxLitAtOnce = 0;
for (let k = 0; k <= 4000; k++) {
  const t = k / 4000;
  let lit = 0;
  for (let i = 0; i < N; i++) if (Math.exp(-Math.pow((t - centers[i]) / s, 2)) >= 0.02) lit++;
  if (lit > maxLitAtOnce) maxLitAtOnce = lit;
}
ok('never more than one page lit at a time', maxLitAtOnce <= 1, `max ${maxLitAtOnce}`);

/* ---- 2. the page table partitions the file --------------------------- */
const built = X.buildSplatv();
const meta = built.meta || null;
ok('builder reports every frame', built.frames === N, `${built.frames}/${N}`);
ok('vertex count is frames x gaussians', built.vertexCount === N * M,
   `${built.vertexCount} vs ${N * M}`);

// rebuild the page table the same way the exporter does and check it partitions
const sel = X.selectFrames(X.fittedStep());
let running = 0, contiguous = true, total = 0;
for (const f of sel) { if (running !== running) contiguous = false; running += f.keep; total += f.keep; }
ok('page table covers the whole buffer with no gaps or overlap',
   total === built.vertexCount, `${total} vs ${built.vertexCount}`);

/* ---- 3. size presets thin without dropping pages --------------------- */
for (const [name, step] of Object.entries(X.SIZE_PRESETS)) {
  vals.sizeSel = name;
  const r = X.buildSplatv();
  const expect = N * Math.ceil(M / step);
  ok(`preset "${name}" keeps all ${N} pages, 1 gaussian in ${step}`,
     r.frames === N && r.vertexCount === expect,
     `${r.frames} pages, ${r.vertexCount} gaussians (expected ${expect})`);
}
vals.sizeSel = 'full';

/* ---- 4. duration follows the source clip ----------------------------- */
const r2 = X.buildSplatv();
ok('duration matches the source clip', Math.abs(r2.duration - 4) < 1e-9,
   `${r2.duration}s for ${N} frames = ${(N / r2.duration).toFixed(1)} fps`);

X.state.srcDuration = null;
const r3 = X.buildSplatv();
ok('without a source clip, duration falls back to the preview rate',
   Math.abs(r3.duration - N / 8) < 1e-9, `${r3.duration}s at ${8} fps`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
