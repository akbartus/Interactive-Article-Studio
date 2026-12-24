/* Shader sources live in ../shaders — see each file for what it covers. */
import {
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
} from '../shaders/raster.js';
import {
  LOSS_L1_WGSL,
  LOSS_FWD_WGSL,
  LOSS_ADJOINT_WGSL,
} from '../shaders/loss.js';
import {
  GRADSPLIT_WGSL,
  STATSACCUM_WGSL,
} from '../shaders/resident.js';
import {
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
} from '../shaders/sort.js';
import {
  ADAM_WGSL,
} from '../shaders/adam.js';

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
      const rec = records[j];
      const { i, kind, jitter, opacityRaw } = rec;
      src[j] = i;
      nx.set(this.xyz.subarray(3 * i, 3 * i + 3), 3 * j);
      nls.set(this.logScale.subarray(3 * i, 3 * i + 3), 3 * j);
      nq.set(this.quat.subarray(4 * i, 4 * i + 4), 4 * j);
      nc.set(this.colorRaw.subarray(3 * i, 3 * i + 3), 3 * j);
      nsr.set(this.shRest.subarray(45 * i, 45 * i + 45), 45 * j);
      no[j] = opacityRaw !== void 0 ? opacityRaw : this.opacityRaw[i];
      if (kind === "split") for (let k = 0; k < 3; k++) nls[3 * j + k] -= Math.log(1.6);
      if (kind === "clone" && rec.shrink) for (let k = 0; k < 3; k++) nls[3 * j + k] += Math.log(rec.shrink);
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

    /* Size-driven splits get a BUDGET, like gradient-driven ones.
     *
     * They had none, and it showed: a 360 capture reported splits outnumbering
     * clones 17:1 and touching 30-80% of the population every pass —
     *   84,583 -> 155,725 (+658 clone, +70,484 split)
     *  436,057 -> 636,467 (+6,767 clone, +193,643 split)
     * — until the ceiling stopped it at 846k gaussians, most of them fragments
     * of walls rather than detail anyone asked for.
     *
     * The cause is that maxScreenRadius is a HARD threshold with no regard for
     * how many gaussians cross it. On a 512px face at 100 degrees the limit is
     * 16px, which is a 37 cm patch on a wall 2.5 m away — and a wall 2.5 m away
     * is naturally described by patches far larger than that. So most wall
     * gaussians violate, split, and their children violate too.
     *
     * Splat.js has no size violations at all: its growth step splits the
     * biggest WELL-SUPPORTED splats up to a budget, and size alone is never a
     * reason to do anything. The same discipline here: rank the violators by
     * how badly they overflow and split only the worst `frac` of the
     * population, the same fraction gradient densification is allowed. The
     * rest are left for the next pass, by which time they may have shrunk on
     * their own. Nothing is deleted, and growth stays bounded. */
    /* Two density policies, chosen by the user:
     *
     *   classic  — the reference 3DGS behaviour this trainer shipped with: a
     *              gaussian past the size limit is split, and past 2.5x the
     *              limit is deleted, every pass, with no cap on how many. This
     *              is the policy that produced the results the author was
     *              happy with at 100-300k splats, and it is the default.
     *   bounded  — the 1.2.1 / 1.3.5 policy: never delete for size, and split
     *              only the worst `frac` of the population per pass. It exists
     *              because classic, at budgets far above what it was tuned
     *              for, deleted 138k gaussians in one pass on one scene and
     *              exploded to 846k wall fragments on another. It has not been
     *              validated on hardware by the person who changed it.
     *
     * Both are kept because neither has been compared on the same scene. */
    const mcmc = opts.densityPolicy === "mcmc";
    const classic = !mcmc && opts.densityPolicy !== "bounded";
    const sizeBudget = Math.max(1, Math.round((minDensifyFrac > 0 ? minDensifyFrac : 0.05) * this.count));
    const sizeSplit = new Uint8Array(this.count);
    let sizeViolators = 0;
    if (!classic && !mcmc && (maxScreenRadius < Infinity || maxWorldSize < Infinity)) {
      const over = [];
      for (let i = 0; i < this.count; i++) {
        if (sigmoid(this.opacityRaw[i]) < minOpacity) continue;
        const sx = Math.exp(this.logScale[3 * i]), sy = Math.exp(this.logScale[3 * i + 1]), sz = Math.exp(this.logScale[3 * i + 2]);
        const ms = Math.max(sx, sy, sz);
        // "how many times over the limit", whichever limit is worse
        const sev = Math.max(ms / maxWorldSize, this.maxRadius[i] / maxScreenRadius);
        if (sev > 1) over.push([sev, i]);
      }
      sizeViolators = over.length;
      over.sort((a, b) => b[0] - a[0]);
      for (let k = 0; k < Math.min(over.length, sizeBudget); k++) sizeSplit[over[k][1]] = 1;
    }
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
      const sizeHit = !mcmc && (classic ? (worldViol || screenViol) : sizeSplit[i] === 1);
      if (sizeHit) {
        if (classic && (maxScale > 2.5 * maxWorldSize || this.maxRadius[i] > 2.5 * maxScreenRadius)) {
          // the original rule, verbatim: far past the limit is deleted
          prunes++;
          continue;
        }
        /* Oversized gaussians are SPLIT, never deleted. This used to delete
         * anything past 2.5x the limit outright, and because size control
         * switches on at one iteration, everything that had grown large during
         * the unconstrained warm-up went in a single pass — 138,596 gaussians
         * in one densify, most of them the big well-supported background
         * splats that were carrying whole regions of the image. Coverage
         * vanished in patches and the loss jumped.
         *
         * Splat.js's refine() never prunes by size at all: its growth step
         * SPLITS the biggest well-supported splats, shrinking both halves so
         * the footprint is conserved and each half can sharpen. Same here. A
         * split keeps the region covered and the optimiser reshapes it; a
         * delete leaves a hole the model has to rediscover from nothing. The
         * only thing that ever removes a gaussian now is transparency. */
        splits++;
        const orb = rebalance(this.opacityRaw[i]);
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        records.push({ i, kind: "split", jitter: sampleJitter(this, i, 0.6), opacityRaw: orb });
        continue;
      }
      const highGrad = !mcmc && highGradOf(i);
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
    /* MCMC-style growth (3DGS-MCMC; Splat.js's refine()). No gradient
     * statistic and no size violations at all: the population is treated as
     * samples of where mass already is. Dead gaussians are relocated onto
     * donors (below), and new capacity is spawned FROM donors — mostly by
     * splitting the largest well-supported ones (footprint conserved, both
     * halves can sharpen), otherwise by cloning a random one nearby with
     * lower opacity. The growth rate is the same fraction gradient
     * densification is allowed. Splat.js benchmarks with this recipe. */
    if (mcmc) {
      // everything the gradient loop above decided is overridden: every live
      // gaussian is kept as-is; growth is decided here
      clones = 0; splits = 0;
      for (let r = 0; r < records.length; r++) if (records[r].kind !== "keep") records[r] = { i: records[r].i, kind: "keep" };
      const target = Math.max(0, Math.min(Math.round(minDensifyFrac * this.count), (opts.maxGaussians ?? Infinity) - this.count));
      const donors = [], big = [];
      for (let i = 0; i < this.count; i++) {
        if (sigmoid(this.opacityRaw[i]) <= 0.4) continue;
        donors.push(i);
        big.push([Math.max(this.logScale[3 * i], this.logScale[3 * i + 1], this.logScale[3 * i + 2]), i]);
      }
      big.sort((a, b) => b[0] - a[0]);
      big.length = Math.min(big.length, Math.max(16, Math.ceil(big.length * 0.3)));   // the largest ~30%
      const splitOnce = new Uint8Array(this.count);
      let rng = (this.iter * 2654435761) >>> 0;
      const rnd = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
      for (let k = 0; k < target && donors.length; k++) {
        const doSplit = big.length > 16 && rnd() < 0.7;
        if (doSplit) {
          // pick a big donor that has not split this pass; each splits at most once
          let pick = -1;
          for (let tries = 0; tries < 8; tries++) { const c = big[(rnd() * big.length) | 0][1]; if (!splitOnce[c]) { pick = c; break; } }
          if (pick >= 0) {
            splitOnce[pick] = 1;
            // records[pick] is the donor's own "keep"; turn it into two halves
            for (let r = 0; r < records.length; r++) if (records[r].i === pick && records[r].kind === "keep") {
              records[r] = { i: pick, kind: "split", jitter: sampleJitter(this, pick, 0.6), opacityRaw: this.opacityRaw[pick] };
              break;
            }
            records.push({ i: pick, kind: "split", jitter: sampleJitter(this, pick, 0.6), opacityRaw: this.opacityRaw[pick] });
            splits++;
            continue;
          }
        }
        const d = donors[(rnd() * donors.length) | 0];
        // a clone near the donor, slightly smaller and mostly transparent, as
        // Splat.js does: it has to EARN opacity from the data
        records.push({ i: d, kind: "clone", jitter: sampleJitter(this, d, 0.7), opacityRaw: logit(0.25), shrink: 0.85 });
        clones++;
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
      sizeViolators, sizeBudget,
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
function sampleJitter(model2, i, mul = 1) {
  const s = [Math.exp(model2.logScale[3 * i]) * mul, Math.exp(model2.logScale[3 * i + 1]) * mul, Math.exp(model2.logScale[3 * i + 2]) * mul];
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
function renderBackward(G, cam, ctx, dL_dimage, opts = {}) {
  const legacySignal = opts.densifySignal === "legacy";
  const N = G.count;
  const { R, f, W, H } = cam;
  const { P, covStore, Rcov, Sscale, Mmat, QN, order, contrib, Tfinal, bg } = ctx;
  const g_u = new Float32Array(N), g_v = new Float32Array(N);
  const g_ca = new Float32Array(N), g_cb = new Float32Array(N), g_cc = new Float32Array(N);
  const g_color = new Float32Array(N * 3), g_opacity = new Float32Array(N);
  const g_pos = new Float32Array(N * 3);
  const g_logScale = new Float32Array(N * 3);
  const g_quat = new Float32Array(N * 4);
  const g_colorRaw = new Float32Array(N * 3);
  const g_shRest = new Float32Array(N * 45);
  const shDegB = G.shRest && G.shRest.length >= 45 * N ? G.shDegree ?? 3 : 0;
  const nbB = numBasis(shDegB);
  const shScratchB = new Float64Array(16);
  const g_opacityRaw = new Float32Array(N);
  const gradScreen = new Float32Array(N);
  const seen = new Uint32Array(N);
  for (let p = 0; p < W * H; p++) {
    const list = contrib && contrib[p];
    if (!list || !list.length) continue;
    const dLr = dL_dimage[3 * p], dLg = dL_dimage[3 * p + 1], dLb = dL_dimage[3 * p + 2];
    let accR = Tfinal[p] * bg[0], accG = Tfinal[p] * bg[1], accB = Tfinal[p] * bg[2];
    for (let k = list.length - 1; k >= 0; k--) {
      const rec = list[k];
      const i = rec.i;
      const r = P.color[3 * i], g = P.color[3 * i + 1], b = P.color[3 * i + 2];
      const Tt = rec.Tt, alpha = rec.alpha;
      const w = Tt * alpha;
      g_color[3 * i] += w * dLr;
      g_color[3 * i + 1] += w * dLg;
      g_color[3 * i + 2] += w * dLb;
      const inv1a = 1 / (1 - alpha);
      const dCdA_r = Tt * r - accR * inv1a;
      const dCdA_g = Tt * g - accG * inv1a;
      const dCdA_b = Tt * b - accB * inv1a;
      let dL_dalpha = dLr * dCdA_r + dLg * dCdA_g + dLb * dCdA_b;
      accR += w * r;
      accG += w * g;
      accB += w * b;
      if (rec.clamped) dL_dalpha = 0;
      g_opacity[i] += dL_dalpha * rec.Gv;
      const dL_dG = dL_dalpha * P.opacity[i];
      const dL_dpower = dL_dG * rec.Gv;
      const dx = rec.dx, dy = rec.dy;
      const ca = P.ca[i], cb = P.cb[i], cc = P.cc[i];
      g_ca[i] += dL_dpower * (-0.5 * dx * dx);
      g_cb[i] += dL_dpower * (-dx * dy);
      g_cc[i] += dL_dpower * (-0.5 * dy * dy);
      const gu = dL_dpower * -(ca * dx + cb * dy);
      const gv = dL_dpower * -(cb * dx + cc * dy);
      g_u[i] += gu;
      g_v[i] += gv;
      if (legacySignal) gradScreen[i] += Math.abs(gu) + Math.abs(gv);
      seen[i] = 1;
    }
  }
  if (!legacySignal) {
    // reference statistic: L2 norm of the per-view NET gradient of the
    // projected mean, in NDC units (pixel gradient x W/2). Matches gradproj.
    for (let i = 0; i < N; i++) gradScreen[i] = Math.hypot(g_u[i], g_v[i]) * 0.5 * W;
  }
  for (let i = 0; i < N; i++) {
    if (!P.keep[i]) continue;
    const bb = shBasis(P.dir[3 * i], P.dir[3 * i + 1], P.dir[3 * i + 2], shScratchB);
    for (let c = 0; c < 3; c++) {
      const gc2 = g_color[3 * i + c] * P.cmask[3 * i + c];
      const base = P.base[3 * i + c];
      g_colorRaw[3 * i + c] = gc2 * base * (1 - base);
      for (let k = 1; k < nbB; k++) g_shRest[45 * i + (k - 1) * 3 + c] += gc2 * bb[k];
    }
    const op = P.opacity[i];
    g_opacityRaw[i] = g_opacity[i] * op * (1 - op);
    const c11 = P.c11[i], c12 = P.c12[i], c22 = P.c22[i];
    const det = c11 * c22 - c12 * c12;
    const det2 = det * det;
    const ga = g_ca[i], gb = g_cb[i], gc = g_cc[i];
    const dA_11 = -c22 * c22 / det2, dA_12 = 2 * c12 * c22 / det2, dA_22 = -c12 * c12 / det2;
    const dB_11 = c12 * c22 / det2, dB_12 = -(c11 * c22 + c12 * c12) / det2, dB_22 = c12 * c11 / det2;
    const dC_11 = -c12 * c12 / det2, dC_12 = 2 * c11 * c12 / det2, dC_22 = -c11 * c11 / det2;
    let g_c11 = ga * dA_11 + gb * dB_11 + gc * dC_11;
    let g_c12 = ga * dA_12 + gb * dB_12 + gc * dC_12;
    let g_c22 = ga * dA_22 + gb * dB_22 + gc * dC_22;
    const T = P.T[i];
    const cov = [
      covStore[6 * i],
      covStore[6 * i + 1],
      covStore[6 * i + 2],
      covStore[6 * i + 3],
      covStore[6 * i + 4],
      covStore[6 * i + 5]
    ];
    const Sw = [cov[0], cov[1], cov[2], cov[1], cov[3], cov[4], cov[2], cov[4], cov[5]];
    const t0 = [T[0], T[1], T[2]], t1 = [T[3], T[4], T[5]];
    const Swt0 = [
      Sw[0] * t0[0] + Sw[1] * t0[1] + Sw[2] * t0[2],
      Sw[3] * t0[0] + Sw[4] * t0[1] + Sw[5] * t0[2],
      Sw[6] * t0[0] + Sw[7] * t0[1] + Sw[8] * t0[2]
    ];
    const Swt1 = [
      Sw[0] * t1[0] + Sw[1] * t1[1] + Sw[2] * t1[2],
      Sw[3] * t1[0] + Sw[4] * t1[1] + Sw[5] * t1[2],
      Sw[6] * t1[0] + Sw[7] * t1[1] + Sw[8] * t1[2]
    ];
    const gSw = new Float32Array(9);
    for (let a = 0; a < 3; a++) for (let bb2 = 0; bb2 < 3; bb2++)
      gSw[a * 3 + bb2] = g_c11 * t0[a] * t0[bb2] + g_c12 * t0[a] * t1[bb2] + g_c22 * t1[a] * t1[bb2];
    const gT0 = [
      g_c11 * 2 * Swt0[0] + g_c12 * Swt1[0],
      g_c11 * 2 * Swt0[1] + g_c12 * Swt1[1],
      g_c11 * 2 * Swt0[2] + g_c12 * Swt1[2]
    ];
    const gT1 = [
      g_c22 * 2 * Swt1[0] + g_c12 * Swt0[0],
      g_c22 * 2 * Swt1[1] + g_c12 * Swt0[1],
      g_c22 * 2 * Swt1[2] + g_c12 * Swt0[2]
    ];
    const M = Mmat[i];
    const sym = new Float32Array(9);
    for (let a = 0; a < 3; a++) for (let bb2 = 0; bb2 < 3; bb2++)
      sym[a * 3 + bb2] = gSw[a * 3 + bb2] + gSw[bb2 * 3 + a];
    const gM = new Float32Array(9);
    for (let a = 0; a < 3; a++) for (let bb2 = 0; bb2 < 3; bb2++)
      gM[a * 3 + bb2] = sym[a * 3] * M[bb2] + sym[a * 3 + 1] * M[3 + bb2] + sym[a * 3 + 2] * M[6 + bb2];
    const Rg = Rcov[i], s = Sscale[i];
    const g_s = [0, 0, 0];
    const gRg = new Float32Array(9);
    for (let a = 0; a < 3; a++) {
      for (let j = 0; j < 3; j++) {
        g_s[j] += gM[a * 3 + j] * Rg[a * 3 + j];
        gRg[a * 3 + j] = gM[a * 3 + j] * s[j];
      }
    }
    for (let j = 0; j < 3; j++) g_logScale[3 * i + j] = g_s[j] * s[j];
    const [qw, qx, qy, qz] = QN[i];
    const g = gRg;
    let gqw = g[1] * (-2 * qz) + g[2] * (2 * qy) + g[3] * (2 * qz) + g[5] * (-2 * qx) + g[6] * (-2 * qy) + g[7] * (2 * qx);
    let gqx = g[1] * (2 * qy) + g[2] * (2 * qz) + g[3] * (2 * qy) + g[4] * (-4 * qx) + g[5] * (-2 * qw) + g[6] * (2 * qz) + g[7] * (2 * qw) + g[8] * (-4 * qx);
    let gqy = g[0] * (-4 * qy) + g[1] * (2 * qx) + g[2] * (2 * qw) + g[3] * (2 * qx) + g[5] * (2 * qz) + g[6] * (-2 * qw) + g[7] * (2 * qz) + g[8] * (-4 * qy);
    let gqz = g[0] * (-4 * qz) + g[1] * (-2 * qw) + g[2] * (2 * qx) + g[3] * (2 * qw) + g[4] * (-4 * qz) + g[5] * (2 * qy) + g[6] * (2 * qx) + g[7] * (2 * qy);
    const rawq = [G.quat[4 * i], G.quat[4 * i + 1], G.quat[4 * i + 2], G.quat[4 * i + 3]];
    const nrm = Math.hypot(rawq[0], rawq[1], rawq[2], rawq[3]) || 1;
    const dot = qw * gqw + qx * gqx + qy * gqy + qz * gqz;
    g_quat[4 * i] = (gqw - dot * qw) / nrm;
    g_quat[4 * i + 1] = (gqx - dot * qx) / nrm;
    g_quat[4 * i + 2] = (gqy - dot * qy) / nrm;
    g_quat[4 * i + 3] = (gqz - dot * qz) / nrm;
    const pcx = P.pcx[i], pcy = P.pcy[i], pcz = P.pcz[i];
    const invz = 1 / pcz, invz2 = invz * invz, invz3 = invz2 * invz;
    const gJ = new Float32Array(6);
    for (let r = 0; r < 2; r++) {
      const gTr = r === 0 ? gT0 : gT1;
      for (let k = 0; k < 3; k++)
        gJ[r * 3 + k] = gTr[0] * R[k * 3] + gTr[1] * R[k * 3 + 1] + gTr[2] * R[k * 3 + 2];
    }
    let gpx = gJ[2] * (-f * invz2);
    let gpy = gJ[5] * (-f * invz2);
    let gpz = gJ[0] * (-f * invz2) + gJ[2] * (2 * f * pcx * invz3) + gJ[4] * (-f * invz2) + gJ[5] * (2 * f * pcy * invz3);
    const gu = g_u[i], gv = g_v[i];
    gpx += gu * f * invz;
    gpz += gu * (-f * pcx * invz2);
    gpy += gv * f * invz;
    gpz += gv * (-f * pcy * invz2);
    const gp = [gpx, gpy, gpz];
    g_pos[3 * i] = R[0] * gp[0] + R[3] * gp[1] + R[6] * gp[2];
    g_pos[3 * i + 1] = R[1] * gp[0] + R[4] * gp[1] + R[7] * gp[2];
    g_pos[3 * i + 2] = R[2] * gp[0] + R[5] * gp[1] + R[8] * gp[2];
  }
  return {
    xyz: g_pos,
    logScale: g_logScale,
    quat: g_quat,
    colorRaw: g_colorRaw,
    shRest: g_shRest,
    opacityRaw: g_opacityRaw,
    gradScreen,
    seen
  };
}

// src/core/backend_cpu.js
var CPUBackend = class {
  constructor() {
    this.name = "cpu";
    this.ready = true;
  }
  async init() {
    return true;
  }
  // returns { image: Float32Array(W*H*3), ctx }
  render(model2, camera, bg = [0, 0, 0], wantBackward = true) {
    model2.wantBackward = wantBackward;
    return renderForward(model2, camera, bg);
  }
  // returns grads { xyz, logScale, quat, colorRaw, opacityRaw, gradScreen, seen, radius }
  backward(model2, camera, ctx, dL_dimage) {
    const g = renderBackward(model2, camera, ctx, dL_dimage, { densifySignal: this.densifySignal });
    g.radius = ctx.P.radius;
    return g;
  }
  // upload is a no-op on CPU; the model arrays are used directly
  sync() {
  }
  dispose() {
  }
};

// src/js/gpu/wgsl.js
// src/js/gpu/wgsl_loss.js
// src/js/gpu/wgsl_resident.js
// src/js/gpu/gpu_sort.js

/* WebGPU guarantees only 65535 workgroups per dispatch DIMENSION. A flat
 * ceil(count/64) grid therefore tops out at 4,194,240 elements — which the
 * tile-entry list (one entry per gaussian per tile it covers) reaches at
 * roughly 233,000 splats, nowhere near any buffer limit. Past that the dispatch
 * is rejected, the whole command buffer is invalidated, and the ENTIRE step is
 * dropped: no render, no gradients, no optimiser. Training does not stop, it
 * just silently stops learning, and the next opacity reset then prunes a model
 * that never got the chance to recover.
 *
 * So the grid folds into Y instead. X is pinned at the full 65535 when folding
 * so the row stride is a compile-time constant in the shader (DISPATCH_SPAN_X),
 * and gid.y is 0 whenever the grid still fits in X — the 1D path is bit-identical.
 */
const MAX_WG_PER_DIM = 65535;
function wgGrid(count, wg = 64) {
  const groups = Math.ceil(Math.max(0, count) / wg);
  if (groups <= MAX_WG_PER_DIM) return [Math.max(1, groups), 1];
  const y = Math.ceil(groups / MAX_WG_PER_DIM);
  // 65535 x 65535 x 64 is 2.7e11 elements; unreachable, but a silent wrap here
  // would be the same class of bug this function exists to fix
  if (y > MAX_WG_PER_DIM)
    throw new Error(`dispatch of ${count} elements needs ${groups} workgroups, beyond a 2D grid`);
  return [MAX_WG_PER_DIM, y];
}
var storageUsage = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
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
    const bg = this._bind(pipe, buffers, key);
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
  _bind(pipe, buffers, label) {
    /* WebGPU's own message for a missing buffer is "Failed to read the
     * 'buffer' property from 'GPUBufferBinding': Required member is
     * undefined" — which says nothing about WHICH binding, in a file with
     * a dozen bind groups. Name it. */
    const bad = buffers.findIndex((b) => !b);
    if (bad >= 0)
      throw new Error(`bind group ${label || "(unlabelled)"}: buffer at binding ${bad} is undefined — ` +
        `it was never allocated for this configuration`);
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
      p2.setBindGroup(0, this._bind(this.pCount, [bProj, this.bTouched, this.uInfo], "bProj+bTouched+uInfo"));
      p2.dispatchWorkgroups(...wgGrid(N));
      p2.setPipeline(this.pBlockSum);
      p2.setBindGroup(0, this._bind(this.pBlockSum, [this.bTouched, this.bBlockSum, this.uInfo], "bTouched+bBlockSum+uInfo"));
      p2.dispatchWorkgroups(...wgGrid(nBlkN));
      p2.setPipeline(this.pBlockBase);
      p2.setBindGroup(0, this._bind(this.pBlockBase, [this.bBlockSum, this.uInfo], "bBlockSum+uInfo"));
      p2.dispatchWorkgroups(1);
      p2.setPipeline(this.pFinalize);
      p2.setBindGroup(0, this._bind(this.pFinalize, [this.bTouched, this.bBlockSum, this.bOff, this.uInfo], "bTouched+bBlockSum+bOff+uInfo"));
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
      p2.setBindGroup(0, this._bind(this.pTileInit, [this.bTileStart, this.bTileCount, this.uInfo], "bTileStart+bTileCount+uInfo"));
      p2.dispatchWorkgroups(...wgGrid(nTiles));
      p2.end();
      q.submit([enc2.finish()]);
      /* M = 0: nothing landed in any tile this frame — every gaussian was
       * behind the camera, off-screen, or below the alpha cutoff. The tile
       * ranges are all empty, so the forward pass will read nothing from the
       * id buffer, but it still has to BIND one. `valA` is allocated by
       * _ensureInst, which is only reached further down, so on a frame where
       * the very first render sees nothing it was still undefined — and the
       * bind failed with WebGPU's unhelpful "Required member is undefined".
       *
       * This is reachable whenever a scene starts out invisible: a small
       * synthetic scene, a bad initial pose, or a camera facing away. Allocate
       * the minimum so the binding is always valid. */
      this._ensureInst(1);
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

// src/js/gpu/gpu_adam.js
var storageUsage2 = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
var GPUAdam = class {
  // groups: { name: elementCount }.  lrs: { name: lr }.
  constructor(device, groups, lrs, opts = {}) {
    this.dev = device;
    this.lrs = lrs;
    this.beta1 = opts.beta1 ?? 0.9;
    this.beta2 = opts.beta2 ?? 0.999;
    this.eps = opts.eps ?? 1e-15;
    this.t = 0;
    this.pipe = device.createComputePipeline({
      layout: "auto",
      compute: { module: device.createShaderModule({ code: ADAM_WGSL }), entryPoint: "main" }
    });
    this.state = {};
    this.groups = {};
    for (const k of Object.keys(groups)) this._ensure(k, groups[k]);
  }
  _ensure(key, n) {
    const d = this.dev, s = this.state[key];
    if (s && s.n >= n) {
      s.n = n;
      return;
    }
    const cap = Math.max(n, Math.ceil(n * 1.3));
    this.state[key] = {
      n,
      cap,
      m: d.createBuffer({ size: Math.max(16, cap * 4), usage: storageUsage2() }),
      v: d.createBuffer({ size: Math.max(16, cap * 4), usage: storageUsage2() }),
      u: d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    };
  }
  // params/grads: { name: GPUBuffer }. counts: { name: elementCount }.
  // lrOverride: { name: lr } (e.g. the decayed position LR for xyz).
  // Records all group updates into one compute pass on `encoder`.
  step(encoder, params, grads, counts, lrOverride = {}) {
    this.t++;
    const bc1 = 1 - Math.pow(this.beta1, this.t);
    const bc2 = 1 - Math.pow(this.beta2, this.t);
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipe);
    for (const key of Object.keys(this.lrs)) {
      const n = counts[key];
      if (!n || !params[key] || !grads[key]) continue;
      this._ensure(key, n);
      const st = this.state[key];
      const lr = lrOverride[key] ?? this.lrs[key];
      this.dev.queue.writeBuffer(st.u, 0, new Float32Array([lr, this.beta1, this.beta2, this.eps, bc1, bc2]));
      // per-group extras: a floor for log-scale, a regulariser for opacity
      const ex = (this.extras && this.extras[key]) || {};
      const mode = (ex.floor !== undefined ? 1 : 0) | (ex.reg ? 2 : 0);
      this.dev.queue.writeBuffer(st.u, 24, new Uint32Array([n, mode]));
      this.dev.queue.writeBuffer(st.u, 32, new Float32Array([ex.floor !== undefined ? ex.floor : -1e30, ex.reg || 0, 0, 0]));
      const bg = this.dev.createBindGroup({
        layout: this.pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params[key] } },
          { binding: 1, resource: { buffer: st.m } },
          { binding: 2, resource: { buffer: st.v } },
          { binding: 3, resource: { buffer: grads[key] } },
          { binding: 4, resource: { buffer: st.u } }
        ]
      });
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(...wgGrid(n));
    }
    pass.end();
  }
  // zero a group's m/v moments (used when the trainer resets opacities, matching
  // core/trainer.js clearing opt.m/v.opacityRaw so the reset isn't fought by Adam).
  zeroMoments(key) {
    const st = this.state[key];
    if (!st) return;
    const z = new Uint8Array(st.cap * 4);
    this.dev.queue.writeBuffer(st.m, 0, z);
    this.dev.queue.writeBuffer(st.v, 0, z);
  }
  // keep moments consistent when densify/prune rebuilds the gaussian set. `remap`
  // is the same structure core/optim.js.reindex expects: { oldCount, newCount,
  // src[newIndex] -> oldIndex or -1 }. Rebuilds each group's m/v on the GPU-side
  // arrays via a CPU round-trip (densify already round-trips the model), zeroing
  // moments for freshly created params.
  async reindex(remap, perGroup) {
    const d = this.dev;
    for (const key of Object.keys(this.state)) {
      const per = perGroup[key];
      const st = this.state[key];
      const oldBytes = remap.oldCount * per * 4;
      const rb = (buf) => {
        const stg = d.createBuffer({ size: oldBytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const enc = d.createCommandEncoder();
        enc.copyBufferToBuffer(buf, 0, stg, 0, oldBytes);
        d.queue.submit([enc.finish()]);
        return stg;
      };
      const sm = rb(st.m), sv = rb(st.v);
      await sm.mapAsync(GPUMapMode.READ);
      await sv.mapAsync(GPUMapMode.READ);
      const om = new Float32Array(sm.getMappedRange().slice(0));
      const ov = new Float32Array(sv.getMappedRange().slice(0));
      sm.unmap();
      sv.unmap();
      sm.destroy();
      sv.destroy();
      const nm = new Float32Array(remap.newCount * per);
      const nv = new Float32Array(remap.newCount * per);
      for (let i = 0; i < remap.newCount; i++) {
        const o = remap.src[i];
        if (o >= 0) {
          nm.set(om.subarray(o * per, o * per + per), i * per);
          nv.set(ov.subarray(o * per, o * per + per), i * per);
        }
      }
      this._ensure(key, remap.newCount * per);
      d.queue.writeBuffer(this.state[key].m, 0, nm);
      d.queue.writeBuffer(this.state[key].v, 0, nv);
    }
  }
};

// src/js/gpu/backend_gpu.js
var STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
var READBACK = () => GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST;
var shFloats = (deg) => (deg + 1) * (deg + 1) * 3 - 3;
var GPUBackend = class {
  constructor() {
    this.name = "webgpu";
    this.ready = false;
    this.dev = null;
    this.cap = 0;
    this.W = 0;
    this.H = 0;
    this._chain = Promise.resolve();
    this._sortSeq = 0;
    this._cache = null;
    this.useSharedTile = false;
    this._bgCache = /* @__PURE__ */ new Map();
    this._zeroSh = null;
  }
  // Bind-group creation is not free, and every pass in this backend was building
  // a fresh one on every dispatch of every step. The set of (pipeline, buffers)
  // combinations is tiny and only changes when buffers are reallocated, so they
  // are cached and the cache is dropped in _ensure().
  _bindCached(key, pipe, buffers) {
    const hit = this._bgCache.get(key);
    if (hit && hit.buffers.length === buffers.length && hit.buffers.every((b, i) => b === buffers[i]))
      return hit.bg;
    const bg = this._bind(pipe, buffers, key);   // key names it if a buffer is missing
    this._bgCache.set(key, { bg, buffers: buffers.slice() });
    return bg;
  }
  // ── device diagnostics ────────────────────────────────────────────────────
  // Anything that goes wrong on the device is reported through here. Without it
  // a GPU failure is completely invisible: WebGPU does not throw, it marks the
  // object invalid and drops the work, so training carries on counting
  // iterations while nothing actually happens. The user then exports a model
  // that stopped improving at some arbitrary point and has no way to know.
  onDiagnostic(fn) {
    this._diag = fn;
  }
  _report(level, msg) {
    this.diagnostics = this.diagnostics || [];
    this.diagnostics.push({ level, msg });
    try {
      this._diag && this._diag(level, msg);
    } catch (_) {
    }
  }
  async init() {
    if (typeof navigator === "undefined" || !navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return false;
    /* A device is created with WebGPU's baseline limits unless asked otherwise,
     * and the baseline maxStorageBufferBindingSize is 128 MiB. The projection
     * buffer is 64 floats per gaussian, so that is a hard wall at 524,288
     * capacity — about 350,000 live splats — on hardware that offers 4 GiB.
     * The Splatter stage already requests the adapter's real limits; the
     * trainer never did, which is why 1.1.0's raised budget hit this wall.
     *
     * Request what the adapter actually has for every limit that scales with
     * the model, and keep the resulting numbers so the trainer can cap the
     * population BEFORE a bind fails rather than after. */
    const want = ["maxStorageBufferBindingSize", "maxBufferSize",
                  "maxComputeWorkgroupStorageSize", "maxComputeWorkgroupsPerDimension",
                  "maxStorageBuffersPerShaderStage"];
    const requiredLimits = {};
    for (const k of want) if (adapter.limits[k] !== undefined) requiredLimits[k] = adapter.limits[k];
    try {
      this.dev = await adapter.requestDevice({ requiredLimits });
    } catch (e) {
      // an adapter can advertise a limit it then refuses; fall back to defaults
      // rather than have no device at all, and say so
      this.dev = await adapter.requestDevice();
      this._report("warn", `could not raise GPU limits (${e.message || e}) — running at WebGPU defaults, ` +
        `which caps the trainer near 350k splats`);
    }
    this.limits = {
      bindingBytes: this.dev.limits.maxStorageBufferBindingSize,
      bufferBytes: this.dev.limits.maxBufferSize,
    };
    // the largest per-gaussian binding is bProj at PROJ_STRIDE floats; the
    // capacity that fits is what the trainer must never allocate past
    this.maxCapacity = Math.floor(Math.min(this.limits.bindingBytes, this.limits.bufferBytes) / (PROJ_STRIDE * 4));
    this._report("info", `GPU limits: storage binding ${(this.limits.bindingBytes / 1048576).toFixed(0)} MiB, ` +
      `buffer ${(this.limits.bufferBytes / 1048576).toFixed(0)} MiB -> capacity for ${this.maxCapacity.toLocaleString()} gaussians`);
    this.adapterInfo = adapter.info || (adapter.requestAdapterInfo ? null : null);
    if (this.dev.lost) this.dev.lost.then((info) => {
      this.ready = false;
      this.deviceLost = true;
      this._report("error", `WebGPU device lost: ${info && info.message ? info.message : "no reason given"}`);
    });
    this.dev.onuncapturederror = (e) => {
      const m = e && e.error ? e.error.message || String(e.error) : "unknown";
      /* A rejected dispatch invalidates the WHOLE command buffer, so the step
       * is dropped: no render, no gradients, no loss. But the gradient buffers
       * still hold the PREVIOUS step's values, and the optimiser happily
       * applies them again — and again, every step, marching parameters in one
       * direction with no correction until scales explode and size-control
       * prunes the model away. Training does not stop, it just stops learning
       * and then destroys what it had.
       *
       * That is a far worse outcome than halting, so a validation error is now
       * fatal to the run rather than a one-line note in the log. */
      if (!this._sawUncaptured) {
        this._sawUncaptured = true;
        this.gpuFaulted = m;
        this._report("error",
          `WebGPU rejected a command: ${m}\n` +
          `Training has been stopped — continuing would apply stale gradients ` +
          `every step and wreck the model rather than improve it.`);
      }
    };
    const built = [];
    const pipe = async (code, label) => {
      this.dev.pushErrorScope("validation");
      let p = null, err = null;
      try {
        p = await this.dev.createComputePipelineAsync({
          layout: "auto",
          compute: { module: this.dev.createShaderModule({ code }), entryPoint: "main" }
        });
      } catch (e) {
        err = e;
      }
      const scoped = await this.dev.popErrorScope();
      if (err || scoped) {
        this._report("warn", `shader "${label}" rejected by this GPU: ${err && err.message || scoped && scoped.message || "validation error"}`);
        return null;
      }
      built.push(label);
      return p;
    };
    this.pPre = await pipe(PREPROCESS_WGSL, "preprocess");
    this.pFwd = await pipe(FORWARD_WGSL, "forward");
    this.pBwd = await pipe(BACKWARD_WGSL, "backward");
    this.pGrad = await pipe(GRADPROJ_WGSL, "gradproj");
    if (!this.pPre || !this.pFwd || !this.pBwd || !this.pGrad) {
      this._report("error", "core WebGPU shaders failed to compile on this device \u2014 falling back to the CPU trainer");
      return false;
    }
    this.pFwdSM = await pipe(FORWARD_SM_WGSL, "forward-shared");
    this.pBwdSM = await pipe(BACKWARD_SM_WGSL, "backward-shared");
    this.useSharedTile = !!(this.pFwdSM && this.pBwdSM);
    if (!this.useSharedTile) {
      this.pFwdSM = null;
      this.pBwdSM = null;
    }
    this.pBwdFP = await pipe(BACKWARD_TILED_FP_WGSL, "backward-tiled-fixedpoint");
    this.useTiledFP = !!this.pBwdFP;
    this.pBwdTiled = await pipe(BACKWARD_TILED_WGSL, "backward-tiled");
    this.useTiledGrad = !!this.pBwdTiled;
    this.pLossL1 = await pipe(LOSS_L1_WGSL, "loss-l1");
    this.pLossFwd = await pipe(LOSS_FWD_WGSL, "loss-ssim-forward");
    this.pLossAdjoint = await pipe(LOSS_ADJOINT_WGSL, "loss-ssim-adjoint");
    this.lossGPU = !!(this.pLossL1 && this.pLossFwd && this.pLossAdjoint);
    this.pGradSplit = await pipe(GRADSPLIT_WGSL, "grad-split");
    this.pStatsAccum = await pipe(STATSACCUM_WGSL, "stats-accum");
    this.residentCapable = this.lossGPU && !!(this.pGradSplit && this.pStatsAccum);
    this.resident = false;
    this.dev.pushErrorScope("validation");
    try {
      this.sorter = new GPUSorter(this.dev);
    } catch (e) {
      this.sorter = null;
      this._report("warn", `GPU sorter unavailable: ${e.message}`);
    }
    const sortErr = await this.dev.popErrorScope();
    if (sortErr) {
      this.sorter = null;
      this._report("warn", `GPU sorter shaders rejected: ${sortErr.message} \u2014 using the CPU depth sort`);
    }
    this.useGpuSort = !!this.sorter;
    this._report("info", `GPU paths built: ${built.join(", ")}`);
    this.ready = true;
    return true;
  }
  _serial(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.then(() => {
    }, () => {
    });
    return run;
  }
  // Ensure device buffers are large enough. N-sized (params/proj/grad/staging)
  // and viewport-sized (image/tiles) allocations are handled independently, and
  // capacity only ever grows — in 8192-Gaussian chunks — so densification adds
  // splats for thousands of iterations without reallocating every 100 steps.
  _ensure(N, W, H) {
    const d = this.dev;
    const growN = N > this.cap;
    const changeWH = W !== this.W || H !== this.H;
    if (!growN && !changeWH) return;
    const mk = (bytes) => d.createBuffer({ size: Math.max(16, bytes), usage: STORAGE });
    if (growN) {
      const want = Math.ceil(N * 1.5);
      let grown = Math.max(this.cap, Math.ceil(want / 8192) * 8192);
      // never allocate a buffer the device cannot bind; grow to the ceiling
      // instead and let the trainer's population cap hold there
      if (this.maxCapacity && grown > this.maxCapacity) grown = Math.max(N, Math.floor(this.maxCapacity / 8192) * 8192);
      this.cap = grown;
      const cap = this.cap;
      this.bXyz = mk(cap * 3 * 4);
      this.bQuat = mk(cap * 4 * 4);
      this.bLog = mk(cap * 3 * 4);
      this.bCol = mk(cap * 3 * 4);
      this.bOp = mk(cap * 4);
      const shMax = Math.max(1, this._maxShFloats || 45);
      this.shCap = shMax;
      this.bShRest = mk(cap * shMax * 4);
      this.bShRestGrad = mk(cap * shMax * 4);
      this.bProj = mk(cap * PROJ_STRIDE * 4);
      this.bGacc = mk(cap * GACC_STRIDE * 4);
      this.bGrad = mk(cap * GRAD_STRIDE * 4);
      this.bSorted = mk(cap * 8 * 4);
      this.sortedCap = cap * 8;
      this.rbProj = d.createBuffer({ size: cap * PROJ_STRIDE * 4, usage: READBACK() });
      this.rbGrad = d.createBuffer({ size: cap * GRAD_STRIDE * 4, usage: READBACK() });
      this.rbShGrad = d.createBuffer({ size: cap * this.shCap * 4, usage: READBACK() });
      this._cache = null;
      this._bgCache.clear();
    }
    if (changeWH) {
      this.W = W;
      this.H = H;
      const px = W * H;
      this.tilesX = Math.ceil(W / TILE);
      this.tilesY = Math.ceil(H / TILE);
      this.nTiles = this.tilesX * this.tilesY;
      this.bTileStart = mk(this.nTiles * 4);
      this.bTileCount = mk(this.nTiles * 4);
      this.bImage = mk(px * 3 * 4);
      this.bDL = mk(px * 3 * 4);
      this.rbImg = d.createBuffer({ size: px * 3 * 4, usage: READBACK() });
      this.bGT = mk(px * 3 * 4);
      this.bDMux = mk(px * 4);
      this.bDMuxx = mk(px * 4);
      this.bDMuxy = mk(px * 4);
      this.bSums = mk(8);
      this.rbSums = d.createBuffer({ size: 8, usage: READBACK() });
      this._cache = null;
      this._bgCache.clear();
    }
    if (!this.uCam) this.uCam = d.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    if (!this.uLoss) this.uLoss = d.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  // shRest/shGrad STORAGE stride in floats per Gaussian. The readback path packs
  // to the active degree (small uploads); the resident path stores at the run's
  // MAX degree so the device layout never changes when SH warm-up adds a band.
  _shStorePer() {
    return this.resident ? this._residentShPer || 0 : shFloats(this._shDegree ?? 0);
  }
  _writeCam(cam, N) {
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
    u[21] = N;
    u[22] = this.tilesX;
    u[23] = this.tilesY;
    const bg = this._bg || [0, 0, 0];
    f[24] = bg[0];
    f[25] = bg[1];
    f[26] = bg[2];
    f[27] = this._shDegree ?? 0;
    f[28] = this._shStorePer();
    f[29] = this._shW ?? 1;
    f[30] = this.densifySignal === "legacy" ? 1 : 0;   // see Cam.shcfg.z in raster.js
    f[31] = this.fixedRadius ? 1 : 0;                   // see Cam.shcfg.w
    this.dev.queue.writeBuffer(this.uCam, 0, b);
  }
  _bind(pipe, buffers, label) {
    // same guard as the sorter's _bind: name the missing buffer
    const bad = buffers.findIndex((b) => !b);
    if (bad >= 0)
      throw new Error(`bind group ${label || "(unlabelled)"}: buffer at binding ${bad} is undefined — ` +
        `it was never allocated for this configuration`);
    return this.dev.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: buffers.map((buffer, i) => ({ binding: i, resource: { buffer } }))
    });
  }
  _uploadModel(model2, force = false) {
    this._shDegree = model2.shDegree ?? 0;
    if (this.resident && !force) return;
    const q = this.dev.queue, N = model2.count;
    q.writeBuffer(this.bXyz, 0, model2.xyz.buffer, model2.xyz.byteOffset, N * 3 * 4);
    q.writeBuffer(this.bQuat, 0, model2.quat.buffer, model2.quat.byteOffset, N * 4 * 4);
    q.writeBuffer(this.bLog, 0, model2.logScale.buffer, model2.logScale.byteOffset, N * 3 * 4);
    q.writeBuffer(this.bCol, 0, model2.colorRaw.buffer, model2.colorRaw.byteOffset, N * 3 * 4);
    const per = this.resident ? this._residentShPer || 0 : shFloats(this._shDegree);
    if (per > 0 && model2.shRest && model2.shRest.length >= N * 45) {
      if (!this._shScratch || this._shScratch.length < N * per) this._shScratch = new Float32Array(N * per);
      const sc = this._shScratch, src = model2.shRest;
      for (let i = 0; i < N; i++) {
        const a = i * per, b = i * 45;
        for (let k = 0; k < per; k++) sc[a + k] = src[b + k];
      }
      q.writeBuffer(this.bShRest, 0, sc.buffer, sc.byteOffset, N * per * 4);
    }
    q.writeBuffer(this.bOp, 0, model2.opacityRaw.buffer, model2.opacityRaw.byteOffset, N * 4);
  }
  // Declared by the trainer before the first render so buffers are sized to the
  // degree this run will actually reach.
  setMaxShDegree(deg) {
    this._maxShDeg = Math.max(0, deg | 0);
    const want = Math.max(1, shFloats(this._maxShDeg));
    if (want !== this._maxShFloats) {
      this._maxShFloats = want;
      this.cap = 0;
      this._bgCache.clear();
    }
  }
  render(model2, camera, bg = [0, 0, 0], wantBackward = true, wantImage = true) {
    return this._serial(() => this._render(model2, camera, bg, wantImage));
  }
  // record the per-Gaussian preprocess pass into an existing encoder
  _recordPreprocess(enc, N) {
    const p = enc.beginComputePass();
    p.setPipeline(this.pPre);
    p.setBindGroup(0, this._bindCached("pre", this.pPre, [this.bXyz, this.bQuat, this.bLog, this.bCol, this.bOp, this.bProj, this.uCam, this.bShRest]));
    p.dispatchWorkgroups(...wgGrid(N));
    p.end();
  }
  // record the forward rasterize (→ bImage) into an existing encoder
  _recordForward(enc, sortedIds, tileStart, tileCount, W, H) {
    const fwd = this.useSharedTile && this.pFwdSM ? this.pFwdSM : this.pFwd;
    const p = enc.beginComputePass();
    p.setPipeline(fwd);
    p.setBindGroup(0, this._bindCached("fwd", fwd, [this.bProj, sortedIds, tileStart, tileCount, this.bImage, this.uCam]));
    p.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
    p.end();
  }
  async _render(model2, camera, bg, wantImage = true) {
    if (!this.useGpuSort) return this._renderCPUSort(model2, camera, bg);
    const N = model2.count, { W, H } = camera;
    this._bg = bg;
    this._ensure(N, W, H);
    this._uploadModel(model2);
    this._writeCam(camera, N);
    const d = this.dev;
    {
      const enc = d.createCommandEncoder();
      this._recordPreprocess(enc, N);
      d.queue.submit([enc.finish()]);
    }
    const sorted = await this.sorter.bin(this.bProj, N, W, H, this.tilesX, this.tilesY, this.nTiles);
    const token = ++this._sortSeq;
    this._cache = { token, sortedIds: sorted.sortedIds, tileStart: sorted.tileStart, tileCount: sorted.tileCount, N, W, H };
    {
      const enc = d.createCommandEncoder();
      this._recordForward(enc, sorted.sortedIds, sorted.tileStart, sorted.tileCount, W, H);
      if (wantImage) enc.copyBufferToBuffer(this.bImage, 0, this.rbImg, 0, W * H * 3 * 4);
      d.queue.submit([enc.finish()]);
    }
    let image = null;
    if (wantImage) {
      await this.rbImg.mapAsync(GPUMapMode.READ, 0, W * H * 3 * 4);
      image = new Float32Array(this.rbImg.getMappedRange(0, W * H * 3 * 4).slice(0));
      this.rbImg.unmap();
    }
    return { image, ctx: { N, W, H, image, bg, gpuSort: true, sortToken: token, imageOnGPU: !wantImage } };
  }
  // original CPU depth-sort path, kept as a fallback (used when the GPU sorter is
  // unavailable, or when useGpuSort is explicitly disabled)
  async _renderCPUSort(model2, camera, bg) {
    const N = model2.count, { W, H } = camera;
    this._bg = bg;
    this._ensure(N, W, H);
    this._uploadModel(model2);
    this._writeCam(camera, N);
    const d = this.dev;
    {
      const enc = d.createCommandEncoder();
      this._recordPreprocess(enc, N);
      enc.copyBufferToBuffer(this.bProj, 0, this.rbProj, 0, N * PROJ_STRIDE * 4);
      d.queue.submit([enc.finish()]);
    }
    await this.rbProj.mapAsync(GPUMapMode.READ, 0, N * PROJ_STRIDE * 4);
    const proj = new Float32Array(this.rbProj.getMappedRange(0, N * PROJ_STRIDE * 4).slice(0));
    this.rbProj.unmap();
    const bins = this._bin(proj, N, W, H);
    d.queue.writeBuffer(this.bTileStart, 0, bins.start);
    d.queue.writeBuffer(this.bTileCount, 0, bins.count);
    if (bins.sorted.length > this.sortedCap) {
      this.bSorted = d.createBuffer({ size: bins.sorted.length * 4, usage: STORAGE });
      this.sortedCap = bins.sorted.length;
    }
    d.queue.writeBuffer(this.bSorted, 0, bins.sorted);
    {
      const fwd = this.useSharedTile && this.pFwdSM ? this.pFwdSM : this.pFwd;
      const enc = d.createCommandEncoder();
      const p = enc.beginComputePass();
      p.setPipeline(fwd);
      p.setBindGroup(0, this._bind(fwd, [this.bProj, this.bSorted, this.bTileStart, this.bTileCount, this.bImage, this.uCam]));
      p.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
      p.end();
      enc.copyBufferToBuffer(this.bImage, 0, this.rbImg, 0, W * H * 3 * 4);
      d.queue.submit([enc.finish()]);
    }
    await this.rbImg.mapAsync(GPUMapMode.READ, 0, W * H * 3 * 4);
    const image = new Float32Array(this.rbImg.getMappedRange(0, W * H * 3 * 4).slice(0));
    this.rbImg.unmap();
    const radius = new Float32Array(N);
    for (let i = 0; i < N; i++) radius[i] = proj[i * PROJ_STRIDE + OFF.radius];
    return { image, ctx: { N, W, H, proj, bins, image, bg, radius } };
  }
  // bin each kept Gaussian into the tiles its screen bbox covers, sort each
  // tile's list front-to-back by depth (same compositing order as the CPU sort)
  _bin(proj, N, W, H) {
    const txN = Math.ceil(W / TILE), tyN = Math.ceil(H / TILE), nT = txN * tyN;
    const count = new Uint32Array(nT);
    const rec = [];
    for (let i = 0; i < N; i++) {
      const b = i * PROJ_STRIDE;
      if (proj[b + OFF.keep] < 0.5) continue;
      const u = proj[b + OFF.u], v = proj[b + OFF.v], rad = proj[b + OFF.radius], z = proj[b + OFF.depth];
      const x0 = Math.max(0, Math.floor((u - rad) / TILE)), x1 = Math.min(txN - 1, Math.floor((u + rad) / TILE));
      const y0 = Math.max(0, Math.floor((v - rad) / TILE)), y1 = Math.min(tyN - 1, Math.floor((v + rad) / TILE));
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
        const tile = ty * txN + tx;
        count[tile]++;
        rec.push({ tile, z, i });
      }
    }
    const start = new Uint32Array(nT);
    let acc = 0;
    for (let t = 0; t < nT; t++) {
      start[t] = acc;
      acc += count[t];
    }
    const sorted = new Uint32Array(acc), cursor = start.slice();
    rec.sort((a, b) => a.tile - b.tile || a.z - b.z);
    for (const r of rec) sorted[cursor[r.tile]++] = r.i;
    return { start, count, sorted };
  }
  backward(model2, camera, ctx, dL) {
    return this._serial(() => this._backward(model2, camera, ctx, dL));
  }
  async _backward(model2, camera, ctx, dL) {
    this._shDegree = model2.shDegree ?? 0;
    this._shW = 1;
    const { N, W, H } = ctx;
    const d = this.dev, q = d.queue;
    this._bg = ctx.bg;
    this._ensure(N, W, H);
    this._writeCam(camera, N);
    let sortedIds, tileStart, tileCount;
    if (ctx.gpuSort) {
      const c = this._cache;
      if (c && ctx.sortToken === c.token && c.N === N && c.W === W && c.H === H) {
        sortedIds = c.sortedIds;
        tileStart = c.tileStart;
        tileCount = c.tileCount;
      } else {
        this._uploadModel(model2);
        {
          const enc2 = d.createCommandEncoder();
          this._recordPreprocess(enc2, N);
          q.submit([enc2.finish()]);
        }
        const s = await this.sorter.bin(this.bProj, N, W, H, this.tilesX, this.tilesY, this.nTiles);
        sortedIds = s.sortedIds;
        tileStart = s.tileStart;
        tileCount = s.tileCount;
      }
    } else {
      q.writeBuffer(this.bProj, 0, ctx.proj.buffer, ctx.proj.byteOffset, N * PROJ_STRIDE * 4);
      q.writeBuffer(this.bQuat, 0, model2.quat.buffer, model2.quat.byteOffset, N * 4 * 4);
      q.writeBuffer(this.bTileStart, 0, ctx.bins.start);
      q.writeBuffer(this.bTileCount, 0, ctx.bins.count);
      if (ctx.bins.sorted.length > this.sortedCap) {
        this.bSorted = d.createBuffer({ size: ctx.bins.sorted.length * 4, usage: STORAGE });
        this.sortedCap = ctx.bins.sorted.length;
      }
      q.writeBuffer(this.bSorted, 0, ctx.bins.sorted);
      sortedIds = this.bSorted;
      tileStart = this.bTileStart;
      tileCount = this.bTileCount;
    }
    q.writeBuffer(this.bImage, 0, ctx.image.buffer, ctx.image.byteOffset, W * H * 3 * 4);
    q.writeBuffer(this.bDL, 0, dL.buffer, dL.byteOffset, W * H * 3 * 4);
    const enc = d.createCommandEncoder();
    enc.clearBuffer(this.bGacc, 0, N * GACC_STRIDE * 4);
    {
      const bwd = this.useTiledFP && this.pBwdFP ? this.pBwdFP : this.useTiledGrad && this.pBwdTiled ? this.pBwdTiled : this.useSharedTile && this.pBwdSM ? this.pBwdSM : this.pBwd;
      const p = enc.beginComputePass();
      p.setPipeline(bwd);
      p.setBindGroup(0, this._bindCached("bwd", bwd, [this.bProj, sortedIds, tileStart, tileCount, this.bImage, this.bDL, this.bGacc, this.uCam]));
      p.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
      p.end();
    }
    {
      const shN2 = this._shStorePer() * N;
      if (shN2 > 0) enc.clearBuffer(this.bShRestGrad, 0, shN2 * 4);
      const p = enc.beginComputePass();
      p.setPipeline(this.pGrad);
      p.setBindGroup(0, this._bindCached("grad", this.pGrad, [this.bProj, this.bGacc, this.bQuat, this.bGrad, this.uCam, this.bShRestGrad]));
      p.dispatchWorkgroups(...wgGrid(N));
      p.end();
    }
    const shN = shFloats(this._shDegree) * N;
    enc.copyBufferToBuffer(this.bGrad, 0, this.rbGrad, 0, N * GRAD_STRIDE * 4);
    if (shN > 0) enc.copyBufferToBuffer(this.bShRestGrad, 0, this.rbShGrad, 0, shN * 4);
    q.submit([enc.finish()]);
    return this._readGrads(N, shN);
  }
  // Read the gradient record and the (packed) SH gradient back. Both copies were
  // recorded into the SAME submit above, and both maps are awaited together, so
  // this costs one pipeline round-trip. Previously the SH gradient went out in
  // its own encoder + submit + mapAsync, which added a second full GPU stall to
  // every step the moment a user picked anything other than the RGB preset —
  // most of the "SH is slow" that isn't the 45-float stride.
  async _readGrads(N, shN) {
    const gradBytes = N * GRAD_STRIDE * 4;
    const maps = [this.rbGrad.mapAsync(GPUMapMode.READ, 0, gradBytes)];
    if (shN > 0) maps.push(this.rbShGrad.mapAsync(GPUMapMode.READ, 0, shN * 4));
    await Promise.all(maps);
    const G = new Float32Array(this.rbGrad.getMappedRange(0, gradBytes).slice(0));
    this.rbGrad.unmap();
    let S = null;
    if (shN > 0) {
      S = new Float32Array(this.rbShGrad.getMappedRange(0, shN * 4).slice(0));
      this.rbShGrad.unmap();
    }
    return this._unpackGrads(G, N, S);
  }
  _unpackGrads(G, N, Sh = null) {
    const xyz = new Float32Array(N * 3), logScale = new Float32Array(N * 3), quat = new Float32Array(N * 4);
    const colorRaw = new Float32Array(N * 3), opacityRaw = new Float32Array(N);
    const gradScreen = new Float32Array(N), radius = new Float32Array(N), seen = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      const b = i * GRAD_STRIDE;
      xyz[3 * i] = G[b];
      xyz[3 * i + 1] = G[b + 1];
      xyz[3 * i + 2] = G[b + 2];
      logScale[3 * i] = G[b + 3];
      logScale[3 * i + 1] = G[b + 4];
      logScale[3 * i + 2] = G[b + 5];
      quat[4 * i] = G[b + 6];
      quat[4 * i + 1] = G[b + 7];
      quat[4 * i + 2] = G[b + 8];
      quat[4 * i + 3] = G[b + 9];
      colorRaw[3 * i] = G[b + 10];
      colorRaw[3 * i + 1] = G[b + 11];
      colorRaw[3 * i + 2] = G[b + 12];
      opacityRaw[i] = G[b + 13];
      gradScreen[i] = G[b + 14];
      radius[i] = G[b + 15];
      seen[i] = radius[i] > 0 ? 1 : 0;
    }
    let shRest = null;
    const per = shFloats(this._shDegree ?? 0);
    if (Sh && per > 0) {
      shRest = new Float32Array(N * 45);
      for (let i = 0; i < N; i++) {
        const src = i * per, dst = i * 45;
        for (let k = 0; k < per; k++) shRest[dst + k] = Sh[src + k];
      }
    }
    return { xyz, logScale, quat, colorRaw, shRest, opacityRaw, gradScreen, seen, radius };
  }
  _writeLoss(W, H, chan, lambda, wl1) {
    const b = new ArrayBuffer(32), u = new Uint32Array(b), f = new Float32Array(b);
    u[0] = W;
    u[1] = H;
    u[2] = W * H;
    u[3] = chan;
    f[4] = lambda;
    f[5] = wl1;
    u[6] = 0;
    u[7] = 0;
    this.dev.queue.writeBuffer(this.uLoss, 0, b);
  }
  // GPU loss: reads bImage (rendered) + bGT (ground truth) → writes dL/dimage into
  // bDL and accumulates ΣL1, Σmap into bSums. No image readback, no dL upload. One
  // L1 submit, then one submit per channel (fwd → scatter → combine), so the
  // single loss uniform is correct per channel. Mirrors loss_sim.mjs exactly.
  _computeLossGPU(W, H, lambda) {
    const d = this.dev, q = d.queue, N = W * H, wg = wgGrid(N);   // pixels; folds past 4.19M
    const wl1 = lambda > 0 ? (1 - lambda) / (N * 3) : 1;
    this._writeLoss(W, H, 0, lambda, wl1);
    {
      const enc = d.createCommandEncoder();
      const p = enc.beginComputePass();
      p.setPipeline(this.pLossL1);
      p.setBindGroup(0, this._bind(this.pLossL1, [this.bImage, this.bGT, this.bDL, this.uLoss], "bImage+bGT+bDL+uLoss"));
      p.dispatchWorkgroups(...wg);
      p.end();
      q.submit([enc.finish()]);
    }
    if (lambda <= 0) return;
    for (let c = 0; c < 3; c++) {
      this._writeLoss(W, H, c, lambda, wl1);
      const enc = d.createCommandEncoder();
      {
        const p = enc.beginComputePass();
        p.setPipeline(this.pLossFwd);
        p.setBindGroup(0, this._bind(this.pLossFwd, [this.bImage, this.bGT, this.bDMux, this.bDMuxx, this.bDMuxy, this.uLoss], "bImage+bGT+bDMux+bDMuxx+bDMuxy+uLoss"));
        p.dispatchWorkgroups(...wg);
        p.end();
      }
      {
        const p = enc.beginComputePass();
        p.setPipeline(this.pLossAdjoint);
        p.setBindGroup(0, this._bind(this.pLossAdjoint, [this.bImage, this.bGT, this.bDMux, this.bDMuxx, this.bDMuxy, this.bDL, this.uLoss], "bImage+bGT+bDMux+bDMuxx+bDMuxy+bDL+uLoss"));
        p.dispatchWorkgroups(...wg);
        p.end();
      }
      q.submit([enc.finish()]);
    }
  }
  // Diagnostic: run the GPU loss for an explicit pred/gt and read dL back, so
  // gpu_parity.html can compare it to core/loss.js's grad per pixel on real
  // hardware. Not used in training.
  async debugLoss(pred, gt, W, H, lambda) {
    return this._serial(async () => {
      const d = this.dev, q = d.queue, N = W * H;
      this._ensure(1, W, H);
      q.writeBuffer(this.bImage, 0, pred.buffer, pred.byteOffset, W * H * 3 * 4);
      q.writeBuffer(this.bGT, 0, gt.buffer, gt.byteOffset, W * H * 3 * 4);
      this._computeLossGPU(W, H, lambda);
      const stg = d.createBuffer({ size: W * H * 3 * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const enc = d.createCommandEncoder();
      enc.copyBufferToBuffer(this.bDL, 0, stg, 0, W * H * 3 * 4);
      q.submit([enc.finish()]);
      await stg.mapAsync(GPUMapMode.READ);
      const dL = new Float32Array(stg.getMappedRange().slice(0));
      stg.unmap();
      stg.destroy();
      return { dL };
    });
  }
  // Fused loss + backward with the image kept on the GPU. `ctx` comes from a
  // render(..., wantImage=false): the rendered image is in bImage. Computes the
  // loss + dL on-device, then the analytic backward, and reads back only the
  // gradients (for the CPU optimizer/densify) plus — when readLoss — two scalars.
  lossBackward(model2, camera, ctx, gtImage, lambda, readLoss = true, readGrads = true) {
    return this._serial(() => this._lossBackward(model2, camera, ctx, gtImage, lambda, readLoss, readGrads));
  }
  async _lossBackward(model2, camera, ctx, gtImage, lambda, readLoss, readGrads = true) {
    this._shDegree = model2.shDegree ?? 0;
    this._shW = this.resident ? this._residentInvK ?? 1 : 1;
    const shClear = this.resident ? !!this._residentFirst : true;
    const { N, W, H } = ctx;
    const d = this.dev, q = d.queue;
    this._bg = ctx.bg;
    this._ensure(N, W, H);
    this._writeCam(camera, N);
    let sortedIds, tileStart, tileCount;
    const c = this._cache;
    if (c && ctx.sortToken === c.token && c.N === N && c.W === W && c.H === H) {
      sortedIds = c.sortedIds;
      tileStart = c.tileStart;
      tileCount = c.tileCount;
    } else {
      this._uploadModel(model2);
      {
        const enc2 = d.createCommandEncoder();
        this._recordPreprocess(enc2, N);
        q.submit([enc2.finish()]);
      }
      const s = await this.sorter.bin(this.bProj, N, W, H, this.tilesX, this.tilesY, this.nTiles);
      sortedIds = s.sortedIds;
      tileStart = s.tileStart;
      tileCount = s.tileCount;
      {
        const enc2 = d.createCommandEncoder();
        this._recordForward(enc2, sortedIds, tileStart, tileCount, W, H);
        q.submit([enc2.finish()]);
      }
    }
    q.writeBuffer(this.bGT, 0, gtImage.buffer, gtImage.byteOffset, W * H * 3 * 4);
    this._computeLossGPU(W, H, lambda);
    const bwd = this.useTiledFP && this.pBwdFP ? this.pBwdFP : this.useTiledGrad && this.pBwdTiled ? this.pBwdTiled : this.useSharedTile && this.pBwdSM ? this.pBwdSM : this.pBwd;
    const enc = d.createCommandEncoder();
    enc.clearBuffer(this.bGacc, 0, N * GACC_STRIDE * 4);
    {
      const p = enc.beginComputePass();
      p.setPipeline(bwd);
      p.setBindGroup(0, this._bindCached("bwd", bwd, [this.bProj, sortedIds, tileStart, tileCount, this.bImage, this.bDL, this.bGacc, this.uCam]));
      p.dispatchWorkgroups(Math.ceil(W / 16), Math.ceil(H / 16));
      p.end();
    }
    const shN = this._shStorePer() * N;
    if (shN > 0 && shClear) enc.clearBuffer(this.bShRestGrad, 0, shN * 4);
    {
      const p = enc.beginComputePass();
      p.setPipeline(this.pGrad);
      p.setBindGroup(0, this._bindCached("grad", this.pGrad, [this.bProj, this.bGacc, this.bQuat, this.bGrad, this.uCam, this.bShRestGrad]));
      p.dispatchWorkgroups(...wgGrid(N));
      p.end();
    }
    if (readGrads) {
      enc.copyBufferToBuffer(this.bGrad, 0, this.rbGrad, 0, N * GRAD_STRIDE * 4);
      if (shN > 0) enc.copyBufferToBuffer(this.bShRestGrad, 0, this.rbShGrad, 0, shN * 4);
    }
    q.submit([enc.finish()]);
    let grads = null;
    if (readGrads) grads = await this._readGrads(N, shN);
    return { grads, loss: null, l1: null, ssim: null };
  }
  // ── GPU-resident training path ─────────────────────────────────────────────
  // Keeps params, optimizer moments, gradients and densify stats on the device.
  // A step runs render → GPU loss → backward → grad-split → GPU Adam with no
  // gradient readback and no param upload; the CPU only syncs at densify / reset
  // / snapshot. residentInit seeds the device from the CPU model once.
  _ensureResidentGrads(N) {
    if (N <= (this.residentGradCap || 0)) return;
    const d = this.dev;
    this.residentGradCap = Math.ceil(Math.max(N, Math.ceil(N * 1.5)) / 8192) * 8192;
    const cap = this.residentGradCap;
    const mk = (bytes) => d.createBuffer({ size: Math.max(16, bytes), usage: STORAGE });
    this.gXyz = mk(cap * 3 * 4);
    this.gLog = mk(cap * 3 * 4);
    this.gQuat = mk(cap * 4 * 4);
    this.gCol = mk(cap * 3 * 4);
    this.gOp = mk(cap * 4);
    this.accStats = mk(cap * 3 * 4);
  }
  residentInit(model2, lrs, adamOpts = {}) {
    const N = model2.count;
    this.resident = true;
    this._residentShPer = shFloats(this._maxShDeg ?? 0);
    this._ensure(N, this.W || 8, this.H || 8);
    this._uploadModel(model2, true);
    const groups = { xyz: N * 3, logScale: N * 3, quat: N * 4, colorRaw: N * 3, opacityRaw: N };
    if (this._residentShPer > 0) groups.shRest = N * this._residentShPer;
    this.adam = new GPUAdam(this.dev, groups, lrs, adamOpts);
    if (this._optExtras) this.adam.extras = this._optExtras;   // set by the trainer; survives a rebuild
    this._ensureResidentGrads(N);
    if (!this.uResident) this.uResident = this.dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.residentN = N;
    this.residentResetStats();
  }
  _writeResident(N, first, collect, invK) {
    const b = new ArrayBuffer(32), u = new Uint32Array(b), f = new Float32Array(b);
    u[0] = N;
    u[1] = first ? 1 : 0;
    u[2] = collect ? 1 : 0;
    u[3] = 0;
    f[4] = invK;
    this.dev.queue.writeBuffer(this.uResident, 0, b);
  }
  // one resident view: render (no upload, image on GPU) → loss+backward (grads on
  // GPU) → de-interleave grads (scaled 1/K, accumulated) + stats. Returns scalars.
  async residentView(model2, camera, gtImage, lambda, first, invK, collect, wantImage, bg = [0, 0, 0]) {
    this._residentFirst = first;
    this._residentInvK = invK;
    const { image, ctx } = await this.render(model2, camera, bg, true, !!wantImage);
    const r = await this.lossBackward(
      model2,
      camera,
      ctx,
      gtImage,
      lambda,
      false,
      /*readGrads=*/
      false
    );
    await this._serial(() => {
      const N = model2.count;
      this._writeResident(N, first, collect, invK);
      const enc = this.dev.createCommandEncoder();
      {
        const p = enc.beginComputePass();
        p.setPipeline(this.pGradSplit);
        p.setBindGroup(0, this._bind(this.pGradSplit, [this.bGrad, this.gXyz, this.gLog, this.gQuat, this.gCol, this.gOp, this.uResident], "bGrad+gXyz+gLog+gQuat+gCol+gOp+uResident"));
        p.dispatchWorkgroups(...wgGrid(N));
        p.end();
      }
      if (collect) {
        const p = enc.beginComputePass();
        p.setPipeline(this.pStatsAccum);
        p.setBindGroup(0, this._bind(this.pStatsAccum, [this.bGrad, this.accStats, this.uResident], "bGrad+accStats+uResident"));
        p.dispatchWorkgroups(...wgGrid(N));
        p.end();
      }
      this.dev.queue.submit([enc.finish()]);
    });
    return { image: wantImage ? image : null, loss: null, l1: null, ssim: null };
  }
  // apply the accumulated (mean) gradients with the GPU optimizer, in place.
  residentAdam(N, lrOverride = {}) {
    return this._serial(() => {
      const enc = this.dev.createCommandEncoder();
      const per = this._residentShPer || 0;
      const params = { xyz: this.bXyz, logScale: this.bLog, quat: this.bQuat, colorRaw: this.bCol, opacityRaw: this.bOp };
      const grads = { xyz: this.gXyz, logScale: this.gLog, quat: this.gQuat, colorRaw: this.gCol, opacityRaw: this.gOp };
      const counts = { xyz: N * 3, logScale: N * 3, quat: N * 4, colorRaw: N * 3, opacityRaw: N };
      if (per > 0) {
        params.shRest = this.bShRest;
        grads.shRest = this.bShRestGrad;
        counts.shRest = N * per;
      }
      this.adam.step(enc, params, grads, counts, lrOverride);
      this.dev.queue.submit([enc.finish()]);
    });
  }
  residentResetStats() {
    if (!this.accStats) return;
    const enc = this.dev.createCommandEncoder();
    enc.clearBuffer(this.accStats, 0, this.residentN * 3 * 4);
    this.dev.queue.submit([enc.finish()]);
  }
  residentZeroOpacityMoments() {
    this.adam && this.adam.zeroMoments("opacityRaw");
  }
  // read params + densify stats back into the CPU model (densify / reset / snapshot)
  residentSyncToCPU(model2) {
    return this._serial(async () => {
      const d = this.dev, N = model2.count;
      const grab = async (src, floats) => {
        const bytes = floats * 4;
        const stg = d.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const enc = d.createCommandEncoder();
        enc.copyBufferToBuffer(src, 0, stg, 0, bytes);
        d.queue.submit([enc.finish()]);
        await stg.mapAsync(GPUMapMode.READ);
        const a = new Float32Array(stg.getMappedRange(0, bytes).slice(0));
        stg.unmap();
        stg.destroy();
        return a;
      };
      const per = this._residentShPer || 0;
      const [xyz, quat, log, col, op, stats, sh] = await Promise.all([
        grab(this.bXyz, N * 3),
        grab(this.bQuat, N * 4),
        grab(this.bLog, N * 3),
        grab(this.bCol, N * 3),
        grab(this.bOp, N),
        grab(this.accStats, N * 3),
        per > 0 ? grab(this.bShRest, N * per) : Promise.resolve(null)
      ]);
      model2.xyz.set(xyz.subarray(0, N * 3));
      model2.quat.set(quat.subarray(0, N * 4));
      model2.logScale.set(log.subarray(0, N * 3));
      model2.colorRaw.set(col.subarray(0, N * 3));
      model2.opacityRaw.set(op.subarray(0, N));
      if (sh) {
        for (let i = 0; i < N; i++) {
          const a = i * per, b = i * 45;
          for (let k = 0; k < per; k++) model2.shRest[b + k] = sh[a + k];
        }
      }
      for (let i = 0; i < N; i++) {
        model2.gradAccum[i] = stats[3 * i];
        model2.gradDenom[i] = stats[3 * i + 1];
        model2.maxRadius[i] = stats[3 * i + 2];
      }
    });
  }
  // re-upload params after a CPU-side structural change (densify / opacity reset)
  residentReupload(model2) {
    this._ensure(model2.count, this.W || 1, this.H || 1);
    this._uploadModel(model2, true);
    this.residentN = model2.count;
  }
  // rebuild GPU optimizer moments + grad/stat buffers after densify/prune
  async residentReindex(remap) {
    const perGroup = { xyz: 3, logScale: 3, quat: 4, colorRaw: 3, opacityRaw: 1 };
    if (this._residentShPer > 0) perGroup.shRest = this._residentShPer;
    await this.adam.reindex(remap, perGroup);
    this._ensureResidentGrads(remap.newCount);
    this.residentN = remap.newCount;
    this.residentResetStats();
  }
  sync() {
  }
  dispose() {
    try {
      this.dev && this.dev.destroy();
    } catch (_) {
    }
    this.ready = false;
  }
};

// src/core/optim.js
var Adam = class {
  constructor(lrs, opts = {}) {
    this.lrs = lrs;
    this.beta1 = opts.beta1 ?? 0.9;
    this.beta2 = opts.beta2 ?? 0.999;
    this.eps = opts.eps ?? 1e-15;
    this.m = {};
    this.v = {};
    this.t = 0;
  }
  _ensure(key, n) {
    if (!this.m[key] || this.m[key].length !== n) {
      this.m[key] = new Float32Array(n);
      this.v[key] = new Float32Array(n);
    }
  }
  // params, grads: dicts of Float32Array with matching keys.
  // lrOverride multiplies a single group (the decayed position LR on xyz).
  // opts:
  //   seen       Uint32Array(count) — 1 where the Gaussian was rasterized this
  //              step. When present the update is restricted to those Gaussians.
  //   stride     { key: floats-per-Gaussian } — required for sparse mode.
  //   activeLen  { key: floats-per-Gaussian to actually touch } — used for
  //              shRest band limiting. Defaults to stride.
  step(params, grads, lrOverride = {}, opts = {}) {
    this.t++;
    const b1 = this.beta1, b2 = this.beta2;
    const bc1 = 1 - Math.pow(b1, this.t), bc2 = 1 - Math.pow(b2, this.t);
    const seen = opts.seen || null;
    const stride = opts.stride || null;
    const activeLen = opts.activeLen || {};
    for (const key of Object.keys(this.lrs)) {
      const p = params[key], g = grads[key];
      if (!p || !g) continue;
      const n = p.length;
      this._ensure(key, n);
      const m = this.m[key], v = this.v[key];
      const lr = lrOverride[key] ?? this.lrs[key];
      // same two extras as the GPU kernel: see shaders/adam.js
      const ex = (this.extras && this.extras[key]) || {};
      const reg = ex.reg || 0, hasFloor = ex.floor !== undefined, floor = ex.floor;
      const sig = (z) => 1 / (1 + Math.exp(-z));
      const per = stride ? stride[key] | 0 : 0;
      const act = activeLen[key] !== void 0 ? activeLen[key] | 0 : per;
      if (act === 0 && per > 0) continue;
      if (seen && per > 0) {
        const count = seen.length;
        for (let gi = 0; gi < count; gi++) {
          if (!seen[gi]) continue;
          const b = gi * per, e = b + act;
          for (let i = b; i < e; i++) {
            const gv = g[i] + (reg ? reg * sig(p[i]) * (1 - sig(p[i])) : 0);
            const mi = b1 * m[i] + (1 - b1) * gv;
            const vi = b2 * v[i] + (1 - b2) * gv * gv;
            m[i] = mi;
            v[i] = vi;
            p[i] -= lr * (mi / bc1) / (Math.sqrt(vi / bc2) + this.eps);
            if (hasFloor && p[i] < floor) p[i] = floor;
          }
        }
      } else if (per > 0 && act < per) {
        const count = n / per | 0;
        for (let gi = 0; gi < count; gi++) {
          const b = gi * per, e = b + act;
          for (let i = b; i < e; i++) {
            const gv = g[i] + (reg ? reg * sig(p[i]) * (1 - sig(p[i])) : 0);
            const mi = b1 * m[i] + (1 - b1) * gv;
            const vi = b2 * v[i] + (1 - b2) * gv * gv;
            m[i] = mi;
            v[i] = vi;
            p[i] -= lr * (mi / bc1) / (Math.sqrt(vi / bc2) + this.eps);
            if (hasFloor && p[i] < floor) p[i] = floor;
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          const gv = g[i] + (reg ? reg * sig(p[i]) * (1 - sig(p[i])) : 0);
          const mi = b1 * m[i] + (1 - b1) * gv;
          const vi = b2 * v[i] + (1 - b2) * gv * gv;
          m[i] = mi;
          v[i] = vi;
          p[i] -= lr * (mi / bc1) / (Math.sqrt(vi / bc2) + this.eps);
            if (hasFloor && p[i] < floor) p[i] = floor;
        }
      }
    }
  }
  // keep optimizer state consistent when the gaussian set is rebuilt
  // (densify/prune). `remap` returns, for each new index, the old index (or -1
  // for freshly created params, which get zeroed moments).
  reindex(remap) {
    for (const key of Object.keys(this.m)) {
      const per = Math.round(this.m[key].length / remap.oldCount);
      if (!Number.isFinite(per) || per <= 0) continue;
      const nm = new Float32Array(remap.newCount * per);
      const nv = new Float32Array(remap.newCount * per);
      for (let i = 0; i < remap.newCount; i++) {
        const o = remap.src[i];
        if (o >= 0) {
          nm.set(this.m[key].subarray(o * per, o * per + per), i * per);
          nv.set(this.v[key].subarray(o * per, o * per + per), i * per);
        }
      }
      this.m[key] = nm;
      this.v[key] = nv;
    }
  }
};

// src/core/loss.js
function l1Loss(img, target) {
  const n = img.length;
  let L = 0;
  const grad = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = img[i] - target[i];
    L += Math.abs(d);
    grad[i] = Math.sign(d);
  }
  return { loss: L / n, grad, scale: 1 / n };
}
var WIN2 = 11;
var SIGMA2 = 1.5;
var C12 = 0.01 * 0.01;
var C22 = 0.03 * 0.03;
function gaussKernel2() {
  const k = new Float32Array(WIN2);
  const c = (WIN2 - 1) / 2;
  let s = 0;
  for (let i = 0; i < WIN2; i++) {
    k[i] = Math.exp(-((i - c) ** 2) / (2 * SIGMA2 * SIGMA2));
    s += k[i];
  }
  for (let i = 0; i < WIN2; i++) k[i] /= s;
  return k;
}
var KERNEL = gaussKernel2();
var reflect = (i, n) => {
  if (i < 0) i = -i;
  if (i >= n) i = 2 * n - 2 - i;
  return i;
};
var C3 = (WIN2 - 1) / 2;
function blurH(src, W, H) {
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let k = 0; k < WIN2; k++) a += src[y * W + reflect(x + k - C3, W)] * KERNEL[k];
    out[y * W + x] = a;
  }
  return out;
}
function blurV(src, W, H) {
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let k = 0; k < WIN2; k++) a += src[reflect(y + k - C3, H) * W + x] * KERNEL[k];
    out[y * W + x] = a;
  }
  return out;
}
function blur(src, W, H) {
  return blurV(blurH(src, W, H), W, H);
}
function blurHT(g, W, H) {
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gv = g[y * W + x];
    for (let k = 0; k < WIN2; k++) out[y * W + reflect(x + k - C3, W)] += gv * KERNEL[k];
  }
  return out;
}
function blurVT(g, W, H) {
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gv = g[y * W + x];
    for (let k = 0; k < WIN2; k++) out[reflect(y + k - C3, H) * W + x] += gv * KERNEL[k];
  }
  return out;
}
function blurT(g, W, H) {
  return blurHT(blurVT(g, W, H), W, H);
}
function ssimChannel(x, y, W, H) {
  const N = W * H;
  const x2 = new Float64Array(N), y2 = new Float64Array(N), xy = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    x2[i] = x[i] * x[i];
    y2[i] = y[i] * y[i];
    xy[i] = x[i] * y[i];
  }
  const mux = blur(x, W, H), muy = blur(y, W, H);
  const muxx = blur(x2, W, H), muyy = blur(y2, W, H), muxy = blur(xy, W, H);
  const map = new Float64Array(N);
  const A1 = new Float64Array(N), A2 = new Float64Array(N), B1 = new Float64Array(N), B2 = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const mx = mux[i], my = muy[i];
    const sxx = muxx[i] - mx * mx;
    const syy = muyy[i] - my * my;
    const sxy = muxy[i] - mx * my;
    const a1 = 2 * mx * my + C12, a2 = 2 * sxy + C22, b1 = mx * mx + my * my + C12, b2 = sxx + syy + C22;
    A1[i] = a1;
    A2[i] = a2;
    B1[i] = b1;
    B2[i] = b2;
    map[i] = a1 * a2 / (b1 * b2);
  }
  let mean = 0;
  for (let i = 0; i < N; i++) mean += map[i];
  mean /= N;
  const dMux = new Float64Array(N), dMuxx = new Float64Array(N), dMuxy = new Float64Array(N);
  const invN = 1 / N;
  for (let i = 0; i < N; i++) {
    const a1 = A1[i], a2 = A2[i], b1 = B1[i], b2 = B2[i];
    const mx = mux[i], my = muy[i];
    const da1_dmux = 2 * my, da2_dmux = -2 * my, db1_dmux = 2 * mx, db2_dmux = -2 * mx;
    dMux[i] = invN * (((da1_dmux * a2 + a1 * da2_dmux) * (b1 * b2) - a1 * a2 * (db1_dmux * b2 + b1 * db2_dmux)) / (b1 * b1 * b2 * b2));
    const da2_dmuxy = 2, db2_dmuxx = 1;
    dMuxy[i] = invN * (a1 * da2_dmuxy * (b1 * b2) - a1 * a2 * 0) / (b1 * b1 * b2 * b2);
    dMuxx[i] = invN * (0 * (b1 * b2) - a1 * a2 * (b1 * db2_dmuxx)) / (b1 * b1 * b2 * b2);
  }
  const gMux = blurT(dMux, W, H), gMuxx = blurT(dMuxx, W, H), gMuxy = blurT(dMuxy, W, H);
  const grad = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    grad[i] = -(gMux[i] + 2 * x[i] * gMuxx[i] + y[i] * gMuxy[i]);
  }
  return { loss: 1 - mean, grad };
}
function ssimLoss(img, target, W, H) {
  const N = W * H;
  const grad = new Float32Array(img.length);
  let loss = 0;
  for (let c = 0; c < 3; c++) {
    const x = new Float32Array(N), y = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      x[i] = img[3 * i + c];
      y[i] = target[3 * i + c];
    }
    const r = ssimChannel(x, y, W, H);
    loss += r.loss / 3;
    for (let i = 0; i < N; i++) grad[3 * i + c] = r.grad[i] / 3;
  }
  return { loss, grad };
}
function ssimValueChannel(x, y, W, H) {
  const N = W * H;
  const x2 = new Float64Array(N), y2 = new Float64Array(N), xy = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    x2[i] = x[i] * x[i];
    y2[i] = y[i] * y[i];
    xy[i] = x[i] * y[i];
  }
  const mux = blur(x, W, H), muy = blur(y, W, H);
  const muxx = blur(x2, W, H), muyy = blur(y2, W, H), muxy = blur(xy, W, H);
  let mean = 0;
  for (let i = 0; i < N; i++) {
    const mx = mux[i], my = muy[i];
    const sxx = muxx[i] - mx * mx, syy = muyy[i] - my * my, sxy = muxy[i] - mx * my;
    const a1 = 2 * mx * my + C12, a2 = 2 * sxy + C22, b1 = mx * mx + my * my + C12, b2 = sxx + syy + C22;
    mean += a1 * a2 / (b1 * b2);
  }
  return 1 - mean / N;
}
function combinedLossValue(img, target, W, H, lambda = 0.2) {
  let l1 = 0;
  for (let i = 0; i < img.length; i++) l1 += Math.abs(img[i] - target[i]);
  l1 /= img.length;
  if (lambda <= 0) return { loss: l1, l1, ssim: 0 };
  const N = W * H;
  let ssLoss = 0;
  const x = new Float32Array(N), y = new Float32Array(N);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < N; i++) {
      x[i] = img[3 * i + c];
      y[i] = target[3 * i + c];
    }
    ssLoss += ssimValueChannel(x, y, W, H) / 3;
  }
  return { loss: (1 - lambda) * l1 + lambda * ssLoss, l1, ssim: 1 - ssLoss };
}
function combinedLoss(img, target, W, H, lambda = 0.2) {
  const l1 = l1Loss(img, target);
  if (lambda <= 0) return { loss: l1.loss, grad: l1.grad, l1: l1.loss, ssim: 0 };
  const ss = ssimLoss(img, target, W, H);
  const grad = new Float32Array(img.length);
  const wl1 = (1 - lambda) * l1.scale;
  for (let i = 0; i < img.length; i++)
    grad[i] = wl1 * l1.grad[i] + lambda * ss.grad[i];
  return { loss: (1 - lambda) * l1.loss + lambda * ss.loss, grad, l1: l1.loss, ssim: 1 - ss.loss };
}

// src/core/trainer.js
var expLerp = (a, b, t) => Math.exp(Math.log(a) * (1 - t) + Math.log(b) * t);
var numBasis2 = (deg) => (deg + 1) * (deg + 1);
var activeShFloats = (deg) => (numBasis2(deg) - 1) * 3;
var Trainer = class {
  constructor(model2, cameras2, backend2, opts = {}) {
    this.model = model2;
    model2.fixedRadius = this.fixedRadius;
    this.cameras = cameras2;
    this.backend = backend2;
    if (backend2) backend2.densifySignal = this.densifySignal;
    this._applyOptExtras();
    /* The device's binding limit is a hard ceiling on the population, above
     * the user's budget. Clamp the budget to it up front and say so, rather
     * than discovering it as a rejected bind mid-run. Growth stops here the
     * same way it stops at maxGaussians; nothing is deleted. */
    if (backend2 && backend2.maxCapacity) {
      // leave the x1.5 growth headroom the allocator wants
      this._deviceCap = Math.floor(backend2.maxCapacity / 1.5);
      if (this.maxGaussians > this._deviceCap) {
        this._clampedBudget = { asked: this.maxGaussians, got: this._deviceCap };
        this.maxGaussians = this._deviceCap;
      }
    }
    this.iter = 0;
    this.bg = opts.bg ?? [0, 0, 0];
    this.lambdaSSIM = opts.lambdaSSIM ?? 0.2;
    this.totalIters = opts.totalIters ?? 7e3;
    /* Training recipe. One switch that sets every option this trainer has
     * grown since the version its author was happy with — because those were
     * added one at a time, each with a reason, and never once evaluated
     * together against the original. The original is the default.
     *
     *   original   the WebSplat trainer as it was before 1.1: per-pixel
     *              densify signal, camera-hull extent for every threshold,
     *              fixed 3-sigma binning, no scale floor, size control on
     *              every pass, opacity reset, classic density control.
     *   reference  the 3DGS paper's statistic and scene-extent thresholds,
     *              scale floor on, opacity reset.
     *   mcmc       Splat.js / 3DGS-MCMC: gradient-free growth, L1 opacity
     *              regulariser instead of the reset, scale floor on.
     *   custom     whatever the individual controls say.
     */
    const RECIPES = {
      original:  { densifySignal: "legacy",    extentMode: "cameras", scaleFloor: false, sizeSkipReset: false, fixedRadius: true,  densityPolicy: "classic", opacityControl: "reset" },
      reference: { densifySignal: "reference", extentMode: "scene",   scaleFloor: true,  sizeSkipReset: true,  fixedRadius: false, densityPolicy: "classic", opacityControl: "reset" },
      mcmc:      { densifySignal: "reference", extentMode: "scene",   scaleFloor: true,  sizeSkipReset: true,  fixedRadius: false, densityPolicy: "mcmc",    opacityControl: "regulariser" },
    };
    this.recipe = RECIPES[opts.recipe] ? opts.recipe : (opts.recipe === "custom" ? "custom" : "original");
    if (this.recipe !== "custom") opts = Object.assign({}, opts, RECIPES[this.recipe]);
    this.extentMode = opts.extentMode === "scene" ? "scene" : "cameras";
    this.scaleFloor = opts.scaleFloor === true;
    this.sizeSkipReset = opts.sizeSkipReset !== false;
    this.fixedRadius = opts.fixedRadius !== false;
    /* Scene extent scales the position LR, the clone/split line
     * (0.01 x extent), the size limit (0.1 x extent) and the scale floor.
     * The reference derives it from the CAMERA hull, which assumes the
     * cameras orbit around the subject so their spread is the scene's spread.
     * In an inside-out capture the cameras span a metre in a room whose walls
     * are four metres away, and every one of those parameters comes out ~5x
     * too small: a 7 mm clone/split line and a 7 cm size limit, so every wall
     * gaussian is a split candidate and a size violator, in every
     * configuration. So the extent is the LARGER of the camera hull and a
     * robust radius of the point cloud around the camera centroid. For an
     * object-centric capture the cameras sit outside the points and nothing
     * changes; for a room, the room wins. */
    this._extentFrom = "cameras";
    {
      const camExt = this._cameraExtent(cameras2);
      const ptExt = this._pointExtent(cameras2, model2);
      const wide = (opts.extentMode ?? "cameras") === "scene";
      this.extent = opts.sceneExtent ?? (wide && camExt !== null && ptExt !== null ? Math.max(camExt, ptExt) : (camExt ?? ptExt ?? model2.sceneExtent()));
      if (opts.sceneExtent === void 0 && wide && ptExt !== null && camExt !== null && ptExt > camExt * 1.5) this._extentFrom = "points";
      this._extentCam = camExt; this._extentPts = ptExt;
    }
    /* The position LR keeps the CAMERA-hull extent.
     *
     * 1.5.1 widened `extent` to the point cloud, which the clone/split line
     * and the size limit genuinely needed — they describe geometry, and on an
     * inside-out capture the camera hull is nothing like the room. But the
     * same number scales the position learning rate, so that change silently
     * multiplied it by the same factor (0.73 m -> 3.12 m = 4.3x on one
     * reported scene). The reference calls this `spatial_lr_scale` and derives
     * it from the camera extent; every published learning rate is tuned
     * against that. Widening it moves gaussians 4x further per step and the
     * run destabilises after the first few thousand iterations — which is
     * exactly what was reported.
     *
     * So the two are separate now: `extent` sizes geometry thresholds,
     * `lrExtent` sizes the learning rate, and `lrExtent` is the camera hull
     * as it always was. */
    this.lrExtent = opts.lrExtent ?? this._extentCam ?? this.extent;
    this.posLr0 = (opts.posLr0 ?? 16e-5) * this.lrExtent;
    this.posLr1 = (opts.posLr1 ?? 16e-7) * this.lrExtent;
    this.opt = new Adam({
      xyz: this.posLr0,
      logScale: opts.scaleLr ?? 5e-3,
      quat: opts.quatLr ?? 1e-3,
      colorRaw: opts.colorLr ?? 25e-4,
      shRest: opts.shLr ?? 125e-6,
      // view-dependent SH terms — low LR (3DGS: colorLr/20)
      opacityRaw: opts.opacityLr ?? 0.05
    });
    this.paramStride = { xyz: 3, logScale: 3, quat: 4, colorRaw: 3, shRest: 45, opacityRaw: 1 };
    this._pinned = /* @__PURE__ */ new Set();
    for (const k of ["posLrDecaySteps", "densifyUntil", "opacityResetInterval", "shWarmupEvery"])
      if (opts[k] !== void 0) this._pinned.add(k);
    this.densifyFrom = opts.densifyFrom ?? 500;
    this.densifyInterval = opts.densifyInterval ?? 100;
    this.gradThreshold = opts.gradThreshold ?? 2e-6;
    this.densifyFrac = opts.densifyFrac ?? 0.15;
    this.densifyFracBeyond = opts.densifyFracBeyond ?? 0.05;
    this.densifyTargetCount = opts.densifyTargetCount ?? 14e3;
    this.maxGaussians = opts.maxGaussians ?? 4e5;
    this.densityPolicy = ["bounded", "mcmc"].includes(opts.densityPolicy) ? opts.densityPolicy : "classic";
    /* Which densification statistic the rasteriser accumulates — see the note
     * at gradproj in shaders/raster.js. The reference statistic is the default
     * and its threshold is the reference's 2e-4 (NDC). The legacy statistic
     * has different units and its own threshold. */
    this.densifySignal = opts.densifySignal === "legacy" ? "legacy" : "reference";
    /* Opacity control. The reference resets every gaussian to 0.01 every
     * `opacityResetInterval` iterations so floaters can be pruned; the loss
     * spikes and the model is fragile for a few hundred iterations after each.
     * 3DGS-MCMC and Splat.js drop the reset and use an L1 regulariser on
     * opacity instead (lambda 0.01): a steady pressure toward transparency
     * that lets unneeded gaussians fade and be relocated, with no spike. */
    this.opacityControl = opts.opacityControl === "regulariser" ? "regulariser" : "reset";
    this.opacityReg = opts.opacityReg ?? 0.01;
    /* Scale floor, from Splat.js (minScale = 1e-4 x scene radius). A gaussian
     * below it is sub-pixel from everywhere and contributes nothing while
     * still costing a sort slot. Always on; it only prevents collapse. */
    this.minScale = (opts.minScale ?? 1e-4) * this.extent;
    this._applyOptExtras();
    this._deviceCap = null;   // filled in once the backend reports its limits
    this.shMaxDegree = opts.shDegree ?? 3;
    model2.shDegree = 0;
    this.posLrDecaySteps = opts.posLrDecaySteps ?? this.totalIters;
    this.densifyUntil = opts.densifyUntil ?? Math.floor(this.totalIters * 0.5);
    this.opacityResetInterval = opts.opacityResetInterval ?? 3e3;
    this.shWarmupEvery = opts.shWarmupEvery ?? this._defaultShWarmup();
    this.viewsPerStep = Math.max(1, opts.viewsPerStep ?? 1);
    this.lossOnGPU = (opts.lossOnGPU ?? false) && !!(backend2 && backend2.lossGPU);
    this.lossTelemetryEvery = Math.max(1, opts.lossTelemetryEvery ?? 50);
    this._lossChecked = !this.lossOnGPU;
    this._lastL1 = 0;
    this._lastSsim = 0;
    this.progressive = opts.progressive ?? false;
    this.resSchedule = opts.resSchedule ?? 0.3;
    this.minSide = opts.minSide ?? 48;
    this._maxLevel = this._computeMaxLevel();
    this._curLevel = 1;
    this.sparseAdam = opts.sparseAdam ?? true;
    if (backend2 && backend2.setMaxShDegree) backend2.setMaxShDegree(this.shMaxDegree);
    this.resident = (opts.residentGPU ?? false) && !!(backend2 && backend2.residentCapable);
    if (this.resident) {
      this.lossOnGPU = true;
      backend2.residentInit(model2, this.opt.lrs);
    }
    this.order = this._shuffle(cameras2.length);
    this.orderPos = 0;
    this.lastLoss = null;
    this.history = [];
  }
  _computeMaxLevel() {
    if (!this.progressive || !this.cameras.length) return 1;
    return Math.min(4, this.cameras[0].maxLevel(this.minSide));
  }
  _defaultShWarmup() {
    return Math.max(100, Math.round(this.totalIters / 10));
  }
  // Apply a live configuration patch. Changing totalIters re-derives every
  // fraction-of-run schedule the caller has not pinned. This is what makes the
  // "iterations" control work mid-run instead of leaving the optimizer — and the
  // worker's stop condition — on the original plan.
  applyConfig(patch = {}) {
    const hadIters = this.totalIters;
    /* applyConfig blindly copied every patch key onto the trainer with
     * this[k] = v. That was fine until the config grew a `backend` field
     * ("auto" | "cpu", added in 1.5.3): it overwrote this.backend — the live
     * GPU/CPU backend OBJECT — with the string "auto", and the next
     * _applyOptExtras threw trying to set a property on it. `recipe` is the
     * same hazard: it is resolved once in the constructor and expanded into
     * the individual flags, so re-copying the string does nothing useful and
     * a stale value would mislead. Both are chosen at init and cannot change
     * mid-run, so neither belongs in a live patch — skip them, and skip any
     * key that currently names a function or object on the trainer, so no
     * future field can clobber a live handle this way again. */
    const PROTECTED = new Set(["backend", "recipe"]);
    for (const [k, v] of Object.entries(patch)) {
      if (v === void 0 || v === null) continue;
      if (PROTECTED.has(k)) continue;
      if (typeof this[k] === "function" || (this[k] && typeof this[k] === "object" && typeof v !== "object")) continue;
      if (k === "shDegree") {
        if (this.resident) {
          this.shPinnedByResident = v !== this.shMaxDegree;
          continue;
        }
        this.shMaxDegree = v;
        continue;
      }
      this[k] = v;
    }
    if (this.backend && this.backend.setMaxShDegree) this.backend.setMaxShDegree(this.shMaxDegree);
    if (this._deviceCap && this.maxGaussians > this._deviceCap) this.maxGaussians = this._deviceCap;
    if (patch.opacityControl !== void 0) { this.opacityControl = patch.opacityControl === "regulariser" ? "regulariser" : "reset"; this._applyOptExtras(); }
    if (patch.densifySignal !== void 0) { this.densifySignal = patch.densifySignal === "legacy" ? "legacy" : "reference"; if (this.backend) this.backend.densifySignal = this.densifySignal; }
    this.viewsPerStep = Math.max(1, this.viewsPerStep | 0);
    this.totalIters = Math.max(1, this.totalIters | 0);
    if (patch.totalIters !== void 0 && this.totalIters !== hadIters) {
      if (patch.posLrDecaySteps === void 0) this.posLrDecaySteps = this.totalIters;
      if (patch.densifyUntil === void 0)
        this.densifyUntil = this.densifyFrom >= 1e9 ? 0 : Math.floor(this.totalIters * 0.5);
      if (patch.opacityResetInterval === void 0)
        this.opacityResetInterval = Math.max(1500, Math.floor(this.totalIters / 4));
      if (patch.shWarmupEvery === void 0) this.shWarmupEvery = this._defaultShWarmup();
    }
    if (patch.progressive !== void 0 || patch.minSide !== void 0)
      this._maxLevel = this._computeMaxLevel();
    return this.describeSchedule();
  }
  describeSchedule() {
    return {
      totalIters: this.totalIters,
      iter: this.iter,
      densifyFrom: this.densifyFrom,
      densifyUntil: this.densifyUntil,
      opacityResetInterval: this.opacityResetInterval,
      shWarmupEvery: this.shWarmupEvery,
      shMaxDegree: this.shMaxDegree,
      posLrDecaySteps: this.posLrDecaySteps,
      densifyTargetCount: this.densifyTargetCount,
      densityPolicy: this.densityPolicy,
      recipe: this.recipe, fixedRadius: this.fixedRadius, scaleFloor: this.scaleFloor, extentMode: this.extentMode,
      densifySignal: this.densifySignal,
      gradThreshold: this.gradThreshold,
      opacityControl: this.opacityControl,
      opacityReg: this.opacityReg,
      minScale: this.minScale,
      extent: this.extent, extentFrom: this._extentFrom, extentCam: this._extentCam, extentPts: this._extentPts,
      lrExtent: this.lrExtent, posLr0: this.posLr0,
      maxGaussians: this.maxGaussians,
      deviceCap: this._deviceCap,
      clampedBudget: this._clampedBudget || null,
      maxResLevel: this._maxLevel,
      shPinnedByResident: !!this.shPinnedByResident
    };
  }
  _shuffle(n) {
    const a = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) {
      const j = Math.random() * (i + 1) | 0;
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  _nextCamera() {
    if (this.orderPos >= this.order.length) {
      this.order = this._shuffle(this.cameras.length);
      this.orderPos = 0;
    }
    const cam = this.cameras[this.order[this.orderPos++]];
    return this._curLevel > 1 ? cam.atLevel(this._curLevel) : cam;
  }
  // Resolution level for the current iteration. Each halving is held for an equal
  // slice of the coarse phase, ending at full resolution well before densification
  // stops, so the final splat layout is decided at the resolution it is judged at.
  _levelFor(iter) {
    if (!this.progressive || this._maxLevel <= 1) return 1;
    const coarse = Math.floor(this.totalIters * this.resSchedule);
    if (coarse <= 0 || iter >= coarse) return 1;
    const drops = Math.round(Math.log2(this._maxLevel));
    const slice = coarse / (drops + 1);
    const k = Math.min(drops, Math.floor(iter / slice));
    return Math.max(1, this._maxLevel >> k);
  }
  /* Per-group optimiser extras, shared by the CPU Adam and the GPU one. The
   * regulariser weight is divided by N here so its total pull is independent
   * of the population size, as an L1 mean would be. */
  _applyOptExtras() {
    const N = Math.max(1, this.model ? this.model.count : 1);
    const extras = {
      logScale: this.scaleFloor ? { floor: Math.log(Math.max(1e-12, this.minScale)) } : {},
      opacityRaw: this.opacityControl === "regulariser" ? { reg: this.opacityReg / N } : {},
    };
    if (this.opt) this.opt.extras = extras;
    if (this.backend) { this.backend._optExtras = extras; if (this.backend.adam) this.backend.adam.extras = extras; }
    return extras;
  }
  _posLr() {
    const t = Math.min(1, this.iter / Math.max(1, this.posLrDecaySteps));
    return expLerp(this.posLr0, this.posLr1, t);
  }
  // one view: render → loss (+dL) → backward. Returns { grads, loss, l1, ssim }.
  // In lossOnGPU mode the image and dL stay on the device (no readback / upload);
  // otherwise the CPU loss runs on the read-back image, exactly as before.
  async _oneView(cam) {
    const T = this._tacc, now = () => typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.lossOnGPU && !this._lossChecked) return this._oneViewVerify(cam);
    if (this.lossOnGPU) {
      const telem = this.iter % this.lossTelemetryEvery === 0;
      let t2 = now();
      const { image: image2, ctx: ctx2 } = await this.backend.render(
        this.model,
        cam,
        this.bg,
        true,
        /*wantImage=*/
        telem
      );
      T.render += now() - t2;
      t2 = now();
      const r = await this.backend.lossBackward(this.model, cam, ctx2, cam.imageF(), this.lambdaSSIM, false, true);
      T.backward += now() - t2;
      let loss2 = this.lastLoss ?? 0, l12 = this._lastL1 ?? 0, ssim2 = this._lastSsim ?? 0;
      if (telem && image2) {
        t2 = now();
        const cv = combinedLossValue(image2, cam.imageF(), cam.W, cam.H, this.lambdaSSIM);
        T.loss += now() - t2;
        loss2 = cv.loss;
        l12 = cv.l1;
        ssim2 = cv.ssim;
        this._lastL1 = l12;
        this._lastSsim = ssim2;
      }
      return { grads: r.grads, loss: loss2, l1: l12, ssim: ssim2 };
    }
    let t = now();
    const { image, ctx } = await this.backend.render(this.model, cam, this.bg, true);
    T.render += now() - t;
    t = now();
    const { loss, grad, l1, ssim } = combinedLoss(image, cam.imageF(), cam.W, cam.H, this.lambdaSSIM);
    T.loss += now() - t;
    t = now();
    const grads = await this.backend.backward(this.model, cam, ctx, grad);
    T.backward += now() - t;
    return { grads, loss, l1, ssim };
  }
  // First GPU-loss view: compare the GPU dL/dimage to the trusted CPU dL PER
  // PIXEL. dL is deterministic (per-pixel, no atomics), so this is the right
  // thing to check — comparing full backward outputs would instead measure the
  // tiled backward's non-deterministic f32 atomic ordering and false-alarm. If
  // the GPU dL disagrees (a real driver/precision problem), fall back to the CPU
  // loss permanently so quality is never compromised.
  async _oneViewVerify(cam) {
    this._lossChecked = true;
    const { image, ctx } = await this.backend.render(
      this.model,
      cam,
      this.bg,
      true,
      /*wantImage=*/
      true
    );
    const cv = combinedLoss(image, cam.imageF(), cam.W, cam.H, this.lambdaSSIM);
    let gpuOk = false;
    try {
      const { dL: gdL } = await this.backend.debugLoss(image, cam.imageF(), cam.W, cam.H, this.lambdaSSIM);
      let n = 0, d = 0, nan = 0;
      for (let i = 0; i < gdL.length; i++) {
        if (!Number.isFinite(gdL[i])) nan++;
        n += Math.abs(cv.grad[i] - gdL[i]);
        d += Math.abs(cv.grad[i]);
      }
      const rel = n / (d + 1e-9);
      this._lossCheckErr = rel;
      gpuOk = !nan && Number.isFinite(rel) && rel < 0.02;
    } catch (_) {
      gpuOk = false;
    }
    this.lastLoss = cv.loss;
    this._lastL1 = cv.l1;
    this._lastSsim = cv.ssim;
    if (gpuOk) {
      const g = await this.backend.lossBackward(this.model, cam, ctx, cam.imageF(), this.lambdaSSIM, false, true);
      return { grads: g.grads, loss: cv.loss, l1: cv.l1, ssim: cv.ssim };
    }
    this.lossOnGPU = false;
    this._lossBad = true;
    const grads = await this.backend.backward(this.model, cam, ctx, cv.grad);
    return { grads, loss: cv.loss, l1: cv.l1, ssim: cv.ssim };
  }
  // one optimization step over `viewsPerStep` views; returns
  // { loss, l1, ssim, count, cameraName, iter }. async so the WebGPU backend
  // (whose render/backward await GPU readback) works; awaiting the synchronous
  // CPU backend's plain return value is a no-op.
  async step() {
    if (this.resident) return this._stepResident();
    const lvl = this._levelFor(this.iter);
    if (lvl !== this._curLevel) {
      this._curLevel = lvl;
      this.model.resetDensifyStats();
      this._levelChanged = lvl;
    }
    this.model.shDegree = Math.min(this.shMaxDegree, Math.floor(this.iter / Math.max(1, this.shWarmupEvery)));
    const shAct = activeShFloats(this.model.shDegree);
    const K = this.viewsPerStep;
    this._tacc = { render: 0, loss: 0, backward: 0, opt: 0 };
    const _now = () => typeof performance !== "undefined" ? performance.now() : Date.now();
    const GKEYS = ["xyz", "logScale", "quat", "colorRaw", "shRest", "opacityRaw"];
    let acc = null;
    let accSeen = null;
    let sumLoss = 0, sumL1 = 0, sumSsim = 0, lastName = "";
    const collectStats = this.iter >= this.densifyFrom - this.densifyInterval && this.iter < this.densifyUntil;
    for (let b = 0; b < K; b++) {
      const cam = this._nextCamera();
      const { grads, loss: loss2, l1: l12, ssim: ssim2 } = await this._oneView(cam);
      if (collectStats) this.model.addDensifyStats(grads.gradScreen, grads.radius, grads.seen);
      if (this.sparseAdam && grads.seen) {
        if (K === 1) accSeen = grads.seen;
        else if (b === 0) accSeen = Uint32Array.from(grads.seen);
        else for (let i = 0; i < accSeen.length; i++) accSeen[i] |= grads.seen[i];
      }
      if (K === 1) {
        acc = grads;
      } else if (b === 0) {
        acc = {};
        for (const k of GKEYS) acc[k] = grads[k] ? grads[k].slice() : null;
      } else {
        for (const k of GKEYS) {
          const a = acc[k], g = grads[k];
          if (!a || !g) continue;
          if (k === "shRest") {
            for (let gi = 0, n = a.length / 45 | 0; gi < n; gi++) {
              const o = gi * 45;
              for (let j = 0; j < shAct; j++) a[o + j] += g[o + j];
            }
          } else {
            for (let i = 0; i < a.length; i++) a[i] += g[i];
          }
        }
      }
      sumLoss += loss2;
      sumL1 += l12;
      sumSsim += ssim2;
      lastName = cam.name;
    }
    if (K > 1) {
      const inv = 1 / K;
      for (const k of GKEYS) {
        const a = acc[k];
        if (!a) continue;
        if (k === "shRest") {
          for (let gi = 0, n = a.length / 45 | 0; gi < n; gi++) {
            const o = gi * 45;
            for (let j = 0; j < shAct; j++) a[o + j] *= inv;
          }
        } else {
          for (let i = 0; i < a.length; i++) a[i] *= inv;
        }
      }
    }
    {
      const t = _now();
      this.opt.step(this.model.params(), acc, { xyz: this._posLr() }, {
        seen: this.sparseAdam ? accSeen : null,
        stride: this.paramStride,
        activeLen: { shRest: shAct }
      });
      this._tacc.opt += _now() - t;
    }
    if (this.iter > this.densifyFrom && this.iter < this.densifyUntil && this.iter % this.densifyInterval === 0 && this.model.count < this.maxGaussians) {
      this._densify();
      this._applyOptExtras();   // the regulariser weight is per-gaussian; N changed
    }
    if (this.opacityControl !== "regulariser" && this.opacityResetInterval > 0 && this.iter > 0 && this.iter % this.opacityResetInterval === 0 && this.iter < this.densifyUntil) {
      this.model.resetOpacity(0.01);
      this._note = `opacity reset at ${this.iter} — every gaussian capped at 0.01. The loss will JUMP for a few hundred iterations while opacities regrow; that is deliberate (it lets transparent floaters be pruned and lets the rest re-earn their opacity), not a regression.`;
      this.opt.m.opacityRaw && this.opt.m.opacityRaw.fill(0);
      this.opt.v.opacityRaw && this.opt.v.opacityRaw.fill(0);
    }
    this.iter++;
    const loss = sumLoss / K, l1 = sumL1 / K, ssim = sumSsim / K;
    this.lastLoss = loss;
    const densify = this._densifyStats;
    this._densifyStats = null;
    const note = this._note || null;
    this._note = null;
    const levelChanged = this._levelChanged;
    this._levelChanged = null;
    return {
      loss,
      l1,
      ssim,
      count: this.model.count,
      note,
      cameraName: lastName,
      iter: this.iter,
      timing: this._tacc,
      densify,
      level: this._curLevel,
      levelChanged,
      shDegree: this.model.shDegree
    };
  }
  // GPU-resident step: no per-view image/gradient readback, no param upload. Only
  // a scalar loss sync per step and a full model sync at densify / opacity-reset.
  async _stepResident() {
    const lvl = this._levelFor(this.iter);
    if (lvl !== this._curLevel) {
      this._curLevel = lvl;
      this._levelChanged = lvl;
    }
    this.model.shDegree = Math.min(this.shMaxDegree, Math.floor(this.iter / Math.max(1, this.shWarmupEvery)));
    const K = this.viewsPerStep, invK = 1 / K;
    const b = this.backend;
    const collectStats = this.iter >= this.densifyFrom - this.densifyInterval && this.iter < this.densifyUntil;
    let loss = this.lastLoss ?? 0, l1 = this._lastL1 ?? 0, ssim = this._lastSsim ?? 0, lastName = "";
    const telemStep = this.iter % this.lossTelemetryEvery === 0;
    for (let v = 0; v < K; v++) {
      const cam = this._nextCamera();
      const telem = telemStep && v === K - 1;
      const r = await b.residentView(this.model, cam, cam.imageF(), this.lambdaSSIM, v === 0, invK, collectStats, telem, this.bg);
      if (telem && r.image) {
        const cv = combinedLossValue(r.image, cam.imageF(), cam.W, cam.H, this.lambdaSSIM);
        loss = cv.loss;
        l1 = cv.l1;
        ssim = cv.ssim;
        this._lastL1 = l1;
        this._lastSsim = ssim;
      }
      lastName = cam.name;
    }
    this.lastLoss = loss;
    await b.residentAdam(this.model.count, { xyz: this._posLr() });
    if (this.iter > this.densifyFrom && this.iter < this.densifyUntil && this.iter % this.densifyInterval === 0 && this.model.count < this.maxGaussians) {
      await b.residentSyncToCPU(this.model);
      const frac = this.model.count < this.densifyTargetCount ? this.densifyFrac : this.densifyFracBeyond;
      const remap = this.model.densifyAndPrune(this.gradThreshold, this.extent, this._pruneOpts(frac));
      this._densifyStats = this.model._lastDensifyStats;
      if (remap) {
        await b.residentReindex(remap);
        b.residentReupload(this.model);
      } else {
        b.residentResetStats();
      }
      this.model.resetDensifyStats();
    }
    if (this.opacityControl !== "regulariser" && this.opacityResetInterval > 0 && this.iter > 0 && this.iter % this.opacityResetInterval === 0) {
      await b.residentSyncToCPU(this.model);
      this.model.resetOpacity(0.01);
      this._note = `opacity reset at ${this.iter} — every gaussian capped at 0.01. The loss will JUMP for a few hundred iterations while opacities regrow; that is deliberate (it lets transparent floaters be pruned and lets the rest re-earn their opacity), not a regression.`;
      b.residentReupload(this.model);
      b.residentZeroOpacityMoments();
    }
    this.iter++;
    this.lastLoss = loss;
    const densify = this._densifyStats;
    this._densifyStats = null;
    const note = this._note || null;
    this._note = null;
    const levelChanged = this._levelChanged;
    this._levelChanged = null;
    return {
      loss,
      l1,
      ssim,
      count: this.model.count,
      note,
      cameraName: lastName,
      iter: this.iter,
      densify,
      level: this._curLevel,
      levelChanged,
      shDegree: this.model.shDegree
    };
  }
  // pull GPU-resident params back to the CPU model (for snapshots / export)
  async syncModelForReadout() {
    if (this.resident) await this.backend.residentSyncToCPU(this.model);
  }
  // Pruning options, following the 3DGS reference schedule: transparent splats
  // (opacity < 0.005) are pruned throughout; the SIZE prunes — splats huge on
  // screen or in world space (> 0.1 × scene extent) — switch on once the run is
  // past its settling phase. The reference gates this on the first opacity
  // reset, but a short run (e.g. 1000 iterations) never RESETS at all (interval
  // ≥ 1500) and would keep its giant streaky background splats forever, so the
  // gate here is the earlier of the reset and 60% of the densification window —
  // for a 30k reference-style run that is still the reset, for a 1000-iteration
  // run it is iteration ~300. The reference's fixed 20 px screen prune is scaled
  // to the training resolution. (A gradient-independent force-split of merely-
  // oversized splats was measured here and REMOVED: with the >0.1·extent prune
  // in place it only ever churns the 0.08–0.1 band, where large splats are
  // often legitimate — it cost ~1 dB on the synthetic benchmark. The model
  // keeps the capability as an explicit opt, off by default.)
  // 1.1 × bounding radius of the camera centres (C = −Rᵀt), the reference's
  // getNerfppNorm. Returns null for degenerate rigs (0–1 cameras).
  /* 90th-percentile distance of the initial points from the camera centroid,
   * x1.1 to match the camera-hull convention. The percentile keeps a few
   * far-off SfM outliers (16 m, on a 6 m room) from setting the scale. */
  _pointExtent(cameras2, model2) {
    if (!cameras2 || !cameras2.length || !model2 || !model2.xyz || model2.count < 8) return null;
    const cs = cameras2.map((c) => {
      const R = c.R, t = c.t;
      return [-(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]), -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]), -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])];
    });
    const m = [0, 0, 0];
    for (const c of cs) { m[0] += c[0]; m[1] += c[1]; m[2] += c[2]; }
    m[0] /= cs.length; m[1] /= cs.length; m[2] /= cs.length;
    const n = model2.count, step = Math.max(1, Math.floor(n / 20000)), ds = [];
    for (let i = 0; i < n; i += step)
      ds.push(Math.hypot(model2.xyz[3 * i] - m[0], model2.xyz[3 * i + 1] - m[1], model2.xyz[3 * i + 2] - m[2]));
    ds.sort((a, b) => a - b);
    const r = ds[Math.floor(ds.length * 0.9)];
    return r > 1e-9 ? 1.1 * r : null;
  }
  _cameraExtent(cameras2) {
    if (!cameras2 || cameras2.length < 2) return null;
    const cs = cameras2.map((c) => {
      const R = c.R, t = c.t;
      return [
        -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
        -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
        -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])
      ];
    });
    const m = [0, 0, 0];
    for (const c of cs) {
      m[0] += c[0];
      m[1] += c[1];
      m[2] += c[2];
    }
    m[0] /= cs.length;
    m[1] /= cs.length;
    m[2] /= cs.length;
    let r = 0;
    for (const c of cs) r = Math.max(r, Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2]));
    return r > 1e-9 ? 1.1 * r : null;
  }
  _pruneOpts(frac) {
    const gate = Math.min(
      this.opacityResetInterval > 0 ? this.opacityResetInterval : Infinity,
      Math.max(300, Math.floor(this.densifyUntil * 0.6))
    );
    /* The opacity reset caps every gaussian at 0.01 — the model is at its
     * dimmest and least certain — and the size-control gate used to open on
     * the same iteration (both derive from opacityResetInterval). Restructuring
     * the population on top of a reset compounds two shocks into one; skip the
     * size pass on any densify that coincides with a reset and let opacities
     * recover first. */
    const onReset = this.opacityResetInterval > 0 && this.iter % this.opacityResetInterval === 0;
    const sizeControl = this.iter > gate && !(this.sizeSkipReset && onReset);
    const side = this.cameras.length ? Math.max(this.cameras[0].W, this.cameras[0].H) : 0;
    return {
      densityPolicy: this.densityPolicy,
      maxGaussians: this.maxGaussians,
      minOpacity: 5e-3,
      maxScreenRadius: sizeControl && side ? Math.max(16, Math.round(0.025 * side)) : Infinity,
      maxWorldSize: sizeControl ? 0.1 * this.extent : Infinity,
      percentDense: 0.01,
      minDensifyFrac: frac
    };
  }
  _densify() {
    const frac = this.model.count < this.densifyTargetCount ? this.densifyFrac : this.densifyFracBeyond;
    const remap = this.model.densifyAndPrune(this.gradThreshold, this.extent, this._pruneOpts(frac));
    if (remap) {
      this.opt.reindex(remap);
      this.backend.sync();
    }
    this._densifyStats = this.model._lastDensifyStats;
    this.model.resetDensifyStats();
  }
  // render a camera to an RGBA8 buffer for display (no gradients)
  async renderPreview(cam) {
    const { image } = await this.backend.render(this.model, cam, this.bg, false);
    const rgba = new Uint8ClampedArray(cam.W * cam.H * 4);
    for (let i = 0; i < cam.W * cam.H; i++) {
      rgba[4 * i] = image[3 * i] * 255;
      rgba[4 * i + 1] = image[3 * i + 1] * 255;
      rgba[4 * i + 2] = image[3 * i + 2] * 255;
      rgba[4 * i + 3] = 255;
    }
    return { rgba, image };
  }
};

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

// src/core/seeding.js
var CELL = 20;
var MIN_VIEWS = 3;
var COLOR_SPREAD_MAX = 0.35;
var NEAR_Z = 0.25;
function augmentSeeds(model2, points, cams, targetCount, opts = {}) {
  const P = points.length / 3 | 0;
  if (P < 8 || cams.length < 2) return { added: 0, extent: null };
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < P; i++) {
    cx += points[3 * i];
    cy += points[3 * i + 1];
    cz += points[3 * i + 2];
  }
  cx /= P;
  cy /= P;
  cz /= P;
  let R0 = 0;
  for (let i = 0; i < P; i++) {
    const d = Math.hypot(points[3 * i] - cx, points[3 * i + 1] - cy, points[3 * i + 2] - cz);
    if (d > R0) R0 = d;
  }
  R0 = R0 || 1;
  const camInfo = cams.map((c) => {
    const gw = Math.ceil(c.W / CELL), gh = Math.ceil(c.H / CELL);
    const covered = new Uint8Array(gw * gh);
    const depths = [];
    const R = c.R, t = c.t;
    for (let i = 0; i < P; i++) {
      const x = points[3 * i], y = points[3 * i + 1], z = points[3 * i + 2];
      const pz = R[6] * x + R[7] * y + R[8] * z + t[2];
      if (pz < NEAR_Z) continue;
      const u = c.f * (R[0] * x + R[1] * y + R[2] * z + t[0]) / pz + c.cx;
      const v = c.f * (R[3] * x + R[4] * y + R[5] * z + t[1]) / pz + c.cy;
      if (u < 0 || v < 0 || u >= c.W || v >= c.H) continue;
      covered[(v / CELL | 0) * gw + (u / CELL | 0)] = 1;
      depths.push(pz);
    }
    depths.sort((a, b) => a - b);
    const q = (f) => depths.length ? depths[Math.min(depths.length - 1, depths.length * f | 0)] : 0;
    const C4 = [
      -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
      -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
      -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])
    ];
    const empty = [];
    if (depths.length >= 8) {
      for (let g = 0; g < covered.length; g++) if (!covered[g]) empty.push(g);
    }
    return { c, gw, gh, empty, C: C4, zMed: q(0.5), z90: q(0.9) };
  });
  const seeing = (x, y, z) => {
    const out = [];
    for (let k = 0; k < cams.length; k++) {
      const c = cams[k], R = c.R, t = c.t;
      const pz = R[6] * x + R[7] * y + R[8] * z + t[2];
      if (pz < NEAR_Z) continue;
      const u = c.f * (R[0] * x + R[1] * y + R[2] * z + t[0]) / pz + c.cx;
      const v = c.f * (R[3] * x + R[4] * y + R[5] * z + t[1]) / pz + c.cy;
      if (u < 1 || v < 1 || u >= c.W - 1 || v >= c.H - 1) continue;
      out.push({ k, u, v, z: pz });
      if (out.length >= 8) break;
    }
    return out;
  };
  const needViews = Math.min(MIN_VIEWS, cams.length);
  const n = Math.max(150, Math.min(2e3, Math.round(0.12 * (targetCount || 14e3))));
  let s = 1592642142 >>> 0;
  const rnd = () => {
    s = s * 1664525 + 1013904223 >>> 0;
    return s / 4294967296;
  };
  const pts = new Float32Array(n * 3), cols = new Float32Array(n * 3), scl = new Float32Array(n);
  let added = 0, camIdx = 0;
  const usable = camInfo.filter((ci) => ci.empty.length && ci.zMed > 0);
  if (!usable.length) return { added: 0, extent: R0 };
  for (let tries = 0; added < n && tries < n * 20; tries++) {
    const ci = usable[camIdx++ % usable.length];
    const cell = ci.empty[rnd() * ci.empty.length | 0];
    const u = (cell % ci.gw + 0.2 + 0.6 * rnd()) * CELL;
    const v = ((cell / ci.gw | 0) + 0.2 + 0.6 * rnd()) * CELL;
    if (u >= ci.c.W - 1 || v >= ci.c.H - 1) continue;
    const d = ci.zMed * 0.7 + (ci.z90 * 1.8 - ci.zMed * 0.7) * rnd();
    const R = ci.c.R;
    const rx = (u - ci.c.cx) / ci.c.f, ry = (v - ci.c.cy) / ci.c.f;
    const wx = ci.C[0] + d * (R[0] * rx + R[3] * ry + R[6]);
    const wy = ci.C[1] + d * (R[1] * rx + R[4] * ry + R[7]);
    const wz = ci.C[2] + d * (R[2] * rx + R[5] * ry + R[8]);
    const views = seeing(wx, wy, wz);
    if (views.length < needViews) continue;
    let r = 0, g = 0, b = 0, lo = [1, 1, 1], hi = [0, 0, 0], nv = 0;
    for (const vw of views) {
      const im = cams[vw.k].image;
      if (!im) continue;
      const sc = im instanceof Float32Array ? 1 : 1 / 255;
      const p = ((vw.v | 0) * cams[vw.k].W + (vw.u | 0)) * 3;
      const cr = im[p] * sc, cg = im[p + 1] * sc, cb = im[p + 2] * sc;
      r += cr;
      g += cg;
      b += cb;
      nv++;
      lo[0] = Math.min(lo[0], cr);
      hi[0] = Math.max(hi[0], cr);
      lo[1] = Math.min(lo[1], cg);
      hi[1] = Math.max(hi[1], cg);
      lo[2] = Math.min(lo[2], cb);
      hi[2] = Math.max(hi[2], cb);
    }
    if (nv < needViews) continue;
    const spread = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    if (spread > COLOR_SPREAD_MAX) continue;
    pts[added * 3] = wx;
    pts[added * 3 + 1] = wy;
    pts[added * 3 + 2] = wz;
    cols[added * 3] = r / nv;
    cols[added * 3 + 1] = g / nv;
    cols[added * 3 + 2] = b / nv;
    scl[added] = Math.max(1e-4, d * CELL / ci.c.f * 0.6);
    added++;
  }
  if (added) {
    model2.appendPoints(
      pts.subarray(0, added * 3),
      cols.subarray(0, added * 3),
      { opacity: 0.04, scale: scl.subarray(0, added) }
    );
  }
  return { added, extent: R0 };
}

// src/js/worker.js
var trainer = null;
var model = null;
var backend = null;
var cameras = null;
var running = false;
var cfg = null;
var yieldChannel = typeof MessageChannel !== "undefined" ? new MessageChannel() : null;
var yieldResolve = null;
if (yieldChannel) yieldChannel.port1.onmessage = () => {
  const r = yieldResolve;
  yieldResolve = null;
  r && r();
};
function yieldToEventLoop() {
  if (!yieldChannel) return new Promise((r) => setTimeout(r, 0));
  return new Promise((r) => {
    yieldResolve = r;
    yieldChannel.port2.postMessage(0);
  });
}
async function chooseBackend(cfg2) {
  if (cfg2.backend !== "cpu" && typeof navigator !== "undefined" && navigator.gpu) {
    try {
      const gpu = new GPUBackend();
      gpu.onDiagnostic((level, msg) => self.postMessage({ type: "diag", level, msg }));
      if (await gpu.init()) return gpu;
      self.postMessage({ type: "diag", level: "warn", msg: "WebGPU initialised but could not build its shaders \u2014 training on the CPU" });
    } catch (e) {
      self.postMessage({ type: "diag", level: "warn", msg: `WebGPU unavailable (${e.message}) \u2014 training on the CPU` });
    }
  }
  const cpu = new CPUBackend();
  await cpu.init();
  return cpu;
}
function buildCameras(camData) {
  return camData.map((c) => new Camera({
    R: c.R,
    t: c.t,
    f: c.f,
    cx: c.cx,
    cy: c.cy,
    W: c.W,
    H: c.H,
    image: c.image,
    name: c.name
  }));
}
self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === "init") {
    cfg = msg.cfg;
    cameras = buildCameras(msg.cameras);
    const flatPts = ArrayBuffer.isView(msg.points) ? msg.points : Float32Array.from(msg.points.flat());
    const flatCols = msg.colors && !ArrayBuffer.isView(msg.colors) ? Float32Array.from(msg.colors.flat()) : msg.colors;
    model = new GaussianModel().initFromPoints(flatPts, flatCols, { opacity: cfg.initOpacity ?? 0.1 });
    let augmented = 0;
    if (cfg.augmentSeeds !== false) {
      augmented = augmentSeeds(model, flatPts, cameras, cfg.densifyTargetCount ?? 14e3).added;
    }
    backend = await chooseBackend(cfg);
    if (backend.sorter && cfg.fastSort !== void 0) backend.sorter.fastDepth = !!cfg.fastSort;
    trainer = new Trainer(model, cameras, backend, cfg);
    self.postMessage({
      type: "ready",
      count: model.count,
      augmented,
      extent: trainer.extent,
      backend: backend.name,
      schedule: trainer.describeSchedule(),
      flags: {
        gpuSort: !!backend.useGpuSort,
        sharedTile: !!backend.useSharedTile,
        tiledGrad: !!backend.useTiledGrad,
        tiledFP: !!backend.useTiledFP,
        lossGPU: !!backend.lossGPU,
        resident: !!trainer.resident,
        sparseAdam: !!trainer.sparseAdam,
        progressive: !!trainer.progressive
      }
    });
  } else if (msg.type === "start") {
    if (!trainer) return;
    if (msg.patch) applyPatch(msg.patch);
    if (trainer.iter >= trainer.totalIters) {
      self.postMessage({ type: "atLimit", iter: trainer.iter, totalIters: trainer.totalIters });
      return;
    }
    running = true;
    loop();
  } else if (msg.type === "pause") {
    running = false;
  } else if (msg.type === "setConfig") {
    applyPatch(msg.patch);
  } else if (msg.type === "renderPose") {
    const cam = new Camera(msg.cam);
    const { image } = await backend.render(model, cam, trainer ? trainer.bg : [0, 0, 0], false);
    self.postMessage({ type: "previewPose", image, W: cam.W, H: cam.H, reqId: msg.reqId }, [image.buffer]);
  } else if (msg.type === "exportModel") {
    if (trainer && trainer.resident) await trainer.syncModelForReadout();
    self.postMessage({
      type: "model",
      count: model.count,
      xyz: model.xyz.slice(),
      logScale: model.logScale.slice(),
      quat: model.quat.slice(),
      colorRaw: model.colorRaw.slice(),
      shRest: model.shRest.slice(),
      shDegree: model.shDegree ?? 0,
      opacityRaw: model.opacityRaw.slice()
    });
  }
};
function applyPatch(patch) {
  if (!trainer || !patch) return;
  if (backend && backend.sorter && patch.fastSort !== void 0) backend.sorter.fastDepth = !!patch.fastSort;
  const schedule = trainer.applyConfig(patch);
  Object.assign(cfg, patch);
  cfg.totalIters = trainer.totalIters;
  self.postMessage({ type: "schedule", schedule });
}
var batchSize = 4;
var TARGET_BATCH_MS = 80;
async function loop() {
  try {
    await loopInner();
  } catch (e) {
    running = false;
    const lost = backend && backend.deviceLost;
    self.postMessage({
      type: "trainError",
      msg: lost ? "the GPU device was lost during training (most often out of memory)" : e && e.message ? e.message : String(e),
      iter: trainer ? trainer.iter : 0,
      deviceLost: !!lost
    });
  }
}
async function loopInner() {
  while (running) {
    if (backend && backend.deviceLost) throw new Error("WebGPU device lost");
    if (backend && backend.gpuFaulted)
      throw new Error(`the GPU rejected a command and the step was dropped (${backend.gpuFaulted}). ` +
        `Training stopped rather than continue applying stale gradients.`);
    if (trainer.iter >= trainer.totalIters) {
      running = false;
      self.postMessage({ type: "done", iter: trainer.iter, totalIters: trainer.totalIters });
      return;
    }
    const budget = Math.min(batchSize, trainer.totalIters - trainer.iter);
    let last = null;
    const t0 = performance.now();
    for (let i = 0; i < budget; i++) last = await trainer.step();
    const dt = performance.now() - t0;
    if (dt > 0) {
      const want = budget * (TARGET_BATCH_MS / dt);
      batchSize = Math.max(1, Math.min(64, Math.round(0.7 * batchSize + 0.3 * want)));
    }
    let preview = null;
    if (trainer.iter % (cfg.previewEvery ?? 20) < budget) {
      const cam = cameras[trainer.iter % cameras.length];
      const { image } = await backend.render(model, cam, trainer.bg, false);
      preview = { image, W: cam.W, H: cam.H, gtName: cam.name };
    }
    const transfer = [];
    if (preview) transfer.push(preview.image.buffer);
    self.postMessage({
      type: "progress",
      iter: last.iter,
      loss: last.loss,
      l1: last.l1,
      ssim: last.ssim,
      count: last.count,
      itPerSec: budget / (dt / 1e3),
      preview,
      timing: last.timing,
      lossBad: !!(trainer && trainer._lossBad),
      densify: last.densify,
      totalIters: trainer.totalIters,
      level: last.level,
      levelChanged: last.levelChanged,
      shDegree: last.shDegree,
      batch: budget
    }, transfer);
    await yieldToEventLoop();
  }
}

