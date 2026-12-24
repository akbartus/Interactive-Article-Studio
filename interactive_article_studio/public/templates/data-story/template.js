/* templates/data-story/template.js — "Data story".
 *
 * A Pudding / Upshot style scrollytelling piece: a 3D grouped column chart
 * built from primitives on a baseline grid (commute mode share, 2015 vs 2025),
 * a camera that walks from the overview to individual columns as the slides
 * tell the story, plus context, a "surprise" beat, methodology and source.
 *
 * Data is fictional but internally consistent: each year's shares add up to
 * 100 %, and every number quoted in the copy is derived from DATA below.
 * Plain JavaScript, classic script; uses only the template api.
 *
 * SIMPLIFIED (the data is the hero):
 *  kept    the 10 columns + value labels (every main caption quotes them), mode names
 *          (captions name each mode), chart title + 2015/2025 legend ("pale for 2015,
 *          solid for 2025"), the baseline, back wall + base plate
 *          (carry the title, legend and shadows), the red pointer + "Transit fell too" (caption
 *          "The surprise"), both camera paths and all captions unchanged.
 *  removed 16 skyline buildings, 4 trees, 2 street lamps, the 300 m plaza (no caption
 *          mentions a city), 7 icon models in front of the columns (decoration; the mode
 *          names say the same), 11 floor grid lines, 10 '15/'25 floor tags (the legend says
 *          it), 6 wall gridlines + axis labels (direct value labels carry every number), depth
 *          fog, per-mode colours (now muted 2015 / 2025
 *          plus ONE accent: red for the surprise).
 *  look    studio HDRI light with soft shadows instead of a sunny toy city.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // ── The dataset (share of commute trips, % of all commuters) ───────────
  // Commuters: 400,000 in 2015, 450,000 in 2025.
  var COMMUTERS = { y2015: 400000, y2025: 450000 };
  var DATA = [
    { id: "car", label: "Car", y2015: 58, y2025: 41 },
    { id: "bus", label: "Bus & tram", y2015: 22, y2025: 18 },
    { id: "bike", label: "Bike", y2015: 6, y2025: 14 },
    { id: "walk", label: "Walk", y2015: 9, y2025: 10 },
    { id: "remote", label: "Remote", y2015: 5, y2025: 17 },
  ];
  // Derived figures used in the copy (car −17 pts; remote +12; bike +8; walk +1; bus −4).
  // Trips: car 232,000 → 184,500; bus 88,000 → 81,000; bike 24,000 → 63,000;
  //        walk 36,000 → 45,000; remote 20,000 → 76,500.

  var UNIT = 0.08; // metres per percentage point (58 % → 4.64 m)
  var SPACING = 3; // metres between mode groups
  var COL_W = 0.8;
  var PAPER = "#f4efe6";
  var INK = "#1b1a17";
  var C15 = "#cfc8bc"; // 2015 columns: pale stone
  var C25 = "#4a4740"; // 2025 columns: graphite
  var ACCENT = "#d6452f"; // the one accent: the surprise (transit fell too)

  function modeX(i) {
    return (i - (DATA.length - 1) / 2) * SPACING;
  }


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
    id: "data-story",
    title: "Data story",
    category: "Data",
    description: "A 3D column chart built on a baseline grid; the camera walks from the overview to single columns as the numbers tell the story, with context, a surprise, methodology and source.",
    thumbnail: "templates/data-story/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card     – headline, dek, byline; picture (replace it)
     *  2 The question   – one paragraph: the question, where the data comes from
     *  3 The chart      – the main block: one column chart, 3 steps (then → now → the surprise)
     *  4 By the numbers – three before → after numbers
     *  5 Closing        – last line; picture (replace it)
     *  6 How we did this – method and source (after the closing, as in every article)
     * The numbers are the template's EXAMPLE data (DATA / COMMUTERS above), marked as examples.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "data-story");
      S.clear();
      // sections after the closing (method, data) are rebuilt below
      for (var c = ctx.sections.length - 1; c >= 0; c--) { if (ctx.sections[c] && ctx.sections[c].iasClosing) { ctx.sections.splice(c + 1); break; } }
      if (!S.filled) api.setProjectName("How [City]'s [topic] changed, [year]–[year]");
      await S.title({
        kicker: "Data · [Topic]",
        title: "How [City]'s [topic] changed, [year]–[year]",
        dek: "[One sentence: the main finding, with one number.]",
        byline: "By [Reporter name] · [Month day, year]",
      }, "A photo of the people or places your numbers are about.");

      S.text("The question",
        "<p>[The question your data answers, in one sentence.]</p>" +
        "<p>[Where the numbers come from and what they count, in one or two sentences.]</p>",
        { from: 0 });

      function by(id) { for (var i = 0; i < DATA.length; i++) if (DATA[i].id === id) return DATA[i]; return {}; }
      function share(y) { return DATA.map(function (d) { return { label: d.label, value: d[y] }; }); }
      var car = by("car"), remote = by("remote"), bus = by("bus");
      var SRC = "[Who collected the data, e.g. City Travel Survey 2015–2025]";
      var c15 = share("y2015");
      S.block("chartSteps", {
        type: "column",
        options: { suffix: "%", max: 60, source: SRC },
        caption: "[Example numbers: replace them with yours.]",
        steps: [
          { title: "[Share of commute trips, 2015]", data: c15, highlight: [], text: "<p>[Explain how to read the chart: what one column is.]</p>" },
          { title: "[Share of commute trips, 2025]", data: share("y2025"), compare: c15, compareLabel: "2015", highlight: [car.label], text: "<p>[The biggest change, with its number, e.g. driving fell from 58% to 41%.]</p>" },
          { title: "[Share of commute trips, 2025]", data: share("y2025"), compare: c15, compareLabel: "2015", highlight: [bus.label], text: "<p>[The surprise: the change nobody expected, and why it matters.]</p>" },
        ],
      }, "The chart", "<p>[One sentence: what readers will see change in the chart.]</p>");

      S.block("counter", {
        style: "change",
        count: false,
        source: SRC + " · [Example numbers: replace them with yours.]",
        items: [
          { value: COMMUTERS.y2025, from: COMMUTERS.y2015, fromLabel: "2015", toLabel: "2025", label: "[what this number counts, e.g. commuters in the city]" },
          { value: car.y2025, from: car.y2015, suffix: "%", fromLabel: "2015", toLabel: "2025", label: "[what this number counts, e.g. of trips by car]" },
          { value: remote.y2025, from: remote.y2015, suffix: "%", fromLabel: "2015", toLabel: "2025", label: "[what this number counts, e.g. work from home]" },
        ],
      }, "By the numbers", "");

      await S.closing("<p>[Last line: one sentence readers will remember, e.g. what comes next.]</p>", "A photo that shows what the numbers mean for people.");

      // method and source go after the closing (house style)
      var iM = S.text("How we did this",
        "<p><strong>Method.</strong> [What the numbers count, how they were collected, and how you checked them.]</p>" +
        "<p><strong>Data:</strong> [Source, with a link].</p>",
        { from: 3 });
      ctx.sections.push(ctx.sections.splice(iM, 1)[0]);
    },
    build: async function (api) {
      api.setProjectName("How [City]'s commute changed, 2015–2025");
      // A quiet studio: soft HDRI light (studio_small_08), real contact shadows, no city.
      api.setSky("#e7e3dc");
      api.setGrid(false);
      api.setLighting("studio", { center: [0, 2, 0], area: 22, azimuth: 35, elevation: 52, intensity: 0.55, envIntensity: 0.45 });
      api.setEffects([
        { type: "grade", params: { contrast: 0.06, saturation: -0.04, temperature: 0.02 } },
        { type: "vignette", params: { amount: 0.18, softness: 0.8, color: "#3a3226" } },
      ]);
      api.setSlideStyle({ background: "#fbf8f2", opacity: 96, width: 44, direction: "bottom-to-center", position: "right" });
      function shadow(el, cast, receive) { try { el.setAttribute("shadow", { cast: !!cast, receive: !!receive }); } catch (e) {} return el; }

      // ── Stage: floor, base plate, back wall, a few gridlines ───────────
      api.log("Drawing the chart");
      var W = SPACING * DATA.length + 1.6; // 16.6 m
      api.addGround({ size: 70, shape: "circle", color: "#c9c3b8", roughness: 0.9, name: "Studio floor", position: [0, -0.125, 0] });
      shadow(api.addPrimitive("box", { name: "Chart base", position: [0, -0.06, 0.4], width: W + 1.4, height: 0.12, depth: 6.4, color: "#ebe6dd", roughness: 0.85 }), false, true);
      shadow(api.addPrimitive("box", { name: "Back wall", position: [0, 2.7, -2.25], width: W + 1.4, height: 5.6, depth: 0.1, color: PAPER, roughness: 0.95 }), false, true);
      // No gridlines or axis: every column carries its own value label (direct labelling).
      api.addPrimitive("box", { name: "Baseline", position: [0, 0.015, 0.5], width: W, height: 0.03, depth: 0.05, color: INK, flat: true });

      // ── Columns + direct labels: muted 2015 / 2025, red only for the surprise ──
      api.log("Raising the columns");
      DATA.forEach(function (d, i) {
        var x = modeX(i);
        var h15 = d.y2015 * UNIT;
        var h25 = d.y2025 * UNIT;
        shadow(api.addPrimitive("box", { name: d.label + " 2015", position: [x - 0.5, h15 / 2, 0], width: COL_W, height: h15, depth: COL_W, color: C15, roughness: 0.7 }), true, true);
        shadow(api.addPrimitive("box", { name: d.label + " 2025", position: [x + 0.5, h25 / 2, 0], width: COL_W, height: h25, depth: COL_W, color: C25, roughness: 0.55 }), true, true);
        api.addLabel(d.y2015 + "%", { name: d.label + " 2015 value", position: [x - 0.5, h15 + 0.3, 0.1], size: 0.24, color: "#6d665a", background: PAPER, maxWidth: 1 });
        api.addLabel(d.y2025 + "%", { name: d.label + " 2025 value", position: [x + 0.5, h25 + 0.3, 0.1], size: 0.28, color: INK, background: "#ffffff", maxWidth: 1 });
        // Mode name on the floor in front of the pair.
        api.addLabel(d.label, { name: d.label + " name", position: [x, 0.3, 2.2], rotation: [-35, 0, 0], size: 0.32, color: INK, background: "#ffffff", maxWidth: 2.4 });
      });

      // Chart title + legend on the wall.
      api.addLabel("Share of commute trips in [City], %", { name: "Chart title", position: [-3.2, 5.1, -2.12], size: 0.36, color: INK, background: PAPER, maxWidth: 8 });
      api.addPrimitive("box", { name: "Legend swatch 2015", position: [3.4, 5.1, -2.15], width: 0.32, height: 0.32, depth: 0.04, color: C15 });
      api.addLabel("2015", { name: "Legend 2015", position: [4.05, 5.1, -2.12], size: 0.26, color: "#6d665a", background: PAPER, maxWidth: 1 });
      api.addPrimitive("box", { name: "Legend swatch 2025", position: [5.1, 5.1, -2.15], width: 0.32, height: 0.32, depth: 0.04, color: C25 });
      api.addLabel("2025", { name: "Legend 2025", position: [5.75, 5.1, -2.12], size: 0.26, color: INK, background: PAPER, maxWidth: 1 });

      // The surprise marker (the one accent colour): a red pointer over the bus columns.
      var busX = modeX(1);
      var busTop = DATA[1].y2015 * UNIT; // 1.76 m
      api.addPrimitive("cone", { name: "Surprise pointer", position: [busX, busTop + 0.78, 0.1], rotation: [180, 0, 0], radiusBottom: 0.2, radiusTop: 0, height: 0.42, color: ACCENT, roughness: 0.5 });
      api.addLabel("Transit fell too", { name: "Surprise note", position: [busX, busTop + 1.3, 0.1], size: 0.26, color: "#ffffff", background: ACCENT, maxWidth: 2.6 });

      // ── Camera: overview → columns → overview ──────────────────────────
      // Slide cards dock right, so every station aims a little above and to the
      // RIGHT of its subject: the columns land left of centre, beside the card
      // (on phones the card sits at the bottom, under the columns).
      api.log("Planning the camera");
      function aimBelow(cam, subject, deg) {
        var dx = subject[0] - cam[0], dy = subject[1] - cam[1], dz = subject[2] - cam[2];
        var hor = Math.sqrt(dx * dx + dz * dz);
        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var yaw = Math.atan2(dx, -dz);
        var pitch = Math.atan2(dy, hor) + (deg * Math.PI) / 180;
        return [cam[0] + Math.sin(yaw) * Math.cos(pitch) * dist, cam[1] + Math.sin(pitch) * dist, cam[2] - Math.cos(yaw) * Math.cos(pitch) * dist];
      }
      function aimSide(cam, subject, deg, side) {
        var t = aimBelow(cam, subject, deg);
        var fx = subject[0] - cam[0], fz = subject[2] - cam[2];
        var h = Math.sqrt(fx * fx + fz * fz) || 1;
        var k = (side == null ? 0.2 : side) * h; // camera-right offset, proportional to distance
        return [t[0] - (fz / h) * k, t[1], t[2] + (fx / h) * k];
      }
      function station(frame, cam, subject, deg, side) {
        return { frame: frame, position: cam, lookAt: aimSide(cam, subject, deg == null ? -2 : deg, side) };
      }
      var MAIN = "Walk through the numbers";
      // Pairs of keys = a hold at each station (the camera rests while its slide
      // is up), with 40-frame moves in between. The first and last ~85 frames
      // play while the section scrolls in/out, so the beats sit between them.
      var OVER1 = [0, 4.6, 9.8], OVER2 = [-5, 5.6, 9.6], CENTRE = [0, 2.0, 0];
      var CAR = [[-4.6, 7.2, 7.0], [-6, 4.1, 0.1]];
      var REMOTE = [[7.2, 4.0, 5.8], [6, 1.2, 0.1]];
      var BIKE = [[1.2, 3.6, 5.4], [0, 0.9, 0.1]];
      var BUS = [[-1.8, 5.4, 6.0], [-3, 2.9, 0.1]];
      api.addCameraPath(MAIN, {
        type: "keyframes",
        frames: 600,
        ease: "inOut",
        keys: [
          station(0, OVER1, CENTRE, -9, 0), station(135, OVER1, CENTRE, -9, 0), // overview
          station(175, CAR[0], CAR[1]), station(210, CAR[0], CAR[1]), // car
          station(250, REMOTE[0], REMOTE[1]), station(285, REMOTE[0], REMOTE[1]), // remote
          station(325, BIKE[0], BIKE[1]), station(360, BIKE[0], BIKE[1]), // bike
          station(400, BUS[0], BUS[1]), station(440, BUS[0], BUS[1]), // bus: the surprise
          station(485, OVER2, CENTRE, -9, 0), station(599, OVER2, CENTRE, -9, 0), // overview, new angle
        ],
      });
      var SL_MAIN = [
        { frame: 88, duration: 60, dock: "bottom", html: "<h2>Ten years of getting to work</h2><p>Each pair of columns is one way of commuting: <strong>pale for 2015</strong>, <strong>solid for 2025</strong>. Every year adds up to the whole city.</p>" },
        { frame: 168, duration: 55, html: "<h2>The car is still king — barely</h2><p>Driving fell from <strong>58%</strong> to <strong>41%</strong> of commute trips, a drop of 17 points. Roughly 47,500 fewer people drive to work each day.</p>" },
        { frame: 243, duration: 55, html: "<h2>The kitchen-table commute</h2><p>Working from home more than tripled, from <strong>5%</strong> to <strong>17%</strong>. Remote work absorbed 12 of the 17 points the car lost.</p>" },
        { frame: 318, duration: 55, html: "<h2>Bikes more than doubled</h2><p>From <strong>6%</strong> to <strong>14%</strong>: about 63,000 riders a day, up from 24,000. Bikes now carry more commuters than walking (10%).</p>" },
        { frame: 393, duration: 65, html: "<h2>The surprise: transit fell too</h2><p>Bus and tram share slipped from <strong>22%</strong> to <strong>18%</strong>. Drivers didn’t switch to the bus — they stayed home or got on a bike.</p>" },
        { frame: 478, duration: 100, dock: "bottom", html: "<p><em>Car down 17 points. Remote up 12, bike up 8, walking up 1, transit down 4.</em></p>" },
      ];
      api.addSlides(MAIN, SL_MAIN);

      // A second, slow arc in front of the bike pair (stays clear of its neighbours).
      var CLOSE = "Close read: the bike columns";
      var arc = [];
      for (var k = 0; k < 5; k++) {
        var t = k / 4;
        var ang = ((-25 + 50 * t) * Math.PI) / 180;
        var r = 5.0 - 1.0 * t;
        var cam = [Math.sin(ang) * r, 3.0 - 0.6 * t, Math.cos(ang) * r];
        arc.push({ position: cam, lookAt: aimSide(cam, [0, 0.9, 0], 6, 0.22) });
      }
      api.addCameraPath(CLOSE, { type: "keyframes", ease: "smooth", frames: 300, keys: arc });
      var SL_CLOSE = [
        { frame: 24, duration: 70, html: "<h2>Where the riders came from</h2><p>Most new bike commuters live within 5 km of downtown — the zone the [2019 protected-lane plan] covered first.</p>" },
        { frame: 114, duration: 66, html: "<p>Bike trips grew <strong>2.6×</strong> in absolute numbers while the city added 50,000 commuters.</p>" },
        { frame: 200, duration: 90, html: "<p><em>Walking held steady at 9–10% — the one mode the decade barely touched.</em></p>" },
      ];
      api.addSlides(CLOSE, SL_CLOSE);

      // ── Article ────────────────────────────────────────────────────────
      api.log("Writing the article");
      await api.setTitleCard({
        kicker: "Data · Transport",
        title: "How one city’s commute changed, 2015–2025",
        dek: "Fewer cars, many more bikes, a lot more kitchen tables — and a twist nobody planned for. Ten years of commute data in five columns.",
        byline: "By [Your name] · Graphics by [Graphics editor] · [Month Day, Year]",
        background: "#fbf8f2",
      });
      await api.addSection("text", {
        title: "Ten years, one question",
        html:
          "<p>In 2015, [City] set itself a goal: get more people to work without a car. A decade, two transit plans and one pandemic later, we asked a simple question — <strong>how do people actually get to work now?</strong></p>" +
          "<p>The answer comes from the city’s annual travel survey, which asks a sample of residents how they made most of their trips to work in a typical week. The number of commuters grew from about <strong>400,000</strong> to <strong>450,000</strong> over the period, so we compare <em>shares</em>: each year’s five columns add up to 100%.</p>" +
          "<p>Scroll to walk through the chart.</p>",
      });
      await api.addSection("3d", { title: "The chart", path: MAIN, height: paceVh(600, SL_MAIN), withSlides: true });
      await api.addSection("text", {
        title: "The twist",
        background: "#fbf8f2",
        html:
          "<p>The plan assumed that drivers leaving their cars would board buses and trams. That isn’t what happened. Transit’s share fell four points, from <strong>22%</strong> to <strong>18%</strong>; in raw numbers about 81,000 people ride to work today against 88,000 in 2015.</p>" +
          "<p>Instead, the 17 points the car lost were split between working from home (+12), cycling (+8) and walking (+1), with transit giving back 4. “The bus didn’t lose riders to cars,” says [Name], a transport researcher at [University]. “It lost the same people cars did — the ones who no longer travel at all on most days.”</p>" +
          "<p><strong>Why it matters:</strong> fares make up [38%] of the transit budget. Fewer daily riders means less money for the service that the remaining 81,000 depend on.</p>",
      });
      await api.addSection("3d", { title: "Close read: bikes", path: CLOSE, height: paceVh(300, SL_CLOSE), withSlides: true });
      await api.addSection("text", {
        title: "What comes next",
        html:
          "<p>The city’s next plan, due in [2026], targets a car share below <strong>35%</strong>. On the decade’s trend — roughly 1.7 points a year — that would take until about [2029]. Whether remote work keeps growing, or flattens as offices call staff back, will decide more of that than any bike lane.</p>",
      });
      await api.addSection("text", {
        title: "How we did this",
        background: "#f4efe6",
        html:
          "<p><strong>Methodology.</strong> Shares are for each respondent’s <em>main</em> mode on a typical workday (the mode used for the longest distance). “Remote” means the respondent worked from home on at least three of five weekdays. Survey weights from [City Statistics Office] were applied; the margin of error is about ±1.5 points for each share. Absolute trip counts multiply the weighted share by the commuter total for that year and are rounded.</p>" +
          "<p>Values are rounded to whole percentage points; each year sums to 100%. Column heights are linear: 1 point = 8 cm in the 3D scene.</p>",
      });
      await api.addSection("text", {
        title: "Data",
        html:
          "<p><strong>Data:</strong> [Source — e.g. City Travel Survey 2015–2025, City Statistics Office]. Commuter totals: [Labour-force estimate, Statistics Office].</p>" +
          "<p><em>The figures in this template are fictional sample data. Replace them with your own and update the column heights in the scene.</em></p>" +
          "<p>Reporting: [Name]. Graphics: [Name]. Editing: [Name].</p>" +
          "<p><small>Studio light: “Studio Small 08” HDRI by Sergej Majboroda (CC0, Poly Haven).</small></p>",
      });

      await api.wait(150);
    },
  });
})();
