/* templates/space-explainer/template.js — "A mission to the Moon".
 *
 * A fictional robotic Moon mission, [Selene-1], told in three places on a 260 m ring
 * (the editor sky is a 500 m sphere, so every camera looks outward, never across):
 *   PAD    a night launch site on Earth: the library rocket (modelled mid-lift-off) on
 *          its pad, lit by two warm floodlights;
 *   ORB    a small, not-to-scale Earth–Moon diagram floating in space (Earth and Moon
 *          as diagram spheres) with the library satellite as the orbiter, the route
 *          drawn as glowing dashed paths (parking orbit, translunar injection, lunar orbit);
 *   LUNAR  the lunar south pole: library rover with its three instrument callouts,
 *          astronaut, moon-rock samples (Poly Haven scan), a few photoscanned
 *          boulders, three craters and the Earth in a black sky.
 * Simplified (see SIMPLIFY.md): no starfield, no sun model, no set dressing the
 * captions do not name. Lighting: "space"
 * preset (one hard low sun, near-black ambient), shadows centred on the lunar site.
 * Cinematic shots (ias-cinema): dolly-zoom on the rocket, crane-up for the climb,
 * reveal-orbit on the rover, whip-pan from the rover to the Earth. Three keyframe
 * paths walk the route and close on the astronaut.
 * Plain JavaScript, classic script; uses only api.*.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var INK = "#1b1a17";
  var PAPER = "#f4efe6";
  var RED = "#d6452f";
  var TEAL = "#2e8c99";
  var OCHRE = "#c99a2e";
  var NIGHT = "#03050b"; // sky
  var CARD = "#0d1220"; // caption card
  var CARD_TEXT = "#eef1f8";
  var MOON_GREY = "#86827b";

  // Zones (metres). The editor's sky is a 500 m sphere around the origin, so all three
  // scenes sit on a 260 m ring, 120° apart, and every camera looks OUTWARD from the
  // centre (toward the black sky), never across to another scene.
  var ORB = [0, 30, 260]; // Earth–Moon diagram (cameras look toward +Z)
  var PAD = [225, 0, -130]; // launch site (cameras look toward bearing 120°)
  var LUN = [-225, 0, -130]; // lunar landing site (cameras look toward bearing 240°)

  // Earth–Moon diagram (not to scale)
  var ER = 1.2; // Earth radius in the diagram (the diagram is small: labels stay crisp)
  var MOON = [15, 0.6, -7]; // Moon centre
  var MR = 0.5; // Moon radius (fit 1)
  var PARK_R = 1.9; // parking orbit radius
  var LUNAR_R = 1.0; // lunar orbit radius

  // the light comes from azimuth -20°, elevation 12° (space preset, see setLighting below):
  // the Sun hangs behind the Earth–Moon diagram
  var SUN_AZ = -45, SUN_EL = 12;

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
  function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function bez(p0, p1, p2, p3, t) {
    var u = 1 - t;
    return add(add(mul(p0, u * u * u), mul(p1, 3 * u * u * t)), add(mul(p2, 3 * u * t * t), mul(p3, t * t * t)));
  }
  // Earth–Moon diagram coordinates are local (Earth at 0,0,0, Moon toward +X/-Z); W() turns
  // them 180° about Y and moves them to ORB, so its cameras look outward (+Z).
  function W(p) { return [ORB[0] - p[0], ORB[1] + p[1], ORB[2] - p[2]]; }
  function sunDir() {
    var a = (SUN_AZ * Math.PI) / 180, e = (SUN_EL * Math.PI) / 180;
    return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
  }

  // Scroll length (vh) a 3D section needs so every caption can be read (studio pacing
  // model: 250 words/min, min 2.5 s, one screen per 2.2 s, +5 %, at most 1500 vh).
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
    id: "space-explainer",
    title: "A mission to the Moon",
    category: "Science",
    description: "Follow a robotic Moon mission from a night launch pad, along a glowing Earth–Moon route, to a rover at the lunar south pole — with the numbers and what comes next.",
    thumbnail: "templates/space-explainer/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      api.setProjectName("A mission to the Moon: [Selene-1]");
      // mood first (sets the camera pace and caption basics), then fine-tune on top
      api.setMood("data-newsroom");
      api.setSky(NIGHT);
      api.setGrid(false);
      api.setLighting("space", { center: LUN, area: 70, azimuth: SUN_AZ, elevation: SUN_EL, intensity: 1.0 });
      api.addLight("hemisphere", { name: "Earthshine", color: "#3a4f7a", groundColor: "#05060a", intensity: 0.22 });
      api.setEffects([
        { type: "selective_bloom", params: { strength: 0.8, radius: 0.45 } },
        { type: "grade", params: { contrast: 0.14, saturation: 0.04, temperature: -0.06, lift: -0.01 } },
        { type: "vignette", params: { amount: 0.42, softness: 0.6, color: "#000000" } },
      ]);
      api.setSlideStyle({ background: CARD, opacity: 88, width: 34, direction: "left-to-center", position: "left", textColor: CARD_TEXT });

      // ── Helpers ─────────────────────────────────────────────────────
      // Glowing dashed path along a list of points (cylinders turned onto each dash).
      function dashed(pts, o) {
        var dash = o.dash, gap = o.gap, r = o.radius || 0.12, n = 0;
        var acc = 0, on = true, start = pts[0];
        for (var i = 1; i < pts.length; i++) {
          var a = pts[i - 1], b = pts[i];
          var segLen = len(sub(b, a)), used = 0;
          while (segLen - used > 1e-6) {
            var want = (on ? dash : gap) - acc;
            var step = Math.min(want, segLen - used);
            used += step; acc += step;
            var p = add(a, mul(sub(b, a), used / segLen));
            if (acc >= (on ? dash : gap) - 1e-6) {
              if (on) {
                var d = sub(p, start), l = len(d);
                if (l > 1e-4) {
                  var pitch = (Math.acos(Math.max(-1, Math.min(1, d[1] / l))) * 180) / Math.PI;
                  var yaw = (Math.atan2(d[0], d[2]) * 180) / Math.PI;
                  api.addPrimitive("cylinder", {
                    name: o.name + " " + ++n, position: mul(add(start, p), 0.5), rotation: [pitch, yaw, 0],
                    radius: r, height: l, color: o.color, emissive: o.color, emissiveIntensity: o.glow || 1.6,
                    geometry: { segmentsRadial: 6 },
                  });
                }
              }
              on = !on; acc = 0; start = p;
            }
          }
        }
        return n;
      }
      function circle(c, r, n, tilt) {
        var out = [];
        for (var i = 0; i <= n; i++) {
          var a = (i / n) * Math.PI * 2;
          out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r * (tilt || 0), c[2] + Math.sin(a) * r]);
        }
        return out;
      }
      function label(text, pos, size, o) {
        o = o || {};
        // light (unlit) text on a dark panel: lit panels go black in space light
        var mw = o.maxWidth || size * (0.6 * String(text).length + 0.8);
        return api.addLabel(text, { position: pos, size: size, maxWidth: mw, color: o.color || CARD_TEXT, background: o.bg || CARD, face: "camera", name: o.name || "Label · " + text });
      }
      // Captions dock left: each keyframe aims a little LEFT of its subject so the
      // subject lands right of centre, beside the card.
      function aim(cam, subject, shift) {
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        var rx = -fz / h, rz = fx / h;
        return [subject[0] - rx * shift, subject[1], subject[2] - rz * shift];
      }
      function key(cam, subject, shift, frame) {
        var k = { position: cam, lookAt: aim(cam, subject, shift || 0) };
        if (frame != null) k.frame = frame;
        return k;
      }
      // same, in Earth–Moon diagram coordinates
      function okey(cam, subject, shift, frame) { return key(W(cam), W(subject), shift, frame); }

      // ══ ORB · the Earth–Moon diagram ════════════════════════════════
      api.log("Drawing the Earth–Moon route");
      api.addPrimitive("sphere", { name: "Earth", position: W([0, 0, 0]), radius: ER, color: "#2b67a6", roughness: 0.75, metalness: 0.0 });
      // the thin blue atmosphere
      api.addPrimitive("sphere", { name: "Earth atmosphere", position: W([0, 0, 0]), radius: ER * 1.07, color: "#7fc4ff", emissive: "#3f8fd6", emissiveIntensity: 0.6, opacity: 0.07, flat: true });

      // the Moon: a diagram sphere with a few darker maria (the library planets are stylised
      // ringed/low-poly shapes that read as "a planet", not as our Moon)
      api.addPrimitive("sphere", { name: "The Moon", position: W(MOON), radius: MR, color: MOON_GREY, roughness: 1 });
      // (maria bumps removed: a plain grey sphere reads as the Moon in a diagram)
      // soft fill from the camera side so the night sides and the labels still read
      api.addLight("point", { name: "Diagram fill", color: "#9fb4ff", intensity: 0.8, position: W([7, 4, 9]), distance: 40, decay: 1 });

      // parking orbit (teal), translunar injection (ochre), lunar orbit (red)
      dashed(circle([0, 0, 0], PARK_R, 120, 0.12).map(W), { dash: 0.22, gap: 0.14, radius: 0.016, color: "#4fc3d0", name: "Parking orbit dash" });
      var P0 = [0, PARK_R * 0.0, PARK_R]; // leaves the parking orbit in front of Earth
      var P3 = [MOON[0] - LUNAR_R * 0.2, MOON[1], MOON[2] + LUNAR_R];
      var C1 = [5.5, 0.4, 6.2], C2 = [15, 1.2, 3];
      var TLI = [];
      for (var t = 0; t <= 120; t++) TLI.push(bez(P0, C1, C2, P3, t / 120));
      dashed(TLI.map(W), { dash: 0.3, gap: 0.2, radius: 0.02, color: "#f0b43a", name: "Translunar dash" });
      dashed(circle(MOON, LUNAR_R, 90, -0.08).map(W), { dash: 0.16, gap: 0.11, radius: 0.013, color: "#ff6a4d", name: "Lunar orbit dash" });

      // the spacecraft: upper stage leaving parking orbit, orbiter in lunar orbit
      var ORBITER = [MOON[0] + Math.cos(-0.7) * LUNAR_R, MOON[1] + 0.02, MOON[2] + Math.sin(-0.7) * LUNAR_R];
      var orbiterDiagram = await api.addModel("lib:satellite", { name: "[Selene] orbiter (diagram)", position: W(ORBITER), rotation: [0, 220, 0], scale: 0.09 });
      api.addLight("point", { name: "Orbiter fill", color: "#dfe6ff", intensity: 0.7, position: W(add(ORBITER, [0.6, 0.9, 1.2])), distance: 4, decay: 1 });

      label("Earth", W([0, ER + 0.45, 0]), 0.18, { name: "Label · Earth" });
      label("The Moon", W([MOON[0], MOON[1] + MR + 0.4, MOON[2]]), 0.18, { name: "Label · Moon" });
      label("1  Parking orbit · [185 km] up", W([-PARK_R - 0.2, 0.5, -0.6]), 0.12);
      // above the arc, out of the camera's way as it rides the route
      label("2  Translunar injection · [3 days]", W(add(bez(P0, C1, C2, P3, 0.6), [0, 1.8, 0])), 0.12);
      label("3  Lunar orbit · [100 km] up", W([MOON[0] + 0.4, MOON[1] + MR + 0.9, MOON[2] + 0.8]), 0.12);

      // ══ PAD · the launch site (night) ═══════════════════════════════
      // pad(a, b): a metres outward (away from the centre), b metres to the side
      var PU = [0.866, 0, -0.5], PS = [0.5, 0, 0.866];
      function pad(a, b, y) { return add(add(add(PAD, mul(PU, a)), mul(PS, b)), [0, y || 0, 0]); }
      api.log("Building the launch pad");
      api.addGround({ name: "Launch complex", position: PAD, size: 400, shape: "circle", color: "#2a2b2e", roughness: 0.95 });
      api.addPrimitive("box", { name: "Pad deck", position: pad(0, 0, 0.6), rotation: [0, 30, 0], width: 44, height: 1.2, depth: 44, color: "#5d5e62", roughness: 0.9 });
      api.addPrimitive("box", { name: "Flame trench", position: pad(14, 0, 1.22), rotation: [0, 120, 0], width: 10, height: 0.05, depth: 16, color: "#151517", roughness: 1 });
      var rocket = await api.addModel("lib:rocket", { name: "[Selene-1] launcher", position: pad(0, 0, 1.2), rotation: [0, 150, 0] });
      // warm floodlights on the rocket from the camera side
      api.addLight("spot", { name: "Floodlight left", color: "#ffd59a", intensity: 60, position: pad(-45, -30, 6), target: pad(0, 0, 28), angle: 22, penumbra: 0.6, distance: 160, decay: 1 });
      api.addLight("spot", { name: "Floodlight right", color: "#ffcf8a", intensity: 45, position: pad(-40, 38, 6), target: pad(0, 0, 24), angle: 24, penumbra: 0.7, distance: 160, decay: 1 });

      // ══ LUN · the lunar south pole ══════════════════════════════════
      // lun(a, b): a metres outward, b metres to the side
      var LU = [-0.866, 0, -0.5], LS = [0.5, 0, -0.866];
      function lun(a, b, y) { return add(add(add(LUN, mul(LU, a)), mul(LS, b)), [0, y || 0, 0]); }
      api.log("Landing at the lunar south pole");
      // regolith: the grey of the original, with the grain and ripples of real sand (relief only:
      // Poly Haven coast_sand_01 normal + roughness, CC0) catching the low sun
      api.addGround({ name: "Lunar regolith", position: LUN, size: 300, shape: "circle", texture: api.texture("coast_sand_01", { photo: false, color: "#8d8a85", tile: 3, normalScale: 1.4 }) });
      // three craters ("some crater floors have been dark for billions of years"):
      // a raised flattened rim + a darker floor
      var CR = [[18, -14, 7], [-8, -30, 10], [55, -26, 12]];
      CR.forEach(function (cr, i) {
        var p = lun(cr[0], cr[1]);
        api.addPrimitive("torus", { name: "Crater rim " + (i + 1), position: add(p, [0, 0.05, 0]), rotation: [-90, 0, 0], radius: cr[2], radiusTubular: cr[2] * 0.22, scale: [1, 1, 0.1], color: "#96928b", geometry: { segmentsTubular: 48 }, roughness: 1 });
        api.addPrimitive("circle", { name: "Crater floor " + (i + 1), position: add(p, [0, 0.03, 0]), rotation: [-90, 0, 0], radius: cr[2] * 0.92, color: "#6f6c67", roughness: 1 });
      });
      var rover = await api.addModel("lib:rover", { name: "[Selene] rover", position: LUN, rotation: [0, 20, 0] });
      var astro = await api.addModel("lib:astronaut", { name: "Astronaut (future crew)", position: lun(2.5, 4.2), rotation: [0, 30, 0] });
      // samples at the astronaut's feet (real size) and a scatter of boulders
      await api.addModel("lib:moon-rock", { name: "Sample A", position: lun(1.7, 3.6), rotation: [0, 30, 0] });
      await api.addModel("lib:moon-rock", { name: "Sample B", position: lun(1.3, 3.9), rotation: [0, 160, 0], scale: 0.8 });
      var RB = rng(777);
      // (kept out of the ring the cameras fly through: 4–20 m from the rover on the inward side)
      for (var b = 0, placed = 0; placed < 6 && b < 200; b++) {
        var ang = RB() * Math.PI * 2, rad = 6 + RB() * 36;
        var bp = add(LUN, [Math.cos(ang) * rad, 0, Math.sin(ang) * rad]);
        var outward = (bp[0] - LUN[0]) * LU[0] + (bp[2] - LUN[2]) * LU[2];
        var sc = 0.4 + RB() * 1.4, rot = RB() * 360;
        if (rad < 22 && outward < 6) continue;
        placed++;
        await api.addModel("lib:boulder-scan", { name: "Boulder " + placed, position: bp, rotation: [0, rot, 0], scale: sc, tint: "#9c9ca2" });
      }
      // the Earth in the lunar sky, above the outward horizon
      var EARTH_SKY = lun(165, -20, 115);
      api.addPrimitive("sphere", { name: "Earth in the lunar sky", position: EARTH_SKY, radius: 12, color: "#2b67a6", roughness: 0.75 });
      api.addPrimitive("sphere", { name: "Earth sky atmosphere", position: EARTH_SKY, radius: 13, color: "#7fc4ff", emissive: "#3f8fd6", emissiveIntensity: 0.7, opacity: 0.14, flat: true });
      // instrument callouts
      label("Drill: down to [1 m]", lun(-1.2, -1.9, 2.1), 0.24, { bg: RED });
      label("Neutron spectrometer", lun(1.6, 1.9, 2.6), 0.24, { bg: TEAL });
      label("Regolith samples", lun(1.5, 3.4, 0.7), 0.2);

      // ── Camera paths ────────────────────────────────────────────────
      api.log("Generating camera paths");

      // 1 · The mission: the whole route, wide
      var MID = [7.5, 0.2, -1];
      api.addCameraPath("The mission", {
        type: "keyframes", frames: 420, ease: "inOut",
        keys: [
          okey([-4, 3.4, 11], MID, 3, 0),
          okey([-4, 3.4, 11], MID, 3, 40),
          okey([-1.6, 1, 4.6], [0, 0, 0], 1, 130),
          okey([9.5, 3, 7], bez(P0, C1, C2, P3, 0.5), 1.4, 230),
          okey([17.2, 1.6, -3.8], MOON, 0.8, 320),
          okey([3, 6.5, 11.5], MID, 2.4, 420),
        ],
      });
      var SL_MISSION = [
        { frame: 4, duration: 70, html: "<h2>[Selene-1]</h2><p>A robotic mission to the Moon's south pole: an orbiter to map it from above and a rover to dig into the ground.</p>" },
        { frame: 104, duration: 70, html: "<p>It starts here, on Earth, on a rocket. The first stop is a <strong>parking orbit</strong> just [185 km] up.</p>" },
        { frame: 196, duration: 66, html: "<p>One engine burn throws it onto the long arc to the Moon: <strong>[3 days]</strong> of coasting.</p>" },
        { frame: 288, duration: 62, html: "<p>At the Moon, a braking burn lets lunar gravity <em>catch</em> the spacecraft.</p>" },
        { frame: 362, duration: 56, html: "<p>Three steps, one route. Scroll on to fly each of them. <em>(Diagram not to scale.)</em></p>" },
      ];
      api.addSlides("The mission", SL_MISSION);

      // 2 · Lift-off: Vertigo on the launcher (the library rocket is modelled mid-lift-off)
      api.addShot("Lift-off", "dolly-zoom", { target: rocket, frames: 240, angle: -35, fovStart: 26, intensity: 0.9 });
      var SL_PAD = [
        { frame: 10, duration: 90, html: "<h2>Lift-off</h2><p>[06:14] local time. The engines light at T minus [3 seconds]; the clamps let go once they reach full thrust.</p>" },
        { frame: 135, duration: 90, html: "<p>The [Selene-1] launcher is [60 m] tall and weighs [550 tonnes] — most of it propellant. The payload in its nose: just [2.1 tonnes].</p>" },
      ];
      api.addSlides("Lift-off", SL_PAD);

      // 3 · Climbing to orbit: crane up along the launcher
      api.addShot("Climbing to orbit", "crane-up", { target: rocket, frames: 360, angle: -80, intensity: 1.1 });
      var SL_LAUNCH = [
        { frame: 8, duration: 70, html: "<h2>Climbing</h2><p>It rises slowly at first: in the first [10 seconds] it climbs barely [200 m].</p>" },
        { frame: 96, duration: 70, html: "<p>After [70 seconds] it passes <strong>max-Q</strong>, the moment of greatest air pressure on the rocket.</p>" },
        { frame: 184, duration: 70, html: "<p>At [2 min 40 s] the first stage drops away; the upper stage keeps pushing toward orbit.</p>" },
        { frame: 272, duration: 80, html: "<p>About [9 minutes] after lift-off, [Selene-1] is in orbit, circling Earth every [88 minutes].</p>" },
      ];
      api.addSlides("Climbing to orbit", SL_LAUNCH);

      // 4 · Orbit insertion: ride the dashed route from Earth to the Moon
      function onTLI(t, back, up, side) {
        var p = bez(P0, C1, C2, P3, t), q = bez(P0, C1, C2, P3, Math.min(1, t + 0.02));
        var d = sub(q, p), l = len(d) || 1;
        d = mul(d, 1 / l);
        var sd = [-d[2], 0, d[0]];
        return add(add(add(p, mul(d, -back)), [0, up, 0]), mul(sd, side || 0));
      }
      var CAM_A = [-1.4, 0.8, 3.4];
      api.addCameraPath("Orbit insertion", {
        type: "keyframes", frames: 520, ease: "inOut",
        keys: [
          okey(CAM_A, [0, 0, PARK_R], 0.4, 0),
          okey([1, 0.6, 3], bez(P0, C1, C2, P3, 0.12), 0.3, 85),
          { position: W(onTLI(0.35, 2.2, 0.8, 0.8)), lookAt: W(bez(P0, C1, C2, P3, 0.55)), frame: 180 },
          { position: W(onTLI(0.68, 1.8, 0.7, 0.7)), lookAt: W(MOON), frame: 270 },
          okey([MOON[0] + 0.4, MOON[1] + 0.7, MOON[2] + 2.4], MOON, 0.4, 360),
          okey([ORBITER[0] + 0.55, ORBITER[1] + 0.5, ORBITER[2] + 1.15], ORBITER, 0.18, 440),
          okey([ORBITER[0] + 0.55, ORBITER[1] + 0.5, ORBITER[2] + 1.15], ORBITER, 0.18, 520),
        ],
      });
      var SL_ORBIT = [
        { frame: 4, duration: 66, html: "<h2>Leaving Earth</h2><p>After [two] laps of the parking orbit, controllers check every system on the spacecraft.</p>" },
        { frame: 92, duration: 70, html: "<p><strong>Translunar injection</strong>: the upper stage fires for [6 minutes] and the speed climbs to [10.9 km/s].</p>" },
        { frame: 186, duration: 70, html: "<p>Then it coasts. Earth's gravity slows it all the way out; nobody steers except for [two] small corrections.</p>" },
        { frame: 276, duration: 70, html: "<p>Near the Moon it fires its engine <em>against</em> the direction of travel for [12 minutes]: <strong>orbit insertion</strong>.</p>" },
        { frame: 366, duration: 64, html: "<p>Captured. The orbit is lowered step by step to [100 km] above the surface.</p>" },
        { frame: 446, duration: 66, html: "<p>The [Selene] orbiter maps the poles every [2 hours] and relays the rover's data home.</p>" },
      ];
      api.addSlides("Orbit insertion", SL_ORBIT);

      // 5 · The science: slow reveal of the rover at the south pole
      api.addShot("The science", "reveal-orbit", { target: rover, frames: 400, angle: 75, sweep: 120, distance: 8.5, height: 1.4 });
      var SL_SCIENCE = [
        { frame: 8, duration: 76, html: "<h2>The south pole</h2><p>Here the Sun never rises far above the horizon. Shadows are long and some crater floors have been dark for <strong>billions of years</strong>.</p>" },
        { frame: 106, duration: 76, html: "<p>In that cold, scientists expect <strong>water ice</strong>. The rover's job: find out how much, and how deep.</p>" },
        { frame: 204, duration: 76, html: "<p>A neutron spectrometer sniffs for hydrogen from the surface; a drill brings up soil from down to [1 m].</p>" },
        { frame: 302, duration: 86, html: "<p>Each sample is heated in a small oven. If water comes off, an instrument measures it — [0.1 %] would already count.</p>" },
      ];
      api.addSlides("The science", SL_SCIENCE);

      // 6 · Calling home: whip-pan from the rover to the Earth in the sky
      api.addShot("Calling home", "whip-pan", { target: rover, target2: { center: EARTH_SKY, radius: 13 }, frames: 220, position: lun(-8, 3, 1.7) });
      var SL_HOME = [
        { frame: 6, duration: 64, html: "<p>Every day the rover sends about [2 GB] of data…</p>" },
        { frame: 120, duration: 90, html: "<p>…via the orbiter to Earth, [384,400 km] away, where dishes [70 m] across listen. The signal takes [1.3 seconds].</p>" },
      ];
      api.addSlides("Calling home", SL_HOME);

      // 7 · What's next: from the astronaut up to the Earth in the sky
      api.addCameraPath("What's next", {
        type: "keyframes", frames: 300, ease: "inOut",
        keys: [
          { position: lun(-1.5, 6.5, 1.5), lookAt: lun(2.5, 4.2, 1.1), frame: 0 },
          { position: lun(-3.5, 5.5, 2.4), lookAt: lun(6, 4, 2.4), frame: 130 },
          { position: lun(-6, 4.5, 3.2), lookAt: lun(60, -8, 40), frame: 300 },
        ],
      });
      var SL_NEXT = [
        { frame: 8, duration: 80, html: "<h2>Then people</h2><p>If [Selene] finds usable ice, the next landers will bring crews — and the ice could become drinking water, air and rocket fuel.</p>" },
        { frame: 140, duration: 90, html: "<p>A crewed landing near this site is planned for <strong>[2030]</strong>.</p>" },
      ];
      api.addSlides("What's next", SL_NEXT);

      // ── Article ─────────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Space · Explainer",
        title: "A mission to the Moon",
        dek: "How [Selene-1] gets from a launch pad on Earth to the coldest place on the Moon — and what it hopes to find there.",
        byline: "By [Reporter Name] and [Graphics Editor] · [Month Day, Year]",
        background: PAPER,
      });
      await api.addSection("text", {
        title: "The mission",
        html:
          "<p>On [launch date], [Space Agency] will launch <strong>[Selene-1]</strong>, a robotic mission to the Moon's south pole. It carries two spacecraft: an orbiter that will circle the Moon for [two years], and a [480 kg] rover that will drive across the cratered ground.</p>" +
          "<p>The question it is built to answer is simple: <em>is there water ice, and can we use it?</em> Here is the route, in three steps.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "The route", path: "The mission", height: paceVh(420, SL_MISSION), withSlides: true });
      await api.addChapter({ number: 1, title: "Launch", subtitle: "From the pad to orbit in [9] minutes", background: "#0d1220" });
      await api.addSection("3d", { title: "Lift-off", path: "Lift-off", height: paceVh(240, SL_PAD), withSlides: true });
      await api.addSection("3d", { title: "Climbing to orbit", path: "Climbing to orbit", height: paceVh(360, SL_LAUNCH), withSlides: true });
      await api.addChapter({ number: 2, title: "Orbit insertion", subtitle: "Three days of coasting, twelve minutes of braking", background: "#0d1220" });
      await api.addSection("3d", { title: "Earth to Moon", path: "Orbit insertion", height: paceVh(520, SL_ORBIT), withSlides: true });
      await api.addChapter({ number: 3, title: "The science", subtitle: "Looking for ice in the dark", background: "#0d1220" });
      await api.addSection("text", {
        title: "Why the south pole",
        html:
          "<p>The Moon's axis is barely tilted, so near the poles sunlight always arrives at a grazing angle. The floors of some craters have not seen the Sun for <mark>billions of years</mark>; temperatures there stay around [-230 °C].</p>" +
          "<p>Orbiters have already measured hints of hydrogen in those cold traps. [Selene-1] is designed to go and <strong>touch</strong> it.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "The rover", path: "The science", height: paceVh(400, SL_SCIENCE), withSlides: true });
      await api.addSection("3d", { title: "Calling home", path: "Calling home", height: paceVh(220, SL_HOME), withSlides: true });
      await api.addStats({
        title: "The mission in numbers",
        html: "<p>All figures are placeholders for your mission — replace the bracketed values in the labels and the numbers themselves.</p>",
        background: "#0d1220",
        items: [
          { value: 384400, label: "km from Earth to the Moon, on average" },
          { value: 3, suffix: " days", label: "[coast from Earth to the Moon]" },
          { value: 100, suffix: " km", label: "[height of the science orbit]" },
          { value: 480, suffix: " kg", label: "[rover mass]" },
          { value: 75, suffix: "%", label: "[chance of finding usable ice, team estimate]", display: "ring" },
          { value: 14, label: "[Earth days the rover will work]", display: "bar", max: 20 },
        ],
      });
      await api.addSection("3d", { title: "What's next", path: "What's next", height: paceVh(300, SL_NEXT), withSlides: true });
      await api.addSection("text", {
        title: "What's next",
        html:
          "<p>If the rover finds ice in useful amounts, [Space Agency] plans a series of landers from [2028], then a crewed landing in <strong>[2030]</strong>. Ice could be melted for water, split into oxygen to breathe, and turned into rocket propellant — making the Moon a filling station for missions further out.</p>" +
          "<p>If it finds little or none, that is an answer too: future bases would have to bring their water from Earth, at about [$1 million] per litre.</p>" +
          "<p><em>Figures in [brackets] are placeholders. Distances and orbit diagrams are not to scale.</em></p>" +
          "<p><small>3D models: “Rocketship” by Gabriel Valdivia and “Satellite” by Poly by Google (CC-BY 3.0, via Poly Pizza); rover and astronaut (Kenney), moon rock and boulders (Poly Haven), all CC0.</small></p>",
        background: "#ffffff",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card        – headline, dek, byline; picture = the launch or the spacecraft (replace it)
     *  2 The mission       – who, what, when, and the question it is built to answer
     *  3 The route         – hotspots: ONE route diagram, a numbered dot on each leg (3)
     *  4 Why there         – why the mission goes to this place
     *  5 The mission in numbers – counter (no count-up): example numbers to replace
     *  6 Closing           – what's next; picture = the destination (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     * The sample diagram is ROUTE2D/routeSVG below (drawn, then turned into a picture).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "space-explainer");
      S.clear();
      if (!S.filled) api.setProjectName("A mission to [destination]: [mission name]");
      await S.title({
        kicker: "Space · Explainer",
        title: "A mission to [the Moon]",
        dek: "[One sentence: where the mission goes and what it hopes to find.]",
        byline: "By [Reporter name] and [Graphics editor] · [Month day, year]",
      }, "Your best photo of the launch or the spacecraft.");

      S.text("The mission",
        "<p>[Who launches what, when, and where it goes, in one or two sentences.]</p>" +
        "<p>[The one question the mission is built to answer.]</p>",
        { from: 0 });

      // the route: one diagram, a numbered dot on each leg (positions in the 900 × 560 drawing;
      // hotspots show the whole picture on phones too, where a zoom would crop a wide diagram)
      function at(x, y) { return { x: Math.round((x / 900) * 1000) / 1000, y: Math.round((y / 560) * 1000) / 1000 }; }
      var legs = [
        [at(180, 404), "Launch and first orbit", "[Leg 1: from the pad to orbit, e.g. a parking orbit 185 km up, nine minutes after lift-off.]"],
        [at(450, 112), "The long coast", "[Leg 2: the trip between, e.g. three days of coasting to the Moon.]"],
        [at(796, 310), "Arrival", "[Leg 3: arrival, e.g. twelve minutes of braking into an orbit 100 km above the surface.]"],
      ];
      // picture slot "main" (templates/2D-PICTURES.json), else the drawn route diagram
      var PIC = await S.pic("main", function () { return S.drawing(routeSVG()); }, "your own route diagram, e.g. from the space agency");
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.json ? PIC.credit : "Diagram: [Graphics editor]",
        caption: "[Replace this picture with your own diagram, then drag each numbered dot onto its leg.] Not to scale.",
        spots: S.spots(PIC, legs.map(function (n) { return { x: n[0].x, y: n[0].y, title: n[1], text: n[2] }; })),
      }, "The route", "<p>[The whole route in one sentence, and how long it takes.] Tap or click the numbers in order.</p>");

      S.text("Why there",
        "<p>[Why the mission goes to this place, in two or three sentences, e.g. craters at the Moon's south pole that have not seen the Sun for billions of years may hold ice.]</p>",
        { from: 1 });

      S.block("counter", {
        count: false,
        source: "Source: [Space agency]. [Example numbers: replace them with yours.]",
        items: [
          { value: 384400, label: "km from Earth to the Moon, on average" },
          { value: 3, suffix: " days", label: "[coast from Earth to the Moon]" },
          { value: 480, suffix: " kg", label: "[rover mass]" },
        ],
      }, "The mission in numbers", "");

      await S.closing("<p>[What's next: one sentence on what happens if the mission succeeds.]</p>", "Your photo of the destination, e.g. the Moon.");
    },
  });

  // The route diagram (not to scale). Ids: earth, moon, note, park, park-line, tli, tli-line,
  // lunar, lunar-line.
  var ROUTE2D = { earth: "Earth", moon: "The Moon", park: "1  Parking orbit · [185 km] up", tli: "2  Translunar injection · [3 days]", lunar: "3  Lunar orbit · [100 km] up", note: "Not to scale" };
  function routeSVG() {
    var F = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif"';
    function t(x, y, s, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" ' + F + ' font-size="' + (o.size || 28) + '"' + (o.bold ? ' font-weight="700"' : "") + ' fill="' + (o.fill || CARD_TEXT) + '" text-anchor="' + (o.anchor || "middle") + '">' + s + "</text>"; }
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" role="img" aria-label="Route from Earth to the Moon: parking orbit, translunar arc, lunar orbit">';
    s += '<rect width="900" height="560" fill="' + NIGHT + '"/>';
    [[60, 60], [300, 40], [520, 90], [840, 60], [780, 470], [420, 520], [90, 500], [640, 420], [250, 470], [860, 300]].forEach(function (p) { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2" fill="#dfe8ff" opacity="0.7"/>'; });
    s += '<g id="earth"><circle cx="180" cy="300" r="72" fill="#2b67a6"/><path d="M140,270 q20,-20 45,-5 t30,25 M150,330 q25,10 40,-5" stroke="#5f9d5a" stroke-width="12" fill="none" stroke-linecap="round"/>' + t(180, 440, ROUTE2D.earth, { bold: true }) + "</g>";
    s += '<g id="moon"><circle cx="740" cy="310" r="32" fill="' + MOON_GREY + '"/><circle cx="730" cy="300" r="7" fill="#6f6c67"/><circle cx="752" cy="322" r="5" fill="#6f6c67"/>' + t(740, 400, ROUTE2D.moon, { bold: true }) + "</g>";
    s += '<g id="park"><circle id="park-line" cx="180" cy="300" r="104" fill="none" stroke="' + TEAL + '" stroke-width="5"/>' + t(180, 476, ROUTE2D.park, { size: 24, fill: "#8fd3dc" }) + "</g>";
    s += '<g id="tli"><path id="tli-line" d="M180,196 C340,70 600,90 712,282" fill="none" stroke="' + OCHRE + '" stroke-width="6" stroke-linecap="round"/>' + t(450, 112, ROUTE2D.tli, { size: 24, fill: "#f0c75e" }) + "</g>";
    s += '<g id="lunar"><circle id="lunar-line" cx="740" cy="310" r="56" fill="none" stroke="' + RED + '" stroke-width="5"/>' + t(880, 440, ROUTE2D.lunar, { size: 24, fill: "#ff8a70", anchor: "end" }) + "</g>";
    s += '<g id="note">' + t(880, 540, ROUTE2D.note, { size: 22, fill: "#9aa3b8", anchor: "end" }) + "</g>";
    return s + "</svg>";
  }
})();
