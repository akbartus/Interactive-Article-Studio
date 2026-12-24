/* The GPU-vs-CPU parity page must actually be able to talk to the worker.
 *
 * It failed in the browser with "Failed to read the 'buffer' property from
 * 'GPUBufferBinding': Required member is undefined" — because its config used
 * invented key names. It sent `densifyEnabled`, `residentTraining` and
 * `coarseToFine`; the worker reads `densifyFrom`/`densifyUntil`, `residentGPU`
 * and `progressive`. Every one was silently ignored, so GPU-resident mode
 * stayed ON and the run died binding a resident buffer the non-resident setup
 * had never allocated.
 *
 * It also listened for message types 'iter' and 'exported', which the worker
 * never emits, and sent `exportModel` expecting a reply type that did not
 * exist — so even with a valid config it would have hung.
 *
 * Both are the same class of bug: two files agreeing on a protocol by
 * assumption. This checks the agreement instead.
 *
 *   node tests/parity.test.mjs   (or: node tests/run.mjs)
 */
import { readFileSync, existsSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const h = readFileSync('../gpu_parity.html', 'utf8');
const w = readFileSync('../js/worker.js', 'utf8');

/* ---- 1. every config key is one the worker reads ---------------------- */
{
  const cfg = h.slice(h.indexOf('cfg: {'), h.indexOf('},', h.indexOf('cfg: {')));
  const keys = [...cfg.matchAll(/^\s*([a-zA-Z]+):/gm)].map((m) => m[1]).filter((k) => k !== 'cfg');
  ok('the parity page sends a config', keys.length > 5, `${keys.length} keys`);
  // `backend` and `recipe` are read by name in chooseBackend / the recipe table
  const exempt = new Set(['backend', 'recipe']);
  const unread = keys.filter((k) => !exempt.has(k) && !w.includes(`opts.${k}`));
  ok('every config key is one the worker actually reads', unread.length === 0,
     unread.length ? `ignored: ${unread.join(', ')}` : '');
  // the specific invented names that caused the crash must not come back
  for (const bad of ['densifyEnabled', 'residentTraining', 'coarseToFine'])
    ok(`the invented key "${bad}" is gone`, !cfg.includes(bad));
  ok('GPU-resident mode is switched off by the key the worker reads',
     /residentGPU: false/.test(cfg));
  ok('densification is disabled by pushing its window past the run',
     /densifyFrom: iters \+ 1, densifyUntil: iters \+ 1/.test(cfg));
}

/* ---- 2. every message type exists on the other side ------------------- */
{
  const emits = new Set([...w.matchAll(/type: "([a-zA-Z]+)"/g)].map((m) => m[1]));
  const handles = new Set([...w.matchAll(/msg\.type === "([a-zA-Z]+)"/g)].map((m) => m[1]));
  const listens = [...new Set([...h.matchAll(/m\.type === '([a-zA-Z]+)'/g)].map((m) => m[1]))];
  const sends = [...new Set([...h.matchAll(/type: '([a-zA-Z]+)'/g)].map((m) => m[1]))].filter((t) => t !== 'module');

  const ghosts = listens.filter((t) => !emits.has(t));
  ok('every message the page listens for is one the worker emits', ghosts.length === 0,
     ghosts.length ? `never emitted: ${ghosts.join(', ')}` : listens.join(', '));
  const unhandled = sends.filter((t) => !handles.has(t));
  ok('every message the page sends is one the worker handles', unhandled.length === 0,
     unhandled.length ? `not handled: ${unhandled.join(', ')}` : sends.join(', '));
  for (const bad of ['iter', 'exported'])
    ok(`the non-existent message type "${bad}" is gone`, !listens.includes(bad));
}

/* ---- 3. the flow terminates ------------------------------------------- */
{
  ok('it asks for the model only after training reports done',
     /m\.type === 'done'[\s\S]{0,200}?postMessage\(\{ type: 'exportModel' \}\)/.test(h));
  ok('and resolves on the model reply, which carries the arrays',
     /m\.type === 'model'[\s\S]{0,120}?done\(\{ backend: backendName, last, model: m \}\)/.test(h));
  ok('the export request is sent once, not per progress tick', /if \(!asked\) \{ asked = true;/.test(h));
  ok('the backend name is captured at ready, since done does not carry it',
     /backendName = m\.backend;/.test(h));
  ok('a worker that fails to load is reported rather than hanging',
     /w\.addEventListener\('error'/.test(h));
  ok('a trainError rejects', /m\.type === 'trainError'[\s\S]{0,60}?reject\(/.test(h));
}

/* ---- 4. it compares the arrays the worker actually returns ------------- */
{
  const model = w.slice(w.indexOf('type: "model"'), w.indexOf('});', w.indexOf('type: "model"')));
  const fields = [...model.matchAll(/^\s*([a-zA-Z]+):/gm)].map((m) => m[1]);
  const compared = [...h.matchAll(/'(xyz|logScale|quat|colorRaw|opacityRaw)'/g)].map((m) => m[1]);
  ok('the model reply carries the trained arrays', fields.includes('xyz') && fields.includes('opacityRaw'));
  ok('and every array it compares is one the reply contains',
     [...new Set(compared)].every((k) => fields.includes(k)), [...new Set(compared)].join(', '));
  // the landing page dropped its secondary links in 1.10.0; the Trainer, which
  // is where you would want the diagnostic, still carries it
  ok('the page exists and is linked from the Trainer',
     existsSync('../gpu_parity.html') && /gpu_parity\.html/.test(readFileSync('../train.html', 'utf8')));
}


/* ---- 5. the empty-tile path binds a real buffer ------------------------ */
{
  /* The parity page failed with WebGPU's "Required member is undefined". The
   * cause was not the page: when NO gaussian lands in any tile (M = 0), the
   * sorter returned early with `this.valA` as the id buffer — but `valA` is
   * allocated by `_ensureInst`, which is only reached AFTER that return. On a
   * first frame where nothing is visible yet, it was undefined.
   *
   * That is reachable from the app too: a small synthetic scene, a bad initial
   * pose, a camera facing away. It only surfaced here because the parity page
   * uses a deliberately tiny scene. */
  ok('the M = 0 early return allocates the id buffer first',
     /this\._ensureInst\(1\);\s*\n\s*return \{ sortedIds: this\.valA/.test(w));
  ok('and both _bind implementations name a missing buffer rather than letting WebGPU do it',
     (w.match(/buffer at binding \$\{bad\} is undefined/g) || []).length === 2);
  ok('bind groups are labelled, so the message says which one',
     /_bindCached\(key, pipe, buffers\)[\s\S]{0,200}?this\._bind\(pipe, buffers, key\)/.test(w));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
