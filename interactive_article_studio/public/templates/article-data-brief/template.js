/* templates/article-data-brief/template.js — "Data brief".
 *
 * A short, numbers-first article built on the scroll-animation library
 * (ias-animate.js): headline stat cards that count up, four short chart beats
 * (one number with its 2020–2025 trend line, a ranked list of districts, a 3D
 * column chart from api.charts when it is available, income bars), a highlight
 * sweep on the key finding and a methodology + sources box. Every number block
 * has a source line. Motion style "calm".
 *
 * Data (fictional but internally consistent): rooftop solar in [City], 2020–2025.
 *   Installations per year: 2020 820 · 2021 1,140 · 2022 1,960 · 2023 2,610 ·
 *   2024 2,830 · 2025 3,040  → total 12,400 homes (of 68,900 houses = 18 %).
 *   Average system 4.9 kW → 12,400 × 4.9 kW ≈ 61 MW installed.
 * Images in img/ are generated placeholders. Plain JavaScript, classic script.
 *
 * SIMPLIFIED (the data is the hero) — 3D beat "The growth, up close":
 *  kept    the one column chart of YEARS (all four captions quote it; 2022 is the single
 *          accent), its title/source labels, a plain floor. Nothing else is in the scene.
 *  removed nothing structural (it was already one chart). Camera keys now aim right of
 *          their columns, so 2023–2025 are no longer hidden under the caption card; light
 *          toned down so the white chart board does not clip.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var YEARS = [
    ["2020", 820], ["2021", 1140], ["2022", 1960], ["2023", 2610], ["2024", 2830], ["2025", 3040],
  ];
  var PAPER = "#f5f3ee";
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

  var MIST = "#eaf1f2";

  IAS.templates.register({
    id: "article-data-brief",
    title: "Data brief",
    category: "Article",
    description: "A numbers-first brief: headline stats that count up, short chart beats (bars, rings, a 3D column chart), the key finding highlighted, methodology and sources.",
    storyboard: "storyboard.svg",
    estMinutes: 10,
    landing: "publish",


    /* ── 2D version (simple: templates/simple2d.js) ─────────────────────────
     * Seven sections, each with [bracketed] instructions saying what to write:
     *  1 Title card      – headline with the one number that matters, dek, byline (+ data credit)
     *  2 Why it matters  – one paragraph
     *  3 The growth      – chartSteps (columns): per year, the jump, the running total
     *  4 Three numbers   – counter (callout, no count-up) with a source line
     *  5 The key finding – one paragraph
     *  6 Closing         – last line + picture (replace it)
     *  7 Methodology     – data, method, limits (after the closing, where data notes go)
     * The YEARS figures are fictional sample data, marked "[Example numbers …]" in the blocks.
     */
    build2d: async function (api, ctx) {
      var S = IAS.simple2d(api, ctx, "article-data-brief");
      S.clear();
      if (!S.filled) api.setProjectName("[City] [topic] in numbers");
      await S.title({
        kicker: "[Publication] · Data brief",
        title: "[Headline with your key number, e.g. Solar on one in six homes]",
        dek: "[One sentence: what changed, by how much, and why readers should care.]",
        byline: "By [Your name] · Data: [Source] · [Date]",
      }, "A photo of what the numbers are about, e.g. rooftops with solar panels.");

      S.text("Why it matters",
        "<p>[Why this number matters to readers, in two or three sentences: who is affected and what changes for them.]</p>",
        { from: 0 });

      var EX = "[Example numbers: replace them with yours.]";
      var rows = YEARS.map(function (y) { return { label: y[0], value: y[1] }; });
      var run = 0, total = YEARS.map(function (y) { run += y[1]; return { label: y[0], value: run }; });
      S.block("chartSteps", {
        type: "column",
        options: { source: "Source: [Who collected the data, e.g. the grid operator's connection register]" },
        caption: EX + " Paste your own table in the block editor.",
        steps: [
          { title: "[What is counted, per year]", data: rows, highlight: [], text: "<p>[The overall trend in one sentence, e.g. new systems per year, 2020–2025.]</p>" },
          { title: "[What is counted, per year]", data: rows, highlight: ["2022"], text: "<p>[The year that stands out, and why, e.g. 2022: up 72% as power prices peaked.]</p>" },
          { title: "[What is counted, in total]", data: total, highlight: [YEARS[YEARS.length - 1][0]], text: "<p>[The total, in one sentence, e.g. 12,400 homes with solar since 2020.]</p>" },
        ],
      }, "The growth, year by year", "<p>[One sentence telling readers what the chart shows.]</p>");

      S.block("counter", {
        count: false,
        source: "[Source of each number, with the year] " + EX,
        items: [
          { value: 12400, locale: "en-US", label: "[What the first number counts, e.g. homes with rooftop solar]" },
          { value: 61, suffix: " MW", label: "[What the second number counts, e.g. installed capacity]" },
          { value: 18, suffix: "%", label: "[What the third number counts, e.g. share of all houses]" },
        ],
      }, "Three numbers to remember", "");

      S.text("The key finding",
        "<p>[The most important finding in one or two sentences, e.g. income, not sunshine, decides who gets solar. Give the number that proves it.]</p>",
        { from: 1 });

      await S.closing("<p>[Last line: what happens next, in one sentence.]</p>", "A photo that shows what comes next.");

      // methodology after the closing (the place for data notes)
      tail2d(ctx, S, "Methodology and sources",
        "<p><strong>Data.</strong> [Where each number comes from, with the date you downloaded it.]</p>" +
        "<p><strong>Method.</strong> [How you counted or calculated, in plain words.]</p>" +
        "<p><strong>Limits.</strong> [What the data leaves out.]</p>" +
        "<p><strong>Questions:</strong> [email]</p>");
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      api.setProjectName("[City] rooftop solar, 2025 in numbers");
      await api.setMotionStyle("calm");

      // ── Optional 3D chart beat (api.charts) ──────────────────────────────
      var has3D = false;
      if (api.charts && typeof api.charts.column === "function") {
        api.log("Building the 3D chart");
        if (api.setMood) api.setMood("data-newsroom");
        api.setLighting("studio", { intensity: 0.6, envIntensity: 0.4, area: 14, center: [0, 1.5, 0], elevation: 55, azimuth: 20 });
        api.setSky("#e3e7e7");
        api.setGrid(false);
        api.addGround({ size: 40, color: "#cfd4d3", roughness: 0.95 });
        api.setEffects([{ type: "vignette", params: { amount: 0.15, softness: 0.8 } }]);
        api.setSlideStyle({ background: "#ffffff", opacity: 95, width: 34, position: "right", textColor: "#1b1a17" });
        var chart = await api.charts.column(YEARS, { position: [0, 0, 0], width: 7, depth: 1.6, height: 4 }, {
          title: "New rooftop systems per year",
          subtitle: "[City], 2020–2025",
          source: "Source: [Grid operator] connection register",
          highlight: "2022",
          sorted: false,
          theme: "light",
        });
        if (chart) {
          has3D = true;
          api.addCameraPath("Chart walk", {
            type: "keyframes",
            frames: 360,
            ease: "inOut",
            keys: [
              // captions dock right (34 %): every key aims right of its subject so the
              // columns it talks about sit left of the caption card
              { position: [0.6, 2.4, 6.6], lookAt: [1.9, 2, 0] },
              { position: [-1.9, 1.5, 3.4], lookAt: [-0.2, 1.3, 0] },
              { position: [1.0, 2.2, 4.6], lookAt: [3.4, 1.9, 0] },
              { position: [0.6, 2.4, 6.4], lookAt: [1.9, 2, 0] },
            ],
          });
          api.addSlides("Chart walk", [
            { frame: 10, duration: 80, html: "<h2>Six years of growth</h2><p>New rooftop systems per year.</p>" },
            { frame: 110, duration: 80, html: "<h2>2022: the jump</h2><p>Up <strong>72%</strong> as power prices peaked.</p>" },
            { frame: 210, duration: 80, html: "<h2>Slower, still up</h2><p>Up 33% in 2023, then about 8% a year.</p>" },
            { frame: 300, duration: 55, html: "<p>Total since 2020: <strong>12,400 homes</strong>.</p>" },
          ]);
        }
      }

      // ── Article ───────────────────────────────────────────────────────────
      await api.setTitleCard({
        kicker: "[Publication] · Data brief",
        title: "Solar on one in six [City] homes",
        dek: "New installations have almost quadrupled in five years. Where the panels are, who can afford them, and what it means for the grid.",
        byline: "By [Your name] · Data: [Grid operator], [Statistics office] · [Date]",
        background: PAPER,
      });

      // 1. Headline stat cards
      await api.addStats({
        title: "The year in three numbers",
        background: "#ffffff",
        source: "[Grid operator] connection register, 2020–2025; [Statistics office] building register, 2024",
        items: [
          { value: 12400, label: "homes with rooftop solar, all connected since 2020", locale: "en-US" },
          { value: 61, suffix: " MW", label: "installed capacity: about 4.9 kW per home" },
          { value: 18, suffix: "%", label: "of all 68,900 houses in [City]: about one in six" },
        ],
      });

      await api.addSection("text", {
        title: "Why it matters",
        background: PAPER,
        html:
          '<p data-anim="fade-up"><img src="' + img("hero.jpg") + '" alt="Rooftops with solar panels seen from above (placeholder illustration)"></p>' +
          "<p>On a sunny June afternoon, [City]'s rooftops now feed more electricity into the grid than its largest power station produces. That changes when the grid is busiest, what electricity costs at noon, and which neighbourhoods benefit.</p>",
      });

      // 2. Chart beat: one number with its trend (a time series reads better as a line than as six cards)
      var y0 = YEARS[0], yN = YEARS[YEARS.length - 1];
      await api.addStats({
        title: "New systems per year",
        html: "<p>Rooftop installations connected to the grid, " + y0[0] + "–" + yN[0] + ".</p>",
        background: "#ffffff",
        style: "withChart",
        source: "[Grid operator] connection register",
        items: [{
          value: yN[1], locale: "en-US", series: YEARS.slice(0, -1).map(function (y) { return y[1]; }), seriesLabel: y0[0] + "–" + yN[0],
          label: "new rooftop systems connected in " + yN[0] + ", almost four times the " + y0[1] + " of " + y0[0],
        }],
      });

      // 3. Optional 3D chart beat
      if (has3D) await api.addSection("3d", { title: "The growth, up close", path: "Chart walk", height: 360 });

      // 4. Chart beat: progress rings by district
      await api.addStats({
        title: "Who has solar: share of houses by district",
        html: "<p>The leafy south leads; the dense north lags, mostly because so few homes there own their roof.</p>",
        background: MIST,
        style: "list", // ranked districts, one accent (the leader), instead of three rings
        source: "[Grid operator] register matched to [Statistics office] building register, 2024",
        items: [
          { value: 31, suffix: "%", label: "[South district]" },
          { value: 22, suffix: "%", label: "[West district]" },
          { value: 6, suffix: "%", label: "[North district]" },
        ],
      });

      // 5. The key finding (highlight sweep)
      await api.addSection("text", {
        title: "The key finding",
        background: "#ffffff",
        html:
          '<p data-anim="fade-up"><img src="' + img("install.jpg") + '" alt="Installers fixing a solar panel to a roof (placeholder illustration)"></p>' +
          "<p>Income, not sunshine, decides who gets solar. <mark data-anim=\"highlight-sweep\" data-anim-intensity=\"dramatic\">Households earning more than [€60,000] are four times as likely to have panels as those earning under [€30,000]</mark> — even though roofs in both groups get the same sun.</p>" +
          "<p>Renters are almost entirely left out: only <span class=\"ias-count\" data-count=\"2\" data-suffix=\"%\">2%</span> of rented houses have a system, against <span class=\"ias-count\" data-count=\"24\" data-suffix=\"%\">24%</span> of owner-occupied ones.</p>",
      });

      // 6. Chart beat: income gap as bars
      await api.addStats({
        title: "Share of houses with solar, by household income",
        background: PAPER,
        anim: { preset: "bar-grow", stagger: 140 },
        source: "[Statistics office] household register, 2024; [Grid operator] register",
        items: [
          { value: 7, suffix: "%", label: "under [€30,000]", display: "bar", max: 40 },
          { value: 15, suffix: "%", label: "[€30,000–60,000]", display: "bar", max: 40 },
          { value: 29, suffix: "%", label: "over [€60,000]", display: "bar", max: 40 },
        ],
      });

      await api.addSection("text", {
        title: "What happens next",
        background: "#ffffff",
        html:
          '<p data-anim="fade-up"><img src="' + img("battery.jpg") + '" alt="A home battery on a garage wall (placeholder illustration)"></p>' +
          "<p>The city's [scheme name] will pay up to [€2,500] towards systems on rented homes from [month], and the grid operator plans [number] new neighbourhood batteries by 2028 to store the midday surplus.</p>",
      });

      // 7. Methodology + sources box
      await api.addSection("text", {
        title: "Methodology and sources",
        background: "#e9ecec",
        anim: { preset: "fade-up", intensity: "subtle" },
        html:
          "<p><strong>Data.</strong> Installations: [Grid operator] register of small generators (≤ 30 kW), connections 1 Jan 2020 – 31 Dec 2025, downloaded [date]. Houses and income: [Statistics office] building and household register, 2024.</p>" +
          "<p><strong>Method.</strong> Systems were matched to addresses; flats in apartment buildings are excluded because shared roofs are recorded once. Capacity is the registered inverter rating. Income groups use the household's gross annual income.</p>" +
          "<p><strong>Limits.</strong> Systems installed without registration are not counted, so totals are a lower bound. Figures are rounded.</p>" +
          "<p><strong>Code and data:</strong> [repository link]. Questions: [email].</p>" +
          "<p><em>All numbers in this template are fictional sample data; images are placeholder illustrations.</em></p>",
      });

    },
  });
})();
