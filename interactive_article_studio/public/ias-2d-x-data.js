/* ias-2d-x-data.js — plug-in interactive blocks (see IAS2D_REGISTER in ias-2d-blocks.js). Plain JavaScript.
 *
 * Data blocks (Add menu group "Charts, maps and data"):
 *   table   "Data table"       readers sort, search, see 10 rows + "Show all N"; phones: one card per row
 *   lookup  "Find your place"  search box with suggestions over a pasted table → a card with a sentence,
 *                              the row's figures and a comparison with the average of all rows
 *   calc    "Calculator"       sliders / number boxes + a formula ({1} + {2} * 3) → a live result sentence
 *   units   "Dot groups"       N dots that regroup into labelled groups as readers scroll (pinned, like scrolly)
 *   fit     "Where do you fit?" readers enter their number → histogram with a "You" marker + their percentile
 *   compare "Compare places"   readers pick 2–3 places (+ a column) → bars side by side with the average
 *
 * Shared, no libraries: a CSV/TSV parser (quotes, tabs, commas, semicolons, decimal commas, $ % and
 * thousands separators) and a SAFE formula parser (tokenizer + recursive descent; never eval/Function).
 * Words readers see are written at render time (H.langT) into data-t-* attributes; init reads them.
 * Node: module.exports = {parseCSV, parseNum, table, compileFormula, parseGroups} for unit tests.
 */
(function () {
  "use strict";
  var FILE = "ias-2d-x-data.js";

  /* ═══════════════════════ shared helpers ═══════════════════════ */
  function str(v) { return String(v == null ? "" : v); }
  function escA(s) {
    return str(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  // the studio's data cleaner may turn & < > into entities inside data strings: read them back as text
  function decodeEnt(t) {
    return str(t).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&amp;/g, "&");
  }
  function norm(s) {
    s = str(s).toLowerCase();
    try { s = s.normalize("NFKD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    return s.replace(/\s+/g, " ").trim();
  }
  // column key for templates: "[Homes flooded (%)]" and {Homes flooded} → "homesflooded"
  function keyOf(s) { return norm(str(s).replace(/\([^)]*\)/g, "")).replace(/[^a-z0-9À-￿]/g, ""); }
  function articleLocale() {
    try { var L = window.IAS && window.IAS.articleLang; if (L && L.locale) return L.locale() || ""; } catch (e) {}
    return "";
  }
  function fmtAbs(v, dec, loc) {
    try { return Math.abs(v).toLocaleString(loc || "en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }); } catch (e) { return Math.abs(v).toFixed(dec); }
  }
  // value → "−$1,234.5%" with a column/result format {pre, suf, dec}
  function fmtVal(v, f, loc) {
    if (v == null || !isFinite(v)) return "–";
    f = f || {};
    var dec = f.dec == null ? (Math.round(v) === v ? 0 : 2) : f.dec;
    var t = fmtAbs(v, dec, loc);
    if (Number(t.replace(/[^\d]/g, "")) === 0) v = 0; // no "−0"
    return (v < 0 ? "−" : "") + (f.pre || "") + t + (f.suf || "");
  }
  function clampN(v, a, b) { return v < a ? a : v > b ? b : v; }
  function numOr(v, d) {
    if (v === "" || v == null) return d;
    var n = typeof v === "number" ? v : parseNum(v);
    if (n && typeof n === "object") n = n.v;
    return typeof n === "number" && isFinite(n) ? n : d;
  }

  /* ── numbers in cells: "$1,234", "12.5%", "1.234,5", "(300)", "−4", "1 234" ── */
  var MISSING = /^(|-|–|—|n\/?a|na|\.\.|\?|x)$/i;
  function parseNum(s, dcHint) {
    s = str(s).replace(/[   \s]/g, "");
    if (!s || s.length > 40) return null;
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^[\-−–]/.test(s)) { neg = true; s = s.slice(1); } else if (s.charAt(0) === "+") s = s.slice(1);
    var m = /^((?:[A-Z]{1,3})?[$€£¥₹]|[$€£¥₹])?([\-−]?)([\d.,'’]+)(%|‰|[$€£¥₹]|pp|pts?|k|K|M|bn|B)?$/.exec(s);
    if (!m || !/^\d|^[.,]\d/.test(m[3])) return null;
    if (m[2]) { if (neg) return null; neg = true; }
    var b = m[3].replace(/['’]/g, ""), dc = false, dot = b.indexOf(".") >= 0, com = b.indexOf(",") >= 0;
    if (dot && com) {
      var dChar = b.lastIndexOf(",") > b.lastIndexOf(".") ? "," : ".", oChar = dChar === "," ? "." : ",";
      if (b.split(dChar).length > 2) return null;
      var intPart = b.slice(0, b.lastIndexOf(dChar));
      if (!new RegExp("^\\d{1,3}(\\" + oChar + "\\d{3})*$").test(intPart)) return null;
      dc = dChar === ",";
      b = b.split(oChar).join("").replace(",", ".");
    } else if (com) {
      if (/^\d{1,3}(,\d{3})+$/.test(b) && !(dcHint && b.split(",").length === 2)) b = b.replace(/,/g, "");
      else if (/^\d*,\d+$/.test(b)) { dc = true; b = b.replace(",", "."); }
      else return null;
    } else if (dot) {
      if (/^\d{1,3}(\.\d{3})+$/.test(b) && (b.split(".").length > 2 || dcHint)) b = b.replace(/\./g, "");
      else if (!/^\d*\.\d+$/.test(b)) return null;
    }
    var v = Number(b);
    if (!isFinite(v)) return null;
    var dm = /\.(\d+)$/.exec(b);
    return { v: neg ? -v : v, pre: m[1] || "", suf: m[4] || "", dec: dm ? Math.min(4, dm[1].length) : 0, dc: dc };
  }

  /* ── CSV / TSV: first line = headings ── */
  function delimOf(line) {
    var c = { "\t": 0, ";": 0, ",": 0, "|": 0 }, q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') q = !q;
      else if (!q && c[ch] != null) c[ch]++;
    }
    if (c["\t"]) return "\t";
    if (c[";"] > c[","]) return ";";
    if (c[","]) return ",";
    if (c["|"]) return "|";
    return "\t";
  }
  function parseCSV(text) {
    text = decodeEnt(text).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    if (text.length > 400000) text = text.slice(0, 400000);
    var lines = text.split("\n"), first = "";
    for (var li = 0; li < lines.length; li++) if (lines[li].trim()) { first = lines[li]; break; }
    var D = delimOf(first);
    var rows = [], row = [], cell = "", q = false, started = false;
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      if (q) {
        if (c === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
        continue;
      }
      if (c === '"' && !started) { q = true; started = true; cell = ""; continue; }
      if (c === D) { row.push(cell); cell = ""; started = false; continue; }
      if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; started = false; continue; }
      if (c !== " " || started) { started = started || c !== " "; cell += c; }
    }
    row.push(cell); rows.push(row);
    rows = rows.map(function (r) { return r.map(function (x) { return x.replace(/\s+/g, " ").trim(); }); })
      .filter(function (r) { return r.some(function (x) { return x !== ""; }); });
    if (rows.length > 2000) rows = rows.slice(0, 2001);
    var head = rows.shift() || [];
    var w = head.length;
    rows.forEach(function (r) { if (r.length > w) w = r.length; });
    w = Math.min(w, 30);
    while (head.length < w) head.push("");
    head = head.slice(0, w);
    rows = rows.map(function (r) { r = r.slice(0, w); while (r.length < w) r.push(""); return r; });
    return { head: head, rows: rows, delim: D };
  }

  // parsed table with numeric columns: {head, cols:[{num, pre, suf, dec, avg, min, max, n}], rows:[[{t, v}]], dc}
  function table(text) {
    var p = parseCSV(text), dc = false;
    p.rows.forEach(function (r) { r.forEach(function (x) { var n = parseNum(x); if (n && n.dc) dc = true; }); });
    var cols = p.head.map(function (h, ci) {
      var num = 0, bad = 0, pre = "", suf = "", dec = 0, sum = 0, mn = Infinity, mx = -Infinity, years = 0, zeros = 0;
      p.rows.forEach(function (r) {
        var x = r[ci];
        if (MISSING.test(x)) return;
        var n = parseNum(x, dc);
        if (!n) { bad++; return; }
        num++;
        if (/^(1[5-9]|20|21)\d\d$/.test(x)) years++;
        if (/^0\d+$/.test(x)) zeros++;
        if (!pre && n.pre) pre = n.pre;
        if (!suf && n.suf) suf = n.suf;
        if (n.dec > dec) dec = n.dec;
        sum += n.v; if (n.v < mn) mn = n.v; if (n.v > mx) mx = n.v;
      });
      var isNum = num > 0 && !bad;
      if (isNum && !pre && !suf) { // "(%)" or "($)" in the heading
        var hm = /\((%|\$|€|£|¥)\)|(%)\s*$/.exec(h);
        if (hm) { var u = hm[1] || hm[2]; if (u === "%") suf = "%"; else pre = u; }
      }
      // years (2024) and codes (02134) are shown as written: no "2,024"; they still sort as numbers
      var keep = isNum && (years === num || zeros > 0);
      return { num: isNum, keep: keep, pre: pre, suf: suf, dec: Math.min(dec, 3), n: num, avg: num ? sum / num : null, min: num ? mn : 0, max: num ? mx : 0 };
    });
    var rows = p.rows.map(function (r) {
      return r.map(function (x, ci) {
        if (!cols[ci].num || MISSING.test(x)) return { t: x, v: null };
        var n = parseNum(x, dc);
        return { t: x, v: n ? n.v : null };
      });
    });
    return { head: p.head, cols: cols, rows: rows, dc: dc };
  }
  function tableLocale(d, tb) { return (d && d.locale && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(d.locale) ? d.locale : "") || articleLocale() || (tb && tb.dc ? "de-DE" : "en-US"); }

  /* ── SAFE formula: numbers, {1}…{30}, + - * / ( ), × ÷ − as aliases. No eval, no Function. ── */
  function compileFormula(src, nInputs) {
    var s = str(src), toks = [], i = 0;
    var fail = function (msg) { return { ok: false, error: msg, run: function () { return NaN; }, vars: [] }; };
    if (s.length > 500) return fail("The formula is too long.");
    while (i < s.length) {
      var c = s.charAt(i), rest = s.slice(i), m;
      if (/\s/.test(c)) { i++; continue; }
      if ((m = /^(\d+(?:\.\d*)?|\.\d+)/.exec(rest))) { toks.push({ t: "n", v: parseFloat(m[1]) }); i += m[1].length; continue; }
      if (c === "{") {
        m = /^\{\s*(\d{1,2})\s*\}/.exec(rest);
        if (!m) return fail("Write inputs as {1}, {2}… (problem at character " + (i + 1) + ").");
        var k = +m[1];
        if (k < 1 || (nInputs != null && k > nInputs)) return fail("{" + k + "} is not one of the inputs (there " + (nInputs === 1 ? "is 1" : "are " + nInputs) + ").");
        toks.push({ t: "v", k: k }); i += m[0].length; continue;
      }
      if ("+-*/()".indexOf(c) >= 0) { toks.push({ t: c }); i++; continue; }
      if (c === "×") { toks.push({ t: "*" }); i++; continue; }
      if (c === "÷") { toks.push({ t: "/" }); i++; continue; }
      if (c === "−" || c === "–") { toks.push({ t: "-" }); i++; continue; }
      return fail("The formula can only use numbers, {1} {2}…, + − * / and brackets (“" + c + "” at character " + (i + 1) + ").");
    }
    if (!toks.length) return fail("The formula is empty.");
    if (toks.length > 300) return fail("The formula is too long.");
    var pos = 0, depth = 0, vars = [];
    function peek() { return toks[pos] && toks[pos].t; }
    function expr() {
      var a = term();
      while (peek() === "+" || peek() === "-") { var op = toks[pos++].t; a = [op, a, term()]; }
      return a;
    }
    function term() {
      var a = unary();
      while (peek() === "*" || peek() === "/") { var op = toks[pos++].t; a = [op, a, unary()]; }
      return a;
    }
    function unary() {
      if (peek() === "-") { pos++; return ["neg", unary()]; }
      if (peek() === "+") { pos++; return unary(); }
      return primary();
    }
    function primary() {
      var t = toks[pos];
      if (!t) throw new Error("The formula ends too early.");
      if (t.t === "n") { pos++; return ["n", t.v]; }
      if (t.t === "v") { pos++; if (vars.indexOf(t.k) < 0) vars.push(t.k); return ["v", t.k]; }
      if (t.t === "(") {
        if (++depth > 40) throw new Error("Too many brackets.");
        pos++;
        var e = expr();
        if (peek() !== ")") throw new Error("A bracket is not closed.");
        pos++; depth--;
        return e;
      }
      throw new Error("Unexpected “" + t.t + "” in the formula.");
    }
    var ast;
    try {
      ast = expr();
      if (pos < toks.length) throw new Error(toks[pos].t === ")" ? "There is a “)” without “(”." : "Something is missing between two parts of the formula (use * to multiply).");
    } catch (e) { return fail(e.message); }
    function ev(n, vals) {
      switch (n[0]) {
        case "n": return n[1];
        case "v": var x = Number(vals[n[1] - 1]); return isFinite(x) ? x : NaN;
        case "neg": return -ev(n[1], vals);
        case "+": return ev(n[1], vals) + ev(n[2], vals);
        case "-": return ev(n[1], vals) - ev(n[2], vals);
        case "*": return ev(n[1], vals) * ev(n[2], vals);
        case "/": var dv = ev(n[2], vals); return dv === 0 ? NaN : ev(n[1], vals) / dv;
      }
      return NaN;
    }
    return { ok: true, error: "", vars: vars, run: function (vals) { var r = ev(ast, vals || []); return isFinite(r) ? r : NaN; } };
  }

  /* ── dot groups: "Label: count" per line ── */
  function parseGroups(text) {
    var out = [], bad = [];
    decodeEnt(text).replace(/\r/g, "").split("\n").forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^(.*?)\s*[:=\t]\s*([^:=\t]+)$/.exec(line), n = m ? parseNum(m[2]) : null;
      if (!m || !n || !m[1]) { bad.push(line); return; }
      out.push({ label: m[1], count: Math.max(0, Math.round(n.v)) });
    });
    return { groups: out, bad: bad, sum: out.reduce(function (a, g) { return a + g.count; }, 0) };
  }

  function sourceHTML(d, H) {
    var s = H.plain(d.source);
    if (!s) return "";
    var t = /^(source|sources|data|quelle|fuente|fonte|source\s*:)\b/i.test(s) ? s : H.langT("Source: ") + s;
    var u = H.safeUrl(d.link);
    return '<p class="ias2d-dx-src" data-anim="none">' + (u && /^https?:/i.test(u) ? '<a href="' + H.esc(u) + '" target="_blank" rel="noopener">' + H.esc(t) + "</a>" : H.esc(t)) + "</p>";
  }
  function tAttrs(H, words) {
    return Object.keys(words).map(function (k) { return " data-t-" + k + '="' + H.esc(H.langT(words[k])) + '"'; }).join("");
  }
  function T(el, k, def) { var v = el && el.getAttribute("data-t-" + k); return v || def; }
  function register(def) {
    if (typeof window === "undefined") return;
    if (window.IAS2D_REGISTER) window.IAS2D_REGISTER(def);
    else (window.IAS2D_QUEUE = window.IAS2D_QUEUE || []).push(def);
  }
  var SVG = function (d) { return d; };

  /* ═══════════════════════ 1. table — "Data table" ═══════════════════════ */
  var TABLE_CSS =
    ".ias2d-table .ias2d-wrap{max-width:1000px}" +
    ".ias2d-dt{color:var(--ias2d-ink);font-family:var(--ias2d-body)}" +
    ".ias2d-dt-tools{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 14px;margin:0 0 12px}" +
    ".ias2d-dt-find{display:flex;flex-direction:column;gap:4px;flex:1 1 220px;max-width:360px;font-size:.9rem;color:var(--ias2d-muted)}" +
    ".ias2d-dt-find input,.ias2d-lk-in,.ias2d-calc-num input{font:inherit;font-size:1rem;color:var(--ias2d-card-ink);background:var(--ias2d-card);border:1px solid var(--ias2d-line);border-radius:8px;padding:9px 12px;min-height:44px;width:100%;min-width:0}" +
    ".ias2d-dt-status{margin:0!important;font-size:.88rem;color:var(--ias2d-muted)}" +
    ".ias2d-dt-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border-top:2px solid var(--ias2d-ink)}" +
    ".ias2d-dt table{width:100%;border-collapse:collapse;font-size:.98rem;line-height:1.35;font-variant-numeric:tabular-nums;color:inherit;margin:0;background:transparent}" +
    ".ias2d-dt th,.ias2d-dt td{padding:9px 10px;border:0;border-bottom:1px solid var(--ias2d-line);text-align:left;vertical-align:top;color:inherit;background:transparent}" +
    ".ias2d-dt thead th{font-size:.82rem;font-weight:700;letter-spacing:.02em;color:var(--ias2d-muted);vertical-align:bottom;white-space:nowrap}" +
    ".ias2d-dt tbody th{font-weight:600}" +
    ".ias2d-dt .is-num{text-align:right}" +
    ".ias2d-dt tr.is-hl th,.ias2d-dt tr.is-hl td{background:color-mix(in srgb,var(--ias2d-accent) 14%,transparent);font-weight:700}" +
    ".ias2d-dt tr.is-hl th{box-shadow:inset 3px 0 0 var(--ias2d-accent)}" +
    ".ias2d-dt-sort{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:4px;min-height:32px;font:inherit;color:inherit;border-radius:4px}" +
    ".ias2d-dt .is-num .ias2d-dt-sort{flex-direction:row-reverse}" +
    ".ias2d-dt-sort:hover{color:var(--ias2d-ink)}" +
    ".ias2d-dt-sort:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:2px}" +
    ".ias2d-dt-ar{display:inline-block;width:.8em;text-align:center;opacity:.45}" +
    ".ias2d-dt th[aria-sort=ascending] .ias2d-dt-ar,.ias2d-dt th[aria-sort=descending] .ias2d-dt-ar{opacity:1;color:var(--ias2d-accent)}" +
    ".ias2d-dt tr[hidden]{display:none!important}" +
    ".ias2d-dt-more{font:inherit;font-size:.95rem;font-weight:600;margin:12px 0 0;padding:9px 16px;min-height:44px;border-radius:999px;border:1px solid var(--ias2d-line);background:var(--ias2d-card);color:var(--ias2d-card-ink)}" +
    ".ias2d-dt-more:hover{border-color:var(--ias2d-accent)}" +
    ".ias2d-dx-src{margin:12px 0 0!important;font-size:.85rem!important;line-height:1.4;color:var(--ias2d-muted)!important}" +
    ".ias2d-dx-src a{color:inherit;text-decoration:underline}" +
    /* phones: each row becomes a small card; the headings stay as sort buttons */
    "@media (max-width:600px){" +
    ".ias2d-dt-scroll{overflow:visible;border-top:0}" +
    ".ias2d-dt table,.ias2d-dt thead,.ias2d-dt tbody,.ias2d-dt tr,.ias2d-dt th,.ias2d-dt td{display:block;width:auto}" +
    ".ias2d-dt thead tr{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}" +
    ".ias2d-dt thead th{border:1px solid var(--ias2d-line);border-radius:999px;padding:2px 10px;white-space:normal;text-align:left!important}" +
    ".ias2d-dt .is-num .ias2d-dt-sort{flex-direction:row}" +
    ".ias2d-dt tbody tr{border:1px solid var(--ias2d-line);border-radius:10px;padding:10px 12px;margin:0 0 10px;background:var(--ias2d-card);color:var(--ias2d-card-ink)}" +
    ".ias2d-dt tbody th{border:0;padding:0 0 4px;font-size:1.02rem;background:transparent!important;box-shadow:none!important}" +
    ".ias2d-dt tbody td{display:flex;justify-content:space-between;align-items:baseline;gap:12px;border:0;padding:3px 0;text-align:right;background:transparent!important;overflow-wrap:anywhere}" +
    ".ias2d-dt tbody td::before{content:attr(data-label);text-align:left;font-weight:400;font-size:.88rem;opacity:.75}" +
    ".ias2d-dt tr.is-hl{border:2px solid var(--ias2d-accent)!important}" +
    "}";

  function tableHTML(tb, d, H, p, opts) {
    var loc = tableLocale(d, tb), hl = norm(H.plain(d.highlight));
    opts = opts || {};
    var cap = opts.caption ? "<caption class=\"ias2d-sr\">" + H.esc(opts.caption) + "</caption>" : "";
    var head = "<thead><tr>" + tb.head.map(function (h, ci) {
      var c = tb.cols[ci];
      return '<th scope="col"' + (c.num && ci ? ' class="is-num" data-num="1"' : "") +
        (opts.stats && c.num && !c.keep ? ' data-avg="' + c.avg + '" data-avgt="' + H.esc(fmtVal(c.avg, { pre: c.pre, suf: c.suf, dec: c.dec }, loc)) + '" data-min="' + c.min + '" data-max="' + c.max + '"' : "") +
        ">" + H.esc(h) + "</th>";
    }).join("") + "</tr></thead>";
    var body = "<tbody>" + tb.rows.map(function (r, ri) {
      var isHl = hl && norm(r[0].t) === hl;
      return "<tr" + (isHl ? ' class="is-hl"' : "") + ' data-i="' + ri + '">' + r.map(function (cell, ci) {
        var c = tb.cols[ci], txt = c.num && !c.keep && cell.v != null ? fmtVal(cell.v, c, loc) : cell.t;
        if (ci === 0) return '<th scope="row"' + (c.num && cell.v != null ? ' data-v="' + cell.v + '"' : "") + ">" + H.esc(txt) + "</th>";
        return "<td" + (c.num ? ' class="is-num"' : "") + (cell.v != null ? ' data-v="' + cell.v + '"' : "") + ' data-label="' + H.esc(tb.head[ci]) + '">' + H.esc(txt) + "</td>";
      }).join("") + "</tr>";
    }).join("") + "</tbody>";
    return '<div class="ias2d-dt-scroll"><table>' + cap + head + body + "</table></div>";
  }

  function initTable(b, R) {
    var box = R.q(b.el, ".ias2d-dt");
    if (!box) return;
    var t = R.q(box, "table"), tb = t && t.tBodies[0];
    if (!tb) return;
    var rows = R.qa(tb, "tr"), ths = R.qa(t, "thead th"), N = rows.length, LIMIT = 10;
    var uid = b.el.getAttribute("data-uid") || "ias2d-x-";
    var state = { col: -1, dir: 0, q: "", all: false };
    rows.forEach(function (r, i) { r.__t = norm(r.textContent); r.__i = i; });
    // search + status
    var tools = R.mk("div", "ias2d-dt-tools");
    var lab = R.mk("label", "ias2d-dt-find");
    var ls = R.mk("span");
    ls.textContent = T(box, "search", "Search");
    var inp = R.mk("input", "", { type: "search", id: uid + "dt-q", autocomplete: "off", spellcheck: "false" });
    lab.appendChild(ls); lab.appendChild(inp);
    var status = R.mk("p", "ias2d-dt-status", { "aria-live": "polite", id: uid + "dt-s" });
    inp.setAttribute("aria-describedby", status.id);
    if (N > 5) tools.appendChild(lab);
    tools.appendChild(status);
    box.insertBefore(tools, box.firstChild);
    var more = R.mk("button", "ias2d-dt-more", { type: "button", "aria-expanded": "false" });
    if (N > LIMIT) R.q(box, ".ias2d-dt-scroll").insertAdjacentElement("afterend", more);
    // headings → sort buttons
    ths.forEach(function (th, ci) {
      var bt = R.mk("button", "ias2d-dt-sort", { type: "button" });
      var tx = R.mk("span");
      tx.textContent = th.textContent;
      var ar = R.mk("span", "ias2d-dt-ar", { "aria-hidden": "true" });
      ar.textContent = "↕";
      bt.appendChild(tx); bt.appendChild(ar);
      bt.setAttribute("aria-label", T(box, "sort", "Sort by") + " " + th.textContent);
      th.textContent = "";
      th.appendChild(bt);
      th.setAttribute("aria-sort", "none");
      bt.addEventListener("click", function () {
        var num = th.getAttribute("data-num") === "1" || (ci === 0 && rows[0] && rows[0].children[0].hasAttribute("data-v"));
        if (state.col === ci) state.dir = -state.dir;
        else { state.col = ci; state.dir = num ? -1 : 1; }
        apply(true);
      });
    });
    function cellVal(r, ci) {
      var c = r.children[ci];
      if (!c) return null;
      var v = c.getAttribute("data-v");
      return v != null && v !== "" ? { n: Number(v) } : { s: c.textContent.trim() };
    }
    var cmpT = function (a, b2) { try { return a.localeCompare(b2, undefined, { numeric: true, sensitivity: "base" }); } catch (e) { return a < b2 ? -1 : a > b2 ? 1 : 0; } };
    function apply(announce) {
      var list = rows.slice();
      if (state.col >= 0) {
        var ci = state.col, dir = state.dir;
        list.sort(function (a, c) {
          var x = cellVal(a, ci), y = cellVal(c, ci), r;
          if (x && y && x.n != null && y.n != null) r = (x.n - y.n) * dir;
          else if (x && x.n != null) r = -1; // numbers before blanks
          else if (y && y.n != null) r = 1;
          else r = cmpT(x ? x.s : "", y ? y.s : "") * dir;
          return r || a.__i - c.__i;
        });
        ths.forEach(function (th, k) { th.setAttribute("aria-sort", k === ci ? (dir > 0 ? "ascending" : "descending") : "none"); var ar = R.q(th, ".ias2d-dt-ar"); if (ar) ar.textContent = k === ci ? (dir > 0 ? "↑" : "↓") : "↕"; });
      }
      var qn = norm(state.q), shown = 0, matches = 0;
      list.forEach(function (r) {
        tb.appendChild(r);
        var m = !qn || r.__t.indexOf(qn) >= 0;
        if (m) matches++;
        var vis = m && (state.all || matches <= LIMIT || r.classList.contains("is-hl"));
        r.hidden = !vis;
        if (vis) shown++;
      });
      var showAll = T(box, "showall", "Show all"), fewer = T(box, "fewer", "Show fewer");
      more.hidden = matches <= LIMIT;
      more.textContent = state.all ? fewer : showAll + " " + matches;
      more.setAttribute("aria-expanded", state.all ? "true" : "false");
      var msg;
      if (qn && !matches) msg = T(box, "nomatch", "No match");
      else if (shown < N) msg = T(box, "showing", "Showing") + " " + shown + " " + T(box, "of", "of") + " " + (qn ? matches : N);
      else msg = qn ? T(box, "showing", "Showing") + " " + shown + " " + T(box, "of", "of") + " " + N : "";
      if (announce || status.textContent !== msg) status.textContent = msg;
    }
    var deb = 0;
    inp.addEventListener("input", function () { clearTimeout(deb); deb = setTimeout(function () { state.q = inp.value; apply(true); }, 120); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Escape" && inp.value) { inp.value = ""; state.q = ""; apply(true); } });
    more.addEventListener("click", function () {
      state.all = !state.all;
      apply(true);
      if (!state.all) { var r = t.getBoundingClientRect(); if (r.top < 0) R.scrollToEl(t, false); }
    });
    apply(false);
    status.textContent = N > LIMIT ? T(box, "showing", "Showing") + " " + LIMIT + " " + T(box, "of", "of") + " " + N : "";
  }

  register({
    name: "table",
    file: FILE,
    label: "Data table",
    listName: "Data table",
    add: {
      id: "table", label: "Data table", group: "data", desc: "Paste a spreadsheet; readers sort, search and see all rows.",
      icon: SVG('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 9v11M15 9v11"/>'),
    },
    newData: function () {
      var towns = ["Riverton", "Oak Hill", "Millbrook", "Fairview", "Lakeside", "Cedar Falls", "Brookside", "Westfield", "Pine Ridge", "Hillcrest", "Maple Grove", "Stonebridge"];
      var pop = [48200, 31950, 27400, 22180, 19870, 15320, 12950, 11240, 9480, 8120, 6730, 5210];
      var rent = [1240, 1115, 990, 1305, 1180, 925, 1010, 1420, 870, 960, 1050, 890];
      var ch = [12.5, 8.1, -2.4, 15.9, 6.3, 3.0, 9.7, 18.2, -0.8, 4.4, 7.6, 1.9];
      var lines = ["[Town]\t[Population]\t[Median rent]\t[Change since 2020]"];
      towns.forEach(function (t, i) { lines.push("[" + t + "]\t" + pop[i].toLocaleString("en-US") + "\t$" + rent[i].toLocaleString("en-US") + "\t" + ch[i].toFixed(1) + "%"); });
      return { csv: lines.join("\n"), source: "Source: [where the data comes from]", highlight: "" };
    },
    summary: function (d) {
      var tb = table(d.csv);
      if (!tb.head.length || !tb.rows.length) return "A table readers can sort and search. Paste your spreadsheet (first line = headings).";
      return "A table of " + tb.rows.length + " row" + (tb.rows.length === 1 ? "" : "s") + " × " + tb.head.length + " column" + (tb.head.length === 1 ? "" : "s") + "; readers sort any column, search, and see 10 rows with “Show all”.";
    },
    fields: [
      { k: "csv", label: "Table (paste from a spreadsheet; first line = headings)", type: "textarea" },
      { k: "highlight", label: "Highlight one row (its first cell, optional)" },
      { k: "source", label: "Source line" },
      { k: "link", label: "Source link (optional)" },
    ],
    render: function (d, p, section, H) {
      var tb = table(d.csv);
      if (!tb.head.length) return '<p class="ias2d-dx-empty">' + H.esc(H.langT("[Paste your table here]")) + "</p>";
      return '<div class="ias2d-dt"' + tAttrs(H, { search: "Search", showall: "Show all", fewer: "Show fewer", nomatch: "No match", showing: "Showing", of: "of", sort: "Sort by" }) + ">" +
        tableHTML(tb, d, H, p, { caption: H.plain(section.title || "") }) + sourceHTML(d, H) + "</div>";
    },
    init: initTable,
    css: TABLE_CSS,
  });

  /* ═══════════════════════ 2. lookup — "Find your place" ═══════════════════════ */
  var LOOKUP_CSS =
    ".ias2d-lookup .ias2d-wrap{max-width:760px}" +
    ".ias2d-lk{color:var(--ias2d-ink)}" +
    ".ias2d-lk-prompt{font:700 1.15rem/1.3 var(--ias2d-head);margin:0 0 10px!important;color:inherit!important}" +
    ".ias2d-lk-box{position:relative;margin:0 0 16px}" +
    ".ias2d-lk-lab{display:block;font:700 1.15rem/1.3 var(--ias2d-head);margin:0 0 8px}" +
    ".ias2d-lk-in{font-size:1.1rem!important;padding:12px 14px!important}" +
    ".ias2d-lk-list{position:absolute;left:0;right:0;top:100%;z-index:5;margin:4px 0 0;padding:4px;list-style:none;background:var(--ias2d-card);color:var(--ias2d-card-ink);border:1px solid var(--ias2d-line);border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.16);max-height:280px;overflow-y:auto}" +
    ".ias2d-lk-list[hidden]{display:none}" +
    ".ias2d-lk-list li{margin:0!important;padding:10px 12px;border-radius:6px;cursor:pointer;font-size:1rem!important;color:inherit!important;min-height:44px;display:flex;align-items:center}" +
    ".ias2d-lk-list li[aria-selected=true],.ias2d-lk-list li:hover{background:color-mix(in srgb,var(--ias2d-accent) 16%,transparent)}" +
    ".ias2d-lk-list mark{background:none;color:inherit;font-weight:700}" +
    ".ias2d-lk-hint{margin:6px 0 0!important;font-size:.88rem!important;color:var(--ias2d-muted)!important;min-height:1.3em}" +
    ".ias2d-lk-card{background:var(--ias2d-card);color:var(--ias2d-card-ink);border:1px solid var(--ias2d-line);border-left:4px solid var(--ias2d-accent);border-radius:12px;padding:18px 20px;box-shadow:0 8px 28px rgba(0,0,0,.08)}" +
    ".ias2d-lk-card[hidden]{display:none}" +
    ".ias2d-lk-card h3{font-family:var(--ias2d-head);font-size:1.35rem;margin:0 0 6px;color:inherit!important}" +
    ".ias2d-lk-sent{font-size:1.15rem!important;line-height:1.5;margin:0 0 14px!important;color:inherit!important}" +
    ".ias2d-lk-sent b{color:var(--ias2d-accent)}" +
    ".ias2d-lk-figs{list-style:none;margin:0;padding:0;display:grid;gap:12px}" +
    ".ias2d-lk-fig{margin:0!important;color:inherit!important;font-size:.95rem!important}" +
    ".ias2d-lk-row{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;align-items:baseline}" +
    ".ias2d-lk-row b{font-size:1.1rem;font-variant-numeric:tabular-nums}" +
    ".ias2d-lk-bar{position:relative;height:10px;border-radius:5px;background:var(--ias2d-rest);margin:6px 0 4px;overflow:visible}" +
    ".ias2d-lk-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:5px;background:var(--ias2d-accent);transition:width .5s ease}" +
    ".ias2d-lk-bar s{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:var(--ias2d-card-ink);text-decoration:none}" +
    ".ias2d-lk-cmp{font-size:.85rem;opacity:.8}" +
    ".ias2d-lk-chip{display:inline-block;font-size:.78rem;font-weight:700;padding:1px 8px;border-radius:999px;border:1px solid currentColor;margin-left:6px;opacity:.85}" +
    ".ias2d-lk-all{margin:16px 0 0}" +
    ".ias2d-lk-all>summary{cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center;color:var(--ias2d-ink)}" +
    ".ias2d-lk-all .ias2d-dt{margin-top:8px}" +
    "@media (prefers-reduced-motion:reduce){.ias2d-lk-bar i{transition:none}}";

  function initLookup(b, R) {
    var box = R.q(b.el, ".ias2d-lk");
    if (!box) return;
    var t = R.q(box, "table"), tb = t && t.tBodies[0];
    if (!tb) return;
    var uid = b.el.getAttribute("data-uid") || "ias2d-x-";
    var ths = R.qa(t, "thead th");
    var cols = ths.map(function (th) {
      return { name: th.textContent.trim(), key: keyOf(th.textContent), num: th.getAttribute("data-num") === "1", avg: th.hasAttribute("data-avg") ? Number(th.getAttribute("data-avg")) : NaN, avgt: th.getAttribute("data-avgt") || "", min: Number(th.getAttribute("data-min")) || 0, max: Number(th.getAttribute("data-max")) || 0 };
    });
    var rows = R.qa(tb, "tr").map(function (tr) {
      var cells = Array.prototype.slice.call(tr.children).map(function (c) { var v = c.getAttribute("data-v"); return { t: c.textContent.trim(), v: v != null && v !== "" ? Number(v) : null }; });
      return { name: cells[0] ? cells[0].t : "", n: norm(cells[0] ? cells[0].t : ""), cells: cells };
    }).filter(function (r) { return r.name; });
    var sentence = box.getAttribute("data-sentence") || "";
    var promptEl = R.q(box, ".ias2d-lk-prompt");
    var wrapB = R.mk("div", "ias2d-lk-box");
    var lab = R.mk("label", "ias2d-lk-lab", { "for": uid + "lk-in" });
    lab.textContent = promptEl ? promptEl.textContent : T(box, "find", "Find your place");
    var inp = R.mk("input", "ias2d-lk-in", { id: uid + "lk-in", type: "text", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": uid + "lk-list", autocomplete: "off", spellcheck: "false" });
    var ex = rows[0] ? rows[0].name : "";
    if (ex) inp.setAttribute("placeholder", T(box, "eg", "e.g.") + " " + ex);
    var list = R.mk("ul", "ias2d-lk-list", { id: uid + "lk-list", role: "listbox", "aria-label": lab.textContent });
    list.hidden = true;
    var hint = R.mk("p", "ias2d-lk-hint", { "aria-live": "polite", id: uid + "lk-h" });
    inp.setAttribute("aria-describedby", hint.id);
    var card = R.mk("div", "ias2d-lk-card", { "aria-live": "polite", tabindex: "-1" });
    card.hidden = true;
    wrapB.appendChild(lab); wrapB.appendChild(inp); wrapB.appendChild(list); wrapB.appendChild(hint);
    if (promptEl) { promptEl.parentNode.insertBefore(wrapB, promptEl); promptEl.hidden = true; }
    else box.insertBefore(wrapB, box.firstChild);
    wrapB.parentNode.insertBefore(card, wrapB.nextSibling);
    var opts = [], sel = -1;
    function close() { list.hidden = true; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); sel = -1; }
    function matchesOf(qv) {
      var qn = norm(qv);
      if (!qn) return [];
      var a = [], c = [];
      rows.forEach(function (r) { var k = r.n.indexOf(qn); if (k === 0) a.push(r); else if (k > 0) c.push(r); });
      return a.concat(c).slice(0, 8);
    }
    function mark(i) {
      sel = i;
      opts.forEach(function (o, k) { o.el.setAttribute("aria-selected", k === i ? "true" : "false"); });
      if (i >= 0 && opts[i]) { inp.setAttribute("aria-activedescendant", opts[i].el.id); try { opts[i].el.scrollIntoView({ block: "nearest" }); } catch (e) {} }
      else inp.removeAttribute("aria-activedescendant");
    }
    function suggest() {
      var m = matchesOf(inp.value);
      list.textContent = "";
      opts = m.map(function (r, i) {
        var li = R.mk("li", "", { role: "option", id: uid + "lk-o" + i, "aria-selected": "false" });
        var k = r.n.indexOf(norm(inp.value)), L = norm(inp.value).length;
        if (k >= 0 && r.n.length === r.name.length) {
          li.appendChild(document.createTextNode(r.name.slice(0, k)));
          var mk2 = R.mk("mark"); mk2.textContent = r.name.slice(k, k + L); li.appendChild(mk2);
          li.appendChild(document.createTextNode(r.name.slice(k + L)));
        } else li.textContent = r.name;
        li.addEventListener("mousedown", function (e) { e.preventDefault(); });
        li.addEventListener("click", function () { pick(r); });
        list.appendChild(li);
        return { el: li, r: r };
      });
      var open = opts.length > 0;
      list.hidden = !open;
      inp.setAttribute("aria-expanded", open ? "true" : "false");
      sel = -1;
      inp.removeAttribute("aria-activedescendant");
      hint.textContent = inp.value.trim() && !open ? T(box, "nomatch", "No match") : open ? opts.length + " " + T(box, "results", "suggestions") : "";
    }
    function fill(tpl, r) {
      var frag = document.createDocumentFragment(), re = /\{([^{}]{1,60})\}/g, last = 0, m;
      while ((m = re.exec(tpl))) {
        if (m.index > last) frag.appendChild(document.createTextNode(tpl.slice(last, m.index)));
        var k = keyOf(m[1]), ci = -1;
        if (/^\d{1,2}$/.test(m[1].trim())) ci = +m[1].trim() - 1;
        else for (var j = 0; j < cols.length; j++) if (cols[j].key === k) { ci = j; break; }
        if (ci >= 0 && r.cells[ci]) { var bb = R.mk("b"); bb.textContent = r.cells[ci].t; frag.appendChild(bb); }
        else frag.appendChild(document.createTextNode(m[0]));
        last = re.lastIndex;
      }
      if (last < tpl.length) frag.appendChild(document.createTextNode(tpl.slice(last)));
      return frag;
    }
    function pick(r) {
      inp.value = r.name;
      close();
      hint.textContent = "";
      card.textContent = "";
      var h = R.mk("h3"); h.textContent = r.name; card.appendChild(h);
      if (sentence) { var ps = R.mk("p", "ias2d-lk-sent"); ps.appendChild(fill(sentence, r)); card.appendChild(ps); }
      var ul = R.mk("ul", "ias2d-lk-figs");
      cols.forEach(function (c, ci) {
        if (!ci) return;
        var cell = r.cells[ci];
        if (!cell) return;
        var li = R.mk("li", "ias2d-lk-fig");
        var row = R.mk("div", "ias2d-lk-row");
        var nm = R.mk("span"); nm.textContent = c.name;
        var val = R.mk("b"); val.textContent = cell.t || "–";
        row.appendChild(nm); row.appendChild(val); li.appendChild(row);
        if (c.num && cell.v != null && isFinite(c.avg)) {
          var lo = Math.min(0, c.min), span = Math.max(1e-9, c.max - lo);
          var bar = R.mk("div", "ias2d-lk-bar", { "aria-hidden": "true" });
          var fillB = R.mk("i"), tick = R.mk("s");
          fillB.style.width = (R.reduced() ? clampN((cell.v - lo) / span, 0, 1) * 100 : 0) + "%";
          tick.style.left = clampN((c.avg - lo) / span, 0, 1) * 100 + "%";
          bar.appendChild(fillB); bar.appendChild(tick); li.appendChild(bar);
          if (!R.reduced()) R.frame(function () { fillB.style.width = clampN((cell.v - lo) / span, 0, 1) * 100 + "%"; });
          var cmp = R.mk("div", "ias2d-lk-cmp");
          cmp.appendChild(document.createTextNode(T(box, "avg", "Average") + ": " + c.avgt));
          var tol = Math.max(Math.abs(c.avg) * 0.02, 1e-9), chip = R.mk("span", "ias2d-lk-chip");
          chip.textContent = cell.v > c.avg + tol ? T(box, "above", "above average") : cell.v < c.avg - tol ? T(box, "below", "below average") : T(box, "same", "about average");
          cmp.appendChild(document.createTextNode(" "));
          cmp.appendChild(chip);
          li.appendChild(cmp);
        }
        ul.appendChild(li);
      });
      card.appendChild(ul);
      card.hidden = false;
    }
    inp.addEventListener("input", suggest);
    inp.addEventListener("focus", function () { if (inp.value && card.hidden) suggest(); });
    inp.addEventListener("blur", function () { setTimeout(close, 120); });
    inp.addEventListener("keydown", function (e) {
      var k = e.key;
      if (k === "ArrowDown") { e.preventDefault(); if (list.hidden) suggest(); if (opts.length) mark((sel + 1) % opts.length); }
      else if (k === "ArrowUp") { e.preventDefault(); if (opts.length) mark(sel <= 0 ? opts.length - 1 : sel - 1); }
      else if (k === "Enter") {
        e.preventDefault();
        if (sel >= 0 && opts[sel]) return pick(opts[sel].r);
        var qn = norm(inp.value), ex2 = rows.filter(function (r) { return r.n === qn; })[0] || matchesOf(inp.value)[0];
        if (ex2) pick(ex2); else hint.textContent = T(box, "nomatch", "No match");
      } else if (k === "Escape") { if (!list.hidden) { e.preventDefault(); close(); } }
    });
    // pre-select the highlighted row (data.highlight) so the card is never empty when the writer chose one
    var hlRow = R.q(tb, "tr.is-hl");
    if (hlRow) { var hn = norm(hlRow.children[0].textContent); var hr = rows.filter(function (r) { return r.n === hn; })[0]; if (hr) pick(hr); }
  }

  register({
    name: "lookup",
    file: FILE,
    label: "Find your place",
    listName: "Find your place",
    add: {
      id: "lookup", label: "Find your place", group: "data", desc: "Readers type their town or name and get their own numbers.",
      icon: SVG('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/><path d="M10.5 7.5c-1.4 0-2.5 1.1-2.5 2.4 0 1.8 2.5 4.1 2.5 4.1s2.5-2.3 2.5-4.1c0-1.3-1.1-2.4-2.5-2.4z"/>'),
    },
    newData: function () {
      var towns = ["Riverton", "Oak Hill", "Millbrook", "Fairview", "Lakeside", "Cedar Falls", "Brookside", "Westfield"];
      var fl = [12.4, 3.1, 27.8, 0.9, 18.5, 6.2, 9.7, 2.3], homes = [4210, 2950, 1870, 3620, 2240, 1580, 1310, 2760];
      var lines = ["[Town]\t[Homes flooded (%)]\t[Homes]"];
      towns.forEach(function (t, i) { lines.push("[" + t + "]\t" + fl[i].toFixed(1) + "%\t" + homes[i].toLocaleString("en-US")); });
      return { prompt: "[Type your town]", csv: lines.join("\n"), sentence: "[In {Town}, {Homes flooded} of homes flooded in 2024.]", source: "Source: [where the data comes from]" };
    },
    summary: function (d) {
      var tb = table(d.csv);
      if (!tb.rows.length) return "A search box: readers find their place in your table. Paste the table (first column = place or name).";
      var miss = [];
      String(d.sentence || "").replace(/\{([^{}]{1,60})\}/g, function (m, k) {
        var ok = /^\d{1,2}$/.test(k.trim()) ? +k <= tb.head.length : tb.head.some(function (h) { return keyOf(h) === keyOf(k); });
        if (!ok) miss.push(m);
        return m;
      });
      return "Readers search " + tb.rows.length + " places and get a card with their numbers and the average." + (miss.length ? " Note: " + miss.join(", ") + " in the sentence " + (miss.length === 1 ? "matches" : "match") + " no column heading." : "");
    },
    fields: [
      { k: "prompt", label: "Question above the search box" },
      { k: "csv", label: "Table (paste from a spreadsheet; first column = place or name)", type: "textarea" },
      { k: "sentence", label: "Sentence for the card, e.g. In {Town}, {Rate} of homes flooded." , type: "textarea" },
      { k: "highlight", label: "Show this place first (optional)" },
      { k: "source", label: "Source line" },
      { k: "link", label: "Source link (optional)" },
    ],
    render: function (d, p, section, H) {
      var tb = table(d.csv);
      var prompt = H.plain(d.prompt) || H.langT("Find your place");
      var allLbl = H.langT("All places") + " (" + tb.rows.length + ")";
      return '<div class="ias2d-lk" data-sentence="' + H.esc(decodeEnt(H.plain(d.sentence))) + '"' +
        tAttrs(H, { find: "Find your place", eg: "e.g.", nomatch: "No match", results: "suggestions", avg: "Average", above: "above average", below: "below average", same: "about average", search: "Search", showall: "Show all", fewer: "Show fewer", showing: "Showing", of: "of", sort: "Sort by" }) + ">" +
        '<p class="ias2d-lk-prompt" data-anim="none">' + H.esc(prompt) + "</p>" +
        (tb.head.length ? '<details class="ias2d-lk-all"><summary>' + H.esc(allLbl) + '</summary><div class="ias2d-dt">' + tableHTML(tb, d, H, p, { caption: allLbl, stats: true }) + "</div></details>" : "") +
        sourceHTML(d, H) + "</div>";
    },
    init: initLookup,
    css: LOOKUP_CSS,
  });

  /* ═══════════════════════ 3. calc — "Calculator" ═══════════════════════ */
  var CALC_CSS =
    ".ias2d-calc .ias2d-wrap{max-width:720px}" +
    ".ias2d-calc-box{background:var(--ias2d-card);color:var(--ias2d-card-ink);border:1px solid var(--ias2d-line);border-radius:14px;padding:20px 22px;box-shadow:0 8px 28px rgba(0,0,0,.08)}" +
    ".ias2d-calc-ins{display:grid;gap:18px;margin:0 0 20px}" +
    ".ias2d-calc-in{display:grid;gap:6px;min-width:0}" +
    ".ias2d-calc-in label{font-weight:600;font-size:1rem;line-height:1.35}" +
    ".ias2d-calc-row{display:flex;align-items:center;gap:12px;min-width:0}" +
    ".ias2d-calc-row input[type=range]{flex:1 1 auto;min-width:0;width:100%;height:44px;margin:0;accent-color:var(--ias2d-accent);background:transparent}" +
    ".ias2d-calc-v{flex:none;min-width:5.5em;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;font-size:1.05rem}" +
    ".ias2d-calc-num{display:flex;align-items:center;gap:6px;max-width:260px}" +
    ".ias2d-calc-num input{font-variant-numeric:tabular-nums}" +
    ".ias2d-calc-num span{font-weight:600}" +
    ".ias2d-calc-mm{display:flex;justify-content:space-between;font-size:.8rem;opacity:.7;margin-top:-4px}" +
    ".ias2d-calc-res{margin:0!important;padding-top:16px;border-top:1px solid var(--ias2d-line);font-family:var(--ias2d-head);font-size:clamp(1.25rem,4.5vw,1.7rem)!important;line-height:1.35;color:inherit!important;overflow-wrap:anywhere}" +
    ".ias2d-calc-out{font-weight:700;color:var(--ias2d-accent);font-variant-numeric:tabular-nums}" +
    ".ias2d-calc-note{margin:12px 0 0!important;font-size:.88rem!important;line-height:1.45;opacity:.8;color:inherit!important}" +
    ".ias2d-calc-err{margin:10px 0 0!important;font-size:.88rem!important;color:#b3261e!important}" +
    ".ias-dark .ias2d-calc-err{color:#ffb4a9!important}";

  function calcInputs(d) {
    var a = Array.isArray(d.inputs) ? d.inputs : [];
    return a.slice(0, 30).map(function (x) {
      x = x || {};
      var mn = numOr(x.min, 0), mx = numOr(x.max, 100);
      if (mx < mn) { var tt = mn; mn = mx; mx = tt; }
      var st = numOr(x.step, 0);
      if (!(st > 0)) st = mx - mn > 50 ? 1 : (mx - mn) / 100 || 1;
      var v = clampN(numOr(x.value, mn), mn, mx);
      var sd = String(st).indexOf(".") >= 0 ? Math.min(4, String(st).split(".")[1].length) : 0;
      return { label: x.label, type: x.type === "number" ? "number" : "slider", min: mn, max: mx, step: st, value: v, pre: str(x.prefix).slice(0, 12), suf: str(x.suffix).slice(0, 16), dec: sd };
    });
  }
  function calcFmt(d) { return { pre: str(d.prefix).slice(0, 12), suf: str(d.suffix).slice(0, 16), dec: d.decimals === "" || d.decimals == null ? null : clampN(Math.round(numOr(d.decimals, 0)), 0, 4) }; }
  function calcResultFmt(f, v) { return { pre: f.pre, suf: f.suf, dec: f.dec != null ? f.dec : Math.abs(v) >= 100 || Math.round(v) === v ? 0 : 2 }; }

  function initCalc(b, R) {
    var box = R.q(b.el, ".ias2d-calc-box");
    if (!box) return;
    var loc = box.getAttribute("data-locale") || "en-US";
    var ins = R.qa(box, ".ias2d-calc-in input");
    var F = compileFormula(box.getAttribute("data-formula") || "", ins.length);
    var f = { pre: box.getAttribute("data-pre") || "", suf: box.getAttribute("data-suf") || "", dec: box.getAttribute("data-dec") === "" ? null : Number(box.getAttribute("data-dec")) };
    var out = R.q(box, ".ias2d-calc-out");
    var res = R.q(box, ".ias2d-calc-res");
    var meta = ins.map(function (inp) { return { pre: inp.getAttribute("data-pre") || "", suf: inp.getAttribute("data-suf") || "", dec: Number(inp.getAttribute("data-dec")) || 0, min: Number(inp.min), max: Number(inp.max), show: inp.id ? R.q(box, 'output[for="' + inp.id + '"]') : null }; });
    function val(inp, i) {
      var v = inp.type === "range" ? Number(inp.value) : (function () { var n = parseNum(inp.value); return n ? n.v : NaN; })();
      if (!isFinite(v)) return NaN;
      return clampN(v, meta[i].min, meta[i].max);
    }
    var last = "";
    function update() {
      var vals = ins.map(val);
      ins.forEach(function (inp, i) {
        var m = meta[i], t = fmtVal(vals[i], m, loc);
        if (inp.type === "range") { inp.setAttribute("aria-valuetext", t); if (m.show) m.show.textContent = t; }
      });
      var r = F.ok ? F.run(vals) : NaN;
      var txt = isFinite(r) ? fmtVal(r, calcResultFmt(f, r), loc) : "–";
      if (out && txt !== last) { out.textContent = txt; last = txt; }
    }
    ins.forEach(function (inp, i) {
      inp.addEventListener("input", update);
      inp.addEventListener("change", function () {
        if (inp.type === "number") { var v = val(inp, i); if (isFinite(v) && String(v) !== inp.value) inp.value = String(v); }
        update();
      });
    });
    // the result line is read once after the reader stops moving a slider (not on every step)
    if (res) { res.setAttribute("aria-live", "polite"); res.setAttribute("aria-atomic", "true"); }
    update();
  }

  register({
    name: "calc",
    file: FILE,
    label: "Calculator",
    listName: "Calculator",
    add: {
      id: "calc", label: "Calculator", group: "data", desc: "“What would it cost you?” Readers move sliders; the answer updates.",
      icon: SVG('<rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M8 6.5h8v3H8zM8.5 13h.01M12 13h.01M15.5 13h.01M8.5 17h.01M12 17h.01M15.5 17h.01"/>'),
    },
    newData: function () {
      return {
        inputs: [
          { label: "[Your yearly income]", type: "slider", min: 10000, max: 200000, step: 1000, value: 55000, prefix: "$", suffix: "" },
          { label: "[New tax rate (%)]", type: "number", min: 0, max: 20, step: 0.5, value: 4.5, prefix: "", suffix: "%" },
        ],
        formula: "{1} * {2} / 100",
        result: "[You would pay {result} a year.]",
        prefix: "$", suffix: "", decimals: 0,
        note: "[How we calculated this, and what it leaves out.]",
      };
    },
    summary: function (d) {
      var ins = calcInputs(d), F = compileFormula(d.formula, ins.length);
      if (!ins.length) return "A calculator. Add at least one input (a slider or a number box).";
      if (!F.ok) return "A calculator with " + ins.length + " input" + (ins.length === 1 ? "" : "s") + ". Formula problem: " + F.error;
      var r = F.run(ins.map(function (x) { return x.value; }));
      return "A calculator with " + ins.length + " input" + (ins.length === 1 ? "" : "s") + "; with the starting values the answer is " + (isFinite(r) ? fmtVal(r, calcResultFmt(calcFmt(d), r)) : "not a number (check the formula)") + ".";
    },
    fields: [
      { k: "formula", label: "Formula: {1}, {2}… are the inputs; use + − * / ( ), e.g. {1} * {2} / 100" },
      { k: "result", label: "Result sentence, e.g. You would pay {result} a year." },
      { k: "prefix", label: "Before the result (e.g. $)" },
      { k: "suffix", label: "After the result (e.g. %)" },
      { k: "decimals", label: "Decimals in the result", type: "number" },
      { k: "note", label: "Note under the calculator (how it works)", type: "textarea" },
    ],
    rows: {
      k: "inputs", label: "Inputs (in order: {1}, {2}, …)", add: "Add input",
      cols: [
        { k: "label", label: "Label" },
        { k: "type", label: "Kind", type: "select", options: [["slider", "Slider"], ["number", "Number box"]] },
        { k: "min", label: "Lowest", type: "number" }, { k: "max", label: "Highest", type: "number" },
        { k: "step", label: "Step", type: "number" }, { k: "value", label: "Start value", type: "number" },
        { k: "prefix", label: "Before (e.g. $)" }, { k: "suffix", label: "After (e.g. %)" },
      ],
    },
    render: function (d, p, section, H) {
      var ins = calcInputs(d), F = compileFormula(d.formula, ins.length), f = calcFmt(d);
      var loc = (d.locale && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(d.locale) ? d.locale : "") || articleLocale() || "en-US";
      var r = F.ok ? F.run(ins.map(function (x) { return x.value; })) : NaN;
      var rt = isFinite(r) ? fmtVal(r, calcResultFmt(f, r), loc) : "–";
      var tpl = decodeEnt(H.plain(d.result)) || H.langT("Result:") + " {result}";
      if (tpl.indexOf("{result}") < 0) tpl += " {result}";
      var parts = tpl.split("{result}");
      var res = H.esc(parts[0]) + '<output class="ias2d-calc-out" for="' + ins.map(function (x, i) { return p + "c" + i; }).join(" ") + '">' + H.esc(rt) + "</output>" + H.esc(parts.slice(1).join(H.esc(rt)));
      return '<div class="ias2d-calc-box" data-formula="' + H.esc(decodeEnt(str(d.formula))) + '" data-pre="' + H.esc(f.pre) + '" data-suf="' + H.esc(f.suf) + '" data-dec="' + (f.dec == null ? "" : f.dec) + '" data-locale="' + H.esc(loc) + '">' +
        '<div class="ias2d-calc-ins">' + ins.map(function (x, i) {
          var id = p + "c" + i, lab = H.inline(x.label || H.langT("Value") + " " + (i + 1));
          var da = ' data-pre="' + H.esc(x.pre) + '" data-suf="' + H.esc(x.suf) + '" data-dec="' + x.dec + '"';
          if (x.type === "number") {
            return '<div class="ias2d-calc-in"><label for="' + id + '">' + lab + '</label><div class="ias2d-calc-num">' + (x.pre ? '<span aria-hidden="true">' + H.esc(x.pre) + "</span>" : "") +
              '<input type="number" inputmode="decimal" id="' + id + '" min="' + x.min + '" max="' + x.max + '" step="' + x.step + '" value="' + x.value + '"' + da + ">" + (x.suf ? '<span aria-hidden="true">' + H.esc(x.suf) + "</span>" : "") + "</div></div>";
          }
          var vt = fmtVal(x.value, x, loc);
          return '<div class="ias2d-calc-in"><label for="' + id + '">' + lab + '</label><div class="ias2d-calc-row"><input type="range" id="' + id + '" min="' + x.min + '" max="' + x.max + '" step="' + x.step + '" value="' + x.value + '" aria-valuetext="' + H.esc(vt) + '"' + da + '><output class="ias2d-calc-v" for="' + id + '">' + H.esc(vt) + "</output></div>" +
            '<div class="ias2d-calc-mm" aria-hidden="true"><span>' + H.esc(fmtVal(x.min, x, loc)) + "</span><span>" + H.esc(fmtVal(x.max, x, loc)) + "</span></div></div>";
        }).join("") + "</div>" +
        '<p class="ias2d-calc-res" data-anim="none">' + res + "</p>" +
        (d.note ? '<div class="ias2d-calc-note" data-anim="none">' + H.rich(d.note) + "</div>" : "") +
        "</div>";
    },
    init: initCalc,
    css: CALC_CSS,
  });

  /* ═══════════════════════ 4. units — "Dot groups" (scroll, pinned) ═══════════════════════ */
  var UNIT_COLORS = 6;
  var UNITS_CSS =
    ".ias2d-units .ias2d-wrap{max-width:1280px;padding:0}" +
    ".ias2d-un-c0{--dot:var(--ias2d-accent)}.ias2d-un-c1{--dot:#3c6e8f}.ias2d-un-c2{--dot:var(--ias2d-g1)}.ias2d-un-c3{--dot:#c4952b}.ias2d-un-c4{--dot:#5f8a4a}.ias2d-un-c5{--dot:#8a5a9a}" +
    ".ias-dark .ias2d-un-c1{--dot:#7fb0d0}.ias-dark .ias2d-un-c4{--dot:#93c27c}.ias-dark .ias2d-un-c5{--dot:#c39ad2}" +
    ".ias2d-un-fig{color:var(--ias2d-ink)}" +
    /* static figure (no JS): the last step's groups, each a cluster of dots */
    ".ias2d-un-fig.is-static{display:flex;flex-wrap:wrap;gap:16px 28px;align-items:flex-start}" +
    ".ias2d-un-g{flex:0 1 auto;max-width:100%}" +
    ".ias2d-un-gl{margin:0 0 6px!important;font-size:.9rem!important;font-weight:600;color:inherit!important}" +
    ".ias2d-un-gd{display:flex;flex-wrap:wrap;gap:3px;max-width:180px}" +
    ".ias2d-un-gd i{display:block;width:12px;height:12px;border-radius:50%;background:var(--dot,var(--ias2d-grey))}" +
    ".ias2d-un-unit{margin:8px 0 0!important;font-size:.85rem!important;color:var(--ias2d-muted)!important}" +
    ".ias2d-un-leg{list-style:none;margin:10px 0 0!important;padding:0!important;display:flex;flex-wrap:wrap;gap:4px 14px;font-size:.9rem}" +
    ".ias2d-un-leg li{margin:0!important;display:flex;align-items:center;gap:6px;font-size:inherit!important}" +
    ".ias2d-un-sw{display:inline-block;width:11px;height:11px;border-radius:50%;background:var(--dot,var(--ias2d-grey));flex:none}" +
    /* live figure */
    ".ias2d-on .ias2d-un-fig.is-live{position:relative;width:100%;flex:1 1 auto;min-height:0;height:100%}" +
    ".ias2d-un-d{position:absolute;left:0;top:0;border-radius:50%;background:var(--dot,var(--ias2d-rest));transition:transform .9s cubic-bezier(.45,0,.2,1),background-color .6s ease,opacity .6s ease;will-change:transform}" +
    ".ias2d-un-d.is-out{opacity:0}" +
    ".ias2d-un-l{position:absolute;left:0;top:0;font-size:.88rem;font-weight:700;line-height:1.2;color:var(--ias2d-ink);transition:opacity .5s ease;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}" +
    ".ias2d-un-l b{font-weight:400;color:var(--ias2d-muted);margin-left:.35em;white-space:nowrap}" +
    ".ias2d-un-l.is-new{animation:ias2dUnIn .5s ease both}" +
    "@keyframes ias2dUnIn{from{opacity:0}to{opacity:1}}" +
    ".ias2d-still .ias2d-un-d,.ias2d-still .ias2d-un-l{transition:none!important;animation:none!important}" +
    "@media (prefers-reduced-motion:reduce){.ias2d-un-d,.ias2d-un-l{transition:none!important;animation:none!important}}" +
    ".ias2d-on .ias2d-units-s .ias2d-stage{display:flex;flex-direction:column;padding-top:12px;padding-bottom:12px}" +
    ".ias2d-on .ias2d-units-s .ias2d-un-unit{flex:none}";

  function unitsSteps(d) {
    var a = Array.isArray(d.steps) ? d.steps : [];
    if (!a.length) a = [{ text: "", groups: "" }];
    return a.slice(0, 40).map(function (s) { s = typeof s === "string" ? { text: s } : s || {}; return { text: s.text != null ? s.text : s.html || "", g: parseGroups(s.groups) }; });
  }
  function unitsTotal(d) { return clampN(Math.round(numOr(d.total, 100)) || 100, 1, 1000); }
  function colorMap(steps) {
    var m = {}, n = 0;
    steps.forEach(function (s) { s.g.groups.forEach(function (g) { var k = norm(g.label); if (m[k] == null) m[k] = n++ % UNIT_COLORS; }); });
    return m;
  }

  // dot pitch + group cells for a stage of W×H px
  function unitsLayout(W, H, counts, labelH) {
    var n = Math.max(1, counts.length), best = null;
    for (var gc = 1; gc <= n; gc++) {
      var gr = Math.ceil(n / gc), cw = W / gc, ch = H / gr - labelH;
      if (cw < 20 || ch < 10) continue;
      var lo = 1, hi = 64;
      var fits = function (p) {
        var cols = Math.floor((cw - 10) / p);
        if (cols < 1) return false;
        for (var i = 0; i < counts.length; i++) if (Math.ceil(counts[i] / cols) * p > ch) return false;
        return true;
      };
      if (!fits(lo)) continue;
      while (hi - lo > 0.25) { var mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      if (!best || lo > best.p + 0.01) best = { p: lo, gc: gc, gr: gr, cw: cw, ch: ch };
    }
    if (!best) best = { p: 2, gc: n, gr: 1, cw: W / n, ch: H - labelH };
    best.p = Math.min(best.p, 34);
    return best;
  }

  function initUnits(b, R) {
    var el = b.el, fig = R.q(el, ".ias2d-un-fig"), stage = R.q(el, ".ias2d-stage");
    if (!fig || !stage) return;
    var total = clampN(Number(fig.getAttribute("data-total")) || 100, 1, 1000);
    var cmap = {};
    try { cmap = JSON.parse(fig.getAttribute("data-colors") || "{}") || {}; } catch (e) { cmap = {}; }
    b.steps = R.qa(el, ".ias2d-step");
    b.n = b.steps.length;
    b.active = -1;
    var data = b.steps.map(function (s) { try { return JSON.parse(s.getAttribute("data-groups") || "[]"); } catch (e) { return []; } });
    var unitTxt = fig.getAttribute("data-unit") || "";
    fig.className = "ias2d-un-fig is-live";
    fig.textContent = "";
    var dots = [];
    for (var i = 0; i < total; i++) { var dEl = R.mk("span", "ias2d-un-d", { "aria-hidden": "true" }); fig.appendChild(dEl); dots.push(dEl); }
    var labs = R.mk("div", "", { "aria-hidden": "true" });
    fig.appendChild(labs);
    // step navigation (same look as the scrolly blocks)
    var nav = R.mk("div", "ias2d-nav");
    var prev = R.mk("button", "ias2d-nav-b", { type: "button", "aria-label": T(fig, "prev", "Previous step") });
    prev.textContent = "‹";
    var cnt = R.mk("span", "ias2d-nav-c", { "aria-hidden": "true" });
    var next = R.mk("button", "ias2d-nav-b", { type: "button", "aria-label": T(fig, "next", "Next step") });
    next.textContent = "›";
    nav.appendChild(prev); nav.appendChild(cnt); nav.appendChild(next);
    if (b.n > 1) stage.appendChild(nav);
    b.cnt = cnt;
    b.live = R.mk("p", "ias2d-sr", { "aria-live": "polite" });
    stage.appendChild(b.live);
    var lastKey = "";
    function describe(k) {
      return data[k].map(function (g) { return g.label + ": " + g.count; }).join(", ") + (unitTxt ? ". " + unitTxt : "");
    }
    function layout(k, force) {
      var gs = data[k] || [];
      var W = fig.clientWidth, H = fig.clientHeight;
      if (W < 40 || H < 40) return;
      var key = k + ":" + W + "x" + H;
      if (key === lastKey && !force) return;
      var stepChanged = String(lastKey).split(":")[0] !== String(k);
      lastKey = key;
      el.classList.toggle("ias2d-still", R.reduced());
      var LH = R.phone() ? 36 : 42;
      var counts = gs.map(function (g) { return g.count; });
      var L = unitsLayout(W, H, counts.length ? counts : [total], LH);
      var p = L.p, size = Math.max(2, p * 0.8);
      var cols = Math.max(1, Math.floor((L.cw - 10) / p));
      var j = 0;
      labs.textContent = "";
      gs.forEach(function (g, gi) {
        var cx = (gi % L.gc) * L.cw, cy = Math.floor(gi / L.gc) * (L.ch + LH);
        var gcols = Math.min(cols, Math.max(1, g.count));
        var cwid = gcols * p, off = Math.max(0, (L.cw - cwid) / 2);
        var lab = R.mk("span", "ias2d-un-l" + (stepChanged && !R.reduced() ? " is-new" : ""));
        lab.textContent = g.label;
        var bb = R.mk("b"); bb.textContent = String(g.count); lab.appendChild(bb);
        lab.style.transform = "translate(" + Math.round(cx + off) + "px," + Math.round(cy + 2) + "px)";
        lab.style.width = Math.max(60, Math.round(Math.min(L.cw - off - 4, Math.max(cwid, 220)))) + "px";
        labs.appendChild(lab);
        var cls = "ias2d-un-d ias2d-un-c" + (cmap[norm(g.label)] != null ? cmap[norm(g.label)] : gi % UNIT_COLORS);
        for (var m = 0; m < g.count && j < total; m++, j++) {
          var dd = dots[j];
          dd.className = cls;
          dd.style.width = dd.style.height = size + "px";
          dd.style.transform = "translate(" + (cx + off + (m % gcols) * p).toFixed(1) + "px," + (cy + LH + Math.floor(m / gcols) * p).toFixed(1) + "px)";
        }
      });
      for (; j < total; j++) { // groups add up to less than the total: the rest wait, faded, where they are
        dots[j].className = "ias2d-un-d is-out";
        dots[j].style.width = dots[j].style.height = size + "px";
      }
      fig.setAttribute("aria-label", describe(k));
    }
    function setStep(k) {
      if (k === b.active) return;
      b.active = k;
      b.steps.forEach(function (s, i) { s.classList.toggle("is-active", i === k); });
      cnt.textContent = (k + 1) + " / " + b.n;
      b.show(k);
    }
    b.show = function (k) {
      prev.disabled = k <= 0;
      next.disabled = k >= b.n - 1;
      layout(k);
    };
    var goTo = function (k) {
      k = clampN(k, 0, b.n - 1);
      b.manualUntil = Date.now() + 1200;
      setStep(k);
      var card = R.q(b.steps[k], ".ias2d-card");
      R.scrollToEl(b.steps[k], true);
      try { card.focus({ preventScroll: true }); } catch (e) {}
      R.announce(b, (k + 1) + " / " + b.n + ". " + R.plain(card ? card.textContent : "").slice(0, 220));
    };
    prev.addEventListener("click", function () { goTo(Math.max(0, b.active) - 1); });
    next.addEventListener("click", function () { goTo(Math.max(0, b.active) + 1); });
    nav.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); goTo(Math.max(0, b.active) + 1); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); goTo(Math.max(0, b.active) - 1); }
    });
    b.steps.forEach(function (s, i) { var c = R.q(s, ".ias2d-card"); if (c) c.addEventListener("focusin", function () { setStep(i); }); });
    b.scroll = function () {
      var line = R.phone() ? R.vh() * 0.8 : R.vh() * 0.55, k = 0;
      for (var i2 = 0; i2 < b.n; i2++) if (b.steps[i2].getBoundingClientRect().top < line) k = i2;
      if (b.manualUntil && Date.now() < b.manualUntil) return;
      setStep(k);
      layout(b.active); // the stage may have been resized by the sticky layout
    };
    b.resize = function () { if (b.active >= 0) layout(b.active, true); };
    b.enter = function () { if (b.active < 0) setStep(0); };
    setStep(0);
    R.frame(function () { layout(Math.max(0, b.active), true); });
  }

  register({
    name: "units",
    file: FILE,
    label: "Dot groups",
    listName: "Dot groups",
    scroll: true,
    add: {
      id: "units", label: "Dot groups", group: "data", desc: "100 dots that split into groups as readers scroll (1 dot = X people).",
      icon: SVG('<circle cx="5" cy="5" r="1.6"/><circle cx="10" cy="5" r="1.6"/><circle cx="5" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="16" cy="14" r="1.6"/><circle cx="19.5" cy="17.5" r="1.6"/><circle cx="16" cy="19" r="1.6"/><circle cx="5" cy="17" r="1.6"/><path d="M13 7l3 3"/>'),
    },
    newData: function () {
      return {
        total: 100,
        unit: "[1 dot = 1,000 people]",
        steps: [
          { text: "[Picture 100,000 people in the county.]", groups: "[Everyone]: 100" },
          { text: "[62 in every 100 get health insurance through work.]", groups: "[Through work]: 62\n[Not through work]: 38" },
          { text: "[Of the rest, 26 have a public plan and 12 have no insurance at all.]", groups: "[Through work]: 62\n[Public plan]: 26\n[No insurance]: 12" },
        ],
      };
    },
    summary: function (d) {
      var total = unitsTotal(d), steps = unitsSteps(d), warn = [];
      steps.forEach(function (s, i) {
        if (!s.g.groups.length) warn.push("step " + (i + 1) + " has no groups (write Label: number, one per line)");
        else if (s.g.sum !== total) warn.push("step " + (i + 1) + "’s groups add up to " + s.g.sum + ", not " + total);
        if (s.g.bad.length) warn.push("step " + (i + 1) + ": “" + s.g.bad[0].slice(0, 40) + "” has no number");
      });
      return total + " dots" + (d.unit ? " (" + String(d.unit).replace(/<[^>]*>/g, "") + ")" : "") + " that regroup in " + steps.length + " step" + (steps.length === 1 ? "" : "s") + " as readers scroll." +
        (warn.length ? " Please check: " + warn.slice(0, 3).join("; ") + "." : "");
    },
    fields: [
      { k: "total", label: "Number of dots", type: "number" },
      { k: "unit", label: "What one dot means, e.g. 1 dot = 1,000 people" },
      { k: "source", label: "Source line" },
    ],
    rows: {
      k: "steps", label: "Steps (each step's groups must add up to the number of dots)", add: "Add step",
      cols: [{ k: "text", label: "Step text", type: "textarea" }, { k: "groups", label: "Groups: Label: number, one per line", type: "textarea" }],
    },
    render: function (d, p, section, H) {
      var total = unitsTotal(d), steps = unitsSteps(d), cmap = colorMap(steps);
      var lastS = steps[steps.length - 1];
      var colOf = function (g, i) { var c = cmap[norm(g.label)]; return c != null ? c : i % UNIT_COLORS; };
      var unit = H.plain(d.unit);
      var desc = lastS.g.groups.map(function (g) { return H.plain(g.label) + ": " + g.count; }).join(", ") + (unit ? ". " + unit : "");
      // static figure: the last step's groups (dots shown up to the total)
      var left = total;
      var stat = lastS.g.groups.map(function (g, i) {
        var n = Math.max(0, Math.min(g.count, left)); left -= n;
        return '<div class="ias2d-un-g ias2d-un-c' + colOf(g, i) + '"><p class="ias2d-un-gl" data-anim="none">' + H.inline(g.label) + " <b>" + g.count + '</b></p><div class="ias2d-un-gd" aria-hidden="true">' + new Array(n + 1).join("<i></i>") + "</div></div>";
      }).join("");
      var cards = '<ol class="ias2d-steps">' + steps.map(function (s, i) {
        var gs = s.g.groups.map(function (g) { return { label: H.plain(g.label), count: g.count }; });
        return '<li class="ias2d-step" data-anim="none" data-i="' + i + '" data-groups="' + H.attrJSON(gs) + '"><div class="ias2d-card" tabindex="-1">' + H.rich(s.text) +
          (gs.length ? '<ul class="ias2d-un-leg">' + s.g.groups.map(function (g, gi) { return '<li class="ias2d-un-c' + colOf(g, gi) + '"><span class="ias2d-un-sw" aria-hidden="true"></span>' + H.inline(g.label) + ": " + g.count + "</li>"; }).join("") + "</ul>" : "") +
          "</div></li>";
      }).join("") + "</ol>";
      return '<div class="ias2d-scrolly ias2d-units-s"><div class="ias2d-body"><div class="ias2d-stage">' +
        '<div class="ias2d-un-fig is-static" role="img" aria-label="' + H.esc(desc) + '" data-total="' + total + '" data-unit="' + H.esc(unit) + '" data-colors="' + H.attrJSON(cmap) + '"' + tAttrs(H, { prev: "Previous step", next: "Next step" }) + ">" + stat + "</div>" +
        (unit ? '<p class="ias2d-un-unit" data-anim="none">' + H.esc(unit) + "</p>" : "") +
        "</div>" + cards + "</div></div>" + sourceHTML(d, H);
    },
    init: initUnits,
    css: UNITS_CSS,
  });

  /* ═══════════════════════ 5. fit — "Where do you fit?" ═══════════════════════
   * data.csv: a distribution, either "Range or value: share" per line ("Under $25K: 18", "$25K–$50K: 22",
   * "$200K or more: 6", "1: 12" for single values) or a plain list of numbers (each one person/place).
   * The percentile is linear inside a bin (share spread evenly over the bin's range). */
  var MULT = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, bn: 1e9, Bn: 1e9, BN: 1e9, thousand: 1e3, million: 1e6, billion: 1e9 };
  function rangeOf(label) {
    var s = decodeEnt(label).replace(/[–—−]/g, "-"), nums = [], m;
    var re = /([$€£¥₹]?)\s?(\d[\d.,']*)(?:(k|K|M|bn|Bn|BN)\b|\s?(thousand|million|billion)\b|(m)\b(?!\s*[a-z]))?/g;
    while ((m = re.exec(s))) {
      var n = parseNum(m[2].replace(/[.,]$/, ""));
      if (!n) continue;
      nums.push(n.v * (MULT[m[3] || m[4] || m[5]] || 1));
    }
    if (!nums.length) return null;
    var lo = /\b(under|below|less than|fewer than|up to|younger than|at most|menos de|moins de|unter|bis|hasta)\b|^\s*<|^\s*-\s*\D?\d/i.test(s);
    var hi = /\b(over|above|more than|or more|and (up|over|older|above)|or (older|higher|above)|at least|plus|más de|plus de|über|mehr als|y más)\b|\+\s*$|^\s*>/i.test(s);
    if (nums.length >= 2) return { a: Math.min(nums[0], nums[1]), b: Math.max(nums[0], nums[1]) };
    if (lo && !hi) return { a: null, b: nums[0] };
    if (hi && !lo) return { a: nums[0], b: null };
    return { pt: nums[0] };
  }
  function niceStep(span) {
    if (!(span > 0)) return 1;
    var raw = span / 10, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  // → {kind:"bins"|"raw", bins:[{a,b,s,label}], vals:[sorted numbers], bad:[lines], total}
  function parseDist(text) {
    var lines = decodeEnt(text).replace(/\r/g, "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var out = { kind: "bins", bins: [], vals: [], bad: [], total: 0 };
    if (!lines.length) return out;
    var rowRe = /^([^\t]*?\S)\s*[:=\t]\s*([^:=\t]+)$/;
    var binLike = lines.filter(function (l) { var m = rowRe.exec(l); return m && parseNum(m[2]) && /[^\d\s.,]/.test(m[1].replace(/^[$€£¥₹]/, "")) || (m && parseNum(m[2]) && parseNum(m[1])); }).length;
    if (binLike >= Math.max(1, lines.length - 1) && binLike >= 1 && !(lines.length > 2 && lines.every(function (l) { return parseNum(l); }))) {
      var raw = [];
      lines.forEach(function (l, i) {
        var m = rowRe.exec(l), sh = m && parseNum(m[2]), r = m && rangeOf(m[1]);
        if (!m || !sh) { if (i) out.bad.push(l); return; } // a heading line ("Income: Share") is skipped quietly
        if (!r) { out.bad.push(l); return; }
        raw.push({ r: r, s: Math.max(0, sh.v), label: m[1] });
      });
      var allPt = raw.length && raw.every(function (x) { return x.r.pt != null; });
      var bins = raw.map(function (x) { return { a: x.r.pt != null ? x.r.pt : x.r.a, b: x.r.pt != null ? (allPt ? x.r.pt : null) : x.r.b, s: x.s, label: x.label, pt: x.r.pt != null }; });
      bins.sort(function (p, q) { var pa = p.a != null ? p.a : -Infinity, qa = q.a != null ? q.a : -Infinity; return pa - qa || (p.b || 0) - (q.b || 0); });
      if (allPt) { // single values (household size 1, 2, 3…): edges half-way between them
        var pts = bins.map(function (x) { return x.a; });
        bins.forEach(function (x, i) {
          var pv = pts[i - 1], nx = pts[i + 1], v = pts[i];
          var half = nx != null ? (nx - v) / 2 : pv != null ? (v - pv) / 2 : 0.5;
          var halfL = pv != null ? (v - pv) / 2 : half;
          x.b = v + half; x.a = v - halfL;
        });
      } else {
        bins.forEach(function (x, i) {
          var nx = bins[i + 1], pv = bins[i - 1];
          if (x.b == null && nx && nx.a != null) x.b = nx.a;
          if (x.a == null && pv && pv.b != null) x.a = pv.b;
        });
        var f = bins[0], l = bins[bins.length - 1];
        if (f && f.a == null) { var w0 = bins[1] && bins[1].b != null && bins[1].a != null ? bins[1].b - bins[1].a : Math.abs(f.b) || 1; f.a = f.b > 0 && f.b - w0 < 0 ? 0 : f.b - w0; }
        if (l && l.b == null) { var wl = bins.length > 1 && bins[bins.length - 2].a != null ? bins[bins.length - 2].b - bins[bins.length - 2].a : Math.abs(l.a) || 1; l.b = l.a + (wl > 0 ? wl : 1); }
        bins.forEach(function (x, i) { // "25,000–49,999" then "50,000–…": close the small gap
          var nx = bins[i + 1];
          if (nx && nx.a != null && x.b != null && nx.a > x.b && nx.a - x.b <= Math.max(1, 0.02 * (x.b - x.a))) x.b = nx.a;
        });
      }
      out.bins = bins.filter(function (x) {
        var ok = x.a != null && x.b != null && isFinite(x.a) && isFinite(x.b) && x.b > x.a;
        if (!ok) out.bad.push(x.label);
        return ok;
      }).map(function (x) { return { a: x.a, b: x.b, s: x.s, label: x.label }; });
    } else {
      out.kind = "raw";
      lines.forEach(function (l, li) {
        l.split(/[;\t]|\s{2,}/).forEach(function (tok) {
          tok = tok.trim();
          if (!tok) return;
          var n = parseNum(tok);
          if (n) { out.vals.push(n.v); return; }
          var parts = tok.split(/,\s*|\s+/), got = 0;
          parts.forEach(function (p) { var n2 = parseNum(p); if (n2) { out.vals.push(n2.v); got++; } });
          if (!got && li) out.bad.push(tok);
        });
      });
      if (out.vals.length > 20000) out.vals = out.vals.slice(0, 20000);
      out.vals.sort(function (p, q) { return p - q; });
      var v = out.vals;
      if (v.length) {
        var lo = v[0], hi = v[v.length - 1], st = niceStep(hi - lo), a0 = Math.floor(lo / st) * st, k = 0;
        if (hi === lo) { st = Math.abs(lo) / 10 || 1; a0 = lo - st / 2; }
        while (k < 40) {
          var a = a0 + k * st, b = a + st;
          out.bins.push({ a: a, b: b, s: 0 });
          k++;
          if (b > hi) break;
        }
        var j = 0;
        v.forEach(function (x) { while (j < out.bins.length - 1 && x >= out.bins[j].b) j++; out.bins[j].s++; });
      }
    }
    out.total = out.bins.reduce(function (t, x) { return t + x.s; }, 0);
    return out;
  }
  // share (0–100) of the distribution below x: linear inside the bin; raw numbers: exact (ties count half)
  function pctOf(D, x) {
    if (!isFinite(x)) return NaN;
    if (D.kind === "raw") {
      var v = D.vals, n = v.length, lt = 0, eq = 0, lo = 0, hi = n;
      if (!n) return NaN;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (v[mid] < x) lo = mid + 1; else hi = mid; }
      lt = lo;
      while (lt + eq < n && v[lt + eq] === x) eq++;
      return (lt + eq / 2) / n * 100;
    }
    var tot = D.total, cum = 0;
    if (!(tot > 0)) return NaN;
    for (var i = 0; i < D.bins.length; i++) {
      var bn = D.bins[i];
      if (x >= bn.b) cum += bn.s;
      else { if (x > bn.a) cum += bn.s * (x - bn.a) / (bn.b - bn.a); break; }
    }
    return cum / tot * 100;
  }
  function medianOf(D) {
    if (D.kind === "raw") { var v = D.vals, n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : NaN; }
    var half = D.total / 2, cum = 0;
    for (var i = 0; i < D.bins.length; i++) {
      var bn = D.bins[i];
      if (cum + bn.s >= half && bn.s > 0) return bn.a + (half - cum) / bn.s * (bn.b - bn.a);
      cum += bn.s;
    }
    return NaN;
  }
  // "more than 99%" / "less than 1%" outside the chart, else a whole number
  function pctText(p, W) {
    if (!isFinite(p)) return "–";
    if (p > 99) return W.more;
    if (p < 1) return W.less;
    return Math.round(p) + "%";
  }
  function fitFmt(d, D) {
    var span = D.bins.length ? D.bins[D.bins.length - 1].b - D.bins[0].a : 100;
    var dec = d.decimals === "" || d.decimals == null ? (span >= 50 ? 0 : span >= 5 ? 1 : 2) : clampN(Math.round(numOr(d.decimals, 0)), 0, 4);
    return { pre: str(d.prefix).slice(0, 12), suf: str(d.suffix).slice(0, 16), dec: dec };
  }
  var FIT_CSS =
    ".ias2d-fit .ias2d-wrap{max-width:820px}" +
    ".ias2d-fit-box{color:var(--ias2d-ink)}" +
    ".ias2d-fit-q{font:700 1.2rem/1.3 var(--ias2d-head);margin:0 0 12px!important;color:inherit!important}" +
    ".ias2d-fit-ctl{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:0 0 14px}" +
    ".ias2d-fit-ctl label{flex:1 0 100%;font:700 1.2rem/1.3 var(--ias2d-head)}" +
    ".ias2d-fit-num{display:flex;align-items:center;gap:6px;flex:0 1 220px;min-width:0}" +
    ".ias2d-fit-num span{font-weight:600}" +
    ".ias2d-fit-num input{font:inherit;font-size:1.05rem;color:var(--ias2d-card-ink);background:var(--ias2d-card);border:1px solid var(--ias2d-line);border-radius:8px;padding:9px 12px;min-height:44px;width:100%;min-width:0;font-variant-numeric:tabular-nums}" +
    ".ias2d-fit-ctl input[type=range]{flex:1 1 200px;min-width:0;height:44px;margin:0;accent-color:var(--ias2d-accent);background:transparent}" +
    ".ias2d-fit-res{margin:0 0 16px;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px}" +
    ".ias2d-fit-big{font:700 clamp(1.8rem,7vw,2.6rem)/1.05 var(--ias2d-head);color:var(--ias2d-accent);font-variant-numeric:tabular-nums}" +
    ".ias2d-fit-sent{margin:0!important;font-size:1.12rem!important;line-height:1.45;color:inherit!important;flex:1 1 260px}" +
    ".ias2d-fit-sent b{color:var(--ias2d-accent)}" +
    ".ias2d-fit-chart{position:relative;margin:8px 0 0;padding-top:26px}" +
    ".ias2d-fit-bars{list-style:none;margin:0!important;padding:0!important;display:flex;align-items:stretch;gap:3px;height:210px;border-bottom:2px solid var(--ias2d-ink)}" +
    ".ias2d-fit-bar{flex:1 1 0;min-width:0;margin:0!important;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;position:relative;font-size:.78rem!important;color:inherit!important}" +
    ".ias2d-fit-bar>i{display:block;height:var(--h);min-height:1px;background:var(--ias2d-g2);border-radius:3px 3px 0 0;transition:background .3s ease}" +
    ".ias2d-fit-bar>b{text-align:center;font-weight:600;font-variant-numeric:tabular-nums;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:clip}" +
    ".ias2d-fit-bar.is-below>i{background:var(--ias2d-accent)}" +
    ".ias2d-fit-bar.is-in>i{background:linear-gradient(to right,var(--ias2d-accent) var(--f),var(--ias2d-g2) var(--f))}" +
    ".ias2d-fit-labs{display:flex;gap:3px;margin:6px 0 0;padding:0;list-style:none}" +
    ".ias2d-fit-labs li{flex:1 1 0;min-width:0;margin:0!important;text-align:center;font-size:.74rem!important;line-height:1.2;color:var(--ias2d-muted)!important;overflow-wrap:anywhere;hyphens:auto}" +
    ".ias2d-fit-you{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--ias2d-ink);pointer-events:none;transition:left .35s ease}" +
    ".ias2d-fit-you span{position:absolute;top:0;left:0;transform:translateX(-50%);background:var(--ias2d-ink);color:var(--ias-sec-bg,#fff);font-size:.75rem;font-weight:700;padding:2px 7px;border-radius:999px;white-space:nowrap}" +
    ".ias2d-fit-unit{margin:10px 0 0!important;font-size:.85rem!important;color:var(--ias2d-muted)!important}" +
    ".ias2d-fit-med{margin:12px 0 0!important;font-size:1rem!important;color:inherit!important}" +
    "@media (max-width:600px){.ias2d-fit-bars{height:170px;gap:2px}.ias2d-fit-bar{font-size:.66rem!important}.ias2d-fit-labs li{font-size:.64rem!important}}" +
    "@media (prefers-reduced-motion:reduce){.ias2d-fit-you,.ias2d-fit-bar>i{transition:none}}";

  function fitWords(H) { return { you: "You", yournum: "Your number", more: "more than 99%", less: "less than 1%"}; }
  function initFit(b, R) {
    var box = R.q(b.el, ".ias2d-fit-box");
    if (!box) return;
    var D;
    try { D = JSON.parse(box.getAttribute("data-model") || "{}"); } catch (e) { return; }
    if (!D || !D.bins || !D.bins.length) return;
    D.bins = D.bins.map(function (x) { return { a: x[0], b: x[1], s: x[2] }; });
    D.vals = D.vals || [];
    D.total = D.bins.reduce(function (t, x) { return t + x.s; }, 0);
    var uid = b.el.getAttribute("data-uid") || "ias2d-x-";
    var loc = box.getAttribute("data-locale") || "en-US";
    var f = { pre: box.getAttribute("data-pre") || "", suf: box.getAttribute("data-suf") || "", dec: Number(box.getAttribute("data-dec")) || 0 };
    var W = { more: T(box, "more", "more than 99%"), less: T(box, "less", "less than 1%") };
    var tpl = box.getAttribute("data-sentence") || "";
    var lo = D.bins[0].a, hi = D.bins[D.bins.length - 1].b, n = D.bins.length;
    var step = Number(box.getAttribute("data-step")) || niceStep(hi - lo) / 20;
    var qEl = R.q(box, ".ias2d-fit-q");
    var ctl = R.mk("div", "ias2d-fit-ctl");
    var lab = R.mk("label", "", { "for": uid + "fit-n", id: uid + "fit-l" });
    lab.textContent = qEl ? qEl.textContent : T(box, "yournum", "Your number");
    var numW = R.mk("div", "ias2d-fit-num");
    if (f.pre) { var sp = R.mk("span", "", { "aria-hidden": "true" }); sp.textContent = f.pre; numW.appendChild(sp); }
    var num = R.mk("input", "", { type: "number", inputmode: "decimal", id: uid + "fit-n", step: "any" });
    numW.appendChild(num);
    if (f.suf) { var ss = R.mk("span", "", { "aria-hidden": "true" }); ss.textContent = f.suf; numW.appendChild(ss); }
    var rng = R.mk("input", "", { type: "range", min: String(lo), max: String(hi), step: String(step), "aria-labelledby": uid + "fit-l" });
    ctl.appendChild(lab); ctl.appendChild(numW); ctl.appendChild(rng);
    var res = R.mk("div", "ias2d-fit-res", { "aria-live": "polite", "aria-atomic": "true" });
    var big = R.mk("span", "ias2d-fit-big");
    var sent = R.mk("p", "ias2d-fit-sent");
    res.appendChild(big); res.appendChild(sent);
    if (qEl) { qEl.parentNode.insertBefore(ctl, qEl); qEl.hidden = true; } else box.insertBefore(ctl, box.firstChild);
    ctl.parentNode.insertBefore(res, ctl.nextSibling);
    var chart = R.q(box, ".ias2d-fit-chart"), bars = R.qa(box, ".ias2d-fit-bar");
    var you = R.mk("div", "ias2d-fit-you", { "aria-hidden": "true" });
    var ys = R.mk("span"); ys.textContent = T(box, "you", "You"); you.appendChild(ys);
    if (chart) chart.appendChild(you);
    var med = R.q(box, ".ias2d-fit-med");
    if (med) med.hidden = true; // the live sentence replaces the static median line
    function fillT(x, p) {
      var frag = document.createDocumentFragment(), re = /\{(pct|value)\}/g, last = 0, m;
      while ((m = re.exec(tpl))) {
        if (m.index > last) frag.appendChild(document.createTextNode(tpl.slice(last, m.index)));
        var bb = R.mk("b");
        bb.textContent = m[1] === "pct" ? String(Math.round(clampN(p, 1, 99))) : fmtVal(x, f, loc);
        frag.appendChild(bb);
        last = re.lastIndex;
      }
      if (last < tpl.length) frag.appendChild(document.createTextNode(tpl.slice(last)));
      return frag;
    }
    function update(x, from) {
      if (!isFinite(x)) { big.textContent = "–"; sent.textContent = ""; you.hidden = true; bars.forEach(function (el) { el.classList.remove("is-below", "is-in"); }); return; }
      var p = pctOf(D, x);
      if (from !== "range") rng.value = String(clampN(x, lo, hi));
      rng.setAttribute("aria-valuetext", fmtVal(x, f, loc));
      big.textContent = pctText(p, W);
      sent.textContent = "";
      // outside the chart the writer's sentence ("more than {pct}%") could say something false: the big figure says it
      if (tpl && p >= 1 && p <= 99) sent.appendChild(fillT(x, p));
      // bars: fully below, the reader's bin (split at the value), above
      var pos = 0;
      D.bins.forEach(function (bn, i) {
        var el = bars[i];
        if (!el) return;
        var fr = x >= bn.b ? 1 : x <= bn.a ? 0 : (x - bn.a) / (bn.b - bn.a);
        el.classList.toggle("is-below", fr >= 1);
        el.classList.toggle("is-in", fr > 0 && fr < 1);
        el.style.setProperty("--f", Math.round(fr * 1000) / 10 + "%");
        if (x >= bn.a) pos = i + Math.min(1, fr);
      });
      if (x < lo) pos = 0;
      you.hidden = false;
      you.style.left = clampN(pos / n, 0, 1) * 100 + "%";
    }
    num.addEventListener("input", function () { var v = parseNum(num.value); update(v ? v.v : NaN, "num"); });
    rng.addEventListener("input", function () { var v = Number(rng.value); num.value = String(Math.round(v * 1e4) / 1e4); update(v, "range"); });
    var start = Number(box.getAttribute("data-start"));
    if (!isFinite(start)) start = (lo + hi) / 2;
    num.value = String(Math.round(start * 1e4) / 1e4);
    update(start);
  }

  register({
    name: "fit",
    file: FILE,
    label: "Where do you fit?",
    listName: "Where do you fit?",
    add: {
      id: "fit", label: "Where do you fit?", group: "data", desc: "Readers enter their own number and see where they stand in a chart.",
      icon: SVG('<path d="M3 20h18"/><path d="M5 20v-5M9 20v-9M13 20v-12M17 20v-7"/><path d="M15 3v17" stroke-dasharray="2 2"/><circle cx="15" cy="3.5" r="1.5"/>'),
    },
    newData: function () {
      return {
        question: "[What is your household income?]",
        csv: "[Under $25K]: 18\n[$25K–$50K]: 20\n[$50K–$75K]: 17\n[$75K–$100K]: 13\n[$100K–$150K]: 16\n[$150K–$200K]: 8\n[$200K or more]: 8",
        prefix: "$", suffix: "", unit: "[Share of households (%)]",
        sentence: "[You earn more than {pct}% of households in the county.]",
        source: "Source: [where the data comes from]",
      };
    },
    summary: function (d) {
      var D = parseDist(d.csv);
      if (!D.bins.length) return "Readers enter their own number and see where they fit. Paste the distribution: one “Range: share” per line, or a list of numbers.";
      var warn = D.bad.length ? " Please check: could not read “" + str(D.bad[0]).slice(0, 40) + "”" + (D.bad.length > 1 ? " and " + (D.bad.length - 1) + " more" : "") + "." : "";
      var med = medianOf(D);
      return (D.kind === "raw" ? D.vals.length + " numbers in " + D.bins.length + " bars" : D.bins.length + " ranges") + "; readers place themselves and get their percentile. Median: " + fmtVal(med, fitFmt(d, D)) + "." + warn;
    },
    fields: [
      { k: "question", label: "Question for readers" },
      { k: "csv", label: "Distribution: “Range: share” per line (e.g. Under $25K: 18), or a list of numbers", type: "textarea" },
      { k: "sentence", label: "Result sentence: {pct} = percentile, {value} = their number" },
      { k: "prefix", label: "Before numbers (e.g. $)" },
      { k: "suffix", label: "After numbers (e.g. %)" },
      { k: "decimals", label: "Decimals", type: "number" },
      { k: "start", label: "Starting value (optional; default: the median)", type: "number" },
      { k: "unit", label: "What the bars show (e.g. Share of households)" },
      { k: "source", label: "Source line" },
      { k: "link", label: "Source link (optional)" },
    ],
    render: function (d, p, section, H) {
      var D = parseDist(d.csv);
      if (!D.bins.length) return '<p class="ias2d-dx-empty">' + H.esc(H.langT("[Paste your numbers here]")) + "</p>";
      var f = fitFmt(d, D), loc = (d.locale && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(d.locale) ? d.locale : "") || articleLocale() || "en-US";
      var mx = Math.max.apply(null, D.bins.map(function (x) { return x.s; })) || 1;
      var med = medianOf(D);
      var lo = D.bins[0].a, hi = D.bins[D.bins.length - 1].b;
      var start = numOr(d.start, NaN);
      if (!isFinite(start)) start = isFinite(med) ? med : (lo + hi) / 2;
      start = Math.round(start * Math.pow(10, f.dec)) / Math.pow(10, f.dec);
      var st = niceStep(hi - lo) / 20;
      if (f.dec === 0 && st < 1) st = 1;
      var lab = function (x) { return x.label != null ? H.plain(x.label) : fmtVal(x.a, f, loc) + "–" + fmtVal(x.b, f, loc); };
      var shareT = function (s) { var pc = s / (D.total || 1) * 100; return fmtAbs(pc, pc < 10 && Math.round(pc) !== pc ? 1 : 0, loc) + "%"; };
      var model = { kind: D.kind, bins: D.bins.map(function (x) { return [x.a, x.b, x.s]; }), vals: D.kind === "raw" ? D.vals.slice(0, 5000) : undefined };
      if (D.kind === "raw" && D.vals.length > 5000) { model.kind = "bins"; delete model.vals; }
      var unit = H.plain(d.unit);
      var medT = H.langT("Half are below {median}.").split("{median}");
      return '<div class="ias2d-fit-box" data-model="' + H.attrJSON(model) + '" data-sentence="' + H.esc(decodeEnt(H.plain(d.sentence))) + '" data-pre="' + H.esc(f.pre) + '" data-suf="' + H.esc(f.suf) + '" data-dec="' + f.dec + '" data-locale="' + H.esc(loc) + '" data-start="' + start + '" data-step="' + st + '"' +
        tAttrs(H, fitWords(H)) + ">" +
        '<p class="ias2d-fit-q" data-anim="none">' + H.esc(H.plain(d.question) || H.langT("Your number")) + "</p>" +
        '<div class="ias2d-fit-chart"><ol class="ias2d-fit-bars">' + D.bins.map(function (x) {
          return '<li class="ias2d-fit-bar" style="--h:' + Math.round(x.s / mx * 1000) / 10 + '%"><b>' + H.esc(shareT(x.s)) + '</b><i></i><span class="ias2d-sr">' + H.esc(lab(x)) + "</span></li>";
        }).join("") + '</ol><ol class="ias2d-fit-labs" aria-hidden="true">' + D.bins.map(function (x) { return "<li>" + H.esc(lab(x)) + "</li>"; }).join("") + "</ol></div>" +
        (unit ? '<p class="ias2d-fit-unit" data-anim="none">' + H.esc(unit) + "</p>" : "") +
        (isFinite(med) ? '<p class="ias2d-fit-med" data-anim="none">' + H.esc(medT[0]) + "<b>" + H.esc(fmtVal(med, f, loc)) + "</b>" + H.esc(medT.slice(1).join("")) + "</p>" : "") +
        sourceHTML(d, H) + "</div>";
    },
    init: initFit,
    css: FIT_CSS,
  });

  /* ═══════════════════════ 6. compare — "Compare places" ═══════════════════════ */
  var CMP_COLORS = ["var(--ias2d-accent)", "#3c6e8f", "var(--ias2d-g1)"];
  var COMPARE_CSS =
    ".ias2d-compare .ias2d-wrap{max-width:860px}" +
    ".ias2d-cmp{color:var(--ias2d-ink)}" +
    ".ias2d-cmp-prompt{font:700 1.2rem/1.3 var(--ias2d-head);margin:0 0 12px!important;color:inherit!important}" +
    ".ias2d-cmp-pick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0 0 12px}" +
    ".ias2d-cmp-pick .ias2d-lk-box{margin:0}" +
    ".ias2d-cmp-pick .ias2d-lk-lab{font:600 .9rem/1.3 var(--ias2d-body);display:flex;align-items:center;gap:6px}" +
    ".ias2d-cmp-pick .ias2d-lk-lab i{width:11px;height:11px;border-radius:50%;background:var(--c);flex:none}" +
    ".ias2d-cmp-pick .ias2d-lk-in{font-size:1rem!important;padding:9px 12px!important}" +
    ".ias2d-cmp-cols{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 16px;border:0;padding:0}" +
    ".ias2d-cmp-cols legend,.ias2d-cmp-cols>span{font-size:.9rem;color:var(--ias2d-muted);margin-right:4px;padding:0;float:left}" +
    ".ias2d-cmp-cols button{font:inherit;font-size:.92rem;min-height:40px;padding:6px 14px;border-radius:999px;border:1px solid var(--ias2d-line);background:var(--ias2d-card);color:var(--ias2d-card-ink)}" +
    ".ias2d-cmp-cols button[aria-pressed=true]{background:var(--ias2d-ink);color:var(--ias-sec-bg,#fff);border-color:var(--ias2d-ink)}" +
    ".ias2d-cmp-cols select{font:inherit;min-height:44px;padding:6px 10px;border-radius:8px;border:1px solid var(--ias2d-line);background:var(--ias2d-card);color:var(--ias2d-card-ink);max-width:100%}" +
    ".ias2d-cmp-sent{font-size:1.15rem!important;line-height:1.5;margin:0 0 12px!important;color:inherit!important}" +
    ".ias2d-cmp-sent b{font-weight:700}" +
    ".ias2d-cmp-col{margin:0 0 8px!important;font-size:.85rem!important;font-weight:700;letter-spacing:.02em;color:var(--ias2d-muted)!important}" +
    ".ias2d-cmp-bars{list-style:none;margin:0!important;padding:0!important;display:grid;gap:12px}" +
    ".ias2d-cmp-row{display:grid;grid-template-columns:minmax(90px,26%) minmax(0,1fr) auto;align-items:center;gap:10px;margin:0!important;color:inherit!important;font-size:1rem!important}" +
    ".ias2d-cmp-name{font-weight:600;overflow-wrap:anywhere}" +
    ".ias2d-cmp-track{position:relative;height:26px;background:var(--ias2d-rest);border-radius:4px}" +
    ".ias2d-cmp-track i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:var(--c);transition:width .5s ease}" +
    ".ias2d-cmp-track s{position:absolute;top:-7px;bottom:-7px;width:0;border-left:2px dashed var(--ias2d-ink);text-decoration:none}" +
    ".ias2d-cmp-val{font-weight:700;font-variant-numeric:tabular-nums;min-width:4.5em;text-align:right}" +
    ".ias2d-cmp-avg{margin:12px 0 0!important;font-size:.88rem!important;color:var(--ias2d-muted)!important;display:flex;align-items:center;gap:8px}" +
    ".ias2d-cmp-avg i{display:inline-block;width:0;height:16px;border-left:2px dashed var(--ias2d-ink)}" +
    "@media (max-width:600px){.ias2d-cmp-pick{grid-template-columns:1fr}.ias2d-cmp-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px}.ias2d-cmp-name{grid-column:1/-1}}" +
    "@media (prefers-reduced-motion:reduce){.ias2d-cmp-track i{transition:none}}";

  // model shared by render (from the parsed table) and init (read back from the table markup)
  function cmpModelFromTable(tb, loc) {
    return {
      cols: tb.head.map(function (h, ci) { var c = tb.cols[ci]; return { name: h, num: ci > 0 && c.num && !c.keep, avg: c.avg, avgt: c.num ? fmtVal(c.avg, c, loc) : "", min: c.min, max: c.max }; }),
      rows: tb.rows.map(function (r) { return { name: r[0].t, cells: r.map(function (cell, ci) { var c = tb.cols[ci]; return { v: cell.v, t: c.num && !c.keep && cell.v != null ? fmtVal(cell.v, c, loc) : cell.t }; }) }; }),
    };
  }
  function cmpDefaults(M, d) {
    var numCols = [];
    M.cols.forEach(function (c, i) { if (c.num) numCols.push(i); });
    var col = numCols[0];
    var want = d && d.column != null && d.column !== "" ? d.column : null;
    if (want != null) M.cols.forEach(function (c, i) { if (c.num && (keyOf(c.name) === keyOf(want) || String(i + 1) === String(want).trim())) col = i; });
    var hl = norm(d && d.highlight), first = 0;
    M.rows.forEach(function (r, i) { if (hl && norm(r.name) === hl) first = i; });
    var big = -1;
    if (col != null) M.rows.forEach(function (r, i) { if (i !== first && r.cells[col].v != null && (big < 0 || r.cells[col].v > M.rows[big].cells[col].v)) big = i; });
    if (big < 0) big = first === 0 ? 1 : 0;
    var picks = [first];
    if (M.rows[big] && big !== first) picks.push(big);
    return { col: col, picks: picks, numCols: numCols };
  }
  function ratioSentence(M, picks, ci, W) {
    var rows = picks.map(function (i) { return M.rows[i]; }).filter(Boolean);
    var say = function (r) { return { t: r.name + " (" + r.cells[ci].t + ")" }; };
    if (!rows.length || ci == null) return [];
    var fill = function (tpl, vals) {
      var out = [], re = /\{(a|b|n|avg)\}/g, last = 0, m;
      while ((m = re.exec(tpl))) { if (m.index > last) out.push({ s: tpl.slice(last, m.index) }); out.push({ b: vals[m[1]] }); last = re.lastIndex; }
      if (last < tpl.length) out.push({ s: tpl.slice(last) });
      return out;
    };
    var c = M.cols[ci];
    if (rows.length < 2) return fill(W.one, { a: say(rows[0]).t, avg: c.avgt });
    var A = rows[0], B = rows[1], a = A.cells[ci].v, b = B.cells[ci].v;
    if (a == null || b == null) return fill(W.one, { a: say(A).t, avg: c.avgt });
    if (a < b) { var tR = A; A = B; B = tR; var tv = a; a = b; b = tv; }
    var sa = say(A).t, sb = say(B).t;
    if (a === b || (b !== 0 && Math.abs(a - b) / Math.abs(b) < 0.02)) return fill(W.same, { a: sa, b: sb });
    if (b > 0 && a / b >= 1.5) return fill(W.times, { a: sa, b: sb, n: (Math.round(a / b * 10) / 10).toLocaleString(W.loc || "en-US") });
    if (b > 0) return fill(W.higher, { a: sa, b: sb, n: String(Math.round((a / b - 1) * 100)) });
    return fill(W.diff, { a: sa, b: sb, n: fmtVal(a - b, { pre: "", suf: "", dec: 1 }, W.loc) });
  }
  function cmpResultHTML(M, picks, ci, W) {
    if (ci == null) return "";
    var c = M.cols[ci], lo = Math.min(0, c.min), span = Math.max(1e-9, c.max - lo);
    var pc = function (v) { return Math.round(clampN((v - lo) / span, 0, 1) * 1000) / 10; };
    var sent = ratioSentence(M, picks, ci, W).map(function (p) { return p.s != null ? escA(p.s) : "<b>" + escA(p.b) + "</b>"; }).join("");
    var avgL = isFinite(c.avg) ? pc(c.avg) : null;
    return '<p class="ias2d-cmp-sent">' + sent + "</p>" +
      '<p class="ias2d-cmp-col">' + escA(c.name) + "</p>" +
      '<ul class="ias2d-cmp-bars">' + picks.map(function (ri, k) {
        var r = M.rows[ri];
        if (!r) return "";
        var v = r.cells[ci].v;
        return '<li class="ias2d-cmp-row" style="--c:' + CMP_COLORS[k % 3] + '"><span class="ias2d-cmp-name">' + escA(r.name) + '</span><span class="ias2d-cmp-track" aria-hidden="true"><i style="width:' + (v == null ? 0 : pc(v)) + '%"></i>' +
          (avgL != null ? '<s style="left:' + avgL + '%"></s>' : "") + '</span><span class="ias2d-cmp-val">' + escA(r.cells[ci].t || "–") + "</span></li>";
      }).join("") + "</ul>" +
      (avgL != null ? '<p class="ias2d-cmp-avg"><i aria-hidden="true"></i>' + escA(W.avg + ": " + c.avgt) + "</p>" : "");
  }
  function cmpWords() {
    return {
      avg: "Average", place: "Place", cmpby: "Compare by", nomatch: "No match", results: "suggestions", eg: "e.g.", optional: "optional",
      times: "{a} is {n} times {b}.", higher: "{a} is {n}% higher than {b}.", same: "{a} and {b} are about the same.", diff: "{a} is {n} more than {b}.", one: "{a}; the average is {avg}.",
    };
  }
  // accessible combobox over row names (same pattern as lookup); onPick(index or -1 when cleared)
  function makeCombo(R, o) {
    var wrapB = R.mk("div", "ias2d-lk-box");
    var lab = R.mk("label", "ias2d-lk-lab", { "for": o.id });
    if (o.color) { var dot = R.mk("i", "", { "aria-hidden": "true" }); lab.style.setProperty("--c", o.color); lab.appendChild(dot); }
    lab.appendChild(document.createTextNode(o.label));
    var inp = R.mk("input", "ias2d-lk-in", { id: o.id, type: "text", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": o.id + "-list", autocomplete: "off", spellcheck: "false" });
    if (o.placeholder) inp.setAttribute("placeholder", o.placeholder);
    var list = R.mk("ul", "ias2d-lk-list", { id: o.id + "-list", role: "listbox", "aria-label": o.label });
    list.hidden = true;
    var hint = R.mk("p", "ias2d-lk-hint", { "aria-live": "polite", id: o.id + "-h" });
    inp.setAttribute("aria-describedby", hint.id);
    wrapB.appendChild(lab); wrapB.appendChild(inp); wrapB.appendChild(list); wrapB.appendChild(hint);
    var names = o.names.map(function (n) { return { name: n, n: norm(n) }; });
    var opts = [], sel = -1, cur = -1;
    function close() { list.hidden = true; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); sel = -1; }
    function matches(qv) {
      var qn = norm(qv);
      if (!qn) return [];
      var a = [], c = [];
      names.forEach(function (r, i) { var k = r.n.indexOf(qn); if (k === 0) a.push(i); else if (k > 0) c.push(i); });
      return a.concat(c).slice(0, 8);
    }
    function mark(i) {
      sel = i;
      opts.forEach(function (x, k) { x.setAttribute("aria-selected", k === i ? "true" : "false"); });
      if (i >= 0 && opts[i]) { inp.setAttribute("aria-activedescendant", opts[i].id); try { opts[i].scrollIntoView({ block: "nearest" }); } catch (e) {} }
    }
    function pick(i, quiet) {
      cur = i;
      inp.value = i >= 0 ? names[i].name : "";
      close();
      hint.textContent = "";
      if (!quiet) o.onPick(i);
    }
    function suggest() {
      var m = matches(inp.value);
      list.textContent = "";
      opts = m.map(function (ri, k) {
        var li = R.mk("li", "", { role: "option", id: o.id + "-o" + k, "aria-selected": "false" });
        li.textContent = names[ri].name;
        li.__ri = ri;
        li.addEventListener("mousedown", function (e) { e.preventDefault(); });
        li.addEventListener("click", function () { pick(ri); });
        list.appendChild(li);
        return li;
      });
      list.hidden = !opts.length;
      inp.setAttribute("aria-expanded", opts.length ? "true" : "false");
      sel = -1;
      inp.removeAttribute("aria-activedescendant");
      hint.textContent = inp.value.trim() && !opts.length ? o.nomatch : opts.length ? opts.length + " " + o.results : "";
    }
    inp.addEventListener("input", suggest);
    inp.addEventListener("blur", function () {
      setTimeout(function () {
        close();
        if (!inp.value.trim()) { if (cur >= 0 && o.optional) pick(-1); else if (cur >= 0) inp.value = names[cur].name; }
        else if (cur < 0 || norm(inp.value) !== names[cur].n) { var ex = names.map(function (r) { return r.n; }).indexOf(norm(inp.value)); if (ex >= 0) pick(ex); else inp.value = cur >= 0 ? names[cur].name : ""; }
        hint.textContent = "";
      }, 150);
    });
    inp.addEventListener("keydown", function (e) {
      var k = e.key;
      if (k === "ArrowDown") { e.preventDefault(); if (list.hidden) suggest(); if (opts.length) mark((sel + 1) % opts.length); }
      else if (k === "ArrowUp") { e.preventDefault(); if (opts.length) mark(sel <= 0 ? opts.length - 1 : sel - 1); }
      else if (k === "Enter") {
        e.preventDefault();
        if (sel >= 0 && opts[sel]) return pick(opts[sel].__ri);
        if (!inp.value.trim() && o.optional) return pick(-1);
        var qn = norm(inp.value), ex = -1;
        names.forEach(function (r, i) { if (ex < 0 && r.n === qn) ex = i; });
        if (ex < 0) ex = matches(inp.value)[0];
        if (ex != null && ex >= 0) pick(ex); else hint.textContent = o.nomatch;
      } else if (k === "Escape") { if (!list.hidden) { e.preventDefault(); close(); } }
    });
    return { el: wrapB, input: inp, set: function (i) { pick(i, true); }, get: function () { return cur; } };
  }
  function initCompare(b, R) {
    var box = R.q(b.el, ".ias2d-cmp");
    if (!box) return;
    var t = R.q(box, "table"), tb = t && t.tBodies[0];
    if (!tb) return;
    var uid = b.el.getAttribute("data-uid") || "ias2d-x-";
    var ths = R.qa(t, "thead th");
    var M = {
      cols: ths.map(function (th, i) { return { name: th.textContent.trim(), num: i > 0 && th.hasAttribute("data-avg"), avg: th.hasAttribute("data-avg") ? Number(th.getAttribute("data-avg")) : NaN, avgt: th.getAttribute("data-avgt") || "", min: Number(th.getAttribute("data-min")) || 0, max: Number(th.getAttribute("data-max")) || 0 }; }),
      rows: R.qa(tb, "tr").map(function (tr) {
        var cells = Array.prototype.slice.call(tr.children).map(function (c) { var v = c.getAttribute("data-v"); return { t: c.textContent.trim(), v: v != null && v !== "" ? Number(v) : null }; });
        return { name: cells[0] ? cells[0].t : "", cells: cells };
      }),
    };
    var W = {};
    var w0 = cmpWords();
    Object.keys(w0).forEach(function (k) { W[k] = T(box, k, w0[k]); });
    W.loc = box.getAttribute("data-locale") || "en-US";
    var picks = (box.getAttribute("data-picks") || "").split(",").filter(function (x) { return x !== ""; }).map(Number);
    var col = box.getAttribute("data-col") === "" ? null : Number(box.getAttribute("data-col"));
    var out = R.q(box, ".ias2d-cmp-res");
    var slots = [picks[0] != null ? picks[0] : -1, picks[1] != null ? picks[1] : -1, picks[2] != null ? picks[2] : -1];
    function draw() {
      var ps = slots.filter(function (x) { return x >= 0; });
      out.innerHTML = cmpResultHTML(M, ps, col, W); // every text in it is escaped (escA)
    }
    var pickBox = R.mk("div", "ias2d-cmp-pick");
    var names = M.rows.map(function (r) { return r.name; });
    var combos = [0, 1, 2].map(function (k) {
      var cb = makeCombo(R, {
        id: uid + "cmp" + k, label: W.place + " " + (k + 1) + (k === 2 ? " (" + W.optional + ")" : ""), names: names, color: CMP_COLORS[k],
        optional: k > 0, nomatch: W.nomatch, results: W.results, placeholder: k === 2 ? (function () { for (var e = 0; e < names.length; e++) if (slots.indexOf(e) < 0) return W.eg + " " + names[e]; return ""; })() : "",
        onPick: function (i) { slots[k] = i; draw(); },
      });
      if (slots[k] >= 0) cb.set(slots[k]);
      pickBox.appendChild(cb.el);
      return cb;
    });
    var prompt = R.q(box, ".ias2d-cmp-prompt");
    box.insertBefore(pickBox, prompt ? prompt.nextSibling : box.firstChild);
    var numCols = [];
    M.cols.forEach(function (c, i) { if (c.num) numCols.push(i); });
    if (numCols.length > 1) {
      var grp;
      if (numCols.length <= 4) {
        grp = R.mk("div", "ias2d-cmp-cols", { role: "group", "aria-label": W.cmpby });
        var gl = R.mk("span", "", { "aria-hidden": "true" }); gl.textContent = W.cmpby; grp.appendChild(gl);
        var btns = numCols.map(function (ci) {
          var bt = R.mk("button", "", { type: "button", "aria-pressed": ci === col ? "true" : "false" });
          bt.textContent = M.cols[ci].name;
          bt.addEventListener("click", function () { col = ci; btns.forEach(function (x, k) { x.setAttribute("aria-pressed", numCols[k] === ci ? "true" : "false"); }); draw(); });
          grp.appendChild(bt);
          return bt;
        });
      } else {
        grp = R.mk("div", "ias2d-cmp-cols");
        var sl = R.mk("label", "", { "for": uid + "cmp-col" }); sl.textContent = W.cmpby;
        var sel = R.mk("select", "", { id: uid + "cmp-col" });
        numCols.forEach(function (ci) { var op = R.mk("option", "", { value: String(ci) }); op.textContent = M.cols[ci].name; if (ci === col) op.selected = true; sel.appendChild(op); });
        sel.addEventListener("change", function () { col = Number(sel.value); draw(); });
        grp.appendChild(sl); grp.appendChild(sel);
      }
      box.insertBefore(grp, pickBox.nextSibling);
    }
    out.setAttribute("aria-live", "polite");
    draw();
  }

  register({
    name: "compare",
    file: FILE,
    label: "Compare places",
    listName: "Compare places",
    add: {
      id: "compare", label: "Compare places", group: "data", desc: "Readers pick 2 or 3 places and see them side by side with the average.",
      icon: SVG('<path d="M4 6h12M4 12h16M4 18h8"/><path d="M14 3v18" stroke-dasharray="2 2"/>'),
    },
    newData: function () {
      var towns = ["Riverton", "Oak Hill", "Millbrook", "Fairview", "Lakeside", "Cedar Falls", "Brookside", "Westfield"];
      var fl = [12.6, 3.1, 27.8, 0.9, 18.5, 6.2, 9.7, 2.3], homes = [4210, 2950, 1870, 3620, 2240, 1580, 1310, 2760], rent = [1240, 1115, 990, 1305, 1180, 925, 1010, 1420];
      var lines = ["[Town]\t[Homes flooded (%)]\t[Homes]\t[Median rent]"];
      towns.forEach(function (t, i) { lines.push("[" + t + "]\t" + fl[i].toFixed(1) + "%\t" + homes[i].toLocaleString("en-US") + "\t$" + rent[i].toLocaleString("en-US")); });
      return { prompt: "[Compare your town with others]", csv: lines.join("\n"), highlight: "[Riverton]", column: "", source: "Source: [where the data comes from]" };
    },
    summary: function (d) {
      var tb = table(d.csv), M = cmpModelFromTable(tb, "en-US"), D = cmpDefaults(M, d);
      if (tb.rows.length < 2) return "Readers compare 2 or 3 places side by side. Paste a table (first column = place) with at least 2 rows.";
      if (!D.numCols.length) return "Please check: the table has no column of numbers to compare.";
      return "Readers compare 2 or 3 of " + tb.rows.length + " places by " + (D.numCols.length === 1 ? "“" + M.cols[D.col].name + "”" : D.numCols.length + " columns") + "; starts with " + D.picks.map(function (i) { return M.rows[i].name; }).join(" and ") + ".";
    },
    fields: [
      { k: "prompt", label: "Question above the boxes" },
      { k: "csv", label: "Table (paste from a spreadsheet; first column = place)", type: "textarea" },
      { k: "highlight", label: "Place shown first (optional)" },
      { k: "column", label: "Column shown first (heading, optional)" },
      { k: "source", label: "Source line" },
      { k: "link", label: "Source link (optional)" },
    ],
    render: function (d, p, section, H) {
      var tb = table(d.csv);
      if (!tb.head.length) return '<p class="ias2d-dx-empty">' + H.esc(H.langT("[Paste your table here]")) + "</p>";
      var loc = tableLocale(d, tb), M = cmpModelFromTable(tb, loc), D = cmpDefaults(M, d);
      var w0 = cmpWords(), W = {};
      Object.keys(w0).forEach(function (k) { W[k] = H.langT(w0[k]); });
      W.loc = loc;
      var allLbl = H.langT("All places") + " (" + tb.rows.length + ")";
      return '<div class="ias2d-cmp" data-picks="' + D.picks.join(",") + '" data-col="' + (D.col == null ? "" : D.col) + '" data-locale="' + H.esc(loc) + '"' + tAttrs(H, w0) + ">" +
        (d.prompt ? '<p class="ias2d-cmp-prompt" data-anim="none">' + H.esc(H.plain(d.prompt)) + "</p>" : "") +
        '<div class="ias2d-cmp-res">' + cmpResultHTML(M, D.picks, D.col, W) + "</div>" +
        '<details class="ias2d-lk-all"><summary>' + H.esc(allLbl) + '</summary><div class="ias2d-dt">' + tableHTML(tb, d, H, p, { caption: allLbl, stats: true }) + "</div></details>" +
        sourceHTML(d, H) + "</div>";
    },
    init: initCompare,
    css: COMPARE_CSS, // the search boxes reuse the lookup styles (.ias2d-lk-*, injected with the lookup block)
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseCSV: parseCSV, parseNum: parseNum, table: table, compileFormula: compileFormula, parseGroups: parseGroups, fmtVal: fmtVal, unitsLayout: unitsLayout, parseDist: parseDist, pctOf: pctOf, medianOf: medianOf, rangeOf: rangeOf, ratioSentence: ratioSentence, cmpModelFromTable: cmpModelFromTable, cmpDefaults: cmpDefaults, cmpWords: cmpWords };
  }
})();
