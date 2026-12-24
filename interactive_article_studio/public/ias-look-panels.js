/* ias-look-panels.js: drawings and motion for the insides of the steps, the "Add section" menu, dialogs, toasts,
   Help and Ask (plain JavaScript, no libraries). Studio screens only: decorates what other files draw, never
   changes a label, an id, the tab order or what a click does. Styles: ias-look-panels.css. */
(function () {
  "use strict";
  var W = window, D = document;
  if (W.__iasLookPanels) return;
  W.__iasLookPanels = true;
  var IAS = (W.IAS = W.IAS || {});
  var still = W.matchMedia ? W.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  /* ── cut-paper drawings, 96 x 64. Finished when still; the parts with an lk* class play on hover and focus ── */
  var P = "#fffdf8", INK = "#2b2620", RED = "#d6452f", TEAL = "#2e8c99", OCH = "#dca63c", GRN = "#4f8a5b", NAVY = "#2b4a5e", COR = "#e2705c", SKY = "#a9d5d6", SAND = "#f0e3cb", GREY = "#c4b9a6";
  function st(d, more) { var s = (d ? "--d:" + d + "ms;" : "") + (more || ""); return s ? ' style="' + s + '"' : ""; }
  function r(x, y, w, h, f, rx, c, d, more) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"' + (rx ? ' rx="' + rx + '"' : "") + (c ? ' class="' + c + '"' : "") + st(d, more) + "/>"; }
  function c(x, y, q, f, cl, d, more) { return '<circle cx="' + x + '" cy="' + y + '" r="' + q + '" fill="' + f + '"' + (cl ? ' class="' + cl + '"' : "") + st(d, more) + "/>"; }
  function p(d1, f, cl, d, more) { return '<path d="' + d1 + '" fill="' + f + '"' + (cl ? ' class="' + cl + '"' : "") + st(d, more) + "/>"; }
  function l(d1, s, w, cl, d, x) { return '<path d="' + d1 + '" fill="none" stroke="' + s + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"' + (x || "") + (cl ? ' class="' + cl + '"' : "") + st(d) + "/>"; }
  function g(inner, cl, d, more) { return "<g" + (cl ? ' class="' + cl + '"' : "") + st(d, more) + ">" + inner + "</g>"; }
  function sheet(x, y, w, h, rx) { return r(x + 1.5, y + 2.5, w, h, "#1d1a16", rx || 3, "", 0, "opacity:.2") + r(x, y, w, h, P, rx || 3); }
  function bar(x, y, w, f, d) { return r(x, y, w, 3, f || GREY, 1.5, "lk-gx", d); }
  function txt(x, y, s, f, t) { return '<text x="' + x + '" y="' + y + '" font-size="' + s + '" font-weight="700" fill="' + f + '" text-anchor="middle" font-family="Inter Tight,system-ui,sans-serif">' + t + "</text>"; }
  function pin(x, y, f, d) { return g(p("M" + x + " " + y + "c-6 -7 -5 -13 0 -13s6 6 0 13z", f) + c(x, y - 8.3, 2, P), "lk-drop", d); }
  // a small paper landscape that stands up from its fold; look: 0 day, 1 before (bare), 2 dusk, 3 dusk without the house
  function scene(x, y, w, h, look) {
    var bare = look === 1 || look === 3; if (look === 3) look = 2;
    var sky = [SKY, "#e6d3b3", "#33526a"][look || 0], hill = ["#6fa877", "#c9a873", "#3f6f59"][look || 0], back = [TEAL, "#b3936a", NAVY][look || 0];
    return '<svg x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice">' + r(0, 0, 60, 40, sky) +
      c(47, 10, 5, look === 2 ? "#ffe6a3" : "#f3bd4e", "lk-rise") + p("M0 28 16 14 28 25 38 17 60 30V40H0z", back, "lk-stand", 40) + p("M0 31Q18 22 34 29T60 28V40H0z", hill, "lk-stand", 90) +
      (bare ? "" : g(p("M22 24h13v10H22z", P) + p("M20 25l8.5-8 8.5 8z", RED) + r(27, 28, 3.5, 6, look === 2 ? "#ffd36a" : NAVY), "lk-stand", 150) + g(r(43, 28, 1.5, 6, "#7a5236") + p("M38.5 30l5.2-13 5.2 13z", "#2f6b4c"), "lk-stand", 210)) + "</svg>";
  }
  function dots() { // one cluster that splits into three groups
    var o = "", cols = [P, OCH, "#f39b87"], n = 0;
    for (var a = 0; a < 3; a++) for (var i = 0; i < 9; i++, n++) {
      var x = 12 + a * 28.5 + (i % 3) * 7.5, y = 23 + ((i / 3) | 0) * 9, hx = 28 + (n % 7) * 7, hy = 18 + ((n / 7) | 0) * 9;
      o += c(x, y, 3.2, cols[a], "lk-dot", n * 7, "--x:" + (hx - x).toFixed(1) + "px;--y:" + (hy - y).toFixed(1) + "px");
    }
    return o;
  }
  var HAND = "M0 0c0-3 4-3 4 0v6l6 1.500c2 .6 2.5 2 2 4l-1 4.500H3L-1.5 10.500c-1-2 1-3 1.5-2z";
  var ART = {
    text: sheet(22, 8, 52, 50) + bar(29, 16, 26, INK) + bar(29, 24, 38, 0, 70) + bar(29, 31, 34, 0, 130) + bar(29, 38, 38, 0, 190) + bar(29, 45, 22, 0, 250),
    quote: sheet(12, 10, 72, 46) + g(p("M20 28c0-7 3-11 9-12l1 3c-3 1-4 3-4 5h4v9H20zM34 28c0-7 3-11 9-12l1 3c-3 1-4 3-4 5h4v9H34z", RED), "lk-pop") + bar(20, 39, 54, INK, 120) + bar(20, 46, 34, GREY, 200),
    method: sheet(20, 7, 56, 51) + r(20, 7, 56, 10, OCH, 3) + bar(25, 10.5, 24, INK) + [24, 34, 44].map(function (y, i) { return r(26, y, 7, 7, SKY, 1.5) + l("M27.5 " + (y + 3.5) + "l1.8 2 3-4", NAVY, 1.6, "lk-pop", 120 + i * 90) + bar(38, y + 2, 30 - i * 5, 0, 80 + i * 90); }).join(""),
    docnotes: sheet(16, 5, 48, 54) + bar(22, 12, 24, INK) + bar(22, 20, 36) + r(21, 26, 32, 7, "#f6cf6d", 1, "lk-gx", 160) + bar(22, 28, 30, "#8a7c66") + bar(22, 37, 36) + bar(22, 44, 28) + bar(22, 51, 34) + l("M54 29.500H68", RED, 1.6, "lk-gx", 260, ' stroke-dasharray="2 3"') + g(c(76, 29.5, 8, RED) + txt(76, 33.2, 10, "#fff", 1), "lk-pop", 330),
    picture: sheet(13, 6, 70, 52) + scene(17, 10, 62, 36) + bar(17, 50, 36, GREY, 200),
    notes: sheet(13, 6, 70, 52) + scene(17, 10, 62, 44) + [[30, 22, 1], [52, 32, 2], [68, 20, 3]].map(function (a, i) { return g(c(a[0], a[1], 6, P) + c(a[0], a[1], 4.8, i === 1 ? RED : NAVY) + txt(a[0], a[1] + 2.7, 7.5, "#fff", a[2]), "lk-pop", 160 + i * 130); }).join(""),
    ba: sheet(11, 6, 74, 52) + scene(15, 10, 66, 44, 1) + g(scene(15, 10, 66, 44, 0), "lk-ba") + g(r(35, 8, 2, 48, "#fff") + c(36, 32, 6, "#fff") + l("M34.5 29.5 32 32l2.5 2.5M37.5 29.5 40 32l-2.5 2.5", INK, 1.4), "lk-bah"),
    seq: g(sheet(30, 6, 52, 38) + scene(33, 9, 46, 32, 2), "lk-f3") + g(sheet(22, 12, 52, 38) + scene(25, 15, 46, 32, 1), "lk-f2") + g(sheet(14, 18, 52, 38) + scene(17, 21, 46, 32, 0), "lk-f1"),
    storycards: g(sheet(56, 11, 27, 44) + scene(58, 13, 23, 40, 2), "lk-f2") + g(sheet(13, 11, 27, 44) + scene(15, 13, 23, 40, 1), "lk-f3") + g(sheet(33, 5, 30, 54) + scene(35, 7, 26, 40, 0) + r(37, 9, 7, 1.5, "#fff", 0, "lk-gx", 100) + r(45, 9, 7, 1.5, "#fff", 0, "lk-gx", 260) + r(53, 9, 6, 1.5, "#fff", 0, "lk-gx", 420) + bar(37, 51, 20), "lk-pop"),
    scrollvideo: sheet(10, 7, 64, 50) + scene(14, 11, 56, 35) + r(14, 50, 56, 3, SAND, 1.5) + r(14, 50, 34, 3, RED, 1.5, "lk-gx", 60) + r(80, 10, 5, 44, "#fff", 2.5, "", 0, "opacity:.45") + r(80, 27, 5, 14, P, 2.5, "lk-scr"),
    video: sheet(12, 8, 72, 48) + scene(16, 12, 64, 40) + g(c(48, 32, 11, P) + p("M44.5 26v12l10-6z", RED), "lk-pop", 120),
    audio: sheet(10, 14, 76, 36, 6) + [7, 13, 20, 11, 24, 16, 26, 14, 21, 9, 15, 6].map(function (h, i) { return r(17.5 + i * 5.2, 32 - h / 2, 3, h, i < 6 ? RED : NAVY, 1.5, "lk-wave", i * 45); }).join(""),
    chart: sheet(12, 6, 72, 52) + [[20, 14, OCH], [32, 22, COR], [44, 18, TEAL], [56, 31, NAVY], [68, 39, RED]].map(function (b, i) { return r(b[0], 52 - b[1], 8.5, b[1], b[2], 1, "lk-gy", i * 70); }).join("") + r(17, 52, 62, 1.5, INK),
    map: sheet(10, 7, 76, 50) + '<svg x="13" y="10" width="70" height="44" viewBox="0 0 70 44">' + r(0, 0, 70, 44, "#dfe7c6") + p("M0 30Q20 20 34 30T70 26V44H0z", "#7bbcc4") + l("M0 12H70M22 0V44M50 0V28", "#fff", 2.5) + "</svg>" + l("M24 44C34 30 40 46 50 33S64 26 72 25", RED, 2.2, "lk-wipe", 0, ' stroke-dasharray="4 3"') + pin(24, 44, NAVY) + pin(50, 33, TEAL, 220) + pin(72, 25, RED, 420),
    timeline: r(10, 43, 76, 2.5, P, 1, "lk-gx") + [[20, 1, SKY], [48, 0, OCH], [76, 2, COR]].map(function (a, i) { return g(sheet(a[0] - 11, 9, 22, 25) + scene(a[0] - 9, 11, 18, 14, a[1]) + r(a[0] - 8, 28, 12, 2, GREY, 1), "lk-stand", 80 + i * 130) + c(a[0], 44, i === 1 ? 5 : 4, i === 1 ? RED : P, "lk-pop", 80 + i * 130); }).join(""),
    table: sheet(11, 7, 74, 50) + r(11, 7, 74, 11, NAVY, 3) + [18, 42, 64].map(function (x) { return r(x, 11, 13, 3, P, 1.5); }).join("") + [23, 34, 45].map(function (y, i) { return g((i % 2 ? "" : r(14, y - 2, 68, 10, "#eef3ee", 1)) + r(18, y + 1, 15, 3, INK, 1.5) + r(42, y + 1, 11, 3, GREY, 1.5) + r(64, y + 1, 15 - i * 4, 3, [RED, OCH, TEAL][i], 1.5), "lk-row", 0, "--y:" + [22, -11, -11][i] + "px"); }).join(""),
    lookup: sheet(9, 9, 60, 46) + '<svg x="12" y="12" width="54" height="40" viewBox="0 0 54 40">' + r(0, 0, 54, 40, "#dfe7c6") + l("M0 14H54M18 0V40M40 0V40M0 30H54", "#fff", 2.5) + r(22, 18, 7, 6, OCH) + r(5, 4, 8, 6, COR) + r(43, 19, 7, 7, TEAL) + "</svg>" + pin(37, 33, RED, 260) + g(c(66, 34, 13, P) + c(66, 34, 10, SKY) + l("M75.5 43.5 84 52", P, 5) + p("M60.5 34.5 66 29l5.5 5.500z", RED) + r(62.5, 34.5, 7, 5, P), "lk-seek"),
    calc: sheet(22, 5, 52, 54, 5) + r(28, 11, 40, 13, NAVY, 2) + g(txt(57, 21, 9.5, "#fff", "$48"), "lk-pop", 380) + [[34, 44], [46, 60]].map(function (a, i) { return r(28, a[0], 40, 3, SAND, 1.5) + r(28, a[0], a[1] - 28, 3, OCH, 1.5, "lk-gx", i * 120) + c(a[1], a[0] + 1.5, 4, RED, "lk-knob", i * 120); }).join(""),
    units: dots(),
    fit: sheet(10, 7, 76, 50) + p("M15 51C28 50 30 20 46 18S68 49 81 51z", SKY, "lk-gy") + p("M54 51V24.500C63 33 69 49 81 51z", TEAL, "lk-gy", 80) + r(15, 51, 66, 1.5, INK) + g(l("M58 51V15", RED, 1.8) + c(58, 12, 4.5, RED), "lk-slide", 100),
    compare: sheet(9, 9, 37, 46) + sheet(50, 9, 37, 46) + r(9, 9, 37, 9, RED, 3) + r(50, 9, 37, 9, NAVY, 3) + [25, 34, 43].map(function (y, i) { return r(14, y, [25, 15, 21][i], 4, COR, 2, "lk-gx", i * 80) + r(55, y, [14, 24, 11][i], 4, SKY, 2, "lk-gx", 40 + i * 80); }).join(""),
    drawit: sheet(10, 6, 76, 52) + l("M17 12V50H80", GREY, 1.6) + l("M19 45 34 39 46 41 60 33 76 34", OCH, 2.4, "lk-wipe", 0, ' stroke-dasharray="3.5 3.5"') + l("M19 45 34 34 46 37 60 20 76 14", RED, 2.8, "lk-wipe", 380) + g(p(HAND, P) + l(HAND, INK, 1.3), "lk-draw", 0, "transform:translate(73px,33px)"),
    guess: sheet(10, 11, 76, 42, 5) + r(18, 39, 60, 4, SAND, 2) + r(18, 39, 36, 4, OCH, 2, "lk-gx") + g(c(54, 41, 6, RED) + r(42, 17, 24, 14, NAVY, 3) + p("M50 30h8l-4 5z", NAVY) + txt(54, 27.3, 9, "#fff", "?"), "lk-knob2"),
    quiz: [9, 25, 41].map(function (y, i) { return g(sheet(15, y, 66, 13) + (i === 1 ? r(15, y, 66, 13, "#cfe5cf", 3) : "") + c(23, y + 6.5, 3.6, i === 1 ? GRN : SAND) + r(31, y + 5, [36, 42, 27][i], 3, i === 1 ? INK : GREY, 1.5) + (i === 1 ? l("M21.2 31.700l1.5 1.7 2.5-3.5", "#fff", 1.4, "lk-pop", 330) : ""), "lk-row", i * 70, "--y:9px"); }).join(""),
    scene: p("M8 41 47 27 88 39 49 57z", "#1d1a16", "", 0, "opacity:.2") + p("M8 39v4l41 15v-4zM88 37v4L49 58v-4z", COR) + p("M8 37v3l41 15v-3zM88 35v3L49 55v-3z", P) + p("M8 37 47 24 88 35 49 52z", "#cfe0ae") + g(p("M32 22 46 27V42L32 36z", P) + p("M46 27 60 21V36L46 42z", "#d8cdb9") + p("M30 23 38 11 53 15 47 28z", RED) + p("M53 15 61 21 47 28z", "#a83422") + r(37, 30, 4, 7, NAVY), "lk-stand", 80) + g(r(70, 33, 1.8, 6, "#7a5236") + p("M65 35 71 18 77 35z", "#2f6b4c"), "lk-stand", 170) + l("M12 28C22 8 66 2 84 22", P, 1.6, "lk-wipe", 0, ' stroke-dasharray="3 3"') + g(r(79, 19, 9, 7, INK, 1.5) + p("M79 21l-4-2v7l4-2z", INK) + c(82, 17, 2.5, INK) + c(86, 17.5, 2, INK), "lk-orbit"),
    camera: sheet(12, 10, 72, 44) + l("M20 44C30 20 60 20 76 38", RED, 2, "lk-wipe", 0, ' stroke-dasharray="4 3"') + g(r(37, 25, 20, 14, INK, 3) + p("M57 30l8-4v12l-8-4z", INK) + c(42, 21, 5, INK) + c(52, 21, 4, INK) + c(42, 21, 1.8, OCH) + c(52, 21, 1.5, OCH), "lk-pop", 120),
    download: g(sheet(20, 24, 56, 32) + r(20, 24, 56, 9, OCH, 3) + r(45, 24, 6, 32, SAND), "") + g(p("M43 6h10v14h7L48 32 36 20h7z", RED), "lk-drop"),
    zip: g(sheet(20, 16, 56, 40) + p("M20 19h20l5-7H23z", OCH) + r(20, 18, 56, 5, OCH, 1), "") + [24, 30, 36, 42].map(function (y, i) { return r(i % 2 ? 48 : 44, y, 4, 4, NAVY, 0, "lk-pop", i * 70); }).join("") + r(44, 47, 8, 6, RED, 1.5, "lk-drop", 280),
    page: sheet(26, 5, 44, 54) + r(26, 5, 44, 8, NAVY, 3) + r(32, 18, 32, 14, SKY, 1) + bar(32, 37, 26, INK, 60) + bar(32, 44, 32, 0, 120) + bar(32, 50, 20, 0, 180),
    hosted: [[11, 0], [39, 180], [67, 320]].map(function (a) { return g(sheet(a[0], 21, 18, 34, 4) + scene(a[0] + 2, 24, 14, 20, 0) + r(a[0] + 5, 49, 8, 2, GREY, 1), "lk-pop", a[1]); }).join("") + l("M20 15C32 5 64 5 76 15", P, 2, "lk-wipe", 0, ' stroke-dasharray="3 3"') + c(48, 9, 4, OCH, "lk-pop", 160),
    embed: sheet(12, 6, 72, 52) + r(12, 6, 72, 8, NAVY, 3) + bar(18, 19, 40, INK) + g(r(17, 26, 62, 22, RED, 2) + scene(19, 28, 58, 18, 0), "lk-drop", 80) + bar(18, 52, 48),
    backup: sheet(18, 10, 60, 46) + r(18, 10, 60, 46, NAVY, 3) + r(29, 10, 36, 18, P, 1, "lk-drop") + r(54, 12, 7, 13, NAVY, 1) + r(27, 34, 42, 22, P, 1) + bar(32, 40, 30, RED, 140) + bar(32, 46, 22, GREY, 200),
    people: [[27, COR, 0], [69, OCH, 160], [48, P, 80]].map(function (a) { return g(c(a[0], 24, 8, a[1]) + p("M" + (a[0] - 15) + " 58c0-16 7-22 15-22s15 6 15 22z", a[1]), "lk-stand", a[2]); }).join(""),
    settings: [16, 31, 46].map(function (y, i) { var x = [60, 34, 52][i]; return r(14, y - 2, 68, 5, "#fff", 2.5, "", 0, "opacity:.5") + r(14, y - 2, x - 14, 5, P, 2.5, "lk-gx", i * 90) + c(x, y + .5, 6.5, [RED, OCH, TEAL][i], "lk-knob", i * 90) + c(x, y + .5, 2.5, P, "lk-knob", i * 90); }).join(""),
    faq: g(sheet(12, 8, 46, 30, 6) + p("M20 37h11l-9 9z", P) + txt(35, 31, 21, RED, "?"), "lk-pop") + g(sheet(42, 27, 42, 26, 6) + p("M70 52h9l2 7z", P) + bar(49, 34, 28, INK, 160) + bar(49, 41, 18, GREY, 240), "lk-pop", 140),
    // how the title card is laid out
    "style-below": sheet(18, 3, 60, 58) + scene(18, 3, 60, 30) + bar(24, 39, 42, INK, 60) + bar(24, 46, 30, INK, 120) + bar(24, 54, 46, 0, 180),
    "style-overlay": sheet(18, 3, 60, 58) + scene(18, 3, 60, 58, 3) + bar(24, 40, 42, "#fff", 60) + bar(24, 47, 30, "#fff", 120) + bar(24, 54, 38, "#d9e2e4", 180),
    "style-off": sheet(18, 3, 60, 58) + r(24, 10, 12, 3, RED, 1.5, "lk-gx") + bar(24, 18, 46, INK, 60) + bar(24, 25, 32, INK, 120) + bar(24, 36, 48, 0, 180) + bar(24, 43, 44, 0, 220) + bar(24, 50, 47, 0, 260)
  };
  ART.hotspotpic = ART.scene; ART.save = ART.backup; ART.story = ART.storycards; ART.start = ART.text; ART.publish = ART.hosted; ART.accounts = ART.people;
  // fixed colour for each kind of section, everywhere: words navy, pictures coral, data teal, readers ochre, 3D green
  var G = { words: "text quote method docnotes", pics: "picture notes ba seq storycards scrollvideo video audio", data: "chart map timeline table lookup calc units fit compare", play: "drawit guess quiz", three: "scene hotspotpic" }, KIND = {};
  Object.keys(G).forEach(function (k) { G[k].split(" ").forEach(function (id) { KIND[id] = k; }); });
  function kindOf(id) {
    if (KIND[id]) return KIND[id];
    try { return IAS.blocks2d.kindGroup(IAS.blocks2d.addKinds().filter(function (k) { return k.id === id; })[0]); } catch (e) { return "data"; }
  }
  function art(name, cls) {
    var s = D.createElement("span");
    s.className = "lkp-art" + (cls ? " " + cls : "");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = '<svg viewBox="0 0 96 64" focusable="false" aria-hidden="true">' + (ART[name] || ART.picture) + "</svg>";
    return s;
  }
  function all(root, sel, fn) { if (root) Array.prototype.forEach.call(root.querySelectorAll(sel), fn); }

  /* ── tiles: "+ Add section" and the Visuals grid ── */
  function tile(b, i) {
    var id = b.getAttribute("data-kind");
    b.setAttribute("data-lkp", kindOf(id));
    b.style.setProperty("--i", Math.min(i, 11));
    b.insertBefore(art(id), b.firstChild);
  }
  function addMenu(m) {
    all(m, ".ias-addm-i:not([data-lkp])", tile);
    all(m, ".ias-addm-g:not([data-lkp])", function (h) { var n = h.nextElementSibling; if (n) h.setAttribute("data-lkp", kindOf(n.getAttribute("data-kind"))); });
    var a = D.querySelector('.ias-adds[aria-expanded=true],.ias-addins[aria-expanded=true]');
    var place = function () { // unfold from the side nearest the button that opened it
      var o = D.querySelector('.ias-adds[aria-expanded=true],.ias-addins[aria-expanded=true]') || a;
      if (o && m.isConnected) m.classList.toggle("lkp-up", o.getBoundingClientRect().top > m.getBoundingClientRect().top + 40);
    };
    W.queueMicrotask ? W.queueMicrotask(place) : place();
  }
  function visuals() {
    var s = D.getElementById("ias-visuals-step");
    all(s, ".ias-vis-card:not([data-lkp])", tile);
    all(s, ".ias-vis-g:not([data-lkp])", function (h) { var n = h.nextElementSibling, k = n && n.querySelector("[data-kind]"); if (k) h.setAttribute("data-lkp", kindOf(k.getAttribute("data-kind"))); });
  }

  /* ── Title: small pictures of each layout ── */
  var chosen = "";
  D.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("#ias-fa-tc .tc-style-opt");
    if (b) { chosen = b.getAttribute("data-fk"); setTimeout(function () { chosen = ""; }, 700); }
  }, true);
  function titleStep() {
    all(D.getElementById("ias-fa-tc"), ".tc-style-opt:not([data-lkp])", function (b) {
      var k = b.getAttribute("data-fk");
      b.setAttribute("data-lkp", "pics");
      if (ART[k]) b.insertBefore(art(k), b.firstChild);
      if (k === chosen) b.classList.add("lkp-chosen");
    });
  }

  /* ── Check: a ring that fills as things get fixed, and a slip for each thing that is done ── */
  var tally = { key: null, left: 0, done: 0, items: null };
  var RING = 2 * Math.PI * 26;
  function scoreCard() {
    var d = D.createElement("div");
    d.className = "lkp-score";
    d.setAttribute("aria-hidden", "true"); // the same facts are in the list below, as text
    d.innerHTML = '<svg viewBox="0 0 64 64" class="lkp-ring"><circle cx="32" cy="32" r="26" class="t"/><circle cx="32" cy="32" r="26" class="v" stroke-dasharray="' + RING.toFixed(1) + '"/><path class="k" d="M21 33l8 8 15-17"/></svg><div class="lkp-score-t"><b></b><span></span></div><div class="lkp-slips"></div>';
    return d;
  }
  function readCheck(sec) {
    var left = 0, items = {};
    all(sec, ".ias-chk-row", function (row) {
      var b = row.querySelector("b"), t = b ? b.textContent.trim() : "", m = /^(\d+)\s/.exec(t);
      left += m ? +m[1] : 1;
      items[t.replace(/\d+/g, "#")] = { n: m ? +m[1] : 1, t: t };
      all(row, ".ias-chk-go-t", function (x) { items["go:" + x.textContent.trim()] = { n: 0, t: x.textContent.trim() }; });
    });
    return { left: left, items: items };
  }
  function paintScore(card, from, to, left, done) {
    var v = card.querySelector(".v"), ok = !left;
    card.classList.toggle("is-ok", ok);
    card.querySelector("b").textContent = ok ? "All clear" : left + (left === 1 ? " thing left" : " things left");
    card.querySelector("span").textContent = ok ? (done ? done + " fixed" : "Ready for readers") : done ? done + " of " + (done + left) + " done" : "The ring fills as you fix them";
    v.style.strokeDashoffset = (RING * (1 - from)).toFixed(1);
    if (from !== to) { v.getBoundingClientRect(); requestAnimationFrame(function () { v.style.strokeDashoffset = (RING * (1 - to)).toFixed(1); }); }
  }
  function slips(card, names) {
    var box = card.querySelector(".lkp-slips");
    box.textContent = "";
    if (still.matches) return;
    names.slice(0, 3).forEach(function (t, i) {
      var s = D.createElement("i");
      s.textContent = t;
      s.style.setProperty("--d", i * 260 + "ms");
      s.addEventListener("animationend", function () { s.remove(); });
      box.appendChild(s);
    });
  }
  function check(host, before) {
    var sec = host && host.querySelector(".ias-chk:not(.ias-chk-compact)");
    if (!sec) { all(host, ":scope > .lkp-score", function (x) { x.remove(); }); return; }
    if (sec._lkp && host.querySelector(":scope > .lkp-score")) return;
    if (!sec.getClientRects().length) return; // read it when the reporter sees it, so the fixes play then
    sec._lkp = true;
    var now = readCheck(sec), key = "";
    try { key = String(IAS.project && (IAS.project.id || IAS.project.name) || ""); } catch (e) {}
    if (tally.key !== key) tally = { key: key, left: now.left, done: 0, items: null };
    var was = tally.done + tally.left ? tally.done / (tally.done + tally.left) : 0, gone = [];
    if (now.left < tally.left) tally.done += tally.left - now.left;
    if (tally.items) Object.keys(tally.items).forEach(function (k) {
      if (now.items[k] || !tally.items[k]) return;
      gone.push(tally.items[k].t);
    });
    var is = now.left ? tally.done / (tally.done + now.left) : 1;
    if (!tally.items && !now.left) was = 0;
    var fixed = now.left < tally.left;
    tally.left = now.left; tally.items = now.items;
    var card = host.querySelector(":scope > .lkp-score") || host.insertBefore(scoreCard(), before && before.parentNode === host ? before : host.firstChild);
    paintScore(card, was, is, now.left, tally.done);
    if (fixed && gone.length) slips(card, gone);
  }
  function checkStep() {
    var host = D.querySelector("#ias-check-panel .ias-check-host");
    if (host) check(host, host.querySelector(":scope > .ias-chk-mount-list"));
  }

  /* ── Publish window: pictures on the choices, confetti once when something is really out ── */
  function publishDialog(ov) {
    all(ov, ".iap-tab:not([data-lkp])", function (b) {
      var k = b.getAttribute("data-tab");
      b.setAttribute("data-lkp", { download: "play", hosted: "data", embed: "pics", video: "words", story: "three" }[k] || "data");
      b.insertBefore(art({ story: "backup", video: "video" }[k] || k), b.firstChild);
    });
    all(ov, ".iap-opt:not([data-lkp])", function (o) {
      var i = o.querySelector("input[name=iap-kind]");
      o.setAttribute("data-lkp", i && i.value === "html" ? "words" : "play");
      if (i) o.appendChild(art(i.value === "html" ? "page" : "zip"));
    });
    check(ov.querySelector(".iap-dlg > .iap-check"));
    all(ov, ".iap-note.ok", function (n) {
      if (n._lkp) return;
      n._lkp = true;
      var t = n.textContent.trim();
      if (n.closest('[aria-live="polite"]') && /^(Saved “|Published)/.test(t)) { n.scrollIntoView({ block: "nearest" }); confetti(n); }
    });
  }
  var lastPop = 0;
  function confetti(from) {
    if (still.matches || !D.body.animate || Date.now() - lastPop < 2500) return;
    lastPop = Date.now();
    requestAnimationFrame(function () {
      var q = from.getBoundingClientRect(), x = q.left + Math.min(q.width / 2, 260), y = Math.min(q.top + 10, innerHeight - 40), box = D.createElement("div");
      box.className = "lkp-confetti";
      box.setAttribute("aria-hidden", "true");
      var cols = [RED, TEAL, OCH, GRN, NAVY, COR, SKY];
      for (var i = 0; i < 72; i++) {
        var e = D.createElement("i"), a = -Math.PI / 2 + (Math.random() - 0.5) * 2.3, v = 150 + Math.random() * 300, dx = Math.cos(a) * v, up = Math.sin(a) * v, spin = (Math.random() - 0.5) * 900;
        var kind = i % 4;
        e.style.cssText = "left:" + x + "px;top:" + y + "px;background:" + cols[i % 7] + ";width:" + [9, 6, 14, 10][kind] + "px;height:" + [9, 12, 5, 10][kind] + "px;" + (kind === 3 ? "clip-path:polygon(50% 0,100% 100%,0 100%)" : "");
        box.appendChild(e);
        e.animate([
          { transform: "translate(0,0) rotate(0) scale(.4)", opacity: 1, easing: "cubic-bezier(.12,.7,.4,1)" },
          { transform: "translate(" + dx * 0.85 + "px," + up + "px) rotate(" + spin * 0.6 + "deg) rotateX(" + spin + "deg) scale(1)", opacity: 1, offset: 0.35, easing: "cubic-bezier(.4,0,.9,.6)" },
          { transform: "translate(" + dx * 1.15 + "px," + (up + 380) + "px) rotate(" + spin + "deg) rotateX(" + spin * 2 + "deg) scale(.9)", opacity: 0 }
        ], { duration: 1300 + Math.random() * 600, fill: "both" });
      }
      D.body.appendChild(box);
      setTimeout(function () { box.remove(); }, 2000);
    });
  }

  /* ── Help: a colour and a drawing for each topic ── */
  var HELP = { start: "pics", scene: "three", camera: "data", story: "play", publish: "pics", save: "words", accounts: "data", settings: "play", faq: "words" };
  function help(o) {
    all(o, ".ias-hc-cat:not([data-lkp])", function (b) {
      var k = b.getAttribute("data-cat");
      b.setAttribute("data-lkp", HELP[k] || "data");
      b.insertBefore(art(ART[k] ? k : "text"), b.firstChild);
    });
  }

  /* ── watching: each surface only while it exists; the callbacks run before paint, so nothing flashes ── */
  function watch(el, fn) {
    if (!el || el._lkpSeen) return;
    el._lkpSeen = true;
    fn(el);
    new MutationObserver(function () { fn(el); }).observe(el, { childList: true, subtree: true });
  }
  function surface(n) {
    if (!n || n.nodeType !== 1) return;
    var cl = n.classList;
    if (cl.contains("ias-addm")) addMenu(n);
    else if (cl.contains("iap-ov")) watch(n, publishDialog);
    else if (cl.contains("ias-hc-overlay")) watch(n, help);
  }
  function panels() {
    watch(D.getElementById("article-structure-panel"), function () { titleStep(); visuals(); });
    watch(D.getElementById("ias-check-panel"), checkStep);
  }
  var step = "", timer = 0;
  function onStep() { // a new step: its pieces unfold once; later redraws of the same step stay still
    var m = /ias-step-(\w+)/.exec(D.body.className), s = m ? m[1] : "";
    if (s === step) return;
    step = s;
    panels();
    requestAnimationFrame(checkStep);
    D.body.classList.add("lkp-enter");
    clearTimeout(timer);
    timer = setTimeout(function () { D.body.classList.remove("lkp-enter"); }, 750);
  }

  /* the picture on a tile leans towards the pointer */
  var hot = null, px = 0, py = 0, raf = 0;
  function lean() {
    raf = 0;
    if (!hot || !hot.isConnected) return;
    var q = hot.getBoundingClientRect();
    if (!q.width) return;
    hot.style.setProperty("--ry", (((px - q.left) / q.width - 0.5) * 16).toFixed(1) + "deg");
    hot.style.setProperty("--rx", ((0.5 - (py - q.top) / q.height) * 14).toFixed(1) + "deg");
  }
  D.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch" || still.matches) return;
    var a = e.target && e.target.closest ? e.target.closest("[data-lkp]") : null;
    if (a !== hot) { if (hot) { hot.style.removeProperty("--rx"); hot.style.removeProperty("--ry"); } hot = a; }
    if (!hot) return;
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(lean);
  }, { passive: true });

  function boot() {
    panels();
    Array.prototype.forEach.call(D.body.children, surface);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, surface); });
      if (!D.getElementById("ias-check-panel") || !D.getElementById("ias-check-panel")._lkpSeen) panels();
    }).observe(D.body, { childList: true });
    new MutationObserver(onStep).observe(D.body, { attributes: true, attributeFilter: ["class"] });
    onStep();
  }
  if (D.body && D.readyState !== "loading") boot(); else D.addEventListener("DOMContentLoaded", boot);
})();
