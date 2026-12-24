/* templates/travel-guide/template.js — "Travel guide".
 *
 * A walkable city guide: "A day in [Old Town]". One high street of the shared model library's
 * shops and offices, a café terrace, a fruit market, a tram stop on the crossroads and a square
 * with a historic windmill at the end. Bright daylight with a real sky HDRI. The reader drops in
 * from above (top-down-hero), walks the street stop by stop (keyframed walk with a hold at
 * every stop), and leaves on a crane-up to the mill's gallery view. Then a map-like hotspot
 * section, Where to eat, Getting around (stats) and a practical-info box.
 * Plain JavaScript, classic script. Only api.* is used inside build().
 *
 * SIMPLIFIED (2026-11-21): the street, the route and its four stops are the subject.
 *  Kept  · high street (road tiles, pavements, kerbs) + a short stub of the side street at
 *          the crossroads (stop 3), Windmill Square + paving ring (stop 4)
 *        · one row of frontages on each side of the walk (30, the street the captions walk)
 *          + 2 frontages closing the square
 *        · stop 1 café: 3 parasols + 1 guest ("Sit facing the sun")
 *        · stop 2 market: 3 stalls + 3 awnings + 2 crates + stallholder
 *        · stop 3 tram stop: tram line [4], 4 hire bikes, 1 person waiting, bench
 *        · stop 4 / "Up on the mill": the windmill, 2 square trees, a bench
 *        · 4 photo-scanned street lamps and 4 street trees for scale along the walk
 *  Removed · the big paving slab (gardens now meet the back of the houses), 28 back-row buildings, 6 square frontages, 3 skyscrapers, ~32 edge trees
 *        · 10 side-street tiles, statue, 2 benches, 2 lanterns, 3 terrace parasols, flag,
 *          3 park trees, 7 lamps, 6 street trees (no caption)
 *        · bus, cyclist + bike, 2 traffic lights, waiter, 2 planters, 2 shoppers, trolley,
 *          1 tram passenger, 9 passers-by (random figures and props)
 *        · the 4 floating stop labels (they repeated the caption headings and filled the
 *          close-ups); bloom; saturated grade → neutral
 *  Look  · kloofendal HDRI as fill/reflections, textured grass (ground.jpg), muted brick/stone
 *          tints instead of pastel.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── 2D version helpers (used by build2d only) ───────────────────

  // Walking map of the high street for the 2D version (hand-drawn, fictional town).
  // Scene point (x, z) → map (60 + (x + 60) × 7.5, 340 + z × 14). West is left.
  function walkMap2d() {
    var S = 'font-family="Helvetica, Arial, sans-serif"';
    function X(x) { return Math.round(60 + (x + 60) * 7.5); }
    var blocks = "", k;
    // building blocks north and south of the street, broken by the cross street (x 3…9)
    [[-60, 3], [9, 36]].forEach(function (r) {
      blocks += '<rect x="' + X(r[0]) + '" y="110" width="' + (X(r[1]) - X(r[0])) + '" height="146" fill="#e4d9c6" stroke="#c9bba3" stroke-width="2"/>';
      blocks += '<rect x="' + X(r[0]) + '" y="424" width="' + (X(r[1]) - X(r[0])) + '" height="146" fill="#e4d9c6" stroke="#c9bba3" stroke-width="2"/>';
    });
    for (k = -54; k < 36; k += 8) if (k < 1 || k > 9) blocks += '<path d="M' + X(k) + " 110V256M" + X(k) + ' 424V570" stroke="#c9bba3" stroke-width="2"/>';
    var trees = "";
    [-44, -26, -19, 22, 34].forEach(function (x) { trees += '<circle cx="' + X(x) + '" cy="280" r="9"/><circle cx="' + X(x + 5) + '" cy="400" r="9"/>'; });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 680" role="img" aria-label="Walking map of [Old Town]: the high street from the West Gate on the left past the café, the market and the tram stop to Windmill Square on the right.">' +
      '<rect width="1000" height="680" fill="#efe9dc"/>' +
      blocks +
      // the cross street, the high street and its pavements
      '<rect x="' + X(3) + '" y="0" width="' + (X(9) - X(3)) + '" height="680" fill="#d9d4c8"/>' +
      '<rect x="0" y="256" width="1000" height="168" fill="#f6f2ea"/>' +
      '<rect x="0" y="290" width="' + X(38) + '" height="100" fill="#ddd6c8"/>' +
      '<path d="M0 316H' + X(38) + "M0 326H" + X(38) + '" stroke="#9a9183" stroke-width="2" stroke-dasharray="14 8"/>' +
      '<text x="' + X(16) + '" y="350" ' + S + ' font-size="18" fill="#6b6358">tram [4]</text>' +
      '<g fill="#8fa477">' + trees + "</g>" +
      // Windmill Square (the route pins carry the stop names)
      '<rect x="' + X(37) + '" y="170" width="' + (1000 - X(37)) + '" height="340" fill="#ece3cf" stroke="#c9bba3" stroke-width="2"/>' +
      '<g transform="translate(900 326)"><circle r="20" fill="#9b6b48"/><path d="M0 0L-46 -46M0 0L46 -46M0 0L46 46M0 0L-46 46" stroke="#5d4030" stroke-width="7" stroke-linecap="round"/></g>' +
      // West Gate
      '<rect x="60" y="246" width="30" height="40" fill="#b48a68"/><rect x="60" y="394" width="30" height="40" fill="#b48a68"/>' +
      '<text x="' + X(-30) + '" y="160" ' + S + ' font-size="24" fill="#6b6358" letter-spacing="3">HIGH STREET</text>' +
      // bike hire
      '<g fill="#2e8c99">' + [10.2, 10.9, 11.6, 12.3].map(function (x) { return '<rect x="' + (X(x) - 2) + '" y="398" width="4" height="16"/>'; }).join("") + "</g>" +
      '<text x="' + X(9.6) + '" y="450" ' + S + ' font-size="18" fill="#1f6e79">bike hire</text>' +
      // scale: 10 m = 75 units
      '<path d="M40 640H115" stroke="#1b1a17" stroke-width="4"/><text x="40" y="626" ' + S + ' font-size="18" fill="#1b1a17">10 m</text>' +
      "</svg>";
  }

  var C = {
    paper: "#f4efe6",
    card: "#fffdf8",
    ink: "#1b1a17",
    red: "#d6452f",
    teal: "#2e8c99",
    ochre: "#c99a2e",
    sky: "#cfe6f5",
    pave: "#c9c0b1",
    cobble: "#b3a68f",
    kerb: "#a99f90",
    grass: "#9db06e",
    box: "#fbf3de",
  };

  // Building fronts: library city-kit buildings face -Z at rotation 0 (checked in the
  // browser), so the north row (z < 0) is turned 180° to face the street.
  var FACE_SOUTH = 180, FACE_NORTH = 0;

  IAS.templates.register({
    id: "travel-guide",
    title: "Travel guide",
    category: "Travel",
    description: "A day in a walkable old town: drop in from above, stroll the high street stop by stop, then a clickable map, where to eat, getting around and practical tips.",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      // ── Mood + look ──────────────────────────────────────────────
      api.setProjectName("A day in [Old Town]");
      api.setGrid(false);
      api.setMood("upbeat-explainer"); // bright daylight, saturated grade, quick camera
      api.setSky(C.sky);
      // Morning sun from the south-east with the real daylight sky (Poly Haven "kloofendal partly
      // cloudy" HDRI) as fill and reflections; soft contact shadows (AO), light haze down the street.
      api.setLighting("daylight", { azimuth: -35, elevation: 42, area: 120, center: [-4, 0, 0], intensity: 1.0, envIntensity: 0.6 });
      api.setEffects([
        { type: "grade", params: { exposure: 0.03, contrast: 0.08, saturation: -0.04, temperature: 0.05 } },
        { type: "ao", params: { radius: 0.6, intensity: 1 } },
        { type: "depth_fog", params: { color: C.sky, start: 50, end: 260, amount: 0.45 } },
        { type: "vignette", params: { amount: 0.22, softness: 0.7 } },
      ]);
      api.setSlideStyle({ background: C.card, opacity: 96, width: 36, direction: "right-to-center", position: "right", textColor: C.ink });

      function M(id, o) { return api.addModel("lib:" + id, o); }
      function slab(name, x, z, w, d, h, color) {
        return api.addPrimitive("box", { name: name, position: [x, h / 2, z], width: w, height: h, depth: d, color: color, roughness: 0.95 });
      }
      var lamps = [];
      // Caption timing: every slide gets enough frames to be read at a normal scroll speed
      // (230 wpm, ~1.2 s per screen, the studio's pacing model), capped by the next slide.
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

      // ── Ground, street, pavements ────────────────────────────────
      api.log("Laying the streets");
      api.addGround({ size: 600, texture: api.url("ground.jpg"), repeat: 10, roughness: 1 });
      // High street along X (z = 0), crossroads at x = 6 with a short stretch of side street.
      for (var rx = -60; rx <= 30; rx += 6) {
        await M(rx === 6 ? "road-crossroad" : (rx === -6 || rx === 18) ? "road-crossing" : "road-straight",
          { position: [rx, 0, 0], castShadow: false, receiveShadow: true, name: "High street", tint: "#c9c6c0" });
      }
      for (var rz = -12; rz <= 12; rz += 6) {
        if (rz === 0) continue;
        await M("road-straight", { position: [6, 0, rz], rotation: [0, 90, 0], castShadow: false, receiveShadow: true, name: "Side street", tint: "#c9c6c0" });
      }
      // pavements both sides of the high street, broken by the side street
      // photographed paving slabs and granite setts (Poly Haven concrete_pavement / cobblestone_01, CC0)
      var PAVING = api.texture("concrete_pavement", { color: "#e6e9ec" });
      [[-28.5, 63], [21, 24]].forEach(function (seg) {
        api.applyTexture(slab("Pavement north", seg[0], -4.5, seg[1], 3, 0.12, C.pave), PAVING);
        api.applyTexture(slab("Pavement south", seg[0], 4.5, seg[1], 3, 0.12, C.pave), PAVING);
        slab("Kerb north", seg[0], -3.05, seg[1], 0.18, 0.16, C.kerb);
        slab("Kerb south", seg[0], 3.05, seg[1], 0.18, 0.16, C.kerb);
      });
      // the square at the east end: a cobbled plaza the street opens into
      api.applyTexture(slab("Windmill Square", 46, 0, 26, 30, 0.1, C.cobble), api.texture("cobblestone_01", { color: "#e8e2d6" }));
      api.addPrimitive("ring", { name: "Square: paving ring", position: [47, 0.11, 0], rotation: [-90, 0, 0], radiusInner: 7.6, radiusOuter: 8.2, color: "#a39782", roughness: 1 });

      // ── The high street: one row of frontages on each side ───────
      api.log("Building the old town");
      // Muted brick, stone and render colours, so the street reads as a real old town.
      var kinds = ["shop-row", "shop-corner", "shop-row", "office-block", "shop-corner", "shop-row"];
      var tints = ["#d8c8b4", "#c7b8a6", "#d9cfc1", "#bfae9a", "#cfc4b5", "#e0d5c4", "#c4b29c"];
      var xs = [-57.5, -52, -46.5, -41, -35.5, -30, -24.5, -19, -13.5, -8, -2.5, 14.5, 20, 25.5, 31];
      for (var i = 0; i < xs.length; i++) {
        await M(kinds[i % kinds.length], { position: [xs[i], 0.12, -9.6], rotation: [0, FACE_SOUTH, 0], tint: tints[i % tints.length], name: "North row " + (i + 1) });
        await M(kinds[(i + 3) % kinds.length], { position: [xs[i], 0.12, 9.6], rotation: [0, FACE_NORTH, 0], tint: tints[(i + 4) % tints.length], name: "South row " + (i + 1) });
      }
      // the square's two frontages that close the view behind the mill
      await M("shop-corner", { position: [42.5, 0, -19], rotation: [0, FACE_SOUTH, 0], tint: tints[1], name: "Square north" });
      await M("shop-row", { position: [48, 0, 19], rotation: [0, FACE_NORTH, 0], tint: tints[3], name: "Square south" });

      // ── The landmark: Windmill Square (stop 4, "Up on the mill") ──
      api.log("Raising the windmill");
      var mill = await M("windmill-historic", { position: [52, 0.1, -1], rotation: [0, -90, 0], name: "[De Zwaan] windmill", tint: "#e2dbd0" });
      var sqTrees = [[38, -11], [38, 11]];
      for (var t = 0; t < sqTrees.length; t++) await M("street-tree", { position: [sqTrees[t][0], 0.1, sqTrees[t][1]], rotation: [0, t * 53, 0], scale: 1.3, name: "Square tree " + (t + 1), tint: "#9aa58c" });
      await M("bench-painted", { position: [42, 0.1, 8], rotation: [0, 180, 0], scale: 1.2, name: "Bench" });

      // ── Street furniture: a few real (photo-scanned) lamps ───────
      api.log("Lamps and trees");
      [[-44, -3.6, 0], [-20, 3.6, 180], [-2, -3.6, 0], [28, 3.6, 180]].forEach(function (L) {
        lamps.push(M("street-lamp", { position: [L[0], 0.12, L[1]], rotation: [0, L[2], 0], name: "Street lamp" }));
      });
      await Promise.all(lamps);
      var treeXs = [[-44, -4.3], [-22, 4.3], [24, -4.3], [30, 4.3]];
      for (var st = 0; st < treeXs.length; st++) {
        await M("street-tree", { position: [treeXs[st][0], 0.12, treeXs[st][1]], rotation: [0, st * 41, 0], name: "Street tree", tint: "#9aa58c" });
      }

      // Stop 1 — café terrace (south pavement): "Terrace tables … Sit facing the sun."
      api.log("Setting the café tables");
      var CAFE = [-33, 0, 4.6];
      for (var p = 0; p < 3; p++) await M("cafe-parasol", { position: [CAFE[0] + p * 2.5, 0.12, CAFE[2]], rotation: [0, p * 20, 0], name: "Café parasol " + (p + 1), tint: "#d9d2c4" });
      await M("person-woman-dress", { position: [-31.8, 0.12, 4.0], rotation: [0, 160, 0], name: "Café guest" });

      // Stop 2 — the market (north pavement): stalls, awnings, crates, one stallholder
      api.log("Stocking the market");
      var MK = [-14, 0, -4.6];
      var awn = ["#a5503e", "#e6e0d2", "#b08d4a"];
      for (var m = 0; m < 3; m++) {
        await M("market-fruit", { position: [MK[0] + m * 1.9, 0.12, MK[2]], rotation: [0, m * 30, 0], name: "Fruit stall " + (m + 1) });
        await M("cafe-parasol", { position: [MK[0] + m * 1.9, 0.12, MK[2] - 0.2], tint: awn[m], name: "Market awning " + (m + 1) });
      }
      await M("wooden-crate", { position: [-10.6, 0.12, -4.2], rotation: [0, 15, 0], name: "Crate" });
      await M("wooden-crate", { position: [-10.6, 0.47, -4.2], rotation: [0, -10, 0], name: "Crate" });
      await M("person-man-casual", { position: [-12.1, 0.12, -5.7], rotation: [0, 0, 0], name: "Stallholder" });

      // Stop 3 — tram stop at the crossroads: "Line [4] … Hire bikes wait on the corner"
      api.log("Running the tram");
      var tram = await M("tram", { position: [17, 0, -1.4], rotation: [0, 90, 0], scale: 0.55, name: "Tram line [4]", tint: "#c4beb2" });
      for (var bk = 0; bk < 4; bk++) await M("bicycle", { position: [10.2 + bk * 0.7, 0.12, 4.4], rotation: [0, 90, 0], name: "Hire bike " + (bk + 1) });
      await M("person-woman", { position: [11.4, 0.12, -4.4], rotation: [0, 160, 0], name: "Waiting for the tram" });
      await M("bench-painted", { position: [13.8, 0.12, -5.3], rotation: [0, 0, 0], name: "Tram stop bench" });

      // ── Path 1: arrival from above ───────────────────────────────
      api.log("Plotting the camera");
      var ARRIVE = "Arrival";
      api.addShot(ARRIVE, "top-down-hero", { target: { center: [-4, 2, 0], radius: 36 }, distance: 46, angle: -88, endElevation: 20, frames: 300, ease: "inOut" });
      var ARRIVE_VH = 700; // F3 QA 2026-11-28: was 1100; every stop still "comfortable" (needs 600)
      api.addSlides(ARRIVE, paced([
        { frame: 12, html: "<h2>A day in [Old Town]</h2><p>One street, a square and a windmill: the whole old town is about <strong>[1.2 km]</strong> end to end.</p>" },
        { frame: 150, html: "<p>Start at the west end, walk east, and finish on top of the windmill. Comfortable shoes; no car needed.</p>" },
      ], 300, ARRIVE_VH));

      // ── Path 2: the walk (stops) ────────────────────────────────
      var WALK = "The walk";
      api.addCameraPath(WALK, {
        type: "keyframes", frames: 600, ease: "inOut",
        keys: [
          { position: [-58, 3.4, 1.2], lookAt: [-30, 1.8, 2], frame: 0 },
          { position: [-31, 2.3, -1.6], lookAt: [-30.5, 1.2, 4.8], frame: 120 },
          { position: [-12.2, 3.2, 2.4], lookAt: [-12.2, 1.2, -4.8], frame: 250 },
          { position: [3.4, 3.0, 2.4], lookAt: [15, 2.4, -2.2], frame: 380 },
          { position: [27, 3.0, 0.6], lookAt: [52, 7, -1], frame: 500 },
          { position: [33, 2.8, 0.2], lookAt: [52, 8, -1], frame: 600 },
        ],
      });
      var WALK_VH = 1400; // was 2600 (needs 1300)
      api.addSlides(WALK, paced([
        { frame: 8, html: "<p>Start at the old <strong>West Gate</strong> around [9 a.m.], before the day-trippers arrive.</p>" },
        { frame: 112, html: "<h2>1 · Coffee at [Lindenhof]</h2><p>Terrace tables from [8 a.m.]. Flat white <strong>[€3.20]</strong>, apple cake <strong>[€4.50]</strong>. Sit facing the sun.</p>", dock: "left" },
        { frame: 242, html: "<h2>2 · The morning market</h2><p>[Tue, Thu, Sat], [8 a.m.–1 p.m.]. Cherries in June, a bag of stroopwafels <strong>[€2]</strong>. Bring cash.</p>" },
        { frame: 372, html: "<h2>3 · Tram stop [Marktplein]</h2><p>Line [4] runs every [8 min] to the station. Hire bikes wait on the corner: <strong>[€15]</strong> a day.</p>", dock: "left" },
        { frame: 492, html: "<h2>4 · Windmill Square</h2><p>The [1781] mill still grinds flour on Saturdays. Tour <strong>[€6]</strong>, [10 a.m.–4 p.m.].</p>", dock: "left" },
      ], 600, WALK_VH));

      // ── Path 3: evening over the square ─────────────────────────
      var EVENING = "From the mill";
      api.addShot(EVENING, "crane-up", { target: mill, angle: -90, distance: 19, frames: 300, ease: "inOut" });
      var EVENING_VH = 650; // was 1150 (needs 550)
      api.addSlides(EVENING, paced([
        { frame: 14, html: "<h2>5 · Up on the mill</h2><p>The tour ends on the gallery, [12 m] up. On a clear day you can see [the coast].</p>" },
        { frame: 150, html: "<p>From up here the whole walk fits in one look — about <strong>[2 hours]</strong> at a stroll, a full day with lunch.</p>" },
      ], 300, EVENING_VH));

      // ── Article ─────────────────────────────────────────────────
      api.log("Writing the guide");
      await api.setTitleCard({
        kicker: "Travel · City walk",
        title: "A day in [Old Town]",
        dek: "Coffee on a terrace, a morning market, one tram and a working windmill: the best of [Old Town] on foot, with times, prices and where to eat.",
        byline: "By [Writer name] · Updated [Month YYYY]",
        background: C.paper,
      });
      await api.addSection("text", {
        title: "Why go",
        background: "#ffffff",
        html:
          "<p>[Old Town] is the rare city centre you can see properly in a day. Its high street has barely changed width since the [17th] century, it is car-free from [10 a.m.], and everything worth seeing sits on one line between the old West Gate and the windmill on the square.</p>" +
          "<p>This guide follows that line: <strong>four stops</strong>, the view from the mill, and the practical details we wish we had known. Scroll to drop in.</p>",
      });
      await api.addSection("3d", { title: "Arrival", path: ARRIVE, height: ARRIVE_VH, withSlides: true });
      await api.addSection("3d", { title: "The walk", path: WALK, height: WALK_VH, withSlides: true });
      await api.addSection("hotspot", {
        title: "The walk on a map",
        imageUrl: api.url("thumb.png"),
        background: C.paper,
        hotspots: [
          { x: 0.29, y: 0.68, type: "info", title: "1 · Café [Lindenhof]", text: "[Lindenstraat 4]. Open [8 a.m.–6 p.m.], closed [Mondays]. Terrace on the sunny side of the street." },
          { x: 0.675, y: 0.73, type: "info", title: "2 · Morning market", text: "[Tue, Thu, Sat], [8 a.m.–1 p.m.]. Around [40] stalls; most take cards, the cheese man does not." },
          { x: 0.56, y: 0.70, type: "info", title: "3 · Tram stop [Marktplein]", text: "Line [4] to the station, [12 min]. Single ticket [€2.40]; tap your bank card on board." },
          { x: 0.45, y: 0.75, type: "info", title: "Bike hire", text: "[CityBike] dock: [€15] a day, [€4] an hour. Helmets free at the counter." },
          { x: 0.64, y: 0.30, type: "info", title: "4 · Windmill Square", text: "Mill tours [10 a.m.–4 p.m.], [€6]; the climb is steep, [60] steps. Flour from the mill is sold in the shop." },
          { x: 0.18, y: 0.55, type: "info", title: "Start: West Gate", text: "Tourist office inside the gate, [9 a.m.–5 p.m.]. Free paper maps and clean toilets." },
        ],
      });
      await api.addSection("text", {
        title: "Where to eat",
        background: "#ffffff",
        html:
          "<p><strong>Breakfast · [Lindenhof]</strong> — the terrace café at stop 1. Coffee and apple cake for under [€8]; go early for a sunny table.</p>" +
          "<p><strong>Lunch · [De Markthal]</strong> — the market's covered hall, [11:30 a.m.–3 p.m.]. Herring sandwich [€4], soup of the day [€6.50]. Eat standing, like the locals.</p>" +
          "<p><strong>Dinner · [Molenaar]</strong> — on Windmill Square, in the old miller's house. Three courses [€38]; book a window table a few days ahead.</p>" +
          "<p><strong>On a budget</strong> — the bakery next to the tram stop sells yesterday's bread and pastries at half price after [4 p.m.].</p>",
      });
      await api.addStats({
        title: "Getting around",
        background: C.paper,
        html: "<p>[Old Town] is small enough to walk; the tram and bikes are for getting here and back.</p>",
        items: [
          { value: 2.4, decimals: 2, prefix: "€", label: "single tram ticket, [60 min]" },
          { value: 7.5, decimals: 2, prefix: "€", label: "day pass, trams and buses" },
          { value: 15, prefix: "€", label: "hire bike, per day" },
          { value: 12, suffix: " min", label: "tram [4] to the central station", display: "bar", max: 30 },
        ],
      });
      await api.addSection("text", {
        title: "Getting around, the short version",
        background: "#ffffff",
        html:
          "<p><strong>Arriving:</strong> trains from [the capital] every [30 min], [55 min]. From the station take tram [4] to [Marktplein] — you can tap a bank card on board.</p>" +
          "<p><strong>On foot:</strong> the high street is pedestrianised [10 a.m.–6 p.m.]. Watch for bikes; they have priority on the red lanes.</p>" +
          "<p><strong>By bike:</strong> the [CityBike] dock at the crossroads has [40] bikes. Lock to the racks, not the trees: fines are [€45].</p>",
      });
      await api.addSection("3d", { title: "From the mill", path: EVENING, height: EVENING_VH, withSlides: true });
      await api.addSection("text", {
        title: "Practical info",
        background: C.box,
        html:
          "<p><strong>Best time:</strong> [April–June] and [September]. Market days are livelier; Sundays quieter, many shops closed.</p>" +
          "<p><strong>Budget:</strong> about [€60] a day for food, a mill tour and a day pass.</p>" +
          "<p><strong>Money:</strong> cards almost everywhere; carry [€20] cash for the market.</p>" +
          "<p><strong>Accessibility:</strong> the street is flat and step-free; the mill has a steep stair and no lift.</p>" +
          "<p><strong>Tourist office:</strong> West Gate, [+00 000 000 000], [visitoldtown.example].</p>" +
          "<p><em>Prices and opening times checked [Month YYYY]; confirm before you go.</em></p>" +
          "<p><small>3D models: “Tram” by jeremy and “Bicycle” by Poly by Google (both CC-BY 3.0, via Poly Pizza); other models CC0 (Kenney, Quaternius, Poly Haven, Khronos).</small></p>",
      });

      await api.wait(100);
    },
    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture = the town at its best (replace it)
     *  2 Why go         – one paragraph: the place and why it is worth a day
     *  3 The walk       – mapRoute on a walking map (a replaceable picture): 5 stops draw in as readers scroll
     *  4 Where to eat   – three short tips: breakfast, lunch, dinner
     *  5 Getting around – counter: up to four prices or times (EXAMPLE numbers, marked)
     *  6 Practical info – best time, budget, money, accessibility
     *  7 Closing        – last line; picture = the view at the end of the walk (replace it)
     * The sample map is drawn in walkMap2d().
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "travel-guide");
      S.clear();
      if (!S.filled) api.setProjectName("A day in [Town]");
      await S.title({
        kicker: "Travel · City walk",
        title: "A day in [Town]",
        dek: "[One sentence: what readers will see and do in one day, on foot.]",
        byline: "By [Writer name] · Updated [Month year]",
      }, "Your best photo of the town, e.g. its main street in the morning.");

      S.text("Why go",
        "<p>[Name the place and why it is worth a day, in one sentence.]</p>" +
        "<p>[The route in one sentence: where it starts, where it ends, how long it takes.]</p>",
        { from: 0 });

      // picture slot "map" (templates/2D-PICTURES.json), else the drawn walking map
      var MAP = await S.pic("map", function () { return S.drawing(walkMap2d()); }, "your map of the walk");
      S.block("mapRoute", {
        src: MAP.src,
        alt: MAP.alt,
        credit: MAP.json ? MAP.credit : "Map: [Who drew it, or the map source]",
        caption: "[Replace the map with your own, then drag each stop onto it.]",
        points: S.points(MAP, [
          { x: 0.09, y: 0.5, label: "[Start]", text: "<p>[Where the walk starts, and anything to pick up there, e.g. a free map.]</p>" },
          { x: 0.281, y: 0.594, label: "[Stop 1]", text: "<p>[What to see or do here, opening times and price.]</p>" },
          { x: 0.417, y: 0.406, label: "[Stop 2]", text: "<p>[What to see or do here, opening times and price.]</p>" },
          { x: 0.607, y: 0.401, label: "[Stop 3]", text: "<p>[What to see or do here, opening times and price.]</p>" },
          { x: 0.9, y: 0.479, label: "[Last stop]", text: "<p>[Where the walk ends, and the best thing to do there.]</p>" },
        ]),
      }, "The walk", "<p>[How long the walk is, in kilometres and hours.] Scroll to follow it stop by stop.</p>");

      S.text("Where to eat",
        "<p><strong>Breakfast · [Place name]</strong>: [what to order and what it costs].</p>" +
        "<p><strong>Lunch · [Place name]</strong>: [what to order and what it costs].</p>" +
        "<p><strong>Dinner · [Place name]</strong>: [what to order, the price, and whether to book].</p>",
        { from: 1 });

      S.block("counter", {
        count: false,
        source: "[Where the prices come from, e.g. the transport company's website, checked Month year]",
        caption: "[Example numbers: replace them with yours.]",
        items: [
          { value: 2.4, decimals: 2, prefix: "€", label: "[e.g. single tram ticket]" },
          { value: 7.5, decimals: 2, prefix: "€", label: "[e.g. day pass]" },
          { value: 15, prefix: "€", label: "[e.g. bike hire, per day]" },
          { value: 12, suffix: " min", label: "[e.g. tram to the main station]" },
        ],
      }, "Getting around", "<p>[One sentence: is it easier to walk, bike or take the tram?]</p>");

      S.text("Practical info",
        "<p><strong>Best time:</strong> [months, and which days are busy or quiet]</p>" +
        "<p><strong>Budget:</strong> [about how much a day costs]</p>" +
        "<p><strong>Accessibility:</strong> [steps, lifts, step-free routes]</p>" +
        "<p><em>[Prices and opening times checked Month year; confirm before you go.]</em></p>",
        { from: 3 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the view at the end of the walk.");
    },
  });
})();

