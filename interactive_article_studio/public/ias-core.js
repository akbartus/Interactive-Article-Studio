/* ias-core.js — editor navigation, loading progress, uploads, editor/reader sync bus, timeline
 * One file instead of 5 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-nav.js, ias-progress.js, ias-upload.js, ias-sync.js, ias-timeline.js
 */

/* ===== was ias-nav.js ===== */
try {
/* ═══════════════════════════════════════════════════════════════════════
   Interactive Article Studio — workflow navigation + accessibility layer
   ias-nav.js (plain JS, no build). Loaded just before </body>.

   Provides window.IAS.nav:
     IAS.nav.go(stage, subpanelId?)  open a stage ("scene"|"camera"|"story"|
                                     "publish"); optional sub-panel id (an
                                     existing .panel id, or "export")
     IAS.nav.close()                 close the open side panel
     IAS.nav.current()               { stage, panelId } or { stage:null, ... }
     IAS.nav.refreshStatus()         recompute ✓ / • / empty per stage;
                                     returns { scene, camera, story, publish }
                                     each "done" | "partial" | "empty"
     IAS.nav.markPublished()         mark the Publish stage done
     IAS.nav.stages                  stage definitions (read-only use)
   Fires document event "ias:navchange" with detail { stage, panelId }.
   Legacy togglePanel(panelId) keeps working and stays in sync.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var IAS = (window.IAS = window.IAS || {});

  // Appearance (Project › Appearance, ias-start.js): apply the saved choice as early as possible
  try {
    var th = localStorage.getItem("ias.theme");
    if (th === "light" || th === "dark") document.documentElement.setAttribute("data-theme", th);
  } catch (e) {}

  var STAGES = [
    {
      id: "scene",
      label: "Scene",
      panels: [
        { id: "scene-elements-panel", label: "Elements" },
        { id: "hotspots-panel", label: "Images & Hotspots" },
        { id: "effects-panel", label: "Effects" },
        { id: "capture-panel", label: "Capture" }, // built by ias-websplat.js
      ],
    },
    {
      id: "camera",
      label: "Camera",
      panels: [{ id: "camera-panel", label: "Camera paths" }],
    },
    {
      id: "story",
      label: "Story",
      panels: [
        { id: "scroll-panel", label: "Camera stops" }, // 3D only (hidden in a 2D article)
        { id: "videos-panel", label: "Videos" },
        { id: "audio-panel", label: "Audio" },
        { id: "article-structure-panel", label: "Article" },
      ],
    },
    {
      id: "publish",
      label: "Publish",
      // Save / Open / Rename / Delete live in the Project menu (ias-start.js).
      panels: [{ id: "export", label: "Export HTML", action: true }],
    },
  ];

  /* Reporter's steps on the top bar (first-article flow, 2026-11): Title → Write → Visuals →
     Check → Publish. Each step opens an existing stage / panel; the stage ids above stay the
     API (IAS.nav.go("scene"|"camera"|"story"|"publish") keeps working) and the step ids are
     aliases: IAS.nav.go("title"|"write"|"visuals"|"check"). Scene and Camera are sub-steps of
     Visuals, shown only when the article has a 3D section (or while one of them is open). */
  var STEPS = [
    { id: "title", label: "Title", stage: "story", tip: "Title: headline, one-line summary, byline and title picture" },
    { id: "write", label: "Write", stage: "story", tip: "Write: your sections, in reading order" },
    { id: "visuals", label: "Visuals", stage: "story", tip: "Visuals (optional): picture, chart, quote, map, before/after" },
    { id: "scene", label: "Scene", stage: "scene", sub: true, tip: "3D scene (3D articles): models, 3D scans and pictures on the stage" },
    { id: "camera", label: "Camera", stage: "camera", sub: true, tip: "Camera path (3D articles): how the camera moves while readers scroll" },
    { id: "check", label: "Check", stage: "publish", tip: "Check: [placeholders] left, pictures without descriptions, empty sections" },
    { id: "publish", label: "Publish", stage: "publish", tip: "Publish: the look of your article, then Publish… to download it or get the embed code" },
  ];
  var CHECK_PANEL = "ias-layout-panel"; // fallback for "Check" when IAS.check (pre-publish check) is not loaded
  var STEP_STATE_LABEL = { done: "done", partial: "to replace", empty: "to do", optional: "optional" };
  var pinStep = null; // the step the user picked last (several steps share the Story stage)

  var STATE_LABEL = { done: "complete", partial: "in progress", empty: "not started" };
  var lastSub = {};
  var published = false;
  var lastStage = null; // eslint-disable-line no-unused-vars

  function $(id) {
    return document.getElementById(id);
  }
  function safe(fn, dflt) {
    try {
      var v = fn();
      return v === undefined || v === null ? dflt : v;
    } catch (e) {
      return dflt;
    }
  }
  function stageById(id) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].id === id) return STAGES[i];
    return null;
  }
  function stageOfPanel(panelId) {
    for (var i = 0; i < STAGES.length; i++) {
      for (var j = 0; j < STAGES[i].panels.length; j++) {
        if (STAGES[i].panels[j].id === panelId) return STAGES[i];
      }
    }
    return null;
  }
  function openPanelId() {
    var panels = document.querySelectorAll(".panel");
    for (var i = 0; i < panels.length; i++) {
      if (panels[i].style.display === "block") return panels[i].id;
    }
    return null;
  }

  /* ── Legacy togglePanel wrapper ─────────────────────────────────── */
  var legacyToggle = window.togglePanel;
  if (typeof legacyToggle === "function" && !legacyToggle.__iasWrapped) {
    var wrapped = function () {
      var r = legacyToggle.apply(this, arguments);
      sync();
      return r;
    };
    wrapped.__iasWrapped = true;
    window.togglePanel = wrapped;
  }
  function toggle(panelId) {
    if (typeof window.togglePanel === "function") window.togglePanel(panelId);
  }

  /* ── Actions ────────────────────────────────────────────────────── */
  // go("publish", "export"): the one Publish dialog (ias-publish.js, lazy-loaded). The old
  // single-file "Export Article" modal is only a fallback when that dialog cannot load.
  function runExport() {
    var open = function () {
      if (IAS.publish && typeof IAS.publish.open === "function" && IAS.publish.open.toString().replace(/\s/g, "") !== "function(){}") { IAS.publish.open(); return true; }
      return false;
    };
    if (open()) return;
    var fallback = function () { if (!open() && typeof window.openExportArticleModal === "function") window.openExportArticleModal(); };
    if (typeof IAS.lazy === "function") { try { IAS.lazy("publish").then(fallback, fallback); return; } catch (e) {} }
    fallback();
  }

  function stepById(id) {
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return STEPS[i];
    return null;
  }
  function fire(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) {}
  }
  // Open a reporter step. opts: { menu: false } (Visuals without the Add menu), { focus: false }
  var inStep = false;
  function goStep(id, opts) {
    inStep = true;
    try { return goStep0(id, opts); } finally { inStep = false; }
  }
  function goStep0(id, opts) {
    opts = opts && typeof opts === "object" ? opts : {};
    var st = stepById(id);
    if (!st) return null;
    if (id === "check") {
      pinStep = "check";
      checkRun = true; // the Check step was opened: its ✓ may now show (never before a check ran)
      // the check list in the panel (not a modal): IAS.check.mount(el) (Package B) or IAS.check.render(el)
      var cp = checkPanel();
      if (cp && IAS.check && (typeof IAS.check.mount === "function" || typeof IAS.check.render === "function")) {
        var r0 = go("publish", cp.id);
        renderCheckPanel();
        fire("ias:step", { step: id });
        return r0;
      }
      if (IAS.check && typeof IAS.check.open === "function") {
        try { IAS.check.open(); } catch (e) { console.warn("[IAS.nav] check", e); }
        fire("ias:step", { step: id });
        return "check";
      }
      var r = go("publish", $(CHECK_PANEL) ? CHECK_PANEL : null);
      fire("ias:step", { step: id });
      return r;
    }
    if (id === "publish") {
      pinStep = "publish";
      var cur = openPanelId();
      // the Publish step opens on Look (not on a check panel left open by the Check step)
      var pr = go("publish", cur && STEP_TABS.publish.indexOf(cur) >= 0 ? cur : lastPublishPanel());
      fire("ias:step", { step: id });
      return pr;
    }
    if (st.stage !== "story") { pinStep = id; return go(st.stage, opts.panel); }
    pinStep = id;
    var target = go("story", "article-structure-panel");
    if (id === "title") {
      try { if (IAS.firstArticle && IAS.firstArticle.openTitle) IAS.firstArticle.openTitle({ focus: opts.focus !== false }); } catch (e) {}
    } else if (id === "visuals" && opts.menu !== false && !(IAS.blocks2d && (IAS.blocks2d.renderVisualsGrid || IAS.blocks2d.addKinds))) {
      // (the Visuals panel has its own "Add a visual" cards; the pop-up menu only when they can't be drawn)
      setTimeout(function () {
        var b = document.querySelector("#article-structure-panel .ias-adds.is-bottom") || document.querySelector("#article-structure-panel .ias-adds");
        if (b && IAS.blocks2d && IAS.blocks2d.openAddMenu) {
          try { b.scrollIntoView({ block: "nearest" }); } catch (e) {}
          IAS.blocks2d.openAddMenu(b);
        }
      }, 60);
    }
    sync();
    fire("ias:step", { step: id });
    return target;
  }
  function currentStep(stage, panelId) {
    if (!stage) return null;
    var p = pinStep && stepById(pinStep);
    if (p && p.stage === stage) {
      // a tab of the other step was opened directly (Help "Show me", a link): the step follows it
      if (stage === "publish" && panelId && STEP_TABS.check.indexOf(panelId) >= 0 && pinStep === "publish") return "check";
      if (stage === "publish" && panelId && STEP_TABS.publish.indexOf(panelId) >= 0 && pinStep === "check") return "publish";
      // Camera stops (scroll-panel) belong to the Camera step in a 3D article (timeline "+ Add stop")
      if (stage === "story" && panelId === "scroll-panel" && steps3D()) return "camera";
      if (stage === "story" && panelId && panelId !== "article-structure-panel") return "visuals";
      return pinStep;
    }
    if (stage === "story" && panelId === "scroll-panel" && steps3D()) return "camera";
    if (stage === "story") return panelId && panelId !== "article-structure-panel" ? "visuals" : "write";
    if (stage === "publish") return STEP_TABS.check.indexOf(panelId) >= 0 ? "check" : "publish";
    return stage;
  }

  /* ── One panel per step (New Design 2026-11) ───────────────────────
     The Story stage serves Title, Write and Visuals; the Publish stage serves Check and Publish.
     body.ias-step-<id> lets ias-studio.css show only that step's part of the shared panel, and the
     sub-tabs show only the step's own tabs. Panel ids never change. */
  // the top bar shows the Scene and Camera steps (3D article)
  function steps3D() { var n = $("ias-stage-nav"); return !!(n && n.classList.contains("ias-steps-3d")); }
  var STEP_TABS = {
    title: [],
    write: [],
    visuals: ["article-structure-panel", "videos-panel", "audio-panel", "scroll-panel"],
    camera: ["camera-panel", "scroll-panel"],
    check: ["ias-check-panel", "ias-layout-panel", "ias-style-panel"],
    publish: ["ias-brand-panel", "ias-trust-panel"],
  };
  // plain tab names per step (§3 of the plan); the panel ids stay
  var STEP_TAB_LABEL = {
    visuals: { "article-structure-panel": "Pictures & charts", "videos-panel": "Video files", "audio-panel": "Audio & voice-over", "scroll-panel": "Camera stops" },
    check: { "ias-check-panel": "Before you publish", "ias-layout-panel": "Layout on phones", "ias-style-panel": "House style" },
    publish: { "ias-brand-panel": "Look", "ias-trust-panel": "AI review" },
  };
  var checkRun = false;
  var lastPub = null;
  function lastPublishPanel() {
    if (lastPub && $(lastPub)) return lastPub;
    for (var i = 0; i < STEP_TABS.publish.length; i++) if ($(STEP_TABS.publish[i])) return STEP_TABS.publish[i];
    return null;
  }
  function checkPanel() {
    var el = $("ias-check-panel");
    if (el) return el;
    var near = $("ias-layout-panel") || $("article-structure-panel");
    if (!near || !near.parentNode) return null;
    el = document.createElement("div");
    el.className = "panel ias-check-panel";
    el.id = "ias-check-panel";
    el.style.display = "none";
    near.parentNode.insertBefore(el, near);
    var pub = stageById("publish");
    if (pub && !pub.panels.some(function (p) { return p.id === "ias-check-panel"; })) pub.panels.unshift({ id: "ias-check-panel", label: "Before you publish" });
    return el;
  }
  function openPublishDialog() {
    try { if (IAS.guide && IAS.guide.openPublish) return IAS.guide.openPublish(); } catch (e) {}
    runExport();
  }
  function renderCheckPanel() {
    var el = $("ias-check-panel");
    if (!el || !IAS.check) return;
    var host = el.querySelector(".ias-check-host");
    if (!host) {
      el.textContent = "";
      host = document.createElement("div");
      host.className = "ias-check-host";
      el.appendChild(host);
    }
    try {
      if (typeof IAS.check.mount === "function") IAS.check.mount(host);
      else IAS.check.render(host, { onPublish: openPublishDialog });
    } catch (e) { console.warn("[IAS.nav] check panel", e); }
    stepFooter(el, "check");
  }
  var NEXT_OF = { title: "write", write: "visuals", visuals: "check", scene: "camera", camera: "check", check: "publish" };
  var NEXT_LABEL = { write: "Next: Write →", visuals: "Next: Visuals →", check: "Next: Check →", publish: "Next: Publish →", scene: "Next: 3D scene →", camera: "Next: Camera →" };
  // the step's primary "Next" at the bottom of its panel (Publish: the one Publish… button)
  function stepFooter(panel, step) {
    if (!panel) return;
    var f = panel.querySelector(":scope > .ias-step-foot");
    if (!f) {
      f = document.createElement("div");
      f.className = "ias-step-foot";
      panel.appendChild(f);
    } else if (f !== panel.lastElementChild) panel.appendChild(f);
    var nx = NEXT_OF[step];
    // 3D: Visuals leads to the 3D scene step
    if (step === "visuals" && steps3D()) nx = "scene";
    var key = step + ":" + nx;
    if (f.dataset.key === key) return;
    f.dataset.key = key;
    f.textContent = "";
    var b = document.createElement("button");
    b.type = "button";
    if (step === "publish") {
      // J1-8: the main Publish… is at the top of the step (the hint); this one at the end is secondary
      b.className = "ias-btn ias-btn--secondary ias-step-next";
      b.textContent = "Publish…";
      b.title = "Download for your website, copy the embed code, or more";
      b.addEventListener("click", openPublishDialog);
    } else if (nx) {
      // secondary: the step's own main action (Fix next, Add a text section…) stays the one primary
      b.className = "ias-btn ias-btn--secondary ias-step-next";
      b.textContent = NEXT_LABEL[nx];
      b.addEventListener("click", function () {
        goStep(nx);
        var nb = document.querySelector('#ias-stage-nav button[data-step="' + nx + '"]');
        if (nb) try { nb.focus({ preventScroll: true }); } catch (e) {}
      });
    } else return;
    f.appendChild(b);
  }
  // "Add a visual": the same kinds as + Add section, minus Text, as cards (Package B may draw them:
  // IAS.blocks2d.renderVisualsGrid(el)); Videos / Audio files under "More options"
  function visualsBox() {
    var panel = $("article-structure-panel");
    if (!panel) return null;
    var box = $("ias-visuals-step");
    if (box) return box;
    box = document.createElement("section");
    box.id = "ias-visuals-step";
    box.setAttribute("aria-labelledby", "ias-visuals-step-h");
    box.innerHTML = '<h4 id="ias-visuals-step-h">Add a visual</h4>' +
      '<p class="ias-step-lead">Readers remember pictures: add one every 3–4 paragraphs. Each visual is added as a new section; you can move it in Write.</p>' +
      '<div class="ias-visuals-grid"></div>';
    var list = panel.querySelector(".content-block");
    panel.insertBefore(box, list || null);
    return box;
  }
  function fillVisuals() {
    var box = visualsBox();
    if (!box) return;
    var grid = box.querySelector(".ias-visuals-grid");
    if (grid.dataset.filled) return;
    var B = IAS.blocks2d;
    if (B && typeof B.renderVisualsGrid === "function") {
      try { B.renderVisualsGrid(grid); grid.dataset.filled = "b"; } catch (e) { console.warn("[IAS.nav] visuals grid", e); }
    } else if (B && typeof B.addKinds === "function" && typeof B.add === "function") {
      var kinds = [];
      try { kinds = B.addKinds() || []; } catch (e) {}
      kinds.forEach(function (k) {
        if (!k || k.id === "text") return;
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ias-visual-card";
        b.dataset.kind = k.id;
        b.innerHTML = "<b></b><span></span>";
        b.querySelector("b").textContent = k.label;
        b.querySelector("span").textContent = k.desc || "";
        b.addEventListener("click", function () { try { B.add(k.id); } catch (e) { console.warn(e); } });
        grid.appendChild(b);
      });
      if (kinds.length) grid.dataset.filled = "a";
    }
    if (!box.querySelector("details.ias-more")) {
      var more = document.createElement("details");
      more.className = "ias-more ias-visuals-more";
      more.innerHTML = '<summary>More options</summary><div class="ias-more-body"></div>';
      var body = more.querySelector(".ias-more-body");
      [["videos-panel", "Video files", "Upload a video once; use it in Video sections."],
       ["audio-panel", "Audio & voice-over", "Sound clips, or a voice reading your text."],
       ["scroll-panel", "Camera stops (3D)", "Captions that show while the 3D camera moves."]].forEach(function (x) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ias-btn ias-btn--secondary ias-more-link";
        b.dataset.panel = x[0];
        b.title = x[2];
        b.textContent = x[1] + " ›";
        b.addEventListener("click", function () { pinStep = x[0] === "scroll-panel" && steps3D() ? "camera" : "visuals"; inStep = true; try { go("story", x[0]); } finally { inStep = false; } });
        body.appendChild(b);
      });
      box.appendChild(more);
    }
    // simplify pass (a3): the section list is not repeated here (ias-simple-a3.css hides it on this step)
    if (!box.querySelector(".ias-vis-tolist")) {
      var tl = document.createElement("p");
      tl.className = "ias-vis-tolist";
      tl.appendChild(document.createTextNode("Added visuals appear in your section list."));
      var tb = document.createElement("button");
      tb.type = "button";
      tb.textContent = "Go to Write";
      tb.addEventListener("click", function () { goStep("write"); });
      tl.appendChild(tb);
      box.appendChild(tl);
    }
    var s3 = box.querySelector('[data-panel="scroll-panel"]');
    if (s3) s3.hidden = !document.body.classList.contains("ias-article-3d") && !safe(function () { return articleStructure.sections.some(function (x) { return x && x.type === "3d"; }); }, false); // eslint-disable-line no-undef
  }
  var STEP_IDS = ["title", "write", "visuals", "scene", "camera", "check", "publish"];
  function applyStepClass(cur, open) {
    var b = document.body;
    if (!b) return;
    STEP_IDS.forEach(function (x) { b.classList.toggle("ias-step-" + x, x === cur); });
    if (cur === "visuals") fillVisuals();
    if (cur === "title" || cur === "write" || cur === "visuals") stepFooter($("article-structure-panel"), cur);
    if (cur === "publish" && open) { lastPub = open; stepFooter($(open), "publish"); }
    if (cur === "check" && open && open !== "ias-check-panel") stepFooter($(open), "check");
    // 3D steps: forward to Camera, then Check (never back to Write)
    if ((cur === "scene" || cur === "camera") && open) stepFooter($(open), cur);
  }

  function go(stageId, subId) {
    // reporter step ids are aliases of the stages (old ids keep working unchanged)
    if (stageId === "title" || stageId === "write" || stageId === "visuals" || stageId === "check") return goStep(stageId, subId);
    var stage = stageById(stageId);
    if (!stage) return null;
    // a direct stage / tab click: the step follows the stage. A2/A1 (journalist panel): code that reopens the
    // same stage (a section dialog's Save goes back to the Story panel) keeps the step the reporter is on,
    // so Visuals › Picture › Save stays on Visuals instead of jumping to Write
    if (!inStep) {
      var ps = pinStep && stepById(pinStep);
      if (!(ps && ps.stage === stageId && (!subId || typeof subId !== "string" || subId === "article-structure-panel" || (STEP_TABS[pinStep] || []).indexOf(subId) >= 0))) pinStep = null;
    }
    // Accept go(stage, "panel-id") or go(stage, { panel: "panel-id", ... })
    if (subId && typeof subId === "object") subId = subId.panel || subId.id || null;
    if (subId === "export") {
      runExport();
      return "export";
    }
    var target = null;
    var cands = [subId, lastSub[stageId]];
    for (var i = 0; i < cands.length && !target; i++) {
      if (!cands[i]) continue;
      for (var j = 0; j < stage.panels.length; j++) {
        if (stage.panels[j].id === cands[i] && !stage.panels[j].action) target = cands[i];
      }
    }
    if (!target) {
      for (var k = 0; k < stage.panels.length && !target; k++) if (!stage.panels[k].action && $(stage.panels[k].id)) target = stage.panels[k].id;
    }
    if (!target || !$(target)) return null;
    if (openPanelId() !== target) toggle(target);
    else sync();
    return target;
  }

  function close() {
    var open = openPanelId();
    if (open) toggle(open);
  }

  /* ── Rendering ──────────────────────────────────────────────────── */
  function renderSubnav(stage, openId) {
    var sub = $("ias-subnav");
    if (!sub) return;
    if (!stage) {
      sub.hidden = true;
      return;
    }
    sub.hidden = false;
    var title = $("ias-subnav-title");
    // "2 · Write", "3 · Visuals › Scene": the reporter's step, numbered like the top bar
    var cs = stepById(currentStep(stage.id, openId));
    var main = cs && cs.sub ? stepById("visuals") : cs;
    var num = main ? mainSteps().indexOf(main) + 1 : STAGES.indexOf(stage) + 1;
    // the number the step bar shows (Scene / Camera are steps 4 and 5 in a 3D article)
    var pill = cs ? document.querySelector('#ias-stage-nav button[data-step="' + cs.id + '"]:not([hidden]) .ias-stage-num') : null;
    if (pill && pill.textContent) num = pill.textContent;
    if (title) title.textContent = num + " · " + (cs ? cs.label : stage.label);
    var list = sub.querySelector(".ias-segmented");
    if (!list) return;
    var stepId = cs ? cs.id : null;
    var only = stepId && STEP_TABS[stepId] ? STEP_TABS[stepId] : null;
    // Visuals: Video files / Audio sit under "More options"; their tabs show only once one is open
    if (stepId === "visuals" && openId === "article-structure-panel") only = [];
    var is2d = document.body.classList.contains("ias-article-2d");
    var shown = stage.panels.filter(function (p) {
      if (!p.action && !$(p.id)) return false;
      if (p.id === "scroll-panel" && is2d && p.id !== openId) return false; // Camera stops: 3D only
      if (only && only.indexOf(p.id) < 0 && p.id !== openId) return false;
      if (p.id === "scroll-panel" && only && !document.body.classList.contains("ias-article-3d") && p.id !== openId) return false;
      return true;
    });
    list.hidden = shown.length < 2;
    list.setAttribute("aria-label", (cs ? cs.label : stage.label) + " sections");
    list.textContent = "";
    var labels = (stepId && STEP_TAB_LABEL[stepId]) || {};
    shown.forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = labels[p.id] || p.label;
      b.dataset.panel = p.id;
      if (p.action) {
        b.className = "ias-seg-action";
        b.setAttribute("aria-haspopup", "dialog");
      } else {
        var sel = p.id === openId;
        b.id = "ias-tab-" + p.id;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", sel ? "true" : "false");
        b.setAttribute("aria-controls", p.id);
        b.tabIndex = sel ? 0 : -1;
        var panel = $(p.id);
        if (panel) {
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", b.id);
        }
      }
      b.addEventListener("click", function () {
        // a tab keeps the step it belongs to (Check's Layout tab stays "Check")
        if (stepId && only) { pinStep = stepId; inStep = true; try { go(stage.id, p.id); } finally { inStep = false; } }
        else go(stage.id, p.id);
        if (p.id === "ias-check-panel") renderCheckPanel();
        if (!p.action) {
          var nb = $("ias-tab-" + p.id);
          if (nb) nb.focus();
        }
      });
      list.appendChild(b);
    });
  }

  function sync() {
    var open = openPanelId();
    var stage = open ? stageOfPanel(open) : null;
    document.body.classList.toggle("ias-no-panel", !open);
    if (stage) lastSub[stage.id] = open;
    var cur = stage ? currentStep(stage.id, open) : null;
    var btns = document.querySelectorAll("#ias-stage-nav button[data-stage]");
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].dataset.step ? btns[i].dataset.step === cur : !!stage && btns[i].dataset.stage === stage.id;
      if (on) btns[i].setAttribute("aria-current", "step");
      else btns[i].removeAttribute("aria-current");
      btns[i].setAttribute("aria-expanded", on ? "true" : "false");
    }
    showSubSteps();
    renderSubnav(stage, open);
    try { applyStepClass(cur, open); } catch (e) { console.warn("[IAS.nav] step", e); }
    refreshStatus();
    scheduleResize();
    var sid = stage ? stage.id : null;
    lastStage = sid;
    try {
      document.dispatchEvent(
        new CustomEvent("ias:navchange", { detail: { stage: sid, panelId: open } }),
      );
    } catch (e) {}
  }

  /* ── Stage status from existing editor data ─────────────────────── */
  // [Bracketed] template placeholders still in the article text (section titles,
  // text, 3D captions). A template's story is only "in progress" until they are replaced.
  function placeholderList() {
    // ias-check.js counts the same placeholders as its "Before you publish" check (2D block texts, long ones too)
    if (IAS.check && typeof IAS.check.placeholderTexts === "function") { try { return IAS.check.placeholderTexts(); } catch (e) {} }
    var out = [];
    /* global articleStructure */
    var secs = safe(function () { return articleStructure.sections || []; }, []);
    var tmp = document.createElement("div");
    function scan(html) {
      if (!html) return;
      tmp.innerHTML = String(html);
      var m = (tmp.textContent || "").match(/\[[^\[\]<>\n]{1,80}\]/g);
      if (m) out.push.apply(out, m);
    }
    out.firstSection = -1;
    secs.forEach(function (s, i) {
      if (!s) return;
      var n0 = out.length;
      scan(s.title);
      scan(s.name);
      scan(s.content);
      (s.textSlides || []).forEach(function (t) { scan(t && t.text); });
      if (out.firstSection < 0 && out.length > n0) out.firstSection = i;
    });
    return out;
  }
  function computeStatus() {
    var assets = safe(function () {
      return document.querySelectorAll(
        "a-scene [gaussian-splatting], a-scene [gltf-model], a-scene a-image",
      ).length;
    }, 0);
    /* global annotationsList, hotspotsList, videosList, audiosList, cameraWaypoints, articleStructure */
    var annotations = safe(function () { return annotationsList.length; }, 0);
    var hotspots = safe(function () { return hotspotsList.length; }, 0);
    var recordings = safe(function () {
      return document.querySelector("[camera-movement-recorder]").components[
        "camera-movement-recorder"
      ].allRecordings.length;
    }, 0);
    var waypoints = safe(function () { return cameraWaypoints.length; }, 0);
    var sections = safe(function () { return articleStructure.sections.length; }, 0);
    var videos = safe(function () { return videosList.length; }, 0);
    var audios = safe(function () { return audiosList.length; }, 0);
    var slides = safe(function () {
      var n = document.querySelectorAll("#scroll-panel .text-input-row").length;
      var anim = document.querySelector("[scroll-animator]");
      var map = anim && anim.components["scroll-animator"] && anim.components["scroll-animator"].recordingTextSlides;
      if (map) {
        Object.keys(map).forEach(function (k) {
          n += (map[k] && map[k].length) || 0;
        });
      }
      return n;
    }, 0);

    var s = {};
    s.scene = assets > 0 ? "done" : annotations + hotspots > 0 ? "partial" : "empty";
    s.camera = recordings > 0 ? "done" : waypoints > 0 ? "partial" : "empty";
    var placeholders = sections > 0 ? safe(function () { return placeholderList().length; }, 0) : 0;
    s.story = sections > 0 ? (placeholders ? "partial" : "done") : slides + videos + audios > 0 ? "partial" : "empty";
    s.publish = published ? "done" : sections > 0 ? "partial" : "empty";
    return s;
  }

  /* ── The article, read the way a reporter thinks about it ───────────
     One place computes what the top steps and the "Your first article" checklist
     (ias-first-article.js) show, so both always agree.
     IAS.nav.article() → {
       title:   { state "done"|"partial"|"empty", headline, exists, picture (src|null), why }
       write:   { state, count (sections besides the title card), toReplace, empty }
       visuals: { state "done"|"partial"|"empty", count, toReplace }   (optional step)
       check:   { state, placeholders, missingAlt, emptySections, byline (false = missing), from "IAS.check"|"studio" }
       publish: { state }, has3D, sections }
     "partial" = "to replace": template text or pictures that are still the template's. */
  function plainOf(html) {
    if (!html) return "";
    var t = document.createElement("template");
    t.innerHTML = String(html);
    return (t.content.textContent || "").replace(/\s+/g, " ").trim();
  }
  var BRACKET = /\[[^\[\]<>\n]{1,80}\]/;
  // words in a section (title, text, 3D captions, block texts), never picture addresses
  function sectionWords(s) {
    if (!s) return "";
    var out = [s.title || "", s.name || "", plainOf(s.content)];
    (s.textSlides || []).forEach(function (t) { if (t && t.text) out.push(plainOf(t.text)); });
    (function walk(v, k, d) {
      if (v == null || d > 8) return;
      if (typeof v === "string") {
        if (/^(src|href|url|svg|poster|image|img|bg|background|color|colour|font|type|block|style|anim|layout|id|mode)$/i.test(k || "")) return;
        if (/^(data:|blob:|https?:|uploads\/|templates\/|#[0-9a-f]{3,8}$)/i.test(v)) return;
        out.push(plainOf(v));
      } else if (Array.isArray(v)) v.forEach(function (x) { walk(x, k, d + 1); });
      else if (typeof v === "object") Object.keys(v).forEach(function (kk) { walk(v[kk], kk, d + 1); });
    })(s.data, "data", 0);
    return out.join(" ").replace(/\s+/g, " ").trim();
  }
  // fingerprint of a section's words (templates stamp it: section.iasTplText)
  function wordsPrint(s) {
    var t = sectionWords(s), x = 5381;
    for (var i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0;
    return (x >>> 0).toString(36) + "." + t.length.toString(36);
  }
  function fromTemplate(s) { return !!(s && s.iasTplText && s.iasTplText === wordsPrint(s)); }
  function picPlaceholder(s, src) {
    try { return !!(src && IAS.pictures2d && IAS.pictures2d.isPlaceholder(s, src)); } catch (e) { return false; }
  }
  function countOf(v) { return Array.isArray(v) ? v.length : +v || 0; }
  function sampleCaptioned(x) {
    try {
      if (!(IAS.pictures2d && IAS.pictures2d.isSample && IAS.pictures2d.isSample(x.src))) return false;
      // a place with no caption (sticky split…): its description counts instead
      var alt = typeof x.alt === "function" ? String(x.alt() || "").trim() : "";
      if (!x.cap) return !!alt && !/placeholder|\[[^\]]*\]/i.test(alt);
      var c = typeof x.cap.get === "function" ? x.cap.get() || {} : {};
      var t = String(c.caption || "").trim();
      return !!t && !BRACKET.test(t) && !BRACKET.test(String(c.credit || ""));
    } catch (e) { return false; }
  }
  function checkSummary(secs) {
    if (IAS.check && typeof IAS.check.summary === "function") {
      try {
        var c = IAS.check.summary() || {};
        // ready = nothing at all left in "Before you publish" (must + worth: placeholder pictures, date, layout…)
        // mustLeft: the "fix before publishing" items only; "worth a look" items never hold back the ✓ (A1)
        var mustN = 0;
        if (Array.isArray(c.must)) c.must.forEach(function (x) { mustN += x && +x.count > 0 ? +x.count : 1; });
        else mustN = countOf(c.must);
        return { placeholders: countOf(c.placeholders), missingAlt: countOf(c.missingAlt), emptySections: countOf(c.emptySections), byline: c.byline != null ? c.byline : c.bylineMissing === true ? false : undefined, ready: typeof c.ready === "boolean" ? c.ready : undefined, left: countOf(c.must) + countOf(c.worth), mustLeft: c.must != null ? mustN : undefined, from: "IAS.check" };
      } catch (e) {}
    }
    var ph = 0;
    secs.forEach(function (s) { var m = sectionWords(s).match(/\[[^\[\]<>\n]{1,80}\]/g); if (m) ph += m.length; });
    var alt = 0;
    try { if (IAS.pictures2d && IAS.pictures2d.slots) IAS.pictures2d.slots().forEach(function (x) { if (x.src && !String(x.alt() || "").trim()) alt++; }); } catch (e) {}
    var empty = 0;
    secs.forEach(function (s, i) {
      if (!s || s.type !== "article" || s.layout || s.data || (i === 0 && s.iasTitleCard) || s.iasClosing) return;
      if (!plainOf(s.content) && !/<(img|video|iframe|figure)/i.test(String(s.content || ""))) empty++;
    });
    var t = secs[0] && secs[0].iasTitleCard ? titleParts(secs[0]) : null;
    return { placeholders: ph, missingAlt: alt, emptySections: empty, byline: t ? !!t.byline && !BRACKET.test(t.byline) : false, from: "studio" };
  }
  // headline / kicker / dek / byline of the title card (same reading as Publish › Brand and the Ask panel)
  function titleParts(sec) {
    var out = { title: (sec && sec.title) || "", kicker: "", dek: "", byline: "", extra: [] };
    var t = document.createElement("template");
    t.innerHTML = String((sec && sec.content) || "");
    var any = false;
    Array.prototype.forEach.call(t.content.querySelectorAll("p"), function (p) {
      any = true;
      var txt = (p.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt) return;
      var st = p.querySelector("strong"), em = p.querySelector("em");
      if (st && !out.kicker && !out.dek && st.textContent.trim() === txt) out.kicker = txt;
      else if (em && !out.dek) out.dek = txt;
      else if (!out.byline) out.byline = txt;
      else out.extra.push(txt);
    });
    if (!any) { var all = plainOf(sec && sec.content); if (all) out.dek = all; }
    return out;
  }
  function articleState() {
    var secs = safe(function () { return articleStructure.sections || []; }, []);
    var tSec = secs[0] && secs[0].iasTitleCard ? secs[0] : null;
    var r = { sections: secs.length, has3D: secs.some(function (s) { return s && s.type === "3d"; }) };
    // 1 · Title
    var title = { exists: !!tSec, headline: tSec ? String(tSec.title || "").trim() : "", picture: null, state: "empty", why: "" };
    if (tSec) {
      var tp = titleParts(tSec);
      var m = null;
      try { m = IAS.articleDesign && tSec.tc && tSec.tc.mode !== "off" ? IAS.articleDesign.resolveMedia(tSec.tc.media, "title") : null; } catch (e) {}
      if (m && m.type === "image") title.picture = m.src;
      var ownPic = tSec.tc && tSec.tc.media && tSec.tc.media.type === "image" ? tSec.tc.media.src : null;
      if (!title.headline) { title.state = "empty"; title.why = "No headline yet"; }
      else if (BRACKET.test(title.headline) || fromTemplate(tSec)) { title.state = "partial"; title.why = "Headline is still the template's"; }
      else if (BRACKET.test(tp.dek + " " + tp.byline + " " + tp.kicker)) { title.state = "partial"; title.why = "Summary or byline has [placeholders]"; }
      // only a picture the reporter chose counts here (an automatic one is just a preview of the first picture)
      else if (ownPic && picPlaceholder(tSec, ownPic)) { title.state = "partial"; title.why = "The title picture is a placeholder"; }
      // ✓ only when the title is really there: a headline AND the one-line summary (the picture is optional)
      else if (!String(tp.dek || "").trim()) { title.state = "empty"; title.why = "Headline done; add the one-line summary"; }
      else title.state = "done";
      title.dek = tp.dek; title.byline = tp.byline;
    }
    r.title = title;
    // 2 · Write: the TEXT sections only. A chart, map or picture section belongs to Visuals, so
    // adding one never takes the ✓ off Write (it used to: 3 of 5 done fell to 1 after adding a chart).
    var body = secs.filter(function (s, i) { return s && !(i === 0 && s.iasTitleCard); });
    // a section that is only a picture (figure + caption, no paragraph of its own) is a visual, not text
    var picOnly = function (s) {
      var c = String(s.content || "");
      if (!/<img\b/i.test(c)) return false;
      var t = document.createElement("template");
      t.innerHTML = c;
      Array.prototype.forEach.call(t.content.querySelectorAll("figure, figcaption, img, picture"), function (n) { n.remove(); });
      // caption lines under the picture: a paragraph that is all italic (<p><em>Caption. Photo: …</em></p>)
      Array.prototype.forEach.call(t.content.querySelectorAll("p"), function (p) {
        var em = p.querySelector("em, i");
        if (em && (em.textContent || "").trim() === (p.textContent || "").trim()) p.remove();
      });
      return !(t.content.textContent || "").replace(/\s+/g, "").length;
    };
    var isText = function (s) { return s.type === "article" && !s.iasClosing && (!s.layout || s.layout === "standard") && !s.data && !picOnly(s); };
    var texts = body.filter(isText);
    var replace = 0, empty = 0, visWords = 0;
    // J1-3: a picture's [caption] placeholder inside a text section is the picture's to-do (Visuals), so a
    // picture added to a written section never takes the ✓ off Write
    var capFree = function (s) {
      var c = String(s.content || "");
      if (!/<img\b/i.test(c)) return null;
      var t = document.createElement("template");
      t.innerHTML = c;
      var capPh = false;
      Array.prototype.forEach.call(t.content.querySelectorAll("p"), function (p) {
        var em = p.querySelector("em, i"), prev = p.previousElementSibling;
        if (em && (em.textContent || "").trim() === (p.textContent || "").trim() && prev && prev.querySelector && prev.querySelector("img") && BRACKET.test(p.textContent || "")) { p.remove(); capPh = true; }
      });
      return capPh ? sectionWords(Object.assign({}, s, { content: t.innerHTML })) : null;
    };
    body.forEach(function (s) {
      var w = sectionWords(s);
      var tpl = BRACKET.test(w) || fromTemplate(s);
      if (!isText(s)) { if (tpl) visWords++; return; }
      var cf = tpl && !fromTemplate(s) ? capFree(s) : null;
      if (cf != null && !BRACKET.test(cf)) { visWords++; return; }
      if (tpl) replace++;
      else if (!w && !/<img/i.test(String(s.content || ""))) empty++;
    });
    r.write = { count: texts.length, sections: body.length, toReplace: replace, empty: empty, state: !texts.length || empty === texts.length ? "empty" : replace ? "partial" : "done" };
    // 3 · Visuals (optional)
    var vis = 0, visPh = visWords;
    secs.forEach(function (s, i) {
      if (!s) return;
      if (s.type === "3d" || s.type === "hotspot" || s.type === "video" || s.type === "audio") { vis++; return; }
      if (i === 0 && s.iasTitleCard) return; // the title picture belongs to step 1
      var n = (String(s.content || "").match(/<img\b/gi) || []).length;
      if (s.layout && s.layout !== "standard") n = Math.max(n, 1);
      if (s.iasClosing && s.closingMedia && s.closingMedia.type === "image") n++;
      vis += n;
    });
    try {
      if (IAS.pictures2d && IAS.pictures2d.slots) IAS.pictures2d.slots().forEach(function (x) {
        if (x.sec === 0 && x.key === "tc") return;
        if (!(x.src && picPlaceholder(secs[x.sec], x.src))) return;
        // A1: a sample picture the reporter chose and captioned is theirs for the progress line (Check still
        // says "sample picture still in use"); a template picture, or an uncaptioned sample, is still to do
        if (sampleCaptioned(x)) return;
        visPh++;
      });
    } catch (e) {}
    r.visuals = { count: vis, toReplace: visPh, state: !vis ? "empty" : visPh ? "partial" : "done" };
    // 4 · Check
    var c = checkSummary(secs);
    var issues = c.placeholders + c.missingAlt + c.emptySections;
    // nothing to check before there is a section; "to replace" = something left to fix
    // ✓ only after the Check step was actually opened (checkRun), and only while nothing is left
    c.ran = checkRun;
    // ✓ needs BOTH: the check has run (Check step opened) AND nothing is left (the full list, when IAS.check knows it)
    // A1 (journalist panel): "nothing left" = nothing under "Fix before publishing"; the recommendations
    // ("worth a look": layout hints, no date…) never take the ✓ away, so opening the Layout tab can't drop it
    var nothingLeft = c.mustLeft != null ? c.mustLeft === 0 : !issues && c.byline !== false && c.ready !== false && r.write.state === "done";
    c.toFix = c.mustLeft != null ? c.mustLeft : issues + (c.byline === false ? 1 : 0);
    c.state = !body.length ? "empty" : !nothingLeft ? (checkRun || issues || c.byline === false || c.ready === false ? "partial" : "empty") : checkRun ? "done" : "empty";
    r.check = c;
    // 5 · Publish
    r.publish = { state: published ? "done" : "empty" };
    return r;
  }
  function stepStates(a) {
    a = a || articleState();
    var s = computeStatus();
    return { title: a.title.state, write: a.write.state, visuals: a.visuals.state, scene: s.scene, camera: s.camera, check: a.check.state, publish: a.publish.state };
  }
  function mainSteps() { return STEPS.filter(function (x) { return !x.sub; }); }
  // Scene / Camera pills: only for an article with a 3D section, or while one of them is open
  function showSubSteps() {
    var open = openPanelId();
    var st = open ? stageOfPanel(open) : null;
    var a3 = safe(function () { return articleStructure.sections.some(function (s) { return s && s.type === "3d"; }); }, false);
    // article type (Blank › 2D / 3D, ias-first-article.js): 2D never shows them, 3D always does
    var am = safe(function () { return articleStructure.articleMode || ""; }, ""); // eslint-disable-line no-undef
    var on = am === "3d" || (am !== "2d" && (a3 || (st && (st.id === "scene" || st.id === "camera"))));
    var nav = $("ias-stage-nav");
    if (nav) nav.classList.toggle("ias-steps-3d", !!on);
    Array.prototype.forEach.call(document.querySelectorAll("#ias-stage-nav button.ias-step-sub"), function (b) {
      if (b.hidden === !on) return;
      b.hidden = !on;
    });
    // number the visible steps 1…5 (2D) or 1…7 (3D): the same as the "Your article" checklist
    var k = 0;
    Array.prototype.forEach.call(document.querySelectorAll("#ias-stage-nav button[data-step]"), function (b) {
      if (b.hidden) return;
      k++;
      var num = b.querySelector(".ias-stage-num");
      if (num && num.textContent !== String(k)) num.textContent = String(k);
    });
  }

  var lastStatusKey = "";
  // A1: the top bar's highlighted step and the panel's "N · Step" title always name the same step: if
  // anything changed the step without a sync (a late panel switch), sync now
  var healing = false, healedAt = 0;
  function healStep() {
    if (healing) return;
    var open = openPanelId(), stage = open ? stageOfPanel(open) : null;
    var cur = stage ? currentStep(stage.id, open) : null;
    var lit = document.querySelector("#ias-stage-nav button[data-step][aria-current=step]");
    var litId = lit ? lit.dataset.step : null;
    var title = $("ias-subnav-title"), cs = stepById(cur);
    var want = cs ? (cs.label || "") : "";
    if (litId === cur && (!title || !want || (title.textContent || "").indexOf(want) >= 0)) return;
    var now = Date.now();
    if (now - healedAt < 1500) return; // never a loop
    healedAt = now;
    healing = true;
    try { sync(); } finally { healing = false; }
  }
  function refreshStatus() {
    try { healStep(); } catch (e) {}
    showSubSteps(); // first: the step numbers below depend on which steps are visible
    var s = computeStatus();
    var steps = null;
    try { steps = stepStates(); } catch (e) { steps = null; }
    var vis = Array.prototype.map.call(document.querySelectorAll("#ias-stage-nav button.ias-step-sub"), function (b) { return b.hidden ? 0 : 1; }).join("");
    var key = JSON.stringify(s) + JSON.stringify(steps) + vis;
    if (key !== lastStatusKey) {
      lastStatusKey = key;
      if (steps && document.querySelector("#ias-stage-nav button[data-step]")) {
        var n = 0;
        STEPS.forEach(function (st) {
          var b = document.querySelector('#ias-stage-nav button[data-step="' + st.id + '"]');
          if (!b) return;
          if (!b.hidden) n++;
          var v = steps[st.id];
          var dot = b.querySelector(".ias-stage-status");
          var lbl = st.id === "visuals" && v === "empty" ? "optional" : STEP_STATE_LABEL[v === "partial" ? "partial" : v === "done" ? "done" : "empty"];
          if (dot) dot.setAttribute("data-state", v);
          b.setAttribute("aria-label", "Step " + n + ": " + (st.id === "scene" ? "3D scene" : st.id === "camera" ? "Camera path" : st.label) + " (" + lbl + ")");
        });
      } else {
        STAGES.forEach(function (st, i) {
          var b = document.querySelector('#ias-stage-nav button[data-stage="' + st.id + '"]');
          if (!b) return;
          var dot = b.querySelector(".ias-stage-status");
          if (dot) dot.setAttribute("data-state", s[st.id]);
          b.setAttribute(
            "aria-label",
            "Step " + (i + 1) + ": " + st.label + " (" + STATE_LABEL[s[st.id]] + ")",
          );
        });
      }
      try { document.dispatchEvent(new CustomEvent("ias:article-state")); } catch (e) {}
    }
    showSubSteps();
    return s;
  }

  /* ── Canvas follows the stage cell (scene is embedded in the grid) ── */
  var resizeQueued = false;
  function scheduleResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    var done = false;
    var run = function () {
      if (done) return;
      done = true;
      resizeQueued = false;
      var scene = document.querySelector("a-scene");
      if (scene && scene.hasLoaded && typeof scene.resize === "function") {
        try { scene.resize(); } catch (e) {}
      }
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
    };
    // rAF normally; the timeout covers throttled/background windows, where
    // rAF can be delayed for seconds and the canvas stayed stretched.
    requestAnimationFrame(run);
    setTimeout(run, 120);
  }
  function watchStageSize() {
    var scene = document.querySelector("a-scene");
    if (!scene || typeof ResizeObserver !== "function") return;
    var lastW = 0, lastH = 0;
    new ResizeObserver(function (entries) {
      var r = entries[0] && entries[0].contentRect;
      if (!r) return;
      var w = Math.round(r.width), h = Math.round(r.height);
      if (w === lastW && h === lastH) return;
      lastW = w; lastH = h;
      scheduleResize();
    }).observe(scene);
  }

  /* ── Viewport toolbar: aria-pressed state ───────────────────────── */
  function initToolbar() {
    var grid = $("gridToggle");
    if (grid && typeof MutationObserver === "function") {
      var syncGrid = function () {
        var v = grid.classList.contains("active") ? "true" : "false";
        if (grid.getAttribute("aria-pressed") !== v) grid.setAttribute("aria-pressed", v);
      };
      syncGrid();
      // Only watch "class": ias-shortcuts.js owns the title (adds the "(G)" hint).
      // Touching title here made the two observers rewrite it forever and froze the page.
      new MutationObserver(syncGrid).observe(grid, { attributes: true, attributeFilter: ["class"] });
    }
    function exclusive(ids) {
      ids.forEach(function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener("click", function () {
          ids.forEach(function (other) {
            var o = $(other);
            if (o) o.setAttribute("aria-pressed", other === id ? "true" : "false");
          });
        });
      });
    }
    exclusive(["translateIcon", "rotateIcon", "scaleIcon"]);
    exclusive(["wasd", "fly"]);
  }

  /* ── Danger / ghost classes, label wiring (handlers untouched) ──── */
  var uid = 0;
  function isOwnedElsewhere(el) {
    return !!el.closest("#effects-panel, #ias-topbar, #ias-subnav, .controls-container, #ias-timeline-dock");
  }
  function classifyButtons(root) {
    var btns = root.querySelectorAll ? root.querySelectorAll("button") : [];
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (b.dataset.iasVariant || isOwnedElsewhere(b)) continue;
      var txt = (b.textContent || "").trim();
      var id = b.id || "";
      var variant = "";
      if (
        (txt.length < 40 && /\b(delete|remove)\b/i.test(txt)) ||
        /(^|[-_])(delete|remove)([-_]|$)/i.test(id) ||
        b.classList.contains("delete-slide-button")
      ) {
        variant = "danger";
      } else if (
        b.classList.contains("btn-cancel") ||
        (txt.length < 30 && /^(clear|cancel|close)\b/i.test(txt))
      ) {
        variant = "ghost";
      }
      b.dataset.iasVariant = variant || "none";
      if (variant) b.classList.add("ias-btn-" + variant);
    }
  }
  function findControl(label) {
    var n = label.nextElementSibling;
    if (n && n.matches("input:not([type=hidden]), select, textarea")) return n;
    var p = label.parentElement;
    if (p && p.classList.contains("slider-header")) {
      var s = p.nextElementSibling;
      if (s && s.matches("input:not([type=hidden]), select, textarea")) return s;
    }
    return null;
  }
  function linkLabels(root) {
    var labels = root.querySelectorAll ? root.querySelectorAll("label:not([for])") : [];
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i];
      if (l.classList.contains("slideTitle") || isOwnedElsewhere(l)) continue;
      if (l.querySelector("input, select, textarea")) continue;
      var c = findControl(l);
      if (!c) continue;
      if (!c.id) c.id = "ias-field-" + ++uid;
      l.htmlFor = c.id;
    }
  }
  function enhance(root) {
    classifyButtons(root);
    linkLabels(root);
  }
  function watchDom() {
    if (typeof MutationObserver !== "function") return;
    var queue = [];
    var pending = false;
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (n.nodeType !== 1) continue;
          if (n.closest && n.closest("a-scene, .text-overlay, .hotspot-tooltip")) continue;
          if (n.matches && n.matches("button, label") && n.parentElement) n = n.parentElement;
          queue.push(n);
        }
      }
      if (!queue.length || pending) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        var q = queue;
        queue = [];
        for (var k = 0; k < q.length; k++) if (q[k].isConnected) enhance(q[k]);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ── Brand logo: use ComfyUI art if present, else SVG wordmark ──── */
  function tryLogo() {
    var brand = $("ias-brand");
    if (!brand) return;
    // The chosen logo (concept 4, isometric drop cap) is inline SVG in index.html;
    // only swap in a raster logo if the brand opts in with data-raster-logo.
    if (!brand.hasAttribute("data-raster-logo")) return;
    var img = new Image();
    img.onload = function () {
      var svg = brand.querySelector("svg");
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      if (svg) brand.replaceChild(img, svg);
      else brand.insertBefore(img, brand.firstChild);
    };
    img.onerror = function () {};
    img.src = "ui-assets/logo.png";
  }

  /* ── Small-screen notice ────────────────────────────────────────── */
  function initNotice() {
    var notice = $("ias-small-screen-notice");
    if (!notice) return;
    // shown once, then remembered in this browser (it took a whole row on every phone visit)
    var dismissed = false;
    try { dismissed = localStorage.getItem("ias-small-screen-ok") === "1" || sessionStorage.getItem("ias-small-screen-ok") === "1"; } catch (e) {}
    notice.hidden = dismissed;
    var btn = $("ias-small-screen-dismiss");
    if (btn) {
      btn.addEventListener("click", function () {
        notice.hidden = true;
        try { localStorage.setItem("ias-small-screen-ok", "1"); } catch (e) {}
      });
    }
  }

  /* ── Stage nav + keyboard ───────────────────────────────────────── */
  // The four stage buttons of index.html become the reporter's steps (same element ids/classes,
  // data-stage = the stage each step opens, data-step = the step).
  function buildSteps(nav) {
    if (nav.querySelector("button[data-step]")) return;
    nav.setAttribute("aria-label", "Steps of your article");
    nav.textContent = "";
    var n = 0;
    STEPS.forEach(function (st) {
      var b = document.createElement("button");
      b.type = "button";
      b.dataset.stage = st.stage;
      b.dataset.step = st.id;
      b.setAttribute("aria-controls", "ias-subnav");
      b.title = st.tip;
      // Scene / Camera: shown (and numbered) only in a 3D article; showSubSteps() renumbers
      if (st.sub) { b.className = "ias-step-sub"; b.hidden = true; }
      n++;
      b.innerHTML =
        '<span class="ias-stage-num">' + n + "</span>" +
        '<span class="ias-stage-label">' + st.label + '</span><span class="ias-stage-status" aria-hidden="true"></span>';
      nav.appendChild(b);
    });
  }
  function initStageNav() {
    var nav = $("ias-stage-nav");
    if (!nav) return;
    buildSteps(nav);
    nav.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-stage]");
      if (!b) return;
      var st = b.dataset.stage;
      var open = openPanelId();
      var cur = open ? stageOfPanel(open) : null;
      var step = b.dataset.step;
      if (step) {
        // a second click on the current step closes the panel (as before); Check and the
        // Story steps re-run (Title focuses the headline, Visuals opens the Add menu)
        if (cur && cur.id === st && currentStep(cur.id, open) === step && step !== "check" && step !== "visuals" && step !== "title") close();
        else goStep(step);
        return;
      }
      if (cur && cur.id === st) close();
      else go(st);
    });
    var sub = $("ias-subnav");
    if (sub) {
      sub.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
        var tabs = Array.prototype.slice.call(sub.querySelectorAll('[role="tab"]'));
        var i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        var n =
          e.key === "Home" ? 0 :
          e.key === "End" ? tabs.length - 1 :
          (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        tabs[n].click();
      });
    }
    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#export-article-modal .btn-save, #save-scene-modal .btn-save")) {
        published = true;
        setTimeout(refreshStatus, 0);
      }
    });
  }

  IAS.nav = {
    stages: STAGES,
    go: go,
    close: close,
    current: function () {
      var open = openPanelId();
      var st = open ? stageOfPanel(open) : null;
      return { stage: st ? st.id : null, panelId: open };
    },
    refreshStatus: refreshStatus,
    /** Reporter steps (Title, Write, Visuals, Scene, Camera, Check, Publish) and their states. */
    steps: STEPS,
    goStep: goStep,
    step: function () { var c = this.current(); return currentStep(c.stage, c.panelId); },
    stepStates: function () { return stepStates(); },
    /** What the article has, step by step (see articleState above). */
    article: function () { return articleState(); },
    /** Words fingerprint of a section (templates stamp it as section.iasTplText). */
    wordsPrint: wordsPrint,
    titleParts: titleParts,
    /** [Bracketed] placeholders left in the article (strings, in reading order). */
    placeholders: function () { return placeholderList(); },
    markPublished: function () {
      published = true;
      return refreshStatus();
    },
    /** A new article: the Check ✓ waits for a new check (ias-first-article.js landed()). */
    resetCheck: function () { checkRun = false; published = false; return refreshStatus(); },
    /** The Check step's list was shown somewhere else (Publish dialog): it counts as run. */
    markChecked: function () { checkRun = true; return refreshStatus(); },
    /** Redraw the Check step's list (ias-check-panel) after a fix. */
    refreshCheck: function () { if (openPanelId() === "ias-check-panel") renderCheckPanel(); },
  };

  /* ── Text overlays belong to the stage, not the window ────────────
     The slide overlay is position:fixed with inline left/top 50%, so it
     centred on the whole window and spilled over panels and the preview.
     A transformed wrapper that tracks the stage rect becomes the containing
     block for those fixed children, so the existing positioning code works
     unchanged, just relative to the 3D stage. */
  function initStageOverlay() {
    var scene = document.querySelector("a-scene");
    if (!scene) return;
    var layer = document.createElement("div");
    layer.id = "ias-stage-overlay";
    layer.style.cssText = "position:fixed;transform:translateZ(0);overflow:hidden;pointer-events:none;z-index:5;";
    document.body.appendChild(layer);
    function place() {
      var r = scene.getBoundingClientRect();
      layer.style.left = r.left + "px"; layer.style.top = r.top + "px";
      layer.style.width = r.width + "px"; layer.style.height = r.height + "px";
    }
    function adopt(n) {
      if (n && n.nodeType === 1 && n.parentElement === document.body && n.classList.contains("text-overlay")) {
        // Captions are display-only in the editor: let clicks pass through to
        // the 3D stage so objects under a (docked) caption stay selectable.
        n.style.pointerEvents = "none";
        layer.appendChild(n);
      }
    }
    Array.prototype.forEach.call(document.querySelectorAll("body > .text-overlay"), adopt);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, adopt); });
    }).observe(document.body, { childList: true });
    place();
    if (typeof ResizeObserver === "function") new ResizeObserver(place).observe(scene);
    window.addEventListener("resize", place);
    document.addEventListener("ias:navchange", function () { requestAnimationFrame(place); });
    setInterval(place, 1000); // cheap safety net for layout changes without events
  }

  /* ── Phone: one top-bar row. Invite, Ask, Help (and the rest of #ias-topbar-actions) move into a
     "More" menu (⋯) below 700 px; on a wide screen the button is hidden and nothing changes. ── */
  function initTopbarMore() {
    var bar = $("ias-topbar"), acts = $("ias-topbar-actions");
    if (!bar || !acts || $("ias-topbar-more")) return;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "ias-topbar-more";
    b.className = "ias-topbar-more";
    b.setAttribute("aria-haspopup", "true");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-controls", "ias-topbar-actions");
    b.setAttribute("aria-label", "More: Publish, Ask, Help, Invite a colleague");
    b.title = "More: Publish, Ask, Help, Invite a colleague";
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg><span class="ias-topbar-more-txt">More</span>';
    bar.insertBefore(b, acts);
    function setOpen(on) {
      bar.classList.toggle("ias-topbar-more-open", on);
      b.setAttribute("aria-expanded", on ? "true" : "false");
    }
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      setOpen(!bar.classList.contains("ias-topbar-more-open"));
      if (bar.classList.contains("ias-topbar-more-open")) {
        var f = acts.querySelector("button:not([hidden])");
        if (f) try { f.focus(); } catch (er) {}
      }
    });
    // a choice in the menu, a click elsewhere or Esc closes it
    acts.addEventListener("click", function (e) { if (e.target.closest("button")) setTimeout(function () { setOpen(false); }, 0); });
    document.addEventListener("mousedown", function (e) { if (bar.classList.contains("ias-topbar-more-open") && !acts.contains(e.target) && e.target !== b && !b.contains(e.target)) setOpen(false); }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && bar.classList.contains("ias-topbar-more-open")) { setOpen(false); b.focus(); } });
    // icon-only buttons get a name everyone can read (screen readers and the tooltip)
    var name = function () {
      Array.prototype.forEach.call(bar.querySelectorAll("button"), function (x) {
        var al = x.getAttribute("aria-label");
        if (al) { if (!x.title) x.title = al; return; }
        // visible text of 1–2 characters ("✨", "?", "↶"): give it a real name
        var vis = (x.innerText || "").replace(/\s+/g, " ").trim();
        if (vis.length > 2) return;
        var t = x.title || x.getAttribute("data-tip") || (x.textContent || "").replace(/[^A-Za-z ]+/g, " ").replace(/\s+/g, " ").trim();
        if (t) { x.setAttribute("aria-label", t); if (!x.title) x.title = t; }
      });
    };
    name();
    setTimeout(name, 1500);
    setTimeout(name, 4000);
    var nt = 0;
    window.addEventListener("resize", function () { clearTimeout(nt); nt = setTimeout(name, 300); });
  }

  /* ── Simplify 2026-12: the top bar always fits. When it would overflow (a 3D article, a 1024 px
     window, a long save status) it gets .ias-topbar-tight: Invite, Ask and Help show their icon
     only (ias-simple-a1.css); their names stay in the tooltip and aria-label. ── */
  function initTopbarFit() {
    var bar = $("ias-topbar");
    if (!bar) return;
    var queued = false;
    function fit() {
      queued = false;
      if (window.innerWidth < 700) { bar.classList.remove("ias-topbar-tight"); return; } // phone: the ⋯ More menu
      bar.classList.remove("ias-topbar-tight");
      var over = bar.scrollWidth > bar.clientWidth + 1;
      var acts = $("ias-topbar-actions");
      if (!over && acts) { var r = acts.getBoundingClientRect(); over = r.right > bar.getBoundingClientRect().right - 4; }
      var nm = bar.querySelector(".ias-proj-name");
      if (!over && nm && nm.scrollWidth > nm.clientWidth + 1 && nm.clientWidth < 120) over = true;
      if (over) bar.classList.add("ias-topbar-tight");
    }
    function queue() { if (!queued) { queued = true; setTimeout(fit, 30); } }
    window.addEventListener("resize", queue);
    document.addEventListener("ias:navchange", queue);
    document.addEventListener("ias:columns", queue);
    if (typeof ResizeObserver === "function") {
      var ro = new ResizeObserver(queue);
      ["ias-stage-nav", "ias-topbar-status", "ias-topbar-actions", "ias-project"].forEach(function (id) { var n = $(id); if (n) ro.observe(n); });
      setTimeout(function () { var n = $("ias-project"); if (n) ro.observe(n); }, 1500);
    }
    // the save status and the collaboration buttons change their words without changing the slot size
    if (typeof MutationObserver === "function") {
      ["ias-topbar-status", "ias-topbar-actions"].forEach(function (id) {
        var n = $(id);
        if (n) new MutationObserver(queue).observe(n, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class"] });
      });
    }
    setInterval(queue, 3000);
    queue();
  }

  function init() {
    initStageOverlay();
    initStageNav();
    initToolbar();
    initNotice();
    initTopbarMore();
    initTopbarFit();
    tryLogo();
    enhance(document.body);
    watchDom();
    watchStageSize();
    sync();
    setInterval(refreshStatus, 2500);
    var scene = document.querySelector("a-scene");
    if (scene && !scene.hasLoaded) scene.addEventListener("loaded", scheduleResize);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-progress.js ===== */
try {
/* Interactive Article Studio - shared progress stack (plain JS).
 *
 *   const p = IAS.progress.start({ id, label, total, cancellable, onCancel });
 *   p.update(loaded, total);   // bytes; total missing/0 -> indeterminate bar
 *   p.done();                  // success, item fades out
 *   p.fail(msg);               // error, item stays until dismissed (or 8s)
 *
 * Calls after done/fail/cancel are ignored, so callers may call freely.
 * Also hooks A-Frame's gltf-model component so every GLB/GLTF load shows an
 * (indeterminate) progress item that ends on model-loaded / model-error.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.progress && IAS.progress.__iasProgress) return;

  var CSS =
    ".ias-pg-stack{position:fixed;right:16px;bottom:16px;z-index:10050;display:flex;flex-direction:column;gap:8px;width:300px;max-width:calc(100vw - 32px);pointer-events:none;font-family:var(--font-ui,'Inter Tight',system-ui,sans-serif)}" +
    "body.ias-tl-open .ias-pg-stack{bottom:calc(var(--ias-tl-h,220px) + 16px)}" +
    ".ias-pg{pointer-events:auto;background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);border:1px solid var(--rule,#D9D1C3);border-radius:6px;padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,0,.28);font-size:12px;line-height:1.35;transition:opacity .25s ease}" +
    ".ias-pg.is-out{opacity:0}" +
    ".ias-pg-top{display:flex;align-items:center;gap:8px}" +
    ".ias-pg-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}" +
    ".ias-pg-pct{font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-variant-numeric:tabular-nums}" +
    ".ias-pg-x{background:none;border:1px solid var(--rule,#D9D1C3);color:inherit;border-radius:4px;font:inherit;font-size:11px;padding:1px 7px;cursor:pointer}" +
    ".ias-pg-x:hover,.ias-pg-x:focus-visible{border-color:var(--accent,#D6452F);color:var(--accent,#D6452F);outline:none}" +
    ".ias-pg-bar{position:relative;height:4px;margin-top:8px;background:var(--rule,#D9D1C3);border-radius:2px;overflow:hidden}" +
    ".ias-pg-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:var(--accent-2,#2E8C99);transition:width .15s linear}" +
    ".ias-pg.is-indet .ias-pg-fill{width:35%;animation:ias-pg-slide 1.1s ease-in-out infinite}" +
    ".ias-pg.is-error .ias-pg-fill{background:var(--accent,#D6452F);width:100%;animation:none}" +
    ".ias-pg.is-done .ias-pg-fill{width:100%;animation:none}" +
    ".ias-pg-meta{margin-top:5px;color:var(--text-muted,#6F675B);font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-size:11px;min-height:1em}" +
    ".ias-pg.is-error .ias-pg-meta{color:var(--accent,#D6452F);font-family:inherit}" +
    "@keyframes ias-pg-slide{0%{left:-35%}100%{left:100%}}" +
    "@media (prefers-reduced-motion:reduce){.ias-pg.is-indet .ias-pg-fill{animation:none;width:100%;opacity:.5}}";

  var stack = null;
  var items = {};
  var seq = 0;

  function ensureStack() {
    if (stack && document.body.contains(stack)) return stack;
    if (!document.getElementById("ias-pg-style")) {
      var st = document.createElement("style");
      st.id = "ias-pg-style";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    stack = document.createElement("div");
    stack.className = "ias-pg-stack";
    stack.setAttribute("role", "region");
    stack.setAttribute("aria-label", "Background tasks");
    document.body.appendChild(stack);
    return stack;
  }

  function mb(n) {
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
  }

  function noop() {}
  var NOOP_HANDLE = { update: noop, done: noop, fail: noop, cancel: noop };

  function start(opts) {
    opts = opts || {};
    if (!document.body) return NOOP_HANDLE;
    var id = String(opts.id || "task-" + ++seq);
    if (items[id]) items[id]._remove(); // restart replaces an old entry
    ensureStack();

    var el = document.createElement("div");
    el.className = "ias-pg is-indet";
    var labelId = "ias-pg-l-" + ++seq;
    el.innerHTML =
      '<div class="ias-pg-top"><span class="ias-pg-label"></span>' +
      '<span class="ias-pg-pct" aria-hidden="true"></span></div>' +
      '<div class="ias-pg-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="ias-pg-fill"></div></div>' +
      '<div class="ias-pg-meta" aria-live="polite"></div>';
    var labelEl = el.querySelector(".ias-pg-label");
    var pctEl = el.querySelector(".ias-pg-pct");
    var bar = el.querySelector(".ias-pg-bar");
    var fill = el.querySelector(".ias-pg-fill");
    var meta = el.querySelector(".ias-pg-meta");
    labelEl.id = labelId;
    labelEl.textContent = opts.label || "Working...";
    labelEl.title = opts.label || "";
    bar.setAttribute("aria-labelledby", labelId);
    bar.setAttribute("aria-busy", "true");

    var finished = false;
    var total = opts.total > 0 ? opts.total : 0;
    var lastPaint = 0;

    var btn = null;
    if (opts.cancellable) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ias-pg-x";
      btn.textContent = "Cancel";
      btn.setAttribute("aria-label", "Cancel " + (opts.label || "task"));
      btn.addEventListener("click", function () {
        if (finished) return;
        finished = true;
        try {
          if (typeof opts.onCancel === "function") opts.onCancel();
        } catch (e) {
          console.warn("[IAS.progress] onCancel failed", e);
        }
        meta.textContent = "Cancelled";
        fadeOut(600);
      });
      el.querySelector(".ias-pg-top").appendChild(btn);
    }

    stack.appendChild(el);

    function remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (items[id] === handle) delete items[id];
    }
    function fadeOut(delay) {
      setTimeout(function () {
        el.classList.add("is-out");
        setTimeout(remove, 260);
      }, delay);
    }

    var handle = {
      id: id,
      update: function (loaded, t) {
        if (finished) return;
        if (t > 0) total = t;
        var now = performance.now();
        if (now - lastPaint < 60 && !(total && loaded >= total)) return; // throttle DOM writes
        lastPaint = now;
        loaded = Math.max(0, +loaded || 0);
        if (total > 0) {
          var pct = Math.max(0, Math.min(100, Math.round((loaded / total) * 100)));
          el.classList.remove("is-indet");
          fill.style.width = pct + "%";
          pctEl.textContent = pct + "%";
          bar.setAttribute("aria-valuenow", String(pct));
          bar.setAttribute("aria-valuetext", pct + " percent");
          meta.textContent = mb(loaded) + " / " + mb(total) + " MB";
        } else {
          el.classList.add("is-indet");
          bar.removeAttribute("aria-valuenow");
          pctEl.textContent = "";
          meta.textContent = loaded ? mb(loaded) + " MB" : "";
        }
      },
      done: function () {
        if (finished) return;
        finished = true;
        el.classList.remove("is-indet");
        el.classList.add("is-done");
        bar.setAttribute("aria-valuenow", "100");
        bar.removeAttribute("aria-busy");
        pctEl.textContent = "100%";
        if (btn) btn.remove();
        fadeOut(700);
      },
      fail: function (msg) {
        if (finished) return;
        finished = true;
        el.classList.remove("is-indet");
        el.classList.add("is-error");
        bar.removeAttribute("aria-busy");
        bar.removeAttribute("aria-valuenow");
        pctEl.textContent = "";
        meta.setAttribute("role", "alert");
        meta.textContent = msg || "Failed";
        if (btn) {
          btn.textContent = "Dismiss";
          btn.setAttribute("aria-label", "Dismiss error");
          btn.onclick = remove;
        } else {
          var d = document.createElement("button");
          d.type = "button";
          d.className = "ias-pg-x";
          d.textContent = "Dismiss";
          d.onclick = remove;
          el.querySelector(".ias-pg-top").appendChild(d);
        }
        setTimeout(function () {
          if (el.parentNode) fadeOut(0);
        }, 8000);
      },
      _remove: remove,
    };
    items[id] = handle;
    handle.update(0, total);
    return handle;
  }

  IAS.progress = {
    __iasProgress: true,
    start: start,
    get: function (id) {
      return items[id] || null;
    },
  };

  // ── GLB / GLTF loads: wrap A-Frame's gltf-model so every load is tracked ──
  // A-Frame's loader passes no onProgress callback, so these are indeterminate.
  function hookGltf() {
    var def = window.AFRAME && AFRAME.components && AFRAME.components["gltf-model"];
    var C = def && def.Component;
    if (!C || C.prototype.__iasHooked) return;
    var origUpdate = C.prototype.update;
    C.prototype.__iasHooked = true;
    C.prototype.update = function () {
      try {
        var src = this.data;
        if (src && src !== this.__iasSrc) {
          this.__iasSrc = src;
          trackModel(this.el, String(src));
        }
      } catch (e) {
        /* never break model loading */
      }
      return origUpdate.apply(this, arguments);
    };
  }

  var modelSeq = 0, sceneJob = null;
  function trackModel(el, src) {
    var name = src.replace(/^url\((.*)\)$/, "$1").split(/[?#]/)[0].split("/").pop() || "model";
    if (/^blob:|^data:/.test(src)) name = "uploaded model";
    var token = ++modelSeq;
    el.__iasModelToken = token;
    // plain words for reporters; the file name stays in the error text, where it helps
    // J2-11: ONE "Loading the 3D scene…" for all the models that load together (it said 100% when the first
    // of several models was in, and showed twice); it stays open (no %) until the last one is in
    var job = sceneJob && !sceneJob.over ? sceneJob : (sceneJob = { total: 0, done: 0, over: false, h: start({ id: "gltf-scene", label: "Loading the 3D scene…", cancellable: false }) });
    if (!job.timer) job.timer = setTimeout(function () { if (!job.over) { job.over = true; job.h.done(); } }, 90000); // a model removed while loading never reports back
    job.total++;
    var settled = false;
    function settle() {
      if (settled) return;
      settled = true;
      job.done++;
      // the scene's models start one after another: wait a moment for the next one before saying "done"
      if (job.done >= job.total) setTimeout(function () { if (!job.over && job.done >= job.total) { job.over = true; job.h.done(); } }, 1500);
    }
    function onLoad() {
      cleanup();
      settle();
    }
    function onErr(ev) {
      cleanup();
      var msg = "Could not load a 3D file" + (name && name !== "uploaded model" ? " (" + name + ")" : "") + ". Try the file again, or use a .glb file.";
      if (!settled) { settled = true; job.over = true; job.h.fail(msg); }
    }
    function cleanup() {
      el.removeEventListener("model-loaded", onLoad);
      el.removeEventListener("model-error", onErr);
    }
    el.addEventListener("model-loaded", onLoad);
    el.addEventListener("model-error", onErr);
  }

  hookGltf();
  if (!(window.AFRAME && AFRAME.components && AFRAME.components["gltf-model"])) {
    document.addEventListener("DOMContentLoaded", hookGltf);
  }
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-upload.js ===== */
try {
/* ============================================================
   IAS.upload: keep the files people add.
   Models, splats, images and videos used to live only as blob: URLs, which
   die on reload and break saved projects and exports. Every added file is now
   sent to the server (/api/upload -> public/uploads/) and the scene uses the
   returned /uploads/... URL. If the server can't take it (static hosting,
   offline desktop build, file too large) the old blob: URL is used and the
   user is told the file won't survive a reload.
   ============================================================ */
(function () {
  window.IAS = window.IAS || {};
  var IAS = window.IAS;

  function upload(file, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var fallback = function (why) {
        var url = URL.createObjectURL(file);
        if (IAS.toast) {
          IAS.toast(
            "“" + file.name + "” couldn't be saved to the project folder (" + why + "). It works for now but will be missing after a reload or in exports.",
            { kind: "warning", timeout: 9000 }
          );
        } else {
          console.warn("[IAS.upload] kept " + file.name + " as a blob URL: " + why);
        }
        resolve({ url: url, uploaded: false });
      };
      if (location.protocol === "file:") return fallback("opened as a file, no server");

      var prog = IAS.progress && IAS.progress.start
        ? IAS.progress.start({ id: "upload-" + Date.now() + Math.random(), label: (opts.label || "Saving") + " " + file.name, total: file.size, cancellable: false })
        : null;

      var xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/upload");
      xhr.responseType = "json";
      xhr.upload.onprogress = function (e) {
        if (prog && e.lengthComputable) prog.update(e.loaded, e.total);
      };
      xhr.onload = function () {
        var body = xhr.response || {};
        if (xhr.status >= 200 && xhr.status < 300 && body.url) {
          if (prog) prog.done();
          resolve({ url: body.url, uploaded: true, name: body.filename || file.name });
        } else {
          var why = (body && body.error) || "server answered " + xhr.status;
          if (prog) prog.fail(why);
          fallback(why);
        }
      };
      xhr.onerror = function () {
        if (prog) prog.fail("network error");
        fallback("server not reachable");
      };
      var fd = new FormData();
      fd.append("file", file, file.name);
      xhr.send(fd);
    });
  }

  // Exports are opened from a folder, not from the studio server: make
  // /uploads/... relative so the article works next to a copied uploads/ folder.
  function relativize(html) {
    return String(html).replace(/(["'(\s=]|url\()\/uploads\//g, "$1uploads/");
  }

  // Files under uploads/ that an exported HTML string references.
  function referencedUploads(html) {
    var out = [], seen = {}, re = /uploads\/[A-Za-z0-9._-]+/g, m;
    while ((m = re.exec(String(html)))) if (!seen[m[0]]) { seen[m[0]] = 1; out.push(m[0]); }
    return out;
  }

  // Final pass over an exported page: relative upload paths plus a note listing them.
  // Article Studio favicon, inlined so exported pages stay self-contained.
  var FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#F4EFE6"/><g transform="translate(5 5) scale(0.84375)"><rect x="2" y="2" width="20" height="20" fill="#C99A2E" opacity=".9"/><path d="M16 50 L34 6 L41 6 L59 50 M24.5 34 H50.5" fill="none" stroke="#D6452F" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><g stroke="#D6452F" stroke-width="2.5" stroke-linecap="round"><path d="M24 14 l10 -8"/><path d="M31 14 l10 -8"/><path d="M49 58 l10 -8"/></g><path d="M6 58 L24 14 L31 14 L49 58 M14.5 42 H40.5" fill="none" stroke="#1B1A17" stroke-width="5.5" stroke-linejoin="miter" stroke-linecap="square"/></g></svg>';
  function addFavicon(html) {
    if (/<link[^>]+rel=["'][^"']*icon/i.test(html)) return html;
    var link = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' + encodeURIComponent(FAVICON_SVG) + '">';
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, function (m) { return m + "\n" + link; }) : html;
  }

  function finalize(html) {
    // Reader features hook (ias-reader.js): Listen & scroll, reading settings, reduced motion.
    if (window.IAS_READER_FEATURES && typeof window.IAS_READER_FEATURES.inject === "function") {
      try { html = window.IAS_READER_FEATURES.inject(html); } catch (e) { console.warn("[IAS.uploads] reader features failed", e); }
    }
    // Scroll animation presets hook (ias-animate.js): runtime after the reader's, so it can follow "Reduce motion".
    if (window.IAS_ANIMATE && typeof window.IAS_ANIMATE.inject === "function") {
      try { html = window.IAS_ANIMATE.inject(html); } catch (e) { console.warn("[IAS.uploads] animation runtime failed", e); }
    }
    var out = addFavicon(relativize(html));
    // Publishing hook (ias-publish.js): relative /audio/ paths, optional video fallback.
    if (IAS.publish && typeof IAS.publish.transform === "function") {
      try { out = IAS.publish.transform(out); } catch (e) { console.warn("[IAS.uploads] publish transform failed", e); }
    }
    var files = referencedUploads(out);
    // Narration audio ("Listen & scroll", ias-reader.js) lives in the reader's
    // JSON blob: list it too (uploads/ files once, /audio/ files separately).
    var narr = [];
    try {
      if (window.IAS_READER_FEATURES && typeof window.IAS_READER_FEATURES.narrationFiles === "function" &&
          out.indexOf('id="ias-reader-runtime"') >= 0) {
        window.IAS_READER_FEATURES.narrationFiles().forEach(function (u) {
          u = String(u).replace(/^\//, "");
          if (/^(blob:|data:|https?:)/i.test(u)) return;
          if (/^uploads\//.test(u)) { if (files.indexOf(u) < 0) files.push(u); }
          else if (narr.indexOf(u) < 0) narr.push(u);
        });
      }
    } catch (e) {}
    if (!files.length && !narr.length) return out;
    var note = "<!--\n";
    if (files.length) note += " UPLOADED FILES USED BY THIS ARTICLE:\n Copy these from the studio's public/uploads/ folder into an\n \"uploads\" folder next to this HTML file:\n" +
      files.map(function (f) { return "  - " + f; }).join("\n") + "\n";
    if (narr.length) note += (files.length ? "\n" : "") + " NARRATION AUDIO USED BY THIS ARTICLE (Listen & scroll):\n Copy these from the studio's public/ folder, keeping their paths:\n" +
      narr.map(function (f) { return "  - " + f; }).join("\n") + "\n";
    note += "-->\n";
    var doctype = /^\s*<!DOCTYPE html>[ \t]*\r?\n?/i;
    return doctype.test(out) ? out.replace(doctype, function (m) { return m + note; }) : note + out;
  }

  IAS.upload = upload;
  IAS.uploads = { relativize: relativize, referenced: referencedUploads, finalize: finalize };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-sync.js ===== */
try {
/* Interactive Article Studio - one shared "current moment" for the editor
 * stage, the timeline and the reader preview (plain JS, editor only).
 *
 *   IAS.sync.set(frame, source, opts)  frame = 0-based recorded-frame index
 *                                      (may be fractional while the reader is
 *                                      between two frames). source is one of
 *                                      "editor" | "timeline" | "reader" | other.
 *                                      opts = { rec: recordingIndex, section: "scene-0" }
 *   IAS.sync.on(fn)                    fn(state, source); returns an unsubscribe fn
 *   IAS.sync.state                     { rec, frame, source, section, seq }
 *
 * Frame numbering, everywhere: index i (0-based) is shown to people as frame
 * i + 1. A text slide { frameNumber: N, durationFrames: D } is fully visible
 * on frames N .. N + D (1-based), fading in over the 10 frames before and out
 * over the 10 frames after. The editor overlay, the timeline clips and the
 * exported reader all use this rule.
 *
 * Loop protection: listeners are told the source and skip their own echoes;
 * a set() made while another one is being delivered is dropped (it can only
 * be an echo); while the timeline plays, only the timeline may move the moment.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.sync && IAS.sync.__iasSync) return;

  var listeners = [];
  var state = { rec: -1, frame: 0, source: "", section: null, seq: 0 };
  var delivering = false;

  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }

  function set(frame, source, opts) {
    frame = Number(frame);
    if (!isFinite(frame)) return false;
    if (delivering) return false; // echo of the change being delivered
    source = source || "unknown";
    try {
      if (source !== "timeline" && IAS.timeline && IAS.timeline.playing) return false;
    } catch (e) {}
    var rec = opts && opts.rec != null && opts.rec !== "" ? Number(opts.rec) : null;
    if (rec == null || !isFinite(rec)) {
      var sc = scroller();
      rec = sc ? sc.currentRecordingIndex : state.rec;
    }
    frame = Math.max(0, frame);
    if (rec === state.rec && Math.abs(frame - state.frame) < 1e-4 && source === state.source) return false;
    state.rec = rec;
    state.frame = frame;
    state.source = source;
    state.section = (opts && opts.section) || null;
    state.seq++;
    delivering = true;
    try {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i](state, source);
        } catch (err) {
          console.warn("[IAS.sync] listener failed", err);
        }
      }
    } finally {
      delivering = false;
    }
    return true;
  }

  function on(fn) {
    if (typeof fn !== "function") return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  // ── Editor stage follows every source except itself / the timeline ──
  // (the timeline's seek() already drives the stage camera directly).
  // The stage must look through the camera path to show the moment. Panels
  // for placing objects (scene elements, hotspots, videos) use their own free
  // editing camera with transform gizmos; leave those alone.
  var EDIT_PANELS = ["scene-elements-panel", "hotspots-panel", "videos-panel"];
  function ensurePathCamera(sc) {
    if (!sc || !sc.el) return;
    var cd = sc.el.getAttribute("camera");
    if (!cd || cd.active) return;
    for (var i = 0; i < EDIT_PANELS.length; i++) {
      var p = document.getElementById(EDIT_PANELS[i]);
      if (p && p.style.display === "block") return;
    }
    Array.prototype.forEach.call(document.querySelectorAll("a-scene [camera]"), function (c) {
      if (c !== sc.el) c.setAttribute("camera", "active", false);
    });
    sc.el.setAttribute("camera", "active", true);
    fitCamera(sc.el.sceneEl); // the newly active camera still has its old aspect
  }

  on(function (st, source) {
    var sc = scroller();
    if (!sc) return;
    ensurePathCamera(sc);
    if (source === "editor" || source === "timeline") return;
    if (st.rec >= 0 && st.rec !== sc.currentRecordingIndex) {
      var sel = document.getElementById("recording-select-scroll");
      if (sel && sel.querySelector('option[value="' + st.rec + '"]')) {
        sel.value = String(st.rec);
        sc._iasSyncMuted = true; // switching path must not report frame 0 back
        try {
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        } finally {
          sc._iasSyncMuted = false;
        }
      }
    }
    if (typeof sc.syncToFrame === "function") sc.syncToFrame(st.frame);
  });

  /* ── Stage fit: exact aspect + portrait-safe field of view ─────────
   * A-Frame computes camera.aspect from the size it gives the drawing buffer,
   * which is rounded after the maxCanvasWidth/Height cap, so the picture was
   * stretched by up to a few tenths of a percent. Use the canvas box instead.
   * On a portrait stage, widen the vertical FOV so the horizontal FOV never
   * drops below the authored one (the subject stays in frame). */
  function fitCamera(scene) {
    var cam = scene && scene.camera;
    var c = scene && scene.canvas;
    if (!cam || !c || !cam.isPerspectiveCamera) return;
    var br = c.getBoundingClientRect(); // fractional box: exact aspect
    var w = br.width, h = br.height;
    if (!(w > 0 && h > 0)) return;
    var aspect = w / h;
    var camEl = cam.el;
    var base = 80;
    try {
      var cd = camEl && camEl.getAttribute("camera");
      if (cd && cd.fov) base = +cd.fov;
    } catch (e) {}
    var fov = base;
    if (aspect < 1) {
      var t = Math.tan((base * Math.PI) / 360) / aspect;
      fov = Math.min(120, (Math.atan(t) * 360) / Math.PI);
    }
    if (Math.abs(cam.aspect - aspect) > 1e-6 || Math.abs(cam.fov - fov) > 1e-6) {
      cam.aspect = aspect;
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
  function watchScene() {
    var scene = document.querySelector("a-scene");
    if (!scene) return;
    var fit = function () {
      fitCamera(scene);
    };
    scene.addEventListener("rendererresize", fit);
    scene.addEventListener("camera-set-active", function () {
      setTimeout(fit, 0);
    });
    if (scene.hasLoaded) fit();
    else scene.addEventListener("loaded", fit);
    // Safety net: layout changes that no ResizeObserver/rAF reported (throttled
    // or background windows) would leave the buffer and aspect of the old box.
    setInterval(function () {
      var c = scene.canvas, r = scene.renderer;
      if (!c || !r || !scene.hasLoaded || document.hidden) return;
      var br = c.getBoundingClientRect();
      var w = br.width, h = br.height;
      if (!(w > 0 && h > 0)) return;
      var buf = r.getDrawingBufferSize ? r.getDrawingBufferSize(new THREE.Vector2()) : null;
      var bufAspect = buf && buf.y ? buf.x / buf.y : w / h;
      // buffer of a different shape (rounded to whole pixels: allow 2%) -> real resize
      if (Math.abs(bufAspect / (w / h) - 1) > 0.02) {
        try {
          scene.resize();
        } catch (e) {}
        fit();
      } else if (scene.camera && Math.abs(scene.camera.aspect - w / h) > 0.0005) {
        fit(); // projection only, no buffer reset
      }
    }, 500);
  }

  IAS.sync = {
    __iasSync: true,
    set: set,
    on: on,
    fitCamera: fitCamera,
    get state() {
      return state;
    },
    get frame() {
      return state.frame;
    },
    get rec() {
      return state.rec;
    },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchScene);
  else watchScene();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-timeline.js ===== */
try {
/* Interactive Article Studio - clip timeline (plain JS).
 *
 * Bound data (no copies kept; re-read on every refresh):
 *   paths   : document.querySelector('[camera-movement-recorder]')
 *               .components['camera-movement-recorder'].allRecordings[i]
 *             -> { name, step_1: { position:[[x,y,z]...], rotation:[[x,y,z]...], frameCount, frameRate } }
 *   current : document.querySelector('[scroll-animator]').components['scroll-animator'].currentRecordingIndex
 *             (the path selected in the Text Slides panel, #recording-select-scroll)
 *   slides  : DOM rows `.text-inputs-container .text-input-row` (inputs .frameNumber / .durationFrames,
 *             Quill on .quill-editor-container.quillInstance), mirrored by scroll-animator into
 *             recordingTextSlides[currentRecordingIndex] = [{ text, frameNumber, durationFrames }].
 *             Frames are 1-based like the existing overlay code (currentFrame = currentIndex + 1);
 *             a slide covers frameNumber .. frameNumber + durationFrames.
 *
 * Public: IAS.timeline = { mount, refresh, seek(frame), play, pause, toggle, get frame }
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.timeline && IAS.timeline.__iasTimeline) return;

  var FPS = 60;
  var LS_H = "ias.timeline.height";
  var LS_C = "ias.timeline.collapsed";
  var LS_Z = "ias.timeline.snap";
  var MIN_H = 180; // head + ruler + CAM + two TEXT rows + note; less clipped the lanes
  var HEAD_H = 36;
  var CLIP_ROW = 24;

  var CSS = [
    ".ias-tl{--tl-bg:var(--paper-2,#EAE3D6);--tl-lane:var(--paper,#F4EFE6);--tl-fg:var(--ink,#1B1A17);--tl-rule:var(--rule,#D9D1C3);--tl-muted:var(--text-muted,#6B6358);",
    "position:relative;display:flex;flex-direction:column;height:var(--ias-tl-h,220px);background:var(--tl-bg);color:var(--tl-fg);",
    "font-family:var(--font-ui,'Inter Tight',system-ui,sans-serif);font-size:12px;border-top:1px solid var(--tl-rule);box-sizing:border-box;user-select:none;-webkit-user-select:none}",
    ".ias-tl *{box-sizing:border-box}",
    ".ias-tl.is-collapsed{height:" + HEAD_H + "px}",
    ".ias-tl.is-collapsed .ias-tl-body,.ias-tl.is-collapsed .ias-tl-resize{display:none}",
    ".ias-tl-fallback{position:fixed;left:0;right:0;bottom:0;z-index:9000}",
    ".ias-tl-resize{position:absolute;left:0;right:0;top:-4px;height:8px;cursor:ns-resize;z-index:5}",
    ".ias-tl-resize:focus-visible{outline:2px solid var(--accent-2,#2E8C99)}",
    ".ias-tl-head{display:flex;align-items:center;gap:8px;height:" + HEAD_H + "px;padding:0 10px;border-bottom:1px solid var(--tl-rule);flex:none;white-space:nowrap;overflow-x:auto;overflow-y:hidden}",
    ".ias-tl-btn{background:transparent;color:var(--tl-fg);border:1px solid var(--tl-rule);border-radius:4px;height:24px;min-width:24px;padding:0 8px;font:inherit;cursor:pointer;line-height:22px}",
    ".ias-tl-btn:hover:not(:disabled){border-color:var(--tl-fg)}",
    ".ias-tl-btn:focus-visible,.ias-tl-sel:focus-visible,.ias-tl-clip:focus-visible,.ias-tl input:focus-visible{outline:2px solid var(--accent-2,#2E8C99);outline-offset:1px}",
    ".ias-tl-btn:disabled{opacity:.4;cursor:default}",
    ".ias-tl-btn.is-primary{border-color:var(--accent,#D6452F);color:var(--accent,#D6452F)}",
    ".ias-tl-mono{font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-variant-numeric:tabular-nums}",
    ".ias-tl-sep{width:1px;height:18px;background:var(--tl-rule);flex:none}",
    ".ias-tl-muted{color:var(--tl-muted)}",
    ".ias-tl-sel{background:var(--surface,#FBF8F2);color:var(--tl-fg);border:1px solid var(--tl-rule);border-radius:4px;height:24px;font:inherit;max-width:200px}",
    ".ias-tl-head label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}",
    ".ias-tl-head input[type=range]{width:80px;accent-color:var(--accent-2,#2E8C99)}",
    ".ias-tl-body{position:relative;display:flex;flex:1;min-height:0;padding-bottom:18px}",
    ".ias-tl-labels{flex:none;width:64px;border-right:1px solid var(--tl-rule);background:var(--tl-bg);font-family:var(--font-ui,system-ui,sans-serif);font-size:11.5px;font-weight:600;letter-spacing:0;color:var(--tl-fg)}",
    ".ias-tl-labels div{display:flex;align-items:center;padding-left:10px;border-bottom:1px solid var(--tl-rule)}",
    ".ias-tl-scroll{position:relative;flex:1;overflow:auto;min-width:0;background:var(--tl-lane)}",
    ".ias-tl-content{position:relative;min-height:100%}",
    ".ias-tl-ruler{position:relative;height:22px;border-bottom:1px solid var(--tl-rule);background:var(--tl-bg);cursor:ew-resize}",
    ".ias-tl-tick{position:absolute;top:0;bottom:0;border-left:1px solid var(--tl-rule);padding-left:3px;font-size:10.5px;line-height:20px;color:var(--tl-fg);opacity:.75;pointer-events:none}",
    ".ias-tl-lane{position:relative;border-bottom:1px solid var(--tl-rule);cursor:ew-resize}",
    ".ias-tl-cam{height:26px}",
    ".ias-tl-mark{position:absolute;top:50%;width:9px;height:9px;margin:-5px 0 0 -4.5px;background:var(--ochre,#C99A2E);transform:rotate(45deg);pointer-events:none}",
    ".ias-tl-mark.is-sample{width:6px;height:6px;margin:-3px 0 0 -3px;opacity:.85}",
    ".ias-tl-camline{position:absolute;top:50%;height:1px;background:var(--ochre,#C99A2E);opacity:.6;pointer-events:none}",
    ".ias-tl-clip{position:absolute;height:" + (CLIP_ROW - 4) + "px;background:rgba(46,140,153,.16);border:1px solid var(--accent-2,#2E8C99);border-radius:4px;color:var(--accent-2-ink,#1F6E79);font-weight:600;overflow:hidden;cursor:grab;min-width:6px;touch-action:none}",
    ".ias-tl-clip.is-drag{cursor:grabbing;background:rgba(46,140,153,.32);z-index:3}",
    ".ias-tl-clip.is-active{border-color:var(--ink,#1B1A17);border-width:2px}",
    ".ias-tl-clip span{position:absolute;left:8px;right:8px;top:0;line-height:" + (CLIP_ROW - 6) + "px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;font-size:11px}",
    ".ias-tl-h{position:absolute;top:0;bottom:0;width:6px;cursor:ew-resize}",
    ".ias-tl-h.l{left:0}.ias-tl-h.r{right:0}",
    ".ias-tl-h:hover{background:rgba(46,140,153,.35)}",
    ".ias-tl-ph{position:absolute;top:0;bottom:0;width:0;border-left:2px solid var(--accent,#D6452F);pointer-events:none;z-index:4}",
    ".ias-tl-ph::before{content:'';position:absolute;top:0;left:-5px;border:5px solid transparent;border-top:7px solid var(--accent,#D6452F)}",
    ".ias-tl-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--tl-muted);text-align:center;padding:0 16px;pointer-events:none}",
    ".ias-tl-note{position:absolute;right:8px;bottom:4px;font-size:10px;color:var(--tl-muted);pointer-events:none}",
    // (".ias-tl-head label" set display:inline-flex and won over the plain class: hide by the head too)
    "@media (max-width:700px){.ias-tl-hide-sm,.ias-tl-head .ias-tl-hide-sm{display:none}}",
    // J2-6: on a phone "+ Add stop" comes right after ▾, so it is never cut off at the right edge
    "@media (max-width:700px){.ias-tl-head>*{order:1}.ias-tl-head>:first-child{order:-2}.ias-tl-head>.ias-tl-add{order:-1}}",
    // selection, delete, menu, drag readout, slide thumbnails, slide view markers
    ".ias-tl-clip.is-sel{border:2px solid var(--accent,#D6452F);background:rgba(214,69,47,.12);color:var(--ink,#1B1A17);z-index:2}",
    ".ias-tl-clip.has-th span{left:40px}",
    ".ias-tl-th{position:absolute;left:5px;top:1px;bottom:1px;width:32px;border-radius:2px;background:center/cover no-repeat;pointer-events:none}",
    ".ias-tl-trash{position:absolute;z-index:5;width:22px;height:" + (CLIP_ROW - 4) + "px;padding:0;border:1px solid var(--accent,#D6452F);border-radius:4px;background:var(--surface,#FBF8F2);color:var(--accent,#D6452F);cursor:pointer;display:flex;align-items:center;justify-content:center}",
    ".ias-tl-trash:hover{background:var(--accent,#D6452F);color:#fff}",
    ".ias-tl-trash svg{width:13px;height:13px}",
    ".ias-tl-menu{position:fixed;z-index:100050;min-width:170px;background:var(--surface,#FBF8F2);color:var(--ink,#1B1A17);border:1px solid var(--rule,#D9D1C3);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.22);padding:4px;font:13px var(--font-ui,'Inter Tight',system-ui,sans-serif)}",
    ".ias-tl-menu button{display:flex;justify-content:space-between;gap:16px;width:100%;text-align:left;background:none;border:0;padding:7px 10px;border-radius:5px;font:inherit;color:inherit;cursor:pointer}",
    ".ias-tl-menu button:hover,.ias-tl-menu button:focus-visible{background:var(--paper-2,#EAE3D6);outline:none}",
    ".ias-tl-menu button.is-danger{color:var(--accent,#D6452F)}",
    ".ias-tl-menu kbd{font:11px var(--font-mono,ui-monospace,monospace);color:var(--tl-muted,#6B6358)}",
    ".ias-tl-tip{position:absolute;z-index:6;transform:translate(-50%,-100%);margin-top:-4px;background:var(--ink,#1B1A17);color:#fff;font:11px/1.2 var(--font-mono,'JetBrains Mono',ui-monospace,monospace);padding:4px 7px;border-radius:4px;white-space:nowrap;pointer-events:none}",
    ".ias-tl-view{position:absolute;top:50%;width:16px;height:12px;margin:-6px 0 0 -8px;border-radius:3px;background:var(--accent-2,#2E8C99);border:1px solid var(--surface,#FBF8F2);cursor:pointer;z-index:2}",
    ".ias-tl-view::after{content:'';position:absolute;right:-5px;top:2px;border:3px solid transparent;border-left:4px solid var(--accent-2,#2E8C99)}",
    ".ias-tl-view.is-none{background:transparent;border:1.5px dashed #d97706}",
    ".ias-tl-view.is-none::after{border-left-color:#d97706}",
    ".ias-tl-view.is-sel{outline:2px solid var(--accent,#D6452F);outline-offset:1px}",
    ".ias-tl-mark.is-key{pointer-events:auto;cursor:pointer}",
    ".ias-tl-mark.is-key.is-sel{outline:2px solid var(--accent,#D6452F);outline-offset:2px}",
  ].join("");

  // ─── state ──────────────────────────────────────────────────────────
  var S = {
    root: null,
    els: {},
    recIdx: -1,
    total: 0,
    frame: 1,
    ppf: 2, // pixels per frame
    autoFit: true,
    snap: true,
    playing: false,
    raf: 0,
    sig: "",
    drag: null,
    slides: [], // [{row, start, dur, label}]
    marks: [],
    markKind: "",
    timer: 0,
    selIdx: -1, // selected slide (index in the slide list)
    selCam: null, // selected camera item: { kind: "view", index } | { kind: "key", frame }
  };
  var MIN_DUR = 15; // frames: a slide can't be dragged shorter than this (0.5 s at 30 fps)

  // ─── data access ────────────────────────────────────────────────────
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return (e && e.components && e.components["camera-movement-recorder"]) || null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function recordings() {
    var r = recorder();
    return (r && r.allRecordings) || [];
  }
  function stepOf(rec) {
    if (!rec) return null;
    var k = Object.keys(rec).filter(function (x) {
      return x.indexOf("step_") === 0;
    })[0];
    return k ? rec[k] : null;
  }
  // Frames per second of a path: its own frameRate (recordings and templates 30,
  // generated paths 60), so the timeline shows the same seconds as Camera › Saved paths.
  function fpsOf(rec) {
    var st = stepOf(rec);
    var r = st && +st.frameRate;
    if (!(r > 0) && st && +st.duration > 0 && +st.frameCount > 0) r = st.frameCount / st.duration;
    return r > 0 ? r : FPS;
  }
  function currentRec() {
    var sc = scroller();
    var idx = sc ? sc.currentRecordingIndex : -1;
    var recs = recordings();
    return idx >= 0 && idx < recs.length ? recs[idx] : null;
  }
  function slideRows() {
    return Array.prototype.slice.call(
      document.querySelectorAll(".text-inputs-container .text-input-row"),
    );
  }
  function rowText(row) {
    var c = row.querySelector(".quill-editor-container");
    var q = c && c.quillInstance;
    // getText() keeps a line break between paragraphs (textContent glued "lockedIt")
    var t = q ? (typeof q.getText === "function" ? q.getText() : q.root.textContent) : "";
    return (t || "").replace(/\s+/g, " ").trim();
  }
  function readSlides() {
    return slideRows().map(function (row, i) {
      var fn = parseInt(row.querySelector(".frameNumber").value, 10);
      var du = parseInt(row.querySelector(".durationFrames").value, 10);
      return {
        row: row,
        index: i,
        start: fn > 0 ? fn : 0,
        dur: du > 0 ? du : 0,
        label: rowText(row),
      };
    });
  }

  function signature() {
    var sc = scroller();
    var recs = recordings();
    var parts = [recs.length, sc ? sc.currentRecordingIndex : -1];
    for (var i = 0; i < recs.length; i++) {
      var st = stepOf(recs[i]);
      parts.push(recs[i].name, st && st.position ? st.position.length : 0);
    }
    slideRows().forEach(function (row) {
      parts.push(
        row.querySelector(".frameNumber").value,
        row.querySelector(".durationFrames").value,
        rowText(row).slice(0, 40),
      );
    });
    return parts.join("|");
  }

  // ─── helpers ────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = "0" + s;
    return s;
  }
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  function lsGet(k) {
    try {
      return window.localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function lsSet(k, v) {
    try {
      window.localStorage.setItem(k, v);
    } catch (e) {
      /* storage unavailable */
    }
  }
  function x2f(x) {
    return Math.round(x / S.ppf) + 1;
  }
  function f2x(f) {
    return (f - 1) * S.ppf;
  }
  function capture(label) {
    try {
      IAS.history?.capture?.(label || "timeline edit");
    } catch (e) {
      console.warn("[IAS.timeline] history capture failed", e);
    }
  }

  // ─── camera markers ─────────────────────────────────────────────────
  // Keyframed paths (generateInterpolatedRecording) repeat the waypoint at every
  // segment boundary, i.e. index i and i+1 are identical with (i+1) % 120 === 0.
  function sameArr(a, b) {
    if (!a || !b) return false;
    for (var k = 0; k < 3; k++) if (String(a[k]) !== String(b[k])) return false;
    return true;
  }
  function computeMarks(rec) {
    var st = stepOf(rec);
    if (!st || !st.position || !st.position.length) return { kind: "", list: [] };
    var n = st.position.length;
    if (Array.isArray(rec.keyframes) && rec.keyframes.length) {
      return {
        kind: "keyframe",
        list: rec.keyframes.map(function (f) {
          return clamp(+f + 1, 1, n);
        }),
      };
    }
    var dups = [];
    var regular = n % 120 === 0;
    for (var i = 0; i < n - 1 && regular; i++) {
      if (sameArr(st.position[i], st.position[i + 1]) && sameArr(st.rotation[i], st.rotation[i + 1])) {
        if ((i + 1) % 120 !== 0) regular = false;
        else dups.push(i + 2);
      }
    }
    if (regular && dups.length) return { kind: "keyframe", list: [1].concat(dups, [n]) };
    return { kind: "sample", list: [] }; // samples computed per zoom in renderCam
  }

  // ─── build DOM ──────────────────────────────────────────────────────
  function build(host) {
    if (!document.getElementById("ias-tl-style")) {
      var st = el("style");
      st.id = "ias-tl-style";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var root = el("section", "ias-tl");
    root.setAttribute("aria-label", "Timeline");
    var E = S.els;

    E.resize = el("div", "ias-tl-resize");
    E.resize.setAttribute("role", "separator");
    E.resize.setAttribute("aria-orientation", "horizontal");
    E.resize.setAttribute("aria-label", "Resize timeline (Up/Down arrows)");
    E.resize.tabIndex = 0;

    var head = el("div", "ias-tl-head");
    E.collapse = btn("▾", "Collapse timeline");
    E.play = btn("▶", "Play");
    // frame counter: kept up to date (code and tests read it) but not shown: "0:00 of 0:08" says it plainly
    E.frame = el("span", "ias-tl-mono");
    E.frame.setAttribute("aria-live", "off");
    E.frame.setAttribute("aria-hidden", "true");
    E.frame.style.display = "none";
    E.time = el("span", "ias-tl-mono ias-tl-muted");
    E.time.title = "Where the playhead is, of the camera path's length";
    E.pathSel = el("select", "ias-tl-sel");
    E.pathSel.setAttribute("aria-label", "Camera path");
    E.zoomOut = btn("−", "Zoom out");
    E.zoom = el("input");
    E.zoom.type = "range";
    E.zoom.min = "0";
    E.zoom.max = "100";
    E.zoom.setAttribute("aria-label", "Zoom");
    E.zoomIn = btn("+", "Zoom in");
    E.fit = btn("Fit", "Fit whole path");
    var snapLbl = el("label", "ias-tl-hide-sm");
    E.snap = el("input");
    E.snap.type = "checkbox";
    snapLbl.appendChild(E.snap);
    snapLbl.appendChild(document.createTextNode(" Line up"));
    snapLbl.title = "When you drag a camera stop, it lines up with the playhead, the start and end, and the other stops";
    E.add = btn("+ Add stop", "Add a camera stop (text card + camera view) at the playhead");
    E.add.classList.add("is-primary");
    E.add.classList.add("ias-tl-add");

    var title = el("span", "ias-tl-muted ias-tl-hide-sm", "Timeline");
    title.style.cssText = "font-size:11.5px;font-weight:600";
    // simplify pass: zoom and "Line up" sit behind one "View" toggle (remembered in ias.simple.timeline.view)
    var viewGrp = el("span", "ias-tl-viewgrp");
    viewGrp.id = "ias-tl-viewgrp";
    [E.zoomOut, E.zoom, E.zoomIn, E.fit, snapLbl].forEach(function (n) { viewGrp.appendChild(n); });
    E.view = btn("View ▾", "Zoom and line-up options");
    E.view.classList.add("ias-tl-viewbtn");
    E.view.setAttribute("aria-controls", "ias-tl-viewgrp");
    var setView = function (on, keep) {
      viewGrp.style.display = on ? "" : "none";
      E.view.setAttribute("aria-expanded", on ? "true" : "false");
      E.view.textContent = on ? "View ▴" : "View ▾";
      if (keep) try { localStorage.setItem("ias.simple.timeline.view", on ? "1" : "0"); } catch (e) {}
    };
    var viewOn = false;
    try { viewOn = localStorage.getItem("ias.simple.timeline.view") === "1"; } catch (e) {}
    setView(viewOn, false);
    E.view.addEventListener("click", function () { setView(E.view.getAttribute("aria-expanded") !== "true", true); });
    [
      E.collapse, title, sep(), E.play, E.frame, E.time, sep(), E.pathSel, sep(),
      E.add, sep(), E.view, viewGrp,
    ].forEach(function (n) {
      head.appendChild(n);
    });

    var body = el("div", "ias-tl-body");
    var labels = el("div", "ias-tl-labels");
    E.lblRuler = el("div", null, "");
    E.lblCam = el("div", null, "Camera");
    E.lblText = el("div", null, "Stops");
    E.lblRuler.style.height = "22px";
    E.lblCam.style.height = "26px";
    E.lblCam.title = "Camera: each camera stop's view (click to pick, Delete to forget it) and the path's points";
    E.lblText.title = "Camera stops: click to pick, drag to move, drag an edge to change when it shows; Delete removes it";
    labels.appendChild(E.lblRuler);
    labels.appendChild(E.lblCam);
    labels.appendChild(E.lblText);

    E.scroll = el("div", "ias-tl-scroll");
    E.content = el("div", "ias-tl-content");
    E.ruler = el("div", "ias-tl-ruler");
    E.ruler.setAttribute("aria-hidden", "true");
    E.cam = el("div", "ias-tl-lane ias-tl-cam");
    E.text = el("div", "ias-tl-lane ias-tl-text");
    E.text.setAttribute("role", "list");
    E.text.setAttribute("aria-label", "Camera stops. Arrow keys move the selected stop by 1 frame, Shift+Arrow by 10, Alt+Arrow makes it shorter or longer, Enter edits, Delete removes.");
    E.ph = el("div", "ias-tl-ph");
    E.content.appendChild(E.ruler);
    E.content.appendChild(E.cam);
    E.content.appendChild(E.text);
    E.content.appendChild(E.ph);
    E.scroll.appendChild(E.content);
    E.empty = el("div", "ias-tl-empty");
    body.appendChild(labels);
    body.appendChild(E.scroll);
    body.appendChild(E.empty);

    root.appendChild(E.resize);
    root.appendChild(head);
    root.appendChild(body);
    host.appendChild(root);
    S.root = root;
    wire();
  }
  function btn(txt, label) {
    var b = el("button", "ias-tl-btn", txt);
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    return b;
  }
  function sep() {
    return el("span", "ias-tl-sep");
  }

  // ─── render ─────────────────────────────────────────────────────────
  function render() {
    var E = S.els;
    if (!S.root) return;
    var sc = scroller();
    var recs = recordings();
    var rec = currentRec();
    var st = stepOf(rec);
    var newIdx = sc ? sc.currentRecordingIndex : -1;
    if (newIdx !== S.recIdx) {
      pause();
      S.autoFit = true;
      S.recIdx = newIdx;
      S.frame = sc && rec ? (sc.currentIndex || 0) + 1 : 1;
    }
    S.total = st && st.position ? st.position.length : 0;

    // No camera paths yet: fold the dock to its header so the stage gets the
    // room (the user's own collapsed/expanded choice comes back with a path).
    var noPaths = !recs.length;
    if (noPaths !== !!S.autoCollapsed && S.els && S.els.collapse) {
      S.autoCollapsed = noPaths;
      setCollapsed(noPaths ? true : lsGet(LS_C) === "1", true);
    }

    // path selector
    var opts = ['<option value="">' + (recs.length ? "Select a camera path…" : "No camera paths yet") + "</option>"];
    E.pathSel.innerHTML = opts.join("");
    recs.forEach(function (r, i) {
      var o = el("option", null, r.name + " (" + Math.round(((stepOf(r) || {}).position || []).length / fpsOf(r)) + " s)");
      o.value = String(i);
      E.pathSel.appendChild(o);
    });
    E.pathSel.value = S.recIdx >= 0 && rec ? String(S.recIdx) : "";
    E.pathSel.disabled = !recs.length;

    var has = !!(rec && S.total);
    E.play.disabled = !has;
    E.add.disabled = !has;
    if (!has) hideTrash();
    E.zoom.disabled = E.zoomIn.disabled = E.zoomOut.disabled = E.fit.disabled = !has;
    E.scroll.style.visibility = has ? "" : "hidden";
    E.empty.style.display = has ? "none" : "flex";
    E.empty.textContent = recs.length
      ? "Pick a 3D section's camera path to see its camera stops here."
      : "No camera stops yet. \u201c+ Add stop\u201d starts one (it makes the camera path for you). They are listed in the Camera step \u203a Camera stops.";

    if (!has) {
      E.text.innerHTML = "";
      E.cam.innerHTML = "";
      E.ruler.innerHTML = "";
      S.slides = [];
      updateReadout();
      return;
    }
    S.frame = clamp(S.frame, 1, S.total);
    var m = computeMarks(rec);
    S.markKind = m.kind;
    S.marks = m.list;
    if (S.autoFit) fit();
    layout();
  }

  function layout() {
    // everything that depends on zoom
    var E = S.els;
    var width = Math.max(f2x(S.total) + 40, 10);
    E.content.style.width = width + "px";
    renderRuler();
    renderCam();
    renderText();
    placePlayhead();
    updateZoomUI();
  }

  function niceStep(minPx) {
    var steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3000, 6000, 12000];
    for (var i = 0; i < steps.length; i++) if (steps[i] * S.ppf >= minPx) return steps[i];
    return steps[steps.length - 1];
  }

  function renderRuler() {
    var E = S.els;
    E.ruler.innerHTML = "";
    var step = niceStep(56);
    var rfps = Math.max(1, Math.round(fpsOf(currentRec()) || 60));
    var frag = document.createDocumentFragment();
    for (var f = 0; f <= S.total; f += step) {
      // seconds ("0:03"), never frame numbers; ticks between whole seconds have no label
      var t = el("div", "ias-tl-tick ias-tl-mono", f % rfps === 0 ? mmss(f / rfps) : "");
      t.style.left = f2x(Math.max(f, 1)) + "px";
      frag.appendChild(t);
    }
    E.ruler.appendChild(frag);
  }

  function renderCam() {
    var E = S.els;
    E.cam.innerHTML = "";
    var line = el("div", "ias-tl-camline");
    line.style.left = "0px";
    line.style.width = f2x(S.total) + "px";
    E.cam.appendChild(line);
    var list = S.marks;
    var sample = S.markKind !== "keyframe";
    if (sample) {
      var step = niceStep(28);
      list = [];
      for (var f = 1; f <= S.total; f += step) list.push(f);
      if (list[list.length - 1] !== S.total) list.push(S.total);
    }
    var frag = document.createDocumentFragment();
    list.forEach(function (f) {
      var m = el("div", "ias-tl-mark" + (sample ? " is-sample" : " is-key"));
      m.style.left = f2x(f) + "px";
      if (!sample) {
        m.dataset.frame = String(f);
        m.tabIndex = -1;
        m.title = "Camera keyframe at frame " + f + ". Click to pick it, Delete removes it (the camera then glides between its neighbours).";
        if (S.selCam && S.selCam.kind === "key" && S.selCam.frame === f) m.classList.add("is-sel");
      }
      frag.appendChild(m);
    });
    // each slide's camera view, at the frame the slide starts (ias-slides.js)
    if (IAS.slides && IAS.slides.stateOf) {
      slideRows().forEach(function (row, i) {
        var a = parseInt(row.querySelector(".frameNumber").value, 10);
        if (!(a > 0)) return;
        var stt = IAS.slides.stateOf(row);
        if (stt === "path") return; // older path: the view is the path itself
        var v = el("div", "ias-tl-view" + (stt === "none" ? " is-none" : ""));
        v.style.left = f2x(a) + "px";
        v.dataset.index = String(i);
        v.tabIndex = -1;
        v.title = stt === "none"
          ? "Stop " + (i + 1) + ": no camera view yet (keeps the previous stop's view). Click to pick the stop."
          : "Stop " + (i + 1) + ": its camera view. Click to pick it; Delete forgets the view.";
        if (S.selCam && S.selCam.kind === "view" && S.selCam.index === i) v.classList.add("is-sel");
        frag.appendChild(v);
      });
    }
    E.cam.appendChild(frag);
    E.lblCam.title = sample
      ? "Camera samples (recorded/drawn path: every frame is a sample)"
      : "Camera keyframes";
  }

  function renderText() {
    var E = S.els;
    E.text.innerHTML = "";
    S.slides = readSlides();
    // greedy track assignment so overlapping slides stay visible
    var order = S.slides.slice().sort(function (a, b) {
      return a.start - b.start;
    });
    var ends = [];
    order.forEach(function (s) {
      var end = s.start + s.dur;
      var t = 0;
      while (t < ends.length && ends[t] > s.start) t++;
      ends[t] = end;
      s.track = t;
    });
    var tracks = Math.max(1, ends.length);
    var h = tracks * CLIP_ROW + 6;
    E.text.style.height = h + "px";
    E.lblText.style.height = h + "px";
    var frag = document.createDocumentFragment();
    S.slides.forEach(function (s) {
      var c = el("div", "ias-tl-clip");
      c.tabIndex = 0;
      c.setAttribute("role", "listitem");
      c.dataset.index = String(s.index);
      c.appendChild(el("div", "ias-tl-h l"));
      c.appendChild(el("span", null, (s.index + 1) + "  " + (s.label || "(empty stop)")));
      c.appendChild(el("div", "ias-tl-h r"));
      if (s.index === S.selIdx) c.classList.add("is-sel");
      c.setAttribute("aria-selected", s.index === S.selIdx ? "true" : "false");
      s.el = c;
      placeClip(s);
      frag.appendChild(c);
    });
    E.text.appendChild(frag);
    if (E.trash) E.text.appendChild(E.trash);
    markActive();
    paintThumbs();
    placeTrash();
  }

  // ─── selection / delete / menu (one slide = text + camera view + timing) ───
  function paintThumbs() {
    if (!IAS.slides || !IAS.slides.thumb) return;
    S.slides.forEach(function (s) {
      if (!s.el || !s.row) return;
      var url = IAS.slides.thumb(s.row);
      var th = s.el.querySelector(".ias-tl-th");
      var wide = s.dur * S.ppf > 70;
      if (url && wide) {
        if (!th) { th = el("i", "ias-tl-th"); s.el.insertBefore(th, s.el.firstChild.nextSibling); }
        th.style.backgroundImage = "url(" + url + ")";
        s.el.classList.add("has-th");
      } else if (th) { th.remove(); s.el.classList.remove("has-th"); }
    });
  }
  function hideTrash() {
    if (S.els.trash) S.els.trash.style.display = "none";
  }
  function placeTrash() {
    var E = S.els;
    if (!E.trash) {
      E.trash = el("button", "ias-tl-trash");
      E.trash.type = "button";
      E.trash.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      E.trash.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
      E.trash.addEventListener("click", function (ev) {
        ev.stopPropagation();
        deleteSelected();
      });
      E.text.appendChild(E.trash);
    }
    var s = S.slides[S.selIdx];
    if (!s || !s.el || S.drag) return hideTrash();
    var lbl = "Delete stop " + (s.index + 1) + " (Delete key)";
    E.trash.title = lbl;
    E.trash.setAttribute("aria-label", lbl);
    E.trash.style.display = "";
    E.trash.style.left = (parseFloat(s.el.style.left) || 0) + (parseFloat(s.el.style.width) || 0) + 3 + "px";
    E.trash.style.top = s.el.style.top;
  }
  // highlight slide i (called by ias-slides.js when a slide is picked anywhere)
  function highlight(i, opts) {
    if (S.selIdx === i && !(opts && opts.force)) { placeTrash(); return; }
    S.selIdx = i;
    S.slides.forEach(function (s) {
      if (!s.el) return;
      var on = s.index === i;
      s.el.classList.toggle("is-sel", on);
      s.el.setAttribute("aria-selected", on ? "true" : "false");
    });
    Array.prototype.forEach.call(S.els.cam ? S.els.cam.querySelectorAll(".ias-tl-view, .ias-tl-mark.is-key") : [], function (m) {
      m.classList.toggle("is-sel", m.classList.contains("ias-tl-view") && +m.dataset.index === i && !!(S.selCam && S.selCam.kind === "view"));
    });
    placeTrash();
    var s = S.slides[i];
    if (s && s.el && opts && opts.scroll) {
      var E = S.els, x = parseFloat(s.el.style.left) || 0;
      if (x < E.scroll.scrollLeft + 20 || x > E.scroll.scrollLeft + E.scroll.clientWidth - 60) E.scroll.scrollLeft = Math.max(0, x - E.scroll.clientWidth * 0.25);
    }
  }
  function pickSlide(i, from) {
    S.selCam = null;
    if (IAS.slides && IAS.slides.select) IAS.slides.select(i, { from: from || "timeline" });
    else highlight(i);
  }
  function pickCam(item) {
    S.selCam = item;
    Array.prototype.forEach.call(S.els.cam.querySelectorAll(".ias-tl-view, .ias-tl-mark.is-key"), function (m) {
      var on = item.kind === "view" ? m.classList.contains("ias-tl-view") && +m.dataset.index === item.index
        : m.classList.contains("is-key") && +m.dataset.frame === item.frame;
      m.classList.toggle("is-sel", on);
    });
    if (item.kind === "view") {
      if (IAS.slides && IAS.slides.select) IAS.slides.select(item.index, { from: "timeline" });
      S.selCam = item;
      Array.prototype.forEach.call(S.els.cam.querySelectorAll(".ias-tl-view"), function (m) { m.classList.toggle("is-sel", +m.dataset.index === item.index); });
    } else seek(item.frame, { follow: true });
    S.els.cam.focus && S.els.cam.focus({ preventScroll: true });
  }
  // Delete whatever is selected in the timeline: a slide, a slide's camera view, or a keyframe
  function deleteSelected() {
    if (S.selCam) return deleteCam(S.selCam);
    var s = S.slides[S.selIdx];
    if (!s || !s.row || !s.row.isConnected) return false;
    if (IAS.slides && IAS.slides.remove) return IAS.slides.remove(s.row);
    var b = s.row.querySelector(".delete-slide-button");
    if (b) b.click();
    return true;
  }
  function deleteCam(item) {
    S.selCam = null;
    if (item.kind === "view") {
      var row = slideRows()[item.index];
      if (row && IAS.slides && IAS.slides.clearView) IAS.slides.clearView(row);
      return true;
    }
    // keyframe: the camera glides straight from the keyframe before it to the one after it
    var rec = currentRec(), st = stepOf(rec);
    // a path made of points (ias-campath.js): delete that point, the path is rebuilt from the rest
    if (rec && Array.isArray(rec.points) && IAS.campath && IAS.campath.removeAtFrame) {
      var okp = IAS.campath.removeAtFrame(item.frame - 1);
      S.sig = "";
      refresh();
      return okp;
    }
    if (!st || S.markKind !== "keyframe") return false;
    var list = S.marks.slice().sort(function (a, b) { return a - b; });
    var k = list.indexOf(item.frame);
    if (k <= 0 || k >= list.length - 1) {
      if (IAS.toast) IAS.toast("The first and last keyframes hold the path's ends; move them in Advanced camera path instead.", { kind: "info", timeout: 4500 });
      return false;
    }
    if (IAS.slides && IAS.slides.reshape) IAS.slides.reshape(list[k - 1] - 1, list[k + 1] - 1);
    rec.keyframes = list.filter(function (f, i) { return i !== k; }).map(function (f) { return f - 1; });
    S.sig = "";
    refresh();
    capture("Camera keyframe deleted");
    try { document.dispatchEvent(new CustomEvent("ias:paths-changed", { detail: { source: "timeline" } })); } catch (e) {}
    if (IAS.toast) IAS.toast("Camera keyframe deleted \u00b7 Undo", { kind: "info", timeout: 6000, action: { label: "Undo", onClick: function () { IAS.history && IAS.history.undo(); } } });
    return true;
  }
  function duplicateSlide(i) {
    var row = slideRows()[i];
    if (row && IAS.slides && IAS.slides.duplicate) IAS.slides.duplicate(row);
  }
  var menuEl = null;
  function closeMenu() {
    if (menuEl) { menuEl.remove(); menuEl = null; }
  }
  function openMenu(x, y, items) {
    closeMenu();
    var m = (menuEl = el("div", "ias-tl-menu"));
    m.setAttribute("role", "menu");
    items.forEach(function (it) {
      var b = el("button", it.danger ? "is-danger" : "");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.appendChild(el("span", null, it.label));
      if (it.key) b.appendChild(el("kbd", null, it.key));
      b.addEventListener("click", function () { closeMenu(); it.run(); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var r = m.getBoundingClientRect();
    m.style.left = Math.min(x, window.innerWidth - r.width - 8) + "px";
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + "px";
    var first = m.querySelector("button");
    if (first) first.focus();
    m.addEventListener("keydown", function (ev) {
      var bs = Array.prototype.slice.call(m.querySelectorAll("button")), k = bs.indexOf(document.activeElement);
      if (ev.key === "Escape") { ev.preventDefault(); closeMenu(); }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); bs[(k + 1) % bs.length].focus(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); bs[(k - 1 + bs.length) % bs.length].focus(); }
      ev.stopPropagation();
    });
    setTimeout(function () {
      document.addEventListener("pointerdown", function off(ev) {
        if (menuEl && !menuEl.contains(ev.target)) { closeMenu(); document.removeEventListener("pointerdown", off, true); }
        else if (!menuEl) document.removeEventListener("pointerdown", off, true);
      }, true);
    }, 0);
  }
  // time readout while dragging a slide
  function showTip(s) {
    var E = S.els;
    if (!E.tip) { E.tip = el("div", "ias-tl-tip"); E.content.appendChild(E.tip); }
    var fps = fpsOf(currentRec());
    E.tip.textContent = "starts " + ((s.start - 1) / fps).toFixed(2) + " s \u00b7 lasts " + (s.dur / fps).toFixed(2) + " s  (frames " + s.start + "\u2013" + (s.start + s.dur) + ")";
    E.tip.style.display = "";
    E.tip.style.left = f2x(s.start) + (s.dur * S.ppf) / 2 + "px";
    E.tip.style.top = (parseFloat(s.el.style.top) || 0) + 22 + 26 + "px";
  }
  function hideTip() {
    if (S.els.tip) S.els.tip.style.display = "none";
  }

  function placeClip(s) {
    var c = s.el;
    if (!c) return;
    var valid = s.start > 0 && s.dur > 0;
    c.style.left = f2x(Math.max(1, s.start)) + "px";
    c.style.width = Math.max(6, (valid ? s.dur : 1) * S.ppf) + "px";
    c.style.top = 3 + (s.track || 0) * CLIP_ROW + "px";
    c.style.opacity = valid ? "" : "0.45";
    var lbl =
      "Stop " + (s.index + 1) + ", frames " + s.start + " to " + (s.start + s.dur) +
      (s.label ? ": " + s.label.slice(0, 60) : "");
    c.setAttribute("aria-label", lbl);
    c.title = lbl + "\nDrag to move, drag edges to trim, double-click to edit";
  }

  function markActive() {
    S.slides.forEach(function (s) {
      if (!s.el) return;
      var on = S.frame >= s.start && S.frame <= s.start + s.dur;
      s.el.classList.toggle("is-active", on);
    });
  }

  function placePlayhead() {
    S.els.ph.style.left = f2x(S.frame) + "px";
    updateReadout();
  }
  function mmss(sec) { sec = Math.max(0, Math.round(sec || 0)); return Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60); }
  function updateReadout() {
    var w = String(Math.max(S.total, 1)).length;
    S.els.frame.textContent = S.total ? pad(S.frame, w) + " / " + S.total : "– / –";
    var fps = fpsOf(currentRec());
    S.els.time.textContent = S.total ? mmss(S.frame / fps) + " of " + mmss(S.total / fps) : "";
  }

  // zoom: slider 0..100 maps log-scale ppf 0.05..16
  var ZMIN = 0.05, ZMAX = 16;
  function ppfToSlider(p) {
    return Math.round((Math.log(p / ZMIN) / Math.log(ZMAX / ZMIN)) * 100);
  }
  function sliderToPpf(v) {
    return ZMIN * Math.pow(ZMAX / ZMIN, v / 100);
  }
  function updateZoomUI() {
    S.els.zoom.value = String(ppfToSlider(S.ppf));
  }
  function setZoom(p, anchorClientX) {
    var E = S.els;
    p = clamp(p, ZMIN, ZMAX);
    var rect = E.scroll.getBoundingClientRect();
    var ax = anchorClientX != null ? anchorClientX - rect.left : f2x(S.frame) - E.scroll.scrollLeft;
    var frameAt = (E.scroll.scrollLeft + ax) / S.ppf;
    S.ppf = p;
    S.autoFit = false;
    layout();
    E.scroll.scrollLeft = frameAt * S.ppf - ax;
  }
  function fit() {
    var w = S.els.scroll.clientWidth || 600;
    S.ppf = clamp((w - 30) / Math.max(S.total, 1), ZMIN, ZMAX);
  }

  // ─── camera / playback ──────────────────────────────────────────────
  function seek(f, opts) {
    if (!S.total) return;
    f = clamp(Math.round(f), 1, S.total);
    S.frame = f;
    var sc = scroller();
    var rec = currentRec();
    var st = stepOf(rec);
    if (sc && st && typeof sc.jumpToFrame === "function") {
      if (sc.animationData !== rec && typeof sc.loadRecording === "function") sc.loadRecording(S.recIdx);
      // Reuse the scroll animator: sets position, frame slider, text overlay.
      sc.currentStepIndex = 0;
      sc.jumpToFrame(f - 1);
      // jumpToFrame only slerps 10% toward the target rotation; snap exactly so
      // scrubbing shows the true framing of that frame.
      var rot = st.rotation && st.rotation[f - 1];
      if (rot && window.THREE && sc.el && sc.el.object3D) {
        var D = THREE.MathUtils.degToRad;
        sc.el.object3D.quaternion.setFromEuler(new THREE.Euler(D(+rot[0]), D(+rot[1]), D(+rot[2]), "YXZ"));
      }
    }
    placePlayhead();
    markActive();
    if (opts && opts.follow) follow();
    // Share the moment (0-based) with the reader preview / anything else listening.
    if (!(opts && opts.fromSync) && IAS.sync && typeof IAS.sync.set === "function") {
      IAS.sync.set(f - 1, "timeline", { rec: S.recIdx });
    }
  }
  // Another view (editor wheel/slider, reader scroll) moved the moment.
  function onSync(st, source) {
    if (source === "timeline" || !S.root || S.drag) return;
    if (st.rec !== S.recIdx) {
      refresh(); // path switched: re-render for the new recording first
      if (st.rec !== S.recIdx) return;
    }
    if (!S.total) return;
    var f = clamp(Math.round(st.frame) + 1, 1, S.total);
    if (f === S.frame) return;
    S.frame = f;
    placePlayhead();
    markActive();
    follow();
  }
  // Called every frame while playing: reading scrollLeft / clientWidth right
  // after the playhead / caption writes forced a full layout per frame. Both
  // come from a cache now (scroll events + a ResizeObserver keep it current).
  function follow() {
    var E = S.els;
    var x = f2x(S.frame);
    var vc = S.view;
    if (!vc || vc.el !== E.scroll) {
      vc = S.view = { el: E.scroll, l: E.scroll.scrollLeft, w: E.scroll.clientWidth };
      E.scroll.addEventListener("scroll", function () { if (S.view && S.view.el === vc.el) vc.l = vc.el.scrollLeft; }, { passive: true });
      if (window.ResizeObserver) new ResizeObserver(function () { vc.w = vc.el.clientWidth; }).observe(vc.el);
    }
    if (x < vc.l + 20 || x > vc.l + vc.w - 40) {
      vc.l = Math.max(0, x - vc.w * 0.25);
      E.scroll.scrollLeft = vc.l;
    }
  }

  function play() {
    if (S.playing || !S.total) return;
    if (S.frame >= S.total) seek(1);
    S.playing = true;
    var startFrame = S.frame;
    var t0 = performance.now();
    var fps = fpsOf(currentRec());
    setPlayUI();
    function step(now) {
      if (!S.playing) return;
      var f = Math.min(S.total, startFrame + Math.floor(((now - t0) / 1000) * fps));
      if (f !== S.frame) seek(f, { follow: true });
      if (f >= S.total) {
        pause();
        return;
      }
      S.raf = requestAnimationFrame(step);
    }
    S.raf = requestAnimationFrame(step);
  }
  function pause() {
    S.playing = false;
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    setPlayUI();
  }
  function setPlayUI() {
    var b = S.els.play;
    if (!b) return;
    b.textContent = S.playing ? "❚❚" : "▶";
    b.title = S.playing ? "Pause" : "Play";
    b.setAttribute("aria-label", b.title);
    b.setAttribute("aria-pressed", S.playing ? "true" : "false");
  }

  // ─── slide write-back ───────────────────────────────────────────────
  function writeSlide(s) {
    var row = s.row;
    if (!row || !row.isConnected) return;
    var fnIn = row.querySelector(".frameNumber");
    var duIn = row.querySelector(".durationFrames");
    if (fnIn && fnIn.value !== String(s.start)) {
      fnIn.value = String(s.start);
      fnIn.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (duIn && duIn.value !== String(s.dur)) {
      duIn.value = String(s.dur);
      duIn.dispatchEvent(new Event("input", { bubbles: true }));
    }
    var sc = scroller();
    if (sc) {
      // keep the per-recording model in sync even for rows without input listeners
      if (typeof sc.autoSaveCurrentSlides === "function") sc.autoSaveCurrentSlides();
      var model = sc.recordingTextSlides && sc.recordingTextSlides[sc.currentRecordingIndex];
      if (model && model[s.index]) {
        model[s.index].frameNumber = s.start;
        model[s.index].durationFrames = s.dur;
      }
      if (typeof sc.updateTextOverlay === "function" && sc.animationData) sc.updateTextOverlay();
    }
  }
  function commit() {
    S.sig = signature();
    capture("timeline edit");
    try {
      document.dispatchEvent(new CustomEvent("ias:slides-changed", { detail: { source: "timeline" } }));
    } catch (e) {
      /* ignore */
    }
  }

  function snapPoints(exclude) {
    var pts = [S.frame, 1, S.total];
    if (S.markKind === "keyframe") pts = pts.concat(S.marks);
    S.slides.forEach(function (s) {
      if (s === exclude || !(s.start > 0 && s.dur > 0)) return;
      pts.push(s.start, s.start + s.dur);
    });
    return pts;
  }
  function snapF(f, pts) {
    if (!S.snap) return f;
    var tol = 8 / S.ppf;
    var best = f, bd = tol + 1;
    for (var i = 0; i < pts.length; i++) {
      var d = Math.abs(pts[i] - f);
      if (d < bd) {
        bd = d;
        best = pts[i];
      }
    }
    if (bd <= tol) return best;
    var g = S.ppf < 1 ? 10 : 1; // coarse grid when zoomed out
    return Math.round(f / g) * g || 1;
  }

  function openSlide(i) {
    var s = S.slides[i];
    if (!s) return;
    if (IAS.slides && IAS.slides.select) {
      IAS.slides.select(i, { from: "timeline", focusText: true });
      return;
    }
    seek(s.start || 1, { follow: true });
    var went = false;
    try {
      if (IAS.nav && typeof IAS.nav.go === "function") {
        IAS.nav.go("story", { panel: "scroll-panel", slideIndex: i });
        went = true;
      }
    } catch (e) {
      went = false;
    }
    if (!went) {
      var p = document.getElementById("scroll-panel");
      if (p && p.style.display !== "block" && typeof window.togglePanel === "function") window.togglePanel("scroll-panel");
    }
    var row = s.row;
    if (row && row.isConnected) {
      setTimeout(function () {
        row.scrollIntoView({ block: "center", behavior: "smooth" });
        var prev = row.style.outline;
        row.style.outline = "2px solid var(--accent-2, #2E8C99)";
        setTimeout(function () {
          row.style.outline = prev;
        }, 1200);
        var c = row.querySelector(".quill-editor-container");
        if (c && c.quillInstance) c.quillInstance.focus();
      }, 60);
    }
  }

  function addAtPlayhead() {
    if (!S.total) return;
    pause();
    if (IAS.slides && IAS.slides.add) {
      IAS.slides.add({ at: S.frame });
      return;
    }
    if (typeof window.openAddSlideModal !== "function") return;
    window.openAddSlideModal();
    var m = document.getElementById("add-slide-modal");
    if (m && m.classList.contains("active")) {
      var fi = document.getElementById("new-slide-frame");
      var di = document.getElementById("new-slide-duration");
      if (fi) fi.value = String(S.frame);
      if (di && !di.value) di.value = String(Math.min(FPS, Math.max(1, S.total - S.frame)));
    }
  }

  // ─── interaction ────────────────────────────────────────────────────
  function wire() {
    var E = S.els;
    E.play.addEventListener("click", function () {
      S.playing ? pause() : play();
    });
    E.collapse.addEventListener("click", function () {
      setCollapsed(!S.root.classList.contains("is-collapsed"));
      try { document.dispatchEvent(new CustomEvent("ias:timeline-user", { detail: { collapsed: S.root.classList.contains("is-collapsed") } })); } catch (e) {}
    });
    E.pathSel.addEventListener("change", function () {
      var v = E.pathSel.value;
      var target = document.getElementById("recording-select-scroll");
      if (v === "" || !target) return;
      pause();
      target.value = v; // existing handler saves old slides, loads path + slides
      target.dispatchEvent(new Event("change", { bubbles: true }));
      refresh();
    });
    E.zoom.addEventListener("input", function () {
      setZoom(sliderToPpf(+E.zoom.value));
    });
    E.zoomIn.addEventListener("click", function () {
      setZoom(S.ppf * 1.5);
    });
    E.zoomOut.addEventListener("click", function () {
      setZoom(S.ppf / 1.5);
    });
    E.fit.addEventListener("click", function () {
      S.autoFit = true;
      fit();
      layout();
      E.scroll.scrollLeft = 0;
    });
    S.snap = lsGet(LS_Z) !== "0";
    E.snap.checked = S.snap;
    E.snap.addEventListener("change", function () {
      S.snap = E.snap.checked;
      lsSet(LS_Z, S.snap ? "1" : "0");
    });
    E.add.addEventListener("click", addAtPlayhead);

    // Keep wheel inside the dock: the scroll-animator listens on window and would
    // step the camera. Ctrl/Cmd+wheel zooms around the cursor.
    S.root.addEventListener(
      "wheel",
      function (ev) {
        ev.stopPropagation();
        if ((ev.ctrlKey || ev.metaKey) && S.total) {
          ev.preventDefault();
          setZoom(S.ppf * (ev.deltaY < 0 ? 1.2 : 1 / 1.2), ev.clientX);
        }
      },
      { passive: false },
    );

    // Scrub on ruler / lanes background
    E.content.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0 || !S.total) return;
      if (ev.target.closest && ev.target.closest(".ias-tl-trash")) return;
      var clip = ev.target.closest && ev.target.closest(".ias-tl-clip");
      if (clip) return startClipDrag(ev, clip);
      var view = ev.target.closest && ev.target.closest(".ias-tl-view");
      if (view) { ev.preventDefault(); return pickCam({ kind: "view", index: +view.dataset.index }); }
      var key = ev.target.closest && ev.target.closest(".ias-tl-mark.is-key");
      if (key) { ev.preventDefault(); return pickCam({ kind: "key", frame: +key.dataset.frame }); }
      ev.preventDefault();
      pause();
      var r = E.content.getBoundingClientRect();
      var scrub = function (e) {
        seek(x2f(e.clientX - r.left));
      };
      S.scrubbing = true; // read by ias-perf.js (merges static meshes while scrubbing)
      scrub(ev);
      E.content.setPointerCapture(ev.pointerId);
      var up = function () {
        S.scrubbing = false;
        E.content.removeEventListener("pointermove", scrub);
        E.content.removeEventListener("pointerup", up);
        E.content.removeEventListener("pointercancel", up);
      };
      E.content.addEventListener("pointermove", scrub);
      E.content.addEventListener("pointerup", up);
      E.content.addEventListener("pointercancel", up);
    });

    E.text.addEventListener("dblclick", function (ev) {
      var clip = ev.target.closest && ev.target.closest(".ias-tl-clip");
      if (clip) openSlide(+clip.dataset.index);
    });

    var nudgeTimer = 0;
    E.text.addEventListener("keydown", function (ev) {
      var clip = ev.target.closest && ev.target.closest(".ias-tl-clip");
      if (!clip) return;
      var s = S.slides[+clip.dataset.index];
      if (!s) return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        openSlide(s.index);
      } else if (ev.key === "Delete" || ev.key === "Backspace") {
        // stop here: the stage's own Delete would remove the selected 3D objects
        ev.preventDefault();
        ev.stopPropagation();
        S.selCam = null;
        S.selIdx = s.index;
        deleteSelected();
      } else if ((ev.key === "d" || ev.key === "D") && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        ev.stopPropagation();
        duplicateSlide(s.index);
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        ev.preventDefault();
        ev.stopPropagation();
        var d = (ev.key === "ArrowLeft" ? -1 : 1) * (ev.shiftKey ? 10 : 1);
        if (ev.altKey) {
          // Alt+Arrow: shorter / longer (the start stays)
          s.dur = clamp((s.dur || MIN_DUR) + d, MIN_DUR, Math.max(MIN_DUR, S.total - (s.start || 1)));
        } else s.start = clamp((s.start || 1) + d, 1, Math.max(1, S.total));
        placeClip(s);
        placeTrash();
        writeSlide(s);
        S.sig = signature();
        clearTimeout(nudgeTimer);
        nudgeTimer = setTimeout(commit, 500);
      }
    });
    E.cam.addEventListener("keydown", function (ev) {
      if ((ev.key === "Delete" || ev.key === "Backspace") && S.selCam) {
        ev.preventDefault();
        ev.stopPropagation();
        deleteSelected();
      }
    });
    E.cam.tabIndex = -1;
    // right-click: Delete / Duplicate (and the obvious next steps)
    E.content.addEventListener("contextmenu", function (ev) {
      var clip = ev.target.closest && ev.target.closest(".ias-tl-clip");
      var view = ev.target.closest && ev.target.closest(".ias-tl-view");
      var key = ev.target.closest && ev.target.closest(".ias-tl-mark.is-key");
      if (!clip && !view && !key) return;
      ev.preventDefault();
      if (clip) {
        var i = +clip.dataset.index;
        pickSlide(i);
        clip.focus({ preventScroll: true });
        openMenu(ev.clientX, ev.clientY, [
          { label: "Edit stop", key: "Enter", run: function () { openSlide(i); } },
          { label: "Duplicate", key: (isMacTl ? "\u2318" : "Ctrl+") + "D", run: function () { duplicateSlide(i); } },
          { label: "Delete", key: "Del", danger: true, run: function () { S.selCam = null; S.selIdx = i; deleteSelected(); } },
        ]);
      } else if (view) {
        var vi = +view.dataset.index;
        pickCam({ kind: "view", index: vi });
        var items = [
          { label: "Edit stop", run: function () { openSlide(vi); } },
          { label: "Duplicate stop", run: function () { duplicateSlide(vi); } },
        ];
        if (!view.classList.contains("is-none")) items.push({ label: "Delete camera view", key: "Del", danger: true, run: function () { deleteCam({ kind: "view", index: vi }); } });
        items.push({ label: "Delete stop", danger: true, run: function () { S.selCam = null; S.selIdx = vi; deleteSelected(); } });
        openMenu(ev.clientX, ev.clientY, items);
      } else {
        var f = +key.dataset.frame;
        pickCam({ kind: "key", frame: f });
        openMenu(ev.clientX, ev.clientY, [
          { label: "Delete keyframe", key: "Del", danger: true, run: function () { deleteCam({ kind: "key", frame: f }); } },
        ]);
      }
    });

    // Space toggles playback while focus is in the dock (not in form controls)
    S.root.addEventListener("keydown", function (ev) {
      if (ev.key !== " " || ev.defaultPrevented) return;
      var t = ev.target;
      if (t && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName)) return;
      ev.preventDefault();
      S.playing ? pause() : play();
    });

    // Resize
    E.resize.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      var y0 = ev.clientY, h0 = S.root.offsetHeight;
      E.resize.setPointerCapture(ev.pointerId);
      var mv = function (e) {
        setHeight(h0 - (e.clientY - y0), false);
      };
      var up = function () {
        E.resize.removeEventListener("pointermove", mv);
        E.resize.removeEventListener("pointerup", up);
        setHeight(S.root.offsetHeight, true);
      };
      E.resize.addEventListener("pointermove", mv);
      E.resize.addEventListener("pointerup", up);
    });
    E.resize.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
        ev.preventDefault();
        setHeight(S.root.offsetHeight + (ev.key === "ArrowUp" ? 20 : -20), true);
      }
    });
  }

  var isMacTl = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  function startClipDrag(ev, clip) {
    var s = S.slides[+clip.dataset.index];
    if (!s) return;
    closeMenu();
    ev.preventDefault();
    ev.stopPropagation();
    pause();
    clip.focus({ preventScroll: true });
    var mode = ev.target.classList.contains("l") ? "l" : ev.target.classList.contains("r") ? "r" : "move";
    var x0 = ev.clientX;
    var st0 = s.start > 0 ? s.start : 1;
    var du0 = s.dur > 0 ? s.dur : 1;
    var end0 = st0 + du0;
    var pts = snapPoints(s);
    var moved = false;
    S.drag = s;
    clip.classList.add("is-drag");
    clip.setPointerCapture(ev.pointerId);

    function mv(e) {
      var df = Math.round((e.clientX - x0) / S.ppf);
      if (!moved && Math.abs(e.clientX - x0) < 3) return;
      moved = true;
      var maxF = Math.max(1, S.total);
      if (mode === "move") {
        var ns = clamp(st0 + df, 1, maxF);
        if (S.snap) {
          var a = snapF(ns, pts), b = snapF(ns + du0, pts) - du0;
          ns = Math.abs(a - ns) <= Math.abs(b - ns) ? a : b;
          ns = clamp(ns, 1, maxF);
        }
        s.start = ns;
        s.dur = du0;
      } else if (mode === "l") {
        var nl = clamp(snapF(st0 + df, pts), 1, Math.max(1, end0 - MIN_DUR));
        s.start = nl;
        s.dur = end0 - nl;
      } else {
        var nr = clamp(snapF(end0 + df, pts), st0 + MIN_DUR, Math.max(st0 + MIN_DUR, maxF));
        s.dur = nr - st0;
        s.start = st0;
      }
      placeClip(s);
      hideTrash();
      showTip(s);
      writeSlide(s);
    }
    function up() {
      clip.removeEventListener("pointermove", mv);
      clip.removeEventListener("pointerup", up);
      clip.removeEventListener("pointercancel", up);
      clip.classList.remove("is-drag");
      S.drag = null;
      hideTip();
      if (moved) {
        var movedRow = s.row;
        commit();
        renderText(); // re-pack tracks after the move
        // the slide list keeps time order, so the index may have changed
        var ni = -1;
        S.slides.forEach(function (x) { if (x.row === movedRow) ni = x.index; });
        if (ni >= 0) pickSlide(ni);
        var again = S.slides[ni] && S.slides[ni].el;
        if (again) again.focus({ preventScroll: true });
      } else {
        pickSlide(s.index); // a click picks the slide everywhere
      }
    }
    clip.addEventListener("pointermove", mv);
    clip.addEventListener("pointerup", up);
    clip.addEventListener("pointercancel", up);
  }

  function setHeight(h, save) {
    var max = Math.max(MIN_H, Math.round(window.innerHeight * 0.6));
    h = clamp(Math.round(h), MIN_H, max);
    S.h = h;
    S.root.style.setProperty("--ias-tl-h", h + "px");
    if (!S.root.classList.contains("is-collapsed")) {
      S.root.style.height = h + "px";
      document.documentElement.style.setProperty("--ias-tl-h", h + "px");
    }
    if (save) lsSet(LS_H, String(h));
  }
  function setCollapsed(c, noSave) {
    S.root.classList.toggle("is-collapsed", c);
    S.root.style.height = (c ? HEAD_H : S.h || 220) + "px";
    S.els.collapse.textContent = c ? "▴" : "▾";
    var lbl = c ? "Expand timeline" : "Collapse timeline";
    S.els.collapse.title = lbl;
    S.els.collapse.setAttribute("aria-label", lbl);
    S.els.collapse.setAttribute("aria-expanded", c ? "false" : "true");
    document.body.classList.toggle("ias-tl-open", !c);
    document.documentElement.style.setProperty("--ias-tl-h", (c ? HEAD_H : S.h || 220) + "px");
    if (!noSave) lsSet(LS_C, c ? "1" : "0");
    if (c) pause();
    else if (S.total) layout();
  }

  // ─── refresh loop (cheap dirty check, no per-frame rebuilds) ─────────
  function refresh() {
    if (!S.root || S.drag) return;
    S.sig = signature();
    render();
  }
  function tick() {
    if (!S.root || S.drag || document.hidden) return;
    var sig = signature();
    if (sig !== S.sig) {
      S.sig = sig;
      render();
      return;
    }
    // follow external frame changes (mouse wheel, frame slider) without rebuilding
    if (!S.playing && S.total) {
      var sc = scroller();
      if (sc && sc.animationData) {
        var f = clamp((sc.currentIndex || 0) + 1, 1, S.total);
        if (f !== S.frame) {
          S.frame = f;
          placePlayhead();
          markActive();
        }
      }
    }
  }

  function mount() {
    if (S.root && S.root.isConnected) return S.root;
    var host = document.getElementById("ias-timeline-dock");
    if (!host) {
      host = el("div", "ias-tl-fallback");
      host.id = "ias-timeline-dock";
      document.body.appendChild(host);
    }
    build(host);
    var h = parseInt(lsGet(LS_H), 10);
    // default height leaves short laptop screens (700px) room for the stage
    setHeight(h > 0 ? h : Math.max(150, Math.min(220, Math.round(window.innerHeight * 0.24))), false);
    setCollapsed(lsGet(LS_C) === "1");
    refresh();
    clearInterval(S.timer);
    S.timer = setInterval(tick, 400);
    if (IAS.sync && typeof IAS.sync.on === "function" && !S.syncOff) S.syncOff = IAS.sync.on(onSync);
    document.addEventListener("ias:paths-changed", refresh);
    document.addEventListener("ias:slides-changed", function (e) {
      if (!(e.detail && e.detail.source === "timeline")) refresh();
    });
    window.addEventListener("resize", function () {
      if (S.autoFit && S.total) {
        fit();
        layout();
      }
    });
    window.addEventListener("pagehide", pause);
    return S.root;
  }

  IAS.timeline = {
    __iasTimeline: true,
    mount: mount,
    // simplify 2026-12 (the layout follows the step): fold / unfold without changing the saved choice
    setCollapsed: function (c) { if (S.root && S.els && S.els.collapse) setCollapsed(!!c, true); },
    isCollapsed: function () { return S.root ? S.root.classList.contains("is-collapsed") : null; },
    refresh: refresh,
    seek: function (f) {
      seek(f, { follow: true });
    },
    play: play,
    pause: pause,
    toggle: function () {
      S.playing ? pause() : play();
    },
    // Show a camera path by name or index (same as picking it in the path menu).
    // Returns the index, or -1 when there is no such path.
    selectPath: function (ref) {
      var recs = recordings();
      var idx = -1;
      if (typeof ref === "number" || /^\d+$/.test(String(ref))) idx = +ref;
      else
        recs.forEach(function (r, i) {
          if (idx < 0 && r && r.name === ref) idx = i;
        });
      if (!(idx >= 0 && idx < recs.length)) return -1;
      var target = document.getElementById("recording-select-scroll");
      if (!target) return -1;
      pause();
      if (String(target.value) !== String(idx)) {
        target.value = String(idx);
        target.dispatchEvent(new Event("change", { bubbles: true }));
      }
      refresh();
      return idx;
    },
    // Select caption slide i of the shown path: seek to it, open Story › 3D
    // captions on its row and focus its editor (same as double-clicking the clip).
    openSlide: function (i) {
      refresh();
      openSlide(+i);
    },
    // ias-slides.js: show slide i as the selected one (no camera move)
    highlight: function (i, opts) {
      if (S.root && slideRows().length !== S.slides.length) refresh();
      highlight(+i, opts);
    },
    paintThumbs: function () {
      paintThumbs();
    },
    deleteSelected: deleteSelected,
    get selected() {
      return S.selIdx;
    },
    get frame() {
      return S.frame;
    },
    get total() {
      return S.total;
    },
    // read by ias-perf.js (no resolution changes / idle throttling during playback)
    get playing() {
      return S.playing;
    },
    // read by ias-perf.js: the playhead is being dragged
    get scrubbing() {
      return !!S.scrubbing;
    },
  };

  // Mount after the page's own load handlers so the design dock (if any) exists.
  if (document.readyState === "complete") mount();
  else window.addEventListener("load", mount);
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== ias-columns (show / hide the Panel, 3D stage and Reader preview) ===== */
try {
/* IAS.columns — one "View" switch in the top bar (Panel · 3D stage · Preview),
   a labelled close button on each column, at least one column always open,
   state remembered per browser (localStorage "ias.columns.v1").
     IAS.columns.state()            { panel, stage, preview } booleans
     IAS.columns.set(col, on)       col = "panel" | "stage" | "preview"
     IAS.columns.toggle(col)
   The panel is IAS.nav (open = a stage panel is showing), the preview is
   IAS.preview (open / close keep working), the 3D stage is ours: when hidden
   the scene is parked off screen at its last size (no zero-size canvas) and
   IAS.perf stops drawing it; ticks keep running so timeline playback and the
   reader sync still work. Fires document event "ias:columns". */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.columns) return;

  var KEY = "ias.columns.v1";
  var COLS = ["panel", "stage", "preview"];
  var NAME = { panel: "Panel", stage: "3D stage", preview: "Preview" };
  // E1 (journalist panel): on a phone the switch shows words, not icons: "Edit" (the panel) / "Preview"
  var SHORT = { panel: "Edit", stage: "3D", preview: "Preview" };
  var LONG = { panel: "the panel", stage: "the 3D stage", preview: "the preview" };
  var isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");
  var KEYS = { panel: (isMac ? "⌥" : "Alt+") + "1", stage: (isMac ? "⌥" : "Alt+") + "2", preview: (isMac ? "⌥" : "Alt+") + "3" };
  var ICON = {
    panel: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/><path d="M5.8 8.5h1.6M5.8 11.5h1.6M5.8 14.5h1.6"/></svg>',
    stage: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5 19.5 7.7v8.6L12 20.5 4.5 16.3V7.7z"/><path d="M4.5 7.7 12 12l7.5-4.3M12 12v8.5"/></svg>',
    preview: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="2.8" width="10" height="18.4" rx="2"/><path d="M10 6.5h4M10 9.5h4M10 12.5h2.5"/><path d="M11 18h2"/></svg>',
  };
  var LAST_ONE = "At least one column stays open. Show another one first.";

  var stageOn = true;
  var lastStage = null;
  var btns = {};
  var closers = {};
  var ready = false;

  function $(id) { return document.getElementById(id); }
  function panelOn() {
    try { return !!(IAS.nav && IAS.nav.current && IAS.nav.current().stage); } catch (e) { return false; }
  }
  function previewOn() {
    try { return !!(IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen()); } catch (e) { return false; }
  }
  // A 2D article (Blank › Words & pictures, body.ias-article-2d) has no 3D stage while editing:
  // the stage column never opens and is never counted as "the last open column".
  function is2D() { return !!(document.body && document.body.classList.contains("ias-article-2d")); }
  function isOn(c) { return c === "panel" ? panelOn() : c === "stage" ? stageOn : previewOn(); }
  function state() { return { panel: panelOn(), stage: stageOn, preview: previewOn() }; }
  function openCount() { var s = state(); return (s.panel ? 1 : 0) + (s.stage && !is2D() ? 1 : 0) + (s.preview ? 1 : 0); }
  function isLast(c) { return isOn(c) && openCount() === 1; }

  function save() {
    if (!ready) return;
    try {
      var s = state();
      s.lastStage = lastStage;
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch (e) {}
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
  }

  function toast(msg) {
    try { if (IAS.toast) IAS.toast(msg, { timeout: 4000 }); } catch (e) {}
  }

  /* ── 3D stage ─────────────────────────────────────────────────────── */
  function resizeStage() {
    var run = function () {
      var sc = document.querySelector("a-scene");
      if (sc && sc.hasLoaded && typeof sc.resize === "function") { try { sc.resize(); } catch (e) {} }
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
    };
    requestAnimationFrame(run);
    setTimeout(run, 140);
    setTimeout(run, 320); // after the column transition
  }
  function setStage(on, quiet) {
    on = !!on;
    if (on && is2D()) {
      if (!quiet) toast("A words & pictures article has no 3D stage. Project › Switch to 3D article adds one.");
      return;
    }
    if (on === stageOn) return;
    var sc = document.querySelector("a-scene");
    if (!on) {
      if (isLast("stage") && !is2D()) { if (!quiet) toast(LAST_ONE); return; }
      if (sc) {
        // Park the scene at its current size: the canvas never becomes 0 px
        var r = sc.getBoundingClientRect();
        var root = document.documentElement.style;
        if (r.width > 0 && r.height > 0) {
          root.setProperty("--ias-stage-park-w", Math.round(r.width) + "px");
          root.setProperty("--ias-stage-park-h", Math.round(r.height) + "px");
        }
      }
    }
    stageOn = on;
    document.body.classList.toggle("ias-col-stage-off", !on);
    try { if (IAS.perf && IAS.perf.setStageHidden) IAS.perf.setStageHidden(!on); } catch (e) {}
    if (on) {
      try { if (IAS.perf && IAS.perf.poke) IAS.perf.poke(); } catch (e) {}
    }
    resizeStage();
    render();
  }

  /* ── Panel / preview ──────────────────────────────────────────────── */
  function setPanel(on) {
    if (!IAS.nav) return;
    if (on && !panelOn()) {
      var st = lastStage || "scene";
      if (IAS.onboarding && IAS.onboarding.goStage) { try { IAS.onboarding.goStage(st); } catch (e) { IAS.nav.go(st); } }
      else IAS.nav.go(st);
    } else if (!on && panelOn()) {
      if (isLast("panel")) { toast(LAST_ONE); return; }
      IAS.nav.close();
    }
  }
  function setPreview(on) {
    if (!IAS.preview) return;
    if (on && !previewOn()) IAS.preview.open();
    else if (!on && previewOn()) {
      if (isLast("preview")) { toast(LAST_ONE); return; }
      IAS.preview.close();
    }
  }
  // phone width: the panel sheet covers the preview (it was squeezed to 1 px while its button looked on),
  // so Panel and Preview take turns there
  function narrow() { try { return window.matchMedia("(max-width: 720px)").matches; } catch (e) { return false; } }
  function phone() { try { return window.matchMedia("(max-width: 699px)").matches; } catch (e) { return false; } }
  function set(c, on) {
    if (on && narrow()) {
      try {
        if (c === "preview" && panelOn() && IAS.nav) IAS.nav.close();
        else if (c === "panel" && previewOn() && IAS.preview) IAS.preview.close();
      } catch (e) {}
    }
    if (c === "panel") setPanel(on);
    else if (c === "stage") setStage(on);
    else if (c === "preview") setPreview(on);
    render();
    return isOn(c);
  }
  function toggle(c) {
    // both on at phone width (a step opened the panel): the tapped one comes to the front
    if (c !== "stage" && narrow() && panelOn() && previewOn()) return set(c, true);
    return set(c, !isOn(c));
  }

  /* Something else closed the last open column (stage nav click, preview
     Esc / ×): bring the 3D stage back so the editor is never empty. */
  function ensureOne() {
    if (is2D()) {
      if (stageOn) setStage(false, true);
      // 2D: the preview (not the 3D stage) comes back when everything else was closed
      if (!panelOn() && !previewOn() && IAS.preview && IAS.preview.open) { try { IAS.preview.open(); } catch (e) {} }
      return;
    }
    if (!panelOn() && !previewOn() && !stageOn) setStage(true, true);
  }

  /* ── UI ───────────────────────────────────────────────────────────── */
  function tip(c) {
    var on = isOn(c);
    if (on && isLast(c)) return NAME[c] + " is the only open column. " + LAST_ONE;
    return (on ? "Hide " : "Show ") + LONG[c] + " (" + KEYS[c] + ")";
  }
  function buildSwitch() {
    if ($("ias-view-switch")) return;
    var bar = $("ias-topbar");
    if (!bar) return;
    var g = document.createElement("div");
    g.id = "ias-view-switch";
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", "Show or hide columns");
    var lbl = document.createElement("span");
    lbl.className = "ias-view-label";
    lbl.textContent = "View";
    lbl.setAttribute("aria-hidden", "true");
    g.appendChild(lbl);
    COLS.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-view-btn";
      b.dataset.col = c;
      b.id = "ias-view-" + c;
      b.innerHTML = ICON[c] + '<span class="ias-view-name">' + NAME[c] + '</span><span class="ias-view-short" aria-hidden="true">' + SHORT[c] + "</span>" + KEYHINT(c);
      b.setAttribute("aria-keyshortcuts", "Alt+" + (COLS.indexOf(c) + 1));
      b.addEventListener("click", function () {
        if (b.getAttribute("aria-disabled") === "true") { toast(LAST_ONE); return; }
        toggle(c);
        remember(); // simplify 2026-12: a choice by hand is kept for this step
      });
      btns[c] = b;
      g.appendChild(b);
    });
    var nav = $("ias-stage-nav");
    if (nav && nav.parentNode === bar) bar.insertBefore(g, nav.nextSibling);
    else bar.appendChild(g);
    buildViewMenu(bar, g);
    adoptPreviewToggle();
  }
  /* Simplify 2026-12: ONE "View" button; the three switches above become its checkable menu
     (role=menu / menuitemcheckbox). A phone (< 700 px) keeps them in the bar as Edit / Preview. */
  function KEYHINT(c) { return '<span class="ias-view-key" aria-hidden="true">' + KEYS[c] + "</span>"; }
  var viewBtn = null;
  function menuMode() { return !phone(); }
  function menuOpen() { return !!(viewBtn && viewBtn.getAttribute("aria-expanded") === "true"); }
  function menuItems() {
    return COLS.map(function (c) { return btns[c]; }).filter(function (b) { return b && b.offsetParent !== null; });
  }
  function setMenu(on, focusFirst) {
    var bar = $("ias-topbar"), g = $("ias-view-switch");
    if (!viewBtn || !bar || !g) return;
    on = !!on && menuMode();
    viewBtn.setAttribute("aria-expanded", on ? "true" : "false");
    bar.classList.toggle("ias-view-open", on);
    if (on) {
      g.style.left = Math.max(8, Math.round(viewBtn.offsetLeft)) + "px";
      render();
      if (focusFirst) { var it = menuItems()[0]; if (it) try { it.focus(); } catch (e) {} }
    }
  }
  function buildViewMenu(bar, g) {
    if ($("ias-view-btn")) return;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "ias-view-btn";
    b.className = "ias-view-menu-btn";
    b.setAttribute("aria-haspopup", "menu");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-controls", "ias-view-switch");
    b.title = "View: show or hide the panel, 3D stage and preview";
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15M15 4.5v15"/></svg><span class="ias-view-menu-txt">View</span>' +
      '<svg class="ias-view-caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    bar.insertBefore(b, g);
    viewBtn = b;
    b.addEventListener("click", function (e) { e.stopPropagation(); setMenu(!menuOpen(), e.detail === 0); });
    b.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setMenu(true, true); }
    });
    g.addEventListener("keydown", function (e) {
      if (!menuOpen()) return;
      var items = menuItems(), i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        var n = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        if (items[n]) items[n].focus();
      } else if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation(); setMenu(false); b.focus();
      } else if (e.key === "Tab") setMenu(false);
    });
    document.addEventListener("mousedown", function (e) {
      if (menuOpen() && !g.contains(e.target) && !b.contains(e.target)) setMenu(false);
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menuOpen()) { setMenu(false); try { b.focus(); } catch (er) {} }
    });
    // a real window resize closes it (resizeStage() fires synthetic resizes with the same width)
    var lastW = window.innerWidth;
    window.addEventListener("resize", function () {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      if (menuOpen()) { var had = g.contains(document.activeElement); setMenu(false); if (had) try { b.focus(); } catch (e) {} }
    });
  }
  // The old top-bar "Preview" button (IAS.preview's toggle, tour target,
  // help-center target) becomes the "Preview" switch: same element, same id.
  function adoptPreviewToggle() {
    var old = $("ias-preview-toggle");
    var g = $("ias-view-switch");
    if (!old || !g || old.parentNode === g) return !!(old && g);
    var mine = btns.preview;
    old.className = "ias-view-btn ias-pv-toggle";
    old.dataset.col = "preview";
    old.innerHTML = mine.innerHTML;
    old.setAttribute("aria-keyshortcuts", "Alt+3 Alt+P");
    old.addEventListener("click", function () { setTimeout(remember, 0); });
    g.replaceChild(old, mine);
    btns.preview = old;
    // IAS.preview already toggles on click; only block the last-column close
    old.addEventListener("click", function (e) {
      if (old.getAttribute("aria-disabled") === "true") {
        e.stopImmediatePropagation();
        e.preventDefault();
        toast(LAST_ONE);
        return;
      }
      // phone width: the panel sheet hides the preview, so this button brings the preview to the front
      if (narrow() && panelOn()) {
        try { IAS.nav.close(); } catch (er) {}
        if (previewOn()) { e.stopImmediatePropagation(); e.preventDefault(); render(); }
      }
    }, true);
    render();
    return true;
  }

  function closer(c, label) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ias-col-close";
    b.dataset.col = c;
    b.innerHTML = '<span aria-hidden="true">×</span> <span class="ias-col-close-txt">' + label + "</span>";
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      if (b.getAttribute("aria-disabled") === "true") { toast(LAST_ONE); return; }
      set(c, false);
      remember();
      var t = c === "stage" || !btns[c] || !btns[c].offsetParent ? viewBtn || btns[c] : btns[c];
      if (t) try { t.focus({ preventScroll: true }); } catch (er) {}
    });
    closers[c] = closers[c] || [];
    closers[c].push(b);
    return b;
  }
  function buildHeads() {
    // Panel: a "Close panel" button in the sub-panel title row (next to the ?)
    var sub = $("ias-subnav");
    if (sub && !sub.querySelector(".ias-col-close")) {
      var b = closer("panel", "Close panel");
      b.classList.add("ias-col-close--panel");
      sub.insertBefore(b, sub.firstChild);
    }
    // 3D stage: a small name tag with its close button, top-right on the stage
    if (!$("ias-stage-head")) {
      var h = document.createElement("div");
      h.id = "ias-stage-head";
      h.className = "ias-col-head";
      var n = document.createElement("span");
      n.className = "ias-col-name";
      n.textContent = "3D stage";
      h.appendChild(n);
      h.appendChild(closer("stage", "Close"));
      closers.stage[0].setAttribute("aria-label", "Close the 3D stage");
      var sc = document.querySelector("a-scene");
      if (sc && sc.parentNode) sc.parentNode.insertBefore(h, sc.nextSibling);
      else document.body.appendChild(h);
    }
    // Preview: its "×" becomes a labelled "Close preview"
    var pv = document.querySelector("#ias-preview-pane .ias-pv-close");
    if (pv && !pv.dataset.iasCol) {
      pv.dataset.iasCol = "1";
      pv.classList.add("ias-col-close");
      pv.innerHTML = '<span aria-hidden="true">×</span> <span class="ias-col-close-txt">Close preview</span>';
      pv.addEventListener("click", function (e) {
        if (pv.getAttribute("aria-disabled") === "true") {
          e.stopImmediatePropagation();
          toast(LAST_ONE);
        }
      }, true);
      closers.preview = [pv];
      // header: "Reader preview ?  × Close preview" first, the device tools after
      var title = pv.parentNode && pv.parentNode.querySelector(".ias-pv-title");
      if (title && title.parentNode === pv.parentNode) title.parentNode.insertBefore(pv, title.nextSibling);
    }
  }

  var leftVar = "";
  function render() {
    var s = state();
    COLS.forEach(function (c) {
      var on = s[c];
      var last = on && isLast(c);
      var b = btns[c];
      if (b) {
        if (menuMode()) {
          // a checkable item of the View menu
          if (b.getAttribute("role") !== "menuitemcheckbox") b.setAttribute("role", "menuitemcheckbox");
          b.setAttribute("aria-checked", on ? "true" : "false");
          b.removeAttribute("aria-pressed");
          b.tabIndex = -1;
        } else {
          if (b.hasAttribute("role")) b.removeAttribute("role");
          b.removeAttribute("aria-checked");
          b.removeAttribute("tabindex");
          b.setAttribute("aria-pressed", on ? "true" : "false");
        }
        // E1: on a phone the panel sheet covers the preview: only the one in front looks pressed
        // (a class, since IAS.preview sets its own button's aria-pressed)
        b.classList.toggle("is-behind", c === "preview" && on && s.panel && narrow());
        if (last) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
        var t = tip(c);
        if (b.title !== t) b.title = t;
        // the visible word is in the name (a phone shows "Edit" for the panel)
        var nm = phone() ? SHORT[c] : NAME[c];
        if (b.getAttribute("aria-label") !== nm) b.setAttribute("aria-label", nm);
      }
      (closers[c] || []).forEach(function (x) {
        if (last) x.setAttribute("aria-disabled", "true"); else x.removeAttribute("aria-disabled");
        var tt = last ? LAST_ONE : "Close " + LONG[c].replace(/^the /, "") + " (" + KEYS[c] + "). Show it again from View in the top bar.";
        if (x.title !== tt) x.title = tt;
        if (c !== "stage") x.setAttribute("aria-label", c === "panel" ? "Close panel" : "Close preview");
      });
    });
    var g = $("ias-view-switch");
    if (g) {
      var role = menuMode() ? "menu" : "group";
      if (g.getAttribute("role") !== role) g.setAttribute("role", role);
      var gl = menuMode() ? "View" : "Show or hide columns";
      if (g.getAttribute("aria-label") !== gl) g.setAttribute("aria-label", gl);
    }
    var body = document.body;
    body.classList.toggle("ias-col-stage-off", !s.stage);
    // simplify 2026-12: the camera timeline belongs to the 3D stage: hidden with it
    body.classList.toggle("ias-simple-tl-off", !s.stage && !is2D());
    body.classList.toggle("ias-col-panel-only", s.panel && !s.stage && !s.preview);
    // Where the preview starts when it replaces the stage: right of the panel
    var left = 0;
    if (s.panel && !s.stage) {
      var sub = $("ias-subnav");
      var r = sub && !sub.hidden ? sub.getBoundingClientRect() : null;
      if (r && r.width < window.innerWidth * 0.8) left = Math.round(r.right);
    }
    var lv = left + "px";
    if (lv !== leftVar) { leftVar = lv; document.documentElement.style.setProperty("--ias-col-left", lv); }
  }

  var was2D = null;
  function changed() {
    if (!ready) return;
    if (was2D !== is2D()) { was2D = is2D(); layoutStep = null; }
    ensureOne();
    render();
    save();
    try { document.dispatchEvent(new CustomEvent("ias:columns", { detail: state() })); } catch (e) {}
  }

  /* ── Keyboard: Alt+1 / Alt+2 / Alt+3 (Option on a Mac) ─────────────── */
  function onKey(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    var i = e.code === "Digit1" ? 0 : e.code === "Digit2" ? 1 : e.code === "Digit3" ? 2 : -1;
    if (i < 0) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    var c = COLS[i];
    if (isLast(c)) { toast(LAST_ONE); return; }
    toggle(c);
    remember();
  }

  /* ── Simplify 2026-12: the layout follows the step (3D articles only) ──
     Title, Write, Visuals, Check, Publish: panel + preview (3D stage and timeline hidden).
     Scene: panel + 3D stage, timeline folded. Camera: panel + 3D stage + timeline.
     A default, applied when the step changes. A region shown or hidden by hand (View menu,
     Alt+1/2/3, the stage's Close, the timeline's ▾/▴) is kept for that step in
     localStorage "ias.simple.layout.<step>". Code that needs the stage (IAS.columns.set) still opens it. */
  var LKEY = "ias.simple.layout.";
  var STEP_LAYOUT = {
    scene: { stage: true, preview: false, timeline: "collapsed" },
    camera: { stage: true, preview: false, timeline: "open" },
  };
  var TEXT_LAYOUT = { stage: false, preview: true, timeline: "collapsed" };
  var layoutStep = null;
  function curStep() {
    try { return IAS.nav && IAS.nav.step ? IAS.nav.step() : null; } catch (e) { return null; }
  }
  function savedLayout(step) {
    try { return JSON.parse(localStorage.getItem(LKEY + step) || "null"); } catch (e) { return null; }
  }
  function stepLayout(step) {
    var d = STEP_LAYOUT[step] || TEXT_LAYOUT, m = savedLayout(step) || {}, out = {};
    ["stage", "preview", "timeline"].forEach(function (k) { out[k] = m[k] !== undefined ? m[k] : d[k]; });
    return out;
  }
  function tlCollapsed() {
    try { return IAS.timeline && IAS.timeline.isCollapsed ? IAS.timeline.isCollapsed() : null; } catch (e) { return null; }
  }
  function applyStep(force) {
    if (!ready || is2D()) return;
    var step = curStep();
    if (!step || (step === layoutStep && !force)) return; // no panel open: leave the layout alone
    layoutStep = step;
    var L = stepLayout(step);
    var wide = !narrow(); // a phone: Panel and Preview take turns there, the step does not choose
    if (wide && L.preview && !previewOn() && IAS.preview && IAS.preview.open) { try { IAS.preview.open(); } catch (e) {} }
    if (L.stage !== stageOn) setStage(L.stage, true);
    if (wide && !L.preview && previewOn() && (panelOn() || stageOn) && IAS.preview && IAS.preview.close) { try { IAS.preview.close(); } catch (e) {} }
    if (L.stage && IAS.timeline && IAS.timeline.setCollapsed) {
      var c = L.timeline !== "open";
      if (tlCollapsed() !== c) { try { IAS.timeline.setCollapsed(c); } catch (e) {} }
    }
    render();
  }
  // a region was shown or hidden by hand: keep it for the current step
  function remember() {
    if (!ready || is2D()) return;
    var step = curStep();
    if (!step) return;
    layoutStep = step;
    var m = savedLayout(step) || {};
    m.stage = stageOn;
    if (!narrow()) m.preview = previewOn();
    var tc = tlCollapsed();
    if (stageOn && tc !== null) m.timeline = tc ? "collapsed" : "open";
    try { localStorage.setItem(LKEY + step, JSON.stringify(m)); } catch (e) {}
  }

  /* A camera path is recording while the stage is hidden: show it. */
  function watchRecording() {
    setInterval(function () {
      if (stageOn) return;
      try {
        var el = document.querySelector("[camera-movement-recorder]");
        var rec = el && el.components && el.components["camera-movement-recorder"];
        if (rec && rec.isRecording) {
          setStage(true, true);
          changed();
          toast("3D stage shown: a camera path is recording.");
        }
      } catch (e) {}
    }, 700);
  }

  function restore() {
    var p = load();
    if (!p) return;
    if (p.lastStage) lastStage = p.lastStage;
    if (p.preview && !previewOn() && IAS.preview) { try { IAS.preview.open(); } catch (e) {} }
    if (p.panel === false && panelOn()) { try { IAS.nav.close(); } catch (e) {} }
    else if (p.panel === true && !panelOn()) setPanel(true);
    if (p.stage === false && (panelOn() || previewOn())) setStage(false, true);
  }

  /* E1 (journalist panel): on a phone the editor sheet hides the article. After a Save in an edit
     window, offer "See my article" (the Preview), so nobody writes three sections without seeing one. */
  function dialogOpen() {
    return !!document.querySelector(".modal-overlay.active, .ias2de:not([hidden]), .iap-ov");
  }
  function watchSaves() {
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b || !narrow()) return;
      if (!/^\s*(Save|Save changes|Save section|Done)\s*$/i.test(b.textContent || "")) return;
      if (!b.closest(".modal-overlay, .ias2de, [role=dialog]")) return;
      setTimeout(function () {
        if (!narrow() || dialogOpen() || (previewOn() && !panelOn()) || !IAS.toast) return;
        try { if (IAS.toast.clear) IAS.toast.clear(/^Saved\. See /); } catch (er) {}
        IAS.toast("Saved. See how it looks for readers.", {
          kind: "success",
          timeout: 7000,
          action: { label: "See my article", ariaLabel: "See my article (Preview)", onClick: function () { set("preview", true); } },
        });
      }, 450);
    }, true);
  }

  function init() {
    buildSwitch();
    buildHeads();
    watchSaves();
    document.addEventListener("ias:navchange", function (e) {
      var d = (e && e.detail) || {};
      if (d.stage) lastStage = d.stage;
      changed();
      applyStep();
    });
    // the timeline's ▾ / ▴ by hand (IAS.timeline fires it)
    document.addEventListener("ias:timeline-user", function () { remember(); });
    // another article (template, Open…, Blank): its step gets the step's layout again
    ["ias:project-loaded", "ias:change"].forEach(function (ev) {
      window.addEventListener(ev, function (e) {
        if (ev === "ias:change" && !(e && e.detail && e.detail.source === "template")) return;
        layoutStep = null;
        setTimeout(function () { applyStep(); }, 300);
      });
    });
    // IAS.preview has no event: watch its body class / button state
    if (typeof MutationObserver === "function") {
      new MutationObserver(function () { changed(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", render);
    // ias-story.js (preview) mounts after us: pick up its toggle and pane
    var tries = 0;
    (function late() {
      var ok = adoptPreviewToggle();
      buildHeads();
      if ((!ok || !closers.preview) && ++tries < 40) { setTimeout(late, 150); return; }
      ready = true;
      try { restore(); } catch (e) {}
      was2D = is2D();
      try { applyStep(true); } catch (e) {}
      render();
      save();
      watchRecording();
    })();
    render();
  }

  IAS.columns = {
    state: state,
    set: set,
    toggle: toggle,
    isOn: isOn,
    /** Simplify 2026-12: the regions a step shows ({ stage, preview, timeline }), and re-apply them now. */
    stepLayout: stepLayout,
    applyStep: function () { applyStep(true); },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== J2-11 / J1-10: dialogs open at the top ===== */
try {
(function () {
  // A dialog reopened for another section kept the scroll position of the last one ("opens scrolled
  // halfway"). When a .modal-overlay becomes active, its dialog and the scrolling boxes in it start at the
  // top; jumps to a placeholder (Check, Fix placeholders) happen after this, so they still work.
  function watch() {
    var seen = new WeakMap();
    var mo = new MutationObserver(function (recs) {
      recs.forEach(function (r) {
        var m = r.target;
        if (!m.classList || !m.classList.contains("modal-overlay")) return;
        var on = m.classList.contains("active");
        if (on && !seen.get(m)) {
          [m].concat(Array.prototype.slice.call(m.querySelectorAll(".modal-dialog, .modal-content, .modal-body, .ias-an-grid"))).forEach(function (n) { if (n.scrollTop) n.scrollTop = 0; });
        }
        seen.set(m, on);
      });
    });
    mo.observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true });
  }
  if (document.body) watch();
  else document.addEventListener("DOMContentLoaded", watch);
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
