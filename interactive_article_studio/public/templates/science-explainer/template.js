/* templates/science-explainer/template.js — "Science explainer".
 *
 * How a heat pump moves heat. Simplified (see SIMPLIFY.md): the machine is the
 * hero — the outdoor unit on its pad, the refrigerant loop through the wall and
 * the two radiators it heats, in a roofless cut-away house (house interior,
 * CC-BY; radiators, CC-BY) on snow. The refrigerant
 * loop on top is a diagram drawn with primitives and colour-coded:
 * red = hot, cyan = cold. A keyframed camera stops at each stage of the
 * cycle (evaporate → compress → condense → expand) with one slide per stop.
 * Plain JavaScript, classic script; only api.* inside build().
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;


  IAS.templates.register({
    id: "science-explainer",
    title: "Science explainer",
    category: "Science",
    description: "How a heat pump moves heat: a cut-away house in the snow with a colour-coded refrigerant loop, a camera that tours the cycle stage by stage, then efficiency, a comparison, myths vs facts and further reading.",
    thumbnail: "templates/science-explainer/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 12,
    landing: "publish",

    build: async function (api) {
      // ── Palette ──────────────────────────────────────────────────
      var HOT = "#d6452f";      // hot refrigerant / hot water
      var WARM = "#e98a6d";     // warm liquid after the condenser
      var COLD = "#2e8c99";     // cold refrigerant (after the valve)
      var COOL = "#6fc3cf";     // cool gas
      var INK = "#1b1a17";
      var PAPER = "#f4efe6";
      var OCHRE = "#c99a2e";
      var SNOW = "#eef2f4";
      var SKY = "#d9e1e7";

      // ── Project + look ───────────────────────────────────────────
      api.setProjectName("How a heat pump moves heat");
      api.setSky(SKY);
      api.setGrid(false);
      api.setLighting("overcast", { area: 40, center: [3, 0, 0], intensity: 1.0, exposure: 1.1 }); // snow light: a touch brighter (ACES)
      api.addLight("point", { color: "#ffb070", intensity: 3, distance: 9, decay: 2, position: [2.2, 2.4, 1.5], name: "Warm room glow" });
      api.setEffects([
        { type: "grade", params: { contrast: 0.14, saturation: 0.1, temperature: -0.06, lift: 0.01 } },
        { type: "ao", params: { radius: 0.4, intensity: 1 } },
        { type: "depth_fog", params: { color: SKY, start: 25, end: 140, amount: 0.6 } },
        { type: "vignette", params: { amount: 0.25, softness: 0.6 } },
      ]);
      api.setSlideStyle({ background: "#fbf8f2", opacity: 96, width: 36, direction: "left-to-center", position: "left", textColor: INK });

      function M(id, o) { return api.addModel("lib:" + id, o); }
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

      // ── Snow + the cut-away house (roof lifted off) ─────────────
      // Walls span x -4.7..4.7, z -6.4..4.5; floor level 0.8 m.
      api.log("Opening up the house");
      // photographed trodden snow (Poly Haven snow_02, CC0)
      api.addGround({ size: 300, texture: api.texture("snow_02", { tile: 6, normalScale: 0.8 }) });
      var FY = 0.8;
      await M("house-interior", { position: [0, 0, 0], scale: 2.5, receiveShadow: true, name: "House (cut-away)" });
      // Radiators on the inside of the east wall ("the water that feeds the radiators")
      await M("radiator", { position: [4.38, FY, 2.7], rotation: [0, -90, 0], scale: 1.2, name: "Radiator (living room)" });
      await M("radiator", { position: [4.38, FY, -2.2], rotation: [0, -90, 0], scale: 1.2, name: "Radiator (dining room)" });

      // ── Heat pump outdoor unit + line set ────────────────────────
      api.log("Installing the heat pump");
      api.addPrimitive("box", { name: "Concrete pad", position: [7.2, 0.05, 1.2], width: 1.6, height: 0.1, depth: 2.0, color: "#b9b6ae", roughness: 0.9 });
      await M("air-conditioner", { position: [7.2, 0.1, 1.2], rotation: [0, 90, 0], scale: 1.7, name: "Heat pump outdoor unit" });

      // ── Refrigerant loop (diagram) ───────────────────────────────
      api.log("Drawing the refrigerant loop");
      var PZ = 0.9, PR = 0.06;
      function hpipe(name, x0, x1, y, color, z) {
        api.addPrimitive("cylinder", { name: name, position: [(x0 + x1) / 2, y, z != null ? z : PZ], rotation: [0, 0, 90],
          radius: PR, height: Math.abs(x1 - x0), color: color, roughness: 0.35, emissive: color, emissiveIntensity: 0.25 });
      }
      function zpipe(name, x, z0, z1, y, color) {
        api.addPrimitive("cylinder", { name: name, position: [x, y, (z0 + z1) / 2], rotation: [90, 0, 0],
          radius: PR * 0.85, height: Math.abs(z1 - z0), color: color, roughness: 0.35, emissive: color, emissiveIntensity: 0.25 });
      }
      function vpipe(name, x, y0, y1, color, z) {
        api.addPrimitive("cylinder", { name: name, position: [x, (y0 + y1) / 2, z != null ? z : PZ],
          radius: PR, height: Math.abs(y1 - y0), color: color, roughness: 0.35, emissive: color, emissiveIntensity: 0.25 });
      }
      function elbow(name, x, y, color, z) {
        api.addPrimitive("sphere", { name: name, position: [x, y, z != null ? z : PZ], radius: PR * 1.1, color: color, emissive: color, emissiveIntensity: 0.25 });
      }
      var ROT = { "+x": [0, 0, -90], "-x": [0, 0, 90], "+y": [0, 0, 0], "-y": [0, 0, 180], "+z": [90, 0, 0], "-z": [-90, 0, 0] };
      function arrow(name, pos, dir, color, size) {
        var k = size || 1;
        api.addPrimitive("cone", { name: name, position: pos, rotation: ROT[dir], radiusBottom: 0.13 * k, radiusTop: 0, height: 0.3 * k, color: color, flat: true });
      }
      // 2 → 3  hot gas from the compressor, up and through the wall to the indoor heat exchanger
      vpipe("Discharge riser (hot gas)", 6.4, 0.55, 1.9, HOT);
      elbow("Discharge elbow", 6.4, 1.9, HOT);
      hpipe("Discharge line (hot gas)", 4.5, 6.4, 1.9, HOT);
      // Indoor heat exchanger (condenser) on the inside of the wall
      api.addPrimitive("box", { name: "Indoor heat exchanger (condenser)", position: [4.25, 1.65, PZ], width: 0.5, height: 0.95, depth: 0.62, color: "#f7f7f4", roughness: 0.4 });
      api.addPrimitive("box", { name: "Condenser front panel", position: [3.99, 1.65, PZ], width: 0.02, height: 0.8, depth: 0.5, color: HOT, emissive: HOT, emissiveIntensity: 0.35 });
      // 3 → 4  warm liquid back out through the wall to the valve
      hpipe("Liquid line (warm liquid)", 4.5, 5.45, 1.3, WARM);
      // Expansion valve
      api.addPrimitive("box", { name: "Expansion valve", position: [5.6, 1.3, PZ], width: 0.32, height: 0.26, depth: 0.26, color: OCHRE, metalness: 0.4, roughness: 0.3 });
      api.addPrimitive("cylinder", { name: "Valve stem", position: [5.6, 1.52, PZ], radius: 0.035, height: 0.2, color: INK });
      api.addPrimitive("cylinder", { name: "Valve handle", position: [5.6, 1.64, PZ], radius: 0.11, height: 0.04, color: INK });
      // 4 → 1  cold mix back into the outdoor coil
      hpipe("Return line (cold mix)", 5.75, 6.2, 1.3, COLD);
      elbow("Return elbow", 6.2, 1.3, COLD);
      vpipe("Return drop (cold mix)", 6.2, 0.55, 1.3, COLD);
      // Water loop to the radiators (hot water out, cooler water back)
      zpipe("Flow to radiators (hot water)", 4.3, -2.2, 2.7, 0.98, HOT);
      vpipe("Flow riser", 4.3, 0.98, 1.2, HOT);
      zpipe("Return from radiators", 4.15, -2.2, 2.7, 0.88, WARM);

      // Flow arrows
      arrow("Flow: riser", [6.4, 1.25, PZ + 0.16], "+y", HOT);
      arrow("Flow: hot line", [5.3, 1.9, PZ + 0.16], "-x", HOT);
      arrow("Flow: liquid", [5.0, 1.3, PZ + 0.16], "+x", WARM);
      arrow("Flow: return", [6.2, 0.9, PZ + 0.16], "-y", COLD);
      arrow("Flow: water to radiator", [4.3, 1.12, 1.9], "+z", HOT, 0.8);
      arrow("Flow: water to dining", [4.3, 1.12, -1.2], "-z", HOT, 0.8);
      // Air: winter air drawn through the coil gives up its heat ("colder than the winter air")
      arrow("Winter air in", [8.7, 0.7, 0.9], "-x", "#9fb8c0", 1.8);
      arrow("Chilled air out", [8.7, 0.7, 2.3], "+x", COLD, 1.4);

      // ── Labels (face the camera) ────────────────────────────────
      var lab = { color: INK, background: "#fbf8f2", size: 0.2, maxWidth: 3, face: "camera" };
      function label(text, pos, extra) { return api.addLabel(text, Object.assign({ position: pos }, lab, extra || {})); }
      label("1  Evaporate", [8.3, 1.45, 2.4]);
      label("2  Compress", [7.2, 1.6, 0.9]);
      label("3  Condense", [3.5, 2.75, PZ]);
      label("4  Expand", [5.6, 2.3, PZ - 0.3]);
      label("Outside  −5 °C", [11, 2.4, -3.5], { color: COLD, size: 0.3 });
      label("Inside  21 °C", [1.2, 2.4, -3.2], { color: HOT });

      // ── Camera tour: one station per stage, with holds ──────────
      api.log("Generating the camera tour");
      var WIDE = { position: [9, 3.6, 6.5], lookAt: [5.2, 1.2, 0.9] };
      var EVAP = { position: [10.8, 2.4, 5.2], lookAt: [7.0, 0.7, 1.4] };
      var COMP = { position: [10.2, 2.6, -2.8], lookAt: [6.8, 0.8, 0.9] };
      var COND = { position: [1.8, 5.0, 3.4], lookAt: [4.2, 1.4, 0.9] };
      var VALV = { position: [6.0, 3.0, -2.0], lookAt: [5.7, 1.2, 0.9] };
      var FINAL = { position: [8.8, 4, -3.8], lookAt: [5.2, 1.2, 0.8] };
      function key(k, frame) { return { position: k.position, lookAt: k.lookAt, frame: frame }; }
      var CYCLE = "The heat pump cycle", CYCLE_VH = 1500; // F3 QA 2026-11-28: was 2600; every stop still "comfortable" (needs 1400)
      api.addCameraPath(CYCLE, {
        type: "keyframes",
        frames: 600,
        ease: "inOut",
        keys: [
          key(WIDE, 0), key(WIDE, 40),
          key(EVAP, 115), key(EVAP, 160),
          key(COMP, 235), key(COMP, 280),
          key(COND, 355), key(COND, 400),
          key(VALV, 475), key(VALV, 520),
          key(FINAL, 599),
        ],
      });
      api.addSlides(CYCLE, paced([
        { frame: 4, html: "<h2>A loop, not a furnace</h2><p>Nothing here burns. A refrigerant picks heat up outside and puts it down inside.</p>" },
        { frame: 104, html: "<h2>1 · Evaporate</h2><p>At about <strong>−15 °C</strong> the refrigerant is colder than the winter air, so it soaks up heat and <em>boils</em>.</p>" },
        { frame: 224, html: "<h2>2 · Compress</h2><p>The compressor squeezes the gas; it leaves at <strong>70 °C</strong>. This is the stage that uses most of the electricity.</p>", dock: "right" },
        { frame: 344, html: "<h2>3 · Condense</h2><p>Indoors, the hot gas gives up its heat to the water that feeds the <strong>radiators</strong>, and turns back into liquid.</p>" },
        { frame: 456, html: "<h2>4 · Expand</h2><p>A narrow valve drops the pressure. The liquid flashes to a <strong>cold mist</strong>, ready to go round again.</p>", dock: "right" },
        { frame: 562, html: "<p><strong>Red</strong> carries heat in. <strong>Cyan</strong> goes back out for more.</p>" },
      ], 600, CYCLE_VH));

      var WHOLE = "The whole machine", WHOLE_VH = 600; // was 900 (needs 500)
      api.addCameraPath(WHOLE, {
        type: "orbit", center: [4.5, 1, 0.8], radiusStart: 8.5, radiusEnd: 7,
        heightStart: 4.5, heightEnd: 3.2, startAngle: 20, endAngle: 110, lookAt: [4.5, 1, 0.8], frames: 300,
      });
      api.addSlides(WHOLE, paced([
        { frame: 20, html: "<p>Each kilowatt-hour of electricity moves <strong>three to four</strong> kilowatt-hours of heat indoors.</p>" },
        { frame: 160, html: "<p>Run the loop backwards and the house is cooled: that is an <strong>air conditioner</strong>.</p>", dock: "right" },
      ], 300, WHOLE_VH));

      // ── Article ─────────────────────────────────────────────────
      api.log("Laying out the article");
      await api.setTitleCard({
        kicker: "Science · Explainer",
        title: "How a heat pump moves heat",
        dek: "It is minus five outside and twenty-one inside. The machine in the garden is not making heat — it is moving it. Here is how, one stage at a time.",
        byline: "By [Your name] · Graphics by [Graphics editor] · [Date]",
        background: PAPER,
      });
      await api.addSection("text", {
        title: "Heat flows downhill — unless you pump it",
        background: "#ffffff",
        html: "<p>Left alone, heat always moves from warm to cold. A cup of tea cools; a house leaks warmth into a winter night. A heat pump runs that process in reverse, the way a water pump lifts water uphill.</p>" +
          "<p>Even freezing air still holds plenty of heat energy — air at −5 °C is far warmer than absolute zero. The trick is to make something <strong>colder than the air</strong>, let heat flow into it, and then carry that heat inside.</p>" +
          "<p>That something is a refrigerant: a fluid chosen because it boils at very low temperatures. Follow it round the loop below. <em>Red</em> marks refrigerant carrying heat, <em>cyan</em> refrigerant that has dropped its load.</p>",
      });
      await api.addSection("3d", { title: "The cycle, stage by stage", path: CYCLE, height: CYCLE_VH, withSlides: true });
      await api.addSection("text", {
        title: "Why it beats a heater: efficiency",
        background: "#ffffff",
        html: "<p>Engineers rate heat pumps by their <strong>coefficient of performance</strong>, or COP: units of heat delivered for every unit of electricity used. An electric bar heater has a COP of exactly 1. A modern air-source heat pump typically averages <strong>3 to 4</strong> across a heating season.</p>" +
          "<p>The extra energy isn't free lunch. It is heat that was already outside; the electricity only pays to move it. The smaller the temperature gap the pump has to lift across, the less work that takes — which is why COP falls on the coldest days and why heat pumps pair so well with low-temperature radiators and underfloor heating.</p>" +
          "<p><strong>Rule of thumb:</strong> every 1 °C lower flow temperature improves efficiency by roughly 2–3 per cent. <em>[Swap in figures for your region or a specific model.]</em></p>",
      });
      await api.addSection("text", {
        title: "A simple comparison",
        background: PAPER,
        html: "<p>Heating a typical [3-bedroom] home that needs about <strong>12,000 kWh</strong> of heat a year:</p>" +
          "<p><strong>Gas boiler</strong> (90% efficient) — burns about 13,300 kWh of gas.<br>" +
          "<strong>Electric resistance heaters</strong> (COP 1) — uses 12,000 kWh of electricity.<br>" +
          "<strong>Air-source heat pump</strong> (seasonal COP 3.2) — uses about 3,750 kWh of electricity.<br>" +
          "<strong>Ground-source heat pump</strong> (seasonal COP 4.0) — uses about 3,000 kWh of electricity.</p>" +
          "<p>Whether that is cheaper depends on the ratio of electricity to gas prices where you live: at [your local prices], the air-source pump costs <strong>[€/£/$ amount]</strong> a year against <strong>[amount]</strong> for gas. Emissions fall further as the grid gets cleaner.</p>",
      });
      await api.addSection("hotspot", {
        title: "Anatomy of an installation",
        imageUrl: api.url("thumb.png"),
        background: PAPER,
        hotspots: [
          { x: 0.47, y: 0.6, type: "info", title: "Outdoor unit", text: "Holds the evaporator coil, the fan and usually the compressor. Needs clear air around it — about 30 cm at the back and a metre in front." },
          { x: 0.65, y: 0.72, type: "info", title: "Refrigerant lines", text: "Two insulated copper pipes, often no thicker than a thumb, carry the refrigerant through the wall." },
          { x: 0.7, y: 0.55, type: "info", title: "Indoor side", text: "Either a wall unit that blows warm air, or a heat exchanger that warms the water for radiators and a hot-water tank." },
          { x: 0.54, y: 0.4, type: "info", title: "Defrost cycle", text: "In damp, near-freezing weather frost builds on the outdoor coil. The pump briefly runs in reverse to melt it — the puff of steam you sometimes see is normal." },
        ],
      });
      await api.addSection("text", {
        title: "Myths vs facts",
        background: "#ffffff",
        html: "<p><strong>Myth:</strong> Heat pumps don't work in cold climates.<br><strong>Fact:</strong> Cold-climate models keep heating down to −25 °C or below. Norway, a cold country, has one of the highest heat-pump ownership rates in the world.</p>" +
          "<p><strong>Myth:</strong> They only produce lukewarm heat.<br><strong>Fact:</strong> Flow temperatures of 55 °C are routine and some models reach 70 °C; they are simply most efficient running lower and longer.</p>" +
          "<p><strong>Myth:</strong> It is just an air conditioner.<br><strong>Fact:</strong> It is the same physics. Most air-to-air units do both, using a reversing valve to swap which coil is hot and which is cold.</p>" +
          "<p><strong>Myth:</strong> They are loud.<br><strong>Fact:</strong> A typical outdoor unit is around 40–55 dB at a few metres — similar to a quiet conversation or a fridge hum.</p>",
      });
      await api.addSection("3d", { title: "The whole machine", path: WHOLE, height: WHOLE_VH, withSlides: true });
      await api.addSection("text", {
        title: "Further reading",
        background: PAPER,
        html: "<p><strong>International Energy Agency</strong> — <em>The Future of Heat Pumps</em> (special report).<br>" +
          "<strong>US Department of Energy</strong> — Energy Saver guide to air-source heat pumps.<br>" +
          "<strong>Energy Saving Trust</strong> — air-source and ground-source heat pump explainers.<br>" +
          "<strong>Physics refresher</strong> — any introductory text on the vapour-compression refrigeration cycle and the second law of thermodynamics.</p>" +
          "<p><em>Figures are typical values for illustration. [Add links and sources checked for your edition.]</em></p>" +
          "<p><small>3D models: “House interior” by Gabriele Romagnoli and “Radiator” by Poly by Google (CC-BY 3.0, via Poly Pizza); heat-pump unit by Quaternius (CC0).</small></p>",
      });

      await api.wait(100);
    },

    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Six sections, top to bottom, each with [bracketed] instructions saying what to write:
     *  1 Title card       – headline, dek, byline; picture = the thing being explained (replace it)
     *  2 The big idea     – the one principle readers need, in plain words
     *  3 Step by step     – hotspots: ONE diagram, a numbered dot on each stage (4)
     *  4 Why it matters   – what this means for readers
     *  5 The comparison   – chartSteps: 2 steps, the key numbers (typical values from the sample)
     *  6 Closing          – last line; picture = the thing in real life (replace it)
     * Every picture says "Replace this picture" until it is replaced (Edit block visually).
     * The sample diagram is LOOP2D/loopSVG below (drawn, then turned into a picture).
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "science-explainer");
      S.clear();
      // "Further reading" sits after the closing in the 3D article: its sources go under the chart
      var secs = ctx.sections || [];
      if (secs.some(function (x) { return x && x.iasClosing; })) {
        for (var i = secs.length - 1; i > 0 && !(secs[i] && secs[i].iasClosing); i--) secs.splice(i, 1);
      }
      if (!S.filled) api.setProjectName("How [it] works: explainer");
      await S.title({
        kicker: "Science · Explainer",
        title: "How [a heat pump] [moves heat]",
        dek: "[One sentence: the everyday question this explainer answers.]",
        byline: "By [Your name] · Graphics by [Graphics editor] · [Month day, year]",
      }, "Your best photo of the thing you explain, in real life.");

      S.text("The big idea",
        "<p>[The one principle readers need to follow the rest, in plain words, e.g. heat always flows from warm to cold, unless you pump it.]</p>" +
        "<p>[One everyday comparison that makes it click, e.g. like a water pump lifting water uphill.]</p>",
        { from: 0 });

      // step by step: one diagram, a numbered dot on each stage (positions in the 900 × 660 drawing;
      // hotspots show the whole picture on phones too, where a zoom would crop a wide diagram)
      function at(x, y) { return { x: Math.round((x / 900) * 1000) / 1000, y: Math.round((y / 660) * 1000) / 1000 }; }
      var stages = [
        [at(720, 455), "Stage 1: Evaporator", "[What happens here, e.g. the cold fluid boils and takes heat from the outside air, even at −5 °C.]"],
        [at(760, 120), "Stage 2: Compressor", "[What happens here, e.g. squeezing the gas makes it hot: about 70 °C.]"],
        [at(200, 140), "Stage 3: Condenser", "[What happens here, e.g. the hot gas gives its heat to the radiators and turns back into liquid.]"],
        [at(340, 440), "Stage 4: Expansion valve", "[What happens here, and how the loop starts again.]"],
      ];
      // picture slot "main" (templates/2D-PICTURES.json), else the drawn loop diagram
      var PIC = await S.pic("main", function () { return S.drawing(loopSVG()); }, "your own diagram of the process");
      S.block("hotspots", {
        src: PIC.src,
        alt: PIC.alt,
        credit: PIC.json ? PIC.credit : "Diagram: [Graphics editor]",
        caption: "[Replace this picture with your own diagram, then drag each numbered dot onto its stage.] Temperatures are typical values.",
        spots: S.spots(PIC, stages.map(function (n) { return { x: n[0].x, y: n[0].y, title: n[1], text: n[2] }; })),
      }, "Step by step", "<p>[The whole process in one sentence.] Tap or click the numbers in order to follow it.</p>");

      S.text("Why it matters",
        "<p>[What this means for readers: cost, safety, health or the climate, in two or three sentences.]</p>" +
        "<p>[One rule of thumb or myth to correct, if there is one.]</p>",
        { from: 1 });

      // typical values from the sample (an electric heater has a COP of exactly 1 by definition)
      var COP = [["Electric heater", 1], ["Gas boiler", 0.9], ["Air-source heat pump", 3.2], ["Ground-source heat pump", 4]];
      S.block("chartSteps", {
        type: "bar",
        options: { decimals: 1, source: "Typical seasonal values; [swap in figures for your region and add the source]" },
        caption: "[What the numbers mean, e.g. units of heat delivered for each unit of energy bought.]",
        steps: [
          { title: "Heat delivered per unit of energy bought", data: COP, highlight: "Electric heater", text: "<p>[The usual way: the baseline readers know.]</p>" },
          { title: "Heat delivered per unit of energy bought", data: COP, highlight: "Air-source heat pump", text: "<p>[The new way, and how much better or worse it does.]</p>" },
        ],
      }, "The comparison", "<p>[One sentence on what the chart compares.]</p>");

      await S.closing("<p>[Last line: one sentence readers will remember.]</p>", "Your photo of the thing in real life.");
    },
  });

  // The loop diagram. Ids: frame, names, evap, comp, cond, valve, pipe-cold, pipe-cool,
  // pipe-hot, pipe-warm, heat-in, heat-out, elec, t-evap, t-comp, t-cond, t-valve.
  var LOOP2D = {
    inside: "Inside 21 °C", outside: "Outside −5 °C", evap: "1 Evaporator", comp: "2 Compressor", cond: "3 Condenser", valve: "4 Expansion valve",
    tEvap: "−15 °C, boils", tComp: "70 °C gas", tCond: "heat to radiators", tValve: "pressure drops",
  };
  function loopSVG() {
    var HOT = "#d6452f", WARM = "#e98a6d", COLD = "#2e8c99", COOL = "#6fc3cf", INK = "#1b1a17", OCHRE = "#c99a2e";
    var F = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif"';
    function t(x, y, s, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" ' + F + ' font-size="' + (o.size || 28) + '"' + (o.bold ? ' font-weight="700"' : "") + ' fill="' + (o.fill || INK) + '" text-anchor="' + (o.anchor || "middle") + '">' + s + "</text>"; }
    function pipe(id, d, c) { return '<path id="' + id + '" d="' + d + '" fill="none" stroke="' + c + '" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>'; }
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 660" role="img" aria-label="Heat pump loop: evaporator and compressor outside, condenser inside, expansion valve between">';
    s += '<g id="frame"><rect width="450" height="660" fill="#fbeee6"/><rect x="450" width="450" height="660" fill="#e6f0f2"/><rect x="438" y="40" width="24" height="580" fill="#b9b2a5"/>' +
      t(225, 50, LOOP2D.inside, { size: 30, bold: true, fill: HOT }) + t(675, 50, LOOP2D.outside, { size: 30, bold: true, fill: COLD }) + "</g>";
    // pipes: evaporator (bottom right) → compressor (top right) → condenser (top left) → valve (bottom left) → evaporator
    s += pipe("pipe-cool", "M760,470 V250", COOL);
    s += pipe("pipe-hot", "M700,190 H260", HOT);
    s += pipe("pipe-warm", "M200,250 V470 H300", WARM);
    s += pipe("pipe-cold", "M380,500 H620", COLD);
    // components
    s += '<g id="evap"><rect x="620" y="450" width="200" height="110" rx="10" fill="#ffffff" stroke="' + COLD + '" stroke-width="5"/><circle cx="720" cy="505" r="38" fill="none" stroke="' + COLD + '" stroke-width="5"/><path d="M720,470 V540 M685,505 H755" stroke="' + COLD + '" stroke-width="4"/></g>';
    s += '<g id="comp"><circle cx="760" cy="190" r="62" fill="#ffffff" stroke="' + INK + '" stroke-width="5"/><path d="M730,170 L790,190 L730,210 Z" fill="' + INK + '"/></g>';
    s += '<g id="cond"><rect x="90" y="140" width="220" height="110" rx="10" fill="#ffffff" stroke="' + HOT + '" stroke-width="5"/><path d="M110,195 q15,-25 30,0 t30,0 t30,0 t30,0 t30,0 t30,0" fill="none" stroke="' + HOT + '" stroke-width="5"/></g>';
    s += '<g id="valve"><path d="M300,470 L380,530 L380,470 L300,530 Z" fill="#ffffff" stroke="' + INK + '" stroke-width="5"/></g>';
    s += '<g id="names">' + t(720, 600, LOOP2D.evap, { bold: true }) + t(650, 290, LOOP2D.comp, { bold: true }) + t(200, 120, LOOP2D.cond, { bold: true }) + t(340, 580, LOOP2D.valve, { bold: true }) + "</g>";
    // heat and electricity arrows
    s += '<g id="heat-in"><g stroke="' + OCHRE + '" stroke-width="7" fill="none" stroke-linecap="round"><path d="M880,400 q-20,15 -40,0 t-40,0"/><path d="M880,440 q-20,15 -40,0 t-40,0"/><path d="M790,425 l-14,-12 M790,425 l-14,12"/></g>' + t(885, 375, "heat from air", { size: 24, fill: OCHRE, anchor: "end" }) + "</g>";
    s += '<g id="heat-out"><g stroke="' + HOT + '" stroke-width="7" fill="none" stroke-linecap="round"><path d="M110,260 v80 M150,260 v80"/><path d="M95,325 l15,18 l15,-18 M135,325 l15,18 l15,-18"/></g>' + t(18, 385, LOOP2D.tCond, { size: 20, fill: HOT, anchor: "start" }) + "</g>";
    s += '<g id="elec"><path d="M870,130 L848,170 L868,170 L836,222" fill="none" stroke="' + OCHRE + '" stroke-width="7" stroke-linejoin="round"/>' + t(885, 110, "electricity", { size: 24, fill: OCHRE, anchor: "end" }) + "</g>";
    s += '<g id="t-evap">' + t(640, 430, LOOP2D.tEvap, { size: 26, bold: true, fill: COLD }) + "</g>";
    s += '<g id="t-comp">' + t(560, 160, LOOP2D.tComp, { size: 26, bold: true, fill: HOT }) + "</g>";
    s += '<g id="t-cond">' + t(215, 440, "warm liquid ↓", { size: 26, bold: true, fill: WARM, anchor: "start" }) + "</g>";
    s += '<g id="t-valve">' + t(500, 470, LOOP2D.tValve, { size: 26, bold: true, fill: COLD }) + "</g>";
    return s + "</svg>";
  }
})();
