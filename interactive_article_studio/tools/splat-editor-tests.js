/* Node checks for the splat editor's studio side (public/ias-splat-editor.js). Plain Node, no packages.
 *   node tools/splat-editor-tests.js               run the checks
 *   node tools/splat-editor-tests.js --write-tiny  (re)write public/splat-editor/test/tiny.splat
 * ias-splat-editor.js is a classic browser script; without a document it only defines the pure
 * hand-off logic and exports it (module.exports), loaded here in a vm sandbox.
 * tiny.splat: 1,000 splats (antimatter15 .splat, 32 bytes each): 900 opaque splats on the surface
 * of a 1 m box (six coloured faces) + 100 faint floaters (alpha 40) scattered 3–6 m away, so
 * "find floaters", "select by opacity" and "crop to box" have something obvious to find.
 */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

var here = path.dirname(fileURLToPath(import.meta.url));
var pub = path.join(here, "../public");
var testDir = path.join(pub, "splat-editor/test");

/* ── tiny.splat generator (deterministic) ─────────────────────────── */
function makeTinySplat() {
  var N = 1000, BOX = 900;
  var buf = new ArrayBuffer(N * 32), f = new Float32Array(buf), u = new Uint8Array(buf);
  var seed = 12345;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  var faces = [[220, 60, 47], [46, 140, 153], [201, 154, 46], [244, 239, 230], [27, 26, 23], [120, 170, 90]];
  for (var i = 0; i < N; i++) {
    var x, y, z, r, g, b, a, s;
    if (i < BOX) {
      var face = i % 6, p = rnd() - 0.5, q = rnd() - 0.5, axis = face >> 1, sign = face & 1 ? 0.5 : -0.5;
      var v = [p, q, p]; v[axis] = sign; if (axis === 0) { v[1] = p; v[2] = q; } else if (axis === 1) { v[0] = p; v[2] = q; } else { v[0] = p; v[1] = q; }
      x = v[0]; y = v[1] + 0.5; z = v[2];
      r = faces[face][0]; g = faces[face][1]; b = faces[face][2]; a = 255; s = 0.03;
    } else {
      var th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1), d = 3 + rnd() * 3;
      x = d * Math.sin(ph) * Math.cos(th); y = 0.5 + d * Math.cos(ph); z = d * Math.sin(ph) * Math.sin(th);
      r = 200; g = 200; b = 210; a = 40; s = 0.06;
    }
    f[i * 8] = x; f[i * 8 + 1] = y; f[i * 8 + 2] = z;
    f[i * 8 + 3] = s; f[i * 8 + 4] = s; f[i * 8 + 5] = s;
    u[i * 32 + 24] = r; u[i * 32 + 25] = g; u[i * 32 + 26] = b; u[i * 32 + 27] = a;
    u[i * 32 + 28] = 255; u[i * 32 + 29] = 128; u[i * 32 + 30] = 128; u[i * 32 + 31] = 128; // identity quaternion
  }
  return Buffer.from(buf);
}
if (process.argv.includes("--write-tiny")) {
  fs.mkdirSync(testDir, { recursive: true });
  fs.writeFileSync(path.join(testDir, "tiny.splat"), makeTinySplat());
  console.log("wrote public/splat-editor/test/tiny.splat");
}

/* ── load the logic ───────────────────────────────────────────────── */
var sandbox = { module: { exports: {} }, console: console, URL: URL };
vm.runInNewContext(fs.readFileSync(path.join(pub, "ias-splat-editor.js"), "utf8"), sandbox, { filename: "ias-splat-editor.js" });
var L = sandbox.module.exports;

var pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) pass++;
  else { fail++; console.log("FAIL " + name); }
}
function eq(a, b, name) {
  var A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, name + "\n   got      " + A + "\n   expected " + B);
}

/* message trust */
var win = {}, other = {}, O = "http://127.0.0.1:8765";
var msg = function (type, extra) { return Object.assign({ type: type }, extra || {}); };
ok(L.isTrustedMessage({ source: win, origin: O, data: msg("splat-editor:ready") }, win, O), "ready from own frame is trusted");
ok(L.isTrustedMessage({ source: win, origin: O, data: msg("splat-editor:save", { blob: {} }) }, win, O), "save trusted");
ok(!L.isTrustedMessage({ source: other, origin: O, data: msg("splat-editor:ready") }, win, O), "other window rejected");
ok(!L.isTrustedMessage({ source: win, origin: "http://evil.test", data: msg("splat-editor:ready") }, win, O), "other origin rejected");
ok(!L.isTrustedMessage({ source: win, origin: "null", data: msg("splat-editor:ready") }, win, "null"), "opaque origin rejected");
ok(!L.isTrustedMessage({ source: win, origin: O, data: msg("splat-editor:open") }, win, O), "parent→page type from page rejected");
ok(!L.isTrustedMessage({ source: win, origin: O, data: msg("splat-editor:request-save") }, win, O), "request-save from page rejected");
ok(!L.isTrustedMessage({ source: win, origin: O, data: "splat-editor:ready" }, win, O), "string data rejected");
ok(!L.isTrustedMessage({ source: win, origin: O, data: null }, win, O), "null data rejected");
ok(!L.isTrustedMessage({ source: null, origin: O, data: msg("splat-editor:ready") }, null, O), "no frame rejected");
eq(L.targetOrigin(O), O, "targetOrigin = own origin");
eq(L.targetOrigin("null"), null, "no '*' for opaque origin");

/* API.md table and the code agree on the message types */
var api = fs.readFileSync(path.join(pub, "splat-editor/API.md"), "utf8");
var rows = [...api.matchAll(/\|\s*(page → parent|parent → page)\s*\|\s*`(splat-editor:[a-z-]+)`/g)].map(function (m) { return [m[1], m[2]]; });
ok(rows.length >= 6, "API.md lists the protocol (" + rows.length + " rows)");
rows.forEach(function (r) {
  var trusted = L.isTrustedMessage({ source: win, origin: O, data: msg(r[1]) }, win, O);
  ok(trusted === (r[0] === "page → parent"), "direction of " + r[1] + " matches API.md");
});

/* lod / sources */
eq(L.splitLod("/uploads/a.splat#lod0=/uploads/a.lod0.splat"), { base: "/uploads/a.splat", lod: "/uploads/a.lod0.splat" }, "splitLod");
eq(L.splitLod("/uploads/a.splat"), { base: "/uploads/a.splat", lod: "" }, "splitLod none");
eq(L.splitLod(null), { base: "", lod: "" }, "splitLod null");
var studio = "http://127.0.0.1:8765/index.html";
eq(L.resolveSource("/uploads/a.splat#lod0=/uploads/a.lod0.splat", studio), { url: "http://127.0.0.1:8765/uploads/a.splat", kind: "url" }, "full file, never the preview");
eq(L.resolveSource("assets/truck.splat", studio), { url: "http://127.0.0.1:8765/assets/truck.splat", kind: "url" }, "relative studio path made absolute");
eq(L.resolveSource("blob:http://127.0.0.1:8765/abc", studio), { url: "blob:http://127.0.0.1:8765/abc", kind: "blob" }, "blob url kept");
eq(L.resolveSource("  ", studio), null, "empty src");
eq(L.fileNameOf("/uploads/My%20Truck.splat#lod0=x"), "My Truck.splat", "fileNameOf decodes");
eq(L.fileNameOf("blob:http://x/abc"), "splat.splat", "fileNameOf blob");

/* names */
eq(L.editedName("truck.splat"), "truck-edited.splat", "editedName");
eq(L.editedName("truck-edited.splat"), "truck-edited.splat", "no -edited-edited");
eq(L.editedName("scan.ply"), "scan-edited.splat", "ply saves as splat");
eq(L.editedName("big.lod0.splat"), "big-edited.splat", "lod0 stem");
eq(L.editedName("../../etc/pass wd.splat"), "pass-wd-edited.splat", "no path parts, safe chars");
eq(L.editedName(""), "splat-edited.splat", "empty name");

/* save plan */
var MB = 1048576;
eq(L.planSave({ hasTarget: true, url: "/uploads/t-edited.splat", size: 5 * MB, uploaded: true }),
  { mode: "replace", src: "/uploads/t-edited.splat", needLod: false, persistent: true }, "small replace: no lod");
eq(L.planSave({ hasTarget: true, url: "/uploads/t-edited.splat", size: 40 * MB, uploaded: true }),
  { mode: "replace", src: "/uploads/t-edited.splat", needLod: true, persistent: true }, "big replace: regenerate lod");
eq(L.planSave({ hasTarget: false, url: "/uploads/t.splat", size: 40 * MB, uploaded: true }).mode, "add", "no target → add");
eq(L.planSave({ hasTarget: true, url: "blob:http://x/1", size: 40 * MB, uploaded: false }),
  { mode: "replace", src: "blob:http://x/1", needLod: false, persistent: false }, "blob fallback: no lod, not persistent");
eq(L.planSave({ hasTarget: true, url: "/uploads/a.splat", size: 31 * MB, uploaded: true, threshold: 50 * MB }).needLod, false, "custom threshold");
eq(L.planSave({ hasTarget: true, url: "/uploads/a.splat", size: L.LOD_THRESHOLD, uploaded: true }).needLod, false, "exactly 30 MB: no lod (same as IAS_SPLAT_LOD)");

/* save payload checks */
var fakeBlob = function (n) { return { size: n, arrayBuffer: function () {} }; };
eq(L.checkSave({ blob: fakeBlob(3200), format: "splat" }), "", "valid save");
eq(L.checkSave({ blob: fakeBlob(3200) }), "", "format optional");
ok(L.checkSave({ blob: fakeBlob(3201) }) !== "", "size not multiple of 32 rejected");
ok(L.checkSave({ blob: fakeBlob(0) }) !== "", "empty rejected");
ok(L.checkSave({ blob: fakeBlob(64), format: "ply" }) !== "", "ply payload rejected");
ok(L.checkSave({}) !== "", "no blob rejected");
ok(L.checkSave(null) !== "", "null rejected");
eq(L.checkSave({ blob: null, error: "No splat is open." }), "No splat is open.", "page export error is shown");

/* close */
eq(L.closeDecision(false, false), "close", "clean → close");
eq(L.closeDecision(true, false), "confirm", "dirty → confirm");
eq(L.closeDecision(true, true), "wait", "busy → wait");

/* test assets */
var tiny = path.join(testDir, "tiny.splat");
if (fs.existsSync(tiny)) {
  var t = fs.readFileSync(tiny);
  eq(t.length, 32000, "tiny.splat is 1,000 splats");
  eq(Buffer.compare(t, makeTinySplat()), 0, "tiny.splat matches the generator");
} else ok(false, "tiny.splat missing (run with --write-tiny)");
var truck = path.join(testDir, "truck.splat");
if (fs.existsSync(truck)) ok(fs.statSync(truck).size % 32 === 0, "truck.splat is whole rows");

/* index.html loads the studio side once */
var html = fs.readFileSync(path.join(pub, "index.html"), "utf8");
eq((html.match(/<script src="ias-splat-editor\.js"><\/script>/g) || []).length, 1, "index.html loads ias-splat-editor.js once");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
