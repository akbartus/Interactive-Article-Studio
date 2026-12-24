/* templates/civic-election-results/template.js — "Election results (local)" (Civic).
 *
 * A 2D-first results page for local races: who won each race (bars per race), turnout with the
 * change since the last comparable election, turnout by ward, and every race in full (tables that
 * readers open one by one, findable with the browser's Find). Reports counted votes only: no
 * forecasts, no needles, no projections.
 *
 * Structure
 *   title card · "The short version" text (status line: unofficial until certified) ·
 *   counter "change" (turnout, ballots cast vs [2022]) · chartSteps bar "Race by race" (share of
 *   the vote, one step per race, winner highlighted) · chartSteps bar "Turnout by ward" (compare
 *   ticks = last election) · "Every race" text (one <details> table
 *   per race) · "What happens next" · closing · "How we reported this" · "Sources"
 *
 * SAMPLE (fictional): registered 108,000; ballots 41,256 (38.2%) vs 31.5% in [2022] (34,020 ballots
 *   of 108,000). Mayor: [Candidate A] 21,840 (53.1%), [Candidate B] 19,290 (46.9%).
 *   Ward 2: [Candidate C] 4,120 (58.4%), [Candidate D] 2,935 (41.6%).
 *   School board (3 seats): E 15,310 · F 14,880 · G 13,420 · H 9,050 · I 6,210 (% of ballots: 37.1 · 36.1 · 32.5 · 21.9 · 15.1).
 *   [Measure 1]: Yes 23,980 (59.6%), No 16,250 (40.4%).
 *   Turnout by ward 2026/2022 %: 1 41/33 · 2 35/30 · 3 29/27 · 4 44/34 · 5 40/32.
 * Candidates are [placeholders]: never invent real people.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  var WARDS = [["Ward 1", 41, 33], ["Ward 2", 35, 30], ["Ward 3", 29, 27], ["Ward 4", 44, 34], ["Ward 5", 40, 32]];
  var RACES = [
    { name: "Mayor", note: "Top vote-getter wins.", rows: [["[Candidate A]", 21840, 53.1, true], ["[Candidate B]", 19290, 46.9]] },
    { name: "City council, Ward 2", note: "Top vote-getter wins.", rows: [["[Candidate C]", 4120, 58.4, true], ["[Candidate D]", 2935, 41.6]] },
    { name: "School board (3 seats)", note: "Top three win. Voters could pick up to three, so shares add up to more than 100%.", rows: [["[Candidate E]", 15310, 37.1, true], ["[Candidate F]", 14880, 36.1, true], ["[Candidate G]", 13420, 32.5, true], ["[Candidate H]", 9050, 21.9], ["[Candidate I]", 6210, 15.1]] },
    { name: "[Measure 1]", note: "Needs a simple majority.", rows: [["Yes", 23980, 59.6, true], ["No", 16250, 40.4]] },
  ];
  var SAMPLE = "Sample figures: replace with your county's results.";
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "civic-election-results"), old = S.old, out = [];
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
    id: "civic-election-results",
    title: "Election results (local)",
    category: "Civic",
    inspiredBy: "Local results pages",
    description: "Results for local races: winners race by race, turnout and how it changed since the last election, turnout by ward, and every race in full. Counted votes only, no forecasts.",
    storyboard: "storyboard.svg",
    estMinutes: 30,
    landing: "story",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · "The short version" · turnout · race by race · turnout by ward · "Every race" table ·
     *  "What happens next" · closing · "How we reported this" (+ sources). Already short: only the two
     *  notes sections are merged.
     */
    build2d: async function (api, ctx) {
      // 10 → 9: the two notes sections become one
      await trim2d(api, ctx, [0, 1, 2, 3, 4, 5, 6, 7, [8, 9]], ["A photo from election night.", "A photo of the winner or city hall."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      api.setProjectName("[City] election results");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "[Publication] · Election results",
        title: "[Candidate A] wins [City] mayor's race",
        dek: "Unofficial results from [County] election office, with all [52] precincts counted. Turnout was the highest for a city election since [year].",
        byline: "By [Your name] · Updated [time, date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of election workers counting stacks of paper ballots at long tables (placeholder)" },
      });

      await api.addSection("text", {
        title: "The short version",
        background: WHITE,
        html:
          "<ul>" +
          "<li><strong>Mayor:</strong> [Candidate A] beat [Candidate B], 53% to 47%.</li>" +
          "<li><strong>School board:</strong> [Candidate E], [Candidate F] and [Candidate G] win the three open seats.</li>" +
          "<li><strong>[Measure 1]</strong> passes with 60% yes.</li>" +
          "</ul>" +
          "<p><strong>Status:</strong> all precincts counted as of [time, date]. About [1,900] mail and provisional ballots are still being checked. Results are unofficial until the county certifies them on [date].</p>",
      });

      if (B && B.add) B.add("counter", {
        style: "change",
        items: [
          { value: 38.2, from: 31.5, suffix: "%", decimals: 1, fromLabel: "[2022]", toLabel: "[2026]", label: "turnout (ballots cast ÷ registered voters)" },
          { value: 41256, from: 34020, locale: "en-US", fromLabel: "[2022]", toLabel: "[2026]", label: "ballots cast" },
        ],
        source: "[County] election office, unofficial results, [time, date]. " + SAMPLE,
      }, { title: "Turnout", background: PAPER, content: "<p>Compared with the last city election, in [2022].</p>" });

      var steps = RACES.map(function (r) {
        var winners = r.rows.filter(function (x) { return x[3]; }).map(function (x) { return x[0]; });
        return {
          title: r.name + ": share of the vote",
          data: r.rows.map(function (x) { return [x[0], x[2]]; }),
          highlight: winners,
          text: "<p><strong>" + r.name + ".</strong> " + (winners.length > 1 ? winners.slice(0, -1).join(", ") + " and " + winners[winners.length - 1] + " win." : winners[0] === "Yes" ? "Passes, " + r.rows[0][2] + "% to " + r.rows[1][2] + "%." : winners[0] + " wins, " + r.rows[0][2] + "% to " + r.rows[1][2] + "%.") + " " + r.note + "</p>",
        };
      });
      if (B && B.add) B.add("chartSteps", {
        type: "bar",
        options: { suffix: "%", decimals: 1, max: 100, scale: "shared", source: "Source: [County] election office, unofficial results, [time, date]. " + SAMPLE },
        steps: steps,
      }, { title: "Race by race", background: WHITE });

      if (B && B.add) B.add("chartSteps", {
        type: "bar",
        options: { suffix: "%", max: 60, source: "Source: [County] election office, [2022] certified and [2026] unofficial results. " + SAMPLE },
        steps: [
          { title: "Turnout by ward, [2026]", data: WARDS.map(function (w) { return [w[0], w[1]]; }), highlight: [], text: "<p>Turnout ranged from 29% in Ward 3 to 44% in Ward 4.</p>" },
          { title: "Turnout by ward, [2026] vs [2022]", data: WARDS.map(function (w) { return [w[0], w[1]]; }), compare: WARDS.map(function (w) { return [w[0], w[2]]; }), compareLabel: "[2022]", highlight: "Ward 4", text: "<p>The thin marks show [2022]. Turnout rose in every ward, most in <strong>Ward 4</strong> (+10 points), where [reason, for example a contested council race] drew voters.</p>" },
        ],
      }, { title: "Turnout by ward", background: PAPER });

      var allRaces = RACES.map(function (r, k) {
        return "<details" + (k === 0 ? " open" : "") + "><summary><strong>" + r.name + "</strong></summary>" +
          '<table style="width:100%;border-collapse:collapse;margin:8px 0 12px;font-variant-numeric:tabular-nums"><thead><tr><th style="text-align:left;padding:8px 10px;border-bottom:2px solid #1b1a17">Candidate or choice</th><th style="text-align:right;padding:8px 10px;border-bottom:2px solid #1b1a17">Votes</th><th style="text-align:right;padding:8px 10px;border-bottom:2px solid #1b1a17">Share</th></tr></thead><tbody>' +
          r.rows.map(function (x) { return '<tr><td style="padding:8px 10px;border-bottom:1px solid #e2dccf">' + (x[3] ? "<strong>" + x[0] + "</strong> (won)" : x[0]) + '</td><td style="text-align:right;padding:8px 10px;border-bottom:1px solid #e2dccf">' + fmt(x[1]) + '</td><td style="text-align:right;padding:8px 10px;border-bottom:1px solid #e2dccf">' + x[2] + "%</td></tr>"; }).join("") +
          "</tbody></table><p>" + r.note + "</p></details>";
      }).join("");
      await api.addSection("text", {
        title: "Every race",
        background: WHITE,
        html: "<p>Open a race to see every candidate. Looking for one name? Use your browser's Find (Ctrl+F or ⌘F).</p>" + allRaces +
          "<p><em>[Add the remaining races on your ballot in the same way.]</em></p>",
      });

      await api.addSection("text", {
        title: "What happens next",
        background: PAPER,
        html:
          "<p><strong>Counting:</strong> mail ballots postmarked by Election Day count if they arrive by [date]. Voters whose ballots have a problem can fix them until [date] at [link].</p>" +
          "<p><strong>Recounts:</strong> a candidate can ask for a recount if the margin is under [0.5%]. No race is that close [today].</p>" +
          "<p><strong>Taking office:</strong> winners are sworn in on [date].</p>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of a small town's main street at dusk, with a domed courthouse (placeholder)", caption: "[City] on election night.", kicker: "Results are unofficial until [certification date]. We will update this page as counting continues." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>Results come from the [County] election office's unofficial results page, last checked at [time, date]. Turnout is ballots cast divided by registered voters on the county's list. Shares are of all valid votes in each race; in the school board race, of all ballots.</p>" +
          "<p>[Publication] reports a winner only when the counted votes leave no way for the result to change, or when the losing candidate concedes. We do not publish forecasts or projections.</p>" +
          "<p>Questions or corrections: [email].</p>",
      });
      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>[County] election office, unofficial results, [link], [time, date]</li>" +
          "<li>[County] election office, certified results of the [2022] city election</li>" +
          "<li>[County] voter registration totals as of [date]</li></ul>" +
          "<p><em>This template ships with fictional sample results and placeholder candidates. Replace every name and number before publishing.</em></p>",
      });
    },
  });
})();
