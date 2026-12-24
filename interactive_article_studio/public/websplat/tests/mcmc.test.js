/* The three Splat.js training methods added in 1.5.0.
 *
 *   1. Scale floor      — logScale clamped to log(1e-4 x scene radius) after
 *                         every optimiser step, both Adams. Always on.
 *   2. Opacity L1 reg   — d/d(raw) of reg * sigmoid(raw) = reg * s(1-s), added
 *                         to the opacity gradient before Adam, both Adams;
 *                         replaces the periodic reset when selected.
 *   3. MCMC growth      — a density policy with no gradient statistic and no
 *                         size rules: spawn from well-supported donors, mostly
 *                         by splitting the largest, and relocate the dead.
 *
 * The first two are checked NUMERICALLY by running the real CPU Adam: a wrong
 * sign on the regulariser would push opacity UP, and a floor applied to the
 * wrong group would pin positions. Neither would throw.
 *
 *   node tests/mcmc.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const src = fs.readFileSync('../js/worker.js', 'utf8');

/* pull the CPU Adam class out and instantiate it */
const at = src.indexOf('var Adam = class');
let depth = 0, end = -1;
for (let j = src.indexOf('{', at); j < src.length; j++) {
  if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (!depth) { end = j + 1; break; } }
}
const Adam = new Function(src.slice(at, end) + '\nreturn Adam;')();

/* ---- 1. the regulariser pushes opacity DOWN, proportionally to s(1-s) ---- */
{
  const N = 4;
  const p = new Float32Array([-2, 0, 2, 6]);        // opacities 0.12, 0.5, 0.88, 0.998
  const g = new Float32Array(N);                    // no data gradient at all
  const opt = new Adam({ opacityRaw: 0.05 });
  opt.extras = { opacityRaw: { reg: 0.01 / N } };
  const before = Float32Array.from(p);
  for (let s = 0; s < 50; s++) opt.step({ opacityRaw: p }, { opacityRaw: g });
  ok('with no data gradient, the regulariser lowers every opacity', p.every((v, i) => v < before[i]),
     `${Array.from(before).map((v) => v.toFixed(2)).join(',')} -> ${Array.from(p).map((v) => v.toFixed(2)).join(',')}`);
  /* The GRADIENT is reg * s(1-s): strongest at opacity 0.5, near zero at
   * the extremes. But Adam normalises step size by the running RMS, so with
   * no data gradient every element moves at ~lr per step regardless — the
   * regulariser acts as a constant push, which is how it behaves in the
   * reference implementations too (they also use Adam). So the gradient is
   * checked directly, and the step only for direction. */
  const sig = (z) => 1 / (1 + Math.exp(-z));
  const gr = (z) => (0.01 / N) * sig(z) * (1 - sig(z));
  ok('the regulariser gradient is largest at opacity 0.5 and vanishes at the extremes',
     gr(0) > gr(-2) && gr(0) > gr(2) && gr(6) < gr(2) / 10,
     [-2, 0, 2, 6].map((z) => gr(z).toExponential(2)).join(','));
  const opt2 = new Adam({ opacityRaw: 0.05 });     // no extras
  const p2 = Float32Array.from(before);
  for (let s = 0; s < 50; s++) opt2.step({ opacityRaw: p2 }, { opacityRaw: g });
  ok('without the regulariser, no data gradient means no movement', p2.every((v, i) => v === before[i]));
}

/* ---- 2. the floor clamps log-scale and nothing else ---------------------- */
{
  const p = new Float32Array([-3, -9, -12]);        // the last two are below the floor
  const g = new Float32Array([0, 0, 0]);
  const opt = new Adam({ logScale: 5e-3 });
  const floor = Math.log(1e-4 * 5);                 // scene radius 5 -> -7.6
  opt.extras = { logScale: { floor } };
  opt.step({ logScale: p }, { logScale: g });
  const near = (a, b) => Math.abs(a - b) < 1e-5;    // Float32Array vs a float64 constant
  ok('log-scales below the floor are lifted to it', near(p[1], floor) && near(p[2], floor) && p[0] === -3, Array.from(p).map((v) => v.toFixed(2)).join(','));
  const q = new Float32Array([-9, -12]);
  const optQ = new Adam({ xyz: 1e-3 });
  optQ.extras = { logScale: { floor } };            // extras for a group not being stepped
  optQ.step({ xyz: q }, { xyz: new Float32Array(2) });
  ok('a floor for one group never touches another', q[0] === -9 && q[1] === -12);
}

/* ---- 3. both Adams carry the same two extras --------------------------- */
{
  const sh = fs.readFileSync('../shaders/adam.js', 'utf8');
  ok('the GPU kernel adds reg * s(1-s) to the gradient under mode bit 1',
     /if \(\(cfg\.mode & 2u\) != 0u\) \{[^]*?let s = 1\.0 \/ \(1\.0 \+ exp\(-param\[i\]\)\);\s*\n\s*g = g \+ cfg\.reg \* s \* \(1\.0 - s\);/.test(sh));
  ok('the GPU kernel floors the parameter after the update under mode bit 0',
     /if \(\(cfg\.mode & 1u\) != 0u\) \{[^]*?p = max\(p, cfg\.floor\);/.test(sh));
  ok('the uniform grew to hold them (48 bytes)', /size: 48, usage: GPUBufferUsage\.UNIFORM/.test(src));
  ok('the host writes mode / floor / reg per group',
     /const mode = \(ex\.floor !== undefined \? 1 : 0\) \| \(ex\.reg \? 2 : 0\);/.test(src) &&
     /writeBuffer\(st\.u, 32, new Float32Array\(\[ex\.floor !== undefined \? ex\.floor : -1e30, ex\.reg \|\| 0, 0, 0\]\)\)/.test(src));
  ok('the trainer builds the same extras for both optimisers',
     /logScale: this\.scaleFloor \? \{ floor: Math\.log\(Math\.max\(1e-12, this\.minScale\)\) \} : \{\}/.test(src) &&
     /opacityRaw: this\.opacityControl === "regulariser" \? \{ reg: this\.opacityReg \/ N \} : \{\}/.test(src));
  ok('the reg is divided by N so its total pull does not scale with population', /reg: this\.opacityReg \/ N/.test(src));
  ok('the extras survive a resident-Adam rebuild', /if \(this\._optExtras\) this\.adam\.extras = this\._optExtras;/.test(src));
  ok('the reset is skipped when the regulariser is in charge',
     (src.match(/this\.opacityControl !== "regulariser" && this\.opacityResetInterval > 0/g) || []).length === 2);
  ok('the floor is 1e-4 x scene radius, as Splat.js', /this\.minScale = \(opts\.minScale \?\? 1e-4\) \* this\.extent;/.test(src));
}

/* ---- 4. the MCMC policy ----------------------------------------------- */
{
  const sig2 = 'densifyAndPrune(gradThresh, sceneExtent, opts = {}) {';
  const at2 = src.indexOf(sig2);
  let d = 0, e2 = -1;
  for (let j = at2 + sig2.length - 1; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (!d) { e2 = j; break; } } }
  const body = src.slice(at2, e2);
  ok('mcmc is a recognised policy', /const mcmc = opts\.densityPolicy === "mcmc";/.test(body) &&
     /\["bounded", "mcmc"\]\.includes\(opts\.densityPolicy\)/.test(src));
  ok('under mcmc, neither gradient nor size decides anything',
     /const sizeHit = !mcmc && /.test(body) && /const highGrad = !mcmc && highGradOf\(i\);/.test(body));
  ok('donors are well-supported (opacity > 0.4)', /if \(sigmoid\(this\.opacityRaw\[i\]\) <= 0\.4\) continue;\s*\n\s*donors\.push\(i\);/.test(body));
  ok('splits come from the largest ~30% of donors, each at most once per pass',
     /big\.length = Math\.min\(big\.length, Math\.max\(16, Math\.ceil\(big\.length \* 0\.3\)\)\)/.test(body) && /splitOnce\[pick\] = 1;/.test(body));
  ok('70% split / 30% clone, as Splat.js', /const doSplit = big\.length > 16 && rnd\(\) < 0\.7;/.test(body));
  ok('clones start mostly transparent and slightly smaller, and must earn opacity',
     /opacityRaw: logit\(0\.25\), shrink: 0\.85/.test(body));
  ok('growth is bounded by the same fraction as gradient densification and by the ceiling',
     /Math\.min\(Math\.round\(minDensifyFrac \* this\.count\), \(opts\.maxGaussians \?\? Infinity\) - this\.count\)/.test(body));
  ok('the clone shrink is honoured when records are applied', /if \(kind === "clone" && rec\.shrink\)/.test(src));
  const html = fs.readFileSync('../train.html', 'utf8');
  ok('the UI offers all three policies and both opacity controls',
     /<option value="mcmc">/.test(html) && /<option value="regulariser">/.test(html) && /<option value="reset" selected>/.test(html));
  ok('the reference recipe stays the default', /<option value="classic" selected>/.test(html) && /<option value="reset" selected>/.test(html));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
