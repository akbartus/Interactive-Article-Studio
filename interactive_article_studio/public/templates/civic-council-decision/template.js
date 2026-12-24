/* templates/civic-council-decision/template.js — "Council / school board decision" (Civic).
 *
 * A 2D-first story about one local government decision: what was decided, how each member voted,
 * what changes for residents and when, the arguments on both sides, what happens next and how to
 * take part. Works for a city council, county board or school board. No 3D scene.
 *
 * Structure
 *   title card · "What was decided" text · svgSteps "The vote" (seven seats, yes/no, three steps) ·
 *   "Roll call" text (table — the record) · counter "change" (the monthly fee, before → after) ·
 *   "What changes for you" text · timeline "When it takes effect" · "Why they decided" text +
 *   quote [Name] · "What's next" + "How to take part" · closing · "How we reported this" · "Sources"
 *
 * SAMPLE (fictional): the council votes 5–2 for a new trash and recycling contract; the residential
 * fee goes from $18.50 to $21.75 a month (+17.6%), weekly curbside recycling starts [March 1].
 * Members are [Member A]…[Member G] placeholders — never invent real names or quotes.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f5f3ee";
  var WHITE = "#ffffff";
  // [label, vote] — the seat order on the dais, left to right
  var SEATS = [["[Member A]", "yes"], ["[Member B]", "yes"], ["[Member C]", "no"], ["[Mayor]", "yes"], ["[Member D]", "yes"], ["[Member E]", "no"], ["[Member F]", "yes"]];

  function voteSVG() {
    var cx = 500, cy = 560, r = 380, out = "";
    SEATS.forEach(function (s, i) {
      var a = Math.PI * (0.92 - (0.84 * i) / (SEATS.length - 1));
      var x = Math.round(cx + r * Math.cos(a)), y = Math.round(cy - r * Math.sin(a) * 0.95);
      var yes = s[1] === "yes";
      out += '<g id="seat' + i + '" class="' + s[1] + '">' +
        '<circle cx="' + x + '" cy="' + y + '" r="46" fill="' + (yes ? "#1b1a17" : "#ffffff") + '" stroke="#1b1a17" stroke-width="4"/>' +
        '<text x="' + x + '" y="' + (y + 82) + '" text-anchor="middle" font-size="22" fill="#4a453e" font-family="Helvetica, Arial, sans-serif">' + s[0] + "</text></g>" +
        '<text id="vote' + i + '" x="' + x + '" y="' + (y + 9) + '" text-anchor="middle" font-size="26" font-weight="700" fill="' + (yes ? "#ffffff" : "#1b1a17") + '" font-family="Helvetica, Arial, sans-serif">' + (yes ? "Yes" : "No") + "</text>";
    });
    out += '<path id="dais" d="M170 640 Q500 470 830 640" stroke="#c9bfae" stroke-width="18" fill="none" stroke-linecap="round"/>';
    out += '<text id="tally" x="500" y="610" text-anchor="middle" font-size="64" font-weight="700" fill="#1b1a17" font-family="Georgia, serif">5–2</text>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">' + out + "</svg>";
  }

  // the same seats as a list for phones (svgPortrait: same ids)
  function voteSVGPortrait() {
    var out = '<text id="tally" x="200" y="70" text-anchor="middle" font-size="60" font-weight="700" fill="#1b1a17" font-family="Georgia, serif">5–2</text>' +
      '<path id="dais" d="M40 100 H360" stroke="#c9bfae" stroke-width="10" stroke-linecap="round"/>';
    SEATS.forEach(function (s, i) {
      var y = 160 + i * 92, yes = s[1] === "yes";
      out += '<g id="seat' + i + '" class="' + s[1] + '">' +
        '<circle cx="74" cy="' + y + '" r="36" fill="' + (yes ? "#1b1a17" : "#ffffff") + '" stroke="#1b1a17" stroke-width="4"/>' +
        '<text x="130" y="' + (y + 11) + '" font-size="32" fill="#1b1a17" font-family="Helvetica, Arial, sans-serif">' + s[0] + "</text></g>" +
        '<text id="vote' + i + '" x="74" y="' + (y + 9) + '" text-anchor="middle" font-size="24" font-weight="700" fill="' + (yes ? "#ffffff" : "#1b1a17") + '" font-family="Helvetica, Arial, sans-serif">' + (yes ? "Yes" : "No") + "</text>";
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800">' + out + "</svg>";
  }
  function ids(v) { var a = []; SEATS.forEach(function (s, i) { if (!v || s[1] === v) a.push("seat" + i); }); return a; }

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "civic-council-decision"), old = S.old, out = [];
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
    id: "civic-council-decision",
    title: "Council or school board decision",
    category: "Civic",
    inspiredBy: "Local accountability reporting",
    description: "One decision, explained: what was decided, how each member voted, what changes for residents and when, both sides' reasons, what's next and how to take part.",
    storyboard: "storyboard.svg",
    estMinutes: 25,
    landing: "story",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · "What was decided" · "The vote" (drawing) · "What it costs" · "What changes for you" ·
     *  "Why they decided" · "What happens next, and how to take part" · closing · "How we reported this"
     *  (+ sources). Dropped: the roll-call table (the drawing shows the vote), the timeline, the quote.
     */
    build2d: async function (api, ctx) {
      // 14 → 9: the vote, the cost, what changes, why; next steps and how to take part in one
      await trim2d(api, ctx, [0, 1, 2, 4, 5, 7, { i: [9, 10], title: "What happens next, and how to take part" }, 11, [12, 13]], ["A photo from the council meeting.", "A photo of what the decision changes."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      var B = api.blocks2d;
      api.setProjectName("[Council] decision");
      if (api.setMotionStyle) await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "[Publication] · Local government",
        title: "[Council] votes 5–2 for a new trash and recycling contract",
        dek: "Weekly curbside recycling starts [March 1]. The monthly fee for a house goes up $3.25. What changes, and how to have your say next time.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
        mode: "below",
        media: { type: "image", src: img("hero.jpg"), alt: "Paper-cut illustration of a council dais with seven empty chairs, microphones and a gavel (placeholder)" },
      });

      await api.addSection("text", {
        title: "What was decided",
        background: WHITE,
        html:
          "<p>The [City] council voted 5–2 on [date] to sign a [seven]-year contract with [company] for trash and recycling pickup, starting [March 1].</p>" +
          "<p>Houses get a second cart for recycling, picked up every week. The monthly fee rises from $18.50 to $21.75. Apartment buildings with private haulers are not affected.</p>",
      });

      if (B && B.add) B.add("svgSteps", {
        svg: voteSVG(),
        svgPortrait: voteSVGPortrait(),
        alt: "The council's seven seats: five members voted yes and two voted no, 5–2",
        stepMode: "build",
        steps: [
          { show: ids().concat(ids().map(function (x) { return x.replace("seat", "vote"); }), ["dais", "tally"]), text: "<p>Seven members voted. The measure needed [four] votes to pass.</p>" },
          { highlight: ids("yes"), text: "<p><strong>Five voted yes</strong>: [Member A], [Member B], [Mayor], [Member D] and [Member F].</p>" },
          { highlight: ids("no"), text: "<p><strong>Two voted no</strong>: [Member C] and [Member E]. Both said [reason in a few words].</p>" },
        ],
        caption: "Seats as they sit on the dais. Source: [City] meeting minutes, [date].",
      }, { title: "The vote", background: PAPER });

      await api.addSection("text", {
        title: "Roll call",
        background: WHITE,
        html:
          '<table style="width:100%;border-collapse:collapse;margin:8px 0 12px;font-variant-numeric:tabular-nums"><thead><tr><th style="text-align:left;padding:8px 10px;border-bottom:2px solid #1b1a17">Member</th><th style="text-align:left;padding:8px 10px;border-bottom:2px solid #1b1a17">District</th><th style="text-align:left;padding:8px 10px;border-bottom:2px solid #1b1a17">Vote</th></tr></thead><tbody>' +
          SEATS.map(function (s, i) { return '<tr><td style="padding:8px 10px;border-bottom:1px solid #e2dccf">' + s[0] + '</td><td style="padding:8px 10px;border-bottom:1px solid #e2dccf">[' + (i === 3 ? "At large" : "Ward " + (i < 3 ? i + 1 : i)) + ']</td><td style="padding:8px 10px;border-bottom:1px solid #e2dccf">' + (s[1] === "yes" ? "<strong>Yes</strong>" : "No") + "</td></tr>"; }).join("") +
          "</tbody></table>",
      });

      if (B && B.add) B.add("counter", {
        style: "change",
        items: [{ value: 21.75, from: 18.5, prefix: "$", decimals: 2, fromLabel: "Now", toLabel: "From [March 1]", label: "monthly trash and recycling fee for a house" }],
        source: "[City] contract with [company], [date]. Sample figures: replace with your own.",
      }, { title: "What it costs", background: PAPER });

      await api.addSection("text", {
        title: "What changes for you",
        background: WHITE,
        html:
          "<p><strong>If you live in a house:</strong> a blue recycling cart arrives in [February]. Put it out every [weekday] with your trash. The new fee shows on your [utility bill] from [month].</p>" +
          "<p><strong>If you rent:</strong> your landlord may pass on the increase. [Tenant rule in your city, if any].</p>" +
          "<p><strong>If you have trouble paying:</strong> the [discount program] cuts the fee by [amount] for households under [income]. Apply at [link].</p>",
      });

      if (B && B.add) B.add("timeline", {
        events: [
          { when: "[Date]", title: "Council vote", text: "Approved 5–2." },
          { when: "[February]", title: "Carts delivered", text: "[Company] drops off recycling carts, street by street." },
          { when: "[March 1]", title: "New service starts", text: "Weekly recycling and the new fee begin." },
          { when: "[September]", title: "Six-month review", text: "City staff report back to the council on missed pickups and costs." },
        ],
      }, { title: "When it takes effect", background: PAPER });

      await api.addSection("text", {
        title: "Why they decided",
        background: WHITE,
        html:
          "<p><strong>For:</strong> supporters said [the main argument, for example that the old contract ended and recycling was required by state law by (year)].</p>" +
          "<p><strong>Against:</strong> [Member C] and [Member E] said [the main argument, for example that the fee rise was too steep, or that the city should have taken more bids].</p>" +
          "<p>[Number] residents spoke during public comment: [how many] for, [how many] against.</p>",
      });

      await api.addQuote({
        quote: "[A short quote from a member or a resident who spoke at the meeting, checked against the recording.]",
        attribution: "[Name]",
        role: "[Role]",
        background: PAPER,
      });

      await api.addSection("text", {
        title: "What's next",
        background: WHITE,
        html: "<p>The contract goes into effect unless [a petition or veto process, if your city has one]. The council's next meeting is on [date]. [Related decision still to come].</p>",
      });

      await api.addSection("text", {
        title: "How to take part",
        background: WHITE,
        html:
          "<ul>" +
          "<li><strong>Agendas</strong> are posted [72 hours] before each meeting at [link].</li>" +
          "<li><strong>Speak at a meeting:</strong> sign up [online / at the door] before [time]. Each speaker gets [3] minutes.</li>" +
          "<li><strong>Write to the council</strong> at [email]. Comments received by [deadline] are shared with members.</li>" +
          "<li><strong>Watch</strong> live or later at [link].</li>" +
          "</ul>",
      });

      api.setClosing({ media: img("closing.jpg"), alt: "Paper-cut illustration of a resident speaking at a public-comment lectern in front of a council dais (placeholder)", caption: "Public comment at a [City] council meeting.", kicker: "The next chance to speak is [date]." });

      await api.addSection("text", {
        title: "How we reported this",
        background: PAPER,
        html:
          "<p>[Reporter name] attended the [date] meeting and checked the vote against the official minutes and the video recording. We read the contract and the staff report, and asked every member who voted no to explain their vote.</p>" +
          "<p>Questions or corrections: [email].</p>",
      });
      await api.addSection("text", {
        title: "Sources",
        background: PAPER,
        html:
          "<ul><li>[City] council meeting minutes and video, [date], [link]</li>" +
          "<li>Contract between [City] and [company], [link]</li>" +
          "<li>Staff report to the council, [date]</li></ul>" +
          "<p><em>This template ships with a fictional sample decision. Replace every fact before publishing.</em></p>",
      });
    },
  });
})();
