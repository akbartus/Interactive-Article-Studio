/* ias-look-start.js: motion for the studio's own screens (plain JavaScript, no libraries)
 * Area "start": the "Start your article" window, the template page, the blank choice, the
 * "Building…" card. Only decorates what ias-start.js and templates/api.js draw: every added
 * element is aria-hidden and takes no clicks, and the window works the same without this file. */
(function () {
  "use strict";
  if (window.__iasLookStart || !window.MutationObserver) return;
  window.__iasLookStart = true;

  var calmMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var hoverMQ = window.matchMedia("(hover: hover) and (pointer: fine)");
  function calm() { return calmMQ.matches || !document.body.animate; }
  var OUT = "cubic-bezier(0.16, 1, 0.3, 1)", SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";

  function zoom(el) { return el.currentCSSZoom || 1; } // "larger text" zooms the window; screen distances need dividing
  function div(cls, html) {
    var d = document.createElement("div");
    d.className = cls;
    d.setAttribute("aria-hidden", "true");
    if (html) d.innerHTML = html;
    return d;
  }

  /* ───────── cut-paper drawing, in code (colours are CSS variables, so the dark theme gets a night) ───────── */
  function path(d, fill, more) { return '<path d="' + d + '" fill="' + fill + '" ' + (more || "") + "/>"; }
  function poly(p, fill) { return '<polygon points="' + p + '" fill="' + fill + '"/>'; }
  function rect(x, y, w, h, fill, r) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '"' + (r ? ' rx="' + r + '"' : "") + "/>"; }
  // a cut hill: the coloured sheet with two paper edges showing above it
  function hill(d, fill, e1, e2) {
    return '<g transform="translate(0 -7)">' + path(d, e2 || "var(--s-ochre)") + '</g><g transform="translate(0 -3.5)">' + path(d, e1 || "var(--s-cream)") + "</g>" + path(d, fill);
  }
  function pine(x, y, s, a, b) {
    var o = rect(x - 2.5 * s, y - 8 * s, 5 * s, 9 * s, "var(--s-wood)");
    [[17, 6, 26], [14, 20, 24], [10, 34, 22]].forEach(function (t) {
      var w = t[0] * s, y0 = y - t[1] * s, y1 = y0 - t[2] * s;
      o += poly((x - w) + "," + y0 + " " + x + "," + y1 + " " + x + "," + (y0 + 3 * s), a || "var(--s-pine-l)") + poly((x + w) + "," + y0 + " " + x + "," + y1 + " " + x + "," + (y0 + 3 * s), b || "var(--s-pine)");
    });
    return o;
  }
  function round(x, y, s, c) { return rect(x - 2 * s, y - 14 * s, 4 * s, 15 * s, "var(--s-wood)") + '<circle cx="' + x + '" cy="' + (y - 23 * s) + '" r="' + 13 * s + '" fill="' + (c || "var(--s-leaf)") + '"/><path d="M' + x + " " + (y - 36 * s) + "a" + 13 * s + " " + 13 * s + " 0 0 1 0 " + 26 * s + 'Z" fill="#1b3a2c" opacity=".18"/>'; }
  function peak(x, y, w, h, a, b) {
    var t = y - h, k = 0.3, l = x - w * k, r = x + w * k * 0.9, c = t + h * k;
    return poly((x - w) + "," + y + " " + x + "," + t + " " + (x + w * 0.12) + "," + y, a) + poly((x + w * 0.9) + "," + y + " " + x + "," + t + " " + (x + w * 0.12) + "," + y, b) +
      poly(x + "," + t + " " + l + "," + c + " " + (x - w * 0.12) + "," + (c - 5) + " " + (x + w * 0.036) + "," + (c + 5), "var(--s-snow)") + poly(x + "," + t + " " + (x + w * 0.036) + "," + (c + 5) + " " + (x + w * 0.14) + "," + (c - 4) + " " + r + "," + c, "var(--s-snow-d)");
  }
  // gable end to the front, the long side turned away to the right
  function house(x, y, w, h, wall, roof, o) {
    o = o || {};
    var d = o.d || w * 0.9, g = w * 0.55, m = x + w / 2, s = "";
    s += poly((x + w) + "," + y + " " + (x + w + d) + "," + (y - 4) + " " + (x + w + d) + "," + (y - h) + " " + (x + w) + "," + (y - h), "var(--s-wall-d)");
    s += poly(x + "," + y + " " + x + "," + (y - h) + " " + m + "," + (y - h - g) + " " + (x + w) + "," + (y - h) + " " + (x + w) + "," + y, wall);
    s += rect(m + d * 0.62, y - h - g - 5, 6, 14, "var(--s-wall-d)");
    s += poly((m - 1) + "," + (y - h - g - 4) + " " + (m + d) + "," + (y - h - g - 4) + " " + (x + w + d + 4) + "," + (y - h + 2) + " " + (x + w + 4) + "," + (y - h + 3), roof);
    s += path("M" + (x - 4) + " " + (y - h + 3) + "L" + m + " " + (y - h - g - 3) + "L" + (x + w + 4) + " " + (y - h + 3), "none", 'stroke="var(--s-roof-d)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"');
    s += rect(m - w * 0.12, y - h * 0.62, w * 0.24, h * 0.62, "var(--s-door)");
    s += rect(x + w * 0.1, y - h * 0.8, w * 0.18, h * 0.3, "var(--s-win)") + rect(x + w * 0.72, y - h * 0.8, w * 0.18, h * 0.3, "var(--s-win)");
    for (var i = 0; i < (o.n || 2); i++) s += rect(x + w + d * (0.16 + i * 0.4), y - h * 0.78, d * 0.24, h * 0.34, "var(--s-win)");
    return s;
  }
  function pin(x, y, c, s) { return '<g transform="translate(' + x + " " + y + ") scale(" + s + ')"><path d="M0 0C-5-11-13-16-13-27a13 13 0 0 1 26 0C13-16 5-11 0 0Z" fill="' + c + '"/><circle cy="-27" r="6" fill="#fff"/></g>'; }
  function cloud(x, y, s) { return '<g transform="translate(' + x + " " + y + ") scale(" + s + ')"><path d="M4 32a12 12 0 0 1 1-23 18 18 0 0 1 33-5 13 13 0 0 1 20 9 10 10 0 0 1 2 19Z" fill="var(--s-cloud)"/><path d="M4 32a12 12 0 0 1-10-7c18 4 52 5 73-3a10 10 0 0 1-7 10Z" fill="var(--s-cloud-d)"/></g>'; }
  function svg(inner, vb, par) { return '<svg viewBox="' + vb + '" preserveAspectRatio="' + (par || "xMaxYMax slice") + '" focusable="false">' + inner + "</svg>"; }

  function sceneLayers() {
    var c = "var(--s-";
    return [
      // [name, depth (px it follows the pointer), drawing]
      ["sun", 3, '<circle cx="655" cy="86" r="52" fill="' + c + 'sun3)"/><circle cx="655" cy="86" r="42" fill="' + c + 'sun2)"/><circle cx="655" cy="86" r="31" fill="' + c + 'sun)"/>'],
      ["clouds", 6, cloud(560, 98, 0.95) + cloud(945, 22, 1.25) + cloud(790, 30, 0.62)],
      ["far", 7, peak(770, 236, 150, 172, c + "far)", c + "far-d)") + peak(1085, 236, 150, 190, c + "far)", c + "far-d)") + peak(930, 236, 170, 212, c + "far2)", c + "far2-d)")],
      ["mid", 11, hill("M-40 262V206C80 186 170 214 290 200S500 156 600 170 760 196 850 158 1010 150 1160 176V262Z", c + "mid)", c + "cream)", c + "coral)") +
        [560, 592, 626].map(function (x, i) { return pine(x, 172 + i, 0.62 + (i % 2) * 0.2, c + "mid-t)", c + "mid-t2)"); }).join("") + pine(1060, 164, 0.9, c + "mid-t)", c + "mid-t2)") + pine(1096, 168, 1.1, c + "mid-t)", c + "mid-t2)")],
      ["town", 16, house(1000, 184, 34, 26, c + "wall)", c + "slate)") + round(300, 206, 0.8) + round(326, 208, 1.05, c + "leaf2)") + house(792, 186, 30, 24, c + "wall3)", c + "roof2)") +
        // the town hall, with its clock
        rect(900, 116, 30, 72, c + "wall)") + rect(930, 118, 9, 70, c + "wall-d)") + poly("895,117 915,84 935,117", c + "slate)") + poly("915,84 944,115 935,117", c + "slate-d)") + '<circle cx="915" cy="132" r="8" fill="' + c + 'cream)" stroke="' + c + 'roof-d)" stroke-width="2"/><path d="M915 127v5h4" stroke="' + c + 'door)" stroke-width="1.8" fill="none"/>' + rect(908, 152, 14, 36, c + "door)", 7) +
        rect(939, 146, 46, 42, c + "wall2)") + rect(939, 140, 50, 7, c + "roof-d)") + [946, 959, 972].map(function (x) { return rect(x, 154, 7, 12, c + "win)"); }).join("") +
        hill("M640 262C700 196 790 182 880 184S1060 176 1160 190V262Z", c + "hill)", c + "cream)", c + "teal)")],
      ["near", 24, house(838, 214, 46, 34, c + "wall)", c + "roof2)", { n: 2 }) + round(945, 212, 1.15) + round(818, 214, 0.9, c + "leaf2)") +
        house(1012, 216, 40, 30, c + "wall2)", c + "roof)") +
        hill("M-40 262V226C90 214 200 236 330 226S560 236 660 222 800 206 900 210 1050 206 1160 216V262Z", c + "front)", c + "cream)", c + "red)") +
        path("M560 262C600 240 700 246 742 236S748 222 800 220 850 216 862 214L878 214C880 222 838 226 826 230S830 244 790 250 690 252 680 262Z", c + "road)") +
        path("M618 262C650 244 730 250 768 240S776 226 818 224 866 220 870 215", "none", 'class="lks-route" stroke="' + c + 'red)" stroke-width="3" stroke-dasharray="7 6" stroke-linecap="round"')],
      ["pins", 28, '<g class="lks-pin">' + pin(772, 227, c + "navy)", 0.95) + '</g><g class="lks-pin">' + pin(870, 214, c + "red)", 1.25) + "</g>"],
      ["front", 38, '<g transform="translate(0 -9)">' + hill("M-40 262V234C100 222 220 240 380 235S640 243 760 240 960 224 1160 216V262Z", c + "deep)", c + "cream)", c + "ochre)") +
        pine(1104, 234, 1.75) + pine(1054, 236, 1.2) + pine(706, 243, 0.75) + pine(22, 234, 1.1) + pine(48, 236, 0.75) +
        // the reporter, camera in hand, on the way to the story
        '<g transform="translate(636 241)"><path d="M-9 0 0-30 9 0Z" fill="' + c + 'red)"/><path d="M0-30 9 0H1Z" fill="#000" opacity=".16"/><circle cy="-34" r="7" fill="#f3c9a2"/><path d="M-7-35a7 7 0 0 1 14 0Z" fill="' + c + 'ink)"/><path d="M4-22h9" stroke="' + c + 'red)" stroke-width="4" stroke-linecap="round"/><rect x="11" y="-28" width="12" height="9" rx="2" fill="' + c + 'ink)"/><circle cx="18" cy="-23.500" r="2.600" fill="' + c + 'sky)"/></g></g>'],
    ];
  }
  function buildScene() {
    var s = div("lks-scene");
    sceneLayers().forEach(function (l, i) {
      var o = div("lks-l lks-l-" + l[0], '<div class="lks-pop" style="--i:' + i + '">' + svg(l[2], "-30 0 1180 256") + "</div>");
      o.__depth = l[1];
      s.appendChild(o);
    });
    s.appendChild(div("lks-birds", [0, 1, 2].map(function () { return '<span class="lks-bird"><i></i><i></i></span>'; }).join("")));
    return s;
  }

  /* the small pop-up page: lies flat (2D) or stands up (3D); also the picture of the "Building…" card */
  function book() {
    var c = "var(--s-";
    return div("lks-book", '<div class="lks-bk-page"><div class="lks-bk-sky"></div>' +
      '<div class="lks-bk-l" style="--i:0">' + svg('<circle cx="160" cy="34" r="17" fill="' + c + 'sun)"/>' + peak(70, 96, 56, 74, c + "far2)", c + "far2-d)") + peak(134, 96, 46, 54, c + "far)", c + "far-d)"), "0 0 200 96") + "</div>" +
      '<div class="lks-bk-l" style="--i:1">' + svg(house(92, 86, 26, 20, c + "wall)", c + "roof)") + round(158, 88, 0.8) + hill("M0 96V82C40 74 80 90 120 84S180 80 200 84V96Z", c + "hill)"), "0 0 200 96") + "</div>" +
      '<div class="lks-bk-l" style="--i:2">' + svg(pine(28, 92, 1) + pine(50, 94, 0.7) + pine(180, 93, 0.8) + hill("M0 96V91C60 86 140 94 200 90V96Z", c + "deep)", c + "cream)", c + "red)"), "0 0 200 96") + "</div>" +
      '<div class="lks-bk-text"><i></i><i></i><i></i><i></i></div></div>');
  }

  /* the drawings on the three ways to begin; parts named a, b, c move on hover (CSS) */
  var LINES = function (x, y, w, c) { return w.map(function (k, i) { return rect(x, y + i * 9, k, 4, c, 2); }).join(""); };
  var ART = {
    draft: '<g class="b">' + rect(44, 10, 66, 84, "#fffdf8", 5) + path("M49 15h56v34H49Z", "#a9d5d6") + path("M49 49V38l14-12 12 10 10-7 20 16v4Z", "#4f8a5b") + '<circle cx="94" cy="24" r="5" fill="#dca63c"/>' + rect(50, 56, 42, 7, "#d6452f", 2) + LINES(50, 69, [52, 46, 30], "#b9b0a0") + "</g>" +
      '<g class="a">' + rect(8, 18, 60, 78, "#f0e3cb", 4) + LINES(15, 28, [44, 38, 46, 30, 42, 36, 20], "#2b4a5e") + "</g>" +
      '<g class="c"><path d="M66 100 100 66l9 9-34 34-13 4Z" fill="#e2705c"/><path d="m66 100 9 9-13 4Z" fill="#1b1a17"/><path d="m100 66 5-5a4 4 0 0 1 6 0l3 3a4 4 0 0 1 0 6l-5 5Z" fill="#fbf4e4"/></g>',
    template: '<g class="a">' + rect(30, 16, 62, 76, "#fffdf8", 5) + path("M35 21h52v36H35Z", "#fbf0d6") + rect(42, 38, 8, 19, "#2e8c99") + rect(54, 30, 8, 27, "#dca63c") + rect(66, 44, 8, 13, "#d6452f") + LINES(36, 65, [46, 38, 24], "#b9b0a0") + "</g>" +
      '<g class="b">' + rect(30, 16, 62, 76, "#fffdf8", 5) + path("M35 21h52v36H35Z", "#e2efe2") + path("M50 21h10l8 36H54Z", "#5fa9b5") + path("M38 52C52 30 64 56 82 28", "none", 'stroke="#d6452f" stroke-width="2.500" stroke-dasharray="4 3"') + LINES(36, 65, [40, 46, 30], "#b9b0a0") + "</g>" +
      '<g class="c">' + rect(30, 16, 62, 76, "#fffdf8", 5) + path("M35 21h52v36H35Z", "#a9d5d6") + path("M35 57V45l16-14 14 12 9-6 13 10v10Z", "#2e8c99") + path("M35 57v-6c18-6 34 4 52-2v8Z", "#4f8a5b") + poly("62,52 62,44 69,38 76,44 76,52", "#fbf4e4") + poly("59,45 69,36 79,45", "#d6452f") + rect(36, 63, 40, 6, "#1b1a17", 2) + LINES(36, 74, [46, 34], "#b9b0a0") + "</g>",
    blank: '<g class="a">' + rect(26, 18, 66, 78, "#d6452f", 5) + '</g><g class="b">' + rect(26, 14, 66, 78, "#2e8c99", 5) + '</g><g class="c"><path d="M31 10h42l19 19v54a5 5 0 0 1-5 5H31a5 5 0 0 1-5-5V15a5 5 0 0 1 5-5Z" fill="#fffdf8"/><path d="M73 10v14a5 5 0 0 0 5 5h14Z" fill="#e8dcc2"/><path class="plus" d="M59 42v26M46 55h26" stroke="#1b1a17" stroke-width="5" stroke-linecap="round"/></g>',
  };

  // colour with meaning: words = navy, pictures = coral, data and maps = teal, explained step by step = ochre, places in 3D = green
  var KIND = { Article: "navy", Feature: "coral", Culture: "coral", Travel: "coral", Marketing: "coral", Property: "coral", Data: "teal", Civic: "teal", Investigation: "teal", Explainer: "ochre", Science: "ochre", Sports: "ochre", Environment: "green", History: "green" };
  function kind(c) { return KIND[String(c || "").trim()] || "navy"; }

  /* ───────── the window ───────── */
  function dressStart(back) {
    var dlg = back.querySelector(".ias-onb-start.ias-onb-gallery");
    if (!dlg || dlg.__lks) return;
    dlg.__lks = true;
    dlg.classList.add("lks");
    var head = dlg.querySelector(".ias-onb-head"), headArt = dlg.querySelector(".ias-onb-head-art"), choices = dlg.querySelector(".ias-onb-choices"),
      grid = dlg.querySelector(".ias-tpl-grid"), filters = dlg.querySelector(".ias-tpl-filters");
    if (!head || !headArt || !choices || !grid || !filters) return;

    choices.querySelectorAll(".ias-onb-choice").forEach(function (b) {
      var ic = b.querySelector(".ias-onb-choice-icon"), a = ART[b.getAttribute("data-choice")];
      if (ic && a) { ic.textContent = ""; ic.insertAdjacentHTML("beforeend", svg(a, "0 0 120 116", "xMidYMid meet")); }
    });

    var scene = buildScene();
    headArt.appendChild(scene);
    head.classList.add("lks-has-scene");
    openWhenSmooth(dlg);
    depth(dlg, head, scene);
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { scene.classList.toggle("lks-off", !e[e.length - 1].isIntersecting); }, { root: dlg }).observe(head);

    /* cards */
    var before = null, fly = null, first = true;
    function rects() {
      var m = {};
      grid.querySelectorAll(".ias-tpl-card").forEach(function (c) { m[c.getAttribute("data-template")] = c.parentNode.getBoundingClientRect(); });
      return m;
    }
    // before the studio redraws the list: remember where everything was
    dlg.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target : null;
      if (!t) return;
      var f = t.closest(".ias-tpl-filter"), c = t.closest(".ias-tpl-card"), b = t.closest(".ias-tpl-back");
      if (f) { var on = filters.querySelector('[aria-pressed="true"]'); before = { cards: rects(), pill: on && on.getBoundingClientRect(), at: performance.now() }; }
      if (c) { stopFlip(); fly = { id: c.getAttribute("data-template"), from: c.querySelector(".ias-tpl-thumb").getBoundingClientRect(), dlg: dlg.getBoundingClientRect() }; }
      if (b) leaving();
    }, true);
    back.addEventListener("keydown", function (e) { if (e.key === "Escape") leaving(); }, true);
    function leaving() {
      var th = dlg.querySelector(".ias-tpl-detail-art .ias-tpl-thumb");
      if (th && fly) fly.back = { rect: th.getBoundingClientRect(), src: (th.querySelector("img") || {}).src, dlg: dlg.getBoundingClientRect() };
    }

    function dressCards() {
      grid.querySelectorAll(".ias-tpl-card").forEach(function (c) {
        var k = c.querySelector(".ias-tpl-cat");
        c.parentNode.setAttribute("data-lk", kind(k && k.textContent));
      });
      filters.querySelectorAll(".ias-tpl-filter").forEach(function (f) { var c = f.getAttribute("data-cat"); if (KIND[c]) f.setAttribute("data-lk", KIND[c]); });
      if (calm() || !grid.children.length) return;
      var b = before; before = null;
      var H = window.innerHeight;
      if (b && performance.now() - b.at < 1000) {
        var n = 0;
        grid.querySelectorAll(".ias-tpl-card").forEach(function (c) {
          var li = c.parentNode, now = li.getBoundingClientRect(), was = b.cards[c.getAttribute("data-template")];
          if (was && (was.top < H && was.bottom > 0 || now.top < H && now.bottom > 0)) {
            var z = zoom(li), dx = (was.left - now.left) / z, dy = Math.max(-H, Math.min(H, was.top - now.top)) / z;
            if (dx || dy) li.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: 420, easing: OUT });
          } else if (!was && now.top < H) unfold(li, 40 * Math.min(6, n++));
        });
        var on = filters.querySelector('[aria-pressed="true"]');
        if (on && b.pill) {
          var r = on.getBoundingClientRect(), q = zoom(on);
          try { on.animate([{ transform: "translate(" + (b.pill.left - r.left) / q + "px," + (b.pill.top - r.top) / q + "px) scaleX(" + b.pill.width / r.width + ")" }, { transform: "none" }], { duration: 340, easing: OUT, pseudoElement: "::before" }); } catch (e) {}
        }
      } else if (first) {
        first = false;
        Array.prototype.slice.call(grid.children, 0, 8).forEach(function (li, i) { if (li.getBoundingClientRect().top < H) unfold(li, 160 + 45 * i); });
      }
    }
    function unfold(el, delay) {
      el.animate([{ transform: "perspective(900px) rotateX(-38deg) translateY(18px)", opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }], { duration: 420, delay: delay, easing: "cubic-bezier(0.3, 1.3, 0.5, 1)", fill: "backwards" });
    }
    dressCards();
    new MutationObserver(dressCards).observe(grid, { childList: true });
    hoverCards(grid);

    /* blank article: a page that lies flat or stands up with the choice */
    new MutationObserver(function () {
      var box = choices.querySelector(".ias-onb-blank-box");
      if (!box || choices.querySelector(".lks-book")) return;
      choices.appendChild(book());
    }).observe(choices, { childList: true });

    /* template page */
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        m.addedNodes.forEach(function (n) { if (n.classList && n.classList.contains("ias-tpl-detail")) dressDetail(n, dlg, fly); });
        m.removedNodes.forEach(function (n) { if (n.classList && n.classList.contains("ias-tpl-detail") && fly && fly.back) land(dlg, grid, fly); });
      });
    }).observe(dlg, { childList: true });
  }

  // the scene opens when the page can show it: after two quick frames in a row (the studio may still be loading), 1.2 s at the latest
  function openWhenSmooth(dlg) {
    if (calm()) { dlg.classList.add("lks-open"); return; }
    var t0 = performance.now(), last = t0, good = 0;
    setTimeout(go, 1200);
    function go() { dlg.classList.add("lks-open"); }
    requestAnimationFrame(function f(t) {
      good = t - last < 40 ? good + 1 : 0;
      last = t;
      if (good >= 2) go();
      else if (t - t0 < 1200) requestAnimationFrame(f);
    });
  }

  // layers follow the pointer and the scroll, each by its depth; runs only while something moves
  function depth(dlg, head, scene) {
    if (calm()) return;
    var ls = Array.prototype.slice.call(scene.querySelectorAll(".lks-l")), tx = 0, ty = 0, x = 0, y = 0, sc = 0, on = 0;
    function step() {
      on = 0;
      x += (tx - x) * 0.09; y += (ty - y) * 0.09;
      ls.forEach(function (l) { var d = l.__depth; l.style.transform = "translate3d(" + (-x * d).toFixed(2) + "px," + (-y * d * 0.28 + sc * (1 - d / 40) * 0.45).toFixed(2) + "px,0)"; });
      if (Math.abs(tx - x) + Math.abs(ty - y) > 0.004) kick();
    }
    function kick() { if (!on) on = requestAnimationFrame(step); }
    dlg.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch" || dlg.scrollTop > 240 || dlg.classList.contains("ias-tpl-has-detail")) return;
      tx = e.clientX / window.innerWidth * 2 - 1; ty = Math.min(1, e.clientY / 500) * 2 - 1;
      kick();
    }, { passive: true });
    dlg.addEventListener("scroll", function () { if (dlg.classList.contains("ias-tpl-has-detail")) return; var s = Math.min(240, dlg.scrollTop); if (s !== sc) { sc = s; kick(); } }, { passive: true });
  }

  /* ───────── hover: the card tilts and turns through its three "How it works" pictures, once ───────── */
  var how = null, flip = null;
  function howJSON() {
    if (!how) how = fetch("templates/HOW-IT-WORKS.json").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { how = null; return {}; });
    return how;
  }
  function stopFlip() {
    var f = flip; flip = null;
    if (!f) return;
    clearTimeout(f.t);
    if (f.el) { f.el.classList.add("lks-bye"); setTimeout(function () { f.el.remove(); }, calm() ? 0 : 220); }
  }
  function startFlip(card) {
    stopFlip();
    var f = flip = { t: 0, el: null };
    f.t = setTimeout(function () {
      howJSON().then(function (j) {
        if (flip !== f) return;
        var h = j[card.getAttribute("data-template")] || {}, mode = "2d";
        try { mode = localStorage.getItem("ias.tpl.version") === "3d" ? "3d" : "2d"; } catch (e) {}
        var list = (h[mode] && h[mode].length === 3 ? h[mode] : h["2d"] || h["3d"] || []).filter(function (p) { return p.src; });
        var th = card.querySelector(".ias-tpl-thumb");
        if (list.length < 2 || !th) return;
        var el = f.el = document.createElement("span");
        el.className = "lks-flip";
        el.setAttribute("aria-hidden", "true");
        var dots = document.createElement("span");
        dots.className = "lks-dots";
        list.forEach(function () { dots.appendChild(document.createElement("i")); });
        el.appendChild(dots);
        th.appendChild(el);
        var pics = list.map(function (p, i) { var im = new Image(); im.alt = ""; im.decoding = "async"; if (!i) im.src = p.src; return im; });
        (function turn(i) {
          if (flip !== f) return;
          if (i >= pics.length) { stopFlip(); return; }
          pics[i].src = list[i].src;
          if (pics[i + 1]) pics[i + 1].src = list[i + 1].src;
          var next = function () {
            if (flip !== f) return;
            el.insertBefore(pics[i], dots);
            dots.children[i].className = "on";
            f.t = setTimeout(function () { turn(i + 1); }, 1500);
          };
          (pics[i].decode ? pics[i].decode() : Promise.resolve()).then(next, function () { turn(i + 1); });
        })(0);
      });
    }, 260);
  }
  function hoverCards(grid) {
    var cur = null, raf = 0, box = null;
    function out() { if (cur) { cur.style.removeProperty("--rx"); cur.style.removeProperty("--ry"); } cur = null; stopFlip(); }
    grid.addEventListener("pointerover", function (e) {
      if (e.pointerType === "touch" || !hoverMQ.matches || calm()) return;
      var c = e.target.closest(".ias-tpl-card");
      if (c === cur) return;
      out();
      if (c) { cur = c; box = c.parentNode.getBoundingClientRect(); startFlip(c); }
    });
    grid.addEventListener("pointerleave", out);
    grid.addEventListener("pointermove", function (e) {
      if (!cur || raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        if (!cur) return;
        box = cur.parentNode.getBoundingClientRect();
        var a = (e.clientX - box.left) / box.width - 0.5, b = (e.clientY - box.top) / box.height - 0.5;
        cur.style.setProperty("--ry", (a * 7).toFixed(2) + "deg");
        cur.style.setProperty("--rx", (-b * 5).toFixed(2) + "deg");
      });
    }, { passive: true });
    grid.addEventListener("focusin", function (e) {
      var c = e.target.closest(".ias-tpl-card");
      if (!c || calm() || c === cur) return;
      try { if (!c.matches(":focus-visible")) return; } catch (x) { return; }
      startFlip(c);
    });
    grid.addEventListener("focusout", function () { if (!cur) stopFlip(); });
  }

  /* ───────── the template page ───────── */
  function dressDetail(d, dlg, fly) {
    var cat = d.querySelector(".ias-tpl-cat"), th = d.querySelector(".ias-tpl-detail-art .ias-tpl-thumb");
    d.setAttribute("data-lk", kind(cat && cat.textContent));
    var steps = function () { var s = d.querySelector(".ias-tpl-story2d .ias-a2d-strip"); if (s && !s.__lks) { s.__lks = true; walk(s, d); } };
    new MutationObserver(steps).observe(d, { childList: true });
    steps();
    if (calm() || !th) return;
    if (fly) {
      var r = th.getBoundingClientRect(), a = fly.from, w = dlg.getBoundingClientRect(), z = zoom(th), side = Math.max(0, fly.dlg.left - w.left) / z;
      if (side) dlg.animate([{ clipPath: "inset(-90px " + side + "px -90px " + side + "px)" }, { clipPath: "inset(-90px -90px -90px -90px)" }], { duration: 420, easing: OUT });
      if (r.width) th.parentNode.animate([{ transform: "translate(" + (a.left - r.left) / z + "px," + (a.top - r.top) / z + "px) scale(" + a.width / r.width + "," + a.height / r.height + ")" }, { transform: "none" }], { duration: 460, easing: OUT });
    }
    var t = d.querySelector(".ias-tpl-detail-text");
    if (t) Array.prototype.forEach.call(t.children, function (n, i) { n.animate([{ transform: "translateY(16px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 320, delay: 60 + i * 35, easing: OUT, fill: "backwards" }); });
  }
  // back to the list: the picture flies home to its card
  function land(dlg, grid, fly) {
    var b = fly.back; fly.back = null;
    if (calm() || !b.src) return;
    var card = grid.querySelector('.ias-tpl-card[data-template="' + fly.id + '"]'), th = card && card.querySelector(".ias-tpl-thumb");
    if (!th) return;
    var r = th.getBoundingClientRect(), side = Math.max(0, dlg.getBoundingClientRect().left - b.dlg.left);
    if (!r.width || r.bottom < 0 || r.top > window.innerHeight) return;
    var g = new Image();
    g.src = b.src; g.alt = ""; g.className = "lks-ghost";
    g.setAttribute("aria-hidden", "true");
    g.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
    (dlg.parentNode || document.body).appendChild(g);
    var an = g.animate([{ transform: "translate(" + (b.rect.left - r.left) + "px," + (b.rect.top - r.top) + "px) scale(" + b.rect.width / r.width + "," + b.rect.height / r.height + ")" }, { transform: "none" }], { duration: 380, easing: OUT });
    an.onfinish = an.oncancel = function () { g.remove(); };
    if (side) dlg.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 200 });
  }

  // the three steps light up in turn, twice; pointing at one (or calm motion) stops on it
  function walk(strip, d) {
    var ps = Array.prototype.slice.call(strip.children), at = -1, left = ps.length * 2, timer = 0, held = false, STEP = 2600;
    ps.forEach(function (p, i) {
      p.style.setProperty("--i", i);
      var bar = div("lks-bar", "<i></i>"), cap = p.querySelector("figcaption");
      p.insertBefore(bar, cap);
    });
    strip.classList.add("lks-steps");
    if (calm()) { strip.classList.add("lks-done"); return; }
    function show(i, run) {
      at = i;
      ps.forEach(function (p, k) { p.classList.toggle("lks-on", k === i); p.classList.toggle("lks-past", k < i); });
      strip.classList.toggle("lks-run", !!run);
    }
    function tick() {
      if (!strip.isConnected || held) return;
      if (document.hidden) { timer = setTimeout(tick, 800); return; }
      if (left-- <= 0) { show(-1); strip.classList.add("lks-done"); return; }
      show((at + 1) % ps.length, true);
      timer = setTimeout(tick, STEP);
    }
    timer = setTimeout(tick, 700);
    strip.addEventListener("pointerover", function (e) {
      var p = e.target.closest(".ias-a2d-panel"), i = ps.indexOf(p);
      if (i < 0 || (held && i === at)) return;
      held = true; clearTimeout(timer); strip.classList.remove("lks-done"); show(i, false);
    });
    strip.addEventListener("pointerleave", function () { if (!held) return; held = false; left = Math.max(left, 1); timer = setTimeout(tick, 1200); });
  }

  /* ───────── "Building …": the page puts itself together ───────── */
  function dressBuild(back) {
    var s = back.querySelector(".ias-tpl-spinner");
    if (!s || s.__lks) return;
    s.__lks = true;
    back.classList.add("lks-build");
    s.appendChild(book());
  }

  function look(n) {
    if (!n.classList || !n.classList.contains("ias-onb-backdrop")) return;
    try { if (n.classList.contains("ias-tpl-progress")) dressBuild(n); else dressStart(n); } catch (e) { if (window.console) console.warn("ias-look-start:", e); }
  }
  function boot() {
    document.querySelectorAll("body > .ias-onb-backdrop").forEach(look);
    new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(look); }); }).observe(document.body, { childList: true });
  }
  if (document.body) boot(); else document.addEventListener("DOMContentLoaded", boot);
})();
