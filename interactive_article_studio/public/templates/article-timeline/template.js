/* templates/article-timeline/template.js — "Timeline story".
 *
 * A text- and image-led history article built on the scroll-animation library
 * (ias-animate.js): a horizontal strip of dated event cards, chapter cards per
 * era, a sticky split whose image changes with each date, key-number stats and
 * a "what happens next" close. Motion style "documentary" (Ken Burns images,
 * text arriving line by line).
 *
 * Story (fictional, plausible): 130 years of the tram in [City] — horse trams,
 * electrification, closure, and the comeback. Images in img/ are generated
 * placeholders. Plain JavaScript, classic script; uses only the template api.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f3efe6";
  var SEPIA = "#ece3d2";


  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "article-timeline"), old = S.old, out = [];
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
    id: "article-timeline",
    title: "Timeline story",
    category: "Article",
    description: "A history told in dates: a sideways strip of event cards, chapter cards per era, a sticky image that changes with each year, key numbers and what comes next.",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    landing: "publish",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · intro · "How the line grew" (sticky timeline) · "The comeback" (sticky timeline) ·
     *  "Then and now" numbers · "What happens next" · closing. Dropped: the gallery strip (it repeated
     *  the timeline), the two chapter cards and the quote.
     */
    build2d: async function (api, ctx) {
      // 11 → 7: drops the "line at a glance" strip, the two chapter cards and the quote
      await trim2d(api, ctx, [0, 1, 4, 6, 7, 9, 10], ["An old photo of the subject, credited.", "A photo of the subject today."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      api.setProjectName("130 years of the [City] tram");
      api.setGrid(false);
      await api.setMotionStyle("documentary");

      await api.setTitleCard({
        kicker: "[Publication] · History",
        title: "Back on track: 130 years of the [City] tram",
        dek: "Built by horses, killed by the car, brought back by its riders. The life, death and second life of a city's favourite line.",
        byline: "By [Your name] · Archive research by [Name] · [Date]",
        background: PAPER,
      });

      await api.addSection("text", {
        title: "A line that refused to stay gone",
        background: PAPER,
        html:
          "<p>On a cold morning in March 1895, two horses pulled the first passenger car down [Main Street]. It carried 24 people and took 31 minutes to cross the city.</p>" +
          "<p>Today the same route takes 14 minutes, runs every five minutes and carries more people in a single morning than the horse line did in a year.</p>" +
          "<p>Between those two mornings, the tram was celebrated, neglected, <mark>paved over</mark> — and, half a century later, dug up again.</p>",
      });

      // Horizontal strip of dated event cards
      await api.addGallery({
        title: "The line at a glance",
        html: "<p>Seven dates that shaped the route. Scroll sideways through 130 years.</p>",
        background: SEPIA,
        items: [
          { src: img("1895.jpg"), caption: "1895 — Horse trams open on [Main Street]", alt: "Horse-drawn tram on a cobbled street (placeholder illustration)" },
          { src: img("1923.jpg"), caption: "1923 — Overhead wires: the line goes electric", alt: "Early electric streetcar on a busy street (placeholder illustration)" },
          { src: img("1958.jpg"), caption: "1958 — Last tram returns to the depot", alt: "Old trams parked in a brick depot (placeholder illustration)" },
          { src: img("1971.jpg"), caption: "1971 — Rails paved over for a four-lane road", alt: "Workers paving over tram rails (placeholder illustration)" },
          { src: img("2012.jpg"), caption: "2012 — Night works begin on the new line", alt: "Night construction of new tram track (placeholder illustration)" },
          { src: img("2019.jpg"), caption: "2019 — First low-floor tram carries passengers", alt: "Modern tram at a sunlit stop (placeholder illustration)" },
          { src: img("2025.jpg"), caption: "2025 — 80,000 riders on a weekday", alt: "Modern tram crossing a square at dusk (placeholder illustration)" },
        ],
      });

      // Era 1
      await api.addChapter({ number: 1, kicker: "Era one · 1895–1957", title: "The age of rails", subtitle: "Horses, then wires, then a network that reached every district.", background: "#e4dccb" });

      // Sticky split: the image changes with each date
      await api.addStickySplit({
        title: "How the line grew — and vanished",
        background: "#ffffff",
        media: { src: img("1895.jpg"), alt: "Horse-drawn tram, 1895 (placeholder illustration)" },
        side: "left",
        steps: [
          { html: "<h3>1895</h3><p>[Company] opens a 4.2 km horse tram between the station and the cathedral. A ticket costs one penny; the horses are changed every two hours.</p>" },
          { html: "<h3>1923</h3><p>After a decade of argument, the council strings overhead wires. Electric cars double the speed and the network grows to 38 km.</p>", src: img("1923.jpg"), alt: "Electric streetcar, 1923 (placeholder illustration)" },
          { html: "<h3>1958</h3><p>Buses are cheaper to buy and need no track. On 30 September the last tram rolls into the [Depot] depot, decorated with paper flowers.</p>", src: img("1958.jpg"), alt: "Tram depot, 1958 (placeholder illustration)" },
          { html: "<h3>1971</h3><p>The rails on [Main Street] disappear under asphalt to make room for four lanes of traffic. Some are still there, 30 cm below the road.</p>", src: img("1971.jpg"), alt: "Paving over the rails, 1971 (placeholder illustration)" },
        ],
      });

      // Era 2
      await api.addChapter({ number: 2, kicker: "Era two · 2008–today", title: "The comeback", subtitle: "Traffic jams, a referendum and the first new track in 60 years.", background: "#dce7e1" });

      await api.addStickySplit({
        background: "#ffffff",
        media: { src: img("2012.jpg"), alt: "Night track works, 2012 (placeholder illustration)" },
        side: "right",
        steps: [
          { html: "<h3>2008</h3><p>A citizens' petition collects 41,000 signatures. In the referendum that follows, <mark>62 percent vote to bring the tram back</mark>.</p>" },
          { html: "<h3>2012</h3><p>Works start at night to keep the shops open by day. Crews uncover the 1895 rails and keep one stretch as a memorial.</p>" },
          { html: "<h3>2019</h3><p>The first low-floor tram carries passengers on a grass track. Ridership beats the forecast within six months.</p>", src: img("2019.jpg"), alt: "Modern tram at a stop, 2019 (placeholder illustration)" },
          { html: "<h3>2025</h3><p>The line now runs 18 hours a day. On a weekday it carries 80,000 people — more than any bus route in [City] ever did.</p>", src: img("2025.jpg"), alt: "Tram at dusk, 2025 (placeholder illustration)" },
        ],
      });

      await api.addStats({
        title: "Then and now",
        background: SEPIA,
        // "By the numbers" style "change": the crossing time as before → after; the other two give
        // their period in the small label under the number (2D-BLOCKS.md, Changes 3)
        style: "change",
        source: "[City] archives; [City] Transport ridership data 2019–2025",
        items: [
          { value: 14, suffix: " min", from: 31, fromLabel: "1895, horse tram", toLabel: "2025", label: "to cross the city on the same route" },
          { value: 61, label: "years without a tram, from the last car to the depot to the first low-floor tram", toLabel: "1958–2019", sr: "61 years without a tram, from 1958 to 2019." },
          { value: 80000, label: "riders on a weekday, more than any bus route in [City] ever carried", toLabel: "2025", locale: "en-US" },
        ],
      });

      await api.addQuote({
        background: PAPER,
        quote: "My grandfather drove the last tram in 1958. I drove the first new one in 2019. He would have laughed at the grass between the rails.",
        attribution: "[Name]",
        role: "Tram driver, [City] Transport",
      });

      // What happens next
      await api.addSection("text", {
        title: "What happens next",
        background: "#ffffff",
        html:
          '<p data-anim="slow-zoom"><img src="' + img("next.jpg") + '" alt="Planned tram bridge across the river at dawn (placeholder illustration)"></p>' +
          "<p>A 6 km extension across the [River] to the eastern districts is due to open in <strong>[2029]</strong>, with a new bridge for trams, bikes and people on foot.</p>" +
          "<p>The council is also studying a second line along the old 1923 route. A decision is expected in <strong>[month, year]</strong>.</p>" +
          "<p><em>Sources: [City] archives, [Company] annual reports 1895–1958, [City] Transport ridership data 2019–2025. Images are placeholder illustrations; replace them with archive photographs.</em></p>",
      });
    },
  });
})();
