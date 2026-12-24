/* templates/wildlife-habitat/template.js — "Where the wolves came back".
 *
 * A river valley: a waterfall at the head of the valley, a river, pine forest on both slopes,
 * willow scrub on the banks, a meadow, a farm at the valley mouth and the highway that cuts it
 * off. The animals the captions name (wolf pack, red deer, black bear, trout, fox, rabbits, an
 * osprey, cattle) sit where they live. A second "diorama" disc holds the food web: the same
 * animal models joined by arrows. Mood: calm-nature with golden light and soft haze.
 * Cinematic shots: top-down-hero, push-past, reveal-orbit, fly-through, crane-down.
 * Fictional but plausible numbers; replace the [bracketed] bits.
 * Plain JavaScript, classic script. Only api.* inside build().
 *
 * SIMPLIFIED (2026-11-21): the animals and the habitat features the captions name are the subject.
 *  Kept  · 4 wolves + "Pack cover" bush (The pack; push-past target2), stag + 2 hinds + meadow
 *          (Red deer), bear + 2 trout + plunge pool + 2 scanned rocks + waterfall between 2
 *          cliffs (Black bear, At the falls, caption 2), fox + 2 rabbits + rabbit cover (Fox and
 *          rabbits), 1 osprey (Down the river 3), river ribbon + 6 bank willows (The river)
 *        · 3 ridges + 6 forest tiles + 6 edge trees ("pine forest … between two ridges")
 *        · farmhouse, pasture + fence, 2 cows, highway + bridge + 1 car (The valley mouth),
 *          planned overpass + label (What is being done), 4 species labels, food-web diorama
 *  Removed · 4 ridges, 3 cliffs, wolf rock, bank rock (no caption) · ~33 river tiles → 13 strips
 *        · 4 forest tiles, 14 single trees, ~9 willows, farm oak
 *        · 3 ravens in the valley (they are in the food web), 2 hinds, 1 trout, 1 rabbit,
 *          2 ospreys, 2 cows, horse, pickup, highway label (the caption names it)
 *        · campsite: 2 tents, 2 hikers, bear box (no shot frames it)
 *        · bloom; food-web dashes 0.9 m → 1.3 m apart
 *  Look  · venice_sunset HDRI as fill/reflections, textured meadow (ground.jpg), dark glossy
 *          water, natural animal tints.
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

  var C = {
    sky: "#dfe3d6",
    haze: "#e3dccb",
    meadow: "#76864f",
    meadowLight: "#93a05e",
    pasture: "#9aa766",
    water: "#3c6266",
    pool: "#357a8a",
    rock: "#a49f94",
    pine: "#6f8f6c",
    road: "#55534e",
    paper: "#f4efe6",
    ink: "#1b1a17",
    red: "#d6452f",
    teal: "#2e8c99",
    ochre: "#c99a2e",
  };

  // Valley runs along Z: the waterfall (river source) at -Z, the farm and road at +Z.
  var RIVER = [[0, -42], [-3, -30], [1, -18], [5, -6], [4, 6], [-1, 18], [-3, 30], [1, 44], [6, 58], [7, 72], [3, 86], [-1, 100], [-3, 114], [-2, 132]];
  var WEB = [0, 0, 300]; // centre of the food-web diorama (out of sight of the valley shots)

  // Pacing helpers (same model as the editor's pacing badges: 230 wpm).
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
    id: "wildlife-habitat",
    title: "Wildlife habitat",
    category: "Environment",
    description:
      "Descend into a river valley where wolves returned: follow the river past each species, see the food web in 3D, then the threats, the fixes and how to visit.",
    thumbnail: "templates/wildlife-habitat/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      function lib(id, o) { return api.addModel("lib:" + id, o); }
      function deg(r) { return (r * 180) / Math.PI; }
      // Camera-facing labels inside a scaled group so text and panel stay apart in depth.
      var LK = 4;
      function label(text, pos, size, maxWidth, o) {
        o = o || {};
        var g = api.addGroup({ name: (o.name || text) + " (pin)", position: pos, scale: [LK, LK, LK] });
        return api.addLabel(text, { name: o.name || text, parent: g, position: [0, 0, 0], face: "camera", size: size / LK, maxWidth: maxWidth / LK, color: o.color || C.ink, background: o.background || C.paper });
      }
      // Heading (deg) that turns a model's +Z front towards a point.
      function face(from, to) { return deg(Math.atan2(to[0] - from[0], to[1] - from[1])); }

      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("Where the wolves came back");
      api.setMood("calm-nature");
      api.setSky(C.sky);
      api.setGrid(false);
      // Low evening sun with the golden-hour sky (Poly Haven "venice_sunset" HDRI) as fill and
      // reflections on the water; soft shadows.
      api.setLighting("golden", { area: 150, center: [0, 0, 10], azimuth: -55, elevation: 26, intensity: 1.0, sunColor: "#ffd9a8", envIntensity: 0.7 });
      api.setEffects([
        { type: "height_fog", params: { color: C.haze, density: 0.012, falloff: 0.12, baseHeight: 0, start: 30, sunGlow: 0.6, sunColor: "#ffe2b8", skyAmount: 0.4 } },
        { type: "depth_fog", params: { color: C.haze, start: 160, end: 700, amount: 0.5 } },
        { type: "grade", params: { exposure: 0.03, contrast: 0.06, saturation: 0.02, temperature: 0.18, tint: 0.01 }, mix: 0.9 },
        { type: "vignette", params: { amount: 0.28, softness: 0.65, color: "#1d2318" } },
      ]);
      api.setSlideStyle({ background: "#f7f4ec", opacity: 93, width: 34, direction: "left-to-center", position: "left", textColor: "#2c3328" });

      // ── Ground ───────────────────────────────────────────────────
      api.log("Laying out the valley floor");
      // Uneven meadow colour (ground.jpg, made for this template) instead of a flat plane.
      // ground.jpg colour with the relief of real grass (Poly Haven grass_ground normal + roughness, CC0)
      api.addGround({ name: "Valley floor", size: [2400, 2400], position: [0, 0, 60], texture: api.texture("grass_ground", { map: api.url("ground.jpg"), mapRepeat: 20, tile: 3 }) });
      // the meadow the deer graze (Red deer) and the farm pasture (The valley mouth)
      api.addPrimitive("circle", { name: "Deer meadow", position: [17, 0.03, 22], rotation: [-90, 0, 0], radius: 13, scale: [1, 1.3, 1], color: C.meadowLight, opacity: 0.55, roughness: 1, geometry: { segments: 40 } });
      api.addPrimitive("circle", { name: "Pasture", position: [20, 0.04, 92], rotation: [-90, 0, 0], radius: 16, scale: [1.2, 0.8, 1], color: C.pasture, opacity: 0.6, roughness: 1, geometry: { segments: 40 } });

      // ── The two ridges, the waterfall and its pool ───────────────
      api.log("Raising the mountains");
      var ranges = [[0, -230, 0.6, 0], [-150, -90, 0.45, 20], [150, -110, 0.45, 200]];
      for (var m = 0; m < ranges.length; m++) {
        var R = ranges[m];
        await lib("mountains", { name: "Ridge " + (m + 1), position: [R[0], 0, R[1]], scale: [R[2], R[2] * 0.62, R[2]], rotation: [0, R[3], 0], tint: "#c2c5bd", castShadow: false });
      }
      // "a [22] m waterfall" (caption 2) between two rock faces
      await lib("cliff-waterfall", { name: "Waterfall cliff", position: [0, 0, -52], rotation: [0, 180, 0], tint: "#8f8a84", receiveShadow: true });
      // the rock faces either side: one photoscanned cliff (Poly Haven coastal_cliff_01, 462k
      // triangles: used once, no shadows) behind the waterfall piece instead of two low-poly blocks
      await lib("coastal-cliff-scan", { name: "Rock faces", position: [0, 0, -61], scale: 1.9, castShadow: false });
      // the plunge pool the bear fishes (Black bear captions): dark, still, reflective
      api.addPrimitive("circle", { name: "Plunge pool", position: [0, 0.28, -43], rotation: [-90, 0, 0], radius: 7.5, scale: [1, 0.8, 1], color: "#2d4f55", metalness: 0.35, roughness: 0.06, geometry: { segments: 48 } });
      // photo-scanned rocks (Poly Haven) at the pool
      await lib("boulder-scan", { name: "Bear boulder", position: [8.6, 0, -44.2], scale: 1.1, rotation: [0, 30, 0] });
      await lib("rock-moss-set", { name: "Mossy rocks at the falls", position: [-8.5, 0, -40], rotation: [0, 70, 0], scale: 0.8 });

      // ── River: one water ribbon (strip per bend + a disc at each joint) ──
      api.log("Running the river");
      for (var r = 0; r < RIVER.length - 1; r++) {
        var a = RIVER[r], b = RIVER[r + 1];
        var dx = b[0] - a[0], dz = b[1] - a[1];
        var len = Math.sqrt(dx * dx + dz * dz);
        api.addPrimitive("box", { name: "River " + (r + 1), position: [(a[0] + b[0]) / 2, 0.06, (a[1] + b[1]) / 2], rotation: [0, deg(Math.atan2(dx, dz)), 0], width: 3.4, height: 0.04, depth: len, color: C.water, roughness: 0.07, metalness: 0.3 });
        if (r > 0) api.addPrimitive("circle", { name: "River bend " + r, position: [a[0], 0.085, a[1]], rotation: [-90, 0, 0], radius: 1.7, color: C.water, roughness: 0.07, metalness: 0.3, geometry: { segments: 16 } });
      }

      // ── Forest on both slopes ("pine forest … between two ridges") ──
      api.log("Planting the forest");
      var groves = [[-44, -32, 0], [-48, 8, 70], [-46, 46, 20], [46, -30, 40], [50, 6, 10], [48, 50, 80]];
      for (var gv = 0; gv < groves.length; gv++) {
        await lib("pine-trees", { name: "Pine forest " + (gv + 1), position: [groves[gv][0], 0, groves[gv][1]], rotation: [0, groves[gv][2], 0], tint: "#8f9c86" });
      }
      // the forest edge the fox hunts, and a few trees by the deer meadow
      var trees = [["pine-tall", -22, -30], ["pine-tall", -26, 6], ["pine-round", -28, 28], ["pine-tall", -18, 40], ["pine-round", 30, 36], ["pine-tall", 26, 60]];
      for (var tr = 0; tr < trees.length; tr++) {
        var T = trees[tr];
        await lib(T[0], { name: "Tree " + (tr + 1), position: [T[1], 0, T[2]], rotation: [0, tr * 47, 0], scale: 0.75 + (tr % 4) * 0.08, tint: "#6f8466" });
      }
      // Willow scrub on the banks ("Willow and alder now shade [60]% of the banks")
      var willowAt = [[1, -1], [3, 1], [5, -1], [7, 1], [9, -1], [11, 1]];
      for (var w = 0; w < willowAt.length; w++) {
        var p = RIVER[willowAt[w][0]];
        await lib("bush-large", { name: "Willow " + (w + 1), position: [p[0] + willowAt[w][1] * 4.2, 0, p[1] + 2], rotation: [0, w * 61, 0], scale: 1 + (w % 3) * 0.25, tint: "#8f9c6e" });
      }
      // "Pack cover": the push-past shot ("The pack") glides past this bush to the wolves
      await lib("bush-large", { name: "Pack cover", position: [-8.2, 0, -7.6], rotation: [0, 20, 0], scale: 0.65, tint: "#8f9c6e" }); // low enough that the pack shows over it

      // ── Animals (the subject) ────────────────────────────────────
      api.log("Bringing the animals back");
      var RIVERVIEW = [4, 2];
      var wolfPos = [[-12, -2], [-13.5, 0.6], [-11, 1.8], [-14.8, -3.6]];
      var wolves = [];
      for (var wf = 0; wf < wolfPos.length; wf++) {
        wolves.push(await lib("wolf", { name: "Wolf " + (wf + 1), position: [wolfPos[wf][0], 0, wolfPos[wf][1]], rotation: [0, face(wolfPos[wf], RIVERVIEW) + (wf - 1.5) * 18, 0], tint: wf === 0 ? "#b9b4aa" : "#9a958b" }));
      }
      var stag = await lib("stag", { name: "Red deer stag", position: [16, 0, 19], rotation: [0, face([16, 19], [4, 10]), 0], tint: "#c9b8a4" });
      var hinds = [[19, 24, -160], [13.5, 26, 150]];
      for (var hd = 0; hd < hinds.length; hd++) {
        await lib("deer", { name: "Red deer hind " + (hd + 1), position: [hinds[hd][0], 0, hinds[hd][1]], rotation: [0, hinds[hd][2], 0], tint: "#c9b8a4" });
      }
      var bear = await lib("bear", { name: "Black bear", position: [5.2, 0, -41.2], rotation: [0, face([5.2, -41.2], [0, -43]), 0] });
      var fishes = [[1.6, 1.1, -42.2, -35, 80], [-1.8, 0.8, -40.5, -25, -70]];
      for (var fs = 0; fs < fishes.length; fs++) {
        var FS = fishes[fs];
        await lib("fish", { name: "Trout " + (fs + 1), position: [FS[0], FS[1], FS[2]], rotation: [FS[3], FS[4], 0], tint: "#b9aa96" });
      }
      var fox = await lib("fox", { name: "Red fox", position: [-13, 0, 33.5], rotation: [0, face([-13, 33.5], [-8, 37.5]), 0], tint: "#d9c6b2" });
      var rabbits = [[-8, 37.5, 200], [-9.2, 39.6, 120]];
      for (var rb = 0; rb < rabbits.length; rb++) {
        await lib("rabbit", { name: "Rabbit " + (rb + 1), position: [rabbits[rb][0], 0, rabbits[rb][1]], rotation: [0, rabbits[rb][2], 0], tint: "#c9bcae" });
      }
      await lib("bush-large", { name: "Rabbit cover", position: [-11.6, 0, 40.6], scale: 1.1, tint: "#8f9c6e" });
      // "Ospreys follow the fish" (Down the river 3)
      await lib("bird", { name: "Osprey", position: [6.5, 11, 12], rotation: [0, 35, 0], scale: 1.6, tint: "#6b5a48" });

      // ── Valley mouth: pasture, farm and the highway ──────────────
      api.log("Building the farm edge and the road");
      await lib("cottage", { name: "Farmhouse", position: [30, 0, 100], rotation: [0, -110, 0], tint: "#e2d8ca" });
      var cows = [[14, 88, 30], [18, 92, -60]];
      for (var cw = 0; cw < cows.length; cw++) {
        await lib("cow", { name: "Cow " + (cw + 1), position: [cows[cw][0], 0, cows[cw][1]], rotation: [0, cows[cw][2], 0] });
      }
      // Pasture fence (simple posts + rails)
      var fence = [[4, 78], [36, 78], [36, 106], [4, 106], [4, 78]];
      for (var fc = 0; fc < fence.length - 1; fc++) {
        var A = fence[fc], B = fence[fc + 1];
        var fx = B[0] - A[0], fz = B[1] - A[1], fl2 = Math.sqrt(fx * fx + fz * fz);
        api.addPrimitive("box", { name: "Fence rail " + (fc + 1), position: [(A[0] + B[0]) / 2, 0.9, (A[1] + B[1]) / 2], rotation: [0, deg(Math.atan2(fx, fz)), 0], width: 0.08, height: 0.08, depth: fl2, color: "#6e5d4c" });
        api.addPrimitive("box", { name: "Fence rail low " + (fc + 1), position: [(A[0] + B[0]) / 2, 0.5, (A[1] + B[1]) / 2], rotation: [0, deg(Math.atan2(fx, fz)), 0], width: 0.08, height: 0.08, depth: fl2, color: "#6e5d4c" });
      }
      // Highway [E45] ("the deadliest line on the map")
      api.addPrimitive("box", { name: "Highway", position: [0, 0.05, 122], width: 700, height: 0.1, depth: 8, color: C.road, roughness: 0.9 });
      api.addPrimitive("box", { name: "Highway centre line", position: [0, 0.11, 122], width: 700, height: 0.02, depth: 0.18, color: "#d9d2b8", flat: true });
      api.addPrimitive("box", { name: "Road bridge", position: [-2.6, 0.7, 122], width: 12, height: 0.5, depth: 9, color: "#b5b2aa", roughness: 0.9 });
      await lib("car-sedan", { name: "Car", position: [-24, 0.1, 120.2], rotation: [0, 90, 0], tint: "#c9ccce" });
      // Planned overpass (ghost): "A wildlife bridge … funded for [2027]" (What is being done)
      api.addPrimitive("box", { name: "Planned overpass (ghost)", position: [-46, 3.2, 122], width: 26, height: 0.8, depth: 18, color: "#6f9a5c", opacity: 0.45 });
      label("Planned wildlife bridge · [2027]", [-46, 8, 122], 1.1, 10, { name: "Label overpass", color: C.paper, background: C.teal });

      // Species labels in the valley
      label("Grey wolf · [Ridge] pack", [-15.6, 1.8, -4.6], 0.22, 2.2, { name: "Label wolves" });
      label("Red deer", [17.5, 3.1, 23], 0.36, 2.4, { name: "Label deer" });
      label("Black bear", [5.0, 1.75, -41.6], 0.22, 1.8, { name: "Label bear" });
      label("Red fox + rabbits", [-12.2, 1.3, 34.2], 0.18, 2, { name: "Label fox" });

      // ── Food web diorama ─────────────────────────────────────────
      api.log("Drawing the food web");
      var disc = api.addPrimitive("circle", { name: "Food web board", position: [WEB[0], 0.06, WEB[2]], rotation: [-90, 0, 0], radius: 13, color: "#efe7d4", roughness: 1, geometry: { segments: 64 } });
      api.addPrimitive("ring", { name: "Food web rim", position: [WEB[0], 0.08, WEB[2]], rotation: [-90, 0, 0], radiusInner: 12.6, radiusOuter: 13, color: C.ochre, flat: true });
      function W(x, z) { return [WEB[0] + x, WEB[2] + z]; }
      var nodes = {
        plants: { at: [-3, 8], label: "Willows + grasses" },
        insects: { at: [8, 8], label: "River insects" },
        rabbit: { at: [-9, 1], label: "Rabbit", model: "rabbit", s: 2.6 },
        deer: { at: [-1.5, 1], label: "Red deer", model: "deer", s: 1 },
        fish: { at: [8, 1], label: "Trout", model: "fish", s: 3 },
        fox: { at: [-9, -6], label: "Fox", model: "fox", s: 1.8 },
        wolf: { at: [-1.5, -6.5], label: "Wolf", model: "wolf", s: 1.5 },
        bear: { at: [7.5, -6.5], label: "Bear", model: "bear", s: 1 },
        raven: { at: [2.5, -10.5], label: "Raven (scavenger)", model: "bird", s: 2.4 },
      };
      var keys = Object.keys(nodes);
      for (var k = 0; k < keys.length; k++) {
        var N = nodes[keys[k]], P = W(N.at[0], N.at[1]);
        if (N.model) await lib(N.model, { name: "Web: " + N.label, position: [P[0], 0.06, P[1]], rotation: [0, 0, 0], scale: N.s, tint: N.model === "bird" ? "#3a3a40" : undefined });
        label(N.label, [P[0], keys[k] === "plants" || keys[k] === "insects" ? 2.6 : 3.4, P[1]], 0.6, 5, { name: "Web label " + N.label, background: "#fbf8f1" });
      }
      await lib("bush-large", { name: "Web: willow", position: [W(-4.5, 8)[0], 0.06, W(-4.5, 8)[1]], tint: "#a9b97a" });
      await lib("bush-large", { name: "Web: grass", position: [W(-1.5, 8.5)[0], 0.06, W(-1.5, 8.5)[1]], scale: 0.7, tint: "#b9c27a" });
      api.addPrimitive("icosahedron", { name: "Web: insects", position: [W(8, 8)[0], 0.5, W(8, 8)[1]], radius: 0.45, color: C.ochre, flat: false });
      function arrow(fromKey, toKey, color, dashed) {
        var a0 = W(nodes[fromKey].at[0], nodes[fromKey].at[1]), b0 = W(nodes[toKey].at[0], nodes[toKey].at[1]);
        var ax = b0[0] - a0[0], az = b0[1] - a0[1], L = Math.sqrt(ax * ax + az * az);
        var g = api.addGroup({ name: "Arrow " + fromKey + " → " + toKey, position: [a0[0], 0.25, a0[1]], rotation: [0, deg(Math.atan2(ax, az)), 0] });
        var s0 = 1.6, s1 = L - 1.9;
        if (dashed) {
          for (var d = s0; d < s1 - 0.6; d += 1.3) api.addPrimitive("box", { parent: g, position: [0, 0, d + 0.35], width: 0.14, height: 0.08, depth: 0.7, color: color, flat: true });
        } else {
          api.addPrimitive("box", { parent: g, position: [0, 0, (s0 + s1) / 2], width: 0.14, height: 0.08, depth: s1 - s0, color: color, flat: true });
        }
        api.addPrimitive("cone", { parent: g, position: [0, 0, s1 + 0.35], rotation: [90, 0, 0], radiusBottom: 0.32, radiusTop: 0, height: 0.7, color: color, flat: true });
      }
      arrow("plants", "rabbit", C.teal);
      arrow("plants", "deer", C.teal);
      arrow("insects", "fish", C.teal);
      arrow("rabbit", "fox", C.red);
      arrow("deer", "wolf", C.red);
      arrow("fish", "bear", C.red);
      arrow("deer", "bear", C.red, true);
      arrow("wolf", "raven", C.ochre, true);
      arrow("wolf", "deer", "#7a6a55", true); // fear: wolves move the deer (drawn back down the chain)
      label("Arrows: energy flows from food to feeder", [WEB[0], 0.9, WEB[2] + 12], 0.5, 7, { name: "Web key", background: "#fbf8f1" });

      // ── Camera: the main descent ─────────────────────────────────
      api.log("Plotting the camera moves");
      api.addCameraPath("Into the valley", {
        type: "keyframes",
        keys: [
          { position: [34, 62, 150], lookAt: [0, 0, -14], frame: 0 },
          { position: [12, 24, -4], lookAt: [0, 3, -46], frame: 110 },
          { position: [8.4, 1.6, -37.4], lookAt: [3.8, 1.1, -42.8], frame: 185 },
          { position: [-8.4, 1.25, 3.2], lookAt: [-12.9, 0.45, -1], frame: 265 },
          { position: [9.5, 1.9, 29], lookAt: [16.8, 1, 22.5], frame: 345 },
          { position: [-7.6, 1.05, 41.6], lookAt: [-10.4, 0.3, 36.2], frame: 425 },
          { position: [-36, 80, 150], lookAt: [0, 0, 0], frame: 599 },
        ],
        frames: 600,
        ease: "inOut",
      });
      var SL_MAIN = fillSlides([
        { frame: 6, duration: 70, html: "<h2>The [Silverbrook] valley</h2><p>[38] km² of pine forest, meadow and river between two ridges. For [90] years it had no wolves.</p>" },
        { frame: 94, duration: 60, dock: "right", html: "<p>The river starts at a <strong>[22] m</strong> waterfall and runs [14] km to the farms at the valley mouth. Follow it down.</p>" },
        { frame: 172, duration: 66, dock: "left", html: "<h2>Black bear</h2><p>In late summer bears fish the plunge pool for trout. Rangers count <strong>[11]</strong> bears in the valley, up from [6] in [2012].</p>" },
        { frame: 252, duration: 66, dock: "right", html: "<h2>The pack</h2><p>Wolves crossed back over the ridge in <strong>[2014]</strong>. The [Ridge] pack now has <strong>[7]</strong> animals and a territory of about [240] km².</p>" },
        { frame: 332, duration: 66, dock: "left", html: "<h2>Red deer</h2><p>[420] red deer graze the valley. They no longer linger on the open riverbank, and the willows they once ate bare have grown back.</p>" },
        { frame: 412, duration: 66, dock: "right", html: "<h2>Fox and rabbits</h2><p>Foxes avoid wolf ground and hunt the forest edge, where rabbit numbers swing with the grass: [3] to [12] per hectare.</p>" },
        { frame: 492, duration: 100, html: "<p>One predator, one river, dozens of knock-on effects. Scroll on to see <strong>who eats whom</strong>.</p>" },
      ], 600);
      api.addSlides("Into the valley", SL_MAIN);

      // Food web: bird's eye to a low hero angle on the diorama
      api.addShot("Who eats whom", "top-down-hero", { target: disc, frames: 330, distance: 21, angle: 0, endElevation: 42 });
      var SL_WEB = fillSlides([
        { frame: 6, duration: 60, html: "<h2>The food web</h2><p>Arrows run from food to feeder. Plants at the bottom, plant-eaters in the middle, predators at the top.</p>" },
        { frame: 110, duration: 60, dock: "right", html: "<p><strong>Red arrows</strong> are hunting. A wolf pack kills about [one deer a week] in winter; bears take trout and, in spring, deer calves.</p>" },
        { frame: 220, duration: 100, dock: "left", html: "<p>The <strong>dashed</strong> lines matter most: ravens feed on wolf kills, and fear of wolves keeps deer moving, which lets the willows recover.</p>" },
      ], 330);
      api.addSlides("Who eats whom", SL_WEB);

      // The pack: glide past the bank scrub to the wolves
      api.addShot("The pack", "push-past", { target: wolves[0], target2: "Pack cover", frames: 280, height: 1.5, distance: 3.4 });
      var SL_PACK = fillSlides([
        { frame: 6, duration: 80, dock: "right", html: "<h2>Grey wolf</h2><p>Packs are families: a breeding pair and their young of [one to three] years. Most hunting happens at dawn and dusk.</p>" },
        { frame: 150, duration: 120, dock: "right", html: "<p>[3] radio collars show the pack travels <strong>[25] km</strong> on an average night, and rarely within [1] km of a house.</p>" },
      ], 280);
      api.addSlides("The pack", SL_PACK);

      // The falls: low, wide sweep up to the bear with the waterfall behind
      api.addShot("At the falls", "reveal-orbit", { target: { center: [5.2, 1, -41.2], radius: 1.6 }, frames: 320, distance: 5.5, height: 0.9, angle: 20, sweep: 90, direction: "left" });
      var SL_FALLS = fillSlides([
        { frame: 6, duration: 80, dock: "left", html: "<h2>Black bear</h2><p>Bears are omnivores: [80]% of their diet is plants, berries and insects. Fish runs are a short, rich feast.</p>" },
        { frame: 160, duration: 140, dock: "left", html: "<p>Cooler water below the falls holds the valley's best trout. Anglers are asked to stay away from the pool from [July] to [September].</p>" },
      ], 320);
      api.addSlides("At the falls", SL_FALLS);

      // Down the river: a low flight along the water
      var flight = [];
      [[0, -34], [3, -12], [4, 4], [-1, 20], [-2, 34], [3, 52], [7, 70], [4, 84]].forEach(function (q, i) { flight.push([q[0] + (i % 2 ? 1.5 : -1.5), 3.2 + Math.sin(i) * 0.8, q[1]]); });
      api.addShot("Down the river", "fly-through", { points: flight, frames: 420, focus: false });
      var SL_RIVER = fillSlides([
        { frame: 6, duration: 90, html: "<h2>The river</h2><p>Willow and alder now shade <strong>[60]%</strong> of the banks, up from [15]% in [2010]. Shade keeps the water cool for trout.</p>" },
        { frame: 150, duration: 90, dock: "right", html: "<p>Beavers returned to the side channels in [2019]; their dams slow floods and make pools for young fish.</p>" },
        { frame: 290, duration: 120, dock: "left", html: "<p>Ospreys follow the fish. [4] pairs nest along this stretch.</p>" },
      ], 420);
      api.addSlides("Down the river", SL_RIVER);

      // Threats: crane down from above the valley mouth to the farm and the road
      api.addShot("The valley mouth", "crane-down", { target: [12, 1, 108], frames: 300, distance: 38, height: 30, angle: 205 });
      var SL_EDGE = fillSlides([
        { frame: 6, duration: 80, dock: "right", html: "<h2>Where wild meets farmed</h2><p>The valley ends in pasture. In [2024] wolves killed <strong>[17]</strong> sheep and [2] calves here; farmers were compensated for [14].</p>" },
        { frame: 150, duration: 140, dock: "right", html: "<p>Highway [E45] is the deadliest line on the map: <strong>[63]</strong> deer, [2] wolves and [1] bear were hit in [2024].</p>" },
      ], 300);
      api.addSlides("The valley mouth", SL_EDGE);

      // ── Article ──────────────────────────────────────────────────
      api.log("Writing the article");
      await api.setTitleCard({
        kicker: "Environment · [Region]",
        title: "Where the wolves came back",
        dek: "Ten years after a wolf pack returned to the [Silverbrook] valley, the deer, the willows, the river and even the trout have changed. Follow the river down to see how.",
        byline: "By [Reporter name] · Graphics: [Graphics editor] · [Date]",
        background: "#eef0e6",
      });

      await api.addSection("text", {
        title: "A valley that was missing something",
        background: "#f6f4ec",
        html:
          "<p>The last wolf in the [Silverbrook] valley was shot in [1924]. For the next nine decades the valley looked healthy from a distance: green slopes, a clear river, plenty of deer.</p>" +
          "<p>Up close, ecologists saw a problem. Deer stood on the riverbanks all day and ate every willow shoot. Without shade the water warmed, the banks crumbled and the trout thinned out.</p>" +
          "<p>Then, in the winter of [2014], tracks crossed the ridge from the north. This is the story of what one returning predator set in motion.</p>",
      });

      await api.addSection("3d", { title: "Into the valley", path: "Into the valley", height: paceVh(600, SL_MAIN, 640), withSlides: true });

      await api.addChapter({ number: 1, title: "The ecosystem", subtitle: "Who eats whom, and who is afraid of whom", background: "#2f3a2c" });
      await api.addSection("text", {
        title: "A chain of effects",
        background: "#f6f4ec",
        html:
          "<p>Ecologists call it a <strong>trophic cascade</strong>: a change at the top of the food web that ripples down to the plants. Wolves eat some deer, but their bigger effect is on <em>where</em> deer feed and for how long.</p>" +
          "<p>The diorama below lays the valley's main species out by level. It is simplified: the real web includes hundreds of plants, insects and small mammals.</p>",
      });
      await api.addSection("3d", { title: "Who eats whom", path: "Who eats whom", height: paceVh(330, SL_WEB, 360), withSlides: true });

      await api.addChapter({ number: 2, title: "The species", subtitle: "Six neighbours along one river", background: "#2f3a2c" });
      await api.addSection("3d", { title: "The pack", path: "The pack", height: paceVh(280, SL_PACK, 320), withSlides: true });
      await api.addStats({
        title: "The valley by the numbers ([2025] survey)",
        background: "#f6f4ec",
        items: [
          { value: 7, label: "wolves in the [Ridge] pack" },
          { value: 420, label: "red deer, down from [610] in 2014" },
          { value: 11, label: "black bears" },
          { value: 60, suffix: "%", label: "of riverbank shaded again", display: "ring" },
        ],
      });
      await api.addSection("3d", { title: "At the falls", path: "At the falls", height: paceVh(320, SL_FALLS, 340), withSlides: true });
      await api.addSection("3d", { title: "Down the river", path: "Down the river", height: paceVh(420, SL_RIVER, 440), withSlides: true });
      await api.addSection("text", {
        title: "Field notes",
        background: "#f6f4ec",
        html:
          "<p><strong>Grey wolf.</strong> Family packs of [4–9]; one pack holds the whole upper valley. Mostly deer, some beaver and hare.</p>" +
          "<p><strong>Red deer.</strong> Herds of hinds and calves; stags join them for the autumn rut in [late September], when the roaring carries for kilometres.</p>" +
          "<p><strong>Black bear.</strong> Solitary, active April to [November]. Dens in hollow trees and rock crevices on the north slope.</p>" +
          "<p><strong>Trout.</strong> Native [brown] trout spawn in the gravel below the falls in autumn. Densities have roughly [doubled] since 2012.</p>" +
          "<p><strong>Red fox and rabbit.</strong> Foxes shifted to the forest edge after the wolves returned; rabbits do best where the willow scrub gives cover.</p>" +
          "<p><strong>Raven and osprey.</strong> Ravens find a wolf kill within hours. Ospreys fish the open stretches downstream.</p>",
      });

      await api.addChapter({ number: 3, title: "Threats", subtitle: "Roads, fences and a warming river", background: "#3a2f2a" });
      await api.addSection("3d", { title: "The valley mouth", path: "The valley mouth", height: paceVh(300, SL_EDGE, 340), withSlides: true });
      await api.addSection("text", {
        title: "What could undo it",
        background: "#f6f4ec",
        html:
          "<p><strong>Traffic.</strong> The highway cuts the valley off from the lowland forest. Collisions are the main known cause of death for deer and young wolves.</p>" +
          "<p><strong>Conflict with livestock.</strong> Losses are small but concentrated on a few farms, and each one hardens opinion. [2] wolves were shot illegally in [2023].</p>" +
          "<p><strong>Heat and drought.</strong> Summer water temperature at the falls has risen [1.4] °C since [1995]. Above [20] °C trout stop feeding.</p>" +
          "<p><strong>Crowds.</strong> Visits doubled to [180,000] a year after the wolves made the news. Off-trail walkers push deer back onto the riverbanks.</p>",
      });

      await api.addSection("text", {
        title: "What is being done",
        background: "#eef0e6",
        html:
          "<p><strong>A wildlife bridge.</strong> A [50]-metre green overpass over Highway [E45] is funded for [2027], with fencing that funnels animals towards it.</p>" +
          "<p><strong>Guarding the herds.</strong> [12] farms now use guardian dogs and electric night pens, paid for [70]% by the regional fund. Losses on those farms fell by [80]%.</p>" +
          "<p><strong>Shading the river.</strong> Volunteers planted [8,000] willows on the lower banks; a [3] km stretch is closed to cattle.</p>" +
          "<p><strong>Counting.</strong> [40] trail cameras and yearly DNA surveys of scat track the pack without collars where possible.</p>",
      });
      await api.addStats({
        title: "Progress so far",
        background: "#eef0e6",
        items: [
          { value: 8000, label: "willows planted since [2018]", locale: "en" },
          { value: 80, suffix: "%", label: "fewer losses on guarded farms", display: "ring" },
          { value: 40, label: "trail cameras", display: "bar", max: 50 },
        ],
      });

      await api.addChapter({ number: 4, title: "How to visit", subtitle: "See the valley without changing it", background: "#2f3a2c" });
      await api.addSection("text", {
        title: "Visiting responsibly",
        background: "#f6f4ec",
        html:
          "<p><strong>Keep your distance.</strong> At least [100] m from wolves and bears, [25] m from deer. Use binoculars; if an animal changes what it is doing, you are too close.</p>" +
          "<p><strong>Stay on the marked trails</strong> between [dusk and dawn], when most animals move. Dogs on a lead, always.</p>" +
          "<p><strong>Store food in the bear boxes</strong> at the [Silverbrook] campsite and pack out every scrap. A fed bear is a bear that will be shot.</p>" +
          "<p><strong>Do not share den or kill locations</strong> on social media, and never use calls or bait to attract animals.</p>" +
          "<p><strong>Report sightings</strong> of injured animals or wolves near houses to the ranger station: [phone number].</p>",
      });

      await api.addSection("text", {
        title: "Sources and credits",
        background: "#ecebe4",
        html:
          "<p><strong>Note:</strong> this is a template. The valley, species counts and figures are illustrative; replace them with your own reporting.</p>" +
          "<p>Wildlife counts: [Regional Wildlife Agency] annual survey, [2025]; wolf movements: [University] collar study, [2019–2024]. Riverbank shade and water temperature: [River Trust] monitoring. Livestock losses and compensation: [Agriculture Department]. Road deaths: [Highway Authority] collision records. Background: research on trophic cascades after wolf reintroduction in Yellowstone National Park.</p>" +
          "<p>3D scene: a simplified, compressed model of the valley; animals and trees are shown at real size. 3D models: Quaternius, Kenney, CreativeTrio, James Ray Cock and Poly Haven (CC0); “Black bear” by Poly by Google (CC-BY 3.0, via Poly Pizza). Graphics by [Name]; editing by [Name].</p>",
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections (+ the sources box the design keeps after the closing), each with [bracketed]
     * instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture = the animal or its habitat (replace it)
     *  2 The story      – one paragraph: which animal, where, what changed
     *  3 Who lives where – hotspots: ONE wide picture of the habitat, a numbered dot per species (≤5)
     *  4 By the numbers – counter: up to four counts (EXAMPLE numbers, marked)
     *  5 The threats    – what could undo it, one line per threat
     *  6 Closing        – last line; picture = the habitat (replace it)
     *  · Sources and credits (after the closing)
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "wildlife-habitat");
      // the aerial still first (the 3D scene is still there), then the article is rebuilt
      var AIR = { position: [26, 40, 70], lookAt: [0, 0, -4] };
      // picture slot "main" (templates/2D-PICTURES.json), else an aerial still of the 3D scene
      var air = false;
      var PIC = await S.pic("main", async function () { var s = await S.still(fit2d(AIR), { width: 2400, height: 1500 }); air = !!s; return s; }, "your photo or map of the habitat");
      S.clear();
      if (!S.filled) api.setProjectName("[Animal] in [Place]: a habitat story");
      await S.title({
        kicker: "Environment · [Region]",
        title: "[What happened to the animal or its home, in under 10 words]",
        dek: "[One sentence: which animal, which place, and what changed.]",
        byline: "By [Reporter name] · Graphics: [Graphics editor] · [Date]",
      }, "Your best photo of the animal, or of the place where it lives.");

      S.text("The story",
        "<p>[Name the animal and the place, and say what changed, in one sentence.]</p>" +
        "<p>[Why it matters to people who live nearby, in one or two sentences.]</p>",
        { from: 0 });

      var spots = [
        [[5.2, 1, -41.2], "[Species 1, e.g. black bear]"],
        [[-15.6, 0.5, -4.6], "[Species 2, e.g. the wolf pack]"],
        [[16, 1, 21], "[Species 3, e.g. red deer]"],
        [[-11, 0.3, 35], "[Species 4, e.g. fox and rabbits]"],
      ];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.credit,
        caption: "[Replace this picture with your own photo or map, then drag each dot to where that animal lives.]",
        spots: S.spots(PIC, spots.map(function (p, k) {
          var q = air ? proj2d(AIR, p[0]) : { x: 0.2 + k * 0.2, y: 0.5 };
          return { x: q.x, y: q.y, title: p[1], text: "[Where it lives in the valley, what it eats, and how its life changed, in one or two sentences.]" };
        })),
      }, "Who lives where", "<p>[One sentence on what the picture shows.] Tap or click a number to meet each animal.</p>");

      S.block("counter", {
        source: "[Source, e.g. the regional wildlife agency's yearly survey]",
        caption: "[Example numbers: replace them with yours.]",
        items: [
          { value: 7, label: "[What this number counts, e.g. wolves in the pack]" },
          { value: 420, label: "[e.g. red deer, down from 610 ten years ago]" },
          { value: 60, suffix: "%", label: "[e.g. of the riverbank shaded again]" },
        ],
      }, "By the numbers", "");

      S.text("What could undo it",
        "<p><strong>[Threat 1, e.g. traffic]:</strong> [what it does, in one sentence]</p>" +
        "<p><strong>[Threat 2]:</strong> [what it does]</p>" +
        "<p><strong>[What is being done]:</strong> [one sentence]</p>",
        { from: 3 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the habitat, wide.");
      tail2d(S, ctx, "<p>[Where every number comes from: the survey, the agency and the year.]</p><p>[Credits: photos, graphics, editing.]</p>");
    },
  });
})();

