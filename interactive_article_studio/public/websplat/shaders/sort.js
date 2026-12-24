/* WebSplat — WGSL: tile binning and the depth sort.
 *
 * Count how many tiles each Gaussian touches, prefix-sum that into offsets,
 * scatter one (tile, depth) key per touched tile, LSD radix sort the keys, then
 * find each tile's run in the sorted list.
 *
 * The entry count this produces is what overflowed a flat 1D dispatch grid at
 * ~233,000 splats (see wgGrid in js/worker.js); DISPATCH_SPAN_X below is the
 * host-side row width the folded grid uses.
 */
import { PROJ_STRIDE, TILE, OFF } from './raster.js';

var SORT_BLK = 256;
var SORT_WG = 64;
var RADIX = 256;
var RADIX_PASSES = 8;
var SORT_PRELUDE = (
  /* wgsl */
  `
const PROJ_STRIDE : u32 = ${PROJ_STRIDE}u;
const TILE  : u32 = ${TILE}u;
const RADIX : u32 = ${RADIX}u;
const BLK   : u32 = ${SORT_BLK}u;

struct SortInfo {
  N       : u32,   // gaussian count
  M       : u32,   // instance count (filled by the scan)
  tilesX  : u32,
  tilesY  : u32,
  nTiles  : u32,
  W       : u32,
  H       : u32,
  radixPass : u32,   // legacy slot, kept so the struct layout is unchanged
};

// The radix pass index used to live in SortInfo, which meant every one of the
// eight LSD passes needed its own queue.writeBuffer \u2014 and therefore its own
// command encoder and its own submit, because a buffer write cannot be recorded
// inside a compute pass. Eleven submits per sort, twice per training step, is
// mostly driver overhead. Moving the pass index into eight tiny immutable
// uniforms written once at construction lets every pass be recorded into a
// single encoder: WebGPU already guarantees that dispatches within a pass
// observe the previous dispatch's storage writes, which is what the histogram \u2192
// scan \u2192 scatter chain relies on anyway.
struct PassInfo { p : u32, _a : u32, _b : u32, _c : u32 };

// WebGPU caps a dispatch at 65535 workgroups per dimension; past 65535*64 =
// 4,194,240 elements the host folds the grid into Y. gid.y is 0 whenever the
// grid fits in X, so this is just gid.x on the 1D path. See worker.js wgGrid().
const DISPATCH_SPAN_X : u32 = 4194240u;   // 65535 * 64
fn lin(gid : vec3<u32>) -> u32 { return gid.y * DISPATCH_SPAN_X + gid.x; }

`
);
var SORT_COUNT_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj  : array<f32>;
@group(0) @binding(1) var<storage, read_write> touched : array<u32>;
@group(0) @binding(2) var<storage, read>       info  : SortInfo;

fn P(g:u32, off:u32)->f32 { return proj[g*PROJ_STRIDE + off]; }

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = lin(gid);
  if (i >= info.N) { return; }
  touched[i] = 0u;
  if (P(i, ${OFF.keep}u) < 0.5) { return; }
  let u = P(i, ${OFF.u}u); let v = P(i, ${OFF.v}u); let rad = P(i, ${OFF.radius}u);
  let txN = i32(info.tilesX); let tyN = i32(info.tilesY);
  let x0 = max(0, i32(floor((u-rad)/f32(TILE))));
  let x1 = min(txN-1, i32(floor((u+rad)/f32(TILE))));
  let y0 = max(0, i32(floor((v-rad)/f32(TILE))));
  let y1 = min(tyN-1, i32(floor((v+rad)/f32(TILE))));
  if (x1 < x0 || y1 < y0) { return; }
  touched[i] = u32((x1-x0+1) * (y1-y0+1));
}
`;
var SCAN_BLOCKSUM_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       vals    : array<u32>;
@group(0) @binding(1) var<storage, read_write> blockSum: array<u32>;
@group(0) @binding(2) var<storage, read>       info    : SortInfo;

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = lin(gid);
  let nBlocks = (info.N + BLK - 1u) / BLK;
  if (b >= nBlocks) { return; }
  let s = b*BLK; let e = min(s+BLK, info.N);
  var acc = 0u;
  for (var j=s; j<e; j++) { acc += vals[j]; }
  blockSum[b] = acc;
}
`;
var SCAN_BLOCKBASE_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read_write> blockSum : array<u32>;   // in: sums, out: exclusive bases
@group(0) @binding(1) var<storage, read_write> info     : SortInfo;

@compute @workgroup_size(1)
fn main() {
  let nBlocks = (info.N + BLK - 1u) / BLK;
  var acc = 0u;
  for (var b=0u; b<nBlocks; b++) { let c = blockSum[b]; blockSum[b] = acc; acc += c; }
  info.M = acc;
}
`;
var SCAN_FINALIZE_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       vals     : array<u32>;
@group(0) @binding(1) var<storage, read>       blockSum : array<u32>;   // exclusive block bases
@group(0) @binding(2) var<storage, read_write> outOff   : array<u32>;
@group(0) @binding(3) var<storage, read>       info     : SortInfo;

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = lin(gid);
  let nBlocks = (info.N + BLK - 1u) / BLK;
  if (b >= nBlocks) { return; }
  let s = b*BLK; let e = min(s+BLK, info.N);
  var acc = blockSum[b];
  for (var j=s; j<e; j++) { outOff[j] = acc; acc += vals[j]; }
}
`;
var SORT_SCATTER_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj  : array<f32>;
@group(0) @binding(1) var<storage, read>       off   : array<u32>;
@group(0) @binding(2) var<storage, read_write> keyHi : array<u32>;
@group(0) @binding(3) var<storage, read_write> keyLo : array<u32>;
@group(0) @binding(4) var<storage, read_write> val   : array<u32>;
@group(0) @binding(5) var<storage, read>       info  : SortInfo;

fn P(g:u32, off_:u32)->f32 { return proj[g*PROJ_STRIDE + off_]; }

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = lin(gid);
  if (i >= info.N) { return; }
  if (P(i, ${OFF.keep}u) < 0.5) { return; }
  let u = P(i, ${OFF.u}u); let v = P(i, ${OFF.v}u); let rad = P(i, ${OFF.radius}u);
  let z = P(i, ${OFF.depth}u);
  let zbits = bitcast<u32>(z);
  let txN = i32(info.tilesX); let tyN = i32(info.tilesY);
  let x0 = max(0, i32(floor((u-rad)/f32(TILE))));
  let x1 = min(txN-1, i32(floor((u+rad)/f32(TILE))));
  let y0 = max(0, i32(floor((v-rad)/f32(TILE))));
  let y1 = min(tyN-1, i32(floor((v+rad)/f32(TILE))));
  if (x1 < x0 || y1 < y0) { return; }
  var pos = off[i];
  for (var ty=y0; ty<=y1; ty++) {
    for (var tx=x0; tx<=x1; tx++) {
      let tile = u32(ty*txN + tx);
      keyHi[pos] = tile;
      keyLo[pos] = zbits;
      val[pos]   = i;
      pos += 1u;
    }
  }
}
`;
var RADIX_HIST_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       inHi : array<u32>;
@group(0) @binding(1) var<storage, read>       inLo : array<u32>;
@group(0) @binding(2) var<storage, read_write> hist : array<u32>;   // [nBlocks*RADIX]
@group(0) @binding(3) var<storage, read>       info : SortInfo;
@group(0) @binding(4) var<uniform>             pinfo: PassInfo;

fn digit(idx:u32)->u32 {
  let p = pinfo.p;
  if (p < 4u) { return (inLo[idx] >> (p*8u)) & 0xFFu; }
  return (inHi[idx] >> ((p-4u)*8u)) & 0xFFu;
}

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = lin(gid);
  let nBlocks = (info.M + BLK - 1u) / BLK;
  if (b >= nBlocks) { return; }
  let base = b*RADIX;
  for (var k=0u; k<RADIX; k++) { hist[base+k] = 0u; }
  let s = b*BLK; let e = min(s+BLK, info.M);
  for (var j=s; j<e; j++) { hist[base + digit(j)] += 1u; }
}
`;
var RADIX_COLSCAN_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       hist      : array<u32>;
@group(0) @binding(1) var<storage, read_write> digitBase : array<u32>;  // [RADIX]
@group(0) @binding(2) var<storage, read>       info      : SortInfo;

var<workgroup> col : array<u32, ${RADIX}>;

@compute @workgroup_size(${RADIX})
fn main(@builtin(local_invocation_id) lid: vec3<u32>) {
  let d = lid.x;
  let nBlocks = (info.M + BLK - 1u) / BLK;
  var acc = 0u;
  for (var b=0u; b<nBlocks; b++) { acc += hist[b*RADIX + d]; }
  col[d] = acc;
  workgroupBarrier();
  if (d == 0u) {
    var run = 0u;
    for (var k=0u; k<RADIX; k++) { let c = col[k]; digitBase[k] = run; run += c; }
  }
}
`;
var RADIX_BLOCKBASE_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       hist      : array<u32>;
@group(0) @binding(1) var<storage, read>       digitBase : array<u32>;
@group(0) @binding(2) var<storage, read_write> gbase     : array<u32>;  // [nBlocks*RADIX]
@group(0) @binding(3) var<storage, read>       info      : SortInfo;

@compute @workgroup_size(${RADIX})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let d = gid.x;
  if (d >= RADIX) { return; }
  let nBlocks = (info.M + BLK - 1u) / BLK;
  var acc = digitBase[d];
  for (var b=0u; b<nBlocks; b++) { gbase[b*RADIX + d] = acc; acc += hist[b*RADIX + d]; }
}
`;
var RADIX_SCATTER_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       inHi  : array<u32>;
@group(0) @binding(1) var<storage, read>       inLo  : array<u32>;
@group(0) @binding(2) var<storage, read>       inVal : array<u32>;
@group(0) @binding(3) var<storage, read_write> outHi : array<u32>;
@group(0) @binding(4) var<storage, read_write> outLo : array<u32>;
@group(0) @binding(5) var<storage, read_write> outVal: array<u32>;
@group(0) @binding(6) var<storage, read_write> gbase : array<u32>;   // running write cursors
@group(0) @binding(7) var<storage, read>       info  : SortInfo;
@group(0) @binding(8) var<uniform>             pinfo : PassInfo;

fn digit(idx:u32)->u32 {
  let p = pinfo.p;
  if (p < 4u) { return (inLo[idx] >> (p*8u)) & 0xFFu; }
  return (inHi[idx] >> ((p-4u)*8u)) & 0xFFu;
}

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let b = lin(gid);
  let nBlocks = (info.M + BLK - 1u) / BLK;
  if (b >= nBlocks) { return; }
  let base = b*RADIX;
  let s = b*BLK; let e = min(s+BLK, info.M);
  for (var j=s; j<e; j++) {
    let d = digit(j);
    let dst = gbase[base + d];
    gbase[base + d] = dst + 1u;
    outHi[dst]  = inHi[j];
    outLo[dst]  = inLo[j];
    outVal[dst] = inVal[j];
  }
}
`;
var TILE_INIT_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read_write> tileStart : array<atomic<u32>>;
@group(0) @binding(1) var<storage, read_write> tileCount : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read>       info      : SortInfo;

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = lin(gid);
  if (t >= info.nTiles) { return; }
  atomicStore(&tileStart[t], 0xFFFFFFFFu);
  atomicStore(&tileCount[t], 0u);
}
`;
var TILE_RANGES_WGSL = SORT_PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       keyHi     : array<u32>;
@group(0) @binding(1) var<storage, read_write> tileStart : array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> tileCount : array<atomic<u32>>;
@group(0) @binding(3) var<storage, read>       info      : SortInfo;

@compute @workgroup_size(${SORT_WG})
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let j = lin(gid);
  if (j >= info.M) { return; }
  let tile = keyHi[j];
  if (tile >= info.nTiles) { return; }
  atomicMin(&tileStart[tile], j);
  atomicAdd(&tileCount[tile], 1u);
}
`;

export {
  SORT_BLK,
  SORT_WG,
  RADIX,
  RADIX_PASSES,
  SORT_COUNT_WGSL,
  SCAN_BLOCKSUM_WGSL,
  SCAN_BLOCKBASE_WGSL,
  SCAN_FINALIZE_WGSL,
  SORT_SCATTER_WGSL,
  RADIX_HIST_WGSL,
  RADIX_COLSCAN_WGSL,
  RADIX_BLOCKBASE_WGSL,
  RADIX_SCATTER_WGSL,
  TILE_INIT_WGSL,
  TILE_RANGES_WGSL,
};
