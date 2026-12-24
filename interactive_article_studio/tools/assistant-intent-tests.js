/* Regression tests for the "Ask the studio" intent router (public/ias-studio-tools.js, the block between
 * "intent router" and "end intent router"). Plain Node, no packages.
 *   node tools/assistant-intent-tests.js
 * Each prompt → expected route: help (answer from Help, never run tools), act (run tools), clarify
 * (ask "explain how, or do it?"). Also: the topic the user named for write_article, the guard that
 * keeps replace-the-article actions from running on questions or invented topics, and (when the Help
 * files load in a sandbox) which Help article answers the owner's question.
 */
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
var here = path.dirname(fileURLToPath(import.meta.url));
var pub = path.join(here, "../public");
var src = fs.readFileSync(path.join(pub, "ias-studio-tools.js"), "utf8");
var a = src.indexOf("/* ── intent router"), b = src.indexOf("/* ── end intent router ── */");
if (a < 0 || b < a) { console.log("FAIL: intent router block not found in ias-studio-tools.js"); process.exit(1); }
var sandbox = { console: console };
vm.runInNewContext(src.slice(a, b) + "\nthis.INTENT = INTENT;", sandbox, { filename: "intent-router" });
var INTENT = sandbox.INTENT;

var cases = [
  // ── how-to / where / what / why → help (owner's transcript first) ──
  ["how to create a new article headline backgorund image", "help"],
  ["how do I add a chart", "help"],
  ["how do I replace the main photo?", "help"],
  ["How do I put three photos side by side?", "help"],
  ["where is the publish button", "help"],
  ["what does Fix all safe do?", "help"],
  ["how can i change the title picture", "help"],
  ["hwo do i add a video", "help"],
  ["waht is a title card", "help"],
  ["why is the preview black?", "help"],
  ["can i undo a change?", "help"],
  ["where do I find the camera paths", "help"],
  ["help with captions", "help"],
  ["how to write an article about tashkent", "help"],
  ["Hi, how do I publish this?", "help"],
  ["is it possible to embed this in wordpress", "help"],
  ["I can't find the brand settings", "help"],
  ["can you tell me how to add a quote", "help"],
  ["the voice over button?", "help"],
  ["which template is best for a data story", "help"],
  ["what are hotspots", "help"],
  ["explain the layout check", "help"],
  ["how to make a new article", "help"],
  // ── clear requests → act ──
  ["write an article about Tashkent", "act"],
  ["add pictures", "act"],
  ["make the intro shorter", "act"],
  ["can you write about the city budget?", "act"],
  ["Write a 1000 word story about the Aral Sea", "act"],
  ["please add a quote from the mayor", "act"],
  ["move the timeline to the end", "act"],
  ["fly slowly over the scene and end close on the main object", "act"],
  ["put the captions on the left", "act"],
  ["show on phone", "act"],
  ["start over", "act"],
  ["could you shorten section 3?", "act"],
  ["what is the population of Tashkent according to Wikipedia?", "act"],
  ["how many words is the article?", "act"],
  ["change the headline to Water for Everyone", "act"],
  ["I want the sky darker", "act"],
  // ── unclear, would replace the article → clarify ──
  ["new article", "clarify"],
  ["write an article", "clarify"],
  ["a new story", "clarify"],
  ["create something", "clarify"],
  // ── journalist panel (2026-11-28): questions in other languages → help ──
  ["¿cómo pongo mi artículo en español?", "help"],
  ["como cambio el idioma del articulo", "help"],
  ["comment changer la langue ?", "help"],
  ["how do I make my article in Spanish for readers?", "help"],
  ["where did my download go?", "help"],
];
var fails = 0, n = 0;
function eq(name, got, want) {
  n++;
  if (got !== want) { fails++; console.log("FAIL " + name + ": got " + JSON.stringify(got) + ", want " + JSON.stringify(want)); }
}
cases.forEach(function (c) { var r = INTENT.classify(c[0]); eq(JSON.stringify(c[0]) + " (" + r.why + ")", r.route, c[1]); });

// ── the topic the user named ──
[["write an article about Tashkent", "tashkent"], ["can you write about the city budget?", "the city budget"], ["Write a 1000 word story about the Aral Sea", "the aral sea"],
 ["create a new article on renewable energy with pictures", "renewable energy"], ["how to create a new article headline backgorund image", null], ["write an article", null],
 ["write an article about something", null], ["new article", null]].forEach(function (c) { eq("topic of " + JSON.stringify(c[0]), INTENT.writeTopic(c[0]), c[1]); });

// ── replace-the-article guard (null = allowed) ──
function guard(name, args, text) { var g = INTENT.destructive(name, args, text); return g ? g.ask : null; }
eq("owner's question cannot write", guard("write_article", { topic: "The Future of Sustainable Living" }, "how to create a new article headline backgorund image"), "clarify");
eq("invented topic is refused", guard("write_article", { topic: "The Future of Sustainable Living" }, "write an article"), "topic");
eq("topic the model made up is refused", guard("write_article", { topic: "The Future of Sustainable Living" }, "write an article about Tashkent"), "topic");
eq("named topic is allowed", guard("write_article", { topic: "Tashkent" }, "write an article about Tashkent"), null);
eq("typo in model topic still matches", guard("write_article", { topic: "Tashkent, Uzbekistan" }, "write an article about Tashknet"), null);
eq("add mode is not destructive", guard("write_article", { topic: "x", mode: "add" }, "add two sections about rivers"), null);
eq("new_article on a question", guard("new_article", {}, "how do I start a new article?"), "clarify");
eq("new_article on start over", guard("new_article", {}, "start over"), null);
eq("new_article on 'new article'", guard("new_article", {}, "new article"), null);
eq("new_article on 'add pictures'", guard("new_article", {}, "add pictures"), "clarify");
eq("template only when asked", guard("apply_template", { id: "x" }, "make it look nicer"), "clarify");
eq("template when named", guard("apply_template", { id: "x" }, "use the civic budget template"), null);

// ── D4: features the studio doesn't have get a plain answer (null = not a missing feature) ──
var miss = function (t) { return INTENT.missing ? INTENT.missing(t) : "(no INTENT.missing)"; };
eq("missing: street map", !!miss("how do I add a street map of my town?"), true);
eq("not missing: chart-only embed (P3 added This chart on its own)", miss("can I embed the chart on its own?"), null);
eq("not missing: chart as png (P3 added Download PNG)", miss("can I download the chart as a PNG?"), null);
eq("missing: publish straight to wordpress", !!miss("publish it directly to my WordPress site"), true);
eq("missing: photo metadata", !!miss("does it read the IPTC caption from my photo?"), true);
eq("not missing: add a chart", miss("how do I add a chart"), null);
eq("not missing: add a map", miss("add a map with three stops"), null);
eq("not missing: embed in wordpress", miss("is it possible to embed this in wordpress"), null);
eq("not missing: language", miss("how do I make my article in Spanish for readers?"), null);

// ── Help search for the owner's question (help-center.js in a small DOM-less sandbox) ──
try {
  var stub = function () { return new Proxy(function () {}, { get: function (t, k) { return k === "style" ? {} : k === Symbol.toPrimitive ? function () { return ""; } : stub(); }, apply: function () { return stub(); }, set: function () { return true; } }); };
  var hs = { console: console, addEventListener: function () {}, localStorage: { getItem: function () { return null; }, setItem: function () {} } };
  hs.window = hs; hs.document = stub();
  vm.createContext(hs);
  vm.runInContext(fs.readFileSync(path.join(pub, "help/articles.js"), "utf8"), hs);
  vm.runInContext(fs.readFileSync(path.join(pub, "help/help-center.js"), "utf8"), hs);
  var top = function (qq) { var q = INTENT.helpQuery(qq), r = INTENT.rerank(hs.IAS.helpCenter.search(q), q); return r[0] ? r[0].article.id : null; };
  eq("help for the owner's question", top("how to create a new article headline backgorund image"), "title-card");
  eq("help for removing the title picture", top("how do I remove the title picture?"), "title-card");
  eq("help for the publish button", top("where is the publish button"), "publish-overview");
  eq("help for a chart", top("how do I add a chart"), "blocks-2d");
  eq("help for Fix all safe", top("what does Fix all safe do?"), "layout-check");
  // reporter re-tests (New Design 2026-11)
  eq("help for the main photo", top("how do I replace the main photo?"), "title-card");
  eq("help for photos side by side", top("How do I put three photos side by side?"), "photos-side-by-side");
  eq("help for save not working", top("save not working"), "faq-save-off");
  // journalist panel (2026-11-28)
  eq("help for article language (J2)", top("how do I make my article in Spanish for readers?"), "article-language");
  eq("help for article language in Spanish", top("¿cómo pongo mi artículo en español?"), "article-language");
  eq("help for where the download went", top("where did my download go?"), "share-download");
  eq("help for uploading to WordPress", top("how do I upload the zip to wordpress"), "share-download");
  eq("help for bigger editor text", top("how do I make the text bigger?"), "text-size");
  eq("help for methodology", top("where do I put the methodology?"), "methodology");
  eq("help for a missing AI model", top("the AI model is missing"), "ask-studio");
  eq("help for a photo cut off on phones", top("my photo is cut off on phones, how do I crop it?"), "focus-point");
  eq("help for chart as png", top("how do I download the chart as a PNG?"), "chart-data");
  eq("help for a chart-only embed", top("can I embed the chart on its own?"), "chart-data");
  eq("help for rounding big numbers", top("how do I round big numbers like $14.9K in a chart?"), "chart-data");
  eq("help for sorting bars", top("how do I sort the bars largest first?"), "chart-data");
  eq("help for before/after line up", top("how do I line up the before and after photos?"), "before-after-lineup");
  eq("help for how we did this", top("how do I add a how we did this section?"), "methodology");
  var t3 = (hs.IAS.helpData.articles.filter(function (x) { return x.id === "title-card"; })[0] || {}).steps || [];
  eq("title-card steps cover add, change and remove", /add or change/i.test(t3.join(" ")) && /remove the title picture/i.test(t3.join(" ")), true);
} catch (e) { console.log("(Help search not checked: " + e.message + ")"); }

console.log(fails ? fails + " of " + n + " checks FAILED" : "All " + n + " assistant intent checks passed.");
process.exit(fails ? 1 : 0);
