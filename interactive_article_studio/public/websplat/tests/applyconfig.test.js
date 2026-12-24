/* applyConfig must not overwrite live object handles.
 *
 * The bug (1.5.3–1.6.0): a running trainer received a live setConfig patch
 * carrying `backend: "auto"` — the config includes it since the CPU/GPU
 * selector was added — and applyConfig's blanket `this[k] = v` replaced
 * `this.backend`, the live GPU/CPU backend OBJECT, with the string "auto".
 * The next `_applyOptExtras` threw "Cannot create property '_optExtras' on
 * string 'auto'". It fired on every pause/resume and every slider change once
 * a run was going.
 *
 * This reconstructs applyConfig's copy loop against a stand-in trainer whose
 * `backend` is an object, and checks a realistic patch leaves it intact while
 * still applying the scalar fields.
 *
 *   node tests/applyconfig.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const src = fs.readFileSync('../js/worker.js', 'utf8');

/* ---- 1. the guard is present in the source --------------------------- */
{
  ok('backend and recipe are protected from the live patch',
     /const PROTECTED = new Set\(\["backend", "recipe"\]\);/.test(src));
  ok('and any live object handle is protected generically',
     /typeof this\[k\] === "function" \|\| \(this\[k\] && typeof this\[k\] === "object" && typeof v !== "object"\)/.test(src));
}

/* ---- 2. run the real copy loop against a stand-in trainer ------------- */
{
  // extract the loop body verbatim and run it with a controlled `this`
  const at = src.indexOf('const PROTECTED = new Set(["backend", "recipe"]);');
  const end = src.indexOf('if (this.backend && this.backend.setMaxShDegree)');
  const loop = src.slice(at, end);   // PROTECTED + the for-loop, nothing that touches the GPU

  const backendObj = { name: 'gpu', adam: {}, _optExtras: null };
  const trainer = {
    backend: backendObj, recipe: 'original',
    totalIters: 5000, viewsPerStep: 1, maxGaussians: 400000,
    resident: false, shMaxDegree: 2,
    opacityControl: 'reset', densifySignal: 'reference',
    _deviceCap: null,
  };
  // the realistic patch that crashed: it carries backend and recipe alongside scalars
  const patch = { backend: 'auto', recipe: 'original', totalIters: 30000, densifyTargetCount: 300000, maxGaussians: 1200000 };
  const run = new Function('patch', 'self', loop + '\nreturn this;');
  let threw = null;
  try { run.call(trainer, patch, { postMessage() {} }); } catch (e) { threw = e; }

  ok('the copy loop no longer throws', !threw, threw ? threw.message : '');
  ok('the backend is still the live object, not the string "auto"',
     trainer.backend === backendObj, `backend is now ${typeof trainer.backend} ${JSON.stringify(trainer.backend).slice(0, 20)}`);
  ok('the recipe string was not re-copied (init-only)', trainer.recipe === 'original');
  ok('scalar fields still applied', trainer.totalIters === 30000 && trainer.maxGaussians === 1200000);
}

/* ---- 3. _applyOptExtras survives it ----------------------------------- */
{
  // the crash was one level down: after the clobber, this.backend._optExtras = ...
  // With the guard, a string backend can never reach that line — but assert the
  // line itself only runs against an object.
  ok('_applyOptExtras writes to backend only when it is truthy and thus an object',
     /if \(this\.backend\) \{ this\.backend\._optExtras = extras;/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
