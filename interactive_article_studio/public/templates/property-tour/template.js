/* templates/property-tour/template.js — "Property tour".
 *
 * A real-estate listing told as a scroll story: "Inside [12 Linden Road]".
 * Simplified (see SIMPLIFY.md): the library's modern house (CC-BY) on its lot on
 * a quiet street, with only what the listing names (the drive and car, the planted
 * front path, terrace, lawn, the oak and apple tree); then the furnished ground
 * floor (house interior, CC-BY, with the rooms' named furniture) as a set of its
 * own, and a back-garden finale.
 * Clean daylight (clean-product mood, re-lit with the daylight preset).
 * Paths: reveal-orbit round the exterior → approach up the front path →
 * room-by-room walk through the interior (keyframes, kept inside the rooms)
 * → back garden. Sections: key facts, floor-plan hotspots, room-by-room
 * highlights, neighbourhood, contact.
 * Plain JavaScript, classic script. Only api.* is used inside build().
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var C = {
    paper: "#f4efe6",
    card: "#ffffff",
    ink: "#1b1a17",
    red: "#d6452f",
    teal: "#2e8c99",
    ochre: "#c99a2e",
    sky: "#e3ecef",
    lawn: "#8c9a68",
    pave: "#d9d2c4",
    kerb: "#bdb4a3",
    deck: "#a98462",
    plinth: "#e7e0d3",
  };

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
    id: "property-tour",
    title: "Property tour",
    category: "Property",
    description: "A listing as a story: sweep round the house, walk up the path and through every room, finish in the back garden. Key facts, a clickable floor plan, neighbourhood and contact.",
    storyboard: "storyboard.svg",
    estMinutes: 12,
    landing: "publish",

    build: async function (api) {
      // ── Mood + look ──────────────────────────────────────────────
      api.setProjectName("Inside [12 Linden Road]");
      api.setGrid(false);
      api.setMood("clean-product"); // crisp, neutral grade + white caption cards
      api.setSky(C.sky);
      api.setLighting("daylight", { azimuth: -40, elevation: 42, area: 70, center: [0, 0, -4], intensity: 1.0 });
      api.setEffects([
        { type: "grade", params: { exposure: 0.04, contrast: 0.08, saturation: -0.08, temperature: 0.04 } },
        { type: "ao", params: { radius: 0.5, intensity: 1 } },
        { type: "depth_fog", params: { color: C.sky, start: 50, end: 260, amount: 0.45 } },
        { type: "vignette", params: { amount: 0.18, softness: 0.75 } },
      ]);
      api.setSlideStyle({ background: C.card, opacity: 97, width: 34, direction: "left-to-center", position: "left", textColor: C.ink });

      function M(id, o) { return api.addModel("lib:" + id, o); }
      function slab(name, x, z, w, d, h, color, y) {
        return api.addPrimitive("box", { name: name, position: [x, (y || 0) + h / 2, z], width: w, height: h, depth: d, color: color, roughness: 0.95 });
      }
      var lab = { color: C.ink, background: C.card, face: "camera", maxWidth: 6 };
      function label(text, pos, size) { return api.addLabel(text, Object.assign({ position: pos, size: size || 0.3 }, lab)); }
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

      // ── The lot and the street ───────────────────────────────────
      api.log("Laying out the lot");
      // photographed surfaces (Poly Haven, CC0): lawn, worn asphalt, concrete paving, timber deck
      var PAVING = api.texture("concrete_pavement", { color: "#e6e9ec" });
      api.addGround({ size: 300, color: C.lawn, roughness: 1 }); // flat: matches the house model's painted lot
      api.addPrimitive("box", { name: "Linden Road", position: [0, 0.03, 16], width: 90, height: 0.06, depth: 6, texture: api.texture("asphalt_02", { color: "#d8d6d2" }) });
      api.applyTexture(slab("Pavement", 0, 11.5, 90, 3, 0.1, C.pave), PAVING);
      slab("Kerb", 0, 12.95, 90, 0.2, 0.14, C.kerb);
      // the lot is the house model's own raised lawn (0.68 m, x -16.8..8.8, z -8..5.2)
      var LOT = 0.68;
      api.applyTexture(slab("Front path", 0.2, 9.1, 1.6, 7.8, 0.06, C.pave), PAVING);
      slab("Front step", 0.2, 5.5, 1.8, 0.6, 0.34, C.pave);
      api.applyTexture(slab("Front path (on the lot)", 0.2, 4.35, 1.6, 1.9, 0.03, C.pave, LOT), PAVING);
      api.applyTexture(slab("Driveway", 7.6, 8.9, 3.4, 7.4, 0.05, "#c9c1b2"), api.texture("concrete_pavement", { color: "#dcdfe2" }));

      // ── The house ───────────────────────────────────────────────
      api.log("Placing the house");
      // Library modern house (CC-BY): front to +Z (the street) when turned 180°.
      var house = await M("modern-house", { position: [-4, 0, -1.4], rotation: [0, 180, 0], scale: 1.6, name: "[12 Linden Road]", receiveShadow: true });
      // "Off-street parking … a planted front garden and a level path to the door"
      await M("car-suv", { position: [7.6, 0.05, 8.6], rotation: [0, 180, 0], tint: "#d9dcdf", name: "Car on the drive" });
      await M("bush-large", { position: [-2.4, 0, 9.4], rotation: [0, 50, 0], tint: "#93a77f", name: "Front garden planting" });
      await M("bush-large", { position: [2.6, 0, 9.4], rotation: [0, 120, 0], tint: "#93a77f", name: "Front garden planting" });
      // back garden: "a raised timber terrace steps down to a [22] m lawn", "mature oak and apple trees"
      api.log("Planting the garden");
      api.applyTexture(slab("Terrace deck", 0, -6.1, 9, 3.6, 0.12, C.deck, LOT), api.texture("wood_planks", { color: "#d9cfc4", tile: 2.2 }));
      slab("Garden steps", 0, -8.3, 2, 0.6, 0.34, C.pave);
      await M("tree-oak", { position: [-6, 0, -16], rotation: [0, 40, 0], scale: 0.8, tint: "#c8d0b4", name: "Old oak" });
      await M("tree-default", { position: [6, 0, -13], scale: 0.75, tint: "#c8d0b4", name: "Apple tree" });

      // ── The interior set (ground floor, on its own lot) ─────────
      // Placed far to the east so the exterior shots never see it. The floor sits flush
      // with the ground (the model's own base is 0.83 m thick at this scale).
      api.log("Furnishing the ground floor");
      var IX = 160, IZ = 0, S = 2.6, FY = 0.03;
      await M("house-interior", { position: [IX, FY - 0.32 * S, IZ], scale: S, name: "Ground floor", receiveShadow: true });
      // light for the interior set (the daylight rig is aimed at the house)
      api.addLight("directional", { name: "Interior sun", color: "#fff4e2", intensity: 1.6, position: [IX - 10, 22, IZ + 14], target: [IX, 0, IZ], castShadow: true, area: 20 });
      // World plan of the set (from the model, scale 2.6): walls x IX-4.7..IX+4.8, z IZ-6.4..IZ+4.4.
      // Built in: kitchen (south-west), den, stairs along the south wall of the living room.
      // Added only what the captions name: living room + media wall, table for eight, main bed, study nook.
      await M("tv-modern", { position: [IX - 0.55, FY, IZ + 2.0], rotation: [0, 90, 0], name: "Media wall (TV)" });
      await M("coffee-table-modern", { position: [IX + 1.7, FY, IZ + 2.3], name: "Coffee table" });
      await M("sofa-scan", { position: [IX + 2.9, FY, IZ + 2.1], rotation: [0, -90, 0], name: "Sofa" });
      await M("dining-table", { position: [IX + 1.0, FY, IZ - 1.3], rotation: [0, 90, 0], name: "Dining table" });
      await M("dining-chair", { position: [IX + 0.45, FY, IZ - 0.9], rotation: [0, 90, 0], name: "Chair" });
      await M("dining-chair", { position: [IX + 0.45, FY, IZ - 1.7], rotation: [0, 90, 0], name: "Chair" });
      await M("dining-chair", { position: [IX + 1.55, FY, IZ - 0.9], rotation: [0, -90, 0], name: "Chair" });
      await M("dining-chair", { position: [IX + 1.55, FY, IZ - 1.7], rotation: [0, -90, 0], name: "Chair" });
      await M("bed-double", { position: [IX - 3.0, FY, IZ - 5.0], name: "Bed" });
      await M("bookcase", { position: [IX + 4.5, FY, IZ - 0.3], rotation: [0, -90, 0], name: "Study nook shelves" });
      // one small, screen-parallel label per room the captions walk through
      function room(text, pos) { return api.addLabel(text, Object.assign({}, lab, { position: pos, size: 0.24, face: "camera-full" })); }
      room("Hall · study", [IX + 3.9, 3.0, IZ - 1.0]);
      room("Living room", [IX + 1.6, 3.0, IZ + 2.2]);
      room("Kitchen", [IX - 3.0, 3.0, IZ + 2.6]);
      room("Dining", [IX + 1.0, 3.0, IZ - 1.3]);
      room("Main bedroom", [IX - 3.0, 3.0, IZ - 4.6]);
      // its own lawn so the set does not float
      api.addPrimitive("circle", { name: "Interior set lawn", position: [IX, 0.01, IZ], rotation: [-90, 0, 0], radius: 16, color: C.lawn, roughness: 1 });

      // ── Path 1: first look (reveal orbit) ────────────────────────
      api.log("Plotting the tour");
      var FIRST = "First look";
      // a slow arc round the front, the house filling the frame (0° = from the street)
      api.addCameraPath(FIRST, { type: "orbit", center: [-4, 3.2, -1.4], lookAt: [-4, 3.2, -1.4], radiusStart: 19, radiusEnd: 16, heightStart: 5, heightEnd: 3.6, startAngle: -40, endAngle: 15, frames: 360 });
      var FIRST_VH = 600; // F3 QA 2026-11-28: was 1000; every stop still "comfortable" (needs 500)
      api.addSlides(FIRST, paced([
        { frame: 14, html: "<h2>[12 Linden Road]</h2><p>A [2019] architect-built family house on one of [Northside]'s quietest streets.</p>" },
        { frame: 200, html: "<p><strong>[4] beds · [2] baths · [186] m²</strong> on a [620] m² plot. Guide price <strong>[€895,000]</strong>.</p>" },
      ], 360, FIRST_VH));

      // ── Path 2: the approach ─────────────────────────────────────
      var APPROACH = "The approach";
      api.addCameraPath(APPROACH, {
        type: "keyframes", frames: 300, ease: "inOut",
        keys: [
          { position: [0.2, 1.7, 20], lookAt: [0.2, 2.4, 0], frame: 0 },
          { position: [0.2, 1.75, 14], lookAt: [0, 2.8, 0], frame: 140 },
          { position: [0.3, 1.9, 10.2], lookAt: [0, 2.6, 2], frame: 300 },
        ],
      });
      var APPROACH_VH = 500; // was 800 (needs 400)
      api.addSlides(APPROACH, paced([
        { frame: 10, html: "<p>Off-street parking for two cars, a planted front garden and a level path to the door.</p>" },
        { frame: 170, html: "<p>South-facing at the front, so the hall and living room get the morning light.</p>", dock: "right" },
      ], 300, APPROACH_VH));

      // ── Path 3: inside, room by room ─────────────────────────────
      var INSIDE = "Room by room";
      api.addCameraPath(INSIDE, {
        type: "keyframes", frames: 540, ease: "inOut",
        keys: [
          // the camera only crosses walls through openings (hall→dining x≈2.96,
          // dining→living x 0.44..1.95) or above the 2.6 m wall tops (no ceiling on the set)
          { position: [IX + 6.5, 7.2, IZ + 5.5], lookAt: [IX + 0.5, 0.5, IZ - 1.0], frame: 0 },
          { position: [IX + 4.0, 1.65, IZ - 1.0], lookAt: [IX + 0.8, 1.0, IZ - 1.4], frame: 100 },
          { position: [IX + 0.8, 1.65, IZ - 0.1], lookAt: [IX + 2.6, 0.8, IZ + 2.4], frame: 210 },
          { position: [IX + 1.3, 1.65, IZ + 1.6], lookAt: [IX - 3.0, 1.0, IZ + 2.2], frame: 320 },
          { position: [IX + 0.5, 5.6, IZ - 1.5], lookAt: [IX - 3.0, 0.5, IZ - 4.8], frame: 430 },
          { position: [IX + 7.0, 10.5, IZ + 8.5], lookAt: [IX, 0.6, IZ - 1.0], frame: 540 },
        ],
      });
      var INSIDE_VH = 1300; // was 2500 (needs 1200)
      api.addSlides(INSIDE, paced([
        { frame: 6, html: "<h2>Lift the roof</h2><p>The ground floor: <strong>[96] m²</strong>, oak floors and underfloor heating throughout.</p>" },
        { frame: 104, html: "<h2>Hall and dining</h2><p>A study nook by the door, and a table for eight at the heart of the plan.</p>", dock: "right" },
        { frame: 210, html: "<h2>Living room</h2><p>[5.9 × 3.6 m], with the oak stair to the bedrooms and a wired-in media wall.</p>" },
        { frame: 318, html: "<h2>Kitchen</h2><p>[2021] kitchen with induction hob and quartz worktops, open to the living room.</p>", dock: "right" },
        { frame: 426, html: "<h2>Main bedroom</h2><p>[4.2 × 3.4 m], fitted storage and an en-suite next door.</p>" },
      ], 540, INSIDE_VH));

      // ── Path 4: the back garden ──────────────────────────────────
      var GARDEN = "The garden";
      api.addCameraPath(GARDEN, {
        type: "keyframes", frames: 360, ease: "inOut",
        keys: [
          { position: [-9, 2.4, -15], lookAt: [-1, 1.4, -6], frame: 0 },
          { position: [3, 2.3, -17], lookAt: [-1, 1.8, -5.5], frame: 150 },
          { position: [0, 8, -33], lookAt: [0, 2.5, -4], frame: 360 },
        ],
      });
      var GARDEN_VH = 600; // was 1000 (needs 500)
      api.addSlides(GARDEN, paced([
        { frame: 12, html: "<h2>The back garden</h2><p>A raised timber terrace steps down to a [22] m lawn, with evening sun until [9 p.m.] in June.</p>" },
        { frame: 200, html: "<p>Mature oak and apple trees, a [36] m² timber deck and room for a studio at the end (subject to permission).</p>", dock: "right" },
      ], 360, GARDEN_VH));

      // ── Article ─────────────────────────────────────────────────
      api.log("Writing the listing");
      await api.setTitleCard({
        kicker: "For sale · [Northside]",
        title: "Inside [12 Linden Road]",
        dek: "A light-filled four-bedroom family house with a west-facing garden, ten minutes' walk from [Linden Park] station.",
        byline: "Listed by [Agency name] · [Agent name] · Updated [Month DD, YYYY]",
        background: C.paper,
      });
      await api.addStats({
        title: "Key facts",
        background: "#ffffff",
        html: "<p>Freehold · Energy rating <strong>[A]</strong> · Council tax band <strong>[E]</strong> · Available [now].</p>",
        items: [
          { value: 4, label: "bedrooms" },
          { value: 2, label: "bathrooms" },
          { value: 186, suffix: " m²", label: "internal floor area" },
          { value: 895000, prefix: "€", label: "guide price", locale: "en" },
        ],
      });
      await api.addSection("3d", { title: "First look", path: FIRST, height: FIRST_VH, withSlides: true });
      await api.addSection("3d", { title: "The approach", path: APPROACH, height: APPROACH_VH, withSlides: true });
      await api.addSection("3d", { title: "Room by room", path: INSIDE, height: INSIDE_VH, withSlides: true });
      await api.addSection("hotspot", {
        title: "Floor plan",
        imageUrl: api.url("thumb.png"),
        background: C.paper,
        hotspots: [
          { x: 0.35, y: 0.62, type: "info", title: "Living room", text: "[5.9 × 3.6 m]. Sliding doors to the terrace. [Replace this image with the floor plan.]" },
          { x: 0.52, y: 0.6, type: "info", title: "Hall", text: "[2.1 × 4.0 m] with a guest WC and coat cupboard." },
          { x: 0.68, y: 0.62, type: "info", title: "Kitchen · dining", text: "[4.0 × 3.4 m]. Induction hob, two ovens, quartz worktops." },
          { x: 0.39, y: 0.45, type: "info", title: "Main bedroom", text: "[4.2 × 3.4 m] with a balcony over the garden and an en-suite." },
          { x: 0.6, y: 0.45, type: "info", title: "Bedrooms 2–4", text: "[3.6 × 3.0], [3.2 × 2.9] and [2.8 × 2.6 m]; family bathroom with bath." },
          { x: 0.47, y: 0.74, type: "info", title: "Front garden", text: "Level path, two parking spaces and an EV charger." },
        ],
      });
      await api.addSection("text", {
        title: "Room by room",
        background: "#ffffff",
        html:
          "<p><strong>Living room.</strong> The best room in the house: [5.9 m] of glazing to the garden, an oak floor and a corner for a reading chair. The media wall is pre-wired.</p>" +
          "<p><strong>Kitchen and dining.</strong> Fitted in [2021] with [handleless] units, an induction hob and an integrated fridge. The table sits under a [roof light].</p>" +
          "<p><strong>Main bedroom.</strong> On the quiet garden side, with fitted wardrobes and an en-suite shower room.</p>" +
          "<p><strong>Upstairs.</strong> Three further bedrooms and a family bathroom with a bath. The landing has a desk alcove that works as a home office.</p>" +
          "<p><strong>Outside.</strong> A timber deck, lawn, an oak and two fruit trees; a garden shed and an outside tap.</p>",
      });
      await api.addSection("3d", { title: "The garden", path: GARDEN, height: GARDEN_VH, withSlides: true });
      await api.addSection("text", {
        title: "The neighbourhood",
        background: C.paper,
        html:
          "<p><strong>Schools:</strong> [Linden Primary] ([0.4 km], rated [Outstanding]) and [Northside Academy] ([1.2 km]).</p>" +
          "<p><strong>Transport:</strong> [Linden Park] station is a [10]-minute walk, with trains to [the city centre] in [18 min]. Bus [12] stops at the end of the road.</p>" +
          "<p><strong>Daily life:</strong> a bakery, a pharmacy and a [Saturday] farmers' market on [Linden Square], [5] minutes away. [Linden Park] — [40] hectares with a lake and playgrounds — is at the end of the street.</p>",
      });
      await api.addSection("text", {
        title: "Arrange a viewing",
        background: "#ffffff",
        html:
          "<p><strong>[Agent name]</strong>, [Agency name]<br>[+00 000 000 000] · [agent@agency.example]</p>" +
          "<p>Viewings by appointment, [Monday to Saturday]. Open house [Saturday DD Month], [11 a.m.–1 p.m.].</p>" +
          "<p><em>Measurements are approximate and for guidance only. Fixtures, fittings and the furniture shown are not included unless agreed. [Listing reference 000000.]</em></p>" +
          "<p><small>3D models: “Modern House” by henry ham, “House interior” by Gabriele Romagnoli (both CC-BY 3.0, via Poly Pizza); other models CC0 (Kenney, Poly Haven).</small></p>",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card        – address, one-line pitch, agent; picture = the front of the house (replace it)
     *  2 Key facts         – counter (no count-up): bedrooms, bathrooms, floor area, price
     *  3 Room by room      – hotspots: ONE picture of the floor plan, a dot per room (≤ 6)
     *  4 The neighbourhood – schools, transport, daily life
     *  5 Arrange a viewing – agent, contact, viewing times, small print
     *  6 Closing           – last line; picture = the garden or the best view (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "property-tour");
      var IX = 160, IZ = 0; // the roofless interior set (see build)
      S.clear();
      if (!S.filled) api.setProjectName("Inside [address]");
      await S.title({
        kicker: "For sale · [Neighbourhood]",
        title: "Inside [12 Linden Road]",
        dek: "[One sentence: the home's best features, e.g. a light-filled four-bedroom house with a west-facing garden.]",
        byline: "Listed by [Agency name] · [Agent name] · Updated [Month day, year]",
      }, "Your best photo of the front of the house.");

      S.block("counter", {
        count: false,
        source: "Source: [the listing agent]. [Example numbers: replace them with yours.]",
        items: [
          { value: 4, label: "[bedrooms]" },
          { value: 2, label: "[bathrooms]" },
          { value: 186, suffix: " m²", label: "[floor area inside]" },
          { value: 895000, prefix: "€", label: "[guide price]" },
        ],
      }, "Key facts", "<p>[Tenure, energy rating and when it is available, e.g. Freehold · Energy rating A · Available now.]</p>");

      // room by room: dots on the roofless ground floor
      var OV = { position: [IX + 4.5, 9.5, IZ + 7], lookAt: [IX, 0.3, IZ - 1] };
      // picture slot "main" (templates/2D-PICTURES.json), else a still of the 3D scene
      var PIC = await S.pic("main", function () { return S.still(OV); }, "your floor plan or a photo of the rooms");
      var rooms = [
        [[IX + 1.6, 0.4, IZ + 2.2], "Living room", "[Size and the best thing about it, e.g. 5.9 × 3.6 m, sliding doors to the terrace.]"],
        [[IX - 3.0, 0.4, IZ + 2.6], "Kitchen", "[Size and what is fitted, e.g. 4.0 × 3.4 m, induction hob, two ovens.]"],
        [[IX + 1.0, 0.4, IZ - 1.3], "Dining", "[Who it seats and what makes it pleasant, e.g. a table for eight under a roof light.]"],
        [[IX + 3.9, 0.4, IZ - 1.0], "Hall and study", "[Size and what is there, e.g. guest WC, coat cupboard, study nook.]"],
        [[IX - 3.0, 0.4, IZ - 4.6], "Main bedroom", "[Size and extras, e.g. fitted wardrobes and an en-suite.]"],
        [[IX + 1.0, 0.4, IZ - 4.8], "Upstairs", "[The other bedrooms and bathrooms, with sizes.]"],
      ];
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.json ? PIC.credit : "Floor plan: [Agency name]",
        caption: "[Replace this picture with your floor plan, then drag each numbered dot onto its room.] Measurements are approximate.",
        spots: S.spots(PIC, rooms.map(function (n) { var p = spot2d(OV, n[0]); return { x: p.x, y: p.y, title: n[1], text: n[2] }; })),
      }, "Room by room", "<p>[One sentence on the layout, e.g. living rooms face the garden, bedrooms the quiet side.] Tap or click a number to read about each room.</p>");

      S.text("The neighbourhood",
        "<p><strong>Schools:</strong> [names, distances and ratings]</p>" +
        "<p><strong>Transport:</strong> [nearest station or bus, walking time, journey to the centre]</p>" +
        "<p><strong>Daily life:</strong> [shops, parks and markets nearby]</p>",
        { from: 1 });

      S.text("Arrange a viewing",
        "<p><strong>[Agent name]</strong>, [Agency name]<br>[Phone] · [Email]</p>" +
        "<p>[Viewing days and times, or the next open house.]</p>" +
        "<p><em>Measurements are approximate. Fixtures and furniture shown are not included unless agreed. [Listing reference.]</em></p>",
        { from: 2 });

      await S.closing("<p>[Last line: one sentence that sums up the home.]</p>", "Your photo of the garden or the best view.");
    },
  });

})();
