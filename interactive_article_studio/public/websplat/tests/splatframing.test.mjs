/* Fast GS: the black box.
 *
 * FreeSplatter emits one gaussian PER PIXEL PER VIEW, so every background pixel
 * becomes a splat — and background depth is the least reliable thing it
 * predicts. Those land far behind the subject and form a dark shell around it.
 *
 * Two compounding faults made that unusable: `writeSplat` kept every splat
 * above opacity 0.02 including the shell, and the preview framed the camera at
 * `MAX distance from the MEAN x 2.2`, which parked it OUTSIDE the shell looking
 * at its back face. The result was a black box you had to scroll inside.
 *
 *   node tests/splatframing.test.mjs   (or: node tests/run.mjs)
 */
import * as fs from 'node:fs';
import { writeSplat } from '../js/splatter/splatter.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* A subject plus a far shell, exactly the shape the network produces. */
const Gc = 23;
const cfg = { gaussianChannels: Gc };
function scene(nSubject = 2000, nShell = 600, shellR = 40) {
  const g = new Float32Array((nSubject + nShell) * Gc);
  const put = (i, x, y, z, op) => {
    g[i * Gc] = x; g[i * Gc + 1] = y; g[i * Gc + 2] = z;
    g[i * Gc + 15] = op;
    g[i * Gc + 16] = g[i * Gc + 17] = g[i * Gc + 18] = 0.02;   // scale
    g[i * Gc + 19] = 1;                                         // quat w
  };
  let i = 0;
  for (let k = 0; k < nSubject; k++, i++) {
    const t = Math.random() * Math.PI, p = Math.random() * 2 * Math.PI, r = Math.cbrt(Math.random());
    put(i, r * Math.sin(t) * Math.cos(p), r * Math.cos(t), r * Math.sin(t) * Math.sin(p), 0.9);
  }
  for (let k = 0; k < nShell; k++, i++) {
    const t = Math.acos(2 * Math.random() - 1), p = Math.random() * 2 * Math.PI;
    put(i, shellR * Math.sin(t) * Math.cos(p), shellR * Math.cos(t), shellR * Math.sin(t) * Math.sin(p), 0.35);
  }
  return g;
}
const g = scene();
const radii = (bytes) => {
  const n = bytes.byteLength / 32;
  const f = new Float32Array(bytes.buffer, bytes.byteOffset);
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.hypot(f[i * 8], f[i * 8 + 1], f[i * 8 + 2]));
  return out.sort((a, b) => a - b);
};

/* ---- 1. the shell is opaque enough to survive the opacity filter ------- */
{
  const all = writeSplat(g, cfg, { trimPercentile: 'off' });
  const r = radii(all);
  ok('with no trim the shell survives the opacity filter', r[r.length - 1] > 30,
     `farthest splat at ${r[r.length - 1].toFixed(1)} vs a subject radius of 1`);
  ok('and it is a large fraction of the cloud', all.byteLength / 32 > 2400, `${all.byteLength / 32} splats`);
}

/* ---- 2. the trim removes it and keeps the subject ---------------------- */
{
  const trimmed = writeSplat(g, cfg, { trimPercentile: 'auto' });
  const r = radii(trimmed);
  ok('trimming the far tail removes the shell', r[r.length - 1] < 5,
     `farthest splat now ${r[r.length - 1].toFixed(2)}`);
  ok('and keeps essentially all of the subject', trimmed.byteLength / 32 > 1800,
     `${trimmed.byteLength / 32} splats kept of 2000 subject`);
  ok('keeping everything is still available for scene reconstructions',
     writeSplat(g, cfg, { trimPercentile: 'off' }).byteLength > trimmed.byteLength);
  ok('the trim measures from the MEDIAN, not the mean',
     /const med = \(k\) =>/.test(readFileSync('../js/splatter/splatter.js', 'utf8')));
}

/* ---- 3. the camera frames the subject, not the shell ------------------- */
{
  /* The old framing ran on the UNTRIMMED cloud (there was no trim), so that is
   * what it must be measured against. The new one runs on what the viewer is
   * actually handed — the trimmed cloud — because load() is called with it. */
  const all = writeSplat(g, cfg, { trimPercentile: 'off' });
  const shown = writeSplat(g, cfg, { trimPercentile: 'auto' });
  const n = all.byteLength / 32, f = new Float32Array(all.buffer, all.byteOffset);
  const xs = [], ys = [], zs = [];
  for (let i = 0; i < n; i++) { xs.push(f[i * 8]); ys.push(f[i * 8 + 1]); zs.push(f[i * 8 + 2]); }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const med = (a) => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1]; };
  const dist = (c) => xs.map((_, i) => Math.hypot(xs[i] - c[0], ys[i] - c[1], zs[i] - c[2]));

  const oldD = Math.max(...dist([mean(xs), mean(ys), mean(zs)])) * 2.2;

  // the new path: trim first, then frame robustly on what remains
  const m = shown.byteLength / 32, fs2 = new Float32Array(shown.buffer, shown.byteOffset);
  const X = [], Y = [], Z = [];
  for (let i = 0; i < m; i++) { X.push(fs2[i * 8]); Y.push(fs2[i * 8 + 1]); Z.push(fs2[i * 8 + 2]); }
  const c2 = [med(X), med(Y), med(Z)];
  const s = X.map((_, i) => Math.hypot(X[i] - c2[0], Y[i] - c2[1], Z[i] - c2[2])).sort((a, b) => a - b);
  const newD = (s[Math.floor(s.length * 0.8)] || 1) * 2.4;

  ok('the old framing parked the camera outside the 40-unit shell', oldD > 40, `${oldD.toFixed(0)} units out`);
  ok('the new framing sits close to the subject', newD < 10, `${newD.toFixed(2)} units out`);
  ok('which is an order of magnitude closer', oldD / newD > 10, `${(oldD / newD).toFixed(0)}x closer`);

  const vw = readFileSync('../js/splatter/splat_viewer.js', 'utf8');
  ok('the viewer uses a median centre', /this\.center = \[med\(xs\), med\(ys\), med\(zs\)\];/.test(vw));
  ok('and an 80th-percentile radius, not the max', /sorted\[Math\.floor\(sorted\.length \* 0\.8\)\]/.test(vw) && !/spread = Math\.max\(spread/.test(vw));
}

/* ---- 4. the control is wired and does not need another run ------------- */
{
  const html = readFileSync('../splatter.html', 'utf8');
  ok('there is a Background trim control', /id="trimSel"/.test(html));
  ok('it defaults to Auto detection', /<option value="auto" selected>/.test(html));
  ok('"keep everything" remains an option for scene captures', /<option value="off">Keep everything<\/option>/.test(html));
  ok('the raw gaussians are retained so re-trimming is instant',
     /lastGaussians = gaussians;/.test(html) && /function rebuildSplat\(\)/.test(html));
  ok('changing it reloads the viewer without re-running the network',
     /\$\('trimSel'\)\.addEventListener\('change'/.test(html) && /viewer\.load\(splat\);\s*\/\/ reframes/.test(html));
}


/* ---- 5. an ADJACENT shell, which the gap test cannot see ---------------- */
{
  /* The reported failure: a tabletop capture where the background is a
   * backdrop a little behind the subject, not a distant sphere. There is no
   * radial gap, and the shell is most of the cloud, so neither the gap test
   * nor a 10% percentile could reach it — the result was a dark shell around
   * the model that you had to fly inside. The radial histogram still shows
   * the subject as one hump and the shell as another, with a valley between. */
  const Gc2 = 23, cfg2 = { gaussianChannels: Gc2 };
  const build = (nSub, nShell, lo, hi) => {
    const g = new Float32Array((nSub + nShell) * Gc2);
    let i = 0;
    const put = (r) => {
      const t = Math.random() * Math.PI, p = Math.random() * 2 * Math.PI;
      g[i * Gc2] = r * Math.sin(t) * Math.cos(p);
      g[i * Gc2 + 1] = r * Math.cos(t);
      g[i * Gc2 + 2] = r * Math.sin(t) * Math.sin(p);
      g[i * Gc2 + 15] = 0.9;
      g[i * Gc2 + 16] = g[i * Gc2 + 17] = g[i * Gc2 + 18] = 0.02;
      g[i * Gc2 + 19] = 1; i++;
    };
    for (let k = 0; k < nSub; k++) put(Math.min(Math.abs(gauss() * 0.35), 1));
    for (let k = 0; k < nShell; k++) put(lo + Math.random() * (hi - lo));
    return g;
  };
  let spare = null;
  function gauss() {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u, v, s2;
    do { u = Math.random() * 2 - 1; v = Math.random() * 2 - 1; s2 = u * u + v * v; } while (!s2 || s2 >= 1);
    const m = Math.sqrt(-2 * Math.log(s2) / s2); spare = v * m; return u * m;
  }
  const maxR = (bytes) => {
    const n = bytes.byteLength / 32, f = new Float32Array(bytes.buffer, bytes.byteOffset);
    let m = 0;
    for (let i = 0; i < n; i++) m = Math.max(m, Math.hypot(f[i * 8], f[i * 8 + 1], f[i * 8 + 2]));
    return m;
  };

  // the reported shape: shell is 64% of the cloud, starting at 1.4x the subject
  const adj = build(4000, 7000, 1.4, 3.2);
  const before = writeSplat(adj, cfg2, { trimPercentile: 'off' });
  const after = writeSplat(adj, cfg2, { trimPercentile: 'auto' });
  ok('an adjacent shell survives with no trim', maxR(before) > 3, `${maxR(before).toFixed(2)}`);
  ok('and Auto removes it', maxR(after) < 1.6, `farthest ${maxR(after).toFixed(2)} (subject radius 1)`);
  ok('while keeping the subject', after.byteLength / 32 > 3000,
     `${after.byteLength / 32} of 4000 subject splats`);

  // a solid object with no shell must be left alone
  const solid = build(6000, 0, 0, 0);
  ok('a solid object is not trimmed',
     Math.abs(writeSplat(solid, cfg2, { trimPercentile: 'auto' }).byteLength
            - writeSplat(solid, cfg2, { trimPercentile: 'off' }).byteLength) < 32 * 200);

  const html = fs.readFileSync('../splatter.html', 'utf8');
  ok('the control offers Auto and explicit fractions', /<option value="auto" selected>/.test(html) &&
     /<option value="0\.5">/.test(html) && /<option value="off">/.test(html));
  ok('auto and off are sentinels, not overloaded numbers',
     /trimPercentile !== 'off'/.test(fs.readFileSync('../js/splatter/splatter.js', 'utf8')));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
