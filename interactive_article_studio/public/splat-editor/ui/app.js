/* Splat editor UI — page logic (plain JS). Owner: agent B (UI).
   Talks to window.SplatCore only through the API in ../API.md.
   Sections: state · boot · core events · stats/guide/selbar · tools & pointer input ·
   volume (sphere/box) handles · overlay drawing · panels · top bar · files ·
   shortcuts · postMessage bridge · helpers. */
(function () {
  "use strict";
  var M = window.SEMath;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var EMBEDDED = window.parent !== window;
  var IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var params = new URLSearchParams(location.search);

  var TOOLS = [
    { id: "look", label: "Look", icon: "look", keys: ["Digit1", "KeyV"], kl: "1 / V",
      tip: "Look around: drag to turn, right-drag to slide, scroll to zoom",
      hint: "Drag to turn the view · Right-drag or Shift-drag to slide · Scroll or pinch to zoom" },
    { id: "rect", label: "Rectangle", icon: "rect", keys: ["Digit2", "KeyR"], kl: "2 / R",
      tip: "Rectangle select: drag a box over splats to select them",
      hint: "Drag a rectangle over the junk · Shift adds · Alt removes · Right-drag turns the view" },
    { id: "brush", label: "Brush", icon: "brush", keys: ["Digit3", "KeyB"], kl: "3 / B",
      tip: "Brush select: paint over splats to select them. [ and ] change the size",
      hint: "Paint over the junk · [ and ] change the brush size · Shift adds · Alt removes" },
    { id: "sphere", label: "Sphere", icon: "sphere", keys: ["Digit4", "KeyO"], kl: "4 / O",
      tip: "Sphere select: place a ball in 3D and select everything inside it",
      hint: "Drag the white dot to move the ball, the red dot to resize · then Select inside (Enter)" },
    { id: "box", label: "Box", icon: "box", keys: ["Digit5", "KeyX"], kl: "5 / X",
      tip: "Box select: place a box in 3D, then select inside it or crop to it",
      hint: "Drag a coloured dot to push a side, the white dot to move the box · Select inside (Enter) or Crop" },
  ];
  var AXIS_COL = ["#F0644C", "#73C66B", "#58A9E6"];

  var state = {
    ed: null, isMock: false, loaded: false, busy: false,
    tool: "look", mode: "set", brush: 32,
    dirty: false, name: "", info: null,
    box: null, sphere: null,
    drag: null, hover: null, touches: new Map(),
    level: null, // array of picked points while "Level the ground" is active
    guide: { look: false, select: false, del: false, save: false },
    sceneT: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 },
    brushQueue: [], hasColor: false,
  };
  window.SEUI_state = state; // for debugging / tests

  var canvas = $("#splatCanvas"), overlay = $("#overlay"), octx = overlay.getContext("2d");

  /* ================================================================ boot */
  async function start(r) {
    window.SEIcons.fill();
    buildToolbar();
    wireStatic();
    sizeOverlay();
    new ResizeObserver(sizeOverlay).observe(overlay);
    requestAnimationFrame(frame);
    // Embedded: the studio dialog has its own close (×) and dirty confirm, so only Save shows here.
    // #btnClose stays hidden; it still posts splat-editor:close if a host ever unhides it.
    if (EMBEDDED) $("#btnSave").hidden = false;
    try { if (localStorage.getItem("splatEditor.guideHidden") === "1") state.guideHidden = true; } catch (e) { /* storage blocked */ }

    if (r && r.coreError) return fatal("The splat engine (core/splat-core.js) is not available yet. For a UI preview add ?mock=1 to the address.");
    var Core = await waitForCore();
    if (!Core) return fatal("The splat engine did not start. For a UI preview add ?mock=1 to the address.");
    state.isMock = !!Core.isMock;
    try {
      state.ed = await Core.create(canvas, { background: "#16161a" });
    } catch (e) {
      return fatal("Could not start the 3D view: " + (e && e.message || e) + ". This editor needs WebGL2.");
    }
    var ed = state.ed;
    ["loaded", "progress", "selection", "change", "history", "error"].forEach(function (n) { ed.on(n, coreEvents[n]); });
    state.hasColor = !!(ed.edit && typeof ed.edit.adjustColor === "function") && !(Core.features && Core.features.color === false);
    $("#secColor").hidden = !state.hasColor;
    $("#floatFaint").hidden = !(ed.select && typeof ed.select.byOpacity === "function");
    $("#btnDemo").hidden = !state.isMock;
    applyDisplay();
    setTool("look");
    updateAll();

    window.addEventListener("message", onMessage);
    post("splat-editor:ready", {});
    var src = params.get("src");
    if (src) {
      var u;
      try { u = new URL(src, location.href); } catch (e) { u = null; }
      if (!u || u.origin !== location.origin) toast("The ?src= file must come from this website.", true);
      else openSource(u.href, decodeURIComponent(u.pathname.split("/").pop() || "splat"));
    }
  }
  function waitForCore() {
    return new Promise(function (res) {
      var t0 = performance.now();
      (function poll() {
        if (window.SplatCore && typeof window.SplatCore.create === "function") return res(window.SplatCore);
        if (performance.now() - t0 > 8000) return res(null);
        setTimeout(poll, 50);
      })();
    });
  }
  function fatal(msg) {
    var card = $("#emptyCard");
    card.innerHTML = '<span class="big-ico" data-icon="help"></span><h1>Can’t start the editor</h1><p></p>';
    card.querySelector("p").textContent = msg;
    window.SEIcons.fill(card);
  }

  /* ================================================================ core events */
  var coreEvents = {
    loaded: function () {
      state.loaded = true; state.busy = false;
      $("#veil").hidden = true; $("#empty").hidden = true;
      state.box = state.sphere = null; state.level = null;
      state.sceneT = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 };
      state.guide = { look: false, select: false, del: false, save: false };
      try { var b0 = state.ed.info().bounds; state.pivot = M.scale(M.add(b0.min, b0.max), 0.5); } catch (e) { state.pivot = null; }
      fillTransformFields();
      setDirty(false);
      renderToolOptions(); setHint();
      try { state.ed.camera.frame("all"); } catch (e) { /* ignore */ }
      updateAll();
    },
    progress: function (d) {
      var p = $("#progress");
      var frac = Math.max(0, Math.min(1, +d.frac || 0));
      if (frac >= 1 || d.frac == null) { p.hidden = true; return; }
      p.hidden = false; $("#progressFill").style.width = (frac * 100).toFixed(1) + "%";
      $("#progressLabel").textContent = d.label || "Working…";
    },
    selection: function () { scheduleUpdate(); },
    change: function () { scheduleUpdate(); }, // dirty is set by the edit actions below (selection alone is not a change to save)
    history: function (d) {
      $("#btnUndo").disabled = !d.canUndo; $("#btnRedo").disabled = !d.canRedo;
      syncTransformFromCore();
      scheduleUpdate();
    },
    error: function (d) { state.busy = false; $("#veil").hidden = true; toast(d.message || "Something went wrong.", true); },
  };

  var updPending = false;
  function scheduleUpdate() { if (!updPending) { updPending = true; requestAnimationFrame(function () { updPending = false; updateAll(); }); } }

  /* ================================================================ stats, guide, selection bar */
  function updateAll() {
    var ed = state.ed, info = null;
    if (ed && state.loaded) { try { info = ed.info(); } catch (e) { info = null; } }
    state.info = info;
    var has = !!info;
    if (has && info.selected > 0) state.guide.select = true;
    if (has && info.deleted > 0) state.guide.del = true;
    $("#btnDownload").disabled = !has;
    $("#btnSave").disabled = !has;
    $$("#toolbar .tool, #toolbar .mode").forEach(function (b) { b.disabled = !has; });
    $$("#panel button, #panel input").forEach(function (b) { b.disabled = !has; });
    if (has) $("#btnFrameSel").disabled = !(info.selected > 0);
    $("#btnUndo").disabled = !(has && ed.history.canUndo());
    $("#btnRedo").disabled = !(has && ed.history.canRedo());
    renderStats(info);
    renderGuide();
    renderSelbar(info);
    renderFileName();
  }
  function fmt(n) { return (n || 0).toLocaleString("en-US"); }
  function renderStats(info) {
    var el = $("#stats");
    if (!info) { el.innerHTML = state.ed ? "<span>No file open</span>" : "<span>Starting…</span>"; return; }
    var hidden = Math.max(0, info.count - info.deleted - info.visible);
    el.innerHTML =
      '<span>Splats <b>' + fmt(info.count - info.deleted) + "</b></span>" +
      '<span class="sel">Selected <b>' + fmt(info.selected) + "</b></span>" +
      (hidden ? '<span>Hidden <b>' + fmt(hidden) + "</b></span>" : "") +
      '<span class="opt">Deleted <b>' + fmt(info.deleted) + "</b></span>";
  }
  function renderGuide() {
    var g = $("#guide");
    g.hidden = !state.loaded || !!state.guideHidden;
    var order = ["look", "select", "del", "save"], cur = null;
    order.forEach(function (k) { if (!cur && !state.guide[k]) cur = k; });
    $$(".step", g).forEach(function (s) {
      var k = s.dataset.step;
      s.classList.toggle("done", !!state.guide[k]);
      s.classList.toggle("current", k === cur);
    });
  }
  function renderSelbar(info) {
    var bar = $("#selbar");
    if (!info || state.level) { bar.hidden = true; return; }
    bar.hidden = false;
    var hidden = Math.max(0, info.count - info.deleted - info.visible);
    var key = info.selected > 0 ? "sel" : (hidden ? "nohid" : "no");
    if (bar.dataset.key !== key) {
      bar.dataset.key = key;
      if (info.selected > 0) {
        bar.innerHTML =
          '<span class="count"><b></b> selected</span>' +
          btn("danger", "trash", "Delete", "act-delete", "Remove the selected splats", "Delete") +
          btn("", "hide", "Hide", "act-hide", "Hide the selected splats for now (they stay in the file)", "H") +
          btn("", "invert", "Invert", "act-invert", "Select everything that is not selected, and unselect the rest", "Ctrl+I") +
          btn("", "none", "Select none", "act-none", "Clear the selection", "Esc");
      } else {
        bar.innerHTML =
          '<span class="count none">Nothing selected</span>' +
          btn("", "all", "Select all", "act-all", "Select every visible splat", "Ctrl+A") +
          (hidden ? btn("", "eye", "Show hidden", "act-unhide", "Show all hidden splats again", "Alt+H") : "");
      }
      window.SEIcons.fill(bar);
    }
    var b = bar.querySelector(".count b"); if (b) b.textContent = fmt(info.selected);
    var u = bar.querySelector("#act-unhide"); if (u) u.lastChild.textContent = "Show " + fmt(hidden) + " hidden";
  }
  function btn(cls, icon, label, id, tip, keys) {
    return '<button class="obtn ' + cls + '" id="' + id + '" data-tip="' + tip + '"' + (keys ? ' data-keys="' + keys + '"' : "") + '><span class="ico" data-icon="' + icon + '"></span>' + label + "</button>";
  }
  function renderFileName() {
    var el = $("#fileName");
    el.innerHTML = "";
    if (!state.name) return;
    el.textContent = state.name;
    if (state.dirty) { var d = document.createElement("span"); d.className = "dirty-dot"; d.textContent = " ●"; d.title = "Unsaved changes"; el.appendChild(d); }
  }
  function edited() { if (state.loaded) setDirty(true); }
  function setDirty(v) {
    if (state.dirty === v) return;
    state.dirty = v; renderFileName();
    post("splat-editor:dirty", { dirty: v });
  }

  /* ================================================================ toolbar & tools */
  function buildToolbar() {
    var wrap = $("#toolButtons");
    TOOLS.forEach(function (t) {
      var b = document.createElement("button");
      b.className = "tool"; b.dataset.tool = t.id; b.setAttribute("aria-pressed", "false");
      b.dataset.tip = t.tip; b.dataset.keys = t.kl;
      b.innerHTML = '<span class="ico" data-icon="' + t.icon + '"></span>' + t.label;
      b.addEventListener("click", function () { setTool(t.id); });
      wrap.appendChild(b);
    });
    window.SEIcons.fill(wrap);
  }
  function setTool(id) {
    if (state.level) cancelLevel();
    state.tool = id;
    $$("#toolButtons .tool").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.tool === id)); });
    if ((id === "box" || id === "sphere") && state.loaded) ensureVolume(id);
    overlay.className = "tool-" + id;
    renderToolOptions();
    setHint();
  }
  function setHint(text) {
    var t = TOOLS.filter(function (x) { return x.id === state.tool; })[0];
    $("#hint").textContent = text || (state.level ? "Click three points on the floor (" + state.level.length + " of 3) · Esc cancels" : state.loaded ? t.hint : "Open a .splat or .ply file to start");
  }
  function setMode(m) {
    state.mode = m;
    $$(".mode").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.mode === m)); });
  }
  function modeFor(e) {
    if (e && e.shiftKey) return "add";
    if (e && (e.altKey || e.metaKey)) return "subtract";
    return state.mode;
  }
  function renderToolOptions() {
    var el = $("#toolOptions"), t = state.tool;
    if (!state.loaded || state.level) {
      el.innerHTML = state.level ? '<span>Click 3 points on the floor: <b id="lvlN">' + state.level.length + '</b> of 3</span><button class="obtn" id="optLvlCancel">Cancel</button>' : "";
      return;
    }
    if (t === "brush") {
      el.innerHTML = '<label>Brush size <input type="range" id="optBrush" min="4" max="200" step="1" value="' + state.brush + '"><span class="num" id="optBrushN">' + state.brush + ' px</span></label><span class="pnote"><kbd>[</kbd> <kbd>]</kbd></span>';
    } else if (t === "sphere" || t === "box") {
      el.innerHTML =
        '<button class="obtn primary" id="optSelInside" data-tip="Select everything inside (uses New / Add / Subtract)" data-keys="Enter"><span class="ico" data-icon="check"></span>Select inside</button>' +
        (t === "box" ? '<button class="obtn danger" id="optCrop" data-tip="Remove everything outside the box"><span class="ico" data-icon="crop"></span>Crop to box</button>' : "") +
        '<button class="obtn" id="optFitView" data-tip="Put the ' + t + ' in the middle of the current view"><span class="ico" data-icon="target"></span>To view</button>' +
        '<button class="obtn" id="optFitSel" data-tip="Wrap the ' + t + ' around the selection"' + (state.info && state.info.selected ? "" : " disabled") + '><span class="ico" data-icon="frame"></span>Around selection</button>';
    } else el.innerHTML = "";
    window.SEIcons.fill(el);
  }

  /* ================================================================ projection (camera → screen) */
  // Uses ed.camera.project(p) if the core offers it; otherwise a standard perspective
  // look-at camera built from ed.camera.get() {position, target, fov (deg, vertical), up?}.
  function projector() {
    var ed = state.ed, cam = ed.camera.get(), w = overlay.clientWidth || 1, h = overlay.clientHeight || 1;
    var fovDeg = cam.fov || 60; if (fovDeg < 3.2) fovDeg = fovDeg * 180 / Math.PI;
    var fov = fovDeg * Math.PI / 180, tf = Math.tan(fov / 2), f = 1 / tf;
    var pos = cam.position, fwd = M.norm(M.sub(cam.target, pos));
    var up0 = cam.up || [0, 1, 0];
    if (Math.abs(M.dot(fwd, M.norm(up0))) > 0.999) up0 = [0, 0, Math.sign(up0[1]) || 1];
    var right = M.norm(M.cross(fwd, up0)), up = M.cross(right, fwd);
    var coreProj = ed.camera.project ? function (p) { var r = ed.camera.project(p); if (!r) return null; return Array.isArray(r) || r.length ? [r[0], r[1]] : [r.x, r.y]; } : null;
    return {
      pos: pos, fwd: fwd, right: right, up: up, w: w, h: h, target: cam.target, tf: tf,
      depth: function (p) { return M.dot(M.sub(p, pos), fwd); },
      project: function (p) {
        var z = M.dot(M.sub(p, pos), fwd);
        if (z < 1e-4) return null;
        if (coreProj) { var q = coreProj(p); if (!q) return null; return [q[0], q[1], z]; }
        var v = M.sub(p, pos);
        return [w / 2 + M.dot(v, right) * f / z * h / 2, h / 2 - M.dot(v, up) * f / z * h / 2, z];
      },
      wpp: function (z) { return 2 * z * tf / h; },
    };
  }

  /* ================================================================ volumes */
  function ensureVolume(kind) {
    if (state[kind]) return;
    fitVolumeToView(kind);
  }
  function fitVolumeToView(kind) {
    var P = projector(), c = P.target.slice(), dist = M.len(M.sub(P.target, P.pos)), r = Math.max(1e-3, dist * P.tf * 0.45);
    if (kind === "sphere") state.sphere = { center: c, radius: r };
    else state.box = { min: M.sub(c, [r, r, r]), max: M.add(c, [r, r, r]) };
  }
  function fitVolumeToSelection(kind) {
    var b = selectionBounds(); if (!b) return toast("Select something first.");
    var c = M.scale(M.add(b.min, b.max), 0.5);
    if (kind === "sphere") state.sphere = { center: c, radius: Math.max(1e-3, M.len(M.sub(b.max, b.min)) / 2) };
    else { var pad = M.len(M.sub(b.max, b.min)) * 0.02; state.box = { min: M.sub(b.min, [pad, pad, pad]), max: M.add(b.max, [pad, pad, pad]) }; }
  }
  // No "selection bounds" in the API: approximate by framing the selection would move the camera,
  // so use gizmoAnchor() as centre and info().bounds for size when nothing better exists.
  function selectionBounds() {
    var ed = state.ed, info = state.info; if (!info || !info.selected) return null;
    if (typeof ed.selectionBounds === "function") { try { var sb = ed.selectionBounds(); if (sb) return sb; } catch (e) { /* fallthrough */ } }
    var c = ed.gizmoAnchor ? ed.gizmoAnchor() : M.scale(M.add(info.bounds.min, info.bounds.max), 0.5);
    var s = M.sub(info.bounds.max, info.bounds.min), k = Math.cbrt(Math.max(info.selected / Math.max(1, info.visible), 0.001)) * 0.5;
    var h = M.scale(s, k);
    return { min: M.sub(c, h), max: M.add(c, h) };
  }
  function boxHandles(b) {
    var c = M.scale(M.add(b.min, b.max), 0.5), H = [{ kind: "move", p: c, color: "#ffffff" }];
    for (var a = 0; a < 3; a++) for (var s = -1; s <= 1; s += 2) {
      var p = c.slice(); p[a] = s < 0 ? b.min[a] : b.max[a];
      H.push({ kind: "face", axis: a, side: s, p: p, color: AXIS_COL[a] });
    }
    return H;
  }
  function sphereHandles(sp, P) {
    return [{ kind: "move", p: sp.center, color: "#ffffff" }, { kind: "radius", p: M.add(sp.center, M.scale(P.right, sp.radius)), color: AXIS_COL[0] }];
  }
  function currentHandles(P) {
    if (state.tool === "box" && state.box) return boxHandles(state.box);
    if (state.tool === "sphere" && state.sphere) return sphereHandles(state.sphere, P);
    return [];
  }
  function hitHandle(x, y) {
    if (!state.loaded) return null;
    var P = projector(), H = currentHandles(P), best = null, bd = 13 * 13;
    H.forEach(function (h) {
      var q = P.project(h.p); if (!q) return;
      var d = (q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y);
      if (d <= bd) { bd = d; best = h; }
    });
    return best;
  }
  function dragHandle(h, dx, dy) {
    var P = projector(), z = Math.max(1e-4, P.depth(h.p)), wpp = P.wpp(z);
    if (h.kind === "move") {
      var d = M.add(M.scale(P.right, dx * wpp), M.scale(P.up, -dy * wpp));
      if (state.tool === "box") { state.box.min = M.add(state.box.min, d); state.box.max = M.add(state.box.max, d); }
      else state.sphere.center = M.add(state.sphere.center, d);
      return;
    }
    if (h.kind === "radius") {
      state.sphere.radius = Math.max(wpp * 3, state.sphere.radius + dx * wpp);
      return;
    }
    // face: move along the axis by the mouse motion projected onto the axis' screen direction
    var a = h.axis, e = [0, 0, 0]; e[a] = 1;
    var size = Math.max(1e-4, state.box.max[a] - state.box.min[a]);
    var q0 = P.project(h.p), q1 = P.project(M.add(h.p, M.scale(e, size * 0.25)));
    var delta;
    if (q0 && q1) {
      var sx = q1[0] - q0[0], sy = q1[1] - q0[1], l2 = sx * sx + sy * sy;
      delta = l2 > 4 ? (dx * sx + dy * sy) / l2 * size * 0.25 : 0; // axis points at the camera → ignore
    } else delta = 0;
    var minGap = size * 0.0 + wpp * 4;
    if (h.side > 0) state.box.max[a] = Math.max(state.box.min[a] + minGap, state.box.max[a] + delta);
    else state.box.min[a] = Math.min(state.box.max[a] - minGap, state.box.min[a] + delta);
  }
  function selectInsideVolume() {
    var ed = state.ed; if (!state.loaded) return;
    if (state.tool === "box" && state.box) ed.select.box(state.box.min.slice(), state.box.max.slice(), state.mode);
    else if (state.tool === "sphere" && state.sphere) ed.select.sphere(state.sphere.center.slice(), state.sphere.radius, state.mode);
  }
  function cropToBox() {
    if (!state.loaded) return;
    if (state.tool !== "box") { setTool("box"); toast("Move the box sides around what you want to keep, then press Crop to box."); return; }
    state.ed.edit.cropToBox(state.box.min.slice(), state.box.max.slice());
    edited();
    toast("Removed everything outside the box. Undo brings it back.");
  }

  /* ================================================================ pointer input */
  function rel(e) { var r = overlay.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function camMoved() { if (!state.guide.look) { state.guide.look = true; renderGuide(); } }

  overlay.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  overlay.addEventListener("pointerdown", function (e) {
    if (!state.loaded) return;
    var p = rel(e);
    overlay.setPointerCapture(e.pointerId);
    if (e.pointerType === "touch") {
      state.touches.set(e.pointerId, p);
      if (state.touches.size === 2) { endDrag(true); startPinch(); return; }
      if (state.touches.size > 2) return;
    }
    hideTip();
    var ed = state.ed, d = { id: e.pointerId, x0: p[0], y0: p[1], x: p[0], y: p[1], moved: false };

    if (state.level && e.button === 0) { levelClick(p); return; }

    if (e.button === 1) d.type = "pan";
    else if (e.button === 2) d.type = (state.tool === "look" || e.shiftKey) ? "pan" : "orbit";
    else if (e.button === 0) {
      if (state.tool === "look") d.type = e.shiftKey || e.ctrlKey ? "pan" : "orbit";
      else if (state.tool === "rect") { d.type = "rect"; d.mode = modeFor(e); }
      else if (state.tool === "brush") {
        d.type = "brush"; d.mode = modeFor(e);
        ed.history.begin("Brush select");
        d.began = true;
        brushAt(p[0], p[1], d.mode); d.first = false; d.lx = p[0]; d.ly = p[1];
      } else {
        var h = hitHandle(p[0], p[1]);
        if (h) { d.type = "handle"; d.handle = h; } else d.type = e.shiftKey ? "pan" : "orbit";
      }
    } else return;
    state.drag = d;
    if (d.type === "orbit" || d.type === "pan") overlay.classList.add("dragging");
  });
  overlay.addEventListener("pointermove", function (e) {
    var p = rel(e);
    state.hover = p;
    if (e.pointerType === "touch" && state.touches.has(e.pointerId)) {
      state.touches.set(e.pointerId, p);
      if (state.pinch) { movePinch(); return; }
    }
    var d = state.drag;
    if (!d || d.id !== e.pointerId) {
      if (!d && (state.tool === "box" || state.tool === "sphere")) overlay.classList.toggle("on-handle", !!hitHandle(p[0], p[1]));
      return;
    }
    var dx = p[0] - d.x, dy = p[1] - d.y;
    d.x = p[0]; d.y = p[1];
    if (Math.abs(p[0] - d.x0) + Math.abs(p[1] - d.y0) > 3) d.moved = true;
    var ed = state.ed;
    if (d.type === "orbit") { ed.camera.orbit(dx, dy); camMoved(); }
    else if (d.type === "pan") { ed.camera.pan(dx, dy); camMoved(); }
    else if (d.type === "handle") dragHandle(d.handle, dx, dy);
    else if (d.type === "brush") {
      var step = Math.max(2, state.brush * 0.4), ddx = p[0] - d.lx, ddy = p[1] - d.ly, dist = Math.hypot(ddx, ddy);
      if (dist >= step) {
        var n = Math.floor(dist / step);
        for (var i = 1; i <= n; i++) state.brushQueue.push([d.lx + ddx * i / n, d.ly + ddy * i / n, d.mode === "set" ? "add" : d.mode]);
        d.lx = p[0]; d.ly = p[1];
      }
    }
  });
  function finishPointer(e) {
    if (e.pointerType === "touch") {
      state.touches.delete(e.pointerId);
      if (state.pinch) { if (state.touches.size < 2) state.pinch = null; return; }
    }
    var d = state.drag;
    if (!d || d.id !== e.pointerId) return;
    endDrag(e.type === "pointercancel");
  }
  overlay.addEventListener("pointerup", finishPointer);
  overlay.addEventListener("pointercancel", finishPointer);
  overlay.addEventListener("pointerleave", function () { state.hover = null; });

  function endDrag(cancel) {
    var d = state.drag, ed = state.ed; state.drag = null;
    overlay.classList.remove("dragging");
    if (!d) return;
    if (d.type === "rect" && !cancel) {
      if (d.moved) ed.select.rect(d.x0, d.y0, d.x, d.y, d.mode);
      else if (d.mode === "set") ed.select.none();
    } else if (d.type === "brush") {
      flushBrush();
      if (d.began) ed.history.end();
    }
  }
  function brushAt(x, y, mode) { state.ed.select.brush(x, y, state.brush, mode); }
  function flushBrush() {
    var q = state.brushQueue; state.brushQueue = [];
    for (var i = 0; i < q.length; i++) brushAt(q[i][0], q[i][1], q[i][2]);
  }
  function startPinch() {
    var pts = Array.from(state.touches.values());
    state.pinch = { d: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), m: [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2] };
  }
  function movePinch() {
    var pts = Array.from(state.touches.values()); if (pts.length < 2) return;
    var d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), m = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    var pz = state.pinch;
    if (pz.d > 0 && d > 0) state.ed.camera.dolly(Math.log(pz.d / d) * 600);
    state.ed.camera.pan(m[0] - pz.m[0], m[1] - pz.m[1]);
    pz.d = d; pz.m = m; camMoved();
  }
  overlay.addEventListener("wheel", function (e) {
    if (!state.loaded) return;
    e.preventDefault();
    var k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, dy = e.deltaY * k;
    if (e.ctrlKey) dy *= 4; // trackpad pinch arrives as ctrl+wheel with small deltas
    state.ed.camera.dolly(Math.max(-400, Math.min(400, dy)));
    camMoved();
  }, { passive: false });
  // Safari trackpad pinch
  overlay.addEventListener("gesturestart", function (e) { e.preventDefault(); state.gs = 1; });
  overlay.addEventListener("gesturechange", function (e) { e.preventDefault(); if (!state.loaded) return; state.ed.camera.dolly(Math.log(state.gs / e.scale) * 600); state.gs = e.scale; });

  /* ================================================================ level the ground */
  function startLevel() {
    if (!state.loaded) return;
    if (typeof state.ed.pick !== "function") return toast("Picking points is not available in this version.", true);
    state.level = [];
    overlay.className = "tool-pick";
    renderToolOptions(); setHint(); scheduleUpdate();
    toast("Click three points on the floor, spread out.");
  }
  function cancelLevel() {
    state.level = null; overlay.className = "tool-" + state.tool; renderToolOptions(); setHint(); scheduleUpdate();
  }
  function levelClick(p) {
    var hit = state.ed.pick(p[0], p[1]);
    if (!hit) { toast("No splat there. Click right on the floor."); return; }
    state.level.push(hit.position.slice());
    var n = $("#lvlN"); if (n) n.textContent = state.level.length;
    setHint();
    if (state.level.length < 3) return;
    var a = state.level[0], b = state.level[1], c = state.level[2];
    var nrm = M.cross(M.sub(b, a), M.sub(c, a));
    if (M.len(nrm) < 1e-9) { toast("Those points are in a line. Try three points further apart.", true); state.level = []; renderToolOptions(); return; }
    nrm = M.norm(nrm);
    var cam = state.ed.camera.get(), up = M.norm(cam.up || [0, 1, 0]);
    if (M.dot(nrm, up) < 0) nrm = M.scale(nrm, -1);
    var axis = M.cross(nrm, up), ang = Math.acos(Math.max(-1, Math.min(1, M.dot(nrm, up))));
    cancelLevel();
    if (ang < 1e-4) { toast("The floor is already level."); return; }
    var cen = M.scale(M.add(M.add(a, b), c), 1 / 3);
    if (ang > 35 * Math.PI / 180) {
      confirmBox("Those three points would tilt the splat by " + (ang * 180 / Math.PI).toFixed(0) + "\u00b0. That is a lot; maybe one point hit something that is not the floor. Tilt anyway?", "Tilt anyway")
        .then(function (ok) { if (ok) applyLevel(cen, axis, ang); else toast("Nothing changed. Try Level ground again with three floor points."); });
      return;
    }
    applyLevel(cen, axis, ang);
  }
  function applyLevel(cen, axis, ang) {
    var mat = M.mul(M.translate(cen), M.mul(M.axisAngle(axis, ang), M.translate(M.scale(cen, -1))));
    var ed = state.ed;
    ed.history.begin("Level the ground");
    if (state.info && state.info.selected) ed.select.none(); // whole splat, not just the selection
    ed.edit.transformSelected(mat);
    ed.history.end();
    edited();
    toast("Tilted by " + (ang * 180 / Math.PI).toFixed(1) + "° so the floor is level.");
  }

  /* ================================================================ overlay drawing */
  function sizeOverlay() {
    var dpr = window.devicePixelRatio || 1;
    overlay.width = Math.max(1, Math.round(overlay.clientWidth * dpr));
    overlay.height = Math.max(1, Math.round(overlay.clientHeight * dpr));
    if (state.ed && typeof state.ed.resize === "function") { try { state.ed.resize(); } catch (e) { /* ignore */ } }
  }
  function frame() {
    requestAnimationFrame(frame);
    if (state.brushQueue.length) flushBrush();
    var dpr = window.devicePixelRatio || 1, w = overlay.clientWidth, h = overlay.clientHeight;
    // devicePixelRatio can change without a resize (window moved to another screen):
    // re-size the backing store or the brush ring / handles are drawn at the wrong scale.
    if (overlay.width !== Math.max(1, Math.round(w * dpr)) || overlay.height !== Math.max(1, Math.round(h * dpr))) sizeOverlay();
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!state.loaded) return;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var d = state.drag;
    if (d && d.type === "rect") {
      var x = Math.min(d.x0, d.x), y = Math.min(d.y0, d.y), rw = Math.abs(d.x - d.x0), rh = Math.abs(d.y - d.y0);
      var col = d.mode === "subtract" ? "#F0644C" : d.mode === "add" ? "#4FC1CF" : "#F5D04A";
      octx.fillStyle = hexA(col, 0.12); octx.fillRect(x, y, rw, rh);
      octx.setLineDash([6, 4]); octx.strokeStyle = col; octx.lineWidth = 1.5; octx.strokeRect(x + .5, y + .5, rw, rh); octx.setLineDash([]);
    }
    if (state.tool === "brush" && state.hover && !state.level) {
      var m = d && d.type === "brush" ? d.mode : state.mode;
      var bc = m === "subtract" ? "#F0644C" : m === "add" ? "#4FC1CF" : "#F5D04A";
      octx.beginPath(); octx.arc(state.hover[0], state.hover[1], state.brush, 0, Math.PI * 2);
      octx.strokeStyle = "rgba(0,0,0,.6)"; octx.lineWidth = 3; octx.stroke();
      octx.strokeStyle = bc; octx.lineWidth = 1.5; octx.stroke();
      if (m !== "set") { octx.fillStyle = bc; octx.font = "600 14px Inter Tight, system-ui"; octx.fillText(m === "add" ? "+" : "−", state.hover[0] + state.brush * 0.72, state.hover[1] - state.brush * 0.72); }
    }
    if ((state.tool === "box" && state.box) || (state.tool === "sphere" && state.sphere)) drawVolume();
    if (state.level) drawLevel();
  }
  function hexA(hex, a) { var v = parseInt(hex.slice(1), 16); return "rgba(" + ((v >> 16) & 255) + "," + ((v >> 8) & 255) + "," + (v & 255) + "," + a + ")"; }
  function drawVolume() {
    var P = projector(), hov = state.drag && state.drag.handle || (state.hover && hitHandle(state.hover[0], state.hover[1]));
    octx.lineWidth = 1.5;
    if (state.tool === "box") {
      var b = state.box, C = [];
      for (var i = 0; i < 8; i++) C.push(P.project([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]));
      var E = [[0, 1, 0], [2, 3, 0], [4, 5, 0], [6, 7, 0], [0, 2, 1], [1, 3, 1], [4, 6, 1], [5, 7, 1], [0, 4, 2], [1, 5, 2], [2, 6, 2], [3, 7, 2]];
      // faint fill of the faces for depth reading
      octx.strokeStyle = "rgba(0,0,0,.55)"; octx.lineWidth = 3.5; octx.beginPath();
      E.forEach(function (e) { var a = C[e[0]], c = C[e[1]]; if (a && c) { octx.moveTo(a[0], a[1]); octx.lineTo(c[0], c[1]); } });
      octx.stroke();
      octx.lineWidth = 1.5;
      E.forEach(function (e) { var a = C[e[0]], c = C[e[1]]; if (a && c) { octx.strokeStyle = hexA(AXIS_COL[e[2]], 0.9); octx.beginPath(); octx.moveTo(a[0], a[1]); octx.lineTo(c[0], c[1]); octx.stroke(); } });
    } else {
      var sp = state.sphere, q = P.project(sp.center);
      if (q) {
        var z = P.depth(sp.center), rpx = sp.radius / P.wpp(Math.max(z, 1e-4));
        octx.beginPath(); octx.arc(q[0], q[1], rpx, 0, Math.PI * 2);
        octx.fillStyle = "rgba(79,193,207,.10)"; octx.fill();
        octx.strokeStyle = "rgba(0,0,0,.55)"; octx.lineWidth = 3.5; octx.stroke();
        octx.strokeStyle = "#4FC1CF"; octx.lineWidth = 1.5; octx.stroke();
        // equator hint
        octx.beginPath(); octx.ellipse(q[0], q[1], rpx, rpx * 0.28, 0, 0, Math.PI * 2); octx.strokeStyle = "rgba(79,193,207,.45)"; octx.stroke();
      }
    }
    currentHandles(P).forEach(function (h) {
      var s = P.project(h.p); if (!s) return;
      var on = hov && hov.kind === h.kind && hov.axis === h.axis && hov.side === h.side;
      octx.beginPath(); octx.arc(s[0], s[1], on ? 9 : 7, 0, Math.PI * 2);
      octx.fillStyle = h.color; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = "rgba(0,0,0,.7)"; octx.stroke();
      if (h.kind === "move") { octx.beginPath(); octx.arc(s[0], s[1], 2.5, 0, Math.PI * 2); octx.fillStyle = "#1b1a17"; octx.fill(); }
    });
  }
  function drawLevel() {
    var P = projector();
    octx.font = "600 12px Inter Tight, system-ui";
    state.level.forEach(function (p, i) {
      var s = P.project(p); if (!s) return;
      octx.beginPath(); octx.arc(s[0], s[1], 7, 0, Math.PI * 2); octx.fillStyle = "#D6452F"; octx.fill();
      octx.strokeStyle = "#fff"; octx.lineWidth = 2; octx.stroke();
      octx.fillStyle = "#fff"; octx.fillText(String(i + 1), s[0] + 10, s[1] - 8);
    });
  }

  /* ================================================================ panels */
  function readVec(name) {
    return $$('[data-vec="' + name + '"] input').map(function (i) { var v = parseFloat(i.value); return isFinite(v) ? v : 0; });
  }
  function fillTransformFields() {
    var t = state.sceneT;
    $$('[data-vec="position"] input').forEach(function (i, k) { i.value = round(t.position[k], 3); });
    $$('[data-vec="rotation"] input').forEach(function (i, k) { i.value = round(t.rotation[k], 1); });
    $("#tScale").value = round(t.scale, 3);
  }
  function round(v, d) { var m = Math.pow(10, d); return Math.round((v || 0) * m) / m; }
  function applySceneT() {
    if (!state.loaded) return;
    var s = parseFloat($("#tScale").value); if (!(s > 0)) s = state.sceneT.scale || 1;
    state.sceneT = { position: readVec("position"), rotation: readVec("rotation").map(function (a) { return ((a % 360) + 540) % 360 - 180; }), scale: s };
    fillTransformFields();
    state.ed.edit.setSceneTransform(sceneTWithPivot());
    edited();
  }
  // Turn and resize about the middle of the splat (core extension "pivot"; ignored by cores without it)
  function sceneTWithPivot() { var t = JSON.parse(JSON.stringify(state.sceneT)); if (state.pivot) t.pivot = state.pivot.slice(); return t; }
  function syncTransformFromCore() {
    var ed = state.ed;
    if (ed && ed.edit && typeof ed.edit.getSceneTransform === "function") {
      try { var t = ed.edit.getSceneTransform(); if (t) { var sc = (t.scale != null && typeof t.scale === "object") ? t.scale[0] : t.scale;
            state.sceneT = { position: Array.from(t.position), rotation: Array.from(t.rotation), scale: sc == null ? 1 : sc }; fillTransformFields(); } } catch (e) { /* ignore */ }
    }
  }
  function applyDisplay() {
    if (!state.ed || !state.ed.display) return;
    var mode = ($('#dispMode [aria-pressed="true"]') || {}).dataset;
    state.ed.display.set({
      mode: mode ? mode.mode : "splats",
      splatScale: parseFloat($("#splatScale").value),
      showSelection: $("#chkSel").checked, showGrid: $("#chkGrid").checked, showBounds: $("#chkBounds").checked,
    });
  }

  /* ================================================================ files, save, download */
  async function openSource(src, name) {
    if (!state.ed) return;
    state.busy = true;
    $("#veil").hidden = false; $("#veil").textContent = "Opening " + (name || "file") + "…";
    state.name = name || "splat";
    try {
      await state.ed.load(src, { name: state.name });
      if (!state.loaded) coreEvents.loaded({}); // in case the core resolves without a "loaded" event
      else updateAll();
    } catch (e) {
      $("#veil").hidden = true; state.busy = false;
      toast("Could not open " + (name || "the file") + ": " + (e && e.message || e), true);
      if (!state.loaded) state.name = "";
      renderFileName();
    }
  }
  async function openFile(file) {
    if (!file) return;
    if (!/\.(splat|ply|ksplat|spz)$/i.test(file.name)) return toast("Please choose a .splat or .ply file.", true);
    if (state.dirty && !(await confirmBox("You have changes that are not saved. Open “" + file.name + "” anyway and lose them?", "Open anyway"))) return;
    state.loaded = false;
    openSource(file, file.name);
  }
  function baseName() { return (state.name || "splat").replace(/\.(splat|ply|ksplat|spz)$/i, ""); }
  async function exportBlob(fmt) {
    $("#progress").hidden = false; $("#progressFill").style.width = "40%"; $("#progressLabel").textContent = "Preparing the file…";
    try { return await state.ed.export(fmt); }
    finally { $("#progress").hidden = true; }
  }
  async function download(fmt) {
    closeMenu();
    if (!state.loaded) return;
    try {
      var blob = await exportBlob(fmt);
      var url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = baseName() + "-clean." + fmt; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      state.guide.save = true; renderGuide();
      if (!EMBEDDED) setDirty(false);
      toast("Downloaded " + a.download + " (" + (blob.size / 1048576).toFixed(1) + " MB).");
    } catch (e) { toast("Could not make the file: " + (e && e.message || e), true); }
  }
  async function saveToArticle(fromParent) {
    if (!state.loaded) {
      if (fromParent) post("splat-editor:save", { blob: null, name: "", count: 0, format: "splat", error: "No splat is open." });
      return;
    }
    try {
      var blob = await exportBlob("splat"), info = state.ed.info();
      post("splat-editor:save", { blob: blob, name: baseName() + ".splat", count: info.count - info.deleted, format: "splat" });
      state.guide.save = true; renderGuide(); setDirty(false);
      toast("Sent to your article.");
    } catch (e) {
      toast("Could not save: " + (e && e.message || e), true);
      if (fromParent) post("splat-editor:save", { blob: null, name: "", count: 0, format: "splat", error: String(e && e.message || e) });
    }
  }
  function closeMenu() { $("#downloadMenu").hidden = true; $("#btnDownload").setAttribute("aria-expanded", "false"); }

  /* ================================================================ postMessage bridge */
  function post(type, payload) {
    if (!EMBEDDED) return;
    var msg = Object.assign({ type: type }, payload || {});
    try { window.parent.postMessage(msg, location.origin); } catch (e) { console.warn("postMessage failed", e); }
  }
  function onMessage(e) {
    if (e.origin !== location.origin) return;
    if (EMBEDDED && e.source !== window.parent) return;
    var d = e.data; if (!d || typeof d.type !== "string" || d.type.indexOf("splat-editor:") !== 0) return;
    if (d.type === "splat-editor:open") {
      var src = d.blob || d.url; if (!src) return;
      if (typeof src === "string") { try { var u = new URL(src, location.href); if (u.origin !== location.origin && u.protocol !== "blob:") return toast("That file is not on this website.", true); } catch (err) { return; } }
      state.loaded = false;
      openSource(src, d.name || (typeof src === "string" ? src.split("/").pop().split("?")[0] : "splat"));
    } else if (d.type === "splat-editor:request-save") saveToArticle(true);
  }

  /* ================================================================ static wiring */
  function wireStatic() {
    // top bar
    $("#btnUndo").onclick = function () { if (state.loaded) { state.ed.history.undo(); edited(); } };
    $("#btnRedo").onclick = function () { if (state.loaded) { state.ed.history.redo(); edited(); } };
    $("#btnOpen").onclick = $("#btnOpenBig").onclick = function () { $("#fileInput").click(); };
    $("#fileInput").onchange = function () { var f = this.files[0]; this.value = ""; openFile(f); };
    $("#btnDemo").onclick = function () { state.loaded = false; openSource("mock:demo", "demo-points.splat"); };
    $("#btnDownload").onclick = function (e) {
      e.stopPropagation(); var m = $("#downloadMenu"); m.hidden = !m.hidden; this.setAttribute("aria-expanded", String(!m.hidden));
      if (!m.hidden) m.querySelector("button").focus();
    };
    $$("#downloadMenu button").forEach(function (b) { b.onclick = function () { download(b.dataset.fmt); }; });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".menu-wrap")) closeMenu();
      var pop = $("#floatersPop");
      if (!pop.hidden && !e.target.closest("#floatersPop") && !e.target.closest("#btnFloaters")) pop.hidden = true;
    });
    $("#btnSave").onclick = function () { saveToArticle(false); };
    $("#btnClose").onclick = function () { post("splat-editor:close", { dirty: state.dirty }); };
    $("#btnHelp").onclick = function () { openModal("#keysModal"); };
    $$("[data-close]").forEach(function (b) { b.onclick = function () { b.closest(".modal").hidden = true; }; });
    $$(".modal").forEach(function (m) { m.addEventListener("click", function (e) { if (e.target === m && m.id !== "confirmModal") m.hidden = true; }); });
    $("#guideHide").onclick = function () { state.guideHidden = true; renderGuide(); try { localStorage.setItem("splatEditor.guideHidden", "1"); } catch (e) { /* ignore */ } };

    // toolbar
    $$(".mode").forEach(function (b) { b.onclick = function () { setMode(b.dataset.mode); }; });
    $("#btnFloaters").onclick = function (e) {
      e.stopPropagation();
      var pop = $("#floatersPop"); pop.hidden = !pop.hidden;
      if (!pop.hidden) { var r = this.getBoundingClientRect(); pop.style.left = (r.right + 8) + "px"; pop.style.top = Math.max(8, Math.min(window.innerHeight - pop.offsetHeight - 8, r.top - 40)) + "px"; $("#floatResult").textContent = ""; }
    };
    $("#btnCrop").onclick = cropToBox;
    $("#floatGo").onclick = function () {
      var s = +$("#floatStrength").value; if (!state.loaded) return;
      // radius: the core picks it (about 4x the typical splat spacing); strength = neighbours needed to count as "not lonely"
      var minN = [0, 3, 5, 8, 12, 18][s], go = $("#floatGo");
      go.disabled = true; $("#floatResult").textContent = "Looking…";
      Promise.resolve().then(function () { return state.ed.edit.removeFloaters({ minNeighbors: minN }); }).then(function () {
        var n = state.ed.info().selected;
        $("#floatResult").textContent = n ? "Selected " + fmt(n) + " likely floaters (yellow). Press Delete to remove them." : "No floaters found. Try moving the slider towards “More”.";
        if (n) state.guide.select = true;
        scheduleUpdate();
      }, function (e) { $("#floatResult").textContent = ""; toast("Find floaters failed: " + (e && e.message || e), true); })
        .then(function () { go.disabled = false; });
    };
    $("#floatFaint").onclick = function () {
      Promise.resolve(state.ed.select.byOpacity(0.08, state.mode)).then(function () { $("#floatResult").textContent = "Selected " + fmt(state.ed.info().selected) + " faint splats. Press Delete to remove them."; scheduleUpdate(); });
    };

    // tool options (delegated)
    var opt = $("#toolOptions");
    opt.addEventListener("input", function (e) { if (e.target.id === "optBrush") { state.brush = +e.target.value; $("#optBrushN").textContent = state.brush + " px"; } });
    opt.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.id === "optSelInside") selectInsideVolume();
      else if (b.id === "optCrop") cropToBox();
      else if (b.id === "optFitView") fitVolumeToView(state.tool);
      else if (b.id === "optFitSel") fitVolumeToSelection(state.tool);
      else if (b.id === "optLvlCancel") cancelLevel();
    });

    // selection bar (delegated)
    $("#selbar").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !state.loaded) return;
      hideTip();
      runAction(b.id.replace("act-", ""));
    });

    // panel: transform
    $$('[data-vec] input, #tScale').forEach(function (i) {
      i.addEventListener("change", applySceneT);
      i.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); i.blur(); } });
    });
    $("#btnFlip").onclick = function () { var r = state.sceneT.rotation.slice(); r[0] = r[0] + 180; setRot(r); };
    $("#btnTurn").onclick = function () { var r = state.sceneT.rotation.slice(); r[1] = r[1] + 90; setRot(r); };
    $("#btnLevel").onclick = startLevel;
    $("#btnResetT").onclick = function () {
      if (!state.loaded) return;
      state.sceneT = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 }; fillTransformFields();
      state.ed.edit.setSceneTransform(sceneTWithPivot());
      edited();
    };
    function setRot(r) { $$('[data-vec="rotation"] input').forEach(function (i, k) { i.value = r[k]; }); applySceneT(); }

    // panel: view
    $$("#viewPresets [data-view]").forEach(function (b) { b.onclick = function () { state.ed.camera.view(b.dataset.view); camMoved(); }; });
    $("#btnFrameAll").onclick = function () { state.ed.camera.frame("all"); };
    $("#btnFrameSel").onclick = function () { state.ed.camera.frame("selection"); };
    $$("#dispMode button").forEach(function (b) { b.onclick = function () { $$("#dispMode button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); applyDisplay(); }; });
    $("#splatScale").oninput = function () { $("#splatScaleOut").textContent = (+this.value).toFixed(2); applyDisplay(); };
    ["#chkSel", "#chkGrid", "#chkBounds"].forEach(function (s) { $(s).onchange = applyDisplay; });

    // panel: colour
    function colorParams() { var a = {}; $$("#secColor input[data-c]").forEach(function (r) { a[r.dataset.c] = +r.value; }); return a; }
    $$("#secColor input[type=range]").forEach(function (r) {
      r.oninput = function () {
        r.nextElementSibling.textContent = (+r.value).toFixed(2);
        if (state.loaded && typeof state.ed.edit.previewColor === "function") state.ed.edit.previewColor(colorParams(), { selectedOnly: $("#chkColorSel").checked });
      };
    });
    $("#btnColorReset").onclick = resetColorSliders;
    $("#btnColorApply").onclick = function () {
      if (!state.loaded || !state.hasColor) return;
      var a = colorParams();
      var only = $("#chkColorSel").checked;
      if (only && !(state.info && state.info.selected)) return toast("Nothing is selected. Untick “Only the selection” to change everything.");
      if (typeof state.ed.edit.previewColor === "function") state.ed.edit.previewColor(null);
      state.ed.edit.adjustColor(a, { selectedOnly: only });
      edited();
      resetColorSliders();
    };
    function resetColorSliders() {
      $$("#secColor input[data-c]").forEach(function (r) { r.value = 0; r.nextElementSibling.textContent = "0"; });
      if (state.loaded && typeof state.ed.edit.previewColor === "function") state.ed.edit.previewColor(null);
    }

    // drag & drop
    var depth = 0;
    document.addEventListener("dragenter", function (e) { if (hasFiles(e)) { depth++; $("#dropHint").hidden = false; $("#emptyCard").style.borderColor = "var(--accent-2)"; } });
    document.addEventListener("dragleave", function (e) { if (hasFiles(e) && --depth <= 0) { depth = 0; $("#dropHint").hidden = true; $("#emptyCard").style.borderColor = ""; } });
    document.addEventListener("dragover", function (e) { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    document.addEventListener("drop", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; $("#dropHint").hidden = true; $("#emptyCard").style.borderColor = "";
      if (!state.ed) return;
      openFile(e.dataTransfer.files[0]);
    });
    function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }

    // unsaved-changes guard (standalone only; when embedded the studio asks via splat-editor:close)
    window.addEventListener("beforeunload", function (e) { if (state.dirty && !EMBEDDED) { e.preventDefault(); e.returnValue = ""; } });

    document.addEventListener("keydown", onKey);
    wireTooltips();
  }

  // Core ops are queued (they return Promises), so info() may lag one op behind: check again a moment later.
  function toastIfNothing(msg) { setTimeout(function () { var i = state.ed.info(); if (!i.selected && !i.deleted && !i.hidden) toast(msg); }, 250); }
  function runAction(a) {
    var ed = state.ed; if (!state.loaded) return;
    var info = {}; try { info = ed.info() || {}; } catch (e) { /* ignore */ }
    switch (a) {
      case "delete":
        if (!info.selected) toastIfNothing("Select something first, then press Delete.");
        ed.edit.deleteSelected(); state.guide.select = state.guide.del = true; edited(); break;
      case "hide": if (!info.selected) toastIfNothing("Select something first, then press H."); ed.edit.hideSelected(); edited(); break;
      case "unhide": ed.edit.unhideAll(); edited(); break;
      case "invert": ed.select.invert(); break;
      case "all": ed.select.all(); break;
      case "none": ed.select.none(); break;
    }
    scheduleUpdate();
  }

  /* ================================================================ keyboard */
  function onKey(e) {
    var tag = (e.target && e.target.tagName) || "";
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) && !(e.target.type === "range" || e.target.type === "checkbox");
    var mod = e.ctrlKey || e.metaKey;
    var openModalEl = $(".modal:not([hidden])");
    if (e.key === "Escape") {
      if (openModalEl) { if (openModalEl.id === "confirmModal") $("#confirmNo").click(); else openModalEl.hidden = true; e.preventDefault(); return; }
      if (!$("#floatersPop").hidden) { $("#floatersPop").hidden = true; return; }
      if (!$("#downloadMenu").hidden) { closeMenu(); return; }
      if (state.level) { cancelLevel(); return; }
      if (state.drag) { endDrag(true); return; }
      if (typing) { e.target.blur(); return; }
      if (state.loaded) state.ed.select.none();
      return;
    }
    if (openModalEl || typing) return;
    if (mod && e.code === "KeyS") { e.preventDefault(); if (EMBEDDED) saveToArticle(false); else download("splat"); return; }
    if (mod && e.code === "KeyO") { e.preventDefault(); $("#fileInput").click(); return; }
    if (e.key === "?" || (e.shiftKey && e.code === "Slash")) { e.preventDefault(); openModal("#keysModal"); return; }
    if (!state.loaded) return;
    var ed = state.ed;
    if (mod && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) ed.history.redo(); else ed.history.undo(); edited(); return; }
    if (mod && e.code === "KeyY") { e.preventDefault(); ed.history.redo(); edited(); return; }
    if (mod && e.code === "KeyA") { e.preventDefault(); runAction("all"); return; }
    if (mod && e.code === "KeyI") { e.preventDefault(); runAction("invert"); return; }
    if (mod) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); runAction("delete"); return; }
    if (e.code === "KeyH") { e.preventDefault(); runAction(e.altKey ? "unhide" : "hide"); return; }
    if (e.code === "KeyF") { e.preventDefault(); ed.camera.frame(e.shiftKey && state.info && state.info.selected ? "selection" : "all"); return; }
    if (e.key === "Enter" && (state.tool === "box" || state.tool === "sphere")) { e.preventDefault(); selectInsideVolume(); return; }
    if (e.code === "BracketLeft" || e.code === "BracketRight") {
      e.preventDefault();
      state.brush = Math.max(4, Math.min(200, Math.round(state.brush * (e.code === "BracketLeft" ? 0.8 : 1.25))));
      var s = $("#optBrush"); if (s) { s.value = state.brush; $("#optBrushN").textContent = state.brush + " px"; }
      if (state.tool !== "brush") setHint("Brush size " + state.brush + " px");
      return;
    }
    for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].keys.indexOf(e.code) >= 0 && !e.altKey) { e.preventDefault(); setTool(TOOLS[i].id); return; }
  }

  /* ================================================================ modals, toast, tooltips */
  function openModal(sel) { var m = $(sel); m.hidden = false; var f = m.querySelector("button"); if (f) f.focus(); }
  function confirmBox(text, yesLabel) {
    return new Promise(function (res) {
      $("#confirmText").textContent = text; $("#confirmYes").textContent = yesLabel || "Continue";
      var m = $("#confirmModal"); m.hidden = false; $("#confirmNo").focus();
      $("#confirmYes").onclick = function () { m.hidden = true; res(true); };
      $("#confirmNo").onclick = function () { m.hidden = true; res(false); };
    });
  }
  var toastT = 0;
  function toast(msg, isErr) {
    var t = $("#toast"); t.textContent = msg; t.classList.toggle("error", !!isErr); t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("show"); }, isErr ? 6000 : 3500);
  }
  function keyLabel(k) { return IS_MAC ? k.replace(/Ctrl\+/g, "⌘").replace(/Alt\+/g, "⌥").replace(/Shift\+/g, "⇧") : k; }
  var tipT = 0;
  function wireTooltips() {
    var tip = $("#tip");
    document.addEventListener("pointerover", function (e) {
      var el = e.target.closest && e.target.closest("[data-tip]");
      clearTimeout(tipT);
      if (!el || e.pointerType === "touch") { tip.hidden = true; return; }
      tipT = setTimeout(function () {
        tip.innerHTML = ""; tip.textContent = el.dataset.tip;
        if (el.dataset.keys) { var k = document.createElement("span"); k.innerHTML = " &nbsp;<kbd></kbd>"; k.querySelector("kbd").textContent = keyLabel(el.dataset.keys); tip.appendChild(k); }
        tip.hidden = false;
        var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight, x, y;
        if (el.closest(".toolbar")) { x = r.right + 8; y = r.top + r.height / 2 - th / 2; }
        else { x = r.left + r.width / 2 - tw / 2; y = r.bottom + 8; if (y + th > window.innerHeight - 4) y = r.top - th - 8; }
        tip.style.left = Math.max(4, Math.min(window.innerWidth - tw - 4, x)) + "px";
        tip.style.top = Math.max(4, y) + "px";
      }, 350);
    });
    document.addEventListener("pointerdown", hideTip, true);
  }
  function hideTip() { clearTimeout(tipT); $("#tip").hidden = true; }

  window.SEUI = { start: start, state: state, setTool: setTool, openSource: openSource, runAction: runAction };
})();
