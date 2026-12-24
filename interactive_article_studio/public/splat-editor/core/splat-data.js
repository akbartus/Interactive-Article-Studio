/* Splat editor core: pure data functions (no DOM, no WebGL).
   Used by the main thread (core/splat-core.js), the worker (core/splat-worker.js)
   and Node tests (core/tests.js).  Exposes SplatData.

   Data model ("SoA", one entry per splat, index i):
     pos  Float32Array(3n)  centre x,y,z (file coordinates; 3DGS convention, up = -Y)
     scl  Float32Array(3n)  linear scale (sigma) per axis
     rot  Float32Array(4n)  unit quaternion w,x,y,z
     col  Uint8Array(4n)    r,g,b,a (a = opacity 0..255)
   Flags (Uint8Array n): bit0 selected, bit1 hidden, bit2 deleted.
   Matrices are Float32Array/Array(16), column-major (like WebGL / three.js). */
(function (root) {
  "use strict";

  var SH_C0 = 0.28209479177387814;
  var SEL = 1, HID = 2, DEL = 4;
  var TEX_W = 2048; // splat textures are TEX_W wide (index → x = i & 2047, y = i >> 11)
  var TEX_SHIFT = 11;

  function makeData(n) {
    return { n: n, pos: new Float32Array(3 * n), scl: new Float32Array(3 * n), rot: new Float32Array(4 * n), col: new Uint8Array(4 * n) };
  }
  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }

  /* ───────────────────────── format detection ───────────────────────── */
  function detectFormat(buf, name) {
    var u = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));
    var ext = String(name || "").toLowerCase().replace(/[?#].*$/, "").split(".").pop();
    if (u[0] === 0x70 && u[1] === 0x6c && u[2] === 0x79) return "ply"; // "ply"
    if (u[0] === 0x1f && u[1] === 0x8b) return "spz"; // gzip
    if (u[0] === 0x4e && u[1] === 0x47 && u[2] === 0x53 && u[3] === 0x50) return "spz"; // raw NGSP
    if (ext === "ksplat") return "ksplat";
    if (ext === "spz") return "spz";
    if (ext === "ply") return "ply";
    return "splat";
  }

  /* ───────────────────────── .splat (antimatter15, 32 B) ───────────────
     pos f32×3 · scale f32×3 · rgba u8×4 · rot u8×4 (w,x,y,z → q*128+128) */
  function parseSplat(buf) {
    var n = Math.floor(buf.byteLength / 32);
    if (!n) throw new Error("The .splat file is empty");
    var f = new Float32Array(buf, 0, n * 8), u = new Uint8Array(buf), d = makeData(n);
    var pos = d.pos, scl = d.scl, rot = d.rot, col = d.col;
    for (var i = 0; i < n; i++) {
      var f8 = i * 8, b = i * 32, i3 = i * 3, i4 = i * 4;
      pos[i3] = f[f8]; pos[i3 + 1] = f[f8 + 1]; pos[i3 + 2] = f[f8 + 2];
      scl[i3] = f[f8 + 3]; scl[i3 + 1] = f[f8 + 4]; scl[i3 + 2] = f[f8 + 5];
      col[i4] = u[b + 24]; col[i4 + 1] = u[b + 25]; col[i4 + 2] = u[b + 26]; col[i4 + 3] = u[b + 27];
      var w = (u[b + 28] - 128) / 128, x = (u[b + 29] - 128) / 128, y = (u[b + 30] - 128) / 128, z = (u[b + 31] - 128) / 128;
      var l = Math.sqrt(w * w + x * x + y * y + z * z);
      if (l > 1e-8) { rot[i4] = w / l; rot[i4 + 1] = x / l; rot[i4 + 2] = y / l; rot[i4 + 3] = z / l; }
      else rot[i4] = 1;
    }
    return sanitize(d);
  }

  // Drop splats with non-finite centres (keeps the rest of the code simple).
  function sanitize(d) {
    var n = d.n, pos = d.pos, bad = 0, i;
    for (i = 0; i < n; i++) {
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      if (!(x === x && y === y && z === z && Math.abs(x) < 1e30 && Math.abs(y) < 1e30 && Math.abs(z) < 1e30)) bad++;
    }
    if (!bad) return d;
    var out = makeData(n - bad), j = 0;
    for (i = 0; i < n; i++) {
      var x2 = pos[3 * i], y2 = pos[3 * i + 1], z2 = pos[3 * i + 2];
      if (!(x2 === x2 && y2 === y2 && z2 === z2 && Math.abs(x2) < 1e30 && Math.abs(y2) < 1e30 && Math.abs(z2) < 1e30)) continue;
      copySplat(d, i, out, j++);
    }
    return out;
  }
  function copySplat(a, i, b, j) {
    b.pos[3 * j] = a.pos[3 * i]; b.pos[3 * j + 1] = a.pos[3 * i + 1]; b.pos[3 * j + 2] = a.pos[3 * i + 2];
    b.scl[3 * j] = a.scl[3 * i]; b.scl[3 * j + 1] = a.scl[3 * i + 1]; b.scl[3 * j + 2] = a.scl[3 * i + 2];
    for (var k = 0; k < 4; k++) { b.rot[4 * j + k] = a.rot[4 * i + k]; b.col[4 * j + k] = a.col[4 * i + k]; }
  }

  /* ───────────────────────── .ply (3DGS and plain point clouds) ─────── */
  var PLY_TYPES = {
    char: [1, 1], int8: [1, 1], uchar: [2, 1], uint8: [2, 1], short: [3, 2], int16: [3, 2],
    ushort: [4, 2], uint16: [4, 2], int: [5, 4], int32: [5, 4], uint: [6, 4], uint32: [6, 4],
    float: [7, 4], float32: [7, 4], double: [8, 8], float64: [8, 8]
  };
  function readPlyHeader(buf) {
    var bytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 17));
    var head = "";
    for (var i = 0; i < bytes.length; i++) head += String.fromCharCode(bytes[i]);
    if (head.slice(0, 3) !== "ply") throw new Error("Not a PLY file");
    var he = head.indexOf("end_header");
    if (he < 0) throw new Error("PLY header has no end_header");
    var bodyStart = head.indexOf("\n", he) + 1;
    var format = "", elements = [], cur = null, lines = head.slice(0, he).split(/\r?\n/);
    for (var l = 0; l < lines.length; l++) {
      var t = lines[l].trim().split(/\s+/);
      if (t[0] === "format") format = t[1];
      else if (t[0] === "element") { cur = { name: t[1], count: parseInt(t[2], 10) || 0, props: [], hasList: false, stride: 0 }; elements.push(cur); }
      else if (t[0] === "property" && cur) {
        if (t[1] === "list") { cur.hasList = true; cur.props.push({ name: t[4], list: true }); }
        else {
          var ty = PLY_TYPES[t[1]];
          if (!ty) throw new Error("PLY: unknown property type " + t[1]);
          cur.props.push({ name: t[2], code: ty[0], size: ty[1], off: cur.stride });
          cur.stride += ty[1];
        }
      }
    }
    return { format: format, elements: elements, bodyStart: bodyStart };
  }
  function readNum(dv, off, code, le) {
    switch (code) {
      case 7: return dv.getFloat32(off, le);
      case 2: return dv.getUint8(off);
      case 1: return dv.getInt8(off);
      case 3: return dv.getInt16(off, le);
      case 4: return dv.getUint16(off, le);
      case 5: return dv.getInt32(off, le);
      case 6: return dv.getUint32(off, le);
      case 8: return dv.getFloat64(off, le);
    }
    return 0;
  }

  function parsePly(buf, onProgress) {
    var h = readPlyHeader(buf), V = null, vi = -1;
    for (var k = 0; k < h.elements.length; k++) if (h.elements[k].name === "vertex") { V = h.elements[k]; vi = k; break; }
    if (!V || !V.count) throw new Error("PLY has no vertices");
    if (V.hasList) throw new Error("PLY vertex element with list properties is not supported");
    if (h.elements.some(function (e) { return e.name === "chunk"; }) && V.props.some(function (p) { return p.name === "packed_position"; }))
      throw new Error("Compressed PLY (packed chunks) is not supported yet - export an uncompressed .ply or .splat");
    var P = {};
    V.props.forEach(function (p, i) { P[p.name] = i; });
    if (!("x" in P && "y" in P && "z" in P)) throw new Error("PLY vertices have no x/y/z");
    var N = V.count, nP = V.props.length;
    var gauss = ["f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"].every(function (n) { return n in P; });
    var cr = P.red, cg = P.green, cb = P.blue;
    if (cr == null) { cr = P.r; cg = P.g; cb = P.b; }
    if (cr == null) { cr = P.diffuse_red; cg = P.diffuse_green; cb = P.diffuse_blue; }
    var ca = P.alpha;
    var hasRGB = cr != null && cg != null && cb != null;
    var hasDC = "f_dc_0" in P && "f_dc_1" in P && "f_dc_2" in P;

    // Read the wanted columns into a Float32 table (N × wanted) – not all properties.
    var want = gauss ? ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"] : ["x", "y", "z"];
    var colIdx = want.map(function (n) { return P[n]; });
    if (!gauss) {
      if (hasRGB) colIdx.push(cr, cg, cb); else if (hasDC) colIdx.push(P.f_dc_0, P.f_dc_1, P.f_dc_2);
      if (ca != null) colIdx.push(ca); else if ("opacity" in P) colIdx.push(P.opacity);
    }
    var W = colIdx.length, tab = new Float32Array(N * W);
    if (h.format === "ascii") {
      var bytes = new Uint8Array(buf, h.bodyStart), text = "";
      var CH = 1 << 16;
      for (var o = 0; o < bytes.length; o += CH) text += String.fromCharCode.apply(null, bytes.subarray(o, Math.min(bytes.length, o + CH)));
      var rows = text.split(/\r?\n/), r = 0;
      for (var e = 0; e < vi; e++) r += h.elements[e].count;
      for (var i = 0; i < N; i++, r++) {
        var row = (rows[r] || "").trim().split(/\s+/);
        for (var j = 0; j < W; j++) tab[i * W + j] = parseFloat(row[colIdx[j]]);
      }
    } else if (h.format === "binary_little_endian" || h.format === "binary_big_endian") {
      var le = h.format === "binary_little_endian", off = h.bodyStart;
      for (var e2 = 0; e2 < vi; e2++) {
        if (h.elements[e2].hasList) throw new Error("PLY: list element before vertices is not supported");
        off += h.elements[e2].count * h.elements[e2].stride;
      }
      if (off + N * V.stride > buf.byteLength) throw new Error("PLY file is truncated");
      var dv = new DataView(buf), stride = V.stride;
      var offs = colIdx.map(function (c) { return V.props[c].off; }), codes = colIdx.map(function (c) { return V.props[c].code; });
      var allF32 = le && codes.every(function (c) { return c === 7; });
      var step = Math.max(1, Math.floor(N / 20));
      for (var i2 = 0; i2 < N; i2++) {
        var base = off + i2 * stride, t = i2 * W;
        if (allF32) for (var j2 = 0; j2 < W; j2++) tab[t + j2] = dv.getFloat32(base + offs[j2], true);
        else for (var j3 = 0; j3 < W; j3++) tab[t + j3] = readNum(dv, base + offs[j3], codes[j3], le);
        if (onProgress && i2 % step === 0) onProgress(i2 / N);
      }
    } else throw new Error("PLY format " + h.format + " is not supported");

    var d = makeData(N), pos = d.pos, scl = d.scl, rot = d.rot, col = d.col, q;
    if (gauss) {
      for (q = 0; q < N; q++) {
        var s = q * W, q3 = q * 3, q4 = q * 4;
        pos[q3] = tab[s]; pos[q3 + 1] = tab[s + 1]; pos[q3 + 2] = tab[s + 2];
        col[q4] = clamp255((0.5 + SH_C0 * tab[s + 3]) * 255);
        col[q4 + 1] = clamp255((0.5 + SH_C0 * tab[s + 4]) * 255);
        col[q4 + 2] = clamp255((0.5 + SH_C0 * tab[s + 5]) * 255);
        col[q4 + 3] = clamp255(255 / (1 + Math.exp(-tab[s + 6])));
        scl[q3] = Math.exp(tab[s + 7]); scl[q3 + 1] = Math.exp(tab[s + 8]); scl[q3 + 2] = Math.exp(tab[s + 9]);
        var qw = tab[s + 10], qx = tab[s + 11], qy = tab[s + 12], qz = tab[s + 13];
        var ql = Math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz);
        if (ql > 1e-12) { rot[q4] = qw / ql; rot[q4 + 1] = qx / ql; rot[q4 + 2] = qy / ql; rot[q4 + 3] = qz / ql; } else rot[q4] = 1;
      }
      d.pointCloud = false;
      return sanitize(d);
    }
    // Plain point cloud: round splats sized from the average surface spacing (as ias-websplat.js).
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (q = 0; q < N; q++) for (var a = 0; a < 3; a++) {
      var v = tab[q * W + a];
      if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v;
    }
    var dx = mx[0] - mn[0], dy = mx[1] - mn[1], dz = mx[2] - mn[2];
    var area = 2 * (dx * dy + dy * dz + dx * dz);
    var rad = area > 0 ? 0.6 * Math.sqrt(area / N) : Math.max(dx, dy, dz, 1) / Math.cbrt(N);
    if (!(rad > 0) || !isFinite(rad)) rad = 0.01;
    var cS = 1;
    if (hasRGB && V.props[cr].code >= 7) cS = 255;
    var colMode = hasRGB ? 1 : hasDC ? 2 : 0, aMode = ca != null ? 1 : "opacity" in P ? 2 : 0;
    var aS = ca != null && V.props[ca].code >= 7 ? 255 : 1;
    for (q = 0; q < N; q++) {
      var s2 = q * W, p3 = q * 3, p4 = q * 4;
      pos[p3] = tab[s2]; pos[p3 + 1] = tab[s2 + 1]; pos[p3 + 2] = tab[s2 + 2];
      scl[p3] = scl[p3 + 1] = scl[p3 + 2] = rad;
      rot[p4] = 1;
      if (colMode === 1) { col[p4] = clamp255(tab[s2 + 3] * cS); col[p4 + 1] = clamp255(tab[s2 + 4] * cS); col[p4 + 2] = clamp255(tab[s2 + 5] * cS); }
      else if (colMode === 2) { col[p4] = clamp255((0.5 + SH_C0 * tab[s2 + 3]) * 255); col[p4 + 1] = clamp255((0.5 + SH_C0 * tab[s2 + 4]) * 255); col[p4 + 2] = clamp255((0.5 + SH_C0 * tab[s2 + 5]) * 255); }
      else { col[p4] = col[p4 + 1] = col[p4 + 2] = 200; }
      var ai = s2 + (colMode ? 6 : 3);
      col[p4 + 3] = aMode === 1 ? clamp255(tab[ai] * aS) : aMode === 2 ? clamp255(255 / (1 + Math.exp(-tab[ai]))) : 255;
    }
    d.pointCloud = true;
    return sanitize(d);
  }

  /* ───────────────────────── .spz (Niantic, gzip) ─────────────────────
     Needs the decompressed bytes (see gunzip in the worker / tests).
     SPZ stores RUB (OpenGL) axes; 3DGS .ply/.splat use RDF, so y and z are flipped. */
  function parseSpzRaw(buf) {
    var dv = new DataView(buf), u = new Uint8Array(buf);
    if (dv.getUint32(0, true) !== 0x5053474e) throw new Error("Not an SPZ file");
    var version = dv.getUint32(4, true), N = dv.getUint32(8, true), shDeg = u[12], fb = u[13];
    if (version < 1 || version > 3) throw new Error("SPZ version " + version + " is not supported");
    var o = 16, d = makeData(N), pos = d.pos, scl = d.scl, rot = d.rot, col = d.col, i;
    var fs = 1 / (1 << fb);
    if (version === 1) {
      // float16 positions
      for (i = 0; i < N * 3; i++) pos[i] = half2float(dv.getUint16(o + i * 2, true));
      o += N * 6;
    } else {
      for (i = 0; i < N * 3; i++) {
        var b0 = u[o + i * 3], b1 = u[o + i * 3 + 1], b2 = u[o + i * 3 + 2];
        var v = b0 | (b1 << 8) | (b2 << 16);
        if (v & 0x800000) v |= 0xff000000;
        pos[i] = (v | 0) * fs;
      }
      o += N * 9;
    }
    for (i = 0; i < N; i++) col[i * 4 + 3] = u[o + i];
    o += N;
    for (i = 0; i < N; i++) for (var c = 0; c < 3; c++) {
      var fdc = (u[o + i * 3 + c] / 255 - 0.5) / 0.15;
      col[i * 4 + c] = clamp255((0.5 + SH_C0 * fdc) * 255);
    }
    o += N * 3;
    for (i = 0; i < N * 3; i++) scl[i] = Math.exp(u[o + i] / 16 - 10);
    o += N * 3;
    var qx, qy, qz, qw;
    for (i = 0; i < N; i++) {
      if (version === 3) {
        var comp = (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24)) >>> 0;
        o += 4;
        var big = comp >>> 30, qq = [0, 0, 0, 0], sum = 0, MASK = 511;
        for (var k = 3; k >= 0; k--) {
          if (k === big) continue;
          var mag = comp & MASK, neg = (comp >>> 9) & 1;
          comp = comp >>> 10;
          var val = Math.SQRT1_2 * mag / MASK;
          qq[k] = neg ? -val : val;
          sum += qq[k] * qq[k];
        }
        qq[big] = Math.sqrt(Math.max(0, 1 - sum));
        qx = qq[0]; qy = qq[1]; qz = qq[2]; qw = qq[3];
      } else {
        qx = u[o] / 127.5 - 1; qy = u[o + 1] / 127.5 - 1; qz = u[o + 2] / 127.5 - 1;
        o += 3;
        qw = Math.sqrt(Math.max(0, 1 - qx * qx - qy * qy - qz * qz));
      }
      // RUB → RDF: rotate 180° about X: p' = (x,-y,-z), q' = (1,0,0,0)(x-axis) ⊗ q
      pos[i * 3 + 1] = -pos[i * 3 + 1]; pos[i * 3 + 2] = -pos[i * 3 + 2];
      var w2 = -qx, x2 = qw, y2 = -qz, z2 = qy;
      var l = Math.sqrt(w2 * w2 + x2 * x2 + y2 * y2 + z2 * z2) || 1;
      rot[i * 4] = w2 / l; rot[i * 4 + 1] = x2 / l; rot[i * 4 + 2] = y2 / l; rot[i * 4 + 3] = z2 / l;
    }
    d.shDegree = shDeg;
    return sanitize(d);
  }
  function half2float(h) {
    var s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
    if (e === 31) return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  }

  /* ───────────────────────── bounds ───────────────────────── */
  // AABB of non-deleted splats (flags optional), optionally transformed by matrix m.
  function computeBounds(d, flags, m, skipMask) {
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], pos = d.pos, n = d.n;
    var mask = skipMask == null ? DEL : skipMask, cnt = 0;
    for (var i = 0; i < n; i++) {
      if (flags && (flags[i] & mask)) continue;
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      if (m) {
        var X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
        x = X; y = Y; z = Z;
      }
      if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x;
      if (y < mn[1]) mn[1] = y; if (y > mx[1]) mx[1] = y;
      if (z < mn[2]) mn[2] = z; if (z > mx[2]) mx[2] = z;
      cnt++;
    }
    if (!cnt) return { min: [0, 0, 0], max: [0, 0, 0], count: 0 };
    return { min: mn, max: mx, count: cnt };
  }
  // Bounds ignoring outliers: per-axis percentiles over a sample (for framing / auto radii).
  function robustBounds(d, flags, m, lo, hi, skipMask) {
    lo = lo == null ? 0.02 : lo; hi = hi == null ? 0.98 : hi;
    var mask = skipMask == null ? DEL : skipMask;
    var n = d.n, pos = d.pos, S = Math.min(n, 60000), step = n / S;
    var xs = new Float32Array(S), ys = new Float32Array(S), zs = new Float32Array(S), c = 0;
    for (var s = 0; s < S; s++) {
      var i = Math.floor(s * step);
      if (flags && (flags[i] & mask)) continue;
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      if (m) {
        var X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
        x = X; y = Y; z = Z;
      }
      xs[c] = x; ys[c] = y; zs[c] = z; c++;
    }
    if (!c) return computeBounds(d, flags, m, mask);
    xs = xs.subarray(0, c).sort(); ys = ys.subarray(0, c).sort(); zs = zs.subarray(0, c).sort();
    var a = Math.floor(lo * (c - 1)), b = Math.ceil(hi * (c - 1));
    return { min: [xs[a], ys[a], zs[a]], max: [xs[b], ys[b], zs[b]], count: c };
  }

  /* ───────────────────────── GPU packing ─────────────────────────
     outA (Float32, 4 per splat): x, y, z, covScale
     outB (Uint32, 4 per splat):  3 × (2 int16 covariance entries · covScale) + rgba8
     covariance Σ = R S² Rᵀ, entries [00,01,02,11,12,22] normalised by their max |value|. */
  function packRange(d, i0, i1, outA, outB) {
    var pos = d.pos, scl = d.scl, rot = d.rot, col = d.col;
    var i16 = new Int16Array(outB.buffer, outB.byteOffset, outB.length * 2);
    var u8 = new Uint8Array(outB.buffer, outB.byteOffset, outB.length * 4);
    for (var i = i0; i < i1; i++) {
      var j = i - i0, i3 = i * 3, i4 = i * 4;
      var w = rot[i4], x = rot[i4 + 1], y = rot[i4 + 2], z = rot[i4 + 3];
      var sx = scl[i3], sy = scl[i3 + 1], sz = scl[i3 + 2];
      var r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - w * z), r02 = 2 * (x * z + w * y);
      var r10 = 2 * (x * y + w * z), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - w * x);
      var r20 = 2 * (x * z - w * y), r21 = 2 * (y * z + w * x), r22 = 1 - 2 * (x * x + y * y);
      var a = sx * sx, b = sy * sy, c = sz * sz;
      var c00 = r00 * r00 * a + r01 * r01 * b + r02 * r02 * c;
      var c01 = r00 * r10 * a + r01 * r11 * b + r02 * r12 * c;
      var c02 = r00 * r20 * a + r01 * r21 * b + r02 * r22 * c;
      var c11 = r10 * r10 * a + r11 * r11 * b + r12 * r12 * c;
      var c12 = r10 * r20 * a + r11 * r21 * b + r12 * r22 * c;
      var c22 = r20 * r20 * a + r21 * r21 * b + r22 * r22 * c;
      var mv = Math.max(Math.abs(c00), Math.abs(c01), Math.abs(c02), Math.abs(c11), Math.abs(c12), Math.abs(c22));
      if (!(mv > 0) || !isFinite(mv)) mv = 1e-12;
      var j4 = j * 4, f = 32767 / mv;
      outA[j4] = pos[i3]; outA[j4 + 1] = pos[i3 + 1]; outA[j4 + 2] = pos[i3 + 2]; outA[j4 + 3] = mv / 32767;
      var k = j * 8;
      i16[k] = c00 * f; i16[k + 1] = c01 * f; i16[k + 2] = c02 * f; i16[k + 3] = c11 * f; i16[k + 4] = c12 * f; i16[k + 5] = c22 * f;
      var b16 = j * 16;
      u8[b16 + 12] = col[i4]; u8[b16 + 13] = col[i4 + 1]; u8[b16 + 14] = col[i4 + 2]; u8[b16 + 15] = col[i4 + 3];
    }
  }

  /* ───────────────────────── matrices / quaternions ───────────────────────── */
  function mat4Identity(o) { o = o || new Float32Array(16); for (var i = 0; i < 16; i++) o[i] = (i % 5 === 0) ? 1 : 0; return o; }
  function mat4Mul(a, b, o) { // o = a * b
    o = o || new Float32Array(16);
    var r = new Float64Array(16);
    for (var c = 0; c < 4; c++) for (var rr = 0; rr < 4; rr++) {
      r[c * 4 + rr] = a[rr] * b[c * 4] + a[4 + rr] * b[c * 4 + 1] + a[8 + rr] * b[c * 4 + 2] + a[12 + rr] * b[c * 4 + 3];
    }
    for (var i = 0; i < 16; i++) o[i] = r[i];
    return o;
  }
  function mat4Invert(m, o) {
    o = o || new Float32Array(16);
    var a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    var a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    var b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    var b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return mat4Identity(o);
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  }
  function mat4IsIdentity(m) { for (var i = 0; i < 16; i++) if (Math.abs(m[i] - ((i % 5 === 0) ? 1 : 0)) > 1e-7) return false; return true; }
  function transformPoint(m, p) {
    var x = p[0], y = p[1], z = p[2];
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  }
  // Quaternion (w,x,y,z) from Euler degrees, order XYZ (like three.js: R = Rx·Ry·Rz).
  function quatFromEulerDeg(e) {
    var hx = (e[0] || 0) * Math.PI / 360, hy = (e[1] || 0) * Math.PI / 360, hz = (e[2] || 0) * Math.PI / 360;
    var c1 = Math.cos(hx), c2 = Math.cos(hy), c3 = Math.cos(hz), s1 = Math.sin(hx), s2 = Math.sin(hy), s3 = Math.sin(hz);
    return [c1 * c2 * c3 - s1 * s2 * s3, s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3];
  }
  function mat3FromQuat(q, o) { // row-major 3×3 into o[9]
    var w = q[0], x = q[1], y = q[2], z = q[3];
    o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y - w * z); o[2] = 2 * (x * z + w * y);
    o[3] = 2 * (x * y + w * z); o[4] = 1 - 2 * (x * x + z * z); o[5] = 2 * (y * z - w * x);
    o[6] = 2 * (x * z - w * y); o[7] = 2 * (y * z + w * x); o[8] = 1 - 2 * (x * x + y * y);
    return o;
  }
  // Rotation matrix (row-major 3×3) → quaternion (w,x,y,z)
  function quatFromMat3(m, o) {
    o = o || [1, 0, 0, 0];
    var tr = m[0] + m[4] + m[8], s;
    if (tr > 0) { s = 0.5 / Math.sqrt(tr + 1); o[0] = 0.25 / s; o[1] = (m[7] - m[5]) * s; o[2] = (m[2] - m[6]) * s; o[3] = (m[3] - m[1]) * s; }
    else if (m[0] > m[4] && m[0] > m[8]) { s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); o[0] = (m[7] - m[5]) / s; o[1] = 0.25 * s; o[2] = (m[1] + m[3]) / s; o[3] = (m[2] + m[6]) / s; }
    else if (m[4] > m[8]) { s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); o[0] = (m[2] - m[6]) / s; o[1] = (m[1] + m[3]) / s; o[2] = 0.25 * s; o[3] = (m[5] + m[7]) / s; }
    else { s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); o[0] = (m[3] - m[1]) / s; o[1] = (m[2] + m[6]) / s; o[2] = (m[5] + m[7]) / s; o[3] = 0.25 * s; }
    var l = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2] + o[3] * o[3]) || 1;
    o[0] /= l; o[1] /= l; o[2] /= l; o[3] /= l;
    return o;
  }
  // T · P · R · S · P⁻¹  (rotation in degrees XYZ, scale number or [x,y,z], pivot optional)
  function mat4FromTRS(t, rDeg, s, pivot) {
    t = t || [0, 0, 0]; rDeg = rDeg || [0, 0, 0];
    if (s == null) s = 1;
    var sx = typeof s === "number" ? s : s[0], sy = typeof s === "number" ? s : s[1], sz = typeof s === "number" ? s : s[2];
    var R = mat3FromQuat(quatFromEulerDeg(rDeg), new Array(9));
    var m = new Float32Array(16);
    m[0] = R[0] * sx; m[1] = R[3] * sx; m[2] = R[6] * sx;
    m[4] = R[1] * sy; m[5] = R[4] * sy; m[6] = R[7] * sy;
    m[8] = R[2] * sz; m[9] = R[5] * sz; m[10] = R[8] * sz;
    m[15] = 1;
    var p = pivot || [0, 0, 0];
    // translation = t + p − A·p
    m[12] = t[0] + p[0] - (m[0] * p[0] + m[4] * p[1] + m[8] * p[2]);
    m[13] = t[1] + p[1] - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2]);
    m[14] = t[2] + p[2] - (m[2] * p[0] + m[6] * p[1] + m[10] * p[2]);
    return m;
  }
  // Decompose (no shear assumed): { position, rotation (deg XYZ), scale [x,y,z] } for pivot 0.
  function mat4Decompose(m) {
    var sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
    var det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
    if (det < 0) sx = -sx;
    var r00 = m[0] / sx, r10 = m[1] / sx, r20 = m[2] / sx, r01 = m[4] / sy, r11 = m[5] / sy, r21 = m[6] / sy, r02 = m[8] / sz, r12 = m[9] / sz, r22 = m[10] / sz;
    // three.js XYZ: y = asin(r02)
    var ry = Math.asin(Math.max(-1, Math.min(1, r02))), rx, rz;
    if (Math.abs(r02) < 0.9999999) { rx = Math.atan2(-r12, r22); rz = Math.atan2(-r01, r00); }
    else { rx = Math.atan2(r21, r11); rz = 0; }
    var D = 180 / Math.PI;
    return { position: [m[12], m[13], m[14]], rotation: [rx * D, ry * D, rz * D], scale: [sx, sy, sz] };
  }

  // Symmetric 3×3 eigen decomposition (Jacobi). a: [a00,a01,a02,a11,a12,a22]; V row-major columns = eigenvectors.
  function eigSym3(a, V, L) {
    var A = [[a[0], a[1], a[2]], [a[1], a[3], a[4]], [a[2], a[4], a[5]]];
    V[0] = 1; V[1] = 0; V[2] = 0; V[3] = 0; V[4] = 1; V[5] = 0; V[6] = 0; V[7] = 0; V[8] = 1;
    for (var sweep = 0; sweep < 24; sweep++) {
      var off = Math.abs(A[0][1]) + Math.abs(A[0][2]) + Math.abs(A[1][2]);
      var scale = Math.abs(A[0][0]) + Math.abs(A[1][1]) + Math.abs(A[2][2]);
      if (off <= 1e-12 * scale || off === 0) break;
      for (var p = 0; p < 2; p++) for (var q = p + 1; q < 3; q++) {
        var apq = A[p][q];
        if (Math.abs(apq) < 1e-300) continue;
        var theta = (A[q][q] - A[p][p]) / (2 * apq);
        var t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        var c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (var k = 0; k < 3; k++) { // A = Jᵀ A J
          var akp = A[k][p], akq = A[k][q];
          A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq;
        }
        for (var k2 = 0; k2 < 3; k2++) {
          var apk = A[p][k2], aqk = A[q][k2];
          A[p][k2] = c * apk - s * aqk; A[q][k2] = s * apk + c * aqk;
        }
        for (var k3 = 0; k3 < 3; k3++) {
          var vkp = V[k3 * 3 + p], vkq = V[k3 * 3 + q];
          V[k3 * 3 + p] = c * vkp - s * vkq; V[k3 * 3 + q] = s * vkp + c * vkq;
        }
      }
    }
    L[0] = A[0][0]; L[1] = A[1][1]; L[2] = A[2][2];
  }

  /* Apply a (local-space) 4×4 matrix to splats idx (Uint32Array) or all (idx null).
     Similarity transforms (rotation + uniform scale) are exact; others go through
     covariance eigen-decomposition (Σ' = A Σ Aᵀ). */
  function applyTransform(d, idx, m) {
    var pos = d.pos, scl = d.scl, rot = d.rot;
    var A = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; // row-major
    var c0 = Math.hypot(A[0], A[3], A[6]), c1 = Math.hypot(A[1], A[4], A[7]), c2 = Math.hypot(A[2], A[5], A[8]);
    var det = A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
    var d01 = (A[0] * A[1] + A[3] * A[4] + A[6] * A[7]) / (c0 * c1), d02 = (A[0] * A[2] + A[3] * A[5] + A[6] * A[8]) / (c0 * c2), d12 = (A[1] * A[2] + A[4] * A[5] + A[7] * A[8]) / (c1 * c2);
    var similar = det > 0 && Math.abs(d01) < 1e-5 && Math.abs(d02) < 1e-5 && Math.abs(d12) < 1e-5 && Math.abs(c0 - c1) < 1e-5 * c0 && Math.abs(c0 - c2) < 1e-5 * c0;
    var n = idx ? idx.length : d.n, k, i;
    var tx = m[12], ty = m[13], tz = m[14];
    if (similar) {
      var s = c0, Rm = A.map(function (v) { return v / s; }), rq = quatFromMat3(Rm);
      var rw = rq[0], rx = rq[1], ry = rq[2], rz = rq[3];
      for (k = 0; k < n; k++) {
        i = idx ? idx[k] : k;
        var i3 = i * 3, i4 = i * 4, x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
        pos[i3] = A[0] * x + A[1] * y + A[2] * z + tx; pos[i3 + 1] = A[3] * x + A[4] * y + A[5] * z + ty; pos[i3 + 2] = A[6] * x + A[7] * y + A[8] * z + tz;
        scl[i3] *= s; scl[i3 + 1] *= s; scl[i3 + 2] *= s;
        var qw = rot[i4], qx = rot[i4 + 1], qy = rot[i4 + 2], qz = rot[i4 + 3];
        var nw = rw * qw - rx * qx - ry * qy - rz * qz, nx = rw * qx + rx * qw + ry * qz - rz * qy;
        var ny = rw * qy - rx * qz + ry * qw + rz * qx, nz = rw * qz + rx * qy - ry * qx + rz * qw;
        var l = Math.sqrt(nw * nw + nx * nx + ny * ny + nz * nz) || 1;
        rot[i4] = nw / l; rot[i4 + 1] = nx / l; rot[i4 + 2] = ny / l; rot[i4 + 3] = nz / l;
      }
      return;
    }
    var R = new Array(9), V = new Array(9), L = new Array(3), q = [1, 0, 0, 0], S = new Array(6), T = new Array(9);
    for (k = 0; k < n; k++) {
      i = idx ? idx[k] : k;
      var j3 = i * 3, j4 = i * 4, px = pos[j3], py = pos[j3 + 1], pz = pos[j3 + 2];
      pos[j3] = A[0] * px + A[1] * py + A[2] * pz + tx; pos[j3 + 1] = A[3] * px + A[4] * py + A[5] * pz + ty; pos[j3 + 2] = A[6] * px + A[7] * py + A[8] * pz + tz;
      q[0] = rot[j4]; q[1] = rot[j4 + 1]; q[2] = rot[j4 + 2]; q[3] = rot[j4 + 3];
      mat3FromQuat(q, R);
      // T = A · R · diag(s)  →  Σ' = T Tᵀ
      var sa = scl[j3], sb = scl[j3 + 1], sc = scl[j3 + 2];
      for (var r = 0; r < 3; r++) {
        var a0 = A[r * 3], a1 = A[r * 3 + 1], a2 = A[r * 3 + 2];
        T[r * 3] = (a0 * R[0] + a1 * R[3] + a2 * R[6]) * sa;
        T[r * 3 + 1] = (a0 * R[1] + a1 * R[4] + a2 * R[7]) * sb;
        T[r * 3 + 2] = (a0 * R[2] + a1 * R[5] + a2 * R[8]) * sc;
      }
      S[0] = T[0] * T[0] + T[1] * T[1] + T[2] * T[2]; S[1] = T[0] * T[3] + T[1] * T[4] + T[2] * T[5]; S[2] = T[0] * T[6] + T[1] * T[7] + T[2] * T[8];
      S[3] = T[3] * T[3] + T[4] * T[4] + T[5] * T[5]; S[4] = T[3] * T[6] + T[4] * T[7] + T[5] * T[8]; S[5] = T[6] * T[6] + T[7] * T[7] + T[8] * T[8];
      eigSym3(S, V, L);
      var dv = V[0] * (V[4] * V[8] - V[5] * V[7]) - V[1] * (V[3] * V[8] - V[5] * V[6]) + V[2] * (V[3] * V[7] - V[4] * V[6]);
      if (dv < 0) { V[2] = -V[2]; V[5] = -V[5]; V[8] = -V[8]; }
      quatFromMat3(V, q);
      rot[j4] = q[0]; rot[j4 + 1] = q[1]; rot[j4 + 2] = q[2]; rot[j4 + 3] = q[3];
      scl[j3] = Math.sqrt(Math.max(L[0], 1e-24)); scl[j3 + 1] = Math.sqrt(Math.max(L[1], 1e-24)); scl[j3 + 2] = Math.sqrt(Math.max(L[2], 1e-24));
    }
  }

  /* ───────────────────────── colour adjust ─────────────────────────
     brightness −1..1 (added), contrast −1..1 (around mid grey), saturation −1..1,
     hue degrees, tint "#rrggbb" (multiplies; white = none), opacity multiplier (1 = none).
     All are affine in RGB → one 3×4 matrix (same maths in the preview shader). */
  function colorMatrix(p) {
    p = p || {};
    var M = [1, 0, 0, 0, 1, 0, 0, 0, 1], off = [0, 0, 0];
    function mul(B, bo) { // new = B·(M x + off) + bo
      var R = new Array(9), o = [0, 0, 0];
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) R[r * 3 + c] = B[r * 3] * M[c] + B[r * 3 + 1] * M[3 + c] + B[r * 3 + 2] * M[6 + c];
        o[r] = B[r * 3] * off[0] + B[r * 3 + 1] * off[1] + B[r * 3 + 2] * off[2] + bo[r];
      }
      M = R; off = o;
    }
    var hue = +p.hue || 0;
    if (hue) {
      var a = hue * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), k = 1 / 3, sq = Math.sqrt(1 / 3);
      mul([cs + (1 - cs) * k, k * (1 - cs) - sq * sn, k * (1 - cs) + sq * sn,
        k * (1 - cs) + sq * sn, cs + k * (1 - cs), k * (1 - cs) - sq * sn,
        k * (1 - cs) - sq * sn, k * (1 - cs) + sq * sn, cs + k * (1 - cs)], [0, 0, 0]);
    }
    var sat = +p.saturation || 0;
    if (sat) {
      var t = 1 + sat, lr = 0.2126 * (1 - t), lg = 0.7152 * (1 - t), lb = 0.0722 * (1 - t);
      mul([lr + t, lg, lb, lr, lg + t, lb, lr, lg, lb + t], [0, 0, 0]);
    }
    var con = +p.contrast || 0;
    if (con) { var f = 1 + con; mul([f, 0, 0, 0, f, 0, 0, 0, f], [0.5 * (1 - f), 0.5 * (1 - f), 0.5 * (1 - f)]); }
    var br = +p.brightness || 0;
    if (br) mul([1, 0, 0, 0, 1, 0, 0, 0, 1], [br, br, br]);
    if (p.tint && /^#?[0-9a-f]{6}$/i.test(p.tint)) {
      var h = parseInt(String(p.tint).replace("#", ""), 16);
      var tr = ((h >> 16) & 255) / 255, tg = ((h >> 8) & 255) / 255, tb = (h & 255) / 255;
      mul([tr, 0, 0, 0, tg, 0, 0, 0, tb], [0, 0, 0]);
    }
    var op = p.opacity == null ? 1 : +p.opacity;
    return { m: M, off: off, alpha: op };
  }
  function applyColor(col, idx, n, cm) {
    var M = cm.m, o = cm.off, al = cm.alpha;
    var cnt = idx ? idx.length : n;
    for (var k = 0; k < cnt; k++) {
      var i = idx ? idx[k] : k, i4 = i * 4;
      var r = col[i4] / 255, g = col[i4 + 1] / 255, b = col[i4 + 2] / 255;
      col[i4] = clamp255((M[0] * r + M[1] * g + M[2] * b + o[0]) * 255);
      col[i4 + 1] = clamp255((M[3] * r + M[4] * g + M[5] * b + o[1]) * 255);
      col[i4 + 2] = clamp255((M[6] * r + M[7] * g + M[8] * b + o[2]) * 255);
      if (al !== 1) col[i4 + 3] = clamp255(col[i4 + 3] * al);
    }
  }

  /* ───────────────────────── sorting helper ─────────────────────────
     Order of indices by non-negative float key, descending (radix sort on the float bits). */
  function sortByKeyDesc(keys, idx) {
    var n = idx.length, kb = new Uint32Array(n), tmpI = new Uint32Array(n), tmpK = new Uint32Array(n);
    var f = new Float32Array(1), fu = new Uint32Array(f.buffer);
    for (var i = 0; i < n; i++) {
      var v = keys[i];
      f[0] = v > 0 && v < Infinity ? v : 0;
      kb[i] = fu[0];
    }
    var cnt = new Uint32Array(65536), srcK = kb, srcI = idx, dstK = tmpK, dstI = tmpI;
    for (var pass = 0; pass < 2; pass++) {
      var sh = pass * 16;
      cnt.fill(0);
      for (i = 0; i < n; i++) cnt[(srcK[i] >>> sh) & 65535]++;
      // descending: high buckets first
      var sum = 0;
      for (var b = 65535; b >= 0; b--) { var c = cnt[b]; cnt[b] = sum; sum += c; }
      for (i = 0; i < n; i++) { var bk = (srcK[i] >>> sh) & 65535, p = cnt[bk]++; dstK[p] = srcK[i]; dstI[p] = srcI[i]; }
      var t1 = srcK; srcK = dstK; dstK = t1; var t2 = srcI; srcI = dstI; dstI = t2;
    }
    return srcI; // after 2 passes the result is back in a fresh array (tmp or idx)
  }

  /* ───────────────────────── export ───────────────────────── */
  // Collect the splats to export: not deleted, scene transform m baked in (copy).
  function exportData(d, flags, m) {
    var keep = 0, i;
    for (i = 0; i < d.n; i++) if (!(flags && (flags[i] & DEL))) keep++;
    var out = makeData(keep), j = 0;
    for (i = 0; i < d.n; i++) { if (flags && (flags[i] & DEL)) continue; copySplat(d, i, out, j++); }
    if (m && !mat4IsIdentity(m)) applyTransform(out, null, m);
    return out;
  }
  function encodeSplat(e) {
    var n = e.n, keys = new Float32Array(n), idx = new Uint32Array(n), i;
    for (i = 0; i < n; i++) {
      idx[i] = i;
      keys[i] = e.scl[3 * i] * e.scl[3 * i + 1] * e.scl[3 * i + 2] * (e.col[4 * i + 3] / 255);
    }
    var order = sortByKeyDesc(keys, idx);
    var buf = new ArrayBuffer(n * 32), f = new Float32Array(buf), u = new Uint8Array(buf);
    for (var k = 0; k < n; k++) {
      i = order[k];
      var f8 = k * 8, b = k * 32, i3 = i * 3, i4 = i * 4;
      f[f8] = e.pos[i3]; f[f8 + 1] = e.pos[i3 + 1]; f[f8 + 2] = e.pos[i3 + 2];
      f[f8 + 3] = e.scl[i3]; f[f8 + 4] = e.scl[i3 + 1]; f[f8 + 5] = e.scl[i3 + 2];
      u[b + 24] = e.col[i4]; u[b + 25] = e.col[i4 + 1]; u[b + 26] = e.col[i4 + 2]; u[b + 27] = e.col[i4 + 3];
      var qw = e.rot[i4], qx = e.rot[i4 + 1], qy = e.rot[i4 + 2], qz = e.rot[i4 + 3];
      if (qw < 0) { qw = -qw; qx = -qx; qy = -qy; qz = -qz; }
      u[b + 28] = clamp255(qw * 128 + 128); u[b + 29] = clamp255(qx * 128 + 128); u[b + 30] = clamp255(qy * 128 + 128); u[b + 31] = clamp255(qz * 128 + 128);
    }
    return buf;
  }
  var PLY_PROPS = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"];
  function encodePly(e) {
    var n = e.n, head = "ply\nformat binary_little_endian 1.0\ncomment Interactive Article Studio splat editor\nelement vertex " + n + "\n";
    PLY_PROPS.forEach(function (p) { head += "property float " + p + "\n"; });
    head += "end_header\n";
    var hb = new Uint8Array(head.length);
    for (var c = 0; c < head.length; c++) hb[c] = head.charCodeAt(c);
    var stride = PLY_PROPS.length * 4, buf = new ArrayBuffer(hb.length + n * stride);
    new Uint8Array(buf).set(hb);
    var dv = new DataView(buf), o = hb.length;
    for (var i = 0; i < n; i++, o += stride) {
      var i3 = i * 3, i4 = i * 4;
      var a = Math.min(Math.max(e.col[i4 + 3] / 255, 0.5 / 255), 254.5 / 255);
      var vals = [e.pos[i3], e.pos[i3 + 1], e.pos[i3 + 2],
        (e.col[i4] / 255 - 0.5) / SH_C0, (e.col[i4 + 1] / 255 - 0.5) / SH_C0, (e.col[i4 + 2] / 255 - 0.5) / SH_C0,
        Math.log(a / (1 - a)),
        Math.log(Math.max(e.scl[i3], 1e-30)), Math.log(Math.max(e.scl[i3 + 1], 1e-30)), Math.log(Math.max(e.scl[i3 + 2], 1e-30)),
        e.rot[i4], e.rot[i4 + 1], e.rot[i4 + 2], e.rot[i4 + 3]];
      for (var k = 0; k < 14; k++) dv.setFloat32(o + k * 4, vals[k], true);
    }
    return buf;
  }

  /* ───────────────────────── selection maths ─────────────────────────
     Camera "view" matrix V is OpenCV style (x right, y down, z forward), local → camera.
     Screen (CSS px): sx = cx + fx·x/z, sy = cy + fy·y/z. */
  function projectAll(pos, n, V, fx, fy, cx, cy, out, near) {
    near = near || 1e-4;
    for (var i = 0; i < n; i++) {
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      var Z = V[2] * x + V[6] * y + V[10] * z + V[14];
      if (Z <= near) { out[2 * i] = NaN; out[2 * i + 1] = NaN; continue; }
      var X = V[0] * x + V[4] * y + V[8] * z + V[12], Y = V[1] * x + V[5] * y + V[9] * z + V[13];
      out[2 * i] = cx + fx * X / Z; out[2 * i + 1] = cy + fy * Y / Z;
    }
  }
  function growable(n) { return { a: new Uint32Array(Math.max(1024, n)), len: 0 }; }
  function push(g, v) {
    if (g.len === g.a.length) { var b = new Uint32Array(g.a.length * 2); b.set(g.a); g.a = b; }
    g.a[g.len++] = v;
  }
  function finish(g) { return g.a.slice(0, g.len); }
  function hitsRect(proj, n, x0, y0, x1, y1) {
    var ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1), g = growable(n >> 4);
    for (var i = 0; i < n; i++) { var x = proj[2 * i], y = proj[2 * i + 1]; if (x >= ax && x <= bx && y >= ay && y <= by) push(g, i); }
    return finish(g);
  }
  function hitsCircle(proj, n, cx, cy, r) {
    var r2 = r * r, g = growable(1024);
    var ax = cx - r, bx = cx + r, ay = cy - r, by = cy + r;
    for (var i = 0; i < n; i++) {
      var x = proj[2 * i], y = proj[2 * i + 1];
      if (x < ax || x > bx || y < ay || y > by) continue; // also rejects NaN
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r2) push(g, i);
    }
    return finish(g);
  }
  function pointInPoly(x, y, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function hitsLasso(proj, n, pts) {
    if (!pts || pts.length < 3) return new Uint32Array(0);
    var ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    pts.forEach(function (p) { if (p[0] < ax) ax = p[0]; if (p[0] > bx) bx = p[0]; if (p[1] < ay) ay = p[1]; if (p[1] > by) by = p[1]; });
    // rasterise the polygon into a coarse mask for speed (1 px cells), exact test on the edge cells
    var W = Math.ceil(bx - ax) + 1, H = Math.ceil(by - ay) + 1, g = growable(n >> 4);
    if (W * H > 16e6) { // giant lasso: exact test only
      for (var k = 0; k < n; k++) { var X = proj[2 * k], Y = proj[2 * k + 1]; if (X >= ax && X <= bx && Y >= ay && Y <= by && pointInPoly(X, Y, pts)) push(g, k); }
      return finish(g);
    }
    var mask = new Uint8Array(W * H);
    // scanline fill at pixel centres
    var xs = [];
    for (var row = 0; row < H; row++) {
      var yy = ay + row + 0.5; xs.length = 0;
      for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var yi = pts[i][1], yj = pts[j][1];
        if ((yi > yy) !== (yj > yy)) xs.push(pts[i][0] + (yy - yi) * (pts[j][0] - pts[i][0]) / (yj - yi));
      }
      xs.sort(function (a, b) { return a - b; });
      for (var s = 0; s + 1 < xs.length; s += 2) {
        var c0 = Math.max(0, Math.floor(xs[s] - ax)), c1 = Math.min(W - 1, Math.ceil(xs[s + 1] - ax));
        for (var c = c0; c <= c1; c++) mask[row * W + c] = 1;
      }
    }
    for (var q = 0; q < n; q++) {
      var px = proj[2 * q], py = proj[2 * q + 1];
      if (!(px >= ax && px <= bx && py >= ay && py <= by)) continue;
      var mc = Math.min(W - 1, Math.floor(px - ax)), mr = Math.min(H - 1, Math.floor(py - ay));
      if (mask[mr * W + mc] && pointInPoly(px, py, pts)) push(g, q);
    }
    return finish(g);
  }
  // World-space shapes: m = local → world matrix.
  function hitsSphere(pos, n, m, c, r) {
    var r2 = r * r, g = growable(1024);
    for (var i = 0; i < n; i++) {
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      var X = m[0] * x + m[4] * y + m[8] * z + m[12] - c[0], Y = m[1] * x + m[5] * y + m[9] * z + m[13] - c[1], Z = m[2] * x + m[6] * y + m[10] * z + m[14] - c[2];
      if (X * X + Y * Y + Z * Z <= r2) push(g, i);
    }
    return finish(g);
  }
  function hitsBox(pos, n, m, mn, mx) {
    var g = growable(1024);
    for (var i = 0; i < n; i++) {
      var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      var X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (X >= mn[0] && X <= mx[0] && Y >= mn[1] && Y <= mx[1] && Z >= mn[2] && Z <= mx[2]) push(g, i);
    }
    return finish(g);
  }

  /* Exact cell table (no hash collisions): cell key = (ix·2¹⁷ + iy)·2¹⁷ + iz as a Float64
     (exact below 2⁵³), cells relative to origin o, clamped to ±65535 cells. Sorted unique keys
     + counts; lookups by binary search. include(i) selects the points that enter the table. */
  var K1 = 131072, K2 = 131072 * 131072;
  function cellKey(x, y, z, o, inv) {
    var ix = Math.floor((x - o[0]) * inv) + 65536, iy = Math.floor((y - o[1]) * inv) + 65536, iz = Math.floor((z - o[2]) * inv) + 65536;
    ix = ix < 0 ? 0 : ix > 131071 ? 131071 : ix; iy = iy < 0 ? 0 : iy > 131071 ? 131071 : iy; iz = iz < 0 ? 0 : iz > 131071 ? 131071 : iz;
    return ix * K2 + iy * K1 + iz;
  }
  function lowerBound(a, len, v) {
    var lo = 0, hi = len;
    while (lo < hi) { var mid = (lo + hi) >>> 1; if (a[mid] < v) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function findCell(t, key) { var i = lowerBound(t.keys, t.len, key); return i < t.len && t.keys[i] === key ? i : -1; }
  var NB = (function () { var o = []; for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) if (dx || dy || dz) o.push(dx * K2 + dy * K1 + dz); return o; })();
  // returns { keys (sorted unique), counts, len, pointKey: Float64Array(n) (NaN = not included) }
  function buildCells(pos, n, include, h, origin) {
    var inv = 1 / h, pk = new Float64Array(n), m = 0, i;
    for (i = 0; i < n; i++) {
      if (!include(i)) { pk[i] = NaN; continue; }
      pk[i] = cellKey(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], origin, inv); m++;
    }
    var sorted = new Float64Array(m), j = 0;
    for (i = 0; i < n; i++) if (pk[i] === pk[i]) sorted[j++] = pk[i];
    sorted.sort();
    var keys = new Float64Array(m), counts = new Uint32Array(m), len = 0;
    for (i = 0; i < m; i++) {
      if (len && keys[len - 1] === sorted[i]) counts[len - 1]++;
      else { keys[len] = sorted[i]; counts[len] = 1; len++; }
    }
    return { keys: keys, counts: counts, len: len, pointKey: pk };
  }
  function originOf(pos, n) { return n ? [pos[0], pos[1], pos[2]] : [0, 0, 0]; }

  /* Floaters: splats with fewer than minNeighbors other (eligible) splats in the
     surrounding 3×3×3 cells of size radius. eligible(i) = !(flags[i] & skip). Local space. */
  function findFloaters(pos, n, flags, radius, minNeighbors, skip) {
    skip = skip == null ? (HID | DEL) : skip;
    var t = buildCells(pos, n, function (i) { return !(flags && (flags[i] & skip)); }, radius, originOf(pos, n));
    // neighbourhood count per cell
    var nsum = new Uint32Array(t.len);
    for (var c = 0; c < t.len; c++) {
      var s = t.counts[c], k = t.keys[c];
      if (s - 1 >= minNeighbors) { nsum[c] = s; continue; }
      for (var q = 0; q < 26 && s - 1 < minNeighbors; q++) { var f = findCell(t, k + NB[q]); if (f >= 0) s += t.counts[f]; }
      nsum[c] = s;
    }
    var g = growable(1024), pk = t.pointKey;
    for (var i = 0; i < n; i++) {
      if (pk[i] !== pk[i]) continue;
      var ci = findCell(t, pk[i]);
      if (nsum[ci] - 1 < minNeighbors) push(g, i);
    }
    return finish(g);
  }
  // Typical spacing between splats (for default radii), assuming they lie on surfaces.
  function typicalSpacing(d, flags) {
    var b = robustBounds(d, flags, null, 0.05, 0.95);
    var dx = Math.max(b.max[0] - b.min[0], 1e-6), dy = Math.max(b.max[1] - b.min[1], 1e-6), dz = Math.max(b.max[2] - b.min[2], 1e-6);
    var n = Math.max(1, d.n * 0.9 * 0.9 * 0.9);
    var area = 2 * (dx * dy + dy * dz + dx * dz);
    return Math.sqrt(area / n);
  }

  /* Colour flood: from seed splat, grow through neighbouring cells (size h) that contain
     splats whose colour is within tol (0..1, RGB distance / 441) of the seed's colour. */
  function colorFlood(pos, col, n, flags, seed, tol, h, skip) {
    skip = skip == null ? (HID | DEL) : skip;
    var sr = col[seed * 4], sg = col[seed * 4 + 1], sb = col[seed * 4 + 2], md = Math.max(0, tol) * 441.7, md2 = md * md;
    var t = buildCells(pos, n, function (i) {
      if (flags && (flags[i] & skip)) return false;
      var dr = col[4 * i] - sr, dg = col[4 * i + 1] - sg, db = col[4 * i + 2] - sb;
      return dr * dr + dg * dg + db * db <= md2;
    }, h, originOf(pos, n));
    var g = growable(1024);
    if (!t.len) return finish(g);
    var visited = new Uint8Array(t.len), queue = new Int32Array(t.len), qt = 0;
    var start = findCell(t, cellKey(pos[3 * seed], pos[3 * seed + 1], pos[3 * seed + 2], originOf(pos, n), 1 / h));
    if (start < 0) return finish(g);
    visited[start] = 1; queue[qt++] = start;
    for (var qh = 0; qh < qt; qh++) {
      var k = t.keys[queue[qh]];
      for (var q = 0; q < 26; q++) {
        var f = findCell(t, k + NB[q]);
        if (f >= 0 && !visited[f]) { visited[f] = 1; queue[qt++] = f; }
      }
    }
    var pk = t.pointKey;
    for (var i = 0; i < n; i++) { if (pk[i] === pk[i] && visited[findCell(t, pk[i])]) push(g, i); }
    return finish(g);
  }

  /* ───────────────────────── flag edits (history diffs) ─────────────────────────
     A diff is { idx: Uint32Array, xor: Uint8Array | number }: flags[idx[k]] ^= xor[k].
     XOR diffs are their own inverse (undo = redo = apply again). */
  function applyDiff(flags, diff) {
    var idx = diff.idx, x = diff.xor, n = idx.length, k;
    if (typeof x === "number") for (k = 0; k < n; k++) flags[idx[k]] ^= x;
    else for (k = 0; k < n; k++) flags[idx[k]] ^= x[k];
  }
  // Build a diff by calling fn(old) → new for candidate indices (or all when idx null).
  function makeDiff(flags, idx, fn) {
    var n = idx ? idx.length : flags.length, gi = growable(4096), gx = new Uint8Array(Math.max(4096, Math.min(n, 1 << 20))), xl = 0;
    var same = -1, uniform = true;
    for (var k = 0; k < n; k++) {
      var i = idx ? idx[k] : k, o = flags[i], v = fn(o, i);
      if (v === o) continue;
      var x = o ^ v;
      if (same < 0) same = x; else if (x !== same) uniform = false;
      push(gi, i);
      if (xl === gx.length) { var b = new Uint8Array(gx.length * 2); b.set(gx); gx = b; }
      gx[xl++] = x;
    }
    return { idx: finish(gi), xor: uniform ? (same < 0 ? 0 : same) : gx.slice(0, xl) };
  }
  function diffBytes(diff) { return diff.idx.byteLength + (typeof diff.xor === "number" ? 8 : diff.xor.byteLength); }

  /* Selection from a hit list. mode "set" | "add" | "subtract". Only visible splats change.
     mark: scratch Uint8Array(n) all zero on entry and on exit. */
  function selectionDiff(flags, hits, mode, mark) {
    var VIS = HID | DEL;
    if (mode === "add") return makeDiff(flags, hits, function (o) { return (o & VIS) ? o : (o | SEL); });
    if (mode === "subtract") return makeDiff(flags, hits, function (o) { return o & ~SEL; });
    for (var k = 0; k < hits.length; k++) mark[hits[k]] = 1;
    var d = makeDiff(flags, null, function (o, i) { return (o & VIS) ? (o & ~SEL) : (mark[i] ? (o | SEL) : (o & ~SEL)); });
    for (var k2 = 0; k2 < hits.length; k2++) mark[hits[k2]] = 0;
    return d;
  }

  /* ───────────────────────── synthetic test data ─────────────────────────
     n splats on a few surfaces (ground, sphere, wall) + ~0.5 % floaters.
     Returns a .splat ArrayBuffer. Deterministic (seeded). */
  function synthetic(n, seed) {
    var s = (seed || 1) >>> 0;
    function rnd() { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }
    var buf = new ArrayBuffer(n * 32), f = new Float32Array(buf), u = new Uint8Array(buf), nf = Math.floor(n * 0.005);
    for (var i = 0; i < n; i++) {
      var x, y, z, r, g, b, sc = 0.02, a = 230, kind = i < nf ? 3 : (i % 3);
      if (kind === 0) { x = rnd() * 8 - 4; z = rnd() * 8 - 4; y = 1; r = 90 + 60 * rnd(); g = 140; b = 70; }
      else if (kind === 1) {
        var th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
        x = Math.sin(ph) * Math.cos(th); y = -Math.cos(ph); z = Math.sin(ph) * Math.sin(th);
        r = 200; g = 60 + 40 * rnd(); b = 50;
      } else { x = rnd() * 8 - 4; y = 1 - rnd() * 4; z = 4; r = 70; g = 90; b = 200 + 40 * rnd(); }
      if (kind === 3) { x = rnd() * 30 - 15; y = -rnd() * 15; z = rnd() * 30 - 15; r = g = b = 255; sc = 0.15; a = 60; }
      var o = i * 8, ob = i * 32;
      f[o] = x; f[o + 1] = y; f[o + 2] = z;
      f[o + 3] = sc * (0.5 + rnd()); f[o + 4] = sc * (0.5 + rnd()); f[o + 5] = sc * 0.3;
      u[ob + 24] = r; u[ob + 25] = g; u[ob + 26] = b; u[ob + 27] = a;
      var qw = rnd() * 2 - 1, qx = rnd() * 2 - 1, qy = rnd() * 2 - 1, qz = rnd() * 2 - 1, ql = Math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz) || 1;
      u[ob + 28] = clamp255(qw / ql * 128 + 128); u[ob + 29] = clamp255(qx / ql * 128 + 128); u[ob + 30] = clamp255(qy / ql * 128 + 128); u[ob + 31] = clamp255(qz / ql * 128 + 128);
    }
    return buf;
  }

  var api = {
    SH_C0: SH_C0, SEL: SEL, HID: HID, DEL: DEL, TEX_W: TEX_W, TEX_SHIFT: TEX_SHIFT,
    makeData: makeData, detectFormat: detectFormat, parseSplat: parseSplat, parsePly: parsePly, parseSpzRaw: parseSpzRaw,
    computeBounds: computeBounds, robustBounds: robustBounds, packRange: packRange,
    mat4Identity: mat4Identity, mat4Mul: mat4Mul, mat4Invert: mat4Invert, mat4IsIdentity: mat4IsIdentity, mat4FromTRS: mat4FromTRS, mat4Decompose: mat4Decompose,
    transformPoint: transformPoint, quatFromEulerDeg: quatFromEulerDeg, mat3FromQuat: mat3FromQuat, quatFromMat3: quatFromMat3, eigSym3: eigSym3,
    applyTransform: applyTransform, colorMatrix: colorMatrix, applyColor: applyColor, sortByKeyDesc: sortByKeyDesc,
    exportData: exportData, encodeSplat: encodeSplat, encodePly: encodePly,
    projectAll: projectAll, hitsRect: hitsRect, hitsCircle: hitsCircle, hitsLasso: hitsLasso, hitsSphere: hitsSphere, hitsBox: hitsBox, pointInPoly: pointInPoly,
    findFloaters: findFloaters, typicalSpacing: typicalSpacing, colorFlood: colorFlood,
    applyDiff: applyDiff, makeDiff: makeDiff, diffBytes: diffBytes, selectionDiff: selectionDiff, synthetic: synthetic
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SplatData = api;
})(typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : globalThis);
