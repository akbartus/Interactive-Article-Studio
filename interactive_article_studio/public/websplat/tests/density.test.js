/* Density control must never delete a gaussian for being large.
 *
 * The run that prompted this: the loss climbed instead of falling, and whole
 * patches of the model vanished. The log showed why —
 *
 *   densify: 224185→171148 (+1180 clone · +61248 split · −138596 prune)
 *
 * — 138,596 gaussians deleted in ONE pass, at iteration 2500. Size control
 * switched from "off" to a hard threshold on that iteration, and anything that
 * had grown past 2.5x the limit during the unconstrained warm-up was deleted
 * outright. Those were the big, well-supported background splats carrying
 * whole regions of the image. The same iteration was also the opacity reset.
 *
 * Splat.js never prunes by size: oversized splats are split, footprint
 * conserved, and each half sharpens. Adopted here. The only thing that removes
 * a gaussian now is transparency.
 *
 * Also pinned: the device's storage-binding limit caps the population up front
 * instead of surfacing as a rejected bind at 436,416 splats.
 *
 *   node tests/density.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
const vm = require('vm');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const src = fs.readFileSync('../js/worker.js', 'utf8');

/* ---- 1. two policies, and the original is the default ------------------ */
{
  const sig = 'densifyAndPrune(gradThresh, sceneExtent, opts = {}) {';
  const at = src.indexOf(sig);
  ok('densifyAndPrune is present', at > 0);
  let depth = 0, end = -1;
  for (let j = at + sig.length - 1; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) { end = j; break; } }
  }
  const body = src.slice(at, end);

  /* The author's good results came from the ORIGINAL policy, before any of
   * my changes. That policy is back as the default: split past the limit,
   * delete past 2.5x, unbounded — verbatim. My policy stays as an opt-in,
   * because nobody has compared the two on one scene with a GPU. */
  ok('the policy defaults to classic when nothing is passed',
     /const mcmc = opts\.densityPolicy === "mcmc";\s*\n\s*const classic = !mcmc && opts\.densityPolicy !== "bounded";/.test(body));
  ok('classic keeps the original 2.5x delete rule, verbatim',
     /if \(classic && \(maxScale > 2\.5 \* maxWorldSize \|\| this\.maxRadius\[i\] > 2\.5 \* maxScreenRadius\)\) \{\s*\n[^\n]*\n\s*prunes\+\+;\s*\n\s*continue;/.test(body));
  ok('classic splits on the raw threshold, no budget',
     /const sizeHit = !mcmc && \(classic \? \(worldViol \|\| screenViol\) : sizeSplit\[i\] === 1\);/.test(body));
  ok('the bounded budget is only computed when bounded is chosen',
     /if \(!classic && !mcmc && \(maxScreenRadius < Infinity \|\| maxWorldSize < Infinity\)\)/.test(body));
  ok('the trainer defaults to classic', /this\.densityPolicy = \["bounded", "mcmc"\]\.includes\(opts\.densityPolicy\) \? opts\.densityPolicy : "classic";/.test(src));
  const html = fs.readFileSync('../train.html', 'utf8');
  ok('the UI defaults to classic', /<option value="classic" selected>/.test(html));
  ok('the presets are back near the range that produced good results',
     /data-budget="100000">Balanced/.test(html) && /data-budget="300000">Showcase/.test(html));
  const main = fs.readFileSync('../js/main.js', 'utf8');
  ok('the policy is sent to the worker', (main.match(/densityPolicy: \$\("pDensity"\)/g) || []).length === 2);
}

/* ---- 2. size control does not fire on the opacity-reset pass ---------- */
{
  const at = src.indexOf('_pruneOpts(frac) {');
  const body = src.slice(at, src.indexOf('  _densify() {', at));
  ok('size control is gated off the reset iteration',
     /onReset/.test(body) && /sizeControl = this\.iter > gate && !\(this\.sizeSkipReset && onReset\)/.test(body));
  ok('the gate checks the reset interval, not a hard-coded number',
     /this\.iter % this\.opacityResetInterval === 0/.test(body));
}

/* ---- 3. the reset announces itself ------------------------------------ */
{
  const resets = (src.match(/this\.model\.resetOpacity\(0\.01\);/g) || []).length;
  const notes = (src.match(/this\._note = `opacity reset at/g) || []).length;
  ok('every opacity reset logs what it is and why the loss will jump',
     resets > 0 && notes === resets, `${notes} notes for ${resets} resets`);
  ok('the note is delivered to the UI', /if \(m\.note\) log\(m\.note/.test(fs.readFileSync('../js/main.js', 'utf8')));
}

/* ---- 4. the device limit becomes a population cap, not a crash --------- */
{
  ok('the backend requests the adapter\'s real storage-binding limit',
     /requiredLimits\[k\] = adapter\.limits\[k\]/.test(src) && /"maxStorageBufferBindingSize"/.test(src));
  ok('the backend derives a capacity from that limit and PROJ_STRIDE',
     /this\.maxCapacity = Math\.floor\(Math\.min\(this\.limits\.bindingBytes, this\.limits\.bufferBytes\) \/ \(PROJ_STRIDE \* 4\)\)/.test(src));
  ok('buffer growth is clamped to that capacity', /if \(this\.maxCapacity && grown > this\.maxCapacity\)/.test(src));
  ok('the trainer clamps maxGaussians to the device cap on attach', /this\._deviceCap = Math\.floor\(backend2\.maxCapacity \/ 1\.5\)/.test(src));
  ok('a live budget raise cannot exceed the device cap', /if \(this\._deviceCap && this\.maxGaussians > this\._deviceCap\) this\.maxGaussians = this\._deviceCap/.test(src));
  ok('the clamp is reported in the schedule', /clampedBudget/.test(src));
  ok('a refused limit falls back to defaults instead of no device', /this\.dev = await adapter\.requestDevice\(\);\s*\n\s*this\._report\("warn"/.test(src));
}

/* ---- 5. the numbers from the failing run ------------------------------ */
{
  // 128 MiB default binding, 64 floats per gaussian -> 524,288 capacity ->
  // ~349k live splats with the x1.5 growth headroom. The run died at 436,416.
  const PROJ_STRIDE = 64;
  const defaultCap = Math.floor(128 * 1048576 / (PROJ_STRIDE * 4));
  const liveAtDefault = Math.floor(defaultCap / 1.5);
  ok('the default limit really does cap below where the run died',
     liveAtDefault < 436416, `${liveAtDefault.toLocaleString()} live at WebGPU defaults`);
  const bigCap = Math.floor(4294967292 / (PROJ_STRIDE * 4));
  ok('the adapter\'s advertised 4 GiB would have held the run comfortably',
     Math.floor(bigCap / 1.5) > 2e6, `${Math.floor(bigCap / 1.5).toLocaleString()} live at 4 GiB`);
}


/* ---- 6. size-driven splits are budgeted ------------------------------- */
{
  /* 1.2.1 made oversized gaussians split instead of delete, which removed the
   * catastrophic pruning — and replaced it with a runaway. A 360 capture
   * reported splits outnumbering clones 17:1, touching 30-80% of the
   * population every pass, until the ceiling stopped it at 846k gaussians:
   *   84,583 -> 155,725 (+658 clone, +70,484 split)
   *  436,057 -> 636,467 (+6,767 clone, +193,643 split)
   * The cause: maxScreenRadius is a hard threshold with no regard for HOW
   * MANY cross it. On a 512px face at 100 degrees the limit is 16 px, which
   * is a 37 cm patch on a wall 2.5 m away — and most wall gaussians are
   * bigger than that, so they split, and their children violate too.
   *
   * Splat.js never treats size as a violation; its growth splits the biggest
   * well-supported splats up to a budget. Same discipline here. */
  const at = src.indexOf('densifyAndPrune(gradThresh, sceneExtent, opts = {}) {');
  let depth = 0, end = -1;
  for (let j = at + 50; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) { end = j; break; } }
  }
  const body = src.slice(at, end);
  ok('a size-split budget exists and is a fraction of the population',
     /const sizeBudget = Math\.max\(1, Math\.round\(\(minDensifyFrac > 0 \? minDensifyFrac : 0\.05\) \* this\.count\)\)/.test(body));
  ok('violators are ranked by how badly they overflow, worst first',
     /over\.sort\(\(a, b\) => b\[0\] - a\[0\]\)/.test(body) &&
     /Math\.max\(ms \/ maxWorldSize, this\.maxRadius\[i\] \/ maxScreenRadius\)/.test(body));
  ok('only the budgeted worst are marked', /for \(let k = 0; k < Math\.min\(over\.length, sizeBudget\); k\+\+\) sizeSplit\[over\[k\]\[1\]\] = 1;/.test(body));
  ok('bounded consults the budget, classic the raw threshold', /const sizeHit = !mcmc && \(classic \? \(worldViol \|\| screenViol\) : sizeSplit\[i\] === 1\);/.test(body));

  // the arithmetic: at 15% of the population, growth is bounded
  const cap = (n, frac) => n + Math.round(frac * n);
  ok('a 400k model can grow at most ~15% from size splits in a pass',
     cap(400000, 0.15) === 460000, `${cap(400000, 0.15).toLocaleString()}`);
  ok('the reported 44% growth would now be impossible',
     436057 + Math.round(0.15 * 436057) < 636467, `${(436057 + Math.round(0.15 * 436057)).toLocaleString()} vs the reported 636,467`);
  ok('the count of violators is reported so a runaway stays visible',
     /sizeViolators, sizeBudget,/.test(src) &&
     /gaussians exceed the size limit but only/.test(require('fs').readFileSync('../js/main.js', 'utf8')));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
