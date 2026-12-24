/* The opacity-aware binning radius, ported from Splat.js in 1.2.4.
 *
 * The rasteriser skips any pixel whose alpha = opa * exp(power) is below 1/255,
 * so binning a gaussian into tiles where it cannot clear that is pure waste: a
 * sort slot and a conic evaluation in forward AND backward, thrown away at the
 * alpha test. The reference bins at a fixed 3 sigma regardless of opacity,
 * which is right for an opaque splat and generous for a faint one.
 *
 * What is asserted: the new radius is EXACT at the 1/255 threshold (so the
 * image is bit-identical — nothing visible is ever excluded), identical to the
 * old 3 sigma for opaque splats (so nothing that worked changes), and the CPU
 * rasterisers use the same formula as the kernel (so the GPU/CPU parity check
 * still passes on which tiles a faint splat touches).
 *
 *   node tests/radius.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const close = (a, b, t = 1e-9) => Math.abs(a - b) <= t;

// the formula, as written in shaders/raster.js and both CPU rasterisers
const eMaxOf = (opa) => Math.min(4.5, Math.log(Math.max(255 * opa, 1.0001)));
const radiusOf = (opa, lambda) => Math.sqrt(2 * eMaxOf(opa)) * Math.sqrt(lambda);
const oldRadius = (lambda) => 3 * Math.sqrt(lambda);

/* ---- 1. exact at the alpha threshold --------------------------------- */
{
  // At distance d along the major axis, power = -0.5 * d^2 / lambda... in
  // conic form the Mahalanobis d^2 = r^2 / lambda, so alpha at the radius is
  // opa * exp(-0.5 * 2 * eMax) = opa * exp(-eMax).
  let allExact = true;
  const detail = [];
  for (const opa of [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3]) {
    const alphaAtEdge = opa * Math.exp(-eMaxOf(opa));
    detail.push(`${opa}:${(alphaAtEdge * 255).toFixed(3)}/255`);
    if (!close(alphaAtEdge, 1 / 255, 1e-9)) allExact = false;
  }
  ok('below the 3-sigma cap, alpha at the radius edge is exactly 1/255', allExact, detail.join(' '));
}

/* ---- 2. unchanged where it was already right -------------------------- */
{
  // exp(-4.5) * opa >= 1/255 once opa >= e^4.5 / 255 = 0.353: above that the
  // old 3-sigma cut was already tighter than the alpha test, and it is kept.
  const cross = Math.exp(4.5) / 255;
  let same = true;
  for (const opa of [cross, 0.4, 0.5, 0.8, 1.0])
    for (const lam of [0.5, 4, 40])
      if (!close(radiusOf(opa, lam), oldRadius(lam), 1e-9)) same = false;
  ok(`opaque splats (opa >= ${cross.toFixed(3)}) bin at exactly the old 3 sigma`, same);
  ok('the cap is the reference\'s own 3 sigma', close(Math.sqrt(2 * 4.5), 3));
}

/* ---- 3. the saving, and its direction --------------------------------- */
{
  const area = (opa) => Math.pow(radiusOf(opa, 1) / oldRadius(1), 2);
  ok('at opacity 0.1 the footprint is ~72% of the old area', close(area(0.1), 0.721, 0.005), `${(area(0.1) * 100).toFixed(1)}%`);
  ok('at opacity 0.02 it is ~36%', close(area(0.02), 0.363, 0.005), `${(area(0.02) * 100).toFixed(1)}%`);
  let mono = true, prev = 0;
  for (let o = 0.004; o <= 1; o += 0.004) { const r = radiusOf(o, 1); if (r < prev - 1e-12) mono = false; prev = r; }
  ok('radius never decreases as opacity increases', mono);
  ok('a fully transparent splat still gets a positive radius (no division blow-up)',
     radiusOf(0, 1) >= 0 && Number.isFinite(radiusOf(0, 1)), `${radiusOf(0, 1).toFixed(4)}`);
}

/* ---- 4. all three implementations carry the same formula -------------- */
{
  const gpu = fs.readFileSync('../shaders/raster.js', 'utf8');
  const wk = fs.readFileSync('../js/worker.js', 'utf8');
  const mn = fs.readFileSync('../js/main.js', 'utf8');
  ok('the GPU preprocess uses the opacity-aware radius',
     /let eMax = select\(min\(4\.5, log\(max\(255\.0 \* opaForRadius, 1\.0001\)\)\), 4\.5, cam\.shcfg\.w > 0\.5\);\s*\n\s*let radius = ceil\(sqrt\(2\.0 \* eMax\) \* sqrt\(lambda\)\);/.test(gpu));
  ok('the old fixed 3-sigma radius is gone from the kernel', !/ceil\(3\.0\*sqrt\(lambda\)\)/.test(gpu));
  // 1.6.0: the opacity-aware radius is one recipe's choice; the original keeps 3 sigma
  const cpuPat = /const eMax = G\.fixedRadius \? 4\.5 : Math\.min\(4\.5, Math\.log\(Math\.max\(255 \* sigmoid\(G\.opacityRaw\[i\]\), 1\.0001\)\)\);\s*\n\s*const radius = Math\.ceil\(Math\.sqrt\(2 \* eMax\) \* Math\.sqrt\(lambda\)\);/;
  ok('the worker\'s CPU rasteriser matches', cpuPat.test(wk));
  ok('the preview\'s CPU rasteriser matches', cpuPat.test(mn));
  ok('no CPU path still uses the old 3-sigma radius',
     !/Math\.ceil\(3 \* Math\.sqrt\(lambda\)\)/.test(wk) && !/Math\.ceil\(3 \* Math\.sqrt\(lambda\)\)/.test(mn));
}

/* ---- 5. the thing that made this safe to do --------------------------- */
{
  // radius also feeds maxRadius, which drives SPLIT decisions. Until 1.2.1 it
  // drove DELETE decisions too, which is why this was held back; a smaller
  // radius on a faint splat now only makes it less likely to be split.
  const wk = fs.readFileSync('../js/worker.js', 'utf8');
  const at = wk.indexOf('if (worldViol || screenViol) {');
  const branch = wk.slice(at, wk.indexOf('const highGrad = highGradOf(i);', at));
  ok('radius can no longer cause a deletion (size branch only splits)', !/prunes\+\+/.test(branch));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
