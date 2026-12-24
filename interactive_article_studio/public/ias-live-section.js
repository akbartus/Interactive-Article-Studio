/* ias-live-section.js — while a section is being added or edited, the preview on the right shows it live.
 *
 * Covers the five section dialogs in index.html (text, 3D scene, scene picture, video, audio) and the
 * interactive block editor (.ias2de, ias-2d-editor.js).
 *   - The dialog docks on the left (windows 900 px and wider); the preview stays visible, scrolled to the section.
 *   - The preview is built from a DRAFT made of the dialog's fields. articleStructure is only swapped while the
 *     HTML is built (synchronous) and put back at once: nothing is saved, no undo step, until Save.
 *   - Adding a section opens the preview when it was closed; Cancel closes it again. Editing a section
 *     leaves a closed preview closed (the dialog then looks as before).
 * IAS.liveSection = { adding(at), takeAt(), isOn() }
 */
(function () {
  "use strict";
  var W = window, D = document;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.liveSection) return;
  var $ = function (id) { return D.getElementById(id); };
  var MIN_W = 900;
  var ses = null; // the live session: { key, isNew, openedPreview, count, uid, at }
  var add = null; // { at }: "+ Add section" is about to open an editor

  function secs() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function editIndex() { try { return articleStructure.currentEditIndex; } catch (e) { return -1; } } // eslint-disable-line no-undef
  function val(id) { var e = $(id); return e ? e.value : ""; }
  function num(id, d) { var n = parseInt(val(id), 10); return isFinite(n) ? n : d; }
  function copy(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return Object.assign({}, o); } }

  /* ── a draft section from each dialog's fields (same fields as the save functions in index.html) ── */
  function hint(title, text) {
    return { type: "article", title: title, content: "<p>" + text + "</p>", bgColor: "#f4efe6", minHeight: 60 };
  }
  var DRAFT = {
    "article-section-modal": function (p) {
      var d = p && p.type === "article" ? p : {};
      d.type = "article";
      d.title = val("article-section-title");
      try { d.content = articleSectionQuill.root.innerHTML; } catch (e) { d.content = d.content || ""; } // eslint-disable-line no-undef
      d.bgColor = val("article-section-bg");
      d.minHeight = num("article-section-height", 100);
      if (W.IAS_ANIMATE && W.IAS_ANIMATE.readModal) W.IAS_ANIMATE.readModal("article", d);
      if (!p && !d.layout && !d.title && !String(d.content).replace(/<[^>]*>/g, "").trim() && !/<img/i.test(d.content)) {
        d.title = "[Section title]";
        d.content = "<p>[What you write on the left shows here.]</p>";
      }
      return d;
    },
    "3d-section-modal": function (p) {
      var rec = num("3d-section-recording", -1);
      if (rec < 0) return hint("Your 3D scene goes here", "Choose a camera path on the left to see it here.");
      var d = p && p.type === "3d" ? p : {};
      d.type = "3d";
      d.name = val("3d-section-name");
      d.recordingIndex = rec;
      d.scrollDuration = num("3d-section-duration", 200);
      d.hasTextSlides = !!($("3d-section-has-text") || {}).checked;
      d.textSlides = [];
      if (d.hasTextSlides) try {
        var all = D.querySelector("[scroll-animator]").components["scroll-animator"].recordingTextSlides;
        d.textSlides = copy(all[rec] || []).filter(function (s) { return s.frameNumber > 0 && s.durationFrames > 0; });
      } catch (e) {}
      return d;
    },
    "hotspot-section-modal": function (p) {
      var i = num("hotspot-section-select", -1);
      if (i < 0) return hint("Your picture goes here", "Choose a picture on the left to see it here.");
      var d = p && p.type === "hotspot" ? p : {};
      d.type = "hotspot";
      d.name = val("hotspot-section-name");
      d.hotspotIndex = i;
      d.bgColor = val("hotspot-section-bg");
      d.minHeight = num("hotspot-section-height", 100);
      if (W.IAS_ANIMATE && W.IAS_ANIMATE.readModal) W.IAS_ANIMATE.readModal("hotspot", d);
      return d;
    },
    "video-section-modal": function (p) {
      var i = num("video-section-select", -1);
      if (i < 0) return hint("Your video goes here", "Choose a video on the left to see it here.");
      var d = p && p.type === "video" ? p : {};
      d.type = "video";
      d.name = val("video-section-name");
      d.videoIndex = i;
      d.bgColor = val("video-section-bg");
      d.scrollDuration = num("video-section-duration", 300);
      if (W.IAS_ANIMATE && W.IAS_ANIMATE.readModal) W.IAS_ANIMATE.readModal("video", d);
      return d;
    },
    "audio-section-modal": function (p) {
      var i = num("audio-section-select", -1), a = null;
      try { a = audiosList[i]; } catch (e) {} // eslint-disable-line no-undef
      if (!a) return hint("Your audio goes here", "Choose an audio file on the left to see it here.");
      return { type: "audio", uid: p && p.uid, title: val("audio-section-title") || "[Audio title]", audioIndex: i, text: a.text, audioUrl: a.audioUrl, voice: a.voice, dtype: a.dtype, bgColor: val("audio-section-bg"), minHeight: num("audio-section-height", 80) };
    },
  };
  var MODALS = Object.keys(DRAFT);

  function blockEditor() { var E = IAS.blocks2dEditor; return E && E.isOpen && E.isOpen() ? E : null; }
  function openModal() {
    for (var i = 0; i < MODALS.length; i++) { var m = $(MODALS[i]); if (m && m.classList.contains("active")) return MODALS[i]; }
    return null;
  }
  // new sections go before the closing picture, or where the "+" between two sections was pressed
  function newAt() {
    var a = secs();
    if (add && add.at != null && add.at >= 0 && add.at <= a.length) return add.at;
    for (var i = a.length - 1; i >= 0; i--) if (a[i] && a[i].iasClosing) return i;
    return a.length;
  }
  function index() {
    var E = blockEditor();
    if (E) return E._state.idx;
    if (!openModal()) return ses ? ses.last : -1;
    var i = editIndex();
    return i >= 0 ? i : newAt();
  }
  // run() builds the preview HTML; the draft is in the article only while it runs
  function withDraft(run) {
    var m = blockEditor() ? null : openModal();
    if (!m || !ses) return run();
    var real = secs(), i = editIndex(), d;
    try {
      d = DRAFT[m](i >= 0 ? copy(real[i]) : null);
      if (ses.uid && !d.uid) d.uid = ses.uid;
      if (IAS.sanitizeData) IAS.sanitizeData([d]);
    } catch (e) { console.warn("[IAS.liveSection] draft", e); return run(); }
    var list = real.slice();
    if (i >= 0) list[i] = d; else list.splice(newAt(), 0, d);
    articleStructure.sections = list; // eslint-disable-line no-undef
    try { return run(); } finally {
      articleStructure.sections = real; // eslint-disable-line no-undef
      if (d.uid) ses.uid = d.uid; // the same id in every rebuild: equal text = equal HTML = no reload
    }
  }

  /* ── session ── */
  function begin(key) {
    var P = IAS.preview;
    if (!P || !P.live || W.innerWidth < MIN_W) return;
    var B = IAS.blocks2d;
    var isNew = !!add || (!blockEditor() && (editIndex() < 0 || !!(B && B.isNew && B.isNew())));
    if (!P.isOpen() && !isNew) return;
    ses = { key: key, isNew: isNew, unsaved: !blockEditor() && editIndex() < 0, count: secs().length, openedPreview: !P.isOpen(), last: -1 };
    ses.last = index();
    D.body.classList.add("ias-live-on");
    P.live({ index: index, withDraft: withDraft });
    var me = ses;
    // a moment later: the dialog fills in its first choices (a camera path, a title) right after it opens
    setTimeout(function () {
      if (ses !== me) return;
      if (me.openedPreview) P.open(); else P.refresh();
      try { W.dispatchEvent(new Event("resize")); } catch (e) {}
    }, 20);
  }
  function end() {
    var s = ses, P = IAS.preview, n = secs().length;
    ses = null;
    D.body.classList.remove("ias-live-on");
    P.live(null);
    var cancelled = s.isNew && (s.unsaved ? n <= s.count : n < s.count);
    if (cancelled && s.openedPreview && P.isOpen()) P.close();
    else P.scheduleRefresh();
    try { W.dispatchEvent(new Event("resize")); } catch (e) {}
  }
  function sync() {
    var key = blockEditor() ? "block" : openModal();
    if (key) {
      if (!ses) begin(key);
      else { ses.last = index(); if (ses.key !== key) { ses.key = key; IAS.preview.scheduleRefresh(); } }
      if (add) add.used = true;
    } else {
      if (ses) end();
      if (add && add.used) add = null;
    }
  }

  IAS.liveSection = {
    // "+ Add section" calls this just before it opens an editor; at = position in the article, or null
    adding: function (at) {
      var a = (add = { at: at == null ? null : at });
      setTimeout(function () { if (add === a && !a.used) add = null; }, 1500);
    },
    // index.html save functions: where the new section goes (undefined: at the end, as before)
    takeAt: function () { return add ? newAt() : undefined; },
    isOn: function () { return !!ses; },
  };

  /* ── layout: dialog on the left, preview above the dimmed page on the right ── */
  var L = "body.ias-live-on.ias-preview-open ";
  var OV = L + ":is(.modal-overlay, #ias-x).active";
  var CSS = [
    L + "#ias-preview-pane:is(aside, #ias-x){left:auto!important;right:0!important;width:var(--ias-preview-w)!important;max-width:none!important;z-index:10061;box-shadow:-8px 0 32px rgba(0,0,0,.3)}",
    L + "#ias-preview-pane .ias-pv-readerbtn," + L + "#ias-preview-pane .ias-pv-more," + L + "#ias-preview-pane .ias-pv-handle{display:none}",
    OV + "{justify-content:flex-start;align-items:stretch;padding:0;background:rgba(18,18,20,.38);backdrop-filter:none;-webkit-backdrop-filter:none}",
    OV + ".active > .modal-dialog{width:calc((100vw - var(--ias-preview-w,0px)) / var(--ias-ui-zoom,1))!important;max-width:none!important;height:calc(100dvh / var(--ias-ui-zoom,1))!important;max-height:none!important;border-radius:0 12px 12px 0;box-sizing:border-box}",
    L + ".ias2de{background:rgba(18,18,20,.38)}",
    L + ".ias2de .ias2de-dlg{margin:0 var(--ias-preview-w,0px) 0 0;max-width:none;border-radius:0;container-type:inline-size}",
    "@container (max-width:860px){" + L + ".ias2de-main{grid-template-columns:1fr;grid-template-rows:minmax(240px,45vh) minmax(0,1fr)}" + L + ".ias2de-side{border-left:0;border-top:1px solid var(--rule)}" + L + ".ias2de-top-hint{display:none}}",
    ".ias-live-shield{display:none;position:absolute;inset:0;z-index:5;cursor:default;touch-action:none}",
    "body.ias-live-on .ias-live-shield{display:block}",
  ].join("\n");

  function frame() { return D.querySelector("#ias-preview-pane iframe:not(.ias-pv-next)"); }
  function scale() { var d = D.querySelector("#ias-preview-pane .ias-pv-device"); var s = d ? parseFloat(d.getAttribute("data-scale")) : 1; return s > 0 ? s : 1; }
  function scrollBy(dy) {
    var f = frame();
    try { f.contentWindow.scrollBy({ top: dy / scale(), behavior: "instant" }); } catch (e) {}
    if (IAS.preview.liveScrolled) IAS.preview.liveScrolled();
  }
  // the article scrolls, but a click there cannot open a second editor over this one
  function mountShield() {
    var v = D.querySelector("#ias-preview-pane .ias-pv-viewport");
    if (!v || v.querySelector(".ias-live-shield")) return;
    var s = D.createElement("div"), ty = 0;
    s.className = "ias-live-shield";
    s.title = "Live view of the section you are editing. Scroll to look around.";
    s.addEventListener("wheel", function (e) { e.preventDefault(); e.stopPropagation(); scrollBy(e.deltaY * (e.deltaMode === 1 ? 16 : 1)); }, { passive: false });
    s.addEventListener("touchstart", function (e) { ty = e.touches[0].clientY; }, { passive: true });
    s.addEventListener("touchmove", function (e) { var y = e.touches[0].clientY; scrollBy(ty - y); ty = y; }, { passive: true });
    v.appendChild(s);
  }

  function init() {
    var st = D.createElement("style");
    st.id = "ias-live-section-css";
    st.textContent = CSS;
    D.head.appendChild(st);
    mountShield();
    MODALS.forEach(function (id) {
      var m = $(id);
      if (m) new MutationObserver(sync).observe(m, { attributes: true, attributeFilter: ["class"] });
    });
    // the block editor locks the page with a class on <html> when it opens and closes
    new MutationObserver(sync).observe(D.documentElement, { attributes: true, attributeFilter: ["class"] });
    // formatting buttons, pictures put in the text: changes without an "input" event
    try { articleSectionQuill.on("text-change", function () { if (ses) IAS.preview.scheduleRefresh(); }); } catch (e) {} // eslint-disable-line no-undef
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", function () { setTimeout(init, 0); });
  else init();
})();
