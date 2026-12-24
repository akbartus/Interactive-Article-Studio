/* The training recipe.
 *
 * Five things differed from the author's original trainer at default settings
 * by 1.5.4 — densify signal, extent for thresholds, scale floor, binning
 * radius, size control on the reset pass — each added one at a time with a
 * reason, and never evaluated together against the original. The author
 * reported the original worked well and the current one did not. So one
 * switch now sets all of them, and "original" is the default.
 *
 *   node tests/recipe.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const w = fs.readFileSync('../js/worker.js', 'utf8');
const m = fs.readFileSync('../js/main.js', 'utf8');
const h = fs.readFileSync('../train.html', 'utf8');
const sh = fs.readFileSync('../shaders/raster.js', 'utf8');

/* ---- 1. the original recipe restores every deviation ------------------ */
{
  const rec = /original:\s*\{([^}]+)\}/.exec(w);
  ok('an "original" recipe exists', !!rec);
  const o = rec ? rec[1] : '';
  ok('  per-pixel densify signal (legacy)', /densifySignal: "legacy"/.test(o));
  ok('  camera-hull extent for thresholds', /extentMode: "cameras"/.test(o));
  ok('  no scale floor', /scaleFloor: false/.test(o));
  ok('  fixed 3-sigma binning radius', /fixedRadius: true/.test(o));
  ok('  size control on every pass, including the reset pass', /sizeSkipReset: false/.test(o));
  ok('  classic density control and the opacity reset', /densityPolicy: "classic"/.test(o) && /opacityControl: "reset"/.test(o));
  ok('it is the default when nothing is passed',
     /this\.recipe = RECIPES\[opts\.recipe\] \? opts\.recipe : \(opts\.recipe === "custom" \? "custom" : "original"\);/.test(w));
  ok('the recipe resolves BEFORE the extent is computed',
     w.indexOf('const RECIPES = {') < w.indexOf('const wide = (opts.extentMode'));
}

/* ---- 2. each flag actually reaches its code path ---------------------- */
{
  ok('extent mode gates the point-cloud widening', /const wide = \(opts\.extentMode \?\? "cameras"\) === "scene";/.test(w));
  ok('the scale floor is only applied when enabled', /logScale: this\.scaleFloor \? \{ floor:/.test(w));
  ok('size control on the reset pass is gated by the flag', /const sizeControl = this\.iter > gate && !\(this\.sizeSkipReset && onReset\);/.test(w));
  ok('the CPU rasteriser honours the fixed radius', /const eMax = G\.fixedRadius \? 4\.5 :/.test(w) && /const eMax = G\.fixedRadius \? 4\.5 :/.test(m));
  ok('the model carries the flag to the rasteriser', /model2\.fixedRadius = this\.fixedRadius;/.test(w));
  ok('the GPU preprocess reads it from shcfg.w', /select\(min\(4\.5, log\(max\(255\.0 \* opaForRadius, 1\.0001\)\)\), 4\.5, cam\.shcfg\.w > 0\.5\)/.test(sh));
  ok('and _writeCam sets shcfg.w', /f\[31\] = this\.fixedRadius \? 1 : 0;/.test(w));
  ok('the position LR still uses the camera hull under every recipe', /this\.posLr0 = \(opts\.posLr0 \?\? 16e-5\) \* this\.lrExtent;/.test(w));
}

/* ---- 3. UI ------------------------------------------------------------ */
{
  ok('the recipe selector defaults to original', /<option value="original" selected>/.test(h));
  ok('it is sent to the worker from both config builders', (m.match(/recipe: \$\("pRecipe"\) \? \$\("pRecipe"\)\.value : "original"/g) || []).length === 2);
  ok('the three method controls follow the recipe and unlock under Custom',
     /el\.disabled = !custom;/.test(m) && /original:\s*\{ pDensity: "classic", pOpacity: "reset",\s*pSignal: "legacy" \}/.test(m));
  ok('the ceiling is a control, not a constant', /id="pCeil"/.test(h) && /const ceilMult = \(\) =>/.test(m));
  ok('the ceiling readout shows the device cap when it bites', /capped at \$\{fmtBudget\(cap\)\}/.test(m));
  ok('the loss trace draws a moving average over the per-view samples', /const K = Math\.min\(25, Math\.max\(3, h\.length >> 2\)\);/.test(m));
  ok('inside a room the free orbit looks OUT from the capture centroid', /if \(state\.insideOut\) \{[\s\S]*?const dir = \[Math\.cos\(az\) \* Math\.cos\(el\), Math\.sin\(el\), Math\.sin\(az\) \* Math\.cos\(el\)\];/.test(m));
  ok('the log names the recipe', /training recipe: \$\{/.test(m));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
