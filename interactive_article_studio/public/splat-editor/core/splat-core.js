/* Splat editor core – entry point.  window.SplatCore (see ../API.md).
   Loads core/splat-data.js and core/splat-renderer.js, starts two workers
   (core/splat-worker.js: one for loading + selection queries, one for depth sorting).

   Coordinates: everything is in the file's own coordinates (3DGS convention, up = −Y),
   "world" = scene transform × file coordinates. Exports bake the scene transform.

   Units of the camera helpers (B wires pointer input to these):
     camera.orbit(dx, dy)  CSS pixels of drag (0.005 rad per px); drag right turns the scene right
     camera.pan(dx, dy)    CSS pixels of drag; the point under the cursor follows the cursor
     camera.dolly(delta)   wheel deltaY units; distance ×= exp(delta · 0.001); positive = away
   Mutating calls (select.*, edit.*, history.*, load, export) are queued in call order and
   return Promises; info(), pick(), camera.*, gizmoAnchor() are synchronous.

   Extensions beyond API.md (backward compatible):
     info().total/.kept/.hidden; ed.stats(); ed.benchmark(opts)
     camera.project([x,y,z]) → [sx, sy, depth] | null; camera.unproject(sx, sy) → { origin, direction }
     edit.previewTransform(mat4|null)                 live (shader-only) preview of transformSelected
     edit.previewColor(params|null, { selectedOnly }) live (shader-only) preview of adjustColor
     edit.getSceneTransform() → { position, rotation, scale, pivot, matrix }
     edit.setSceneTransform({ ..., pivot })           rotation/scale about pivot (default origin)
     display.set({ motionLimit (max splats drawn while the camera moves, default 1.5 M; 0 = off), pixelRatio, selectionColor, pointSize, overlayBox:{min,max,color}|null, overlaySphere:{center,radius,color}|null })
     history.clear(), history.size()  */
(function () {
  "use strict";
  var cur = document.currentScript;
  var BASE = cur && cur.src ? cur.src.replace(/[^\/]*(\?.*)?$/, "") : "core/";

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = url; s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("Could not load " + url)); };
      document.head.appendChild(s);
    });
  }
  var ready = Promise.resolve()
    .then(function () { return window.SplatData ? null : loadScript(BASE + "splat-data.js"); })
    .then(function () { return window.SplatRenderer ? null : loadScript(BASE + "splat-renderer.js"); });

  var SEL = 1, HID = 2, DEL = 4, VIS = HID | DEL;
  var DEG = Math.PI / 180;
  var UP = [0, -1, 0]; // screen-up direction in file coordinates

  /* ───────── small helpers (no allocation in the per-frame path) ───────── */
  function mul4(a, b, o) { // o = a·b (o may alias a or b)
    var a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3], a4 = a[4], a5 = a[5], a6 = a[6], a7 = a[7];
    var a8 = a[8], a9 = a[9], a10 = a[10], a11 = a[11], a12 = a[12], a13 = a[13], a14 = a[14], a15 = a[15];
    for (var c = 0; c < 4; c++) {
      var b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      o[c * 4] = a0 * b0 + a4 * b1 + a8 * b2 + a12 * b3;
      o[c * 4 + 1] = a1 * b0 + a5 * b1 + a9 * b2 + a13 * b3;
      o[c * 4 + 2] = a2 * b0 + a6 * b1 + a10 * b2 + a14 * b3;
      o[c * 4 + 3] = a3 * b0 + a7 * b1 + a11 * b2 + a15 * b3;
    }
    return o;
  }
  function parseColor(c, out) {
    out = out || [0, 0, 0];
    var m = /^#?([0-9a-f]{6})$/i.exec(String(c || ""));
    if (m) { var h = parseInt(m[1], 16); out[0] = ((h >> 16) & 255) / 255; out[1] = ((h >> 8) & 255) / 255; out[2] = (h & 255) / 255; }
    else if (Array.isArray(c)) { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; }
    return out;
  }
  function v3(a) { return [+a[0] || 0, +a[1] || 0, +a[2] || 0]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function niceStep(x) { var p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; }

  function makeWorker(url) {
    var w = new Worker(url), pending = new Map(), nextId = 0;
    w.onmessage = function (e) {
      var m = e.data, p = pending.get(m.id);
      if (!p) return;
      if (m.progress) { if (p.progress) p.progress(m); return; }
      pending.delete(m.id);
      if (m.ok) p.resolve(m); else p.reject(new Error(m.error || "worker error"));
    };
    w.onerror = function (e) {
      var err = new Error("Worker failed: " + (e.message || "unknown error"));
      pending.forEach(function (p) { p.reject(err); });
      pending.clear();
    };
    return {
      call: function (op, data, transfer, progress) {
        data = data || {};
        data.op = op; data.id = ++nextId;
        return new Promise(function (resolve, reject) {
          pending.set(data.id, { resolve: resolve, reject: reject, progress: progress });
          w.postMessage(data, transfer || []);
        });
      },
      terminate: function () { w.terminate(); pending.forEach(function (p) { p.reject(new Error("disposed")); }); pending.clear(); }
    };
  }

  /* ───────────────────────── Editor ───────────────────────── */
  function Editor(canvas, opts) {
    var self = this, D = window.SplatData;
    this.D = D;
    this.canvas = canvas;
    this.renderer = new window.SplatRenderer(canvas);
    this.wSel = makeWorker(BASE + "splat-worker.js");
    this.wSort = makeWorker(BASE + "splat-worker.js");
    this._listeners = {};
    this._queue = Promise.resolve();
    this.name = "";
    this.n = 0; this.d = null; this.flagsFull = new Uint8Array(D.TEX_W); this.flags = this.flagsFull.subarray(0, 0); this.mark = new Uint8Array(0);
    this.counts = { sel: 0, hid: 0, del: 0 };
    this.sceneM = D.mat4Identity(); this.sceneInv = D.mat4Identity(); this.scenePivot = [0, 0, 0];
    this.cam = { target: [0, 0, 0], dist: 5, yaw: 0, pitch: 0.15, fov: 50 };
    this.disp = { mode: "splats", splatScale: 1, showSelection: true, showBounds: false, showGrid: false, background: opts.background || "#1b1a17", pixelRatio: Math.min(window.devicePixelRatio || 1, 2), selectionColor: "#ffd21f", pointSize: 2, overlayBox: null, overlaySphere: null, motionLimit: 1500000 };
    this.hist = { undo: [], redo: [], group: null, depth: 0, bytes: 0, limit: 512 * 1024 * 1024 };
    this._ver = { data: 0, flags: 0, sel: 0 };
    this._cache = {};
    this._stats = { fps: 0, frameMs: 0, sortMs: 0, selectMs: 0, loadMs: 0, frames: 0, fpsT0: performance.now(), fpsN: 0 };
    // render state (reused every frame)
    var rs = this.rs = {
      viewLocal: new Float32Array(16), clipWorld: new Float32Array(16), clipLocal: new Float32Array(16), selXform: D.mat4Identity(), selPreview: false,
      fx: 1, fy: 1, width: 1, height: 1, splatScale: 1, mode: 0, pointPx: 2, showSelection: true, selColor: new Float32Array(3),
      colPreview: false, colSelOnly: false, colMat: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), colOff: new Float32Array(3), colAlpha: 1,
      bg: [0, 0, 0], stride: 1
    };
    this._view = new Float32Array(16); this._proj = new Float32Array(16);
    this._sortRow = new Float32Array(4); this._lastSortRow = new Float32Array([NaN, 0, 0, 0]);
    this._sortBusy = false; this._sortDirty = true; this._sortBuf = null;
    this._raf = 0; this._linesDirty = true; this._bench = null;
    this._applyDisplay();
    this._frame = function (t) { self._raf = 0; self._renderFrame(t); };
    this._ro = new ResizeObserver(function () { self._resize(); });
    this._ro.observe(canvas);
    this._resize();
    this._onLost = function (e) { e.preventDefault(); self._emit("error", { message: "The graphics context was lost (GPU memory?). Reload the page." }); };
    canvas.addEventListener("webglcontextlost", this._onLost);

    this.camera = this._makeCamera();
    this.select = this._makeSelect();
    this.edit = this._makeEdit();
    this.history = this._makeHistory();
    this.display = { set: function (o) { self._setDisplay(o || {}); }, get: function () { return Object.assign({}, self.disp); } };
  }
  var P = Editor.prototype;

  /* ───────── events ───────── */
  P.on = function (name, fn) { (this._listeners[name] = this._listeners[name] || []).push(fn); return this; };
  P.off = function (name, fn) { var l = this._listeners[name]; if (l) { var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } return this; };
  P._emit = function (name, data) {
    var l = this._listeners[name];
    if (!l) return;
    l.slice().forEach(function (fn) { try { fn(data || {}); } catch (e) { console.error("[splat-core] listener error", e); } });
  };
  P._enqueue = function (fn) {
    var self = this;
    var p = this._queue.then(function () { if (self._disposed) throw new Error("editor disposed"); return fn(); });
    this._queue = p.catch(function (err) {
      if (err && err.message !== "editor disposed") { console.error("[splat-core]", err); self._emit("error", { message: err.message || String(err) }); }
    });
    return p;
  };

  /* ───────── sizing / display ───────── */
  P._resize = function () {
    var c = this.canvas, pr = this.disp.pixelRatio;
    var w = Math.max(1, Math.round((c.clientWidth || c.width || 300) * pr)), h = Math.max(1, Math.round((c.clientHeight || c.height || 150) * pr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.cssW = c.clientWidth || w / pr; this.cssH = c.clientHeight || h / pr;
    this._requestRender();
  };
  P._applyDisplay = function () {
    var d = this.disp, rs = this.rs;
    rs.mode = d.mode === "points" ? 1 : d.mode === "rings" ? 2 : 0;
    rs.splatScale = Math.max(0, Math.min(4, +d.splatScale));
    rs.showSelection = !!d.showSelection;
    parseColor(d.selectionColor, rs.selColor);
    parseColor(d.background, rs.bg);
  };
  P._setDisplay = function (o) {
    var prevPR = this.disp.pixelRatio;
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) this.disp[k] = o[k];
    this._applyDisplay();
    if ("showGrid" in o || "showBounds" in o || "overlayBox" in o || "overlaySphere" in o) this._linesDirty = true;
    if (this.disp.pixelRatio !== prevPR) this._resize();
    this._requestRender();
  };

  /* ───────── camera ───────── */
  P._camBasis = function () {
    var c = this.cam, cp = Math.cos(c.pitch), dir = [cp * Math.sin(c.yaw), -Math.sin(c.pitch), -cp * Math.cos(c.yaw)];
    var pos = [c.target[0] + dir[0] * c.dist, c.target[1] + dir[1] * c.dist, c.target[2] + dir[2] * c.dist];
    var f = [-dir[0], -dir[1], -dir[2]], r = norm(cross(f, UP)), d = cross(f, r);
    return { pos: pos, f: f, r: r, d: d };
  };
  P._updateMatrices = function () {
    var c = this.cam, cp = Math.cos(c.pitch), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), sp = Math.sin(c.pitch);
    // inline basis (no allocation): dir = (cp·sy, −sp, −cp·cy); f = −dir; r = f × UP; d = f × r
    var fx = -cp * sy, fy = sp, fz = cp * cy;
    var px = c.target[0] - fx * c.dist, py = c.target[1] - fy * c.dist, pz = c.target[2] - fz * c.dist;
    var rx = fy * UP[2] - fz * UP[1], ry = fz * UP[0] - fx * UP[2], rz = fx * UP[1] - fy * UP[0];
    var rl = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    var dx = fy * rz - fz * ry, dy = fz * rx - fx * rz, dz = fx * ry - fy * rx;
    var V = this._view;
    V[0] = rx; V[4] = ry; V[8] = rz; V[12] = -(rx * px + ry * py + rz * pz);
    V[1] = dx; V[5] = dy; V[9] = dz; V[13] = -(dx * px + dy * py + dz * pz);
    V[2] = fx; V[6] = fy; V[10] = fz; V[14] = -(fx * px + fy * py + fz * pz);
    V[3] = 0; V[7] = 0; V[11] = 0; V[15] = 1;
    var rs = this.rs, pr = this.canvas.width / Math.max(1, this.cssW);
    var focalCss = (this.cssH / 2) / Math.tan(c.fov * DEG / 2);
    rs.width = this.canvas.width; rs.height = this.canvas.height;
    rs.fx = rs.fy = focalCss * pr;
    this.focalCss = focalCss;
    mul4(V, this.sceneM, rs.viewLocal);
    // clip = P·V for lines (OpenCV camera → GL clip)
    var near = Math.max(c.dist * 1e-3, 1e-4), far = Math.max(c.dist * 1e3, 10), Pm = this._proj;
    for (var i = 0; i < 16; i++) Pm[i] = 0;
    Pm[0] = 2 * focalCss / this.cssW; Pm[5] = -2 * focalCss / this.cssH; Pm[10] = (far + near) / (far - near); Pm[11] = 1; Pm[14] = -2 * far * near / (far - near);
    mul4(Pm, V, rs.clipWorld);
    mul4(rs.clipWorld, this.sceneM, rs.clipLocal);
    rs.pointPx = Math.max(1, this.disp.pointSize * rs.splatScale) * pr;
    var VL = rs.viewLocal, row = this._sortRow;
    row[0] = VL[2]; row[1] = VL[6]; row[2] = VL[10]; row[3] = VL[14];
  };
  P._camKey = function () {
    var VL = this.rs.viewLocal, s = this._ver.data + "|" + this.cssW + "x" + this.cssH + "|" + this.focalCss.toFixed(4);
    for (var i = 0; i < 16; i++) s += "," + VL[i].toPrecision(7);
    return s;
  };
  P._moved = function () {
    this._lastMove = performance.now();
    this._requestRender();
  };
  P._makeCamera = function () {
    var self = this, c = this.cam;
    var api = {
      orbit: function (dx, dy) {
        c.yaw -= (+dx || 0) * 0.005;
        c.pitch = Math.max(-89.5 * DEG, Math.min(89.5 * DEG, c.pitch + (+dy || 0) * 0.005));
        self._moved();
      },
      pan: function (dx, dy) {
        var b = self._camBasis(), wpp = 2 * c.dist * Math.tan(c.fov * DEG / 2) / Math.max(1, self.cssH);
        for (var i = 0; i < 3; i++) c.target[i] -= (b.r[i] * (+dx || 0) + b.d[i] * (+dy || 0)) * wpp;
        self._moved();
      },
      dolly: function (delta) {
        c.dist = Math.max(1e-4, c.dist * Math.exp((+delta || 0) * 0.001));
        self._moved();
      },
      frame: function (which) {
        var b = which === "selection" && self.counts.sel ? self._selectionBounds() : self._robustWorldBounds();
        if (!b) return;
        var ctr = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
        var rad = Math.max(1e-3, 0.5 * Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]));
        var half = Math.min(c.fov, c.fov * (self.cssW / Math.max(1, self.cssH))) * DEG / 2;
        c.target = ctr; c.dist = rad / Math.sin(half) * 1.02;
        self._moved();
      },
      get: function () {
        var b = self._camBasis();
        return { position: b.pos, target: c.target.slice(), fov: c.fov, up: UP.slice(), yaw: c.yaw / DEG, pitch: c.pitch / DEG, distance: c.dist };
      },
      set: function (o) {
        o = o || {};
        if (o.fov) c.fov = Math.max(5, Math.min(150, +o.fov));
        if (o.target) c.target = v3(o.target);
        if (o.yaw != null) c.yaw = o.yaw * DEG;
        if (o.pitch != null) c.pitch = Math.max(-89.5 * DEG, Math.min(89.5 * DEG, o.pitch * DEG));
        if (o.distance != null) c.dist = Math.max(1e-4, +o.distance);
        if (o.position) {
          var dv = sub(v3(o.position), c.target), L = Math.hypot(dv[0], dv[1], dv[2]);
          if (L > 1e-9) {
            c.dist = L;
            c.pitch = Math.max(-89.5 * DEG, Math.min(89.5 * DEG, Math.asin(Math.max(-1, Math.min(1, -dv[1] / L)))));
            c.yaw = Math.atan2(dv[0], -dv[2]);
          }
        }
        self._moved();
      },
      view: function (name) {
        var v = { front: [0, 0], back: [180, 0], right: [90, 0], left: [-90, 0], top: [0, 89.5], bottom: [0, -89.5] }[name];
        if (!v) return;
        c.yaw = v[0] * DEG; c.pitch = v[1] * DEG;
        self._moved();
      },
      // world point → [x, y, depth] in canvas CSS px (null when behind the camera)
      project: function (p) {
        self._updateMatrices();
        var V = self._view, x = p[0], y = p[1], z = p[2];
        var Z = V[2] * x + V[6] * y + V[10] * z + V[14];
        if (Z <= 1e-6) return null;
        var X = V[0] * x + V[4] * y + V[8] * z + V[12], Y = V[1] * x + V[5] * y + V[9] * z + V[13];
        return [self.cssW / 2 + self.focalCss * X / Z, self.cssH / 2 + self.focalCss * Y / Z, Z];
      },
      // canvas CSS px → world ray
      unproject: function (sx, sy) {
        self._updateMatrices();
        var b = self._camBasis(), u = (sx - self.cssW / 2) / self.focalCss, v = (sy - self.cssH / 2) / self.focalCss;
        return { origin: b.pos, direction: norm([b.f[0] + b.r[0] * u + b.d[0] * v, b.f[1] + b.r[1] * u + b.d[1] * v, b.f[2] + b.r[2] * u + b.d[2] * v]) };
      }
    };
    return api;
  };

  /* ───────── rendering ───────── */
  P._requestRender = function () {
    if (!this._raf && !this._disposed) this._raf = requestAnimationFrame(this._frame);
  };
  P._renderFrame = function (t) {
    var t0 = performance.now();
    this._updateMatrices();
    if (this._linesDirty) this._rebuildLines();
    this._maybeSort();
    // while the camera moves, big scenes draw an even subset of the sorted splats
    var lim = +this.disp.motionLimit || 0, moving = (this._bench && this._bench.motion) || (this._lastMove && t0 - this._lastMove < 200);
    this.rs.stride = lim > 0 && moving && this.renderer.count > lim ? Math.ceil(this.renderer.count / lim) : 1;
    if (this.rs.stride > 1 && !this._bench) {
      var self = this;
      clearTimeout(this._fullTimer);
      this._fullTimer = setTimeout(function () { self._requestRender(); }, 230);
    }
    this.renderer.render(this.rs);
    var st = this._stats;
    if (this._bench) { this.renderer.gl.finish(); this._benchStep(t0); }
    st.frameMs = performance.now() - t0;
    st.frames++; st.fpsN++;
    if (t0 - st.fpsT0 > 1000) { st.fps = st.fpsN * 1000 / (t0 - st.fpsT0); st.fpsN = 0; st.fpsT0 = t0; }
  };
  P._maybeSort = function () {
    if (!this.n || this._sortBusy) return;
    var r = this._sortRow, l = this._lastSortRow;
    var same = !this._sortDirty && Math.abs(r[0] - l[0]) < 1e-5 && Math.abs(r[1] - l[1]) < 1e-5 && Math.abs(r[2] - l[2]) < 1e-5 && Math.abs(r[3] - l[3]) < 1e-5 * (1 + Math.abs(l[3]));
    if (same) return;
    var self = this, buf = this._sortBuf, ver = this._ver.data;
    this._sortBuf = null; this._sortDirty = false; this._sortBusy = true;
    l[0] = r[0]; l[1] = r[1]; l[2] = r[2]; l[3] = r[3];
    var msg = { row: [r[0], r[1], r[2], r[3]] };
    if (buf) msg.out = buf;
    this.wSort.call("sort", msg, buf ? [buf] : []).then(function (m) {
      self._sortBusy = false;
      if (self._disposed) return;
      self._sortBuf = m.out;
      if (ver === self._ver.data && self.n) {
        self.renderer.setOrder(new Uint32Array(m.out), m.count);
        self._stats.sortMs = m.ms;
        self._drawn = m.count;
      }
      if (self._onSorted) { var cb = self._onSorted; self._onSorted = null; cb(); }
      self._requestRender();
    }, function (err) { self._sortBusy = false; console.error("[splat-core] sort failed", err); });
  };
  // resolves after the next completed sort (used by load and tests)
  // Does not depend on requestAnimationFrame (hidden tabs/iframes get no rAF): the sort is
  // started directly, and a timer resolves anyway if the worker is slow.
  P._waitSort = function () {
    var self = this;
    this._sortDirty = true;
    return new Promise(function (res) {
      var done = false, finish = function () { if (!done) { done = true; res(); } };
      self._onSorted = finish;
      setTimeout(finish, 3000);
      self._updateMatrices();
      if (self._sortBusy) self._sortDirty = true; else self._maybeSort();
      self._requestRender();
    });
  };

  P._rebuildLines = function () {
    this._linesDirty = false;
    var sets = [], d = this.disp;
    if (this.n && d.showGrid) {
      var b = this._robustWorldBounds();
      var size = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) * 1.4 || 10, step = niceStep(size / 16), half = Math.ceil(size / 2 / step) * step;
      var cx = Math.round((b.min[0] + b.max[0]) / 2 / step) * step, cz = Math.round((b.min[2] + b.max[2]) / 2 / step) * step, gy = b.max[1];
      var v = [];
      for (var x = -half; x <= half + 1e-9; x += step) { v.push(cx + x, gy, cz - half, cx + x, gy, cz + half); v.push(cx - half, gy, cz + x, cx + half, gy, cz + x); }
      sets.push({ verts: new Float32Array(v), color: [0.55, 0.55, 0.55, 0.35] });
    }
    if (this.n && d.showBounds) {
      var lb = this._localBounds();
      sets.push({ verts: boxLines(lb.min, lb.max), color: [0.4, 0.75, 1, 0.9], local: true, late: true });
    }
    if (d.overlayBox && d.overlayBox.min && d.overlayBox.max) sets.push({ verts: boxLines(d.overlayBox.min, d.overlayBox.max), color: colorArr(d.overlayBox.color, [1, 0.6, 0.2, 1]), late: true });
    if (d.overlaySphere && d.overlaySphere.center) sets.push({ verts: sphereLines(d.overlaySphere.center, +d.overlaySphere.radius || 1), color: colorArr(d.overlaySphere.color, [1, 0.6, 0.2, 1]), late: true });
    this.renderer.setLines(sets);
  };
  function colorArr(c, def) { if (!c) return def; var o = parseColor(c); return [o[0], o[1], o[2], 1]; }
  function boxLines(a, b) {
    var c = [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]];
    var e = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7], v = new Float32Array(e.length * 3);
    for (var i = 0; i < e.length; i++) { v[i * 3] = c[e[i]][0]; v[i * 3 + 1] = c[e[i]][1]; v[i * 3 + 2] = c[e[i]][2]; }
    return v;
  }
  function sphereLines(c, r) {
    var S = 64, v = [];
    for (var ax = 0; ax < 3; ax++) for (var i = 0; i < S; i++) {
      var a0 = i / S * Math.PI * 2, a1 = (i + 1) / S * Math.PI * 2;
      [a0, a1].forEach(function (a) {
        var p = [0, 0, 0], u = Math.cos(a) * r, w = Math.sin(a) * r;
        p[(ax + 1) % 3] = u; p[(ax + 2) % 3] = w;
        v.push(c[0] + p[0], c[1] + p[1], c[2] + p[2]);
      });
    }
    return new Float32Array(v);
  }

  /* ───────── bounds caches ───────── */
  P._localBounds = function () {
    var k = "lb" + this._ver.data + "/" + this._ver.flags;
    if (this._cache.lbKey !== k) { this._cache.lb = this.D.computeBounds(this.d, this.flags, null, DEL); this._cache.lbKey = k; }
    return this._cache.lb;
  };
  P._worldBounds = function () {
    var k = "wb" + this._ver.data + "/" + this._ver.flags + "/" + Array.prototype.join.call(this.sceneM, ",");
    if (this._cache.wbKey !== k) { this._cache.wb = this.n ? this.D.computeBounds(this.d, this.flags, this.sceneM, DEL) : { min: [0, 0, 0], max: [0, 0, 0] }; this._cache.wbKey = k; }
    return this._cache.wb;
  };
  P._robustWorldBounds = function () {
    var k = "rb" + this._ver.data + "/" + this._ver.flags + "/" + Array.prototype.join.call(this.sceneM, ",");
    if (this._cache.rbKey !== k) { this._cache.rb = this.n ? this.D.robustBounds(this.d, this.flags, this.sceneM, 0.02, 0.98, VIS) : { min: [-1, -1, -1], max: [1, 1, 1] }; this._cache.rbKey = k; }
    return this._cache.rb;
  };
  P._selectionBounds = function () {
    var k = "sb" + this._ver.data + "/" + this._ver.sel + "/" + Array.prototype.join.call(this.sceneM, ",");
    if (this._cache.sbKey !== k) {
      var f = this.flags, pos = this.d ? this.d.pos : null, m = this.sceneM, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], c = 0;
      for (var i = 0; i < this.n; i++) {
        if ((f[i] & (SEL | VIS)) !== SEL) continue;
        var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
        var X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
        if (X < mn[0]) mn[0] = X; if (X > mx[0]) mx[0] = X; if (Y < mn[1]) mn[1] = Y; if (Y > mx[1]) mx[1] = Y; if (Z < mn[2]) mn[2] = Z; if (Z > mx[2]) mx[2] = Z;
        c++;
      }
      this._cache.sb = c ? { min: mn, max: mx, count: c } : null; this._cache.sbKey = k;
    }
    return this._cache.sb;
  };

  /* ───────── load ───────── */
  async function toArrayBuffer(source, onProgress) {
    if (source instanceof ArrayBuffer) return source.slice(0); // never detach the caller's buffer
    if (ArrayBuffer.isView(source)) return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    if (typeof Blob !== "undefined" && source instanceof Blob) {
      onProgress(0.1, "Reading file");
      return await source.arrayBuffer();
    }
    if (typeof source === "string") {
      var res = await fetch(source);
      if (!res.ok) throw new Error("Could not load " + source + " (HTTP " + res.status + ")");
      var total = +res.headers.get("Content-Length") || 0;
      if (!res.body || !total) return await res.arrayBuffer();
      var reader = res.body.getReader(), out = new Uint8Array(total), got = 0;
      for (;;) {
        var r = await reader.read();
        if (r.done) break;
        if (got + r.value.length > out.length) { var bigger = new Uint8Array(Math.max(out.length * 2, got + r.value.length)); bigger.set(out.subarray(0, got)); out = bigger; }
        out.set(r.value, got); got += r.value.length;
        onProgress(0.4 * got / total, "Downloading");
      }
      return got === out.length ? out.buffer : out.buffer.slice(0, got);
    }
    throw new Error("Unsupported source (use a URL, File, Blob or ArrayBuffer)");
  }

  P.load = function (source, opts) {
    var self = this, D = this.D;
    opts = opts || {};
    return this._enqueue(async function () {
      var t0 = performance.now();
      var prog = function (frac, label) { self._emit("progress", { frac: frac, label: label }); };
      prog(0, "Loading");
      var name = opts.name || (source && source.name) || (typeof source === "string" ? decodeURIComponent(source.split(/[?#]/)[0].split("/").pop()) : "splat");
      var buf = await toArrayBuffer(source, prog);
      prog(0.4, "Parsing");
      var r = await self.wSel.call("load", { buffer: buf, name: name }, [buf], function (m) { prog(0.4 + 0.5 * m.frac, m.label); });
      buf = null;
      prog(0.92, "Uploading to GPU");
      self.name = name;
      self.n = r.n;
      self.d = { n: r.n, pos: r.pos, scl: r.scl, rot: r.rot, col: r.col };
      self.format = r.format;
      self.flagsFull = new Uint8Array(D.TEX_W * r.texH);
      self.flags = self.flagsFull.subarray(0, r.n);
      self.mark = new Uint8Array(r.n);
      self.counts = { sel: 0, hid: 0, del: 0 };
      self.sceneM = D.mat4Identity(); self.sceneInv = D.mat4Identity(); self.scenePivot = [0, 0, 0];
      self.rs.selPreview = false; self.rs.colPreview = false;
      self.renderer.setData(r.n, r.texA, r.texB, r.texH, self.flagsFull);
      self._texH = r.texH;
      self._ver.data++; self._ver.flags++; self._ver.sel++;
      self._cache = {};
      self._spacing = null;
      self._clearHistory();
      self._sortBuf = null;
      await self.wSort.call("setData", { n: r.n, pos: r.pos.slice(), flags: new Uint8Array(r.n) });
      self._linesDirty = true;
      self.camera.view("front");
      self.cam.pitch = 10 * DEG;
      self.camera.frame("all");
      self._updateMatrices();
      await self._waitSort();
      self._stats.loadMs = performance.now() - t0;
      prog(1, "Ready");
      self._emit("loaded", { count: r.n, name: name, format: r.format, ms: self._stats.loadMs });
      self._emitHistory();
      self._emit("selection", { selected: 0 });
      return self.info();
    });
  };

  P.info = function () {
    var c = this.counts, b = this._worldBounds();
    return { name: this.name, count: this.n, total: this.n, kept: this.n - c.del, visible: this.n - c.del - c.hid, selected: c.sel, hidden: c.hid, deleted: c.del, bounds: { min: b.min.slice(), max: b.max.slice() }, format: this.format || null };
  };
  P.stats = function () {
    var s = this._stats;
    return { fps: s.fps, frameMs: s.frameMs, sortMs: s.sortMs, selectMs: s.selectMs, loadMs: s.loadMs, drawn: this._drawn || 0, splats: this.n, historyBytes: this.hist.bytes };
  };

  /* ───────── flags plumbing ───────── */
  // Apply an XOR diff to flags, keep counters, upload the touched rows, tell the sort worker.
  P._applyFlagsDiff = function (diff) {
    var idx = diff.idx, x = diff.xor, f = this.flags, c = this.counts, n = idx.length;
    if (!n) return;
    var uni = typeof x === "number", anyVis = 0, mn = Infinity, mx = -1;
    for (var k = 0; k < n; k++) {
      var i = idx[k], xo = uni ? x : x[k], o = f[i], v = o ^ xo;
      f[i] = v;
      if (xo & SEL) c.sel += (v & SEL) ? 1 : -1;
      if (xo & HID) c.hid += (v & HID) ? 1 : -1;
      if (xo & DEL) c.del += (v & DEL) ? 1 : -1;
      anyVis |= xo;
      if (i < mn) mn = i; if (i > mx) mx = i;
    }
    this.renderer.updateFlags(this.flagsFull, mn >> 11, (mx >> 11) + 1);
    this._ver.sel++;
    if (anyVis & VIS) {
      this._ver.flags++;
      this._linesDirty = true;
      this.wSort.call("setFlags", { flags: this.flags.slice() });
      this._sortDirty = true;
    }
    this._requestRender();
    return anyVis;
  };
  P._record = function (op) {
    var h = this.hist;
    op.bytes = op.bytes || 64;
    if (h.group) { h.group.ops.push(op); h.group.bytes += op.bytes; return; }
    this._pushEntry({ label: op.label || op.type, ops: [op], bytes: op.bytes });
  };
  P._pushEntry = function (e) {
    var h = this.hist;
    h.undo.push(e); h.bytes += e.bytes;
    h.redo.forEach(function (r) { h.bytes -= r.bytes; });
    h.redo = [];
    while (h.bytes > h.limit && h.undo.length > 1) h.bytes -= h.undo.shift().bytes;
    this._emitHistory();
  };
  P._emitHistory = function () { this._emit("history", { canUndo: this.hist.undo.length > 0, canRedo: this.hist.redo.length > 0 }); };
  P._clearHistory = function () { this.hist.undo = []; this.hist.redo = []; this.hist.group = null; this.hist.depth = 0; this.hist.bytes = 0; };
  // Flags edit through a diff, recorded for undo.
  P._flagsEdit = function (diff, label) {
    if (!diff.idx.length) return 0;
    var vis = this._applyFlagsDiff(diff);
    this._record({ type: "flags", diff: diff, label: label, bytes: this.D.diffBytes(diff) });
    if (vis & SEL) this._emit("selection", { selected: this.counts.sel });
    if (vis & VIS) this._emit("change", {});
    return diff.idx.length;
  };
  P._selectedIdx = function () {
    var out = new Uint32Array(this.counts.sel), f = this.flags, j = 0;
    for (var i = 0; i < this.n && j < out.length; i++) if (f[i] & SEL) out[j++] = i;
    return j === out.length ? out : out.subarray(0, j);
  };
  P._applyHits = function (hits, mode, label) {
    var diff = this.D.selectionDiff(this.flags, hits, mode || "set", this.mark);
    this._flagsEdit(diff, label);
    return { selected: this.counts.sel, changed: diff.idx.length };
  };
  P._screenMsg = function (o) {
    this._updateMatrices();
    o.view = new Float32Array(this.rs.viewLocal);
    o.fx = o.fy = this.focalCss; o.cx = this.cssW / 2; o.cy = this.cssH / 2;
    o.camKey = this._camKey();
    return o;
  };
  P._query = async function (msg) {
    var t0 = performance.now();
    var r = await this.wSel.call("select", msg);
    this._stats.selectMs = performance.now() - t0;
    return r.hits;
  };

  /* ───────── selection API ───────── */
  P._makeSelect = function () {
    var self = this, D = this.D;
    function q(label, mode, build) {
      return self._enqueue(async function () {
        if (!self.n) return { selected: 0 };
        var t0 = performance.now();
        var hits = await build();
        if (!hits) return { selected: self.counts.sel };
        var r = self._applyHits(hits, mode, label);
        self._stats.selectMs = performance.now() - t0;
        return r;
      });
    }
    return {
      rect: function (x0, y0, x1, y1, mode) { return q("Select rectangle", mode, function () { return self._query(self._screenMsg({ shape: "rect", x0: x0, y0: y0, x1: x1, y1: y1 })); }); },
      lasso: function (points, mode) { return q("Select lasso", mode, function () { return self._query(self._screenMsg({ shape: "lasso", points: (points || []).map(function (p) { return [+p[0], +p[1]]; }) })); }); },
      brush: function (x, y, r, mode) { return q("Brush select", mode || "add", function () { return self._query(self._screenMsg({ shape: "brush", x: x, y: y, r: r })); }); },
      sphere: function (center, radius, mode) { return q("Select sphere", mode, function () { return self._query({ shape: "sphere", model: new Float32Array(self.sceneM), center: v3(center), radius: +radius }); }); },
      box: function (min, max, mode) { return q("Select box", mode, function () { return self._query({ shape: "box", model: new Float32Array(self.sceneM), min: v3(min), max: v3(max) }); }); },
      byColor: function (x, y, tolerance, mode) {
        var seed = self.n ? self._pickIndex(x, y) : -1; // pick now: the camera may move before the queue runs
        return q("Select by colour", mode, function () {
          if (seed < 0) return null;
          var cell = self._typicalSpacing() * 3;
          return self._query({ shape: "color", seed: seed, tol: tolerance == null ? 0.1 : +tolerance, cell: cell, flags: self.flags.slice() });
        });
      },
      byOpacity: function (maxAlpha, mode) {
        return q("Select faint splats", mode, function () {
          var lim = Math.round(Math.max(0, Math.min(1, maxAlpha == null ? 0.1 : +maxAlpha)) * 255), col = self.d.col, f = self.flags, cnt = 0, i;
          for (i = 0; i < self.n; i++) if (!(f[i] & VIS) && col[4 * i + 3] <= lim) cnt++;
          var hits = new Uint32Array(cnt), j = 0;
          for (i = 0; i < self.n; i++) if (!(f[i] & VIS) && col[4 * i + 3] <= lim) hits[j++] = i;
          return hits;
        });
      },
      all: function () { return self._enqueue(function () { return self._flagsEditAll(function (o) { return (o & VIS) ? o : (o | SEL); }, "Select all"); }); },
      none: function () { return self._enqueue(function () { return self._flagsEditAll(function (o) { return o & ~SEL; }, "Select none"); }); },
      invert: function () { return self._enqueue(function () { return self._flagsEditAll(function (o) { return (o & VIS) ? (o & ~SEL) : (o ^ SEL); }, "Invert selection"); }); },
      count: function () { return self.counts.sel; }
    };
  };
  P._flagsEditAll = function (fn, label) {
    if (!this.n) return { selected: 0 };
    var diff = this.D.makeDiff(this.flags, null, fn);
    this._flagsEdit(diff, label);
    return { selected: this.counts.sel, changed: diff.idx.length };
  };
  P._typicalSpacing = function () {
    if (this._spacing == null) this._spacing = this.D.typicalSpacing(this.d, this.flags) || 0.01;
    return this._spacing;
  };
  P._sceneScale = function () {
    var m = this.sceneM;
    var det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
    return Math.cbrt(Math.abs(det)) || 1;
  };

  /* ───────── picking ───────── */
  P._pickIndex = function (x, y) {
    if (!this.n) return -1;
    this._updateMatrices();
    var pr = this.canvas.width / Math.max(1, this.cssW);
    return this.renderer.pick(this.rs, x * pr, y * pr, Math.round(3 * pr));
  };
  P.pick = function (x, y) {
    var i = this._pickIndex(x, y);
    if (i < 0 || i >= this.n) return null;
    var p = this.d.pos;
    return { index: i, position: this.D.transformPoint(this.sceneM, [p[3 * i], p[3 * i + 1], p[3 * i + 2]]) };
  };
  P.gizmoAnchor = function () {
    var b = this.counts.sel ? this._selectionBounds() : null;
    if (!b) b = this._worldBounds();
    return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  };

  /* ───────── data edits ───────── */
  // Re-pack and upload GPU rows covering splats idx (or all), tell workers about new positions/colours.
  P._dataChanged = function (idx, what) {
    var D = this.D, n = this.n, mn = 0, mx = n - 1;
    if (idx) {
      mn = Infinity; mx = -1;
      for (var k = 0; k < idx.length; k++) { var i = idx[k]; if (i < mn) mn = i; if (i > mx) mx = i; }
      if (mx < 0) return;
    }
    var r0 = mn >> 11, r1 = (mx >> 11) + 1, i0 = r0 * D.TEX_W, i1 = Math.min(n, r1 * D.TEX_W);
    var A = new Float32Array((r1 - r0) * D.TEX_W * 4), B = new Uint32Array((r1 - r0) * D.TEX_W * 4);
    D.packRange(this.d, i0, i1, A, B);
    this.renderer.updateRows(r0, r1 - r0, A, B);
    if (what !== "color") {
      this._ver.data++;
      this.wSort.call("setData", { n: n, pos: this.d.pos.slice() });
      this.wSel.call("setData", { n: n, pos: this.d.pos.slice() });
      this._sortDirty = true; this._linesDirty = true; this._spacing = null;
    } else {
      this.wSel.call("setData", { n: n, col: this.d.col.slice() });
    }
    this._requestRender();
  };
  P._setScene = function (m) {
    this.sceneM = new Float32Array(m);
    this.sceneInv = this.D.mat4Invert(this.sceneM);
    this._sortDirty = true; this._linesDirty = true;
    this._requestRender();
  };
  P._sceneOp = function (to, label, pivot) {
    var from = new Float32Array(this.sceneM), h = this.hist;
    this._setScene(to);
    if (pivot) this.scenePivot = v3(pivot);
    // merge consecutive scene changes inside one history group (gizmo drags)
    var last = h.group && h.group.ops[h.group.ops.length - 1];
    if (last && last.type === "scene") last.to = new Float32Array(to);
    else this._record({ type: "scene", from: from, to: new Float32Array(to), label: label, bytes: 160 });
    this._emit("change", {});
  };

  P._makeEdit = function () {
    var self = this, D = this.D;
    function flagsOp(label, fn) { return self._enqueue(function () { return self._flagsEditAll(fn, label); }); }
    return {
      deleteSelected: function () { return flagsOp("Delete", function (o) { return (o & SEL) && !(o & VIS) ? DEL : o; }); },
      hideSelected: function () { return flagsOp("Hide", function (o) { return (o & SEL) && !(o & VIS) ? HID : o; }); },
      unhideAll: function () { return flagsOp("Unhide all", function (o) { return (o & HID) ? (o & ~HID) : o; }); },
      separate: function () { return flagsOp("Keep selection", function (o) { return (o & DEL) || (o & SEL) ? o : DEL; }); },
      cropToBox: function (min, max) {
        return self._enqueue(async function () {
          if (!self.n) return { deleted: 0 };
          var hits = await self._query({ shape: "box", model: new Float32Array(self.sceneM), min: v3(min), max: v3(max) });
          var mark = self.mark;
          for (var k = 0; k < hits.length; k++) mark[hits[k]] = 1;
          var diff = D.makeDiff(self.flags, null, function (o, i) { return (o & DEL) || mark[i] ? o : DEL; });
          for (var k2 = 0; k2 < hits.length; k2++) mark[hits[k2]] = 0;
          self._flagsEdit(diff, "Crop to box");
          return { deleted: diff.idx.length };
        });
      },
      removeFloaters: function (o) {
        o = o || {};
        return self._enqueue(async function () {
          if (!self.n) return { selected: 0, found: 0 };
          var radius = o.radius ? +o.radius / self._sceneScale() : self._typicalSpacing() * 4;
          var minN = o.minNeighbors == null ? 8 : +o.minNeighbors;
          var t0 = performance.now();
          var hits = await self._query({ shape: "floaters", radius: radius, minNeighbors: minN, flags: self.flags.slice() });
          var r = self._applyHits(hits, o.mode || "set", "Find floaters");
          self._stats.selectMs = performance.now() - t0;
          r.found = hits.length; r.radius = radius * self._sceneScale();
          return r;
        });
      },
      transformSelected: function (mat) {
        var m = new Float32Array(mat);
        return self._enqueue(function () {
          if (!self.n) return;
          if (!self.counts.sel) { self._sceneOp(D.mat4Mul(m, self.sceneM), "Transform"); return; }
          var L = D.mat4Mul(self.sceneInv, D.mat4Mul(m, self.sceneM)), Linv = D.mat4Invert(L), idx = self._selectedIdx();
          D.applyTransform(self.d, idx, L);
          self._record({ type: "xform", idx: idx, m: L, inv: Linv, label: "Transform selection", bytes: idx.byteLength + 160 });
          self._dataChanged(idx);
          self.rs.selPreview = false;
          self._emit("change", {});
        });
      },
      previewTransform: function (mat) {
        if (!mat) self.rs.selPreview = false;
        else { var m = new Float32Array(mat); self.rs.selXform.set(D.mat4Mul(self.sceneInv, D.mat4Mul(m, self.sceneM))); self.rs.selPreview = true; }
        self._requestRender();
      },
      setSceneTransform: function (t) {
        t = t || {};
        var cur = self.edit.getSceneTransform();
        var pos = t.position ? v3(t.position) : cur.position, rot = t.rotation ? v3(t.rotation) : cur.rotation;
        var scl = t.scale == null ? cur.scale : (typeof t.scale === "number" ? [t.scale, t.scale, t.scale] : v3(t.scale));
        var piv = t.pivot ? v3(t.pivot) : self.scenePivot;
        var m = D.mat4FromTRS(pos, rot, scl, piv);
        return self._enqueue(function () { if (self.n) self._sceneOp(m, "Scene transform", piv); });
      },
      getSceneTransform: function () {
        // decompose with respect to the stored pivot: M = T·P·R·S·P⁻¹ → position = t
        var m = self.sceneM, dc = D.mat4Decompose(m), p = self.scenePivot;
        var Ap = [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
        return { position: [m[12] - p[0] + Ap[0], m[13] - p[1] + Ap[1], m[14] - p[2] + Ap[2]], rotation: dc.rotation, scale: dc.scale, pivot: p.slice(), matrix: Array.from(m) };
      },
      adjustColor: function (params, o) {
        o = o || {};
        var cm = D.colorMatrix(params);
        return self._enqueue(function () {
          if (!self.n) return { changed: 0 };
          var idx = o.selectedOnly ? self._selectedIdx() : null, k, col = self.d.col;
          if (o.selectedOnly && !idx.length) return { changed: 0 };
          var cnt = idx ? idx.length : self.n, before = new Uint8Array(cnt * 4);
          for (k = 0; k < cnt; k++) { var i = idx ? idx[k] : k; before[4 * k] = col[4 * i]; before[4 * k + 1] = col[4 * i + 1]; before[4 * k + 2] = col[4 * i + 2]; before[4 * k + 3] = col[4 * i + 3]; }
          D.applyColor(col, idx, self.n, cm);
          var after = new Uint8Array(cnt * 4);
          for (k = 0; k < cnt; k++) { var j = idx ? idx[k] : k; after[4 * k] = col[4 * j]; after[4 * k + 1] = col[4 * j + 1]; after[4 * k + 2] = col[4 * j + 2]; after[4 * k + 3] = col[4 * j + 3]; }
          self._record({ type: "color", idx: idx, before: before, after: after, label: "Colour", bytes: (idx ? idx.byteLength : 0) + before.byteLength * 2 });
          self.rs.colPreview = false;
          self._dataChanged(idx, "color");
          self._emit("change", {});
          return { changed: cnt };
        });
      },
      previewColor: function (params, o) {
        var rs = self.rs;
        if (!params) rs.colPreview = false;
        else {
          var cm = D.colorMatrix(params);
          rs.colMat.set(cm.m); rs.colOff.set(cm.off); rs.colAlpha = cm.alpha;
          rs.colSelOnly = !!(o && o.selectedOnly); rs.colPreview = true;
        }
        self._requestRender();
      }
    };
  };

  /* ───────── history ───────── */
  P._applyOp = function (op, undo) {
    var D = this.D;
    switch (op.type) {
      case "flags": {
        var vis = this._applyFlagsDiff(op.diff);
        if (vis & SEL) this._emit("selection", { selected: this.counts.sel });
        if (vis & VIS) this._emit("change", {});
        break;
      }
      case "xform":
        D.applyTransform(this.d, op.idx, undo ? op.inv : op.m);
        this._dataChanged(op.idx);
        this._emit("change", {});
        break;
      case "scene":
        this._setScene(undo ? op.from : op.to);
        this._emit("change", {});
        break;
      case "color": {
        var src = undo ? op.before : op.after, col = this.d.col, idx = op.idx, cnt = idx ? idx.length : this.n;
        for (var k = 0; k < cnt; k++) { var i = idx ? idx[k] : k; col[4 * i] = src[4 * k]; col[4 * i + 1] = src[4 * k + 1]; col[4 * i + 2] = src[4 * k + 2]; col[4 * i + 3] = src[4 * k + 3]; }
        this._dataChanged(idx, "color");
        this._emit("change", {});
        break;
      }
    }
  };
  P._makeHistory = function () {
    var self = this, h = this.hist;
    return {
      undo: function () {
        return self._enqueue(function () {
          var e = h.undo.pop();
          if (!e) return false;
          for (var i = e.ops.length - 1; i >= 0; i--) self._applyOp(e.ops[i], true);
          h.redo.push(e);
          self._emitHistory();
          return e.label;
        });
      },
      redo: function () {
        return self._enqueue(function () {
          var e = h.redo.pop();
          if (!e) return false;
          for (var i = 0; i < e.ops.length; i++) self._applyOp(e.ops[i], false);
          h.undo.push(e);
          self._emitHistory();
          return e.label;
        });
      },
      canUndo: function () { return h.undo.length > 0; },
      canRedo: function () { return h.redo.length > 0; },
      begin: function (label) {
        return self._enqueue(function () {
          if (h.depth++ === 0) h.group = { label: label || "Edit", ops: [], bytes: 0 };
        });
      },
      end: function () {
        return self._enqueue(function () {
          if (h.depth === 0) return;
          if (--h.depth === 0) {
            var g = h.group;
            h.group = null;
            if (g && g.ops.length) self._pushEntry(g);
          }
        });
      },
      clear: function () { return self._enqueue(function () { self._clearHistory(); self._emitHistory(); }); },
      size: function () { return { undo: h.undo.length, redo: h.redo.length, bytes: h.bytes }; },
      labels: function () { return { undo: h.undo.map(function (e) { return e.label; }), redo: h.redo.map(function (e) { return e.label; }) }; }
    };
  };

  /* ───────── export ───────── */
  P.export = function (format) {
    var self = this, D = this.D;
    format = String(format || "splat").toLowerCase();
    return this._enqueue(function () {
      if (!self.n) throw new Error("Nothing to export");
      self._emit("progress", { frac: 0.1, label: "Exporting " + format });
      var e = D.exportData(self.d, self.flags, self.sceneM);
      var buf = format === "ply" ? D.encodePly(e) : D.encodeSplat(e);
      self._emit("progress", { frac: 1, label: "Exported" });
      var blob = new Blob([buf], { type: format === "ply" ? "application/x-ply" : "application/octet-stream" });
      blob.splatCount = e.n;
      return blob;
    });
  };

  /* ───────── benchmark (dev/test) ─────────
     Orbits the camera continuously for `frames` frames; reports frame interval (rAF),
     GPU-inclusive frame time (gl.finish) and sort times. */
  P.benchmark = function (opts) {
    var self = this;
    opts = opts || {};
    return new Promise(function (resolve) {
      self._bench = { motion: opts.motion !== false, frames: opts.frames || 120, step: opts.step == null ? 4 : opts.step, times: [], work: [], sorts: [], last: 0, sortN: 0, resolve: resolve };
      self._requestRender();
    });
  };
  P._benchStep = function (t0) {
    var b = this._bench, now = performance.now();
    if (b.last) b.times.push(t0 - b.last);
    b.last = t0;
    b.work.push(now - t0);
    if (this._stats.sortMs && b.sortN !== this._stats.frames) b.sorts.push(this._stats.sortMs);
    this.cam.yaw += b.step * DEG / 4;
    if (b.times.length >= b.frames) {
      this._bench = null;
      var avg = function (a) { return a.reduce(function (s, v) { return s + v; }, 0) / Math.max(1, a.length); };
      var sorted = b.times.slice().sort(function (x, y) { return x - y; });
      b.resolve({ frames: b.times.length, avgIntervalMs: avg(b.times), fps: 1000 / avg(b.times), p95IntervalMs: sorted[Math.floor(sorted.length * 0.95)], avgFrameWorkMs: avg(b.work), lastSortMs: this._stats.sortMs, drawn: this._drawn, stride: this.rs.stride, width: this.rs.width, height: this.rs.height });
      return;
    }
    this._requestRender();
  };

  P.dispose = function () {
    if (this._disposed) return;
    this._disposed = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this.canvas.removeEventListener("webglcontextlost", this._onLost);
    this.wSel.terminate(); this.wSort.terminate();
    this.renderer.dispose();
    this.d = null; this._listeners = {};
  };

  window.SplatCore = {
    version: "1.0.0",
    ready: ready,
    create: function (canvas, opts) {
      return ready.then(function () {
        if (!canvas || !canvas.getContext) throw new Error("SplatCore.create needs a <canvas>");
        return new Editor(canvas, opts || {});
      });
    }
  };
})();
