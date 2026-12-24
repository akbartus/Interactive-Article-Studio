/* templates/article-listicle/template.js — "Listicle".
 *
 * "[10] things …": numbered cards that slide in with count-up numbers, a
 * stats block, a quote and a summary checklist. Motion style "playful".
 *
 * No 3D. Images in img/ are generated placeholder illustrations (see ASSETS.md).
 * Plain JavaScript, classic script; uses only the template api.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  // Card look built from currentColor / brand variables so any brand kit reads well.
  var LIST = "list-style:none;margin:0;padding:0";
  var CARD = "position:relative;list-style:none;margin:0 0 22px;padding:20px 20px 18px clamp(64px,16vw,92px);border-radius:14px;border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.07);font-size:1.05em;line-height:1.55";
  var NUM = "position:absolute;left:clamp(14px,3vw,20px);top:14px;font-size:clamp(2em,6vw,2.6em);line-height:1;font-weight:800;font-family:var(--ias-brand-font-heading,inherit);color:var(--ias-brand-accent,#d6452f)";
  var IMG = "margin:-4px 0 30px";
  var CHECK = "list-style:none;margin:0 0 12px;padding-left:2em;text-indent:-2em;font-size:1.05em";
  var TICK = "display:inline-block;width:2em;text-indent:0;font-weight:800;color:var(--ias-brand-accent,#d6452f)";

  var ITEMS = [
    ["Start with one day a week", "Don't promise yourself five. Pick the day with the fewest meetings and the best forecast, and make it a habit before you make it a rule."],
    ["Ride the route on a Sunday first", "The fastest car route is rarely the best bike route. A slow test ride shows you the quiet streets, the bad junctions and where you can stop if you need to."],
    ["Lights are not optional — even in summer", "A steady front light and a flashing rear light cost less than a takeaway and make you visible in the half-light at 7 a.m. and in tunnels."],
    ["Buy the lock before the accessories", "A good D-lock is worth about 10% of the bike's value. Lock the frame and the back wheel to something fixed, in sight of a camera if you can."],
    ["Mudguards beat waterproof trousers", "Most of the water that soaks you comes from your own wheels. Full mudguards keep you dry on wet roads long after the rain has stopped."],
    ["Pack a 'just in case' bag at work", "A spare shirt, socks, deodorant and a towel in a drawer turn a sweaty or rainy ride from a crisis into a non-event."],
    ["Take the lane when it's safer", "Riding in the door zone of parked cars is the riskiest place to be. Where the road is narrow, ride confidently in the middle of the lane."],
    ["Learn one repair: the puncture", "Carry a spare inner tube, two tyre levers and a mini pump. Ten minutes of practice at home saves an hour at the roadside."],
    ["Check what your employer offers", "Many workplaces have showers, secure parking or a tax-free bike scheme. [Your company/city scheme here.]"],
    ["Count the wins, not the kilometres", "Track the money you save, the queues you skip and how you feel at 9 a.m. That's what keeps you riding in February."],
  ];

  function cards(from, to) {
    var out = '<ol style="' + LIST + '">';
    for (var i = from; i < to; i++) {
      var it = ITEMS[i];
      out +=
        '<li data-anim="slide-in" data-anim-dir="' + (i % 2 ? "right" : "left") + '" style="' + CARD + '">' +
        '<span class="ias-count" data-count="' + (i + 1) + '" style="' + NUM + '">' + (i + 1) + "</span>" +
        '<strong style="display:block;font-size:1.12em;margin-bottom:4px">' + it[0] + "</strong>" + it[1] + "</li>";
    }
    return out + "</ol>";
  }
  function pic(api, file, alt) {
    return '<p data-anim="reveal-wipe" data-anim-dir="up" style="' + IMG + '"><img src="' + api.url("img/" + file) + '" alt="' + api.esc(alt) + '"></p>';
  }

  IAS.templates.register({
    id: "article-listicle",
    title: "Listicle",
    category: "Article",
    description: "A numbered list article: cards slide in with counting numbers, a stats block, a quote and a summary checklist to finish.",
    thumbnail: "templates/article-listicle/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 10,
    build: async function (api) {
      api.setProjectName("10 things to know before you cycle to work");
      api.setGrid(false);
      await api.setMotionStyle("playful");

      await api.setTitleCard({
        kicker: "[Section] · How to",
        title: "[10] things I wish I'd known before cycling to work",
        dek: "No lycra required. A practical list for your first month of riding to the office — from someone who got most of it wrong.",
        byline: "By [Writer name] · [Date] · [6] min read",
        background: "#fff7e8",
      });

      await api.addSection("text", {
        title: "Why bother?",
        html:
          pic(api, "commute.jpg", "Cyclists riding in a protected bike lane on a tree-lined city street") +
          "<p>In [our city], the average commute is <mark>under 8 kilometres</mark> — about 25 minutes on a bike, often faster than the bus at rush hour. Yet most people who try riding to work give up within a month, usually for reasons that have nothing to do with fitness.</p>" +
          "<p>Here is what I learned the hard way, so you don't have to.</p>",
        background: "#fffdf8",
        height: 100,
      });

      api.log("Items 1–4");
      await api.addSection("text", {
        title: "Before your first ride",
        html: cards(0, 4) + pic(api, "gear.jpg", "Helmet, bike lights, a D-lock and a folded rain jacket on a wooden table"),
        background: "#fffdf8",
        height: 140,
      });

      await api.addStats({
        title: "The numbers that kept me going",
        html: "<p>After [six months] of riding three days a week. [Replace with your own figures.]</p>",
        background: "#e2eeee",
        items: [
          { value: 412, prefix: "€", label: "saved on fares and parking" },
          { value: 86, suffix: "%", label: "of rides faster than the bus", display: "ring" },
          { value: 3, label: "punctures (all fixed in under 15 minutes)", display: "bar", max: 10 },
        ],
      });

      api.log("Items 5–7");
      await api.addSection("text", {
        title: "Staying dry, fresh and safe",
        html: pic(api, "rain.jpg", "A bicycle leaning on a railing in light rain, puddles reflecting streetlights") + cards(4, 7),
        background: "#fffdf8",
        height: 130,
      });

      await api.addQuote({
        quote: "The hardest part of cycling to work is the first five minutes of the first day. After that, it's just getting to work.",
        attribution: "[Name]",
        role: "[Cycling officer, City of …]",
        background: "#fff7e8",
        anim: { preset: "pull-quote", intensity: "dramatic" },
      });

      api.log("Items 8–10");
      await api.addSection("text", {
        title: "Making it stick",
        html: cards(7, 10) + pic(api, "parking.jpg", "A row of bicycles at a covered bike rack outside an office"),
        background: "#fffdf8",
        height: 120,
      });

      api.log("Checklist");
      var tick = '<span style="' + TICK + '" aria-hidden="true">✓</span>';
      await api.addSection("text", {
        title: "Your first-week checklist",
        html:
          pic(api, "route.jpg", "A quiet tree-lined back street with a cyclist seen from behind") +
          '<ul style="' + LIST + '">' +
          [
            "Pick your day and test the route on a weekend",
            "Fit front and rear lights; buy a proper lock",
            "Fit mudguards; leave spare clothes at work",
            "Practise fixing a puncture once at home",
            "Ask about showers, parking and bike schemes",
            "Write down what you saved after week one",
          ].map(function (t) { return '<li data-anim="fade-up" style="' + CHECK + '">' + tick + t + "</li>"; }).join("") +
          "</ul>" +
          '<p style="font-size:1em;margin-top:28px"><em>[Writer name] rides [7 km] to work in [city]. Images in this template are generated placeholders — replace them with your own.</em></p>',
        background: "#fff7e8",
        height: 110,
      });
    },
  });
})();
