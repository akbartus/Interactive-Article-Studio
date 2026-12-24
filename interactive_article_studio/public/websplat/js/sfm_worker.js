var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// src/core/sfm/features.js
var CIRCLE = [
  // 16-pixel Bresenham circle (radius 3), (dx,dy)
  [0, -3],
  [1, -3],
  [2, -2],
  [3, -1],
  [3, 0],
  [3, 1],
  [2, 2],
  [1, 3],
  [0, 3],
  [-1, 3],
  [-2, 2],
  [-3, 1],
  [-3, 0],
  [-3, -1],
  [-2, -2],
  [-1, -3]
];
var SCALE_FACTOR = 1.2;
function makePattern() {
  let s = 2654435769 >>> 0;
  const rnd = () => {
    s = s * 1664525 + 1013904223 >>> 0;
    return s / 4294967296;
  };
  const gauss = () => {
    let u = rnd() || 1e-9, v = rnd();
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
var BORDER = 20;
function toGray(rgba, W, H) {
  const g = new Float32Array(W * H);
  const ch = Math.round(rgba.length / (W * H));
  const f = rgba instanceof Float32Array ? 255 : 1;
  for (let i = 0; i < W * H; i++)
    g[i] = f * (0.299 * rgba[ch * i] + 0.587 * rgba[ch * i + 1] + 0.114 * rgba[ch * i + 2]);
  return g;
}
function gaussianBlur(src, W, H, sigma = 2) {
  const rad = Math.max(1, Math.round(2.5 * sigma) > 3 ? 3 : Math.round(2.5 * sigma));
  const k = new Float32Array(2 * rad + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + rad] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const xx = x + i < 0 ? 0 : x + i >= W ? W - 1 : x + i;
        s += k[i + rad] * src[row + xx];
      }
      tmp[row + x] = s;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const yy = y + i < 0 ? 0 : y + i >= H ? H - 1 : y + i;
        s += k[i + rad] * tmp[yy * W + x];
      }
      out[y * W + x] = s;
    }
  }
  return out;
}
function resample(src, W, H, w, h) {
  const out = new Float32Array(w * h);
  const sx = W / w, sy = H / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1.001, (y + 0.5) * sy - 0.5);
    const y0 = Math.max(0, Math.floor(fy)), ty = fy - y0, y1 = Math.min(H - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const fx = Math.min(W - 1.001, (x + 0.5) * sx - 0.5);
      const x0 = Math.max(0, Math.floor(fx)), tx = fx - x0, x1 = Math.min(W - 1, x0 + 1);
      const a = src[y0 * W + x0], b = src[y0 * W + x1], c = src[y1 * W + x0], d = src[y1 * W + x1];
      out[y * w + x] = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
    }
  }
  return out;
}
function fastScore(g, W, H, x, y, thr) {
  const c = g[y * W + x];
  const hi = c + thr, lo = c - thr;
  const n = g[(y - 3) * W + x], e = g[y * W + x + 3], s = g[(y + 3) * W + x], w = g[y * W + x - 3];
  let bright = 0, dark = 0;
  if (n > hi) bright++;
  else if (n < lo) dark++;
  if (e > hi) bright++;
  else if (e < lo) dark++;
  if (s > hi) bright++;
  else if (s < lo) dark++;
  if (w > hi) bright++;
  else if (w < lo) dark++;
  if (bright < 3 && dark < 3) return 0;
  const vals = new Float32Array(16);
  for (let k = 0; k < 16; k++) vals[k] = g[(y + CIRCLE[k][1]) * W + x + CIRCLE[k][0]];
  const runOK = (cmpBright) => {
    let run = 0, best = 0;
    for (let k = 0; k < 24; k++) {
      const v = vals[k % 16];
      const ok = cmpBright ? v > hi : v < lo;
      if (ok) {
        run++;
        if (run > best) best = run;
      } else run = 0;
    }
    return best >= 9;
  };
  if (!runOK(true) && !runOK(false)) return 0;
  let sc = 0;
  for (let k = 0; k < 16; k++) sc += Math.abs(vals[k] - c);
  return sc;
}
function orientation(g, W, H, x, y) {
  let m01 = 0, m10 = 0;
  for (let v = -ORI_R; v <= ORI_R; v++) {
    const yy = y + v;
    if (yy < 0 || yy >= H) continue;
    const umax = ORI_UMAX[Math.abs(v)], row = yy * W;
    for (let u = -umax; u <= umax; u++) {
      const xx = x + u;
      if (xx < 0 || xx >= W) continue;
      const val = g[row + xx];
      m10 += u * val;
      m01 += v * val;
    }
  }
  return Math.atan2(m01, m10);
}
function describe(g, W, H, x, y, a, out, off) {
  const ca = Math.cos(a), sa = Math.sin(a);
  const at = (px, py) => g[Math.min(H - 1, Math.max(0, py)) * W + Math.min(W - 1, Math.max(0, px))];
  for (let b = 0; b < 32; b++) {
    let bits = 0;
    for (let k = 0; k < 8; k++) {
      const i = b * 8 + k;
      const ax = PATTERN[4 * i], ay = PATTERN[4 * i + 1], bx = PATTERN[4 * i + 2], by = PATTERN[4 * i + 3];
      const rax = Math.round(ca * ax - sa * ay), ray = Math.round(sa * ax + ca * ay);
      const rbx = Math.round(ca * bx - sa * by), rby = Math.round(sa * bx + ca * by);
      if (at(x + rax, y + ray) < at(x + rbx, y + rby)) bits |= 1 << k;
    }
    out[off + b] = bits;
  }
}
function pyramidLevelsFor(opts, W, H) {
  let n = opts.pyramidLevels ?? 1 + Math.ceil(Math.max(0, (opts.levels ?? 3) - 1) * Math.log(2) / Math.log(SCALE_FACTOR));
  const minSide = 2 * BORDER + 8;
  while (n > 1 && Math.min(W, H) / Math.pow(SCALE_FACTOR, n - 1) < minSide) n--;
  return Math.max(1, n);
}
function anms(cands, W, H, target) {
  if (cands.length <= target) return cands;
  cands.sort((a, b) => b.score - a.score);
  const r = Math.max(3, 0.9 * Math.sqrt(W * H / (Math.PI * target)));
  const cell = r, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
  const grid = new Array(cols * rows);
  const kept = [], rejected = [];
  const r2 = r * r;
  for (const c of cands) {
    const gx = Math.min(cols - 1, c.x / cell | 0), gy = Math.min(rows - 1, c.y / cell | 0);
    let clear = true;
    for (let yy = Math.max(0, gy - 1); clear && yy <= Math.min(rows - 1, gy + 1); yy++)
      for (let xx = Math.max(0, gx - 1); clear && xx <= Math.min(cols - 1, gx + 1); xx++) {
        const bucket = grid[yy * cols + xx];
        if (!bucket) continue;
        for (const k of bucket) {
          const dx = k.x - c.x, dy = k.y - c.y;
          if (dx * dx + dy * dy < r2) {
            clear = false;
            break;
          }
        }
      }
    if (clear) {
      kept.push(c);
      (grid[gy * cols + gx] || (grid[gy * cols + gx] = [])).push(c);
      if (kept.length >= target) break;
    } else rejected.push(c);
  }
  for (let i = 0; kept.length < target && i < rejected.length; i++) kept.push(rejected[i]);
  return kept;
}
function detectAndDescribe(rgba, W, H, opts = {}) {
  const thr = opts.threshold ?? 18;
  const maxFeat = opts.maxFeatures ?? 4e3;
  const steer = opts.steer !== false;
  const nLevels = pyramidLevelsFor(opts, W, H);
  const gray0 = toGray(rgba, W, H);
  const inv2 = 1 / (SCALE_FACTOR * SCALE_FACTOR);
  let norm = 0;
  for (let l = 0; l < nLevels; l++) norm += Math.pow(inv2, l);
  const budget = (l) => Math.max(24, Math.ceil(2 * maxFeat * Math.pow(inv2, l) / norm));
  const all = [];
  for (let lvl = 0; lvl < nLevels; lvl++) {
    const scale = Math.pow(SCALE_FACTOR, lvl);
    const gw = Math.round(W / scale), gh = Math.round(H / scale);
    const sx = W / gw, sy = H / gh;
    const toX0 = (x) => (x + 0.5) * sx - 0.5;
    const toY0 = (y) => (y + 0.5) * sy - 0.5;
    const raw = lvl === 0 ? gray0 : resample(gray0, W, H, gw, gh);
    const g = gaussianBlur(raw, gw, gh, 1);
    const score = new Float32Array(gw * gh);
    for (let y = BORDER; y < gh - BORDER; y++)
      for (let x = BORDER; x < gw - BORDER; x++)
        score[y * gw + x] = fastScore(g, gw, gh, x, y, thr);
    const cand = [];
    for (let y = BORDER; y < gh - BORDER; y++) {
      for (let x = BORDER; x < gw - BORDER; x++) {
        const sc = score[y * gw + x];
        if (sc <= 0) continue;
        if (sc < score[(y - 1) * gw + x - 1] || sc < score[(y - 1) * gw + x] || sc < score[(y - 1) * gw + x + 1] || sc < score[y * gw + x - 1] || sc < score[y * gw + x + 1] || sc < score[(y + 1) * gw + x - 1] || sc < score[(y + 1) * gw + x] || sc < score[(y + 1) * gw + x + 1]) continue;
        cand.push({ x, y, score: sc });
      }
    }
    cand.sort((a, b) => b.score - a.score);
    const kept = cand.slice(0, budget(lvl));
    if (!kept.length) continue;
    const blur = gaussianBlur(raw, gw, gh, 2);
    for (const c of kept) {
      const sxm = score[c.y * gw + c.x - 1], sxp = score[c.y * gw + c.x + 1];
      const sym = score[(c.y - 1) * gw + c.x], syp = score[(c.y + 1) * gw + c.x];
      let ox = 0, oy = 0;
      const dxx = sxm - 2 * c.score + sxp;
      if (Math.abs(dxx) > 1e-6) ox = Math.max(-0.5, Math.min(0.5, 0.5 * (sxm - sxp) / dxx));
      const dyy = sym - 2 * c.score + syp;
      if (Math.abs(dyy) > 1e-6) oy = Math.max(-0.5, Math.min(0.5, 0.5 * (sym - syp) / dyy));
      const a = steer ? orientation(blur, gw, gh, c.x, c.y) : 0;
      all.push({
        x: toX0(c.x + ox),
        y: toY0(c.y + oy),
        angle: a,
        score: c.score,
        _bx: c.x,
        _by: c.y,
        _g: blur,
        _gw: gw,
        _gh: gh
      });
    }
  }
  const finalKp = anms(all, W, H, maxFeat);
  const desc = new Uint8Array(finalKp.length * 32);
  const kp = [];
  for (let i = 0; i < finalKp.length; i++) {
    const k = finalKp[i];
    describe(k._g, k._gw, k._gh, k._bx, k._by, k.angle, desc, i * 32);
    kp.push({ x: k.x, y: k.y, angle: k.angle });
  }
  return { kp, desc, n: kp.length };
}
function hamming32(A, ao, B, bo) {
  let d = 0;
  for (let k = 0; k < 8; k++) {
    let v = (A[ao + k] ^ B[bo + k]) >>> 0;
    v = v - (v >>> 1 & 1431655765);
    v = (v & 858993459) + (v >>> 2 & 858993459);
    d += (v + (v >>> 4) & 252645135) * 16843009 >>> 24;
  }
  return d;
}
function matchPair(featA, featB, ratio = 0.8) {
  const nA = featA.n, nB = featB.n;
  if (nA < 8 || nB < 8) return [];
  const u32 = (d, n) => d.byteOffset & 3 ? new Uint32Array(new Uint8Array(d).buffer, 0, n * 8) : new Uint32Array(d.buffer, d.byteOffset, n * 8);
  const dA = u32(featA.desc, nA);
  const dB = u32(featB.desc, nB);
  const bestBforA = new Int32Array(nA).fill(-1);
  const bestAforB = new Int32Array(nB).fill(-1);
  const bestDforB = new Float64Array(nB).fill(1e9);
  for (let i = 0; i < nA; i++) {
    const ao = i * 8;
    let b1 = 1e9, b2 = 1e9, bj = -1;
    for (let j = 0; j < nB; j++) {
      const d = hamming32(dA, ao, dB, j * 8);
      if (d < b1) {
        b2 = b1;
        b1 = d;
        bj = j;
      } else if (d < b2) b2 = d;
      if (d < bestDforB[j]) {
        bestDforB[j] = d;
        bestAforB[j] = i;
      }
    }
    if (bj >= 0 && b1 < ratio * b2) bestBforA[i] = bj;
  }
  const out = [];
  for (let i = 0; i < nA; i++) {
    const j = bestBforA[i];
    if (j >= 0 && bestAforB[j] === i) out.push([i, j]);
  }
  return out;
}

// src/core/sfm/mathutil.js
var _rngState = 0;
function setSeed(s) {
  _rngState = s >>> 0;
}
function rng() {
  if (_rngState === 0) return Math.random();
  _rngState = _rngState * 1664525 + 1013904223 >>> 0;
  return _rngState / 4294967296;
}
function solveLinear(A, b, n) {
  for (let col = 0; col < n; col++) {
    let piv = col, mx = Math.abs(A[col * n + col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(A[r * n + col]);
      if (v > mx) {
        mx = v;
        piv = r;
      }
    }
    if (mx < 1e-12) return null;
    if (piv !== col) {
      for (let c = col; c < n; c++) {
        const t2 = A[col * n + c];
        A[col * n + c] = A[piv * n + c];
        A[piv * n + c] = t2;
      }
      const t = b[col];
      b[col] = b[piv];
      b[piv] = t;
    }
    const d = A[col * n + col];
    for (let r = col + 1; r < n; r++) {
      const f = A[r * n + col] / d;
      if (f === 0) continue;
      for (let c = col; c < n; c++) A[r * n + c] -= f * A[col * n + c];
      b[r] -= f * b[col];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= A[r * n + c] * x[c];
    x[r] = s / A[r * n + r];
  }
  return x;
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
function closestRotation(M) {
  const { U, V } = svd3(M);
  let R = mat3Mul(U, mat3T(V));
  if (mat3Det(R) < 0) {
    const U2 = Float64Array.from(U);
    U2[2] = -U2[2];
    U2[5] = -U2[5];
    U2[8] = -U2[8];
    R = mat3Mul(U2, mat3T(V));
  }
  return R;
}
function rodriguesToR(w) {
  const th = Math.hypot(w[0], w[1], w[2]);
  if (th < 1e-12) return new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const k = [w[0] / th, w[1] / th, w[2] / th];
  const c = Math.cos(th), s = Math.sin(th), v = 1 - c;
  return new Float64Array([
    c + k[0] * k[0] * v,
    k[0] * k[1] * v - k[2] * s,
    k[0] * k[2] * v + k[1] * s,
    k[1] * k[0] * v + k[2] * s,
    c + k[1] * k[1] * v,
    k[1] * k[2] * v - k[0] * s,
    k[2] * k[0] * v - k[1] * s,
    k[2] * k[1] * v + k[0] * s,
    c + k[2] * k[2] * v
  ]);
}

// src/core/sfm/geometry.js
function project(cam, K, X) {
  const { R, t } = cam;
  const Xc = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0];
  const Yc = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1];
  const Zc = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2];
  if (Zc <= 1e-6) return null;
  return { u: K.f * Xc / Zc + K.cx, v: K.f * Yc / Zc + K.cy, z: Zc };
}
function camCenter(cam) {
  const { R, t } = cam;
  return [
    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])
  ];
}
function normPt(K, u, v) {
  return [(u - K.cx) / K.f, (v - K.cy) / K.f];
}
function triangulate(views, K) {
  const AtA = new Float64Array(9), Atb = new Float64Array(3);
  for (const w of views) {
    const { R, t } = w.cam;
    const [xn, yn] = normPt(K, w.u, w.v);
    const rows = [
      [xn * R[6] - R[0], xn * R[7] - R[1], xn * R[8] - R[2], t[0] - xn * t[2]],
      [yn * R[6] - R[3], yn * R[7] - R[4], yn * R[8] - R[5], t[1] - yn * t[2]]
    ];
    for (const r of rows) {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) AtA[i * 3 + j] += r[i] * r[j];
        Atb[i] += r[i] * r[3];
      }
    }
  }
  const X = solveLinear(Float64Array.from(AtA), Float64Array.from(Atb), 3);
  return X ? [X[0], X[1], X[2]] : null;
}
function reprojError(cam, K, X, u, v) {
  const p = project(cam, K, X);
  if (!p) return Infinity;
  return Math.hypot(p.u - u, p.v - v);
}
function parallaxDeg(views, X) {
  let best = 0;
  for (let i = 0; i < views.length; i++) for (let j = i + 1; j < views.length; j++) {
    const Ci = camCenter(views[i].cam), Cj = camCenter(views[j].cam);
    const a = [Ci[0] - X[0], Ci[1] - X[1], Ci[2] - X[2]];
    const b = [Cj[0] - X[0], Cj[1] - X[1], Cj[2] - X[2]];
    const na = Math.hypot(...a), nb = Math.hypot(...b);
    if (na < 1e-9 || nb < 1e-9) continue;
    const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb);
    const ang = Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI;
    if (ang > best) best = ang;
  }
  return best;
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
function pnpDLT(corr, K) {
  const n = corr.length;
  if (n < 6) return null;
  const AtA = new Float64Array(144);
  for (const c of corr) {
    const [xn, yn] = normPt(K, c.u, c.v);
    const X = c.X;
    const r1 = [X[0], X[1], X[2], 1, 0, 0, 0, 0, -xn * X[0], -xn * X[1], -xn * X[2], -xn];
    const r2 = [0, 0, 0, 0, X[0], X[1], X[2], 1, -yn * X[0], -yn * X[1], -yn * X[2], -yn];
    for (const r of [r1, r2]) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) AtA[i * 12 + j] += r[i] * r[j];
  }
  const p = smallestEigenvector(AtA, 12);
  let M = new Float64Array([p[0], p[1], p[2], p[4], p[5], p[6], p[8], p[9], p[10]]);
  let t = [p[3], p[7], p[11]];
  const c0 = corr[0];
  const z0 = M[6] * c0.X[0] + M[7] * c0.X[1] + M[8] * c0.X[2] + t[2];
  if (z0 < 0) {
    M = M.map((v) => -v);
    t = t.map((v) => -v);
  }
  const { s } = svd3(M);
  const sc = (s[0] + s[1] + s[2]) / 3;
  if (sc < 1e-12) return null;
  const R = closestRotation(M);
  return { R, t: [t[0] / sc, t[1] / sc, t[2] / sc] };
}
function pnpRefine(cam0, corr, K, iters) {
  let R = Float64Array.from(cam0.R), t = cam0.t.slice();
  const HUB = 2;
  for (let it = 0; it < (iters || 8); it++) {
    const H = new Float64Array(36), g = new Float64Array(6);
    let count = 0;
    for (const c of corr) {
      const X = c.X;
      const Xc = [
        R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + t[0],
        R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + t[1],
        R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + t[2]
      ];
      if (Xc[2] <= 1e-6) continue;
      const iz = 1 / Xc[2];
      const ru = K.f * Xc[0] * iz + K.cx - c.u;
      const rv = K.f * Xc[1] * iz + K.cy - c.v;
      const err = Math.hypot(ru, rv);
      const w = err <= HUB ? 1 : HUB / err;
      const Ju = [K.f * iz, 0, -K.f * Xc[0] * iz * iz];
      const Jv = [0, K.f * iz, -K.f * Xc[1] * iz * iz];
      const Jrow = (Jp) => [
        Jp[1] * Xc[2] - Jp[2] * Xc[1],
        // wrong sign handled below
        Jp[2] * Xc[0] - Jp[0] * Xc[2],
        Jp[0] * Xc[1] - Jp[1] * Xc[0],
        Jp[0],
        Jp[1],
        Jp[2]
      ];
      const JuO = [Ju[1] * Xc[2] - Ju[2] * Xc[1], Ju[2] * Xc[0] - Ju[0] * Xc[2], Ju[0] * Xc[1] - Ju[1] * Xc[0]];
      const JvO = [Jv[1] * Xc[2] - Jv[2] * Xc[1], Jv[2] * Xc[0] - Jv[0] * Xc[2], Jv[0] * Xc[1] - Jv[1] * Xc[0]];
      const rows = [
        [-JuO[0], -JuO[1], -JuO[2], Ju[0], Ju[1], Ju[2], ru],
        [-JvO[0], -JvO[1], -JvO[2], Jv[0], Jv[1], Jv[2], rv]
      ];
      for (const r of rows) {
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 6; j++) H[i * 6 + j] += w * r[i] * r[j];
          g[i] += w * r[i] * r[6];
        }
      }
      count++;
    }
    if (count < 6) break;
    for (let i = 0; i < 6; i++) H[i * 6 + i] += 1e-6;
    const d = solveLinear(H, Float64Array.from(g).map((v) => -v), 6);
    if (!d) break;
    const dR = rodriguesToR([d[0], d[1], d[2]]);
    R = mat3Mul(dR, R);
    const tn = mat3Vec(dR, t);
    t = [tn[0] + d[3], tn[1] + d[4], tn[2] + d[5]];
    const step = Math.hypot(d[0], d[1], d[2], d[3], d[4], d[5]);
    if (step < 1e-8) break;
  }
  return { R, t };
}
function pnpRANSAC(corr, K, thPx, iters) {
  const n = corr.length;
  if (n < 6) return null;
  let best = null, bestInl = [];
  for (let it = 0; it < iters; it++) {
    const idx = /* @__PURE__ */ new Set();
    while (idx.size < 6) idx.add(rng() * n | 0);
    const cam2 = pnpDLT([...idx].map((i) => corr[i]), K);
    if (!cam2) continue;
    const inl2 = [];
    for (let i = 0; i < n; i++) if (reprojError(cam2, K, corr[i].X, corr[i].u, corr[i].v) < thPx) inl2.push(i);
    if (inl2.length > bestInl.length) {
      bestInl = inl2;
      best = cam2;
    }
  }
  if (!best || bestInl.length < 6) return null;
  let cam = pnpRefine(best, bestInl.map((i) => corr[i]), K, 10);
  cam = pnpRefine(cam, corr, K, 6);
  let inl = [];
  for (let i = 0; i < n; i++) if (reprojError(cam, K, corr[i].X, corr[i].u, corr[i].v) < thPx) inl.push(i);
  if (inl.length < bestInl.length) {
    cam = pnpRefine(best, bestInl.map((i) => corr[i]), K, 10);
    inl = bestInl;
  }
  if (inl.length >= 6) {
    cam = pnpRefine(cam, inl.map((i) => corr[i]), K, 8);
    const inl2 = [];
    for (let i = 0; i < n; i++) if (reprojError(cam, K, corr[i].X, corr[i].u, corr[i].v) < thPx) inl2.push(i);
    if (inl2.length >= inl.length) inl = inl2;
  }
  return { cam, inliers: inl.length >= 6 ? inl : bestInl };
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
function decomposeHomography(Hin) {
  const { U, s, V } = svd3(Hin);
  const d1 = s[0], d2 = s[1], d3 = s[2];
  if (d1 / d3 < 1.0001) return [];
  const detU = mat3Det(U), detV = mat3Det(V);
  const sgn = detU * detV;
  const out = [];
  const aux1 = Math.sqrt(Math.max(0, (d1 * d1 - d2 * d2) / (d1 * d1 - d3 * d3)));
  const aux3 = Math.sqrt(Math.max(0, (d2 * d2 - d3 * d3) / (d1 * d1 - d3 * d3)));
  const x1s = [aux1, aux1, -aux1, -aux1], x3s = [aux3, -aux3, aux3, -aux3];
  const sinT = Math.sqrt(Math.max(0, (d1 * d1 - d2 * d2) * (d2 * d2 - d3 * d3))) / ((d1 + d3) * d2);
  const cosT = (d2 * d2 + d1 * d3) / ((d1 + d3) * d2);
  const sinTs = [sinT, -sinT, -sinT, sinT];
  for (let i = 0; i < 4; i++) {
    const Rp = new Float64Array([cosT, 0, -sinTs[i], 0, 1, 0, sinTs[i], 0, cosT]);
    const tp = [(d1 - d3) * x1s[i], 0, -(d1 - d3) * x3s[i]];
    let R = mat3Mul(mat3Mul(U, Rp), mat3T(V));
    if (sgn < 0) R = R.map((v) => -v);
    const t = [
      U[0] * tp[0] + U[1] * tp[1] + U[2] * tp[2],
      U[3] * tp[0] + U[4] * tp[1] + U[5] * tp[2],
      U[6] * tp[0] + U[7] * tp[1] + U[8] * tp[2]
    ];
    const nt = Math.hypot(...t) || 1;
    out.push({ R, t: t.map((v) => v / nt) });
  }
  const sinP = Math.sqrt(Math.max(0, (d1 * d1 - d2 * d2) * (d2 * d2 - d3 * d3))) / ((d1 - d3) * d2);
  const cosP = (d1 * d3 - d2 * d2) / ((d1 - d3) * d2);
  const sinPs = [sinP, -sinP, -sinP, sinP];
  for (let i = 0; i < 4; i++) {
    const Rp = new Float64Array([cosP, 0, sinPs[i], 0, -1, 0, sinPs[i], 0, -cosP]);
    const tp = [(d1 + d3) * x1s[i], 0, (d1 + d3) * x3s[i]];
    let R = mat3Mul(mat3Mul(U, Rp), mat3T(V));
    if (mat3Det(R) < 0) R = R.map((v) => -v);
    const t = [
      U[0] * tp[0] + U[1] * tp[1] + U[2] * tp[2],
      U[3] * tp[0] + U[4] * tp[1] + U[5] * tp[2],
      U[6] * tp[0] + U[7] * tp[1] + U[8] * tp[2]
    ];
    const nt = Math.hypot(...t) || 1;
    out.push({ R, t: t.map((v) => v / nt) });
  }
  return out;
}
function essentialCandidates(E) {
  const { U, V } = svd3(E);
  const W = new Float64Array([0, -1, 0, 1, 0, 0, 0, 0, 1]);
  let R1 = mat3Mul(mat3Mul(U, W), mat3T(V));
  let R2 = mat3Mul(mat3Mul(U, mat3T(W)), mat3T(V));
  if (mat3Det(R1) < 0) R1 = R1.map((v) => -v);
  if (mat3Det(R2) < 0) R2 = R2.map((v) => -v);
  const t = [U[2], U[5], U[8]];
  return [{ R: R1, t }, { R: R1, t: t.map((v) => -v) }, { R: R2, t }, { R: R2, t: t.map((v) => -v) }];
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

// src/core/sfm/tracks.js
function buildTracks(nImages, feats, pairMatches, opts = {}) {
  const minLen = opts.minLen ?? 2;
  const maxLen = opts.maxLen ?? 0;
  const offsets = new Int32Array(nImages + 1);
  for (let i = 0; i < nImages; i++) offsets[i + 1] = offsets[i] + feats[i].n;
  const total = offsets[nImages];
  const parent = new Int32Array(total);
  for (let i = 0; i < total; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const imgsOf = /* @__PURE__ */ new Map();
  const imagesFor = (root, ownImg) => {
    let s = imgsOf.get(root);
    if (!s) {
      s = /* @__PURE__ */ new Set([ownImg]);
      imgsOf.set(root, s);
    }
    return s;
  };
  const imgOfFeature = new Int32Array(total);
  for (let img = 0; img < nImages; img++)
    imgOfFeature.fill(img, offsets[img], offsets[img + 1]);
  const ordered = pairMatches.slice().sort(
    (p, q) => (q.inliers ?? q.matches.length) - (p.inliers ?? p.matches.length)
  );
  let merged = 0, refused = 0;
  for (const pm of ordered) {
    const oa = offsets[pm.a], ob = offsets[pm.b];
    for (const m of pm.matches) {
      const ra = find(oa + m[0]), rb = find(ob + m[1]);
      if (ra === rb) continue;
      const sa = imagesFor(ra, imgOfFeature[ra]);
      const sb = imagesFor(rb, imgOfFeature[rb]);
      if (maxLen && sa.size + sb.size > maxLen) {
        refused++;
        continue;
      }
      let clash = false;
      const [small, large] = sa.size <= sb.size ? [sa, sb] : [sb, sa];
      for (const im of small) if (large.has(im)) {
        clash = true;
        break;
      }
      if (clash) {
        refused++;
        continue;
      }
      const [rSmall, rLarge] = sa.size <= sb.size ? [ra, rb] : [rb, ra];
      parent[rSmall] = rLarge;
      const big = imgsOf.get(rLarge), sml = imgsOf.get(rSmall);
      for (const im of sml) big.add(im);
      imgsOf.delete(rSmall);
      merged++;
    }
  }
  const groups = /* @__PURE__ */ new Map();
  for (let img = 0; img < nImages; img++) {
    for (let f = offsets[img]; f < offsets[img + 1]; f++) {
      const root = find(f);
      let g = groups.get(root);
      if (!g) {
        g = [];
        groups.set(root, g);
      }
      g.push({ img, f: f - offsets[img] });
    }
  }
  const tracks = [];
  for (const g of groups.values()) {
    if (g.length < minLen) continue;
    tracks.push({ obs: g, X: null });
  }
  tracks.stats = { merged, refused, tracks: tracks.length };
  return tracks;
}

// src/core/sfm/bundle_lm.js
var HUBER_PX = 2.5;
var GROSS_PX = 20;
function rodrigues(w) {
  const th = Math.hypot(w[0], w[1], w[2]);
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = [w[0] / th, w[1] / th, w[2] / th];
  const c = Math.cos(th), s = Math.sin(th), C = 1 - c;
  return [
    c + x * x * C,
    x * y * C - z * s,
    x * z * C + y * s,
    y * x * C + z * s,
    c + y * y * C,
    y * z * C - x * s,
    z * x * C - y * s,
    z * y * C + x * s,
    c + z * z * C
  ];
}
function matMul3(A, B) {
  const C = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j];
  return C;
}
function inv3(M) {
  const [a, b, c, d, e, f, g, h, i] = M;
  const A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g;
  const det = a * A + b * B + c * Cc;
  if (!(Math.abs(det) > 1e-18)) return null;
  const s = 1 / det;
  return [
    A * s,
    -(b * i - c * h) * s,
    (b * f - c * e) * s,
    B * s,
    (a * i - c * g) * s,
    -(a * f - c * d) * s,
    Cc * s,
    -(a * h - b * g) * s,
    (a * e - b * d) * s
  ];
}
function solveChol(H, g, n) {
  const L = Float64Array.from(H);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = L[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (s <= 1e-14) return null;
        L[i * n + i] = Math.sqrt(s);
      } else L[i * n + j] = s / L[j * n + j];
    }
  }
  const x = Float64Array.from(g);
  for (let i = 0; i < n; i++) {
    let s = x[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k];
    x[i] = s / L[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}
function bundleAdjustLM(state, K, opts = {}) {
  const refineFocal = opts.refineFocal !== false;
  const maxIters = opts.maxIters ?? 25;
  const timeCap = opts.timeCapMs ?? 4e3;
  const t0 = Date.now();
  const camIds = [];
  for (let i = 0; i < state.cams.length; i++) if (state.cams[i]) camIds.push(i);
  if (camIds.length < 2) return null;
  const ciOf = new Map(camIds.map((img, ci) => [img, ci]));
  const pts = [];
  const obs = [];
  for (const tr of state.tracks) {
    if (!tr.X) continue;
    const mine = [];
    for (const o of tr.obs) {
      const ci = ciOf.get(o.img);
      if (ci === void 0) continue;
      const kp = state.feats[o.img].kp[o.f];
      mine.push({ ci, u: kp.x, v: kp.y });
    }
    if (mine.length < 2) continue;
    const pj = pts.length;
    pts.push({ tr, X: [tr.X[0], tr.X[1], tr.X[2]] });
    for (const m of mine) obs.push({ ci: m.ci, pj, u: m.u, v: m.v });
  }
  if (pts.length < 12 || obs.length < 30) return null;
  const nObs = obs.length;
  const oCi = new Int32Array(nObs), oPj = new Int32Array(nObs);
  const oU = new Float64Array(nObs), oV = new Float64Array(nObs);
  for (let k = 0; k < nObs; k++) {
    oCi[k] = obs[k].ci;
    oPj[k] = obs[k].pj;
    oU[k] = obs[k].u;
    oV[k] = obs[k].v;
  }
  const C = camIds.length;
  const F = refineFocal ? 1 : 0;
  const nc = (C - 1) * 6 + F;
  const camBase = (ci) => (ci - 1) * 6;
  const fIdx = nc - 1;
  const ptObs = pts.map(() => []);
  for (let k = 0; k < nObs; k++) ptObs[oPj[k]].push(k);
  const blkBase = [];
  const blkOfObs = new Int32Array(obs.length).fill(-1);
  for (let j = 0; j < pts.length; j++) {
    const bases = [];
    if (refineFocal) bases.push(fIdx);
    for (const k of ptObs[j]) {
      const ci = oCi[k];
      if (ci > 0) {
        blkOfObs[k] = bases.length;
        bases.push(camBase(ci));
      }
    }
    blkBase.push(Int32Array.from(bases));
  }
  const blkW = (j, b) => refineFocal && b === 0 ? 1 : 6;
  const Uflat = new Float64Array(pts.length * 9);
  const gxflat = new Float64Array(pts.length * 3);
  const Eflat = blkBase.map((bases) => new Float64Array(bases.length * 18));
  let cams = camIds.map((img) => ({ R: Array.from(state.cams[img].R), t: Array.from(state.cams[img].t) }));
  let X = pts.map((p) => p.X.slice());
  let f = K.f;
  const f0 = K.f;
  const rwBuf = new Float64Array(nObs * 3);
  const evalAll = (cams_, X_, f_, rw) => {
    let cost = 0, rms = 0, used = 0;
    for (let k = 0; k < nObs; k++) {
      const ci = oCi[k], pj = oPj[k], u = oU[k], v = oV[k];
      const cam = cams_[ci], P = X_[pj], R = cam.R, t = cam.t;
      const z = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + t[2];
      if (z < 1e-4) {
        rw[3 * k + 2] = 0;
        continue;
      }
      const px = f_ * (R[0] * P[0] + R[1] * P[1] + R[2] * P[2] + t[0]) / z + K.cx;
      const py = f_ * (R[3] * P[0] + R[4] * P[1] + R[5] * P[2] + t[1]) / z + K.cy;
      const ru = px - u, rv = py - v;
      const e = Math.hypot(ru, rv);
      if (e > GROSS_PX) {
        rw[3 * k + 2] = 0;
        continue;
      }
      const w = e <= HUBER_PX ? 1 : HUBER_PX / e;
      cost += w * (ru * ru + rv * rv);
      rms += ru * ru + rv * rv;
      used++;
      rw[3 * k] = ru;
      rw[3 * k + 1] = rv;
      rw[3 * k + 2] = w;
    }
    return { cost, rms: Math.sqrt(rms / Math.max(1, used)), used };
  };
  let cur = evalAll(cams, X, f, rwBuf);
  const rms0 = cur.rms;
  let lambda = 1e-3, iters = 0, accepted = 0;
  const S = new Float64Array(nc * nc);
  const gs = new Float64Array(nc);
  const trialRw = new Float64Array(nObs * 3);
  const Jc = new Float64Array(12), Jx = new Float64Array(6);
  for (; iters < maxIters && Date.now() - t0 < timeCap; iters++) {
    S.fill(0);
    gs.fill(0);
    Uflat.fill(0);
    gxflat.fill(0);
    for (const E of Eflat) E.fill(0);
    for (let k = 0; k < nObs; k++) {
      const w = rwBuf[3 * k + 2];
      if (w === 0) continue;
      const ci = oCi[k], pj = oPj[k];
      const ru = rwBuf[3 * k], rv = rwBuf[3 * k + 1];
      const cam = cams[ci], P = X[pj], R = cam.R, t = cam.t;
      const vx = R[0] * P[0] + R[1] * P[1] + R[2] * P[2];
      const vy = R[3] * P[0] + R[4] * P[1] + R[5] * P[2];
      const vz = R[6] * P[0] + R[7] * P[1] + R[8] * P[2];
      const x = vx + t[0], y = vy + t[1], z = vz + t[2];
      const iz = 1 / z, fiz = f * iz;
      const a02 = -fiz * x * iz, a12 = -fiz * y * iz;
      const jf0 = x * iz, jf1 = y * iz;
      Jc[0] = a02 * vy;
      Jc[1] = fiz * vz - a02 * vx;
      Jc[2] = -fiz * vy;
      Jc[3] = fiz;
      Jc[4] = 0;
      Jc[5] = a02;
      Jc[6] = -fiz * vz + a12 * vy;
      Jc[7] = -a12 * vx;
      Jc[8] = fiz * vx;
      Jc[9] = 0;
      Jc[10] = fiz;
      Jc[11] = a12;
      Jx[0] = fiz * R[0] + a02 * R[6];
      Jx[1] = fiz * R[1] + a02 * R[7];
      Jx[2] = fiz * R[2] + a02 * R[8];
      Jx[3] = fiz * R[3] + a12 * R[6];
      Jx[4] = fiz * R[4] + a12 * R[7];
      Jx[5] = fiz * R[5] + a12 * R[8];
      const uo = pj * 9, go = pj * 3;
      for (let a = 0; a < 3; a++) {
        gxflat[go + a] += w * (Jx[a] * ru + Jx[3 + a] * rv);
        for (let b = 0; b < 3; b++) Uflat[uo + 3 * a + b] += w * (Jx[a] * Jx[b] + Jx[3 + a] * Jx[3 + b]);
      }
      const Ej = Eflat[pj];
      if (refineFocal) {
        gs[fIdx] += w * (jf0 * ru + jf1 * rv);
        S[fIdx * nc + fIdx] += w * (jf0 * jf0 + jf1 * jf1);
        for (let b = 0; b < 3; b++) Ej[b] += w * (jf0 * Jx[b] + jf1 * Jx[3 + b]);
      }
      if (ci > 0) {
        const cb = camBase(ci);
        for (let a = 0; a < 6; a++) {
          gs[cb + a] += w * (Jc[a] * ru + Jc[6 + a] * rv);
          for (let b = 0; b < 6; b++)
            S[(cb + a) * nc + cb + b] += w * (Jc[a] * Jc[b] + Jc[6 + a] * Jc[6 + b]);
          if (refineFocal) {
            const cf = w * (Jc[a] * jf0 + Jc[6 + a] * jf1);
            S[(cb + a) * nc + fIdx] += cf;
            S[fIdx * nc + cb + a] += cf;
          }
        }
        const eo = blkOfObs[k] * 18;
        for (let a = 0; a < 6; a++) for (let b = 0; b < 3; b++)
          Ej[eo + 3 * a + b] += w * (Jc[a] * Jx[b] + Jc[6 + a] * Jx[3 + b]);
      }
    }
    for (let i = 0; i < nc; i++) S[i * nc + i] *= 1 + lambda;
    const Minv = new Array(pts.length);
    for (let j = 0; j < pts.length; j++) {
      const uo = j * 9;
      const Uj = [
        Uflat[uo] * (1 + lambda),
        Uflat[uo + 1],
        Uflat[uo + 2],
        Uflat[uo + 3],
        Uflat[uo + 4] * (1 + lambda),
        Uflat[uo + 5],
        Uflat[uo + 6],
        Uflat[uo + 7],
        Uflat[uo + 8] * (1 + lambda)
      ];
      const M = inv3(Uj);
      Minv[j] = M;
      if (!M) continue;
      const bases = blkBase[j], Ej = Eflat[j], go = j * 3;
      const g0 = gxflat[go], g1 = gxflat[go + 1], g2 = gxflat[go + 2];
      const Mg0 = M[0] * g0 + M[1] * g1 + M[2] * g2, Mg1 = M[3] * g0 + M[4] * g1 + M[5] * g2, Mg2 = M[6] * g0 + M[7] * g1 + M[8] * g2;
      for (let bi = 0; bi < bases.length; bi++) {
        const base = bases[bi], nw = blkW(j, bi), eo = bi * 18;
        for (let a = 0; a < nw; a++)
          gs[base + a] -= Ej[eo + 3 * a] * Mg0 + Ej[eo + 3 * a + 1] * Mg1 + Ej[eo + 3 * a + 2] * Mg2;
        for (let bj = 0; bj < bases.length; bj++) {
          const base2 = bases[bj], nw2 = blkW(j, bj), eo2 = bj * 18;
          for (let a = 0; a < nw; a++) {
            const e0 = Ej[eo + 3 * a], e1 = Ej[eo + 3 * a + 1], e2 = Ej[eo + 3 * a + 2];
            const m0 = e0 * M[0] + e1 * M[3] + e2 * M[6], m1 = e0 * M[1] + e1 * M[4] + e2 * M[7], m2 = e0 * M[2] + e1 * M[5] + e2 * M[8];
            const row = (base + a) * nc + base2;
            for (let b = 0; b < nw2; b++)
              S[row + b] -= m0 * Ej[eo2 + 3 * b] + m1 * Ej[eo2 + 3 * b + 1] + m2 * Ej[eo2 + 3 * b + 2];
          }
        }
      }
    }
    const neg = new Float64Array(nc);
    for (let i = 0; i < nc; i++) neg[i] = -gs[i];
    const dc = solveChol(S, neg, nc);
    if (!dc) {
      lambda *= 4;
      continue;
    }
    const trialX = X.map((p, j) => {
      const M = Minv[j];
      if (!M) return p.slice();
      const go = j * 3, bases = blkBase[j], Ej = Eflat[j];
      let r0 = -gxflat[go], r1 = -gxflat[go + 1], r2 = -gxflat[go + 2];
      for (let bi = 0; bi < bases.length; bi++) {
        const base = bases[bi], nw = blkW(j, bi), eo = bi * 18;
        for (let a = 0; a < nw; a++) {
          const d = dc[base + a];
          r0 -= Ej[eo + 3 * a] * d;
          r1 -= Ej[eo + 3 * a + 1] * d;
          r2 -= Ej[eo + 3 * a + 2] * d;
        }
      }
      return [
        p[0] + M[0] * r0 + M[1] * r1 + M[2] * r2,
        p[1] + M[3] * r0 + M[4] * r1 + M[5] * r2,
        p[2] + M[6] * r0 + M[7] * r1 + M[8] * r2
      ];
    });
    const trialCams = cams.map((c, ci) => {
      if (ci === 0) return { R: c.R.slice(), t: c.t.slice() };
      const b = camBase(ci);
      const dR = rodrigues([dc[b], dc[b + 1], dc[b + 2]]);
      return { R: matMul3(dR, c.R), t: [c.t[0] + dc[b + 3], c.t[1] + dc[b + 4], c.t[2] + dc[b + 5]] };
    });
    let trialF = f;
    if (refineFocal) trialF = Math.min(f0 * 1.4, Math.max(f0 * 0.7, f + dc[fIdx]));
    const trial = evalAll(trialCams, trialX, trialF, trialRw);
    if (trial.cost < cur.cost) {
      const rel = (cur.cost - trial.cost) / Math.max(cur.cost, 1e-12);
      cams = trialCams;
      X = trialX;
      f = trialF;
      cur = trial;
      accepted++;
      rwBuf.set(trialRw);
      lambda = Math.max(1e-7, lambda * 0.4);
      if (rel < 1e-5) {
        iters++;
        break;
      }
    } else {
      lambda *= 4;
      if (lambda > 1e5) {
        iters++;
        break;
      }
    }
  }
  for (let ci = 0; ci < C; ci++) {
    state.cams[camIds[ci]].R = cams[ci].R;
    state.cams[camIds[ci]].t = cams[ci].t;
  }
  for (let j = 0; j < pts.length; j++) pts[j].tr.X = X[j];
  if (refineFocal) K.f = f;
  return { iters, accepted, rms0, rms1: cur.rms, f0, f1: f, nCams: C, nPts: pts.length, nObs: cur.used, ms: Date.now() - t0 };
}

// src/core/sfm/sfm.js
var REPROJ_MAX = 4.5;
var PARALLAX_MIN = 1.2;
var PARALLAX_RELAXED = 0.35;
var E_THRESH_PX = 2.5;
var E_ITERS = 1500;
var PNP_ITERS = 1500;
var BA_SWEEPS_LOCAL = 3;
function rankInitPairs(pairMatches, feats) {
  const scored = [];
  for (const pm of pairMatches) {
    if (pm.matches.length < 20) continue;
    const modelPenalty = pm.model === "H" ? 0.35 : 1;
    let dx = 0;
    for (const [i, j] of pm.matches)
      dx += Math.hypot(feats[pm.a].kp[i].x - feats[pm.b].kp[j].x, feats[pm.a].kp[i].y - feats[pm.b].kp[j].y);
    const spread = dx / pm.matches.length;
    const score = pm.matches.length * Math.min(1, spread / 40) * modelPenalty;
    scored.push({ pm, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.pm);
}
function bundleSweep(state, K, camSubset, reprojMax) {
  const RM = reprojMax || REPROJ_MAX;
  const { cams, tracks } = state;
  for (const tr of tracks) {
    const views = [];
    for (const o of tr.obs) {
      const cam = cams[o.img];
      if (!cam) continue;
      const kp = state.feats[o.img].kp[o.f];
      views.push({ cam, u: kp.x, v: kp.y, o });
    }
    if (views.length < 2) continue;
    let X = triangulate(views, K);
    if (!X) {
      tr.X = null;
      continue;
    }
    let inl = views.filter((v) => reprojError(v.cam, K, X, v.u, v.v) <= RM);
    if (inl.length < views.length && inl.length >= 2) {
      const X2 = triangulate(inl, K);
      if (X2) {
        const inl2 = views.filter((v) => reprojError(v.cam, K, X2, v.u, v.v) <= RM);
        if (inl2.length >= inl.length) {
          X = X2;
          inl = inl2;
        }
      }
    }
    if (inl.length < 2) {
      tr.X = null;
      continue;
    }
    if (parallaxDeg(inl, X) < PARALLAX_MIN) {
      if (tr.X) {
        const keep = views.filter((v) => reprojError(v.cam, K, tr.X, v.u, v.v) <= RM * 1.5);
        if (keep.length < 2) tr.X = null;
      }
      continue;
    }
    tr.X = X;
    tr.inlierImgs = new Set(inl.map((v) => v.o.img));
  }
  const subset = camSubset || Object.keys(cams).map(Number);
  for (const img of subset) {
    const cam = state.cams[img];
    if (!cam || img === state.anchor) continue;
    const corr = [];
    for (const tr of tracks) {
      if (!tr.X) continue;
      if (tr.inlierImgs && !tr.inlierImgs.has(img)) continue;
      for (const o of tr.obs) if (o.img === img) {
        const kp = state.feats[img].kp[o.f];
        corr.push({ X: tr.X, u: kp.x, v: kp.y });
      }
    }
    if (corr.length < 8) continue;
    state.cams[img] = pnpRefine(cam, corr, K, 5);
  }
}
function runSfM(nImages, feats, pairMatches, K, log) {
  log = log || (() => {
  });
  const tracks = buildTracks(nImages, feats, pairMatches);
  if (tracks.stats) log(`tracks: ${tracks.length} (merges accepted ${tracks.stats.merged}, refused ${tracks.stats.refused})`);
  const trackOf = /* @__PURE__ */ new Map();
  for (const tr of tracks) for (const o of tr.obs) trackOf.set(o.img + ":" + o.f, tr);
  const initCandidates = rankInitPairs(pairMatches, feats);
  if (!initCandidates.length) throw new Error("No image pair with enough matches. Add more overlapping photos.");
  const cam1id = { R: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), t: [0, 0, 0] };
  const scorePose = (pts, pose, inliers) => {
    let good = 0, par = 0;
    const parAll = [];
    const test = inliers.length > 240 ? inliers.filter((_, i) => i % Math.ceil(inliers.length / 240) === 0) : inliers;
    for (const idx of test) {
      const p = pts[idx];
      const X = triangulate([
        { cam: cam1id, u: p.x1 * K.f + K.cx, v: p.y1 * K.f + K.cy },
        { cam: pose, u: p.x2 * K.f + K.cx, v: p.y2 * K.f + K.cy }
      ], K);
      if (!X) continue;
      const z1 = X[2];
      const z2 = pose.R[6] * X[0] + pose.R[7] * X[1] + pose.R[8] * X[2] + pose.t[2];
      if (z1 <= 0 || z2 <= 0) continue;
      if (reprojError(cam1id, K, X, p.x1 * K.f + K.cx, p.y1 * K.f + K.cy) > REPROJ_MAX) continue;
      if (reprojError(pose, K, X, p.x2 * K.f + K.cx, p.y2 * K.f + K.cy) > REPROJ_MAX) continue;
      good++;
      const pd = parallaxDeg([{ cam: cam1id }, { cam: pose }], X);
      parAll.push(pd);
      if (pd > 1) par++;
    }
    parAll.sort((a, b) => a - b);
    const parMed = parAll.length ? parAll[parAll.length >> 1] : 0;
    return { good: good / Math.max(1, test.length), par: par / Math.max(1, test.length), parMed };
  };
  function tryInitPair(init2) {
    for (const tr of tracks) tr.X = null;
    const pts = init2.matches.map(([i, j]) => {
      const [x1, y1] = normPt(K, feats[init2.a].kp[i].x, feats[init2.a].kp[i].y);
      const [x2, y2] = normPt(K, feats[init2.b].kp[j].x, feats[init2.b].kp[j].y);
      return { x1, y1, x2, y2 };
    });
    const eres = estimateEssentialRANSAC(pts, E_THRESH_PX / K.f, E_ITERS);
    const hres = estimateHomographyRANSAC(pts, E_THRESH_PX / K.f, E_ITERS);
    const sH = hres ? hres.score : 0, sE = eres ? eres.score : 0;
    const rH = sH + sE > 0 ? sH / (sH + sE) : 0;
    const preferH = rH > 0.55;
    const candidates = [];
    if (eres) for (const c of essentialCandidates(eres.E)) candidates.push({ pose: c, inliers: eres.inliers, src: "E" });
    if (hres) for (const c of decomposeHomography(hres.H)) candidates.push({ pose: c, inliers: hres.inliers, src: "H" });
    if (!candidates.length) return null;
    const prefSrc = preferH ? "H" : "E";
    let bestCand = null, bestScore = -1;
    for (const c of candidates) {
      const sc = scorePose(pts, c.pose, c.inliers);
      const srcBonus = c.src === prefSrc ? 1 : 0.6;
      const score = sc.good * (0.3 + 0.7 * Math.min(1, sc.par * 3)) * c.inliers.length * srcBonus;
      if (score > bestScore) {
        bestScore = score;
        bestCand = { ...c, frac: sc.good, parMed: sc.parMed };
      }
    }
    if (!bestCand || bestCand.frac < 0.5) return null;
    const state2 = { feats, cams: {}, tracks, anchor: init2.a };
    state2.cams[init2.a] = { R: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), t: [0, 0, 0] };
    state2.cams[init2.b] = bestCand.pose;
    let seeded2 = 0;
    for (const idx of bestCand.inliers) {
      const [i, j] = init2.matches[idx];
      const tr = trackOf.get(init2.a + ":" + i);
      if (!tr || tr.X) continue;
      const kpa = feats[init2.a].kp[i], kpb = feats[init2.b].kp[j];
      const X = triangulate([{ cam: state2.cams[init2.a], u: kpa.x, v: kpa.y }, { cam: state2.cams[init2.b], u: kpb.x, v: kpb.y }], K);
      if (!X) continue;
      if (reprojError(state2.cams[init2.a], K, X, kpa.x, kpa.y) > REPROJ_MAX * 3) continue;
      if (reprojError(state2.cams[init2.b], K, X, kpb.x, kpb.y) > REPROJ_MAX * 3) continue;
      tr.X = X;
      seeded2++;
    }
    for (let s2 = 0; s2 < 5; s2++) bundleSweep(state2, K);
    let kept = 0;
    for (const tr of tracks) {
      if (!tr.X) continue;
      let ok = true;
      for (const o of tr.obs) {
        const cam = state2.cams[o.img];
        if (!cam) continue;
        const kp = feats[o.img].kp[o.f];
        if (reprojError(cam, K, tr.X, kp.x, kp.y) > REPROJ_MAX) {
          ok = false;
          break;
        }
      }
      if (!ok) tr.X = null;
      else kept++;
    }
    return {
      state: state2,
      seeded: kept,
      src: bestCand.src,
      inliers: bestCand.inliers.length,
      frac: bestCand.frac,
      parMed: bestCand.parMed ?? 0,
      init: init2
    };
  }
  const INIT_MIN_PARALLAX_DEG = 8;
  const attemptQuality = (a) => a.seeded * Math.min(1, (a.parMed || 0) / INIT_MIN_PARALLAX_DEG);
  let chosen = null;
  for (const init2 of initCandidates.slice(0, 12)) {
    const attempt = tryInitPair(init2);
    if (!attempt) continue;
    if (attempt.seeded >= 20 && (attempt.parMed || 0) >= INIT_MIN_PARALLAX_DEG) {
      chosen = attempt;
      break;
    }
    if (!chosen || attemptQuality(attempt) > attemptQuality(chosen)) chosen = attempt;
  }
  if (!chosen || chosen.seeded < 12) throw new Error("Could not initialize: no image pair gave a stable two-view reconstruction. Use more overlapping, textured photos.");
  const init = chosen.init;
  const state = chosen.state;
  let seeded = chosen.seeded;
  log(`init pair: ${init.a} <-> ${init.b} (${init.matches.length} matches) \xB7 ${chosen.src} model, ${chosen.inliers} inliers, ${(chosen.frac * 100).toFixed(0)}% cheirality, ${(chosen.parMed || 0).toFixed(1)}\xB0 median parallax`);
  log(`seeded ${seeded} points`);
  {
    const zs = [];
    for (const tr of tracks) if (tr.X) zs.push(tr.X[2]);
    zs.sort((a, b) => a - b);
    const s = 2 / zs[zs.length / 2 | 0];
    for (const tr of tracks) if (tr.X) {
      tr.X[0] *= s;
      tr.X[1] *= s;
      tr.X[2] *= s;
    }
    state.cams[init.b].t = state.cams[init.b].t.map((v) => v * s);
  }
  bundleSweep(state, K);
  bundleSweep(state, K);
  const registered = /* @__PURE__ */ new Set([init.a, init.b]);
  const failures = {};
  const FAIL_CAP = 4;
  const amnesty = () => {
    for (const k of Object.keys(failures)) failures[k] = 0;
  };
  const MIN_CORR = 8;
  const corrFor = (img) => {
    const corr = [];
    for (const tr of tracks) {
      if (!tr.X) continue;
      for (const o of tr.obs) if (o.img === img) {
        const kp = feats[img].kp[o.f];
        corr.push({ X: tr.X, u: kp.x, v: kp.y, tr });
      }
    }
    return corr;
  };
  const triangulateNew = (parallaxMin) => {
    let added = 0;
    for (const tr of tracks) {
      if (tr.X) continue;
      const views = [];
      for (const o of tr.obs) {
        const cam = state.cams[o.img];
        if (!cam) continue;
        const kp = feats[o.img].kp[o.f];
        views.push({ cam, u: kp.x, v: kp.y });
      }
      if (views.length < 2) continue;
      const X = triangulate(views, K);
      if (!X) continue;
      let ok = true;
      for (const v of views) if (reprojError(v.cam, K, X, v.u, v.v) > REPROJ_MAX) {
        ok = false;
        break;
      }
      if (!ok || parallaxDeg(views, X) < parallaxMin) continue;
      tr.X = X;
      added++;
    }
    return added;
  };
  let relaxed = false;
  let sinceBA = 0;
  for (let round = 0; registered.size < nImages; round++) {
    const cands = [];
    for (let img = 0; img < nImages; img++) {
      if (registered.has(img)) continue;
      if ((failures[img] || 0) >= FAIL_CAP) continue;
      const corr = corrFor(img);
      if (corr.length >= MIN_CORR) cands.push({ img, corr });
    }
    cands.sort((a, b) => b.corr.length - a.corr.length);
    let registeredThisRound = 0;
    for (const c of cands) {
      const res = pnpRANSAC(c.corr, K, REPROJ_MAX, PNP_ITERS);
      if (!res || res.inliers.length < 6) {
        failures[c.img] = (failures[c.img] || 0) + 1;
        continue;
      }
      state.cams[c.img] = res.cam;
      registered.add(c.img);
      registeredThisRound++;
      log(`registered image ${c.img} (${res.inliers.length}/${c.corr.length} inliers)`);
      const added = triangulateNew(relaxed ? PARALLAX_RELAXED : PARALLAX_MIN);
      if (added) log(`  +${added} new points`);
      for (let s = 0; s < BA_SWEEPS_LOCAL; s++) bundleSweep(state, K);
    }
    if (registeredThisRound > 0) amnesty();
    sinceBA += registeredThisRound;
    if (sinceBA >= 8 && registered.size >= 6) {
      const r = bundleAdjustLM(state, K, { refineFocal: true, maxIters: 8, timeCapMs: 1500 });
      if (r) log(`global BA: ${r.nCams} cams \xB7 reproj ${r.rms0.toFixed(2)}\u2192${r.rms1.toFixed(2)}px \xB7 f ${r.f0.toFixed(0)}\u2192${r.f1.toFixed(0)} (${r.ms}ms)`);
      bundleSweep(state, K);
      sinceBA = 0;
    }
    if (registeredThisRound === 0) {
      const before = tracks.filter((t) => t.X).length;
      const added = triangulateNew(relaxed ? PARALLAX_RELAXED : PARALLAX_MIN);
      for (let s = 0; s < BA_SWEEPS_LOCAL; s++) bundleSweep(state, K);
      if (added > 0) {
        log(`re-triangulation added ${added} points (${before} -> ${before + added}), retrying`);
        amnesty();
        continue;
      }
      if (!relaxed) {
        relaxed = true;
        const a2 = triangulateNew(PARALLAX_RELAXED);
        log(`relaxing parallax gate to ${PARALLAX_RELAXED} deg: +${a2} points`);
        if (a2 > 0) continue;
      }
      const left = nImages - registered.size;
      if (left > 0) {
        const degree = new Array(nImages).fill(0), degReg = new Array(nImages).fill(0);
        for (const pm of pairMatches) {
          degree[pm.a]++;
          degree[pm.b]++;
          if (registered.has(pm.b)) degReg[pm.a]++;
          if (registered.has(pm.a)) degReg[pm.b]++;
        }
        const isolated = [], detached = [], failed = [];
        for (let i = 0; i < nImages; i++) {
          if (registered.has(i)) continue;
          if (degree[i] === 0) isolated.push(i);
          else if (degReg[i] === 0) detached.push(i);
          else failed.push(i);
        }
        log(`stopping: ${left} image(s) unregistered \u2014 ${isolated.length} with NO verified pair at all (capture more overlap for these), ${detached.length} connected only to other unregistered images, ${failed.length} connected to the model but failing resection`);
        if (isolated.length) log(`  no overlap: ${isolated.slice(0, 20).join(", ")}${isolated.length > 20 ? " \u2026" : ""}`);
        if (failed.length) log(`  resection failed: ${failed.slice(0, 20).join(", ")}${failed.length > 20 ? " \u2026" : ""}`);
      }
      break;
    }
  }
  for (let s = 0; s < 2; s++) bundleSweep(state, K);
  {
    const r1 = bundleAdjustLM(state, K, { refineFocal: true, maxIters: 25, timeCapMs: 5e3 });
    if (r1) log(`final BA: reproj ${r1.rms0.toFixed(2)}\u2192${r1.rms1.toFixed(2)}px over ${r1.nObs} obs \xB7 focal ${r1.f0.toFixed(0)}\u2192${r1.f1.toFixed(0)}px (${r1.iters} iters, ${r1.ms}ms)`);
    for (let s = 0; s < 2; s++) bundleSweep(state, K);
    const r2 = bundleAdjustLM(state, K, { refineFocal: true, maxIters: 10, timeCapMs: 2500 });
    if (r2) log(`final BA (pass 2): reproj ${r2.rms0.toFixed(2)}\u2192${r2.rms1.toFixed(2)}px \xB7 focal ${r2.f1.toFixed(0)}px`);
    bundleSweep(state, K);
  }
  const points = tracks.filter((t) => t.X);
  const nCams = Object.keys(state.cams).length;
  if (nCams < nImages) {
    const missing = [];
    for (let i = 0; i < nImages; i++) if (!state.cams[i]) missing.push(i);
    log(`unregistered images (${missing.length}): ${missing.slice(0, 24).join(", ")}${missing.length > 24 ? " \u2026" : ""}`);
  }
  log(`SfM done: ${nCams}/${nImages} cameras, ${points.length} points`);
  if (nCams < 2) throw new Error("Fewer than two cameras registered.");
  return { cams: state.cams, tracks, points };
}

// src/core/sfm/pipeline.js
function intrinsics(W, H, hfovDeg) {
  return { f: W / 2 / Math.tan(hfovDeg * Math.PI / 360), cx: W / 2, cy: H / 2 };
}
function computeFeaturesAndMatches(images, opts = {}) {
  const hfovDeg = opts.hfovDeg ?? 60;
  const threshold = opts.threshold ?? 12;
  const fb = opts.featureBackend || null;
  const detectAndDescribe3 = fb ? fb.detectAndDescribe : detectAndDescribe;
  const matchPair3 = fb ? fb.matchPair : matchPair;
  const ratio = opts.ratio ?? (fb && fb.defaultRatio) ?? 0.85;
  const maxFeatures = opts.maxFeatures ?? 4e3;
  const levels = opts.levels ?? 3;
  const prog = opts.onProgress ?? (() => {
  });
  const N = images.length;
  if (N < 2) throw new Error("Need at least two images.");
  const W = images[0].W, H = images[0].H;
  const K = intrinsics(W, H, hfovDeg);
  const feats = [];
  for (let i = 0; i < N; i++) {
    feats.push(detectAndDescribe3(images[i].data, images[i].W, images[i].H, { threshold, maxFeatures, levels }));
    prog("detect", (i + 1) / N, `image ${i + 1}/${N}: ${feats[i].n} features`);
  }
  const verify = opts.verify !== false;
  const minInliers = opts.minPairInliers ?? 15;
  const pairMatches = [];
  const totalPairs = N * (N - 1) / 2;
  let done = 0, rawKept = 0, verifiedKept = 0, rawMatchCount = 0, inlierCount = 0;
  for (let a = 0; a < N; a++) {
    for (let b = a + 1; b < N; b++) {
      let matches = matchPair3(feats[a], feats[b], ratio);
      done++;
      if (verify && matches.length < 40 && ratio < 0.88) {
        const loose = matchPair3(feats[a], feats[b], Math.min(0.9, ratio + 0.1));
        if (loose.length > matches.length) matches = loose;
      }
      if (matches.length >= minInliers) {
        rawKept++;
        rawMatchCount += matches.length;
        if (!verify) {
          pairMatches.push({ a, b, matches, inliers: matches.length });
          verifiedKept++;
          inlierCount += matches.length;
        } else {
          const v = verifyPair(feats[a], feats[b], matches, K, { minInliers });
          if (v) {
            pairMatches.push({ a, b, matches: v.matches, inliers: v.inliers, model: v.model });
            verifiedKept++;
            inlierCount += v.inliers;
          }
        }
      }
      if (done % 8 === 0 || done === totalPairs)
        prog("match", done / totalPairs, `pair ${done}/${totalPairs} \xB7 ${verifiedKept} verified`);
    }
  }
  if (verify) {
    const rej = rawKept - verifiedKept;
    prog("match", 1, `view graph: ${verifiedKept}/${rawKept} pairs verified` + (rawMatchCount ? ` \xB7 ${(100 * inlierCount / rawMatchCount).toFixed(0)}% of raw matches were geometrically consistent` : "") + (rej ? ` \xB7 ${rej} pairs rejected outright` : ""));
  }
  {
    const deg = new Array(N).fill(0);
    for (const pm of pairMatches) {
      deg[pm.a]++;
      deg[pm.b]++;
    }
    const iso = [];
    for (let i = 0; i < N; i++) if (deg[i] === 0) iso.push(i);
    if (iso.length)
      prog("match", 1, `\u26A0 ${iso.length} image(s) have no verified overlap with anything: ${iso.slice(0, 15).map((i) => images[i].name ?? i).join(", ")}${iso.length > 15 ? " \u2026" : ""} \u2014 these cannot be posed; add photos bridging them`);
  }
  if (!pairMatches.length) throw new Error(
    "No image pair survived geometric verification. The photos may not overlap, or the field-of-view setting may be far from the true one."
  );
  return { feats, pairMatches, K, W, H };
}
function reconstructFromMatches({ feats, pairMatches, K, W, H }, images, opts = {}) {
  const prog = opts.onProgress ?? (() => {
  });
  const N = feats.length;
  const log = (m) => prog("sfm", 0.5, m);
  const result = runSfM(N, feats, pairMatches, K, log);
  const bundle = buildBundle(result, K, images, W, H);
  prog("done", 1, `${bundle.cameras.length} cameras, ${bundle.points.length} points`);
  return { bundle, result };
}
function estimatePoses(images, opts = {}) {
  const stage1 = computeFeaturesAndMatches(images, opts);
  const { bundle, result } = reconstructFromMatches(stage1, images, opts);
  return { bundle, K: stage1.K, feats: stage1.feats, result };
}
function sampleColor(img, u, v) {
  const W = img.W, H = img.H, x = Math.round(u), y = Math.round(v);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const ch = Math.round(img.data.length / (W * H));
  const f = img.data instanceof Float32Array ? 1 : 1 / 255;
  const o = (y * W + x) * ch;
  return [img.data[o] * f, img.data[o + 1] * f, img.data[o + 2] * f];
}
function buildBundle(result, K, images, W, H) {
  const keys = Object.keys(result.cams).map(Number).sort((a, b) => a - b);
  const cameras = keys.map((k) => {
    const c = result.cams[k];
    return {
      name: images[k].name || `view_${k}`,
      R: Array.from(c.R),
      t: Array.from(c.t),
      f: K.f,
      cx: K.cx,
      cy: K.cy,
      W,
      H
    };
  });
  const points = [], colors = [];
  for (const tr of result.points) {
    const X = tr.X;
    points.push([X[0], X[1], X[2]]);
    let r = 0, g = 0, b = 0, n = 0;
    for (const o of tr.obs) {
      const cam = result.cams[o.img];
      if (!cam) continue;
      const Xc = cam.R[0] * X[0] + cam.R[1] * X[1] + cam.R[2] * X[2] + cam.t[0];
      const Yc = cam.R[3] * X[0] + cam.R[4] * X[1] + cam.R[5] * X[2] + cam.t[1];
      const Zc = cam.R[6] * X[0] + cam.R[7] * X[1] + cam.R[8] * X[2] + cam.t[2];
      if (Zc <= 1e-4) continue;
      const rgb = sampleColor(images[o.img], K.f * Xc / Zc + K.cx, K.f * Yc / Zc + K.cy);
      if (rgb) {
        r += rgb[0];
        g += rgb[1];
        b += rgb[2];
        n++;
      }
    }
    colors.push(n ? [r / n, g / n, b / n] : [0.5, 0.5, 0.5]);
  }
  return { W, H, bg: [0.02, 0.02, 0.03], cameras, points, colors, generator: "browser-sfm", version: 1 };
}

// src/core/sfm/sift.js
var sift_exports = {};
__export(sift_exports, {
  defaultRatio: () => defaultRatio,
  detectAndDescribe: () => detectAndDescribe2,
  matchPair: () => matchPair2,
  name: () => name
});
var SIGMA0 = 1.6;
var INIT_SIGMA = 0.5;
var N_SCALES = 3;
var CONTRAST_THR = 0.02;
var EDGE_R = 10;
var MAX_INTERP_STEPS = 5;
var ORI_BINS = 36;
var ORI_SIG_FCTR = 1.5;
var ORI_RADIUS = 3 * ORI_SIG_FCTR;
var ORI_PEAK_RATIO = 0.8;
var DESCR_D = 4;
var DESCR_N = 8;
var DESCR_SCL_FCTR = 3;
var DESCR_MAG_THR = 0.2;
var IMG_BORDER = 5;
function toGray01(rgba, W, H) {
  const g = new Float32Array(W * H);
  const ch = Math.round(rgba.length / (W * H));
  const f = rgba instanceof Float32Array ? 1 : 1 / 255;
  for (let i = 0; i < W * H; i++)
    g[i] = f * (0.299 * rgba[ch * i] + 0.587 * rgba[ch * i + 1] + 0.114 * rgba[ch * i + 2]);
  return g;
}
function gaussianBlur2(src, W, H, sigma) {
  if (sigma <= 0.01) return src.slice();
  const rad = Math.max(1, Math.ceil(3 * sigma));
  const k = new Float32Array(2 * rad + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + rad] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const xx = x + i < 0 ? 0 : x + i >= W ? W - 1 : x + i;
        s += k[i + rad] * src[row + xx];
      }
      tmp[row + x] = s;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) {
        const yy = y + i < 0 ? 0 : y + i >= H ? H - 1 : y + i;
        s += k[i + rad] * tmp[yy * W + x];
      }
      out[y * W + x] = s;
    }
  }
  return out;
}
function upsample2(src, W, H) {
  const w = W * 2, h = H * 2, out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1.0001, Math.max(0, (y + 0.5) * 0.5 - 0.5));
    const y0 = Math.floor(fy), ty = fy - y0, y1 = Math.min(H - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const fx = Math.min(W - 1.0001, Math.max(0, (x + 0.5) * 0.5 - 0.5));
      const x0 = Math.floor(fx), tx = fx - x0, x1 = Math.min(W - 1, x0 + 1);
      out[y * w + x] = src[y0 * W + x0] * (1 - tx) * (1 - ty) + src[y0 * W + x1] * tx * (1 - ty) + src[y1 * W + x0] * (1 - tx) * ty + src[y1 * W + x1] * tx * ty;
    }
  }
  return out;
}
function downsample2(src, W, H) {
  const w = W >> 1, h = H >> 1, out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      out[y * w + x] = src[2 * y * W + 2 * x];
  return { g: out, W: w, H: h };
}
function buildPyramid(base, W, H) {
  const nLayers = N_SCALES + 3;
  const k = Math.pow(2, 1 / N_SCALES);
  const sigDiff = new Float32Array(nLayers);
  for (let i = 1; i < nLayers; i++) {
    const prev = SIGMA0 * Math.pow(k, i - 1);
    sigDiff[i] = prev * Math.sqrt(k * k - 1);
  }
  const nOct = Math.max(1, Math.floor(Math.log2(Math.min(W, H))) - 3);
  const gauss = [], dog = [], sizes = [];
  let cur = base, cw = W, ch = H;
  for (let o = 0; o < nOct; o++) {
    const G = [cur];
    for (let i = 1; i < nLayers; i++) G.push(gaussianBlur2(G[i - 1], cw, ch, sigDiff[i]));
    const D = [];
    for (let i = 0; i < nLayers - 1; i++) {
      const d = new Float32Array(cw * ch);
      const a = G[i], b = G[i + 1];
      for (let p = 0; p < cw * ch; p++) d[p] = b[p] - a[p];
      D.push(d);
    }
    gauss.push(G);
    dog.push(D);
    sizes.push({ W: cw, H: ch });
    if (o < nOct - 1) {
      const ds = downsample2(G[N_SCALES], cw, ch);
      cur = ds.g;
      cw = ds.W;
      ch = ds.H;
    }
  }
  return { gauss, dog, sizes, nOct };
}
function adjustExtremum(dog, sizes, o, layer, r, c, contrastThr) {
  const { W, H } = sizes[o];
  let xi = 0, xr = 0, xc = 0, contr = 0;
  for (let step = 0; ; step++) {
    if (step >= MAX_INTERP_STEPS) return null;
    const D0 = dog[o][layer], Dm = dog[o][layer - 1], Dp = dog[o][layer + 1];
    const at = (img, rr, cc) => img[rr * W + cc];
    const v = at(D0, r, c);
    const dx = 0.5 * (at(D0, r, c + 1) - at(D0, r, c - 1));
    const dy = 0.5 * (at(D0, r + 1, c) - at(D0, r - 1, c));
    const ds = 0.5 * (at(Dp, r, c) - at(Dm, r, c));
    const dxx = at(D0, r, c + 1) + at(D0, r, c - 1) - 2 * v;
    const dyy = at(D0, r + 1, c) + at(D0, r - 1, c) - 2 * v;
    const dss = at(Dp, r, c) + at(Dm, r, c) - 2 * v;
    const dxy = 0.25 * (at(D0, r + 1, c + 1) - at(D0, r + 1, c - 1) - at(D0, r - 1, c + 1) + at(D0, r - 1, c - 1));
    const dxs = 0.25 * (at(Dp, r, c + 1) - at(Dp, r, c - 1) - at(Dm, r, c + 1) + at(Dm, r, c - 1));
    const dys = 0.25 * (at(Dp, r + 1, c) - at(Dp, r - 1, c) - at(Dm, r + 1, c) + at(Dm, r - 1, c));
    const a11 = dxx, a12 = dxy, a13 = dxs, a22 = dyy, a23 = dys, a33 = dss;
    const det = a11 * (a22 * a33 - a23 * a23) - a12 * (a12 * a33 - a23 * a13) + a13 * (a12 * a23 - a22 * a13);
    if (Math.abs(det) < 1e-12) return null;
    const inv = 1 / det;
    const b1 = -dx, b2 = -dy, b3 = -ds;
    xc = inv * ((a22 * a33 - a23 * a23) * b1 + (a13 * a23 - a12 * a33) * b2 + (a12 * a23 - a13 * a22) * b3);
    xr = inv * ((a23 * a13 - a12 * a33) * b1 + (a11 * a33 - a13 * a13) * b2 + (a12 * a13 - a11 * a23) * b3);
    xi = inv * ((a12 * a23 - a22 * a13) * b1 + (a12 * a13 - a11 * a23) * b2 + (a11 * a22 - a12 * a12) * b3);
    if (Math.abs(xc) < 0.5 && Math.abs(xr) < 0.5 && Math.abs(xi) < 0.5) {
      contr = v + 0.5 * (dx * xc + dy * xr + ds * xi);
      if (Math.abs(contr) * N_SCALES < contrastThr) return null;
      const tr = dxx + dyy, det2 = dxx * dyy - dxy * dxy;
      if (det2 <= 0 || tr * tr * EDGE_R >= (EDGE_R + 1) * (EDGE_R + 1) * det2) return null;
      return { r, c, layer, xi, xr, xc, contrast: contr };
    }
    c += Math.round(xc);
    r += Math.round(xr);
    layer += Math.round(xi);
    if (layer < 1 || layer > N_SCALES || c < IMG_BORDER || c >= W - IMG_BORDER || r < IMG_BORDER || r >= H - IMG_BORDER) return null;
  }
}
function orientationAngles(G, W, H, r, c, sclOctv) {
  const radius = Math.round(ORI_RADIUS * sclOctv);
  const sig = ORI_SIG_FCTR * sclOctv;
  const expf = -1 / (2 * sig * sig);
  const hist = new Float32Array(ORI_BINS);
  for (let dy = -radius; dy <= radius; dy++) {
    const y = r + dy;
    if (y <= 0 || y >= H - 1) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const x = c + dx;
      if (x <= 0 || x >= W - 1) continue;
      const gx = G[y * W + x + 1] - G[y * W + x - 1];
      const gy = G[(y + 1) * W + x] - G[(y - 1) * W + x];
      const mag = Math.sqrt(gx * gx + gy * gy);
      const ang = Math.atan2(gy, gx);
      const w = Math.exp((dx * dx + dy * dy) * expf);
      let bin = Math.round(ORI_BINS * (ang + Math.PI) / (2 * Math.PI));
      if (bin >= ORI_BINS) bin -= ORI_BINS;
      if (bin < 0) bin += ORI_BINS;
      hist[bin] += w * mag;
    }
  }
  const sm = hist.slice();
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? hist : sm.slice();
    for (let i = 0; i < ORI_BINS; i++) {
      const m2 = src[(i - 2 + ORI_BINS) % ORI_BINS], m1 = src[(i - 1 + ORI_BINS) % ORI_BINS];
      const p1 = src[(i + 1) % ORI_BINS], p2 = src[(i + 2) % ORI_BINS];
      sm[i] = (m2 + p2) * (1 / 16) + (m1 + p1) * (4 / 16) + src[i] * (6 / 16);
    }
  }
  let mx = 0;
  for (let i = 0; i < ORI_BINS; i++) if (sm[i] > mx) mx = sm[i];
  const out = [];
  const thr = mx * ORI_PEAK_RATIO;
  for (let i = 0; i < ORI_BINS; i++) {
    const l = sm[(i - 1 + ORI_BINS) % ORI_BINS], rgt = sm[(i + 1) % ORI_BINS];
    if (sm[i] > l && sm[i] > rgt && sm[i] >= thr) {
      let bin = i + 0.5 * (l - rgt) / (l - 2 * sm[i] + rgt);
      bin = (bin + ORI_BINS) % ORI_BINS;
      out.push(bin * 2 * Math.PI / ORI_BINS - Math.PI);
    }
  }
  return out.length ? out : [0];
}
function computeDescriptor(G, W, H, r, c, angle, sclOctv, out, off) {
  const d = DESCR_D, n = DESCR_N;
  const cosA = Math.cos(-angle), sinA = Math.sin(-angle);
  const binsPerRad = n / (2 * Math.PI);
  const histWidth = DESCR_SCL_FCTR * sclOctv;
  const radius = Math.min(
    Math.round(histWidth * Math.SQRT2 * (d + 1) * 0.5),
    Math.floor(Math.sqrt(W * W + H * H))
  );
  const expScale = -1 / (d * d * 0.5);
  const hist = new Float32Array((d + 2) * (d + 2) * (n + 2));
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const xr = (cosA * dx - sinA * dy) / histWidth;
      const yr = (sinA * dx + cosA * dy) / histWidth;
      const rbin = yr + d / 2 - 0.5, cbin = xr + d / 2 - 0.5;
      if (rbin <= -1 || rbin >= d || cbin <= -1 || cbin >= d) continue;
      const y = r + dy, x = c + dx;
      if (y <= 0 || y >= H - 1 || x <= 0 || x >= W - 1) continue;
      const gx = G[y * W + x + 1] - G[y * W + x - 1];
      const gy = G[(y + 1) * W + x] - G[(y - 1) * W + x];
      const mag = Math.sqrt(gx * gx + gy * gy);
      let theta = Math.atan2(gy, gx) - angle;
      while (theta < 0) theta += 2 * Math.PI;
      while (theta >= 2 * Math.PI) theta -= 2 * Math.PI;
      let obin = theta * binsPerRad;
      const w = Math.exp((rbin - d / 2 + 0.5) * (rbin - d / 2 + 0.5) * expScale + (cbin - d / 2 + 0.5) * (cbin - d / 2 + 0.5) * expScale) * mag;
      let r0 = Math.floor(rbin), c0 = Math.floor(cbin), o0 = Math.floor(obin);
      const dr = rbin - r0, dc = cbin - c0, dob = obin - o0;
      if (o0 < 0) o0 += n;
      if (o0 >= n) o0 -= n;
      const base = ((r0 + 1) * (d + 2) + (c0 + 1)) * (n + 2) + o0;
      const v_r1 = w * dr, v_r0 = w - v_r1;
      const v_rc11 = v_r1 * dc, v_rc10 = v_r1 - v_rc11;
      const v_rc01 = v_r0 * dc, v_rc00 = v_r0 - v_rc01;
      const stepR = (d + 2) * (n + 2), stepC = n + 2;
      const add = (b, v) => {
        const v1 = v * dob, v0 = v - v1;
        hist[b] += v0;
        hist[b + 1] += v1;
      };
      add(base, v_rc00);
      add(base + stepC, v_rc01);
      add(base + stepR, v_rc10);
      add(base + stepR + stepC, v_rc11);
    }
  }
  const vec = new Float32Array(d * d * n);
  for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) {
    const src = ((i + 1) * (d + 2) + (j + 1)) * (n + 2);
    hist[src] += hist[src + n];
    hist[src + 1] += hist[src + n + 1];
    for (let kk = 0; kk < n; kk++) vec[(i * d + j) * n + kk] = hist[src + kk];
  }
  let nrm = 0;
  for (let i = 0; i < vec.length; i++) nrm += vec[i] * vec[i];
  nrm = Math.sqrt(nrm) || 1e-12;
  let nrm2 = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = Math.min(vec[i] / nrm, DESCR_MAG_THR);
    vec[i] = v;
    nrm2 += v * v;
  }
  /* RootSIFT (Arandjelovic & Zisserman 2012), as COLMAP's L1_ROOT default and
   * Splat.js both use: after the usual L2 -> clamp 0.2 -> L2, divide by the L1
   * norm and take the square root. Euclidean distance between the results is
   * then the Hellinger distance between the original histograms, which is far
   * less dominated by a few large bins — so the ratio test discriminates much
   * better on repetitive texture.
   *
   * Measured on 48 cube faces of the 360 demo (1128 pairs, identical images,
   * same verifier): plain L2 gave 359 verified pairs at 51% of raw matches
   * geometrically consistent; RootSIFT gives 371 at 59%. Four lines.
   *
   * Splat.js reaches 89% on the same images, with about half the features —
   * it also does 3D-interpolated subpixel localisation in scale space and
   * keeps two orientations per keypoint. Those are the next things to port;
   * this one was free. */
  const invL2 = 1 / (Math.sqrt(nrm2) || 1e-12);
  let l1 = 0;
  for (let i = 0; i < vec.length; i++) { vec[i] *= invL2; l1 += vec[i]; }
  const invL1 = 1 / (l1 || 1e-12);
  for (let i = 0; i < vec.length; i++)
    out[off + i] = Math.max(0, Math.min(255, Math.round(Math.sqrt(vec[i] * invL1) * 512)));
}
function detectAndDescribe2(rgba, W, H, opts = {}) {
  const maxFeat = opts.maxFeatures ?? 4e3;
  const contrastThr = opts.contrastThr ?? CONTRAST_THR;
  const upsample = opts.upsample ?? Math.min(W, H) <= 512;
  let base = toGray01(rgba, W, H);
  let bw = W, bh = H;
  if (upsample) {
    base = upsample2(base, W, H);
    bw = W * 2;
    bh = H * 2;
  }
  const curSigma = upsample ? INIT_SIGMA * 2 : INIT_SIGMA;
  const need = Math.sqrt(Math.max(0.01, SIGMA0 * SIGMA0 - curSigma * curSigma));
  base = gaussianBlur2(base, bw, bh, need);
  const { gauss, dog, sizes, nOct } = buildPyramid(base, bw, bh);
  const preThr = 0.5 * contrastThr / N_SCALES;
  const cands = [];
  for (let o = 0; o < nOct; o++) {
    const { W: ow, H: oh } = sizes[o];
    for (let layer = 1; layer <= N_SCALES; layer++) {
      const D0 = dog[o][layer], Dm = dog[o][layer - 1], Dp = dog[o][layer + 1];
      for (let r = IMG_BORDER; r < oh - IMG_BORDER; r++) {
        const row = r * ow;
        for (let c = IMG_BORDER; c < ow - IMG_BORDER; c++) {
          const v = D0[row + c];
          if (Math.abs(v) <= preThr) continue;
          let isMax = v > 0, isMin = v < 0;
          for (let dr = -1; dr <= 1 && (isMax || isMin); dr++) {
            const rr = (r + dr) * ow;
            for (let dc = -1; dc <= 1; dc++) {
              const i3 = rr + c + dc;
              const a = Dm[i3], b = D0[i3], cc2 = Dp[i3];
              if (isMax && (v < a || v < b || v < cc2)) isMax = false;
              if (isMin && (v > a || v > b || v > cc2)) isMin = false;
            }
          }
          if (!isMax && !isMin) continue;
          const adj = adjustExtremum(dog, sizes, o, layer, r, c, contrastThr);
          if (adj) cands.push({ o, ...adj, resp: Math.abs(adj.contrast) });
        }
      }
    }
  }
  cands.sort((a, b) => b.resp - a.resp);
  const budget = Math.ceil(maxFeat * 1.2);
  const kps = [];
  for (const cd of cands) {
    if (kps.length >= budget) break;
    const { o, r, c, layer, xi, xr, xc } = cd;
    const { W: ow, H: oh } = sizes[o];
    const G = gauss[o][layer];
    const sclOctv = SIGMA0 * Math.pow(2, (layer + xi) / N_SCALES);
    const angles = orientationAngles(G, ow, oh, r, c, sclOctv);
    const mul = Math.pow(2, o);
    for (const ang of angles) {
      kps.push({
        x: (c + xc) * mul,
        y: (r + xr) * mul,
        angle: ang,
        resp: cd.resp,
        _o: o,
        _layer: layer,
        _r: r,
        _c: c,
        _scl: sclOctv
      });
      if (kps.length >= budget) break;
    }
  }
  const kept = kps.slice(0, maxFeat);
  const desc = new Uint8Array(kept.length * 128);
  const outKp = [];
  const coordScale = upsample ? 0.5 : 1;
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i];
    const { W: ow, H: oh } = sizes[k._o];
    computeDescriptor(gauss[k._o][k._layer], ow, oh, k._r, k._c, k.angle, k._scl, desc, i * 128);
    outKp.push({ x: k.x * coordScale, y: k.y * coordScale, angle: k.angle });
  }
  return { kp: outKp, desc, n: outKp.length, cols: 128, descType: "u8-l2" };
}
function l2sqCapped(A, ao, B, bo, cap) {
  let s = 0;
  for (let k = 0; k < 128; k += 16) {
    let d;
    d = A[ao + k] - B[bo + k];
    s += d * d;
    d = A[ao + k + 1] - B[bo + k + 1];
    s += d * d;
    d = A[ao + k + 2] - B[bo + k + 2];
    s += d * d;
    d = A[ao + k + 3] - B[bo + k + 3];
    s += d * d;
    d = A[ao + k + 4] - B[bo + k + 4];
    s += d * d;
    d = A[ao + k + 5] - B[bo + k + 5];
    s += d * d;
    d = A[ao + k + 6] - B[bo + k + 6];
    s += d * d;
    d = A[ao + k + 7] - B[bo + k + 7];
    s += d * d;
    d = A[ao + k + 8] - B[bo + k + 8];
    s += d * d;
    d = A[ao + k + 9] - B[bo + k + 9];
    s += d * d;
    d = A[ao + k + 10] - B[bo + k + 10];
    s += d * d;
    d = A[ao + k + 11] - B[bo + k + 11];
    s += d * d;
    d = A[ao + k + 12] - B[bo + k + 12];
    s += d * d;
    d = A[ao + k + 13] - B[bo + k + 13];
    s += d * d;
    d = A[ao + k + 14] - B[bo + k + 14];
    s += d * d;
    d = A[ao + k + 15] - B[bo + k + 15];
    s += d * d;
    if (s >= cap) return s;
  }
  return s;
}
function matchPair2(featA, featB, ratio = 0.75) {
  const nA = featA.n, nB = featB.n;
  if (nA < 8 || nB < 8) return [];
  const dA = featA.desc, dB = featB.desc;
  const bestBforA = new Int32Array(nA).fill(-1);
  const bestAforB = new Int32Array(nB).fill(-1);
  const bestDforB = new Float64Array(nB).fill(Infinity);
  const r2 = ratio * ratio;
  for (let i = 0; i < nA; i++) {
    const ao = i * 128;
    let b1 = Infinity, b2 = Infinity, bj = -1;
    for (let j = 0; j < nB; j++) {
      const cap = Math.max(b2, bestDforB[j]);
      const d = l2sqCapped(dA, ao, dB, j * 128, cap);
      if (d < b1) {
        b2 = b1;
        b1 = d;
        bj = j;
      } else if (d < b2) b2 = d;
      if (d < bestDforB[j]) {
        bestDforB[j] = d;
        bestAforB[j] = i;
      }
    }
    if (bj >= 0 && b1 < r2 * b2) bestBforA[i] = bj;
  }
  const out = [];
  for (let i = 0; i < nA; i++) {
    const j = bestBforA[i];
    if (j >= 0 && bestAforB[j] === i) out.push([i, j]);
  }
  return out;
}
var name = "builtin-sift";
var defaultRatio = 0.75;

// src/js/sfm_worker.js
self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.seed) setSeed(msg.seed);
    const onProgress = (stage, frac, message) => self.postMessage({ type: "progress", stage, frac, message });
    if (msg.type === "reconstruct") {
      const t0 = performance.now();
      const { bundle } = reconstructFromMatches(
        { feats: msg.feats, pairMatches: msg.pairMatches, K: msg.K, W: msg.W, H: msg.H },
        msg.images,
        { onProgress }
      );
      self.postMessage({ type: "done", bundle, seconds: (performance.now() - t0) / 1e3, engine: msg.engineName || "opencv" });
      return;
    }
    if (msg.type === "run") {
      const useSift = msg.engine === "sift";
      const t0 = performance.now();
      const { bundle } = await estimatePoses(msg.images, {
        hfovDeg: msg.hfovDeg ?? 60,
        threshold: msg.threshold ?? 12,
        maxFeatures: msg.maxFeatures ?? 2500,
        levels: msg.levels ?? 2,
        ratio: msg.ratio,
        featureBackend: useSift ? sift_exports : null,
        onProgress
      });
      self.postMessage({
        type: "done",
        bundle,
        seconds: (performance.now() - t0) / 1e3,
        engine: useSift ? "builtin-sift" : "builtin"
      });
      return;
    }
  } catch (err) {
    self.postMessage({ type: "error", message: err.message });
  }
};
