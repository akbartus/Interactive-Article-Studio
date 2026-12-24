/* ias-2d-blocks.js — interactive 2D blocks (IAS.blocks2d). Plain JavaScript, classic script, no build,
 * no libraries. Contract: templates/2D-BLOCKS.md.
 *
 * A block is an ordinary article section: {type:"article", layout:"ias2d", data:{block:"<name>", ...}}.
 * Blocks: zoomPan, svgSteps, chartSteps, counter, beforeAfter, hotspots, mapRoute, timeline,
 * scrubber, layers.
 *
 * One file, two jobs:
 *   EDITOR (index.html loads it after ias-story.js)
 *     - IAS.blocks2d.renderBody(section, index) → the block's HTML (static, readable without JS).
 *       All text is escaped or sanitized (IAS.sanitizeHTML), URLs checked, SVG ids prefixed per
 *       section. Hooked into IAS_ANIMATE.renderArticleSection (layout "ias2d"), so the export, the
 *       Reader preview and the layout checks all get the same markup.
 *     - IAS_ANIMATE.LAYOUTS.ias2d: the Article Builder section modal shows "Interactive block: <name>"
 *       with a short summary, an "Edit block visually…" button (ias-2d-editor.js) and fields for the
 *       caption, pictures and the step texts.
 *     - IAS.blocks2d.make(name, data, opts) → a section object (used by api.blocks2d in templates/api.js)
 *   READER (exported page and Reader preview; the export links ias-2d-blocks.js/.css only when
 *   the article has an ias2d section)
 *     - finds .ias2d[data-block] and enhances it: scroll-driven steps (scroll position read only
 *       while a block is on screen, one requestAnimationFrame per scroll), keyboard/touch/mouse,
 *       prefers-reduced-motion and the reader's "Reduce motion" (html.ias-rm) = final states, no
 *       transitions. Without JS every block stays a readable static figure + list.
 *     - window.IAS_BLOCKS2D = {runtime:true, blocks(), refresh(), go(el, step)} for tests.
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.blocks2d && IAS.blocks2d.__v) return;

  var NAMES = ["zoomPan", "svgSteps", "chartSteps", "counter", "beforeAfter", "hotspots", "mapRoute", "timeline", "scrubber", "layers", "method"];
  var LABEL = {
    zoomPan: "Zoom & pan", svgSteps: "Diagram steps", chartSteps: "Chart steps", counter: "Counting numbers",
    beforeAfter: "Before / after slider", hotspots: "Picture with notes", mapRoute: "Map route", timeline: "Timeline",
    scrubber: "Picture sequence", layers: "Parallax layers", method: "How we did this",
  };
  // studio section list (New Design 2026-11): plain names
  var LIST_NAME = {
    zoomPan: "Zoomed picture", svgSteps: "Diagram", chartSteps: "Chart", counter: "Big numbers", beforeAfter: "Before/after",
    hotspots: "Picture with notes", mapRoute: "Map", timeline: "Timeline", scrubber: "Picture sequence", layers: "Layered picture", method: "How we did this",
  };
  var SCROLLY = { zoomPan: 1, svgSteps: 1, chartSteps: 1, mapRoute: 1 };
  // Plug-in blocks (ias-2d-x-*.js, registered with IAS2D_REGISTER): name → definition. See registerExt.
  var EXT = {};
  var CHART_TYPES = ["bar", "column", "line", "donut", "waffle", "ranking", "stat"];

  /* ═══════════════════════ shared helpers ═══════════════════════ */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(v, d) {
    if (typeof v === "string") v = v.replace(/[,\s]/g, "");
    v = Number(v);
    return isFinite(v) ? v : d;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function plain(s) {
    return String(s == null ? "" : s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  }
  var TAGLIKE = /<[a-zA-Z!\/?]/;
  function sanitize(html) {
    if (IAS.sanitizeHTML) return IAS.sanitizeHTML(html);
    return esc(plain(html)); // no sanitizer loaded: text only
  }
  // block text (step cards, notes): simple HTML (sanitized) or plain text → paragraphs
  function rich(v) {
    v = String(v == null ? "" : v);
    if (TAGLIKE.test(v)) return sanitize(v);
    return v.split(/\n{2,}/).map(function (p) { p = p.trim(); return p ? '<p data-anim="none">' + esc(p).replace(/\n/g, "<br>") + "</p>" : ""; }).join("");
  }
  // inline text (titles, labels): simple HTML allowed, sanitized
  function inline(v) {
    v = String(v == null ? "" : v);
    return TAGLIKE.test(v) ? sanitize(v) : esc(v);
  }
  function squash(v) { return String(v == null ? "" : v).replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, ""); }
  // pictures: relative, http(s), blob:, data:image/* (SVG pictures in <img> cannot run script)
  function safeUrl(u) {
    if (u && typeof u === "object") u = u.src || u.url || "";
    u = String(u == null ? "" : u).trim();
    if (!u) return "";
    var s = squash(u), m = /^([a-z][a-z0-9+.\-]*):/i.exec(s);
    if (!m) return u;
    var sc = m[1].toLowerCase();
    if (sc === "http" || sc === "https" || sc === "blob") return u;
    if (sc === "data" && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(s)) return u;
    return "";
  }
  function idSafe(s) { return String(s == null ? "" : s).replace(/[^\w\-:.]/g, ""); }
  function fmtNum(v, dec, loc) {
    var d = dec == null ? (Math.abs(v) < 10 && Math.round(v) !== v ? 1 : 0) : dec;
    try { return Math.abs(v).toLocaleString(loc || "en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); } catch (e) { return Math.abs(v).toFixed(d); }
  }
  function fmt(v, o) {
    o = o || {};
    v = num(v, 0);
    // options.compact (C5): big numbers rounded, "$14.9K", "1.2M", "3B" (off unless the chart asks for it)
    if (o.compact && Math.abs(v) >= 1000) {
      var av = Math.abs(v), u = av >= 1e9 ? [1e9, "B"] : av >= 1e6 ? [1e6, "M"] : [1e3, "K"], q = av / u[0];
      var t = q >= 100 ? String(Math.round(q)) : fmtNum(q, Math.round(q * 10) % 10 ? 1 : 0, o.locale);
      return (v < 0 ? "−" : "") + (o.prefix || "") + t + u[1] + (o.suffix || "");
    }
    return (v < 0 ? "−" : "") + (o.prefix || "") + fmtNum(v, o.decimals, o.locale) + (o.suffix || "");
  }
  function decOf(v) {
    var s = String(v == null ? "" : v).replace(/[,\s]/g, "");
    var m = /\.(\d+)/.exec(s);
    return m ? Math.min(4, m[1].length) : 0;
  }
  function attrJSON(o) { return esc(JSON.stringify(o)); }

  /* ═══════════════════════ charts (string SVG; editor static + reader live) ═══════════════════════ */
  // rows: [[label,value]] | [{label|name, value|v, highlight}] | {label:value} | [numbers]
  function rows(data) {
    if (!data) return [];
    if (!Array.isArray(data)) {
      if (typeof data === "object") return Object.keys(data).map(function (k) { return { label: k, value: num(data[k], 0) }; });
      return [];
    }
    return data.map(function (d, i) {
      if (Array.isArray(d)) return { label: String(d[0]), value: num(d[1], 0) };
      if (typeof d === "number" || typeof d === "string") return { label: String(i + 1), value: num(d, 0) };
      d = d || {};
      return {
        label: plain(d.label != null ? d.label : d.name != null ? d.name : i + 1),
        value: num(d.value != null ? d.value : d.v, 0),
        hl: !!d.highlight,
        prefix: d.prefix, suffix: d.suffix, decimals: d.decimals != null ? d.decimals : null,
      };
    });
  }
  function isHl(h, it, i) {
    if (it.hl) return true;
    if (h == null || h === false) return false;
    if (!Array.isArray(h)) h = [h];
    return h.some(function (x) { return x === i || String(x) === it.label; });
  }
  // one step → a chart state {items:[{key,label,value,pos,hl}], series:[{key,name,values}], labels, hlIndex, title}
  function chartState(type, step, o) {
    step = step || {};
    var st = { o: step.options && typeof step.options === "object" ? chartOpts(step.options) : null, title: plain(step.title || ""), labels: arr(step.labels || o.labels).map(plain), items: [], series: [], hlIndex: null, note: plain(step.note || "") };
    if (type === "line") {
      var d = step.data, S;
      if (Array.isArray(d) && (typeof d[0] === "number" || typeof d[0] === "string" || d[0] == null)) S = [{ name: o.seriesName || "", values: d }];
      else S = arr(d).map(function (s) { return Array.isArray(s) ? { name: "", values: s } : s || {}; });
      var hs = step.highlightSeries;
      st.series = S.map(function (s, i) {
        return { key: String(s.name != null && s.name !== "" ? s.name : i), name: plain(s.name || ""), values: arr(s.values).map(function (v) { return v == null || v === "" ? null : num(v, null); }), hl: hs != null ? hs === i || hs === s.name : i === 0 };
      });
      if (typeof step.highlight === "number") st.hlIndex = step.highlight;
      return st;
    }
    var list = type === "stat" ? arr(step.data).map(function (x, i) {
      if (typeof x !== "object" || x == null) x = { value: x };
      return { label: plain(x.label || ""), value: num(x.value, 0), hl: !!x.highlight, prefix: x.prefix, suffix: x.suffix, decimals: x.decimals != null ? x.decimals : decOf(x.value), key: String(i) };
    }) : rows(step.data);
    list.forEach(function (it, i) { it.key = it.key || it.label; it.hl = isHl(step.highlight, it, i); });
    // step.compare: values to mark with a thin "ghost" tick (e.g. 2015 vs 2025); label: step.compareLabel
    if (step.compare != null) {
      var cm = {};
      rows(step.compare).forEach(function (r) { cm[r.label] = r.value; });
      list.forEach(function (it) { if (cm[it.label] != null) it.cmp = cm[it.label]; });
    }
    if (step.compareLabel) st.compareLabel = plain(step.compareLabel);
    if (type === "ranking") {
      var sorted = list.slice().sort(function (a, b) { return o.ascending ? a.value - b.value : b.value - a.value; });
      sorted.forEach(function (it, i) { it.pos = i; });
      if (o.limit) list = list.filter(function (it) { return it.pos < o.limit; });
    } else {
      // options.sort (bars / columns): "desc" largest first, "asc" smallest first, "name" A–Z; default = as typed
      var so = (st.o && st.o.sort) || o.sort;
      if ((type === "bar" || type === "column") && (so === "desc" || so === "asc" || so === "name")) {
        list = list.slice().sort(function (a, b) { return so === "name" ? String(a.label).localeCompare(String(b.label)) : so === "asc" ? a.value - b.value : b.value - a.value; });
      }
      list.forEach(function (it, i) { it.pos = i; });
    }
    st.items = list;
    return st;
  }
  function chartScale(type, states, o) {
    var vals = [];
    states.forEach(function (s) {
      s.items.forEach(function (it) { vals.push(it.value); if (it.cmp != null) vals.push(it.cmp); });
      s.series.forEach(function (se) { se.values.forEach(function (v) { if (v != null) vals.push(v); }); });
    });
    if (!vals.length) vals = [0, 1];
    var mx = o.max != null ? num(o.max, 1) : Math.max.apply(null, vals.map(Math.abs));
    var mn = o.min != null ? num(o.min, 0) : Math.min.apply(null, vals);
    if (type === "line" && o.zeroBase !== false && mn >= 0 && o.min == null) mn = 0;
    if (!(mx > 0)) mx = 1;
    if (type === "line" && mx === mn) mx = mn + 1;
    var pos = Math.max(0, o.max != null ? num(o.max, 1) : Math.max.apply(null, vals)), neg = Math.max(0, -(o.min != null ? num(o.min, 0) : Math.min.apply(null, vals)));
    return { max: mx, min: mn, pos: pos || (neg ? 0 : 1), neg: neg };
  }
  // options.scale: "shared" (one axis for all steps: bars really grow/shrink) | "perStep" (each step
  // fills the chart) | default: shared when every step shows the same categories/series, else per step.
  // Sets st.sc on every state; the reader animates between scales.
  function setScales(type, states, o) {
    // options.ghost: "previous" = every step marks the previous step's values
    if (o.ghost === "previous") states.forEach(function (st, k) {
      if (!k) return;
      var prev = {};
      states[k - 1].items.forEach(function (it) { prev[it.key] = it.value; });
      st.items.forEach(function (it) { if (it.cmp == null && prev[it.key] != null) it.cmp = prev[it.key]; });
    });
    var mode = o.scale === "shared" || o.scale === "perStep" ? o.scale : "";
    if (!mode) {
      var key = function (st) { return st.items.map(function (it) { return it.key; }).sort().join("|") + "#" + st.series.map(function (x) { return x.key; }).sort().join("|"); };
      var k0 = states.length ? key(states[0]) : "";
      mode = states.every(function (st) { return key(st) === k0; }) ? "shared" : "perStep";
    }
    var shared = chartScale(type, states, o);
    states.forEach(function (st) { st.sc = mode === "shared" ? shared : chartScale(type, [st], o); });
    return shared;
  }
  // options.walk: how many things to step through (bars/slices in display order, or the points of a line)
  var WALK_TYPES = { bar: 1, column: 1, ranking: 1, donut: 1, waffle: 1, line: 1 };
  function walkCount(type, states) {
    if (!WALK_TYPES[type] || !states.length) return 0;
    var st = states[0];
    if (type === "line") return st.series.reduce(function (m, s) { return Math.max(m, s.values.length); }, 0);
    return st.items.length;
  }
  // a copy of a state with only item/point i highlighted
  function walkState(type, st, i) {
    var out = {};
    for (var k in st) out[k] = st[k];
    if (type === "line") { out.hlIndex = i; return out; }
    out.items = st.items.map(function (it) { var c = {}; for (var k2 in it) c[k2] = it[k2]; c.hl = Math.round(it.pos) === i; return c; });
    return out;
  }
  function lerpState(a, b, t) {
    if (!a || t >= 1) return b;
    var out = { title: b.title, labels: b.labels, hlIndex: b.hlIndex, note: b.note, items: [], series: [] };
    if (a.sc && b.sc) out.sc = { max: a.sc.max + (b.sc.max - a.sc.max) * t, min: a.sc.min + (b.sc.min - a.sc.min) * t, pos: (a.sc.pos || 0) + ((b.sc.pos || 0) - (a.sc.pos || 0)) * t, neg: (a.sc.neg || 0) + ((b.sc.neg || 0) - (a.sc.neg || 0)) * t };
    else out.sc = b.sc;
    out.o = b.o; out.compareLabel = b.compareLabel;
    var am = {};
    a.items.forEach(function (it) { am[it.key] = it; });
    out.items = b.items.map(function (it) {
      var f = am[it.key], o = {};
      for (var k in it) o[k] = it[k];
      o.value = f ? f.value + (it.value - f.value) * t : it.value * t;
      o.pos = f ? f.pos + (it.pos - f.pos) * t : it.pos;
      if (it.cmp != null && f && f.cmp != null) o.cmp = f.cmp + (it.cmp - f.cmp) * t;
      return o;
    });
    var asm = {};
    a.series.forEach(function (s) { asm[s.key] = s; });
    out.series = b.series.map(function (s) {
      var f = asm[s.key];
      var vals = s.values.map(function (v, i) {
        if (v == null) return null;
        var fv = f ? f.values[i] : null;
        if (fv == null && f) { for (var j = Math.min(i, f.values.length - 1); j >= 0; j--) if (f.values[j] != null) { fv = f.values[j]; break; } }
        return fv == null ? v : fv + (v - fv) * t;
      });
      return { key: s.key, name: s.name, values: vals, hl: s.hl };
    });
    return out;
  }
  function T(x, y, s, cls, o) {
    o = o || {};
    return '<text x="' + r1(x) + '" y="' + r1(y) + '" class="' + cls + '"' + (o.anchor ? ' text-anchor="' + o.anchor + '"' : "") +
      ' font-size="' + r1(o.size || 14) + '"' + (o.weight ? ' font-weight="' + o.weight + '"' : "") + ">" + esc(s) + "</text>";
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function rect(x, y, w, h, cls, rx) { return '<rect x="' + r1(x) + '" y="' + r1(y) + '" width="' + r1(Math.max(0, w)) + '" height="' + r1(Math.max(0, h)) + '" class="' + cls + '"' + (rx ? ' rx="' + rx + '"' : "") + "/>"; }
  function fit(s, maxChars) {
    s = String(s || "");
    maxChars = Math.max(3, Math.floor(maxChars));
    return s.length > maxChars ? s.slice(0, maxChars - 1).replace(/\s+$/, "") + "…" : s;
  }
  function wrap2(s, maxChars, lines) {
    var words = String(s || "").split(/\s+/).filter(Boolean), out = [], line = "";
    words.forEach(function (w) { if (!line) line = w; else if ((line + " " + w).length <= maxChars) line += " " + w; else { out.push(line); line = w; } });
    if (line) out.push(line);
    if (out.length > lines) { out = out.slice(0, lines); out[lines - 1] = fit(out[lines - 1] + "…", maxChars); }
    return out.map(function (l) { return fit(l, maxChars); });
  }
  function arc(cx, cy, r, r0, a0, a1) {
    if (a1 - a0 >= 359.99) a1 = a0 + 359.99;
    var p = function (rad, deg) { var t = deg * Math.PI / 180; return r1(cx + Math.cos(t) * rad) + " " + r1(cy + Math.sin(t) * rad); };
    var large = a1 - a0 > 180 ? 1 : 0;
    return "M " + p(r, a0) + " A " + r1(r) + " " + r1(r) + " 0 " + large + " 1 " + p(r, a1) + " L " + p(r0, a1) + " A " + r1(r0) + " " + r1(r0) + " 0 " + large + " 0 " + p(r0, a0) + " Z";
  }
  var GREYS = ["c-g1", "c-g2", "c-g3", "c-g4"];
  function itemFmt(it, o) { return fmt(it.value, { prefix: it.prefix != null ? it.prefix : o.prefix, suffix: it.suffix != null ? it.suffix : o.suffix, decimals: it.decimals != null ? it.decimals : o.decimals, locale: o.locale, compact: o.compact }); }
  // type, state, options, scale, width, height (px) → inner SVG markup
  function chartBody(type, st, o, sc, w, h) {
    if (st.sc) sc = st.sc;
    if (st.o) { var mo = {}; for (var k0 in o) mo[k0] = o[k0]; for (var k1 in st.o) mo[k1] = st.o[k1]; o = mo; }
    var fs = clamp(Math.min(w / 34, h / 22), 11, 17), out = "";
    var items = st.items, n = Math.max(1, items.length);
    var anyHl = items.some(function (it) { return it.hl; });
    // options.share: each bar also shows its share of the total; options.showTotal: a "Total" line at the bottom
    var sum = items.reduce(function (a, it) { return a + Math.max(0, it.value); }, 0);
    var vtxt = function (it) { var t = itemFmt(it, o); if (o.share && sum > 0 && it.value >= 0) { var sp = (it.value / sum) * 100; t += " (" + fmtNum(sp, sp < 10 && Math.round(sp) !== sp ? 1 : 0) + "%)"; } return t; };
    if (o.showTotal && (type === "bar" || type === "column" || type === "ranking") && items.length) {
      h -= fs * 1.8;
      out += T(0, h + fs * 1.45, "Total: " + fmt(sum, { prefix: o.prefix, suffix: o.suffix, decimals: o.decimals, locale: o.locale, compact: o.compact }), "c-ink", { size: fs, weight: 700 });
    }
    if (type === "bar" || type === "ranking") {
      var rank = type === "ranking";
      var maxLab = Math.max.apply(null, items.map(function (it) { return it.label.length; }).concat([4]));
      var rankW = rank ? fs * 2.2 : 0;
      // narrow screens (phones): when the names don't fit beside the bars, each name goes above its bar, full width
      var need = maxLab * fs * 0.56 + 10;
      var above = need > w * 0.45 || (need > w * 0.36 && w < 640);
      var rowH = Math.min(fs * (above ? 4.1 : 3.4), h / n), bh = rowH * (above ? 0.4 : 0.6), top = (h - rowH * n) / 2;
      var labW = above ? 0 : Math.min(w * 0.45, need);
      var valW = Math.max.apply(null, items.map(function (it) { return vtxt(it).length; }).concat([3])) * fs * 0.62 + 10;
      var neg = Math.max(0, sc.neg || 0), pos = Math.max(1e-9, sc.pos != null ? sc.pos : sc.max), tot = pos + neg;
      var valL = neg ? valW : 0; // negative bars need room for their value on the left
      var px = rankW + labW + valL, pw = Math.max(20, w - px - valW);
      var zx = px + (neg / tot) * pw; // zero line (diverging bars)
      if (neg) out += '<line x1="' + r1(zx) + '" x2="' + r1(zx) + '" y1="' + r1(top) + '" y2="' + r1(top + rowH * n) + '" class="c-axis"/>';
      items.forEach(function (it, i) {
        var y = top + rowH * ((rank ? it.pos : i) + 0.5) + (above ? fs * 0.55 : 0);
        var hl = it.hl || (rank && !anyHl && Math.round(it.pos) === 0);
        var bw = Math.max(1.5, (Math.abs(it.value) / tot) * pw), left = it.value < 0;
        if (rank) out += T(rankW / 2, y + fs * 0.35, String(Math.round(it.pos) + 1), hl ? "c-hlt" : "c-muted", { anchor: "middle", size: fs, weight: 700 });
        if (above) out += T(rankW, y - bh / 2 - fs * 0.45, fit(it.label, (w - rankW) / (fs * 0.52)), "c-ink", { size: fs, weight: hl ? 700 : 400 });
        else out += T(rankW + labW - 8, y + fs * 0.35, fit(it.label, (labW - 10) / (fs * 0.54)), "c-ink", { anchor: "end", size: fs, weight: hl ? 700 : 400 });
        out += rect(left ? zx - bw : zx, y - bh / 2, bw, bh, hl ? "c-hl" : "c-base", 2);
        if (it.cmp != null) { var gx = zx + (it.cmp / tot) * pw; out += '<line x1="' + r1(gx) + '" x2="' + r1(gx) + '" y1="' + r1(y - bh / 2 - 4) + '" y2="' + r1(y + bh / 2 + 4) + '" class="c-ghost"/>'; }
        out += T(left ? zx - bw - 6 : zx + bw + 6, y + fs * 0.35, vtxt(it), hl ? "c-hlt" : "c-ink", { size: fs, weight: 700, anchor: left ? "end" : null });
      });
      if (st.compareLabel && items.some(function (it) { return it.cmp != null; })) out += T(w, Math.max(fs, top - fs * 0.6), "│ " + st.compareLabel, "c-muted", { anchor: "end", size: fs * 0.85 });
    } else if (type === "column") {
      var slot = w / n, cw = Math.min(slot * 0.62, fs * 6), labH = fs * 2.8, base = h - labH;
      var cneg = Math.max(0, sc.neg || 0), cpos = Math.max(1e-9, sc.pos != null ? sc.pos : sc.max), ctot = cpos + cneg;
      var ctop = fs * 2, cbot = cneg ? base - fs * 1.6 : base, ph = cbot - ctop;
      var zy = ctop + (cpos / ctot) * ph; // zero line
      out += '<line x1="0" x2="' + r1(w) + '" y1="' + r1(zy) + '" y2="' + r1(zy) + '" class="c-axis"/>';
      items.forEach(function (it, i) {
        var x = slot * (i + 0.5), bh2 = (Math.abs(it.value) / ctot) * ph, down = it.value < 0;
        out += rect(x - cw / 2, down ? zy : zy - bh2, cw, bh2, it.hl ? "c-hl" : "c-base", 2);
        if (it.cmp != null) { var gy = zy - (it.cmp / ctot) * ph; out += '<line x1="' + r1(x - cw / 2 - 4) + '" x2="' + r1(x + cw / 2 + 4) + '" y1="' + r1(gy) + '" y2="' + r1(gy) + '" class="c-ghost"/>'; }
        out += T(x, down ? zy + bh2 + fs * 1.1 : zy - bh2 - 6, vtxt(it), it.hl ? "c-hlt" : "c-ink", { anchor: "middle", size: o.share ? fs * 0.85 : fs, weight: 700 });
        wrap2(it.label, slot / (fs * 0.56), 2).forEach(function (ln, k) { out += T(x, base + fs * 1.25 * (k + 1), ln, "c-ink", { anchor: "middle", size: fs * 0.92, weight: it.hl ? 700 : 400 }); });
      });
      if (st.compareLabel && items.some(function (it) { return it.cmp != null; })) out += T(w, fs * 0.9, "— " + st.compareLabel, "c-muted", { anchor: "end", size: fs * 0.85 });
    } else if (type === "line") {
      var S = st.series, nPts = Math.max.apply(null, S.map(function (s) { return s.values.length; }).concat([o.points || 0, st.labels.length, 2]));
      var named = S.some(function (s) { return s.name; });
      var tickW = fs * 3.6, x0 = tickW, x1 = w - (named ? Math.min(w * 0.28, fs * 9) : fs), y0 = h - fs * 2.2, y1 = fs * 1.6;
      var xOf = function (i) { return x0 + (nPts === 1 ? (x1 - x0) / 2 : (i / (nPts - 1)) * (x1 - x0)); };
      var yOf = function (v) { return y0 - ((v - sc.min) / (sc.max - sc.min)) * (y0 - y1); };
      [sc.min, (sc.min + sc.max) / 2, sc.max].forEach(function (t) {
        out += '<line x1="' + r1(x0) + '" x2="' + r1(x1) + '" y1="' + r1(yOf(t)) + '" y2="' + r1(yOf(t)) + '" class="c-grid"/>';
        out += T(x0 - 6, yOf(t) + fs * 0.35, fmt(t, { prefix: o.prefix, suffix: o.suffix, decimals: o.tickDecimals != null ? o.tickDecimals : Math.abs(t) < 10 && Math.round(t) !== t ? 1 : 0, locale: o.locale, compact: o.compact }), "c-muted", { anchor: "end", size: fs * 0.85 });
      });
      var every = Math.max(1, Math.ceil(nPts / Math.max(2, Math.floor((x1 - x0) / (fs * 5)))));
      for (var i = 0; i < nPts; i++) {
        if (st.labels[i] == null || (i % every && i !== nPts - 1 && i !== st.hlIndex)) continue;
        out += T(xOf(i), y0 + fs * 1.5, fit(st.labels[i], 10), i === st.hlIndex ? "c-hlt" : "c-muted", { anchor: "middle", size: fs * 0.85 });
      }
      S.slice().sort(function (a, b) { return (a.hl ? 1 : 0) - (b.hl ? 1 : 0); }).forEach(function (s, si) {
        var pts = [];
        s.values.forEach(function (v, k) { if (v != null) pts.push([xOf(k), yOf(v), k, v]); });
        if (!pts.length) return;
        out += '<polyline fill="none" class="' + (s.hl ? "s-hl" : "s-base") + '" stroke-width="' + (s.hl ? 3.5 : 2.5) + '" stroke-linejoin="round" stroke-linecap="round" points="' + pts.map(function (p) { return r1(p[0]) + "," + r1(p[1]); }).join(" ") + '"/>';
        var last = pts[pts.length - 1];
        out += '<circle cx="' + r1(last[0]) + '" cy="' + r1(last[1]) + '" r="4" class="' + (s.hl ? "c-hl" : "c-base") + '"/>';
        if (s.name) out += T(last[0] + 8, last[1] + fs * 0.35, fit(s.name, 14) + " " + fmt(last[3], o), s.hl ? "c-hlt" : "c-muted", { size: fs * 0.9, weight: 700 });
        if (s.hl && st.hlIndex != null) {
          var hp = pts.filter(function (p) { return p[2] === st.hlIndex; })[0];
          if (hp) {
            out += '<circle cx="' + r1(hp[0]) + '" cy="' + r1(hp[1]) + '" r="7" class="c-hl c-ring"/>';
            var note = st.note || ((st.labels[hp[2]] ? st.labels[hp[2]] + ": " : "") + fmt(hp[3], o));
            var nx = clamp(hp[0], x0 + fs * 5, x1 - fs * 5);
            out += T(nx, Math.max(fs, hp[1] - fs * 1.1), fit(note, 32), "c-ink", { anchor: "middle", size: fs, weight: 700 });
          }
        }
      });
    } else if (type === "donut") {
      var total = items.reduce(function (s2, it) { return s2 + Math.max(0, it.value); }, 0) || 1;
      var side = w >= 520 && w / h > 0.9;
      var legRow = fs * 2;
      var r = side ? Math.min(h / 2 - 12, w * 0.27) : Math.min(w / 2 - 12, (h - legRow * n) / 2 - 14, h * 0.32);
      r = Math.max(30, r);
      var cx = side ? r + 12 : w / 2, cy = side ? h / 2 : r + 12, r0 = r * 0.58, cum = -90;
      var firstHl = !anyHl;
      items.forEach(function (it, i) {
        var span = (Math.max(0, it.value) / total) * 360, a0 = cum, a1 = cum + span;
        cum = a1;
        if (span <= 0.01) return;
        var hl = it.hl || (firstHl && i === 0);
        var mid = (a0 + a1) / 2 * Math.PI / 180, off = it.hl ? r * 0.05 : 0;
        out += '<path d="' + arc(cx + Math.cos(mid) * off, cy + Math.sin(mid) * off, r, r0, a0, a1) + '" class="' + (hl ? "c-hl" : GREYS[i % 4]) + ' c-sep"/>';
      });
      if (o.centerLabel) out += T(cx, cy + fs * 0.35, fit(plain(o.centerLabel), r0 / (fs * 0.3)), "c-ink", { anchor: "middle", size: fs * 1.1, weight: 700 });
      var lx = side ? cx + r + fs * 1.6 : fs, ly = side ? cy - (legRow * n) / 2 + legRow / 2 : cy + r + fs * 1.8;
      var legW = w - lx;
      items.forEach(function (it, i) {
        var y = ly + i * legRow, hl = it.hl || (firstHl && i === 0);
        var pct = (Math.max(0, it.value) / total) * 100;
        out += rect(lx, y - fs * 0.8, fs, fs, hl ? "c-hl" : GREYS[i % 4], 2);
        out += T(lx + fs * 1.5, y + fs * 0.1, fmtNum(pct, pct < 10 && Math.round(pct) !== pct ? 1 : 0) + "%", hl ? "c-hlt" : "c-ink", { size: fs * 1.05, weight: 700 });
        out += T(lx + fs * 5.2, y + fs * 0.1, fit(it.label, (legW - fs * 5.4) / (fs * 0.54)), "c-ink", { size: fs, weight: hl ? 700 : 400 });
      });
    } else if (type === "waffle") {
      var tot = Math.round(clamp(num(o.total, 100), 1, 400));
      var cols = o.cols || (tot === 100 ? 10 : Math.max(1, Math.round(Math.sqrt(tot * (w / Math.max(1, h - fs * 3))))));
      var nr = Math.ceil(tot / cols), legH = fs * 2.4;
      var cell = Math.min(w / cols, (h - legH) / nr), gx = (w - cell * cols) / 2, gy = Math.max(0, (h - legH - cell * nr) / 2);
      var owner = [], cats = items.map(function (it, i) { return { it: it, cls: it.hl || (!anyHl && i === 0) ? "c-hl" : GREYS[Math.min(i, 3)] }; });
      cats.forEach(function (c) { for (var k = 0; k < Math.round(Math.max(0, c.it.value)); k++) owner.push(c.cls); });
      for (var u = 0; u < tot; u++) {
        var x = gx + (u % cols) * cell, y2 = gy + Math.floor(u / cols) * cell;
        out += rect(x + cell * 0.08, y2 + cell * 0.08, cell * 0.84, cell * 0.84, owner[u] || "c-rest", Math.max(1, cell * 0.12));
      }
      var lw = w / Math.max(1, cats.length + (o.restLabel ? 1 : 0));
      cats.forEach(function (c, i) {
        out += rect(lw * i, h - fs * 1.3, fs, fs, c.cls, 2) + T(lw * i + fs * 1.4, h - fs * 0.4, fit(c.it.label + " " + itemFmt(c.it, o), (lw - fs * 1.6) / (fs * 0.54)), "c-ink", { size: fs * 0.95 });
      });
      if (o.restLabel) out += rect(lw * cats.length, h - fs * 1.3, fs, fs, "c-rest", 2) + T(lw * cats.length + fs * 1.4, h - fs * 0.4, fit(plain(o.restLabel), (lw - fs * 1.6) / (fs * 0.54)), "c-ink", { size: fs * 0.95 });
    } else if (type === "stat") {
      var colsN = n <= 3 ? n : Math.ceil(n / 2), rowsN = Math.ceil(n / colsN);
      var cw2 = w / colsN, ch = h / rowsN;
      items.forEach(function (it, i) {
        var cx2 = cw2 * ((i % colsN) + 0.5), cy2 = ch * Math.floor(i / colsN) + ch / 2;
        var vt = itemFmt(it, o);
        var big = clamp(Math.min(cw2 * 0.8 / Math.max(2.5, vt.length * 0.64), ch * 0.4), fs * 1.4, fs * 4.6);
        out += T(cx2, cy2, vt, it.hl || n === 1 ? "c-hlt" : "c-ink", { anchor: "middle", size: big, weight: 700 });
        wrap2(it.label, cw2 / (fs * 0.56), 2).forEach(function (ln, k) { out += T(cx2, cy2 + fs * 2 + k * fs * 1.25, ln, "c-muted", { anchor: "middle", size: fs }); });
      });
    }
    return out;
  }
  function chartSVG(type, st, o, sc, w, h, label) {
    w = Math.max(120, w); h = Math.max(100, h);
    return '<svg xmlns="http://www.w3.org/2000/svg" class="ias2d-chart-svg" viewBox="0 0 ' + r1(w) + " " + r1(h) + '" width="' + r1(w) + '" height="' + r1(h) + '" role="img" aria-label="' + esc(label || "Chart") + '">' + chartBody(type, st, o, sc, w, h) + "</svg>";
  }
  function chartAlt(type, st, o) {
    if (o && o.compact) { var ox = {}; for (var kx in o) ox[kx] = o[kx]; delete ox.compact; o = ox; } // screen readers hear the exact numbers
    if (type === "line") return (st.title ? st.title + ": " : "") + st.series.map(function (s) { var v = s.values.filter(function (x) { return x != null; }); return (s.name ? s.name + " " : "") + (v.length ? "from " + fmt(v[0], o) + " to " + fmt(v[v.length - 1], o) : ""); }).join("; ");
    return (st.title ? st.title + ": " : "") + st.items.slice().sort(function (a, b) { return a.pos - b.pos; }).map(function (it) { return (it.label ? it.label + " " : "") + itemFmt(it, o); }).join(", ");
  }
  function chartTable(type, st, o) {
    if (o && o.compact) { var ox = {}; for (var kx in o) ox[kx] = o[kx]; delete ox.compact; o = ox; } // the table keeps the exact numbers
    var head = st.title ? "<caption>" + esc(st.title) + "</caption>" : "";
    if (type === "line") {
      var n = Math.max.apply(null, st.series.map(function (s) { return s.values.length; }).concat([0]));
      var h = "<tr><th scope=\"col\"></th>" + st.series.map(function (s, i) { return '<th scope="col">' + esc(s.name || "Value " + (i + 1)) + "</th>"; }).join("") + "</tr>";
      var b = "";
      for (var i = 0; i < n; i++) b += '<tr><th scope="row">' + esc(st.labels[i] != null ? st.labels[i] : i + 1) + "</th>" + st.series.map(function (s) { return "<td>" + (s.values[i] == null ? "" : esc(fmt(s.values[i], o))) + "</td>"; }).join("") + "</tr>";
      return '<table class="ias2d-table">' + head + "<thead>" + h + "</thead><tbody>" + b + "</tbody></table>";
    }
    return '<table class="ias2d-table">' + head + "<tbody>" + st.items.slice().sort(function (a, b2) { return a.pos - b2.pos; }).map(function (it) { return '<tr><th scope="row">' + esc(it.label) + "</th><td>" + esc(itemFmt(it, o)) + "</td></tr>"; }).join("") + "</tbody></table>";
  }

  /* ═══════════════════════ EDITOR: markup ═══════════════════════ */
  // svg string → sanitized markup with every id prefixed (several blocks on one page, no clobbering)
  function prefixSVG(svg, p) {
    var html = sanitize(String(svg || ""));
    if (!/<svg[\s>]/i.test(html) || !IAS.inertDiv) return { html: TAGLIKE.test(html) ? html : "", ratio: 0 };
    var d = IAS.inertDiv();
    d.innerHTML = html;
    var root = d.querySelector("svg");
    if (!root) return { html: "", ratio: 0 };
    var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    all.forEach(function (el) {
      if (el.id) el.id = p + idSafe(el.id);
      for (var i = 0; i < el.attributes.length; i++) {
        var a = el.attributes[i], v = a.value;
        if ((a.name === "href" || a.name === "xlink:href") && /^#/.test(v)) el.setAttribute(a.name, "#" + p + idSafe(v.slice(1)));
        else if (/url\(\s*['"]?#/.test(v)) el.setAttribute(a.name, v.replace(/url\(\s*(['"]?)#([\w\-:.]+)\1\s*\)/g, function (m, q, id) { return "url(#" + p + id + ")"; }));
      }
    });
    var vb = String(root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    var ratio = 0;
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) ratio = vb[2] / vb[3];
    else {
      var w = parseFloat(root.getAttribute("width")), h = parseFloat(root.getAttribute("height"));
      if (w > 0 && h > 0) { root.setAttribute("viewBox", "0 0 " + w + " " + h); ratio = w / h; }
    }
    root.removeAttribute("width");
    root.removeAttribute("height");
    root.setAttribute("focusable", "false");
    root.setAttribute("aria-hidden", "true");
    return { html: d.innerHTML, ratio: ratio };
  }
  function ids(list, p) {
    return arr(typeof list === "string" ? list.split(/[\s,]+/) : list).map(idSafe).filter(Boolean).map(function (x) { return p + x; }).join(" ");
  }
  function img(src, alt, extra) {
    src = safeUrl(src);
    if (!src) return "";
    return '<img data-anim="none" src="' + esc(src) + '" alt="' + esc(plain(alt || "")) + '" decoding="async"' + (extra || "") + ">";
  }
  function stepText(s) {
    if (typeof s === "string") return s;
    s = s || {};
    return s.text != null ? s.text : s.html != null ? s.html : "";
  }
  function stepsList(steps, attrsOf, extraOf) {
    return '<ol class="ias2d-steps">' + steps.map(function (s, i) {
      return '<li class="ias2d-step" data-anim="none" data-i="' + i + '"' + (attrsOf ? attrsOf(s || {}, i) : "") + '><div class="ias2d-card" tabindex="-1">' +
        rich(stepText(s)) + (extraOf ? extraOf(s || {}, i) : "") + "</div></li>";
    }).join("") + "</ol>";
  }
  // caption line under a block; data.credit (photo credit) follows it in smaller type
  function capInner(d) { return (d.caption ? inline(d.caption) : "") + (d.credit ? (d.caption ? " " : "") + '<span class="ias2d-credit">' + inline(d.credit) + "</span>" : ""); }
  function caption(d) { return d.caption || d.credit ? '<p class="ias2d-caption" data-anim="none">' + capInner(d) + "</p>" : ""; }
  function figcap(d) { return d.caption || d.credit ? '<figcaption data-anim="none">' + capInner(d) + "</figcaption>" : ""; }
  // d.play (picture sequence, timeline): "once" (default) plays with the scroll going down the first
  // time, then becomes a slider readers move themselves | "scroll" follows the scroll every time | "manual"
  function playMode(v) { return v === "scroll" || v === "manual" ? v : "once"; }
  function pct(v, d) { v = num(v, d); if (v > 1 && v <= 100) v = v / 100; return clamp(v, 0, 1); }

  var RENDER = {
    zoomPan: function (d, p) {
      var steps = arr(d.steps);
      if (!steps.length) steps = [{ x: 0.5, y: 0.5, scale: 1, text: "" }];
      var full = d.layout !== "side";
      return {
        cls: full ? " ias2d-full" : "",
        stage: '<div class="ias2d-zp" data-ratio="' + num(d.ratio, 0) + '">' + img(d.src, d.alt, ' fetchpriority="low"') + "</div>",
        steps: stepsList(steps, function (s) { return ' data-x="' + pct(s.x, 0.5) + '" data-y="' + pct(s.y, 0.5) + '" data-scale="' + clamp(num(s.scale, 1), 1, 8) + '"'; }),
      };
    },
    svgSteps: function (d, p) {
      var sv = prefixSVG(d.svg, p);
      // optional phone copy (same ids, portrait layout): shown below 600 px instead of the wide one
      var svp = d.svgPortrait ? prefixSVG(d.svgPortrait, p + "p-") : { html: "" };
      var steps = arr(d.steps);
      if (!steps.length) steps = [{ text: "" }];
      var lab = ' role="img" aria-label="' + esc(plain(d.alt || d.title || "Diagram")) + '"';
      return {
        attrs: (d.stepMode === "state" ? ' data-stepmode="state"' : "") + (d.phoneZoom === false ? ' data-phonezoom="0"' : ""),
        stage: '<div class="ias2d-svg' + (svp.html ? " ias2d-svg-l" : "") + '"' + lab + (sv.ratio ? ' style="--ar:' + r1(sv.ratio * 1000) / 1000 + '"' : "") + ">" + sv.html + "</div>" +
          (svp.html ? '<div class="ias2d-svg ias2d-svg-p"' + lab + ">" + svp.html + "</div>" : ""),
        steps: stepsList(steps, function (s) {
          var a = "";
          [["show", "show"], ["hide", "hide"], ["highlight", "hl"], ["dim", "dim"], ["draw", "draw"], ["focus", "focus"]].forEach(function (k) { var v = ids(s[k[0]], p); if (v) a += " data-" + k[1] + '="' + esc(v) + '"'; });
          return a;
        }),
      };
    },
    chartSteps: function (d, p) {
      var type = CHART_TYPES.indexOf(d.type) >= 0 ? d.type : "bar";
      var o = chartOpts(d.options);
      var steps = chartStepsOf(d);
      var states = steps.map(function (s) { return chartState(type, s, o); });
      var sc = setScales(type, states, o);
      var st0 = states[0];
      var wn = o.walk ? walkCount(type, states) : 0;
      return {
        walk: wn > 1,
        attrs: wn > 1 ? ' data-walk="' + wn + '" style="--wn:' + wn + '"' : "",
        stage: '<div class="ias2d-chart" data-type="' + type + '" data-opts="' + attrJSON(o) + '" data-scale="' + attrJSON(sc) + '">' +
          '<p class="ias2d-chart-title" data-anim="none" aria-hidden="true">' + esc(st0.title) + "</p>" +
          '<div class="ias2d-chart-box">' + chartSVG(type, st0, o, sc, 640, 420, chartAlt(type, st0, o)) + "</div>" +
          (o.source ? '<p class="ias2d-chart-src" data-anim="none">' + esc(o.source) + "</p>" : "") +
          (o.notes ? '<p class="ias2d-chart-notes" data-anim="none">' + (/^(notes?|notas)\s*:/i.test(o.notes) ? "" : langT("Notes: ")) + esc(o.notes) + "</p>" : "") +
          (o.download ? '<button type="button" class="ias2d-getdata" hidden>Get the data (CSV)</button>' : "") + "</div>",
        steps: stepsList(steps, function (s) { return ' data-chart="' + attrJSON({ data: s.data, highlight: s.highlight, highlightSeries: s.highlightSeries, title: s.title, labels: s.labels, note: s.note, compare: s.compare, compareLabel: s.compareLabel, options: s.options }) + '"'; },
          function (s, i) { return chartTable(type, states[i], o); }),
      };
    },
    mapRoute: function (d, p) {
      var sv = d.svg ? prefixSVG(d.svg, p) : { html: "", ratio: 0 };
      var ratio = num(d.ratio, 0) || sv.ratio || 4 / 3;
      var pts = arr(d.points).map(function (q) { q = q || {}; return { x: pct(q.x, 0.5), y: pct(q.y, 0.5), label: q.label, text: q.text != null ? q.text : q.html }; });
      if (!pts.length) pts = [{ x: 0.5, y: 0.5, label: "", text: "" }];
      var bg = sv.html ? '<div class="ias2d-map-bg">' + sv.html + "</div>" : safeUrl(d.src) ? img(d.src, "", ' class="ias2d-map-bg"') : "";
      var line = pts.map(function (q) { return r1(q.x * 1000) + "," + r1((q.y * 1000) / ratio); });
      if (d.closed && pts.length > 2) line.push(line[0]);
      var pins = pts.map(function (q, i) {
        return '<span class="ias2d-pin' + (q.x > 0.62 ? " is-l" : "") + '" data-i="' + i + '" style="left:' + r1(q.x * 100) + "%;top:" + r1(q.y * 100) + '%"><b>' + (i + 1) + "</b>" + (q.label ? '<em data-anim="none">' + inline(q.label) + "</em>" : "") + "</span>";
      }).join("");
      return {
        attrs: d.phoneZoom === false ? ' data-phonezoom="0"' : num(d.phoneZoom, 0) > 1 ? ' data-phonezoom="' + clamp(num(d.phoneZoom, 1.8), 1, 4) + '"' : "",
        stage: '<div class="ias2d-map" role="img" aria-label="' + esc(plain(d.alt || langT("Map: ") + pts.map(function (q, i) { return (i + 1) + " " + plain(q.label || ""); }).join(", "))) + '" style="--ar:' + r1(ratio * 1000) / 1000 + '" data-closed="' + (d.closed ? 1 : 0) + '"><div class="ias2d-map-in">' + bg +
          '<svg class="ias2d-route" viewBox="0 0 1000 ' + r1(1000 / ratio) + '" preserveAspectRatio="none" aria-hidden="true" focusable="false"><polyline class="ias2d-route-bg" points="' + line.join(" ") + '"/><polyline class="ias2d-route-line" points="' + line.join(" ") + '"/></svg>' + pins + "</div></div>",
        pre: pts,
      };
    },
  };
  // C1 (2026-11-28): one data table per chart. d.data (+ d.labels for lines) is shared by every step;
  // a step changes only its title, text and highlight. Old charts keep their per-step data (step.data wins).
  function chartStepsOf(d) {
    var steps = arr(d && d.steps);
    if (!steps.length) steps = [{}];
    var shared = d && d.data != null;
    return steps.map(function (s) {
      s = typeof s === "string" ? { text: s } : s || {};
      if (s.data != null || !shared) return s.data != null ? s : (function () { var o2 = {}; for (var k2 in s) o2[k2] = s[k2]; o2.data = []; return o2; })();
      var o = {};
      for (var k in s) o[k] = s[k];
      o.data = d.data;
      if (o.labels == null && d.labels != null) o.labels = d.labels;
      return o;
    });
  }
  // CSV of a chart (the readers' "Get the data" button, the editor's download): every step's own table only when steps differ
  function csvCell(v) { v = String(v == null ? "" : v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function chartCSV(type, states) {
    var lines = [], same = states.length < 2 || states.every(function (s) { return JSON.stringify(s.items.map(function (it) { return [it.label, it.value]; })) + JSON.stringify(s.series.map(function (x) { return x.values; })) === JSON.stringify(states[0].items.map(function (it) { return [it.label, it.value]; })) + JSON.stringify(states[0].series.map(function (x) { return x.values; })); });
    (same ? states.slice(0, 1) : states).forEach(function (st, k) {
      if (!same) { if (k) lines.push(""); lines.push(csvCell(st.title || "Step " + (k + 1))); }
      if (type === "line") {
        lines.push(["Label"].concat(st.series.map(function (s, i) { return s.name || "Value " + (i + 1); })).map(csvCell).join(","));
        var n = Math.max.apply(null, st.series.map(function (s) { return s.values.length; }).concat([0]));
        for (var i = 0; i < n; i++) lines.push([st.labels[i] != null ? st.labels[i] : i + 1].concat(st.series.map(function (s) { return s.values[i] == null ? "" : s.values[i]; })).map(csvCell).join(","));
      } else {
        lines.push("Label,Value");
        st.items.forEach(function (it) { lines.push(csvCell(it.label) + "," + csvCell(it.value)); });
      }
    });
    return lines.join("\r\n") + "\r\n";
  }
  // map steps: label as heading in the card
  function mapSteps(pts) {
    return '<ol class="ias2d-steps">' + pts.map(function (q, i) {
      return '<li class="ias2d-step" data-anim="none" data-i="' + i + '" data-x="' + q.x + '" data-y="' + q.y + '"><div class="ias2d-card" tabindex="-1">' +
        (q.label ? '<p class="ias2d-kicker" data-anim="none"><span class="ias2d-num-badge">' + (i + 1) + "</span> " + inline(q.label) + "</p>" : "") + rich(q.text) + "</div></li>";
    }).join("") + "</ol>";
  }
  function chartOpts(o) {
    o = o && typeof o === "object" ? o : {};
    var out = {};
    ["seriesName", "source", "restLabel", "centerLabel", "locale"].forEach(function (k) { if (o[k] != null) out[k] = plain(o[k]).slice(0, 200); });
    if (o.notes != null && plain(o.notes)) out.notes = plain(o.notes).slice(0, 800);
    if (o.sort === "desc" || o.sort === "asc" || o.sort === "name") out.sort = o.sort;
    if (o.share) out.share = true;
    if (o.showTotal) out.showTotal = true;
    if (o.download) out.download = true;
    if (o.compact) out.compact = true;
    ["prefix", "suffix"].forEach(function (k) { if (o[k] != null) out[k] = String(o[k]).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").slice(0, 40); }); // keep " visits"
    ["decimals", "tickDecimals", "max", "min", "total", "cols", "limit", "points"].forEach(function (k) { if (o[k] != null && isFinite(+o[k])) out[k] = +o[k]; });
    if (o.ascending) out.ascending = true;
    if (o.scale === "shared" || o.scale === "perStep") out.scale = o.scale;
    if (o.ghost === "previous") out.ghost = "previous";
    if (o.zeroBase === false) out.zeroBase = false;
    if (o.walk) out.walk = true; // highlight each bar (or point) in turn as readers scroll

    if (Array.isArray(o.labels)) out.labels = o.labels.map(plain);
    return out;
  }

  /* ═══════════════════════ "By the numbers" styles (counter block + stats sections) ═══════════════════════
   * d.style: "callout" (default, old data) | "withChart" | "change" | "versus" | "units" | "ratio" | "list"
   * item: {value, prefix, suffix, decimals, locale, label} + per style:
   *   withChart: series:[earlier values, oldest first] (value = the newest point), seriesLabel
   *   change:    from (earlier value), fromLabel, toLabel, change? (own text, e.g. "+5 pts")
   *   versus:    compare (number), compareLabel
   *   units:     unit (one picture stands for this many), icon (person|house|car|bike|tree|drop|coin|bolt)
   *   ratio:     of (1 in N; value = N when of is missing; value < of = "value in of")
   *   list:      highlight:true marks the item of interest (default: the largest)
   *   every item: sr (own screen-reader sentence, optional)
   * block: source (source line), count (false = no count-up for "callout"; other styles never count).
   * Markup is the same for 2D blocks and stats sections; CSS = NUM_CSS (one copy, injected into exports
   * by IAS_ANIMATE.inject and into the editor page below). Pictures: aria-hidden; one .ias2d-sr sentence each. */
  var NUM_STYLES = ["callout", "withChart", "change", "versus", "units", "ratio", "list"];
  var NUM_ICONS = {
    person: '<circle cx="12" cy="6.5" r="4"/><path d="M4 22c0-5 3.6-8.5 8-8.5s8 3.5 8 8.5z"/>',
    house: '<path d="M12 3 2.5 11H5v10h5.5v-6h3v6H19V11h2.5z"/>',
    car: '<path d="M5 11 7 5.5h10L19 11h1.5a1.5 1.5 0 0 1 1.5 1.5V18h-2.2a2.3 2.3 0 0 1-4.6 0H8.8a2.3 2.3 0 0 1-4.6 0H2v-5.5A1.5 1.5 0 0 1 3.5 11zm2.6 0h8.8l-1.2-3.5H8.8z"/>',
    bike: '<path d="M5.5 11a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2.4a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2zM18.5 11a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2.4a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2z"/><path d="M5 16.6 9.3 8h6.2l3.6 8.3-2 .9-1.8-4.2-3.9 4H5zm6-1.6 2.6-2.7-1-2.3z" />',
    tree: '<path d="M12 2 5 12h3.5L4 18.5h7V22h2v-3.5h7L15.5 12H19z"/>',
    drop: '<path d="M12 2.5S5 10.4 5 15a7 7 0 0 0 14 0c0-4.6-7-12.5-7-12.5z"/>',
    coin: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="6.2" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/>',
    bolt: '<path d="M13.5 2 4.5 13.5H11L9.5 22l10-12.5H13z"/>',
  };
  function optNum(v) { return v == null || v === "" ? null : num(v, null); } // empty form field = not given
  function numStyle(d) { var s = d && d.style; return NUM_STYLES.indexOf(s) >= 0 ? s : "callout"; }
  function numFmt(it, v) {
    var dec = it.decimals != null && it.decimals !== "" ? clamp(+it.decimals | 0, 0, 4) : decOf(it.value);
    v = v == null ? num(it.value, 0) : v;
    return (v < 0 ? "−" : "") + affix(it.prefix) + fmtNum(v, dec, it.locale) + affix(it.suffix);
  }
  function affix(v) { return String(v == null ? "" : v).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").slice(0, 40); } // keeps " min"
  function numDec(it) { return it.decimals != null && it.decimals !== "" ? clamp(+it.decimals | 0, 0, 4) : decOf(it.value); }
  function srEnd(s) { s = String(s || "").trim(); return s && !/[.!?…]$/.test(s) ? s + "." : s; }
  function sourceLine(d) {
    var s = plain(d && d.source);
    if (!s) return "";
    return '<p class="ias-ns-src" data-anim="none">' + esc(/^(source|sources|data|quelle|fuente)\b/i.test(s) ? s : "Source: " + s) + "</p>";
  }
  // the change text: percentage points for % values, else per cent change
  function changeOf(it) {
    var to = num(it.value, 0), fr = optNum(it.from);
    if (it.change != null && String(it.change).trim()) {
      // own text ("+5 pts", "−3%", "doubled"): screen readers hear "up 5 pts" / "down 3%" / the text as written
      var ct = plain(it.change).trim(), cdir = /^[−\-–▼]/.test(ct) ? -1 : 1;
      var cw = /^[+▲]/.test(ct) ? "up " + ct.replace(/^[+▲]\s*/, "") : /^[−\-–▼]/.test(ct) ? "down " + ct.replace(/^[−\-–▼]\s*/, "") : ct;
      return { text: ct, words: cw, dir: cdir };
    }
    if (fr == null) return null;
    var diff = to - fr, dir = diff > 0 ? 1 : diff < 0 ? -1 : 0, sign = dir > 0 ? "+" : dir < 0 ? "−" : "±";
    var dec = numDec(it);
    if (/^\s*%/.test(plain(it.suffix || "")) || /\bpts?\b|points?/i.test(plain(it.suffix || ""))) return { text: sign + fmtNum(Math.abs(diff), dec) + " pts", words: (dir < 0 ? "down " : "up ") + fmtNum(Math.abs(diff), dec) + " points", dir: dir };
    if (!fr) return { text: sign + numFmt(it, Math.abs(diff)), dir: dir };
    var p = (diff / Math.abs(fr)) * 100, pd = Math.abs(p) < 10 && Math.round(p) !== Math.round(p * 10) / 10 ? 1 : 0;
    return { text: sign + fmtNum(Math.abs(p), pd) + "%", words: (dir < 0 ? "down " : "up ") + fmtNum(Math.abs(p), pd) + "%", dir: dir };
  }
  function numSpan(it, mode, count) {
    var v = num(it.value, 0), txt = numFmt(it);
    if (mode === "block" && count) {
      return '<span class="ias2d-num ias-ns-num" data-value="' + v + '" data-dec="' + numDec(it) + '"' + (it.locale ? ' data-locale="' + esc(it.locale) + '"' : "") +
        (it.prefix ? ' data-prefix="' + esc(plain(it.prefix)) + '"' : "") + (it.suffix ? ' data-suffix="' + esc(plain(it.suffix)) + '"' : "") + ' aria-hidden="true">' + esc(txt) + "</span>";
    }
    if (mode === "stats" && count) {
      return '<span class="ias-ns-num ias-count" data-count="' + esc(v) + '" data-decimals="' + numDec(it) + '" data-locale="' + esc(it.locale || "en-US") + '"' +
        (it.prefix ? ' data-prefix="' + esc(plain(it.prefix)) + '"' : "") + (it.suffix ? ' data-suffix="' + esc(plain(it.suffix)) + '"' : "") + ' aria-hidden="true">' + esc(txt) + "</span>";
    }
    return '<span class="ias-ns-num" aria-hidden="true">' + esc(txt) + "</span>";
  }
  function spark(vals, w, h) {
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if (mx === mn) { mx += 1; mn -= 1; }
    var pad = 5, n = vals.length;
    var pts = vals.map(function (v, i) { return [pad + (n === 1 ? (w - 2 * pad) / 2 : (i / (n - 1)) * (w - 2 * pad)), pad + (1 - (v - mn) / (mx - mn)) * (h - 2 * pad)]; });
    var last = pts[pts.length - 1], first = pts[0];
    return '<svg class="ias-ns-spark" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true" focusable="false">' +
      '<polyline class="ias-ns-grow ias-ns-line" pathLength="100" points="' + pts.map(function (p) { return r1(p[0]) + "," + r1(p[1]); }).join(" ") + '"/>' +
      '<circle class="ias-ns-dot0" cx="' + r1(first[0]) + '" cy="' + r1(first[1]) + '" r="2.6"/><circle class="ias-ns-dot1" cx="' + r1(last[0]) + '" cy="' + r1(last[1]) + '" r="4"/></svg>';
  }
  // d = block data or stats data {style, items, source}; mode "block" (counter, 2D runtime) | "stats" (stats section, animate runtime)
  function numbersHTML(d, mode, uid) {
    uid = idSafe(uid || "ias-ns-");
    d = d || {};
    mode = mode === "stats" ? "stats" : "block";
    var style = numStyle(d), items = arr(d.items).map(function (x) { return x && typeof x === "object" ? x : { value: x }; });
    var count = style === "callout" && d.count !== false;
    var na = mode === "block" ? ' data-anim="none"' : "";
    var max = 0;
    items.forEach(function (it) { max = Math.max(max, Math.abs(num(it.value, 0)), Math.abs(num(it.compare, 0))); });
    max = max || 1;
    var order = items.map(function (it, i) { return i; });
    var hlIdx = -1;
    if (style === "list") {
      order.sort(function (a, b) { return num(items[b].value, 0) - num(items[a].value, 0); });
      items.forEach(function (it, i) { if (hlIdx < 0 && it.highlight) hlIdx = i; });
      if (hlIdx < 0) hlIdx = order[0];
    }
    var li = order.map(function (i, rank) {
      var it = items[i], label = it.label ? inline(it.label) : "", plab = plain(it.label || ""), v = num(it.value, 0), txt = numFmt(it);
      var vis = "", sr = "";
      var lab = label ? '<span class="ias-ns-lbl">' + label + "</span>" : "";
      if (style === "withChart") {
        var ser = arr(it.series).map(function (x) { return num(x, null); }).filter(function (x) { return x != null; });
        ser.push(v);
        vis = numSpan(it, mode, false) + lab + (ser.length > 1 ? '<span class="ias-ns-chart">' + spark(ser, 200, 48) + '<span class="ias-ns-axis"><span>' + esc(numFmt(it, ser[0])) + "</span>" + (it.seriesLabel ? "<span>" + esc(plain(it.seriesLabel)) + "</span>" : "") + "<span>" + esc(txt) + "</span></span></span>" : "");
        sr = (plab ? plab + ": " : "") + txt + "." + (ser.length > 1 ? " " + (it.seriesLabel ? plain(it.seriesLabel) + ": " : "") + "from " + numFmt(it, ser[0]) + " to " + txt + "." : "");
      } else if (style === "change") {
        var ch = changeOf(it), fr = optNum(it.from);
        vis = '<span class="ias-ns-pair">' + (fr != null ? '<span class="ias-ns-from"><span class="ias-ns-fromv">' + esc(numFmt(it, fr)) + "</span>" + (it.fromLabel ? '<span class="ias-ns-when">' + esc(plain(it.fromLabel)) + "</span>" : "") + "</span>" +
          '<svg class="ias-ns-arrow ias-ns-grow" viewBox="0 0 40 16" aria-hidden="true" focusable="false"><path d="M2 8h33m-7-6 7 6-7 6"/></svg>' : "") +
          '<span class="ias-ns-to">' + numSpan(it, mode, false) + (it.toLabel ? '<span class="ias-ns-when">' + esc(plain(it.toLabel)) + "</span>" : "") + "</span></span>" +
          (ch ? '<span class="ias-ns-chg" data-dir="' + ch.dir + '">' + (ch.dir > 0 ? "▲ " : ch.dir < 0 ? "▼ " : "") + esc(ch.text) + "</span>" : "") + lab;
        sr = (plab ? plab + ": " : "") + txt + (it.toLabel ? " in " + plain(it.toLabel) : "") + (fr != null ? ", " + (ch && ch.words ? ch.words + " " : "") + "from " + numFmt(it, fr) + (it.fromLabel ? " in " + plain(it.fromLabel) : "") : ch && ch.words ? ", " + ch.words : "") + ".";
      } else if (style === "versus") {
        var cv = optNum(it.compare);
        var bar = function (val, cls, text, name) {
          return '<span class="ias-ns-vrow ' + cls + '"><span class="ias-ns-vname">' + esc(name) + '</span><span class="ias-ns-track"><i class="ias-ns-grow" style="--w:' + r1((Math.abs(val) / max) * 100) + '%"></i></span><span class="ias-ns-vval">' + esc(text) + "</span></span>";
        };
        vis = lab + '<span class="ias-ns-vs">' + bar(v, "is-hl", txt, plain(it.toLabel || "")) + (cv != null ? bar(cv, "", numFmt(it, cv), plain(it.compareLabel || "Compared with")) : "") + "</span>";
        sr = (plab ? plab + ": " : "") + (it.toLabel ? plain(it.toLabel) + " " : "") + txt + (cv != null ? ", compared with " + numFmt(it, cv) + (it.compareLabel ? " for " + plain(it.compareLabel) : "") : "") + ".";
      } else if (style === "units") {
        var unit = Math.abs(num(it.unit, 0)) || 1, n = Math.abs(v) / unit, capped = false;
        if (n > 100) { capped = true; n = 100; }
        var ic = NUM_ICONS[it.icon] ? it.icon : "person", full = Math.floor(n + 1e-9), part = n - full, icons = "";
        for (var k = 0; k < Math.ceil(n - 1e-9); k++) {
          var frac = k < full ? 1 : part;
          icons += '<svg class="ias-ns-ic ias-ns-grow" style="--k:' + k + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"' + (frac < 1 ? ' data-part="1"' : "") + ">" +
            (frac < 1 ? '<clipPath id="' + uid + "c" + rank + '"><rect width="' + r1(24 * frac) + '" height="24"/></clipPath><g class="ias-ns-ghost">' + NUM_ICONS[ic] + '</g><g clip-path="url(#' + uid + "c" + rank + ')">' + NUM_ICONS[ic] + "</g>" : NUM_ICONS[ic]) + "</svg>";
        }
        var key = '<span class="ias-ns-key"><svg class="ias-ns-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + NUM_ICONS[ic] + "</svg> = " + esc(numFmt(Object.assign({}, it, { decimals: decOf(unit) }), unit)) + (capped ? " (first 100 shown)" : "") + "</span>";
        vis = numSpan(it, mode, false) + lab + '<span class="ias-ns-icons" data-n="' + Math.ceil(n) + '">' + icons + "</span>" + key;
        sr = (plab ? plab + ": " : "") + txt + ". Each picture stands for " + numFmt(Object.assign({}, it, { decimals: decOf(unit) }), unit) + ".";
      } else if (style === "ratio") {
        var of = optNum(it.of), top = 1, N = Math.round(Math.abs(v));
        if (of != null && of > 0) { N = Math.round(of); top = Math.abs(v) && Math.abs(v) < of ? Math.round(Math.abs(v)) : 1; }
        N = Math.max(1, N);
        var rtxt = fmtNum(top, 0) + " in " + fmtNum(N, 0), dots = "";
        if (N <= 100) {
          for (var j = 0; j < N; j++) dots += "<i" + (j < top ? ' class="is-hl"' : "") + ' style="--k:' + j + '"></i>';
        }
        vis = '<span class="ias-ns-num" aria-hidden="true">' + esc(rtxt) + "</span>" + lab + (dots ? '<span class="ias-ns-dots ias-ns-grow" data-n="' + N + '" style="--cols:' + (N <= 10 ? N : N <= 30 ? 10 : N <= 60 ? 12 : 20) + '">' + dots + "</span>" : "");
        sr = (plab ? plab + ": " : "") + rtxt + ".";
      } else if (style === "list") {
        vis = '<span class="ias-ns-rank" aria-hidden="true">' + (rank + 1) + "</span>" + '<span class="ias-ns-lrow">' + (label ? '<span class="ias-ns-lbl">' + label + "</span>" : "") +
          '<span class="ias-ns-track"><i class="ias-ns-grow" style="--w:' + r1((Math.abs(v) / max) * 100) + '%"></i></span></span>' + numSpan(it, mode, false);
        sr = (rank + 1) + ". " + (plab ? plab + ": " : "") + txt + ".";
      } else {
        vis = numSpan(it, mode, count) + lab;
        sr = (plab ? plab + ": " : "") + txt + ".";
      }
      if (it.sr) sr = plain(it.sr);
      var hl = style === "list" && i === hlIdx;
      return '<li class="ias-ns-item' + (hl ? " is-hl" : "") + '" role="listitem"' + na + ">" + vis + '<span class="ias2d-sr">' + esc(srEnd(sr)) + "</span></li>";
    }).join("");
    return '<div class="ias-ns" data-style="' + style + '"' + na + '><ul class="ias-ns-list" role="list"' + (style === "list" ? ' data-n="' + items.length + '"' : "") + ">" + li + "</ul>" + sourceLine(d) + "</div>";
  }
  var NUM_CSS = [
    ".ias-ns{--ns-accent:var(--ias2d-accent,var(--ias-accent,var(--ias-brand-accent,#d6452f)));--ns-ink:var(--ias2d-ink,#1b1a17);--ns-muted:var(--ias2d-muted,#6b6358);--ns-rest:var(--ias2d-rest,#e6e1d8);--ns-grey:var(--ias2d-g1,#8f877b);--ns-head:var(--ias2d-head,var(--ias-brand-font-head,Georgia,'Times New Roman',serif));max-width:1000px;margin:0 auto;padding:0 20px;color:var(--ns-ink);text-align:left}",
    ".ias-dark .ias-ns{--ns-ink:#f3efe7;--ns-muted:#bdb5a8;--ns-rest:#3a3732;--ns-grey:#a69e92}",
    ".ias-ns-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:28px 32px}",
    ".ias-ns-item{position:relative;margin:0;padding:14px 0 0;border-top:2px solid var(--ns-ink);min-width:0}",
    ".ias-ns-num{display:block;font:700 clamp(2.3rem,5.6vw,3.6rem)/1.05 var(--ns-head);color:var(--ns-accent);font-variant-numeric:lining-nums tabular-nums;letter-spacing:-.01em;white-space:nowrap}",
    ".ias-ns-lbl{display:block;margin-top:6px;font-size:1rem;line-height:1.4;color:var(--ns-ink);max-width:32ch}",
    ".article-content .ias-ns{padding:0;margin-top:24px}",
    ".ias2d-wrap>.ias-ns{padding:0}",
    ".article-content .ias-ns-list{padding:0!important;margin:0!important;list-style:none!important}",
    ".article-content .ias-ns-item{margin:0!important;padding-left:0!important}",
    ".ias-ns-src{margin:18px 0 0!important;font-size:max(14px,.85rem)!important;line-height:1.4;color:var(--ns-muted)!important}",
    ".ias-ns .ias2d-sr{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
    /* withChart */
    ".ias-ns-chart{display:block;margin-top:10px;max-width:240px}",
    ".ias-ns-spark{display:block;width:100%;height:auto;overflow:visible}",
    ".ias-ns-line{fill:none;stroke:var(--ns-accent);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:100 100;stroke-dashoffset:0}",
    ".ias-ns-dot0{fill:var(--ns-grey)}.ias-ns-dot1{fill:var(--ns-accent)}",
    ".ias-ns-axis{display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums;font-size:.78rem;line-height:1.3;color:var(--ns-muted);margin-top:2px}",
    /* change */
    ".ias-ns-pair{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap}",
    ".ias-ns-from,.ias-ns-to{display:flex;flex-direction:column}",
    ".ias-ns-fromv{font:600 clamp(1.4rem,3vw,1.9rem)/1.1 var(--ns-head);color:var(--ns-grey);font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".ias-ns-when{font-size:.8rem;line-height:1.3;color:var(--ns-muted);margin-top:3px}",
    ".ias-ns-arrow{width:40px;height:16px;flex:none;margin-bottom:22px;fill:none;stroke:var(--ns-ink);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}",
    ".ias-ns-chg{display:inline-block;margin-top:8px;padding:2px 9px;border-radius:99px;background:var(--ns-rest);font-weight:700;font-size:.92rem;line-height:1.5;color:var(--ns-ink);font-variant-numeric:tabular-nums}",
    /* versus + list bars */
    ".ias-ns-vs{display:grid;gap:8px;margin-top:10px}",
    ".ias-ns-vrow{display:grid;grid-template-columns:minmax(0,7.5em) 1fr auto;align-items:center;gap:10px;font-size:.92rem;line-height:1.3}",
    ".ias-ns-vname{color:var(--ns-muted);overflow:hidden;text-overflow:ellipsis}",
    ".ias-ns-vrow.is-hl .ias-ns-vname{color:var(--ns-ink);font-weight:700}",
    ".ias-ns-vval{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".ias-ns-vrow.is-hl .ias-ns-vval{color:var(--ns-accent)}",
    ".ias-ns-track{display:block;height:14px;border-radius:3px;background:transparent;position:relative}",
    ".ias-ns-track>i{display:block;height:100%;width:var(--w,0%);min-width:2px;border-radius:3px;background:var(--ns-grey);transform-origin:0 50%}",
    ".ias-ns-vrow.is-hl .ias-ns-track>i,.ias-ns-item.is-hl .ias-ns-track>i{background:var(--ns-accent)}",
    ".ias-ns[data-style=versus] .ias-ns-lbl{margin:0 0 2px;font-weight:600}",
    ".ias-ns[data-style=list] .ias-ns-list{grid-template-columns:1fr;gap:0;max-width:760px}",
    ".ias-ns[data-style=list] .ias-ns-item{display:grid;grid-template-columns:1.6em 1fr auto;align-items:end;gap:12px;padding:10px 0;border-top:1px solid var(--ias2d-line,rgba(27,26,23,.14))}",
    ".ias-ns[data-style=list] .ias-ns-item:first-child{border-top:2px solid var(--ns-ink)}",
    ".ias-ns[data-style=list] .ias-ns-num{font-size:clamp(1.25rem,2.6vw,1.6rem);color:var(--ns-ink)}",
    ".ias-ns[data-style=list] .is-hl .ias-ns-num{color:var(--ns-accent)}",
    ".ias-ns[data-style=list] .ias-ns-lbl{margin:0 0 5px;max-width:none}",
    ".ias-ns[data-style=list] .is-hl .ias-ns-lbl{font-weight:700}",
    ".ias-ns-rank{font:700 .9rem/1.6 var(--ns-head);color:var(--ns-muted);align-self:center}",
    /* units + ratio */
    ".ias-ns-icons{display:flex;flex-wrap:wrap;gap:3px;margin-top:10px;max-width:340px}",
    ".ias-ns-ic{width:22px;height:22px;fill:var(--ns-accent);flex:none}",
    ".ias-ns-icons[data-n] .ias-ns-ic{width:clamp(14px,calc(300px / 12),24px);height:clamp(14px,calc(300px / 12),24px)}",
    ".ias-ns-ic .ias-ns-ghost{fill:var(--ns-rest)}",
    ".ias-ns-key{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:.82rem;color:var(--ns-muted)}",
    ".ias-ns-key .ias-ns-ic{width:16px;height:16px}",
    ".ias-ns-dots{display:grid;grid-template-columns:repeat(var(--cols,10),minmax(0,14px));gap:5px;margin-top:12px}",
    ".ias-ns-dots i{display:block;aspect-ratio:1;border-radius:50%;background:var(--ns-rest);box-shadow:inset 0 0 0 1px var(--ns-grey)}",
    ".ias-ns-dots i.is-hl{background:var(--ns-accent);box-shadow:none}",
    ".ias-ns[data-style=ratio] .ias-ns-num{white-space:normal}",
    /* motion: graphics grow once when the block arrives; numbers stay readable (only "callout" may count) */
    ".ias2d-on.ias2d-counter .ias-ns-grow,html.ias-anim-on .ias-ns-item[data-ias-a] .ias-ns-grow{transition:transform .9s cubic-bezier(.2,.7,.2,1),opacity .5s ease,stroke-dashoffset 1.1s ease}",
    ".ias2d-on.ias2d-counter:not(.is-in) .ias-ns-track>i.ias-ns-grow,html.ias-anim-on .ias-ns-item[data-ias-a]:not(.ias-in) .ias-ns-track>i.ias-ns-grow{transform:scaleX(0)}",
    ".ias2d-on.ias2d-counter:not(.is-in) .ias-ns-line,html.ias-anim-on .ias-ns-item[data-ias-a]:not(.ias-in) .ias-ns-line{stroke-dashoffset:100}",
    ".ias2d-on.ias2d-counter:not(.is-in) .ias-ns-arrow,html.ias-anim-on .ias-ns-item[data-ias-a]:not(.ias-in) .ias-ns-arrow{opacity:0;transform:translateX(-8px)}",
    ".ias2d-on.ias2d-counter .ias-ns-ic.ias-ns-grow,html.ias-anim-on .ias-ns-item[data-ias-a] .ias-ns-ic.ias-ns-grow{transition-delay:calc(min(var(--k,0),40) * 15ms)}",
    ".ias2d-on.ias2d-counter:not(.is-in) .ias-ns-ic.ias-ns-grow,html.ias-anim-on .ias-ns-item[data-ias-a]:not(.ias-in) .ias-ns-ic.ias-ns-grow{opacity:.15}",
    ".ias-ns-dots i{transition:background-color .4s ease}",
    ".ias2d-on.ias2d-counter:not(.is-in) .ias-ns-dots i.is-hl,html.ias-anim-on .ias-ns-item[data-ias-a]:not(.ias-in) .ias-ns-dots i.is-hl{background:var(--ns-rest)}",
    "@media (prefers-reduced-motion: reduce){.ias-ns *{transition:none!important}}",
    "html.ias-rm .ias-ns *{transition:none!important}",
    "@media (max-width:599px){.ias-ns{padding:0 16px}.ias-ns-list{gap:22px}.ias-ns-num{font-size:clamp(2rem,10vw,2.8rem)}.ias-ns[data-style=callout] .ias-ns-list{grid-template-columns:1fr 1fr;gap:22px 16px}.ias-ns-vrow{grid-template-columns:minmax(0,6em) 1fr auto;font-size:.88rem}.ias-ns-dots{grid-template-columns:repeat(min(var(--cols,10),10),minmax(0,16px))}}",
  ].join("\n");
  // editor page: the styles for previews (exports get NUM_CSS from IAS_ANIMATE.inject)
  try {
    if (W.document && !W.document.getElementById("ias-ns-css")) {
      var nsCss = W.document.createElement("style");
      nsCss.id = "ias-ns-css";
      nsCss.textContent = NUM_CSS;
      (W.document.head || W.document.documentElement).appendChild(nsCss);
    }
  } catch (e) {}

  function renderBody(section, index) {
    var d = section && section.data && typeof section.data === "object" ? section.data : {};
    var name = NAMES.indexOf(d.block) >= 0 ? d.block : "";
    var p = "ias2d-" + (index | 0) + "-";
    var title = section && section.title ? "<h2>" + esc(section.title) + "</h2>" : "";
    var content = section && section.content && plain(section.content) ? sanitize(section.content) : "";
    var intro = title || content ? '<div class="article-content ias2d-intro">' + title + content + "</div>" : "";
    var open = '<div class="ias2d ias2d-' + (name || "none") + '" data-block="' + name + '" data-uid="' + p + '"';
    if (!name) return '<div class="ias2d">' + intro + "</div>";
    if (SCROLLY[name]) {
      var r = RENDER[name](d, p);
      var steps = name === "mapRoute" ? mapSteps(r.pre) : r.steps;
      var nSteps = (steps.match(/class="ias2d-step"/g) || []).length;
      // a chart with one state has nothing to step through: a static figure with its card below, not a pinned graphic
      // (unless it walks through its bars one by one: then it is pinned and scrolls like a multi-step chart)
      var isStatic = name === "chartSteps" && nSteps < 2 && !r.walk;
      return open + (r.attrs || "") + ' data-n="' + nSteps + '"' + (isStatic ? ' data-static="1"' : "") + '><div class="ias2d-scrolly' + (r.cls || "") + (isStatic ? " ias2d-static" : "") + '">' + intro +
        '<div class="ias2d-body"><div class="ias2d-stage">' + r.stage + "</div>" + steps + "</div>" + caption(d) + "</div></div>";
    }
    var body = "";
    if (EXT[name]) {
      try { body = EXT[name].render(d, p, section || {}, HELP) || ""; } catch (e) { console.warn("[IAS.blocks2d] " + name + " render failed", e); body = ""; }
      return open + (EXT[name].scroll ? ' data-scroll="1"' : "") + ">" + intro + '<div class="ias2d-wrap">' + body + "</div>" + caption(d) + "</div>";
    }
    if (name === "counter" && numStyle(d) !== "callout") {
      body = numbersHTML(d, "block", p) + caption(d);
    } else if (name === "counter") {
      body = '<ul class="ias2d-counts"' + (d.count === false ? ' data-nocount="1"' : "") + ">" + arr(d.items).map(function (it) {
        it = it || {};
        var v = num(it.value, 0), dec = it.decimals != null ? clamp(+it.decimals | 0, 0, 4) : decOf(it.value);
        var txt = (it.prefix || "") + fmtNum(v, dec, it.locale) + (it.suffix || "");
        return '<li class="ias2d-count" data-anim="none"><span class="ias2d-num" data-value="' + v + '" data-dec="' + dec + '"' + (it.locale ? ' data-locale="' + esc(it.locale) + '"' : "") +
          (it.prefix ? ' data-prefix="' + esc(it.prefix) + '"' : "") + (it.suffix ? ' data-suffix="' + esc(it.suffix) + '"' : "") + ' aria-hidden="true">' + esc((v < 0 ? "−" : "") + txt) + "</span>" +
          '<span class="ias2d-sr">' + esc((v < 0 ? "−" : "") + txt) + "</span>" +
          (it.label ? '<span class="ias2d-count-lbl">' + inline(it.label) + "</span>" : "") + "</li>";
      }).join("") + "</ul>" + sourceLine(d) + caption(d);
    } else if (name === "beforeAfter") {
      var bf = d.before || {}, af = d.after || {};
      if (typeof bf === "string") bf = { src: bf };
      if (typeof af === "string") af = { src: af };
      var st = d.start == null || d.start === "" ? 50 : num(d.start, 50);
      if (st <= 1 && st >= 0 && d.start != null && String(d.start).indexOf(".") >= 0) st = st * 100;
      st = clamp(st, 0, 100);
      var bl = plain(langT(bf.label || "Before")), al = plain(langT(af.label || "After")); // QA 2026-11-28: default labels follow Article language
      // B6: the "after" picture can be lined up with the "before" one (size and offset, in % of the frame)
      var asc = clamp(num(af.scale, 1), 1, 3), adx = clamp(num(af.dx, 0), -50, 50), ady = clamp(num(af.dy, 0), -50, 50);
      var aSty = asc !== 1 || adx || ady ? ' style="transform:translate(' + r1(adx) + "%," + r1(ady) + "%) scale(" + r1(asc * 100) / 100 + ');transform-origin:50% 50%"' : "";
      // B6: a credit per picture ("Before: …  After: …"), then the block's own credit (older articles)
      var creds = [];
      if (bf.credit) creds.push(bl + ": " + plain(bf.credit));
      if (af.credit) creds.push(al + ": " + plain(af.credit));
      var capD = d;
      if (creds.length) { capD = {}; for (var ck in d) capD[ck] = d[ck]; capD.credit = creds.join(" · ") + (d.credit ? " · " + plain(d.credit) : ""); }
      body = '<figure class="ias2d-ba" style="--pos:' + st + '%"><div class="ias2d-ba-stage">' +
        '<div class="ias2d-ba-b">' + img(bf.src, bf.alt || bl) + '<span class="ias2d-ba-lbl">' + esc(bl) + "</span></div>" +
        '<div class="ias2d-ba-a">' + img(af.src, af.alt || al, aSty) + '<span class="ias2d-ba-lbl">' + esc(al) + "</span></div>" +
        '<span class="ias2d-ba-handle" aria-hidden="true"></span>' +
        '<input class="ias2d-ba-range" type="range" min="0" max="100" step="1" value="' + st + '" aria-label="' + esc(langT("Compare") + " " + bl + " " + langT("and") + " " + al + ": " + langT("arrow keys move the divider")) + '">' +
        "</div>" + figcap(capD) + "</figure>";
    } else if (name === "method") {
      // C3: "How we did this": a boxed note in small type (the section title is its heading)
      body = '<aside class="ias2d-method-box" data-anim="none">' + rich(d.text) + "</aside>" + caption(d);
    } else if (name === "hotspots") {
      var spots = arr(d.spots);
      body = '<figure class="ias2d-hs"><div class="ias2d-hs-stage">' + img(d.src, d.alt) +
        spots.map(function (s, i) {
          s = s || {};
          return '<button type="button" class="ias2d-dot" data-i="' + i + '" style="left:' + r1(pct(s.x, 0.5) * 100) + "%;top:" + r1(pct(s.y, 0.5) * 100) + '%" aria-expanded="false" aria-controls="' + p + "n" + i + '" aria-label="' + esc((i + 1) + ": " + plain(s.title || s.text || "Note")) + '">' + (i + 1) + "</button>";
        }).join("") + "</div>" +
        '<ol class="ias2d-hs-notes">' + spots.map(function (s, i) {
          s = s || {};
          return '<li id="' + p + "n" + i + '" data-anim="none"><span class="ias2d-num-badge" aria-hidden="true">' + (i + 1) + "</span><div>" + (s.title ? '<p class="ias2d-note-t" data-anim="none">' + inline(s.title) + "</p>" : "") + rich(s.text) + "</div></li>";
        }).join("") + "</ol>" + figcap(d) + "</figure>";
    } else if (name === "timeline") {
      var evs = arr(d.events);
      body = '<div class="ias2d-tl" data-dir="' + (d.direction === "vertical" ? "v" : "h") + '" data-play="' + playMode(d.play) + '" style="--n:' + evs.length + '"><ol class="ias2d-tl-track" tabindex="0" aria-label="' + esc((section.title ? plain(section.title) + ": " : "") + "timeline, " + evs.length + " events") + '">' + evs.map(function (e, i) {
        e = e || {};
        return '<li class="ias2d-tl-ev" data-anim="none" data-i="' + i + '">' + (safeUrl(e.src) ? '<div class="ias2d-tl-pic">' + img(e.src, e.alt || plain(e.title), ' loading="lazy"') + "</div>" : "") +
          '<p class="ias2d-tl-when" data-anim="none">' + inline(e.when) + "</p>" + (e.title ? '<h3 data-anim="none">' + inline(e.title) + "</h3>" : "") + rich(e.text) + "</li>";
      }).join("") + "</ol></div>" + caption(d);
    } else if (name === "scrubber") {
      var fr = arr(d.frames).map(safeUrl).filter(Boolean), labs = arr(d.labels);
      body = '<div class="ias2d-sc-pin" data-play="' + playMode(d.play) + '" style="--n:' + fr.length + '"><div class="ias2d-sc-stage"><div class="ias2d-sc-frames">' + fr.map(function (src, i) {
        var lab = labs[i] != null ? plain(labs[i]) : "";
        return '<figure class="ias2d-sc-f' + (i === 0 ? " is-on" : "") + '" data-i="' + i + '">' + img(src, plain(d.alt || "") + (lab ? " — " + lab : ""), i ? ' loading="lazy"' : "") + (lab ? '<figcaption data-anim="none">' + esc(lab) + "</figcaption>" : "") + "</figure>";
      }).join("") + "</div>" +
        '<div class="ias2d-sc-ctl"><input class="ias2d-sc-range" type="range" min="0" max="' + Math.max(0, fr.length - 1) + '" step="1" value="0" aria-label="' + esc("Picture " + (plain(d.alt) ? "of " + plain(d.alt) : "sequence") + ": arrow keys step through " + fr.length + " pictures") + '"' +
        (labs[0] != null ? ' aria-valuetext="' + esc(plain(labs[0])) + '"' : "") + '><output class="ias2d-sc-lbl">' + esc(labs[0] != null ? plain(labs[0]) : fr.length ? "1 / " + fr.length : "") + "</output></div></div></div>" + caption(d);
    } else if (name === "layers") {
      var ls = arr(d.layers).filter(function (l) { return l && safeUrl(l.src); });
      body = '<div class="ias2d-ly-stage" role="img" aria-label="' + esc(plain(d.alt || d.text || section.title || "Illustration")) + '">' + ls.map(function (l, i) {
        return '<img data-anim="none" class="ias2d-ly" src="' + esc(safeUrl(l.src)) + '" alt="" data-depth="' + clamp(num(l.depth, i / Math.max(1, ls.length - 1)), 0, 2) + '" style="z-index:' + (i + 1) + '" decoding="async">';
      }).join("") + (d.text ? '<div class="ias2d-ly-text" data-anim="none">' + rich(d.text) + "</div>" : "") + "</div>" + caption(d);
    }
    return open + ">" + intro + '<div class="ias2d-wrap">' + body + "</div></div>";
  }

  // Section for api.blocks2d / the help demo: {type, title, content, layout:"ias2d", data}
  function make(name, data, opts) {
    if (NAMES.indexOf(name) < 0) throw new Error('IAS.blocks2d: unknown block "' + name + '" (use ' + NAMES.join(", ") + ")");
    opts = opts || {};
    var d = JSON.parse(JSON.stringify(data || {}));
    d.block = name;
    if (IAS.sanitizeData) IAS.sanitizeData(d);
    var html = opts.content != null ? opts.content : opts.html != null ? opts.html : "";
    return {
      type: "article",
      title: plain(opts.title || ""),
      content: html ? sanitize(TAGLIKE.test(html) ? html : "<p>" + esc(html) + "</p>") : "",
      bgColor: /^#[0-9a-f]{3,8}$/i.test(opts.background || "") ? opts.background : "#ffffff",
      minHeight: Math.max(20, Math.round(num(opts.height, 60))),
      layout: "ias2d",
      data: d,
    };
  }
  function summary(d) {
    d = d || {};
    if (d.block && EXT[d.block] && EXT[d.block].summary) { try { return EXT[d.block].summary(d) || ""; } catch (e) { return ""; } }
    var n = function (a, w) { a = arr(a).length; return a + " " + w + (a === 1 ? "" : "s"); };
    switch (d.block) {
      case "zoomPan": return "One picture stays in place while " + n(d.steps, "step") + " scroll past; the view glides to a part of the picture at each step.";
      case "svgSteps": return "A diagram; " + n(d.steps, "step") + " show, highlight or draw its parts as readers scroll.";
      case "chartSteps": return "A " + ({ donut: "ring", waffle: "dot-grid", stat: "big-number" }[d.type] || d.type || "bar") + " chart in " + n(d.steps, "step") + "; it changes as readers scroll.";
      case "counter": return n(d.items, "number") + " that count up when they come into view.";
      case "beforeAfter": return "Two pictures with a slider readers drag (or move with the arrow keys).";
      case "hotspots": return "A picture with " + n(d.spots, "numbered note") + "; readers tap a dot to read it.";
      case "mapRoute": return "A map with " + n(d.points, "stop") + "; the route draws itself as readers scroll.";
      case "timeline": return n(d.events, "event") + " on a timeline readers swipe, click or step through.";
      case "scrubber": return n(d.frames, "picture") + " readers flip through with a slider or by scrolling.";
      case "layers": return n(d.layers, "picture layer") + " that move at different speeds as readers scroll (depth without 3D).";
      case "method": return "A boxed note in small type: how this story was reported (sources, data, limits).";
    }
    return "";
  }

  /* ═══════════════════════ EDITOR: hooks ═══════════════════════ */
  var curBlock = "";
  var ROWS = {
    zoomPan: { k: "steps", label: "Steps (text that scrolls past the picture)", add: "Add step", cols: [{ k: "text", label: "Step text (or simple HTML)", type: "textarea" }] },
    svgSteps: { k: "steps", label: "Steps (text that scrolls past the diagram)", add: "Add step", cols: [{ k: "text", label: "Step text (or simple HTML)", type: "textarea" }] },
    chartSteps: { k: "steps", label: "Chart steps", add: "Add step", cols: [{ k: "title", label: "Chart title" }, { k: "text", label: "Step text", type: "textarea" }] },
    counter: { k: "items", label: "Numbers", add: "Add number", cols: [{ k: "value", label: "Number" }, { k: "prefix", label: "Before (e.g. $)" }, { k: "suffix", label: "After (e.g. %)" }, { k: "label", label: "Label" }] },
    hotspots: { k: "spots", label: "Notes (the dots keep their place)", add: "Add note", cols: [{ k: "title", label: "Title" }, { k: "text", label: "Note", type: "textarea" }] },
    mapRoute: { k: "points", label: "Stops (the points keep their place)", add: "Add stop", cols: [{ k: "label", label: "Label" }, { k: "text", label: "Text", type: "textarea" }] },
    timeline: { k: "events", label: "Events", add: "Add event", cols: [{ k: "when", label: "When" }, { k: "title", label: "Title" }, { k: "text", label: "Text", type: "textarea" }, { k: "src", label: "Picture (optional)", type: "image" }] },
  };
  var FIELDS = {
    zoomPan: [{ k: "src", label: "Picture", type: "image" }, { k: "alt", label: "Picture description (alt text)" }],
    svgSteps: [{ k: "alt", label: "Diagram description (alt text)" }],
    chartSteps: [{ k: "options.source", label: "Source line" }, { k: "options.notes", label: "Notes under the chart" }],
    beforeAfter: [
      { k: "before.src", label: "Before picture", type: "image" }, { k: "before.alt", label: "Before alt text" }, { k: "before.label", label: "Before label" },
      { k: "after.src", label: "After picture", type: "image" }, { k: "after.alt", label: "After alt text" }, { k: "after.label", label: "After label" },
      { k: "start", label: "Start position (%)", type: "number" },
    ],
    hotspots: [{ k: "src", label: "Picture", type: "image" }, { k: "alt", label: "Picture description (alt text)" }],
    mapRoute: [{ k: "alt", label: "Map description (alt text)" }],
    scrubber: [{ k: "alt", label: "What the pictures show (alt text)" }],
    layers: [{ k: "text", label: "Text over the picture", type: "textarea" }, { k: "alt", label: "Picture description (alt text)" }],
    method: [{ k: "text", label: "How you reported it", type: "textarea" }],
  };
  function registerLayout() {
    var A = W.IAS_ANIMATE;
    // editor: IAS_ANIMATE.runtime is the runtime *function*; in exported pages it is `true`
    if (!A || A.runtime === true || !A.LAYOUTS || typeof A.renderArticleSection !== "function") return false;
    if (!A.LAYOUTS.ias2d) {
      A.LAYOUTS.ias2d = {
        label: "Interactive (chart, map, picture…)", icon: "◈", preset: "none",
        get fields() { return (FIELDS[curBlock] || []).concat([{ k: "caption", label: "Caption (under the block)" }, { k: "credit", label: "Credit (e.g. Photo: Jane Doe)" }]); },
        get rows() { return ROWS[curBlock] || null; },
      };
    }
    if (typeof A.renderArticleSection === "function" && !A.renderArticleSection.__ias2d) {
      var orig = A.renderArticleSection;
      var w = function (section, index) {
        if (section && section.type === "article" && section.layout === "ias2d") {
          var body = "";
          try { body = renderBody(section, index); } catch (e) { console.warn("[IAS.blocks2d] render failed", e); body = ""; }
          var r = orig.apply(this, arguments);
          var name = section.data && NAMES.indexOf(section.data.block) >= 0 ? section.data.block : "";
          if (typeof r === "string" && r.indexOf('data-ias-layout="ias2d"') >= 0) {
            r = r.replace('data-ias-layout="ias2d"', 'data-ias-layout="ias2d" data-ias2d="' + name + '"');
            var k = r.lastIndexOf("</section>");
            return k >= 0 ? r.slice(0, k).replace(/\s*$/, "") + body + "\n    " + r.slice(k) : r;
          }
          var bg = /^#[0-9a-f]{3,8}$/i.test(section.bgColor || "") ? section.bgColor : "#ffffff";
          var dark = A.isDark && A.isDark(bg);
          return "\n    <!-- Article Section " + (index + 1) + " (ias2d) -->\n" +
            '    <section class="article-section ias-l-ias2d' + (dark ? " ias-dark" : "") + '" data-ias-layout="ias2d" data-ias2d="' + name + '" style="min-height: ' + Math.max(10, parseInt(section.minHeight, 10) || 60) + "vh; background: " + bg + "; --ias-sec-bg: " + bg + ';">' + body + "</section>\n";
        }
        return orig.apply(this, arguments);
      };
      Object.keys(orig).forEach(function (k) { w[k] = orig[k]; });
      w.__ias2d = true;
      A.renderArticleSection = w;
    }
    if (typeof A.fillModal === "function" && !A.fillModal.__ias2d) {
      var of = A.fillModal;
      var f = function (kind, sec) {
        curBlock = kind === "article" && sec && sec.layout === "ias2d" && sec.data ? sec.data.block || "" : "";
        var r = of.apply(this, arguments);
        if (kind === "article") try { modalNote(sec); } catch (e) {}
        try { var md = document.getElementById("article-section-modal"); tidyPictureFields(md); setTimeout(function () { tidyPictureFields(md); }, 0); } catch (e) {}
        return r;
      };
      f.__ias2d = true;
      A.fillModal = f;
    }
    if (typeof A.listInfo === "function" && !A.listInfo.__ias2d) {
      var ol = A.listInfo;
      var li = function (sec) {
        var r = ol.apply(this, arguments);
        if (sec && sec.layout === "ias2d" && sec.data && r) {
          // plain kind name for the section list chip (the chip names it: no second "· Interactive: …")
          r.title = LIST_NAME[sec.data.block] || LABEL[sec.data.block] || "Interactive block";
          if (!(sec.anim && sec.anim.preset)) r.note = "";
        }
        return r;
      };
      li.__ias2d = true;
      A.listInfo = li;
    }
    return true;
  }
  function modalNote(sec) {
    var modal = document.getElementById("article-section-modal");
    if (!modal) return;
    var sel = modal.querySelector("#ias-an-layout-select");
    var is = !!(sec && sec.layout === "ias2d");
    if (sel) {
      var opt = sel.querySelector('option[value="ias2d"]');
      // new interactive blocks come from the "Add to the article" picker (mountAddPicker), with their data
      if (opt) { opt.hidden = !is; opt.disabled = !is; }
      if (!sel.__ias2d) {
        sel.__ias2d = true;
        sel.addEventListener("change", function () { if (sel.value === "ias2d") setTimeout(function () { addNote(modal, sel.__ias2dSec); }, 0); });
      }
      sel.__ias2dSec = sec;
    }
    if (is) addNote(modal, sec);
  }
  function addNote(modal, sec) {
    var box = modal.querySelector(".ias-an-fields");
    if (!box || !sec || !sec.data) return;
    var old = box.querySelector(".ias2d-ed-note");
    if (old) old.remove();
    var n = document.createElement("div");
    n.className = "ias2d-ed-note";
    n.style.cssText = "padding:10px 12px;border-radius:8px;background:rgba(214,69,47,.08);border-left:3px solid #d6452f;font-size:13px;line-height:1.45";
    var b = document.createElement("strong");
    b.textContent = LIST_NAME[sec.data.block] || LABEL[sec.data.block] || "Interactive part";
    var s = document.createElement("div");
    s.textContent = summary(sec.data) + (EXT[sec.data.block] ? " Edit its texts and items below." : IAS.blocks2dEditor ? " Use “Edit pictures and parts…” to change pictures, frames, stops, parts and numbers; the texts can also be edited below." : " Positions, data and drawings keep their values; edit the texts here.") + " Preview shows it working.";
    n.appendChild(b);
    n.appendChild(s);
    // visual editor (ias-2d-editor.js): edits this section's data in place, one undo step per change
    if (IAS.blocks2dEditor && !EXT[sec.data.block]) {
      var ob = document.createElement("button");
      ob.type = "button";
      ob.className = "ias2d-ed-open";
      ob.textContent = "Edit pictures and parts…";
      ob.style.cssText = "margin-top:8px;padding:7px 14px;border-radius:8px;border:1.5px solid #1b1a17;background:#1b1a17;color:#fff;font:600 13px/1.2 inherit;cursor:pointer";
      ob.addEventListener("click", function () {
        var i = -1;
        try { i = articleStructure.currentEditIndex; } catch (e) {} // eslint-disable-line no-undef
        if (i >= 0) IAS.blocks2dEditor.open(i, { fromModal: true });
        else if (W.showNotification) W.showNotification("Save the section first, then edit it visually.", "info");
      });
      n.appendChild(ob);
    }
    // the block's pictures as thumbnails: Replace / Remove (+ Add for sequences and layers)
    var idx = -1;
    try { idx = articleStructure.currentEditIndex; } catch (e) {} // eslint-disable-line no-undef
    if (IAS.pictures2d && idx >= 0) {
      var ps = document.createElement("div");
      try { if (IAS.pictures2d.strip(idx, ps)) n.appendChild(ps); } catch (e) { console.warn("[IAS.blocks2d] pictures", e); }
    }
    box.insertBefore(n, box.firstChild);
  }
  // picture fields of the section dialog: a picture stored inside the article (data:) or a temporary
  // blob: address is not shown as a long code; the thumbnail and "Replace picture…" stay
  function tidyPictureFields(modal) {
    if (!modal) return;
    if (!modal.__iasTidy) { // "Replace picture…" fills the field from code: look again after clicks and file choices
      modal.__iasTidy = true;
      var later = function () { [300, 1200, 3000].forEach(function (ms) { setTimeout(function () { tidyPictureFields(modal); }, ms); }); };
      modal.addEventListener("click", later);
      modal.addEventListener("change", later, true);
    }
    Array.prototype.forEach.call(modal.querySelectorAll('input[type="text"], input:not([type])'), function (inp) {
      var v = inp.value || "", tag = inp.nextElementSibling && inp.nextElementSibling.classList.contains("ias2d-inl") ? inp.nextElementSibling : null;
      var raw = /^(data|blob):/i.test(v);
      if (raw) {
        inp.style.display = "none";
        if (!tag) {
          tag = document.createElement("span");
          tag.className = "ias2d-inl";
          tag.style.cssText = "align-self:center;font-size:12.5px;color:#5b574f";
          inp.insertAdjacentElement("afterend", tag);
        }
        tag.textContent = /^blob:/i.test(v) ? "New picture (save the project to keep it)" : "Picture stored in the article";
      } else if (tag) { inp.style.display = ""; tag.remove(); }
      if (!inp.__iasTidy) {
        inp.__iasTidy = true;
        inp.addEventListener("change", function () { tidyPictureFields(modal); });
        inp.addEventListener("input", function () { tidyPictureFields(modal); });
      }
    });
  }

  /* ── "Add to the article" picker (editor only): every kind of section, named the way reporters ask ──
   * Text · Picture · Picture with notes · Chart · Quote · Before/after · Picture sequence · Map ·
   * Timeline · Video · Audio · 3D scene. Text / Video / Audio / 3D scene press the studio's own buttons;
   * the others add a ready-made section (placeholder pictures labelled "Replace this picture",
   * [bracketed] texts) before the closing section, as one undo step, and open its editor. */
  var placeholderCache = {};
  function placeholderPic(label, tone) {
    var key = label + "|" + tone;
    if (placeholderCache[key]) return placeholderCache[key];
    var c = document.createElement("canvas");
    c.width = 1200; c.height = 750;
    var g = c.getContext("2d");
    if (!g) return "";
    var grd = g.createLinearGradient(0, 0, 1200, 750);
    grd.addColorStop(0, tone || "#d9d3c7"); grd.addColorStop(1, "#bdb5a6");
    g.fillStyle = grd; g.fillRect(0, 0, 1200, 750);
    g.strokeStyle = "rgba(27,26,23,.35)"; g.lineWidth = 10;
    g.strokeRect(470, 230, 260, 190); g.beginPath(); g.arc(540, 290, 26, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(480, 410); g.lineTo(590, 320); g.lineTo(660, 380); g.lineTo(720, 340); g.stroke();
    g.fillStyle = "#1b1a17"; g.font = "600 54px system-ui, -apple-system, sans-serif"; g.textAlign = "center";
    g.fillText(label || "Your picture here", 600, 520);
    g.font = "32px system-ui, -apple-system, sans-serif"; g.fillStyle = "rgba(27,26,23,.7)";
    g.fillText("Click the picture to replace it", 600, 575);
    var u = "";
    try { u = c.toDataURL("image/webp", 0.7); if (!/^data:image\/webp/.test(u)) u = c.toDataURL("image/png"); } catch (e) { u = ""; }
    placeholderCache[key] = u;
    return u;
  }
  var ADD_ICONS = {
    text: '<path d="M5 6h14M5 10h14M5 14h10M5 18h8"/>',
    picture: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
    notes: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2" fill="currentColor"/><circle cx="16" cy="14" r="2.2" fill="currentColor"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    quote: '<path d="M7 7h4v5c0 3-2 5-4 5M15 7h4v5c0 3-2 5-4 5"/>',
    ba: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 3v18"/><path d="M9 12l-2 0M15 12h2"/>',
    seq: '<rect x="2" y="7" width="8" height="10" rx="1"/><rect x="8" y="5" width="8" height="14" rx="1"/><rect x="14" y="7" width="8" height="10" rx="1"/>',
    map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
    timeline: '<path d="M3 12h18"/><circle cx="6" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="18" cy="12" r="2" fill="currentColor"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    audio: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
    scene: '<path d="M21 16V8l-9-5-9 5v8l9 5z"/><path d="M3.3 7L12 12l8.7-5M12 22V12"/>',
    method: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    hotspotpic: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 9.5a2.5 2.5 0 0 0-2.5 2.5c0 2 2.5 4 2.5 4s2.5-2 2.5-4A2.5 2.5 0 0 0 12 9.5z"/>',
  };
  // 2D article (articleStructure.articleMode "2d", Blank › 2D or a template's 2D version): no 3D items
  function is2DArticle() { try { return articleStructure.articleMode === "2d"; } catch (e) { return false; } } // eslint-disable-line no-undef
  function addKinds() {
    var no3D = is2DArticle();
    return addKindsAll().filter(function (k) { return !(no3D && (k.id === "scene" || k.id === "hotspotpic")); });
  }
  function addKindsAll() {
    return [
      { id: "text", label: "Text", desc: "Paragraphs, headings, lists and links." },
      { id: "picture", label: "Picture", desc: "One photo with a caption and credit." },
      { id: "notes", label: "Picture with notes", block: "hotspots", desc: "Numbered dots on a picture; readers tap them to read." },
      { id: "chart", label: "Chart", block: "chartSteps", desc: "Bars, lines or rings; paste the numbers in a table." },
      { id: "quote", label: "Quote", desc: "A big pull quote with the speaker's name." },
      { id: "ba", label: "Before/after", block: "beforeAfter", desc: "Two pictures with a slider to compare them." },
      { id: "seq", label: "Picture sequence", block: "scrubber", desc: "Readers flip through pictures, like a time-lapse." },
      { id: "map", label: "Map", block: "mapRoute", desc: "Your map with stops; the route draws as readers scroll." },
      { id: "timeline", label: "Timeline", block: "timeline", desc: "Dates and events readers swipe or step through." },
      { id: "method", label: "How we did this", block: "method", desc: "A boxed note at the end: sources, data and limits." },
    ].concat(extKinds()).concat([
      { id: "video", label: "Video", open: "openVideoSectionModal", modal: "video-section-modal", desc: "A video file or link (added at the end)." },
      { id: "audio", label: "Audio", open: "openAudioSectionModal", modal: "audio-section-modal", desc: "A sound clip or podcast excerpt (added at the end)." },
      { id: "scene", label: "3D scene", open: "open3DSectionModal", modal: "3d-section-modal", desc: "The live 3D stage with a camera path (added at the end)." },
    ]).concat(scenePictures() ? [
      // pictures made in Scene › Images & Hotspots are placed with this (the only way to place them)
      { id: "hotspotpic", label: "Pop-up picture (3D stage)", open: "openHotspotSectionModal", modal: "hotspot-section-modal", desc: "One of your pictures from Scene › Pop-up pictures (3D stage), added at the end." },
    ] : []);
  }
  function scenePictures() { try { return hotspotsList.length; } catch (e) { return 0; } } // eslint-disable-line no-undef
  function newBlockData(id) {
    var P = function (l, t) { return placeholderPic(l, t); };
    for (var xn in EXT) if (EXT[xn].add && EXT[xn].add.id === id) { try { return EXT[xn].newData ? EXT[xn].newData(HELP) || {} : {}; } catch (e) { return {}; } }
    if (id === "notes") return { src: P("Your picture here"), alt: "", spots: [{ x: 0.32, y: 0.42, title: "[Part or place]", text: "[What readers should know about it.]" }, { x: 0.68, y: 0.6, title: "[Another one]", text: "[One or two sentences.]" }] };
    if (id === "chart") return { type: "bar", options: { source: "Source: [where the numbers come from]" }, data: [{ label: "[First]", value: 42 }, { label: "[Second]", value: 30 }, { label: "[Third]", value: 18 }], steps: [{ title: "[What the chart shows]", text: "[One sentence: the main point of the numbers.]", highlight: [0] }] };
    if (id === "method") return { text: "<p>[How you got the information: documents, data, interviews.]</p><p>[What the numbers can and can't tell. Who checked them.]</p>" };
    if (id === "ba") return { before: { src: P("Before: your picture", "#d6d0c4"), alt: "", label: "Before" }, after: { src: P("After: your picture", "#cbd5d0"), alt: "", label: "After" }, start: 50 };
    if (id === "seq") return { frames: [P("Picture 1"), P("Picture 2", "#d0cbc0"), P("Picture 3", "#c9c3b6")], labels: ["[First]", "[Second]", "[Third]"], alt: "" };
    if (id === "map") return { src: P("Your map here", "#d5dccf"), alt: "", points: [{ x: 0.22, y: 0.7, label: "[Start]", text: "[Where it begins.]" }, { x: 0.5, y: 0.42, label: "[Stop]", text: "[What happens here.]" }, { x: 0.8, y: 0.3, label: "[End]", text: "[Where it ends.]" }] };
    if (id === "timeline") return { events: [{ when: "[Year]", title: "[What happened]", text: "[One sentence.]" }, { when: "[Year]", title: "[What happened next]", text: "[One sentence.]" }, { when: "[Year]", title: "[Where it stands now]", text: "[One sentence.]" }] };
    return {};
  }
  function insertAt() {
    var a = []; try { a = articleStructure.sections; } catch (e) {} // eslint-disable-line no-undef
    for (var i = a.length - 1; i >= 0; i--) if (a[i] && a[i].iasClosing) return i;
    return a.length;
  }
  // B3: Visuals › Picture (and + Add section › Picture) first opens the picture chooser (your pictures,
  // samples, my computer); the section is made with the chosen picture, then its caption and credit are asked.
  // Closing the chooser adds nothing.
  function choosePictureFirst(k, atIn, anchor) {
    var P2 = IAS.pictures2d;
    var made = false;
    var go = function (u, alt) {
      if (made || !u) return;
      made = true;
      addKind(k, atIn, null, { src: u, alt: alt || "" });
    };
    var fromFile = function () {
      var inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml";
      inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener("change", function () {
        var f = inp.files && inp.files[0];
        inp.remove();
        if (!f) return;
        var save = IAS.blocks2dEditor && IAS.blocks2dEditor._savePicture;
        if (!save) return;
        if (IAS.toast) IAS.toast("Saving the picture…", { kind: "info" });
        save(f).then(function (u) { go(u, ""); }, function (e) { if (IAS.toast) IAS.toast(String((e && e.message) || e), { kind: "warning" }); });
      });
      inp.click();
    };
    if (!anchor || !anchor.getBoundingClientRect || !anchor.isConnected) anchor = document.querySelector("#ias-visuals-step") || document.querySelector(".ias-adds");
    P2.openLibrary({ anchor: anchor, title: "Add a picture: choose one", onPick: go, onFile: fromFile });
  }
  function addKind(k, atIn, anchor, pic) {
    if (k.id === "picture" && !pic && IAS.pictures2d && IAS.pictures2d.openLibrary && IAS.blocks2dEditor) { choosePictureFirst(k, atIn, anchor); return; }
    // Video / Audio / 3D scene / Scene picture: the studio's section dialogs (index.html), opened as "Add"
    if (k.open) {
      if (typeof W[k.open] !== "function") return;
      try { if (IAS.guide && IAS.guide.markNew) IAS.guide.markNew(k.modal); } catch (e) {}
      try { if (IAS.liveSection) IAS.liveSection.adding(atIn); } catch (e) {}
      W[k.open](-1);
      return;
    }
    var secs = null; try { secs = articleStructure.sections; } catch (e) {} // eslint-disable-line no-undef
    if (!secs) return;
    var s;
    if (k.id === "text") s = { type: "article", title: "[Section title]", content: "<p>[Write this part of the story.]</p>", bgColor: "#ffffff", minHeight: 80 };
    else if (k.block) s = make(k.block, newBlockData(k.id), { title: k.id === "chart" ? "[Chart title]" : k.id === "method" ? langT("How we did this") : "[" + k.label + " title]" });
    else if (k.id === "quote") s = { type: "article", title: "", content: "", bgColor: "#ffffff", minHeight: 80, layout: "quote", data: { quote: "[The quote, word for word.]", attribution: "[Name]", role: "[Role]" } };
    // a plain <p><img></p> + caption line: the section text editor (Quill) keeps it; a <figure> was dropped
    // by the editor, so pressing Save deleted the picture
    else s = { type: "article", title: "", content: '<p><img src="' + esc(pic ? pic.src : placeholderPic("Your picture here")) + '" alt="' + esc(pic ? pic.alt : "") + '"></p><p><em>[Caption. Photo: name / organisation]</em></p>', bgColor: "#ffffff", minHeight: 80 };
    if (IAS.sanitizeData && s.data) IAS.sanitizeData(s.data);
    if (W.IAS_ANIMATE && W.IAS_ANIMATE.applySectionOpts) try { W.IAS_ANIMATE.applySectionOpts(s, {}); } catch (e) {}
    var at = atIn != null && atIn >= 0 && atIn <= secs.length ? atIn : insertAt();
    // remember the undo position before the add: Cancel in the section dialog takes the new section back
    // without a trace (index.html closeArticleSectionModal → IAS.blocks2d.cancelNew)
    var hFrom = null;
    try { if (IAS.history && IAS.history.flush && IAS.history.state) { IAS.history.flush(); hFrom = IAS.history.state().index; } } catch (e) {}
    secs.splice(at, 0, s);
    pendingNew = k.block ? null : { sec: s, from: hFrom };
    if (IAS.pictures2d && !pic) try { IAS.pictures2d.markPlaceholders(at); } catch (e) {}
    try { if (typeof W.updateSectionsList === "function") W.updateSectionsList(); } catch (e) {}
    try { if (IAS.history && IAS.history.capture) IAS.history.capture("Add " + k.label.toLowerCase()); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    // the pinned title card is not counted: the list numbers the sections after it
    var tcOff = secs[0] && secs[0].iasTitleCard ? 1 : 0;
    var msg = pic ? "Picture added as section " + (at + 1 - tcOff) + ". Add its caption and credit." : k.label + " added as section " + (at + 1 - tcOff) + ". Replace the [bracketed] texts and the pictures.";
    try { if (IAS.liveSection) IAS.liveSection.adding(at); } catch (e) {} // the preview shows it live
    var tst = null;
    if (IAS.toast) tst = IAS.toast(msg, { kind: "success" }); else if (W.showNotification) W.showNotification(msg, "success");
    if (pendingNew && pendingNew.sec === s) pendingNew.toast = tst;
    if (k.block && IAS.blocks2dEditor && !EXT[k.block]) IAS.blocks2dEditor.open(at);
    else if (typeof W.editSection === "function") {
      if (k.id === "text") try { if (IAS.guide && IAS.guide.markNew) IAS.guide.markNew("article-section-modal"); } catch (e) {} // titled "New text section"
      W.editSection(at);
      if (pic && IAS.pictures2d && IAS.pictures2d.askCaption) IAS.pictures2d.askCaption(pic.src);
    }
  }
  // "+ Add section" buttons (above and below the section list, and a small + between sections on hover)
  // open one menu of the 12 kinds (13 when Scene has hotspot pictures). It replaced the old "Add Sections"
  // box, now deleted from index.html: Video / Audio / 3D scene call the open*SectionModal functions.
  var pendingNew = null; // { sec, from }: a section just added by addKind, not saved yet
  // Cancel on a section that was just added: remove it and its undo steps (the add, "Cancel", "Change setting")
  function cancelNew() {
    var p = pendingNew;
    pendingNew = null;
    if (!p) return false;
    try { if (p.toast && p.toast.dismiss) p.toast.dismiss(); } catch (e) {}
    var secs = null; try { secs = articleStructure.sections; } catch (e) {} // eslint-disable-line no-undef
    var at = secs ? secs.indexOf(p.sec) : -1;
    if (at < 0) return false;
    var H = IAS.history, done = false;
    if (H && p.from != null && H.squash && H.state) {
      try {
        H.flush();
        if (H.state().index > p.from && H.squash(p.from, "Add section")) {
          var t = IAS.toast;
          IAS.toast = function () { return { dismiss: function () {} }; }; // no "Undid: …" toast for a cancel
          try { done = H.undo(); } finally { IAS.toast = t; }
        }
      } catch (e) { done = false; }
    }
    if (!done || (secs = articleStructure.sections).indexOf(p.sec) >= 0) { // eslint-disable-line no-undef
      var i = articleStructure.sections.indexOf(p.sec); // eslint-disable-line no-undef
      if (i >= 0) articleStructure.sections.splice(i, 1); // eslint-disable-line no-undef
    }
    try { if (typeof W.updateSectionsList === "function") W.updateSectionsList(); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    return true;
  }
  var addMenu = null;
  function closeAddMenu(refocus) {
    if (!addMenu) return;
    var m = addMenu;
    addMenu = null;
    m.el.remove();
    if (m.anchor) m.anchor.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", m.out, true);
    if (refocus && m.anchor && document.contains(m.anchor)) try { m.anchor.focus(); } catch (e) {}
  }
  var ADD_GROUPS = { words: "Words", pics: "Pictures and video", data: "Charts, maps and data", play: "Readers take part" };
  var KIND_GROUP = { text: "words", quote: "words", method: "words", picture: "pics", notes: "pics", ba: "pics", seq: "pics", video: "pics", audio: "pics", scene: "pics", hotspotpic: "pics", chart: "data", map: "data", timeline: "data" };
  function kindGroup(k) {
    var x = k.block && EXT[k.block] && EXT[k.block].add;
    var g = (x && x.group) || KIND_GROUP[k.id] || "data";
    return ADD_GROUPS[g] ? g : "data";
  }
  function groupedKinds() {
    var order = ["words", "pics", "data", "play"], list = addKinds();
    return list.map(function (k, i) { return { k: k, i: i }; })
      .sort(function (a, b) { return order.indexOf(kindGroup(a.k)) - order.indexOf(kindGroup(b.k)) || a.i - b.i; })
      .map(function (x) { return x.k; });
  }
  function openAddMenu(anchor, at) {
    if (addMenu && addMenu.anchor === anchor) { closeAddMenu(true); return; }
    closeAddMenu(false);
    var el = document.createElement("div");
    el.className = "ias-addm";
    el.setAttribute("role", "menu");
    el.setAttribute("aria-label", "Add a section");
    var hint = document.createElement("p");
    hint.className = "ias-addm-hint";
    hint.textContent = at != null ? "It goes here, between these sections. Move it later: drag ⠿ in the list, or use ⋯." : "It goes before the closing section; move it later: drag ⠿ in the list, or use ⋯.";
    el.appendChild(hint);
    var items = [];
    // grouped (owner feedback 2026-11-28, 20+ kinds): Words · Pictures and video · Charts, maps and data · Readers take part
    var lastG = null;
    groupedKinds().forEach(function (k) {
      var g = kindGroup(k);
      if (g !== lastG) {
        lastG = g;
        var gh = document.createElement("p");
        gh.className = "ias-addm-g";
        gh.setAttribute("role", "presentation");
        gh.textContent = ADD_GROUPS[g];
        el.appendChild(gh);
      }
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-addm-i";
      b.setAttribute("role", "menuitem");
      b.setAttribute("tabindex", "-1");
      b.setAttribute("data-kind", k.id);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ADD_ICONS[k.id] + "</svg>";
      var t = document.createElement("span"); t.className = "ias-addm-t";
      var l = document.createElement("b"); l.textContent = k.label;
      var dsc = document.createElement("small"); dsc.textContent = k.desc;
      t.appendChild(l); t.appendChild(dsc); b.appendChild(t);
      b.addEventListener("click", function () { closeAddMenu(false); addKind(k, at, anchor); });
      items.push(b);
      el.appendChild(b);
    });
    if (is2DArticle()) {
      var n2 = document.createElement("p");
      n2.className = "ias-addm-hint ias-addm-2d";
      n2.textContent = "This is a 2D article, so there is no 3D scene. To add one: Project › Switch to 3D article.";
      el.appendChild(n2);
    }
    el.__key = function (e) {
      var i = items.indexOf(document.activeElement), n = items.length, cols = el.offsetWidth > 460 ? 2 : 1;
      var go = function (j) { e.preventDefault(); items[(j + n) % n].focus(); };
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAddMenu(true); }
      else if (e.key === "ArrowDown") go(i + cols);
      else if (e.key === "ArrowUp") go(i - cols);
      else if (e.key === "ArrowRight" && cols > 1) go(i + 1);
      else if (e.key === "ArrowLeft" && cols > 1) go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(n - 1);
      else if (e.key === "Tab") { e.preventDefault(); go(i + (e.shiftKey ? -1 : 1)); }
    };
    document.body.appendChild(el);
    var r = anchor.getBoundingClientRect(), w = Math.min(520, innerWidth - 16);
    el.style.width = w + "px";
    var left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    var hgt = el.offsetHeight, top = r.bottom + 6;
    if (top + hgt > innerHeight - 8) top = Math.max(8, r.top - hgt - 6);
    if (top + hgt > innerHeight - 8) { top = 8; el.style.maxHeight = innerHeight - 16 + "px"; }
    el.style.left = left + "px";
    el.style.top = top + "px";
    var out = function (e) { if (!el.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closeAddMenu(false); };
    document.addEventListener("pointerdown", out, true);
    anchor.setAttribute("aria-expanded", "true");
    addMenu = { el: el, anchor: anchor, out: out };
    setTimeout(function () { if (items[0]) items[0].focus(); }, 0);
  }
  // keys inside the menu: handled first (window, capture), never reach the studio's shortcuts
  if (W.addEventListener) W.addEventListener("keydown", function (e) {
    if (!addMenu || !addMenu.el.contains(e.target)) return;
    e.stopImmediatePropagation();
    addMenu.el.__key(e);
  }, true);
  function addBtn(cls) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ias-adds " + cls;
    b.setAttribute("aria-haspopup", "menu");
    b.setAttribute("aria-expanded", "false");
    b.innerHTML = '<span aria-hidden="true">+</span> Add section';
    b.addEventListener("click", function () { openAddMenu(b, null); });
    return b;
  }
  // a small "+" at the top edge of every section row: insert before it
  function markInserters(list) {
    Array.prototype.forEach.call(list.querySelectorAll(".project-list-item"), function (row, i) {
      var old = row.querySelector(":scope > .ias-addins");
      var nOff = 0; try { nOff = articleStructure.sections[0] && articleStructure.sections[0].iasTitleCard ? 1 : 0; } catch (e) {} // eslint-disable-line no-undef
      if (old) { old.setAttribute("data-at", String(i)); old.setAttribute("aria-label", "Add a section before section " + (i + 1 - nOff)); return; }
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-addins";
      b.setAttribute("data-at", String(i));
      b.setAttribute("aria-haspopup", "menu");
      b.setAttribute("aria-label", "Add a section before section " + (i + 1 - nOff));
      b.title = "Add a section here";
      b.addEventListener("click", function (e) { e.stopPropagation(); openAddMenu(b, +b.getAttribute("data-at")); });
      row.insertBefore(b, row.firstChild);
    });
  }
  function mountAddPicker() {
    var list = document.getElementById("sections-list");
    if (!list) return false;
    if (document.querySelector(".ias-adds")) return true;
    list.parentNode.insertBefore(addBtn("is-top"), list);
    list.parentNode.insertBefore(addBtn("is-bottom"), list.nextSibling);
    markInserters(list);
    new MutationObserver(function () { markInserters(list); }).observe(list, { childList: true });
    if (!document.getElementById("ias-addk-css")) {
      var st = document.createElement("style");
      st.id = "ias-addk-css";
      st.textContent =
        ".content-block .ias-adds,.ias-adds{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin:8px 0;padding:9px 12px;border:1.5px dashed var(--rule,#d8d0c2);border-radius:8px;background:transparent;color:var(--ink,#1b1a17);font:600 13.5px/1.2 var(--font-ui,system-ui,sans-serif);cursor:pointer;text-transform:none;letter-spacing:0}" +
        ".ias-adds:hover,.ias-adds[aria-expanded=true]{border-style:solid;border-color:var(--ink,#1b1a17);background:#fff}" +
        "@media (prefers-color-scheme: dark){:root:not([data-theme=light]) .ias-adds:hover,:root:not([data-theme=light]) .ias-adds[aria-expanded=true]{background:var(--paper-3,#2c2a30)}}" +
        ":root[data-theme=dark] .ias-adds:hover,:root[data-theme=dark] .ias-adds[aria-expanded=true]{background:var(--paper-3,#2c2a30)}" +
        ".ias-adds span{font-size:18px;line-height:1;color:var(--red,#D6452F)}" +
        ".ias-adds:focus-visible,.ias-addins:focus-visible,.ias-addm-i:focus-visible{outline:3px solid #2E8C99;outline-offset:1px}" +
        "#sections-list .project-list-item{position:relative}" +
        "#sections-list .project-list-item>.ias-addins{position:absolute;left:50%;top:-13px;transform:translateX(-50%);width:24px;height:24px;margin:0;padding:0;border-radius:50%;border:1.5px solid var(--ink,#1b1a17);background:var(--surface,#fff);color:var(--ink,#1b1a17);cursor:pointer;opacity:0;transition:opacity .15s;z-index:2;font:600 16px/1 system-ui,sans-serif}" +
        "#sections-list .project-list-item>.ias-addins::before{content:'+'}" +
        "#sections-list .project-list-item:hover>.ias-addins,#sections-list .project-list-item>.ias-addins:focus-visible,#sections-list .project-list-item>.ias-addins[aria-expanded=true]{opacity:1}" +
        "#sections-list .project-list-item:first-child>.ias-addins{display:none}" +
        ".ias-addm{position:fixed;z-index:10070;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px;padding:10px;overflow:auto;background:var(--paper,#FBF8F2);color:var(--ink,#1b1a17);border:1px solid var(--rule,#d8d0c2);border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.3);font:14px/1.35 var(--font-ui,system-ui,sans-serif);box-sizing:border-box}" +
        ".ias-addm-g{grid-column:1/-1;margin:8px 2px 0;font:600 11.5px/1.3 var(--font-ui,system-ui,sans-serif);letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#5b574f)}.ias-addm-g:first-of-type{margin-top:0}" +
        ".ias-addm-hint{grid-column:1/-1;margin:0 2px 4px;font-size:12.5px;color:var(--text-muted,#5b574f)}" +
        ".ias-addm .ias-addm-i{display:flex;align-items:flex-start;gap:10px;width:auto;margin:0;padding:8px 9px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;text-align:left;cursor:pointer;text-transform:none;letter-spacing:0;font:inherit}" +
        ".ias-addm .ias-addm-i:hover,.ias-addm .ias-addm-i:focus{background:#fff;border-color:var(--rule,#d8d0c2)}" +
        // dark mode (same guard as ias-studio.css): a white hover row made the light title text unreadable
        "@media (prefers-color-scheme: dark){:root:not([data-theme=light]) .ias-addm .ias-addm-i:hover,:root:not([data-theme=light]) .ias-addm .ias-addm-i:focus{background:var(--paper-3,#2c2a30)}}" +
        ":root[data-theme=dark] .ias-addm .ias-addm-i:hover,:root[data-theme=dark] .ias-addm .ias-addm-i:focus{background:var(--paper-3,#2c2a30)}" +
        ".ias-addm-i svg{flex:none;margin-top:1px;color:var(--red,#D6452F)}" +
        ".ias-addm-t{display:flex;flex-direction:column;gap:1px;min-width:0}.ias-addm-t b{font-weight:600}.ias-addm-t small{font-size:12px;color:var(--text-muted,#5b574f)}";
      document.head.appendChild(st);
    }
    return true;
  }
  if (!(W.IAS_ANIMATE && W.IAS_ANIMATE.runtime === true) && document.querySelector('script[src*="ias-story"]')) { // the studio, not an exported page
    var addTries = 0, addIv = setInterval(function () { if (mountAddPicker() || ++addTries > 80) clearInterval(addIv); }, 250);
  }

  /* ═══════════════════════ plug-in blocks (ias-2d-x-*.js) ═══════════════════════
   * IAS2D_REGISTER(def) — def: {
   *   name: "quiz"                 data.block value (camelCase, unique)
   *   file: "ias-2d-x-reader.js"   the file that registers it (the export links it when the block is used)
   *   label, listName              names for the studio (Add menu, section list chip)
   *   add: {id, label, desc, icon, group} "+ Add section" entry (icon: SVG path markup on a 24×24 grid, stroke;
   *                                group: "words" | "pics" | "data" | "play" = the menu heading, default "data")
   *   newData(H) → data            a new block's data, with [bracketed] placeholder texts
   *   summary(d) → text            one plain sentence for the section dialog
   *   fields: [...], rows: {...}   the section dialog's fields (same shape as FIELDS/ROWS above)
   *   render(d, p, section, H) → html   static, readable without JS; escape everything (H.esc/H.inline/H.rich)
   *   init(b, R)                   reader runtime: enhance b.el (sets b.scroll / b.enter / b.resize if needed)
   *   scroll: true                 init wants b.scroll calls while on screen
   *   css: "..."                   injected once as <style> (studio and reader page)
   * }
   * H (render helpers) and R (runtime helpers) are listed in HELP / RT below. */
  var HELP = {
    esc: esc, plain: plain, inline: function (h) { return inline(h); }, rich: function (h) { return rich(h); }, safeUrl: safeUrl,
    img: img, num: num, clamp: clamp, arr: arr, pct: pct, fmtNum: fmtNum, langT: langT, r1: r1, attrJSON: attrJSON,
    placeholderPicture: function (l, t) { return placeholderPic(l, t); },
  };
  var extQueue = [];
  function registerExt(def) {
    if (!def || !def.name || typeof def.render !== "function") return false;
    var n = String(def.name);
    EXT[n] = def;
    if (NAMES.indexOf(n) < 0) NAMES.splice(NAMES.length - 1, 0, n); // keep "method" last
    LABEL[n] = def.label || n;
    LIST_NAME[n] = def.listName || def.label || n;
    if (def.fields) FIELDS[n] = def.fields;
    if (def.rows) ROWS[n] = def.rows;
    if (def.add && def.add.icon) ADD_ICONS[def.add.id] = def.add.icon;
    if (def.css && W.document && !document.getElementById("ias2d-x-css-" + n)) {
      var st = document.createElement("style");
      st.id = "ias2d-x-css-" + n;
      st.textContent = def.css;
      (document.head || document.documentElement).appendChild(st);
    }
    if (IAS.blocks2d) {
      IAS.blocks2d.names = NAMES.filter(function (x) { return x !== "method"; });
      IAS.blocks2d.allNames = NAMES.slice();
    }
    if (rtBooted) boot(); // the reader page already started: enhance this kind now
    return true;
  }
  function extKinds() {
    var out = [];
    Object.keys(EXT).forEach(function (n) {
      var a = EXT[n].add;
      if (a && a.id) out.push({ id: a.id, label: a.label || EXT[n].label || n, block: n, desc: a.desc || "" });
    });
    return out;
  }
  // files the export must link for the plug-in blocks this article uses
  function extFiles(secs) {
    var f = [];
    arr(secs).forEach(function (s) {
      var b = s && s.layout === "ias2d" && s.data && s.data.block;
      var def = b && EXT[b];
      if (def && def.file && f.indexOf(def.file) < 0) f.push(def.file);
    });
    return f;
  }

  // the CSS of the plug-in blocks this article uses, as <style> tags (same ids as the runtime's, so no doubles)
  function extCSS(secs) {
    var seen = {}, out = "";
    arr(secs).forEach(function (s) {
      var b = s && s.layout === "ias2d" && s.data && s.data.block;
      var def = b && EXT[b];
      if (def && def.css && !seen[b]) { seen[b] = 1; out += '<style id="ias2d-x-css-' + esc(b) + '">' + String(def.css).replace(/<\/style/gi, "<\\/style") + "</style>\n"; }
    });
    return out;
  }

  IAS.blocks2d = {
    __v: 1,
    register: function (def) { return registerExt(def); },
    extFiles: extFiles,
    extCSS: extCSS,
    isPlugin: function (n) { return !!EXT[n]; },
    names: NAMES.filter(function (n) { return n !== "method"; }), // the interactive blocks (templates' api.blocks2d)
    allNames: NAMES.slice(), // + "method" (How we did this: a boxed text, not interactive)
    labels: LABEL,
    chartTypes: CHART_TYPES.slice(),
    renderBody: renderBody,
    make: make,
    summary: summary,
    chart: { state: chartState, scale: chartScale, scales: setScales, svg: chartSVG, opts: chartOpts, stepsOf: chartStepsOf, csv: chartCSV, alt: chartAlt, fmt: fmt },
    sanitizeURL: safeUrl,
    numbers: numbersHTML, // "By the numbers" styles: (data {style, items, source}, "block"|"stats", idPrefix) → html
    numberStyles: NUM_STYLES.slice(),
    numbersCSS: NUM_CSS,
    prefixSVG: prefixSVG, // svg string → {html (sanitized, ids prefixed), ratio}; used by the visual editor
    placeholderPicture: placeholderPic, // (label, tone) → data:image/webp placeholder ("Your picture here")
    addKinds: addKinds,
    groupedKinds: groupedKinds, // addKinds() ordered by the "+ Add section" menu headings (the Visuals step uses the same)
    kindGroup: function (k) { return kindGroup(k); }, // → "words" | "pics" | "data" | "play"
    addGroups: ADD_GROUPS, // heading per group
    isNew: function () { return !!pendingNew; },
    cancelNew: cancelNew, // section dialog Cancel (index.html)
    keepNew: function () { pendingNew = null; }, // section dialog Save
    addIcons: ADD_ICONS,
    listNames: LIST_NAME, // plain names (Chart, Map, Zoomed picture…) for the studio // svg paths per add kind (studio: Visuals cards)
    add: function (id, at, anchor) { var k = addKinds().filter(function (x) { return x.id === id; })[0]; if (k) addKind(k, at, anchor); return !!k; },
    openAddMenu: function (anchor, at) { openAddMenu(anchor || document.querySelector(".ias-adds"), at); },
  };

  if (W.IAS_ANIMATE && W.IAS_ANIMATE.runtime !== true) registerLayout();
  else if (!W.IAS_ANIMATE && document.getElementById && document.querySelector('script[src*="ias-story"]')) {
    var tries = 0, iv = setInterval(function () { if (registerLayout() || ++tries > 40) clearInterval(iv); }, 250);
  }

  /* ═══════════════════════ READER: runtime ═══════════════════════ */
  var doc = document, root = doc.documentElement;
  var blocks = [];
  var live = []; // blocks on screen that need scroll updates
  var ticking = false;
  var mq = W.matchMedia ? W.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reduced() {
    if (mq && mq.matches) return true;
    if (root.classList.contains("ias-rm")) return true;
    try { if (W.IAS_READER && typeof W.IAS_READER.isReduced === "function" && W.IAS_READER.isReduced()) return true; } catch (e) {}
    return false;
  }
  function vh() { return W.innerHeight || root.clientHeight || 800; }
  function phone() { return (W.innerWidth || root.clientWidth || 1000) < 900; }
  // next frame; a timer when rAF does not run (hidden preview panes)
  function frame(fn) {
    var done = false, t1 = 0;
    var run = function () { if (done) return; done = true; try { if (t1) W.cancelAnimationFrame(t1); } catch (e) {} fn(); };
    try { t1 = W.requestAnimationFrame(run); } catch (e) {}
    setTimeout(run, 100);
  }
  function tween(ms, step, done) {
    var t0 = Date.now(), alive = true;
    var loop = function () {
      if (!alive) return;
      var t = Math.min(1, (Date.now() - t0) / ms);
      step(1 - Math.pow(1 - t, 3));
      if (t < 1) frame(loop);
      else if (done) done();
    };
    loop();
    return function () { alive = false; };
  }
  function q(el, s) { return el.querySelector(s); }
  function qa(el, s) { return Array.prototype.slice.call(el.querySelectorAll(s)); }
  // QA 2026-11-28 (D2): words the studio writes into the article follow Article language (IAS.articleLang, studio only)
  function langT(s) { try { return W.IAS && W.IAS.articleLang && W.IAS.articleLang.t ? W.IAS.articleLang.t(s) : s; } catch (e) { return s; } }
  function mk(tag, cls, attrs) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function scrollToEl(el, center) {
    var r = el.getBoundingClientRect();
    var y = (W.pageYOffset || root.scrollTop) + r.top - (center ? (vh() - Math.min(r.height, vh())) / 2 : vh() * 0.3);
    try { W.scrollTo({ top: y, behavior: reduced() ? "auto" : "smooth" }); } catch (e) { W.scrollTo(0, y); }
  }
  function announce(b, text) {
    if (!b.live) return;
    b.live.textContent = "";
    setTimeout(function () { b.live.textContent = text; }, 30);
  }

  /* ── scrolly engine (zoomPan, svgSteps, chartSteps, mapRoute) ── */
  function setupScrolly(b) {
    var el = b.el;
    b.steps = qa(el, ".ias2d-step");
    b.n = b.steps.length;
    b.active = -1;
    b.stage = q(el, ".ias2d-stage");
    b.full = !!q(el, ".ias2d-full");
    var nav = mk("div", "ias2d-nav");
    var prev = mk("button", "ias2d-nav-b", { type: "button", "aria-label": "Previous step" });
    prev.textContent = "‹";
    var cnt = mk("span", "ias2d-nav-c", { "aria-hidden": "true" });
    var next = mk("button", "ias2d-nav-b", { type: "button", "aria-label": "Next step" });
    next.textContent = "›";
    nav.appendChild(prev); nav.appendChild(cnt); nav.appendChild(next);
    if (b.n > 1 || b.walkN > 1) b.stage.appendChild(nav);
    b.cnt = cnt;
    b.live = mk("p", "ias2d-sr", { "aria-live": "polite" });
    b.stage.appendChild(b.live);
    var goTo = function (k) {
      k = clamp(k, 0, b.n - 1);
      b.manualUntil = Date.now() + 1200; // the smooth scroll below must not re-pick the step
      setActive(b, k);
      var card = q(b.steps[k], ".ias2d-card");
      scrollToEl(b.steps[k], true);
      try { card.focus({ preventScroll: true }); } catch (e) {}
      announce(b, "Step " + (k + 1) + " of " + b.n + ". " + plain(card.textContent).slice(0, 220));
    };
    b.goTo = goTo;
    // b.walkGo (chart "one bar at a time"): the arrows step through the bars instead of the text steps
    var stepBy = function (d) { if (b.walkGo) b.walkGo(d); else goTo(Math.max(0, b.active) + d); };
    prev.addEventListener("click", function () { stepBy(-1); });
    next.addEventListener("click", function () { stepBy(1); });
    b.stage.addEventListener("keydown", function (e) {
      if (e.target && e.target.closest && !e.target.closest(".ias2d-nav")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); stepBy(1); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); stepBy(-1); }
    });
    b.steps.forEach(function (s, i) {
      var c = q(s, ".ias2d-card");
      if (c) c.addEventListener("focusin", function () { if (b.active !== i) setActive(b, i); });
    });
    b.scroll = function () {
      var line = b.full ? vh() * 0.62 : phone() ? vh() * 0.8 : vh() * 0.55;
      var k = 0, prog = 0;
      for (var i = 0; i < b.n; i++) {
        var r = b.steps[i].getBoundingClientRect();
        if (r.top < line) { k = i; prog = clamp((line - r.top) / Math.max(1, r.height), 0, 1); }
      }
      if (b.manualUntil && Date.now() < b.manualUntil) { b.manualUntil = Math.max(b.manualUntil, Date.now() + 200); return; } // still gliding after a nav click
      if (k !== b.active) setActive(b, k);
      if (b.progress) b.progress(k, prog);
    };
  }
  function setActive(b, k) {
    if (k === b.active) return;
    b.active = k;
    b.steps.forEach(function (s, i) { s.classList.toggle("is-active", i === k); });
    if (b.cnt) b.cnt.textContent = (k + 1) + " / " + b.n;
    try { b.show(k); } catch (e) { console.warn("[IAS.blocks2d]", e); }
  }

  /* zoomPan */
  function initZoomPan(b) {
    var box = q(b.el, ".ias2d-zp"), im = q(box, "img");
    setupScrolly(b);
    var place = function () {
      var s = b.steps[Math.max(0, b.active)];
      if (!s || !im) return;
      var x = num(s.getAttribute("data-x"), 0.5), y = num(s.getAttribute("data-y"), 0.5), sc = clamp(num(s.getAttribute("data-scale"), 1), 1, 8);
      var Wb = box.clientWidth || 1, Hb = box.clientHeight || 1;
      var iw = im.naturalWidth || 1600, ih = im.naturalHeight || 1000;
      var k = Math.max(Wb / iw, Hb / ih), dw = iw * k, dh = ih * k, ox = (Wb - dw) / 2, oy = (Hb - dh) / 2;
      // gentle zoom: at most 4x, and never more than 2.5 screen pixels per picture pixel (no blur)
      var dpr = W.devicePixelRatio || 1;
      sc = Math.min(sc, 4, Math.max(1, 2.5 / (k * dpr)));
      var px = ox + x * dw, py = oy + y * dh;
      var tx = -sc * (px - Wb / 2), ty = -sc * (py - Hb / 2);
      // object-fit clips the picture to the element box: keep that box covering the view
      tx = clamp(tx, -(sc - 1) * Wb / 2, (sc - 1) * Wb / 2);
      ty = clamp(ty, -(sc - 1) * Hb / 2, (sc - 1) * Hb / 2);
      im.style.transform = "translate3d(" + r1(tx) + "px," + r1(ty) + "px,0) scale(" + sc + ")";
    };
    b.show = place;
    b.resize = place;
    if (im && !im.complete) im.addEventListener("load", place);
    setActive(b, 0);
  }

  /* svgSteps */
  function initSvgSteps(b) {
    var P = b.el.getAttribute("data-uid") || "";
    var stateMode = b.el.getAttribute("data-stepmode") === "state";
    var zoomOK = b.el.getAttribute("data-phonezoom") !== "0";
    // one view per SVG (wide + optional portrait copy whose ids are prefixed P + "p-")
    var views = qa(b.el, ".ias2d-svg").map(function (box) {
      var svg = q(box, "svg");
      var portrait = box.classList.contains("ias2d-svg-p");
      var vb = svg ? String(svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number) : [];
      return { box: box, svg: svg, portrait: portrait, vb: vb.length === 4 && vb[2] > 0 ? vb : null, draw: null, curVB: null };
    }).filter(function (v) { return v.svg; });
    var list = function (s, k) { var v = s.getAttribute("data-" + k); return v ? v.split(/\s+/).filter(Boolean) : []; };
    var byId = function (v, id) {
      if (v.portrait && id.indexOf(P) === 0) id = P + "p-" + id.slice(P.length);
      try { return v.svg.querySelector("#" + (W.CSS && CSS.escape ? CSS.escape(id) : id)); } catch (e) { return null; }
    };
    var curView = function () {
      for (var i = 0; i < views.length; i++) if (views[i].box.getClientRects().length) return views[i];
      return views[0];
    };
    setupScrolly(b);
    var controlled = {}, all = {};
    b.steps.forEach(function (s) {
      list(s, "show").concat(list(s, "draw")).forEach(function (id) { controlled[id] = 1; });
      ["show", "draw", "hide", "hl", "dim", "focus"].forEach(function (k) { list(s, k).forEach(function (id) { all[id] = 1; }); });
    });
    var drawOf = function (v) {
      if (v.draw) return v.draw;
      v.draw = {};
      b.steps.forEach(function (s) {
        list(s, "draw").forEach(function (id) {
          var el = byId(v, id);
          if (!el || v.draw[id]) return;
          var geo = /^(path|line|polyline|polygon|circle|ellipse|rect)$/i.test(el.localName) ? [el] : qa(el, "path,line,polyline,polygon,circle,ellipse,rect");
          v.draw[id] = geo.map(function (g) { var L = 0; try { L = g.getTotalLength(); } catch (e) {} return { g: g, L: Math.ceil(L) + 1 }; }).filter(function (x) { return x.L > 1; });
        });
      });
      return v.draw;
    };
    var stopZoom = null;
    // phones without a portrait copy: zoom the diagram to what this step is about
    var zoom = function (v, k) {
      if (!v.vb) return;
      var target = v.vb;
      if (zoomOK && !v.portrait && v.box.clientWidth && v.box.clientWidth < 600) {
        var s = b.steps[k];
        var ids2 = list(s, "focus");
        if (!ids2.length) ids2 = list(s, "hl");
        if (!ids2.length) ids2 = list(s, "show").concat(list(s, "draw"));
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        ids2.forEach(function (id) {
          var el = byId(v, id), bb = null;
          try { bb = el && el.getBBox(); } catch (e) {}
          if (!bb || (!bb.width && !bb.height)) return;
          x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.width); y1 = Math.max(y1, bb.y + bb.height);
        });
        if (isFinite(x0) && x1 - x0 < v.vb[2] * 0.75) {
          var ar = v.box.clientWidth / Math.max(1, v.box.clientHeight || v.box.clientWidth / (v.vb[2] / v.vb[3]));
          var w = (x1 - x0) * 1.3 + v.vb[2] * 0.04, h = (y1 - y0) * 1.3 + v.vb[3] * 0.04;
          if (w / h < ar) w = h * ar; else h = w / ar;
          w = Math.min(w, v.vb[2]); h = Math.min(h, v.vb[3]);
          var cx = clamp((x0 + x1) / 2, v.vb[0] + w / 2, v.vb[0] + v.vb[2] - w / 2), cy = clamp((y0 + y1) / 2, v.vb[1] + h / 2, v.vb[1] + v.vb[3] - h / 2);
          target = [cx - w / 2, cy - h / 2, w, h];
        }
      }
      var from = v.curVB || v.vb;
      var setVB = function (a) { v.curVB = a; v.svg.setAttribute("viewBox", a.map(function (x) { return r1(x); }).join(" ")); };
      if (stopZoom) stopZoom();
      if (reduced() || from.join() === target.join()) { setVB(target); return; }
      stopZoom = tween(900, function (t) { setVB(from.map(function (x, i) { return x + (target[i] - x) * t; })); });
    };
    b.show = function (k) {
      var v = curView();
      if (!v) return;
      var shown = {}, hidden = {}, drawn = {};
      for (var j = stateMode ? k : 0; j <= k; j++) {
        var s = b.steps[j];
        list(s, "show").forEach(function (id) { shown[id] = 1; delete hidden[id]; });
        list(s, "draw").forEach(function (id) { shown[id] = 1; drawn[id] = 1; delete hidden[id]; });
        list(s, "hide").forEach(function (id) { hidden[id] = 1; delete shown[id]; delete drawn[id]; });
      }
      var cur = b.steps[k];
      var hl = {}, dim = {};
      list(cur, "hl").forEach(function (id) { hl[id] = 1; });
      list(cur, "dim").forEach(function (id) { dim[id] = 1; });
      var rm = reduced();
      // every id any step mentions gets its state for this step (nothing lingers from earlier steps)
      Object.keys(all).forEach(function (id) {
        var el = byId(v, id);
        if (!el) return;
        var off = !!hidden[id] || (!!controlled[id] && !shown[id]);
        el.classList.toggle("ias2d-off", off);
        el.classList.toggle("ias2d-hl", !!hl[id] && !off);
        el.classList.toggle("ias2d-dim", !!dim[id] && !off);
      });
      var dl = drawOf(v);
      Object.keys(dl).forEach(function (id) {
        dl[id].forEach(function (x) {
          x.g.style.strokeDasharray = x.L + " " + x.L;
          x.g.style.transition = rm ? "none" : "";
          x.g.style.strokeDashoffset = drawn[id] ? "0" : String(x.L);
        });
      });
      zoom(v, k);
    };
    var lastView = null;
    b.resize = function () {
      var v = curView();
      if (v !== lastView || v) { lastView = v; if (b.active >= 0) b.show(b.active); }
    };
    b.active = -1;
    setActive(b, 0);
    lastView = curView();
  }

  /* chartSteps */
  function initChart(b) {
    var box = q(b.el, ".ias2d-chart");
    var type = box.getAttribute("data-type") || "bar";
    var o = {}, sc = { max: 1, min: 0 };
    try { o = JSON.parse(box.getAttribute("data-opts") || "{}"); } catch (e) {}
    try { sc = JSON.parse(box.getAttribute("data-scale") || "{}"); } catch (e) {}
    var titleEl = q(box, ".ias2d-chart-title"), area = q(box, ".ias2d-chart-box");
    b.walkN = num(b.el.getAttribute("data-walk"), 0);
    setupScrolly(b);
    var states = b.steps.map(function (s) { var d = {}; try { d = JSON.parse(s.getAttribute("data-chart") || "{}"); } catch (e) {} return chartState(type, d, o); });
    setScales(type, states, o);
    var cur = null, stop = null;
    var draw = function (st) {
      var w = area.clientWidth || 600, h = area.clientHeight || 400;
      area.innerHTML = chartSVG(type, st, o, sc, w, h, chartAlt(type, st, o));
    };
    // "Highlight each bar in turn": the scroll position over the whole block picks the bar
    var walk = b.walkN > 1, wi = 0, wLock = 0;
    var walkLabel = function (st, i) {
      if (type === "line") { var lb = st.labels && st.labels[i]; return lb ? plain(lb) : String(i + 1); }
      var it = st.items.filter(function (x) { return Math.round(x.pos) === i; })[0];
      return it ? it.label + ": " + fmt(it.value, o) : String(i + 1);
    };
    var walkFrac = function () {
      var body = q(b.el, ".ias2d-body") || b.el, r = body.getBoundingClientRect(), H = vh();
      return clamp((H * 0.5 - r.top) / Math.max(1, r.height - H * 0.7), 0, 0.9999);
    };
    var walkTo = function (i, say) {
      i = clamp(i, 0, b.walkN - 1);
      if (i === wi && cur) return;
      wi = i;
      if (b.cnt) b.cnt.textContent = (i + 1) + " / " + b.walkN;
      try { b.show(Math.max(0, b.active)); } catch (e) {}
      if (say) announce(b, walkLabel(states[Math.max(0, b.active)] || states[0], i));
    };
    if (walk) {
      b.progress = function () {
        if (Date.now() < wLock) return;
        walkTo(Math.floor(walkFrac() * b.walkN));
      };
      b.walkGo = function (d) {
        var i = clamp(wi + d, 0, b.walkN - 1);
        // scroll the page to where that bar belongs, so scrolling on from there feels continuous
        var body = q(b.el, ".ias2d-body") || b.el, r = body.getBoundingClientRect(), H = vh();
        var want = H * 0.5 - ((i + 0.5) / b.walkN) * Math.max(1, r.height - H * 0.7);
        wLock = Date.now() + 900;
        walkTo(i, true);
        try { W.scrollBy({ top: r.top - want, behavior: reduced() ? "auto" : "smooth" }); } catch (e) { W.scrollBy(0, r.top - want); }
      };
    }
    b.show = function (k) {
      var target = states[k];
      if (!target) return;
      if (walk) { target = walkState(type, target, wi); if (b.cnt) b.cnt.textContent = (wi + 1) + " / " + b.walkN; }
      if (titleEl) titleEl.textContent = target.title || "";
      if (stop) stop();
      if (!cur || reduced()) { cur = target; draw(cur); return; }
      var from = cur;
      stop = tween(750, function (t) { cur = lerpState(from, target, t); draw(cur); }, function () { cur = target; stop = null; });
    };
    b.resize = function () { if (cur) draw(cur); };
    var gd = q(box, ".ias2d-getdata");
    if (gd && W.Blob && W.URL && URL.createObjectURL) {
      gd.hidden = false;
      gd.addEventListener("click", function () {
        var t = (b.el.querySelector(".ias2d-intro h2") || {}).textContent || (titleEl && titleEl.textContent) || "chart-data";
        var a = doc.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + chartCSV(type, states)], { type: "text/csv;charset=utf-8" }));
        a.download = (String(t).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "chart-data") + ".csv";
        doc.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      });
    }
    b.active = -1;
    setActive(b, 0);
  }

  /* mapRoute */
  function initMap(b) {
    var map = q(b.el, ".ias2d-map");
    var line = q(map, ".ias2d-route-line"), svg = q(map, ".ias2d-route");
    var pins = qa(map, ".ias2d-pin");
    var closed = map.getAttribute("data-closed") === "1";
    var bgImg = q(map, "img.ias2d-map-bg");
    var pts = [];
    setupScrolly(b);
    var ratio = 4 / 3;
    var readPts = function () {
      var m = /--ar:\s*([\d.]+)/.exec(map.getAttribute("style") || "");
      ratio = m ? +m[1] || ratio : ratio;
      pts = b.steps.map(function (s) { return [num(s.getAttribute("data-x"), 0.5) * 1000, (num(s.getAttribute("data-y"), 0.5) * 1000) / ratio]; });
      if (closed && pts.length > 2) pts.push(pts[0]);
      svg.setAttribute("viewBox", "0 0 1000 " + r1(1000 / ratio));
      var all = pts.map(function (p) { return r1(p[0]) + "," + r1(p[1]); }).join(" ");
      q(map, ".ias2d-route-bg").setAttribute("points", all);
    };
    readPts();
    var drawTo = function (f) { // f: 0..n-1 (+ closing segment)
      var last = pts.length - 1, n = clamp(f, 0, last), i = Math.floor(n), t = n - i;
      var out = pts.slice(0, i + 1);
      if (i < last && t > 0) out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]);
      line.setAttribute("points", out.map(function (p) { return r1(p[0]) + "," + r1(p[1]); }).join(" "));
    };
    // phones: zoom the map in on the current stop (data.phoneZoom: factor, default 1.8; false = off)
    var inner = q(map, ".ias2d-map-in");
    var pz = b.el.getAttribute("data-phonezoom");
    var zf = pz === "0" ? 1 : pz ? num(pz, 1.8) : 1.8;
    var zoomTo = function (k) {
      if (!inner) return;
      var Wm = map.clientWidth, Hm = map.clientHeight;
      if (zf <= 1 || !Wm || Wm >= 600) { inner.style.transform = ""; map.classList.remove("is-zoomed"); return; }
      var s0 = b.steps[clamp(k, 0, b.n - 1)];
      var px = num(s0.getAttribute("data-x"), 0.5) * Wm, py = num(s0.getAttribute("data-y"), 0.5) * Hm;
      var tx = clamp(-zf * (px - Wm / 2), -(zf - 1) * Wm / 2, (zf - 1) * Wm / 2), ty = clamp(-zf * (py - Hm / 2), -(zf - 1) * Hm / 2, (zf - 1) * Hm / 2);
      inner.style.transform = "translate(" + r1(tx) + "px," + r1(ty) + "px) scale(" + zf + ")";
      map.classList.add("is-zoomed");
      map.style.setProperty("--zf", String(zf));
    };
    b.show = function (k) {
      pins.forEach(function (p, i) { p.classList.toggle("is-on", i <= k); p.classList.toggle("is-active", i === k); });
      if (reduced()) drawTo(closed && k === b.n - 1 ? pts.length - 1 : k);
      zoomTo(k);
    };
    b.resize = function () { zoomTo(Math.max(0, b.active)); };
    b.prog = 0;
    b.progress = function (k, prog, force) {
      b.prog = prog;
      if (reduced()) { drawTo(closed && k === b.n - 1 ? pts.length - 1 : k); return; }
      var f = k + (k < b.n - 1 || closed ? clamp((prog - 0.35) / 0.65, 0, 1) : 0);
      drawTo(f);
    };
    b.active = -1;
    setActive(b, 0);
    drawTo(0);
    // after b.progress exists: a cached map picture is already complete here (it used to throw
    // "b.progress is not a function" and leave the map static, all stops shown)
    if (bgImg) {
      var fix = function () {
        if (bgImg.naturalWidth && bgImg.naturalHeight && !/--ar-fixed/.test(map.getAttribute("style") || "")) {
          map.style.setProperty("--ar", String(Math.round((bgImg.naturalWidth / bgImg.naturalHeight) * 1000) / 1000));
          readPts();
          b.progress(Math.max(0, b.active), b.prog || 0, true);
        }
      };
      if (bgImg.complete) fix(); else bgImg.addEventListener("load", fix);
    }
  }

  /* counter */
  function initCounter(b) {
    var nums = qa(b.el, ".ias2d-num");
    var noCount = !!q(b.el, "[data-nocount]"); // count:false = exact/sensitive figures: final values, no count-up
    var done = false;
    var final = function (el, v) {
      var dec = +el.getAttribute("data-dec") || 0;
      el.textContent = (v < 0 ? "−" : "") + (el.getAttribute("data-prefix") || "") + fmtNum(v, dec, el.getAttribute("data-locale")) + (el.getAttribute("data-suffix") || "");
    };
    b.enter = function () {
      if (done) return;
      done = true;
      b.el.classList.add("is-in"); // styled numbers: bars/lines/dots grow once (CSS; reduced motion = no transition)
      if (reduced() || noCount) { nums.forEach(function (el) { final(el, num(el.getAttribute("data-value"), 0)); }); return; }
      nums.forEach(function (el, i) {
        var v = num(el.getAttribute("data-value"), 0);
        el.style.minWidth = el.offsetWidth + "px";
        setTimeout(function () {
          tween(1500, function (t) { final(el, v * t); }, function () { final(el, v); el.style.minWidth = ""; });
        }, i * 120);
      });
    };
    // the visible number is aria-hidden; screen readers read the final value next to it (.ias2d-sr)
    if (!reduced() && !noCount) nums.forEach(function (el) { final(el, 0); });
  }

  /* beforeAfter */
  function initBA(b) {
    var fig = q(b.el, ".ias2d-ba"), stage = q(fig, ".ias2d-ba-stage"), range = q(fig, ".ias2d-ba-range");
    if (!fig || !stage || !range) return;
    var set = function (v) {
      v = clamp(+v, 0, 100);
      fig.style.setProperty("--pos", v + "%");
      if (+range.value !== Math.round(v)) range.value = String(Math.round(v));
      range.setAttribute("aria-valuetext", Math.round(v) + "% " + (q(fig, ".ias2d-ba-b .ias2d-ba-lbl") || {}).textContent);
    };
    range.addEventListener("input", function () { set(range.value); });
    var dragging = false, sx = 0, sy = 0, decided = false;
    var fromX = function (x) { var r = stage.getBoundingClientRect(); return ((x - r.left) / Math.max(1, r.width)) * 100; };
    stage.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button > 0) return;
      dragging = true; decided = e.pointerType === "mouse"; sx = e.clientX; sy = e.clientY;
      if (decided) { set(fromX(e.clientX)); try { stage.setPointerCapture(e.pointerId); } catch (er) {} e.preventDefault(); }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      if (!decided) {
        var dx = Math.abs(e.clientX - sx), dy = Math.abs(e.clientY - sy);
        if (dx < 6 && dy < 6) return;
        if (dy > dx) { dragging = false; return; } // vertical: let the page scroll
        decided = true;
        try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      }
      set(fromX(e.clientX));
    });
    var end = function (e) {
      if (dragging && !decided && e && e.type === "pointerup") set(fromX(e.clientX)); // a tap moves the divider there
      dragging = false;
    };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    stage.addEventListener("click", function (e) { if (e.target !== range) range.focus({ preventScroll: true }); });
    set(range.value);
  }

  /* hotspots */
  function initHotspots(b) {
    var fig = q(b.el, ".ias2d-hs"), stage = q(fig, ".ias2d-hs-stage");
    var dots = qa(fig, ".ias2d-dot"), notes = qa(fig, ".ias2d-hs-notes > li");
    var pop = mk("div", "ias2d-pop", { role: "region", "aria-live": "polite", "aria-label": "Note" });
    pop.hidden = true;
    var body = mk("div", "ias2d-pop-body");
    var close = mk("button", "ias2d-pop-x", { type: "button", "aria-label": "Close note" });
    close.textContent = "×";
    pop.appendChild(close);
    pop.appendChild(body);
    stage.appendChild(pop);
    var open = -1;
    var shut = function (refocus) {
      if (open < 0) return;
      var d = dots[open];
      d.setAttribute("aria-expanded", "false");
      d.classList.remove("is-open");
      pop.hidden = true;
      open = -1;
      if (refocus) d.focus();
    };
    var show = function (i) {
      if (open === i) { shut(); return; }
      shut();
      var d = dots[i], note = notes[i];
      if (!d || !note) return;
      open = i;
      d.setAttribute("aria-expanded", "true");
      d.classList.add("is-open");
      while (body.firstChild) body.removeChild(body.firstChild);
      var c = note.cloneNode(true);
      c.removeAttribute("id");
      body.appendChild(c);
      pop.hidden = false;
      var x = parseFloat(d.style.left) || 50, y = parseFloat(d.style.top) || 50;
      pop.classList.toggle("is-left", x > 55);
      pop.classList.toggle("is-up", y > 55);
      pop.style.left = x + "%";
      pop.style.top = y + "%";
    };
    dots.forEach(function (d, i) {
      d.addEventListener("click", function (e) { e.stopPropagation(); show(i); });
      d.addEventListener("keydown", function (e) {
        var k = e.key, j = -1;
        if (k === "ArrowRight" || k === "ArrowDown") j = (i + 1) % dots.length;
        else if (k === "ArrowLeft" || k === "ArrowUp") j = (i - 1 + dots.length) % dots.length;
        else if (k === "Home") j = 0;
        else if (k === "End") j = dots.length - 1;
        else if (k === "Escape") { shut(true); return; }
        if (j >= 0) { e.preventDefault(); dots[j].focus(); if (open >= 0) show(j); }
      });
    });
    close.addEventListener("click", function () { shut(true); });
    pop.addEventListener("keydown", function (e) { if (e.key === "Escape") shut(true); });
    doc.addEventListener("click", function (e) { if (open >= 0 && !pop.contains(e.target)) shut(); });
  }

  /* timeline */
  function initTimeline(b) {
    var tl = q(b.el, ".ias2d-tl"), track = q(tl, ".ias2d-tl-track"), evs = qa(track, ".ias2d-tl-ev");
    if (!evs.length) return;
    if (tl.getAttribute("data-dir") === "v") return initTimelineV(b, tl, evs);
    var axis = mk("div", "ias2d-tl-axis", { role: "group", "aria-label": "Jump to an event" });
    var btns = evs.map(function (ev, i) {
      var bt = mk("button", "ias2d-tl-dot", { type: "button" });
      var when = q(ev, ".ias2d-tl-when"), h3 = q(ev, "h3");
      bt.setAttribute("aria-label", plain((when ? when.textContent : "") + (h3 ? ": " + h3.textContent : "")));
      var sp = mk("span", "ias2d-tl-dl");
      sp.textContent = when ? plain(when.textContent) : String(i + 1);
      bt.appendChild(mk("i", "", { "aria-hidden": "true" }));
      bt.appendChild(sp);
      bt.addEventListener("click", function () { go(i, true); });
      axis.appendChild(bt);
      return bt;
    });
    var prev = mk("button", "ias2d-nav-b ias2d-tl-prev", { type: "button", "aria-label": "Previous event" });
    prev.textContent = "‹";
    var next = mk("button", "ias2d-nav-b ias2d-tl-next", { type: "button", "aria-label": "Next event" });
    next.textContent = "›";
    var ctl = mk("div", "ias2d-tl-ctl");
    ctl.appendChild(prev); ctl.appendChild(axis); ctl.appendChild(next);
    tl.insertBefore(ctl, track);
    var active = -1, lock = 0;
    var mark = function (i) {
      if (i === active) return;
      active = i;
      evs.forEach(function (ev, k) { ev.classList.toggle("is-active", k === i); });
      btns.forEach(function (bt, k) { if (k === i) bt.setAttribute("aria-current", "step"); else bt.removeAttribute("aria-current"); bt.classList.toggle("is-past", k < i); });
      prev.disabled = i <= 0;
      next.disabled = i >= evs.length - 1;
      var ab = btns[i];
      if (ab && axis.scrollWidth > axis.clientWidth) axis.scrollLeft = ab.offsetLeft - axis.clientWidth / 2 + ab.offsetWidth / 2;
    };
    var go = function (i, focus) {
      i = clamp(i, 0, evs.length - 1);
      mark(i);
      lock = Date.now() + 900; // ignore the scroll this causes (smooth scroll + snapping)
      var ev = evs[i];
      var left = ev.offsetLeft - (track.clientWidth - ev.offsetWidth) / 2;
      try { track.scrollTo({ left: left, behavior: reduced() ? "auto" : "smooth" }); } catch (e) { track.scrollLeft = left; }
      if (focus && btns[i]) btns[i].focus({ preventScroll: true });
    };
    prev.addEventListener("click", function () { go(active - 1); });
    next.addEventListener("click", function () { go(active + 1); });
    // the card may be partly off screen vertically too
    var intoView = function () { var r = track.getBoundingClientRect(); if (r.top < 0 || r.bottom > vh()) scrollToEl(track, true); };
    var onKey = function (e) {
      var k = e.key;
      if (k === "ArrowRight") { e.preventDefault(); go(active + 1, e.currentTarget === axis); }
      else if (k === "ArrowLeft") { e.preventDefault(); go(active - 1, e.currentTarget === axis); }
      else if (k === "Home") { e.preventDefault(); go(0, e.currentTarget === axis); }
      else if (k === "End") { e.preventDefault(); go(evs.length - 1, e.currentTarget === axis); }
    };
    track.addEventListener("keydown", onKey);
    axis.addEventListener("keydown", onKey);
    // play once: pin the timeline and move through the events with the page scroll (see playOnce)
    var pin = mk("div", "ias2d-tl-pin");
    tl.parentNode.insertBefore(pin, tl);
    pin.appendChild(tl);
    pin.style.setProperty("--n", String(evs.length));
    var po = playOnce(b, pin, "ias2d-tl-pinned", evs.length, tl.getAttribute("data-play") || "once", function (f) {
      var i = Math.min(evs.length - 1, Math.floor(f * evs.length));
      if (i !== active) go(i);
    });
    b.scroll = po.scroll;
    // any click, tap or key on the timeline while it plays hands it to the reader
    // (not a plain touch on the cards: on phones that is how readers scroll the page)
    ["click", "keydown"].forEach(function (ev) { ctl.addEventListener(ev, function () { po.toManual(); }); });
    track.addEventListener("keydown", function () { po.toManual(); });
    track.addEventListener("scroll", function () { if (Date.now() >= lock) po.toManual(); }, { passive: true }); // a swipe, not our own glide
    track.addEventListener("wheel", function (e) { if (Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0)) po.toManual(); }, { passive: true });
    evs.forEach(function (ev, i) { ev.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("a")) return; go(i); intoView(); }); });
    var raf = false;
    track.addEventListener("scroll", function () {
      if (Date.now() < lock) { lock = Math.max(lock, Date.now() + 150); return; } // still settling after go()
      if (raf) return;
      raf = true;
      frame(function () {
        raf = false;
        var c = track.scrollLeft + track.clientWidth / 2, best = 0, bd = Infinity;
        evs.forEach(function (ev, i) { var d = Math.abs(ev.offsetLeft + ev.offsetWidth / 2 - c); if (d < bd) { bd = d; best = i; } });
        // at the ends the first/last card cannot reach the centre
        if (track.scrollLeft <= 2) best = Math.min(best, active < 0 ? 0 : active <= 1 ? active : best);
        if (track.scrollLeft >= track.scrollWidth - track.clientWidth - 2) best = Math.max(best, active >= evs.length - 2 ? active : best);
        mark(best);
      });
    }, { passive: true });
    mark(0);
  }

  /* play once (scrubber, horizontal timeline): pinned and driven by the page scroll on the way down;
     after the reader reaches the end, scrolls back up inside it, or touches its controls, it unpins and
     stays a normal block with a slider / buttons ("manual"). The page does not jump: the reader keeps
     their place (content below stays put; inside the block, its top lands at the top of the screen). */
  function playOnce(b, pin, cls, n, mode, step) {
    var lastY = null, started = false;
    b.manual = false;
    var on = function () { return !reduced() && n > 1 && mode !== "manual" && !b.manual; };
    var toManual = function () {
      if (b.manual || mode === "scroll") return;
      var r = pin.getBoundingClientRect(), H = vh(), h0 = pin.offsetHeight;
      var y = W.pageYOffset || root.scrollTop;
      b.manual = true;
      b.el.classList.remove(cls);
      b.el.classList.add("ias2d-manual");
      var dh = h0 - pin.offsetHeight;
      if (r.top < 0 && r.bottom > H) W.scrollTo(0, y + r.top); // inside the pinned part: the block starts at the top
      else if (r.bottom <= H && r.top < H && dh > 0) W.scrollTo(0, Math.max(0, y - dh)); // after it: keep what is below in place
    };
    b.el.classList.toggle(cls, on());
    if (!on() && mode === "manual") b.el.classList.add("ias2d-manual");
    return {
      on: on,
      toManual: toManual,
      scroll: function () {
        var pinOn = on();
        b.el.classList.toggle(cls, pinOn);
        if (!pinOn) return;
        if (b.lockUntil && Date.now() < b.lockUntil) return;
        var r = pin.getBoundingClientRect(), H = vh(), y = W.pageYOffset || root.scrollTop;
        var span = Math.max(1, pin.offsetHeight - H);
        if (mode === "once") {
          if (started && lastY != null && y < lastY - 4 && r.top < 0) { toManual(); return; }
          if (r.top < -4) started = true;
          if (started && r.bottom <= H + 1) { step(1); toManual(); return; }
        }
        lastY = y;
        step(clamp(-r.top / span, 0, 1));
      },
    };
  }

  // vertical timeline: events top to bottom along a line; each one lights up as it reaches the
  // middle of the screen and stays shown (reading back up shows them all)
  function initTimelineV(b, tl, evs) {
    b.el.classList.add("ias2d-tl-v");
    var seen = -1;
    b.scroll = function () {
      var H = vh(), act = -1;
      evs.forEach(function (ev, i) {
        var r = ev.getBoundingClientRect();
        if (r.top < H * 0.85 && i > seen) seen = i;
        if (r.top < H * 0.6) act = i;
      });
      evs.forEach(function (ev, i) { ev.classList.toggle("is-seen", i <= seen || reduced()); ev.classList.toggle("is-active", i === act); });
    };
    b.scroll();
  }

  /* scrubber */
  function initScrubber(b) {
    var pin = q(b.el, ".ias2d-sc-pin"), range = q(b.el, ".ias2d-sc-range"), out = q(b.el, ".ias2d-sc-lbl");
    var figs = qa(b.el, ".ias2d-sc-f");
    var n = figs.length;
    if (!n || !range) return;
    var labels = figs.map(function (f, i) { var c = q(f, "figcaption"); return c ? plain(c.textContent) : (i + 1) + " / " + n; });
    var cur = -1;
    var set = function (i) {
      i = clamp(Math.round(i), 0, n - 1);
      if (i === cur) return;
      cur = i;
      figs.forEach(function (f, k) { f.classList.toggle("is-on", k === i); });
      for (var k = Math.max(0, i - 1); k <= Math.min(n - 1, i + 2); k++) { var im = q(figs[k], "img"); if (im && im.loading === "lazy") im.loading = "eager"; }
      range.value = String(i);
      range.setAttribute("aria-valuetext", labels[i]);
      if (out) out.textContent = labels[i];
    };
    var po = playOnce(b, pin, "ias2d-sc-pinned", n, pin.getAttribute("data-play") || "once", function (f) { set(f * (n - 1)); });
    var pinned = po.on;
    // touching the slider while it plays: hand it to the reader
    ["pointerdown", "keydown"].forEach(function (ev) { range.addEventListener(ev, function () { po.toManual(); }); });
    range.addEventListener("input", function () {
      set(+range.value);
      if (!pinned()) return;
      var r = pin.getBoundingClientRect(), top = (W.pageYOffset || root.scrollTop) + r.top;
      var span = Math.max(1, pin.offsetHeight - vh());
      b.lockUntil = Date.now() + 120;
      W.scrollTo(0, top + (cur / Math.max(1, n - 1)) * span);
    });
    b.scroll = po.scroll;
    set(0);
  }

  /* layers */
  function initLayers(b) {
    var stage = q(b.el, ".ias2d-ly-stage"), ls = qa(stage, ".ias2d-ly");
    b.scroll = function () {
      if (reduced()) { ls.forEach(function (l) { l.style.transform = ""; }); return; }
      var r = stage.getBoundingClientRect();
      var p = clamp((r.top + r.height / 2 - vh() / 2) / (vh() / 2 + r.height / 2), -1, 1);
      ls.forEach(function (l) {
        var d = num(l.getAttribute("data-depth"), 0);
        l.style.transform = "translate3d(0," + r1(p * d * r.height * 0.09) + "px,0) scale(" + (1 + 0.04 + d * 0.06) + ")";
      });
    };
  }

  var INIT = { zoomPan: initZoomPan, svgSteps: initSvgSteps, chartSteps: initChart, mapRoute: initMap, counter: initCounter, beforeAfter: initBA, hotspots: initHotspots, timeline: initTimeline, scrubber: initScrubber, layers: initLayers };

  function onScroll() {
    if (ticking || !live.length) return;
    ticking = true;
    frame(function () {
      ticking = false;
      live.forEach(function (b) { if (b.scroll) try { b.scroll(); } catch (e) {} });
    });
  }
  var resizeT = 0;
  function onResize() {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () {
      blocks.forEach(function (b) { if (b.resize) try { b.resize(); } catch (e) {} });
      onScroll();
    }, 120);
  }
  function setLive(b, on) {
    var i = live.indexOf(b);
    if (on && i < 0) { live.push(b); if (b.enter) b.enter(); if (b.scroll) b.scroll(); }
    else if (!on && i >= 0) live.splice(i, 1);
  }
  var rtBooted = false, rtListening = false;
  function boot() {
    rtBooted = true;
    var els = qa(doc, ".ias2d[data-block]");
    if (!els.length) return;
    root.classList.add("ias2d-js");
    var io = W.IntersectionObserver ? new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var b = en.target.__ias2d;
        if (b) setLive(b, en.isIntersecting);
      });
    }, { rootMargin: "15% 0px 15% 0px", threshold: 0 }) : null;
    els.forEach(function (el) {
      if (el.__ias2d) return;
      var name = el.getAttribute("data-block");
      var ext = EXT[name] && typeof EXT[name].init === "function" ? EXT[name] : null;
      if (!INIT[name] && !ext) return;
      var b = { el: el, name: name };
      el.__ias2d = b;
      el.classList.add("ias2d-on");
      try { if (ext) ext.init(b, RT); else INIT[name](b); } catch (e) { el.classList.remove("ias2d-on"); console.warn("[IAS.blocks2d] " + name + " failed", e); return; }
      blocks.push(b);
      if (io) io.observe(el);
      else setLive(b, true);
    });
    if (rtListening) { onScroll(); return; }
    rtListening = true;
    W.addEventListener("scroll", onScroll, { passive: true });
    W.addEventListener("resize", onResize);
    if (mq && mq.addEventListener) mq.addEventListener("change", function () { blocks.forEach(function (b) { if (b.show && b.active >= 0) { var k = b.active; b.active = -1; setActive(b, k); } if (b.scroll) b.scroll(); }); });
    onScroll();
  }
  // R (runtime helpers) for plug-in blocks' init(b, R)
  var RT = {
    q: q, qa: qa, mk: mk, vh: vh, phone: phone, reduced: reduced, frame: frame, tween: tween, clamp: clamp, num: num,
    announce: function (b, t) { announce(b, t); }, scrollToEl: scrollToEl, langT: langT, esc: esc, plain: plain, fmtNum: fmtNum,
  };
  W.IAS_BLOCKS2D = {
    runtime: true,
    version: 1,
    blocks: function () { return blocks.map(function (b) { return { name: b.name, active: b.active, el: b.el }; }); },
    refresh: function () { onResize(); },
    go: function (el, k) { var b = el && el.__ias2d; if (b && b.steps) setActive(b, k); },
    reduced: reduced,
  };
  // plug-in files (ias-2d-x-*.js) load after this one: they call IAS2D_REGISTER(def); defs queued
  // before this file ran (W.IAS2D_QUEUE) are taken too
  W.IAS2D_REGISTER = registerExt;
  arr(W.IAS2D_QUEUE).forEach(registerExt);
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
