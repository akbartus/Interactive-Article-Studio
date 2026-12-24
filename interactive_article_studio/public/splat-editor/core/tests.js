/* Node checks for the splat editor core (no browser needed):
     node public/splat-editor/core/tests.js [path/to/file.splat]
   Covers parse/export round trips (.splat, .ply, ascii .ply point cloud), importance order,
   transforms (similarity + general, inverse), colour matrix, selection maths, floaters,
   colour flood and XOR history diffs. Exit code 1 on failure. */
"use strict";
var D = require("./splat-data.js");
var fs = require("fs"), path = require("path"), zlib = require("zlib");

var failed = 0, passed = 0;
function ok(cond, msg) { if (cond) passed++; else { failed++; console.log("FAIL:", msg); } }
function near(a, b, eps, msg) { ok(Math.abs(a - b) <= eps, msg + " (" + a + " vs " + b + ")"); }
function toAB(buf) { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); }
function cov(d, i) { // Σ = R S² Rᵀ as [00,01,02,11,12,22]
  var R = D.mat3FromQuat([d.rot[4 * i], d.rot[4 * i + 1], d.rot[4 * i + 2], d.rot[4 * i + 3]], new Array(9));
  var s = [d.scl[3 * i] ** 2, d.scl[3 * i + 1] ** 2, d.scl[3 * i + 2] ** 2], o = [];
  [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].forEach(function (p) { var v = 0; for (var k = 0; k < 3; k++) v += R[p[0] * 3 + k] * R[p[1] * 3 + k] * s[k]; o.push(v); });
  return o;
}
function t(label, fn) { var t0 = Date.now(); fn(); console.log("  " + label + " (" + (Date.now() - t0) + " ms)"); }

console.log("splat-editor core tests");

/* ── .splat parse / encode round trip ── */
t(".splat round trip", function () {
  var buf = D.synthetic(5000, 7), d = D.parseSplat(buf);
  ok(d.n === 5000, "synthetic count");
  var out = D.encodeSplat(D.exportData(d, null, null));
  ok(out.byteLength === 5000 * 32, "encoded size");
  var d2 = D.parseSplat(out);
  // importance order (size × opacity, descending)
  var prev = Infinity, sorted = true;
  for (var i = 0; i < d2.n; i++) {
    var k = d2.scl[3 * i] * d2.scl[3 * i + 1] * d2.scl[3 * i + 2] * d2.col[4 * i + 3] / 255;
    if (k > prev * (1 + 1e-6)) sorted = false;
    prev = k;
  }
  ok(sorted, "exported .splat sorted by size·opacity (descending)");
  // same multiset of positions: compare sums
  var s1 = 0, s2 = 0;
  for (var j = 0; j < d.n * 3; j++) { s1 += d.pos[j]; s2 += d2.pos[j]; }
  near(s1, s2, 1e-2, "position sum preserved");
  // byte-exact re-encode of an already sorted file
  var again = D.encodeSplat(D.exportData(d2, null, null));
  ok(Buffer.compare(Buffer.from(again), Buffer.from(out)) === 0, "re-encoding sorted .splat is byte-identical");
});

/* ── deleted splats dropped ── */
t("export drops deleted", function () {
  var d = D.parseSplat(D.synthetic(1000, 3)), flags = new Uint8Array(1000);
  for (var i = 0; i < 1000; i += 4) flags[i] = D.DEL;
  flags[1] = D.HID; flags[2] = D.SEL;
  var e = D.exportData(d, flags, null);
  ok(e.n === 750, "750 kept (hidden/selected kept, deleted dropped)");
});

/* ── .ply 3DGS round trip ── */
t(".ply round trip", function () {
  var d = D.parseSplat(D.synthetic(3000, 11));
  var ply = D.encodePly(D.exportData(d, null, null));
  var head = Buffer.from(ply.slice(0, 600)).toString("latin1");
  ok(/element vertex 3000\n/.test(head), "ply header vertex count");
  ["x", "f_dc_0", "opacity", "scale_2", "rot_3"].forEach(function (p) { ok(head.indexOf("property float " + p + "\n") >= 0, "ply has " + p); });
  var d2 = D.parsePly(ply);
  ok(d2.n === 3000 && d2.pointCloud === false, "ply parsed as 3DGS");
  var maxP = 0, maxC = 0, maxA = 0, maxS = 0, maxQ = 0;
  for (var i = 0; i < 3000; i++) {
    for (var a = 0; a < 3; a++) { maxP = Math.max(maxP, Math.abs(d.pos[3 * i + a] - d2.pos[3 * i + a])); maxS = Math.max(maxS, Math.abs(d.scl[3 * i + a] / d2.scl[3 * i + a] - 1)); maxC = Math.max(maxC, Math.abs(d.col[4 * i + a] - d2.col[4 * i + a])); }
    maxA = Math.max(maxA, Math.abs(d.col[4 * i + 3] - d2.col[4 * i + 3]));
    var dot = 0; for (var q = 0; q < 4; q++) dot += d.rot[4 * i + q] * d2.rot[4 * i + q];
    maxQ = Math.max(maxQ, 1 - Math.abs(dot));
  }
  ok(maxP < 1e-6, "ply positions exact (" + maxP + ")");
  ok(maxC <= 1, "ply colours within 1/255 (" + maxC + ")");
  ok(maxA <= 1, "ply opacity within 1/255 (" + maxA + ")");
  ok(maxS < 1e-5, "ply scales (" + maxS + ")");
  ok(maxQ < 1e-6, "ply rotations (" + maxQ + ")");
  // .ply → .splat matches ias-websplat's conversion rules (colour 0.5 + C0·f_dc, sigmoid, exp)
  var sp = D.parseSplat(D.encodeSplat(D.exportData(d2, null, null)));
  ok(sp.n === 3000, ".ply → .splat count");
});

/* ── ascii point-cloud ply ── */
t("ascii point cloud ply", function () {
  var txt = "ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n0 1 0 0 0 255\n";
  var d = D.parsePly(toAB(Buffer.from(txt, "latin1")));
  ok(d.n === 3 && d.pointCloud, "point cloud parsed");
  ok(d.col[0] === 255 && d.col[5] === 255 && d.col[10] === 255 && d.col[3] === 255, "point cloud colours");
  ok(d.scl[0] > 0 && d.scl[0] === d.scl[1], "point cloud isotropic scale");
});

/* ── binary big-endian with extra props and a non-float type ── */
t("binary big-endian ply with double/uchar props", function () {
  var n = 4, head = "ply\nformat binary_big_endian 1.0\nelement vertex " + n + "\nproperty double x\nproperty double y\nproperty double z\nproperty float nx\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n";
  var stride = 8 * 3 + 4 + 3, b = Buffer.alloc(head.length + n * stride);
  b.write(head, 0, "latin1");
  for (var i = 0; i < n; i++) { var o = head.length + i * stride; b.writeDoubleBE(i, o); b.writeDoubleBE(-i, o + 8); b.writeDoubleBE(2 * i, o + 16); b.writeFloatBE(0, o + 24); b[o + 28] = 10 * i; b[o + 29] = 20; b[o + 30] = 30; }
  var d = D.parsePly(toAB(b));
  ok(d.n === 4 && d.pos[9] === 3 && d.pos[10] === -3 && d.pos[11] === 6 && d.col[12] === 30, "big-endian values");
});

/* ── spz (v2, synthetic) ── */
t("spz v2 synthetic", function () {
  var n = 2, fb = 12, hdr = Buffer.alloc(16);
  hdr.writeUInt32LE(0x5053474e, 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(n, 8); hdr[12] = 0; hdr[13] = fb;
  var body = Buffer.alloc(n * 9 + n + n * 3 + n * 3 + n * 3), o = 0;
  function w24(v) { var x = Math.round(v * (1 << fb)) & 0xffffff; body[o++] = x & 255; body[o++] = (x >> 8) & 255; body[o++] = (x >> 16) & 255; }
  w24(1); w24(2); w24(3); w24(-1); w24(0.5); w24(0);
  body[o++] = 255; body[o++] = 128;
  for (var i = 0; i < 6; i++) body[o++] = 128;
  for (var j = 0; j < 6; j++) body[o++] = 160; // log scale = 0 → 1
  for (var k = 0; k < 6; k++) body[o++] = 128; // ~identity quaternion
  var raw = Buffer.concat([hdr, body]);
  var gz = zlib.gzipSync(raw);
  ok(D.detectFormat(toAB(gz), "a.spz") === "spz", "spz detected");
  var d = D.parseSpzRaw(toAB(zlib.gunzipSync(gz)));
  ok(d.n === 2, "spz count");
  near(d.pos[0], 1, 1e-3, "spz x"); near(d.pos[1], -2, 1e-3, "spz y flipped (RUB→RDF)"); near(d.pos[2], -3, 1e-3, "spz z flipped");
  near(d.scl[0], 1, 1e-6, "spz scale");
  ok(d.col[3] === 255, "spz alpha");
});

/* ── transforms ── */
t("similarity transform + inverse", function () {
  var d = D.parseSplat(D.synthetic(2000, 5)), ref = D.parseSplat(D.synthetic(2000, 5));
  var m = D.mat4FromTRS([1, -2, 3], [30, 45, -60], 2, [0.5, 0.5, 0.5]), inv = D.mat4Invert(m);
  var c0 = cov(d, 10);
  D.applyTransform(d, null, m);
  // Σ' = A Σ Aᵀ check on one splat
  var A = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], S = [[c0[0], c0[1], c0[2]], [c0[1], c0[3], c0[4]], [c0[2], c0[4], c0[5]]];
  var AS = [0, 1, 2].map(function (r) { return [0, 1, 2].map(function (c) { return A[r * 3] * S[0][c] + A[r * 3 + 1] * S[1][c] + A[r * 3 + 2] * S[2][c]; }); });
  var exp = [0, 1, 2].map(function (r) { return [0, 1, 2].map(function (c) { return AS[r][0] * A[c * 3] + AS[r][1] * A[c * 3 + 1] + AS[r][2] * A[c * 3 + 2]; }); });
  var got = cov(d, 10), e6 = [exp[0][0], exp[0][1], exp[0][2], exp[1][1], exp[1][2], exp[2][2]];
  var err = Math.max.apply(null, got.map(function (v, i) { return Math.abs(v - e6[i]); })), mag = Math.max.apply(null, e6.map(Math.abs));
  ok(err < 1e-4 * mag, "similarity covariance (rel " + err / mag + ")");
  D.applyTransform(d, null, inv);
  var pe = 0; for (var i = 0; i < d.n * 3; i++) pe = Math.max(pe, Math.abs(d.pos[i] - ref.pos[i]));
  ok(pe < 1e-4, "inverse restores positions (" + pe + ")");
  var se = 0; for (var j = 0; j < d.n * 3; j++) se = Math.max(se, Math.abs(d.scl[j] / ref.scl[j] - 1));
  ok(se < 1e-5, "inverse restores scales (" + se + ")");
});
t("general (non-uniform) transform", function () {
  var d = D.parseSplat(D.synthetic(500, 9));
  var m = D.mat4FromTRS([0, 0, 0], [10, 20, 30], [1, 3, 0.5]);
  var before = []; for (var i = 0; i < 20; i++) before.push(cov(d, i));
  D.applyTransform(d, null, m);
  var A = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], worst = 0;
  for (var k = 0; k < 20; k++) {
    var c = before[k], S = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]];
    var AS = [0, 1, 2].map(function (r) { return [0, 1, 2].map(function (cc) { return A[r * 3] * S[0][cc] + A[r * 3 + 1] * S[1][cc] + A[r * 3 + 2] * S[2][cc]; }); });
    var E = [0, 1, 2].map(function (r) { return [0, 1, 2].map(function (cc) { return AS[r][0] * A[cc * 3] + AS[r][1] * A[cc * 3 + 1] + AS[r][2] * A[cc * 3 + 2]; }); });
    var e6 = [E[0][0], E[0][1], E[0][2], E[1][1], E[1][2], E[2][2]], g = cov(d, k), mag = Math.max.apply(null, e6.map(Math.abs));
    worst = Math.max(worst, Math.max.apply(null, g.map(function (v, i2) { return Math.abs(v - e6[i2]); })) / mag);
  }
  ok(worst < 1e-4, "eigen path covariance (rel " + worst + ")");
});
t("TRS decompose", function () {
  var m = D.mat4FromTRS([1, 2, 3], [10, -20, 30], [2, 2, 2]), dc = D.mat4Decompose(m);
  near(dc.rotation[0], 10, 1e-3, "rx"); near(dc.rotation[1], -20, 1e-3, "ry"); near(dc.rotation[2], 30, 1e-3, "rz"); near(dc.scale[1], 2, 1e-5, "scale");
  near(dc.position[2], 3, 1e-5, "tz");
});

/* ── colour ── */
t("colour matrix", function () {
  var cm = D.colorMatrix({}), col = new Uint8Array([10, 100, 200, 128]);
  D.applyColor(col, null, 1, cm);
  ok(col[0] === 10 && col[1] === 100 && col[2] === 200 && col[3] === 128, "identity colour adjust");
  D.applyColor(col, null, 1, D.colorMatrix({ saturation: -1 }));
  ok(Math.abs(col[0] - col[1]) <= 1 && Math.abs(col[1] - col[2]) <= 1, "saturation −1 → grey");
  var c2 = new Uint8Array([255, 0, 0, 255]);
  D.applyColor(c2, null, 1, D.colorMatrix({ hue: 120 }));
  ok(c2[1] > 200 && c2[0] < 30, "hue +120 red → green (" + Array.from(c2) + ")");
  var c3 = new Uint8Array([100, 100, 100, 200]);
  D.applyColor(c3, null, 1, D.colorMatrix({ brightness: 0.2, opacity: 0.5, tint: "#ff8000" }));
  ok(c3[0] === 151 && c3[1] === 76 && c3[2] === 0 && c3[3] === 100, "brightness+tint+opacity (" + Array.from(c3) + ")");
});

/* ── selection maths ── */
t("projection + rect/brush/lasso", function () {
  var n = 20000, d = D.parseSplat(D.synthetic(n, 21));
  // camera at (0,0,-10) looking +z, OpenCV axes = file axes
  var V = D.mat4Identity(); V[14] = 10;
  var proj = new Float32Array(2 * n);
  D.projectAll(d.pos, n, V, 500, 500, 400, 300, proj);
  var hits = D.hitsRect(proj, n, 300, 200, 500, 400), brute = 0;
  for (var i = 0; i < n; i++) {
    var z = d.pos[3 * i + 2] + 10; if (z <= 1e-4) continue;
    var sx = 400 + 500 * d.pos[3 * i] / z, sy = 300 + 500 * d.pos[3 * i + 1] / z;
    if (sx >= 300 && sx <= 500 && sy >= 200 && sy <= 400) brute++;
  }
  ok(hits.length === brute && brute > 0, "rect hits match brute force (" + hits.length + "/" + brute + ")");
  var lasso = D.hitsLasso(proj, n, [[300, 200], [500, 200], [500, 400], [300, 400]]);
  ok(Math.abs(lasso.length - brute) <= brute * 0.002 + 2, "square lasso ≈ rect (" + lasso.length + ")");
  var tri = D.hitsLasso(proj, n, [[300, 200], [500, 200], [300, 400]]), triB = 0;
  for (var k = 0; k < n; k++) { var x = proj[2 * k], y = proj[2 * k + 1]; if (x === x && D.pointInPoly(x, y, [[300, 200], [500, 200], [300, 400]])) triB++; }
  ok(tri.length === triB, "triangle lasso exact (" + tri.length + "/" + triB + ")");
  var circ = D.hitsCircle(proj, n, 400, 300, 50), cb = 0;
  for (var q = 0; q < n; q++) { var dx = proj[2 * q] - 400, dy = proj[2 * q + 1] - 300; if (dx * dx + dy * dy <= 2500) cb++; }
  ok(circ.length === cb, "brush circle exact");
});
t("world sphere / box with scene matrix", function () {
  var n = 10000, d = D.parseSplat(D.synthetic(n, 4)), m = D.mat4FromTRS([5, 0, 0], [0, 90, 0], 1);
  var s = D.hitsSphere(d.pos, n, m, [5, 0, 0], 1.2), sb = 0, b = D.hitsBox(d.pos, n, m, [4, -1, -1], [6, 1, 1]), bb = 0;
  for (var i = 0; i < n; i++) {
    var p = D.transformPoint(m, [d.pos[3 * i], d.pos[3 * i + 1], d.pos[3 * i + 2]]);
    if ((p[0] - 5) ** 2 + p[1] ** 2 + p[2] ** 2 <= 1.44) sb++;
    if (p[0] >= 4 && p[0] <= 6 && p[1] >= -1 && p[1] <= 1 && p[2] >= -1 && p[2] <= 1) bb++;
  }
  ok(s.length === sb && sb > 0, "sphere (" + s.length + ")");
  ok(b.length === bb && bb > 0, "box (" + b.length + ")");
});
t("floaters", function () {
  var n = 100000, d = D.parseSplat(D.synthetic(n, 8)); // first 0.5 % are scattered floaters
  var sp = D.typicalSpacing(d, null), hits = D.findFloaters(d.pos, n, null, sp * 4, 8);
  var nf = Math.floor(n * 0.005), tp = 0;
  for (var i = 0; i < hits.length; i++) if (hits[i] < nf) tp++;
  ok(tp >= nf * 0.9, "finds ≥90 % of planted floaters (" + tp + "/" + nf + ")");
  ok(hits.length - tp <= n * 0.01, "few false positives (" + (hits.length - tp) + ")");
  var flags = new Uint8Array(n); for (var k = 0; k < nf; k++) flags[k] = D.DEL;
  var h2 = D.findFloaters(d.pos, n, flags, sp * 4, 8), bad = 0;
  for (var j = 0; j < h2.length; j++) if (h2[j] < nf) bad++;
  ok(bad === 0, "deleted splats are ignored");
});
t("colour flood", function () {
  var n = 30000, d = D.parseSplat(D.synthetic(n, 2)), nf = Math.floor(n * 0.005);
  // seed on a sphere splat (kind 1: i % 3 === 1, red)
  var seed = nf + ((1 - nf % 3) + 3) % 3;
  var hits = D.colorFlood(d.pos, d.col, n, null, seed, 0.12, D.typicalSpacing(d, null) * 3), red = 0;
  for (var i = 0; i < hits.length; i++) { var c = hits[i]; if (c >= nf && c % 3 === 1) red++; }
  ok(hits.length > 0 && red / hits.length > 0.97, "flood stays on the red sphere (" + red + "/" + hits.length + ")");
  var total = 0; for (var k = nf; k < n; k++) if (k % 3 === 1) total++;
  ok(red > total * 0.8, "flood covers most of the sphere (" + red + "/" + total + ")");
});

/* ── history diffs ── */
t("selection diffs + undo", function () {
  var n = 1000, flags = new Uint8Array(n), mark = new Uint8Array(n);
  flags[5] = D.HID; flags[6] = D.DEL;
  var orig = flags.slice();
  var d1 = D.selectionDiff(flags, new Uint32Array([1, 2, 3, 5, 6]), "set", mark); D.applyDiff(flags, d1);
  ok(flags[1] === 1 && flags[2] === 1 && flags[5] === D.HID && flags[6] === D.DEL, "set selects visible only");
  ok(typeof d1.xor === "number" && d1.idx.length === 3, "uniform diff stored compactly");
  var snap = flags.slice();
  var d2 = D.selectionDiff(flags, new Uint32Array([7, 8]), "set", mark); D.applyDiff(flags, d2);
  ok(flags[1] === 0 && flags[7] === 1 && d2.idx.length === 5, "set replaces previous selection");
  ok(mark.every(function (v) { return v === 0; }), "scratch mark cleared");
  D.applyDiff(flags, d2);
  ok(Buffer.compare(Buffer.from(flags), Buffer.from(snap)) === 0, "undo restores");
  var d3 = D.selectionDiff(flags, new Uint32Array([9]), "add", mark); D.applyDiff(flags, d3);
  var d4 = D.selectionDiff(flags, new Uint32Array([1]), "subtract", mark); D.applyDiff(flags, d4);
  ok(flags[9] === 1 && flags[1] === 0 && flags[2] === 1, "add/subtract");
  var del = D.makeDiff(flags, null, function (o) { return (o & D.SEL) && !(o & 6) ? D.DEL : o; }); D.applyDiff(flags, del);
  ok(flags[2] === D.DEL && flags[9] === D.DEL && typeof del.xor === "number", "delete selected (sel→del) compact");
  [del, d4, d3, d1].forEach(function (x) { D.applyDiff(flags, x); });
  ok(Buffer.compare(Buffer.from(flags), Buffer.from(orig)) === 0, "full undo chain restores original");
  ok(D.diffBytes(D.selectionDiff(new Uint8Array(3e6), (function () { var a = new Uint32Array(1e6); for (var i = 0; i < 1e6; i++) a[i] = i * 3; return a; })(), "add", new Uint8Array(3e6))) < 4.1e6, "1 M-splat selection diff ≈ 4 MB");
});

/* ── 3 M synthetic timings ── */
t("3M synthetic: parse, pack, project+rect, floaters, export", function () {
  var N = 3000000, t0 = Date.now(), buf = D.synthetic(N, 1), tg = Date.now() - t0;
  t0 = Date.now(); var d = D.parseSplat(buf), tp = Date.now() - t0;
  t0 = Date.now(); var H = Math.ceil(N / 2048), A = new Float32Array(2048 * H * 4), B = new Uint32Array(2048 * H * 4); D.packRange(d, 0, N, A, B); var tk = Date.now() - t0;
  var V = D.mat4Identity(); V[14] = 10; var proj = new Float32Array(2 * N);
  t0 = Date.now(); D.projectAll(d.pos, N, V, 500, 500, 400, 300, proj); var tj = Date.now() - t0;
  t0 = Date.now(); var hits = D.hitsRect(proj, N, 300, 200, 500, 400); var tr = Date.now() - t0;
  t0 = Date.now(); var fl = D.findFloaters(d.pos, N, null, D.typicalSpacing(d, null) * 4, 8); var tf = Date.now() - t0;
  t0 = Date.now(); var out = D.encodeSplat(D.exportData(d, null, null)); var te = Date.now() - t0;
  console.log("    gen " + tg + " ms, parse " + tp + " ms, pack " + tk + " ms, project " + tj + " ms, rect " + tr + " ms (" + hits.length + " hits), floaters " + tf + " ms (" + fl.length + "), export .splat " + te + " ms");
  ok(out.byteLength === N * 32, "3M export size");
});

/* ── optional real file ── */
var real = process.argv[2] || path.join(__dirname, "..", "test", "truck.splat");
if (fs.existsSync(real)) t("real file " + path.basename(real), function () {
  var ab = toAB(fs.readFileSync(real)), t0 = Date.now(), d = D.parseSplat(ab), tp = Date.now() - t0;
  var out = D.encodeSplat(D.exportData(d, null, null));
  var same = Buffer.compare(Buffer.from(out), Buffer.from(ab)) === 0, diffBytes = 0;
  if (!same) { var a = new Uint8Array(out), b = new Uint8Array(ab); for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) diffBytes++; }
  console.log("    " + d.n + " splats, parse " + tp + " ms, re-export identical: " + same + (same ? "" : " (" + diffBytes + " bytes differ: the source file is not importance-sorted)"));
  var d2 = D.parseSplat(out), e = 0;
  var s1 = 0, s2 = 0; for (var j = 0; j < d.n * 3; j++) { s1 += d.pos[j]; s2 += d2.pos[j]; }
  ok(d2.n === d.n && Math.abs(s1 - s2) < 1e-3 * Math.abs(s1) + 1, "real file round trip keeps all splats");
  var fl = D.findFloaters(d.pos, d.n, null, D.typicalSpacing(d, null) * 4, 8);
  console.log("    floaters (default params): " + fl.length + " (" + (100 * fl.length / d.n).toFixed(2) + " %)");
});

console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
