/* templates/infographics/template.js — "Infographics: The State of the City 2025".
 *
 * One fictional, internally consistent data story that walks through the most popular
 * infographic types, one 3D chart each, built with the shared chart toolkit
 * (api.charts.*, templates/charts.js). The charts stand on a ring in a dark data-newsroom
 * studio around an extruded district map; five camera paths stop at every chart.
 * Every number in [brackets] is a placeholder for the user's own data.
 *
 * SIMPLIFIED (the charts are the hero):
 *  kept    all 14 charts — each has its own caption (stat cards, sorted bars, ranking, line,
 *          donut, pictogram, bubbles, extruded map, needle, seats, swing arrows, timeline,
 *          process, versus); the plain studio floor; five camera paths + captions unchanged.
 *  removed 44 floor grid strips + the teal studio ring (decoration), the extra top spot light,
 *          3 "visitor" people, 2 ballot boxes and 5 recycling props on the process chart (no
 *          caption refers to them; the process steps say it in words), the process chart's
 *          "model room". Colour: stat cards and donut now grey + ONE accent (the card / slice
 *          the caption is about); party colours stay where they are the data (seats, swing).
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;


  // ── 2D helpers ────────────────────────────────────────────────────────────
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmtNum(v, d) { var s = (+v).toFixed(d || 0); var p = s.split("."); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ","); return p.join("."); }

  IAS.templates.register({
    id: "infographics",
    title: "Infographics: The State of the City 2025",
    category: "Data",
    description: "A year-in-numbers data story in 3D: stat cards, bars, ranking, line, donut, pictogram, bubbles, a district map, election results, timeline, process and a versus — one chart per beat.",
    estMinutes: 25,
    storyboard: "storyboard.svg",
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card        – headline, dek, byline; picture (replace it)
     *  2 Intro             – one paragraph: what the year (or report) was about
     *  3 At a glance       – by the numbers: the four headline figures with their change
     *  4 Bar chart         – the main chart: one ranking of places, 2 steps (all → the leader)
     *  5 Parts of a whole  – a donut chart, one step
     *  6 Closing           – last line; picture (replace it)
     *  7 Methodology       – method and sources (after the closing, as in every article)
     * The numbers are read from the 3D build's chart calls (ctx.charts): fictional EXAMPLE data,
     * marked as examples. More chart types: add a block (Add section › Interactive 2D block).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "infographics");
      var charts = ctx.charts || [];
      function chart(name) { for (var i = 0; i < charts.length; i++) if (charts[i] && charts[i].opts && charts[i].opts.name === name) return charts[i]; return null; }
      function pairs(list) { return (list || []).map(function (r) { return Array.isArray(r) ? { label: r[0], value: r[1] } : { label: r.label || r.name, value: r.value }; }); }
      function sortDesc(list) { return list.slice().sort(function (a, b) { return b.value - a.value; }); }
      var EX = "[Example numbers: replace them with yours.]";
      var BG = (S.texts[0] && S.texts[0].bgColor) || undefined; // the studio's dark paper

      S.clear();
      // sections after the closing (methodology) are rebuilt below
      for (var c = ctx.sections.length - 1; c >= 0; c--) { if (ctx.sections[c] && ctx.sections[c].iasClosing) { ctx.sections.splice(c + 1); break; } }
      if (!S.filled) api.setProjectName("The State of [City] [year]");
      await S.title({
        kicker: "Data · Year in review",
        title: "The State of [City] [year]",
        dek: "[One sentence: the year's biggest change, with one number.]",
        byline: "By [Reporter name] · Graphics: [Name] · [Month day, year]",
      }, "A photo of the city that fits the year's main story.");

      S.text("A year in numbers",
        "<p>[What this year-in-review covers and where the numbers come from, in one or two sentences.]</p>",
        { from: 0 });

      var cStats = chart("Chart: stat cards");
      if (cStats) {
        S.block("counter", {
          style: "change",
          count: false,
          source: (cStats.opts.source || "[Source]") + " · " + EX,
          items: cStats.args[0].slice(0, 4).map(function (it) {
            var o = { value: it.value, label: it.label };
            if (it.delta != null) o.change = (it.delta > 0 ? "+" : "−") + fmtNum(Math.abs(it.delta), it.deltaDecimals || (Math.abs(it.delta) % 1 ? 1 : 0)) + (it.deltaSuffix || "") + " " + (it.deltaLabel || "vs last year");
            if (it.prefix) o.prefix = it.prefix;
            if (it.suffix) o.suffix = it.suffix;
            if (it.decimals) o.decimals = it.decimals;
            return o;
          }),
        }, "At a glance", "<p>[One sentence: which of these numbers matters most, and why.]</p>", { background: BG });
      }

      var cBar = chart("Chart: new homes");
      if (cBar) {
        var homes = sortDesc(pairs(cBar.args[0]));
        S.block("chartSteps", {
          type: "bar",
          options: { source: cBar.opts.source || "[Source]" },
          caption: EX,
          steps: [
            { title: "[" + cBar.opts.title + ", 2025]", data: homes, highlight: [], text: "<p>[Explain what one bar is, e.g. new homes finished in each district.]</p>" },
            { title: "[" + cBar.opts.title + ", 2025]", data: homes, highlight: [homes[0].label], text: "<p>[The leader and its number, e.g. " + esc(homes[0].label) + " built " + fmtNum(homes[0].value) + ". Say why.]</p>" },
          ],
        }, cBar.opts.title, "<p>[One sentence: what the chart compares.]</p>", { background: BG });
      }

      var cDonut = chart("Chart: commute donut");
      if (cDonut) {
        var don = pairs(cDonut.args[0]);
        var dh = cDonut.opts.highlight;
        S.block("chartSteps", {
          type: "donut",
          options: { suffix: "%", source: cDonut.opts.source || "[Source]" },
          caption: EX,
          steps: [
            { title: "[" + cDonut.opts.title + "]", data: don, highlight: [dh || don[0].label], text: "<p>[The part of the whole that matters, with its share, e.g. one commute in seven is now by bike.]</p>" },
          ],
        }, cDonut.opts.title, "<p>[One sentence: what the whole is, e.g. all commutes in the city.]</p>", { background: BG });
      }

      await S.closing("<p>[Last line: one sentence readers will remember about the year.]</p>", "A photo that sums up the year.");

      // methodology after the closing (house style)
      var iM = S.text("Methodology and sources",
        "<p>[How the numbers were collected, and anything readers should know before comparing them.]</p>" +
        "<p><strong>Sources:</strong> [list each source, with a link].</p>",
        { from: 5 });
      ctx.sections.push(ctx.sections.splice(iM, 1)[0]);
    },

    build: async function (api) {
      var C = api.charts;
      if (!C) throw new Error("Chart toolkit not loaded (templates/charts.js)");
      var CITY = "[Port Ardley]";
      api.setProjectName("The State of the City 2025");

      // ── Look: data-newsroom studio ─────────────────────────────────
      api.setMood("data-newsroom");
      api.setLighting("studio", { intensity: 1.05, area: 64, center: [0, 0, 0], envIntensity: 0.55, elevation: 58, azimuth: 25 });
      api.setSky("#0d141b");
      api.setGrid(false);
      api.setEffects([
        { type: "grade", params: { contrast: 0.1, saturation: -0.05, temperature: -0.06 } },
        { type: "vignette", params: { amount: 0.3, softness: 0.7, color: "#000000" } },
      ]);
      api.setSlideStyle({ background: "#0f1720", opacity: 92, width: 40, textColor: "#f2f5f7", position: "right", direction: "right-to-center" });
      C.setTheme("dark");
      var K = C.colors({ theme: "dark" });
      var TEAL = "#33b1bd", AMBER = "#f0aa3c", PLUM = "#b07ad0", SLATE = "#8796a5", RED = K.highlight;

      // one plain floor: the charts are the only things in the room
      api.addGround({ size: 92, shape: "circle", color: "#141d25", roughness: 0.75, name: "Studio floor" });

      // ── Ring layout: charts face the centre ────────────────────────
      var R = 27;
      var SPECS = [
        { id: "stats", w: 9, d: 2, h: 4.4, up: true },
        { id: "bar", w: 8.5, d: 2.4, h: 5.2, up: true },
        { id: "rank", w: 8, d: 2, h: 5.2, up: true },
        { id: "line", w: 10, d: 2, h: 5.2, up: true },
        { id: "donut", w: 7, d: 7, h: 3.2 },
        { id: "waffle", w: 7, d: 4.6, h: 3.2 },
        { id: "bubbles", w: 9, d: 5.5, h: 4.2 },
        { id: "needle", w: 8, d: 2, h: 5.8, up: true },
        { id: "seats", w: 10, d: 7, h: 3.2 },
        { id: "swing", w: 10, d: 8, h: 4.2 },
        { id: "timeline", w: 14, d: 4.4, h: 5.2 },
        { id: "process", w: 13, d: 4.4, h: 4.6 },
        { id: "versus", w: 10, d: 2, h: 5.6, up: true },
      ];
      var GAP = 2.6;
      var total = SPECS.reduce(function (s, x) { return s + x.w + GAP; }, 0);
      var Rr = Math.max(R, total / (2 * Math.PI));
      var acc = 0;
      var S = {};
      SPECS.forEach(function (s) {
        var mid = acc + (s.w + GAP) / 2;
        acc += s.w + GAP;
        var th = (mid / total) * 360 + 180; // first chart opposite the default view
        var t = (th * Math.PI) / 180;
        s.r = s.up ? Rr : Rr - s.d * 0.2;
        s.theta = th;
        s.pos = [+(s.r * Math.sin(t)).toFixed(3), 0, +(s.r * Math.cos(t)).toFixed(3)];
        s.yaw = th + 180;
        s.inward = [-Math.sin(t), 0, -Math.cos(t)];
        s.right = [-Math.cos(t), 0, Math.sin(t)]; // viewer's right when facing the chart
        s.box = { position: s.pos, width: s.w, depth: s.d, height: s.h, rotation: s.yaw };
        S[s.id] = s;
      });
      function add(a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
      function round(p) { return p.map(function (v) { return +v.toFixed(3); }); }
      // camera stop in front of a chart; the chart sits left of centre (captions dock right)
      function view(s, o) {
        o = o || {};
        var dist = o.dist || (s.up ? Math.max(s.w * 0.66, s.h * 1.05) : Math.max(s.w * 0.56, s.d * 0.66) + 1.2);
        var camY = o.y != null ? o.y : s.up ? s.h * 0.55 : s.h * 0.45 + s.d * 0.4 + 1.0;
        var cam = add(add(s.pos, s.inward, dist), s.right, o.side != null ? o.side : -s.w * 0.06);
        cam[1] = camY;
        var look = add(add(s.pos, s.right, o.shift != null ? o.shift : s.w * 0.17), s.inward, s.up ? 0 : s.d * 0.08);
        look[1] = o.lookY != null ? o.lookY : s.up ? s.h * 0.47 : s.h * 0.22;
        return { position: round(cam), lookAt: round(look) };
      }
      var HOLD = 110, MOVE = 55;
      // keyframe path that settles on each stop for HOLD frames; returns {spec, windows}
      function stopsPath(name, views) {
        var keys = [], wins = [], f = 0;
        views.forEach(function (v, i) {
          if (i) f += MOVE;
          keys.push({ position: v.position, lookAt: v.lookAt, frame: f });
          wins.push(f);
          f += HOLD;
          keys.push({ position: v.position, lookAt: v.lookAt, frame: f });
        });
        api.addCameraPath(name, { type: "keyframes", keys: keys, frames: f + 1, ease: "inOut" });
        return wins;
      }
      function slides(name, wins, htmls) {
        api.addSlides(name, htmls.map(function (h, i) {
          return { frame: Math.max(1, wins[i] + 6), duration: HOLD - 12, html: h };
        }));
      }

      // ── Data (fictional; replace the [bracketed] numbers) ──────────
      var DISTRICTS = ["Harbourside", "Old Town", "Northgate", "Riverside", "Millbrook", "East Docks", "Westfield", "Hillcrest"];
      var HOMES = [640, 210, 520, 470, 380, 610, 190, 160]; // = 3,180
      var RENT = [1480, 1390, 1120, 1260, 1050, 1310, 980, 1190]; // € per month, city median 1,240
      var SRC = "Source: [City Statistics Office], [2025 Residents Survey]";

      api.log("Building the charts");
      // 1 · stat cards
      C.statCards([
        { value: 412000, label: "residents", delta: 1.8, deltaSuffix: "%", deltaLabel: "vs 2024", color: SLATE },
        { value: 1240, prefix: "€", label: "median rent / month", delta: 6.1, deltaSuffix: "%", goodWhen: "down", color: SLATE },
        { value: 5.2, suffix: "%", decimals: 1, label: "unemployment", delta: -0.7, deltaSuffix: " pts", deltaDecimals: 1, goodWhen: "down", color: SLATE },
        { value: 3180, label: "new homes built", delta: 22, deltaSuffix: "%", color: RED, highlight: true },
      ], S.stats.box, { title: "2025 at a glance", subtitle: CITY + " · year to [December]", source: SRC, name: "Chart: stat cards" });

      // 2 · column chart, sorted, one highlight
      C.bar(DISTRICTS.map(function (d, i) { return [d, HOMES[i]]; }), S.bar.box,
        { title: "New homes by district", subtitle: "Completed in 2025 · total 3,180", sorted: true, highlight: "Harbourside", source: "Source: [Planning department completions register]", name: "Chart: new homes" });

      // 3 · ranking with medals
      C.ranking([["Libraries", 81], ["Parks", 78], ["Bin collection", 74], ["Buses", 63], ["Street lighting", 61], ["Road repairs", 42], ["Housing advice", 38], ["Planning", 35]], S.rank.box,
        { title: "Which services residents rate", subtitle: "Satisfaction score out of 100", source: "Source: [2025 Residents Survey], n = [2,140]", name: "Chart: service ranking" });

      // 4 · line with a highlighted moment
      C.line([{ name: "Median rent", values: [780, 810, 845, 880, 920, 905, 960, 1050, 1120, 1170, 1240], color: AMBER }], S.line.box,
        { title: "A decade of rising rents", subtitle: "Median monthly rent, €", prefix: "€", labels: ["2015", "2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025"],
          highlightIndex: 5, highlightNote: "2020: the only fall (−1.6%)", zeroBase: false, min: 700, source: "Source: [Rental deposit scheme]", name: "Chart: rent line" });

      // 5 · donut
      C.donut([{ label: "Car", value: 41, color: "#8796a5" }, { label: "Work from home", value: 17, color: "#6b7b8a" }, { label: "Bus & tram", value: 18, color: "#566573" },
        { label: "Bike", value: 14, color: AMBER }, { label: "Walk", value: 10, color: "#435260" }], S.donut.box,
        { title: "How residents get to work", highlight: "Bike", centerLabel: "Commutes\n100%", source: "Source: [2025 Travel Diary Survey]", name: "Chart: commute donut" });

      // 6 · waffle / pictogram
      C.waffle([{ label: "Born abroad", value: 5, color: RED }], S.waffle.box,
        { total: 20, cols: 10, icon: "person", restLabel: "Born in [the country]", caption: "1 in 4 residents was born abroad", source: "Source: [Census 2021, updated 2025]", name: "Chart: pictogram" });

      // 7 · proportional bubbles
      C.bubbles([["Social care", 182], ["Education", 146], ["Transport", 88], ["Housing", 64], ["Waste", 41], ["Parks & culture", 23]], S.bubbles.box,
        { title: "Where the €544m budget goes", subtitle: "Sphere area ∝ spending, € million", prefix: "€", suffix: "m", highlight: "Housing", source: "Source: [2025 council budget book]", name: "Chart: budget bubbles" });

      // 8 · extruded choropleth (the hero, in the centre of the ring)
      var map = C.choroplethMap(DISTRICTS.map(function (d, i) { return { name: d, value: RENT[i] }; }),
        { position: [0, 0, 0], width: 15, depth: 12, height: 4.2, rotation: 0 },
        { title: "Median rent by district", subtitle: "€ per month · height and colour = rent", prefix: "€", bins: 4, legendTitle: "€ / month", seed: 11, cells: 150,
          color: AMBER, extrudeScale: 0.55, source: "Source: [Rental deposit scheme], 2025", name: "Chart: district map" });

      // 9-11 · election night
      C.electionNeedle({ value: -4.2, range: [-15, 15], labels: ["Teal Party", "Amber Party"], colors: [TEAL, AMBER], band: [-7.5, -1.0],
        note: "Shaded band: 80% of simulated outcomes" }, S.needle.box,
        { title: "Who leads the council vote?", subtitle: "Margin in percentage points, final count", suffix: "", decimals: 1, source: "Source: [Council returning officer]", name: "Chart: forecast needle" });
      C.seatBar([{ name: "Teal Party", seats: 22, color: TEAL }, { name: "Amber Party", seats: 17, color: AMBER }, { name: "Plum Party", seats: 8, color: PLUM }, { name: "Independents", seats: 4, color: SLATE }],
        S.seats.box, { title: "The new council: 51 seats", subtitle: "No party reaches the 26 needed for a majority", majority: 26, centerLabel: "Teal Party\n22 of 51", source: "Source: [Council returning officer]", name: "Chart: hemicycle" });
      C.swingArrows([["Harbourside", -6.1], ["Old Town", -3.4], ["Northgate", 2.2], ["Riverside", -5.0], ["Millbrook", 4.1], ["East Docks", -7.3], ["Westfield", 1.2], ["Hillcrest", -0.8]],
        S.swing.box, { title: "Where the vote moved", subtitle: "Swing since [2021], percentage points", colors: [TEAL, AMBER], labels: ["Toward Teal", "Toward Amber"], source: "Source: [Council returning officer]", name: "Chart: swing arrows" });

      // 12 · timeline
      C.timeline([
        { date: "Jan", label: "Rent-cap motion debated" },
        { date: "Mar", label: "East Docks tram opens" },
        { date: "May", label: "Council election", highlight: true },
        { date: "Jul", label: "Heatwave: record 38.4°C" },
        { date: "Sep", label: "New recycling scheme" },
        { date: "Nov", label: "€544m budget approved" },
      ], S.timeline.box, { title: "The year in six moments", subtitle: CITY + ", 2025", source: "Source: [Council minutes], [Met service]", name: "Chart: timeline" });

      // 13 · process (recycling loop)
      C.process([
        { title: "Sort at home", text: "Three bins, one bag" },
        { title: "Kerbside pickup", text: "Weekly, 41 rounds" },
        { title: "Sorting plant", text: "Paper, glass, metal, plastic" },
        { title: "Reprocessing", text: "Melted, pulped, pelletised" },
        { title: "New products", text: "Back on shop shelves" },
      ], S.process.box, { title: "How recycling works", subtitle: "47% of household waste now goes round the loop", loop: true, loopLabel: "Back to the shops", source: "Source: [Waste services annual report]", name: "Chart: recycling process" });

      // 14 · versus
      C.versus({ name: "2015", color: SLATE, rows: [["Residents", 371000], ["Median rent", 780, "€780"], ["Cycle to work", 6, "6%"], ["Recycling rate", 31, "31%"], ["Unemployment", 7.9, "7.9%"]] },
        { name: "2025", color: TEAL, rows: [["Residents", 412000], ["Median rent", 1240, "€1,240"], ["Cycle to work", 14, "14%"], ["Recycling rate", 47, "47%"], ["Unemployment", 5.2, "5.2%"]] },
        S.versus.box, { title: "Ten years on: 2015 vs 2025", subtitle: "Brighter bar = the larger value", source: SRC, name: "Chart: versus" });

      // ── Camera paths + docked captions ─────────────────────────────
      api.log("Generating the camera paths");
      var P1 = "Headline numbers", P2 = "Money and movement", P3 = "The district map", P4 = "Election night", P5 = "The year and the system";
      var w1 = stopsPath(P1, [view(S.stats, { shift: S.stats.w * 0.3, dist: S.stats.w * 0.8 }), view(S.bar), view(S.rank)]);
      slides(P1, w1, [
        "<h2>Stat cards</h2><p>Four numbers sum up the year. Big figures first, the change since 2024 underneath.</p>",
        "<h2>Sorted bars</h2><p>Sorting puts the story in order: <strong>Harbourside</strong> built the most homes, 640 of 3,180.</p>",
        "<h2>Ranking</h2><p>A leaderboard with medals: libraries top the satisfaction table, planning comes last.</p>",
      ]);
      var w2 = stopsPath(P2, [view(S.line), view(S.donut), view(S.waffle), view(S.bubbles)]);
      slides(P2, w2, [
        "<h2>Line chart</h2><p>Rents rose for ten years with one exception, marked in red: the <strong>2020</strong> dip.</p>",
        "<h2>Donut</h2><p>Shares of a whole. The car still leads, but one commute in seven is now by <strong>bike</strong>.</p>",
        "<h2>Pictogram</h2><p>People, not percentages: <strong>1 in 4</strong> residents was born abroad.</p>",
        "<h2>Bubbles</h2><p>Sphere area matches spending: social care alone is a third of the €544m budget.</p>",
      ]);
      var mv = function (cam, look) { return { position: cam, lookAt: look }; };
      var w3 = stopsPath(P3, [
        mv([0, 9.8, 10.8], [2.0, 0.6, 0.6]),
        mv([-8, 5.2, 7.5], [-0.5, 1.2, -1]),
        mv([-1.5, 4.4, 11.8], [2.2, 0.4, 3.4]),
      ]);
      slides(P3, w3, [
        "<h2>Extruded map</h2><p>Each district rises with its median rent, and its colour repeats the height.</p>",
        "<h2>Read the peaks</h2><p>Harbourside tops the city at <strong>€1,480</strong>; Westfield is cheapest at €980.</p>",
        "<h2>Check the legend</h2><p>Four colour classes, equal steps from €980 to €1,480 a month.</p>",
      ]);
      var w4 = stopsPath(P4, [view(S.needle), view(S.seats), view(S.swing)]);
      slides(P4, w4, [
        "<h2>Forecast needle</h2><p>The final count puts <strong>Teal</strong> 4.2 points ahead; the shaded band shows the uncertainty.</p>",
        "<h2>Seats</h2><p>Each dot is a seat. Teal wins 22 of 51 — four short of a majority.</p>",
        "<h2>Swing arrows</h2><p>Arrow length is the change since [2021]: East Docks swung hardest, 7.3 points to Teal.</p>",
      ]);
      var w5 = stopsPath(P5, [view(S.timeline), view(S.process, { y: 6.2, dist: 10.5, lookY: 1.0, shift: S.process.w * 0.36 }), view(S.versus)]);
      slides(P5, w5, [
        "<h2>Timeline</h2><p>Six dated markers on one ribbon; the election in May is the turning point.</p>",
        "<h2>Process</h2><p>Numbered steps and arrows: how a bottle goes from your kitchen back to the shop.</p>",
        "<h2>Versus</h2><p>Two columns, one row per measure: ten years of change at a glance.</p>",
      ]);

      // ── Article ────────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Data · Year in review",
        title: "The State of the City 2025",
        dek: "Homes, rents, budgets, an election and a recycling loop: " + CITY + "’s year in fourteen charts.",
        byline: "By [Data desk name] · Graphics: [Graphics editor] · [Date]",
        background: "#0f1720",
      });
      await api.addSection("text", {
        title: "A year in numbers",
        background: "#0f1720",
        html: "<p>" + CITY + " grew again in 2025: <strong>412,000</strong> people, <strong>3,180</strong> new homes and a council budget of <strong>€544m</strong>. It also paid more for those homes than ever and elected a council in which nobody holds a majority.</p>" +
          "<p>This report walks through the year chart by chart. Each 3D graphic shows one common way of picturing data, and the caption beside it says what to read from it.</p>",
      });
      await api.addSection("3d", { title: P1, path: P1, height: 700 /* F3 QA 2026-11-28: was 1300; needs 600 */, withSlides: true });
      await api.addSection("text", {
        title: "Building, but not everywhere",
        background: "#0f1720",
        html: "<p>Two waterfront districts, <strong>Harbourside</strong> and <strong>East Docks</strong>, delivered 1,250 of the year’s new homes — almost 40%. Westfield and Hillcrest, with the cheapest rents, built the fewest.</p>" +
          "<p>Residents remain happiest with libraries and parks. The services that deal with housing and planning, where the pressure is, score lowest.</p>",
      });
      await api.addSection("3d", { title: P2, path: P2, height: 1100 /* was 1700; needs 1000 */, withSlides: true });
      await api.addSection("text", {
        title: "Where rent is highest",
        background: "#0f1720",
        html: "<p>The city median of <strong>€1,240</strong> hides a gap of €500 a month between the most and least expensive districts. The map below is a stylised district map, made of hexagonal cells, not to scale.</p>",
      });
      await api.addSection("3d", { title: P3, path: P3, height: 700 /* was 1300; needs 600 */, withSlides: true });
      await api.addSection("text", {
        title: "Election night",
        background: "#0f1720",
        html: "<p>On [8 May], " + CITY + " elected its 51 councillors. Turnout was <strong>[46%]</strong>. The <strong>Teal Party</strong> led the vote by 4.2 points (36.1% to 31.9%) but won 22 seats, so it needs a partner to govern. Party names are neutral placeholders.</p>",
      });
      await api.addSection("3d", { title: P4, path: P4, height: 800 /* was 1300; needs 700 */, withSlides: true });
      await api.addSection("text", {
        title: "How the year unfolded",
        background: "#0f1720",
        html: "<p>A new tram line, a record heatwave and a new recycling scheme also shaped the year. The recycling rate reached <strong>47%</strong>, up from 31% ten years ago.</p>",
      });
      await api.addSection("3d", { title: P5, path: P5, height: 700 /* was 1300; needs 600 */, withSlides: true });
      await api.addSection("text", {
        title: "Methodology and sources",
        background: "#0b1117",
        html: "<p><strong>Data.</strong> Population: [City Statistics Office] mid-year estimate. Rents: median new tenancies from the [rental deposit scheme], all property sizes. Homes: completions in the [planning department register]. Satisfaction: [2025 Residents Survey], n = [2,140], weighted by age, sex and district. Commuting: [2025 Travel Diary Survey]. Budget: [2025 council budget book], revenue spending. Election: [returning officer] results; swing compares first-preference shares with [2021].</p>" +
          "<p><strong>Charts.</strong> Bars and lines start from a stated baseline; the rent line starts at €700 to show the shape of the change. Bubble <em>areas</em>, not radii, are proportional to spending. Map colour classes are equal intervals. All figures are rounded.</p>" +
          "<p><strong>Corrections.</strong> Write to [data desk email].</p>" +
          "<p><em>Sample data in this template is fictional.</em></p>",
      });
      await api.wait(150);
    },
  });
})();
