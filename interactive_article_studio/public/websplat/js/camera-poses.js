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
async function saveHandoff(payload) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(payload, KEY);
    tx.oncomplete = () => {
      db.close();
      res(true);
    };
    tx.onerror = () => rej(tx.error);
  });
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
    const radius = Math.ceil(3 * Math.sqrt(lambda));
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

// src/core/sfm/colmap.js
function quatToR2(qw, qx, qy, qz) {
  const n = Math.hypot(qw, qx, qy, qz) || 1;
  qw /= n;
  qx /= n;
  qy /= n;
  qz /= n;
  return [
    1 - 2 * (qy * qy + qz * qz),
    2 * (qx * qy - qw * qz),
    2 * (qx * qz + qw * qy),
    2 * (qx * qy + qw * qz),
    1 - 2 * (qx * qx + qz * qz),
    2 * (qy * qz - qw * qx),
    2 * (qx * qz - qw * qy),
    2 * (qy * qz + qw * qx),
    1 - 2 * (qx * qx + qy * qy)
  ];
}
function parseCameras(text) {
  const cams = {};
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/);
    const id = +p[0], model = p[1], W = +p[2], H = +p[3];
    const params = p.slice(4).map(Number);
    let f, cx, cy;
    if (model === "SIMPLE_PINHOLE" || model === "SIMPLE_RADIAL" || model === "RADIAL") {
      [f, cx, cy] = params;
    } else if (model === "PINHOLE" || model === "OPENCV" || model === "FULL_OPENCV") {
      f = params[0];
      cx = params[2];
      cy = params[3];
    } else {
      f = params[0];
      cx = params[1] ?? W / 2;
      cy = params[2] ?? H / 2;
    }
    cams[id] = { f, cx, cy, W, H };
  }
  return cams;
}
function parseImages(text, cams) {
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 10) continue;
    const [qw, qx, qy, qz, tx, ty, tz] = p.slice(1, 8).map(Number);
    const camId = +p[8], name = p.slice(9).join(" ");
    const cam = cams[camId] || Object.values(cams)[0];
    out.push({
      name: name.replace(/\.[^.]+$/, ""),
      R: quatToR2(qw, qx, qy, qz),
      t: [tx, ty, tz],
      f: cam.f,
      cx: cam.cx,
      cy: cam.cy,
      W: cam.W,
      H: cam.H
    });
    i++;
  }
  return out;
}
function parsePoints3D(text) {
  const points = [], colors = [];
  if (!text) return { points, colors };
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/).map(Number);
    points.push([p[1], p[2], p[3]]);
    colors.push([p[4] / 255, p[5] / 255, p[6] / 255]);
  }
  return { points, colors };
}
function parseColmap(files) {
  if (!files.cameras || !files.images) throw new Error("COLMAP import needs cameras.txt and images.txt.");
  const cams = parseCameras(files.cameras);
  const cameras = parseImages(files.images, cams);
  if (!cameras.length) throw new Error("No camera poses found in images.txt.");
  let { points, colors } = parsePoints3D(files.points3D);
  const W = cameras[0].W, H = cameras[0].H;
  if (!points.length) {
    const c0 = cameras[0];
    for (let i = 0; i < 400; i++) {
      const X = [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2];
      points.push(X);
      colors.push([0.5, 0.5, 0.5]);
    }
  }
  return { W, H, bg: [0.02, 0.02, 0.03], cameras, points, colors, generator: "colmap", version: 1 };
}

// src/core/sfm/features.js
function makePattern() {
  let s = 2654435769 >>> 0;
  const rnd2 = () => {
    s = s * 1664525 + 1013904223 >>> 0;
    return s / 4294967296;
  };
  const gauss = () => {
    let u = rnd2() || 1e-9, v = rnd2();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const pat = new Int8Array(256 * 4);
  const R = 13;
  const clip = (x) => Math.max(-R, Math.min(R, Math.round(x)));
  for (let i = 0; i < 256; i++) {
    let ax, ay, bx, by;
    do {
      ax = clip(gauss() * R * 0.5);
      ay = clip(gauss() * R * 0.5);
      bx = clip(gauss() * R * 0.5);
      by = clip(gauss() * R * 0.5);
    } while (ax === bx && ay === by);
    pat[4 * i] = ax;
    pat[4 * i + 1] = ay;
    pat[4 * i + 2] = bx;
    pat[4 * i + 3] = by;
  }
  return pat;
}
var PATTERN = makePattern();
var ORI_R = 15;
var ORI_UMAX = (() => {
  const u = new Int32Array(ORI_R + 1);
  for (let v = 0; v <= ORI_R; v++) u[v] = Math.floor(Math.sqrt(ORI_R * ORI_R - v * v) + 0.5);
  return u;
})();

// src/core/sfm/mathutil.js
var _rngState = 0;
function rng() {
  if (_rngState === 0) return Math.random();
  _rngState = _rngState * 1664525 + 1013904223 >>> 0;
  return _rngState / 4294967296;
}
function jacobiEigen(Ain, n) {
  const A = Float64Array.from(Ain);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q] * A[p * n + q];
    if (off < 1e-24) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q];
        if (Math.abs(apq) < 1e-15) continue;
        const app = A[p * n + p], aqq = A[q * n + q];
        const tau = (aqq - app) / (2 * apq);
        const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k * n + p], akq = A[k * n + q];
          A[k * n + p] = c * akp - s * akq;
          A[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p * n + k], aqk = A[q * n + k];
          A[p * n + k] = c * apk - s * aqk;
          A[q * n + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k * n + p], vkq = V[k * n + q];
          V[k * n + p] = c * vkp - s * vkq;
          V[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const values = new Float64Array(n);
  for (let i = 0; i < n; i++) values[i] = A[i * n + i];
  return { values, vectors: V };
}
function smallestEigenvector(AtA, n) {
  const { values, vectors } = jacobiEigen(AtA, n);
  let bi = 0;
  for (let i = 1; i < n; i++) if (values[i] < values[bi]) bi = i;
  const v = new Float64Array(n);
  for (let r = 0; r < n; r++) v[r] = vectors[r * n + bi];
  return v;
}
function mat3Mul(A, B) {
  const C = new Float64Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  }
  return C;
}
function mat3T(A) {
  return new Float64Array([A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]);
}
function mat3Vec(A, v) {
  return [
    A[0] * v[0] + A[1] * v[1] + A[2] * v[2],
    A[3] * v[0] + A[4] * v[1] + A[5] * v[2],
    A[6] * v[0] + A[7] * v[1] + A[8] * v[2]
  ];
}
function mat3Det(A) {
  return A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
}
function svd3(A) {
  const AtA = new Float64Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    AtA[i * 3 + j] = A[i] * A[j] + A[3 + i] * A[3 + j] + A[6 + i] * A[6 + j];
  }
  const { values, vectors } = jacobiEigen(AtA, 3);
  const idx = [0, 1, 2].sort((a, b) => values[b] - values[a]);
  const s = idx.map((i) => Math.sqrt(Math.max(0, values[i])));
  const V = new Float64Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) V[r * 3 + c] = vectors[r * 3 + idx[c]];
  const U = new Float64Array(9);
  for (let c = 0; c < 3; c++) {
    const v = [V[c], V[3 + c], V[6 + c]];
    let u = mat3Vec(A, v);
    const nrm = Math.hypot(u[0], u[1], u[2]);
    if (s[c] > 1e-9 && nrm > 1e-12) {
      u = [u[0] / nrm, u[1] / nrm, u[2] / nrm];
    } else if (c === 2) {
      u = [U[0] * U[4 + 3], 0, 0];
      const a = [U[0], U[3], U[6]], b = [U[1], U[4], U[7]];
      u = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const n2 = Math.hypot(u[0], u[1], u[2]) || 1;
      u = [u[0] / n2, u[1] / n2, u[2] / n2];
    } else {
      u = [c === 0 ? 1 : 0, c === 1 ? 1 : 0, 0];
    }
    U[c] = u[0];
    U[3 + c] = u[1];
    U[6 + c] = u[2];
  }
  return { U, s, V };
}

// src/core/sfm/geometry.js
function normPt(K, u, v) {
  return [(u - K.cx) / K.f, (v - K.cy) / K.f];
}
function eightPoint(sample) {
  const n = sample.length;
  const AtA = new Float64Array(81);
  for (let s2 = 0; s2 < n; s2++) {
    const { x1, y1, x2, y2 } = sample[s2];
    const r = [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) AtA[i * 9 + j] += r[i] * r[j];
  }
  const e = smallestEigenvector(AtA, 9);
  let E = new Float64Array(e);
  const { U, s, V } = svd3(E);
  const sm = (s[0] + s[1]) / 2;
  const S = new Float64Array([sm, 0, 0, 0, sm, 0, 0, 0, 0]);
  E = mat3Mul(mat3Mul(U, S), mat3T(V));
  return E;
}
function sampsonSq(E, p) {
  const { x1, y1, x2, y2 } = p;
  const Ex1 = [E[0] * x1 + E[1] * y1 + E[2], E[3] * x1 + E[4] * y1 + E[5], E[6] * x1 + E[7] * y1 + E[8]];
  const Etx2 = [E[0] * x2 + E[3] * y2 + E[6], E[1] * x2 + E[4] * y2 + E[7], E[2] * x2 + E[5] * y2 + E[8]];
  const num = x2 * Ex1[0] + y2 * Ex1[1] + Ex1[2];
  const den = Ex1[0] * Ex1[0] + Ex1[1] * Ex1[1] + Etx2[0] * Etx2[0] + Etx2[1] * Etx2[1];
  if (den < 1e-15) return Infinity;
  return num * num / den;
}
function estimateEssentialRANSAC(pts, thNorm, iters) {
  const n = pts.length;
  if (n < 8) return null;
  const th2 = thNorm * thNorm;
  let bestE = null, bestInl = [];
  for (let it = 0; it < iters; it++) {
    const idx = /* @__PURE__ */ new Set();
    while (idx.size < 8) idx.add(rng() * n | 0);
    const E2 = eightPoint([...idx].map((i) => pts[i]));
    const inl2 = [];
    for (let i = 0; i < n; i++) if (sampsonSq(E2, pts[i]) < th2) inl2.push(i);
    if (inl2.length > bestInl.length) {
      bestInl = inl2;
      bestE = E2;
    }
  }
  if (bestInl.length < 15) return null;
  const E = eightPoint(bestInl.map((i) => pts[i]));
  const inl = [];
  for (let i = 0; i < n; i++) if (sampsonSq(E, pts[i]) < th2) inl.push(i);
  const useE = inl.length >= bestInl.length ? E : bestE;
  const useInl = inl.length >= bestInl.length ? inl : bestInl;
  let score = 0;
  for (const i of useInl) score += 1 - Math.min(sampsonSq(useE, pts[i]), th2) / th2;
  return { E: useE, inliers: useInl, score };
}
function homographyDLT(sample) {
  const AtA = new Float64Array(81);
  for (const p of sample) {
    const { x1, y1, x2, y2 } = p;
    const rows = [
      [-x1, -y1, -1, 0, 0, 0, x2 * x1, x2 * y1, x2],
      [0, 0, 0, -x1, -y1, -1, y2 * x1, y2 * y1, y2]
    ];
    for (const r of rows) for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) AtA[i * 9 + j] += r[i] * r[j];
  }
  return new Float64Array(smallestEigenvector(AtA, 9));
}
function mat3Inv(A) {
  const d = mat3Det(A);
  if (Math.abs(d) < 1e-15) return null;
  const i = 1 / d;
  return new Float64Array([
    (A[4] * A[8] - A[5] * A[7]) * i,
    (A[2] * A[7] - A[1] * A[8]) * i,
    (A[1] * A[5] - A[2] * A[4]) * i,
    (A[5] * A[6] - A[3] * A[8]) * i,
    (A[0] * A[8] - A[2] * A[6]) * i,
    (A[2] * A[3] - A[0] * A[5]) * i,
    (A[3] * A[7] - A[4] * A[6]) * i,
    (A[1] * A[6] - A[0] * A[7]) * i,
    (A[0] * A[4] - A[1] * A[3]) * i
  ]);
}
function hTransferSq(H, Hi, p) {
  const w1 = H[6] * p.x1 + H[7] * p.y1 + H[8];
  const w2 = Hi[6] * p.x2 + Hi[7] * p.y2 + Hi[8];
  if (Math.abs(w1) < 1e-12 || Math.abs(w2) < 1e-12) return Infinity;
  const u2 = (H[0] * p.x1 + H[1] * p.y1 + H[2]) / w1, v2 = (H[3] * p.x1 + H[4] * p.y1 + H[5]) / w1;
  const u1 = (Hi[0] * p.x2 + Hi[1] * p.y2 + Hi[2]) / w2, v1 = (Hi[3] * p.x2 + Hi[4] * p.y2 + Hi[5]) / w2;
  return (u2 - p.x2) * (u2 - p.x2) + (v2 - p.y2) * (v2 - p.y2) + (u1 - p.x1) * (u1 - p.x1) + (v1 - p.y1) * (v1 - p.y1);
}
function estimateHomographyRANSAC(pts, thNorm, iters) {
  const n = pts.length;
  if (n < 8) return null;
  const th2 = 2 * thNorm * thNorm;
  let bestH = null, bestInl = [];
  for (let it = 0; it < iters; it++) {
    const idx = /* @__PURE__ */ new Set();
    while (idx.size < 4) idx.add(rng() * n | 0);
    const H2 = homographyDLT([...idx].map((i) => pts[i]));
    const Hi2 = mat3Inv(H2);
    if (!Hi2) continue;
    const inl = [];
    for (let i = 0; i < n; i++) if (hTransferSq(H2, Hi2, pts[i]) < th2) inl.push(i);
    if (inl.length > bestInl.length) {
      bestInl = inl;
      bestH = H2;
    }
  }
  if (bestInl.length < 12) return null;
  let useH = bestH, useInl = bestInl;
  const H = homographyDLT(bestInl.map((i) => pts[i]));
  const Hi = mat3Inv(H);
  if (Hi) {
    const inl = [];
    for (let i = 0; i < n; i++) if (hTransferSq(H, Hi, pts[i]) < th2) inl.push(i);
    if (inl.length >= bestInl.length) {
      useH = H;
      useInl = inl;
    }
  }
  const HiF = mat3Inv(useH);
  let score = 0;
  for (const i of useInl) score += 1 - Math.min(hTransferSq(useH, HiF, pts[i]), th2) / th2;
  return { H: useH, inliers: useInl, score };
}

// src/core/sfm/verify.js
function ransacIters(inlierRatio, sampleSize, conf = 0.9999, cap = 2e3) {
  const w = Math.max(1e-3, Math.min(0.999, inlierRatio));
  const p = Math.pow(w, sampleSize);
  if (p >= 1) return 1;
  const n = Math.log(1 - conf) / Math.log(1 - p);
  return Math.max(64, Math.min(cap, Math.ceil(n)));
}
function verifyPair(featA, featB, rawMatches, K, opts = {}) {
  const minInliers = opts.minInliers ?? 20;
  const minRatio = opts.minRatio ?? 0.25;
  const thPx = opts.thresholdPx ?? 2.5;
  if (rawMatches.length < minInliers) return null;
  const pts = rawMatches.map((m) => {
    const [x1, y1] = normPt(K, featA.kp[m[0]].x, featA.kp[m[0]].y);
    const [x2, y2] = normPt(K, featB.kp[m[1]].x, featB.kp[m[1]].y);
    return { x1, y1, x2, y2 };
  });
  const th = thPx / K.f;
  const probe = estimateEssentialRANSAC(pts, th, 96);
  const seenRatio = probe ? probe.inliers.length / pts.length : 0.2;
  const itersE = ransacIters(seenRatio, 8, 0.9999, opts.maxIters ?? 1200);
  const itersH = ransacIters(seenRatio, 4, 0.9999, opts.maxIters ?? 1200);
  const eres = estimateEssentialRANSAC(pts, th, itersE);
  const hres = estimateHomographyRANSAC(pts, th, itersH);
  const sE = eres ? eres.score : 0;
  const sH = hres ? hres.score : 0;
  if (!eres && !hres) return null;
  const rH = sE + sH > 0 ? sH / (sE + sH) : 0;
  const useH = rH > 0.45 && hres;
  const chosen = useH ? hres : eres || hres;
  if (!chosen) return null;
  const inl = chosen.inliers;
  const ratio = inl.length / pts.length;
  if (inl.length < minInliers || ratio < minRatio) return null;
  return {
    matches: inl.map((i) => rawMatches[i]),
    inliers: inl.length,
    model: useH ? "H" : "E",
    ratio
  };
}

// src/core/sfm/pipeline.js
function intrinsics(W, H, hfovDeg) {
  return { f: W / 2 / Math.tan(hfovDeg * Math.PI / 360), cx: W / 2, cy: H / 2 };
}

// src/core/sfm/opencv_features.js
var CV = () => (typeof self !== "undefined" ? self : globalThis).cv;
function cvReady() {
  const cv = CV();
  return !!(cv && cv.Mat && cv.ORB);
}
var _loading = null;
function loadOpenCV(url = "opencv.js", onTick = null, { timeoutMs = 6e4 } = {}) {
  if (cvReady()) return Promise.resolve(true);
  if (_loading) return _loading;
  _loading = new Promise((resolve, reject) => {
    const g = typeof self !== "undefined" ? self : globalThis;
    let settled = false;
    const done = (ok, err) => {
      if (settled) return;
      settled = true;
      ok ? resolve(true) : reject(err);
    };
    if (typeof document !== "undefined") {
      const onMissing = () => done(false, new Error(
        `could not load ${url} \u2014 place a real opencv.js (4.5+ with features2d) next to the app, or use the built-in engine`
      ));
      const existing = [...document.getElementsByTagName("script")].find((s) => (s.src || "").split("/").pop() === url.split("/").pop());
      fetch(url, { method: "HEAD" }).then((res) => {
        if (!res.ok && res.status !== 405) onMissing();
      }).catch(() => onMissing());
      if (existing) {
        existing.addEventListener("error", onMissing);
      } else if (typeof g.cv === "undefined") {
        const s = document.createElement("script");
        s.src = url;
        s.async = true;
        s.onerror = onMissing;
        document.head.appendChild(s);
      }
    }
    let factoryTried = false;
    const t0 = Date.now();
    const tick = () => {
      if (settled) return;
      if (cvReady()) return done(true);
      const cand = g.cv;
      if (typeof cand === "function" && !factoryTried) {
        factoryTried = true;
        try {
          const out = cand();
          if (out && typeof out.then === "function") {
            out.then((m) => {
              if (m && m.Mat) g.cv = m;
            }).catch(() => {
            });
          } else if (out && out.Mat) {
            g.cv = out;
          }
        } catch (_) {
        }
      }
      if (Date.now() - t0 > timeoutMs) {
        return done(false, new Error(
          "opencv.js did not initialise in time. Make sure a valid opencv.js (4.5+ with features2d) is present in the app root."
        ));
      }
      if (onTick) onTick(Math.round((Date.now() - t0) / 1e3));
      setTimeout(tick, 100);
    };
    tick();
  });
  _loading = _loading.catch((e) => {
    _loading = null;
    throw e;
  });
  return _loading;
}
function grayMat(data, W, H) {
  const cv = CV();
  const ch = Math.round(data.length / (W * H));
  const f = data instanceof Float32Array ? 255 : 1;
  const g = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    let v = f * (0.299 * data[ch * i] + 0.587 * data[ch * i + 1] + 0.114 * data[ch * i + 2]);
    g[i] = v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }
  const m = new cv.Mat(H, W, cv.CV_8UC1);
  m.data.set(g);
  return m;
}
function descMat(feat) {
  const cv = CV();
  const binary = feat.descType === "binary";
  const m = new cv.Mat(feat.n, feat.cols, binary ? cv.CV_8U : cv.CV_32F);
  if (binary) m.data.set(feat.desc);
  else m.data32F.set(feat.desc);
  return m;
}
function makeOpenCVFeatureBackend(kind = "orb") {
  const wantSift = kind === "sift";
  function detectAndDescribe2(data, W, H, opts = {}) {
    const cv = CV();
    const maxFeat = opts.maxFeatures ?? 2500;
    const gray = grayMat(data, W, H);
    const det = wantSift && cv.SIFT ? new cv.SIFT(maxFeat) : new cv.ORB(maxFeat);
    const kpVec = new cv.KeyPointVector(), dMat = new cv.Mat(), empty = new cv.Mat();
    try {
      det.detectAndCompute(gray, empty, kpVec, dMat);
      const n = kpVec.size(), kp = new Array(n);
      for (let i = 0; i < n; i++) {
        const k = kpVec.get(i);
        kp[i] = { x: k.pt.x, y: k.pt.y, angle: (k.angle || 0) * Math.PI / 180 };
      }
      const cols = dMat.cols || (wantSift ? 128 : 32);
      let desc, descType;
      if (dMat.rows === 0) {
        desc = new Uint8Array(0);
        descType = "binary";
      } else if (dMat.type() === cv.CV_32F) {
        desc = new Float32Array(dMat.data32F.slice(0, n * cols));
        descType = "float";
      } else {
        desc = new Uint8Array(dMat.data.slice(0, n * cols));
        descType = "binary";
      }
      return { kp, desc, n, cols, descType };
    } finally {
      gray.delete();
      dMat.delete();
      empty.delete();
      kpVec.delete();
      det.delete && det.delete();
    }
  }
  function matchPair2(featA, featB, ratio = wantSift ? 0.75 : 0.8) {
    const cv = CV();
    if (featA.n < 8 || featB.n < 8) return [];
    const normType = featA.descType === "binary" ? cv.NORM_HAMMING : cv.NORM_L2;
    const dA = descMat(featA), dB = descMat(featB);
    const bf = new cv.BFMatcher(normType, false);
    const knn = new cv.DMatchVectorVector(), knn2 = new cv.DMatchVectorVector();
    try {
      bf.knnMatch(dA, dB, knn, 2);
      const good = [];
      for (let i = 0; i < knn.size(); i++) {
        const m = knn.get(i);
        if (m.size() >= 2) {
          const a = m.get(0), b = m.get(1);
          if (a.distance < ratio * b.distance) good.push([a.queryIdx, a.trainIdx, a.distance]);
        } else if (m.size() === 1) {
          const a = m.get(0);
          good.push([a.queryIdx, a.trainIdx, a.distance]);
        }
      }
      bf.knnMatch(dB, dA, knn2, 1);
      const bestAforB = /* @__PURE__ */ new Map();
      for (let j = 0; j < knn2.size(); j++) {
        const m = knn2.get(j);
        if (m.size() >= 1) {
          const a = m.get(0);
          bestAforB.set(a.queryIdx, a.trainIdx);
        }
      }
      const out = good.filter(([i, j]) => bestAforB.get(j) === i);
      out.sort((a, b) => a[2] - b[2]);
      return out.map(([i, j]) => [i, j]);
    } finally {
      dA.delete();
      dB.delete();
      bf.delete();
      knn.delete();
      knn2.delete();
    }
  }
  return { name: wantSift ? "opencv-sift" : "opencv-orb", defaultRatio: wantSift ? 0.75 : 0.8, detectAndDescribe: detectAndDescribe2, matchPair: matchPair2 };
}

// src/js/camera-poses.js
var BUILD_V = true ? "mrsjo7id" : "";
var $ = (id) => document.getElementById(id);
var log = (m) => {
  const el = $("log");
  el.textContent += m + "\n";
  el.scrollTop = el.scrollHeight;
};
var setStatus = (s) => {
  $("mStatus").textContent = s;
};
var badge = (s) => {
  $("backendBadge").textContent = s;
};
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._t);
  t._t = setTimeout(() => t.hidden = true, 2600);
}
var state = { bundle: null, images: null, files: null };
$("demoBtn").onclick = () => {
  setBusy(true);
  badge("demo");
  setStatus("generating scene");
  log("\u203A generating synthetic scene (16 views, known poses)\u2026");
  setTimeout(() => {
    const scene = generateSyntheticScene({ nViews: 16, W: 200, H: 200, textured: true, nBlobs: 2600, radius: 3.2, elevation: -0.3 });
    const bundle = sceneToBundle(scene);
    const images = scene.cameras.map((c) => ({ name: c.name, data: c.image, W: c.W, H: c.H }));
    adopt(bundle, images, "synthetic");
    log(`\u2713 ${bundle.cameras.length} known camera poses, ${bundle.points.length} points`);
    log("  (these exact poses can go straight to the trainer)");
    setBusy(false);
  }, 30);
};
$("imagesInput").onchange = async (e) => {
  let files = [...e.target.files];
  if (!files.length) return;
  setBusy(true);
  badge("decoding");
  setStatus("decoding photos");
  /* A folder of cube faces downloaded from 360 GS ships a manifest.json with
   * the exact focal the slice used. Without it the hFOV control keeps whatever
   * it was last set to — 60 by default, against faces cut at 100 — and a 2x
   * focal error makes essentially every pair fail geometric verification.
   * That is not a subtle degradation: it is 2 of 36 cameras instead of 36. */
  const manifest = files.find((f) => /(^|\/)manifest\.json$/i.test(f.name));
  if (manifest) {
    try {
      const mf = JSON.parse(await manifest.text());
      if (mf.fovDeg > 0) {
        const el = $("pHfov");
        if (el) { el.value = String(Math.round(mf.fovDeg)); const v = $("vHfov"); if (v) v.textContent = Math.round(mf.fovDeg) + "\xB0"; }
        log(`\u203A manifest.json: these are ${mf.faceSize || "?"}px cube faces at ${mf.fovDeg}\xB0 \u2014 field of view set from it, not estimated`);
      }
    } catch (e) { log("manifest.json present but unreadable: " + (e.message || e), "am"); }
    files = files.filter((f) => f !== manifest);
  }
  log(`\u203A decoding ${files.length} photos\u2026`);
  state.files = files;
  const images = [];
  for (const f of files) {
    const { data, W, H } = await decodeImage(f, 512);
    images.push({ data, W, H, name: f.name.replace(/\.[^.]+$/, "") });
  }
  runSfM2(images, +$("pHfov").value, "in-browser SfM");
};
function spawnGeometryWorker(images, sourceLabel, initialMessage) {
  const worker = new Worker(new URL("./sfm_worker.js" + (BUILD_V ? "?v=" + BUILD_V : ""), import.meta.url), { type: "module" });
  worker.addEventListener("error", (e) => {
    const where = e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : "";
    showProgress(false);
    log(`the SfM worker failed to start${where}: ${e.message || "unknown error"} — hard-reload in case a stale file is cached`, "am");
    setStatus("SfM worker failed to start");
    setBusy(false);
  });
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === "progress") {
      showProgress(true, m.message || m.stage, m.frac ?? 0.5);
      if (m.message) log("  " + m.message);
    } else if (m.type === "done") {
      showProgress(false);
      adopt(m.bundle, images, sourceLabel);
      log(`\u2713 SfM finished in ${m.seconds.toFixed(1)}s \u2192 ${m.bundle.cameras.length}/${images.length} cameras \xB7 ${m.engine}`);
      if (m.bundle.cameras.length < images.length) {
        log("  note: not every view registered. Try the OpenCV SIFT engine, more");
        log("  overlapping/textured photos, or import COLMAP poses for full coverage.");
        toast(`Registered ${m.bundle.cameras.length}/${images.length} cameras`);
      }
      setBusy(false);
      worker.terminate();
    } else if (m.type === "error") {
      showProgress(false);
      setStatus("SfM failed");
      badge("error");
      log("\u2717 " + m.message);
      log("  Try the OpenCV SIFT engine, more overlapping photos, or import COLMAP poses.");
      toast("SfM could not initialize");
      setBusy(false);
      worker.terminate();
    }
  };
  worker.postMessage(initialMessage);
  return worker;
}
async function runSfM2(images, hfovDeg, sourceLabel) {
  setBusy(true);
  badge("sfm");
  setStatus("running SfM");
  showProgress(true, "starting\u2026", 0.02);
  const engine = typeof document !== "undefined" && document.getElementById("featEngine") ? document.getElementById("featEngine").value : "builtin-sift";
  const engineLabel = engine === "builtin" ? "built-in ORB-style features" : engine === "builtin-sift" ? "built-in DoG+SIFT" : "OpenCV ORB";
  log(`\u203A SfM on ${images.length} images (hfov ${hfovDeg.toFixed(0)}\xB0) \xB7 ${engineLabel}`);
  if (engine === "builtin" || engine === "builtin-sift") {
    spawnGeometryWorker(images, sourceLabel, {
      type: "run",
      images,
      hfovDeg,
      threshold: 12,
      maxFeatures: engine === "builtin-sift" ? 3e3 : 4e3,
      // SIFT matching is heavier per feature
      levels: 2,
      engine: engine === "builtin-sift" ? "sift" : "orb"
    });
    return;
  }
  log("  loading self-hosted opencv.js (place opencv.js next to the app)\u2026");
  showProgress(true, "loading opencv.js\u2026", 0.05);
  try {
    await loadOpenCV("opencv.js", (secs) => {
      showProgress(true, `initialising opencv.js\u2026 (${secs}s)`, 0.08);
      if (secs && secs % 3 === 0) log(`  initialising opencv.js WASM\u2026 (${secs}s)`);
    });
    const backend = makeOpenCVFeatureBackend(engine);
    log(`  opencv.js ready \xB7 ${backend.name} \u2014 detecting features\u2026`);
    const yieldUI = () => new Promise((r) => setTimeout(r, 0));
    const N = images.length;
    const W = images[0].W, H = images[0].H;
    const K = intrinsics(W, H, hfovDeg);
    const maxFeatures = 4e3;
    const feats = [];
    for (let i = 0; i < N; i++) {
      feats.push(backend.detectAndDescribe(images[i].data, W, H, { maxFeatures }));
      showProgress(true, `image ${i + 1}/${N}: ${feats[i].n} features`, 0.1 + 0.2 * ((i + 1) / N));
      if (i % 4 === 0 || i === N - 1) log(`  image ${i + 1}/${N}: ${feats[i].n} features`);
      await yieldUI();
    }
    const pairMatches = [];
    const totalPairs = N * (N - 1) / 2;
    let done = 0, rawPairs = 0, rawMatches = 0, inlierTotal = 0;
    for (let a = 0; a < N; a++) {
      for (let b = a + 1; b < N; b++) {
        const matches = backend.matchPair(feats[a], feats[b]);
        if (matches.length >= 20) {
          rawPairs++;
          rawMatches += matches.length;
          const v = verifyPair(feats[a], feats[b], matches, K, { minInliers: 20 });
          if (v) {
            pairMatches.push({ a, b, matches: v.matches, inliers: v.inliers, model: v.model });
            inlierTotal += v.inliers;
          }
        }
        done++;
        if (done % 8 === 0 || done === totalPairs) {
          showProgress(
            true,
            `matching + verifying pair ${done}/${totalPairs} \xB7 ${pairMatches.length} kept`,
            0.3 + 0.1 * (done / totalPairs)
          );
          await yieldUI();
        }
      }
    }
    if (!pairMatches.length) throw new Error("no image pair survived geometric verification \u2014 use more overlapping/textured photos, or check the field-of-view setting");
    log(`  view graph: ${pairMatches.length}/${rawPairs} pairs verified` + (rawMatches ? ` \xB7 ${(100 * inlierTotal / rawMatches).toFixed(0)}% of raw matches were geometrically consistent` : ""));
    log(`  ${pairMatches.length} verified pairs \u2014 running geometry in worker\u2026`);
    spawnGeometryWorker(images, sourceLabel, {
      type: "reconstruct",
      feats,
      pairMatches,
      K,
      W,
      H,
      images,
      engineName: backend.name
    });
  } catch (err) {
    log(`  opencv.js could not load (${err.message}) \u2014 using built-in features`);
    toast("OpenCV unavailable \u2014 using the built-in detector");
    spawnGeometryWorker(images, sourceLabel, {
      type: "run",
      images,
      hfovDeg,
      threshold: 12,
      maxFeatures: 3e3,
      levels: 2,
      // opencv.js is absent: fall back to SIFT, not ORB-style
      engine: "sift"
    });
  }
}
$("colmapInput").onchange = async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  setBusy(true);
  badge("colmap");
  setStatus("reading COLMAP");
  try {
    const txt = {};
    const imgFiles = [];
    for (const f of files) {
      const low = f.name.toLowerCase();
      if (low.endsWith("cameras.txt")) txt.cameras = await f.text();
      else if (low.endsWith("images.txt")) txt.images = await f.text();
      else if (low.endsWith("points3d.txt")) txt.points3D = await f.text();
      else if (/\.(png|jpe?g|webp|bmp)$/.test(low)) imgFiles.push(f);
    }
    log(`\u203A COLMAP: ${txt.cameras ? "cameras.txt " : ""}${txt.images ? "images.txt " : ""}${txt.points3D ? "points3D.txt " : ""}${imgFiles.length ? `+ ${imgFiles.length} images` : ""}`);
    const bundle = parseColmap(txt);
    let images = null;
    if (imgFiles.length) {
      images = [];
      for (const f of imgFiles) {
        const { data, W, H } = await decodeImage(f, 512);
        images.push({ data, W, H, name: f.name.replace(/\.[^.]+$/, "") });
      }
    }
    adopt(bundle, images, "COLMAP");
    log(`\u2713 ${bundle.cameras.length} camera poses imported${images ? `, ${images.length} images decoded` : " (no images \u2014 add them to train)"}`);
  } catch (err) {
    log("\u2717 " + err.message);
    toast(err.message);
    badge("error");
  }
  setBusy(false);
};
$("bundleInput").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  setBusy(true);
  badge("bundle");
  setStatus("reading bundle");
  try {
    const bundle = JSON.parse(await f.text());
    if (!bundle.cameras || !bundle.points) throw new Error("Not a valid bundle (needs cameras + points).");
    adopt(bundle, null, "bundle.json");
    log(`\u2713 loaded bundle: ${bundle.cameras.length} cameras, ${bundle.points.length} points`);
    log("  (upload matching photos on the trainer if you want to optimise appearance)");
  } catch (err) {
    log("\u2717 " + err.message);
    toast(err.message);
    badge("error");
  }
  setBusy(false);
};
$("toTrainerBtn").onclick = async () => {
  if (!state.bundle) return;
  let images = state.images || [];
  let bundle = state.bundle;
  const trainRes = +($("pTrainRes")?.value || 512);
  if (state.files && state.files.length) {
    setStatus(`decoding photos at ${trainRes}px`);
    log(`\u203A re-decoding ${state.files.length} photos at ${trainRes}px for training\u2026`);
    const byName = /* @__PURE__ */ new Map();
    for (const f of state.files) {
      const { data, W, H } = await decodeImage(f, { maxDim: trainRes, u8: true });
      byName.set(f.name.replace(/\.[^.]+$/, ""), { data, W, H });
    }
    bundle = { ...state.bundle };
    bundle.cameras = state.bundle.cameras.map((c) => {
      const im = byName.get(c.name);
      if (!im) return c;
      const s = im.W / c.W;
      return { ...c, f: c.f * s, cx: c.cx * s, cy: c.cy * s, W: im.W, H: im.H };
    });
    images = [...byName.entries()].map(([name, im]) => ({ name, data: im.data, W: im.W, H: im.H }));
    log(`  intrinsics rescaled per camera (\xD7${(trainRes / 512).toFixed(2)} nominal)`);
  } else if (trainRes !== 512) {
    log("training resolution: original photos are no longer in memory \u2014 handing off at SfM resolution", "am");
  }
  setStatus("saving handoff");
  await saveHandoff({ bundle, images });
  log("\u2192 handed poses to the trainer. Opening trainer\u2026");
  location.href = "train.html";   // the trainer moved off index.html in 1.9.0
};
$("downloadBtn").onclick = () => {
  if (!state.bundle) return;
  const blob = new Blob([JSON.stringify(state.bundle)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "bundle.json";
  a.click();
  URL.revokeObjectURL(a.href);
};
$("pHfov").oninput = (e) => {
  $("vHfov").textContent = e.target.value + "\xB0";
};
function adopt(bundle, images, source) {
  state.bundle = bundle;
  state.images = images;
  $("stCams").textContent = bundle.cameras.length;
  $("stPoints").textContent = bundle.points.length;
  $("stSource").textContent = source;
  $("toTrainerBtn").disabled = false;
  $("downloadBtn").disabled = false;
  badge("ready");
  setStatus(`${bundle.cameras.length} cameras`);
  viz.setScene(bundle);
}
function sceneToBundle(scene) {
  const cameras = scene.cameras.map((c) => ({
    name: c.name,
    R: Array.from(c.R),
    t: Array.from(c.t),
    f: c.f,
    cx: c.cx,
    cy: c.cy,
    W: c.W,
    H: c.H
  }));
  const P = scene.points.length / 3;
  const points = [], colors = [];
  for (let i = 0; i < P; i++) {
    points.push([scene.points[3 * i], scene.points[3 * i + 1], scene.points[3 * i + 2]]);
    colors.push([scene.colors[3 * i], scene.colors[3 * i + 1], scene.colors[3 * i + 2]]);
  }
  return { version: 1, generator: "synthetic", W: scene.W, H: scene.H, bg: scene.bg, cameras, points, colors };
}
function setBusy(b) {
  document.body.classList.toggle("busy", b);
}
function showProgress(on, label, frac) {
  $("progressWrap").hidden = !on;
  if (label != null) $("progressLabel").textContent = label;
  if (frac != null) $("progressFill").style.width = Math.round(frac * 100) + "%";
}
var viz = (() => {
  const cv = $("sceneCanvas"), g = cv.getContext("2d");
  let scene = null, az = 0.7, el = 0.5, dist = 8, cx = 0, cy = 0, cz = 0;
  let drag = null;
  function setScene(bundle) {
    scene = bundle;
    let n = bundle.points.length || 1, sx = 0, sy = 0, sz = 0;
    for (const p of bundle.points) {
      sx += p[0];
      sy += p[1];
      sz += p[2];
    }
    cx = sx / n;
    cy = sy / n;
    cz = sz / n;
    let r = 1;
    for (const p of bundle.points) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz));
    for (const c of bundle.cameras) {
      const C = camCenter3(c);
      r = Math.max(r, Math.hypot(C[0] - cx, C[1] - cy, C[2] - cz));
    }
    dist = r * 2.6;
    draw();
  }
  function camCenter3(c) {
    const R = c.R, t = c.t;
    return [-(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]), -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]), -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])];
  }
  function project(P) {
    const ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
    const eye = [cx + dist * ce * sa, cy + dist * se, cz + dist * ce * ca];
    const fwd = norm([cx - eye[0], cy - eye[1], cz - eye[2]]);
    const right = norm(cross(fwd, [0, 1, 0]));
    const up = cross(right, fwd);
    const d = [P[0] - eye[0], P[1] - eye[1], P[2] - eye[2]];
    const zc = dot(d, fwd);
    if (zc <= 0.01) return null;
    const xc = dot(d, right), yc = dot(d, up);
    const f = cv.width * 0.9;
    return [cv.width / 2 + f * xc / zc, cv.height / 2 - f * yc / zc, zc];
  }
  function draw() {
    g.clearRect(0, 0, cv.width, cv.height);
    g.fillStyle = "#f8f9fa";
    g.fillRect(0, 0, cv.width, cv.height);
    if (!scene) {
      g.fillStyle = "#80868b";
      g.font = '13px "Roboto", system-ui, sans-serif';
      g.fillText("No reconstruction yet \u2014 pick a source on the left", 24, 30);
      return;
    }
    g.strokeStyle = "rgba(60,64,67,0.10)";
    g.lineWidth = 1;
    for (let i = -5; i <= 5; i++) {
      seg([i, 0, -5], [i, 0, 5]);
      seg([-5, 0, i], [5, 0, i]);
    }
    const pts = [];
    for (let i = 0; i < scene.points.length; i++) {
      const s = project(scene.points[i]);
      if (s) pts.push([s, scene.colors ? scene.colors[i] : [0.6, 0.6, 0.6]]);
    }
    pts.sort((a, b) => b[0][2] - a[0][2]);
    for (const [s, c] of pts) {
      g.fillStyle = `rgb(${c[0] * 255 | 0},${c[1] * 255 | 0},${c[2] * 255 | 0})`;
      const r = Math.max(1, 2.2 - s[2] * 0.05);
      g.fillRect(s[0] - r / 2, s[1] - r / 2, r, r);
    }
    for (const c of scene.cameras) drawCam(c);
    g.fillStyle = "#5f6368";
    g.font = '11px "Roboto Mono", monospace';
    g.fillText(`${scene.cameras.length} cams \xB7 ${scene.points.length} pts`, 12, cv.height - 12);
  }
  function drawCam(c) {
    const C = camCenter3(c), R = c.R;
    const right = [R[0], R[1], R[2]], down = [R[3], R[4], R[5]], fwd = [R[6], R[7], R[8]];
    const d = dist * 0.06, w = d * 0.7, h = d * 0.55;
    const corners = [
      add(add(add(C, mul(fwd, d)), mul(right, w)), mul(down, h)),
      add(add(add(C, mul(fwd, d)), mul(right, -w)), mul(down, h)),
      add(add(add(C, mul(fwd, d)), mul(right, -w)), mul(down, -h)),
      add(add(add(C, mul(fwd, d)), mul(right, w)), mul(down, -h))
    ];
    const pc = project(C);
    if (!pc) return;
    const pcs = corners.map(project);
    g.strokeStyle = "rgba(217,48,37,0.85)";
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const a = pcs[i], b = pcs[(i + 1) % 4];
      if (a && b) {
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
      if (a) {
        g.beginPath();
        g.moveTo(pc[0], pc[1]);
        g.lineTo(a[0], a[1]);
        g.stroke();
      }
    }
    g.fillStyle = "#d93025";
    g.beginPath();
    g.arc(pc[0], pc[1], 2.2, 0, 7);
    g.fill();
  }
  function seg(a, b) {
    const pa = project(a), pb = project(b);
    if (pa && pb) {
      g.beginPath();
      g.moveTo(pa[0], pa[1]);
      g.lineTo(pb[0], pb[1]);
      g.stroke();
    }
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const n = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / n, a[1] / n, a[2] / n];
  };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  cv.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener("pointermove", (e) => {
    if (!drag) return;
    az -= (e.clientX - drag.x) * 0.01;
    el = Math.max(-1.4, Math.min(1.4, el + (e.clientY - drag.y) * 0.01));
    drag = { x: e.clientX, y: e.clientY };
    draw();
  });
  cv.addEventListener("pointerup", () => drag = null);
  cv.addEventListener("wheel", (e) => {
    e.preventDefault();
    dist = Math.max(1, dist * (1 + Math.sign(e.deltaY) * 0.1));
    draw();
  }, { passive: false });
  draw();
  return { setScene };
})();

/* =====================================================================
 *  360 handoff — faces arriving from 360 GS (pano.html)
 *
 *  The 360 GS slices each equirectangular panorama into six pinhole
 *  faces and parks them here. By the time they arrive they are ordinary
 *  photographs, so they go through exactly the same path as an upload —
 *  with one difference that matters: a sliced face's focal length is EXACT
 *  by construction (f = (size/2) / tan(fov/2)), so the horizontal field of
 *  view is set from the slice rather than estimated. Focal error is the
 *  largest single source of drift in a monocular solve, and here there is
 *  none to make.
 * ===================================================================== */
const PANO_KEY = "panoFaces";
async function takePanoFaces() {
  const db = await open();
  const payload = await new Promise((res) => {
    const tx = db.transaction(STORE, "readonly");
    const g = tx.objectStore(STORE).get(PANO_KEY);
    g.onsuccess = () => { db.close(); res(g.result || null); };
    g.onerror = () => { db.close(); res(null); };
  });
  if (!payload || !payload.faces || !payload.faces.length) return false;
  // read once: a stale entry would re-import the same panorama set on every
  // future visit to this page
  const db2 = await open();
  await new Promise((res) => {
    const tx = db2.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(PANO_KEY);
    tx.oncomplete = () => { db2.close(); res(); };
    tx.onerror = () => { db2.close(); res(); };
  });

  setBusy(true);
  badge("decoding");
  const n = payload.faces.length;
  log(`\u203A 360 handoff: ${payload.panos} panorama(s) \u2192 ${n} cube faces at ${payload.size}px`);
  log(`  field of view ${payload.fovDeg}\xB0 is known exactly from the slice \u2014 not estimated`);
  setStatus("decoding 360 faces");
  const images = [];
  const files = [];
  for (let i = 0; i < n; i++) {
    const f = payload.faces[i];
    const file = new File([f.jpeg || f.blob], f.name + ".jpg", { type: "image/jpeg" });
    files.push(file);
    const { data, W, H } = await decodeImage(file, 512);
    images.push({ data, W, H, name: f.name });
    if (i % 12 === 11 || i === n - 1) showProgress(true, `decoding face ${i + 1} / ${n}`, (i + 1) / n);
  }
  showProgress(false);
  state.files = files;
  const hfov = payload.fovDeg;
  const el = $("pHfov");
  if (el) { el.value = String(Math.round(hfov)); const v = $("vHfov"); if (v) v.textContent = Math.round(hfov) + "\xB0"; }
  // cube faces are brick, floor tiles and repeated structure — RootSIFT's
  // ratio test is what separates those; ORB-style descriptors do not
  const fe = $("featEngine"); if (fe) fe.value = "builtin-sift";
  runSfM2(images, hfov, `360 rig (${payload.panos} panos)`);
  return true;
}

log(`ready${BUILD_V ? " \xB7 build " + BUILD_V : ""}. Generate a demo, upload photos for SfM, or import COLMAP poses.`);
setStatus("ready");
takePanoFaces().then((got) => {
  if (!got) return;
}).catch((e) => log("360 handoff failed: " + (e.message || e), "am"));

