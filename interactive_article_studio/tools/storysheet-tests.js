/* Tests for the story-sheet parser (public/ias-storysheet.js). Plain Node, no packages.
 *   node tools/storysheet-tests.js
 * 1. Round trip for every template: record its text slots (IAS.draft.recordSlots from public/ias-ai.js,
 *    run in a vm with a tiny fake DOM), export the sheet, parse it back → every field reads back the same
 *    and the fill is empty (nothing changes). Then a filled sheet (every field changed) reads back exactly.
 * 2. Edge cases: missing headers, extra prose, typos, curly quotes, Windows line endings, Google-Docs
 *    bullets, empty file, huge file, notes, placeholders, pictures and alt text.
 */
// package.json says "type": "module"; the browser files are classic scripts, loaded in vm sandboxes.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";
var here = path.dirname(fileURLToPath(import.meta.url));
var pub = path.join(here, "../public");

/* ── the engine (module.exports in Node) ── */
var sb1 = { module: { exports: {} }, console: console };
sb1.globalThis = sb1;
vm.runInNewContext(fs.readFileSync(path.join(pub, "ias-storysheet.js"), "utf8"), sb1, { filename: "ias-storysheet.js" });
var S = sb1.module.exports;

/* ── recordSlots from ias-ai.js, in a fake browser ── */
function stripTags(h) { return String(h || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }
var fakeEl = function () {
  var el = { _h: "", children: [], style: {}, dataset: {}, classList: { add: function () {}, remove: function () {}, contains: function () { return false; } } };
  Object.defineProperty(el, "innerHTML", { get: function () { return this._h; }, set: function (v) { this._h = String(v); } });
  Object.defineProperty(el, "textContent", { get: function () { return stripTags(this._h); }, set: function (v) { this._h = String(v); } });
  el.setAttribute = el.addEventListener = el.appendChild = el.remove = function () {};
  el.querySelector = function () { return null; };
  return el;
};
var registry = {};
var win = {
  console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: function () { return 0; }, clearInterval: function () {},
  Promise: Promise, Proxy: Proxy, URL: URL, performance: { now: Date.now }, navigator: {}, location: { href: "http://localhost/" },
  localStorage: { getItem: function () { return null; }, setItem: function () {} },
  addEventListener: function () {}, dispatchEvent: function () {}, CustomEvent: function () {},
  MutationObserver: function () { this.observe = this.disconnect = function () {}; },
};
win.window = win;
win.globalThis = win;
win.document = {
  readyState: "complete", getElementById: function () { return null; }, createElement: fakeEl, querySelector: function () { return null; },
  addEventListener: function () {}, head: fakeEl(), body: fakeEl(), documentElement: fakeEl(),
  implementation: { createHTMLDocument: function () { return { createElement: fakeEl }; } },
};
win.IAS = {
  inertDiv: fakeEl,
  templates: {
    register: function (d) { registry[d.id] = d; },
    list: function () { return Object.keys(registry).map(function (k) { return registry[k]; }); },
    api: null,
  },
};
var ctx = vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(pub, "ias-ai.js"), "utf8"), ctx, { filename: "ias-ai.js" });
var tdir = path.join(pub, "templates");
var ids = fs.readdirSync(tdir).filter(function (d) { return d[0] !== "_" && fs.existsSync(path.join(tdir, d, "template.js")); }).sort();
ids.forEach(function (id) {
  try { vm.runInContext(fs.readFileSync(path.join(tdir, id, "template.js"), "utf8"), ctx, { filename: id + "/template.js" }); }
  catch (e) { console.log("WARN could not load template " + id + ": " + e.message); }
});

var fails = 0, n = 0;
function ok(name, cond, extra) { n++; if (!cond) { fails++; console.log("FAIL " + name + (extra ? ": " + extra : "")); } }
function eq(name, got, want) { var g = JSON.stringify(got), w = JSON.stringify(want); ok(name, g === w, "got " + g + ", want " + w); }

/* ── a filled version of every field (to check that changes read back exactly) ── */
function filled(values, slots) {
  return values.map(function (v, i) {
    var o = JSON.parse(JSON.stringify(v));
    Object.keys(o).forEach(function (k) {
      // styled numbers (counter / stats with a style): number fields get numbers, series a list of numbers
      if (typeof o[k] === "string" && /^n\d+\.(value|from|compare|of|unit)$/.test(k)) o[k] = (/value$/.test(k) ? "$" : "") + (20 + i) + (/value$/.test(k) ? " million" : "");
      else if (typeof o[k] === "string" && /^n\d+\.series$/.test(k)) o[k] = "3, 5.5, " + i;
      else if (typeof o[k] === "string") o[k] = k === "body" ? "First new paragraph for part " + i + ": the council voted 5–2.\n\nSecond paragraph with “curly quotes” and a colon: it stays text." : "New " + k + " " + i;
      else if (Array.isArray(o[k])) o[k] = o[k].map(function (x, j) {
        if (x && typeof x === "object" && "value" in x) return { value: 10 + j, prefix: j % 2 ? "$" : "", suffix: j % 2 ? " million" : "%", label: "new label " + j };
        if (x && typeof x === "object") return { heading: "New heading " + j, text: "New caption text " + j + " for the scene." };
        return "New item " + j + " of part " + i;
      });
    });
    return o;
  });
}
function readBack(res) {
  return res.sections.map(function (s) {
    var o = {};
    s.fields.forEach(function (f) { if (f.pic == null) o[f.k] = f.value; });
    return o;
  });
}
function pick(vals, model) {
  return model.map(function (sec) { var o = {}; sec.fields.forEach(function (f) { if (f.pic == null) o[f.k] = vals[sec.i][f.k]; }); return o; });
}

async function main() {
  var tested = 0;
  for (var t = 0; t < ids.length; t++) {
    var def = registry[ids[t]];
    if (!def) continue;
    var slots;
    try { slots = await win.IAS.draft.recordSlots(def); } catch (e) { ok(ids[t] + " recordSlots", false, e.message); continue; }
    ok(ids[t] + " has slots", slots.length > 0);
    ok(ids[t] + " slots carry raw args", slots.every(function (s) { return Array.isArray(s.raw); }));
    var values = S.valuesFromSlots(slots);
    var model = S.describe(slots, { values: values });
    var text = S.toSheet(model, { title: def.title });
    var res = S.parse(text, model);
    eq(ids[t] + " round trip: same values", readBack(res), pick(values, model));
    var fill = S.toFill(res, model);
    eq(ids[t] + " round trip: nothing changes", fill.changed, 0);
    ok(ids[t] + " round trip: no notes", res.stats.notes === 0, JSON.stringify(res.notes.slice(0, 3)));
    ok(ids[t] + " round trip: no warnings", res.warnings.length === 0, JSON.stringify(res.warnings));
    ok(ids[t] + " every part found", res.sections.every(function (s) { return s.seen; }), res.sections.filter(function (s) { return !s.seen; }).map(function (s) { return s.header + ":" + s.name; }).join(", "));
    // filled sheet: exported with new words (the model keeps the template's words as "original")
    var nv = filled(values, slots);
    var model2 = S.describe(slots, { values: nv, original: values });
    var text2 = S.toSheet(model2, { title: def.title });
    var res2 = S.parse(text2, model);
    eq(ids[t] + " filled sheet reads back", readBack(res2), pick(nv, model));
    var fill2 = S.toFill(res2, model);
    ok(ids[t] + " filled sheet changes every part", fill2.slots.length === model.filter(function (m) { return m.type !== "title" || true; }).length, fill2.slots.length + " of " + model.length);
    // Windows line endings + curly-quoted labels give the same result
    var res3 = S.parse(text2.replace(/\n/g, "\r\n"), model);
    eq(ids[t] + " CRLF", readBack(res3), readBack(res2));
    tested++;
  }
  ok("all 24 templates tested", tested >= 24, "tested " + tested);

  /* ── edge cases on the Longform feature ── */
  var def = registry["article-longform"];
  var slots = await win.IAS.draft.recordSlots(def);
  var values = S.valuesFromSlots(slots);
  var model = S.describe(slots, { values: values });
  function P(txt) { return S.parse(txt, model); }
  function field(res, type, k, nth) {
    var secs = res.sections.filter(function (s) { return s.type === type; });
    var s = secs[nth || 0];
    return s && s.fields.filter(function (f) { return f.k === k; })[0];
  }

  // empty file / whitespace only: nothing changes, no crash
  var r0 = P("");
  eq("empty: nothing changes", S.toFill(r0, model).changed, 0);
  eq("empty: no warnings", r0.warnings.length, 0);
  eq("spaces only", S.toFill(P("   \n\n \t "), model).changed, 0);

  // a typo in a label → guessed, with "I read … as"
  var r1 = P("--- Title card ---\nHedline: The new bridge\nOne-line sumary: A short summary.\n");
  eq("typo label value", field(r1, "title", "title").value, "The new bridge");
  eq("typo label status", field(r1, "title", "title").status, "guess");
  ok("typo label note", r1.sections[0].notes.some(function (x) { return /Hedline/.test(x.text) && /Headline/.test(x.text); }));
  eq("typo 2", field(r1, "title", "dek").value, "A short summary.");

  // case / spaces / punctuation in labels, curly quotes, bullets
  var r2 = P("--- TITLE CARD ---\n•  HEAD-LINE :  Curly “quoted” title\n--- Quote ---\n– “Who said it”: Anna Brandt\n* their ROLE: Ferry pilot\n");
  eq("label punctuation", field(r2, "title", "title").value, "Curly “quoted” title");
  eq("curly-quoted label + dash bullet", field(r2, "quote", "name").value, "Anna Brandt");
  eq("asterisk bullet", field(r2, "quote", "role").value, "Ferry pilot");

  // prose with a colon is not a field ("Note: …")
  var r3 = P("--- Text ---\nHeading: Council\nBody:\nNote: the council met on Tuesday.\nMayor: we will vote.\n");
  eq("colon prose stays body", field(r3, "text", "body").value, "Note: the council met on Tuesday.\nMayor: we will vote.");
  eq("colon prose: no notes", r3.stats.notes, 0);

  // a near-label inside a running body is not stolen by fuzzy matching
  var r3b = P("--- Text ---\nBody:\nFirst line.\nReading: a list of books.\n");
  eq("fuzzy never ends a body", field(r3b, "text", "body").value, "First line.\nReading: a list of books.");

  // missing headers: labels still land (title card first), lines without labels kept as notes
  var r4 = P("Headline: No headers at all\nSome stray thought.\nWho said it: Jonas Feld\n");
  eq("no headers: headline", field(r4, "title", "title").value, "No headers at all");
  eq("no headers: name to first quote", field(r4, "quote", "name").value, "Jonas Feld");
  ok("no headers: stray line kept", r4.notes.some(function (x) { return /stray thought/.test(x.text); }));

  // extra prose before the first header and after END
  var r5 = P("Hi Sam, here is my draft!\n\n--- Title card ---\nHeadline: Draft\n=== END ===\nCall the mayor back.\n");
  ok("prose before first header kept as note", r5.notes.some(function (x) { return /Hi Sam/.test(x.text); }));
  ok("after END kept as note", r5.notes.some(function (x) { return /mayor back/.test(x.text); }));
  eq("after END not applied", field(r5, "title", "title").value, "Draft");

  // ((notes)) and // comments
  var r6 = P("--- Title card ---\nHeadline: Bridge opens ((check date with Ana))\n// my own reminder\n");
  eq("inline note removed from value", field(r6, "title", "title").value, "Bridge opens");
  ok("inline note kept", r6.notes.some(function (x) { return /check date/.test(x.text); }));
  ok("user // comment kept", r6.notes.some(function (x) { return /my own reminder/.test(x.text); }));

  // placeholders keep the template's text
  var r7 = P("--- Title card ---\nHeadline: [Headline here]\n");
  eq("placeholder status", field(r7, "title", "title").status, "placeholder");
  eq("placeholder keeps template", field(r7, "title", "title").value, values[0].title);

  // unknown section header → notes; misspelt header → guessed
  var r8 = P("--- Sidebar ---\nHeadline: nope\n--- Qoute ---\nQuote: Typo header works\n");
  ok("unknown section warned", r8.warnings.some(function (w) { return /Sidebar/.test(w); }));
  eq("unknown section not applied", field(r8, "title", "title").status, "unseen");
  eq("misspelt header guessed", field(r8, "quote", "quote").value, "Typo header works");
  ok("misspelt header note", r8.sections.filter(function (s) { return s.type === "quote"; })[0].notes.some(function (x) { return /Qoute/.test(x.text); }));

  // sections matched by name, even out of order
  var quotes = model.filter(function (s) { return s.type === "quote"; });
  var texts = model.filter(function (s) { return s.type === "text" && s.name; });
  if (texts.length >= 2) {
    var last = texts[texts.length - 1];
    var r9 = P("--- Text: " + last.name + " ---\nBody:\nOnly the last text section.\n");
    var got = r9.sections.filter(function (s) { return s.i === last.i; })[0];
    eq("matched by header name", got.fields.filter(function (f) { return f.k === "body"; })[0].value, "Only the last text section.");
  }
  ok("longform has quotes", quotes.length >= 1);

  // Markdown headers, lines without labels go to the body (guess)
  var r10 = P("## Text\nJust a paragraph without a label.\n\nAnd a second one.\n");
  eq("markdown header + orphan body", field(r10, "text", "body").value, "Just a paragraph without a label.\n\nAnd a second one.");
  eq("orphan body is a guess", field(r10, "text", "body").status, "guess");

  // Google Docs bare headings (no dashes)
  var r11 = P("Title card\nHeadline: Bare heading works\n\nQuote\nQuote: Said it.\n");
  eq("bare heading title", field(r11, "title", "title").value, "Bare heading works");
  eq("bare heading quote", field(r11, "quote", "quote").value, "Said it.");

  // (none) clears an optional field
  var r12 = P("--- Title card ---\nSmall line above the headline: (none)\n");
  eq("none clears", field(r12, "title", "kicker").value, "");
  eq("none clears status", field(r12, "title", "kicker").status, values[0].kicker ? "changed" : "same");

  // a label twice: last one wins, with a note
  var r13 = P("--- Title card ---\nHeadline: One\nHeadline: Two\n");
  eq("twice: last wins", field(r13, "title", "title").value, "Two");

  // huge file: fast, capped, never throws
  var big = "--- Title card ---\nHeadline: Big\n--- Text ---\nBody:\n" + new Array(120000).join("A long line of body text that goes on.\n");
  var t0 = Date.now();
  var r14 = P(big);
  ok("huge file < 3 s", Date.now() - t0 < 3000, (Date.now() - t0) + " ms");
  eq("huge file headline", field(r14, "title", "title").value, "Big");
  var huge = big + new Array(60000).join("x".repeat(60) + "\n");
  var r15 = P(huge);
  ok("over 2 MB warned", r15.warnings.some(function (w) { return /very long/.test(w); }));

  // binary-ish junk never throws
  var junk = "";
  for (var j = 0; j < 5000; j++) junk += String.fromCharCode((j * 7919) % 65000);
  var thrown = null;
  try { P(junk); } catch (e) { thrown = e; }
  eq("junk does not throw", thrown && thrown.message, null);

  // stats lines
  eq("stat percent", S.parseStat("58% — car trips"), { value: 58, prefix: "", suffix: "%", label: "car trips" });
  eq("stat money", S.parseStat("$1.2 million – budget"), { value: 1.2, prefix: "$", suffix: " million", label: "budget" });
  eq("stat commas + colon", S.parseStat("80,000: riders a day"), { value: 80000, prefix: "", suffix: "", label: "riders a day" });
  ok("stat without a number", S.parseStat("lots — people").bad === true);

  // numbered items: explicit numbers place items; extra items become notes
  var steps = model.filter(function (s) { return s.type === "steps"; })[0];
  if (steps) {
    var nSteps = steps.values.items.length;
    var lines = "--- Steps: " + steps.name + " ---\n3. Third step new\n" + (nSteps + 2) + ". Too many\n";
    var r16 = P(lines);
    var it = r16.sections.filter(function (s) { return s.i === steps.i; })[0].fields.filter(function (f) { return f.k === "items"; })[0];
    eq("numbered item 3 placed", it.items[2].value, "Third step new");
    eq("item 1 kept", it.items[0].status, "missing");
    ok("extra item noted", r16.sections.filter(function (s) { return s.i === steps.i; })[0].notes.some(function (x) { return /Too many/.test(x.text); }));
  }

  // pictures: new picture without alt text is flagged; bad URL refused; bare file name → uploads/
  var picSec = model.filter(function (s) { return s.pictures.length; })[0];
  ok("longform has a part with a picture", !!picSec);
  if (picSec) {
    var hdr = "--- " + picSec.header + (picSec.name ? ": " + picSec.name : "") + " ---\n";
    var pl = picSec.pictures.length > 1 ? " 1" : "";
    var r17 = P(hdr + "Picture" + pl + ": https://example.com/ferry.jpg\n");
    var s17 = r17.sections.filter(function (s) { return s.i === picSec.i; })[0];
    var src17 = s17.fields.filter(function (f) { return f.pic === 0 && f.part === "src"; })[0];
    var alt17 = s17.fields.filter(function (f) { return f.pic === 0 && f.part === "alt"; })[0];
    eq("picture url applied", src17.status, "changed");
    ok("missing alt flagged", !!alt17.warn);
    var r18 = P(hdr + "Picture" + pl + ": javascript:alert(1)\n");
    eq("bad picture refused", r18.sections.filter(function (s) { return s.i === picSec.i; })[0].fields.filter(function (f) { return f.pic === 0 && f.part === "src"; })[0].status, "bad");
    var r19 = P(hdr + "Picture" + pl + ": ferry.jpg\nAlt text" + pl + ": A ferry at dawn\n");
    var f19 = S.toFill(r19, model);
    eq("bare file name → uploads/", f19.pictures[picSec.i][0].src, "uploads/ferry.jpg");
    eq("alt applied", f19.pictures[picSec.i][0].alt, "A ferry at dawn");
  }
  eq("pictureOk data:image/svg refused", S.pictureOk("data:image/svg+xml,<svg>"), false);
  eq("pictureOk uploads path", S.pictureOk("uploads/a b.jpg"), false);
  eq("pictureOk https", S.pictureOk("https://x.org/p.webp"), true);

  // AI merge: an AI fill becomes the sheet's values (template words where the AI wrote nothing)
  var aiFill = [{ i: 0, type: "title", title: "AI headline", kicker: "", dek: "AI summary" }];
  var merged = S.mergeFill(values, aiFill);
  eq("mergeFill title", merged[0].title, "AI headline");
  eq("mergeFill keeps kicker when AI left it empty", merged[0].kicker, values[0].kicker);

  // quote marks around a quote are removed (the page adds its own); (none) on a required field keeps the template
  var r20 = P("--- Quote ---\nQuote: “We asked for a safer crossing.”\n--- Title card ---\nHeadline: (none)\n--- Text ---\nHeading: (none)\n");
  eq("quote marks stripped", field(r20, "quote", "quote").value, "We asked for a safer crossing.");
  eq("(none) on headline keeps template", field(r20, "title", "title").status, "empty");
  eq("(none) on heading clears", field(r20, "text", "heading").value, "");

  // a line starting with a backslash is plain text, even if it looks like a label
  var r21 = P("--- Text ---\nBody:\n\\Heading: not a label\n");
  eq("backslash escape", field(r21, "text", "body").value, "Heading: not a label");

  /* ── styled numbers: counter blocks and stats sections with a style (fields per style, plain labels) ── */
  var bdef = registry["civic-ballot-measure"];
  var bslots = await win.IAS.draft.recordSlots(bdef);
  var nums = bslots.filter(function (x) { return x.type === "numbers"; });
  eq("ballot: two counter slots", nums.map(function (x) { return x.fn + ":" + x.style; }), ["counter:change", "counter:versus"]);
  var bvals = S.valuesFromSlots(bslots);
  var bmodel = S.describe(bslots, { values: bvals });
  var btext = S.toSheet(bmodel, { title: bdef.title });
  ok("ballot sheet: counter header", /--- Counter: What it would cost you ---/.test(btext), btext.slice(0, 200));
  ok("ballot sheet: change fields", /\nBefore: 1410\n/.test(btext) && /\nWhen after: If it passes\n/.test(btext) && /\nNumber: \$1496\n/.test(btext));
  ok("ballot sheet: versus fields", /\nCompared with: 61\n/.test(btext) && /\nName of the other number: The district's repair list\n/.test(btext));
  function P2(txt) { return S.parse(txt, bmodel); }
  var rn = P2("--- Counter: What it would cost you ---\nNumber: $1,612\nBefore: $1,500\nWhen after: If Measure A passes\nSource: County assessor, 2026\n--- Counter: Raised vs needed ---\nCompared with: 75 ((check))\n");
  var fn = S.toFill(rn, bmodel);
  var s1 = fn.slots.filter(function (x) { return x.i === bslots.indexOf(nums[0]); })[0];
  var s2 = fn.slots.filter(function (x) { return x.i === bslots.indexOf(nums[1]); })[0];
  ok("counter fill: type numbers", s1 && s1.type === "numbers", JSON.stringify(s1));
  eq("counter fill: flat fields", s1 && [s1["n0.value"], s1["n0.from"], s1["n0.toLabel"], s1.source], ["$1,612", "$1,500", "If Measure A passes", "County assessor, 2026"]);
  eq("counter fill: second counter compare", s2 && s2["n0.compare"], "75");
  var sub1 = win.IAS.draft._numbersSub(nums[0].raw[1], nums[0].raw[2].title, s1);
  eq("counter sub: numbers parsed", [sub1.data.items[0].value, sub1.data.items[0].prefix, sub1.data.items[0].from, sub1.data.items[0].toLabel, sub1.data.items[0].fromLabel, sub1.data.style, sub1.data.source],
    [1612, "$", 1500, "If Measure A passes", "Now", "change", "County assessor, 2026"]);
  var sub2 = win.IAS.draft._numbersSub(nums[1].raw[1], nums[1].raw[2].title, s2);
  eq("versus sub: compare parsed, value kept", [sub2.data.items[0].compare, sub2.data.items[0].value], [75, 48]);
  var rbad = P2("--- Counter: What it would cost you ---\nNumber: a lot more\n");
  var fbad = rbad.sections.filter(function (x) { return x.type === "numbers"; })[0].fields.filter(function (f) { return f.k === "n0.value"; })[0];
  eq("counter: a number line without a number is refused", fbad.status, "bad");
  // AI fill items → the sheet's per-field values
  var mf = S.mergeFill(bvals, [{ i: bslots.indexOf(nums[0]), type: "numbers", heading: "Your tax bill", items: [{ value: 1700, prefix: "$", suffix: "", label: "a year", from: 1600, toLabel: "If it passes" }] }]);
  var mv = mf[bslots.indexOf(nums[0])];
  eq("mergeFill numbers", [mv.heading, mv["n0.value"], mv["n0.from"], mv["n0.label"], mv["n0.fromLabel"]], ["Your tax bill", "$1700", "1600", "a year", "Now"]);
  // stats sections: no style → the old "stats" slot; with a style → "numbers" with that style's fields
  var sdef = { id: "t-stats", title: "Stats test", build: async function (api) {
    await api.addStats({ title: "Plain", items: [{ value: 5, label: "a" }] });
    await api.addStats({ title: "Styled", style: "ratio", source: "Census", items: [{ value: 1, of: 8, label: "homes" }] });
  } };
  var ss = await win.IAS.draft.recordSlots(sdef);
  eq("stats slots", ss.map(function (x) { return x.type + ":" + (x.style || ""); }), ["stats:", "numbers:ratio"]);
  var sm = S.describe(ss, {});
  ok("ratio fields", sm[1].fields.map(function (f) { return f.label; }).join("|") === "Heading|Number|What it counts|Out of|Source", sm[1].fields.map(function (f) { return f.label; }).join("|"));
  var rs = S.parse("--- Counter: Styled ---\nOut of: 12\nSource: (none)\n", sm);
  var fs2 = S.toFill(rs, sm).slots[0];
  eq("ratio fill", fs2 && fs2["n0.of"], "12");
  var subS = win.IAS.draft._numbersSub(ss[1].raw[0], "Styled", fs2);
  eq("ratio sub keeps the style and source", [subS.data.style, subS.data.items[0].of, subS.data.source], ["ratio", 12, "Census"]);

  console.log((fails ? fails + " of " + n + " checks FAILED" : "All " + n + " checks passed") + " (" + tested + " templates round-tripped)");
  process.exit(fails ? 1 : 0);
}
main().catch(function (e) { console.error(e); process.exit(1); });
