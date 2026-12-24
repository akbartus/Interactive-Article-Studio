/* templates/article-longform/template.js — "Longform feature".
 *
 * A text-led magazine feature built on the scroll-animation library
 * (ias-animate.js): title card, full-bleed opening image with a slow zoom,
 * drop-cap intro, chapter cards with a colour shift between chapters,
 * highlight sweeps on key phrases, pull quotes, a sticky split (pinned image,
 * scrolling text steps that swap the picture) and an end note.
 *
 * No 3D. Images in img/ are generated placeholder illustrations (see ASSETS.md).
 * Plain JavaScript, classic script; uses only the template api.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // Full-bleed picture: wider than the 800 px text column, 16 px gutter on phones.
  var BLEED = "width:min(1200px,calc(100vw - 32px));margin-left:calc(50% - min(600px,50vw - 16px));margin-right:0";
  var CAP = "font-size:max(14px,.8em);line-height:1.45;opacity:.85;margin-top:-14px";
  // Drop cap: brand heading font + accent when a brand kit is active.
  var DROP = "float:left;font-size:4.3em;line-height:.8;margin:.04em .1em 0 0;font-family:var(--ias-brand-font-heading,inherit);color:var(--ias-brand-accent,#d6452f);font-weight:700";

  function figure(api, file, alt, caption, anim, dir) {
    return (
      '<p data-anim="' + anim + '"' + (dir ? ' data-anim-dir="' + dir + '"' : "") + ' style="' + BLEED + '">' +
      '<img src="' + api.url("img/" + file) + '" alt="' + api.esc(alt) + '"></p>' +
      (caption ? '<p data-anim="fade-up" data-anim-intensity="subtle" style="' + CAP + '">' + caption + "</p>" : "")
    );
  }
  function inline(api, file, alt, caption) {
    return (
      '<p data-anim="reveal-wipe" data-anim-dir="right"><img src="' + api.url("img/" + file) + '" alt="' + api.esc(alt) + '"></p>' +
      (caption ? '<p data-anim="fade-up" data-anim-intensity="subtle" style="' + CAP + '">' + caption + "</p>" : "")
    );
  }

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "article-longform"), old = S.old, out = [];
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
    id: "article-longform",
    title: "Longform feature",
    category: "Article",
    description: "A magazine-style feature: chapter cards, a drop-cap opening, pull quotes, a pinned picture with scrolling text and a quiet colour shift between chapters.",
    thumbnail: "templates/article-longform/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 20,
    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · opening text · "A timetable written by the river" · quote · "One crossing" (sticky
     *  pictures) · "Faster, safer, somewhere else" · closing · "About this story". Dropped: the two
     *  chapter cards, the second quote and "After the last light".
     */
    build2d: async function (api, ctx) {
      // 12 → 8: drops the two chapter cards, the second quote and "After the last light"
      await trim2d(api, ctx, [0, 1, 3, 4, 5, 7, 10, 11], ["A photo of the place or person the story is about.", "A quiet last photo that ends the story."]);
    },

    build: async function (api) {
      api.setProjectName("The last crossing");
      api.setGrid(false);
      await api.setMotionStyle("documentary");

      api.log("Writing the title card");
      await api.setTitleCard({
        kicker: "[Section] · Longform",
        title: "The last crossing",
        dek: "For 140 years a small ferry has carried [Elmholt] across the [River Wend]. Next spring a bridge opens downstream — and a village is deciding what it will lose.",
        byline: "By [Writer name] · Illustrations: [Artist name] · [12 March 2026]",
        background: "#efe9df",
      });

      api.log("Opening");
      await api.addSection("text", {
        title: "",
        html:
          figure(api, "hero.jpg", "A small car ferry crossing a misty river at dawn", "The 6:10 crossing leaves [Elmholt] in the half-light. [Caption: who, where, when.]", "slow-zoom", "center") +
          '<p data-anim="fade-up"><span style="' + DROP + '">T</span>he ferry does not have a name painted on its hull any more. Everyone in [Elmholt] simply calls it <em>the boat</em>, the way you might call the church <em>the church</em>: there has only ever been one, and it has always been there.</p>' +
          "<p>It runs from ten past six in the morning until the last light, 280 metres from the stone ramp below the village to the gravel landing on the far bank. Eleven minutes, give or take the current. It takes six cars, a tractor if nobody minds waiting, and as many bicycles as the deckhand will allow.</p>" +
          "<p>Next spring, a four-lane road bridge opens nine kilometres downstream. The regional council has said the subsidy that keeps the ferry running will end the same week. Nobody here argues that the bridge is a bad idea. <mark>What they argue about is what a village is for when nobody needs to pass through it.</mark></p>",
        background: "#faf7f1",
        height: 120,
      });

      api.log("Chapter one");
      await api.addChapter({
        number: 1,
        title: "The crossing",
        subtitle: "Eleven minutes, six cars, one pilot",
        background: "#dde6e2", // sage: the page colour shifts here
        anim: "color-shift",
      });

      await api.addSection("text", {
        title: "A timetable written by the river",
        html:
          "<p>[Anna Brandt] has piloted the ferry since 1998. Before her it was her uncle, and before him a man the older villagers still describe only by his habit of whistling through the fog. The job, she says, is mostly reading water: where the sandbars have moved after a flood, how the wind pushes the empty deck on the return leg.</p>" +
          inline(api, "deck.jpg", "Cars and bicycles on the open deck of a river ferry", "On a weekday morning the deck fills with commuters, a milk lorry and the school run. [Caption.]") +
          "<p>On a normal weekday she makes 38 crossings. In summer it is closer to 50, when cyclists on the long-distance river route queue on the ramp with their panniers. <mark>About 1,100 people use the ferry on an average day</mark> — more than live in [Elmholt] itself.</p>" +
          "<p>The ferry is not fast. It is not even, by the council's own figures, cheap: each crossing costs about €19 to run and earns €6 in fares. But it is the reason the bakery opens at five, the reason the pub has a terrace facing the water, the reason the bus from the far bank stops where it does.</p>",
        background: "#f3efe7",
        height: 110,
      });

      await api.addQuote({
        quote: "People think I drive a boat. I don't. I keep a door open between two halves of the same place.",
        attribution: "[Anna Brandt]",
        role: "Ferry pilot since 1998",
        background: "#f3efe7",
        anim: { preset: "pull-quote", intensity: "subtle" }, // quiet: the quote text is read, not performed
      });

      api.log("Sticky split: one crossing");
      await api.addStickySplit({
        title: "One crossing, bank to bank",
        html: "<p>Scroll to ride the 6:10 from [Elmholt] to the far landing.</p>",
        media: { src: api.url("img/wheelhouse.jpg"), alt: "The ferry wheelhouse with a wooden wheel and a window over the river" },
        side: "left",
        background: "#f3efe7",
        steps: [
          "<p><strong>6:02</strong> — The diesel is warm. [Anna Brandt] checks the cable tension and the river gauge: 1.84 metres, falling. The first car is already waiting on the ramp.</p>",
          { html: "<p><strong>6:10</strong> — Ramp up. Six cars, two bicycles, a van delivering bread to the far bank. The deckhand collects fares in a leather bag older than he is.</p>", src: api.url("img/deck.jpg"), alt: "The ferry deck loaded with cars" },
          "<p><strong>6:14</strong> — Mid-river, where the current is strongest, the ferry crabs sideways against the flow. This is the minute pilots train for years to get right.</p>",
          { html: "<p><strong>6:21</strong> — The far landing. Behind them, the village lights are going off one by one as the day starts. <mark>She will make this trip 37 more times today.</mark></p>", src: api.url("img/village.jpg"), alt: "The riverside village seen from the water" },
        ],
      });

      api.log("Chapter two");
      await api.addChapter({
        number: 2,
        title: "The bridge",
        subtitle: "Nine kilometres downstream, a quicker way across",
        background: "#eadccb", // sand: and shifts again for chapter two
        anim: "color-shift",
      });

      await api.addSection("text", {
        title: "Faster, safer, somewhere else",
        html:
          figure(api, "bridge.jpg", "A new road bridge under construction across a wide river", "The new bridge at [Haldor] will carry an estimated 14,000 vehicles a day. [Caption.]", "reveal-wipe", "right") +
          "<p>The case for the bridge was made after the floods of [2021], when the ferry was out of service for 23 days and the nearest crossing meant a 54-kilometre detour. An ambulance took 71 minutes to reach a farm on the far bank. The report that followed used the phrase <em>unacceptable single point of failure</em> four times.</p>" +
          inline(api, "flood.jpg", "Flooded meadows beside a river under breaking clouds", "Flooded meadows below [Elmholt] in [February 2021]. [Caption.]") +
          "<p>Nobody in [Elmholt] disputes that. But the bridge also moves the centre of gravity. The bus route will follow the new road. The cyclists will follow the bus. <mark>A village that has always been on the way to somewhere is about to become the end of a road.</mark></p>",
        background: "#f6f1e8",
        height: 120,
      });

      await api.addQuote({
        quote: "We asked for a safer crossing. We didn't ask to be bypassed.",
        attribution: "[Jonas Feld]",
        role: "Owner of the [Elmholt] bakery",
        background: "#f6f1e8",
        anim: { preset: "pull-quote", intensity: "subtle" },
      });

      api.log("Closing");
      await api.addSection("text", {
        title: "After the last light",
        html:
          "<p>A residents' group has proposed running the ferry themselves on summer weekends, as a heritage service for walkers and cyclists. The council has agreed to talk. [Anna Brandt] has agreed to train two volunteers, though she says it takes a year to learn the river and ten to stop being surprised by it.</p>" +
          "<p>On the evening I left, she made the last crossing of the day with an empty deck. Halfway over she cut the engine for a moment and let the current turn the boat, the way she does, she said, when nobody is watching. <mark>Then she started it again, and brought it home.</mark></p>",
        background: "#faf7f1",
        height: 120,
      });

      // Closing: the last full-width picture and one short line (ias-design.js)
      api.setClosing({
        media: api.url("img/night.jpg"),
        alt: "Village lights reflected on a dark river at night, the ferry moored",
        caption: "The ferry moored for the night at the [Elmholt] landing. [Caption.]",
        kicker: "Tomorrow the 6:10 leaves again. For now.",
      });

      await api.addSection("text", {
        title: "About this story",
        html:
          '<p style="font-size:1em">Reporting for this story took place over [three visits] between [October] and [February]. Figures on passenger numbers and running costs come from the [regional transport authority]; flood dates from the [river management agency]. Some names have been changed at the request of the people involved. [Add your own notes on sources and methods.]</p>' +
          '<p style="font-size:1em"><em>Illustrations in this template are generated placeholders — replace them with your own photographs or artwork.</em></p>' +
          '<p style="font-size:1em">[Writer name] is a [staff writer] at [Publication]. Contact: [email or handle].</p>',
        background: "#efe9df",
        height: 60,
        anim: { preset: "fade-up", intensity: "subtle" },
      });
    },
  });
})();
