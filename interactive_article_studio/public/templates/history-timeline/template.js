/* templates/history-timeline/template.js — "History timeline".
 *
 * A fictional harbour town ("Kelmouth") through 200 years. Five era "stations" stand along a
 * shoreline timeline whose length is true to the calendar (1.6 m per year): a fishing village
 * (1825), rail and herring (1870), the industrial harbour (1910), containers and closures (1965)
 * and the new waterfront (2025). Buildings, ships, cranes and turbines are models from the shared
 * library; the timeline ribbon, the quays and the lighthouse are simple primitives. Year labels
 * turn to face the camera. Golden light with a real sky HDRI and sea haze.
 * Plain JavaScript, classic script, api.* only.
 *
 * SIMPLIFIED (2026-11-21): the harbour and how it changes is the subject; each station keeps only
 * what its caption (or "What remains") names.
 *  Kept  · land, sea, shore edge, breakwater + lighthouse ("the lighthouse of 1851")
 *        · timeline ribbon + decade ticks + 3 century labels + 5 station markers ("one tick per
 *          decade"); one year label per station
 *        · 1825: harbourmaster's cottage, fisher's cabin, timber jetty, 2 boats, fish crate,
 *          Hale Hill windmill · 1870: stone quay, railway, customs warehouse, 2 terraces,
 *          schooner, herring drifter, barrels · 1910: deep-water quay, cannery, bonded warehouse
 *          ("wall of brick"), terrace house, coal schooner, steam drifter · 1965: berth, 11
 *          containers, one crane, container ship, council flats, closed cannery · 2025: flats,
 *          Harbour Hall, cottage museum, 2 yachts (marina), 2 offshore turbines, restored windmill
 *  Removed · 2 far headlands, 8 copse trees, 5 village trees, cow, 2 horses, ~20 townspeople
 *        · net loft, cooper's cabin, trading brig, herring shed, 1 terrace, ice works, water
 *          tower, lorry, 1 drifter, 1 crane, 14 containers, 2 lorries, 2nd tower, café + 2
 *          parasols, 5 plane trees, 1 yacht, 1 turbine (no caption names them)
 *        · the 5 red era subtitle labels (the captions carry the era names)
 *        · tilt-shift (miniature/toy look) → depth fog over the bay
 *  Look  · venice_sunset HDRI fill and sea reflections, textured coastal grass (ground.jpg),
 *          weathered brick/stone/container tints.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── 2D version helpers (used by build2d only) ───────────────────
  // One picture of the 3D scene seen from pose {position, lookAt}; null if it cannot be made.
  async function still2d(ctx, pose, opts) {
    try {
      var r = await ctx.still(fit2d(pose), opts || {});
      return typeof r === "string" ? r : (r && r.src) || null;
    } catch (e) { return null; }
  }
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
  IAS.templates.register({
    id: "history-timeline",
    title: "History timeline",
    category: "History",
    description: "A harbour town through 200 years: the camera travels a shoreline timeline, stopping at five era dioramas, then a then-and-now image and what remains today.",
    storyboard: "storyboard.svg",
    estMinutes: 20,
    landing: "publish",

    build: async function (api) {
      // ── Palette ──────────────────────────────────────────────────
      var C = {
        paper: "#f4efe6", ink: "#1b1a17", red: "#d6452f", teal: "#2e8c99", ochre: "#c99a2e",
        sea: "#2f5a63", land: "#a8a77e", sand: "#d8ccb2", stone: "#9a9385", concrete: "#b9b4aa",
        boardwalk: "#b98f5e", white: "#f7f5ef", sky: "#f0dcc0",
      };
      // 1.6 m per year, 1825 at x = 0.
      function yx(year) { return (year - 1825) * 1.6; }
      var X1 = yx(1825), X2 = yx(1870), X3 = yx(1910), X4 = yx(1965), X5 = yx(2025); // 0, 72, 136, 224, 320
      var SEA_Y = -0.6;

      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("Kelmouth: a harbour through 200 years");
      api.setSky(C.sky);
      api.setGrid(false);
      // Late-afternoon sun with the golden-hour sky (Poly Haven "venice_sunset" HDRI) as fill and
      // as the reflection on the sea; sea air fades the far shore (no tilt-shift: it made the
      // town look like a toy model).
      api.setLighting("golden", { azimuth: -55, elevation: 26, area: 380, center: [160, 0, 0], intensity: 1.0, envIntensity: 0.8 });
      api.setEffects([
        { type: "depth_fog", params: { color: "#e6d3b8", start: 90, end: 520, amount: 0.6 } },
        { type: "grade", params: { temperature: 0.08, saturation: -0.06, contrast: 0.08, lift: 0.01 } },
        { type: "vignette", params: { amount: 0.25, softness: 0.65 } },
      ]);
      api.setSlideStyle({ background: C.paper, opacity: 94, width: 34, direction: "left-to-center", position: "left", textColor: C.ink });

      function M(id, o) { return api.addModel("lib:" + id, o); }
      function P(kind, o) { return api.addPrimitive(kind, o); }
      function slab(name, x, z, w, d, y0, h, color) {
        return P("box", { name: name, position: [x, y0 + h / 2, z], width: w, height: h, depth: d, color: color, roughness: 0.95 });
      }
      // Caption timing: enough frames to read each slide at a normal scroll speed (the studio's
      // pacing model: 230 wpm, ~1.2 s per screen), capped by the next slide.
      function paced(slides, frames, vh) {
        var spf = ((100 + vh) / 100) * 1.2 / (frames - 1);
        return slides.map(function (sl, i) {
          var words = (sl.html.replace(/<[^>]+>/g, " ").match(/\S+/g) || []).length;
          var need = Math.ceil(Math.max(1.5, (words / 230) * 60) / spf) - 10;
          var next = slides[i + 1];
          var max = next ? next.frame - sl.frame - 20 : frames - sl.frame - 2;
          return Object.assign({}, sl, { duration: Math.max(30, Math.min(need, max)) });
        });
      }
      // Big labels read from 60–100 m away: build them inside a scaled group so the panel sits
      // far enough behind the text not to flicker (a label's panel is 1 cm behind its text).
      function bigLabel(text, pos, size, maxWidth, color, background, name) {
        var k = 10;
        var g = api.addGroup({ name: name + " (group)", position: pos, scale: k });
        return api.addLabel(text, { name: name, position: [0, 0, 0], size: size / k, maxWidth: maxWidth / k, color: color, background: background, face: "camera", parent: g });
      }
      function yearLabel(x, year, sub) {
        bigLabel(String(year), [x, 30, -6], 6, 20, C.ink, C.paper, "Year " + year);
      }

      // ── Land, sea, quays ─────────────────────────────────────────
      api.log("Laying the shoreline");
      // coastal grass and sand (ground.jpg, made for this template), and a sea that mirrors the sky
      api.addGround({ size: [1400, 700], position: [160, 0, 350], texture: api.url("ground.jpg"), repeat: [14, 7], roughness: 1, name: "Land" });
      api.addGround({ size: [2000, 1400], position: [160, SEA_Y, -700], color: C.sea, roughness: 0.08, name: "Sea" });
      slab("Shore edge", 160, -0.6, 900, 1.2, -1.2, 1.2, C.stone);
      // the 1825 fishing beach (photographed sand, Poly Haven coast_sand_01, CC0) west of the 1870 quay
      api.addGround({ name: "Fishing beach", size: [130, 9], position: [-15, 0.004, 4.5], texture: api.texture("coast_sand_01", { color: "#efe6d6" }) });
      // Breakwater + lighthouse (1851; "The lighthouse of 1851 still works", What remains)
      slab("Breakwater", 104, -40, 70, 4, -1.2, 2.2, C.stone);
      P("cylinder", { name: "Lighthouse", position: [136, 7, -40], radiusBottom: 2.2, radiusTop: 1.5, height: 14, color: "#ece8de", roughness: 0.7 });
      P("cylinder", { name: "Lighthouse band", position: [136, 8.5, -40], radiusBottom: 1.95, radiusTop: 1.85, height: 2.2, color: "#a8432f", roughness: 0.7 });
      P("cylinder", { name: "Lighthouse gallery", position: [136, 14.2, -40], radius: 2.0, height: 0.4, color: "#2b2a27" });
      P("cylinder", { name: "Lighthouse lantern", position: [136, 15.3, -40], radius: 1.1, height: 1.8, color: "#ffe2a0", emissive: "#ffcf6a", emissiveIntensity: 0.9 });
      P("cone", { name: "Lighthouse cap", position: [136, 16.8, -40], radiusBottom: 1.4, radiusTop: 0, height: 1.4, color: "#2b2a27" });

      // ── The timeline ribbon (to scale: "one tick per decade") ────
      api.log("Drawing the timeline");
      slab("Timeline", (yx(1815) + yx(2035)) / 2, 34, yx(2035) - yx(1815), 0.9, 0, 0.12, C.ink);
      for (var dec = 1820; dec <= 2030; dec += 10) {
        var century = dec % 100 === 0;
        slab("Tick " + dec, yx(dec), 35.2, century ? 0.6 : 0.3, century ? 3 : 1.6, 0, 0.16, century ? C.red : C.ink);
        if (century) bigLabel(String(dec), [yx(dec), 2.2, 37.5], 1.3, 6, C.ink, C.paper, "Century " + dec);
      }
      [X1, X2, X3, X4, X5].forEach(function (x, i) {
        P("cylinder", { name: "Station marker " + (i + 1), position: [x, 0.12, 34], radius: 2, height: 0.2, color: C.red });
      });

      // ── Station 1 · 1825 · "Some 300 people, eleven boats and a timber jetty. The
      //    harbourmaster's cottage is already standing." ─────────────
      api.log("1825: the fishing village");
      yearLabel(X1, 1825, "A fishing village");
      await M("cottage", { position: [X1 + 7, 0, 10], rotation: [0, -90, 0], tint: "#e6dccd", name: "Harbourmaster's cottage (1825)" });
      await M("cabin", { position: [X1 + 15, 0, 20], rotation: [0, -15, 0], tint: "#d9cdbb", name: "Fisher's cabin" });
      // the windmill on Hale Hill ("has watched every version", restored in [2009])
      await M("windmill-historic", { position: [X1 - 22, 0, 24], rotation: [0, 30, 0], tint: "#e2dbd0", name: "Hale Hill windmill" });
      slab("Timber jetty", X1 + 1, -9, 3, 18, -0.5, 0.5, "#6b5641");
      await M("fishing-boat", { position: [X1 - 4, SEA_Y - 0.8, -8], rotation: [0, 15, 0], tint: "#d6cfc4", name: "Fishing boat" });
      await M("fishing-boat", { position: [X1 + 6, SEA_Y - 0.8, -12], rotation: [0, -25, 0], tint: "#cfc6b8", name: "Fishing boat" });
      await M("wooden-crate", { position: [X1 + 2.5, 0, 2.5], name: "Fish crates" });

      // ── Station 2 · 1870 · "The railway arrives in 1868. Herring now leaves by the
      //    wagon-load" ─────────────────────────────────────────────────
      api.log("1870: rail and herring");
      yearLabel(X2, 1870, "Rail and herring");
      slab("Stone quay 1870", X2, -3, 40, 6, -1.2, 1.2, C.stone);
      await M("modular-house", { position: [X2 - 12, 0, 20], tint: "#d8cbbb", name: "Terrace house" });
      await M("modular-house", { position: [X2 - 3.3, 0, 20], tint: "#cdbfae", name: "Terrace house" });
      // the customs warehouse that becomes the Harbour Hall in 2025
      await M("factory-hall", { position: [X2 + 9, 0, 6], rotation: [0, 180, 0], tint: "#b98d76", name: "Customs warehouse" });
      // railway along the back of the town
      slab("Railway bed", (X2 + X3) / 2, 29, X3 - X2 + 30, 2.6, 0, 0.08, "#7d7466");
      slab("Rail", (X2 + X3) / 2, 28.3, X3 - X2 + 30, 0.12, 0.08, 0.14, "#3a3936");
      slab("Rail", (X2 + X3) / 2, 29.7, X3 - X2 + 30, 0.12, 0.08, 0.14, "#3a3936");
      await M("sail-ship", { position: [X2 - 4, SEA_Y - 2.2, -12], rotation: [0, 90, 0], tint: "#d2c8b8", name: "Three-masted schooner" });
      await M("fishing-boat", { position: [X2 + 14, SEA_Y - 0.8, -9], rotation: [0, 80, 0], tint: "#cfc6b8", name: "Herring drifter" });
      await M("wooden-crate", { position: [X2 + 2, 0, -1.5], name: "Herring barrels" });

      // ── Station 3 · 1910 · "Chimneys, a cannery employing 640 people and a deep-water
      //    quay"; the orbit: coal, the cannery, women from the terraces, "a wall of brick" ──
      api.log("1910: chimneys and steam");
      yearLabel(X3, 1910, "The industrial harbour");
      slab("Deep-water quay", X3, -3, 46, 6, -1.2, 1.2, C.stone);
      slab("Cobbled yard", X3, 10, 46, 18, 0, 0.05, "#a99d88");
      await M("factory-works", { position: [X3 - 12, 0, 16], rotation: [0, 180, 0], tint: "#b98d76", name: "Kelmouth Cannery" });
      await M("factory-hall", { position: [X3 + 13, 0, 7], rotation: [0, 180, 0], tint: "#b08470", name: "Bonded warehouse" });
      await M("modular-house", { position: [X3 - 24, 0, 22], tint: "#cdbfae", name: "Terrace house" });
      await M("sail-ship", { position: [X3 + 8, SEA_Y - 2.2, -13], rotation: [0, 95, 0], tint: "#bdb5a8", name: "Coal schooner" });
      await M("fishing-boat", { position: [X3 - 10, SEA_Y - 0.8, -9], rotation: [0, 70, 0], tint: "#b9b2a6", name: "Steam drifter" });

      // ── Station 4 · 1965 · "One crane now does the work of a hundred dockers. The
      //    cannery shuts in 1963." ─────────────────────────────────────
      api.log("1965: containers");
      yearLabel(X4, 1965, "Containers and closures");
      slab("Container berth", X4, -4, 50, 8, -1.2, 1.2, "#8f8b82");
      slab("Concrete apron", X4, 9, 50, 18, 0, 0.05, C.concrete);
      var cx = 0;
      // two rows of weathered containers
      for (var row = 0; row < 2; row++) {
        for (var col = 0; col < 4; col++) {
          var h = [2, 1, 2, 1, 1, 2, 1, 1][row * 4 + col];
          for (var lev = 0; lev < h; lev++) {
            await M("shipping-container", { position: [X4 - 20 + col * 3.2, lev * 2.6, 6 + row * 6.6], tint: ["#a8705f", "#6f8a8e", "#a8956a", "#8e908c"][(row + col + lev) % 4], name: "Container " + (++cx) });
          }
        }
      }
      await M("crane", { position: [X4 + 2, 0, -1], scale: 0.7, tint: "#c9b48a", name: "Quay crane" });
      await M("cargo-ship", { position: [X4 + 6, SEA_Y - 2, -22], rotation: [0, 90, 0], scale: 0.5, tint: "#b8b2a8", name: "Container ship" });
      // the council flats and the closed cannery ("What remains": one chimney behind the flats)
      await M("apartment-building", { position: [X4 + 30, 0, 14], tint: "#cfc6b8", name: "Council flats" });
      await M("factory-works", { position: [X4 - 26, 0, 14], rotation: [0, 180, 0], tint: "#8f8a84", name: "Closed cannery" });

      // ── Station 5 · 2025 · "Flats, a marina and a concert hall in the old warehouse.
      //    Offshore, turbines turn." ───────────────────────────────────
      api.log("2025: the waterfront");
      yearLabel(X5, 2025, "The new waterfront");
      slab("Boardwalk", X5, -3, 52, 6, -0.6, 0.6, "#8f7458");
      slab("Promenade", X5, 7, 52, 14, 0, 0.05, "#d3cbb9");
      await M("modular-tower", { position: [X5 - 12, 0, 22], tint: "#d9d4ca", name: "Flats" });
      await M("factory-hall", { position: [X5 + 6, 0, 18], rotation: [0, 180, 0], tint: "#b98d76", name: "Harbour Hall (the 1870 warehouse)" });
      await M("cottage", { position: [X5 - 2, 0, 9], rotation: [0, -90, 0], tint: "#e6dccd", name: "Harbourmaster's cottage (museum)" });
      await M("sailing-boat", { position: [X5 - 12, SEA_Y - 0.6, -12], rotation: [0, 80, 0], name: "Yacht" });
      await M("sailing-boat", { position: [X5 - 3, SEA_Y - 0.6, -14], rotation: [0, 100, 0], name: "Yacht" });
      for (var w = 0; w < 2; w++) {
        await M("wind-turbine-kenney", { position: [X5 - 30 + w * 70, SEA_Y, -150 - w * 25], scale: 0.6, rotation: [0, -20, 0], tint: "#e4e2dc", name: "Offshore wind turbine" });
      }
      await M("windmill-historic", { position: [X5 - 34, 0, 26], rotation: [0, 30, 0], tint: "#e2dbd0", name: "Hale Hill windmill (restored)" });

      // ── Camera paths ─────────────────────────────────────────────
      api.log("Generating the camera paths");
      var MAIN = "Along the timeline", MAIN_VH = 1600; // F3 QA 2026-11-28: was 2600; every stop still "comfortable" (needs 1500)
      function stop(x) { return { position: [x + 8, 13, 47], lookAt: [x, 5, 4] }; }
      api.addCameraPath(MAIN, {
        type: "keyframes",
        frames: 600,
        ease: "inOut",
        keys: [
          { position: [-45, 55, 120], lookAt: [120, 0, -5] },
          stop(X1), stop(X2), stop(X3), stop(X4), stop(X5),
          { position: [160, 125, 112], lookAt: [160, 0, -12] },
        ],
      });
      api.addSlides(MAIN, paced([
        { frame: 6, html: "<h2>Two hundred years, one shoreline</h2><p>Each stop is Kelmouth in a different year. The line is to scale: <strong>one tick per decade</strong>.</p>" },
        { frame: 104, html: "<h2>1825 · A fishing village</h2><p>Some 300 people, eleven boats and a timber jetty. The harbourmaster’s cottage is already standing.</p>" },
        { frame: 204, html: "<h2>1870 · Rail and herring</h2><p>The railway arrives in 1868. Herring now leaves by the wagon-load for [Inland city].</p>" },
        { frame: 304, html: "<h2>1910 · The industrial harbour</h2><p>Chimneys, a cannery employing 640 people and a deep-water quay. The town passes <strong>9,000</strong>.</p>" },
        { frame: 404, html: "<h2>1965 · Containers and closures</h2><p>One crane now does the work of a hundred dockers. The cannery shuts in 1963.</p>" },
        { frame: 498, html: "<h2>2025 · The new waterfront</h2><p>Flats, a marina and a concert hall in the old warehouse. Offshore, turbines turn.</p>" },
      ], 600, MAIN_VH));

      var ORBIT = "The smoke years", ORBIT_VH = 900; // was 1500 (needs 800)
      api.addCameraPath(ORBIT, {
        type: "orbit", center: [X3, 6, 6], radiusStart: 62, radiusEnd: 48,
        heightStart: 30, heightEnd: 16, startAngle: -40, endAngle: 110, lookAt: [X3, 6, 6], frames: 360, ease: "inOut",
      });
      api.addSlides(ORBIT, paced([
        { frame: 20, html: "<h2>Coal in, fish out</h2><p>By 1910 the harbour burned 400 tonnes of coal a week. On still days the smoke hid the windmill.</p>" },
        { frame: 140, html: "<p>The <strong>Kelmouth Cannery</strong> packed 30 million tins a year, mostly by women from the terraces.</p>", dock: "right" },
        { frame: 260, html: "<p>From the sea, ships saw a wall of brick. <em>[Archive quote from a ship’s log or letter.]</em></p>" },
      ], 360, ORBIT_VH));

      // ── Article ──────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "History · [Series name]",
        title: "Kelmouth: a harbour through 200 years",
        dek: "From eleven fishing boats to a marina and a concert hall. Walk two centuries along one stretch of coast, stopping at the five moments that remade the town.",
        byline: "By [Reporter name] · Graphics by [Graphics editor] · [Publication date]",
        background: C.paper,
      });
      await api.addSection("text", {
        title: "Before the cranes",
        html: "<p>Kelmouth has been rebuilt at least four times without ever moving. The lighthouse, the windmill on Hale Hill and one small cottage on Quay Street have watched every version of it come and go.</p>" +
          "<p>Using parish registers, harbour accounts, census returns and [number] archive photographs, we reconstructed the town at five points between 1825 and today. The diorama below is a simplified model, not a survey: building sizes are approximate, but <strong>the timeline is to scale</strong>.</p>" +
          "<p>Scroll to travel through time.</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "Along the timeline", path: MAIN, height: MAIN_VH, withSlides: true });
      await api.addSection("text", {
        title: "1825–1870: fish, then iron",
        html: "<p>For most of the early 19th century, Kelmouth lived on what its boats brought home. Families salted and smoked herring on racks along the shingle and sold it to carters from the market towns.</p>" +
          "<p>The railway changed the arithmetic. Fresh fish could now reach [Inland city] overnight, and between 1861 and 1881 the town's population nearly tripled. The stone quay, the customs warehouse and the first terraces date from these two decades.</p>" +
          "<p>“[Quote from a local historian about the railway's arrival],” says [Name], [title] at [Institution].</p>",
        background: "#ffffff",
      });
      await api.addSection("3d", { title: "The smoke years", path: ORBIT, height: ORBIT_VH, withSlides: true });
      await api.addSection("text", {
        title: "1965–2025: boxes, then boardwalks",
        html: "<p>Containerisation reached Kelmouth in the early 1960s. The new berth handled more cargo in a week than the old quay did in a season, with a fraction of the workforce. The cannery closed in 1963; by 1981 the town had lost a third of its jobs.</p>" +
          "<p>Regeneration came slowly and then all at once. The container berth moved up the coast in 2004, and its site became the waterfront you see today: flats, a marina and the Harbour Hall, built inside the shell of the 1870 customs warehouse.</p>" +
          "<p>Not everyone welcomes the change. “[Quote from a long-time resident on rising rents],” says [Name], who has lived on Quay Street since [year].</p>",
        background: "#ffffff",
      });
      await api.addSection("hotspot", {
        title: "Then and now: Quay Street",
        imageUrl: api.assets.images.hero,
        background: C.paper,
        hotspots: [
          { x: 0.32, y: 0.42, type: "eye", title: "The cottage, 1890s", text: "The harbourmaster's cottage photographed from the jetty. [Replace with your archive photograph and credit.]", imageUrl: api.assets.images.thumbScene },
          { x: 0.62, y: 0.35, type: "info", title: "Same roofline", text: "The roof was re-slated in 1952 but keeps its original pitch and chimney." },
          { x: 0.5, y: 0.72, type: "info", title: "Where the jetty stood", text: "The timber jetty was replaced by the stone quay in 1866. Its posts still show at low tide." },
          { x: 0.78, y: 0.6, type: "eye", title: "The view in 1965", text: "Container stacks filled this stretch of shore. [Replace with your archive photograph and credit.]", imageUrl: api.assets.images.emptyStage },
        ],
      });
      await api.addSection("text", {
        title: "What remains",
        html: "<p>Walk Quay Street today and the earlier towns are still there, if you know where to look. The <strong>lighthouse</strong> of 1851 still works. The <strong>windmill</strong> on Hale Hill, restored in [2009], still marks the harbour entrance on modern charts. The <strong>customs warehouse</strong> walls carry the Harbour Hall's glass roof. And the <strong>harbourmaster's cottage</strong>, the oldest building in the town, is now a museum.</p>" +
          "<p>Of the cannery chimneys, one still stands behind the council flats, its works long closed. Of the herring fleet, nothing remains but the names of the streets.</p>" +
          "<p><em>Sources: [Archive name], [Census years], [Harbour board minutes]. Model reconstruction by [Graphics team]. Kelmouth is a sample town; replace it with your own.</em></p>" +
          "<p><small>3D models: “Apartment building” by Poly by Google (CC-BY 3.0, via Poly Pizza); all other models CC0 (Kenney, Quaternius, Poly Haven and others, see the studio’s library credits).</small></p>",
        background: C.paper,
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card  – headline, dek, byline; picture = the place today (replace it)
     *  2 Intro       – one paragraph: the place, what changed, how you reconstructed it
     *  3 Timeline    – the main block: five moments, each a year, a title, two sentences, a picture
     *  4 Then and now – before/after slider: the same view, then and today
     *  5 What remains – one paragraph and the sources
     *  6 Closing     – last line; picture (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     * Kelmouth is a fictional sample town: its years are examples.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "history-timeline");
      S.clear();
      if (!S.filled) api.setProjectName("[Place]: [what changed] through [number] years");
      await S.title({
        kicker: "History · [Series name]",
        title: "[Place]: [what changed] through [number] years",
        dek: "[One sentence: what changed in this place, and over how long.]",
        byline: "By [Reporter name] · [Month day, year]",
      }, "A photo of the place today, or a famous archive picture of it.");

      S.text("Before the change",
        "<p>[Introduce the place and why its history matters today, in one or two sentences.]</p>" +
        "<p>[How you reconstructed the past: archives, census, old maps, interviews.]</p>",
        { from: 0 });

      var XS = [0, 72, 136, 224, 320]; // the five stations along the shore (1825 … 2025)
      function stop(x) { return { position: [x + 8, 13, 47], lookAt: [x, 5, 4] }; }
      var EV = [
        ["1825", "A fishing village", "[What the place looked like at this moment, in one or two sentences, e.g. some 300 people, eleven boats and a timber jetty.]"],
        ["1870", "Rail and herring", "[What changed, and why, e.g. the railway arrived and fish could reach the city overnight.]"],
        ["1910", "The industrial harbour", "[The high point or turning point. Add one number, e.g. the cannery employed 640 people.]"],
        ["1965", "Containers and closures", "[What was lost, and who lost it.]"],
        ["2025", "The new waterfront", "[The place today, in one or two sentences.]"],
      ];
      var events = [];
      for (var k = 0; k < EV.length; k++) {
        // picture slots "event1"… (templates/2D-PICTURES.json), else a still of the 3D scene
        var pic = await S.pic("event" + (k + 1), (function (x) { return function () { return still2d(ctx, stop(x)); }; })(XS[k]), "an archive photo or map from " + EV[k][0]);
        events.push({ when: EV[k][0], title: EV[k][1], text: EV[k][2], src: pic.src, alt: pic.alt });
      }
      S.block("timeline", { events: events, caption: "[Example years: replace them with yours. Click each picture to replace it.]", credit: "Photos: [archive names and credits]" },
        "[Number] years, one [place]", "<p>[One sentence: what readers will see as they go through the years.]</p>");

      // then and now: seen from the water, looking inland at the shore
      function low(x) { return { position: [x + 4, 9, -34], lookAt: [x, 0, 10] }; }
      var then = await S.pic("before", function () { return still2d(ctx, low(XS[0])); }, "an old photo of one spot");
      var now = await S.pic("after", function () { return still2d(ctx, low(XS[4])); }, "a new photo of the same spot, from the same angle");
      S.block("beforeAfter", {
        before: { src: then.src, alt: then.alt, label: "[Year]" },
        after: { src: now.src, alt: now.alt, label: "[Today]" },
        start: 50,
        caption: "[Replace both pictures: an old photo and a new one taken from the same spot.]",
        credit: "Photos: [Archive name] (then), [Photographer] (now)",
      }, "Then and now", "<p>[Name the spot and the two years. Readers drag the slider to compare.]</p>");

      S.text("What remains",
        "<p>[What is still there from the past, and where readers can see it today, in two or three sentences.]</p>" +
        "<p><em>Sources: [archives, census years, records you used].</em></p>",
        { from: 3 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "A photo of the place today.");
    },
  });
})();
