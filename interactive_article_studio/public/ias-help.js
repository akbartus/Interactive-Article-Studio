/* ias-help.js — Help Center launcher (small, loads first; the help itself loads on first open).
 *
 *   IAS.help.open([articleIdOrQuery])  open the Help Center (home, an article id, or a search)
 *   IAS.help.close()
 *   IAS.help.forPanel(panelId)         article id that explains an editor panel / dialog
 *
 * Adds: a "Help" button in the top bar, F1 and "?" shortcuts, and small "?" links on the
 * stage side panel and the main dialogs that open the matching article.
 * The content (help/articles.js), UI (help/help-center.js) and styles (help/help.css)
 * are fetched only when help is first opened, through IAS.lazy("help").
 * Load this in <head> right after ias-lazy.js so its F1 / "?" keys win over other handlers.
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.help) return;

  var BUNDLE = { js: ["help/articles.js", "help/help-center.js"], css: ["help/help.css"] };

  // Editor panel / dialog → help article. (Selector-based entries are matched by CONTEXT below.)
  var PANEL_ARTICLE = {
    "scene-elements-panel": "add-models",
    "hotspots-panel": "hotspots",
    "effects-panel": "effects",
    "capture-panel": "capture-splat",
    "camera-panel": "camera-paths",
    "scroll-panel": "text-slides",
    "videos-panel": "videos",
    "audio-panel": "audio-tts",
    "article-structure-panel": "article-builder",
    "save-load-panel": "save-projects",
    "ias-brand-panel": "brand-kit",
    "ias-layout-panel": "layout-check",
    "ias-check-panel": "publish-check",
    "ias-style-panel": "house-style",
    "ias-trust-panel": "ai-review",
  };
  // the reporter's step (New Design 2026-11: Title, Write and Visuals share one panel)
  var STEP_ARTICLE = { title: "title-card", write: "article-builder", visuals: "add-section", check: "publish-check" };
  var STAGE_ARTICLE = { scene: "add-models", camera: "camera-paths", story: "text-slides", publish: "publish-overview" };

  // "?" links inside dialogs / panes that are built at run time: [selector, anchor inside it, article]
  var CONTEXT = [
    ["#ias-preview-pane", ".ias-pv-title, h2, h3, [class*='title']", "reader-preview"],
    [".iap-dlg", "#iap-title", "publish-overview"],
    [".iasc-share", "h2, h3", "collaboration"],
    ["#performance-modal", "h3", "performance"],
    ["#export-article-modal", "h3", "export-zip"],
    [".ias-rec", "#ias-rec-title, h2, h3", "autosave"],
    [".ias-onb-start", "#ias-onb-title", "templates"],
    ["#ias-timeline-dock", "span.ias-tl-muted.ias-tl-hide-sm", "timeline"],
    ["#add-slide-modal", "h3", "text-slides"],
    ["#article-section-modal", "h3", "text-layouts"],
    ['[id="3d-section-modal"]', "h3", "narration"],
    ["#hotspot-modal", "h3", "hotspots"],
    ["#annotation-modal", "h3", "annotations"],
    ["#camera-draw-modal", "h3", "draw-path"],
  ];

  var loading = null;
  function load() {
    if (loading) return loading;
    if (IAS.lazy && IAS.lazy.manifest) {
      if (!IAS.lazy.manifest.help) IAS.lazy.manifest.help = BUNDLE;
      loading = IAS.lazy("help");
    } else {
      loading = new Promise(function (resolve, reject) {
        BUNDLE.css.forEach(function (h) {
          var l = document.createElement("link");
          l.rel = "stylesheet";
          l.href = h;
          document.head.appendChild(l);
        });
        var i = 0;
        (function next() {
          if (i >= BUNDLE.js.length) return resolve();
          var s = document.createElement("script");
          s.src = BUNDLE.js[i++];
          s.onload = next;
          s.onerror = function () { reject(new Error("could not load help")); };
          document.body.appendChild(s);
        })();
      });
    }
    loading = loading.catch(function (e) { loading = null; throw e; });
    return loading;
  }

  var lastOpener = null;
  function open(target) {
    lastOpener = document.activeElement;
    return load().then(function () {
      if (IAS.helpCenter) IAS.helpCenter.open(target, lastOpener);
    }, function () {
      if (IAS.toast) IAS.toast("Help could not be loaded. Reload the page and try again.", { type: "error" });
    });
  }
  function close() {
    if (IAS.helpCenter) IAS.helpCenter.close();
  }
  function isOpen() {
    return !!(IAS.helpCenter && IAS.helpCenter.isOpen());
  }
  function currentArticle() {
    var cur = IAS.nav && IAS.nav.current ? IAS.nav.current() : null;
    if (cur && cur.panelId === "camera-panel") {
      // the Camera panel has tabs: Record / Keyframes / Draw / Presets
      var t = document.querySelector("#camera-panel .tab-header.active, #camera-panel [role=tab][aria-selected=true]");
      var name = t ? t.textContent.trim().toLowerCase() : "";
      if (/key|point/.test(name)) return "keyframes";
      if (/draw|design/.test(name)) return "draw-path";
      if (/preset|shot|ready/.test(name)) return "shot-presets";
    }
    var step = null;
    try { step = IAS.nav && IAS.nav.step ? IAS.nav.step() : null; } catch (e) {}
    if (cur && cur.panelId === "article-structure-panel" && step && STEP_ARTICLE[step]) return STEP_ARTICLE[step];
    if (cur && cur.panelId && PANEL_ARTICLE[cur.panelId]) return PANEL_ARTICLE[cur.panelId];
    if (cur && cur.stage && STAGE_ARTICLE[cur.stage]) return STAGE_ARTICLE[cur.stage];
    return null;
  }

  /* ── keys: F1 and "?" (window capture: runs before the editor's own handlers) ── */
  function isTyping(el) {
    if (IAS.shortcuts && IAS.shortcuts.isTyping) return IAS.shortcuts.isTyping(el);
    if (!el) return false;
    if (el.isContentEditable) return true;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  }
  W.addEventListener(
    "keydown",
    function (e) {
      var k = e.key;
      // While Help is open its own keys win and editor shortcuts (W/E/R, Delete, Space…) stay out.
      // Native behaviour (typing, Tab, Enter/Space on buttons) is untouched: nothing is prevented here.
      if (isOpen() && k !== "F1") {
        var root = IAS.helpCenter.root && IAS.helpCenter.root();
        // floating help is not modal: only keys typed inside it belong to it
        var floatingHelp = IAS.helpCenter.isFloating && IAS.helpCenter.isFloating();
        if (root && (root.contains(e.target) || (e.target === document.body && !floatingHelp))) {
          e.stopImmediatePropagation();
          IAS.helpCenter.onKey(e);
          return;
        }
      }
      if (k === "F1") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isOpen()) return close();
        return void open(null);
      }
      if (k === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        if (isOpen()) return; // "?" typed into the help search field is handled there
        e.preventDefault();
        e.stopImmediatePropagation();
        open(null);
      }
    },
    true
  );

  /* ── top bar button ── */
  var btn = null;
  function mountButton() {
    var slot = document.getElementById("ias-topbar-actions");
    if (!slot) return false;
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "ias-helpcenter-btn";
      btn.className = "ias-hc-launch";
      btn.title = "Help: how-to guides and answers (F1)";
      btn.setAttribute("aria-label", "Help (F1)");
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-keyshortcuts", "F1 Shift+Slash");
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.4 9.3a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2.3-2.6 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.1" fill="currentColor"/></svg><span class="ias-hc-launch-label">Help</span>';
      btn.addEventListener("click", function () { open(null); });
    }
    // The old "?" button only listed shortcuts; Help replaces it (the list is inside Help).
    var old = slot.querySelector(".ias-sbtn.ias-help-btn");
    if (old && !old.hidden) old.hidden = true;
    if (btn.parentNode !== slot) slot.appendChild(btn);
    return true;
  }

  /* ── context "?" links ── */
  function ctxButton(article, label) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ias-hc-ctx";
    b.textContent = "?";
    b.dataset.helpArticle = article || "";
    b.title = "Help" + (label ? ": " + label : "");
    b.setAttribute("aria-label", "Help" + (label ? " about " + label : " for this section"));
    b.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      open(b.id === "ias-hc-subnav-help" ? currentArticle() : b.dataset.helpArticle || currentArticle());
    });
    return b;
  }
  var subBtn = null;
  function mountSubnav() {
    var title = document.getElementById("ias-subnav-title");
    if (!title) return;
    if (!subBtn) {
      subBtn = ctxButton("", "");
      subBtn.id = "ias-hc-subnav-help";
      subBtn.classList.add("ias-hc-ctx--subnav");
    }
    var a = currentArticle();
    subBtn.dataset.helpArticle = a || "";
    var name = (title.textContent || "").replace(/^\d+\s*·\s*/, "");
    subBtn.setAttribute("aria-label", "Help about " + (name || "this section"));
    subBtn.title = "Help about " + (name || "this section") + " (F1)";
    if (subBtn.parentNode !== title.parentNode || subBtn.previousSibling !== title) {
      title.parentNode.insertBefore(subBtn, title.nextSibling);
    }
  }
  function mountContext() {
    CONTEXT.forEach(function (c) {
      var roots;
      try { roots = document.querySelectorAll(c[0]); } catch (e) { return; }
      for (var i = 0; i < roots.length; i++) {
        var root = roots[i];
        if (root.querySelector(".ias-hc-ctx")) continue;
        var anchor = root.querySelector(c[1]);
        if (!anchor) continue;
        var label = (anchor.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
        anchor.appendChild(ctxButton(c[2], label));
      }
    });
  }
  var pending = false;
  function refresh() {
    if (pending) return;
    pending = true;
    // (setTimeout, not requestAnimationFrame: rAF never fires in a hidden tab)
    setTimeout(function () {
      pending = false;
      try {
        mountButton();
        mountSubnav();
        mountContext();
      } catch (e) { /* never break the editor over a help link */ }
    }, 60);
  }

  // launcher styles (the rest of the help styles arrive with help/help.css)
  var CSS =
    "#ias-topbar-actions .ias-hc-launch{display:inline-flex;align-items:center;gap:6px}" +
    ".ias-hc-launch svg{flex:none}" +
    "@media (max-width:1100px){.ias-hc-launch-label{display:none}#ias-topbar-actions .ias-hc-launch{padding:0 9px}}" +
    // 32 px tap target that looks like a small 20 px circle
    ".ias-hc-ctx{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;min-width:32px;margin:-6px -6px -6px 2px;padding:0;border:0;border-radius:999px;" +
    "background:radial-gradient(circle,var(--surface,#fbf8f2) 0 9px,var(--rule-strong,#c3b9a7) 9px 10px,transparent 10.5px);color:var(--accent-2-ink,#1f6e79);" +
    "font:700 12px/1 var(--font-ui,system-ui,sans-serif);letter-spacing:0;text-transform:none;vertical-align:middle;cursor:pointer;flex:none;box-shadow:none}" +
    ".ias-hc-ctx:hover{background:radial-gradient(circle,var(--accent-2,#2e8c99) 0 10px,transparent 10.5px);color:#fff}" +
    ".ias-hc-ctx:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:-2px}" +
    "#ias-hc-subnav-help{position:absolute;top:3px;right:10px;margin:0}" +
    "#ias-topbar-actions .ias-sbtn.ias-help-btn[hidden]{display:none!important}";
  function addStyle() {
    if (document.getElementById("ias-hc-boot-css")) return;
    var s = document.createElement("style");
    s.id = "ias-hc-boot-css";
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function boot() {
    addStyle();
    refresh();
    document.addEventListener("ias:navchange", refresh);
    if (W.MutationObserver) {
      // dialogs and panes are created at run time; re-check (throttled to one frame)
      new MutationObserver(function (list) {
        for (var i = 0; i < list.length; i++) {
          var n = list[i].addedNodes;
          for (var j = 0; j < n.length; j++) {
            if (n[j].nodeType === 1 && !(n[j].classList && n[j].classList.contains("ias-hc-ctx"))) return refresh();
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    var tries = 0;
    var iv = setInterval(function () {
      refresh();
      if (++tries > 20) clearInterval(iv);
    }, 500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  IAS.help = {
    open: open,
    close: close,
    isOpen: isOpen,
    load: load,
    forPanel: function (id) { return PANEL_ARTICLE[id] || null; },
    panels: PANEL_ARTICLE,
  };
})();
