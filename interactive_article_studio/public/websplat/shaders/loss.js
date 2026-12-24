/* WebSplat — WGSL: L1 and SSIM loss, forward and adjoint.
 *
 * The SSIM kernel is separable and the window constants are baked into the
 * shader as a literal array, so the JS-side constants above the WGSL are part
 * of the shader definition rather than tunables.
 */

var WIN = 11;
var SIGMA = 1.5;
var C1 = 0.01 * 0.01;
var C2 = 0.03 * 0.03;
var C = (WIN - 1) / 2;
function gaussKernel() {
  const k = new Float32Array(WIN);
  let s = 0;
  for (let i = 0; i < WIN; i++) {
    k[i] = Math.exp(-((i - C) ** 2) / (2 * SIGMA * SIGMA));
    s += k[i];
  }
  for (let i = 0; i < WIN; i++) k[i] /= s;
  return k;
}
var LOSS_KERNEL = gaussKernel();
var KARR = `array<f32,${WIN}>(${[...LOSS_KERNEL].map((v) => v.toPrecision(9)).join(", ")})`;
var LPRELUDE = (
  /* wgsl */
  `

// ---- dispatch grid ------------------------------------------------------
// WebGPU caps a dispatch at 65535 workgroups PER DIMENSION. At 64 threads per
// group that is 4,194,240 elements in a 1D grid — and the tile-entry list (one
// entry per gaussian per tile it touches) passes that at roughly 233,000
// splats, long before any buffer runs out. The host therefore folds the grid
// into Y once it no longer fits in X, always using a full 65535-wide X row so
// the stride is a compile-time constant. When the grid does fit, gid.y is 0
// and this is exactly gid.x, so the 1D path is unchanged.
const DISPATCH_SPAN_X : u32 = 4194240u;   // 65535 * 64
fn lin(gid : vec3<u32>) -> u32 { return gid.y * DISPATCH_SPAN_X + gid.x; }

const WIN : i32 = ${WIN};
const C   : i32 = ${C};
const C1  : f32 = ${C1};
const C2  : f32 = ${C2};

struct LCfg { W:u32, H:u32, N:u32, chan:u32, lambda:f32, wl1:f32, pad0:u32, pad1:u32 };

fn kern(i: i32) -> f32 { var K = ${KARR}; return K[i]; }
fn reflect(i: i32, n: i32) -> i32 { var j = i; if (j < 0) { j = -j; } if (j >= n) { j = 2*n - 2 - j; } return j; }
`
);
var LOSS_L1_WGSL = LPRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       pred : array<f32>;
@group(0) @binding(1) var<storage, read>       gt   : array<f32>;
@group(0) @binding(2) var<storage, read_write> dL   : array<f32>;
@group(0) @binding(3) var<uniform>             cfg  : LCfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = lin(gid);
  if (i >= cfg.N) { return; }
  for (var c = 0u; c < 3u; c++) {
    let d = pred[3u*i+c] - gt[3u*i+c];
    dL[3u*i+c] = cfg.wl1 * sign(d);
  }
}
`;
var LOSS_FWD_WGSL = LPRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       pred  : array<f32>;
@group(0) @binding(1) var<storage, read>       gt    : array<f32>;
@group(0) @binding(2) var<storage, read_write> dMux  : array<f32>;
@group(0) @binding(3) var<storage, read_write> dMuxx : array<f32>;
@group(0) @binding(4) var<storage, read_write> dMuxy : array<f32>;
@group(0) @binding(5) var<uniform>             cfg   : LCfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = lin(gid);
  if (idx >= cfg.N) { return; }
  let W = i32(cfg.W); let H = i32(cfg.H); let c = cfg.chan;
  let px = i32(idx % cfg.W); let py = i32(idx / cfg.W);
  let invN = 1.0 / f32(cfg.N);

  var mux=0.0; var muy=0.0; var muxx=0.0; var muyy=0.0; var muxy=0.0;
  for (var ky = 0; ky < WIN; ky++) {
    let sy = reflect(py + ky - C, H); let wy = kern(ky);
    for (var kx = 0; kx < WIN; kx++) {
      let sx = reflect(px + kx - C, W); let w = wy * kern(kx);
      let s = u32(sy*W + sx);
      let xi = pred[3u*s + c]; let yi = gt[3u*s + c];
      mux += w*xi; muy += w*yi; muxx += w*xi*xi; muyy += w*yi*yi; muxy += w*xi*yi;
    }
  }
  // clamp variances to >=0 (f32 cancellation guard; no-op on healthy data)
  let sxx = max(0.0, muxx - mux*mux); let syy = max(0.0, muyy - muy*muy); let sxy = muxy - mux*muy;
  let a1 = 2.0*mux*muy + C1; let a2 = 2.0*sxy + C2;
  let b1 = mux*mux + muy*muy + C1; let b2 = sxx + syy + C2;
  let b1b2sq = b1*b1*b2*b2;
  let da1 = 2.0*muy; let da2 = -2.0*muy; let db1 = 2.0*mux; let db2 = -2.0*mux;
  dMux[idx]  = invN * ( ((da1*a2 + a1*da2)*(b1*b2) - (a1*a2)*(db1*b2 + b1*db2)) / b1b2sq );
  dMuxy[idx] = invN * ( (a1*2.0)*(b1*b2) ) / b1b2sq;
  dMuxx[idx] = invN * ( -(a1*a2)*(b1*1.0) ) / b1b2sq;
}
`;
var LOSS_ADJOINT_WGSL = LPRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       pred  : array<f32>;
@group(0) @binding(1) var<storage, read>       gt    : array<f32>;
@group(0) @binding(2) var<storage, read>       dMux  : array<f32>;
@group(0) @binding(3) var<storage, read>       dMuxx : array<f32>;
@group(0) @binding(4) var<storage, read>       dMuxy : array<f32>;
@group(0) @binding(5) var<storage, read_write> dL    : array<f32>;
@group(0) @binding(6) var<uniform>             cfg   : LCfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = lin(gid);
  if (idx >= cfg.N) { return; }
  let W = i32(cfg.W); let H = i32(cfg.H); let c = cfg.chan;
  let px = i32(idx % cfg.W); let py = i32(idx / cfg.W);

  // reflect pre-image of this pixel (interior \u2192 just itself; near an edge, its
  // mirror index folds back in). At most 3 per axis.
  var mxA : array<i32,3>; var nx = 1; mxA[0] = px;
  if (px >= 1 && px <= C) { mxA[nx] = -px; nx = nx + 1; }
  if (px >= W-1-C && px <= W-2) { mxA[nx] = 2*W-2-px; nx = nx + 1; }
  var myA : array<i32,3>; var ny = 1; myA[0] = py;
  if (py >= 1 && py <= C) { myA[ny] = -py; ny = ny + 1; }
  if (py >= H-1-C && py <= H-2) { myA[ny] = 2*H-2-py; ny = ny + 1; }

  var gMux = 0.0; var gMuxx = 0.0; var gMuxy = 0.0;
  for (var a = 0; a < nx; a = a + 1) {
    let mx = mxA[a];
    for (var b = 0; b < ny; b = b + 1) {
      let my = myA[b];
      for (var ky = 0; ky < WIN; ky = ky + 1) {
        let sy = my - ky + C; if (sy < 0 || sy >= H) { continue; }
        let wy = kern(ky);
        for (var kx = 0; kx < WIN; kx = kx + 1) {
          let sx = mx - kx + C; if (sx < 0 || sx >= W) { continue; }
          let w = wy * kern(kx);
          let s = u32(sy*W + sx);
          gMux  = gMux  + dMux[s]  * w;
          gMuxx = gMuxx + dMuxx[s] * w;
          gMuxy = gMuxy + dMuxy[s] * w;
        }
      }
    }
  }
  let x = pred[3u*idx + c]; let y = gt[3u*idx + c];
  let gradChan = -(gMux + 2.0*x*gMuxx + y*gMuxy);
  dL[3u*idx + c] += cfg.lambda * (gradChan / 3.0);
}
`;


export {
  LOSS_L1_WGSL,
  LOSS_FWD_WGSL,
  LOSS_ADJOINT_WGSL,
};
