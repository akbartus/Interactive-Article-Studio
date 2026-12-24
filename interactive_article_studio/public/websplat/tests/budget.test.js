/* The splat-budget control.
 *
 * Until 1.1 the budget slider ran 6,000 to 40,000 linearly and 40k was the
 * effective ceiling on the whole trainer — not because the pipeline needed it
 * (the GPU tile sort sizes itself from a measured entry count and the buffers
 * grow in 8192-splat chunks) but because that was where the input stopped.
 * On top of that, `maxGaussians` was pinned at 400,000 in the worker and never
 * wired to the UI, so raising the target past it would have done nothing.
 *
 * The replacement maps slider POSITION to count exponentially. That is the bit
 * worth testing: an off-by-one in the mapping does not throw, it just trains a
 * different number of splats than the label claims, and every run after it is
 * quietly mis-reported.
 *
 *   node budget.test.js
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* Pull the real functions out of main.js rather than restating them here —
 * a copy would keep passing after the original drifted. */
const src = fs.readFileSync('../js/main.js', 'utf8');
const grab = (sig) => {
  const at = src.indexOf(sig);
  if (at < 0) throw new Error(`${sig} not found in main.js`);
  let depth = 0, i = src.indexOf('{', at);
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error(`${sig} is unbalanced`);
};
const consts = src.slice(src.indexOf('const BUDGET_MIN'), src.indexOf('function budgetFromSlider'));
const maxG = src.slice(src.indexOf('const maxGaussiansFor'), src.indexOf('\n', src.indexOf('const maxGaussiansFor')) + 1);
const fmt = src.slice(src.indexOf('const fmtBudget'), src.indexOf('\n', src.indexOf('const fmtBudget')) + 1);
const api = new Function(
  'const window = {}; const deviceCeiling = () => Infinity; const ceilMult = () => 4;\n' +   // 1.2.5: the memory ceiling is tested in device.test.js
  consts + grab('function budgetFromSlider(') + grab('function sliderFromBudget(') + maxG + fmt +
  'return { budgetFromSlider, sliderFromBudget, maxGaussiansFor, fmtBudget, BUDGET_MIN, BUDGET_MAX };')();

const { budgetFromSlider: fromPos, sliderFromBudget: toPos, maxGaussiansFor, fmtBudget, BUDGET_MIN, BUDGET_MAX } = api;

/* ---- 1. the range actually reaches past the old ceiling -------------- */
{
  ok('the low end is a usable draft size', fromPos(0) === BUDGET_MIN, `${fromPos(0).toLocaleString()}`);
  ok('the high end reaches reference-paper scale', fromPos(1000) === BUDGET_MAX,
     `${fromPos(1000).toLocaleString()} splats`);
  ok('the old 40,000 ceiling is now reachable well below halfway',
     toPos(40000) < 500, `40k sits at slider ${toPos(40000)} of 1000`);
  ok('1M splats is reachable', fromPos(1000) >= 1e6);
}

/* ---- 2. monotonic, so dragging right never reduces the count --------- */
{
  let monotone = true, prev = -1;
  for (let p = 0; p <= 1000; p++) {
    const v = fromPos(p);
    if (v < prev) monotone = false;
    prev = v;
  }
  ok('count never decreases as the slider moves right', monotone);
}

/* ---- 3. round-trip, because the presets rely on it ------------------- */
{
  // A preset stores a COUNT and sets a slider POSITION. If the round trip is
  // lossy the preset highlight never matches and the button looks broken.
  const presets = [30000, 200000, 1000000];
  let allExact = true;
  const detail = [];
  for (const c of presets) {
    const back = fromPos(toPos(c));
    detail.push(`${c.toLocaleString()}->${back.toLocaleString()}`);
    if (back !== c) allExact = false;
  }
  ok('every preset count round-trips exactly through the slider', allExact, detail.join(' '));
}

/* ---- 4. equal travel multiplies, which is the point of a log slider -- */
{
  // The old linear slider gave useful resolution at one end only. Here each
  // 100 positions should multiply by roughly the same factor throughout.
  const ratios = [];
  for (let p = 0; p + 100 <= 1000; p += 100) ratios.push(fromPos(p + 100) / fromPos(p));
  const lo = Math.min(...ratios), hi = Math.max(...ratios);
  ok('equal slider travel multiplies the count by a near-constant factor',
     hi / lo < 1.15, `factor ranges ${lo.toFixed(3)}–${hi.toFixed(3)} per 100 positions`);
}

/* ---- 5. readable steps ---------------------------------------------- */
{
  // Snapping to two significant figures keeps the label from reading "23,847".
  let allRound = true;
  const bad = [];
  for (let p = 0; p <= 1000; p += 7) {
    const v = fromPos(p);
    const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1);
    if (v % mag !== 0) { allRound = false; bad.push(v); }
  }
  ok('every reachable count snaps to two significant figures', allRound, bad.slice(0, 3).join(', '));
  ok('labels read as k below a million', fmtBudget(200000) === '200k', fmtBudget(200000));
  ok('labels read as M at and above a million', fmtBudget(1000000) === '1M', fmtBudget(1000000));
  ok('fractional millions keep two decimals', fmtBudget(1100000) === '1.10M', fmtBudget(1100000));
}

/* ---- 6. the hard ceiling now follows the budget ---------------------- */
{
  // This was the actual bug: maxGaussians defaulted to 400,000 in worker.js and
  // main.js never sent it, so the population could not exceed 400k however the
  // target was set. It now tracks the target with the same 4x headroom Splat.js
  // allows, so densification has room to overshoot and prune back.
  ok('the ceiling leaves headroom above the target', maxGaussiansFor(200000) === 800000,
     `${maxGaussiansFor(200000).toLocaleString()} for a 200k target`);
  ok('the ceiling clears the old fixed 400,000 at the top end',
     maxGaussiansFor(fromPos(1000)) > 400000, `${maxGaussiansFor(fromPos(1000)).toLocaleString()}`);
  ok('a tiny target still gets a workable floor', maxGaussiansFor(5000) === 50000,
     `${maxGaussiansFor(5000).toLocaleString()}`);
  ok('the ceiling is never below the target', [5000, 30000, 200000, 2000000]
     .every((t) => maxGaussiansFor(t) >= t));
}

/* ---- 7. main.js actually sends it ------------------------------------ */
{
  // The mapping being right is worthless if the config never carries it.
  const sends = (src.match(/maxGaussians:\s*maxGaussiansFor\(/g) || []).length;
  ok('maxGaussians is sent in both the initial config and the live patch',
     sends >= 2, `${sends} call site(s)`);
  ok('no read site still treats the slider position as a count',
     !/densifyTargetCount:\s*\+\$\("pBudget"\)/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
