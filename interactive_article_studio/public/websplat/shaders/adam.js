/* WebSplat — WGSL: Adam.
 *
 * Bias correction is precomputed on the CPU and passed in, so the kernel does
 * no per-step pow().
 */

var ADAM_WGSL = (
  /* wgsl */
  `

// WebGPU caps a dispatch at 65535 workgroups per dimension; past 65535*64 =
// 4,194,240 elements the host folds the grid into Y. gid.y is 0 whenever the
// grid fits in X, so this is just gid.x on the 1D path. See worker.js wgGrid().
const DISPATCH_SPAN_X : u32 = 4194240u;   // 65535 * 64
fn lin(gid : vec3<u32>) -> u32 { return gid.y * DISPATCH_SPAN_X + gid.x; }

struct Cfg {
  lr    : f32,
  beta1 : f32,
  beta2 : f32,
  eps   : f32,
  bc1   : f32,   // 1 - beta1^t  (bias correction, precomputed on the CPU)
  bc2   : f32,   // 1 - beta2^t
  n     : u32,   // element count
  mode  : u32,   // bit 0: apply floor after the update (log-scale groups)
                 // bit 1: add an L1-opacity regulariser gradient before the
                 //        update (the opacityRaw group): d/d(raw) of
                 //        reg * sigmoid(raw) = reg * s * (1 - s)
  floor : f32,   // minimum parameter value (mode bit 0)
  reg   : f32,   // regulariser weight, already divided by N (mode bit 1)
  _p0   : f32,
  _p1   : f32,
};

@group(0) @binding(0) var<storage, read_write> param : array<f32>;
@group(0) @binding(1) var<storage, read_write> m     : array<f32>;
@group(0) @binding(2) var<storage, read_write> v     : array<f32>;
@group(0) @binding(3) var<storage, read>       grad  : array<f32>;
@group(0) @binding(4) var<uniform>             cfg   : Cfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = lin(gid);
  if (i >= cfg.n) { return; }
  var g  = grad[i];
  if ((cfg.mode & 2u) != 0u) {
    // L1 opacity regulariser (3DGS-MCMC / Splat.js): pushes every gaussian
    // toward transparency, so the ones the data does not need fade and can be
    // relocated. Replaces the periodic opacity reset, which it makes unneeded.
    let s = 1.0 / (1.0 + exp(-param[i]));
    g = g + cfg.reg * s * (1.0 - s);
  }
  let mi = cfg.beta1 * m[i] + (1.0 - cfg.beta1) * g;
  let vi = cfg.beta2 * v[i] + (1.0 - cfg.beta2) * g * g;
  m[i] = mi;
  v[i] = vi;
  let mh = mi / cfg.bc1;
  let vh = vi / cfg.bc2;
  var p = param[i] - cfg.lr * mh / (sqrt(vh) + cfg.eps);
  if ((cfg.mode & 1u) != 0u) {
    // scale floor (Splat.js minScale, 1e-4 x scene radius in log space). Below
    // this a gaussian is sub-pixel everywhere and contributes nothing, yet still
    // costs a sort slot; their note credits the floor with letting added
    // capacity turn into real sharpness (+0.84 dB on Truck).
    p = max(p, cfg.floor);
  }
  param[i] = p;
}
`
);

export {
  ADAM_WGSL,
};
