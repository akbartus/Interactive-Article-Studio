/* templates/civic-city-budget/template.js — "City budget explained" (Civic).
 *
 * A 2D-first explainer for a local newsroom: where the city's money comes from, where it goes,
 * what changed since last year and why, what it means per resident, and when the council votes.
 * No 3D scene: every part is a light 2D block or text section (works on any phone; the article
 * export of the 2D version loads no 3D code).
 *
 * Structure
 *   title card (picture below the headline)
 *   "The short version"            text: three bullet points
 *   "Where the money comes from"   chartSteps bar: six revenue sources → property tax → sales tax
 *   "Where it goes"                chartSteps bar: eight departments → public safety → vs last year
 *                                  (compare ticks) → change in $ (diverging bars)
 *   "Per resident"                 counter style "change": total and per-resident, last year → now
 *   "Public safety's share"        counter style "ratio": 47 in 100 general-fund dollars
 *   "What changed and why"         text (story-sheet slot)
 *   quote                          [Name] placeholder (never an invented person)
 *   "What happens next"            timeline: proposal → hearing → vote → takes effect
 *   "How to weigh in"              text
 *   closing picture, "How we reported this", "Sources"
 *
 * SAMPLE DATA (fictional, internally consistent; replace with your city's budget book):
 *   General fund FY2027 proposed $184.0M (FY2026 adopted $176.5M, +4.2%). Population 100,000.
 *   Revenue $M: property tax 62.4, sales tax 48.1, utility & franchise fees 21.3, state aid 19.8,
 *     fees & permits 14.6, other 17.8 = 184.0
 *   Spending $M (FY2027 / FY2026): police 52.3/49.8, fire & EMS 34.1/32.6, streets 24.6/21.9,
 *     parks 16.2/16.8, debt 14.9/15.2, planning & housing 9.8/8.1, libraries 7.4/7.3,
 *     administration & other 24.7/24.8 = 184.0/176.5
 *   Per resident $1,840 (was $1,765). Police + fire & EMS = 86.4 of 184.0 = 47%.
 * Pictures in img/ are generated placeholder illustrations (see ASSETS.md). Plain JS, classic script.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  var REV = [
    ["Property tax", 62.4], ["Sales tax", 48.1], ["Utility & franchise fees", 21.3],
    ["State aid", 19.8], ["Fees & permits", 14.6], ["Other", 17.8],
  ];
  // [department, FY2027 proposed, FY2026 adopted]
  var DEPT = [
    ["Police", 52.3, 49.8], ["Fire & EMS", 34.1, 32.6], ["Streets", 24.6, 21.9], ["Parks & recreation", 16.2, 16.8],
    ["Debt payments", 14.9, 15.2], ["Planning & housing", 9.8, 8.1], ["Libraries", 7.4, 7.3], ["Administration & other", 24.7, 24.8],
  ];
  var SAMPLE = "Sample figures: replace with your city's budget.";

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "civic-city-budget"), old = S.old, out = [];
    function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
    keep.forEach(function (k) {
      var ids = [].concat(k && k.i ? k.i : k), first = old[ids[0]];
      if (!first || out.indexOf(first) >= 0) return;
      if (ids.length > 1 && k.title && !S.filled && first.title) first.content = "<h3>" + esc(first.title) + "</h3>" + (first.content || "");
      ids.slice(1).forEach(function (j) {
        var r = old[j];
        if (r && r.content) first.content = (first.content || "") + (r.title ? "<h3>" + esc(r.title) + "</h3>" : "") + r.content;
      });
      if (k && k.title && !S.filled) first.title = k.title;
      out.push(first);
    });
    ctx.sections.splice.apply(ctx.sections, [0, ctx.sections.length].concat(out));
    await S.title(null, hints[0]);
    await S.closing(null, hints[1]);
  }

  IAS.templates.register({
    id: "civic-city-budget",
    title: "City budget explained",
    category: "Civic",
    inspiredBy: "Newsroom budget explainers (“Where your tax dollars go”)",
    description: "Where the city's money comes from and where it goes, what changed since last year and why, the cost per resident, and when the council votes. 2D charts that change as readers scroll.",
    storyboard: "storyboard.svg",
    estMinutes: 30,
    landing: "story",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · "The short version" · "Where it goes" (chart) · "What it means per resident" ·
     *  "What changed and why" · "How to weigh in" · closing · "How we reported this" (+ sources).
     *  Dropped: the revenue chart, the public-safety ratio, the quote and the timeline.
     */
    build2d: async function (api, ctx) {
      // 13 → 8: one chart (where it goes), the per-resident number, what changed, how to weigh in
      await trim2d(api, ctx, [0, 1, 3, 4, 6, 9, 10, [11, 12]], ["A photo of city hall or a service the budget pays for.", "A photo of the council chamber or a city service."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      var rows = function (list, k) { return list.map(function (r) { return [r[0], r[k || 1]]; }); };
      var r1 = function (v) { return Math.round(v * 10) / 10; };
      api.setProjectName("[City] budget explained");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "[Publication] · Explainer",
        title: "Where [City]'s $184 million goes",
        dek: "The proposed budget for [fiscal year 2027] spends 4% more than this year. Where the money comes from, where it goes, and what changed.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of a city hall on a hill, with coins flowing down to a fire truck and a school bus (placeholder)" },
      });

      await api.addSection("text", {
        title: "The short version",
        background: WHITE,
        html:
          "<ul>" +
          "<li>[City Manager's title] [Name] proposed a <strong>$184.0 million</strong> general-fund budget on [date], up $7.5 million from this year.</li>" +
          "<li>Most of the increase goes to <strong>street repairs</strong> and <strong>police and fire pay</strong>. Parks spending goes down.</li>" +
          "<li>The council holds a public hearing on <strong>[hearing date]</strong> and votes on <strong>[vote date]</strong>. The budget starts [July 1].</li>" +
          "</ul>" +
          "<p>The general fund pays for day-to-day city services. Water, sewer and other utilities have separate budgets paid for by their own rates, so they are not counted here.</p>",
      });

      // Where the money comes from
      if (B && B.add) B.add("chartSteps", {
        type: "bar",
        options: { prefix: "$", suffix: "M", decimals: 1, source: "Source: [City] proposed budget, [fiscal year 2027]. " + SAMPLE },
        steps: [
          { title: "General-fund revenue, [fiscal year 2027] (proposed)", data: rows(REV), highlight: [], text: "<p>The city expects to collect <strong>$184.0 million</strong> for its general fund next year, from six main sources.</p>" },
          { title: "General-fund revenue, [fiscal year 2027] (proposed)", data: rows(REV), highlight: "Property tax", text: "<p><strong>Property tax</strong> is the largest source: about one dollar in three. The rate stays at [rate] per $100 of assessed value; rising home values bring in more.</p>" },
          { title: "General-fund revenue, [fiscal year 2027] (proposed)", data: rows(REV), highlight: "Sales tax", text: "<p><strong>Sales tax</strong> is next. It rises and falls with local shopping, which makes it the hardest number in the budget to predict.</p>" },
        ],
      }, { title: "Where the money comes from", background: WHITE });

      // Where it goes
      var change = DEPT.map(function (d) { return [d[0], r1(d[1] - d[2])]; });
      if (B && B.add) B.add("chartSteps", {
        type: "bar",
        options: { prefix: "$", suffix: "M", decimals: 1, scale: "perStep", source: "Source: [City] adopted budget [fiscal year 2026] and proposed budget [fiscal year 2027]. " + SAMPLE },
        steps: [
          { title: "General-fund spending by department, [fiscal year 2027] (proposed)", data: rows(DEPT), highlight: [], text: "<p>Eight departments and programs share the money.</p>" },
          { title: "General-fund spending by department, [fiscal year 2027] (proposed)", data: rows(DEPT), highlight: ["Police", "Fire & EMS"], text: "<p><strong>Police, fire and ambulance</strong> together get $86.4 million, almost half of the general fund.</p>" },
          { title: "Spending by department: proposed vs this year", data: rows(DEPT), compare: rows(DEPT, 2), compareLabel: "[fiscal year 2026]", highlight: "Streets", text: "<p>The thin marks show this year's budget. <strong>Streets</strong> grow the most, by $2.7 million.</p>" },
          { title: "Change from this year, in millions of dollars", data: change, highlight: ["Streets", "Parks & recreation"], options: { prefix: "$", suffix: "M", decimals: 1 }, text: "<p>Six budgets grow. <strong>Parks</strong> shrink by $0.6 million, mostly because [reason, for example a pool closed for repairs].</p>" },
        ],
      }, { title: "Where it goes", background: PAPER });

      // Per resident: change, then public safety's share as a ratio
      if (B && B.add) B.add("counter", {
        style: "change",
        items: [
          { value: 184.0, from: 176.5, prefix: "$", suffix: "M", decimals: 1, fromLabel: "[FY2026]", toLabel: "[FY2027]", label: "general fund in total" },
          { value: 1840, from: 1765, prefix: "$", locale: "en-US", fromLabel: "[FY2026]", toLabel: "[FY2027]", label: "per resident ([100,000] people)" },
        ],
        source: "[City] budget documents; population: U.S. Census Bureau estimate, [year]. " + SAMPLE,
      }, { title: "What it means per resident", background: WHITE, content: "<p>Spread over every resident, the general fund costs about $75 more per person than this year.</p>" });

      if (B && B.add) B.add("counter", {
        style: "ratio",
        items: [{ value: 47, of: 100, label: "general-fund dollars go to police, fire and ambulance service" }],
        source: "[City] proposed budget, [fiscal year 2027]. " + SAMPLE,
      }, { title: "Public safety's share", background: WHITE });

      await api.addSection("text", {
        title: "What changed and why",
        background: PAPER,
        html:
          "<p><strong>Streets, up $2.7 million.</strong> The city plans to repave [number] miles of road, after a [year] survey rated [share] of streets in poor condition.</p>" +
          "<p><strong>Police and fire, up $4.0 million together.</strong> Most of it pays for raises in new union contracts, plus [number] new [positions].</p>" +
          "<p><strong>Planning and housing, up $1.7 million.</strong> The money starts a [new housing office or program] the council asked for in [month].</p>" +
          "<p><strong>Parks, down $0.6 million.</strong> [Reason]. Opening hours at [facility] stay the same.</p>",
      });

      await api.addQuote({
        quote: "[A short quote from the city manager or a council member on the biggest choice in this budget.]",
        attribution: "[Name]",
        role: "[Title], [City]",
        background: WHITE,
      });

      // What happens next
      if (B && B.add) B.add("timeline", {
        events: [
          { when: "[May 1]", title: "Proposal published", text: "The city manager's proposed budget is posted at [link]." },
          { when: "[May 20]", title: "Public hearing", text: "Anyone can speak for up to [3] minutes. [Time], [place]." },
          { when: "[June 10]", title: "Council vote", text: "The council can change any line before it votes. It needs [4] of [7] votes to pass." },
          { when: "[July 1]", title: "Budget takes effect", text: "The new fiscal year begins." },
        ],
      }, { title: "What happens next", background: PAPER });

      await api.addSection("text", {
        title: "How to weigh in",
        background: WHITE,
        html:
          "<p><strong>Speak at the hearing</strong> on [hearing date] at [time] in [place]. Sign up at [link or phone] or in person before the meeting starts.</p>" +
          "<p><strong>Write to the council</strong> at [email address] before [deadline]. Written comments become part of the public record.</p>" +
          "<p><strong>Read the full budget</strong> at [link]. Page [number] lists every department.</p>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of an empty council chamber with a public-comment lectern (placeholder)", caption: "The council chamber, where the budget vote takes place.", kicker: "The council votes on [vote date]. Until then, every line can still change." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>We compared the city's proposed budget for [fiscal year 2027] with the adopted budget for [fiscal year 2026], line by line, and asked the [finance department] to explain every change of more than $500,000. Figures are for the general fund only and are rounded to the nearest $100,000.</p>" +
          "<p>Per-resident figures divide the general fund by the U.S. Census Bureau's population estimate for [City] ([year]). In the studio, <em>Fetch public data › Census: place facts</em> gives the latest estimate with its source line.</p>" +
          "<p>[Reporter name] can be reached at [email]. Spot an error? Tell us at [corrections email].</p>",
      });

      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>[City], proposed budget [fiscal year 2027], [link]</li>" +
          "<li>[City], adopted budget [fiscal year 2026], [link]</li>" +
          "<li>U.S. Census Bureau, population estimates, [vintage year]</li>" +
          "<li>Interviews with [names and titles]</li></ul>" +
          "<p><em>This template ships with fictional sample figures. Replace every number before publishing.</em></p>",
      });
    },
  });
})();
