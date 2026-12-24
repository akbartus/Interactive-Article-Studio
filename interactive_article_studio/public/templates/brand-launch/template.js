/* templates/brand-launch/template.js — "Brand launch".
 *
 * A product launch story for fictional over-ear headphones, [Halo Studio].
 *   STUDIO  the hero headphones (library "headphones", real size) on a white plinth, a
 *           detail copy carrying the feature callouts (dot, leader line, camera-facing
 *           label), the companion app on a phone, and a colour bar: four tinted copies on
 *           smaller plinths. Launch day is a slow push-in on the hero.
 * Mood "clean-product": studio HDRI light (studio_small_08), soft contact shadows, neutral
 * backdrop; a gentle depth of field that the rack-focus shot drives.
 * Cinematic shots (ias-cinema): reveal-orbit on the hero, rack-focus from the headphones
 * to the app, truck along the colour bar; launch day is a keyframed push-in. One keyframe path walks
 * the feature callouts station by station. Plain JavaScript, classic script; uses only api.*.
 *
 * SIMPLIFIED (the product is the hero):
 *  kept    hero headphones + plinth ("The reveal"), detail copy + 5 callouts ("Up close", one
 *          caption each), phone + app plinth + label ("The app"), 4 colour copies + plinths +
 *          swatches + names ("Four colours", one caption each).
 *  removed the launch-stage set: 18 audience people, stage model, 9x display copy, stage halo,
 *          2 light columns, stage key light (launch day is now the product itself); the glowing
 *          plinth ring and floating "halo" ring (ornament, no caption), 6 fake "base shadow"
 *          discs (real shadows now), rim / top / kicker lights (the studio preset already has a
 *          key, fill and rim), emissive bloom and sharpen passes.
 *  needed  a realistic PBR over-ear headphones model would lift this most (the library copy
 *          is a low-poly CC0 model); see the report / ASSETS.md.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var INK = "#1b1a17";
  var PAPER = "#f4efe6";
  var RED = "#d6452f";
  var TEAL = "#2e8c99";
  var OCHRE = "#c99a2e";
  var WHITE = "#e9e8e4";
  var CARD = "#ffffff";

  var PLINTH_H = 0.95; // hero plinth top (m)
  var HERO = [0, PLINTH_H, 0];
  var PHONE = [0.42, 0, -0.62]; // app plinth (behind, right)
  var PHONE_H = 1.08;
  var VAR_Z = 0.15, VAR_X0 = 1.7, VAR_DX = 0.48, VAR_H = 0.8; // colour bar
  var DET = [-1.6, 0, -0.2]; // detail station: a second copy carries the feature callouts

  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }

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


  // ── 2D helpers ─────────────────────────────────────────────────────────
  // Where 3D points land in a still taken from `pose` ({position, lookAt}): [{x, y}] in 0..1.
  function projector(pose, fov, aspect) {
    if (!window.THREE) return null;
    var cam = new THREE.PerspectiveCamera(fov || 80, aspect || 1.6, 0.01, 1000);
    cam.position.set(pose.position[0], pose.position[1], pose.position[2]);
    cam.lookAt(pose.lookAt[0], pose.lookAt[1], pose.lookAt[2]);
    cam.updateMatrixWorld(true);
    return function (p) {
      var v = new THREE.Vector3(p[0], p[1], p[2]).project(cam);
      return { x: Math.round(((v.x + 1) / 2) * 1000) / 1000, y: Math.round(((1 - v.y) / 2) * 1000) / 1000 };
    };
  }
  function storyFov() {
    var el = document.querySelector("[scroll-animator]");
    var c = el && el.getAttribute && el.getAttribute("camera");
    return (c && +c.fov) || 80;
  }

  IAS.templates.register({
    id: "brand-launch",
    title: "Product launch",
    category: "Marketing",
    description: "Meet a new product: a studio reveal of the hero on its plinth, feature callouts, the companion app, every colour side by side, then launch day, price and a call to action.",
    thumbnail: "templates/brand-launch/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 12,
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card     – product name, one-line promise, byline; picture = the product (replace it)
     *  2 Intro          – one paragraph: what it is and who it is for
     *  3 Up close       – the main block: ONE product picture with 5 numbered details (hotspots)
     *  4 By the numbers – four key figures, no count-up
     *  5 Price and availability – price, date, where to buy, the call to action
     *  6 Closing        – last line; picture (replace it)
     * [Halo Studio] is a fictional product: every figure is a placeholder.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "brand-launch");
      S.clear();
      if (!S.filled) api.setProjectName("Meet [product name]");
      await S.title({
        kicker: "New · [Brand]",
        title: "Meet [product name]",
        dek: "[One sentence: what it is and the one thing that makes it different.]",
        byline: "[Brand or reporter name] · [Month day, year]",
      }, "Your best photo of the product.");

      S.text("[Why we made it]",
        "<p>[What the product is, who it is for and what problem it solves, in two or three sentences.]</p>",
        { from: 0 });

      // up close: five dots projected from the callout points onto a still of the hero
      var poseC = { position: [0.05, PLINTH_H + 0.2, 0.31], lookAt: [0.0, PLINTH_H + 0.12, 0] };
      // picture slot "main" (templates/2D-PICTURES.json), else a still of the 3D scene
      var PIC = await S.pic("main", function () { return S.still(poseC); }, "your close-up photo of the product");
      var P = PIC.json ? null : projector(poseC, storyFov(), 1.6);
      var pts = [[0.085, 0.07, 0.04], [-0.09, 0.09, 0.03], [0.0, 0.195, 0.0], [0.1, 0.11, -0.02], [-0.095, 0.16, 0.0]];
      var notes = [
        ["Cushions", "[What this detail is and why it matters, in one or two sentences, e.g. memory foam that seals without squeezing.]"],
        ["Microphones", "[What they do, with one number, e.g. noise cancelling of up to 35 dB.]"],
        ["Battery", "[How long it lasts and how fast it charges.]"],
        ["Touch controls", "[How you use it, e.g. swipe for volume, tap to pause.]"],
        ["Hinge", "[A design detail readers will notice, e.g. folds flat into a thin case.]"],
      ];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.credit,
        caption: "[Replace this picture with your own close-up, then drag each numbered dot onto its detail.]",
        spots: S.spots(PIC, pts.map(function (q, i) {
          var xy = P ? P([q[0], PLINTH_H + q[1], q[2]]) : { x: 0.2 + i * 0.15, y: 0.5 };
          return { x: xy.x, y: xy.y, title: notes[i][0], text: notes[i][1] };
        })),
      }, "Up close", "<p>[One sentence on what the picture shows.] Tap or click a number to read about each detail.</p>");

      S.block("counter", {
        count: false,
        source: "[Who measured these figures, and how]",
        items: [
          { value: 60, suffix: " h", label: "[battery life]" },
          { value: 250, suffix: " g", label: "[weight]" },
          { value: 35, suffix: " dB", label: "[noise reduction, up to]" },
          { value: 349, prefix: "$", label: "[price]" },
        ],
      }, "By the numbers", "<p>[Example numbers: replace them with your product's figures.]</p>");

      S.text("Price and availability",
        "<h3>[Product name] · [price]</h3>" +
        "<p>[Where and when readers can buy it, in one or two sentences.]</p>" +
        "<p><a href=\"[https://your-link]\"><strong>[Call to action, e.g. Pre-order now] →</strong></a></p>",
        { from: 2 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "A photo of the product in use.");
    },

    build: async function (api) {
      api.setProjectName("Meet [Halo Studio]");
      // mood first: studio light, bright seamless sky, crisp grade, white captions on the right
      api.setMood("clean-product");
      api.setSky("#dddbd5");
      api.setGrid(false);
      api.setLighting("studio", { center: [0.8, 0.9, 0], area: 7, azimuth: 35, elevation: 50, intensity: 0.6, envIntensity: 0.6, exposure: 0.85 }); // ACES: keep the white pedestals modelled
      // studio_small_08 HDRI + key/fill/rim from the preset: no extra lights
      api.setEffects([
        { type: "bokeh_dof", params: { focus: 0.75, aperture: 0.3, maxBlur: 4 } },
        { type: "grade", params: { contrast: 0.06, saturation: -0.02 } },
        { type: "vignette", params: { amount: 0.14, softness: 0.85, color: "#000000" } },
      ]);
      api.setSlideStyle({ background: CARD, opacity: 96, width: 34, direction: "right-to-center", position: "right", textColor: "#111111" });

      // ── Helpers ─────────────────────────────────────────────────────
      // addLabel's panel is at least 0.5 × 0.3 m — far too big at product scale — so
      // each small label lives in a group scaled down 10×.
      function smallLabel(text, pos, size, o) {
        o = o || {};
        var g = api.addGroup({ name: (o.name || "Label · " + text) + " (holder)", position: pos, scale: [0.1, 0.1, 0.1] });
        var mw = o.maxWidth || size * (0.58 * String(text).length + 0.6);
        return api.addLabel(text, { parent: g, position: [0, 0, 0], size: size * 10, maxWidth: mw * 10, color: o.color || INK, background: o.bg || CARD, face: "camera", name: o.name || "Label · " + text });
      }
      function plinth(name, pos, r, h) {
        var el = api.addPrimitive("cylinder", { name: name, position: [pos[0], h / 2, pos[2]], radius: r, height: h, color: WHITE, roughness: 0.4, metalness: 0, geometry: { segmentsRadial: 64 } });
        try { el.setAttribute("shadow", { cast: true, receive: true }); } catch (e) {}
      }
      // Captions dock right: aim a little RIGHT of the subject so it lands left of centre.
      function aim(cam, subject, shift) {
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        var rx = -fz / h, rz = fx / h;
        return [subject[0] + rx * shift, subject[1], subject[2] + rz * shift];
      }
      function key(cam, subject, shift, frame) {
        var k = { position: cam, lookAt: aim(cam, subject, shift || 0) };
        if (frame != null) k.frame = frame;
        return k;
      }

      // ══ STUDIO ═════════════════════════════════════════════════════
      api.log("Setting up the studio");
      api.addGround({ name: "Studio floor", size: 40, shape: "circle", color: "#d3d0c9", roughness: 0.55 });
      plinth("Hero plinth", [0, 0, 0], 0.24, PLINTH_H);
      var hero = await api.addModel("lib:headphones", { name: "[Halo Studio] (hero)", position: HERO, rotation: [0, 25, 0] });
      // the detail station: a second copy on its own plinth carries the feature callouts
      // (dot on the product, leader line, camera-facing label), so the hero stays clean
      plinth("Detail plinth", DET, 0.2, PLINTH_H);
      await api.addModel("lib:headphones", { name: "[Halo Studio] (detail)", position: [DET[0], PLINTH_H, DET[2]], rotation: [0, 25, 0] });
      function d(x, y, z) { return [DET[0] + x, PLINTH_H + y, DET[2] + z]; }
      var HC = d(0, 0.1, 0);
      var CALLOUTS = [
        { t: "Memory-foam cushions", dot: d(0.085, 0.07, 0.04), lab: d(0.3, 0.12, 0.12) },
        { t: "8 mics · adaptive ANC", dot: d(-0.09, 0.09, 0.03), lab: d(-0.32, 0.17, 0.1) },
        { t: "Battery · [60 h]", dot: d(0.0, 0.195, 0.0), lab: d(0.06, 0.3, 0.16) },
        { t: "Touch controls", dot: d(0.1, 0.11, -0.02), lab: d(0.33, 0.03, -0.1) },
        { t: "Fold-flat hinge", dot: d(-0.095, 0.16, 0.0), lab: d(-0.3, 0.3, -0.05) },
      ];
      CALLOUTS.forEach(function (c, i) {
        api.addPrimitive("sphere", { name: "Callout dot " + (i + 1), position: c.dot, radius: 0.006, color: RED, emissive: RED, emissiveIntensity: 0.4 });
        var dx = c.lab[0] - c.dot[0], dy = c.lab[1] - c.dot[1], dz = c.lab[2] - c.dot[2];
        var l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var pitch = (Math.acos(dy / l) * 180) / Math.PI, yaw = (Math.atan2(dx, dz) * 180) / Math.PI;
        api.addPrimitive("cylinder", { name: "Callout leader " + (i + 1), position: [(c.dot[0] + c.lab[0]) / 2, (c.dot[1] + c.lab[1]) / 2, (c.dot[2] + c.lab[2]) / 2], rotation: [pitch, yaw, 0], radius: 0.0012, height: l, color: INK, flat: true, opacity: 0.85 });
        smallLabel(c.t, c.lab, 0.015, { name: "Callout · " + c.t });
      });

      // the companion app: phone standing on its own plinth behind the hero
      plinth("App plinth", PHONE, 0.15, PHONE_H);
      var phone = await api.addModel("lib:smartphone", { name: "Phone with the [Halo] app", position: [PHONE[0], PHONE_H + 0.075, PHONE[2] + 0.005], rotation: [-90, -20, 0] });
      api.addPrimitive("box", { name: "Phone stand", position: [PHONE[0], PHONE_H + 0.01, PHONE[2] - 0.02], rotation: [0, -20, 0], width: 0.08, height: 0.02, depth: 0.05, color: "#2b2c30", roughness: 0.4 });
      smallLabel("[Halo] app · EQ, ANC, find my headphones", [PHONE[0], PHONE_H + 0.2, PHONE[2]], 0.016, { name: "Label · app" });

      // the colour bar: four tinted copies side by side
      var VARIANTS = [
        { name: "Copper", tint: null, swatch: "#c8743c" },
        { name: "Graphite", tint: "#5a5f6c", swatch: "#4b4f5a" },
        { name: "Rose", tint: "#ff9aa8", swatch: "#e48a92" },
        { name: "Moss", tint: "#a6d48e", swatch: "#7f9a5e" },
      ];
      for (var v = 0; v < VARIANTS.length; v++) {
        var vx = VAR_X0 + v * VAR_DX;
        plinth("Plinth · " + VARIANTS[v].name, [vx, 0, VAR_Z], 0.15, VAR_H);
        // a colour puck under each pair makes the finish read at a glance
        api.addPrimitive("cylinder", { name: "Swatch · " + VARIANTS[v].name, position: [vx, VAR_H + 0.004, VAR_Z], radius: 0.13, height: 0.008, color: VARIANTS[v].swatch, roughness: 0.4, metalness: 0.2, geometry: { segmentsRadial: 48 } });
        var vo = { name: "[Halo Studio] · " + VARIANTS[v].name, position: [vx, VAR_H + 0.008, VAR_Z], rotation: [0, 15, 0] };
        if (VARIANTS[v].tint) vo.tint = VARIANTS[v].tint;
        await api.addModel("lib:headphones", vo);
        smallLabel(VARIANTS[v].name, [vx, VAR_H - 0.12, VAR_Z + 0.16], 0.02, { name: "Label · " + VARIANTS[v].name });
      }
      var VAR_MID = [VAR_X0 + 1.5 * VAR_DX, VAR_H + 0.1, VAR_Z];

      // ── Camera paths ────────────────────────────────────────────────
      api.log("Generating camera paths");

      // 1 · The reveal
      // captions dock right, so the shot centres a point a little right of the product
      api.addShot("The reveal", "reveal-orbit", { target: { center: [0.07, PLINTH_H + 0.1, -0.025], radius: 0.16 }, frames: 360, angle: 20, sweep: 130, distance: 0.46, height: 0.05 });
      var SL_REVEAL = [
        { frame: 8, duration: 74, html: "<h2>Meet [Halo Studio]</h2><p>Our first over-ear headphones. Designed for long days, long flights and nothing in between.</p>" },
        { frame: 96, duration: 74, html: "<p>One continuous band of [recycled aluminium], cushions you forget you are wearing and <strong>silence on demand</strong>.</p>" },
        { frame: 186, duration: 74, html: "<p>[250 g]. That is lighter than a paperback — and [20 percent] lighter than the headphones they replace.</p>" },
        { frame: 276, duration: 76, html: "<p>Available in four colours from <strong>[Month Day]</strong>. Here is what is inside.</p>" },
      ];
      api.addSlides("The reveal", SL_REVEAL);

      // 2 · Up close: station by station along the callouts
      var CL = CALLOUTS.map(function (c) { return [(c.dot[0] + c.lab[0]) / 2, (c.dot[1] + c.lab[1]) / 2, (c.dot[2] + c.lab[2]) / 2]; });
      var A0 = d(0.05, 0.3, 0.7);
      api.addCameraPath("Up close", {
        type: "keyframes", frames: 480, ease: "inOut",
        keys: [
          key(A0, HC, 0.12),
          key(d(0.3, 0.14, 0.3), CL[0], 0.06),
          key(d(-0.3, 0.2, 0.3), CL[1], 0.06),
          key(d(0.06, 0.38, 0.32), CL[2], 0.06),
          key(d(0.36, 0.1, 0.06), CL[3], 0.06),
          key(d(-0.22, 0.34, 0.28), CL[4], 0.06),
        ],
      });
      // keys are evenly spaced: 480 / 5 = 96 frames apart
      var K = 96;
      var SL_CLOSE = [
        { frame: 4, duration: 50, html: "<h2>Five details</h2><p>Small things you notice on day one, and still on day five hundred.</p>" },
        { frame: K - 26, duration: 62, html: "<h2>Cushions</h2><p>Slow-recovery <strong>memory foam</strong> wrapped in [protein leather]; they seal without squeezing.</p>" },
        { frame: 2 * K - 26, duration: 62, html: "<h2>Eight microphones</h2><p>Adaptive noise cancelling listens to the room [200 times] a second and cancels up to <strong>[35 dB]</strong>.</p>" },
        { frame: 3 * K - 26, duration: 62, html: "<h2>[60 hours]</h2><p>Of playback on one charge. Five minutes on a cable adds [4 hours].</p>" },
        { frame: 4 * K - 26, duration: 62, html: "<h2>Touch controls</h2><p>Swipe the right cup for volume, tap to pause, hold to talk to your assistant.</p>" },
        { frame: 5 * K - 30, duration: 28, html: "<h2>Fold-flat hinge</h2><p>Folds into a case [3 cm] thin.</p>" },
      ];
      api.addSlides("Up close", SL_CLOSE);

      // 3 · The app: rack focus from the headphones to the phone behind them
      api.addShot("The app", "rack-focus", { target: hero, target2: phone, frames: 240, intensity: 2.6 });
      var SL_APP = [
        { frame: 8, duration: 90, html: "<h2>One app</h2><p>The headphones pair in [one tap]. Everything else lives in the [Halo] app…</p>" },
        { frame: 132, duration: 96, html: "<p>…a [10-band] EQ, noise-cancelling levels, battery health and <strong>find my headphones</strong>, with the last place they were heard.</p>" },
      ];
      api.addSlides("The app", SL_APP);

      // 4 · Four colours: truck along the colour bar
      api.addShot("Four colours", "truck", { target: { center: VAR_MID, radius: 0.9 }, frames: 320, angle: 8, distance: 0.95, height: 0.06, track: 0.9, intensity: 1.0 });
      var SL_COLOURS = [
        { frame: 8, duration: 66, html: "<h2>Copper</h2><p>The launch colour: warm anodised cups on a black band.</p>" },
        { frame: 88, duration: 66, html: "<h2>Graphite</h2><p>The quiet one, for the office and the overnight flight.</p>" },
        { frame: 168, duration: 66, html: "<h2>Rose</h2><p>Soft pink — limited to [the launch season].</p>" },
        { frame: 248, duration: 66, html: "<h2>Moss</h2><p>Deep green, dyed with [plant-based pigments].</p>" },
      ];
      api.addSlides("Four colours", SL_COLOURS);

      // 5 · Launch day: a slow push-in on the hero, from low and to its left
      var HERO_C = [0.02, PLINTH_H + 0.1, 0];
      api.addCameraPath("Launch day", {
        type: "keyframes", frames: 300, ease: "inOut",
        keys: [
          key([-0.27, PLINTH_H + 0.09, 0.33], HERO_C, 0.07),
          key([-0.2, PLINTH_H + 0.1, 0.25], HERO_C, 0.055),
          key([-0.14, PLINTH_H + 0.11, 0.19], HERO_C, 0.045),
        ],
      });
      var SL_EVENT = [
        { frame: 8, duration: 84, html: "<h2>Launch day</h2><p>[Halo Studio] was unveiled on [Month Day] in front of [400] guests in [City].</p>" },
        { frame: 112, duration: 84, html: "<p>Pre-orders opened the same evening; the first batch of [10,000] sold out in [three] hours.</p>" },
        { frame: 216, duration: 76, html: "<h2>[$349]</h2><p>In shops from <strong>[Month Day]</strong>.</p>" },
      ];
      api.addSlides("Launch day", SL_EVENT);

      // ── Article ─────────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "New · [Halo Audio]",
        title: "Meet [Halo Studio]",
        dek: "Over-ear headphones that weigh [250 g], last [60 hours] and switch the world off when you ask.",
        byline: "[Halo Audio] · [Month Day, Year]",
        background: "#f4f4f2",
      });
      await api.addSection("text", {
        title: "Quiet, finally",
        html:
          "<p>We spent [three years] on one question: what would headphones look like if you wore them <strong>all day</strong>? Not for an hour of music, but from the first train to the last call.</p>" +
          "<p>The answer is lighter, softer and quieter than anything we have made before. Scroll to see it.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "The reveal", path: "The reveal", height: paceVh(360, SL_REVEAL), withSlides: true });
      await api.addQuote({
        quote: "We kept taking things away until the only thing left was the music.",
        attribution: "[Designer Name]",
        role: "Head of Design, [Halo Audio]",
        background: "#f4f4f2",
      });
      await api.addSection("3d", { title: "Up close", path: "Up close", height: paceVh(480, SL_CLOSE), withSlides: true });
      await api.addSection("3d", { title: "The app", path: "The app", height: paceVh(240, SL_APP), withSlides: true });
      await api.addSection("3d", { title: "Four colours", path: "Four colours", height: paceVh(320, SL_COLOURS), withSlides: true });
      await api.addStats({
        title: "By the numbers",
        html: "<p>Measured by [Halo Audio] with ANC on, at [50 %] volume. Replace with your product's figures.</p>",
        background: "#1d1d1f",
        items: [
          { value: 60, suffix: " h", label: "[battery life]" },
          { value: 250, suffix: " g", label: "[weight]" },
          { value: 35, suffix: " dB", label: "[noise reduction, up to]" },
          { value: 5, suffix: " min", label: "[charge for 4 hours of music]" },
          { value: 70, suffix: "%", label: "[recycled aluminium in the band]", display: "ring" },
        ],
      });
      await api.addSection("text", {
        title: "Specifications",
        html:
          "<ul>" +
          "<li><strong>Drivers:</strong> [40 mm] dynamic, [beryllium-coated] diaphragm</li>" +
          "<li><strong>Noise cancelling:</strong> adaptive, 8 microphones, transparency mode</li>" +
          "<li><strong>Battery:</strong> [60 h] (ANC on), USB-C fast charge</li>" +
          "<li><strong>Connectivity:</strong> Bluetooth [5.4], multipoint, [LDAC / AAC], 3.5 mm cable in the box</li>" +
          "<li><strong>Weight:</strong> [250 g]</li>" +
          "<li><strong>Colours:</strong> Copper, Graphite, Rose, Moss</li>" +
          "<li><strong>In the box:</strong> fold-flat case, USB-C cable, audio cable</li>" +
          "</ul>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Launch day", path: "Launch day", height: paceVh(300, SL_EVENT), withSlides: true });
      await api.addSection("text", {
        title: "Price and availability",
        html:
          "<h3>[Halo Studio] · [$349 / €349 / £319]</h3>" +
          "<p>Pre-order today at <strong>[halo.example/studio]</strong> and in [Halo] stores. Shipping starts <strong>[Month Day]</strong> in [24] countries; Rose is available while the launch season lasts.</p>" +
          "<p><mark>Pre-order before [Month Day] and get the travel case in [leather] free.</mark></p>" +
          "<p><a href=\"[https://halo.example/studio]\"><strong>Pre-order [Halo Studio] →</strong></a></p>" +
          "<p><em>Prices, dates and figures in [brackets] are placeholders. [Halo Audio] and [Halo Studio] are fictional.</em></p>" +
          "<p><small>3D models: headphones and smartphone from the studio's CC0 model library (Poly Pizza creators CreativeTrio, smallbigsquare). Studio light: “Studio Small 08” HDRI by Sergej Majboroda (CC0, Poly Haven).</small></p>",
        background: "#f4f4f2",
      });

      await api.wait(100);
    },
  });
})();
