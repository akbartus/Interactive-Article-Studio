/* templates/architecture-tour/template.js — "Architecture tour".
 *
 * A critic's walkthrough of a fictional new family house on an ordinary
 * suburban street. Simplified (see SIMPLIFY.md): the modern house (CC-BY) is
 * the hero; the street is one asphalt strip with pavements, two neighbours on
 * each side of the road that the captions compare it with, the planted strip
 * and one visitor for scale. A cut-away of the ground floor (house interior,
 * CC-BY, with the living-room sofa and table) stands on its own plinth for the
 * "inside" beat. Late-afternoon daylight (kloofendal HDRI).
 * Plain JavaScript, classic script. Uses only api.* inside build().
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var C = {
    paper: "#f4efe6",
    card: "#fbf8f2",
    ink: "#1b1a17",
    red: "#d6452f",
    teal: "#2e8c99",
    ochre: "#c99a2e",
    sky: "#dfe3e2",
    grass: "#8b916c",
    pavement: "#d9d1c1",
    kerb: "#bdb4a3",
    plinth: "#e9e1d2",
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
    id: "architecture-tour",
    title: "Architecture tour",
    category: "Culture",
    description: "A critic walks the reader round a new house: street approach, façade, a cut-away of the ground floor, the roof terrace, a clickable plan and a verdict.",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    build: async function (api) {
      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("The house that opens to the street");
      api.setSky(C.sky);
      api.setGrid(false);
      // late-afternoon sun from the street-side west corner: soft shadows across the white façade
      api.setLighting("daylight", { azimuth: -40, elevation: 32, area: 60, center: [0, 0, 4], sunColor: "#fff0dc" });
      api.setEffects([
        { type: "grade", params: { contrast: 0.08, temperature: 0.04, saturation: -0.12 } },
        { type: "ao", params: { radius: 0.5, intensity: 0.8 } },
        { type: "depth_fog", params: { color: C.sky, start: 35, end: 180, amount: 0.6 } },
        { type: "vignette", params: { amount: 0.2, softness: 0.7 } },
      ]);
      api.setSlideStyle({ background: C.card, opacity: 95, width: 36, direction: "left-to-center", position: "left", textColor: C.ink });

      function M(id, o) { return api.addModel("lib:" + id, o); }
      // Caption timing: give every slide enough frames to be read at a normal scroll speed
      // (230 wpm, ~1.2 s per screen; the studio's pacing model), capped by the next slide.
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
      function slab(name, x, z, w, d, h, color) {
        return api.addPrimitive("box", { name: name, position: [x, h / 2, z], width: w, height: h, depth: d, color: color, roughness: 0.95 });
      }
      var lab = { color: C.ink, background: C.card, face: "camera" };
      function label(text, pos, size) { return api.addLabel(text, Object.assign({ position: pos, size: size || 0.32, maxWidth: 9 }, lab)); }

      // ── Site: ground, pavements, one asphalt street ─────────────
      api.log("Laying out the street");
      // photographed surfaces (Poly Haven, CC0): concrete paving slabs, worn asphalt. The lawn stays a
      // flat colour: it has to match the house model's own (painted) lot.
      api.addGround({ size: 400, color: C.grass, roughness: 1 });
      var PAVING = api.texture("concrete_pavement", { color: "#e6e9ec" });
      api.applyTexture(slab("Pavement (house side)", 0, 5.6, 96, 3, 0.1, C.pavement), PAVING);
      slab("Kerb (house side)", 0, 7.05, 96, 0.2, 0.14, C.kerb);
      api.addPrimitive("box", { name: "Linden Street", position: [0, 0.03, 10], width: 96, height: 0.06, depth: 5.7, texture: api.texture("asphalt_02", { color: "#d8d6d2" }) });
      slab("Kerb (far side)", 0, 12.95, 96, 0.2, 0.14, C.kerb);
      api.applyTexture(slab("Pavement (far side)", 0, 14.4, 96, 3, 0.1, C.pavement), PAVING);
      // Front path to the house ("The front path runs straight from the kerb to a glazed door")
      api.applyTexture(slab("Front path", 1.6, 4.6, 1.6, 1.2, 0.08, C.pavement), PAVING);

      // ── The house ────────────────────────────────────────────────
      api.log("Placing the house");
      await M("modern-house", { position: [0, 0.02, -3], rotation: [0, 180, 0], scale: 1.6, name: "[Hollis House]", receiveShadow: true });

      // ── Context the text names ───────────────────────────────────
      // neighbours with garage doors (dek) either side, and the "[Northside] rooftops" across the
      // street that the roof terrace looks back at; muted so the house stays the hero
      api.log("Adding the neighbours");
      var NB = "#cfcac0";
      await M("house-suburban-b", { position: [-20, 0, -1], rotation: [0, 180, 0], tint: NB, name: "Neighbour (west)" });
      await M("house-suburban-a", { position: [20.5, 0, -1], rotation: [0, 180, 0], tint: NB, name: "Neighbour (east)" });
      await M("house-suburban-a", { position: [-15, 0, 22], tint: NB, name: "Opposite house 1" });
      await M("house-suburban-b", { position: [0, 0, 22.5], tint: NB, name: "Opposite house 2" });
      // the planted strip, "half garden, half pavement"
      await M("bush-large", { position: [-6.6, 0.05, 4.7], tint: "#9fae84", name: "Street garden" });
      await M("bush-large", { position: [6.8, 0.05, 4.7], rotation: [0, 70, 0], tint: "#9fae84", name: "Street garden" });
      // one visitor on the front path, for scale
      await M("person-woman-dress", { position: [1.2, 0.1, 5.4], rotation: [0, 200, 0], name: "Visitor" });


      // ── The cut-away: ground floor on a plinth behind the block ──
      api.log("Building the cut-away");
      var CX = 0, CZ = -64, S = 2.5;
      slab("Cut-away plinth", CX, CZ, 14, 17, 0.25, C.plinth);
      await M("house-interior", { position: [CX, 0.25, CZ], scale: S, name: "Ground floor (cut-away)", receiveShadow: true });
      var FY = 1.05; // floor level of the cut-away (walls span x -4.7..4.7, z CZ-6.4..CZ+4.5)
      // the living room the caption describes (street side)
      await M("sofa-scan", { position: [CX + 2.2, FY, CZ + 2.6], rotation: [0, 180, 0], name: "Sofa" });
      await M("coffee-table-modern", { position: [CX + 2.2, FY, CZ + 1.3], rotation: [0, 90, 0], name: "Coffee table" });
      // the two rooms the captions name; screen-parallel so they never slant across the view
      api.addLabel("Living room", Object.assign({}, lab, { position: [CX + 2.2, 3.4, CZ + 2.4], size: 0.3, maxWidth: 4, face: "camera-full" }));
      api.addLabel("Kitchen", Object.assign({}, lab, { position: [CX - 2.5, 3.4, CZ + 1.5], size: 0.3, maxWidth: 4, face: "camera-full" }));

      // ── Camera path 1: the walkthrough ───────────────────────────
      api.log("Plotting the walkthrough");
      var TOUR = "The walkthrough";
      api.addCameraPath(TOUR, {
        type: "keyframes",
        frames: 480,
        ease: "inOut",
        keys: [
          { position: [-6, 2.2, 17], lookAt: [0, 3, 0], frame: 0 },
          { position: [6.5, 1.8, 9], lookAt: [0, 3.4, 0], frame: 100 },
          { position: [17, 7, 13], lookAt: [1, 3, -2], frame: 200 },
          { position: [-8, 2.4, 11.5], lookAt: [-1, 4.2, -3], frame: 290 },
          { position: [9, 11, 6], lookAt: [2, 5, 0], frame: 380 },
          { position: [7, 15, -9.5], lookAt: [-3, 2, 14], frame: 480 },
        ],
      });
      var TOUR_VH = 1400; // F3 2026-11-28: was 2400; every stop still "comfortable" in the studio pacing check (needs 1300)
      api.addSlides(TOUR, paced([
        { frame: 10, html: "<h2>From across the street</h2><p>No garage door, no front wall: [Hollis House] sits behind a planted strip that is half garden, half pavement.</p>" },
        { frame: 106, html: "<p>A glass stair tower screened by <strong>timber fins</strong> is the one theatrical gesture, and the architects spend it well.</p>" },
        { frame: 202, html: "<p>Round the corner the plan explains itself: a white <strong>day wing</strong> on the garden, a <strong>night wing</strong> behind the tower.</p>" },
        { frame: 298, html: "<p>The front path runs straight from the kerb to a glazed door. <em>Nothing asks you to know the way in.</em></p>" },
        { frame: 392, html: "<h2>On the roof</h2><p>A planted terrace over the living room looks back across the street at the [Northside] rooftops.</p>", dock: "right" },
      ], 480, TOUR_VH));

      // ── Camera path 2: inside (the cut-away) ─────────────────────
      api.log("Plotting the cut-away tour");
      var INSIDE = "Inside the ground floor";
      api.addCameraPath(INSIDE, {
        type: "keyframes",
        frames: 360,
        ease: "inOut",
        keys: [
          { position: [CX + 11, 12, CZ - 13], lookAt: [CX, 1, CZ], frame: 0 },
          { position: [CX + 5.5, 8, CZ + 9], lookAt: [CX + 2, 1.2, CZ + 1.5], frame: 120 },
          { position: [CX - 8.5, 8, CZ + 1], lookAt: [CX - 0.5, 1.2, CZ - 1.5], frame: 240 },
          { position: [CX + 1, 18, CZ + 7], lookAt: [CX, 0.8, CZ - 1], frame: 360 },
        ],
      });
      var INSIDE_VH = 800; // was 1300 (needs 700)
      api.addSlides(INSIDE, paced([
        { frame: 10, html: "<h2>Lift the roof</h2><p>With the upper floor removed, the ground floor reads as one continuous room.</p>" },
        { frame: 128, html: "<p>The <strong>living room</strong> takes the full street front. In [November] it needs no lamps until [4 p.m.].</p>", dock: "right" },
        { frame: 246, html: "<p>The <strong>kitchen</strong> sits at the heart of the plan, with views of street, garden and stair.</p>" },
      ], 360, INSIDE_VH));

      // ── Camera path 3: the verdict orbit ─────────────────────────
      api.log("Plotting the verdict orbit");
      var VERDICT = "The whole house";
      api.addCameraPath(VERDICT, {
        type: "orbit",
        center: [0, 2.6, 0],
        radiusStart: 24,
        radiusEnd: 18,
        heightStart: 12,
        heightEnd: 5,
        startAngle: -40,
        endAngle: 45,
        lookAt: [0, 2.6, 0],
        frames: 300,
      });
      var VERDICT_VH = 700; // was 1300 (needs 600)
      api.addSlides(VERDICT, paced([
        { frame: 15, html: "<p>Seen whole, it is a modest house: <strong>[210] m²</strong> on two storeys, built for <strong>[$1.1 million]</strong>.</p>" },
        { frame: 115, html: "<p>Its ambition is not size but <em>openness</em>: a family home you can see into, and that looks back.</p>", dock: "right" },
        { frame: 215, html: "<h2>Verdict</h2><p>A small house with the manners of a public building. ★★★★☆</p>" },
      ], 300, VERDICT_VH));

      // ── Article ──────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Critic’s notebook · Architecture",
        title: "The house that opens to the street",
        dek: "The new [Hollis House] in [Northside] is small, plain and glazed where its neighbours have garage doors. That is exactly why it works.",
        byline: "By [Critic’s name], Architecture critic · [Month DD, YYYY]",
        background: C.paper,
      });

      await api.addSection("text", {
        title: "A modest brief",
        background: "#ffffff",
        html:
          "<p>Suburban houses rarely get architecture. They get a catalogue plan, a double garage and a lawn. So it is worth pausing on [Hollis House], finished this [spring] on a corner of [Linden Street] in [Northside], on a lot that held a fire-damaged bungalow for a decade.</p>" +
          "<p>The architects, [Studio Name] of [City], were asked for something simple: four bedrooms, a kitchen big enough for homework, a study, and a house that would “talk to the street instead of hiding from it.”</p>" +
          "<p>They answered with two white wings, a glass stair tower and a roof you can sit on. <strong>Scroll to walk round the house with me</strong> — from the far pavement, up the front path and onto the roof.</p>",
      });

      await api.addSection("3d", { title: "The walkthrough", path: TOUR, height: TOUR_VH, withSlides: true });

      await api.addSection("text", {
        title: "How the plan works",
        background: C.paper,
        html:
          "<p>The cleverness is in the plan, not the façade. By pushing the closed rooms — bathrooms, laundry, storage — into a thin band along the party wall, the architects freed the rest of the ground floor for one long room that runs from the street to the garden.</p>" +
          "<p>Light comes in from three sides: the street glazing, the garden doors and the glass stair tower, which works as a lantern for the whole house.</p>",
      });

      await api.addSection("3d", { title: "Inside the ground floor", path: INSIDE, height: INSIDE_VH, withSlides: true });

      await api.addSection("hotspot", {
        title: "Reading the plan",
        imageUrl: api.assets.images.thumbScene,
        background: "#ffffff",
        hotspots: [
          { x: 0.42, y: 0.18, type: "info", title: "Front path", text: "The door lines up with the gap in the hedge and the bus stop. No gate, no step: the threshold is level with the pavement." },
          { x: 0.42, y: 0.5, type: "info", title: "Living room", text: "Seven metres of glazing to the street, with a deep window seat that doubles as a bench for passers-by when the sliding panel is open." },
          { x: 0.25, y: 0.42, type: "info", title: "Stair tower", text: "Dark glass behind vertical [larch] fins. The fins are spaced to block the low western sun and to keep the stair private from the street." },
          { x: 0.6, y: 0.42, type: "info", title: "Kitchen", text: "In the middle of the plan, with sight lines to the street, the garden and the stair." },
          { x: 0.5, y: 0.66, type: "eye", title: "Night wing", text: "Bedrooms upstairs face the quiet garden side. The children’s rooms share a long desk under one window.", imageUrl: api.assets.images.emptyStage },
          { x: 0.58, y: 0.8, type: "info", title: "Roof terrace", text: "Planted with sedum and grasses; it soaks up rainwater and shades the living room. [Replace this image with the architects’ ground-floor plan.]" },
        ],
      });

      await api.addSection("text", {
        title: "By the numbers",
        background: "#ffffff",
        html:
          "<p><strong>[210] m²</strong> gross floor area, on a [640] m² lot<br>" +
          "<strong>[$1.1 million]</strong> construction cost, about [$5,200] per square metre<br>" +
          "<strong>[2.9] m</strong> ceiling height in the living room<br>" +
          "<strong>[4]</strong> bedrooms, [1] study, a [38] m² roof terrace<br>" +
          "<strong>[Net-zero]</strong> operational energy target, with [a heat pump and roof photovoltaics]</p>" +
          "<p><em>Figures from [the architects and the city planning file]; replace with verified numbers.</em></p>",
      });

      await api.addSection("3d", { title: "The whole house", path: VERDICT, height: VERDICT_VH, withSlides: true });

      await api.addSection("text", {
        title: "The verdict",
        background: C.paper,
        html:
          "<p>Not everything lands. The white render will show every rain streak within a few winters, the timber fins will need care to avoid weathering to a tired grey, and the glass street front asks a lot of a family’s appetite for being seen.</p>" +
          "<p>But the essentials are right. [Hollis House] treats an ordinary suburban lot as a piece of the street rather than a fortress behind it, and it does so with ordinary materials and one well-judged gesture: a stair you can see from the bus stop.</p>" +
          "<p><strong>Verdict: ★★★★☆</strong> — a small house with the manners of a large one.</p>" +
          "<p><em>[Hollis House], [123 Linden Street], [Northside]. Architect: [Studio Name]. Private house; not open to the public.</em></p>" +
          "<p><small>3D models: “Modern House” by henry ham, “House interior” by Gabriele Romagnoli (CC-BY 3.0, via Poly Pizza); other models CC0 (Kenney, Poly Haven).</small></p>",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture = the building from the street (replace it)
     *  2 The brief      – who built it, for whom, and the one idea that makes it work
     *  3 The walkthrough – zoomPan: ONE picture of the building; the view glides to 4 details
     *  4 By the numbers – counter (no count-up): floor area, cost, bedrooms (example numbers)
     *  5 The verdict    – what works, what does not, the verdict
     *  6 Closing        – last line; picture = the building at its best (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "architecture-tour");
      S.clear();
      if (!S.filled) api.setProjectName("[Building name]: architecture review");
      await S.title({
        kicker: "Architecture",
        title: "The [building] that [does one thing well]",
        dek: "[One sentence: what the building is, where it is, and why it is worth a look.]",
        byline: "By [Critic's name] · [Month day, year]",
      }, "Your best photo of the building from the street.");

      S.text("The brief",
        "<p>[What the building is, where it stands and who it was built for, in one or two sentences.]</p>" +
        "<p>[The architects and the one idea that makes the building work, e.g. a house that talks to the street instead of hiding from it.]</p>",
        { from: 0 });

      // the walkthrough: one high corner view, the view glides to four details
      var V = { position: [16, 8.5, 15], lookAt: [0.5, 3.2, -2] };
      // picture slot "main" (templates/2D-PICTURES.json), else a still of the 3D scene
      var PIC = await S.pic("main", function () { return S.still(V); }, "your photo of the whole building");
      var tower = spot2d(V, [-1.5, 7, 0.5]), path = spot2d(V, [1.6, 1.2, 4.6]), roof = spot2d(V, [7.5, 7, -1]);
      S.block("zoomPan", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.credit,
        caption: "[Replace this picture with your own photo, then move each step's frame onto its detail.]",
        steps: S.points(PIC, [
          { x: 0.5, y: 0.5, scale: 1, text: "<p>[First look: describe the whole building in one or two sentences, e.g. two white wings and a glass stair tower.]</p>" },
          { x: tower.x, y: tower.y, scale: 2.2, text: "<p>[Detail 1: the most striking part, and why the architects did it.]</p>" },
          { x: path.x, y: path.y, scale: 2.4, text: "<p>[Detail 2: how you arrive, e.g. the front path and the door.]</p>" },
          { x: roof.x, y: roof.y, scale: 2.2, text: "<p>[Detail 3: one more feature worth noticing, e.g. the roof terrace.]</p>" },
        ]),
      }, "The walkthrough", "<p>[One sentence inviting readers to look round the building with you.]</p>");

      S.block("counter", {
        count: false,
        source: "Source: [the architects or the city planning file]. [Example numbers: replace them with yours.]",
        items: [
          { value: 210, suffix: " m²", label: "[floor area]" },
          { value: 1.1, decimals: 1, prefix: "$", suffix: " million", label: "[construction cost]" },
          { value: 4, label: "[bedrooms]" },
        ],
      }, "By the numbers", "");

      S.text("The verdict",
        "<p>[What does not work, in one or two sentences.]</p>" +
        "<p>[What does work, and your verdict in one line, e.g. Verdict: ★★★★☆, a small house with the manners of a large one.]</p>" +
        "<p><em>[Building name, address. Architect: name. Open to the public: yes / no.]</em></p>",
        { from: 3 });

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the building at its best, e.g. at dusk.");
    },
  });

})();
