/* help/help-center.js — the Help Center dialog: home, topics, articles, instant search.
 * Loaded on first open by ias-help.js (IAS.lazy("help")), after help/articles.js.
 *
 *   IAS.helpCenter.open(target, opener)   target: article id, "cat:<id>", a search text, or null (home)
 *   IAS.helpCenter.close()
 *   IAS.helpCenter.search(query) -> [{ article, score }]   (also used by tests)
 *   IAS.helpCenter.onKey(e)                key handling (called by ias-help.js)
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.helpCenter) return;
  var DATA = IAS.helpData || { categories: [], articles: [] };
  var ARTS = DATA.articles;
  var BY_ID = {};
  ARTS.forEach(function (a) { BY_ID[a.id] = a; });
  var CATS = {};
  DATA.categories.forEach(function (c) { CATS[c.id] = c; });
  function cats() { return DATA.categories; }
  function catOf(a) { return a.cat; }
  function catT(a) { var c = CATS[catOf(a)]; return c ? c.title : ""; }

  /* ════════════════════════ text helpers ════════════════════════ */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function plain(s) {
    return String(s || "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[\[([\w-]+)\|([^\]]+)\]\]/g, "$2");
  }
  // **bold** and [[id|text]] links; everything else escaped
  function rich(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\[\[([\w-]+)\|([^\]]+)\]\]/g, function (m, id, t) {
        return BY_ID[id] ? '<a href="#help/' + id + '" data-article="' + id + '">' + t + "</a>" : t;
      });
  }
  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/⌘/g, " cmd ");
  }
  function words(s) {
    return norm(s).split(/[^a-z0-9]+/).filter(Boolean);
  }
  function stem(w) {
    if (w.length > 5 && /ing$/.test(w)) return w.slice(0, -3);
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 4 && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /ed$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  var STOP = {};
  ("a an the to do does did i im i'm me my we our you your it its is are be can could how what where when why which who " +
    "of in on at for with from into and or please want need help this that there here get way " +
    // words that say nothing about the topic: "save NOT working", "it DOESN'T show", "JUST"
    "not no dont don doesnt doesn isnt isn wont won cant cannot didnt didn arent aren t s just still so any some " +
    "ive id thing things anything something keep keeps " +
    // D4: everyday Spanish / French / Portuguese question words (accents are removed before this list is used)
    "como donde que cual cuando por para porque puedo pongo hago hacer se el la los las un una mi mis su sus en de del al y o es esta este lo " +
    "comment ou est ce je le les des du mon ma mes une et faire onde posso fazer meu minha os uma do da").split(" ").forEach(function (w) { STOP[w] = 1; });

  // everyday verbs that say little about the topic ("add a logo" is about the logo)
  var WEAK = {};
  "add make use change set put create show see edit new turn get".split(" ").forEach(function (w) { WEAK[w] = 1; });
  // symptom words ("save not working"): the topic is "save", the symptom only tips the scale
  "work working works broken problem issue wrong fail failed stuck happen happening".split(" ").forEach(function (w) { WEAK[stem(w)] = 1; WEAK[w] = 1; });

  // bounded Damerau-Levenshtein (adjacent swaps count as 1)
  function dist(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[lb];
  }
  // how well query token t matches word w (both stemmed): 0..1
  function quality(t, w) {
    if (t === w) return 1;
    if (t.length >= 3 && w.indexOf(t) === 0) return 0.75; // prefix while typing ("recor")
    if (t.length < 4) return 0;
    var max = t.length >= 7 ? 2 : 1;
    var d = dist(t, w, max);
    if (d <= max) return d === 1 ? 0.6 : 0.42;
    return 0;
  }

  /* ════════════════════════ search index ════════════════════════ */
  var FIELDS = [
    ["title", 10],
    ["kw", 8],
    ["summary", 4],
    ["cat", 2],
    ["text", 1.5],
  ];
  function uniqStems(s) {
    var seen = {}, out = [];
    words(s).forEach(function (w) {
      var st = stem(w);
      if (!seen[st]) { seen[st] = 1; out.push(st); }
    });
    return out;
  }
  var INDEX = ARTS.map(function (a) {
    var text = [].concat(a.body || [], a.steps || [], a.tips || []).map(plain).join(" ");
    var cat = CATS[a.cat] ? CATS[a.cat].title : "";
    return {
      a: a,
      raw: {
        title: norm(a.title),
        kw: (a.keywords || []).map(norm),
        summary: norm(plain(a.summary)),
      },
      // multi-word keywords as stem lists without stop words ("photos side by side" → photo side side)
      kwp: (a.keywords || []).map(function (k) { return words(k).filter(function (w) { return !STOP[w]; }).map(stem); }).filter(function (x) { return x.length > 1; }),
      f: {
        title: uniqStems(a.title),
        kw: uniqStems((a.keywords || []).join(" ")),
        summary: uniqStems(plain(a.summary)),
        cat: uniqStems(cat),
        text: uniqStems(text),
      },
    };
  });
  function queryTokens(q) {
    var all = words(q);
    var kept = all.filter(function (w) { return !STOP[w]; });
    if (!kept.length) kept = all;
    return kept.map(stem);
  }
  function search(q) {
    var toks = queryTokens(q);
    if (!toks.length) return [];
    var phrase = words(q).join(" ");
    var res = [];
    INDEX.forEach(function (it) {
      var score = 0, matched = 0;
      toks.forEach(function (t) {
        var ts = 0;
        FIELDS.forEach(function (fw) {
          var best = 0, list = it.f[fw[0]];
          for (var i = 0; i < list.length && best < 1; i++) {
            var qv = quality(t, list[i]);
            if (qv > best) best = qv;
          }
          ts += best * fw[1];
        });
        if (ts > 0) matched++;
        score += WEAK[t] ? ts * 0.35 : ts;
      });
      if (!matched) return;
      // topic match (New Design 2026-11): every strong word of the question is in the title or the
      // keywords → this article is ABOUT the question, not one that merely mentions a word of it
      var strong = toks.filter(function (t) { return !WEAK[t]; });
      if (strong.length) {
        var inTopic = strong.filter(function (t) {
          var l = it.f.title.concat(it.f.kw);
          for (var i = 0; i < l.length; i++) if (quality(t, l[i]) >= 0.75) return true;
          return false;
        }).length;
        if (inTopic === strong.length) score += strong.length > 1 ? 30 : 8;
        else if (strong.length > 1 && inTopic > 1) score += 8 * inTopic;
      }
      // a several-word keyword whose words are all in the question ("side by side" + "photo")
      var tset = {};
      toks.forEach(function (t) { tset[t] = 1; });
      var kwHit = 0;
      it.kwp.forEach(function (k) {
        if (k.every(function (w) { return tset[w]; })) kwHit = Math.max(kwHit, k.length);
      });
      if (kwHit) score += 12 + 8 * kwHit;
      // whole-phrase bonuses ("make it faster", "share link")
      if (phrase.length > 2) {
        if (new RegExp("(^|[^a-z0-9])" + phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9])").test(it.raw.title)) score += 25;
        for (var k = 0; k < it.raw.kw.length; k++) {
          if (it.raw.kw[k] === phrase) { score += 40; break; }
          if (it.raw.kw[k].indexOf(phrase) >= 0 || (phrase.indexOf(it.raw.kw[k]) >= 0 && it.raw.kw[k].indexOf(" ") > 0)) { score += 22; break; }
        }
        if (it.raw.summary.indexOf(phrase) >= 0) score += 6;
      }
      var cover = matched / toks.length;
      score *= cover * cover;
      if (score >= 3) res.push({ article: it.a, score: score });
    });
    res.sort(function (x, y) { return y.score - x.score; });
    return res;
  }
  // wrap matching words of plain text in <mark>
  function highlight(text, toks) {
    return esc(text).replace(/&[a-z#0-9]+;|[A-Za-z0-9À-ɏ]+/g, function (m) {
      if (m.charAt(0) === "&" && m.charAt(m.length - 1) === ";") return m;
      var st = stem(norm(m));
      for (var i = 0; i < toks.length; i++) {
        if (STOP[toks[i]]) continue;
        if (quality(toks[i], st) >= 0.42) return "<mark>" + m + "</mark>";
      }
      return m;
    });
  }
  function snippet(a, toks) {
    var parts = [plain(a.summary)].concat((a.steps || []).map(plain), (a.body || []).map(plain), (a.tips || []).map(plain));
    for (var p = 1; p < parts.length; p++) {
      var ws = uniqStems(parts[p]);
      var hit = toks.some(function (t) { return ws.some(function (w) { return quality(t, w) >= 0.6; }); });
      var inSummary = uniqStems(parts[0]).some(function (w) { return toks.some(function (t) { return quality(t, w) >= 0.6; }); });
      if (hit && !inSummary) return parts[p];
    }
    return parts[0];
  }

  /* ════════════════════════ DOM ════════════════════════ */
  var overlay, dlg, input, mainEl, navEl, backBtn, liveEl, opener = null;
  var floatBtn, floating = false;

  /* ── floating mode: a small window that stays on screen while you work ── */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  floating = lsGet("ias.help.float") === "1";
  function clampPos(r) {
    var vw = window.innerWidth, vh = window.innerHeight;
    var w = Math.min(Math.max(r.w || 420, 320), vw - 16), hh = Math.min(Math.max(r.h || Math.min(640, vh * 0.8), 260), vh - 16);
    var x = r.x == null ? vw - w - 16 : r.x, y = r.y == null ? 72 : r.y;
    x = Math.min(Math.max(8, x), vw - Math.min(w, 120) - 8); // keep a grab handle on screen
    y = Math.min(Math.max(8, y), vh - 48);
    return { x: x, y: y, w: w, h: hh };
  }
  function savedPos() {
    try { return JSON.parse(lsGet("ias.help.pos") || "{}") || {}; } catch (e) { return {}; }
  }
  function placeFloat(r) {
    var p = clampPos(r || savedPos());
    dlg.style.left = p.x + "px";
    dlg.style.top = p.y + "px";
    dlg.style.width = p.w + "px";
    dlg.style.height = p.h + "px";
    return p;
  }
  function storePos() {
    var r = dlg.getBoundingClientRect();
    lsSet("ias.help.pos", JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }));
  }
  function applyMode() {
    overlay.classList.toggle("ias-hc-overlay--float", floating);
    dlg.setAttribute("aria-modal", floating ? "false" : "true");
    document.documentElement.classList.toggle("ias-hc-open", isOpen() && !floating);
    if (floating) placeFloat();
    else { dlg.style.left = dlg.style.top = dlg.style.width = dlg.style.height = ""; }
    floatBtn.innerHTML = floating
      ? "<span aria-hidden='true'>⤢</span> Full view"
      : "<span aria-hidden='true'>⧉</span> Keep on screen";
    floatBtn.title = floating ? "Back to the large help window" : "Shrink help to a small window you can drag anywhere and keep open while you work";
    floatBtn.setAttribute("aria-pressed", floating ? "true" : "false");
  }
  function setFloating(on) {
    floating = !!on;
    lsSet("ias.help.float", floating ? "1" : "0");
    applyMode();
  }
  function initDrag(handle) {
    var drag = null;
    handle.addEventListener("pointerdown", function (e) {
      if (!floating || e.button !== 0) return;
      if (e.target.closest("input, button, a, select, textarea")) return;
      var r = dlg.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height, id: e.pointerId };
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      dlg.classList.add("is-dragging");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      placeFloat({ x: e.clientX - drag.dx, y: e.clientY - drag.dy, w: drag.w, h: drag.h });
    });
    function end(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      drag = null;
      dlg.classList.remove("is-dragging");
      storePos();
    }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    // remember a resize (CSS resize handle in the corner)
    if (typeof ResizeObserver === "function") {
      var t = null;
      new ResizeObserver(function () {
        if (!floating || !isOpen()) return;
        clearTimeout(t);
        t = setTimeout(storePos, 300);
      }).observe(dlg);
    }
    window.addEventListener("resize", function () { if (floating && isOpen()) placeFloat({ x: parseFloat(dlg.style.left), y: parseFloat(dlg.style.top), w: dlg.offsetWidth, h: dlg.offsetHeight }); });
  }
  var stack = []; // view history for Back
  var view = null; // { type: "home"|"cat"|"article"|"search", id, q }
  var results = [], active = -1;

  function h(tag, attrs, html) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (html != null) e.innerHTML = html;
    return e;
  }

  function build() {
    overlay = h("div", { class: "ias-hc-overlay", hidden: "" });
    dlg = h("div", { class: "ias-hc", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias-hc-title" });
    var head = h("div", { class: "ias-hc-head" });
    backBtn = h("button", { type: "button", class: "ias-hc-back", "aria-label": "Back", title: "Back (Alt+←)", hidden: "" }, "<span aria-hidden='true'>←</span> Back");
    var title = h("h2", { id: "ias-hc-title", class: "ias-hc-title" }, "<span class='ias-hc-mark' aria-hidden='true'>?</span> Help");
    var sw = h("div", { class: "ias-hc-searchwrap" });
    sw.innerHTML =
      '<svg class="ias-hc-searchicon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5 21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    input = h("input", {
      type: "search",
      id: "ias-hc-q",
      class: "ias-hc-q",
      role: "combobox",
      "aria-expanded": "false",
      "aria-controls": "ias-hc-results",
      "aria-autocomplete": "list",
      "aria-label": "Search help",
      placeholder: "Search help, e.g. “export”",
      autocomplete: "off",
      spellcheck: "false",
    });
    sw.appendChild(input);
    var closeBtn = h("button", { type: "button", class: "ias-hc-close", "aria-label": "Close help", title: "Close (Esc)" }, "<span aria-hidden='true'>×</span>");
    floatBtn = h("button", { type: "button", class: "ias-hc-back ias-hc-floatbtn" });
    head.appendChild(backBtn);
    head.appendChild(title);
    head.appendChild(sw);
    head.appendChild(floatBtn);
    head.appendChild(closeBtn);

    var body = h("div", { class: "ias-hc-body" });
    navEl = h("nav", { class: "ias-hc-nav", "aria-label": "Help topics" });
    mainEl = h("div", { class: "ias-hc-main", tabindex: "-1" });
    liveEl = h("div", { class: "ias-hc-sr", "aria-live": "polite", role: "status" });
    body.appendChild(navEl);
    body.appendChild(mainEl);
    dlg.appendChild(head);
    dlg.appendChild(body);
    dlg.appendChild(liveEl);
    overlay.appendChild(dlg);
    document.body.appendChild(overlay);

    renderNav();

    closeBtn.addEventListener("click", close);
    floatBtn.addEventListener("click", function () { setFloating(!floating); });
    initDrag(head);
    // tick off steps while following them
    mainEl.addEventListener("click", function (e) {
      var li = e.target.closest ? e.target.closest(".ias-hc-steps li") : null;
      if (!li || e.target.closest("a, button")) return;
      li.classList.toggle("is-done");
      li.setAttribute("aria-checked", li.classList.contains("is-done") ? "true" : "false");
    });
    mainEl.addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".ias-hc-steps li")) {
        e.preventDefault();
        e.target.click();
      }
    });
    backBtn.addEventListener("click", back);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) close(); });
    input.addEventListener("input", function () { onQuery(input.value); });
    dlg.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("[data-article],[data-cat],[data-home],[data-query],[data-show],[data-call]") : null;
      if (!t || !dlg.contains(t)) return;
      e.preventDefault();
      if (t.hasAttribute("data-article")) go({ type: "article", id: t.getAttribute("data-article") });
      else if (t.hasAttribute("data-cat")) go({ type: "cat", id: t.getAttribute("data-cat") });
      else if (t.hasAttribute("data-home")) go({ type: "home" });
      else if (t.hasAttribute("data-query")) { input.value = t.getAttribute("data-query"); onQuery(input.value); input.focus(); }
      else if (t.hasAttribute("data-show")) showMe(t.getAttribute("data-show"));
      else if (t.hasAttribute("data-call")) callAction(t.getAttribute("data-call"));
    });
    // images: hide a broken one instead of showing an empty frame
    dlg.addEventListener("error", function (e) {
      if (e.target && e.target.tagName === "IMG") {
        var fig = e.target.closest("figure");
        if (fig) fig.hidden = true;
      }
    }, true);
  }

  function renderNav() {
    var html = '<button type="button" class="ias-hc-navbtn" data-home="1">Home</button>';
    cats().forEach(function (c) {
      html += '<button type="button" class="ias-hc-navbtn" data-cat="' + c.id + '">' + esc(c.title) + "</button>";
    });
    navEl.innerHTML = html;
  }
  function markNav() {
    var key = view ? (view.type === "home" ? "home" : view.type === "cat" ? view.id : view.type === "article" && BY_ID[view.id] ? catOf(BY_ID[view.id]) : "") : "";
    Array.prototype.forEach.call(navEl.querySelectorAll("button"), function (b) {
      var k = b.hasAttribute("data-home") ? "home" : b.getAttribute("data-cat");
      if (k === key) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  /* ── views ── */
  function go(v, noPush) {
    if (v.type === "article" && !BY_ID[v.id]) v = { type: "home" };
    if (v.type === "cat" && !CATS[v.id]) v = { type: "home" };
    if (!noPush && view && view.type !== "search" && !(view.type === v.type && view.id === v.id)) stack.push(view);
    if (v.type !== "search" && input.value) {
      input.value = "";
      setExpanded(false);
    }
    view = v;
    backBtn.hidden = !stack.length;
    if (v.type === "home") renderHome();
    else if (v.type === "cat") renderCat(v.id);
    else if (v.type === "article") renderArticle(v.id);
    else if (v.type === "search") renderResults(v.q);
    markNav();
    if (v.type !== "search") {
      mainEl.scrollTop = 0;
      var hd = mainEl.querySelector("h3");
      if (hd && document.activeElement !== input) {
        hd.setAttribute("tabindex", "-1");
        hd.focus({ preventScroll: true });
      }
    }
  }
  function back() {
    if (view && view.type === "search") {
      input.value = "";
      setExpanded(false);
      var prev = stack.pop() || { type: "home" };
      return go(prev, true);
    }
    if (!stack.length) return go({ type: "home" }, true);
    go(stack.pop(), true);
    backBtn.hidden = !stack.length;
  }

  var POPULAR = ["Record camera", "Add text", "Export", "Share link", "Voice", "Make it faster"];
  function renderHome() {
    var s = DATA.articles.filter(function (a) { return a.cat === "faq"; }).slice(0, 6);
    var html =
      '<section class="ias-hc-hero">' +
      '<img src="help/img/getting-started.webp" alt="" loading="lazy" decoding="async" width="400" height="250">' +
      "<div><h3>How can we help?</h3>" +
      "<p>Type what you want to do in the search box, or pick a topic.</p>" +
      '<div class="ias-hc-chips" aria-label="Popular searches">' +
      POPULAR.map(function (p) { return '<button type="button" class="ias-hc-chip" data-query="' + esc(p.toLowerCase()) + '">' + esc(p) + "</button>"; }).join("") +
      "</div>" +
      '<button type="button" class="ias-hc-primary" data-article="getting-started">Getting started in 5 minutes →</button>' +
      (IAS.firstArticle ? ' <button type="button" class="ias-hc-secondary" data-call="checklist">Show “Your first article” steps</button>' : "") +
      "</div></section>" +
      '<h4 class="ias-hc-sub">Topics</h4><div class="ias-hc-cats">';
    cats().forEach(function (c) {
      var n = ARTS.filter(function (a) { return catOf(a) === c.id; }).length;
      html +=
        '<button type="button" class="ias-hc-cat" data-cat="' + c.id + '"><span class="ias-hc-cat-t">' + esc(c.title) + "</span>" +
        '<span class="ias-hc-cat-b">' + esc(c.blurb) + '</span><span class="ias-hc-cat-n">' + n + " articles</span></button>";
    });
    html += '</div><h4 class="ias-hc-sub">Quick answers</h4><ul class="ias-hc-list">';
    s.forEach(function (a) { html += listItem(a); });
    html += "</ul>";
    mainEl.innerHTML = html;
  }
  function listItem(a, toks) {
    var t = toks ? highlight(a.title, toks) : esc(a.title);
    var sn = toks ? highlight(snippet(a, toks), toks) : esc(plain(a.summary));
    return '<li><a href="#help/' + a.id + '" data-article="' + a.id + '"><span class="ias-hc-li-t">' + t + '</span><span class="ias-hc-li-s">' + sn + "</span></a></li>";
  }
  function renderCat(id) {
    var c = CATS[id];
    var html = '<p class="ias-hc-crumb"><a href="#help" data-home="1">Help</a> › ' + esc(c.title) + "</p><h3>" + esc(c.title) + '</h3><p class="ias-hc-lead">' + esc(c.blurb) + '</p><ul class="ias-hc-list">';
    ARTS.filter(function (a) { return catOf(a) === id; }).forEach(function (a) { html += listItem(a); });
    mainEl.innerHTML = html + "</ul>";
  }

  // panel id → [stage, panel] using the editor's own stage list
  function stageFor(panel) {
    var st = IAS.nav && IAS.nav.stages;
    if (!st) return null;
    for (var i = 0; i < st.length; i++)
      for (var j = 0; j < st[i].panels.length; j++) if (st[i].panels[j].id === panel) return [st[i].id, panel, st[i].label, st[i].panels[j].label];
    return null;
  }
  var SHOW = {
    "iap-dlg": { label: "Open Publish", run: function () { IAS.publish && IAS.publish.open && IAS.publish.open(); } },
    "ias-preview-pane": { label: "Open the preview", run: function () { var b = document.getElementById("ias-preview-toggle"); if (b && !(IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen())) b.click(); } },
    "ias-onb-start": { label: "Open the template gallery", run: function () { IAS.onboarding && IAS.onboarding.showStart && IAS.onboarding.showStart(); } },
    "ias-rec": { label: "Open Restore from autosave", run: function () { IAS.recovery && IAS.recovery.open && IAS.recovery.open(); } },
    "ias-project-menu": { label: "Open the Project menu", run: function () { IAS.project && IAS.project.openMenu && IAS.project.openMenu(); } },
    "performance-modal": { label: "Open Performance settings", run: function () { IAS.perf && IAS.perf.openSettings && IAS.perf.openSettings(); } },
    "iasc-share": { label: "Open Share", run: function () { IAS.collab && IAS.collab.open && IAS.collab.open(); } },
    "export-article-modal": { label: "Open Publish", run: function () { IAS.publish && IAS.publish.open && IAS.publish.open(); } },
    "ias-timeline-dock": { label: "Show the timeline", run: function () { var d = document.getElementById("ias-timeline-dock"); if (d) d.scrollIntoView({ block: "nearest" }); } },
  };
  function showLabel(panel) {
    var s = stageFor(panel);
    if (s) return "Show me: " + s[2] + " › " + s[3];
    return SHOW[panel] ? SHOW[panel].label : null;
  }
  function showMe(panel) {
    var s = stageFor(panel);
    if (!floating) close();
    setTimeout(function () {
      try {
        if (s && IAS.nav && IAS.nav.go) IAS.nav.go(s[0], s[1]);
        else if (SHOW[panel]) SHOW[panel].run();
      } catch (e) { /* the editor may not be ready */ }
    }, 30);
  }
  function callAction(name) {
    if ((name === "tour" || name === "start") && IAS.onboarding) {
      close();
      setTimeout(function () {
        if (name === "tour" && IAS.onboarding.startTour) IAS.onboarding.startTour();
        if (name === "start" && IAS.onboarding.showStart) IAS.onboarding.showStart({ fromMenu: true });
      }, 30);
    }
    if (name === "checklist" && IAS.firstArticle && IAS.firstArticle.show) {
      close();
      setTimeout(function () { IAS.firstArticle.show(); }, 30);
    }
    if (name === "shortcuts" && IAS.shortcuts && IAS.shortcuts.open) {
      close();
      setTimeout(function () { IAS.shortcuts.open(); }, 30);
    }
    if (name === "roles") {
      if (IAS.auth && IAS.auth.showRoles) {
        if (!floating) close();
        setTimeout(function () { IAS.auth.showRoles(); }, 30);
      }
    }
  }

  function figure(img, side) {
    if (!img || !img.src) return "";
    var shot = img.kind === "shot";
    var dots = "", legend = "";
    (img.callouts || []).forEach(function (c) {
      dots += '<span class="ias-hc-dot" style="left:' + +c.x + "%;top:" + +c.y + '%" aria-hidden="true">' + esc(c.n) + "</span>";
      legend += '<li><span class="ias-hc-dot ias-hc-dot--static" aria-hidden="true">' + esc(c.n) + "</span><span>" + rich(c.label) + "</span></li>";
    });
    return (
      '<figure class="ias-hc-fig' + (shot ? " ias-hc-fig--shot" : " ias-hc-fig--illus") + (side ? " ias-hc-fig--side" : "") + '"><div class="ias-hc-figbox">' +
      '<img src="' + esc(img.src) + '" alt="' + esc(img.alt || "") + '" loading="lazy" decoding="async">' + dots + "</div>" +
      (legend ? '<ol class="ias-hc-legend" aria-label="What the numbers show">' + legend + "</ol>" : "") +
      "</figure>"
    );
  }
  function renderArticle(id) {
    var a = BY_ID[id], ac = catOf(a), c = CATS[ac];
    var html =
      '<article class="ias-hc-art" aria-labelledby="ias-hc-art-title">' +
      '<p class="ias-hc-crumb"><a href="#help" data-home="1">Help</a> › <a href="#help/' + ac + '" data-cat="' + ac + '">' + esc(c ? c.title : "") + "</a></p>" +
      '<h3 id="ias-hc-art-title">' + esc(a.title) + "</h3>" +
      (a.illus ? figure(a.illus, true) : "") +
      '<p class="ias-hc-lead">' + rich(a.summary) + "</p>";
    var shotFirst = a.img && a.img.kind === "shot";
    if (a.img && !shotFirst) html += figure(a.img);
    (a.body || []).forEach(function (p) { html += "<p>" + rich(p) + "</p>"; });
    if (a.img && shotFirst) html += figure(a.img);
    if (a.steps && a.steps.length) {
      html += '<p class="ias-hc-stephint">Tip: click a step to tick it off. <strong>Keep on screen</strong> keeps this open next to your work.</p>' +
        '<ol class="ias-hc-steps">' + a.steps.map(function (s) { return '<li role="checkbox" aria-checked="false" tabindex="0">' + rich(s) + "</li>"; }).join("") + "</ol>";
    }
    var acts = "";
    var sl = a.panel ? showLabel(a.panel) : null;
    if (sl) acts += '<button type="button" class="ias-hc-primary" data-show="' + esc(a.panel) + '">' + esc(sl) + " →</button>";
    if (a.action) acts += '<button type="button" class="ias-hc-secondary" data-call="' + esc(a.action.call) + '">' + esc(a.action.label) + "</button>";
    if (acts) html += '<div class="ias-hc-acts">' + acts + "</div>";
    if (a.tips && a.tips.length) {
      html += '<aside class="ias-hc-tips" aria-label="Tips"><h4>Tips</h4><ul>' + a.tips.map(function (t) { return "<li>" + rich(t) + "</li>"; }).join("") + "</ul></aside>";
    }
    var rel = (a.related || []).filter(function (r) { return BY_ID[r]; });
    if (rel.length) {
      html += '<h4 class="ias-hc-sub">Related</h4><ul class="ias-hc-rel">' + rel.map(function (r) {
        return '<li><a href="#help/' + r + '" data-article="' + r + '">' + esc(BY_ID[r].title) + "</a></li>";
      }).join("") + "</ul>";
    }
    html += "</article>";
    mainEl.innerHTML = html;
  }

  /* ── search ── */
  function setExpanded(on) {
    input.setAttribute("aria-expanded", on ? "true" : "false");
    if (!on) input.removeAttribute("aria-activedescendant");
  }
  var qTimer = null;
  function onQuery(q) {
    clearTimeout(qTimer);
    if (!q.trim()) {
      if (view && view.type === "search") back();
      return;
    }
    if (!view || view.type !== "search") {
      if (view) stack.push(view);
      view = { type: "search", q: q };
      backBtn.hidden = false;
      markNav();
    }
    view.q = q;
    renderResults(q);
  }
  function renderResults(q) {
    results = search(q).slice(0, 12);
    active = results.length ? 0 : -1;
    var toks = queryTokens(q);
    var html = '<p class="ias-hc-count">' + (results.length ? results.length + (results.length === 1 ? " result" : " results") + " for “" + esc(q) + "”" : "") + "</p>";
    if (results.length) {
      html += '<ul id="ias-hc-results" class="ias-hc-results" role="listbox" aria-label="Search results">';
      results.forEach(function (r, i) {
        var a = r.article, c = CATS[catOf(a)];
        html +=
          '<li id="ias-hc-opt-' + i + '" role="option" aria-selected="' + (i === active) + '" data-article="' + a.id + '" class="ias-hc-opt">' +
          '<span class="ias-hc-opt-cat">' + esc(c ? c.title : "") + "</span>" +
          '<span class="ias-hc-opt-t">' + highlight(a.title, toks) + "</span>" +
          '<span class="ias-hc-opt-s">' + highlight(snippet(a, toks), toks) + "</span></li>";
      });
      html += "</ul>";
      setExpanded(true);
      input.setAttribute("aria-activedescendant", "ias-hc-opt-0");
    } else {
      html +=
        '<div class="ias-hc-empty" id="ias-hc-results"><h3>No match for “' + esc(q) + "”</h3><p>Try a simpler word, for example:</p>" +
        '<div class="ias-hc-chips">' + POPULAR.map(function (p) { return '<button type="button" class="ias-hc-chip" data-query="' + esc(p.toLowerCase()) + '">' + esc(p) + "</button>"; }).join("") +
        '</div><p>Or browse the <a href="#help/faq" data-cat="faq">FAQ &amp; troubleshooting</a>.</p></div>';
      setExpanded(false);
    }
    mainEl.innerHTML = html;
    liveEl.textContent = results.length ? results.length + " results. Use the arrow keys to choose, Enter to open." : "No results.";
  }
  function moveActive(d) {
    if (!results.length) return;
    active = (active + d + results.length) % results.length;
    Array.prototype.forEach.call(mainEl.querySelectorAll(".ias-hc-opt"), function (li, i) {
      li.setAttribute("aria-selected", i === active ? "true" : "false");
      if (i === active) li.scrollIntoView({ block: "nearest" });
    });
    input.setAttribute("aria-activedescendant", "ias-hc-opt-" + active);
  }

  /* ── keys (routed here by ias-help.js while help is open) ── */
  function focusables() {
    return Array.prototype.filter.call(
      dlg.querySelectorAll("button, [href], input, [tabindex]:not([tabindex='-1'])"),
      function (n) { return !n.disabled && !n.hidden && n.offsetParent !== null; }
    );
  }
  function onKey(e) {
    var k = e.key;
    if (k === "Escape") {
      e.preventDefault();
      if (e.target === input && input.value) { input.value = ""; onQuery(""); return; }
      return close();
    }
    if (k === "Tab") {
      if (floating) return; // floating window is not modal: Tab may leave it
      var f = focusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.altKey && k === "ArrowLeft") { e.preventDefault(); return back(); }
    if (e.target === input && view && view.type === "search") {
      if (k === "ArrowDown") { e.preventDefault(); return moveActive(1); }
      if (k === "ArrowUp") { e.preventDefault(); return moveActive(-1); }
      if (k === "Enter" && active >= 0 && results[active]) {
        e.preventDefault();
        return go({ type: "article", id: results[active].article.id });
      }
    }
    // "/" or any letter typed outside a field jumps into search
    if (k === "/" && e.target !== input) { e.preventDefault(); input.focus(); input.select(); return; }
    if (e.target !== input && k.length === 1 && /\S/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey && k !== " ") {
      input.focus();
    }
  }

  /* ── open / close ── */
  function isOpen() { return !!(overlay && !overlay.hidden); }
  function open(target, from) {
    if (!overlay) build();
    var was = isOpen();
    if (!was) {
      opener = from && from !== document.body ? from : document.activeElement;
      overlay.hidden = false;
      renderNav();
      applyMode();
      stack = [];
      view = null;
    }
    var t = target == null ? "" : String(target);
    if (t && BY_ID[t]) go({ type: "article", id: t }, !was);
    else if (t.indexOf("cat:") === 0) go({ type: "cat", id: t.slice(4) }, !was);
    else if (t) {
      go({ type: "home" }, true);
      input.value = t;
      onQuery(t);
    } else if (!was) go({ type: "home" }, true);
    if (!t || !BY_ID[t]) setTimeout(function () { input.focus(); }, 0);
    else setTimeout(function () { var hd = mainEl.querySelector("h3"); if (hd) { hd.setAttribute("tabindex", "-1"); hd.focus({ preventScroll: true }); } }, 0);
  }
  function close() {
    if (!isOpen()) return;
    if (floating) storePos();
    overlay.hidden = true;
    document.documentElement.classList.remove("ias-hc-open");
    var o = opener;
    opener = null;
    if (o && o.focus && document.contains(o)) try { o.focus(); } catch (e) {}
  }

  IAS.helpCenter = {
    open: open,
    close: close,
    isOpen: isOpen,
    isFloating: function () { return floating && isOpen(); },
    setFloating: setFloating,
    onKey: onKey,
    search: search,
    root: function () { return overlay; },
    articles: ARTS,
  };
})();
