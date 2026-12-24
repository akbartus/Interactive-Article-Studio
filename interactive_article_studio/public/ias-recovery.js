// IAS.recovery — Recovery dialog + "Restore from autosave…" version timeline.
//
// Loaded on demand by ias-history.js (IAS.autosave). Lists the local snapshot
// ring (IndexedDB, works offline): thumbnail, project name, time, size, and a
// warning when a snapshot references blob: uploads that died with the tab.
//   IAS.recovery.open({ mode: "crash", sessions: [sid…] })  after an unclean exit
//   IAS.recovery.open({ mode: "timeline" })                  Project menu
// Accessible: role=dialog + aria-modal, focus trap, Esc closes, focus returns.
(function () {
  "use strict";
  window.IAS = window.IAS || {};
  var IAS = window.IAS;
  if (IAS.recovery) return;

  var overlay = null;
  var lastFocus = null;

  function AS() { return IAS.autosave; }
  function toast(m, o) { IAS.toast && IAS.toast(m, o); }
  function fmtSize(n) {
    if (!n && n !== 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1048576) return Math.round(n / 1024) + " KB";
    return (n / 1048576).toFixed(1) + " MB";
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function injectStyle() {
    if (document.getElementById("ias-recovery-style")) return;
    var st = document.createElement("style");
    st.id = "ias-recovery-style";
    st.textContent =
      ".ias-rec-overlay{position:fixed;inset:0;z-index:21000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(27,26,23,.55)}" +
      ".ias-rec{width:min(640px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);" +
      "border-radius:10px;box-shadow:0 18px 60px rgba(0,0,0,.35);font:400 14px/1.45 var(--font-ui,'Inter Tight'),system-ui,sans-serif}" +
      ".ias-rec h2{margin:0;padding:18px 20px 4px;font:650 18px/1.3 var(--font-ui,'Inter Tight'),system-ui,sans-serif}" +
      ".ias-rec__lead{margin:0;padding:0 20px 12px;color:var(--text-muted,#6B6358)}" +
      ".ias-rec__list{list-style:none;margin:0;padding:0 12px;overflow:auto;flex:1;border-top:1px solid var(--rule,#D9D1C3);border-bottom:1px solid var(--rule,#D9D1C3)}" +
      ".ias-rec__row{display:grid;grid-template-columns:96px 1fr;gap:12px;padding:10px 8px;border-bottom:1px solid var(--rule,#D9D1C3)}" +
      ".ias-rec__row:last-child{border-bottom:0}" +
      ".ias-rec__thumb{width:96px;height:60px;object-fit:cover;border-radius:4px;background:#1b1a17;display:block}" +
      ".ias-rec__thumb--none{display:flex;align-items:center;justify-content:center;color:#9a9286;font-size:11px}" +
      ".ias-rec__name{font-weight:650;overflow-wrap:anywhere}" +
      ".ias-rec__meta{color:var(--text-muted,#6B6358);font-size:12.5px}" +
      ".ias-rec__warn{color:#8a5a00;font-size:12.5px;margin-top:2px}" +
      ".ias-rec__tag{display:inline-block;margin-left:6px;padding:0 6px;border-radius:3px;font-size:11px;background:var(--paper-2,#EAE3D6);color:var(--text-muted,#6B6358);font-weight:500}" +
      ".ias-rec__acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}" +
      ".ias-rec button{font:600 13px/1 var(--font-ui,'Inter Tight'),system-ui,sans-serif;padding:7px 12px;border-radius:6px;cursor:pointer;border:1px solid var(--rule,#D9D1C3);background:transparent;color:inherit}" +
      ".ias-rec button.ias-rec__primary{background:var(--ink,#1B1A17);color:var(--paper,#F4EFE6);border-color:var(--ink,#1B1A17)}" +
      ".ias-rec button.ias-rec__danger{color:var(--danger,#B3361F)}" +
      ".ias-rec button:hover{background:var(--paper-2,#EAE3D6)}.ias-rec button.ias-rec__primary:hover{opacity:.9;background:var(--ink,#1B1A17)}" +
      ".ias-rec button:focus-visible{outline:2px solid var(--focus,#2E8C99);outline-offset:2px}" +
      ".ias-rec__preview{grid-column:1/-1;padding:8px;border-radius:6px;background:var(--paper-2,#EAE3D6);font-size:13px}" +
      ".ias-rec__preview img{max-width:100%;border-radius:4px;display:block;margin-bottom:6px}" +
      ".ias-rec__preview ul{margin:4px 0 0;padding-left:18px}" +
      ".ias-rec__foot{display:flex;justify-content:space-between;gap:8px;padding:12px 20px 16px;flex-wrap:wrap}" +
      ".ias-rec__empty{padding:24px 8px;color:var(--text-muted,#6B6358);text-align:center}" +
      "@media (max-width:520px){.ias-rec__row{grid-template-columns:1fr}.ias-rec__thumb{width:100%;height:auto;aspect-ratio:16/9}}";
    document.head.appendChild(st);
  }

  // a short, safe summary of a snapshot's content for Preview
  function summarize(json) {
    var d;
    try { d = JSON.parse(json); } catch (e) { return ["(could not be read)"]; }
    var out = [];
    var ents = (d.entities || []).length;
    out.push(ents + " object" + (ents === 1 ? "" : "s") + " in the scene");
    var ann = (d.annotations || []).length;
    if (ann) out.push(ann + " annotation" + (ann === 1 ? "" : "s"));
    var a = d.articleStructure;
    var sections = a && (a.sections || a.blocks || a.paragraphs);
    if (Array.isArray(sections) && sections.length) out.push(sections.length + " article section" + (sections.length === 1 ? "" : "s"));
    var titles = [];
    (d.annotations || []).slice(0, 3).forEach(function (x) {
      var t = x && (x.title || x.heading || x.text);
      if (t) titles.push(String(t).replace(/<[^>]*>/g, "").slice(0, 60));
    });
    if (titles.length) out.push("First annotations: " + titles.join(" · "));
    var recs = (d.cameraRecordings || []).length;
    if (recs) out.push(recs + " camera path" + (recs === 1 ? "" : "s"));
    return out;
  }

  function close(reason) {
    if (!overlay) return;
    var o = overlay;
    overlay = null;
    document.removeEventListener("keydown", onKey, true);
    o.remove();
    if (o._mode === "crash" && reason !== "restored") {
      // don't nag again; snapshots stay in Project › Restore from autosave…
      AS().markHandled(o._sessions || []);
      if (reason !== "discarded") toast("Autosaves kept. Find them under Project › Restore from autosave…", { kind: "info", timeout: 6000 });
    }
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }

  function focusables() {
    if (!overlay) return [];
    return Array.prototype.filter.call(
      overlay.querySelectorAll("button,[href],input,select,textarea,[tabindex]:not([tabindex='-1'])"),
      function (e) { return !e.disabled && e.offsetParent !== null; }
    );
  }
  function onKey(e) {
    if (!overlay) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close("esc");
      return;
    }
    if (e.key === "Tab") {
      var f = focusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (!overlay.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    // keep editor shortcuts (W/E/R, Delete, Ctrl+Z…) away from the scene while open
    if (overlay.contains(e.target)) e.stopPropagation();
  }

  function row(meta, ctx) {
    var a = AS();
    var li = el("li", "ias-rec__row");
    li.dataset.id = meta.id;
    var thumb;
    if (meta.thumb) {
      thumb = el("img", "ias-rec__thumb");
      thumb.src = meta.thumb; // data:image/jpeg written by ias-history.js
      thumb.alt = "";
    } else {
      thumb = el("div", "ias-rec__thumb ias-rec__thumb--none", "No preview");
      thumb.setAttribute("aria-hidden", "true");
    }
    li.appendChild(thumb);
    var body = el("div");
    var name = el("div", "ias-rec__name", meta.projectName || "Untitled article");
    if (meta.sid === a.session) name.appendChild(el("span", "ias-rec__tag", "this tab"));
    if (meta.saved) name.appendChild(el("span", "ias-rec__tag", "matches a server save"));
    if (meta.fallback) name.appendChild(el("span", "ias-rec__tag", "fallback copy"));
    body.appendChild(name);
    var when = new Date(meta.ts);
    var metaLine = el("div", "ias-rec__meta",
      a.fmtTime(meta.ts) + " (" + a.fmtAgo(meta.ts) + ") · " + fmtSize(meta.size) +
      (meta.enc === "gzip" ? " (" + fmtSize(meta.stored) + " stored)" : ""));
    metaLine.title = when.toString();
    body.appendChild(metaLine);
    if (meta.blobs) {
      body.appendChild(el("div", "ias-rec__warn",
        "⚠ " + meta.blobs + " uploaded file" + (meta.blobs === 1 ? " was" : "s were") +
        " never saved to the server and must be added again after restoring."));
    }
    var label = (meta.projectName || "Untitled article") + " from " + a.fmtTime(meta.ts);
    var acts = el("div", "ias-rec__acts");
    var bPrev = el("button", "", "Preview");
    bPrev.type = "button";
    bPrev.setAttribute("aria-expanded", "false");
    bPrev.setAttribute("aria-label", "Preview " + label);
    var bRes = el("button", "ias-rec__primary", "Restore");
    bRes.type = "button";
    bRes.setAttribute("aria-label", "Restore " + label);
    var bDel = el("button", "ias-rec__danger", "Discard");
    bDel.type = "button";
    bDel.setAttribute("aria-label", "Discard " + label);
    acts.appendChild(bPrev);
    acts.appendChild(bRes);
    acts.appendChild(bDel);
    body.appendChild(acts);
    li.appendChild(body);

    var prev = null;
    bPrev.addEventListener("click", function () {
      if (prev) {
        prev.remove();
        prev = null;
        bPrev.setAttribute("aria-expanded", "false");
        return;
      }
      prev = el("div", "ias-rec__preview");
      prev.setAttribute("role", "region");
      prev.setAttribute("aria-label", "Preview of " + label);
      prev.textContent = "Reading…";
      li.appendChild(prev);
      bPrev.setAttribute("aria-expanded", "true");
      var p = prev;
      a.read(meta.id).then(function (json) {
        if (p !== prev) return;
        p.textContent = "";
        if (meta.thumb) { var im = el("img"); im.src = meta.thumb; im.alt = "3D view at " + a.fmtTime(meta.ts); p.appendChild(im); }
        var ul = el("ul");
        summarize(json).forEach(function (t) { ul.appendChild(el("li", "", t)); });
        p.appendChild(ul);
      }, function () { if (p === prev) p.textContent = "This snapshot could not be read."; });
    });
    bRes.addEventListener("click", function () {
      bRes.disabled = true;
      a.restore(meta).then(function (ok) {
        if (ok) {
          if (ctx.mode === "crash") a.markHandled(ctx.sessions || []);
          close("restored");
        } else bRes.disabled = false;
      });
    });
    bDel.addEventListener("click", function () {
      var next = li.nextElementSibling || li.previousElementSibling;
      a.discard(meta.id).then(function () {
        li.remove();
        ctx.count--;
        if (!ctx.count) {
          close("discarded");
          toast("Autosave discarded.", { kind: "info", timeout: 3000 });
        } else {
          var f = next && next.querySelector("button");
          (f || focusables()[0]).focus();
        }
      });
    });
    return li;
  }

  function open(opts) {
    opts = opts || {};
    var a = AS();
    if (!a) return;
    if (overlay) close("replace");
    injectStyle();
    lastFocus = document.activeElement;
    var mode = opts.mode === "crash" ? "crash" : "timeline";
    var sessions = opts.sessions || [];

    overlay = el("div", "ias-rec-overlay");
    overlay._mode = mode;
    overlay._sessions = sessions;
    var dlg = el("div", "ias-rec");
    dlg.setAttribute("role", "dialog");
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-labelledby", "ias-rec-title");
    dlg.setAttribute("aria-describedby", "ias-rec-lead");
    var h = el("h2", "", mode === "crash" ? "Recover unsaved work" : "Restore from autosave");
    h.id = "ias-rec-title";
    var lead = el("p", "ias-rec__lead",
      mode === "crash"
        ? "Article Studio didn’t close properly last time. These snapshots were saved automatically in this browser. Restore one, or keep them for later."
        : "Snapshots saved automatically in this browser (newest first). They work offline and are kept for the last 10 autosaves of each tab and project.");
    lead.id = "ias-rec-lead";
    var list = el("ul", "ias-rec__list");
    list.setAttribute("aria-label", "Autosave snapshots");
    list.appendChild(el("li", "ias-rec__empty", "Loading…"));
    var foot = el("div", "ias-rec__foot");
    var bAll = el("button", "ias-rec__danger", mode === "crash" ? "Discard these" : "Discard all");
    bAll.type = "button";
    var bClose = el("button", "", mode === "crash" ? "Later" : "Close");
    bClose.type = "button";
    foot.appendChild(bAll);
    foot.appendChild(bClose);
    dlg.appendChild(h);
    dlg.appendChild(lead);
    dlg.appendChild(list);
    dlg.appendChild(foot);
    overlay.appendChild(dlg);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) e.preventDefault(); });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    bClose.addEventListener("click", function () { close("later"); });
    bClose.focus();

    var ctx = { mode: mode, sessions: sessions, count: 0 };
    var shown = [];
    a.list().then(function (all) {
      shown = mode === "crash"
        ? all.filter(function (m) { return sessions.indexOf(m.sid) !== -1; })
        : all;
      list.textContent = "";
      if (a.collabActive && a.collabActive()) {
        var n = el("li", "ias-rec__empty", "Restoring an autosave isn’t available during a live session.");
        list.appendChild(n);
      }
      if (!shown.length) {
        list.appendChild(el("li", "ias-rec__empty", "No autosaves in this browser yet."));
        bAll.disabled = true;
        return;
      }
      ctx.count = shown.length;
      shown.forEach(function (m) { list.appendChild(row(m, ctx)); });
      var firstRestore = list.querySelector(".ias-rec__primary");
      if (firstRestore && mode === "crash") firstRestore.focus();
    }, function () {
      list.textContent = "";
      list.appendChild(el("li", "ias-rec__empty", "Autosaves could not be read in this browser."));
    });
    bAll.addEventListener("click", function () {
      var ids = [];
      list.querySelectorAll(".ias-rec__row").forEach(function (r) { ids.push(r.dataset.id); });
      if (!ids.length) return;
      var q = "Discard " + ids.length + " autosave snapshot" + (ids.length === 1 ? "" : "s") + "?";
      // in-page confirm (ias-start.js); window.confirm only if the studio dialogs are missing
      var ask = IAS.confirmDialog ? IAS.confirmDialog({ title: q, text: "This cannot be undone.", ok: "Discard", danger: true }) : Promise.resolve(window.confirm(q + " This cannot be undone."));
      ask.then(function (yes) {
        if (!yes) return;
        a.discard(ids).then(function () {
          close("discarded");
          toast("Autosaves discarded.", { kind: "info", timeout: 3000 });
        });
      });
    });
  }

  IAS.recovery = { open: open, close: function () { close("api"); }, isOpen: function () { return !!overlay; } };
})();
