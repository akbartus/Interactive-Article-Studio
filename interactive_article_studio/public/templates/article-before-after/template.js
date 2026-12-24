/* templates/article-before-after/template.js — "Before / after".
 *
 * A text- and image-led transformation article built on the scroll-animation
 * library (ias-animate.js): four before/after sliders (a street redesign, a
 * restored warehouse, a river clean-up, a car park turned square) with short
 * explanatory text between them, a stats block of the change and a closing
 * quote. Motion style "calm".
 *
 * Story (fictional, plausible): ten years of renewal in [Town]. Image pairs in
 * img/ are generated placeholders with matching compositions (same seed, only
 * the before/after state differs in the prompt). Plain JavaScript, classic script.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var PAPER = "#f4f1ea";
  var GREEN = "#e6ede3";

  // ── 2D: the short version (templates/simple2d.js) ───────────────────────────────────────────
  // keep = the sections that carry the story, as indices of the sections build() made (in order);
  // an array [i, j] merges j into i (j's title becomes a sub-heading; optional {i:[…], title}).
  // The title card and closing pictures are named slots (hero, closing: 2D-PICTURES.json); the studio marks them "Replace this picture". In AI drafts and story
  // sheets the kept sections keep their drafted words.
  async function trim2d(api, ctx, keep, hints) {
    if (!window.IAS || !IAS.simple2d) return;
    var S = IAS.simple2d(api, ctx, "article-before-after"), old = S.old, out = [];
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
    id: "article-before-after",
    title: "Before / after",
    category: "Article",
    description: "Show a transformation: four before/after sliders with short text between them, the change in numbers and a closing quote.",
    storyboard: "storyboard.svg",
    estMinutes: 10,
    landing: "publish",

    /* ── 2D version: the short article (2D-only template; build() makes the full one) ──────────
     *  title card · intro · four before/after sliders (each with its own caption text) · closing ·
     *  "About this piece". Dropped: the three short texts between the sliders, the numbers and the quote.
     */
    build2d: async function (api, ctx) {
      // 13 → 8: the four before/after sliders stay; the short texts between them and the quote go
      await trim2d(api, ctx, [0, 1, 2, 4, 6, 8, 11, 12], ["A photo of the place today.", "A last photo of the place, today."]);
    },

    build: async function (api) {
      var img = function (f) { return api.url("img/" + f); };
      api.setProjectName("[Town], ten years later");
      api.setGrid(false);
      await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "[Publication] · Cities",
        title: "How [Town] remade its centre",
        dek: "A four-lane road, a derelict warehouse, a dead river and a car park. Drag the sliders to see what they became.",
        byline: "By [Your name] · [Date]",
        background: PAPER,
      });

      await api.addSection("text", {
        title: "A town that changed its mind",
        background: PAPER,
        html:
          "<p>In 2015, [Town]'s centre was something people drove through. Shops were closing, the river smelled in summer, and the old [Name] warehouse had been empty for 20 years.</p>" +
          "<p>A decade and [€48 million] later, the same streets are among the busiest in the region — on foot. We went back to four places, stood where the old photographs were taken, and <mark>compared them frame by frame</mark>.</p>",
      });

      // 1. Street
      await api.addBeforeAfter({
        title: "1 · [High Street]: from four lanes to one",
        html: "<p>The road carried 22,000 cars a day. Two lanes became a protected bike path and a pavement twice as wide; rain gardens now catch storm water that used to flood the junction.</p>",
        background: "#ffffff",
        before: { src: img("street-before.jpg"), label: "2015", alt: "Four-lane street full of traffic (placeholder illustration)" },
        after: { src: img("street-after.jpg"), label: "2025", alt: "Same street with one lane, bike path and trees (placeholder illustration)" },
        start: 50,
        caption: "Same viewpoint, ten years apart. Car traffic fell by 41%; footfall rose by 63%.",
      });

      await api.addSection("text", {
        background: PAPER,
        height: 50,
        html: "<p>Shop owners fought the plan at first. Most of them now say the quieter street is <strong>better for business</strong>: people stay longer when they are not shouting over engines.</p>",
      });

      // 2. Building
      await api.addBeforeAfter({
        title: "2 · The [Name] warehouse",
        html: "<p>Built in 1898 for grain, empty since 1995. A cooperative bought it for [€1] on condition that it was restored within five years.</p>",
        background: "#ffffff",
        before: { src: img("building-before.jpg"), label: "2016", alt: "Derelict brick warehouse with boarded windows (placeholder illustration)" },
        after: { src: img("building-after.jpg"), label: "2023", alt: "Restored warehouse with a cafe terrace (placeholder illustration)" },
        start: 50,
        caption: "312 windows were rebuilt by hand. Inside: 40 studios, a bakery and a library branch.",
      });

      await api.addSection("text", {
        background: PAPER,
        height: 50,
        html: "<p>The restoration kept the original brick and iron, which cut the building's carbon footprint to a fraction of a new build. It took seven years instead of five; the town extended the deadline twice.</p>",
      });

      // 3. River
      await api.addBeforeAfter({
        title: "3 · The [River]",
        html: "<p>For decades, the river was a concrete drain with an overflow pipe. Engineers removed 1.2 km of channel walls and let the banks grow back.</p>",
        background: "#ffffff",
        before: { src: img("river-before.jpg"), label: "2015", alt: "Polluted river in a concrete channel (placeholder illustration)" },
        after: { src: img("river-after.jpg"), label: "2025", alt: "Clear river with green banks and people by the water (placeholder illustration)" },
        start: 50,
        caption: "Since 2022 the water has met bathing standards on every summer test.",
      });

      await api.addSection("text", {
        background: PAPER,
        height: 50,
        html: "<p>A new storm-water tank under the [Park] stops sewage overflowing into the river after heavy rain. Kingfishers came back in 2021, and the town opened its first official river swimming spot in 2024.</p>",
      });

      // 4. Square
      await api.addBeforeAfter({
        title: "4 · [Market Square]",
        html: "<p>The last change was the hardest: 180 parking spaces in the town's oldest square. They moved to a new garage 300 m away.</p>",
        background: "#ffffff",
        before: { src: img("square-before.jpg"), label: "2017", alt: "Town square used as a car park (placeholder illustration)" },
        after: { src: img("square-after.jpg"), label: "2024", alt: "The same square as a paved plaza with trees and a fountain (placeholder illustration)" },
        start: 50,
        caption: "The square now hosts a market twice a week and 60 events a year.",
      });

      // Stats of the change
      await api.addStats({
        title: "The change in numbers",
        html: "<p>[Town] centre, 2015 compared with 2025. Along the way, 1,200 street trees were planted.</p>",
        background: GREEN,
        items: [
          { value: -41, suffix: "%", label: "car traffic on [High Street]" },
          { value: 63, suffix: "%", label: "more people on foot" },
          { value: 92, suffix: "%", label: "of shop units occupied (from 71%)", display: "ring" },
        ],
      });

      // Closing quote
      await api.addQuote({
        background: "#e3eadf",
        quote: "Nobody voted for a square. They voted against losing their parking. Now you couldn't pay them to bring the cars back.",
        attribution: "[Name]",
        role: "Mayor of [Town], 2014–2026",
      });

      await api.addSection("text", {
        title: "About this piece",
        background: PAPER,
        height: 60,
        html:
          "<p>Traffic and footfall: [Town] council counts, 2015 and 2025. Water quality: [Agency] bathing-water tests. Costs include [EU / national] grants.</p>" +
          "<p><em>All images are placeholder illustrations; replace each pair with photographs taken from the same spot. Keep the framing identical so the slider lines up.</em></p>",
      });
    },
  });
})();
