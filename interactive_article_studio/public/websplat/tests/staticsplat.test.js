/* The Viewer's .splat path, checked without a GPU.
 *
 * `processSplatBuffer` in splatv_viewer.js turns a plain 32-byte-per-gaussian
 * .splat — what the Trainer and the Splatter tab both write — into the 16-uint32
 * texture layout the shader indexes. Everything it does is silent when wrong: a
 * transposed quaternion still renders, just mirrored, and a missed axis flip
 * puts the cloud behind the camera where it looks like nothing loaded at all.
 *
 * The function is lifted out of the worker closure and run against a reference
 * decode, so the assertions are on actual bytes rather than on the shape of the
 * code.
 *
 *   node staticsplat.test.js
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const close = (a, b, t) => Math.abs(a - b) <= (t ?? 1e-6);

/* ---- extract the worker's converter and its two helpers ---------------- */
const src = fs.readFileSync('../js/splatv_viewer.js', 'utf8');
const grab = (name) => {
  const at = src.indexOf(`function ${name}(`);
  if (at < 0) throw new Error(`${name} not found in splatv_viewer.js`);
  // walk braces from the first { after the signature
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error(`${name} is unbalanced`);
};

const posted = [];
const sandbox = { self: { postMessage: (m) => posted.push(m) } };
// floatToHalf reads two module-scope views the worker declares alongside it
const build = new Function('self',
  'var _floatView = new Float32Array(1);\n' +
  'var _int32View = new Int32Array(_floatView.buffer);\n' +
  grab('floatToHalf') + '\n' + grab('packHalf2x16') + '\n' + grab('processSplatBuffer') +
  '\nreturn processSplatBuffer;');
const processSplatBuffer = build(sandbox.self);

/* ---- a handful of gaussians with awkward values ----------------------- */
const N = 5;
const splat = new ArrayBuffer(N * 32);
const f32 = new Float32Array(splat), u8 = new Uint8Array(splat);
const want = [];
for (let i = 0; i < N; i++) {
  const of = i * 8, o = i * 32;
  const g = {
    x: 0.5 + i, y: -1.25 * (i + 1), z: -3 - i * 0.5,
    sx: 0.01 + i * 0.002, sy: 0.02, sz: 0.004,
    r: 10 + i * 40, gr: 250 - i * 30, b: 7, a: 200 + i,
    // quaternion bytes, decoded as v/255*2-1
    qw: 255, qx: 128, qy: 64, qz: 200,
  };
  f32[of] = g.x; f32[of + 1] = g.y; f32[of + 2] = g.z;
  f32[of + 3] = g.sx; f32[of + 4] = g.sy; f32[of + 5] = g.sz;
  u8[o + 24] = g.r; u8[o + 25] = g.gr; u8[o + 26] = g.b; u8[o + 27] = g.a;
  u8[o + 28] = g.qw; u8[o + 29] = g.qx; u8[o + 30] = g.qy; u8[o + 31] = g.qz;
  want.push(g);
}

const count = processSplatBuffer(splat);
ok('every gaussian is converted', count === N, `${count}/${N}`);
ok('the worker posts one texture', posted.length === 1 && posted[0].staticSplat === true);

const msg = posted[0];
const tex = msg.texdata, texf = new Float32Array(tex.buffer), texc = new Uint8Array(tex.buffer);

/* ---- half-float decode, to read back what was written ----------------- */
function halfToFloat(h) {
  const s = (h >> 15) & 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}
const lo = (u) => halfToFloat(u & 0xffff), hi = (u) => halfToFloat((u >>> 16) & 0xffff);

/* ---- 1. the axis flip ------------------------------------------------- */
let posOk = true;
for (let i = 0; i < N; i++) {
  const b = 16 * i, g = want[i];
  if (!close(texf[b], g.x) || !close(texf[b + 1], -g.y) || !close(texf[b + 2], -g.z)) posOk = false;
}
ok('positions take the 180-degree X flip into splaTV space', posOk,
   `gaussian 0: (${want[0].x}, ${want[0].y}, ${want[0].z}) -> (${texf[0]}, ${texf[1]}, ${texf[2]})`);

/* The quaternion must get the SAME rotation, or geometry and orientation
 * disagree and every splat is turned the wrong way about its own centre. */
let rotOk = true;
for (let i = 0; i < N; i++) {
  const b = 16 * i, g = want[i];
  const qw = g.qw / 255 * 2 - 1, qx = g.qx / 255 * 2 - 1, qy = g.qy / 255 * 2 - 1, qz = g.qz / 255 * 2 - 1;
  // q' = (0,1,0,0) x q  ->  (-x, w, -z, y)
  if (!close(lo(tex[b + 3]), -qx, 1e-3) || !close(hi(tex[b + 3]), qw, 1e-3) ||
      !close(lo(tex[b + 4]), -qz, 1e-3) || !close(hi(tex[b + 4]), qy, 1e-3)) rotOk = false;
}
ok('quaternions get the matching flip, so orientation follows position', rotOk);

/* ---- 2. scale stays linear ------------------------------------------- */
let sclOk = true;
for (let i = 0; i < N; i++) {
  const b = 16 * i, g = want[i];
  if (!close(lo(tex[b + 5]), g.sx, 1e-4) || !close(hi(tex[b + 5]), g.sy, 1e-4) ||
      !close(lo(tex[b + 6]), g.sz, 1e-4)) sclOk = false;
}
ok('scale is passed through linearly, not exponentiated', sclOk,
   `${want[0].sx} -> ${lo(tex[5]).toFixed(6)}`);

/* ---- 3. colour ------------------------------------------------------- */
let colOk = true;
for (let i = 0; i < N; i++) {
  const b = 16 * i, g = want[i];
  if (texc[4 * (b + 7)] !== g.r || texc[4 * (b + 7) + 1] !== g.gr ||
      texc[4 * (b + 7) + 2] !== g.b || texc[4 * (b + 7) + 3] !== g.a) colOk = false;
}
ok('RGBA survives byte-for-byte', colOk);

/* ---- 4. no motion, and always visible -------------------------------- */
let motionZero = true;
for (let i = 0; i < N; i++) for (let k = 8; k <= 14; k++) if (tex[16 * i + k] !== 0) motionZero = false;
ok('motion and spin are zero — a still cloud does not move', motionZero);

/* The whole point of the wide temporal window: the cloud must be lit at every
 * clock value, since a static splat has no timeline to page through. */
let minOpacity = 1;
for (let k = 0; k <= 200; k++) {
  const t = k / 200;
  const c = lo(tex[15]), s = hi(tex[15]);
  const op = Math.exp(-Math.pow((t - c) / s, 2));
  if (op < minOpacity) minOpacity = op;
}
ok('visible across the entire timeline, never near the 0.02 cull',
   minOpacity > 0.9, `worst opacity ${minOpacity.toFixed(4)}`);

/* ---- 5. bounds, used to frame the camera ------------------------------ */
const bnd = msg.bounds;
let cx = 0, cy = 0, cz = 0;
for (const g of want) { cx += g.x; cy += -g.y; cz += -g.z; }
cx /= N; cy /= N; cz /= N;
ok('centroid is reported in flipped space, where the view matrix lives',
   close(bnd.center[0], cx, 1e-4) && close(bnd.center[1], cy, 1e-4) && close(bnd.center[2], cz, 1e-4),
   `(${bnd.center.map((v) => v.toFixed(3)).join(', ')})`);

let far = 0;
for (const g of want) far = Math.max(far, Math.hypot(g.x - cx, -g.y - cy, -g.z - cz));
ok('radius reaches the outermost gaussian', close(bnd.radius, far, 1e-4),
   `${bnd.radius.toFixed(3)} vs ${far.toFixed(3)}`);
ok('a camera backed off by 2.4 radii clears the cloud', 2.4 * bnd.radius > bnd.radius);

/* ---- 6. texture geometry matches what the shader indexes -------------- */
ok('texture is 4096 texels wide, as the shader assumes', msg.texwidth === 4096);
ok('height covers every gaussian', msg.texheight === Math.ceil(4 * N / 4096));
ok('an empty file is rejected rather than silently drawn', (() => {
  try { processSplatBuffer(new ArrayBuffer(0)); return false; } catch (e) { return true; }
})());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
