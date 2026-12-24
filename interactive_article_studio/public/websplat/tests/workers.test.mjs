/* Do the workers actually LOAD?
 *
 * 1.2.1 shipped a worker.js that could not be parsed: a `let cap` one line
 * above an existing `const cap`. `node --check` passed it — the file is an
 * ES module and --check does not evaluate it as one — and in the browser a
 * module worker that fails to load fires `error` on the Worker object, which
 * nothing listened for. The result was a page that said "training started"
 * and then nothing: no ready message, no diagnostics, black canvas, backend
 * badge stuck on its pre-worker default.
 *
 * So this evaluates each worker as the ES module it is, with the handful of
 * browser globals it touches at module scope stubbed, and asserts it installs
 * its message handler. A parse error, a bad import path, or a top-level throw
 * all fail here, before a browser ever sees them.
 *
 *   node tests/workers.test.mjs   (or: node tests/run.mjs)
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* The loader runs in a child so that whatever the worker leaves on the event
 * loop cannot keep this test alive; it exits the moment evaluation finishes. */
const loader = join(here, '.load-worker.tmp.mjs');
writeFileSync(loader, `
globalThis.self = { onmessage: null, postMessage() {}, addEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { gpu: undefined, hardwareConcurrency: 4 }, configurable: true });
for (const g of ['GPUBufferUsage', 'GPUMapMode', 'GPUShaderStage', 'GPUTextureUsage'])
  globalThis[g] = new Proxy({}, { get: () => 1 });
try {
  await import(process.argv[2]);
  console.log('LOADED handler=' + typeof self.onmessage);
  process.exit(0);
} catch (e) {
  console.log('FAILED ' + (e.message || e));
  process.exit(1);
}
`);

for (const w of ['worker.js', 'sfm_worker.js']) {
  const r = spawnSync(process.execPath, [loader, join(here, '..', 'js', w)], { encoding: 'utf8', timeout: 30000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const loaded = /^LOADED handler=function/m.test(out);
  const why = out.match(/^FAILED (.*)$/m);
  ok(`js/${w} evaluates as an ES module and installs onmessage`, loaded,
     loaded ? undefined : (why ? why[1] : (r.error ? r.error.message : out.trim().split('\n').pop())));
}

try { (await import('node:fs')).unlinkSync(loader); } catch {}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
