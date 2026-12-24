/**
 * The one WGSL fragment the splat kernels share with the wider engine this
 * code came from: the uniform block every compute shader binds at group 0,
 * plus a saturating tanh.
 *
 * Extracted verbatim from that project's `src/shaders.js` so the Splatter tab
 * does not have to carry 2,600 lines of language-model kernels for a 45-line
 * struct. Keep it byte-identical if you ever re-sync.
 *
 * Most fields here are meaningless to FreeSplatter — there is no KV cache, no
 * rope, no sliding window — but the struct is left whole rather than trimmed:
 * the WGSL kernels in splat_shaders.js index it by name, and a shortened
 * version would silently change the binding layout.
 */

export const PARAMS_WGSL = /* wgsl */`
struct Params {
  n_in       : u32,   // reduction length / hidden size
  n_out      : u32,   // rows produced
  n_head     : u32,
  n_kv_head  : u32,
  head_dim   : u32,
  pos        : u32,   // position of the token being decoded
  kv_len     : u32,   // number of valid cache entries (pos + 1)
  layer      : u32,
  max_ctx    : u32,
  window     : u32,   // sliding window size; 0 = full attention
  rope_base  : f32,
  rope_scale : f32,
  eps        : f32,
  scale      : f32,   // attention logit scale
  flags      : u32,   // bit 0: NeoX rope. bit 1: (1+w) norm. bit 7: proportional rope.
  // Element offsets into a fused buffer. Q, K and V share one buffer after the
  // projections are combined into a single matvec, as do the FFN gate and up
  // halves, so kernels need to address a slice rather than the whole array.
  off_a      : u32,
  off_b      : u32,
  // Dimensions of each head that get rotated. Qwen3.5 rotates 64 of its 256,
  // leaving the rest untouched; zero means rotate the whole head.
  rope_dim   : u32,
  // Two more element offsets. off_c is a third source slice (the delta rule
  // needs q, k and v); off_d shifts a matvec's destination so several
  // projections can write into slices of one buffer.
  off_c      : u32,
  off_d      : u32,
};


// tanh saturates: |tanh(z)| is within 1e-13 of 1 by |z| = 15, so clamping the
// argument changes no result anyone can measure. It matters because the GELU
// approximation feeds tanh 0.798*(x + 0.044715*x^3), which passes 88 — where
// exp overflows f32 — at about x = 11. A driver implementing tanh as
// (e^2z - 1)/(e^2z + 1) then computes inf/inf = NaN. Gemma 1-3 never reached
// that: their (1 + w) norm weights sit near one. Gemma 4 dropped the offset,
// so the scale lives in w (means of 10-19 in a real E2B), its pre-activations
// run an order of magnitude larger, and block 1 of a real file went
// non-finite here while the CPU — whose Math.tanh returns 1.0 for a huge
// argument — computed the same block cleanly.
fn tanh_safe(z : f32) -> f32 {
  return tanh(clamp(z, -15.0, 15.0));
}
`;
