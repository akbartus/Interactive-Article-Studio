/* ias-2d-x-media.js — plug-in interactive blocks (see IAS2D_REGISTER in ias-2d-blocks.js). Plain JavaScript.
 * cards       "Story cards": tap-through cards (picture, short text, credit), progress bars, no timer
 * scrollVideo "Scroll video": a muted video that follows the scroll (pinned), text steps at given seconds
 * docNotes    "Annotated document": a document on "paper", highlighted phrases with numbered notes
 * Every block renders static HTML that reads without JS; init() enhances it. Videos are always muted
 * and playsinline, and the scroll video never calls play(). */
(function () {
  "use strict";
  var W = window;
  function reg(def) {
    if (W.IAS2D_REGISTER) W.IAS2D_REGISTER(def);
    else (W.IAS2D_QUEUE = W.IAS2D_QUEUE || []).push(def);
  }
  var FILE = "ias-2d-x-media.js";
  function arr(v) { return Array.isArray(v) ? v : []; }
  // a [bracketed] placeholder left in a URL field counts as empty
  function realUrl(H, u) {
    var s = String(u == null ? "" : u).trim();
    if (!s || /^\[[^\]]*\]$/.test(s)) return "";
    return H.safeUrl(s);
  }
  function words(H, list) { // reader words, translated now (the reader page has no translation code)
    return list.map(function (w) { return " data-t-" + w[0] + '="' + H.esc(H.langT(w[1])) + '"'; }).join("");
  }
  function tw(el, k, d) { var v = el.getAttribute("data-t-" + k); return v == null ? d : v; }

  /* ═══════════════════════ 1. Story cards ═══════════════════════ */
  reg({
    name: "cards",
    file: FILE,
    label: "Story cards",
    listName: "Story cards",
    add: {
      id: "storycards", label: "Story cards", group: "pics",
      desc: "Tap-through cards like Instagram Stories: a full picture, a few words and a credit on each.",
      icon: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M9 6h2.5M12.5 6H15"/><path d="M3 7v10M21 7v10"/>',
    },
    newData: function (H) {
      var pic = H.placeholderPicture("Your picture here");
      return {
        cards: [1, 2, 3].map(function (i) {
          return { src: pic, alt: "[Describe picture " + i + "]", text: "[Short text for card " + i + ", one or two sentences]", credit: "[Photo: Name / Agency]" };
        }),
      };
    },
    summary: function (d) {
      var n = arr(d.cards).length;
      return n + " story card" + (n === 1 ? "" : "s") + " readers tap, swipe or click through, like Instagram Stories (no timer).";
    },
    fields: [],
    rows: {
      k: "cards", label: "Cards (in order)", add: "Add card",
      cols: [
        { k: "src", label: "Picture", type: "image" },
        { k: "alt", label: "Picture description (alt text)" },
        { k: "text", label: "Text on the card (keep it short)", type: "textarea" },
        { k: "credit", label: "Credit (e.g. Photo: Jane Doe)" },
      ],
    },
    render: function (d, p, section, H) {
      var cards = arr(d.cards).filter(function (c) { return c && (realUrl(H, c.src) || H.plain(c.text)); });
      if (!cards.length) return '<p class="ias2d-cd-empty">' + H.esc(H.langT("No cards yet.")) + "</p>";
      var n = cards.length;
      var of = H.langT("of"), cardW = H.langT("Card");
      var title = H.plain(section.title || "") || H.langT("Story cards");
      var bars = "", list = "";
      cards.forEach(function (c, i) {
        var src = realUrl(H, c.src);
        bars += '<span class="ias2d-cd-bar' + (i === 0 ? " is-on" : "") + '"><i></i></span>';
        list += '<li class="ias2d-cd-card' + (i === 0 ? " is-on" : "") + (src ? "" : " ias2d-cd-nopic") + '" data-i="' + i + '" role="group" aria-roledescription="' + H.esc(H.langT("card")) + '" aria-label="' + H.esc(cardW + " " + (i + 1) + " " + of + " " + n) + '">' +
          '<figure class="ias2d-cd-fig">' + (src ? H.img(src, c.alt || "", i ? ' loading="lazy" class="ias2d-cd-img"' : ' class="ias2d-cd-img"') : "") +
          '<figcaption class="ias2d-cd-cap" data-anim="none">' + (H.plain(c.text) ? '<div class="ias2d-cd-text">' + H.rich(c.text) + "</div>" : "") +
          (c.credit ? '<span class="ias2d-cd-credit ias2d-credit">' + H.inline(c.credit) + "</span>" : "") + "</figcaption></figure></li>";
      });
      return '<div class="ias2d-cd" data-n="' + n + '"' + words(H, [["card", "Card"], ["of", "of"], ["end", "Last card"]]) + ">" +
        '<div class="ias2d-cd-frame" role="region" aria-label="' + H.esc(title + ": " + n + " " + H.langT("cards") + ". " + H.langT("Use the arrow keys or the buttons to move between them.")) + '">' +
        '<div class="ias2d-cd-bars" aria-hidden="true" hidden>' + bars + "</div>" +
        '<ol class="ias2d-cd-list">' + list + "</ol>" +
        '<button type="button" class="ias2d-cd-btn ias2d-cd-prev" hidden aria-label="' + H.esc(H.langT("Previous card")) + '"><span aria-hidden="true">‹</span></button>' +
        '<button type="button" class="ias2d-cd-btn ias2d-cd-next" hidden aria-label="' + H.esc(H.langT("Next card")) + '"><span aria-hidden="true">›</span></button>' +
        '<p class="ias2d-sr ias2d-cd-live" aria-live="polite"></p>' +
        "</div></div>";
    },
    init: function (b, R) {
      var el = b.el, box = R.q(el, ".ias2d-cd");
      if (!box) return;
      var frame = R.q(box, ".ias2d-cd-frame"), cards = R.qa(box, ".ias2d-cd-card"), bars = R.qa(box, ".ias2d-cd-bar");
      var prev = R.q(box, ".ias2d-cd-prev"), next = R.q(box, ".ias2d-cd-next"), live = R.q(box, ".ias2d-cd-live");
      var n = cards.length, cur = -1;
      if (!n) return;
      box.classList.add("ias2d-cd-js");
      [prev, next, R.q(box, ".ias2d-cd-bars")].forEach(function (x) { if (x) x.hidden = false; }); // shown only with JS
      frame.setAttribute("tabindex", "0");
      b.live = live;
      var go = function (k, say) {
        k = R.clamp(k, 0, n - 1);
        if (k === cur) return false;
        cur = k;
        cards.forEach(function (c, i) {
          var on = i === k;
          c.classList.toggle("is-on", on);
          c.setAttribute("aria-hidden", on ? "false" : "true");
          if (Math.abs(i - k) <= 1) { var im = R.q(c, "img"); if (im && im.loading === "lazy") im.loading = "eager"; }
        });
        bars.forEach(function (x, i) { x.classList.toggle("is-on", i <= k); x.classList.toggle("is-cur", i === k); });
        prev.disabled = k === 0;
        next.disabled = k === n - 1;
        if (say) {
          var cap = R.q(cards[k], ".ias2d-cd-text"), im2 = R.q(cards[k], "img");
          R.announce(b, tw(box, "card", "Card") + " " + (k + 1) + " " + tw(box, "of", "of") + " " + n + ". " +
            (im2 && im2.alt ? im2.alt + ". " : "") + (cap ? R.plain(cap.textContent).slice(0, 240) : "") + (k === n - 1 ? " " + tw(box, "end", "Last card") + "." : ""));
        }
        return true;
      };
      b.go = go;
      var step = function (dir) {
        if (!go(cur + dir, true)) { // at an end: a small nudge (none with reduced motion)
          if (R.reduced()) return;
          frame.classList.remove("ias2d-cd-bump-l", "ias2d-cd-bump-r");
          void frame.offsetWidth;
          frame.classList.add(dir > 0 ? "ias2d-cd-bump-r" : "ias2d-cd-bump-l");
        }
      };
      prev.addEventListener("click", function (e) { e.stopPropagation(); step(-1); });
      next.addEventListener("click", function (e) { e.stopPropagation(); step(1); });
      frame.addEventListener("keydown", function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
        else if (e.key === "Home") { e.preventDefault(); go(0, true); }
        else if (e.key === "End") { e.preventDefault(); go(n - 1, true); }
      });
      // tap / click a half, or swipe sideways (touch-action: pan-y keeps vertical page scrolling)
      var sx = 0, sy = 0, st = 0, down = false, pid = null;
      frame.addEventListener("pointerdown", function (e) {
        if (e.button > 0 || (e.target.closest && e.target.closest("a,button"))) return;
        down = true; pid = e.pointerId; sx = e.clientX; sy = e.clientY; st = Date.now();
      });
      frame.addEventListener("pointercancel", function () { down = false; });
      frame.addEventListener("pointerup", function (e) {
        if (!down || e.pointerId !== pid) return;
        down = false;
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { step(dx < 0 ? 1 : -1); return; }
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - st < 800) {
          var sel = W.getSelection && String(W.getSelection());
          if (sel) return; // selecting the text
          var r = frame.getBoundingClientRect();
          step(e.clientX - r.left < r.width / 2 ? -1 : 1);
        }
      });
      go(0, false);
    },
    css: [
      ".ias2d-cards .ias2d-cd{max-width:420px;margin:0 auto}",
      ".ias2d-cd-list{list-style:none;margin:0;padding:0;display:grid;gap:22px}",
      ".ias2d-cd-fig{margin:0;position:relative;border-radius:14px;overflow:hidden;background:#1b1a17;color:#fff}",
      ".ias2d-cd-img{width:100%;height:auto;display:block}",
      ".ias2d-cd-cap{margin:0!important;padding:14px 16px 16px!important;max-width:none!important;color:#fff!important;font-size:1.05rem!important;line-height:1.4!important}",
      ".ias2d-cd-text p{margin:0 0 .4em!important;color:inherit!important;font:inherit!important}",
      ".ias2d-cd-text p:last-child{margin-bottom:0!important}",
      ".ias2d-cd-credit{display:block;margin-top:6px;font-size:.78rem;opacity:.85;color:inherit}",
      ".ias2d-cd-bars,.ias2d-cd-btn{display:none}",
      ".ias2d-cd-empty{text-align:center;color:var(--ias2d-muted)}",
      /* enhanced: one 9:16 card at a time; fits the screen height on phones, phone-shaped on desktop */
      ".ias2d-cd-js .ias2d-cd-frame{position:relative;width:min(100%,400px,calc((var(--ias2d-stage-h) - 48px) * 9 / 16));aspect-ratio:9/16;margin:0 auto;border-radius:22px;overflow:hidden;background:#1b1a17;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;cursor:pointer;box-shadow:0 0 0 1px var(--ias2d-line),0 18px 50px rgba(0,0,0,.28)}",
      "@supports not (aspect-ratio:1){.ias2d-cd-js .ias2d-cd-frame{height:min(80vh,711px)}}",
      ".ias2d-cd-js .ias2d-cd-list{display:block;position:absolute;inset:0}",
      ".ias2d-cd-js .ias2d-cd-card{position:absolute;inset:0;opacity:0;visibility:hidden;transition:opacity .28s ease,visibility 0s linear .28s}",
      ".ias2d-cd-js .ias2d-cd-card.is-on{opacity:1;visibility:visible;transition:opacity .28s ease}",
      ".ias2d-cd-js .ias2d-cd-fig{position:absolute;inset:0;border-radius:0}",
      ".ias2d-cd-js .ias2d-cd-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}",
      ".ias2d-cd-js .ias2d-cd-nopic .ias2d-cd-fig{background:linear-gradient(160deg,var(--ias2d-accent),#1b1a17)}",
      ".ias2d-cd-js .ias2d-cd-cap{position:absolute;left:0;right:0;bottom:0;padding:70px 20px 26px!important;background:linear-gradient(to top,rgba(0,0,0,.82),rgba(0,0,0,.55) 55%,rgba(0,0,0,0));font-size:clamp(1rem,2.4vh,1.2rem)!important;text-shadow:0 1px 2px rgba(0,0,0,.5)}",
      ".ias2d-cd-js .ias2d-cd-nopic .ias2d-cd-cap{top:0;display:flex;flex-direction:column;justify-content:center;background:none;font:600 clamp(1.2rem,3vh,1.6rem)/1.3 var(--ias2d-head)!important}",
      ".ias2d-cd-js .ias2d-cd-bars{display:flex;gap:4px;position:absolute;z-index:3;top:10px;left:10px;right:10px}",
      ".ias2d-cd-bar{flex:1;height:3px;border-radius:2px;background:rgba(255,255,255,.38);overflow:hidden;box-shadow:0 0 2px rgba(0,0,0,.35)}",
      ".ias2d-cd-bar i{display:block;height:100%;width:100%;background:#fff;transform:scaleX(0);transform-origin:0 50%;transition:transform .25s ease}",
      ".ias2d-cd-bar.is-on i{transform:none}",
      ".ias2d-cd-js .ias2d-cd-btn{display:flex;align-items:center;justify-content:center;position:absolute;z-index:3;top:50%;width:44px;height:44px;margin-top:-22px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.5);background:rgba(0,0,0,.42);color:#fff;font-size:30px;line-height:1}",
      ".ias2d-cd-js .ias2d-cd-btn span{margin-top:-4px}",
      ".ias2d-cd-prev{left:8px}.ias2d-cd-next{right:8px}",
      ".ias2d-cd-js .ias2d-cd-btn:hover{background:rgba(0,0,0,.65)}",
      ".ias2d-cd-js .ias2d-cd-btn:disabled{opacity:.25;cursor:default}",
      ".ias2d-cd-js .ias2d-cd-btn:focus-visible{outline:3px solid #fff;outline-offset:1px;box-shadow:0 0 0 6px var(--ias2d-accent)}",
      ".ias2d-cd-js .ias2d-cd-frame:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:4px}",
      ".ias2d-cd-bump-r{animation:ias2dCdBumpR .3s ease}.ias2d-cd-bump-l{animation:ias2dCdBumpL .3s ease}",
      "@keyframes ias2dCdBumpR{40%{transform:translateX(-8px)}}@keyframes ias2dCdBumpL{40%{transform:translateX(8px)}}",
      "@media (prefers-reduced-motion: reduce){.ias2d-cards *{transition:none!important;animation:none!important}}",
      "html.ias-rm .ias2d-cards *{transition:none!important;animation:none!important}",
    ].join("\n"),
  });

  /* ═══════════════════════ 2. Scroll video ═══════════════════════ */
  function fmtTime(s) {
    s = Math.max(0, Math.round(+s || 0));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  function svSteps(d) {
    return arr(d.steps).filter(function (s) { return s && String(s.text == null ? "" : s.text).trim(); })
      .map(function (s) { var at = Number(s.at); return { at: isFinite(at) && at > 0 ? at : 0, text: s.text }; })
      .sort(function (a, b) { return a.at - b.at; });
  }
  reg({
    name: "scrollVideo",
    file: FILE,
    label: "Scroll video",
    listName: "Scroll video",
    add: {
      id: "scrollvideo", label: "Scroll video", group: "pics",
      desc: "A silent video that plays forward and back as readers scroll, with text at chosen seconds.",
      icon: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M10 7.5v5l4-2.5z"/><path d="M3 20h18"/><circle cx="9" cy="20" r="1.6" fill="currentColor"/>',
    },
    newData: function (H) {
      return {
        src: "[Video file address, e.g. uploads/my-video.mp4]",
        poster: H.placeholderPicture("Your picture here"),
        alt: "[Describe what the video shows]",
        steps: [
          { at: 0, text: "[Text shown when the video starts]" },
          { at: 3, text: "[Text shown at 3 seconds]" },
          { at: 6, text: "[Text shown at 6 seconds]" },
        ],
      };
    },
    summary: function (d) {
      var n = svSteps(d).length;
      var noSrc = !String(d.src || "").trim() || /^\[[^\]]*\]$/.test(String(d.src).trim());
      return "A silent video that follows the scroll, with " + n + " text step" + (n === 1 ? "" : "s") + " at chosen seconds." +
        (noSrc ? " Add the video file address (e.g. uploads/my-video.mp4)." : "");
    },
    fields: [
      { k: "src", label: "Video file address (e.g. uploads/my-video.mp4; MP4 works everywhere)" },
      { k: "poster", label: "Poster picture (shown before the video loads)", type: "image" },
      { k: "alt", label: "What the video shows (for screen readers)" },
    ],
    rows: {
      k: "steps", label: "Text steps (shown at the given second of the video)", add: "Add step",
      cols: [{ k: "at", label: "At (seconds)", type: "number" }, { k: "text", label: "Text", type: "textarea" }],
    },
    scroll: true,
    render: function (d, p, section, H) {
      var src = realUrl(H, d.src), poster = realUrl(H, d.poster), steps = svSteps(d);
      var alt = H.plain(d.alt || section.title || "");
      var media = src
        ? '<video class="ias2d-sv-video" src="' + H.esc(src) + '"' + (poster ? ' poster="' + H.esc(poster) + '"' : "") +
          ' muted playsinline webkit-playsinline preload="metadata" controls disablepictureinpicture' + (alt ? ' aria-label="' + H.esc(alt) + '"' : "") + "></video>"
        : poster ? H.img(poster, alt, ' class="ias2d-sv-poster"') : "";
      var list = steps.map(function (s, i) {
        return '<li class="ias2d-sv-step" data-anim="none" data-i="' + i + '" data-at="' + s.at + '"><div class="ias2d-card"><p class="ias2d-sv-at" data-anim="none">' + H.esc(fmtTime(s.at)) + "</p>" + H.rich(s.text) + "</div></li>";
      }).join("");
      return '<div class="ias2d-sv"' + (src ? "" : ' data-novideo="1"') + words(H, [["step", "Step"], ["of", "of"]]) + '><div class="ias2d-sv-pin"><div class="ias2d-sv-stage">' +
        '<div class="ias2d-sv-media">' + media + "</div>" +
        (list ? '<ol class="ias2d-sv-steps" aria-label="' + H.esc(H.langT("What the video shows, step by step")) + '">' + list + "</ol>" : "") +
        '<p class="ias2d-sr ias2d-sv-live" aria-live="polite"></p>' +
        "</div></div></div>";
    },
    init: function (b, R) {
      var box = R.q(b.el, ".ias2d-sv");
      if (!box) return;
      var pin = R.q(box, ".ias2d-sv-pin"), v = R.q(box, "video"), steps = R.qa(box, ".ias2d-sv-step");
      var ats = steps.map(function (s) { return R.num(s.getAttribute("data-at"), 0); });
      b.live = R.q(box, ".ias2d-sv-live");
      if (!v) return; // poster + list only
      // never any sound, never inline-fullscreen on iPhone
      v.muted = true; v.defaultMuted = true; v.volume = 0;
      v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
      v.addEventListener("volumechange", function () { if (!v.muted) v.muted = true; });
      var failed = false, ready = false, act = -2, target = 0, shown = -1, running = false, mode = "";
      var dur = function () { return isFinite(v.duration) && v.duration > 0 ? v.duration : 0; };
      var setMode = function () {
        var m = failed || R.reduced() ? "list" : "scroll";
        if (m === mode) return;
        mode = m;
        box.classList.toggle("ias2d-sv-pinned", m === "scroll");
        box.classList.toggle("ias2d-sv-list", m === "list");
        if (m === "scroll") { v.removeAttribute("controls"); v.controls = false; v.preload = "auto"; v.tabIndex = -1; }
        else { v.setAttribute("controls", ""); v.controls = true; v.removeAttribute("tabindex"); steps.forEach(function (s) { s.classList.remove("is-on"); }); act = -2; }
      };
      var fail = function () { failed = true; setMode(); };
      v.addEventListener("error", fail);
      var srcEl = R.q(v, "source");
      if (srcEl) srcEl.addEventListener("error", fail);
      var lenSet = function () {
        var d = dur();
        if (!d) return;
        ready = true;
        // pinned length: about 0.4 screen per second of video, between 1.5 and 9 screens
        pin.style.setProperty("--sv-len", Math.round(R.clamp(d * 40, 150, 900)) + "vh");
        b.scroll();
      };
      v.addEventListener("loadedmetadata", lenSet);
      v.addEventListener("durationchange", lenSet);
      var showStep = function (t) {
        var k = -1;
        for (var i = 0; i < ats.length; i++) if (ats[i] <= t + 0.05) k = i;
        if (k === act) return;
        act = k;
        steps.forEach(function (s, i) { s.classList.toggle("is-on", i === k); });
        if (k >= 0) {
          var c = R.q(steps[k], ".ias2d-card");
          var txt = c ? R.plain(c.textContent).replace(/^\d+:\d\d\s*/, "") : "";
          R.announce(b, tw(box, "step", "Step") + " " + (k + 1) + " " + tw(box, "of", "of") + " " + steps.length + ". " + txt.slice(0, 240));
        }
      };
      // smooth seeking: ease the shown time toward the scroll target, one seek at a time
      var loop = function () {
        if (mode !== "scroll" || !ready) { running = false; return; }
        var diff = target - shown;
        if (Math.abs(diff) < 0.02) { running = false; if (shown !== target && !v.seeking) { shown = target; v.currentTime = target; } return; }
        if (!v.seeking) {
          shown = Math.abs(diff) < 0.08 ? target : shown + diff * 0.3;
          try { v.currentTime = shown; } catch (e) {}
        }
        W.requestAnimationFrame(loop);
      };
      var kick = function () {
        if (running) return;
        running = true;
        if (W.requestAnimationFrame) W.requestAnimationFrame(loop); else { running = false; v.currentTime = shown = target; }
      };
      b.progress = 0;
      b.scroll = function () {
        setMode();
        if (mode !== "scroll") return;
        var r = pin.getBoundingClientRect(), span = Math.max(1, pin.offsetHeight - R.vh());
        var f = R.clamp(-r.top / span, 0, 1);
        b.progress = f;
        var d = dur();
        if (!d) return;
        target = Math.min(d - 0.05, f * d);
        if (shown < 0) shown = v.currentTime || 0;
        showStep(target);
        kick();
      };
      b.resize = function () { b.scroll(); };
      setMode();
      if (v.readyState >= 1) lenSet();
      else if (v.error) fail(); // (networkState NO_SOURCE is also a normal passing state while loading: not a failure)
    },
    css: [
      ".ias2d-sv{max-width:900px;margin:0 auto}",
      ".ias2d-sv-media{background:#111;border-radius:10px;overflow:hidden}",
      ".ias2d-sv-video,.ias2d-sv-poster{display:block;width:100%;height:auto;max-height:80vh;margin:0 auto;background:#111}",
      ".ias2d-sv-steps{list-style:none;margin:18px 0 0;padding:0;display:grid;gap:12px}",
      ".ias2d-sv-at{margin:0 0 .3em!important;font:700 .8rem/1 var(--ias2d-body)!important;letter-spacing:.04em;color:var(--ias2d-accent)!important;font-variant-numeric:tabular-nums}",
      ".ias2d-sv .ias2d-card p{margin:0 0 .5em}.ias2d-sv .ias2d-card p:last-child{margin-bottom:0}",
      /* pinned: the video stays on screen for --sv-len while readers scroll; one text step over it */
      ".ias2d-sv-pinned{max-width:none;margin:0 -20px}",
      ".ias2d-sv-pinned .ias2d-sv-pin{position:relative;height:calc(var(--ias2d-stage-h) + var(--sv-len,300vh))}",
      ".ias2d-sv-pinned .ias2d-sv-stage{position:sticky;top:0;height:var(--ias2d-stage-h);overflow:hidden;background:#111}",
      ".ias2d-sv-pinned .ias2d-sv-media{position:absolute;inset:0;border-radius:0}",
      ".ias2d-sv-pinned .ias2d-sv-video{width:100%;height:100%;max-height:none;object-fit:contain}",
      ".ias2d-sv-pinned .ias2d-sv-steps{position:absolute;left:16px;right:16px;bottom:9vh;margin:0;display:block;pointer-events:none}",
      ".ias2d-sv-pinned .ias2d-sv-step{position:absolute;left:0;right:0;bottom:0;max-width:440px;margin:0 auto;opacity:0;transform:translateY(12px);transition:opacity .3s ease,transform .3s ease}",
      ".ias2d-sv-pinned .ias2d-sv-step.is-on{opacity:1;transform:none}",
      ".ias2d-sv-pinned .ias2d-sv-at{display:none}",
      "@media (min-width:900px){.ias2d-sv-pinned .ias2d-sv-steps{left:6vw;right:auto;width:400px;bottom:auto;top:50%}.ias2d-sv-pinned .ias2d-sv-step{bottom:auto;top:0;transform:translateY(-40%)}.ias2d-sv-pinned .ias2d-sv-step.is-on{transform:translateY(-50%)}}",
      "@media (prefers-reduced-motion: reduce){.ias2d-scrollVideo *{transition:none!important}}",
      "html.ias-rm .ias2d-scrollVideo *{transition:none!important}",
    ].join("\n"),
  });

  /* ═══════════════════════ 3. Annotated document ═══════════════════════ */
  // the document text as plain paragraphs (the form may hand back <p>/<br> markup)
  function docParas(t) {
    t = String(t == null ? "" : t).replace(/\r/g, "");
    if (/<[a-zA-Z!\/?]/.test(t)) {
      t = t.replace(/\s*<br\s*\/?>\s*/gi, "\n").replace(/<\/(p|div|h[1-6]|li|blockquote)>\s*/gi, "\n\n").replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, "&");
    }
    return t.split(/\n[ \t]*\n+/).map(function (x) { return x.replace(/^\s+|\s+$/g, ""); }).filter(Boolean);
  }
  // same-length folding for matching: case and curly quotes do not matter
  function fold(s) {
    var f = s.replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/ /g, " ");
    var l = f.toLowerCase();
    return l.length === f.length ? l : f;
  }
  // {paras:[{text, hits:[{s,e,note}]}], notes:[{n, quote, note, para}] (text order), missing:[note]}
  function docModel(d) {
    var paras = docParas(d.text).map(function (t) { return { text: t, fold: fold(t), hits: [] }; });
    var found = [], missing = [];
    arr(d.notes).forEach(function (nt, idx) {
      nt = nt || {};
      var q = String(nt.quote == null ? "" : nt.quote).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
      if (!q && !String(nt.note || "").trim()) return;
      var hit = null;
      if (q) {
        var tries = [q, fold(q)];
        for (var t = 0; t < 2 && !hit; t++) {
          for (var pi = 0; pi < paras.length && !hit; pi++) {
            var hay = t ? paras[pi].fold : paras[pi].text, from = 0, at;
            while (!hit && (at = hay.indexOf(tries[t], from)) >= 0) {
              var e = at + q.length, clash = paras[pi].hits.some(function (h) { return at < h.e && e > h.s; });
              if (!clash) hit = { p: pi, s: at, e: e };
              from = at + 1;
            }
          }
        }
      }
      if (!hit) { missing.push({ quote: q, note: nt.note, idx: idx }); return; }
      var rec = { quote: q, note: nt.note, idx: idx, para: hit.p, s: hit.s, e: hit.e };
      paras[hit.p].hits.push(rec);
      found.push(rec);
    });
    found.sort(function (a, b) { return a.para - b.para || a.s - b.s; });
    found.forEach(function (r, i) { r.n = i + 1; });
    paras.forEach(function (p) { p.hits.sort(function (a, b) { return a.s - b.s; }); });
    return { paras: paras, notes: found, missing: missing };
  }
  reg({
    name: "docNotes",
    file: FILE,
    label: "Annotated document",
    listName: "Annotated document",
    add: {
      id: "docnotes", label: "Annotated document", group: "words",
      desc: "A letter, court filing or report on paper, with highlighted phrases and numbered notes.",
      icon: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 11h7M9 15h4"/><path d="M8.5 14h6v2.2h-6z" fill="currentColor" stroke="none" opacity=".45"/>',
    },
    newData: function () {
      return {
        docTitle: "[Document title, e.g. Letter from the mayor, May 3, 2024]",
        source: "[Source, e.g. City of Springfield records]",
        text: "[Paste the text of the document here. Leave an empty line between paragraphs.]\n\n" +
          "[Then copy the exact words you want to explain into a note.] The council voted to [close the library on Sundays] starting next month.",
        notes: [{ quote: "[close the library on Sundays]", note: "[Explain what this phrase means and why it matters.]" }],
        lightUp: "",
      };
    },
    summary: function (d) {
      var m = docModel(d), n = m.notes.length;
      var s = "A document on paper with " + n + " highlighted phrase" + (n === 1 ? "" : "s") + " and numbered notes.";
      if (m.missing.length) {
        s += " Warning: " + m.missing.length + " note" + (m.missing.length === 1 ? "'s phrase is" : "s' phrases are") + " not in the text (" +
          m.missing.map(function (x) { return "“" + (x.quote || "empty") + "”"; }).join(", ") + "). Copy the exact words from the document.";
      }
      return s;
    },
    fields: [
      { k: "docTitle", label: "Document title" },
      { k: "source", label: "Source (e.g. Court filing, Jan. 4, 2025)" },
      { k: "text", label: "Text of the document (an empty line between paragraphs)", type: "textarea" },
      { k: "lightUp", label: "Highlights", type: "select", options: [["", "Always shown"], ["scroll", "Light up as readers scroll"]] },
    ],
    rows: {
      k: "notes", label: "Notes (each explains one phrase of the document)", add: "Add note",
      cols: [{ k: "quote", label: "Exact phrase from the text" }, { k: "note", label: "Note", type: "textarea" }],
    },
    scroll: true,
    render: function (d, p, section, H) {
      var m = docModel(d), noteW = H.langT("Note");
      var head = (d.docTitle || d.source) ? '<div class="ias2d-dn-row ias2d-dn-head"><div class="ias2d-dn-page">' +
        (d.docTitle ? '<p class="ias2d-dn-title" data-anim="none">' + H.inline(d.docTitle) + "</p>" : "") +
        (d.source ? '<p class="ias2d-dn-src" data-anim="none">' + H.inline(d.source) + "</p>" : "") + "</div></div>" : "";
      var rows = m.paras.map(function (pa) {
        var out = "", pos = 0;
        pa.hits.forEach(function (h) {
          out += H.esc(pa.text.slice(pos, h.s)).replace(/\n/g, "<br>") +
            '<mark class="ias2d-dn-mark" id="' + p + "dm" + h.n + '" data-n="' + h.n + '" tabindex="0" aria-describedby="' + p + "dn" + h.n + '">' +
            H.esc(pa.text.slice(h.s, h.e)).replace(/\n/g, "<br>") + '<sup class="ias2d-dn-sup" aria-hidden="true">' + h.n + "</sup>" +
            '<span class="ias2d-sr"> (' + H.esc(noteW + " " + h.n) + ")</span></mark>";
          pos = h.e;
        });
        out += H.esc(pa.text.slice(pos)).replace(/\n/g, "<br>");
        var notes = pa.hits.map(function (h) {
          return '<li class="ias2d-dn-note" id="' + p + "dn" + h.n + '" data-n="' + h.n + '" data-anim="none"><span class="ias2d-num-badge" aria-hidden="true">' + h.n + "</span>" +
            '<div class="ias2d-dn-nb"><span class="ias2d-sr">' + H.esc(noteW + " " + h.n) + ": </span>" + H.rich(h.note) + "</div></li>";
        }).join("");
        return '<div class="ias2d-dn-row"><div class="ias2d-dn-page"><p class="ias2d-dn-p" data-anim="none">' + out + "</p></div>" +
          (notes ? '<ol class="ias2d-dn-notes" aria-label="' + H.esc(H.langT("Notes")) + '">' + notes + "</ol>" : "") + "</div>";
      }).join("");
      var miss = m.missing.length ? '<ul class="ias2d-dn-missing">' + m.missing.map(function (x) {
        return '<li data-anim="none"><b>“' + H.esc(x.quote || "…") + "”</b> " + H.esc(H.langT("(phrase not found in the text)")) + (String(x.note || "").trim() ? '<div class="ias2d-dn-nb">' + H.rich(x.note) + "</div>" : "") + "</li>";
      }).join("") + "</ul>" : "";
      var label = H.plain(d.docTitle || section.title || "") || H.langT("Document");
      return '<div class="ias2d-dn"' + (d.lightUp === "scroll" ? ' data-light="scroll"' : "") + words(H, [["note", "Note"]]) + ">" +
        '<div class="ias2d-dn-doc" role="document" aria-label="' + H.esc(label) + '">' + head + rows + '<div class="ias2d-dn-row ias2d-dn-end" aria-hidden="true"><div class="ias2d-dn-page"></div></div></div>' +
        miss + '<p class="ias2d-sr ias2d-dn-live" aria-live="polite"></p></div>';
    },
    init: function (b, R) {
      // the "phrase not found" list is for the writer: shown in the studio preview only, never to readers
      try { if (window.__IAS_PREVIEW) document.documentElement.classList.add("ias2d-preview"); } catch (e) {}
      var box = R.q(b.el, ".ias2d-dn");
      if (!box) return;
      var marks = R.qa(box, ".ias2d-dn-mark"), notes = R.qa(box, ".ias2d-dn-note");
      var byN = {};
      notes.forEach(function (n) { byN[n.getAttribute("data-n")] = n; });
      b.live = R.q(box, ".ias2d-dn-live");
      box.classList.add("ias2d-dn-js");
      var cur = null;
      var noteOf = function (mk) { return byN[mk.getAttribute("data-n")]; };
      marks.forEach(function (mk) {
        mk.setAttribute("role", "button");
        mk.setAttribute("aria-expanded", "false");
        mk.setAttribute("aria-controls", mk.getAttribute("aria-describedby"));
      });
      var set = function (mk, say) {
        if (mk === cur) return;
        if (cur) { cur.classList.remove("is-active"); cur.setAttribute("aria-expanded", "false"); var on = noteOf(cur); if (on) on.classList.remove("is-active"); }
        cur = mk;
        if (!mk) return;
        mk.classList.add("is-active");
        mk.classList.add("is-lit");
        mk.setAttribute("aria-expanded", "true");
        var nt = noteOf(mk);
        if (nt) {
          nt.classList.add("is-active");
          // phones: the note opens under its paragraph; announce it (desktop: it is already beside the page)
          if (say && R.phone()) { var nb = R.q(nt, ".ias2d-dn-nb"); R.announce(b, R.plain((nb || nt).textContent).slice(0, 320)); } // starts with "Note 2:" (written at render time)
        }
      };
      marks.forEach(function (mk) {
        mk.addEventListener("click", function () { set(mk === cur && R.phone() ? null : mk, true); });
        mk.addEventListener("focus", function () { set(mk, false); });
        mk.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set(mk === cur ? null : mk, true); }
          else if (e.key === "Escape") set(null);
        });
      });
      notes.forEach(function (nt) {
        nt.addEventListener("click", function () {
          var mk = R.q(box, '.ias2d-dn-mark[data-n="' + nt.getAttribute("data-n") + '"]');
          if (mk) set(mk, false);
        });
      });
      if (box.getAttribute("data-light") === "scroll") {
        box.classList.add("ias2d-dn-lightup");
        b.scroll = function () {
          var H = R.vh(), red = R.reduced();
          marks.forEach(function (mk) {
            if (red || mk.getBoundingClientRect().top < H * 0.72) mk.classList.add("is-lit");
          });
        };
      }
    },
    css: [
      ".ias2d-dn{max-width:1060px;margin:0 auto;--dn-side:290px;--dn-gap:36px}",
      ".ias2d-dn-doc{position:relative}",
      ".ias2d-dn-doc::before{content:'';position:absolute;top:0;bottom:0;left:0;right:calc(var(--dn-side) + var(--dn-gap));background:#fdfaf3;background-image:linear-gradient(rgba(0,0,0,.025),rgba(0,0,0,0) 40px);border:1px solid rgba(60,50,30,.18);border-radius:3px;box-shadow:0 1px 2px rgba(0,0,0,.08),0 12px 34px rgba(0,0,0,.12)}",
      ".ias2d-dn-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr) var(--dn-side);column-gap:var(--dn-gap);align-items:start}",
      ".ias2d-dn-page{grid-column:1;padding:0 clamp(22px,5vw,64px);color:#23201b;font:1.05rem/1.7 Georgia,'Times New Roman',serif}",
      ".ias2d-dn-head .ias2d-dn-page{padding-top:clamp(26px,5vw,52px);padding-bottom:10px;border-bottom:1px solid rgba(60,50,30,.15);margin-bottom:22px}",
      ".ias2d-dn-row:first-child:not(.ias2d-dn-head) .ias2d-dn-page{padding-top:clamp(26px,5vw,52px)}",
      ".ias2d-dn-end .ias2d-dn-page{height:clamp(22px,4vw,46px)}",
      ".ias2d-dn-title{margin:0 0 4px!important;font:700 1.15rem/1.3 Georgia,'Times New Roman',serif!important;color:#23201b!important;letter-spacing:.01em}",
      ".ias2d-dn-src{margin:0!important;font:600 .78rem/1.4 var(--ias2d-body)!important;letter-spacing:.06em;text-transform:uppercase;color:#6d6457!important}",
      ".ias2d-dn-p{margin:0 0 1em!important;color:#23201b!important;font:inherit!important}",
      ".ias2d-dn-doc mark.ias2d-dn-mark{background:linear-gradient(to bottom,rgba(255,210,40,0) 12%,rgba(255,210,40,.55) 12%,rgba(255,210,40,.55) 92%,rgba(255,210,40,0) 92%);color:inherit;padding:0 .08em;border-radius:2px;cursor:pointer;-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:background-color .3s ease,box-shadow .3s ease,background-size .5s ease}",
      ".ias2d-dn-doc mark.ias2d-dn-mark:hover,.ias2d-dn-doc mark.ias2d-dn-mark.is-active{box-shadow:inset 0 -2px 0 var(--ias2d-accent);background-color:rgba(255,190,0,.28)}",
      ".ias2d-dn-mark:focus-visible{outline:3px solid var(--ias2d-accent);outline-offset:2px}",
      ".ias2d-dn-sup{display:inline-block;margin-left:2px;font:700 .68em/1 var(--ias2d-body);color:#fff;background:var(--ias2d-accent);border-radius:999px;min-width:1.45em;padding:.2em .3em;text-align:center;vertical-align:.45em}",
      ".ias2d-dn-notes{grid-column:2;list-style:none;margin:0;padding:0;display:grid;gap:12px;align-self:start}",
      ".ias2d-dn-note{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-left:3px solid var(--ias2d-line);font-size:.95rem;line-height:1.45;color:var(--ias2d-ink);transition:border-color .25s ease,background-color .25s ease}",
      ".ias2d-dn-nb p{margin:0 0 .4em!important;font-size:inherit!important;line-height:inherit!important;color:inherit!important}.ias2d-dn-nb p:last-child{margin-bottom:0!important}",
      ".ias2d-dn-js .ias2d-dn-note{cursor:pointer}",
      ".ias2d-dn-note.is-active{border-left-color:var(--ias2d-accent);background:rgba(127,127,127,.09)}",
      ".ias2d-dn-missing{margin:18px 0 0;padding:12px 16px 12px 34px;border:1px dashed var(--ias2d-accent);border-radius:8px;color:var(--ias2d-ink);font-size:.92rem;max-width:calc(100% - var(--dn-side) - var(--dn-gap))}",
      ".ias2d-dn-missing li{margin:0 0 6px}",
      ".ias2d-dn-missing{display:none}html.ias2d-preview .ias2d-dn-missing{display:block}",
      /* light up as readers scroll: the highlight wipes in once */
      ".ias2d-dn-lightup mark.ias2d-dn-mark{background-size:0% 100%;background-repeat:no-repeat}",
      ".ias2d-dn-lightup mark.ias2d-dn-mark.is-lit{background-size:100% 100%}",
      /* phones (and narrow columns): one column, the notes under their paragraph */
      "@media (max-width:899px){",
      " .ias2d-dn{--dn-side:0px;--dn-gap:0px}",
      " .ias2d-dn-doc::before{right:0}",
      " .ias2d-dn-row{display:block}",
      " .ias2d-dn-page{padding:0 18px;font-size:1rem}",
      " .ias2d-dn-notes{position:relative;margin:-.4em 12px 1em;gap:8px}",
      " .ias2d-dn-note{background:var(--ias-sec-bg,#fff);border:1px solid var(--ias2d-line);border-left:3px solid var(--ias2d-accent);border-radius:6px}",
      " .ias2d-dn-js .ias2d-dn-note{display:none}",
      " .ias2d-dn-js .ias2d-dn-note.is-active{display:flex}",
      " .ias2d-dn-missing{max-width:none}",
      "}",
      "@media (prefers-reduced-motion: reduce){.ias2d-docNotes *{transition:none!important}.ias2d-dn-lightup mark.ias2d-dn-mark{background-size:100% 100%}}",
      "html.ias-rm .ias2d-docNotes *{transition:none!important}html.ias-rm .ias2d-dn-lightup mark.ias2d-dn-mark{background-size:100% 100%}",
    ].join("\n"),
  });
})();
