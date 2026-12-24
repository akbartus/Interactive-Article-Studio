/* WebSplat — WGSL: GPU-resident training.
 *
 * Splits the packed gradient buffer into per-parameter buffers and accumulates
 * densification statistics on the device, so a training step needs no readback.
 */
import { GRAD_STRIDE } from './raster.js';

var RPRELUDE = (
  /* wgsl */
  `
const GS : u32 = ${GRAD_STRIDE}u;
struct RCfg { n:u32, first:u32, collect:u32, pad0:u32, invK:f32, pad1:f32, pad2:f32, pad3:f32 };

// WebGPU caps a dispatch at 65535 workgroups per dimension; past 65535*64 =
// 4,194,240 elements the host folds the grid into Y. gid.y is 0 whenever the
// grid fits in X, so this is just gid.x on the 1D path. See worker.js wgGrid().
const DISPATCH_SPAN_X : u32 = 4194240u;   // 65535 * 64
fn lin(gid : vec3<u32>) -> u32 { return gid.y * DISPATCH_SPAN_X + gid.x; }

`
);
var GRADSPLIT_WGSL = RPRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       grad : array<f32>;
@group(0) @binding(1) var<storage, read_write> gXyz : array<f32>;
@group(0) @binding(2) var<storage, read_write> gLog : array<f32>;
@group(0) @binding(3) var<storage, read_write> gQuat: array<f32>;
@group(0) @binding(4) var<storage, read_write> gCol : array<f32>;
@group(0) @binding(5) var<storage, read_write> gOp  : array<f32>;
@group(0) @binding(6) var<uniform>             cfg  : RCfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = lin(gid);
  if (i >= cfg.n) { return; }
  let b = i * GS;
  let s = cfg.invK;
  if (cfg.first == 1u) {
    gXyz[3u*i+0u] = grad[b+0u]*s; gXyz[3u*i+1u] = grad[b+1u]*s; gXyz[3u*i+2u] = grad[b+2u]*s;
    gLog[3u*i+0u] = grad[b+3u]*s; gLog[3u*i+1u] = grad[b+4u]*s; gLog[3u*i+2u] = grad[b+5u]*s;
    gQuat[4u*i+0u]= grad[b+6u]*s; gQuat[4u*i+1u]= grad[b+7u]*s; gQuat[4u*i+2u]= grad[b+8u]*s; gQuat[4u*i+3u]= grad[b+9u]*s;
    gCol[3u*i+0u] = grad[b+10u]*s; gCol[3u*i+1u] = grad[b+11u]*s; gCol[3u*i+2u] = grad[b+12u]*s;
    gOp[i]        = grad[b+13u]*s;
  } else {
    gXyz[3u*i+0u] += grad[b+0u]*s; gXyz[3u*i+1u] += grad[b+1u]*s; gXyz[3u*i+2u] += grad[b+2u]*s;
    gLog[3u*i+0u] += grad[b+3u]*s; gLog[3u*i+1u] += grad[b+4u]*s; gLog[3u*i+2u] += grad[b+5u]*s;
    gQuat[4u*i+0u]+= grad[b+6u]*s; gQuat[4u*i+1u]+= grad[b+7u]*s; gQuat[4u*i+2u]+= grad[b+8u]*s; gQuat[4u*i+3u]+= grad[b+9u]*s;
    gCol[3u*i+0u] += grad[b+10u]*s; gCol[3u*i+1u] += grad[b+11u]*s; gCol[3u*i+2u] += grad[b+12u]*s;
    gOp[i]        += grad[b+13u]*s;
  }
}
`;
var STATSACCUM_WGSL = RPRELUDE + /* wgsl */
`
@group(0) @binding(0) var<storage, read>       grad     : array<f32>;
@group(0) @binding(1) var<storage, read_write> accStats : array<f32>;
@group(0) @binding(2) var<uniform>             cfg      : RCfg;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = lin(gid);
  if (i >= cfg.n) { return; }
  if (cfg.collect == 0u) { return; }
  let b = i * GS;
  let gradScreen = grad[b+14u];
  let radius = grad[b+15u];
  if (radius > 0.0) {                       // seen
    accStats[3u*i+0u] += gradScreen;
    accStats[3u*i+1u] += 1.0;
    accStats[3u*i+2u] = max(accStats[3u*i+2u], radius);
  }
}
`;


export {
  GRADSPLIT_WGSL,
  STATSACCUM_WGSL,
};
