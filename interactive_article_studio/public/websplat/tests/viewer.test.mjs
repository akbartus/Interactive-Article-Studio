/* Does the GS Viewer actually START?
 *
 * js/splatv_viewer.js is not a worker, so tests/workers.test.mjs never loads
 * it — and its main() catches its own errors and writes them into the page's
 * #message div. So a missing declaration (1.2.3 dropped `let vertexCount`
 * when it replaced the fly-cam block) produced a viewer that opened, said
 * "ReferenceError: vertexCount is not defined" in small red text, and drew
 * nothing. No test failed.
 *
 * This runs _viewer_host.mjs, which evaluates the module on a stubbed page
 * with a fake WebGL2 context, drives main() through its first frames, and
 * fails on anything main() wrote to the message element that looks like an
 * error. Not a rendering test — a "does the page come up" test.
 *
 *   node tests/viewer.test.mjs   (or: node tests/run.mjs)
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const r = spawnSync(process.execPath, [join(here, '_viewer_host.mjs'), join(here, '..', 'js', 'splatv_viewer.js')],
  { encoding: 'utf8', timeout: 30000 });
const out = (r.stdout || '') + (r.stderr || '');
const m = out.match(/^LOADED: main\(\) ran (\d+) frame/m);
const why = out.match(/^FAILED (.*)$/m);
ok('the GS Viewer page comes up and renders its first frames', !!m && +m[1] >= 2,
   m ? `${m[1]} frames` : (why ? why[1] : out.trim().split('\n').pop()));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
