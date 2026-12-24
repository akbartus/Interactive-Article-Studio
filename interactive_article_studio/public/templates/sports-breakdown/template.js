/* templates/sports-breakdown/template.js — "Sports play breakdown".
 *
 * Anatomy of the winning goal: a fictional football match on a believable pitch
 * (one generated texture, pitch.jpg: mown stripes, wear, IFAB markings at 105 x 68 m),
 * daylight from the kloofendal HDRI, two goals, the 15 players the story talks about as
 * clean figures in team colours (legs, shirt, head — no cartoon models), and the ball. The move itself is the diagram: solid
 * passing lanes (red), the dashed carry, off-ball runs (cyan dashes), touch rings and the
 * empty "pocket". The camera follows the move touch by touch: broadcast angle → top-down
 * tactical view → goal-line view. A second orbit shows how the defence was pulled apart.
 * Plain JavaScript, classic script, api.* only.
 *
 * SIMPLIFIED (the pitch, the players in the move and the ball path are the hero):
 *  kept    pitch, both goals (the shot ends in the east net; the west goal completes the
 *          broadcast view), Marsh 6, Brandt 10, Mensah 7, Okoye 9, No. 11 (far-post run),
 *          Ferreira 8; Northgate keeper Holloway, back four 2-5 ("Four men, one runner"),
 *          No. 6 ("steps out"), No. 8 (9.4 m), Nos. 9 + 10 ("between two ochre shirts");
 *          ball, 5 touch rings + numbers, passes, carry, shot, 4 runs, pocket, back line.
 *  removed 20 side stands, 2 end stands, LED boards, trophy + plinth (no caption), the
 *          low-poly library pitch and goals, 7 players no caption mentions (City 1-5,
 *          Northgate 7 + 11; still on the 2D tactics board), 15 of the 22 player labels
 *          (only named players keep one), ghost balls, the second floodlight; passes are one
 *          bar each instead of ~10 dashes. 22 people models → 15 four-part figures.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── Palette ─────────────────────────────────────────────────────
  var C = {
    paper: "#f4efe6",
    ink: "#1b1a17",
    red: "#d6452f",
    cyan: "#2fb3c4",
    ochre: "#c99a2e",
    surround: "#1f3326",
    homeTint: "#f2f4f8", // Harbour City (attacking, white)
    awayTint: "#e3a93c", // Northgate Athletic (defending, ochre)
    homeKeeper: "#6c7a8c",
    awayKeeper: "#9b86c9",
    homeRing: "#ffffff",
    awayRing: "#e0b04a",
  };

  // Pitch: 105 x 68 m, centre at the origin, Harbour City attack +X.
  var HL = 52.5; // half length
  var HW = 34; // half width
  var BALL = [37.2, 1.9]; // where the ball is at the moment of the shot


  // ── The move (shared by the 3D scene and the 2D diagram) ─────────
  // Players at the moment of the shot (87:12): [number, x, z, name?, faces?]. Pitch metres,
  // centre spot = 0,0; Harbour City attack toward +x (the east goal at x = 52.5).
  var HOME = [
    [1, -46, 0], [4, -12, 9], [5, -12, -9], [2, 6, 24], [3, 4, -26],
    [6, 12, 4, "Marsh"], [10, 27, -9, "Brandt"], [7, 46.5, -15.5, "Mensah"], [9, 48.5, -4.2, "Okoye"],
    [11, 44, 12], [8, 36.6, 1.6, "Ferreira", [52.5, 2.9]],
  ];
  var AWAY = [
    [1, 51.3, -2.2], [5, 48, -5.2], [4, 46.6, -7.4], [2, 45.2, -13.4], [3, 45.4, 9.6], [6, 41.5, -9.2],
    [8, 31.5, 9.5], [10, 30, -3.5], [7, 24, -19], [11, 25, 17], [9, 14, -1],
  ];
  // Who is drawn in 3D: only the players the captions talk about (the 2D tactics board keeps
  // all 22, because its first caption shows "every player where he stood").
  var IN_3D = {
    home: [6, 10, 7, 9, 11, 8], // Marsh, Brandt, Mensah, Okoye, No. 11 (far-post run), Ferreira
    away: [1, 2, 3, 4, 5, 6, 8, 9, 10], // keeper Holloway, the back four, No. 6 (steps out), No. 8 (9.4 m), the two midfielders Marsh passes between
  };
  var AWAY_KEEPER = "Holloway"; // named in the "Touch 5" caption (3D label only; the 2D board has no room)
  // Where each touch happened: [x, z]
  var TOUCHES = [
    [-6, 3], // 1 Marsh receives, breaks the line
    [14, -6], // 2 Brandt turns
    [31, -24], // 3 Mensah receives wide
    [46.5, -15.5], // 4 Mensah, after the carry: cut-back
    [36.6, 1.6], // 5 Ferreira: first-time finish
  ];
  // Off-ball runs: [name, from [x, z], to [x, z]]
  var RUNS = [
    ["Run Okoye near post", [31, -3], [47.8, -4.2]],
    ["Run Ferreira late arrival", [22, 9], [35.8, 2.1]],
    ["Run 11 far post", [36, 18], [43.4, 12.4]],
    ["Run Mensah wide", [22, -30], [30.2, -24.6]],
  ];
  // Camera stations of "The move, touch by touch" (3D path; the 2D version uses them for stills)
  var MOVE_KEYS = [
    { position: [8, 44, 40], lookAt: [16, 0, -6] }, // 0 broadcast wide (high: no stands, so keep the sky out)
    { position: [-4, 14, 28], lookAt: [4, 0, -1.5] }, // 1 Marsh → Brandt
    { position: [13, 15, 13], lookAt: [23, 0, -14] }, // 2 Brandt → Mensah
    { position: [40, 29, 2], lookAt: [40.5, 0, -6] }, // 3 top-down tactical
    { position: [55, 7, -24], lookAt: [42, 0.5, -5] }, // 4 the key decision, from behind Mensah
    { position: [55.5, 1.7, 12], lookAt: [41, 0.9, 0] }, // 5 goal-line view
    { position: [58, 3.2, 9], lookAt: [44, 1, 0] }, // 6 pull back: in the net
  ];

  function deg(r) { return (r * 180) / Math.PI; }

  // Pacing helpers (same model as the editor's pacing badges: 250 wpm, one screen per 2.2 s while a stop is up).
  function fillSlides(slides, frames) {
    slides.forEach(function (sl, i) {
      var next = slides[i + 1];
      var end = next ? next.frame - 20 : frames - 2;
      sl.duration = Math.max(sl.duration, end - sl.frame);
    });
    return slides;
  }
  function paceVh(frames, slides, min) {
    // Journalist panel F3 (2026-11-28): the studio's recalibrated pacing model (ias-pacing.js:
    // 250 words/min, at least 2.5 s per camera stop, about 2.2 s per screen while a stop is up;
    // a section of H vh plays its frames over (100 + H) vh). Each stop is paced on its own and
    // the section is as long as its slowest stop needs (+5 %), at most 1500 vh: the old model
    // (1.2 s per screen) made 3D sections of 2900-3100 vh, about 30 phone screens each.
    // Only new articles built from this template; saved projects keep their lengths.
    var need = 0;
    slides.forEach(function (sl) {
      var words = (String(sl.html).replace(/<[^>]*>/g, "").match(/\S+/g) || []).length;
      var read = Math.max(2.5, (words / 250) * 60) * 1.05;
      need = Math.max(need, read / (sl.duration + 10));
    });
    var vh = Math.ceil(((need * (frames - 1)) / 2.2) * 10) * 10 - 100;
    return Math.max(min || 300, Math.min(1500, vh));
  }


  // ── 2D: the move as a flat tactics-board SVG (built from HOME / AWAY / TOUCHES / RUNS) ──
  // pre: id prefix (unique per diagram); vb: [x0, z0, x1, z1] window in pitch metres.
  var BALL_NET = [53.3, 2.95];
  function pitchSVG(pre, vb, o) {
    o = o || {};
    var S = 10; // px per metre
    var r1 = function (v) { return Math.round(v * 10) / 10; };
    var X = function (x) { return r1((x + HL) * S); };
    var Y = function (z) { return r1((z + HW) * S); };
    var k = o.zoom || 1; // marks scale with the window so they read the same size on screen
    var out = [];
    var x0 = X(vb[0]), y0 = Y(vb[1]), w = X(vb[2]) - x0, h = Y(vb[3]) - y0;
    out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + x0 + " " + y0 + " " + w + " " + h + '" role="img" aria-labelledby="' + pre + 'title" font-family="system-ui, -apple-system, Segoe UI, sans-serif">');
    out.push('<title id="' + pre + 'title">' + (o.title || "Tactics diagram of the move") + "</title>");
    out.push('<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="#2f5a3a"/>');
    // everything is clipped to the window by hand (the reader shows SVG overflow)
    var inX = function (x) { return x >= vb[0] && x <= vb[2]; }, inZ = function (z) { return z >= vb[1] && z <= vb[3]; };
    var cx0 = function (x) { return Math.max(vb[0], Math.min(vb[2], x)); }, cz0 = function (z) { return Math.max(vb[1], Math.min(vb[3], z)); };
    for (var st = 0; st < 10; st += 2) {
      var sx0 = cx0(-HL + st * 10.5), sx1 = cx0(-HL + (st + 1) * 10.5);
      if (sx1 > sx0) out.push('<rect x="' + X(sx0) + '" y="' + Y(cz0(-HW)) + '" width="' + r1((sx1 - sx0) * S) + '" height="' + r1((cz0(HW) - cz0(-HW)) * S) + '" fill="#33613f"/>');
    }
    // markings
    var L = 'fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="' + r1(2.5 / k) + '"';
    var seg = function (x1, z1, x2, z2) { return '<line x1="' + X(x1) + '" y1="' + Y(z1) + '" x2="' + X(x2) + '" y2="' + Y(z2) + '"/>'; };
    var box = function (xa, xb, za, zb) { // rectangle outline, clipped
      var o2 = "";
      if (inZ(za)) o2 += seg(cx0(xa), za, cx0(xb), za);
      if (inZ(zb)) o2 += seg(cx0(xa), zb, cx0(xb), zb);
      if (inX(xa)) o2 += seg(xa, cz0(za), xa, cz0(zb));
      if (inX(xb)) o2 += seg(xb, cz0(za), xb, cz0(zb));
      return o2;
    };
    var fits = function (xa, xb, za, zb) { return xa >= vb[0] && xb <= vb[2] && za >= vb[1] && zb <= vb[3]; };
    out.push('<g ' + L + ">");
    out.push(box(-HL, HL, -HW, HW));
    if (inX(0)) out.push(seg(0, cz0(-HW), 0, cz0(HW)));
    if (fits(-9.15, 9.15, -9.15, 9.15)) out.push('<circle cx="' + X(0) + '" cy="' + Y(0) + '" r="' + 9.15 * S + '"/>');
    [1, -1].forEach(function (sd) {
      var gx = sd * HL;
      if (sd > 0 ? gx - 16.5 < vb[0] || gx > vb[2] : gx + 16.5 > vb[2] || gx < vb[0]) return; // that end is off the window
      out.push(box(sd > 0 ? gx - 16.5 : gx, sd > 0 ? gx : gx + 16.5, -20.16, 20.16));
      out.push(box(sd > 0 ? gx - 5.5 : gx, sd > 0 ? gx : gx + 5.5, -9.16, 9.16));
      out.push('<rect x="' + X(sd > 0 ? gx : gx - 2) + '" y="' + Y(-3.66) + '" width="' + 2 * S + '" height="' + 7.32 * S + '" stroke-opacity="0.95"/>');
      var ps = gx - sd * 11, a = Math.acos(5.5 / 9.15);
      out.push('<path d="M ' + X(ps - sd * 9.15 * Math.cos(a)) + " " + Y(-9.15 * Math.sin(a)) + " A " + 9.15 * S + " " + 9.15 * S + " 0 0 " + (sd > 0 ? 0 : 1) + " " + X(ps - sd * 9.15 * Math.cos(a)) + " " + Y(9.15 * Math.sin(a)) + '"/>');
    });
    out.push("</g>");
    if (inX(0)) out.push('<circle cx="' + X(0) + '" cy="' + Y(0) + '" r="' + r1(3 / k) + '" fill="#ffffff" fill-opacity="0.7"/>');
    out.push('<circle cx="' + X(41.5) + '" cy="' + Y(0) + '" r="' + r1(3 / k) + '" fill="#ffffff" fill-opacity="0.7"/>');
        // a label on a small pill (reads on the grass, and in the accent colour when highlighted)
    function label(x, y, text, size, fill, bg, anchor) {
      var fs = size / k, w = String(text).length * fs * 0.55 + fs * 0.8, h = fs * 1.45;
      var lx = anchor === "end" ? x - w + fs * 0.45 : anchor === "start" ? x - fs * 0.45 : x - w / 2;
      return '<rect x="' + r1(lx) + '" y="' + r1(y - fs * 1.08) + '" width="' + r1(w) + '" height="' + r1(h) + '" rx="' + r1(h / 2) + '" fill="' + bg + '" fill-opacity="0.92"/>' +
        '<text x="' + r1(x) + '" y="' + r1(y) + '" font-size="' + r1(fs) + '" font-weight="700" fill="' + fill + '" text-anchor="' + (anchor || "middle") + '">' + text + "</text>";
    }
    // segment a→b clipped to the window (Liang–Barsky); null when fully outside
    function clip(a, b) {
      var t0 = 0, t1 = 1, dx = b[0] - a[0], dz = b[1] - a[1];
      var P = [-dx, dx, -dz, dz], Q = [a[0] - vb[0], vb[2] - a[0], a[1] - vb[1], vb[3] - a[1]];
      for (var i = 0; i < 4; i++) {
        if (P[i] === 0) { if (Q[i] < 0) return null; continue; }
        var r = Q[i] / P[i];
        if (P[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      return [[a[0] + dx * t0, a[1] + dz * t0], [a[0] + dx * t1, a[1] + dz * t1], t1 >= 1];
    }
    function arrow(id, a, b, color, width, dash, trim) {
      var cl = clip(a, b);
      if (!cl) return '<g id="' + id + '"></g>';
      var head = cl[2];
      a = cl[0]; b = cl[1];
      if (!head) trim = 0;
      var ax = X(a[0]), ay = Y(a[1]), bx = X(b[0]), by = Y(b[1]);
      var dx = bx - ax, dy = by - ay, len = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / len, uy = dy / len;
      var t = (trim || 0) * S; bx -= ux * t; by -= uy * t;
      var hl = 16 / k, hw = 8 / k, sw = width / k;
      var ex = head ? bx - ux * hl * 0.8 : bx, ey = head ? by - uy * hl * 0.8 : by;
      return '<g id="' + id + '"><path d="M ' + r1(ax) + " " + r1(ay) + " L " + r1(ex) + " " + r1(ey) + '" fill="none" stroke="' + color + '" stroke-width="' + r1(sw) + '" stroke-linecap="round"' + (dash ? ' stroke-dasharray="' + r1(dash[0] / k) + " " + r1(dash[1] / k) + '"' : "") + "/>" +
        (head ? '<polygon points="' + r1(bx) + "," + r1(by) + " " + r1(bx - ux * hl - uy * hw) + "," + r1(by - uy * hl + ux * hw) + " " + r1(bx - ux * hl + uy * hw) + "," + r1(by - uy * hl - ux * hw) + '" fill="' + color + '"/>' : "") + "</g>";
    }
    var RED = "#ff5a3c", CYAN = "#5fd3e0", OCHRE = "#e0b04a";
    // the pocket + Northgate's bent back line
    out.push('<g id="' + pre + 'pocket"><circle cx="' + X(37) + '" cy="' + Y(2) + '" r="' + 4.2 * S + '" fill="' + CYAN + '" fill-opacity="0.28" stroke="' + CYAN + '" stroke-width="' + r1(2 / k) + '"/>' + label(X(37), Y(2 + 4.2) + 24 / k, "The pocket", 17, "#16261b", "#e6f6f8") + "</g>");
    var bl = [[45.2, -13.4], [46.6, -7.4], [48, -5.2], [45.4, 9.6]];
    out.push('<g id="' + pre + 'backline"><polyline points="' + bl.map(function (p) { return X(p[0]) + "," + Y(p[1]); }).join(" ") + '" fill="none" stroke="' + OCHRE + '" stroke-width="' + r1(5 / k) + '" stroke-linejoin="round" stroke-opacity="0.9"/>' + label(X(o.blx || 43.2), Y(o.bly || 21), o.blText || "Back line pulled to the near post", 16, "#16261b", "#f0d48a", "end") + "</g>");
    // runs (cyan, dashed) and the ball's path (red)
    var runIds = ["run-okoye", "run-ferreira", "run-11", "run-mensah"];
    RUNS.forEach(function (r, i) { out.push(arrow(pre + runIds[i], r[1], r[2], CYAN, 4, [10, 8], 1.6)); });
    var T = TOUCHES;
    out.push(arrow(pre + "pass1", T[0], T[1], RED, 5, null, 1.7));
    out.push(arrow(pre + "pass2", T[1], T[2], RED, 5, null, 1.7));
    out.push(arrow(pre + "carry", T[2], [T[3][0] - 1, T[3][1] - 0.6], RED, 3.5, [4, 7], 0.6));
    out.push(arrow(pre + "pass3", T[3], T[4], RED, 5, null, 1.7));
    out.push(arrow(pre + "shot", [37.6, 1.8], [52.9, 2.9], RED, 5, null, 0));
    T.forEach(function (p, i) {
      if (!inX(p[0]) || !inZ(p[1])) { out.push('<g id="' + pre + "t" + (i + 1) + '"></g>'); return; }
      out.push('<g id="' + pre + "t" + (i + 1) + '"><circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="' + r1(22 / k) + '" fill="none" stroke="' + RED + '" stroke-width="' + r1(4 / k) + '"/>' +
        '<circle cx="' + r1(X(p[0]) - 24 / k) + '" cy="' + r1(Y(p[1]) + 24 / k) + '" r="' + r1(12 / k) + '" fill="' + RED + '"/>' + '<text x="' + r1(X(p[0]) - 24 / k) + '" y="' + r1(Y(p[1]) + 29.5 / k) + '" font-size="' + r1(15 / k) + '" font-weight="700" fill="#ffffff" text-anchor="middle">' + (i + 1) + "</text></g>");
    });
    // extra marks (the measuring line, the pressing arrow)
    (o.extra || []).forEach(function (e) {
      if (e.type === "measure") {
        out.push('<g id="' + pre + e.id + '"><line x1="' + X(e.a[0]) + '" y1="' + Y(e.a[1]) + '" x2="' + X(e.b[0]) + '" y2="' + Y(e.b[1]) + '" stroke="#ffffff" stroke-width="' + r1(3 / k) + '" stroke-dasharray="' + r1(3 / k) + " " + r1(5 / k) + '"/>' +
          label((X(e.a[0]) + X(e.b[0])) / 2 - 12 / k, (Y(e.a[1]) + Y(e.b[1])) / 2, e.text, 22, "#16261b", "#ffffff", "end") + "</g>");
      } else if (e.type === "arrow") {
        out.push(arrow(pre + e.id, e.a, e.b, e.color || OCHRE, 4, [8, 6], 1.2).replace("</g>", (e.text ? label(X(e.a[0]) + 10 / k, Y(e.a[1]) + 30 / k, e.text, 15, "#16261b", e.color || OCHRE, "start") : "") + "</g>"));
      }
    });
    // players
    function dot(team, p) {
      var home = team === "h";
      if (!inX(p[1]) || !inZ(p[2])) return '<g id="' + pre + team + p[0] + '"></g>';
      var fill = p[0] === 1 ? (home ? "#6c7a8c" : "#9b86c9") : home ? "#ffffff" : OCHRE;
      var g = '<g id="' + pre + team + p[0] + '"><circle cx="' + X(p[1]) + '" cy="' + Y(p[2]) + '" r="' + r1(17 / k) + '" fill="' + fill + '" stroke="#16261b" stroke-width="' + r1(2.5 / k) + '"/>' +
        '<text x="' + X(p[1]) + '" y="' + r1(Y(p[2]) + 6.5 / k) + '" font-size="' + r1(18 / k) + '" font-weight="700" fill="' + (p[0] === 1 || !home ? "#16261b" : "#1f2f4a") + '" text-anchor="middle">' + p[0] + "</text>";
      if (p[3] && p[1] - vb[0] > 4 && vb[2] - p[1] > 4) g += label(X(p[1]), Y(p[2]) - 25 / k, p[3], 19, "#16261b", "#ffffff");
      return g + "</g>";
    }
    AWAY.forEach(function (p) { out.push(dot("a", p)); });
    HOME.forEach(function (p) { out.push(dot("h", p)); });
    out.push('<circle id="' + pre + 'ball" cx="' + X(37.2) + '" cy="' + Y(1.9) + '" r="' + r1(6 / k) + '" fill="#ffffff" stroke="#16261b" stroke-width="' + r1(1.5 / k) + '"/>');
    out.push('<circle id="' + pre + 'net" cx="' + X(BALL_NET[0]) + '" cy="' + Y(BALL_NET[1]) + '" r="' + r1(6 / k) + '" fill="#ffffff" stroke="' + RED + '" stroke-width="' + r1(2.5 / k) + '"/>');
    // key
    if (o.key) {
      var kx = x0 + 14 / k, ky = y0 + h - 16 / k;
      out.push('<g font-size="' + r1(15 / k) + '" fill="#ffffff"><rect x="' + r1(kx - 6 / k) + '" y="' + r1(ky - 24 / k) + '" width="' + r1(300 / k) + '" height="' + r1(34 / k) + '" fill="#16261b" fill-opacity="0.75" rx="' + r1(4 / k) + '"/>' +
        '<line x1="' + r1(kx) + '" y1="' + r1(ky - 7 / k) + '" x2="' + r1(kx + 30 / k) + '" y2="' + r1(ky - 7 / k) + '" stroke="' + RED + '" stroke-width="' + r1(5 / k) + '"/><text x="' + r1(kx + 38 / k) + '" y="' + r1(ky - 2 / k) + '">Pass / carry</text>' +
        '<line x1="' + r1(kx + 140 / k) + '" y1="' + r1(ky - 7 / k) + '" x2="' + r1(kx + 170 / k) + '" y2="' + r1(ky - 7 / k) + '" stroke="' + CYAN + '" stroke-width="' + r1(4 / k) + '" stroke-dasharray="' + r1(8 / k) + " " + r1(5 / k) + '"/><text x="' + r1(kx + 178 / k) + '" y="' + r1(ky - 2 / k) + '">Run off the ball</text></g>');
    }
    out.push("</svg>");
    return out.join("");
  }

  IAS.templates.register({
    id: "sports-breakdown",
    title: "Sports play breakdown",
    category: "Sports",
    description: "Anatomy of a winning goal: the pitch, the players in the move and the ball's path drawn pass by pass, with a camera that follows every touch from broadcast angle to goal line.",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card       – headline, dek, byline; picture = the moment of the goal (replace it)
     *  2 The build-up     – one paragraph: the match situation before the play
     *  3 The play         – the main block: a tactics board drawn pass by pass, 5 steps
     *                       (Edit block visually: click a part to show / highlight / hide it per step;
     *                       the board is drawn from HOME / AWAY / TOUCHES / RUNS above)
     *  4 The key decision – one paragraph, with a quote
     *  5 By the numbers   – four exact figures, no count-up
     *  6 Closing          – last line; picture (replace it)
     *  7 How we made this – method and sources (after the closing, as in every article)
     * The match, clubs and players are fictional: the numbers are marked as examples.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "sports-breakdown");
      S.clear();
      // sections after the closing (method) are rebuilt below
      for (var c = ctx.sections.length - 1; c >= 0; c--) { if (ctx.sections[c] && ctx.sections[c].iasClosing) { ctx.sections.splice(c + 1); break; } }
      if (!S.filled) api.setProjectName("Anatomy of [the winning goal]");
      await S.title({
        kicker: "Match analysis · [Competition]",
        title: "Anatomy of [the winning goal]",
        dek: "[One sentence: the play, the minute, and why it decided the match.]",
        byline: "By [Reporter name] · [Month day, year]",
      }, "A photo of the goal or the celebration.");

      S.text("The build-up",
        "<p>[The match situation before the play: the score, the minute, how the teams were playing, in two or three sentences.]</p>" +
        "<p>[How you rebuilt the play, e.g. from broadcast and tactical-camera footage.]</p>",
        { from: 0 });

      var all = ["sb-t1", "sb-t2", "sb-t3", "sb-t4", "sb-t5", "sb-pass1", "sb-pass2", "sb-carry", "sb-pass3", "sb-run-mensah", "sb-run-okoye", "sb-run-ferreira", "sb-run-11", "sb-backline", "sb-pocket"];
      S.block("svgSteps", {
        svg: pitchSVG("sb-", [-14.5, -35, 56.5, 28], { key: true, title: "Tactics board: the winning move, five touches from halfway to the net" }),
        caption: "[Diagram: your newsroom, from broadcast footage] · [Example play: replace the names and text with yours.]",
        steps: [
          { show: [], highlight: [], dim: [], text: "<h2>[Minute · score]</h2><p>[Where everyone stood when the play began. Say which team is which colour.]</p>" },
          { show: ["sb-t1"], draw: ["sb-pass1"], highlight: ["sb-h6", "sb-h10", "sb-t1"], text: "<h2>[Touch 1 · Player name]</h2><p>[What the first pass did, in one or two sentences.]</p>" },
          { show: ["sb-t1", "sb-t2", "sb-t3", "sb-pass1", "sb-run-mensah"], draw: ["sb-pass2", "sb-carry"], highlight: ["sb-h10", "sb-h7", "sb-t2", "sb-t3", "sb-run-mensah"], text: "<h2>[Touches 2–3 · Player names]</h2><p>[How the ball moved forward, and who ran where without the ball.]</p>" },
          { show: ["sb-t1", "sb-t2", "sb-t3", "sb-t4", "sb-pass1", "sb-pass2", "sb-carry", "sb-run-mensah", "sb-run-okoye", "sb-run-ferreira", "sb-run-11", "sb-backline"], draw: ["sb-pass3"], highlight: ["sb-h7", "sb-h8", "sb-t4", "sb-backline"], text: "<h2>[Touch 4 · The decision]</h2><p>[The choice that made the goal, and what the defence expected instead.]</p>" },
          { show: all.concat(["sb-net"]), draw: ["sb-shot"], highlight: ["sb-h8", "sb-shot", "sb-net"], text: "<h2>[Touch 5 · The finish]</h2><p>[The shot: who, how, and the final score.]</p>" },
        ],
      }, "The play, touch by touch", "<p>Red: passes and carries. Cyan dashes: runs off the ball. [One sentence on what to watch for.]</p>");

      S.text("The key decision",
        "<p>[The moment that decided the play, in two or three sentences.]</p>" +
        "<p>“[A quote from a player or coach about it],” [Name] said.</p>",
        { from: 1 });

      S.block("counter", {
        count: false,
        source: "[Data provider, e.g. tracking data] · [Example numbers: replace them with yours.]",
        items: [
          { value: 34, suffix: " s", label: "[what this number counts, e.g. from the first touch to the goal]" },
          { value: 5, label: "[e.g. touches, none by the other team]" },
          { value: 9.4, suffix: " m", decimals: 1, label: "[e.g. space around the shooter]" },
          { value: 0.38, suffix: " xG", decimals: 2, label: "[e.g. expected goals: how often a chance like it is scored]" },
        ],
      }, "By the numbers", "");

      await S.closing("<p>[Last line: one sentence readers will remember about the play.]</p>", "A photo from the end of the match.");

      // method after the closing (house style)
      var iM = S.text("How we made this",
        "<p>[How you rebuilt the play: which footage and data, and who checked it.]</p>",
        { from: 3 });
      ctx.sections.push(ctx.sections.splice(iM, 1)[0]);
    },

    build: async function (api) {
      // Camera-facing label. It sits in a group scaled x4 so text and panel stay
      // apart in depth and read cleanly from the broadcast camera 60 m away.
      var LK = 4;
      function label(text, pos, size, maxWidth, o) {
        o = o || {};
        var g = api.addGroup({ name: (o.name || text) + " (pin)", position: pos, scale: [LK, LK, LK] });
        return api.addLabel(text, { name: o.name || text, parent: g, position: [0, 0, 0], face: "camera-full", size: size / LK, maxWidth: maxWidth / LK, color: o.color || C.ink, background: o.background || C.paper });
      }
      function shadow(el, cast, receive) { try { el.setAttribute("shadow", { cast: !!cast, receive: !!receive }); } catch (e) {} return el; }

      // A lane between two 3D points: one solid bar (passes, the shot) or a few long dashes
      // (the carry, runs off the ball), with an arrow head at the end.
      function lane(name, a, b, color, opt) {
        opt = opt || {};
        var t = opt.thickness || 0.22;
        var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        var hor = Math.sqrt(dx * dx + dz * dz);
        var len = Math.sqrt(hor * hor + dy * dy);
        var yaw = -deg(Math.atan2(dz, dx));
        var pitch = deg(Math.atan2(dy, hor));
        var body = len - 1.2; // leave room for the arrow head
        var mat = { color: color, emissive: color, emissiveIntensity: 0.55, roughness: 0.6 };
        function bar(nm, f0, f1) {
          var fm = (f0 + f1) / 2;
          api.addPrimitive("box", Object.assign({ name: nm, position: [a[0] + dx * fm, a[1] + dy * fm, a[2] + dz * fm], rotation: [0, yaw, pitch], width: (f1 - f0) * len, height: t * 0.5, depth: t }, mat));
        }
        if (!opt.dash) bar(name, 0, body / len);
        else {
          var n = Math.max(2, Math.floor(body / (opt.dash + opt.gap)));
          for (var i = 0; i < n; i++) bar(name + " · dash " + (i + 1), (i * (opt.dash + opt.gap)) / len, (i * (opt.dash + opt.gap) + opt.dash) / len);
        }
        // cone tip points +Y; roll -90° about Z turns it to +X, then yaw/pitch.
        api.addPrimitive("cone", Object.assign({ name: name + " · arrow", position: [b[0] - (dx / len) * 0.6, b[1] - (dy / len) * 0.6, b[2] - (dz / len) * 0.6], rotation: [0, yaw, pitch - 90], radiusBottom: t * 2.4, radiusTop: 0, height: 1.2 }, mat));
      }

      // A player: a clean figure (legs, shirt, head) in the team colour — no cartoon
      // models — a team ring on the grass, and a label only when a caption names him.
      var FIG = 1.25; // figures are drawn 25 % larger than life so they read from the broadcast camera
      function player(team, num, x, z, opts) {
        opts = opts || {};
        var home = team === "home";
        var keeper = num === 1;
        var kit = keeper ? (home ? C.homeKeeper : C.awayKeeper) : home ? C.homeTint : C.awayTint;
        var tag = (home ? "Harbour City #" : "Northgate #") + num;
        var g = api.addGroup({ name: tag, position: [x, 0, z], scale: [FIG, FIG, FIG] });
        var LEG = { color: home ? "#2a3550" : "#3b2f22", roughness: 0.8, geometry: { segments: 8, capSegments: 3 } };
        shadow(api.addPrimitive("capsule", Object.assign({ parent: g, name: tag + " leg L", position: [-0.1, 0.47, 0], radius: 0.075, height: 0.94 }, LEG)), true, false);
        shadow(api.addPrimitive("capsule", Object.assign({ parent: g, name: tag + " leg R", position: [0.1, 0.47, 0], radius: 0.075, height: 0.94 }, LEG)), true, false);
        shadow(api.addPrimitive("capsule", { parent: g, name: tag + " shirt", position: [0, 1.22, 0], radius: 0.19, height: 0.72, color: kit, roughness: 0.75, scale: [1, 1, 0.7], geometry: { segments: 12, capSegments: 4 } }), true, false);
        shadow(api.addPrimitive("sphere", { parent: g, name: tag + " head", position: [0, 1.7, 0], radius: 0.11, color: "#4a3a30", roughness: 0.8, geometry: { segmentsWidth: 14, segmentsHeight: 10 } }), true, false);
        api.addPrimitive("ring", { name: tag + " ring", position: [x, 0.04, z], rotation: [-90, 0, 0], radiusInner: 0.62, radiusOuter: 0.8, color: home ? C.homeRing : C.awayRing, emissive: home ? C.homeRing : C.awayRing, emissiveIntensity: 0.2, flat: true });
        if (opts.label) {
          label(String(num) + (opts.name ? " " + opts.name : ""), [x, 3.3, z], keeper ? 0.45 : opts.name ? 0.62 : 0.55, opts.name ? 6 : 1.4, {
            name: tag + " label",
            color: home ? "#1f2f4a" : C.ink,
            background: home ? "#ffffff" : "#f0d48a",
          });
        }
      }
      // A goal: posts, crossbar and a light net (7.32 m x 2.44 m, 2 m deep).
      function goal(name, sd) {
        var gx = sd * HL, back = gx + sd * 2, POST = { color: "#f4f4f0", roughness: 0.35, geometry: { segmentsRadial: 12 } };
        [-3.66, 3.66].forEach(function (pz) {
          shadow(api.addPrimitive("cylinder", Object.assign({ name: name + " post", position: [gx, 1.22, pz], radius: 0.06, height: 2.44 }, POST)), true, false);
        });
        shadow(api.addPrimitive("cylinder", Object.assign({ name: name + " crossbar", position: [gx, 2.44, 0], rotation: [90, 0, 0], radius: 0.06, height: 7.44 }, POST)), true, false);
        var NET = { color: "#ffffff", opacity: 0.22, roughness: 1 };
        api.addPrimitive("plane", Object.assign({ name: name + " net back", position: [back, 1.22, 0], rotation: [0, 90, 0], width: 7.32, height: 2.44 }, NET));
        api.addPrimitive("plane", Object.assign({ name: name + " net top", position: [(gx + back) / 2, 2.44, 0], rotation: [-90, 0, 0], width: 2, height: 7.32 }, NET));
        [-3.66, 3.66].forEach(function (pz) {
          api.addPrimitive("plane", Object.assign({ name: name + " net side", position: [(gx + back) / 2, 1.22, pz], width: 2, height: 2.44 }, NET));
        });
      }

      // ── Project + look ─────────────────────────────────────────
      api.setProjectName("Anatomy of the winning goal");
      api.setSky("#c9d6e2");
      api.setGrid(false);
      // late-afternoon daylight from the kloofendal HDRI: soft sky fill and real shadows
      api.setLighting("daylight", { center: [24, 0, -2], area: 120, azimuth: -35, elevation: 38, intensity: 1.0, envIntensity: 0.55 });
      api.setEffects([
        { type: "grade", params: { contrast: 0.08, saturation: -0.08, temperature: 0.02 } },
        { type: "selective_bloom", params: { strength: 0.6, radius: 0.35 } },
        { type: "vignette", params: { amount: 0.28, softness: 0.7, color: "#0b1210" } },
      ]);
      api.setSlideStyle({ background: "#fbf8f2", opacity: 95, width: 32, direction: "left-to-center", position: "left" });

      // ── Pitch ────────────────────────────────────────────────────
      api.log("Laying the pitch");
      api.addGround({ name: "Surround", size: [190, 150], position: [0, -0.03, 0], color: "#33502f", roughness: 1 });
      // 105 x 68 m with 3 m run-off: mown stripes, wear and IFAB markings in one texture (pitch.jpg)
      api.addGround({ name: "Pitch", size: [2 * HL + 6, 2 * HW + 6], texture: api.url("pitch.jpg"), repeat: [1, 1], roughness: 0.95 });
      goal("Goal east", 1);
      goal("Goal west", -1);

      // ── Players in the move (positions at the moment of the shot, 87:12) ──────
      api.log("Placing the players in the move");
      var LABELLED = { home: [6, 10, 7, 9, 8, 11], away: [1, 6, 8] };
      HOME.forEach(function (p) { if (IN_3D.home.indexOf(p[0]) >= 0) player("home", p[0], p[1], p[2], { name: p[3], label: LABELLED.home.indexOf(p[0]) >= 0 }); });
      AWAY.forEach(function (p) { if (IN_3D.away.indexOf(p[0]) >= 0) player("away", p[0], p[1], p[2], { name: p[0] === 1 ? AWAY_KEEPER : p[3], label: LABELLED.away.indexOf(p[0]) >= 0 }); });

      // The ball, leaving Ferreira's right foot (FIFA size 5: 22 cm, drawn at 1.4x)
      shadow(api.addPrimitive("sphere", { name: "Ball", position: [BALL[0], 0.16, BALL[1]], radius: 0.155, color: "#f6f6f2", roughness: 0.5, geometry: { segmentsWidth: 20, segmentsHeight: 14 } }), true, false);

      // ── The move: touches, passes (red) and runs (cyan) ──────────
      api.log("Drawing the move");
      var T = TOUCHES;
      T.forEach(function (p, i) {
        api.addPrimitive("ring", { name: "Touch " + (i + 1) + " marker", position: [p[0], 0.06, p[1]], rotation: [-90, 0, 0], radiusInner: 0.95, radiusOuter: 1.25, color: C.red, emissive: C.red, emissiveIntensity: 0.5, flat: true });
        label(String(i + 1), [p[0] - 1.6, 1.3, p[1] + 1.2], 0.8, 1.2, { name: "Touch " + (i + 1) + " number", color: "#ffffff", background: C.red });
      });
      lane("Pass 1 Marsh to Brandt", [T[0][0], 0.12, T[0][1]], [T[1][0], 0.12, T[1][1]], C.red);
      lane("Pass 2 Brandt to Mensah", [T[1][0], 0.12, T[1][1]], [T[2][0], 0.12, T[2][1]], C.red);
      lane("Carry Mensah", [T[2][0], 0.12, T[2][1]], [T[3][0] - 1, 0.12, T[3][1] - 0.6], C.red, { dash: 1.0, gap: 0.9, thickness: 0.16 });
      lane("Pass 3 cut-back to Ferreira", [T[3][0], 0.12, T[3][1]], [T[4][0], 0.12, T[4][1]], C.red);
      lane("Shot Ferreira", [37.6, 0.2, 1.8], [52.9, 1.75, 2.9], C.red, { thickness: 0.18 });
      api.addPrimitive("sphere", { name: "Ball in the net", position: [53.3, 1.75, 2.95], radius: 0.155, color: "#ffffff", opacity: 0.6 });

      RUNS.forEach(function (r) {
        lane(r[0], [r[1][0], 0.1, r[1][1]], [r[2][0], 0.1, r[2][1]], C.cyan, { dash: 1.4, gap: 1.0, thickness: 0.18 });
      });
      // The pocket: the empty space Ferreira arrived into
      api.addPrimitive("circle", { name: "The pocket", position: [37, 0.05, 2], rotation: [-90, 0, 0], radius: 4.2, color: C.cyan, opacity: 0.22, flat: true });
      label("The pocket: 9.4 m to the nearest defender", [35, 4.4, 6], 0.6, 7, { name: "Pocket label", background: "#e6f6f8" });
      // Northgate's back line, bent toward the ball
      [[45.2, -13.4, 46.6, -7.4], [46.6, -7.4, 48, -5.2], [48, -5.2, 45.4, 9.6]].forEach(function (l, i) {
        var dx = l[2] - l[0], dz = l[3] - l[1];
        api.addPrimitive("box", { name: "Northgate back line " + (i + 1), position: [(l[0] + l[2]) / 2, 0.08, (l[1] + l[3]) / 2], rotation: [0, -deg(Math.atan2(dz, dx)), 0], width: Math.sqrt(dx * dx + dz * dz), height: 0.04, depth: 0.12, color: C.ochre, emissive: C.ochre, emissiveIntensity: 0.4, flat: true });
      });
      label("Back line pulled to the near post", [49, 4, -11], 0.55, 6, { name: "Back line label", background: "#f0d48a" });

      // ── Camera path 1: the move, touch by touch ───────────────────
      // Keyframe stations; the camera settles on each key (ease inOut).
      api.log("Generating the camera paths");
      var MOVE = "The move, touch by touch";
      api.addCameraPath(MOVE, {
        type: "keyframes",
        frames: 560,
        ease: "inOut",
        keys: MOVE_KEYS,
      });
      var SL_MOVE = fillSlides([
        { frame: 14, duration: 52, html: "<h2>87:12 — 1–1</h2><p>Harbour City (white) have the ball deep in their own half. Thirty-four seconds and <strong>five touches</strong> later it is in the net.</p>" },
        { frame: 80, duration: 62, html: "<h2>Touch 1 · Marsh</h2><p>The No. 6 receives on the half-turn and fires a <strong>line-breaking pass</strong> through Northgate’s midfield — 20 m on the ground, between two ochre shirts.</p>" },
        { frame: 172, duration: 62, html: "<h2>Touch 2 · Brandt</h2><p>One touch to turn, one to switch it. Brandt finds Mensah <strong>hugging the touchline</strong>, where Northgate’s full-back has stepped inside.</p>" },
        { frame: 264, duration: 62, html: "<h2>Touch 3 · Mensah carries</h2><p>From above, the shape tells the story: Okoye’s <span style=\"color:#2e8c99\"><strong>near-post run</strong></span> drags both centre-backs; Ferreira is still 15 m away, jogging.</p>" },
        { frame: 356, duration: 62, html: "<h2>Touch 4 · The decision</h2><p>Every winger’s instinct says cross. Mensah looks up, sees four defenders facing their own goal — and <strong>cuts it back</strong>.</p>" },
        { frame: 448, duration: 58, html: "<h2>Touch 5 · Ferreira</h2><p>First time, side-foot, <strong>far corner</strong>. From the goal line you can see why Holloway never moved: he was set for the cross.</p>" },
        { frame: 516, duration: 40, html: "<p><em>Ball in the net at 87:46. Harbour City 2, Northgate 1.</em></p>" },
      ], 560);
      api.addSlides(MOVE, SL_MOVE);

      // ── Camera path 2: how they defended it ──────────────────────
      var DEF = "How they defended it";
      api.addCameraPath(DEF, {
        type: "orbit",
        center: [43, 0, -2],
        radiusStart: 24,
        radiusEnd: 15,
        heightStart: 20,
        heightEnd: 9,
        startAngle: -20,
        endAngle: 85,
        lookAt: [43, 0, -2],
        frames: 360,
        ease: "inOut",
      });
      var SL_DEF = fillSlides([
        { frame: 16, duration: 76, html: "<h2>Four men, one runner</h2><p>Northgate’s back four all react to <strong>Okoye</strong>. The ochre line bends toward the near post like a door on a hinge.</p>" },
        { frame: 120, duration: 80, html: "<h2>The screen that wasn’t</h2><p>Holding midfielder No. 6 steps out to Mensah, leaving the area in front of the defence — the <strong>pocket</strong> — empty.</p>" },
        { frame: 240, duration: 90, html: "<h2>9.4 metres</h2><p>When Ferreira struck the ball, the nearest Northgate player was 9.4 m away. The league average for shots from this zone is 2.8 m.</p>" },
      ], 360);
      api.addSlides(DEF, SL_DEF);

      // ── Article ─────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Match analysis · [League Cup semi-final]",
        title: "Anatomy of the winning goal",
        dek: "Five touches, 34 seconds and one decision not to cross: how Harbour City pulled Northgate’s defence apart in the 87th minute.",
        byline: "By [Reporter name] and [Graphics editor] · [Date]",
        background: "#f4efe6",
      });
      await api.addSection("text", {
        title: "The build-up",
        background: "#fbf8f2",
        html:
          "<p>For 86 minutes Northgate Athletic had done exactly what their manager asked: stay compact, stay narrow, and let Harbour City have the ball where it could not hurt them. City completed 612 passes and managed one shot on target from open play.</p>" +
          "<p>Then, with the score at 1–1 and extra time looming, the move below took <strong>34 seconds</strong> and <strong>five touches</strong> to go from the edge of City’s own half to the back of Northgate’s net.</p>" +
          "<p>We rebuilt it from broadcast and tactical-camera footage. Red lines are passes (dashed: the carry); cyan dashes are runs without the ball. Only the players involved are shown. Scroll to follow it touch by touch.</p>",
      });
      await api.addSection("3d", { title: MOVE, path: MOVE, height: paceVh(560, SL_MOVE, 640), withSlides: true });
      await api.addSection("text", {
        title: "The key decision",
        background: "#ffffff",
        html:
          "<p>When Kofi Mensah reached the byline he had two options. The obvious one was a cross: Okoye at the near post, No. 11 arriving at the far post, two attackers against four defenders and a 6 ft 4 in goalkeeper.</p>" +
          "<p>“Everybody in the stadium expected the cross — including their keeper,” Mensah said afterwards. “I saw their whole back line facing the goal. Nobody was looking at the space behind them.”</p>" +
          "<p>He rolled the ball back to the penalty spot instead. Across this season, City’s cut-backs from that zone have produced <strong>0.31 expected goals per attempt</strong>; their crosses from the same spot, <strong>0.04</strong>.</p>",
      });
      await api.addSection("3d", { title: DEF, path: DEF, height: paceVh(360, SL_DEF, 420), withSlides: true });
      await api.addSection("text", {
        title: "By the numbers",
        background: "#f4efe6",
        html:
          "<p><strong>34 s</strong> — from Marsh’s first touch to the ball crossing the line<br>" +
          "<strong>5</strong> — touches by Harbour City players, no Northgate player touched the ball<br>" +
          "<strong>71 m</strong> — distance the ball travelled up the pitch<br>" +
          "<strong>3</strong> — Northgate defenders drawn by Okoye’s single near-post run<br>" +
          "<strong>9.4 m</strong> — space around Ferreira when he shot (league average from this zone: 2.8 m)<br>" +
          "<strong>0.38 xG</strong> — value of the chance; Ferreira’s shot hit 94 km/h</p>" +
          "<p><em>Figures: [data provider], tracking data and club analysts. Distances measured at the moment of each touch.</em></p>",
      });
      await api.addSection("hotspot", {
        title: "The move at a glance",
        imageUrl: api.url("thumb.png"),
        background: "#f4efe6",
        hotspots: [
          { x: 0.54, y: 0.47, type: "info", title: "Touch 1–2: through the middle", text: "Marsh’s pass beats two midfielders; Brandt turns and switches play in one movement." },
          { x: 0.61, y: 0.37, type: "info", title: "Touch 3–4: wide, then back", text: "Mensah carries to the byline and chooses the cut-back over the cross." },
          { x: 0.73, y: 0.57, type: "info", title: "Touch 5: far corner", text: "Ferreira’s first-time finish goes in at 94 km/h, past a keeper set for a cross." },
        ],
      });
      await api.addSection("text", {
        title: "How we made this",
        background: "#ffffff",
        html:
          "<p>Player positions were reconstructed from the host broadcaster’s wide camera and the clubs’ tactical-camera feed, then checked against tracking data supplied by [data provider]. Positions are shown at the moment of the shot; dashed lines show each player’s path in the preceding seconds. Distances are accurate to about half a metre.</p>" +
          "<p>The 3D scene shows only the players involved in the move, at the moment of the shot. Daylight: “Kloofendal 48d Partly Cloudy” HDRI by Greg Zaal and Jarod Guest (CC0, Poly Haven).</p>" +
          "<p><em>Match, clubs and players in this template are fictional. Replace them with your own match under <strong>Scene</strong> and <strong>Story</strong>.</em></p>",
      });

      await api.wait(100);
    },
  });
})();
