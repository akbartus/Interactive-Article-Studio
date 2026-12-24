/* templates/visual-investigation/template.js — "Visual investigation".
 *
 * A sober reconstruction of a fictional near-miss between a delivery truck and a cyclist at a
 * city intersection. The measured street plan, routes, witness rings and camera sightline cones
 * are diagram primitives; the truck, the cyclist, witnesses, the signal and the frontages round
 * the junction are shared-library models. The truck and the cyclist also appear as translucent
 * "ghost" copies at earlier timestamps. One keyframed camera path walks the reader through a
 * timestamped timeline; a second orbit explains the evidence. The article closes with
 * "What we know", "What remains unclear" and "How we did this".
 * Plain JavaScript, classic script, api.* only.
 *
 * SIMPLIFIED (2026-11-21): the street, the vehicles and the cameras of the incident are the subject.
 *  Kept  · measured street plan: asphalt, sidewalks, centre/lane lines, bike lanes + conflict
 *          dashes, stop lines, the four crosswalks ("clear the crosswalk", "stops in the crosswalk")
 *        · the eastbound signal (red → green captions), truck ×3 (14:01:48 ghost, 14:02:11,
 *          14:02:16 ghost) + indicator, cyclist ×4, the two pedestrians (14:02:07), routes,
 *          closest-approach ring + 0.5 m gap
 *        · witnesses A (café terrace + 1 parasol), B (bus stop bench + shelter), C (car) with
 *          rings and sightlines; cameras 1–3 with view cones, camera 2 pole
 *        · 13 frontages round the junction incl. the corner store (Camera 1) and the café
 *        · labels: 2 street names, closest approach, witnesses A/B/C, cameras 1/2
 *  Removed · 3 signals, 10 street lamps, 11 street trees (no caption)
 *        · 11 far frontages + skyscraper, 28 back-row buildings, 1 parasol
 *        · 4 background vehicles (taxi, van, 2 cars: not part of the incident)
 *        · 59 route dots → 7 painted line pieces; lane dashes beyond ±52 m; the remaining
 *          dashes and zebra bars (~76 boxes) → 8 textured strips (stripes-v/-h.jpg)
 *        · 5 floating time tags on the ghost copies (captions carry the times)
 *  Look  · kloofendal HDRI fill/reflections, worn-asphalt texture (ground.jpg), muted tints.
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


  // The box the article design keeps after the closing ("How we did this"): instructions instead of the sample
  function tail2d(S, ctx, html) {
    if (S.filled) return;
    var secs = ctx.sections || [], c = -1;
    for (var i = 0; i < secs.length; i++) if (secs[i] && secs[i].iasClosing) c = i;
    for (var j = c + 1; c >= 0 && j < secs.length; j++) {
      var s = secs[j];
      if (s && s.type === "article" && !s.layout) { s.content = IAS.sanitizeHTML ? IAS.sanitizeHTML(html) : html; return; }
    }
  }

  // Palette
  var INK = "#1b1a17", PAPER = "#f4efe6", CARD = "#fbf8f2", RED = "#d6452f", TEAL = "#2e8c99", OCHRE = "#c99a2e";
  var ASPHALT = "#45484b", SIDEWALK = "#b8b2a6", PAINT = "#ece8de", LANE_GREEN = "#5f8a6b";

  var D2R = Math.PI / 180;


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
    id: "visual-investigation",
    title: "Visual investigation",
    category: "Investigation",
    description: "Reconstruct an incident second by second: a top-down map of the scene, a timestamped camera walk-through, witness positions and CCTV sightlines, then what we know, what is unclear and how we did it.",
    thumbnail: "templates/visual-investigation/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 25,
    landing: "publish",

    build: async function (api) {
      api.setProjectName("Seven seconds at Harlow and Mercer");
      api.setSky("#dcdedd");
      api.setGrid(false);
      api.setEffects([
        { type: "depth_fog", params: { color: "#dcdedd", start: 55, end: 150, amount: 0.85 } },
        { type: "grade", params: { saturation: -0.22, contrast: 0.08, temperature: -0.06, exposure: 0.05 } },
        { type: "vignette", params: { amount: 0.3, softness: 0.6 } },
        { type: "fxaa" },
      ]);
      api.setSlideStyle({ background: CARD, opacity: 95, width: 34, direction: "left-to-center", position: "left", textColor: INK });

      // ── helpers ──────────────────────────────────────────────────
      function box(name, x0, x1, y0, y1, z0, z1, color, extra) {
        var o = {
          name: name,
          position: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
          width: Math.abs(x1 - x0), height: Math.abs(y1 - y0), depth: Math.abs(z1 - z0),
          color: color, roughness: 0.95,
        };
        if (extra) for (var k in extra) o[k] = extra[k];
        if (o.flat) delete o.roughness; // the unlit shader has no roughness
        return api.addPrimitive("box", o);
      }
      // Ground paint: a very thin box lying on the road.
      function paint(name, x0, x1, z0, z1, color, y) {
        return box(name, x0, x1, y || 0.01, (y || 0.01) + 0.02, z0, z1, color, { flat: true });
      }
      // Rotate a local offset (lx forward, lz right) by a yaw in degrees (A-Frame Y rotation).
      function rot(lx, lz, yaw) {
        var c = Math.cos(yaw * D2R), s = Math.sin(yaw * D2R);
        return [lx * c + lz * s, -lx * s + lz * c];
      }
      // Euler rotation [pitch, yaw, 0] that points local +Z along a direction.
      function aimZ(d) {
        var h = Math.sqrt(d[0] * d[0] + d[2] * d[2]);
        return [Math.atan2(-d[1], h) / D2R, Math.atan2(d[0], d[2]) / D2R, 0];
      }
      // A thin straight line between two points (sightline / measurement).
      function line(name, a, b, color, width, opacity) {
        var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        var len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        return api.addPrimitive("box", {
          name: name, position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
          rotation: aimZ(d), width: width || 0.06, height: width || 0.06, depth: len,
          color: color, opacity: opacity == null ? 0.8 : opacity, flat: true,
        });
      }
      // A camera's field of view: translucent cone, apex at the lens, opening toward the target.
      function viewCone(name, from, to, length, radius, color) {
        var d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        var L = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        var u = [d[0] / L, d[1] / L, d[2] / L];
        var h = Math.sqrt(u[0] * u[0] + u[2] * u[2]);
        // cone apex is local +Y: rotate so local -Y points along u (Euler order YXZ)
        var pitch = Math.atan2(-h, -u[1]) / D2R, yaw = Math.atan2(u[0], u[2]) / D2R;
        api.addPrimitive("cone", {
          name: name + " field of view",
          position: [from[0] + u[0] * length / 2, from[1] + u[1] * length / 2, from[2] + u[2] * length / 2],
          rotation: [pitch, yaw, 0], radiusTop: 0, radiusBottom: radius, height: length,
          color: color, opacity: 0.16, flat: true,
        });
        // the device itself
        api.addPrimitive("box", { name: name, position: from, rotation: aimZ(d), width: 0.35, height: 0.3, depth: 0.6, color: INK, roughness: 0.4 });
        line(name + " axis", from, [from[0] + u[0] * length, from[1] + u[1] * length, from[2] + u[2] * length], color, 0.05, 0.55);
      }
      // Box truck (library model) centred at x,z; yaw 0 = facing +X (the model faces +Z).
      async function truck(name, x, z, yaw, opacity) {
        var o = { name: name, position: [x, 0, z], rotation: [0, yaw + 90, 0] };
        if (opacity != null && opacity < 1) { o.opacity = opacity; o.castShadow = false; }
        return api.addModel("lib:delivery-truck", o);
      }
      // Bicycle + rider (library models) centred at x,z; yaw 0 = riding toward +X.
      async function cyclist(name, x, z, yaw, opacity) {
        var ob = { name: name + " bicycle", position: [x, 0, z], rotation: [0, yaw, 0] };
        var orr = { name: name + " rider", position: [x - 0.08 * Math.cos(yaw * D2R), 0.12, z + 0.08 * Math.sin(yaw * D2R)], rotation: [0, yaw + 90, 0] };
        if (opacity != null && opacity < 1) { ob.opacity = orr.opacity = opacity; ob.castShadow = orr.castShadow = false; }
        await api.addModel("lib:bicycle", ob);
        await api.addModel("lib:person-man", orr);
      }
      // Standing person (library model), facing yaw (0 = +Z).
      async function person(name, x, z, kind, yaw, opacity) {
        var onKerb = Math.abs(z) > 7 && Math.abs(x) > 5; // sidewalks are 15 cm up
        var o = { name: name, position: [x, onKerb ? 0.15 : 0, z], rotation: [0, yaw || 0, 0] };
        if (opacity != null && opacity < 1) { o.opacity = opacity; o.castShadow = false; }
        return api.addModel("lib:" + kind, o);
      }
      // Witness marker: a teal ring on the ground around a person.
      function ringAt(name, x, z, y, color) {
        api.addPrimitive("ring", { name: name, position: [x, y || 0.17, z], rotation: [-90, 0, 0], radiusInner: 0.55, radiusOuter: 0.68, color: color || TEAL, flat: true });
      }
      function tag(text, pos, opts) {
        opts = opts || {};
        var o = { position: pos, size: opts.size || 0.7, maxWidth: opts.maxWidth || 6, color: opts.color || INK, background: opts.background || CARD, name: opts.name };
        if (opts.flatOnGround) o.rotation = opts.rotation; else o.face = "camera-full";
        api.addLabel(text, o);
      }

      // ── Light ────────────────────────────────────────────────────
      // Flat afternoon overcast with the real sky (Poly Haven "kloofendal partly cloudy" HDRI) for
      // fill and reflections on the vehicles: soft shadows, nothing dramatic.
      api.setLighting("overcast", { center: [-4, 0, 2], area: 90, intensity: 0.95, env: { src: api.assets.hdri.daylight, intensity: 0.5 } });

      // ── The street ───────────────────────────────────────────────
      // Harlow Avenue runs east–west (x), Mercer Street north–south (z).
      // Harlow: z −7…7 · Mercer: x −5…5 · eastbound traffic is on +z, southbound on −x.
      // The street surface stays a measured plan (lanes, bike lanes, stop lines and
      // crosswalks to the centimetre): the library's 6 m road tiles are two-lane
      // streets and cannot hold this four-lane avenue with bike lanes.
      api.log("Laying out Harlow Avenue and Mercer Street");
      // photographed worn asphalt and concrete paving (Poly Haven asphalt_02 / concrete_pavement, CC0)
      api.addGround({ size: 240, texture: api.texture("asphalt_02", { color: "#d4d4d2" }), name: "Asphalt" });
      var PAVING = api.texture("concrete_pavement", { color: "#e6e9ec" });
      [["Sidewalk NW", -120, -5, -120, -7], ["Sidewalk NE", 5, 120, -120, -7], ["Sidewalk SE", 5, 120, 7, 120], ["Sidewalk SW", -120, -5, 7, 120]].forEach(function (w) {
        api.applyTexture(box(w[0], w[1], w[2], 0, 0.15, w[3], w[4], SIDEWALK), PAVING);
      });

      // Centre lines
      paint("Harlow centre line W", -90, -10.5, -0.2, -0.06, OCHRE);
      paint("Harlow centre line W2", -90, -10.5, 0.06, 0.2, OCHRE);
      paint("Harlow centre line E", 10.5, 90, -0.2, -0.06, OCHRE);
      paint("Harlow centre line E2", 10.5, 90, 0.06, 0.2, OCHRE);
      paint("Mercer centre line N", -0.2, -0.06, -90, -12, OCHRE);
      paint("Mercer centre line N2", 0.06, 0.2, -90, -12, OCHRE);
      paint("Mercer centre line S", -0.2, -0.06, 12, 90, OCHRE);
      paint("Mercer centre line S2", 0.06, 0.2, 12, 90, OCHRE);
      // Painted stripes as one textured strip each (stripes-v/-h.jpg: one 3 m dash or 0.55 m
      // zebra bar per tile) instead of ~80 separate boxes: same plan, far fewer draw calls.
      function stripes(name, x0, x1, z0, z1, file, rep) {
        return api.addGround({ name: name, size: [x1 - x0, z1 - z0], position: [(x0 + x1) / 2, 0.025, (z0 + z1) / 2], texture: api.url(file), repeat: rep, roughness: 0.9 });
      }
      // Lane lines: 3 m dashes every 6 m
      stripes("Lane dashes WB west", -52, -13, -2.75, -2.6, "stripes-v.jpg", [6.5, 1]);
      stripes("Lane dashes EB west", -52, -13, 2.6, 2.75, "stripes-v.jpg", [6.5, 1]);
      stripes("Lane dashes WB east", 14, 53, -2.75, -2.6, "stripes-v.jpg", [6.5, 1]);
      stripes("Lane dashes EB east", 14, 53, 2.6, 2.75, "stripes-v.jpg", [6.5, 1]);

      // Bike lanes (green), with a dashed conflict zone across the junction
      paint("Bike lane eastbound W", -90, -10.5, 5.4, 6.9, LANE_GREEN);
      paint("Bike lane eastbound E", 10.5, 90, 5.4, 6.9, LANE_GREEN);
      paint("Bike lane westbound W", -90, -10.5, -6.9, -5.4, LANE_GREEN);
      paint("Bike lane westbound E", 10.5, 90, -6.9, -5.4, LANE_GREEN);
      paint("Bike lane line EB W", -90, -10.5, 5.2, 5.35, PAINT);
      paint("Bike lane line EB E", 10.5, 90, 5.2, 5.35, PAINT);
      paint("Bike lane line WB W", -90, -10.5, -5.35, -5.2, PAINT);
      paint("Bike lane line WB E", 10.5, 90, -5.35, -5.2, PAINT);
      for (var bx = -9.5; bx < 9.6; bx += 2) paint("Bike lane conflict dash", bx, bx + 1, 5.4, 6.9, LANE_GREEN);

      // Stop lines
      paint("Stop line eastbound", -10.9, -10.5, 0.1, 7, PAINT);
      paint("Stop line westbound", 10.5, 10.9, -7, -0.1, PAINT);
      paint("Stop line southbound", -5, -0.1, -12.4, -12, PAINT);
      paint("Stop line northbound", 0.1, 5, 12, 12.4, PAINT);

      // Zebra crosswalks
      stripes("Crosswalk west", -9.6, -6.1, -6.5, 6.7, "stripes-h.jpg", [1, 12]);
      stripes("Crosswalk east", 6.1, 9.6, -6.5, 6.7, "stripes-h.jpg", [1, 12]);
      stripes("Crosswalk north", -4.6, 4.2, -11.6, -8.1, "stripes-v.jpg", [8, 1]);
      stripes("Crosswalk south", -4.6, 4.2, 8.1, 11.6, "stripes-v.jpg", [8, 1]);

      // The one signal the story turns on: the eastbound light ("stops at the red light",
      // "green for three seconds").
      api.log("Placing the signal");
      await api.addModel("lib:traffic-light", { name: "Signal (eastbound)", position: [-5.9, 0.15, 7.8], rotation: [0, 0, 0] });

      // ── Buildings (library city kit; fronts on the property line) ──
      api.log("Raising the buildings");
      // north side: fronts at z = −11, facing +Z
      // Only the frontages round the junction: the corner store (Camera 1), the café (Witness A)
      // and the blocks that frame the approach the cyclist rode in on.
      var north = [["shop-corner", -8.6, 0, "Corner store (Camera 1)"], ["shop-row", -14.2], ["office-block", -19.8], ["shop-row", -25.4],
        ["office-block", 8.2], ["shop-row", 13.8], ["shop-corner", 19.4]];
      // south side: fronts at z = +11, facing −Z
      var south = [["shop-row", -8.2, 180, "Café"], ["shop-row", -13.8, 180], ["shop-corner", -19.4, 180], ["office-block", -25.4, 180],
        ["shop-corner", 8.2, 180], ["office-block", 13.8, 180]];
      var LIB = api.assets.library || [];
      function depthOf(id) {
        for (var q = 0; q < LIB.length; q++) if (LIB[q].id === id && LIB[q].sizeMeters) return LIB[q].sizeMeters[2];
        return 6;
      }
      for (var nb = 0; nb < north.length; nb++) {
        var n = north[nb];
        await api.addModel("lib:" + n[0], { name: n[3] || "Building N" + (nb + 1), position: [n[1], 0.15, -11 - depthOf(n[0]) / 2], rotation: [0, n[2] || 0, 0], tint: "#e9e4da" });
      }
      for (var sb = 0; sb < south.length; sb++) {
        var so = south[sb];
        await api.addModel("lib:" + so[0], { name: so[3] || "Building S" + (sb + 1), position: [so[1], 0.15, 11 + depthOf(so[0]) / 2], rotation: [0, 180, 0], tint: "#e9e4da" });
      }
      // café terrace (Witness A) and the bus stop (Witness B)
      await api.addModel("lib:cafe-parasol", { name: "Café parasol 1", position: [-9.4, 0.15, 9.4] });
      await api.addModel("lib:park-bench", { name: "Bus stop bench", position: [13.6, 0.15, -9.6] });
      box("Bus shelter roof", 11.5, 15.5, 2.5, 2.6, -10.2, -8.6, "#8a8f91");
      box("Bus shelter back", 11.5, 15.5, 0.15, 2.5, -10.3, -10.2, "#a9c3c8", { opacity: 0.5 });

      // ── The truck: ghosts at earlier times, solid at closest approach ──
      api.log("Placing the truck and the cyclist");
      // Truck route: straight along z = 3.4, right turn around (−8.5, 9.4) with R = 6, then south at x = −2.5
      // Routes are thin painted lines on the road (straight, a 4-piece arc, straight).
      function route(name, pts, color) {
        for (var q = 0; q < pts.length - 1; q++) {
          var A = pts[q], B = pts[q + 1], dx = B[0] - A[0], dz = B[1] - A[1];
          api.addPrimitive("box", { name: name, position: [(A[0] + B[0]) / 2, 0.045, (A[1] + B[1]) / 2], rotation: [0, Math.atan2(dx, dz) / D2R, 0], width: 0.22, height: 0.02, depth: Math.sqrt(dx * dx + dz * dz) + 0.1, color: color, flat: true });
        }
      }
      var tPts = [[-24, 3.4], [-8.5, 3.4]];
      for (var ta = 22.5; ta <= 90; ta += 22.5) tPts.push([-8.5 + 6 * Math.sin(ta * D2R), 9.4 - 6 * Math.cos(ta * D2R)]);
      tPts.push([-2.5, 22]);
      route("Truck route", tPts, OCHRE);

      await truck("Truck 14:01:48", -15, 3.4, 0, 0.45);
      var aC = 22, cx = -8.5 + 6 * Math.sin(aC * D2R), cz = 9.4 - 6 * Math.cos(aC * D2R);
      await truck("Truck 14:02:11", cx, cz, -aC, 1);
      api.addPrimitive("sphere", { name: "Truck right indicator", position: [cx + 3.2 * Math.cos(aC * D2R) + 1.2 * Math.sin(aC * D2R), 1.1, cz + 3.2 * Math.sin(aC * D2R) + 1.2 * Math.cos(aC * D2R) - 0.0], radius: 0.12, color: "#f0a020", emissive: "#f0a020", emissiveIntensity: 1.6 });
      await truck("Truck 14:02:16", -2.5, 17, -90, 0.3);

      // Cyclist route along the eastbound bike lane, swerving right at the end
      route("Cyclist route", [[-64, 6.15], [-2, 6.15], [0, 6.6], [1.8, 7.2], [3.2, 7.9]], RED);
      await cyclist("Cyclist 14:01:58", -60, 6.15, 0, 0.5);
      await cyclist("Cyclist 14:02:07", -20, 6.15, 0, 0.5);
      await cyclist("Cyclist 14:02:11", -1.6, 6.35, 0, 1);
      await cyclist("Cyclist 14:02:16", 4.2, 8.6, -35, 0.5);

      // Closest approach marker
      api.addPrimitive("ring", { name: "Closest approach", position: [-2.4, 0.06, 6.4], rotation: [-90, 0, 0], radiusInner: 1.15, radiusOuter: 1.35, color: RED, flat: true });
      line("Gap 0.5 m", [-3.2, 1.0, 6.42], [-2.7, 1.0, 6.42], RED, 0.08, 1);

      // Pedestrians clearing the west crosswalk at 14:02:04
      await person("Pedestrian 1 (14:02:04)", -7.6, 1.2, "person-woman", 180, 0.4);
      await person("Pedestrian 2 (14:02:04)", -8.2, 2.4, "person-man", 180, 0.4);

      // ── Witnesses ────────────────────────────────────────────────
      api.log("Marking witnesses and camera sightlines");
      var conflict = [-2.6, 1.2, 6.4];
      await person("Witness A (café terrace)", -11.5, 9.6, "person-woman-dress", 120);
      ringAt("Witness A marker", -11.5, 9.6);
      await person("Witness B (bus stop)", 13.5, -8.7, "person-woman", 220);
      ringAt("Witness B marker", 13.5, -8.7);
      // Witness C sits in a car on Mercer, waiting at the red light
      await api.addModel("lib:car-sedan", { name: "Witness C car", position: [-2.5, 0, -15.3], rotation: [0, 0, 0], tint: "#9aa7ad" });
      ringAt("Witness C marker", -2.5, -15.3, 0.03, OCHRE);
      line("Witness A sightline", [-11.5, 1.6, 9.6], conflict, TEAL, 0.05, 0.7);
      line("Witness B sightline", [13.5, 1.6, -8.7], conflict, TEAL, 0.05, 0.7);

      // ── Cameras and their fields of view ─────────────────────────
      viewCone("Camera 1 (corner store CCTV)", [-9.2, 4.2, -10.8], [-11, 0, 3.5], 15, 4.5, TEAL);
      viewCone("Camera 2 (city traffic camera)", [5.8, 6.4, 7.8], [-12, 0, 4.4], 21, 6, TEAL);
      viewCone("Camera 3 (Witness C dashcam)", [-2.5, 1.3, -13.1], [-3.6, 0.4, 6], 19, 5.2, OCHRE);
      api.addPrimitive("cylinder", { name: "Camera 2 pole", position: [5.8, 3.2, 7.8], radius: 0.09, height: 6.4, color: "#3a3c3e" });

      // ── Labels ───────────────────────────────────────────────────
      tag("HARLOW AVE", [-30, 0.3, -2.2], { rotation: [-90, 0, 0], size: 1.1, color: "#ece8de", background: ASPHALT, maxWidth: 10, flatOnGround: true });
      tag("MERCER ST", [2.2, 0.3, -30], { rotation: [-90, 90, 0], size: 1.1, color: "#ece8de", background: ASPHALT, maxWidth: 10, flatOnGround: true });
      // (the times of the translucent truck/cyclist copies are in the captions, which frame
      // each copy in turn; five floating time tags crowded every close-up)
      tag("Closest approach\n≈ 0.5 m · 14:02:11.6", [1.2, 3.0, 7.2], { color: "#ffffff", background: RED });
      tag("Witness A", [-11.5, 3.0, 9.6], { background: "#d9ecee", size: 0.6 });
      tag("Witness B", [13.5, 3.0, -8.7], { background: "#d9ecee", size: 0.6 });
      tag("Witness C + dashcam", [-2.5, 3.4, -15.3], { background: "#f3e6c4", size: 0.6 });
      tag("Camera 1", [-9.2, 5.6, -10.6], { background: "#d9ecee", size: 0.6 });
      tag("Camera 2", [5.8, 7.8, 7.8], { background: "#d9ecee", size: 0.6 });

      // ── Camera path 1: the timeline ──────────────────────────────
      api.log("Generating the timeline camera path");
      // Captions dock left: aim a little left of each subject so it sits right of centre.
      function aim(cam, subject, shift) {
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        return [subject[0] + (fz / h) * shift, subject[1], subject[2] - (fx / h) * shift];
      }
      api.addCameraPath("Timeline", {
        type: "keyframes", frames: 540, ease: "inOut",
        keys: [
          { position: [-5, 44, 16], lookAt: [-5, 0, 3], frame: 0 },       // top-down establishing
          { position: [-27, 5.5, -0.5], lookAt: aim([-27, 5.5, -0.5], [-13, 1.5, 4.5], 3), frame: 90 }, // truck at the stop line
          { position: [-54.5, 2.4, 9.6], lookAt: aim([-54.5, 2.4, 9.6], [-60, 0.9, 6.15], 1.2), frame: 180 },  // the cyclist 45 m back in the bike lane
          { position: [-26, 5, 9.4], lookAt: aim([-26, 5, 9.4], [-17, 1.0, 4.6], 2), frame: 270 },  // cyclist level with the truck
          { position: [3.5, 6.5, -4], lookAt: aim([3.5, 6.5, -4], [-3.2, 0.6, 6.4], 2.4), frame: 360 }, // closest approach
          { position: [-2.5, 22, 36], lookAt: [-5, 0, 6], frame: 450 },     // aftermath + sightlines
          { position: [-4, 52, 12], lookAt: [-4, 0, 3], frame: 540 },      // back to the map
        ],
      });
      var SL_TIMELINE = [
        { frame: 6, duration: 42, html: "<h2>14:01:40</h2><p>Harlow Avenue at Mercer Street, [City], on [Tuesday, 14 October]. Dry road, light traffic. What follows is rebuilt from <strong>three cameras</strong> and <strong>three witnesses</strong>.</p>" },
        { frame: 68, duration: 68, html: "<h2>14:01:48</h2><p>A box truck operated by [Haulier name] stops at the red light, first in line. Camera 1, above a corner store, shows its <strong>right indicator</strong> blinking from 14:01:51.</p>" },
        { frame: 156, duration: 70, html: "<h2>14:01:58</h2><p>A cyclist enters the frame of the city traffic camera, about 45 metres back, riding in the painted bike lane at roughly <strong>17 km/h</strong>.</p>" },
        { frame: 246, duration: 70, html: "<h2>14:02:07</h2><p>The light has been green for three seconds. Two pedestrians clear the crosswalk; the truck creeps forward. The cyclist draws level with its rear — in the zone the driver’s mirrors cover least.</p>" },
        { frame: 336, duration: 70, html: "<h2>14:02:11.6</h2><p>The turn begins. At the closest point, the truck’s front right corner passes an estimated <strong>0.5 metres</strong> (0.3–0.8 m) from the bicycle’s rear wheel. The cyclist brakes and steers right. <em>There is no contact.</em></p>" },
        { frame: 426, duration: 48, html: "<h2>14:02:16</h2><p>The truck continues south on Mercer. The cyclist stops in the crosswalk, unhurt; Witness A walks over from the café terrace. All three cameras captured part of the sequence — none captured all of it.</p>" },
        { frame: 494, duration: 44, html: "<h2>14:02:40</h2><p>Witness A calls the city’s non-emergency line. From green light to closest approach: <strong>7.6 seconds</strong>.</p>" },
      ];
      api.addSlides("Timeline", SL_TIMELINE);

      // ── Camera path 2: the evidence orbit ────────────────────────
      api.log("Generating the evidence orbit");
      api.addCameraPath("Sightlines", {
        type: "orbit", center: [-3, 0, 3], radiusStart: 30, radiusEnd: 26,
        heightStart: 34, heightEnd: 28, startAngle: 200, endAngle: 380, lookAt: [-3, 0, 3], frames: 360,
      });
      var SL_SIGHT = [
        { frame: 15, duration: 75, html: "<h2>Camera 1</h2><p>Corner-store CCTV, 4 m up. Sees the truck at the stop line and its indicator — but the turn itself leaves its frame at 14:02:10.</p>" },
        { frame: 110, duration: 75, html: "<h2>Camera 2</h2><p>The city traffic camera looks west along Harlow. It shows the cyclist’s approach and the closest moment, partly hidden behind the truck’s cab.</p>" },
        { frame: 205, duration: 70, html: "<h2>Camera 3</h2><p>Witness C’s dashcam, waiting at the red on Mercer. The only <em>front-on</em> view of the turn, at 30 frames per second.</p>" },
        { frame: 295, duration: 62, html: "<h2>Three witnesses</h2><p>A café worker, a woman at the bus stop and the dashcam’s driver. Their accounts agree on the sequence and differ on speed.</p>" },
      ];
      api.addSlides("Sightlines", SL_SIGHT);

      // ── Article ──────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Visual investigation",
        title: "Seven seconds at Harlow and Mercer",
        dek: "A delivery truck turned right across a bike lane and missed a cyclist by about half a metre. We rebuilt the moment from three cameras, three witnesses and the street itself.",
        byline: "By [Reporter name], [Reporter name] and [Graphics editor] · [Date]",
        background: PAPER,
      });
      await api.addSection("text", {
        title: "A near-miss, second by second",
        background: "#ffffff",
        html: "<p>Shortly after 2 p.m. on [Tuesday, 14 October], a box truck turning right from Harlow Avenue onto Mercer Street came within about half a metre of a cyclist riding straight on in the painted bike lane. Nobody was hurt and the vehicles did not touch.</p>" +
          "<p>The junction has been the subject of [number] complaints to the city since the bike lane opened in [year]. To understand what happened — and what the street’s design had to do with it — we synchronised footage from three cameras, interviewed three witnesses and measured the intersection on foot.</p>" +
          "<p><em>Scroll to follow the reconstruction. Translucent shapes show where the truck and the cyclist were at earlier moments.</em></p>",
      });
      await api.addSection("3d", { title: "The timeline", path: "Timeline", height: paceVh(540, SL_TIMELINE), withSlides: true });
      await api.addSection("text", {
        title: "Where the evidence comes from",
        background: PAPER,
        html: "<p>Each camera saw a different slice of the seven seconds. The cones below show what each lens could see; the thin lines show each witness’s view of the point of closest approach.</p>",
      });
      await api.addSection("3d", { title: "Cameras and witnesses", path: "Sightlines", height: paceVh(360, SL_SIGHT), withSlides: true });
      await api.addSection("video", { title: "[Camera 2 footage, 14:01:58–14:02:16 — replace with the verified clip]", url: api.assets.video, scrollDuration: 260, background: INK });
      await api.addSection("text", {
        title: "What we know",
        background: "#ffffff",
        html: "<p><strong>The truck signalled.</strong> Its right indicator is visible on Camera 1 from 14:01:51, about 20 seconds before the turn.</p>" +
          "<p><strong>The light was green for both.</strong> Signal timing published by the city, matched to the footage, shows a green phase from 14:02:04 for eastbound traffic and no separate phase for bicycles.</p>" +
          "<p><strong>The cyclist was in the bike lane.</strong> All three cameras place the bicycle inside the green lane until 14:02:11.</p>" +
          "<p><strong>The gap was small.</strong> Our closest-approach estimate is 0.5 metres, with a plausible range of 0.3 to 0.8 metres.</p>",
      });
      await api.addSection("text", {
        title: "What remains unclear",
        background: PAPER,
        html: "<p><strong>Whether the driver saw the cyclist.</strong> [Haulier name] said the driver checked his mirrors before turning; he declined to be interviewed. The cab’s mirror coverage could not be verified.</p>" +
          "<p><strong>The cyclist’s exact speed.</strong> Estimates range from 15 to 21 km/h depending on which camera’s frame rate is used.</p>" +
          "<p><strong>The seconds between 14:02:10 and 14:02:11.</strong> The truck’s cab hides the bicycle on Camera 2 for 0.8 seconds, and the dashcam’s view is partly blocked by its own wiper.</p>",
      });
      await api.addSection("text", {
        title: "How we did this",
        background: "#ffffff",
        html: "<p>We obtained footage from a corner store’s security camera (with the owner’s consent), the city’s traffic camera via a public-records request, and a dashcam provided by a witness. We synchronised the three clips using the signal change at 14:02:04, visible in all of them, and checked the result against the published signal timings.</p>" +
          "<p>We measured lane widths, curb radii and camera heights on site with a laser measure, and built the 3D model from those measurements and the city’s street plans. Vehicle positions were placed frame by frame using fixed reference points — the stop line, crosswalk stripes and signal poles. Distances carry an uncertainty of roughly ±0.3 metres.</p>" +
          "<p>The vehicles, buildings and people are stand-in models from the studio\u2019s model library, not scans. We interviewed three witnesses separately and contacted [Haulier name] and the city’s transport department; their responses are reflected above. <em>[Add corrections and update notes here.]</em></p>" +
          "<p><small>3D models: Bicycle by Poly by Google (CC-BY 3.0, via Poly Pizza); buildings, vehicles, street furniture and people from the studio's CC0 model library (Kenney, Quaternius and others).</small></p>",
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections (+ "How we did this", which the design keeps after the closing), each with
     * [bracketed] instructions saying what to write:
     *  1 Title card      – headline, dek, byline; picture = the scene (replace it)
     *  2 What happened   – one paragraph: what, where, when, and why it matters
     *  3 The evidence    – hotspots: ONE overhead picture of the scene, a numbered dot per piece of evidence (≤5)
     *  4 Second by second – timeline: up to five timestamped moments, each with its source
     *  5 What we know    – facts, and what remains unclear
     *  6 Closing         – last line; picture = the scene afterwards (replace it)
     *  · How we did this (after the closing): sources and method
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "visual-investigation");
      // the overhead still first (the 3D scene is still there), then the article is rebuilt
      var TOP = { position: [-3, 44, 18], lookAt: [-3, 0, 3] };
      // picture slot "main" (templates/2D-PICTURES.json), else an overhead still of the 3D scene
      var top = false;
      var PIC = await S.pic("main", async function () { var s = await S.still(fit2d(TOP), { width: 2400, height: 1500 }); top = !!s; return s; }, "your overhead photo, map or plan of the scene");
      S.clear();
      if (!S.filled) api.setProjectName("[What happened at Place]: a visual investigation");
      await S.title({
        kicker: "Visual investigation",
        title: "[What happened, in a headline of under 10 words]",
        dek: "[One sentence: what happened, and what evidence you used to rebuild it.]",
        byline: "By [Reporter name] and [Graphics editor] · [Date]",
      }, "Your best photo of the place where it happened.");

      S.text("What happened",
        "<p>[What happened, where and when, in one sentence. Say if anyone was hurt.]</p>" +
        "<p>[Why it matters: is this place known for it? Has anyone complained before?]</p>",
        { from: 0 });

      var ev = [
        [[-9.2, 4, -10.8], "[Evidence 1, e.g. a security camera]", "[What it shows, and from when to when. Say who gave it to you.]"],
        [[-10.7, 0, 3], "[Evidence 2, e.g. the traffic light]", "[What it shows, and how you checked it.]"],
        [[-2.4, 0, 6.4], "[The key moment, e.g. closest approach]", "[What happened at this spot, with a measurement and its margin of error.]"],
        [[5.8, 6.4, 7.8], "[Evidence 3, e.g. a traffic camera]", "[What it shows, and what it misses.]"],
        [[-2.5, 1.3, -13.1], "[Evidence 4, e.g. a dashcam]", "[What it shows, and what it misses.]"],
      ];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.json ? PIC.credit : "[Picture: who made it, e.g. reconstruction by Graphics editor from site measurements]",
        caption: "[Replace this picture with your own overhead photo or plan, then drag each dot onto its spot.]",
        spots: S.spots(PIC, ev.map(function (e, k) { var q = top ? proj2d(TOP, e[0]) : { x: 0.2 + k * 0.15, y: 0.5 }; return { x: q.x, y: q.y, title: e[1], text: e[2] }; })),
      }, "The evidence", "<p>[One sentence on what the picture shows.] Tap or click a number to see what each piece of evidence shows.</p>");

      S.block("timeline", {
        events: [
          { when: "[14:01:51]", title: "[First moment]", text: "[What happened, in one sentence, and which evidence shows it.]" },
          { when: "[14:02:04]", title: "[Second moment]", text: "[What happened, and which evidence shows it.]" },
          { when: "[14:02:09]", title: "[Third moment]", text: "[What happened, and which evidence shows it.]" },
          { when: "[14:02:11]", title: "[The key moment]", text: "[What happened, and how sure you are.]" },
          { when: "[14:02:16]", title: "[Afterwards]", text: "[What happened next.]" },
        ],
      }, "Second by second", "<p>[One sentence: how you lined up the clocks of the different sources.]</p>");

      S.text("What we know",
        "<p><strong>[Fact 1]:</strong> [one sentence, and which evidence shows it]</p>" +
        "<p><strong>[Fact 2]:</strong> [one sentence, and which evidence shows it]</p>" +
        "<p><strong>Still unclear:</strong> [what you could not establish, and why]</p>",
        { from: 2 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the place as it is now.");
      tail2d(S, ctx, "<p>[How you got each piece of evidence, and with whose consent.]</p>" +
        "<p>[How you lined up and measured it, and the margin of error.]</p>" +
        "<p>[Who you asked for comment, and what they said.]</p>");
    },
  });
})();

