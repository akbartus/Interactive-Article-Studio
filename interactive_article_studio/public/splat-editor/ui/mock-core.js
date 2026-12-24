/* Splat editor UI — MOCK core (only used with ?mock=1).
   Implements the window.SplatCore API from API.md with a Canvas2D point renderer,
   so the UI can be developed and tested without agent A's real core.
   Reads .splat (32-byte records) and makes "mock:demo" fake points.
   Exposes window.SplatCoreMock. Owner: agent B (UI). */
(function () {
  "use strict";
  var M = window.SEMath;

  function Emitter() { this._h = {}; }
  Emitter.prototype.on = function (n, f) { (this._h[n] = this._h[n] || []).push(f); };
  Emitter.prototype.off = function (n, f) { var a = this._h[n]; if (a) { var i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } };
  Emitter.prototype.emit = function (n, d) { (this._h[n] || []).slice().forEach(function (f) { try { f(d || {}); } catch (e) { console.error(e); } }); };

  var SEL = 1, HID = 2, DEL = 4;

  function Mock(canvas, opts) {
    Emitter.call(this);
    var self = this;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.bg = (opts && opts.background) || "#1b1a17";
    this.n = 0; this.pos = new Float32Array(0); this.col = new Uint8Array(0); this.scl = new Float32Array(0);
    this.rot = new Uint8Array(0); this.flags = new Uint8Array(0);
    this.name = "";
    this.sceneT = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 };
    this.extra = M.ident();
    this.disp = { mode: "splats", splatScale: 1, showSelection: true, showBounds: false, showGrid: true };
    this.cam = { target: [0, 0, 0], dist: 6, yaw: 0.6, pitch: 0.35, fov: 60 };
    this.undoStack = []; this.redoStack = []; this.group = null; this.groupDepth = 0;
    this._dirtyDraw = true;
    this._updM();

    var ro = new ResizeObserver(function () { self._resize(); });
    ro.observe(canvas);
    this._ro = ro;
    this._resize();
    var loop = function () {
      if (self._disposed) return;
      if (self._dirtyDraw) { self._dirtyDraw = false; self._draw(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    // --- camera
    this.camera = {
      orbit: function (dx, dy) { self.cam.yaw -= dx * 0.006; self.cam.pitch = Math.max(-1.55, Math.min(1.55, self.cam.pitch + dy * 0.006)); self._req(); },
      pan: function (dx, dy) {
        var P = self._proj(); var w = P.wpp(self.cam.dist);
        self.cam.target = M.add(self.cam.target, M.add(M.scale(P.right, -dx * w), M.scale(P.up, dy * w))); self._req();
      },
      dolly: function (d) { self.cam.dist = Math.max(0.05, Math.min(5000, self.cam.dist * Math.exp(d * 0.0015))); self._req(); },
      frame: function (which) {
        var b = self._bounds(which === "selection" ? SEL : 0);
        if (!b) return;
        var c = M.scale(M.add(b.min, b.max), 0.5), r = M.len(M.sub(b.max, b.min)) / 2 || 1;
        self.cam.target = c; self.cam.dist = r / Math.tan(self.cam.fov * Math.PI / 360) * 1.05; self._req();
      },
      get: function () { return { position: self._camPos(), target: self.cam.target.slice(), fov: self.cam.fov, up: [0, 1, 0] }; },
      set: function (o) {
        if (o.fov) self.cam.fov = o.fov;
        if (o.target) self.cam.target = o.target.slice();
        if (o.position) {
          var v = M.sub(o.position, self.cam.target), d = M.len(v) || 1;
          self.cam.dist = d; self.cam.pitch = Math.asin(v[1] / d); self.cam.yaw = Math.atan2(v[0], v[2]);
        }
        self._req();
      },
      view: function (name) {
        var V = { front: [0, 0], back: [Math.PI, 0], left: [-Math.PI / 2, 0], right: [Math.PI / 2, 0], top: [0, 1.5607], bottom: [0, -1.5607] }[name];
        if (V) { self.cam.yaw = V[0]; self.cam.pitch = V[1]; self._req(); }
      },
    };

    // --- selection
    var sel = function (label, test, mode) {
      self._commit(label, function () {
        var f = self.flags, n = self.n;
        for (var i = 0; i < n; i++) {
          if (f[i] & (HID | DEL)) continue;
          var inside = test(i);
          if (mode === "add") { if (inside) f[i] |= SEL; }
          else if (mode === "subtract") { if (inside) f[i] &= ~SEL; }
          else { if (inside) f[i] |= SEL; else f[i] &= ~SEL; }
        }
      }, { sel: true });
    };
    this.select = {
      rect: function (x0, y0, x1, y1, mode) {
        var a = Math.min(x0, x1), b = Math.max(x0, x1), c = Math.min(y0, y1), d = Math.max(y0, y1);
        var P = self._proj(), out = [0, 0, 0];
        sel("Rectangle select", function (i) { return P.projI(i, out) && out[0] >= a && out[0] <= b && out[1] >= c && out[1] <= d; }, mode);
      },
      lasso: function (pts, mode) {
        var P = self._proj(), out = [0, 0, 0];
        sel("Lasso select", function (i) { return P.projI(i, out) && inPoly(out[0], out[1], pts); }, mode);
      },
      brush: function (x, y, r, mode) {
        var P = self._proj(), out = [0, 0, 0], r2 = r * r;
        sel("Brush select", function (i) { if (!P.projI(i, out)) return false; var dx = out[0] - x, dy = out[1] - y; return dx * dx + dy * dy <= r2; }, mode === "set" ? "set" : mode);
      },
      sphere: function (c, r, mode) {
        var r2 = r * r, w = [0, 0, 0];
        sel("Sphere select", function (i) { self._world(i, w); var dx = w[0] - c[0], dy = w[1] - c[1], dz = w[2] - c[2]; return dx * dx + dy * dy + dz * dz <= r2; }, mode);
      },
      box: function (mn, mx, mode) {
        var w = [0, 0, 0];
        sel("Box select", function (i) { self._world(i, w); return w[0] >= mn[0] && w[0] <= mx[0] && w[1] >= mn[1] && w[1] <= mx[1] && w[2] >= mn[2] && w[2] <= mx[2]; }, mode);
      },
      byColor: function (x, y, tol, mode) {
        var p = self.pick(x, y); if (!p) return;
        var c = self.col, k = p.index * 4, t = (tol == null ? 0.15 : tol) * 255 * 1.7;
        sel("Select by colour", function (i) { var dr = c[i * 4] - c[k], dg = c[i * 4 + 1] - c[k + 1], db = c[i * 4 + 2] - c[k + 2]; return Math.sqrt(dr * dr + dg * dg + db * db) <= t; }, mode);
      },
      byOpacity: function (maxA, mode) { var c = self.col; sel("Select faint splats", function (i) { return c[i * 4 + 3] / 255 <= maxA; }, mode); },
      all: function () { sel("Select all", function () { return true; }, "set"); },
      none: function () { sel("Select none", function () { return false; }, "set"); },
      invert: function () { var f = self.flags; sel("Invert selection", function (i) { return !(f[i] & SEL); }, "set"); },
    };

    // --- edits
    var flagEdit = function (label, fn) { self._commit(label, function () { var f = self.flags; for (var i = 0; i < self.n; i++) fn(f, i); }, { sel: true }); };
    this.edit = {
      deleteSelected: function () { flagEdit("Delete", function (f, i) { if (f[i] & SEL) f[i] = (f[i] & ~SEL) | DEL; }); },
      hideSelected: function () { flagEdit("Hide", function (f, i) { if (f[i] & SEL) f[i] = (f[i] & ~SEL) | HID; }); },
      unhideAll: function () { flagEdit("Unhide all", function (f, i) { f[i] &= ~HID; }); },
      separate: function () { flagEdit("Keep selection", function (f, i) { if (!(f[i] & SEL)) f[i] |= DEL; }); },
      cropToBox: function (mn, mx) {
        var w = [0, 0, 0];
        flagEdit("Crop to box", function (f, i) { self._world(i, w); if (!(w[0] >= mn[0] && w[0] <= mx[0] && w[1] >= mn[1] && w[1] <= mx[1] && w[2] >= mn[2] && w[2] <= mx[2])) f[i] = (f[i] & ~SEL) | DEL; });
      },
      transformSelected: function (m) {
        var any = self._count(SEL) > 0;
        self._commit("Transform", function () {
          if (!any) { self.extra = M.mul(m, self.extra); self._updM(); return; }
          var W = self.Mw, Wi = M.invert(W), T = M.mul(Wi, M.mul(m, W)), p = self.pos;
          for (var i = 0; i < self.n; i++) if (self.flags[i] & SEL) {
            var q = M.apply(T, [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]); p[i * 3] = q[0]; p[i * 3 + 1] = q[1]; p[i * 3 + 2] = q[2];
          }
        }, { pos: any });
      },
      setSceneTransform: function (t) {
        self._commit("Move / rotate / scale", function () {
          self.sceneT = { position: (t.position || self.sceneT.position).slice(), rotation: (t.rotation || self.sceneT.rotation).slice(), scale: t.scale == null ? self.sceneT.scale : t.scale };
          self._updM();
        });
      },
      getSceneTransform: function () { return JSON.parse(JSON.stringify(self.sceneT)); },
      adjustColor: function (a, o) {
        var only = o && o.selectedOnly;
        self._commit("Colour", function () {
          var c = self.col, b = (a.brightness || 0) * 255, ct = 1 + (a.contrast || 0), st = 1 + (a.saturation || 0), op = a.opacity == null ? 1 : a.opacity;
          for (var i = 0; i < self.n; i++) {
            if (only && !(self.flags[i] & SEL)) continue;
            var r = c[i * 4], g = c[i * 4 + 1], bl = c[i * 4 + 2], l = 0.3 * r + 0.59 * g + 0.11 * bl;
            r = l + (r - l) * st; g = l + (g - l) * st; bl = l + (bl - l) * st;
            r = (r - 128) * ct + 128 + b; g = (g - 128) * ct + 128 + b; bl = (bl - 128) * ct + 128 + b;
            c[i * 4] = clamp255(r); c[i * 4 + 1] = clamp255(g); c[i * 4 + 2] = clamp255(bl); c[i * 4 + 3] = clamp255(c[i * 4 + 3] * op);
          }
        }, { col: true });
      },
      removeFloaters: function (o) {
        o = o || {};
        var b = self._bounds(0); if (!b) return;
        var rad = o.radius || M.len(M.sub(b.max, b.min)) * 0.01, minN = o.minNeighbors || 6;
        var map = new Map(), w = [0, 0, 0], keys = new Int32Array(self.n), i;
        for (i = 0; i < self.n; i++) {
          if (self.flags[i] & (HID | DEL)) { keys[i] = 0; continue; }
          self._world(i, w);
          var k = (Math.floor(w[0] / rad) * 73856093) ^ (Math.floor(w[1] / rad) * 19349663) ^ (Math.floor(w[2] / rad) * 83492791);
          keys[i] = k; map.set(k, (map.get(k) || 0) + 1);
        }
        self._commit("Find floaters", function () {
          for (var j = 0; j < self.n; j++) {
            if (self.flags[j] & (HID | DEL)) continue;
            if (map.get(keys[j]) < minN) self.flags[j] |= SEL; else self.flags[j] &= ~SEL;
          }
        }, { sel: true });
      },
    };

    this.history = {
      undo: function () { var e = self.undoStack.pop(); if (!e) return; self._restore(e.before); self.redoStack.push(e); self._afterHist(); },
      redo: function () { var e = self.redoStack.pop(); if (!e) return; self._restore(e.after); self.undoStack.push(e); self._afterHist(); },
      canUndo: function () { return self.undoStack.length > 0; },
      canRedo: function () { return self.redoStack.length > 0; },
      begin: function (label) { if (self.groupDepth++ === 0) self.group = { label: label, before: self._snap({ pos: true, col: true }) }; },
      end: function () {
        if (self.groupDepth === 0) return;
        if (--self.groupDepth === 0) { var g = self.group; self.group = null; g.after = self._snap({ pos: true, col: true }); self._push(g); }
      },
    };

    this.display = { set: function (o) { Object.assign(self.disp, o); if (o.background) self.bg = o.background; self._req(); } };
  }
  Mock.prototype = Object.create(Emitter.prototype);

  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }
  function inPoly(x, y, pts) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i], b = pts[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  Mock.prototype._req = function () { this._dirtyDraw = true; };
  Mock.prototype._updM = function () { this.Mw = M.mul(this.extra, M.trs(this.sceneT.position, this.sceneT.rotation, this.sceneT.scale)); this._req(); };
  Mock.prototype._world = function (i, out) {
    var m = this.Mw, p = this.pos, x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    out[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; out[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    return out;
  };
  Mock.prototype._camPos = function () {
    var c = this.cam, cp = Math.cos(c.pitch);
    return M.add(c.target, M.scale([cp * Math.sin(c.yaw), Math.sin(c.pitch), cp * Math.cos(c.yaw)], c.dist));
  };
  Mock.prototype._proj = function () {
    var self = this, w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    var pos = this._camPos(), fwd = M.norm(M.sub(this.cam.target, pos)), right = M.norm(M.cross(fwd, [0, 1, 0])), up = M.cross(right, fwd);
    var f = 1 / Math.tan(this.cam.fov * Math.PI / 360), hh = h / 2, tmp = [0, 0, 0];
    var P = {
      pos: pos, fwd: fwd, right: right, up: up, w: w, h: h,
      wpp: function (z) { return 2 * z / f / h; },
      projW: function (p, out) {
        var vx = p[0] - pos[0], vy = p[1] - pos[1], vz = p[2] - pos[2];
        var z = vx * fwd[0] + vy * fwd[1] + vz * fwd[2]; if (z < 1e-3) return false;
        out[0] = w / 2 + (vx * right[0] + vy * right[1] + vz * right[2]) * f / z * hh;
        out[1] = hh - (vx * up[0] + vy * up[1] + vz * up[2]) * f / z * hh; out[2] = z; return true;
      },
      projI: function (i, out) { self._world(i, tmp); return P.projW(tmp, out); },
    };
    return P;
  };
  Mock.prototype._resize = function () {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    this._req();
  };
  Mock.prototype._draw = function () {
    var cv = this.canvas, ctx = this.ctx, W = cv.width, H = cv.height, dpr = this.dpr;
    if (!this._img || this._img.width !== W || this._img.height !== H) {
      this._img = ctx.createImageData(W, H); this._u32 = new Uint32Array(this._img.data.buffer); this._depth = new Float32Array(W * H);
    }
    var bg = hexToRgb(this.bg), bgU = (255 << 24) | (bg[2] << 16) | (bg[1] << 8) | bg[0];
    this._u32.fill(bgU); this._depth.fill(Infinity);
    var P = this._proj(), out = [0, 0, 0], u = this._u32, dep = this._depth, f = this.flags, c = this.col;
    var stride = Math.max(1, Math.ceil(this.n / 250000));
    var size = Math.max(1, Math.round((this.disp.mode === "points" ? 1 : 2.5) * (this.disp.splatScale == null ? 1 : this.disp.splatScale) * dpr));
    var showSel = this.disp.showSelection !== false;
    for (var i = 0; i < this.n; i += stride) {
      if (f[i] & (HID | DEL)) continue;
      if (!P.projI(i, out)) continue;
      var x = (out[0] * dpr) | 0, y = (out[1] * dpr) | 0;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      var r = c[i * 4], g = c[i * 4 + 1], b = c[i * 4 + 2];
      if (showSel && (f[i] & SEL)) { r = (r + 255 * 3) >> 2; g = (g + 220 * 3) >> 2; b = (b + 40) >> 2; }
      var col = (255 << 24) | (b << 16) | (g << 8) | r;
      for (var yy = y; yy < y + size && yy < H; yy++) for (var xx = x; xx < x + size && xx < W; xx++) {
        var k = yy * W + xx; if (out[2] < dep[k]) { dep[k] = out[2]; u[k] = col; }
      }
    }
    ctx.putImageData(this._img, 0, 0);
    ctx.save(); ctx.scale(dpr, dpr);
    if (this.disp.showGrid) this._drawGrid(P);
    if (this.disp.showBounds) { var bb = this._bounds(0); if (bb) this._drawBox(P, bb.min, bb.max, "rgba(255,255,255,.35)"); }
    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.font = "11px system-ui"; ctx.fillText("MOCK CORE", 10, P.h - 10);
    ctx.restore();
  };
  Mock.prototype._drawGrid = function (P) {
    var ctx = this.ctx, a = [0, 0, 0], b = [0, 0, 0], s = 1, n = 10;
    ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.lineWidth = 1; ctx.beginPath();
    for (var i = -n; i <= n; i++) {
      if (P.projW([i * s, 0, -n * s], a) && P.projW([i * s, 0, n * s], b)) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      if (P.projW([-n * s, 0, i * s], a) && P.projW([n * s, 0, i * s], b)) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    }
    ctx.stroke();
  };
  Mock.prototype._drawBox = function (P, mn, mx, color) {
    var ctx = this.ctx, C = [], o = [0, 0, 0];
    for (var i = 0; i < 8; i++) { var p = [i & 1 ? mx[0] : mn[0], i & 2 ? mx[1] : mn[1], i & 4 ? mx[2] : mn[2]]; C.push(P.projW(p, o) ? [o[0], o[1]] : null); }
    var E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    ctx.strokeStyle = color; ctx.beginPath();
    E.forEach(function (e) { if (C[e[0]] && C[e[1]]) { ctx.moveTo(C[e[0]][0], C[e[0]][1]); ctx.lineTo(C[e[1]][0], C[e[1]][1]); } });
    ctx.stroke();
  };
  function hexToRgb(h) { h = String(h).replace("#", ""); if (h.length === 3) h = h.split("").map(function (x) { return x + x; }).join(""); var v = parseInt(h, 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }

  Mock.prototype._count = function (bit) { var c = 0, f = this.flags; for (var i = 0; i < this.n; i++) if (f[i] & bit) c++; return c; };
  Mock.prototype._bounds = function (needBit) {
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], w = [0, 0, 0], any = false, f = this.flags;
    var stride = needBit ? 1 : Math.max(1, Math.ceil(this.n / 200000));
    for (var i = 0; i < this.n; i += stride) {
      if (f[i] & (HID | DEL)) continue;
      if (needBit && !(f[i] & needBit)) continue;
      this._world(i, w); any = true;
      for (var k = 0; k < 3; k++) { if (w[k] < mn[k]) mn[k] = w[k]; if (w[k] > mx[k]) mx[k] = w[k]; }
    }
    return any ? { min: mn, max: mx } : null;
  };

  Mock.prototype._snap = function (o) {
    o = o || {};
    return { flags: this.flags.slice(), sceneT: JSON.parse(JSON.stringify(this.sceneT)), extra: this.extra.slice(),
             pos: o.pos ? this.pos.slice() : null, col: o.col ? this.col.slice() : null };
  };
  Mock.prototype._restore = function (s) {
    this.flags.set(s.flags); this.sceneT = JSON.parse(JSON.stringify(s.sceneT)); this.extra = s.extra.slice();
    if (s.pos) this.pos.set(s.pos); if (s.col) this.col.set(s.col);
    this._updM();
  };
  Mock.prototype._push = function (e) {
    this.undoStack.push(e); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack.length = 0;
    this._afterHist();
  };
  Mock.prototype._afterHist = function () {
    this._req();
    this.emit("selection", { selected: this._count(SEL) });
    this.emit("change", {});
    this.emit("history", { canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 });
  };
  Mock.prototype._commit = function (label, fn, o) {
    if (!this.n) return;
    if (this.groupDepth > 0) { fn(); this._req(); this.emit("selection", { selected: this._count(SEL) }); return; }
    var before = this._snap(o); fn(); var after = this._snap(o);
    this._push({ label: label, before: before, after: after });
  };

  Mock.prototype.pick = function (x, y) {
    var P = this._proj(), out = [0, 0, 0], best = -1, bz = Infinity, f = this.flags;
    for (var i = 0; i < this.n; i++) {
      if (f[i] & (HID | DEL)) continue;
      if (!P.projI(i, out)) continue;
      var dx = out[0] - x, dy = out[1] - y;
      if (dx * dx + dy * dy <= 36 && out[2] < bz) { bz = out[2]; best = i; }
    }
    if (best < 0) return null;
    return { index: best, position: this._world(best, [0, 0, 0]) };
  };
  Mock.prototype.gizmoAnchor = function () {
    var b = this._bounds(SEL) || this._bounds(0); if (!b) return [0, 0, 0];
    return M.scale(M.add(b.min, b.max), 0.5);
  };
  Mock.prototype.info = function () {
    var f = this.flags, sel = 0, del = 0, hid = 0;
    for (var i = 0; i < this.n; i++) { if (f[i] & DEL) del++; else if (f[i] & HID) hid++; else if (f[i] & SEL) sel++; }
    var b = this._bounds(0) || { min: [0, 0, 0], max: [0, 0, 0] };
    return { name: this.name, count: this.n, visible: this.n - del - hid, selected: sel, deleted: del, bounds: b };
  };

  Mock.prototype._alloc = function (n) {
    this.n = n; this.pos = new Float32Array(n * 3); this.scl = new Float32Array(n * 3); this.col = new Uint8Array(n * 4);
    this.rot = new Uint8Array(n * 4); this.flags = new Uint8Array(n);
  };
  Mock.prototype.load = async function (source, opts) {
    var self = this, name = (opts && opts.name) || (typeof source === "string" ? source.split("/").pop().split("?")[0] : source && source.name) || "splat";
    this.emit("progress", { frac: 0, label: "Opening " + name });
    try {
      if (source === "mock:demo") { this._demo(); name = "demo-points.splat"; }
      else {
        var buf;
        if (source instanceof ArrayBuffer) buf = source;
        else if (typeof source === "string") buf = await fetchWithProgress(source, function (f) { self.emit("progress", { frac: f * 0.9, label: "Downloading " + name }); });
        else buf = await source.arrayBuffer();
        if (/\.ply$/i.test(name)) throw new Error("The mock core reads .splat files only.");
        var n = Math.floor(buf.byteLength / 32), f32 = new Float32Array(buf, 0, n * 8), u8 = new Uint8Array(buf, 0, n * 32);
        this._alloc(n);
        for (var i = 0; i < n; i++) {
          this.pos[i * 3] = f32[i * 8]; this.pos[i * 3 + 1] = f32[i * 8 + 1]; this.pos[i * 3 + 2] = f32[i * 8 + 2];
          this.scl[i * 3] = f32[i * 8 + 3]; this.scl[i * 3 + 1] = f32[i * 8 + 4]; this.scl[i * 3 + 2] = f32[i * 8 + 5];
          for (var k = 0; k < 4; k++) { this.col[i * 4 + k] = u8[i * 32 + 24 + k]; this.rot[i * 4 + k] = u8[i * 32 + 28 + k]; }
        }
      }
      this.name = name;
      this.sceneT = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 }; this.extra = M.ident(); this._updM();
      this.undoStack = []; this.redoStack = [];
      this.camera.frame("all");
      this.emit("progress", { frac: 1, label: "Ready" });
      this.emit("loaded", { count: this.n });
      this.emit("history", { canUndo: false, canRedo: false });
      this.emit("selection", { selected: 0 });
    } catch (e) {
      this.emit("progress", { frac: 1, label: "" });
      this.emit("error", { message: e.message || String(e) });
      throw e;
    }
  };
  Mock.prototype._demo = function () {
    var n = 120000, i = 0, rnd = Math.random;
    this._alloc(n);
    var put = function (s, x, y, z, r, g, b, a) { s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z; s.col[i * 4] = r; s.col[i * 4 + 1] = g; s.col[i * 4 + 2] = b; s.col[i * 4 + 3] = a; s.scl[i * 3] = s.scl[i * 3 + 1] = s.scl[i * 3 + 2] = 0.02; s.rot[i * 4] = 255; s.rot[i * 4 + 1] = s.rot[i * 4 + 2] = s.rot[i * 4 + 3] = 128; i++; };
    for (; i < 50000;) { var a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 3; put(this, Math.cos(a) * r, 0, Math.sin(a) * r, 90 + rnd() * 30, 120 + rnd() * 30, 70, 255); }
    while (i < 100000) { // a little house
      var face = (rnd() * 5) | 0, u = rnd() * 2 - 1, v = rnd();
      var p = face === 0 ? [u, v * 1.4, 1] : face === 1 ? [u, v * 1.4, -1] : face === 2 ? [1, v * 1.4, u] : face === 3 ? [-1, v * 1.4, u] : [u, 1.4 + (1 - Math.abs(u)) * 0.6, v * 2 - 1];
      put(this, p[0], p[1], p[2], face === 4 ? 200 : 214, face === 4 ? 60 : 200, face === 4 ? 40 : 180, 255);
    }
    while (i < n) { put(this, (rnd() - 0.5) * 12, rnd() * 5 - 0.5, (rnd() - 0.5) * 12, 200, 200, 230, (rnd() * 120) | 0); } // floaters
  };
  async function fetchWithProgress(url, onp) {
    var res = await fetch(url); if (!res.ok) throw new Error("Could not download the file (" + res.status + ")");
    var total = +res.headers.get("content-length") || 0;
    if (!res.body || !total) return await res.arrayBuffer();
    var reader = res.body.getReader(), buf = new Uint8Array(total), off = 0;
    for (;;) { var r = await reader.read(); if (r.done) break; buf.set(r.value, off); off += r.value.length; onp(off / total); }
    return buf.buffer;
  }

  Mock.prototype.export = async function (format) {
    var keep = []; for (var i = 0; i < this.n; i++) if (!(this.flags[i] & DEL)) keep.push(i);
    var w = [0, 0, 0], s = Math.abs(this.sceneT.scale) || 1;
    this.emit("progress", { frac: 0.5, label: "Preparing file" });
    var blob;
    if (format === "ply") {
      var head = "ply\nformat binary_little_endian 1.0\nelement vertex " + keep.length + "\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n";
      var body = new DataView(new ArrayBuffer(keep.length * 15));
      keep.forEach(function (idx, j) { this._world(idx, w); body.setFloat32(j * 15, w[0], true); body.setFloat32(j * 15 + 4, w[1], true); body.setFloat32(j * 15 + 8, w[2], true); body.setUint8(j * 15 + 12, this.col[idx * 4]); body.setUint8(j * 15 + 13, this.col[idx * 4 + 1]); body.setUint8(j * 15 + 14, this.col[idx * 4 + 2]); }, this);
      blob = new Blob([head, body.buffer], { type: "application/octet-stream" });
    } else {
      var buf = new ArrayBuffer(keep.length * 32), f32 = new Float32Array(buf), u8 = new Uint8Array(buf);
      keep.forEach(function (idx, j) {
        this._world(idx, w); f32[j * 8] = w[0]; f32[j * 8 + 1] = w[1]; f32[j * 8 + 2] = w[2];
        for (var k = 0; k < 3; k++) f32[j * 8 + 3 + k] = this.scl[idx * 3 + k] * s;
        for (k = 0; k < 4; k++) { u8[j * 32 + 24 + k] = this.col[idx * 4 + k]; u8[j * 32 + 28 + k] = this.rot[idx * 4 + k]; }
      }, this);
      blob = new Blob([buf], { type: "application/octet-stream" });
    }
    this.emit("progress", { frac: 1, label: "" });
    return blob;
  };
  Mock.prototype.dispose = function () { this._disposed = true; this._ro.disconnect(); };

  window.SplatCoreMock = {
    isMock: true,
    create: async function (canvas, opts) { return new Mock(canvas, opts); },
  };
})();
