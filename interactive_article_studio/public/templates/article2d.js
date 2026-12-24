/* templates/article2d.js — "2D version" of any template (IAS.article2d).
 *
 * A template is always built as today (3D scene, camera paths, captions). For the 2D version
 * IAS.templates.apply(id, {mode: "2d"}) then calls IAS.article2d.convert(), which rewrites the
 * article so the published page needs no WebGL / A-Frame at all:
 *   - every 3D section (camera path + captions over the scene) becomes a "sticky picture"
 *     section: layout "sticky-split" with data.side = "full" — one full-width picture pinned
 *     behind the captions, crossfading to the next picture at each caption. The pictures are
 *     stills of the template's own 3D scene, rendered once here in the editor at each caption's
 *     camera pose (middle frame of the caption). 3D labels in view are part of the still.
 *   - a caption whose view is mostly one chart (templates/charts.js) gets a flat SVG chart of the
 *     same data instead of a still (direct labels, one accent colour, others grey).
 *   - a title card / closing that showed the live scene gets a still of that pose.
 *   - articleStructure.articleMode = "2d" (saved with the project): the article export then
 *     leaves out A-Frame, three.js, effects and splat code (index.html exportCompleteArticleWithName).
 * Pictures are saved through the studio server (/api/upload → uploads/…); without a server
 * (static hosting, file://) they are kept as data: URLs so they survive save, reload and export.
 *
 * API
 *   IAS.article2d.is2D()                     true when the open project is a 2D article
 *   IAS.article2d.wrapCharts(api)            record chart calls of a build (before def.build)
 *   IAS.article2d.convert({charts, log})     Promise<{steps, pictures, charts, sections}>
 *   IAS.article2d.chartSVG(type, args, colors)  flat SVG markup of one chart (string or null)
 *   IAS.article2d.still(frameOrPose, opts)   Promise<src>: one still of the scene (build2d ctx.still;
 *                                            see the comment above still()); restoreCamera() after
 *   IAS.article2d.preferredMode() / setPreferredMode("3d"|"2d")   gallery choice (localStorage)
 * Plain JavaScript, classic script, no build step. Loaded by templates/index.js.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.article2d) return;

  var PREF_KEY = "ias.tpl.version";
  var W = 1600, H = 1000; // stills: 16:10
  var CW = 1200, CH = 1000; // chart SVGs: near-square (desktop); phones get a 800×1100 portrait copy

  /* ───────────────────────── helpers ───────────────────────── */
  function AS() {
    try { return typeof articleStructure !== "undefined" ? articleStructure : null; } catch (e) { return null; } // eslint-disable-line no-undef
  }
  function sceneEl() { return document.querySelector("a-scene"); }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return e && e.components ? e.components["camera-movement-recorder"] : null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return e && e.components ? e.components["scroll-animator"] : null;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function plain(html) {
    return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
  }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  // next animation frame, or a short timeout when the tab is hidden (rAF pauses there)
  function frame() {
    return new Promise(function (res) {
      var done = false;
      var fin = function () { if (!done) { done = true; res(); } };
      requestAnimationFrame(fin);
      setTimeout(fin, 120);
    });
  }
  async function frames(n) { for (var i = 0; i < n; i++) await frame(); }

  function is2D() { var a = AS(); return !!(a && a.articleMode === "2d"); }
  function preferredMode() { return lsGet(PREF_KEY) === "2d" ? "2d" : "3d"; }
  function setPreferredMode(m) { lsSet(PREF_KEY, m === "2d" ? "2d" : "3d"); }

  /* ───────────────────────── colours ───────────────────────── */
  function hexRgb(h) {
    h = String(h || "#888888").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h.slice(0, 6), 16);
    if (!isFinite(n)) n = 0x888888;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) {
    var A = hexRgb(a), B = hexRgb(b);
    return "#" + [0, 1, 2].map(function (i) { var v = Math.round(A[i] + (B[i] - A[i]) * t); return (v < 16 ? "0" : "") + clamp(v, 0, 255).toString(16); }).join("");
  }
  function lum(h) {
    var c = hexRgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function onColor(bg) { return lum(bg) > 0.4 ? "#1b1a17" : "#ffffff"; }
  var FALLBACK_TH = {
    plate: "#efebe4", panel: "#ffffff", board: "#fbfaf7", ink: "#1b1a17", muted: "#6b6358",
    grid: "#dcd5c9", axis: "#9a9183", neutral: "#bdb5a8", highlight: "#d6452f", labelBg: "#ffffff",
    up: "#2f8f57", down: "#c23b26",
    palette: ["#2e8c99", "#c99a2e", "#d6452f", "#3f6fb5", "#5b9a4a", "#8a5aa8", "#8c7851", "#1f6e79"],
  };

  /* ───────────────────────── chart capture ───────────────────────── */
  var CHART_TYPES = ["statCards", "bar", "column", "ranking", "line", "donut", "pie", "waffle", "bubbles", "choroplethMap", "electionNeedle", "seatBar", "swingArrows", "timeline", "process", "versus"];
  var captured = [];
  function wrapCharts(api) {
    captured = [];
    var C = api && api.charts;
    if (!C || C.__ias2d) return captured;
    CHART_TYPES.forEach(function (t) {
      var fn = C[t];
      if (typeof fn !== "function") return;
      C[t] = function () {
        var args = Array.prototype.slice.call(arguments);
        var g = fn.apply(this, args);
        try {
          var nData = t === "versus" ? 2 : 1;
          var merged = {};
          [args[nData], args[nData + 1]].forEach(function (x) { if (x && typeof x === "object" && !Array.isArray(x)) for (var k in x) merged[k] = x[k]; });
          if (g) captured.push({ type: t, args: clone(args), opts: clone(merged), colors: clone(C.colors ? C.colors(merged) : FALLBACK_TH), group: g });
        } catch (e) { console.warn("[IAS.article2d] chart capture failed", e); }
        return g;
      };
    });
    C.__ias2d = true;
    return captured;
  }

  /* ───────────────────────── SVG charts ───────────────────────── */
  var SERIF = "Georgia, 'Times New Roman', serif";
  var SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
  function T(x, y, s, o) {
    o = o || {};
    return '<text x="' + r1(x) + '" y="' + r1(y) + '" font-family="' + (o.serif ? SERIF : SANS) + '" font-size="' + (o.size || 34) + '"' +
      (o.weight ? ' font-weight="' + o.weight + '"' : "") + ' fill="' + (o.fill || "#1b1a17") + '"' +
      (o.anchor ? ' text-anchor="' + o.anchor + '"' : "") + (o.base ? ' dominant-baseline="' + o.base + '"' : "") + ">" + esc(s) + "</text>";
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function R(x, y, w, h, fill, rx) { return '<rect x="' + r1(x) + '" y="' + r1(y) + '" width="' + r1(Math.max(0, w)) + '" height="' + r1(Math.max(0, h)) + '" fill="' + fill + '"' + (rx ? ' rx="' + rx + '"' : "") + "/>"; }
  function wrapText(s, size, maxW, maxLines) {
    var words = String(s == null ? "" : s).split(/\s+/).filter(Boolean), lines = [], line = "";
    var per = Math.max(4, Math.floor(maxW / (size * 0.54)));
    words.forEach(function (w) {
      if (!line) line = w;
      else if ((line + " " + w).length <= per) line += " " + w;
      else { lines.push(line); line = w; }
    });
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.;:]*$/, "") + "…"; }
    return lines;
  }
  function TL(x, y, s, o, maxW, maxLines, lh) {
    var lines = wrapText(s, o.size || 34, maxW, maxLines);
    var out = "";
    lines.forEach(function (ln, i) { out += T(x, y + i * (lh || (o.size || 34) * 1.2), ln, o); });
    return { svg: out, lines: lines.length };
  }
  function fmt(v, o) {
    o = o || {};
    v = num(v, 0);
    var d = o.decimals != null ? o.decimals : Math.abs(v) < 10 && Math.round(v) !== v ? 1 : 0;
    var s;
    try { s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); } catch (e) { s = Math.abs(v).toFixed(d); }
    return (v < 0 ? "−" : o.signed && v > 0 ? "+" : "") + (o.prefix || "") + s + (o.suffix || "");
  }
  function rows(data) {
    if (!data) return [];
    if (!Array.isArray(data)) return Object.keys(data).map(function (k) { return { label: k, value: num(data[k], 0) }; });
    return data.map(function (d, i) {
      if (Array.isArray(d)) return { label: String(d[0]), value: num(d[1], 0), color: d[2], display: d[3] };
      if (typeof d === "number") return { label: String(i + 1), value: d };
      var o = {};
      for (var k in d) o[k] = d[k];
      o.label = String(d.label != null ? d.label : d.name != null ? d.name : i + 1);
      o.value = num(d.value != null ? d.value : d.seats != null ? d.seats : d.v, 0);
      return o;
    });
  }
  function isHl(o, it, i) {
    var h = o.highlight;
    if (h == null) return !!it.highlight;
    if (!Array.isArray(h)) h = [h];
    return h.some(function (x) { return x === i || String(x) === it.label; }) || !!it.highlight;
  }
  // frame: background, title, subtitle, source; returns {svg, top, bottom}
  function frameSVG(th, o, extraTitle) {
    var out = R(0, 0, CW, CH, th.board || th.panel || "#ffffff");
    var y = 84;
    var title = o.title || extraTitle || "";
    if (title) {
      var t = TL(60, y, title, { size: 52, weight: 700, serif: true, fill: th.ink }, CW - 120, 2, 60);
      out += t.svg;
      y += t.lines * 60;
    }
    if (o.subtitle) {
      var s = TL(60, y + 4, o.subtitle, { size: 34, fill: th.muted }, CW - 120, 2, 42);
      out += s.svg;
      y += s.lines * 42 + 4;
    }
    var bottom = CH - 40;
    if (o.source) {
      out += T(60, CH - 36, o.source, { size: 28, fill: th.muted });
      bottom = CH - 84;
    }
    return { svg: out, top: y + 30, bottom: bottom };
  }
  function color(th, i) { var p = th.palette || FALLBACK_TH.palette; return p[i % p.length]; }

  var R2D = {
    statCards: function (a, o, th) {
      var items = (a[0] || []).map(function (x) { return typeof x === "object" ? x : { value: x }; });
      var f = frameSVG(th, o);
      var out = f.svg, n = Math.max(1, items.length);
      var cols = n <= 3 ? n : Math.ceil(n / 2), nr = Math.ceil(n / cols);
      var gap = 28, x0 = 60, w = (CW - 120 - gap * (cols - 1)) / cols;
      var h = Math.min(360, (f.bottom - f.top - gap * (nr - 1)) / nr);
      items.forEach(function (it, i) {
        var cx = x0 + (i % cols) * (w + gap), cy = f.top + Math.floor(i / cols) * (h + gap);
        var col = it.color || (it.highlight ? th.highlight : color(th, i));
        out += R(cx, cy, w, h, th.panel || "#fff", 14) + R(cx, cy, w, 10, it.highlight ? th.highlight : col, 0);
        var vt = it.display != null ? String(it.display) : fmt(it.value, { prefix: it.prefix, suffix: it.suffix, decimals: it.decimals });
        var big = Math.min(110, (w * 0.9) / Math.max(3, vt.length * 0.58));
        out += T(cx + w / 2, cy + h * 0.42, vt, { size: big, weight: 700, serif: true, anchor: "middle", fill: it.highlight ? th.highlight : th.ink });
        if (it.label) out += TL(cx + w / 2, cy + h * 0.42 + 56, it.label, { size: 34, anchor: "middle", fill: th.ink }, w - 40, 2, 40).svg;
        var note = it.note || (it.delta != null ? fmt(it.delta, { signed: true, suffix: it.deltaSuffix || "", decimals: it.deltaDecimals }) + (it.deltaLabel ? " " + it.deltaLabel : "") : "");
        if (note) {
          var nc = it.delta != null ? ((it.delta >= 0) === (it.goodWhen !== "down") ? th.up : th.down) : th.muted;
          out += T(cx + w / 2, cy + h - 28, note, { size: 30, anchor: "middle", fill: nc });
        }
      });
      return out;
    },
    bar: function (a, o, th) {
      var list = rows(a[0]);
      if (o.sorted !== false && o.sorted !== undefined) list.sort(function (p, q) { return o.sorted === "asc" ? p.value - q.value : q.value - p.value; });
      var anyHl = list.some(function (it, i) { return isHl(o, it, i); });
      var colOf = function (it, i) {
        if (it.color) return it.color;
        if (anyHl) return isHl(o, it, i) ? th.highlight : th.neutral;
        return o.colorBy === "category" ? color(th, i) : o.color || color(th, 0);
      };
      var f = frameSVG(th, o), out = f.svg, n = Math.max(1, list.length);
      var mx = o.max != null ? o.max : Math.max.apply(null, list.map(function (x) { return Math.abs(x.value); }).concat([1e-9]));
      var vertical = !o.horizontal && n <= 6;
      if (vertical) {
        var slot = (CW - 120) / n, bw = Math.min(slot * 0.62, 180), base = f.bottom - 90, ph = base - f.top - 60;
        out += R(60, base, CW - 120, 3, th.axis);
        list.forEach(function (it, i) {
          var x = 60 + slot * (i + 0.5), h = (Math.abs(it.value) / mx) * ph;
          out += R(x - bw / 2, base - h, bw, h, colOf(it, i), 3);
          out += T(x, base - h - 16, it.display || fmt(it.value, o), { size: 36, weight: 700, anchor: "middle", fill: isHl(o, it, i) ? th.highlight : th.ink });
          out += TL(x, base + 44, it.label, { size: 32, anchor: "middle", fill: th.ink }, slot - 10, 2, 36).svg;
        });
      } else {
        var labW = 340, valW = 150, px = 60 + labW, pw = CW - 120 - labW - valW;
        var rowH = (f.bottom - f.top) / n, bh = Math.min(rowH * 0.62, 64);
        list.forEach(function (it, i) {
          var y = f.top + rowH * (i + 0.5), w = Math.max(2, (Math.abs(it.value) / mx) * pw);
          out += TL(px - 20, y + 11 - (it.label.length > 18 ? 18 : 0), it.label, { size: Math.min(34, rowH * 0.5), anchor: "end", fill: th.ink }, labW - 30, 2, 36).svg;
          out += R(px, y - bh / 2, w, bh, colOf(it, i), 3);
          out += T(px + w + 14, y + 12, it.display || fmt(it.value, o), { size: Math.min(34, rowH * 0.5), weight: 700, fill: isHl(o, it, i) ? th.highlight : th.ink });
        });
      }
      return out;
    },
    column: function (a, o, th) { var p = {}; for (var k in o) p[k] = o[k]; p.horizontal = false; return R2D.bar(a, p, th); },
    ranking: function (a, o, th) {
      var list = rows(a[0]).sort(function (p, q) { return o.ascending ? p.value - q.value : q.value - p.value; });
      if (o.limit) list = list.slice(0, o.limit);
      var f = frameSVG(th, o), out = f.svg, n = Math.max(1, list.length);
      var MED = ["#d8b13a", "#c3cad1", "#c07a45"];
      var rankW = 90, labW = 320, valW = 140, px = 60 + rankW + labW, pw = CW - 120 - rankW - labW - valW;
      var mx = Math.max.apply(null, list.map(function (x) { return x.value; }).concat([1e-9]));
      var rowH = (f.bottom - f.top) / n, bh = Math.min(rowH * 0.6, 60), fs = Math.min(34, rowH * 0.5);
      list.forEach(function (it, i) {
        var y = f.top + rowH * (i + 0.5);
        if (i < 3 && o.medals !== false) out += '<circle cx="' + (60 + 34) + '" cy="' + r1(y) + '" r="' + r1(Math.min(26, rowH * 0.36)) + '" fill="' + MED[i] + '"/>';
        out += T(60 + 34, y + fs * 0.36, String(i + 1), { size: fs, weight: 700, anchor: "middle", fill: i < 3 ? "#1b1a17" : th.muted });
        out += TL(px - 20, y + fs * 0.36, it.label, { size: fs, anchor: "end", fill: th.ink }, labW - 20, 1).svg;
        var w = Math.max(2, (it.value / mx) * pw);
        out += R(px, y - bh / 2, w, bh, it.color || (i === 0 ? th.highlight : th.neutral), 3);
        out += T(px + w + 14, y + fs * 0.36, it.display || fmt(it.value, o), { size: fs, weight: 700, fill: i === 0 ? th.highlight : th.ink });
      });
      return out;
    },
    line: function (a, o, th) {
      var series = a[0], S;
      if (Array.isArray(series) && typeof series[0] === "number") S = [{ name: o.seriesName || "", values: series }];
      else S = (Array.isArray(series) ? series : [series]).map(function (s) { return Array.isArray(s) ? { name: "", values: s } : s || {}; });
      var n = Math.max.apply(null, S.map(function (s) { return (s.values || []).length; }).concat([2]));
      var all = [];
      S.forEach(function (s) { (s.values || []).forEach(function (v) { if (v != null && isFinite(v)) all.push(+v); }); });
      var mn = o.min != null ? o.min : Math.min.apply(null, all), mxv = o.max != null ? o.max : Math.max.apply(null, all);
      if (o.zeroBase !== false && mn >= 0 && o.min == null) mn = 0;
      if (mxv === mn) mxv = mn + 1;
      var f = frameSVG(th, o), out = f.svg;
      var named = S.some(function (s) { return s.name; });
      var x0 = 170, x1 = CW - (named ? 250 : 70), y0 = f.bottom - 70, y1 = f.top + 40;
      var xOf = function (i) { return x0 + (n === 1 ? (x1 - x0) / 2 : (i / (n - 1)) * (x1 - x0)); };
      var yOf = function (v) { return y0 - ((v - mn) / (mxv - mn)) * (y0 - y1); };
      [mn, (mn + mxv) / 2, mxv].forEach(function (t) {
        out += R(x0, yOf(t), x1 - x0, 2, th.grid);
        out += T(x0 - 16, yOf(t) + 11, fmt(t, { prefix: o.prefix, suffix: o.suffix, decimals: o.tickDecimals != null ? o.tickDecimals : Math.abs(t) < 10 && Math.round(t) !== t ? 1 : 0 }), { size: 30, anchor: "end", fill: th.muted });
      });
      var labels = o.labels || [], every = Math.max(1, Math.ceil(n / 5));
      for (var i = 0; i < n; i++) {
        if (labels[i] == null || (i % every && i !== n - 1 && i !== o.highlightIndex)) continue;
        out += T(xOf(i), y0 + 46, labels[i], { size: 30, anchor: "middle", fill: i === o.highlightIndex ? th.highlight : th.muted });
      }
      S.forEach(function (s, si) {
        var col = s.color || (S.length === 1 ? o.color || th.highlight : si === 0 ? th.highlight : th.neutral);
        var pts = [];
        (s.values || []).forEach(function (v, k) { if (v != null && isFinite(v)) pts.push([xOf(k), yOf(+v), k, +v]); });
        out += '<polyline fill="none" stroke="' + col + '" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" points="' + pts.map(function (p) { return r1(p[0]) + "," + r1(p[1]); }).join(" ") + '"/>';
        pts.forEach(function (p) {
          var hi = p[2] === o.highlightIndex && (o.highlightSeries == null || o.highlightSeries === si);
          if (hi) {
            out += '<circle cx="' + r1(p[0]) + '" cy="' + r1(p[1]) + '" r="14" fill="' + th.highlight + '" stroke="' + (th.board || "#fff") + '" stroke-width="4"/>';
            var note = o.highlightNote || ((labels[p[2]] ? labels[p[2]] + ": " : "") + fmt(p[3], o));
            var nx = clamp(p[0], x0 + 160, x1 - 160);
            out += TL(nx, Math.max(f.top + 20, p[1] - 70), note, { size: 32, weight: 700, anchor: "middle", fill: th.ink }, 420, 2, 38).svg;
          }
        });
        if (pts.length) {
          var last = pts[pts.length - 1];
          out += '<circle cx="' + r1(last[0]) + '" cy="' + r1(last[1]) + '" r="10" fill="' + col + '"/>';
          if (s.name) out += TL(last[0] + 22, last[1] + 10 + (S.length > 1 ? (si - (S.length - 1) / 2) * 40 : 0), s.name + " " + fmt(last[3], o), { size: 30, weight: 700, fill: col }, 220, 2, 34).svg;
        }
      });
      return out;
    },
    donut: function (a, o, th, pie) {
      var list = rows(a[0]);
      var total = list.reduce(function (s, x) { return s + Math.max(0, x.value); }, 0) || 1;
      var f = frameSVG(th, o), out = f.svg;
      var tall = CH > CW; // portrait (phone): ring on top, legend below
      var legendRows = Math.min(96, 560 / Math.max(1, list.length));
      var cy = tall ? f.top + Math.min(250, (f.bottom - f.top - list.length * legendRows) / 2 - 10) + 10 : (f.top + f.bottom) / 2;
      var rr = tall ? Math.min(250, (f.bottom - f.top - list.length * legendRows) / 2 - 10) : Math.min(250, (f.bottom - f.top) / 2 - 10);
      var cx = tall ? CW / 2 : 60 + rr + 10;
      var inner = pie || o.pie ? 0 : rr * 0.58;
      var cum = -90;
      list.forEach(function (it, i) {
        var span = (Math.max(0, it.value) / total) * 360;
        var hl = isHl(o, it, i);
        var col = it.color || color(th, i);
        var a0 = cum, a1 = cum + span;
        cum = a1;
        var mid = (a0 + a1) / 2 * Math.PI / 180, off = hl ? 18 : 0;
        var ox = Math.cos(mid) * off, oy = Math.sin(mid) * off;
        out += '<path d="' + arcPath(cx + ox, cy + oy, rr, inner, a0, a1) + '" fill="' + col + '" stroke="' + (th.board || "#fff") + '" stroke-width="4"/>';
      });
      if (o.centerLabel && inner) out += TL(cx, cy - 10, o.centerLabel, { size: 34, weight: 700, anchor: "middle", fill: th.ink }, inner * 1.6, 3, 40).svg;
      var lx = tall ? 60 : cx + rr + 70, rowH = tall ? legendRows : Math.min(96, (f.bottom - f.top) / Math.max(1, list.length));
      var ly = tall ? cy + rr + 40 + rowH / 2 : cy - (rowH * list.length) / 2 + rowH / 2;
      list.forEach(function (it, i) {
        var y = ly + i * rowH, col = it.color || color(th, i), hl = isHl(o, it, i);
        var pct = Math.round((Math.max(0, it.value) / total) * 1000) / 10;
        out += R(lx, y - 20, 34, 34, col, 6);
        out += T(lx + 52, y + 8, fmt(pct, { decimals: pct < 10 && pct % 1 ? 1 : 0, suffix: "%" }), { size: 36, weight: 700, fill: hl ? th.highlight : th.ink });
        out += TL(lx + 180, y + 8, it.label + (o.showValues ? " (" + fmt(it.value, o) + ")" : ""), { size: 32, fill: th.ink, weight: hl ? 700 : 400 }, CW - 60 - lx - 180, 2, 36).svg;
      });
      return out;
    },
    pie: function (a, o, th) { return R2D.donut(a, o, th, true); },
    waffle: function (a, o, th) {
      var units = a[0], cats;
      if (typeof units === "number") cats = [{ label: o.label || "", value: units, color: o.color || th.highlight }];
      else cats = rows(units);
      var filled = cats.reduce(function (s, x) { return s + Math.max(0, Math.round(x.value)); }, 0);
      var total = Math.min(400, Math.max(filled, Math.round(num(o.total, filled))));
      var f = frameSVG(th, o), out = f.svg;
      var top = f.top + (o.caption ? 60 : 0);
      if (o.caption) out += TL(60, f.top + 16, o.caption, { size: 36, weight: 700, fill: th.ink }, CW - 120, 1).svg;
      var legendH = 70;
      var areaW = CW - 120, areaH = f.bottom - top - legendH;
      var cols = o.cols || Math.max(1, Math.round(Math.sqrt((total * areaW) / areaH)));
      var nrows = Math.ceil(total / cols);
      var cell = Math.min(areaW / cols, areaH / nrows);
      var gx = 60 + (areaW - cell * cols) / 2;
      top += Math.max(0, (areaH - cell * nrows) / 2); // centre the grid in its area
      var colorOf = [];
      cats.forEach(function (ct, i) { var c = ct.color || (cats.length === 1 ? th.highlight : color(th, i)); for (var k = 0; k < Math.round(ct.value); k++) colorOf.push(c); });
      var rest = o.restColor || th.neutral;
      for (var u = 0; u < total; u++) {
        var x = gx + (u % cols) * cell, y = top + Math.floor(u / cols) * cell, c = colorOf[u] || rest;
        if (o.icon === "person") {
          out += '<circle cx="' + r1(x + cell / 2) + '" cy="' + r1(y + cell * 0.26) + '" r="' + r1(cell * 0.17) + '" fill="' + c + '"/>' + R(x + cell * 0.28, y + cell * 0.46, cell * 0.44, cell * 0.46, c, cell * 0.12);
        } else out += R(x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84, c, Math.max(2, cell * 0.12));
      }
      var items = cats.filter(function (x) { return x.label; }).map(function (x, i) { return { label: x.label + " (" + Math.round(x.value) + ")", color: x.color || (cats.length === 1 ? th.highlight : color(th, i)) }; });
      if (o.restLabel) items.push({ label: o.restLabel + " (" + (total - filled) + ")", color: rest });
      var lw = (CW - 120) / Math.max(1, items.length);
      items.forEach(function (it, i) {
        var x = 60 + lw * i, y = f.bottom - 26;
        out += R(x, y - 26, 30, 30, it.color, 5) + TL(x + 42, y, it.label, { size: 30, fill: th.ink }, lw - 50, 1).svg;
      });
      return out;
    },
    bubbles: function (a, o, th) {
      var list = rows(a[0]).sort(function (p, q) { return q.value - p.value; });
      var f = frameSVG(th, o), out = f.svg, n = list.length;
      if (!n) return out;
      var perRow = n <= 4 ? n : Math.ceil(n / 2), nr = Math.ceil(n / perRow);
      var slotW = (CW - 120) / perRow, slotH = (f.bottom - f.top) / nr;
      var rMax = Math.min(slotW / 2 - 8, slotH / 2 - 50);
      var vMax = Math.max(1e-9, list[0].value);
      list.forEach(function (it, i) {
        var r = Math.max(10, Math.sqrt(Math.max(0, it.value) / vMax) * rMax);
        var cx = 60 + slotW * ((i % perRow) + 0.5), cy = f.top + slotH * Math.floor(i / perRow) + slotH / 2 - 30;
        var col = it.color || (isHl(o, it, i) ? th.highlight : i === 0 && o.highlight == null ? th.highlight : th.neutral);
        out += '<circle cx="' + r1(cx) + '" cy="' + r1(cy + rMax - r) + '" r="' + r1(r) + '" fill="' + col + '"/>';
        out += T(cx, cy + rMax + 40, it.display || fmt(it.value, o), { size: 34, weight: 700, anchor: "middle", fill: th.ink });
        out += TL(cx, cy + rMax + 78, it.label, { size: 30, anchor: "middle", fill: th.muted }, slotW - 16, 1).svg;
      });
      return out;
    },
    choroplethMap: function (a, o, th) {
      // a fictional map reads best as a ranked list in 2D
      var list = rows(a[0]).sort(function (p, q) { return q.value - p.value; });
      var p = {}; for (var k in o) p[k] = o[k];
      p.horizontal = true; p.sorted = false;
      if (!p.subtitle) p.subtitle = o.legendTitle || "";
      var vmin = Math.min.apply(null, list.map(function (x) { return x.value; })), vmax = Math.max.apply(null, list.map(function (x) { return x.value; }));
      var hue = o.color || color(th, 0);
      return R2D.bar([list.map(function (x) { return { label: x.label, value: x.value, color: mix(th.neutral, hue, 0.25 + 0.75 * ((x.value - vmin) / ((vmax - vmin) || 1))) }; })], p, th);
    },
    electionNeedle: function (a, o, th) {
      var spec = a[0] || {};
      var range = spec.range || o.range || [-20, 20], labels = spec.labels || o.labels || ["Left", "Right"];
      var cols = spec.colors || o.colors || [color(th, 0), color(th, 1)], value = num(spec.value, 0);
      var f = frameSVG(th, o), out = f.svg;
      var cx = CW / 2, cy = f.bottom - 200, rr = Math.min(420, cy - f.top - 40);
      var tOf = function (v) { return clamp((v - range[0]) / (range[1] - range[0]), 0, 1); };
      var ang = function (v) { return 180 + 180 * tOf(v); };
      out += '<path d="' + arcPath(cx, cy, rr, rr * 0.62, 180, 270) + '" fill="' + mix(cols[0], th.board || "#fff", 0.35) + '"/>';
      out += '<path d="' + arcPath(cx, cy, rr, rr * 0.62, 270, 360) + '" fill="' + mix(cols[1], th.board || "#fff", 0.35) + '"/>';
      var band = spec.band || o.band;
      if (band) out += '<path d="' + arcPath(cx, cy, rr + 16, rr * 0.62 - 16, ang(band[0]), ang(band[1])) + '" fill="none" stroke="' + th.ink + '" stroke-width="4" stroke-dasharray="10 8"/>';
      var na = ang(value) * Math.PI / 180;
      out += '<line x1="' + cx + '" y1="' + cy + '" x2="' + r1(cx + Math.cos(na) * rr * 0.95) + '" y2="' + r1(cy + Math.sin(na) * rr * 0.95) + '" stroke="' + th.ink + '" stroke-width="10" stroke-linecap="round"/>';
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="20" fill="' + th.ink + '"/>';
      out += T(cx - rr, cy + 54, labels[0], { size: 36, weight: 700, fill: cols[0] }) + T(cx + rr, cy + 54, labels[1], { size: 36, weight: 700, anchor: "end", fill: cols[1] });
      out += T(cx, f.top + 10 > cy - rr - 30 ? f.top + 10 : cy - rr - 30, "Even", { size: 28, anchor: "middle", fill: th.muted });
      var vt = spec.valueLabel || (value === 0 ? "Too close to call" : (value < 0 ? labels[0] : labels[1]) + " " + fmt(Math.abs(value), { prefix: "+", suffix: o.suffix, decimals: o.decimals != null ? o.decimals : 1 }));
      out += T(cx, cy + 120, vt, { size: 48, weight: 700, anchor: "middle", serif: true, fill: th.ink });
      if (spec.note) out += TL(cx, cy + 170, spec.note, { size: 28, anchor: "middle", fill: th.muted }, CW - 160, 1).svg;
      return out;
    },
    seatBar: function (a, o, th) {
      var list = rows(a[0]).map(function (p, i) { p.color = p.color || color(th, i); p.value = Math.max(0, Math.round(p.value)); return p; });
      var total = list.reduce(function (s, p) { return s + p.value; }, 0);
      var majority = o.majority || Math.floor(total / 2) + 1;
      var f = frameSVG(th, o), out = f.svg;
      var legendH = 80, cx = CW / 2, cy = f.bottom - legendH - 20;
      var Rr = Math.min((CW - 160) / 2, cy - f.top - 20), r0 = Rr * 0.42, best = null;
      for (var nr = 1; nr <= 14; nr++) {
        var radii = [];
        for (var k = 0; k < nr; k++) radii.push(nr === 1 ? (r0 + Rr) / 2 : r0 + (k * (Rr - r0)) / (nr - 1));
        var sum = radii.reduce(function (x, y) { return x + y; }, 0);
        var counts = radii.map(function (q) { return Math.max(1, Math.round((total * q) / sum)); });
        counts[counts.length - 1] += total - counts.reduce(function (x, y) { return x + y; }, 0);
        if (counts[counts.length - 1] < 1) continue;
        var gapR = nr > 1 ? (Rr - r0) / (nr - 1) : Rr - r0, arc = (Math.PI * radii[0]) / Math.max(1, counts[0] - 1);
        var score = Math.abs(Math.log(arc / gapR));
        if (!best || score < best.score) best = { radii: radii, counts: counts, score: score, gap: Math.min(gapR, arc) };
      }
      var seats = [];
      if (best) best.radii.forEach(function (q, k) { for (var j = 0; j < best.counts[k]; j++) seats.push({ a: best.counts[k] === 1 ? Math.PI / 2 : Math.PI - (j * Math.PI) / (best.counts[k] - 1), r: q }); });
      seats.sort(function (p, q) { return q.a - p.a || p.r - q.r; });
      var sr = best ? best.gap * 0.4 : 8, idx = 0;
      list.forEach(function (p) { for (var s = 0; s < p.value && idx < seats.length; s++, idx++) { var st = seats[idx]; out += '<circle cx="' + r1(cx + Math.cos(st.a) * st.r) + '" cy="' + r1(cy - Math.sin(st.a) * st.r) + '" r="' + r1(sr) + '" fill="' + p.color + '"/>'; } });
      var lead = list.slice().sort(function (p, q) { return q.value - p.value; })[0];
      var cl = o.centerLabel ? String(o.centerLabel).split("\n") : lead ? [lead.label, lead.value + " of " + total + " seats"] : [];
      if (cl[0]) out += T(cx, cy - 50, cl[0], { size: 36, weight: 700, anchor: "middle", fill: th.ink });
      if (cl[1]) out += T(cx, cy - 6, cl[1], { size: 30, anchor: "middle", fill: th.muted });
      out += T(cx, cy - Rr - sr - 14, "Majority: " + majority, { size: 28, anchor: "middle", fill: th.muted });
      var lw = (CW - 120) / Math.max(1, list.length);
      list.forEach(function (p, i) { var x = 60 + lw * i, y = f.bottom - 20; out += R(x, y - 26, 30, 30, p.color, 15) + TL(x + 42, y, p.label + " " + p.value, { size: 28, fill: th.ink }, lw - 50, 1).svg; });
      return out;
    },
    swingArrows: function (a, o, th) {
      var list = (a[0] || []).map(function (r, i) {
        if (Array.isArray(r)) return { label: String(r[0]), swing: num(r[1], 0) };
        return { label: String(r.label != null ? r.label : r.name != null ? r.name : i + 1), swing: num(r.swing != null ? r.swing : r.value, 0) };
      }).sort(function (p, q) { return p.swing - q.swing; });
      var cols = o.colors || [color(th, 0), color(th, 1)], lt = o.labels || ["Swing to Left", "Swing to Right"];
      var f = frameSVG(th, o), out = f.svg;
      var top = f.top + 56, cx = CW / 2, half = (CW - 120) / 2 - 150;
      out += T(cx - 20, f.top + 20, "← " + lt[0], { size: 30, weight: 700, anchor: "end", fill: cols[0] }) + T(cx + 20, f.top + 20, lt[1] + " →", { size: 30, weight: 700, fill: cols[1] });
      var mx = Math.max.apply(null, list.map(function (x) { return Math.abs(x.swing); }).concat([1e-9]));
      var rowH = (f.bottom - top) / Math.max(1, list.length), bh = Math.min(rowH * 0.6, 50);
      out += R(cx - 1.5, top, 3, f.bottom - top, th.axis);
      list.forEach(function (it, i) {
        var y = top + rowH * (i + 0.5), w = (Math.abs(it.swing) / mx) * half, neg = it.swing < 0, col = neg ? cols[0] : cols[1];
        out += R(neg ? cx - w : cx, y - bh / 2, w, bh, col, 3);
        var val = fmt(Math.abs(it.swing), { prefix: "+", suffix: o.suffix != null ? o.suffix : "", decimals: o.decimals != null ? o.decimals : 1 });
        out += T(neg ? cx - w - 12 : cx + w + 12, y + 10, val, { size: 28, weight: 700, anchor: neg ? "end" : "start", fill: col });
        out += T(neg ? cx + 16 : cx - 16, y + 10, it.label, { size: 28, anchor: neg ? "start" : "end", fill: th.ink });
      });
      return out;
    },
    timeline: function (a, o, th) {
      var list = (a[0] || []).map(function (e) { return typeof e === "object" ? e : { label: String(e) }; });
      var f = frameSVG(th, o), out = f.svg, n = Math.max(1, list.length);
      var lx = 290, rowH = (f.bottom - f.top) / n;
      out += R(lx - 2, f.top, 4, f.bottom - f.top, th.grid);
      list.forEach(function (e, i) {
        var y = f.top + rowH * (i + 0.5), hl = !!e.highlight;
        out += '<circle cx="' + lx + '" cy="' + r1(y) + '" r="' + (hl ? 16 : 11) + '" fill="' + (e.color || (hl ? th.highlight : th.ink)) + '"/>';
        if (e.date != null) out += T(lx - 30, y + 11, String(e.date), { size: Math.min(34, rowH * 0.42), weight: 700, anchor: "end", fill: hl ? th.highlight : th.ink });
        var fs = Math.min(32, rowH * 0.4);
        var t = TL(lx + 34, y + (e.note ? -4 : 11), e.label || "", { size: fs, weight: hl ? 700 : 400, fill: th.ink }, CW - 60 - lx - 34, e.note ? 1 : 2, fs * 1.15);
        out += t.svg;
        if (e.note) out += TL(lx + 34, y + fs + 4, e.note, { size: Math.min(28, rowH * 0.34), fill: th.muted }, CW - 60 - lx - 34, 1).svg;
      });
      return out;
    },
    process: function (a, o, th) {
      var list = (a[0] || []).map(function (s) { return typeof s === "object" ? s : { title: String(s) }; });
      var f = frameSVG(th, o), out = f.svg, n = Math.max(1, list.length);
      var rowH = (f.bottom - f.top) / n, rr = Math.min(36, rowH * 0.32), cx = 60 + rr;
      list.forEach(function (s, i) {
        var y = f.top + rowH * (i + 0.5), col = s.color || (i === n - 1 ? th.highlight : mix(color(th, 0), th.board || "#fff", 0.1 + 0.3 * (1 - i / Math.max(1, n - 1))));
        if (i < n - 1) out += R(cx - 2, y + rr, 4, rowH - rr * 2, th.grid);
        out += '<circle cx="' + cx + '" cy="' + r1(y) + '" r="' + r1(rr) + '" fill="' + col + '"/>' + T(cx, y + rr * 0.36, String(i + 1), { size: rr * 1.0, weight: 700, anchor: "middle", fill: onColor(col) });
        var tx = cx + rr + 28, fs = Math.min(36, rowH * 0.36);
        out += TL(tx, y + (s.text ? -fs * 0.2 : fs * 0.36), s.title || "", { size: fs, weight: 700, fill: th.ink }, CW - 60 - tx, 1).svg;
        if (s.text) out += TL(tx, y + fs * 0.95, s.text, { size: Math.min(30, rowH * 0.3), fill: th.muted }, CW - 60 - tx, 1).svg;
      });
      if (o.loop && o.loopLabel) out += T(CW - 60, f.bottom - 6, "↺ " + o.loopLabel, { size: 28, anchor: "end", fill: th.muted });
      return out;
    },
    versus: function (a, o, th) {
      var norm = function (side, i) {
        side = side || {};
        var r = side.rows ? side.rows.map(function (x) { return Array.isArray(x) ? { label: x[0], value: num(x[1], 0), display: x[2] } : x; })
          : (side.values || []).map(function (v, k) { return { label: (o.labels || [])[k] || "", value: num(v, 0) }; });
        return { name: side.name || (i ? "Right" : "Left"), color: side.color || color(th, i), rows: r };
      };
      var L = norm(a[0], 0), Rt = norm(a[1], 1), n = Math.max(L.rows.length, Rt.rows.length, 1);
      var f = frameSVG(th, o), out = f.svg;
      var cx = CW / 2, cw = 300, half = (CW - 120 - cw) / 2 - 130;
      out += R(60, f.top, (CW - 120 - cw) / 2, 64, L.color, 8) + T(60 + (CW - 120 - cw) / 4, f.top + 44, L.name, { size: 36, weight: 700, anchor: "middle", fill: onColor(L.color) });
      out += R(cx + cw / 2, f.top, (CW - 120 - cw) / 2, 64, Rt.color, 8) + T(cx + cw / 2 + (CW - 120 - cw) / 4, f.top + 44, Rt.name, { size: 36, weight: 700, anchor: "middle", fill: onColor(Rt.color) });
      out += T(cx, f.top + 44, "vs", { size: 34, anchor: "middle", fill: th.muted });
      var top = f.top + 90, rowH = (f.bottom - top) / n, bh = Math.min(rowH * 0.5, 44);
      for (var i = 0; i < n; i++) {
        var A = L.rows[i] || { value: 0, label: "" }, B = Rt.rows[i] || { value: 0, label: "" };
        var y = top + rowH * (i + 0.5), mx = Math.max(Math.abs(A.value), Math.abs(B.value), 1e-9), unit = (o.units || [])[i];
        out += TL(cx, y + 10, A.label || B.label, { size: Math.min(30, rowH * 0.36), anchor: "middle", fill: th.ink }, cw - 20, 1).svg;
        [[A, L, -1], [B, Rt, 1]].forEach(function (t) {
          var v = t[0].value, w = Math.max(3, (Math.abs(v) / mx) * half), win = Math.abs(v) === mx;
          var x0 = cx + t[2] * (cw / 2);
          out += R(t[2] < 0 ? x0 - w : x0, y - bh / 2, w, bh, win ? t[1].color : mix(t[1].color, th.board || "#fff", 0.55), 3);
          out += T(x0 + t[2] * (w + 12), y + 11, t[0].display || fmt(v, { prefix: o.prefix, suffix: unit != null ? unit : o.suffix, decimals: o.decimals }), { size: Math.min(30, rowH * 0.36), weight: win ? 700 : 400, anchor: t[2] < 0 ? "end" : "start", fill: win ? th.ink : th.muted });
        });
      }
      return out;
    },
  };
  function arcPath(cx, cy, r, r0, a0, a1) {
    if (a1 - a0 >= 359.99) a1 = a0 + 359.99;
    var p = function (rad, deg) { var t = deg * Math.PI / 180; return r1(cx + Math.cos(t) * rad) + " " + r1(cy + Math.sin(t) * rad); };
    var large = a1 - a0 > 180 ? 1 : 0;
    if (!r0) return "M " + cx + " " + cy + " L " + p(r, a0) + " A " + r + " " + r + " 0 " + large + " 1 " + p(r, a1) + " Z";
    return "M " + p(r, a0) + " A " + r + " " + r + " 0 " + large + " 1 " + p(r, a1) + " L " + p(r0, a1) + " A " + r0 + " " + r0 + " 0 " + large + " 0 " + p(r0, a0) + " Z";
  }
  // size: "wide" (1200×1000, default) | "tall" (800×1100, phones)
  function chartSVG(type, args, colors, opts, size) {
    var fn = R2D[type];
    if (!fn) return null;
    if (size === "tall") { CW = 800; CH = 1100; } else { CW = 1200; CH = 1000; }
    var th = {};
    var base = colors || FALLBACK_TH;
    for (var k in FALLBACK_TH) th[k] = base[k] != null ? base[k] : FALLBACK_TH[k];
    var o = opts || {};
    var body = fn(args || [], o, th);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + CW + " " + CH + '" width="' + CW + '" height="' + CH + '">' + body + "</svg>";
    CW = 1200; CH = 1000;
    return svg;
  }

  /* ───────────────────────── stills of the 3D scene ───────────────────────── */
  var scratch = null;
  function cameraEl() { var s = scroller(); return s && s.el; }
  function useStoryCamera() {
    var el = cameraEl();
    if (!el || !el.getAttribute("camera")) return null;
    Array.prototype.forEach.call(document.querySelectorAll("a-scene [camera]"), function (c) {
      if (c !== el && c.getAttribute("camera").active) c.setAttribute("camera", "active", false);
    });
    if (!el.getAttribute("camera").active) el.setAttribute("camera", "active", true);
    return el;
  }
  function pose(el, st, f) {
    var p = st.position[f], r = st.rotation[f];
    if (!p || !r) return;
    el.setAttribute("position", p[0] + " " + p[1] + " " + p[2]);
    var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2] || 0), "YXZ"));
    el.object3D.quaternion.copy(q);
    el.object3D.updateMatrixWorld(true);
    try { if (IAS.cinema && IAS.cinema.applyFrameExtras) IAS.cinema.applyFrameExtras(el, st, f); } catch (e) {}
    try { if (window.IAS_PERF && IAS_PERF.poke) IAS_PERF.poke(); } catch (e) {}
  }
  // Editor-only helpers must not show in the stills.
  function hideHelpers(scene) {
    var hidden = [];
    var sel = "[ias-grid], #grid, .grid-helper, [data-ias-grid], #ias-grid, [transform-controls], .ias-gizmo, [data-ias-helper], [ias-selection-box]";
    try {
      Array.prototype.forEach.call(scene.querySelectorAll(sel), function (el) { if (el.object3D && el.object3D.visible) { el.object3D.visible = false; hidden.push(el.object3D); } });
    } catch (e) {}
    try {
      scene.object3D.traverse(function (o) {
        if (!o.visible) return;
        if (o.isGridHelper || o.isAxesHelper || o.isCameraHelper || o.isBoxHelper || o.type === "TransformControlsGizmo" || o.type === "TransformControlsPlane" || (o.userData && o.userData.iasHelper)) { o.visible = false; hidden.push(o); }
      });
    } catch (e) {}
    return function () { hidden.forEach(function (o) { o.visible = true; }); };
  }
  // Renders the scene through `el`'s camera at W×H right now (the WebGL buffer is only
  // valid within the same task) and returns a canvas.
  // The lens is the story camera's own (its `camera` fov, 80° by default), not whatever the editor
  // stage currently uses (a portrait stage widens it): stills look the same on any screen.
  var lastLens = null;
  function lensOf(el, fov) {
    var f = num(fov, NaN);
    if (!(f > 5 && f < 170)) { try { f = num(el.getAttribute("camera").fov, 80); } catch (e) { f = 80; } }
    return clamp(f, 5, 170);
  }
  function renderStill(el, fov) {
    var s = sceneEl();
    var r = s && s.renderer;
    var cam = el && el.getObject3D("camera");
    if (!r || !cam) return null;
    var size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio(), asp = cam.aspect, fov0 = cam.fov;
    scratch = scratch || document.createElement("canvas");
    scratch.width = W; scratch.height = H;
    // CPU-backed: drawImage copies the WebGL frame right away, so toBlob encodes from memory instead of
    // waiting for the GPU (with a GPU canvas each JPEG took 1–3 s while the stage kept rendering).
    var ctx = scratch.getContext("2d", { willReadFrequently: true });
    try {
      r.setPixelRatio(1);
      r.setSize(W, H, false);
      cam.aspect = W / H;
      cam.fov = lensOf(el, fov);
      lastLens = { fov: cam.fov, aspect: cam.aspect, width: W, height: H };
      cam.updateProjectionMatrix();
      r.render(s.object3D, cam);
      ctx.drawImage(r.domElement, 0, 0, W, H);
    } finally {
      r.setPixelRatio(pr);
      r.setSize(size.x, size.y, false);
      cam.aspect = asp;
      cam.fov = fov0;
      cam.updateProjectionMatrix();
    }
    return scratch;
  }
  // How much a chart is "the picture" at the current pose: its apparent size (bounding-sphere
  // radius over the half-height of the view at its distance) × how central it is. ≈1 = fills the view.
  function chartCoverage(el, g) {
    try {
      var cam = el.getObject3D("camera");
      if (!cam || !g || !g.object3D) return 0;
      cam.updateMatrixWorld(true);
      var c2 = cam.clone();
      c2.aspect = W / H;
      c2.fov = lensOf(el);
      c2.updateProjectionMatrix();
      c2.matrixWorld.copy(cam.matrixWorld); // the clone has no parent: use the real camera's world pose
      c2.matrixWorldInverse.copy(cam.matrixWorld).invert();
      var box = new THREE.Box3().setFromObject(g.object3D);
      if (box.isEmpty()) return 0;
      var sph = box.getBoundingSphere(new THREE.Sphere());
      var camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
      var dist = Math.max(0.01, sph.center.distanceTo(camPos));
      var ndc = sph.center.clone().project(c2);
      if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 0.85 || Math.abs(ndc.y) > 0.85) return 0;
      var app = sph.radius / (dist * Math.tan(THREE.MathUtils.degToRad((c2.fov || 60) / 2)));
      return Math.min(app, 1.5) * (1 - 0.6 * Math.min(1, Math.sqrt(ndc.x * ndc.x + ndc.y * ndc.y)));
    } catch (e) { return 0; }
  }

  /* ───────────────────────── saving pictures ───────────────────────── */
  var serverOK = null, fellBack = 0;
  function blobToDataURL(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result)); };
      fr.onerror = function () { rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  async function savePicture(blob, name) {
    if (serverOK !== false && location.protocol !== "file:") {
      try {
        var fd = new FormData();
        fd.append("file", blob, name);
        var res = await fetch("/api/upload", { method: "POST", body: fd, credentials: "same-origin" });
        var ct = res.headers.get("content-type") || "";
        if (res.ok && ct.indexOf("json") >= 0) {
          var body = await res.json();
          if (body && body.url) { serverOK = true; return body.url; }
        }
      } catch (e) {}
      serverOK = false;
    }
    fellBack++;
    return blobToDataURL(await compactBlob(blob));
  }
  // No studio server (static hosting, file://): the picture is embedded in the page as a data: URL,
  // so make it small — at most 1600 px wide, WebP q0.8 (keeps transparency) when that is smaller.
  async function compactBlob(blob) {
    try {
      if (!blob || !/^image\/(jpeg|png)$/.test(blob.type) || typeof createImageBitmap !== "function") return blob;
      var bmp = await createImageBitmap(blob);
      var k = Math.min(1, 1600 / Math.max(1, bmp.width));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      var w = await canvasBlob(c, "image/webp", 0.8);
      return w && w.type === "image/webp" && w.size < blob.size ? w : blob;
    } catch (e) { return blob; }
  }
  function canvasBlob(c, type, q) {
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, type, q); });
  }
  // A still: JPEG for the studio server; with no server (data: URL in the page) WebP q0.8 straight
  // away, so it is not encoded twice (compactBlob leaves a WebP alone).
  async function encodeStill(cv, q) {
    if (serverOK === false || location.protocol === "file:") {
      var w = await canvasBlob(cv, "image/webp", 0.8);
      if (w && w.type === "image/webp") return w;
    }
    return canvasBlob(cv, "image/jpeg", q);
  }
  function svgDataURL(svg) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }

  /* ───────────────────────── conversion ───────────────────────── */
  function liveSlides(sc, sec) {
    var live = sc && sc.recordingTextSlides && sc.recordingTextSlides[sec.recordingIndex];
    var list = sec.hasTextSlides && Array.isArray(live) ? live : sec.textSlides || [];
    return list.filter(function (x) { return x && x.frameNumber > 0 && x.durationFrames > 0; })
      .map(function (x) { return { text: x.text || "", frameNumber: +x.frameNumber, durationFrames: +x.durationFrames, dock: x.dock }; })
      .sort(function (a, b) { return a.frameNumber - b.frameNumber; });
  }
  function headingOf(html) {
    var m = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(String(html || ""));
    var t = plain(m ? m[1] : html);
    if (t.length > 110) t = t.slice(0, 107).replace(/\s+\S*$/, "") + "…";
    return t;
  }

  async function convert(opts) {
    opts = opts || {};
    var log = typeof opts.log === "function" ? opts.log : function () {};
    var charts = (opts.charts || captured || []).filter(function (c) { return c && c.group && c.group.object3D && R2D[c.type]; });
    var a = AS();
    if (!a) throw new Error("Article Builder not ready");
    var secs = a.sections;
    var r = recorder();
    var recs = (r && r.allRecordings) || [];
    var sc = scroller();
    try { if (sc && sc.currentRecordingIndex >= 0 && sc.autoSaveCurrentSlides) sc.autoSaveCurrentSlides(); } catch (e) {}
    var scene = sceneEl();
    var el = scene && scene.renderer ? useStoryCamera() : null;
    var stats = { sections: 0, steps: 0, pictures: 0, charts: 0, failed: 0, cover: [] };
    serverOK = null; fellBack = 0;
    var svgCache = {};
    var restore = scene ? hideHelpers(scene) : function () {};
    var sky = scene && scene.querySelector("a-sky");
    var skyColor = (sky && sky.getAttribute("color")) || "#1b1a17";
    if (!/^#[0-9a-f]{3,8}$/i.test(skyColor)) skyColor = "#1b1a17";
    // caption card colours of the 3D version (Story › caption style)
    var card = null;
    try {
      var hexIn = function (id) { var v = (document.getElementById(id) || {}).value; return /^#[0-9a-f]{6}$/i.test(v || "") ? v : null; };
      var cbg = hexIn("overlay-bg-color"), cink = hexIn("overlay-text-color");
      var cop = clamp(num((document.getElementById("overlay-bg-opacity") || {}).value, 95) / 100, 0.75, 1);
      if (cbg) { var rgb = hexRgb(cbg); card = { bg: "rgba(" + rgb.join(",") + "," + cop + ")", ink: cink || onColor(cbg) }; }
    } catch (e) {}
    var dockSel = document.getElementById("overlay-dock-select");
    var dock = (dockSel && dockSel.value === "right") || (sc && sc.overlayDock === "right") ? "right" : "left";
    var n3d = secs.filter(function (s) { return s && s.type === "3d"; }).length, k3d = 0;

    async function pictureAt(st, f, alt, allowChart) {
      if (!el || !st) return null;
      pose(el, st, f);
      await frames(3); // billboards turn to the camera, labels finish layout
      pose(el, st, f);
      if (allowChart && charts.length) {
        var best = null, bestA = 0;
        charts.forEach(function (c) { var cov = chartCoverage(el, c.group); if (cov > bestA) { bestA = cov; best = c; } });
        stats.cover.push((best ? best.type : "-") + ":" + Math.round(bestA * 100));
        if (best && bestA >= 0.45) {
          var key = charts.indexOf(best);
          if (!svgCache[key]) {
            var cargs = best.args.slice(0, best.type === "versus" ? 2 : 1);
            var svg = chartSVG(best.type, cargs, best.colors, best.opts);
            var svgT = chartSVG(best.type, cargs, best.colors, best.opts, "tall");
            if (svg) svgCache[key] = { wide: svgDataURL(svg), tall: svgT ? svgDataURL(svgT) : "" };
          }
          if (svgCache[key]) {
            stats.charts++;
            return { src: svgCache[key].wide, srcPhone: svgCache[key].tall, alt: (best.opts && best.opts.title ? "Chart: " + best.opts.title : alt || "Chart"), fit: "contain" };
          }
        }
      }
      var cv = renderStill(el);
      if (!cv) return null;
      var blob = await encodeStill(cv, 0.84);
      if (!blob) return null;
      stats.pictures++;
      var src = await savePicture(blob, "still-" + Date.now().toString(36) + "-" + stats.pictures + ".jpg");
      return { src: src, alt: alt || "" };
    }

    // title card / closing that showed the live scene: pick their poses first
    var t0 = secs[0] && secs[0].iasTitleCard ? secs[0] : null;
    var first3d = null, last3d = null;
    secs.forEach(function (s) { if (s && s.type === "3d") { if (!first3d) first3d = s; last3d = s; } });
    var firstContent = null;
    for (var i0 = 0; i0 < secs.length; i0++) if (secs[i0] && !(secs[i0].iasTitleCard && i0 === 0)) { firstContent = secs[i0]; break; }
    var tcMedia = t0 && t0.tc && t0.tc.media;
    var tcWantsScene = !!(t0 && t0.tc && first3d && (!tcMedia || tcMedia.type === "scene" || (tcMedia.type === "auto" && firstContent && firstContent.type === "3d")));
    var closing = null;
    secs.forEach(function (s) { if (s && s.iasClosing) closing = s; });
    var closingWantsScene = !!(closing && last3d && (!closing.closingMedia || closing.closingMedia.type === "scene" || closing.closingMedia.type === "auto"));

    if (tcWantsScene) {
      var rf = recs[first3d.recordingIndex];
      log("Picture for the title card");
      var pic = rf && rf.step_1 ? await pictureAt(rf.step_1, 0, "", false) : null;
      if (pic) t0.tc.media = { type: "image", src: pic.src, alt: (tcMedia && tcMedia.alt) || "Opening view of the story", caption: (tcMedia && tcMedia.caption) || "" };
    }

    // opts.keep3D: the template's build2d replaces every middle section (IAS.simple2d S.clear()), so
    // pictures of them would be thrown away: leave the 3D sections as they are (no stills, much faster).
    for (var i = 0; i < secs.length && !opts.keep3D; i++) {
      var sec = secs[i];
      if (!sec || sec.type !== "3d") continue;
      k3d++;
      var rec = recs[sec.recordingIndex];
      var st = rec && rec.step_1;
      var nf = (st && st.position && st.position.length) || 0;
      var slides = liveSlides(sc, sec);
      var name = sec.name || (rec && rec.name) || "";
      log("2D pictures " + k3d + "/" + n3d + (name ? ": " + name : ""));
      var out;
      if (!nf) {
        stats.failed++;
        out = { type: "article", title: name, content: slides.map(function (s) { return s.text; }).join(""), bgColor: "#ffffff", minHeight: 80 };
      } else if (!slides.length) {
        var p0 = await pictureAt(st, Math.floor(nf / 2), name, true);
        out = {
          type: "article", title: "", bgColor: "#ffffff", minHeight: 60,
          content: p0 ? '<figure><img src="' + esc(p0.src) + '" alt="' + esc(p0.alt || name) + '">' + (name ? "<figcaption>" + esc(name) + "</figcaption>" : "") + "</figure>" : "<p>" + esc(name) + "</p>",
        };
      } else {
        var steps = [];
        for (var k = 0; k < slides.length; k++) {
          var s = slides[k];
          var f = clamp(Math.round(s.frameNumber - 1 + s.durationFrames / 2), 0, nf - 1);
          var head = headingOf(s.text);
          var pic2 = await pictureAt(st, f, (name && head && head !== name ? name + ": " : name ? name + ". " : "") + head, true);
          var step = { html: s.text };
          if (pic2) { step.src = pic2.src; step.alt = pic2.alt; if (pic2.fit) step.fit = pic2.fit; if (pic2.srcPhone) { step.srcPhone = pic2.srcPhone; step.phoneOf = pic2.src; } }
          steps.push(step);
          stats.steps++;
        }
        var firstPic = steps.filter(function (x) { return x.src; })[0] || {};
        out = {
          type: "article", title: "", content: "", bgColor: skyColor, minHeight: 100,
          layout: "sticky-split",
          data: { media: { src: firstPic.src || "", alt: firstPic.alt || "", fit: firstPic.fit, srcPhone: firstPic.srcPhone, phoneOf: firstPic.phoneOf }, side: "full", dock: dock, steps: steps },
        };
        if (card) out.data.card = card;
      }
      out.iasFrom3D = { name: name, recordingIndex: sec.recordingIndex, height: sec.scrollDuration };
      if (sec.motionStyle) out.motionStyle = sec.motionStyle;
      if (sec.motionSpeed) out.motionSpeed = sec.motionSpeed;
      if (sec.motionIntensity) out.motionIntensity = sec.motionIntensity;
      if (sec.ai) out.ai = sec.ai;
      secs[i] = out;
      stats.sections++;
    }

    if (closingWantsScene) {
      var rl = recs[last3d.recordingIndex];
      var stl = rl && rl.step_1;
      log("Picture for the closing");
      var pc = stl ? await pictureAt(stl, Math.max(0, stl.position.length - 1), "", false) : null;
      if (pc) closing.closingMedia = { type: "image", src: pc.src, alt: (closing.closingMedia && closing.closingMedia.alt) || "Last view of the story", caption: (closing.closingMedia && closing.closingMedia.caption) || "" };
    }

    restore();
    a.articleMode = "2d";
    try { if (sc && sc.animationData) sc.jumpToFrame(0); } catch (e) {}
    try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {}
    stats.dataUrls = fellBack;
    updateStageNote();
    return stats;
  }

  /* ───────────────────────── stage note (editor) ───────────────────────── */
  // A note over the middle 3D stage of a 2D article (fixed to the <a-scene> box, which is the stage).
  var noteEl = null, noteHidden = false, ro = null;
  function placeNote() {
    var scene = sceneEl();
    if (!noteEl || noteEl.hidden || !scene) return;
    var r = scene.getBoundingClientRect();
    var vis = r.width > 80 && r.height > 80 && getComputedStyle(scene).visibility !== "hidden";
    noteEl.style.display = vis ? "" : "none";
    if (!vis) return;
    noteEl.style.left = r.left + "px";
    var head = r.height > 300 ? 52 : 0; // keep the stage's own header (3D stage · Close) usable
    noteEl.style.top = r.top + head + "px";
    noteEl.style.width = r.width + "px";
    noteEl.style.height = r.height - head + "px";
  }
  function updateStageNote() {
    var on = is2D() && !noteHidden;
    var scene = sceneEl();
    if (!on || !scene) { if (noteEl) noteEl.hidden = true; return; }
    if (!noteEl) {
      noteEl = document.createElement("div");
      noteEl.className = "ias-2d-stage-note";
      noteEl.setAttribute("role", "note");
      noteEl.innerHTML =
        '<div class="ias-2d-note-card"><strong>This is a 2D article</strong>' +
        "<p>Readers see pictures and charts, not this 3D scene, so the page loads fast and works on any phone. " +
        "The pictures were made from the scene when the template was built. Change words and pictures in the reader preview or in Story.</p>" +
        '<button type="button" class="ias-2d-note-btn">Show the 3D scene anyway</button></div>';
      noteEl.querySelector("button").addEventListener("click", function () { noteHidden = true; updateStageNote(); });
      var css = document.createElement("style");
      css.id = "ias-2d-css";
      css.textContent =
        ".ias-2d-stage-note{position:fixed;z-index:6;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;overflow:auto;background:rgba(244,239,230,.95)}" +
        ".ias-2d-stage-note[hidden]{display:none!important}" +
        ".ias-2d-note-card{max-width:400px;font:14px/1.5 var(--font-ui,system-ui,sans-serif);color:#1b1a17;background:#fbf8f2;border:1px solid #d9d1c3;border-radius:10px;padding:16px 18px;box-shadow:0 6px 24px rgba(0,0,0,.08)}" +
        ".ias-2d-note-card strong{display:block;font:600 17px/1.3 var(--font-serif,Georgia,serif);margin:0 0 6px}" +
        ".ias-2d-note-card p{margin:0 0 10px}" +
        ".ias-2d-note-btn{font:500 13px/1 var(--font-ui,system-ui,sans-serif);padding:8px 12px;border:1px solid #d9d1c3;border-radius:6px;background:#fff;color:#1b1a17;cursor:pointer;width:auto;margin:0}" +
        ".ias-2d-note-btn:focus-visible{outline:3px solid #2e8c99;outline-offset:2px}";
      document.head.appendChild(css);
      document.body.appendChild(noteEl);
      window.addEventListener("resize", placeNote);
      try { ro = new ResizeObserver(placeNote); ro.observe(scene); } catch (e) {}
    }
    noteEl.hidden = false;
    placeNote();
  }
  // A 2D article doesn't use the 3D stage: close that column (the preview takes the space) when an
  // article becomes 2D, and bring it back when it stops being 2D — unless the user changed it meanwhile.
  var stageClosedBy2D = false;
  function syncStageColumn(m) {
    var C = IAS.columns;
    if (!C) return;
    try {
      if (m && C.isOn("stage")) {
        if (!C.isOn("preview")) C.set("preview", true);
        C.set("stage", false);
        stageClosedBy2D = !C.isOn("stage");
      } else if (!m && stageClosedBy2D) {
        stageClosedBy2D = false;
        if (!C.isOn("stage")) C.set("stage", true);
      }
    } catch (e) {}
  }
  var lastMode = null;
  setInterval(function () {
    var m = is2D();
    if (m !== lastMode) {
      var first = lastMode === null;
      lastMode = m;
      if (!m) noteHidden = false;
      // the camera timeline is 3D-only: hide it for 2D articles (ias-studio.css, body.ias-article-2d)
      document.body.classList.toggle("ias-article-2d", !!m);
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
      // on page load only act for 2D projects (don't reopen a stage the user closed earlier)
      if (!first || m) syncStageColumn(m);
      updateStageNote();
    }
    else if (m) placeNote(); // the stage moves when panels open or close
  }, 1000);

  /* ───────────────────────── one still (build2d ctx.still) ───────────────────────── */
  // spec: a frame number (in opts.recording, default the first camera path)
  //       | {recording: index|name, frame} | {recording, t: 0..1}
  //       | {position:[x,y,z], rotation:[x°,y°,z°]} | {position:[x,y,z], lookAt:[x,y,z]}
  // opts: {recording, width (1600), height (1000), type: "jpeg"|"png", quality (0.86)}
  // → Promise<src> (uploads/… with the studio server, else a data: URL). Labels in view are in the picture.
  var savedCam = null;
  function recIndex(ref) {
    var r = recorder(), list = (r && r.allRecordings) || [];
    if (typeof ref === "number") return list[ref] ? ref : -1;
    if (typeof ref === "string") { for (var i = 0; i < list.length; i++) if (list[i] && list[i].name === ref) return i; return -1; }
    var a = AS();
    var s3 = a && a.sections ? a.sections.filter(function (s) { return s && (s.type === "3d" || s.iasFrom3D); })[0] : null;
    var ri = s3 ? (s3.type === "3d" ? s3.recordingIndex : s3.iasFrom3D.recordingIndex) : 0;
    return list[ri] ? ri : list.length ? 0 : -1;
  }
  function restoreCamera() {
    var el = cameraEl();
    if (!savedCam || !el) return;
    el.object3D.position.copy(savedCam.p);
    el.object3D.quaternion.copy(savedCam.q);
    el.object3D.updateMatrixWorld(true);
    savedCam = null;
    var sc = scroller();
    try { if (sc && sc.animationData) sc.jumpToFrame(0); } catch (e) {}
  }
  // one at a time: each still poses the shared story camera and waits a few frames
  var stillQueue = Promise.resolve();
  function still(spec, opts) {
    var p = stillQueue.then(function () { return stillNow(spec, opts); });
    stillQueue = p.catch(function () {});
    return p;
  }
  async function stillNow(spec, opts) {
    opts = opts || {};
    var scene = sceneEl();
    if (!scene || !scene.renderer) throw new Error("IAS.article2d.still: the 3D scene is not ready");
    var el = useStoryCamera();
    if (!el) throw new Error("IAS.article2d.still: no story camera");
    if (!savedCam) savedCam = { p: el.object3D.position.clone(), q: el.object3D.quaternion.clone() };
    if (typeof spec === "number") spec = { frame: spec };
    spec = spec || {};
    var apply;
    if (Array.isArray(spec.position)) {
      var P = spec.position;
      apply = function () {
        el.setAttribute("position", P[0] + " " + P[1] + " " + P[2]);
        var q;
        if (Array.isArray(spec.lookAt)) {
          var m = new THREE.Matrix4().lookAt(new THREE.Vector3(P[0], P[1], P[2]), new THREE.Vector3(spec.lookAt[0], spec.lookAt[1], spec.lookAt[2]), new THREE.Vector3(0, 1, 0));
          q = new THREE.Quaternion().setFromRotationMatrix(m);
        } else {
          var R0 = spec.rotation || [0, 0, 0];
          q = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(R0[0] || 0), THREE.MathUtils.degToRad(R0[1] || 0), THREE.MathUtils.degToRad(R0[2] || 0), "YXZ"));
        }
        el.object3D.quaternion.copy(q);
        el.object3D.updateMatrixWorld(true);
        try { if (window.IAS_PERF && IAS_PERF.poke) IAS_PERF.poke(); } catch (e) {}
      };
    } else {
      var r = recorder(), list = (r && r.allRecordings) || [];
      var ri = recIndex(spec.recording != null ? spec.recording : opts.recording);
      var st = ri >= 0 && list[ri] ? list[ri].step_1 : null;
      var nf = (st && st.position && st.position.length) || 0;
      if (!nf) throw new Error("IAS.article2d.still: no camera path " + (spec.recording != null ? spec.recording : ""));
      var f = spec.t != null ? Math.round(clamp(num(spec.t, 0), 0, 1) * (nf - 1)) : clamp(Math.round(num(spec.frame, 0)), 0, nf - 1);
      apply = function () { pose(el, st, f); };
    }
    var restore = hideHelpers(scene);
    var w0 = W, h0 = H;
    try {
      W = clamp(Math.round(num(opts.width, 1600)), 64, 4096);
      H = clamp(Math.round(num(opts.height, 1000)), 64, 4096);
      apply();
      await frames(3);
      apply();
      var cv = renderStill(el, opts.fov);
      if (!cv) throw new Error("IAS.article2d.still: render failed");
      var png = opts.type === "png";
      var blob = png ? await canvasBlob(cv, "image/png") : await encodeStill(cv, clamp(num(opts.quality, 0.86), 0.3, 1));
      if (!blob) throw new Error("IAS.article2d.still: could not encode the picture");
      return await savePicture(blob, "still-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e4) + (png ? ".png" : ".jpg"));
    } finally {
      W = w0; H = h0;
      restore();
    }
  }

  /* ───────────────────────── gallery: what the 2D version of a template looks like ─────────────────────────
   * galleryStory(def) -> Promise<{text, panels:[{n, label, src?}]}> for the template detail view (ias-start.js):
   * the description and "How it works" strip of the 2D version. Built from the template's own build2d()
   * (its S.block("…") calls, in order) and its pictures in templates/2D-PICTURES.json. */
  var BLOCK_STORY = {
    zoomPan: "one picture that zooms in on each detail as readers scroll",
    hotspots: "a picture with numbered notes readers tap",
    beforeAfter: "a slider to compare before and after",
    chartSteps: "a flat chart that changes step by step",
    counter: "big numbers that count up",
    mapRoute: "a flat map with the route drawn step by step",
    timeline: "a timeline of dated events with pictures",
    svgSteps: "a diagram that changes step by step",
    scrubber: "pictures that change as readers scroll",
    layers: "a picture in layers that move as readers scroll",
  };
  var PIC_BLOCK = { zoomPan: 1, hotspots: 1, beforeAfter: 1, timeline: 1, mapRoute: 1 };
  var picsJSON = null;
  function picEntries() {
    if (!picsJSON) picsJSON = fetch("templates/2D-PICTURES.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    return picsJSON;
  }
  function blocksOf(def) {
    var src = "";
    try { src = typeof def.build2d === "function" ? Function.prototype.toString.call(def.build2d) : ""; } catch (e) {}
    var out = [], re = /\bS\.block\(\s*["']([A-Za-z]+)["']/g, m;
    while ((m = re.exec(src))) if (BLOCK_STORY[m[1]] && out.indexOf(m[1]) < 0) out.push(m[1]);
    return { blocks: out, built: !!src };
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function galleryStory(def) {
    def = def || {};
    var b = blocksOf(def);
    return picEntries().then(function (all) {
      var pics = (all && all[def.id]) || {};
      var hero = pics.hero && pics.hero.src, closing = pics.closing && pics.closing.src;
      var main = null;
      Object.keys(pics).forEach(function (k) { if (!main && k !== "hero" && k !== "closing" && pics[k] && pics[k].src) main = pics[k].src; });
      var text, panels;
      if (b.built && b.blocks.length) {
        var parts = b.blocks.map(function (x) { return BLOCK_STORY[x]; });
        var list = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
        text = "2D version: the same story with pictures and flat graphics, no 3D. It opens on a big picture with the headline, then " + list + ", and ends on a closing picture. Lighter, and works on any phone.";
        var first = b.blocks.filter(function (x) { return PIC_BLOCK[x]; })[0] || b.blocks[0];
        var second = b.blocks.filter(function (x) { return x !== first; })[0];
        panels = [
          { n: 1, label: "Big picture and headline", src: hero },
          { n: 2, label: cap(BLOCK_STORY[first]), src: PIC_BLOCK[first] ? main : null, block: first },
          { n: 3, label: second ? cap(BLOCK_STORY[second]) + ", then a closing picture" : "Ends on a closing picture", src: second && !PIC_BLOCK[second] ? null : closing, block: second || "closing" },
        ];
      } else {
        text = "2D version: the same story and words with pictures instead of the live 3D scene. Each 3D scene becomes full-width stills of the scene that change as the captions scroll by; charts become flat charts. Lighter, and works on any phone.";
        panels = [
          { n: 1, label: "Big picture and headline", src: hero },
          { n: 2, label: "Stills of the scene change as captions scroll by", src: main },
          { n: 3, label: "Flat charts and a closing picture", src: closing },
        ];
      }
      return { text: text, panels: panels, blocks: b.blocks };
    });
  }

  /* "How it works" drawings (templates/HOW-IT-WORKS.json, pictures in templates/<id>/how/):
   *   { "<id>": { "3d": [{src, label, alt}×3], "2d": [{n, src, label?, alt, nums?, dots?}] } }
   * galleryHow(def, "3d"|"2d") -> Promise<{text|null, panels} | null>; null: no drawings, use the old sketch. */
  var howJSON = null;
  function howEntries() {
    if (!howJSON) howJSON = fetch("templates/HOW-IT-WORKS.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    return howJSON;
  }
  function galleryHow(def, mode) {
    var one = Array.isArray(def.versions) && def.versions.length === 1;
    return Promise.all([howEntries(), picEntries()]).then(function (r) {
      var how = (r[0] && r[0][def.id]) || {}, pics = (r[1] && r[1][def.id]) || {};
      if (mode === "3d" || one) {
        var l = how[mode] || how["2d"] || [];
        return l.length === 3 ? { text: null, panels: l.map(function (p, i) { return Object.assign({ n: i + 1 }, p); }) } : null;
      }
      return galleryStory(def).then(function (g) {
        (how["2d"] || []).forEach(function (p) { var t = g.panels[p.n - 1]; if (t) { t.src = p.src; t.alt = p.alt; t.nums = p.nums; t.dots = p.dots; t.drawn = true; } });
        g.panels.forEach(function (p) {
          if (p.drawn) return;
          // the block's own idea on top of its picture: a before/after split, numbered notes
          if (p.block === "beforeAfter" && pics.before && pics.after) { p.src = pics.before.src; p.after = pics.after.src; }
          else if (p.block === "hotspots") {
            Object.keys(pics).some(function (k) { var h = pics[k] && pics[k].src === p.src && pics[k].hotspots; if (h && h.length) { p.dots = h.map(function (q) { return [q.x, q.y]; }); return true; } return false; });
          }
        });
        return g;
      });
    });
  }

  // the strip: three big pictures with a number and one line each
  function galleryStrip(g) {
    if (!document.getElementById("ias-a2d-strip-css")) {
      var st = document.createElement("style");
      st.id = "ias-a2d-strip-css";
      st.textContent = [
        ".ias-a2d-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin:4px 0 0}",
        ".ias-a2d-panel{margin:0;display:flex;flex-direction:column;gap:10px}",
        ".ias-a2d-pic{position:relative;container-type:inline-size;aspect-ratio:1088/688;border-radius:10px;overflow:hidden;background:var(--paper-2,#f2f0ed);display:flex;align-items:center;justify-content:center;text-align:center;border:1px solid var(--rule,#dddbd4)}",
        ".ias-a2d-pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}",
        ".ias-a2d-pic img.is-after{clip-path:inset(0 0 0 50%)}",
        ".ias-a2d-split{position:absolute;left:50%;top:0;bottom:0;width:4px;margin-left:-2px;background:#fff;box-shadow:0 0 6px rgba(0,0,0,.35)}",
        ".ias-a2d-split::after{content:'‹ ›';position:absolute;left:50%;top:50%;width:38px;height:38px;margin:-19px 0 0 -19px;border-radius:50%;background:#fff;color:#1b1a17;font:700 16px/36px system-ui;box-shadow:0 2px 8px rgba(0,0,0,.35)}",
        ".ias-a2d-pic i{font:600 15px/1.35 var(--font-ui,system-ui);font-style:normal;color:var(--text-muted,#6b6358);padding:16px}",
        ".ias-a2d-n{flex:none;width:28px;height:28px;border-radius:50%;background:var(--ink,#1b1a17);color:var(--paper,#faf9f7);font:700 15px/28px var(--font-ui,system-ui);text-align:center}",
        ".ias-a2d-nums{position:absolute;left:0;right:0;top:5.5%;display:flex;justify-content:center;gap:4%;padding:0 5%}",
        ".ias-a2d-nums b{background:#fdfbf6;color:#c73e29;border-radius:7px;padding:.28em .5em;font:700 clamp(12px,4.8cqw,25px)/1.1 var(--font-serif,Fraunces,Georgia,serif);box-shadow:2px 4px 8px rgba(40,30,20,.35);white-space:nowrap}",
        ".ias-a2d-dot{position:absolute;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:#d6452f;border:2px solid #fff;color:#fff;font:700 13px/22px var(--font-ui,system-ui);box-shadow:0 2px 6px rgba(0,0,0,.35);box-sizing:border-box}",
        ".ias-a2d-panel figcaption{display:flex;gap:10px;align-items:flex-start;font:500 16px/1.4 var(--font-ui,system-ui);color:var(--text,#1b1a17)}",
        ".ias-a2d-panel figcaption span:last-child{padding-top:3px}",
        "@media (max-width:760px){.ias-a2d-strip{grid-template-columns:1fr}}",
      ].join("\n");
      document.head.appendChild(st);
    }
    var mk = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    var strip = mk("div", "ias-a2d-strip");
    (g.panels || []).forEach(function (p) {
      var f = mk("figure", "ias-a2d-panel"), box = mk("div", "ias-a2d-pic");
      var pic = function (src, cls, alt) {
        var im = mk("img", cls);
        im.alt = alt || ""; im.decoding = "async"; im.src = src;
        im.addEventListener("error", function () { im.remove(); });
        box.appendChild(im);
      };
      if (p.src) {
        pic(p.src, "", p.alt);
        if (p.after) { pic(p.after, "is-after"); box.appendChild(mk("span", "ias-a2d-split")); }
        if (p.nums) { var nb = mk("div", "ias-a2d-nums"); nb.setAttribute("aria-hidden", "true"); p.nums.forEach(function (x) { nb.appendChild(mk("b", "", x)); }); box.appendChild(nb); }
        var im0 = box.querySelector("img");
        if (p.dots && im0) im0.addEventListener("load", function () { // the picture is cropped to the panel: place the dots on the visible part
          var r = im0.naturalWidth / im0.naturalHeight / (1088 / 688), kx = Math.max(1, r), ky = Math.max(1, 1 / r);
          p.dots.forEach(function (q, i) { var d = mk("span", "ias-a2d-dot", String(i + 1)); d.setAttribute("aria-hidden", "true"); d.style.left = ((q[0] - 0.5) * kx + 0.5) * 100 + "%"; d.style.top = ((q[1] - 0.5) * ky + 0.5) * 100 + "%"; box.appendChild(d); });
        });
      } else box.appendChild(mk("i", "", p.label));
      var c = mk("figcaption");
      c.appendChild(mk("span", "ias-a2d-n", String(p.n)));
      c.appendChild(mk("span", "", p.label));
      f.appendChild(box);
      f.appendChild(c);
      strip.appendChild(f);
    });
    return strip;
  }

  IAS.article2d = {
    galleryStrip: galleryStrip,
    galleryStory: galleryStory,
    galleryHow: galleryHow,
    still: still,
    restoreCamera: restoreCamera,
    lastLens: function () { return lastLens; }, // {fov, aspect, width, height} of the last still
    compactBlob: compactBlob,

    is2D: is2D,
    preferredMode: preferredMode,
    setPreferredMode: setPreferredMode,
    wrapCharts: wrapCharts,
    convert: convert,
    chartSVG: chartSVG,
    chartTypes: function () { return Object.keys(R2D); },
    updateStageNote: updateStageNote,
  };
})();
