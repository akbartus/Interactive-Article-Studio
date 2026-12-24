/* templates/product-teardown/template.js — "Product teardown".
 *
 * A fictional smart speaker is taken apart. The finished product is a clean
 * product-render model of the speaker (cabinet, knit grille, light bar), at real
 * size, on a coffee table in front of a sofa (Poly Haven scans). Simplified — see
 * SIMPLIFY.md: only what the captions name. Away from the room, the same speaker
 * is shown EXPLODED front to back: six cut-away components built as groups of
 * primitives (cabinet shell, battery, logic board, woofer, tweeter + mic board,
 * front grille), strung along a red assembly axis with camera-facing labels.
 * Three camera paths: the product in its room, a station-by-station walk along
 * the exploded view, then back to the finished speaker.
 * Plain JavaScript, classic script; uses only api.*.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var INK = "#1b1a17";
  var PAPER = "#f4efe6";
  var CARD = "#fbf8f2";
  var RED = "#d6452f";
  var TEAL = "#2e8c99";
  var OCHRE = "#c99a2e";
  var SHELL = "#2a2b30"; // cabinet finish (matches the speaker model's black)
  var PCB = "#2f6b4f";
  var CHIP = "#1d1f23";
  var METAL = "#b9bdc3";

  // Where things are (metres, real size)
  var SPK = [-0.22, 0.39, -0.02]; // speaker on the coffee table (table top at 0.39 m)
  var EX = 22; // x where the exploded view starts (it runs along +X, back to front)
  var EY = 1.0; // centre height of the floating exploded parts
  // offset of each part along the assembly axis (+X), back (cabinet) to front (grille)
  var PZ = [0, 0.25, 0.47, 0.71, 0.96, 1.2];
  var MID = EX + 0.6;
  var TURN = 40; // parts face +X, turned 50° toward the front so the camera sees their faces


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
    id: "product-teardown",
    title: "Product teardown",
    category: "Explainer",
    description: "A smart speaker comes apart: first in its living room, then as a studio exploded view the camera walks part by part, then back together with specs and a cost-to-make estimate.",
    thumbnail: "templates/product-teardown/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      api.setProjectName("Inside the [Halo One] smart speaker");
      api.setSky("#d6cdbf");
      api.setGrid(false);
      api.setEffects([
        { type: "depth_fog", params: { color: "#d6cdbf", start: 4, end: 13, amount: 0.95 } },
        { type: "grade", params: { contrast: 0.1, saturation: 0.02, temperature: 0.05, lift: 0.01 } },
        { type: "selective_bloom", params: { strength: 0.5, radius: 0.3 } },
        { type: "vignette", params: { amount: 0.26, softness: 0.75, color: "#2a241c" } },
      ]);
      api.setSlideStyle({ background: CARD, opacity: 95, width: 34, direction: "left-to-center", position: "left", textColor: INK });

      // ── Light + floor ───────────────────────────────────────────────
      api.setLighting("studio", { center: [0, 0.4, -0.3], area: 6, azimuth: 35, elevation: 50, intensity: 0.72, envIntensity: 0.45 });
      // cool rim on the exploded view
      api.addLight("spot", { name: "Exploded rim light", color: "#dfe9ff", intensity: 0.9, position: [EX + 0.5, 2.6, -1.6], target: [EX + 0.5, EY, 0], angle: 35, penumbra: 0.8 });
      // living-room floor: photographed oak planks (Poly Haven wood_planks, CC0)
      api.addGround({ size: 80, texture: api.texture("wood_planks", { color: "#d8cbbb", roughness: 0.8 }), name: "Floor" });

      // ── The living room (assembled product): a coffee table in front of a sofa ──
      api.log("Furnishing the living room");
      await api.addModel("lib:coffee-table-modern", { name: "Coffee table", position: [0, 0, 0], rotation: [0, 90, 0] });
      await api.addModel("lib:sofa-scan", { name: "Sofa", position: [0.05, 0, -1.05] });

      // The finished speaker, built like a product render: matte cabinet, knit fabric grille,
      // one light bar on the top edge (the same parts the exploded view takes apart).
      api.log("Placing the speaker");
      var spk = api.addGroup({ name: "Halo One (assembled)", position: SPK, rotation: [0, 18, 0] });
      api.addPrimitive("box", { name: "Cabinet", parent: spk, position: [0, 0.2, 0], width: 0.31, height: 0.4, depth: 0.22, color: SHELL, roughness: 0.6 });
      // knit fabric (photographed, Poly Haven knitted_fleece, CC0), front face 0.298 x 0.384 m
      api.addPrimitive("box", { name: "Knit grille", parent: spk, position: [0, 0.197, 0.111], width: 0.298, height: 0.384, depth: 0.004, texture: api.texture("knitted_fleece", { photo: false, color: "#6a6c70", repeat: [2.5, 3.2], normalScale: 1.5 }) });
      api.addPrimitive("box", { name: "Status light (assembled)", parent: spk, position: [0, 0.4015, 0.06], width: 0.12, height: 0.003, depth: 0.01, color: "#9fe3ea", emissive: "#4fc3d0", emissiveIntensity: 2, flat: true });

      // ── The exploded view (studio pedestal) ─────────────────────────
      api.log("Laying out the exploded view");

      // assembly axis + tick marks
      api.addPrimitive("cylinder", { name: "Assembly axis", position: [MID, EY - 0.05, 0], rotation: [0, 0, 90], radius: 0.0025, height: 1.55, color: RED, flat: true, opacity: 0.85 });

      function part(i, name) {
        return api.addGroup({ name: "Part " + i + " · " + name, position: [EX + PZ[i - 1], EY, 0], rotation: [0, TURN, 0] });
      }
      function P(kind, g, o) { o.parent = g; return api.addPrimitive(kind, o); }

      // 1 · cabinet shell (open at the front, so the cut-away reads)
      var g1 = part(1, "cabinet");
      P("box", g1, { name: "Cabinet back", position: [0, 0, -0.1], width: 0.308, height: 0.4, depth: 0.014, color: SHELL, roughness: 0.55 });
      P("box", g1, { name: "Cabinet side L", position: [-0.147, 0, 0], width: 0.014, height: 0.4, depth: 0.2, color: SHELL, roughness: 0.55 });
      P("box", g1, { name: "Cabinet side R", position: [0.147, 0, 0], width: 0.014, height: 0.4, depth: 0.2, color: SHELL, roughness: 0.55 });
      P("box", g1, { name: "Cabinet top", position: [0, 0.193, 0], width: 0.308, height: 0.014, depth: 0.2, color: SHELL, roughness: 0.55 });
      P("box", g1, { name: "Cabinet bottom", position: [0, -0.193, 0], width: 0.308, height: 0.014, depth: 0.2, color: SHELL, roughness: 0.55 });
      P("box", g1, { name: "Cabinet cut edge", position: [0, 0.2005, 0.098], width: 0.31, height: 0.002, depth: 0.004, color: RED, flat: true });
      P("box", g1, { name: "Damping foam", position: [0, 0.02, -0.088], width: 0.26, height: 0.3, depth: 0.01, color: "#5d6068", roughness: 1 });
      P("cylinder", g1, { name: "Bass port tube", position: [0, -0.12, -0.05], rotation: [90, 0, 0], radius: 0.028, height: 0.1, color: "#3b3d44", roughness: 0.6 });

      // 2 · battery pack
      var g2 = part(2, "battery");
      P("box", g2, { name: "Battery cells", position: [0, -0.06, 0], width: 0.2, height: 0.09, depth: 0.045, color: "#3a3d45", roughness: 0.5 });
      P("box", g2, { name: "Battery label", position: [0, -0.06, 0.0235], width: 0.16, height: 0.06, depth: 0.002, color: OCHRE, roughness: 0.7 });
      P("box", g2, { name: "Battery connector", position: [0.11, -0.04, 0], width: 0.02, height: 0.018, depth: 0.03, color: "#efece4", roughness: 0.5 });
      P("box", g2, { name: "Adhesive strip", position: [0, -0.06, -0.025], width: 0.18, height: 0.07, depth: 0.003, color: "#e8e2cf", opacity: 0.7, roughness: 0.9 });

      // 3 · logic board
      var g3 = part(3, "logic board");
      P("box", g3, { name: "Circuit board", position: [0, 0.07, 0], width: 0.24, height: 0.16, depth: 0.004, color: PCB, roughness: 0.55 });
      P("box", g3, { name: "Processor (SoC)", position: [-0.03, 0.08, 0.005], width: 0.05, height: 0.05, depth: 0.006, color: CHIP, roughness: 0.35 });
      P("box", g3, { name: "Heat spreader", position: [-0.03, 0.08, 0.0095], width: 0.06, height: 0.06, depth: 0.002, color: METAL, metalness: 0.8, roughness: 0.3 });
      P("box", g3, { name: "Memory", position: [0.045, 0.11, 0.004], width: 0.035, height: 0.022, depth: 0.004, color: CHIP, roughness: 0.35 });
      P("box", g3, { name: "Flash storage", position: [0.045, 0.075, 0.004], width: 0.03, height: 0.02, depth: 0.004, color: CHIP, roughness: 0.35 });
      P("box", g3, { name: "Wi-Fi / Bluetooth module", position: [0.075, 0.025, 0.005], width: 0.04, height: 0.04, depth: 0.006, color: METAL, metalness: 0.85, roughness: 0.25 });
      P("box", g3, { name: "Class-D amplifier", position: [-0.075, 0.02, 0.004], width: 0.035, height: 0.03, depth: 0.004, color: CHIP, roughness: 0.35 });

      // 4 · woofer (cone opens to the front, magnet behind)
      var g4 = part(4, "woofer");
      var wy = -0.06;
      P("cylinder", g4, { name: "Woofer magnet", position: [0, wy, -0.055], rotation: [90, 0, 0], radius: 0.048, height: 0.032, color: "#4d5058", metalness: 0.6, roughness: 0.35 });
      P("cylinder", g4, { name: "Voice coil", position: [0, wy, -0.032], rotation: [90, 0, 0], radius: 0.02, height: 0.016, color: "#c58a3a", metalness: 0.6, roughness: 0.4 });
      P("cone", g4, { name: "Woofer cone", position: [0, wy, -0.005], rotation: [90, 0, 0], radiusBottom: 0.022, radiusTop: 0.1, height: 0.05, color: "#6d6760", roughness: 0.85 });
      P("torus", g4, { name: "Rubber surround", position: [0, wy, 0.02], radius: 0.104, radiusTubular: 0.008, color: "#18191c", roughness: 0.9 });
      P("torus", g4, { name: "Basket rim", position: [0, wy, 0.016], radius: 0.118, radiusTubular: 0.004, color: METAL, metalness: 0.8, roughness: 0.3 });
      P("sphere", g4, { name: "Dust cap", position: [0, wy, 0.0], radius: 0.03, scale: [1, 1, 0.45], color: "#2a2c31", roughness: 0.6 });

      // 5 · tweeter + microphone / LED board
      var g5 = part(5, "tweeter and mics");
      P("cylinder", g5, { name: "Mic & LED board", position: [0, 0.13, -0.01], rotation: [90, 0, 0], radius: 0.065, height: 0.004, color: "#24412f", roughness: 0.6 });
      P("sphere", g5, { name: "Tweeter dome", position: [0, 0.13, 0.0], radius: 0.022, scale: [1, 1, 0.55], color: "#c9ccd1", metalness: 0.7, roughness: 0.25 });
      P("torus", g5, { name: "Tweeter faceplate", position: [0, 0.13, 0.0], radius: 0.03, radiusTubular: 0.005, color: "#2a2b30", roughness: 0.5 });
      for (var m = 0; m < 4; m++) {
        var am = (m / 4) * Math.PI * 2 + Math.PI / 4;
        P("cylinder", g5, { name: "Microphone " + (m + 1), position: [Math.cos(am) * 0.05, 0.13 + Math.sin(am) * 0.05, -0.006], rotation: [90, 0, 0], radius: 0.006, height: 0.006, color: METAL, metalness: 0.8, roughness: 0.3 });
      }
      // the twelve LEDs, drawn as one glowing ring
      P("torus", g5, { name: "LED ring (12 LEDs)", position: [0, 0.13, -0.004], radius: 0.062, radiusTubular: 0.0035, color: "#9fe3ea", emissive: "#4fc3d0", emissiveIntensity: 2.2 });

      // 6 · front grille + light bar
      var g6 = part(6, "front grille");
      P("box", g6, { name: "Grille frame", position: [0, 0, 0], width: 0.308, height: 0.4, depth: 0.012, color: "#1f2024", opacity: 0.88, roughness: 0.95 });
      P("torus", g6, { name: "Woofer opening", position: [0, -0.06, 0.007], radius: 0.106, radiusTubular: 0.003, color: "#55585f", roughness: 0.5 });
      P("torus", g6, { name: "Tweeter opening", position: [0, 0.13, 0.007], radius: 0.032, radiusTubular: 0.003, color: "#55585f", roughness: 0.5 });
      P("box", g6, { name: "Light bar", position: [0, 0.185, 0.008], width: 0.12, height: 0.006, depth: 0.004, color: "#9fe3ea", emissive: "#4fc3d0", emissiveIntensity: 2.2 });

      // Labels: addLabel's panel is at least 0.5 × 0.3 m, far too big at product
      // scale, so each label sits in a group scaled down 10×.
      function smallLabel(text, pos, size, maxWidth, color, bg, name) {
        var g = api.addGroup({ name: name, position: pos, scale: [0.1, 0.1, 0.1] });
        return api.addLabel(text, { parent: g, position: [0, 0, 0], size: size * 10, maxWidth: maxWidth * 10, color: color, background: bg, face: "camera" });
      }

      // Labels with short leader lines above each part
      var labels = [
        "1  Cabinet + bass port",
        "2  Battery [5,200 mAh]",
        "3  Logic board",
        "4  Woofer [165 mm]",
        "5  Tweeter + 4 mics",
        "6  Front grille",
      ];
      labels.forEach(function (t, i) {
        var top = i === 0 ? EY + 0.2 : i === 1 ? EY - 0.01 : i === 2 ? EY + 0.15 : i === 3 ? EY + 0.065 : i === 4 ? EY + 0.2 : EY + 0.2;
        var ly = EY + 0.34 + (i % 2) * 0.07;
        api.addPrimitive("cylinder", { name: "Leader " + (i + 1), position: [EX + PZ[i], (top + ly) / 2, 0], radius: 0.0012, height: ly - top - 0.012, color: INK, flat: true, opacity: 0.8 });
        smallLabel(t, [EX + PZ[i], ly, 0], 0.017, 0.3, INK, CARD, "Label · part " + (i + 1));
      });

      // ── Camera helpers ──────────────────────────────────────────────
      // Captions dock left, so each station aims a little LEFT of its subject:
      // the subject lands right of centre, beside the card.
      function aim(cam, subject, shift) {
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        var rx = -fz / h, rz = fx / h; // camera right on the ground plane
        return [subject[0] - rx * shift, subject[1], subject[2] - rz * shift];
      }
      function key(cam, subject, shift, frame) {
        var k = { position: cam, lookAt: aim(cam, subject, shift || 0) };
        if (frame != null) k.frame = frame;
        return k;
      }

      // ── Camera paths ────────────────────────────────────────────────
      api.log("Generating camera paths");
      var S = [SPK[0], SPK[1] + 0.2, SPK[2]];
      api.addCameraPath("Assembled", {
        type: "keyframes", frames: 360, ease: "inOut",
        keys: [
          key([1.45, 1.25, 1.95], [0.0, 0.45, -0.45], 0.45, 0),
          key([1.45, 1.25, 1.95], [0.0, 0.45, -0.45], 0.45, 50),
          key([0.75, 0.85, 1.05], S, 0.22, 140),
          key([-0.6, 0.62, 0.62], S, 0.16, 230),
          key([0.05, 0.95, 0.62], [SPK[0], SPK[1] + 0.25, SPK[2]], 0.16, 320),
          key([0.05, 0.95, 0.62], [SPK[0], SPK[1] + 0.25, SPK[2]], 0.16, 360),
        ],
      });
      var SL_A = [
        { frame: 8, duration: 80, html: "<h2>A box that listens</h2><p>The [Halo One] is [40 cm] tall and weighs [4.2 kg]. In a living room it passes for an ordinary bookshelf speaker.</p>" },
        { frame: 108, duration: 70, html: "<p>The front is a knit fabric grille: <strong>acoustically transparent</strong>, so sound passes through it while fingerprints and dust do not.</p>" },
        { frame: 198, duration: 66, html: "<p>A thin light bar along the top edge is the only sign that it is <em>listening</em>. It glows when the wake word is heard.</p>" },
        { frame: 284, duration: 72, html: "<p>Eight screws, two ribbon cables and one glued gasket hold it together. <strong>Scroll on to take it apart.</strong></p>" },
      ];
      api.addSlides("Assembled", SL_A);

      // B · the exploded view, station by station (back to front)
      function station(i) {
        var x = EX + PZ[i];
        var cam = [x + 0.1, EY + 0.24, 0.6];
        return { position: cam, lookAt: aim(cam, [x, EY + 0.03, 0], 0.12) };
      }
      var EXP_A = [MID + 0.3, EY + 0.3, 0.95];
      var EXP_B = [MID - 0.3, EY + 0.32, 0.95];
      api.addCameraPath("Exploded view", {
        type: "keyframes", frames: 560, ease: "inOut",
        keys: [
          { position: EXP_A, lookAt: aim(EXP_A, [MID, EY + 0.05, 0], 0.22) },
          station(0), station(1), station(2), station(3), station(4), station(5),
          { position: EXP_B, lookAt: aim(EXP_B, [MID, EY + 0.05, 0], 0.22) },
        ],
      });
      // keys are evenly spaced: 560 / 7 = 80 frames apart; the camera settles on each key
      var K = 80;
      var SL_B = [
        { frame: 4, duration: 34, html: "<h2>Six layers</h2><p>Pulled apart along the red line, back to front.</p>" },
        { frame: K - 22, duration: 58, html: "<h2>1 · The cabinet</h2><p>A moulded shell with foam damping and a <strong>bass port</strong>: a tuned tube that lets the air inside reinforce the lowest notes.</p>" },
        { frame: 2 * K - 22, duration: 58, html: "<h2>2 · The battery</h2><p>A [5,200 mAh] lithium-ion pack gives about [12 hours] of music. It is <em>glued</em> to the cabinet — the main reason repair scores for speakers like this stay low.</p>" },
        { frame: 3 * K - 22, duration: 58, html: "<h2>3 · The logic board</h2><p>A quad-core processor, [2 GB] of memory, [8 GB] of storage and a Wi-Fi/Bluetooth module. The amplifier sits on the same board.</p>" },
        { frame: 4 * K - 22, duration: 58, html: "<h2>4 · The woofer</h2><p>A [165 mm] cone, driven by a neodymium magnet and a copper voice coil. It is the single most expensive part after the chips.</p>" },
        { frame: 5 * K - 22, duration: 58, html: "<h2>5 · Tweeter and mics</h2><p>A silk-dome tweeter for the highs, ringed by <strong>four microphones</strong> that work out where you are in the room, and twelve LEDs.</p>" },
        { frame: 6 * K - 22, duration: 58, html: "<h2>6 · The front grille</h2><p>Fabric over a plastic frame, with the light bar on top. A physical switch behind it cuts power to the mics — a privacy feature, not a software promise.</p>" },
      ];
      api.addSlides("Exploded view", SL_B);

      // C · back together: from the exploded view to the finished product
      var END = [0.12, 0.82, 0.72];
      api.addCameraPath("Back together", {
        type: "keyframes", frames: 330, ease: "inOut",
        keys: [
          // hold on the six layers while the first caption is read, then fly back to the room
          { position: EXP_B, lookAt: aim(EXP_B, [MID, EY + 0.05, 0], 0.22), frame: 0 },
          { position: EXP_B, lookAt: aim(EXP_B, [MID, EY + 0.05, 0], 0.22), frame: 105 },
          { position: [1.9, 1.35, 2.3], lookAt: aim([1.9, 1.35, 2.3], [0.0, 0.45, -0.45], 0.45), frame: 185 },
          { position: [0.8, 1.0, 1.35], lookAt: aim([0.8, 1.0, 1.35], S, 0.2), frame: 255 },
          { position: END, lookAt: aim(END, [SPK[0], SPK[1] + 0.22, SPK[2]], 0.15), frame: 330 },
        ],
      });
      var SL_C = [
        { frame: 12, duration: 88, html: "<p>Six layers, about <strong>[160] components</strong> in all, assembled in [14] minutes on a production line in [Shenzhen].</p>" },
        { frame: 185, duration: 62, html: "<p>Put back together and set on a coffee table, almost none of it is visible. The design is about <em>hiding</em> the machine.</p>" },
        { frame: 262, duration: 64, html: "<h2>[$199] in the shop</h2><p>So what does it cost to make? Our estimate is below.</p>" },
      ];
      api.addSlides("Back together", SL_C);

      // ── Article ─────────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Teardown",
        title: "What's inside a [$199] smart speaker",
        dek: "We took the [Halo One] apart, layer by layer, to see what you are paying for — and what it costs to make.",
        byline: "By [Reporter Name] and [Graphics Editor] · [Month Day, Year]",
        background: PAPER,
      });
      await api.addSection("text", {
        title: "A small box, a big business",
        html:
          "<p>Smart speakers sit in [one in three] living rooms, yet few owners have seen what is inside. The [Halo One], launched by [Company] in [year], is one of the best sellers in its class.</p>" +
          "<p>We bought one at retail, took it apart with a heat gun and a set of precision screwdrivers, and identified every major part with the help of [an independent teardown lab]. Here is the finished product first, where most people meet it: on the coffee table.</p>",
        background: CARD,
      });
      await api.addSection("3d", { title: "The finished product", path: "Assembled", height: paceVh(360, SL_A), withSlides: true });
      await api.addSection("text", {
        title: "How we took it apart",
        html:
          "<p>The fabric grille pops off with a plastic spudger. Behind it, <strong>eight Torx screws</strong> release the front baffle; two ribbon cables connect the boards. The battery took the longest: it is glued to the cabinet and had to be warmed and pried free.</p>" +
          "<p>In the view below, every part is pulled forward along the speaker's own axis — the red line — in the order it came out. Scroll to walk along it.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Layer by layer", path: "Exploded view", height: paceVh(560, SL_B), withSlides: true });
      await api.addSection("hotspot", {
        title: "The parts at a glance",
        imageUrl: api.url("thumb.png"),
        background: PAPER,
        hotspots: [
          { x: 0.27, y: 0.5, type: "info", title: "Cabinet", text: "Moulded shell with foam damping and a tuned bass port." },
          { x: 0.44, y: 0.56, type: "info", title: "Battery", text: "[5,200 mAh], glued in place. Replacing it means a full teardown." },
          { x: 0.51, y: 0.5, type: "info", title: "Logic board", text: "Processor, memory, storage, wireless and amplifier on one board." },
          { x: 0.6, y: 0.55, type: "info", title: "Woofer", text: "The [165 mm] driver: cone, voice coil and neodymium magnet." },
          { x: 0.71, y: 0.56, type: "info", title: "Tweeter + mics", text: "Silk dome tweeter, four far-field microphones and twelve LEDs." },
          { x: 0.8, y: 0.53, type: "info", title: "Front grille", text: "Knit fabric over a plastic frame, with the light bar along the top." },
        ],
      });
      await api.addSection("3d", { title: "Back together", path: "Back together", height: paceVh(330, SL_C), withSlides: true });
      await api.addSection("text", {
        title: "Specifications",
        html:
          "<ul>" +
          "<li><strong>Size:</strong> [31] × [40] × [22 cm]; [4.2 kg]</li>" +
          "<li><strong>Speakers:</strong> [165 mm] woofer, [25 mm] silk-dome tweeter, rear bass port; [60 W] class-D amplifier</li>" +
          "<li><strong>Processor:</strong> quad-core [ARM Cortex-A55], [2 GB] RAM, [8 GB] flash</li>" +
          "<li><strong>Microphones:</strong> four far-field mics with a hardware mute switch</li>" +
          "<li><strong>Connectivity:</strong> Wi-Fi 6, Bluetooth 5.3, [USB-C] power</li>" +
          "<li><strong>Battery:</strong> [5,200 mAh] lithium-ion, about [12 h] playback</li>" +
          "<li><strong>Materials:</strong> [recycled] polyester knit, ABS/PC cabinet, aluminium heat spreader</li>" +
          "</ul>",
        background: CARD,
      });
      await api.addSection("text", {
        title: "What it costs to make",
        html:
          "<p>Our estimate of the bill of materials, based on [component distributor] list prices at volume and [industry analyst] figures. Assembly, packaging and freight are added at the end.</p>" +
          "<ul>" +
          "<li><strong>Logic board</strong> (processor, memory, storage, wireless): <strong>[$24.50]</strong></li>" +
          "<li><strong>Woofer and tweeter:</strong> [$11.20]</li>" +
          "<li><strong>Battery pack:</strong> [$6.10]</li>" +
          "<li><strong>Microphone and LED board:</strong> [$3.80]</li>" +
          "<li><strong>Cabinet, grille and foam:</strong> [$9.40]</li>" +
          "<li><strong>Screws, cables, adhesives:</strong> [$1.80]</li>" +
          "<li><strong>Assembly, test, packaging, freight:</strong> [$10.70]</li>" +
          "</ul>" +
          "<h3>Total: about [$67.50] — roughly [34] percent of the [$199] shelf price.</h3>" +
          "<p>The rest pays for software, cloud services, marketing, retailer margins and warranty returns. [Company] did not respond to a request for comment on the estimate.</p>" +
          "<p><em>Methodology: costs are estimates for components bought in quantities of [one million] units and exclude research and development. Prices rounded to the nearest 10 cents.</em></p>" +
          "<p><small>3D models: sofa and coffee table from Poly Haven (CC0); the speaker and its parts are drawn for this story.</small></p>",
        background: "#ffffff",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card    – headline, one-sentence dek, byline; picture = the product at home (replace it)
     *  2 Why it matters – one paragraph: the product, why readers should care, how you took it apart
     *  3 The parts     – hotspots: ONE picture of the parts laid out in a row, 6 numbered dots
     *  4 What's inside – a short list of specifications
     *  5 What it costs – one bar chart (2 steps: the biggest cost, then the total vs. the price)
     *  6 Closing       – last line; picture = the product back in one piece (replace it)
     * Pictures are named slots (hero, parts, closing): templates/2D-PICTURES.json, else the 3D still /
     * drawing. The studio marks template pictures "Replace this picture" (click it in the preview).
     * The numbers in the chart are EXAMPLE numbers, marked as such.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "product-teardown");
      S.clear();
      if (!S.filled) api.setProjectName("What's inside the [product name]");
      await S.title({
        kicker: "Teardown",
        title: "What's inside the [product name]",
        dek: "[One sentence: what you took apart and what readers will learn, e.g. what it really costs to make.]",
        byline: "By [Reporter name] · [Month day, year]",
      }, "your best photo of the product where people use it");

      S.text("Why it matters",
        "<p>[Name the product and why readers should care, in one sentence.]</p>" +
        "<p>[How you took it apart and who helped you identify the parts, in one or two sentences.]</p>",
        { from: 0 });

      var parts = [
        ["Cabinet", "[What this part is and what it does, in one or two sentences, e.g. a moulded shell with a tuned bass port for deeper sound.]", 170, 390],
        ["Battery", "[What it is, how long it lasts, and whether it can be replaced, e.g. glued in place, so a new one means a full teardown.]", 327, 438],
        ["Logic board", "[The chips: processor, memory, storage, wireless. Name the maker if you know it.]", 430, 318],
        ["Woofer", "[The main speaker: its size and why it matters for the sound.]", 566, 440],
        ["Tweeter and mics", "[The small speaker for high notes and the microphones that listen. How many, and what they do.]", 684, 282],
        ["Front grille", "[What covers the front and anything hidden behind it, e.g. a privacy switch.]", 800, 380],
      ];
      // picture slot "parts" (templates/2D-PICTURES.json), else the drawn exploded view
      var P = await S.pic("parts", function () { return S.drawing(explodedSVG({ labels: false })); }, "your photo of the parts laid out in a row");
      S.block("hotspots", {
        src: P.src,
        alt: P.alt,
        credit: P.credit,
        caption: "[Replace this picture with your own photo, then drag each numbered dot onto its part.]",
        spots: S.spots(P, parts.map(function (p) { return { x: Math.round((p[2] / 960) * 1000) / 1000, y: Math.round((p[3] / 600) * 1000) / 1000, title: p[0], text: p[1] }; })),
      }, "The parts, one by one", "<p>[One sentence on what the picture shows.] Tap or click a number to read about each part.</p>");

      S.text("What's inside",
        "<ul>" +
        "<li><strong>Size and weight:</strong> [e.g. 31 × 40 × 22 cm, 4.2 kg]</li>" +
        "<li><strong>Sound:</strong> [speakers and amplifier, e.g. 165 mm woofer, 25 mm tweeter, 60 W]</li>" +
        "<li><strong>Brain:</strong> [processor, memory, storage]</li>" +
        "<li><strong>Battery:</strong> [capacity and hours of use]</li>" +
        "<li><strong>Made of:</strong> [main materials, and where it is assembled]</li>" +
        "</ul>",
        { from: 1 });

      // EXAMPLE numbers (a fictional speaker): replace them with your own estimate and its source
      var BOM = [["Logic board", 24.5], ["Speakers", 11.2], ["Assembly, freight", 10.7], ["Cabinet, grille", 9.4], ["Battery", 6.1], ["Mics, lights", 3.8]];
      S.block("chartSteps", {
        type: "bar",
        options: { prefix: "$", decimals: 2, source: "[Who estimated the costs, e.g. a teardown lab or an industry analyst]" },
        caption: "[Example numbers: replace them with yours.] [How you estimated, e.g. list prices for one million units, without research and development.]",
        steps: [
          { title: "[Cost of each part, in dollars]", data: BOM, highlight: "Logic board", text: "<p>[Which part costs the most, and why.]</p>" },
          { title: "[Total: about $67.50 of a $199 price]", data: BOM, highlight: [], text: "<p>[The total, and what share of the shop price it is. Say what the rest of the price pays for.]</p>" },
        ],
      }, "What it costs to make", "<p>[One sentence: how much it costs to make, compared with the price in the shop.]</p>");

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>",
        "your photo of the product back in one piece");
    },
  });

  // The exploded drawing (side section), the 2D sample picture of the parts (the hotspots carry the
  // numbers, so it is drawn without labels and without the closed box). Ids: axis, ends, p1…p6.
  var PARTS2D = ["Cabinet", "Battery", "Logic board", "Woofer", "Tweeter + mics", "Grille"];
  function explodedSVG(o) {
    o = o || {};
    var F = "font-family=\"Helvetica Neue, Helvetica, Arial, sans-serif\"";
    function label(i, x, row, topY) {
      if (o.labels === false) return "";
      var y = row ? 150 : 92;
      return '<line x1="' + x + '" y1="' + (y + 14) + '" x2="' + x + '" y2="' + (topY - 8) + '" stroke="' + INK + '" stroke-width="2"/>' +
        '<circle cx="' + x + '" cy="' + (y - 10) + '" r="19" fill="' + RED + '"/>' +
        '<text x="' + x + '" y="' + (y - 1) + '" ' + F + ' font-size="24" font-weight="700" fill="#fff" text-anchor="middle">' + i + "</text>" +
        '<text x="' + (x + 26) + '" y="' + (y - 1) + '" ' + F + ' font-size="30" font-weight="700" fill="' + INK + '">' + PARTS2D[i - 1] + "</text>";
    }
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" role="img" aria-label="Exploded view of the speaker: six parts along an axis, back to front">';
    s += '<rect width="960" height="600" fill="' + CARD + '"/>';
    // closed speaker
    if (o.closed) s += '<g id="closed"><rect x="380" y="200" width="200" height="320" rx="22" fill="' + SHELL + '"/>' +
      '<rect x="566" y="206" width="16" height="308" rx="6" fill="#3a3c42"/><rect x="580" y="214" width="6" height="56" fill="#4fc3d0"/>' +
      '<text x="480" y="568" ' + F + ' font-size="28" fill="' + INK + '" text-anchor="middle">Side view, closed · front →</text></g>';
    // axis
    s += '<line id="axis" x1="60" y1="380" x2="900" y2="380" stroke="' + RED + '" stroke-width="4"/>';
    s += '<g id="ends" ' + F + ' font-size="24" fill="#6b6358"><text x="60" y="560">← BACK</text><text x="900" y="560" text-anchor="end">FRONT →</text></g>';
    // 1 cabinet
    s += '<g id="p1"><path d="M250,220 H120 a18,18 0 0 0 -18,18 V522 a18,18 0 0 0 18,18 H250" fill="none" stroke="' + SHELL + '" stroke-width="16"/>' +
      '<rect x="114" y="250" width="12" height="250" fill="#5d6068"/><rect x="124" y="470" width="80" height="28" rx="4" fill="#3b3d44"/>' + label(1, 170, 0, 212) + "</g>";
    // 2 battery
    s += '<g id="p2"><rect x="306" y="398" width="42" height="80" rx="4" fill="#3a3d45"/><rect x="348" y="408" width="5" height="60" fill="' + OCHRE + '"/>' +
      '<rect x="300" y="404" width="5" height="68" fill="#e8e2cf"/>' + label(2, 326, 1, 396) + "</g>";
    // 3 logic board
    s += '<g id="p3"><rect x="420" y="258" width="8" height="140" fill="' + PCB + '"/><rect x="428" y="290" width="8" height="44" fill="' + CHIP + '"/>' +
      '<rect x="436" y="293" width="4" height="38" fill="' + METAL + '"/><rect x="428" y="345" width="7" height="22" fill="' + CHIP + '"/><rect x="428" y="262" width="10" height="16" fill="#2b4f8a"/>' + label(3, 428, 0, 252) + "</g>";
    // 4 woofer
    s += '<g id="p4"><rect x="500" y="404" width="30" height="72" rx="4" fill="#4d5058"/><rect x="530" y="420" width="16" height="40" fill="#c58a3a"/>' +
      '<path d="M546,418 L596,330 L596,550 L546,462 Z" fill="#6d6760"/><circle cx="598" cy="330" r="8" fill="#18191c"/><circle cx="598" cy="550" r="8" fill="#18191c"/>' +
      '<path d="M552,425 a16,16 0 0 1 0,30" fill="#2a2c31"/>' + label(4, 560, 1, 322) + "</g>";
    // 5 tweeter + mics
    s += '<g id="p5"><rect x="676" y="226" width="8" height="112" fill="#24412f"/><path d="M684,262 a20,20 0 0 1 0,40" fill="#c9ccd1"/>' +
      '<circle cx="688" cy="236" r="5" fill="' + METAL + '"/><circle cx="688" cy="328" r="5" fill="' + METAL + '"/><circle cx="687" cy="250" r="4" fill="#4fc3d0"/><circle cx="687" cy="314" r="4" fill="#4fc3d0"/>' + label(5, 680, 0, 220) + "</g>";
    // 6 grille
    s += '<g id="p6"><rect x="790" y="220" width="16" height="320" rx="5" fill="#1f2024"/><rect x="806" y="226" width="6" height="56" fill="#4fc3d0"/>' +
      '<path d="M792,250 h12 M792,280 h12 M792,310 h12 M792,340 h12 M792,370 h12 M792,400 h12 M792,430 h12 M792,460 h12 M792,490 h12" stroke="#3a3c42" stroke-width="3"/>' + label(6, 798, 1, 214) + "</g>";
    return s + "</svg>";
  }
})();
