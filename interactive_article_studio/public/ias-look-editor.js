/* ias-look-editor.js: movement and paper drawings for the frame around the work (plain JavaScript, no libraries).
   It only decorates: labels, order, focus and clicks stay with the studio's own code. Shared values: ias-look.css. */
(function () {
  "use strict";
  var D = document, W = window, $ = function (s, r) { return (r || D).querySelector(s); };
  var mq = W.matchMedia("(prefers-reduced-motion: reduce)");
  var SPRING = "cubic-bezier(.34,1.56,.64,1)", OUT = "cubic-bezier(.16,1,.3,1)";
  function still() { return mq.matches; }
  function move(el, frames, ms, ease, delay) {
    if (!el || still() || !el.animate) return null;
    return el.animate(frames, { duration: ms, easing: ease || OUT, delay: delay || 0, fill: "backwards" });
  }
  function deco(cls, tag) { var e = D.createElement(tag || "i"); e.className = cls; e.setAttribute("aria-hidden", "true"); return e; }
  // one run per frame, however many events ask for it
  function perFrame(fn) { var on = false; return function () { if (on) return; on = true; requestAnimationFrame(function () { on = false; try { fn(); } catch (e) {} }); }; }

  /* ── drawings: 42 x 42 cut-paper pictures, one per kind of section ── */
  var N = "#2b4a5e", C = "#e2705c", T = "#2e8c99", O = "#dca63c", G = "#4f8a5b", S = "#a9d5d6", K = "#f0e3cb", P2 = "#2c5f4c", Wt = "#fff", sh = 'opacity=".16"';
  function r(x, y, w, h, f, rx, more) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (rx || 0) + '" fill="' + f + '" ' + (more || "") + "/>"; }
  function p(d, f, more) { return '<path d="' + d + '" fill="' + f + '" ' + (more || "") + "/>"; }
  function c(x, y, q, f, more) { return '<circle cx="' + x + '" cy="' + y + '" r="' + q + '" fill="' + f + '" ' + (more || "") + "/>"; }
  function ln(d, col, w) { return '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (w || 2.4) + '" stroke-linecap="round" stroke-linejoin="round"/>'; }
  var photo = function (x, y, w, h) { // small landscape on paper
    var b = y + h - 3;
    return r(x + 1, y + 2, w, h, "#3a2c18", 2.5, sh) + r(x, y, w, h, Wt, 2.5) + r(x + 3, y + 3, w - 6, h - 6, S, 1) + c(x + w - 9, y + 9, 3, O) +
      p("M" + (x + 3) + " " + b + "V" + (b - 7) + "l7-8 7 8 4-4 " + (w - 24) + " 5V" + b + "z", G) + p("M" + (x + 3) + " " + b + "V" + (b - 3) + "q8-5 " + (w - 6) + " 0V" + b + "z", P2);
  };
  var ART = {
    text: r(9, 6, 26, 32, "#3a2c18", 2, sh) + r(8, 4, 26, 32, Wt, 2) + r(12, 9, 15, 4, N, 1) + ln("M13 18.500h16M13 23h16M13 27.500h11", "#9db1bd", 2),
    quote: r(6, 9, 32, 22, "#3a2c18", 4, sh) + p("M8 6h27a3 3 0 0 1 3 3v17a3 3 0 0 1-3 3H19l-7 8v-8H8a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z", N, 'stroke="#fff" stroke-width="1.6"') + p("M12 21v-5q0-4 5-5v3q-2 .5-2 2h2.500v5zM22 21v-5q0-4 5-5v3q-2 .5-2 2h2.500v5z", "#f6d9cf"),
    note: r(8, 7, 26, 31, "#3a2c18", 2, sh) + p("M7 5h19l8 8v23H7z", Wt) + p("M26 5v8h8z", "#9db1bd") + c(14, 15, 3.500, C) + ln("M13 24h15M13 29h10", N, 2.200),
    picture: photo(4, 7, 34, 27),
    scrolly: photo(4, 7, 34, 27) + r(19, 14, 16, 19, "#3a2c18", 2, sh) + r(18, 12, 16, 20, Wt, 2) + ln("M22 17h8M22 21h8M22 25h5", N, 2),
    sequence: '<g transform="rotate(-9 20 24)">' + r(4, 9, 28, 22, C, 2) + "</g>" + '<g transform="rotate(-3 20 24)">' + r(6, 9, 29, 22, O, 2) + "</g>" + photo(7, 11, 30, 23),
    compare: photo(4, 7, 34, 27) + p("M21 10h14v21H21z", N, 'opacity=".55"') + r(20, 5, 2.400, 31, C, 1) + c(21, 21, 4.500, C) + ln("M19.800 19.300L18 21l1.800 1.700M22.200 19.300L24 21l-1.800 1.700", Wt, 1.300),
    pins: photo(4, 7, 34, 27) + c(14, 16, 4.500, C) + c(27, 23, 4.500, N) + c(14, 16, 1.600, Wt) + c(27, 23, 1.600, Wt),
    video: r(5, 15, 32, 22, "#3a2c18", 3, sh) + r(4, 14, 32, 21, N, 3) + '<g transform="rotate(-8 4 13)">' + r(4, 7, 32, 7, "#1f3644", 1.500) + p("M9 7h5l-3 7H6zM19 7h5l-3 7h-5zM29 7h5l-3 7h-5z", Wt) + "</g>" + p("M17 19.500l9 5-9 5z", C),
    audio: c(21, 22, 16, "#3a2c18", sh) + c(20.500, 20.500, 16, C) + ln("M11.500 18v5M16 14v13M20.500 10.500v20M25 15v11M29.500 18v5", Wt, 2.600),
    chart: r(4, 32, 34, 4, N, 1) + r(7, 21, 6, 11, O, 1) + r(15, 14, 6, 18, C, 1) + r(23, 17, 6, 15, T, 1) + r(31, 7, 5, 25, G, 1),
    map: p("M4 12l11-5 12 5 11-5v24l-11 5-12-5-11 5z", "#3a2c18", 'opacity=".16" transform="translate(1 2)"') + p("M4 11l11-5v24L4 35z", "#cfe3c8") + p("M15 6l12 5v24l-12-5z", S) + p("M27 11l11-5v24l-11 5z", "#cfe3c8") + '<path d="M8 28q6-9 11-6t9-5" fill="none" stroke="' + C + '" stroke-width="2.200" stroke-dasharray="3 2.500"/>' + p("M29 6a5 5 0 0 1 5 5c0 4-5 9-5 9s-5-5-5-9a5 5 0 0 1 5-5z", C) + c(29, 11, 1.900, Wt),
    timeline: ln("M4 23h34", N, 2.600) + r(6, 7, 11, 9, O, 1.500) + r(25, 7, 11, 9, T, 1.500) + r(15.500, 29, 11, 8, C, 1.500) + ln("M11.500 16v7M30.500 16v7M21 23v6", N, 1.600) + c(11.500, 23, 3, O) + c(21, 23, 3, C) + c(30.500, 23, 3, T),
    table: r(5, 8, 33, 28, "#3a2c18", 2, sh) + r(4, 6, 33, 28, Wt, 2) + p("M4 8a2 2 0 0 1 2-2h29a2 2 0 0 1 2 2v5H4z", T) + p("M4 20h33v7H4z", "#dceff0") + ln("M15 13v21M26 13v21", "#a9cdd1", 1.300),
    play: r(5, 8, 32, 24, "#3a2c18", 3, sh) + r(4, 5, 32, 25, O, 3) + r(8, 10, 24, 5, Wt, 2.500) + r(8, 18, 24, 5, Wt, 2.500) + c(11, 12.500, 1.500, C) + p("M24 20l12 9-5.500 1 3 6-3 1.500-3-6-3.500 4z", N, 'stroke="#fff" stroke-width="1.400" stroke-linejoin="round"'),
    scene: p("M21 24l17 6-17 7-17-7z", "#3a2c18", sh) + p("M21 20l17 6.500-17 7-17-7z", "#cfe3c8") + p("M4 26.500l17 7v3l-17-7z", C) + p("M38 26.500l-17 7v3l17-7z", T) + p("M21 5l10 4.500v11L21 25z", "#3f7049") + p("M21 5L11 9.500v11L21 25z", "#6fa679") + p("M21 5l10 4.500L21 14 11 9.500z", "#a6cfae"),
    pop: p("M3 30l18-6 18 6-18 8z", N) + p("M3 27l18-6v13z", Wt) + p("M39 27l-18-6v13z", K) + r(12, 6, 18, 18, "#3a2c18", 1, sh) + r(11, 5, 18, 18, S, 1) + p("M11 23v-5l6-6 5 5 3-3 4 4v5z", G) + c(24, 9.500, 2, O),
  };
  function url(inner, w, h) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '">' + inner + "</svg>") + '")'; }
  var RULES = [ // [test on the kind's plain name, drawing, kind]: first match wins
    [/3d|splat|scan/i, "scene", "3d"], [/pop-up picture/i, "pop", "pics"],
    [/quiz|guess|draw it|calculator|find your|where do you|poll|choose|vote|slider game/i, "play", "play"],
    [/timeline/i, "timeline", "data"], [/map/i, "map", "data"], [/chart|numbers|stats|dot groups|diagram|rank/i, "chart", "data"], [/table|data/i, "table", "data"],
    [/before/i, "compare", "pics"], [/notes|hotspot/i, "pins", "pics"], [/video/i, "video", "pics"], [/audio/i, "audio", "pics"],
    [/scrolling text/i, "scrolly", "pics"], [/sequence|row|cards|layer|gallery/i, "sequence", "pics"], [/picture|photo|image|zoom/i, "picture", "pics"],
    [/how we did|document|note/i, "note", "words"], [/^[“"]|quote/i, "quote", "words"], [/^text$|chapter|standard/i, "text", "words"],
  ];
  function kindOf(name, sec) {
    if (sec && sec.layout === "quote") return ["quote", "words"];
    if (sec && sec.type === "3d") return ["scene", "3d"];
    for (var i = 0; i < RULES.length; i++) if (RULES[i][0].test(name)) return [RULES[i][1], RULES[i][2]];
    return sec && sec.layout === "ias2d" ? ["play", "play"] : ["text", "words"];
  }
  function artCSS() {
    var st = D.createElement("style");
    st.id = "lk-editor-art";
    st.textContent = Object.keys(ART).map(function (k) { return '#sections-list .ias-sr[data-lk-art="' + k + '"]{--lk-art:' + url(ART[k], 42, 42) + "}"; }).join("\n");
    D.head.appendChild(st);
  }

  /* ── a marker that slides from the old button to the new one ── */
  function slider(box, mark, find, after) {
    var last = null;
    return function () {
      var b = find(), old = last;
      if (!b || !b.offsetWidth) { box.classList.remove("lk-on"); mark.style.display = "none"; last = null; return; }
      var o = { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight, b: b };
      if (old && old.b === b && old.x === o.x && old.y === o.y && old.w === o.w && old.h === o.h) return;
      last = o;
      mark.style.display = ""; mark.style.width = o.w + "px"; mark.style.height = o.h + "px";
      var to = "translate(" + o.x + "px," + o.y + "px)";
      mark.style.transform = to;
      box.classList.add("lk-on");
      if (old && old.b !== b) {
        var x = Math.min(old.x, o.x), far = Math.max(old.x + old.w, o.x + o.w); // stretches towards the new step, then lets go
        move(mark, [{ transform: "translate(" + old.x + "px," + old.y + "px) scaleX(" + old.w / o.w + ")", easing: "ease-in" }, { transform: "translate(" + x + "px," + o.y + "px) scaleX(" + (far - x) / o.w + ")", offset: 0.35, easing: SPRING }, { transform: to }], 380, "linear");
      }
      if (after) after(o);
    };
  }
  function steps() {
    var nav = $("#ias-stage-nav");
    if (!nav) return;
    var mark = deco("lk-mark"), route = deco("lk-route");
    nav.insertBefore(mark, nav.firstChild); nav.insertBefore(route, nav.firstChild);
    var place = slider(nav, mark, function () { return $('button[aria-current="step"]', nav); }, function (o) {
      route.style.top = o.y + o.h - 1 + "px";
      route.style.setProperty("--lk-at", o.x + "px");
    });
    var go = perFrame(place);
    new MutationObserver(go).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current", "hidden", "class"] });
    if (W.ResizeObserver) { var ro = new ResizeObserver(go); ro.observe(nav); Array.prototype.forEach.call(nav.querySelectorAll("button"), function (b) { ro.observe(b); }); }
    if (D.fonts && D.fonts.ready) D.fonts.ready.then(go);
    place();
  }

  /* ── "Next" card: the strip fills from where it was ── */
  function guide() {
    var sub = $("#ias-subnav"), was = null;
    if (!sub) return;
    var look = function () {
      var i = $("#ias-fa .fa-mini > i"); if (!i) return;
      var now = parseFloat(i.style.width) || 0;
      var l = $("#ias-fa .fa-open .fa-l"), n = l && /(\d+)\D+(\d+)/.exec(l.textContent), bar = i.parentNode; // one piece per step
      if (n && bar.style.getPropertyValue("--lk-n") !== n[2]) bar.style.setProperty("--lk-n", n[2]);
      if (was !== null && now !== was && now) move(i, [{ transform: "scaleX(" + was / now + ")" }, { transform: "none" }], 600, was < now ? SPRING : OUT);
      was = now;
    };
    new MutationObserver(look).observe(sub, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
    look();
  }

  /* ── section cards ── */
  var list, mark, cards = { ids: [], pos: {} }, uid = 0, idOf = new WeakMap(), sigs = {}, viewIdx = -1;
  function sections() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function rows() { return Array.prototype.slice.call(list.querySelectorAll(".project-list-item.ias-sr")); }
  function signature(s) { return [s.type, s.layout, s.title || s.name, String(s.content || "").length, s.data ? JSON.stringify(s.data).length : 0].join("|"); }
  function identify(secs) { // the same section keeps its number, also when undo or a refresh gave us a copy
    var used = {}, next = {};
    secs.forEach(function (s) { var i = idOf.get(s); if (i) used[i] = 1; });
    var ids = secs.map(function (s) {
      if (!s || typeof s !== "object") return 0;
      var i = idOf.get(s), g = signature(s);
      if (!i) { i = (sigs[g] || []).filter(function (k) { return !used[k]; })[0] || ++uid; used[i] = 1; idOf.set(s, i); }
      (next[g] = next[g] || []).push(i);
      return i;
    });
    sigs = next;
    return ids;
  }
  function unfold(row, delay, ms) {
    move(row, [{ transform: "perspective(700px) rotateX(-82deg)", opacity: 0, transformOrigin: "50% 0" }, { opacity: 1, offset: 0.4 }, { transform: "perspective(700px) rotateX(0deg)", opacity: 1, transformOrigin: "50% 0" }], ms || 340, SPRING, delay);
  }
  function deal() { rows().filter(function (x) { return x.offsetParent; }).slice(0, 9).forEach(function (x, i) { unfold(x, i * 30, 300); }); }
  // a new card made behind a dialog waits, and unfolds when the dialog is gone
  var waiting = [];
  function covered() { return D.body.classList.contains("ias-live-on") || !!D.querySelector(".modal-overlay.active, .ias2de"); }
  function release() {
    if (!waiting.length || covered() || !list.offsetParent) return;
    var ids = waiting; waiting = [];
    rows().forEach(function (x, i) { if (ids.indexOf(cards.ids[i]) >= 0) unfold(x, 60, 420); });
  }
  function remember(rs, ids) { var pos = {}; rs.forEach(function (x, i) { if (x.offsetParent) pos[ids[i]] = x.offsetTop; }); cards = { ids: ids, pos: pos }; }
  function sync(replaced) {
    var secs = sections(), rs = rows(), old = cards;
    rs.forEach(function (x, i) {
      var chip = $(".ias-sec-type", x), nm = $(".project-name", x), name = chip ? chip.textContent.trim() : "", k = kindOf(name, secs[+x.getAttribute("data-index")]);
      if (x.getAttribute("data-lk-art") !== k[0]) x.setAttribute("data-lk-art", k[0]);
      if (x.getAttribute("data-lk-kind") !== k[1]) x.setAttribute("data-lk-kind", k[1]);
      var rest = nm && name.length > 3 ? nm.textContent.replace(name, "").trim() : "";
      x.toggleAttribute("data-lk-dup", !!rest && rest === name);
    });
    var ids = secs.length === rs.length ? identify(secs) : rs.map(function (x, i) { return "r" + i; });
    var visible = list.offsetParent && !D.querySelector(".ias-onb-backdrop");
    if (replaced && visible && ids.join() !== old.ids.join()) {
      var fresh = ids.filter(function (i) { return old.ids.indexOf(i) < 0; });
      if (fresh.length > 2 || !old.ids.length) deal();
      else rs.forEach(function (x, i) {
        if (!x.offsetParent) return;
        var from = old.pos[ids[i]];
        if (from == null) { if (fresh.indexOf(ids[i]) >= 0) { if (covered()) waiting.push(ids[i]); else unfold(x, 90, 420); } return; }
        var dy = from - x.offsetTop;
        if (Math.abs(dy) > 34) move(x, [{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], 380, SPRING);
      });
    }
    remember(rs, ids);
    showView(viewIdx, true);
  }
  function showView(idx, force) {
    if (!list || (idx === viewIdx && !force)) return;
    viewIdx = idx;
    var hit = null;
    rows().forEach(function (x) {
      var on = +x.getAttribute("data-index") === idx && !!x.offsetParent;
      if (on) hit = x;
      if (on !== x.hasAttribute("data-lk-view")) x.toggleAttribute("data-lk-view", on);
    });
    if (hit) mark.style.transform = "translateY(" + (hit.offsetTop + 18) + "px)";
    mark.classList.toggle("is-on", !!hit);
  }
  function sectionCards() {
    list = $("#sections-list");
    if (!list) return;
    mark = deco("lk-bookmark");
    list.parentNode.appendChild(mark);
    new MutationObserver(function (ms) {
      sync(ms.some(function (m) { return m.target === list && m.type === "childList"; }));
    }).observe(list, { childList: true, subtree: true });
    if (W.ResizeObserver) new ResizeObserver(perFrame(function () { if (list.offsetParent) { remember(rows(), cards.ids); showView(viewIdx, true); } })).observe(list);
    // the row menu is placed in window coordinates: a row that is still moving must settle first
    list.addEventListener("pointerdown", function (e) { var x = e.target.closest && e.target.closest(".ias-sr"); if (x && x.getAnimations) x.getAnimations().forEach(function (a) { if (!(a instanceof W.CSSTransition)) a.finish(); }); }, true);
    var wrote = D.body.classList.contains("ias-step-write");
    new MutationObserver(function () {
      var w = D.body.classList.contains("ias-step-write");
      if (w && !wrote) requestAnimationFrame(function () { if (list.offsetParent) { deal(); showView(viewIdx, true); } });
      wrote = w;
      release();
    }).observe(D.body, { attributes: true, attributeFilter: ["class"] });
    ["click", "keyup"].forEach(function (t) { D.addEventListener(t, function () { if (waiting.length) setTimeout(release, 60); }, true); });
    sync(false);
  }

  /* ── preview backdrop: four sheets of paper hills, a sun that goes down as the article is read ── */
  function hills() {
    var ridge = function (seed, base, amp) { // smooth line of hills, 1600 wide
      var q = [], n = 8, d;
      for (var i = -1; i <= n + 1; i++) q.push([i * 1600 / n, base - amp * (0.5 + 0.5 * Math.sin(i * 1.7 + seed) * Math.cos(i * 0.6 + seed * 2.3))]);
      d = "M" + q[0][0] + " " + q[0][1].toFixed(0);
      for (i = 1; i < q.length; i++) { var mx = (q[i - 1][0] + q[i][0]) / 2; d += "C" + mx + " " + q[i - 1][1].toFixed(0) + " " + mx + " " + q[i][1].toFixed(0) + " " + q[i][0] + " " + q[i][1].toFixed(0); }
      return { d: d + "V640H-200z", y: function (x) { var k = x / 200 + 1, a = Math.max(0, Math.min(q.length - 2, Math.floor(k))), t = k - a; t = t * t * (3 - 2 * t); return q[a][1] + (q[a + 1][1] - q[a][1]) * t; } };
    };
    var tree = function (x, y, s) { var g = '<g transform="translate(' + x + " " + (y + 4).toFixed(0) + ") scale(" + s + ')"><path d="M-3-12h6V2h-6z" fill="var(--lke-w2)"/>'; [[24, -10, -44], [19, -32, -62], [13, -52, -80]].forEach(function (t) { g += '<path d="M' + -t[0] + " " + t[1] + "L0 " + t[2] + "L" + t[0] + " " + t[1] + 'z" fill="var(--lke-t1)"/><path d="M0 ' + t[2] + "L" + t[0] + " " + t[1] + 'H0z" fill="var(--lke-t2)"/>'; }); return g + "</g>"; };
    var house = function (x, y, s) { return '<g transform="translate(' + x + " " + (y + 5).toFixed(0) + ") scale(" + s + ')"><path d="M-24-28L-10-42 4-28V0h-28z" fill="var(--lke-w1)"/><path d="M4-28h30V0H4z" fill="var(--lke-w2)"/><path d="M-10-46L26-46 38-27H5z" fill="var(--lke-r1)"/><path d="M-10-46l-17 19 4 2 13-14 13 14 4-2z" fill="var(--lke-r2)"/><path d="M-14-14h8V0h-8zM12-20h6v7h-6zM22-20h6v7h-6z" fill="var(--lke-t1)"/></g>'; };
    var A = ridge(0.4, 250, 190), B = ridge(2.1, 350, 170), E = ridge(4.4, 450, 130), F = ridge(1.2, 560, 110);
    var on = function (h, f, xs) { return xs.map(function (v) { return f(v[0], h.y(v[0]), v[1]); }).join(""); };
    var layers = [[A, "1", ""], [B, "2", on(B, tree, [[250, 0.7], [292, 0.95], [334, 0.65], [1240, 0.8], [1284, 0.6]])],
      [E, "3", on(E, tree, [[120, 1.2], [1420, 1.25], [1478, 0.95]]) + on(E, house, [[222, 1.15], [1330, 1.2]])], [F, "4", on(F, tree, [[330, 1.55], [390, 1.15], [1180, 1.3], [1500, 1.6]])]];
    var box = deco("lk-hills", "div");
    box.innerHTML = '<i class="lk-sun"></i>' + layers.map(function (l) {
      return '<svg viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice" focusable="false"><path d="' + l[0].d + '" fill="var(--lke-cut)" transform="translate(5 -9)"/>' + l[2] + '<path d="' + l[0].d + '" fill="var(--lke-h' + l[1] + ')" stroke="var(--lke-lit)" stroke-width="3"/></svg>';
    }).join("");
    return box;
  }
  function backdrop() {
    var pane = $("#ias-preview-pane"), vp = pane && $(".ias-pv-viewport", pane), dev = vp && $(".ias-pv-device", vp);
    if (!dev || $(".lk-hills", vp)) return !!dev;
    var box = hills(), sheets = Array.prototype.slice.call(box.children), read = 0, px = 0, py = 0, side = 0;
    vp.insertBefore(box, vp.firstChild);
    var paint = perFrame(function () {
      if (still()) { sheets.forEach(function (s) { s.style.transform = ""; }); return; }
      sheets.forEach(function (s, i) {
        if (!i) { s.style.transform = "translate(" + (px * -6 + read * 50).toFixed(1) + "px," + (read * vp.clientHeight * 0.34 + py * -4).toFixed(1) + "px)"; return; }
        s.style.transform = "translate(" + ((px * 5 + side) * i).toFixed(1) + "px," + (py * 2 * i - read * 9 * (4 - i) + 9).toFixed(1) + "px)";
      });
    });
    vp.addEventListener("pointermove", function (e) { if (e.pointerType === "touch") return; var b = vp.getBoundingClientRect(); px = (e.clientX - b.left) / b.width * 2 - 1; py = (e.clientY - b.top) / b.height * 2 - 1; paint(); }, { passive: true });

    // which section the reader sees: the page marks them with "Section N" comments
    var win = null, marks = null;
    var scan = function (doc) { var out = [], w = doc.createTreeWalker(doc.body, 128), n, m; while ((n = w.nextNode())) { m = /Section\s+(\d+)/.exec(n.nodeValue || ""); if (!m) continue; var el = n.nextSibling; while (el && el.nodeType !== 1) el = el.nextSibling; if (el) out.push([+m[1] - 1, el]); } return out; };
    var follow = perFrame(function () {
      var doc = win && win.document; if (!doc || !doc.body) return;
      var top = win.scrollY, room = doc.documentElement.scrollHeight - win.innerHeight, now = -1;
      if (!marks || (marks[0] && !marks[0][1].isConnected)) marks = scan(doc);
      marks.forEach(function (m) { if (m[1].getBoundingClientRect().top < win.innerHeight * 0.45) now = m[0]; });
      read = room > 0 ? Math.min(1, top / room) : 0;
      showView(now); paint();
    });
    var attach = function () {
      var f = $("iframe:not(.ias-pv-next)", dev), w = null;
      try { w = f && f.contentWindow; if (!w || !w.document) return; } catch (e) { return; }
      win = w; marks = null;
      w.removeEventListener("scroll", follow); w.addEventListener("scroll", follow, { passive: true });
      follow();
    };
    dev.addEventListener("load", attach, true);
    new MutationObserver(attach).observe($(".ias-pv-screen", dev), { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    attach();

    // the chosen device pops up from the paper with a spring; the hills swing round to it
    var group = $(".ias-pv-group--device", pane), dot = deco("lk-dev"), ORDER = ["phone", "tablet", "laptop", "desktop"];
    var size = function () { return dev.offsetWidth * (parseFloat(dev.getAttribute("data-scale")) || 1); };
    var kind = function () { return ORDER.filter(function (k) { return dev.classList.contains("dev-" + k); })[0]; };
    var was = kind(), wasW = size();
    if (group) {
      group.appendChild(dot);
      var pill = slider(group, dot, function () { return $('button[aria-pressed="true"]', group); }), goPill = perFrame(pill);
      new MutationObserver(goPill).observe(group, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
      if (W.ResizeObserver) new ResizeObserver(goPill).observe(group);
      pill();
    }
    new MutationObserver(perFrame(function () {
      var k = kind(), w = size();
      if (k !== was && !pane.classList.contains("is-reader") && w) {
        var s = Math.max(0.74, Math.min(1.16, Math.sqrt(wasW / w) || 1)), sc = parseFloat(dev.getAttribute("data-scale")) || 1, h = dev.offsetHeight * sc;
        move(dev, [{ scale: s, translate: w * (1 - s) / 2 + "px " + h * (1 - s) + "px", opacity: 0.55 }, { opacity: 1, offset: 0.3 }, { scale: 1, translate: "0px 0px", opacity: 1 }], 520, SPRING);
        side = (1 - ORDER.indexOf(k)) * 9; paint();
      }
      was = k; wasW = w;
    })).observe(dev, { attributes: true, attributeFilter: ["class", "style"] });
    paint();
    return true;
  }

  function start() {
    artCSS();
    [steps, guide, sectionCards].forEach(function (f) { try { f(); } catch (e) { if (W.console) console.warn("ias-look-editor", e); } });
    if (backdrop()) return;
    var mo = new MutationObserver(function () { if (backdrop()) mo.disconnect(); }); // the preview pane is made when it first opens
    mo.observe(D.body, { childList: true });
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
})();
