/* ias-storysheet.js — "Write in a doc": story sheets (plain JS, classic script, window.IAS).
 *
 * A story sheet is a plain-text brief made from a template's text slots (IAS.draft.recordSlots).
 * A reporter fills it in Word, Google Docs or Notepad, and the studio reads it back with a parser
 * that never fails, shows "What I understood", then builds the template with those words
 * (IAS.draft.buildFromTemplate, one undo step). Our own simple format (docs/STORY-SHEET-EXAMPLES.md):
 *
 *   === STORY SHEET · Longform feature ===      sheet title (names the template)
 *   --- Quote ---                               section header: 3+ dashes or # (Markdown heading)
 *   Who said it: Anna Brandt                    label line — only if the label is a field of THIS section
 *   Body:                                       a value runs over several lines, until the next label
 *   First paragraph…                            or header (no end markers); blank line = new paragraph
 *   1. First caption                            numbered or bulleted (-, *, •) lines = list items
 *   // help line                                never published
 *   ((note to my editor))                       kept as a note, never published
 *   \Body: literal                              a leading backslash = take the line literally
 *   === END ===                                 everything below is a note
 *
 * Forgiving: case/space/punctuation-insensitive labels, synonyms, curly quotes, Windows line endings,
 * Google-Docs bullets, typos (edit distance → "I read Hedline as Headline"), missing sections or
 * fields keep the template's text, unknown lines are kept as notes (shown, never applied).
 *
 * Public API
 *   IAS.storysheet.describe(slots, opts)       → model [{i, type, header, fields:[…], help:[…]}]
 *   IAS.storysheet.toSheet(model, opts)        → text      (opts.title = template name)
 *   IAS.storysheet.parse(text, model)          → result {sections, notes, warnings, sheetTitle, stats}
 *   IAS.storysheet.toFill(result, model)       → {slots:[…], pictures:{i:[…]}, byline:{i:v}, changed}
 *   IAS.storysheet.valuesFromSlots(slots, htmlText)  template words (full, untrimmed) per slot
 *   browser: IAS.storysheet.openViewer(templateId) / sheetFor(templateId, aiFill) / readDocx(file)
 *            / detailButton(def) (template gallery detail view); the draft dialog gets
 *            "From a story sheet", "Write it in a doc instead" and "Draft as a story sheet".
 * Node: module.exports = the pure engine (tools/storysheet-tests.js).
 */
(function (root) {
  "use strict";
  var isNode = typeof module !== "undefined" && module.exports && typeof document === "undefined";
  var IAS = isNode ? {} : (root.IAS = root.IAS || {});
  if (IAS.storysheet) return;

  var MAX_CHARS = 2000000; // ~2 MB of text; beyond that the rest is kept as one note
  var MAX_NOTES = 400;

  /* ───────────────────────── text helpers ───────────────────────── */
  function str(v) { return v == null ? "" : String(v); }
  function cleanLine(s) {
    return str(s)
      .replace(/[​-‍⁠﻿]/g, "") // zero-width, BOM
      .replace(/[   ]/g, " ")
      .replace(/\t/g, "    ")
      .replace(/\s+$/, "");
  }
  function quotesPlain(s) {
    return str(s).replace(/[‘’‚‛′´`]/g, "'").replace(/[“”„‟″«»]/g, '"');
  }
  function ws(s) { return str(s).replace(/\s+/g, " ").trim(); }
  // compare two values the way a reader would: spacing and quote style don't matter
  function same(a, b) { return quotesPlain(ws(a)) === quotesPlain(ws(b)); }
  function normLabel(s) {
    var t = quotesPlain(str(s)).toLowerCase();
    try { t = t.normalize("NFKD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    return t.replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  }
  function clip(t, n) { t = ws(t); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function words(t) { return ws(t) ? ws(t).split(" ").length : 0; }
  function isPlaceholder(v) { return /^\[[^\[\]]*\]$/.test(ws(v)); }
  function isNone(v) { return /^\(?(none|empty|nothing|leave empty|blank)\)?$/i.test(ws(v)); }
  // Levenshtein distance, early exit above max
  function dist(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function tolerance(s) { return s.length <= 4 ? 1 : s.length <= 10 ? 2 : 3; }

  /* ───────────────────────── slot types → sections and fields ───────────────────────── */
  // Section names (header) and the names a reporter might type instead.
  var TYPES = {
    title: { label: "Title card", al: ["title card", "title", "headline", "top", "title section", "opening title", "titlecard"] },
    text: { label: "Text", al: ["text", "text section", "section", "story text", "opening text", "paragraphs"] },
    heading: { label: "Heading", al: ["heading", "scene heading", "3d heading", "scene title"] },
    beforeafter: { label: "Before and after", al: ["before and after", "before after", "comparison", "before vs after"] },
    quote: { label: "Quote", al: ["quote", "pull quote", "quotation", "quote card"] },
    stats: { label: "Stats", al: ["stats", "numbers", "by the numbers", "statistics", "key numbers", "figures", "stat"] },
    chapter: { label: "Chapter", al: ["chapter", "chapter card", "part"] },
    steps: { label: "Steps", al: ["steps", "pinned picture with steps", "scrolling steps", "step by step", "sticky steps", "step"] },
    captions: { label: "Gallery", al: ["gallery", "gallery captions", "photo gallery", "photos", "pictures", "photo captions"] },
    notes: { label: "Hotspots", al: ["hotspots", "hotspot notes", "hot spots", "pins", "points", "hotspot"] },
    captions3d: { label: "3D captions", al: ["3d captions", "3d tour", "captions", "3d slides", "slides", "tour", "scene captions", "3d"] },
    numbers: { label: "Counter", al: ["counter", "counters", "number card", "styled numbers", "big number", "big numbers"] },
  };
  // styled numbers ("numbers" slots from ias-ai.js: counter blocks, stats sections with a style): per item
  // a Number and What it counts, plus the style's own fields with plain labels. kind: num = one number, series = numbers
  var NUM_EXTRA = {
    change: [["from", "Before", ["before", "earlier number", "was", "from"], "num"], ["fromLabel", "When before", ["when before", "before label", "from label"]], ["toLabel", "When after", ["when after", "after label", "to label", "now label"]]],
    versus: [["compare", "Compared with", ["compared with", "compare", "other number", "versus"], "num"], ["compareLabel", "Name of the other number", ["name of the other number", "other name", "compare label"]], ["toLabel", "Name of this number", ["name of this number", "this name", "to label"]]],
    ratio: [["of", "Out of", ["out of", "in every", "of"], "num"]],
    units: [["unit", "Each icon stands for", ["each icon stands for", "each icon", "one icon", "unit"], "num"]],
    withChart: [["series", "Earlier numbers", ["earlier numbers", "earlier values", "series", "history"], "series"], ["seriesLabel", "Period", ["period", "years", "series label"]]],
  };
  var NUM_HELP = {
    callout: "",
    change: "“Before” is the earlier number; the page shows the change from it.",
    versus: "“Compared with” is the second number, drawn on the same scale.",
    ratio: "“Out of” makes “1 in N” (or “3 in 10”).",
    units: "Each icon stands for this many; the page draws the icons.",
    withChart: "Earlier numbers: oldest first, separated by commas. The line ends at “Number”.",
    list: "The page ranks the numbers from high to low.",
  };
  function numItemsOf(slot) { return Array.isArray(slot && slot.items) ? slot.items : []; }
  function numFields(slot) {
    var items = numItemsOf(slot), extra = NUM_EXTRA[slot && slot.style] || [], out = [F("heading", "Heading", ["section heading", "title"], { optional: true })];
    items.forEach(function (it, k) {
      var n = items.length > 1 ? " " + (k + 1) : "";
      var one = items.length === 1 ? function (a) { return a.concat(a.map(function (x) { return x + " 1"; })); } : function (a) { return a.map(function (x) { return x + n; }); };
      out.push(F("n" + k + ".value", "Number" + n, one(["number", "value", "figure"]), { num: "value" }));
      out.push(F("n" + k + ".label", "What it counts" + n, one(["what it counts", "label", "counts"]), { optional: true }));
      extra.forEach(function (e) { out.push(F("n" + k + "." + e[0], e[1] + n, one(e[2]), { optional: true, num: e[3] || null })); });
    });
    out.push(F("source", "Source", ["source", "source line", "sources", "data source"], { optional: true }));
    return out;
  }
  function numOk(v, kind) {
    v = ws(v);
    // a number with a short unit before (≤ 4 characters: $, US$, ~) and after it (≤ 24: %, million, homes)
    var one = /^[^\d]{0,4}-?\d[\d,]*(\.\d+)?[^\d]{0,24}$/;
    if (kind === "series") return v.split(/[,;](?!\d{3}\b)/).every(function (x) { return one.test(ws(x)); });
    return one.test(v);
  }
  function F(k, label, al, o) { return Object.assign({ k: k, label: label, al: al || [] }, o || {}); }
  var HEADING = F("heading", "Heading", ["section heading", "subhead", "crosshead", "section title"], { optional: true });
  function fieldsFor(type, slot) {
    switch (type) {
      case "title": return [
        F("kicker", "Small line above the headline", ["kicker", "label above", "section label", "small line", "overline", "eyebrow", "label above the headline"], { optional: true }),
        F("title", "Headline", ["headline", "title", "hed", "head line", "main title"]),
        F("dek", "One-line summary", ["summary", "dek", "standfirst", "subheadline", "sub headline", "short summary", "summary under the headline", "teaser", "one line summary"], { multi: true, optional: true }),
        F("byline", "Byline", ["by", "author", "writer", "bylines", "by line"], { optional: true }),
      ];
      case "text": return [HEADING, F("body", "Body", ["body", "story", "copy", "paragraphs", "main text", "body text"], { multi: true, body: true })];
      case "heading": return [F("text", "Heading", ["heading", "title", "scene title"])];
      case "beforeafter": return [F("text", "Heading", ["heading", "title"]), F("caption", "Caption", ["caption", "description"], { multi: true, optional: true })];
      case "quote": return [
        F("quote", "Quote", ["quote", "quotation", "what they said", "said", "pull quote", "words"], { multi: true, body: true }),
        F("name", "Who said it", ["who said it", "who", "name", "speaker", "attribution", "said by", "person"], { optional: true }),
        F("role", "Their role", ["their role", "role", "job", "position", "their job", "their job or role", "job title"], { optional: true }),
      ];
      case "stats": return [F("heading", "Heading", ["section heading", "title"], { optional: true }), F("items", "Numbers", ["numbers", "stats", "figures"], { list: "stats" })];
      case "chapter": return [F("title", "Chapter title", ["chapter title", "title", "chapter", "chapter name", "name"]), F("subtitle", "Subtitle", ["subtitle", "sub", "subhead", "label", "sub title"], { optional: true })];
      case "steps": return [F("heading", "Heading", ["section heading", "title"], { optional: true }), F("items", "Steps", ["steps", "step"], { list: "text" })];
      case "captions": return [F("heading", "Heading", ["section heading", "title"], { optional: true }), F("items", "Captions", ["captions", "caption"], { list: "text" })];
      case "notes": return [F("heading", "Heading", ["section heading", "title"], { optional: true }), F("items", "Pins", ["pins", "notes", "hotspots"], { list: "text" })];
      case "captions3d": return [F("items", "Captions", ["captions", "caption", "slides"], { list: "slides" })];
      case "numbers": return numFields(slot);
    }
    return [];
  }
  function typeOf(slot) {
    if (slot.type === "heading" && slot.fn === "addBeforeAfter") return "beforeafter";
    return slot.type;
  }

  /* ───────────────────────── template words (full values) ───────────────────────── */
  // htmlText(html) → plain text (browser: inert document; Node: tag stripping). bodyText splits paragraphs.
  function defaultHtmlText(html) {
    return decodeEntities(str(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|blockquote|figcaption)>/gi, "\n\n").replace(/<[^>]*>/g, ""));
  }
  function decodeEntities(s) {
    return str(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|rsquo|lsquo|rdquo|ldquo|middot|times);/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k[0] === "#") { var n = k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); try { return String.fromCodePoint(n); } catch (er) { return m; } }
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", times: "×" }[k] || m;
    });
  }
  // top-level blocks of an html body: {html, open, media (only a picture/video), text, caption (of the picture before)}
  // tables and <details> lists (records such as "Every race", "Roll call") are blocks of their own: they stay
  // with the template (ias-ai.js mediaOf) and are not part of the body the reporter rewrites
  var BLOCK_RE = /<(p|div|h[1-6]|figure|blockquote|ul|ol|section|aside|table|details)\b[^>]*>[\s\S]*?<\/\1>/gi;
  function blocksOf(html, htmlText) {
    var h = str(html), out = [], last = 0, m;
    BLOCK_RE.lastIndex = 0;
    function loose(t) { if (ws(t.replace(/<[^>]*>/g, ""))) out.push({ html: t, open: "", text: ws(htmlText(t)) }); }
    while ((m = BLOCK_RE.exec(h))) {
      loose(h.slice(last, m.index));
      var b = m[0], open = /^<[^>]*>/.exec(b)[0];
      var hasMedia = /<(img|video|iframe)\b/i.test(b);
      var text = ws(htmlText(b.replace(/<(img|video|iframe)[^>]*>/gi, "")));
      out.push({ html: b, open: open, media: hasMedia && !text, record: /^<(table|details)\b/i.test(open), text: text, srcs: hasMedia ? srcsIn(b) : [] });
      last = m.index + b.length;
    }
    loose(h.slice(last));
    // a short styled paragraph right after a picture is that picture's caption
    out.forEach(function (b, i) {
      var p = out[i - 1];
      if (p && p.media && !b.media && /^<p\b[^>]*\sstyle="/i.test(b.open) && b.text && b.text.length < 320) { b.caption = true; b.of = p.srcs; p.capBlock = b; }
    });
    return out;
  }
  function srcsIn(h) { var r = [], re = /<img\b[^>]*\ssrc="([^"]*)"/gi, m; while ((m = re.exec(h))) r.push(decodeEntities(m[1])); return r; }
  // paragraphs of an html body without its pictures/videos and their captions (they stay with the template)
  function bodyParas(html, htmlText) {
    var h = str(html);
    if (!/<[a-z]/i.test(h)) return paraJoin(decodeEntities(h).split(/\n\s*\n/));
    return paraJoin(blocksOf(h, htmlText).filter(function (b) { return !b.media && !b.caption && !b.record; }).map(function (b) { return b.text; }));
  }
  function paraJoin(list) { return list.map(ws).filter(Boolean).join("\n\n"); }
  function slideParts(html, htmlText) {
    var h = str(html);
    var m = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(h);
    if (!m) return ws(htmlText(h));
    return { heading: ws(htmlText(m[1])), text: ws(htmlText(h.replace(m[0], " "))) };
  }
  // values the template has now, one object per slot (same keys as the AI fill)
  function valuesFromSlots(slots, htmlText) {
    htmlText = htmlText || defaultHtmlText;
    function t(v) { return ws(htmlText(str(v))); }
    return slots.map(function (sl) {
      var a = sl.raw || [];
      var o = {};
      switch (typeOf(sl)) {
        case "title": { var c = a[0] || {}; o.kicker = t(c.kicker); o.title = t(c.title); o.dek = t(c.dek); o.byline = t(c.byline); break; }
        case "text": { var x = a[1] || {}; o.heading = t(x.title); o.body = bodyParas(x.html, htmlText); break; }
        case "heading": o.text = t((a[1] || {}).title != null ? a[1].title : sl.text); break;
        case "beforeafter": o.text = t((a[0] || {}).title); o.caption = t((a[0] || {}).caption); break;
        case "quote": { var q = a[0] || {}; o.quote = t(q.quote); o.name = t(q.attribution); o.role = t(q.role); break; }
        case "stats": {
          var s = a[0] || {};
          o.heading = t(s.title);
          o.items = (s.items || []).map(function (it) { it = it || {}; return { value: typeof it.value === "number" ? it.value : parseFloat(str(it.value).replace(/,/g, "")) || 0, prefix: str(it.prefix), suffix: str(it.suffix), label: t(it.label) }; });
          break;
        }
        case "chapter": o.title = t((a[0] || {}).title); o.subtitle = t((a[0] || {}).subtitle); break;
        case "steps": o.heading = t((a[0] || {}).title); o.items = ((a[0] || {}).steps || []).map(function (x) { return typeof x === "string" ? t(x) : t(x && (x.html != null ? x.html : x.text)); }); break;
        case "captions": o.heading = t((a[0] || {}).title); o.items = ((a[0] || {}).items || []).map(function (x) { return t(x && typeof x === "object" ? x.caption : ""); }); break;
        case "notes": o.heading = t((a[1] || {}).title); o.items = ((a[1] || {}).hotspots || []).map(function (x) { return t(x && (x.text || x.title)); }); break;
        case "captions3d": o.items = (a[1] || []).map(function (x) { return slideParts(x && (x.html != null ? x.html : x.text), htmlText); }); break;
        case "numbers": {
          var nd = (sl.fn === "counter" ? a[1] : a[0]) || {};
          o.heading = t(sl.fn === "counter" ? (a[2] || {}).title : nd.title);
          (Array.isArray(nd.items) ? nd.items : []).forEach(function (it, k) {
            it = it && typeof it === "object" ? it : { value: it };
            o["n" + k + ".value"] = str(it.prefix) + str(it.value) + str(it.suffix);
            o["n" + k + ".label"] = t(it.label);
            (NUM_EXTRA[sl.style] || []).forEach(function (e) {
              var v = it[e[0]];
              o["n" + k + "." + e[0]] = v == null ? "" : e[3] === "series" && Array.isArray(v) ? v.join(", ") : e[3] ? str(v) : t(v);
            });
          });
          o.source = t(nd.source);
          break;
        }
      }
      return o;
    });
  }
  // pictures of a slot: [{src, alt, caption (or null), credit (or null)}]
  function picturesOf(slot, htmlText) {
    htmlText = htmlText || defaultHtmlText;
    var out = [];
    (slot.images || []).forEach(function (src) {
      var info = { src: src, alt: "", caption: null, credit: null };
      var found = false;
      (function walk(v, d) {
        if (found || d > 6 || v == null) return;
        if (typeof v === "string") {
          if (v.indexOf("<img") >= 0) {
            var re = /<img\b[^>]*>/gi, m;
            while ((m = re.exec(v))) {
              var sm = /\ssrc="([^"]*)"/i.exec(m[0]);
              if (sm && decodeEntities(sm[1]) === src) {
                var am = /\salt="([^"]*)"/i.exec(m[0]);
                info.alt = am ? decodeEntities(am[1]) : "";
                var cb = blocksOf(v, htmlText).filter(function (x) { return x.caption && x.of.indexOf(src) >= 0; })[0];
                if (cb) { info.caption = cb.text; info.capHtml = cb.html; }
                found = true;
                return;
              }
            }
          }
          return;
        }
        if (Array.isArray(v)) { v.forEach(function (x) { walk(x, d + 1); }); return; }
        if (typeof v === "object") {
          if (v.src === src) {
            info.alt = str(v.alt);
            if (Object.prototype.hasOwnProperty.call(v, "caption") && slot.type !== "captions") info.caption = ws(htmlText(str(v.caption)));
            if (Object.prototype.hasOwnProperty.call(v, "credit")) info.credit = str(v.credit);
            found = true;
            return;
          }
          Object.keys(v).forEach(function (k) { walk(v[k], d + 1); });
        }
      })(slot.raw || [], 0);
      out.push(info);
    });
    return out;
  }

  /* ───────────────────────── model: what the sheet asks for ───────────────────────── */
  // opts: {values: [...] (per slot; default = template words), htmlText}
  function describe(slots, opts) {
    opts = opts || {};
    var vals = opts.values || valuesFromSlots(slots, opts.htmlText);
    var model = [];
    slots.forEach(function (sl, i) {
      var type = typeOf(sl);
      if (!TYPES[type]) return;
      var v = vals[i] || {};
      var orig = (opts.original || vals)[i] || v;
      var sec = { i: i, type: type, fn: sl.fn, header: TYPES[type].label, name: "", fields: fieldsFor(type, sl).map(function (f) { return Object.assign({}, f); }), help: [], values: v, original: orig, pictures: [] };
      // the name in the header: the template's own heading for the part
      var nm = type === "text" || type === "steps" || type === "captions" || type === "notes" || type === "stats" || type === "numbers" ? orig.heading
        : type === "chapter" ? orig.title
        : type === "heading" || type === "beforeafter" ? orig.text : "";
      if (type === "captions3d") {
        var prev = model[model.length - 1];
        if (prev && prev.i === i - 1 && prev.type === "heading") nm = prev.original.text;
      }
      sec.name = clip(nm || "", 60).replace(/-{3,}|#/g, "");
      // help lines (word-count targets, tips)
      if (type === "title") sec.help.push("The headline is the big line at the top. The summary sits under it.");
      if (type === "text") sec.help.push("About " + (sl.words || words(orig.body) || 80) + " words. Write the body under “Body:”. A blank line starts a new paragraph.");
      if (type === "quote") sec.help.push("The person's exact words, without quote marks.");
      if (type === "stats") sec.help.push("One number per line: the number with its unit (58%, $1.2 million), a dash, then what it counts. This part has " + (orig.items || []).length + " numbers.");
      if (type === "steps") sec.help.push((orig.items || []).length + " steps scroll past a pinned picture. One step per number; lines under a number belong to it.");
      if (type === "captions") sec.help.push((orig.items || []).length + " picture captions, in order.");
      if (type === "notes") sec.help.push((orig.items || []).length + " pins on the picture or scene, in order. Keep each short.");
      if (type === "captions3d") {
        var hasHd = (orig.items || []).some(function (x) { return x && typeof x === "object"; });
        sec.help.push((orig.items || []).length + " captions, one per camera stop, in order. Keep each under about 22 words.");
        if (hasHd) sec.help.push("First line after the number = the caption's heading; the lines under it = its text.");
        sec.help.push("You write the words; the camera and timing stay in the studio.");
      }
      if (type === "numbers") {
        sec.help.push("Write each number with its unit ($1,496 or 58%). " + (NUM_HELP[sl.style] || ""));
        sec.help.push("Leave a line as it is to keep the template's number.");
      }
      if (type === "chapter") sec.help.push("A full-screen chapter card.");
      if (type === "beforeafter") sec.help.push("The before/after pictures stay as they are in the template.");
      // pictures: Picture / Alt text / Caption / Credit (numbered when the part has several)
      var pics = type === "beforeafter" ? [] : picturesOf(sl, opts.htmlText);
      var pv = (opts.pictureValues && opts.pictureValues[i]) || null;
      pics.forEach(function (p, k) {
        var n = pics.length > 1 ? " " + (k + 1) : "";
        var cur = (pv && pv[k]) || p;
        sec.pictures.push({ k: k, src: p.src, alt: p.alt, caption: p.caption, credit: p.credit, capHtml: p.capHtml || null });
        sec.fields.push(F("pic" + k + ".src", "Picture" + n, ["picture" + n, "photo" + n, "image" + n, "picture file" + n, "file" + n].concat(pics.length === 1 ? ["picture 1", "photo 1", "image 1"] : []), { pic: k, part: "src", optional: true, val: cur.src }));
        sec.fields.push(F("pic" + k + ".alt", "Alt text" + n, ["alt text" + n, "alt" + n, "describe it" + n, "description" + n, "describe it for blind readers" + n, "alt tag" + n].concat(pics.length === 1 ? ["alt text 1", "alt 1"] : []), { pic: k, part: "alt", optional: true, val: cur.alt }));
        if (p.caption != null) sec.fields.push(F("pic" + k + ".caption", "Caption" + n, ["caption" + n, "picture caption" + n].concat(pics.length === 1 ? ["caption 1"] : []), { pic: k, part: "caption", optional: true, multi: true, val: cur.caption }));
        if (p.caption != null || p.credit != null) sec.fields.push(F("pic" + k + ".credit", "Credit" + n, ["credit" + n, "photo credit" + n, "picture credit" + n, "photographer" + n, "photo by" + n].concat(pics.length === 1 ? ["credit 1"] : []), { pic: k, part: "credit", optional: true, val: cur.credit || "" }));
      });
      if (pics.length) sec.help.push("Picture: a link (https://…) or a file in uploads/ (uploads/ferry.jpg). Leave it to keep the template's picture. Alt text describes the picture for blind readers.");
      // label lookup table
      sec.fields.forEach(function (f) {
        f.norms = [normLabel(f.label)].concat(f.al.map(normLabel)).filter(function (x, j, arr) { return x && arr.indexOf(x) === j; });
      });
      model.push(sec);
    });
    // reading order: the title card first; each set of 3D captions right after its 3D heading
    // (templates add the camera captions before the sections, so build order puts them first)
    var order = model.slice();
    var heads = order.filter(function (s) { return s.type === "heading"; });
    var caps = order.filter(function (s) { return s.type === "captions3d"; });
    if (caps.length && caps.length <= heads.length) {
      order = order.filter(function (s) { return s.type !== "captions3d"; });
      caps.forEach(function (c, k) {
        order.splice(order.indexOf(heads[k]) + 1, 0, c);
        if (heads[k].name) c.name = heads[k].name;
      });
    }
    var tc = order.filter(function (s) { return s.type === "title"; })[0];
    if (tc) order = [tc].concat(order.filter(function (s) { return s !== tc; }));
    order.forEach(function (s, p) { s.pos = p; });
    return order;
  }
  function fieldValue(sec, f, which) {
    var src = which === "original" ? sec.original : sec.values;
    if (f.pic != null) {
      var p = sec.pictures[f.pic] || {};
      if (which === "original") return f.part === "credit" ? str(p.credit) : str(p[f.part]);
      return str(f.val != null ? f.val : f.part === "credit" ? p.credit : p[f.part]);
    }
    return src[f.k];
  }

  /* ───────────────────────── line classes (shared by export and parse) ───────────────────────── */
  var BULLET_RE = /^\s*(?:[-*•◦▪▫‣●○■□–—·⁃]|•)\s+/;
  var NUM_RE = /^\s*(\d{1,3})\s*[.)]\s+(.*)$/;
  var HEADER_RE = /^\s*(?:-{3,}|#{1,6}(?=\s|[^#\s]))\s*(.*?)\s*-*\s*$/;
  var LABEL_RE = /^([^:：]{1,60})[:：](?:\s+|$)(.*)$/;
  function stripBullet(s) { return s.replace(BULLET_RE, ""); }
  function headerText(line) {
    var t = line.trim();
    if (/^-{3,}/.test(t)) return t.replace(/^-{3,}\s*/, "").replace(/\s*-{2,}\s*$/, "").trim();
    if (/^#{1,6}\s*\S/.test(t)) return t.replace(/^#{1,6}\s*/, "").replace(/\s*#+\s*$/, "").trim();
    return null;
  }
  // a header line's type: exact alias → {type}; close alias → {type, guess}
  function headerType(text) {
    var parts = /^(.*?)\s*(?:[:：·|]\s*|\s[—–]\s)(.*)$/.exec(text);
    var head = parts ? parts[1] : text, name = parts ? parts[2] : "";
    var n = normLabel(head);
    var best = null;
    Object.keys(TYPES).forEach(function (k) {
      TYPES[k].al.concat([TYPES[k].label]).forEach(function (a) {
        var na = normLabel(a);
        if (n === na && (!best || best.d > 0)) best = { type: k, d: 0 };
      });
    });
    if (!best && n) {
      Object.keys(TYPES).forEach(function (k) {
        TYPES[k].al.concat([TYPES[k].label]).forEach(function (a) {
          var na = normLabel(a), d = dist(n, na, tolerance(na));
          if (d <= tolerance(na) && (!best || d < best.d)) best = { type: k, d: d, as: a };
        });
      });
    }
    // "Text — The crossing" without a recognised type word: maybe the whole line is a name
    return best ? { type: best.type, name: ws(name), guess: best.d > 0, typed: head } : { type: null, name: ws(text), typed: head };
  }
  function matchField(sec, label, opts) {
    var n = normLabel(label);
    if (!n || n.split(" ").length > 6) return null;
    for (var i = 0; i < sec.fields.length; i++) if (sec.fields[i].norms.indexOf(n) >= 0) return { f: sec.fields[i], guess: false };
    if (opts && opts.exactOnly) return null;
    var best = null;
    sec.fields.forEach(function (f) {
      f.norms.forEach(function (a) {
        var d = dist(n, a, tolerance(a));
        if (d > 0 && d <= tolerance(a) && n.length >= 3 && (!best || d < best.d)) best = { f: f, guess: true, d: d };
      });
    });
    return best;
  }
  // would this value line be read as something other than plain text inside sec?
  function special(line, sec) {
    var t = line.trim();
    if (!t) return false;
    if (/^(\/\/|---|===|#|\(\(|\\)/.test(t)) return true;
    var s = stripBullet(t);
    var m = LABEL_RE.exec(s);
    if (m && sec && matchField(sec, m[1])) return true;
    if (sec && sec.fields.some(function (f) { return f.list; }) && (NUM_RE.test(t) || BULLET_RE.test(t))) return true;
    if (bareHeader(t, sec)) return true;
    return false;
  }
  // a Google-Docs heading typed without dashes ("Quote", "Text: The crossing"): only when it can't be a field
  function bareHeader(t, sec) {
    if (t.length > 70 || /[.!?,;]$/.test(t)) return null;
    var h = headerType(stripBullet(t));
    if (!h.type || h.guess) return null;
    var head = normLabel(h.typed);
    var isAlias = TYPES[h.type].al.concat([TYPES[h.type].label]).some(function (a) { return normLabel(a) === head; });
    if (!isAlias) return null;
    if (sec && matchField(sec, h.typed, { exactOnly: true })) return null;
    // "Headline: …", "Quote: …" are labels of that part, not headers
    if (/[:：]/.test(t) && fieldsFor(h.type, {}).some(function (f) { return [f.label].concat(f.al).some(function (a) { return normLabel(a) === head; }); })) return null;
    if (!h.name && t.split(/\s+/).length > 3) return null;
    return h;
  }

  /* ───────────────────────── export ───────────────────────── */
  function escLine(line, sec) { return special(line, sec) ? "\\" + line.trim() : line; }
  function statLine(it) {
    var v = typeof it.value === "number" ? String(it.value) : str(it.value);
    return str(it.prefix) + v + str(it.suffix) + (it.label ? " — " + it.label : "");
  }
  var HEAD_HELP = [
    "Write after each label (Headline:, Quote: …) or on the lines below it.",
    "A value ends at the next label or the next --- header ---.",
    "Lines starting with // are help; ((double brackets)) are notes.",
    "Neither is ever published. Keep the --- header --- lines.",
    "Leave a [bracket] or delete a line to keep the template's text.",
    "Bring it back: Project › New from my text (AI draft)… › From a story sheet.",
  ];
  var AI_HELP = "An AI model filled this sheet from your notes. Check every fact, name and number.";
  var END_HELP = "Anything below this line is a note for you or your editor. It is never published.";
  function toSheet(model, opts) {
    opts = opts || {};
    var L = [];
    var name = opts.title || "Template";
    L.push("=== STORY SHEET · " + name + " ===");
    L.push("// Made by Interactive Article Studio for the “" + name + "” template" + (opts.version === "2d" ? " (2D version)." : "."));
    HEAD_HELP.forEach(function (x) { L.push("// " + x); });
    if (opts.ai) L.push("// " + AI_HELP);
    model.forEach(function (sec) {
      L.push("");
      L.push("--- " + sec.header + (sec.name ? ": " + sec.name : "") + " ---");
      sec.help.forEach(function (h) { L.push("// " + h); });
      sec.fields.forEach(function (f) {
        var v = fieldValue(sec, f);
        if (f.list) {
          var items = Array.isArray(v) ? v : [];
          items.forEach(function (it, j) {
            var n = (j + 1) + ". ";
            if (f.list === "stats") { L.push(n + escItem(statLine(it || {}), sec)); return; }
            if (it && typeof it === "object") {
              L.push(n + escItem(str(it.heading), sec));
              if (ws(it.text)) splitParas(it.text).forEach(function (p) { L.push(p ? "   " + escLine(p, sec) : ""); });
              return;
            }
            L.push(n + escItem(str(it), sec));
          });
          return;
        }
        v = str(v);
        if (f.body || /\n/.test(v)) {
          L.push(f.label + ":");
          splitParas(v).forEach(function (p) { L.push(p ? escLine(p, sec) : ""); });
          if (f.body && !ws(v)) L.push("");
        } else {
          L.push(f.label + ": " + v);
        }
      });
    });
    L.push("");
    L.push("=== END ===");
    L.push("// " + END_HELP);
    L.push("");
    return L.join("\n");
  }
  // a list item's first line: it follows "1. " so only a backslash-leading text needs care
  function escItem(t, sec) { t = ws(t); return /^\\/.test(t) ? "\\" + t : t; }
  function splitParas(v) {
    var out = [];
    str(v).split(/\n\s*\n/).forEach(function (p, i) { if (i) out.push(""); out.push(ws(p)); });
    return out;
  }

  /* ───────────────────────── parse ───────────────────────── */
  function parse(text, model) {
    var res = { sections: [], notes: [], warnings: [], sheetTitle: "", stats: { lines: 0, applied: 0, guessed: 0, kept: 0, notes: 0 } };
    var src = str(text);
    if (src.length > MAX_CHARS) {
      res.warnings.push("This file is very long (" + Math.round(src.length / 1000) + " thousand characters). I read the first 2 million characters; the rest is not used.");
      src = src.slice(0, MAX_CHARS);
    }
    var lines = src.replace(/\r\n?/g, "\n").replace(/\u2028|\u2029/g, "\n").split("\n");
    res.stats.lines = lines.length;
    var helpSet = {};
    model.forEach(function (sec) { sec.help.forEach(function (h) { helpSet[normLabel(h)] = 1; }); });
    HEAD_HELP.concat([AI_HELP, END_HELP]).forEach(function (h) { helpSet[normLabel(h)] = 1; });
    // per slot state
    var bySlot = {};
    model.forEach(function (sec) { bySlot[sec.i] = { sec: sec, got: {}, how: {}, items: {}, itemHow: {}, notes: [], header: null, seen: false }; });
    var assigned = {};
    var last = -1;
    var cur = null; // { st (slot state) | null, notes: [] for unknown sections }
    var field = null, item = null, afterEnd = false, buf = null, blank = false, preamble = true;
    var unknown = null;
    function note(t, where) {
      t = ws(t);
      if (!t) return;
      if (res.notes.length < MAX_NOTES) res.notes.push({ text: clip(t, 300), where: where || (cur && cur.st ? cur.st.sec.header : "") });
      res.stats.notes++;
    }
    function startSection(h, rawText) {
      field = item = null;
      blank = false;
      preamble = false;
      if (!h.type) {
        unknown = rawText;
        cur = null;
        res.warnings.push("I didn't recognise the section “" + clip(rawText, 50) + "”. Its lines are kept as notes.");
        return;
      }
      // pick the slot: same type, name match first, else the next one in order
      var cands = model.filter(function (s) { return s.type === h.type && !assigned[s.i]; });
      // a 3D-tour header may also mean "captions3d"; a Heading may be a before/after
      if (!cands.length && h.type === "heading") cands = model.filter(function (s) { return s.type === "beforeafter" && !assigned[s.i]; });
      if (!cands.length && h.type === "beforeafter") cands = model.filter(function (s) { return s.type === "heading" && !assigned[s.i]; });
      var pick = null;
      if (h.name) {
        var nn = normLabel(h.name);
        pick = cands.filter(function (s) { return s.name && normLabel(s.name) === nn; })[0] || null;
        if (!pick) pick = cands.filter(function (s) { var a = normLabel(s.name); return a && nn.length > 4 && dist(nn, a, tolerance(a)) <= tolerance(a); })[0] || null;
      }
      if (!pick) pick = cands.filter(function (s) { return s.pos > last; })[0] || cands[0] || null;
      if (!pick) {
        unknown = rawText;
        cur = null;
        res.warnings.push("This template has no more “" + TYPES[h.type].label + "” parts, so the section “" + clip(rawText, 50) + "” is kept as notes.");
        return;
      }
      unknown = null;
      assigned[pick.i] = true;
      last = pick.pos;
      var st = bySlot[pick.i];
      st.seen = true;
      st.header = { typed: rawText, guess: !!h.guess, typedType: h.typed };
      if (h.guess) st.notes.push({ kind: "guess", text: "I read the header “" + clip(rawText, 40) + "” as “" + TYPES[pick.type].label + "”." });
      cur = { st: st };
    }
    function setField(st, f, val, how) {
      st.got[f.k] = val;
      st.how[f.k] = how || "ok";
    }
    function addLine(st, f, t) {
      if (f.list) {
        if (item == null) return false;
        var arr = st.items[item] || (st.items[item] = []);
        arr.push(t);
        return true;
      }
      var v = st.got[f.k];
      st.got[f.k] = v == null || v === "" ? t : v + "\n" + t;
      return true;
    }
    function bodyField(sec) { return sec.fields.filter(function (f) { return f.body; })[0] || null; }
    function nextItemIndex(st) {
      var ks = Object.keys(st.items).map(Number);
      return ks.length ? Math.max.apply(null, ks) + 1 : 0;
    }

    for (var li = 0; li < lines.length; li++) {
      var line = cleanLine(lines[li]);
      var t = line.trim();
      if (afterEnd) { if (!(/^\/\//.test(t) && helpSet[normLabel(t.replace(/^\/+\s*/, ""))])) note(t, "after END"); continue; }
      // sheet title / END
      if (/^={3,}/.test(t)) {
        var inner = t.replace(/^=+\s*/, "").replace(/\s*=+$/, "");
        if (/^end\b/i.test(inner)) { afterEnd = true; field = item = null; continue; }
        var tm = /story\s*sheet\s*[·:\-—–|•]*\s*(.*)$/i.exec(inner);
        if (tm) { res.sheetTitle = ws(tm[1]); continue; }
        note(t);
        continue;
      }
      // help and notes
      if (/^\/\//.test(t)) { var ht = t.replace(/^\/+\s*/, ""); if (!helpSet[normLabel(ht)] && !/^made by interactive article studio/i.test(ht)) note(ht); continue; }
      if (/^\(\(.*\)\)$/.test(t)) { note(t.slice(2, -2)); continue; }
      // a header
      var hx = headerText(t);
      if (hx != null) {
        if (!hx) { field = item = null; continue; } // a bare "---" rule
        startSection(headerType(hx), hx);
        continue;
      }
      // inline ((notes)) inside a value line: keep them as notes, out of the text
      if (/\(\([^)]*\)\)/.test(t)) {
        t.replace(/\(\(([^)]*)\)\)/g, function (m, x) { note(x); return m; });
        t = t.replace(/\s*\(\([^)]*\)\)\s*/g, " ").trim();
        if (!t) continue;
      }
      var literal = false;
      if (/^\\/.test(t)) { t = t.slice(1); literal = true; }
      var st = cur && cur.st;
      if (!st && !preamble) { note(t, unknown ? "section “" + clip(unknown, 30) + "”" : ""); continue; }
      if (!t) {
        // blank line: a paragraph break inside multi-line values; ends single-line values
        if (st && field && (field.multi || field.list)) {
          if (field.list) { if (item != null && st.items[item]) st.items[item].push(""); }
          else if (st.got[field.k] != null && st.got[field.k] !== "") st.got[field.k] += "\n";
        } else field = null;
        continue;
      }
      if (!literal) {
        // bare header (a Docs heading typed without dashes)
        var bh = (blank || li === 0 || !field || !field.multi) ? bareHeader(t, st ? st.sec : null) : null;
        if (bh && (!st || !field || !field.multi)) { startSection(bh, t); continue; }
        // label line
        var sb = stripBullet(t);
        var lm = LABEL_RE.exec(sb);
        if (lm) {
          if (preamble && !st) {
            // no header yet: try the title card, then any part with that label (first not yet filled)
            var hit = null;
            for (var mi = 0; mi < model.length && !hit; mi++) {
              var mf = matchField(model[mi], lm[1], { exactOnly: true });
              if (mf && bySlot[model[mi].i].got[mf.f.k] == null) hit = { sec: model[mi], f: mf.f };
            }
            if (hit) {
              var pst = bySlot[hit.sec.i];
              pst.seen = true;
              if (!pst.preNote) { pst.preNote = true; pst.notes.push({ kind: "guess", text: "This part had no --- header ---; I matched its labels." }); }
              setField(pst, hit.f, lm[2].trim(), "guess");
              field = hit.f; item = null;
              cur = null; // stay in the preamble
              pst._pre = true;
              res._pre = pst;
              continue;
            }
          } else if (st) {
            var inMulti = field && (field.multi || field.list) && st.got[field.k] != null;
            var mf2 = matchField(st.sec, lm[1], { exactOnly: !!inMulti });
            if (mf2 && mf2.guess && st.got[mf2.f.k] != null) mf2 = null; // a typo never overwrites a field
            if (mf2) {
              var f2 = mf2.f;
              item = null;
              field = f2;
              if (mf2.guess) st.notes.push({ kind: "guess", text: "I read “" + clip(lm[1], 30) + "” as “" + f2.label + "”." });
              if (f2.list) {
                // "Captions: first caption" → item 1
                if (lm[2].trim()) { item = nextItemIndex(st); st.items[item] = [lm[2].trim()]; st.itemHow[item] = "ok"; }
                st.how[f2.k] = mf2.guess ? "guess" : "ok";
                continue;
              }
              if (st.got[f2.k] != null && st.got[f2.k] !== "" && !mf2.guess) st.notes.push({ kind: "info", text: "“" + f2.label + "” appears twice; I used the last one." });
              setField(st, f2, lm[2].trim(), mf2.guess ? "guess" : "ok");
              continue;
            }
          }
        }
        // list item
        var lf = st ? st.sec.fields.filter(function (f) { return f.list; })[0] : null;
        if (lf) {
          var nm = NUM_RE.exec(t);
          var isB = !nm && BULLET_RE.test(t);
          if (nm || isB) {
            var idx = nm ? parseInt(nm[1], 10) - 1 : nextItemIndex(st);
            if (idx < 0) idx = 0;
            if (st.items[idx]) idx = nextItemIndex(st); // the same number twice: next free place
            item = idx;
            field = lf;
            st.items[idx] = [(nm ? nm[2] : stripBullet(t)).trim()];
            st.itemHow[idx] = "ok";
            blank = false;
            continue;
          }
        }
      }
      // plain content: continues a multi-line value; a one-line value (Headline…) that is already
      // written ends here, and the line is handled like a line without a label
      if (field && !field.multi && !field.list && ((st && ws(st.got[field.k])) || (!st && res._pre && ws(res._pre.got[field.k])))) field = null;
      if (st && field) {
        if (field.list && item == null) { note(t); continue; }
        addLine(st, field, t);
        continue;
      }
      if (res._pre && preamble && field) { addLine(res._pre, field, t); continue; }
      // orphan line: into the part's main text field if it has one and it's still empty
      if (st) {
        var bf = bodyField(st.sec);
        if (bf && (st.got[bf.k] == null || st.how[bf.k] === "orphan")) {
          if (st.got[bf.k] == null) st.notes.push({ kind: "guess", text: "Lines without a label went into “" + bf.label + "”." });
          field = bf;
          addLine(st, bf, t);
          st.how[bf.k] = "orphan";
          continue;
        }
      }
      note(t);
    }

    /* results per section, against the template's words */
    model.forEach(function (sec) {
      var st = bySlot[sec.i];
      var out = { i: sec.i, type: sec.type, header: sec.header, name: sec.name, seen: st.seen, headerGuess: st.header && st.header.guess, fields: [], notes: st.notes };
      sec.fields.forEach(function (f) {
        var orig = fieldValue(sec, f, "original");
        var r = { k: f.k, label: f.label, pic: f.pic, part: f.part, list: f.list || null, original: orig };
        if (f.list) {
          var origItems = Array.isArray(orig) ? orig : [];
          var items = [], extra = [];
          var any = false;
          Object.keys(st.items).map(Number).sort(function (a, b) { return a - b; }).forEach(function (idx) {
            var linesI = st.items[idx];
            var val = itemValue(f.list, linesI, origItems[idx]);
            if (idx >= origItems.length) { extra.push(joinItemText(linesI)); return; }
            items[idx] = val;
            any = true;
          });
          r.items = origItems.map(function (o, idx) {
            var v = items[idx];
            if (v === undefined) return { status: st.seen ? "missing" : "unseen", value: o };
            if (v && v.bad) return { status: "bad", value: o, typed: v.typed, why: v.why };
            if (itemEmpty(v)) return { status: "empty", value: o };
            if (itemPlaceholder(v) && !itemSame(v, o)) return { status: "placeholder", value: o };
            if (itemSame(v, o)) return { status: "same", value: o };
            return { status: "changed", value: v };
          });
          extra.forEach(function (x) { if (x) st.notes.push({ kind: "info", text: "This part has " + origItems.length + " " + f.label.toLowerCase() + "; I kept an extra one as a note: “" + clip(x, 60) + "”." }); });
          var ch = r.items.filter(function (x) { return x.status === "changed"; }).length;
          r.value = r.items.map(function (x) { return x.value; });
          r.status = ch ? (st.how[f.k] === "guess" ? "guess" : "changed") : any ? "same" : st.seen ? "missing" : "unseen";
          r.changedItems = ch;
        } else {
          var got = st.got[f.k];
          var how = st.how[f.k];
          if (got != null) got = finishValue(got, f);
          // a quote typed with its quote marks: the page adds its own
          if (got && f.k === "quote" && sec.type === "quote") {
            var qm = /^\s*["“”„«»'‘’]+([\s\S]*?)["“”„«»'‘’]+\s*$/.exec(got);
            if (qm && !/["“”]/.test(qm[1])) { got = qm[1].trim(); st.notes.push({ kind: "info", text: "I removed the quote marks around the quote; the page adds its own." }); }
          }
          if (got == null) { r.status = st.seen ? "missing" : "unseen"; r.value = orig; }
          else if (isNone(got) && f.optional) { r.status = ws(orig) ? "changed" : "same"; r.value = ""; r.cleared = true; }
          else if (isNone(got)) { r.status = "empty"; r.value = orig; }
          else if (!ws(got)) { r.status = ws(orig) ? "empty" : "same"; r.value = orig; }
          else if (same(got, orig)) { r.status = "same"; r.value = orig; }
          else if (isPlaceholder(got)) { r.status = "placeholder"; r.value = orig; r.typed = got; }
          else if (f.num && !numOk(got, f.num)) { r.status = "bad"; r.value = orig; r.typed = got; r.why = f.num === "series" ? "Write numbers separated by commas, like 12, 18, 24." : "I couldn't find a number in “" + clip(got, 40) + "”."; }
          else if (f.pic != null && f.part === "src" && !pictureOk(got)) { r.status = "bad"; r.value = orig; r.typed = got; r.why = "I can't use this as a picture. Write a link (https://…) or a file in uploads/, like uploads/photo.jpg."; }
          else {
            if (f.pic != null && f.part === "src") { var fixed = pictureFix(got); if (fixed !== got) { r.guessed = "I read “" + clip(got, 40) + "” as " + fixed + "."; got = fixed; how = "guess"; } }
            r.status = how === "guess" || how === "orphan" ? "guess" : "changed";
            r.value = got;
          }
        }
        out.fields.push(r);
      });
      // a new picture without its own description
      sec.pictures.forEach(function (p) {
        var s = out.fields.filter(function (x) { return x.pic === p.k && x.part === "src"; })[0];
        var a = out.fields.filter(function (x) { return x.pic === p.k && x.part === "alt"; })[0];
        if (s && (s.status === "changed" || s.status === "guess") && a && (a.status !== "changed" && a.status !== "guess" || !ws(a.value))) {
          a.warn = "The picture is new but its alt text is still the template's (or empty). Describe the new picture for blind readers.";
        }
        if (s && (s.status === "same" || s.status === "missing" || s.status === "unseen") && a && a.status === "changed" && !ws(a.value)) a.warn = "Alt text is empty.";
      });
      out.fields.forEach(function (r) {
        if (r.status === "changed") res.stats.applied++;
        else if (r.status === "guess") { res.stats.applied++; res.stats.guessed++; }
        else res.stats.kept++;
      });
      res.sections.push(out);
    });
    delete res._pre;
    var seen = res.sections.filter(function (s) { return s.seen; }).length;
    if (!seen && ws(src)) res.warnings.push("I found no sections from this template in the text. Is it a story sheet? Everything is kept as notes; nothing changes.");
    return res;
  }
  function finishValue(v, f) {
    var s = str(v).replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").trim();
    if (!f.multi) s = ws(s);
    else s = s.split(/\n\s*\n/).map(function (p) { return p.split("\n").map(function (x) { return x.trim(); }).join("\n"); }).join("\n\n");
    return s;
  }
  function joinItemText(lines) { return paraJoin(str((lines || []).join("\n")).split(/\n\s*\n/).map(function (p) { return p.replace(/\n/g, " "); })); }
  function itemValue(kind, lines, orig) {
    lines = (lines || []).slice();
    while (lines.length && !ws(lines[lines.length - 1])) lines.pop();
    if (kind === "stats") return parseStat(joinItemText(lines).replace(/\n\n/g, " "));
    if (kind === "slides" && orig && typeof orig === "object") {
      var hd = ws(lines.shift() || "");
      return { heading: hd, text: joinItemText(lines).replace(/\n\n/g, " ") };
    }
    return joinItemText(lines).replace(/\n\n/g, " ");
  }
  // "58% — car trips", "$1.2 million – budget", "80,000: riders"
  function parseStat(t) {
    var s = ws(t);
    if (!s) return "";
    if (isPlaceholder(s)) return s;
    var m = /^(.*?)\s+(?:[—–]|-{1,2}|\||:)\s+(.*)$/.exec(s) || /^(.*?)(?:[:—–|])\s*(.*)$/.exec(s);
    var numPart = m ? m[1] : s, label = m ? m[2] : "";
    var nm = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)(.*)$/.exec(numPart);
    if (!nm) return { bad: true, typed: s, why: "I couldn't find a number in “" + clip(s, 40) + "”." };
    return { value: parseFloat(nm[2].replace(/,/g, "")), prefix: nm[1], suffix: nm[3], label: ws(label) };
  }
  function itemEmpty(v) { return v === "" || v == null || (typeof v === "object" && !v.bad && !ws(v.heading) && !ws(v.text) && v.value == null); }
  function itemPlaceholder(v) { return typeof v === "string" ? isPlaceholder(v) : v && typeof v === "object" && v.value == null && isPlaceholder(ws((v.heading || "") + " " + (v.text || ""))) && !(ws(v.heading) && ws(v.text)); }
  function itemSame(a, b) {
    if (a == null || b == null) return a == b; // eslint-disable-line eqeqeq
    if (typeof a === "string" || typeof b === "string") {
      var as = typeof a === "string" ? a : ws((a.heading || "") + " " + (a.text || ""));
      var bs = typeof b === "string" ? b : ws((b.heading || "") + " " + (b.text || ""));
      return same(as, bs);
    }
    if (a.value != null || b.value != null) return Number(a.value) === Number(b.value) && same(a.prefix, b.prefix) && same(a.suffix, b.suffix) && same(a.label, b.label);
    return same(a.heading, b.heading) && same(a.text, b.text);
  }
  function pictureOk(v) {
    v = ws(v);
    if (!v || /[\s"'<>`]/.test(v)) return false;
    if (/^(javascript|vbscript|data:(?!image\/(png|jpe?g|webp|gif);))/i.test(v.replace(/[\u0000-\u001f]/g, ""))) return false;
    if (/^https?:\/\//i.test(v)) return true;
    if (/^data:image\/(png|jpe?g|webp|gif);/i.test(v)) return true;
    if (/^lib:[\w\-./]+$/i.test(v)) return true;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return false; // any other scheme
    return /\.(jpe?g|png|webp|gif|avif|svg)(\?[^#]*)?$/i.test(v) && !/(^|\/)\.\.(\/|$)/.test(v);
  }
  function pictureFix(v) {
    v = ws(v);
    if (/^(https?:|data:|lib:)/i.test(v) || v.indexOf("/") >= 0) return v;
    return "uploads/" + v; // a bare file name: the studio's uploads folder
  }

  /* ───────────────────────── result → fill for buildFromTemplate ───────────────────────── */
  function toFill(res, model) {
    var slots = [], pictures = {}, byline = {}, changed = 0, changedList = [];
    res.sections.forEach(function (rs) {
      var sec = model.filter(function (m) { return m.i === rs.i; })[0];
      if (!sec) return;
      var o = { i: sec.i, type: sec.slotType || slotTypeOf(sec) }, n = 0;
      function val(k) { return rs.fields.filter(function (f) { return f.k === k; })[0]; }
      function ok(r) { return r && (r.status === "changed" || r.status === "guess"); }
      rs.fields.forEach(function (r) {
        if (!ok(r)) return;
        if (r.pic != null) {
          var p = (pictures[sec.i] = pictures[sec.i] || []);
          var e = p.filter(function (x) { return x.k === r.pic; })[0];
          if (!e) { e = { k: r.pic, src: sec.pictures[r.pic].src }; p.push(e); }
          e[r.part] = r.value;
          if (r.part === "credit" && e.caption == null) e.caption = sec.pictures[r.pic].caption;
          changed++; changedList.push({ i: sec.i, k: r.k, value: r.value });
          return;
        }
        if (r.k === "byline") { byline[sec.i] = r.value; changed++; changedList.push({ i: sec.i, k: r.k, value: r.value }); return; }
        if (r.list === "stats") {
          o.items = r.items.map(function (x) { return x.value; });
          n++;
        } else if (r.list) {
          o.items = r.items.map(function (x) { return x.status === "changed" ? x.value : ""; });
          n++;
        } else {
          o[r.k] = r.value;
          n++;
        }
        changed += r.list ? r.changedItems || 1 : 1;
        changedList.push({ i: sec.i, k: r.k, value: r.list ? r.items.filter(function (x) { return x.status === "changed"; }).map(function (x) { return x.value; }) : r.value });
      });
      // a stats heading alone still needs the items to stay
      if (o.heading != null && sec.type === "stats" && !o.items) o.items = (sec.original.items || []).slice();
      if (n) slots.push(o);
      // the title card's byline is reset by the AI slotter; keep the template's unless changed
      if (sec.type === "title" && n && byline[sec.i] == null) byline[sec.i] = sec.original.byline;
    });
    return { slots: slots, pictures: pictures, byline: byline, changed: changed, changedList: changedList };
  }
  function slotTypeOf(sec) { return sec.type === "beforeafter" ? "heading" : sec.type; }

  // AI fill (IAS.draft._state.fill.json.slots) → values per slot (template words where the AI wrote nothing)
  function mergeFill(values, fillSlots) {
    var by = {};
    (fillSlots || []).forEach(function (f, n) { if (f && typeof f === "object") by[f.i != null ? f.i : n] = f; });
    return values.map(function (v, i) {
      var f = by[i];
      if (!f) return v;
      var o = JSON.parse(JSON.stringify(v));
      ["kicker", "title", "dek", "heading", "body", "text", "quote", "name", "role", "subtitle", "caption", "source"].forEach(function (k) {
        if (typeof f[k] === "string" && ws(f[k]) && k in o) o[k] = k === "body" ? paraJoin(str(f[k]).split(/\n\s*\n/)) : ws(f[k]);
      });
      // styled numbers: the AI writes items [{value, prefix, suffix, label, from…}]; the sheet has one line per field
      if (Array.isArray(f.items) && "n0.value" in o) {
        f.items.forEach(function (x, k) {
          if (!x || typeof x !== "object" || !(("n" + k + ".value") in o)) return;
          Object.keys(x).forEach(function (key) {
            var v = x[key], fk = "n" + k + "." + key;
            if (key === "value") { if (v != null && v !== "" && isFinite(parseFloat(str(v).replace(/,/g, "")))) o[fk] = str(x.prefix).trim() + str(v) + str(x.suffix); return; }
            if (!(fk in o) || v == null || v === "") return;
            o[fk] = Array.isArray(v) ? v.join(", ") : ws(str(v));
          });
        });
        return o;
      }
      if (Array.isArray(f.items) && Array.isArray(o.items)) {
        o.items = o.items.map(function (orig, j) {
          var x = f.items[j];
          if (x == null || x === "") return orig;
          if (orig && typeof orig === "object" && "value" in orig) {
            if (!x || typeof x !== "object") return orig;
            var nv = typeof x.value === "number" ? x.value : parseFloat(str(x.value).replace(/,/g, ""));
            return isFinite(nv) ? { value: nv, prefix: str(x.prefix).trim(), suffix: str(x.suffix), label: ws(x.label) } : orig;
          }
          if (orig && typeof orig === "object") return typeof x === "object" ? { heading: ws(x.heading), text: ws(x.text) } : { heading: orig.heading, text: ws(x) };
          return typeof x === "object" ? ws((x.heading ? x.heading + ": " : "") + (x.text || "")) : ws(x);
        });
      }
      return o;
    });
  }

  var ENGINE = {
    describe: describe, toSheet: toSheet, parse: parse, toFill: toFill, valuesFromSlots: valuesFromSlots, picturesOf: picturesOf,
    mergeFill: mergeFill, normLabel: normLabel, dist: dist, same: same, pictureOk: pictureOk, parseStat: parseStat, TYPES: TYPES,
  };
  if (isNode) { module.exports = ENGINE; return; }

  /* ═════════════════════════ browser ═════════════════════════ */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function toast(msg, kind) {
    try { if (typeof window.showNotification === "function") return window.showNotification(msg, kind || "info"); } catch (e) {}
    try { if (IAS.toast) IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
  }
  function inertText(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div");
    d.innerHTML = str(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|blockquote|figcaption)>/gi, "$&\n\n");
    return d.textContent || "";
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function getDef(id) {
    try { return IAS.templates.list({ includeHidden: true }).filter(function (d) { return d.id === id; })[0] || null; } catch (e) { return null; }
  }
  function defByTitle(t) {
    var n = normLabel(t);
    if (!n) return null;
    var list = [];
    try { list = IAS.templates.list().filter(function (d) { return !/^(ai-draft|storysheet)/.test(d.id); }); } catch (e) {}
    return list.filter(function (d) { return normLabel(d.title) === n || normLabel(d.title).replace(/ 2d version$/, "") === n.replace(/ 2d version$/, ""); })[0]
      || list.filter(function (d) { return dist(normLabel(d.title), n, 3) <= 3; })[0] || null;
  }
  var slotCache = {};
  async function slotsFor(def) {
    if (slotCache[def.id]) return slotCache[def.id];
    if (!IAS.draft || !IAS.draft.recordSlots) throw new Error("The template reader (ias-ai.js) is not loaded.");
    var s = await IAS.draft.recordSlots(def);
    slotCache[def.id] = s;
    return s;
  }
  // {def, slots, model, text}; aiFill = IAS.draft._state.fill.json (optional)
  async function sheetFor(defOrId, aiFill, version) {
    var def = typeof defOrId === "string" ? getDef(defOrId) : defOrId;
    if (!def) throw new Error("That template is not available.");
    var slots = await slotsFor(def);
    var original = valuesFromSlots(slots, inertText);
    var values = aiFill ? mergeFill(original, aiFill.slots) : original;
    var model = describe(slots, { values: values, original: original, htmlText: inertText });
    return { def: def, slots: slots, model: model, original: original, values: values, text: toSheet(model, { title: def.title, ai: !!aiFill, version: version }) };
  }
  // the model to read a sheet against: always the template's own words
  async function modelFor(def) {
    var slots = await slotsFor(def);
    var original = valuesFromSlots(slots, inertText);
    return { slots: slots, model: describe(slots, { values: original, htmlText: inertText }) };
  }

  function fileName(def) { return "story-sheet-" + str(def && def.id || "template").replace(/[^a-z0-9-]+/gi, "-") + ".txt"; }
  function download(text, name) {
    var blob = new Blob([text.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" }); // Notepad-friendly line endings
    var a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      var ta = h("textarea", { style: "position:fixed;left:-9999px;top:0" });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
  function openTab(text) {
    var url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    var a = h("a", { href: url, target: "_blank", rel: "noopener" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  /* ── .docx → text (Word / Google Docs "Download as .docx"), using the studio's own unzip ── */
  async function readDocx(file) {
    if (!IAS.xlsx || !IAS.xlsx.unzip) throw new Error("Can't open .docx files here (the unzip helper is missing). Save the document as .txt instead.");
    var z = await IAS.xlsx.unzip(await file.arrayBuffer());
    if (z.names.indexOf("word/document.xml") < 0) throw new Error("This .docx has no text part (word/document.xml).");
    var xml = new TextDecoder("utf-8").decode(await z.get("word/document.xml"));
    var out = [];
    xml.replace(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g, function (p) {
      var t = "";
      p.replace(/<w:(t|tab|br|cr)\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:t>)/g, function (m, tag, txt) {
        if (tag === "t") t += decodeEntities(txt || "");
        else if (tag === "tab") t += "\t";
        else t += "\n";
        return m;
      });
      var list = /<w:numPr>/.test(p);
      out.push((list && t.trim() && !/^\s*(\d+[.)]|[-*•])\s/.test(t) ? "• " : "") + t);
      return p;
    });
    return out.join("\n");
  }
  async function readSheetFile(file) {
    if (/\.docx$/i.test(file.name)) return readDocx(file);
    if (file.size > 20 * 1024 * 1024) throw new Error("That file is over 20 MB — too big for a story sheet.");
    return await file.text();
  }

  /* ── CSS ── */
  var CSS =
    ".ias-ss-back{position:fixed;inset:0;background:rgba(27,26,23,.55);z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".ias-ss{background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.35);width:min(820px,100%);max-height:calc(100dvh - 32px);display:flex;flex-direction:column;font:15px/1.5 'Inter Tight',Helvetica,Arial,sans-serif}" +
    ".ias-ss-head{padding:18px 22px 6px}.ias-ss-head h2{margin:0;font:600 22px/1.2 Georgia,serif}.ias-ss-head p{margin:4px 0 0;color:#5b564d;font-size:13.5px}" +
    ".ias-ss-body{padding:10px 22px;overflow:auto;flex:1}" +
    ".ias-ss textarea,.ias-dr textarea.ias-ss-mono{width:100%;min-height:340px;resize:vertical;border:1px solid var(--rule,#D9D1C3);border-radius:8px;padding:12px;font:13.5px/1.5 ui-monospace,Menlo,Consolas,monospace;background:#fffdf8;color:inherit;box-sizing:border-box}" +
    ".ias-ss-foot{display:flex;gap:10px;justify-content:flex-end;align-items:center;padding:14px 22px;border-top:1px solid var(--rule,#D9D1C3);flex-wrap:wrap}" +
    ".ias-ss-foot .ias-ss-note{margin-right:auto;font-size:12.5px;color:#5b564d}" +
    ".ias-ss button,.ias-dr button.ias-ss-btn{min-height:40px;padding:0 16px;border-radius:8px;font:600 14px/1 inherit;cursor:pointer;border:1px solid var(--ink,#1B1A17);background:transparent;color:inherit;width:auto;margin:0}" +
    ".ias-ss button.pri,.ias-dr button.ias-ss-btn.pri{background:#D6452F;border-color:#D6452F;color:#fff}.ias-ss button[disabled],.ias-dr button.ias-ss-btn[disabled]{opacity:.45;cursor:default}" +
    ".ias-dr button.ias-ss-btn[hidden],.ias-ss button[hidden]{display:none}" +
    ".ias-ss-modes{display:flex;gap:0;margin:8px 0 2px;border:1px solid var(--ink,#1B1A17);border-radius:8px;overflow:hidden;width:max-content;max-width:100%}" +
    ".ias-ss-modes label{display:flex!important;align-items:center;gap:6px;margin:0!important;padding:7px 12px;font:600 13px/1.2 inherit!important;text-transform:none!important;letter-spacing:0!important;cursor:pointer}" +
    ".ias-ss-modes label+label{border-left:1px solid var(--ink,#1B1A17)}.ias-ss-modes input{margin:0}" +
    ".ias-ss-modes label:has(input:checked){background:var(--ink,#1B1A17);color:var(--paper,#F4EFE6)}" +
    ".ias-ss-tools{display:flex;gap:8px 14px;align-items:center;flex-wrap:wrap;margin-top:10px;font-size:13.5px}" +
    ".ias-ss-link{background:none!important;border:0!important;padding:0!important;min-height:0!important;color:#1f6a74!important;text-decoration:underline;cursor:pointer;font:600 13.5px/1.3 inherit!important}" +
    ".ias-ss-link[disabled]{color:#8a857c!important;cursor:default;text-decoration:none}" +
    ".ias-dr.ias-ss-sheetmode .ias-dr-foot button:not(.ias-ss-btn):not(:last-of-type).pri,.ias-dr.ias-ss-sheetmode .ias-dr-row>div:nth-child(2),.ias-dr.ias-ss-sheetmode .ias-ss-aionly{display:none!important}" +
    ".ias-dr.ias-ss-sheetmode .ias-dr-foot button.pri:not(.ias-ss-btn){display:none!important}" +
    ".ias-dr:not(.ias-ss-sheetmode) .ias-ss-sheetonly{display:none!important}" +
    ".ias-dr.ias-ss-sheetmode .ias-ds-modes,.ias-dr.ias-ss-sheetmode .ias-fi,.ias-dr.ias-ss-sheetmode .ias-dr-samples,.ias-dr.ias-ss-sheetmode .ias-dr-count,.ias-dr.ias-ss-sheetmode .ias-dr-status:not(.ias-ss-sheetonly),.ias-dr.ias-ss-sheetmode .ias-dr-outline,.ias-dr.ias-ss-sheetmode .ias-dr-body>pre,.ias-dr.ias-ss-sheetmode .ias-ds{display:none!important}" +
    ".ias-dr.ias-ss-sheetmode #ias-dr-text{display:block!important}" +
    ".ias-ss-prev{margin:12px 0 0;border:1px solid var(--rule,#D9D1C3);border-radius:8px;background:#fffdf8;font-size:14px}" +
    ".ias-ss-prev[hidden]{display:none}" +
    ".ias-ss-sum{padding:10px 12px;border-bottom:1px solid #eee5d6}.ias-ss-sum b{font-weight:700}" +
    ".ias-ss-sec{padding:8px 12px;border-top:1px solid #eee5d6}.ias-ss-sec:first-of-type{border-top:0}" +
    ".ias-ss-sec h4{margin:0 0 4px;font:600 12px/1.3 inherit;text-transform:uppercase;letter-spacing:.04em;color:#1f6a74}" +
    ".ias-ss-row{display:flex;gap:8px;align-items:baseline;padding:1px 0}.ias-ss-ic{flex:none;width:1.3em;text-align:center;font-weight:700}" +
    ".ias-ss-ok{color:#2b7a3d}.ias-ss-q{color:#a06a00}.ias-ss-bang{color:#b23a26}.ias-ss-dim{color:#7b766c}" +
    ".ias-ss-row q{quotes:'“' '”'}" +
    ".ias-ss-notes{padding:8px 12px;border-top:1px solid #eee5d6;background:#faf6ee}.ias-ss-notes ul{margin:4px 0 0 18px;padding:0}.ias-ss-notes li{margin:1px 0;color:#5b564d}" +
    ".ias-ss-warn{padding:8px 12px;border-bottom:1px solid #eee5d6;color:#8c2a1b}" +
    ".ias-tpl-sheet{margin-top:8px}" +
    "@media (prefers-color-scheme: dark){:root:not([data-theme=light]) .ias-ss-prev,:root:not([data-theme=light]) .ias-ss textarea{background:#fffdf8;color:#1B1A17}}";
  function ensureCss() {
    if (document.getElementById("ias-ss-css")) return;
    document.head.appendChild(h("style", { id: "ias-ss-css", text: CSS }));
  }

  /* ── viewer: "Write it in a doc" ── */
  var viewer = null;
  function closeViewer() {
    if (!viewer) return;
    document.removeEventListener("keydown", viewer.onKey, true);
    viewer.back.remove();
    if (viewer.prev && viewer.prev.focus) try { viewer.prev.focus(); } catch (e) {}
    viewer = null;
  }
  // opts: {aiFill, version, onImport}
  async function openViewer(defOrId, opts) {
    opts = opts || {};
    ensureCss();
    closeViewer();
    var sh;
    try { sh = await sheetFor(defOrId, opts.aiFill, opts.version); }
    catch (e) { toast("Couldn't make a story sheet: " + (e && e.message ? e.message : e), "error"); return null; }
    var prev = document.activeElement;
    var ta = h("textarea", { "aria-label": "Story sheet text", spellcheck: "false" });
    ta.value = sh.text;
    var msg = h("span", { class: "ias-ss-note", "aria-live": "polite", text: sh.model.length + " parts · " + sh.text.split("\n").length + " lines" });
    var bCopy = h("button", { type: "button", text: "Copy" });
    var bDl = h("button", { type: "button", text: "Download .txt" });
    var bTab = h("button", { type: "button", text: "Open in a new tab" });
    var bImp = h("button", { type: "button", class: "pri", text: "Import a filled sheet…" });
    var bClose = h("button", { type: "button", text: "Close" });
    var dlg = h("div", { class: "ias-ss", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias-ss-title" }, [
      h("div", { class: "ias-ss-head" }, [
        h("h2", { id: "ias-ss-title", text: "Story sheet: " + sh.def.title }),
        h("p", { text: "Write your story in Word, Google Docs or any text editor, using the labels below. Then bring it back: Project › New from my text (AI draft)… › From a story sheet. The template's scene, camera and layout stay; its words become yours." }),
      ]),
      h("div", { class: "ias-ss-body" }, [ta]),
      h("div", { class: "ias-ss-foot" }, [msg, bClose, bCopy, bDl, bTab, bImp]),
    ]);
    var back = h("div", { class: "ias-ss-back" }, [dlg]);
    function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); closeViewer(); } }
    viewer = { back: back, prev: prev, onKey: onKey };
    bCopy.addEventListener("click", async function () { msg.textContent = (await copy(ta.value)) ? "Copied. Paste it into your document." : "Couldn't copy: select the text and press Ctrl/⌘+C."; });
    bDl.addEventListener("click", function () { download(ta.value, fileName(sh.def)); msg.textContent = "Saved " + fileName(sh.def) + " to your downloads."; });
    bTab.addEventListener("click", function () { openTab(ta.value); });
    bImp.addEventListener("click", function () {
      closeViewer();
      if (opts.onImport) return opts.onImport(sh);
      openImport(sh.def.id, "");
    });
    bClose.addEventListener("click", closeViewer);
    back.addEventListener("mousedown", function (e) { if (e.target === back) closeViewer(); });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(back);
    ta.focus();
    ta.setSelectionRange(0, 0);
    ta.scrollTop = 0;
    return sh;
  }
  // open the draft dialog in "From a story sheet" mode
  function openImport(templateId, text) {
    if (!IAS.draft || !IAS.draft.open) return;
    IAS.draft.open();
    setTimeout(function () {
      var d = document.querySelector(".ias-dr");
      if (!d) return;
      enhance(d);
      var X = d.__ss;
      if (!X) return;
      if (templateId) { X.ui.from.value = templateId; }
      X.setMode("sheet");
      if (text) { X.ui.text.value = text; X.ui.text.dispatchEvent(new Event("input")); }
      X.ui.text.focus();
    }, 0);
  }

  /* ── "What I understood" preview ── */
  var ICON = { changed: ["✓", "ias-ss-ok"], guess: ["?", "ias-ss-q"], same: ["·", "ias-ss-dim"], missing: ["!", "ias-ss-bang"], empty: ["!", "ias-ss-bang"], placeholder: ["!", "ias-ss-bang"], bad: ["!", "ias-ss-bang"], unseen: ["·", "ias-ss-dim"] };
  function shown(v) {
    if (v == null) return "";
    if (Array.isArray(v)) return v.length + " items";
    if (typeof v === "object") return v.value != null ? statLine(v) : ws((v.heading ? v.heading + " — " : "") + (v.text || ""));
    return str(v);
  }
  function listEx(r) {
    var ch = (r.items || []).map(function (x, j) { return x.status === "changed" ? (j + 1) + ". “" + clip(shown(x.value), 60) + "”" : null; }).filter(Boolean);
    return ch.length ? " — " + ch.slice(0, 3).join(" · ") + (ch.length > 3 ? " …" : "") : "";
  }
  function rowText(r) {
    var L = r.label;
    switch (r.status) {
      case "changed": return r.list ? L + ": " + r.changedItems + " of " + r.items.length + " written by you" + listEx(r) : r.cleared ? L + ": left empty, as you asked" : L + ": “" + clip(shown(r.value), 90) + "”";
      case "guess": return (r.list ? L + ": " + r.changedItems + " of " + r.items.length + " written by you" + listEx(r) : L + ": “" + clip(shown(r.value), 90) + "”") + (r.guessed ? " — " + r.guessed : " (guessed — check)");
      case "same": return L + ": same as the template";
      case "missing": return L + ": not in your sheet — the template's text stays";
      case "empty": return L + ": empty — the template's text stays";
      case "placeholder": return L + ": still a [placeholder] — the template's text stays";
      case "bad": return L + ": " + (r.why || "I couldn't use this") + " The template's stays.";
      case "unseen": return L + ": the template's text stays";
    }
    return L;
  }
  function styleCount(fillInfo) {
    try {
      if (!IAS.style || !IAS.style.check) return null;
      var n = 0, ex = [];
      fillInfo.changedList.forEach(function (c) {
        var vals = Array.isArray(c.value) ? c.value.map(shown) : [shown(c.value)];
        vals.forEach(function (v) {
          if (!ws(v) || /^(https?:|uploads\/|data:)/.test(v)) return;
          var role = c.k === "title" ? "headline" : c.k === "heading" || c.k === "text" ? "title" : c.k === "kicker" || c.k === "role" ? "label" : "body";
          var iss = IAS.style.check(v, { role: role }).filter(function (x) { return x.sev !== "info"; });
          n += iss.length;
          iss.slice(0, 2).forEach(function (x) { if (ex.length < 4) ex.push("“" + clip(x.found, 30) + "”" + (x.suggest != null && x.suggest !== "" ? " → “" + clip(x.suggest, 30) + "”" : "") + " (" + x.label + ")"); });
        });
      });
      return { n: n, ex: ex };
    } catch (e) { return null; }
  }
  function renderPreview(box, res, fillInfo, def, ai) {
    box.innerHTML = "";
    var sec = res.sections;
    var changedParts = sec.filter(function (s) { return s.fields.some(function (f) { return f.status === "changed" || f.status === "guess"; }); }).length;
    var guesses = 0, warns = 0;
    sec.forEach(function (s) { s.fields.forEach(function (f) { if (f.status === "guess") guesses++; if (f.warn || f.status === "bad") warns++; }); guesses += s.notes.filter(function (n) { return n.kind === "guess"; }).length; });
    var sum = h("div", { class: "ias-ss-sum", role: "status" });
    sum.appendChild(h("div", null, [h("b", { text: "What I understood: " }), changedParts + " of " + sec.length + " parts of “" + def.title + "” get your words" + (guesses ? ", " + guesses + " guess" + (guesses > 1 ? "es" : "") + " to check" : "") + (res.stats.notes ? ", " + res.stats.notes + " note" + (res.stats.notes > 1 ? "s" : "") + " kept (not published)" : "") + "."]));
    sum.appendChild(h("div", { class: "ias-ss-dim", text: "✓ used · ? guessed, please check · ! kept the template's text · · unchanged" }));
    var sc = styleCount(fillInfo);
    if (sc) sum.appendChild(h("div", { class: sc.n ? "ias-ss-q" : "ias-ss-ok", text: sc.n ? "House style: " + sc.n + " suggestion" + (sc.n > 1 ? "s" : "") + " in your words, e.g. " + sc.ex.join("; ") + ". They show in the Style panel after you apply." : "House style: no issues found in your words." }));
    if (ai) sum.appendChild(h("div", { class: "ias-ss-q", text: ai }));
    box.appendChild(sum);
    res.warnings.forEach(function (w) { box.appendChild(h("div", { class: "ias-ss-warn", text: "! " + w })); });
    sec.forEach(function (s) {
      var el = h("div", { class: "ias-ss-sec" }, [h("h4", { text: s.header + (s.name ? ": " + s.name : "") + (s.seen ? "" : " — not in your sheet") })]);
      var quiet = s.seen && !s.notes.length && s.fields.every(function (f) { return (f.status === "same" || (f.pic != null && (f.status === "missing" || f.status === "unseen"))) && !f.warn; });
      if (quiet) {
        el.appendChild(h("div", { class: "ias-ss-row ias-ss-dim" }, [h("span", { class: "ias-ss-ic", text: "·", "aria-hidden": "true" }), h("span", { text: "Same as the template — nothing changes here." })]));
        box.appendChild(el);
        return;
      }
      s.fields.forEach(function (f) {
        if (f.pic != null && (f.status === "unseen" || f.status === "missing" || f.status === "same") && !f.warn) return; // quiet unless touched
        if (!s.seen && f.status === "unseen") return;
        var ic = ICON[f.status] || ["·", "ias-ss-dim"];
        el.appendChild(h("div", { class: "ias-ss-row" }, [h("span", { class: "ias-ss-ic " + ic[1], text: ic[0], "aria-hidden": "true" }), h("span", { class: f.status === "same" || f.status === "unseen" ? "ias-ss-dim" : "", text: rowText(f) })]));
        if (f.warn) el.appendChild(h("div", { class: "ias-ss-row" }, [h("span", { class: "ias-ss-ic ias-ss-bang", text: "!", "aria-hidden": "true" }), h("span", { class: "ias-ss-bang", text: f.warn })]));
      });
      s.notes.forEach(function (n) {
        el.appendChild(h("div", { class: "ias-ss-row" }, [h("span", { class: "ias-ss-ic " + (n.kind === "guess" ? "ias-ss-q" : "ias-ss-dim"), text: n.kind === "guess" ? "?" : "i", "aria-hidden": "true" }), h("span", { text: n.text })]));
      });
      if (!s.seen) el.appendChild(h("div", { class: "ias-ss-row ias-ss-dim" }, [h("span", { class: "ias-ss-ic", text: "·" }), h("span", { text: "The template's words stay for this part." })]));
      box.appendChild(el);
    });
    if (res.notes.length) {
      var ul = h("ul");
      res.notes.slice(0, 60).forEach(function (n) { ul.appendChild(h("li", { text: n.text + (n.where ? " (" + n.where + ")" : "") })); });
      if (res.stats.notes > 60) ul.appendChild(h("li", { text: "… and " + (res.stats.notes - 60) + " more." }));
      box.appendChild(h("div", { class: "ias-ss-notes" }, [h("b", { text: "Notes kept (shown here, never published):" }), ul]));
    }
    box.hidden = false;
  }

  /* ── applying: build the template with the sheet's words ── */
  var pendingMark = null; // AI-written words that the reporter did not edit → "needs review"
  function escHtml(s) { return str(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function argsHookFor(fillInfo, model) {
    var by = {};
    model.forEach(function (m) { by[m.i] = m; });
    return function (fn, args, i) {
      var pics = fillInfo.pictures[i];
      if (fn === "setTitleCard" && fillInfo.byline[i] != null && args[0]) args = [Object.assign({}, args[0], { byline: fillInfo.byline[i] })].concat(args.slice(1));
      // text sections: picture captions are paragraphs after the picture; keep them (new text if changed)
      if (fn === "addSection" && args[0] === "text" && args[1] && typeof args[1].html === "string" && by[i]) {
        var html = args[1].html;
        by[i].pictures.forEach(function (pp) {
          if (!pp.capHtml) return;
          var ch = (pics || []).filter(function (x) { return x.src === pp.src; })[0];
          var block = pp.capHtml;
          if (ch && (ch.caption != null || ch.credit)) {
            var inner = escHtml(ch.caption != null ? ch.caption : pp.caption) + (ch.credit ? " (" + escHtml(ch.credit) + ")" : "");
            block = block.replace(/^(<p\b[^>]*>)[\s\S]*(<\/p>)$/i, function (m, a1, a2) { return a1 + inner + a2; });
          }
          if (html.indexOf(pp.capHtml) >= 0) { html = html.replace(pp.capHtml, function () { return block; }); return; }
          // the body was rewritten and the caption went with the old text: put it back after its picture
          var at = html.indexOf('src="' + escAttr(pp.src) + '"');
          if (at < 0) at = html.indexOf(pp.src);
          if (at < 0) return;
          var rest = html.slice(at), endM = /<\/(p|figure|div)>/i.exec(rest);
          if (!endM) return;
          var pos = at + endM.index + endM[0].length;
          html = html.slice(0, pos) + block + html.slice(pos);
        });
        if (html !== args[1].html) args = [args[0], Object.assign({}, args[1], { html: html })].concat(args.slice(2));
      }
      if (!pics || !pics.length) return args;
      pics.forEach(function (p) {
        var src = p.src, repl = p.newSrc;
        args = (function sw(v, d) {
          if (d > 7 || v == null) return v;
          if (typeof v === "string") {
            if (repl && v === src) return repl;
            if (v.indexOf("<img") >= 0) return v.replace(/<img\b[^>]*>/gi, function (tag) {
              var sm = /\ssrc="([^"]*)"/i.exec(tag);
              if (!sm || decodeEntities(sm[1]) !== src) return tag;
              var t2 = tag;
              if (repl) t2 = t2.replace(sm[0], ' src="' + escAttr(repl) + '"');
              if (p.alt != null) t2 = /\salt="[^"]*"/i.test(t2) ? t2.replace(/\salt="[^"]*"/i, ' alt="' + escAttr(p.alt) + '"') : t2.replace(/<img/i, '<img alt="' + escAttr(p.alt) + '"');
              return t2;
            });
            return v;
          }
          if (Array.isArray(v)) return v.map(function (x) { return sw(x, d + 1); });
          if (typeof v === "object") {
            var o = {};
            Object.keys(v).forEach(function (k) { o[k] = sw(v[k], d + 1); });
            if (v.src === src) {
              if (repl) o.src = repl;
              if (p.alt != null) o.alt = p.alt;
              if (p.caption != null || p.credit != null) {
                var cap = p.caption != null ? p.caption : str(v.caption);
                if (p.credit) { o.credit = p.credit; cap = ws(cap + " (" + p.credit + ")"); }
                o.caption = cap;
              }
            }
            return o;
          }
          return v;
        })(args, 0);
      });
      return args;
    };
  }
  function escAttr(s) { return str(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  // ias:change {source:"template", template:"storysheet-tpl"} fires before the undo capture: marks land in the same step
  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (!d || d.source !== "template" || d.template !== "storysheet-tpl") return;
    var pm = pendingMark;
    pendingMark = null;
    if (!pm || !pm.texts.length) return;
    var secs = [];
    try { secs = (typeof articleStructure !== "undefined" && articleStructure && articleStructure.sections) || []; } catch (er) {} // eslint-disable-line no-undef
    var keys = pm.texts.map(function (x) { return quotesPlain(ws(x)).toLowerCase(); }).filter(function (x) { return x.length >= 8; });
    var n = 0;
    secs.forEach(function (sec) {
      if (!sec || typeof sec !== "object") return;
      var txt = "";
      try { txt = quotesPlain(ws(inertText(String(sec.content || "")) + " " + (sec.title || "") + " " + (sec.data ? JSON.stringify(sec.data) : ""))).toLowerCase(); } catch (er) {}
      if (!keys.some(function (k) { return txt.indexOf(k) >= 0; })) return;
      sec.ai = { text: true, pictures: false, model: pm.model || "Gemma 4", source: "AI draft via story sheet (words not edited by the reporter)", at: new Date().toISOString(), review: "needs", reviewedBy: null, reviewedAt: null };
      n++;
    });
    pm.marked = n;
    lastMarked = n;
  });
  var lastMarked = 0;

  async function applySheet(def, text, opts) {
    opts = opts || {};
    var m = await modelFor(def);
    var res = parse(text, m.model);
    var fi = toFill(res, m.model);
    // pictures: {k, src, src(new)…} → {src (template), newSrc, alt, caption, credit}
    Object.keys(fi.pictures).forEach(function (i) {
      fi.pictures[i] = fi.pictures[i].map(function (p) {
        var sec = m.model.filter(function (x) { return x.i === +i; })[0];
        var orig = sec.pictures[p.k];
        return { src: orig.src, newSrc: p.src !== orig.src ? p.src : null, alt: p.alt != null ? p.alt : null, caption: p.caption != null ? p.caption : null, credit: p.credit != null ? p.credit : null };
      });
    });
    if (!fi.changed) { toast("Nothing in the sheet differs from the template, so nothing changed.", "info"); return false; }
    // AI words the reporter did not touch keep the "needs review" label
    pendingMark = null;
    if (opts.aiValues) {
      var texts = [];
      fi.changedList.forEach(function (c) {
        var av = opts.aiValues[c.i] && opts.aiValues[c.i][c.k];
        if (av == null) return;
        if (Array.isArray(c.value)) c.value.forEach(function (v) { var sv = shown(v); if ((Array.isArray(av) ? av.map(shown) : []).some(function (a) { return same(a, sv); })) texts.push(sv.split(" — ")[0]); });
        else if (same(shown(av), shown(c.value))) texts.push(paraFirst(shown(c.value)));
      });
      pendingMark = { texts: texts, model: opts.model };
    }
    var ok = await IAS.draft.buildFromTemplate(def, { slots: fi.slots }, {
      mode: opts.mode === "2d" ? "2d" : undefined,
      id: "storysheet-tpl",
      description: "Written in a story sheet for the “" + def.title + "” template.",
      argsHook: argsHookFor(fi, m.model),
    });
    if (ok !== false) {
      setTimeout(function () { try { IAS.style && IAS.style.run && IAS.style.run(); } catch (e) {} }, 600);
      var aiNote = opts.aiValues ? (lastMarked ? " " + lastMarked + " section" + (lastMarked > 1 ? "s" : "") + " with AI words you didn't edit are marked “needs review”." : " Every AI part was edited by you, so nothing is marked as AI.") : " Your words are marked as written by you (not AI).";
      toast("Built from your story sheet: " + fi.changed + " change" + (fi.changed > 1 ? "s" : "") + "." + aiNote + " Ctrl/⌘+Z undoes it.", "success");
    }
    return ok;
  }
  function paraFirst(s) { return str(s).split(/\n\s*\n/)[0].slice(0, 200); }

  /* ── draft dialog: "From a story sheet", "Write it in a doc instead", "Draft as a story sheet" ── */
  function enhance(dlg) {
    if (!dlg || dlg.__ss) return;
    var ui = IAS.draft && IAS.draft._ui ? IAS.draft._ui() : null;
    if (!ui || !ui.text || !dlg.contains(ui.text)) return;
    ensureCss();
    var X = { ui: ui, mode: "ai", aiText: "", sheetText: "", ai: null, parsed: null };
    dlg.__ss = X;
    var head = dlg.querySelector(".ias-dr-head");
    var body = dlg.querySelector(".ias-dr-body");
    var foot = dlg.querySelector(".ias-dr-foot");
    var label = body.querySelector('label[for="ias-dr-text"]');
    var labelText = label ? label.textContent : "Your text";
    var placeholder = ui.text.getAttribute("placeholder") || "";
    // mode switch
    var rAI = h("input", { type: "radio", name: "ias-ss-mode", value: "ai" });
    var rSheet = h("input", { type: "radio", name: "ias-ss-mode", value: "sheet" });
    rAI.checked = true;
    var modes = h("div", { class: "ias-ss-modes", role: "radiogroup", "aria-label": "How to make the article" }, [
      h("label", null, [rAI, "AI draft from my text"]),
      h("label", null, [rSheet, "From a story sheet"]),
    ]);
    if (head) head.appendChild(modes);
    // tools row under "Start from"
    var bDoc = h("button", { type: "button", class: "ias-ss-link ias-ss-btn", text: "📝 Write it in a doc instead", title: "Get a story sheet for the chosen template: fill it in Word or Google Docs, then bring it back here" });
    var cbSheet = h("input", { type: "checkbox", id: "ias-ss-asheet" });
    cbSheet.checked = lsGet("ias.storysheet.aiSheet") === "1";
    var cbLabel = h("label", { class: "ias-dr-check ias-ss-aionly", for: "ias-ss-asheet", style: "margin:0" }, [cbSheet, " Draft as a story sheet (check and edit the words before building)"]);
    var fileIn = h("input", { type: "file", accept: ".txt,.md,.markdown,.text,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document", hidden: true });
    var bFile = h("button", { type: "button", class: "ias-ss-link ias-ss-btn ias-ss-sheetonly", text: "Open a sheet file… (.txt, .md, .docx)" });
    var bCopy = h("button", { type: "button", class: "ias-ss-link ias-ss-btn ias-ss-sheetonly", text: "Copy sheet" });
    var bDl = h("button", { type: "button", class: "ias-ss-link ias-ss-btn ias-ss-sheetonly", text: "Download .txt" });
    var bBack = h("button", { type: "button", class: "ias-ss-link ias-ss-btn ias-ss-sheetonly", text: "Back to my notes", hidden: true });
    var tools = h("div", { class: "ias-ss-tools" }, [bDoc, cbLabel, bFile, fileIn, bCopy, bDl, bBack]);
    var row = body.querySelector(".ias-dr-row");
    if (row && row.parentNode) row.parentNode.insertBefore(tools, row.nextSibling); else body.appendChild(tools);
    var note = h("div", { class: "ias-dr-status ias-ss-sheetonly", role: "status", "aria-live": "polite", hidden: true });
    var prev = h("div", { class: "ias-ss-prev ias-ss-sheetonly", hidden: true, "aria-label": "What I understood" });
    body.appendChild(note);
    body.appendChild(prev);
    // footer buttons for sheet mode
    var bRead = h("button", { type: "button", class: "pri ias-ss-btn ias-ss-sheetonly", text: "Read the sheet" });
    var bApply = h("button", { type: "button", class: "pri ias-ss-btn ias-ss-sheetonly", text: "Apply to the template", hidden: true });
    foot.appendChild(bRead);
    foot.appendChild(bApply);
    var footNote = foot.querySelector(".ias-dr-note");
    var footNoteText = footNote ? footNote.textContent : "";

    function say(msg, err) { note.hidden = !msg; note.className = "ias-dr-status ias-ss-sheetonly" + (err ? " err" : ""); note.textContent = msg || ""; }
    function chosenDef() {
      var v = ui.from.value;
      return v && v !== "auto" && v !== "text" ? getDef(v) : null;
    }
    function updDoc() {
      var ok = !!chosenDef();
      bDoc.disabled = false;
      bDoc.title = ok ? "Get a story sheet for “" + chosenDef().title + "”" : "Pick a template under “Start from” first";
      cbSheet.disabled = ui.from.value === "text";
      cbLabel.title = cbSheet.disabled ? "Story sheets need a template (not “Text article”)" : "";
    }
    function setMode(m) {
      if (m === X.mode) return;
      if (m === "sheet") { X.aiText = ui.text.value; ui.text.value = X.sheetText; }
      else { X.sheetText = ui.text.value; ui.text.value = X.aiText; }
      X.mode = m;
      rAI.checked = m === "ai"; rSheet.checked = m === "sheet";
      dlg.classList.toggle("ias-ss-sheetmode", m === "sheet");
      ui.text.classList.toggle("ias-ss-mono", m === "sheet");
      if (label) label.textContent = m === "sheet" ? "Your story sheet" : labelText;
      ui.text.setAttribute("placeholder", m === "sheet" ? "Paste a filled story sheet here, or open a .txt / .md / .docx file. Need a blank one? Pick a template under “Start from” and click “Write it in a doc instead”." : placeholder);
      if (footNote) footNote.textContent = m === "sheet" ? "Your words, your responsibility: check names, quotes and numbers." : footNoteText;
      if (m === "ai") { prev.hidden = true; bApply.hidden = true; say(""); }
      ui.text.dispatchEvent(new Event("input"));
      updRead();
    }
    X.setMode = setMode;
    function updRead() { bRead.disabled = !ws(ui.text.value); }
    rAI.addEventListener("change", function () { if (rAI.checked) setMode("ai"); });
    rSheet.addEventListener("change", function () { if (rSheet.checked) setMode("sheet"); });
    ui.text.addEventListener("input", function () { updRead(); if (X.mode === "sheet") { bApply.hidden = true; X.parsed = null; bRead.classList.add("pri"); bRead.textContent = "Read the sheet"; } });
    ui.from.addEventListener("change", function () { updDoc(); bApply.hidden = true; X.parsed = null; });
    cbSheet.addEventListener("change", function () { try { localStorage.setItem("ias.storysheet.aiSheet", cbSheet.checked ? "1" : "0"); } catch (e) {} });
    bDoc.addEventListener("click", function () {
      var def = chosenDef();
      if (!def) { (X.mode === "sheet" ? say : function (m) { say(m); note.hidden = false; note.classList.remove("ias-ss-sheetonly"); })("Pick a template under “Start from” first, then click “Write it in a doc instead”."); ui.from.focus(); return; }
      openViewer(def, { version: versionVal(), onImport: function () { IAS.draft.open(); setMode("sheet"); ui.text.focus(); } });
    });
    bFile.addEventListener("click", function () { fileIn.click(); });
    fileIn.addEventListener("change", async function () {
      var f = fileIn.files && fileIn.files[0];
      fileIn.value = "";
      if (!f) return;
      try {
        var t = await readSheetFile(f);
        ui.text.value = t;
        ui.text.dispatchEvent(new Event("input"));
        say("Read " + f.name + " (" + t.split("\n").length + " lines). Click “Read the sheet”.");
      } catch (e) { say("Couldn't open " + f.name + ": " + (e && e.message ? e.message : e), true); }
    });
    bCopy.addEventListener("click", async function () { say((await copy(ui.text.value)) ? "Copied. Paste it into your document." : "Couldn't copy: select the text and press Ctrl/⌘+C."); });
    bDl.addEventListener("click", function () { var d = chosenDef(); download(ui.text.value, fileName(d)); say("Saved " + fileName(d) + " to your downloads."); });
    bBack.addEventListener("click", function () { setMode("ai"); });
    function versionVal() { var v = dlg.querySelector("#ias-dr-version"); return v && v.value === "2d" ? "2d" : "3d"; }

    async function read() {
      var text = ui.text.value;
      var def = chosenDef();
      // the sheet names its template: use it when "Start from" doesn't say
      var tm = /^\s*={3,}\s*story\s*sheet\s*[·:\-—–|•]*\s*(.*?)\s*=*\s*$/im.exec(text.slice(0, 4000));
      var named = tm ? defByTitle(tm[1]) : null;
      var warnOther = "";
      if (!def && named) { def = named; ui.from.value = named.id; updDoc(); }
      else if (def && named && named.id !== def.id) warnOther = "This sheet was made for “" + named.title + "”, but “Start from” says “" + def.title + "”. I read it against “" + def.title + "”; switch “Start from” if that's wrong.";
      if (!def) { say("Which template is this sheet for? Pick it under “Start from”.", true); ui.from.focus(); return; }
      say("Reading the sheet…");
      try {
        var m = await modelFor(def);
        var res = parse(text, m.model);
        if (warnOther) res.warnings.unshift(warnOther);
        var fi = toFill(res, m.model);
        var aiMsg = "";
        if (X.ai && X.ai.def.id === def.id) {
          var edited = 0, kept = 0;
          fi.changedList.forEach(function (c) {
            var av = X.ai.values[c.i] && X.ai.values[c.i][c.k];
            if (av == null) return;
            if (Array.isArray(c.value)) { var avs = Array.isArray(av) ? av.map(shown) : []; c.value.forEach(function (v) { if (avs.some(function (a) { return same(a, shown(v)); })) kept++; else edited++; }); }
            else if (same(shown(av), shown(c.value))) kept++; else edited++;
          });
          aiMsg = "AI wrote this sheet. " + kept + " AI part" + (kept === 1 ? "" : "s") + " you didn't edit will be marked “needs review”; " + edited + " part" + (edited === 1 ? "" : "s") + " you changed count as yours. (Matched by text: check the review labels after applying.)";
        }
        X.parsed = { def: def, text: text };
        renderPreview(prev, res, fi, def, aiMsg);
        say(fi.changed ? "Check what I understood, then click “Apply to the template”. The version is " + (versionVal() === "2d" ? "2D (pictures, no 3D)" : "3D scene") + "." : "Nothing in the sheet differs from the template yet.", false);
        bApply.hidden = !fi.changed;
        bRead.classList.toggle("pri", !fi.changed);
        bRead.textContent = fi.changed ? "Read again" : "Read the sheet";
        if (fi.changed) bApply.focus({ preventScroll: true });
        try { body.scrollTop = Math.max(0, prev.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8); } catch (e) {}
      } catch (e) {
        console.error("[IAS.storysheet]", e);
        say("Couldn't read the template: " + (e && e.message ? e.message : e), true);
      }
    }
    bRead.addEventListener("click", read);
    bApply.addEventListener("click", async function () {
      if (!X.parsed) return;
      if (X.parsed.text !== ui.text.value) { await read(); return; }
      var def = X.parsed.def, text = X.parsed.text, mode = versionVal();
      var ai = X.ai && X.ai.def.id === def.id ? X.ai : null;
      IAS.draft.close();
      await applySheet(def, text, { mode: mode, aiValues: ai ? ai.values : null, model: ai ? ai.model : null });
    });

    // "Draft as a story sheet": when the AI fill is ready, show it as a sheet instead of building
    var mo = new MutationObserver(function () {
      if (!cbSheet.checked || ui.create.hidden || X.mode !== "ai") return;
      var st = IAS.draft._state;
      var fill = st && st.fill;
      if (!fill || !fill.def || fill.__ssDone) return;
      fill.__ssDone = true;
      (async function () {
        try {
          var sh = await sheetFor(fill.def, fill.json, versionVal());
          // AI values per slot/field (to tell AI words from the reporter's edits later)
          var av = {};
          sh.model.forEach(function (sec) {
            var o = {};
            sec.fields.forEach(function (f) { if (f.pic == null) { var v = sec.values[f.k], ov = sec.original[f.k]; if (JSON.stringify(v) !== JSON.stringify(ov)) o[f.k] = v; } });
            av[sec.i] = o;
          });
          var key = (IAS.ai && IAS.ai.loaded && IAS.ai.loaded()) || lsGet("ias.draft.model") || "";
          X.ai = { def: fill.def, values: av, model: key ? "Gemma 4 " + key.toUpperCase() : "Gemma 4" };
          X.sheetText = sh.text;
          ui.from.value = fill.def.id;
          setMode("sheet");
          bBack.hidden = false;
          prev.hidden = true;
          say("The AI filled the story sheet for “" + fill.def.title + "”. Edit it here, or Copy / Download it to work in a doc and paste it back. Then click “Read the sheet”. Pictures are not drawn in this mode; the template's stay unless you change them.");
          ui.text.scrollTop = 0;
          ui.text.focus();
        } catch (e) {
          console.error("[IAS.storysheet] AI sheet", e);
        }
      })();
    });
    mo.observe(ui.create, { attributes: true, attributeFilter: ["hidden"] });
    updDoc();
    updRead();
  }
  // the draft dialog is created on demand: enhance it when it appears
  function watch() {
    var bo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (n.nodeType === 1 && n.classList && n.classList.contains("ias-dr-back")) { var d = n.querySelector(".ias-dr"); if (d) enhance(d); }
        });
      });
    });
    bo.observe(document.body, { childList: true });
  }
  if (document.body) watch(); else document.addEventListener("DOMContentLoaded", watch);

  // template gallery detail view (ias-start.js): a button under "Use this template"
  function detailButton(def) {
    var b = h("button", { type: "button", class: "ias-btn-ghost ias-tpl-sheet", text: "📝 Write it in a doc (story sheet)…", title: "A plain-text brief with this template's headings and labels: fill it in Word or Google Docs, then bring it back" });
    b.addEventListener("click", function () { openViewer(def.id, { version: lsGet("ias.tpl.version") === "2d" ? "2d" : "3d" }); });
    return b;
  }

  IAS.storysheet = Object.assign({}, ENGINE, {
    sheetFor: sheetFor, modelFor: modelFor, openViewer: openViewer, closeViewer: closeViewer, openImport: openImport,
    applySheet: applySheet, readDocx: readDocx, detailButton: detailButton, _enhance: enhance,
  });
})(typeof window !== "undefined" ? window : this);
