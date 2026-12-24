/* templates/article-product/template.js — "Product story".
 *
 * A text- and image-led product launch article built on the scroll-animation
 * library (ias-animate.js): a pinned hero image with copy scrolling over it,
 * feature callouts arriving one by one beside a sticky detail image, a short
 * 3D studio beat with the library speaker model, spec counters, an old-vs-new
 * design slider, a testimonial, a colourway gallery and a price / availability
 * call to action. Motion style "bold".
 *
 * The product ("Field 2" portable speaker by [Brand]) is fictional; every
 * figure in the copy is sample data. Images in img/ are generated placeholders.
 * Plain JavaScript, classic script; uses only the template api.
 *
 * SIMPLIFIED (the product is the hero) — 3D studio beat "Turn it around":
 *  kept    Field 2 in sage on its plinth (every caption), the clay Field 2 behind it
 *          ("Two make stereo"), the water bottle ("Smaller than a bottle": a realistic PBR
 *          library model, also the scale reference), the studio floor.
 *  removed the smartphone (no caption mentions it).
 *  look    studio HDRI light, soft contact shadows, satin plinth; the speaker stays a clean
 *          stand-in shape until you swap in your own product model.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f6f3ee";
  var SAGE = "#e7ece4";


  // ── 2D helpers ─────────────────────────────────────────────────────────
  // Where 3D points land in a still taken from `pose` ({position, lookAt}): {x, y} in 0..1.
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
    id: "article-product",
    title: "Product story",
    category: "Article",
    description: "A launch article for one product: pinned hero, feature callouts one by one, a 3D studio beat, spec counters, old vs new slider, testimonial and a price call to action.",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, each with [bracketed] instructions saying what to write:
     *  1 Title card     – product name + promise, dek, byline; picture = the product in use (replace it)
     *  2 Meet it        – one paragraph: what it is, who it is for
     *  3 What to look for – hotspots: ONE picture of the product, 4 numbered dots on its details
     *  4 Old vs new     – beforeAfter slider: the old model and the new one (replace both pictures)
     *  5 By the numbers – counter (no count-up) with a source line
     *  6 Price and availability – a short list
     *  7 Closing        – last line + picture (replace it)
     * The product (Field 2) and its figures are fictional sample data.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "article-product");
      var img = function (f) { return api.url("img/" + f); };
      // the product picture: a front still of the studio scene, dots projected from the 3D model
      var PL = 0.04;
      var pose = { position: [-0.03, PL + 0.16, 0.27], lookAt: [0.03, PL + 0.11, -0.03] };
      // picture slot "main" (templates/2D-PICTURES.json), else a still of the 3D scene
      var PIC = await S.pic("main", function () { return S.still(pose, { width: 2000, height: 1250 }); }, "your photo of the product, close up");
      var P = !PIC.json ? projector(pose, storyFov(), 1.6) : null;
      S.clear();
      if (!S.filled) api.setProjectName("[Brand] [Product]: product story");
      await S.title({
        kicker: "[Brand] · Product story",
        title: "[Product name]: [its promise in a few words]",
        dek: "[One sentence: what is new, and who it is for.]",
        byline: "By [Your name] · [Date]",
      }, "Your best photo of the product being used.");

      S.text("Meet [Product name]",
        "<p>[What the product is and who it is for, in one or two sentences.]</p>" +
        "<p>[The problem it solves, or what is different from the last one.]</p>",
        { from: 0 });

      var spots = [
        { p: [0, PL + 0.06, 0.044], title: "Size", text: "[How big and how heavy, compared with something readers know, e.g. smaller than a water bottle.]" },
        { p: [0.035, PL + 0.14, 0.025], title: "[Feature]", text: "[What this part does for the user, in one sentence.]" },
        { p: [0, PL + 0.192, 0.008], title: "[Feature]", text: "[What this part does for the user, in one sentence.]" },
        { p: [0.11, PL + 0.1, -0.06], title: "[Feature]", text: "[What this part does for the user, in one sentence.]" },
      ];
      var fallback = [[0.5, 0.7], [0.56, 0.45], [0.5, 0.25], [0.78, 0.5]];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.credit,
        caption: "[Replace this picture with your own photo, then drag each numbered dot onto its detail.]",
        spots: S.spots(PIC, spots.map(function (s, i) { var xy = P ? P(s.p) : { x: fallback[i][0], y: fallback[i][1] }; return { x: xy.x, y: xy.y, title: s.title, text: s.text }; })),
      }, "What to look for", "<p>[One sentence on what the picture shows.] Tap or click a number for the detail.</p>");

      var B4 = await S.pic("before", img("old.jpg"), "a photo of the old model"), AF = await S.pic("after", img("new.jpg"), "the new model, same angle and light");
      S.block("beforeAfter", {
        before: { src: B4.src, alt: B4.alt, label: "[Old model, year]" },
        after: { src: AF.src, alt: AF.alt, label: "[New model, year]" },
        start: 50,
        caption: "[What changed, in one line.]",
        credit: "Photos: [Photographer or agency]",
      }, "[Old model] vs [new model]", "<p>Drag the handle to compare.</p>");

      S.block("counter", {
        count: false,
        source: "[Who measured, e.g. the maker's own lab, month year] [Example numbers: replace them with yours.]",
        items: [
          { value: 24, suffix: " h", label: "[What the first number means, e.g. playtime at half volume]" },
          { value: 640, suffix: " g", label: "[What the second number means, e.g. weight]" },
          { value: 10, suffix: " yrs", label: "[What the third number means, e.g. years of spare parts]" },
        ],
      }, "By the numbers", "");

      S.text("Price and availability",
        "<ul><li><strong>Price:</strong> [price]</li><li><strong>On sale:</strong> [date], at [where to buy]</li><li><strong>Colours or versions:</strong> [list]</li></ul>",
        { from: 1 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "A photo of the product out in the world.");
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      api.setProjectName("[Brand] Field 2 — product story");
      await api.setMotionStyle("bold");

      // ── A small 3D studio beat: the speaker on a turntable plinth ──────────
      api.log("Setting up the studio beat");
      if (api.setMood) api.setMood("clean-product");
      api.setLighting("studio", { area: 1.2, center: [0, 0.12, 0], elevation: 52, intensity: 0.55, envIntensity: 0.55, exposure: 0.88 }); // ACES: keep the white set from washing out
      api.setSky("#e9e6e0");
      api.setGrid(false);
      api.addGround({ size: 8, color: "#dedad2", shape: "circle" });
      var PL = 0.04; // plinth top
      var plinth = api.addPrimitive("cylinder", { position: [0, PL / 2, 0], radius: 0.2, height: PL, color: "#f4f1ec", roughness: 0.45, name: "Plinth", geometry: { segmentsRadial: 64 } });
      try { plinth.setAttribute("shadow", { cast: true, receive: true }); } catch (e) {}
      // Field 2 placeholder (replace with your own product model): fabric body, rubber caps, three buttons, a loop
      function field2(x, z, body, name) {
        var g = api.addGroup({ name: name, position: [x, PL, z] });
        api.addPrimitive("cylinder", { parent: g, position: [0, 0.008, 0], radius: 0.041, height: 0.016, color: "#3b403a", roughness: 0.8 });
        api.addPrimitive("cylinder", { parent: g, position: [0, 0.095, 0], radius: 0.043, height: 0.158, color: body, roughness: 1, geometry: { segmentsRadial: 48 } });
        api.addPrimitive("cylinder", { parent: g, position: [0, 0.181, 0], radius: 0.042, height: 0.014, color: "#d9ddd4", roughness: 0.65, geometry: { segmentsRadial: 48 } });
        [-0.016, 0, 0.016].forEach(function (bx) {
          api.addPrimitive("cylinder", { parent: g, position: [bx, 0.19, 0.008], radius: 0.0065, height: 0.004, color: "#b7bdb2", roughness: 0.6 });
        });
        api.addPrimitive("torus", { parent: g, position: [0, 0.2, -0.026], rotation: [0, 90, 0], radius: 0.014, radiusTubular: 0.0035, color: "#3b403a", roughness: 0.9, geometry: { arc: 180 } });
        return g;
      }
      function shadows(g) { [].slice.call(g.querySelectorAll("[geometry]")).forEach(function (e) { try { e.setAttribute("shadow", { cast: true, receive: true }); } catch (x) {} }); }
      shadows(field2(0, 0, "#8ea488", "Field 2 (sage)"));
      shadows(field2(0.11, -0.1, "#b9765a", "Field 2 (clay)"));
      await api.addModel("lib:water-bottle", { position: [-0.12, PL, -0.07], rotation: [0, 150, 0], name: "Water bottle (for scale)" });
      api.setEffects([
        { type: "grade", params: { contrast: 0.06, saturation: -0.04, temperature: 0.03 } },
        { type: "vignette", params: { amount: 0.18, softness: 0.8 } },
      ]);
      api.setSlideStyle({ background: "#ffffff", opacity: 94, width: 36, position: "right", direction: "right-to-center", textColor: "#1b1a17" });
      api.addCameraPath("Studio turn", {
        type: "keyframes",
        frames: 420,
        ease: "inOut",
        keys: [
          { position: [-0.04, 0.24, 0.66], lookAt: [-0.01, 0.12, -0.03] },
          { position: [0.12, 0.15, 0.3], lookAt: [0, 0.13, 0] },
          { position: [0.06, 0.42, 0.13], lookAt: [0, 0.19, 0] },
          { position: [0.3, 0.17, 0.36], lookAt: [0.05, 0.12, -0.05] },
          { position: [0.0, 0.22, 0.58], lookAt: [0.0, 0.12, -0.03] },
        ],
      });
      api.addSlides("Studio turn", [
        { frame: 15, duration: 75, html: "<h2>Smaller than a bottle</h2><p>19 cm tall, 640 g: it fits a day-pack pocket.</p>" },
        { frame: 110, duration: 80, html: "<h2>Sound all round</h2><p>Three drivers face outwards, so every seat sounds the same.</p>" },
        { frame: 205, duration: 80, html: "<h2>One flat top</h2><p>Three buttons, no screen, all within reach of a thumb.</p>" },
        { frame: 300, duration: 95, html: "<h2>Two make stereo</h2><p>Pair a second Field 2 and they play left and right.</p>" },
      ]);

      // ── Article ───────────────────────────────────────────────────────────
      api.log("Writing the article");
      await api.setTitleCard({
        kicker: "[Brand] · Product story",
        title: "Field 2: a speaker built to last",
        dek: "Lighter, louder and repairable. How a small team spent two years making a portable speaker you can keep for a decade.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
      });

      // 1. Pinned hero: the image stays put while the opening copy scrolls over it
      await api.addSection("text", {
        title: "Meet Field 2",
        background: PAPER,
        height: 160,
        html:
          '<p data-anim="pinned-image"><img src="' + img("hero.jpg") + '" alt="Field 2 speaker on a rock by a mountain lake at dawn (placeholder illustration)"></p>' +
          "<p>Most portable speakers are built for one summer. The battery fades, a rubber flap tears, and the whole thing goes in a drawer.</p>" +
          "<p><strong>Field 2</strong> starts from the opposite question: what would a speaker look like if you expected to carry it for ten years?</p>" +
          "<p>The answer is smaller, softer and easier to open — and, it turns out, <mark>louder than the speaker it replaces</mark>.</p>",
      });

      // 2. Feature callouts, one by one beside a sticky detail image
      await api.addStickySplit({
        title: "Four things we changed",
        background: "#ffffff",
        media: { src: img("detail.jpg"), alt: "Close-up of the woven fabric and the three top buttons (placeholder illustration)" },
        side: "left",
        steps: [
          { html: "<h3>01 · Woven from bottles</h3><p>The jacket is knitted from yarn spun out of <span class=\"ias-count\" data-count=\"22\">22</span> recycled plastic bottles. It sheds water and dries in minutes.</p>" },
          { html: "<h3>02 · Three buttons, by feel</h3><p>Raised dots on the soft top panel let you find play and volume without looking — in a tent, in gloves, in the dark.</p>" },
          { html: "<h3>03 · A battery you can swap</h3><p>Four standard screws, no glue. A replacement cell costs [price] and takes five minutes to fit.</p>", src: img("workshop.jpg"), alt: "Designer's bench with foam prototypes (placeholder illustration)" },
          { html: "<h3>04 · Pairs with a second speaker</h3><p>Hold the pairing button on two Field 2s and they play in stereo, up to 30 m apart.</p>", src: img("in-use.jpg"), alt: "Friends around a picnic blanket with the speaker in the grass (placeholder illustration)" },
        ],
      });

      // 3. The 3D studio beat
      await api.addSection("3d", { title: "Turn it around", path: "Studio turn", height: 420 });

      // 4. Specs: exact figures, shown as they are (no count-up), with their source
      await api.addStats({
        title: "By the numbers",
        html: "<p>Peak loudness 94 dB at 1 m. Measured by [Brand] in its own lab; independent results may differ.</p>",
        background: SAGE,
        count: false,
        source: "[Brand] lab measurements and warranty terms, [month year]",
        items: [
          { value: 24, suffix: " h", label: "playtime at half volume" },
          { value: 640, suffix: " g", label: "210 g lighter than Field 1, which carried a handle and a metal grille" },
          { value: 10, suffix: " yrs", label: "of spare parts, guaranteed" },
        ],
      });

      // 5. Old vs new design
      await api.addBeforeAfter({
        title: "Field 1 vs Field 2",
        html: "<p>Same bench, same light: drag the handle to compare the 2019 original with the new design.</p>",
        background: "#ffffff",
        before: { src: img("old.jpg"), label: "Field 1 (2019)", alt: "The boxy grey Field 1 speaker (placeholder illustration)" },
        after: { src: img("new.jpg"), label: "Field 2 (2026)", alt: "The rounded fabric Field 2 speaker (placeholder illustration)" },
        start: 50,
        caption: "Gone: the handle, the metal grille and 210 g. New: a fabric loop and an all-round sound.",
      });

      // 6. Testimonial
      await api.addQuote({
        background: "#ece9e1",
        quote: "I've had it clipped to my pack for three months of trail work. It still looks new, and it outlasts my headlamp.",
        attribution: "[Name]",
        role: "Trail crew lead, [Region] — early tester",
      });

      // 7. Colourways gallery strip
      await api.addGallery({
        title: "Three colours, one jacket",
        html: "<p>Sage, clay and charcoal. Every jacket can be swapped later.</p>",
        background: PAPER,
        items: [
          { src: img("colors.jpg"), caption: "Sage, clay, charcoal" },
          { src: img("hero.jpg"), caption: "Sage at the lake" },
          { src: img("in-use.jpg"), caption: "Picnic volume: about 40%" },
          { src: img("workshop.jpg"), caption: "Foam prototypes, 2024" },
        ],
      });

      // 8. Price + availability call to action
      await api.addSection("text", {
        title: "Price and availability",
        background: "#ffffff",
        html:
          "<p><strong>Field 2</strong> costs <strong>[price]</strong> and ships from <strong>[date]</strong> in sage, clay and charcoal.</p>" +
          "<ul><li>Pre-order at <strong>[shop link]</strong> or in [Brand] stores</li><li>Two-year warranty; spare battery [price]</li><li>Trade in any old speaker for [discount] off</li></ul>" +
          '<p data-anim="fade-up"><mark>Order by [date] and the second jacket is free.</mark></p>' +
          "<p><em>Images are placeholder illustrations; replace them with your product photography. In the 3D beat, Field 2 is a simple stand-in shape: swap in your own product model. Library model: water bottle (CC0, Microsoft / Khronos glTF samples).</em></p>",
      });
    },
  });
})();
