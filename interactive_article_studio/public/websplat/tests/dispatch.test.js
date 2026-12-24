/* Dispatch grid limits.
 *
 * WebGPU guarantees only 65535 workgroups PER DIMENSION. At 64 threads per
 * group a flat 1D grid therefore tops out at 4,194,240 elements — and the tile
 * entry list (one entry per gaussian per tile it covers) passes that at roughly
 * 233,000 splats, nowhere near any buffer limit.
 *
 * The failure is vicious rather than loud. A rejected dispatch invalidates the
 * whole command buffer, so the step is dropped: no render, no gradients, no
 * loss. But the gradient buffers still hold the PREVIOUS step's values, and the
 * optimiser applies them again, every step, marching parameters one way with no
 * correction until scales explode and size-control prunes the model away. The
 * loss trace zig-zags without descending and the model collapses — 322,924
 * splats down to 63,985 in two densify passes, in the run that prompted this.
 *
 * So this pins both halves: the host folds the grid into Y, and every 1D kernel
 * reassembles the linear index the same way.
 *
 *   node dispatch.test.js
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const src = fs.readFileSync('../js/worker.js', 'utf8');
/* The WGSL moved to shaders/ in 1.2.0. The host side (wgGrid, the dispatch
 * sites, the fault flag) is still in worker.js; the kernels and the stride
 * constant they share with it are not, so both halves are read and the
 * agreement between them is what gets asserted. */
const shaderDir = '../shaders';
const wgsl = fs.readdirSync(shaderDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => fs.readFileSync(`${shaderDir}/${f}`, 'utf8'))
  .join('\n');

/* Pull the real wgGrid out of worker.js rather than restating it — a copy would
 * keep passing after the original drifted. */
const at = src.indexOf('function wgGrid(');
if (at < 0) throw new Error('wgGrid not found in worker.js');
let depth = 0, end = -1;
for (let j = src.indexOf('{', at); j < src.length; j++) {
  if (src[j] === '{') depth++;
  else if (src[j] === '}') { depth--; if (!depth) { end = j + 1; break; } }
}
const wgGrid = new Function(
  'const MAX_WG_PER_DIM = 65535;\n' + src.slice(at, end) + '\nreturn wgGrid;')();

const MAX = 65535, WG = 64, FLAT_CAP = MAX * WG;   // 4,194,240
const SPAN_X = FLAT_CAP;                            // the shader's stride constant

/* ---- 1. the grid never exceeds the limit ----------------------------- */
{
  const sizes = [0, 1, 63, 64, 65, 4194239, 4194240, 4194241, 4455680, 5119680,
                 5328896, 20e6, 100e6, 1e9];
  let allInRange = true;
  const over = [];
  for (const n of sizes) {
    const [x, y] = wgGrid(n, WG);
    if (x > MAX || y > MAX || x < 1 || y < 1) { allInRange = false; over.push(`${n}->${x}x${y}`); }
  }
  ok('no size produces a grid past 65535 in either dimension', allInRange, over.join(' '));

  // the four counts from the actual failing run
  const real = [4455680, 4458112, 5119680, 5328896];
  ok('the counts that broke the real run now fit',
     real.every((n) => wgGrid(n, WG)[0] <= MAX && wgGrid(n, WG)[1] <= MAX),
     real.map((n) => `${n.toLocaleString()}->${wgGrid(n, WG).join('x')}`).join(' '));
}

/* ---- 2. every element is covered exactly once ------------------------- */
{
  // gid.x spans x*WG, gid.y spans y. The shader computes gid.y*SPAN_X + gid.x,
  // so total addressable must cover count, and the mapping must not alias.
  let allCover = true, allDistinct = true;
  const detail = [];
  for (const n of [1, 64, 100000, 4194240, 4194241, 4455680, 20e6]) {
    const [x, y] = wgGrid(n, WG);
    const reach = (y - 1) * SPAN_X + x * WG;      // largest linear index + 1
    if (reach < n) { allCover = false; detail.push(`${n} reach ${reach}`); }
    // aliasing check: rows must not overlap, i.e. a full row is exactly SPAN_X
    if (y > 1 && x * WG !== SPAN_X) { allDistinct = false; detail.push(`${n} row ${x * WG}`); }
  }
  ok('the grid always reaches at least the element count', allCover, detail.join(' '));
  ok('folded rows are exactly SPAN_X wide, so no index is visited twice',
     allDistinct, detail.join(' ') || 'rows align with the shader constant');
}

/* ---- 3. the 1D path is unchanged -------------------------------------- */
{
  // Anything that fitted before must produce the identical single-row grid, so
  // this fix cannot have altered behaviour on the sizes people were using.
  let same = true;
  for (let n = 0; n <= FLAT_CAP; n += 9973) {
    const [x, y] = wgGrid(n, WG);
    if (y !== 1 || x !== Math.max(1, Math.ceil(n / WG))) { same = false; break; }
  }
  ok('below the cap the grid is still exactly ceil(count/64) x 1', same);
  ok('the fold begins one element past the flat cap',
     wgGrid(FLAT_CAP, WG)[1] === 1 && wgGrid(FLAT_CAP + 1, WG)[1] === 2,
     `${FLAT_CAP.toLocaleString()} -> ${wgGrid(FLAT_CAP, WG).join('x')}, ` +
     `${(FLAT_CAP + 1).toLocaleString()} -> ${wgGrid(FLAT_CAP + 1, WG).join('x')}`);
}

/* ---- 4. host and shader agree on the stride --------------------------- */
{
  const m = wgsl.match(/const DISPATCH_SPAN_X\s*:\s*u32\s*=\s*(\d+)u/);
  ok('the shaders declare a span constant', !!m);
  ok('the shader stride equals 65535 x 64, matching the folded row width',
     m && +m[1] === SPAN_X, m ? `${(+m[1]).toLocaleString()} vs ${SPAN_X.toLocaleString()}` : '');
  const decls = (wgsl.match(/const DISPATCH_SPAN_X/g) || []).length;
  ok('every shader prelude carries the helper', decls >= 5, `${decls} declarations`);
}

/* ---- 5. no 1D kernel was left on the old index ------------------------ */
{
  // A kernel still reading gid.x directly would silently process only the first
  // row and drop everything past 4.19M — the same bug, just quieter.
  const oneD = /@compute @workgroup_size\((?:64|\$\{SORT_WG\})\)\s*\nfn main\(@builtin\(global_invocation_id\) gid\s*:?\s*vec3<u32>\)\s*\{\s*\n\s*let\s+\w+\s*=\s*([^;]+);/g;
  const bad = [], good = [];
  let m;
  while ((m = oneD.exec(wgsl))) (m[1].trim() === 'lin(gid)' ? good : bad).push(m[1].trim());
  ok('every 1D kernel indexes through lin(gid)', bad.length === 0,
     bad.length ? `still on ${bad.join(', ')}` : `${good.length} kernels folded`);
  ok('all sixteen 1D kernels were found', good.length === 16, `${good.length} kernels`);
}

/* ---- 6. no flat dispatch survives ------------------------------------- */
{
  // The 16x16 pixel kernels dispatch (W/16, H/16) and are bounded by image
  // size, so they are left alone; nothing else may divide by 64 or SORT_WG.
  const flat = src.match(/dispatchWorkgroups\(Math\.ceil\([^()]*\/\s*(?:64|SORT_WG)\)\)/g) || [];
  ok('no dispatch site still builds a flat 1D grid', flat.length === 0, flat.join(' '));
  const folded = (src.match(/dispatchWorkgroups\(\.\.\.wgGrid\(/g) || []).length +
                 (src.match(/dispatchWorkgroups\(\.\.\.wg\)/g) || []).length;
  ok('the per-element dispatches all go through the grid helper', folded >= 15,
     `${folded} sites`);
}

/* ---- 7. a rejected command must halt the run -------------------------- */
{
  // The original run logged the error and kept going for thousands of
  // iterations, applying stale gradients the whole way.
  ok('an uncaptured GPU error sets a fault flag', /this\.gpuFaulted\s*=/.test(src));
  ok('the training loop checks that flag and stops', /backend\.gpuFaulted/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
