/* ═══════════════════════════════════════════════════════════════════════
   Interactive Article Studio — Splat editor (studio side)
   ias-splat-editor.js (plain JS, classic script, no build). Loaded at the
   end of <body> in index.html; styles in ias-splat-editor.css (linked
   from here).

   The editor itself is a same-origin page, splat-editor/index.html, that
   this file opens in a full-stage dialog with an <iframe> (the same feel
   as WebSplat in ias-websplat.js). Contract: splat-editor/API.md.

   What this file does:
     • dialog: header (kicker, title, file name, Save to article, Close),
       focus trap, Esc closes (asks first when there are unsaved changes),
       pauses the studio's own 3D render while open, unloads the iframe on
       close so the editor's GPU memory is freed
     • a start screen when no splat was chosen: the scene's splats, or
       "Open a file…" (.splat / .ply)
     • postMessage protocol (parent side), origin + source checked:
         page → parent  splat-editor:ready | :dirty | :save | :close
         parent → page  splat-editor:open  | :request-save
     • Save to article: IAS.upload(blob) → replace the src of the existing
       entity's inner [gaussian-splatting] (transform kept; old "#lod0="
       dropped and regenerated with IAS_SPLAT_LOD.attach when > 30 MB), or
       window.iasAddSplat(url) for a new one; IAS.history.capture("edit
       splat"); toast
     • entry points: "Gaussian splats" block in Scene › 3D & pictures
       (Edit splat per splat, highlighted when selected), a "Clean up a
       splat" card in Scene › Make a 3D scan (Capture), and an "edit_splat"
       action for Ask the studio (IAS.assistant.actions)

   Public: IAS.splatEditor.open(target?), .close(), .isOpen(), .list()
     target: a [gaussian-splatting] element, its container entity, its id,
             { url, name } or { file } (File/Blob); nothing = start screen.
   Node tests (tools/splat-editor-tests.js) load this file in a vm sandbox
   and use module.exports (the pure hand-off logic below).
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  /* ── Pure logic (no DOM): tested in node ─────────────────────────── */
  var PREFIX = "splat-editor:";
  var PAGE_TYPES = { "splat-editor:ready": 1, "splat-editor:dirty": 1, "splat-editor:save": 1, "splat-editor:close": 1 };
  var LOD_THRESHOLD = 30 * 1024 * 1024;
  var ROW = 32; // antimatter15 .splat row size

  // A message from the editor page is trusted only when it comes from our own
  // iframe's window, from our own origin, and has a known page → parent type.
  function isTrustedMessage(ev, frameWindow, ownOrigin) {
    if (!ev || !frameWindow || ev.source !== frameWindow) return false;
    if (!ownOrigin || ownOrigin === "null" || ev.origin !== ownOrigin) return false;
    var d = ev.data;
    return !!(d && typeof d === "object" && typeof d.type === "string" && PAGE_TYPES[d.type] === 1);
  }
  // Target origin for parent → page messages (never "*" on a real origin).
  function targetOrigin(ownOrigin) {
    return ownOrigin && ownOrigin !== "null" ? ownOrigin : null;
  }
  function splitLod(src) {
    var s = String(src == null ? "" : src);
    var i = s.indexOf("#lod0=");
    return i < 0 ? { base: s, lod: "" } : { base: s.slice(0, i), lod: s.slice(i + 6) };
  }
  // What the page should load for a scene splat src: the full file (never the
  // preview), as an absolute URL (the page lives in splat-editor/, so relative
  // studio paths like "assets/x.splat" would resolve wrongly there).
  function resolveSource(src, baseHref) {
    var base = splitLod(src).base.trim();
    if (!base) return null;
    if (/^(blob:|data:)/i.test(base)) return { url: base, kind: "blob" };
    try {
      return { url: new URL(base, baseHref).href, kind: "url" };
    } catch (e) {
      return null;
    }
  }
  function fileNameOf(src) {
    var base = splitLod(src).base.split(/[?#]/)[0];
    if (/^(blob:|data:)/i.test(base)) return "splat.splat";
    var seg = base.split("/").pop() || "splat.splat";
    try {
      seg = decodeURIComponent(seg);
    } catch (e) {}
    return seg || "splat.splat";
  }
  // Name for the uploaded edit: "<stem>-edited.splat" (not "-edited-edited").
  function editedName(name) {
    var stem = String(name || "splat").split(/[\\/]/).pop().replace(/\.(splat|ply|ksplat|spz|sog)$/i, "");
    stem = stem.replace(/(\.lod0)$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "splat";
    if (!/-edited$/i.test(stem)) stem += "-edited";
    return stem + ".splat";
  }
  // The new src for the entity: the old "#lod0=" belongs to the old file and is
  // always dropped; big files get a fresh preview afterwards (needLod).
  function planSave(opts) {
    var o = opts || {};
    var size = +o.size || 0;
    var thr = +o.threshold || LOD_THRESHOLD;
    return {
      mode: o.hasTarget ? "replace" : "add",
      src: splitLod(o.url).base,
      needLod: size > thr && /^\/?uploads\//.test(String(o.url || "")) && !!o.uploaded,
      persistent: !!o.uploaded,
    };
  }
  // Sanity check of a save payload from the page before we upload it.
  function checkSave(d) {
    if (!d || typeof d !== "object") return "empty message";
    if (d.error) return String(d.error).slice(0, 200); // the page could not export
    var b = d.blob;
    var isBlob = b && typeof b === "object" && typeof b.size === "number" && typeof b.arrayBuffer === "function";
    if (!isBlob) return "no file in the message";
    if (d.format && d.format !== "splat") return "unsupported format " + d.format;
    if (!b.size) return "the edited splat is empty (everything was deleted)";
    if (b.size % ROW !== 0) return "the file is not a valid .splat (size is not a multiple of 32 bytes)";
    return "";
  }
  // Close requests: "close" when clean, "confirm" when there are unsaved edits.
  function closeDecision(dirty, busy) {
    if (busy) return "wait";
    return dirty ? "confirm" : "close";
  }

  var logic = {
    PREFIX: PREFIX,
    LOD_THRESHOLD: LOD_THRESHOLD,
    isTrustedMessage: isTrustedMessage,
    targetOrigin: targetOrigin,
    splitLod: splitLod,
    resolveSource: resolveSource,
    fileNameOf: fileNameOf,
    editedName: editedName,
    planSave: planSave,
    checkSave: checkSave,
    closeDecision: closeDecision,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = logic;
  if (typeof document === "undefined" || typeof window === "undefined") return;

  /* ── Studio side (browser) ───────────────────────────────────────── */
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.splatEditor) return;

  var PAGE = "splat-editor/index.html";
  var STUB = "splat-editor/test/stub.html"; // protocol test stub (?splatEditorPage=stub)
  function pageUrl() {
    if (IAS.splatEditor && typeof IAS.splatEditor.page === "string" && /^splat-editor\//.test(IAS.splatEditor.page)) return IAS.splatEditor.page;
    return /[?&]splatEditorPage=stub(&|$)/.test(location.search) ? STUB : PAGE;
  }
  var READY_TIMEOUT = 20000;

  var modal, frame, bodyEl, startEl, confirmEl, busyEl, saveBtn, closeBtn, nameEl, statusEl;
  var isOpen = false, ready = false, dirty = false, busy = false, saving = false;
  var target = null; // the [gaussian-splatting] element being edited (null = a new splat)
  var pendingOpen = null; // message to send once the page says ready
  var readyTimer = null;
  var closeAfterSave = false;
  var lastFocus = null;

  function $(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtMB(n) {
    return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + " MB";
  }
  function toast(msg, kind, extra) {
    if (IAS.toast) {
      var o = extra || {};
      o.kind = kind || "info";
      return IAS.toast(msg, o);
    }
    console.log("[splat-editor] " + msg);
  }
  function ownOrigin() {
    return location.origin;
  }

  function injectCSS() {
    if ($("ias-splat-editor-css")) return;
    var l = document.createElement("link");
    l.id = "ias-splat-editor-css";
    l.rel = "stylesheet";
    l.href = "ias-splat-editor.css?v=2026-12-24g";
    document.head.appendChild(l);
  }

  /* ── Scene splats ────────────────────────────────────────────────── */
  function sceneSplats() {
    var sc = document.querySelector("a-scene");
    if (!sc) return [];
    return Array.prototype.slice.call(sc.querySelectorAll("[gaussian-splatting]"));
  }
  function splatSrc(el) {
    var d = el && el.getAttribute("gaussian-splatting");
    if (d && typeof d === "object") return d.src || "";
    var m = String(d || "").match(/src:\s*([^;]*)/);
    return m ? m[1].trim() : "";
  }
  function containerOf(el) {
    var p = el && el.parentElement;
    return p && p.tagName !== "A-SCENE" ? p : el;
  }
  var blobNames = {}; // blob: src → file name (edits saved without a server keep their name)
  function labelOf(el) {
    var c = containerOf(el);
    var id = (c && c.id) || "";
    var src = splatSrc(el);
    return { id: id, file: blobNames[splitLod(src).base] || fileNameOf(src) };
  }
  // The splat element for whatever the studio's transform editor has selected.
  function selectedSplat() {
    var ed = window.__activeEditor;
    var sel = ed && ed.selectedEntities;
    if (!sel || sel.length !== 1) return null;
    var el = sel[0] && sel[0].el;
    if (!el) return null;
    if (el.hasAttribute && el.hasAttribute("gaussian-splatting")) return el;
    return (el.querySelector && el.querySelector("[gaussian-splatting]")) || null;
  }
  function resolveTarget(t) {
    if (!t) return null;
    if (typeof t === "string") t = document.getElementById(t);
    else if (t && t.nodeType !== 1 && typeof t.id === "string" && t.id) t = document.getElementById(t.id); // an entry from .list()
    if (t && t.nodeType === 1) {
      if (t.hasAttribute("gaussian-splatting")) return t;
      return t.querySelector("[gaussian-splatting]");
    }
    return null;
  }

  /* ── Dialog ──────────────────────────────────────────────────────── */
  function buildModal() {
    if (modal) return;
    injectCSS();
    modal = document.createElement("div");
    modal.id = "ias-splat-editor-modal";
    modal.className = "modal-overlay";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "ias-se-title");
    modal.innerHTML =
      '<div class="ias-se-dialog">' +
      '<div class="ias-se-head">' +
      '<div class="ias-se-titles"><span class="ias-se-kicker" aria-hidden="true">Scene · 3D scan</span>' +
      '<h3 id="ias-se-title">Clean up a splat</h3></div>' +
      '<div class="ias-se-file"><span class="ias-se-name"></span><span class="ias-se-status" aria-live="polite"></span></div>' +
      '<div class="ias-se-tools">' +
      // the editor page has its own "Save to article" (Ctrl/⌘+S); this one is for pages without it
      '<button type="button" class="ias-se-save ias-se-primary" hidden disabled title="Put the cleaned splat into the article">Save to article</button>' +
      '<button type="button" class="ias-se-close" aria-label="Close the splat editor" title="Close (Esc)">×</button>' +
      "</div></div>" +
      '<div class="ias-se-body">' +
      '<iframe title="Splat editor" allow="fullscreen; clipboard-write"></iframe>' +
      '<div class="ias-se-start" hidden></div>' +
      '<div class="ias-se-busy" hidden><div class="ias-se-spinner" aria-hidden="true"></div><p></p></div>' +
      '<div class="ias-se-confirm" role="alertdialog" aria-labelledby="ias-se-confirm-title" hidden>' +
      '<h4 id="ias-se-confirm-title">Keep your changes?</h4>' +
      "<p>You cleaned up this splat but haven't saved it to the article yet.</p>" +
      '<div class="ias-se-actions">' +
      '<button type="button" data-act="keep">Keep editing</button>' +
      '<button type="button" data-act="discard">Discard changes</button>' +
      '<button type="button" class="ias-se-primary" data-act="save">Save to article</button>' +
      "</div></div>" +
      "</div></div>";
    document.body.appendChild(modal);
    frame = modal.querySelector("iframe");
    bodyEl = modal.querySelector(".ias-se-body");
    startEl = modal.querySelector(".ias-se-start");
    busyEl = modal.querySelector(".ias-se-busy");
    confirmEl = modal.querySelector(".ias-se-confirm");
    saveBtn = modal.querySelector(".ias-se-save");
    closeBtn = modal.querySelector(".ias-se-close");
    nameEl = modal.querySelector(".ias-se-name");
    statusEl = modal.querySelector(".ias-se-status");

    closeBtn.addEventListener("click", function () {
      requestClose();
    });
    saveBtn.addEventListener("click", function () {
      requestSave(false);
    });
    confirmEl.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-act]");
      if (!b || busy) return;
      var act = b.getAttribute("data-act");
      hideConfirm();
      if (act === "discard") close(true);
      else if (act === "save") requestSave(true);
      else focusFrame();
    });
    startEl.addEventListener("click", onStartClick);
    startEl.addEventListener("change", onStartFile);
    modal.addEventListener("mousedown", function (e) {
      // no click-outside-to-close: a stray click must not drop edits
      if (e.target === modal) e.preventDefault();
    });
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("message", onMessage);
    window.addEventListener("beforeunload", function (e) {
      if (isOpen && dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  function focusables() {
    if (!modal) return [];
    return Array.prototype.filter.call(
      modal.querySelectorAll("button, [href], input, select, textarea, iframe, [tabindex]:not([tabindex='-1'])"),
      function (el) {
        if (el.disabled) return false;
        if (el.closest("[hidden]")) return false;
        if (el === frame && startEl && !startEl.hidden) return false; // covered by the start screen
        return el.offsetWidth > 0 || el.offsetHeight > 0 || el === frame;
      },
    );
  }
  function onKeyDown(e) {
    if (!isOpen) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      if (busy) return;
      if (!confirmEl.hidden) {
        hideConfirm();
        focusFrame();
      } else requestClose();
      return;
    }
    if (e.key === "Tab") {
      // focus trap: cycle between the dialog's controls (the iframe counts as one)
      var f = focusables();
      if (!f.length) return;
      var i = f.indexOf(document.activeElement);
      var next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i < 0 || i >= f.length - 1 ? 0 : i + 1;
      e.preventDefault();
      e.stopPropagation();
      try {
        f[next].focus();
      } catch (err) {}
    }
  }
  function focusFrame() {
    setTimeout(function () {
      try {
        if (!startEl.hidden) {
          var b = startEl.querySelector("button");
          if (b) return b.focus();
        }
        frame.focus();
      } catch (e) {}
    }, 30);
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text || "";
  }
  function setDirty(v) {
    dirty = !!v;
    if (saveBtn) saveBtn.disabled = !ready || busy || startEl && !startEl.hidden;
    setStatus(dirty ? "Unsaved changes" : "");
    if (modal) modal.classList.toggle("is-dirty", dirty);
  }
  function setBusy(v, text) {
    busy = !!v;
    if (!busyEl) return;
    busyEl.hidden = !busy;
    busyEl.querySelector("p").textContent = text || "";
    saveBtn.disabled = busy || !ready;
    closeBtn.disabled = busy;
  }
  function setName(text) {
    if (nameEl) nameEl.textContent = text || "";
  }

  /* ── Pause / resume the studio's own render (as WebSplat does) ───── */
  var pausedScene = null, origRender = null;
  function noopRender() {}
  function pauseStudio() {
    var sc = document.querySelector("a-scene");
    if (!sc || pausedScene || typeof sc.render !== "function") return;
    origRender = sc.render;
    sc.render = noopRender;
    pausedScene = sc;
  }
  function resumeStudio() {
    var sc = pausedScene;
    pausedScene = null;
    if (sc && sc.render === noopRender && origRender) sc.render = origRender;
    origRender = null;
    var p = window.IAS_PERF || IAS.perf;
    if (p && typeof p.poke === "function") {
      try {
        p.poke();
      } catch (e) {}
    }
  }

  /* ── Open / close ────────────────────────────────────────────────── */
  function open(t) {
    if (window.IAS && IAS.websplat && IAS.websplat.isOpen && IAS.websplat.isOpen()) {
      try {
        IAS.websplat.close();
      } catch (e) {}
    }
    buildModal();
    if (isOpen && dirty) {
      toast("Save or close the splat you are editing first.", "warning");
      return Promise.resolve(false);
    }
    if (!isOpen) {
      lastFocus = document.activeElement;
      modal.classList.add("active");
      isOpen = true;
      pauseStudio();
    }
    hideConfirm();
    setBusy(false);
    setDirty(false);
    var el = resolveTarget(t);
    if (el) return openElement(el);
    if (t && ((t.file && typeof t.file !== "string") || t.blob)) return openFile(t.file || t.blob, t.name); // .list() entries carry file = a name, not a File
    if (t && t.url) return loadPage({ type: PREFIX + "open", url: resolveSource(t.url, location.href).url, name: t.name || fileNameOf(t.url) }, null, t.name || fileNameOf(t.url));
    showStart();
    return Promise.resolve(true);
  }

  function openElement(el) {
    var src = splatSrc(el);
    var r = resolveSource(src, location.href);
    var lab = labelOf(el);
    if (!r) {
      toast("This splat has no file to edit.", "error");
      showStart();
      return Promise.resolve(false);
    }
    var name = lab.file;
    if (r.kind === "blob") {
      // the page could read our blob: URL (same origin) but send the bytes to be safe
      setBusy(true, "Reading " + name + "…");
      loadFrame();
      return fetch(r.url)
        .then(function (res) {
          return res.blob();
        })
        .then(function (b) {
          setBusy(false);
          return loadPage({ type: PREFIX + "open", blob: b, name: name }, el, name);
        })
        .catch(function (err) {
          setBusy(false);
          toast("Couldn't read “" + name + "”: " + (err && err.message ? err.message : err), "error");
          showStart();
          return false;
        });
    }
    return loadPage({ type: PREFIX + "open", url: r.url, name: name }, el, name);
  }

  function openFile(file, name) {
    name = name || (file && file.name) || "splat.splat";
    // .ply is read by the page itself (API.md); saves always come back as .splat
    return loadPage({ type: PREFIX + "open", blob: file, name: name }, null, name);
  }

  function loadFrame() {
    var want = pageUrl();
    if (frame.getAttribute("src") !== want) {
      ready = false;
      frame.setAttribute("src", want);
      clearTimeout(readyTimer);
      readyTimer = setTimeout(function () {
        if (isOpen && !ready) {
          setBusy(false);
          toast("The splat editor page did not start. Reload the studio and try again.", "error", { timeout: 9000 });
        }
      }, READY_TIMEOUT);
    }
  }

  function loadPage(msg, el, name) {
    target = el || null;
    startEl.hidden = true;
    setName(name + (el ? " · " + (labelOf(el).id || "in the scene") : " · new"));
    pendingOpen = msg;
    if (frame.getAttribute("src") === pageUrl() && ready) flushOpen();
    else {
      setBusy(true, "Starting the editor…");
      loadFrame();
    }
    focusFrame();
    return Promise.resolve(true);
  }
  function flushOpen() {
    if (!pendingOpen || !ready) return;
    var msg = pendingOpen;
    pendingOpen = null;
    send(msg);
    setBusy(false);
    setDirty(false);
  }
  function send(msg) {
    var to = targetOrigin(ownOrigin());
    if (!to || !frame || !frame.contentWindow) return false;
    try {
      frame.contentWindow.postMessage(msg, to);
      return true;
    } catch (e) {
      console.warn("[splat-editor] postMessage failed", e);
      return false;
    }
  }

  function requestClose() {
    if (!isOpen) return;
    var d = closeDecision(dirty, busy);
    if (d === "close") close(true);
    else if (d === "confirm") showConfirm();
  }
  function close(force) {
    if (!modal || !isOpen) return;
    if (busy && !force) return;
    hideConfirm();
    modal.classList.remove("active");
    isOpen = false;
    ready = false;
    pendingOpen = null;
    target = null;
    closeAfterSave = false;
    clearTimeout(readyTimer);
    // unload the page: frees the editor's GPU memory (millions of splats)
    frame.setAttribute("src", "about:blank");
    setBusy(false);
    setDirty(false);
    resumeStudio();
    refreshPanel();
    var prev = lastFocus;
    setTimeout(function () {
      // the panel list may have been re-rendered: fall back to its first Edit button
      var back = prev && prev.isConnected ? prev : document.querySelector("#ias-se-block:not([hidden]) button[data-splat]");
      if (back && typeof back.focus === "function" && !isOpen) {
        try {
          back.focus();
        } catch (e) {}
      }
    }, 150);
  }
  function showConfirm() {
    confirmEl.hidden = false;
    var b = confirmEl.querySelector(".ias-se-primary");
    if (b) b.focus();
  }
  function hideConfirm() {
    if (confirmEl) confirmEl.hidden = true;
  }

  function requestSave(thenClose) {
    if (!ready || busy) return;
    closeAfterSave = !!thenClose;
    setBusy(true, "Getting the cleaned splat from the editor…");
    if (!send({ type: PREFIX + "request-save" })) {
      setBusy(false);
      toast("Couldn't reach the splat editor.", "error");
    }
  }

  /* ── Start screen: pick a splat ──────────────────────────────────── */
  function showStart() {
    target = null;
    setName("");
    var list = sceneSplats();
    var sel = selectedSplat();
    var items = list
      .map(function (el, i) {
        var lab = labelOf(el);
        return (
          '<li><button type="button" class="ias-se-pick' + (el === sel ? " is-selected" : "") + '" data-i="' + i + '">' +
          "<b>" + esc(lab.file) + "</b><span>" + esc(lab.id || "splat " + (i + 1)) + (el === sel ? " · selected" : "") + "</span></button></li>"
        );
      })
      .join("");
    startEl.innerHTML =
      '<div class="ias-se-start-card">' +
      "<h4>Which splat do you want to clean up?</h4>" +
      (items
        ? '<ul class="ias-se-picks">' + items + "</ul>"
        : "<p>There is no Gaussian splat in this scene yet. Open a <b>.splat</b> or <b>.ply</b> file; when you save, it is added to the scene.</p>") +
      '<div class="ias-se-actions">' +
      '<input type="file" accept=".splat,.ply" hidden>' +
      '<button type="button" class="ias-se-openfile' + (items ? "" : " ias-se-primary") + '">Open a file…</button>' +
      "</div>" +
      '<p class="ias-se-hint">Tip: capture a new scan in <b>Make a 3D scan</b>, add it to the scene, then clean it up here.</p>' +
      "</div>";
    startEl.hidden = false;
    startEl._list = list;
    setBusy(false);
    setDirty(false);
    focusFrame();
  }
  function onStartClick(e) {
    var of = e.target.closest && e.target.closest(".ias-se-openfile");
    if (of) {
      var inp = startEl.querySelector("input[type=file]");
      if (inp) inp.click();
      return;
    }
    var b = e.target.closest && e.target.closest(".ias-se-pick");
    if (!b) return;
    var el = (startEl._list || [])[+b.getAttribute("data-i")];
    if (el && el.isConnected) openElement(el);
  }
  function onStartFile(e) {
    var inp = e.target;
    if (!inp || inp.type !== "file" || !inp.files || !inp.files[0]) return;
    var f = inp.files[0];
    inp.value = "";
    if (!/\.(splat|ply)$/i.test(f.name)) {
      toast("Please pick a .splat or .ply file.", "warning");
      return;
    }
    openFile(f, f.name);
  }

  /* ── Messages from the page ──────────────────────────────────────── */
  function onMessage(ev) {
    if (!frame || !isTrustedMessage(ev, frame.contentWindow, ownOrigin())) return;
    var d = ev.data;
    switch (d.type) {
      case PREFIX + "ready":
        ready = true;
        clearTimeout(readyTimer);
        if (pendingOpen) flushOpen();
        else setBusy(false);
        setDirty(false);
        break;
      case PREFIX + "dirty":
        // the page reports "clean" as soon as it has sent a save; we stay dirty until it is stored
        if (saving && !d.dirty) break;
        if (busy) {
          dirty = !!d.dirty;
          break;
        }
        setDirty(!!d.dirty);
        break;
      case PREFIX + "close":
        if (typeof d.dirty === "boolean") dirty = d.dirty;
        requestClose();
        break;
      case PREFIX + "save":
        onSave(d);
        break;
    }
  }

  function onSave(d) {
    var why = checkSave(d);
    if (why) {
      setBusy(false);
      closeAfterSave = false;
      toast("Couldn't save the splat: " + why + ".", "error", { timeout: 9000 });
      return;
    }
    if (saving) return; // one save at a time
    saving = true;
    var name = editedName(d.name || (target ? labelOf(target).file : "splat"));
    var file;
    try {
      file = new File([d.blob], name, { type: "application/octet-stream" });
    } catch (e) {
      file = d.blob;
      try {
        file.name = name;
      } catch (e2) {}
    }
    var count = +d.count || Math.floor(d.blob.size / ROW);
    setBusy(true, "Saving " + name + " (" + fmtMB(d.blob.size) + ")…");
    var up = IAS.upload ? IAS.upload(file, { label: "Saving" }) : Promise.resolve({ url: URL.createObjectURL(file), uploaded: false });
    up.then(function (res) {
      saving = false;
      var el = target && target.isConnected ? target : null;
      var plan = planSave({ hasTarget: !!el, url: res.url, size: d.blob.size, uploaded: res.uploaded, threshold: window.IAS_SPLAT_LOD && IAS_SPLAT_LOD.THRESHOLD });
      if (/^blob:/i.test(plan.src)) blobNames[plan.src] = name;
      if (plan.mode === "replace") {
        el.setAttribute("gaussian-splatting", "src", plan.src);
      } else {
        if (typeof window.iasAddSplat !== "function") throw new Error("the studio's splat loader isn't ready");
        var box = window.iasAddSplat(plan.src);
        el = box && box.querySelector ? box.querySelector("[gaussian-splatting]") : null;
        target = el; // later saves in this session replace this one
        setName(name + (el ? " · " + (labelOf(el).id || "in the scene") : ""));
      }
      // big file: upload a quick-loading preview first, so the undo step holds the final src
      var lod = plan.needLod && window.IAS_SPLAT_LOD && el
        ? (setBusy(true, "Saving a quick-loading preview…"), IAS_SPLAT_LOD.attach(file, plan.src, el).catch(function () {}))
        : Promise.resolve(null);
      return lod.then(function () {
        finishSave(plan, name, count, d.blob.size);
      });
    }).catch(function (err) {
      saving = false;
      setBusy(false);
      setDirty(true);
      closeAfterSave = false;
      console.error("[splat-editor] save failed", err);
      toast("Couldn't save the splat: " + (err && err.message ? err.message : err), "error", { timeout: 9000 });
    });
  }


  function finishSave(plan, name, count, size) {
    if (IAS.history && typeof IAS.history.capture === "function") {
      try {
        IAS.history.capture(plan.mode === "replace" ? "edit splat" : "add splat");
      } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "splat-editor" } }));
    } catch (e) {}
    setBusy(false);
    setDirty(false);
    toast(
      (plan.mode === "replace" ? "Updated the splat in the article" : "Added the cleaned splat to the scene") +
        " (" + count.toLocaleString() + " splats, " + fmtMB(size) + ").",
      plan.persistent ? "success" : "warning", // IAS.upload already explained why it isn't stored
    );
    refreshPanel();
    if (closeAfterSave) close(true);
    closeAfterSave = false;
  }

  /* ── Entry point 1: Scene › 3D & pictures block ──────────────────── */
  function buildPanelBlock() {
    var panel = $("scene-elements-panel");
    if (!panel || $("ias-se-block")) return !!panel;
    var block = document.createElement("div");
    block.id = "ias-se-block";
    block.className = "content-block";
    block.hidden = true;
    block.innerHTML =
      "<label>Gaussian splats</label>" +
      '<p class="ias-se-blurb">Remove floaters and background junk, crop or straighten a 3D scan.</p>' +
      '<ul class="ias-se-rows"></ul>';
    block.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-splat]");
      if (!b) return;
      var list = sceneSplats();
      var el = list[+b.getAttribute("data-splat")];
      if (el) open(el);
    });
    var first = panel.querySelector(".content-block");
    if (first && first.parentNode) first.parentNode.insertBefore(block, first.nextSibling);
    else panel.appendChild(block);
    return true;
  }
  var refreshQueued = false;
  function refreshPanel() {
    if (refreshQueued) return;
    refreshQueued = true;
    setTimeout(function () {
      refreshQueued = false;
      if (!buildPanelBlock()) return;
      var block = $("ias-se-block");
      var list = sceneSplats();
      var sel = selectedSplat();
      block.hidden = !list.length;
      var ul = block.querySelector(".ias-se-rows");
      ul.innerHTML = list
        .map(function (el, i) {
          var lab = labelOf(el);
          var on = el === sel;
          return (
            '<li class="' + (on ? "is-selected" : "") + '"><span><b>' + esc(lab.file) + "</b>" +
            (on ? "<em>selected</em>" : "") + "</span>" +
            '<button type="button" class="' + (on ? "ias-se-primary" : "") + '" data-splat="' + i + '" title="Open ' + esc(lab.file) + ' in the splat editor">Edit splat</button></li>'
          );
        })
        .join("");
    }, 60);
  }
  // Selection has no event in transform-controls-multi.js: wrap the Editor's
  // select / clearSelection (prototype, so re-created editors are covered too).
  function hookSelection() {
    var E;
    try {
      // eslint-disable-next-line no-undef
      E = typeof Editor === "function" ? Editor : null;
    } catch (e) {
      E = null;
    }
    if (!E || !E.prototype || E.prototype.__iasSplatHook) return !!E;
    E.prototype.__iasSplatHook = true;
    ["select", "clearSelection", "deleteSelectedEntities"].forEach(function (m) {
      var orig = E.prototype[m];
      if (typeof orig !== "function") return;
      E.prototype[m] = function () {
        var r = orig.apply(this, arguments);
        refreshPanel();
        return r;
      };
    });
    return true;
  }
  function watchScene() {
    var sc = document.querySelector("a-scene");
    if (!sc || sc.__iasSplatWatch) return;
    sc.__iasSplatWatch = true;
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === "attributes" || m.addedNodes.length || m.removedNodes.length) {
            refreshPanel();
            return;
          }
        }
      }).observe(sc, { childList: true, subtree: false });
    } catch (e) {}
    // splat src changes (undo/redo, project open) re-create entities: childList covers them
  }

  /* ── Entry point 2: card in Scene › Make a 3D scan (Capture) ─────── */
  var CARD_ICON =
    '<svg viewBox="0 0 64 48" aria-hidden="true"><circle cx="30" cy="25" r="13" fill="#2E8C99"/><circle cx="22" cy="20" r="6" fill="#C99A2E"/><circle cx="36" cy="31" r="5" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2"/>' +
    '<circle cx="52" cy="10" r="3.5" fill="#D6452F"/><circle cx="57" cy="19" r="2.5" fill="#D6452F" opacity=".6"/><circle cx="8" cy="40" r="3" fill="#D6452F" opacity=".5"/>' +
    '<path d="M44 30 l14 14" stroke="#1B1A17" stroke-width="3" stroke-linecap="round"/><rect x="40" y="25" width="8" height="8" rx="2" fill="#F4EFE6" stroke="#1B1A17" stroke-width="2" transform="rotate(45 44 29)"/></svg>';
  function buildCaptureCard() {
    var panel = $("capture-panel");
    if (!panel) return false;
    if (panel.querySelector(".ias-se-card")) return true;
    var cards = panel.querySelector(".ias-ws-cards");
    var card = document.createElement("button");
    card.type = "button";
    card.className = "ias-ws-card ias-se-card";
    card.innerHTML =
      CARD_ICON +
      "<div><b>Clean up a splat (Splat editor)</b><span>Delete floaters and background, crop, straighten and save back to the article. No WebGPU needed.</span></div>";
    card.addEventListener("click", function (e) {
      // ias-websplat.js handles clicks on .ias-ws-card in this panel: keep it out
      e.stopPropagation();
      e.preventDefault();
      var sel = selectedSplat();
      var list = sceneSplats();
      open(sel || (list.length === 1 ? list[0] : null));
    });
    if (cards) cards.appendChild(card);
    else {
      var cb = panel.querySelector(".content-block") || panel;
      cb.appendChild(card);
    }
    return true;
  }

  /* ── Entry point 3: Ask the studio ───────────────────────────────── */
  function registerAssistant() {
    var A = IAS.assistant;
    if (!A || !Array.isArray(A.actions)) return false;
    if (A.actions.some(function (a) { return a.name === "edit_splat"; })) return true;
    A.actions.push({
      name: "edit_splat",
      cat: "core",
      need: "editScene",
      final: true,
      description: "Open the splat editor to clean up a Gaussian splat / 3D scan (delete floaters, crop, straighten). Use for 'clean up / edit the splat or scan'.",
      inputSchema: { type: "object", properties: { splat: { type: "string", description: "splat id or file name (omit = the selected or only splat)" } } },
      run: function (a) {
        var list = sceneSplats();
        var el = null, want = String((a && a.splat) || "").toLowerCase().trim();
        if (want)
          el = list.filter(function (s) {
            var lab = labelOf(s);
            return lab.id.toLowerCase() === want || lab.file.toLowerCase().indexOf(want) >= 0;
          })[0] || null;
        el = el || selectedSplat() || (list.length === 1 ? list[0] : null);
        open(el);
        var lab = el ? labelOf(el) : null;
        return {
          ok: true,
          summary: el ? "Opened " + lab.file + " in the splat editor" : list.length ? "Opened the splat editor: pick a splat" : "Opened the splat editor (no splat in the scene yet: open a file)",
        };
      },
    });
    return true;
  }

  /* ── Init ────────────────────────────────────────────────────────── */
  function init() {
    injectCSS();
    hookSelection();
    buildPanelBlock();
    watchScene();
    refreshPanel();
    buildCaptureCard();
    registerAssistant();
    // ias-websplat.js (Capture panel) and the scene load lazily: retry for a while
    var n = 0;
    var t = setInterval(function () {
      var a = buildCaptureCard();
      var b = registerAssistant();
      var c = hookSelection();
      watchScene();
      if ((a && b && c) || ++n > 120) clearInterval(t);
    }, 1000);
    document.addEventListener("ias:navchange", function (e) {
      var id = e.detail && e.detail.panelId;
      if (id === "capture-panel") buildCaptureCard();
      if (id === "scene-elements-panel") refreshPanel();
    });
    document.addEventListener("pointerup", function () {
      // clicks in the 3D view select through the transform editor
      if (!isOpen) refreshPanel();
    });
  }

  IAS.splatEditor = {
    open: open,
    close: function () {
      requestClose();
    },
    isOpen: function () {
      return isOpen;
    },
    isDirty: function () {
      return dirty;
    },
    list: function () {
      return sceneSplats().map(labelOf);
    },
    logic: logic,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
