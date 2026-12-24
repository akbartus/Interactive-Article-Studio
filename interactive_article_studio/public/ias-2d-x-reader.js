/* ias-2d-x-reader.js — plug-in interactive blocks (see IAS2D_REGISTER in ias-2d-blocks.js). Plain JavaScript.
 *
 * Reader-participation blocks ("Readers take part" in the Add menu):
 *   drawIt  "You draw it"       a line chart; readers draw the rest, then "Show me" reveals the real line
 *   guess   "Guess the number"  slider + number box, "Reveal" shows the answer next to the guess
 *   quiz    "Quiz"              multiple choice, instant feedback per question, score + "Try again"
 *
 * Every block renders static HTML that reads fine without JS (real line / answer / right answers shown).
 * Words the reader sees are translated at render time (H.langT) and stored in data-t; init reads them.
 */
(function () {
  "use strict";
  var W = window;
  var FILE = "ias-2d-x-reader.js";

  /* ───────── shared helpers (used by render in the studio and init on the reader page) ───────── */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v, d) {
    if (v == null || v === "") return d;
    if (typeof v === "string") v = v.replace(/[,\s$%€£¥]/g, "").replace(/−/g, "-");
    v = Number(v);
    return isFinite(v) ? v : d;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function plainTxt(s) { return String(s == null ? "" : s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim(); }
  function affix(v) { return String(v == null ? "" : v).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").slice(0, 40); }
  function decs(x) {
    var s = String(x == null ? "" : x).replace(/[,\s]/g, "");
    if (/e-/i.test(s)) s = Number(s).toFixed(6).replace(/0+$/, "");
    var m = /\.(\d+)/.exec(s);
    return m ? Math.min(4, m[1].length) : 0;
  }
  function niceStep(range, count) {
    var raw = Math.abs(range) / Math.max(1, count);
    if (!(raw > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / p;
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return +(n * p).toPrecision(6);
  }
  function snap(v, step, base) { base = base || 0; return +(Math.round((v - base) / step) * step + base).toFixed(6); }
  function fmtN(v, dec) {
    v = +v;
    if (!isFinite(v)) return "";
    var a = Math.abs(v), s;
    try { s = a.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }); } catch (e) { s = a.toFixed(dec); }
    return (v < 0 && +a.toFixed(dec) !== 0 ? "−" : "") + s;
  }
  function fmtV(c, v) {
    var s = fmtN(v, c.dec), neg = s.charAt(0) === "−";
    return (neg ? "−" : "") + c.prefix + (neg ? s.slice(1) : s) + c.suffix;
  }
  // "a, b, c" | "a; b" | lines | array → list of strings
  function list(v) {
    if (Array.isArray(v)) return v;
    v = String(v == null ? "" : v);
    if (!v.trim()) return [];
    return v.split(/[;\n]/.test(v) ? /[;\n]/ : /,/).map(function (x) { return x.trim(); });
  }
  function readT(el) { try { return JSON.parse(el.getAttribute("data-t") || "{}") || {}; } catch (e) { return {}; } }
  function readJ(el, a) { try { return JSON.parse(el.getAttribute(a) || "{}") || {}; } catch (e) { return {}; } }
  // words for the reader page, translated now (the reader page has no translation code)
  function words(H, o) { var out = {}; for (var k in o) out[k] = plainTxt(H.langT(o[k])); return H.attrJSON(out); }
  function sourceHTML(d, H) {
    if (!d.source) return "";
    var u = H.safeUrl(d.sourceUrl);
    var t = H.inline(d.source);
    return '<p class="ias2d-x-src" data-anim="none">' + (u ? '<a href="' + H.esc(u) + '" target="_blank" rel="noopener">' + t + "</a>" : t) + "</p>";
  }
  // parts that only work with JS are rendered hidden (no dead buttons without JS); init shows them
  function showJs(R, box) { R.qa(box, ".ias2d-x-js").forEach(function (e) { if (!e.classList.contains("ias2d-qz-end")) e.hidden = false; }); }
  function focusEl(el) { try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} } }

  // CSS shared by the three blocks, scoped to one block's class (each block carries its own copy)
  function baseCSS(B) {
    return [
      B + "{--ias2d-ok:#1d7a4a;--ias2d-bad:#b3261e;--ias2d-okbg:rgba(29,122,74,.1);--ias2d-badbg:rgba(179,38,30,.08)}",
      ".ias-dark " + B + "{--ias2d-ok:#6fd39c;--ias2d-bad:#ff9a8f;--ias2d-okbg:rgba(111,211,156,.14);--ias2d-badbg:rgba(255,154,143,.12)}",
      B + " .ias2d-wrap{max-width:800px}",
      B + " .ias2d-xcard{background:var(--ias2d-card);color:var(--ias2d-card-ink);border:1px solid var(--ias2d-line);border-radius:12px;padding:20px clamp(14px,3.5vw,28px);box-shadow:0 1px 2px rgba(0,0,0,.06),0 8px 28px rgba(0,0,0,.08);font-size:1.05rem;line-height:1.5;min-width:0}",
      B + " .ias2d-xcard p," + B + " .ias2d-xcard li{color:inherit !important;font-size:inherit !important;line-height:inherit !important;margin:0 0 .6em !important}",
      B + " .ias2d-xcard .ias2d-x-q{font:700 clamp(1.15rem,2.6vw,1.45rem)/1.3 var(--ias2d-head) !important;margin:0 0 12px !important;color:inherit !important}",
      B + " .ias2d-xcard .ias2d-x-hint{color:var(--ias2d-muted) !important;font-size:.95rem !important;margin:0 0 10px !important}",
      B + " .ias2d-x-more{border-top:1px solid var(--ias2d-line);margin-top:14px;padding-top:12px}",
      B + " .ias2d-x-more>:last-child{margin-bottom:0 !important}",
      B + " .ias2d-xcard .ias2d-x-src{font-size:max(14px,.85rem) !important;color:var(--ias2d-muted) !important;margin:12px 0 0 !important}",
      B + " .ias2d-x-src a{color:inherit;text-decoration:underline}",
      B + " .ias2d-x-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin:14px 0 0}",
      B + " .ias2d-x-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:auto;min-height:44px;margin:0;padding:10px 22px;border:2px solid var(--ias2d-accent);border-radius:999px;background:var(--ias2d-accent);color:#fff;font:700 1rem/1.2 var(--ias2d-body);text-transform:none;letter-spacing:0;box-shadow:none;cursor:pointer}",
      B + " .ias2d-x-btn:hover{filter:brightness(1.08)}",
      B + " .ias2d-x-btn.is-ghost{background:transparent;color:inherit;border-color:currentColor}",
      B + " .ias2d-x-btn:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:3px}",
      B + " .ias2d-x-btn[disabled]{opacity:.45;cursor:default;filter:none}",
      B + ":not(.ias2d-on) .ias2d-x-js{display:none !important}",
      B + " [hidden]{display:none !important}",
      B + " .ias2d-xcard .ias2d-x-res{font-weight:700;margin:14px 0 0 !important}",
      B + " .ias2d-xcard .ias2d-x-res:empty{margin:0 !important}",
      B + " .ias2d-x-res:focus{outline:none}",
      B + " .ias2d-x-res:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:3px}",
    ].join("\n");
  }
  var NO_MOTION = "@media (prefers-reduced-motion: reduce){X *{transition:none !important;animation:none !important}}\n.ias-rm X *{transition:none !important;animation:none !important}";
  function noMotion(B) { return NO_MOTION.replace(/X/g, B); }

  /* ═══════════════════════ 1. drawIt — "You draw it" ═══════════════════════ */
  // data → {labels, values, known, n, min, max, ticks, step, dec, prefix, suffix}
  function diConf(d) {
    d = d || {};
    var labels = [], values = [];
    var pts = arr(d.points).filter(function (p) { return p && num(p.value, null) != null; });
    if (pts.length) {
      pts.forEach(function (p) { labels.push(plainTxt(p.label)); values.push(num(p.value, 0)); });
    } else {
      var L = list(d.labels), V = list(d.values);
      V.forEach(function (v, i) { var x = num(v, null); if (x != null) { values.push(x); labels.push(plainTxt(L[i] != null ? L[i] : i + 1)); } });
    }
    var n = values.length;
    var c = { labels: labels, values: values, n: n, prefix: affix(d.prefix), suffix: affix(d.suffix), ok: n >= 3 };
    if (!c.ok) return c;
    c.known = clamp(Math.round(num(d.known, Math.ceil(n / 2))), 2, n - 1);
    var lo = Math.min.apply(null, values), hi = Math.max.apply(null, values);
    var mn = num(d.yMin, null), mx = num(d.yMax, null);
    if (mn == null) mn = lo >= 0 ? 0 : lo - (hi - lo) * 0.25;
    if (mx == null) mx = hi + (hi - mn) * 0.35;
    if (!(mx > mn)) mx = mn + 1;
    var tstep = niceStep(mx - mn, 4);
    mn = Math.floor(mn / tstep + 1e-9) * tstep;
    mx = Math.ceil(mx / tstep - 1e-9) * tstep;
    if (mx <= hi) mx += tstep;
    c.min = +mn.toFixed(6); c.max = +mx.toFixed(6);
    c.ticks = [];
    for (var t = c.min; t <= c.max + tstep / 2; t += tstep) c.ticks.push(+t.toFixed(6));
    c.step = niceStep(c.max - c.min, 60);
    var dv = 0;
    values.forEach(function (v) { dv = Math.max(dv, decs(v)); });
    c.dec = Math.max(dv, decs(c.step), decs(tstep));
    if (d.decimals != null && d.decimals !== "") c.dec = clamp(Math.round(num(d.decimals, 0)), 0, 4);
    return c;
  }
  // geometry for a w × h chart
  function diGeo(c, w, h) {
    var tl = 0;
    c.ticks.forEach(function (t) { tl = Math.max(tl, fmtV(c, t).length); });
    var ml = Math.max(30, Math.round(tl * 7.4 + 12)), mr = 18, mt = 26, mb = 34;
    var pw = Math.max(10, w - ml - mr), ph = Math.max(10, h - mt - mb);
    var dx = pw / (c.n - 1);
    return {
      w: w, h: h, ml: ml, mr: mr, mt: mt, mb: mb, pw: pw, ph: ph, dx: dx,
      x: function (i) { return ml + i * dx; },
      y: function (v) { return mt + (1 - (v - c.min) / (c.max - c.min)) * ph; },
      v: function (py) { return c.min + (1 - (py - mt) / ph) * (c.max - c.min); },
      i: function (px) { return Math.round((px - ml) / dx); },
    };
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function pathOf(g, pts) { return pts.map(function (p, k) { return (k ? "L" : "M") + r1(g.x(p[0])) + "," + r1(g.y(p[1])); }).join(""); }
  // st: {live, guess:[], revealed, prog, T}
  function diSVG(c, w, h, st) {
    var g = diGeo(c, w, h), T = st.T || {}, out = [], k = c.known - 1;
    var lab = st.live ? "" : ' role="img" aria-label="' + esc(diAlt(c)) + '"';
    out.push('<svg class="ias2d-di-svg" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" style="max-width:100%;height:auto" fill="currentColor" font-size="13" preserveAspectRatio="xMinYMin meet" focusable="false"' + (st.live ? ' aria-hidden="true"' : "") + lab + ">");
    // zone readers draw in
    if (st.live) {
      out.push('<rect class="di-zone" x="' + r1(g.x(k)) + '" y="' + g.mt + '" width="' + r1(g.x(c.n - 1) - g.x(k) + 6) + '" height="' + r1(g.ph) + '"/>');
    }
    // grid + y ticks
    c.ticks.forEach(function (t) {
      var y = r1(g.y(t));
      out.push('<line class="di-grid' + (t === 0 ? " di-zero" : "") + '" stroke="currentColor" stroke-opacity=".2" x1="' + g.ml + '" x2="' + r1(g.w - g.mr + 4) + '" y1="' + y + '" y2="' + y + '"/>');
      out.push('<text class="di-tick" x="' + (g.ml - 8) + '" y="' + r1(y + 4.5) + '" text-anchor="end">' + esc(fmtV(c, t)) + "</text>");
    });
    // x labels (thinned to fit)
    var ml = 1;
    c.labels.forEach(function (l) { ml = Math.max(ml, String(l).length); });
    var fitN = Math.max(2, Math.floor(g.pw / (ml * 7.4 + 12)) + 1), every = Math.max(1, Math.ceil(c.n / fitN));
    c.labels.forEach(function (l, i) {
      var show = i % every === 0 || i === c.n - 1;
      if (i !== c.n - 1 && i % every === 0 && (c.n - 1 - i) < every) show = false;
      if (!show) return;
      var anchor = i === 0 && g.ml < 40 ? "start" : i === c.n - 1 ? "end" : "middle";
      out.push('<text class="di-xl" x="' + r1(g.x(i) + (anchor === "end" ? 4 : 0)) + '" y="' + r1(g.h - 10) + '" text-anchor="' + anchor + '">' + esc(l) + "</text>");
    });
    if (st.live && !st.drawn && !st.revealed) {
      out.push('<text class="di-zonetxt" x="' + r1((g.x(k) + g.x(c.n - 1)) / 2) + '" y="' + r1(g.mt + 22) + '" text-anchor="middle">' + esc(T.drawHere || "Draw here") + "</text>");
    }
    // known line
    var kn = [];
    for (var i = 0; i <= (st.live ? k : c.n - 1); i++) kn.push([i, c.values[i]]);
    out.push('<path class="di-known" fill="none" stroke="currentColor" stroke-width="3" d="' + pathOf(g, kn) + '"/>');
    // real line (revealed)
    if (st.live && st.revealed) {
      var rl = [];
      for (var j = k; j < c.n; j++) rl.push([j, c.values[j]]);
      var pr = st.prog == null ? 1 : st.prog;
      out.push('<path class="di-real" pathLength="1" style="stroke-dasharray:1 1;stroke-dashoffset:' + r1((1 - pr) * 100) / 100 + '" d="' + pathOf(g, rl) + '"/>');
    }
    // reader's line
    var gl = [[k, c.values[k]]], last = -1;
    if (st.live) {
      for (var q = c.known; q < c.n; q++) { if (st.guess[q] == null) break; gl.push([q, st.guess[q]]); last = q; }
      if (gl.length > 1) out.push('<path class="di-guess" d="' + pathOf(g, gl) + '"/>');
    }
    // anchor dot + value
    out.push('<circle class="di-dot" cx="' + r1(g.x(k)) + '" cy="' + r1(g.y(c.values[k])) + '" r="4.5"/>');
    if (st.live) out.push('<text class="di-val" x="' + r1(g.x(k) - 6) + '" y="' + r1(g.y(c.values[k]) - 10) + '" text-anchor="end">' + esc(fmtV(c, c.values[k])) + "</text>");
    else out.push('<line class="di-split" stroke="currentColor" stroke-opacity=".4" stroke-dasharray="3 4" x1="' + r1(g.x(k)) + '" x2="' + r1(g.x(k)) + '" y1="' + g.mt + '" y2="' + r1(g.mt + g.ph) + '"/>');
    // end labels after reveal
    if (st.live && st.revealed && (st.prog == null || st.prog >= 1)) {
      var e = c.n - 1, ry = g.y(c.values[e]), ex = r1(g.x(e) - 8);
      out.push('<circle class="di-dot" cx="' + r1(g.x(e)) + '" cy="' + r1(ry) + '" r="4.5"/>');
      var gy = last >= 0 ? g.y(st.guess[last]) : null, gx = last >= 0 ? g.x(last) : 0;
      var realAbove = gy == null || ry <= gy;
      var ryT = realAbove ? ry - 12 : ry + 20;
      out.push('<text class="di-lab di-lab-real" x="' + ex + '" y="' + r1(clamp(ryT, 14, g.h - g.mb - 2)) + '" text-anchor="end">' + esc((T.actual || "Actual") + ": " + fmtV(c, c.values[e])) + "</text>");
      if (gy != null) {
        var gyT = realAbove ? gy + 20 : gy - 12;
        if (Math.abs(gyT - ryT) < 16) gyT = realAbove ? ryT + 18 : ryT - 18;
        out.push('<circle class="di-gdot" cx="' + r1(gx) + '" cy="' + r1(gy) + '" r="4"/>');
        out.push('<text class="di-lab di-lab-guess" x="' + r1(gx - 8) + '" y="' + r1(clamp(gyT, 14, g.h - g.mb - 2)) + '" text-anchor="end">' + esc((T.yourGuess || "Your guess") + ": " + fmtV(c, st.guess[last])) + "</text>");
      }
    }
    out.push("</svg>");
    return out.join("");
  }
  function diAlt(c) {
    return c.labels.map(function (l, i) { return l + ": " + fmtV(c, c.values[i]); }).join(", ");
  }

  function diRender(d, p, section, H) {
    var c = diConf(d);
    var q = d.question ? '<p class="ias2d-x-q" id="' + p + 'q" data-anim="none">' + H.inline(d.question) + "</p>" : "";
    if (!c.ok) return '<div class="ias2d-di ias2d-xcard">' + q + '<p data-anim="none">' + H.esc(H.langT("[Add at least 3 points to the line]")) + "</p></div>";
    var cfg = { labels: c.labels, values: c.values, known: c.known, prefix: c.prefix, suffix: c.suffix, yMin: d.yMin, yMax: d.yMax, decimals: d.decimals };
    var T = words(H, {
      show: "Show me", drawHere: "Draw here", yourGuess: "Your guess", actual: "Actual", point: "Your guess for", notSet: "not set yet",
      noGuess: "You did not draw a line. Here is the real one.", chart: "Line chart", close: "Very close!", legendYou: "Your line", legendReal: "Real line",
    });
    return '<div class="ias2d-di ias2d-xcard" data-cfg="' + H.attrJSON(cfg) + '" data-t="' + T + '">' + q +
      '<p class="ias2d-x-hint ias2d-x-js" id="' + p + 'h" data-anim="none" hidden>' + H.esc(H.langT("Draw the rest of the line with your finger or mouse, then press “Show me”. Keyboard: arrow keys up and down set a point, left and right move between points.")) + "</p>" +
      '<div class="ias2d-di-plot">' + diSVG(c, 640, 360, { live: false }) + "</div>" +
      '<p class="ias2d-di-legend ias2d-x-js" aria-hidden="true" data-anim="none" hidden><span class="is-you">' + H.esc(H.langT("Your line")) + '</span> <span class="is-real">' + H.esc(H.langT("Real line")) + "</span></p>" +
      '<div class="ias2d-x-row ias2d-x-js" hidden><button type="button" class="ias2d-x-btn ias2d-di-show">' + H.esc(H.langT("Show me")) + "</button></div>" +
      '<p class="ias2d-x-res ias2d-di-res" aria-live="polite" tabindex="-1" data-anim="none"></p>' +
      (d.answer ? '<div class="ias2d-x-more" data-anim="none">' + H.rich(d.answer) + "</div>" : "") +
      sourceHTML(d, H) + "</div>";
  }

  function diInit(b, R) {
    var box = R.q(b.el, ".ias2d-di"), plot = box && R.q(box, ".ias2d-di-plot"), btn = box && R.q(box, ".ias2d-di-show");
    if (!box || !plot || !btn || !box.getAttribute("data-cfg")) return;
    var c = diConf(readJ(box, "data-cfg"));
    if (!c.ok) return;
    showJs(R, box);
    var T = readT(box), res = R.q(box, ".ias2d-di-res"), hint = R.q(box, ".ias2d-x-hint");
    var guess = [], revealed = false, prog = 0, active = c.known, geo = null, w = 0, h = 0;
    var svgBox = R.mk("div", "ias2d-di-svgbox");
    var handles = R.mk("div", "ias2d-di-handles");
    plot.innerHTML = "";
    plot.appendChild(svgBox);
    plot.appendChild(handles);
    plot.setAttribute("role", "group");
    plot.setAttribute("aria-label", (T.chart || "Line chart") + ": " + c.labels.slice(0, c.known).map(function (l, i) { return l + " " + fmtV(c, c.values[i]); }).join(", "));
    var hs = [];
    for (var i = c.known; i < c.n; i++) {
      var el = R.mk("span", "ias2d-di-h", { role: "slider", tabindex: i === c.known ? "0" : "-1", "aria-valuemin": String(c.min), "aria-valuemax": String(c.max), "aria-orientation": "vertical", "data-i": String(i) });
      if (hint && hint.id) el.setAttribute("aria-describedby", hint.id);
      el.setAttribute("aria-label", (T.point || "Your guess for") + " " + c.labels[i]);
      handles.appendChild(el);
      hs.push(el);
    }
    function base(i) { for (var j = i; j >= c.known; j--) if (guess[j] != null) return guess[j]; return c.values[c.known - 1]; }
    function prevIdx(i) { for (var j = i - 1; j >= c.known; j--) if (guess[j] != null) return j; return c.known - 1; }
    function valAt(j) { return j < c.known ? c.values[j] : guess[j]; }
    // set point i, fill the gap to the previous point (and from the last dragged point) by a straight line
    function setG(i, v, from) {
      v = clamp(snap(v, c.step), c.min, c.max);
      var p = prevIdx(i);
      if (from != null && from >= c.known && from < i && guess[from] != null) p = Math.max(p, from);
      if (from != null && from > i && from < c.n && guess[from] != null) {
        for (var a = i + 1; a < from; a++) guess[a] = snap(v + ((guess[from] - v) * (a - i)) / (from - i), c.step);
      }
      var pv = valAt(p);
      for (var j = p + 1; j < i; j++) guess[j] = clamp(snap(pv + ((v - pv) * (j - p)) / (i - p), c.step), c.min, c.max);
      guess[i] = v;
    }
    function draw() {
      w = Math.max(240, Math.round(plot.clientWidth || 640));
      h = Math.round(clamp(w * 0.58, 230, 400));
      geo = diGeo(c, w, h);
      var drawn = false;
      for (var j = c.known; j < c.n; j++) if (guess[j] != null) drawn = true;
      svgBox.innerHTML = diSVG(c, w, h, { live: true, guess: guess, revealed: revealed, prog: prog, drawn: drawn, T: T });
      hs.forEach(function (el) {
        var j = +el.getAttribute("data-i"), set = guess[j] != null, v = set ? guess[j] : base(j);
        el.style.left = r1(geo.x(j)) + "px";
        el.style.top = r1(geo.y(v)) + "px";
        el.classList.toggle("is-empty", !set);
        if (set) { el.setAttribute("aria-valuenow", String(v)); el.setAttribute("aria-valuetext", c.labels[j] + ": " + fmtV(c, v)); }
        else { el.removeAttribute("aria-valuenow"); el.setAttribute("aria-valuetext", c.labels[j] + ": " + (T.notSet || "not set yet")); }
      });
    }
    function toPlot(cx, cy) {
      var r = svgBox.getBoundingClientRect();
      return { x: ((cx - r.left) * w) / Math.max(1, r.width), y: ((cy - r.top) * h) / Math.max(1, r.height) };
    }
    function inZone(pt) { return pt.x >= geo.x(c.known - 1) - geo.dx / 2 && pt.y >= 0 && pt.y <= h; }
    var lastI = null;
    function drawAt(pt) {
      var i = clamp(geo.i(pt.x), c.known, c.n - 1);
      setG(i, geo.v(pt.y), lastI);
      lastI = i;
      active = i;
      draw();
    }
    // mouse / pen
    var drawing = false;
    plot.addEventListener("pointerdown", function (e) {
      if (revealed || e.pointerType === "touch" || (e.button != null && e.button > 0)) return;
      var pt = toPlot(e.clientX, e.clientY);
      if (!inZone(pt)) return;
      drawing = true; lastI = null;
      try { plot.setPointerCapture(e.pointerId); } catch (er) {}
      e.preventDefault();
      drawAt(pt);
    });
    plot.addEventListener("pointermove", function (e) { if (drawing && e.pointerType !== "touch") drawAt(toPlot(e.clientX, e.clientY)); });
    var endP = function () { drawing = false; lastI = null; };
    plot.addEventListener("pointerup", endP);
    plot.addEventListener("pointercancel", endP);
    // touch: draw at once when the finger starts on the line's end, or after a sideways move;
    // a vertical swipe elsewhere scrolls the page as usual
    var tDraw = false, tPend = null;
    plot.addEventListener("touchstart", function (e) {
      tDraw = false; tPend = null;
      if (revealed || e.touches.length !== 1) return;
      var t = e.touches[0], pt = toPlot(t.clientX, t.clientY);
      if (!inZone(pt)) return;
      var i = clamp(geo.i(pt.x), c.known, c.n - 1);
      var near = Math.abs(pt.y - geo.y(base(i))) < 36;
      lastI = null;
      if (near) { tDraw = true; e.preventDefault(); drawAt(pt); }
      else tPend = { x: t.clientX, y: t.clientY, pt: pt, moved: false };
    }, { passive: false });
    plot.addEventListener("touchmove", function (e) {
      var t = e.touches[0];
      if (!t) return;
      if (tDraw) { if (e.cancelable) e.preventDefault(); drawAt(toPlot(t.clientX, t.clientY)); return; }
      if (!tPend) return;
      var dx = Math.abs(t.clientX - tPend.x), dy = Math.abs(t.clientY - tPend.y);
      if (dx < 8 && dy < 8) return;
      tPend.moved = true;
      if (dx > dy && e.cancelable) { tDraw = true; e.preventDefault(); drawAt(tPend.pt); drawAt(toPlot(t.clientX, t.clientY)); tPend = null; }
      else tPend = null;
    }, { passive: false });
    plot.addEventListener("touchend", function () {
      if (tPend && !tPend.moved && !revealed) drawAt(tPend.pt); // a tap sets a point there
      tDraw = false; tPend = null; lastI = null;
    });
    plot.addEventListener("touchcancel", function () { tDraw = false; tPend = null; lastI = null; });
    // keyboard: one tab stop; up/down set the point, left/right move between points
    function focusH(i) {
      i = clamp(i, c.known, c.n - 1);
      active = i;
      hs.forEach(function (el) { el.setAttribute("tabindex", +el.getAttribute("data-i") === i ? "0" : "-1"); });
      focusEl(hs[i - c.known]);
    }
    handles.addEventListener("keydown", function (e) {
      var el = e.target, i = +(el && el.getAttribute("data-i"));
      if (revealed || !el || !el.classList.contains("ias2d-di-h")) return;
      var k = e.key, v = guess[i] != null ? guess[i] : base(i), st = c.step;
      if (k === "ArrowUp") v += st;
      else if (k === "ArrowDown") v -= st;
      else if (k === "PageUp") v += st * 10;
      else if (k === "PageDown") v -= st * 10;
      else if (k === "ArrowRight") { e.preventDefault(); focusH(i + 1); return; }
      else if (k === "ArrowLeft") { e.preventDefault(); focusH(i - 1); return; }
      else if (k === "Home") { e.preventDefault(); focusH(c.known); return; }
      else if (k === "End") { e.preventDefault(); focusH(c.n - 1); return; }
      else return;
      e.preventDefault();
      setG(i, v, null);
      draw();
    });
    handles.addEventListener("focusin", function (e) { var i = e.target && e.target.getAttribute("data-i"); if (i != null) active = +i; });
    btn.addEventListener("click", function () {
      if (revealed) return;
      revealed = true;
      box.classList.add("is-done");
      handles.innerHTML = ""; hs = [];
      var last = -1;
      for (var j = c.known; j < c.n; j++) { if (guess[j] == null) break; last = j; }
      var e = c.n - 1, msg;
      if (last < 0) msg = T.noGuess || "Here is the real line.";
      else {
        msg = (T.yourGuess || "Your guess") + " (" + c.labels[last] + "): " + fmtV(c, guess[last]) + ". " + (T.actual || "Actual") + " (" + c.labels[last] + "): " + fmtV(c, c.values[last]) + ".";
        if (last !== e) msg += " " + (T.actual || "Actual") + " (" + c.labels[e] + "): " + fmtV(c, c.values[e]) + ".";
        else if (Math.abs(guess[last] - c.values[last]) <= (c.max - c.min) * 0.05) msg += " " + (T.close || "Very close!");
      }
      btn.parentNode.hidden = true;
      if (res) { res.textContent = msg; focusEl(res); }
      if (R.reduced()) { prog = 1; draw(); return; }
      prog = 0;
      R.tween(1100, function (t) { prog = t; draw(); }, function () { prog = 1; draw(); });
    });
    b.resize = draw;
    draw();
  }

  /* ═══════════════════════ 2. guess — "Guess the number" ═══════════════════════ */
  function gsConf(d) {
    d = d || {};
    var mn = num(d.min, 0), mx = num(d.max, 100);
    if (!(mx > mn)) mx = mn + 100;
    var step = num(d.step, 0);
    if (!(step > 0)) step = niceStep(mx - mn, 100);
    var ans = num(d.answer, null);
    var dec = Math.max(decs(step), ans != null ? decs(d.answer) : 0);
    var start = num(d.start, null);
    if (start == null) start = snap((mn + mx) / 2, step, mn);
    return { min: mn, max: mx, step: step, answer: ans, dec: Math.min(4, dec), start: clamp(start, mn, mx), prefix: affix(d.prefix), suffix: affix(d.suffix) };
  }
  function gsRender(d, p, section, H) {
    var c = gsConf(d);
    var T = words(H, { yourGuess: "Your guess", answer: "The answer", reveal: "Reveal", spot: "Spot on!", close: "Very close!", off: "You were off by", higher: "The real number is higher.", lower: "The real number is lower." });
    var q = '<p class="ias2d-x-q" id="' + p + 'q" data-anim="none">' + H.inline(d.question || "") + "</p>";
    var ansTxt = c.answer != null ? fmtV(c, c.answer) : "";
    return '<div class="ias2d-gs ias2d-xcard" data-cfg="' + H.attrJSON(c) + '" data-t="' + T + '">' + q +
      '<div class="ias2d-gs-ctl ias2d-x-js" hidden>' +
      '<input class="ias2d-gs-range" type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + c.start + '" aria-labelledby="' + p + 'q" aria-valuetext="' + H.esc(fmtV(c, c.start)) + '">' +
      '<div class="ias2d-gs-scale" aria-hidden="true"><span>' + H.esc(fmtV(c, c.min)) + "</span><span>" + H.esc(fmtV(c, c.max)) + "</span></div>" +
      '<div class="ias2d-x-row"><label class="ias2d-gs-lbl" for="' + p + 'n">' + H.esc(H.langT("Your guess")) + "</label>" +
      '<span class="ias2d-gs-num">' + (c.prefix ? '<span aria-hidden="true">' + H.esc(c.prefix) + "</span>" : "") +
      '<input class="ias2d-gs-box" id="' + p + 'n" type="number" inputmode="decimal" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + c.start + '">' +
      (c.suffix ? '<span aria-hidden="true">' + H.esc(c.suffix) + "</span>" : "") + "</span>" +
      '<button type="button" class="ias2d-x-btn ias2d-gs-go">' + H.esc(H.langT("Reveal")) + "</button></div></div>" +
      '<div class="ias2d-gs-out" aria-live="polite"></div>' +
      (ansTxt ? '<p class="ias2d-gs-static" data-anim="none">' + H.esc(H.langT("The answer")) + ": <strong>" + H.esc(ansTxt) + "</strong></p>" : "") +
      (d.explain ? '<div class="ias2d-x-more" data-anim="none">' + H.rich(d.explain) + "</div>" : "") +
      sourceHTML(d, H) + "</div>";
  }
  function gsInit(b, R) {
    var box = R.q(b.el, ".ias2d-gs");
    if (!box) return;
    var c = readJ(box, "data-cfg"), T = readT(box);
    c.prefix = c.prefix || ""; c.suffix = c.suffix || "";
    var range = R.q(box, ".ias2d-gs-range"), nb = R.q(box, ".ias2d-gs-box"), go = R.q(box, ".ias2d-gs-go"), out = R.q(box, ".ias2d-gs-out");
    showJs(R, box);
    if (!range || !nb || !go || !out || c.answer == null) { if (go) go.disabled = true; return; }
    var setVal = function (v, fromBox) {
      v = clamp(v, c.min, c.max);
      range.value = String(v);
      range.setAttribute("aria-valuetext", fmtV(c, v));
      if (!fromBox) nb.value = String(+(+v).toFixed(c.dec));
    };
    range.addEventListener("input", function () { setVal(+range.value, false); });
    nb.addEventListener("input", function () { var v = num(nb.value, null); if (v != null) setVal(v, true); });
    nb.addEventListener("change", function () { var v = num(nb.value, null); setVal(v == null ? +range.value : snap(v, c.step, c.min), false); });
    nb.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go.click(); } });
    go.addEventListener("click", function () {
      if (box.classList.contains("is-done")) return;
      var g = num(nb.value, null);
      g = clamp(g == null ? +range.value : g, c.min, c.max);
      setVal(g, false);
      box.classList.add("is-done");
      range.disabled = true; nb.disabled = true;
      go.parentNode.removeChild(go);
      var span = c.max - c.min, a = c.answer;
      var wOf = function (v) { return r1(clamp((v - c.min) / span, 0.015, 1) * 100); };
      var diff = Math.abs(g - a), msg;
      if (diff <= c.step / 2 + 1e-9) msg = T.spot || "Spot on!";
      else {
        msg = (T.off || "You were off by") + " " + fmtV(c, diff) + ". " + (a > g ? T.higher || "" : T.lower || "");
        if (diff <= span * 0.05) msg = (T.close || "Very close!") + " " + msg;
      }
      var bar = function (cls, lbl, v) {
        return '<div class="ias2d-gs-bar ' + cls + '"><span class="ias2d-gs-bl">' + R.esc(lbl) + '</span><span class="ias2d-gs-track"><span class="ias2d-gs-fill" style="width:' + (R.reduced() ? wOf(v) : 0) + '%" data-w="' + wOf(v) + '"></span></span><b>' + R.esc(fmtV(c, v)) + "</b></div>";
      };
      out.innerHTML = '<div class="ias2d-gs-bars">' + bar("is-you", T.yourGuess || "Your guess", g) + bar("is-real", T.answer || "The answer", a) + "</div>" +
        '<p class="ias2d-x-res" tabindex="-1" data-anim="none">' + R.esc(msg.trim()) + "</p>";
      if (!R.reduced()) R.frame(function () { R.qa(out, ".ias2d-gs-fill").forEach(function (f) { f.style.width = f.getAttribute("data-w") + "%"; }); });
      focusEl(R.q(out, ".ias2d-x-res"));
    });
    setVal(+range.value, false);
  }

  /* ═══════════════════════ 3. quiz — "Quiz" ═══════════════════════ */
  // {q, answers:"one per line, * marks the right one" | [..], explain} → {q, list:[text], right}
  function qzParse(x) {
    x = x || {};
    var raw = Array.isArray(x.answers) ? x.answers.map(String) :
      String(x.answers == null ? "" : x.answers).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n").replace(/<\/?p[^>]*>/gi, "").split(/\r?\n/);
    var lst = [], right = -1;
    raw.forEach(function (l) {
      l = String(l).trim();
      if (!l) return;
      if (/^\*/.test(l)) { l = l.replace(/^\*+\s*/, ""); if (right < 0) right = lst.length; }
      if (l) lst.push(l);
    });
    if (right < 0 && x.right != null) right = clamp(Math.round(num(x.right, 0)), 0, Math.max(0, lst.length - 1));
    if (right < 0) right = 0;
    return { q: x.q || x.question || "", list: lst, right: right, explain: x.explain || "" };
  }
  function qzRender(d, p, section, H) {
    var qs = arr(d.questions).map(qzParse).filter(function (x) { return x.q || x.list.length; });
    var T = words(H, { correct: "Correct!", wrong: "Not quite.", rightWas: "The right answer:", score: "Score", of: "of", again: "Try again", yours: "your answer", rightAns: "right answer", question: "Question", perfect: "Perfect score!" });
    if (!qs.length) return '<div class="ias2d-qz"><p class="ias2d-xcard" data-anim="none">' + H.esc(H.langT("[Add your first question]")) + "</p></div>";
    var N = qs.length, rl = H.esc(H.langT("right answer"));
    return '<div class="ias2d-qz" data-t="' + T + '" data-n="' + N + '"><ol class="ias2d-qz-list">' + qs.map(function (x, i) {
      return '<li class="ias2d-qz-item ias2d-xcard" data-right="' + x.right + '" data-anim="none">' +
        '<p class="ias2d-x-q" id="' + p + "q" + i + '" data-anim="none"><span class="ias2d-qz-n">' + (i + 1) + " / " + N + '</span> ' + H.inline(x.q) + "</p>" +
        '<ul class="ias2d-qz-ans" aria-labelledby="' + p + "q" + i + '">' + x.list.map(function (a, k) {
          return '<li class="ias2d-qz-a' + (k === x.right ? " is-right" : "") + '" data-anim="none"><span class="ias2d-qz-at">' + H.inline(a) + "</span>" +
            (k === x.right ? ' <span class="ias2d-qz-tag">(' + rl + ")</span>" : "") + "</li>";
        }).join("") + "</ul>" +
        '<p class="ias2d-x-res ias2d-qz-fb" aria-live="polite" data-anim="none"></p>' +
        (x.explain ? '<div class="ias2d-x-more" data-anim="none">' + H.rich(x.explain) + "</div>" : "") + "</li>";
    }).join("") + "</ol>" +
      '<div class="ias2d-qz-end ias2d-xcard ias2d-x-js" hidden><p class="ias2d-x-res ias2d-qz-score" aria-live="polite" tabindex="-1" data-anim="none"></p>' +
      '<div class="ias2d-x-row"><button type="button" class="ias2d-x-btn is-ghost ias2d-qz-again">' + H.esc(H.langT("Try again")) + "</button></div></div></div>";
  }
  function qzInit(b, R) {
    var box = R.q(b.el, ".ias2d-qz"), items = box ? R.qa(box, ".ias2d-qz-item") : [];
    if (!items.length) return;
    var T = readT(box), end = R.q(box, ".ias2d-qz-end"), scoreEl = end && R.q(end, ".ias2d-qz-score"), again = end && R.q(end, ".ias2d-qz-again");
    var state = [];
    items.forEach(function (it, i) {
      var right = +it.getAttribute("data-right") || 0;
      var btns = [];
      R.qa(it, ".ias2d-qz-a").forEach(function (li, k) {
        var at = R.q(li, ".ias2d-qz-at"), tag = R.q(li, ".ias2d-qz-tag");
        if (tag) li.removeChild(tag);
        li.classList.remove("is-right");
        var bt = R.mk("button", "ias2d-qz-btn", { type: "button" });
        var ico = R.mk("span", "ias2d-qz-ico", { "aria-hidden": "true" });
        var st = R.mk("span", "ias2d-sr ias2d-qz-st");
        bt.appendChild(ico);
        if (at) bt.appendChild(at);
        bt.appendChild(st);
        li.innerHTML = "";
        li.appendChild(bt);
        bt.addEventListener("click", function () { answer(i, k); });
        btns.push(bt);
      });
      state.push({ el: it, right: right, btns: btns, fb: R.q(it, ".ias2d-qz-fb"), pick: -1 });
    });
    function answer(i, k) {
      var s = state[i];
      if (s.pick >= 0) return;
      s.pick = k;
      s.el.classList.add("is-done");
      s.btns.forEach(function (bt, j) {
        bt.setAttribute("aria-disabled", "true");
        var st = R.q(bt, ".ias2d-qz-st");
        if (j === s.right) { bt.classList.add("is-answer"); st.textContent = " (" + (T.rightAns || "right answer") + ")"; }
        if (j === k) { bt.classList.add(j === s.right ? "is-right" : "is-wrong"); bt.setAttribute("aria-pressed", "true"); st.textContent += " (" + (T.yours || "your answer") + ")"; }
      });
      var ok = k === s.right;
      var rt = s.btns[s.right] ? R.q(s.btns[s.right], ".ias2d-qz-at") : null;
      if (s.fb) {
        s.fb.className = "ias2d-x-res ias2d-qz-fb " + (ok ? "is-ok" : "is-bad");
        s.fb.textContent = ok ? T.correct || "Correct!" : (T.wrong || "Not quite.") + (rt ? " " + (T.rightWas || "The right answer:") + " " + rt.textContent.trim() : "");
      }
      var done = 0, score = 0;
      state.forEach(function (x) { if (x.pick >= 0) { done++; if (x.pick === x.right) score++; } });
      if (done === state.length && end) {
        end.hidden = false;
        scoreEl.textContent = (T.score || "Score") + ": " + score + " " + (T.of || "of") + " " + state.length + (score === state.length ? ". " + (T.perfect || "") : ".");
      }
    }
    if (again) again.addEventListener("click", function () {
      state.forEach(function (s) {
        s.pick = -1;
        s.el.classList.remove("is-done");
        if (s.fb) { s.fb.textContent = ""; s.fb.className = "ias2d-x-res ias2d-qz-fb"; }
        s.btns.forEach(function (bt) { bt.removeAttribute("aria-disabled"); bt.removeAttribute("aria-pressed"); bt.classList.remove("is-answer", "is-right", "is-wrong"); R.q(bt, ".ias2d-qz-st").textContent = ""; });
      });
      end.hidden = true;
      if (scoreEl) scoreEl.textContent = "";
      R.scrollToEl(state[0].el);
      if (state[0].btns[0]) focusEl(state[0].btns[0]);
    });
  }

  /* ═══════════════════════ CSS ═══════════════════════ */
  var DI = ".ias2d-drawIt", GS = ".ias2d-guess", QZ = ".ias2d-quiz";
  var CSS_DI = baseCSS(DI) + "\n" + [
    DI + " .ias2d-di-plot{position:relative;width:100%;margin:6px 0 0;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}",
    DI + " .ias2d-di-svg{display:block;width:100%;height:auto;overflow:visible;font-family:var(--ias2d-body)}",
    DI + " .ias2d-di-svg text{font-size:13px;fill:var(--ias2d-muted)}",
    DI + " .ias2d-di-svg .di-grid{stroke:var(--ias2d-line);stroke-width:1}",
    DI + " .ias2d-di-svg .di-zero{stroke:var(--ias2d-card-ink);stroke-opacity:.45}",
    DI + " .ias2d-di-svg .di-zone{fill:var(--ias2d-accent);fill-opacity:.07}",
    DI + " .ias2d-di-svg .di-zonetxt{fill:var(--ias2d-accent);font-weight:700;font-size:14px}",
    DI + " .ias2d-di-svg .di-known," + DI + " .ias2d-di-svg .di-real{fill:none;stroke:var(--ias2d-card-ink);stroke-width:3;stroke-linejoin:round;stroke-linecap:round}",
    DI + " .ias2d-di-svg .di-guess{fill:none;stroke:var(--ias2d-accent);stroke-width:3;stroke-dasharray:7 5;stroke-linejoin:round;stroke-linecap:round}",
    DI + " .ias2d-di-svg .di-dot{fill:var(--ias2d-card-ink)}",
    DI + " .ias2d-di-svg .di-gdot{fill:var(--ias2d-accent)}",
    DI + " .ias2d-di-svg .di-split{stroke:var(--ias2d-card-ink);stroke-opacity:.35;stroke-dasharray:3 4}",
    DI + " .ias2d-di-svg .di-val," + DI + " .ias2d-di-svg .di-lab-real{fill:var(--ias2d-card-ink);font-weight:700}",
    DI + " .ias2d-di-svg .di-lab-guess{fill:var(--ias2d-accent);font-weight:700}",
    DI + " .ias2d-di-svg .di-lab{paint-order:stroke;stroke:var(--ias2d-card);stroke-width:4px;stroke-linejoin:round}",
    DI + " .ias2d-di-svgbox{cursor:crosshair}",
    DI + " .is-done .ias2d-di-svgbox{cursor:default}",
    DI + " .ias2d-di-handles{position:absolute;left:0;top:0;width:0;height:0}",
    DI + " .ias2d-di-h{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;display:block;cursor:ns-resize;outline:none}",
    DI + " .ias2d-di-h::after{content:'';position:absolute;left:8px;top:8px;width:14px;height:14px;border-radius:50%;background:var(--ias2d-accent);border:2px solid var(--ias2d-card);box-sizing:border-box}",
    DI + " .ias2d-di-h.is-empty::after{background:var(--ias2d-card);border:2px dashed var(--ias2d-accent)}",
    DI + " .ias2d-di-h.is-empty{opacity:0}",
    DI + " .ias2d-di-h:focus-visible{opacity:1}",
    DI + " .ias2d-di-h:focus-visible::before{content:'';position:absolute;inset:0;border-radius:50%;border:3px solid var(--ias2d-accent)}",
    DI + " .ias2d-di-legend{display:flex;gap:18px;flex-wrap:wrap;font-size:.92rem !important;margin:8px 0 0 !important;color:var(--ias2d-muted) !important}",
    DI + " .ias2d-di-legend span::before{content:'';display:inline-block;width:26px;height:0;vertical-align:middle;margin-right:6px;border-top:3px solid var(--ias2d-card-ink)}",
    DI + " .ias2d-di-legend .is-you::before{border-top:3px dashed var(--ias2d-accent)}",
    DI + ".ias2d-on .ias2d-di:not(.is-done) .ias2d-x-more{display:none}",
    noMotion(DI),
  ].join("\n");
  var CSS_GS = baseCSS(GS) + "\n" + [
    GS + " .ias2d-gs-ctl{margin:4px 0 0}",
    GS + " .ias2d-gs-range{display:block;width:100%;height:44px;margin:0;padding:0;accent-color:var(--ias2d-accent);background:transparent;cursor:pointer;touch-action:pan-y}",
    GS + " .ias2d-gs-scale{display:flex;justify-content:space-between;font-size:.88rem;color:var(--ias2d-muted);margin:-4px 0 0}",
    GS + " .ias2d-gs-lbl{font-weight:700}",
    GS + " .ias2d-gs-num{display:inline-flex;align-items:center;gap:4px;font-weight:700}",
    GS + " .ias2d-gs-box{width:7.5em;max-width:40vw;min-height:44px;margin:0;padding:6px 10px;border:2px solid var(--ias2d-line);border-radius:8px;background:transparent;color:inherit;font:700 1.05rem/1.2 var(--ias2d-body)}",
    GS + " .ias2d-gs-box:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:1px}",
    GS + " .ias2d-gs-box[disabled]," + GS + " .ias2d-gs-range[disabled]{opacity:.6;cursor:default}",
    GS + " .ias2d-gs-bars{display:grid;gap:10px;margin:18px 0 0}",
    GS + " .ias2d-gs-bar{display:grid;grid-template-columns:minmax(5.5em,auto) 1fr auto;align-items:center;gap:10px;min-width:0}",
    GS + " .ias2d-gs-bl{font-size:.95rem}",
    GS + " .ias2d-gs-track{position:relative;height:22px;border-radius:4px;background:var(--ias2d-line);overflow:hidden;min-width:0}",
    GS + " .ias2d-gs-fill{position:absolute;left:0;top:0;bottom:0;border-radius:4px;transition:width .9s cubic-bezier(.2,.7,.2,1)}",
    GS + " .is-you .ias2d-gs-fill{background:repeating-linear-gradient(135deg,var(--ias2d-accent) 0 6px,transparent 6px 9px),var(--ias2d-accent);opacity:.75}",
    GS + " .is-real .ias2d-gs-fill{background:var(--ias2d-card-ink)}",
    GS + " .ias2d-gs-bar b{font-variant-numeric:tabular-nums;white-space:nowrap}",
    GS + ".ias2d-on .ias2d-gs-static{display:none}",
    GS + ".ias2d-on .ias2d-gs:not(.is-done) .ias2d-x-more{display:none}",
    "@media (max-width:420px){" + GS + " .ias2d-gs-bar{grid-template-columns:1fr auto}" + GS + " .ias2d-gs-bl{grid-column:1/-1}}",
    noMotion(GS),
  ].join("\n");
  var CSS_QZ = baseCSS(QZ) + "\n" + [
    QZ + " .ias2d-qz-list{list-style:none;margin:0;padding:0;display:grid;gap:18px}",
    QZ + " .ias2d-qz-list>li{margin:0 !important}",
    QZ + " .ias2d-qz-n{display:block;font:700 .82rem/1.2 var(--ias2d-body);letter-spacing:.04em;color:var(--ias2d-muted);margin:0 0 4px}",
    QZ + " .ias2d-qz-ans{list-style:none;margin:0;padding:0;display:grid;gap:8px}",
    QZ + " .ias2d-qz-ans>li{margin:0 !important;padding:0}",
    QZ + ":not(.ias2d-on) .ias2d-qz-a{padding:4px 0}",
    QZ + ":not(.ias2d-on) .ias2d-qz-a.is-right{font-weight:700}",
    QZ + " .ias2d-qz-tag{color:var(--ias2d-ok);font-weight:700}",
    QZ + " .ias2d-qz-btn{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;margin:0;padding:10px 14px;border:2px solid var(--ias2d-line);border-radius:10px;background:transparent;color:inherit;font:500 1rem/1.35 var(--ias2d-body);text-align:left;text-transform:none;letter-spacing:0;box-shadow:none;cursor:pointer;transition:border-color .15s,background-color .15s}",
    QZ + " .ias2d-qz-btn:hover:not([aria-disabled]){border-color:var(--ias2d-accent)}",
    QZ + " .ias2d-qz-btn:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:2px}",
    QZ + " .ias2d-qz-btn[aria-disabled]{cursor:default}",
    QZ + " .ias2d-qz-ico{flex:none;width:24px;height:24px;border-radius:50%;border:2px solid var(--ias2d-line);display:inline-flex;align-items:center;justify-content:center;font:700 14px/1 var(--ias2d-body)}",
    QZ + " .ias2d-qz-btn.is-answer{border-color:var(--ias2d-ok);background:var(--ias2d-okbg)}",
    QZ + " .ias2d-qz-btn.is-answer .ias2d-qz-ico{background:var(--ias2d-ok);border-color:var(--ias2d-ok);color:#fff}",
    QZ + " .ias2d-qz-btn.is-answer .ias2d-qz-ico::before{content:'\\2713'}",
    QZ + " .ias2d-qz-btn.is-wrong{border-color:var(--ias2d-bad);background:var(--ias2d-badbg)}",
    QZ + " .ias2d-qz-btn.is-wrong .ias2d-qz-ico{background:var(--ias2d-bad);border-color:var(--ias2d-bad);color:#fff}",
    QZ + " .ias2d-qz-btn.is-wrong .ias2d-qz-ico::before{content:'\\2715'}",
    ".ias-dark " + QZ + " .ias2d-qz-btn.is-answer .ias2d-qz-ico,.ias-dark " + QZ + " .ias2d-qz-btn.is-wrong .ias2d-qz-ico{color:#111}",
    QZ + " .ias2d-xcard .ias2d-qz-fb.is-ok{color:var(--ias2d-ok) !important}",
    QZ + " .ias2d-xcard .ias2d-qz-fb.is-bad{color:var(--ias2d-bad) !important}",
    QZ + ".ias2d-on .ias2d-qz-item:not(.is-done) .ias2d-x-more{display:none}",
    QZ + " .ias2d-qz-end{margin:18px 0 0;text-align:center}",
    QZ + " .ias2d-qz-end .ias2d-x-row{justify-content:center}",
    QZ + " .ias2d-xcard.ias2d-qz-end .ias2d-qz-score{font:700 clamp(1.2rem,3vw,1.6rem)/1.3 var(--ias2d-head) !important;margin:0 !important}",
    noMotion(QZ),
  ].join("\n");

  /* ═══════════════════════ register ═══════════════════════ */
  var DEFS = [
    {
      name: "drawIt", file: FILE, label: "You draw it", listName: "You draw it",
      add: { id: "drawit", label: "You draw it", group: "play", desc: "Readers draw their guess of a line chart, then see the real line.", icon: '<path d="M3 20h18"/><path d="M4 16l4-5 3 3"/><path d="M11 14l3-4 3 2 3-5" stroke-dasharray="2 2.5"/>' },
      newData: function () {
        return {
          question: "[Your question, e.g. How did the average monthly rent change after 2019? Draw the rest of the line.]",
          points: [
            { label: "2014", value: 1180 }, { label: "2015", value: 1215 }, { label: "2016", value: 1250 }, { label: "2017", value: 1290 },
            { label: "2018", value: 1330 }, { label: "2019", value: 1365 }, { label: "2020", value: 1390 }, { label: "2021", value: 1470 },
            { label: "2022", value: 1620 }, { label: "2023", value: 1700 }, { label: "2024", value: 1745 },
          ],
          known: 6, prefix: "$", suffix: "",
          answer: "[What happened: e.g. Rents rose slowly for years, then jumped after 2020, faster than most readers guess.]",
          source: "[Source: name of the data source]",
        };
      },
      summary: function (d) {
        var c = diConf(d);
        if (!c.ok) return "A “You draw it” line chart: add at least 3 points.";
        return "A line chart with " + c.n + " points; readers see the first " + c.known + ", draw the other " + (c.n - c.known) + ", then press “Show me” to see the real line.";
      },
      fields: [
        { k: "question", label: "Question (above the chart)", type: "textarea" },
        { k: "known", label: "How many points readers see before they draw", type: "number" },
        { k: "prefix", label: "Before each number (e.g. $)" },
        { k: "suffix", label: "After each number (e.g. %)" },
        { k: "answer", label: "Explanation (shown after “Show me”)", type: "textarea" },
        { k: "source", label: "Source line" },
        { k: "sourceUrl", label: "Source link (optional)" },
        { k: "yMax", label: "Top of the chart (optional number)", type: "number" },
      ],
      rows: { k: "points", label: "Points on the line, in order", add: "Add point", cols: [{ k: "label", label: "Label (e.g. year)" }, { k: "value", label: "Number", type: "number" }] },
      render: diRender, init: diInit, css: CSS_DI,
    },
    {
      name: "guess", file: FILE, label: "Guess the number", listName: "Guess the number",
      add: { id: "guess", label: "Guess the number", group: "play", desc: "Readers guess a number with a slider, then see the answer.", icon: '<path d="M3 15h18"/><circle cx="14" cy="15" r="3"/><path d="M9.5 6.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.4"/>' },
      newData: function () {
        return {
          question: "[Your question, e.g. What share of the state's bridges are rated in poor condition?]",
          min: 0, max: 50, step: 1, answer: 12, prefix: "", suffix: "%",
          explain: "[Explain the answer: e.g. About 1 in 8 bridges is rated poor, most of them built before 1970.]",
          source: "[Source: name of the data source]",
        };
      },
      summary: function (d) {
        var c = gsConf(d);
        return "Readers guess a number between " + fmtV(c, c.min) + " and " + fmtV(c, c.max) + ", then press “Reveal” to see the answer" + (c.answer != null ? " (" + fmtV(c, c.answer) + ")" : " (add the answer)") + ".";
      },
      fields: [
        { k: "question", label: "Question", type: "textarea" },
        { k: "min", label: "Lowest guess", type: "number" },
        { k: "max", label: "Highest guess", type: "number" },
        { k: "step", label: "Step (e.g. 1 or 0.5)", type: "number" },
        { k: "answer", label: "The right answer (a number)", type: "number" },
        { k: "prefix", label: "Before the number (e.g. $)" },
        { k: "suffix", label: "After the number (e.g. %)" },
        { k: "explain", label: "Explanation (shown after “Reveal”)", type: "textarea" },
        { k: "source", label: "Source line" },
        { k: "sourceUrl", label: "Source link (optional)" },
      ],
      render: gsRender, init: gsInit, css: CSS_GS,
    },
    {
      name: "quiz", file: FILE, label: "Quiz", listName: "Quiz",
      add: { id: "quiz", label: "Quiz", group: "play", desc: "Multiple-choice questions with instant answers and a score.", icon: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.4V14"/><path d="M12 17.2v.3"/>' },
      newData: function () {
        return {
          questions: [
            { q: "[Question 1, e.g. In what year did the city open its first public library?]", answers: "[Wrong answer]\n*[Right answer]\n[Another wrong answer]", explain: "[One sentence that explains the right answer.]" },
            { q: "[Question 2]", answers: "*[Right answer]\n[Wrong answer]\n[Another wrong answer]", explain: "[One sentence that explains the right answer.]" },
            { q: "[Question 3]", answers: "[Wrong answer]\n[Another wrong answer]\n*[Right answer]", explain: "[One sentence that explains the right answer.]" },
          ],
        };
      },
      summary: function (d) {
        var n = arr(d && d.questions).length;
        return n + " multiple-choice question" + (n === 1 ? "" : "s") + "; readers get the answer right away and a score at the end.";
      },
      fields: [],
      rows: { k: "questions", label: "Questions", add: "Add question", cols: [
        { k: "q", label: "Question" },
        { k: "answers", label: "Answers, one per line; put * before the right one", type: "textarea" },
        { k: "explain", label: "Explanation (after answering)", type: "textarea" },
      ] },
      render: qzRender, init: qzInit, css: CSS_QZ,
    },
  ];
  DEFS.forEach(function (def) {
    if (typeof W.IAS2D_REGISTER === "function") W.IAS2D_REGISTER(def);
    else (W.IAS2D_QUEUE = W.IAS2D_QUEUE || []).push(def);
  });
})();
