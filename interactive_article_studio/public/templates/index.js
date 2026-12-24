/* templates/index.js — manifest of start-screen templates and their loader.
 *
 * ORDER is the display order in the "Start from a template" gallery. Each id
 * is a folder: templates/<id>/template.js (classic script that calls
 * IAS.templates.register({...})) plus an optional templates/<id>/thumb.png.
 * A missing or broken file is skipped; the gallery simply shows fewer cards.
 *
 * "_example" is the reference template for authors (hidden from the gallery
 * once any real template is registered; also used by "Start from sample").
 * Must load after templates/api.js.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (!IAS.templates) {
    console.warn("[templates] templates/api.js must load before templates/index.js");
    return;
  }

  var ORDER = [
    "product-teardown",
    "place-story",
    "visual-investigation",
    "data-story",
    "architecture-tour",
    "science-explainer",
    "history-timeline",
    "landscape-flyover",
    "sports-breakdown",
    "museum-object",
    "travel-guide",
    "property-tour",
    "space-explainer",
    "brand-launch",
    "wildlife-habitat",
    "infographics",
    "article-longform",
    "article-photo-essay",
    "article-listicle",
    "article-qa",
    "article-product",
    "article-timeline",
    "article-data-brief",
    "article-before-after",
    "civic-city-budget",
    "civic-ballot-measure",
    "civic-flood-risk",
    "civic-council-decision",
    "civic-election-results",
    "civic-development",
  ];
  var EXTRA = ["_example"]; // loaded, but not part of the display order
  // Templates without a 3D section: the gallery's Version picker offers only "2D" (a template's own
  // `versions` field wins; see templates/api.js register).
  IAS.templates.defaultVersions = {};
  ["article-longform", "article-photo-essay", "article-listicle", "article-qa", "article-timeline", "article-before-after",
   "civic-city-budget", "civic-ballot-measure", "civic-council-decision", "civic-election-results"].forEach(function (id) { IAS.templates.defaultVersions[id] = ["2d"]; });

  IAS.templates.order = ORDER.slice();
  IAS.templates.failed = [];

  function load(id) {
    return new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = "templates/" + id + "/template.js";
      s.async = false; // keep registration order stable
      s.dataset.iasTemplate = id;
      s.onload = function () {
        resolve(true);
      };
      s.onerror = function () {
        IAS.templates.failed.push(id);
        console.info("[templates] not available yet: templates/" + id + "/template.js");
        s.remove();
        resolve(false);
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  // shared chart toolkit (api.charts.*), ordered before the template files
  var charts = IAS.charts ? Promise.resolve(true) : new Promise(function (resolve) {
    var s = document.createElement("script");
    s.src = "templates/charts.js";
    s.async = false;
    s.onload = s.onerror = function () { resolve(!!IAS.charts); };
    (document.head || document.documentElement).appendChild(s);
  });

  // 2D versions of templates (IAS.article2d: stills of the scene, flat charts, no-WebGL export)
  var article2d = IAS.article2d ? Promise.resolve(true) : new Promise(function (resolve) {
    var s = document.createElement("script");
    s.src = "templates/article2d.js?v=2026-12-19m";
    s.async = false;
    s.onload = s.onerror = function () { resolve(!!IAS.article2d); };
    (document.head || document.documentElement).appendChild(s);
  });

  // simple 2D versions (IAS.simple2d: title → intro → main block → closing, marked placeholder pictures)
  var simple2d = IAS.simple2d ? Promise.resolve(true) : new Promise(function (resolve) {
    var s = document.createElement("script");
    s.src = "templates/simple2d.js?v=2026-12-19m";
    s.async = false;
    s.onload = s.onerror = function () { resolve(!!IAS.simple2d); };
    (document.head || document.documentElement).appendChild(s);
  });

  IAS.templates.ready = Promise.all([charts, article2d, simple2d].concat(ORDER.concat(EXTRA).map(load))).then(function () {
    try {
      window.dispatchEvent(new CustomEvent("ias:templates-changed", { detail: { ready: true } }));
    } catch (e) {}
    return IAS.templates.list();
  });
})();
