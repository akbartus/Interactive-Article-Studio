/* ias-first-article.js — "Your first article" checklist + pinned Title card editor (editor only).
 * Plain JavaScript, classic script, window.IAS. Nothing here reaches exported articles.
 *
 * 1. Checklist card at the top of the left panel (inside #ias-subnav, above the tabs; never a modal,
 *    the preview stays visible): 1 Title & picture · 2 Write your sections · 3 Add visuals (optional;
 *    3D last) · 4 Check · 5 Publish. States come from IAS.nav.article() (ias-core.js): done / to do /
 *    "to replace" (template words and pictures). Step 4 uses IAS.check.summary() when the pre-publish
 *    check is loaded (fallback: the studio's own count) and its click IAS.check.open().
 *    Collapses to one line ("3 of 5"), can be hidden; both remembered per project (project data
 *    "firstArticle", via SceneManager capture/restore); Help › "Your first article" shows it again.
 * 2. Title card row pinned at the top of Story › Article: Headline, Summary, Byline, Title picture
 *    (thumbnail, Change picture… / Remove picture, drop a file, description) and Style (link to
 *    Publish › Brand › Story look). Same data as Brand: section 1 with iasTitleCard (title, content
 *    paragraphs) and sec.tc.media (IAS.articleDesign / IAS.pictures2d). The title card's own row in
 *    the section list is hidden (it is pinned here instead).
 * 3. Start: Blank, Template and AI draft land here. Blank = panel + preview, no 3D stage, cursor in
 *    Headline. The 3D stage comes back when the article gets a 3D section.
 *
 *   IAS.firstArticle.show() / hide() / collapse(bool) / refresh()
 *   IAS.firstArticle.openTitle({focus})    open the Title card row (Title step)
 *   IAS.firstArticle.startBlank()          called by the start screen (ias-start.js)
 *   IAS.firstArticle.landed(kind)          "blank" | "template" | "draft"
 *   IAS.firstArticle.choice()              how this article was started in this session (or null)
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.firstArticle) return;

  /* ── helpers ── */
  function $(id) { return document.getElementById(id); }
  function h(tag, a, kids) {
    var e = document.createElement(tag);
    if (a) Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c != null && c !== false) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function secs() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function titleSec() { var s = secs()[0]; return s && s.iasTitleCard ? s : null; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
    try { if (typeof W.showNotification === "function") W.showNotification(msg, kind || "info"); } catch (e) {}
  }
  function article() { try { return IAS.nav && IAS.nav.article ? IAS.nav.article() : null; } catch (e) { return null; } }
  function narrow() { return W.innerWidth < 600; }
  function changed(label) {
    try { if (typeof W.updateSectionsList === "function") W.updateSectionsList(); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { W.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "first-article" } })); } catch (e) {}
    if (label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
    try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
    schedule();
  }

  /* ── per-project state (saved with the project: data.firstArticle) ── */
  var st = { dismissed: false, collapsed: null }; // collapsed null = automatic: one line (New Design 2026-11)
  var startChoice = null; // "blank" | "template" | "draft" (this session)
  // One line by default ("2 of 5 done · To do: …  Show steps"); the full list only when asked for.
  // The step bar at the top already shows ✓ / to do, so the card no longer eats the panel.
  function isCollapsed() { return st.collapsed == null ? true : !!st.collapsed; }
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasFirstArticle) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { if (d && typeof d === "object") d.firstArticle = { dismissed: !!st.dismissed, collapsed: st.collapsed }; } catch (e) {}
      return d;
    };
    proto.restoreScene = function (data) {
      var r = res.apply(this, arguments);
      try {
        if (data && data.firstArticle && typeof data.firstArticle === "object") {
          st = { dismissed: !!data.firstArticle.dismissed, collapsed: data.firstArticle.collapsed == null ? null : !!data.firstArticle.collapsed };
        } else if (data && typeof data === "object" && "articleStructure" in data && "entities" in data) {
          // a project from before the checklist: the one-line progress, not the full card
          var n = (data.articleStructure && data.articleStructure.sections || []).length;
          st = { dismissed: false, collapsed: n ? true : null };
        }
        schedule();
      } catch (e) { console.warn("[IAS.firstArticle] restore", e); }
      return r;
    };
    proto.__iasFirstArticle = true;
    return true;
  }

  /* ── styles ── */
  var CSS = [
    "body.ias-article-2d #ias-view-stage{display:none!important}",
    // top bar: Scene / Camera are full numbered steps of a 3D article (hidden in a 2D article)
    "#ias-stage-nav button.ias-step-sub[hidden]{display:none}",
    // only ✓ (done) and • (to replace) on the steps: an empty ring on every step was noise
    "#ias-stage-nav button[data-step] .ias-stage-status[data-state=empty]{display:none}",
    // seven pills (with the 3D sub-steps) must still fit the 1280 px top bar
    "@media (max-width:1366px){#ias-stage-nav button[data-step]{gap:4px;padding:0 9px}#ias-stage-nav button[data-step] .ias-stage-status{width:13px;height:13px}}",
    // with the 3D sub-steps the bar needs the room for the project name: the checklist shows the states
    "@media (max-width:1366px){#ias-stage-nav.ias-steps-3d button[data-step] .ias-stage-status{display:none}}",
    "@media (max-width:1180px){#ias-stage-nav.ias-steps-3d button[data-step]{padding:0 7px;font-size:12.5px}}",
    // checklist card
    "#ias-fa{margin:2px 0 10px;padding:10px 12px 8px;background:var(--surface,#fbf8f2);border:1px solid var(--rule,#d9d1c3);border-radius:10px;font:13px/1.4 var(--font-ui,system-ui,sans-serif);color:var(--ink,#1b1a17)}",
    "#ias-fa[hidden]{display:none}",
    "#ias-fa .fa-top{display:flex;align-items:center;gap:6px}",
    "#ias-fa .fa-tag{font:700 10.5px/1.2 var(--font-ui,system-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--accent-hover,#b8361f);margin:0;flex:1 1 auto;min-width:0}",
    "#ias-fa .fa-x,#ias-fa .fa-fold{flex:none;width:auto;margin:0;padding:2px 8px;height:24px;border:1px solid var(--rule,#d9d1c3);border-radius:999px;background:transparent;color:var(--text-2,#3d3830);font:600 11.5px/1 var(--font-ui,system-ui);cursor:pointer;text-transform:none;letter-spacing:0}",
    "#ias-fa .fa-x:hover,#ias-fa .fa-fold:hover{border-color:var(--ink,#1b1a17);color:var(--ink,#1b1a17)}",
    "#ias-fa .fa-bar{height:5px;background:var(--paper-3,#e7dfd1);border-radius:4px;overflow:hidden;margin:7px 0 6px}",
    "#ias-fa .fa-bar i{display:block;height:100%;background:var(--ok,#3a7d4f);border-radius:4px;transition:width .3s}",
    "#ias-fa ol{list-style:none;margin:0;padding:0}",
    "#ias-fa li{margin:0}",
    "#ias-fa .fa-step{display:flex;gap:9px;align-items:flex-start;width:100%;margin:0;padding:6px 6px;border:0;border-radius:8px;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer;text-transform:none;letter-spacing:0;box-shadow:none}",
    "#ias-fa .fa-step:hover{background:var(--paper-2,#f1ebe0)}",
    "#ias-fa .fa-step:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:1px}",
    "#ias-fa li.is-next .fa-step{background:var(--accent-soft,#fbe9e4);box-shadow:inset 0 0 0 1.5px var(--accent-hover,#b8361f)}",
    "#ias-fa .fa-n{flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font:700 11.5px/1 var(--font-ui,system-ui);border:1.5px solid var(--ink,#1b1a17);margin-top:1px}",
    "#ias-fa li.is-done .fa-n{background:var(--ok,#3a7d4f);border-color:var(--ok,#3a7d4f);color:#fff}",
    "#ias-fa li.is-partial .fa-n{background:color-mix(in srgb,var(--ochre,#c99a2e) 20%,var(--surface,#fff));border-color:var(--ochre,#b07d12)}",
    "#ias-fa li.is-next .fa-n{background:var(--accent-hover,#b8361f);border-color:var(--accent-hover,#b8361f);color:#fff}",
    "#ias-fa .fa-t{display:flex;flex-direction:column;min-width:0;flex:1 1 auto}",
    "#ias-fa .fa-t b{font-weight:650;display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
    "#ias-fa .fa-t small{color:var(--text-muted,#6b6358);font-size:12px;line-height:1.35;overflow-wrap:anywhere}",
    "#ias-fa .fa-chip{font:600 10.5px/1.5 var(--font-ui,system-ui);padding:0 6px;border-radius:999px;border:1px solid var(--rule,#d9d1c3);color:var(--text-muted,#6b6358);white-space:nowrap}",
    "#ias-fa .fa-chip.is-done{border-color:var(--ok,#3a7d4f);color:var(--ok-ink,#2d6640)}",
    "#ias-fa .fa-chip.is-partial{border-color:var(--ochre,#b07d12);color:var(--text,#7a560b);background:color-mix(in srgb,var(--ochre,#c99a2e) 18%,var(--surface,#fff))}",
    "#ias-fa .fa-next{margin:6px 2px 0;font-size:12px;color:var(--text-2,#3d3830)}",
    "#ias-fa .fa-next b{font-weight:650}",
    // collapsed: one line
    "#ias-fa.is-collapsed{padding:6px 8px 6px 12px}",
    "#ias-fa.is-collapsed .fa-line{display:flex;align-items:center;gap:8px;min-width:0}",
    "#ias-fa .fa-line{display:none}",
    "#ias-fa.is-collapsed .fa-top,#ias-fa.is-collapsed .fa-bar,#ias-fa.is-collapsed ol,#ias-fa.is-collapsed .fa-next{display:none}",
    "#ias-fa .fa-open{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;width:auto;margin:0;padding:2px 0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;text-transform:none;letter-spacing:0;box-shadow:none}",
    "#ias-fa .fa-open .fa-mini{flex:0 0 54px;height:5px;background:var(--paper-3,#e7dfd1);border-radius:4px;overflow:hidden}",
    "#ias-fa .fa-open .fa-mini i{display:block;height:100%;background:var(--ok,#3a7d4f)}",
    "#ias-fa .fa-open span.fa-l{min-width:0;font-size:12.5px;line-height:1.35}",
    "#ias-fa .fa-open .fa-show{flex:none;margin-left:auto;font:600 12px/1 var(--font-ui,system-ui);color:var(--accent-2-ink,#1f6e79);text-decoration:underline;text-underline-offset:2px}",
    "#ias-fa .fa-line .fa-x{min-width:32px;min-height:32px}",
    "#ias-subnav.ias-fa-open .ias-guide-hint{display:none}",
    // the hint under the tabs can carry two buttons: the text keeps a readable width
    "#ias-subnav .ias-guide-hint:has(> button:not([hidden]) ~ button:not([hidden])){flex-wrap:wrap}",
    "#ias-subnav .ias-guide-hint:has(> button:not([hidden]) ~ button:not([hidden])) .ias-guide-hint-text{flex:1 1 100%}",
    // title card row
    "#ias-fa-tc{margin:0 0 14px;background:var(--surface,#fbf8f2);border:1px solid var(--rule,#d9d1c3);border-radius:10px;font:13px/1.4 var(--font-ui,system-ui,sans-serif)}",
    "#ias-fa-tc .tc-head{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:10px 12px;border:0;border-radius:10px;background:transparent;color:var(--ink,#1b1a17);text-align:left;font:inherit;cursor:pointer;text-transform:none;letter-spacing:0;box-shadow:none}",
    "#ias-fa-tc .tc-head:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:-2px}",
    "#ias-fa-tc .tc-head .tc-name{font:600 15px/1.2 var(--font-display,Georgia,serif);flex:none}",
    "#ias-fa-tc .tc-head .tc-sum{flex:1 1 auto;min-width:0;color:var(--text-muted,#6b6358);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#ias-fa-tc .tc-head .tc-car{flex:none;transition:transform .15s}",
    "#ias-fa-tc.is-open .tc-head .tc-car{transform:rotate(90deg)}",
    "#ias-fa-tc .tc-body{padding:0 12px 12px}",
    "#ias-fa-tc .tc-body[hidden]{display:none}",
    "#ias-fa-tc label.tc-l{display:block;font:600 11px/1.3 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#6b6358);margin:10px 0 4px}",
    "#ias-fa-tc input.tc-in,#ias-fa-tc textarea.tc-in{display:block;width:100%;box-sizing:border-box;margin:0;border:1px solid var(--rule,#d9d1c3);border-radius:8px;padding:8px 10px;font:14px/1.35 var(--font-ui,system-ui);background:var(--surface,#fff);color:var(--ink,#1b1a17)}",
    "html:not([data-theme=dark]) #ias-fa-tc input.tc-in,html:not([data-theme=dark]) #ias-fa-tc textarea.tc-in{background:#fff}",
    "@media (prefers-color-scheme:dark){html:not([data-theme=light]) #ias-fa-tc input.tc-in,html:not([data-theme=light]) #ias-fa-tc textarea.tc-in{background:var(--paper,#17161a)}}",
    "html[data-theme=dark] #ias-fa-tc input.tc-in,html[data-theme=dark] #ias-fa-tc textarea.tc-in{background:var(--paper,#17161a)}",
    "#ias-fa-tc input.tc-head-in{font:600 16px/1.3 var(--font-display,Georgia,serif)}",
    "#ias-fa-tc textarea.tc-in{min-height:54px;resize:vertical}",
    "#ias-fa-tc .tc-in.is-ph{border-color:var(--ochre,#b07d12)!important}",
    "#ias-fa-tc .tc-pic{display:flex;gap:10px;align-items:center;padding:6px;margin:0 -6px;border-radius:8px;border:1.5px dashed transparent}",
    "#ias-fa-tc .tc-pic.is-over{border-color:var(--ink,#1b1a17);background:var(--surface,#fff)}",
    "#ias-fa-tc .tc-thumb{flex:none;width:96px;height:64px;border-radius:8px;background:var(--paper-3,#e7dfd1) center/cover no-repeat;display:grid;place-items:center;color:var(--text-muted,#6b6358);font-size:11px;text-align:center;overflow:hidden}",
    "#ias-fa-tc .tc-acts{display:flex;flex-direction:column;gap:6px;min-width:0}",
    "#ias-fa-tc .tc-acts button,#ias-fa-tc .tc-link{width:auto;margin:0;padding:5px 10px;font:600 12.5px/1.2 var(--font-ui,system-ui);border-radius:7px;cursor:pointer;text-transform:none;letter-spacing:0}",
    "#ias-fa-tc .tc-acts .tc-change{background:var(--ink,#1b1a17);color:var(--paper,#fbf8f2);border:1px solid var(--ink,#1b1a17)}",
    "#ias-fa-tc .tc-acts .tc-remove{background:transparent;color:var(--ink,#1b1a17);border:1px solid var(--rule,#d9d1c3)}",
    "#ias-fa-tc .tc-hint{font-size:12px;color:var(--text-muted,#6b6358);margin:6px 0 0;line-height:1.4}",
    "#ias-fa-tc .tc-ph-note{color:var(--text,#7a560b);font-weight:600}",
    "#ias-fa-tc .tc-style{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    "#ias-fa-tc .tc-link{background:transparent;border:1px solid var(--rule,#d9d1c3);color:var(--ink,#1b1a17)}",
    "#ias-fa-tc .tc-styles{display:flex;flex-direction:column;gap:4px;margin:0 0 8px}",
    "#ias-fa-tc .tc-style-opt{display:block;width:100%;margin:0;padding:7px 10px;min-height:36px;text-align:left;border:1px solid var(--rule,#d9d1c3);border-radius:8px;background:var(--surface,#fbf8f2);color:var(--ink,#1b1a17);font:500 13px/1.3 var(--font-ui,system-ui);cursor:pointer;text-transform:none;letter-spacing:0;box-shadow:none;transform:none}",
    "#ias-fa-tc .tc-style-opt:hover{border-color:var(--ink,#1b1a17);background:var(--paper-2,#f1ebe0)}",
    "#ias-fa-tc .tc-style-opt.is-on{border:2px solid var(--ink,#1b1a17);font-weight:650;padding:6px 9px}",
    "#ias-fa-tc .tc-style-opt.is-on::before{content:'✓ '}",
    "#ias-fa-tc .tc-style-opt:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:1px}",
    "#ias-fa-tc .tc-alt.is-nudge{border-color:var(--ochre,#b07d12);box-shadow:0 0 0 2px color-mix(in srgb,var(--ochre,#c99a2e) 45%,transparent)}",
    // Title step: the title card is the whole panel, always open
    "body.ias-step-title #ias-fa-tc .tc-head{pointer-events:none}",
    "body.ias-step-title #ias-fa-tc .tc-head .tc-car{display:none}",
    // the title card's own row in the list: it is pinned above instead
    "#sections-list .project-list-item.ias-fa-tcrow{display:none}",
    "#sections-list .ias-fa-noup{display:none!important}",
    // section dialog: note for the title card
    "#article-section-modal .ias-fa-modalnote{margin:-4px 0 10px;font-size:12.5px;color:var(--text-muted,#6b6358)}",
    "#article-section-modal .ias-fa-modalnote button{width:auto;margin:0 0 0 4px;padding:2px 8px;font-size:12px}",
  ].join("\n");
  function addStyle() {
    if ($("ias-fa-css")) return;
    var s = h("style", { id: "ias-fa-css" });
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ═════════════ 1. Checklist ═════════════ */
  var STEP_TXT = [
    { id: "title", label: "Title" },
    { id: "write", label: "Write your sections" },
    { id: "visuals", label: "Add visuals", optional: true },
    { id: "scene", label: "Build the 3D scene", only3D: true },
    { id: "camera", label: "Camera path", only3D: true },
    { id: "check", label: "Check" },
    { id: "publish", label: "Publish" },
  ];
  // a 3D article has 7 steps (3D scene + Camera path), a 2D article 5: the same list as the top bar
  function stepList() { var three = is3DArticle(); return STEP_TXT.filter(function (s) { return three || !s.only3D; }); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function stepInfo(a) {
    var t = a.title, w = a.write, v = a.visuals, c = a.check;
    var three = is3DArticle();
    var ss = {};
    try { ss = IAS.nav.stepStates() || {}; } catch (e) {}
    var sec3 = has3D();
    // 3D scene: done = a 3D scene section AND something on the stage
    var sceneState = sec3 && ss.scene === "done" ? "done" : sec3 || ss.scene === "done" || ss.scene === "partial" ? "partial" : "empty";
    var camState = ss.camera === "done" ? "done" : ss.camera === "partial" ? "partial" : "empty";
    var issues = [];
    if (c.placeholders) issues.push(c.placeholders + (c.placeholders === 1 ? " [bracketed] word" : " [bracketed] words") + " to replace");
    if (c.missingAlt) issues.push(plural(c.missingAlt, "picture") + " without description");
    if (c.emptySections) issues.push(plural(c.emptySections, "empty section"));
    if (c.byline === false) issues.push("no byline");
    return {
      title: {
        state: t.state,
        why: t.why,
        headline: t.headline,
        hint: t.state === "done" ? "“" + t.headline.slice(0, 60) + "”" + (t.picture ? " · with a picture" : " · no picture (optional)")
          : t.state === "partial" ? (t.why || "Replace the template's headline") + ". Headline, summary, byline, picture."
          : t.headline ? (t.why || "Add the one-line summary") + "."
          : "Headline and a one-line summary (byline and picture are optional)",
      },
      write: {
        state: w.state,
        hint: !w.count ? "Type or paste your story into a text section."
          : w.state === "partial" ? plural(w.toReplace, "section") + " of " + w.count + " still " + (w.toReplace === 1 ? "needs" : "need") + " your words."
          : w.state === "empty" ? "Your sections are still empty."
          : plural(w.count, "section") + " so far.",
      },
      visuals: {
        state: v.state === "empty" ? "optional" : v.state,
        toReplace: v.state === "partial" ? v.toReplace : 0,
        hint: v.state === "partial" ? plural(v.toReplace, "visual") + " still " + (v.toReplace === 1 ? "needs" : "need") + " your picture or your caption."
          : v.count ? plural(v.count, "visual") + ". Add more: picture, chart, quote, map…"
          : three ? "Optional: picture, chart, quote, map… (the 3D scene is the next step)" : "Optional: picture, picture with notes, chart, quote, before/after, map",
      },
      scene: {
        state: sceneState,
        hint: !sec3 ? "Add the 3D scene to the article (+ Add section › 3D scene), then put models or 3D scans on the stage."
          : sceneState === "done" ? "Your scene has a 3D section and objects on the stage."
          : "Put models, 3D scans or pictures on the stage (Scene step).",
      },
      camera: {
        state: camState,
        hint: camState === "done" ? "Camera path made. The camera moves as readers scroll."
          : camState === "partial" ? "Points placed: save them as a camera path."
          : "Make a camera path: how the camera moves while readers scroll.",
      },
      check: {
        state: c.state,
        ran: !!c.ran,
        toFix: c.toFix || 0,
        hint: c.state === "done" ? "Checked: nothing left to fix."
          : issues.length ? issues.join(" · ")
          : c.ran && c.toFix ? plural(c.toFix, "thing") + " to fix before publishing."
          : "Not checked yet: it finds leftover [bracketed] words, pictures without descriptions and empty sections.",
      },
      publish: {
        state: a.publish.state,
        hint: a.publish.state === "done" ? "Published. You can publish again after changes." : "Download for your website, or copy the embed code.",
      },
    };
  }
  function nextStep(info) {
    if (info.title.state !== "done") return "title";
    if (info.write.state !== "done") return "write";
    if (info.visuals.state === "partial") return "visuals";
    if (info.scene && is3DArticle() && info.scene.state !== "done") return "scene";
    if (info.camera && is3DArticle() && info.camera.state !== "done") return "camera";
    if (info.check.state !== "done") return "check";
    if (info.publish.state !== "done") return "publish";
    return null;
  }
  var NEXT_TEXT = {
    title: "Write your headline",
    write: "Write your sections",
    visuals: "Add your own pictures and captions",
    scene: "Build the 3D scene",
    camera: "Make the camera path",
    check: "Run the check",
    publish: "Publish",
  };
  function nextText(nx, info) {
    if (nx === "title" && info.title.state === "partial") return /picture/i.test(info.title.why || "") ? (titleIsSample() ? "Sample picture still in use" : "Replace the title picture") : "Make the title yours";
    if (nx === "title" && info.title.state === "empty" && info.title.headline) return "Add the one-line summary";
    if (nx === "write" && info.write.state === "partial") return "Make the sections yours";
    // A1: after the check has run, say what is left instead of "Run the check" again
    if (nx === "check" && info.check.ran) return info.check.toFix ? "Fix " + plural(info.check.toFix, "thing") + " in Check" : "Open Check again";
    // (plain words, J2: "Make the visuals yours" was hard to understand)
    if (nx === "visuals" && info.visuals.toReplace) return "Add your own picture and caption (" + info.visuals.toReplace + " left)";
    return NEXT_TEXT[nx];
  }
  // the title picture is a library sample (IAS.check.summary().samplePictures, ias-check.js)
  function titleIsSample() {
    try {
      var l = (IAS.check && IAS.check.summary && IAS.check.summary().samplePictures) || [];
      return l.some(function (x) { return x && x.section === 0 && x.key === "tc"; });
    } catch (e) { return false; }
  }
  function doneCount(info) {
    var n = 0;
    stepList().forEach(function (s) { if (info[s.id].state === "done") n++; });
    return n;
  }
  function openPublishDialog() {
    try { if (IAS.guide && IAS.guide.openPublish) return IAS.guide.openPublish(); } catch (e) {}
    try { IAS.nav.go("publish", "export"); } catch (e) {}
  }
  function runStep(id) {
    var a = article();
    if (id === "title") return IAS.nav.go("title");
    if (id === "write") {
      IAS.nav.go("write");
      if (a && !a.write.count && typeof W.openArticleSectionModal === "function") {
        try { if (IAS.guide && IAS.guide.markNew) IAS.guide.markNew("article-section-modal"); } catch (e) {}
        W.openArticleSectionModal(-1);
      } else focusList();
      return;
    }
    if (id === "visuals") return IAS.nav.go("visuals");
    if (id === "scene" || id === "camera") return IAS.nav.go(id);
    if (id === "check") return IAS.nav.go("check");
    if (id === "publish") return openPublishDialog();
  }
  function focusList() {
    setTimeout(function () {
      var l = $("sections-list");
      var row = l && l.querySelector(".project-list-item:not(.ias-fa-tcrow)");
      if (row && row.scrollIntoView) try { row.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }, 80);
  }

  var card = null;
  function buildCard() {
    if (card) return card;
    card = h("section", { id: "ias-fa", "aria-labelledby": "ias-fa-tag" });
    return card;
  }
  var lastKey = "";
  // Simplify pass 2026-12 (a2): ONE guidance strip at the top of the left panel. One sentence
  // ("Next: replace the sample words · 51 left") + one button; "n of m steps" opens the full
  // checklist as a popover; × hides it (Help › Your first article brings it back, as before).
  // The Story hint and the 3D stage card no longer repeat it (ias-studio-tools.js, ias-simple-a2.css).
  var popOpen = false;
  var STEP_NAME = { title: "Title", write: "Write", visuals: "Visuals", scene: "Scene", camera: "Camera", check: "Check", publish: "Publish" };
  // an empty-state card on screen already offers this action: the strip then shows only progress
  var EMPTY_SAME = { title: /headline/i, "add-text": /add a text section/i };
  function emptyOffers(key) {
    var re = EMPTY_SAME[key];
    if (!re) return false;
    var bs = document.querySelectorAll(".ias-empty button, .ias-pv-empty button");
    for (var i = 0; i < bs.length; i++) if (bs[i].getClientRects().length && re.test(bs[i].textContent || "")) return true;
    return false;
  }
  function focusField(id) {
    var x = $(id);
    if (x) { x.focus(); try { if (x.select && /\[[^\]]{1,80}\]/.test(x.value)) x.select(); } catch (e) {} }
  }
  // what the strip says now: { say, label, run, key, progress, done, total, step } (null: no article)
  function nextMsg(o) {
    o = o || {};
    var a = article();
    if (!a) return null;
    if (st.dismissed) return { hidden: true };
    var info = stepInfo(a), nx = nextStep(info), n = doneCount(info), total = stepList().length;
    var cur = "";
    try { cur = (IAS.nav && IAS.nav.step && IAS.nav.step()) || ""; } catch (e) {}
    var m = { step: nx, done: n, total: total, progress: n + " of " + total + " steps done", say: "", label: "", run: null, key: "" };
    if (!nx) { m.say = "All " + total + " steps done. Publish again after changes."; return m; }
    var ph = [];
    try { ph = (IAS.check && IAS.check.placeholderTexts && IAS.check.placeholderTexts()) || []; } catch (e) {}
    var here = !o.card && cur === nx;
    if (ph.length && cur !== "check" && /^(title|write|visuals)$/.test(nx) && IAS.check && IAS.check.fixPlaceholders && IAS.check.fixPlaceholders.start) {
      m.say = "Next: replace the sample " + (ph.pictures && !ph.words ? "pictures" : ph.pictures ? "words and pictures" : "words") + " · " + ph.length + " left";
      m.key = "fixph";
      m.label = "Go to the first one";
      m.run = function () { IAS.check.fixPlaceholders.start(); };
    } else {
      var t = nextText(nx, info);
      m.say = "Next: " + t.charAt(0).toLowerCase() + t.slice(1);
      m.key = nx;
      if (nx === "title") {
        if (!here) { m.label = "Go to Title"; m.run = function () { runStep("title"); }; }
        else if (info.title.state === "empty") {
          var dek = !!info.title.headline;
          m.label = dek ? "Type the summary" : "Type the headline";
          m.run = function () { runStep("title"); setTimeout(function () { focusField(dek ? "ias-fa-dek" : "ias-fa-headline"); }, 60); };
        }
      } else if (nx === "write" && !a.write.count) {
        m.key = "add-text";
        m.label = "Add a text section";
        m.run = function () { runStep("write"); };
      } else if (nx === "check") {
        if (!here) { m.label = "Run the check"; m.run = function () { runStep("check"); }; }
      } else if (nx === "publish") {
        if (!here) { m.label = "Publish…"; m.run = openPublishDialog; } // on the Publish step its own Publish… is the one button
      } else if (!here) {
        m.label = "Go to " + STEP_NAME[nx];
        m.run = function () { runStep(nx); };
      }
    }
    if (!o.card && emptyOffers(m.key)) { m.say = ""; m.label = ""; m.run = null; m.quiet = true; }
    return m;
  }
  function renderCard() {
    var sub = $("ias-subnav");
    if (!sub) return;
    var c = buildCard();
    var a = article();
    if (!a || st.dismissed) {
      c.hidden = true;
      sub.classList.remove("ias-fa-open");
      sub.classList.remove("ias-next-on");
      if (popOpen) setPop(false, true);
      if (c.parentNode !== sub) place(sub, c);
      return;
    }
    var info = stepInfo(a), nx = nextStep(info), n = doneCount(info);
    var m = nextMsg() || {};
    var onCheck = false;
    try { onCheck = IAS.nav && IAS.nav.step && IAS.nav.step() === "check"; } catch (e) {}
    var key = JSON.stringify([info, nx, popOpen, m.say, m.label, m.progress, is3DArticle(), onCheck]);
    c.hidden = false;
    sub.classList.remove("ias-fa-open");
    sub.classList.add("ias-next-on");
    c.classList.add("is-collapsed", "ias-next-strip");
    c.classList.toggle("is-pop", popOpen);
    c.classList.toggle("is-quiet", !m.say); // progress only (an empty-state card on screen offers the action)
    place(sub, c);
    if (key === lastKey) return;
    lastKey = key;
    var hadFocus = c.contains(document.activeElement) ? document.activeElement.getAttribute("data-fk") : null;
    c.textContent = "";
    var list = stepList(), total = list.length;
    var pct = Math.round((n / total) * 100) + "%";
    // the strip: one sentence, one button, the steps link, ×
    var go = m.label ? h("button", { type: "button", class: "fa-go", "data-fk": "go", onclick: function () { if (popOpen) setPop(false, true); if (m.run) m.run(); } , text: m.label }) : null;
    c.appendChild(h("div", { class: "fa-line" }, [
      m.say ? h("p", { class: "fa-say", id: "ias-fa-say", text: m.say }) : null,
      h("div", { class: "fa-row" }, [
        go,
        h("button", { type: "button", class: "fa-open", "data-fk": "open", "aria-expanded": popOpen ? "true" : "false", "aria-controls": "ias-fa-pop", title: "Show all " + total + " steps",
          onclick: function () { setPop(!popOpen); } }, [
          h("span", { class: "fa-mini", "aria-hidden": "true" }, [h("i", { style: "width:" + pct })]),
          h("span", { class: "fa-l", text: m.say ? n + " of " + total + " steps" : n + " of " + total + " steps done" }),
          h("span", { class: "fa-car", "aria-hidden": "true", text: "▾" }),
        ]),
        h("button", { type: "button", class: "fa-x", "data-fk": "x2", "aria-label": "Hide the next-step line", title: "Hide (Help › Your first article shows it again)", text: "×", onclick: dismiss }),
      ]),
    ]));
    // the full checklist: a popover under the strip
    var pop = h("div", { class: "fa-pop", id: "ias-fa-pop", role: "group", "aria-labelledby": "ias-fa-tag" });
    pop.appendChild(h("div", { class: "fa-top" }, [
      h("p", { class: "fa-tag", id: "ias-fa-tag", text: (is3DArticle() ? "Your 3D article · " : "Your article · ") + n + " of " + total + " done" }),
      h("button", { type: "button", class: "fa-fold", "data-fk": "fold", "aria-label": "Close the steps", title: "Close (Esc)", text: "Close", onclick: function () { setPop(false); } }),
    ]));
    pop.appendChild(h("div", { class: "fa-bar", role: "progressbar", "aria-label": "Steps done", "aria-valuemin": "0", "aria-valuemax": String(total), "aria-valuenow": String(n) }, [h("i", { style: "width:" + pct })]));
    var ol = h("ol", { "aria-label": total + " steps. Click a step to go there; any order works." });
    list.forEach(function (s, i) {
      var inf = info[s.id];
      var stc = inf.state === "done" ? "is-done" : inf.state === "partial" ? "is-partial" : "";
      var chip = inf.state === "done" ? h("span", { class: "fa-chip is-done", text: "✓ done" })
        : inf.state === "partial" ? h("span", { class: "fa-chip is-partial", text: "to replace" })
        : inf.state === "optional" ? h("span", { class: "fa-chip", text: "optional" })
        : h("span", { class: "fa-chip", text: "to do" });
      var li = h("li", { class: [stc, s.id === nx ? "is-next" : ""].join(" ").trim() || null }, [
        h("button", { type: "button", class: "fa-step", "data-fk": "s-" + s.id, "data-step": s.id, "aria-current": s.id === nx ? "step" : null, onclick: function () { setPop(false, true); runStep(s.id); } }, [
          h("span", { class: "fa-n", "aria-hidden": "true", text: inf.state === "done" ? "✓" : String(i + 1) }),
          // one line per step; the hint only where it says something (next step, done, to replace)
          h("span", { class: "fa-t" }, [h("b", null, [s.label, chip]), s.id === nx || inf.state === "done" || inf.state === "partial" ? h("small", { text: inf.hint }) : null]),
        ]),
      ]);
      ol.appendChild(li);
    });
    pop.appendChild(ol);
    // (the "Replace the [bracketed] words one by one" button lived here: the strip's one button does it now)
    if (!nx) pop.appendChild(h("p", { class: "fa-next", text: "All " + total + " done. Publish again after changes." }));
    c.appendChild(pop);
    if (hadFocus) { var f = c.querySelector('[data-fk="' + hadFocus + '"]'); if (f && f.offsetParent !== null) f.focus({ preventScroll: true }); }
  }
  function place(sub, c) {
    var seg = sub.querySelector(".ias-segmented");
    if (seg && seg.parentNode === sub) {
      // Publish step: its intro line (.ias-guide-hint, ias-studio-tools.js) also sits right before the tabs.
      // The strip goes above that line, so the two never swap places (strip first on every step).
      var hint = seg.previousElementSibling;
      if (hint === c) hint = c.previousElementSibling;
      var before = hint && hint.classList.contains("ias-guide-hint") ? hint : seg;
      if (c.nextElementSibling !== before || c.parentNode !== sub) sub.insertBefore(c, before);
    }
    else if (c.parentNode !== sub) sub.appendChild(c);
  }
  // the checklist popover: Esc / a click outside closes it, focus goes back to "n of m steps"
  function setPop(v, quiet) {
    popOpen = !!v;
    lastKey = "";
    renderCard();
    if (!quiet) {
      var f = card && card.querySelector(v ? ".fa-step" : ".fa-open");
      if (f) f.focus({ preventScroll: true });
    }
  }
  document.addEventListener("keydown", function (e) {
    if (popOpen && e.key === "Escape" && card && card.contains(document.activeElement)) { e.preventDefault(); e.stopPropagation(); setPop(false); }
  }, true);
  document.addEventListener("pointerdown", function (e) {
    if (popOpen && card && !card.contains(e.target)) setPop(false, true);
  }, true);
  // IAS.firstArticle.collapse(true) = close the steps, collapse(false) = open them (st.collapsed is kept for old projects)
  function setCollapsed(v) {
    st.collapsed = !!v;
    setPop(!v);
  }
  function dismiss() {
    st.dismissed = true;
    popOpen = false;
    renderCard();
    resized();
    try { if (IAS.guide && IAS.guide.refresh) IAS.guide.refresh(); } catch (e) {}
    toast("Next-step line hidden. Help › “Your first article” shows it again.", "info");
  }
  function show() {
    st.dismissed = false;
    st.collapsed = false;
    lastKey = "";
    try { if (IAS.nav && !(IAS.nav.current().stage)) IAS.nav.go("story", "article-structure-panel"); } catch (e) {}
    popOpen = true;
    renderCard();
    resized();
    var f = card && card.querySelector(".fa-step");
    if (f) setTimeout(function () { f.focus({ preventScroll: true }); }, 30);
  }
  function resized() {
    // the subnav height changed: the 3D canvas / preview follow
    try { W.dispatchEvent(new Event("resize")); } catch (e) {}
  }

  /* ═════════════ 2. Title card row ═════════════ */
  var tc = null, tcOpen = false, altNudge = false;
  function titleData() {
    var s = titleSec();
    var p = s && IAS.nav && IAS.nav.titleParts ? IAS.nav.titleParts(s) : { title: "", kicker: "", dek: "", byline: "", extra: [] };
    return { sec: s, parts: p };
  }
  function ensureTitleSec() {
    var a = secs();
    if (titleSec()) return a[0];
    var sec = { type: "article", iasTitleCard: true, title: "", content: "", bgColor: "#ffffff", minHeight: 100, tc: { mode: "below", media: { type: "none" } } }; // no picture until one is added (an "auto" one silently took the first sample)
    a.unshift(sec);
    return sec;
  }
  function contentOf(p) {
    var html = "";
    if (p.kicker) html += "<p><strong>" + esc(p.kicker) + "</strong></p>";
    if (p.dek) html += "<p><em>" + esc(p.dek) + "</em></p>";
    if (p.byline) html += "<p>" + esc(p.byline) + "</p>";
    (p.extra || []).forEach(function (x) { html += "<p>" + esc(x) + "</p>"; });
    return html;
  }
  var writeT = 0;
  function writeTitle(field, value, label) {
    var d = titleData();
    var p = d.parts;
    var v = String(value || "").replace(/\s+/g, " ").trim();
    if (!d.sec && !v) return;
    var sec = d.sec || ensureTitleSec();
    if (field === "headline") sec.title = v;
    else {
      if (field === "dek") p.dek = v;
      if (field === "byline") p.byline = v;
      if (field === "kicker") p.kicker = v;
      sec.content = contentOf(p);
    }
    clearTimeout(writeT);
    writeT = setTimeout(function () { changed(label || null); }, label ? 0 : 350);
  }
  // The default byline follows the article language (IAS.articleLang, ias-story.js) and, in English, the
  // house style (IAS.style): "Nov. 28, 2026" (wire / courtesy, AP months), "28 November 2026" (British)
  var AP_MON = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  var UK_MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function articleLangCode() {
    var l = "";
    try { l = IAS.articleLang && IAS.articleLang.get ? IAS.articleLang.get() : ""; } catch (e) {}
    if (!l) { var a = AS(); l = (a && a.lang) || ""; }
    return String(l || "en").toLowerCase();
  }
  function bylineDate(d) {
    var base = "wire";
    try { base = (IAS.style && IAS.style.settings && IAS.style.settings().base) || "wire"; } catch (e) {}
    if (base === "british") return d.getDate() + " " + UK_MON[d.getMonth()] + " " + d.getFullYear();
    return AP_MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear();
  }
  function guessByline() {
    var d = new Date();
    var lang = articleLangCode();
    if (!/^en\b/.test(lang)) {
      try { if (IAS.articleLang && IAS.articleLang.byline) return IAS.articleLang.byline(null, d); } catch (e) {}
      try { return "[Your name] · " + d.toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" }); } catch (e) {}
    }
    return "By [Your name] · " + bylineDate(d);
  }
  function field(id, label, value, o) {
    o = o || {};
    var inp = o.area ? h("textarea", { id: id, class: "tc-in" + (o.cls ? " " + o.cls : ""), rows: "2", placeholder: o.ph || "" }) : h("input", { id: id, type: "text", class: "tc-in" + (o.cls ? " " + o.cls : ""), placeholder: o.ph || "", autocomplete: "off" });
    inp.value = value || "";
    inp.classList.toggle("is-ph", /\[[^\]]{1,80}\]/.test(inp.value));
    inp.addEventListener("input", function () { inp.classList.toggle("is-ph", /\[[^\]]{1,80}\]/.test(inp.value)); writeTitle(o.field, inp.value); });
    inp.addEventListener("change", function () { writeTitle(o.field, inp.value, "Title card: " + label.toLowerCase()); if (o.after) o.after(inp.value); });
    if (!o.area) inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); var n = o.next && $(o.next); if (n) n.focus(); } });
    return [h("label", { class: "tc-l", for: id, text: label }), inp];
  }
  function titlePicture() {
    var s = titleSec();
    if (!s) return null;
    var m = s.tc && s.tc.mode !== "off" && s.tc.media ? s.tc.media : null;
    var shown = null;
    try { shown = m && IAS.articleDesign ? IAS.articleDesign.resolveMedia(m, "title") : null; } catch (e) {}
    // live: the title shows the live 3D scene or a video (no picture to show as a thumbnail)
    var live = m && !(shown && shown.type === "image") && /^(scene|video)$/.test((shown && shown.type) || m.type) ? ((shown && shown.type) || m.type) : null;
    return { own: m && m.type === "image" ? m : null, shown: shown && shown.type === "image" ? shown : null, live: live, mode: s.tc ? s.tc.mode : "off" };
  }
  function pickFile(cb) {
    var f = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/avif", hidden: true });
    document.body.appendChild(f);
    f.addEventListener("change", function () { var file = f.files && f.files[0]; f.remove(); if (file) cb(file); });
    f.click();
  }
  function savePicture(file) {
    var E = IAS.blocks2dEditor;
    if (E && E._savePicture) return E._savePicture(file);
    return new Promise(function (res, rej) {
      if (file.size > 1.5 * 1024 * 1024) return rej(new Error("That picture is over 1.5 MB. Please use a smaller one (bigger pictures work only in the newsroom’s own studio)."));
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.onerror = function () { rej(new Error("The picture could not be read.")); };
      r.readAsDataURL(file);
    });
  }
  function setTitlePicture(file) {
    savePicture(file).then(function (u) { setTitleSrc(u, ""); }, function (e) { toast((e && e.message) || String(e), "warning"); });
  }
  // one Undo step either way (pictures2d.replace / articleDesign.setTitleCard capture it)
  function setTitleSrc(u, alt) {
    alt = alt || "";
    var s = titleSec();
    var ok = false;
    if (s && s.tc && s.tc.mode !== "off" && s.tc.media && s.tc.media.type !== "none" && IAS.pictures2d && IAS.pictures2d.replace) {
      ok = IAS.pictures2d.replace(0, "tc", u, "title picture");
      if (ok && s.tc.media) s.tc.media.alt = alt; // the old description was about the old picture
    }
    if (!ok && IAS.articleDesign && IAS.articleDesign.setTitleCard) {
      if (!s) ensureTitleSec();
      var mode = s && s.tc && (s.tc.mode === "overlay" || s.tc.mode === "below") ? s.tc.mode : "overlay";
      ok = IAS.articleDesign.setTitleCard(mode, { media: { type: "image", src: u, alt: alt } });
      if (ok) toast("Title picture added. Undo with Ctrl/⌘+Z.", "success");
    }
    if (ok) {
      altNudge = !alt;
      changed(null);
      renderTitle(true);
      setTimeout(function () { var a = $("ias-fa-alt"); if (a) a.focus(); }, 60);
    }
  }
  // "Change picture…": library (incl. Sample pictures) first, the computer's file picker as an option
  function chooseTitlePicture(btn, cur) {
    if (IAS.pictures2d && IAS.pictures2d.openLibrary) {
      try {
        IAS.pictures2d.openLibrary({ anchor: btn, current: cur || null, title: cur ? "Change the title picture" : "Add a title picture",
          onPick: function (u, alt) { setTitleSrc(u, alt); },
          onFile: function () { pickFile(setTitlePicture); } });
        return;
      } catch (e) {}
    }
    pickFile(setTitlePicture);
  }
  function removeTitlePicture() {
    if (!(IAS.articleDesign && IAS.articleDesign.setTitleMedia)) return;
    if (IAS.articleDesign.setTitleMedia({ type: "none" })) {
      toast("Title picture removed. Undo with Ctrl/⌘+Z.", "info");
      changed(null);
      renderTitle(true);
    }
  }
  var STYLE_NAME = { overlay: "Text over picture", below: "Headline below the picture", off: "Classic" };
  function openLook() {
    try {
      if (IAS.brand && IAS.brand.open) IAS.brand.open();
      else IAS.nav.go("publish", "ias-brand-panel");
    } catch (e) {}
    setTimeout(function () {
      var box = $("ias-design-ui");
      if (box && box.scrollIntoView) try { box.scrollIntoView({ block: "start" }); } catch (e) {}
      var b = box && box.querySelector(".idg-seg button[aria-pressed=true]") || (box && box.querySelector("button"));
      if (b) b.focus({ preventScroll: true });
    }, 120);
  }
  function setStyle(m) {
    var AD = IAS.articleDesign;
    if (!AD || !AD.setTitleCard) { openLook(); return; }
    if (AD.setTitleCard(m)) {
      changed(null);
      renderTitle(true);
      var b = tc && tc.querySelector('[data-fk="style-' + m + '"]');
      if (b) b.focus({ preventScroll: true });
    }
  }
  function tcSummary(d, a) {
    var t = a && a.title;
    if (!d.sec || !d.parts.title) return "No headline yet";
    return "“" + d.parts.title + "”" + (t && t.state === "partial" ? " · to replace" : "");
  }
  function buildTitleRow() {
    tc = h("section", { id: "ias-fa-tc", "aria-label": "Title card" });
    return tc;
  }
  var tcKey = "";
  function renderTitle(force) {
    var panel = $("article-structure-panel");
    if (!panel) return;
    if (!tc) buildTitleRow();
    if (tc.parentNode !== panel) {
      var h3 = panel.querySelector("h3");
      panel.insertBefore(tc, h3 ? h3.nextSibling : panel.firstChild);
    }
    var d = titleData(), a = article(), pic = titlePicture();
    var key = JSON.stringify([tcOpen, d.parts, pic, a && a.title.state, altNudge]);
    // never rebuild under the user's typing
    if (!force && (key === tcKey || tc.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) {
      var sum = tc.querySelector(".tc-sum"); if (sum) sum.textContent = tcSummary(d, a);
      return;
    }
    tcKey = key;
    var hadFocus = tc.contains(document.activeElement) ? document.activeElement.id : null;
    tc.textContent = "";
    tc.classList.toggle("is-open", tcOpen);
    var head = h("button", { type: "button", class: "tc-head", "aria-expanded": tcOpen ? "true" : "false", "aria-controls": "ias-fa-tc-body", onclick: function () { tcOpen = !tcOpen; renderTitle(true); if (tcOpen) { var x = $("ias-fa-headline"); if (x) x.focus(); } } }, [
      h("span", { class: "tc-car", "aria-hidden": "true", text: "▸" }),
      h("span", { class: "tc-name", text: "Title card" }),
      h("span", { class: "tc-sum", text: tcSummary(d, a) }),
    ]);
    tc.appendChild(head);
    var body = h("div", { class: "tc-body", id: "ias-fa-tc-body", hidden: !tcOpen });
    var p = d.parts;
    field("ias-fa-headline", "Headline", p.title, { field: "headline", cls: "tc-head-in", ph: "Your headline", next: "ias-fa-dek",
      after: function (v) {
        // an untitled project takes its name from the headline
        try { if (IAS.project && /^untitled/i.test(IAS.project.name || "") && v.trim() && !/\[/.test(v) && IAS.project.setName) IAS.project.setName(v.trim().slice(0, 80)); } catch (e) {}
      } }).forEach(function (n) { body.appendChild(n); });
    if (p.kicker) field("ias-fa-kicker", "Small label above the headline", p.kicker, { field: "kicker", next: "ias-fa-dek" }).forEach(function (n) { body.appendChild(n); });
    field("ias-fa-dek", "Summary (one sentence)", p.dek, { field: "dek", area: true, ph: "One sentence that tells readers what the story is about." }).forEach(function (n) { body.appendChild(n); });
    var by = field("ias-fa-byline", "Byline", p.byline, { field: "byline", ph: guessByline().replace("[Your name]", "Your Name").replace(/\[([^\]]+)\]/g, "$1") });
    by.forEach(function (n) { body.appendChild(n); });
    // title picture
    body.appendChild(h("label", { class: "tc-l", text: "Title picture", id: "ias-fa-pic-l" }));
    var src = pic && (pic.own || pic.shown) ? (pic.own || pic.shown).src : null;
    var isPh = false;
    try { isPh = !!(src && d.sec && IAS.pictures2d && IAS.pictures2d.isPlaceholder(d.sec, src)); } catch (e) {}
    var live = !src && pic && pic.live ? (pic.live === "video" ? "Video" : "Live 3D scene") : "";
    var th = h("div", { class: "tc-thumb", role: "img", "aria-label": src ? "Current title picture" : live ? "Title shows: " + live : "No title picture" }, src ? [] : [live || "No picture"]);
    if (src) th.style.backgroundImage = 'url("' + String(src).replace(/["\\\n]/g, "") + '")';
    var acts = h("div", { class: "tc-acts" }, [
      h("button", { type: "button", class: "tc-change", "data-fk": "change", text: src ? "Change picture…" : live ? "Use a picture instead…" : "Add a picture…", onclick: function (e) { chooseTitlePicture(e.currentTarget, src); } }),
      pic && (pic.own || pic.shown || live) ? h("button", { type: "button", class: "tc-remove", text: "Remove picture", onclick: removeTitlePicture }) : null,
    ]);
    var box = h("div", { class: "tc-pic", "aria-labelledby": "ias-fa-pic-l" }, [th, acts]);
    box.addEventListener("dragover", function (e) { e.preventDefault(); box.classList.add("is-over"); });
    box.addEventListener("dragleave", function () { box.classList.remove("is-over"); });
    box.addEventListener("drop", function (e) {
      e.preventDefault(); box.classList.remove("is-over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /^image\//.test(f.type)) setTitlePicture(f); else toast("Drop a picture file (JPEG, PNG, WebP).", "info");
    });
    body.appendChild(box);
    body.appendChild(h("p", { class: "tc-hint" + (isPh ? " tc-ph-note" : "") }, [isPh ? "This is a sample or template picture: replace it with yours. " : live ? "The title shows the " + (pic.live === "video" ? "video" : "live 3D scene") + " behind the headline. " : !src ? "Optional. " : pic && !pic.own ? "Taken from your first picture. " : "", "Or drop a picture here."]));
    if (pic && pic.own) {
      var altIn = h("input", { id: "ias-fa-alt", type: "text", class: "tc-in tc-alt" + (altNudge ? " is-nudge" : ""), placeholder: "What the picture shows, for screen readers", autocomplete: "off" });
      altIn.value = pic.own.alt || "";
      // a placeholder description (a sample's "Sample picture (AI-made placeholder): …", or "[…]") is selected
      // by the first click, so typing replaces it; the next click places the caret (final fix round)
      var altFirst = false;
      altIn.addEventListener("focus", function () { altFirst = true; });
      altIn.addEventListener("mouseup", function () {
        if (!altFirst) return;
        altFirst = false;
        if (/placeholder|^\s*\[[^\]]*\]\s*$/i.test(altIn.value) && altIn.selectionStart === altIn.selectionEnd) altIn.select();
      });
      altIn.addEventListener("change", function () {
        var s = titleSec();
        if (!s || !s.tc || !s.tc.media) return;
        s.tc.media.alt = altIn.value.trim();
        altNudge = false;
        altIn.classList.remove("is-nudge");
        changed("Title card: picture description");
      });
      body.appendChild(h("label", { class: "tc-l", for: "ias-fa-alt", text: altNudge ? "Describe the new picture" : "Picture description" }));
      body.appendChild(altIn);
    }
    // style
    // Style: picked right here (New Design 2026-11, one home: the Title step). Same data as
    // Publish › Look › Article look (IAS.articleDesign.setTitleCard); "More look options ›" still goes there.
    var mode = pic ? pic.mode : "off";
    var cur = d.sec ? (STYLE_NAME[mode] ? mode : "off") : "below";
    body.appendChild(h("p", { class: "tc-l", id: "ias-fa-style-l", text: "Style" }));
    var seg = h("div", { class: "tc-styles", role: "radiogroup", "aria-labelledby": "ias-fa-style-l" });
    [["below", "Headline below the picture"], ["overlay", "Text over the picture"], ["off", "Classic (no title picture)"]].forEach(function (o) {
      var on = o[0] === cur;
      seg.appendChild(h("button", { type: "button", class: "tc-style-opt" + (on ? " is-on" : ""), role: "radio", "aria-checked": on ? "true" : "false", tabindex: on ? "0" : "-1", "data-fk": "style-" + o[0], text: o[1],
        onclick: function () { setStyle(o[0]); } }));
    });
    seg.addEventListener("keydown", function (e) {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      var bs = Array.prototype.slice.call(seg.querySelectorAll(".tc-style-opt"));
      var i = bs.indexOf(document.activeElement), n = bs[(i + (/Right|Down/.test(e.key) ? 1 : bs.length - 1)) % bs.length];
      if (n) n.click();
    });
    body.appendChild(seg);
    body.appendChild(h("div", { class: "tc-style" }, [
      h("button", { type: "button", class: "tc-link", text: "More look options ›", title: "Publish › Look: fonts, colours, logo, text width", onclick: openLook }),
    ]));
    tc.appendChild(body);
    if (hadFocus && $(hadFocus)) $(hadFocus).focus({ preventScroll: true });
  }
  function openTitle(o) {
    o = o || {};
    tcOpen = true;
    renderTitle(true);
    if (tc && tc.scrollIntoView) try { tc.scrollIntoView({ block: "nearest" }); } catch (e) {}
    // a template's / placeholder headline is selected (typing replaces it); your own keeps the cursor at the end
    if (o.focus !== false) setTimeout(function () {
      var x = $("ias-fa-headline");
      if (!x) return;
      x.focus();
      var a = article();
      try { if (a && a.title.state !== "done") x.select(); else x.setSelectionRange(x.value.length, x.value.length); } catch (e) {}
    }, 40);
  }

  /* ── the title card's own row in the section list ── */
  function markList() {
    var list = $("sections-list");
    if (!list) return;
    var rows = list.querySelectorAll(":scope > .project-list-item");
    var hasTc = !!titleSec();
    Array.prototype.forEach.call(rows, function (r, i) {
      r.classList.toggle("ias-fa-tcrow", hasTc && i === 0);
      // nothing moves above the pinned title card
      var up = r.querySelector('button[onclick^="moveSection(1, -1)"]');
      if (up) up.classList.toggle("ias-fa-noup", hasTc && i === 1);
    });
    // (only the title card: ias-start.js shows its "No sections yet" box in the list)
    // (the plain section-list words now come from the source: index.html updateSectionsList, ias-2d-blocks.js listInfo)
  }
  /* ── section dialog: the title card is edited as "Headline" ── */
  function watchModal() {
    var m = $("article-section-modal");
    if (!m || m.__iasFa) return;
    m.__iasFa = true;
    var input = $("article-section-title");
    var lbl = input && input.previousElementSibling && input.previousElementSibling.tagName === "LABEL" ? input.previousElementSibling : null;
    var base = lbl ? lbl.textContent : "Section Title";
    var note = null;
    new MutationObserver(function () {
      if (!m.classList.contains("active")) return;
      var i = -1;
      try { i = articleStructure.currentEditIndex; } catch (e) {} // eslint-disable-line no-undef
      var isTc = i === 0 && !!titleSec();
      if (lbl) lbl.textContent = isTc ? "Headline" : base;
      if (input) input.placeholder = isTc ? "Your headline in a few words" : "Introduction";
      if (isTc && !note) {
        note = h("p", { class: "ias-fa-modalnote" }, ["Summary, byline and the title picture: ",
          h("button", { type: "button", text: "Open the Title card", onclick: function () { if (typeof W.closeArticleSectionModal === "function") W.closeArticleSectionModal(); IAS.nav.go("title"); } })]);
      }
      if (note) {
        if (isTc && input && note.parentNode !== input.parentNode) input.parentNode.insertBefore(note, input.nextSibling);
        note.hidden = !isTc;
      }
    }).observe(m, { attributes: true, attributeFilter: ["class"] });
  }

  /* ═════════════ 3. Start: Blank / Template / Draft land here ═════════════ */
  function has3D() { return secs().some(function (s) { return s && s.type === "3d"; }); }
  function columns() { return IAS.columns || null; }
  /* Article type: Blank asks "2D or 3D" (start screen, ias-start.js). Saved with the project as
     articleStructure.articleMode: "2d" (also set by a template's 2D version) or "3d". Old projects
     have none: then the 3D stage simply follows whether there is a 3D section. */
  function AS() { try { return articleStructure; } catch (e) { return null; } } // eslint-disable-line no-undef
  function mode() { var a = AS(); var m = a && a.articleMode; return m === "2d" || m === "3d" ? m : null; }
  function wants3D() { var m = mode(); return m === "3d" || (m !== "2d" && has3D()); }
  function is3DArticle() { return wants3D(); }
  function applyMode() {
    var m = mode(), b = document.body;
    if (!b) return;
    b.classList.toggle("ias-article-2d", m === "2d");
    b.classList.toggle("ias-article-3d", m === "3d");
  }
  function setMode(m, opts) {
    opts = opts || {};
    var a = AS();
    if (!a) return false;
    m = m === "2d" || m === "3d" ? m : null;
    if (m === "2d" && has3D()) {
      if (!opts.quiet) toast("This article has a 3D scene section. Delete it first (Write step, your sections), then switch to 2D.", "warning");
      return false;
    }
    var before = mode();
    if (m) a.articleMode = m; else delete a.articleMode;
    applyMode();
    stageFor3D();
    if (m === "2d") {
      // a 3D step was open: back to the article
      try { var cur = IAS.nav.current(); if (cur && (cur.stage === "scene" || cur.stage === "camera")) IAS.nav.go("story", "article-structure-panel"); } catch (e) {}
    }
    if (before !== m && !opts.quiet) {
      changed(m === "2d" ? "Switch to 2D article" : "Switch to 3D article");
      toast(m === "2d" ? "Words & pictures article: text, pictures and charts. The 3D stage is hidden." : "3D article: the 3D stage and the Scene and Camera steps are shown. Add the scene with + Add section › 3D scene.", "success");
    } else schedule();
    return true;
  }
  function stageFor3D() {
    // no 3D section: panel + preview, the empty 3D floor stays out of the way
    var C = columns();
    if (!C) return;
    try {
      if (!wants3D()) {
        if (IAS.preview && IAS.preview.open && !(IAS.preview.isOpen && IAS.preview.isOpen())) IAS.preview.open();
        if (C.isOn("stage") && (C.isOn("panel") || C.isOn("preview"))) C.set("stage", false);
      } else if (C.applyStep && IAS.nav && IAS.nav.step && IAS.nav.step()) C.applyStep(); // simplify 2026-12: the step's layout (ias-core.js)
      else if (!C.isOn("stage")) C.set("stage", true);
    } catch (e) { console.warn("[IAS.firstArticle] columns", e); }
  }
  var was3D = null;
  function watch3D() {
    applyMode();
    var now = wants3D();
    if (was3D === false && now) {
      var C = columns();
      try { if (C && !C.isOn("stage")) { C.set("stage", true); toast("3D stage shown: the article has a 3D section now.", "info"); } } catch (e) {}
    }
    was3D = now;
  }
  function landed(kind) {
    startChoice = kind || startChoice;
    st = { dismissed: false, collapsed: null };
    // a new article: the Check ✓ waits until its check has run (IAS.nav, ias-core.js)
    try { if (IAS.nav && IAS.nav.resetCheck) IAS.nav.resetCheck(); } catch (e) {}
    lastKey = ""; tcKey = "";
    was3D = wants3D();
    applyMode();
    stageFor3D();
    if (kind === "blank") {
      IAS.nav.go("title");
    } else {
      tcOpen = false;
      try { if (!IAS.nav.current().stage) IAS.nav.go("story", "article-structure-panel"); } catch (e) {}
    }
    schedule();
  }
  function startBlank(m) {
    startChoice = "blank";
    // a blank article starts in English (P2: articleStructure.lang); never one left over from the last article
    try {
      if (IAS.articleLang && IAS.articleLang.set) IAS.articleLang.set("en", { quiet: true });
      else { var a0 = AS(); if (a0) delete a0.lang; }
    } catch (e) {}
    // "2d" | "3d" from the start screen; set now so the first paint already shows the right columns
    if (m === "2d" || m === "3d") { setMode(m, { quiet: true }); try { localStorage.setItem("ias.tpl.version", m); } catch (e) {} }
    // after the start dialog has gone (its focus return would steal the cursor)
    setTimeout(function () { landed("blank"); }, 60);
    setTimeout(function () { var x = $("ias-fa-headline"); if (x && document.activeElement !== x && !x.value) x.focus(); }, 500);
  }
  // template / draft builds (IAS.templates.apply): stamp the template's words, then land
  function hookTemplates() {
    var T = IAS.templates;
    if (!T || typeof T.apply !== "function") return false;
    if (T.apply.__iasFirst) return true;
    var orig = T.apply;
    var wrapped = function (id, opts) {
      // a new template starts with no type of its own (its 2D version sets "2d" in convert)
      var a0 = AS(), m0 = a0 && a0.articleMode;
      if (m0) delete a0.articleMode;
      var r = orig.apply(this, arguments);
      var after = function (ok) {
        if (ok === false && m0 && a0 && !a0.articleMode) a0.articleMode = m0; // cancelled: keep the old type
        try {
          var draft = /^ai-/.test(String(id || ""));
          if (ok !== false && !draft && IAS.nav && IAS.nav.wordsPrint) secs().forEach(function (s) { if (s) s.iasTplText = IAS.nav.wordsPrint(s); });
          if (ok !== false) landed(draft ? "draft" : "template");
        } catch (e) { console.warn("[IAS.firstArticle] template", e); }
        return ok;
      };
      return r && r.then ? r.then(after) : after(r);
    };
    Object.keys(orig).forEach(function (k) { wrapped[k] = orig[k]; });
    wrapped.__iasFirst = true;
    T.apply = wrapped;
    return true;
  }

  /* ── refresh loop ── */
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    var ran = false;
    var run = function () {
      if (ran) return;
      ran = true;
      queued = false;
      // the top steps and this card read the same IAS.nav.article(): keep them in step
      try { if (IAS.nav && IAS.nav.refreshStatus) IAS.nav.refreshStatus(); } catch (e) {}
      try { renderCard(); } catch (e) { console.warn("[IAS.firstArticle] card", e); }
      try { renderTitle(false); } catch (e) { console.warn("[IAS.firstArticle] title", e); }
      try { markList(); } catch (e) {}
      try { watch3D(); } catch (e) {}
    };
    requestAnimationFrame(run);
    setTimeout(run, 150);
  }
  function init() {
    addStyle();
    patchSceneManager();
    hookTemplates();
    watchModal();
    was3D = wants3D();
    applyMode();
    ["ias:change", "ias:history-change", "ias:project-loaded"].forEach(function (ev) { W.addEventListener(ev, schedule); });
    document.addEventListener("ias:navchange", schedule);
    // empty-state cards appear just after a step opens: look again so the strip never repeats them
    document.addEventListener("ias:navchange", function () { setTimeout(schedule, 450); setTimeout(schedule, 1100); });
    // Scene and Camera work on the 3D stage: show it when one of them opens (Blank hid it)
    document.addEventListener("ias:navchange", function (e) {
      var sid = e && e.detail && e.detail.stage;
      var C = columns();
      if ((sid === "scene" || sid === "camera") && mode() === "2d") {
        // a 2D article has no 3D scene: say how to get one instead of showing an empty stage
        toast("This is a words & pictures article, so it has no 3D scene. To add one: Project › Switch to 3D article.", "info");
        setTimeout(function () { try { IAS.nav.go("story", "article-structure-panel"); } catch (er) {} }, 0);
        return;
      }
      // (simplify 2026-12: unless the reporter hid the stage by hand on this step: IAS.columns.stepLayout)
      if ((sid === "scene" || sid === "camera") && C && !C.isOn("stage") && !(C.stepLayout && C.stepLayout(sid).stage === false)) { try { C.set("stage", true); } catch (er) {} }
    });
    // another step picked: the Title card folds to one line, the section list gets the room
    document.addEventListener("ias:step", function (e) { var sid = e && e.detail && e.detail.step; if (sid && sid !== "title" && tcOpen) { tcOpen = false; renderTitle(true); } });
    document.addEventListener("ias:article-state", schedule);
    document.addEventListener("ias:article-design-changed", schedule);
    // QA 2026-11-28: the suggested byline (placeholder) follows a new Article language at once
    W.addEventListener("ias:article-lang", function () { var b = document.getElementById("ias-fa-byline"); if (b) { try { b.placeholder = guessByline().replace("[Your name]", "Your Name").replace(/\[([^\]]+)\]/g, "$1"); } catch (e) {} } });
    W.addEventListener("resize", function () { if (st.collapsed == null) { lastKey = ""; schedule(); } });
    var list = $("sections-list");
    if (list) new MutationObserver(function () { markList(); schedule(); }).observe(list, { childList: true });
    var n = 0;
    var iv = setInterval(function () {
      patchSceneManager();
      hookTemplates();
      watchModal();
      schedule();
      if (++n > 20) { clearInterval(iv); setInterval(schedule, 2500); }
    }, 500);
    schedule();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  IAS.firstArticle = {
    show: show,
    hide: dismiss,
    collapse: function (v) { setCollapsed(v !== false); },
    refresh: function () { lastKey = ""; tcKey = ""; schedule(); },
    openTitle: openTitle,
    startBlank: startBlank,
    landed: landed,
    mode: mode,
    setMode: setMode,
    choice: function () { return startChoice; },
    state: function () { return { dismissed: st.dismissed, collapsed: isCollapsed() }; },
    // the one next-step message (strip, or the 3D stage card when the panel is closed): {say,label,run,progress,…}
    next: function (o) { try { return nextMsg(o); } catch (e) { return null; } },
  };
})();
