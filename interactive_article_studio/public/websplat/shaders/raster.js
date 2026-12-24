/* WebSplat — WGSL: projection, rasterisation, gradients.
 *
 * The per-Gaussian preprocess, the tiled forward rasteriser (plain and
 * shared-memory), the four backward variants, and the gradient projection that
 * turns screen-space gradients back into parameter gradients.
 *
 * The buffer strides and the `OFF` field map live here too, because they are
 * the contract between this file and the JS that binds the buffers: every
 * offset below is interpolated into the shader source, so the two cannot
 * drift apart.
 */

var PROJ_STRIDE = 64;
var GACC_STRIDE = 12;
var GRAD_STRIDE = 16;
var TILE = 16;
var OFF = {
  keep: 0,
  depth: 1,
  u: 2,
  v: 3,
  radius: 4,
  ca: 5,
  cb: 6,
  cc: 7,
  cr: 8,
  cg: 9,
  cbl: 10,
  opacity: 11,
  pcx: 12,
  pcy: 13,
  pcz: 14,
  T: 15,
  // 6 : the 2×3 projection-composed matrix
  c11: 21,
  c12: 22,
  c22: 23,
  cov: 24,
  // 6 : Σ_world unique entries
  Rg: 30,
  // 9 : rotation from the normalized quaternion
  s: 39,
  // 3 : exp(logScale)
  M: 42,
  // 9 : R_g · diag(s)
  qn: 51,
  // 4 : normalized quaternion (w,x,y,z)
  base: 55,
  // 3 : sigmoid(colorRaw) base colour (for SH backward)
  mask: 58
  // 3 : 1 where final colour is un-clamped, else 0
};
var SH_WGSL = (
  /* wgsl */
  `
fn shNumBasis(deg: u32) -> u32 { return (deg + 1u) * (deg + 1u); }
fn shBasisArr(x: f32, y: f32, z: f32) -> array<f32,16> {
  var b : array<f32,16>;
  b[0] = 0.28209479177387814;
  b[1] = -0.4886025119029199*y; b[2] = 0.4886025119029199*z; b[3] = -0.4886025119029199*x;
  let xx=x*x; let yy=y*y; let zz=z*z; let xy=x*y; let yz=y*z; let xz=x*z;
  b[4] = 1.0925484305920792*xy;
  b[5] = -1.0925484305920792*yz;
  b[6] = 0.31539156525252005*(2.0*zz - xx - yy);
  b[7] = -1.0925484305920792*xz;
  b[8] = 0.5462742152960396*(xx - yy);
  b[9]  = -0.5900435899266435*y*(3.0*xx - yy);
  b[10] = 2.890611442640554*xy*z;
  b[11] = -0.4570457994644658*y*(4.0*zz - xx - yy);
  b[12] = 0.3731763325901154*z*(2.0*zz - 3.0*xx - 3.0*yy);
  b[13] = -0.4570457994644658*x*(4.0*zz - xx - yy);
  b[14] = 1.445305721320277*z*(xx - yy);
  b[15] = -0.5900435899266435*x*(xx - 3.0*yy);
  return b;
}`
);
var GA = {
  u: 0,
  v: 1,
  ca: 2,
  cb: 3,
  cc: 4,
  cr: 5,
  cg: 6,
  cbl: 7,
  opacity: 8,
  screen: 9
};
var PRELUDE = (
  /* wgsl */
  `
const CULL_Z   : f32 = 0.2;
const MIN_POWER: f32 = -12.0;
const ALPHA_MAX: f32 = 0.99;
const DILATE   : f32 = 0.3;
const PROJ_STRIDE : u32 = ${PROJ_STRIDE}u;
const GACC_STRIDE : u32 = ${GACC_STRIDE}u;
const GRAD_STRIDE : u32 = ${GRAD_STRIDE}u;
const TILE : u32 = ${TILE}u;

fn sigmoid(x: f32) -> f32 { return 1.0 / (1.0 + exp(-x)); }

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


struct Cam {
  R : array<vec4<f32>, 3>,   // rows of R in .xyz
  t : vec4<f32>,             // translation in .xyz
  f : f32, cx : f32, cy : f32,
  W : u32, H : u32, N : u32, tilesX : u32, tilesY : u32,
  bg : vec4<f32>,            // background colour in .xyz, active SH degree in .w
  shcfg : vec4<f32>,         // .x = shRest/shGrad STORAGE stride (floats per
                             //      Gaussian; \u2265 active bands \u2014 resident mode
                             //      stores at the run's max degree so the layout
                             //      never changes when the warm-up bumps a band)
                             // .y = gradient weight written by gradproj (1 in
                             //      the readback path, 1/K when accumulating a
                             //      K-view resident batch on the device)
                             // .w = 1: fixed 3-sigma binning radius (original);
                             //      0: opacity-aware radius (1.2.4)
                             // .z = densification signal: 0 = reference 3DGS
                             //      (L2 norm of the per-view NET screen-space
                             //      gradient, in NDC units, threshold 2e-4);
                             //      1 = legacy (sum of per-pixel |gu|+|gv|,
                             //      pixel units)
};
`
);
var ATOMIC_ADD = (
  /* wgsl */
  `
fn atomicAddF32(buf: ptr<storage, array<atomic<u32>>, read_write>, idx: u32, v: f32) {
  var old = atomicLoad(&(*buf)[idx]);
  loop {
    let sum = bitcast<u32>(bitcast<f32>(old) + v);
    let res = atomicCompareExchangeWeak(&(*buf)[idx], old, sum);
    if (res.exchanged) { break; }
    old = res.old_value;
  }
}
`
);
var PREPROCESS_WGSL = PRELUDE + SH_WGSL + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       xyz        : array<f32>;
@group(0) @binding(1) var<storage, read>       quat       : array<f32>;
@group(0) @binding(2) var<storage, read>       logScale   : array<f32>;
@group(0) @binding(3) var<storage, read>       colorRaw   : array<f32>;
@group(0) @binding(4) var<storage, read>       opacityRaw : array<f32>;
@group(0) @binding(5) var<storage, read_write> proj       : array<f32>;
@group(0) @binding(6) var<uniform>             cam         : Cam;
@group(0) @binding(7) var<storage, read>       shRest     : array<f32>;   // SH degrees 1..3 (45/gaussian)

fn setP(g: u32, off: u32, val: f32) { proj[g * PROJ_STRIDE + off] = val; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = lin(gid);
  if (i >= cam.N) { return; }
  setP(i, ${OFF.keep}u, 0.0);

  let X = vec3<f32>(xyz[3u*i], xyz[3u*i+1u], xyz[3u*i+2u]);
  let R0 = cam.R[0].xyz; let R1 = cam.R[1].xyz; let R2 = cam.R[2].xyz;
  let pc = vec3<f32>(dot(R0, X) + cam.t.x, dot(R1, X) + cam.t.y, dot(R2, X) + cam.t.z);
  if (pc.z < CULL_Z) { return; }
  let invz = 1.0 / pc.z;
  let u = cam.f * pc.x * invz + cam.cx;
  let v = cam.f * pc.y * invz + cam.cy;

  // \u03A3_world from the normalized quaternion and exp(logScale)
  var qw = quat[4u*i]; var qx = quat[4u*i+1u]; var qy = quat[4u*i+2u]; var qz = quat[4u*i+3u];
  let qn = max(sqrt(qw*qw+qx*qx+qy*qy+qz*qz), 1e-20);
  qw /= qn; qx /= qn; qy /= qn; qz /= qn;
  let Rg = array<f32,9>(
    1.0-2.0*(qy*qy+qz*qz), 2.0*(qx*qy-qw*qz),     2.0*(qx*qz+qw*qy),
    2.0*(qx*qy+qw*qz),     1.0-2.0*(qx*qx+qz*qz), 2.0*(qy*qz-qw*qx),
    2.0*(qx*qz-qw*qy),     2.0*(qy*qz+qw*qx),     1.0-2.0*(qx*qx+qy*qy));
  let s = vec3<f32>(exp(logScale[3u*i]), exp(logScale[3u*i+1u]), exp(logScale[3u*i+2u]));
  let M = array<f32,9>(
    Rg[0]*s.x, Rg[1]*s.y, Rg[2]*s.z,
    Rg[3]*s.x, Rg[4]*s.y, Rg[5]*s.z,
    Rg[6]*s.x, Rg[7]*s.y, Rg[8]*s.z);
  let s11 = M[0]*M[0]+M[1]*M[1]+M[2]*M[2];
  let s12 = M[0]*M[3]+M[1]*M[4]+M[2]*M[5];
  let s13 = M[0]*M[6]+M[1]*M[7]+M[2]*M[8];
  let s22 = M[3]*M[3]+M[4]*M[4]+M[5]*M[5];
  let s23 = M[3]*M[6]+M[4]*M[7]+M[5]*M[8];
  let s33 = M[6]*M[6]+M[7]*M[7]+M[8]*M[8];

  // Jacobian J (2\xD73), then T = J\xB7R
  let invz2 = invz * invz;
  let J = array<f32,6>(cam.f*invz, 0.0, -cam.f*pc.x*invz2,
                       0.0, cam.f*invz, -cam.f*pc.y*invz2);
  let Rm = array<f32,9>(R0.x,R0.y,R0.z, R1.x,R1.y,R1.z, R2.x,R2.y,R2.z);
  var T = array<f32,6>();
  for (var r=0u; r<2u; r++) {
    for (var c=0u; c<3u; c++) {
      T[r*3u+c] = J[r*3u]*Rm[c] + J[r*3u+1u]*Rm[3u+c] + J[r*3u+2u]*Rm[6u+c];
    }
  }
  // \u03A32D = T \u03A3w T\u1D40  (via A = T \u03A3w)
  let Sw = array<f32,9>(s11,s12,s13, s12,s22,s23, s13,s23,s33);
  var A = array<f32,6>();
  for (var r=0u; r<2u; r++) {
    for (var c=0u; c<3u; c++) {
      A[r*3u+c] = T[r*3u]*Sw[c] + T[r*3u+1u]*Sw[3u+c] + T[r*3u+2u]*Sw[6u+c];
    }
  }
  var c11 = A[0]*T[0]+A[1]*T[1]+A[2]*T[2];
  var c12 = A[0]*T[3]+A[1]*T[4]+A[2]*T[5];
  var c22 = A[3]*T[3]+A[4]*T[4]+A[5]*T[5];
  c11 += DILATE; c22 += DILATE;

  let det = c11*c22 - c12*c12;
  if (det <= 1e-9) { return; }
  let invDet = 1.0/det;
  let ca = c22*invDet; let cb = -c12*invDet; let cc = c11*invDet;

  let mid = 0.5*(c11+c22);
  let disc = sqrt(max(0.0001, mid*mid - det));
  let lambda = mid + disc;
  /* Opacity-aware bounding radius (from Splat.js).
   *
   * The rasteriser skips any pixel whose alpha = opa * exp(power) falls below
   * 1/255, so there is no point binning a gaussian into tiles where it cannot
   * clear that. The fixed 3-sigma footprint the reference uses is only right
   * for an opaque splat: with power = -0.5 * d^2 the cut is at
   *     d^2 = 2 * ln(255 * opa)
   * which is 3 sigma at opa >= 0.35 and shrinks below it — at opa 0.1 the
   * footprint is 72% of the area, at 0.02 it is 36%. Splats initialise at
   * 0.1 and the low-opacity population is large for most of a run, and each
   * tile entry a faint splat is binned into costs a sort slot and a conic
   * evaluation in forward AND backward, all thrown away at the alpha test.
   *
   * Exact at the threshold: any pixel this excludes would have been skipped
   * anyway, so the image is bit-identical. The 4.5 cap is the reference's own
   * 3 sigma, kept so opaque splats bin exactly as before. */
  let opaForRadius = sigmoid(opacityRaw[i]);
  // shcfg.w = 1 -> the original fixed 3-sigma footprint (eMax 4.5 regardless
  // of opacity); 0 -> opacity-aware. The original is the default recipe.
  let eMax = select(min(4.5, log(max(255.0 * opaForRadius, 1.0001))), 4.5, cam.shcfg.w > 0.5);
  let radius = ceil(sqrt(2.0 * eMax) * sqrt(lambda));
  if (radius <= 0.0) { return; }

  setP(i, ${OFF.keep}u, 1.0);
  setP(i, ${OFF.depth}u, pc.z);
  setP(i, ${OFF.u}u, u); setP(i, ${OFF.v}u, v); setP(i, ${OFF.radius}u, radius);
  setP(i, ${OFF.ca}u, ca); setP(i, ${OFF.cb}u, cb); setP(i, ${OFF.cc}u, cc);
  // view-dependent colour: base = sigmoid(colorRaw); add SH degrees 1..activeDeg.
  // dir_world = normalize(R\u1D40\xB7pc) = normalize(worldpos \u2212 camCenter). (R0/R1/R2 above)
  let dir = normalize(pc.x*R0 + pc.y*R1 + pc.z*R2);
  let bsh = shBasisArr(dir.x, dir.y, dir.z);
  let deg = u32(cam.bg.w);
  let nb = shNumBasis(deg);
  let base = vec3<f32>(sigmoid(colorRaw[3u*i]), sigmoid(colorRaw[3u*i+1u]), sigmoid(colorRaw[3u*i+2u]));
  // shRest is PACKED: shcfg.x floats per Gaussian, not a fixed 45. In the
  // readback path that stride tracks the active degree ((nb-1)*3 \u2014 at degree 1
  // the per-step upload drops to a fifth of the full-degree size, and on a phone
  // that upload is the single largest transfer in the step). In resident mode the
  // buffer lives on the device at the run's MAX degree stride so the layout is
  // stable across SH warm-up; bands above the active degree are simply not read.
  let shStride = u32(cam.shcfg.x);
  var col = base;
  for (var k = 1u; k < nb; k++) {
    let o = i*shStride + (k-1u)*3u;
    col += bsh[k] * vec3<f32>(shRest[o], shRest[o+1u], shRest[o+2u]);
  }
  // Clamp at 0 ONLY (3DGS reference: max(c,0)). A channel may exceed 1 during
  // optimization; the loss pulls it back. Clamping to [0,1] and masking the
  // gradient at BOTH ends froze learning exactly on specular highlights.
  let colc = max(col, vec3<f32>(0.0));
  setP(i, ${OFF.cr}u, colc.x); setP(i, ${OFF.cg}u, colc.y); setP(i, ${OFF.cbl}u, colc.z);
  setP(i, ${OFF.base}u, base.x); setP(i, ${OFF.base}u+1u, base.y); setP(i, ${OFF.base}u+2u, base.z);
  setP(i, ${OFF.mask}u,   select(0.0, 1.0, col.x > 0.0));
  setP(i, ${OFF.mask}u+1u, select(0.0, 1.0, col.y > 0.0));
  setP(i, ${OFF.mask}u+2u, select(0.0, 1.0, col.z > 0.0));
  setP(i, ${OFF.opacity}u, sigmoid(opacityRaw[i]));
  setP(i, ${OFF.pcx}u, pc.x); setP(i, ${OFF.pcy}u, pc.y); setP(i, ${OFF.pcz}u, pc.z);
  for (var k=0u;k<6u;k++){ setP(i, ${OFF.T}u+k, T[k]); }
  setP(i, ${OFF.c11}u, c11); setP(i, ${OFF.c12}u, c12); setP(i, ${OFF.c22}u, c22);
  setP(i, ${OFF.cov}u+0u, s11); setP(i, ${OFF.cov}u+1u, s12); setP(i, ${OFF.cov}u+2u, s13);
  setP(i, ${OFF.cov}u+3u, s22); setP(i, ${OFF.cov}u+4u, s23); setP(i, ${OFF.cov}u+5u, s33);
  for (var k=0u;k<9u;k++){ setP(i, ${OFF.Rg}u+k, Rg[k]); }
  setP(i, ${OFF.s}u+0u, s.x); setP(i, ${OFF.s}u+1u, s.y); setP(i, ${OFF.s}u+2u, s.z);
  for (var k=0u;k<9u;k++){ setP(i, ${OFF.M}u+k, M[k]); }
  setP(i, ${OFF.qn}u+0u, qw); setP(i, ${OFF.qn}u+1u, qx); setP(i, ${OFF.qn}u+2u, qy); setP(i, ${OFF.qn}u+3u, qz);
}
`;
var FORWARD_WGSL = PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read_write> image     : array<f32>;
@group(0) @binding(5) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let px = gid.x; let py = gid.y;
  if (px >= cam.W || py >= cam.H) { return; }
  let pidx = py * cam.W + px;
  let tile = (py / TILE) * cam.tilesX + (px / TILE);
  let start = tileStart[tile]; let count = tileCount[tile];

  var T: f32 = 1.0;
  var C = vec3<f32>(0.0);
  let fx = f32(px); let fy = f32(py);

  for (var k: u32 = 0u; k < count; k++) {
    if (T < 1e-4) { break; }
    let i = sortedIds[start + k];
    let dx = P(i, ${OFF.u}u) - fx;
    let dy = P(i, ${OFF.v}u) - fy;
    let ca = P(i, ${OFF.ca}u); let cb = P(i, ${OFF.cb}u); let cc = P(i, ${OFF.cc}u);
    let power = -0.5 * (ca*dx*dx + 2.0*cb*dx*dy + cc*dy*dy);
    if (power > 0.0 || power < MIN_POWER) { continue; }
    let Gv = exp(power);
    var alpha = P(i, ${OFF.opacity}u) * Gv;
    if (alpha < 1.0/255.0) { continue; }
    alpha = min(alpha, ALPHA_MAX);
    let w = T * alpha;
    C += w * vec3<f32>(P(i,${OFF.cr}u), P(i,${OFF.cg}u), P(i,${OFF.cbl}u));
    T *= (1.0 - alpha);
  }
  C += T * cam.bg.xyz;
  image[3u*pidx] = C.x; image[3u*pidx+1u] = C.y; image[3u*pidx+2u] = C.z;
}
`;
var FORWARD_SM_WGSL = PRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read_write> image     : array<f32>;
@group(0) @binding(5) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }

const BLK : u32 = 256u;
var<workgroup> sU  : array<f32,256>;
var<workgroup> sV  : array<f32,256>;
var<workgroup> sA  : array<f32,256>;
var<workgroup> sB  : array<f32,256>;
var<workgroup> sC  : array<f32,256>;
var<workgroup> sOp : array<f32,256>;
var<workgroup> sR  : array<f32,256>;
var<workgroup> sG  : array<f32,256>;
var<workgroup> sBl : array<f32,256>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>,
        @builtin(workgroup_id) wid: vec3<u32>,
        @builtin(local_invocation_index) lidx: u32) {
  let px = gid.x; let py = gid.y;
  let inb = (px < cam.W) && (py < cam.H);
  let tile = wid.y * cam.tilesX + wid.x;
  let start = tileStart[tile]; let count = tileCount[tile];
  let fx = f32(px); let fy = f32(py);
  var T: f32 = 1.0;
  var Ccol = vec3<f32>(0.0);
  var done = !inb;                                   // OOB threads skip compositing but still barrier
  let nBatch = (count + BLK - 1u) / BLK;
  for (var bt = 0u; bt < nBatch; bt++) {
    let base = bt * BLK;
    let gi = base + lidx;
    if (gi < count) {
      let id = sortedIds[start + gi];
      sU[lidx]=P(id,${OFF.u}u); sV[lidx]=P(id,${OFF.v}u);
      sA[lidx]=P(id,${OFF.ca}u); sB[lidx]=P(id,${OFF.cb}u); sC[lidx]=P(id,${OFF.cc}u);
      sOp[lidx]=P(id,${OFF.opacity}u);
      sR[lidx]=P(id,${OFF.cr}u); sG[lidx]=P(id,${OFF.cg}u); sBl[lidx]=P(id,${OFF.cbl}u);
    }
    workgroupBarrier();
    let bs = min(BLK, count - base);
    for (var j = 0u; j < bs; j++) {
      if (!done) {
        let dx = sU[j]-fx; let dy = sV[j]-fy;
        let power = -0.5 * (sA[j]*dx*dx + 2.0*sB[j]*dx*dy + sC[j]*dy*dy);
        if (power <= 0.0 && power >= MIN_POWER) {
          let Gv = exp(power);
          var alpha = sOp[j] * Gv;
          if (alpha >= 1.0/255.0) {
            alpha = min(alpha, ALPHA_MAX);
            let w = T * alpha;
            Ccol += w * vec3<f32>(sR[j], sG[j], sBl[j]);
            T *= (1.0 - alpha);
            if (T < 1e-4) { done = true; }
          }
        }
      }
    }
    workgroupBarrier();
  }
  if (inb) {
    Ccol += T * cam.bg.xyz;
    let pidx = py * cam.W + px;
    image[3u*pidx] = Ccol.x; image[3u*pidx+1u] = Ccol.y; image[3u*pidx+2u] = Ccol.z;
  }
}
`;
var BACKWARD_SM_WGSL = PRELUDE + ATOMIC_ADD + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read>       image     : array<f32>;
@group(0) @binding(5) var<storage, read>       dL_dimage : array<f32>;
@group(0) @binding(6) var<storage, read_write> gacc      : array<atomic<u32>>;
@group(0) @binding(7) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }
fn acc(i: u32, slot: u32, v: f32) { atomicAddF32(&gacc, i*GACC_STRIDE + slot, v); }

const BLK : u32 = 256u;
var<workgroup> sId : array<u32,256>;
var<workgroup> sU  : array<f32,256>;
var<workgroup> sV  : array<f32,256>;
var<workgroup> sA  : array<f32,256>;
var<workgroup> sB  : array<f32,256>;
var<workgroup> sC  : array<f32,256>;
var<workgroup> sOp : array<f32,256>;
var<workgroup> sR  : array<f32,256>;
var<workgroup> sG  : array<f32,256>;
var<workgroup> sBl : array<f32,256>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>,
        @builtin(workgroup_id) wid: vec3<u32>,
        @builtin(local_invocation_index) lidx: u32) {
  let px = gid.x; let py = gid.y;
  let inb = (px < cam.W) && (py < cam.H);
  let tile = wid.y * cam.tilesX + wid.x;
  let start = tileStart[tile]; let count = tileCount[tile];
  let fx = f32(px); let fy = f32(py);
  var pidx = 0u; var dLC = vec3<f32>(0.0); var Cfin = vec3<f32>(0.0);
  if (inb) {
    pidx = py * cam.W + px;
    dLC = vec3<f32>(dL_dimage[3u*pidx], dL_dimage[3u*pidx+1u], dL_dimage[3u*pidx+2u]);
    Cfin = vec3<f32>(image[3u*pidx], image[3u*pidx+1u], image[3u*pidx+2u]);
  }
  var T: f32 = 1.0;
  var Crun = vec3<f32>(0.0);
  var done = !inb;
  let nBatch = (count + BLK - 1u) / BLK;
  for (var bt = 0u; bt < nBatch; bt++) {
    let base = bt * BLK;
    let gi = base + lidx;
    if (gi < count) {
      let id = sortedIds[start + gi];
      sId[lidx]=id;
      sU[lidx]=P(id,${OFF.u}u); sV[lidx]=P(id,${OFF.v}u);
      sA[lidx]=P(id,${OFF.ca}u); sB[lidx]=P(id,${OFF.cb}u); sC[lidx]=P(id,${OFF.cc}u);
      sOp[lidx]=P(id,${OFF.opacity}u);
      sR[lidx]=P(id,${OFF.cr}u); sG[lidx]=P(id,${OFF.cg}u); sBl[lidx]=P(id,${OFF.cbl}u);
    }
    workgroupBarrier();
    let bs = min(BLK, count - base);
    for (var j = 0u; j < bs; j++) {
      if (!done) {
        let dx = sU[j]-fx; let dy = sV[j]-fy;
        let ca = sA[j]; let cb = sB[j]; let cc = sC[j];
        let power = -0.5 * (ca*dx*dx + 2.0*cb*dx*dy + cc*dy*dy);
        if (power <= 0.0 && power >= MIN_POWER) {
          let Gv = exp(power);
          let op = sOp[j];
          var alpha = op * Gv;
          if (alpha >= 1.0/255.0) {
            var clamped = false;
            if (alpha > ALPHA_MAX) { alpha = ALPHA_MAX; clamped = true; }
            let col = vec3<f32>(sR[j], sG[j], sBl[j]);
            let w = T * alpha;
            Crun += w * col;
            let accBehind = Cfin - Crun;
            let i = sId[j];
            acc(i, ${GA.cr}u, w*dLC.x); acc(i, ${GA.cg}u, w*dLC.y); acc(i, ${GA.cbl}u, w*dLC.z);
            let inv1a = 1.0/(1.0-alpha);
            var dL_dalpha = dot(dLC, T*col - accBehind*inv1a);
            if (clamped) { dL_dalpha = 0.0; }
            acc(i, ${GA.opacity}u, dL_dalpha * Gv);
            let dL_dpower = dL_dalpha * op * Gv;
            acc(i, ${GA.ca}u, dL_dpower * (-0.5*dx*dx));
            acc(i, ${GA.cb}u, dL_dpower * (-dx*dy));
            acc(i, ${GA.cc}u, dL_dpower * (-0.5*dy*dy));
            let gu = dL_dpower * (-(ca*dx + cb*dy));
            let gv = dL_dpower * (-(cb*dx + cc*dy));
            acc(i, ${GA.u}u, gu); acc(i, ${GA.v}u, gv);
            acc(i, ${GA.screen}u, abs(gu) + abs(gv));
            T *= (1.0 - alpha);
            if (T < 1e-4) { done = true; }
          }
        }
      }
    }
    workgroupBarrier();
  }
}
`;
var BACKWARD_WGSL = PRELUDE + ATOMIC_ADD + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read>       image     : array<f32>;   // C_final
@group(0) @binding(5) var<storage, read>       dL_dimage : array<f32>;
@group(0) @binding(6) var<storage, read_write> gacc      : array<atomic<u32>>;
@group(0) @binding(7) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }
fn acc(i: u32, slot: u32, v: f32) { atomicAddF32(&gacc, i*GACC_STRIDE + slot, v); }

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let px = gid.x; let py = gid.y;
  if (px >= cam.W || py >= cam.H) { return; }
  let pidx = py * cam.W + px;
  let tile = (py / TILE) * cam.tilesX + (px / TILE);
  let start = tileStart[tile]; let count = tileCount[tile];

  let dLC = vec3<f32>(dL_dimage[3u*pidx], dL_dimage[3u*pidx+1u], dL_dimage[3u*pidx+2u]);
  let Cfin = vec3<f32>(image[3u*pidx], image[3u*pidx+1u], image[3u*pidx+2u]);
  let fx = f32(px); let fy = f32(py);

  var T: f32 = 1.0;
  var Crun = vec3<f32>(0.0);

  for (var k: u32 = 0u; k < count; k++) {
    if (T < 1e-4) { break; }
    let i = sortedIds[start + k];
    let dx = P(i, ${OFF.u}u) - fx;
    let dy = P(i, ${OFF.v}u) - fy;
    let ca = P(i, ${OFF.ca}u); let cb = P(i, ${OFF.cb}u); let cc = P(i, ${OFF.cc}u);
    let power = -0.5 * (ca*dx*dx + 2.0*cb*dx*dy + cc*dy*dy);
    if (power > 0.0 || power < MIN_POWER) { continue; }
    let Gv = exp(power);
    let op = P(i, ${OFF.opacity}u);
    var alpha = op * Gv;
    if (alpha < 1.0/255.0) { continue; }
    var clamped = false;
    if (alpha > ALPHA_MAX) { alpha = ALPHA_MAX; clamped = true; }

    let col = vec3<f32>(P(i,${OFF.cr}u), P(i,${OFF.cg}u), P(i,${OFF.cbl}u));
    let w = T * alpha;                          // T here == Tt (before compositing i)
    Crun += w * col;
    let accBehind = Cfin - Crun;                // colour strictly behind i (incl. bg\xB7Tfinal)

    acc(i, ${GA.cr}u, w*dLC.x); acc(i, ${GA.cg}u, w*dLC.y); acc(i, ${GA.cbl}u, w*dLC.z);
    let inv1a = 1.0/(1.0-alpha);
    var dL_dalpha = dot(dLC, T*col - accBehind*inv1a);
    if (clamped) { dL_dalpha = 0.0; }
    acc(i, ${GA.opacity}u, dL_dalpha * Gv);

    let dL_dpower = dL_dalpha * op * Gv;
    acc(i, ${GA.ca}u, dL_dpower * (-0.5*dx*dx));
    acc(i, ${GA.cb}u, dL_dpower * (-dx*dy));
    acc(i, ${GA.cc}u, dL_dpower * (-0.5*dy*dy));
    let gu = dL_dpower * (-(ca*dx + cb*dy));
    let gv = dL_dpower * (-(cb*dx + cc*dy));
    acc(i, ${GA.u}u, gu); acc(i, ${GA.v}u, gv);
    acc(i, ${GA.screen}u, abs(gu) + abs(gv));   // densification signal (matches CPU)
    T *= (1.0 - alpha);
  }
}
`;
var BACKWARD_TILED_WGSL = PRELUDE + ATOMIC_ADD + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read>       image     : array<f32>;
@group(0) @binding(5) var<storage, read>       dL_dimage : array<f32>;
@group(0) @binding(6) var<storage, read_write> gacc      : array<atomic<u32>>;
@group(0) @binding(7) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }

const BLK : u32 = 128u;
const SGN : u32 = 1280u;                 // BLK * 10 grad slots
var<workgroup> sId : array<u32,128>;
var<workgroup> sU  : array<f32,128>;
var<workgroup> sV  : array<f32,128>;
var<workgroup> sA  : array<f32,128>;
var<workgroup> sB  : array<f32,128>;
var<workgroup> sC  : array<f32,128>;
var<workgroup> sOp : array<f32,128>;
var<workgroup> sR  : array<f32,128>;
var<workgroup> sG  : array<f32,128>;
var<workgroup> sBl : array<f32,128>;
var<workgroup> sGrad : array<atomic<u32>, 1280>;   // per-batch Gaussian grads (10 slots each)

fn sadd(idx: u32, v: f32) {
  var old = atomicLoad(&sGrad[idx]);
  loop {
    let s = bitcast<u32>(bitcast<f32>(old) + v);
    let r = atomicCompareExchangeWeak(&sGrad[idx], old, s);
    if (r.exchanged) { break; }
    old = r.old_value;
  }
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>,
        @builtin(workgroup_id) wid: vec3<u32>,
        @builtin(local_invocation_index) lidx: u32) {
  let px = gid.x; let py = gid.y;
  let inb = (px < cam.W) && (py < cam.H);
  let tile = wid.y * cam.tilesX + wid.x;
  let start = tileStart[tile]; let count = tileCount[tile];
  let fx = f32(px); let fy = f32(py);
  var pidx = 0u; var dLC = vec3<f32>(0.0); var Cfin = vec3<f32>(0.0);
  if (inb) {
    pidx = py * cam.W + px;
    dLC = vec3<f32>(dL_dimage[3u*pidx], dL_dimage[3u*pidx+1u], dL_dimage[3u*pidx+2u]);
    Cfin = vec3<f32>(image[3u*pidx], image[3u*pidx+1u], image[3u*pidx+2u]);
  }
  var T: f32 = 1.0;
  var Crun = vec3<f32>(0.0);
  var done = !inb;
  let nBatch = (count + BLK - 1u) / BLK;
  for (var bt = 0u; bt < nBatch; bt++) {
    let base = bt * BLK;
    // cooperative load of this batch's Gaussians (threads 0..127) + clear sGrad
    if (lidx < BLK) {
      let gi = base + lidx;
      if (gi < count) {
        let id = sortedIds[start + gi];
        sId[lidx]=id;
        sU[lidx]=P(id,${OFF.u}u); sV[lidx]=P(id,${OFF.v}u);
        sA[lidx]=P(id,${OFF.ca}u); sB[lidx]=P(id,${OFF.cb}u); sC[lidx]=P(id,${OFF.cc}u);
        sOp[lidx]=P(id,${OFF.opacity}u);
        sR[lidx]=P(id,${OFF.cr}u); sG[lidx]=P(id,${OFF.cg}u); sBl[lidx]=P(id,${OFF.cbl}u);
      }
    }
    for (var k = lidx; k < SGN; k += 256u) { atomicStore(&sGrad[k], 0u); }
    workgroupBarrier();
    let bs = min(BLK, count - base);
    for (var j = 0u; j < bs; j++) {
      if (!done) {
        let dx = sU[j]-fx; let dy = sV[j]-fy;
        let ca = sA[j]; let cb = sB[j]; let cc = sC[j];
        let power = -0.5 * (ca*dx*dx + 2.0*cb*dx*dy + cc*dy*dy);
        if (power <= 0.0 && power >= MIN_POWER) {
          let Gv = exp(power);
          let op = sOp[j];
          var alpha = op * Gv;
          if (alpha >= 1.0/255.0) {
            var clamped = false;
            if (alpha > ALPHA_MAX) { alpha = ALPHA_MAX; clamped = true; }
            let col = vec3<f32>(sR[j], sG[j], sBl[j]);
            let w = T * alpha;
            Crun += w * col;
            let accBehind = Cfin - Crun;
            let b10 = j * 10u;
            sadd(b10 + ${GA.cr}u, w*dLC.x); sadd(b10 + ${GA.cg}u, w*dLC.y); sadd(b10 + ${GA.cbl}u, w*dLC.z);
            let inv1a = 1.0/(1.0-alpha);
            var dL_dalpha = dot(dLC, T*col - accBehind*inv1a);
            if (clamped) { dL_dalpha = 0.0; }
            sadd(b10 + ${GA.opacity}u, dL_dalpha * Gv);
            let dL_dpower = dL_dalpha * op * Gv;
            sadd(b10 + ${GA.ca}u, dL_dpower * (-0.5*dx*dx));
            sadd(b10 + ${GA.cb}u, dL_dpower * (-dx*dy));
            sadd(b10 + ${GA.cc}u, dL_dpower * (-0.5*dy*dy));
            let gu = dL_dpower * (-(ca*dx + cb*dy));
            let gv = dL_dpower * (-(cb*dx + cc*dy));
            sadd(b10 + ${GA.u}u, gu); sadd(b10 + ${GA.v}u, gv);
            sadd(b10 + ${GA.screen}u, abs(gu) + abs(gv));
            T *= (1.0 - alpha);
            if (T < 1e-4) { done = true; }
          }
        }
      }
    }
    workgroupBarrier();
    // flush this batch's accumulated Gaussian grads to global (one atomic each)
    for (var k = lidx; k < SGN; k += 256u) {
      let j = k / 10u; let slot = k % 10u;
      if (j < bs) {
        let val = bitcast<f32>(atomicLoad(&sGrad[k]));
        if (val != 0.0) { atomicAddF32(&gacc, sId[j]*GACC_STRIDE + slot, val); }
      }
    }
    workgroupBarrier();
  }
}
`;
var BACKWARD_TILED_FP_WGSL = PRELUDE + ATOMIC_ADD + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj      : array<f32>;
@group(0) @binding(1) var<storage, read>       sortedIds : array<u32>;
@group(0) @binding(2) var<storage, read>       tileStart : array<u32>;
@group(0) @binding(3) var<storage, read>       tileCount : array<u32>;
@group(0) @binding(4) var<storage, read>       image     : array<f32>;
@group(0) @binding(5) var<storage, read>       dL_dimage : array<f32>;
@group(0) @binding(6) var<storage, read_write> gacc      : array<atomic<u32>>;
@group(0) @binding(7) var<uniform>             cam        : Cam;

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }

const BLK   : u32 = 128u;
const SGN   : u32 = 1280u;
const SCALE : f32 = 16777216.0;          // 2^24 fixed-point scale
var<workgroup> sId : array<u32,128>;
var<workgroup> sU  : array<f32,128>;
var<workgroup> sV  : array<f32,128>;
var<workgroup> sA  : array<f32,128>;
var<workgroup> sB  : array<f32,128>;
var<workgroup> sC  : array<f32,128>;
var<workgroup> sOp : array<f32,128>;
var<workgroup> sR  : array<f32,128>;
var<workgroup> sG  : array<f32,128>;
var<workgroup> sBl : array<f32,128>;
var<workgroup> sGrad : array<atomic<i32>, 1280>;   // fixed-point per-batch grads

fn sadd(idx: u32, v: f32) { atomicAdd(&sGrad[idx], i32(round(v * SCALE))); }

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>,
        @builtin(workgroup_id) wid: vec3<u32>,
        @builtin(local_invocation_index) lidx: u32) {
  let px = gid.x; let py = gid.y;
  let inb = (px < cam.W) && (py < cam.H);
  let tile = wid.y * cam.tilesX + wid.x;
  let start = tileStart[tile]; let count = tileCount[tile];
  let fx = f32(px); let fy = f32(py);
  var pidx = 0u; var dLC = vec3<f32>(0.0); var Cfin = vec3<f32>(0.0);
  if (inb) {
    pidx = py * cam.W + px;
    dLC = vec3<f32>(dL_dimage[3u*pidx], dL_dimage[3u*pidx+1u], dL_dimage[3u*pidx+2u]);
    Cfin = vec3<f32>(image[3u*pidx], image[3u*pidx+1u], image[3u*pidx+2u]);
  }
  var T: f32 = 1.0;
  var Crun = vec3<f32>(0.0);
  var done = !inb;
  let nBatch = (count + BLK - 1u) / BLK;
  for (var bt = 0u; bt < nBatch; bt++) {
    let base = bt * BLK;
    if (lidx < BLK) {
      let gi = base + lidx;
      if (gi < count) {
        let id = sortedIds[start + gi];
        sId[lidx]=id;
        sU[lidx]=P(id,${OFF.u}u); sV[lidx]=P(id,${OFF.v}u);
        sA[lidx]=P(id,${OFF.ca}u); sB[lidx]=P(id,${OFF.cb}u); sC[lidx]=P(id,${OFF.cc}u);
        sOp[lidx]=P(id,${OFF.opacity}u);
        sR[lidx]=P(id,${OFF.cr}u); sG[lidx]=P(id,${OFF.cg}u); sBl[lidx]=P(id,${OFF.cbl}u);
      }
    }
    for (var k = lidx; k < SGN; k += 256u) { atomicStore(&sGrad[k], 0); }
    workgroupBarrier();
    let bs = min(BLK, count - base);
    for (var j = 0u; j < bs; j++) {
      if (!done) {
        let dx = sU[j]-fx; let dy = sV[j]-fy;
        let ca = sA[j]; let cb = sB[j]; let cc = sC[j];
        let power = -0.5 * (ca*dx*dx + 2.0*cb*dx*dy + cc*dy*dy);
        if (power <= 0.0 && power >= MIN_POWER) {
          let Gv = exp(power);
          let op = sOp[j];
          var alpha = op * Gv;
          if (alpha >= 1.0/255.0) {
            var clamped = false;
            if (alpha > ALPHA_MAX) { alpha = ALPHA_MAX; clamped = true; }
            let col = vec3<f32>(sR[j], sG[j], sBl[j]);
            let w = T * alpha;
            Crun += w * col;
            let accBehind = Cfin - Crun;
            let b10 = j * 10u;
            sadd(b10 + ${GA.cr}u, w*dLC.x); sadd(b10 + ${GA.cg}u, w*dLC.y); sadd(b10 + ${GA.cbl}u, w*dLC.z);
            let inv1a = 1.0/(1.0-alpha);
            var dL_dalpha = dot(dLC, T*col - accBehind*inv1a);
            if (clamped) { dL_dalpha = 0.0; }
            sadd(b10 + ${GA.opacity}u, dL_dalpha * Gv);
            let dL_dpower = dL_dalpha * op * Gv;
            sadd(b10 + ${GA.ca}u, dL_dpower * (-0.5*dx*dx));
            sadd(b10 + ${GA.cb}u, dL_dpower * (-dx*dy));
            sadd(b10 + ${GA.cc}u, dL_dpower * (-0.5*dy*dy));
            let gu = dL_dpower * (-(ca*dx + cb*dy));
            let gv = dL_dpower * (-(cb*dx + cc*dy));
            sadd(b10 + ${GA.u}u, gu); sadd(b10 + ${GA.v}u, gv);
            sadd(b10 + ${GA.screen}u, abs(gu) + abs(gv));
            T *= (1.0 - alpha);
            if (T < 1e-4) { done = true; }
          }
        }
      }
    }
    workgroupBarrier();
    for (var k = lidx; k < SGN; k += 256u) {
      let j = k / 10u; let slot = k % 10u;
      if (j < bs) {
        let val = f32(atomicLoad(&sGrad[k])) / SCALE;
        if (val != 0.0) { atomicAddF32(&gacc, sId[j]*GACC_STRIDE + slot, val); }
      }
    }
    workgroupBarrier();
  }
}
`;
var GRADPROJ_WGSL = PRELUDE + SH_WGSL + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       proj  : array<f32>;
@group(0) @binding(1) var<storage, read>       gacc  : array<f32>;   // read the f32 bits
@group(0) @binding(2) var<storage, read>       quat  : array<f32>;
@group(0) @binding(3) var<storage, read_write> grad  : array<f32>;
@group(0) @binding(4) var<uniform>             cam    : Cam;
@group(0) @binding(5) var<storage, read_write> shGrad : array<f32>;   // dL/dshRest (45/gaussian)

fn P(g: u32, off: u32) -> f32 { return proj[g * PROJ_STRIDE + off]; }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = lin(gid);
  if (i >= cam.N) { return; }
  let gb = i * GRAD_STRIDE;
  for (var k=0u;k<GRAD_STRIDE;k++){ grad[gb+k] = 0.0; }

  // \u2500\u2500 SH gradient buffer \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  // shGrad is a persistent device buffer. It is cleared by the HOST with
  // clearBuffer before this pass runs (every view in the readback path; only the
  // FIRST view of a batch in resident mode), and this shader ACCUMULATES into it
  // scaled by cam.shcfg.y \u2014 the on-device equivalent of the trainer summing the
  // K per-view gradients and dividing by K. The historical bug still applies in
  // spirit: a frustum-culled Gaussian must contribute exactly zero, which the
  // host-side clear guarantees (this shader early-outs below and never touches
  // its record, which the clear has already zeroed).
  //
  // Packing: shcfg.x floats per Gaussian \u2014 (nb-1)*3 in the readback path (5x
  // less traffic at degree 1 than a fixed 45), the run's max-degree stride in
  // resident mode (stable layout across SH warm-up; no traffic either way).
  let deg = u32(cam.bg.w);
  let nb = shNumBasis(deg);
  let shStride = u32(cam.shcfg.x);
  let shW = cam.shcfg.y;

  if (P(i, ${OFF.keep}u) < 0.5) { return; }
  grad[gb+15u] = P(i, ${OFF.radius}u);          // pass radius through for densify prune

  let ab = i * GACC_STRIDE;
  let g_u = gacc[ab+${GA.u}u]; let g_v = gacc[ab+${GA.v}u];
  let g_ca = gacc[ab+${GA.ca}u]; let g_cb = gacc[ab+${GA.cb}u]; let g_cc = gacc[ab+${GA.cc}u];
  let g_col = vec3<f32>(gacc[ab+${GA.cr}u], gacc[ab+${GA.cg}u], gacc[ab+${GA.cbl}u]);
  let g_op = gacc[ab+${GA.opacity}u];
  /* Densification signal.
   *
   * The reference (Kerbl et al. 2023, viewspace_point_tensor.grad) uses the
   * L2 NORM of the per-view NET gradient of the projected mean — pixel
   * contributions summed first, then measured. That is g_u, g_v here.
   *
   * The legacy signal summed |gu| + |gv| PER PIXEL inside the raster loop.
   * The sum of absolutes is always >= the absolute sum, and it grows with the
   * number of pixels covered, so it rewards LARGE splats regardless of whether
   * they are wrong: a big, well-fitted wall gaussian whose per-pixel gradients
   * point every which way and cancel (net ~0, reference says leave it) scores
   * highly and gets split. That is the mechanism behind "splits outnumber
   * clones 17:1" in a 360 interior.
   *
   * Reference units: the gradient is w.r.t. NDC coordinates, so pixel-space
   * gu scales by W/2. Then the reference threshold, 2e-4, applies directly. */
  let g_screen = select(
    length(vec2<f32>(g_u, g_v)) * 0.5 * f32(cam.W),
    gacc[ab+${GA.screen}u],
    cam.shcfg.z > 0.5);
  grad[gb+14u] = g_screen;                      // gradScreen (densification magnitude)

  // colour: rgb = clamp(base + \u03A3_{k\u22651} b_k(dir)\xB7shRest_k). Backprop to colorRaw
  // (base = sigmoid) and to shRest, using the stored base+mask and recomputed dir.
  let R0 = cam.R[0].xyz; let R1 = cam.R[1].xyz; let R2 = cam.R[2].xyz;
  let pc = vec3<f32>(P(i,${OFF.pcx}u), P(i,${OFF.pcy}u), P(i,${OFF.pcz}u));
  let dir = normalize(pc.x*R0 + pc.y*R1 + pc.z*R2);
  let bsh = shBasisArr(dir.x, dir.y, dir.z);
  let gcv = array<f32,3>(g_col.x, g_col.y, g_col.z);
  for (var c = 0u; c < 3u; c++) {
    let mask = P(i, ${OFF.mask}u + c);
    let base = P(i, ${OFF.base}u + c);
    let gc = gcv[c] * mask;
    grad[gb+10u+c] = gc * base * (1.0 - base);            // dL/dcolorRaw (sigmoid')
    for (var k = 1u; k < nb; k++) {
      let o = i*shStride + (k-1u)*3u + c;
      shGrad[o] = shGrad[o] + shW * gc * bsh[k];           // dL/dshRest (packed, accumulated)
    }
  }
  let op = P(i, ${OFF.opacity}u);
  grad[gb+13u] = g_op * op*(1.0-op);

  // conic(a,b,c) \u2192 \u03A32D(c11,c12,c22)
  let c11 = P(i,${OFF.c11}u); let c12 = P(i,${OFF.c12}u); let c22 = P(i,${OFF.c22}u);
  let det = c11*c22 - c12*c12; let det2 = det*det;
  let dA_11 = -c22*c22/det2; let dA_12 = 2.0*c12*c22/det2; let dA_22 = -c12*c12/det2;
  let dB_11 = c12*c22/det2;  let dB_12 = -(c11*c22+c12*c12)/det2; let dB_22 = c12*c11/det2;
  let dC_11 = -c12*c12/det2; let dC_12 = 2.0*c11*c12/det2; let dC_22 = -c11*c11/det2;
  let g_c11 = g_ca*dA_11 + g_cb*dB_11 + g_cc*dC_11;
  let g_c12 = g_ca*dA_12 + g_cb*dB_12 + g_cc*dC_12;
  let g_c22 = g_ca*dA_22 + g_cb*dB_22 + g_cc*dC_22;

  // \u03A32D = T \u03A3w T\u1D40  \u2192 grads on \u03A3w and on T rows
  var T = array<f32,6>(); for (var k=0u;k<6u;k++){ T[k] = P(i, ${OFF.T}u+k); }
  var Sw = array<f32,9>();
  Sw[0]=P(i,${OFF.cov}u); Sw[1]=P(i,${OFF.cov}u+1u); Sw[2]=P(i,${OFF.cov}u+2u);
  Sw[3]=Sw[1]; Sw[4]=P(i,${OFF.cov}u+3u); Sw[5]=P(i,${OFF.cov}u+4u);
  Sw[6]=Sw[2]; Sw[7]=Sw[5]; Sw[8]=P(i,${OFF.cov}u+5u);
  let t0 = array<f32,3>(T[0],T[1],T[2]);
  let t1 = array<f32,3>(T[3],T[4],T[5]);
  var Swt0 = array<f32,3>(); var Swt1 = array<f32,3>();
  for (var a=0u;a<3u;a++){
    Swt0[a] = Sw[a*3u]*t0[0]+Sw[a*3u+1u]*t0[1]+Sw[a*3u+2u]*t0[2];
    Swt1[a] = Sw[a*3u]*t1[0]+Sw[a*3u+1u]*t1[1]+Sw[a*3u+2u]*t1[2];
  }
  var gSw = array<f32,9>();
  for (var a=0u;a<3u;a++){ for (var b=0u;b<3u;b++){
    gSw[a*3u+b] = g_c11*t0[a]*t0[b] + g_c12*t0[a]*t1[b] + g_c22*t1[a]*t1[b];
  }}
  var gT0 = array<f32,3>(); var gT1 = array<f32,3>();
  for (var a=0u;a<3u;a++){
    gT0[a] = g_c11*2.0*Swt0[a] + g_c12*Swt1[a];
    gT1[a] = g_c22*2.0*Swt1[a] + g_c12*Swt0[a];
  }
  // \u03A3w = M M\u1D40 \u2192 gM = (gSw+gSw\u1D40) M
  var M = array<f32,9>(); for (var k=0u;k<9u;k++){ M[k] = P(i, ${OFF.M}u+k); }
  var sym = array<f32,9>();
  for (var a=0u;a<3u;a++){ for (var b=0u;b<3u;b++){ sym[a*3u+b] = gSw[a*3u+b]+gSw[b*3u+a]; }}
  var gM = array<f32,9>();
  for (var a=0u;a<3u;a++){ for (var b=0u;b<3u;b++){
    gM[a*3u+b] = sym[a*3u]*M[b] + sym[a*3u+1u]*M[3u+b] + sym[a*3u+2u]*M[6u+b];
  }}
  // M = R_g diag(s) \u2192 grads on s and R_g
  var Rg = array<f32,9>(); for (var k=0u;k<9u;k++){ Rg[k] = P(i, ${OFF.Rg}u+k); }
  let s = vec3<f32>(P(i,${OFF.s}u), P(i,${OFF.s}u+1u), P(i,${OFF.s}u+2u));
  var g_s = vec3<f32>(0.0);
  var gRg = array<f32,9>();
  let sj = array<f32,3>(s.x, s.y, s.z);
  for (var a=0u;a<3u;a++){
    for (var j=0u;j<3u;j++){
      g_s[j] += gM[a*3u+j]*Rg[a*3u+j];
      gRg[a*3u+j] = gM[a*3u+j]*sj[j];
    }
  }
  grad[gb+3u] = g_s.x * s.x;  // logScale grads (s = exp(logScale))
  grad[gb+4u] = g_s.y * s.y;
  grad[gb+5u] = g_s.z * s.z;

  // R_g \u2192 quaternion, then chain through normalization
  let qw = P(i,${OFF.qn}u); let qx = P(i,${OFF.qn}u+1u); let qy = P(i,${OFF.qn}u+2u); let qz = P(i,${OFF.qn}u+3u);
  let g = gRg;
  var gqw = g[1]*(-2.0*qz) + g[2]*(2.0*qy) + g[3]*(2.0*qz) + g[5]*(-2.0*qx) + g[6]*(-2.0*qy) + g[7]*(2.0*qx);
  var gqx = g[1]*(2.0*qy) + g[2]*(2.0*qz) + g[3]*(2.0*qy) + g[4]*(-4.0*qx) + g[5]*(-2.0*qw) + g[6]*(2.0*qz) + g[7]*(2.0*qw) + g[8]*(-4.0*qx);
  var gqy = g[0]*(-4.0*qy) + g[1]*(2.0*qx) + g[2]*(2.0*qw) + g[3]*(2.0*qx) + g[5]*(2.0*qz) + g[6]*(-2.0*qw) + g[7]*(2.0*qz) + g[8]*(-4.0*qy);
  var gqz = g[0]*(-4.0*qz) + g[1]*(-2.0*qw) + g[2]*(2.0*qx) + g[3]*(2.0*qw) + g[4]*(-4.0*qz) + g[5]*(2.0*qy) + g[6]*(2.0*qx) + g[7]*(2.0*qy);
  let rw = quat[4u*i]; let rx = quat[4u*i+1u]; let ry = quat[4u*i+2u]; let rz = quat[4u*i+3u];
  let nrm = max(sqrt(rw*rw+rx*rx+ry*ry+rz*rz), 1e-20);
  let dotq = qw*gqw + qx*gqx + qy*gqy + qz*gqz;
  grad[gb+6u] = (gqw - dotq*qw)/nrm;
  grad[gb+7u] = (gqx - dotq*qx)/nrm;
  grad[gb+8u] = (gqy - dotq*qy)/nrm;
  grad[gb+9u] = (gqz - dotq*qz)/nrm;

  // screen mean (u,v) + Jacobian \u2192 camera point \u2192 world position grad
  let pcx = P(i,${OFF.pcx}u); let pcy = P(i,${OFF.pcy}u); let pcz = P(i,${OFF.pcz}u);
  let invz = 1.0/pcz; let invz2 = invz*invz; let invz3 = invz2*invz; let f = cam.f;
  let Rrows = array<vec3<f32>,3>(R0,R1,R2);   // R0/R1/R2 declared above (SH block)
  var gJ = array<f32,6>();
  for (var r=0u;r<2u;r++){
    var gTr = array<f32,3>();
    if (r==0u){ gTr = array<f32,3>(gT0[0],gT0[1],gT0[2]); } else { gTr = array<f32,3>(gT1[0],gT1[1],gT1[2]); }
    for (var k=0u;k<3u;k++){
      gJ[r*3u+k] = gTr[0]*Rrows[k].x + gTr[1]*Rrows[k].y + gTr[2]*Rrows[k].z;
    }
  }
  var gpx = gJ[2]*(-f*invz2);
  var gpy = gJ[5]*(-f*invz2);
  var gpz = gJ[0]*(-f*invz2) + gJ[2]*(2.0*f*pcx*invz3) + gJ[4]*(-f*invz2) + gJ[5]*(2.0*f*pcy*invz3);
  gpx += g_u * f*invz;   gpz += g_u * (-f*pcx*invz2);
  gpy += g_v * f*invz;   gpz += g_v * (-f*pcy*invz2);
  grad[gb+0u] = R0.x*gpx + R1.x*gpy + R2.x*gpz;
  grad[gb+1u] = R0.y*gpx + R1.y*gpy + R2.y*gpz;
  grad[gb+2u] = R0.z*gpx + R1.z*gpy + R2.z*gpz;
}
`;


export {
  PROJ_STRIDE,
  GACC_STRIDE,
  GRAD_STRIDE,
  TILE,
  OFF,
  PREPROCESS_WGSL,
  FORWARD_WGSL,
  FORWARD_SM_WGSL,
  BACKWARD_WGSL,
  BACKWARD_SM_WGSL,
  BACKWARD_TILED_WGSL,
  BACKWARD_TILED_FP_WGSL,
  GRADPROJ_WGSL,
};
