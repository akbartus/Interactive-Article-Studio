/* ias-check.js — "Before you publish" check + "Fix placeholders" mode (editor only, plain JS).
 *
 * IAS.check
 *   .summary()          -> { placeholders:[{sectionId, section, field, text}], headline:{text, bracketed, missing},
 *                            templatePictures:[{sectionId, section, key, label}], missingAlt:[…], staleAlt:[…],
 *                            emptySections:[{sectionId, section, title}], bylineMissing, dateMissing,
 *                            slidesWithoutCamera:[layout-check issues], layout:{count, text, issues, checking},
 *                            must:[item], worth:[item], ready, is2D }
 *                          item = {id, kind, title, detail, count, sub:[{label, fix()}], fix()}
 *   .open()             opens the Publish dialog with the check panel in front (also when everything is fine)
 *   .render(host, opts) draws the panel into host; opts {onPublish(), context:"publish"|"export"}
 *   .fixNext()          jumps to the first thing to fix
 *   .fixPlaceholders    { start(opts), next(), back(), stop(), on, targets() }  the walk-through mode
 *   .placeholderTexts() the [bracketed] strings, in reading order (also used by IAS.nav.placeholders)
 *   .is2D()             true for a 2D article (or one without 3D sections)
 *
 * Nothing here blocks publishing. It reuses the existing checks: IAS.layoutCheck (layout + the design
 * check and the slide-camera check registered as its extensions), IAS.pictures2d (every picture and the
 * template-picture stamps), IAS.clickEdit-style routing into the section editor.
 */
try {
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.check) return;

  /* ───────────── data ───────────── */
  function secs() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function mode2d() { try { return articleStructure.articleMode === "2d"; } catch (e) { return false; } } // eslint-disable-line no-undef
  function is2D() { return mode2d() || !secs().some(function (s) { return s && s.type === "3d"; }); }
  var inert = null;
  function plain(html) {
    if (html == null) return "";
    var s = String(html);
    if (s.indexOf("<") < 0 && s.indexOf("&") < 0) return s;
    if (!inert) inert = document.implementation.createHTMLDocument("");
    var d = inert.createElement("div");
    d.innerHTML = s.replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "</$1>\n").replace(/<br\s*\/?>/gi, "\n");
    return d.textContent || "";
  }
  function uidOf(s, i) { return (s && s.uid) || "#" + i; }
  function clip(t, n) { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function secLabel(i) {
    var s = secs()[i];
    var t = s ? plain(s.title || s.name || "").replace(/\s+/g, " ").trim() : "";
    if (s && s.iasTitleCard) return "Title card";
    if (s && s.iasClosing) return "Closing";
    var off = secs()[0] && secs()[0].iasTitleCard ? 1 : 0; // the pinned title card is not counted
    return "Section " + (i + 1 - off) + (t ? " · " + (t.length > 40 ? t.slice(0, 39) + "…" : t) : "");
  }

  /* [bracketed] placeholders. Editorial brackets ([sic], […], [?]) and Markdown links ([text](url)) are not. */
  var PH = /\[([^\[\]<>\n]{1,200})\](?!\()/g;
  function scan(text, cb) {
    if (!text) return;
    PH.lastIndex = 0;
    var m, k = 0;
    while ((m = PH.exec(text))) {
      if (/^\s*(sic|\.\.\.|…|\?|!|\s*)\s*$/i.test(m[1])) continue;
      cb(m[0], k++);
    }
  }
  var SKIP_KEY = /^(src|srcPhone|url|href|icon|image|img|poster|file|color|colour|bg|bgColor|accent|font|id|uid|type|block|layout|mode|anim|kind|style|class|shape|unit|format|align|dock|easing)$|Color$|Src$|Url$/;
  function walk(o, path, cb, depth) {
    if (depth > 8 || o == null) return;
    if (typeof o === "string") { cb(o, path); return; }
    if (Array.isArray(o)) { o.forEach(function (v, i) { walk(v, path + "." + i, cb, depth + 1); }); return; }
    if (typeof o === "object") Object.keys(o).forEach(function (k) { if (!SKIP_KEY.test(k)) walk(o[k], path ? path + "." + k : k, cb, depth + 1); });
  }

  // the article section editor, when it is open: its fields are the live truth for that section
  function articleModal() {
    var m = document.getElementById("article-section-modal");
    return m && m.classList.contains("active") ? m : null;
  }
  function editIndex() { try { return articleStructure.currentEditIndex; } catch (e) { return -1; } } // eslint-disable-line no-undef
  function quill() { try { return typeof articleSectionQuill !== "undefined" ? articleSectionQuill : null; } catch (e) { return null; } } // eslint-disable-line no-undef
  function modalFields(m) {
    return Array.prototype.filter.call(m.querySelectorAll("input[type=text], input:not([type]), textarea"), function (n) {
      return n.id !== "article-section-title" && n.getClientRects().length;
    });
  }
  var snap = { key: "", text: "" }; // what the open editor showed when it opened (data fields edited there)
  function liveModal(i) {
    var m = articleModal();
    if (!m || editIndex() !== i) return null;
    var t = document.getElementById("article-section-title");
    var q = quill();
    var fieldsText = modalFields(m).map(function (n) { return n.value; }).join("\n");
    var key = i + ":" + uidOf(secs()[i], i);
    if (snap.key !== key) { snap.key = key; snap.text = fieldsText; }
    return { title: t ? t.value : "", content: q ? q.getText() : "", fields: fieldsText };
  }
  function slideList() {
    try { return (IAS.layoutCheck && IAS.layoutCheck._slides && IAS.layoutCheck._slides()) || []; } catch (e) { return []; }
  }

  // every placeholder, in reading order: {kind:"text", sec, sectionId, field, text, order}
  function textTargets() {
    var out = [];
    var bySec = {};
    slideList().forEach(function (sl) { (bySec[sl.secIdx] = bySec[sl.secIdx] || []).push(sl); });
    secs().forEach(function (s, i) {
      if (!s) return;
      var base = i * 1e6;
      var add = function (field, rank, seq) { return function (txt, k) { out.push({ kind: "text", sec: i, sectionId: uidOf(s, i), field: field, text: txt, order: base + rank * 1e5 + seq * 50 + k }); }; };
      var live = s.type === "article" ? liveModal(i) : null;
      scan(live ? live.title : plain(s.title), add("title", 0, 0));
      if (s.type !== "article") scan(plain(s.name), add("name", 0, 1));
      scan(live ? live.content : plain(s.content), add("content", 1, 0));
      var seq = 0;
      if (s.data && typeof s.data === "object") {
        walk(s.data, "data", function (str, path) {
          var n = seq++;
          scan(plain(str), function (txt, k) {
            // data shown in the open editor: count it only while it is still there
            if (live && live.fields.indexOf(txt) < 0 && snap.text.indexOf(txt) >= 0) return;
            add(path, 2, n)(txt, k);
          });
        }, 0);
      }
      if (s.type === "3d") {
        var list = bySec[i];
        if (list) list.forEach(function (sl) { scan(sl.text, add("slide:" + sl.slide, 3, sl.slide)); });
        else (s.textSlides || []).forEach(function (t, k) { scan(plain(t && t.text), add("slide:" + k, 3, k)); });
      }
    });
    return out;
  }

  /* pictures (IAS.pictures2d: title card, closing, pictures in text, 2D blocks…) */
  var tplAlt = {}; // alt text of template pictures, remembered while they are still the template's
  function slots() {
    var P = IAS.pictures2d;
    if (!P || typeof P.slots !== "function") return [];
    var list;
    try { list = P.slots(); } catch (e) { return []; }
    var all = secs();
    return list.filter(function (x) { return x && x.src; }).map(function (x) {
      var s = all[x.sec], alt = "";
      try { alt = String(x.alt() || ""); } catch (e) {}
      var ph = false;
      try { ph = !!P.isPlaceholder(s, x.src); } catch (e) {}
      var id = uidOf(s, x.sec) + "|" + x.key;
      if (ph && alt) tplAlt[id] = alt;
      var sample = false;
      try { sample = ph && !!(P.isSample && P.isSample(x.src)); } catch (e) {}
      var cap = null;
      try { if (x.cap && typeof x.cap.get === "function") { var cv = x.cap.get() || {}; cap = { caption: plain(cv.caption || "").trim(), credit: plain(cv.credit || "").trim() }; } } catch (e) {}
      if (cap && !cap.caption && !cap.credit && /^img:\d+$/.test(x.key)) cap = textCaption(s, +x.key.slice(4)) || cap;
      return { sec: x.sec, sectionId: uidOf(s, x.sec), key: x.key, label: x.label || "Picture", src: x.src, alt: alt, placeholder: ph, sample: sample, cap: cap, staleAlt: !ph && !!alt && (tplAlt[id] === alt || /\[[^\]]+\]|\bplaceholder\b/i.test(alt)) };
    });
  }
  // the template's own pictures; sample pictures from the library only with withSamples (they have their own item)
  // a picture put in with the text editor's picture button: its caption is the italic line under it
  // (how the studio writes it), with the credit in it ("… Photo: Name / Agency")
  var CREDIT_RE = /\b(photos?|fotos?|pictures?|images?|credits?|graphics?|maps?|illustrations?|courtesy|video)\s*:|©|\(c\)|\S\s\/\s\S/i;
  function textCaption(s, k) {
    try {
      var t = document.createElement("template");
      t.innerHTML = String(s.content || "");
      var im = t.content.querySelectorAll("img")[k];
      if (!im) return null;
      var blk = im.closest("p, figure, div, li") || im, n = blk.nextElementSibling;
      if (!n || n.querySelector("img")) return null;
      var line = (n.textContent || "").replace(/\s+/g, " ").trim(), em = n.querySelector("em, i, small, figcaption");
      if (!line || !(em || n.tagName === "FIGCAPTION") || line.length > 400) return null;
      var m = /^(.*?)\s*((?:photos?|fotos?|pictures?|images?|credits?|graphics?|maps?|illustrations?|courtesy|video)\s*:.*|©.*)$/i.exec(line);
      if (m) return { caption: m[1].trim(), credit: m[2].trim() };
      return { caption: line, credit: CREDIT_RE.test(line) ? line : "" };
    } catch (e) { return null; }
  }
  function pictureTargets(withSamples) {
    return slots().filter(function (x) { return x.placeholder && (withSamples || !x.sample); }).map(function (x, k) {
      return { kind: "picture", sec: x.sec, sectionId: x.sectionId, key: x.key, label: x.label, text: x.label, order: x.sec * 1e6 + 1.5e5 + k };
    });
  }
  function allTargets() {
    return textTargets().concat(pictureTargets()).sort(function (a, b) { return a.order - b.order; });
  }

  /* title card: headline, byline, date */
  function titleIndex() {
    var a = secs();
    if (a[0] && (a[0].iasTitleCard || a[0].type === "article")) return 0;
    return -1;
  }
  var MONTHS = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/i;
  // any non-empty byline counts ("Jane Doe", not only "By Jane Doe"): the title card's plain line under the
  // summary (kicker = bold line, summary = italic line; same reading as IAS.nav titleParts), or the brand footer
  function bylineLine(s, live) {
    if (!s || !s.iasTitleCard) return false;
    var t = document.createElement("template");
    t.innerHTML = live && live.html != null ? String(live.html) : String(s.content || "");
    var ps = t.content.querySelectorAll("p"), seenDek = false, k;
    for (k = 0; k < ps.length; k++) {
      var p = ps[k], txt = (p.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt) continue;
      var st = p.querySelector("strong"), em = p.querySelector("em");
      if (st && st.textContent.trim() === txt && !seenDek) continue; // kicker
      if (em && !seenDek) { seenDek = true; continue; } // summary
      return !/^\[[^\]]*\]$/.test(txt) && !/\[[^\]]+\]/.test(txt);
    }
    return false;
  }
  function headInfo() {
    var i = titleIndex(), s = secs()[i];
    var live = i >= 0 ? liveModal(i) : null;
    var title = s ? (live ? live.title : plain(s.title)).trim() : "";
    var text = s ? (live ? live.content : plain(s.content)) : "";
    var foot = "";
    try { foot = (IAS.brand && IAS.brand.get && IAS.brand.get().byline) || ""; } catch (e) {}
    var unbr = (text + "\n" + foot).replace(PH, " ");
    return {
      index: i,
      title: title,
      bracketed: /\[[^\]]+\]/.test(title),
      missing: i >= 0 && !title,
      byline: /\b(by|von|par|por|door)\s+\S/i.test(unbr) || /\b(reporting|text|words|story)\s*(by|:)\s*\S/i.test(unbr) || bylineLine(s, live),
      bylineBracketed: /\bby\s+\[/i.test(text),
      date: MONTHS.test(unbr) || /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b|\b(19|20)\d{2}\b/.test(unbr),
      dateBracketed: /\[(month|date|day)[^\]]*\]/i.test(text),
    };
  }

  function emptySections() {
    var out = [];
    secs().forEach(function (s, i) {
      if (!s || s.type !== "article" || s.iasTitleCard || s.iasClosing) return;
      if (s.layout || s.data || s.closingMedia || (s.tc && s.tc.media)) return;
      var live = liveModal(i);
      var txt = (live ? live.title + live.content : plain(s.title) + plain(s.content)).replace(/\s+/g, "");
      if (!txt && !/<(img|video|iframe|svg)\b/i.test(String(s.content || ""))) out.push({ sectionId: uidOf(s, i), section: i, title: secLabel(i) });
    });
    return out;
  }

  /* layout + style + slide cameras (IAS.layoutCheck and its registered extensions) */
  var layoutState = { running: false, ranAt: 0, list: null };
  function layoutIssues() {
    var L = IAS.layoutCheck;
    if (!L) return [];
    // J2-4: one source for the count: the Layout panel's own live list (it also changes after a fix there)
    var list = null;
    try { if (Array.isArray(L.issues) && (L.issues.length || layoutState.ranAt)) list = L.issues; } catch (e) {}
    if (!list) list = layoutState.list;
    if (!list) { try { list = L.quick() || []; } catch (e) { list = []; } }
    return list;
  }
  function slideCamIssues() {
    var L = IAS.layoutCheck;
    if (!L || !L.quick) return [];
    try { return L.quick().filter(function (x) { return x.check === "slide-camera"; }); } catch (e) { return []; }
  }
  // the deep layout + style check (offscreen phone/desktop frames); at most every 20 s unless forced
  function runLayout(cb, force) {
    var L = IAS.layoutCheck;
    if (!L || !L.run || layoutState.running || !secs().length) return false;
    if (!force && Date.now() - layoutState.ranAt < 20000) return false;
    layoutState.running = true;
    Promise.resolve().then(function () { return L.run(); }).then(function (list) {
      layoutState.list = list || [];
      layoutState.ranAt = Date.now();
    }, function () {}).then(function () { layoutState.running = false; if (cb) cb(); });
    return true;
  }

  // house style (ias-style.js): information only, never counts against "Ready"
  function styleInfo() {
    var S = IAS.style, list = [];
    try { list = (S && S.issues) || []; } catch (e) {}
    var text = "";
    try { text = S && S.summary ? S.summary() : ""; } catch (e) {}
    return { count: list.length, text: list.length ? text : "" };
  }

  /* B7: a description that tells a reader who can't see the picture nothing */
  function normWords(t) { return plain(t || "").toLowerCase().replace(/[^0-9a-zà-ɏ]+/gi, " ").trim(); }
  function weakAlt(x) {
    var a = String(x.alt || "").replace(/\s+/g, " ").trim();
    if (!a || x.placeholder || x.staleAlt) return "";
    var s = secs()[x.sec] || {}, na = normWords(a);
    var names = [s.title, s.name, x.label, s.data && s.data.title, s.data && s.data.caption].map(normWords).filter(Boolean);
    if (names.indexOf(na) >= 0) return "it only repeats the section name";
    if (/\.(jpe?g|png|webp|gif|heic|tiff?|avif)$/i.test(a) || /^(img|dsc|dscn|dcim|pxl|photo|image|screenshot)[\s_-]?\d+/i.test(a)) return "it is a file name";
    if (/^(an? )?(image|picture|photo|photograph|graphic|img|illustration|foto|imagen|bild)( \d+)?( of)?$/i.test(a)) return "it only says it is a picture";
    if (a.length < 12 || na.split(" ").length < 3) return "it is very short";
    return "";
  }
  // B5: pictures shown larger than their pixels (measured by the layout check, IAS.designCheck)
  function sizeIssues(pics) {
    var list = layoutIssues().filter(function (x) { return x.check === "picture-size" && x.picture; });
    var DC = IAS.designCheck;
    // warm the size cache for the article's own pictures, so the next layout run knows them all
    if (DC && DC.naturalSize) pics.forEach(function (x) { if (!x.placeholder) try { DC.naturalSize(x.src); } catch (e) {} });
    return list.map(function (x) {
      var p = x.picture, sl = null;
      pics.some(function (y) { if (y.sec === p.section && (y.src === p.src || abs(y.src) === abs(p.src))) { sl = y; return true; } return false; });
      if (!sl) pics.some(function (y) { if (y.src === p.src || abs(y.src) === abs(p.src)) { sl = y; return true; } return false; });
      if (sl && sl.placeholder) return null; // a sample or template picture: already listed
      return { issue: x, slot: sl, p: p };
    }).filter(Boolean);
  }
  function enlarged(k) { return k >= 1.95 ? "about " + (Math.round(k * 10) / 10) + " times its size" : Math.round((k - 1) * 100) + "% larger than its size"; }
  function abs(u) { try { return new URL(u, location.href).href; } catch (e) { return String(u || ""); } }

  /* ───────────── summary ───────────── */
  function item(o) { return o; }
  function summary() {
    var texts = textTargets();
    var pics = slots();
    var head = headInfo();
    var tplPics = pics.filter(function (x) { return x.placeholder; });
    var noAlt = pics.filter(function (x) { return !x.placeholder && !x.alt.trim(); });
    var stale = pics.filter(function (x) { return x.staleAlt; });
    var empty = emptySections();
    var cams = slideCamIssues();
    var lay = layoutIssues().filter(function (x) { return x.check !== "slide-camera" && x.check !== "picture-size" && (x.severity === "error" || x.severity === "warning"); });
    var weak = pics.map(function (x) { var w = weakAlt(x); return w ? Object.assign({ why: w }, x) : null; }).filter(Boolean);
    var noCapCred = pics.filter(function (x) { return !x.placeholder && x.cap && (!x.cap.caption || !x.cap.credit) && !/\[[^\]]+\]/.test(x.cap.caption + x.cap.credit); });
    var bigPics = sizeIssues(pics);
    // B7 for pop-up pictures (sections of type "hotspot", IAS.hotspots.pictures): no alt, caption or credit of
    // their own; the export describes them with the section name
    var popPics = [];
    try { popPics = (IAS.hotspots && typeof IAS.hotspots.pictures === "function" ? IAS.hotspots.pictures() : []) || []; } catch (e) {}
    // only names that can't describe a picture (short like "Look closer", or still the template's): a longer name
    // clears the item, since it is what readers who can't see the picture hear
    popPics = popPics.filter(function (x) {
      if (!x || !x.src || !x.altIsName) return false;
      var n = String(x.name || "").replace(/\s+/g, " ").trim();
      return !n || /\[[^\]]+\]/.test(n) || n.length < 20 || normWords(n).split(" ").length < 4;
    });
    var secCount = {};
    var ownPh = tplPics.filter(function (x) { return !x.sample; }), smpPics = tplPics.filter(function (x) { return x.sample; });
    texts.forEach(function (t) { secCount[t.sec] = 1; });
    ownPh.forEach(function (x) { secCount[x.sec] = 1; });
    var nPh = texts.length + ownPh.length; // A3: the one placeholder count (Check, the walk-through bar, the progress line)
    var nSecs = Object.keys(secCount).length;
    var pub = function (x) { return { sectionId: x.sectionId, section: x.sec, key: x.key, label: x.label }; };
    var must = [], worth = [];
    var hasSecs = secs().length > 0;

    if (!hasSecs) must.push(item({ id: "empty-article", kind: "empty", title: "The article is empty", detail: "Add a headline and your first section (Write step).", count: 1, fix: function () { go("story"); } }));
    if (head.bracketed) must.push(item({ id: "headline", kind: "headline", title: "The headline is still the template’s", detail: "“" + head.title + "”", count: 1, fix: function () { jumpTitle(); } }));
    else if (head.missing) must.push(item({ id: "headline", kind: "headline", title: "No headline yet", detail: "Write it in the title card (section 1).", count: 1, fix: function () { jumpTitle(); } }));
    if (nPh) {
      // A3: one item, one number: [bracketed] words and the template's own pictures, in reading order
      var ordered = allTargets();
      var dParts = [];
      if (texts.length) dParts.push(texts.length + " in [brackets]");
      if (ownPh.length) dParts.push(ownPh.length + " template picture" + (ownPh.length > 1 ? "s" : ""));
      must.push(item({
        id: "placeholders", kind: "placeholders",
        title: nPh + " placeholder" + (nPh > 1 ? "s" : "") + " left",
        detail: dParts.join(" and ") + ", in " + nSecs + " section" + (nSecs > 1 ? "s" : "") + ". Readers would see the template’s words" + (ownPh.length ? " and pictures" : "") + ".",
        count: nPh,
        sub: ordered.map(function (t) {
          if (t.kind === "picture") return { label: "Picture: " + t.label, where: secLabel(t.sec), fix: function () { FP.start({ at: t }); } };
          return { label: t.text.length > 70 ? t.text.slice(0, 69) + "…]" : t.text, where: secLabel(t.sec), fix: function () { FP.start({ at: t }); } };
        }),
        detailFix: "Click one to go straight to it: the words are selected, so just type over them.",
        fix: function () { FP.start(); },
      }));
    }
    // J1-3 / A3: sample pictures (AI-made illustrations from the library): their own plainly worded item
    if (smpPics.length) must.push(item({
      id: "sample-pictures", kind: "pictures",
      title: smpPics.length === 1 ? "1 sample picture still in use" : smpPics.length + " sample pictures still in use",
      detail: "Sample pictures are AI-made stand-ins, not news photos. Replace them with your own before publishing.",
      count: smpPics.length,
      sub: smpPics.map(function (x) { return { label: x.label, where: secLabel(x.sec), fix: function () { openPicture(x.sec, x.key); } }; }),
      fix: function () { openPicture(smpPics[0].sec, smpPics[0].key); },
    }));
    if (noAlt.length) must.push(item({
      id: "missing-alt", kind: "alt",
      title: noAlt.length + " picture" + (noAlt.length > 1 ? "s" : "") + " without a description",
      detail: "Alt text is read aloud to readers who cannot see the picture.",
      count: noAlt.length,
      sub: noAlt.map(function (x) { return { label: x.label, where: secLabel(x.sec), fix: function () { openPicture(x.sec, x.key, true); } }; }),
      fix: function () { openPicture(noAlt[0].sec, noAlt[0].key, true); },
    }));
    if (stale.length) must.push(item({
      id: "stale-alt", kind: "alt",
      title: stale.length + " replaced picture" + (stale.length > 1 ? "s" : "") + " still described as the old one",
      detail: "The description (alt text) was written for the template’s picture.",
      count: stale.length,
      sub: stale.slice(0, 4).map(function (x) { return { label: x.label, where: secLabel(x.sec), fix: function () { openPicture(x.sec, x.key, true); } }; }),
      fix: function () { openPicture(stale[0].sec, stale[0].key, true); },
    }));

    if (hasSecs && !head.byline && !head.bylineBracketed) worth.push(item({ id: "byline", kind: "byline", title: "No byline", detail: "Add “By …” under the headline.", count: 1, fix: function () { jumpTitle("byline"); } }));
    if (hasSecs && !head.date && !head.dateBracketed) worth.push(item({ id: "date", kind: "date", title: "No date", detail: "Add the publication date under the headline.", count: 1, fix: function () { jumpTitle("byline"); } }));
    // J1-2: no row that comes and goes while the layout check runs (it pushed "Review" and "Fix next" down and up)
    if (lay.length) worth.push(item({
      id: "layout", kind: "layout",
      title: "Layout on phones: " + lay.length + " issue" + (lay.length > 1 ? "s" : ""),
      detail: lay.length ? lay.slice(0, 2).map(function (x) { return x.title; }).join(" · ") : "",
      count: lay.length,
      fix: function () { go("publish", "ias-layout-panel"); },
    }));
    if (cams.length) worth.push(item({
      id: "slide-camera", kind: "slide-camera",
      title: cams.length + " camera stop" + (cams.length > 1 ? "s" : "") + " without a camera view",
      detail: "They keep the previous camera stop’s view.",
      count: cams.length,
      sub: cams.slice(0, 3).map(function (x) { return { label: x.title, where: "", fix: function () { closeOverlays(); try { IAS.layoutCheck.show(x); } catch (e) {} } }; }),
      fix: function () { closeOverlays(); try { IAS.layoutCheck.show(cams[0]); } catch (e) {} },
    }));
    if (empty.length) worth.push(item({
      id: "empty-sections", kind: "empty",
      title: empty.length + " empty section" + (empty.length > 1 ? "s" : ""),
      detail: "Sections with no words or pictures show as blank space.",
      count: empty.length,
      sub: empty.slice(0, 3).map(function (x) { return { label: x.title, where: "", fix: function () { openSection(x.section); } }; }),
      fix: function () { openSection(empty[0].section); },
    }));
    // B7: descriptions that say nothing, missing caption or credit
    if (weak.length) worth.push(item({
      id: "weak-alt", kind: "alt",
      title: weak.length + " picture description" + (weak.length > 1 ? "s" : "") + " to improve",
      detail: "Say what the picture shows, for readers who can't see it.",
      count: weak.length,
      sub: weak.map(function (x) { return { label: x.label + ": “" + clip(x.alt, 30) + "” (" + x.why + ")", where: secLabel(x.sec), fix: function () { openPicture(x.sec, x.key, true); } }; }),
      fix: function () { openPicture(weak[0].sec, weak[0].key, true); },
    }));
    if (noCapCred.length) worth.push(item({
      id: "caption-credit", kind: "caption",
      title: noCapCred.length + " picture" + (noCapCred.length > 1 ? "s" : "") + " without a caption or credit",
      detail: "Readers expect to know what they see and who took it.",
      count: noCapCred.length,
      sub: noCapCred.map(function (x) { var miss = !x.cap.caption && !x.cap.credit ? "no caption, no credit" : !x.cap.caption ? "no caption" : "no credit"; return { label: x.label + " (" + miss + ")", where: secLabel(x.sec), fix: function () { openCaption(x.sec, x.key); } }; }),
      fix: function () { openCaption(noCapCred[0].sec, noCapCred[0].key); },
    }));
    if (popPics.length) worth.push(item({
      id: "popup-alt", kind: "alt",
      title: popPics.length === 1 ? "Pop-up picture: its description is just the section name" : popPics.length + " pop-up pictures: their description is just the section name",
      detail: "Readers who can't see the picture only hear the section name. Give the section a name that says what the picture shows (for example “Flooded street with a submerged car”).",
      count: popPics.length,
      sub: popPics.map(function (x) { return { label: "Pop-up picture: “" + clip(x.name || "no name", 40) + "”", where: secLabel(x.sec), fix: function () { openSection(x.sec); } }; }),
      fix: function () { openSection(popPics[0].sec); },
    }));
    // B5
    if (bigPics.length) worth.push(item({
      id: "picture-size", kind: "picture-size",
      title: bigPics.length + " picture" + (bigPics.length > 1 ? "s are" : " is") + " shown larger than " + (bigPics.length > 1 ? "their" : "its") + " size",
      detail: "They look soft or blurry. Use a bigger file" + (bigPics.length === 1 ? " (about " + bigPics[0].p.need + " px wide or more)." : "."),
      count: bigPics.length,
      sub: bigPics.map(function (b) { var lbl = (b.slot ? b.slot.label : "Picture") + ": " + b.p.nw + " px wide, shown " + enlarged(b.p.scale) + " on " + b.p.on; return { label: lbl, where: b.p.section >= 0 ? secLabel(b.p.section) : "", fix: function () { if (b.slot) openPicture(b.slot.sec, b.slot.key); else if (b.p.section >= 0) openSection(b.p.section); } }; }),
      fix: function () { var b = bigPics[0]; if (b.slot) openPicture(b.slot.sec, b.slot.key); else if (b.p.section >= 0) openSection(b.p.section); },
    }));

    return {
      placeholders: texts.map(function (t) { return { sectionId: t.sectionId, section: t.sec, field: t.field, text: t.text }; }),
      headline: { text: head.title, bracketed: head.bracketed, missing: head.missing },
      templatePictures: ownPh.map(pub),
      samplePictures: smpPics.map(pub),
      placeholderCount: nPh,
      weakAlt: weak.map(pub),
      missingCaptionCredit: noCapCred.map(pub),
      picturesTooSmall: bigPics.map(function (b) { return { section: b.p.section, src: b.p.src, width: b.p.nw, shownPercent: Math.round(b.p.scale * 100), on: b.p.on }; }),
      missingAlt: noAlt.map(pub),
      staleAlt: stale.map(pub),
      emptySections: empty,
      bylineMissing: hasSecs && !head.byline,
      dateMissing: hasSecs && !head.date,
      slidesWithoutCamera: cams,
      layout: { count: lay.length, issues: lay, checking: layoutState.running, checkedAt: layoutState.ranAt, text: lay.length ? lay.length + " layout/style issue" + (lay.length > 1 ? "s" : "") : "No layout problems found" },
      style: styleInfo(),
      must: must,
      worth: worth,
      ready: !must.length && !worth.length,
      is2D: is2D(),
    };
  }

  /* ───────────── jumping to things ───────────── */
  function toast(msg, kind, extra) {
    try { if (IAS.toast) return IAS.toast(msg, Object.assign({ kind: kind || "info" }, extra || {})); } catch (e) {}
    try { if (typeof W.showNotification === "function") W.showNotification(msg, kind || "info"); } catch (e) {}
  }
  function wait(test, ms, then) {
    var t0 = Date.now();
    (function again() {
      var v = null;
      try { v = test(); } catch (e) {}
      if (v || Date.now() - t0 > ms) return then(v);
      setTimeout(again, 60);
    })();
  }
  function closeOverlays() {
    try { if (IAS.publish && IAS.publish.close) IAS.publish.close(); } catch (e) {}
    try { if (document.getElementById("export-article-modal") && document.getElementById("export-article-modal").classList.contains("active") && W.closeExportArticleModal) W.closeExportArticleModal(); } catch (e) {}
  }
  function go(stage, panel) {
    closeOverlays();
    try { IAS.nav && IAS.nav.go && IAS.nav.go(stage, panel); } catch (e) {}
  }
  function goStory() { try { IAS.nav && IAS.nav.go && IAS.nav.go("story", "article-structure-panel"); } catch (e) {} }
  // keep what the user typed in an open section editor before opening another one
  function saveOpen(except) {
    var m = articleModal();
    if (m && editIndex() !== except && typeof W.saveArticleSection === "function") { try { W.saveArticleSection(); } catch (e) {} }
    var m3 = document.getElementById("3d-section-modal");
    if (m3 && m3.classList.contains("active") && editIndex() !== except && typeof W.save3DSection === "function") { try { W.save3DSection(); } catch (e) {} }
  }
  function openSection(i, then) {
    closeOverlays();
    var s = secs()[i];
    if (!s) return;
    goStory();
    var already = s.type === "article" ? articleModal() && editIndex() === i : false;
    if (!already) { saveOpen(i); if (typeof W.editSection === "function") W.editSection(i); }
    var id = s.type === "article" ? "article-section-modal" : s.type === "3d" ? "3d-section-modal" : s.type === "hotspot" ? "hotspot-section-modal" : null;
    if (!then) return;
    if (already) return then(articleModal());
    wait(function () { var m = id && document.getElementById(id); return m && m.classList.contains("active") ? m : null; }, 1500, function (m) { setTimeout(function () { then(m); }, 80); });
  }
  function preview(i) {
    var P = IAS.preview;
    if (!P) return;
    try {
      if (P.isOpen && !P.isOpen() && P.open) P.open();
      if (P.scrollToSection) setTimeout(function () { try { P.scrollToSection(i); } catch (e) {} }, 300);
    } catch (e) {}
  }
  function openPicture(i, key, alt) {
    closeOverlays();
    saveOpen(-2);
    var P = IAS.pictures2d;
    if (!P || !P.open) return openSection(i);
    preview(i);
    setTimeout(function () {
      var sl = null;
      try { sl = P.slotsOf(secs()[i], i).filter(function (x) { return x.key === key; })[0]; } catch (e) {}
      var cur = sl ? String(sl.alt() || "") : "";
      var ok = alt ? P.open(i, key, { then: "alt", alt: /\[|placeholder/i.test(cur) ? "" : cur, note: "Describe this picture for readers who cannot see it:" }) : P.open(i, key);
      if (!ok) openSection(i);
    }, 650);
  }
  // the picture's toolbar with its "Caption & credit" box open
  function openCaption(i, key) {
    openPicture(i, key);
    var t0 = Date.now();
    var again = (function () {
      var P = IAS.pictures2d, bar = P && P._state && P._state.bar;
      var b = bar && Array.prototype.filter.call(bar.querySelectorAll("button"), function (x) { return /caption/i.test(x.textContent) && x.getClientRects().length; })[0];
      if (b) { b.click(); return; }
      if (Date.now() - t0 < 3200) setTimeout(again, 120);
    });
    setTimeout(again, 750); // openPicture opens the toolbar after 650 ms
  }
  function selectInput(n, text) {
    var at = n.value.indexOf(text);
    if (at < 0) return false;
    try { n.scrollIntoView({ block: "center" }); } catch (e) {}
    n.focus({ preventScroll: true });
    try { n.setSelectionRange(at, at + text.length); } catch (e) {}
    anchor = { el: n, start: at, base: n.value.length - text.length };
    flash(n);
    markOn();
    setTimeout(function () { pointAt(n.getBoundingClientRect()); }, 120);
    return true;
  }
  function selectQuill(q, text) {
    if (!q) return false;
    try { q.update("silent"); } catch (e) {}
    var full = "";
    try { q.getContents().ops.forEach(function (op) { full += typeof op.insert === "string" ? op.insert : "￼"; }); } catch (e) { return false; }
    var at = full.indexOf(text);
    if (at < 0) return false;
    q.focus();
    q.setSelection(at, text.length, "api");
    anchor = { q: q, el: q.root, start: at, base: q.getLength() - text.length };
    try {
      var b = q.getBounds(at, text.length);
      var sc = q.root.closest(".modal-dialog, .modal-content") || q.root;
      var r = q.root.getBoundingClientRect();
      if (b && (r.top + b.top < 0 || r.top + b.top > innerHeight - 140)) sc.scrollTop += r.top + b.top - innerHeight / 2;
    } catch (e) {}
    markOn();
    setTimeout(function () {
      try { var b2 = q.getBounds(at, text.length), r2 = q.root.getBoundingClientRect(); pointAt({ left: r2.left + b2.left, top: r2.top + b2.top, bottom: r2.top + b2.top + b2.height, width: b2.width || 1, height: b2.height || 1 }); } catch (e) {}
    }, 160);
    return true;
  }
  function selectEditable(root, text) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      var at = n.nodeValue.indexOf(text);
      if (at < 0) continue;
      var host = n.parentNode && n.parentNode.closest ? n.parentNode.closest("[contenteditable=true]") : null;
      if (host) host.focus({ preventScroll: true });
      var r = document.createRange();
      r.setStart(n, at); r.setEnd(n, at + text.length);
      var sel = W.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      anchor = { el: host || root, start: caretOffset(host || root, n, at), base: (host || root).textContent.length - text.length };
      try { n.parentNode.scrollIntoView({ block: "center" }); } catch (e) {}
      markOn();
      setTimeout(function () { try { pointAt(r.getBoundingClientRect()); } catch (e) {} }, 160);
      return true;
    }
    return false;
  }
  function caretOffset(root, node, off) {
    try { var r = document.createRange(); r.setStart(root, 0); r.setEnd(node, off); return r.toString().length; } catch (e) { return -1; }
  }
  var hereEl = null, hereT = 0;
  function pointAt(rect) {
    if (!rect || (!rect.width && !rect.height)) return;
    injectCSS();
    if (!hereEl) { hereEl = h("div", "ias-chk-here", "Type to replace this"); hereEl.setAttribute("aria-hidden", "true"); document.body.appendChild(hereEl); }
    hereEl.style.opacity = "1";
    hereEl.hidden = false;
    var below = rect.top < 60;
    hereEl.classList.toggle("is-below", below);
    hereEl.style.left = Math.max(8, Math.min(innerWidth - 200, rect.left)) + "px";
    hereEl.style.top = (below ? rect.bottom + 8 : rect.top - 34) + "px";
    clearTimeout(hereT);
    hereT = setTimeout(hideHere, 3500);
  }
  // the selected placeholder shows in strong yellow (see CSS) until the reporter types or clicks away
  function markOn() { document.body.classList.add("ias-fp-on"); }
  function hideHere() {
    if (!FPS.on) document.body.classList.remove("ias-fp-on"); if (hereEl) { hereEl.style.opacity = "0"; setTimeout(function () { if (hereEl && hereEl.style.opacity === "0") hereEl.hidden = true; }, 300); } }
  // the pointer goes away as soon as the reporter types or clicks somewhere else
  document.addEventListener("keydown", function (e) { if (hereEl && !hereEl.hidden && e.key && e.key.length === 1) hideHere(); }, true);
  document.addEventListener("pointerdown", function () { if (hereEl && !hereEl.hidden) hideHere(); }, true);
  function flash(n) {
    n.classList.add("ias-chk-flash");
    setTimeout(function () { n.classList.remove("ias-chk-flash"); }, 1400);
  }
  function selectIn(m, t) {
    if (!m) return false;
    if (t.field === "title" || t.field === "name") {
      var ti = m.querySelector('#article-section-title, [id="3d-section-name"], input[type=text]');
      if (ti && selectInput(ti, t.text)) return true;
    }
    if (t.field === "content" && m.id === "article-section-modal" && selectQuill(quill(), t.text)) return true;
    var list = Array.prototype.filter.call(m.querySelectorAll("input[type=text], input:not([type]), textarea"), function (n) { return n.getClientRects().length; });
    for (var k = 0; k < list.length; k++) if (selectInput(list[k], t.text)) return true;
    if (selectQuill(m.id === "article-section-modal" ? quill() : null, t.text)) return true;
    var eds = m.querySelectorAll("[contenteditable=true]");
    for (var j = 0; j < eds.length; j++) if (selectEditable(eds[j], t.text)) return true;
    return false;
  }
  function jumpText(t) {
    closeOverlays();
    var s = secs()[t.sec];
    if (!s) return;
    highlightPreview(t);
    if (/^slide:/.test(t.field)) {
      saveOpen(-2);
      var sl = slideList().filter(function (x) { return x.secIdx === t.sec && "slide:" + x.slide === t.field; })[0];
      if (sl && IAS.layoutCheck && IAS.layoutCheck.show) {
        try { IAS.layoutCheck.show({ id: "ias-check-ph", ext: "slide-camera", where: { rec: sl.rec, slide: sl.slide, frame: sl.frame, label: "Camera › Camera stops" } }); } catch (e) {}
      } else go("story", "scroll-panel");
      wait(function () {
        var rows = document.querySelectorAll(".text-inputs-container .text-input-row");
        for (var k = 0; k < rows.length; k++) if (rows[k].textContent.indexOf(t.text) >= 0) return rows[k];
        return null;
      }, 1500, function (row) {
        if (!row) return;
        // the slide opens (ias-slides.js select) a moment later: then select the words in its text box
        wait(function () { var ed = row.querySelector(".ql-editor"); return ed && ed.getClientRects().length && ed.textContent.indexOf(t.text) >= 0 ? ed : null; }, 1500, function (ed) {
          // J2-2: the stop text is a Quill editor: select through Quill, or typing lands where Quill last had the caret
          if (ed) setTimeout(function () {
            var q = null;
            try { q = W.Quill && W.Quill.find ? W.Quill.find(ed.parentNode) : null; } catch (e) {}
            if (!(q && q.root === ed && selectQuill(q, t.text))) selectEditable(ed, t.text);
          }, 60);
        });
      });
      return;
    }
    openSection(t.sec, function (m) {
      if (selectIn(m, t)) return;
      var vb = m && Array.prototype.filter.call(m.querySelectorAll("button"), function (b) { return /visually/i.test(b.textContent) && b.getClientRects().length; })[0];
      if (vb) { try { vb.scrollIntoView({ block: "center" }); } catch (e) {} vb.focus({ preventScroll: true }); flash(vb); }
      toast("“" + t.text.slice(0, 60) + "” is " + (vb ? "inside the block: open “Edit pictures and parts…” to change it." : "not in this editor’s fields. Look for it in the preview."), "info");
    });
  }
  function jumpTitle(what) {
    var i = titleIndex();
    if (i < 0) { go("story"); toast("Add a title section first (Write › + Add section).", "info"); return; }
    var h = headInfo();
    if (!what && (h.bracketed || h.missing)) {
      openSection(i, function (m) { var ti = m && m.querySelector("#article-section-title"); if (!ti) return; ti.focus(); if (h.bracketed) { var mm = /\[[^\]]+\]/.exec(ti.value); if (mm) ti.setSelectionRange(mm.index, mm.index + mm[0].length); } else ti.select(); flash(ti); });
      return;
    }
    openSection(i, function () {
      var q = quill();
      if (!q) return;
      var full = q.getText();
      var by = /(^|\n)\s*By\b[^\n]*/i.exec(full);
      q.focus();
      if (by) q.setSelection(by.index + by[1].length, by[0].length - by[1].length, "api");
      else q.setSelection(Math.max(0, q.getLength() - 1), 0, "api");
    });
  }

  /* highlight the placeholder in the reader preview (CSS Custom Highlight; preview copy only) */
  function highlightPreview(t) {
    var P = IAS.preview;
    if (!P || !P.isOpen || !P.isOpen()) return;
    try { P.scrollToSection(t.sec); } catch (e) {}
    setTimeout(function () {
      var f = document.querySelector("#ias-preview-pane iframe");
      var d, w;
      try { d = f && f.contentDocument; w = f && f.contentWindow; } catch (e) { return; }
      if (!d || !d.body || !w.CSS || !w.CSS.highlights || !w.Highlight) return;
      if (!d.getElementById("ias-chk-hl")) {
        var st = d.createElement("style");
        st.id = "ias-chk-hl";
        st.textContent = "::highlight(ias-ph){background-color:#ffd54a;color:#1b1a17}";
        (d.head || d.body).appendChild(st);
      }
      w.CSS.highlights.delete("ias-ph");
      if (t.kind !== "text") return;
      var tw = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT), n;
      while ((n = tw.nextNode())) {
        var at = n.nodeValue.indexOf(t.text);
        if (at < 0) continue;
        var r = d.createRange();
        r.setStart(n, at); r.setEnd(n, at + t.text.length);
        w.CSS.highlights.set("ias-ph", new w.Highlight(r));
        try { n.parentNode.scrollIntoView({ block: "center" }); } catch (e) {}
        return;
      }
    }, 700);
  }
  function clearPreviewHighlight() {
    try { var f = document.querySelector("#ias-preview-pane iframe"); f.contentWindow.CSS.highlights.delete("ias-ph"); } catch (e) {}
  }

  /* ───────────── Fix placeholders mode ───────────── */
  var FPS = { on: false, cur: null, bar: null, timer: 0, pictures: false };
  var anchor = null; // where the current placeholder was selected: {el, q?, start, base}
  function key(t) { return t.kind + "|" + t.sectionId + "|" + (t.field || t.key) + "|" + t.text; }
  function targets() { return FPS.pictures ? pictureTargets(true) : allTargets(); }
  function show(t) {
    FPS.cur = { key: key(t), order: t.order, t: t };
    anchor = null;
    updateBar();
    if (t.kind === "picture") { clearPreviewHighlight(); openPicture(t.sec, t.key); }
    else {
      try { if (IAS.pictures2d && IAS.pictures2d.close) IAS.pictures2d.close(); } catch (e) {}
      jumpText(t);
    }
  }
  function start(o) {
    o = o || {};
    FPS.pictures = !!o.pictures;
    var list = targets();
    if (!list.length) { toast(FPS.pictures ? "No sample or template pictures left." : "No placeholders left. Every [bracketed] text and template picture is replaced.", "success"); return false; }
    FPS.on = true;
    buildBar();
    if (!FPS.timer) FPS.timer = setInterval(tick, 700);
    var t = null;
    if (o.at) t = list.filter(function (x) { return key(x) === key(o.at); })[0];
    if (!t && o.fromSection != null) t = list.filter(function (x) { return x.sec >= o.fromSection; })[0];
    show(t || list[0]);
    return true;
  }
  function step(dir) {
    if (!FPS.on) return start();
    var list = targets();
    if (!list.length) return finish();
    var cur = FPS.cur, here = cur ? list.filter(function (x) { return key(x) === cur.key; })[0] : null, t = null;
    if (dir > 0) {
      // the current one still there: the one after it; fixed: the one that took its place
      t = list.filter(function (x) { return here ? x.order > cur.order : x.order >= (cur ? cur.order : -1); })[0] || list[0];
      if (here && t === here && list.length === 1) toast("This is the last placeholder.", "info");
    } else {
      var before = list.filter(function (x) { return x.order < (cur ? cur.order : Infinity); });
      t = before[before.length - 1] || list[list.length - 1];
    }
    show(t);
  }
  function finish() {
    stop();
    var smp = 0;
    try { smp = FPS.pictures ? 0 : pictureTargets(true).length; } catch (e) {}
    toast(FPS.pictures ? "All sample and template pictures are replaced." : "All placeholders are fixed." + (smp ? " " + (smp === 1 ? "1 sample picture is" : smp + " sample pictures are") + " still in use: Check lists " + (smp === 1 ? "it" : "them") + "." : " Open Check for the rest."), "success", { timeout: 6000 });
  }
  function stop() {
    FPS.on = false;
    FPS.cur = null;
    clearInterval(FPS.timer);
    FPS.timer = 0;
    if (FPS.bar) FPS.bar.hidden = true;
    clearPreviewHighlight();
    document.body.classList.remove("ias-fp-on");
  }
  function tick() {
    if (!FPS.on) return;
    updateBar();
  }
  function isSampleT(t) { return slots().some(function (x) { return x.sec === t.sec && x.key === t.key && x.sample; }); }
  function updateBar() {
    if (!FPS.bar) return;
    var list = targets();
    if (!list.length) { finish(); return; }
    var cur = FPS.cur, at = -1;
    for (var i = 0; cur && i < list.length; i++) if (key(list[i]) === cur.key) { at = i; break; }
    FPS.bar.hidden = false;
    FPS.bar._count.textContent = at >= 0 ? at + 1 + " of " + list.length : list.length + " left";
    var t = at >= 0 ? list[at] : null;
    FPS.bar._what.textContent = t ? (t.kind === "picture" ? (isSampleT(t) ? "Sample picture still in use: " : "Picture: ") + t.label : t.text.length > 64 ? t.text.slice(0, 63) + "…]" : t.text) : "Fixed ✓  Next › goes on";
    FPS.bar._what.classList.toggle("is-done", !t);
    placeBar();
  }
  // at the top over a dialog (clear of its Save buttons); at the bottom otherwise, so it never covers the step bar
  function placeBar() {
    if (!FPS.bar || FPS.bar.hidden) return;
    FPS.bar.classList.toggle("is-low", !document.querySelector(".modal-overlay.active, .ias2de:not([hidden]), .iap-ov"));
  }
  function buildBar() {
    injectCSS();
    if (FPS.bar) { FPS.bar.hidden = false; return; }
    var b = document.createElement("div");
    b.className = "ias-chk-fp ias-safety-ui";
    b.setAttribute("role", "region");
    b.setAttribute("aria-label", "Fix placeholders");
    b.title = "Enter goes to the next placeholder while it is still selected (in longer text: " + (/Mac|iP/.test(navigator.platform || "") ? "⌘" : "Ctrl+") + "Enter). Shift+Enter goes back, Esc stops.";
    b.innerHTML =
      '<span class="ias-chk-fp-t">Replace the template’s parts</span>' +
      '<span class="ias-chk-fp-n" aria-live="polite"></span>' +
      '<span class="ias-chk-fp-w"></span>' +
      '<button type="button" class="ias-chk-fp-b" data-a="back" title="Previous placeholder (Shift+Enter)">‹ Back</button>' +
      '<button type="button" class="ias-chk-fp-b is-primary" data-a="next" title="Next placeholder (Enter)">Next ›</button>' +
      '<button type="button" class="ias-chk-fp-b" data-a="stop" title="Stop (Esc)" aria-label="Stop fixing placeholders">Done</button>' +
      '<small class="ias-chk-fp-k">Enter: next · Shift+Enter: back · Esc: stop</small>';
    b._count = b.querySelector(".ias-chk-fp-n");
    b._what = b.querySelector(".ias-chk-fp-w");
    b.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); }); // keep the text selection where it is
    b.addEventListener("click", function (e) {
      var a = e.target.closest("button");
      if (!a) return;
      if (a.dataset.a === "next") step(1);
      else if (a.dataset.a === "back") step(-1);
      else stop();
    });
    document.body.appendChild(b);
    FPS.bar = b;
  }
  // the text selected in the focused field is still exactly the placeholder (nothing typed yet)
  // Enter in longer text goes on when the placeholder is still selected, or the caret is right after
  // the words typed over it (on the same line); otherwise it starts a new line as usual
  function untouched(a) {
    var t = FPS.cur && FPS.cur.t;
    if (!t || t.kind !== "text" || !a) return false;
    try {
      if (a.tagName === "TEXTAREA" || a.tagName === "INPUT") {
        if (a.value.slice(a.selectionStart, a.selectionEnd) === t.text) return true;
        if (anchor && anchor.el === a && a.selectionStart === a.selectionEnd) {
          var typed = a.value.length - anchor.base;
          return typed > 0 && a.selectionStart === anchor.start + typed && a.value.slice(anchor.start, a.selectionStart).indexOf("\n") < 0;
        }
        return false;
      }
      var s = W.getSelection();
      if (s && String(s) === t.text) return true;
      if (anchor && anchor.q && anchor.el.contains(a)) {
        var r = anchor.q.getSelection(), n = anchor.q.getLength() - anchor.base;
        return !!r && !r.length && n > 0 && r.index === anchor.start + n && anchor.q.getText(anchor.start, n).indexOf("\n") < 0;
      }
      if (anchor && !anchor.q && anchor.el.contains(a) && s && s.isCollapsed && s.anchorNode && anchor.el.contains(s.anchorNode)) {
        var typed = anchor.el.textContent.length - anchor.base;
        return typed > 0 && caretOffset(anchor.el, s.anchorNode, s.anchorOffset) === anchor.start + typed;
      }
      return false;
    } catch (e) { return false; }
  }
  document.addEventListener("keydown", function (e) {
    if (!FPS.on) return;
    var a = document.activeElement;
    if (e.key === "Escape") {
      if (document.querySelector(".ias-pt:not([hidden])")) return; // the picture toolbar closes first
      e.preventDefault(); e.stopImmediatePropagation();
      stop();
      return;
    }
    if (e.key !== "Enter" || e.altKey || e.isComposing) return;
    var mod = e.metaKey || e.ctrlKey;
    if (a && a.tagName === "BUTTON" && !mod) return; // buttons keep Enter
    if (a && (a.tagName === "SELECT" || (a.closest && a.closest(".ias-pt")))) return;
    var multi = a && (a.tagName === "TEXTAREA" || a.isContentEditable);
    if (multi && !mod && !untouched(a)) return; // a new line in the text
    e.preventDefault(); e.stopImmediatePropagation();
    step(e.shiftKey ? -1 : 1);
  }, true);

  var FP = {
    start: start,
    next: function () { return step(1); },
    back: function () { return step(-1); },
    stop: stop,
    get on() { return FPS.on; },
    targets: function () { return allTargets(); },
  };

  /* ───────────── the panel ───────────── */
  function injectCSS() {
    if (document.getElementById("ias-chk-css")) return;
    var st = document.createElement("style");
    st.id = "ias-chk-css";
    st.textContent = [
      ".ias-chk{font:14px/1.45 var(--font-ui,system-ui,sans-serif);color:var(--text,#1b1a17)}",
      ".ias-chk h3{font:600 18px/1.25 var(--font-display,Georgia,serif);margin:0 0 4px;padding:0;border:0}",
      ".ias-chk-style{margin:10px 0 0;font-size:12.5px;color:var(--text-muted,#6b6358)}.ias-chk-style button{padding:3px 10px;min-height:24px;font-size:11.5px}",
      ".ias-chk-lead{margin:0 0 12px;color:var(--text-2,#3d3830);font-size:13px}",
      ".ias-chk h4{font:600 11px/1 var(--font-mono,ui-monospace,monospace);letter-spacing:.08em;text-transform:uppercase;margin:14px 0 6px;color:var(--text-muted,#6b6358)}",
      ".ias-chk h4.is-must{color:var(--danger-ink,#7a1a14)}",
      ".ias-chk ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:6px}",
      ".ias-chk-row,.ias-chk-row-h>div{min-width:0}.ias-chk-row small{overflow-wrap:anywhere}",
      ".ias-chk-row{border:1px solid var(--rule,#d9d1c3);border-left:4px solid var(--ochre,#c99a2e);border-radius:8px;padding:8px 10px;background:var(--surface,#fbf8f2)}",
      ".ias-chk-row.is-must{border-left-color:var(--accent,#d6452f)}",
      ".ias-chk-row-h{display:flex;gap:8px;align-items:flex-start}",
      ".ias-chk-row-h b{flex:1;font-weight:600;font-size:13.5px}",
      ".ias-chk-row small{display:block;color:var(--text-muted,#6b6358);font-size:12px;margin-top:2px}",
      ".ias-chk-sub{margin:6px 0 0!important;gap:3px!important}",
      ".ias-chk-sub li{display:flex;gap:8px;align-items:center;font-size:12.5px}",
      ".ias-chk-sub li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".ias-chk-sub li em{font-style:normal;color:var(--text-muted,#6b6358);font-size:11.5px;white-space:nowrap}",
      ".ias-chk button:not(.ias-btn){width:auto;margin:0;font:600 12px/1 var(--font-ui,system-ui);padding:6px 12px;border-radius:999px;border:1px solid var(--rule-strong,#bdb3a2);background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);cursor:pointer;min-height:28px}",
      ".ias-chk button:not(.ias-btn):hover{border-color:var(--text,#1b1a17)}",
      ".ias-chk button.is-primary:not(.ias-btn){background:var(--ink,#1b1a17);border-color:var(--ink,#1b1a17);color:var(--paper,#f4efe6)}",
      ".ias-chk-sub button:not(.ias-btn){padding:3px 10px;min-height:24px;font-size:11.5px}",
      ".ias-chk-row-h .ias-btn{flex:none}",
      ".ias-chk-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;align-items:center}",
      ".ias-chk-btns small{color:var(--text-muted,#6b6358);font-size:12px}",
      ".ias-chk-ok{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:8px;background:var(--ok-soft,#dcebdd);color:var(--ok-ink,#23472d);font-weight:600}",
      ".ias-chk-ok small{display:block;font-weight:400}",
      ".ias-chk-compact{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 12px;border-radius:8px;font-size:13px;background:var(--accent-soft,#f7ddd5);color:var(--danger-ink,#7a1a14)}",
      ".ias-chk-compact.is-ok{background:var(--ok-soft,#dcebdd);color:var(--ok-ink,#23472d)}",
      ".ias-chk-compact span{flex:1;min-width:0}",
      ".ias-chk button:focus-visible,.ias-chk-fp button:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
      ".ias-chk-fp{position:fixed;left:0;right:0;margin:0 auto;width:max-content;top:4px;z-index:100002;display:flex;flex-wrap:wrap;gap:8px;align-items:center;max-width:calc(100vw - 32px);padding:6px 8px 6px 14px;border-radius:12px;background:var(--ink,#1b1a17);color:var(--paper,#f4efe6);box-shadow:0 8px 28px rgba(0,0,0,.35);font:13px/1.3 var(--font-ui,system-ui,sans-serif)}",
      ".ias-chk-fp[hidden]{display:none}",
      ".ias-chk-fp.is-low{top:auto;bottom:16px}",
      "@media (min-width:1100px){body:has(#article-section-modal.active) .ias-chk-fp:not(.is-low){left:auto;right:16px;margin:0;max-width:calc(46vw - 40px)}}", /* the section dialog is a side sheet on the left */
      ".ias-chk-fp-t{font-weight:700}",
      ".ias-chk-fp-n{font:600 12px/1 var(--font-mono,ui-monospace,monospace);padding:4px 8px;border-radius:999px;background:rgba(255,255,255,.14)}",
      ".ias-chk-fp-w{max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#ffd54a}",
      ".ias-chk-fp-w.is-done{color:#9fd3a8}",
      ".ias-chk-fp-b{width:auto;margin:0;min-height:32px;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:transparent;color:inherit;font:600 12.5px/1 var(--font-ui,system-ui);cursor:pointer}",
      ".ias-chk-fp-b.is-primary{background:var(--paper,#f4efe6);color:var(--ink,#1b1a17);border-color:var(--paper,#f4efe6)}",
      ".ias-chk-fp-k{opacity:.7;font-size:11px;max-width:150px;line-height:1.25}",
      ".ias-chk-flash{outline:3px solid #ffd54a!important;outline-offset:2px;transition:outline-color .6s}",
      ".ias-chk-how{display:block;margin-top:4px;color:var(--ink,#1b1a17)!important;font-weight:500}",
      ".ias-chk-sub>li[hidden]{display:none!important}",
      ".ias-chk .ias-chk-sub button.ias-chk-go{display:flex!important;gap:8px;align-items:baseline;width:100%!important;min-width:0;box-sizing:border-box;margin:0!important;padding:7px 8px!important;min-height:0!important;border:0!important;border-radius:7px!important;background:transparent!important;box-shadow:none!important;cursor:pointer;text-align:left;font:inherit!important;font-size:12.5px!important;color:inherit!important}",
      ".ias-chk .ias-chk-sub button.ias-chk-go:hover{background:var(--accent-soft,#f7ddd5)!important}",
      ".ias-chk .ias-chk-sub button.ias-chk-go:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:1px}",
      ".ias-chk .ias-chk-sub li .ias-chk-go-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".ias-chk .ias-chk-sub li .ias-chk-go em{flex:0 1 auto;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-style:normal;font-size:11.5px;color:var(--text-muted,#6b6358)}",
      ".ias-chk .ias-chk-sub li .ias-chk-go-a{flex:none;overflow:visible;font-weight:600;font-size:12px;color:var(--accent-strong,#c73e29)}",
      ".ias-chk .ias-chk-sub>li{display:block}",
      ".ias-chk-showall{padding-top:4px}",
      /* where a Fix landed: a strong yellow selection and a small "Type to replace" pointer */
      "body.ias-fp-on input::selection,body.ias-fp-on textarea::selection,body.ias-fp-on .ql-editor ::selection,body.ias-fp-on [contenteditable=true] ::selection{background:#ffd54a;color:#1b1a17}",
      ".ias-chk-here{position:fixed;z-index:100003;pointer-events:none;padding:5px 10px;border-radius:8px;background:#ffd54a;color:#1b1a17;font:700 12.5px/1.2 var(--font-ui,system-ui,sans-serif);box-shadow:0 4px 14px rgba(0,0,0,.25);transition:opacity .3s}",
      ".ias-chk-here::after{content:'';position:absolute;left:16px;bottom:-6px;border:6px solid transparent;border-bottom:0;border-top-color:#ffd54a}",
      ".ias-chk-here.is-below::after{bottom:auto;top:-6px;border-top:0;border-bottom:6px solid #ffd54a}",
      ".ias-chk-nextph{margin-right:auto!important}",
      ".ias-chk-hintfix{margin-left:6px}",
      ".ias-chk-mount .ias-chk-more{margin-top:16px}",
      ".ias-chk-mount .ias-chk>h3{display:none}", /* the step already names it */
      ".ias-chk-morei{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--rule,#d9d1c3)}",
      ".ias-chk-morei:first-child{border-top:0}",
      ".ias-chk-morei>div{flex:1;min-width:0}.ias-chk-morei b{display:block;font-weight:600;font-size:13.5px}.ias-chk-morei small{display:block;color:var(--text-muted,#6b6358);font-size:12px}",
      ".ias-chk-morei .ias-btn{flex:none}",
      "@media (pointer:coarse){.ias-chk button{min-height:44px}}",
      "@media (max-width:900px){.ias-chk-fp-k{display:none}}",
      "@media (max-width:600px){.ias-chk-fp{gap:6px}.ias-chk-fp-w{max-width:60vw}}",
    ].join("\n");
    document.head.appendChild(st);
  }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(label, cls, fn) {
    var b = h("button", cls || "", label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  /* J5 / P1 hand-off: a fix started from Check comes back to the Check step once its editor closes
     (section dialog Save/Cancel, the block editor, the picture toolbar); not during the walk-through */
  var back = null;
  function editorOpen() {
    return !!document.querySelector("#article-section-modal.active, [id='3d-section-modal'].active, #hotspot-section-modal.active, .ias2de:not([hidden]), .ias-pt:not([hidden])");
  }
  function fromCheck(fn) {
    return function () {
      var onCheck = false;
      try { onCheck = !!(IAS.nav && IAS.nav.step && IAS.nav.step() === "check") || !!document.querySelector(".iap-dlg .ias-chk:not(.ias-chk-compact)"); } catch (e) {}
      if (onCheck) {
        back = { at: Date.now(), seen: false };
        clearInterval(back.iv);
        var b = back;
        b.iv = setInterval(function () {
          if (back !== b || Date.now() - b.at > 20 * 60000) { clearInterval(b.iv); return; }
          var open = editorOpen();
          if (open) { b.seen = true; return; }
          if (!b.seen) { if (Date.now() - b.at > 4000) { clearInterval(b.iv); back = null; } return; } // nothing opened (e.g. a toast)
          if (FPS.on) return; // the walk-through goes on by itself
          clearInterval(b.iv); back = null;
          try { if (IAS.nav && IAS.nav.go && IAS.nav.step && IAS.nav.step() !== "check") IAS.nav.go("check"); } catch (e) {}
        }, 300);
      }
      return fn.apply(this, arguments);
    };
  }
  var SHOW_FIRST = 4;
  var expanded = {}; // item id -> "Show all" opened (kept across re-renders)
  function rowNode(it, must) {
    var li = h("li", "ias-chk-row" + (must ? " is-must" : ""));
    var top = h("div", "ias-chk-row-h");
    var txt = h("div");
    txt.style.flex = "1";
    txt.appendChild(h("b", "", it.title));
    var one = it.kind !== "placeholders" && it.sub && it.sub.length === 1 ? it.sub[0] : null;
    var det = (it.detail || "") + (one ? (it.detail ? " " : "") + "Where: " + one.label + (one.where && one.where !== one.label ? " (" + one.where + ")" : "") + "." : "");
    if (det) txt.appendChild(h("small", "", det));
    if (it.detailFix && it.sub && it.sub.length) txt.appendChild(h("small", "ias-chk-how", it.detailFix));
    top.appendChild(txt);
    // one item: "Fix" goes to it. Several: each line below goes to its own place; the row button walks through all
    var many = it.sub && it.sub.length > 1;
    if (it.fix) {
      var lbl = it.kind === "placeholders" ? "One by one ›" : many ? "One by one ›" : "Fix";
      var rb = button(lbl, "ias-btn ias-btn--secondary ias-btn--small", fromCheck(function () { it.fix(); }));
      if (many) rb.title = "Go to the first one; Enter (or Next ›) goes on to the next";
      top.appendChild(rb);
    }
    li.appendChild(top);
    if (it.sub && it.sub.length > (it.kind === "placeholders" ? 0 : 1)) {
      var ul = h("ul", "ias-chk-sub");
      var open = !!expanded[it.id];
      it.sub.forEach(function (s, k) {
        var x = h("li");
        if (!open && k >= SHOW_FIRST) x.hidden = true;
        // the whole line is the button: click the words or "Go to it"
        var go = button("", "ias-chk-go", fromCheck(s.fix));
        go.title = "Go to it" + (s.where ? " (" + s.where + ")" : "");
        go.appendChild(h("span", "ias-chk-go-t", s.label));
        if (s.where) go.appendChild(h("em", "", s.where));
        go.appendChild(h("span", "ias-chk-go-a", "Go to it ›"));
        x.appendChild(go);
        ul.appendChild(x);
      });
      if (it.sub.length > SHOW_FIRST) {
        var more = h("li", "ias-chk-showall");
        var mb = button(open ? "Show fewer" : "Show all " + it.sub.length, "ias-btn ias-btn--quiet ias-btn--small", function () {
          expanded[it.id] = !expanded[it.id];
          var on = !!expanded[it.id];
          Array.prototype.forEach.call(ul.children, function (c, k) { if (c !== more && k >= SHOW_FIRST) c.hidden = !on; });
          mb.textContent = on ? "Show fewer" : "Show all " + it.sub.length;
          mb.setAttribute("aria-expanded", on ? "true" : "false");
        });
        mb.setAttribute("aria-expanded", open ? "true" : "false");
        more.appendChild(mb);
        ul.appendChild(more);
      }
      if (it.count > it.sub.length) ul.appendChild(h("li", "", "… and " + (it.count - it.sub.length) + " more"));
      li.appendChild(ul);
    }
    return li;
  }
  // first thing to fix (must, then worth)
  function fixNext(sum) {
    sum = sum || summary();
    var it = sum.must[0] || sum.worth[0];
    if (!it) { toast("Nothing left to fix: ready to publish.", "success"); return false; }
    it.fix();
    return true;
  }
  function render(host, opts) {
    opts = opts || {};
    injectCSS();
    try { if (IAS.style && IAS.style.run && !opts.noLayoutRun) IAS.style.run(); } catch (e) {}
    var sum = summary();
    host.textContent = "";
    var box = h("section", "ias-chk");
    box.setAttribute("aria-label", "Before you publish");
    if (sum.ready) {
      var ok = h("div", "ias-chk-ok");
      ok.setAttribute("role", "status");
      ok.appendChild(h("span", "", "✓"));
      var t = h("div");
      t.appendChild(document.createTextNode("Ready to publish"));
      t.appendChild(h("small", "", layoutState.running ? "No template words or pictures left, every picture is yours and described. Still checking the layout…" : "No template words or pictures left, every picture is yours and described, byline and date are in."));
      ok.appendChild(t);
      box.appendChild(ok);
      styleLine(box, sum);
      if (opts.onPublish) {
        var bs0 = h("div", "ias-chk-btns");
        bs0.appendChild(button("Continue to publish", "is-primary ias-btn ias-btn--primary", function () { opts.onPublish(); }));
        box.appendChild(bs0);
      }
    } else {
      box.appendChild(h("h3", "", "Before you publish"));
      box.appendChild(h("p", "ias-chk-lead", "A quick check of what readers would notice. Nothing here stops you: you can publish anyway."));
      // J1-2: House style (information only) sits above the lists, so a list that grows never moves its "Review"
      styleLine(box, sum);
      if (sum.must.length) {
        box.appendChild(h("h4", "is-must", "Fix before publishing (recommended)"));
        var ul = h("ul");
        sum.must.forEach(function (it) { ul.appendChild(rowNode(it, true)); });
        box.appendChild(ul);
      }
      if (sum.worth.length) {
        box.appendChild(h("h4", "", "Worth checking"));
        var ul2 = h("ul");
        sum.worth.forEach(function (it) { ul2.appendChild(rowNode(it, false)); });
        box.appendChild(ul2);
      }
      var bs = h("div", "ias-chk-btns");
      bs.appendChild(button("Fix next", "is-primary ias-chk-fixnext ias-btn ias-btn--primary", fromCheck(function () { fixNext(); })));
      if (opts.onPublish) bs.appendChild(button("Publish anyway", "ias-chk-anyway ias-btn ias-btn--quiet", function () { opts.onPublish(); }));
      box.appendChild(bs);
    }
    host.appendChild(box);
    // the layout + style check of the old Export dialog: run it once per opening, then redraw
    if (!opts.noLayoutRun) {
      runLayout(function () {
        if (host.isConnected && host.querySelector(".ias-chk:not(.ias-chk-compact)")) render(host, Object.assign({}, opts, { noLayoutRun: true }));
        else if (opts.onChange) opts.onChange();
      });
    }
    return sum;
  }
  function styleLine(box, sum) {
    if (!sum.style || !sum.style.count) return;
    var p = h("p", "ias-chk-style");
    p.appendChild(document.createTextNode("House style: " + sum.style.text + " (information only) "));
    p.appendChild(button("Review", "", function () { go("publish", "ias-style-panel"); }));
    box.appendChild(p);
  }
  // one line: "Not fixed: … · Review"
  function compact(host, sum, onReview) {
    injectCSS();
    sum = sum || summary();
    host.textContent = "";
    var c = h("div", "ias-chk ias-chk-compact" + (sum.ready ? " is-ok" : ""));
    c.setAttribute("role", "status");
    var parts = sum.must.concat(sum.worth).map(function (x) { return x.title; });
    c.appendChild(h("span", "", sum.ready ? "✓ Ready to publish" : "Not fixed yet: " + parts.slice(0, 3).join(" · ") + (parts.length > 3 ? " …" : "")));
    if (onReview) c.appendChild(button(sum.ready ? "Show check" : "Review", "", onReview));
    host.appendChild(c);
    return sum;
  }

  /* ───────── mount: the check as a list in a left panel (Check step, new design) ─────────
   * IAS.check.mount(el) → { refresh(), destroy() }. One main action: "Fix next" (or "Continue to
   * publish" when all is fine). Layout on phones / House style / Read-through (AI) sit under
   * "More checks" (closed) and open their own panels. The modal (open()) stays as the fallback. */
  function openWays() {
    var g = function () {
      if (IAS.publish && typeof IAS.publish.openWays === "function") return IAS.publish.openWays();
      if (IAS.publish && typeof IAS.publish.open === "function") return IAS.publish.open();
      if (typeof W.openExportArticleModal === "function") return W.openExportArticleModal();
    };
    if (IAS.lazy && (!IAS.publish || !IAS.publish.openWays)) return Promise.resolve(IAS.lazy("publish")).then(g, g);
    return Promise.resolve(g());
  }
  var MORE_LS = "ias.check.more";
  function moreChecks(sum) {
    var d = h("details", "ias-more ias-chk-more");
    try { d.open = localStorage.getItem(MORE_LS) === "1"; } catch (e) {}
    d.addEventListener("toggle", function () { try { localStorage.setItem(MORE_LS, d.open ? "1" : "0"); } catch (e) {} });
    var sm = h("summary", "", "More checks");
    d.appendChild(sm);
    var body = h("div", "ias-more-body");
    var lay = 0, sty = 0;
    try { lay = layoutIssues().length; } catch (e) {}
    sty = (sum && sum.style && sum.style.count) || 0;
    [
      ["Layout on phones", "Text that is too long, pictures and charts that are too small, gaps on phone and desktop." + (lay ? " " + lay + " to look at." : ""), "ias-layout-panel"],
      ["House style", "Your newsroom's spelling and style rules." + (sty ? " " + sty + " to look at." : ""), "ias-style-panel"],
      ["AI review", "Mark the parts the AI wrote as checked, and what readers are told about AI.", "ias-trust-panel"],
    ].forEach(function (x) {
      var tab = document.querySelector('#ias-subnav [data-panel="' + x[2] + '"]');
      if (tab && tab.offsetParent && !d.closest(".iap-dlg")) return; // the step already shows it as a tab
      var row = h("div", "ias-chk-morei");
      var t = h("div");
      t.appendChild(h("b", "", x[0]));
      t.appendChild(h("small", "", x[1]));
      row.appendChild(t);
      var b = button("Open", "ias-btn ias-btn--secondary ias-btn--small", function () { go("publish", x[2]); });
      b.setAttribute("aria-label", "Open " + x[0]);
      row.appendChild(b);
      body.appendChild(row);
    });
    d.appendChild(body);
    if (!body.children.length) d.hidden = true;
    return d;
  }
  function sigOf(sum) {
    return JSON.stringify([sum.ready, sum.must.map(function (x) { return x.id + x.count; }), sum.worth.map(function (x) { return x.id + x.count; })]);
  }
  function mount(el, opts) {
    if (!el) return null;
    opts = opts || {};
    injectCSS();
    if (el._iasChk) { el._iasChk.refresh(true); return el._iasChk; }
    var list = h("div", "ias-chk-mount-list"), sig = "", iv = 0;
    el.classList.add("ias-chk-mount");
    var draw = function (layoutRun) {
      var sum = render(list, { context: "panel", noLayoutRun: !layoutRun, onPublish: opts.onPublish || openWays, onChange: function () { draw(false); } });
      sig = sigOf(sum);
      var old = el.querySelector(":scope > .ias-chk-more");
      var more = moreChecks(sum);
      if (old) { more.open = old.open; old.replaceWith(more); } else el.appendChild(more);
    };
    el.textContent = "";
    el.appendChild(list);
    draw(true);
    // follow the article while the panel is on screen (not while the author is typing in it)
    iv = setInterval(function () {
      if (!el.isConnected) { clearInterval(iv); el._iasChk = null; return; }
      if (document.hidden || !el.offsetParent || el.contains(document.activeElement) && document.activeElement !== document.body) return;
      var s2;
      try { s2 = summary(); } catch (e) { return; }
      if (sigOf(s2) !== sig) draw(false);
    }, 2000);
    el._iasChk = {
      refresh: function (layoutRun) { draw(!!layoutRun); },
      destroy: function () { clearInterval(iv); el._iasChk = null; el.textContent = ""; el.classList.remove("ias-chk-mount"); },
    };
    return el._iasChk;
  }

  /* open: the Publish dialog with the check in front */
  function open() {
    var go2 = function () {
      if (IAS.publish && typeof IAS.publish.openCheck === "function") return IAS.publish.openCheck();
      if (IAS.publish && typeof IAS.publish.open === "function") return IAS.publish.open();
      if (typeof W.openExportArticleModal === "function") return W.openExportArticleModal();
    };
    if (IAS.lazy && (!IAS.publish || !IAS.publish.openCheck)) return Promise.resolve(IAS.lazy("publish")).then(go2, go2);
    return Promise.resolve(go2());
  }

  /* ───────────── wiring: old Export dialog, section editors, the placeholder hint ───────────── */
  function exportModal() {
    var m = document.getElementById("export-article-modal");
    var dlg = m && m.querySelector(".modal-dialog");
    if (!dlg) return;
    var box = dlg.querySelector(".ias-chk-export");
    if (!box) {
      box = h("div", "ias-chk-export");
      box.style.margin = "0 0 14px";
      var head = dlg.querySelector("h2, h3");
      if (head && head.parentNode === dlg) dlg.insertBefore(box, head.nextSibling); else dlg.insertBefore(box, dlg.firstChild);
    }
    var full = function () { render(box, { context: "export", onPublish: function () { compact(box, null, full); } }); };
    var s = summary();
    if (s.ready) compact(box, s, full); else full();
  }
  function wireExport() {
    var m = document.getElementById("export-article-modal");
    if (!m || m._iasChk || typeof MutationObserver !== "function") return !!(m && m._iasChk);
    m._iasChk = true;
    var was = false;
    new MutationObserver(function () {
      var on = m.classList.contains("active");
      if (on && !was) exportModal();
      was = on;
    }).observe(m, { attributes: true, attributeFilter: ["class"] });
    return true;
  }
  // "Next placeholder ›" in the section editors
  function wireModals() {
    ["article-section-modal", "3d-section-modal"].forEach(function (id) {
      var m = document.getElementById(id);
      var bs = m && m.querySelector(".modal-buttons");
      if (!bs || bs.querySelector(".ias-chk-nextph")) return;
      var b = h("button", "ias-btn ias-btn--secondary ias-chk-nextph", "Next placeholder ›"); // not .btn-cancel: Esc clicks the first .btn-cancel (ias-story.js closeTopModal)
      b.type = "button";
      b.title = "Select the next [bracketed] placeholder (Enter while one is selected)";
      b.addEventListener("click", function () {
        if (FPS.on) return step(1);
        var i = editIndex();
        var list = allTargets();
        var cur = FPS.cur;
        // the first one in this section that is not the one already selected, else the next section's
        var t = list.filter(function (x) { return x.sec === i && !(cur && key(x) === cur.key); })[0] || list.filter(function (x) { return x.sec > i; })[0] || list[0];
        if (!t) { toast("No placeholders left.", "success"); return; }
        start({ at: t });
      });
      bs.insertBefore(b, bs.firstChild);
    });
  }
  function syncModalButtons() {
    var any = null;
    Array.prototype.forEach.call(document.querySelectorAll(".ias-chk-nextph"), function (b) {
      var m = b.closest(".modal-overlay, [id$='-modal']");
      if (!m || !m.classList.contains("active")) return;
      if (any == null) any = allTargets().length;
      b.hidden = !any;
    });
  }
  // the Story hint "N placeholders left" gets a "Fix placeholders" button
  function wireHint() {
    var hint = document.querySelector("#ias-subnav .ias-guide-hint");
    if (!hint) return;
    var txt = (hint.querySelector(".ias-guide-hint-text") || hint).textContent || "";
    var on = !hint.hidden && /placeholder/i.test(txt);
    var b = hint.querySelector(".ias-chk-hintfix");
    if (!on) { if (b) b.hidden = true; return; }
    if (!b) {
      b = h("button", "ias-guide-next ias-chk-hintfix", "Fix placeholders");
      b.type = "button";
      b.title = "Walk through every placeholder: Enter for the next one, Esc to stop";
      b.addEventListener("click", function () { start(); });
      hint.appendChild(b);
    }
    b.hidden = false;
  }
  // IAS.nav.placeholders() counts the same placeholders as this check (A3: one number everywhere):
  // the [bracketed] words, then one "[Picture: …]" entry per template picture still in the article
  function placeholderTexts() {
    var out = allTargets();
    var r = out.map(function (t) { return t.kind === "picture" ? "[Picture: " + t.label + "]" : t.text; });
    r.firstSection = out.length ? out[0].sec : -1;
    r.words = out.filter(function (t) { return t.kind === "text"; }).length;
    r.pictures = out.length - r.words;
    try { r.samples = pictureTargets(true).length - r.pictures; } catch (e) { r.samples = 0; }
    return r;
  }
  function placeholderCount() { var r = placeholderTexts(); return { total: r.length, words: r.words, pictures: r.pictures, samples: r.samples }; }

  /* ── a click (or Tab) into a [bracketed] placeholder selects all of it, so typing replaces it.
     A second click in the same placeholder places the caret as usual. Fields in the studio only. ── */
  var phLast = "";
  function phRange(text, pos) {
    // a click to the right of a field's last "]" puts the caret after it: that is still this placeholder
    if (pos > 0 && text.charAt(pos - 1) === "]" && text.charAt(pos) !== "[") pos -= 1;
    var a = text.lastIndexOf("[", pos), b = text.indexOf("]", Math.max(0, pos - 1));
    if (a < 0 || b < 0 || b < a || b - a > 200) return null;
    if (text.slice(a + 1, b).indexOf("[") >= 0 || text.slice(a, pos).indexOf("]") >= 0) return null;
    return [a, b + 1];
  }
  function phSelect(t) {
    if (!t || FPS.on) return;
    if (t.closest && t.closest(".ias-as, .iap-dlg, #ias-help, .ias-help")) return;
    if ((t.tagName === "INPUT" && /^(text|search|url)?$/i.test(t.type || "")) || t.tagName === "TEXTAREA") {
      if (t.selectionStart !== t.selectionEnd) return;
      var r = phRange(t.value, t.selectionStart);
      if (!r) { phLast = ""; return; }
      var k = (t.id || t.name || "f") + ":" + r[0] + ":" + t.value.slice(r[0], r[1]);
      if (k === phLast) { phLast = ""; return; } // second click: the caret stays
      phLast = k;
      try { t.setSelectionRange(r[0], r[1]); } catch (e) {}
      return;
    }
    var root = t.closest && t.closest("[contenteditable=true], .ql-editor");
    if (!root) return;
    var sel = W.getSelection && W.getSelection();
    if (!sel || !sel.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== 3 || !root.contains(sel.anchorNode)) return;
    var n = sel.anchorNode, r2 = phRange(n.nodeValue, sel.anchorOffset);
    if (!r2) { phLast = ""; return; }
    var k2 = "ce:" + r2[0] + ":" + n.nodeValue.slice(r2[0], r2[1]);
    if (k2 === phLast) { phLast = ""; return; }
    phLast = k2;
    try { var rg = document.createRange(); rg.setStart(n, r2[0]); rg.setEnd(n, r2[1]); sel.removeAllRanges(); sel.addRange(rg); } catch (e) {}
  }
  // a field focused by a mouse press is handled on mouseup: selecting on focus raced the press, and the
  // mouseup then collapsed the selection and counted as the "second click" (caret instead of selection)
  var phDown = false;
  document.addEventListener("mousedown", function (e) { phDown = e.button === 0; }, true);
  document.addEventListener("mouseup", function (e) { phDown = false; if (e.button === 0 && !e.shiftKey) setTimeout(function () { phSelect(e.target); }, 0); }, true);
  document.addEventListener("focusin", function (e) {
    var t = e.target; // Tab into a field: select its first placeholder only when the field starts with one
    if (!t || !(t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (phDown) { phLast = ""; return; } // clicked into it: a new field, so this click is a first click
    setTimeout(function () { if (document.activeElement === t && t.selectionStart === t.selectionEnd && /^\s*\[/.test(t.value || "")) { phLast = ""; phSelect(t); phLast = ""; } }, 0); // a click after this still selects first
  }, true);

  function init() {
    injectCSS();
    document.addEventListener("click", function () { if (FPS.bar && !FPS.bar.hidden) setTimeout(placeBar, 60); }, true);
    var n = 0;
    (function again() {
      var ok = wireExport();
      wireModals();
      if (!ok && ++n < 40) setTimeout(again, 250);
    })();
    setInterval(function () {
      if (document.hidden) return;
      wireHint();
      syncModalButtons();
      placeBar();
      if (!FPS.on) slots(); // remember template pictures' descriptions (stale alt text)
    }, 1500);
  }

  IAS.check = {
    summary: summary,
    open: open,
    mount: mount,
    render: render,
    compact: compact,
    fixNext: function () { return fixNext(); },
    fixPlaceholders: FP,
    placeholderTexts: placeholderTexts,
    placeholderCount: placeholderCount, // {total, words, pictures, samples}: total = the count Check and the walk-through bar show
    is2D: is2D,
    runLayout: runLayout,
    _targets: allTargets,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
