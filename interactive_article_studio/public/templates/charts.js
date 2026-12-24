/* templates/charts.js — 3D chart toolkit for templates: api.charts.*
 *
 * Every chart is ONE movable group (api.addGroup) built only from api.addPrimitive /
 * api.addGroup / api.addLabel, so it is saved, restored, undone and exported exactly
 * like any other primitive. No libraries. Plain JavaScript (classic script).
 *
 *   var c = api.charts;                         // created per build by templates/api.js
 *   await c.bar([["North", 42], ["South", 31]], { position: [0, 0, 0], width: 6, depth: 2, height: 4 },
 *               { title: "Bus trips", highlight: "North", suffix: "k" });
 *
 * Signature of every chart: fn(data, box, opts) → the group entity (sync; `await` is harmless).
 *   box  = {position:[x,y,z] (centre of the base), width, depth, height, rotation: yaw deg}
 *   opts = {title, subtitle, source, theme:"dark"|"light", palette:[...], fontSize, plate:true,
 *           prefix, suffix, decimals, name, highlight, face:"camera"|"none"}
 *   (box and opts may also be passed merged in one object.)
 *
 * Colours: the article accent (IAS.articleDesign.accent()) for the highlighted series, grey
 * (theme.neutral) for the others; else the active brand kit (IAS.brand.get(): accent/secondary/
 * primary) when present, else a newsroom palette. Charts are static (no scroll-driven build-up: the exported
 * reader has no per-object frame hook). See templates/README.md › Charts.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.charts) return;

  // ───────────────────────── colour + number helpers ─────────────────────────
  var THEMES = {
    dark: {
      plate: "#17222c", panel: "#213040", board: "#1b2833", ink: "#eef2f5", muted: "#9aabba",
      grid: "#344656", axis: "#71879a", neutral: "#4f6273", highlight: "#ef5b43", labelBg: "#16212b",
      up: "#5fc98f", down: "#ef6b55",
      palette: ["#33b1bd", "#f0aa3c", "#ef5b43", "#86a8e0", "#97c97d", "#c08fd6", "#dcd2bb", "#5fd0b6"],
    },
    light: {
      plate: "#efebe4", panel: "#ffffff", board: "#fbfaf7", ink: "#1b1a17", muted: "#6b6358",
      grid: "#dcd5c9", axis: "#9a9183", neutral: "#bdb5a8", highlight: "#d6452f", labelBg: "#ffffff",
      up: "#2f8f57", down: "#c23b26",
      palette: ["#2e8c99", "#c99a2e", "#d6452f", "#3f6fb5", "#5b9a4a", "#8a5aa8", "#8c7851", "#1f6e79"],
    },
  };
  var MEDALS = ["#d8b13a", "#c3cad1", "#c07a45"];

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function hexRgb(h) {
    h = String(h || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h.slice(0, 6), 16);
    if (!isFinite(n)) n = 0x888888;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbHex(c) {
    return "#" + c.map(function (v) { v = clamp(Math.round(v), 0, 255).toString(16); return v.length < 2 ? "0" + v : v; }).join("");
  }
  function mix(a, b, t) {
    var A = hexRgb(a), B = hexRgb(b);
    return rgbHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
  }
  function lum(h) {
    var c = hexRgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function fmt(v, o) {
    o = o || {};
    v = num(v, 0);
    var d = o.decimals != null ? o.decimals : Math.abs(v) < 10 && Math.round(v) !== v ? 1 : 0;
    var s;
    try { s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
    catch (e) { s = Math.abs(v).toFixed(d); }
    var sign = v < 0 ? "−" : o.signed && v > 0 ? "+" : "";
    return sign + (o.prefix || "") + s + (o.suffix || "");
  }
  function niceStep(span, n) {
    var raw = span / Math.max(1, n || 4);
    var p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    var f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function niceScale(lo, hi, n) {
    if (hi === lo) hi = lo + 1;
    var step = niceStep(hi - lo, n || 4);
    var a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
    var ticks = [];
    for (var t = a; t <= b + step * 0.5; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
    return { min: a, max: b, step: step, ticks: ticks };
  }
  function rng(seed) { // mulberry32
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function P(x, y, z) { return [r3(x), r3(y), r3(z)]; }
  function DEG(r) { return (r * 180) / Math.PI; }
  function RAD(d) { return (d * Math.PI) / 180; }

  // data normalisation: [["A", 3]] | [{label, value}] | {A: 3}
  function rows(data) {
    if (!data) return [];
    if (!Array.isArray(data)) return Object.keys(data).map(function (k) { return { label: k, value: num(data[k], 0) }; });
    return data.map(function (d, i) {
      if (Array.isArray(d)) return { label: String(d[0]), value: num(d[1], 0), color: d[2] };
      if (typeof d === "number") return { label: String(i + 1), value: d };
      var o = {};
      for (var k in d) o[k] = d[k];
      o.label = String(d.label != null ? d.label : d.name != null ? d.name : i + 1);
      o.value = num(d.value != null ? d.value : d.seats != null ? d.seats : d.v, 0);
      return o;
    });
  }

  // ───────────────────────── theme / brand ─────────────────────────
  var defaults = { theme: "light" };
  function brand() {
    try { return IAS.brand && typeof IAS.brand.get === "function" ? IAS.brand.get() : null; } catch (e) { return null; }
  }
  function themeFor(opts) {
    var base = THEMES[(opts && opts.theme) || defaults.theme] || THEMES.light;
    var th = {};
    for (var k in base) th[k] = base[k];
    var pal = base.palette.slice();
    var b = brand();
    if (b) {
      var bp = [b.accent, b.secondary, b.primary].filter(function (c) { return c && contrast(c, th.plate) >= 1.8; });
      pal = bp.concat(pal.filter(function (c) { return bp.indexOf(c) < 0; }));
      if (b.accent && contrast(b.accent, th.plate) >= 1.8) th.highlight = b.accent;
    }
    // one accent per article (ias-design.js): the highlighted series uses it, the rest stay grey (th.neutral)
    var acc = null;
    try { acc = IAS.articleDesign && IAS.articleDesign.accent ? IAS.articleDesign.accent() : null; } catch (e) {}
    if (acc && contrast(acc, th.plate) >= 1.8) {
      th.highlight = acc;
      pal = [acc].concat(pal.filter(function (c) { return c !== acc; }));
    }
    if (opts && Array.isArray(opts.palette) && opts.palette.length) pal = opts.palette.concat(pal);
    if (opts && opts.highlightColor) th.highlight = opts.highlightColor;
    th.palette = pal;
    return th;
  }

  // ───────────────────────── chart context ─────────────────────────
  function rotY(p, yawDeg) {
    var a = RAD(yawDeg || 0), c = Math.cos(a), s = Math.sin(a);
    return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  }

  function create(api) {
    var THREE = window.THREE || (window.AFRAME && AFRAME.THREE);

    function begin(type, data, box, opts) {
      var o = {};
      var k;
      for (k in box || {}) o[k] = box[k];
      for (k in opts || {}) o[k] = opts[k];
      var w = num(o.width, 6), d = num(o.depth, 3), h = num(o.height, 4);
      var pos = o.position || [0, 0, 0];
      var yaw = num(o.rotation != null && !Array.isArray(o.rotation) ? o.rotation : Array.isArray(o.rotation) ? o.rotation[1] : 0, 0);
      var th = themeFor(o);
      var fs = num(o.fontSize, clamp(Math.max(w * 0.032, Math.min(w, h * 1.5) * 0.036), 0.14, 0.6));
      var g = api.addGroup({ name: o.name || "Chart: " + (o.title || type), position: pos, rotation: [0, yaw, 0] });
      var c = {
        type: type, o: o, w: w, d: d, h: h, th: th, fs: fs, fsT: fs * 1.55, g: g, yaw: yaw, pos: pos,
        base: o.plate === false ? 0 : 0.05,
        face: o.face === "none" ? "" : o.face || "camera",
        count: 0,
      };
      g.setAttribute("data-ias-chart", type);
      // title block reserves the top of the box
      c.top = h - (o.title ? c.fsT * 2.2 : 0) - (o.subtitle ? fs * 1.5 : 0);
      c.hc = Math.max(0.5, c.top - c.base);

      c.prim = function (kind, p) {
        p.parent = p.parent || g;
        var e = api.addPrimitive(kind, p);
        c.count++;
        if (p.cast !== false && kind !== "plane" && kind !== "ring" && kind !== "circle") {
          try { e.setAttribute("shadow", { cast: true, receive: !!p.receive }); } catch (err) {}
        } else if (p.receive) {
          try { e.setAttribute("shadow", { cast: false, receive: true }); } catch (err) {}
        }
        return e;
      };
      c.group = function (p) { p = p || {}; p.parent = p.parent || g; return api.addGroup(p); };
      c.label = function (text, at, p) {
        p = p || {};
        var face = p.face != null ? p.face : c.face;
        var size = p.size || fs;
        var mw = p.maxWidth || Math.max(fs * 6, Math.min(w * 0.45, fs * 14));
        // tight panel from the start: estimate the longest line (the editor refits after layout)
        var longest = String(text).split("\n").reduce(function (m, ln) { return Math.max(m, ln.length); }, 1);
        mw = Math.min(mw, Math.max(size * 2, longest * size * 0.62 + size * 0.6));
        var lo = {
          position: at, size: size, color: p.color || th.ink, background: p.bg || th.labelBg,
          maxWidth: mw, parent: p.parent || g,
          name: p.name,
        };
        if (face) lo.face = face;
        else if (p.rotation) lo.rotation = p.rotation;
        return api.addLabel(String(text), lo);
      };
      // cylinder from a to b (local coords of `parent`)
      c.seg = function (a, b, r, color, p) {
        p = p || {};
        var A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
        var dir = B.clone().sub(A);
        var L = dir.length();
        if (L < 1e-5) return null;
        var mid = A.clone().add(B).multiplyScalar(0.5);
        var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        var e = new THREE.Euler().setFromQuaternion(q, "YXZ"); // A-Frame's rotation order
        return c.prim("cylinder", {
          parent: p.parent, position: P(mid.x, mid.y, mid.z), rotation: P(DEG(e.x), DEG(e.y), DEG(e.z)),
          radius: r, height: L, color: color, roughness: p.roughness != null ? p.roughness : 0.45,
          metalness: p.metalness, emissive: p.emissive, emissiveIntensity: p.emissiveIntensity,
          geometry: { segmentsRadial: p.segments || 12 }, cast: p.cast,
        });
      };
      // arrow: shaft + cone from a to b (cone tip at b)
      c.arrow = function (a, b, r, color, p) {
        p = p || {};
        var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        var L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        var hl = Math.min(L * 0.45, r * 5.5);
        var t = (L - hl) / L;
        var m = [a[0] + dx * t, a[1] + dy * t, a[2] + dz * t];
        c.seg(a, m, r, color, p);
        var A = new THREE.Vector3(dx, dy, dz).normalize();
        var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), A);
        var e = new THREE.Euler().setFromQuaternion(q, "YXZ");
        return c.prim("cone", {
          parent: p.parent, position: P(m[0] + dx / L * hl / 2, m[1] + dy / L * hl / 2, m[2] + dz / L * hl / 2),
          rotation: P(DEG(e.x), DEG(e.y), DEG(e.z)), radiusBottom: r * 2.6, radiusTop: 0, height: hl, color: color,
          roughness: 0.45, geometry: { segmentsRadial: 16 },
        });
      };
      // local → world (yaw-only groups)
      c.world = function (p) {
        var r = rotY(p, yaw);
        return P(pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]);
      };
      c.fmt = function (v, extra) {
        var f = { prefix: o.prefix, suffix: o.suffix, decimals: o.decimals, signed: o.signed };
        for (var kk in extra || {}) f[kk] = extra[kk];
        return fmt(v, f);
      };
      return c;
    }

    function plate(c, extraFront, extraBack) {
      if (c.o.plate === false) return;
      var m = c.fs * 0.8;
      var front = c.fs * (c.o.source ? 2.2 : 0.8) + (extraFront || 0);
      var back = (extraBack || 0) + m * 0.5;
      var D = c.d + front + back;
      c.prim("box", {
        position: P(0, c.base / 2, (front - back) / 2), width: c.w + m * 2, depth: D, height: c.base,
        color: c.th.plate, roughness: 0.85, cast: false, receive: true, name: "Chart base",
      });
      c.plateFront = c.d / 2 + front;
    }
    function titles(c, z) {
      var o = c.o, y = c.h;
      if (o.title) {
        y -= c.fsT * 1.0;
        c.label(o.title, P(0, y, z), { size: c.fsT, maxWidth: Math.max(c.w * 1.3, c.fsT * 10), color: c.th.ink, bg: c.th.labelBg });
        y -= c.fsT * 0.95;
      }
      if (o.subtitle) {
        y -= c.fs * 0.35;
        c.label(o.subtitle, P(0, y, z), { size: c.fs * 0.85, maxWidth: Math.max(c.w * 0.9, c.fs * 10), color: c.th.muted, bg: c.th.labelBg });
      }
    }
    function source(c) {
      if (!c.o.source) return;
      var z = (c.plateFront || c.d / 2 + c.fs * 2.2) - c.fs * 1.0;
      c.label(c.o.source, P(0, c.base + 0.012, z), {
        face: "", rotation: [-80, 0, 0], size: c.fs * 0.62, color: c.th.muted, bg: c.th.plate,
        maxWidth: Math.max(c.w * 0.95, c.fs * 10),
      });
    }
    function backboard(c, z, h, w) {
      c.prim("box", {
        position: P(0, c.base + h / 2, z - 0.03), width: w || c.w, height: h, depth: 0.06,
        color: c.th.board, roughness: 0.9, name: "Chart board", receive: true,
      });
    }
    function finish(c, data) {
      c.g.__chart = data || {};
      c.g.__chart.type = c.type;
      c.g.__chart.primitives = c.count;
      return c.g;
    }
    function highlighted(o, item, i) {
      var h = o.highlight;
      if (h == null) return !!item.highlight;
      if (!Array.isArray(h)) h = [h];
      return h.some(function (x) { return x === i || String(x) === item.label; }) || !!item.highlight;
    }

    // ───────────────────────── stat cards ─────────────────────────
    function statCards(items, box, opts) {
      var c = begin("statCards", items, box, opts);
      var th = c.th, o = c.o;
      items = (items || []).map(function (x) { return typeof x === "object" ? x : { value: x }; });
      var n = Math.max(1, items.length);
      plate(c);
      titles(c, -c.d * 0.25);
      var gap = c.w * 0.035;
      var cw = (c.w - gap * (n - 1)) / n;
      var ch = c.hc * 0.94;
      items.forEach(function (it, i) {
        var x = -c.w / 2 + cw / 2 + i * (cw + gap);
        var col = it.color || th.palette[i % th.palette.length];
        var hl = !!it.highlight;
        var panelCol = hl ? mix(th.panel, col, 0.22) : th.panel;
        var cg = c.group({ name: "Card " + (i + 1), position: P(x, c.base, 0), rotation: [-6, -((x / (c.w / 2)) * 7), 0] });
        c.prim("box", { parent: cg, position: P(0, ch / 2, 0), width: cw, height: ch, depth: 0.14, color: panelCol, roughness: 0.6 });
        c.prim("box", { parent: cg, position: P(0, ch - ch * 0.025, 0.004), width: cw, height: ch * 0.05, depth: 0.15, color: col, roughness: 0.5 });
        var big = Math.min(cw * 0.2, ch * 0.22);
        var vtxt = it.display != null ? it.display : fmt(it.value, { prefix: it.prefix, suffix: it.suffix, decimals: it.decimals });
        c.label(vtxt, P(0, ch * 0.64, 0.085), { parent: cg, face: "", size: big, color: hl ? th.ink : col, bg: panelCol, maxWidth: cw * 0.94 });
        if (it.label) c.label(it.label, P(0, ch * 0.36, 0.085), { parent: cg, face: "", size: Math.min(c.fs * 1.1, cw * 0.085), color: th.ink, bg: panelCol, maxWidth: cw * 0.86 });
        var note = it.note || (it.delta != null ? fmt(it.delta, { signed: true, suffix: it.deltaSuffix || "", decimals: it.deltaDecimals }) + (it.deltaLabel ? " " + it.deltaLabel : "") : "");
        if (note) {
          var nc = it.delta != null ? ((it.delta >= 0) === (it.goodWhen !== "down") ? th.up : th.down) : th.muted;
          c.label(note, P(0, ch * 0.14, 0.085), { parent: cg, face: "", size: Math.min(c.fs * 0.9, cw * 0.075), color: nc, bg: panelCol, maxWidth: cw * 0.86 });
        }
      });
      source(c);
      return finish(c, { items: items.length });
    }

    // ───────────────────────── bar / column ─────────────────────────
    function bar(data, box, opts) {
      var c = begin("bar", data, box, opts);
      var th = c.th, o = c.o;
      var list = rows(data);
      if (o.sorted) list.sort(function (a, b) { return o.sorted === "asc" ? a.value - b.value : b.value - a.value; });
      var anyHl = list.some(function (it, i) { return highlighted(o, it, i); });
      var colorOf = function (it, i) {
        if (it.color) return it.color;
        if (anyHl) return highlighted(o, it, i) ? th.highlight : th.neutral;
        return o.colorBy === "category" ? th.palette[i % th.palette.length] : o.color || th.palette[0];
      };
      var lo = Math.min(0, Math.min.apply(null, list.map(function (x) { return x.value; })));
      var sc = niceScale(lo, o.max != null ? o.max : Math.max.apply(null, list.map(function (x) { return x.value; }).concat([0])), o.ticks || 4);
      var n = Math.max(1, list.length);
      var bz = -c.d / 2 + 0.06;
      plate(c);
      titles(c, bz);
      var bd = Math.min(c.d * 0.5, 0.9);
      if (!o.horizontal) {
        var axisW = c.fs * 3.2;
        var plotW = c.w - axisW;
        var x0 = -c.w / 2 + axisW;
        var y0 = c.base + c.fs * 0.15, plotH = c.hc - c.fs * 1.6;
        var yOf = function (v) { return y0 + ((v - sc.min) / (sc.max - sc.min)) * plotH; };
        backboard(c, bz, c.hc, c.w);
        sc.ticks.forEach(function (t) {
          var y = yOf(t);
          c.prim("box", { position: P(x0 + plotW / 2, y, bz + 0.005), width: plotW, height: Math.max(0.012, c.fs * 0.05), depth: 0.012, color: t === 0 ? th.axis : th.grid, cast: false });
          c.label(fmt(t, { prefix: o.prefix, suffix: o.suffix, decimals: o.tickDecimals }), P(x0 - axisW / 2, y, bz + 0.02), { face: "", size: c.fs * 0.7, color: th.muted, bg: th.board, maxWidth: axisW });
        });
        var slot = plotW / n, bw = Math.min(slot * 0.64, c.fs * 6);
        var zb = bz + Math.max(bd / 2, 0.2) + 0.08;
        list.forEach(function (it, i) {
          var x = x0 + slot * (i + 0.5);
          var ya = yOf(Math.max(0, sc.min)), yb = yOf(it.value);
          var hgt = Math.max(0.01, Math.abs(yb - ya));
          var col = colorOf(it, i);
          c.prim("box", { position: P(x, Math.min(ya, yb) + hgt / 2, zb), width: bw, depth: bd, height: hgt, color: col, roughness: 0.45, name: it.label });
          c.label(it.display || c.fmt(it.value), P(x, Math.max(ya, yb) + c.fs * 0.75, zb + bd / 2), { size: c.fs * 0.85, color: highlighted(o, it, i) ? th.highlight : th.ink, maxWidth: slot });
          c.label(it.label, P(x, c.base + c.fs * 0.45, zb + bd / 2 + c.fs * 1.2), { size: Math.min(c.fs * 0.6, (slot * 0.95) / Math.max(4, String(it.label).length * 0.55)), color: th.ink, bg: th.plate, maxWidth: slot * 0.98 });
        });
      } else {
        var labW = Math.min(c.w * 0.3, c.fs * 8);
        var valW = c.fs * 3.2;
        var px0 = -c.w / 2 + labW, pW = c.w - labW - valW;
        var rowH = (c.hc - c.fs * 0.6) / n;
        var bh = Math.min(rowH * 0.62, c.fs * 2.2);
        var xOf = function (v) { return px0 + ((v - sc.min) / (sc.max - sc.min)) * pW; };
        backboard(c, bz, c.hc, c.w);
        sc.ticks.forEach(function (t) {
          var x = xOf(t);
          c.prim("box", { position: P(x, c.base + c.hc / 2, bz + 0.005), width: Math.max(0.012, c.fs * 0.05), height: c.hc - c.fs * 0.4, depth: 0.012, color: t === 0 ? th.axis : th.grid, cast: false });
        });
        list.forEach(function (it, i) {
          var y = c.base + c.hc - c.fs * 0.3 - rowH * (i + 0.5);
          var xa = xOf(Math.max(0, sc.min)), xb = xOf(it.value);
          var wd = Math.max(0.01, Math.abs(xb - xa));
          var col = colorOf(it, i);
          var zb2 = bz + bd / 2 + 0.06;
          c.prim("box", { position: P(Math.min(xa, xb) + wd / 2, y, zb2), width: wd, height: bh, depth: bd, color: col, roughness: 0.45, name: it.label });
          c.label(it.label, P(-c.w / 2 + labW / 2, y, bz + 0.02), { face: "", size: c.fs * 0.78, color: th.ink, bg: th.board, maxWidth: labW * 0.95 });
          c.label(it.display || c.fmt(it.value), P(Math.max(xa, xb) + c.fs * 1.5, y, zb2 + bd / 2), { size: c.fs * 0.8, color: highlighted(o, it, i) ? th.highlight : th.ink, maxWidth: valW });
        });
      }
      source(c);
      return finish(c, { bars: list.length, scale: sc });
    }
    function column(data, box, opts) {
      var o = {};
      for (var k in opts || {}) o[k] = opts[k];
      o.horizontal = false;
      return bar(data, box, o);
    }

    // ───────────────────────── ranking (leaderboard) ─────────────────────────
    function ranking(data, box, opts) {
      var c = begin("ranking", data, box, opts);
      var th = c.th, o = c.o;
      var list = rows(data).sort(function (a, b) { return o.ascending ? a.value - b.value : b.value - a.value; });
      if (o.limit) list = list.slice(0, o.limit);
      var n = Math.max(1, list.length);
      var bz = -c.d / 2 + 0.06;
      plate(c);
      titles(c, bz);
      backboard(c, bz, c.hc, c.w);
      var rankW = c.fs * 3.2, labW = Math.min(c.w * 0.3, c.fs * 8), valW = c.fs * 3.4;
      var px0 = -c.w / 2 + rankW + labW, pW = c.w - rankW - labW - valW;
      var mx = Math.max.apply(null, list.map(function (x) { return x.value; }).concat([1e-9]));
      var rowH = (c.hc - c.fs * 0.5) / n;
      var bh = Math.min(rowH * 0.6, c.fs * 2.2), bd = Math.min(c.d * 0.35, 0.6);
      list.forEach(function (it, i) {
        var y = c.base + c.hc - c.fs * 0.25 - rowH * (i + 0.5);
        c.label(String(i + 1), P(-c.w / 2 + rankW * 0.28, y, bz + 0.02), { face: "", size: c.fs * 0.85, color: i < 3 ? th.ink : th.muted, bg: th.board, maxWidth: rankW * 0.5 });
        if (i < 3 && o.medals !== false) {
          var mr = Math.min(rowH * 0.4, rankW * 0.22);
          var mx0 = -c.w / 2 + rankW * 0.72;
          c.prim("cylinder", { position: P(mx0, y, bz + 0.1), rotation: [90, 0, 0], radius: mr, height: 0.08, color: MEDALS[i], metalness: 0.75, roughness: 0.3, geometry: { segmentsRadial: 32 } });
          c.prim("torus", { position: P(mx0, y, bz + 0.145), radius: mr * 0.78, radiusTubular: mr * 0.035, color: mix(MEDALS[i], "#ffffff", 0.35), metalness: 0.8, roughness: 0.3, cast: false });
        }
        c.label(it.label, P(-c.w / 2 + rankW + labW / 2, y, bz + 0.02), { face: "", size: c.fs * 0.8, color: th.ink, bg: th.board, maxWidth: labW * 0.95 });
        var wd = Math.max(0.02, (it.value / mx) * pW);
        var col = it.color || (i === 0 ? th.highlight : i < 3 ? th.palette[0] : mix(th.palette[0], th.board, 0.35));
        c.prim("box", { position: P(px0 + wd / 2, y, bz + bd / 2 + 0.05), width: wd, height: bh, depth: bd, color: col, roughness: 0.45, name: it.label });
        c.label(it.display || c.fmt(it.value), P(px0 + wd + valW / 2, y, bz + 0.05 + bd), { size: c.fs * 0.8, color: i === 0 ? th.highlight : th.ink, maxWidth: valW });
      });
      source(c);
      return finish(c, { rows: list.length });
    }

    // ───────────────────────── line / time series ─────────────────────────
    function line(series, box, opts) {
      var c = begin("line", series, box, opts);
      var th = c.th, o = c.o;
      var S;
      if (Array.isArray(series) && typeof series[0] === "number") S = [{ name: o.seriesName || "", values: series }];
      else S = (Array.isArray(series) ? series : [series]).map(function (s) { return Array.isArray(s) ? { name: "", values: s } : s; });
      var n = Math.max.apply(null, S.map(function (s) { return (s.values || []).length; }).concat([2]));
      var all = [];
      S.forEach(function (s) { (s.values || []).forEach(function (v) { if (v != null && isFinite(v)) all.push(+v); }); });
      var mn = Math.min.apply(null, all), mxv = Math.max.apply(null, all);
      if (o.zeroBase !== false && mn >= 0) mn = 0;
      var sc = niceScale(o.min != null ? o.min : mn, o.max != null ? o.max : mxv, o.ticks || 4);
      var bz = -c.d / 2 + 0.06;
      plate(c);
      titles(c, bz);
      backboard(c, bz, c.hc, c.w);
      var axisW = c.fs * 3.2, endW = S.some(function (s) { return s.name; }) ? c.fs * 4.2 : c.fs * 0.8;
      var x0 = -c.w / 2 + axisW, pW = c.w - axisW - endW;
      var y0 = c.base + c.fs * 1.4, pH = c.hc - c.fs * 2.0;
      var xOf = function (i) { return x0 + (n === 1 ? pW / 2 : (i / (n - 1)) * pW); };
      var yOf = function (v) { return y0 + ((v - sc.min) / (sc.max - sc.min)) * pH; };
      sc.ticks.forEach(function (t) {
        c.prim("box", { position: P(x0 + pW / 2, yOf(t), bz + 0.005), width: pW, height: Math.max(0.012, c.fs * 0.045), depth: 0.012, color: t === sc.min ? th.axis : th.grid, cast: false });
        c.label(fmt(t, { prefix: o.prefix, suffix: o.suffix, decimals: o.tickDecimals }), P(x0 - axisW / 2, yOf(t), bz + 0.02), { face: "", size: c.fs * 0.68, color: th.muted, bg: th.board, maxWidth: axisW });
      });
      var labels = o.labels || [];
      var every = Math.max(1, Math.ceil(n / (o.maxXLabels || 8)));
      for (var i = 0; i < n; i++) {
        if (labels[i] == null) continue;
        if (i % every && i !== n - 1 && i !== o.highlightIndex) continue;
        c.label(labels[i], P(xOf(i), c.base + c.fs * 0.6, bz + 0.02), { face: "", size: c.fs * 0.66, color: i === o.highlightIndex ? th.highlight : th.muted, bg: th.board, maxWidth: (pW / n) * every * 0.98 });
      }
      var r = Math.max(0.02, c.fs * 0.085);
      var hi = o.highlightIndex;
      if (hi != null && hi >= 0 && hi < n) {
        var bandW = Math.max(pW / Math.max(1, n - 1) * 0.6, r * 6);
        c.prim("box", { position: P(xOf(hi), y0 + pH / 2, bz + 0.012), width: bandW, height: pH, depth: 0.01, color: mix(th.board, th.highlight, 0.18), cast: false });
      }
      S.forEach(function (s, si) {
        var col = s.color || (S.length === 1 && o.color) || th.palette[si % th.palette.length];
        var z = bz + 0.12 + si * r * 2.5;
        var pts = [];
        (s.values || []).forEach(function (v, k) { if (v != null && isFinite(v)) pts.push([xOf(k), yOf(+v), z, k, +v]); });
        for (var k = 1; k < pts.length; k++) c.seg(pts[k - 1], pts[k], r, col, { segments: 10 });
        pts.forEach(function (p) {
          var isHi = p[3] === hi && (o.highlightSeries == null || o.highlightSeries === si);
          if (n <= 30 || isHi) c.prim("sphere", { position: P(p[0], p[1], p[2]), radius: isHi ? r * 3.6 : r * 1.9, color: isHi ? th.highlight : col, roughness: 0.35, geometry: { segmentsWidth: 16, segmentsHeight: 12 } });
          if (isHi) {
            c.prim("box", { position: P(p[0], (y0 + p[1]) / 2, bz + 0.03), width: r * 0.8, height: Math.max(0.01, p[1] - y0), depth: 0.02, color: th.highlight, cast: false });
            c.label(o.highlightNote || ((labels[p[3]] ? labels[p[3]] + ": " : "") + c.fmt(p[4])), P(p[0], Math.min(p[1] + c.fs * 1.6, c.base + c.hc + c.fs * 0.2), p[2] + 0.05),
              { size: c.fs * 0.85, color: th.ink, bg: mix(th.labelBg, th.highlight, 0.25), maxWidth: Math.max(c.fs * 8, pW * 0.4) });
          }
        });
        if (s.name && pts.length) {
          var last = pts[pts.length - 1];
          c.label(s.name + " " + c.fmt(last[4]), P(last[0] + endW / 2 + r * 2, last[1] + (S.length > 1 ? (si - (S.length - 1) / 2) * c.fs * 0.5 : 0), z), { size: c.fs * 0.72, color: col, maxWidth: endW * 1.1 });
        }
      });
      source(c);
      return finish(c, { points: n, series: S.length, scale: sc });
    }

    // ───────────────────────── donut / pie ─────────────────────────
    function donut(parts, box, opts) {
      var c = begin(opts && opts.pie ? "pie" : "donut", parts, box, opts);
      var th = c.th, o = c.o;
      var list = rows(parts);
      var total = list.reduce(function (s, x) { return s + Math.max(0, x.value); }, 0) || 1;
      plate(c);
      titles(c, -c.d / 2);
      var R0 = Math.min(c.w, c.d) * 0.33;
      var tube = o.pie ? R0 * 0.5 : R0 * 0.3;
      var R = o.pie ? R0 * 0.5 : R0;
      var y = c.base + tube * (o.flatten || 0.55);
      var gap = o.gap != null ? o.gap : o.pie ? 1.5 : 2.5;
      var cum = 0;
      list.forEach(function (it, i) {
        var span = (Math.max(0, it.value) / total) * 360;
        var start = 90 - cum - span; // clockwise from the back (12 o'clock as seen from the front)
        cum += span;
        var col = it.color || th.palette[i % th.palette.length];
        var hl = highlighted(o, it, i);
        var mid = start + span / 2;
        var out = hl ? R0 * 0.09 : 0;
        var ox = Math.cos(RAD(mid)) * out, oz = -Math.sin(RAD(mid)) * out;
        var sg = c.group({ name: it.label, position: P(ox, hl ? tube * 0.25 : 0, oz) });
        var arc = Math.max(0.5, span - gap);
        var a0 = start + gap / 2;
        // A-Frame torus: tube radius = 2 × radiusTubular; arc in the local XY plane from +X
        c.prim("torus", {
          parent: sg, position: P(0, y, 0), rotation: P(-90, 0, a0), radius: R, radiusTubular: tube / 2, color: col,
          roughness: 0.4, scale: [1, 1, o.flatten || 0.55], geometry: { arc: arc, segmentsTubular: Math.max(12, Math.round(arc / 4)), segmentsRadial: 24 },
        });
        [a0, a0 + arc].forEach(function (ang, e) {
          var phi = RAD(ang);
          var tx = -Math.sin(phi), tz = -Math.cos(phi);
          c.prim("circle", {
            parent: sg, position: P(Math.cos(phi) * R, y, -Math.sin(phi) * R), rotation: P(0, DEG(Math.atan2(tx, tz)), 0),
            radius: tube, scale: [1, o.flatten || 0.55, 1], color: col, roughness: 0.5, geometry: { segments: 24 },
          });
        });
        var lr = R + tube + c.fs * 1.6 + out;
        var pct = Math.round((Math.max(0, it.value) / total) * 1000) / 10;
        var txt = it.label + "\n" + (o.showValues ? c.fmt(it.value) + " · " : "") + fmt(pct, { decimals: pct < 10 && pct % 1 ? 1 : 0, suffix: "%" });
        c.label(txt, P(Math.cos(RAD(mid)) * lr, y + tube + c.fs * 0.8, -Math.sin(RAD(mid)) * lr), { size: c.fs * (hl ? 0.95 : 0.8), color: hl ? th.ink : th.ink, bg: hl ? mix(th.labelBg, col, 0.3) : th.labelBg, maxWidth: c.fs * 7 });
      });
      if (o.centerLabel && !o.pie) c.label(o.centerLabel, P(0, y + tube * 0.6, 0), { size: c.fs * 1.0, maxWidth: R * 1.4 });
      source(c);
      return finish(c, { parts: list.length, total: total });
    }
    function pie(parts, box, opts) {
      var o = {};
      for (var k in opts || {}) o[k] = opts[k];
      o.pie = true;
      return donut(parts, box, o);
    }

    // ───────────────────────── waffle / pictogram ─────────────────────────
    function waffle(units, box, opts) {
      var c = begin("waffle", units, box, opts);
      var th = c.th, o = c.o;
      var cats;
      if (typeof units === "number") cats = [{ label: o.label || "", value: units, color: o.color || th.highlight }];
      else cats = rows(units);
      var filled = cats.reduce(function (s, x) { return s + Math.max(0, Math.round(x.value)); }, 0);
      var total = Math.max(filled, Math.round(num(o.total, filled)));
      if (total > 400) { console.warn("[charts] waffle: " + total + " units is a lot; capped at 400"); total = 400; }
      var cols = o.cols || Math.max(1, Math.round(Math.sqrt((total * c.w) / Math.max(0.5, c.d))));
      var nrows = Math.ceil(total / cols);
      var legendD = c.fs * 2.4;
      var cell = Math.min(c.w / cols, (c.d - legendD) / nrows);
      var icon = o.icon || "cell";
      plate(c);
      titles(c, -c.d / 2);
      var gx0 = -((cols - 1) * cell) / 2, gz0 = -c.d / 2 + cell / 2;
      var colorOfUnit = [];
      cats.forEach(function (ct, i) {
        var col = ct.color || (cats.length === 1 ? th.highlight : th.palette[i % th.palette.length]);
        for (var k = 0; k < Math.round(ct.value); k++) colorOfUnit.push(col);
      });
      var rest = o.restColor || th.neutral;
      for (var u = 0; u < total; u++) {
        var rI = Math.floor(u / cols), cI = u % cols;
        var x = gx0 + cI * cell, z = gz0 + rI * cell;
        var col = colorOfUnit[u] || rest;
        var on = u < colorOfUnit.length;
        if (icon === "person") {
          var ph = Math.min(cell * 1.7, c.hc * 0.8) * (on ? 1 : 0.94);
          var br = Math.min(cell * 0.2, ph * 0.16);
          c.prim("capsule", { position: P(x, c.base + ph * 0.32, z), radius: br, height: ph * 0.64, color: col, roughness: 0.55, geometry: { segments: 6, capSegments: 4 } });
          c.prim("sphere", { position: P(x, c.base + ph * 0.64 + br * 0.95, z), radius: br * 0.82, color: col, roughness: 0.55, geometry: { segmentsWidth: 12, segmentsHeight: 8 } });
        } else {
          var hgt = on ? cell * 0.55 : cell * 0.18;
          c.prim("box", { position: P(x, c.base + hgt / 2, z), width: cell * 0.84, depth: cell * 0.84, height: hgt, color: col, roughness: 0.55 });
        }
      }
      // legend
      var lz = gz0 + (nrows - 1) * cell + cell / 2 + legendD * 0.55;
      var items = cats.filter(function (x) { return x.label; }).map(function (x, i) { return { label: x.label + " (" + Math.round(x.value) + ")", color: x.color || (cats.length === 1 ? th.highlight : th.palette[i % th.palette.length]) }; });
      if (o.restLabel) items.push({ label: o.restLabel + " (" + (total - filled) + ")", color: rest });
      var lw = c.w / Math.max(1, items.length);
      items.forEach(function (it, i) {
        var x = -c.w / 2 + lw * (i + 0.5);
        c.prim("box", { position: P(x - lw * 0.42, c.base + c.fs * 0.3, lz), width: c.fs * 0.8, depth: c.fs * 0.8, height: c.fs * 0.6, color: it.color });
        c.label(it.label, P(x + c.fs * 0.3, c.base + c.fs * 0.55, lz), { size: c.fs * 0.85, color: th.ink, bg: th.plate, maxWidth: lw * 0.8 });
      });
      if (o.caption) c.label(o.caption, P(0, c.base + Math.min(cell * 1.7, c.hc * 0.8) + c.fs * 1.4, gz0 - cell * 0.2), { size: c.fs * 1.05, maxWidth: c.w * 0.8, color: th.ink });
      source(c);
      return finish(c, { units: total, filled: filled, cols: cols, rows: nrows });
    }

    // ───────────────────────── proportional bubbles ─────────────────────────
    function bubbles(items, box, opts) {
      var c = begin("bubbles", items, box, opts);
      var th = c.th, o = c.o;
      var list = rows(items).sort(function (a, b) { return b.value - a.value; });
      plate(c);
      titles(c, -c.d / 2);
      var base = list.map(function (x) { return Math.sqrt(Math.max(0, x.value)); }); // area ∝ value
      var layout = o.layout || (list.length <= 6 ? "row" : "cluster");
      var pos = [];
      var gapF = 0.12;
      if (layout === "row") {
        var x = 0;
        base.forEach(function (r) { pos.push([x + r, 0]); x += 2 * r * (1 + gapF); });
        var tw = x - 2 * base[base.length - 1] * gapF;
        pos = pos.map(function (p) { return [p[0] - tw / 2, 0]; });
      } else {
        base.forEach(function (r, i) {
          if (i === 0) { pos.push([0, 0]); return; }
          var best = null, bd = Infinity;
          for (var j = 0; j < i; j++) {
            for (var a = 0; a < 24; a++) {
              var ang = (a / 24) * Math.PI * 2;
              var dd = base[j] + r + 0.04 * base[0];
              var cand = [pos[j][0] + Math.cos(ang) * dd, pos[j][1] + Math.sin(ang) * dd];
              var ok = true;
              for (var k = 0; k < i; k++) {
                var dx = cand[0] - pos[k][0], dz = cand[1] - pos[k][1];
                if (Math.sqrt(dx * dx + dz * dz) < base[k] + r + 0.03 * base[0]) { ok = false; break; }
              }
              if (!ok) continue;
              var dist = Math.sqrt(cand[0] * cand[0] * 0.6 + cand[1] * cand[1] * 1.6);
              if (dist < bd) { bd = dist; best = cand; }
            }
          }
          pos.push(best || [i * base[0], 0]);
        });
      }
      var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      pos.forEach(function (p, i) { minX = Math.min(minX, p[0] - base[i]); maxX = Math.max(maxX, p[0] + base[i]); minZ = Math.min(minZ, p[1] - base[i]); maxZ = Math.max(maxZ, p[1] + base[i]); });
      var s = Math.min((c.w * 0.94) / (maxX - minX || 1), (c.d * 0.9) / (maxZ - minZ || 1), (c.hc * 0.75) / (2 * (base[0] || 1)));
      var cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      list.forEach(function (it, i) {
        var r = base[i] * s;
        var x = (pos[i][0] - cx) * s, z = (pos[i][1] - cz) * s;
        var col = it.color || (highlighted(o, it, i) ? th.highlight : th.palette[i % th.palette.length]);
        c.prim("sphere", { position: P(x, c.base + r, z), radius: Math.max(0.01, r), color: col, roughness: 0.35, metalness: 0.05, geometry: { segmentsWidth: 32, segmentsHeight: 20 }, name: it.label });
        var lift = r < c.fs * 2.5 && i % 2 ? c.fs * 1.5 : 0;
        if (lift) c.seg([x, c.base + 2 * r, z], [x, c.base + 2 * r + lift + c.fs * 0.4, z], Math.max(0.006, c.fs * 0.03), th.muted, { cast: false });
        c.label(it.label + "\n" + (it.display || c.fmt(it.value)), P(x, c.base + 2 * r + c.fs * 1.1 + lift, z), { size: c.fs * Math.max(0.7, Math.min(1, 0.6 + r / (c.fs * 6))), maxWidth: Math.max(c.fs * 5, r * 2.2) });
      });
      source(c);
      return finish(c, { bubbles: list.length, layout: layout });
    }

    // ───────────────────────── choropleth (fictional country, hex cells) ─────────────────────────
    function countryCells(w, d, nRegions, o) {
      var R = rng(num(o.seed, 7));
      var target = num(o.cells, 120);
      var rh = Math.sqrt((Math.PI / 4) * w * d * 0.8 / (target * 2.598));
      var a1 = R() * 6.28, a2 = R() * 6.28, a3 = R() * 6.28, a4 = R() * 6.28;
      var cells = [];
      var dx = Math.sqrt(3) * rh, dz = 1.5 * rh;
      var nr = Math.floor(d / dz), nc = Math.floor(w / dx);
      for (var r = 0; r <= nr; r++) {
        for (var q = 0; q <= nc; q++) {
          var x = -nc * dx / 2 + q * dx + (r % 2 ? dx / 2 : 0) - dx / 4;
          var z = -nr * dz / 2 + r * dz;
          var u = x / (w / 2 - rh), v = z / (d / 2 - rh);
          var th = Math.atan2(v, u), rad = Math.sqrt(u * u + v * v);
          var edge = 0.8 + 0.11 * Math.sin(2 * th + a1) + 0.07 * Math.sin(3 * th + a2) + 0.05 * Math.sin(5 * th + a3) + 0.03 * Math.sin(7 * th + a4);
          if (rad < Math.min(0.98, edge)) cells.push({ x: x, z: z, n: R() });
        }
      }
      // region seeds: farthest-point sampling, two Lloyd iterations
      var K = Math.min(nRegions, cells.length);
      var seeds = [cells[Math.floor(R() * cells.length)]];
      while (seeds.length < K) {
        var best = null, bd = -1;
        cells.forEach(function (cl) {
          var m = Infinity;
          seeds.forEach(function (s) { m = Math.min(m, (cl.x - s.x) * (cl.x - s.x) + (cl.z - s.z) * (cl.z - s.z)); });
          if (m > bd) { bd = m; best = cl; }
        });
        seeds.push(best);
      }
      seeds = seeds.map(function (s) { return { x: s.x, z: s.z }; });
      function assign() {
        cells.forEach(function (cl) {
          var bi = 0, bd2 = Infinity;
          seeds.forEach(function (s, i) {
            var dd = Math.sqrt((cl.x - s.x) * (cl.x - s.x) + (cl.z - s.z) * (cl.z - s.z)) + (cl.n - 0.5) * rh * 0.9;
            if (dd < bd2) { bd2 = dd; bi = i; }
          });
          cl.region = bi;
        });
      }
      for (var it = 0; it < 3; it++) {
        assign();
        seeds = seeds.map(function (s, i) {
          var mine = cells.filter(function (cl) { return cl.region === i; });
          if (!mine.length) return s;
          return { x: mine.reduce(function (a, cl) { return a + cl.x; }, 0) / mine.length, z: mine.reduce(function (a, cl) { return a + cl.z; }, 0) / mine.length };
        });
      }
      assign();
      // order regions north-west → south-east so data order is predictable
      var order = seeds.map(function (s, i) { return { i: i, k: s.z * 2 + s.x }; }).sort(function (a, b) { return a.k - b.k; });
      var remap = {};
      order.forEach(function (o2, j) { remap[o2.i] = j; });
      cells.forEach(function (cl) { cl.region = remap[cl.region]; });
      var centers = [];
      order.forEach(function (o2, j) { centers[j] = seeds[o2.i]; });
      return { cells: cells, rh: rh, centers: centers };
    }
    function choroplethMap(regions, box, opts) {
      var c = begin("choroplethMap", regions, box, opts);
      var th = c.th, o = c.o;
      var list = rows(regions);
      var legendD = c.fs * 3.2;
      var mapD = c.d - legendD;
      plate(c);
      titles(c, -c.d / 2);
      var geo = countryCells(c.w, mapD, list.length, o);
      var zOff = -legendD / 2;
      var vals = list.map(function (x) { return x.value; });
      var vmin = o.min != null ? o.min : Math.min.apply(null, vals), vmax = o.max != null ? o.max : Math.max.apply(null, vals);
      var byCat = o.colorBy === "category" || (o.colorBy == null && list.some(function (x) { return x.category != null; }));
      var cats = [];
      list.forEach(function (x) { if (x.category != null && cats.indexOf(String(x.category)) < 0) cats.push(String(x.category)); });
      var catCol = function (cat) {
        if (o.categories && o.categories[cat]) return o.categories[cat];
        return th.palette[cats.indexOf(String(cat)) % th.palette.length];
      };
      var bins = Math.max(2, o.bins || 5);
      var hue = o.color || th.palette[0];
      var dark = o.theme === "dark" || (!o.theme && defaults.theme === "dark");
      // dark: deep blue → hue (light, saturated end reads as "more"); light: pale tint → deep hue
      var lowC = o.lowColor || (dark ? "#24486b" : mix(hue, "#ffffff", 0.8));
      var highC = o.highColor || (dark ? mix(hue, "#ffffff", 0.08) : mix(hue, "#000000", 0.25));
      var binOf = function (v) { return clamp(Math.floor(((v - vmin) / ((vmax - vmin) || 1)) * bins), 0, bins - 1); };
      // dark theme: blue → teal → hue, so the middle classes don't turn grey
      var midC = o.midColor || (dark && !o.lowColor && !o.highColor ? "#3f9a8f" : null);
      var binCol = function (b) {
        var t = b / (bins - 1);
        if (!midC) return mix(lowC, highC, t);
        return t < 0.5 ? mix(lowC, midC, t * 2) : mix(midC, highC, (t - 0.5) * 2);
      };
      var maxH = Math.max(0.1, c.hc * num(o.extrudeScale, 0.45));
      var minH = Math.max(0.04, maxH * 0.08);
      var heightOf = function (v) { return o.extrude === false ? minH : minH + ((v - vmin) / ((vmax - vmin) || 1)) * maxH; };
      var tops = [];
      geo.cells.forEach(function (cl) {
        var it = list[cl.region];
        if (!it) return;
        var hgt = heightOf(it.value);
        var col = it.color || (byCat ? catCol(it.category) : binCol(binOf(it.value)));
        c.prim("cylinder", {
          position: P(cl.x, c.base + hgt / 2, cl.z + zOff), radius: geo.rh * 0.965, height: hgt, color: col, roughness: 0.6,
          geometry: { segmentsRadial: 6 }, receive: true,
        });
        tops[cl.region] = Math.max(tops[cl.region] || 0, hgt);
      });
      var regionsOut = [];
      list.forEach(function (it, i) {
        var ctr = geo.centers[i];
        if (!ctr) return;
        var top = c.base + (tops[i] || minH);
        regionsOut.push({ name: it.label, center: c.world([ctr.x, top, ctr.z + zOff]), local: P(ctr.x, top, ctr.z + zOff) });
        if (o.labels !== false) {
          c.label(it.label + (o.showValues === false ? "" : "\n" + (it.display || c.fmt(it.value))), P(ctr.x, top + c.fs * 1.0, ctr.z + zOff), { size: c.fs * 0.55, maxWidth: c.fs * 5 });
        }
      });
      // legend along the front edge
      var lz = c.d / 2 - legendD * 0.45;
      var entries = [];
      if (byCat) cats.forEach(function (ct) { entries.push({ color: catCol(ct), text: ct }); });
      else for (var b = 0; b < bins; b++) {
        var a0 = vmin + ((vmax - vmin) * b) / bins, a1 = vmin + ((vmax - vmin) * (b + 1)) / bins;
        entries.push({ color: binCol(b), text: fmt(a0, { prefix: o.prefix, suffix: o.suffix, decimals: o.legendDecimals != null ? o.legendDecimals : o.decimals }) + "–" + fmt(a1, { prefix: o.prefix, suffix: o.suffix, decimals: o.legendDecimals != null ? o.legendDecimals : o.decimals }) });
      }
      var sw = Math.min(c.w * 0.8 / Math.max(1, entries.length), c.fs * 5);
      var lx0 = -(entries.length * sw) / 2 + sw / 2;
      if (o.legendTitle) c.label(o.legendTitle, P(lx0 - sw * 0.5 - c.fs * 2.5, c.base + c.fs * 0.5, lz), { size: c.fs * 0.7, color: th.muted, bg: th.plate, maxWidth: c.fs * 4.6 });
      entries.forEach(function (e, i) {
        var x = lx0 + i * sw;
        c.prim("box", { position: P(x, c.base + 0.04, lz - c.fs * 0.35), width: sw * 0.92, depth: c.fs * 0.5, height: 0.08, color: e.color });
        c.label(e.text, P(x, c.base + c.fs * 0.35, lz + c.fs * 0.45), { size: c.fs * 0.6, color: th.ink, bg: th.plate, maxWidth: sw * 0.98 });
      });
      source(c);
      return finish(c, { cells: geo.cells.length, regions: regionsOut });
    }

    // ───────────────────────── election needle ─────────────────────────
    function electionNeedle(spec, box, opts) {
      spec = spec || {};
      var c = begin("electionNeedle", spec, box, opts);
      var th = c.th, o = c.o;
      var range = spec.range || o.range || [-20, 20];
      var labels = spec.labels || o.labels || ["Left", "Right"];
      var cols = spec.colors || o.colors || [th.palette[0], th.palette[1]];
      var value = num(spec.value, 0);
      var bz = -c.d / 2 + 0.08;
      plate(c);
      titles(c, bz);
      var R = Math.min(c.w * 0.42, (c.hc - c.fs * 4.6) * 0.92);
      var y0 = c.base + c.fs * 3.0;
      var tOf = function (v) { return clamp((v - range[0]) / (range[1] - range[0]), 0, 1); };
      var angOf = function (v) { return 180 - 180 * tOf(v); };
      // backing half-disc + bezel
      c.prim("circle", { position: P(0, y0, bz), radius: R * 1.1, color: th.panel, roughness: 0.8, geometry: { thetaStart: 0, thetaLength: 180, segments: 64 }, cast: false });
      c.prim("box", { position: P(0, y0 - c.fs * 1.4, bz), width: R * 2.2, height: c.fs * 2.8, depth: 0.02, color: th.panel, roughness: 0.8, cast: false });
      c.prim("torus", { position: P(0, y0, bz + 0.02), radius: R * 1.1, radiusTubular: R * 0.012, color: th.axis, metalness: 0.6, roughness: 0.35, geometry: { arc: 180, segmentsTubular: 48, segmentsRadial: 12 } });
      var shades = [0.0, 0.35, 0.65];
      for (var s = 0; s < 6; s++) {
        var left = s < 3;
        var colr = mix(left ? cols[0] : cols[1], th.panel, left ? shades[s] : shades[5 - s]);
        c.prim("ring", { position: P(0, y0, bz + 0.03), radiusInner: R * 0.6, radiusOuter: R, color: colr, roughness: 0.7, geometry: { thetaStart: 180 - (s + 1) * 30 + 0.4, thetaLength: 29.2, segmentsTheta: 16 }, cast: false });
      }
      var band = spec.band || o.band;
      if (band) {
        var b0 = angOf(band[1]), b1 = angOf(band[0]);
        c.prim("ring", { position: P(0, y0, bz + 0.045), radiusInner: R * 0.6, radiusOuter: R * 1.02, color: "#ffffff", opacity: 0.22, geometry: { thetaStart: b0, thetaLength: Math.max(1, b1 - b0), segmentsTheta: 24 }, cast: false });
      }
      // ticks
      var ticks = spec.ticks || o.ticks || [range[0], range[0] / 2, 0, range[1] / 2, range[1]];
      ticks.forEach(function (t) {
        var a = RAD(angOf(t));
        c.seg([Math.cos(a) * R * 0.98, y0 + Math.sin(a) * R * 0.98, bz + 0.05], [Math.cos(a) * R * 1.06, y0 + Math.sin(a) * R * 1.06, bz + 0.05], R * 0.008, th.ink, { cast: false });
        c.label(t === 0 ? "Even" : fmt(Math.abs(t), { prefix: o.prefix != null ? o.prefix : "+", suffix: o.suffix, decimals: o.tickDecimals != null ? o.tickDecimals : Math.round(t) === t ? 0 : 1 }), P(Math.cos(a) * R * 1.22, y0 + Math.sin(a) * R * 1.2, bz + 0.05), { face: "", size: c.fs * 0.62, color: th.muted, bg: th.plate, maxWidth: c.fs * 3 });
      });
      // needle (sub-group pivoting at the hub)
      var ang = angOf(value);
      var ng = c.group({ name: "Needle", position: P(0, y0, bz + 0.1), rotation: [0, 0, r3(ang - 90)] });
      c.prim("box", { parent: ng, position: P(0, R * 0.47, 0), width: R * 0.03, height: R * 0.94, depth: 0.04, color: th.ink, metalness: 0.3, roughness: 0.35 });
      c.prim("cone", { parent: ng, position: P(0, R * 0.97, 0), radiusBottom: R * 0.03, radiusTop: 0, height: R * 0.08, color: th.ink });
      c.prim("cylinder", { position: P(0, y0, bz + 0.1), rotation: [90, 0, 0], radius: R * 0.075, height: 0.1, color: th.ink, metalness: 0.4, roughness: 0.3, geometry: { segmentsRadial: 32 } });
      c.prim("cylinder", { position: P(0, y0, bz + 0.16), rotation: [90, 0, 0], radius: R * 0.035, height: 0.04, color: value < 0 ? cols[0] : cols[1], geometry: { segmentsRadial: 24 }, cast: false });
      // labels
      c.label(labels[0], P(-R * 0.8, y0 - c.fs * 0.8, bz + 0.05), { face: "", size: c.fs * 0.85, color: cols[0], bg: th.panel, maxWidth: R * 0.9 });
      c.label(labels[1], P(R * 0.8, y0 - c.fs * 0.8, bz + 0.05), { face: "", size: c.fs * 0.85, color: cols[1], bg: th.panel, maxWidth: R * 0.9 });
      var vt = spec.valueLabel || (value === 0 ? "Too close to call" : (value < 0 ? labels[0] : labels[1]) + " " + fmt(Math.abs(value), { prefix: "+", suffix: o.suffix, decimals: o.decimals != null ? o.decimals : 1 }));
      c.label(vt, P(0, y0 - c.fs * 1.7, bz + 0.08), { face: "", size: c.fs * 1.15, color: th.ink, bg: th.panel, maxWidth: R * 1.6 });
      if (spec.note) c.label(spec.note, P(0, c.base + c.fs * 0.55, bz + 0.3), { size: c.fs * 0.65, color: th.muted, bg: th.plate, maxWidth: R * 2 });
      source(c);
      return finish(c, { angle: ang });
    }

    // ───────────────────────── seats: hemicycle or stacked bar ─────────────────────────
    function seatBar(parties, box, opts) {
      var c = begin("seatBar", parties, box, opts);
      var th = c.th, o = c.o;
      var list = rows(parties).map(function (p, i) { p.color = p.color || th.palette[i % th.palette.length]; p.value = Math.max(0, Math.round(p.value)); return p; });
      var total = list.reduce(function (s, p) { return s + p.value; }, 0);
      var majority = o.majority || Math.floor(total / 2) + 1;
      var legendD = c.fs * 2.6;
      plate(c);
      titles(c, -c.d / 2);
      if ((o.mode || "hemicycle") === "hemicycle") {
        var R = Math.min(c.w / 2 * 0.94, (c.d - legendD) * 0.95);
        var r0 = R * (o.innerRatio || 0.42);
        var best = null;
        for (var nr = 1; nr <= 14; nr++) {
          var radii = [];
          for (var k = 0; k < nr; k++) radii.push(nr === 1 ? (r0 + R) / 2 : r0 + (k * (R - r0)) / (nr - 1));
          var sum = radii.reduce(function (a, b) { return a + b; }, 0);
          var counts = radii.map(function (rr) { return Math.max(1, Math.round((total * rr) / sum)); });
          var diff = total - counts.reduce(function (a, b) { return a + b; }, 0);
          counts[counts.length - 1] += diff;
          if (counts[counts.length - 1] < 1) continue;
          var gapR = nr > 1 ? (R - r0) / (nr - 1) : R - r0;
          var arc = (Math.PI * radii[0]) / Math.max(1, counts[0] - 1);
          var score = Math.abs(Math.log(arc / gapR));
          if (!best || score < best.score) best = { radii: radii, counts: counts, score: score, gap: Math.min(gapR, arc) };
        }
        var seats = [];
        best.radii.forEach(function (rr, k) {
          var cnt = best.counts[k];
          for (var j = 0; j < cnt; j++) {
            var a = cnt === 1 ? Math.PI / 2 : Math.PI - (j * Math.PI) / (cnt - 1);
            seats.push({ a: a, r: rr });
          }
        });
        seats.sort(function (p, q) { return q.a - p.a || p.r - q.r; });
        var sr = best.gap * 0.38;
        var zc = -c.d / 2 + R + c.fs * 0.2;
        var idx = 0;
        list.forEach(function (p) {
          for (var s = 0; s < p.value && idx < seats.length; s++, idx++) {
            var st = seats[idx];
            c.prim("cylinder", { position: P(Math.cos(st.a) * st.r, c.base + sr * 0.6, zc - Math.sin(st.a) * st.r), radius: sr, height: sr * 1.2, color: p.color, roughness: 0.45, geometry: { segmentsRadial: 16 } });
          }
        });
        // majority marker at the top of the arc
        c.prim("box", { position: P(0, c.base + sr * 1.6, zc - (r0 + R) / 2), width: Math.max(0.015, sr * 0.18), height: sr * 0.1, depth: R - r0 + sr * 2, color: th.ink, cast: false });
        c.label("Majority: " + majority, P(0, c.base + sr * 3 + c.fs * 0.6, zc - R - sr - c.fs * 0.4), { size: c.fs * 0.72, color: th.muted, maxWidth: c.fs * 6 });
        var lead = list.slice().sort(function (a, b) { return b.value - a.value; })[0];
        if (lead) c.label(o.centerLabel || lead.label + "\n" + lead.value + " of " + total + " seats", P(0, c.base + c.fs * 1.1, zc - r0 * 0.35), { size: c.fs * 0.95, color: th.ink, maxWidth: r0 * 1.8 });
      } else {
        var bh = Math.min(c.hc * 0.25, c.fs * 2.4);
        var bd = Math.min(c.d * 0.4, 1);
        var x = -c.w / 2;
        var y = c.base + bh / 2 + c.fs * 1.8;
        list.forEach(function (p) {
          var wd = (p.value / (total || 1)) * c.w;
          if (wd > 0) c.prim("box", { position: P(x + wd / 2, y, 0), width: Math.max(0.005, wd - 0.03), height: bh, depth: bd, color: p.color, roughness: 0.45, name: p.label });
          if (wd > c.fs * 2) c.label(String(p.value), P(x + wd / 2, y, bd / 2 + 0.02), { face: "", size: c.fs * 0.8, color: contrast(p.color, "#ffffff") > 3 ? "#ffffff" : "#1b1a17", bg: p.color, maxWidth: wd });
          x += wd;
        });
        var mx = -c.w / 2 + (majority / (total || 1)) * c.w;
        c.prim("box", { position: P(mx, y, 0), width: Math.max(0.02, c.fs * 0.08), height: bh * 1.6, depth: bd * 1.2, color: th.ink });
        c.label("Majority: " + majority, P(mx, y + bh * 0.8 + c.fs * 0.8, 0), { size: c.fs * 0.72, color: th.ink, maxWidth: c.fs * 6 });
      }
      // legend
      var lz = c.d / 2 - legendD * 0.4;
      var lw = c.w / Math.max(1, list.length);
      list.forEach(function (p, i) {
        var lx = -c.w / 2 + lw * (i + 0.5);
        c.prim("box", { position: P(lx - lw * 0.38, c.base + c.fs * 0.25, lz), width: c.fs * 0.6, depth: c.fs * 0.6, height: c.fs * 0.5, color: p.color });
        c.label(p.label + " " + p.value, P(lx + c.fs * 0.25, c.base + c.fs * 0.45, lz), { size: c.fs * 0.68, color: th.ink, bg: th.plate, maxWidth: lw * 0.75 });
      });
      source(c);
      return finish(c, { seats: total, majority: majority });
    }

    // ───────────────────────── swing arrows (hex cartogram) ─────────────────────────
    function hexSpiral(n) {
      var out = [[0, 0]];
      var dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
      for (var ring = 1; out.length < n; ring++) {
        var q = -ring, r = ring; // start at direction 4 × ring
        for (var side = 0; side < 6 && out.length < n; side++) {
          for (var step = 0; step < ring && out.length < n; step++) {
            out.push([q, r]);
            q += dirs[side][0]; r += dirs[side][1];
          }
        }
      }
      return out;
    }
    function swingArrows(regions, box, opts) {
      var c = begin("swingArrows", regions, box, opts);
      var th = c.th, o = c.o;
      var list = (regions || []).map(function (r, i) {
        if (Array.isArray(r)) return { label: String(r[0]), swing: num(r[1], 0) };
        var x = {};
        for (var k in r) x[k] = r[k];
        x.label = String(r.label != null ? r.label : r.name != null ? r.name : i + 1);
        x.swing = num(r.swing != null ? r.swing : r.value, 0);
        return x;
      });
      var cols = o.colors || [th.palette[0], th.palette[1]];
      var legendD = c.fs * 2.4;
      plate(c);
      titles(c, -c.d / 2);
      var axial = o.layout || hexSpiral(list.length);
      var pts = axial.map(function (a) { return [Math.sqrt(3) * (a[0] + a[1] / 2), 1.5 * a[1]]; });
      var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      pts.forEach(function (p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); });
      var spanX = maxX - minX + Math.sqrt(3), spanZ = maxZ - minZ + 2;
      var hr = Math.min(c.w * 0.94 / spanX, (c.d - legendD) * 0.94 / spanZ);
      var cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      var maxS = Math.max.apply(null, list.map(function (x) { return Math.abs(x.swing); }).concat([1e-6]));
      var Lmax = Math.min(c.hc * 0.8, hr * 3.2);
      var tileH = Math.max(0.05, hr * 0.12);
      var zShift = -legendD / 2;
      list.forEach(function (it, i) {
        var p = pts[i];
        var x = (p[0] - cx) * hr, z = (p[1] - cz) * hr + zShift;
        var col = it.swing < 0 ? cols[0] : cols[1];
        var tile = it.color || (o.tint === false ? th.panel : mix(th.panel, col, 0.18));
        c.prim("cylinder", { position: P(x, c.base + tileH / 2, z), radius: hr * 0.95, height: tileH, color: tile, roughness: 0.7, geometry: { segmentsRadial: 6 }, receive: true });
        var L = Math.max(hr * 0.35, (Math.abs(it.swing) / maxS) * Lmax);
        var ang = RAD(o.angle || 45);
        var sgn = it.swing < 0 ? -1 : 1;
        var a = [x - sgn * Math.sin(ang) * L * 0.25, c.base + tileH, z];
        var b = [a[0] + sgn * Math.sin(ang) * L, a[1] + Math.cos(ang) * L, z];
        c.arrow(a, b, Math.max(0.012, hr * 0.06), col);
        c.label(fmt(Math.abs(it.swing), { prefix: "+", suffix: o.suffix != null ? o.suffix : "", decimals: o.decimals != null ? o.decimals : 1 }), P(b[0] + sgn * c.fs * 0.9, b[1] + c.fs * 0.5, z), { size: c.fs * 0.7, color: col, maxWidth: c.fs * 3.5 });
        c.label(it.label, P(x, c.base + tileH + 0.01, z + hr * 0.5), { face: "", rotation: [-90, 0, 0], size: Math.min(c.fs * 0.62, hr * 0.32), color: th.ink, bg: tile, maxWidth: hr * 1.6 });
      });
      var lz = c.d / 2 - legendD * 0.45;
      var lt = o.labels || ["Swing to Left", "Swing to Right"];
      c.arrow([-c.fs * 0.6, c.base + c.fs * 0.4, lz], [-c.fs * 2.8, c.base + c.fs * 0.4, lz], c.fs * 0.06, cols[0]);
      c.arrow([c.fs * 0.6, c.base + c.fs * 0.4, lz], [c.fs * 2.8, c.base + c.fs * 0.4, lz], c.fs * 0.06, cols[1]);
      c.label(lt[0], P(-c.fs * 5.6, c.base + c.fs * 0.5, lz), { size: c.fs * 0.7, color: cols[0], bg: th.plate, maxWidth: c.fs * 5 });
      c.label(lt[1], P(c.fs * 5.6, c.base + c.fs * 0.5, lz), { size: c.fs * 0.7, color: cols[1], bg: th.plate, maxWidth: c.fs * 5 });
      source(c);
      return finish(c, { regions: list.length });
    }

    // ───────────────────────── timeline ─────────────────────────
    function timeline(events, box, opts) {
      var c = begin("timeline", events, box, opts);
      var th = c.th, o = c.o;
      var list = (events || []).map(function (e) { return typeof e === "object" ? e : { label: String(e) }; });
      var n = Math.max(1, list.length);
      plate(c);
      titles(c, -c.d / 2);
      var rw = c.w * 0.96, rd = Math.min(c.d * 0.22, c.fs * 1.6);
      var rz = c.d * 0.12;
      c.prim("box", { position: P(0, c.base + 0.03, rz), width: rw, depth: rd, height: 0.06, color: o.ribbonColor || th.palette[0], roughness: 0.5, name: "Ribbon" });
      c.arrow([rw / 2 - 0.01, c.base + 0.03, rz], [rw / 2 + c.fs * 1.2, c.base + 0.03, rz], rd * 0.12, o.ribbonColor || th.palette[0]);
      var xs;
      var tvals = list.map(function (e) { var t = typeof e.date === "number" ? e.date : Date.parse(e.date); return isFinite(t) ? t : null; });
      if (o.scale === "time" && tvals.every(function (t) { return t != null; }) && n > 1) {
        var t0 = Math.min.apply(null, tvals), t1 = Math.max.apply(null, tvals);
        xs = tvals.map(function (t) { return -rw / 2 + rw * 0.06 + ((t - t0) / ((t1 - t0) || 1)) * rw * 0.88; });
      } else xs = list.map(function (e, i) { return -rw / 2 + rw * (n === 1 ? 0.5 : 0.06 + (0.88 * i) / (n - 1)); });
      var hA = c.hc * 0.42, hB = c.hc * 0.72;
      list.forEach(function (e, i) {
        var x = xs[i];
        var hl = !!e.highlight;
        var col = e.color || (hl ? th.highlight : th.ink);
        var ph = (i % 2 ? hB : hA) * (hl ? 1.06 : 1);
        c.prim("cylinder", { position: P(x, c.base + 0.08, rz), radius: rd * 0.42, height: 0.06, color: hl ? th.highlight : th.panel, roughness: 0.4, geometry: { segmentsRadial: 32 } });
        c.prim("cylinder", { position: P(x, c.base + ph / 2, rz - rd * 0.2), radius: Math.max(0.01, c.fs * 0.045), height: ph, color: col, roughness: 0.4, geometry: { segmentsRadial: 8 } });
        c.prim("sphere", { position: P(x, c.base + ph, rz - rd * 0.2), radius: c.fs * (hl ? 0.28 : 0.18), color: col, roughness: 0.35 });
        var txt = (e.date != null ? e.date + "\n" : "") + (e.label || "");
        c.label(txt, P(x, c.base + ph + c.fs * 1.4, rz - rd * 0.2), { size: c.fs * (hl ? 0.85 : 0.75), color: th.ink, bg: hl ? mix(th.labelBg, th.highlight, 0.25) : th.labelBg, maxWidth: Math.min(c.fs * 7, (rw / n) * 1.8) });
        if (e.note) c.label(e.note, P(x, c.base + 0.08, rz + rd * 0.5 + c.fs * 0.9), { face: "", rotation: [-80, 0, 0], size: c.fs * 0.55, color: th.muted, bg: th.plate, maxWidth: Math.min(c.fs * 6, rw / n) });
      });
      source(c);
      return finish(c, { events: list.length });
    }

    // ───────────────────────── process / flow ─────────────────────────
    function process(steps, box, opts) {
      var c = begin("process", steps, box, opts);
      var th = c.th, o = c.o;
      var list = (steps || []).map(function (s) { return typeof s === "object" ? s : { title: String(s) }; });
      var n = Math.max(1, list.length);
      plate(c, 0, o.loop ? c.fs * 1.5 : 0);
      titles(c, -c.d / 2);
      var slot = c.w / n, bw = slot * 0.6, bd = Math.min(c.d * 0.5, bw * 1.1);
      var anchors = [];
      var hStep = o.stairs === false ? 0 : c.hc * 0.06;
      var h0 = Math.max(0.12, c.hc * 0.1);
      list.forEach(function (s, i) {
        var x = -c.w / 2 + slot * (i + 0.5);
        var hgt = h0 + i * hStep;
        var col = s.color || (o.colorful ? th.palette[i % th.palette.length] : mix(th.palette[0], th.panel, 0.55 - (0.45 * i) / Math.max(1, n - 1)));
        c.prim("box", { position: P(x, c.base + hgt / 2, 0), width: bw, depth: bd, height: hgt, color: col, roughness: 0.5, name: "Step " + (i + 1) });
        c.label(String(i + 1), P(x, c.base + hgt / 2, bd / 2 + 0.012), { face: "", size: Math.min(hgt * 0.7, bw * 0.4), color: contrast(col, "#ffffff") > 2.6 ? "#ffffff" : "#1b1a17", bg: col, maxWidth: bw });
        var top = c.base + hgt;
        anchors.push(c.world([x, top, 0]));
        var txt = (s.title || "") + (s.text ? "\n" + s.text : "");
        c.label(txt, P(x, top + (o.modelRoom || 0) + c.fs * 1.8, 0), { size: c.fs * 0.58, maxWidth: slot * 0.95 });
        if (i < n - 1) {
          var ax = x + bw / 2 + slot * 0.06, bx = x + slot - bw / 2 - slot * 0.06;
          c.arrow([ax, c.base + 0.12, 0], [bx, c.base + 0.12, 0], Math.max(0.015, c.fs * 0.07), th.highlight);
        }
      });
      if (o.loop && n > 1) {
        var zb = -bd / 2 - c.fs * 0.9, y = c.base + 0.1, r = Math.max(0.015, c.fs * 0.06);
        var xL = -c.w / 2 + slot * 0.5, xR = c.w / 2 - slot * 0.5;
        c.seg([xR, y, -bd / 2], [xR, y, zb], r, th.highlight);
        c.seg([xR, y, zb], [xL, y, zb], r, th.highlight);
        c.arrow([xL, y, zb], [xL, y, -bd / 2 - 0.02], r, th.highlight);
        if (o.loopLabel) c.label(o.loopLabel, P(0, y + c.fs * 0.6, zb), { size: c.fs * 0.66, color: th.highlight, maxWidth: c.w * 0.5 });
      }
      source(c);
      return finish(c, { steps: list.length, anchors: anchors });
    }

    // ───────────────────────── versus (two-column comparison) ─────────────────────────
    function versus(left, right, box, opts) {
      var c = begin("versus", [left, right], box, opts);
      var th = c.th, o = c.o;
      var norm = function (side, i) {
        side = side || {};
        var r = side.rows ? side.rows.map(function (x) { return Array.isArray(x) ? { label: x[0], value: num(x[1], 0), display: x[2] } : x; })
          : (side.values || []).map(function (v, k) { return { label: (o.labels || [])[k] || "", value: num(v, 0) }; });
        return { name: side.name || (i ? "Right" : "Left"), color: side.color || th.palette[i], rows: r, note: side.note };
      };
      var L = norm(left, 0), Rr = norm(right, 1);
      var n = Math.max(L.rows.length, Rr.rows.length, 1);
      var bz = -c.d / 2 + 0.06;
      plate(c);
      titles(c, bz);
      backboard(c, bz, c.hc, c.w);
      var headH = c.fs * 2.6;
      var cw = Math.min(c.w * 0.28, c.fs * 8);
      var valW = c.fs * 3.2;
      var half = c.w / 2 - cw / 2 - valW;
      var rowH = (c.hc - headH - c.fs * 0.4) / n;
      var bh = Math.min(rowH * 0.56, c.fs * 1.9), bd = Math.min(c.d * 0.3, 0.5);
      var yh = c.base + c.hc - headH / 2;
      [L, Rr].forEach(function (s, i) {
        var sx = i ? 1 : -1;
        c.prim("box", { position: P(sx * (c.w / 4 + cw / 4), yh, bz + 0.05), width: c.w / 2 - cw / 2 - c.fs * 0.4, height: headH * 0.8, depth: 0.08, color: s.color, roughness: 0.5 });
        c.label(s.name, P(sx * (c.w / 4 + cw / 4), yh, bz + 0.1), { face: "", size: c.fs * 1.05, color: contrast(s.color, "#ffffff") > 2.6 ? "#ffffff" : "#1b1a17", bg: s.color, maxWidth: c.w / 2 - cw / 2 - c.fs });
      });
      c.prim("cylinder", { position: P(0, yh, bz + 0.12), rotation: [90, 0, 0], radius: headH * 0.48, height: 0.14, color: th.ink, roughness: 0.4, geometry: { segmentsRadial: 32 } });
      c.label("VS", P(0, yh, bz + 0.2), { face: "", size: c.fs * 0.95, color: th.board, bg: th.ink, maxWidth: headH });
      for (var i = 0; i < n; i++) {
        var a = L.rows[i] || { value: 0, label: "" }, b = Rr.rows[i] || { value: 0, label: "" };
        var y = c.base + c.hc - headH - c.fs * 0.2 - rowH * (i + 0.5);
        var mx = Math.max(Math.abs(a.value), Math.abs(b.value), 1e-9);
        var unit = (o.units || [])[i];
        c.label(a.label || b.label, P(0, y, bz + 0.02), { face: "", size: c.fs * 0.72, color: th.ink, bg: th.board, maxWidth: cw * 0.95 });
        [[a, L, -1], [b, Rr, 1]].forEach(function (t) {
          var v = t[0].value, side = t[1], sx = t[2];
          var wd = Math.max(0.02, (Math.abs(v) / mx) * half);
          var win = o.higherWins === false ? Math.abs(v) <= mx && Math.abs(v) === Math.min(Math.abs(a.value), Math.abs(b.value)) : Math.abs(v) === mx;
          var col = win ? side.color : mix(side.color, th.board, 0.5);
          var x0 = sx * (cw / 2);
          c.prim("box", { position: P(x0 + sx * wd / 2, y, bz + bd / 2 + 0.05), width: wd, height: bh, depth: bd, color: col, roughness: 0.45 });
          c.label(t[0].display || fmt(v, { prefix: o.prefix, suffix: unit != null ? unit : o.suffix, decimals: o.decimals }), P(x0 + sx * (wd + valW / 2), y, bz + bd + 0.08), { size: c.fs * 0.75, color: win ? th.ink : th.muted, maxWidth: valW });
        });
      }
      source(c);
      return finish(c, { rows: n });
    }

    // ───────────────────────── public api.charts ─────────────────────────
    function wrap(fn, name) {
      return function () {
        try {
          return fn.apply(null, arguments);
        } catch (e) {
          console.warn("[charts] " + name + " failed:", e);
          if (api && api._warnings) api._warnings.push("charts." + name + ": " + (e && e.message));
          return null;
        }
      };
    }
    // versus(left, right, box, opts) has two data args; all others are (data, box, opts)
    var out = {
      statCards: wrap(statCards, "statCards"),
      bar: wrap(bar, "bar"),
      column: wrap(column, "column"),
      ranking: wrap(ranking, "ranking"),
      line: wrap(line, "line"),
      donut: wrap(donut, "donut"),
      pie: wrap(pie, "pie"),
      waffle: wrap(waffle, "waffle"),
      bubbles: wrap(bubbles, "bubbles"),
      choroplethMap: wrap(choroplethMap, "choroplethMap"),
      electionNeedle: wrap(electionNeedle, "electionNeedle"),
      seatBar: wrap(seatBar, "seatBar"),
      swingArrows: wrap(swingArrows, "swingArrows"),
      timeline: wrap(timeline, "timeline"),
      process: wrap(process, "process"),
      versus: wrap(versus, "versus"),
      /** Default theme for later charts: "light" (paper) or "dark" (studio). */
      setTheme: function (name) { if (THEMES[name]) defaults.theme = name; return defaults.theme; },
      /** Effective colours {plate, panel, ink, muted, highlight, palette[] …} (brand-aware). */
      colors: function (opts) { return themeFor(opts || {}); },
      /** Chart types. */
      list: function () { return ["statCards", "bar", "column", "ranking", "line", "donut", "pie", "waffle", "bubbles", "choroplethMap", "electionNeedle", "seatBar", "swingArrows", "timeline", "process", "versus"]; },
      format: fmt,
      mix: mix,
    };
    return out;
  }

  IAS.charts = {
    version: 1,
    /** Called by templates/api.js: api.charts = IAS.charts.create(api). */
    create: create,
    themes: THEMES,
    format: fmt,
  };
})();
