/* ias-slides.js — one connected "Slide" model for 3D sections (editor only, plain JS).
 *
 * A slide = its text card + its camera view + when it shows (start / length on
 * the timeline). Every place that shows slides selects the SAME slide:
 *   - Story › Slides list (each row is a slide; the selected one opens as the
 *     Slide editor: text, timing, camera steps, order / duplicate / delete)
 *   - the timeline (SLIDES lane clips, CAM lane view markers)
 *   - the card over the 3D stage (click it to edit the text in place)
 *   - the reader preview (scrolling it selects the slide on screen; clicking a
 *     card opens it here through ias-clickedit.js → IAS.timeline.openSlide)
 * Selecting moves the camera to the slide, scrolls the preview (IAS.sync) and
 * highlights it in the timeline and the list.
 *
 * Camera per slide (no separate camera area needed):
 *   rec.slideCams = [{ f, v: { p:[x,y,z], r:[x,y,z] (deg, YXZ) } | null,
 *                      none: true|undefined, move: "smooth"|"cut"|"orbit",
 *                      speed: "slow"|"normal"|"fast" }]
 *   stored on the camera path (recording) object, aligned with the path's
 *   slide list (f = the slide's frameNumber, used to re-align). Recordings
 *   are saved whole (captureSceneData deep-copies them), so this survives save,
 *   reload and undo without any change to the slide data format. Old projects
 *   have no slideCams: every slide then shows the view its saved camera path
 *   already has at that frame ("from the camera path") and nothing is rebuilt.
 *   As soon as a slide gets its own view, the path frames AROUND it are
 *   rebuilt: hold the view while the slide shows, move from the previous
 *   slide's view in the gap before it (move style + speed of the arriving
 *   slide), move on to the next slide's view after it. Frames between two
 *   slides that both have no own view are never touched, so old paths keep
 *   playing the same.
 *
 * Public: IAS.slides = { select, selected, add, duplicate, remove, move,
 *   setView, clearView, preview, rows, camOf, thumb, rebuild, stateOf }
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.slides) return;

  var FPS_DEF = 30;
  var MIN_DUR = 15; // frames: shortest slide (0.5 s at 30 fps)
  var GAP_MIN = 12; // frames: shortest camera move between two slides
  var BIG_WORDS = 60; // confirm before deleting a slide with more words than this (or a picture)
  var SPEEDS = { slow: 1, normal: 0.75, fast: 0.45 };

  var S = { sel: null, editing: null, orbit: null, thumbs: {}, queue: [], busy: false, lastSoft: 0 };

  /* ───────────────────────── data access ───────────────────────── */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return (e && e.components && e.components["camera-movement-recorder"]) || null;
  }
  function recIdx() { var sc = scroller(); return sc ? sc.currentRecordingIndex : -1; }
  function curRec() {
    var r = recorder(), i = recIdx();
    return r && r.allRecordings && i >= 0 ? r.allRecordings[i] || null : null;
  }
  function stepOf(rec) {
    if (!rec) return null;
    var k = Object.keys(rec).filter(function (x) { return x.indexOf("step_") === 0; })[0];
    return k ? rec[k] : null;
  }
  function fpsOf(rec) {
    var st = stepOf(rec), r = st && +st.frameRate;
    if (!(r > 0) && st && +st.duration > 0 && +st.frameCount > 0) r = st.frameCount / st.duration;
    return r > 0 ? r : FPS_DEF;
  }
  function container() { return document.querySelector("#scroll-panel .text-inputs-container") || document.querySelector(".text-inputs-container"); }
  function rows() {
    var c = container();
    return c ? Array.prototype.slice.call(c.querySelectorAll(".text-input-row")) : [];
  }
  function quillOf(row) {
    var c = row && row.querySelector(".quill-editor-container");
    return c && c.quillInstance;
  }
  function htmlOf(row) { var q = quillOf(row); return q ? q.root.innerHTML : ""; }
  function plainOf(row) {
    var q = quillOf(row);
    var t = q ? (typeof q.getText === "function" ? q.getText() : q.root.textContent) : "";
    return (t || "").replace(/\s+/g, " ").trim();
  }
  function startOf(row) { return parseInt((row.querySelector(".frameNumber") || {}).value, 10) || 0; }
  function durOf(row) { return parseInt((row.querySelector(".durationFrames") || {}).value, 10) || 0; }
  function setTiming(row, start, dur) {
    var a = row.querySelector(".frameNumber"), b = row.querySelector(".durationFrames");
    if (a && start != null) { a.value = String(Math.round(start)); a.dispatchEvent(new Event("input", { bubbles: true })); }
    if (b && dur != null) { b.value = String(Math.round(dur)); b.dispatchEvent(new Event("input", { bubbles: true })); }
  }
  function indexOfRow(row) { return rows().indexOf(row); }
  function capture(label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
  function toast(msg, o) {
    try { if (IAS.toast) return IAS.toast(msg, o || { kind: "info", timeout: 4000 }); } catch (e) {}
    try { window.showNotification && window.showNotification(msg, "info"); } catch (e) {}
  }
  function changed() {
    try { document.dispatchEvent(new CustomEvent("ias:slides-changed", { detail: { source: "slides" } })); } catch (e) {}
    try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ───────────────────────── per-slide camera data ───────────────────────── */
  // The live copy sits on the row (row._iasCam); persist() mirrors it onto the path.
  function camOf(row) {
    if (!row) return null;
    if (!row._iasCam) row._iasCam = { v: null };
    return row._iasCam;
  }
  function persist() {
    var rec = curRec();
    if (!rec) return;
    var list = rows().map(function (row) {
      var c = camOf(row), o = { f: startOf(row) };
      if (c.v) o.v = { p: c.v.p.slice(), r: c.v.r.slice() };
      if (c.none) o.none = true;
      if (c.move && c.move !== "smooth") o.move = c.move;
      if (c.speed && c.speed !== "normal") o.speed = c.speed;
      return o;
    });
    var any = list.some(function (o) { return o.v || o.none || o.move || o.speed; });
    if (any) rec.slideCams = list;
    else delete rec.slideCams;
  }
  // rows were (re)built from saved data: give each its camera entry back
  function attach() {
    var rec = curRec(), list = (rec && Array.isArray(rec.slideCams) && rec.slideCams) || [];
    var used = {};
    rows().forEach(function (row, i) {
      if (row._iasCamRec === rec && row._iasCam) return; // already attached for this path
      var f = startOf(row), pick = -1;
      if (list[i] && +list[i].f === f) pick = i;
      for (var k = 0; pick < 0 && k < list.length; k++) if (!used[k] && +list[k].f === f) pick = k;
      var o = pick >= 0 ? list[pick] : null;
      if (pick >= 0) used[pick] = 1;
      row._iasCam = {
        v: o && o.v && Array.isArray(o.v.p) && Array.isArray(o.v.r) ? { p: o.v.p.map(Number), r: o.v.r.map(Number) } : null,
        none: !!(o && o.none && !o.v),
        move: (o && o.move) || "smooth",
        speed: (o && o.speed) || "normal",
      };
      row._iasCamRec = rec;
    });
  }
  // "set" (own view) | "path" (an older project's saved camera path) | "none"
  function stateOf(row) {
    var c = camOf(row);
    if (c.v) return "set";
    if (c.none) return "none";
    return stepOf(curRec()) ? "path" : "none";
  }

  /* ───────────────────────── poses + path rebuild ───────────────────────── */
  function T() { return window.THREE; }
  function D2R(d) { return (d * Math.PI) / 180; }
  function quatOf(r) {
    var THREE = T();
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(D2R(+r[0] || 0), D2R(+r[1] || 0), D2R(+r[2] || 0), "YXZ"));
  }
  function degOf(q) {
    var THREE = T(), e = new THREE.Euler().setFromQuaternion(q, "YXZ");
    var k = 180 / Math.PI;
    return [+(e.x * k).toFixed(3), +(e.y * k).toFixed(3), +(e.z * k).toFixed(3)];
  }
  function poseAt(st, f) {
    var n = st && st.position ? st.position.length : 0;
    if (!n) return null;
    f = clamp(Math.round(f), 0, n - 1);
    return { p: st.position[f].map(Number), r: (st.rotation[f] || [0, 0, 0]).map(Number) };
  }
  function ease(u) { return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
  function fwd(q) { return new (T().Vector3)(0, 0, -1).applyQuaternion(q); }
  // centre an "orbit" move turns around: where the two views' sight lines pass closest
  function pivotOf(A, B) {
    var THREE = T();
    var p0 = new THREE.Vector3().fromArray(A.p), p1 = new THREE.Vector3().fromArray(B.p);
    var d0 = fwd(quatOf(A.r)), d1 = fwd(quatOf(B.r));
    var w = p0.clone().sub(p1), a = d0.dot(d0), b = d0.dot(d1), c = d1.dot(d1), d = d0.dot(w), e = d1.dot(w);
    var den = a * c - b * b, dist = Math.max(1, p0.distanceTo(p1));
    var s = 2 * dist, t = 2 * dist;
    if (Math.abs(den) > 1e-6) { s = (b * e - c * d) / den; t = (a * e - b * d) / den; }
    if (!(s > 0.2) || !(t > 0.2) || s > 50 * dist || t > 50 * dist) { s = t = dist; }
    return p0.clone().addScaledVector(d0, s).add(p1.clone().addScaledVector(d1, t)).multiplyScalar(0.5);
  }
  function writePose(st, f, p, q) {
    st.position[f] = [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)];
    st.rotation[f] = degOf(q);
  }
  function hold(st, f0, f1, V) {
    var THREE = T(), p = new THREE.Vector3().fromArray(V.p), q = quatOf(V.r);
    for (var f = Math.max(0, f0); f <= f1 && f < st.position.length; f++) writePose(st, f, p, q);
  }
  // camera move from pose A (frame f0) to pose B (frame f1)
  function moveSeg(st, f0, f1, A, B, style, speed) {
    var THREE = T();
    if (!(f1 > f0)) return;
    var pa = new THREE.Vector3().fromArray(A.p), pb = new THREE.Vector3().fromArray(B.p);
    var qa = quatOf(A.r), qb = quatOf(B.r);
    var w = SPEEDS[speed] || SPEEDS.normal;
    var mStart = style === "cut" ? f0 : f1 - w * (f1 - f0);
    var piv = style === "orbit" ? pivotOf(A, B) : null;
    var oa, ob;
    if (piv) {
      oa = pa.clone().sub(piv); ob = pb.clone().sub(piv);
      oa = { r: oa.length(), az: Math.atan2(oa.x, oa.z), el: Math.asin(clamp(oa.y / Math.max(oa.length(), 1e-6), -1, 1)) };
      ob = { r: ob.length(), az: Math.atan2(ob.x, ob.z), el: Math.asin(clamp(ob.y / Math.max(ob.length(), 1e-6), -1, 1)) };
      var dz = ob.az - oa.az;
      if (dz > Math.PI) ob.az -= 2 * Math.PI; else if (dz < -Math.PI) ob.az += 2 * Math.PI;
    }
    var p = new THREE.Vector3(), q = new THREE.Quaternion();
    for (var f = f0; f <= f1 && f < st.position.length; f++) {
      var u = f1 > mStart ? clamp((f - mStart) / (f1 - mStart), 0, 1) : 1;
      if (style === "cut") u = f >= Math.round((f0 + f1) / 2) ? 1 : 0;
      var k = style === "cut" ? u : ease(u);
      if (piv) {
        var r = oa.r + (ob.r - oa.r) * k, az = oa.az + (ob.az - oa.az) * k, elv = oa.el + (ob.el - oa.el) * k;
        p.set(piv.x + r * Math.cos(elv) * Math.sin(az), piv.y + r * Math.sin(elv), piv.z + r * Math.cos(elv) * Math.cos(az));
      } else p.copy(pa).lerp(pb, k);
      q.copy(qa).slerp(qb, k);
      writePose(st, f, p, q);
    }
  }
  // Rebuild the current path around every slide that has its own view (or is
  // waiting for one). Slides of an older path without views are anchors only.
  function rebuild() {
    var rec = curRec(), st = stepOf(rec);
    // a path made of points (Camera › Edit path, ias-campath.js): the slide views are
    // points of that path, so the point editor rebuilds the frames
    if (rec && Array.isArray(rec.points) && IAS.campath && IAS.campath.rebuildRec) return IAS.campath.rebuildRec(rec);
    if (!st || !st.position || !st.position.length || !T()) return false;
    var n = st.position.length;
    var list = rows().map(function (row) {
      var a = clamp(startOf(row) - 1, 0, n - 1), d = Math.max(1, durOf(row));
      return { row: row, cam: camOf(row), a: a, l: clamp(a + d, 0, n - 1) };
    }).filter(function (s) { return startOf(s.row) > 0; }).sort(function (x, y) { return x.a - y.a; });
    if (!list.some(function (s) { return s.cam.v || s.cam.none; })) return false;
    // anchors of slides without their own view: sampled from the path as it is now
    list.forEach(function (s) { s.inA = poseAt(st, s.a); s.outA = poseAt(st, s.l); });
    // a slide waiting for a view keeps the previous slide's view
    var prevV = poseAt(st, 0);
    list.forEach(function (s) {
      if (s.cam.v) s.V = s.cam.v;
      else if (s.cam.none) s.V = prevV;
      if (s.V) { s.inA = s.outA = s.V; }
      prevV = s.V || s.outA;
    });
    // holds: the view stays while the slide is on screen
    list.forEach(function (s, i) {
      if (!s.V) return;
      var next = list[i + 1];
      var end = s.l;
      if (next && next.a - GAP_MIN < end) end = Math.max(s.a, next.a - GAP_MIN);
      if (!next) end = n - 1; // after the last slide the camera stays
      s.hEnd = end;
      hold(st, s.a, end, s.V);
    });
    // moves between neighbours where at least one side has a view
    for (var i = 0; i <= list.length; i++) {
      var A = list[i - 1], B = list[i];
      if (!B) break;
      if (!(B.V || (A && A.V))) continue;
      var f0 = A ? (A.V ? A.hEnd : A.l) : 0;
      var f1 = B.a;
      if (A && f1 - f0 < GAP_MIN) f0 = Math.max(A.a, f1 - GAP_MIN);
      if (f1 <= f0) continue;
      var from = A ? A.outA : poseAt(st, 0);
      if (!A && !B.V) continue;
      moveSeg(st, f0, f1, from, B.inA, B.cam.move, B.cam.speed);
    }
    if (rec.keyframes) delete rec.keyframes; // markers came from the old key list
    return true;
  }
  // grow the path (hold its last view) so a slide placed past the end fits
  function ensureLength(frames) {
    var rec = curRec(), st = stepOf(rec);
    if (!st || !st.position || st.position.length >= frames) return;
    var last = st.position.length - 1;
    while (st.position.length < frames) {
      st.position.push(st.position[last].slice());
      st.rotation.push((st.rotation[last] || [0, 0, 0]).slice());
    }
    st.frameCount = st.position.length;
    st.duration = st.frameCount / fpsOf(rec);
    var sc = scroller();
    if (sc && sc.animationData === rec) sc.loadRecording(recIdx());
    try { sc && sc.updateRecordingSelector && sc.updateRecordingSelector(); var s = $("recording-select-scroll"); if (s) s.value = String(recIdx()); } catch (e) {}
  }
  // no camera path yet: make one that holds the current view
  function ensurePath() {
    if (curRec()) return true;
    var r = recorder(), sc = scroller();
    if (!r || !sc || !T()) return false;
    var o = sc.el.object3D, p = [o.position.x, o.position.y, o.position.z].map(function (v) { return +v.toFixed(4); });
    var rot = degOf(o.quaternion), N = 240, pos = [], rr = [];
    for (var i = 0; i < N; i++) { pos.push(p.slice()); rr.push(rot.slice()); }
    var name = "Camera stops", k = 2;
    var names = (r.allRecordings || []).map(function (x) { return x.name; });
    while (names.indexOf(name) >= 0) name = "Camera stops " + k++;
    r.allRecordings.push({ name: name, step_1: { position: pos, rotation: rr, frameCount: N, frameRate: FPS_DEF, duration: N / FPS_DEF }, timestamp: Date.now(), uid: "slides-" + Date.now().toString(36) });
    try { r.updateRecordingsList && r.updateRecordingsList(); } catch (e) {}
    try { sc.updateRecordingSelector(); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:paths-changed", { detail: { source: "slides" } })); } catch (e) {}
    var sel = $("recording-select-scroll");
    if (sel) { sel.value = String(r.allRecordings.length - 1); sel.dispatchEvent(new Event("change", { bubbles: true })); }
    toast("Made a camera path for your camera stops. Show it in the article with a 3D section (Write › + Add section › 3D scene).", { kind: "info", timeout: 6000 });
    return !!curRec();
  }
  function reloadPath() {
    var sc = scroller();
    if (!sc) return;
    sc.animationData = curRec(); // same object, frames edited in place
    try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
  }

  /* ───────────────────────── selection ───────────────────────── */
  function rowOf(ref) {
    if (ref && ref.nodeType === 1) return ref.closest ? ref.closest(".text-input-row") : ref;
    if (typeof ref === "number") return rows()[ref] || null;
    return null;
  }
  function seekTo(row) {
    var f = startOf(row);
    if (!(f > 0)) return;
    // land a little into the slide so its card is fully on screen
    var at = Math.min(f + Math.min(10, Math.floor(durOf(row) / 3)), f + Math.max(0, durOf(row) - 1));
    try { IAS.timeline && IAS.timeline.seek && IAS.timeline.seek(at); } catch (e) {}
  }
  function openPanel() {
    var p = $("scroll-panel");
    if (p && p.style.display === "block") return;
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("story", "scroll-panel"); } catch (e) {}
    p = $("scroll-panel");
    if (p && p.style.display !== "block" && typeof window.togglePanel === "function") window.togglePanel("scroll-panel");
  }
  // opts: { from: "timeline"|"list"|"stage"|"reader"|"api", soft (no camera move / no panel), focusText, open }
  function select(ref, opts) {
    opts = opts || {};
    var row = rowOf(ref);
    if (!row) return null;
    var same = S.sel === row;
    S.sel = row;
    paintSelection();
    try { IAS.timeline && IAS.timeline.highlight && IAS.timeline.highlight(indexOfRow(row), { scroll: opts.from !== "timeline" }); } catch (e) {}
    if (!opts.soft) {
      if (opts.open !== false) openPanel();
      if (!(opts.from === "stage" && same)) seekTo(row);
    }
    if (!opts.soft || opts.from === "reader") {
      // keep the open slide visible in the list (soft: only when the panel shows it)
      var p = $("scroll-panel");
      if (p && p.style.display === "block") setTimeout(function () { try { row.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) {} }, 40);
    }
    if (opts.focusText) setTimeout(function () { var q = quillOf(row); if (q) q.focus(); }, 80);
    queueThumb(row);
    return indexOfRow(row);
  }
  function selected() { return S.sel && S.sel.isConnected ? indexOfRow(S.sel) : -1; }
  // the slide on screen at frame (1-based) — same rule as the overlay: last match wins
  function rowAtFrame(f) {
    var hit = null;
    rows().forEach(function (row) {
      var a = startOf(row), d = durOf(row);
      if (a > 0 && d > 0 && f >= a && f <= a + d) hit = row;
    });
    return hit;
  }
  // scrolling the preview / the stage / scrubbing selects the slide on screen
  function onSync(st, source) {
    if (source === "slides" || S.editing || S.previewing) return;
    if (source !== "reader" && source !== "editor" && source !== "timeline") return;
    if (st.rec !== recIdx()) return;
    var row = rowAtFrame(Math.round(st.frame) + 1);
    if (row && row !== S.sel) select(row, { soft: true, from: source });
  }

  /* ───────────────────────── actions ───────────────────────── */
  function sortRows() {
    var c = container(), list = rows();
    var sorted = list.slice().sort(function (a, b) { return (startOf(a) || 1e9) - (startOf(b) || 1e9); });
    var same = sorted.every(function (r, i) { return r === list[i]; });
    if (!same) sorted.forEach(function (r) { c.appendChild(r); });
    renumber();
  }
  function renumber() {
    rows().forEach(function (row, i) {
      var t = row.querySelector(".slideTitle");
      if (t) {
        var num = t.querySelector(".ias-num");
        if (num) num.textContent = String(i + 1);
        else t.textContent = "Stop " + (i + 1);
      }
    });
  }
  function afterEdit(label, opts) {
    var sc = scroller();
    if (sc) sc.autoSaveCurrentSlides();
    if (!(opts && opts.noRebuild) && rebuild()) reloadPath();
    persist();
    changed();
    decorate();
    try { if (sc && sc.animationData) { sc._ovText = null; sc.updateTextOverlay(); } } catch (e) {}
    // after Quill has settled the new rows (it rewrites empty text a moment later)
    setTimeout(function () { if (sc) sc.autoSaveCurrentSlides(); persist(); capture(label); }, 40);
  }
  // + Add slide: after the selected slide (or at a frame), with the previous slide's view
  function add(opts) {
    opts = opts || {};
    if (!curRec() && !ensurePath()) { toast("Open the 3D stage first, then add a slide.", { kind: "warning" }); return null; }
    var sc = scroller(), rec = curRec(), st = stepOf(rec);
    if (!sc || !st) return null;
    var list = rows().slice().sort(function (a, b) { return startOf(a) - startOf(b); });
    var fps = fpsOf(rec), dur = opts.dur > 0 ? Math.max(MIN_DUR, Math.round(opts.dur)) : Math.round(fps * 2.5);
    var start, next, G = Math.round(fps * 0.8);
    // the playhead is on a slide: the new one goes right after it
    var under = opts.at > 0 ? list.filter(function (r) { return opts.at >= startOf(r) && opts.at <= startOf(r) + durOf(r); }).pop() : null;
    if (under) { S.sel = under; opts.at = 0; }
    if (opts.at > 0) {
      start = Math.round(opts.at);
      next = list.filter(function (r) { return startOf(r) > start; })[0];
    } else {
      var after = S.sel && S.sel.isConnected ? S.sel : list[list.length - 1];
      var afterEnd = after ? startOf(after) + Math.max(1, durOf(after)) : 0;
      start = after ? afterEnd + G : 10;
      next = after ? list[list.indexOf(after) + 1] : null;
      // a short gap before the next slide: squeeze a new blank slide in if it fits
      if (next && startOf(next) < start + dur + GAP_MIN && !opts.html && startOf(next) - afterEnd >= MIN_DUR + 2 * GAP_MIN) {
        start = afterEnd + GAP_MIN;
        dur = Math.min(dur, startOf(next) - GAP_MIN - start);
      }
    }
    // no room: push the later slides on. Each keeps its own camera view, so the
    // story after the new slide plays the same, just later.
    if (next && startOf(next) < start + dur + GAP_MIN) {
      var shift = start + dur + G - startOf(next), st0 = stepOf(curRec()), from = startOf(next);
      list.forEach(function (r) {
        if (startOf(r) < from) return;
        var c = camOf(r);
        if (!c.v && !c.none && st0) { var v = poseAt(st0, startOf(r) - 1); if (v) c.v = v; }
        setTiming(r, startOf(r) + shift, null);
      });
      var last = list[list.length - 1];
      ensureLength(startOf(last) + durOf(last) + G);
    }
    ensureLength(start + dur + Math.round(fps * 0.8));
    sc.recreateTextSlide({ text: opts.html || "<p><br></p>", frameNumber: start, durationFrames: dur }, rows().length + 1);
    var row = rows()[rows().length - 1];
    row._iasCam = { v: null, none: true, move: "smooth", speed: "normal" };
    row._iasCamRec = rec;
    if (opts.cam) { row._iasCam = JSON.parse(JSON.stringify(opts.cam)); row._iasCamRec = rec; }
    sortRows();
    afterEdit(opts.label || "Camera stop added");
    select(row, { from: "api", focusText: !opts.html });
    return row;
  }
  function duplicate(ref) {
    var row = rowOf(ref == null ? S.sel : ref);
    if (!row) return null;
    var cam = JSON.parse(JSON.stringify(camOf(row)));
    // the copy shows the same shot as the original
    if (!cam.v) { var st = stepOf(curRec()); var v = st && viewFor(row); if (v) { cam.v = v; cam.none = false; } }
    S.sel = row;
    return add({ html: htmlOf(row), cam: cam, dur: durOf(row) || null, label: "Camera stop duplicated" });
  }
  function bigContent(row) {
    var words = plainOf(row).split(" ").filter(Boolean).length;
    return words > BIG_WORDS || !!row.querySelector(".ql-editor img, .ql-editor video, .ql-editor iframe");
  }
  // Delete one slide everywhere (list, timeline, stage, reader). One undo step + toast.
  function remove(ref, opts) {
    var row = rowOf(ref == null ? S.sel : ref);
    var sc = scroller();
    if (!row || !sc) return false;
    var n = indexOfRow(row) + 1;
    if (!(opts && opts.force) && bigContent(row)) {
      var words = plainOf(row).split(" ").filter(Boolean).length;
      if (!window.confirm("Delete camera stop " + n + "? It has " + words + " words" + (row.querySelector(".ql-editor img") ? " and a picture" : "") + ". You can undo with Ctrl/⌘+Z.")) return false;
    }
    var list = rows(), i = list.indexOf(row);
    var neighbour = list[i + 1] || list[i - 1] || null;
    var hadView = !!camOf(row).v;
    try { IAS.history && IAS.history.flush && IAS.history.flush(); } catch (e) {}
    sc.deleteSlide(row);
    renumber();
    if (S.sel === row) S.sel = null;
    sc.autoSaveCurrentSlides();
    if (hadView && rebuild()) reloadPath();
    persist();
    changed();
    decorate();
    try { sc._ovText = null; sc.updateTextOverlay(); } catch (e) {}
    if (IAS.history && IAS.history.trackDelete) IAS.history.trackDelete("Stop " + n + " deleted");
    else capture("Stop " + n + " deleted");
    if (neighbour && neighbour.isConnected) select(neighbour, { soft: true, from: "api" });
    return true;
  }
  // Move a slide one place earlier / later: it swaps its time slot (and with it
  // its place on the camera path) with the neighbour; text and view travel along.
  function move(ref, dir) {
    var row = rowOf(ref == null ? S.sel : ref);
    if (!row) return false;
    var list = rows().slice().sort(function (a, b) { return startOf(a) - startOf(b); });
    var i = list.indexOf(row), j = i + (dir < 0 ? -1 : 1);
    var other = list[j];
    if (!other) return false;
    var a = [startOf(row), durOf(row)], b = [startOf(other), durOf(other)];
    // keep both slots: the earlier slot starts where the earlier slide started
    if (dir < 0) { setTiming(row, b[0], a[1]); setTiming(other, b[0] + a[1] + Math.max(GAP_MIN, a[0] - (b[0] + b[1])), b[1]); }
    else { setTiming(other, a[0], b[1]); setTiming(row, a[0] + b[1] + Math.max(GAP_MIN, b[0] - (a[0] + a[1])), a[1]); }
    // a moved slide without its own view takes the view the path had at its old place
    [row, other].forEach(function (r, k) {
      var c = camOf(r);
      if (!c.v && !c.none) { var st = stepOf(curRec()); var v = st && poseAt(st, (k === 0 ? a[0] : b[0]) - 1); if (v) c.v = v; }
    });
    ensureLength(Math.max(startOf(row) + durOf(row), startOf(other) + durOf(other)) + 10);
    sortRows();
    afterEdit("Camera stop moved");
    select(row, { from: "api" });
    return true;
  }
  // camera pose shown on the stage now
  function stageView() {
    var sc = scroller();
    var cam = sc && sc.el && sc.el.object3D;
    if (!cam || !T()) return null;
    cam.updateMatrixWorld();
    var p = new (T().Vector3)(), q = new (T().Quaternion)();
    cam.getWorldPosition(p); cam.getWorldQuaternion(q);
    return { p: [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)], r: degOf(q) };
  }
  function setView(ref, view) {
    var row = rowOf(ref == null ? S.sel : ref);
    if (!row) return false;
    stopOrbit(true);
    var v = view || stageView();
    if (!v) return false;
    var c = camOf(row);
    c.v = v; c.none = false;
    afterEdit("Stop view set");
    S.thumbs[row._iasThumbKey] = null;
    S.sel = row;
    seekTo(row);
    queueThumb(row, true);
    toast("Camera view saved for camera stop " + (indexOfRow(row) + 1) + ".", { kind: "success", timeout: 2500 });
    return true;
  }
  // forget the slide's own view: it keeps the previous slide's view
  function clearView(ref) {
    var row = rowOf(ref == null ? S.sel : ref);
    if (!row) return false;
    var c = camOf(row);
    c.v = null; c.none = true;
    afterEdit("Stop view removed");
    if (IAS.toast) IAS.toast("Camera view removed from camera stop " + (indexOfRow(row) + 1) + " · Undo", { kind: "info", timeout: 6000, action: { label: "Undo", onClick: function () { IAS.history && IAS.history.undo(); } } });
    return true;
  }
  function setOpt(row, key, val) {
    var c = camOf(row);
    if (c[key] === val) return;
    c[key] = val;
    if (!c.v && !c.none) { var st = stepOf(curRec()); var v = st && poseAt(st, startOf(row) - 1); if (v) c.v = v; }
    afterEdit(key === "move" ? "Camera stop move style" : "Camera stop move speed");
  }
  // play the camera from the previous slide to this one (stage + preview follow)
  function preview(ref) {
    var row = rowOf(ref == null ? S.sel : ref);
    if (!row || !IAS.timeline || !IAS.timeline.seek) return;
    stopOrbit(true);
    var list = rows().slice().sort(function (a, b) { return startOf(a) - startOf(b); });
    var i = list.indexOf(row), prev = list[i - 1];
    var f0 = prev ? startOf(prev) + Math.max(0, Math.floor(durOf(prev) / 2)) : 1;
    var f1 = startOf(row) + Math.min(10, Math.floor(durOf(row) / 3));
    if (!(f1 > f0)) return;
    var ms = clamp(((f1 - f0) / fpsOf(curRec())) * 1000 * 0.8, 1200, 4500);
    var t0 = performance.now();
    S.previewing = true;
    (function step(now) {
      var u = clamp((now - t0) / ms, 0, 1);
      IAS.timeline.seek(Math.round(f0 + (f1 - f0) * u));
      if (u < 1 && S.previewing) requestAnimationFrame(step);
      else { S.previewing = false; select(row, { soft: true, from: "api" }); }
    })(t0);
  }

  /* ───────────────────────── "Move the view": orbit on the stage ───────────────────────── */
  function canvas() { var s = document.querySelector("a-scene"); return s && s.canvas; }
  function raycastAt(cx, cy) {
    var THREE = T(), s = document.querySelector("a-scene"), cv = canvas();
    if (!s || !cv || !s.camera) return null;
    var r = cv.getBoundingClientRect();
    var ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), s.camera);
    var meshes = [];
    s.object3D.traverse(function (o) { if (o.isMesh && o.visible && !(o.material && o.material.transparent && o.material.opacity < 0.2) && meshes.length < 4000) meshes.push(o); });
    try { var hit = ray.intersectObjects(meshes, false)[0]; return hit ? hit.point : null; } catch (e) { return null; }
  }
  function startOrbit() {
    var sc = scroller(), cv = canvas();
    if (!sc || !cv || !T() || S.orbit) return;
    var THREE = T(), o = sc.el.object3D;
    var r = cv.getBoundingClientRect();
    var hit = raycastAt(r.left + r.width / 2, r.top + r.height / 2);
    var center = hit || o.position.clone().addScaledVector(fwd(o.quaternion), 3);
    var O = (S.orbit = { center: center, cv: cv, sc: sc });
    var M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
    function apply() {
      // camera-style aim (-Z at the centre); Object3D.lookAt would point +Z at it
      M.lookAt(o.position, O.center, UP);
      o.quaternion.setFromRotationMatrix(M);
      o.updateMatrixWorld();
      try { window.IAS_PERF && IAS_PERF.poke && IAS_PERF.poke(); } catch (e) {}
    }
    var drag = null;
    O.down = function (e) {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault(); e.stopPropagation();
      drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    };
    O.moveH = function (e) {
      if (!drag) return;
      e.preventDefault(); e.stopPropagation();
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      var off = o.position.clone().sub(O.center);
      if (drag.pan) {
        var dist = off.length() * 0.0016;
        var right = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
        var d = right.multiplyScalar(-dx * dist).add(up.multiplyScalar(dy * dist));
        o.position.add(d); O.center.add(d);
        o.updateMatrixWorld();
        return;
      }
      var sph = new THREE.Spherical().setFromVector3(off);
      sph.theta -= dx * 0.006;
      sph.phi = clamp(sph.phi - dy * 0.006, 0.05, Math.PI - 0.05);
      off.setFromSpherical(sph);
      o.position.copy(O.center).add(off);
      apply();
    };
    O.up = function () { drag = null; };
    O.wheel = function (e) {
      e.preventDefault(); e.stopPropagation();
      var off = o.position.clone().sub(O.center);
      var k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
      var len = clamp(off.length() * k, 0.15, 2000);
      o.position.copy(O.center).add(off.setLength(len));
      apply();
    };
    O.dbl = function (e) {
      e.preventDefault(); e.stopPropagation();
      var p = raycastAt(e.clientX, e.clientY);
      if (!p) return;
      O.center.copy(p);
      apply();
    };
    O.ctx = function (e) { e.preventDefault(); };
    O.key = function (e) {
      var t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); e.stopPropagation();
        var rr = cv.getBoundingClientRect(), p = raycastAt(rr.left + rr.width / 2, rr.top + rr.height / 2);
        if (p) { O.center.copy(p); apply(); }
      } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopOrbit(); if (S.sel) seekTo(S.sel); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); setView(S.sel); }
    };
    document.addEventListener("keydown", O.key, true);
    cv.addEventListener("pointerdown", O.down, true);
    cv.addEventListener("pointermove", O.moveH, true);
    cv.addEventListener("pointerup", O.up, true);
    cv.addEventListener("pointercancel", O.up, true);
    cv.addEventListener("dblclick", O.dbl, true);
    cv.addEventListener("contextmenu", O.ctx, true);
    // capture on window: runs before the camera path's own wheel stepping
    O.wheelGate = function (e) { if (e.target === cv || (e.target && e.target.closest && e.target.closest("#ias-stage-overlay"))) O.wheel(e); };
    window.addEventListener("wheel", O.wheelGate, { capture: true, passive: false });
    document.body.classList.add("ias-sl-orbiting");
    var hint = (O.hint = el("div", "ias-sl-orbit-hint"));
    hint.innerHTML = "<span><b>Move the view:</b> drag to turn around \u00b7 right-drag or Shift-drag to slide \u00b7 wheel to zoom \u00b7 double-click an object (or press F) to orbit around it</span>";
    var done = el("button", "ias-sl-btn is-primary", "Use this view for this camera stop");
    done.type = "button";
    done.addEventListener("click", function () { setView(S.sel); });
    var cancel = el("button", "ias-sl-btn", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", function () { stopOrbit(); if (S.sel) seekTo(S.sel); });
    hint.appendChild(done); hint.appendChild(cancel);
    var layer = $("ias-stage-overlay") || document.body;
    layer.appendChild(hint);
    decorate();
  }
  function stopOrbit(keep) {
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
    window.removeEventListener("wheel", O.wheelGate, { capture: true });
    document.removeEventListener("keydown", O.key, true);
    if (O.hint) O.hint.remove();
    document.body.classList.remove("ias-sl-orbiting");
    decorate();
  }

  /* ───────────────────────── thumbnails ───────────────────────── */
  var LUT = null;
  function srgbLUT() {
    if (LUT) return LUT;
    LUT = new Uint8Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i / 255;
      LUT[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
    }
    return LUT;
  }
  function viewFor(row) {
    var c = camOf(row);
    if (c.v) return c.v;
    var st = stepOf(curRec());
    if (!st) return null;
    if (c.none) {
      // previous slide's view: the frame where this slide starts after a rebuild
      return poseAt(st, startOf(row) - 1);
    }
    return poseAt(st, startOf(row) - 1 + Math.min(10, Math.floor(durOf(row) / 3)));
  }
  function renderThumb(v) {
    var THREE = T(), s = document.querySelector("a-scene");
    if (!THREE || !s || !s.renderer || !s.camera || !v) return null;
    var W = 96, H = 54;
    var r = s.renderer, cam = s.camera.clone();
    cam.position.fromArray(v.p);
    cam.quaternion.copy(quatOf(v.r));
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    var rt = new THREE.WebGLRenderTarget(W, H);
    var prev = r.getRenderTarget(), xr = r.xr && r.xr.enabled;
    var px = new Uint8Array(W * H * 4);
    try {
      if (r.xr) r.xr.enabled = false;
      r.setRenderTarget(rt);
      r.clear();
      r.render(s.object3D, cam);
      r.readRenderTargetPixels(rt, 0, 0, W, H, px);
    } catch (e) {
      return null;
    } finally {
      r.setRenderTarget(prev);
      if (r.xr) r.xr.enabled = xr;
      rt.dispose();
    }
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d"), img = ctx.createImageData(W, H), L = srgbLUT();
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var si = ((H - 1 - y) * W + x) * 4, di = (y * W + x) * 4;
        img.data[di] = L[px[si]]; img.data[di + 1] = L[px[si + 1]]; img.data[di + 2] = L[px[si + 2]]; img.data[di + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    try { return cv.toDataURL("image/jpeg", 0.72); } catch (e) { return null; }
  }
  function keyOf(v) { return v ? v.p.map(function (n) { return (+n).toFixed(2); }).join(",") + "|" + v.r.map(function (n) { return (+n).toFixed(1); }).join(",") : ""; }
  function thumb(row) {
    var v = viewFor(row), k = keyOf(v);
    row._iasThumbKey = k;
    return (k && S.thumbs[k]) || null;
  }
  function queueThumb(row, now) {
    if (!row) return;
    if (S.queue.indexOf(row) < 0) S.queue[now ? "unshift" : "push"](row);
    pump();
  }
  function pump() {
    if (S.busy || !S.queue.length) return;
    S.busy = true;
    var go = window.requestIdleCallback || function (f) { return setTimeout(f, 60); };
    go(function () {
      S.busy = false;
      var row = S.queue.shift();
      if (row && row.isConnected) {
        var v = viewFor(row), k = keyOf(v);
        if (k && !S.thumbs[k]) {
          var url = renderThumb(v);
          if (url) S.thumbs[k] = url;
        }
        paintThumb(row);
      }
      if (S.queue.length) setTimeout(pump, 30);
    });
  }
  function paintThumb(row) {
    var url = thumb(row);
    var img = row.querySelector(".ias-sl-thumb");
    if (img) {
      if (url) { img.style.backgroundImage = "url(" + url + ")"; img.classList.add("has-img"); }
      else { img.style.backgroundImage = ""; img.classList.remove("has-img"); }
    }
    try { IAS.timeline && IAS.timeline.paintThumbs && IAS.timeline.paintThumbs(); } catch (e) {}
  }

  /* ───────────────────────── the Slides list = Slide editor ───────────────────────── */
  var CSS = [
    /* J2-9: seconds boxes; the frame boxes stay in the DOM, hidden */
    "#scroll-panel .text-input-row.ias-sl-secrow>.ias-ux-frames,#scroll-panel .text-input-row.ias-sl-secrow>.frameNumber,#scroll-panel .text-input-row.ias-sl-secrow>.durationFrames{display:none!important}",
    ".ias-sl-secs{display:flex;gap:8px;margin:6px 0 2px}",
    ".ias-sl-secs label{flex:1 1 0;display:flex;flex-direction:column;gap:3px;font:600 11px/1.3 var(--font-ui,system-ui,sans-serif);color:var(--text-muted,#6b6358)}",
    ".ias-sl-secs input{width:100%;box-sizing:border-box}",
    "#scroll-panel .text-input-row.ias-sl-row{cursor:pointer;position:relative;transition:box-shadow .15s}",
    "#scroll-panel .text-input-row.ias-sl-row:not(.ias-sl-open)>*:not(.slideTitle):not(.ias-sl-head):not(.delete-slide-button){display:none!important}",
    "#scroll-panel .text-input-row.ias-sl-row:not(.ias-sl-open):hover{box-shadow:0 0 0 2px var(--accent-2,#2E8C99) inset}",
    "#scroll-panel .text-input-row.ias-sl-open{cursor:default;box-shadow:0 0 0 2px var(--accent-2,#2E8C99) inset}",
    ".ias-sl-head{display:flex;gap:10px;align-items:center;margin:4px 0 6px;min-width:0}",
    ".ias-sl-thumb{flex:none;width:64px;height:36px;border-radius:4px;background:var(--paper-2,#EAE3D6) center/cover no-repeat;border:1px solid var(--rule,#D9D1C3);position:relative}",
    ".ias-sl-thumb:not(.has-img)::after{content:'';position:absolute;inset:0;margin:auto;width:14px;height:10px;border:2px solid var(--text-muted,#6B6358);border-radius:2px;opacity:.5}",
    ".ias-sl-sum{flex:1;min-width:0;font-size:13px;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;color:var(--text,#1B1A17)}",
    ".ias-sl-sum em{color:var(--text-muted,#6B6358)}",
    ".ias-sl-tick{flex:none;font-size:11px;padding:1px 6px;border-radius:10px;border:1px solid var(--rule,#D9D1C3);white-space:nowrap}",
    ".ias-sl-tick.ok{color:#1F6E79;border-color:#2E8C99}",
    ".ias-sl-tick.no{color:#9a3412;border-color:#d97706;background:rgba(217,119,6,.08)}",
    ".ias-sl-cam{margin-top:12px;padding-top:10px;border-top:1px solid var(--rule,#D9D1C3);white-space:normal}",
    ".ias-sl-cam h5{margin:0 0 8px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#6B6358)}",
    ".ias-sl-steps{list-style:none;margin:0 0 10px;padding:0;display:grid;gap:8px}",
    ".ias-sl-steps li{display:grid;grid-template-columns:22px 1fr;gap:8px;align-items:start;font-size:13px}",
    ".ias-sl-steps .n{width:20px;height:20px;border-radius:50%;border:1.5px solid var(--rule,#C9C0B0);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700}",
    ".ias-sl-steps li.done .n{background:#2E8C99;border-color:#2E8C99;color:#fff}",
    ".ias-sl-steps li.done .n b{display:none}.ias-sl-steps li.done .n::after{content:'\\2713'}",
    ".ias-sl-steps p{margin:0 0 4px}",
    ".ias-sl-btn{font:inherit;font-size:12.5px;padding:5px 10px;border-radius:6px;border:1px solid var(--rule,#C9C0B0);background:var(--surface,#FBF8F2);color:var(--text,#1B1A17);cursor:pointer;margin:2px 4px 2px 0}",
    ".ias-sl-btn:hover{border-color:var(--ink,#1B1A17)}",
    ".ias-sl-btn.is-primary{background:var(--accent,#D6452F);border-color:var(--accent,#D6452F);color:#fff}",
    ".ias-sl-btn:disabled{opacity:.45;cursor:default}",
    "#scroll-panel .ias-sl-cam .ias-sl-btn{width:auto!important;display:inline-block;min-height:0;height:auto;padding:5px 10px;background:var(--surface,#FBF8F2)!important;color:var(--text,#1B1A17)!important;border:1px solid var(--rule,#C9C0B0)!important;font-weight:500;box-shadow:none}",
    "#scroll-panel .ias-sl-cam .ias-sl-btn.is-primary{background:var(--accent,#D6452F)!important;border-color:var(--accent,#D6452F)!important;color:#fff!important}",
    "#scroll-panel .ias-sl-cam .ias-sl-btn:hover:not(:disabled){border-color:var(--ink,#1B1A17)!important}",
    "#scroll-panel .ias-sl-opts label{text-transform:none;letter-spacing:0}",
    ".ias-sl-warn{color:#9a3412;font-size:12.5px;margin:2px 0 6px}",
    ".ias-sl-opts{display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 10px}",
    ".ias-sl-opts label{display:flex;flex-direction:column;font-size:12px;gap:3px;color:var(--text-muted,#6B6358)}",
    ".ias-sl-opts select{font:inherit;font-size:13px;padding:3px 6px}",
    ".ias-sl-acts{display:flex;flex-wrap:wrap;gap:2px;margin-top:8px}",
    ".ias-sl-adv{font-size:12px;margin-top:6px}",
    ".ias-sl-adv a{color:var(--accent-2-ink,#1F6E79);cursor:pointer;text-decoration:underline}",
    ".ias-sl-time{font-size:11.5px;color:var(--text-muted,#6B6358);margin:2px 0 0}",
    // the card over the 3D stage: click to edit it in place
    "body.ias-sl-story #ias-stage-overlay .text-overlay{pointer-events:auto!important;cursor:text}",
    "body.ias-sl-story #ias-stage-overlay .text-overlay:hover{outline:2px dashed var(--accent-2,#2E8C99);outline-offset:3px}",
    "body.ias-sl-story #ias-stage-overlay .text-overlay:not(.ias-sl-editing):hover::before{content:'Edit text';position:absolute;top:4px;right:6px;font:600 11px/1 var(--font-ui,system-ui,sans-serif);letter-spacing:.02em;background:var(--accent-2,#2E8C99);color:#fff;padding:5px 8px;border-radius:4px;white-space:nowrap}",
    "body.ias-sl-orbiting #ias-stage-overlay .text-overlay{pointer-events:none!important;opacity:.35!important}",
    "#ias-stage-overlay .text-overlay.ias-sl-editing{outline:2px solid var(--accent,#D6452F)!important;outline-offset:3px;cursor:text;overflow:auto!important;max-height:none!important;user-select:text;-webkit-user-select:text}",
    ".ias-sl-editbar{position:absolute;z-index:10001;display:flex;gap:6px;align-items:center;background:var(--ink,#1B1A17);color:#fff;font:12px var(--font-ui,system-ui,sans-serif);padding:5px 6px 5px 10px;border-radius:6px;pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.3)}",
    ".ias-sl-editbar button{font:inherit;padding:3px 9px;border-radius:4px;border:0;cursor:pointer}",
    ".ias-sl-orbit-hint{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:10002;pointer-events:auto;background:rgba(27,26,23,.9);color:#fff;font:12.5px/1.35 var(--font-ui,system-ui,sans-serif);padding:8px 10px;border-radius:8px;max-width:92%;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center}",
    "body.ias-sl-orbiting a-scene canvas{cursor:grab}",
    ".ias-sl-orbit-hint .ias-sl-btn:not(.is-primary),.ias-sl-editbar button.is-ghost{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.55)}",
    ".ias-sl-orbit-hint span{flex-basis:100%;text-align:center}",
  ].join("\n");
  function injectCSS() {
    if ($("ias-sl-css")) return;
    var st = el("style");
    st.id = "ias-sl-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  // J2-9: the timing boxes show seconds; the frame boxes stay in the row (hidden) and keep the frames in the data
  function secondsBoxes(row) {
    var fa = row.querySelector(":scope > .frameNumber"), fb = row.querySelector(":scope > .durationFrames");
    if (!fa || !fb) return;
    var box = row.querySelector(":scope > .ias-sl-secs");
    if (!box) {
      box = el("div", "ias-sl-secs");
      box.innerHTML = '<label>Starts at (seconds)<input type="number" min="0" step="0.1" inputmode="decimal" class="ias-sl-s0"></label>' +
        '<label>Lasts (seconds)<input type="number" min="0.1" step="0.1" inputmode="decimal" class="ias-sl-s1"></label>';
      box.title = "Seconds of the camera move (the camera path counts about " + Math.round(fpsOf(curRec())) + " frames per second).";
      row.insertBefore(box, row.querySelector(":scope > .ias-ux-frames") || fa);
      row.classList.add("ias-sl-secrow");
      var s0 = box.querySelector(".ias-sl-s0"), s1 = box.querySelector(".ias-sl-s1");
      var put = function () {
        var fps = fpsOf(curRec()), a = parseFloat(s0.value), b = parseFloat(s1.value);
        setTiming(row, isFinite(a) && a >= 0 ? Math.round(a * fps) + 1 : null, isFinite(b) && b > 0 ? Math.max(1, Math.round(b * fps)) : null);
      };
      s0.addEventListener("input", put);
      s1.addEventListener("input", put);
      [s0, s1].forEach(function (inp) { inp.addEventListener("change", function () { capture("timing of camera stop " + (indexOfRow(row) + 1)); }); });
    }
    var fps = fpsOf(curRec()) || 30, i0 = box.querySelector(".ias-sl-s0"), i1 = box.querySelector(".ias-sl-s1");
    var r1 = function (v) { return String(Math.round(v * 10) / 10); };
    if (document.activeElement !== i0) i0.value = r1(Math.max(0, startOf(row) - 1) / fps);
    if (document.activeElement !== i1) i1.value = r1(durOf(row) / fps);
  }
  function fmtS(frames) { var s = frames / fpsOf(curRec()); return (s < 10 ? s.toFixed(1) : Math.round(s)) + " s"; }
  function decorateRow(row, i) {
    if (!row.classList.contains("ias-sl-row")) {
      row.classList.add("ias-sl-row");
      row.addEventListener("click", function (e) {
        if (e.target.closest(".delete-slide-button, .ias-sl-cam, .ql-toolbar, input, select, button, a")) return;
        if (S.sel !== row) select(row, { from: "list" });
      });
      row.addEventListener("focusin", function (e) {
        if (S.sel !== row && e.target.closest(".ql-editor, input")) select(row, { from: "list" });
      });
    }
    var head = row.querySelector(":scope > .ias-sl-head");
    if (!head) {
      head = el("div", "ias-sl-head");
      head.appendChild(el("span", "ias-sl-thumb"));
      head.appendChild(el("span", "ias-sl-sum"));
      head.appendChild(el("span", "ias-sl-tick"));
      var t = row.querySelector(".slideTitle");
      if (t && t.nextSibling) row.insertBefore(head, t.nextSibling);
      else row.insertBefore(head, row.firstChild);
    }
    var sum = head.querySelector(".ias-sl-sum");
    var txt = plainOf(row);
    if (txt) sum.textContent = txt; else sum.innerHTML = "<em>No text yet</em>";
    var tick = head.querySelector(".ias-sl-tick"), stt = stateOf(row);
    tick.className = "ias-sl-tick " + (stt === "none" ? "no" : "ok");
    tick.textContent = stt === "none" ? "No camera view" : "✓ View";
    tick.title = stt === "set" ? "This camera stop has its own camera view" : stt === "path" ? "View taken from the saved camera path" : "No camera view yet: it keeps the previous camera stop's view";
    paintThumb(row);
    if (!thumb(row)) queueThumb(row);
    var open = row === S.sel;
    row.classList.toggle("ias-sl-open", open);
    var cam = row.querySelector(":scope > .ias-sl-cam");
    if (open) {
      if (!cam) { cam = el("div", "ias-sl-cam"); row.appendChild(cam); }
      renderCam(row, cam);
    } else if (cam) cam.remove();
    var lbl = row.querySelector(".ias-ux-frames");
    if (lbl && lbl.children.length === 2) {
      lbl.children[0].textContent = "Starts at (frame)";
      lbl.children[1].textContent = "Lasts (frames)";
    }
    secondsBoxes(row);
    var tm = row.querySelector(":scope > .ias-sl-time");
    if (open) {
      if (!tm) { tm = el("p", "ias-sl-time"); var b = row.querySelector(".durationFrames"); if (b && b.nextSibling) row.insertBefore(tm, b.nextSibling); }
      if (tm) tm.textContent = "On screen from " + fmtS(Math.max(0, startOf(row) - 1)) + " for " + fmtS(durOf(row)) + " of the camera move. Drag its edges on the timeline to change it.";
    } else if (tm) tm.remove();
  }
  function renderCam(row, box) {
    var stt = stateOf(row), c = camOf(row), i = indexOfRow(row);
    var list = rows().slice().sort(function (a, b) { return startOf(a) - startOf(b); });
    var pos = list.indexOf(row);
    var key = [stt, c.move, c.speed, pos, list.length, !!S.orbit, plainOf(row).length > 0].join("|");
    if (box._key === key) return;
    box._key = key;
    box.innerHTML = "";
    box.appendChild(el("h5", null, "Camera for this camera stop"));
    if (stt === "none") box.appendChild(el("p", "ias-sl-warn", "No camera view yet — set one. Until then it keeps the previous camera stop’s view."));
    var ol = el("ol", "ias-sl-steps");
    function step(n, done, text, btns) {
      var li = el("li", done ? "done" : "");
      var nn = el("span", "n"); nn.appendChild(el("b", null, String(n)));
      li.appendChild(nn);
      var body = el("div");
      body.appendChild(el("p", null, text));
      (btns || []).forEach(function (b) { body.appendChild(b); });
      li.appendChild(body);
      ol.appendChild(li);
    }
    function btn(label, fn, primary, title) {
      var b = el("button", "ias-sl-btn" + (primary ? " is-primary" : ""), label);
      b.type = "button";
      if (title) b.title = title;
      b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
      return b;
    }
    step(1, plainOf(row).length > 0, "Write the text above, or click the card on the 3D stage and type.");
    step(2, !!S.orbit || stt === "set", "Move the 3D view to the shot you want: drag on the stage to orbit, wheel to zoom, double-click an object or press F to orbit around it.", [
      btn(S.orbit ? "Moving the view…" : "Move the view", function () { seekTo(row); setTimeout(startOrbit, 60); }, false, "Drag on the 3D stage to turn around, wheel to zoom, double-click an object to aim at it"),
    ]);
    step(3, stt !== "none", stt === "path" ? "This camera stop uses the view from its saved camera path. Change it any time:" : "Save that shot as this camera stop’s view.", [
      btn("Use this view for this camera stop", function () { setView(row); }, true),
    ]);
    step(4, false, pos > 0 ? "Watch the camera move from camera stop " + pos + " to this one." : "Watch the camera arrive at this first camera stop.", [
      btn("Preview the move", function () { preview(row); }),
    ]);
    box.appendChild(ol);
    var opts = el("div", "ias-sl-opts");
    function sel(label, val, options, onc, title) {
      var l = el("label", null, label);
      var s = el("select");
      options.forEach(function (o) { var op = el("option", null, o[1]); op.value = o[0]; s.appendChild(op); });
      s.value = val;
      if (title) l.title = title;
      s.addEventListener("change", function () { onc(s.value); });
      l.appendChild(s);
      opts.appendChild(l);
    }
    sel("How the camera gets here", c.move || "smooth", [["smooth", "Smooth move"], ["cut", "Straight cut"], ["orbit", "Slow orbit around the object"]], function (v) { setOpt(row, "move", v); }, "How the camera travels from the previous camera stop's view to this one");
    sel("Speed", c.speed || "normal", [["slow", "Slower"], ["normal", "Normal"], ["fast", "Faster"]], function (v) { setOpt(row, "speed", v); }, "Slower uses the whole gap between the camera stops; faster arrives early and waits");
    box.appendChild(opts);
    var acts = el("div", "ias-sl-acts");
    var up = btn("↑ Earlier", function () { move(row, -1); }, false, "Swap places with the camera stop before it");
    up.disabled = pos <= 0;
    var dn = btn("↓ Later", function () { move(row, 1); }, false, "Swap places with the camera stop after it");
    dn.disabled = pos >= list.length - 1;
    acts.appendChild(up); acts.appendChild(dn);
    acts.appendChild(btn("Duplicate", function () { duplicate(row); }));
    acts.appendChild(btn("Delete", function () { remove(row); }, false, "Delete this camera stop (Undo with Ctrl/⌘+Z)"));
    acts.appendChild(btn("+ Add stop", function () { S.sel = row; add(); }));
    if (stt === "set") acts.appendChild(btn("Forget view", function () { clearView(row); }, false, "This camera stop keeps the previous camera stop’s view instead"));
    box.appendChild(acts);
    var adv = el("div", "ias-sl-adv");
    var a = el("a", null, "Advanced camera path");
    a.tabIndex = 0;
    a.title = "The full camera path editor (record, keyframes, draw). Changes there show up on these camera stops.";
    var goAdv = function () { stopOrbit(); try { IAS.nav.go("camera"); } catch (e) {} };
    a.addEventListener("click", goAdv);
    a.addEventListener("keydown", function (e) { if (e.key === "Enter") goAdv(); });
    adv.appendChild(a);
    // F1: the ready-made moves, for the 3D section these camera stops belong to
    var ch = el("a", null, "Change camera move…");
    ch.tabIndex = 0;
    ch.title = "Pick a ready-made move (orbit, fly-over…) for this 3D section. The camera stops keep their text.";
    var goCh = function () {
      stopOrbit();
      try { IAS.nav.go("camera", "camera-panel"); } catch (e) {}
      setTimeout(function () { try { IAS.campath && IAS.campath.openChange && IAS.campath.openChange(); } catch (e) {} }, 80);
    };
    ch.addEventListener("click", goCh);
    ch.addEventListener("keydown", function (e) { if (e.key === "Enter") goCh(); });
    adv.appendChild(document.createTextNode(" · "));
    adv.appendChild(ch);
    box.appendChild(adv);
    void i;
  }
  var decoTimer = 0;
  function decorate() {
    clearTimeout(decoTimer);
    decoTimer = setTimeout(decorateNow, 30);
  }
  function decorateNow() {
    injectCSS();
    attach();
    var list = rows();
    if (S.sel && !S.sel.isConnected) S.sel = null;
    list.forEach(decorateRow);
    var add = $("add-slide-button");
    if (add && add.textContent !== "+ Add stop") add.textContent = "+ Add stop";
    relabelPanel();
    try { IAS.timeline && IAS.timeline.highlight && IAS.timeline.highlight(selected(), { scroll: false }); } catch (e) {}
  }
  function paintSelection() { decorate(); }
  // plain words: one name ("Slide") everywhere in the panel
  function relabelPanel() {
    var p = $("scroll-panel");
    if (!p) return;
    var h3 = p.querySelector(":scope > h3");
    if (h3 && h3.textContent !== "Camera stops") h3.textContent = "Camera stops";
    var blk = p.querySelector(".ias-ux-slides");
    if (blk && !blk.dataset.iasSl) {
      blk.dataset.iasSl = "1";
      var h4 = blk.querySelector("h4");
      if (h4) h4.textContent = "Camera stops";
      var hint = blk.querySelector(":scope > p");
      if (hint) hint.textContent = "A camera stop is a text card over the 3D view plus the camera view it shows. Click a camera stop to edit it; the camera, the timeline and the preview follow.";
      var none = blk.querySelector(".ias-list-empty");
      if (none) none.textContent = "No camera stops yet";
    }
    var lab = p.querySelector('label[for="recording-select-scroll"]');
    if (lab && lab.textContent.trim() !== "3D section (camera path)") lab.textContent = "3D section (camera path)";
  }
  function setStoryClass() {
    var p = $("scroll-panel");
    var on = !!(p && p.style.display === "block");
    document.body.classList.toggle("ias-sl-story", on);
    if (!on) { stopOrbit(); stopEdit(true); }
  }

  /* ───────────────────────── edit the card on the stage in place ───────────────────────── */
  function wrapOverlay() {
    var sc = scroller();
    if (!sc || sc._iasSlWrapped) return;
    sc._iasSlWrapped = true;
    var show = sc.showTextOverlay, hide = sc.hideTextOverlay;
    sc.showTextOverlay = function () { if (S.editing) return; return show.apply(this, arguments); };
    sc.hideTextOverlay = function () { if (S.editing) return; return hide.apply(this, arguments); };
  }
  function overlayEl() { return document.querySelector("#ias-stage-overlay .text-overlay") || document.querySelector(".text-overlay"); }
  function startEdit(ov, x, y) {
    var sc = scroller();
    if (!sc || S.editing) return;
    var row = rowAtFrame((sc.currentIndex || 0) + 1);
    if (!row) return;
    var q = quillOf(row);
    if (!q) return;
    select(row, { from: "stage", soft: false, open: true });
    stopOrbit(true);
    S.editing = { ov: ov, row: row, before: ov.innerHTML };
    ov.classList.add("ias-sl-editing");
    ov.contentEditable = "true";
    ov.spellcheck = true;
    ov.focus();
    try {
      var r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
      if (r) { var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    } catch (e) {}
    var bar = (S.editing.bar = el("div", "ias-sl-editbar"));
    bar.appendChild(el("span", null, "Editing camera stop " + (indexOfRow(row) + 1)));
    var done = el("button", null, "Done");
    done.type = "button";
    done.style.cssText = "background:#2E8C99;color:#fff";
    done.addEventListener("mousedown", function (e) { e.preventDefault(); stopEdit(false); });
    var cancel = el("button", "is-ghost", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("mousedown", function (e) { e.preventDefault(); stopEdit(true); });
    bar.appendChild(done); bar.appendChild(cancel);
    var layer = $("ias-stage-overlay") || document.body;
    layer.appendChild(bar);
    var lr = layer.getBoundingClientRect(), orr = ov.getBoundingClientRect();
    bar.style.left = Math.max(4, orr.left - lr.left) + "px";
    bar.style.top = Math.max(4, orr.top - lr.top - 36) + "px";
  }
  function stopEdit(cancel) {
    var E = S.editing;
    if (!E) return;
    S.editing = null;
    var ov = E.ov;
    ov.contentEditable = "false";
    ov.removeAttribute("contenteditable");
    ov.classList.remove("ias-sl-editing");
    if (E.bar) E.bar.remove();
    var sc = scroller();
    var html = ov.innerHTML;
    if (!cancel && html !== E.before && E.row.isConnected) {
      var q = quillOf(E.row);
      if (q) {
        if (IAS.safeSetHTML) IAS.safeSetHTML(q.root, html);
        else q.root.innerHTML = html;
        try { q.update && q.update("user"); } catch (e) {}
      }
      if (sc) sc.autoSaveCurrentSlides();
      capture("Camera stop text edited");
      changed();
    }
    if (sc) { sc._ovText = null; try { sc.updateTextOverlay(); } catch (e) {} }
    decorate();
  }
  function wireStage() {
    // a slide's own trash button: the same delete as everywhere (one undo step + toast);
    // document capture runs before the list's older delete handlers
    // "+ Add slide" in the list: add the next slide right away (after the open one)
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest("#add-slide-button");
      if (!b) return;
      e.stopPropagation(); e.preventDefault();
      // at the timeline's playhead when it has one (final fix round: it always went after the last stop)
      var at = 0;
      try { at = IAS.timeline && typeof IAS.timeline.frame === "number" ? IAS.timeline.frame : 0; } catch (e2) { at = 0; }
      add(at > 1 ? { at: at } : undefined); // frame 1 = the playhead was never moved: after the open stop, as before
    }, true);
    document.addEventListener("click", function (e) {
      var del = e.target && e.target.closest && e.target.closest(".text-inputs-container .text-input-row .delete-slide-button");
      if (!del) return;
      e.stopPropagation(); e.preventDefault();
      remove(del.closest(".text-input-row"));
    }, true);
    document.addEventListener("click", function (e) {
      if (!document.body.classList.contains("ias-sl-story") || S.orbit) return;
      var ov = e.target && e.target.closest && e.target.closest("#ias-stage-overlay .text-overlay");
      if (!ov || S.editing) return;
      if ((parseFloat(ov.style.opacity) || 0) < 0.25) return;
      e.preventDefault();
      startEdit(ov, e.clientX, e.clientY);
    }, true);
    // keys typed into the card stay in the card (no stage shortcuts, no frame stepping)
    document.addEventListener("keydown", function (e) {
      if (!S.editing) return;
      if (e.target !== S.editing.ov && !S.editing.ov.contains(e.target)) return;
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); stopEdit(true); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); stopEdit(false); }
    }, true);
    document.addEventListener("wheel", function (e) {
      if (S.editing && e.target && e.target.closest && e.target.closest(".ias-sl-editing")) e.stopPropagation();
    }, true);
    // typing on the stage card: the camera stop's text follows a moment later, so the Reader preview
    // ("Update as I type") shows it without Refresh; Done still makes it one Undo step (final fix round)
    var liveT = 0;
    document.addEventListener("input", function (e) {
      var E = S.editing;
      if (!E || (e.target !== E.ov && !E.ov.contains(e.target))) return;
      clearTimeout(liveT);
      liveT = setTimeout(function () {
        if (S.editing !== E || !E.row.isConnected) return;
        var q = quillOf(E.row), sc = scroller();
        if (!q) return;
        if (IAS.safeSetHTML) IAS.safeSetHTML(q.root, E.ov.innerHTML); else q.root.innerHTML = E.ov.innerHTML;
        try { q.update && q.update("silent"); } catch (e2) {}
        if (sc) try { sc.autoSaveCurrentSlides(); } catch (e3) {}
        changed();
      }, 700);
    }, true);
    document.addEventListener("focusout", function (e) {
      if (!S.editing || e.target !== S.editing.ov) return;
      setTimeout(function () {
        if (S.editing && document.activeElement !== S.editing.ov && !S.editing.ov.contains(document.activeElement)) stopEdit(false);
      }, 120);
    }, true);
  }

  /* ───────────────────────── Check / Publish: slides without a view ───────────────────────── */
  function registerCheck() {
    if (!IAS.layoutCheck || !IAS.layoutCheck.register || registerCheck.done) return !!registerCheck.done;
    registerCheck.done = true;
    IAS.layoutCheck.register({
      id: "slide-camera",
      quick: function () {
        var r = recorder(), out = [];
        if (!r) return out;
        persist();
        (r.allRecordings || []).forEach(function (rec, ri) {
          (rec.slideCams || []).forEach(function (o, si) {
            if (!o || !o.none) return;
            out.push({
              id: "slide-camera-" + ri + "-" + si,
              check: "slide-camera",
              severity: "warning",
              title: "Stop " + (si + 1) + " of “" + rec.name + "” has no camera view yet",
              detail: "It keeps the previous camera stop’s view. Open the camera stop and use “Use this view for this camera stop”.",
              where: { label: "Camera › Camera stops", rec: ri, slide: si, frame: o.f },
            });
          });
        });
        return out;
      },
      show: function (issue) {
        var w = issue && issue.where;
        if (!w) return false;
        try { IAS.timeline.selectPath(w.rec); } catch (e) {}
        setTimeout(function () { select(w.slide, { from: "api" }); }, 200);
        return true;
      },
    });
    return true;
  }

  /* ───────────────────────── wiring ───────────────────────── */
  function init() {
    injectCSS();
    wrapOverlay();
    var c = container();
    if (c && !c._iasSlObs) {
      c._iasSlObs = new MutationObserver(function () {
        // a different path's slides (or a restore) rebuilt the rows: re-attach cameras
        if (S.sel && !S.sel.isConnected) S.sel = null;
        decorate();
      });
      c._iasSlObs.observe(c, { childList: true });
      // text typed in the list: refresh summaries (cheap, debounced)
      // … and the card on the stage shows the new words as they are typed (final fix round: it stayed empty)
      var ovT = 0;
      var ovSoon = function () {
        clearTimeout(ovT);
        ovT = setTimeout(function () { var sc = scroller(); if (sc && sc.animationData && !S.editing) { sc._ovText = null; try { sc.updateTextOverlay(); } catch (e) {} } }, 120);
      };
      c.addEventListener("input", function () { decorate(); ovSoon(); });
      c.addEventListener("keyup", function (e) { if (e.target.closest && e.target.closest(".ql-editor")) { decorate(); ovSoon(); } });
    }
    if (IAS.sync && IAS.sync.on && !S.syncOff) S.syncOff = IAS.sync.on(onSync);
    document.addEventListener("ias:navchange", setStoryClass);
    document.addEventListener("ias:slides-changed", function (e) {
      if (e.detail && e.detail.source === "slides") return;
      // a timeline drag changed timings: keep list order = time order, camera follows
      sortRows();
      if (e.detail && e.detail.source === "timeline") {
        // the camera follows the new timing (one more undo step, only when views exist)
        if (rebuild()) { reloadPath(); persist(); capture("Camera stop timing"); }
      }
      decorate();
    });
    document.addEventListener("ias:paths-changed", function (e) {
      if (e.detail && e.detail.source === "slides") return;
      // the advanced editor changed the path: slides with their own view take the new frames
      rows().forEach(function (row) {
        var cam = camOf(row);
        if (cam.v) { var st = stepOf(curRec()); var v = st && poseAt(st, startOf(row) - 1); if (v) cam.v = v; }
      });
      persist();
      decorate();
    });
    var sel = $("recording-select-scroll");
    if (sel) sel.addEventListener("change", function () { S.sel = null; setTimeout(decorate, 50); });
    // keep the path's copy current before every save / undo snapshot
    setInterval(function () { if (rows().length) persist(); setStoryClass(); }, 1500);
    wireStage();
    var tries = 0;
    (function late() {
      wrapOverlay();
      registerCheck();
      decorate();
      if (++tries < 20 && (!scroller() || !registerCheck.done)) setTimeout(late, 500);
    })();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  IAS.slides = {
    select: select,
    selected: selected,
    add: add,
    duplicate: duplicate,
    remove: remove,
    move: move,
    setView: setView,
    clearView: clearView,
    preview: preview,
    rows: rows,
    camOf: camOf,
    stateOf: stateOf,
    thumb: thumb,
    rebuild: function () { var r = rebuild(); if (r) { reloadPath(); persist(); } return r; },
    // smooth camera glide between two frames of the shown path (0-based), e.g. after a keyframe is deleted
    reshape: function (f0, f1) {
      var st = stepOf(curRec());
      if (!st || !(f1 > f0)) return false;
      moveSeg(st, f0, f1, poseAt(st, f0), poseAt(st, f1), "smooth", "slow");
      reloadPath();
      return true;
    },
    startOrbit: startOrbit,
    stopOrbit: stopOrbit,
    MIN_DUR: MIN_DUR,
    get editing() { return !!S.editing; },
  };
})();
