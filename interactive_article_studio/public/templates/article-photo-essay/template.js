/* templates/article-photo-essay/template.js — "Photo essay".
 *
 * An image-led essay: full-bleed pictures that slowly zoom or wipe in, short
 * captions fading in beneath them, one pinned picture with text passing over
 * it, a horizontal gallery strip, a single voice (pull quote) and a closing
 * reflection. Motion style "calm".
 *
 * No 3D. Images in img/ are generated placeholder illustrations (see ASSETS.md).
 * Plain JavaScript, classic script; uses only the template api.
 */
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  var BLEED = "width:min(1200px,calc(100vw - 32px));margin-left:calc(50% - min(600px,50vw - 16px));margin-right:0";
  var CAP = "font-size:max(14px,.8em);line-height:1.45;opacity:.85;margin-top:-14px;max-width:38em";
  var LEAD = "font-size:1.35em;line-height:1.5";
  var DARK = "#e6dfd3"; // deeper paper tone for the picture plates (dark backgrounds fail the layout check without a brand kit)
  var WARM = "#f4efe6";

  function plate(api, file, alt, caption, anim, dir, delay) {
    return (
      '<p data-anim="' + anim + '"' + (dir ? ' data-anim-dir="' + dir + '"' : "") + ' style="' + BLEED + '">' +
      '<img src="' + api.url("img/" + file) + '" alt="' + api.esc(alt) + '"></p>' +
      '<p data-anim="fade-up" data-anim-intensity="subtle" data-anim-delay="' + (delay || 350) + '" style="' + CAP + '">' + caption + "</p>"
    );
  }

  IAS.templates.register({
    id: "article-photo-essay",
    title: "Photo essay",
    category: "Article",
    description: "Pictures first: full-bleed images that slowly zoom or wipe in, captions that fade in, a pinned image with text passing over it, a side-scrolling gallery and a closing reflection.",
    thumbnail: "templates/article-photo-essay/thumb.png",
    storyboard: "storyboard.svg",
    estMinutes: 15,
    build: async function (api) {
      api.setProjectName("Salt season");
      api.setGrid(false);
      await api.setMotionStyle("calm");

      await api.setTitleCard({
        kicker: "Photo essay · [Place]",
        title: "Salt season",
        dek: "Four months a year, a handful of families on the [Aldra] coast still rake sea salt by hand. A season in eight pictures.",
        byline: "Pictures and words by [Photographer name] · [Date]",
        background: WARM,
      });

      api.log("Opening plate");
      await api.addSection("text", {
        title: "",
        html:
          plate(api, "pans.jpg", "Shallow coastal salt pans in pink, white and pale blue at sunrise", "The pans at [Aldra] cover 40 hectares of reclaimed marsh. In June the water turns pink with algae as the brine thickens.", "slow-zoom", "center") +
          '<p data-anim="fade-up" style="' + LEAD + '">The sea does most of the work. Wind and sun take the water away; what is left behind is raked, piled and carried off before the next rain.</p>',
        background: DARK,
        anim: { preset: "fade-up", intensity: "subtle" },
        height: 110,
      });

      await api.addSection("text", {
        title: "",
        html:
          plate(api, "rakers.jpg", "Two distant workers raking salt in a shallow pan at sunrise", "Work starts at five, before the crust softens in the heat. [Name] and [Name] rake the same twelve pans their grandparents did.", "reveal-wipe", "right"),
        background: DARK,
        anim: { preset: "fade-up", intensity: "subtle" },
        height: 110,
      });

      api.log("Pinned picture");
      await api.addSection("text", {
        title: "",
        html:
          '<p data-anim="pinned-image"><img src="' + api.url("img/piles.jpg") + '" alt="Tall white salt heaps along an earthen dyke"></p>' +
          // generous gaps so each line passes over the pinned picture on its own
          '<p style="' + LEAD + ';margin-top:25vh">By August the heaps along the dyke are taller than the people who built them.</p>' +
          '<p style="' + LEAD + ';margin-top:55vh">A good season yields around <span class="ias-count" data-count="180" data-suffix=" tonnes">180 tonnes</span>. A wet one, less than half that.</p>' +
          '<p style="' + LEAD + ';margin-top:55vh;margin-bottom:35vh">Nothing about the method has changed in a century: <mark>a rake, a wheelbarrow and the weather.</mark></p>',
        background: WARM,
        height: 100,
      });

      api.log("Gallery strip");
      await api.addGallery({
        title: "Between the pans",
        html: "<p>Scroll sideways through a working day.</p>",
        background: WARM,
        items: [
          { src: api.url("img/hands.jpg"), caption: "Fleur de sel, the thin top layer, is skimmed by hand and sells for twenty times the price of the coarse salt below.", alt: "Hands holding coarse sea-salt crystals" },
          { src: api.url("img/shed.jpg"), caption: "The storage shed, where the salt dries for a month before it is sacked.", alt: "An old wooden salt shed with sacks by the door" },
          { src: api.url("img/birds.jpg"), caption: "Flamingos feed on the brine shrimp that thrive in the warmest pans. [Caption.]", alt: "Flamingos wading in a pink lagoon" },
        ],
      });

      await api.addSection("text", {
        title: "",
        html: plate(api, "storm.jpg", "Storm clouds over the salt pans, workers covering heaps with tarps", "When a storm comes in from the sea, everyone stops to cover the heaps. One hour of rain can undo a week of work.", "reveal-wipe", "down"),
        background: DARK,
        anim: { preset: "fade-up", intensity: "subtle" },
        height: 100,
      });

      await api.addQuote({
        quote: "You don't make salt. You wait for it, and you're ready when it comes.",
        attribution: "[Name]",
        role: "Salt worker, third generation",
        background: DARK,
        anim: { preset: "pull-quote", intensity: "subtle" },
      });

      api.log("Closing reflection");
      await api.addSection("text", {
        title: "",
        html:
          '<p data-anim="fade-up" style="' + LEAD + '">Of the 30 families who worked these pans in [1980], six remain. Their children mostly live in the city and come back in August to help. [Name] does not expect the pans to close — but she no longer expects them to be hers.</p>' +
          '<p data-anim="fade-up">When the season ends in September, the sluices are opened and the sea comes back in. <mark>For eight months, the pans are just water again.</mark></p>',
        background: DARK,
        anim: { preset: "fade-up", intensity: "subtle" },
        height: 120,
      });

      // Closing: the last full-width picture and one short line (ias-design.js)
      api.setClosing({
        media: api.url("img/dusk.jpg"),
        alt: "Salt pans at dusk reflecting an orange and violet sky, a lone figure on the dyke",
        caption: "The last walk home along the dyke. [Caption.]",
        kicker: "In September the sea comes back in.",
        background: DARK,
      });

      await api.addSection("text", {
        title: "About these pictures",
        html:
          '<p style="font-size:1em">[Photographer name] spent [the summer of 2025] with the salt workers of [Aldra]. [Add camera, access and consent notes.]</p>' +
          '<p style="font-size:1em"><em>The images in this template are generated placeholder illustrations — replace them with your own photographs.</em></p>',
        background: WARM,
        height: 50,
      });
    },
  });
})();
