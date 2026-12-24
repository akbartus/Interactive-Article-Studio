/* templates/place-story/template.js — "Place story".
 *
 * A guided visit to a remote place: a mountain hut at the edge of a spruce forest, its trail
 * and four stations (spring, signpost, woodpile, lookout), in low golden light with depth haze.
 * High aerial establishing shot → descent along the trail → the four stations → photo with
 * hotspots → slow pull-back and a reflective close.
 * Plain JavaScript, classic script. Only api.* is used inside build().
 *
 * SIMPLIFIED (2026-11-21): the hut, its trail and the four stations are the subject; everything
 * else had to be named by a caption, a hotspot or a label to stay.
 *  Kept  · the hut + window lamp ("a small light at the edge of the trees", Leaving 1)
 *        · winter room (hotspot "The door": the emergency room left open in winter)
 *        · trail + spur to the pass (Arrival 3–4, signpost caption, site plan)
 *        · spring pool + 2 photo-scanned rocks, signpost (post, 2 boards, red blaze), woodpile
 *          (15 logs + roof), lookout boulder + bench: the four stations and their labels
 *        · 2 hikers on the last stretch (Arrival 3 "most hikers…"; the one scale reference)
 *        · lake (Arrival 2 "the lake"), one mountain range (the pass, in the haze),
 *          7 forest tiles + 5 edge pines ("the dark wall of spruce to the north", hotspot)
 *  Removed · 2 extra mountain ranges, 5 scree rocks, 2 moraine boulders (no caption)
 *        · ~45 far/flank forest tiles, 34 scattered pines, 5 larches, 16 bushes ("Pine × 34" scatter)
 *        · overflow tent, water trough, kindling crate, cairn, sign tip (no caption)
 *        · hiker at the sign, volunteer at the woodpile, keeper at the lookout, 3rd hiker,
 *          2 deer (random figures; they also blocked the station close-ups)
 *  Look  · golden preset with the venice_sunset HDRI as fill/reflections, textured meadow
 *          (ground.jpg), muted wood/stone colours, dark reflective water.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── 2D version helpers (used by build2d only) ───────────────────
  // The stills use the story camera's current lens (80° tall in a landscape editor, wider when
  // the 3D stage is portrait), so read it rather than assume it.
  function lensFov2d() {
    try {
      var el = document.querySelector("[scroll-animator]");
      var cam = el && el.getObject3D && el.getObject3D("camera");
      if (cam && cam.fov > 10 && cam.fov < 170) return cam.fov;
    } catch (e) {}
    return 80;
  }
  // Poses are framed for the 80° lens; with a wider lens the camera moves closer to what it
  // looks at, so the picture shows the same area whatever the editor's stage shape.
  function fit2d(pose) {
    var k = Math.tan((40 * Math.PI) / 180) / Math.tan((lensFov2d() * Math.PI) / 360), c = pose.position, l = pose.lookAt;
    return { position: [l[0] + (c[0] - l[0]) * k, l[1] + (c[1] - l[1]) * k, l[2] + (c[2] - l[2]) * k], lookAt: l };
  }
  // Where a scene point lands in a 16:10 still taken from pose (x, y from 0 to 1).
  function proj2d(pose, p, fov, aspect) {
    pose = fit2d(pose);
    var c = pose.position, l = pose.lookAt;
    var f = norm([l[0] - c[0], l[1] - c[1], l[2] - c[2]]);
    var r = norm([-f[2], 0, f[0]]); // forward × up
    var u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    var d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    var z = dot(d, f) || 0.001, t = Math.tan(((fov || lensFov2d()) * Math.PI) / 360);
    var x = 0.5 + dot(d, r) / (z * t * (aspect || 1.6)) / 2, y = 0.5 - dot(d, u) / (z * t) / 2;
    return { x: Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000, y: Math.round(Math.max(0, Math.min(1, y)) * 1000) / 1000 };
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function norm(a) { var n = Math.sqrt(dot(a, a)) || 1; return [a[0] / n, a[1] / n, a[2] / n]; }
  }

  // Site plan of the hut clearing for the 2D version (hand-drawn, not a real map).
  // 1 scene metre = 14 units; the hut is at (500, 380); north is up.
  function plan2d() {
    var rand = rng(77), trees = "";
    for (var n = 0; n < 46; n++) {
      var tx = 20 + rand() * 960, ty = 90 + rand() * 150;
      if (tx > 400 && tx < 760 && ty > 200) continue; // keep the clearing and the spring open
      trees += '<circle cx="' + tx.toFixed(0) + '" cy="' + ty.toFixed(0) + '" r="' + (9 + rand() * 9).toFixed(0) + '"/>';
    }
    var S = "font-family=\"Helvetica, Arial, sans-serif\"";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 680" role="img" aria-label="Plan of the clearing around the hut: the spring uphill to the east, the signpost on the trail below, the woodpile west of the hut and the lookout bench to the south-west, with the pine forest along the top.">' +
      '<rect width="1000" height="680" fill="#ebe5d2"/>' +
      // pine forest along the north edge, fraying into single trees
      '<path d="M0 0H1000V92Q955 122 905 96T800 104T690 90T585 112T480 96T370 116T260 94T150 112T50 98L0 108Z" fill="#7d9468"/>' +
      '<g fill="#8fa477">' + trees + "</g>" +
      '<text x="40" y="52" ' + S + ' font-size="24" fill="#f4efe6" letter-spacing="2">PINE FOREST</text>' +
      // trails: from the valley up to the hut, and the spur to the pass
      '<path d="M575 690Q548 610 502 488" fill="none" stroke="#d2bd8c" stroke-width="16" stroke-linecap="round"/>' +
      '<path d="M542 632C602 590 662 500 668 380S660 120 640 20" fill="none" stroke="#d2bd8c" stroke-width="10" stroke-linecap="round" stroke-dasharray="2 14"/>' +
      '<text x="655" y="60" ' + S + ' font-size="22" fill="#5b4f3c">to the pass ↑ 3 h</text>' +
      '<text x="600" y="668" ' + S + ' font-size="22" fill="#5b4f3c">↓ to the valley 2 h</text>' +
      // the hut and the winter room
      '<rect x="444" y="338" width="112" height="84" fill="#9b6b48" stroke="#5d4030" stroke-width="3"/>' +
      '<path d="M444 380H556" stroke="#5d4030" stroke-width="3"/>' +
      '<rect x="332" y="268" width="70" height="56" fill="#b48a68" stroke="#5d4030" stroke-width="3" transform="rotate(-25 367 296)"/>' +
      '<text x="312" y="252" ' + S + ' font-size="20" fill="#5b4f3c">winter room</text>' +
      // the four stops
      '<circle cx="724" cy="352" r="22" fill="#4f8592"/><rect x="742" y="338" width="30" height="16" fill="#8a6240"/>' +
      '<g fill="#8a6240"><rect x="327" y="424" width="38" height="8"/><rect x="327" y="434" width="38" height="8"/><rect x="327" y="444" width="38" height="8"/></g>' +
      '<circle cx="612" cy="576" r="6" fill="#6b4a2f"/><path d="M612 576l22 -8" stroke="#d6452f" stroke-width="5"/>' +
      '<ellipse cx="213" cy="646" rx="26" ry="18" fill="#b4aca2"/><rect x="232" y="600" width="34" height="9" fill="#8a6240" transform="rotate(20 249 604)"/>' +
      // scale and north
      '<path d="M40 540H180" stroke="#1b1a17" stroke-width="4"/><path d="M40 530V550M180 530V550" stroke="#1b1a17" stroke-width="3"/>' +
      '<text x="40" y="520" ' + S + ' font-size="20" fill="#1b1a17">10 m</text>' +
      '<g transform="translate(940 160)"><circle r="26" fill="#f4efe6"/><path d="M0 -18L8 8L0 3L-8 8Z" fill="#1b1a17"/><text y="-30" text-anchor="middle" ' + S + ' font-size="18" fill="#1b1a17">N</text></g>' +
      "</svg>";
  }

  // Deterministic pseudo-random numbers so every build looks the same.
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // Catmull-Rom point on a polyline of [x, z] points.
  function catmull(p0, p1, p2, p3, t) {
    var t2 = t * t, t3 = t2 * t;
    function c(a, b, cc, d) {
      return 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
    }
    return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])];
  }


  // Scroll length (vh) a 3D section needs so every caption can be read, using
  // the studio's pacing model: 250 words/min (min 2.5 s), one screen per 2.2 s,
  // a section of H vh plays its frames over (100 + H) vh, +5 % margin, at most 1500 vh.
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
    id: "place-story",
    title: "Place story",
    category: "Feature",
    description: "Take readers to a remote place: an aerial establishing shot, a descent along the trail, four captioned stops, a photo with hotspots and a reflective close.",
    thumbnail: "templates/place-story/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      // ── Look ─────────────────────────────────────────────────────
      api.setProjectName("The last hut before the pass");
      api.setSky("#e6d5bd");
      api.setGrid(false);
      var fx = api.listEffects();
      var stack = [];
      // Mountain air: distant peaks fade into a pale blue haze, a cool-warm grade, soft corners.
      if (fx.indexOf("depth_fog") >= 0) stack.push({ type: "depth_fog", params: { color: "#e3d0b6", start: 70, end: 420, amount: 0.7 } });
      if (fx.indexOf("grade") >= 0) stack.push({ type: "grade", params: { contrast: 0.1, saturation: -0.04, temperature: 0.08, lift: 0.02 } });
      if (fx.indexOf("vignette") >= 0) stack.push({ type: "vignette", params: { amount: 0.3, softness: 0.6, color: "#1b1a17" } });
      api.setEffects(stack);
      api.setSlideStyle({ background: "#fbf8f2", opacity: 94, width: 34, direction: "left-to-center", position: "left", textColor: "#1b1a17" });

      // ── Light + ground ───────────────────────────────────────────
      // Late-afternoon sun from the west, low and warm, with the golden-hour sky (Poly Haven
      // "venice_sunset" HDRI) for soft fill and reflections; long, soft shadows across the meadow.
      api.setLighting("golden", { center: [0, 0, 8], area: 70, azimuth: -70, elevation: 22, intensity: 0.9, envIntensity: 0.75 });
      // Meadow: a soft, uneven grass colour (ground.jpg, made for this template) with the relief and
      // sheen of real grass (normal + roughness maps of Poly Haven grass_ground, CC0, 3 m tiles).
      api.addGround({ size: 1600, texture: api.texture("grass_ground", { map: api.url("ground.jpg"), mapRepeat: 12, tile: 3 }), name: "Valley floor" });

      // ── Terrain ──────────────────────────────────────────────────
      api.log("Raising the range");
      // The range to the north ("the pass"): one library range, real scale (≈ 217 m), pushed back
      // into the haze so it reads as distance, not as a prop.
      await api.addModel("lib:mountains", { name: "The range", position: [-40, 0, -500], scale: [1.6, 1.25, 1.6], tint: "#9ea3a8", castShadow: false });
      // "the lake" (Arrival caption 2): still, dark water that mirrors the evening sky.
      api.addPrimitive("circle", { name: "Valley lake", position: [-32, 0.08, 64], rotation: [-90, 0, 0], radius: 26, color: "#2f4f57", roughness: 0.06, metalness: 0.35, geometry: { segments: 64 } });

      // ── Forest edge: "the dark wall of spruce to the north" ──────
      api.log("Planting the forest");
      var rand = rng(1840);
      // A few of the library's 30 m forest tiles make one continuous wall north of the hut.
      var stands = [[-62, -50], [-30, -46], [2, -50], [34, -48], [64, -52], [-46, -84], [18, -86]];
      for (var st = 0; st < stands.length; st++) {
        await api.addModel("lib:pine-trees", { name: "Spruce wall " + (st + 1), position: [stands[st][0], 0, stands[st][1]], rotation: [0, Math.floor(rand() * 360), 0], scale: [1, 0.9 + rand() * 0.2, 1], tint: "#8f9a82" });
      }
      // A handful of single trees where the forest frays out behind the hut and the spring.
      var singles = [[-16, -22, 0.9], [-4, -27, 1], [22, -24, 0.85], [30, -16, 0.75], [-28, -18, 0.8]];
      for (var sg = 0; sg < singles.length; sg++) {
        await api.addModel("lib:pine-tall", { name: "Edge pine " + (sg + 1), position: [singles[sg][0], 0, singles[sg][1]], rotation: [0, Math.floor(rand() * 360), 0], scale: singles[sg][2], tint: "#6f8466" });
      }

      // ── The hut ─────────────────────────────────────────────────
      api.log("Building the hut");
      await api.addModel("lib:cottage", { name: "The hut", position: [0, 0, 0], rotation: [0, 0, 0], tint: "#e6dccd" });
      // "a small light at the edge of the trees" (Leaving caption 1)
      api.addLight("point", { name: "Lamp in the hut window", color: "#ffb45e", intensity: 2.5, position: [0, 2.2, 6.4], distance: 14, decay: 2 });
      // the winter room (hotspot "The door": "a stocked emergency room is the only part left open")
      await api.addModel("lib:cabin", { name: "Winter room", position: [-9.5, 0, -6], rotation: [0, 25, 0], tint: "#d9cdbb" });

      // ── Trail (Catmull-Rom spline of flat strips) ───────────────
      api.log("Drawing the trail");
      var trail = [[20, 100], [18, 80], [10, 60], [15, 44], [8, 30], [3, 18], [0, 7.5]];
      var pts = [];
      for (var i = 0; i < trail.length - 1; i++) {
        var p0 = trail[Math.max(i - 1, 0)], p1 = trail[i], p2 = trail[i + 1], p3 = trail[Math.min(i + 2, trail.length - 1)];
        for (var kk0 = 0; kk0 < 4; kk0++) pts.push(catmull(p0, p1, p2, p3, kk0 / 4));
      }
      pts.push(trail[trail.length - 1]);
      // Branch toward the pass: from the junction at the signpost, past the spring, into the trees.
      var spur = [[3, 18], [6.6, 15.6], [11.5, 6], [12.6, -8], [10, -24]];
      var spurPts = [];
      for (var q = 0; q < spur.length - 1; q++) {
        var s0 = spur[Math.max(q - 1, 0)], s1 = spur[q], s2 = spur[q + 1], s3 = spur[Math.min(q + 2, spur.length - 1)];
        for (var kk = 0; kk < 3; kk++) spurPts.push(catmull(s0, s1, s2, s3, kk / 3));
      }
      spurPts.push(spur[spur.length - 1]);
      var segs = [];
      for (var j0 = 0; j0 < pts.length - 1; j0++) segs.push([pts[j0], pts[j0 + 1], 1.6]);
      for (var j1 = 0; j1 < spurPts.length - 1; j1++) segs.push([spurPts[j1], spurPts[j1 + 1], 1.1]);
      for (var j = 0; j < segs.length; j++) {
        var a = segs[j][0], bb = segs[j][1];
        var dx = bb[0] - a[0], dz = bb[1] - a[1];
        var len = Math.sqrt(dx * dx + dz * dz);
        api.addPrimitive("box", {
          name: "Trail " + (j + 1), position: [(a[0] + bb[0]) / 2, 0.02, (a[1] + bb[1]) / 2],
          rotation: [0, Math.atan2(dx, dz) * 180 / Math.PI, 0], width: segs[j][2], height: 0.02 - (segs[j][2] < 1.2 ? 0.004 : 0), depth: len + 0.4,
          color: "#a89a7c", roughness: 1,
        });
      }
      // two hikers on the last stretch ("Most hikers reach this point …"): the scale reference
      await api.addModel("lib:person-man-casual", { name: "Hiker 1", position: [8.6, 0, 31], rotation: [0, 170, 0], tint: "#b8b0a4" });
      await api.addModel("lib:person-woman", { name: "Hiker 2", position: [9.6, 0, 33.2], rotation: [0, 160, 0], tint: "#b8b0a4" });

      // ── Point of interest 1: the spring ─────────────────────────
      api.log("Building the points of interest");
      api.addPrimitive("circle", { name: "Spring pool", position: [16.0, 0.04, -2.0], rotation: [-90, 0, 0], radius: 1.5, color: "#2c4a52", roughness: 0.05, metalness: 0.4, geometry: { segments: 40 } });
      // photo-scanned rocks (Poly Haven) round the pool
      await api.addModel("lib:rock-moss-set", { name: "Spring rocks", position: [16.6, 0, -4.4], rotation: [0, 20, 0], scale: [0.55, 0.55, 0.55] });
      await api.addModel("lib:boulder-scan", { name: "Spring boulder", position: [14.2, 0, -1.2], rotation: [0, 70, 0], scale: [0.7, 0.7, 0.7] });
      api.addLabel("The spring", { name: "Label: spring", position: [16.2, 2.6, -2.0], size: 0.26, color: "#1b1a17", background: "#fbf8f2", face: "camera" });

      // ── Point of interest 2: the signpost ───────────────────────
      // (no signpost in the library: a small built prop, weathered wood and painted boards)
      api.addPrimitive("cylinder", { name: "Signpost", position: [8.0, 1.1, 14.0], radius: 0.07, height: 2.2, color: "#5a4636", roughness: 1 });
      api.addPrimitive("box", { name: "Sign: to the pass", position: [8.55, 1.85, 13.95], rotation: [0, -20, 0], width: 1.2, height: 0.26, depth: 0.04, color: "#e8e0cf", roughness: 0.9 });
      api.addPrimitive("box", { name: "Sign: to the valley", position: [7.45, 1.5, 14.2], rotation: [0, 160, 0], width: 1.2, height: 0.26, depth: 0.04, color: "#e8e0cf", roughness: 0.9 });
      // the red-and-white blaze the caption names
      api.addPrimitive("box", { name: "Trail blaze", position: [8.0, 1.2, 14.08], width: 0.15, height: 0.22, depth: 0.02, color: "#b8432f", roughness: 0.8 });
      api.addLabel("Signpost", { name: "Label: signpost", position: [8.0, 3.0, 14.0], size: 0.24, color: "#1b1a17", background: "#fbf8f2", face: "camera" });

      // ── Point of interest 3: the woodpile ───────────────────────
      var rows = [6, 5, 4];
      rows.forEach(function (nLogs, r) {
        for (var l = 0; l < nLogs; l++) {
          api.addPrimitive("cylinder", {
            name: "Log " + (r + 1) + "." + (l + 1), position: [-11 + (l - (nLogs - 1) / 2) * 0.32, 0.16 + r * 0.28, 4],
            rotation: [90, 0, 0], radius: 0.16, height: 1.6, color: l % 2 ? "#6e5440" : "#7a5e47", roughness: 1,
          });
        }
      });
      api.addPrimitive("box", { name: "Woodpile roof", position: [-11.0, 1.2, 4.0], rotation: [0, 0, -8], width: 2.4, height: 0.06, depth: 2.0, color: "#4a3d33", roughness: 1 });
      api.addLabel("Woodpile", { name: "Label: woodpile", position: [-11.0, 2.2, 4.0], size: 0.24, color: "#1b1a17", background: "#fbf8f2", face: "camera" });

      // ── Point of interest 4: the lookout ("A bench, a rock, and the whole valley") ──
      await api.addModel("lib:boulder-scan", { name: "Lookout rock", position: [-20.5, 0, 19.0], rotation: [0, 60, 0], scale: [1.4, 1.6, 1.4] });
      await api.addModel("lib:bench-painted", { name: "Bench", position: [-18.0, 0, 16.0], rotation: [0, 200, 0], scale: [1.3, 1.3, 1.3] });
      api.addLabel("The lookout", { name: "Label: lookout", position: [-18.0, 2.1, 16.0], size: 0.24, color: "#1b1a17", background: "#fbf8f2", face: "camera" });

      // ── Camera paths + slides ───────────────────────────────────
      api.log("Generating the camera paths");
      // Captions dock left: aim a little left of each subject so it sits right of centre.
      function aim(cam, subject, shift) {
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        return [subject[0] + (fz / h) * shift, subject[1], subject[2] - (fx / h) * shift];
      }
      api.addCameraPath("Arrival", {
        type: "keyframes", frames: 540, ease: "smooth",
        keys: [
          { position: [48, 48, 120], lookAt: [0, 4, -40] },
          { position: [40, 42, 92], lookAt: [2, 0, 0] },
          { position: [26, 22, 62], lookAt: [8, 0, 25] },
          { position: [14, 8, 34], lookAt: [4, 2, 10] },
          { position: [2.5, 3.8, 16], lookAt: [0, 3, 0] },
        ],
      });
      var SL_ARRIVAL = [
        { frame: 15, duration: 100, html: "<h2>[1,840 metres]</h2><p>The hut sits where the forest gives out and the trail turns toward the pass. The nearest road ends <strong>[four hours]</strong> below.</p>" },
        { frame: 135, duration: 90, html: "<p>From the air the valley reads like a map: the lake, the long meadow, the dark wall of spruce to the north.</p>" },
        { frame: 245, duration: 85, html: "<p>The trail climbs <strong>[620 metres]</strong> in switchbacks. Most hikers reach this point in the early afternoon, legs burning.</p>" },
        { frame: 350, duration: 70, html: "<p>The last stretch runs straight across the meadow. In June it is thick with gentian; by October it is frost.</p>" },
        { frame: 440, duration: 95, html: "<h2>The door is never locked</h2><p>It has been that way, the keeper says, since [1931].</p>" },
      ];
      api.addSlides("Arrival", SL_ARRIVAL);

      api.addCameraPath("Around the hut", {
        type: "keyframes", frames: 480, ease: "inOut",
        keys: [
          { position: [2.5, 3.8, 16], lookAt: [0, 3, 0], frame: 0 },
          { position: [20.2, 2.4, 2.8], lookAt: aim([20.2, 2.4, 2.8], [16, 0.4, -2.2], 1.3), frame: 110 },
          { position: [11.2, 1.9, 18.6], lookAt: aim([11.2, 1.9, 18.6], [8, 1.3, 14], 1.0), frame: 220 },
          { position: [-13.4, 1.9, 9.2], lookAt: aim([-13.4, 1.9, 9.2], [-11, 0.8, 4], 1.2), frame: 330 },
          { position: [-15.8, 2.6, 10.0], lookAt: aim([-15.8, 2.6, 10.0], [-19, 0.9, 24], 3), frame: 435 },
          { position: [-15.8, 2.6, 9.9], lookAt: aim([-15.8, 2.6, 9.9], [-19, 0.9, 24], 3), frame: 480 },
        ],
      });

      var SL_HUT = [
        { frame: 4, duration: 64, html: "<p>Four things keep the hut alive. Scroll to visit each one.</p>" },
        { frame: 88, duration: 90, html: "<h2>1 · The spring</h2><p>Snowmelt surfaces here at a steady [4 °C]. It has never run dry, even in the drought summer of [2022].</p>" },
        { frame: 198, duration: 90, html: "<h2>2 · The signpost</h2><p>Red-and-white blazes mark the route. Three hours to the pass, two back to the valley — if the weather holds.</p>" },
        { frame: 308, duration: 77, html: "<h2>3 · The woodpile</h2><p>Every guest carries up one log. The rule is older than anyone who keeps it.</p>" },
        { frame: 405, duration: 70, html: "<h2>4 · The lookout</h2><p>A bench, a rock, and the whole valley. This is where the keeper drinks her coffee at dawn.</p>" },
      ];
      api.addSlides("Around the hut", SL_HUT);

      api.addCameraPath("Leaving", {
        type: "dolly", frames: 360, ease: "inOut",
        from: [-12, 3.5, 30], to: [34, 42, 92],
        lookAt: { from: [-2, 2, 0], to: [0, 2, -25] },
      });
      var SL_LEAVE = [
        { frame: 30, duration: 140, html: "<p>By evening the hikers are gone, and the hut is a small light at the edge of the trees.</p>" },
        { frame: 195, duration: 150, html: "<p><em>From up here it is easy to forget anyone lives there at all.</em></p>" },
      ];
      api.addSlides("Leaving", SL_LEAVE);

      // ── Article ─────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "[Region] · Feature",
        title: "The last hut before the pass",
        dek: "For [93] years, a wooden refuge at the edge of the forest has sheltered anyone who walked far enough to need it. We followed the trail up.",
        byline: "By [Reporter name] · Photographs by [Photographer] · [Month Year]",
        background: "#f4efe6",
      });
      await api.addSection("text", {
        title: "A place you have to walk to",
        html: "<p>There is no road to the [Larch Hut]. There is no phone signal for the final hour of the climb, and the only weather forecast is the one pinned to the inside of the door each morning by [Maria Keller], who has kept the hut for [eleven] summers.</p>" +
          "<p>Each year roughly [3,000] people sign the guest book. Some are on their way somewhere else. Some come back every August. A few, she says, arrive without quite knowing why.</p>" +
          "<p>Scroll to make the climb.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Arrival", path: "Arrival", height: paceVh(540, SL_ARRIVAL), withSlides: true });
      await api.addSection("text", {
        title: "Four things that keep it alive",
        html: "<p>A mountain hut is less a building than a small system. Water, wood, a marked way in and a reason to stay: lose any one of them, the keeper says, and the place stops working.</p>" +
          "<p>“People think the hut is the walls,” [Keller] said. “The walls are the easy part.”</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Around the hut", path: "Around the hut", height: paceVh(480, SL_HUT), withSlides: true });
      await api.addSection("hotspot", {
        title: "Look closer",
        imageUrl: api.assets.images.hero,
        background: "#f4efe6",
        hotspots: [
          { x: 0.267, y: 0.32, type: "info", title: "The chimney", text: "The stove burns about [six cubic metres] of wood a season — all of it carried or cut by hand." },
          { x: 0.26, y: 0.43, type: "info", title: "The bunk loft", text: "Twelve mattresses under the roof. On stormy nights in [2019], twenty-three people slept here." },
          { x: 0.325, y: 0.53, type: "info", title: "The door", text: "Unlocked year-round. In winter, a stocked emergency room is the only part left open." },
          { x: 0.15, y: 0.36, type: "info", title: "The spruce wall", text: "The trees shelter the hut from the north wind. A [1999] storm took a third of them; the rest were replanted by volunteers." },
          { x: 0.42, y: 0.40, type: "info", title: "Avalanche line", text: "The forest edge is also a boundary: beyond it, slopes are monitored from [December] to [April]." },
          { x: 0.29, y: 0.74, type: "info", title: "Under the meadow", text: "Layers of moraine left by the retreating glacier. The soil is thin; the meadow takes decades to heal from a trodden shortcut." },
        ],
      });
      await api.addSection("text", {
        title: "Who comes here",
        html: "<p>On a single July weekend we met a retired surveyor from [city], two sisters scattering their father’s ashes, a trail runner who stopped for exactly four minutes, and a family carrying a three-year-old the last kilometre on their shoulders.</p>" +
          "<p>All of them signed the book. All of them, at some point, went to sit on the bench.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Leaving", path: "Leaving", height: paceVh(360, SL_LEAVE), withSlides: true });
      await api.addSection("text", {
        title: "What remains",
        html: "<p>Places like this are measured badly by numbers. The hut has twelve beds, one stove and a spring that runs at four degrees. It is also the place where a few thousand people each year stop walking, look back at the valley, and see how far they have come.</p>" +
          "<p>[Keller] will close the shutters on [October 15]. The door, as always, will stay unlocked.</p>" +
          "<p><em>[Reporting by Reporter name. Additional reporting by Name. Edited by Name.]</em></p>" +
          "<p><small>3D models: hut, forest, rocks, mountains and figures from the studio's CC0 model library (Kenney, Quaternius, Poly Haven and others).</small></p>",
        background: "#f4efe6",
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card    – headline, dek, byline; picture = the place at its best (replace it)
     *  2 Why go there  – one paragraph: the place, who keeps it going, why readers should care
     *  3 The way in    – zoomPan: ONE wide picture; the view glides from the whole valley to the place
     *  4 Around the place – mapRoute on a site plan (a replaceable picture): 5 stops draw in as readers scroll
     *  5 Who comes here – one paragraph of people and scenes
     *  6 Closing       – last line; picture = leaving the place (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually → Replace).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "place-story");
      // the aerial still first (the 3D scene is still there), then the article is rebuilt
      var AIR = { position: [28, 58, 105], lookAt: [0, 0, 12] };
      // picture slot "main" (templates/2D-PICTURES.json), else an aerial still of the 3D scene
      var AIRP = await S.pic("main", function () { return S.still(fit2d(AIR), { width: 2400, height: 1500 }); }, "your widest photo: the whole area, with the place in it");
      function at(p, scale, text) { var q = proj2d(AIR, p); return { x: q.x, y: q.y, scale: scale, text: text }; }
      S.clear();
      if (!S.filled) api.setProjectName("[Place name]: a place story");
      await S.title({
        kicker: "[Region] · Feature",
        title: "[The place, in a headline of under 10 words]",
        dek: "[One sentence: what this place is, and why readers should make the trip, even in their heads.]",
        byline: "By [Reporter name] · Photographs by [Photographer] · [Month year]",
      }, "Your best photo of the place.");

      S.text("Why go there",
        "<p>[Name the place and what makes it special, in one sentence.]</p>" +
        "<p>[Who keeps it going, and one detail only someone who has been there would know.]</p>",
        { from: 0 });

      if (AIRP.src) {
        S.block("zoomPan", {
          src: AIRP.src,
          alt: AIRP.alt,
          credit: AIRP.credit,
          caption: "[Replace this picture with your widest photo, then move each step's frame onto its spot.]",
          steps: S.points(AIRP, [
            at([0, 0, -60], 1, "<p>[Where the place is: the valley, the town or the coast around it.]</p>"),
            at([15, 0, 70], 1.8, "<p>[How people get there: the road, the trail, the last stretch.]</p>"),
            at([0, 2, 2], 3, "<p>[The first thing you see when you arrive.]</p>"),
          ]),
        }, "The way in", "<p>[One sentence on how far it is and how long it takes to get there.]</p>");
      }

      // picture slot "map" (templates/2D-PICTURES.json), else the drawn plan
      var MAP = await S.pic("map", function () { return S.drawing(plan2d()); }, "your map or plan of the place");
      S.block("mapRoute", {
        src: MAP.src,
        alt: MAP.alt,
        credit: MAP.json ? MAP.credit : "Map: [Who drew it, or the map source]",
        caption: "[Replace the map with your own, then drag each stop onto it.]",
        points: S.points(MAP, [
          { x: 0.5, y: 0.715, label: "[Start]", text: "<p>[Where the visit starts, e.g. the door of the hut.]</p>" },
          { x: 0.724, y: 0.518, label: "[Stop 1]", text: "<p>[What is here and why it matters, in one or two sentences.]</p>" },
          { x: 0.612, y: 0.847, label: "[Stop 2]", text: "<p>[What is here and why it matters.]</p>" },
          { x: 0.346, y: 0.641, label: "[Stop 3]", text: "<p>[What is here and why it matters.]</p>" },
          { x: 0.234, y: 0.929, label: "[Stop 4]", text: "<p>[The last stop: the view, or the best place to sit.]</p>" },
        ]),
      }, "Around the place", "<p>[One sentence: what keeps the place alive.] Scroll to walk from stop to stop.</p>");

      S.text("Who comes here",
        "<p>[Two or three people you met there, one line each: who they are and why they came.]</p>",
        { from: 2 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of leaving the place, or of it at dusk.");
    },
  });
})();

