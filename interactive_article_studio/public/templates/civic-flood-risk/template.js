/* templates/civic-flood-risk/template.js — "Flood risk" (Civic).
 *
 * A 2D-first local flood / weather risk explainer: your area's risk in plain numbers, the highest
 * crests at the river gauge, a drawn map of the flood zones, a way out to the shelter, what to do
 * now and where to get help. One optional 3D part: "How deep is the water?" — three identical houses
 * with 1, 3 and 6 feet of water next to a person and a car, because depth is easier to judge against
 * real objects than against a number.
 * The 2D version is a shorter, simpler article (see build2d; templates/simple2d.js).
 *
 * Structure
 *   title card · "Your area's risk" text · counter "ratio" (26 in 100 over a 30-year mortgage) +
 *   counter "units" (homes in the high-risk zone) · chartSteps column "The highest crests" ·
 *   3D "How deep is the water?" (stills in 2D) · svgSteps "The flood zones" (drawn map) ·
 *   mapRoute "The way out" · "What to do now" · "Where to get help" · closing ·
 *   "How we reported this" · "Sources"
 *
 * Public data (optional): the studio's Fetch public data / assistant tools give real numbers —
 *   USGS river gauge (gauge height series), NWS active alerts, FEMA flood-insurance claims. The
 *   crests below are SAMPLE data: replace them with your gauge's record (USGS / NWS flood history).
 * Real facts used: a "100-year" flood has a 1% chance each year → 1 − 0.99^30 ≈ 26% over 30 years;
 *   NWS: 6 inches of fast-moving water can knock over an adult, 12 inches can carry away most cars;
 *   NFIP policies usually take 30 days to start.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  // sample crests (ft) at the [River] gauge; flood stage 21 ft, major 28 ft
  var CRESTS = [["1993", 31.4], ["2008", 29.1], ["2013", 27.8], ["2017", 30.2], ["2019", 32.6], ["2025", 28.4]];
  var SAMPLE = "Sample figures: replace with your gauge's record.";

  // drawn town map (viewBox 1000×700): river, flood zones, neighbourhoods, levee, shelter
  var MAP_BASE =
    '<rect width="1000" height="700" fill="#efeae0"/>' +
    '<path d="M0 120 L1000 60 L1000 0 L0 0Z" fill="#e4ddcd"/>' +
    '<g stroke="#ffffff" stroke-width="12" fill="none" stroke-linecap="round"><path d="M80 0 L140 700"/><path d="M0 260 L1000 220"/><path d="M520 0 L470 700"/><path d="M820 0 L880 700"/><path d="M0 520 L1000 560"/></g>';
  var MAP_ZONES =
    '<path id="zoneMod" d="M0 330 C180 300 330 380 520 360 C700 340 820 390 1000 360 L1000 700 L0 700Z" fill="#9fb8bf" opacity=".35"/>' +
    '<path id="zoneHigh" d="M0 420 C200 380 330 470 520 450 C690 430 820 480 1000 450 L1000 700 L0 700Z" fill="#5f8a94" opacity=".45"/>';
  var MAP_RIVER = '<path id="river" d="M-20 560 C200 520 330 620 520 590 C700 560 820 620 1020 580" stroke="#8fb3bd" stroke-width="44" fill="none"/>';
  var MAP_PLACES =
    '<g id="levee"><path d="M560 500 C700 485 820 520 1000 500" stroke="#6b6358" stroke-width="7" stroke-dasharray="14 8" fill="none"/><text x="760" y="478" font-size="30" fill="#4a453e" font-family="Helvetica, Arial, sans-serif">Levee</text></g>' +
    '<g id="riverside"><rect x="150" y="414" width="230" height="66" rx="8" fill="#fffdf8" stroke="#6b6358"/><text x="265" y="458" text-anchor="middle" font-size="30" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">[Riverside]</text></g>' +
    '<g id="oldtown"><rect x="540" y="294" width="230" height="66" rx="8" fill="#fffdf8" stroke="#6b6358"/><text x="655" y="338" text-anchor="middle" font-size="30" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">[Old Town]</text></g>' +
    '<g id="shelter"><circle cx="300" cy="120" r="22" fill="#1b1a17"/><path d="M289 121 L300 110 L311 121 M293 120 L293 131 L307 131 L307 120" stroke="#fff" stroke-width="3" fill="none"/><text x="334" y="128" font-size="30" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">Shelter: [school]</text></g>';
  var MAP_ZONE_LABELS =
    '<text id="lblHigh" x="40" y="650" font-size="30" font-weight="700" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">High risk: 1% chance a year</text>' +
    '<text id="lblMod" x="40" y="385" font-size="30" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">Moderate risk: 0.2% a year</text>';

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
  function svg(inner) { return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">' + inner + "</svg>"; }

  IAS.templates.register({
    id: "civic-flood-risk",
    title: "Flood risk",
    category: "Civic",
    inspiredBy: "Newsroom flood-risk guides",
    description: "Your area's flood risk in plain numbers: past crests at the river gauge, a map of the flood zones, the way to the shelter, what to do now and where to get help. Optional 3D view of water depth.",
    storyboard: "storyboard.svg",
    estMinutes: 35,
    landing: "story",

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, each with [bracketed] instructions saying what to write:
     *  1 Title card    – the question, dek, byline; picture (replace it)
     *  2 Your area's risk – one paragraph with the key number
     *  3 The flood zones and the way out – mapRoute on ONE map picture (replace it with your town's
     *    flood map, e.g. a FEMA map screenshot): high-risk area → streets to take → the shelter
     *  4 One in four   – counter "ratio": the real FEMA arithmetic (1% a year ≈ 26% over 30 years)
     *  5 What to do now – a short checklist with the help numbers
     *  6 Closing       – last line + picture (replace it)
     *  7 How we reported this – data and sources (after the closing)
     * Real facts kept with their source: FEMA's 1%-a-year zone, NWS "Turn around, don't drown"
     * depths, 30-day wait for NFIP policies. Place names are [placeholders].
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "civic-flood-risk");
      S.clear();
      if (!S.filled) api.setProjectName("[Town] flood risk");
      await S.title({
        kicker: "[Publication] · Flood guide",
        title: "How exposed is [Town] to the next flood?",
        dek: "[One sentence: how often the river has flooded, and what readers will learn here.]",
        byline: "By [Your name] · [Date]",
      }, "A photo of a past flood in your town (credited).");

      S.text("Your area's risk",
        "<p>[How many homes are in the high-risk flood zone, and where. Source: FEMA's flood maps.]</p>" +
        "<p>In that zone the chance of a flood is at least <strong>1% in any year</strong>: about <strong>one in four</strong> over a 30-year mortgage.</p>",
        { from: 0 });

      // picture slot "map" (templates/2D-PICTURES.json), else the drawn map
      var MP = await S.pic("map", function () { return S.drawing(svg(MAP_BASE + MAP_ZONES + MAP_RIVER + MAP_PLACES + MAP_ZONE_LABELS)); }, "your town's flood map, e.g. from msc.fema.gov");
      S.block("mapRoute", {
        src: MP.src,
        alt: MP.alt,
        credit: MP.json ? MP.credit : "Map: [FEMA flood map / your newsroom], [date]",
        caption: "[Replace the map with your town's flood map, then drag each stop to its place.]",
        points: S.points(MP, [
          { x: 0.27, y: 0.64, label: "[Riverside]", text: "[The area most at risk: which streets flood first, and how many homes are there.]" },
          { x: 0.16, y: 0.36, label: "[Elm St]", text: "[The street to take out, and the roads or bridges to avoid because they close first.]" },
          { x: 0.16, y: 0.17, label: "[Hill Rd]", text: "[Where the route reaches high ground.]" },
          { x: 0.3, y: 0.17, label: "Shelter", text: "[Where the shelter is, when it opens, and whether pets are allowed.]" },
        ]),
      }, "The flood zones and the way out", "<p>[One sentence: where the water goes, and the city's recommended way to the shelter.]</p>");

      S.block("counter", {
        style: "ratio",
        items: [{ value: 26, of: 100, label: "chance of at least one flood in 30 years for a home in the high-risk zone" }],
        source: "FEMA flood-zone definition (1% annual chance); 1 − 0.99³⁰ ≈ 26%.",
      }, "One in four", "");

      S.text("What to do now",
        "<ul>" +
        "<li><strong>Sign up for alerts</strong> from [county emergency management] at [link].</li>" +
        "<li><strong>Check your flood zone</strong> at msc.fema.gov. Home insurance usually does not cover floods, and a new flood policy usually takes <strong>30 days</strong> to start.</li>" +
        "<li><strong>Turn around, don't drown.</strong> The National Weather Service says 6 inches of fast-moving water can knock over an adult, and 12 inches can carry away most cars.</li>" +
        "<li><strong>Help:</strong> 911 in an emergency; [county emergency management phone]; free sandbags at [place, hours].</li>" +
        "</ul>",
        { from: 1 });

      await S.closing("<p>[Last line: one sentence readers will remember, e.g. the time to get ready is before the river rises.]</p>",
        "A photo of the river on a calm day.");

      tail2d(ctx, S, "How we reported this",
        "<p>[Where the flood zones and home counts come from, with the date, e.g. FEMA National Flood Hazard Layer and county parcel data.]</p>" +
        "<p><strong>Sources:</strong> FEMA Flood Map Service Center (msc.fema.gov); National Weather Service flood safety guidance; [county emergency management].</p>" +
        "<p>Questions or corrections: [email]</p>");
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      api.setProjectName("[Town] flood risk");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      // ── optional 3D: how deep is 1, 3 and 6 feet of water ─────────────────
      var has3D = false;
      try {
        api.log("Building the water-depth scene");
        api.setLighting("overcast", { area: 70, center: [0, 0, 0] });
        api.setSky("#dfe4e3");
        api.setGrid(false);
        api.addGround({ size: 140, color: "#cdd3bf", roughness: 0.95 });
        var DEPTHS = [[0.3048, "1 foot"], [0.9144, "3 feet"], [1.8288, "6 feet"]];
        var X = [-26, 0, 26];
        for (var i = 0; i < 3; i++) {
          await api.addModel(api.lib("house-suburban-a"), { position: [X[i], 0, -2], name: "House " + (i + 1) });
          await api.addModel(api.lib("person-man"), { position: [X[i] - 1.5, 0, 4.6], rotation: [0, 20, 0], name: "Person for scale " + (i + 1) });
          await api.addModel(api.lib("car-sedan"), { position: [X[i] + 3.2, 0, 5.2], rotation: [0, 80, 0], name: "Car for scale " + (i + 1) });
          api.addPrimitive("box", { position: [X[i], DEPTHS[i][0] / 2, 1.5], width: 15, depth: 16, height: DEPTHS[i][0], color: "#5d8fa0", opacity: 0.55, roughness: 0.1, name: "Water " + DEPTHS[i][1] });
          api.addLabel(DEPTHS[i][1] + " of water", { position: [X[i], 6.6, -2], size: 0.55, color: "#1b1a17", background: "#fbf8f2", face: "camera" });
        }
        api.addCameraPath("Water depth", {
          type: "keyframes", frames: 360, ease: "inOut",
          keys: [
            { position: [0, 14, 46], lookAt: [0, 1.5, 0] },
            { position: [-26, 2.2, 15], lookAt: [-26, 1.2, 0] },
            { position: [0, 2.2, 15], lookAt: [0, 1.2, 0] },
            { position: [26, 2.4, 15], lookAt: [26, 1.4, 0] },
          ],
        });
        api.addSlides("Water depth", [
          { frame: 10, duration: 70, html: "<h2>Three houses, three floods</h2><p>The same house with 1, 3 and 6 feet of water.</p>" },
          { frame: 115, duration: 70, html: "<p><strong>1 foot</strong> soaks floors and walls. Most cars stall in less.</p>" },
          { frame: 215, duration: 70, html: "<p><strong>3 feet</strong> reaches outlets and furnaces. Wiring and walls must be replaced.</p>" },
          { frame: 300, duration: 55, html: "<p><strong>6 feet</strong> is over most adults' heads. The [2019] crest put [Riverside] under about this much.</p>" },
        ]);
        has3D = true;
      } catch (e) {
        api.log("Water-depth scene skipped: " + (e && e.message ? e.message : e));
      }

      await api.setTitleCard({
        kicker: "[Publication] · Flood guide",
        title: "How exposed is [Town] to the next flood?",
        dek: "The [River] has passed flood stage [six] times since 1993. Where the water goes, how deep it gets and what to do before it comes.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of a river flooding a small-town street, with a gauge pole in the water (placeholder)" },
      });

      await api.addSection("text", {
        title: "Your area's risk",
        background: WHITE,
        html:
          "<p>About [1,240] homes in [Town] are in FEMA's high-risk flood zone, where the chance of flooding is at least <strong>1% in any year</strong>. That is the so-called “100-year flood”, a name that misleads: it can happen two years in a row.</p>" +
          "<p>Over a 30-year mortgage, a 1% yearly chance adds up to about <strong>one in four</strong>. [Check today's alerts and the river level: see “How we reported this”.]</p>",
      });

      if (B && B.add) B.add("counter", {
        style: "ratio",
        items: [{ value: 26, of: 100, label: "chance of at least one flood in 30 years for a home in the high-risk zone" }],
        source: "FEMA flood-zone definition (1% annual chance); 30-year probability calculated by [Publication].",
      }, { title: "One in four", background: WHITE });

      if (B && B.add) B.add("counter", {
        style: "units",
        items: [{ value: 1240, unit: 100, icon: "house", locale: "en-US", label: "homes in the high-risk zone in [Town]" }],
        source: "FEMA National Flood Hazard Layer; [county] parcel data, [year]. " + SAMPLE,
      }, { title: "Homes in the high-risk zone", background: PAPER });

      if (B && B.add) B.add("chartSteps", {
        type: "column",
        options: { suffix: " ft", decimals: 1, min: 0, source: "Source: [USGS gauge number, River at Town]; NWS flood history. " + SAMPLE },
        steps: [
          { title: "Highest crests at the [River] gauge, in feet", data: CRESTS, highlight: [], text: "<p>The six highest crests on record at the [River at Town] gauge.</p>" },
          { title: "Highest crests at the [River] gauge, in feet", data: CRESTS, highlight: "2019", text: "<p>The record: <strong>32.6 feet</strong> in [month] 2019, 11.6 feet above flood stage.</p>" },
          { title: "Highest crests at the [River] gauge, in feet", data: CRESTS, highlight: ["2017", "2019", "2025"], text: "<p>Three of the six came in the last decade. Flood stage is <strong>21 feet</strong>; above 28 feet, the National Weather Service calls it a major flood.</p>" },
        ],
      }, { title: "The highest crests", background: WHITE });

      if (has3D) await api.addSection("3d", { title: "How deep is the water?", path: "Water depth", height: 360 });

      var zonesSVG = svg(MAP_BASE + MAP_ZONES + MAP_RIVER + MAP_PLACES + MAP_ZONE_LABELS);
      if (B && B.add) B.add("svgSteps", {
        svg: zonesSVG,
        alt: "Drawn map of [Town]: the river along the bottom, a high-risk flood zone beside it, a wider moderate-risk zone, the [Riverside] and [Old Town] neighbourhoods, a levee and the shelter on high ground",
        steps: [
          { show: ["river"], highlight: ["river"], text: "<p>The [River] runs along the south edge of town.</p>" },
          { show: ["zoneHigh", "lblHigh"], highlight: ["zoneHigh", "lblHigh"], text: "<p>The <strong>high-risk zone</strong>: a 1% chance of flooding every year. Lenders require flood insurance here.</p>" },
          { show: ["zoneMod", "lblMod"], highlight: ["zoneMod", "lblMod"], text: "<p>The <strong>moderate-risk zone</strong>: 0.2% a year. No insurance requirement, but about [a quarter] of claims come from outside the high-risk zone.</p>" },
          { show: ["riverside", "oldtown", "levee"], highlight: ["riverside"], text: "<p><strong>[Riverside]</strong> has the most homes in the high-risk zone. [Old Town] sits behind the levee, which is rated for [a 1% flood].</p>" },
          { show: ["shelter"], highlight: ["shelter"], text: "<p>The shelter at <strong>[school]</strong> is on high ground, outside both zones.</p>" },
        ],
        phoneZoom: false,
        caption: "Simplified drawing based on FEMA flood maps. Check your own address at msc.fema.gov.",
      }, { title: "The flood zones", background: PAPER });

      var routeSVG = svg(MAP_BASE + MAP_ZONES.replace(/ id="zone\w+"/g, "") + MAP_RIVER.replace(' id="river"', ""));
      if (B && B.add) B.add("mapRoute", {
        svg: routeSVG,
        alt: "Drawn map of [Town] with the way from [Riverside] north to the shelter at [school]",
        points: [
          { x: 0.27, y: 0.62, label: "[Riverside]", text: "Leave early: [Riverside] streets flood first, often before the river crests." },
          { x: 0.16, y: 0.36, label: "[Elm St]", text: "Head north on [Elm Street]. Avoid [River Road] and the [Main Street] bridge: they close first." },
          { x: 0.16, y: 0.17, label: "[Hill Rd]", text: "[Hill Road] stays above the moderate-risk zone." },
          { x: 0.3, y: 0.17, label: "Shelter", text: "The shelter at [school] opens when the city issues an evacuation order. Pets welcome [yes/no]." },
        ],
      }, { title: "The way out", background: WHITE, content: "<p>Know your route before you need it. This is the city's recommended way from [Riverside] to the shelter.</p>" });

      await api.addSection("text", {
        title: "What to do now",
        background: PAPER,
        html:
          "<ul>" +
          "<li><strong>Sign up for alerts</strong> from [county emergency management] at [link]. Weather alerts also come to most phones automatically.</li>" +
          "<li><strong>Check your flood zone</strong> at msc.fema.gov, then ask your insurer about flood cover. Home insurance usually does not cover floods, and a new flood policy usually takes <strong>30 days</strong> to start.</li>" +
          "<li><strong>Move valuables and papers up</strong>, and take photos of your belongings for a claim.</li>" +
          "<li><strong>Turn around, don't drown.</strong> The National Weather Service says 6 inches of fast-moving water can knock over an adult, and 12 inches can carry away most cars.</li>" +
          "</ul>",
      });

      await api.addSection("text", {
        title: "Where to get help",
        background: WHITE,
        html:
          "<ul>" +
          "<li><strong>Emergency:</strong> 911.</li>" +
          "<li><strong>[County] emergency management:</strong> [phone], [link].</li>" +
          "<li><strong>Sandbags:</strong> free at [location], [hours].</li>" +
          "<li><strong>Flood insurance:</strong> FloodSmart.gov (the National Flood Insurance Program) or your insurance agent.</li>" +
          "<li><strong>After a flood:</strong> FEMA assistance at DisasterAssistance.gov when a disaster is declared.</li>" +
          "</ul>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of a calm river after a flood, with houses raised on stilts and people walking on a levee (placeholder)", caption: "The [River] at [place], after the water went down.", kicker: "The river will rise again. The time to get ready is before it does." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>Flood zones come from FEMA's National Flood Hazard Layer, downloaded [date]. We counted homes in each zone with [county] parcel data. Crest heights come from the [USGS gauge number] record and the National Weather Service's flood history for the gauge.</p>" +
          "<p>In the studio, <em>Fetch public data</em> (or the assistant with web lookups on) can pull the <em>USGS river gauge</em> series, <em>NWS active alerts</em> and <em>FEMA flood-insurance claims</em> for your county, each with its source line. USGS calls recent gauge readings provisional.</p>" +
          "<p>Questions or corrections: [email].</p>",
      });
      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>FEMA, National Flood Hazard Layer and Flood Map Service Center (msc.fema.gov)</li>" +
          "<li>U.S. Geological Survey, [gauge number] gauge height, [period]</li>" +
          "<li>National Weather Service, flood categories and history for [gauge]; “Turn Around Don't Drown” safety guidance</li>" +
          "<li>[County] emergency management, evacuation routes and shelters</li></ul>" +
          "<p><em>This template ships with fictional sample figures and a drawn sample map. Replace them before publishing.</em></p>",
      });
    },
  });
})();
