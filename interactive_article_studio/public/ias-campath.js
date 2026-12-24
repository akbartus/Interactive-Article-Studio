/* ias-campath.js — one "Camera path" editor for the Camera stage (editor only, plain JS).
 *
 * Replaces the four overlapping camera tools (Ready-made / Keyframes / Draw modal /
 * Record tabs) with one panel:
 *   Saved paths (one list at the top: pick, rename, duplicate, delete)
 *   + New camera path → choose how: Ready-made (gallery first) · Point by point · Draw · Record
 *   Edit the picked path: points on the stage and in Top view, Play / scrub, Smoothness, Speed.
 *
 * Stage controls while the Camera panel is open (the reader camera is the one shown there
 * and it had NO mouse controls at all — that was the "cannot rotate" bug):
 *   drag = turn around · right-drag / Shift-drag = slide · wheel = zoom ·
 *   double-click = orbit around that spot · F = frame the scene (or the picked point's target)
 *   drag a numbered point = move it on the ground · Shift/Alt-drag = change its height ·
 *   drag the small dot = change where it looks · Delete = remove the picked point.
 *
 * Data (all optional, older projects load and play unchanged):
 *   rec.points    = [{ p:[x,y,z], t:[x,y,z] (looks at), f: frame (0-based), hold?: frames, fx?: true (time set by hand) }]
 *   rec.pathOpts  = { smooth: 0..1, speed: "slow"|"normal"|"fast" }
 *   rec.keyframes = point frames (timeline CAM markers)
 *   step_1.position / rotation are always rebuilt from the points, so the reader,
 *   the exported page and every older code path keep playing frames as before.
 * Slides (ias-slides.js): a slide's own camera view IS a point of its path ("Slide 2"
 * rows). Moving it here sets the slide's view; setting a view in Story › Slides rebuilds
 * the path through IAS.campath.rebuildRec (called from IAS.slides' rebuild).
 * Paths without rec.points (recorded, ready-made, older keyframe paths) are shown with
 * their turning points; the first edit turns them into point paths (one undo step).
 *
 * Public: IAS.campath = { refresh, addHere, removePoint, selectPoint, setTop, play, stop,
 *   anchors, build, rebuildRec, removeAtFrame, convert, newPath, state }
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.campath) return;

  var FPS = 30;
  var GAP = 12; // frames: shortest move between a slide's hold and the next point
  var SPEEDS = { slow: 0.5, normal: 1, fast: 2 };
  var COL_A = [0x2e, 0x8c, 0x99]; // path start (teal)
  var COL_B = [0xd6, 0x45, 0x2f]; // path end (press red)

  var S = {
    creating: null, // null | "ready" | "points" | "draw" | "record"
    sel: -1, // picked anchor (index into anchors())
    top: false,
    drawRoute: false,
    watch: "outside",
    play: null,
    orbit: null,
    group: null,
    sig: "",
    visSig: "",
    thumbs: {},
    warnings: [],
    active: false,
    pf: null, // preview frame (0-based) shown by the moving camera marker
    meshCache: null,
    derived: {},
    tcache: {},
  };

  /* ───────────────────────── small helpers ───────────────────────── */
  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k === "html") e.innerHTML = v;
      else if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function T() { return window.THREE; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sceneEl() { return document.querySelector("a-scene"); }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return (e && e.components && e.components["camera-movement-recorder"]) || null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function recs() { var r = recorder(); return (r && r.allRecordings) || []; }
  function curIdx() { var sc = scroller(); var i = sc ? parseInt(sc.currentRecordingIndex, 10) : -1; return isNaN(i) ? -1 : i; }
  function curRec() { var i = curIdx(); return i >= 0 ? recs()[i] || null : null; }
  function stepOf(rec) {
    if (!rec) return null;
    var k = Object.keys(rec).filter(function (x) { return x.indexOf("step_") === 0; })[0];
    return k ? rec[k] : null;
  }
  function fpsOf(rec) {
    var st = stepOf(rec), r = st && +st.frameRate;
    if (!(r > 0) && st && +st.duration > 0 && +st.frameCount > 0) r = st.frameCount / st.duration;
    return r > 0 ? r : FPS;
  }
  function frames(rec) { var st = stepOf(rec); return st && st.position ? st.position.length : 0; }
  function secs(f, rec) { return (f / fpsOf(rec)).toFixed(1) + " s"; }
  function toast(msg, o) { try { if (IAS.toast) IAS.toast(msg, o || {}); } catch (e) {} }
  function capture(label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
  function poke() { try { window.IAS_PERF && IAS_PERF.poke && IAS_PERF.poke(); } catch (e) {} }
  function panelOpen() { var p = $("camera-panel"); return !!(p && p.style.display === "block"); }
  function V(a) { return new (T().Vector3)(+a[0] || 0, +a[1] || 0, +a[2] || 0); }
  function arr(v) { return [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]; }
  function D2R(d) { return (d * Math.PI) / 180; }
  function quatOf(r) {
    var THREE = T();
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(D2R(+r[0] || 0), D2R(+r[1] || 0), D2R(+r[2] || 0), "YXZ"));
  }
  function fwdOf(r) { return new (T().Vector3)(0, 0, -1).applyQuaternion(quatOf(r)); }
  var _M = null;
  function lookRot(p, t) {
    var THREE = T();
    if (!_M) _M = new THREE.Matrix4();
    var eye = V(p), tg = V(t);
    if (Math.abs(tg.x - eye.x) < 1e-4 && Math.abs(tg.z - eye.z) < 1e-4) tg.z -= 1e-3;
    _M.lookAt(eye, tg, new THREE.Vector3(0, 1, 0));
    var e = new THREE.Euler().setFromRotationMatrix(_M, "YXZ");
    return [+(e.x * 180 / Math.PI).toFixed(3), +(e.y * 180 / Math.PI).toFixed(3), 0];
  }
  function ease(u) { return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
  function smoothOf(rec) { var o = rec && rec.pathOpts; return o && o.smooth != null ? clamp(+o.smooth, 0, 1) : 0.6; }
  function speedOf(rec) { var o = rec && rec.pathOpts; return (o && SPEEDS[o.speed] && o.speed) || "normal"; }
  function kindOf(rec) {
    if (!rec) return "";
    if (Array.isArray(rec.points)) return "points";
    if (rec.cinema) return "ready";
    if (Array.isArray(rec.keyframes) && rec.keyframes.length) return "keys";
    return "recorded";
  }
  var KIND_WORD = { points: "Point by point", ready: "Ready-made", keys: "Point by point (older)", recorded: "Moved by hand" };

  /* ───────────────────────── scene probing ───────────────────────── */
  function isHelper(o) { return !!(o && o.userData && o.userData.iasCampath); }
  function sceneMeshes() {
    var now = performance.now();
    if (S.meshCache && now - S.meshCache.t < 2500) return S.meshCache.list;
    var s = sceneEl(), list = [];
    if (s && s.object3D) s.object3D.traverse(function (o) {
      if (!o.isMesh || !o.visible || isHelper(o)) return;
      if (o.userData && o.userData.iasSplat) return;
      var g = o.geometry;
      if (!g) return;
      if (!g.boundingSphere) try { g.computeBoundingSphere(); } catch (e) { return; }
      var sc = o.getWorldScale ? o.getWorldScale(new (T().Vector3)()) : { x: 1, y: 1, z: 1 };
      var rad = g.boundingSphere ? g.boundingSphere.radius * Math.max(sc.x, sc.y, sc.z) : 0;
      // the sky dome (a huge sphere seen from inside), not large floors
      if (rad > 400 && (/Sphere/.test(g.type || "") || (o.el && o.el.tagName === "A-SKY") || (o.parent && o.parent.el && o.parent.el.tagName === "A-SKY"))) return;
      var m = o.material;
      if (m && !Array.isArray(m) && ((m.transparent && m.opacity < 0.2) || m.visible === false)) return;
      if (list.length < 4000) list.push(o);
    });
    S.meshCache = { t: now, list: list };
    return list;
  }
  var _ray = null;
  function cast(origin, dir, far) {
    var THREE = T();
    if (!_ray) _ray = new THREE.Raycaster();
    _ray.set(origin, dir.clone().normalize());
    _ray.near = 0.01; _ray.far = far || 500;
    try { var hit = _ray.intersectObjects(sceneMeshes(), false)[0]; return hit || null; } catch (e) { return null; }
  }
  function castAll(origin, dir, far) {
    var THREE = T();
    if (!_ray) _ray = new THREE.Raycaster();
    _ray.set(origin, dir.clone().normalize());
    _ray.near = 0.01; _ray.far = far || 500;
    try { return _ray.intersectObjects(sceneMeshes(), false); } catch (e) { return []; }
  }
  function groundAt(x, z, fromY) {
    var THREE = T();
    var hit = cast(new THREE.Vector3(x, fromY != null ? fromY : 200, z), new THREE.Vector3(0, -1, 0), 1000);
    return hit ? hit.point.y : 0;
  }
  function sceneBox() {
    var now = performance.now();
    if (S.boxCache && now - S.boxCache.t < 3000) return S.boxCache.box;
    var box = sceneBox0();
    S.boxCache = { t: now, box: box };
    return box;
  }
  function sceneBox0() {
    var THREE = T(), box = new THREE.Box3();
    try {
      var tg = IAS.cinema && IAS.cinema.shots && IAS.cinema.shots.targets ? IAS.cinema.shots.targets() : [];
      var bs = [];
      tg.forEach(function (t) {
        var b = new THREE.Box3().setFromObject(t.el.object3D);
        if (!b.isEmpty() && isFinite(b.min.x)) { var sz = b.getSize(new THREE.Vector3()).length(); if (sz < 800) bs.push({ b: b, s: sz }); }
      });
      // floors and backdrops are much bigger than the things the story is about: leave them out
      var sizes = bs.map(function (x) { return x.s; }).sort(function (a, b) { return a - b; });
      var med = sizes.length ? sizes[sizes.length >> 1] : 0;
      bs.forEach(function (x) { if (bs.length < 3 || x.s <= Math.max(med * 8, 2)) box.union(x.b); });
    } catch (e) {}
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(8, 2, 8));
    return box;
  }
  function sceneRadius() { var b = sceneBox(); return Math.max(1, b.getSize(new (T().Vector3)()).length() / 2); }
  // how far ahead a view looks: what it sees in the middle, else a sensible distance
  function lookDist(p, dir) {
    var hit = cast(V(p), dir, 300);
    if (hit && hit.distance > 0.2) return hit.distance;
    var c = sceneBox().getCenter(new (T().Vector3)());
    var d = c.clone().sub(V(p)).dot(dir.clone().normalize());
    return d > 0.5 ? d : 4;
  }
  function targetOfView(p, r) {
    var k = p.map(function (n) { return (+n).toFixed(2); }).join(",") + "|" + r.map(function (n) { return (+n).toFixed(1); }).join(",");
    if (S.tcache[k]) return S.tcache[k];
    var dir = fwdOf(r);
    var t = arr(V(p).addScaledVector(dir, lookDist(p, dir)));
    S.tcache[k] = t;
    return t;
  }

  /* ───────────────────────── slides of the shown path ───────────────────────── */
  function slideRows() { try { return (IAS.slides && IAS.slides.rows && IAS.slides.rows()) || []; } catch (e) { return []; } }
  function startOf(row) { return parseInt((row.querySelector(".frameNumber") || {}).value, 10) || 0; }
  function durOf(row) { return parseInt((row.querySelector(".durationFrames") || {}).value, 10) || 0; }
  function slidesEnd() {
    var m = 0;
    slideRows().forEach(function (r) { if (startOf(r) > 0) m = Math.max(m, startOf(r) + durOf(r)); });
    return m;
  }
  function slideAnchors(rec) {
    if (!rec || rec !== curRec() || !IAS.slides || !IAS.slides.camOf) return [];
    var out = [];
    slideRows().forEach(function (row, i) {
      var c = IAS.slides.camOf(row);
      var st = startOf(row);
      if (!c || !c.v || !(st > 0)) return;
      out.push({ kind: "slide", row: row, slide: i, p: c.v.p.map(Number), r: c.v.r.map(Number), t: c.t || targetOfView(c.v.p, c.v.r), f: st - 1, hold: Math.max(1, durOf(row)), move: c.move, fx: true });
    });
    return out;
  }

  /* ───────────────────────── points model ───────────────────────── */
  // every place the path stops by: its own points + views of its slides, in time order
  // what a point is called: its own points 1, 2, 3… in order; slide views S1, S2…
  function badge(A, i) {
    var a = A[i];
    if (!a) return "";
    if (a.kind === "slide") return "S" + (a.slide + 1);
    var n = 0;
    for (var k = 0; k <= i; k++) if (A[k].kind !== "slide") n++;
    return String(n);
  }
  function nameOf2(A, i) {
    var a = A[i];
    if (!a) return "";
    return a.kind === "slide" ? "Stop " + (a.slide + 1) : (a.kind === "derived" ? "Turning point " : "Point ") + badge(A, i);
  }
  function anchors(rec) {
    rec = rec || curRec();
    if (!rec) return [];
    var list;
    if (Array.isArray(rec.points)) {
      list = rec.points.map(function (pt, i) {
        return { kind: "pt", i: i, ref: pt, p: pt.p, t: pt.t, f: +pt.f || 0, hold: +pt.hold || 0, fx: !!pt.fx };
      }).concat(slideAnchors(rec));
    } else {
      list = derive(rec).map(function (d, i) { return { kind: "derived", i: i, p: d.p, t: d.t, f: d.f, hold: 0, fx: true }; });
    }
    list.sort(function (a, b) { return a.f - b.f || (a.kind === "slide" ? -1 : 1); });
    return list;
  }
  // turning points of a path that has none (recorded / ready-made / older keyframes)
  function derive(rec) {
    var st = stepOf(rec), n = frames(rec);
    if (!n) return [];
    var key = n + ":" + JSON.stringify(st.position[0]) + JSON.stringify(st.position[n - 1]) + JSON.stringify(st.position[n >> 1]) + JSON.stringify(st.rotation[n >> 1]) + (rec.keyframes || "");
    var c = S.derived[rec.uid || rec.name || "?"];
    if (c && c.key === key) return c.list;
    var fl = [];
    if (Array.isArray(rec.keyframes) && rec.keyframes.length) fl = rec.keyframes.map(function (f) { return clamp(Math.round(+f), 0, n - 1); });
    else {
      // older "Keyframes" tab paths: 120 frames per segment, the point repeated at each seam
      var same = function (a, b) { return a && b && String(a) === String(b); };
      var reg = n % 120 === 0, dups = [];
      for (var i = 0; i < n - 1 && reg; i++) if (same(st.position[i], st.position[i + 1]) && same(st.rotation[i], st.rotation[i + 1])) { if ((i + 1) % 120 !== 0) reg = false; else dups.push(i + 1); }
      if (reg && dups.length) fl = [0].concat(dups, [n - 1]);
      else fl = simplify(st, n);
    }
    var list = [], seen = {};
    fl.forEach(function (f) {
      if (seen[f]) return;
      seen[f] = 1;
      var p = st.position[f].map(Number), r = (st.rotation[f] || [0, 0, 0]).map(Number);
      list.push({ p: p, t: targetOfView(p, r), f: f });
    });
    // a path that never moves: one point
    if (list.length === 2 && String(list[0].p) === String(list[1].p) && String(st.rotation[0]) === String(st.rotation[n - 1])) list.pop();
    S.derived[rec.uid || rec.name || "?"] = { key: key, list: list };
    return list;
  }
  function simplify(st, n) {
    var P = st.position, R = st.rotation;
    var THREE = T(), box = new THREE.Box3();
    for (var i = 0; i < n; i += Math.max(1, n >> 6)) box.expandByPoint(V(P[i]));
    var ext = Math.max(0.2, box.getSize(new THREE.Vector3()).length());
    var eps = ext * 0.04, angle = 35, out;
    for (var tries = 0; tries < 8; tries++) {
      var keep = {};
      keep[0] = keep[n - 1] = 1;
      (function rdp(a, b) {
        var A = V(P[a]), B = V(P[b]), ab = B.clone().sub(A), L = ab.lengthSq(), best = -1, bi = -1;
        for (var k = a + 1; k < b; k++) {
          var X = V(P[k]), t = L > 1e-9 ? clamp(X.clone().sub(A).dot(ab) / L, 0, 1) : 0;
          var d = X.distanceTo(A.clone().addScaledVector(ab, t));
          if (d > best) { best = d; bi = k; }
        }
        if (best > eps && bi > 0) { keep[bi] = 1; rdp(a, bi); rdp(bi, b); }
      })(0, n - 1);
      // where the camera turns a lot without moving much
      var last = 0, f0 = fwdOf(R[0] || [0, 0, 0]);
      for (var k = 1; k < n; k++) {
        if (keep[k]) { last = k; f0 = fwdOf(R[k] || [0, 0, 0]); continue; }
        var f1 = fwdOf(R[k] || [0, 0, 0]);
        if ((f0.angleTo(f1) * 180) / Math.PI > angle && k - last > 8) { keep[k] = 1; last = k; f0 = f1; }
      }
      out = Object.keys(keep).map(Number).sort(function (a, b) { return a - b; });
      if (out.length <= 10) break;
      eps *= 1.6; angle *= 1.4;
    }
    return out;
  }
  // a path without points becomes a point path (keeps its timing at the turning points)
  function convert(rec, silent) {
    if (!rec || Array.isArray(rec.points)) return false;
    var sl = slideAnchors(rec);
    var pts = derive(rec).filter(function (d) {
      return !sl.some(function (s) { return d.f >= s.f - 2 && d.f <= s.f + s.hold + 2; });
    }).map(function (d) { return { p: d.p.slice(), t: d.t.slice(), f: d.f, fx: true }; });
    if (!pts.length && !sl.length) { var st = stepOf(rec); if (!st || !st.position.length) return false; }
    rec.points = pts;
    rec.pathOpts = rec.pathOpts || { smooth: 0.6, speed: "normal" };
    if (!silent) toast("This path can now be edited point by point. Undo (Ctrl/⌘+Z) brings back the old one.", { kind: "info", timeout: 5000 });
    return true;
  }
  function editable(rec) {
    rec = rec || curRec();
    if (!rec) return null;
    if (!Array.isArray(rec.points)) convert(rec);
    return rec;
  }

  /* ───────────────────────── timing + frames ───────────────────────── */
  function baseSpeed() { return clamp(sceneRadius() * 0.3, 0.4, 25); } // m/s at "Normal"
  function segFrames(a, b, rec) {
    var fps = fpsOf(rec), v = baseSpeed() * SPEEDS[speedOf(rec)];
    var d = V(a.p).distanceTo(V(b.p));
    var ang = (fwdOf(lookRot(a.p, a.t)).angleTo(fwdOf(lookRot(b.p, b.t))) * 180) / Math.PI;
    var s = Math.max(1, d / v, ang / (50 * SPEEDS[speedOf(rec)]));
    return Math.round(s * fps);
  }
  // auto-timed points: spread between fixed ones by distance; after the last fixed one, by Speed
  function retime(rec) {
    if (!Array.isArray(rec.points)) return;
    // a slide holds its view while it is on screen: points inside that time move just after it
    var SL = slideAnchors(rec);
    for (var pass = 0; pass < 3 && SL.length; pass++) {
      var moved = false;
      rec.points.forEach(function (p) {
        SL.forEach(function (s2) {
          if (p.f >= s2.f - 2 && p.f < s2.f + s2.hold + GAP) { p.f = s2.f + s2.hold + GAP; moved = true; }
        });
      });
      if (!moved) break;
    }
    var A = anchors(rec);
    if (!A.length) return;
    var fixed = function (a, i) { return a.kind === "slide" || a.fx || i === 0; };
    if (A[0].kind === "pt" && !A[0].fx) A[0].ref.f = A[0].f = 0;
    var i = 0;
    while (i < A.length) {
      var j = i + 1;
      while (j < A.length && !fixed(A[j], j)) j++;
      var startE = A[i].f + (A[i].hold || 0);
      if (j < A.length && j > i + 1) {
        // auto points between two fixed ones
        var w = [], tot = 0;
        for (var k = i; k < j; k++) { var wk = segFrames(A[k], A[k + 1], rec); w.push(wk); tot += wk; }
        var span = Math.max(6 * (j - i), A[j].f - startE), acc = 0;
        for (k = i + 1; k < j; k++) {
          acc += w[k - i - 1];
          A[k].f = Math.round(startE + (span * acc) / tot);
          A[k].ref.f = A[k].f;
        }
      } else if (j >= A.length) {
        for (k = i + 1; k < A.length; k++) {
          A[k].f = A[k - 1].f + (A[k - 1].hold || 0) + segFrames(A[k - 1], A[k], rec);
          A[k].ref.f = A[k].f;
        }
      }
      i = j;
    }
    rec.points.sort(function (a, b) { return a.f - b.f; });
  }
  // rebuild the frames the reader plays from the points (+ slide views)
  function build(rec) {
    var THREE = T();
    if (!rec || !THREE || !Array.isArray(rec.points)) return false;
    var A = anchors(rec);
    if (!A.length) return false;
    var fps = fpsOf(rec), s = smoothOf(rec);
    A.forEach(function (a, i) {
      var nx = A[i + 1];
      a.e = a.f + (a.hold || 0);
      if (nx) a.e = Math.min(a.e, Math.max(a.f, nx.f - GAP));
      if (!a.t) a.t = a.r ? targetOfView(a.p, a.r) : arr(V(a.p).add(new THREE.Vector3(0, 0, -4)));
    });
    var last = A[A.length - 1];
    var N = Math.max(last.e + 1, slidesEnd(), A.length === 1 ? Math.round(fps * 2) : 2);
    var P = A.map(function (a) { return V(a.p); }), TG = A.map(function (a) { return V(a.t); });
    var m = A.length;
    var cp = m >= 2 ? new THREE.CatmullRomCurve3(P, false, "centripetal") : null;
    var ct = m >= 2 ? new THREE.CatmullRomCurve3(TG, false, "centripetal") : null;
    var pos = new Array(N), rot = new Array(N);
    var p = new THREE.Vector3(), t = new THREE.Vector3(), q1 = new THREE.Vector3(), q2 = new THREE.Vector3();
    var seg = 0;
    for (var f = 0; f < N; f++) {
      while (seg < m - 1 && A[seg + 1].f <= f) seg++;
      var a = A[seg];
      var view;
      if (f < A[0].f || seg >= m - 1 || f <= a.e) {
        var hA = f < A[0].f ? A[0] : a;
        view = { p: hA.p, r: hA.kind === "slide" && hA.r ? hA.r : lookRot(hA.p, hA.t) };
      } else {
        var b = A[seg + 1];
        var u = clamp((f - a.e) / Math.max(1, b.f - a.e), 0, 1);
        if (b.move === "cut") {
          var bb = u < 0.5 ? a : b;
          view = { p: bb.p, r: bb.kind === "slide" && bb.r ? bb.r : lookRot(bb.p, bb.t) };
        } else {
          var k = lerp(ease(u), u, s);
          p.copy(P[seg]).lerp(P[seg + 1], k);
          t.copy(TG[seg]).lerp(TG[seg + 1], k);
          if (s > 0 && cp) {
            cp.getPoint((seg + k) / (m - 1), q1);
            ct.getPoint((seg + k) / (m - 1), q2);
            p.lerp(q1, s); t.lerp(q2, s);
          }
          view = { p: arr(p), r: lookRot(arr(p), arr(t)) };
        }
      }
      pos[f] = view.p.map(function (n) { return +(+n).toFixed(4); });
      rot[f] = view.r.map(function (n) { return +(+n).toFixed(3); });
    }
    var st = stepOf(rec);
    if (!st) st = rec.step_1 = {};
    st.position = pos;
    st.rotation = rot;
    st.frameCount = N;
    st.frameRate = fps;
    st.duration = N / fps;
    ["fov", "focus"].forEach(function (k) { if (Array.isArray(st[k]) && st[k].length !== N) delete st[k]; });
    rec.keyframes = A.map(function (x) { return x.f; });
    if (rec.cinema) delete rec.cinema;
    return true;
  }
  function reload(rec) {
    var sc = scroller(), i = recs().indexOf(rec);
    if (sc && i >= 0 && i === curIdx()) {
      try { sc.loadRecording(i); } catch (e) {}
    }
    try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
    try { var r = recorder(); r && r.updateRecordingInfo && r.updateRecordingInfo(); } catch (e) {}
  }
  // after every edit: timing, frames, timeline, slides, undo step, stage + panel
  function commit(label, opts) {
    var rec = curRec();
    if (!rec) return;
    if (!(opts && opts.noRetime)) retime(rec);
    build(rec);
    reload(rec);
    try { document.dispatchEvent(new CustomEvent("ias:paths-changed", { detail: { source: "campath" } })); } catch (e) {}
    if (label) capture(label);
    S.sig = "";
    scheduleWarn();
    refresh();
  }
  // IAS.slides' rebuild() hands point paths over here (a slide view changed / slides moved)
  function rebuildRec(rec) {
    if (!rec || !Array.isArray(rec.points)) return false;
    retime(rec);
    build(rec);
    S.sig = "";
    scheduleWarn();
    setTimeout(refresh, 0);
    return true;
  }

  /* ───────────────────────── editing actions ───────────────────────── */
  function stageCam() { var sc = scroller(); return sc && sc.el && sc.el.object3D; }
  function currentView() {
    var o = stageCam();
    if (!o) return null;
    o.updateMatrixWorld();
    var THREE = T(), p = new THREE.Vector3(), q = new THREE.Quaternion();
    o.getWorldPosition(p); o.getWorldQuaternion(q);
    var dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    var d = S.orbit && S.orbit.center ? Math.max(0.3, S.orbit.center.distanceTo(p)) : lookDist(arr(p), dir);
    return { p: arr(p), t: arr(p.clone().addScaledVector(dir, d)) };
  }
  function addHere() {
    var rec = curRec();
    if (!rec) { newPath("points"); return; }
    editable(rec);
    var v = currentView();
    if (!v) return;
    var A = anchors(rec), sel = A[S.sel], f;
    if (sel) {
      var nx = A[S.sel + 1];
      f = nx ? Math.round(((sel.f + (sel.hold || 0)) + nx.f) / 2) : sel.f + (sel.hold || 0) + 1;
    } else f = A.length ? A[A.length - 1].f + (A[A.length - 1].hold || 0) + 1 : 0;
    var pt = { p: v.p, t: v.t, f: f };
    rec.points.push(pt);
    retime(rec);
    commit("Camera point added", { noRetime: true });
    S.sel = indexOfPoint(pt);
    refresh();
    toast(nameOf2(anchors(rec), S.sel) + " added at " + secs(pt.f, rec) + ".", { kind: "success", timeout: 2200 });
  }
  // the same anchor after the list was rebuilt (a path turned into points keeps the frames)
  function sameAnchor(a0, i) {
    var A = anchors(), best = null, bd = 1e9;
    A.forEach(function (x) {
      var d = Math.abs(x.f - a0.f) + (a0.row && x.row === a0.row ? -1000 : 0);
      if (d < bd) { bd = d; best = x; }
    });
    return bd <= 1 || bd < -900 ? best : A[i] || null;
  }
  function indexOfPoint(pt) { var A = anchors(); for (var i = 0; i < A.length; i++) if (A[i].ref === pt) return i; return -1; }
  function indexOfRow(row) { var A = anchors(); for (var i = 0; i < A.length; i++) if (A[i].row === row) return i; return -1; }
  function removePoint(i) {
    var rec = editable();
    var A = anchors(rec), a = A[i == null ? S.sel : i];
    if (!a) return false;
    if (a.kind === "slide") {
      if (IAS.slides && IAS.slides.clearView) IAS.slides.clearView(a.row);
      S.sel = -1;
      refresh();
      return true;
    }
    if (A.length <= 1) { toast("A path needs at least one point. Delete the whole path in Saved paths instead.", { kind: "info" }); return false; }
    rec.points.splice(rec.points.indexOf(a.ref), 1);
    S.sel = Math.min(i == null ? S.sel : i, anchors(rec).length - 1);
    commit("Camera point deleted");
    toast("Point deleted · Undo", { kind: "info", timeout: 5000, action: { label: "Undo", onClick: function () { IAS.history && IAS.history.undo(); } } });
    return true;
  }
  // write a new pose into a point (or a slide's view)
  function setPose(a, p, t, label) {
    if (!a) return;
    if (a.kind === "slide") {
      var c = IAS.slides.camOf(a.row);
      c.v = { p: p.slice(), r: lookRot(p, t) };
      c.t = t.slice();
      c.none = false;
    } else if (a.ref) { a.ref.p = p.slice(); a.ref.t = t.slice(); }
    commit(label);
  }
  function updateToView(i) {
    var rec = editable();
    var a = anchors(rec)[i];
    var v = currentView();
    if (!a || !v) return;
    setPose(a, v.p, v.t, "Camera point updated");
    toast(nameOf2(anchors(rec), i) + " now uses the current view.", { kind: "success", timeout: 2200 });
  }
  function goTo(i) {
    var a = anchors()[i], o = stageCam();
    if (!a || !o) return;
    stopPlay();
    o.position.copy(V(a.p));
    o.quaternion.copy(quatOf(a.kind === "slide" && a.r ? a.r : lookRot(a.p, a.t)));
    o.updateMatrixWorld();
    if (S.orbit) S.orbit.center = V(a.t);
    S.sel = i;
    poke();
    refresh();
  }
  // ↑ / ↓: the point swaps its place (view) with its neighbour; times stay
  function reorder(i, dir) {
    var rec = editable();
    var A = anchors(rec), a = A[i], b = A[i + dir];
    if (!a || !b) return;
    var pa = { p: a.p.slice(), t: a.t.slice() }, pb = { p: b.p.slice(), t: b.t.slice() };
    [[a, pb], [b, pa]].forEach(function (x) {
      var an = x[0], v = x[1];
      if (an.kind === "slide") { var c = IAS.slides.camOf(an.row); c.v = { p: v.p, r: lookRot(v.p, v.t) }; c.t = v.t; }
      else { an.ref.p = v.p; an.ref.t = v.t; }
    });
    S.sel = i + dir;
    commit("Camera points reordered", { noRetime: true });
  }
  function setTime(i, seconds) {
    var rec = editable();
    var a = anchors(rec)[i];
    if (!a || a.kind !== "pt" || !(seconds >= 0)) return;
    a.ref.f = Math.round(seconds * fpsOf(rec));
    a.ref.fx = true;
    commit("Camera point time");
    S.sel = indexOfPoint(a.ref);
    refresh();
  }
  // a point shows with a slide: it becomes that slide's view (and the other way round)
  function linkSlide(i, slideIdx) {
    var rec = editable();
    var a = anchors(rec)[i];
    if (!a) return;
    var rows = slideRows();
    if (a.kind === "slide" && slideIdx < 0) {
      // keep the view as a free point at the same moment
      rec.points.push({ p: a.p.slice(), t: a.t.slice(), f: a.f, fx: true });
      var c0 = IAS.slides.camOf(a.row);
      c0.v = null; c0.none = false;
      commit("Point unlinked from camera stop");
      return;
    }
    var row = rows[slideIdx];
    if (!row) return;
    var c = IAS.slides.camOf(row);
    c.v = { p: a.p.slice(), r: lookRot(a.p, a.t) };
    c.t = a.t.slice();
    c.none = false;
    if (a.kind === "slide") { var co = IAS.slides.camOf(a.row); co.v = null; co.none = true; }
    else rec.points.splice(rec.points.indexOf(a.ref), 1);
    commit("Point linked to camera stop " + (slideIdx + 1));
    S.sel = indexOfRow(row);
    refresh();
  }
  // presets for every point: height and where it looks
  function applyHeight(kind) {
    var rec = editable();
    var A = anchors(rec);
    if (!A.length) return;
    var R = sceneRadius();
    A.forEach(function (a) {
      var g = groundAt(a.p[0], a.p[2], Math.max(a.p[1], sceneBox().max.y + 5));
      var y = kind === "eye" ? g + 1.6 : kind === "drone" ? g + Math.max(6, R * 1.3) : g + 0.6;
      var dy = y - a.p[1];
      var np = [a.p[0], +y.toFixed(3), a.p[2]];
      var nt = a.t.slice();
      if (kind !== "keep") nt[1] = +(a.t[1] + (kind === "drone" ? 0 : dy)).toFixed(3);
      if (a.kind === "slide") { var c = IAS.slides.camOf(a.row); c.v = { p: np, r: lookRot(np, nt) }; c.t = nt; }
      else { a.ref.p = np; a.ref.t = nt; }
    });
    commit(kind === "eye" ? "Camera at eye level" : kind === "drone" ? "Camera up high" : "Camera low");
  }
  function applyLook(mode, targetId) {
    var rec = editable();
    var A = anchors(rec);
    if (!A.length) return;
    var c = null;
    if (mode === "object") {
      var el = targetId ? document.getElementById(targetId) : null;
      if (el) { var THREE = T(), b = new THREE.Box3().setFromObject(el.object3D); if (!b.isEmpty()) c = arr(b.getCenter(new THREE.Vector3())); }
      if (!c) c = arr(sceneBox().getCenter(new (T().Vector3)()));
    }
    A.forEach(function (a, i) {
      var t;
      if (c) t = c.slice();
      else {
        var nx = A[i + 1], pv = A[i - 1];
        var dir = nx ? V(nx.p).sub(V(a.p)) : pv ? V(a.p).sub(V(pv.p)) : fwdOf(lookRot(a.p, a.t));
        dir.y = 0;
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        t = arr(V(a.p).addScaledVector(dir.normalize(), Math.max(2, sceneRadius() * 0.5)));
        t[1] = +(a.p[1] - 0.15).toFixed(3);
      }
      if (a.kind === "slide") { var cc = IAS.slides.camOf(a.row); cc.v = { p: a.p.slice(), r: lookRot(a.p, t) }; cc.t = t; }
      else a.ref.t = t;
    });
    commit(mode === "object" ? "Camera looks at the object" : "Camera looks ahead", { noRetime: true });
  }
  function setOpt(key, val) {
    var rec = editable();
    if (!rec) return;
    rec.pathOpts = rec.pathOpts || {};
    rec.pathOpts[key] = val;
    if (key === "speed") rec.points.forEach(function (p) { if (p.fx && p !== rec.points[0]) delete p.fx; }); // Speed re-times hand-set points too
    commit(key === "speed" ? "Camera speed" : "Camera smoothness", { noRetime: key !== "speed" });
  }
  // Draw: a route drawn in Top view becomes a few points (eye level, looking ahead)
  function fromStroke(pts2d) {
    var rec = editable();
    if (!rec || pts2d.length < 2) return;
    var THREE = T();
    // simplify the stroke (Ramer-Douglas-Peucker on x/z)
    var L = 0;
    for (var i = 1; i < pts2d.length; i++) L += Math.hypot(pts2d[i][0] - pts2d[i - 1][0], pts2d[i][1] - pts2d[i - 1][1]);
    var eps = Math.max(0.05, L * 0.04), keep;
    for (var tries = 0; tries < 8; tries++) {
      var k = {}; k[0] = k[pts2d.length - 1] = 1;
      (function rdp(a, b) {
        var ax = pts2d[a][0], az = pts2d[a][1], bx = pts2d[b][0], bz = pts2d[b][1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, best = -1, bi = -1;
        for (var j = a + 1; j < b; j++) {
          var t = l2 > 1e-9 ? clamp(((pts2d[j][0] - ax) * dx + (pts2d[j][1] - az) * dz) / l2, 0, 1) : 0;
          var d = Math.hypot(pts2d[j][0] - (ax + dx * t), pts2d[j][1] - (az + dz * t));
          if (d > best) { best = d; bi = j; }
        }
        if (best > eps && bi > 0) { k[bi] = 1; rdp(a, bi); rdp(bi, b); }
      })(0, pts2d.length - 1);
      keep = Object.keys(k).map(Number).sort(function (a, b) { return a - b; });
      if (keep.length <= 8) break;
      eps *= 1.5;
    }
    var prevY = null;
    var A0 = anchors(rec).filter(function (a) { return a.kind === "pt"; });
    if (A0.length) prevY = A0[0].p[1] - groundAt(A0[0].p[0], A0[0].p[2], A0[0].p[1] + 2);
    var lift = prevY != null && prevY > 0.3 ? prevY : 1.6;
    var top = sceneBox().max.y + 5;
    var P = keep.map(function (j) {
      var x = pts2d[j][0], z = pts2d[j][1];
      return [+x.toFixed(3), +(groundAt(x, z, top) + lift).toFixed(3), +z.toFixed(3)];
    });
    rec.points = P.map(function (p, j) {
      var nx = P[j + 1], pv = P[j - 1];
      var dir = nx ? V(nx).sub(V(p)) : V(p).sub(V(pv));
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
      var t = arr(V(p).addScaledVector(dir.normalize(), Math.max(2, sceneRadius() * 0.5)));
      t[1] = +(p[1] - 0.15).toFixed(3);
      return { p: p, t: t, f: 0 };
    });
    S.sel = 0;
    commit("Camera route drawn");
    toast("Route turned into " + P.length + " points. Set the height and what the camera looks at below the list.", { kind: "success", timeout: 5000 });
  }

  /* ───────────────────────── paths: new / pick / duplicate ───────────────────────── */
  function refreshSelectors() {
    try { if (typeof window.iasRefreshPathSelectors === "function") window.iasRefreshPathSelectors(); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:paths-changed", { detail: { source: "campath" } })); } catch (e) {}
  }
  function pickPath(i) {
    stopPlay();
    var r = recorder();
    if (!r || !recs()[i]) return;
    var sel = $("saved-recordings-select");
    if (sel) { sel.value = String(i); sel.dispatchEvent(new Event("change", { bubbles: true })); }
    else r.selectedRecordingIndex = i;
    try { IAS.timeline && IAS.timeline.selectPath && IAS.timeline.selectPath(i); } catch (e) {}
    S.sel = -1;
    S.sig = "";
    setTimeout(function () {
      try { IAS.timeline && IAS.timeline.seek && IAS.timeline.seek(1); } catch (e) {}
      refresh();
    }, 60);
  }
  function uniqueName(base) {
    var names = recs().map(function (x) { return x.name; }), n = 1, name = base + " " + n;
    while (names.indexOf(name) >= 0) name = base + " " + ++n;
    return name;
  }
  function pushPath(rec, label) {
    var r = recorder();
    if (!r) return -1;
    rec.uid = rec.uid || "path-" + Date.now().toString(36);
    rec.timestamp = rec.timestamp || new Date().toLocaleString();
    r.allRecordings.push(rec);
    var i = r.allRecordings.length - 1;
    refreshSelectors();
    pickPath(i);
    setTimeout(function () { capture(label || "New camera path"); }, 120);
    return i;
  }
  // a new point path that starts at the current view
  function newPath(kind) {
    var v = currentView() || { p: [0, 1.6, 4], t: [0, 1, 0] };
    var rec = { name: uniqueName(kind === "draw" ? "Drawn path" : "Point path"), step_1: { position: [], rotation: [], frameCount: 0, frameRate: FPS, duration: 0 }, points: [{ p: v.p, t: v.t, f: 0 }], pathOpts: { smooth: 0.6, speed: "normal" } };
    build(rec);
    var i = pushPath(rec, "New camera path");
    S.creating = null;
    S.sel = 0;
    if (kind === "draw") { S.drawRoute = true; setTop(true); }
    refresh();
    toast(kind === "draw" ? "Drag a line on the map for the camera's route." : "Path made with its first point. Move the view on the stage, then “+ Add point here”.", { kind: "info", timeout: 6000 });
    return i;
  }
  function duplicatePath(i) {
    var src = recs()[i];
    if (!src) return;
    var copy = JSON.parse(JSON.stringify(src));
    delete copy.slideCams; // the copy has no slides of its own
    copy.uid = "path-" + Date.now().toString(36);
    copy.name = uniqueName((src.name || "Camera path") + " copy").replace(/ 1$/, "");
    if (Array.isArray(copy.points) && Array.isArray(src.points)) {
      // slide views of the original stay as points in the copy
      var sl = recs()[curIdx()] === src ? slideAnchors(src) : [];
      sl.forEach(function (a) { copy.points.push({ p: a.p.slice(), t: a.t.slice(), f: a.f, hold: a.hold, fx: true }); });
      copy.points.sort(function (a, b) { return a.f - b.f; });
    }
    pushPath(copy, "Duplicated camera path “" + src.name + "”");
    toast("Duplicated as “" + copy.name + "”.", { kind: "success", timeout: 2500 });
  }

  /* ───────────────────────── 3D helpers on the stage ───────────────────────── */
  // the route seen from a camera standing on it would be a tunnel: parts of the route
  // closer to the stage camera than uFade are not drawn
  var FADE = { uCam: { value: null }, uFade: { value: 1 } };
  function basic(o, fade) {
    var m = new (T().MeshBasicMaterial)(o);
    m.toneMapped = false; m.fog = false;
    if (fade) {
      if (!FADE.uCam.value) FADE.uCam.value = new (T().Vector3)();
      m.onBeforeCompile = function (sh) {
        sh.uniforms.uCam = FADE.uCam;
        sh.uniforms.uFade = FADE.uFade;
        sh.vertexShader = "varying vec3 vCpW;\n" + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvCpW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
        sh.fragmentShader = "uniform vec3 uCam;\nuniform float uFade;\nvarying vec3 vCpW;\n" + sh.fragmentShader.replace("void main() {", "void main() {\nif (distance(vCpW, uCam) < uFade) discard;");
      };
      m.customProgramCacheKey = function () { return "iascp-fade"; };
    }
    return m;
  }
  function tag(o) { o.traverse(function (c) { c.userData.iasCampath = true; c.raycast = function () {}; }); return o; }
  function spriteTex(draw, size) {
    var c = document.createElement("canvas");
    c.width = c.height = size || 64;
    draw(c.getContext("2d"), c.width);
    var tx = new (T().CanvasTexture)(c);
    tx.colorSpace = T().SRGBColorSpace || tx.colorSpace;
    return tx;
  }
  function numberSprite(label, fill, ring) {
    var THREE = T();
    var tx = spriteTex(function (g, s) {
      g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 3, 0, Math.PI * 2);
      g.fillStyle = fill; g.fill();
      g.lineWidth = 4; g.strokeStyle = ring || "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.font = "bold " + (label.length > 2 ? 22 : 30) + "px Inter Tight, system-ui, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, s / 2, s / 2 + 1);
    });
    var m = new THREE.SpriteMaterial({ map: tx, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true });
    m.toneMapped = false;
    var sp = new THREE.Sprite(m);
    sp.renderOrder = 1002;
    sp.scale.set(0.062, 0.062, 1);
    return sp;
  }
  function dotSprite(color, scale) {
    var THREE = T();
    var tx = spriteTex(function (g, s) {
      g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 6, 0, Math.PI * 2);
      g.fillStyle = color; g.fill(); g.lineWidth = 6; g.strokeStyle = "#fff"; g.stroke();
    });
    var m = new THREE.SpriteMaterial({ map: tx, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true });
    m.toneMapped = false;
    var sp = new THREE.Sprite(m);
    sp.renderOrder = 1001;
    sp.scale.set(scale || 0.026, scale || 0.026, 1);
    return sp;
  }
  // small camera: a frustum showing where it looks (scaled to a constant screen size each frame)
  function cameraIcon(color) {
    var THREE = T(), g = new THREE.Group();
    var w = 0.62, hh = 0.35, d = 1;
    var v = [0, 0, 0, -w, hh, -d, 0, 0, 0, w, hh, -d, 0, 0, 0, w, -hh, -d, 0, 0, 0, -w, -hh, -d,
      -w, hh, -d, w, hh, -d, w, hh, -d, w, -hh, -d, w, -hh, -d, -w, -hh, -d, -w, -hh, -d, -w, hh, -d,
      -0.25, hh + 0.06, -d, 0, hh + 0.3, -d, 0, hh + 0.3, -d, 0.25, hh + 0.06, -d];
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    var lm = new THREE.LineBasicMaterial({ color: color, depthTest: false, transparent: true, opacity: 0.95 });
    lm.toneMapped = false;
    var ls = new THREE.LineSegments(geo, lm);
    ls.renderOrder = 1000;
    g.add(ls);
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.5), basic({ color: color, depthTest: false, transparent: true, opacity: 0.9 }));
    body.position.z = 0.25;
    body.renderOrder = 1000;
    g.add(body);
    var face = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, hh * 2), basic({ color: color, depthTest: false, transparent: true, opacity: 0.18, side: THREE.DoubleSide }));
    face.position.z = -d;
    face.renderOrder = 999;
    g.add(face);
    return g;
  }
  function gradColor(u) {
    return [lerp(COL_A[0], COL_B[0], u) / 255, lerp(COL_A[1], COL_B[1], u) / 255, lerp(COL_A[2], COL_B[2], u) / 255];
  }
  function disposeGroup(g) {
    g.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }
  function ensureGroup() {
    var s = sceneEl(), THREE = T();
    if (!s || !s.object3D || !THREE) return null;
    if (!S.group || S.group.parent !== s.object3D) {
      S.group = new THREE.Group();
      S.group.name = "ias-campath-helpers";
      S.group.userData.iasCampath = true;
      s.object3D.add(S.group);
    }
    return S.group;
  }
  function pathSig(rec) {
    var st = stepOf(rec), n = frames(rec);
    if (!st || !n) return "none";
    var A = anchors(rec);
    return curIdx() + ":" + n + ":" + JSON.stringify(st.position[0]) + JSON.stringify(st.position[n >> 1]) + JSON.stringify(st.position[n - 1]) + JSON.stringify(st.rotation[n >> 2]) + "|" + A.map(function (a) { return a.f + "," + a.p + "," + a.t; }).join(";") + "|" + S.sel;
  }
  function rebuild3D() {
    var g = ensureGroup();
    if (!g) return;
    var rec = curRec();
    var sig = pathSig(rec);
    if (sig === S.sig) return;
    S.sig = sig;
    while (g.children.length) { var c = g.children.pop(); disposeGroup(c); }
    S.icons = []; S.dots = []; S.nums = []; S.lookLines = [];
    var st = stepOf(rec), n = frames(rec);
    if (!st || n < 1) return;
    var THREE = T();
    // the route: a thick tube, teal → red in the direction of travel, dark rim, faint see-through copy
    var step = Math.max(1, Math.ceil(n / 360)), pts = [];
    for (var i = 0; i < n; i += step) { var v = V(st.position[i]); if (!pts.length || pts[pts.length - 1].distanceToSquared(v) > 1e-6) pts.push(v); }
    var lastV = V(st.position[n - 1]);
    if (!pts.length || pts[pts.length - 1].distanceToSquared(lastV) > 1e-6) pts.push(lastV);
    var box = new THREE.Box3();
    pts.forEach(function (p) { box.expandByPoint(p); });
    var ext = Math.max(sceneRadius() * 0.6, box.getSize(new THREE.Vector3()).length());
    var R = clamp(ext * 0.0045, 0.008, 0.35);
    S.R = R;
    if (pts.length >= 2) {
      var curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
      var segs = clamp(pts.length * 3, 32, 900), rad = 8;
      var geo = new THREE.TubeGeometry(curve, segs, R, rad, false);
      var cols = new Float32Array(geo.attributes.position.count * 3);
      for (var s2 = 0; s2 <= segs; s2++) {
        var col = gradColor(s2 / segs);
        for (var r2 = 0; r2 <= rad; r2++) { var idx = (s2 * (rad + 1) + r2) * 3; cols[idx] = col[0]; cols[idx + 1] = col[1]; cols[idx + 2] = col[2]; }
      }
      geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
      var tube = new THREE.Mesh(geo, basic({ vertexColors: true }, true));
      tube.renderOrder = 10;
      g.add(tube);
      var rim = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, R * 1.75, rad, false), basic({ color: 0x15140f, side: THREE.BackSide }, true));
      g.add(rim);
      var ghost = new THREE.Mesh(geo.clone(), basic({ vertexColors: true, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false }, true));
      ghost.renderOrder = 998;
      g.add(ghost);
      // direction arrows along the route
      var len = curve.getLength(), na = clamp(Math.round(len / Math.max(R * 40, ext * 0.08)), 2, 24);
      var cone = new THREE.ConeGeometry(R * 3.2, R * 8, 12);
      for (var k = 1; k <= na; k++) {
        var u = k / (na + 1), at = curve.getPointAt(u), tg = curve.getTangentAt(u);
        var cc = gradColor(u);
        var m = new THREE.Mesh(cone, basic({ color: new THREE.Color(cc[0], cc[1], cc[2]) }, true));
        m.position.copy(at);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tg.normalize());
        g.add(m);
        var mo = new THREE.Mesh(cone, basic({ color: 0x15140f, side: THREE.BackSide }, true));
        mo.scale.setScalar(1.35);
        m.add(mo);
      }
    }
    // numbered points: camera icon + look line + look-at dot
    var AL = anchors(rec);
    AL.forEach(function (a, i) {
      var selc = i === S.sel;
      var color = a.kind === "slide" ? 0xc99a2e : a.kind === "derived" ? 0x8a8172 : 0x2e8c99;
      if (selc) color = 0xd6452f;
      var icon = cameraIcon(color);
      icon.position.copy(V(a.p));
      icon.quaternion.copy(quatOf(a.kind === "slide" && a.r ? a.r : lookRot(a.p, a.t)));
      g.add(icon);
      S.icons.push(icon);
      var hex = "#" + color.toString(16).padStart(6, "0");
      var num = numberSprite(badge(AL, i), hex, selc ? "#1b1a17" : "#fff");
      num.position.copy(V(a.p));
      num.userData.anchor = i;
      g.add(num);
      S.nums.push(num);
      var lg = new THREE.BufferGeometry().setFromPoints([V(a.p), V(a.t)]);
      var lm = new THREE.LineDashedMaterial({ color: 0x2e8c99, dashSize: R * 6, gapSize: R * 4, depthTest: false, transparent: true, opacity: selc ? 0.9 : 0.45 });
      lm.toneMapped = false;
      var ln = new THREE.Line(lg, lm);
      ln.computeLineDistances();
      ln.renderOrder = 997;
      g.add(ln);
      var dot = dotSprite(selc ? "#d6452f" : "#2e8c99", selc ? 0.03 : 0.022);
      dot.position.copy(V(a.t));
      g.add(dot);
      S.dots.push(dot);
    });
    // the moving camera (playhead)
    S.head = cameraIcon(0xc99a2e);
    S.head.scale.setScalar(1.3);
    g.add(S.head);
    tag(g);
    poke();
  }
  // The helpers are drawn after the frame (and after the picture effects: fog, grading,
  // bloom would wash them out): first the scene's depth, then the faint see-through
  // copy without depth test, then the route and markers depth-tested against the scene.
  var depthMat = null;
  function hookOverlay() {
    var s = sceneEl();
    if (S.hooked || !s || !s.renderer || !s.systems || !Array.isArray(s.systemNames)) return;
    S.hooked = true;
    // a system's tock runs right after the scene render, every frame (A-Frame 1.8)
    s.systems["ias-campath-overlay"] = { tock: overlayTock };
    if (s.systemNames.indexOf("ias-campath-overlay") < 0) s.systemNames.push("ias-campath-overlay");
  }
  function prepassHide() {
    var now = performance.now();
    if (S.hideCache && now - S.hideCache.t < 1500) return S.hideCache.list;
    var list = [], s = sceneEl();
    s.object3D.traverse(function (o) {
      if (o === S.group || !o.visible || isHelper(o)) return;
      if (o.isPoints || o.isLine || o.isSprite) { list.push(o); return; }
      if (!o.isMesh) return;
      var m = Array.isArray(o.material) ? o.material[0] : o.material;
      if ((m && (m.isShaderMaterial || m.isRawShaderMaterial || m.transparent && m.opacity < 0.5)) || (o.userData && o.userData.iasSplat)) list.push(o);
      else if (o.parent && o.parent.el && o.parent.el.tagName === "A-SKY") list.push(o);
    });
    S.hideCache = { t: now, list: list };
    return list;
  }
  function overlayTock() {
    if (!S.active || !S.group || S.hideHelpers || !S.group.children.length) return;
    var s = sceneEl(), r = s && s.renderer, cam = s && s.camera, THREE = T();
    if (!r || !cam || (r.xr && r.xr.isPresenting)) return;
    var pp = s.components && s.components["post-processing"];
    var render = (pp && pp.originalRender) || r.render;
    var sc = s.object3D, bg = sc.background, fog = sc.fog, om = sc.overrideMaterial, auto = r.autoClear, prev = r.getRenderTarget();
    var hide = prepassHide().filter(function (o) { return o.visible; });
    if (!depthMat) { depthMat = new THREE.MeshBasicMaterial({ colorWrite: false }); depthMat.side = THREE.DoubleSide; }
    // a stage camera sitting on the route would look along the inside of the tube: clip what is
    // closer than a few tube widths (both passes, so the depth test still matches)
    var near0 = cam.near, near1 = Math.max(near0, (S.R || 0.02) * 8);
    try {
      if (near1 !== near0) { cam.near = near1; cam.updateProjectionMatrix(); }
      r.setRenderTarget(null);
      r.autoClear = false;
      r.clearDepth();
      hide.forEach(function (o) { o.visible = false; });
      S.group.visible = false;
      sc.background = null; sc.fog = null; sc.overrideMaterial = depthMat;
      render.call(r, sc, cam);
      sc.overrideMaterial = om;
      hide.forEach(function (o) { o.visible = true; });
      S.group.visible = true;
      render.call(r, S.group, cam);
    } catch (e) {
      S.hideHelpers = true;
      console.warn("[campath] helper overlay failed", e);
    } finally {
      S.group.visible = false;
      if (cam.near !== near0) { cam.near = near0; cam.updateProjectionMatrix(); }
      sc.background = bg; sc.fog = fog; sc.overrideMaterial = om;
      hide.forEach(function (o) { o.visible = true; });
      r.autoClear = auto;
      r.setRenderTarget(prev);
    }
  }
  function frameNow() {
    if (S.pf != null) return S.pf;
    var f = IAS.timeline ? IAS.timeline.frame : 1;
    return Math.max(0, (+f || 1) - 1);
  }
  function tick() {
    if (!S.active) return;
    requestAnimationFrame(tick);
    var g = S.group, s = sceneEl();
    hookOverlay();
    if (!g || !s || !s.camera) { rebuild3D(); return; }
    g.visible = false; // drawn by overlayTock, after the picture effects
    rebuild3D();
    var camPos = new (T().Vector3)();
    s.camera.getWorldPosition(camPos);
    if (FADE.uCam.value) FADE.uCam.value.copy(camPos);
    FADE.uFade.value = Math.max(0.3, (S.R || 0.02) * 30);
    var fovK = Math.tan(((s.camera.fov || 60) * Math.PI) / 360);
    // a marker the stage camera sits on would fill the screen: hide it (and its number) there
    (S.icons || []).forEach(function (ic, i) {
      var d = ic.position.distanceTo(camPos);
      ic.visible = d > 0.08;
      if (S.nums && S.nums[i]) S.nums[i].visible = d > 0.08;
      ic.scale.setScalar(Math.max(0.02, d * fovK * 0.11));
    });
    var rec = curRec(), st = stepOf(rec), n = frames(rec);
    if (S.head) {
      if (st && n) {
        var f = clamp(Math.round(frameNow()), 0, n - 1);
        S.head.position.copy(V(st.position[f]));
        S.head.quaternion.copy(quatOf(st.rotation[f] || [0, 0, 0]));
        var d = S.head.position.distanceTo(camPos);
        S.head.visible = d > 0.05;
        S.head.scale.setScalar(Math.max(0.03, d * fovK * 0.09));
      } else S.head.visible = false;
    }
  }

  /* ───────────────────────── stage controls (orbit + drag points) ───────────────────────── */
  function canvas() { var s = sceneEl(); return s && s.canvas; }
  function screenOf(v3) {
    var s = sceneEl(), cv = canvas();
    if (!s || !s.camera || !cv) return null;
    var r = cv.getBoundingClientRect();
    var p = v3.clone().project(s.camera);
    if (p.z > 1) return null;
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }
  function rayFrom(cx, cy) {
    var THREE = T(), s = sceneEl(), cv = canvas();
    var r = cv.getBoundingClientRect();
    if (!_ray) _ray = new THREE.Raycaster();
    _ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), s.camera);
    return _ray.ray.clone();
  }
  function hitAt(cx, cy) {
    var THREE = T(), s = sceneEl(), cv = canvas();
    if (!s || !cv || !s.camera) return null;
    var r = cv.getBoundingClientRect(), rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), s.camera);
    try { var hit = rc.intersectObjects(sceneMeshes(), false)[0]; return hit ? hit.point : null; } catch (e) { return null; }
  }
  function pickHandle(cx, cy) {
    var A = anchors(), best = null, bd = 16;
    A.forEach(function (a, i) {
      var sp = screenOf(V(a.p)), st = screenOf(V(a.t));
      if (sp) { var d = Math.hypot(sp.x - cx, sp.y - cy); if (d < bd) { bd = d; best = { i: i, what: "point" }; } }
      if (st) { var d2 = Math.hypot(st.x - cx, st.y - cy); if (d2 < bd - 2) { bd = d2; best = { i: i, what: "look" }; } }
    });
    return best;
  }
  function startOrbit() {
    var sc = scroller(), cv = canvas();
    if (!sc || !cv || !T() || S.orbit) return;
    try { IAS.slides && IAS.slides.stopOrbit && IAS.slides.stopOrbit(true); } catch (e) {}
    var THREE = T(), o = sc.el.object3D;
    var r = cv.getBoundingClientRect();
    var hit = hitAt(r.left + r.width / 2, r.top + r.height / 2);
    var O = (S.orbit = { center: hit || o.position.clone().addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(o.quaternion), 4), cv: cv });
    var M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
    function aim() {
      M.lookAt(o.position, O.center, UP);
      o.quaternion.setFromRotationMatrix(M);
      o.updateMatrixWorld();
      poke();
    }
    O.aim = aim;
    var drag = null, anim = null;
    function glideTo(c, dist, dir1) {
      if (anim) cancelAnimationFrame(anim);
      var c0 = O.center.clone(), off0 = o.position.clone().sub(c0), t0 = performance.now(), ms = 380;
      var d1 = dist || off0.length();
      var dA = off0.clone().normalize(), dB = (dir1 || dA).clone().normalize(), dd = new THREE.Vector3();
      (function step() {
        var k = clamp((performance.now() - t0) / ms, 0, 1), e = ease(k);
        O.center.copy(c0).lerp(c, e);
        dd.copy(dA).lerp(dB, e);
        if (dd.lengthSq() < 1e-6) dd.copy(dB);
        o.position.copy(O.center).add(dd.setLength(lerp(off0.length(), d1, e)));
        aim();
        anim = k < 1 ? requestAnimationFrame(step) : null;
      })();
    }
    O.glideTo = glideTo;
    O.down = function (e) {
      if (S.top || inUI(e)) return;
      if (e.button !== 0 && e.button !== 2) return;
      if (document.querySelector(".iasc-pick.active")) return; // Ready-made "Pick in scene"
      e.preventDefault(); e.stopPropagation();
      if (S.play) stopPlay();
      var hd = e.button === 0 ? pickHandle(e.clientX, e.clientY) : null;
      if (hd) {
        var a = anchors()[hd.i];
        S.sel = hd.i;
        refreshList();
        S.sig = "";
        drag = { handle: hd, a: a, x: e.clientX, y: e.clientY, p: a.p.slice(), t: a.t.slice(), moved: false };
      } else drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    };
    O.moveH = function (e) {
      if (!drag) {
        if (!S.top && !inUI(e)) cv.style.cursor = pickHandle(e.clientX, e.clientY) ? "grab" : "";
        return;
      }
      e.preventDefault(); e.stopPropagation();
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.handle) {
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        drag.moved = true;
        cv.style.cursor = "grabbing";
        var isLook = drag.handle.what === "look";
        var base = V(isLook ? drag.t : drag.p);
        var np;
        if (e.shiftKey || e.altKey) {
          // height: vertical mouse movement
          var dist = base.distanceTo(o.position);
          np = base.clone(); np.y -= dy * dist * 0.0025;
        } else {
          var ray = rayFrom(e.clientX, e.clientY);
          var plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -base.y);
          np = new THREE.Vector3();
          if (!ray.intersectPlane(plane, np)) return;
          // keep it on screen-ish when the plane is nearly edge-on
          if (np.distanceTo(base) > sceneRadius() * 6) return;
        }
        var a2 = drag.a;
        var P = isLook ? a2.p : arr(np), Tt = isLook ? arr(np) : a2.t;
        if (!isLook) { var d0 = V(drag.t).sub(V(drag.p)); if (e.ctrlKey || e.metaKey) Tt = arr(np.clone().add(d0)); }
        a2.p = P; a2.t = Tt;
        if (a2.kind === "slide") { a2.r = lookRot(P, Tt); }
        else if (a2.ref) { a2.ref.p = P; a2.ref.t = Tt; }
        drag.live = { p: P, t: Tt };
        // live preview of the marker; frames are rebuilt on release
        previewMarker(drag.handle.i, P, Tt);
        return;
      }
      drag.x = e.clientX; drag.y = e.clientY;
      var off = o.position.clone().sub(O.center);
      if (drag.pan || e.shiftKey) {
        var k = off.length() * 0.0016;
        var right = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
        var dd = right.multiplyScalar(-dx * k).add(up.multiplyScalar(dy * k));
        o.position.add(dd); O.center.add(dd);
        o.updateMatrixWorld();
        poke();
        return;
      }
      var sph = new THREE.Spherical().setFromVector3(off);
      sph.theta -= dx * 0.006;
      sph.phi = clamp(sph.phi - dy * 0.006, 0.05, Math.PI - 0.05);
      off.setFromSpherical(sph);
      o.position.copy(O.center).add(off);
      aim();
    };
    O.up = function () {
      var d = drag;
      drag = null;
      cv.style.cursor = "";
      if (d && d.handle) {
        if (!d.moved) { refresh(); return; }
        editable();
        var a = sameAnchor(d.a, d.handle.i);
        if (a && d.live) setPose(a, d.live.p, d.live.t, d.handle.what === "look" ? "Camera point looks elsewhere" : "Camera point moved");
      }
    };
    O.wheel = function (e) {
      e.preventDefault(); e.stopPropagation();
      if (S.play) stopPlay();
      var off = o.position.clone().sub(O.center);
      var k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
      o.position.copy(O.center).add(off.setLength(clamp(off.length() * k, 0.15, 3000)));
      aim();
    };
    O.dbl = function (e) {
      if (S.top || inUI(e)) return;
      e.preventDefault(); e.stopPropagation();
      var p = hitAt(e.clientX, e.clientY);
      if (p) glideTo(p);
    };
    O.ctx = function (e) { if (!inUI(e)) e.preventDefault(); };
    O.key = function (e) {
      var t = e.target;
      if (!S.active || S.top) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "f" || e.key === "F") { e.preventDefault(); e.stopPropagation(); focus(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && S.sel >= 0 && (stageHover || (t && t.closest && t.closest("#iascp")))) { e.preventDefault(); e.stopPropagation(); removePoint(S.sel); }
      else if (e.key === "p" || e.key === "P") { e.preventDefault(); e.stopPropagation(); addHere(); }
    };
    var stageHover = false;
    O.enter = function () { stageHover = true; };
    O.leave = function () { stageHover = false; };
    document.addEventListener("keydown", O.key, true);
    cv.addEventListener("pointerdown", O.down, true);
    cv.addEventListener("pointermove", O.moveH, true);
    cv.addEventListener("pointerup", O.up, true);
    cv.addEventListener("pointercancel", O.up, true);
    cv.addEventListener("dblclick", O.dbl, true);
    cv.addEventListener("contextmenu", O.ctx, true);
    cv.addEventListener("pointerenter", O.enter);
    cv.addEventListener("pointerleave", O.leave);
    // capture on window: runs before the camera path's own wheel stepping
    O.wheelGate = function (e) { if (!S.top && (e.target === cv || (e.target && e.target.closest && e.target.closest("#ias-stage-overlay") && !inUI(e)))) O.wheel(e); };
    window.addEventListener("wheel", O.wheelGate, { capture: true, passive: false });
  }
  function inUI(e) { var t = e.target; return !!(t && t.closest && t.closest(".iascp-stagebar, .iascp-top, .iascp-pip")); }
  function stopOrbit() {
    var O = S.orbit;
    if (!O) return;
    S.orbit = null;
    var cv = O.cv;
    cv.removeEventListener("pointerdown", O.down, true);
    cv.removeEventListener("pointermove", O.moveH, true);
    cv.removeEventListener("pointerup", O.up, true);
    cv.removeEventListener("pointercancel", O.up, true);
    cv.removeEventListener("dblclick", O.dbl, true);
    cv.removeEventListener("contextmenu", O.ctx, true);
    cv.removeEventListener("pointerenter", O.enter);
    cv.removeEventListener("pointerleave", O.leave);
    window.removeEventListener("wheel", O.wheelGate, { capture: true });
    document.removeEventListener("keydown", O.key, true);
    cv.style.cursor = "";
  }
  function previewMarker(i, p, t) {
    var ic = S.icons && S.icons[i], nm = S.nums && S.nums[i], dt = S.dots && S.dots[i];
    if (ic) { ic.position.copy(V(p)); ic.quaternion.copy(quatOf(lookRot(p, t))); }
    if (nm) nm.position.copy(V(p));
    if (dt) dt.position.copy(V(t));
    poke();
  }
  // F: the whole path being edited (route + what its points look at), else the scene
  function focus() {
    var O = S.orbit, o = stageCam();
    if (!O || !o) return;
    // the path being edited (its route and what its points look at); else the scene
    var THREE = T(), b = new THREE.Box3(), rec = curRec(), st = stepOf(rec), n = frames(rec);
    for (var i = 0; i < n; i += Math.max(1, n >> 6)) b.expandByPoint(V(st.position[i]));
    anchors().forEach(function (x) { b.expandByPoint(V(x.t)); });
    if (b.isEmpty() || b.getSize(new THREE.Vector3()).length() < 0.6) b = sceneBox();
    var c = b.getCenter(new THREE.Vector3());
    var rad = Math.max(0.5, b.getSize(new THREE.Vector3()).length() / 2);
    var s = sceneEl(), fov = (s && s.camera && s.camera.fov) || 60;
    // seen from its current side, a little from above (never from under the ground)
    var dir = o.position.clone().sub(O.center);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.5, 1);
    dir.normalize();
    if (dir.y < 0.45) { dir.y = 0.45; dir.normalize(); }
    O.glideTo(c, (rad * 1.15) / Math.sin(((fov * Math.PI) / 180) / 2), dir);
  }

  /* ───────────────────────── Play / scrub ───────────────────────── */
  function setFrame(f) {
    var rec = curRec(), n = frames(rec);
    if (!n) return;
    f = clamp(f, 0, n - 1);
    if (S.watch === "camera") {
      S.pf = null;
      try { IAS.timeline && IAS.timeline.seek && IAS.timeline.seek(Math.round(f) + 1); } catch (e) {}
    } else {
      S.pf = f;
      // "editor": the timeline playhead and the reader preview follow, the stage view stays put
      try { IAS.sync && IAS.sync.set && IAS.sync.set(f, "editor", { rec: curIdx() }); } catch (e) {}
      drawPip(f);
    }
    var sc = $("iascp-scrub");
    if (sc && document.activeElement !== sc) sc.value = String(Math.round(f));
    var tm = $("iascp-time");
    if (tm) tm.textContent = secs(f, rec) + " / " + secs(n - 1, rec);
    if (S.top) drawTop();
    poke();
  }
  function play() {
    var rec = curRec(), n = frames(rec);
    if (!n) return;
    if (S.play) { stopPlay(); return; }
    var fps = fpsOf(rec);
    var startF = S.watch === "camera" ? Math.max(0, ((IAS.timeline && IAS.timeline.frame) || 1) - 1) : S.pf != null ? S.pf : 0;
    if (startF >= n - 2) startF = 0;
    var t0 = performance.now();
    var P = (S.play = { raf: 0 });
    var b = $("iascp-play");
    if (b) { b.textContent = "❚❚ Pause"; b.setAttribute("aria-pressed", "true"); }
    (function step(now) {
      if (S.play !== P) return;
      var f = startF + ((now - t0) / 1000) * fps;
      setFrame(Math.min(f, n - 1));
      if (f >= n - 1) { stopPlay(); return; }
      P.raf = requestAnimationFrame(step);
    })(t0);
  }
  function stopPlay() {
    if (!S.play) return;
    cancelAnimationFrame(S.play.raf);
    S.play = null;
    var b = $("iascp-play");
    if (b) { b.textContent = "▶ Play"; b.setAttribute("aria-pressed", "false"); }
  }
  // what the reader sees at frame f (small picture while watching from outside)
  function drawPip(f) {
    var pip = $("iascp-pip");
    if (!pip || S.watch !== "outside" || !S.active || S.top) { if (pip) pip.hidden = true; return; }
    var now = performance.now();
    if (S.pipT && now - S.pipT < 60 && S.play) return;
    S.pipT = now;
    var rec = curRec(), st = stepOf(rec), n = frames(rec);
    if (!n) return;
    var i = clamp(Math.round(f), 0, n - 1);
    var img = renderView({ p: st.position[i], r: st.rotation[i] || [0, 0, 0] }, 224, 126);
    if (!img) return;
    pip.hidden = false;
    var cv = pip.querySelector("canvas");
    cv.getContext("2d").putImageData(img, 0, 0);
  }

  /* ───────────────────────── rendering views (thumbnails, map) ───────────────────────── */
  var LUT = null;
  function srgb() {
    if (LUT) return LUT;
    LUT = new Uint8Array(256);
    for (var i = 0; i < 256; i++) { var c = i / 255; LUT[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
    return LUT;
  }
  function renderWith(cam, W, H) {
    var THREE = T(), s = sceneEl();
    if (!THREE || !s || !s.renderer) return null;
    var r = s.renderer, rt = new THREE.WebGLRenderTarget(W, H);
    var prev = r.getRenderTarget(), xr = r.xr && r.xr.enabled, gv = S.group ? S.group.visible : false;
    var px = new Uint8Array(W * H * 4);
    try {
      if (S.group) S.group.visible = false;
      if (r.xr) r.xr.enabled = false;
      r.setRenderTarget(rt);
      r.clear();
      r.render(s.object3D, cam);
      r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    } catch (e) { return null; }
    finally {
      r.setRenderTarget(prev);
      if (r.xr) r.xr.enabled = xr;
      if (S.group) S.group.visible = gv;
      rt.dispose();
    }
    var L = srgb(), img = new ImageData(W, H);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var si = ((H - 1 - y) * W + x) * 4, di = (y * W + x) * 4;
      img.data[di] = L[px[si]]; img.data[di + 1] = L[px[si + 1]]; img.data[di + 2] = L[px[si + 2]]; img.data[di + 3] = 255;
    }
    return img;
  }
  function renderView(v, W, H) {
    var s = sceneEl();
    if (!s || !s.camera) return null;
    var cam = s.camera.clone();
    cam.position.fromArray(v.p.map(Number));
    cam.quaternion.copy(quatOf(v.r));
    cam.aspect = W / H;
    if (cam.clearViewOffset) cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    return renderWith(cam, W, H);
  }
  function thumbOf(a) {
    var r = a.kind === "slide" && a.r ? a.r : lookRot(a.p, a.t);
    var key = a.p.map(function (n) { return (+n).toFixed(2); }).join(",") + "|" + r.map(function (n) { return (+n).toFixed(1); }).join(",");
    if (S.thumbs[key]) return S.thumbs[key];
    var img = renderView({ p: a.p, r: r }, 96, 54);
    if (!img) return "";
    var c = document.createElement("canvas");
    c.width = 96; c.height = 54;
    c.getContext("2d").putImageData(img, 0, 0);
    var url = c.toDataURL("image/jpeg", 0.8);
    S.thumbs[key] = url;
    return url;
  }

  /* ───────────────────────── Top view (map seen from above) ───────────────────────── */
  function mapBounds() {
    var THREE = T(), b = sceneBox().clone();
    anchors().forEach(function (a) { b.expandByPoint(V(a.p)); b.expandByPoint(V(a.t)); });
    var st = stepOf(curRec()), n = frames(curRec());
    for (var i = 0; i < n; i += Math.max(1, n >> 5)) b.expandByPoint(V(st.position[i]));
    var size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    var half = Math.max(2, Math.max(size.x, size.z) * 0.62);
    return { cx: c.x, cz: c.z, half: half, top: b.max.y };
  }
  function setTop(on) {
    S.top = !!on;
    var ov = $("ias-stage-overlay") || document.body;
    var el = $("iascp-top");
    if (!S.top) {
      if (el) el.remove();
      S.drawRoute = false;
      syncStagebar();
      refresh();
      return;
    }
    stopPlay();
    if (!el) {
      el = h("div", { id: "iascp-top", class: "iascp-top", role: "application", "aria-label": "Top view of the scene: the camera path seen from above" });
      var bar = h("div", { class: "iascp-topbar" }, [
        h("span", { class: "iascp-tophint", id: "iascp-tophint" }),
        h("button", { type: "button", class: "iascp-btn iascp-sm", id: "iascp-topdraw", "aria-pressed": "false", text: "✎ Draw route", onclick: function () { S.drawRoute = !S.drawRoute; drawTop(); syncTopBar(); } }),
        h("button", { type: "button", class: "iascp-btn iascp-sm", text: "Back to 3D", onclick: function () { setTop(false); } }),
      ]);
      var cv = h("canvas", { class: "iascp-topcv" });
      el.appendChild(bar);
      el.appendChild(cv);
      ov.appendChild(el);
      wireTop(cv);
    }
    renderMap();
    syncTopBar();
    syncStagebar();
    refresh();
  }
  function syncTopBar() {
    var b = $("iascp-topdraw"), hint = $("iascp-tophint");
    if (b) { b.setAttribute("aria-pressed", String(!!S.drawRoute)); b.classList.toggle("is-on", !!S.drawRoute); }
    if (hint) hint.textContent = S.drawRoute
      ? "Draw: drag a line for the camera’s route. It becomes a few points you can adjust."
      : "Top view · click to add a point · drag a point to move it · drag its small dot to change where it looks · Shift-drag = height";
    var el = $("iascp-top");
    if (el) el.classList.toggle("is-drawing", !!S.drawRoute);
  }
  function renderMap() {
    var el = $("iascp-top");
    if (!el) return;
    var cv = el.querySelector("canvas");
    var r = el.getBoundingClientRect();
    var W = Math.max(200, Math.round(r.width)), H = Math.max(160, Math.round(r.height - 40));
    cv.width = W; cv.height = H;
    cv.style.width = W + "px"; cv.style.height = H + "px";
    var B = mapBounds(), THREE = T();
    var asp = W / H, hw = asp >= 1 ? B.half * asp : B.half, hh = asp >= 1 ? B.half : B.half / asp;
    S.map = { cx: B.cx, cz: B.cz, hw: hw, hh: hh, W: W, H: H, img: null };
    var cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.1, 2000);
    cam.position.set(B.cx, B.top + 80, B.cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(B.cx, 0, B.cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    var s = sceneEl(), fog = s && s.object3D.fog;
    if (s) s.object3D.fog = null;
    var scale = Math.min(1, 1100 / Math.max(W, H));
    var w2 = Math.round(W * scale), h2 = Math.round(H * scale);
    var img = renderWith(cam, w2, h2);
    if (s) s.object3D.fog = fog;
    if (img) {
      var oc = document.createElement("canvas");
      oc.width = w2; oc.height = h2;
      oc.getContext("2d").putImageData(img, 0, 0);
      S.map.img = oc;
    }
    drawTop();
  }
  function w2c(x, z) { var M = S.map; return [((x - M.cx) / M.hw + 1) * 0.5 * M.W, ((z - M.cz) / M.hh + 1) * 0.5 * M.H]; }
  function c2w(px, py) { var M = S.map; return [M.cx + ((px / M.W) * 2 - 1) * M.hw, M.cz + ((py / M.H) * 2 - 1) * M.hh]; }
  function drawTop() {
    var el = $("iascp-top");
    if (!el || !S.map) return;
    var cv = el.querySelector("canvas"), g = cv.getContext("2d"), M = S.map;
    g.clearRect(0, 0, M.W, M.H);
    if (M.img) g.drawImage(M.img, 0, 0, M.W, M.H);
    g.fillStyle = "rgba(20,20,22,0.18)";
    g.fillRect(0, 0, M.W, M.H);
    // compass
    g.fillStyle = "rgba(255,255,255,.85)"; g.font = "600 11px Inter Tight, system-ui, sans-serif";
    g.fillText("N ↑", M.W - 34, 18);
    var rec = curRec(), st = stepOf(rec), n = frames(rec);
    if (n > 1) {
      var step = Math.max(1, Math.ceil(n / 500)), pts = [];
      for (var i = 0; i < n; i += step) pts.push(w2c(st.position[i][0], st.position[i][2]));
      pts.push(w2c(st.position[n - 1][0], st.position[n - 1][2]));
      g.lineCap = "round"; g.lineJoin = "round";
      g.strokeStyle = "rgba(21,20,15,.85)"; g.lineWidth = 8;
      g.beginPath(); pts.forEach(function (p, k) { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke();
      g.lineWidth = 4.5;
      for (var k = 1; k < pts.length; k++) {
        var c = gradColor(k / pts.length);
        g.strokeStyle = "rgb(" + Math.round(c[0] * 255) + "," + Math.round(c[1] * 255) + "," + Math.round(c[2] * 255) + ")";
        g.beginPath(); g.moveTo(pts[k - 1][0], pts[k - 1][1]); g.lineTo(pts[k][0], pts[k][1]); g.stroke();
      }
      // direction arrows every ~90 px
      var acc = 0;
      for (k = 1; k < pts.length; k++) {
        var dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1], l = Math.hypot(dx, dy);
        acc += l;
        if (acc > 90 && l > 0.5) {
          acc = 0;
          var ang = Math.atan2(dy, dx);
          g.save(); g.translate(pts[k][0], pts[k][1]); g.rotate(ang);
          g.fillStyle = "#fff"; g.strokeStyle = "rgba(21,20,15,.9)"; g.lineWidth = 2;
          g.beginPath(); g.moveTo(7, 0); g.lineTo(-6, -6); g.lineTo(-3, 0); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke();
          g.restore();
        }
      }
    }
    // points: view wedge, look dot, number
    var AT = anchors(rec);
    AT.forEach(function (a, i) {
      var p = w2c(a.p[0], a.p[2]), t = w2c(a.t[0], a.t[2]);
      var sel = i === S.sel;
      var col = sel ? "#d6452f" : a.kind === "slide" ? "#c99a2e" : a.kind === "derived" ? "#8a8172" : "#2e8c99";
      var ang = Math.atan2(t[1] - p[1], t[0] - p[0]);
      g.fillStyle = sel ? "rgba(214,69,47,.30)" : "rgba(255,255,255,.28)";
      g.beginPath(); g.moveTo(p[0], p[1]); g.arc(p[0], p[1], 42, ang - 0.45, ang + 0.45); g.closePath(); g.fill();
      g.setLineDash([4, 4]); g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(t[0], t[1]); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(t[0], t[1], sel ? 6 : 5, 0, Math.PI * 2); g.fillStyle = "#2e8c99"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.arc(p[0], p[1], 12, 0, Math.PI * 2); g.fillStyle = col; g.fill();
      g.lineWidth = sel ? 3 : 2; g.strokeStyle = sel ? "#1b1a17" : "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.font = "700 11px Inter Tight, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(badge(AT, i), p[0], p[1] + 0.5);
      g.textAlign = "start"; g.textBaseline = "alphabetic";
    });
    // the moving camera
    if (n) {
      var f = clamp(Math.round(frameNow()), 0, n - 1), hp = w2c(st.position[f][0], st.position[f][2]), fw = fwdOf(st.rotation[f] || [0, 0, 0]);
      var ha = Math.atan2(fw.z, fw.x);
      g.save(); g.translate(hp[0], hp[1]); g.rotate(ha);
      g.fillStyle = "#c99a2e"; g.strokeStyle = "#1b1a17"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(13, 0); g.lineTo(-7, -9); g.lineTo(-7, 9); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    if (S.stroke && S.stroke.length > 1) {
      g.strokeStyle = "#fff"; g.lineWidth = 3; g.setLineDash([6, 5]);
      g.beginPath(); S.stroke.forEach(function (p, k) { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke(); g.setLineDash([]);
    }
  }
  function wireTop(cv) {
    var drag = null;
    function local(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function pick(px, py) {
      var best = null, bd = 14;
      anchors().forEach(function (a, i) {
        var p = w2c(a.p[0], a.p[2]), t = w2c(a.t[0], a.t[2]);
        var d = Math.hypot(p[0] - px, p[1] - py); if (d < bd) { bd = d; best = { i: i, what: "point" }; }
        var d2 = Math.hypot(t[0] - px, t[1] - py); if (d2 < bd - 1) { bd = d2; best = { i: i, what: "look" }; }
      });
      return best;
    }
    cv.addEventListener("pointerdown", function (e) {
      e.preventDefault(); e.stopPropagation();
      var L = local(e);
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      if (S.drawRoute) { S.stroke = [L]; drag = { draw: true }; return; }
      var hd = pick(L[0], L[1]);
      if (hd) {
        var a = anchors()[hd.i];
        S.sel = hd.i;
        drag = { hd: hd, a: a, y0: e.clientY, p: a.p.slice(), t: a.t.slice(), moved: false };
        drawTop(); refreshList();
        return;
      }
      drag = { add: L };
    });
    cv.addEventListener("pointermove", function (e) {
      var L = local(e);
      if (!drag) { cv.style.cursor = S.drawRoute ? "crosshair" : pick(L[0], L[1]) ? "grab" : "copy"; return; }
      if (drag.draw) { var lp = S.stroke[S.stroke.length - 1]; if (Math.hypot(L[0] - lp[0], L[1] - lp[1]) > 3) { S.stroke.push(L); drawTop(); } return; }
      if (!drag.hd) return;
      drag.moved = true;
      var a = drag.a, isLook = drag.hd.what === "look";
      var base = isLook ? drag.t : drag.p, np;
      if (e.shiftKey || e.altKey) { np = base.slice(); np[1] = +(base[1] - (e.clientY - drag.y0) * (S.map.hh * 2 / S.map.H)).toFixed(3); }
      else { var w = c2w(L[0], L[1]); np = [+w[0].toFixed(3), base[1], +w[1].toFixed(3)]; }
      if (isLook) a.t = np; else a.p = np;
      if (a.ref) { a.ref.p = a.p; a.ref.t = a.t; }
      drag.live = { p: a.p, t: a.t };
      // draw with the live values
      drawTopLive(drag.hd.i, a);
    });
    cv.addEventListener("pointerup", function (e) {
      var d = drag;
      drag = null;
      if (!d) return;
      if (d.draw) {
        var pts = (S.stroke || []).map(function (p) { return c2w(p[0], p[1]); });
        S.stroke = null;
        if (pts.length > 3) { fromStroke(pts); S.drawRoute = false; syncTopBar(); }
        drawTop();
        return;
      }
      if (d.add) {
        // click on empty map: a new point there, at the height of the picked (or last) point
        var rec = editable();
        if (!rec) return;
        var A = anchors(rec), ref = A[S.sel] || A[A.length - 1];
        var w = c2w(d.add[0], d.add[1]);
        var gy = groundAt(w[0], w[1], (S.map ? mapBounds().top : 50) + 5);
        var y = ref ? ref.p[1] - groundAt(ref.p[0], ref.p[2], ref.p[1] + 1) + gy : gy + 1.6;
        if (!(y > gy + 0.2)) y = gy + 1.6;
        var p = [+w[0].toFixed(3), +y.toFixed(3), +w[1].toFixed(3)];
        var t = ref ? ref.t.slice() : arr(sceneBox().getCenter(new (T().Vector3)()));
        var sel = A[S.sel], nx = sel ? A[S.sel + 1] : null;
        var f = sel ? (nx ? Math.round((sel.f + (sel.hold || 0) + nx.f) / 2) : sel.f + (sel.hold || 0) + 1) : A.length ? A[A.length - 1].f + 1 : 0;
        var pt = { p: p, t: t, f: f };
        rec.points.push(pt);
        retime(rec);
        commit("Camera point added", { noRetime: true });
        S.sel = indexOfPoint(pt);
        drawTop(); refreshList();
        return;
      }
      if (d.hd && d.moved && d.live) {
        editable();
        var a = sameAnchor(d.a, d.hd.i);
        if (a) setPose(a, d.live.p, d.live.t, d.hd.what === "look" ? "Camera point looks elsewhere" : "Camera point moved");
      }
      drawTop();
    });
    cv.addEventListener("dblclick", function (e) { e.preventDefault(); e.stopPropagation(); });
    cv.addEventListener("wheel", function (e) { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }
  function drawTopLive(i, a) {
    drawTop();
  }

  /* ───────────────────────── warnings: through objects / underground ───────────────────────── */
  var warnT = 0;
  function scheduleWarn() { clearTimeout(warnT); warnT = setTimeout(checkPath, 450); }
  function nameOf(o) {
    while (o) {
      if (o.el && o.el.getAttribute) {
        var n = o.el.getAttribute("data-ias-name") || o.el.getAttribute("data-name") || o.el.id;
        if (n) return String(n).replace(/^tpl-/, "").replace(/[-_]+/g, " ");
      }
      o = o.parent;
    }
    return "an object";
  }
  function checkPath() {
    var rec = curRec(), st = stepOf(rec), n = frames(rec), THREE = T();
    S.warnings = [];
    if (!n || !THREE || n < 2) { renderWarn(); return; }
    S.meshCache = null;
    var step = Math.max(1, Math.round(n / 140)), under = null, through = null;
    var dn = new THREE.Vector3(0, -1, 0), topY = Math.max(sceneBox().max.y, 0) + 50;
    for (var ff = 0; ff < n; ff += step) topY = Math.max(topY, st.position[ff][1] + 50);
    for (var f = 0; f < n; f += step) {
      var p = V(st.position[f]);
      if (!under) {
        // the lowest surface under this spot, seen from high above, is the ground
        var hits = castAll(new THREE.Vector3(p.x, topY, p.z), dn, 2000);
        var low = hits.length ? hits[hits.length - 1].point.y : null;
        if (low != null && p.y < low - 0.05) under = { f: f };
      }
      var f2 = Math.min(n - 1, f + step);
      if (!through && f2 > f) {
        var q = V(st.position[f2]), d = q.clone().sub(p), L = d.length();
        if (L > 1e-3) {
          var hit = cast(p, d, L);
          // a floor is the "under the ground" warning, not an object
          if (hit && hit.face && hit.object.geometry && hit.object.geometry.boundingSphere) {
            var nW = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
            var ws = hit.object.getWorldScale(new THREE.Vector3());
            if (Math.abs(nW.y) > 0.9 && hit.object.geometry.boundingSphere.radius * Math.max(Math.abs(ws.x), Math.abs(ws.y), Math.abs(ws.z)) > 10) hit = null;
          }
          if (hit) through = { f: f, name: nameOf(hit.object) };
        }
      }
      if (under && through) break;
    }
    if (under) S.warnings.push({ f: under.f, text: "The camera goes under the ground around " + secs(under.f, rec) + "." });
    if (through) S.warnings.push({ f: through.f, text: "The camera passes through " + through.name + " around " + secs(through.f, rec) + "." });
    renderWarn();
  }
  function renderWarn() {
    var box = $("iascp-warn");
    if (!box) return;
    box.textContent = "";
    box.hidden = !S.warnings.length;
    S.warnings.forEach(function (w) {
      box.appendChild(h("div", { class: "iascp-warnrow" }, [
        h("span", { text: "⚠ " + w.text }),
        h("button", { type: "button", class: "iascp-link", text: "Show", onclick: function () { stopPlay(); setFrame(w.f); } }),
      ]));
    });
  }

  /* ───────────────────────── side panel ───────────────────────── */
  var ICON_DUP = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  var ICON = {
    go: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    use: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 13l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    up: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    del: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  function iconBtn(cls, icon, label, fn, disabled) {
    var b = h("button", { type: "button", class: "ias-row-act " + cls, "aria-label": label, title: label, html: icon, disabled: disabled ? true : null });
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(e); });
    return b;
  }
  function mount() {
    var panel = $("camera-panel");
    if (!panel || $("iascp")) return !!$("iascp");
    var wrap = panel.querySelector(".tabs-wrapper");
    var readyRoot = document.querySelector("#iasc-shots-tab .iasc");
    var recBlock = document.querySelector("#record-live-tab .content-block");
    if (!wrap || !readyRoot || !recBlock) return false; // the Ready-made gallery mounts on load
    var root = h("div", { id: "iascp", class: "iascp" });
    var h3 = panel.querySelector("h3");
    if (h3) { h3.textContent = "Camera paths"; h3.after(root); } else panel.insertBefore(root, panel.firstChild);
    panel.classList.add("iascp-on");

    // 0 · The 3D section's camera move (journalist panel F1): pick the section, change its move here
    var useSec = h("section", { id: "iascp-use", class: "iascp-sec iascp-use", "aria-labelledby": "iascp-use-h" }, [
      h("div", { class: "iascp-head" }, [h("h4", { id: "iascp-use-h", text: "Camera move of a 3D section" })]),
      h("div", { class: "iascp-row" }, [
        h("label", { for: "iascp-usesec", class: "iascp-lbl", text: "3D section" }),
        h("select", { id: "iascp-usesec", class: "iascp-select iascp-usesel" }),
      ]),
      h("p", { class: "iascp-small", id: "iascp-usenow" }),
      h("button", { type: "button", class: "iascp-btn primary", id: "iascp-change", text: "Change camera move…", title: "Pick a ready-made move (orbit, fly-over…) for this 3D section. Its camera stops keep their text.", onclick: function () { openChange(); } }),
    ]);
    root.appendChild(useSec);

    // 1 · Saved paths (one list, at the top)
    var listSec = h("section", { class: "iascp-sec", "aria-labelledby": "iascp-saved-h" }, [
      h("div", { class: "iascp-head" }, [h("h4", { id: "iascp-saved-h", text: "Saved paths" })]),
      h("div", { id: "iascp-list", class: "ias-list", role: "list", "aria-label": "Saved camera paths" }),
      h("p", { class: "iascp-empty", id: "iascp-empty", text: "No camera paths yet —" }),
      h("button", { type: "button", class: "iascp-btn primary iascp-new", id: "iascp-new", text: "+ New camera path", onclick: function () { openCreate(); } }),
    ]);
    root.appendChild(listSec);

    // 2 · New camera path: choose how (Ready-made gallery first)
    var seg = h("div", { class: "iascp-seg", role: "tablist", "aria-label": "How to make the path" });
    [["ready", "Ready-made"], ["points", "Point by point"], ["draw", "Draw"], ["record", "Record"]].forEach(function (k) {
      seg.appendChild(h("button", { type: "button", role: "tab", "data-k": k[0], "aria-selected": "false", text: k[1], onclick: function () { openCreate(k[0]); } }));
    });
    var cReady = h("div", { class: "iascp-cpane", "data-k": "ready" });
    cReady.appendChild(readyRoot);
    var cPoints = h("div", { class: "iascp-cpane", "data-k": "points" }, [
      h("p", { class: "iascp-note", html: "Make the path one stop at a time. <b>Move the view</b> on the stage (drag to turn, wheel to zoom), then <b>+ Add point here</b>. Repeat. The camera glides from point to point." }),
      h("div", { class: "iascp-howto", html: "<span>1</span> Create path (starts at the current view)<br><span>2</span> Move the view<br><span>3</span> + Add point here, repeat<br><span>4</span> ▶ Play to check it" }),
    ]);
    var cDraw = h("div", { class: "iascp-cpane", "data-k": "draw" }, [
      h("p", { class: "iascp-note", html: "Draw the camera’s route on a <b>map seen from above</b>. The line becomes a few points you can drag. Then pick the height (eye level, drone…) and what the camera looks at." }),
    ]);
    var cRecord = h("div", { class: "iascp-cpane", "data-k": "record" });
    cRecord.appendChild(h("p", { class: "iascp-note", html: "Advanced: press <b>Start</b>, move with the W A S D keys and by dragging on the stage, then <b>End</b>. Everything you do is recorded as it happens." }));
    cRecord.appendChild(recBlock);
    var applyRow = h("label", { class: "iascp-apply", id: "iascp-apply", hidden: true }, [
      h("input", { type: "checkbox", id: "iascp-apply-cb" }),
      h("span", { id: "iascp-apply-txt" }),
    ]);
    var foot = h("div", { class: "iascp-foot" }, [
      h("button", { type: "button", class: "iascp-btn", id: "iascp-cpreview", text: "▶ Preview", onclick: createPreview }),
      h("span", { class: "iascp-grow" }),
      h("button", { type: "button", class: "iascp-btn ghost", text: "Cancel", onclick: function () { closeCreate(); } }),
      h("button", { type: "button", class: "iascp-btn primary", id: "iascp-create", text: "Create path", onclick: createNow }),
    ]);
    var create = h("section", { id: "iascp-createbox", class: "iascp-sec iascp-create", hidden: true, "aria-labelledby": "iascp-create-h" }, [
      h("h4", { id: "iascp-create-h", text: "New camera path" }),
      h("p", { class: "iascp-step", text: "Choose how to make it" }),
      seg, cReady, cPoints, cDraw, cRecord, applyRow, foot,
    ]);
    root.appendChild(create);

    // 3 · Edit the picked path: a 3-step recipe (simplify pass). Draw, Top view, height / look-at /
    // smoothness / speed presets and the pause live under "More camera tools" (closed by default,
    // remembered in ias.simple.camera.more).
    var edit = h("section", { id: "iascp-edit", class: "iascp-sec", "aria-labelledby": "iascp-edit-h" }, [
      h("div", { class: "iascp-head" }, [h("h4", { id: "iascp-edit-h" }), h("span", { class: "iascp-kind", id: "iascp-kind" })]),
      h("p", { class: "iascp-note iascp-convert", id: "iascp-convert", hidden: true }),
      h("h5", { class: "iascp-stepq", id: "iascp-s1" }, [h("span", { class: "iascp-stepn", "aria-hidden": "true", text: "1" }), "Move the view"]),
      h("p", { class: "iascp-small iascp-stepnote", text: "Drag on the stage until it shows the view you want." }),
      h("h5", { class: "iascp-stepq", id: "iascp-s2" }, [h("span", { class: "iascp-stepn", "aria-hidden": "true", text: "2" }), "Add a point"]),
      h("div", { class: "iascp-tools" }, [
        h("button", { type: "button", class: "iascp-btn primary", id: "iascp-add", text: "+ Add point here", title: "Adds the current stage view as a point (key P)", onclick: addHere }),
      ]),
      h("div", { id: "iascp-points", class: "iascp-points", role: "list", "aria-label": "Points of the path" }),
      h("div", { id: "iascp-detail", class: "iascp-detail" }),
      h("h5", { class: "iascp-stepq", id: "iascp-s3" }, [h("span", { class: "iascp-stepn", "aria-hidden": "true", text: "3" }), "Play to check"]),
      h("div", { class: "iascp-play" }, [
        h("button", { type: "button", class: "iascp-btn", id: "iascp-play", "aria-pressed": "false", text: "▶ Play", onclick: play }),
        h("input", { type: "range", id: "iascp-scrub", min: "0", max: "1", value: "0", "aria-label": "Move along the path" }),
        h("span", { class: "iascp-time", id: "iascp-time" }),
      ]),
      h("div", { class: "iascp-watch", role: "radiogroup", "aria-label": "Watch the camera" }, [
        h("span", { text: "Watch:" }),
        h("button", { type: "button", role: "radio", "data-w": "outside", text: "From outside", title: "The stage view stays; the yellow camera moves along the line", onclick: function () { setWatch("outside"); } }),
        h("button", { type: "button", role: "radio", "data-w": "camera", text: "Through the camera", title: "The stage shows what readers will see", onclick: function () { setWatch("camera"); } }),
      ]),
      h("div", { id: "iascp-warn", class: "iascp-warn", hidden: true, role: "status" }),
      h("details", { class: "iascp-more", id: "iascp-moretools" }, [
        h("summary", { text: "More camera tools" }),
        h("div", { class: "iascp-tools" }, [
          h("button", { type: "button", class: "iascp-btn", id: "iascp-topbtn", "aria-pressed": "false", text: "Top view", onclick: function () { setTop(!S.top); } }),
          h("button", { type: "button", class: "iascp-btn", id: "iascp-drawbtn", text: "✎ Draw", title: "Draw the route on a map seen from above", onclick: function () { S.drawRoute = true; setTop(true); } }),
        ]),
        h("div", { class: "iascp-all" }, [
          h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "Height" }),
            h("button", { type: "button", class: "iascp-chip", text: "Eye level", onclick: function () { applyHeight("eye"); } }),
            h("button", { type: "button", class: "iascp-chip", text: "Low", onclick: function () { applyHeight("low"); } }),
            h("button", { type: "button", class: "iascp-chip", text: "Drone", onclick: function () { applyHeight("drone"); } })]),
          h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "Looks at" }),
            h("button", { type: "button", class: "iascp-chip", text: "Ahead", onclick: function () { applyLook("ahead"); } }),
            h("select", { id: "iascp-lookobj", class: "iascp-select", "aria-label": "Object the camera looks at" }),
            h("button", { type: "button", class: "iascp-chip", text: "Look at it", onclick: function () { applyLook("object", ($("iascp-lookobj") || {}).value); } })]),
          h("p", { class: "iascp-small", text: "These change every point of the path." }),
        ]),
        h("div", { class: "iascp-row iascp-slider" }, [h("label", { for: "iascp-smooth", class: "iascp-lbl", text: "Smoothness" }),
          h("span", { class: "iascp-end", text: "Stops" }),
          h("input", { type: "range", id: "iascp-smooth", min: "0", max: "100", step: "5", value: "60" }),
          h("span", { class: "iascp-end", text: "Glides" })]),
        h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "Speed" }),
          h("div", { class: "iascp-seg iascp-speed", role: "radiogroup", "aria-label": "Speed" }, ["slow", "normal", "fast"].map(function (k) {
            return h("button", { type: "button", role: "radio", "data-s": k, text: k === "slow" ? "Slower" : k === "fast" ? "Faster" : "Normal", onclick: function () { setOpt("speed", k); } });
          }))]),
        h("div", { class: "iascp-row" }, [h("label", { for: "iascp-hold", class: "iascp-lbl", text: "Pause at each point" }),
          h("input", { type: "number", id: "iascp-hold", min: "0", max: "10", step: "0.5", value: "0", class: "iascp-num" }), h("span", { text: "seconds" })]),
        h("p", { class: "iascp-small", text: "Changes are saved in the path as you go. Undo with Ctrl/⌘+Z. Points of camera stops (S1, S2…) are the stops’ own views: changing them here changes the camera stop." }),
        h("p", { class: "iascp-small", id: "iascp-tech" }),
      ]),
    ]);
    root.appendChild(edit);

    // stage bar + small "what readers see" picture
    var ov = $("ias-stage-overlay") || document.body;
    if (!$("iascp-stagebar")) {
      ov.appendChild(h("div", { id: "iascp-stagebar", class: "iascp-stagebar", hidden: true }, [
        h("span", { class: "iascp-hint", html: "<b>Drag</b> turn · <b>right/Shift-drag</b> slide · <b>wheel</b> zoom · <b>double-click</b> orbit there · <b>F</b> frame · drag a <b>numbered point</b> to move it (Shift = height)" }),
        h("span", { class: "iascp-sbtns" }, [
          h("button", { type: "button", class: "iascp-btn iascp-sm", text: "Focus (F)", onclick: focus }),
          h("button", { type: "button", class: "iascp-btn iascp-sm", text: "Top view", onclick: function () { setTop(true); } }),
          h("button", { type: "button", class: "iascp-btn iascp-sm primary", text: "+ Add point here", onclick: addHere }),
        ]),
      ]));
      ov.appendChild(h("div", { id: "iascp-pip", class: "iascp-pip", hidden: true, "aria-label": "What readers see at this moment" }, [h("span", { text: "Readers see" }), h("canvas", { width: "224", height: "126" })]));
    }

    // wire inputs
    $("iascp-usesec").addEventListener("change", function (e) {
      var k = +e.target.value;
      var sec = sections3d()[k];
      if (sec && sec.s.recordingIndex >= 0 && recs()[sec.s.recordingIndex]) { if (S.creating) closeCreate(); pickPath(+sec.s.recordingIndex); }
    });
    var moreT = $("iascp-moretools");
    try { moreT.open = localStorage.getItem("ias.simple.camera.more") === "1"; } catch (e) {}
    moreT.addEventListener("toggle", function () { try { localStorage.setItem("ias.simple.camera.more", moreT.open ? "1" : "0"); } catch (e) {} });
    $("iascp-apply-cb").addEventListener("change", function (e) { S.applyMove = !!e.target.checked; refresh(); });
    var scrub = $("iascp-scrub");
    scrub.addEventListener("input", function () { stopPlay(); setFrame(+scrub.value); });
    var sm = $("iascp-smooth"), smT = 0;
    sm.addEventListener("input", function () {
      clearTimeout(smT);
      smT = setTimeout(function () { setOpt("smooth", +sm.value / 100); }, 120);
    });
    $("iascp-hold").addEventListener("change", function (e) {
      var rec = editable(); if (!rec) return;
      var hf = Math.round(Math.max(0, +e.target.value || 0) * fpsOf(rec));
      rec.points.forEach(function (p) { if (hf) p.hold = hf; else delete p.hold; });
      commit("Pause at each point");
    });
    // hide what this panel replaces: the four tabs, the old list and its own Add button
    wrap.classList.add("iascp-hidden");
    Array.prototype.forEach.call(panel.querySelectorAll(":scope > hr, :scope > .ias-list-block"), function (n) { n.classList.add("iascp-hidden"); });
    // Ready-made: its own "4 · Use it" block is replaced by the shared footer
    try {
      var pv = $("iasc-preview");
      if (pv && pv.parentNode) pv.parentNode.classList.add("iascp-hidden");
      var ap = $("iasc-append-path");
      if (ap && ap.closest(".iasc-row")) ap.closest(".iasc-row").classList.add("iascp-hidden");
      Array.prototype.forEach.call(readyRoot.querySelectorAll("h4"), function (x) { if (/^4\b/.test(x.textContent.trim())) x.classList.add("iascp-hidden"); });
    } catch (e) {}
    try {
      // Record: one explanation (ours), the same button style as everywhere
      Array.prototype.forEach.call(recBlock.querySelectorAll(":scope > p"), function (x) { x.classList.add("iascp-hidden"); });
      var sb = $("startButton"), eb = $("endButton");
      if (sb) { sb.className = "iascp-btn"; sb.style.flex = "1"; }
      if (eb) { eb.className = "iascp-btn"; eb.style.flex = "1"; }
    } catch (e) {}
    try {
      var pcur = $("play-current-recording-btn");
      if (pcur && pcur.parentNode) pcur.parentNode.classList.add("iascp-hidden");
    } catch (e) {}
    return true;
  }
  // 3D sections of the article: [{ i: index in articleStructure.sections, s: section }]
  function sections3d() {
    var out = [];
    try {
      // eslint-disable-next-line no-undef
      (articleStructure.sections || []).forEach(function (s, i) { if (s && s.type === "3d") out.push({ i: i, s: s }); });
    } catch (e) {}
    return out;
  }
  function sectionName(x) { return (x.s.name || x.s.title || "3D scene").trim() || "3D scene"; }
  // the 3D section(s) that show the current path
  function sectionsOfPath(ri) {
    return sections3d().filter(function (x) { return +x.s.recordingIndex === ri && x.s.recordingIndex !== "" && x.s.recordingIndex != null; });
  }
  // F1: "Change camera move…" = the Ready-made gallery, used for the current 3D section
  function openChange() {
    var on = sectionsOfPath(curIdx());
    if (!on.length) {
      toast("This camera path is not shown in any 3D section yet. Pick a 3D section first, or make a new path.", { kind: "info", timeout: 6000 });
    }
    openCreate("ready");
    S.applyMove = on.length > 0;
    refresh();
    var box = $("iascp-createbox");
    if (box) try { box.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) {}
  }
  function openCreate(k) {
    S.applyMove = false;
    if (S.creating === "record" && k !== "record") endRecordIfNeeded();
    S.creating = k || "ready";
    if (S.top && S.creating !== "draw") setTop(false);
    stopPlay();
    refresh();
    var box = $("iascp-createbox");
    if (box && !k) box.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function closeCreate() {
    endRecordIfNeeded();
    S.creating = null;
    refresh();
  }
  function endRecordIfNeeded() {
    var r = recorder();
    if (r && r.isRecording) { try { r.endRecording($("startButton")); } catch (e) {} }
  }
  function createPreview() {
    if (S.creating === "ready") { var b = $("iasc-preview"); if (b) b.click(); }
    else if (S.creating === "record") {
      var r = recorder();
      if (r && r.currentRecording && r.currentRecording.step_1.position.length) {
        try { IAS.cinema.shots.preview(r.currentRecording); } catch (e) {}
      } else toast("Record a camera move first: Start, move, End.", { kind: "warning" });
    }
  }
  function createNow() {
    var k = S.creating;
    if (k === "ready") {
      var before = recs().length;
      var target = curIdx();
      var apply = S.applyMove && target >= 0 && sectionsOfPath(target).length > 0;
      var hist0 = -1;
      try { hist0 = IAS.history.state().index; } catch (e) {}
      var sc0 = scroller();
      try { if (apply && sc0 && sc0.autoSaveCurrentSlides) sc0.autoSaveCurrentSlides(); } catch (e) {}
      var stops = apply && sc0 && sc0.recordingTextSlides ? JSON.parse(JSON.stringify(sc0.recordingTextSlides[target] || [])) : null;
      var b = $("iasc-add");
      if (b) b.click();
      if (apply && recs().length > before) {
        useMoveFor(target, recs().length - 1, stops, hist0);
        refresh();
        return;
      }
      if (recs().length > before) {
        S.creating = null;
        pickPath(recs().length - 1);
        setTimeout(function () { capture("New camera path"); }, 150);
        toast("Path “" + recs()[recs().length - 1].name + "” created. Its points are shown on the stage; drag one to change it.", { kind: "success", timeout: 5000 });
      }
      refresh();
    } else if (k === "points" || k === "draw") newPath(k);
    else if (k === "record") {
      var r = recorder();
      endRecordIfNeeded();
      var cur = r && r.currentRecording;
      if (!cur || !cur.step_1 || !cur.step_1.position.length) { toast("Nothing recorded yet: press Start, move, then End.", { kind: "warning" }); return; }
      cur.name = uniqueName("Moved by hand");
      r.currentRecording = null;
      S.creating = null;
      pushPath(cur, "New camera path");
      toast("Path “" + cur.name + "” saved.", { kind: "success", timeout: 3000 });
    }
  }
  // F1: the new ready-made move (src, just added) becomes the move of path dst, in place: the same
  // path, so every 3D section using it, the timeline and the preview stay in step; its camera stops
  // keep their text, retimed to the new length, and follow the new move (their own views are dropped).
  function useMoveFor(dst, src, stops, hist0) {
    var r = recorder(), sc = scroller();
    var all = r && r.allRecordings;
    if (!all || !all[dst] || !all[src] || dst === src) return false;
    var oldN = frames(all[dst]), newN = frames(all[src]);
    var D = all[dst], uid = D.uid;
    Object.keys(D).forEach(function (k) { delete D[k]; });
    var copy = JSON.parse(JSON.stringify(all[src]));
    Object.keys(copy).forEach(function (k) { D[k] = copy[k]; });
    if (uid) D.uid = uid;
    if (Array.isArray(stops) && sc) {
      var k = oldN > 1 && newN > 1 ? (newN - 1) / (oldN - 1) : 1;
      stops.forEach(function (sl) {
        var f = Math.max(1, Math.round((+sl.frameNumber || 1) * k));
        var d = Math.max(15, Math.round((+sl.durationFrames || 30) * k));
        if (f > newN) f = Math.max(1, newN - d);
        if (f + d > newN + 1) d = Math.max(15, newN + 1 - f);
        sl.frameNumber = f;
        sl.durationFrames = d;
      });
      sc.recordingTextSlides = sc.recordingTextSlides || {};
      sc.recordingTextSlides[dst] = stops;
      // QA 2026-11-28: the sections on this path get the retimed stops too (the reader and the preview
      // read section.textSlides; they kept the old frames, e.g. a stop at 405+70 on a 420-frame Orbit)
      sectionsOfPath(dst).forEach(function (x) {
        if (!x.s.hasTextSlides) return;
        x.s.textSlides = stops.filter(function (q) { return q.frameNumber > 0 && q.durationFrames > 0; }).map(function (q) { var o = { text: q.text, frameNumber: q.frameNumber, durationFrames: q.durationFrames }; if (q.dock) o.dock = q.dock; return o; });
      });
    }
    // back on the section's path (loads its stops and the new frames), then drop the temporary copy
    switchPath(dst);
    all.splice(src, 1);
    try { if (sc && sc.recordingTextSlides) delete sc.recordingTextSlides[src]; } catch (e) {}
    if (r.selectedRecordingIndex >= all.length) r.selectedRecordingIndex = dst;
    try { r.updateRecordingSelector && r.updateRecordingSelector(); } catch (e) {}
    try { sc && sc.updateRecordingSelector && sc.updateRecordingSelector(); } catch (e) {}
    switchPath(dst, true);
    refreshSelectors();
    S.creating = null;
    S.applyMove = false;
    S.sel = -1;
    S.sig = "";
    S.derived = {};
    setTimeout(function () {
      try {
        IAS.history.capture("Change camera move");
        if (hist0 >= 0 && IAS.history.squash) IAS.history.squash(hist0, "Change camera move");
      } catch (e) {}
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "campath" } })); } catch (e) {}
      refresh();
    }, 150);
    var names = sectionsOfPath(dst).map(sectionName);
    toast("The 3D section “" + (names[0] || D.name) + "” now uses “" + D.name + "”." + (Array.isArray(stops) && stops.length ? " Its " + stops.length + " camera stop" + (stops.length === 1 ? "" : "s") + " keep their text. Undo with Ctrl/⌘+Z." : " Undo with Ctrl/⌘+Z."), { kind: "success", timeout: 6000 });
    return true;
  }
  // show path i in the timeline, the camera stops and here (loads its stops)
  function switchPath(i, force) {
    var sel = $("recording-select-scroll");
    var sc = scroller();
    if (sel && sel.querySelector('option[value="' + i + '"]')) {
      if (force || String(sel.value) !== String(i)) {
        sel.value = String(i);
        try { sel.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      }
    } else if (sc && sc.loadRecording) {
      try { sc.loadRecording(i); } catch (e) {}
    }
    var sv = $("saved-recordings-select");
    if (sv && sv.querySelector('option[value="' + i + '"]')) sv.value = String(i);
    try { IAS.timeline && IAS.timeline.selectPath && IAS.timeline.selectPath(i); } catch (e) {}
  }
  // F1: a 3D section switched to another path (Write › edit the 3D section) → the timeline and this
  // panel follow it, so the timeline menu never names a different path than the section.
  var secSig = null;
  function watchSections() {
    var list = sections3d();
    var sig = list.map(function (x) { return x.i + ":" + x.s.recordingIndex; });
    if (secSig && secSig.length === sig.length) {
      for (var k = 0; k < sig.length; k++) {
        if (sig[k] !== secSig[k] && secSig[k].split(":")[0] === sig[k].split(":")[0]) {
          var ri = +list[k].s.recordingIndex;
          if (ri >= 0 && recs()[ri] && ri !== curIdx()) switchPath(ri);
          break;
        }
      }
    }
    secSig = sig;
  }
  function renderUse() {
    var sel = $("iascp-usesec");
    if (!sel) return;
    var list = sections3d(), cur = curIdx();
    var sig = list.map(function (x) { return sectionName(x) + ":" + x.s.recordingIndex; }).join("|") + "#" + cur + "#" + recs().map(function (r) { return r.name; }).join("|");
    var box = $("iascp-use");
    box.hidden = !list.length;
    if (sel._sig === sig) return;
    sel._sig = sig;
    sel.textContent = "";
    var pick = -1;
    list.forEach(function (x, k) {
      sel.appendChild(h("option", { value: String(k), text: sectionName(x) + " (section " + (x.i + 1) + ")" }));
      if (pick < 0 && +x.s.recordingIndex === cur) pick = k;
    });
    if (pick < 0) {
      sel.insertBefore(h("option", { value: "", text: "— not shown in a 3D section —" }), sel.firstChild);
      sel.value = "";
    } else sel.value = String(pick);
    var now = $("iascp-usenow");
    var rec = recs()[cur];
    now.textContent = pick >= 0 && rec ? "Camera move: “" + (rec.name || "Camera path") + "”, " + secs(frames(rec), rec) + " · " + (KIND_WORD[kindOf(rec)] || "") : "Pick a 3D section to change its camera move.";
    $("iascp-change").disabled = pick < 0;
  }
  function renderApply() {
    var row = $("iascp-apply");
    if (!row) return;
    var on = sectionsOfPath(curIdx());
    row.hidden = !(S.creating === "ready" && on.length);
    if (row.hidden) return;
    $("iascp-apply-cb").checked = !!S.applyMove;
    $("iascp-apply-txt").textContent = "Use it in the 3D section “" + sectionName(on[0]) + "” (replaces its camera move; its camera stops keep their text)";
    var cb = $("iascp-create");
    if (cb) cb.textContent = S.applyMove ? "Use this move" : "Create path";
  }
  // the Ready-made form's subject menus: no developer ids ("The hut  #tpl-the-hut")
  function plainTargets() {
    ["iasc-target", "iasc-target2", "iascp-lookobj"].forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      Array.prototype.forEach.call(sel.options, function (o) {
        var t = o.textContent, c = t.replace(/\s+#[\w:-]+\s*$/, "").replace(/^tpl-/, "");
        if (c !== t) o.textContent = c;
      });
    });
    var st = $("iasc-status");
    if (st && /#[\w-]+/.test(st.textContent)) st.textContent = st.textContent.replace(/\s+#[\w:-]+/g, "");
  }

  function setWatch(w) {
    S.watch = w;
    if (w === "camera") { S.pf = null; var pip = $("iascp-pip"); if (pip) pip.hidden = true; }
    refresh();
  }
  function renderList() {
    var box = $("iascp-list");
    if (!box) return;
    var all = recs(), cur = curIdx();
    var sig = all.map(function (r) { return r.name + ":" + frames(r) + ":" + kindOf(r); }).join("|") + "#" + cur;
    if (box._sig === sig) return;
    box._sig = sig;
    box.textContent = "";
    all.forEach(function (rec, i) {
      var nm = rec.name || "Camera path " + (i + 1);
      var meta = (frames(rec) / fpsOf(rec)).toFixed(1) + " s · " + (KIND_WORD[kindOf(rec)] || "") + (Array.isArray(rec.points) ? " · " + rec.points.length + " point" + (rec.points.length === 1 ? "" : "s") : "");
      var row;
      if (typeof window.iasListRow === "function") {
        row = window.iasListRow({
          kind: "camera path", name: nm, meta: meta, selected: i === cur,
          onSelect: function () { if (S.creating) closeCreate(); pickPath(i); },
          editVerb: "Rename",
          onEdit: function (e) { window.iasRowRename(e.currentTarget, rec.name || "", "New name for camera path ‘" + nm + "’", function (v) { window.renameCameraPath(i, v); box._sig = ""; refresh(); }); },
          onDelete: function () { stopPlay(); window.deleteCameraPath(i); setTimeout(function () { box._sig = ""; refresh(); }, 1400); },
          // simplify pass: click the row to edit it; Rename, Duplicate and Delete are in its "⋯" menu
          menu: typeof window.iasRowMenu === "function",
          more: [{ label: "Duplicate", run: function () { duplicatePath(i); } }],
        });
        var acts = row.querySelector(".ias-li-acts");
        if (acts && typeof window.iasRowMenu !== "function") acts.insertBefore(iconBtn("ias-row-dup", ICON_DUP, "Duplicate camera path ‘" + nm + "’", function () { duplicatePath(i); }), acts.lastChild);
      } else row = h("div", { class: "ias-li", text: nm });
      row.setAttribute("role", "listitem");
      if (i === cur) row.classList.add("is-current");
      box.appendChild(row);
    });
    var empty = $("iascp-empty");
    if (empty) empty.hidden = all.length > 0;
  }
  // keep keyboard focus on a point row after the list was rebuilt
  function focusPoint(i) {
    // twice: the list is rebuilt again once the change is saved (commit → refresh)
    [0, 350].forEach(function (ms) {
      setTimeout(function () {
        var r = document.querySelectorAll("#iascp-points .iascp-pt")[i];
        var a = document.activeElement;
        if (r && a !== r && (!a || a === document.body || !a.isConnected || $("iascp-points").contains(a) || a.classList.contains("ias-row-more"))) try { r.focus(); } catch (e) {}
      }, ms);
    });
  }
  function refreshList() {
    var box = $("iascp-points");
    if (!box) return;
    var rec = curRec();
    var A = anchors(rec);
    if (S.sel >= A.length) S.sel = A.length - 1;
    box.textContent = "";
    if (!rec) return;
    if (!A.length) box.appendChild(h("p", { class: "iascp-empty", text: "No points yet. Move the view and press “+ Add point here”, or draw a route in Top view." }));
    var rows = slideRows();
    A.forEach(function (a, i) {
      var sel = i === S.sel;
      var row = h("div", { class: "iascp-pt" + (sel ? " is-sel" : "") + (a.kind === "slide" ? " is-slide" : ""), role: "listitem", tabindex: "0", "aria-current": sel ? "true" : null });
      var img = h("img", { class: "iascp-thumb", alt: "", width: "72", height: "40" });
      setTimeout(function () { var u = thumbOf(a); if (u) img.src = u; }, 30 * i);
      var label = nameOf2(A, i);
      var num = h("span", { class: "iascp-num" + (a.kind === "slide" ? " is-slide" : ""), text: badge(A, i) });
      var info = h("div", { class: "iascp-ptinfo" }, [h("strong", { text: label }), h("span", { class: "iascp-small", text: "at " + secs(a.f, rec) + (a.hold ? " · stays " + secs(a.hold, rec) : "") })]);
      // simplify pass: click the row = go to this view; the picked row shows "Update to this view";
      // Move earlier / later and Delete are in its "⋯" menu (Alt+↑ / Alt+↓ move a focused point)
      var delLabel = a.kind === "slide" ? "Remove this camera stop’s own view" : "Delete point";
      var acts = h("span", { class: "iascp-ptacts" });
      if (sel) acts.appendChild(h("button", { type: "button", class: "iascp-btn iascp-sm iascp-upd", text: "Update to this view", title: "Use the current stage view for " + label, onclick: function (e) { e.stopPropagation(); updateToView(i); } }));
      if (typeof window.iasRowMenu === "function") {
        acts.appendChild(window.iasRowMenu("More for " + label, [
          { label: "Move earlier", key: "Alt+↑", disabled: i === 0, run: function () { reorder(i, -1); focusPoint(S.sel); } },
          { label: "Move later", key: "Alt+↓", disabled: i === A.length - 1, run: function () { reorder(i, 1); focusPoint(S.sel); } },
          { label: delLabel, danger: true, run: function () { removePoint(i); focusPoint(S.sel); } },
        ]));
      } else {
        acts.appendChild(iconBtn("", ICON.up, "Move earlier in the path", function () { reorder(i, -1); }, i === 0));
        acts.appendChild(iconBtn("", ICON.down, "Move later in the path", function () { reorder(i, 1); }, i === A.length - 1));
        acts.appendChild(iconBtn("ias-row-del", ICON.del, delLabel, function () { removePoint(i); }));
      }
      row.setAttribute("title", "Go to this view");
      row.setAttribute("aria-label", label + ", at " + secs(a.f, rec) + ". Enter: go to this view. Alt+Up / Alt+Down: move it.");
      row.appendChild(num); row.appendChild(img); row.appendChild(info); row.appendChild(acts);
      row.addEventListener("click", function () { goTo(i); focusPoint(i); if (S.top) drawTop(); });
      row.addEventListener("keydown", function (e) {
        if (e.target !== row) return;
        if (e.key === "Enter") { e.preventDefault(); goTo(i); focusPoint(i); }
        else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          var d = e.key === "ArrowUp" ? -1 : 1;
          if (A[i + d]) { reorder(i, d); refresh(); focusPoint(S.sel); }
        }
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removePoint(i); }
      });
      box.appendChild(row);
    });
    // the picked point: time, which slide it shows with, height
    var det = $("iascp-detail");
    det.textContent = "";
    var a = A[S.sel];
    if (a && rec) {
      var g = groundAt(a.p[0], a.p[2], a.p[1] + 0.5);
      var hInp = h("input", { type: "range", min: "0", max: String(Math.max(10, Math.ceil(sceneRadius() * 2.5))), step: "0.1", value: String(Math.max(0, a.p[1] - g)), "aria-label": "Height above the ground" });
      var hOut = h("output", { text: (a.p[1] - g).toFixed(1) + " m" });
      hInp.addEventListener("input", function () { hOut.textContent = (+hInp.value).toFixed(1) + " m"; });
      hInp.addEventListener("change", function () {
        editable();
        var b = anchors()[S.sel];
        if (!b) return;
        var np = [b.p[0], +(g + +hInp.value).toFixed(3), b.p[2]];
        setPose(b, np, b.t, "Camera point height");
      });
      var time = h("input", { type: "number", min: "0", step: "0.1", class: "iascp-num", value: (a.f / fpsOf(rec)).toFixed(1), disabled: a.kind === "slide" ? true : null, "aria-label": "Time of this point in seconds" });
      time.addEventListener("change", function () { setTime(S.sel, +time.value); });
      var sl = h("select", { class: "iascp-select", "aria-label": "Show this view with a camera stop" });
      sl.appendChild(h("option", { value: "-1", text: "No camera stop" }));
      rows.forEach(function (r, k) {
        var words = (r.querySelector(".ql-editor") || r).textContent.trim().split(/\s+/).slice(0, 4).join(" ");
        sl.appendChild(h("option", { value: String(k), text: "Stop " + (k + 1) + (words ? " · " + words : "") }));
      });
      sl.value = a.kind === "slide" ? String(a.slide) : "-1";
      sl.addEventListener("change", function () { linkSlide(S.sel, +sl.value); });
      det.appendChild(h("h5", { text: a.kind === "slide" ? "Stop " + (a.slide + 1) + " (its camera view)" : nameOf2(A, S.sel) }));
      det.appendChild(h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "Height" }), hInp, hOut]));
      det.appendChild(h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "At" }), time, h("span", { text: "s" }),
        a.kind === "slide" ? h("span", { class: "iascp-small", text: "(set by the camera stop’s timing)" }) : null]));
      if (rows.length) det.appendChild(h("div", { class: "iascp-row" }, [h("span", { class: "iascp-lbl", text: "Shows with" }), sl]));
    }
  }
  function syncStagebar() {
    var bar = $("iascp-stagebar");
    if (bar) bar.hidden = !(S.active && !S.top);
    var pip = $("iascp-pip");
    if (pip && (!S.active || S.top || S.watch !== "outside" || S.pf == null)) pip.hidden = true;
  }
  function refresh() {
    if (!$("iascp")) return;
    renderList();
    var rec = curRec();
    var create = $("iascp-createbox"), edit = $("iascp-edit");
    create.hidden = !S.creating;
    Array.prototype.forEach.call(create.querySelectorAll(".iascp-seg [data-k]"), function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-k") === S.creating)); });
    Array.prototype.forEach.call(create.querySelectorAll(".iascp-cpane"), function (p) { p.hidden = p.getAttribute("data-k") !== S.creating; });
    var pv = $("iascp-cpreview");
    if (pv) pv.hidden = !(S.creating === "ready" || S.creating === "record");
    var cb = $("iascp-create");
    if (cb) cb.textContent = "Create path";
    renderUse();
    renderApply();
    plainTargets();
    $("iascp-new").hidden = !!S.creating;
    edit.hidden = !!S.creating || !rec;
    if (rec && !S.creating) {
      $("iascp-edit-h").textContent = "Edit “" + (rec.name || "Camera path") + "”";
      $("iascp-kind").textContent = KIND_WORD[kindOf(rec)] || "";
      var n = frames(rec);
      var scrub = $("iascp-scrub");
      scrub.max = String(Math.max(1, n - 1));
      var f = Math.round(frameNow());
      if (document.activeElement !== scrub) scrub.value = String(f);
      $("iascp-time").textContent = secs(f, rec) + " / " + secs(Math.max(0, n - 1), rec);
      Array.prototype.forEach.call(edit.querySelectorAll(".iascp-watch [data-w]"), function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-w") === S.watch)); });
      Array.prototype.forEach.call(edit.querySelectorAll(".iascp-speed [data-s]"), function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-s") === speedOf(rec))); });
      var sm = $("iascp-smooth");
      if (document.activeElement !== sm) sm.value = String(Math.round(smoothOf(rec) * 100));
      var cv = $("iascp-convert");
      if (!Array.isArray(rec.points)) {
        cv.hidden = false;
        cv.textContent = "Made as a " + (kindOf(rec) === "ready" ? "ready-made move" : kindOf(rec) === "recorded" ? "recording" : "path of points") + ". Its turning points are marked on the stage. Change one (drag it, or use the buttons) and the path becomes editable point by point.";
      } else cv.hidden = true;
      var top = $("iascp-topbtn");
      if (top) { top.setAttribute("aria-pressed", String(S.top)); top.textContent = S.top ? "Back to 3D" : "Top view"; }
      var hold = $("iascp-hold");
      if (hold && document.activeElement !== hold) { var p0 = (rec.points || [])[0]; hold.value = p0 && p0.hold ? (p0.hold / fpsOf(rec)).toFixed(1) : "0"; }
      var tech = $("iascp-tech");
      if (tech) tech.textContent = n + " frames at " + Math.round(fpsOf(rec)) + " per second.";
      fillObjects();
      refreshList();
      renderWarn();
    }
    syncStagebar();
    if (S.top) drawTop();
  }
  function fillObjects() {
    var sel = $("iascp-lookobj");
    if (!sel) return;
    var list = [];
    try { list = IAS.cinema.shots.targets(); } catch (e) {}
    var sig = list.map(function (t) { return t.el.id; }).join(",");
    if (sel._sig === sig) return;
    sel._sig = sig;
    var cur = sel.value;
    sel.textContent = "";
    sel.appendChild(h("option", { value: "", text: "Middle of the scene" }));
    var seen = {};
    list.forEach(function (t) {
      if (!t.el.id) { var k = 1; while (document.getElementById("cam-target-" + k)) k++; t.el.id = "cam-target-" + k; }
      var name = t.label.replace(/\s+#.*$/, "").replace(/^tpl-/, "").replace(/[-_]+/g, " ").trim() || "Object";
      name = name.charAt(0).toUpperCase() + name.slice(1);
      seen[name] = (seen[name] || 0) + 1;
      sel.appendChild(h("option", { value: t.el.id, text: seen[name] > 1 ? name + " " + seen[name] : name }));
    });
    if (cur) sel.value = cur;
  }

  /* ───────────────────────── phone safe frame (journalist panel F2) ─────────────────────────
   * The published page keeps the camera's sideways view on a phone held upright (fitCamera in the
   * export widens the up-down angle instead), so a phone shows a strip as wide as the stage is
   * tall: things framed near the stage's left or right edge are cut off there. While a camera stop
   * or point is framed, that strip is outlined on the stage and the rest is dimmed. */
  function safeFrame() {
    var on = !!((S.active && !S.top && !S.creating) || document.body.classList.contains("ias-sl-orbiting"));
    var cv = canvas();
    var box = $("iascp-safe");
    if (!on || !cv) { if (box) box.hidden = true; return; }
    var r = cv.getBoundingClientRect();
    if (!(r.width > 40 && r.height > 40)) { if (box) box.hidden = true; return; }
    // inside the stage overlay, under its buttons (they stay bright and clickable); else over the canvas
    var ov = $("ias-stage-overlay");
    var orr = ov ? ov.getBoundingClientRect() : null;
    var inOv = !!(orr && Math.abs(orr.left - r.left) < 2 && Math.abs(orr.top - r.top) < 2 && Math.abs(orr.width - r.width) < 2 && Math.abs(orr.height - r.height) < 2);
    if (!box) {
      box = h("div", { id: "iascp-safe", class: "iascp-safe", "aria-hidden": "true" }, [
        h("div", { class: "iascp-safe-box" }, [h("span", { class: "iascp-safe-lbl", text: "Phone screen" })]),
      ]);
      box.style.overflow = "hidden";
    }
    var parent = inOv ? ov : document.body;
    if (box.parentNode !== parent) parent.insertBefore(box, inOv ? parent.firstChild : null);
    box.hidden = false;
    var w = Math.min(r.width, r.height);
    if (inOv) {
      box.style.position = "absolute";
      box.style.left = box.style.top = "0px";
      box.style.width = box.style.height = "100%";
      box.style.zIndex = "0";
    } else {
      box.style.position = "fixed";
      box.style.left = r.left + "px";
      box.style.top = r.top + "px";
      box.style.width = r.width + "px";
      box.style.height = r.height + "px";
      box.style.zIndex = "";
    }
    box.style.right = "auto";
    box.style.bottom = "auto";
    var inner = box.firstChild;
    inner.style.width = Math.round(w) + "px";
    inner.style.flex = "none";
    // nothing to show when the stage is already as narrow as a phone strip
    inner.style.visibility = w >= r.width - 2 ? "hidden" : "";
  }

  /* ───────────────────────── activation ───────────────────────── */
  function setActive(on) {
    if (on === S.active) return;
    S.active = on;
    if (on) {
      startOrbit();
      S.sig = "";
      requestAnimationFrame(tick);
      scheduleWarn();
      refresh();
    } else {
      stopPlay();
      stopOrbit();
      if (S.top) setTop(false);
      S.pf = null;
      if (S.group) S.group.visible = false;
      var pip = $("iascp-pip"); if (pip) pip.hidden = true;
      poke();
    }
    syncStagebar();
  }
  function check() {
    if (!$("iascp")) mount();
    try { watchSections(); } catch (e) {}
    setActive(panelOpen());
    if (S.active) {
      var sig = curIdx() + ":" + frames(curRec()) + ":" + recs().length + ":" + JSON.stringify((curRec() || {}).points || "").length + ":" + slideRows().map(function (r) { var c = IAS.slides && IAS.slides.camOf ? IAS.slides.camOf(r) : null; return startOf(r) + (c && c.v ? c.v.p.join() : ""); }).join(",");
      if (sig !== S.visSig) { S.visSig = sig; S.sig = ""; scheduleWarn(); refresh(); }
      else { renderList(); renderUse(); plainTargets(); }
    }
  }
  function init() {
    // the old "+ Add camera path" entry points now open the one "New camera path" flow
    window.iasAddCameraPath = function () {
      try { if (IAS.nav && IAS.nav.go) IAS.nav.go("camera", "camera-panel"); } catch (e) {}
      setTimeout(function () { openCreate("ready"); }, 50);
    };
    document.addEventListener("ias:navchange", function () { setTimeout(check, 30); });
    document.addEventListener("ias:project-loaded", function () { S.derived = {}; S.tcache = {}; S.thumbs = {}; S.sel = -1; setTimeout(check, 300); });
    document.addEventListener("ias:paths-changed", function (e) { if (e.detail && e.detail.source === "campath") return; S.sig = ""; setTimeout(check, 30); });
    document.addEventListener("ias:slides-changed", function () { S.sig = ""; setTimeout(check, 60); });
    window.addEventListener("resize", function () { if (S.top) setTimeout(renderMap, 100); });
    setInterval(check, 700);
    setInterval(function () { try { safeFrame(); } catch (e) {} }, 250);
    var tries = 0;
    (function late() { if (!mount() && ++tries < 40) setTimeout(late, 400); else check(); })();
  }

  var CSS = [
    "#camera-panel.iascp-on .iascp-hidden{display:none!important}",
    "#iascp #startButton,#iascp #endButton{background:var(--surface,#fbf8f2)!important;color:var(--text,#1b1a17)!important;border:1px solid var(--rule-strong,#c3b9a7);box-shadow:none;transform:none;min-height:36px;padding:0 14px;font:600 13px/1 var(--font-ui,system-ui)}",
    "#iascp #startButton:hover,#iascp #endButton:hover{border-color:var(--ink,#1b1a17);background:var(--surface,#fbf8f2)!important}",
    "#iascp #startButton:disabled,#iascp #endButton:disabled{opacity:.45;cursor:default}",
    ".iascp{display:flex;flex-direction:column;gap:14px;margin-top:4px}",
    ".iascp-sec{background:var(--surface,#fbf8f2);border:1px solid var(--rule,#d9d1c3);border-radius:var(--radius,8px);padding:12px 14px}",
    ".iascp-sec[hidden]{display:none}",
    ".iascp-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 6px}",
    ".iascp h4{margin:0;font:600 15px/1.25 var(--font-ui,system-ui);color:var(--text,#1b1a17);letter-spacing:0;text-transform:none}",
    ".iascp h5{margin:10px 0 6px;font:600 13px/1.2 var(--font-ui,system-ui);color:var(--text,#1b1a17)}",
    ".iascp-kind{font:500 11px/1 var(--font-mono,monospace);color:var(--text-muted,#6b6358);text-transform:uppercase;letter-spacing:.06em}",
    ".iascp-empty{margin:4px 0 8px;font-size:13px;color:var(--text-muted,#6b6358)}",
    ".iascp-empty[hidden]{display:none}",
    ".iascp #iascp-list .ias-li.is-current{border-color:var(--accent,#d6452f);box-shadow:inset 3px 0 0 var(--accent,#d6452f);background:var(--accent-soft,#f7ddd5)}",
    ".panel .iascp-btn,.iascp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:auto;min-height:36px;margin:0;padding:0 14px;border-radius:var(--radius-sm,4px);border:1px solid var(--rule-strong,#c3b9a7);background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);font:600 13px/1 var(--font-ui,system-ui);cursor:pointer;box-shadow:none;transform:none;white-space:nowrap}",
    ".panel .iascp-btn:hover,.iascp-btn:hover{border-color:var(--ink,#1b1a17);background:var(--surface,#fbf8f2);transform:none;box-shadow:none}",
    ".panel .iascp-btn.primary,.iascp-btn.primary{background:var(--accent,#d6452f);border-color:var(--accent,#d6452f);color:#fff}",
    ".panel .iascp-btn.primary:hover,.iascp-btn.primary:hover{background:var(--accent-hover,#b8371f);border-color:var(--accent-hover,#b8371f)}",
    ".panel .iascp-btn.ghost,.iascp-btn.ghost{background:transparent;border-color:transparent;color:var(--text-2,#3d3830)}",
    ".panel .iascp-btn.ghost:hover{border-color:var(--rule-strong,#c3b9a7)}",
    ".iascp-btn[hidden]{display:none}",
    ".iascp-btn:focus-visible,.iascp-chip:focus-visible,.iascp-seg button:focus-visible,.iascp-pt:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
    ".iascp-btn.iascp-sm{min-height:30px;padding:0 10px;font-size:12px}",
    ".iascp-btn.is-on,.iascp-btn[aria-pressed=true]{background:var(--ink,#1b1a17);color:#fff;border-color:var(--ink,#1b1a17)}",
    ".iascp-new{width:100%!important;margin-top:4px!important}",
    ".iascp-step{margin:2px 0 8px;font-size:12px;color:var(--text-muted,#6b6358)}",
    ".iascp-seg{display:flex;gap:2px;padding:3px;background:var(--paper-2,#eae3d6);border-radius:var(--radius,8px);margin:0 0 10px}",
    ".panel .iascp-seg button{flex:1;min-height:32px;margin:0;padding:0 6px;border:0;border-radius:6px;background:transparent;color:var(--text-2,#3d3830);font:600 12px/1.1 var(--font-ui,system-ui);cursor:pointer;box-shadow:none;transform:none;width:auto}",
    ".panel .iascp-seg button[aria-selected=true],.panel .iascp-seg button[aria-checked=true]{background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);box-shadow:var(--shadow-1)}",
    ".iascp-cpane[hidden]{display:none}",
    ".iascp-cpane .content-block{margin:0;padding:0;border:0;background:transparent;box-shadow:none}",
    ".iascp-note{margin:0 0 10px;font-size:13px;line-height:1.45;color:var(--text-2,#3d3830)}",
    ".iascp-note[hidden]{display:none}",
    ".iascp-howto{font-size:13px;line-height:1.9;color:var(--text-2,#3d3830);margin:0 0 6px}",
    ".iascp-howto span{display:inline-grid;place-items:center;width:18px;height:18px;margin-right:6px;border-radius:50%;background:var(--accent-2,#2e8c99);color:#fff;font:700 11px/1 var(--font-ui,system-ui)}",
    ".iascp-foot{display:flex;align-items:center;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--rule,#d9d1c3)}",
    ".iascp-grow{flex:1}",
    ".iascp-play{display:flex;align-items:center;gap:8px;margin:4px 0 6px}",
    ".iascp-play input[type=range]{flex:1;min-width:0;accent-color:var(--accent,#d6452f)}",
    ".iascp-time{font:500 11px/1 var(--font-mono,monospace);color:var(--text-muted,#6b6358);white-space:nowrap}",
    ".iascp-watch{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--text-muted,#6b6358);margin:0 0 10px}",
    ".panel .iascp-watch button{width:auto;margin:0;min-height:26px;padding:0 8px;border:1px solid var(--rule,#d9d1c3);border-radius:999px;background:transparent;color:var(--text-2,#3d3830);font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;box-shadow:none;transform:none}",
    ".panel .iascp-watch button[aria-checked=true]{background:var(--ink,#1b1a17);border-color:var(--ink,#1b1a17);color:#fff}",
    ".iascp-tools{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}",
    ".iascp-points{display:flex;flex-direction:column;gap:4px;margin:0 0 6px}",
    ".iascp-pt{display:grid;grid-template-columns:22px 72px 1fr;grid-template-rows:auto auto;align-items:center;column-gap:8px;row-gap:0;padding:4px 4px 2px 6px;border:1px solid var(--rule,#d9d1c3);border-radius:var(--radius-sm,4px);background:var(--paper,#f4efe6);cursor:pointer}",
    ".iascp-pt.is-sel{border-color:var(--accent,#d6452f);box-shadow:inset 3px 0 0 var(--accent,#d6452f);background:var(--accent-soft,#f7ddd5)}",
    ".iascp-num{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--accent-2,#2e8c99);color:#fff;font:700 11px/1 var(--font-ui,system-ui)}",
    ".iascp-num.is-slide{background:var(--ochre,#c99a2e)}",
    ".iascp-pt.is-sel .iascp-num{background:var(--accent,#d6452f)}",
    ".iascp-thumb{width:72px;height:40px;border-radius:3px;background:var(--stage-2,#1c1c20);object-fit:cover;display:block}",
    ".iascp-ptinfo{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:13px}",
    ".iascp-ptinfo strong{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".iascp-pt .iascp-num{grid-row:1/3}.iascp-pt .iascp-thumb{grid-row:1/3}.iascp-ptinfo{flex-direction:row!important;flex-wrap:wrap;align-items:baseline;column-gap:6px!important;row-gap:0!important}.iascp-ptinfo strong{flex:none}.iascp-ptacts{display:inline-flex;gap:0;grid-column:3;justify-content:flex-start;margin-left:-6px}",
    ".panel .iascp-ptacts .ias-row-act{width:28px;height:26px;min-width:28px}",
    ".panel .iascp-ptacts .ias-row-act:disabled{opacity:.3;cursor:default}",
    ".iascp-small{font-size:12px;color:var(--text-muted,#6b6358);margin:2px 0}",
    ".iascp-detail:empty{display:none}",
    ".iascp-detail{border-top:1px dashed var(--rule,#d9d1c3);margin:6px 0;padding-top:4px}",
    ".iascp-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:6px 0;font-size:13px}",
    ".iascp-row input[type=range]{flex:1;min-width:80px;accent-color:var(--accent-2,#2e8c99)}",
    ".iascp-lbl{min-width:78px;font-weight:600;font-size:12px;color:var(--text-2,#3d3830)}",
    ".iascp-end{font-size:11px;color:var(--text-muted,#6b6358)}",
    ".panel .iascp-num[type=number],.iascp input.iascp-num{width:64px;min-height:28px;margin:0;padding:0 6px;border:1px solid var(--rule-strong,#c3b9a7);border-radius:4px;font:inherit}",
    ".panel .iascp-select,.iascp-select{flex:1;min-width:0;max-width:190px;min-height:28px;margin:0;padding:0 6px;border:1px solid var(--rule-strong,#c3b9a7);border-radius:4px;background:var(--surface,#fbf8f2);font:inherit;font-size:12px}",
    ".panel .iascp-chip,.iascp-chip{width:auto;margin:0;min-height:28px;padding:0 10px;border:1px solid var(--rule-strong,#c3b9a7);border-radius:999px;background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;box-shadow:none;transform:none}",
    ".panel .iascp-chip:hover{border-color:var(--ink,#1b1a17)}",
    ".iascp-all{border-top:1px solid var(--rule,#d9d1c3);margin-top:8px;padding-top:4px}",
    ".iascp-warn{margin:8px 0;padding:8px 10px;border-radius:4px;background:#fbefd6;border:1px solid #e3c27a;font-size:13px;color:#5b4410}",
    ".iascp-warn[hidden]{display:none}",
    ".iascp-warnrow{display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".panel .iascp-link{width:auto;margin:0;padding:0 4px;border:0;background:none;color:var(--accent-2-ink,#1f6e79);text-decoration:underline;font:600 12px var(--font-ui,system-ui);cursor:pointer;box-shadow:none}",
    ".iascp-more{margin-top:8px;font-size:13px}",
    ".iascp-more summary{cursor:pointer;font-weight:600;color:var(--text-2,#3d3830)}",
    ".iascp-convert{padding:8px 10px;background:var(--paper-2,#eae3d6);border-radius:4px}",
    ".iascp-stagebar{position:absolute;left:10px;right:10px;bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 8px 6px 12px;background:rgba(18,18,20,.82);color:#e9e4da;border-radius:8px;font:12px/1.35 var(--font-ui,system-ui);pointer-events:auto;backdrop-filter:blur(4px)}",
    ".iascp-stagebar[hidden]{display:none}",
    ".iascp-stagebar b{color:#fff;font-weight:600}",
    ".iascp-hint{flex:1 1 240px;min-width:0}",
    ".iascp-sbtns{display:inline-flex;gap:6px;flex-wrap:wrap}",
    ".iascp-stagebar .iascp-btn:not(.primary){background:rgba(255,255,255,.08);color:#fff;border-color:rgba(255,255,255,.3)}",
    ".iascp-pip{position:absolute;right:10px;top:10px;padding:4px;background:rgba(18,18,20,.85);border-radius:6px;pointer-events:none;color:#e9e4da;font:600 10px/1 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase}",
    ".iascp-pip[hidden]{display:none}",
    ".iascp-pip span{display:block;padding:2px 2px 4px}",
    ".iascp-pip canvas{display:block;width:224px;height:126px;border-radius:3px}",
    ".iascp-top{position:absolute;inset:0;display:flex;flex-direction:column-reverse;background:#121214;pointer-events:auto;z-index:6}",
    ".iascp-topbar{display:flex;align-items:center;gap:8px;height:44px;flex:none;padding:0 8px 0 12px;background:#1c1c20;color:#e9e4da;font:12px/1.3 var(--font-ui,system-ui)}",
    ".iascp-tophint{flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:11.5px}",
    ".iascp-topbar .iascp-btn:not(.is-on){background:rgba(255,255,255,.08);color:#fff;border-color:rgba(255,255,255,.3)}",
    ".iascp-topcv{display:block;flex:1;cursor:copy;touch-action:none}",
    ".iascp-top.is-drawing .iascp-topcv{cursor:crosshair}",
    ".iascp-use .iascp-usesel{max-width:none}",
    ".iascp-use[hidden]{display:none}",
    ".iascp-apply{display:flex;align-items:flex-start;gap:8px;margin:12px 0 0;padding:8px 10px;border-radius:6px;background:var(--paper-2,#eae3d6);font-size:13px;line-height:1.4;color:var(--text,#1b1a17);cursor:pointer}",
    ".iascp-apply[hidden]{display:none}",
    ".iascp-apply input{margin:2px 0 0;width:18px;height:18px;flex:none;accent-color:var(--accent,#d6452f)}",
    /* the Ready-made form's subject menus were squashed to two letters ("Va", "Th") */
    ".iascp .iasc-row{flex-wrap:wrap}.iascp .iasc-row select{flex:1 1 150px;min-width:140px;max-width:100%}",
    "@media (prefers-reduced-motion: reduce){.iascp *{transition:none!important}}",
    // phones: the timeline head (ias-core.js) fits in one row; "Line up" (snap) keeps its desktop place
    "@media (max-width:700px){.ias-tl-head label.ias-tl-hide-sm,.ias-tl-head .ias-tl-sep{display:none}.ias-tl-head{gap:5px;padding:0 6px}.ias-tl-head input[type=range]{width:44px}.ias-tl-head select{max-width:120px}}",
  ].join("\n");
  function injectCSS() {
    if ($("iascp-css")) return;
    var st = document.createElement("style");
    st.id = "iascp-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { injectCSS(); init(); });
  else { injectCSS(); init(); }


  IAS.campath = {
    refresh: function () { S.sig = ""; refresh(); },
    addHere: addHere,
    removePoint: removePoint,
    selectPoint: function (i) { S.sel = i; S.sig = ""; refresh(); },
    goTo: goTo,
    updateToView: updateToView,
    reorder: reorder,
    setTop: setTop,
    play: play,
    stop: stopPlay,
    setFrame: setFrame,
    setWatch: setWatch,
    anchors: function () { return anchors(); },
    build: build,
    rebuildRec: rebuildRec,
    convert: function (rec) { var r = convert(rec || curRec(), true); if (r) commit("Path turned into points"); return r; },
    fromStroke: fromStroke,
    applyHeight: applyHeight,
    applyLook: applyLook,
    setOpt: setOpt,
    linkSlide: linkSlide,
    newPath: newPath,
    openCreate: openCreate,
    openChange: openChange,
    useMoveFor: useMoveFor,
    createNow: createNow,
    duplicatePath: duplicatePath,
    pickPath: pickPath,
    focus: focus,
    // timeline CAM lane: delete the point at this (0-based) frame
    removeAtFrame: function (f) {
      var A = anchors(), k = -1;
      A.forEach(function (a, i) { if (k < 0 && Math.abs(a.f - f) <= 1) k = i; });
      return k >= 0 ? removePoint(k) : false;
    },
    get warnings() { return S.warnings.slice(); },
    state: S,
  };
})();
