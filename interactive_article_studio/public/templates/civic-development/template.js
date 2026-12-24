/* templates/civic-development/template.js — "Development project: before & after" (Civic).
 *
 * A 2D-first story about one proposed building: the site today and as planned (drag slider), the
 * key numbers (homes, height, cost), a closer look at the plan, the timeline from application to
 * move-in, the case for it and the concerns, and the dates to comment. One optional 3D part, "How
 * tall is it?": a plain massing block at the proposed height between two-storey houses, with a
 * person and a car for scale and a see-through plane at the height allowed today.
 * The 2D version is a shorter, simpler article (see build2d; templates/simple2d.js).
 *
 * Structure
 *   title card · "What's planned" text · beforeAfter (addBeforeAfter: Today | The plan) ·
 *   counter callout (no count-up): homes, storeys, cost · counter "versus" (height vs allowed) ·
 *   3D "How tall is it?" (stills in 2D) · hotspot section "A closer look" (notes on the plan
 *   picture) · timeline "From proposal to move-in" · "The case for it" / "The concerns" ·
 *   "How to comment" · closing · "How we reported this" · "Sources"
 *
 * SAMPLE (fictional): 142 homes (28 below market rate), 5 storeys / 62 ft (allowed 45 ft),
 *   $48 million, 96 parking spaces, 6,000 sq ft of shops. Pictures: generated placeholders; the
 *   "after" picture is an edit of the "before" picture so both line up in the slider.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  var FT = 0.3048;
  var SAMPLE = "Sample figures: replace with the project's own.";

  // One notes section after the closing (methodology / sources): keeps the first section that build()
  // put after the closing (in AI drafts with its drafted words), drops the rest, writes the instructions.
  function tail2d(ctx, S, title, html) {
    var secs = ctx.sections, c = -1;
    for (var i = secs.length - 1; i >= 0; i--) if (secs[i] && secs[i].iasClosing) { c = i; break; }
    if (c < 0) return;
    var t = secs[c + 1];
    var rest = secs.splice(c + 2);
    if (!t) { t = { type: "article", bgColor: "#f5f3ee", minHeight: 100 }; secs.push(t); }
    if (S.filled && t.content) {
      // drafted notes: keep the words of every notes section, in one
      rest.forEach(function (r) { if (r && r.content) t.content += (r.title ? "<h3>" + String(r.title).replace(/</g, "&lt;") + "</h3>" : "") + r.content; });
    } else { t.title = title; t.content = IAS.sanitizeHTML ? IAS.sanitizeHTML(html) : html; }
  }
  IAS.templates.register({
    id: "civic-development",
    title: "Development project: before & after",
    category: "Civic",
    inspiredBy: "Local development coverage",
    description: "One proposed building: the site today and as planned, key numbers, a closer look, the timeline, the case for it and the concerns, and when to comment. Optional 3D height view.",
    storyboard: "storyboard.svg",
    estMinutes: 30,
    landing: "story",

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, each with [bracketed] instructions saying what to write:
     *  1 Title card    – what is planned where, dek, byline; picture (replace it)
     *  2 What's planned – one paragraph: who wants to build what, and what needs approval
     *  3 Today and as planned – beforeAfter slider: a photo of the site and the developer's rendering
     *  4 Key numbers   – counter (no count-up): homes, height, cost, with the source
     *  5 For and against – who supports it, who objects, and why
     *  6 Closing       – how and when readers can comment + picture (replace it)
     *  7 How we reported this – documents read, people asked, sources (after the closing)
     * Figures are fictional sample data, marked in the blocks.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "civic-development");
      var img = function (f) { return api.url("img/" + f); };
      S.clear();
      if (!S.filled) api.setProjectName("[Project name]: before and after");
      await S.title({
        kicker: "[Publication] · Development",
        title: "What's planned for [the site]",
        dek: "[One sentence: what would be built where (e.g. the lot at Main and 5th), what it replaces, and when readers can have their say.]",
        byline: "By [Your name] · [Date]",
      }, "A photo of the site today, or the developer's rendering (credited).");

      S.text("What's planned",
        "<p>[Who wants to build what, where, in one or two sentences.]</p>" +
        "<p>[What needs approval, e.g. a rezoning or a height exception, and when the next hearing or vote is.]</p>",
        { from: 0 });

      var B4 = await S.pic("before", img("before.jpg"), "a photo of the site today"), AF = await S.pic("after", img("after.jpg"), "the developer's rendering, from the same spot");
      S.block("beforeAfter", {
        before: { src: B4.src, alt: B4.alt, label: "Today" },
        after: { src: AF.src, alt: AF.alt, label: "The plan" },
        start: 50,
        caption: "[Replace both pictures: a photo of the site today and the developer's rendering from the same spot.]",
        credit: "Photo: [Photographer] · Rendering: [Developer or architect]",
      }, "The site today and as planned", "<p>Drag the handle to compare.</p>");

      S.block("counter", {
        count: false,
        source: "[The application or staff report, with its date] " + SAMPLE,
        items: [
          { value: 142, label: "[homes, and how many below market rent]" },
          { value: 62, suffix: " ft", label: "[tall, and the height allowed today, e.g. 45 ft]" },
          { value: 48, prefix: "$", suffix: "M", label: "[estimated cost, and whether city money is involved]" },
        ],
      }, "Key numbers", "");

      var forAgainst = "<p><strong>For:</strong> [Who supports it and their main reason, e.g. the city needs more homes. Give one number.]</p>" +
        "<p><strong>Against:</strong> [Who objects and their main reason, e.g. too tall next to small houses, more traffic.]</p>";
      if (S.filled && S.texts[2]) { S.text("", "", { from: 1 }); S.text("", "", { from: 2 }); } // drafted: keep both sides
      else S.text("For and against", forAgainst, { from: 1 });

      await S.closing("<p>[How readers can comment: by email to whom, until when, and the date and place of the hearing.]</p>",
        "A photo of the neighbourhood or a public meeting.");

      tail2d(ctx, S, "How we reported this",
        "<p>[Which documents you read, e.g. the application, staff report and traffic study, and who you spoke with.]</p>" +
        "<p><strong>Sources:</strong> [planning case number and link]; [zoning code section].</p>" +
        "<p>Questions or corrections: [email]</p>");
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      api.setProjectName("[Project name] before & after");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      // ── optional 3D: the height in context ────────────────────────────────
      var has3D = false;
      try {
        api.log("Building the massing scene");
        api.setLighting("daylight", { area: 90, center: [0, 0, -4], azimuth: 35, elevation: 50 });
        api.setSky("#e4e8e8");
        api.setGrid(false);
        var tx = function (n, o) { return api.texture ? api.texture(n, o) : undefined; };
        api.addGround({ size: 180, color: "#cdd3bf", roughness: 0.95 });
        api.addPrimitive("box", { position: [0, 0.03, 9], width: 120, depth: 8, height: 0.06, color: "#77756f", texture: tx("asphalt_02"), name: "Street" });
        api.addPrimitive("box", { position: [0, 0.08, 3.5], width: 120, depth: 3, height: 0.16, color: "#d9d5cc", texture: tx("concrete_pavement", { color: "#eeebe4" }), name: "Sidewalk" });
        var H = 62 * FT, ALLOWED = 45 * FT;
        api.addPrimitive("box", { position: [0, H / 2, -8], width: 30, depth: 18, height: H, color: "#e6ddcd", roughness: 0.9, name: "Proposed building (massing)" });
        api.addPrimitive("box", { position: [0, ALLOWED, -8], width: 31.5, depth: 19.5, height: 0.08, color: "#2e8c99", opacity: 0.35, name: "Height allowed today (45 ft)" });
        api.addLabel("Proposed: 62 ft", { position: [0, H + 1.6, -8], size: 0.6, color: "#1b1a17", background: "#fbf8f2", face: "camera" });
        api.addLabel("Allowed today: 45 ft", { position: [17.5, ALLOWED + 0.8, 1], size: 0.45, color: "#1b1a17", background: "#fbf8f2", face: "camera" });
        await api.addModel(api.lib("house-suburban-b"), { position: [-21, 0, -6], name: "Neighbouring house (west)" });
        await api.addModel(api.lib("house-suburban-a"), { position: [21, 0, -6], rotation: [0, 180, 0], name: "Neighbouring house (east)" });
        await api.addModel(api.lib("person-woman"), { position: [-3, 0.16, 3.6], rotation: [0, 160, 0], name: "Person for scale" });
        await api.addModel(api.lib("car-sedan"), { position: [7, 0.06, 9.5], rotation: [0, 90, 0], name: "Car for scale" });
        await api.addModel(api.lib("street-tree"), { position: [-12, 0.16, 3.2] });
        await api.addModel(api.lib("street-tree"), { position: [12, 0.16, 3.2] });
        api.addCameraPath("Height in context", {
          type: "keyframes", frames: 360, ease: "inOut",
          keys: [
            { position: [-4, 1.7, 34], lookAt: [0, 7, -8] },
            { position: [46, 9, 34], lookAt: [6, 7, -6] },
            { position: [-46, 40, 58], lookAt: [0, 4, -6] },
          ],
        });
        api.addSlides("Height in context", [
          { frame: 10, duration: 90, html: "<h2>From across the street</h2><p>The building as a plain block, at eye level.</p>" },
          { frame: 140, duration: 90, html: "<p>At <strong>62 feet</strong> it is almost four times as tall as the [one-storey] houses next door. The blue line marks the 45 feet allowed today.</p>" },
          { frame: 270, duration: 80, html: "<p>From above: the building fills the old parking lot; parking goes [underground].</p>" },
        ]);
        has3D = true;
      } catch (e) {
        api.log("Massing scene skipped: " + (e && e.message ? e.message : e));
      }

      await api.setTitleCard({
        kicker: "[Publication] · Development",
        title: "What's planned for [the lot at Main and 5th]",
        dek: "A five-storey building with 142 homes and ground-floor shops would replace a parking lot. What it would look like, and when you can comment.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of a new apartment building rising beside small houses, with a crane (placeholder)" },
      });

      await api.addSection("text", {
        title: "What's planned",
        background: WHITE,
        html:
          "<p>[Developer] wants to build a five-storey building with 142 apartments on the [1.3]-acre parking lot at [Main Street and 5th Avenue], empty since [the store closed in 2021].</p>" +
          "<p>The project needs a [rezoning / height variance] because the site's zoning allows 45 feet; the plan is 62. The [planning commission] holds a hearing on [date].</p>",
      });

      await api.addBeforeAfter({
        title: "The site today and as planned",
        before: { src: img("before.jpg"), alt: "Street view of the empty parking lot with a fence, a small house on the left and a one-storey shop on the right (placeholder illustration)", label: "Today" },
        after: { src: img("after.jpg"), alt: "The same street view with a five-storey apartment building with shops and balconies where the parking lot was (placeholder illustration)", label: "The plan" },
        start: 50,
        caption: "Drag the divider. Placeholder illustrations: replace with a photo of the site and the developer's rendering, credited.",
        background: PAPER,
      });

      if (B && B.add) B.add("counter", {
        style: "callout",
        count: false,
        items: [
          { value: 142, label: "homes, [28] of them below market rent" },
          { value: 5, label: "storeys, with shops on the ground floor" },
          { value: 48, prefix: "$", suffix: "M", label: "estimated cost, [no] city money" },
        ],
        source: "[Developer] application to [City], [date]. " + SAMPLE,
      }, { title: "Key numbers", background: WHITE });

      if (B && B.add) B.add("counter", {
        style: "versus",
        items: [{ value: 62, compare: 45, suffix: " ft", toLabel: "Proposed", compareLabel: "Allowed today", label: "building height" }],
        source: "[City] zoning code, [section]; [Developer] plans. " + SAMPLE,
      }, { title: "Taller than the rules allow", background: WHITE });

      if (has3D) await api.addSection("3d", { title: "How tall is it?", path: "Height in context", height: 360 });

      await api.addSection("hotspot", {
        title: "A closer look at the plan",
        imageUrl: img("after.jpg"),
        background: PAPER,
        hotspots: [
          { x: 0.52, y: 0.27, type: "info", title: "Balconies", text: "Most of the [142] apartments get a balcony. [Number] are family-size, with three bedrooms." },
          { x: 0.7, y: 0.55, type: "info", title: "Shops", text: "About [6,000] square feet of shops and a café on the ground floor." },
          { x: 0.42, y: 0.66, type: "info", title: "Sidewalk and trees", text: "The sidewalk widens to [12] feet with [eight] new street trees." },
          { x: 0.9, y: 0.6, type: "info", title: "Parking", text: "[96] spaces, entered from [5th Avenue]. Neighbours worry about street parking." },
        ],
      });

      if (B && B.add) B.add("timeline", {
        events: [
          { when: "[March 2026]", title: "Application filed", text: "[Developer] submits plans to the city." },
          { when: "[Date]", title: "Planning commission hearing", text: "The commission recommends approval or denial. Public comment is open." },
          { when: "[Date]", title: "Council vote", text: "The council decides on the [rezoning]. Public comment again." },
          { when: "[2027]", title: "Construction could start", text: "About [20] months of building work." },
          { when: "[2029]", title: "First residents", text: "If everything stays on schedule." },
        ],
      }, { title: "From proposal to move-in", background: WHITE });

      await api.addSection("text", {
        title: "The case for it",
        background: PAPER,
        html: "<p>Supporters, including [groups], say [City] needs more homes: [number] households are on the waiting list for affordable housing, and rents rose [percent] since [year]. The project would add [amount] a year in property taxes and turn an empty lot into [shops and a wider sidewalk].</p>",
      });
      await api.addSection("text", {
        title: "The concerns",
        background: PAPER,
        html: "<p>Neighbours on [street] say the building is too tall next to one- and two-storey houses and will bring more traffic and street parking. [Group] asks for [more affordable units / a lower height]. A traffic study by [firm] found [result].</p>",
      });

      await api.addSection("text", {
        title: "How to comment",
        background: WHITE,
        html:
          "<ul>" +
          "<li><strong>In writing</strong> until [date]: email [planner name] at [email], quoting case number [number].</li>" +
          "<li><strong>In person</strong> at the [planning commission] hearing on [date], [time], [place].</li>" +
          "<li><strong>See the plans</strong> at [link] or at [City Hall, room], [hours].</li>" +
          "</ul>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of neighbours gathered around a cardboard model of a building at a public meeting (placeholder)", caption: "A public meeting about [Project name].", kicker: "Comments are open until [date]." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>We read [Developer]'s application, the staff report and the traffic study, and compared the plan with the zoning code for the site. We spoke with [the developer], [neighbours] and [city planners]. The 3D view, if shown, is a simple block at the planned height, not the architect's design.</p>" +
          "<p>Questions or corrections: [email].</p>",
      });
      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>[City] planning case [number]: application, plans and staff report, [link]</li>" +
          "<li>[City] zoning code, [section]</li>" +
          "<li>[Firm], traffic study, [date]</li></ul>" +
          "<p><em>This template ships with fictional sample figures and placeholder pictures. Replace them before publishing. 3D models: CC0 library (see the studio's credits).</em></p>",
      });
    },
  });
})();
