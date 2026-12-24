/* templates/article-qa/template.js — "Q&A interview".
 *
 * An edited interview: a pinned portrait with the introduction scrolling over
 * it, alternating question / answer reveals (question in the accent colour,
 * answer fading up), pull quotes lifted from the answers, a rapid-fire round
 * and an "about the interviewee" box. Motion style "calm".
 *
 * No 3D. Images in img/ are generated placeholder illustrations (see ASSETS.md).
 * Plain JavaScript, classic script; uses only the template api.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var Q = "font-weight:700;font-size:1.38em;line-height:1.4;margin:34px 0 10px;font-family:var(--ias-brand-font-heading,inherit);color:var(--ias-brand-accent,#b03a26)";
  var A = "margin-bottom:18px";
  var LEAD = "font-size:1.3em;line-height:1.55";
  var BOX = "border-left:4px solid var(--ias-brand-accent,#b03a26);background:rgba(127,127,127,.08);border-radius:6px;padding:20px 22px 6px;margin:10px 0 24px";
  var INTERVIEWER = "[Publication]";
  var GUEST = "[Dana Weller]";
  var GUEST_SHORT = "[Weller]";

  // qa([[question, answer-html], …]) — alternating reveals.
  function qa(pairs) {
    return pairs.map(function (p) {
      return (
        '<p data-anim="slide-in" data-anim-dir="left" style="' + Q + '">' + p[0] + "</p>" +
        '<p data-anim="fade-up" data-anim-delay="180" style="' + A + '"><strong>' + GUEST_SHORT + ":</strong> " + p[1] + "</p>"
      );
    }).join("");
  }
  function pic(api, file, alt, caption) {
    return (
      '<p data-anim="reveal-wipe" data-anim-dir="right"><img src="' + api.url("img/" + file) + '" alt="' + api.esc(alt) + '"></p>' +
      (caption ? '<p data-anim="fade-up" style="font-size:max(14px,.8em);opacity:.85;margin-top:-14px">' + caption + "</p>" : "")
    );
  }

  IAS.templates.register({
    id: "article-qa",
    title: "Q&A interview",
    category: "Article",
    description: "An edited interview: a pinned portrait under the introduction, questions and answers revealed in turn, pull quotes from the answers and an 'about the interviewee' box.",
    thumbnail: "templates/article-qa/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 12,
    build: async function (api) {
      api.setProjectName("A city is a forest that forgot");
      api.setGrid(false);
      await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "The interview",
        title: "“A city is a forest that forgot”",
        dek: "Cartographer " + GUEST + " has spent eleven years mapping every street tree in [Northbridge]. We asked what 212,000 trees have taught [him] about the people who live under them.",
        byline: "Interview by [Interviewer name] · Edited for length and clarity · [Date]",
        background: "#f2efe8",
      });

      api.log("Pinned portrait + introduction");
      await api.addSection("text", {
        title: "",
        html:
          // portrait is 7:9 — cap the width so the whole picture fits the screen while pinned
          '<p data-anim="pinned-image" style="max-width:56vh;margin-left:auto;margin-right:auto"><img src="' + api.url("img/portrait.jpg") + '" alt="Painted portrait of ' + api.esc(GUEST) + ' in [his] map studio"></p>' +
          '<p style="' + LEAD + ';margin-top:25vh">' + GUEST + " started the [Northbridge] Tree Atlas in [2015] with a tape measure, a second-hand tablet and a list of 400 volunteers [he] had never met.</p>" +
          '<p style="' + LEAD + ';margin-top:55vh">Today the atlas records <span class="ias-count" data-count="212000" data-locale="en">212,000</span> trees — species, trunk size, health, and the date each was last seen — and the city uses it to decide where to plant next.</p>' +
          '<p style="' + LEAD + ';margin-top:55vh;margin-bottom:35vh">We met in [his] studio above a bicycle shop, where the walls are covered in maps that are mostly green.</p>',
        background: "#f2efe8",
        height: 100,
      });

      api.log("Questions, part one");
      await api.addSection("text", {
        title: "Starting with a tape measure",
        html: qa([
          ["Why trees? Why not roads, or bus stops?", "Because nobody else was counting them. Roads have owners and budgets. Trees just… stand there. When I started, the city's own register had 61,000 trees in it. We found more than three times that."],
          ["How do you map a tree?", "You stand next to it and measure the trunk at chest height — 1.3 metres, always the same — note the species, look at the crown, take a photo. It's about four minutes per tree if you know what you're doing. Our volunteers have done that <mark>more than 300,000 times</mark>, because we re-visit."],
          ["What was the first thing the map showed you?", "That the shade is not where the people are. The richest neighbourhoods had nearly four times the canopy cover of the poorest. Everyone suspected it. Now there was a map."],
        ]),
        background: "#ffffff",
        height: 110,
      });

      await api.addQuote({
        quote: "The shade is not where the people are. Everyone suspected it. Now there was a map.",
        attribution: GUEST,
        role: "Founder, [Northbridge] Tree Atlas",
        background: "#e3ebe4",
        anim: { preset: "pull-quote", intensity: "dramatic" },
      });

      api.log("Questions, part two");
      await api.addSection("text", {
        title: "From map to policy",
        html:
          pic(api, "desk.jpg", "A cartographer's desk with hand-drawn street maps, coloured pencils and a cup of tea", "Every district map starts as a pencil sketch. [Caption.]") +
          qa([
            ["Did the city listen?", "Eventually. In [2022] the council changed its planting rules: new trees now go first to the streets with the least canopy, not the ones that complain the loudest. That was a quiet revolution, and it came from volunteers with tape measures."],
            ["What surprised you most?", "How personal it is. People write to us about one tree. <em>That's the lime my father planted. That's where I had my first kiss.</em> A database of 212,000 trees turns out to be 212,000 small stories."],
            ["Has anything gone wrong?", "We lose about 2,000 trees a year — drought, disease, construction. The map makes that visible too, which is uncomfortable, but it's the point."],
          ]),
        background: "#ffffff",
        height: 130,
      });

      await api.addSection("text", {
        title: "Looking up",
        html:
          pic(api, "trees.jpg", "A street lined with tall plane trees, someone measuring a trunk with a tape", "Volunteers measure every trunk at 1.3 metres, the same height everywhere. [Caption.]") +
          qa([
            ["What should a city plant now?", "Diversity. No species should be more than 10 percent of the trees in a city. In [Northbridge], plane trees are 23 percent. One disease could take a quarter of our shade."],
            ["And what can one person do?", "Water the tree outside your door in August. Seriously — a young street tree needs about 75 litres a week in a dry summer, and most of the ones we lose die of thirst in their first three years."],
          ]),
        background: "#f6f4ee",
        height: 120,
      });

      await api.addQuote({
        quote: "Water the tree outside your door in August. Most of the ones we lose die of thirst.",
        attribution: GUEST,
        background: "#f6f4ee",
        anim: { preset: "pull-quote" },
      });

      api.log("Rapid-fire + about box");
      await api.addSection("text", {
        title: "Quick answers",
        html:
          qa([
            ["Favourite tree in the city?", "A 140-year-old sweet chestnut behind the [central library]. It leans like it's listening."],
            ["Best season for mapping?", "Late May. Every tree has leaves and nobody is on holiday yet."],
            ["Paper or screen?", "Pencil first. Always."],
          ]) +
          '<p data-anim="reveal-wipe" data-anim-dir="up" style="max-width:min(100%,46vh);margin:40px auto 0"><img src="' + api.url("img/notebook.jpg") + '" alt="An open field notebook with sketched leaves on a park bench"></p>' +
          '<div data-anim="fade-up" style="' + BOX + '">' +
          '<h3 style="font-size:1.1em;margin-bottom:10px">About ' + GUEST + "</h3>" +
          '<p style="font-size:1em">' + GUEST + " is a cartographer and the founder of the [Northbridge] Tree Atlas, a volunteer project that has mapped every public tree in the city since [2015]. [He] trained as a [geographer] in [City] and previously drew maps for [walking guides]. [His] book, <em>[Title]</em>, is out in [month].</p>" +
          '<p style="font-size:1em">[Website] · [Social handle]</p></div>' +
          '<p style="font-size:1em"><em>This interview was conducted in [place] on [date] by [Interviewer name] for ' + INTERVIEWER + ". Images in this template are generated placeholder illustrations — replace them with your own portrait and photographs.</em></p>",
        background: "#ffffff",
        height: 120,
      });
    },
  });
})();
