/* The preview renderer and the training worker draw from ONE set of shader
 * sources. Until 1.2.3 main.js carried its own 1,200-line copy, which had
 * quietly fallen behind: it never got 1.1.1's folded dispatch grid, so the
 * free-orbit view still hit the 65,535-workgroup wall at ~233,000 splats and
 * froze while training carried on. Two copies of a kernel is one copy that is
 * wrong; this is the other one, deleted. */
import { PROJ_STRIDE, TILE, PREPROCESS_WGSL, FORWARD_WGSL } from '../shaders/raster.js';
import {
  SORT_BLK, SORT_WG, RADIX, RADIX_PASSES,
  SORT_COUNT_WGSL, SCAN_BLOCKSUM_WGSL, SCAN_BLOCKBASE_WGSL, SCAN_FINALIZE_WGSL,
  SORT_SCATTER_WGSL, RADIX_HIST_WGSL, RADIX_COLSCAN_WGSL, RADIX_BLOCKBASE_WGSL,
  RADIX_SCATTER_WGSL, TILE_INIT_WGSL, TILE_RANGES_WGSL,
} from '../shaders/sort.js';
var storageUsage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;

/* Same fold as js/worker.js: WebGPU allows 65,535 workgroups per dimension,
 * so past 4,194,240 elements the grid wraps into Y. Kernels reassemble the
 * index with lin(gid); below the cap gid.y is 0 and nothing changes. */
const MAX_WG_PER_DIM = 65535;
function wgGrid(count, wg = 64) {
  const groups = Math.ceil(Math.max(0, count) / wg);
  if (groups <= MAX_WG_PER_DIM) return [Math.max(1, groups), 1];
  const y = Math.ceil(groups / MAX_WG_PER_DIM);
  if (y > MAX_WG_PER_DIM) throw new Error(`dispatch of ${count} elements is beyond a 2D grid`);
  return [MAX_WG_PER_DIM, y];
}
// src/core/gsmath.js
var sigmoid = (z) => 1 / (1 + Math.exp(-z));
var logit = (x) => Math.log(x / (1 - x));
function quatToR(w, x, y, z) {
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - w * z),
    2 * (x * z + w * y),
    2 * (x * y + w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z - w * x),
    2 * (x * z - w * y),
    2 * (y * z + w * x),
    1 - 2 * (x * x + y * y)
  ];
}
function covariance3D(q4, logScale3) {
  let [w, x, y, z] = q4;
  const n = Math.hypot(w, x, y, z) || 1;
  w /= n;
  x /= n;
  y /= n;
  z /= n;
  const R = quatToR(w, x, y, z);
  const s = [Math.exp(logScale3[0]), Math.exp(logScale3[1]), Math.exp(logScale3[2])];
  const M = [
    R[0] * s[0],
    R[1] * s[1],
    R[2] * s[2],
    R[3] * s[0],
    R[4] * s[1],
    R[5] * s[2],
    R[6] * s[0],
    R[7] * s[1],
    R[8] * s[2]
  ];
  const s11 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2];
  const s12 = M[0] * M[3] + M[1] * M[4] + M[2] * M[5];
  const s13 = M[0] * M[6] + M[1] * M[7] + M[2] * M[8];
  const s22 = M[3] * M[3] + M[4] * M[4] + M[5] * M[5];
  const s23 = M[3] * M[6] + M[4] * M[7] + M[5] * M[8];
  const s33 = M[6] * M[6] + M[7] * M[7] + M[8] * M[8];
  return { cov: [s11, s12, s13, s22, s23, s33], R, s, M, qn: [w, x, y, z], norm: n };
}
function worldToCam(R, t, X) {
  return [
    R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0],
    R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1],
    R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]
  ];
}
function matTVec(R, v) {
  return [
    R[0] * v[0] + R[3] * v[1] + R[6] * v[2],
    R[1] * v[0] + R[4] * v[1] + R[7] * v[2],
    R[2] * v[0] + R[5] * v[1] + R[8] * v[2]
  ];
}
function camCenter(R, t) {
  return matTVec(R, [-t[0], -t[1], -t[2]]);
}

// src/core/gaussian_model.js
var clamp = (x, a, b) => Math.min(b, Math.max(a, x));
var GaussianModel = class {
  constructor() {
    this.count = 0;
    this.xyz = new Float32Array(0);
    this.logScale = new Float32Array(0);
    this.quat = new Float32Array(0);
    this.colorRaw = new Float32Array(0);
    this.shRest = new Float32Array(0);
    this.opacityRaw = new Float32Array(0);
    this.wantBackward = true;
    this.gradAccum = new Float32Array(0);
    this.gradDenom = new Float32Array(0);
    this.maxRadius = new Float32Array(0);
  }
  _alloc(n) {
    this.count = n;
    this.xyz = new Float32Array(3 * n);
    this.logScale = new Float32Array(3 * n);
    this.quat = new Float32Array(4 * n);
    this.colorRaw = new Float32Array(3 * n);
    this.shRest = new Float32Array(45 * n);
    this.opacityRaw = new Float32Array(n);
    this.gradAccum = new Float32Array(n);
    this.gradDenom = new Float32Array(n);
    this.maxRadius = new Float32Array(n);
  }
  // points: Float32Array(3P) or [[x,y,z],...]; colors: Float32Array(3P) in [0,1]
  // (optional). Scales are seeded from the mean distance to the 3 nearest
  // neighbours so the initial blobs roughly tile the point cloud.
  initFromPoints(points, colors = null, opts = {}) {
    const pts = ArrayBuffer.isView(points) ? points : Float32Array.from(points.flat());
    const P = pts.length / 3;
    this._alloc(P);
    this.xyz.set(pts);
    const initOpacity = opts.opacity ?? 0.1;
    const or = logit(clamp(initOpacity, 1e-3, 1 - 1e-3));
    const dists = nearestNeighborDist(pts, P);
    for (let i = 0; i < P; i++) {
      const s = Math.log(Math.max(1e-4, dists[i] * (opts.scaleMul ?? 1)));
      this.logScale[3 * i] = s;
      this.logScale[3 * i + 1] = s;
      this.logScale[3 * i + 2] = s;
      this.quat[4 * i] = 1;
      let r = 0.5, g = 0.5, b = 0.5;
      if (colors) {
        r = colors[3 * i];
        g = colors[3 * i + 1];
        b = colors[3 * i + 2];
      }
      this.colorRaw[3 * i] = logit(clamp(r, 1e-3, 1 - 1e-3));
      this.colorRaw[3 * i + 1] = logit(clamp(g, 1e-3, 1 - 1e-3));
      this.colorRaw[3 * i + 2] = logit(clamp(b, 1e-3, 1 - 1e-3));
      this.opacityRaw[i] = or;
    }
    return this;
  }
  params() {
    return {
      xyz: this.xyz,
      logScale: this.logScale,
      quat: this.quat,
      colorRaw: this.colorRaw,
      shRest: this.shRest,
      opacityRaw: this.opacityRaw
    };
  }
  // Append extra seed points after initFromPoints — used to give coverage to
  // regions the SfM cloud starves (floors, walls, background). Densification
  // can only clone/split EXISTING splats, so a region with zero seeds can never
  // gain detail no matter how large its photometric error is; a handful of
  // low-opacity seeds there is what lets the optimizer pull detail in. Points
  // that turn out to be wrong simply fade below the prune threshold and are
  // removed — the cost of a bad seed is one prune, the cost of a missing seed
  // is a hole (or a giant streak stretched to cover it) forever.
  // pts: Float32Array(3n); colors: Float32Array(3n) in [0,1] or null;
  // opts: { opacity=0.05, scale (world units, scalar or Float32Array(n)) }.
  appendPoints(pts, colors = null, opts = {}) {
    const n = pts.length / 3 | 0;
    if (!n) return this;
    const old = this.count, M = old + n;
    const grow = (a, per, fill) => {
      const b = new Float32Array(M * per);
      b.set(a);
      if (fill !== void 0) b.fill(fill, old * per);
      return b;
    };
    this.xyz = grow(this.xyz, 3);
    this.xyz.set(pts.subarray(0, n * 3), old * 3);
    this.logScale = grow(this.logScale, 3);
    this.quat = grow(this.quat, 4);
    this.colorRaw = grow(this.colorRaw, 3);
    this.shRest = grow(this.shRest, 45, 0);
    this.opacityRaw = grow(this.opacityRaw, 1);
    this.gradAccum = new Float32Array(M);
    this.gradDenom = new Float32Array(M);
    this.maxRadius = new Float32Array(M);
    const or = logit(clamp(opts.opacity ?? 0.05, 1e-3, 1 - 1e-3));
    const sc = opts.scale ?? 0.02;
    for (let i = 0; i < n; i++) {
      const j = old + i;
      const s = Math.log(Math.max(1e-4, typeof sc === "number" ? sc : sc[i]));
      this.logScale[3 * j] = s;
      this.logScale[3 * j + 1] = s;
      this.logScale[3 * j + 2] = s;
      this.quat[4 * j] = 1;
      let r = 0.5, g = 0.5, b = 0.5;
      if (colors) {
        r = colors[3 * i];
        g = colors[3 * i + 1];
        b = colors[3 * i + 2];
      }
      this.colorRaw[3 * j] = logit(clamp(r, 1e-3, 1 - 1e-3));
      this.colorRaw[3 * j + 1] = logit(clamp(g, 1e-3, 1 - 1e-3));
      this.colorRaw[3 * j + 2] = logit(clamp(b, 1e-3, 1 - 1e-3));
      this.opacityRaw[j] = or;
    }
    this.count = M;
    return this;
  }
  // accumulate densification statistics from a backward pass
  addDensifyStats(gradScreen, radius, seen) {
    for (let i = 0; i < this.count; i++) {
      if (seen && !seen[i]) continue;
      this.gradAccum[i] += gradScreen[i];
      this.gradDenom[i] += 1;
      if (radius && radius[i] > this.maxRadius[i]) this.maxRadius[i] = radius[i];
    }
  }
  resetDensifyStats() {
    this.gradAccum.fill(0);
    this.gradDenom.fill(0);
    this.maxRadius.fill(0);
  }
  // Build the new SoA from a list of records. kind:
  //   'keep'  copy as-is
  //   'clone' copy, jittered slightly, opacity rebalanced so the pair matches
  //           the original's opacity (no brightness jump)
  //   'split' copy, scale shrunk by 1.6, jittered, opacity rebalanced
  // remap.src[newIdx] = oldIdx lets the optimizer carry Adam moments over.
  _rebuild(records) {
    const M = records.length;
    const nx = new Float32Array(3 * M), nls = new Float32Array(3 * M), nq = new Float32Array(4 * M), nc = new Float32Array(3 * M), no = new Float32Array(M), nsr = new Float32Array(45 * M);
    const src = new Int32Array(M);
    for (let j = 0; j < M; j++) {
      const { i, kind, jitter, opacityRaw } = records[j];
      src[j] = i;
      nx.set(this.xyz.subarray(3 * i, 3 * i + 3), 3 * j);
      nls.set(this.logScale.subarray(3 * i, 3 * i + 3), 3 * j);
      nq.set(this.quat.subarray(4 * i, 4 * i + 4), 4 * j);
      nc.set(this.colorRaw.subarray(3 * i, 3 * i + 3), 3 * j);
      nsr.set(this.shRest.subarray(45 * i, 45 * i + 45), 45 * j);
      no[j] = opacityRaw !== void 0 ? opacityRaw : this.opacityRaw[i];
      if (kind === "split") for (let k = 0; k < 3; k++) nls[3 * j + k] -= Math.log(1.6);
      if (jitter) {
        nx[3 * j] += jitter[0];
        nx[3 * j + 1] += jitter[1];
        nx[3 * j + 2] += jitter[2];
      }
    }
    const oldCount = this.count;
    this.count = M;
    this.xyz = nx;
    this.logScale = nls;
    this.quat = nq;
    this.colorRaw = nc;
    this.shRest = nsr;
    this.opacityRaw = no;
    this.gradAccum = new Float32Array(M);
    this.gradDenom = new Float32Array(M);
    this.maxRadius = new Float32Array(M);
    return { oldCount, newCount: M, src };
  }
  // Adaptive density control. gradThresh on the accumulated screen gradient,
  // sceneExtent to decide clone (small) vs split (large). Returns a remap for
  // the optimizer, or null if nothing changed.
  densifyAndPrune(gradThresh, sceneExtent, opts = {}) {
    const minOpacity = opts.minOpacity ?? 0.05;
    const maxScreenRadius = opts.maxScreenRadius ?? Infinity;
    const maxWorldSize = opts.maxWorldSize ?? Infinity;
    const forceSplitSize = opts.forceSplitSize ?? Infinity;
    const percentDense = opts.percentDense ?? 0.01;
    const minDensifyFrac = opts.minDensifyFrac ?? 0;
    const splitThresh = percentDense * sceneExtent;
    const records = [];
    const avgGrad = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++)
      avgGrad[i] = this.gradDenom[i] > 0 ? this.gradAccum[i] / this.gradDenom[i] : 0;
    const eligible = [];
    for (let i = 0; i < this.count; i++) {
      if (sigmoid(this.opacityRaw[i]) < minOpacity) continue;
      if (this.maxRadius[i] > maxScreenRadius) continue;
      if (avgGrad[i] > 0) eligible.push(avgGrad[i]);
    }
    let effThresh = gradThresh;
    let p50 = 0, p90 = 0, p99 = 0;
    if (eligible.length) {
      const sorted = eligible.slice().sort((a, b) => a - b);
      const at = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)))];
      p50 = at(0.5);
      p90 = at(0.9);
      p99 = at(0.99);
      if (minDensifyFrac > 0) effThresh = Math.min(gradThresh, at(1 - minDensifyFrac));
    }
    const highGradOf = (i) => avgGrad[i] > effThresh && avgGrad[i] > 0;
    const rebalance = (orRaw) => {
      const o = sigmoid(orRaw);
      const half = 1 - Math.sqrt(1 - o);
      return logit(clamp(half, 1e-4, 1 - 1e-4));
    };
    let clones = 0, splits = 0, prunes = 0;
    for (let i = 0; i < this.count; i++) {
      const op = sigmoid(this.opacityRaw[i]);
      const maxScale = Math.max(
        Math.exp(this.logScale[3 * i]),
        Math.exp(this.logScale[3 * i + 1]),
        Math.exp(this.logScale[3 * i + 2])
      );
      if (op < minOpacity) {
        prunes++;
        continue;
      }
      const worldViol = maxScale > maxWorldSize;
      const screenViol = this.maxRadius[i] > maxScreenRadius;
      if (worldViol || screenViol) {
        if (maxScale > 2.5 * maxWorldSize || this.maxRadius[i] > 2.5 * maxScreenRadius) {
          prunes++;
          continue;
        }
        splits++;
        const orb = rebalance(this.opacityRaw[i]);
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        continue;
      }
      const highGrad = highGradOf(i);
      if (highGrad && maxScale > splitThresh) {
        splits++;
        const orb = rebalance(this.opacityRaw[i]);
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
      } else if (highGrad) {
        clones++;
        const orb = rebalance(this.opacityRaw[i]);
        const jit = sampleJitter(this, i, 0.3);
        records.push({ i, kind: "clone", jitter: [-jit[0], -jit[1], -jit[2]], opacityRaw: orb });
        records.push({ i, kind: "clone", jitter: jit, opacityRaw: orb });
      } else if (maxScale > forceSplitSize) {
        splits++;
        const orb = rebalance(this.opacityRaw[i]);
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
      } else {
        records.push({ i, kind: "keep" });
      }
    }
    let relocations = 0;
    if (opts.relocate !== false && prunes > 0) {
      const donors = [];
      for (let r = 0; r < records.length; r++) {
        const rec = records[r];
        if (rec.kind === "keep" && avgGrad[rec.i] > 0) donors.push(r);
      }
      donors.sort((a, b) => avgGrad[records[b].i] - avgGrad[records[a].i]);
      const T = Math.min(prunes, donors.length);
      for (let k = 0; k < T; k++) {
        const rec = records[donors[k]];
        const orb = rebalance(this.opacityRaw[rec.i]);
        const jit = sampleJitter(this, rec.i, 0.3);
        records[donors[k]] = { i: rec.i, kind: "clone", jitter: [-jit[0], -jit[1], -jit[2]], opacityRaw: orb };
        records.push({ i: rec.i, kind: "clone", jitter: jit, opacityRaw: orb });
        relocations++;
      }
    }
    this._lastDensifyStats = {
      before: this.count,
      clones,
      splits,
      prunes,
      relocations,
      effThresh,
      gradThresh,
      p50,
      p90,
      p99,
      after: this.count
    };
    if (!records.length) return null;
    const remap = this._rebuild(records);
    this._lastDensifyStats.after = this.count;
    return remap;
  }
  // reset all opacities to a small value (periodic, prevents floaters)
  resetOpacity(value = 0.05) {
    const or = logit(value);
    for (let i = 0; i < this.count; i++)
      if (this.opacityRaw[i] > or) this.opacityRaw[i] = or;
  }
  // rough scene extent = radius of the bounding sphere around the centroid
  sceneExtent() {
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < this.count; i++) {
      cx += this.xyz[3 * i];
      cy += this.xyz[3 * i + 1];
      cz += this.xyz[3 * i + 2];
    }
    cx /= this.count;
    cy /= this.count;
    cz /= this.count;
    let m = 0;
    for (let i = 0; i < this.count; i++) {
      const d = Math.hypot(this.xyz[3 * i] - cx, this.xyz[3 * i + 1] - cy, this.xyz[3 * i + 2] - cz);
      if (d > m) m = d;
    }
    return m || 1;
  }
};
function sampleJitter(model, i, mul = 1) {
  const s = [Math.exp(model.logScale[3 * i]) * mul, Math.exp(model.logScale[3 * i + 1]) * mul, Math.exp(model.logScale[3 * i + 2]) * mul];
  const g = () => {
    let u = Math.random() || 1e-9, v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return [g() * s[0], g() * s[1], g() * s[2]];
}
function nearestNeighborDist(pts, P) {
  const out = new Float32Array(P);
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
  for (let i = 0; i < P; i++) {
    const x = pts[3 * i], y = pts[3 * i + 1], z = pts[3 * i + 2];
    if (x < mnx) mnx = x;
    if (y < mny) mny = y;
    if (z < mnz) mnz = z;
    if (x > mxx) mxx = x;
    if (y > mxy) mxy = y;
    if (z > mxz) mxz = z;
  }
  const ext = Math.max(mxx - mnx, mxy - mny, mxz - mnz) || 1;
  const gridN = Math.max(1, Math.min(64, Math.round(Math.cbrt(P))));
  const cell = ext / gridN;
  const key = (x, y, z) => `${Math.floor((x - mnx) / cell)},${Math.floor((y - mny) / cell)},${Math.floor((z - mnz) / cell)}`;
  const grid = /* @__PURE__ */ new Map();
  for (let i = 0; i < P; i++) {
    const k = key(pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]);
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  }
  for (let i = 0; i < P; i++) {
    const x = pts[3 * i], y = pts[3 * i + 1], z = pts[3 * i + 2];
    const cx = Math.floor((x - mnx) / cell), cy = Math.floor((y - mny) / cell), cz = Math.floor((z - mnz) / cell);
    let d0 = Infinity, d1 = Infinity, d2 = Infinity;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
      if (!bucket) continue;
      for (const j of bucket) {
        if (j === i) continue;
        const dd = Math.hypot(pts[3 * j] - x, pts[3 * j + 1] - y, pts[3 * j + 2] - z);
        if (dd < d0) {
          d2 = d1;
          d1 = d0;
          d0 = dd;
        } else if (dd < d1) {
          d2 = d1;
          d1 = dd;
        } else if (dd < d2) {
          d2 = dd;
        }
      }
    }
    const vals = [d0, d1, d2].filter((v) => isFinite(v));
    out[i] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : cell;
    if (out[i] <= 0 || !isFinite(out[i])) out[i] = cell;
  }
  return out;
}

// src/core/sh.js
var SH_C0 = 0.28209479177387814;
var SH_C1 = 0.4886025119029199;
var SH_C2 = [1.0925484305920792, -1.0925484305920792, 0.31539156525252005, -1.0925484305920792, 0.5462742152960396];
var SH_C3 = [-0.5900435899266435, 2.890611442640554, -0.4570457994644658, 0.3731763325901154, -0.4570457994644658, 1.445305721320277, -0.5900435899266435];
var numBasis = (deg) => (deg + 1) * (deg + 1);
function shBasis(x, y, z, out) {
  const b = out || new Float64Array(16);
  b[0] = SH_C0;
  b[1] = -SH_C1 * y;
  b[2] = SH_C1 * z;
  b[3] = -SH_C1 * x;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, yz = y * z, xz = x * z;
  b[4] = SH_C2[0] * xy;
  b[5] = SH_C2[1] * yz;
  b[6] = SH_C2[2] * (2 * zz - xx - yy);
  b[7] = SH_C2[3] * xz;
  b[8] = SH_C2[4] * (xx - yy);
  b[9] = SH_C3[0] * y * (3 * xx - yy);
  b[10] = SH_C3[1] * xy * z;
  b[11] = SH_C3[2] * y * (4 * zz - xx - yy);
  b[12] = SH_C3[3] * z * (2 * zz - 3 * xx - 3 * yy);
  b[13] = SH_C3[4] * x * (4 * zz - xx - yy);
  b[14] = SH_C3[5] * z * (xx - yy);
  b[15] = SH_C3[6] * x * (xx - 3 * yy);
  return b;
}

// src/core/rasterizer_cpu.js
var CULL_Z = 0.2;
var MIN_POWER = -12;
var ALPHA_MAX = 0.99;
var DILATE = 0.3;
function renderForward(G, cam, bg = [0, 0, 0]) {
  const N = G.count;
  const { R, t, f, cx, cy, W, H } = cam;
  const P = {
    keep: new Uint8Array(N),
    depth: new Float32Array(N),
    u: new Float32Array(N),
    v: new Float32Array(N),
    ca: new Float32Array(N),
    cb: new Float32Array(N),
    cc: new Float32Array(N),
    // conic (inverse 2D cov)
    // saved intermediates for backward
    pcx: new Float32Array(N),
    pcy: new Float32Array(N),
    pcz: new Float32Array(N),
    c11: new Float32Array(N),
    c12: new Float32Array(N),
    c22: new Float32Array(N),
    covIdx: new Int32Array(N),
    radius: new Float32Array(N),
    color: new Float32Array(N * 3),
    base: new Float32Array(N * 3),
    // sigmoid(colorRaw) base colour (for backward)
    dir: new Float32Array(N * 3),
    // unit world-space view direction (for SH)
    cmask: new Float32Array(N * 3),
    // 1 where final colour is un-clamped, else 0
    opacity: new Float32Array(N)
  };
  const camC = camCenter(cam.R, cam.t);
  const shDeg = G.shRest && G.shRest.length >= 45 * N ? G.shDegree ?? 3 : 0;
  const shScratch = new Float64Array(16);
  const covStore = new Float32Array(N * 6);
  const Rcov = new Array(N);
  const Sscale = new Array(N);
  const Mmat = new Array(N);
  const QN = new Array(N);
  for (let i = 0; i < N; i++) {
    const X = [G.xyz[3 * i], G.xyz[3 * i + 1], G.xyz[3 * i + 2]];
    const pc = worldToCam(R, t, X);
    if (pc[2] < CULL_Z) continue;
    const z = pc[2], invz = 1 / z;
    const u = f * pc[0] * invz + cx;
    const v = f * pc[1] * invz + cy;
    const cd = covariance3D(
      [G.quat[4 * i], G.quat[4 * i + 1], G.quat[4 * i + 2], G.quat[4 * i + 3]],
      [G.logScale[3 * i], G.logScale[3 * i + 1], G.logScale[3 * i + 2]]
    );
    const cov = cd.cov;
    covStore.set(cov, i * 6);
    Rcov[i] = cd.R;
    Sscale[i] = cd.s;
    Mmat[i] = cd.M;
    QN[i] = cd.qn;
    const invz2 = invz * invz;
    const J = [
      f * invz,
      0,
      -f * pc[0] * invz2,
      0,
      f * invz,
      -f * pc[1] * invz2
    ];
    const T = new Float32Array(6);
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 3; c++)
        T[r * 3 + c] = J[r * 3 + 0] * R[c] + J[r * 3 + 1] * R[3 + c] + J[r * 3 + 2] * R[6 + c];
    const Sw = [cov[0], cov[1], cov[2], cov[1], cov[3], cov[4], cov[2], cov[4], cov[5]];
    const A = new Float32Array(6);
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 3; c++)
        A[r * 3 + c] = T[r * 3] * Sw[c] + T[r * 3 + 1] * Sw[3 + c] + T[r * 3 + 2] * Sw[6 + c];
    let c11 = A[0] * T[0] + A[1] * T[1] + A[2] * T[2];
    let c12 = A[0] * T[3] + A[1] * T[4] + A[2] * T[5];
    let c22 = A[3] * T[3] + A[4] * T[4] + A[5] * T[5];
    c11 += DILATE;
    c22 += DILATE;
    const det = c11 * c22 - c12 * c12;
    if (det <= 1e-9) continue;
    const invDet = 1 / det;
    const ca = c22 * invDet, cb = -c12 * invDet, cc = c11 * invDet;
    const mid = 0.5 * (c11 + c22);
    const disc = Math.sqrt(Math.max(1e-4, mid * mid - det));
    const lambda = mid + disc;
    // opacity-aware footprint — must match PREPROCESS_WGSL exactly, or the
    // CPU/GPU parity check diverges on which tiles a faint splat touches
    const eMax = G.fixedRadius ? 4.5 : Math.min(4.5, Math.log(Math.max(255 * sigmoid(G.opacityRaw[i]), 1.0001)));
    const radius = Math.ceil(Math.sqrt(2 * eMax) * Math.sqrt(lambda));
    if (radius <= 0) continue;
    P.keep[i] = 1;
    P.depth[i] = z;
    P.u[i] = u;
    P.v[i] = v;
    P.ca[i] = ca;
    P.cb[i] = cb;
    P.cc[i] = cc;
    P.pcx[i] = pc[0];
    P.pcy[i] = pc[1];
    P.pcz[i] = pc[2];
    P.c11[i] = c11;
    P.c12[i] = c12;
    P.c22[i] = c22;
    P.radius[i] = radius;
    let dx = X[0] - camC[0], dy = X[1] - camC[1], dz = X[2] - camC[2];
    const dn = Math.hypot(dx, dy, dz) || 1e-9;
    dx /= dn;
    dy /= dn;
    dz /= dn;
    P.dir[3 * i] = dx;
    P.dir[3 * i + 1] = dy;
    P.dir[3 * i + 2] = dz;
    const b = shBasis(dx, dy, dz, shScratch);
    const nb = numBasis(shDeg);
    for (let c = 0; c < 3; c++) {
      const base = sigmoid(G.colorRaw[3 * i + c]);
      P.base[3 * i + c] = base;
      let v2 = base;
      const sr = G.shRest;
      for (let k = 1; k < nb; k++) v2 += b[k] * sr[45 * i + (k - 1) * 3 + c];
      P.cmask[3 * i + c] = v2 > 0 ? 1 : 0;
      P.color[3 * i + c] = v2 < 0 ? 0 : v2;
    }
    P.opacity[i] = sigmoid(G.opacityRaw[i]);
    P.covIdx[i] = i;
    (P.T || (P.T = new Array(N)))[i] = T;
  }
  const order = [];
  for (let i = 0; i < N; i++) if (P.keep[i]) order.push(i);
  order.sort((a, b) => P.depth[a] - P.depth[b]);
  const image = new Float32Array(W * H * 3);
  const Tfinal = new Float32Array(W * H).fill(1);
  const contrib = G.wantBackward ? new Array(W * H) : null;
  for (const i of order) {
    const u = P.u[i], v = P.v[i], rad = P.radius[i];
    const ca = P.ca[i], cb = P.cb[i], cc = P.cc[i], op = P.opacity[i];
    const r = P.color[3 * i], g = P.color[3 * i + 1], b = P.color[3 * i + 2];
    const x0 = Math.max(0, Math.floor(u - rad)), x1 = Math.min(W - 1, Math.ceil(u + rad));
    const y0 = Math.max(0, Math.floor(v - rad)), y1 = Math.min(H - 1, Math.ceil(v + rad));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const pidx = py * W + px;
        const Tt = Tfinal[pidx];
        if (Tt < 1e-4) continue;
        const dx = u - px, dy = v - py;
        const power = -0.5 * (ca * dx * dx + 2 * cb * dx * dy + cc * dy * dy);
        if (power > 0 || power < MIN_POWER) continue;
        const Gv = Math.exp(power);
        let alpha = op * Gv;
        if (alpha < 1 / 255) continue;
        let clamped = 0;
        if (alpha > ALPHA_MAX) {
          alpha = ALPHA_MAX;
          clamped = 1;
        }
        const wgt = Tt * alpha;
        image[3 * pidx] += wgt * r;
        image[3 * pidx + 1] += wgt * g;
        image[3 * pidx + 2] += wgt * b;
        if (contrib) {
          (contrib[pidx] || (contrib[pidx] = [])).push({ i, alpha, Tt, dx, dy, Gv, clamped });
        }
        Tfinal[pidx] *= 1 - alpha;
      }
    }
  }
  for (let p = 0; p < W * H; p++) {
    const Tt = Tfinal[p];
    image[3 * p] += Tt * bg[0];
    image[3 * p + 1] += Tt * bg[1];
    image[3 * p + 2] += Tt * bg[2];
  }
  return { image, ctx: { P, covStore, Rcov, Sscale, Mmat, QN, order, contrib, Tfinal, bg, cam } };
}

// src/core/camera.js
var _floatCache = /* @__PURE__ */ new Map();
var Camera = class _Camera {
  // ── u8 → float conversion with a bounded cache ────────────────────────────
  // Training images at raised resolutions are stored as uint8 (4× less RAM);
  // every consumer that needs floats goes through imageF(). The cache is a
  // small module-level LRU rather than per-instance storage — caching on the
  // instance would silently reconstitute the full float set (~670 MB at
  // 1024 px × 71 photos), which is the exact thing u8 storage exists to avoid.
  constructor({ R, t, f, cx, cy, W, H, image = null, name = "" }) {
    this.R = Float32Array.from(R);
    this.t = Float32Array.from(t);
    this.f = f;
    this.cx = cx;
    this.cy = cy;
    this.W = W;
    this.H = H;
    this.image = image;
    this.name = name;
    this._mips = null;
  }
  center() {
    return camCenter(this.R, this.t);
  }
  // A 4x4 view matrix (column-major, for WebGPU) that maps world -> camera.
  viewMatrix() {
    const R = this.R, t = this.t;
    return new Float32Array([
      R[0],
      R[3],
      R[6],
      0,
      R[1],
      R[4],
      R[7],
      0,
      R[2],
      R[5],
      R[8],
      0,
      t[0],
      t[1],
      t[2],
      1
    ]);
  }
  // ── coarse-to-fine training support ───────────────────────────────────────
  // Return this camera rendered at 1/level resolution, with the ground-truth
  // image box-filtered to match. Levels are built once and cached, so the
  // resolution schedule costs nothing per step.
  //
  // The intrinsics transform is the exact pixel-centre-preserving one: a pixel
  // index p addresses the sample at coordinate p, so halving maps old coordinate
  // x to new coordinate s*(x + 0.5) - 0.5. Hence f' = s·f and c' = s·(c+0.5)-0.5.
  // Getting this wrong by half a pixel is precisely the kind of drift that makes
  // a coarse-to-fine schedule *lose* quality instead of gaining it.
  // float view of the ground-truth image (see the note on the constructor).
  imageF() {
    const im = this.image;
    if (!im || im instanceof Float32Array) return im;
    const hit = _floatCache.get(this);
    if (hit) {
      _floatCache.delete(this);
      _floatCache.set(this, hit);
      return hit;
    }
    const f = new Float32Array(im.length);
    for (let i = 0; i < im.length; i++) f[i] = im[i] / 255;
    _floatCache.set(this, f);
    if (_floatCache.size > 8) _floatCache.delete(_floatCache.keys().next().value);
    return f;
  }
  atLevel(level) {
    level = Math.max(1, level | 0);
    if (level === 1) return this;
    if (!this._mips) this._mips = /* @__PURE__ */ new Map();
    const hit = this._mips.get(level);
    if (hit) return hit;
    const s = 1 / level;
    const W = Math.max(1, Math.floor(this.W / level));
    const H = Math.max(1, Math.floor(this.H / level));
    const cam = new _Camera({
      R: this.R,
      t: this.t,
      f: this.f * s,
      cx: s * (this.cx + 0.5) - 0.5,
      cy: s * (this.cy + 0.5) - 0.5,
      W,
      H,
      image: this.image ? boxDownsample(this.imageF(), this.W, this.H, W, H, level) : null,
      name: this.name
    });
    this._mips.set(level, cam);
    return cam;
  }
  // largest level (power of two) that keeps both dimensions >= minSide
  maxLevel(minSide = 48) {
    let l = 1;
    while (this.W / (l * 2) >= minSide && this.H / (l * 2) >= minSide && l < 8) l *= 2;
    return l;
  }
};
function boxDownsample(src, W, H, W2, H2, k) {
  const out = new Float32Array(W2 * H2 * 3);
  const inv = 1 / (k * k);
  for (let y = 0; y < H2; y++) {
    for (let x = 0; x < W2; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < k; dy++) {
        const sy = Math.min(H - 1, y * k + dy);
        for (let dx = 0; dx < k; dx++) {
          const sx = Math.min(W - 1, x * k + dx);
          const o = 3 * (sy * W + sx);
          r += src[o];
          g += src[o + 1];
          b += src[o + 2];
        }
      }
      const o2 = 3 * (y * W2 + x);
      out[o2] = r * inv;
      out[o2 + 1] = g * inv;
      out[o2 + 2] = b * inv;
    }
  }
  return out;
}
function lookAt(eye, target, { f, W, H, up = [0, -1, 0] } = {}) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => {
    const n = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / n, a[1] / n, a[2] / n];
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fwd = norm(sub(target, eye));
  let right = norm(cross(fwd, up));
  const down = cross(fwd, right);
  const R = [
    right[0],
    right[1],
    right[2],
    down[0],
    down[1],
    down[2],
    fwd[0],
    fwd[1],
    fwd[2]
  ];
  const t = [
    -(R[0] * eye[0] + R[1] * eye[1] + R[2] * eye[2]),
    -(R[3] * eye[0] + R[4] * eye[1] + R[5] * eye[2]),
    -(R[6] * eye[0] + R[7] * eye[1] + R[8] * eye[2])
  ];
  return new Camera({ R, t, f, cx: W / 2, cy: H / 2, W, H });
}

// src/core/dataset.js
var _seed = 1234;
var rnd = () => {
  _seed = _seed * 1664525 + 1013904223 >>> 0;
  return _seed / 4294967296;
};
var randn = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
function groundTruthModel(nBlobs = 220) {
  const gt = new GaussianModel();
  gt._alloc(nBlobs);
  const palette = [[0.9, 0.25, 0.2], [0.2, 0.5, 0.9], [0.95, 0.8, 0.2], [0.3, 0.8, 0.4], [0.8, 0.3, 0.8]];
  for (let i = 0; i < nBlobs; i++) {
    let x, y, z;
    if (i < nBlobs * 0.75) {
      const face = rnd() * 6 | 0, a = rnd() * 2 - 1, b = rnd() * 2 - 1, s = 0.6;
      const coords = [[s, a * s, b * s], [-s, a * s, b * s], [a * s, s, b * s], [a * s, -s, b * s], [a * s, b * s, s], [a * s, b * s, -s]][face];
      x = coords[0];
      y = coords[1];
      z = coords[2];
    } else {
      x = (rnd() * 2 - 1) * 0.9;
      y = 0.75;
      z = (rnd() * 2 - 1) * 0.9;
    }
    gt.xyz.set([x, y, z], 3 * i);
    const sc = Math.log(0.055 + rnd() * 0.02);
    gt.logScale.set([sc, sc, sc], 3 * i);
    gt.quat.set([1, 0, 0, 0], 4 * i);
    const col = palette[rnd() * palette.length | 0];
    const logit2 = (v) => Math.log(v / (1 - v));
    const jitter = (v) => Math.min(0.98, Math.max(0.02, v + 0.08 * randn()));
    gt.colorRaw.set([logit2(jitter(col[0])), logit2(jitter(col[1])), logit2(jitter(col[2]))], 3 * i);
    gt.opacityRaw[i] = 4;
  }
  return gt;
}
function texturedModel(n = 2600) {
  const gt = new GaussianModel();
  gt._alloc(n);
  const logit2 = (v) => Math.log(v / (1 - v));
  const clamp01 = (v) => Math.min(0.98, Math.max(0.02, v));
  for (let i = 0; i < n; i++) {
    const face = rnd() * 6 | 0, a = rnd() * 2 - 1, b = rnd() * 2 - 1, s = 0.62;
    let X;
    if (i < n * 0.6) {
      X = [[s, a * s, b * s], [-s, a * s, b * s], [a * s, s, b * s], [a * s, -s, b * s], [a * s, b * s, s], [a * s, b * s, -s]][face];
    } else {
      X = [(rnd() * 2 - 1) * 0.95, 0.72 + 0.02 * randn(), (rnd() * 2 - 1) * 0.95];
    }
    gt.xyz.set(X, 3 * i);
    const sc = Math.log(0.02 + rnd() * 0.01);
    gt.logScale.set([sc, sc, sc], 3 * i);
    gt.quat.set([1, 0, 0, 0], 4 * i);
    const [x, y, z] = X;
    const hi = 0.28 * Math.sin(21 * x + 13 * z) * Math.sin(17 * y + 11 * x);
    const cr = 0.5 + 0.4 * Math.sin(3.1 * x + 1.7 * z + 0.5) + hi + 0.04 * randn();
    const cg = 0.5 + 0.4 * Math.sin(2.6 * y + 1.3 * x - 0.7) + hi + 0.04 * randn();
    const cb = 0.5 + 0.4 * Math.sin(2.2 * z + 1.1 * y + 1.9) + hi + 0.04 * randn();
    gt.colorRaw.set([logit2(clamp01(cr)), logit2(clamp01(cg)), logit2(clamp01(cb))], 3 * i);
    gt.opacityRaw[i] = 5;
  }
  return gt;
}
function generateSyntheticScene(opts = {}) {
  const nViews = opts.nViews ?? 24;
  const W = opts.W ?? 128, H = opts.H ?? 128;
  const f = opts.f ?? 0.9 * W;
  const radius = opts.radius ?? 3.2;
  const bg = opts.bg ?? [0.02, 0.02, 0.03];
  const gt = opts.textured ? texturedModel(opts.nBlobs ?? 2600) : groundTruthModel(opts.nBlobs ?? 220);
  const cameras = [];
  for (let v = 0; v < nViews; v++) {
    const az = v / nViews * Math.PI * 2;
    const el = (opts.elevation ?? -0.35) + 0.25 * Math.sin(v * 1.7);
    const eye = [radius * Math.cos(az) * Math.cos(el), radius * Math.sin(el), radius * Math.sin(az) * Math.cos(el)];
    const cam = lookAt(eye, [0, 0, 0], { f, W, H });
    cam.name = `view_${v}`;
    const { image } = renderForward(gt, cam, bg);
    cam.image = image;
    cameras.push(cam);
  }
  const nPts = Math.min(gt.count, opts.nPoints ?? 160);
  const points = new Float32Array(nPts * 3), colors = new Float32Array(nPts * 3);
  const sig = (z) => 1 / (1 + Math.exp(-z));
  for (let i = 0; i < nPts; i++) {
    const g = rnd() * gt.count | 0;
    points.set([gt.xyz[3 * g] + 0.02 * randn(), gt.xyz[3 * g + 1] + 0.02 * randn(), gt.xyz[3 * g + 2] + 0.02 * randn()], 3 * i);
    colors.set([sig(gt.colorRaw[3 * g]), sig(gt.colorRaw[3 * g + 1]), sig(gt.colorRaw[3 * g + 2])], 3 * i);
  }
  return { cameras, points, colors, bg, W, H, gt };
}
function parseBundle(json, imageMap = {}) {
  const cameras = json.cameras.map((c) => {
    const cam = new Camera({
      R: c.R,
      t: c.t,
      f: c.f,
      cx: c.cx ?? json.W / 2,
      cy: c.cy ?? json.H / 2,
      W: c.W ?? json.W,
      H: c.H ?? json.H,
      name: c.name
    });
    const entry = imageMap[c.name];
    if (entry) {
      if (entry.data) {
        cam.image = entry.data;
        if (entry.W && entry.H) {
          cam.W = entry.W;
          cam.H = entry.H;
        }
      } else {
        cam.image = entry;
      }
    }
    return cam;
  });
  const P = json.points.length;
  const points = new Float32Array(P * 3), colors = new Float32Array(P * 3);
  for (let i = 0; i < P; i++) {
    points.set(json.points[i], 3 * i);
    colors.set(json.colors ? json.colors[i] : [0.5, 0.5, 0.5], 3 * i);
  }
  return { cameras, points, colors, bg: json.bg ?? [0, 0, 0], W: json.W, H: json.H };
}

// src/js/io.js
async function decodeImage(src, target = 256) {
  const bitmap = await createImageBitmap(await toBlob(src));
  let W, H;
  if (target && typeof target === "object" && target.W && target.H) {
    W = Math.max(1, target.W | 0);
    H = Math.max(1, target.H | 0);
  } else {
    const maxDim = (typeof target === "object" ? target.maxDim ?? 256 : target) || 256;
    const s = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    W = Math.max(1, Math.round(bitmap.width * s));
    H = Math.max(1, Math.round(bitmap.height * s));
  }
  const cv = new OffscreenCanvas(W, H);
  const cx = cv.getContext("2d");
  cx.drawImage(bitmap, 0, 0, W, H);
  const px = cx.getImageData(0, 0, W, H).data;
  const wantU8 = target && typeof target === "object" && target.u8;
  if (wantU8) {
    const data2 = new Uint8ClampedArray(W * H * 3);
    for (let i = 0; i < W * H; i++) {
      data2[3 * i] = px[4 * i];
      data2[3 * i + 1] = px[4 * i + 1];
      data2[3 * i + 2] = px[4 * i + 2];
    }
    return { data: data2, W, H };
  }
  const data = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    data[3 * i] = px[4 * i] / 255;
    data[3 * i + 1] = px[4 * i + 1] / 255;
    data[3 * i + 2] = px[4 * i + 2] / 255;
  }
  return { data, W, H };
}
async function toBlob(src) {
  if (src instanceof Blob) return src;
  if (typeof src === "string") return await (await fetch(src)).blob();
  throw new Error("unsupported image source");
}
function imageToImageData(image, W, H) {
  const out = new Uint8ClampedArray(W * H * 4);
  const isU8 = !(image instanceof Float32Array);
  const s = isU8 ? 1 : 255;
  for (let i = 0; i < W * H; i++) {
    out[4 * i] = image[3 * i] * s;
    out[4 * i + 1] = image[3 * i + 1] * s;
    out[4 * i + 2] = image[3 * i + 2] * s;
    out[4 * i + 3] = 255;
  }
  return new ImageData(out, W, H);
}
function selectIndices(model, opts = {}) {
  const N = model.count;
  const minOp = opts.minOpacity ?? 0;
  const minSc = opts.minScale ?? 0;
  const maxSc = opts.maxScale ?? Infinity;
  const method = opts.method ?? "importance";
  const kept = [];
  for (let i = 0; i < N; i++) {
    const op = sigmoid(model.opacityRaw[i]);
    if (op < minOp) continue;
    const sx = Math.exp(model.logScale[3 * i]);
    const sy = Math.exp(model.logScale[3 * i + 1]);
    const sz = Math.exp(model.logScale[3 * i + 2]);
    const scale = Math.cbrt(sx * sy * sz);
    if (scale < minSc || scale > maxSc) continue;
    kept.push({ i, w: op * (sx * sy + sy * sz + sx * sz) });
  }
  let cap = opts.maxCount | 0;
  if (cap > 0 && cap < kept.length) {
    if (method === "random") {
      const step = kept.length / cap;
      const out = [];
      for (let k = 0; k < cap; k++) out.push(kept[Math.floor(k * step)].i);
      return out;
    }
    kept.sort((a, b) => b.w - a.w);
    kept.length = cap;
  }
  return kept.map((e) => e.i);
}
function exportStats(model, opts = {}) {
  return { total: model.count, kept: selectIndices(model, opts).length };
}
function exportPointsPLY(model, opts = {}) {
  const idx = selectIndices(model, opts);
  const N = idx.length;
  let head = `ply
format ascii 1.0
element vertex ${N}
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
end_header
`;
  const rows = [];
  for (const i of idx) {
    const r = Math.round(sigmoid(model.colorRaw[3 * i]) * 255);
    const g = Math.round(sigmoid(model.colorRaw[3 * i + 1]) * 255);
    const b = Math.round(sigmoid(model.colorRaw[3 * i + 2]) * 255);
    rows.push(`${model.xyz[3 * i].toFixed(5)} ${model.xyz[3 * i + 1].toFixed(5)} ${model.xyz[3 * i + 2].toFixed(5)} ${r} ${g} ${b}`);
  }
  return new Blob([head + rows.join("\n") + "\n"], { type: "application/octet-stream" });
}
function exportSplat(model, opts = {}) {
  const idx = selectIndices(model, opts);
  const N = idx.length;
  const buf = new ArrayBuffer(N * 32);
  const f32 = new Float32Array(buf);
  const u8 = new Uint8Array(buf);
  for (let j = 0; j < N; j++) {
    const i = idx[j];
    const o = j * 32, of = o / 4;
    f32[of + 0] = model.xyz[3 * i];
    f32[of + 1] = model.xyz[3 * i + 1];
    f32[of + 2] = model.xyz[3 * i + 2];
    f32[of + 3] = Math.exp(model.logScale[3 * i]);
    f32[of + 4] = Math.exp(model.logScale[3 * i + 1]);
    f32[of + 5] = Math.exp(model.logScale[3 * i + 2]);
    u8[o + 24] = clamp255(sigmoid(model.colorRaw[3 * i]) * 255);
    u8[o + 25] = clamp255(sigmoid(model.colorRaw[3 * i + 1]) * 255);
    u8[o + 26] = clamp255(sigmoid(model.colorRaw[3 * i + 2]) * 255);
    u8[o + 27] = clamp255(sigmoid(model.opacityRaw[i]) * 255);
    let qw = model.quat[4 * i], qx = model.quat[4 * i + 1], qy = model.quat[4 * i + 2], qz = model.quat[4 * i + 3];
    const n = Math.hypot(qw, qx, qy, qz) || 1;
    qw /= n;
    qx /= n;
    qy /= n;
    qz /= n;
    u8[o + 28] = clamp255((qw * 0.5 + 0.5) * 255);
    u8[o + 29] = clamp255((qx * 0.5 + 0.5) * 255);
    u8[o + 30] = clamp255((qy * 0.5 + 0.5) * 255);
    u8[o + 31] = clamp255((qz * 0.5 + 0.5) * 255);
  }
  return new Blob([buf], { type: "application/octet-stream" });
}
var clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4e3);
}

// src/js/gpu/wgsl.js
// src/js/gpu/gpu_sort.js
var GPUSorter = class {
  constructor(device) {
    this.dev = device;
    this.capN = 0;
    this.capInst = 0;
    this.nTiles = 0;
    const pipe = (code, entry = "main") => device.createComputePipeline({
      layout: "auto",
      compute: { module: device.createShaderModule({ code }), entryPoint: entry }
    });
    this.pCount = pipe(SORT_COUNT_WGSL);
    this.pBlockSum = pipe(SCAN_BLOCKSUM_WGSL);
    this.pBlockBase = pipe(SCAN_BLOCKBASE_WGSL);
    this.pFinalize = pipe(SCAN_FINALIZE_WGSL);
    this.pScatter = pipe(SORT_SCATTER_WGSL);
    this.pHist = pipe(RADIX_HIST_WGSL);
    this.pColScan = pipe(RADIX_COLSCAN_WGSL);
    this.pBlockBaseR = pipe(RADIX_BLOCKBASE_WGSL);
    this.pRScatter = pipe(RADIX_SCATTER_WGSL);
    this.pTileInit = pipe(TILE_INIT_WGSL);
    this.pTileRange = pipe(TILE_RANGES_WGSL);
    this.uInfo = device.createBuffer({ size: 32, usage: storageUsage() });
    this.rbM = device.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.uPass = [];
    for (let p = 0; p < RADIX_PASSES; p++) {
      const b = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, new Uint32Array([p, 0, 0, 0]));
      this.uPass.push(b);
    }
    this._bgCache = /* @__PURE__ */ new Map();
    this.fastDepth = false;
  }
  _bindKey(key, pipe, buffers) {
    const hit = this._bgCache.get(key);
    if (hit && hit.b.length === buffers.length && hit.b.every((x, i) => x === buffers[i])) return hit.bg;
    const bg = this._bind(pipe, buffers);
    this._bgCache.set(key, { bg, b: buffers.slice() });
    return bg;
  }
  // Which of the eight LSD passes actually do anything.
  //
  // The key is (tile : u32 high, depthBits : u32 low). Passes 4..7 sort the tile
  // index — but a tile index is bounded by nTiles, which for any realistic
  // viewport is far below 2^32. A 256x256 image at 16px tiles has 256 tiles: that
  // is eight bits, one pass, not four. Digits whose every key byte is provably
  // zero contribute nothing to a stable LSD sort, so skipping them is exact, not
  // an approximation — the output is bit-identical.
  //
  // The low four passes sort the raw IEEE-754 bits of a strictly positive depth.
  // Those bits are monotonic in depth, so all four are needed for an exact
  // ordering. `fastDepth` drops the bottom two bytes, quantising depth to ~16
  // bits of mantissa; splats whose depths differ by less than that then composite
  // in index order rather than depth order. That is the tradeoff WebDGS makes by
  // default. Here it is opt-in, because this codebase's whole claim is exactness.
  _passPlan(nTiles) {
    const passes = [];
    const lo = this.fastDepth ? 2 : 0;
    for (let p = lo; p < 4; p++) passes.push(p);
    const tileBits = nTiles <= 1 ? 0 : 32 - Math.clz32(nTiles - 1);
    const tilePasses = Math.ceil(tileBits / 8);
    for (let p = 4; p < 4 + tilePasses; p++) passes.push(p);
    return passes;
  }
  _ensureN(N) {
    if (this.capN >= N) return;
    const d = this.dev;
    this.capN = Math.max(N, Math.ceil(N * 1.3));
    const nBlk = Math.ceil(this.capN / SORT_BLK);
    const mk = (n) => d.createBuffer({ size: Math.max(16, n * 4), usage: storageUsage() });
    this.bTouched = mk(this.capN);
    this.bOff = mk(this.capN);
    this.bBlockSum = mk(nBlk);
    this._bgCache.clear();
  }
  _ensureInst(M) {
    if (this.capInst >= M) return;
    const d = this.dev;
    this.capInst = Math.max(M, Math.ceil(M * 1.4));
    const nBlk = Math.ceil(this.capInst / SORT_BLK);
    const mk = (n) => d.createBuffer({ size: Math.max(16, n * 4), usage: storageUsage() });
    this.keyHiA = mk(this.capInst);
    this.keyHiB = mk(this.capInst);
    this.keyLoA = mk(this.capInst);
    this.keyLoB = mk(this.capInst);
    this.valA = mk(this.capInst);
    this.valB = mk(this.capInst);
    this.bHist = mk(nBlk * RADIX);
    this.bGbase = mk(nBlk * RADIX);
    this.bDigitBase = mk(RADIX);
    this._bgCache.clear();
  }
  _ensureTiles(nTiles) {
    if (this.nTiles >= nTiles && this.bTileStart) return;
    const d = this.dev;
    this.nTiles = nTiles;
    const mk = (n) => d.createBuffer({ size: Math.max(16, n * 4), usage: storageUsage() });
    this.bTileStart = mk(nTiles);
    this.bTileCount = mk(nTiles);
    this._bgCache.clear();
  }
  _writeInfo(N, M, tilesX, tilesY, nTiles, W, H, pass) {
    this.dev.queue.writeBuffer(
      this.uInfo,
      0,
      new Uint32Array([N, M, tilesX, tilesY, nTiles, W, H, pass])
    );
  }
  _bind(pipe, buffers) {
    return this.dev.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: buffers.map((buffer, i) => ({ binding: i, resource: { buffer } }))
    });
  }
  // Full sort. `bProj` is the projection buffer from the preprocess pass.
  // Async because it reads M (4 bytes) back mid-pipeline to size the instance
  // dispatches exactly. Returns GPU buffers to bind into forward/backward.
  async bin(bProj, N, W, H, tilesX, tilesY, nTiles) {
    const d = this.dev, q = d.queue;
    this._ensureN(N);
    this._ensureTiles(nTiles);
    this._writeInfo(N, 0, tilesX, tilesY, nTiles, W, H, 0);
    const nBlkN = Math.ceil(N / SORT_BLK);
    {
      const enc2 = d.createCommandEncoder();
      const p2 = enc2.beginComputePass();
      p2.setPipeline(this.pCount);
      p2.setBindGroup(0, this._bind(this.pCount, [bProj, this.bTouched, this.uInfo]));
      p2.dispatchWorkgroups(...wgGrid(N));
      p2.setPipeline(this.pBlockSum);
      p2.setBindGroup(0, this._bind(this.pBlockSum, [this.bTouched, this.bBlockSum, this.uInfo]));
      p2.dispatchWorkgroups(...wgGrid(nBlkN));
      p2.setPipeline(this.pBlockBase);
      p2.setBindGroup(0, this._bind(this.pBlockBase, [this.bBlockSum, this.uInfo]));
      p2.dispatchWorkgroups(1);
      p2.setPipeline(this.pFinalize);
      p2.setBindGroup(0, this._bind(this.pFinalize, [this.bTouched, this.bBlockSum, this.bOff, this.uInfo]));
      p2.dispatchWorkgroups(...wgGrid(nBlkN));
      p2.end();
      enc2.copyBufferToBuffer(this.uInfo, 4, this.rbM, 0, 4);
      q.submit([enc2.finish()]);
    }
    await this.rbM.mapAsync(GPUMapMode.READ, 0, 4);
    const M = new Uint32Array(this.rbM.getMappedRange(0, 4).slice(0))[0];
    this.rbM.unmap();
    if (M === 0) {
      const enc2 = d.createCommandEncoder();
      const p2 = enc2.beginComputePass();
      this._writeInfo(N, 0, tilesX, tilesY, nTiles, W, H, 0);
      p2.setPipeline(this.pTileInit);
      p2.setBindGroup(0, this._bind(this.pTileInit, [this.bTileStart, this.bTileCount, this.uInfo]));
      p2.dispatchWorkgroups(...wgGrid(nTiles));
      p2.end();
      q.submit([enc2.finish()]);
      return { sortedIds: this.valA, tileStart: this.bTileStart, tileCount: this.bTileCount, M: 0 };
    }
    this._ensureInst(M);
    this._writeInfo(N, M, tilesX, tilesY, nTiles, W, H, 0);
    const nBlkM = Math.ceil(M / SORT_BLK);
    const plan = this._passPlan(nTiles);
    const enc = d.createCommandEncoder();
    const p = enc.beginComputePass();
    p.setPipeline(this.pScatter);
    p.setBindGroup(0, this._bindKey("scatter", this.pScatter, [bProj, this.bOff, this.keyHiA, this.keyLoA, this.valA, this.uInfo]));
    p.dispatchWorkgroups(...wgGrid(N));
    let src = { hi: this.keyHiA, lo: this.keyLoA, val: this.valA };
    let dst = { hi: this.keyHiB, lo: this.keyLoB, val: this.valB };
    for (let k = 0; k < plan.length; k++) {
      const pass = plan[k];
      const u = this.uPass[pass];
      p.setPipeline(this.pHist);
      p.setBindGroup(0, this._bindKey(`hist${k}`, this.pHist, [src.hi, src.lo, this.bHist, this.uInfo, u]));
      p.dispatchWorkgroups(...wgGrid(nBlkM));
      p.setPipeline(this.pColScan);
      p.setBindGroup(0, this._bindKey("colscan", this.pColScan, [this.bHist, this.bDigitBase, this.uInfo]));
      p.dispatchWorkgroups(1);
      p.setPipeline(this.pBlockBaseR);
      p.setBindGroup(0, this._bindKey("blockbase", this.pBlockBaseR, [this.bHist, this.bDigitBase, this.bGbase, this.uInfo]));
      p.dispatchWorkgroups(1);
      p.setPipeline(this.pRScatter);
      p.setBindGroup(0, this._bindKey(`rscatter${k}`, this.pRScatter, [src.hi, src.lo, src.val, dst.hi, dst.lo, dst.val, this.bGbase, this.uInfo, u]));
      p.dispatchWorkgroups(...wgGrid(nBlkM));
      const t = src;
      src = dst;
      dst = t;
    }
    p.setPipeline(this.pTileInit);
    p.setBindGroup(0, this._bindKey("tileinit", this.pTileInit, [this.bTileStart, this.bTileCount, this.uInfo]));
    p.dispatchWorkgroups(...wgGrid(nTiles));
    p.setPipeline(this.pTileRange);
    p.setBindGroup(0, this._bindKey("tilerange", this.pTileRange, [src.hi, this.bTileStart, this.bTileCount, this.uInfo]));
    p.dispatchWorkgroups(...wgGrid(M));
    p.end();
    q.submit([enc.finish()]);
    this.lastPlan = plan;
    return { sortedIds: src.val, tileStart: this.bTileStart, tileCount: this.bTileCount, M };
  }
};

// src/js/gpu_preview.js
var STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
var PREVIEW_BG = [0.02, 0.02, 0.03];
async function createGPUPreview(canvas) {
  if (!navigator.gpu) return null;
  let adapter, device, ctx, format;
  try {
    adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return null;
    /* The trainer page has TWO WebGPU devices: the worker's, which trains, and
     * this one, which draws the free-orbit preview on the main thread. 1.2.1
     * raised the worker's limits and forgot this one, so past ~500,000
     * gaussians the preview's projection buffer exceeded the 128 MiB default
     * binding limit, every bind group failed, and the orbit view froze while
     * training carried on underneath it. Ask for the adapter's real limits
     * here too; fall back to defaults rather than lose the preview entirely. */
    const want = ["maxStorageBufferBindingSize", "maxBufferSize", "maxComputeWorkgroupsPerDimension"];
    const requiredLimits = {};
    for (const k of want) if (adapter.limits[k] !== undefined) requiredLimits[k] = adapter.limits[k];
    try { device = await adapter.requestDevice({ requiredLimits }); }
    catch (_) { device = await adapter.requestDevice(); }
    ctx = canvas.getContext("webgpu");
    format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: "opaque" });
  } catch (e) {
    return null;
  }
  const BLIT_WGSL = (
    /* wgsl */
    `
  struct U { W:u32, H:u32, pad0:u32, pad1:u32 };
  @group(0) @binding(0) var<uniform> uni : U;
  @group(0) @binding(1) var<storage, read> img : array<f32>;
  @vertex
  fn vs(@builtin(vertex_index) vi:u32) -> @builtin(position) vec4<f32> {
    var p = array<vec2<f32>,3>(vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));
    return vec4(p[vi], 0.0, 1.0);
  }
  @fragment
  fn fs(@builtin(position) fc:vec4<f32>) -> @location(0) vec4<f32> {
    let x = u32(fc.x); let y = u32(fc.y);
    if (x >= uni.W || y >= uni.H) { return vec4(${PREVIEW_BG[0]}, ${PREVIEW_BG[1]}, ${PREVIEW_BG[2]}, 1.0); }
    let idx = (y*uni.W + x)*3u;
    return vec4(img[idx], img[idx+1u], img[idx+2u], 1.0);
  }`
  );
  let pre, fwd, sorter, blit;
  try {
    const cmp = (code) => device.createComputePipeline({
      layout: "auto",
      compute: { module: device.createShaderModule({ code }), entryPoint: "main" }
    });
    pre = cmp(PREPROCESS_WGSL);
    fwd = cmp(FORWARD_WGSL);
    sorter = new GPUSorter(device);
    const module = device.createShaderModule({ code: BLIT_WGSL });
    blit = device.createRenderPipeline({
      layout: "auto",
      vertex: { module, entryPoint: "vs" },
      fragment: { module, entryPoint: "fs", targets: [{ format }] },
      primitive: { topology: "triangle-list" }
    });
  } catch (e) {
    return null;
  }
  const uCam = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const uBlit = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let bXyz, bQuat, bLog, bCol, bOp, bProj, bShRest, cap = 0, count = 0, shDeg = 0;
  let bImage, bTileStart, bTileCount, vpW = 0, vpH = 0, tilesX = 0, tilesY = 0, nTiles = 0;
  function ensureModel() {
    if (count <= cap) return;
    cap = Math.max(count, Math.ceil(count * 1.5));
    for (const b of [bXyz, bQuat, bLog, bCol, bOp, bProj, bShRest]) b && b.destroy();
    const mk = (bytes) => device.createBuffer({ size: Math.max(16, bytes), usage: STORAGE });
    bXyz = mk(cap * 3 * 4);
    bQuat = mk(cap * 4 * 4);
    bLog = mk(cap * 3 * 4);
    bCol = mk(cap * 3 * 4);
    bOp = mk(cap * 4);
    bProj = mk(cap * PROJ_STRIDE * 4);
    bShRest = mk(cap * 45 * 4);
  }
  function ensureViewport(W, H) {
    if (W === vpW && H === vpH) return;
    vpW = W;
    vpH = H;
    tilesX = Math.ceil(W / TILE);
    tilesY = Math.ceil(H / TILE);
    nTiles = tilesX * tilesY;
    for (const b of [bImage, bTileStart, bTileCount]) b && b.destroy();
    const mk = (bytes) => device.createBuffer({ size: Math.max(16, bytes), usage: STORAGE });
    bImage = mk(W * H * 3 * 4);
    bTileStart = mk(nTiles * 4);
    bTileCount = mk(nTiles * 4);
  }
  function setModelSync(m) {
    count = m.count;
    ensureModel();
    const q = device.queue;
    q.writeBuffer(bXyz, 0, m.xyz.buffer, m.xyz.byteOffset, count * 3 * 4);
    q.writeBuffer(bQuat, 0, m.quat.buffer, m.quat.byteOffset, count * 4 * 4);
    q.writeBuffer(bLog, 0, m.logScale.buffer, m.logScale.byteOffset, count * 3 * 4);
    q.writeBuffer(bCol, 0, m.colorRaw.buffer, m.colorRaw.byteOffset, count * 3 * 4);
    q.writeBuffer(bOp, 0, m.opacityRaw.buffer, m.opacityRaw.byteOffset, count * 4);
    if (m.shRest && m.shRest.length >= count * 45) q.writeBuffer(bShRest, 0, m.shRest.buffer, m.shRest.byteOffset, count * 45 * 4);
    shDeg = m.shDegree ?? 0;
  }
  function writeCam(cam) {
    const b = new ArrayBuffer(128), f = new Float32Array(b), u = new Uint32Array(b);
    const R = cam.R, t = cam.t;
    f[0] = R[0];
    f[1] = R[1];
    f[2] = R[2];
    f[4] = R[3];
    f[5] = R[4];
    f[6] = R[5];
    f[8] = R[6];
    f[9] = R[7];
    f[10] = R[8];
    f[12] = t[0];
    f[13] = t[1];
    f[14] = t[2];
    f[16] = cam.f;
    f[17] = cam.cx;
    f[18] = cam.cy;
    u[19] = cam.W;
    u[20] = cam.H;
    u[21] = count;
    u[22] = tilesX;
    u[23] = tilesY;
    f[24] = PREVIEW_BG[0];
    f[25] = PREVIEW_BG[1];
    f[26] = PREVIEW_BG[2];
    f[27] = shDeg;
    f[28] = 45;
    f[29] = 1;
    device.queue.writeBuffer(uCam, 0, b);
  }
  const bind = (pipe, buffers) => device.createBindGroup({
    layout: pipe.getBindGroupLayout(0),
    entries: buffers.map((buffer, i) => ({ binding: i, resource: { buffer } }))
  });
  async function renderSync(cam) {
    const W = cam.W, H = cam.H;
    ensureViewport(W, H);
    if (!count) {
      clearSync();
      return;
    }
    writeCam(cam);
    {
      const enc2 = device.createCommandEncoder();
      const p = enc2.beginComputePass();
      p.setPipeline(pre);
      p.setBindGroup(0, bind(pre, [bXyz, bQuat, bLog, bCol, bOp, bProj, uCam, bShRest]));
      p.dispatchWorkgroups(...wgGrid(count));
      p.end();
      device.queue.submit([enc2.finish()]);
    }
    const sorted = await sorter.bin(bProj, count, W, H, tilesX, tilesY, nTiles);
    {
      const enc2 = device.createCommandEncoder();
      const p = enc2.beginComputePass();
      p.setPipeline(fwd);
      p.setBindGroup(0, bind(fwd, [bProj, sorted.sortedIds, sorted.tileStart, sorted.tileCount, bImage, uCam]));
      p.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
      p.end();
      device.queue.submit([enc2.finish()]);
    }
    device.queue.writeBuffer(uBlit, 0, new Uint32Array([W, H, 0, 0]));
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{
      view: ctx.getCurrentTexture().createView(),
      clearValue: { r: PREVIEW_BG[0], g: PREVIEW_BG[1], b: PREVIEW_BG[2], a: 1 },
      loadOp: "clear",
      storeOp: "store"
    }] });
    pass.setPipeline(blit);
    pass.setBindGroup(0, bind(blit, [uBlit, bImage]));
    pass.draw(3, 1);
    pass.end();
    device.queue.submit([enc.finish()]);
  }
  function clearSync() {
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{
      view: ctx.getCurrentTexture().createView(),
      clearValue: { r: PREVIEW_BG[0], g: PREVIEW_BG[1], b: PREVIEW_BG[2], a: 1 },
      loadOp: "clear",
      storeOp: "store"
    }] });
    pass.end();
    device.queue.submit([enc.finish()]);
  }
  let chain = Promise.resolve();
  let lastCam = null, wantVer = 0, doneVer = 0, busy = false, broken = false;
  let onError = null;
  const enqueue = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.then(() => {
    }, () => {
    });
    return run;
  };
  function pump() {
    if (busy || broken || doneVer === wantVer || !lastCam) return;
    busy = true;
    const ver = wantVer, cam = lastCam;
    enqueue(() => renderSync(cam)).then(
      () => {
        doneVer = ver;
        busy = false;
        pump();
      },
      (err) => {
        busy = false;
        broken = true;
        try {
          onError && onError(err);
        } catch (_) {
        }
      }
    );
  }
  return {
    setModel(m) {
      enqueue(() => setModelSync(m));
    },
    render(cam) {
      lastCam = cam;
      wantVer++;
      pump();
    },
    clear() {
      enqueue(() => clearSync());
    },
    onError(cb) {
      onError = cb;
    },
    get broken() {
      return broken;
    },
    backend: "webgpu"
  };
}

// src/js/handoff.js
var DB = "websplat";
var STORE = "handoff";
var KEY = "current";
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function loadHandoff() {
  const db = await open();
  return new Promise((res) => {
    const tx = db.transaction(STORE, "readonly");
    const g = tx.objectStore(STORE).get(KEY);
    g.onsuccess = () => {
      db.close();
      res(g.result || null);
    };
    g.onerror = () => {
      db.close();
      res(null);
    };
  });
}
async function clearHandoff() {
  const db = await open();
  return new Promise((res) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => {
      db.close();
      res(true);
    };
    tx.onerror = () => {
      db.close();
      res(false);
    };
  });
}

// src/js/main.js
var $ = (id) => document.getElementById(id);
var BUILD_V = true ? "mrsjo7id" : "";
var worker = new Worker(new URL("./worker.js" + (BUILD_V ? "?v=" + BUILD_V : ""), import.meta.url), { type: "module" });
/* A module worker that fails to LOAD — a parse error, a bad import path, a
 * top-level throw — never sends a message; it fires `error` on the Worker
 * object instead. Nothing listened for that, so 1.2.1's unparseable worker
 * produced a page that said "training started" and then sat on a black canvas
 * with the backend badge stuck on its pre-worker default. Now it is announced,
 * in the log and in the badge, with the file and line. */
worker.addEventListener("error", (e) => {
  const where = e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : "";
  const msg = `the training worker failed to start${where}: ${e.message || "unknown error"}. ` +
    `Nothing will train until this is fixed — hard-reload first (Ctrl/Cmd+Shift+R) in case a stale file is cached.`;
  const b = $("backendName"); if (b) b.textContent = "worker failed";
  try { log(msg, "er"); } catch (_) { console.error(msg); }
  if (typeof toast === "function") toast("Training worker failed to start — see the log");
});
var state = {
  scene: null,
  target: [0, 0, 0],
  extent: 3,
  snapshot: null,
  running: false,
  lossHist: [],
  gpu: null,
  orbit: { az: 0.6, el: -0.3, rad: 3.2 },
  drag: null,
  poseReqId: 0
};
function log(msg, cls = "") {
  const el = $("log");
  const line = cls ? `<span class="${cls}">${msg}</span>` : msg;
  el.innerHTML += (el.innerHTML ? "\n" : "") + line;
  el.scrollTop = el.scrollHeight;
}
function toast(msg, err = false) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  t.className = err ? "err" : "";
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.hidden = true, 2600);
}
(async () => {
  state.gpu = await createGPUPreview($("orbitCanvas"));
  if (state.gpu && state.gpu.onError) state.gpu.onError((err) => {
    $("backendName").textContent = "webgpu (preview error)";
    log("webgpu preview error \u2014 holding last frame; see console", "am");
    console.error("gpu preview:", err);
  });
  $("backendName").textContent = state.gpu ? "webgpu render \xB7 cpu train" : "cpu (worker)";
  log((state.gpu ? "webgpu preview online" : "webgpu unavailable \u2014 preview via cpu rasterizer") + (BUILD_V ? ` \xB7 build ${BUILD_V}` : ""), "ph");
})();
$("genBtn").addEventListener("click", () => {
  log("generating synthetic scene\u2026");
  const scene = generateSyntheticScene({ nViews: 24, W: 128, H: 128, nBlobs: 220, nPoints: 180 });
  loadScene(scene, [0, 0, 0]);
  log(`synthetic scene ready: <span class="ph">${scene.cameras.length}</span> views \xB7 <span class="ph">${scene.points.length / 3}</span> points`);
});
var pendingBundle = null;
$("bundleInput").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  pendingBundle = JSON.parse(await f.text());
  toast(`bundle loaded \u2014 now add ${pendingBundle.cameras.length} images`);
  log(`bundle: ${pendingBundle.cameras.length} cameras, ${pendingBundle.points.length} points`, "am");
});
$("imagesInput").addEventListener("change", async (e) => {
  if (!pendingBundle) {
    toast("load a bundle .json first", true);
    return;
  }
  const files = [...e.target.files];
  const imageMap = {};
  log(`decoding ${files.length} images\u2026`);
  for (const f of files) {
    const { data, W, H } = await decodeImage(f, { W: pendingBundle.W, H: pendingBundle.H });
    const stem = f.name.replace(/\.[^.]+$/, "");
    imageMap[stem] = { data, W, H };
    imageMap[f.name] = { data, W, H };
  }
  const { cameras, points, colors, bg } = parseBundle(pendingBundle, imageMap);
  const withImg = cameras.filter((c) => c.image);
  if (!withImg.length) {
    toast("no images matched camera names", true);
    return;
  }
  const centroid = pointsCentroid(points);
  loadScene({ cameras: withImg, points, colors, bg, W: pendingBundle.W, H: pendingBundle.H }, centroid);
  log(`bundle scene ready: <span class="ph">${withImg.length}</span> views matched`);
});
function pointsCentroid(points) {
  let x = 0, y = 0, z = 0, n = points.length / 3;
  for (let i = 0; i < n; i++) {
    x += points[3 * i];
    y += points[3 * i + 1];
    z += points[3 * i + 2];
  }
  return [x / n, y / n, z / n];
}
(async function tryHandoff() {
  let payload = null;
  try {
    payload = await loadHandoff();
  } catch {
  }
  if (!payload || !payload.bundle) return;
  const { bundle, images } = payload;
  const imageMap = {};
  for (const im of images || []) imageMap[im.name] = { data: im.data, W: im.W, H: im.H };
  const { cameras, points, colors, bg } = parseBundle(bundle, imageMap);
  const withImg = cameras.filter((c) => c.image);
  const use = withImg.length ? withImg : cameras;
  const centroid = pointsCentroid(points);
  loadScene({ cameras: use, points, colors, bg, W: bundle.W, H: bundle.H }, centroid);
  await clearHandoff();
  toast(`loaded ${use.length} cameras from step 1 (camera poses)`);
  log(`handoff: <span class="ph">${use.length}</span> cameras \xB7 <span class="ph">${points.length / 3}</span> points from poses stage`, "ph");
  if (!withImg.length) log("no images in handoff \u2014 appearance can't be optimised until you add photos", "am");
})();
function loadScene(scene, target) {
  state.scene = scene;
  state.lossHist = [];
  const se = $("stageEmpty");
  if (se) se.hidden = true;
  for (const id of ["gtCanvas", "renderCanvas"]) {
    $(id).width = scene.W;
    $(id).height = scene.H;
  }
  drawImageToCanvas($("gtCanvas"), scene.cameras[0].image, scene.W, scene.H);
  $("capName").textContent = " " + (scene.cameras[0].name || "view_0");
  $("sceneStats").hidden = false;
  $("stViews").textContent = scene.cameras.length;
  $("stPoints").textContent = scene.points.length / 3;
  $("stRes").textContent = `${scene.W}\xD7${scene.H}`;
  /* Frame the orbit for the KIND of capture this is.
   *
   * The free orbit used to back off ~2.4 scene radii and look inward, which is
   * right for an object on a table and completely wrong for a room. In a 360
   * capture every camera sits INSIDE the scene looking out; orbiting outside it
   * puts you several metres beyond the walls, staring at their back faces. No
   * training view was ever taken from there, so the model has nothing to show
   * but fog — which reads as "the quality is bad" when the training views are
   * 40 dB and perfect.
   *
   * Inside-out is detectable: the cameras occupy a small ball near the middle
   * of a much larger point cloud. When that holds, the orbit is placed at the
   * capture centroid and kept INSIDE the camera hull, so every view is one the
   * model has evidence for. */
  const cc = scene.cameras.map((c) => c.center());
  const camMid = [0, 1, 2].map((k) => cc.reduce((a, p) => a + p[k], 0) / cc.length);
  const camRad = Math.max(...cc.map((p) => Math.hypot(p[0] - camMid[0], p[1] - camMid[1], p[2] - camMid[2]))) || 0;
  let ptRad = 0;
  for (let i = 0; i < scene.points.length; i += 3) {
    const d = Math.hypot(scene.points[i] - camMid[0], scene.points[i + 1] - camMid[1], scene.points[i + 2] - camMid[2]);
    if (d > ptRad) ptRad = d;
  }
  // 90th percentile would be sturdier, but the max is fine once outliers are
  // pruned; guard the degenerate cases instead
  const insideOut = ptRad > 0 && camRad < 0.5 * ptRad;
  state.insideOut = insideOut;
  state.target = insideOut ? camMid : target;
  const rad = insideOut
    ? Math.max(0.15, camRad * 0.9 || ptRad * 0.15)          // stay within the capture
    : (Math.max(...cc.map((c) => Math.hypot(...c))) || 3.2);
  state.orbit = { az: 0.6, el: insideOut ? -0.05 : -0.35, rad, min: insideOut ? 0.05 : 0.5, max: insideOut ? Math.max(0.6, camRad * 1.6) : 40 };
  if (insideOut) state.orbit.home = { rad };   // scroll walks forward/back from here
  if ($("orbitTag")) $("orbitTag").textContent = insideOut ? "drag to look around · scroll to walk" : "drag · scroll";
  if (insideOut)
    log(`free orbit: this is an inside-out capture (cameras span ${camRad.toFixed(1)} m inside a ${ptRad.toFixed(1)} m scene), so the orbit stays INSIDE the room. Viewing a room from outside its walls shows only fog — no photo was taken from there.`, "am");
  worker.postMessage({
    type: "init",
    cameras: scene.cameras.map(serializeCamera),
    points: scene.points,
    colors: scene.colors,
    cfg: buildConfig()
  });
  enable(["startBtn", "resetBtn"], true);
  enable(["pauseBtn"], false);
}
var serializeCamera = (c) => ({ R: c.R, t: c.t, f: c.f, cx: c.cx, cy: c.cy, W: c.W, H: c.H, image: c.image, name: c.name });
var chk = (id) => !!($(id) && $(id).checked);
function itersValue() {
  const v = Math.round(+$("pIters").value || 0);
  return Math.max(100, Math.min(2e5, v));
}

/* ---- splat budget ------------------------------------------------------
 * The budget slider used to run 6,000 to 40,000 LINEARLY, and 40k was the
 * ceiling on the whole trainer — not because anything in the pipeline
 * required it (the GPU tile sort sizes itself from a measured entry count,
 * and the buffers grow in 8192-splat chunks), but simply because that was
 * where the input stopped.
 *
 * A linear slider cannot cover the useful range. Reference 3DGS results are
 * trained at 1-3 M splats; a 5,000-splat draft and a 2,000,000-splat run are
 * both legitimate, and they are a factor of 400 apart. Linear steps that give
 * useful resolution near 10k give a slider with 400 positions of which the
 * first three matter. So the slider position is now an EXPONENT: equal travel
 * multiplies the count by a constant factor, which is how the control is
 * actually used ("about twice as many").
 */
const BUDGET_MIN = 5000, BUDGET_MAX = 2000000;
const BUDGET_RATIO = BUDGET_MAX / BUDGET_MIN;
function budgetFromSlider(pos) {
  const t = Math.max(0, Math.min(1000, +pos || 0)) / 1000;
  const raw = BUDGET_MIN * Math.pow(BUDGET_RATIO, t);
  // snap to a readable step so the label does not read "23,847"
  const mag = Math.pow(10, Math.floor(Math.log10(raw)) - 1);
  return Math.max(BUDGET_MIN, Math.min(BUDGET_MAX, Math.round(raw / mag) * mag));
}
function sliderFromBudget(count) {
  const c = Math.max(BUDGET_MIN, Math.min(BUDGET_MAX, +count || BUDGET_MIN));
  return Math.round(1000 * Math.log(c / BUDGET_MIN) / Math.log(BUDGET_RATIO));
}
const budgetValue = () => budgetFromSlider($("pBudget").value);
const fmtBudget = (n) => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 2 : 0) + "M" : (n / 1e3).toFixed(n % 1e3 ? 1 : 0) + "k";
/* Hard ceiling on the population, four times the target — the same capMult
 * Splat.js uses. It used to be pinned at 400,000 no matter what the budget
 * said, so raising the target above that did nothing. */
/* ...and never past what this machine can hold. The binding-size clamp in the
 * worker is about the largest single GPU buffer; this one is about the whole
 * tab, and on a phone it is the one that bites first. */
const deviceCeiling = () => (window.SplatDevice ? window.SplatDevice.gaussianCeiling() : Infinity);
const ceilMult = () => ($("pCeil") ? +$("pCeil").value : 4);
const maxGaussiansFor = (target) => Math.min(Math.max(50000, Math.round(target * ceilMult())), deviceCeiling());

function buildConfig() {
  const iters = itersValue();
  return {
    totalIters: iters,
    lambdaSSIM: +$("pLambda").value,
    shDegree: +$("pSh").value,
    densifyTargetCount: budgetValue(),
    maxGaussians: maxGaussiansFor(budgetValue()),
    densityPolicy: $("pDensity") ? $("pDensity").value : "classic",
    gradThreshold: +$("pGrad").value * gradUnit(),
    densifySignal: $("pSignal") ? $("pSignal").value : "reference",
    backend: $("pBackend") ? $("pBackend").value : "auto",
    recipe: $("pRecipe") ? $("pRecipe").value : "original",
    opacityControl: $("pOpacity") ? $("pOpacity").value : "reset",
    posLr0: +$("pPosLr").value * 1e-4,
    densifyFrom: $("pDensify").checked ? 400 : 1e9,
    // densifyUntil / opacityResetInterval are deliberately NOT pinned here: the
    // trainer derives them from totalIters and re-derives them whenever the
    // budget changes. Passing them explicitly would freeze them at their
    // load-time values, which is the bug this whole path used to have.
    densifyInterval: 100,
    previewEvery: 16,
    initOpacity: 0.1,
    viewsPerStep: $("pViews") ? +$("pViews").value : 1,
    lossOnGPU: chk("pGpuLoss"),
    residentGPU: chk("pResident"),
    progressive: chk("pProgressive"),
    sparseAdam: chk("pSparse"),
    fastSort: chk("pFastSort"),
    backend: chk("pForceCpu") ? "cpu" : "auto",
    bg: state.scene ? state.scene.bg : [0.02, 0.02, 0.03]
  };
}
$("startBtn").addEventListener("click", () => {
  state.running = true;
  worker.postMessage({ type: "start", patch: liveTrainerPatch() });
  enable(["startBtn"], false);
  enable(["pauseBtn"], true);
  log("training started", "ph");
});
$("pauseBtn").addEventListener("click", () => {
  state.running = false;
  worker.postMessage({ type: "pause" });
  enable(["startBtn"], true);
  enable(["pauseBtn"], false);
  log("paused", "am");
});
$("resetBtn").addEventListener("click", () => {
  if (state.scene) loadScene(state.scene, state.target);
  log("reset");
});
$("plyBtn").addEventListener("click", () => openExportModal("ply"));
$("splatBtn").addEventListener("click", () => openExportModal("splat"));
bindSlider("pIters", "vIters", (v) => (+v).toLocaleString());
/* bindSlider only updates on input, so the readout kept whatever the HTML was
 * authored with — the label said 5,000 while the field said 30,000, and the
 * field is what trains. Sync every bound readout once at startup so the two
 * can never disagree on load. */
for (const id of ["pIters", "pBudget", "pSh", "pLambda", "pGrad", "pPosLr", "pViews"])
  if ($(id)) $(id).dispatchEvent(new Event("input"));
bindSlider("pSh", "vSh", (v) => v);
bindSlider("pBudget", "vBudget", (v) => fmtBudget(budgetFromSlider(v)));
if (window.SplatDevice && window.SplatDevice.isMobileClass()) {
  // 200k is 500 MB before the first photo decodes; a phone starts at Draft,
  // and at 5k iterations rather than the desktop's reference 30k
  $("pIters").value = "5000"; $("pIters").dispatchEvent(new Event("change"));
  $("pBudget").value = String(sliderFromBudget(30000));
  $("pBudget").dispatchEvent(new Event("input"));
  const sh = $("pSh"); if (sh) { sh.value = "0"; sh.dispatchEvent(new Event("input")); }
}
var PRESET_HINTS = {
  "0|30000": "Draft \xB7 RGB \u2014 30k splats. No view-dependent colour; lowest cost per step.",
  "2|100000": "Balanced \u2014 SH 2 \xB7 100k splats. View-dependent colour; SH bands fade in over the run.",
  "3|300000": "Showcase \u2014 SH 3 \xB7 300k splats. About where the author reported results looking good."
};
function syncPresetHighlight() {
  const key = $("pSh").value + "|" + budgetValue();
  document.querySelectorAll(".preset").forEach((b) => b.classList.toggle("preset-on", b.dataset.sh + "|" + b.dataset.budget === key));
  if (PRESET_HINTS[key]) $("presetHint").textContent = PRESET_HINTS[key];
}
document.querySelectorAll(".preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("pSh").value = btn.dataset.sh;
    $("pBudget").value = String(sliderFromBudget(+btn.dataset.budget));
    $("pSh").dispatchEvent(new Event("input"));
    $("pBudget").dispatchEvent(new Event("input"));
    syncPresetHighlight();
  });
});
["pSh", "pBudget"].forEach((id) => $(id).addEventListener("input", syncPresetHighlight));
bindSlider("pLambda", "vLambda", (v) => (+v).toFixed(2));
bindSlider("pGrad", "vGrad", (v) => (+v).toFixed(1));
bindSlider("pCeil", "vCeil", (v) => {
  const cap = window.SplatDevice ? window.SplatDevice.gaussianCeiling() : Infinity;
  const want = Math.round(budgetValue() * +v);
  return `${v}× budget = ${fmtBudget(want)}` + (want > cap ? ` → capped at ${fmtBudget(cap)}` : "");
});
if ($("pBudget")) $("pBudget").addEventListener("input", () => $("pCeil") && $("pCeil").dispatchEvent(new Event("input")));

/* The recipe sets the three method controls and greys them out; Custom
 * releases them. The values shown are what the worker will actually use. */
const RECIPE_UI = {
  original:  { pDensity: "classic", pOpacity: "reset",       pSignal: "legacy" },
  reference: { pDensity: "classic", pOpacity: "reset",       pSignal: "reference" },
  mcmc:      { pDensity: "mcmc",    pOpacity: "regulariser", pSignal: "reference" },
};
function applyRecipeUI() {
  const r = $("pRecipe") ? $("pRecipe").value : "original";
  const custom = r === "custom";
  for (const id of ["pDensity", "pOpacity", "pSignal"]) {
    const el = $(id); if (!el) continue;
    if (!custom && RECIPE_UI[r]) { el.value = RECIPE_UI[r][id]; if (id === "pSignal") el.dispatchEvent(new Event("change")); }
    el.disabled = !custom;
  }
}
if ($("pRecipe")) { $("pRecipe").addEventListener("change", applyRecipeUI); applyRecipeUI(); }
/* The two densification statistics live in different units — the reference's
 * is w.r.t. NDC, the legacy one is pixel-space sums — so the threshold slider
 * re-scales itself when the signal changes, to each one's sensible range. */
const GRAD_UNITS = {
  reference: { unit: 1e-4, label: "Densify gradient ×10⁻⁴", min: 0.5, max: 10, step: 0.1, value: 2 },
  legacy:    { unit: 1e-6, label: "Densify gradient ×10⁻⁶", min: 1,   max: 30, step: 0.5, value: 6 },
};
function gradUnit() { return GRAD_UNITS[$("pSignal") ? $("pSignal").value : "reference"].unit; }
if ($("pSignal")) $("pSignal").addEventListener("change", () => {
  const u = GRAD_UNITS[$("pSignal").value], g = $("pGrad");
  $("lGrad").textContent = u.label;
  g.min = u.min; g.max = u.max; g.step = u.step; g.value = u.value;
  g.dispatchEvent(new Event("input"));
});
bindSlider("pPosLr", "vPosLr", (v) => (+v).toFixed(1));
if ($("pViews")) bindSlider("pViews", "vViews", (v) => `${v}\xD7`);
function bindSlider(id, out, fmt) {
  const el = $(id);
  if (!el) return;
  const push = () => {
    if (out) $(out).textContent = fmt(el.value);
    if (state.scene) worker.postMessage({ type: "setConfig", patch: liveTrainerPatch() });
  };
  el.addEventListener("input", push);
  el.addEventListener("change", push);
}
["pProgressive", "pSparse", "pFastSort"].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("change", () => {
    if (state.scene) worker.postMessage({ type: "setConfig", patch: liveTrainerPatch() });
  });
});
document.querySelectorAll(".iterset").forEach((b) => {
  b.addEventListener("click", () => {
    $("pIters").value = b.dataset.iters;
    $("pIters").dispatchEvent(new Event("change"));
  });
});
function liveTrainerPatch() {
  return {
    lambdaSSIM: +$("pLambda").value,
    gradThreshold: +$("pGrad").value * gradUnit(),
    densifySignal: $("pSignal") ? $("pSignal").value : "reference",
    backend: $("pBackend") ? $("pBackend").value : "auto",
    recipe: $("pRecipe") ? $("pRecipe").value : "original",
    opacityControl: $("pOpacity") ? $("pOpacity").value : "reset",
    totalIters: itersValue(),
    viewsPerStep: $("pViews") ? Math.max(1, +$("pViews").value) : 1,
    shDegree: +$("pSh").value,
    densifyTargetCount: budgetValue(),
    maxGaussians: maxGaussiansFor(budgetValue()),
    densityPolicy: $("pDensity") ? $("pDensity").value : "classic",
    progressive: chk("pProgressive"),
    sparseAdam: chk("pSparse"),
    fastSort: chk("pFastSort")
  };
}
function currentExportOpts() {
  return {
    maxCount: +$("exCount").value | 0,
    minOpacity: +$("exOpacity").value,
    minScale: +$("exMinScale").value * 1e-3,
    maxScale: +$("exMaxScale").value * 1e-3,
    method: $("exMethod").value
  };
}
function refreshExportPreview() {
  const snap = state.snapshot;
  if (!snap) return;
  const opts = currentExportOpts();
  const { total, kept } = exportStats(snap, opts);
  $("exKept").textContent = kept.toLocaleString();
  $("exTotal").textContent = total.toLocaleString();
  const pct = total ? Math.round(kept / total * 100) : 0;
  $("exKeptBar").style.width = pct + "%";
  $("exReduce").textContent = total ? `${100 - pct}% smaller` : "";
}
function openExportModal(kind) {
  if (!state.snapshot) {
    toast("nothing to export yet", true);
    return;
  }
  state._exportKind = kind;
  const total = state.snapshot.count;
  $("exTitle").textContent = kind === "ply" ? "Export point cloud (.ply)" : "Export scene (.splat)";
  const c = $("exCount");
  c.max = total;
  c.value = total;
  $("exCountVal").textContent = "all";
  $("exOpacity").value = kind === "ply" ? 0.1 : 0.02;
  $("exOpacityVal").textContent = (+$("exOpacity").value).toFixed(2);
  $("exMinScale").value = 0;
  $("exMinScaleVal").textContent = "0";
  $("exMaxScale").value = 0;
  $("exMaxScaleVal").textContent = "off";
  $("exMethod").value = "importance";
  refreshExportPreview();
  $("exportModal").hidden = false;
}
function closeExportModal() {
  $("exportModal").hidden = true;
}
function bindExportKnob(id, out, fmt) {
  const el = $(id);
  el.addEventListener("input", () => {
    $(out).textContent = fmt(el.value);
    refreshExportPreview();
  });
}
bindExportKnob("exCount", "exCountVal", (v) => +v >= +$("exCount").max ? "all" : (+v).toLocaleString());
bindExportKnob("exOpacity", "exOpacityVal", (v) => (+v).toFixed(2));
bindExportKnob("exMinScale", "exMinScaleVal", (v) => +v === 0 ? "0" : (+v).toFixed(1));
bindExportKnob("exMaxScale", "exMaxScaleVal", (v) => +v === 0 ? "off" : (+v).toFixed(1));
$("exMethod").addEventListener("change", refreshExportPreview);
$("exCancel").addEventListener("click", closeExportModal);
$("exportModal").addEventListener("click", (e) => {
  if (e.target.id === "exportModal") closeExportModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("exportModal").hidden) closeExportModal();
});
$("exConfirm").addEventListener("click", () => {
  const opts = currentExportOpts();
  if (+$("exCount").value >= +$("exCount").max) opts.maxCount = 0;
  if (opts.maxScale === 0) opts.maxScale = Infinity;
  state._pendingExport = { kind: state._exportKind, opts };
  closeExportModal();
  worker.postMessage({ type: "exportModel" });
});
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === "ready") {
    state.extent = m.extent;
    log(`model initialized \xB7 <span class="ph">${m.count}</span> gaussians` + (m.augmented ? ` (incl. <span class="ph">${m.augmented}</span> background/gap seeds \u2014 coverage for regions the SfM cloud misses)` : ""));
    if (m.backend) {
      $("backendName").textContent = m.backend === "webgpu" ? "webgpu (train + render)" : "cpu (worker)";
      log(`training backend: <span class="ph">${m.backend === "webgpu" ? "WebGPU compute" : "CPU"}</span>`);
      if (m.flags) log(`gpu paths \u2014 sort:${m.flags.gpuSort ? "on" : "off"} \xB7 backward:${m.flags.tiledFP ? "fixed-point" : m.flags.tiledGrad ? "tiled" : "basic"} \xB7 loss:${m.flags.lossGPU ? "ready" : "off"} \xB7 resident:${m.flags.resident ? "on" : "off"} \xB7 sparse-adam:${m.flags.sparseAdam ? "on" : "off"} \xB7 coarse-to-fine:${m.flags.progressive ? "on" : "off"}`, "am");
    }
    if (m.schedule) logSchedule(m.schedule);
    requestSnapshot();
  } else if (m.type === "progress") {
    updateTelemetry(m);
    if (m.preview) {
      drawImageToCanvas($("renderCanvas"), m.preview.image, m.preview.W, m.preview.H);
      $("rendTag").textContent = "iter " + m.iter;
      const cam = state.scene.cameras.find((c) => c.name === m.preview.gtName) || state.scene.cameras[0];
      drawImageToCanvas($("gtCanvas"), cam.image, state.scene.W, state.scene.H);
      $("capName").textContent = " " + (cam.name || "");
    }
    if (m.iter - (state._lastSnapIter ?? -1e9) >= 24) requestSnapshot(m.iter);
  } else if (m.type === "model") {
    state.snapshot = m;
    if (state.gpu) {
      state.gpu.setModel(m);
      renderOrbit();
    }
    if (state._pendingExport) {
      const { kind, opts } = state._pendingExport;
      const blob = kind === "ply" ? exportPointsPLY(m, opts) : exportSplat(m, opts);
      download(blob, kind === "ply" ? "splat_points.ply" : "scene.splat");
      toast(`saved ${kind === "ply" ? "point cloud (.ply)" : "scene (.splat)"}`);
      state._pendingExport = null;
    }
  } else if (m.type === "previewPose") {
    if (m.reqId === state.poseReqId) drawImageToCanvas($("orbitCanvas"), m.image, m.W, m.H, true);
  } else if (m.type === "diag") {
    log(m.msg, m.level === "error" ? "am" : m.level === "warn" ? "am" : "ph");
    if (m.level === "error") toast(m.msg, true);
  } else if (m.type === "trainError") {
    state.running = false;
    enable(["startBtn"], true);
    enable(["pauseBtn"], false);
    enable(["plyBtn", "splatBtn"], true);
    log(`TRAINING STOPPED at iteration ${m.iter}: ${m.msg}`, "am");
    if (m.deviceLost) log("the exported model reflects iteration " + m.iter + " only \u2014 it is not a finished reconstruction", "am");
    toast("training stopped \u2014 see the log", true);
  } else if (m.type === "schedule") {
    logSchedule(m.schedule);
  } else if (m.type === "atLimit") {
    state.running = false;
    enable(["startBtn"], true);
    enable(["pauseBtn"], false);
    log(`already at the iteration budget (${m.iter} / ${m.totalIters}) \u2014 raise "Iterations" to continue`, "am");
    toast("raise Iterations to train further", true);
  } else if (m.type === "done") {
    state.running = false;
    enable(["startBtn"], true);
    enable(["pauseBtn"], false);
    enable(["plyBtn", "splatBtn"], true);
    log(`training complete at ${m.iter} iterations \u2014 raise "Iterations" and press Start to continue`, "ph");
    toast("training complete \u2014 export ready");
  }
};
function logSchedule(sc) {
  if (!sc) return;
  const key = JSON.stringify(sc);
  if (state._lastSchedKey === key) return;
  state._lastSchedKey = key;
  log(`schedule \u2014 iters ${sc.totalIters} \xB7 densify ${sc.densifyFrom}\u2013${sc.densifyUntil} \xB7 opacity reset every ${sc.opacityResetInterval} \xB7 SH band every ${sc.shWarmupEvery} (max ${sc.shMaxDegree})` + (sc.maxResLevel > 1 ? ` \xB7 coarse-to-fine from 1/${sc.maxResLevel}` : ""), "am");
  if (sc.recipe)
    log(`training recipe: ${ { original: "WebSplat original (pre-1.1 trainer)", reference: "Reference 3DGS", mcmc: "MCMC (Splat.js / 3DGS-MCMC)", custom: "Custom" }[sc.recipe] } · binning ${sc.fixedRadius ? "fixed 3σ" : "opacity-aware"} · scale floor ${sc.scaleFloor ? "on" : "off"} · thresholds from the ${sc.extentMode === "scene" ? "scene" : "camera hull"}`, "am");
  if (sc.densifySignal)
    log(`densify signal: ${sc.densifySignal === "legacy" ? "Legacy (per-pixel |gradient| sum, pixel units)" : "Reference 3DGS (norm of net screen gradient, NDC)"} · threshold ${sc.gradThreshold.toExponential(1)}`, "am");
  if (sc.densityPolicy)
    log(`density control: ${{ bounded: "Bounded (never delete for size; split the worst 15%/pass)", mcmc: "MCMC (Splat.js: grow from donors, relocate the dead; no gradient or size rules)" }[sc.densityPolicy] || "Classic (reference 3DGS: split past the size limit, delete past 2.5x)"}`, "am");
  if (sc.extent)
    log(`scene extent ${sc.extent.toFixed(2)} m from the ${sc.extentFrom === "points" ? "point cloud" : "camera hull"}${sc.extentCam && sc.extentPts ? ` (cameras ${sc.extentCam.toFixed(2)} m, points ${sc.extentPts.toFixed(2)} m)` : ""} · clone/split line ${(0.01 * sc.extent * 100).toFixed(1)} cm · size limit ${(0.1 * sc.extent * 100).toFixed(0)} cm${sc.extentFrom === "points" ? " — inside-out capture: the reference's camera-hull extent would have been ~" + (sc.extentPts / sc.extentCam).toFixed(1) + "x too small" : ""}`, "am");
  if (sc.lrExtent && sc.posLr0)
    log(`position LR ${sc.posLr0.toExponential(2)} from the camera hull ${sc.lrExtent.toFixed(2)} m (the reference's spatial_lr_scale) — geometry thresholds use the wider extent above, the learning rate does not`, "am");
  if (sc.opacityControl)
    log(`opacity control: ${sc.opacityControl === "regulariser" ? `L1 regulariser λ ${sc.opacityReg}, no reset` : "reset to 0.01 every " + sc.opacityResetInterval} · scale floor ${sc.minScale ? sc.minScale.toExponential(2) : "off"}`, "am");
  if (sc.densifyTargetCount)
    log(`splat budget \u2014 target ${fmtBudget(sc.densifyTargetCount)} \xB7 hard ceiling ${fmtBudget(sc.maxGaussians)}. Growth slows from 15% to 5% per densify pass once the target is passed; the ceiling stops it.`, "am");
  if (sc.clampedBudget)
    log(`ceiling clamped to ${fmtBudget(sc.clampedBudget.got)} (asked ${fmtBudget(sc.clampedBudget.asked)}): that is what this GPU's storage-binding limit can hold. Growth stops there; nothing is removed.`, "am");
  if (window.SplatDevice) {
    const d = window.SplatDevice.describeDevice();
    if (sc.maxGaussians >= d.gaussianCeiling)
      log(`memory ceiling: ${fmtBudget(d.gaussianCeiling)} gaussians on this ${d.label} (${d.memoryBudgetMB} MB at ~2.5 KB each). The budget slider can ask for more; it will not get it. Raising it past this on a phone kills the tab with no error.`, "am");
  }
  if (sc.iter != null && sc.iter > sc.densifyUntil)
    log(`densification window (${sc.densifyFrom}\u2013${sc.densifyUntil}) is already past at iteration ${sc.iter} \u2014 continuing refines the existing gaussians (sharpness) without adding new ones. For more splats, press Reset and start fresh with the larger budget.`, "am");
  if (sc.shPinnedByResident)
    log("GPU-resident run: SH degree is fixed at its start-of-run value (device buffers are sized once) \u2014 restart to change it", "am");
}
function requestSnapshot(iter) {
  state._lastSnapIter = iter ?? state._curIter ?? 0;
  worker.postMessage({ type: "exportModel" });
}
function updateTelemetry(m) {
  state._curIter = m.iter;
  $("mLoss").textContent = m.loss.toFixed(4);
  $("mIter").textContent = m.totalIters ? `${m.iter} / ${m.totalIters}` : m.iter;
  if (m.levelChanged) {
    log(m.levelChanged > 1 ? `resolution: training at 1/${m.levelChanged} scale (coarse-to-fine warm-up)` : "resolution: full scale", "ph");
  }
  if (m.shDegree !== void 0 && m.shDegree !== state._lastShDeg) {
    state._lastShDeg = m.shDegree;
    if (m.shDegree > 0) log(`spherical harmonics: band ${m.shDegree} active`, "ph");
  }
  $("mCount").textContent = m.count.toLocaleString();
  $("mSpeed").textContent = m.itPerSec >= 10 ? m.itPerSec.toFixed(0) : m.itPerSec.toFixed(2);
  if (m.note) log(m.note, "am");
  if (m.note && /opacity reset/.test(m.note))
    log(`  if that dip is costing you more than the pruning is worth, switch Advanced \u2192 Opacity control to "L1 regulariser" \u2014 same job, applied continuously, no spike`, "am");
  if (m.densify) {
    const g = m.densify;
    log(`densify: ${g.before}\u2192${g.after} (+${g.clones} clone \xB7 +${g.splits} split \xB7 \u2212${g.prunes} prune${g.relocations ? ` \xB7 \u21BB${g.relocations} relocated` : ""}) \xB7 avgGrad p50 ${g.p50.toExponential(1)} p90 ${g.p90.toExponential(1)} p99 ${g.p99.toExponential(1)} \xB7 thr ${g.effThresh.toExponential(1)}`, "ph");
    if (g.sizeViolators > g.sizeBudget * 4)
      log(`  ${g.sizeViolators.toLocaleString()} gaussians exceed the size limit but only ${g.sizeBudget.toLocaleString()} were split this pass. That is normal for an interior scene — walls are naturally described by patches larger than the on-screen limit — and the budget is what stops the population exploding into wall fragments.`, "am");
  }
  if (m.lossBad && !state._loggedLossBad) {
    state._loggedLossBad = true;
    log("GPU loss disagreed with CPU on this hardware \u2014 using the CPU loss (quality preserved, slower)", "am");
  }
  if (m.timing && !state._loggedTiming) {
    state._loggedTiming = true;
    const t = m.timing;
    log(`per-step timing (ms): render ${t.render.toFixed(1)} \xB7 loss ${t.loss.toFixed(1)} \xB7 backward ${t.backward.toFixed(1)} \xB7 optim ${t.opt.toFixed(1)}`, "am");
  }
  const psnr = m.l1 > 0 ? 20 * Math.log10(1) - 10 * Math.log10(Math.max(1e-6, m.l1 * m.l1)) : 0;
  $("mPsnr").textContent = psnr.toFixed(1);
  state.lossHist.push(m.loss);
  if (state.lossHist.length > 400) state.lossHist.shift();
  enable(["plyBtn", "splatBtn"], true);
  drawScope();
}
function drawScope() {
  const cv = $("scopeCanvas"), g = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "rgba(60,64,67,0.10)";
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += W / 8) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += H / 4) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  const h = state.lossHist;
  if (h.length < 2) return;
  const max = Math.max(...h), min = Math.min(...h);
  const span = max - min || 1e-6;
  $("scopeScale").textContent = `${min.toFixed(3)}\u2013${max.toFixed(3)}`;
  const pt = (i) => [i / (h.length - 1) * W, H - (h[i] - min) / span * (H - 14) - 7];
  g.beginPath();
  g.moveTo(0, H);
  for (let i = 0; i < h.length; i++) {
    const [x, y] = pt(i);
    g.lineTo(x, y);
  }
  g.lineTo(W, H);
  g.closePath();
  g.fillStyle = "rgba(26,115,232,0.10)";
  g.fill();
  /* Each sample is the loss of ONE randomly chosen view, and views differ —
   * a close-up of a textured wall and a view of flat ceiling can sit a factor
   * of two apart on the same model. So the raw trace always zig-zags, and
   * "the loss goes up and down" is the view order, not the training. The
   * raw trace is drawn faint; a 25-sample moving average carries the trend. */
  g.strokeStyle = "rgba(26,115,232,0.35)";
  g.lineWidth = 1;
  g.lineJoin = "round";
  g.beginPath();
  for (let i = 0; i < h.length; i++) {
    const [x, y] = pt(i);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  const K = Math.min(25, Math.max(3, h.length >> 2));
  g.strokeStyle = "#1a73e8";
  g.lineWidth = 2.5;
  g.beginPath();
  let acc = 0;
  for (let i = 0; i < h.length; i++) {
    acc += h[i]; if (i >= K) acc -= h[i - K];
    const n = Math.min(i + 1, K), avg = acc / n;
    const x = i / (h.length - 1) * W, y = H - (avg - min) / span * (H - 14) - 7;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
}
var orbitCanvas = $("orbitCanvas");
function orbitCamera() {
  const { az, el, rad } = state.orbit;
  let T = state.target;
  let eye;
  if (state.insideOut) {
    /* Inside a room the useful views are the ones the photos were taken from:
     * standing near the middle, looking OUT at the walls. Orbiting around the
     * centroid looks at the air in the middle of the room — the one place the
     * model has nothing — with the walls 3 m behind it, which reads as fog.
     * So for an inside-out capture the eye stays at the capture centroid and
     * drag turns the head; scroll steps forward or back along the view. */
    const dir = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const c = state.target;
    const step = (state.orbit.home ? state.orbit.home.rad : rad) - rad;   // scroll = walk along the view
    eye = [c[0] + dir[0] * step, c[1] + dir[1] * step, c[2] + dir[2] * step];
    T = [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]];
  } else {
    eye = [T[0] + rad * Math.cos(az) * Math.cos(el), T[1] + rad * Math.sin(el), T[2] + rad * Math.sin(az) * Math.cos(el)];
  }
  const W = orbitCanvas.width, H = orbitCanvas.height;
  return lookAt(eye, T, { f: 0.9 * W, W, H });
}
function cpuPreview() {
  if (!state.snapshot) return;
  const cam = orbitCamera();
  state.poseReqId++;
  worker.postMessage({ type: "renderPose", reqId: state.poseReqId, cam: serializeCamera({ ...cam, image: null }) });
}
function renderOrbit() {
  if (state.gpu) {
    if (state.snapshot) state.gpu.render(orbitCamera());
    return;
  }
  cpuPreview();
}
orbitCanvas.addEventListener("pointerdown", (e) => {
  state.drag = { x: e.clientX, y: e.clientY };
  orbitCanvas.setPointerCapture(e.pointerId);
});
orbitCanvas.addEventListener("pointermove", (e) => {
  if (!state.drag) return;
  const dx = e.clientX - state.drag.x, dy = e.clientY - state.drag.y;
  state.drag = { x: e.clientX, y: e.clientY };
  state.orbit.az -= dx * 8e-3;
  state.orbit.el = clamp2(state.orbit.el + dy * 8e-3, -1.4, 1.4);
  renderOrbit();
});
orbitCanvas.addEventListener("pointerup", () => state.drag = null);
orbitCanvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  state.orbit.rad = clamp2(state.orbit.rad * (1 + e.deltaY * 1e-3), state.orbit.min ?? 0.5, state.orbit.max ?? 40);
  renderOrbit();
}, { passive: false });
var clamp2 = (x, a, b) => Math.min(b, Math.max(a, x));
function enable(ids, on) {
  ids.forEach((id) => $(id).disabled = !on);
}
function drawImageToCanvas(cv, image, W, H, resize = false) {
  if (resize && (cv.width !== W || cv.height !== H)) {
    cv.width = W;
    cv.height = H;
  }
  const g = cv.getContext("2d");
  if (!g) return;
  g.putImageData(imageToImageData(image, W, H), 0, 0);
}

