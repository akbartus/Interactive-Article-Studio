/* One entry point for the whole suite: `node tests/run.mjs` from the repo root.
 *
 * The individual files are still runnable on their own — each is a self-
 * contained argument about one failure mode — but a single command is what
 * gets run before a release, and a suite you have to remember seven commands
 * for is a suite that stops being run.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter((f) => /\.test\.(js|mjs)$/.test(f)).sort();

let failed = 0;
for (const f of files) {
  // each test reads sources with paths relative to tests/, so run it from there
  const r = spawnSync(process.execPath, [join(here, f)], { cwd: here, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const tail = out.trim().split('\n').filter(Boolean).pop() || '(no output)';
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f.padEnd(24)} ${tail}`);
  if (!ok) console.log(out.split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 8).map((l) => '        ' + l).join('\n'));
}
console.log(`\n${files.length - failed} of ${files.length} suites passed`);
process.exit(failed ? 1 : 0);
