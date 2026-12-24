/* templates/simple2d.js — shared helper for the simple 2D versions of templates (IAS.simple2d).
 *
 * A template's build2d(api, ctx) rebuilds the 2D article as a short, obvious list of blocks:
 *   title card (with picture) → intro → the main interactive → supporting block(s) → closing.
 * Every text is a [bracketed] instruction that says what to write (the studio counts brackets as
 * "placeholders left"); every block is one that the visual block editor can edit. Template pictures
 * are placeholders: the studio marks them "Replace this picture" by itself (2D-BLOCKS.md, Changes 5),
 * so nothing is drawn onto the pictures here.
 *
 * Pictures are NAMED SLOTS (hero, closing, main, parts, before, after, event1…). A slot reads its
 * picture from templates/2D-PICTURES.json when that file has an entry for this template and slot:
 *   { "<template id>": { "<slot>": { "src": "2d/hero.webp", "alt": "…", "credit": "…",
 *                                     "caption"?: "…", "hotspots"?: [{x, y}, …], "points"?: [{x, y}, …] } } }
 * (src relative to templates/<id>/, or "templates/…", "uploads/…", http(s), data:image/*).
 * Without an entry the template's own fallback picture is used (a drawing, a still of the 3D scene,
 * or a plain placeholder), so new pictures drop in without touching the templates.
 *
 *   var S = IAS.simple2d(api, ctx, "template-id");
 *   S.filled                          // true for AI drafts / story sheets: keep their words
 *   S.clear()                         // remove everything between the title card and the closing
 *   await S.title({kicker, title, dek, byline}, hint)   // title card text + its picture (slot "hero")
 *   await S.closing(lastLineHtml, hint)                 // closing text + its picture (slot "closing")
 *   S.text(title, html, {from: n})    // plain text section; in filled mode the n-th text section
 *                                     // that build() made (its drafted words) is used instead
 *   S.block(name, data, title, intro) // an interactive block, before the closing
 *   await S.pic(slot, fallback, hint) // → {src, alt, credit, caption, hotspots, points, json}
 *                                     //   fallback: src | Promise<src> | function → src/Promise
 *   S.spots(pic, spots) / S.points(pic, points)  // x/y from the JSON entry (by index), else unchanged
 *   await S.drawing(svg)              // inline SVG drawing → picture (data:image/webp; no script survives)
 *   await S.blank(label)              // plain placeholder picture
 *   await S.still(pose, opts)         // a still of the template's 3D scene (null if it fails)
 *   await S.mark(src)                 // kept for old calls: returns src unchanged
 *   S.old / S.texts                   // the sections before clear() / the plain text ones among them
 * Load order: templates/index.js loads this before the template files. Plain JavaScript.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});

  var ALT = "[Describe this picture for readers who cannot see it]";
  var CREDIT = "Photo: [Photographer or agency]";

  function isPlainText(s) {
    return !!(s && s.type === "article" && !s.layout && !s.iasTitleCard && !s.iasClosing && !s.iasFrom3D);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  /* ── templates/2D-PICTURES.json (loaded once; a missing file = no entries) ── */
  var pictures = null;
  function loadPictures() {
    if (pictures) return pictures;
    pictures = fetch("templates/2D-PICTURES.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (j) { return j && typeof j === "object" ? j : {}; });
    return pictures;
  }
  function resolveSrc(id, src) {
    src = String(src || "");
    if (!src || /^(data:|https?:|blob:|\/|templates\/|uploads\/)/i.test(src)) return src;
    return "templates/" + id + "/" + src.replace(/^\.\//, "");
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { reject(new Error("picture failed to load")); };
      im.src = src;
    });
  }

  /** Inline SVG drawing → picture (drawn into a canvas, so no script can survive) → data:image/webp. */
  async function drawing(svg) {
    svg = String(svg || "");
    // give the drawing a pixel size (1600 wide) so the picture is sharp, from its viewBox
    var m = /<svg\b[^>]*\bviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i.exec(svg);
    if (m && !/<svg\b[^>]*\swidth=/i.test(svg)) {
      var vw = +m[1], vh = +m[2], W0 = 1600;
      svg = svg.replace(/<svg\b/i, '<svg width="' + W0 + '" height="' + Math.round((W0 * vh) / vw) + '"');
    }
    var src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    try {
      var im = await loadImage(src);
      var w = im.naturalWidth || 1600, h = im.naturalHeight || 1000, k = Math.min(1, 1600 / w);
      var c = document.createElement("canvas");
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL("image/webp", 0.85);
    } catch (e) {
      console.warn("[simple2d] drawing: " + (e && e.message));
      return src;
    }
  }

  /** A plain placeholder picture: the blocks runtime's own ("Your picture here"), else a drawn frame. */
  async function blank(label) {
    try { if (IAS.blocks2d && IAS.blocks2d.placeholderPicture) return IAS.blocks2d.placeholderPicture(label || "Your picture here"); } catch (e) {}
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><rect width="1600" height="1000" fill="#e9e2d5"/>' +
      '<g transform="translate(690,380)" fill="none" stroke="#9b907f" stroke-width="10" stroke-linejoin="round">' +
      '<rect x="0" y="0" width="220" height="170" rx="16"/><circle cx="62" cy="52" r="20"/><path d="M14 150 L84 88 L130 126 L160 100 L206 150"/></g></svg>';
    return drawing(svg);
  }

  // kept for templates written against the first version (which burned a label into the picture)
  async function mark(src) { return src; }

  function altFor(hint) {
    return hint ? "[Describe this picture for blind readers. Suggested: " + String(hint).replace(/[\[\]]/g, "").replace(/\.\s*$/, "") + "]" : ALT;
  }

  IAS.simple2d = function (api, ctx, id) {
    ctx = ctx || {};
    var secs = ctx.sections || [];
    var filled = !!(ctx.filled || (api && api.url && api.url.name === "urlOf"));
    var old = secs.slice();
    var texts = old.filter(isPlainText);
    var style = texts[0] || null;
    id = id || "";

    function titleCard() { return secs[0] && secs[0].iasTitleCard ? secs[0] : null; }
    function closingIndex() { for (var i = secs.length - 1; i >= 0; i--) if (secs[i] && secs[i].iasClosing) return i; return -1; }
    function closingSec() { var i = closingIndex(); return i >= 0 ? secs[i] : null; }
    function insertAt() { var i = closingIndex(); return i >= 0 ? i : secs.length; }

    function clear() {
      var a = titleCard() ? 1 : 0;
      var b = closingIndex();
      if (b < 0) b = secs.length;
      if (b > a) secs.splice(a, b - a);
    }

    /** A named picture slot: the 2D-PICTURES.json entry, else the fallback. */
    async function pic(slot, fallback, hint) {
      var all = await loadPictures();
      var e = (all[id] && all[id][slot]) || null;
      if (e && e.src) {
        return {
          slot: slot, json: true, src: resolveSrc(id, e.src), alt: e.alt || altFor(hint), credit: e.credit || CREDIT,
          caption: e.caption || "", hotspots: Array.isArray(e.hotspots) ? e.hotspots : null, points: Array.isArray(e.points) ? e.points : null,
        };
      }
      var src = typeof fallback === "function" ? fallback() : fallback;
      try { src = await src; } catch (err) { console.warn("[simple2d] picture " + slot + ": " + (err && err.message)); src = null; }
      if (!src) src = await blank();
      return { slot: slot, json: false, src: src, alt: altFor(hint), credit: CREDIT, caption: "", hotspots: null, points: null };
    }
    function moveXY(list, from) {
      if (!Array.isArray(list) || !Array.isArray(from)) return list;
      return list.map(function (s, i) {
        var f = from[i];
        if (!f || !isFinite(+f.x) || !isFinite(+f.y)) return s;
        var o = {}; for (var k in s) o[k] = s[k];
        o.x = +f.x; o.y = +f.y;
        return o;
      });
    }
    function spots(p, list) { return moveXY(list, p && p.hotspots); }
    function points(p, list) { return moveXY(list, p && (p.points || p.hotspots)); }

    // title card / closing media: {type:"image", src, alt, caption (= printed line), credit}
    async function setMedia(m, slot, hint) {
      if (!m || m.type !== "image" || !m.src) return;
      var keepDrafted = filled && m.alt && !/^(Opening|Last) view of the story$/.test(m.alt);
      var p = await pic(slot, m.src, hint);
      m.src = p.src;
      if (keepDrafted && !p.json) return; // an AI draft's own picture: leave its words alone
      m.alt = p.alt;
      m.credit = p.credit;
      m.caption = p.caption ? p.caption + " " + p.credit : p.credit;
    }

    async function title(o, hint) {
      var tc = titleCard();
      if (!tc) return;
      if (!filled && o) {
        var html = "";
        if (o.kicker) html += "<p><strong>" + esc(String(o.kicker).toUpperCase()) + "</strong></p>";
        if (o.dek) html += "<p><em>" + esc(o.dek) + "</em></p>";
        if (o.byline) html += "<p>" + esc(o.byline) + "</p>";
        tc.title = o.title || tc.title;
        tc.content = html;
      }
      await setMedia(tc.tc && tc.tc.media, "hero", hint);
      // a template drawing explains the story: headline below it, so nothing covers it
      var mm = tc.tc && tc.tc.media;
      if (mm && mm.type === "image" && /templates\/[\w-]+\/2d\/[\w-]+-drawn\.webp$|templates\/civic-[\w-]+\/img\/[\w-]+\.\w+$/.test(mm.src || "")) tc.tc.mode = "below";
    }

    async function closing(html, hint) {
      var c = closingSec();
      if (!c) return;
      if (!filled && html) c.content = window.IAS && IAS.sanitizeHTML ? IAS.sanitizeHTML(html) : html;
      await setMedia(c.closingMedia, "closing", hint);
    }

    function text(t, html, o) {
      o = o || {};
      var src = filled && o.from != null ? texts[o.from] : null;
      var sec = {
        type: "article",
        title: src ? src.title : t || "",
        content: src ? src.content : window.IAS && IAS.sanitizeHTML ? IAS.sanitizeHTML(html || "") : html || "",
        bgColor: (style && style.bgColor) || "#ffffff",
        minHeight: 100,
      };
      if (style && style.motionStyle) sec.motionStyle = style.motionStyle;
      if (style && style.motionSpeed) sec.motionSpeed = style.motionSpeed;
      if (style && style.motionIntensity) sec.motionIntensity = style.motionIntensity;
      if (style && style.anim) sec.anim = JSON.parse(JSON.stringify(style.anim));
      var at = insertAt();
      secs.splice(at, 0, sec);
      return at;
    }

    function block(name, data, t, intro, o) {
      o = o || {};
      var opt = { title: t || "", content: intro || "" };
      if (o.background) opt.background = o.background;
      return api.blocks2d.add(name, data, opt);
    }

    async function still(pose, opts) {
      try { return (await ctx.still(pose, opts)) || null; } catch (e) { console.warn("[simple2d] still failed", e); return null; }
    }

    return {
      filled: filled, old: old, texts: texts, id: id,
      clear: clear, title: title, closing: closing, text: text, block: block,
      pic: pic, spots: spots, points: points,
      mark: mark, drawing: drawing, blank: blank, still: still,
      ALT: ALT, CREDIT: CREDIT,
    };
  };
  IAS.simple2d.mark = mark;
  IAS.simple2d.drawing = drawing;
  IAS.simple2d.blank = blank;
  IAS.simple2d.pictures = loadPictures;
  // tests / tools: use this object instead of templates/2D-PICTURES.json (null = load the file again)
  IAS.simple2d.usePictures = function (json) { pictures = json ? Promise.resolve(json) : null; };
  IAS.simple2d.ALT = ALT;
  IAS.simple2d.CREDIT = CREDIT;
})();
