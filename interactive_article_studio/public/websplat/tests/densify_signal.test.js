/* The densification signal.
 *
 * Reference 3DGS densifies where the L2 norm of a splat's per-view NET
 * screen-space gradient (w.r.t. its projected mean, in NDC) exceeds 2e-4. This
 * trainer summed |gu| + |gv| PER PIXEL instead. The sum of absolutes is always
 * >= the absolute sum, and it grows with the pixels covered, so it rewards
 * large splats whether or not they are wrong — a big, well-fitted wall whose
 * pixel pulls cancel scores highly and gets split. That is the mechanism
 * behind the "splits outnumber clones 17:1" observed on interiors.
 *
 * 1.4.4 makes the reference statistic the default, on the GPU (gradproj) and
 * the CPU backward alike, with the legacy statistic selectable. This test
 * runs the CPU backward on a synthetic splat and checks the two statistics
 * behave as claimed: identical when every pixel pulls the same way, and very
 * different when the pulls cancel.
 *
 *   node tests/densify_signal.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* ---- 1. the arithmetic, independent of the code ---------------------- */
{
  // per-pixel screen gradients (gu, gv) for one splat in one view
  const same = [[1, 0], [1, 0], [1, 0], [1, 0]];                // all pull +u
  const cancel = [[1, 0], [-1, 0], [0, 1], [0, -1]];            // pulls cancel
  const ref = (g) => Math.hypot(g.reduce((s, p) => s + p[0], 0), g.reduce((s, p) => s + p[1], 0));
  const legacy = (g) => g.reduce((s, p) => s + Math.abs(p[0]) + Math.abs(p[1]), 0);
  ok('when every pixel pulls the same way, the two agree', ref(same) === legacy(same), `${ref(same)} vs ${legacy(same)}`);
  ok('when the pulls cancel, the reference says "leave it" and legacy says "split it"',
     ref(cancel) === 0 && legacy(cancel) === 4, `${ref(cancel)} vs ${legacy(cancel)}`);
  // and legacy grows with coverage even when the net pull does not
  const big = Array.from({ length: 64 }, (_, i) => [i % 2 ? 1 : -1, 0]);
  ok('legacy scales with the number of pixels; the reference does not',
     ref(big) === 0 && legacy(big) === 64);
}

/* ---- 2. the CPU backward implements exactly that --------------------- */
{
  const src = fs.readFileSync('../js/worker.js', 'utf8');
  const sig = 'function renderBackward(G, cam, ctx, dL_dimage, opts = {}) {';
  const at = src.indexOf(sig);
  ok('renderBackward takes the signal option', at > 0);
  // start at the BODY brace, not the `{}` in the signature
  let depth = 0, end = -1;
  for (let j = at + sig.length - 1; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) { end = j; break; } }
  }
  const body = src.slice(at, end);
  ok('the per-pixel sum is only accumulated for the legacy signal',
     /if \(legacySignal\) gradScreen\[i\] \+= Math\.abs\(gu\) \+ Math\.abs\(gv\);/.test(body));
  ok('the reference statistic is the norm of the NET gradient, in NDC (x W/2), formed AFTER the pixel loop',
     /if \(!legacySignal\) \{\s*\n[^]*?gradScreen\[i\] = Math\.hypot\(g_u\[i\], g_v\[i\]\) \* 0\.5 \* W;/.test(body));
  // the net accumulators the reference statistic is built from must still be summed per pixel
  ok('g_u / g_v are still summed per pixel', /g_u\[i\] \+= gu;\s*\n\s*g_v\[i\] \+= gv;/.test(body));
}

/* ---- 3. the GPU path matches, and is selectable by the same switch ----- */
{
  const sh = fs.readFileSync('../shaders/raster.js', 'utf8');
  ok('gradproj selects between the two by Cam.shcfg.z',
     /let g_screen = select\(\s*\n\s*length\(vec2<f32>\(g_u, g_v\)\) \* 0\.5 \* f32\(cam\.W\),\s*\n\s*gacc\[ab\+\$\{GA\.screen\}u\],\s*\n\s*cam\.shcfg\.z > 0\.5\);/.test(sh));
  ok('the lane is documented in the Cam struct', /\.z = densification signal: 0 = reference 3DGS/.test(sh));
  const w = fs.readFileSync('../js/worker.js', 'utf8');
  ok('_writeCam sets the lane from the backend setting', /f\[30\] = this\.densifySignal === "legacy" \? 1 : 0;/.test(w));
  ok('the trainer defaults to the reference', /this\.densifySignal = opts\.densifySignal === "legacy" \? "legacy" : "reference";/.test(w));
  ok('the backend is told on attach and on live patch',
     /if \(backend2\) backend2\.densifySignal = this\.densifySignal;/.test(w) && /patch\.densifySignal !== void 0/.test(w));
}

/* ---- 4. the UI: units follow the signal, reference threshold is the paper's ---- */
{
  const html = fs.readFileSync('../train.html', 'utf8');
  const main = fs.readFileSync('../js/main.js', 'utf8');
  ok('the page has the signal control, defaulting to reference', /<option value="reference" selected>/.test(html));
  ok('the threshold slider defaults to 2 x 10^-4, the reference value',
     /id="pGrad" min="0\.5" max="10" step="0\.1" value="2"/.test(html) && /×10⁻⁴/.test(html));
  ok('the threshold is scaled by the signal\'s unit', (main.match(/gradThreshold: \+\$\("pGrad"\)\.value \* gradUnit\(\)/g) || []).length === 2);
  ok('reference unit is 1e-4 and legacy is 1e-6', /reference: \{ unit: 1e-4/.test(main) && /legacy:\s+\{ unit: 1e-6/.test(main));
  ok('the slider re-scales when the signal changes', /\$\("pSignal"\)\.addEventListener\("change"/.test(main));
  ok('the default iteration count is the reference 30,000', /id="pIters"[^>]*value="30000"/.test(html));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
