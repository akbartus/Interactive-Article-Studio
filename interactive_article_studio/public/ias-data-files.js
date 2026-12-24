/* ias-data-files.js — data story, spreadsheet and PDF readers, source files, Audio › Use article text
 * One file instead of 5 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-datastory.js, ias-xlsx.js, ias-pdf.js, ias-files.js, ias-audio-text.js
 */

/* ===== was ias-datastory.js ===== */
try {
/* ias-datastory.js — "Data → story" mode for the AI draft dialog (plain JS, classic script).
 *
 * Paste a table (CSV / TSV / semicolons) or "label: number" lines. The studio
 *   1. parses it (own CSV parser: quotes, header detection, numeric columns, $ / % / (negative)),
 *   2. computes the key facts deterministically in JS (total, largest, smallest, share, rank,
 *      ratio, average; with a comparison column: change, percent change, biggest rise / fall),
 *   3. lets Gemma (IAS.ai, local) write headline, dek and paragraphs from those facts ONLY —
 *      or writes them without AI from the same facts,
 *   4. checks every number in the text against the computed facts and flags the rest,
 *   5. builds the article with the data templates' tools: stat cards, bar-grow bars and a
 *      3D chart (api.charts.column / bar) with the real numbers.
 * AI-written sections get section.ai (ias-trust.js) with the flagged numbers, so they show
 * "Needs review" / "Check numbers" until an editor signs them off.
 *
 *   IAS.dataStory.parse(text) → {header, rows, numeric:[colIdx], labelCol}
 *   IAS.dataStory.facts(table, opts) → {facts:[{id,text}], rows, ...}
 *   IAS.dataStory.check(text, facts) → [numbers not in the facts]
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.dataStory) return;

  var EXAMPLE = [
    "Department,Budget 2024 ($m),Budget 2025 ($m)",
    "Police,398.2,412.5",
    "Fire,151.0,158.4",
    "Parks,62.3,58.9",
    "Libraries,24.8,26.1",
    "Public works,210.4,233.7",
    "Health,88.5,97.2",
    "Housing,71.9,69.4",
    "Transit,180.6,192.3",
  ].join("\n");

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null || attrs[k] === false) continue;
      if (k === "text") e.textContent = attrs[k];
      else if (k === "html") e.innerHTML = attrs[k];
      else e.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function toast(msg, kind) { try { IAS.toast && IAS.toast(msg, { kind: kind || "info" }); } catch (e) {} }

  /* ───────────────────────── parsing ───────────────────────── */
  function detectDelim(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 8);
    var best = null, bestScore = 0;
    ["\t", ";", ",", "|"].forEach(function (d) {
      var counts = lines.map(function (l) { return splitLine(l, d).length - 1; });
      var min = Math.min.apply(null, counts), max = Math.max.apply(null, counts);
      if (min < 1) return;
      var score = min * 10 - (max - min) + (d === "\t" ? 5 : 0);
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }
  function splitLine(line, d) { return parseRows(line, d)[0] || []; }
  function parseRows(text, d) {
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"' && cell.trim() === "") { q = true; cell = ""; }
      else if (c === d) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.map(function (r) { return r.map(function (x) { return x.trim(); }); }).filter(function (r) { return r.some(function (x) { return x !== ""; }); });
  }
  // "1,234.5" "$12" "18%" "(3.2)" "−4" → {n, pct, cur, dec}
  function parseNum(s) {
    var t = String(s == null ? "" : s).trim().replace(/−/g, "-").replace(/\s/g, "");
    if (!t) return null;
    var neg = /^\(.*\)$/.test(t);
    if (neg) t = t.slice(1, -1);
    var m = t.match(/^([-+]?)([$€£¥]?)(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?(%?)$/);
    if (!m || (!m[3] && !m[4])) return null;
    var n = parseFloat((m[3] || "0").replace(/,/g, "") + (m[4] || ""));
    if (m[1] === "-" || neg) n = -n;
    return { n: n, pct: !!m[5], cur: m[2] || "", dec: m[4] ? m[4].length - 1 : 0 };
  }
  function parse(text) {
    text = String(text || "").replace(/^﻿/, "").trim();
    if (!text) return null;
    var d = detectDelim(text);
    var rows;
    if (d) rows = parseRows(text, d);
    else {
      // "label: number" / "label – number" / bare numbers, one per line
      rows = [];
      text.split(/\r?\n/).forEach(function (l, i) {
        l = l.trim();
        if (!l) return;
        var m = l.match(/^(.*?)[\s:=–—-]+([-+(]?[$€£¥]?\d[\d,]*(?:\.\d+)?%?\)?)\s*$/);
        if (m && m[1].trim()) rows.push([m[1].trim().replace(/[:=–—-]+$/, "").trim(), m[2]]);
        else if (parseNum(l)) rows.push([String(i + 1), l]);
      });
      if (rows.length) rows.unshift(["Item", "Value"]);
      d = "lines";
    }
    if (rows.length < 2) return null;
    var w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    rows = rows.map(function (r) { while (r.length < w) r.push(""); return r.slice(0, w); });
    // header: the first row is not numeric where the rows below are
    var body = rows.slice(1);
    var numericIn = function (rs, c) {
      var ne = rs.filter(function (r) { return r[c] !== ""; });
      return ne.length ? ne.filter(function (r) { return parseNum(r[c]); }).length / ne.length : 0;
    };
    var hasHeader = false;
    for (var c = 0; c < w; c++) {
      if (numericIn(body, c) >= 0.8 && !parseNum(rows[0][c])) hasHeader = true;
    }
    if (!hasHeader && rows[0].every(function (x) { return x && !parseNum(x); }) && body.some(function (r) { return r.some(function (x) { return parseNum(x); }); })) hasHeader = true;
    var header = hasHeader ? rows[0].map(function (x, i) { return x || "Column " + (i + 1); }) : rows[0].map(function (x, i) { return "Column " + (i + 1); });
    var data = hasHeader ? body : rows;
    var numeric = [];
    for (c = 0; c < w; c++) if (numericIn(data, c) >= 0.8) numeric.push(c);
    var isYearCol = function (c) { return data.every(function (r) { var p = parseNum(r[c]); return p && p.dec === 0 && !p.cur && !p.pct && p.n >= 1800 && p.n <= 2200 && !/,/.test(r[c]); }); };
    var labelCol = -1;
    for (c = 0; c < w; c++) if (numeric.indexOf(c) < 0) { labelCol = c; break; }
    if (labelCol < 0 && numeric.length > 1 && isYearCol(numeric[0])) { labelCol = numeric[0]; numeric = numeric.slice(1); }
    return { header: header, rows: data, numeric: numeric, labelCol: labelCol, delim: d, hasHeader: hasHeader };
  }

  /* ───────────────────────── facts (computed, never by the model) ───────────────────────── */
  function unitGuess(table, col) {
    var hd = table.header[col] || "";
    var cur = "", pct = false, dec = 0;
    table.rows.forEach(function (r) { var p = parseNum(r[col]); if (p) { if (p.cur) cur = p.cur; if (p.pct) pct = true; dec = Math.max(dec, p.dec); } });
    if (!cur) { var m = hd.match(/[$€£¥]/); if (m) cur = m[0]; }
    if (/%|percent/i.test(hd)) pct = true;
    var scale = /\bbillions?\b|\bbn\b|\$b\b|\(b\)/i.test(hd) ? " billion" : /\bmillions?\b|\$m\b|\(m\)|\bmn\b|\bm\)/i.test(hd) ? " million" : /\bthousands?\b|\(k\)|\$k\b/i.test(hd) ? " thousand" : "";
    return { prefix: cur, suffix: pct ? "%" : scale, decimals: Math.min(2, dec) };
  }
  function cleanName(s) { return String(s || "").replace(/\s*\((?:[^)]*)\)\s*/g, " ").replace(/\s+/g, " ").trim(); }
  function makeFmt(u) {
    return function (v, extraDec, signed) {
      var d = extraDec != null ? extraDec : u.decimals;
      var a = Math.abs(v);
      var s = a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
      var sign = v < 0 ? "-" : signed && v > 0 ? "+" : "";
      return sign + u.prefix + s + u.suffix;
    };
  }
  function pctStr(v, signed) {
    var s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return (v < 0 ? "-" : signed && v > 0 ? "+" : "") + s + "%";
  }
  function facts(table, o) {
    o = o || {};
    var vc = o.valueCol, cc = o.compareCol;
    var u = o.unit || unitGuess(table, vc);
    var fmt = makeFmt(u);
    var lc = table.labelCol;
    var rows = table.rows.map(function (r, i) {
      var v = parseNum(r[vc]);
      var c = cc != null && cc >= 0 ? parseNum(r[cc]) : null;
      return v ? { label: lc >= 0 ? r[lc] || "Row " + (i + 1) : "Row " + (i + 1), v: v.n, c: c ? c.n : null } : null;
    }).filter(Boolean);
    if (rows.length < 2) return null;
    var vName = cleanName(table.header[vc]) || "Value";
    var cName = cc != null && cc >= 0 ? cleanName(table.header[cc]) : "";
    var lName = lc >= 0 ? cleanName(table.header[lc]).toLowerCase() || "item" : "item";
    var additive = u.suffix !== "%";
    var sorted = rows.slice().sort(function (a, b) { return b.v - a.v; });
    var sum = rows.reduce(function (s, r) { return s + r.v; }, 0);
    var max = sorted[0], min = sorted[sorted.length - 1];
    var F = [];
    var id = 0;
    function add(text, key) { F.push({ id: "F" + ++id, key: key || "", text: text }); }
    if (additive) add("Total " + vName + ": " + fmt(sum) + ".", "total");
    add(max.label + " is the largest: " + fmt(max.v) + (additive && sum > 0 ? ", " + pctStr((max.v / sum) * 100) + " of the total" : "") + ".", "max");
    add(min.label + " is the smallest: " + fmt(min.v) + (additive && sum > 0 ? ", " + pctStr((min.v / sum) * 100) + " of the total" : "") + ".", "min");
    add("Ranking by " + vName + ": " + sorted.slice(0, Math.min(3, sorted.length)).map(function (r, i) { return (i + 1) + ". " + r.label + " (" + fmt(r.v) + ")"; }).join(", ") + ".", "rank");
    if (min.v > 0) add(max.label + " is " + (max.v / min.v).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " times the size of " + min.label + ".", "ratio");
    add("Average per " + lName + ": " + fmt(sum / rows.length, Math.min(2, u.decimals + 1)) + " across " + rows.length + " " + lName + (rows.length === 1 ? "" : "s") + ".", "avg");
    var change = null;
    if (cName && rows.every(function (r) { return r.c != null; })) {
      var sumC = rows.reduce(function (s, r) { return s + r.c; }, 0);
      rows.forEach(function (r) { r.d = r.v - r.c; r.p = r.c ? (r.d / Math.abs(r.c)) * 100 : 0; });
      var byD = rows.slice().sort(function (a, b) { return b.d - a.d; });
      var byP = rows.slice().sort(function (a, b) { return b.p - a.p; });
      if (additive) add("Total " + vName + " vs " + cName + ": " + fmt(sumC) + " then, " + fmt(sum) + " now, a change of " + fmt(sum - sumC, null, true) + " (" + pctStr(sumC ? ((sum - sumC) / Math.abs(sumC)) * 100 : 0, true) + ").", "totalchange");
      var up = byD[0], down = byD[byD.length - 1];
      add(up.label + " has the biggest " + (up.d >= 0 ? "increase" : "change") + ": " + fmt(up.d, null, true) + " (" + pctStr(up.p, true) + "), from " + fmt(up.c) + " to " + fmt(up.v) + ".", "up");
      if (down !== up) add(down.label + (down.d < 0 ? " has the biggest decrease: " : " has the smallest increase: ") + fmt(down.d, null, true) + " (" + pctStr(down.p, true) + "), from " + fmt(down.c) + " to " + fmt(down.v) + ".", "down");
      if (byP[0] !== up) add(byP[0].label + " has the biggest percent increase: " + pctStr(byP[0].p, true) + ".", "pctup");
      var g = rows.filter(function (r) { return r.d > 0; }).length, s2 = rows.filter(function (r) { return r.d < 0; }).length;
      add(g + " of " + rows.length + " " + lName + "s grew and " + s2 + " shrank.", "count");
      change = { sumC: sumC, pct: sumC ? ((sum - sumC) / Math.abs(sumC)) * 100 : 0, up: up, down: down };
    }
    add("All values (" + vName + "): " + sorted.map(function (r) { return r.label + " " + fmt(r.v); }).join("; ") + ".", "all");
    if (cName && change) add("All values (" + cName + "): " + rows.map(function (r) { return r.label + " " + fmt(r.c); }).join("; ") + ".", "allc");
    return { facts: F, rows: rows, sorted: sorted, sum: sum, max: max, min: min, unit: u, fmt: fmt, vName: vName, cName: cName, lName: lName, additive: additive, change: change, pctStr: pctStr };
  }

  /* ───────────────────────── number check ───────────────────────── */
  function canon(raw) {
    var n = parseFloat(String(raw).replace(/,/g, ""));
    return isFinite(n) ? String(+n.toFixed(4)) : null;
  }
  function numbersIn(text) {
    var out = [];
    String(text || "").replace(/\d[\d,]*(?:\.\d+)?/g, function (m) {
      var raw = m.replace(/[.,]+$/, "");
      var c = canon(raw);
      if (c != null) out.push({ raw: raw, n: c });
      return m;
    });
    return out;
  }
  function check(text, F, extra) {
    var have = {};
    F.facts.forEach(function (f) { numbersIn(f.text).forEach(function (x) { have[x.n] = 1; }); });
    numbersIn(extra || "").forEach(function (x) { have[x.n] = 1; });
    var bad = [];
    numbersIn(text).forEach(function (x) { if (!have[x.n] && bad.indexOf(x.raw) < 0) bad.push(x.raw); });
    return bad;
  }

  /* ───────────────────────── writing ───────────────────────── */
  var SYSTEM = "You are a careful data reporter. Write a short news story using ONLY the numbered facts given. " +
    "Every number you write must appear exactly as written in the facts (same digits, same rounding, same units). " +
    "Do not calculate new numbers. Do not invent causes, quotes, dates or context the facts do not state. Plain, neutral newsroom style. " +
    "Reply with JSON only: {\"title\":\"headline, max 12 words\",\"dek\":\"one sentence\",\"paragraphs\":[\"...\",\"...\",\"...\"]}";
  function messages(F, topic) {
    return [
      { role: "system", content: SYSTEM },
      { role: "user", content: (topic ? "Topic: " + topic + "\n" : "") + "Facts:\n" + F.facts.map(function (f) { return "- " + f.id + ": " + f.text; }).join("\n") },
    ];
  }
  function strip(t) { return String(t || "").replace(/\.$/, ""); }
  function factText(F, key) { var f = F.facts.filter(function (x) { return x.key === key; })[0]; return f ? f.text : ""; }
  // deterministic story from the same facts (no AI)
  function writePlain(F, topic) {
    var subject = topic || F.vName;
    var title = F.change && F.additive
      ? cap(F.vName) + " " + (F.change.pct >= 0 ? "rises" : "falls") + " " + F.pctStr(Math.abs(F.change.pct)) + "; " + F.max.label + " stays largest"
      : F.max.label + " leads " + subject.toLowerCase();
    var dek = F.additive ? factText(F, "total") + " " + factText(F, "max") : factText(F, "max");
    var p = [];
    p.push([factText(F, "max"), factText(F, "min"), factText(F, "ratio")].filter(Boolean).join(" "));
    p.push([factText(F, "rank"), factText(F, "avg")].filter(Boolean).join(" "));
    if (F.change) p.push([factText(F, "totalchange"), factText(F, "up"), factText(F, "down"), factText(F, "count")].filter(Boolean).join(" "));
    return { title: title, dek: dek, paragraphs: p.filter(Boolean) };
  }
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
  function parseStory(out) {
    var j = null;
    try { j = IAS.ai && IAS.ai.parse ? IAS.ai.parse(out).json : JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); } catch (e) {}
    if (!j || typeof j !== "object") return null;
    var paras = Array.isArray(j.paragraphs) ? j.paragraphs : typeof j.body === "string" ? j.body.split(/\n+/) : [];
    paras = paras.map(function (x) { return String(x || "").trim(); }).filter(Boolean).slice(0, 6);
    if (!j.title || !paras.length) return null;
    return { title: String(j.title).trim(), dek: String(j.dek || "").trim(), paragraphs: paras };
  }
  async function writeAI(F, topic, key, onStatus) {
    var A = IAS.ai;
    if (!A || !A.generate) throw new Error("The local AI module is not loaded.");
    if (!navigator.gpu) throw new Error("This browser can't run the AI (it needs a recent Chrome or Edge on a computer). Use “Write without AI”.");
    if (A.isBusy && A.isBusy()) throw new Error("The AI model is busy. Try again in a moment.");
    if (!(A.loaded && A.loaded() === key)) {
      if (A.hasModel && !(await A.hasModel(key))) throw new Error("The AI isn’t set up on this computer yet. Use “Write without AI”, or set it up once (a one-time download of about " + ((IAS.ai.models && IAS.ai.models[key] && IAS.ai.models[key].size) || "3–5 GB") + ") from “Draft from my text”.");
      onStatus("Loading the AI model…");
      await A.loadText(key, function (pc) { onStatus("Loading the AI model… " + pc + "%"); });
    }
    onStatus("Writing the story from the facts…");
    var out = await A.generate(messages(F, topic), function (t) { onStatus("Writing the story… " + t.length + " characters"); }, 700, { stop: A.jsonDone });
    var s = parseStory(out);
    if (!s) throw new Error("The model's answer could not be read. Try again, or use “Write without AI”.");
    return s;
  }

  /* ───────────────────────── build the article ───────────────────────── */
  function aiMark(idx, flags, model) {
    try {
      var s = articleStructure.sections[idx]; // eslint-disable-line no-undef
      if (!s) return;
      s.ai = { text: true, pictures: false, model: model, source: "data story", at: new Date().toISOString(), review: "needs", reviewedBy: null, reviewedAt: null };
      if (flags && flags.length) s.ai.flags = flags.slice(0, 30);
    } catch (e) {}
  }
  function paraHtml(t) { return "<p>" + esc(t) + "</p>"; }
  async function build(F, story, o) {
    if (!IAS.templates || !IAS.templates.register) { toast("The studio is still starting. Try again in a moment.", "warning"); return false; }
    if (IAS.templates.ready) await IAS.templates.ready;
    var u = F.unit;
    // charts and number cards use the short newsroom unit ($412.5m); the text keeps "million"
    var su = ({ " million": "m", " billion": "bn", " thousand": "k" })[u.suffix] || u.suffix;
    var model = o.ai ? o.model : null;
    var source = o.source || "[Source of the table]";
    IAS.templates.register({
      id: "ai-data-story",
      title: story.title,
      category: "Data",
      description: "Data story built from your table.",
      hidden: true,
      landing: "publish",
      build: async function (api) {
        api.setProjectName(story.title);
        if (api.setMotionStyle) await api.setMotionStyle("calm");
        var data = F.sorted.map(function (r) { return [r.label, r.v]; });
        var has3D = false;
        if (api.charts && typeof api.charts.column === "function") {
          api.log("Building the 3D chart");
          if (api.setMood) try { api.setMood("data-newsroom"); } catch (e) {}
          api.setLighting("studio", { intensity: 0.72, envIntensity: 0.35, area: 14, center: [0, 1.5, 0], elevation: 55, azimuth: 20 });
          api.setSky("#e3e7e7");
          api.setGrid(false);
          api.addGround({ size: 40, color: "#cfd4d3", roughness: 0.95 });
          api.setSlideStyle({ background: "#ffffff", opacity: 95, width: 34, position: "right", textColor: "#1b1a17" });
          var chartFn = data.length <= 10 ? api.charts.column : api.charts.bar;
          var chart = await chartFn(data, { position: [0, 0, 0], width: 7, depth: 1.6, height: 4 }, {
            title: F.vName, subtitle: o.topic || "", source: "Source: " + source, highlight: F.max.label,
            prefix: u.prefix, suffix: su, decimals: u.decimals, sorted: false, theme: "light",
          });
          if (chart) {
            has3D = true;
            api.addCameraPath("Chart walk", {
              type: "keyframes", frames: 300, ease: "inOut",
              keys: [
                { position: [0, 2.3, 6.4], lookAt: [0, 2, 0] },
                { position: [-2.0, 1.7, 3.6], lookAt: [-1.2, 1.5, 0] },
                { position: [0, 2.3, 6.0], lookAt: [0, 2, 0] },
              ],
            });
            // captions are computed facts (not AI)
            api.addSlides("Chart walk", [
              { frame: 10, duration: 90, html: "<h2>" + esc(F.vName) + "</h2><p>" + esc(F.facts[0].text) + "</p>" },
              { frame: 130, duration: 90, html: "<p>" + esc(F.facts.filter(function (f) { return f.key === "max"; })[0].text) + "</p>" },
              { frame: 240, duration: 50, html: "<p>" + esc(F.facts.filter(function (f) { return f.key === "min"; })[0].text) + "</p>" },
            ]);
          }
        }
        await api.setTitleCard({ kicker: "Data story", title: story.title, dek: story.dek, byline: "By [Your name] · Data: " + source, background: "#f5f3ee" });
        if (o.ai) aiMark(0, o.flags.title, model);
        // headline numbers (computed)
        var items = [];
        if (F.additive) items.push({ value: +F.sum.toFixed(u.decimals), prefix: u.prefix, suffix: su, decimals: u.decimals, label: "Total " + F.vName, locale: "en-US" });
        items.push({ value: +F.max.v.toFixed(u.decimals), prefix: u.prefix, suffix: su, decimals: u.decimals, label: F.max.label + " (largest)", locale: "en-US" });
        if (F.change && F.additive) items.push({ value: +F.change.pct.toFixed(1), suffix: "%", decimals: 1, label: "change vs " + F.cName });
        else items.push({ value: +F.min.v.toFixed(u.decimals), prefix: u.prefix, suffix: su, decimals: u.decimals, label: F.min.label + " (smallest)", locale: "en-US" });
        await api.addStats({ title: "Key numbers", background: "#ffffff", items: items });
        var paras = story.paragraphs.slice();
        var i1 = await api.addSection("text", { title: "What the numbers show", background: "#f5f3ee", html: paraHtml(paras.shift() || "") });
        if (o.ai) aiMark(i1, o.flags.p[0], model);
        await api.addStats({
          title: F.vName + " by " + F.lName,
          html: "<p>Every " + esc(F.lName) + " in the table, largest first.</p>",
          background: "#ffffff",
          anim: { preset: "bar-grow", stagger: 110 },
          items: F.sorted.map(function (r) { return { value: +r.v.toFixed(u.decimals), label: r.label, display: "bar", max: Math.max(F.max.v, 0) * 1.05 || 1, prefix: u.prefix, suffix: su, decimals: u.decimals, locale: "en-US" }; }),
        });
        if (has3D) await api.addSection("3d", { title: "The numbers in 3D", path: "Chart walk", height: 300 });
        if (paras.length) {
          var i2 = await api.addSection("text", { title: "The details", background: "#f5f3ee", html: paras.map(paraHtml).join("") });
          if (o.ai) aiMark(i2, [].concat.apply([], o.flags.p.slice(1)), model);
        }
        await api.addSection("text", {
          title: "How we got these numbers",
          background: "#eaf1f2",
          html: "<p>Source: " + esc(source) + ". The numbers below were computed from the table by the studio, not by AI.</p><ul>" +
            F.facts.filter(function (f) { return f.key !== "all" && f.key !== "allc"; }).map(function (f) { return "<li>" + esc(f.text) + "</li>"; }).join("") + "</ul>" +
            (o.ai ? "<p><em>The text was drafted by a local AI model (" + esc(model) + ") from these facts only, and checked by an editor.</em></p>" : ""),
        });
      },
    });
    return IAS.templates.apply("ai-data-story", o.mode === "2d" ? { mode: "2d" } : undefined);
  }

  /* ───────────────────────── UI inside the AI draft dialog ───────────────────────── */
  function attach(back) {
    var dlg = back.querySelector(".ias-dr");
    var body = back.querySelector(".ias-dr-body");
    var foot = back.querySelector(".ias-dr-foot");
    if (!dlg || !body || !foot || body.querySelector(".ias-ds-modes")) return;
    var titleEl = dlg.querySelector("#ias-dr-title");
    var origTitle = titleEl ? titleEl.textContent : "";
    var dekEl = dlg.querySelector(".ias-dr-head p");
    var origDek = dekEl ? dekEl.textContent : "";
    var bText = h("button", { type: "button", "aria-pressed": "true", text: "From text" });
    var bData = h("button", { type: "button", "aria-pressed": "false", text: "From a table or numbers" });
    var modes = h("div", { class: "ias-ds-modes", role: "group", "aria-label": "Draft from" }, [bText, bData]);
    body.insertBefore(modes, body.firstChild);

    var ta = h("textarea", { id: "ias-ds-text", placeholder: "Paste a table (CSV, TSV from a spreadsheet) or lines like “Police: 412.5”…", spellcheck: "false" });
    var exBtn = h("button", { type: "button", text: "Use an example (city budget)" });
    var topic = h("input", { type: "text", id: "ias-ds-topic", placeholder: "e.g. City budget by department, 2024 and 2025, in $ millions" });
    var source = h("input", { type: "text", id: "ias-ds-source", placeholder: "e.g. City finance office, adopted budget" });
    var info = h("div", { "aria-live": "polite" });
    var factsBox = h("div");
    var story = h("div", { class: "ias-ds-story" });
    var st = h("p", { class: "ias-dr-status", role: "status", "aria-live": "polite", hidden: true });
    var panel = h("div", { class: "ias-ds ias-ds-hidden" }, [
      h("label", { for: "ias-ds-text", text: "Your data" }), ta,
      h("div", { style: "margin-top:6px" }, [exBtn]),
      h("div", { class: "ias-ds-grid" }, [
        h("div", null, [h("label", { for: "ias-ds-topic", text: "What is it about?" }), topic]),
        h("div", null, [h("label", { for: "ias-ds-source", text: "Source" }), source]),
      ]),
      info, factsBox, st, story,
    ]);
    body.appendChild(panel);
    var model = h("select", { id: "ias-ds-model", "aria-label": "AI model", style: "width:auto;height:38px" });
    var M = (IAS.draft && IAS.draft.models) || { e2b: { label: "Gemma 4 E2B" }, e4b: { label: "Gemma 4 E4B" } };
    // A7: plain names shown ("Faster, good quality"); the model name stays in the tooltip
    Object.keys(M).forEach(function (k) { model.appendChild(h("option", { value: k, text: M[k].plain || String(M[k].label).split(" — ")[0], title: M[k].label })); });
    if (M[lsGet("ias.draft.model")]) model.value = lsGet("ias.draft.model");
    var wPlain = h("button", { type: "button", text: "Write without AI", disabled: true });
    var wAI = h("button", { type: "button", class: "pri", text: "Write with AI", disabled: true });
    var create = h("button", { type: "button", class: "pri", text: "Create data story", hidden: true });
    var myFoot = [model, wPlain, wAI, create];
    myFoot.forEach(function (b) { b.classList.add("ias-ds-hidden"); foot.appendChild(b); });

    var S = { table: null, F: null, story: null, ai: false, model: "", valueCol: -1, compareCol: -1, unit: null };
    function setMode(data) {
      bText.setAttribute("aria-pressed", data ? "false" : "true");
      bData.setAttribute("aria-pressed", data ? "true" : "false");
      Array.prototype.forEach.call(body.children, function (c) { if (c !== modes && c !== panel) c.classList.toggle("ias-ds-hidden", data); });
      panel.classList.toggle("ias-ds-hidden", !data);
      Array.prototype.forEach.call(foot.children, function (c) {
        if (myFoot.indexOf(c) >= 0) c.classList.toggle("ias-ds-hidden", !data);
        else if (c.tagName === "BUTTON" && c.textContent !== "Close") c.classList.toggle("ias-ds-hidden", data);
      });
      if (titleEl) titleEl.textContent = data ? "Data → story" : origTitle;
      if (dekEl) dekEl.textContent = data ? "Paste a table or numbers. The studio computes the key facts itself; the AI model on this computer only writes the words around them, and every number is checked. Nothing is uploaded." : origDek;
      (data ? ta : body.querySelector("#ias-dr-text") || ta).focus();
    }
    bText.addEventListener("click", function () { setMode(false); });
    bData.addEventListener("click", function () { setMode(true); });
    exBtn.addEventListener("click", function () {
      ta.value = EXAMPLE;
      topic.value = "City budget by department, 2024 and 2025, in $ millions";
      source.value = "City finance office (example data)";
      reparse();
    });
    function status(msg, err) { st.hidden = !msg; st.textContent = msg || ""; st.classList.toggle("err", !!err); }
    var timer = 0;
    ta.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(reparse, 250); });
    topic.addEventListener("change", function () { if (S.story) showStory(); });

    function reparse() {
      S.table = parse(ta.value);
      S.story = null; story.textContent = ""; create.hidden = true;
      info.textContent = ""; factsBox.textContent = "";
      if (!S.table || !S.table.numeric.length) {
        wPlain.disabled = wAI.disabled = true;
        if (ta.value.trim()) info.appendChild(h("p", { class: "ias-ds-err", text: "No numbers found. Paste a table with a header row and at least one column of numbers, or lines like “Parks: 58.9”." }));
        return;
      }
      var t = S.table;
      // default: the right-most "amount" column (skip derived ones like Change / Diff / % change),
      // compared with the amount column before it
      var isDerived = function (c) { return /chang|diff|delta|growth|var(iance)?|%|percent|share|rank/i.test(String(t.header[c] || "")); };
      var amounts = t.numeric.filter(function (c) { return !isDerived(c); });
      if (!amounts.length) amounts = t.numeric.slice();
      if (t.numeric.indexOf(S.valueCol) < 0) S.valueCol = amounts[amounts.length - 1];
      if (S.compareCol >= 0 && (t.numeric.indexOf(S.compareCol) < 0 || S.compareCol === S.valueCol)) S.compareCol = -1;
      if (S.compareCol < 0 && amounts.length > 1) S.compareCol = amounts[amounts.length - 2];
      S.unit = unitGuess(t, S.valueCol);
      drawTable();
      recompute();
    }
    function drawTable() {
      var t = S.table;
      info.textContent = "";
      var tbl = h("table", { class: "ias-ds-table" });
      var tr = h("tr");
      t.header.forEach(function (x, c) { tr.appendChild(h("th", { class: t.numeric.indexOf(c) >= 0 ? "num" : null, scope: "col", text: x })); });
      tbl.appendChild(h("thead", null, [tr]));
      var tb = h("tbody");
      t.rows.slice(0, 12).forEach(function (r) {
        var row = h("tr");
        r.forEach(function (x, c) { row.appendChild(h("td", { class: t.numeric.indexOf(c) >= 0 ? "n" : null, text: x })); });
        tb.appendChild(row);
      });
      tbl.appendChild(tb);
      var vSel = h("select", { id: "ias-ds-val" }), cSel = h("select", { id: "ias-ds-cmp" });
      cSel.appendChild(h("option", { value: "-1", text: "(none)" }));
      t.numeric.forEach(function (c) {
        vSel.appendChild(h("option", { value: c, text: t.header[c] }));
        cSel.appendChild(h("option", { value: c, text: t.header[c] }));
      });
      vSel.value = S.valueCol; cSel.value = S.compareCol;
      var pre = h("input", { type: "text", id: "ias-ds-pre", value: S.unit.prefix });
      var suf = h("input", { type: "text", id: "ias-ds-suf", value: S.unit.suffix });
      vSel.addEventListener("change", function () { S.valueCol = +vSel.value; if (S.compareCol === S.valueCol) { S.compareCol = -1; cSel.value = "-1"; } S.unit = unitGuess(t, S.valueCol); pre.value = S.unit.prefix; suf.value = S.unit.suffix; recompute(); });
      cSel.addEventListener("change", function () { S.compareCol = +cSel.value === S.valueCol ? -1 : +cSel.value; recompute(); });
      pre.addEventListener("change", function () { S.unit.prefix = pre.value.slice(0, 4); recompute(); });
      suf.addEventListener("change", function () { S.unit.suffix = suf.value.slice(0, 14); recompute(); });
      info.appendChild(h("p", { class: "ias-ds-note", style: "font-size:12.5px;margin:8px 0 0", text: t.rows.length + " rows · " + (t.hasHeader ? "header detected" : "no header row") + " · numeric columns: " + t.numeric.map(function (c) { return t.header[c]; }).join(", ") + (t.labelCol >= 0 ? " · labels: " + t.header[t.labelCol] : "") }));
      info.appendChild(tbl);
      info.appendChild(h("div", { class: "ias-ds-grid" }, [
        h("div", null, [h("label", { for: "ias-ds-val", text: "Main numbers" }), vSel]),
        h("div", null, [h("label", { for: "ias-ds-cmp", text: "Compare with" }), cSel]),
        h("div", null, [h("label", { for: "ias-ds-pre", text: "Before numbers" }), pre]),
        h("div", null, [h("label", { for: "ias-ds-suf", text: "After numbers" }), suf]),
      ]));
    }
    function recompute() {
      S.F = facts(S.table, { valueCol: S.valueCol, compareCol: S.compareCol >= 0 ? S.compareCol : null, unit: S.unit });
      factsBox.textContent = "";
      S.story = null; story.textContent = ""; create.hidden = true;
      if (!S.F) { wPlain.disabled = wAI.disabled = true; factsBox.appendChild(h("p", { class: "ias-ds-err", text: "Need at least two rows with numbers." })); return; }
      factsBox.appendChild(h("label", { text: "Key facts (computed by the studio, not by AI)" }));
      var ol = h("ol", { class: "ias-ds-facts" });
      S.F.facts.forEach(function (f) { ol.appendChild(h("li", null, [h("code", { text: f.id + " " }), f.text])); });
      factsBox.appendChild(ol);
      wPlain.disabled = wAI.disabled = false;
    }
    function extraAllowed() { return topic.value + " " + S.table.header.join(" "); }
    function showStory() {
      story.textContent = "";
      var s = S.story;
      var tIn = h("input", { type: "text", id: "ias-ds-h", value: s.title, "aria-label": "Headline" });
      var dIn = h("textarea", { id: "ias-ds-dek", rows: "2", "aria-label": "Dek" });
      dIn.value = s.dek;
      story.appendChild(h("label", { for: "ias-ds-h", text: "Headline" + (S.ai ? " (written by " + S.model + ")" : " (written from the facts, no AI)") }));
      story.appendChild(tIn);
      story.appendChild(h("label", { for: "ias-ds-dek", text: "Dek" }));
      story.appendChild(dIn);
      var pIns = s.paragraphs.map(function (p, i) {
        var t = h("textarea", { id: "ias-ds-p" + i, rows: "3", "aria-label": "Paragraph " + (i + 1) });
        t.value = p;
        story.appendChild(h("label", { for: "ias-ds-p" + i, text: "Paragraph " + (i + 1) }));
        story.appendChild(t);
        return t;
      });
      var flagsEl = h("div", { class: "ias-ds-flags", role: "status", "aria-live": "polite" });
      story.appendChild(flagsEl);
      function validate() {
        s.title = tIn.value.trim(); s.dek = dIn.value.trim();
        s.paragraphs = pIns.map(function (t) { return t.value.trim(); });
        var ex = extraAllowed();
        S.flags = { title: check(s.title + " " + s.dek, S.F, ex), p: s.paragraphs.map(function (p) { return check(p, S.F, ex); }) };
        var all = [].concat(S.flags.title, [].concat.apply([], S.flags.p)).filter(function (x, i, a) { return a.indexOf(x) === i; });
        S.allFlags = all;
        flagsEl.className = "ias-ds-flags " + (all.length ? "warn" : "ok");
        flagsEl.textContent = all.length
          ? "⚠ " + all.length + " number" + (all.length > 1 ? "s are" : " is") + " not in the computed facts: " + all.join(", ") + ". Fix them, or they will be flagged for review."
          : "✓ Every number in the text comes from the computed facts.";
      }
      story.addEventListener("input", validate);
      validate();
      create.hidden = false;
    }
    wPlain.addEventListener("click", function () {
      S.ai = false; S.model = "";
      S.story = writePlain(S.F, topic.value.trim());
      status("");
      showStory();
    });
    var running = false;
    wAI.addEventListener("click", function () {
      if (running) { try { IAS.ai.interrupt(); } catch (e) {} return; }
      running = true;
      wAI.textContent = "Stop";
      wPlain.disabled = true;
      var key = model.value;
      writeAI(S.F, topic.value.trim(), key, function (m) { status(m); }).then(function (s) {
        S.ai = true; S.model = (M[key] && M[key].label ? M[key].label.replace(/^.*—\s*/, "") : key);
        S.story = s;
        status("Written by " + S.model + " from the computed facts. Check the number warnings below.");
        showStory();
      }).catch(function (e) {
        status((e && e.message) || String(e), true);
      }).then(function () { running = false; wAI.textContent = "Write with AI"; wPlain.disabled = false; });
    });
    create.addEventListener("click", function () {
      if (!S.story || !S.F) return;
      if (S.allFlags && S.allFlags.length && !create.dataset.confirmed) {
        // in-page confirm (ias-start.js) instead of a blocking window.confirm
        var q = "Create the article anyway?", t = S.allFlags.length + " number(s) in the text are not in the computed facts (" + S.allFlags.join(", ") + "). Those sections will be flagged for review.";
        var ask = IAS.confirmDialog ? IAS.confirmDialog({ title: q, text: t, ok: "Create anyway" }) : Promise.resolve(window.confirm(t + " " + q));
        ask.then(function (yes) { if (!yes) return; create.dataset.confirmed = "1"; try { create.click(); } finally { delete create.dataset.confirmed; } });
        return;
      }
      var closeBtn = Array.prototype.filter.call(foot.querySelectorAll("button"), function (b) { return b.textContent === "Close"; })[0];
      var opts = { ai: S.ai, model: S.model, flags: S.flags || { title: [], p: [] }, topic: topic.value.trim(), source: source.value.trim(), mode: "3d" };
      var F = S.F, s = S.story;
      if (closeBtn) closeBtn.click();
      build(F, s, opts);
    });
  }

  function watch() {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (n.nodeType === 1 && n.classList && n.classList.contains("ias-dr-back")) setTimeout(function () { attach(n); }, 0);
        });
      });
    }).observe(document.body, { childList: true });
  }
  if (document.body) watch();
  else document.addEventListener("DOMContentLoaded", watch);

  IAS.dataStory = { parse: parse, parseNum: parseNum, facts: facts, check: check, writePlain: writePlain, build: build, example: EXAMPLE };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-xlsx.js ===== */
try {
/* ias-xlsx.js — read Excel .xlsx files in the browser (plain JS, classic script, no library).
 *
 *   1. ZIP: reads the central directory itself; entries are "stored" or "deflate"
 *      (inflated with the browser's DecompressionStream('deflate-raw')).
 *   2. workbook.xml (+ _rels) → sheet names and files; sharedStrings.xml; styles.xml (number formats).
 *   3. sheetN.xml → cells (types s / n / b / str / inlineStr / e / d), cell refs → row / col,
 *      empty cells kept as "". Formulas are ignored; their cached values are used.
 *   4. Number formats → dates (Excel serial → ISO "2025-03-14"), percentages ("12.5%"),
 *      currency ("$1,234.50"); every cell keeps its raw value AND its display text.
 *   5. Header row = first "mostly text" row with enough filled cells (title rows above it are kept
 *      as notes); merged cells best effort (text is copied across a merge, numbers are not).
 *
 *   IAS.xlsx.read(arrayBuffer) → Promise<{sheets:[{name, rows:[[cell]], merges, nRows, nCols}], date1904}>
 *        cell = {v: raw value, t: "n"|"s"|"b"|"e"|"d", text: display text, fmt: "date"|"time"|"percent"|"currency"|"number"|""}
 *   IAS.xlsx.table(sheet) → {header:[...], rows:[[text]], raw:[[value]], headerRow, notes:[...], nRows, nCols}
 *   IAS.xlsx.toTSV(table) → "header\trow…" (the text the Data → story parser reads)
 *   IAS.xlsx.unzip(arrayBuffer) → Promise<{names:[...], get(name) → Promise<Uint8Array>}>
 *
 * Works in Node 18+ too (globalThis.IAS.xlsx, or module.exports when loaded as CommonJS), for tests.
 */
(function (root) {
  "use strict";
  var IAS = (root.IAS = root.IAS || {});
  if (IAS.xlsx) return;

  /* ───────────────────────── ZIP ───────────────────────── */
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser can't unpack .xlsx files (DecompressionStream is missing). Use a recent Chrome, Edge, Firefox or Safari.");
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function unzip(buf) {
    var u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // end of central directory: last 22 bytes + up to 64 KB comment
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error("This is not an .xlsx file (no ZIP directory found)."));
    var count = dv.getUint16(eocd + 10, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    if (cdOff === 0xffffffff || count === 0xffff) return Promise.reject(new Error("This .xlsx file is too large (ZIP64) to read here."));
    var entries = {}, names = [];
    var p = cdOff;
    var dec = new TextDecoder("utf-8");
    for (var n = 0; n < count; n++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var usize = dv.getUint32(p + 24, true);
      var nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      var loc = dv.getUint32(p + 42, true);
      var name = dec.decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, "/");
      entries[name] = { method: method, csize: csize, usize: usize, loc: loc };
      names.push(name);
      p += 46 + nl + xl + cl;
    }
    function get(name) {
      var e = entries[name];
      if (!e) {
        // tolerate case differences ("xl/SharedStrings.xml")
        var k = names.filter(function (x) { return x.toLowerCase() === String(name).toLowerCase(); })[0];
        e = k ? entries[k] : null;
      }
      if (!e) return Promise.resolve(null);
      if (dv.getUint32(e.loc, true) !== 0x04034b50) return Promise.reject(new Error("Damaged .xlsx file (bad entry " + name + ")."));
      var start = e.loc + 30 + dv.getUint16(e.loc + 26, true) + dv.getUint16(e.loc + 28, true);
      var data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return Promise.resolve(data);
      if (e.method === 8) return inflateRaw(data);
      return Promise.reject(new Error("Unsupported compression in .xlsx (method " + e.method + ")."));
    }
    return Promise.resolve({ names: names, get: get });
  }

  /* ───────────────────────── tiny XML tokenizer (works without DOMParser) ───────────────────────── */
  function decodeEnt(s) {
    if (s.indexOf("&") < 0) return s;
    return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
      var l = e.toLowerCase();
      if (l === "amp") return "&"; if (l === "lt") return "<"; if (l === "gt") return ">";
      if (l === "quot") return '"'; if (l === "apos") return "'";
      var cp = l.charAt(1) === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch (x) { return m; }
    });
  }
  function attrs(s) {
    var o = {};
    String(s || "").replace(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g, function (m, k, q, a, b) {
      var v = decodeEnt(a != null ? a : b);
      o[k] = v;
      var local = k.replace(/^[\w.-]+:/, "");
      if (local !== k && !(local in o)) o[local] = v;
      return m;
    });
    return o;
  }
  // calls fn(type, localName, attrs|text) for "open", "close", "text"; self-closing = open + close
  function scan(xml, fn) {
    var re = /<(\/?)([\w:.-]+)((?:\s+[^>]*?)?)(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|([^<]+)/g, m;
    while ((m = re.exec(xml))) {
      if (m[2]) {
        var ln = m[2].replace(/^[\w.-]+:/, "");
        if (m[1]) fn("close", ln);
        else { fn("open", ln, attrs(m[3])); if (m[4] || /\/\s*$/.test(m[3] || "")) fn("close", ln); }
      } else if (m[5] != null) fn("text", null, m[5]);
      else if (m[6] != null) fn("text", null, decodeEnt(m[6]));
    }
  }
  var dec8 = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
  function utf8(b) { return b ? dec8.decode(b) : ""; }

  /* ───────────────────────── number formats ───────────────────────── */
  var BUILTIN = {
    0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: "$#,##0_);($#,##0)", 6: "$#,##0_);[Red]($#,##0)",
    7: "$#,##0.00_);($#,##0.00)", 8: "$#,##0.00_);[Red]($#,##0.00)", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??",
    14: "yyyy-mm-dd", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm",
    37: "#,##0_);(#,##0)", 38: "#,##0_);[Red](#,##0)", 39: "#,##0.00_);(#,##0.00)", 40: "#,##0.00_);[Red](#,##0.00)",
    44: '_("$"* #,##0.00_)', 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
  };
  function classify(code) {
    var c = String(code || "General");
    var first = c.split(";")[0];
    var cur = "";
    var m = first.match(/\[\$([^\]-]*)[^\]]*\]/); // [$€-407] / [$USD]
    if (m && m[1]) cur = m[1];
    var bare = first.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, function (q) { if (!cur && /[$€£¥]/.test(q)) cur = q.replace(/"/g, "").trim(); return ""; }).replace(/\\./g, "").replace(/_./g, "").replace(/\*./g, "");
    if (!cur) { var s = bare.match(/[$€£¥]/); if (s) cur = s[0]; }
    var decs = 0, dm = bare.match(/\.(0+)/); if (dm) decs = dm[1].length;
    var thousands = /#,##|0,0/.test(bare);
    if (/^General$/i.test(first.trim()) || first.trim() === "@") return { kind: first.trim() === "@" ? "text" : "", decs: null, thousands: false, cur: "" };
    if (/[yd]/i.test(bare) || /m{3,}/i.test(bare)) return { kind: "date", time: /[hs]/i.test(bare), decs: 0 };
    if (/[hs]/i.test(bare)) return { kind: "time", decs: 0 };
    if (/%/.test(bare)) return { kind: "percent", decs: decs };
    if (cur) return { kind: "currency", decs: decs, thousands: true, cur: cur.replace(/^(USD|US\$)$/, "$").replace(/^EUR$/, "€").replace(/^GBP$/, "£") };
    if (/[0#]/.test(bare)) return { kind: "number", decs: decs, thousands: thousands };
    return { kind: "", decs: null };
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function serialToISO(v, date1904, withTime) {
    // Excel day 1 = 1900-01-01, with the fake 1900-02-29 (serial 60) → days > 59 are one too high
    var days = Math.floor(v), frac = v - days;
    var ms;
    if (date1904) ms = Date.UTC(1904, 0, 1) + days * 864e5;
    else ms = Date.UTC(1899, 11, 31) + (days > 59 ? days - 1 : days) * 864e5;
    var d = new Date(ms + Math.round(frac * 864e5 / 1000) * 1000);
    var s = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
    if (withTime && frac > 1e-9) s += " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
    return s;
  }
  function serialToTime(v) {
    var secs = Math.round((v - Math.floor(v)) * 86400);
    return pad(Math.floor(secs / 3600)) + ":" + pad(Math.floor(secs / 60) % 60);
  }
  function fmtNum(v, decs, thousands) {
    return v.toLocaleString("en-US", { minimumFractionDigits: decs, maximumFractionDigits: decs, useGrouping: !!thousands });
  }
  function plainNum(v) { return String(+v.toPrecision(15)); }
  function display(v, f, date1904) {
    if (typeof v !== "number" || !isFinite(v)) return String(v == null ? "" : v);
    if (!f || !f.kind || f.kind === "text") return plainNum(v);
    if (f.kind === "date") return serialToISO(v, date1904, f.time);
    if (f.kind === "time") return serialToTime(v);
    if (f.kind === "percent") return fmtNum(v * 100, f.decs, false) + "%";
    if (f.kind === "currency") return (v < 0 ? "-" : "") + f.cur + fmtNum(Math.abs(v), f.decs, true);
    if (f.kind === "number") return fmtNum(v, f.decs, f.thousands);
    return plainNum(v);
  }

  /* ───────────────────────── workbook parts ───────────────────────── */
  function parseWorkbook(xml) {
    var sheets = [], date1904 = false;
    scan(xml, function (t, n, a) {
      if (t !== "open") return;
      if (n === "sheet") sheets.push({ name: a.name || "Sheet " + (sheets.length + 1), rid: a["r:id"] || a.id || "", state: a.state || "" });
      else if (n === "workbookPr" && (a.date1904 === "1" || a.date1904 === "true")) date1904 = true;
    });
    return { sheets: sheets, date1904: date1904 };
  }
  function parseRels(xml) {
    var o = {};
    scan(xml, function (t, n, a) { if (t === "open" && n === "Relationship") o[a.Id] = a.Target; });
    return o;
  }
  function parseShared(xml) {
    var out = [], cur = null, inT = false, skip = 0;
    scan(xml, function (t, n, x) {
      if (t === "open") {
        if (n === "si") cur = "";
        else if (n === "rPh" || n === "phoneticPr") skip++;
        else if (n === "t") inT = true;
      } else if (t === "close") {
        if (n === "si") { out.push(cur || ""); cur = null; }
        else if (n === "rPh" || n === "phoneticPr") skip = Math.max(0, skip - 1);
        else if (n === "t") inT = false;
      } else if (inT && !skip && cur != null) cur += x;
    });
    return out;
  }
  function parseStyles(xml) {
    var custom = {}, xfs = [], inXfs = false;
    scan(xml, function (t, n, a) {
      if (t === "open") {
        if (n === "numFmt") custom[a.numFmtId] = a.formatCode;
        else if (n === "cellXfs") inXfs = true;
        else if (n === "xf" && inXfs) xfs.push(+a.numFmtId || 0);
      } else if (t === "close" && n === "cellXfs") inXfs = false;
    });
    return xfs.map(function (id) {
      var code = custom[id] != null ? custom[id] : BUILTIN[id] != null ? BUILTIN[id] : (id >= 27 && id <= 36) || (id >= 50 && id <= 58) ? "yyyy-mm-dd" : "General";
      var f = classify(code);
      f.id = id; f.code = code;
      return f;
    });
  }
  function colIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }
  function ref(r) {
    var m = /^\$?([A-Z]+)\$?(\d+)$/.exec(String(r || "").toUpperCase());
    return m ? { c: colIndex(m[1]), r: +m[2] - 1 } : null;
  }
  function parseSheet(xml, shared, styles, date1904) {
    var cells = [], merges = [];
    var cur = null, field = null, buf = "", inIs = false, rowNo = -1, colNo = -1, skip = 0;
    scan(xml, function (t, n, a) {
      if (t === "open") {
        if (n === "row") { rowNo = a.r ? +a.r - 1 : rowNo + 1; colNo = -1; }
        else if (n === "c") {
          var rc = ref(a.r);
          colNo = rc ? rc.c : colNo + 1;
          cur = { r: rc ? rc.r : rowNo, c: colNo, t: a.t || "n", s: a.s != null ? +a.s : 0, v: null, is: "" };
        } else if (cur && n === "v") { field = "v"; buf = ""; }
        else if (cur && n === "f") { field = "f"; }
        else if (cur && n === "is") inIs = true;
        else if (cur && inIs && (n === "rPh")) skip++;
        else if (cur && inIs && n === "t") { field = "t"; buf = ""; }
        else if (n === "mergeCell") { var parts = String(a.ref || "").split(":"); var p1 = ref(parts[0]), p2 = ref(parts[1] || parts[0]); if (p1 && p2) merges.push({ r1: p1.r, c1: p1.c, r2: p2.r, c2: p2.c }); }
      } else if (t === "close") {
        if (n === "v" && field === "v") { cur.v = buf; field = null; }
        else if (n === "f") field = null;
        else if (n === "t" && field === "t") { if (!skip) cur.is += buf; field = null; }
        else if (n === "rPh") skip = Math.max(0, skip - 1);
        else if (n === "is") inIs = false;
        else if (n === "c" && cur) { cells.push(cur); cur = null; }
      } else if (field === "v" || field === "t") buf += a;
    });
    var out = [];
    cells.forEach(function (c) {
      var cell = null;
      var f = styles[c.s] || null;
      if (c.t === "s") { var s = shared[+c.v]; cell = { v: s == null ? "" : s, t: "s", text: s == null ? "" : s, fmt: "" }; }
      else if (c.t === "inlineStr") cell = { v: c.is, t: "s", text: c.is, fmt: "" };
      else if (c.t === "str") cell = { v: c.v == null ? "" : c.v, t: "s", text: c.v == null ? "" : c.v, fmt: "" };
      else if (c.t === "b") cell = { v: c.v === "1", t: "b", text: c.v === "1" ? "TRUE" : "FALSE", fmt: "" };
      else if (c.t === "e") cell = { v: c.v || "#ERROR", t: "e", text: c.v || "#ERROR", fmt: "" };
      else if (c.t === "d") { var iso = String(c.v || "").replace(/T00:00:00(\.0+)?Z?$/, ""); cell = { v: c.v, t: "d", text: iso, fmt: "date" }; }
      else if (c.v != null && c.v !== "") {
        var v = parseFloat(c.v);
        if (!isFinite(v)) cell = { v: c.v, t: "s", text: c.v, fmt: "" };
        else {
          var kind = f && f.kind && f.kind !== "text" ? f.kind : "";
          cell = { v: v, t: kind === "date" ? "d" : "n", text: display(v, f, date1904), fmt: kind || "number" };
          if (kind === "date") cell.serial = v;
        }
      }
      if (!cell) return; // styled but empty cell
      if (cell.t === "s" && !String(cell.text).trim()) return;
      (out[c.r] = out[c.r] || [])[c.c] = cell;
    });
    var nRows = out.length, nCols = 0;
    out.forEach(function (r) { if (r && r.length > nCols) nCols = r.length; });
    var rows = [];
    for (var r = 0; r < nRows; r++) {
      var row = [];
      for (var c2 = 0; c2 < nCols; c2++) row.push(out[r] && out[r][c2] ? out[r][c2] : null);
      rows.push(row);
    }
    return { rows: rows, merges: merges, nRows: nRows, nCols: nCols };
  }

  async function read(buf) {
    var z = await unzip(buf);
    var wbXml = utf8(await z.get("xl/workbook.xml"));
    if (!wbXml) throw new Error("This file has no workbook inside — is it really an .xlsx (not .xls or .numbers)?");
    var wb = parseWorkbook(wbXml);
    var rels = parseRels(utf8(await z.get("xl/_rels/workbook.xml.rels")));
    var shared = parseShared(utf8(await z.get("xl/sharedStrings.xml")));
    var styles = parseStyles(utf8(await z.get("xl/styles.xml")));
    var sheets = [];
    for (var i = 0; i < wb.sheets.length; i++) {
      var s = wb.sheets[i];
      var target = rels[s.rid] || "worksheets/sheet" + (i + 1) + ".xml";
      var path = target.charAt(0) === "/" ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
      var xml = utf8(await z.get(path));
      if (!xml) continue; // chart sheets, dialog sheets
      var sh = parseSheet(xml, shared, styles, wb.date1904);
      sh.name = s.name;
      sh.hidden = !!s.state && s.state !== "visible";
      sheets.push(sh);
    }
    return { sheets: sheets, date1904: wb.date1904 };
  }

  /* ───────────────────────── sheet → table ───────────────────────── */
  function isText(cell) { return cell && cell.t === "s" && !/^[-+(]?[$€£¥]?\d[\d,]*(\.\d+)?%?\)?$/.test(String(cell.text).trim()); }
  function table(sheet) {
    var rows = sheet.rows.map(function (r) { return r.slice(); });
    var width = sheet.nCols;
    var filled = function (r) { return (rows[r] || []).filter(Boolean).length; };
    // header: first row (of the first 15) that is mostly text and fills at least half the width,
    // with a number somewhere in the rows below. Found BEFORE merges are expanded, so a merged
    // title row ("City budget 2027" across A1:D1) stays one cell and is kept as a note.
    var headerRow = -1;
    var maxFill = 0;
    for (var r0 = 0; r0 < rows.length; r0++) maxFill = Math.max(maxFill, filled(r0));
    for (var r1 = 0; r1 < Math.min(15, rows.length); r1++) {
      var row = rows[r1], n = filled(r1);
      if (n < Math.max(2, Math.ceil(maxFill * 0.5))) continue;
      var txt = row.filter(isText).length;
      if (txt / n < 0.6) { if (row.some(function (x) { return x && !isText(x); })) break; continue; }
      var below = rows.slice(r1 + 1, r1 + 6).some(function (rr) { return rr.some(function (x) { return x && (x.t === "n" || x.t === "d"); }); });
      if (below) { headerRow = r1; break; }
    }
    var start = headerRow >= 0 ? headerRow : 0;
    // merged cells (header row and below): copy text across the merge; numbers stay in the first cell
    (sheet.merges || []).forEach(function (m) {
      if (m.r1 < start) return;
      var src = rows[m.r1] && rows[m.r1][m.c1];
      if (!src || !isText(src)) return;
      for (var r = m.r1; r <= m.r2; r++) for (var c = m.c1; c <= m.c2; c++) {
        if (!rows[r]) continue;
        if (!rows[r][c]) rows[r][c] = src;
      }
    });
    // drop columns that are empty from the header down
    var usedCols = [];
    for (var c = 0; c < width; c++) if (rows.slice(start).some(function (r) { return r[c]; })) usedCols.push(c);
    var allRows = rows;
    rows = rows.map(function (r) { return usedCols.map(function (c) { return r[c] || null; }); });
    width = usedCols.length;
    var notes = [];
    for (var k = 0; k < start; k++) { var t = allRows[k].filter(Boolean).map(function (x) { return x.text; }).join(" ").trim(); if (t) notes.push(t); }
    var header = headerRow >= 0 ? rows[headerRow].map(function (x, i) { return x ? String(x.text).replace(/\s+/g, " ").trim() : "Column " + (i + 1); }) : rows[0] ? rows[0].map(function (x, i) { return "Column " + (i + 1); }) : [];
    var body = rows.slice(headerRow >= 0 ? headerRow + 1 : 0).filter(function (r) { return r.some(Boolean); });
    return {
      name: sheet.name,
      header: header,
      rows: body.map(function (r) { return r.map(function (x) { return x ? String(x.text) : ""; }); }),
      raw: body.map(function (r) { return r.map(function (x) { return x ? x.v : null; }); }),
      fmt: body.map(function (r) { return r.map(function (x) { return x ? x.fmt || (x.t === "s" ? "text" : "") : ""; }); }),
      headerRow: headerRow,
      notes: notes,
      nRows: body.length,
      nCols: width,
    };
  }
  function cleanCell(s) { return String(s == null ? "" : s).replace(/[\t\r\n]+/g, " ").trim(); }
  function toTSV(t) {
    return [t.header].concat(t.rows).map(function (r) { return r.map(cleanCell).join("\t"); }).join("\n");
  }

  var API = { read: read, table: table, toTSV: toTSV, unzip: unzip, _classify: classify, _serialToISO: serialToISO };
  IAS.xlsx = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-pdf.js ===== */
try {
/* ias-pdf.js — read the text (and simple tables) of a PDF in the browser (plain JS, classic script).
 *
 * Uses Mozilla pdf.js (Apache-2.0, ai/vendor/pdfjs/, loaded with import() only when a PDF is
 * dropped — editor start-up is unaffected; works offline). Nothing leaves the computer.
 *
 *   1. Text per page in reading order: text items → lines (grouped by y, sorted by x);
 *      big horizontal gaps split a line into cells.
 *   2. Scanned PDFs (no text layer) are detected and reported — no text recognition (OCR).
 *   3. Tables, best effort: runs of lines with ≥ 3 cells (at least one a number) become a candidate
 *      table; columns come from x-position clustering of the most common row shape. The user
 *      confirms / edits them before they are used.
 *   4. Large PDFs: at most MAX_PAGES (60) pages are read, with a note.
 *
 *   IAS.pdf.load() → Promise<pdfjsLib>
 *   IAS.pdf.extract(arrayBuffer, {maxPages, onProgress(done, total), lib}) →
 *        {pageCount, pagesRead, truncated, pages:[{n, lines:[{y, size, cells:[{x0,x1,text}], text}], chars}],
 *         scanned, noTextPages:[n], tables:[…]}
 *   IAS.pdf.linesFromItems(items)  (pure; pdf.js text items → lines)
 *   IAS.pdf.findTables(pages)      (pure) → [{page, header:[…], rows:[[…]], nRows, nCols}]
 *   IAS.pdf.pageText(pages, from, to) → story text (paragraphs separated by blank lines)
 *   IAS.pdf.toTSV(table)
 */
(function (root) {
  "use strict";
  var IAS = (root.IAS = root.IAS || {});
  if (IAS.pdf) return;

  var MAX_PAGES = 60;
  var VENDOR = "ai/vendor/pdfjs/";
  var libPromise = null;

  function load() {
    if (libPromise) return libPromise;
    var base = new URL(VENDOR, typeof document !== "undefined" ? document.baseURI : "file:///").href;
    libPromise = import(base + "pdf.min.mjs").then(function (lib) {
      lib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
      return lib;
    }).catch(function (e) {
      libPromise = null;
      throw new Error("The PDF reader (pdf.js) could not be loaded from " + VENDOR + " (" + (e && e.message ? e.message : e) + ").");
    });
    return libPromise;
  }

  /* ───────────────────────── items → lines ───────────────────────── */
  var NUM_RE = /^[-+−(]?[$€£¥]?\d[\d,]*(\.\d+)?%?\)?$/;
  function isNumCell(t) { return NUM_RE.test(String(t || "").replace(/\s+/g, "")); }

  function linesFromItems(items) {
    var it = [];
    (items || []).forEach(function (o) {
      if (!o || typeof o.str !== "string" || !o.transform) return;
      var str = o.str;
      if (!str.trim()) return;
      var t = o.transform;
      var size = Math.hypot(t[2], t[3]) || o.height || 10;
      var w = o.width > 0 ? o.width : str.length * size * 0.5;
      it.push({ x0: t[4], x1: t[4] + w, y: t[5], size: size, str: str });
    });
    it.sort(function (a, b) { return b.y - a.y || a.x0 - b.x0; });
    var lines = [];
    it.forEach(function (o) {
      var L = lines.length ? lines[lines.length - 1] : null;
      // same line: baselines within half a (smaller) font size
      if (L && Math.abs(L.y - o.y) <= 0.5 * Math.min(L.size, o.size)) { L.items.push(o); L.size = Math.max(L.size, o.size); }
      else lines.push({ y: o.y, size: o.size, items: [o] });
    });
    return lines.map(function (L) {
      L.items.sort(function (a, b) { return a.x0 - b.x0; });
      var cells = [], cur = null;
      L.items.forEach(function (o) {
        var gap = cur ? o.x0 - cur.x1 : 0;
        if (!cur || gap > Math.max(L.size * 1.0, 8)) {
          cur = { x0: o.x0, x1: o.x1, text: o.str };
          cells.push(cur);
        } else {
          var needSpace = gap > L.size * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(o.str);
          cur.text += (needSpace ? " " : "") + o.str;
          cur.x1 = Math.max(cur.x1, o.x1);
        }
      });
      cells.forEach(function (c) { c.text = c.text.replace(/\s+/g, " ").trim(); });
      cells = cells.filter(function (c) { return c.text; });
      return { y: L.y, size: L.size, cells: cells, text: cells.map(function (c) { return c.text; }).join(cells.length >= 3 ? " | " : "   ") };
    }).filter(function (l) { return l.cells.length; });
  }

  /* ───────────────────────── tables (best effort) ───────────────────────── */
  function tabular(l) { return l.cells.length >= 3 && l.cells.some(function (c) { return isNumCell(c.text); }); }
  function overlap(a0, a1, b0, b1) { return Math.min(a1, b1) - Math.max(a0, b0); }
  function findTables(pages) {
    var out = [];
    (pages || []).forEach(function (pg) {
      var lines = pg.lines || [];
      var i = 0;
      while (i < lines.length) {
        if (!tabular(lines[i])) { i++; continue; }
        var j = i;
        while (j + 1 < lines.length && tabular(lines[j + 1]) && lines[j].y - lines[j + 1].y < Math.max(lines[j].size, 6) * 3) j++;
        var block = lines.slice(i, j + 1);
        // a header line just above: ≥ 2 cells, mostly text, close by
        var hdr = null;
        if (i > 0) {
          var a = lines[i - 1];
          var txt = a.cells.filter(function (c) { return !isNumCell(c.text); }).length;
          if (a.cells.length >= 2 && txt / a.cells.length >= 0.5 && a.y - lines[i].y < Math.max(a.size, 6) * 3) hdr = a;
        }
        // a first block line that is mostly words (e.g. "Department 2026 2027 Change" with year numbers) is a header too
        if (block.length + (hdr ? 1 : 0) >= 3) {
          var t = buildTable(hdr, block);
          if (t && t.nCols >= 3) { t.page = pg.n; t.lines = [hdr ? i - 1 : i, j]; out.push(t); }
        }
        i = j + 1;
      }
    });
    return out;
  }
  function buildTable(hdr, block) {
    // columns from the most common row shape (number of cells; ties → more cells)
    var freq = {};
    block.forEach(function (l) { freq[l.cells.length] = (freq[l.cells.length] || 0) + 1; });
    var k = 0, best = 0;
    Object.keys(freq).forEach(function (n) { n = +n; if (freq[n] > best || (freq[n] === best && n > k)) { best = freq[n]; k = n; } });
    var cols = [];
    for (var c = 0; c < k; c++) cols.push({ x0: Infinity, x1: -Infinity });
    block.forEach(function (l) {
      if (l.cells.length !== k) return;
      l.cells.forEach(function (cell, ci) { cols[ci].x0 = Math.min(cols[ci].x0, cell.x0); cols[ci].x1 = Math.max(cols[ci].x1, cell.x1); });
    });
    function assign(l) {
      var row = cols.map(function () { return ""; });
      l.cells.forEach(function (cell) {
        var bi = -1, bo = -Infinity;
        cols.forEach(function (col, ci) {
          var o = overlap(cell.x0, cell.x1, col.x0, col.x1);
          if (o <= 0) o = -Math.abs((cell.x0 + cell.x1) / 2 - (col.x0 + col.x1) / 2); // nearest centre
          if (o > bo) { bo = o; bi = ci; }
        });
        row[bi] = row[bi] ? row[bi] + " " + cell.text : cell.text;
      });
      return row;
    }
    var rows = block.map(assign);
    var header;
    if (hdr) header = assign(hdr);
    else if (rows[0].filter(function (x) { return x && !isNumCell(x); }).length >= Math.ceil(k / 2) || rows[0].every(function (x) { return !x || /^(19|20)\d\d$/.test(x) || !isNumCell(x); })) header = rows.shift();
    else header = cols.map(function (_, ci) { return "Column " + (ci + 1); });
    header = header.map(function (x, ci) { return x || (ci === 0 ? "Item" : "Column " + (ci + 1)); });
    if (rows.length < 2) return null;
    return { header: header, rows: rows, nRows: rows.length, nCols: k };
  }
  function toTSV(t) {
    var cl = function (s) { return String(s == null ? "" : s).replace(/[\t\r\n]+/g, " ").trim(); };
    return [t.header].concat(t.rows).map(function (r) { return r.map(cl).join("\t"); }).join("\n");
  }

  /* ───────────────────────── story text ───────────────────────── */
  function pageText(pages, from, to) {
    var paras = [];
    (pages || []).forEach(function (pg) {
      if ((from && pg.n < from) || (to && pg.n > to)) return;
      var cur = "", prev = null;
      pg.lines.forEach(function (l) {
        var gap = prev ? prev.y - l.y : 0;
        var tableLine = l.cells.length >= 3;
        var prevTable = !!prev && prev.cells.length >= 3;
        // table rows: one row per line, the table as one block
        if (tableLine && prevTable && gap <= Math.max(prev.size, l.size) * 3) { cur += "\n" + l.text; prev = l; return; }
        var newPara = !prev || gap > Math.max(prev.size, l.size) * 1.6 || tableLine || prevTable || Math.abs(l.size - prev.size) > 1.5;
        if (newPara) { if (cur.trim()) paras.push(cur.trim()); cur = l.text; }
        else cur += /-$/.test(cur) ? l.text : " " + l.text;
        prev = l;
      });
      if (cur.trim()) paras.push(cur.trim());
    });
    return paras.join("\n\n");
  }

  /* ───────────────────────── extract ───────────────────────── */
  async function extract(buf, o) {
    o = o || {};
    var lib = o.lib || (await load());
    var max = o.maxPages || MAX_PAGES;
    var task = lib.getDocument({
      data: buf instanceof Uint8Array ? buf : new Uint8Array(buf),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0, // errors only
    });
    var doc;
    try {
      doc = await task.promise;
    } catch (e) {
      try { task.destroy(); } catch (x) {}
      if (e && e.name === "PasswordException") throw new Error("This PDF is password-protected. Open it, copy the text and paste it instead.");
      throw new Error("This PDF could not be read" + (e && e.message ? " (" + e.message + ")" : "") + ".");
    }
    try {
      var n = doc.numPages, read = Math.min(n, max);
      var pages = [], noText = [];
      for (var p = 1; p <= read; p++) {
        if (o.onProgress) o.onProgress(p - 1, read);
        var page = await doc.getPage(p);
        var tc = await page.getTextContent();
        var lines = linesFromItems(tc.items);
        var chars = lines.reduce(function (s, l) { return s + l.text.replace(/\s/g, "").length; }, 0);
        if (chars < 3) noText.push(p);
        pages.push({ n: p, lines: lines, chars: chars });
        try { page.cleanup(); } catch (x) {}
      }
      if (o.onProgress) o.onProgress(read, read);
      var total = pages.reduce(function (s, pg) { return s + pg.chars; }, 0);
      return {
        pageCount: n,
        pagesRead: read,
        truncated: n > read,
        pages: pages,
        noTextPages: noText,
        scanned: total < Math.max(20, read * 5) || noText.length === read,
        tables: findTables(pages),
      };
    } finally {
      try { await doc.destroy(); } catch (x) {}
    }
  }

  var API = { load: load, extract: extract, linesFromItems: linesFromItems, findTables: findTables, pageText: pageText, toTSV: toTSV, isNumCell: isNumCell, MAX_PAGES: MAX_PAGES };
  IAS.pdf = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-files.js ===== */
try {
/* ias-files.js — "Add a file" for the AI draft dialog (plain JS, classic script, window.IAS).
 *
 * One drop zone at the top of the draft dialog (both modes): drop or choose .txt .csv .tsv .xlsx .pdf
 * (several at once — e.g. a story text + a data sheet + a PDF report). Each file gets a preview card
 * (type, size, pages / sheets / rows) and the user decides what to use:
 *   text   → "Use as story text"  (appended to “Your text”, the source of the AI draft)
 *   tables → "Use as data"        (handed to Data → story as TSV, the format its parser reads)
 * Readers: ias-xlsx.js (own ZIP + XML reader) and ias-pdf.js (pdf.js, loaded only when a PDF is dropped).
 * Files are read in the browser; nothing is uploaded.
 *
 * Grounding: the file names (and PDF pages) are recorded in section.ai.source / section.ai.files of
 * the AI sections; for text drafts every number in an AI section must appear in the source text,
 * otherwise it is listed in section.ai.flags ("Check numbers"). Quotes are checked word for word
 * against the same source text by ias-style.js. The review checklist shows "Source: …".
 *
 *   IAS.files.sourceLine() → "Source: city-budget-2027.pdf, p. 4–6; budget.xlsx (sheet Budget 2027)" | ""
 *   IAS.files.numberFlags(text, source) → numbers in text that are not in source (pure)
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.files) return;

  var MAX_FILE = 60 * 1024 * 1024; // 60 MB
  var ACCEPT = ".txt,.csv,.tsv,.xlsx,.pdf,text/plain,text/csv,text/tab-separated-values,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  var LONG_WORDS = 1500;

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "text") e.textContent = v;
      else if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function fmtSize(n) { return n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
  function words(t) { return String(t || "").split(/\s+/).filter(Boolean).length; }
  function pagesLabel(a, b) { return a === b ? "p. " + a : "p. " + a + "–" + b; }
  function kindOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || "");
    var ext = m ? m[1].toLowerCase() : "";
    return { txt: "txt", text: "txt", md: "txt", csv: "csv", tsv: "tsv", tab: "tsv", xlsx: "xlsx", xlsm: "xlsx", pdf: "pdf" }[ext] || (ext === "xls" ? "xls" : "");
  }

  /* ───────────────────────── number check (pure) ───────────────────────── */
  function canon(raw) { var n = parseFloat(String(raw).replace(/,/g, "")); return isFinite(n) ? String(+n.toFixed(4)) : null; }
  function numbersIn(text) {
    var out = [];
    String(text || "").replace(/\d[\d,]*(?:\.\d+)?/g, function (m) {
      var raw = m.replace(/[.,]+$/, "");
      var c = canon(raw);
      if (c != null) out.push({ raw: raw, n: c });
      return m;
    });
    return out;
  }
  // numbers 0–10 are skipped: counts and ordinals, often spelled out in the source ("three")
  function numberFlags(text, source) {
    var have = {};
    numbersIn(source).forEach(function (x) { have[x.n] = 1; });
    var bad = [];
    numbersIn(text).forEach(function (x) {
      var v = parseFloat(x.n);
      if (Number.isInteger(v) && v >= 0 && v <= 10) return;
      if (!have[x.n] && bad.indexOf(x.raw) < 0) bad.push(x.raw);
    });
    return bad;
  }

  /* ───────────────────────── reading files ───────────────────────── */
  function readText(file) {
    return file.text().then(function (t) { return String(t).replace(/^﻿/, "").replace(/\r\n?/g, "\n"); });
  }
  function dsParse(text) { try { return IAS.dataStory && IAS.dataStory.parse ? IAS.dataStory.parse(text) : null; } catch (e) { return null; } }
  function asTable(text) {
    var t = dsParse(text);
    if (!t || t.delim === "lines" || !t.numeric.length || t.header.length < 2 || t.rows.length < 2) return null;
    return { header: t.header, rows: t.rows };
  }
  async function readFile(F, onStatus) {
    var k = F.kind;
    if (k === "txt" || k === "csv" || k === "tsv") {
      var text = await readText(F.file);
      F.text = text;
      var tb = asTable(text);
      if (tb) F.tables = [{ label: "Table", header: tb.header, rows: tb.rows, where: "" }];
      F.meta = (tb ? tb.rows.length + " rows × " + tb.header.length + " columns" : words(text).toLocaleString("en-US") + " words");
      F.textOk = k === "txt" && words(text) >= 5;
      return;
    }
    if (k === "xlsx") {
      if (!IAS.xlsx) throw new Error("The spreadsheet reader (ias-xlsx.js) is not loaded.");
      var wb = await IAS.xlsx.read(await F.file.arrayBuffer());
      F.tables = [];
      wb.sheets.forEach(function (s) {
        var t = IAS.xlsx.table(s);
        if (!t.nRows || !t.header.length) return;
        F.tables.push({ label: "Sheet “" + s.name + "”", sheet: s.name, header: t.header, rows: t.rows, notes: t.notes, hidden: s.hidden, where: "sheet " + s.name });
      });
      F.meta = wb.sheets.length + " sheet" + (wb.sheets.length === 1 ? "" : "s") + (F.tables.length ? " · " + F.tables.map(function (t) { return t.rows.length; }).reduce(function (a, b) { return a + b; }, 0) + " rows" : "");
      if (!F.tables.length) F.warn = "No table with data found in this workbook.";
      return;
    }
    if (k === "pdf") {
      if (!IAS.pdf) throw new Error("The PDF reader (ias-pdf.js) is not loaded.");
      onStatus("Loading the PDF reader…", 0);
      var buf = await F.file.arrayBuffer();
      var r = await IAS.pdf.extract(buf, { onProgress: function (d, n) { onStatus("Reading page " + Math.min(d + 1, n) + " of " + n + "…", n ? (d / n) * 100 : 0); } });
      F.pdf = r;
      F.from = 1; F.to = r.pagesRead;
      F.meta = r.pageCount + " page" + (r.pageCount === 1 ? "" : "s") + (r.tables.length ? " · " + r.tables.length + " possible table" + (r.tables.length === 1 ? "" : "s") : "");
      F.tables = r.scanned ? [] : r.tables.map(function (t, i) {
        return { label: "Table " + (i + 1) + " · p. " + t.page, page: t.page, header: t.header, rows: t.rows, editable: true, where: "p. " + t.page };
      });
      F.textOk = !r.scanned;
      return;
    }
    if (k === "xls") throw new Error("Old Excel files (.xls) can't be read. In Excel, use File › Save As › .xlsx, or copy the cells and paste them.");
    throw new Error("This file type isn't supported. Use .txt, .csv, .tsv, .xlsx or .pdf.");
  }

  /* ───────────────────────── session state (survives closing the dialog) ───────────────────────── */
  var S = {
    files: [],
    story: [],      // [{name, from, to, sig}] text added to “Your text”
    data: null,     // {name, where, tsv}
    run: null,      // snapshot when “Write the draft” is clicked: {text, sources, at}
    dataRun: null,  // snapshot when “Create data story” is clicked: {source, at}
  };
  var seq = 0;

  /* ───────────────────────── CSS ───────────────────────── */
  var CSS =
    ".ias-fi{margin:4px 0 6px}" +
    ".ias-fi-drop{display:flex;gap:10px;align-items:center;flex-wrap:wrap;border:1.5px dashed #b9ad98;border-radius:10px;padding:10px 12px;background:#fffdf8;font-size:13.5px;color:#5b564d}" +
    ".ias-fi-drop.over{border-color:#D6452F;background:#fff3ee}" +
    ".ias-dr .ias-fi-drop button{min-height:34px;padding:0 14px}" +
    ".ias-fi-drop small{flex:1 1 220px}" +
    ".ias-fi-card{margin-top:8px;border:1px solid var(--rule,#D9D1C3);border-radius:10px;background:#fffdf8;padding:10px 12px}" +
    ".ias-fi-head{display:flex;gap:10px;align-items:center}" +
    ".ias-fi-badge{flex:none;font:700 10.5px/1 ui-monospace,Menlo,monospace;padding:4px 6px;border-radius:5px;background:#1B1A17;color:#fff;letter-spacing:.04em}" +
    ".ias-fi-badge.pdf{background:#D6452F}.ias-fi-badge.xlsx{background:#2f7d4f}.ias-fi-badge.csv,.ias-fi-badge.tsv{background:#2E8C99}" +
    ".ias-fi-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}" +
    ".ias-fi-meta{font-size:12.5px;color:#5b564d;white-space:nowrap}" +
    ".ias-dr button.ias-fi-x{min-height:28px;width:28px;padding:0;border-radius:50%;border-color:transparent;font-size:16px;line-height:1}" +
    ".ias-fi-row{display:flex;gap:8px 10px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:13.5px}" +
    ".ias-dr .ias-fi-row button{min-height:32px;padding:0 12px;font-size:13px}" +
    ".ias-dr .ias-fi-row button.done{border-color:#2f7d4f;color:#2f7d4f}" +
    ".ias-fi-row input[type=number]{width:64px;height:30px;border:1px solid var(--rule,#D9D1C3);border-radius:6px;padding:0 6px;background:#fff;font:inherit}" +
    ".ias-dr .ias-fi-row select{width:auto;height:32px;min-width:160px}" +
    ".ias-fi-msg{font-size:13px;margin:8px 0 0;color:#5b564d}.ias-fi-msg.warn{color:#8a5a00}.ias-fi-msg.err{color:#8c2a1b;font-weight:600}" +
    ".ias-fi-tbl{margin-top:8px;border-top:1px solid #eee5d6;padding-top:8px}" +
    ".ias-fi-tbl.ignored{opacity:.5}" +
    ".ias-fi-tname{font-size:13px;font-weight:600}" +
    ".ias-fi-grid{max-height:190px;overflow:auto;margin-top:6px;border:1px solid #e7dfd1;border-radius:6px}" +
    ".ias-fi-grid table{border-collapse:collapse;font-size:12.5px;width:100%;background:#fff}" +
    ".ias-fi-grid th,.ias-fi-grid td{border:1px solid #eee5d6;padding:3px 6px;text-align:left;white-space:nowrap}" +
    ".ias-fi-grid th{background:#f3eee4;position:sticky;top:0}" +
    ".ias-fi-grid td[contenteditable]:focus,.ias-fi-grid th[contenteditable]:focus{outline:2px solid #2E8C99;outline-offset:-2px}" +
    ".ias-fi-bar{height:5px;border-radius:3px;background:#e7dfd1;margin-top:8px;overflow:hidden}.ias-fi-bar>i{display:block;height:100%;width:0;background:#2E8C99;transition:width .15s}";
  function ensureCss() {
    if (document.getElementById("ias-files-css")) return;
    var st = document.createElement("style");
    st.id = "ias-files-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ───────────────────────── dialog plumbing ───────────────────────── */
  var cur = null; // {back, zone, cards}
  function $in(sel) { return cur && cur.back ? cur.back.querySelector(sel) : null; }
  function modeButtons() { var m = $in(".ias-ds-modes"); return m ? m.querySelectorAll("button") : []; }
  function setMode(data) {
    var b = modeButtons();
    var btn = b[data ? 1 : 0];
    if (btn && btn.getAttribute("aria-pressed") !== "true") btn.click();
  }
  function fire(el) { try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {} }
  function srcLabel(s) { return s.name + (s.from ? ", " + pagesLabel(s.from, s.to) : s.where ? " (" + s.where + ")" : ""); }

  function useText(F, btn) {
    var ta = $in("#ias-dr-text");
    if (!ta) return;
    var text = F.pdf ? IAS.pdf.pageText(F.pdf.pages, F.from, F.to) : F.text;
    text = String(text || "").trim();
    if (!text) { msg(F, "No text on these pages.", "warn"); return; }
    setMode(false);
    var before = ta.value.replace(/\s+$/, "");
    ta.value = before ? before + "\n\n" + text : text;
    fire(ta);
    S.story = S.story.filter(function (s) { return s.name !== F.name || s.from !== (F.pdf ? F.from : null); });
    S.story.push({ name: F.name, from: F.pdf ? F.from : null, to: F.pdf ? F.to : null, sig: text.slice(0, 160) });
    if (btn) { btn.textContent = "✓ Added to “Your text”"; btn.classList.add("done"); }
    var n = words(ta.value);
    msg(F, "Added " + words(text).toLocaleString("en-US") + " words to “Your text”." + (n > LONG_WORDS ? " The text is now " + n.toLocaleString("en-US") + " words — long texts are slow and less accurate; pick fewer pages or trim it." : ""), n > LONG_WORDS ? "warn" : "");
    try { ta.scrollIntoView({ block: "nearest" }); } catch (e) {}
  }
  function gridValues(T, gridEl) {
    if (!T.editable || !gridEl) return { header: T.header, rows: T.rows };
    var trs = gridEl.querySelectorAll("tr");
    var all = Array.prototype.map.call(trs, function (tr) { return Array.prototype.map.call(tr.children, function (c) { return c.textContent.replace(/\s+/g, " ").trim(); }); });
    return { header: all[0] || T.header, rows: all.slice(1).filter(function (r) { return r.some(Boolean); }) };
  }
  function useData(F, T, gridEl, btn) {
    var dta = $in("#ias-ds-text");
    if (!dta) { msg(F, "The Data → story mode isn't available.", "err"); return; }
    var v = gridValues(T, gridEl);
    var tsv = [v.header].concat(v.rows).map(function (r) { return r.map(function (x) { return String(x == null ? "" : x).replace(/[\t\r\n]+/g, " ").trim(); }).join("\t"); }).join("\n");
    setMode(true);
    dta.value = tsv;
    fire(dta);
    var src = $in("#ias-ds-source");
    var label = F.name + (T.where ? ", " + T.where : "");
    if (src && (!src.value.trim() || (S.data && src.value === S.data.label))) { src.value = label; fire(src); }
    var topic = $in("#ias-ds-topic");
    if (topic && !topic.value.trim() && T.notes && T.notes.length) topic.value = T.notes[0].slice(0, 160);
    S.data = { name: F.name, where: T.where || "", from: T.page || null, to: T.page || null, tsv: tsv, label: label };
    if (cur) Array.prototype.forEach.call(cur.cards.querySelectorAll("button.ias-fi-use"), function (b) { b.textContent = "Use as data"; b.classList.remove("done"); });
    if (btn) { btn.textContent = "✓ Used as data"; btn.classList.add("done"); }
    msg(F, "The table is in “Your data” below. Check the columns and units, then write the story.", "");
  }
  function msg(F, text, kind) {
    if (!F.msgEl) return;
    F.msgEl.textContent = text || "";
    F.msgEl.className = "ias-fi-msg" + (kind ? " " + kind : "");
    F.msgEl.hidden = !text;
  }

  function gridEl(T) {
    var tbl = h("table");
    var max = T.editable ? 60 : 8;
    var tr = h("tr");
    T.header.forEach(function (x) { tr.appendChild(h("th", { scope: "col", contenteditable: T.editable ? "true" : null, text: x })); });
    tbl.appendChild(h("thead", null, [tr]));
    var tb = h("tbody");
    T.rows.slice(0, max).forEach(function (r) {
      var row = h("tr");
      r.forEach(function (x) { row.appendChild(h("td", { contenteditable: T.editable ? "true" : null, text: x })); });
      tb.appendChild(row);
    });
    tbl.appendChild(tb);
    return h("div", { class: "ias-fi-grid", role: "region", "aria-label": T.label + (T.editable ? " (editable)" : ""), tabindex: "0" }, [tbl]);
  }

  function renderCard(F) {
    var card = F.card;
    card.textContent = "";
    var x = h("button", { type: "button", class: "ias-fi-x", title: "Remove " + F.name, "aria-label": "Remove " + F.name, text: "×" });
    x.addEventListener("click", function () { S.files = S.files.filter(function (f) { return f !== F; }); card.remove(); });
    card.appendChild(h("div", { class: "ias-fi-head" }, [
      h("span", { class: "ias-fi-badge " + F.kind, text: (F.kind || "?").toUpperCase() }),
      h("span", { class: "ias-fi-name", title: F.name, text: F.name }),
      h("span", { class: "ias-fi-meta", text: fmtSize(F.size) + (F.meta ? " · " + F.meta : "") }),
      x,
    ]));
    F.msgEl = h("p", { class: "ias-fi-msg", role: "status", "aria-live": "polite", hidden: true });
    if (F.busy) {
      F.barEl = h("div", { class: "ias-fi-bar" }, [h("i")]);
      card.appendChild(F.barEl);
      card.appendChild(F.msgEl);
      msg(F, F.busyText || "Reading…", "");
      return;
    }
    if (F.error) { card.appendChild(F.msgEl); msg(F, F.error, "err"); return; }
    // PDF notes
    if (F.pdf) {
      var r = F.pdf;
      if (r.scanned) card.appendChild(h("p", { class: "ias-fi-msg err", text: "This PDF is a scanned image — text recognition isn't supported yet; paste the text instead." }));
      else {
        var notes = [];
        if (r.truncated) notes.push("Only the first " + r.pagesRead + " of " + r.pageCount + " pages were read.");
        if (r.noTextPages.length) notes.push(r.noTextPages.length + " page" + (r.noTextPages.length === 1 ? " has" : "s have") + " no text layer (scanned) and " + (r.noTextPages.length === 1 ? "is" : "are") + " skipped: p. " + r.noTextPages.slice(0, 12).join(", ") + (r.noTextPages.length > 12 ? "…" : "") + ".");
        if (notes.length) card.appendChild(h("p", { class: "ias-fi-msg warn", text: notes.join(" ") }));
      }
    }
    if (F.warn) card.appendChild(h("p", { class: "ias-fi-msg warn", text: F.warn }));
    // story text
    if (F.textOk) {
      var tb = h("button", { type: "button", text: "Use as story text" });
      tb.addEventListener("click", function () { useText(F, tb); });
      var row = h("div", { class: "ias-fi-row" });
      if (F.pdf) {
        var n = F.pdf.pagesRead;
        var a = h("input", { type: "number", min: "1", max: String(n), value: String(F.from), "aria-label": "First page" });
        var b = h("input", { type: "number", min: "1", max: String(n), value: String(F.to), "aria-label": "Last page" });
        var wc = h("span", { class: "ias-fi-meta" });
        var upd = function () {
          var f = Math.max(1, Math.min(n, parseInt(a.value, 10) || 1)), t = Math.max(f, Math.min(n, parseInt(b.value, 10) || n));
          F.from = f; F.to = t;
          wc.textContent = words(IAS.pdf.pageText(F.pdf.pages, f, t)).toLocaleString("en-US") + " words";
          tb.textContent = "Use as story text"; tb.classList.remove("done");
        };
        a.addEventListener("change", upd); b.addEventListener("change", upd);
        upd();
        row.appendChild(h("span", { text: "Text of pages" }));
        row.appendChild(a); row.appendChild(h("span", { text: "to" })); row.appendChild(b);
        row.appendChild(wc);
      } else row.appendChild(h("span", { class: "ias-fi-meta", text: words(F.text).toLocaleString("en-US") + " words" }));
      row.appendChild(tb);
      card.appendChild(row);
    }
    // tables
    var tables = F.tables || [];
    if (F.kind === "xlsx" && tables.length) {
      var sel = h("select", { "aria-label": "Sheet" });
      tables.forEach(function (t, i) { sel.appendChild(h("option", { value: String(i), text: t.sheet + " — " + t.rows.length + " rows × " + t.header.length + " columns" + (t.hidden ? " (hidden)" : "") })); });
      var holder = h("div");
      var showSheet = function () { holder.textContent = ""; holder.appendChild(tableBlock(F, tables[+sel.value], true)); };
      sel.addEventListener("change", showSheet);
      card.appendChild(h("div", { class: "ias-fi-row" }, [h("span", { text: "Sheet" }), sel]));
      card.appendChild(holder);
      showSheet();
    } else tables.forEach(function (t) { card.appendChild(tableBlock(F, t, tables.length === 1 && F.kind !== "pdf")); });
    if (F.pdf && !F.pdf.scanned && !tables.length) card.appendChild(h("p", { class: "ias-fi-msg", text: "No tables found. Tables in PDFs are found best effort; you can copy one from the PDF and paste it in “From a table or numbers”." }));
    card.appendChild(F.msgEl);
  }
  function tableBlock(F, T, single) {
    var box = h("div", { class: "ias-fi-tbl" + (T.ignored ? " ignored" : "") });
    var g = gridEl(T);
    var use = h("button", { type: "button", class: "ias-fi-use", text: "Use as data" });
    use.addEventListener("click", function () { T.ignored = false; box.classList.remove("ignored"); useData(F, T, g, use); });
    var head = h("div", { class: "ias-fi-row" }, [
      h("span", { class: "ias-fi-tname", text: (single && F.kind !== "xlsx" ? "Table" : T.label) + " · " + T.rows.length + " rows × " + T.header.length + " columns" }),
      use,
    ]);
    if (T.editable) {
      var ign = h("button", { type: "button", text: T.ignored ? "Show" : "Ignore" });
      ign.addEventListener("click", function () {
        T.ignored = !T.ignored;
        box.classList.toggle("ignored", T.ignored);
        g.hidden = T.ignored;
        ign.textContent = T.ignored ? "Show" : "Ignore";
      });
      head.appendChild(ign);
    }
    box.appendChild(head);
    if (T.editable) box.appendChild(h("p", { class: "ias-fi-msg warn", text: "Found automatically (best effort) — check every cell against the PDF; you can edit them here." }));
    if (T.notes && T.notes.length) box.appendChild(h("p", { class: "ias-fi-msg", text: "Above the table: " + T.notes.join(" · ").slice(0, 200) }));
    g.hidden = !!T.ignored;
    box.appendChild(g);
    if (!T.editable && T.rows.length > 8) box.appendChild(h("p", { class: "ias-fi-msg", text: "Showing 8 of " + T.rows.length + " rows; all rows are used." }));
    return box;
  }

  async function addFiles(list) {
    Array.prototype.forEach.call(list || [], function (file) {
      var F = { id: ++seq, file: file, name: file.name, size: file.size, kind: kindOf(file.name) };
      if (!F.kind && /^text\//.test(file.type)) F.kind = "txt";
      if (!F.kind && file.type === "application/pdf") F.kind = "pdf";
      S.files.push(F);
      F.card = h("div", { class: "ias-fi-card", "data-kind": F.kind || "" });
      if (cur) cur.cards.appendChild(F.card);
      if (file.size > MAX_FILE) { F.error = "This file is too large (" + fmtSize(file.size) + "; the limit is " + fmtSize(MAX_FILE) + ")."; renderCard(F); return; }
      F.busy = true; F.busyText = "Reading…";
      renderCard(F);
      readFile(F, function (text, pct) {
        F.busyText = text;
        msg(F, text, "");
        if (F.barEl && pct != null) F.barEl.firstChild.style.width = Math.max(2, pct) + "%";
      }).catch(function (e) {
        console.warn("[IAS.files]", F.name, e);
        F.error = (e && e.message) || String(e);
      }).then(function () {
        F.busy = false;
        renderCard(F);
      });
    });
  }

  function attach(back) {
    if (!back || back.querySelector(".ias-fi")) return;
    var body = back.querySelector(".ias-dr-body");
    var dlg = back.querySelector(".ias-dr");
    if (!body || !dlg) return;
    ensureCss();
    var input = h("input", { type: "file", multiple: true, accept: ACCEPT, hidden: true, "aria-hidden": "true", tabindex: "-1" });
    var add = h("button", { type: "button", text: "Add a file…" });
    var drop = h("div", { class: "ias-fi-drop" }, [
      add,
      h("small", { text: "or drop files here: .txt, .csv, .tsv, .xlsx, .pdf — read on this computer, never uploaded. Paste text below as before." }),
      input,
    ]);
    var cards = h("div", { class: "ias-fi-cards" });
    var zone = h("div", { class: "ias-fi", role: "group", "aria-label": "Add a file" }, [drop, cards]);
    body.insertBefore(zone, body.firstChild);
    // the Data → story mode switch hides other body children; this zone belongs to both modes
    new MutationObserver(function () { if (zone.classList.contains("ias-ds-hidden")) zone.classList.remove("ias-ds-hidden"); }).observe(zone, { attributes: true, attributeFilter: ["class"] });
    var modes = body.querySelector(".ias-ds-modes");
    if (modes) body.insertBefore(zone, modes.nextSibling);
    cur = { back: back, zone: zone, cards: cards };
    S.files.forEach(function (F) { if (F.card) cards.appendChild(F.card); });
    add.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () { addFiles(input.files); input.value = ""; });
    var depth = 0;
    dlg.addEventListener("dragenter", function (e) { if (hasFiles(e)) { depth++; drop.classList.add("over"); e.preventDefault(); } });
    dlg.addEventListener("dragleave", function () { if (--depth <= 0) { depth = 0; drop.classList.remove("over"); } });
    dlg.addEventListener("dragover", function (e) { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    dlg.addEventListener("drop", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0; drop.classList.remove("over");
      addFiles(e.dataTransfer.files);
    });
  }
  function hasFiles(e) {
    var t = e.dataTransfer && e.dataTransfer.types;
    return !!t && Array.prototype.indexOf.call(t, "Files") >= 0;
  }

  /* ───────────────────────── grounding: snapshots + provenance ───────────────────────── */
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest(".ias-dr button") : null;
    if (!b) return;
    var label = (b.textContent || "").trim();
    if (label === "Write the draft" || /^Download model/.test(label)) {
      var ta = document.getElementById("ias-dr-text");
      var text = ta ? ta.value : "";
      S.run = { text: text, at: Date.now(), sources: S.story.filter(function (s) { return text.indexOf(s.sig) >= 0; }) };
    } else if (label === "Create data story") {
      var dta = document.getElementById("ias-ds-text");
      var norm = function (s) { return String(s || "").replace(/\s+/g, " ").trim(); };
      S.dataRun = { at: Date.now(), source: S.data && dta && norm(dta.value) === norm(S.data.tsv) ? S.data : null };
    }
  }, true);

  function sections() { try { return (window.articleStructure && window.articleStructure.sections) || (typeof articleStructure !== "undefined" ? articleStructure.sections : []) || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function plain(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(html || "").replace(/<(br|\/p|\/li|\/h\d|\/blockquote|\/div)[^>]*>/gi, "$& ");
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  var SKIP = /^(src|image|images|media|color|bg|background|anim|display|max|locale|decimals|frame|duration|path|position|height|width|id|ai|style|layout|font|size|opacity|camera|lookAt|keys|url|href|poster)$/i;
  function dataText(d, out, depth) {
    if (depth > 6 || d == null) return;
    if (typeof d === "string") { out.push(/</.test(d) ? plain(d) : d); return; }
    if (typeof d === "number") { out.push(String(d)); return; }
    if (Array.isArray(d)) { d.forEach(function (x) { dataText(x, out, depth + 1); }); return; }
    if (typeof d === "object") Object.keys(d).forEach(function (k) { if (!SKIP.test(k)) dataText(d[k], out, depth + 1); });
  }
  function sectionText(s) {
    var out = [s.title || "", plain(s.content || "")];
    dataText(s.data, out, 0);
    return out.join(" ");
  }
  function refresh() { try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {} }

  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (!d || d.source !== "template") return;
    var id = String(d.template || "");
    var fresh = function (r) { return r && Date.now() - r.at < 30 * 60 * 1000; };
    if ((id === "ai-draft" || id === "ai-draft-tpl") && fresh(S.run)) {
      var run = S.run;
      S.run = null;
      var files = run.sources.map(function (s) { return { name: s.name, from: s.from, to: s.to }; });
      var label = files.map(srcLabel).join("; ");
      sections().forEach(function (sec) {
        if (!sec || !sec.ai || !sec.ai.text) return;
        if (files.length) { sec.ai.files = files; sec.ai.source = "draft · " + label; }
        var flags = numberFlags(sectionText(sec), run.text);
        if (flags.length) sec.ai.flags = (sec.ai.flags || []).concat(flags).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 30);
      });
      refresh();
    } else if (id === "ai-data-story" && fresh(S.dataRun)) {
      var src = S.dataRun.source;
      S.dataRun = null;
      if (!src) return;
      var f = { name: src.name, from: src.from, to: src.to, where: src.from ? "" : src.where };
      sections().forEach(function (sec) {
        if (!sec || !sec.ai) return;
        sec.ai.files = [f];
        sec.ai.source = "data story · " + srcLabel(f);
      });
      refresh();
    }
  });

  function sourceLine() {
    var seen = {}, list = [];
    sections().forEach(function (sec) {
      var fs = sec && sec.ai && Array.isArray(sec.ai.files) ? sec.ai.files : [];
      fs.forEach(function (f) { var l = srcLabel(f); if (!seen[l]) { seen[l] = 1; list.push(l); } });
    });
    return list.length ? "Source: " + list.join("; ") : "";
  }

  function watch() {
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          // after ias-datastory.js has added its mode switch (it attaches on a 0 ms timer too)
          if (n.nodeType === 1 && n.classList && n.classList.contains("ias-dr-back")) setTimeout(function () { attach(n); }, 0);
        });
        Array.prototype.forEach.call(m.removedNodes, function (n) { if (cur && n === cur.back) cur = null; });
      });
    }).observe(document.body, { childList: true });
  }
  if (document.body) watch();
  else document.addEventListener("DOMContentLoaded", watch);

  IAS.files = { sourceLine: sourceLine, numberFlags: numberFlags, add: addFiles, _state: S };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-audio-text.js ===== */
try {
/* ias-audio-text.js — "Use article text" for Scene › Audio (text to speech).
 * Fills the Text to Speech box with the whole current article as plain text (headline,
 * summary, section headings and paragraphs, in order), so nobody has to copy and paste.
 * Typing or pasting into the box still works as before. The fill goes through the browser's
 * own edit history, so Ctrl/⌘+Z in the box brings the previous text back.
 * Also marks voice qualities whose model file isn't installed as "not installed" (/api/tts-dtypes).
 * Skipped: picture captions, 3D sections, tables of numbers, the byline and template notes
 * marked "delete before publishing". Section HTML is parsed in an inert document (no scripts,
 * no image loads).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.audioText) return;

  function sections() {
    // articleStructure is a top-level `let` in index.html: a shared global name, not a window property
    try { return (typeof articleStructure !== "undefined" && articleStructure.sections) || []; } catch (e) { return []; }
  }
  var inert = document.implementation.createHTMLDocument("");
  function clean(t) { return String(t || "").replace(/\s+/g, " ").trim(); }

  // a picture caption written as a small paragraph right after a picture/video paragraph
  function isCaption(el) {
    if (el.tagName !== "P") return false;
    if (/caption/i.test(el.className || "")) return true;
    var prev = el.previousElementSibling;
    var afterMedia = prev && prev.querySelector && prev.querySelector("img, video, picture, iframe") && !clean(prev.textContent);
    return !!(afterMedia && /font-size|opacity/i.test(el.getAttribute("style") || ""));
  }
  // text blocks of one section's HTML, in reading order
  function blocks(html) {
    var box = inert.createElement("div");
    box.innerHTML = String(html || "");
    Array.prototype.forEach.call(box.querySelectorAll("script, style, figcaption, figure, table, svg, button, .ias-ai-label, [aria-hidden='true']"), function (n) { n.remove(); });
    var out = [];
    var picked = box.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, blockquote");
    if (!picked.length) { var all = clean(box.textContent); if (all) out.push(all); return out; }
    Array.prototype.forEach.call(picked, function (el) {
      if (el.closest("li") && el.tagName !== "LI") return; // text inside a list item is read with it
      if (el.tagName === "P" && el.closest("blockquote")) return; // the quote is read as one block
      if (isCaption(el)) return;
      var t = clean(el.textContent);
      if (/^scroll\b/i.test(t) && t.split(" ").length <= 14) return; // "Scroll to ride…" reader hints
      if (t) out.push(t);
    });
    return out;
  }

  // The whole article as plain text, paragraphs separated by blank lines.
  function articleText() {
    var parts = [];
    sections().forEach(function (s, i) {
      if (!s || s.type !== "article") return;
      if (/delete before publishing/i.test(s.title || "")) return;
      if (s.iasTitleCard && i === 0) {
        // headline + one-line summary (the italic line); the kicker and byline are not read
        var tc = inert.createElement("div");
        tc.innerHTML = s.content || "";
        var dek = tc.querySelector("em");
        if (clean(s.title)) parts.push(clean(s.title));
        if (dek && clean(dek.textContent)) parts.push(clean(dek.textContent));
        return;
      }
      if (!s.iasClosing && clean(s.title)) parts.push(clean(s.title));
      blocks(s.content).forEach(function (b) { if (parts[parts.length - 1] !== b) parts.push(b); });
    });
    return parts.join("\n\n");
  }

  function articleTitle() {
    var s = sections()[0];
    return s && s.type === "article" ? clean(s.title) : "";
  }

  // replace the box's text through the edit history (so Ctrl/⌘+Z undoes it)
  function setBoxText(box, text) {
    box.focus();
    box.select();
    var ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) {}
    if (!ok || box.value !== text) { box.value = text; box.dispatchEvent(new Event("input", { bubbles: true })); }
    box.setSelectionRange(0, 0);
    box.scrollTop = 0;
  }

  function note(msg, kind) {
    if (IAS.toast) try { IAS.toast(msg, kind || "info"); return; } catch (e) {}
    var n = document.getElementById("ias-audio-text-note");
    if (n) n.textContent = msg;
  }

  function useArticle() {
    var box = document.getElementById("audio-text-input");
    if (!box) return;
    var text = articleText();
    if (!text) { note("This article has no text yet. Write some sections first, or type the text here.", "warning"); return; }
    setBoxText(box, text);
    var title = document.getElementById("audio-title-input");
    if (title && !clean(title.value) && articleTitle()) title.value = articleTitle();
    var words = text.split(/\s+/).filter(Boolean).length;
    var mins = Math.max(1, Math.round(words / 150));
    var n = document.getElementById("ias-audio-text-note");
    if (n) n.textContent = words.toLocaleString() + " words from the article (about " + mins + " min of speech). Edit it here if you like; Ctrl/⌘+Z brings back the old text.";
  }

  function mount() {
    var box = document.getElementById("audio-text-input");
    if (!box || document.getElementById("ias-audio-use-article")) return !!box;
    var row = document.createElement("div");
    row.className = "ias-audio-text-row";
    var b = document.createElement("button");
    b.type = "button";
    b.id = "ias-audio-use-article";
    b.textContent = "Use article text";
    b.title = "Fill the box with the whole article (headline, summary, headings and paragraphs). You can still type or paste your own text.";
    b.addEventListener("click", useArticle);
    var n = document.createElement("span");
    n.id = "ias-audio-text-note";
    n.setAttribute("aria-live", "polite");
    n.textContent = "Or type or paste any text.";
    row.appendChild(b);
    row.appendChild(n);
    box.parentNode.insertBefore(row, box);
    return true;
  }

  var css = document.createElement("style");
  css.textContent =
    ".ias-audio-text-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:2px 0 8px}" +
    "#ias-audio-use-article{width:auto;margin:0;min-height:32px;padding:0 12px;border-radius:8px;border:1px solid #2E8C99;background:#fff;color:#1f6a74;font-weight:600;cursor:pointer}" +
    "#ias-audio-use-article:hover{background:#e9f3f4}" +
    "#ias-audio-use-article:focus-visible{outline:2px solid #2E8C99;outline-offset:2px}" +
    "#ias-audio-text-note{font-size:12.5px;color:#5b564d;flex:1 1 160px}";
  (document.head || document.documentElement).appendChild(css);

  if (!mount()) {
    var tries = 0;
    var t = setInterval(function () { if (mount() || ++tries > 40) clearInterval(t); }, 500);
  }

  // Quality menu: only voice qualities whose model file is installed can be picked
  // (the studio ships "Standard" = q8; the server also falls back to it).
  function markInstalledQualities() {
    var sel = document.getElementById("audio-dtype-select");
    if (!sel || sel.dataset.iasChecked) return;
    sel.dataset.iasChecked = "1";
    fetch("/api/tts-dtypes", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !Array.isArray(j.installed) || !j.installed.length) return;
      Array.prototype.forEach.call(sel.options, function (o) {
        var ok = j.installed.indexOf(o.value) >= 0;
        o.disabled = !ok;
        if (!ok && !/not installed/.test(o.textContent)) o.textContent += " — not installed";
      });
      if (j.installed.indexOf(sel.value) < 0) sel.value = j.installed.indexOf("q8") >= 0 ? "q8" : j.installed[0];
      sel.title = "Only installed voice qualities can be picked. Standard is included with the studio.";
      // only one quality installed (the normal case): nothing to choose, so hide the menu
      if (j.installed.length === 1) {
        var group = sel.closest(".input-group") || sel.parentNode;
        if (group) { group.hidden = true; group.style.display = "none"; }
      }
    }).catch(function () {});
  }
  markInstalledQualities();
  if (!document.getElementById("audio-dtype-select")) setTimeout(markInstalledQualities, 3000);

  IAS.audioText = { articleText: articleText, useArticle: useArticle, markInstalledQualities: markInstalledQualities };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
