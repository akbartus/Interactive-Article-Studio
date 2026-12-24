/* templates/museum-object/template.js — "Object feature" (museum object story).
 *
 * One fictional painted wine jug told the way museum and newspaper art desks
 * do it: a slow orbit in a lit gallery, a close reading that stops on three
 * details (handle, painted bands, old repair), a photo with hotspots,
 * provenance, conservation and a "see it in person" note.
 * Simplified (see SIMPLIFY.md): the jug is the only object in the room — a dark
 * gallery with one back wall, its title panel and a plain plinth. The jug is a
 * library model; the plinth, wall, repair overlay and numbered detail markers are
 * simple shapes. Plain JavaScript, classic script.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // Palette
  var WALL = "#3e5759";
  var FLOOR = "#8d7f6c";
  var RED = "#d6452f";
  var PAPER = "#f7f2e8";

  // The hero jug (library "amphora", 0.70 m tall) stands on a 1 m plinth.
  // Measured on the model: belly radius 0.17 m at y 1.18, handle on the +Z side
  // between y 1.32 and 1.52, dark slip bands at y 1.15 and 1.30.
  var TOP = 1.0;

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

  // ── 2D version helper ─────────────────────────────────────────────────
  // spot2d(pose, xyz) → {x, y} 0..1: where a 3D point lands in a still taken from pose
  // (stills are 1600×1000 with an 80° vertical lens, the story camera; see templates/simple2d.js)
  var FOV2D = 80, ASPECT2D = 1.6;
  function spot2d(pose, p) {
    var e = pose.position, t = pose.lookAt;
    var f = norm([t[0] - e[0], t[1] - e[1], t[2] - e[2]]);
    var r = norm(cross(f, [0, 1, 0]));
    var u = cross(r, f);
    var d = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
    var z = dot(d, f) || 1e-6;
    var th = Math.tan((FOV2D * Math.PI) / 360);
    var x = dot(d, r) / (z * th * ASPECT2D), y = dot(d, u) / (z * th);
    return { x: Math.round((0.5 + x / 2) * 1000) / 1000, y: Math.round((0.5 - y / 2) * 1000) / 1000 };
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  IAS.templates.register({
    id: "museum-object",
    title: "Object feature",
    category: "Culture",
    description: "One object, read up close: a slow gallery orbit, a camera that stops on each detail, a photo with hotspots, provenance and conservation notes.",
    thumbnail: "templates/museum-object/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 12,
    landing: "publish",

    build: async function (api) {
      api.setProjectName("One vase, three thousand years");
      api.setSky("#211d1a");
      api.setGrid(false);
      api.setLighting("gallery", { center: [0, 1.3, 0], intensity: 1.1, envIntensity: 0.3 });
      // One warm wash on the back wall so the gallery title reads; the jug keeps the gallery key light.
      api.addLight("spot", { name: "Wall wash", position: [0, 4.4, -2.5], target: [0, 1.6, -6], color: "#ffe6c4", intensity: 8, angle: 40, penumbra: 1, decay: 1.5 });
      api.setEffects([
        { type: "grade", params: { temperature: 0.12, contrast: 0.1, saturation: -0.06, lift: 0.01 } },
        { type: "vignette", params: { amount: 0.36, color: "#120c08" } },
      ]);
      api.setSlideStyle({ background: PAPER, opacity: 95, width: 36, direction: "left-to-center", position: "right" });

      function lib(id, o) { return api.addModel("lib:" + id, o); }

      // ── Gallery: a dark room, one wall, one plinth (captions: "Gallery 12, centre plinth …
      //    alone under one light") ─────────────────────────────────────
      api.log("Building the gallery");
      // oiled timber gallery floor (photographed planks, Poly Haven wood_planks, CC0)
      api.addGround({ name: "Gallery floor", size: [16, 14], position: [0, 0, -0.5], texture: api.texture("wood_planks", { color: "#9d9a94", roughness: 0.6 }) });
      api.addPrimitive("box", { name: "Back wall", position: [0, 2.3, -6.1], width: 16, height: 4.6, depth: 0.2, color: WALL, roughness: 0.95 });
      // Wall title panel on the back wall ("Gallery 12")
      api.addPrimitive("plane", { name: "Wall panel", position: [0, 2.3, -5.99], width: 1.8, height: 0.9, color: "#f2ebdd", roughness: 0.9 });
      api.addLabel("Gallery 12\nVessels of the Bronze Age Aegean", { name: "Wall title", position: [0, 2.32, -5.95], size: 0.11, maxWidth: 1.6, color: "#1b1a17", background: "#f2ebdd" });

      // ── The jug on its plinth ──────────────────────────────────────
      api.log("Placing the object");
      // a plain painted museum plinth, 1 m high (the jug stands on TOP)
      api.addPrimitive("box", { name: "Main plinth", position: [0, TOP / 2, 0], width: 0.56, height: TOP, depth: 0.56, color: "#cfc9bf", roughness: 0.9 });
      await lib("amphora", { name: "The jug (oinochoe)", position: [0, TOP, 0], tint: "#a98e84" });

      // The old repair, drawn on the +X side of the belly: a zig-zag crack laced
      // with lead rivets (overlay shapes; swap in your own scan to show the real thing).
      function radiusAt(y) {
        var prof = [[1.04, 0.07], [1.08, 0.102], [1.12, 0.141], [1.16, 0.169], [1.2, 0.169], [1.24, 0.162], [1.28, 0.155], [1.32, 0.149]];
        for (var i = 0; i < prof.length - 1; i++) {
          if (y >= prof[i][0] && y <= prof[i + 1][0]) {
            var t = (y - prof[i][0]) / (prof[i + 1][0] - prof[i][0]);
            return prof[i][1] + t * (prof[i + 1][1] - prof[i][1]);
          }
        }
        return 0.15;
      }
      function onSurface(y, z, lift) {
        // the jug is faceted: near z = 0 the +X facet is flat, so x = radius + lift
        return [radiusAt(y) + (lift || 0.002), y, z];
      }
      var crack = [[1.1, -0.02], [1.135, 0.008], [1.17, -0.014], [1.205, 0.016], [1.24, -0.004], [1.27, 0.012]];
      for (var k = 0; k < crack.length - 1; k++) {
        var p0 = crack[k], p1 = crack[k + 1];
        var my = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
        var len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        var ang = (Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) * 180) / Math.PI;
        api.addPrimitive("box", { name: "Repair crack " + (k + 1), position: onSurface(my, mz, 0.0025), rotation: [-ang, 0, 0], width: 0.003, height: 0.003, depth: len + 0.004, color: "#2b1a10" });
        if (k % 2 === 0) {
          [-1, 1].forEach(function (sgn) {
            api.addPrimitive("sphere", { name: "Lead rivet " + (k + 1) + (sgn < 0 ? "a" : "b"), position: onSurface(my, mz + sgn * 0.022, 0.001), radius: 0.0055, color: "#5d6266", metalness: 0.6, roughness: 0.4 });
          });
        }
      }

      // Numbered detail markers (diagram): appear next to each stop of the close reading
      [["1", [0.03, 1.47, 0.28]], ["2", [-0.25, 1.31, 0.12]], ["3", [0.25, 1.2, -0.06]]].forEach(function (m) {
        // a group scaled to 1/10 keeps the label panel as small as the number itself
        var g = api.addGroup({ name: "Detail marker " + m[0] + " (pin)", position: m[1], scale: [0.1, 0.1, 0.1] });
        api.addLabel(m[0], { name: "Detail marker " + m[0], parent: g, position: [0, 0, 0], face: "camera-full", size: 0.3, maxWidth: 0.5, color: "#ffffff", background: RED });
      });

      // ── Camera paths ───────────────────────────────────────────────
      api.log("Generating camera paths");
      api.addCameraPath("Gallery orbit", {
        type: "orbit", center: [0, 1.3, 0], radiusStart: 5.2, radiusEnd: 1.7,
        heightStart: 2.2, heightEnd: 1.45, startAngle: 20, endAngle: 340, lookAt: [0, 1.3, 0], frames: 420,
      });
      var SL_ORBIT = fillSlides([
        { frame: 20, duration: 80, html: "<h2>Gallery 12, centre plinth</h2><p>Seventy centimetres of fired clay, alone under one light.</p>" },
        { frame: 125, duration: 80, html: "<p>An <strong>oinochoe</strong>, a wine jug: one strap handle, a pinched neck, a full belly built to pour at the table.</p>" },
        { frame: 230, duration: 80, html: "<p>It was thrown on a slow wheel in sections, then joined while the clay was still <em>leather-hard</em>.</p>" },
        { frame: 330, duration: 75, html: "<p>Walk around it and three details keep pulling you back. Let’s look closer.</p>" },
      ], 420);
      api.addSlides("Gallery orbit", SL_ORBIT);

      api.addCameraPath("Close reading", {
        type: "keyframes", frames: 540, ease: "inOut",
        keys: [
          { frame: 0, position: [0.2, 1.42, 2.1], lookAt: [0, 1.33, 0] },
          { frame: 120, position: [0.75, 1.55, 0.62], lookAt: [0, 1.43, 0.17] }, // 1 handle (+Z side)
          { frame: 240, position: [-0.5, 1.36, 0.58], lookAt: [0, 1.29, 0] }, // 2 painted bands
          { frame: 360, position: [0.62, 1.23, -0.05], lookAt: [0.16, 1.19, 0] }, // 3 the repair (+X side)
          { frame: 539, position: [-1.7, 1.75, 2.0], lookAt: [0, 1.3, 0] },
        ],
      });
      var SL_CLOSE = fillSlides([
        { frame: 10, duration: 70, html: "<h2>Three details</h2><p>The camera stops at each one. Keep scrolling.</p>" },
        { frame: 105, duration: 85, html: "<h2>1 · The handle</h2><p>The clay is polished smooth where thumbs gripped it. Thirty centuries of carrying, worn into one spot.</p>" },
        { frame: 225, duration: 85, html: "<h2>2 · The painted bands</h2><p>Two bands of dark slip, edged in cream, brushed on while the jug turned on the wheel. Where the wheel slowed, the line wobbles: one painter, working fast.</p>" },
        { frame: 345, duration: 85, html: "<h2>3 · The repair</h2><p>A crack crosses the band. Someone drilled the clay and laced it shut with <strong>lead rivets</strong>, probably [in antiquity].</p>" },
        { frame: 455, duration: 75, html: "<p><em>Broken, mended, buried, found: the vase was kept because it mattered.</em></p>" },
      ], 540);
      api.addSlides("Close reading", SL_CLOSE);

      // ── Article ────────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Culture · Object of the week",
        title: "One vase, three thousand years",
        dek: "A terracotta wine jug, a painter in a hurry and a crack someone refused to throw away. A close reading of the object at the centre of Gallery 12.",
        byline: "By [Your name] · Photographs: [Museum name] · [Date]",
        background: "#f4efe6",
      });

      await api.addSection("text", {
        title: "A jug for wine, a jug for the dead",
        background: "#fbf8f2",
        html:
          "<p>Most pots like this were the everyday tableware of the ancient world: thrown by the thousand, used, broken and thrown away. This one was not. It was painted with care, used for decades and repaired at least once before it was laid in a tomb on [the island of Kéros] around <strong>[1050 BCE]</strong>.</p>" +
          "<p>It came to [the Museum] in [1962]. Since then it has been studied, cleaned twice and moved to a new gallery. What follows is what three thousand years left on its surface.</p>",
      });

      await api.addSection("3d", { title: "In the round", path: "Gallery orbit", height: paceVh(420, SL_ORBIT, 420), withSlides: true });

      await api.addSection("text", {
        title: "Reading the surface",
        background: "#fbf8f2",
        html: "<p>Curators read an object the way editors read a manuscript: for the marks that were not meant to last. Scroll on to stop at each one.</p>",
      });

      await api.addSection("3d", { title: "Close reading", path: "Close reading", height: paceVh(540, SL_CLOSE, 520), withSlides: true });

      await api.addSection("hotspot", {
        title: "Look closer",
        imageUrl: api.assets.images.hero,
        background: "#211d1a",
        hotspots: [
          { x: 0.5, y: 0.17, type: "eye", title: "The rim", text: "A rolled lip, slightly oval: the potter pressed it while turning slowly. [Replace the photo with your own object image and move the markers.]", imageUrl: api.assets.images.thumbScene },
          { x: 0.67, y: 0.32, type: "info", title: "Worn handle", text: "Polished by hands. Residue analysis inside the neck found traces of [olive oil]." },
          { x: 0.5, y: 0.52, type: "info", title: "Painted bands", text: "Two bands of dark slip framed by cream lines. The same painter’s hand appears on [two jugs in Athens]." },
          { x: 0.44, y: 0.68, type: "eye", title: "Lead rivets", text: "Six drilled holes, three surviving lead clamps. X-ray shows a seventh hole that was started and abandoned.", imageUrl: api.assets.images.thumbText },
        ],
      });

      await api.addSection("text", {
        title: "Provenance: a paper trail",
        background: "#fbf8f2",
        html:
          "<p><strong>c. [1050 BCE]</strong> — Made in [a workshop on the eastern Aegean]; clay matches local sources.</p>" +
          "<p><strong>c. [1000 BCE]</strong> — Placed in a chamber tomb with two smaller jugs, already repaired.</p>" +
          "<p><strong>[1911]</strong> — Excavated by [an archaeological mission]; recorded in the dig diary as “large jar, mended”.</p>" +
          "<p><strong>[1962]</strong> — Acquired by [the Museum] with export papers from [the national antiquities service].</p>" +
          "<p><em>Gaps in the record are listed openly in the online catalogue, [accession no. 1962.14.3].</em></p>",
      });

      await api.addSection("text", {
        title: "Conservation: the crack that stayed",
        background: "#f4efe6",
        html:
          "<p>In [2019] the conservation team had a choice: remove the ancient lead rivets and close the crack invisibly, or leave the old repair as part of the object’s history. They left it.</p>" +
          "<p>“The repair is evidence,” says [Dr. Name Surname], senior conservator. “Someone valued this vase enough to fix it with metal. Hiding that would erase a chapter.”</p>" +
          "<p>The 1960s plaster fill beside the crack was replaced with a reversible, slightly paler resin, so visitors can tell old from new.</p>",
      });

      await api.addSection("text", {
        title: "See it in person",
        background: "#211d1a",
        html:
          "<p><strong>One vase, three thousand years</strong> is on view in <strong>[Gallery 12]</strong>, [Museum name], [City], until [date]. Free with admission.</p>" +
          "<p>Stand on the right side of the plinth, at eye level with the belly: the light catches the rivets there. Curator talks every [Thursday at 18:00].</p>" +
          "<p><em>3D models: “Amphora” by Bruno Oliveira (CC-BY 3.0, via Poly Pizza).</em></p>",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture = the object in its gallery (replace it)
     *  2 The object     – what it is, how old, where it came from, why it matters
     *  3 Look closer    – hotspots: ONE close photo of the object, a dot per detail (≤ 5)
     *  4 Provenance     – timeline: from maker to museum, one event at a time
     *  5 See it in person – where, when, opening hours
     *  6 Closing        – last line; picture = another view of the object (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "museum-object");
      S.clear();
      if (!S.filled) api.setProjectName("[Object name]: object of the week");
      await S.title({
        kicker: "Culture · Object of the week",
        title: "[Object name], [how old] years",
        dek: "[One sentence: what the object is and the surprising thing it tells us.]",
        byline: "By [Your name] · Photographs: [Museum name] · [Month day, year]",
      }, "Your best photo of the object in its gallery.");

      S.text("The object",
        "<p>[What the object is, how old it is and where it was made, in one or two sentences.]</p>" +
        "<p>[How it came to the museum, and why it is worth a closer look.]</p>",
        { from: 0 });

      // look closer: dots on one close photo of the jug
      var CL = { position: [0.6, 1.38, 0.6], lookAt: [0, 1.34, 0] };
      // picture slot "main" (templates/2D-PICTURES.json), else a still of the 3D scene
      var PIC = await S.pic("main", function () { return S.still(CL); }, "a close photo of your object");
      var details = [
        [[0, 1.67, 0], "Rim", "[What this detail shows, in one or two sentences, e.g. a rolled lip, pressed by the potter's thumb.]"],
        [[0.03, 1.5, 0.2], "Handle", "[What wear or marks tell us, e.g. polished smooth by hands.]"],
        [[0.12, 1.3, 0.12], "Painted bands", "[Who painted it and how we know.]"],
        [[0.17, 1.19, 0.02], "Old repair", "[What was mended, when, and why that matters.]"],
        [[0.04, 1.03, 0.06], "Foot", "[How it was made or what it stood on.]"],
      ];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.json ? PIC.credit : "Photo: [Museum name]",
        caption: "[Replace this picture with your own photo, then drag each numbered dot onto its detail.]",
        spots: S.spots(PIC, details.map(function (n) { var p = spot2d(CL, n[0]); return { x: p.x, y: p.y, title: n[1], text: n[2] }; })),
      }, "Look closer", "<p>[One sentence: what to look for.] Tap or click a number to read about each detail.</p>");

      S.block("timeline", {
        events: [
          { when: "[Date]", title: "Made", text: "[Where and by whom, and how we know.]" },
          { when: "[Date]", title: "[Used or buried]", text: "[What happened to it next.]" },
          { when: "[Date]", title: "Found", text: "[Who found or bought it, and the record they left.]" },
          { when: "[Date]", title: "Acquired", text: "[How the museum got it, with the papers that prove it.]" },
          { when: "[Date]", title: "[Conserved]", text: "[Recent work on it, if any.]" },
        ],
      }, "Provenance", "<p>[One sentence on the paper trail, including any gaps in the record.]</p>");

      S.text("See it in person",
        "<p>[Object name] is on view in <strong>[Gallery]</strong>, [Museum name], [City], until [date]. [Price or free.]</p>" +
        "<p>[One tip for visitors, e.g. where to stand to see the detail best.]</p>",
        { from: 4 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Another view of your object, or a detail.");
    },
  });

})();
