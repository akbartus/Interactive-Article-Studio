/* templates/civic-ballot-measure/template.js — "Ballot measure explained" (Civic).
 *
 * A 2D-first voter guide to one local ballot measure: what a yes and a no vote do, what it costs a
 * typical household, where the money would go, who supports and opposes it, the dates up to
 * Election Day and how to vote. Neutral by design: both sides get the same space and form.
 * No 3D scene (the 2D version's export loads no 3D code).
 *
 * Structure
 *   title card (picture below the headline)
 *   "What's on the ballot"       text: the ballot language (placeholder) + plain-words summary
 *   "A yes vote means" / "A no vote means"   two text sections of the same length
 *   "What it would cost you"     counter style "change": yearly tax bill on a median home, now → if it passes
 *   "Raised vs needed"           counter style "versus": bond total vs the district's repair list
 *   "Where the money would go"   chartSteps bar: five project groups → the biggest → the smallest
 *   "Who supports it" / "Who opposes it"   text (placeholders, campaign-finance line)
 *   "Key dates"                  timeline: registration deadline → mail ballots → early voting → Election Day → certified
 *   "How to vote"                text: checklist
 *   closing picture, "How we reported this", "Sources"
 *
 * SAMPLE DATA (fictional, internally consistent): a $48 million school-building bond over 20 years.
 *   Repair list $61M. Median home $245,000 → about $86 more a year; district part of the tax bill
 *   $1,410 → $1,496 (+6.1%). Projects $M: roofs & heating 18, classrooms 13, safety & security 9,
 *   accessibility 5, contingency 3 = 48.
 * Never invent real people: supporters, opponents and officials are [placeholders].
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  var USES = [["Roofs, heating & cooling", 18], ["Classrooms & labs", 13], ["Safety & security", 9], ["Accessibility", 5], ["Contingency", 3]];
  var SAMPLE = "Sample figures: replace with the measure's own numbers.";

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "civic-ballot-measure"), old = S.old, out = [];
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
    id: "civic-ballot-measure",
    title: "Ballot measure explained",
    category: "Civic",
    inspiredBy: "Newsroom voter guides",
    description: "A neutral voter guide to one measure: what a yes and a no vote do, the cost per household, where the money goes, who is for and against, key dates and how to vote.",
    storyboard: "storyboard.svg",
    estMinutes: 30,
    landing: "story",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · "What's on the ballot" · "What a yes or no vote means" · "What it would cost you" ·
     *  "Where the money would go" (chart) · "Who supports it, who opposes it" · "How to vote" · closing · "How we reported this" (+ sources).
     *  Dropped: "Raised vs needed" and the key-dates timeline.
     */
    build2d: async function (api, ctx) {
      // 14 → 9: yes/no in one section, supporters/opponents in one, how to vote, sources in one
      await trim2d(api, ctx, [0, 1, { i: [2, 3], title: "What a yes or no vote means" }, 4, 6, { i: [7, 8], title: "Who supports it, who opposes it" }, 10, 11, [12, 13]], ["A photo of what the measure is about, e.g. a school building.", "A photo of a polling place or ballot drop box."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      api.setProjectName("[Measure A] explained");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "[Publication] · Voter guide",
        title: "[Measure A]: what a yes or no vote would do",
        dek: "A $48 million bond to repair [District] school buildings. What it pays for, what it would cost you, and how to vote by [Election Day].",
        byline: "By [Your name] · [Date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of a ballot dropped into a wooden ballot box beside a small town with a school (placeholder)" },
      });

      await api.addSection("text", {
        title: "What's on the ballot",
        background: WHITE,
        html:
          "<p>Voters in [District] will see this question on the [Election Day] ballot:</p>" +
          "<blockquote><p>[Paste the ballot language exactly as printed, including the measure's letter or number.]</p></blockquote>" +
          "<p><strong>In plain words:</strong> the district would borrow $48 million by selling bonds and repay them over 20 years from a new property tax. The money can only be spent on buildings, not salaries.</p>" +
          "<p>It needs [a simple majority / 55% / two-thirds] of votes to pass.</p>",
      });

      await api.addSection("text", {
        title: "A yes vote means",
        background: PAPER,
        html: "<p>The district can borrow up to $48 million for the projects listed below. Property owners pay a new tax of about [rate] per $100 of assessed value until [year]. An oversight committee of residents reviews the spending each year.</p>",
      });
      await api.addSection("text", {
        title: "A no vote means",
        background: PAPER,
        html: "<p>No new tax and no bond. Repairs continue from the district's yearly maintenance budget of about $[2.1] million. The school board could put the same or a smaller measure on a later ballot, at the earliest in [month, year].</p>",
      });

      if (B && B.add) B.add("counter", {
        style: "change",
        items: [{ value: 1496, from: 1410, prefix: "$", locale: "en-US", fromLabel: "Now", toLabel: "If it passes", label: "school-district part of the yearly tax bill on a median home ($245,000)" }],
        source: "[County assessor]; [District] bond documents. " + SAMPLE,
      }, { title: "What it would cost you", background: WHITE, content: "<p>About $86 more a year, or $7 a month, for a home at the county's median value. Owners of homes worth more pay more; renters pay nothing directly.</p>" });

      if (B && B.add) B.add("counter", {
        style: "versus",
        items: [{ value: 48, compare: 61, prefix: "$", suffix: "M", toLabel: "The bond would raise", compareLabel: "The district's repair list", label: "for school buildings" }],
        source: "[District] facilities assessment, [year]. " + SAMPLE,
      }, { title: "Raised vs needed", background: WHITE, content: "<p>The bond covers most, not all, of the repairs the district says it needs.</p>" });

      if (B && B.add) B.add("chartSteps", {
        type: "bar",
        options: { prefix: "$", suffix: "M", source: "Source: [District] project list for [Measure A]. " + SAMPLE },
        steps: [
          { title: "How the $48 million would be spent", data: USES, highlight: [], text: "<p>The ballot measure lists five groups of projects.</p>" },
          { title: "How the $48 million would be spent", data: USES, highlight: "Roofs, heating & cooling", text: "<p>The largest share fixes <strong>roofs and heating</strong> at [number] schools, some built in the [1960s].</p>" },
          { title: "How the $48 million would be spent", data: USES, highlight: "Contingency", text: "<p>$3 million is held back for <strong>cost overruns</strong>. If it is not needed, it goes to [use].</p>" },
        ],
      }, { title: "Where the money would go", background: PAPER });

      await api.addSection("text", {
        title: "Who supports it",
        background: WHITE,
        html: "<p>[Committee or group name] campaigns for a yes vote. Its main argument: [one sentence in the supporters' own terms]. Endorsements include [organizations].</p>" +
          "<p>The committee had raised $[amount] by [date], according to [state campaign-finance agency].</p>",
      });
      await api.addSection("text", {
        title: "Who opposes it",
        background: WHITE,
        html: "<p>[Committee or group name] campaigns for a no vote. Its main argument: [one sentence in the opponents' own terms]. [Organizations] also oppose it.</p>" +
          "<p>The committee had raised $[amount] by [date], according to [state campaign-finance agency].</p>",
      });

      if (B && B.add) B.add("timeline", {
        events: [
          { when: "[Oct 14]", title: "Registration deadline", text: "Last day to register or update your address at [state website]." },
          { when: "[Oct 17]", title: "Mail ballots go out", text: "Request one by [date] if you are not on the mail list." },
          { when: "[Oct 21]", title: "Early voting begins", text: "At [locations], [hours]." },
          { when: "[Nov 4]", title: "Election Day", text: "Polls are open [7 a.m. to 8 p.m.]. Mail ballots must be [postmarked / received] by [time]." },
          { when: "[Nov 25]", title: "Results certified", text: "Results on election night are unofficial until the county certifies them." },
        ],
      }, { title: "Key dates", background: PAPER });

      await api.addSection("text", {
        title: "How to vote",
        background: WHITE,
        html:
          "<ul>" +
          "<li><strong>Check that you are registered</strong> at [state website]. It takes two minutes.</li>" +
          "<li><strong>Find your polling place</strong> at [county website] or call [phone].</li>" +
          "<li><strong>Bring</strong> [ID rules in your state, in plain words].</li>" +
          "<li><strong>Need help?</strong> Every polling place has accessible voting machines. Ask a poll worker, or call [phone].</li>" +
          "</ul>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of voting booths at a polling place with a short line of voters (placeholder)", caption: "A polling place in [District].", kicker: "Whatever you decide, the deadline is [Election Day]." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>We read the full ballot measure, the district's facilities assessment and the bond documents, and asked the [county assessor] to calculate the cost for a home at the county's median value. We asked both campaigns the same questions and gave each the same space.</p>" +
          "<p>[Publication] does not endorse candidates or ballot measures in news coverage. Questions: [email].</p>",
      });
      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>[County elections office], official ballot text, [link]</li>" +
          "<li>[District], facilities assessment, [year], [link]</li>" +
          "<li>[County assessor], tax estimate for a median-value home</li>" +
          "<li>[State campaign-finance agency], committee reports as of [date]</li></ul>" +
          "<p><em>This template ships with fictional sample figures. Replace every number before publishing.</em></p>",
      });
    },
  });
})();
