/* templates/landscape-flyover/template.js — "Climate flyover".
 *
 * A glacier valley that lost half its ice. The valley walls are library mountain ranges; the
 * glacier tongue, the meltwater lake and the ochre ice-edge lines for 1990 / 2010 / 2025 stay
 * simple styled shapes because they are the diagram. Overcast light with a real sky HDRI,
 * cool grade, fog. Fictional but plausible numbers; replace the [bracketed] bits.
 * Plain JavaScript, classic script. Only api.* inside build().
 *
 * SIMPLIFIED (2026-11-21): the glacier, the valley and the river are the subject.
 *  Kept  · glacier tongue + icefield + 4 crevasse bands + medial moraine, 1990/2010 ghost ice
 *          (captions 1990–2025, "What is left"), meltwater lake + bay + 2 icebergs (2025)
 *        · 3 moraine lines with marker posts and year labels (caption 2 "each ochre ridge…")
 *        · labels: the three years, "[Strand]", "Hydro intake"
 *        · 7 mountain ranges = the valley walls and headwall (you fly *up a valley*)
 *        · river as a water ribbon (caption 2 "follow the river"), hydro intake weir + power
 *          station (caption 1, Downstream 2), 5 village houses (caption 1, Downstream 3),
 *          monitoring hut at the ice edge (Downstream 1 "monitored since [2019]")
 *        · 3 forest stands on the lower slopes (scale of the valley floor)
 *  Removed · 3 downstream ranges, 8 scree rocks, waterfall cliff, 4 moraine rocks, mossy rocks,
 *          photoscanned boulder (no caption) · ~55 river tiles → 9 strips + 8 joints
 *        · bridge, penstock, 3 pylons, antenna, 4 of 9 houses, 4 forest stands, 10 single pines
 *        · labels "Ice edge 1990 → 2025", "Meltwater lake", "Ice today": they repeated the
 *          captions and, with the flight passing close by, filled the frame
 *  Look  · kloofendal HDRI as sky light/reflections, textured meadow (ground.jpg), glossy
 *          glacial water, muted tints.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── 2D version helpers (used by build2d only) ───────────────────

  // Stylised relief map of the valley for the 2D version (hand-drawn, fictional).
  // The valley runs left → right: [Strand] downstream on the left, the glacier on the right.
  // Scene point (x, z) → map (60 + (320 − z) × 1.517, 340 + x × 2.4).
  function valleyMap2d() {
    function X(z) { return Math.round(60 + (320 - z) * 1.517); }
    function Y(x) { return Math.round(340 + x * 2.4); }
    function pt(x, z) { return X(z) + " " + Y(x); }
    var S = 'font-family="Helvetica, Arial, sans-serif"';
    // pictorial ridges along both sides (light west face, shaded east face)
    var ridges = "", k;
    var hs = [70, 110, 85, 130, 95, 150, 120, 165, 140, 175, 150, 185, 160, 170];
    for (k = 0; k < 14; k++) {
      var cx = 10 + k * 74, h = hs[k] * 0.8, b = 214;
      ridges += '<path d="M' + (cx - 60) + " " + b + "L" + cx + " " + (b - h) + "L" + cx + " " + b + 'Z" fill="#c9ccc6"/><path d="M' + cx + " " + (b - h) + "L" + (cx + 60) + " " + b + "L" + cx + " " + b + 'Z" fill="#a4a8a3"/>';
      var h2 = hs[13 - k] * 0.7, b2 = 680;
      ridges += '<path d="M' + (cx - 60) + " " + b2 + "L" + (cx + 4) + " " + (b2 - h2 - 40) + "L" + (cx + 4) + " " + b2 + 'Z" fill="#c9ccc6"/><path d="M' + (cx + 4) + " " + (b2 - h2 - 40) + "L" + (cx + 64) + " " + b2 + "L" + (cx + 4) + " " + b2 + 'Z" fill="#a4a8a3"/>';
    }
    // a glacier extent: upper basin on the right, rounded snout at scene z = edge
    function ice(id, edge, half, fill, stroke, dash, op) {
      var x0 = X(edge), t = Y(-half), bt = Y(half);
      return '<path id="' + id + '" d="M990 ' + (t - 40) + "L940 " + t + "H" + x0 + "A22 " + (bt - t) / 2 + " 0 0 0 " + x0 + " " + bt + "H940L990 " + (bt + 40) + 'Z" fill="' + fill + '" fill-opacity="' + op + '" stroke="' + stroke + '" stroke-width="3"' + (dash ? ' stroke-dasharray="10 8"' : "") + "/>";
    }
    function moraine(id, z, year) {
      var x = X(z);
      return '<g id="' + id + '"><path d="M' + (x + 14) + " 268Q" + (x - 22) + " 340 " + (x + 14) + ' 412" fill="none" stroke="#c99a2e" stroke-width="9" stroke-linecap="round"/>' +
        '<text x="' + x + '" y="254" text-anchor="middle" ' + S + ' font-size="26" font-weight="700" fill="#8a6a1e">' + year + "</text></g>";
    }
    var fl = [[12, 310], [4, 226], [-8, 152], [6, 92], [-4, 30], [4, -30], [-6, -96], [0, -160]], segs = "";
    for (k = 0; k < 7; k++) segs += '<path id="f' + (k + 1) + '" d="M' + pt(fl[k][0], fl[k][1]) + "L" + pt(fl[k + 1][0], fl[k + 1][1]) + '" fill="none" stroke="#d6452f" stroke-width="6" stroke-linecap="round"/>';
    var houses = [[-30, 178], [-44, 192], [-24, 200], [-52, 212], [-34, 222], [-58, 180], [24, 206], [36, 222], [22, 232]], hh = "";
    houses.forEach(function (q) { hh += '<rect x="' + (X(q[1]) - 7) + '" y="' + (Y(q[0]) - 6) + '" width="14" height="12" fill="#e7ddcb" stroke="#6b6358" stroke-width="2"/>'; });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 680" role="img" aria-label="Map of the valley: the village of [Strand] downstream on the left, the river, three moraine ridges from 1990, 2010 and 2025, the new lake and the glacier on the right.">' +
      '<rect width="1000" height="680" fill="#e9eef1"/>' +
      '<path d="M0 214H1000V680H0Z" fill="#cfd6bf"/>' +
      '<path id="floor" d="M' + X(76) + " 262H" + X(-60) + "V418H" + X(76) + 'Z" fill="#d6d1c5"/>' +
      ridges +
      // river from the lake down to the village, the intake, the bridge and the power station
      '<path id="river" d="M' + pt(0, 0) + "C" + pt(-6, 40) + " " + pt(-8, 70) + " " + pt(6, 118) + "S" + pt(-6, 170) + " " + pt(-2, 220) + "S" + pt(4, 290) + " " + pt(0, 330) + '" fill="none" stroke="#3d8fa3" stroke-width="7"/>' +
      '<g id="village">' + hh + '<text x="' + X(205) + '" y="' + (Y(-58) - 18) + '" text-anchor="middle" ' + S + ' font-size="26" font-weight="700" fill="#1b1a17">[Strand]</text></g>' +
      '<g id="hydro"><rect x="' + (X(162) - 12) + '" y="' + (Y(36) - 10) + '" width="24" height="20" fill="#c4c6c2" stroke="#6b6358" stroke-width="2"/><path d="M' + (X(118) - 2) + " " + Y(-2) + "V" + Y(18) + '" stroke="#6b6358" stroke-width="6"/></g>' +
      ice("ice1990", 76, 21, "#ffffff", "#7cc0d0", true, 0.55) +
      ice("ice2010", 16, 20, "#ffffff", "#7cc0d0", true, 0.7) +
      ice("ice2025", -44, 19, "#e9f2f5", "#7cc0d0", false, 1) +
      '<ellipse id="lake" cx="' + X(-18) + '" cy="340" rx="34" ry="44" fill="#3d8fa3"/>' +
      moraine("m1990", 76, "1990") + moraine("m2010", 16, "2010") + moraine("m2025", -44, "2025") +
      segs +
      '<g id="area"><rect x="690" y="580" width="290" height="80" rx="8" fill="#ffffff" stroke="#7cc0d0" stroke-width="2"/><text x="710" y="614" ' + S + ' font-size="24" font-weight="700" fill="#1b1a17">9.1 km² of ice left</text><text x="710" y="644" ' + S + ' font-size="20" fill="#6b6358">18.2 km² in 1990</text></g>' +
      '<g id="gone"><path d="M' + X(-160) + " 300V380" + '" stroke="#d6452f" stroke-width="4" stroke-dasharray="6 6"/><text x="' + (X(-160) - 10) + '" y="460" text-anchor="end" ' + S + ' font-size="22" font-weight="700" fill="#d6452f">gone before [2060]?</text></g>' +
      '<text x="40" y="640" ' + S + ' font-size="20" fill="#1b1a17">← downstream</text><text x="960" y="252" text-anchor="end" ' + S + ' font-size="20" fill="#1b1a17">up-valley →</text>' +
      "</svg>";
  }

  // One year of the valley map for the before/after slider: drops the other years' ice, the
  // flight line and the call-outs. 1990 shows its ice solid; 2025 keeps the 1990 edge as a ghost.
  function valleyYear2d(year) {
    var svg = valleyMap2d();
    function strip(ids) {
      ids.forEach(function (id) {
        svg = svg.replace(new RegExp('<g id="' + id + '">[\\s\\S]*?</g>'), "").replace(new RegExp('<(path|ellipse) id="' + id + '"[^>]*/>'), "");
      });
    }
    strip(["ice2010", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "area", "gone"]);
    if (year === 1990) {
      strip(["ice2025", "lake", "m2010", "m2025"]);
      svg = svg.replace(/(<path id="ice1990"[^>]*?)fill-opacity="0.55"([^>]*?) stroke-dasharray="10 8"/, '$1fill-opacity="1"$2');
    }
    return svg;
  }
  // The box the article design keeps after the closing (sources): instructions instead of the sample
  function tail2d(S, ctx, html) {
    if (S.filled) return;
    var secs = ctx.sections || [], c = -1;
    for (var i = 0; i < secs.length; i++) if (secs[i] && secs[i].iasClosing) c = i;
    for (var j = c + 1; c >= 0 && j < secs.length; j++) {
      var s = secs[j];
      if (s && s.type === "article" && !s.layout) { s.content = IAS.sanitizeHTML ? IAS.sanitizeHTML(html) : html; return; }
    }
  }

  // ── Palette ─────────────────────────────────────────────────────
  var C = {
    sky: "#aab7c1",
    fog: "#b9c5cd",
    floor: "#8c8a80",
    meadow: "#6d7f5a",
    meadowDark: "#5a6e4c",
    rockTint: "#9a9a96",
    ice: "#e9f2f5",
    iceBlue: "#9cc3cc",
    iceFace: "#7cc0d0",
    lake: "#4f8a8c",
    ochre: "#c99a2e",
    red: "#d6452f",
    ink: "#1b1a17",
    paper: "#f4efe6",
    concrete: "#c4c6c2",
  };

  // Valley runs along Z. Up-valley (glacier head) is -Z, downstream is +Z.
  // Scene metres (the valley is compressed; houses and trees are real size).
  var EDGE = { y1990: 76, y2010: 16, y2025: -44 };

  // Pacing: stretch each caption up to the next one (20-frame gap for the fades), then
  // make the 3D section tall enough that a reader can finish every caption (230 wpm,
  // one screen per 2.2 s while a stop is up; the editor's pacing badges use the same model).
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

  IAS.templates.register({
    id: "landscape-flyover",
    title: "Climate flyover",
    category: "Environment",
    description:
      "Fly up a glacier valley that lost half its ice: moraine lines mark the ice edge in 1990, 2010 and 2025, with a before/after map and what the melt means downstream.",
    thumbnail: "templates/landscape-flyover/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      function lib(id, o) { return api.addModel("lib:" + id, o); }
      function deg(r) { return (r * 180) / Math.PI; }
      // Big camera-facing labels. Each sits in a group scaled x20 so the text and its
      // panel stay far enough apart in depth to read from a long way off.
      var LK = 20;
      function label(text, pos, size, maxWidth, o) {
        o = o || {};
        var g = api.addGroup({ name: (o.name || text) + " (pin)", position: pos, scale: [LK, LK, LK] });
        return api.addLabel(text, { name: o.name || text, parent: g, position: [0, 0, 0], face: "camera-full", size: size / LK, maxWidth: maxWidth / LK, color: o.color || C.ink, background: o.background || C.paper });
      }

      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("The valley that lost half its ice");
      api.setSky(C.sky);
      api.setGrid(false);
      // Soft overcast light with the real sky (Poly Haven "kloofendal partly cloudy" HDRI) for
      // fill and for reflections on the ice and the water; no shadows over a 1 km valley.
      api.setLighting("overcast", { area: 320, center: [0, 0, 20], azimuth: 30, elevation: 62, shadows: false, env: { src: api.assets.hdri.daylight, intensity: 0.55 } });
      api.setEffects([
        { type: "height_fog", params: { color: C.fog, density: 0.005, falloff: 0.05, baseHeight: 0, start: 40, sunGlow: 0.2, sunColor: "#e8eef2", skyAmount: 0.35 } },
        { type: "depth_fog", params: { color: C.fog, start: 140, end: 800, amount: 0.55 } },
        { type: "grade", params: { exposure: 0.02, contrast: 0.12, saturation: -0.18, temperature: -0.28, tint: -0.03, lift: 0.0, gamma: 1.0, gain: 1.0 }, mix: 0.9 },
        { type: "vignette", params: { amount: 0.3, softness: 0.6, color: "#0d1820" } },
      ]);
      api.setSlideStyle({ background: "#eef2f4", opacity: 94, width: 36, direction: "left-to-center", position: "left" });

      // ── Ground ───────────────────────────────────────────────────
      api.log("Laying out the valley floor");
      // The editor camera has a very near clip plane, so flat layers are stacked
      // tens of centimetres apart to stay clean when seen from 300 m away.
      // Meadows: uneven grass colour (ground.jpg, made for this template) instead of a flat plane.
      // ground.jpg colour with the relief of real grass (Poly Haven grass_ground normal + roughness, CC0)
      api.addGround({ name: "Valley meadows", size: [700, 900], position: [0, 0, -20], texture: api.texture("grass_ground", { map: api.url("ground.jpg"), mapRepeat: [5, 6], tile: 4 }) });
      // the bare gravel the ice uncovered since 1990 (captions 1990–2025)
      api.addPrimitive("circle", { name: "Gravel floor (ice-free since 1990)", position: [0, 0.6, -40], rotation: [-90, 0, 0], radius: 60, scale: [0.78, 2.7, 1], color: C.floor, roughness: 1, geometry: { segments: 48 } });
      api.addPrimitive("circle", { name: "Outwash plain", position: [2, 0.35, 118], rotation: [-90, 0, 0], radius: 30, scale: [1, 1.5, 1], color: "#8b8d7c", roughness: 1, geometry: { segments: 40 } });

      // ── Valley walls: library ranges on both sides + the headwall ─
      api.log("Raising the mountains");
      var ranges = [
        // [x, z, scale, yaw]
        [-150, 170, 0.5, 15], [150, 150, 0.5, 200],
        [-160, 0, 0.62, -10], [165, -20, 0.6, 170],
        [-170, -180, 0.72, 25], [175, -200, 0.7, 190],
        [0, -390, 0.95, 0],
      ];
      for (var m = 0; m < ranges.length; m++) {
        var R = ranges[m];
        await lib("mountains", { name: "Valley wall " + (m + 1), position: [R[0], 0, R[1]], scale: R[2], rotation: [0, R[3], 0], tint: "#b9bdbe", castShadow: false });
      }

      // ── Glacier (diagram shapes) ─────────────────────────────────
      api.log("Pouring the glacier");
      // Old, compacted ice: slightly blue-grey, glossy where it is wet.
      api.addPrimitive("sphere", { name: "Upper icefield", position: [0, 0, -250], radius: 70, scale: [1.25, 0.2, 1], color: C.ice, roughness: 0.32, metalness: 0.05 });
      var tongueLen = Math.abs(-200 - EDGE.y2025);
      var tongueMid = (-200 + EDGE.y2025) / 2;
      // Tongue: a flattened capsule, rounded snout at the 2025 ice edge
      api.addPrimitive("capsule", { name: "Glacier tongue (2025)", position: [0, 0, tongueMid], rotation: [90, 0, 0], radius: 19, length: tongueLen - 38, scale: [1, 1, 0.26], color: C.ice, roughness: 0.28, metalness: 0.05 });
      for (var c = 0; c < 4; c++) {
        var cz = -170 + c * 26;
        api.addPrimitive("box", { name: "Crevasse band " + (c + 1), position: [((c % 2) - 0.5) * 4, 4.8, cz], width: 14 - (c % 2) * 3, height: 0.12, depth: 1.1, color: C.iceBlue, roughness: 0.3, rotation: [0, c % 2 ? 7 : -7, 0] });
      }
      api.addPrimitive("box", { name: "Medial moraine", position: [6, 4.85, tongueMid - 6], width: 1.4, height: 0.12, depth: tongueLen - 50, color: "#6f6c64" });
      // Ghosts of the former ice (captions 1990 and 2010)
      api.addPrimitive("capsule", { name: "Ice extent 1990 (ghost)", position: [0, 0, (EDGE.y1990 - 200) / 2], rotation: [90, 0, 0], radius: 21, length: EDGE.y1990 + 200 - 42, scale: [1, 1, 0.3], color: "#ffffff", opacity: 0.12, roughness: 0.4 });
      api.addPrimitive("capsule", { name: "Ice extent 2010 (ghost)", position: [0, 0, (EDGE.y2010 - 200) / 2], rotation: [90, 0, 0], radius: 20, length: EDGE.y2010 + 200 - 40, scale: [1, 1, 0.28], color: "#ffffff", opacity: 0.12, roughness: 0.4 });

      // Meltwater lake in the hollow the ice left behind (caption 2025): cold, milky-green glacial
      // water that reflects the sky.
      api.addPrimitive("circle", { name: "Meltwater lake", position: [0, 1.4, -18], rotation: [-90, 0, 0], radius: 19, scale: [1, 1.45, 1], color: C.lake, metalness: 0.3, roughness: 0.06, geometry: { segments: 64 } });
      api.addPrimitive("circle", { name: "Lake bay", position: [-12, 1.05, 6], rotation: [-90, 0, 0], radius: 10, geometry: { segments: 40 }, color: C.lake, metalness: 0.3, roughness: 0.06 });
      [[-8, -34, 2.2], [7, -26, 1.6]].forEach(function (b, i) {
        api.addPrimitive("dodecahedron", { name: "Iceberg " + (i + 1), position: [b[0], 1.5, b[1]], radius: b[2], color: C.ice, roughness: 0.35, scale: [1.4, 0.5, 1] });
      });

      // ── Moraine lines (ice edge per year) ────────────────────────
      api.log("Drawing the ice-edge lines");
      function moraine(year, z) {
        [-24, -12, 0, 12, 24].forEach(function (x, i) {
          var dz = -(x * x) / 72;
          var ang = deg(Math.atan((-2 * x) / 72));
          api.addPrimitive("box", { name: "Moraine " + year + " · " + (i + 1), position: [x, 1.3, z + dz], rotation: [0, -ang, 0], width: 12.8, height: 1.4, depth: 2, color: C.ochre, roughness: 0.9 });
        });
        api.addPrimitive("cylinder", { name: "Marker post " + year, position: [36, 4, z - 8], radius: 0.35, height: 8, color: C.ochre });
        label(String(year), [36, 12, z - 8], 4.5, 20, { name: "Label " + year, color: C.paper, background: C.ink });
      }
      moraine(1990, EDGE.y1990);
      moraine(2010, EDGE.y2010);
      moraine(2025, EDGE.y2025 + 3);

      // (no extra labels on the lake and the ice: the flight passes right by them and the
      // 2025 / "What is left" captions already name them)

      // Monitoring hut at the ice edge ("monitored since [2019]", Downstream 1)
      await lib("cabin", { name: "Monitoring hut", position: [24, 0, EDGE.y2025 + 14], scale: 0.5, rotation: [0, -70, 0], tint: "#c9beb2" });

      // ── Downstream: river, hydro intake, village ─────────────────
      api.log("Running the river downstream");
      // The river as one flat water ribbon (one strip per bend, a disc at each joint), glossy
      // so it picks up the sky: calmer and lighter than ~55 river tiles.
      var riverPts = [[-4, 10], [4, 36], [-6, 60], [2, 88], [10, 116], [2, 144], [-6, 168], [0, 196], [8, 224], [4, 260]];
      for (var r = 0; r < riverPts.length - 1; r++) {
        var a = riverPts[r], b = riverPts[r + 1];
        var dx = b[0] - a[0], dz = b[1] - a[1];
        var len = Math.sqrt(dx * dx + dz * dz);
        api.addPrimitive("box", { name: "River " + (r + 1), position: [(a[0] + b[0]) / 2, 0.9, (a[1] + b[1]) / 2], rotation: [0, deg(Math.atan2(dx, dz)), 0], width: 7, height: 0.1, depth: len, color: "#4d7277", roughness: 0.08, metalness: 0.25 });
        if (r > 0) api.addPrimitive("circle", { name: "River bend " + r, position: [a[0], 0.96, a[1]], rotation: [-90, 0, 0], radius: 3.5, color: "#4d7277", roughness: 0.08, metalness: 0.25, geometry: { segments: 20 } });
      }
      // "Late-summer flow at the hydro intake" (Downstream 2) and the power it feeds (caption 1)
      api.addPrimitive("box", { name: "Hydro intake weir", position: [8, 1.6, 118], width: 16, height: 2, depth: 1.6, color: C.concrete, rotation: [0, -12, 0], roughness: 0.85 });
      await lib("factory-hall", { name: "Power station", position: [36, 0, 162], rotation: [0, -90, 0], tint: "#cfccc4" });

      api.log("Building the village");
      // [Strand] (caption 1, Downstream 3): a small cluster of houses, real size.
      var houses = [
        ["cottage", -30, 178, 20], ["house-suburban-a", -44, 192, 100], ["cottage", -52, 212, 80],
        ["house-suburban-b", -34, 222, 5], ["cottage", 24, 206, -95],
      ];
      for (var h = 0; h < houses.length; h++) {
        var H = houses[h];
        await lib(H[0], { name: "House " + (h + 1), position: [H[1], 0, H[2]], rotation: [0, H[3], 0], tint: H[0].indexOf("suburban") >= 0 ? "#ddd4c6" : "#e2d8ca" });
      }
      label("[Strand] · 1,400 residents", [-40, 20, 200], 4, 50, { name: "Label village" });
      label("Hydro intake", [22, 12, 118], 3.2, 30, { name: "Label hydro" });

      api.log("Planting the forest");
      // three stands of forest on the lower slopes, so the valley floor reads as a valley
      var pines = [["pine-trees", -62, 118, 0], ["pine-trees", 64, 104, 90], ["pine-trees", -74, 262, 40]];
      for (var p = 0; p < pines.length; p++) {
        await lib(pines[p][0], { name: "Forest " + (p + 1), position: [pines[p][1], 0, pines[p][2]], rotation: [0, pines[p][3], 0], tint: "#8e9a88" });
      }

      // ── Camera: the long flyover up the valley ───────────────────
      api.log("Plotting the flyover");
      api.addCameraPath("Up the valley", {
        type: "flyover",
        points: [
          [12, 72, 310],
          [4, 54, 226],
          [-8, 42, 152],
          [6, 34, 92],
          [-4, 32, 30],
          [4, 34, -30],
          [-6, 44, -96],
          [0, 64, -160],
        ],
        lookAheadDistance: 0.07,
        lookDown: 14,
        frames: 600,
        ease: "inOut",
      });
      var SL_UP = fillSlides([
        { frame: 8, duration: 82, html: "<h2>Twelve kilometres downstream</h2><p>[Strand] draws its drinking water and half its electricity from the river that drains the [Vellatind] glacier.</p>" },
        { frame: 104, duration: 82, html: "<p>Follow the river up the valley. Each ochre ridge ahead is a <strong>moraine</strong>: rubble the glacier pushed up where its edge once stood.</p>" },
        { frame: 202, duration: 60, html: "<h2>1990</h2><p>The ice ended here. The glacier tongue was <strong>7.4 km</strong> long and filled the valley floor you are flying over now.</p>" },
        { frame: 272, duration: 54, html: "<h2>2010</h2><p>Twenty years later the edge had pulled back <strong>1.8 km</strong>. Meltwater began to pool in the hollow the ice left behind.</p>" },
        { frame: 336, duration: 56, html: "<h2>2025</h2><p>The ice now ends here, above a lake <strong>1.6 km</strong> long and up to <strong>38 m</strong> deep that did not exist a generation ago.</p>" },
        { frame: 404, duration: 66, html: "<h2>What is left</h2><p>The glacier covers <strong>9.1 km²</strong>, down from 18.2 km² in 1990. It has lost <em>half its area</em> in 35 years.</p>" },
        { frame: 486, duration: 104, html: "<p>At today’s pace of about <strong>100 m a year</strong>, the tongue would be gone before [2060].</p>" },
      ], 600);
      api.addSlides("Up the valley", SL_UP);

      // Second path: stations downstream (settles on each)
      api.addCameraPath("Downstream", {
        type: "keyframes",
        keys: [
          { position: [-30, 30, -14], lookAt: [0, 0, 14], frame: 0 },
          { position: [-30, 22, 92], lookAt: [10, 2, 124], frame: 110 },
          { position: [52, 30, 150], lookAt: [-16, 3, 198], frame: 210 },
          { position: [14, 52, 300], lookAt: [0, 4, 150], frame: 299 },
        ],
        frames: 300,
        ease: "inOut",
      });
      var SL_DOWN = fillSlides([
        { frame: 4, duration: 70, html: "<h2>The outlet</h2><p>The new lake now buffers the river. Its moraine dam is loose gravel, monitored since [2019] for a sudden outburst flood.</p>" },
        { frame: 118, duration: 70, html: "<h2>Peak water has passed</h2><p>Late-summer flow at the hydro intake peaked around <strong>2015</strong> and is down <strong>14%</strong> since, as less ice is left to melt.</p>" },
        { frame: 218, duration: 70, html: "<h2>[Strand]</h2><p>The village plans a second reservoir by [2032] to cover dry Augusts once the glacier no longer can.</p>" },
      ], 300);
      api.addSlides("Downstream", SL_DOWN);

      // ── Article ──────────────────────────────────────────────────
      api.log("Writing the article");
      await api.setTitleCard({
        kicker: "Climate · [Region]",
        title: "The valley that lost half its ice",
        dek: "In 35 years the [Vellatind] glacier has retreated 3.5 kilometres and left a lake in its place. Fly up the valley to see where the ice used to be.",
        byline: "By [Reporter name] and [Graphics editor] · Graphics: [Desk] · [Date]",
        background: "#e9eef1",
      });

      await api.addSection("text", {
        title: "A glacier in retreat",
        background: "#f4f6f7",
        html:
          "<p>For most of the last century the [Vellatind] glacier filled the upper valley above [Strand] from wall to wall. Farmers grazed sheep within sight of its snout, and the river that ran from it never dried, not even in the hottest Augusts.</p>" +
          "<p>That is changing fast. Field measurements and satellite images show the ice edge has moved <strong>3.5 kilometres</strong> up the valley since 1990, at an average of about 100 metres a year, and the pace has picked up since 2010.</p>" +
          "<p>Retreating glaciers leave a signature: ridges of rock and gravel, called <em>moraines</em>, pushed up where the ice once ended. Three of them, marked in ochre, tell the story below.</p>",
      });

      await api.addSection("3d", { title: "Up the valley", path: "Up the valley", height: paceVh(600, SL_UP, 620), withSlides: true });

      await api.addSection("hotspot", {
        title: "Before and after: 1990 and 2025",
        imageUrl: api.url("valley-map.png"),
        background: "#e9eef1",
        hotspots: [
          { x: 0.5, y: 0.34, type: "info", title: "Ice today (2025)", text: "9.1 km² of ice remains, mostly in the upper basin above 1,900 m. The tongue is 3.9 km long and thinning by about 2 m a year." },
          { x: 0.52, y: 0.5, type: "info", title: "New lake", text: "Ice-free since about 2008. Surveyed in [2024] at 1.6 km long and 38 m at its deepest, holding roughly 21 million m³ of water." },
          { x: 0.39, y: 0.6, type: "info", title: "Ice edge in 2010", text: "The tongue measured 5.6 km. The first meltwater ponds formed behind this ridge." },
          { x: 0.62, y: 0.66, type: "info", title: "Ice edge in 1990", text: "The tongue reached 7.4 km down the valley and covered 18.2 km² in all. Everything above this line was ice." },
          { x: 0.52, y: 0.86, type: "eye", title: "Seen from the air", text: "Our flyover follows the river from [Strand] up to today’s ice edge.", imageUrl: api.url("thumb.png") },
        ],
      });

      await api.addSection("text", {
        title: "What it means downstream",
        background: "#f4f6f7",
        html:
          "<p>Glaciers work like a water bank: they store winter snow and release it in the hottest, driest weeks of the year. As a glacier shrinks it first pays out <em>more</em> water, then less. Hydrologists call the turning point <strong>peak water</strong>; for this valley it came around 2015.</p>" +
          "<p>For [Strand], that means three things: less river water in late summer for the hydro plant and the farms, more sediment as fresh moraine washes out, and a new hazard: the lake behind a dam of loose gravel.</p>",
      });

      await api.addSection("3d", { title: "Downstream", path: "Downstream", height: paceVh(300, SL_DOWN, 340), withSlides: true });

      await api.addSection("text", {
        title: "Methodology and sources",
        background: "#eceeee",
        html:
          "<p><strong>Note:</strong> this is a template. The glacier, village and figures are illustrative; replace them with your own reporting.</p>" +
          "<p>Ice-edge positions: annual front measurements by [Regional Glacier Monitoring Service], checked against Landsat 5 (1990), Landsat 7 (2010) and Sentinel-2 (2025) imagery. Areas were digitised from cloud-free late-summer scenes; uncertainty is about ±0.3 km².</p>" +
          "<p>River flow: daily discharge at the [Strand] hydro intake, 1995–2025, from [Utility name]. Lake bathymetry: [University] survey, [2024]. Background: World Glacier Monitoring Service reports.</p>" +
          "<p>3D scene: a simplified model of the valley, compressed in length; houses and trees are shown at real size. 3D models: Quaternius, Kenney, CreativeTrio, iPoly3D and Poly Haven (all CC0). Graphics by [Name]; editing by [Name].</p>",
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections (+ the sources box the design keeps after the closing), each with [bracketed]
     * instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture = the landscape today (replace it)
     *  2 What changed   – one paragraph: the place, what changed, how fast
     *  3 Then and now   – beforeAfter: drag the slider between a [1990] and a [2025] map (two replaceable pictures)
     *  4 In numbers     – counter: up to four numbers that tell the change (EXAMPLE numbers, marked)
     *  5 What it means  – one paragraph: what the change means for the people downstream
     *  6 Closing        – last line; picture = the landscape (replace it)
     *  · Methodology and sources (after the closing): where every number comes from
     * The maps are drawn in valleyMap2d(); valleyYear2d() keeps one year's ice.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "landscape-flyover");
      S.clear();
      if (!S.filled) api.setProjectName("[Place]: how the landscape changed");
      await S.title({
        kicker: "Climate · [Region]",
        title: "[What changed in the landscape, in under 10 words]",
        dek: "[One sentence: what changed, over how many years, and what readers will see below.]",
        byline: "By [Reporter name] · Graphics: [Graphics editor] · [Date]",
      }, "Your best photo of the landscape today.");

      S.text("What changed",
        "<p>[Name the place and what changed there, in one sentence, e.g. the glacier above the village has lost half its ice since 1990.]</p>" +
        "<p>[How you know: the measurements or images, and who made them.]</p>",
        { from: 0 });

      // picture slots "before" / "after" (templates/2D-PICTURES.json), else the drawn maps
      var B4 = await S.pic("before", function () { return S.drawing(valleyYear2d(1990)); }, "your 'before' picture, e.g. a map or satellite image from 1990");
      var AF = await S.pic("after", function () { return S.drawing(valleyYear2d(2025)); }, "your 'after' picture of the same place, same framing");
      S.block("beforeAfter", {
        before: { src: B4.src, alt: B4.alt, label: "[1990]" },
        after: { src: AF.src, alt: AF.alt, label: "[2025]" },
        start: 50,
        caption: "[Replace both pictures: the same place, same framing, two years apart.]",
        credit: "Map: [Source, e.g. satellite images from Landsat and Sentinel-2]",
      }, "Then and now", "<p>[One sentence on what to look for.] Drag the slider to compare.</p>");

      S.block("counter", {
        source: "[Source, e.g. the regional glacier monitoring service]",
        caption: "[Example numbers: replace them with yours.]",
        items: [
          { value: 3.5, suffix: " km", label: "[What this number counts, e.g. how far the ice edge has moved since 1990]" },
          { value: 50, suffix: "%", label: "[e.g. of the glacier's area lost since 1990]" },
          { value: 38, suffix: " m", label: "[e.g. depth of the new lake, which did not exist in 1990]" },
        ],
      }, "In numbers", "");

      S.text("What it means",
        "<p>[What the change means for the people who live nearby, in two or three sentences. Quote one of them if you can.]</p>",
        { from: 1 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the landscape, wide.");
      tail2d(S, ctx, "<p>[Where every number comes from: the agency, the dataset and the years. Say what is estimated and how sure it is.]</p>" +
        "<p>[Credits: graphics, editing.]</p>");
    },
  });
})();

