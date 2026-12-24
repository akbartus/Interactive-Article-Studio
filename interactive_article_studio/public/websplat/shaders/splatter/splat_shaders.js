/**
 * FreeSplatter kernels.
 *
 * The transformer here is deliberately plain: LayerNorm rather than RMSNorm,
 * bias-free projections, unmasked attention over every token of every view at
 * once, and a GELU feed-forward. None of the LLM machinery applies — there is
 * no causal mask, no rotary embedding, and no KV cache, because the graph runs
 * once over a fixed set of tokens rather than one token at a time.
 *
 * Two things differ from the language kernels in ways worth stating:
 *
 *  - Attention is over all N views jointly. That is the whole point of the
 *    architecture: view 0's tokens attend to view 1's, which is how geometry
 *    is recovered without camera poses. So no mask, and the sequence is
 *    n_views * tokens_per_view.
 *  - LayerNorm subtracts the mean; RMSNorm does not. Substituting one for the
 *    other leaves output that still looks like a reconstruction and is wrong.
 *
 * Activations are stored as packed f16 — two halves per u32 word, unpacked
 * with the core-WGSL pack2x16float/unpack2x16float builtins, so no optional
 * device feature is required. On the integrated GPUs this page actually runs
 * on, every heavy kernel is memory-bound, and halving activation bytes is
 * close to halving wall time. All arithmetic stays f32 in registers; only
 * loads and stores narrow. The packing convention matches toPackedF16 on the
 * host: element 2i is the low half of word i.
 */

import { PARAMS_WGSL } from './params_wgsl.js';

/** Queries per attention workgroup: K and V are streamed once and shared. */
export const ATTN_QUERIES_PER_WG = 8;
/** Rows per matmul workgroup (64 threads x 2 adjacent rows each). */
export const MATMUL_ROWS_PER_WG = 128;
/** Tokens per matmul workgroup: the weight matrix is read once for all of them. */
export const MATMUL_TOKENS_PER_WG = 8;

/**
 * LayerNorm with a gamma but no beta, matching the checkpoint.
 *
 * One workgroup per token. X and Y are packed f16; the gamma is f32 as
 * uploaded. Mean and variance are accumulated in f32 — f16 is only a storage
 * format here, never an accumulator.
 */
export const SPLAT_LAYERNORM_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read>       X : array<u32>;
@group(0) @binding(1) var<storage, read>       W : array<f32>;
@group(0) @binding(2) var<storage, read_write> Y : array<u32>;
@group(0) @binding(3) var<uniform>             P : Params;

var<workgroup> psum : array<f32, 64>;
var<workgroup> psq  : array<f32, 64>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(num_workgroups) grid : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  // One workgroup per token; off_a is the first token of this slice, so the
  // whole-sequence pass can run as several bounded submissions.
  let tok = P.off_a + wg.x + wg.y * grid.x;
  if (tok >= P.kv_len) { return; }
  let words = P.n_in / 2u;         // n_in is even: it is heads times head_dim
  let base = tok * words;
  let tid = lid.x;

  var s1 = 0.0;
  var s2 = 0.0;
  var i = tid;
  loop {
    if (i >= words) { break; }
    let v = unpack2x16float(X[base + i]);
    s1 = s1 + v.x + v.y;
    s2 = s2 + v.x * v.x + v.y * v.y;
    i = i + 64u;
  }
  psum[tid] = s1;
  psq[tid] = s2;
  workgroupBarrier();

  var stride = 32u;
  loop {
    if (stride == 0u) { break; }
    if (tid < stride) {
      psum[tid] = psum[tid] + psum[tid + stride];
      psq[tid] = psq[tid] + psq[tid + stride];
    }
    workgroupBarrier();
    stride = stride >> 1u;
  }

  let n = f32(P.n_in);
  let mean = psum[0] / n;
  let varr = max(psq[0] / n - mean * mean, 0.0);
  let inv = inverseSqrt(varr + P.eps);
  workgroupBarrier();

  i = tid;
  loop {
    if (i >= words) { break; }
    let v = unpack2x16float(X[base + i]);
    let y = vec2<f32>(
      (v.x - mean) * inv * W[2u * i],
      (v.y - mean) * inv * W[2u * i + 1u]);
    Y[base + i] = pack2x16float(y);
    i = i + 64u;
  }
}
`;

/**
 * Exact GELU, as the checkpoint uses (gelu_erf, not the tanh approximation).
 *
 * Operates on packed pairs; off_a/off_b bound this slice in PAIRS. Applying
 * the activation twice is not a no-op, so a partial last workgroup must not
 * run on into the next slice.
 */
export const SPLAT_GELU_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read_write> X : array<u32>;
@group(0) @binding(1) var<uniform>             P : Params;

// Abramowitz and Stegun 7.1.26: erf to about 1.5e-7, which is below f32
// resolution here.
fn erf_approx(x : f32) -> f32 {
  let s = sign(x);
  let a = abs(x);
  let t = 1.0 / (1.0 + 0.3275911 * a);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
                  - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  return s * y;
}

fn gelu1(v : f32) -> f32 {
  return 0.5 * v * (1.0 + erf_approx(v * 0.7071067811865476));
}

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(num_workgroups) grid : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  let i = P.off_a + (wg.x + wg.y * grid.x) * 64u + lid.x;
  if (i >= P.off_a + P.off_b) { return; }
  let v = unpack2x16float(X[i]);
  X[i] = pack2x16float(vec2<f32>(gelu1(v.x), gelu1(v.y)));
}
`;

/**
 * Unmasked multi-head attention over the whole token set.
 *
 * Eight queries share one workgroup, which is the entire point: the previous
 * one-query-per-workgroup shape re-streamed the full K and V for the head
 * once per query, and on integrated graphics that traffic — not the
 * arithmetic — was the whole cost. Here each K element is read by exactly one
 * thread, each V word by exactly one thread, and both serve all the
 * workgroup's queries; combined with f16 storage that is roughly a sixteenth
 * of the bytes per query the original kernel moved.
 *
 * Softmax bookkeeping stays in f32 registers with a running maximum, and
 * each exp() is computed exactly once per (query, key) — integrated GPUs
 * have few special-function units, and redundant exponentiation once held
 * this kernel past the OS watchdog.
 *
 * off_a is the first query of the dispatch and off_b the query count; the
 * grid is [ceil(off_b / 8), n_head].
 */
export const SPLAT_ATTN_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read>       Q : array<u32>;
@group(0) @binding(1) var<storage, read>       K : array<u32>;
@group(0) @binding(2) var<storage, read>       V : array<u32>;
@group(0) @binding(3) var<storage, read_write> O : array<u32>;
@group(0) @binding(4) var<uniform>             P : Params;

const QT   : u32 = 8u;      // queries per workgroup
const TILE : u32 = 128u;    // keys per tile
const LOG2E : f32 = 1.4426950408889634;

// Query tile (unpacked, up to head_dim 128), raw scores, and exponentiated
// weights. wx doubles as the staging area for the end-of-kernel half
// reduction, after its last read. 12 kB, inside the 16 kB every device
// guarantees.
var<workgroup> qs : array<f32, 1024>;
var<workgroup> sc : array<f32, 1024>;
var<workgroup> wx : array<f32, 1024>;

// exp via exp2: many GPUs implement exp through their exp2 unit anyway, and
// asking for exp2 directly skips the base conversion. Every exponential in
// the softmax uses this one function, so the invariants are unchanged.
fn e2x(v : vec4<f32>) -> vec4<f32> { return exp2(v * LOG2E); }

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  let head = wg.y;
  if (head >= P.n_head) { return; }

  let dh = P.head_dim;
  let dhw = dh / 2u;               // words per head
  let Dw = P.n_head * dhw;         // words per token
  let tid = lid.x;
  let qbase = wg.x * QT;           // first query of this workgroup, in-chunk

  // Stage the queries, unpacked. Invalid slots (past the chunk) stage zeros
  // and are ignored at the end; keeping them in the arithmetic keeps every
  // loop workgroup-uniform.
  var i = tid;
  loop {
    if (i >= QT * dhw) { break; }
    let qi = i / dhw;
    let e2 = i % dhw;
    let qoff = qbase + qi;
    var v = vec2<f32>(0.0, 0.0);
    if (qoff < P.off_b) {
      v = unpack2x16float(Q[(P.off_a + qoff) * Dw + head * dhw + e2]);
    }
    qs[qi * dh + 2u * e2] = v.x;
    qs[qi * dh + 2u * e2 + 1u] = v.y;
    i = i + 64u;
  }
  workgroupBarrier();

  // All state lives in named vec4s — one component per query, queries 0..3
  // in the A set and 4..7 in the B set. Indexed arrays here compile to
  // per-thread scratch memory on common backends, and a scratch
  // read-modify-write on every accumulate is exactly the cost this kernel
  // exists to avoid; swizzled vec4s stay in true registers.
  var run_maxA = vec4<f32>(-3.0e38);
  var run_maxB = vec4<f32>(-3.0e38);
  var run_sumA = vec4<f32>(0.0);
  var run_sumB = vec4<f32>(0.0);
  var acc0A = vec4<f32>(0.0);
  var acc1A = vec4<f32>(0.0);
  var acc0B = vec4<f32>(0.0);
  var acc1B = vec4<f32>(0.0);

  // Accumulate-phase ownership. With head_dim 64 there are 32 V-word columns
  // for 64 threads; the old shape left half the lanes idle. Instead the two
  // thread halves split the keys — same column, interleaved keys — and merge
  // their partial sums once at the end. Wider heads (dhw > 32) fall back to
  // one column per thread with a full key walk. dhw is uniform, so the
  // choice is workgroup-uniform.
  var col : u32;
  var kp : u32;
  var halves : u32;
  if (dhw <= 32u) {
    col = tid & 31u;
    kp = tid >> 5u;
    halves = 2u;
  } else {
    col = tid;
    kp = 0u;
    halves = 1u;
  }

  var t0 = 0u;
  loop {
    if (t0 >= P.kv_len) { break; }
    let n = min(TILE, P.kv_len - t0);

    // Scores. Each thread owns keys tid, tid+64 of the tile: it reads that
    // key's vector once — as words — and scores it against every query from
    // shared memory, accumulating into vec4s.
    var j = tid;
    loop {
      if (j >= n) { break; }
      let kb = (t0 + j) * Dw + head * dhw;
      var sA = vec4<f32>(0.0);
      var sB = vec4<f32>(0.0);
      for (var e2 = 0u; e2 < dhw; e2 = e2 + 1u) {
        let kv = unpack2x16float(K[kb + e2]);
        let b0 = 2u * e2;
        sA = sA + vec4<f32>(qs[b0], qs[dh + b0], qs[2u * dh + b0], qs[3u * dh + b0]) * kv.x
                + vec4<f32>(qs[b0 + 1u], qs[dh + b0 + 1u],
                            qs[2u * dh + b0 + 1u], qs[3u * dh + b0 + 1u]) * kv.y;
        sB = sB + vec4<f32>(qs[4u * dh + b0], qs[5u * dh + b0],
                            qs[6u * dh + b0], qs[7u * dh + b0]) * kv.x
                + vec4<f32>(qs[4u * dh + b0 + 1u], qs[5u * dh + b0 + 1u],
                            qs[6u * dh + b0 + 1u], qs[7u * dh + b0 + 1u]) * kv.y;
      }
      sA = sA * P.scale;
      sB = sB * P.scale;
      sc[j] = sA.x;
      sc[TILE + j] = sA.y;
      sc[2u * TILE + j] = sA.z;
      sc[3u * TILE + j] = sA.w;
      sc[4u * TILE + j] = sB.x;
      sc[5u * TILE + j] = sB.y;
      sc[6u * TILE + j] = sB.z;
      sc[7u * TILE + j] = sB.w;
      j = j + 64u;
    }
    workgroupBarrier();

    // Fold the tile into each query's running softmax. The max scan is
    // redundant across threads but it is only compares — and identical
    // per-thread order makes every thread's running values identical. The
    // exp is not redundant: each weight is exponentiated by exactly one
    // thread, into wx.
    var tmA = vec4<f32>(-3.0e38);
    var tmB = vec4<f32>(-3.0e38);
    for (var k = 0u; k < n; k = k + 1u) {
      tmA = max(tmA, vec4<f32>(sc[k], sc[TILE + k], sc[2u * TILE + k], sc[3u * TILE + k]));
      tmB = max(tmB, vec4<f32>(sc[4u * TILE + k], sc[5u * TILE + k],
                               sc[6u * TILE + k], sc[7u * TILE + k]));
    }
    let newA = max(run_maxA, tmA);
    let newB = max(run_maxB, tmB);
    let resA = e2x(run_maxA - newA);
    let resB = e2x(run_maxB - newB);
    run_sumA = run_sumA * resA;
    run_sumB = run_sumB * resB;
    acc0A = acc0A * resA;
    acc1A = acc1A * resA;
    acc0B = acc0B * resB;
    acc1B = acc1B * resB;
    j = tid;
    loop {
      if (j >= n) { break; }
      let eA = e2x(vec4<f32>(sc[j], sc[TILE + j], sc[2u * TILE + j], sc[3u * TILE + j]) - newA);
      let eB = e2x(vec4<f32>(sc[4u * TILE + j], sc[5u * TILE + j],
                             sc[6u * TILE + j], sc[7u * TILE + j]) - newB);
      wx[j] = eA.x;
      wx[TILE + j] = eA.y;
      wx[2u * TILE + j] = eA.z;
      wx[3u * TILE + j] = eA.w;
      wx[4u * TILE + j] = eB.x;
      wx[5u * TILE + j] = eB.y;
      wx[6u * TILE + j] = eB.z;
      wx[7u * TILE + j] = eB.w;
      j = j + 64u;
    }
    workgroupBarrier();

    // Accumulate. Each (key, V word) is read by exactly one thread; the two
    // key-halves run in parallel and merge after the last tile.
    var k = kp;
    loop {
      if (k >= n) { break; }
      var vv = vec2<f32>(0.0, 0.0);
      if (col < dhw) {
        vv = unpack2x16float(V[(t0 + k) * Dw + head * dhw + col]);
      }
      let wA = vec4<f32>(wx[k], wx[TILE + k], wx[2u * TILE + k], wx[3u * TILE + k]);
      let wB = vec4<f32>(wx[4u * TILE + k], wx[5u * TILE + k],
                         wx[6u * TILE + k], wx[7u * TILE + k]);
      run_sumA = run_sumA + wA;
      run_sumB = run_sumB + wB;
      acc0A = acc0A + wA * vv.x;
      acc1A = acc1A + wA * vv.y;
      acc0B = acc0B + wB * vv.x;
      acc1B = acc1B + wB * vv.y;
      k = k + halves;
    }
    run_maxA = newA;
    run_maxB = newB;
    workgroupBarrier();          // sc and wx are rewritten by the next tile
    t0 = t0 + TILE;
  }

  // Merge the two key-halves: the upper half stages its partials in wx (its
  // last read is behind the barrier above) and the lower half folds them in.
  // The halves rescaled by identical factors every tile — the max scans read
  // the same shared data in the same order — so partial sums add directly.
  if (halves == 2u) {
    if (tid >= 32u) {
      let b = (tid - 32u) * 24u;
      wx[b] = acc0A.x;  wx[b + 1u] = acc0A.y;  wx[b + 2u] = acc0A.z;  wx[b + 3u] = acc0A.w;
      wx[b + 4u] = acc1A.x;  wx[b + 5u] = acc1A.y;  wx[b + 6u] = acc1A.z;  wx[b + 7u] = acc1A.w;
      wx[b + 8u] = acc0B.x;  wx[b + 9u] = acc0B.y;  wx[b + 10u] = acc0B.z;  wx[b + 11u] = acc0B.w;
      wx[b + 12u] = acc1B.x; wx[b + 13u] = acc1B.y; wx[b + 14u] = acc1B.z; wx[b + 15u] = acc1B.w;
      wx[b + 16u] = run_sumA.x; wx[b + 17u] = run_sumA.y;
      wx[b + 18u] = run_sumA.z; wx[b + 19u] = run_sumA.w;
      wx[b + 20u] = run_sumB.x; wx[b + 21u] = run_sumB.y;
      wx[b + 22u] = run_sumB.z; wx[b + 23u] = run_sumB.w;
    }
    workgroupBarrier();
    if (tid < 32u) {
      let b = tid * 24u;
      acc0A = acc0A + vec4<f32>(wx[b], wx[b + 1u], wx[b + 2u], wx[b + 3u]);
      acc1A = acc1A + vec4<f32>(wx[b + 4u], wx[b + 5u], wx[b + 6u], wx[b + 7u]);
      acc0B = acc0B + vec4<f32>(wx[b + 8u], wx[b + 9u], wx[b + 10u], wx[b + 11u]);
      acc1B = acc1B + vec4<f32>(wx[b + 12u], wx[b + 13u], wx[b + 14u], wx[b + 15u]);
      run_sumA = run_sumA + vec4<f32>(wx[b + 16u], wx[b + 17u], wx[b + 18u], wx[b + 19u]);
      run_sumB = run_sumB + vec4<f32>(wx[b + 20u], wx[b + 21u], wx[b + 22u], wx[b + 23u]);
    }
  }

  if (col < dhw && (halves == 1u || tid < 32u)) {
    let ob = head * dhw + col;
    let invA = vec4<f32>(1.0) / run_sumA;
    let invB = vec4<f32>(1.0) / run_sumB;
    if (qbase < P.off_b) {
      O[(P.off_a + qbase) * Dw + ob] = pack2x16float(vec2<f32>(acc0A.x, acc1A.x) * invA.x);
    }
    if (qbase + 1u < P.off_b) {
      O[(P.off_a + qbase + 1u) * Dw + ob] = pack2x16float(vec2<f32>(acc0A.y, acc1A.y) * invA.y);
    }
    if (qbase + 2u < P.off_b) {
      O[(P.off_a + qbase + 2u) * Dw + ob] = pack2x16float(vec2<f32>(acc0A.z, acc1A.z) * invA.z);
    }
    if (qbase + 3u < P.off_b) {
      O[(P.off_a + qbase + 3u) * Dw + ob] = pack2x16float(vec2<f32>(acc0A.w, acc1A.w) * invA.w);
    }
    if (qbase + 4u < P.off_b) {
      O[(P.off_a + qbase + 4u) * Dw + ob] = pack2x16float(vec2<f32>(acc0B.x, acc1B.x) * invB.x);
    }
    if (qbase + 5u < P.off_b) {
      O[(P.off_a + qbase + 5u) * Dw + ob] = pack2x16float(vec2<f32>(acc0B.y, acc1B.y) * invB.y);
    }
    if (qbase + 6u < P.off_b) {
      O[(P.off_a + qbase + 6u) * Dw + ob] = pack2x16float(vec2<f32>(acc0B.z, acc1B.z) * invB.z);
    }
    if (qbase + 7u < P.off_b) {
      O[(P.off_a + qbase + 7u) * Dw + ob] = pack2x16float(vec2<f32>(acc0B.w, acc1B.w) * invB.w);
    }
  }
}
`;

/**
 * Tiled matmul: 128 output rows x 8 tokens per workgroup.
 *
 * The per-token matvec this replaces re-read the entire weight matrix for
 * every token; the weights dominate the traffic by three orders of magnitude,
 * so amortising them across a block of tokens is the whole win. Here each
 * weight word is read once per workgroup and serves all 8 tokens, whose
 * input slices sit in workgroup memory.
 *
 * W is packed f16 (as uploaded), X and Y are packed f16 activations.
 * off_b is the first input ELEMENT (token0 * n_in), off_d the first output
 * ELEMENT, off_a the TOKEN COUNT of this dispatch. Rows fold across x (128
 * per workgroup, two adjacent per thread — adjacent so the packed store is
 * one owned word); token blocks take z.
 */
export const SPLAT_MATMUL_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read>       W : array<u32>;
@group(0) @binding(1) var<storage, read>       X : array<u32>;
@group(0) @binding(2) var<storage, read_write> Y : array<u32>;
@group(0) @binding(3) var<uniform>             P : Params;

const TT : u32 = 8u;     // tokens per workgroup
const KT : u32 = 64u;    // input elements per k-tile

// The staged input tile: TT tokens x KT elements, unpacked. 2 kB.
var<workgroup> xs : array<f32, 512>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  let tid = lid.x;
  let r0 = wg.x * 128u + tid * 2u;   // this thread's two adjacent rows
  let words = P.n_in / 2u;
  let tbase = wg.z * TT;             // first token of this block, in-chunk

  // One vec4 component per token — tokens 0..3 in the A set, 4..7 in the B
  // set, one pair per row. Indexed accumulator arrays compile to per-thread
  // scratch memory on common backends, and a scratch read-modify-write per
  // multiply-add would swamp the arithmetic; swizzled vec4s stay in true
  // registers.
  var acc0A = vec4<f32>(0.0);
  var acc0B = vec4<f32>(0.0);
  var acc1A = vec4<f32>(0.0);
  var acc1B = vec4<f32>(0.0);

  var k0 = 0u;
  loop {
    if (k0 >= P.n_in) { break; }
    let kn = min(KT, P.n_in - k0);

    // Stage the input tile: TT*KT/2 = 256 words, four per thread. Tokens
    // past the chunk stage zeros; their results are simply never written.
    var i = tid;
    loop {
      if (i >= TT * KT / 2u) { break; }
      let t = i / (KT / 2u);
      let e2 = i % (KT / 2u);
      var v = vec2<f32>(0.0, 0.0);
      if (tbase + t < P.off_a && 2u * e2 < kn) {
        v = unpack2x16float(
          X[(P.off_b + (tbase + t) * P.n_in + k0) / 2u + e2]);
      }
      xs[t * KT + 2u * e2] = v.x;
      xs[t * KT + 2u * e2 + 1u] = v.y;
      i = i + 64u;
    }
    workgroupBarrier();

    // Each thread walks its two rows' weights for this k-tile once; every
    // weight word serves all TT tokens from shared memory.
    if (r0 < P.n_out) {
      let wb0 = r0 * words + k0 / 2u;
      let wb1 = (r0 + 1u) * words + k0 / 2u;
      let have1 = (r0 + 1u) < P.n_out;
      for (var e2 = 0u; e2 < kn / 2u; e2 = e2 + 1u) {
        let w0 = unpack2x16float(W[wb0 + e2]);
        var w1 = vec2<f32>(0.0, 0.0);
        if (have1) { w1 = unpack2x16float(W[wb1 + e2]); }
        let b = 2u * e2;
        let xA0 = vec4<f32>(xs[b], xs[KT + b], xs[2u * KT + b], xs[3u * KT + b]);
        let xA1 = vec4<f32>(xs[b + 1u], xs[KT + b + 1u],
                            xs[2u * KT + b + 1u], xs[3u * KT + b + 1u]);
        let xB0 = vec4<f32>(xs[4u * KT + b], xs[5u * KT + b],
                            xs[6u * KT + b], xs[7u * KT + b]);
        let xB1 = vec4<f32>(xs[4u * KT + b + 1u], xs[5u * KT + b + 1u],
                            xs[6u * KT + b + 1u], xs[7u * KT + b + 1u]);
        acc0A = acc0A + w0.x * xA0 + w0.y * xA1;
        acc0B = acc0B + w0.x * xB0 + w0.y * xB1;
        acc1A = acc1A + w1.x * xA0 + w1.y * xA1;
        acc1B = acc1B + w1.x * xB0 + w1.y * xB1;
      }
    }
    workgroupBarrier();          // xs is rewritten by the next k-tile
    k0 = k0 + KT;
  }

  if (r0 < P.n_out) {
    let yb = (P.off_d + tbase * P.n_out + r0) / 2u;
    let stride = P.n_out / 2u;
    if (tbase < P.off_a) {
      Y[yb] = pack2x16float(vec2<f32>(acc0A.x, acc1A.x));
    }
    if (tbase + 1u < P.off_a) {
      Y[yb + stride] = pack2x16float(vec2<f32>(acc0A.y, acc1A.y));
    }
    if (tbase + 2u < P.off_a) {
      Y[yb + 2u * stride] = pack2x16float(vec2<f32>(acc0A.z, acc1A.z));
    }
    if (tbase + 3u < P.off_a) {
      Y[yb + 3u * stride] = pack2x16float(vec2<f32>(acc0A.w, acc1A.w));
    }
    if (tbase + 4u < P.off_a) {
      Y[yb + 4u * stride] = pack2x16float(vec2<f32>(acc0B.x, acc1B.x));
    }
    if (tbase + 5u < P.off_a) {
      Y[yb + 5u * stride] = pack2x16float(vec2<f32>(acc0B.y, acc1B.y));
    }
    if (tbase + 6u < P.off_a) {
      Y[yb + 6u * stride] = pack2x16float(vec2<f32>(acc0B.z, acc1B.z));
    }
    if (tbase + 7u < P.off_a) {
      Y[yb + 7u * stride] = pack2x16float(vec2<f32>(acc0B.w, acc1B.w));
    }
  }
}
`;

/**
 * Patch tokenizer: an 8x8 stride-8 convolution, which is a matmul once the
 * patches are laid out as rows.
 *
 * One workgroup per token. IMG and the conv weight stay f32 (each is read
 * only here); the output is packed f16, with each thread owning adjacent
 * output-channel pairs so a packed word has exactly one writer.
 */
export const SPLAT_PATCHIFY_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read>       IMG : array<f32>;
@group(0) @binding(1) var<storage, read>       W   : array<f32>;
@group(0) @binding(2) var<storage, read_write> OUT : array<u32>;
@group(0) @binding(3) var<uniform>             P   : Params;

// One patch, staged once and reused by every output channel. At 8x8x3 that is
// 192 floats — small enough to keep resident, and it turns the kernel from
// memory-bound on the image into a dense little matmul.
var<workgroup> tile : array<f32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(num_workgroups) grid : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  // Folded across x and y, and bounded: the fold overshoots, and an
  // out-of-range write is undefined behaviour rather than a caught error.
  // off_a is the first token of this slice: patchify over the whole sequence
  // re-reads the entire weight matrix once per workgroup, which at eight
  // thousand tokens is gigabytes of traffic in a single dispatch — long
  // enough on integrated graphics for the OS to reset the device.
  let tok = P.off_a + wg.x + wg.y * grid.x;
  if (tok >= P.kv_len) { return; }
  let D = P.n_out;
  let PS = P.window;
  let IMGSZ = P.max_ctx;
  let C = P.n_kv_head;
  let G = IMGSZ / PS;
  let TPV = G * G;
  let total = C * PS * PS;

  let n = tok / TPV;
  let t = tok % TPV;
  let py = t / G;
  let px = t % G;
  let per_view = C * IMGSZ * IMGSZ;
  let tid = lid.x;

  // Stage the patch. Layout matches the C++ reshape of the conv kernel to
  // [C*PS*PS, D]: channel-major within the patch, then rows, then columns.
  var idx = tid;
  loop {
    if (idx >= total) { break; }
    let c = idx / (PS * PS);
    let r = (idx % (PS * PS)) / PS;
    let sx = idx % PS;
    tile[idx] = IMG[n * per_view + c * IMGSZ * IMGSZ
                     + (py * PS + r) * IMGSZ + (px * PS + sx)];
    idx = idx + 256u;
  }
  workgroupBarrier();

  var p = tid;
  loop {
    if (p >= D / 2u) { break; }
    let wbase0 = (2u * p) * total;
    let wbase1 = (2u * p + 1u) * total;
    var a0 = 0.0;
    var a1 = 0.0;
    for (var i2 = 0u; i2 < total; i2 = i2 + 1u) {
      let x = tile[i2];
      a0 = a0 + x * W[wbase0 + i2];
      a1 = a1 + x * W[wbase1 + i2];
    }
    OUT[tok * (D / 2u) + p] = pack2x16float(vec2<f32>(a0, a1));
    p = p + 256u;
  }
}
`;

/**
 * Add the positional embedding and the per-view embedding.
 *
 * X is packed f16; POS and VIEW are f32 as uploaded. Operates per PAIR, and
 * off_a/off_b bound this slice in pairs — an add done twice is wrong, so a
 * partial last workgroup must stop at the slice end. Pairs never straddle a
 * token because the width is even.
 */
export const SPLAT_ADD_EMBED_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read_write> X   : array<u32>;
@group(0) @binding(1) var<storage, read>       POS : array<f32>;
@group(0) @binding(2) var<storage, read>       VIEW : array<f32>;
@group(0) @binding(3) var<uniform>             P   : Params;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(num_workgroups) grid : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  let pi = P.off_a + (wg.x + wg.y * grid.x) * 64u + lid.x;
  let D = P.n_in;
  if (pi >= P.off_a + P.off_b || pi >= P.kv_len * D / 2u) { return; }

  let e = pi * 2u;
  let tok = e / D;
  let d = e % D;
  let t = tok % P.n_out;           // n_out = tokens per view

  // VIEW holds the reference embedding then the source embedding; view 0 takes
  // the first, every other view the second.
  var voff = P.n_in;
  if (tok / P.n_out == 0u) { voff = 0u; }

  var v = unpack2x16float(X[pi]);
  v.x = v.x + POS[t * D + d] + VIEW[voff + d];
  v.y = v.y + POS[t * D + d + 1u] + VIEW[voff + d + 1u];
  X[pi] = pack2x16float(v);
}
`;

/**
 * Residual add over a PAIR range.
 *
 * Both operands are packed f16; the sum happens in f32. off_a/off_b bound
 * this slice in pairs, and an add applied twice is wrong, so the slice end is
 * a hard bound.
 */
export const SPLAT_ADD_WGSL = /* wgsl */`
${PARAMS_WGSL}
@group(0) @binding(0) var<storage, read_write> X : array<u32>;
@group(0) @binding(1) var<storage, read>       Y : array<u32>;
@group(0) @binding(2) var<uniform>             P : Params;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg : vec3<u32>,
        @builtin(num_workgroups) grid : vec3<u32>,
        @builtin(local_invocation_id) lid : vec3<u32>) {
  let i = P.off_a + (wg.x + wg.y * grid.x) * 64u + lid.x;
  if (i >= P.off_a + P.off_b) { return; }
  let a = unpack2x16float(X[i]);
  let b = unpack2x16float(Y[i]);
  X[i] = pack2x16float(a + b);
}
`;