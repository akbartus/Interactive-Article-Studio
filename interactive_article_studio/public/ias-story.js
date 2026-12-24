/* ias-story.js — undo/redo history, shortcuts, live preview, reader narration, scroll animations
 * One file instead of 5 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-history.js, ias-shortcuts.js, ias-preview.js, ias-reader.js, ias-animate.js
 */

/* ===== was ias-history.js ===== */
try {
// IAS.history + IAS.autosave — undo/redo and local autosave for the studio.
//
// Snapshots come from the project's own serializer
// (sceneManagerInstance.captureSceneData) and are restored with its
// restoreScene. Two cheaper restore paths avoid reloading models/splats:
//   * only transforms differ  -> transforms are written onto the existing
//     elements, nothing is reloaded;
//   * entities unchanged      -> restoreScene(data, { skipEntities: true }).
// Anything else (an entity/annotation added or removed) uses a full restore.
//
// Large strings (data-URL images etc.) are interned in a shared pool so 50
// snapshots do not hold 50 copies of the same image.
(function () {
  "use strict";
  window.IAS = window.IAS || {};
  var IAS = window.IAS;
  if (IAS.history) return;

  var MAX_STEPS = 50;
  var MAX_CHARS = 40e6; // rough memory cap for the undo stack
  var BIG = 8192; // strings longer than this are interned
  var BLOB_TAG = "\u0001ias:";

  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var MOD = isMac ? "\u2318" : "Ctrl+";

  // ───────────────────────── helpers ─────────────────────────
  function sm() {
    return window.sceneManagerInstance || null;
  }
  function sceneEl() {
    return document.querySelector("a-scene");
  }
  function fxApi() {
    return window.IAS_FX || IAS.fx || null;
  }
  function readFx() {
    // post-processing.js exposes IAS_FX.readStack and captureSceneData already
    // stores the stack in data.effects.stack, so nothing extra is needed then.
    if (window.IAS_FX && typeof window.IAS_FX.readStack === "function") return null;
    try {
      var api = fxApi();
      if (api) {
        if (typeof api.getStack === "function") return api.getStack();
        if (typeof api.serialize === "function") return api.serialize();
        if (api.stack !== undefined) return JSON.parse(JSON.stringify(api.stack));
      }
      var s = sceneEl();
      var raw = s && (s.getAttribute("data-fx-stack") || s.getAttribute("data-ias-fx"));
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }
  function writeFx(stack) {
    if (stack === null || stack === undefined) return;
    try {
      var api = fxApi();
      if (api) {
        if (typeof api.setStack === "function") return api.setStack(stack);
        if (typeof api.restore === "function") return api.restore(stack);
        if (typeof api.apply === "function") return api.apply(stack);
      }
      var s = sceneEl();
      if (s && s.hasAttribute("data-fx-stack")) {
        s.setAttribute("data-fx-stack", JSON.stringify(stack));
        s.emit && s.emit("ias-fx-stack-restored", { stack: stack });
      }
    } catch (e) {
      console.warn("[IAS.history] could not restore effects stack", e);
    }
  }

  // Full project data, minus view-only state (grid on/off is a view toggle with
  // its own closure state in index.html; restoring it would desync the button).
  function serialize() {
    var m = sm();
    if (!m || typeof m.captureSceneData !== "function") return null;
    var data = m.captureSceneData();
    delete data.grid;
    var fx = readFx();
    if (fx !== null) data.__fx = fx;
    return data;
  }

  // ── string interning ──
  var pool = new Map();
  function hashStr(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36) + "_" + s.length.toString(36);
  }
  function intern(data) {
    return JSON.stringify(data, function (k, v) {
      if (typeof v === "string" && v.length > BIG) {
        var key = hashStr(v);
        var n = 0;
        while (pool.has(key + (n ? "~" + n : "")) && pool.get(key + (n ? "~" + n : "")) !== v) n++;
        key = key + (n ? "~" + n : "");
        pool.set(key, v);
        return BLOB_TAG + key;
      }
      return v;
    });
  }
  function materialize(s) {
    return JSON.parse(s, function (k, v) {
      if (typeof v === "string" && v.indexOf(BLOB_TAG) === 0) {
        var key = v.slice(BLOB_TAG.length);
        return pool.has(key) ? pool.get(key) : "";
      }
      return v;
    });
  }
  function gcPool() {
    var used = new Set();
    // JSON.stringify writes the tag's U+0001 as the six characters "\u0001": match that form too,
    // otherwise every big string (data: pictures) was dropped from the pool and undo emptied them
    var re = /(?:\u0001|\\u0001)ias:([^"\\]+)/g;
    function scan(s) {
      if (!s) return;
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) used.add(m[1]);
    }
    stack.forEach(function (e) {
      scan(e.before);
      scan(e.after);
    });
    scan(current);
    pool.forEach(function (v, k) {
      if (!used.has(k)) pool.delete(k);
    });
  }

  // ───────────────────────── history core ─────────────────────────
  var stack = []; // [{label, before, after, time}]
  var idx = 0; // number of applied entries
  var current = null; // interned snapshot of the last committed state
  var applying = false;
  var quietUntil = 0;
  var pendingTimer = null;
  var pendingLabel = "Edit";
  var listeners = [];
  var ready = false;

  function emit() {
    var st = state();
    listeners.slice().forEach(function (fn) {
      try { fn(st); } catch (e) { console.error(e); }
    });
    try {
      window.dispatchEvent(new CustomEvent("ias:history", { detail: st }));
    } catch (e) {}
  }
  function state() {
    return {
      canUndo: idx > 0,
      canRedo: idx < stack.length,
      undoLabel: idx > 0 ? stack[idx - 1].label : null,
      redoLabel: idx < stack.length ? stack[idx].label : null,
      size: stack.length,
      index: idx,
    };
  }

  function trim() {
    var total = 0;
    stack.forEach(function (e) { total += e.after.length; });
    while (stack.length > MAX_STEPS || (stack.length > 1 && total > MAX_CHARS)) {
      var gone = stack.shift();
      total -= gone.after.length;
      idx = Math.max(0, idx - 1);
    }
    gcPool();
  }

  function push(entry) {
    stack.length = idx; // drop redo branch
    stack.push(entry);
    idx = stack.length;
    trim();
    emit();
    IAS.autosave && IAS.autosave._touched && IAS.autosave._touched();
    return entry;
  }

  // Commit the current project state as one undo step (skips identical states).
  function capture(label) {
    if (!ready || applying) return null;
    clearTimeout(pendingTimer);
    pendingTimer = null;
    var data;
    try {
      data = serialize();
    } catch (e) {
      console.warn("[IAS.history] serialize failed", e);
      return null;
    }
    if (!data) return null;
    var snap = intern(data);
    if (snap === current) return null;
    if (current === null) {
      current = snap;
      return null;
    }
    var entry = push({
      label: label || "Edit",
      before: current,
      after: snap,
      time: Date.now(),
    });
    current = snap;
    return entry;
  }

  // Debounced capture used by the automatic change detection.
  function schedule(label, delay) {
    if (!ready || applying) return;
    pendingLabel = label || pendingLabel || "Edit";
    clearTimeout(pendingTimer);
    var wait = Math.max(delay || 600, quietUntil - Date.now());
    pendingTimer = setTimeout(function () {
      pendingTimer = null;
      if (Date.now() < quietUntil) return schedule(pendingLabel, 50);
      capture(pendingLabel);
    }, wait);
  }

  function flush() {
    if (pendingTimer) capture(pendingLabel);
  }

  // ── applying a snapshot ──
  function entityKey(e) {
    // parent: a primitive moved into/out of a group needs a full restore
    // look/shadow (templates/api.js addModel tint/opacity/shadows) are set once at load
    return [e.type, e.src, e.id || "", e.kind || "", e.parent || "", e.look ? JSON.stringify(e.look) : "", e.shadow ? JSON.stringify(e.shadow) : ""].join("|");
  }
  function stripTransforms(list) {
    return JSON.stringify(
      (list || []).map(function (a) {
        var c = Object.assign({}, a);
        delete c.position;
        delete c.rotation;
        delete c.scale;
        return c;
      })
    );
  }
  function entityElements(scene) {
    // Same order as SceneManager.captureSceneData
    var els = [];
    scene.querySelectorAll("[gltf-model]").forEach(function (el) { els.push(el); });
    scene.querySelectorAll("[gaussian-splatting]").forEach(function (el) {
      els.push(el.parentElement);
    });
    scene.querySelectorAll("[data-ias-image]").forEach(function (el) { els.push(el); });
    scene.querySelectorAll("[data-ias-primitive]").forEach(function (el) { els.push(el); });
    return els;
  }
  function setTf(el, t) {
    if (!el || !t) return;
    ["position", "rotation", "scale"].forEach(function (k) {
      if (t[k] !== undefined && t[k] !== null) el.setAttribute(k, t[k]);
    });
  }

  function applyData(target, opts) {
    opts = opts || {};
    var m = sm();
    var scene = sceneEl();
    if (!m || !scene) return false;
    var fx = target.__fx;
    delete target.__fx;
    // keep the current grid state (view toggle, not project content)
    target.grid = { enabled: !!scene.querySelector("a-grid") };

    var cur = null;
    try { cur = serialize(); } catch (e) {}
    var full = !!opts.full || !cur;
    if (!full) {
      var a = (cur.entities || []).map(entityKey).join("\n");
      var b = (target.entities || []).map(entityKey).join("\n");
      if (a !== b) full = true;
      else if (JSON.stringify(cur.tooltips || []) !== JSON.stringify(target.tooltips || [])) full = true;
      else if (stripTransforms(cur.annotations) !== stripTransforms(target.annotations)) full = true;
    }

    var ed = window.__activeEditor;
    if (full) {
      try { ed && ed.clearSelection && ed.clearSelection(); } catch (e) {}
      m.restoreScene(target);
    } else {
      // Lightweight path: write transforms onto the live elements.
      var els = entityElements(scene);
      (target.entities || []).forEach(function (e, i) { setTf(els[i], e); });
      (target.annotations || []).forEach(function (an) {
        var el = scene.querySelector('[id="' + String(an.id).replace(/"/g, '\\"') + '"]');
        setTf(el, an);
      });
      m.restoreScene(target, { skipEntities: true });
      try { ed && ed.viewport && ed.viewport.updateTransform(); } catch (e) {}
    }
    writeFx(fx);
    // let sibling modules re-read the restored state
    setTimeout(function () {
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
      try { IAS.progress && IAS.progress.refresh && IAS.progress.refresh(); } catch (e) {}
      try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    }, 200);
    return true;
  }

  function applySnapshot(s, label) {
    flushPendingWithout();
    applying = true;
    try {
      applyData(materialize(s));
    } catch (e) {
      console.error("[IAS.history] restore failed", e);
      IAS.toast && IAS.toast("Could not restore that step", { kind: "error" });
    }
    current = s;
    // restoreScene finishes some UI work on timers (recording selectors, Editor
    // re-init). Absorb that normalisation into the baseline instead of
    // recording it as a new step (which would wipe the redo branch).
    quietUntil = Date.now() + 1100;
    setTimeout(function () {
      applying = false;
    }, 150);
    setTimeout(rebase, 1150);
    IAS.autosave && IAS.autosave._touched && IAS.autosave._touched();
  }
  function flushPendingWithout() {
    // a pending (not yet captured) edit is committed before moving in history
    if (pendingTimer) capture(pendingLabel);
  }
  function rebase() {
    if (pendingTimer) return; // a real edit happened meanwhile; let it capture
    try {
      var d = serialize();
      if (d) current = intern(d);
    } catch (e) {}
  }

  // the toast's words for a step label: "Picture: title picture" → "change to the title picture" (final fix round)
  var PIC_SAID = { replace: "picture replaced", "from library": "picture from the library", "made with AI": "picture made with AI", drop: "picture dropped in", add: "picture added", remove: "picture removed", "alt text": "change to the alt text", "caption & credit": "change to the caption & credit" };
  function said(label) {
    var m = /^Picture: (.+)$/.exec(String(label || ""));
    if (!m) return label;
    return PIC_SAID[m[1]] || (/picture$/i.test(m[1]) ? "change to the " + m[1] : "picture: " + m[1]);
  }
  function undo() {
    flush();
    if (idx === 0) return false;
    var e = stack[idx - 1];
    idx--;
    applySnapshot(e.before);
    emit();
    try { IAS.toast && IAS.toast.clearPictureNews && IAS.toast.clearPictureNews(); } catch (err) {}
    IAS.toast && IAS.toast("Undid: " + said(e.label), { timeout: 2000 });
    return true;
  }
  function redo() {
    flush();
    if (idx >= stack.length) return false;
    var e = stack[idx];
    idx++;
    applySnapshot(e.after);
    emit();
    IAS.toast && IAS.toast("Redid: " + said(e.label), { timeout: 2000 });
    return true;
  }

  // Clear history and take a fresh baseline (after load / restore).
  function reset() {
    clearTimeout(pendingTimer);
    pendingTimer = null;
    stack = [];
    idx = 0;
    current = null;
    quietUntil = Date.now() + 1100;
    emit();
    setTimeout(function () {
      try {
        var d = serialize();
        current = d ? intern(d) : null;
      } catch (e) {}
      gcPool();
    }, 1150);
  }

  // Called right before a destructive action that used to need confirm():
  // commits pending edits, lets the deletion run, then records it and offers Undo.
  function trackDelete(label) {
    flush();
    label = label || "Deleted";
    setTimeout(function () {
      var entry = capture(label);
      if (!entry) return;
      IAS.toast &&
        IAS.toast(label + " \u00b7 Undo", {
          kind: "info",
          timeout: 8000,
          action: {
            label: "Undo",
            ariaLabel: "Undo: " + label,
            onClick: function () {
              var pos = stack.indexOf(entry);
              if (pos === -1 || pos >= idx) return;
              // Undo back to (and including) the deletion; later steps stay redoable.
              while (idx > pos && IAS.history.undo()) {}
            },
          },
        });
    }, 0);
  }

  IAS.history = {
    push: function (entry) {
      // Custom command: { label, undo(), redo() } — stored with snapshot bookends.
      if (!entry || typeof entry.undo !== "function") return null;
      flush();
      return push({
        label: entry.label || "Edit",
        before: current,
        after: current,
        time: Date.now(),
        command: entry,
      });
    },
    capture: capture,
    // Merge every snapshot step recorded since state().index was `from` into one step
    // (ias-assistant.js: one undo step per assistant command). Custom command steps are left alone.
    squash: function (from, label) {
      flush();
      from = Math.max(0, from | 0);
      if (idx - from < 1) return null;
      var part = stack.slice(from, idx);
      if (part.some(function (e) { return e.command; })) return null;
      var merged = { label: label || part[part.length - 1].label, before: part[0].before, after: part[part.length - 1].after, time: Date.now() };
      stack.splice(from, idx - from, merged);
      idx = from + 1;
      stack.length = idx; // nothing to redo after a fresh command
      emit();
      return merged;
    },
    commit: capture, // alias used by other modules
    schedule: schedule,
    flush: flush,
    undo: function () { return runCmd(-1) || undo(); },
    redo: function () { return runCmd(1) || redo(); },
    canUndo: function () { return idx > 0; },
    canRedo: function () { return idx < stack.length; },
    reset: reset,
    trackDelete: trackDelete,
    serialize: serialize,
    state: state,
    on: function (type, fn) {
      if (type === "change" && typeof fn === "function") listeners.push(fn);
    },
    off: function (type, fn) {
      listeners = listeners.filter(function (f) { return f !== fn; });
    },
    _apply: function (data, opts) {
      // used by autosave restore
      applying = true;
      try { applyData(data, opts); } finally {
        quietUntil = Date.now() + 1100;
        setTimeout(function () { applying = false; }, 150);
      }
    },
    // Take the live state as the baseline without recording an undo step
    // (ias-collab.js calls this after applying a collaborator's change).
    adopt: function () {
      if (!ready) return;
      if (pendingTimer) capture(pendingLabel);
      try { var d = serialize(); if (d) current = intern(d); } catch (e) {}
    },
  };

  // Custom command entries (IAS.history.push) run their own undo/redo.
  function runCmd(dir) {
    flush();
    var e = dir < 0 ? stack[idx - 1] : stack[idx];
    if (!e || !e.command) return false;
    try {
      if (dir < 0) e.command.undo();
      else e.command.redo && e.command.redo();
    } catch (err) {
      console.error(err);
    }
    idx += dir;
    emit();
    return true;
  }

  // ───────────────────────── change detection ─────────────────────────
  function isOwnUi(t) {
    return t && t.closest && t.closest(".ias-safety-ui, .ias-toast-region, .ias-cheatsheet");
  }
  function describe(t) {
    if (!t || !t.closest) return "Edit";
    if (t.tagName === "CANVAS") return "Transform object";
    var b = t.closest("button, [role=button], .transform-icon, label");
    // Save / Add in a section dialog: "edit to section 2" (numbered like the list: the title card is not counted)
    var dlg = b && t.closest("#article-section-modal, [id='3d-section-modal'], #hotspot-section-modal, #video-section-modal, #audio-section-modal");
    if (dlg && /^(save|add|create|update|ok|done)$/i.test((b.textContent || "").trim())) {
      var i = -1, secs = [];
      try { i = articleStructure.currentEditIndex; secs = articleStructure.sections || []; } catch (e) {} // eslint-disable-line no-undef
      var off = secs[0] && secs[0].iasTitleCard ? 1 : 0;
      if (i === 0 && off) return "edit to the title card";
      return i >= 0 && i < secs.length ? "edit to section " + (i + 1 - off) : "new section";
    }
    var txt = b && (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent);
    txt = (txt || "").replace(/\s+/g, " ").trim();
    if (txt && txt.length > 32) txt = txt.slice(0, 31) + "\u2026";
    return txt || "Edit"; // the button's own words ("Delete section 2", "Move section 3 up"), never "Edit: Save"
  }
  function onInteract(ev) {
    if (!ready || isOwnUi(ev.target)) return;
    var delay = ev.type === "input" || ev.type === "keyup" ? 1000 : 600;
    var label =
      ev.type === "input" || ev.type === "change"
        ? (ev.target.closest && ev.target.closest(".ql-editor") ? "Edit text" : "Change setting")
        : describe(ev.target);
    schedule(label, delay);
  }
  ["pointerup", "click", "change", "input", "keyup", "drop"].forEach(function (t) {
    document.addEventListener(t, onInteract, true);
  });
  // Programmatic changes announced by other modules (timeline agent).
  document.addEventListener("ias:slides-changed", function () {
    if (!applying) schedule("Edit camera stops", 500);
  });
  document.addEventListener("ias:paths-changed", function () {
    if (!applying) schedule("Edit camera paths", 500);
  });

  // Assets arrive asynchronously (file loader): watch the scene's children.
  function watchScene() {
    var s = sceneEl();
    if (!s || !window.MutationObserver) return;
    new MutationObserver(function (muts) {
      if (applying || !ready) return;
      var relevant = muts.some(function (m) {
        return Array.prototype.some.call(m.addedNodes, isContent) ||
          Array.prototype.some.call(m.removedNodes, isContent);
      });
      if (relevant) schedule("Add/remove asset", 900);
    }).observe(s, { childList: true });
  }
  function isContent(n) {
    if (!n || n.nodeType !== 1) return false;
    if (n.tagName === "A-GRID") return false;
    return (
      n.hasAttribute("gltf-model") ||
      n.hasAttribute("data-ias-primitive") ||
      n.hasAttribute("data-ias-image") ||
      (n.querySelector && n.querySelector("[gaussian-splatting], a-troika-text")) ||
      n.tagName === "A-TROIKA-TEXT" ||
      /^(annotation-|splat)/.test(n.id || "")
    );
  }

  // Undo for entity deletion done by the transform editor (Delete key / button).
  function wrapEditor() {
    if (typeof Editor === "undefined" || !Editor.prototype) return; // eslint-disable-line no-undef
    var proto = Editor.prototype; // eslint-disable-line no-undef
    if (proto.__iasWrapped) return;
    var orig = proto.deleteSelectedEntities;
    if (typeof orig !== "function") return;
    proto.deleteSelectedEntities = function () {
      // The editor's own keydown handler fires even while typing: ignore that.
      if (IAS.shortcuts && IAS.shortcuts.isTyping && IAS.shortcuts.isTyping(document.activeElement)) return;
      var n = (this.selectedEntities || []).length;
      if (!n) return orig.apply(this, arguments);
      flush();
      var r = orig.apply(this, arguments);
      trackDelete(n > 1 ? n + " objects deleted" : "Object deleted");
      return r;
    };
    proto.__iasWrapped = true;
  }

  // ───────────────────────── UI: undo/redo buttons + status ─────────────────────────
  var bar = null;
  function getBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.className = "ias-safety-ui ias-safety-bar";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Edit history and save status");
    bar.innerHTML =
      '<button type="button" class="ias-sbtn" data-ias="undo" aria-label="Undo" disabled>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button>' +
      '<button type="button" class="ias-sbtn" data-ias="redo" aria-label="Redo" disabled>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg></button>' +
      '<span class="ias-save-status" data-ias="status"></span>';
    bar.querySelector('[data-ias="undo"]').addEventListener("click", function () {
      IAS.history.undo();
    });
    bar.querySelector('[data-ias="redo"]').addEventListener("click", function () {
      IAS.history.redo();
    });
    mountBar();
    return bar;
  }
  function mountBar() {
    var slot = document.getElementById("ias-topbar-status");
    if (slot) {
      if (bar.parentNode !== slot) slot.appendChild(bar);
      bar.classList.remove("ias-safety-bar--floating");
      // the slot is already a polite live region
      bar.querySelector('[data-ias="status"]').removeAttribute("aria-live");
      return true;
    }
    if (!bar.parentNode) document.body.appendChild(bar);
    bar.classList.add("ias-safety-bar--floating");
    bar.querySelector('[data-ias="status"]').setAttribute("aria-live", "polite");
    return false;
  }
  IAS._safetyBar = getBar;

  function renderButtons(st) {
    if (!bar) return;
    var u = bar.querySelector('[data-ias="undo"]');
    var r = bar.querySelector('[data-ias="redo"]');
    u.disabled = !st.canUndo;
    r.disabled = !st.canRedo;
    u.title = (st.undoLabel ? "Undo: " + st.undoLabel : "Undo") + " (" + MOD + "Z)";
    r.title =
      (st.redoLabel ? "Redo: " + st.redoLabel : "Redo") +
      " (" + (isMac ? "\u21e7\u2318Z" : "Ctrl+Shift+Z / Ctrl+Y") + ")";
    u.setAttribute("aria-label", st.undoLabel ? "Undo " + st.undoLabel : "Undo");
    r.setAttribute("aria-label", st.redoLabel ? "Redo " + st.redoLabel : "Redo");
    u.setAttribute("aria-keyshortcuts", isMac ? "Meta+Z" : "Control+Z");
    r.setAttribute("aria-keyshortcuts", isMac ? "Meta+Shift+Z" : "Control+Shift+Z Control+Y");
  }
  listeners.push(renderButtons);

  // ───────────────────────── autosave (IndexedDB write-ahead ring) ─────────────────────────
  // DB "ias-studio-safety" v1, single object store "kv" (no schema upgrade, so
  // a tab still running older code can never block it):
  //   "snap:<id>"  snapshot metadata {id, ts, sid, pkey, projectId, projectName,
  //                saved, size, stored, enc, blobs, thumb}; id = "<ts>-<sid>"
  //   "sdata:<id>" snapshot payload {enc: "gzip"|"json", data}
  //   "autosave"   legacy single record (migrated into the ring once)
  // The last RING snapshots are kept per tab session + project, so two tabs
  // never overwrite each other's autosave. Each tab session has a localStorage
  // record {beat, clean, handled}; "clean" is set on pagehide. A session that is
  // not clean, not handled and not alive (Web Lock / heartbeat) crashed.
  var DB_NAME = "ias-studio-safety";
  var STORE = "kv";
  var SNAP = "snap:";
  var SDATA = "sdata:";
  var RING = 10; // snapshots kept per tab session + project
  var GLOBAL_CAP = 40; // across all sessions/projects
  var GZIP_MIN = 32 * 1024; // compress payloads bigger than this
  var THUMB_MAX = 30 * 1024; // bytes
  var LS_FALLBACK = "ias.autosave.fallback";
  var LS_FALLBACK_MAX = 2e6; // chars (localStorage is ~5 MB, UTF-16)
  var LS_SESS = "ias.sess.";
  var BEAT_MS = 10000;
  var DEAD_MS = 45000; // no heartbeat for this long (and no Web Lock) = not alive
  var SERVER_EVERY = 60000; // periodic server-side autosave (local server only)
  var SID = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  var LOCK_PREFIX = "ias-sess-";
  // Earlier sessions of THIS browser tab (sessionStorage is per tab and
  // survives a reload): a reload only offers its own tab's unsaved work, never
  // the article another tab wrote.
  var SS_TAB = "ias.tab.sessions";
  var TAB_SIDS = (function () {
    var prev = [];
    try { prev = JSON.parse(sessionStorage.getItem(SS_TAB) || "[]") || []; } catch (e) { prev = []; }
    if (!Array.isArray(prev)) prev = [];
    try { sessionStorage.setItem(SS_TAB, JSON.stringify(prev.concat(SID).slice(-20))); } catch (e) {}
    return prev;
  })();

  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      try {
        if (!window.indexedDB) return reject(new Error("no indexedDB"));
        var req = indexedDB.open(DB_NAME, 1);
        // An open can queue forever behind another tab's pending upgrade:
        // give up after a while (fallback storage) and try again next write.
        var to = setTimeout(function () { reject(new Error("indexedDB open timed out")); }, 6000);
        req.onupgradeneeded = function () {
          req.result.createObjectStore(STORE);
        };
        req.onsuccess = function () {
          clearTimeout(to);
          var d = req.result;
          d.onversionchange = function () { try { d.close(); } catch (e) {} dbp = null; };
          d.onclose = function () { dbp = null; };
          resolve(d);
        };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error("indexedDB blocked")); };
      } catch (e) {
        reject(e);
      }
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  // fn(store) may return a request whose result is resolved after commit
  function idb(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        try {
          var t = d.transaction(STORE, mode);
          var req = fn(t.objectStore(STORE));
          t.oncomplete = function () { resolve(req && req.result); };
          t.onerror = function () { reject(t.error); };
          t.onabort = function () { reject(t.error || new Error("aborted")); };
        } catch (e) {
          reject(e);
        }
      });
    });
  }
  function idbGet(k) { return idb("readonly", function (s) { return s.get(k); }); }
  function idbDel(k) { return idb("readwrite", function (s) { return s.delete(k); }); }
  function snapList() {
    return idb("readonly", function (s) {
      return s.getAll(IDBKeyRange.bound(SNAP, SNAP + "\uffff"));
    }).then(function (a) {
      return (a || []).sort(function (x, y) { return y.ts - x.ts; });
    });
  }
  function snapPut(meta, payload) {
    return idb("readwrite", function (s) {
      s.put(payload, SDATA + meta.id);
      return s.put(meta, SNAP + meta.id);
    });
  }
  function snapDel(ids) {
    if (!ids.length) return Promise.resolve();
    return idb("readwrite", function (s) {
      ids.forEach(function (id) {
        s.delete(SNAP + id);
        s.delete(SDATA + id);
      });
    });
  }
  function snapPayload(id) {
    return idbGet(SDATA + id);
  }

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lsJSON(k) { try { return JSON.parse(lsGet(k) || "null"); } catch (e) { return null; } }

  // ── compression ──
  function canGzip() {
    return typeof CompressionStream === "function" && typeof DecompressionStream === "function" && typeof Response === "function";
  }
  function pack(str) {
    if (!canGzip() || str.length < GZIP_MIN) return Promise.resolve({ enc: "json", data: str });
    try {
      var s = new Blob([str]).stream().pipeThrough(new CompressionStream("gzip"));
      return new Response(s).arrayBuffer().then(
        function (buf) { return { enc: "gzip", data: buf }; },
        function () { return { enc: "json", data: str }; }
      );
    } catch (e) {
      return Promise.resolve({ enc: "json", data: str });
    }
  }
  function unpack(p) {
    if (!p) return Promise.reject(new Error("missing snapshot data"));
    if (p.enc !== "gzip") return Promise.resolve(p.data);
    return new Response(new Blob([p.data]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  function storedSize(p) {
    return p.enc === "gzip" ? p.data.byteLength : p.data.length;
  }

  // ── thumbnail (small JPEG of the 3D view) ──
  var thumbCanvas = null;
  function captureThumb() {
    try {
      var s = sceneEl();
      if (!s || !s.renderer || !s.canvas || !s.camera || !s.object3D) return null;
      if (s.is && (s.is("vr-mode") || s.is("ar-mode"))) return null;
      var src = s.canvas;
      if (!src.width || !src.height) return null;
      // The WebGL drawing buffer is cleared after each composite, so render
      // once and copy it in the same task.
      s.renderer.render(s.object3D, s.camera);
      var w = 160;
      var h = Math.max(1, Math.round((w * src.height) / src.width));
      if (h > 120) { h = 120; w = Math.max(1, Math.round((h * src.width) / src.height)); }
      thumbCanvas = thumbCanvas || document.createElement("canvas");
      thumbCanvas.width = w;
      thumbCanvas.height = h;
      var c = thumbCanvas.getContext("2d");
      c.fillStyle = "#1b1a17";
      c.fillRect(0, 0, w, h);
      c.drawImage(src, 0, 0, w, h);
      for (var q = 0.7; q >= 0.25; q -= 0.15) {
        var url = thumbCanvas.toDataURL("image/jpeg", q);
        if (Math.ceil(((url.length - 23) * 3) / 4) <= THUMB_MAX) return url;
      }
    } catch (e) {} // tainted canvas, lost context, …
    return null;
  }

  var AS = {
    dirty: false,
    saving: false,
    failed: false,
    lastAutosaveAt: 0,
    lastExplicitSave: Number(lsGet("ias.lastExplicitSave")) || 0,
    lastServerAutosave: 0,
    serverDirty: false,
    writeTimer: null,
    offer: null,
    recoveredAt: 0,
    lastHash: null,
    lastSize: 0,
    lastWriteMs: 0,
    mode: "idb", // "idb" | "ls" (localStorage fallback) | "off"
    warned: {},
    simulateCrash: false,
  };

  function warnOnce(key, msg, kind) {
    if (AS.warned[key]) return;
    AS.warned[key] = true;
    IAS.toast && IAS.toast(msg, { kind: kind || "warning", timeout: 9000 });
  }

  function fmtAgo(t) {
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return s + "s ago";
    var m = Math.round(s / 60);
    if (m < 60) return m + "m ago";
    return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  function fmtTime(t) {
    var d = new Date(t);
    var today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function renderStatus() {
    if (!bar) return;
    var el = bar.querySelector('[data-ias="status"]');
    var text, cls;
    if (AS.saving) { text = "Saving…"; cls = "saving"; }
    else if (AS.failed) { text = "Autosave off"; cls = "error"; }
    else if (AS.recoveredAt && !AS.dirty) { text = "Recovered"; cls = "recovered"; }
    else if (AS.dirty) { text = "Unsaved changes"; cls = "dirty"; }
    else if (AS.lastAutosaveAt || AS.lastExplicitSave) {
      // "Saved" only for a real Save; a browser-only autosave reads "Backed up"
      // (the project name's dot still says the project itself is unsaved).
      // Short words only: the times are in the tooltip (the top bar cut "Backed up · 0…").
      // journalist panel A9: one plain save status ("Backed up" worried people)
      text = AS.lastExplicitSave >= AS.lastAutosaveAt ? "Saved" : "Kept in this browser";
      cls = "saved";
    } else { text = ""; cls = ""; }
    if (el.textContent !== text) el.textContent = text;
    el.className = "ias-save-status" + (cls ? " ias-save-status--" + cls : "");
    el.title =
      (text === "Kept in this browser" ? "Kept in this browser. Download a copy to be safe. " : "") +
      (AS.failed ? "Browser storage unavailable or full; autosave is paused. " : "") +
      (AS.mode === "ls" ? "Autosave is using limited fallback storage (latest copy only). " : "") +
      (AS.recoveredAt ? "Recovered unsaved work at " + fmtTime(AS.recoveredAt) + ". " : "") +
      (AS.lastAutosaveAt ? "Autosaved in this browser at " + fmtTime(AS.lastAutosaveAt) + ". " : "") +
      (AS.lastServerAutosave ? "Autosaved to the local server at " + fmtTime(AS.lastServerAutosave) + ". " : "") +
      "Last saved to server: " + (AS.lastExplicitSave ? fmtTime(AS.lastExplicitSave) : "never") +
      ". Save to server with " + MOD + "S. Project › Restore from autosave… lists local snapshots.";
  }

  // ── project identity ──
  function projInfo() {
    var p = IAS.project;
    var id = null, name = "";
    try { id = p && p.id != null ? p.id : (sm() && sm().currentProjectId) || null; } catch (e) {}
    try { name = (p && p.name) || ""; } catch (e) {}
    return { id: id, name: name || "Untitled article", pkey: id != null ? "p" + id : "u" };
  }

  // ── tab sessions: heartbeat, clean-shutdown flag, Web Lock ──
  function sessWrite(extra) {
    var rec = lsJSON(LS_SESS + SID) || { started: Date.now() };
    rec.beat = Date.now();
    rec.clean = false;
    rec.pkey = projInfo().pkey;
    if (extra) for (var k in extra) rec[k] = extra[k];
    lsSet(LS_SESS + SID, JSON.stringify(rec));
  }
  function sessAll() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LS_SESS) === 0) {
          var v = lsJSON(k);
          if (v) out[k.slice(LS_SESS.length)] = v;
        }
      }
    } catch (e) {}
    return out;
  }
  function sessMark(sid, fields) {
    var rec = lsJSON(LS_SESS + sid);
    if (!rec) rec = { beat: 0 };
    for (var k in fields) rec[k] = fields[k];
    lsSet(LS_SESS + sid, JSON.stringify(rec));
  }
  function holdLock() {
    try {
      if (navigator.locks && navigator.locks.request) {
        navigator.locks.request(LOCK_PREFIX + SID, function () { return new Promise(function () {}); }).catch(function () {});
      }
    } catch (e) {}
  }
  // resolves with { sid: true } for sessions that are still open in some tab
  function liveSessions() {
    var live = {};
    live[SID] = true;
    var now = Date.now();
    var all = sessAll();
    var viaLocks = navigator.locks && navigator.locks.query
      ? navigator.locks.query().then(function (st) {
          (st.held || []).forEach(function (l) {
            if (l.name && l.name.indexOf(LOCK_PREFIX) === 0) live[l.name.slice(LOCK_PREFIX.length)] = true;
          });
          return true;
        }, function () { return false; })
      : Promise.resolve(false);
    return viaLocks.then(function (haveLocks) {
      if (!haveLocks) {
        Object.keys(all).forEach(function (sid) {
          if (!all[sid].clean && now - (all[sid].beat || 0) < DEAD_MS) live[sid] = true;
        });
      }
      Object.keys(peers).forEach(function (sid) { live[sid] = true; });
      return live;
    });
  }
  function onPageHide() {
    if (AS.simulateCrash) return; // test hook: leave the session "unclean"
    refreshSave();
    sessMark(SID, { clean: true, beat: Date.now() });
    if (bc) try { bc.postMessage({ t: "bye", sid: SID }); } catch (e) {}
  }

  // ── multiple tabs: BroadcastChannel presence ──
  var bc = null;
  var peers = {}; // sid -> { pkey, name, seen }
  try { bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("ias-autosave") : null; } catch (e) { bc = null; }
  function announce(type) {
    if (!bc) return;
    var p = projInfo();
    try { bc.postMessage({ t: type || "here", sid: SID, pkey: p.pkey, name: p.name }); } catch (e) {}
  }
  function conflictFor(pkey) {
    if (pkey === "u") return null; // unsaved scenes are never "the same project"
    var now = Date.now();
    for (var sid in peers) {
      if (peers[sid].pkey === pkey && now - peers[sid].seen < 3 * BEAT_MS) return peers[sid];
    }
    return null;
  }
  function checkConflict() {
    var p = projInfo();
    var c = conflictFor(p.pkey);
    if (c && !AS.warned["tab:" + p.pkey]) {
      AS.warned["tab:" + p.pkey] = true;
      IAS.toast &&
        IAS.toast("This project is open in another tab. Edit it in one tab only; saves from both tabs would overwrite each other.", {
          kind: "warning",
          timeout: 12000,
        });
    }
    return c;
  }
  if (bc) {
    bc.onmessage = function (ev) {
      var m = ev.data || {};
      if (!m.sid || m.sid === SID) return;
      if (m.t === "bye") { delete peers[m.sid]; return; }
      peers[m.sid] = { pkey: m.pkey, name: m.name, seen: Date.now() };
      if (m.t === "hello") announce("here");
      if (ready) checkConflict();
    };
  }

  // ── writing ──
  function idle(fn) {
    if (typeof requestIdleCallback === "function") requestIdleCallback(function () { fn(); }, { timeout: 3000 });
    else setTimeout(fn, 0);
  }
  function debounceMs() {
    // 4 s for normal projects; longer for big ones or slow writes
    return Math.min(20000, Math.round(4000 + (AS.lastSize / 1e6) * 2500 + AS.lastWriteMs * 3));
  }
  function isQuota(err) {
    return !!err && (err.name === "QuotaExceededError" || err.code === 22 || /quota/i.test(String(err.name || "") + " " + String(err.message || "")));
  }
  function blobCount(json) {
    return (json.match(/"blob:[^"]+"/g) || []).length;
  }

  // delete the oldest snapshots so the ring holds RING per session+project and
  // GLOBAL_CAP overall; with `extra`, also free that many more (quota recovery)
  function prune(extra) {
    return snapList().then(function (all) {
      var del = [];
      var perKey = {};
      all.forEach(function (m, i) {
        var k = m.sid + "|" + m.pkey;
        perKey[k] = (perKey[k] || 0) + 1;
        if (perKey[k] > RING || i >= GLOBAL_CAP) del.push(m.id);
      });
      if (extra) {
        var keep = all.filter(function (m) { return del.indexOf(m.id) === -1; });
        // never delete the newest snapshot overall
        for (var j = keep.length - 1; j > 0 && extra > 0; j--, extra--) del.push(keep[j].id);
      }
      return snapDel(del).then(function () { return del.length; });
    });
  }

  function writeLsFallback(json, meta) {
    if (json.length > LS_FALLBACK_MAX) return false;
    var rec = JSON.stringify({ ts: meta.ts, sid: SID, projectId: meta.projectId, projectName: meta.projectName, saved: meta.saved, data: json });
    if (lsSet(LS_FALLBACK, rec)) return true;
    lsDel(LS_FALLBACK);
    return lsSet(LS_FALLBACK, rec);
  }

  function writeAutosave(clean) {
    clearTimeout(AS.writeTimer);
    AS.writeTimer = null;
    if (collabActive()) return Promise.resolve(); // the live session's server state is the truth
    if (AS.saving) { AS.pending = true; return Promise.resolve(); }
    var data;
    try { data = serialize(); } catch (e) { return Promise.resolve(); }
    if (!data) return Promise.resolve();
    var json;
    try { json = JSON.stringify(data); } catch (e) { return Promise.resolve(); }
    var h = hashStr(json) + (clean ? "s" : "");
    var p = projInfo();
    if (h === AS.lastHash && AS.lastPkey === p.pkey) {
      AS.dirty = false;
      renderStatus();
      return Promise.resolve();
    }
    var t0 = Date.now();
    var meta = {
      id: t0 + "-" + SID,
      ts: t0,
      sid: SID,
      pkey: p.pkey,
      projectId: p.id,
      projectName: p.name,
      saved: !!clean,
      size: json.length,
      blobs: blobCount(json),
      thumb: captureThumb(),
    };
    AS.saving = true;
    renderStatus();
    sessWrite();

    function done(mode) {
      AS.saving = false;
      AS.failed = false;
      AS.dirty = false;
      AS.mode = mode;
      AS.lastAutosaveAt = t0;
      AS.lastHash = h;
      AS.lastPkey = p.pkey;
      AS.lastSize = json.length;
      AS.lastWriteMs = Date.now() - t0;
      renderStatus();
      if (AS.pending) { AS.pending = false; scheduleAutosave(500); }
    }
    function fail(err) {
      AS.saving = false;
      if (writeLsFallback(json, meta)) {
        if (AS.mode !== "ls") {
          warnOnce("ls", isQuota(err)
            ? "Browser storage is full: autosave keeps only the latest copy. Save to the server with " + MOD + "S."
            : "Autosave is using limited browser storage (latest copy only). Save to the server with " + MOD + "S.");
        }
        done("ls");
        return;
      }
      warnOnce("off", isQuota(err)
        ? "Autosave paused: browser storage is full. Save to the server with " + MOD + "S."
        : "Autosave unavailable in this browser. Save to the server with " + MOD + "S.", "error");
      AS.failed = true;
      AS.mode = "off";
      renderStatus();
    }

    return pack(json)
      .then(function (payload) {
        meta.enc = payload.enc;
        meta.stored = storedSize(payload);
        var attempt = 0;
        function put() {
          return snapPut(meta, payload).catch(function (err) {
            if (!isQuota(err) || attempt >= 3) throw err;
            attempt++;
            if (attempt >= 2) meta.thumb = null;
            // free space: oldest snapshots first, more on each retry
            return prune(attempt * 4).then(put);
          });
        }
        return put();
      })
      .then(function () {
        if (AS.mode === "ls") lsDel(LS_FALLBACK); // IndexedDB works again
        done("idb");
        return prune(0).catch(function () {});
      })
      .catch(fail);
  }
  // (named scheduleAutosave: a second "schedule" here silently replaced the undo
  // history's schedule() above — same scope — so ordinary edits never became undo steps)
  function scheduleAutosave(ms) {
    clearTimeout(AS.writeTimer);
    AS.writeTimer = setTimeout(function () {
      AS.writeTimer = null;
      idle(function () { writeAutosave(false); });
    }, ms == null ? debounceMs() : ms);
  }

  // ── periodic server-side autosave (local Article Studio server, never cloud) ──
  function serverAutosave() {
    if (!ready || !AS.serverDirty || AS.serverBusy || collabActive()) return;
    // OFF by default (user's choice): the server copy only changes on an explicit Save.
    // Opt in with localStorage["ias.serverAutosave"] = "on". Local crash-safe snapshots are unaffected.
    if (lsGet("ias.serverAutosave") !== "on") return;
    var p = projInfo();
    if (p.id == null) return;
    if (conflictFor(p.pkey)) return; // another tab edits it: never overwrite each other
    var m = sm();
    if (!m || typeof m.captureSceneData !== "function") return;
    var data;
    try { data = m.captureSceneData(); } catch (e) { return; }
    AS.serverBusy = true;
    AS.serverDirty = false;
    fetch("/api/project/" + encodeURIComponent(p.id), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: p.name, data: data }),
    })
      .then(function (res) {
        var ct = (res.headers && res.headers.get("content-type")) || "";
        if (!res.ok || ct.indexOf("json") === -1) throw new Error("server autosave failed " + res.status);
        AS.lastServerAutosave = Date.now();
        renderStatus();
      })
      .catch(function () {
        AS.serverDirty = true; // offline / no server: try again next round
      })
      .then(function () { AS.serverBusy = false; });
  }

  // ── reading / restoring ──
  function readSnapshot(id) {
    if (id === "ls-fallback") {
      var r = lsJSON(LS_FALLBACK);
      return r ? Promise.resolve(r.data) : Promise.reject(new Error("missing"));
    }
    return snapPayload(id).then(unpack);
  }
  function listSnapshots() {
    return snapList()
      .catch(function () { return []; })
      .then(function (list) {
        var r = lsJSON(LS_FALLBACK);
        if (r && r.data) {
          list.push({
            id: "ls-fallback", ts: r.ts, sid: r.sid, projectId: r.projectId, projectName: r.projectName,
            pkey: r.projectId != null ? "p" + r.projectId : "u", saved: r.saved, size: r.data.length,
            stored: r.data.length, enc: "json", blobs: blobCount(r.data), thumb: null, fallback: true,
          });
          list.sort(function (a, b) { return b.ts - a.ts; });
        }
        return list;
      });
  }

  // In a live collaboration session the server's shared state is the truth;
  // restoring a local autosave over it would broadcast stale content.
  function collabActive() {
    try {
      if (window.IAS && IAS.collab && IAS.collab.state && IAS.collab.state.status === "live") return true;
      return new URLSearchParams(location.search).has("room");
    } catch (e) { return false; }
  }
  function offerRestore(meta) {
    if (collabActive()) return;
    // offered once per browser-tab session: it hides by itself (or with ×) and does not come back on reload;
    // Project › Restore from autosave… still lists it
    var seenKey = "ias.restore.offered";
    try { if (sessionStorage.getItem(seenKey)) return; sessionStorage.setItem(seenKey, String(meta.id)); } catch (e) {}
    AS.offer = meta;
    // name the article: the snapshot may come from another (closed) tab
    var what = "“" + (meta.projectName || "Untitled article") + "” from " + fmtTime(meta.ts);
    IAS.toast &&
      IAS.toast("Restore unsaved work " + what + "? It replaces what is open here. (Later: Project › Restore from autosave…)", {
        kind: "info",
        timeout: 20000,
        action: {
          label: "Restore",
          ariaLabel: "Restore unsaved work " + what,
          onClick: function () { restoreSnapshot(meta); },
        },
      });
  }
  function restoreSnapshot(meta) {
    if (collabActive()) {
      IAS.toast && IAS.toast("Restoring a local autosave isn't available during a live session. Use Versions instead.", { kind: "warning" });
      return Promise.resolve(false);
    }
    return readSnapshot(meta.id)
      .then(function (json) {
        var data = JSON.parse(json);
        flush();
        IAS.history._apply(data, { full: true });
        AS.offer = null;
        AS.recoveredAt = Date.now();
        if (meta.sid && meta.sid !== SID) sessMark(meta.sid, { handled: true });
        // The snapshot belongs to its own project: adopt that identity, so a
        // later Save never writes it over the different project open in this tab.
        var snapPkey = meta.pkey || (meta.projectId != null ? "p" + meta.projectId : "u");
        try {
          if (snapPkey !== projInfo().pkey && IAS.project && IAS.project.setIdentity) {
            IAS.project.setIdentity(meta.projectId != null ? meta.projectId : null, meta.projectName || "");
            setTimeout(function () { sessWrite(); announce("here"); checkConflict(); }, 100);
          } else if (meta.projectName && IAS.project && IAS.project.setName) IAS.project.setName(meta.projectName);
        } catch (e) {}
        // Record it as an undoable step once the restore has settled.
        setTimeout(function () {
          capture("Restore unsaved work");
          AS.recoveredAt = Date.now();
          writeAutosave(false);
        }, 1300);
        var blobs = blobCount(json);
        IAS.toast &&
          IAS.toast(
            blobs
              ? "Unsaved work restored. " + blobs + " uploaded file(s) from the earlier session must be added again."
              : "Unsaved work restored.",
            { kind: blobs ? "warning" : "success", timeout: blobs ? 9000 : 4000 }
          );
        renderStatus();
        return true;
      })
      .catch(function () {
        IAS.toast && IAS.toast("That autosave could not be read.", { kind: "error" });
        return false;
      });
  }

  // Recovery dialog lives in ias-recovery.js, loaded on demand.
  var recP = null;
  function loadRecovery() {
    if (IAS.recovery) return Promise.resolve(IAS.recovery);
    if (recP) return recP;
    recP = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      var me = document.querySelector('script[src*="ias-history.js"]');
      s.src = me ? me.src.replace(/ias-history\.js.*$/, "ias-recovery.js") : "ias-recovery.js";
      s.onload = function () { IAS.recovery ? resolve(IAS.recovery) : reject(new Error("no IAS.recovery")); };
      s.onerror = function () { recP = null; reject(new Error("ias-recovery.js failed to load")); };
      document.head.appendChild(s);
    });
    return recP;
  }

  IAS.autosave = {
    now: function () { return writeAutosave(false); },
    markSaved: function () {
      AS.lastExplicitSave = Date.now();
      lsSet("ias.lastExplicitSave", String(AS.lastExplicitSave));
      AS.offer = null;
      AS.dirty = false;
      AS.serverDirty = false;
      // write a clean copy so a reload does not offer to "restore" saved work
      setTimeout(function () { writeAutosave(true); }, 1200);
      setTimeout(function () { sessWrite(); announce("here"); checkConflict(); }, 100);
      renderStatus();
    },
    status: function () {
      return {
        dirty: AS.dirty,
        saving: AS.saving,
        failed: AS.failed,
        mode: AS.mode,
        lastAutosaveAt: AS.lastAutosaveAt,
        lastExplicitSave: AS.lastExplicitSave,
        lastServerAutosave: AS.lastServerAutosave,
        recoveredAt: AS.recoveredAt,
        session: SID,
        debounceMs: debounceMs(),
      };
    },
    // local snapshot ring (newest first) — works offline
    list: listSnapshots,
    read: readSnapshot,
    restore: function (metaOrId) {
      if (typeof metaOrId === "object") return restoreSnapshot(metaOrId);
      return listSnapshots().then(function (l) {
        var m = l.filter(function (x) { return x.id === metaOrId; })[0];
        return m ? restoreSnapshot(m) : false;
      });
    },
    discard: function (ids) {
      ids = [].concat(ids);
      if (ids.indexOf("ls-fallback") !== -1) lsDel(LS_FALLBACK);
      return snapDel(ids.filter(function (i) { return i !== "ls-fallback"; })).catch(function () {});
    },
    markHandled: function (sids) { [].concat(sids).forEach(function (s) { if (s !== SID) sessMark(s, { handled: true }); }); },
    openTimeline: function () {
      return loadRecovery().then(
        function (r) { r.open({ mode: "timeline" }); },
        function () { IAS.toast && IAS.toast("The autosave list could not be opened.", { kind: "error" }); }
      );
    },
    fmtTime: fmtTime,
    fmtAgo: fmtAgo,
    collabActive: collabActive,
    session: SID,
    // a promise: true when a browser refresh brought this tab's article back
    refreshed: function () { return refreshed; },
    // logging out: the next person in this tab must not get the article back
    forgetRefresh: function () { AS.loggedOut = true; refreshDrop(); },
    _touched: function () {
      if (!ready) return;
      AS.dirty = true;
      AS.serverDirty = true;
      if (AS.recoveredAt && Date.now() - AS.recoveredAt > 4000) AS.recoveredAt = 0;
      renderStatus();
      scheduleAutosave();
    },
    // test hooks
    _simulateCrash: function () { AS.simulateCrash = true; },
    _state: AS,
  };

  // Which crashed sessions have unsaved work worth recovering?
  function findCrashed(current) {
    return Promise.all([liveSessions(), listSnapshots()]).then(function (r) {
      var live = r[0], snaps = r[1];
      var sess = sessAll();
      var crashed = {};
      snaps.forEach(function (m) {
        if (live[m.sid] || crashed[m.sid] === false) return;
        var s = sess[m.sid];
        if (!s || s.clean || s.handled) return;
        if (crashed[m.sid]) return;
        // newest snapshot of that session (list is newest first)
        crashed[m.sid] = !m.saved && m.ts > AS.lastExplicitSave ? m : false;
      });
      var sids = Object.keys(crashed).filter(function (k) { return crashed[k]; });
      return { sids: sids, snaps: snaps, live: live, sess: sess };
    }).then(function (info) {
      if (!info.sids.length || !current) return info;
      // ignore a crash whose last snapshot equals what is already on screen
      return Promise.all(info.sids.map(function (sid) {
        var m = info.snaps.filter(function (x) { return x.sid === sid; })[0];
        return readSnapshot(m.id).then(function (j) { return j === current ? null : sid; }, function () { return sid; });
      })).then(function (keep) {
        info.sids.forEach(function (sid) { if (keep.indexOf(sid) === -1) sessMark(sid, { handled: true }); });
        info.sids = keep.filter(Boolean);
        return info;
      });
    });
  }

  // ── browser refresh: reopen the same article at the same step ──
  // Leaving the page writes {article, identity, step} to sessionStorage (this tab only, and
  // written at once, unlike IndexedDB). A reload reads it back; a new visit never does.
  // Too big for sessionStorage: "json" is left out and this tab's newest snapshot is used.
  var SS_REFRESH = "ias.tab.refresh";
  var REFRESH_MAX = 2.4e6; // chars (sessionStorage is ~5 MB, UTF-16)
  function refreshDrop() { try { sessionStorage.removeItem(SS_REFRESH); } catch (e) {} }
  function articleIsEmpty(d) {
    var a = (d && d.articleStructure) || {};
    return !d || !((a.sections || []).length || (d.entities || []).length || (d.annotations || []).length || (d.cameraRecordings || []).length);
  }
  function refreshSave() {
    if (AS.refresh) return; // refreshed again before the article was back: keep the first record
    if (AS.loggedOut || collabActive()) return refreshDrop();
    var d = null;
    try { d = serialize(); } catch (e) {}
    if (articleIsEmpty(d)) return refreshDrop();
    var p = projInfo();
    var rec = { ts: Date.now(), projectId: p.id, projectName: p.name, dirty: true, step: null, panel: null };
    try { rec.dirty = !!(IAS.project && IAS.project.isDirty && IAS.project.isDirty()); } catch (e) {}
    try { rec.step = IAS.nav.step(); rec.panel = IAS.nav.current().panelId; } catch (e) {}
    refreshDrop();
    var small = JSON.stringify(rec);
    try {
      var json = JSON.stringify(d);
      if (json.length <= REFRESH_MAX) rec.json = json;
      sessionStorage.setItem(SS_REFRESH, JSON.stringify(rec));
    } catch (e) {
      try { sessionStorage.setItem(SS_REFRESH, small); } catch (e2) {}
    }
  }
  function refreshRead() {
    try {
      var nav = performance.getEntriesByType("navigation")[0];
      if (!nav || (nav.type !== "reload" && nav.type !== "back_forward") || collabActive()) { refreshDrop(); return null; }
      return JSON.parse(sessionStorage.getItem(SS_REFRESH) || "null");
    } catch (e) { return null; }
  }
  AS.refresh = refreshRead();
  var refreshEnd = null;
  // resolves true when a refresh brought the article back (the start screen waits for this)
  var refreshed = new Promise(function (res) { refreshEnd = res; });
  if (!AS.refresh) refreshEnd(false);
  function refreshJson(rec) {
    if (rec.json) return Promise.resolve(rec.json);
    return listSnapshots().then(function (l) {
      var m = l.filter(function (x) { return TAB_SIDS.indexOf(x.sid) !== -1; })[0];
      if (!m) throw new Error("no snapshot of this tab");
      return readSnapshot(m.id);
    });
  }
  function refreshRestore() {
    var rec = AS.refresh;
    if (!rec) return Promise.resolve(false);
    return refreshJson(rec).then(function (json) {
      // ias-start.js records the empty studio first, or "New article" would start from this one
      var n = 0;
      return new Promise(function (res) {
        (function wait() {
          if (!IAS.project || IAS.project.ready || n++ > 80) res(json);
          else setTimeout(wait, 100);
        })();
      });
    }).then(function (json) {
      var blobs = blobCount(json);
      IAS.history._apply(JSON.parse(json), { full: true });
      try { IAS.project.setIdentity(rec.projectId, rec.projectName); } catch (e) {}
      if (rec.dirty) try { IAS.project.markUnsaved(); } catch (e) {}
      reset(); // (also marks a saved article as saved) the refreshed article is the start of undo, not a step
      TAB_SIDS.forEach(function (s) { sessMark(s, { handled: true }); });
      // the step fills the panel, so it opens once the restored parts are on the page
      return new Promise(function (res) { setTimeout(res, 250); }).then(function () {
        try {
          if (rec.step) IAS.nav.goStep(rec.step, { focus: false, menu: false });
          if (rec.panel && IAS.nav.current().panelId !== rec.panel) {
            var b = document.querySelector('[data-sub="' + rec.panel + '"]');
            if (b) b.click();
          }
        } catch (e) { console.warn("[IAS.autosave] step after refresh", e); }
        if (blobs) IAS.toast && IAS.toast(blobs + " uploaded file(s) could not be kept over the refresh. Please add them again.", { kind: "warning", timeout: 9000 });
        return true;
      });
    }).catch(function (e) {
      console.warn("[IAS.autosave] refresh", e);
      return false;
    }).then(function (ok) {
      AS.refresh = null;
      refreshEnd(ok);
      return ok;
    });
  }

  // tidy localStorage session records that no longer matter
  function tidySessions(snaps) {
    var have = {};
    snaps.forEach(function (m) { have[m.sid] = true; });
    var all = sessAll();
    var now = Date.now();
    Object.keys(all).forEach(function (sid) {
      if (sid === SID) return;
      var s = all[sid];
      var old = now - (s.beat || 0) > 30 * 864e5;
      if (old || (!have[sid] && (s.clean || s.handled || now - (s.beat || 0) > DEAD_MS))) lsDel(LS_SESS + sid);
    });
  }

  // v1 stored one record under kv "autosave": move it into the ring once
  function migrateLegacy() {
    return idbGet("autosave").then(function (rec) {
      if (!rec || !rec.data) return;
      var meta = {
        id: (rec.ts || Date.now()) + "-legacy", ts: rec.ts || Date.now(), sid: "legacy",
        pkey: rec.projectId != null ? "p" + rec.projectId : "u", projectId: rec.projectId || null,
        projectName: "", saved: !!rec.clean, size: rec.data.length, stored: rec.data.length,
        enc: "json", blobs: blobCount(rec.data), thumb: null,
      };
      // treat a v1 unsaved record like a clean session's leftover (toast offer)
      sessMark("legacy", { beat: meta.ts, clean: true });
      return snapPut(meta, { enc: "json", data: rec.data }).then(function () {
        return Promise.all([idbDel("autosave"), idbDel("autosave-prev")]);
      });
    }).catch(function () {});
  }

  // Is this snapshot of the article open in this tab? A saved project matches
  // by id; an unsaved one only by its own (non-default) name.
  function isOwnSnap(m) {
    var p = projInfo();
    var mk = m.pkey || (m.projectId != null ? "p" + m.projectId : "u");
    if (mk !== p.pkey) return false;
    if (p.pkey !== "u") return true;
    var n = (m.projectName || "").trim();
    return !!n && n !== "Untitled article" && n === p.name;
  }
  function offerOwn(info, cur) {
    if (!info || collabActive()) return;
    var cand = info.snaps.filter(function (m) {
      var s = info.sess[m.sid];
      if (m.sid === SID) return false;
      return !info.live[m.sid] && !(s && s.handled) && isOwnSnap(m);
    })[0];
    if (!cand || cand.saved || cand.ts <= AS.lastExplicitSave) return;
    return readSnapshot(cand.id).then(function (j) {
      if (cur && j === cur) return;
      offerRestore(cand);
    }, function () {});
  }
  window.addEventListener("ias:project-loaded", function () {
    if (!AS.ownSnaps) return;
    setTimeout(function () {
      var cur = null;
      try { cur = JSON.stringify(serialize()); } catch (e) {}
      offerOwn(AS.ownSnaps, cur);
    }, 1600);
  });

  function startAutosave(d) {
    var cur = d ? JSON.stringify(d) : null;
    sessWrite();
    announce("hello");
    migrateLegacy()
      .then(function () { return findCrashed(cur); })
      .then(function (info) {
        tidySessions(info.snaps);
        var mine = info.snaps.filter(function (m) { return !m.fallback; });
        if (mine.length) AS.lastAutosaveAt = Math.max(AS.lastAutosaveAt, mine[0].ts);
        renderStatus();
        if (collabActive()) return;
        if (info.sids.length) {
          return loadRecovery().then(
            function (r) { r.open({ mode: "crash", sessions: info.sids }); },
            function () {
              var m = info.snaps.filter(function (x) { return x.sid === info.sids[0]; })[0];
              if (m) offerRestore(m);
            }
          );
        }
        // no crash: offer the newest unsaved snapshot of a closed session, but
        // only of the article that is open here (journalist panel: a shared
        // browser offered "someone else's" article). Other articles stay in
        // Project › Restore from autosave…. Checked again when a project opens.
        AS.ownSnaps = info;
        return offerOwn(info, cur);
      })
      .catch(function () {
        AS.failed = true;
        renderStatus();
      });
    // probe IndexedDB once so "unavailable" is reported early
    db().catch(function () {
      if (lsSet("ias.lsProbe", "1")) {
        lsDel("ias.lsProbe");
        AS.mode = "ls";
        warnOnce("ls", "Autosave is using limited browser storage (latest copy only). Save to the server with " + MOD + "S.");
      } else {
        AS.mode = "off";
        AS.failed = true;
        warnOnce("off", "Autosave unavailable in this browser. Save to the server with " + MOD + "S.", "error");
      }
      renderStatus();
    });
  }

  // ───────────────────────── boot ─────────────────────────
  function boot() {
    getBar();
    renderButtons(state());
    renderStatus();
    wrapEditor();
    watchScene();
    holdLock();
    sessWrite();
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(function () {}); } catch (e) {}
    // The topbar slot is created by another module; keep trying for a while.
    var tries = 0;
    var t = setInterval(function () {
      if (mountBar() || ++tries > 40) clearInterval(t);
    }, 500);

    var scene = sceneEl();
    function start() {
      // let SceneManager + initial UI settle before taking the baseline
      setTimeout(function () {
        if (!sm()) return setTimeout(start, 500);
        refreshRestore().then(function (back) {
          var d;
          try { d = serialize(); } catch (e) { d = null; }
          current = d ? intern(d) : null;
          ready = true;
          emit();
          startAutosave(d);
          if (back) setTimeout(function () { writeAutosave(false); }, 1500);
        });
      }, AS.refresh ? 600 : 1500);
    }
    if (scene && !scene.hasLoaded) scene.addEventListener("loaded", start, { once: true });
    else start();

    setInterval(function () {
      if (AS.dirty && !AS.saving) idle(function () { writeAutosave(false); });
      renderStatus();
    }, 30000);
    setInterval(serverAutosave, SERVER_EVERY);
    setInterval(function () { sessWrite(); announce("here"); }, BEAT_MS);
    setInterval(renderStatus, 5000);
    ["ias:project-loaded", "ias:project-saved"].forEach(function (ev) {
      window.addEventListener(ev, function () {
        setTimeout(function () { sessWrite(); announce("here"); checkConflict(); }, 50);
      });
    });
    window.addEventListener("beforeunload", function () {
      if (AS.dirty) writeAutosave(false);
    });
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", function (e) {
      if (e.persisted) { sessWrite(); announce("hello"); } // back from bfcache: running again
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-shortcuts.js ===== */
try {
// IAS.shortcuts — global keyboard shortcuts + "?" cheat-sheet dialog.
// All shortcuts are ignored while typing in inputs, textareas, selects,
// contenteditable regions and Quill editors (Ctrl/Cmd+S still works there).
(function () {
  "use strict";
  window.IAS = window.IAS || {};
  var IAS = window.IAS;
  if (IAS.shortcuts) return;

  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var MOD = isMac ? "⌘" : "Ctrl+";

  var LIST = [
    ["W", "Move tool (Scene step; elsewhere W walks)"],
    ["E", "Rotate tool (Scene step)"],
    ["R", "Scale tool (Scene step)"],
    ["G", "Toggle grid"],
    ["Space", "Play / pause camera path preview"],
    [MOD + "R", "Start / stop recording a camera path"],
    [MOD + "S", "Save project"],
    [MOD + "Z", "Undo"],
    [isMac ? "⇧⌘Z" : "Ctrl+Shift+Z / Ctrl+Y", "Redo"],
    ["F", "Focus: orbit around / frame the selection"],
    ["Delete / Backspace", "Delete selected object (on the timeline: the selected camera stop, camera view or keyframe)"],
    ["\u2190 / \u2192 (timeline)", "Move the selected camera stop 1 frame (Shift: 10 frames)"],
    [(isMac ? "\u2325" : "Alt+") + "\u2190 / \u2192 (timeline)", "Make the selected camera stop shorter / longer"],
    [MOD + "D (timeline)", "Duplicate the selected camera stop"],
    ["Enter (timeline)", "Edit the selected camera stop"],
    ["Esc", "Close dialog / clear selection"],
    [isMac ? "⌥1 / ⌥2 / ⌥3" : "Alt+1 / Alt+2 / Alt+3", "Show / hide the panel, the 3D stage, the reader preview"],
    [isMac ? "⌥P" : "Alt+P", "Show / hide the reader preview"],
    ["?", "Show this list"],
  ];

  function isTyping(el) {
    if (!el || el === document.body) return false;
    if (el.isContentEditable) return true;
    if (el.closest && el.closest(".ql-editor, [contenteditable=''], [contenteditable='true']")) return true;
    var tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      var t = (el.type || "text").toLowerCase();
      return ["button", "submit", "reset", "checkbox", "radio", "file", "image", "color"].indexOf(t) === -1;
    }
    return false;
  }

  function click(id) {
    var el = document.getElementById(id);
    if (!el) return false;
    el.click();
    return true;
  }
  function comp(sel, name) {
    var el = document.querySelector(sel);
    return el && el.components ? el.components[name] : null;
  }
  function editor() {
    return window.__activeEditor || null;
  }
  function editingCameraActive() {
    var sc = document.querySelector("a-scene");
    var cam = sc && sc.camera;
    return !!(cam && cam.el && cam.el.classList.contains("myCam"));
  }

  // ── actions ──
  function togglePreview() {
    var anim = comp("[camera-movement-animator]", "camera-movement-animator");
    if (anim && anim.isAnimating) {
      anim.stopAnimation();
      return;
    }
    var rec = comp("[camera-movement-recorder]", "camera-movement-recorder");
    if (rec && rec.selectedRecordingIndex >= 0 && (rec.allRecordings || []).length) {
      click("play-saved-recording-btn");
    } else {
      click("play-current-recording-btn");
    }
  }
  function toggleRecord() {
    var rec = comp("[camera-movement-recorder]", "camera-movement-recorder");
    if (rec && rec.isRecording) {
      click("endButton");
      IAS.toast && IAS.toast("Recording stopped", { timeout: 2000 });
    } else if (click("startButton")) {
      IAS.toast && IAS.toast("Recording camera path — " + MOD + "R to stop", { timeout: 3000 });
    }
  }
  function save() {
    if (typeof window.openSaveSceneModal === "function") window.openSaveSceneModal();
    else click("save-scene-btn");
  }
  function closeTopModal() {
    var open = document.querySelectorAll(".modal-overlay.active");
    if (!open.length) return false;
    var m = open[open.length - 1];
    var btn =
      m.querySelector(".btn-cancel, .modal-close, .close-btn, [data-dismiss], [aria-label='Close']") ||
      Array.prototype.find.call(m.querySelectorAll("button"), function (b) {
        return /^(cancel|close)$/i.test(b.textContent.trim());
      });
    if (btn) btn.click();
    else m.classList.remove("active");
    return true;
  }
  function deleteSelected() {
    var ed = editor();
    if (ed && ed.selectedEntities && ed.selectedEntities.length) {
      ed.deleteSelectedEntities(); // wrapped by ias-history.js -> undo toast
      return true;
    }
    return false;
  }

  function onKey(e) {
    if (e.defaultPrevented || e.isComposing) return;
    var key = e.key;
    var mod = isMac ? e.metaKey : e.ctrlKey;
    var lower = key && key.length === 1 ? key.toLowerCase() : key;
    var typing = isTyping(e.target) || isTyping(document.activeElement);

    if (mod && !e.altKey && lower === "s") {
      e.preventDefault();
      save();
      return;
    }
    if (typing) return;
    if (cheat && cheat.classList.contains("is-open")) return; // dialog handles its own keys

    if (mod && !e.altKey) {
      if (lower === "z") {
        e.preventDefault();
        if (e.shiftKey) IAS.history && IAS.history.redo();
        else IAS.history && IAS.history.undo();
      } else if (lower === "y" && !isMac) {
        e.preventDefault();
        IAS.history && IAS.history.redo();
      } else if (lower === "r" && !e.shiftKey) {
        e.preventDefault(); // no page reload
        if (!e.repeat) toggleRecord();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // leave Alt+R / Alt+T etc. to existing handlers

    if (key === "?") {
      e.preventDefault();
      openCheat();
      return;
    }
    if (key === "Escape") {
      // an in-page confirm / name box (IAS.confirmDialog / promptDialog) answers Esc itself and
      // keeps the dialog under it open
      if (document.querySelector(".ias-ask-top")) return;
      if (!closeTopModal()) {
        var ed = editor();
        try { ed && ed.selectedEntities && ed.selectedEntities.length && ed.clearSelection(); } catch (err) {}
      }
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      if (deleteSelected()) {
        e.preventDefault();
        e.stopPropagation(); // the editor's own Delete listener would delete again
      }
      return;
    }
    if (e.repeat) return;
    if (key === " " || key === "Spacebar") {
      var ae = document.activeElement;
      // the timeline dock handles Space itself when one of its clips is focused
      if (ae && ae.closest && ae.closest("#ias-timeline-dock")) return;
      if (ae && /^(BUTTON|A|SUMMARY)$/.test(ae.tagName)) return; // native activation
      e.preventDefault();
      if (IAS.timeline && typeof IAS.timeline.toggle === "function") IAS.timeline.toggle();
      else togglePreview();
      return;
    }
    if (e.shiftKey) return;
    // W/E/R pick the move/rotate/scale tools only while the editing camera is in
    // use (Scene step). When the camera path's camera is active, W/A/S/D walk or
    // record a path, and W must not switch the gizmo as well.
    if ((lower === "w" || lower === "e" || lower === "r") && !editingCameraActive()) return;
    if (lower === "w") click("translateIcon");
    else if (lower === "e") click("rotateIcon");
    else if (lower === "r") click("scaleIcon");
    else if (lower === "g") click("gridToggle");
  }
  // capture phase on window: runs before the editor's document-level listener
  window.addEventListener("keydown", onKey, true);

  // ── cheat sheet dialog ──
  var cheat = null;
  var lastFocus = null;
  function buildCheat() {
    cheat = document.createElement("div");
    cheat.className = "ias-cheatsheet";
    cheat.hidden = true;
    var rows = LIST.map(function (r) {
      return "<tr><td><kbd>" + esc(r[0]) + "</kbd></td><td>" + esc(r[1]) + "</td></tr>";
    }).join("");
    cheat.innerHTML =
      '<div class="ias-cheatsheet__backdrop" data-close></div>' +
      '<div class="ias-cheatsheet__dialog" role="dialog" aria-modal="true" aria-labelledby="ias-cheatsheet-title">' +
      '<div class="ias-cheatsheet__head"><h2 id="ias-cheatsheet-title">Keyboard shortcuts</h2>' +
      '<button type="button" class="ias-cheatsheet__close" data-close aria-label="Close keyboard shortcuts">×</button></div>' +
      '<table class="ias-cheatsheet__table"><caption class="ias-sr-only">Shortcut keys and actions</caption>' +
      '<thead><tr><th scope="col">Keys</th><th scope="col">Action</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<p class="ias-cheatsheet__note">Shortcuts are paused while you type in a text field.</p></div>';
    cheat.addEventListener("click", function (e) {
      if (e.target.closest("[data-close]")) closeCheat();
    });
    cheat.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeCheat();
      } else if (e.key === "Tab") {
        var f = Array.prototype.filter.call(
          cheat.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])"),
          function (n) { return !n.disabled && n.offsetParent !== null; }
        );
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    document.body.appendChild(cheat);
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function openCheat() {
    if (!cheat) buildCheat();
    lastFocus = document.activeElement;
    cheat.hidden = false;
    cheat.classList.add("is-open");
    cheat.querySelector(".ias-cheatsheet__close").focus();
  }
  function closeCheat() {
    if (!cheat) return;
    cheat.classList.remove("is-open");
    cheat.hidden = true;
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
  }

  // ── "?" button + key hints on existing controls ──
  var helpBtn = null;
  function mountHelp() {
    if (!helpBtn) {
      helpBtn = document.createElement("button");
      helpBtn.type = "button";
      helpBtn.className = "ias-sbtn ias-help-btn ias-safety-ui";
      helpBtn.textContent = "?";
      helpBtn.title = "Keyboard shortcuts (?)";
      helpBtn.setAttribute("aria-label", "Keyboard shortcuts");
      helpBtn.setAttribute("aria-haspopup", "dialog");
      helpBtn.setAttribute("aria-keyshortcuts", "Shift+Slash");
      helpBtn.addEventListener("click", openCheat);
    }
    var slot = document.getElementById("ias-topbar-actions");
    if (slot) {
      if (helpBtn.parentNode !== slot) slot.appendChild(helpBtn);
      return true;
    }
    if (!helpBtn.parentNode) {
      var bar = IAS._safetyBar && IAS._safetyBar();
      (bar || document.body).appendChild(helpBtn);
    }
    return false;
  }

  function hint(id, keys, aria) {
    var el = document.getElementById(id);
    if (!el) return;
    if (aria) el.setAttribute("aria-keyshortcuts", aria);
    function apply() {
      var t = el.getAttribute("title") || el.getAttribute("aria-label") || el.textContent.trim();
      var tag = " (" + keys + ")";
      if (t && t.slice(-tag.length) !== tag) el.setAttribute("title", t + tag);
    }
    apply();
    // some handlers rewrite the title (e.g. grid toggle); keep the hint on it
    if (window.MutationObserver) {
      new MutationObserver(apply).observe(el, { attributes: true, attributeFilter: ["title"] });
    }
  }

  function boot() {
    var tries = 0;
    var t = setInterval(function () {
      if (mountHelp() || ++tries > 40) clearInterval(t);
    }, 500);
    mountHelp();
    var C = isMac ? "Meta" : "Control";
    hint("translateIcon", "W", "W");
    hint("rotateIcon", "E", "E");
    hint("scaleIcon", "R", "R");
    hint("gridToggle", "G", "G");
    hint("startButton", MOD + "R", C + "+R");
    hint("endButton", MOD + "R", C + "+R");
    hint("play-saved-recording-btn", "Space", "Space");
    hint("play-current-recording-btn", "Space", "Space");
    hint("save-scene-btn", MOD + "S", C + "+S");
    hint("deleteButton", "Delete", "Delete");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  IAS.shortcuts = {
    isTyping: isTyping,
    list: function () { return LIST.slice(); },
    open: openCheat,
    close: closeCheat,
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-preview.js ===== */
try {
/* IAS.preview — live "Reader" pane that renders the article exactly as it
 * will export, by calling exportCompleteArticleWithName(name, {returnHTML:true})
 * from index.html. The HTML is loaded into a sandboxed iframe (srcdoc) with an
 * injected <base href> (so relative assets resolve against /public) and a
 * script that mutes all media / Web Audio / speech. Plain JS, no build step. */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.preview) return;

  var LS_KEY = "ias.preview.v1";
  var state = {
    open: false,
    device: "phone", // "phone" | "tablet" | "laptop" | "desktop" — phone by default: readable in the side pane (desktop was shown at ~20%)
    landscape: false, // phone / tablet rotated
    zoom: "fit", // "fit" | "1:1"
    reader: false, // "Read it like a reader" full-window mode
    autoScroll: false, // reader mode: auto-scroll at reading speed
    wpm: 230,
    width: 520,
    auto: true,
    lastHTML: "",
    timer: null,
    pendingScroll: null,
  };
  var els = {};

  function loadPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
      if (DEVICES[p.device]) state.device = p.device;
      if (p.width > 280 && p.width < 2000) state.width = p.width;
      if (typeof p.auto === "boolean") state.auto = p.auto;
      if (typeof p.landscape === "boolean") state.landscape = p.landscape;
      if (p.zoom === "fit" || p.zoom === "1:1") state.zoom = p.zoom;
      if (p.wpm >= 80 && p.wpm <= 600) state.wpm = Math.round(p.wpm);
    } catch (e) {}
  }
  function savePrefs() {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          device: state.device,
          width: state.width,
          auto: state.auto,
          landscape: state.landscape,
          zoom: state.zoom,
          wpm: state.wpm,
        }),
      );
    } catch (e) {}
  }

  // ── Build the article HTML through the real export builder ───────────
  function getSections() {
    try {
      // `articleStructure` is a top-level `let` in index.html (shared global scope)
      return typeof articleStructure !== "undefined" ? articleStructure.sections : [];
    } catch (e) {
      return [];
    }
  }

  function buildHTML() {
    if (typeof exportCompleteArticleWithName !== "function") {
      throw new Error("Export builder not found (exportCompleteArticleWithName).");
    }
    var name = "preview";
    try {
      name =
        (document.getElementById("export-article-name-input") || {}).value ||
        "preview";
    } catch (e) {}
    var html = exportCompleteArticleWithName(name, { returnHTML: true });
    if (typeof html !== "string") {
      throw new Error("Export builder did not return HTML (returnHTML option missing?).");
    }
    return html;
  }

  // Script injected first thing in <head>: hush every media element, Web Audio, speech.
  var MUTE_SCRIPT =
    "<script>(function(){try{" +
    "var hush=function(m){try{m.muted=true;m.defaultMuted=true;m.volume=0;m.autoplay=false;m.removeAttribute('autoplay');}catch(e){}};" +
    "var P=HTMLMediaElement.prototype,op=P.play;" +
    "P.play=function(){hush(this);return op.apply(this,arguments);};" +
    "document.addEventListener('play',function(e){if(e.target&&e.target.play)hush(e.target);},true);" +
    "document.addEventListener('volumechange',function(e){var m=e.target;if(m&&m.play&&(!m.muted||m.volume>0))hush(m);},true);" +
    "var scan=function(){var l=document.querySelectorAll('audio,video');for(var i=0;i<l.length;i++)hush(l[i]);};" +
    "new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});" +
    "var AC=window.AudioContext||window.webkitAudioContext;" +
    "if(AC){var F=function(o){var c=new AC(o);try{c.suspend();}catch(e){}c.resume=function(){return Promise.resolve();};return c;};F.prototype=AC.prototype;window.AudioContext=F;window.webkitAudioContext=F;}" +
    "if(window.speechSynthesis){window.speechSynthesis.speak=function(){};}" +
    "}catch(e){}})();<\/script>";

  function baseHref() {
    try {
      return new URL(".", window.location.href).href;
    } catch (e) {
      return "./";
    }
  }

  function escAttr(s) {
    return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  }

  // Preview-only: user-uploaded videos live as blob: URLs in the editor; the
  // export references their filename. Point the preview at the blob instead.
  function mapVideoBlobs(html) {
    try {
      if (typeof videosList === "undefined" || !videosList.length) return html;
      videosList.forEach(function (v) {
        if (!v || !v.filename || !v.src) return;
        var needle = '"videoSrc":' + JSON.stringify(v.filename);
        var repl = '"videoSrc":' + JSON.stringify(v.src);
        html = html.split(needle).join(repl);
      });
    } catch (e) {}
    return html;
  }

  // Preview-only: the export links the reader runtime by plain name (ias-2d-blocks.js, ias-reader.js…).
  // In the preview a browser may keep an old cached copy after a studio update, so add this
  // studio's version (from its own <script src="…?v=">, else this page load) to those links.
  var RUNTIME_V = null; // read when first needed: the reader scripts' tags come after this file
  function runtimeV() {
    if (RUNTIME_V) return RUNTIME_V;
    try {
      var sc = document.querySelector('script[src*="ias-2d-blocks.js?v="]');
      var m = sc && /[?&]v=([\w.-]+)/.exec(sc.getAttribute("src"));
      if (m) return (RUNTIME_V = m[1]);
    } catch (e) {}
    return (RUNTIME_V = String(Date.now()));
  }
  function bustRuntime(html) {
    return html.replace(/(<(?:script|link)\b[^>]*?\s(?:src|href)=")(ias-[\w-]+\.(?:js|css))(")/gi, function (m0, a, f, b) {
      return a + f + "?v=" + runtimeV() + b;
    });
  }

  function prepare(html) {
    // __IAS_PREVIEW: the reader runtime (ias-reader.js) simulates narration, never plays it
    var inject =
      '\n<base href="' + escAttr(baseHref()) + '">\n' + MUTE_SCRIPT + "\n<script>window.__IAS_PREVIEW=1;<\/script>\n";
    html = mapVideoBlobs(html);
    html = bustRuntime(html);
    // Click-to-edit markers + runtime (ias-clickedit.js): preview copy only, never the export.
    if (IAS.clickEdit && typeof IAS.clickEdit.inject === "function") {
      try { html = IAS.clickEdit.inject(html); } catch (e) { console.warn("[IAS.preview] click-to-edit failed", e); }
    }
    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head[^>]*>/i, function (m) {
        return m + inject;
      });
    }
    return inject + html;
  }

  // ── UI ───────────────────────────────────────────────────────────────
  function injectCSS() {
    if (document.getElementById("ias-preview-css-link")) return;
    var link = document.createElement("link");
    link.id = "ias-preview-css-link";
    link.rel = "stylesheet";
    link.href = "ias-preview.css?v=2026-12-19n"; // versioned: an older cached copy lacked newer rules
    document.head.appendChild(link);
  }

  function btn(label, attrs) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (attrs) for (var k in attrs) b.setAttribute(k, attrs[k]);
    return b;
  }

  function buildPane() {
    var pane = document.createElement("aside");
    pane.id = "ias-preview-pane";
    pane.setAttribute("role", "complementary");
    pane.setAttribute("aria-label", "Preview");
    pane.hidden = true;

    var handle = document.createElement("div");
    handle.className = "ias-pv-handle";
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-label", "Resize preview");
    handle.tabIndex = 0;

    var bar = document.createElement("div");
    bar.className = "ias-pv-bar";
    var title = document.createElement("span");
    title.className = "ias-pv-title";
    var titleTxt = document.createElement("span");
    titleTxt.className = "ias-pv-title-txt";
    titleTxt.textContent = "Preview";
    title.appendChild(titleTxt);

    var seg = document.createElement("div");
    seg.className = "ias-pv-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Device");
    var devBtns = {};
    // Simplify 2026-12 (a4): three sizes on the bar; Laptop is in "More" (the Desktop button then reads "Laptop")
    ["phone", "tablet", "desktop"].forEach(function (k) {
      var d = DEVICES[k];
      var b = btn(d.label, { "data-device": k, title: d.title, "aria-pressed": "false" });
      devBtns[k] = b;
      seg.appendChild(b);
      b.addEventListener("click", function () {
        if (k === "desktop" && state.device === "laptop") return; // already the chosen (laptop) size
        setDevice(k);
      });
    });
    var bPhone = devBtns.phone;
    var bDesk = devBtns.desktop;
    // Simplify 2026-12 (a4): one row. On the bar: Phone | Tablet | Desktop, "Read like a reader" and
    // "⋯ More". Laptop size, Turn phone, Zoom, Jump to section, Update as I type, Click to edit and
    // Refresh are items of the More menu (role=menu; toggles are menuitemcheckbox / menuitemradio).
    function mItem(label, role, onAct) {
      var b = btn(label, { role: role || "menuitem", tabindex: "-1" });
      b.className = "ias-pv-mi";
      b.addEventListener("click", function (e) {
        if (b.getAttribute("aria-disabled") === "true") return;
        onAct(e);
      });
      return b;
    }
    function mSep() {
      var s = document.createElement("div");
      s.className = "ias-pv-msep";
      s.setAttribute("role", "separator");
      return s;
    }
    var bMore = btn("", { "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": "ias-pv-menu", "aria-label": "More preview options", title: "More: laptop size, turn phone, zoom, jump to a section, update as I type, click to edit, refresh" });
    bMore.className = "ias-pv-more";
    setLabel(bMore, "⋯ More", "⋯");
    var menu = document.createElement("div");
    menu.id = "ias-pv-menu";
    menu.className = "ias-pv-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "More preview options");
    menu.hidden = true;
    var bLaptop = mItem("Laptop size (1366 × 768)", "menuitemcheckbox", function () {
      closeMenu(true);
      setDevice(state.device === "laptop" ? "desktop" : "laptop");
    });
    var bRotate = mItem("Turn phone", "menuitemcheckbox", function () {
      closeMenu(true);
      state.landscape = !state.landscape;
      savePrefs();
      applyLayout();
    });
    bRotate.classList.add("ias-pv-rotate");
    bRotate.title = "Turn the device: portrait / landscape";
    var bZoom = mItem("Zoom: fit", "menuitemradio", function () {
      closeMenu(true);
      state.zoom = "fit";
      savePrefs();
      applyLayout();
    });
    bZoom.classList.add("ias-pv-zoom");
    var bZoom1 = mItem("Zoom: actual size", "menuitemradio", function () {
      closeMenu(true);
      state.zoom = "1:1";
      savePrefs();
      applyLayout();
    });
    var zoomGrp = document.createElement("div");
    zoomGrp.setAttribute("role", "group");
    zoomGrp.setAttribute("aria-label", "Zoom");
    zoomGrp.appendChild(bZoom);
    zoomGrp.appendChild(bZoom1);
    // Journalist panel F3: jump straight to a section (long 3D stories were ~90 phone screens)
    var jump = document.createElement("div");
    jump.className = "ias-pv-jumplist";
    jump.id = "ias-pv-jumplist";
    jump.setAttribute("role", "group");
    jump.setAttribute("aria-label", "Sections");
    jump.hidden = true;
    var bJump = mItem("Jump to section…", "menuitem", function () {
      var open = jump.hidden;
      if (open) fillJump();
      jump.hidden = !open;
      bJump.setAttribute("aria-expanded", String(open));
      var first = open && jump.querySelector("[role=menuitem]");
      if (first) first.focus();
    });
    bJump.setAttribute("aria-expanded", "false");
    bJump.setAttribute("aria-controls", "ias-pv-jumplist");
    bJump.classList.add("ias-pv-jump");
    bJump.title = "Jump to a section of the article";
    function jumpTo(i) {
      if (!(i >= 0)) return;
      try { var w = els.iframe.contentWindow; if (w) w.__iasSyncMuteUntil = Date.now() + 1200; } catch (e) {}
      scrollTo(i, 0);
      setStatus("Jumped to section " + (i + 1));
    }
    jump.addEventListener("click", function (e) {
      var it = e.target && e.target.closest && e.target.closest("[data-sec]");
      if (!it) return;
      closeMenu(true);
      jumpTo(parseInt(it.getAttribute("data-sec"), 10));
    });
    var autoCb = mItem("Update as I type", "menuitemcheckbox", function () {
      closeMenu(true);
      state.auto = !state.auto;
      savePrefs();
      applyLayout();
      if (state.auto) refresh();
    });
    autoCb.title = "Update the preview while you type (off: use Refresh preview)";
    // "Click to edit" (its checkbox is added to the bar later by click-to-edit): a menu item that works it
    var ceHold = document.createElement("span");
    ceHold.hidden = true;
    var bCE = mItem("Click to edit", "menuitemcheckbox", function () {
      closeMenu(true);
      var cb = ceHold.querySelector("input[type=checkbox]");
      if (cb) cb.click();
    });
    bCE.hidden = true;
    var bRefresh = mItem("Refresh preview", "menuitem", function () {
      closeMenu(true);
      refresh(true);
    });
    bRefresh.classList.add("ias-pv-refresh");
    bRefresh.title = "Rebuild the preview now";
    [bLaptop, bRotate, mSep(), zoomGrp, mSep(), bJump, jump, mSep(), autoCb, bCE, mSep(), bRefresh, ceHold].forEach(function (n) { menu.appendChild(n); });

    function menuItems() {
      return Array.prototype.filter.call(menu.querySelectorAll(".ias-pv-mi"), function (b) {
        return !b.hidden && b.offsetParent !== null;
      });
    }
    function syncMenu() {
      var lap = state.device === "laptop";
      var rot = !!(DEVICES[state.device] && DEVICES[state.device].rotate);
      bLaptop.setAttribute("aria-checked", String(lap));
      bRotate.textContent = state.device === "tablet" ? "Turn tablet" : "Turn phone";
      bRotate.setAttribute("aria-checked", String(rot && state.landscape));
      bRotate.setAttribute("aria-disabled", String(!rot));
      bZoom.setAttribute("aria-checked", String(state.zoom !== "1:1"));
      bZoom1.setAttribute("aria-checked", String(state.zoom === "1:1"));
      autoCb.setAttribute("aria-checked", String(state.auto));
      var cb = ceHold.querySelector("input[type=checkbox]");
      bCE.hidden = !cb;
      if (cb) bCE.setAttribute("aria-checked", String(cb.checked));
      bJump.setAttribute("aria-disabled", String(!getSections().length));
    }
    function openMenu(focusLast) {
      syncMenu();
      menu.hidden = false;
      jump.hidden = true;
      bJump.setAttribute("aria-expanded", "false");
      bMore.setAttribute("aria-expanded", "true");
      var r = bMore.getBoundingClientRect(), pr = pane.getBoundingClientRect();
      menu.style.top = Math.round(r.bottom - pr.top + 4) + "px";
      menu.style.right = Math.max(6, Math.round(pr.right - r.right)) + "px";
      var its = menuItems();
      var f = focusLast ? its[its.length - 1] : its[0];
      if (f) f.focus();
      document.addEventListener("mousedown", outside, true);
    }
    function closeMenu(refocus) {
      if (menu.hidden) return;
      menu.hidden = true;
      bMore.setAttribute("aria-expanded", "false");
      document.removeEventListener("mousedown", outside, true);
      if (refocus) try { bMore.focus({ preventScroll: true }); } catch (e) {}
    }
    function outside(e) {
      if (menu.contains(e.target) || bMore.contains(e.target)) return;
      closeMenu(false);
    }
    bMore.addEventListener("click", function () {
      if (menu.hidden) openMenu(false);
      else closeMenu(true);
    });
    bMore.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu(e.key === "ArrowUp");
      }
    });
    menu.addEventListener("keydown", function (e) {
      var its = menuItems();
      var i = its.indexOf(document.activeElement);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation(); // Esc closes the menu only, not the preview
        closeMenu(true);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        var n = its[(i + (e.key === "ArrowDown" ? 1 : its.length - 1)) % its.length];
        if (n) n.focus();
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        var m = its[e.key === "Home" ? 0 : its.length - 1];
        if (m) m.focus();
      } else if (e.key === "Tab") {
        closeMenu(false);
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && jump.contains(document.activeElement)) {
        e.preventDefault();
        jump.hidden = true;
        bJump.setAttribute("aria-expanded", "false");
        bJump.focus();
      } else if (e.key === "ArrowRight" && document.activeElement === bJump && jump.hidden) {
        e.preventDefault();
        bJump.click();
      }
    });

    var bReader = btn("Read like a reader", {
      "aria-pressed": "false",
      title: "Full-window reader with the chosen device (Esc returns)",
    });
    bReader.className = "ias-pv-readerbtn";
    // reader-mode only: auto-scroll at reading speed
    var rmBox = document.createElement("span");
    rmBox.className = "ias-pv-rm-only";
    var asLbl = document.createElement("label");
    asLbl.className = "ias-pv-auto";
    var asCb = document.createElement("input");
    asCb.type = "checkbox";
    asLbl.appendChild(asCb);
    asLbl.appendChild(document.createTextNode(" Auto-scroll"));
    asLbl.title = "Scroll through the article at reading speed, pausing on captions by their word count (silent)";
    var wpmIn = document.createElement("input");
    wpmIn.type = "number";
    wpmIn.min = "80";
    wpmIn.max = "600";
    wpmIn.step = "10";
    wpmIn.className = "ias-pv-wpm";
    wpmIn.setAttribute("aria-label", "Reading speed, words per minute");
    wpmIn.title = "Reading speed (words per minute)";
    var wpmUnit = document.createElement("span");
    wpmUnit.className = "ias-pv-auto";
    wpmUnit.textContent = "words a minute";
    // one way out of reader mode: the "Back to editor (Esc)" button (this one stays for old code, hidden)
    var bExit = btn("Exit (Esc)", { title: "Back to the editor" });
    bExit.hidden = true;
    rmBox.appendChild(asLbl);
    rmBox.appendChild(wpmIn);
    rmBox.appendChild(wpmUnit);
    rmBox.appendChild(bExit);

    var bClose = btn("×", { "aria-label": "Close preview", title: "Close preview" });
    bClose.className = "ias-pv-close";

    function group(cls, label, kids) {
      var g = document.createElement("span");
      g.className = "ias-pv-group " + cls;
      if (label) { g.setAttribute("role", "group"); g.setAttribute("aria-label", label); }
      kids.forEach(function (k) { if (k) g.appendChild(k); });
      return g;
    }
    var devGroup = group("ias-pv-group--device", null, [seg]);
    // "Click to edit" (added to the bar later by click-to-edit) moves into the More menu
    if (typeof MutationObserver === "function") {
      new MutationObserver(function () {
        var ce = bar.querySelector(":scope > .ias-ce-toggle");
        if (ce) {
          ceHold.appendChild(ce);
          bCE.title = ce.title || "";
          syncMenu();
        }
      }).observe(bar, { childList: true });
    }

    bar.appendChild(title);
    bar.appendChild(devGroup);
    bar.appendChild(bReader);
    bar.appendChild(rmBox);
    bar.appendChild(bMore);
    bar.appendChild(bClose);

    var status = document.createElement("div");
    status.className = "ias-pv-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    // A2: shown when the preview no longer matches the article ("Update as I type" off, or a rebuild failed)
    var stale = document.createElement("div");
    stale.className = "ias-pv-stale";
    stale.hidden = true;
    var staleTxt = document.createElement("span");
    staleTxt.textContent = "Preview is out of date";
    var staleBtn = btn("Refresh", { title: "Show the latest version of the article" });
    staleBtn.className = "ias-pv-stale-btn";
    staleBtn.addEventListener("click", function () { refresh(true); });
    stale.appendChild(staleTxt);
    stale.appendChild(document.createTextNode(" · "));
    stale.appendChild(staleBtn);

    var viewport = document.createElement("div");
    viewport.className = "ias-pv-viewport";
    var frameWrap = document.createElement("div");
    frameWrap.className = "ias-pv-device";
    var iframe = document.createElement("iframe");
    iframe.title = "Article reader preview";
    // allow-same-origin is needed so the GLB/splat fetches resolve against the
    // editor's server without CORS; content is the user's own export.
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    iframe.setAttribute("allow", "autoplay 'none'");
    // Device frame (CSS only): bezel = frameWrap, the screen clips the iframe,
    // plus a camera / dynamic island and a laptop base.
    var screen = document.createElement("div");
    screen.className = "ias-pv-screen";
    screen.appendChild(iframe);
    var island = document.createElement("div");
    island.className = "ias-pv-island";
    island.setAttribute("aria-hidden", "true");
    var base = document.createElement("div");
    base.className = "ias-pv-base";
    base.setAttribute("aria-hidden", "true");
    frameWrap.appendChild(screen);
    frameWrap.appendChild(island);
    frameWrap.appendChild(base);

    var empty = document.createElement("div");
    empty.className = "ias-pv-empty";
    empty.hidden = true;

    viewport.appendChild(frameWrap);
    viewport.appendChild(empty);

    pane.appendChild(handle);
    pane.appendChild(bar);
    pane.appendChild(status);
    pane.appendChild(stale);
    pane.appendChild(viewport);
    pane.appendChild(menu);
    document.body.appendChild(pane);

    els = {
      pane: pane,
      handle: handle,
      bPhone: bPhone,
      bDesk: bDesk,
      devBtns: devBtns,
      bRotate: bRotate,
      bZoom: bZoom,
      bReader: bReader,
      asCb: asCb,
      wpmIn: wpmIn,
      screen: screen,
      autoCb: autoCb,
      bRefresh: bRefresh,
      bMore: bMore,
      syncMenu: syncMenu,
      closeMenu: closeMenu,
      bClose: bClose,
      status: status,
      stale: stale,
      jump: jump,
      viewport: viewport,
      frameWrap: frameWrap,
      iframe: iframe,
      empty: empty,
    };

    bReader.addEventListener("click", function () {
      setReader(!state.reader);
    });
    bExit.addEventListener("click", function () {
      setReader(false);
    });
    asCb.addEventListener("change", function () {
      state.autoScroll = asCb.checked;
      runAutoScroll();
    });
    wpmIn.addEventListener("change", function () {
      var v = parseInt(wpmIn.value, 10);
      state.wpm = v >= 80 && v <= 600 ? v : 230;
      wpmIn.value = String(state.wpm);
      savePrefs();
      if (state.autoScroll) runAutoScroll();
    });
    bClose.addEventListener("click", function () {
      close();
    });
    pane.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (state.reader) setReader(false);
        else close();
      }
    });
    wireFrame(iframe);
    setupResize(handle);
    fillJump();
    if (typeof ResizeObserver === "function") new ResizeObserver(fitDevice).observe(viewport);
    if (typeof ResizeObserver === "function") new ResizeObserver(fitBar).observe(bar);
    applyLayout();
  }

  // Real device viewport, scaled to fit the pane (see ias-preview.css).
  // w x h = CSS viewport of the device in portrait; bezel = [top, right, bottom, left]
  // (the frame is drawn in CSS around the screen, see ias-preview.css).
  var DEVICES = {
    phone: { label: "Phone", w: 390, h: 844, bezel: [14, 14, 14, 14], rotate: true, title: "iPhone-class phone (390 x 844)" },
    tablet: { label: "Tablet", w: 820, h: 1180, bezel: [26, 26, 26, 26], rotate: true, title: "iPad-class tablet (820 x 1180)" },
    laptop: { label: "Laptop", w: 1366, h: 768, bezel: [26, 18, 22, 18], baseH: 26, baseOver: 90, title: "Laptop screen (1366 x 768)" },
    desktop: { label: "Desktop", w: 1920, h: 1080, bezel: [0, 0, 0, 0], title: "Desktop monitor (1920 x 1080), no frame" },
  };
  function deviceBox() {
    var d = DEVICES[state.device] || DEVICES.desktop;
    var land = !!(d.rotate && state.landscape);
    var vw = land ? d.h : d.w;
    var vh = land ? d.w : d.h;
    var b = d.bezel;
    return {
      d: d,
      land: land,
      vw: vw,
      vh: vh,
      bz: b,
      outerW: vw + b[1] + b[3],
      outerH: vh + b[0] + b[2],
      over: d.baseOver || 0,
      baseH: d.baseH || 0,
    };
  }
  function fitDevice() {
    if (!els.viewport || !els.frameWrap) return;
    var x = deviceBox();
    var framed = x.bz[0] > 0;
    var pad = framed ? 16 : 8;
    var VW = els.viewport.clientWidth;
    var VH = els.viewport.clientHeight;
    var aw = VW - pad * 2;
    var ah = VH - pad * 2;
    if (!(aw > 0 && ah > 0)) return;
    var totalW = x.outerW + 2 * x.over;
    var totalH = x.outerH + x.baseH;
    var fitS = Math.min(1, aw / totalW, ah / totalH);
    var s = state.zoom === "1:1" ? 1 : fitS;
    var fw = els.frameWrap.style;
    fw.width = x.outerW + "px";
    fw.height = x.outerH + "px";
    fw.padding = x.bz[0] + "px " + x.bz[1] + "px " + x.bz[2] + "px " + x.bz[3] + "px";
    fw.transform = "scale(" + s + ")";
    var left = (VW - totalW * s) / 2;
    var top = (VH - totalH * s) / 2;
    fw.left = Math.round(Math.max(pad, left) + x.over * s) + "px";
    fw.top = Math.round(Math.max(pad, top)) + "px";
    if (els.screen) {
      els.screen.style.width = x.vw + "px";
      els.screen.style.height = x.vh + "px";
    }
    els.frameWrap.setAttribute("data-scale", s.toFixed(3));
    els.frameWrap.setAttribute("data-viewport", x.vw + "x" + x.vh);
    els.viewport.classList.toggle("is-actual", state.zoom === "1:1" && fitS < 1);
    if (els.bZoom) {
      els.bZoom.textContent = "Zoom: fit (" + Math.round(fitS * 100) + "%)";
    }
  }

  // ── "Read it like a reader": the preview fills the window ────────────
  function setReader(on) {
    on = !!on;
    if (on && !state.open) open();
    state.reader = on;
    if (!on && state.autoScroll) {
      state.autoScroll = false;
      runAutoScroll();
    }
    applyLayout();
    notifyResize();
    // J2-11: reading starts at the top of the story, like a reader (it opened wherever the editor had scrolled)
    if (on) {
      try {
        var rw = els.iframe && els.iframe.contentWindow;
        if (rw) { rw.__iasSyncMuteUntil = Date.now() + 800; setTimeout(function () { try { rw.scrollTo(0, 0); } catch (e) {} }, 60); }
      } catch (e) {}
    }
    try {
      els.bReader.focus({ preventScroll: true });
    } catch (e) {}
    setStatus(on ? "Reader mode: scroll the article as a reader would. Esc returns to the editor." : "");
  }
  function readerApi() {
    try {
      var w = els.iframe && els.iframe.contentWindow;
      return (w && w.IAS_READER) || null;
    } catch (e) {
      return null;
    }
  }
  // Auto-scroll at reading speed (silent; the export's own runtime does the work).
  function runAutoScroll() {
    if (els.asCb) els.asCb.checked = state.autoScroll;
    var r = readerApi();
    if (!r) return;
    if (!r.__iasPvHooked && typeof r.on === "function") {
      r.__iasPvHooked = true;
      r.on(function (st) {
        if (st.mode !== "read" || st.playing || !state.autoScroll) return;
        state.autoScroll = false;
        if (els.asCb) els.asCb.checked = false;
        setStatus(st.reason === "user" ? "Auto-scroll paused: you scrolled" : st.reason === "ended" ? "Auto-scroll reached the end" : "");
      });
    }
    try {
      if (state.autoScroll && state.reader) r.play({ mode: "read", wpm: state.wpm, simulate: true });
      else {
        var st = r.state();
        if (st.active && st.mode === "read") r.stop();
      }
    } catch (e) {
      console.warn("[IAS.preview] auto-scroll failed", e);
    }
  }

  function setupResize(handle) {
    var startX = 0,
      startW = 0,
      dragging = false;
    function onMove(e) {
      if (!dragging) return;
      var x = e.touches ? e.touches[0].clientX : e.clientX;
      setWidth(startW + (startX - x));
    }
    function onUp() {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("ias-pv-resizing");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onUp);
      savePrefs();
      notifyResize();
    }
    function onDown(e) {
      dragging = true;
      startX = e.touches ? e.touches[0].clientX : e.clientX;
      startW = state.width;
      document.body.classList.add("ias-pv-resizing");
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("touchmove", onMove, { passive: true });
      window.addEventListener("touchend", onUp);
      e.preventDefault();
    }
    handle.addEventListener("mousedown", onDown);
    handle.addEventListener("touchstart", onDown, { passive: false });
    handle.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") setWidth(state.width + 24);
      else if (e.key === "ArrowRight") setWidth(state.width - 24);
      else return;
      e.preventDefault();
      savePrefs();
      notifyResize();
    });
  }

  function setWidth(w) {
    var max = Math.max(320, window.innerWidth - 240);
    state.width = Math.round(Math.min(max, Math.max(300, w)));
    applyLayout();
  }

  function notifyResize() {
    // Let the stage (A-Frame) re-measure if the design layout reacts to the var.
    try {
      window.dispatchEvent(new Event("resize"));
    } catch (e) {}
  }

  function applyLayout() {
    var root = document.documentElement;
    // Narrow windows: keep a usable stage. Tablets cap the pane at 45% of the
    // window; phones show the pane over the stage instead of squeezing it to 0.
    var vw = window.innerWidth;
    var overlay = vw <= 600;
    var eff = overlay ? vw : vw <= 1024 ? Math.min(state.width, Math.max(300, Math.round(vw * 0.45))) : state.width;
    // Keep at least ~380px of 3D stage beside an open side panel (small
    // laptops: the default 520px pane left the stage ~190px wide).
    if (!overlay) {
      var sub = document.getElementById("ias-subnav");
      var sideW = sub && !sub.hidden && !document.body.classList.contains("ias-no-panel") ? sub.getBoundingClientRect().width : 0;
      if (sideW > vw * 0.6) sideW = 0; // bottom-sheet layout: panel is not beside the stage
      eff = Math.min(eff, Math.max(300, Math.round(vw - sideW - 380)));
    }
    // a section is being edited beside the preview: nothing else needs the room
    if (state.live && !overlay) eff = Math.max(Math.min(eff, Math.round(vw * 0.5)), Math.round(vw * 0.42), vw - 640);
    root.style.setProperty("--ias-preview-w", state.open && !overlay ? eff + "px" : "0px");
    document.body.classList.toggle("ias-preview-open", state.open);
    if (!els.pane) return;
    els.pane.style.width = eff + "px";
    els.pane.style.maxWidth = overlay ? "100vw" : "";
    var top = 0;
    var tb = document.getElementById("ias-topbar");
    if (tb) {
      var r = tb.getBoundingClientRect();
      if (r.bottom > 0 && r.bottom < 200) top = r.bottom;
    }
    els.pane.style.top = top + "px";
    // Stop above the timeline dock (it sits on top and hid the reader's bottom).
    var bottom = 0;
    var dock = document.getElementById("ias-timeline-dock");
    if (dock && dock.offsetHeight > 0) {
      var dr = dock.getBoundingClientRect();
      if (dr.top > top && dr.top < window.innerHeight) bottom = Math.round(window.innerHeight - dr.top);
    }
    els.pane.style.bottom = bottom + "px";
    if (dock && !state.dockObs && typeof ResizeObserver === "function") {
      state.dockObs = new ResizeObserver(function () {
        if (state.open) applyLayout();
      });
      state.dockObs.observe(dock);
    }
    Object.keys(DEVICES).forEach(function (k) {
      els.frameWrap.classList.toggle("dev-" + k, state.device === k);
      if (els.devBtns[k]) els.devBtns[k].setAttribute("aria-pressed", String(state.device === k));
    });
    var rot = !!(DEVICES[state.device] && DEVICES[state.device].rotate);
    els.frameWrap.classList.toggle("is-phone", state.device === "phone");
    els.frameWrap.classList.toggle("is-landscape", rot && state.landscape);
    // Laptop (chosen in More) shows on the Desktop button, so the bar always says the current size
    var lap = state.device === "laptop";
    if (els.devBtns.desktop) {
      els.devBtns.desktop.setAttribute("aria-pressed", String(state.device === "desktop" || lap));
      els.devBtns.desktop.textContent = lap ? "Laptop" : DEVICES.desktop.label;
      els.devBtns.desktop.title = lap ? DEVICES.laptop.title + ". Full desktop size: More › Laptop size" : DEVICES.desktop.title;
    }
    els.pane.classList.toggle("is-reader", state.reader);
    document.body.classList.toggle("ias-pv-reader-mode", state.reader && state.open);
    els.bReader.setAttribute("aria-pressed", String(state.reader));
    setLabel(els.bReader, state.reader ? "Back to editor (Esc)" : "Read like a reader", state.reader ? "Back (Esc)" : "Read");
    els.bReader.setAttribute("aria-label", state.reader ? "Back to editor (Esc)" : "Read like a reader");
    readingMarks();
    if (els.wpmIn && document.activeElement !== els.wpmIn) els.wpmIn.value = String(state.wpm);
    if (els.asCb) els.asCb.checked = state.autoScroll;
    if (els.syncMenu) els.syncMenu();
    if (els.toggle) els.toggle.setAttribute("aria-pressed", String(state.open));
    fitDevice();
    fitBar();
  }

  // A long and a short label (the short one shows only when the bar is too narrow for one row)
  function setLabel(b, long, short) {
    b.textContent = "";
    var l = document.createElement("span");
    l.className = "ias-pv-long";
    l.textContent = long;
    var s = document.createElement("span");
    s.className = "ias-pv-short";
    s.setAttribute("aria-hidden", "true");
    s.textContent = short;
    b.appendChild(l);
    b.appendChild(s);
  }
  // One row, always: if the bar overflows, hide the word "Preview" (c1), tighten the buttons (c2),
  // then use the short labels "Read" and "⋯" (c3). The full names stay for screen readers and tooltips.
  function fitBar() {
    var bar = els.pane && els.pane.querySelector(".ias-pv-bar");
    if (!bar || !state.open) return;
    bar.classList.remove("is-c1", "is-c2", "is-c3");
    if (state.reader) return;
    ["is-c1", "is-c2", "is-c3"].some(function (c) {
      if (bar.scrollWidth <= bar.clientWidth + 1) return true;
      bar.classList.add(c);
      return false;
    });
  }

  // "Read like a reader": no editing marks in the page (the red "Replace this picture" badges, edit
  // outlines) — a class on the preview document hides the click-to-edit layer while reading.
  function readingMarks() {
    try {
      var d = els.iframe && els.iframe.contentDocument;
      if (!d || !d.documentElement) return;
      d.documentElement.classList.toggle("ias-pv-reading", !!state.reader);
      if (!d.getElementById("ias-pv-reading-css") && d.head) {
        var st = d.createElement("style");
        st.id = "ias-pv-reading-css";
        st.textContent = ".ias-pv-reading .ias-pt-layer,.ias-pv-reading .ias-pt-badge,.ias-pv-reading .ias-pt,.ias-pv-reading .ias-ce-chip,.ias-pv-reading [class*='ias-ce-outline']{display:none!important}";
        d.head.appendChild(st);
      }
    } catch (e) {}
  }
  function setDevice(d) {
    state.device = DEVICES[d] ? d : "desktop";
    savePrefs();
    applyLayout();
    // A different device = a new reading session: start from the beginning.
    try {
      var w = els.iframe && els.iframe.contentWindow;
      if (w) { w.__iasSyncMuteUntil = Date.now() + 800; setTimeout(function () { try { w.scrollTo(0, 0); } catch (e) {} }, 60); }
    } catch (e) {}
  }

  function setStatus(msg) {
    if (els.status) els.status.textContent = msg || "";
  }

  // ── Empty state inside the reader pane ───────────────────────────────
  function showEmpty(show) {
    if (!els.empty) return;
    els.empty.hidden = !show;
    els.frameWrap.hidden = show;
    if (!show) return;
    els.empty.innerHTML = "";
    var art = document.createElement("div");
    art.className = "ias-pv-empty-art";
    if (IAS.onboarding && IAS.onboarding.art) {
      art.appendChild(IAS.onboarding.art("empty-story"));
    }
    var h = document.createElement("h3");
    h.textContent = "Nothing to read yet";
    var p = document.createElement("p");
    p.textContent =
      "Your article shows here the way readers will see it. Start with the headline, then add a text section.";
    // first-article flow: the headline comes first (Title step); never "Go to Publish" on an empty article
    var go = btn("Write your headline →");
    go.className = "ias-pv-primary";
    go.addEventListener("click", function () {
      if (IAS.nav && IAS.nav.go && IAS.nav.go("title")) return;
      goStage("story");
    });
    els.empty.appendChild(art);
    els.empty.appendChild(h);
    els.empty.appendChild(p);
    els.empty.appendChild(go);
    // Blank / Template / Draft already chosen on the start screen: don't offer the sample again
    var chose = IAS.firstArticle && IAS.firstArticle.choice ? IAS.firstArticle.choice() : null;
    if (!chose && IAS.onboarding && IAS.onboarding.startSample) {
      var s = btn("Or start from the sample");
      s.className = "ias-pv-secondary";
      s.addEventListener("click", function () {
        IAS.onboarding.startSample();
      });
      els.empty.appendChild(s);
    }
  }

  // F3: the section list for "Jump to…", rebuilt when it is opened
  function sectionLabel(s, i) {
    var txt = function (h) {
      var d = document.createElement("div");
      d.innerHTML = String(h || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
      return (d.textContent || "").replace(/\s+/g, " ").trim();
    };
    var t = "";
    if (s) {
      if (s.type === "article") t = txt(s.title) || txt(s.content);
      else t = s.name || s.title || "";
      if (!t) t = { "3d": "3D scene", video: "Video", hotspot: "Picture with notes", audio: "Audio", article: "Text" }[s.type] || "Section";
      if (s.type === "3d" && !/3d/i.test(t)) t += " (3D)";
    }
    if (t.length > 48) t = t.slice(0, 46) + "…";
    return i + 1 + ". " + t;
  }
  function fillJump() {
    var j = els.jump; // the section list inside More › Jump to section…
    if (!j) return;
    var secs = getSections();
    j.textContent = "";
    secs.forEach(function (s, i) {
      var o = btn(sectionLabel(s, i), { role: "menuitem", tabindex: "-1", "data-sec": String(i) });
      o.className = "ias-pv-mi ias-pv-mi-sec";
      j.appendChild(o);
    });
    if (els.syncMenu) els.syncMenu();
  }

  function goStage(stage) {
    if (IAS.onboarding && IAS.onboarding.goStage) return IAS.onboarding.goStage(stage);
    if (IAS.nav && IAS.nav.go) return IAS.nav.go(stage);
  }

  // ── Refresh ──────────────────────────────────────────────────────────
  function refresh(force) {
    if (!state.open || !els.iframe) return;
    clearTimeout(state.timer);
    if (!getSections().length && !state.live) {
      state.lastHTML = "";
      try {
        els.iframe.srcdoc = "<!doctype html><title>empty</title>";
      } catch (e) {}
      showEmpty(true);
      setStatus("No sections yet");
      return;
    }
    showEmpty(false);
    var html;
    try {
      var make = function () { return prepare(buildHTML()); };
      html = state.live ? state.live.withDraft(make) : make();
    } catch (err) {
      console.warn("[IAS.preview] build failed:", err);
      setStatus("The preview could not be rebuilt.");
      showStale(true);
      return;
    }
    state.builtSig = articleSig();
    showStale(false);
    if (!force && html === state.lastHTML) {
      setStatus("Up to date");
      return;
    }
    if (state.live) { swapFrame(html); return; }
    dropNext();
    state.lastHTML = html;
    setStatus("Loading…");
    // Preserve reading position across refreshes
    try {
      var w = els.iframe.contentWindow;
      if (w && w.document && w.document.scrollingElement && state.pendingScroll == null) {
        state.restoreY = w.scrollY;
        // was the reader showing a 3D moment? then come back to the shared one
        state.restoreSync = !!w.document.querySelector("#main-3d-scene.active");
      }
    } catch (e) {}
    els.iframe.srcdoc = html;
  }

  // ── Live section (ias-live-section.js) ───────────────────────────────
  // While a section is added or edited the new version loads behind the shown one and takes its place
  // when it is ready and scrolled to the section: no white flash, no jump to the top on every pause in typing.
  function wireFrame(f) {
    f.addEventListener("load", function () {
      if (f !== els.iframe) return;
      setTimeout(readingMarks, 0);
      setTimeout(readingMarks, 600);
      onFrameLoad();
    });
  }
  function dropNext() {
    state.again = false;
    if (els.next) { els.next.remove(); els.next = null; }
  }
  function liveEl(f) {
    try { return findSectionEl(f.contentDocument, state.live.index()); } catch (e) { return null; }
  }
  function swapFrame(html) {
    if (els.next) { state.again = true; return; } // one at a time: the latest text follows right after
    state.lastHTML = html;
    setStatus("Updating…");
    var old = els.iframe;
    var f = old.cloneNode(false);
    f.removeAttribute("srcdoc");
    f.className = "ias-pv-next";
    f.style.cssText = "position:absolute;inset:0;opacity:0;pointer-events:none";
    els.next = f;
    var live = state.live;
    f.addEventListener("load", function () {
      if (els.next !== f) return;
      // the section stays where it is on screen; the first time it starts at the top
      var first = !live.placed;
      var off = 0;
      var o = !first && liveEl(old);
      if (o) off = o.getBoundingClientRect().top;
      var place = function () {
        var el = state.live === live && liveEl(f);
        if (!el) return false;
        var w = f.contentWindow, y = w.scrollY + el.getBoundingClientRect().top - off;
        w.__iasSyncMuteUntil = Date.now() + 800;
        if (Math.abs(y - w.scrollY) > 1) w.scrollTo({ top: y, behavior: "instant" });
        return true;
      };
      live.moved = false;
      if (place()) live.placed = true;
      setTimeout(function () {
        if (els.next !== f) return;
        els.next = null;
        f.className = "";
        f.style.cssText = "";
        els.iframe = f;
        wireFrame(f);
        old.remove();
        fillJump();
        readingMarks();
        setStatus(state.live ? "Live: the section you are editing" : "Up to date · " + new Date().toLocaleTimeString());
        // lets click-to-edit find the new page (it watches the pane's class)
        els.pane.classList.toggle("ias-pv-swapped");
        if (first && live.placed) flashLive(f);
        if (state.again) { state.again = false; refresh(false); }
        // pictures above the section may still change its place
        [400, 1200].forEach(function (t) {
          setTimeout(function () { if (els.iframe === f && !els.next && !live.moved) place(); }, t);
        });
      }, 160);
    });
    f.srcdoc = html;
    old.parentNode.insertBefore(f, old.nextSibling);
  }
  // a short outline around the section just opened (preview page only, never in the export)
  function flashLive(f) {
    try {
      var el = liveEl(f);
      if (!el) return;
      var d = f.contentDocument, box = d.createElement("div");
      var r = el.getBoundingClientRect();
      box.style.cssText = "position:absolute;left:0;right:0;top:" + (r.top + f.contentWindow.scrollY) + "px;height:" + Math.max(40, r.height) + "px;box-shadow:inset 0 0 0 5px #2e8c99;pointer-events:none;z-index:99999;transition:opacity .6s";
      d.body.appendChild(box);
      setTimeout(function () { box.style.opacity = "0"; }, 1800);
      setTimeout(function () { box.remove(); }, 2500);
    } catch (e) {}
  }

  // A template is being built (templates/api.js apply sets IAS.templates.api): skip rebuilds until it
  // is done — the build refreshes the preview itself at the end (a rebuild every 2 s slowed it down).
  function templateBuilding() {
    try { return !!(IAS.templates && IAS.templates.api); } catch (e) { return false; }
  }
  function scheduleRefresh() {
    if (!state.open) return;
    if (templateBuilding()) return;
    if (!state.auto) { checkStale(); return; }
    clearTimeout(state.timer);
    setStatus("Changes pending…");
    // J1-7: the first words replace "Nothing to read yet" at once; later edits wait for a short pause in typing.
    // Journalist panel A2: never wait longer than ~2 s in all (a stream of events kept postponing it).
    var first = !!(els.empty && !els.empty.hidden);
    var now = Date.now();
    if (!state.pendingSince) state.pendingSince = now;
    var wait = first ? 120 : Math.max(60, Math.min(700, state.pendingSince + 2000 - now));
    state.timer = setTimeout(function () {
      state.pendingSince = 0;
      refresh(false);
    }, wait);
  }

  // ── "Preview is out of date" (journalist panel A2) ───────────────────
  // A cheap fingerprint of what the preview shows: the article structure plus the
  // undo history position (pictures, design and other settings are captured there).
  function articleSig() {
    var s = "";
    try { s = JSON.stringify(typeof articleStructure !== "undefined" ? articleStructure : null) || ""; } catch (e) {}
    var h = 0;
    for (var i = 0; i < s.length; i += s.length > 400000 ? 7 : 1) h = (h * 31 + s.charCodeAt(i)) | 0;
    var hs = "";
    try { var st = IAS.history && IAS.history.state ? IAS.history.state() : null; if (st) hs = st.index + "/" + st.size; } catch (e) {}
    return s.length + ":" + h + ":" + hs;
  }
  function showStale(on) {
    if (!els.stale) return;
    els.stale.hidden = !on;
  }
  // Called on a timer while the preview is open: a change the listeners missed is
  // picked up here (rebuild), or, with "Update as I type" off, the bar says so.
  function checkStale() {
    if (!state.open || !els.iframe || state.builtSig == null) return;
    if (templateBuilding()) return;
    if (!getSections().length) return;
    var sig = articleSig();
    if (sig === state.builtSig) { showStale(false); return; }
    if (state.auto) {
      if (!state.pendingSince) scheduleRefresh();
    } else showStale(true);
  }

  function onFrameLoad() {
    fillJump();
    if (!state.lastHTML) return;
    setStatus("Up to date · " + new Date().toLocaleTimeString());
    // Reader mode: Esc inside the article returns to the editor; a rebuilt
    // article resumes auto-scroll from where it is.
    try {
      els.iframe.contentDocument.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && state.reader && !e.defaultPrevented) setReader(false);
      });
    } catch (e) {}
    if (state.autoScroll && state.reader) setTimeout(runAutoScroll, 900);
    try {
      var w = els.iframe.contentWindow;
      if (state.pendingScroll) {
        var ps = state.pendingScroll;
        state.pendingScroll = null;
        setTimeout(function () {
          scrollTo(ps.index, ps.fraction);
        }, 400);
      } else if (state.restoreY || (state.restoreY === 0 && !state.freshOpen)) {
        // 0 is a real place too: a reader at the title stays at the title
        var y = state.restoreY;
        state.restoreY = null;
        var ss = y > 0 && state.restoreSync && IAS.sync && IAS.sync.state;
        state.restoreSync = false;
        setTimeout(function () {
          // Rebuilt reader: go back to the shared moment if it is a 3D one,
          // else to where the reader was. Neither is reported back as a
          // reader scroll (that would nudge the editor on every rebuild).
          try {
            w.__iasSyncMuteUntil = Date.now() + 500;
            if (!(ss && ss.rec >= 0 && syncReader(ss.rec, ss.frame, ss.source === "reader" ? ss.section : null))) {
              w.scrollTo(0, y);
            }
          } catch (e) {}
        }, 400);
      } else if (state.freshOpen) {
        // Opening the preview: read from the beginning, like a real reader.
        // (Before: it jumped to the editor's current frame, i.e. mid-article.)
        state.freshOpen = false;
        state.restoreY = null;
        try { w.__iasSyncMuteUntil = Date.now() + 800; w.scrollTo(0, 0); } catch (e) {}
      } else {
        var s0 = IAS.sync && IAS.sync.state;
        if (s0 && s0.rec >= 0) {
          setTimeout(function () {
            try {
              w.__iasSyncMuteUntil = Date.now() + 500;
            } catch (e) {}
            syncReader(s0.rec, s0.frame, null);
          }, 400);
        }
      }
    } catch (e) {}
  }

  // ── Scroll-sync ──────────────────────────────────────────────────────
  // The export marks every section with a comment "<!-- Article Section N -->",
  // "<!-- 3D Section N -->", etc. (N is 1-based index into articleStructure).
  function findSectionEl(doc, index) {
    var walker = doc.createTreeWalker(doc.body || doc.documentElement, NodeFilter.SHOW_COMMENT);
    var re = /Section\s+(\d+)/;
    var n;
    while ((n = walker.nextNode())) {
      var m = re.exec(n.nodeValue || "");
      if (m && parseInt(m[1], 10) === index + 1) {
        var el = n.nextSibling;
        while (el && el.nodeType !== 1) el = el.nextSibling;
        if (el) return el;
      }
    }
    return null;
  }

  function scrollTo(index, fraction) {
    if (!state.open || !els.iframe || index == null || index < 0) return false;
    var w, doc;
    try {
      w = els.iframe.contentWindow;
      doc = els.iframe.contentDocument;
    } catch (e) {
      return false;
    }
    if (!doc || !doc.body) {
      state.pendingScroll = { index: index, fraction: fraction };
      return false;
    }
    var el = findSectionEl(doc, index);
    if (!el) {
      state.pendingScroll = { index: index, fraction: fraction };
      return false;
    }
    var rect = el.getBoundingClientRect();
    var y = w.scrollY + rect.top;
    var f = Math.max(0, Math.min(1, Number(fraction) || 0));
    if (f) y += Math.max(0, rect.height - w.innerHeight) * f;
    try {
      w.scrollTo({ top: y, behavior: "smooth" });
    } catch (e) {
      w.scrollTo(0, y);
    }
    return true;
  }

  function recordingFrames(recIdx) {
    try {
      var rec = document.querySelector("[camera-movement-recorder]").components["camera-movement-recorder"]
        .allRecordings[recIdx];
      var st = rec && rec.step_1;
      return (st && ((st.position && st.position.length) || st.frameCount)) || 0;
    } catch (e) {
      return 0;
    }
  }

  // Put the reader on the exact frame `frame` (0-based, may be fractional) of
  // camera path `recIdx`: scroll the 3D section that uses this path so its
  // scroll progress maps to that frame (inverse of the export's
  // progress = (vh - rect.top) / (vh + rect.height)), and pin the exact frame
  // so pixel rounding cannot shift the camera or caption. The reader's own
  // easing then glides the camera there.
  function syncReader(recIdx, frame, sectionId) {
    if (!state.open || !els.iframe || recIdx == null || recIdx < 0) return false;
    var w, doc;
    try {
      w = els.iframe.contentWindow;
      doc = els.iframe.contentDocument;
    } catch (e) {
      return false;
    }
    if (!w || !doc || !doc.body) return false;
    var spacers = Array.prototype.slice.call(
      doc.querySelectorAll('.scene-spacer[data-recording-index="' + Number(recIdx) + '"]'),
    );
    if (!spacers.length) return false;
    var comp = null;
    try {
      var ce = doc.querySelector("[unified-scroll-animator]");
      comp = ce && ce.components && ce.components["unified-scroll-animator"];
    } catch (e) {}
    // Which section: the one named, else the one already showing, else the
    // one closest to the reader's current position, so a path used twice
    // does not make the reader jump between its sections.
    var spacer = null;
    var want = sectionId || (comp && comp.currentSection);
    spacers.forEach(function (s) {
      if (!spacer && want && s.dataset.sectionId === want) spacer = s;
    });
    if (!spacer) {
      var best = Infinity;
      spacers.forEach(function (s) {
        var r = s.getBoundingClientRect();
        var d = r.top > 0 ? r.top : r.bottom < 0 ? -r.bottom : 0;
        if (d < best) {
          best = d;
          spacer = s;
        }
      });
    }
    var total = recordingFrames(recIdx);
    var f = Math.max(0, Math.min(Math.max(0, total - 1), Number(frame) || 0));
    var p = total > 1 ? f / (total - 1) : 0;
    var vh = w.innerHeight;
    var rect = spacer.getBoundingClientRect();
    var top = rect.top + w.scrollY;
    var h = rect.height;
    var y = top + p * (vh + h) - vh;
    // keep the spacer on screen at the very first / last frame
    y = Math.max(top - vh + 1, Math.min(top + h - 1, y));
    var maxY = Math.max(0, (doc.scrollingElement || doc.documentElement).scrollHeight - vh);
    y = Math.max(0, Math.min(maxY, y));
    try {
      w.scrollTo({ top: y, behavior: "instant" });
    } catch (e) {
      w.scrollTo(0, y);
    }
    w.__iasSyncLock = { y: w.scrollY, frame: f, section: spacer.dataset.sectionId };
    if (comp && typeof comp.onScroll === "function") {
      try {
        comp.onScroll(); // no event: apply now, never reported back
      } catch (e) {}
    }
    return true;
  }

  // Map a playhead frame (0-based) of a camera path to the 3D section using it.
  function scrollToFrame(frame, recordingIndex) {
    if (recordingIndex == null) {
      try {
        var se = document.querySelector("[scroll-animator]");
        recordingIndex = se && se.components["scroll-animator"].currentRecordingIndex;
      } catch (e) {}
    }
    if (syncReader(Number(recordingIndex), frame)) return true;
    // fallback: no 3D spacer for this path, go to its section at least
    var secs = getSections();
    for (var i = 0; i < secs.length; i++) {
      var s = secs[i];
      if (s.type === "3d" && s.recordingIndex === Number(recordingIndex)) {
        var total = recordingFrames(s.recordingIndex) || 1;
        return scrollTo(i, Math.max(0, Math.min(1, frame / total)));
      }
    }
    return false;
  }

  // ── Change listeners ─────────────────────────────────────────────────
  function wireChangeSources() {
    // History (safety agent). Support a few plausible shapes.
    try {
      if (IAS.history && typeof IAS.history.on === "function") IAS.history.on("change", scheduleRefresh);
      else if (IAS.history && typeof IAS.history.subscribe === "function") IAS.history.subscribe(scheduleRefresh);
    } catch (e) {}
    ["ias:history-change", "ias:history", "ias:change", "ias:project-loaded", "ias:slides-changed", "ias:paths-changed"].forEach(function (ev) {
      window.addEventListener(ev, scheduleRefresh);
      document.addEventListener(ev, scheduleRefresh);
    });

    // Timeline / selection → scroll-sync
    function onPlayhead(e) {
      var d = (e && e.detail) || e || {};
      if (d.sectionIndex != null) scrollTo(d.sectionIndex, d.fraction);
      else if (d.frame != null) scrollToFrame(d.frame, d.recordingIndex);
    }
    try {
      if (IAS.timeline && typeof IAS.timeline.on === "function") {
        IAS.timeline.on("playhead", onPlayhead);
        IAS.timeline.on("select", onPlayhead);
      }
    } catch (e) {}
    ["ias:playhead", "ias:timeline-playhead", "ias:section-select", "ias:timeline-select"].forEach(function (ev) {
      window.addEventListener(ev, onPlayhead);
      document.addEventListener(ev, onPlayhead);
    });
    if (IAS.sync && typeof IAS.sync.on === "function") {
      // Timeline scrub/play, editor wheel/slider/path choice -> reader.
      IAS.sync.on(function (st, source) {
        if (source === "reader" || !state.open) return;
        syncReader(st.rec, st.frame, null);
      });
    } else {
      // No sync bus: poll the timeline playhead (1-based) while open.
      var lastFrame = null;
      setInterval(function () {
        if (!state.open || !IAS.timeline) return;
        var f;
        try {
          f = IAS.timeline.frame;
        } catch (e) {
          return;
        }
        if (typeof f !== "number" || f === lastFrame) return;
        var first = lastFrame === null;
        lastFrame = f;
        if (!first) scrollToFrame(Math.max(0, f - 1));
      }, 400);
      var fs = document.getElementById("frame-slider");
      if (fs) {
        fs.addEventListener("input", function () {
          if (state.open) scrollToFrame(parseInt(fs.value, 10) || 0);
        });
      }
    }
    // Clicking a section row in the Article Builder scrolls the reader there
    var list = document.getElementById("sections-list");
    if (list) {
      list.addEventListener(
        "click",
        function (e) {
          var item = e.target.closest && e.target.closest(".project-list-item");
          if (!item || !state.open) return;
          var idx = Array.prototype.indexOf.call(list.querySelectorAll(".project-list-item"), item);
          if (idx >= 0) scrollTo(idx, 0);
        },
        true,
      );
      // Section list re-renders on every add/edit/delete/move
      new MutationObserver(scheduleRefresh).observe(list, { childList: true, subtree: true });
    }

    // Fallback auto-refresh: edits inside editor panels and modal saves.
    document.addEventListener(
      "input",
      function (e) {
        if (e.target && e.target.closest && e.target.closest(".panel, .modal-overlay")) scheduleRefresh();
      },
      true,
    );
    document.addEventListener(
      "change",
      function (e) {
        if (e.target && e.target.closest && e.target.closest(".panel, .modal-overlay")) scheduleRefresh();
      },
      true,
    );
    document.addEventListener(
      "click",
      function (e) {
        var b = e.target && e.target.closest && e.target.closest(".modal-overlay button, .btn-save");
        if (b) {
          scheduleRefresh();
          // A2: a Save that finishes a moment later (dialogs, pictures) is still shown
          if (/\bsave\b|done|apply|use this/i.test(b.className + " " + b.textContent)) setTimeout(checkStale, 1600);
        }
      },
      true,
    );
    ["ias:project-saved", "ias:section-saved"].forEach(function (ev) {
      window.addEventListener(ev, function () { setTimeout(checkStale, 300); });
    });
    // Safety net for changes no listener saw (A2): compare the article with what was built.
    setInterval(function () {
      if (state.open && !document.hidden) checkStale();
    }, 1500);
  }

  // ── Toggle button in the top bar ─────────────────────────────────────
  function mountToggle() {
    var b = btn("Preview", {
      id: "ias-preview-toggle",
      "aria-pressed": "false",
      "aria-controls": "ias-preview-pane",
      title: "Show the reader preview (Alt+P)",
    });
    b.className = "ias-pv-toggle";
    b.addEventListener("click", toggle);
    els.toggle = b;
    placeInTopbar(b);
  }

  function placeInTopbar(node) {
    var slot = document.getElementById("ias-topbar-actions");
    if (slot) {
      node.classList.remove("ias-fixed-fallback");
      slot.appendChild(node);
      return;
    }
    node.classList.add("ias-fixed-fallback");
    document.body.appendChild(node);
    var tries = 0;
    var iv = setInterval(function () {
      var s = document.getElementById("ias-topbar-actions");
      if (s) {
        node.classList.remove("ias-fixed-fallback");
        s.appendChild(node);
        clearInterval(iv);
      } else if (++tries > 40) clearInterval(iv);
    }, 500);
  }

  function open() {
    if (!els.pane) return;
    if (state.open && !els.pane.hidden) return; // already open: no reload, no toggle
    state.open = true;
    state.freshOpen = true; // a newly opened preview starts at the top of the article
    els.pane.hidden = false;
    applyLayout();
    notifyResize();
    refresh(true);
  }
  function close() {
    if (!els.pane) return;
    state.open = false;
    state.reader = false;
    state.autoScroll = false;
    els.pane.hidden = true;
    clearTimeout(state.timer);
    dropNext();
    // Unload the article so its A-Frame scene stops rendering
    try {
      els.iframe.srcdoc = "<!doctype html><title>closed</title>";
    } catch (e) {}
    state.lastHTML = "";
    state.builtSig = null;
    showStale(false);
    applyLayout();
    notifyResize();
    if (els.toggle) els.toggle.focus();
  }
  function toggle() {
    state.open ? close() : open();
  }

  function init() {
    loadPrefs();
    injectCSS();
    buildPane();
    mountToggle();
    wireChangeSources();
    window.addEventListener("resize", function () {
      if (state.open) applyLayout();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && state.reader) {
        e.preventDefault();
        setReader(false);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "p" || e.key === "P" || e.code === "KeyP")) {
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        e.preventDefault();
        toggle();
      }
    });
  }

  IAS.preview = {
    open: open,
    close: close,
    toggle: toggle,
    refresh: function () {
      refresh(true);
    },
    scheduleRefresh: scheduleRefresh,
    // ias-live-section.js: { index(), withDraft(build) } while a section is being edited, else null
    live: function (o) {
      state.live = o || null;
      if (state.open) applyLayout();
    },
    liveScrolled: function () { if (state.live) state.live.moved = true; },
    setDevice: setDevice,
    devices: DEVICES,
    setLandscape: function (on) {
      state.landscape = !!on;
      savePrefs();
      applyLayout();
    },
    setZoom: function (z) {
      state.zoom = z === "1:1" ? "1:1" : "fit";
      savePrefs();
      applyLayout();
    },
    setReader: setReader,
    setAutoScroll: function (on, wpm) {
      if (wpm >= 80 && wpm <= 600) state.wpm = Math.round(wpm);
      state.autoScroll = !!on;
      runAutoScroll();
    },
    reader: readerApi,
    get state() {
      return { device: state.device, landscape: state.landscape, zoom: state.zoom, reader: state.reader, autoScroll: state.autoScroll, wpm: state.wpm, open: state.open };
    },
    scrollToSection: scrollTo,
    scrollToFrame: scrollToFrame,
    buildHTML: buildHTML,
    isOpen: function () {
      return state.open;
    },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-reader.js ===== */
try {
/* Interactive Article Studio - reader features for exported articles
 * (plain JS, no build step).
 *
 * Editor side (this file, loaded by index.html):
 *   window.IAS_READER_FEATURES.inject(html)  called from IAS.uploads.finalize:
 *       adds one <style> and one <script> (the runtime below + a small JSON
 *       blob) to an exported article. Idempotent, and a no-op for HTML that has
 *       no article sections.
 *   window.IAS_READER_FEATURES.buildData()   the JSON blob (narration per 3D section)
 *   window.IAS_READER_FEATURES.runtime       the reader runtime function itself
 *   + a minimal "Narration" picker in the 3D section modal.
 *
 * Narration data model (optional, per 3D section in articleStructure.sections):
 *   section.narration = {
 *     audioId, audioUrl, title, text,      // one audio file for the whole section
 *     cues:  [{ start, end }]              // optional, seconds, one per text slide (in frame order)
 *     words: [{ text, start, end }]        // optional, word timestamps for the whole file
 *   }
 * Without cues, each slide gets a share of the audio proportional to its word
 * count (slides in frame order); without words, each word gets a share of its
 * slide's time proportional to its length. Real timestamps (e.g. a timestamped
 * TTS) plug in through `cues`/`words`, or at runtime via
 * IAS_READER.setWordTiming(fn).
 *
 * Reader side (the runtime, runs inside the exported page, self-contained):
 *   - "Listen & scroll": plays the narration and scrolls the article in sync
 *     (the camera follows through the page's own scroll mapping), highlights
 *     the caption / paragraph being read, word highlight via the CSS Custom
 *     Highlight API (no DOM rewrites). Space/K toggle, user scroll pauses,
 *     aria-live captions, reduced motion = jumps between beats.
 *     Inside the studio preview it never plays sound: the timing is simulated.
 *   - Reading settings: Reduce motion (3D = one still per slide, video = poster
 *     + play button), text size A-/A+, high-contrast captions. Saved in
 *     localStorage ("ias.reader.v1").
 *   - window.IAS_READER API (also used by the studio preview's auto-scroll).
 *
 * Pacing model (same numbers as ias-pacing.js): reading 230 wpm, min 1.5 s per
 * caption; typical scroll speed 1 viewport per 1.2 s; narration estimate
 * 160 wpm when the audio length is unknown.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});

  /* ═════════════════════════ runtime (export side) ═════════════════════════
   * Serialized with Function.prototype.toString into the exported page, so it
   * must stay self-contained: no references to anything outside its body. */
  function iasReaderRuntime(DATA) {
    "use strict";
    if (window.IAS_READER) return;
    DATA = DATA && typeof DATA === "object" ? DATA : {};
    var doc = document;
    var root = doc.documentElement;
    var LS = "ias.reader.v1";
    var WPM = +DATA.wpm || 230;
    var SPEECH_WPM = +DATA.speechWpm || 160;
    var MIN_READ = 1.5;
    var SEC_PER_VP = 1.2;
    var SCENES = DATA.scenes || {};
    // Article language (journalist panel D2): DATA.lang sets <html lang>, DATA.t translates the
    // reader controls (English text -> article language). No entry = the English text stays.
    var TR = DATA.t && typeof DATA.t === "object" ? DATA.t : {};
    function T(s) { return Object.prototype.hasOwnProperty.call(TR, s) ? TR[s] : s; }
    if (DATA.lang && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(DATA.lang)) root.setAttribute("lang", DATA.lang);

    /* ── prefs ── */
    var prefs = { reduce: null, scale: 1, hc: false };
    try {
      var sp = JSON.parse(localStorage.getItem(LS) || "{}");
      if (sp && typeof sp === "object") {
        if (typeof sp.reduce === "boolean") prefs.reduce = sp.reduce;
        if (sp.scale >= 0.75 && sp.scale <= 1.75) prefs.scale = +sp.scale;
        prefs.hc = sp.hc === true;
      }
    } catch (e) {}
    function savePrefs() {
      try {
        localStorage.setItem(LS, JSON.stringify(prefs));
      } catch (e) {}
    }
    var mq = null;
    try {
      mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    } catch (e) {}
    function reduced() {
      return prefs.reduce != null ? prefs.reduce : !!(mq && mq.matches);
    }
    // Studio preview: never make a sound, simulate the narration clock.
    var inPreview = !!window.__IAS_PREVIEW;
    try {
      if (!inPreview && window.parent !== window && window.parent.IAS) inPreview = true;
    } catch (e) {}

    /* ── helpers ── */
    function clamp(v, a, b) {
      return v < a ? a : v > b ? b : v;
    }
    function plain(html) {
      var d = doc.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
      d.innerHTML = String(html || "");
      return (d.textContent || "").replace(/\s+/g, " ").trim();
    }
    function countWords(s) {
      var m = String(s || "").match(/\S+/g);
      return m ? m.length : 0;
    }
    function readSec(n, wpm) {
      return Math.max(MIN_READ, (n / (wpm || WPM)) * 60);
    }
    function smooth(a) {
      return a * a * (3 - 2 * a);
    }
    function sy() {
      return window.pageYOffset || root.scrollTop || 0;
    }
    function vh() {
      return window.innerHeight || root.clientHeight || 1;
    }
    function maxY() {
      var se = doc.scrollingElement || root;
      return Math.max(0, se.scrollHeight - vh());
    }
    function absTop(el) {
      return el.getBoundingClientRect().top + sy();
    }
    function animatedSections() {
      try {
        // eslint-disable-next-line no-undef
        return typeof ANIMATED_SECTIONS !== "undefined" && Array.isArray(ANIMATED_SECTIONS) ? ANIMATED_SECTIONS : [];
      } catch (e) {
        return [];
      }
    }
    function sectionData(type, id) {
      var a = animatedSections();
      for (var i = 0; i < a.length; i++) if (a[i] && a[i].type === type && a[i].id === id) return a[i];
      return null;
    }
    function framesOf(rec) {
      var st = rec && rec.step_1;
      return (st && ((st.position && st.position.length) || st.frameCount)) || 0;
    }
    function slidesOf(sd) {
      if (!sd || !sd.hasTextSlides || !Array.isArray(sd.textSlides)) return [];
      return sd.textSlides
        .filter(function (s) {
          return s && s.frameNumber > 0 && s.durationFrames > 0;
        })
        .slice()
        .sort(function (a, b) {
          return a.frameNumber - b.frameNumber;
        });
    }
    function anim() {
      var e = doc.querySelector("[unified-scroll-animator]");
      return (e && e.components && e.components["unified-scroll-animator"]) || null;
    }
    function scrollToY(y) {
      y = clamp(Math.round(y), 0, maxY());
      if (Math.abs(sy() - y) >= 1) {
        try {
          window.scrollTo({ top: y, left: 0, behavior: "instant" });
        } catch (e) {
          window.scrollTo(0, y);
        }
      }
      S.lastY = sy();
      S.lastSet = Date.now();
    }

    /* ── reduced motion: still frames, no fades, video posters ── */
    function stillFrames(c) {
      var total = c.totalFrames || 0;
      if (c._iasStillsFor === c.currentSection && c._iasStills) return c._iasStills;
      var slides = (c.hasTextSlides && c.textSlides ? c.textSlides : [])
        .filter(function (s) {
          return s.frameNumber > 0 && s.durationFrames > 0;
        })
        .sort(function (a, b) {
          return a.frameNumber - b.frameNumber;
        });
      var out = slides.map(function (s) {
        return clamp(Math.round(s.frameNumber - 1 + s.durationFrames / 2), 0, Math.max(0, total - 1));
      });
      if (!out.length) out = total > 2 ? [0, Math.round((total - 1) / 2), total - 1] : [0];
      c._iasStills = out;
      c._iasStillsFor = c.currentSection;
      return out;
    }
    function stillCount(sceneId) {
      var sd = sectionData("3d", sceneId);
      var n = slidesOf(sd).length;
      return n || (framesOf(sd && sd.recording) > 2 ? 3 : 1);
    }
    function patchAnimator() {
      var c = anim();
      if (!c) return false;
      if (c.__iasReader) return true;
      c.__iasReader = true;
      var orig = c.updateCamera;
      c.updateCamera = function (progress) {
        if (!reduced() || !this.currentAnimation) return orig.apply(this, arguments);
        var st = stillFrames(this);
        var k = clamp(Math.floor(progress * st.length), 0, st.length - 1);
        var f = st[k];
        if (this.targetFrame !== f || this.smoothFrame !== f) this._settled = false;
        this.targetFrame = f;
        this.smoothFrame = f; // no easing: the camera jumps and stays
      };
      return true;
    }
    function refreshAnimator() {
      var c = anim();
      if (c && typeof c.onScroll === "function") {
        try {
          c.onScroll();
        } catch (e) {}
      }
    }
    function videoPosters(on) {
      var spacers = doc.querySelectorAll(".video-spacer");
      for (var i = 0; i < spacers.length; i++) {
        var sp = spacers[i];
        var box = sp.querySelector(".ias-rm-video");
        if (!on) {
          if (box) {
            var v0 = box.querySelector("video");
            try {
              if (v0 && !v0.paused) v0.pause();
            } catch (e) {}
          }
          continue;
        }
        if (box) continue;
        var sd = sectionData("video", sp.getAttribute("data-section-id"));
        var src = sd && (sd.videoSrc || sd.videoFilename);
        if (!src) continue;
        box = doc.createElement("figure");
        box.className = "ias-rm-video";
        var v = doc.createElement("video");
        v.preload = "metadata";
        v.playsInline = true;
        v.setAttribute("playsinline", "");
        v.src = src + (/#/.test(src) || /^blob:/.test(src) ? "" : "#t=0.1"); // first frame as poster
        var b = doc.createElement("button");
        b.type = "button";
        b.className = "ias-rm-play";
        b.setAttribute("aria-label", T("Play video") + (sd.name ? ": " + sd.name : ""));
        b.innerHTML = '<span aria-hidden="true">&#9654;</span>';
        (function (v, b) {
          b.addEventListener("click", function () {
            v.controls = true;
            b.hidden = true;
            try {
              var p = v.play();
              if (p && p.catch) p.catch(function () {});
            } catch (e) {}
          });
        })(v, b);
        box.appendChild(v);
        box.appendChild(b);
        if (sd.name) {
          var cap = doc.createElement("figcaption");
          cap.textContent = sd.name;
          box.appendChild(cap);
        }
        sp.appendChild(box);
      }
    }
    function applyPrefs() {
      var r = reduced();
      root.classList.toggle("ias-rm", r);
      root.classList.toggle("ias-hc", !!prefs.hc);
      root.style.fontSize = prefs.scale === 1 ? "" : Math.round(prefs.scale * 100) + "%";
      videoPosters(r);
      var c = anim();
      if (c) {
        c._iasStills = null;
        if (!r) c._settled = false;
      }
      refreshAnimator();
      syncSettingsUI();
    }
    if (mq) {
      var onMq = function () {
        if (prefs.reduce == null) applyPrefs();
      };
      if (mq.addEventListener) mq.addEventListener("change", onMq);
      else if (mq.addListener) mq.addListener(onMq);
    }

    /* ── narration timing ── */
    // Default word-timing provider: share of the beat's time proportional to
    // word length (+1 for the gap). Replace with real timestamps via
    // IAS_READER.setWordTiming(fn(beat, words) -> [[start, end], ...]).
    function proportionalWords(beat, ws) {
      var tot = 0, i;
      for (i = 0; i < ws.length; i++) tot += ws[i].length + 1;
      var out = [], acc = beat.start, span = Math.max(0.001, beat.end - beat.start);
      for (i = 0; i < ws.length; i++) {
        var d = (span * (ws[i].length + 1)) / (tot || 1);
        out.push([acc, acc + d]);
        acc += d;
      }
      return out;
    }
    var wordTiming = function (beat, ws) {
      if (beat.words && beat.words.length === ws.length) {
        return beat.words.map(function (w) {
          return [+w.start, +w.end];
        });
      }
      return proportionalWords(beat, ws);
    };

    // cues for a narrated scene: [{start,end,words?}] per slide (frame order)
    function narrationCues(nar, slides, D) {
      var n = slides.length, i;
      var wc = slides.map(function (s) {
        return Math.max(1, countWords(plain(s.text)));
      });
      if (Array.isArray(nar.words) && nar.words.length) {
        // real word timestamps: split them over the slides by word count
        var out = [], k = 0;
        for (i = 0; i < n; i++) {
          var part = nar.words.slice(k, i === n - 1 ? nar.words.length : k + wc[i]);
          k += wc[i];
          if (!part.length) {
            var prevEnd = out.length ? out[out.length - 1].end : 0;
            out.push({ start: prevEnd, end: prevEnd });
            continue;
          }
          out.push({ start: +part[0].start, end: +part[part.length - 1].end, words: part });
        }
        return out;
      }
      if (Array.isArray(nar.cues) && nar.cues.length === n) {
        return nar.cues.map(function (c) {
          return { start: +c.start || 0, end: +c.end || 0 };
        });
      }
      var tot = 0;
      for (i = 0; i < n; i++) tot += wc[i];
      var cues = [], acc = 0;
      for (i = 0; i < n; i++) {
        var d = (D * wc[i]) / (tot || 1);
        cues.push({ start: acc, end: acc + d });
        acc += d;
      }
      return cues;
    }

    /* ── plan: one segment per article section, beats inside ── */
    var BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,img";
    function textBeats(sec) {
      var c = sec.querySelector(".article-content") || sec;
      var all = Array.prototype.slice.call(c.querySelectorAll(BLOCKS));
      var list = all.filter(function (el) {
        for (var p = el.parentElement; p && p !== c; p = p.parentElement) if (all.indexOf(p) >= 0) return false;
        if (el.tagName === "IMG") return true;
        return countWords(el.textContent) > 0;
      });
      return list.map(function (el) {
        var isImg = el.tagName === "IMG";
        var txt = isImg ? el.getAttribute("alt") || "" : (el.textContent || "").replace(/\s+/g, " ").trim();
        var head = /^H[1-6]$/.test(el.tagName);
        return { el: el, text: txt, dur: isImg ? 2.5 : head ? Math.max(1, (countWords(txt) / S.wpm) * 60) : readSec(countWords(txt), S.wpm) };
      });
    }

    function makeTextSeg(sec) {
      var beats = textBeats(sec);
      if (!beats.length) beats = [{ el: sec, text: "", dur: 1 }];
      var t = 0;
      beats.forEach(function (b) {
        b.start = t;
        t += b.dur;
        b.end = t;
      });
      var seg = { kind: "text", el: sec, beats: beats, dur: t };
      seg.target = function (b, a) {
        // a: 0..1 progress through the beat's hold (tall blocks pan)
        var r = b.el.getBoundingClientRect(), H = vh();
        var top = r.top + sy();
        if (r.height > H * 0.7 && !reduced()) {
          var y0 = top - H * 0.15, y1 = top + r.height - H * 0.85;
          return y0 + (y1 - y0) * a;
        }
        return top + r.height / 2 - H * 0.45;
      };
      seg.yAt = function (t) {
        var i = seg.beatAt(t), b = beats[i];
        var local = t - b.start;
        if (reduced()) return seg.target(b, 0);
        var move = Math.min(0.7, b.dur / 3);
        var hold = Math.max(0.001, b.dur - move);
        var dest = seg.target(b, clamp((local - move) / hold, 0, 1));
        if (local >= move) return dest;
        var from = i > 0 ? seg.target(beats[i - 1], 1) : seg.startY != null ? seg.startY : dest;
        return from + (seg.target(b, 0) - from) * smooth(local / move);
      };
      seg.beatAt = function (t) {
        for (var i = 0; i < beats.length; i++) if (t < beats[i].end) return i;
        return beats.length - 1;
      };
      return seg;
    }

    function makeAudioSeg(sec) {
      var au = sec.querySelector("audio");
      var head = sec.querySelector("h1,h2,h3") || sec;
      var title = (head.textContent || "").replace(/\s+/g, " ").trim();
      var listen = S.mode === "listen";
      var known = au && isFinite(au.duration) && au.duration > 0 ? au.duration : 0;
      var seg = {
        kind: "audio",
        el: sec,
        media: listen && au ? au : null,
        beats: [{ el: head, text: title, start: 0, end: 1 }],
        dur: listen ? known || 4 : 1.5,
      };
      seg.setup = function (D) {
        seg.dur = D;
        seg.beats[0].end = D;
      };
      seg.setup(seg.dur);
      seg.yAt = function () {
        var r = sec.getBoundingClientRect();
        return r.top + sy() + r.height / 2 - vh() / 2;
      };
      seg.beatAt = function () {
        return 0;
      };
      return seg;
    }

    function makeVideoSeg(sp) {
      var seg = { kind: "video", el: sp, beats: [], dur: 0 };
      var g = function () {
        var r = sp.getBoundingClientRect();
        return { top: r.top + sy(), h: r.height };
      };
      var g0 = g();
      seg.dur = reduced() ? 2 : Math.max(2, ((vh() + g0.h) / vh()) * 2);
      seg.yAt = function (t) {
        var q = g(), H = vh();
        if (reduced()) return q.top + q.h / 2 - H / 2;
        var a = clamp(t / seg.dur, 0, 1);
        return q.top - H + 1 + (q.h + H - 2) * a;
      };
      seg.beatAt = function () {
        return -1;
      };
      return seg;
    }

    function makeSceneSeg(sp) {
      var id = sp.getAttribute("data-section-id");
      var sd = sectionData("3d", id);
      var total = framesOf(sd && sd.recording);
      if (!sd || total < 2) {
        return makeVideoSeg(sp); // nothing to animate: scroll past it
      }
      var slides = slidesOf(sd);
      var nar = (SCENES[id] && SCENES[id].narration) || null;
      var narrated = !!(S.mode === "listen" && nar && (nar.audioUrl || S.simulate));
      var seg = { kind: "scene", el: sp, id: id, beats: [], dur: 0, total: total, narrated: narrated };
      if (narrated && nar.audioUrl && !S.simulate) seg.audioUrl = nar.audioUrl;
      var keys = []; // [t, frame]
      function geom() {
        var r = sp.getBoundingClientRect();
        return { top: r.top + sy(), h: r.height, H: vh() };
      }
      function yForProgress(p) {
        var q = geom();
        var y = q.top + p * (q.H + q.h) - q.H;
        return clamp(y, q.top - q.H + 1, q.top + q.h - 1);
      }
      function spf() {
        var q = geom();
        return (((q.H + q.h) / q.H) * SEC_PER_VP) / (total - 1);
      }
      function estimateSpeech() {
        var n = 0;
        slides.forEach(function (s) {
          n += countWords(plain(s.text));
        });
        if (!n && nar && nar.text) n = countWords(nar.text);
        return Math.max(2, (n / SPEECH_WPM) * 60 + 0.6);
      }
      seg.setup = function (D) {
        keys = [];
        var beats = [], t = 0, prevF = 0, k = spf();
        var rm = reduced();
        if (narrated) {
          var cues = narrationCues(nar, slides, D);
          // camera: glide into each caption over `lead` s, starting a little
          // before its words (`pre`, taken from the end of the previous one) so
          // the caption has faded in when it is spoken; then drift through it.
          var leads = cues.map(function (c) {
            return Math.min(1.2, 0.3 * Math.max(0, c.end - c.start));
          });
          var pres = cues.map(function (c, i) {
            return i ? Math.min(leads[i] * 0.6, 0.3 * Math.max(0, cues[i - 1].end - cues[i - 1].start)) : 0;
          });
          slides.forEach(function (s, i) {
            var c = cues[i], F = s.frameNumber - 1, E = F + s.durationFrames;
            var t0 = c.start - pres[i];
            if (keys.length) t0 = Math.max(t0, keys[keys.length - 1][0]); // keep keys in time order
            var t1 = t0 + leads[i];
            var tEnd = Math.max(t1, c.end - (i + 1 < cues.length ? pres[i + 1] : 0));
            keys.push([t0, prevF], [t1, F], [tEnd, E]);
            beats.push({ slide: i, text: plain(s.text), start: c.start, end: c.end, words: c.words || null, still: i });
            prevF = E;
          });
          t = slides.length ? Math.max(D, cues[cues.length - 1].end) : D;
          if (!slides.length) keys.push([0, 0]);
          seg.audioDur = D;
        } else {
          slides.forEach(function (s, i) {
            var F = s.frameNumber - 1, E = F + s.durationFrames;
            var travel = rm ? 0 : F > prevF ? Math.max(0.6, (F - prevF) * k) : 0;
            var hold = readSec(countWords(plain(s.text)), S.wpm);
            keys.push([t, prevF], [t + travel, F], [t + travel + hold, E]);
            beats.push({ slide: i, text: plain(s.text), start: t + travel, end: t + travel + hold, still: i });
            t += travel + hold;
            prevF = E;
          });
          if (rm && !slides.length) {
            // no slides: three stills, 2 s each
            for (var j = 0; j < 3; j++) beats.push({ slide: -1, text: "", start: j * 2, end: j * 2 + 2, still: j });
            t = 6;
          }
        }
        if (!rm) {
          var tail = Math.min(6, Math.max(0, (total - 1 - prevF) * k));
          if (!keys.length) keys.push([0, 0]);
          keys.push([t + tail, total - 1]);
          t += tail;
        }
        seg.beats = beats;
        seg.dur = Math.max(0.5, t);
      };
      seg.estimate = estimateSpeech;
      seg.setup(narrated ? (nar.duration > 0 ? +nar.duration : estimateSpeech()) : 0);
      seg.frameAt = function (t) {
        if (!keys.length) return 0;
        if (t <= keys[0][0]) return keys[0][1];
        for (var i = 1; i < keys.length; i++) {
          var a = keys[i - 1], b = keys[i];
          if (t <= b[0]) {
            var span = b[0] - a[0];
            return span <= 0 ? b[1] : a[1] + (b[1] - a[1]) * smooth((t - a[0]) / span);
          }
        }
        return keys[keys.length - 1][1];
      };
      seg.yAt = function (t) {
        if (reduced()) {
          var n = stillCount(id);
          var bi = seg.beatAt(t);
          var k2 = bi >= 0 ? seg.beats[bi].still : 0;
          if (bi < 0) {
            // before the first cue / between cues: stay on the next still
            for (var i = 0; i < seg.beats.length; i++) if (t < seg.beats[i].start) { k2 = seg.beats[i].still; break; }
            if (i === seg.beats.length && seg.beats.length) k2 = seg.beats[seg.beats.length - 1].still;
          }
          return yForProgress((clamp(k2, 0, n - 1) + 0.5) / n);
        }
        return yForProgress(seg.frameAt(t) / (total - 1));
      };
      seg.beatAt = function (t) {
        for (var i = 0; i < seg.beats.length; i++) if (t >= seg.beats[i].start && t < seg.beats[i].end) return i;
        return -1;
      };
      return seg;
    }

    function buildPlan() {
      var els = doc.querySelectorAll(".article-section, .scene-spacer, .video-spacer");
      var plan = [];
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        var seg = el.classList.contains("scene-spacer")
          ? makeSceneSeg(el)
          : el.classList.contains("video-spacer")
            ? makeVideoSeg(el)
            : el.classList.contains("audio-section")
              ? makeAudioSeg(el)
              : makeTextSeg(el);
        plan.push(seg);
      }
      return plan;
    }

    // Where to start: the first moment whose scroll position is at/after the reader's.
    function seekFromScroll() {
      var y = sy(), H = vh();
      for (var i = 0; i < S.plan.length; i++) {
        var seg = S.plan[i];
        var r = seg.el.getBoundingClientRect();
        if (r.bottom + sy() <= y + H * 0.3) continue; // already read
        for (var t = 0; t < seg.dur; t += 0.1) {
          if (seg.yAt(t) >= y - 4) return { i: i, t: t };
        }
        return { i: i, t: 0 };
      }
      return null;
    }

    /* ── engine ── */
    var S = {
      active: false,
      playing: false,
      mode: "listen",
      wpm: WPM,
      simulate: inPreview,
      plan: null,
      i: 0,
      t: 0,
      last: 0,
      raf: 0,
      lastY: null,
      lastSet: 0,
      beatKey: "",
      reason: "",
      loading: false,
    };
    var narrator = null; // one shared <audio> for narrated scenes (created on first real play)
    var listeners = [];
    function emit() {
      var st = api.state();
      listeners.forEach(function (fn) {
        try {
          fn(st);
        } catch (e) {}
      });
      syncControl();
    }

    function segMedia(seg) {
      if (!seg || S.simulate) return null;
      if (seg.media) return seg.media;
      if (seg.audioUrl) {
        if (!narrator) {
          narrator = new Audio();
          narrator.preload = "auto";
        }
        return narrator;
      }
      return null;
    }

    function startSeg(t) {
      var seg = S.plan[S.i];
      if (!seg) return finish();
      seg.startY = sy();
      S.t = t || 0;
      var m = segMedia(seg);
      seg.mediaDone = false;
      if (!m) {
        if (seg.kind === "scene" && seg.narrated && S.simulate && seg.setup) {
          /* simulated narration: estimate already applied */
        }
        return;
      }
      S.loading = true;
      emit();
      var token = (S.token = (S.token || 0) + 1);
      var ready = function () {
        if (token !== S.token) return;
        S.loading = false;
        var D = isFinite(m.duration) && m.duration > 0 ? m.duration : seg.estimate ? seg.estimate() : seg.dur;
        if (seg.setup) seg.setup(D);
        if (S.t >= D) {
          seg.mediaDone = true;
          return emit();
        }
        try {
          m.currentTime = S.t;
        } catch (e) {}
        if (!S.playing) return emit();
        try {
          var p = m.play();
          if (p && p.catch)
            p.catch(function () {
              // blocked or failed: carry on silently on the virtual clock
              seg.mediaDone = true;
              seg.mediaFailed = true;
            });
        } catch (e) {
          seg.mediaDone = true;
        }
        emit();
      };
      var fail = function () {
        if (token !== S.token) return;
        S.loading = false;
        seg.mediaDone = true;
        seg.mediaFailed = true;
        if (seg.setup && seg.estimate) seg.setup(seg.estimate());
        emit();
      };
      if (seg.audioUrl) {
        var abs = seg.audioUrl;
        if (m.getAttribute("data-src") !== abs) {
          m.setAttribute("data-src", abs);
          m.src = abs;
        }
      }
      if (m.readyState >= 1) ready();
      else {
        var done = false;
        var once = function (fn) {
          return function () {
            if (done) return;
            done = true;
            m.removeEventListener("loadedmetadata", okH);
            m.removeEventListener("error", errH);
            fn();
          };
        };
        var okH = once(ready), errH = once(fail);
        m.addEventListener("loadedmetadata", okH);
        m.addEventListener("error", errH);
        setTimeout(errH, 8000);
        try {
          m.load();
        } catch (e) {}
      }
    }

    function pauseMedia() {
      var seg = S.plan && S.plan[S.i];
      var m = segMedia(seg);
      if (m && !m.paused) {
        try {
          m.pause();
        } catch (e) {}
      }
    }

    function nextSeg() {
      pauseMedia();
      S.i++;
      if (S.i >= S.plan.length) return finish();
      startSeg(0);
      emit();
    }

    function step(dt) {
      if (!S.playing || !S.plan) return;
      var seg = S.plan[S.i];
      if (!seg) return finish();
      if (S.loading) return;
      var m = segMedia(seg);
      if (m && !seg.mediaDone) {
        if (m.ended) {
          seg.mediaDone = true;
          if (seg.audioDur && S.t < seg.audioDur) S.t = seg.audioDur; // narration over: on to the tail
        } else if (!m.paused) S.t = m.currentTime; // the audio is the clock
      } else {
        S.t += dt / 1000; // virtual clock: no audio, simulated, or after the audio
      }
      if (S.t >= seg.dur) {
        if (!m || seg.mediaDone) return nextSeg();
        S.t = seg.dur - 0.001; // audio longer than planned: wait for it
      }
      scrollToY(seg.yAt(Math.min(S.t, seg.dur)));
      highlight(seg, seg.beatAt(S.t), S.t);
    }

    function loop(now) {
      S.raf = 0;
      if (!S.playing) return;
      var dt = S.last ? Math.min(250, now - S.last) : 16;
      S.last = now;
      step(dt);
      if (S.playing) S.raf = requestAnimationFrame(loop);
    }

    function play(opts) {
      opts = opts || {};
      if (opts.mode) S.mode = opts.mode === "read" ? "read" : "listen";
      if (opts.wpm > 60 && opts.wpm < 1000) S.wpm = +opts.wpm;
      if (opts.simulate === true) S.simulate = true;
      if (inPreview) S.simulate = true; // the studio preview never plays sound
      var resume = S.active && !opts.restart && S.plan && S.lastY != null && Math.abs(sy() - S.lastY) < 4 && !opts.mode;
      if (!resume) {
        pauseMedia();
        S.plan = buildPlan();
        var at = seekFromScroll();
        if (!at || opts.restart) {
          at = { i: 0, t: 0 };
          scrollToY(0);
        }
        S.i = at.i;
        S.active = true;
        S.playing = true;
        S.reason = "";
        startSeg(at.t);
      } else {
        S.playing = true;
        S.reason = "";
        var seg = S.plan[S.i];
        var m = segMedia(seg);
        if (m && !seg.mediaDone) {
          try {
            var p = m.play();
            if (p && p.catch) p.catch(function () {
              seg.mediaDone = true;
              seg.mediaFailed = true;
            });
          } catch (e) {}
        }
      }
      S.last = 0;
      if (!S.raf && typeof requestAnimationFrame === "function") S.raf = requestAnimationFrame(loop);
      emit();
      return true;
    }
    function pause(reason) {
      if (!S.playing) return;
      S.playing = false;
      S.reason = reason || "paused";
      pauseMedia();
      if (S.raf) cancelAnimationFrame(S.raf);
      S.raf = 0;
      emit();
    }
    function stop() {
      pause("stopped");
      S.active = false;
      S.plan = null;
      S.token = (S.token || 0) + 1;
      S.loading = false;
      clearHighlight();
      emit();
    }
    function finish() {
      pause("ended");
      S.active = false;
      S.plan = null;
      clearHighlight();
      say(T("End of article."));
      emit();
    }
    function toggle(opts) {
      if (S.playing) pause("paused");
      else play(opts);
    }

    /* ── highlight + live captions ── */
    var live = null;
    function say(text) {
      if (!live) return;
      live.textContent = text || "";
    }
    var marked = null;
    var hiWord = null;
    var wordCache = { el: null, text: "", ranges: null, words: null };
    function hasHighlights() {
      return typeof CSS !== "undefined" && CSS.highlights && typeof Highlight === "function";
    }
    function clearHighlight() {
      if (marked) {
        marked.classList.remove("ias-speaking", "ias-reading");
        marked = null;
      }
      if (hasHighlights()) {
        try {
          CSS.highlights.delete("ias-word");
        } catch (e) {}
      }
      hiWord = null;
      S.beatKey = "";
    }
    function wordRanges(el) {
      var text = el.textContent || "";
      if (wordCache.el === el && wordCache.text === text && wordCache.ranges) return wordCache;
      var ranges = [], words = [];
      var w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      var n, m, re = /\S+/g;
      while ((n = w.nextNode())) {
        re.lastIndex = 0;
        while ((m = re.exec(n.nodeValue))) {
          var r = doc.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          ranges.push(r);
          words.push(m[0]);
        }
      }
      wordCache = { el: el, text: text, ranges: ranges, words: words };
      return wordCache;
    }
    function highlight(seg, bi, t) {
      var b = bi >= 0 ? seg.beats[bi] : null;
      var el = null;
      if (b) {
        if (seg.kind === "scene") {
          el = doc.querySelector('.text-overlay[data-section="' + seg.id + '"]');
          // only while the overlay really shows this beat's caption (not the
          // previous one fading out, nor before it fades in)
          var squash = function (s) {
            return String(s || "").replace(/\s+/g, "");
          };
          if (el && (squash(el.textContent) !== squash(b.text) || !(parseFloat(el.style.opacity) > 0.15))) el = null;
        } else el = b.el;
      }
      var key = S.i + ":" + bi;
      if (key !== S.beatKey) {
        if (marked) marked.classList.remove("ias-speaking", "ias-reading");
        marked = null;
        hiWord = null;
        if (hasHighlights()) {
          try {
            CSS.highlights.delete("ias-word");
          } catch (e) {}
        }
        S.beatKey = key;
        if (b && b.text) say(b.text);
        emit();
      }
      if (!el) {
        if (marked) marked.classList.remove("ias-speaking", "ias-reading");
        marked = null;
        return;
      }
      var cls = seg.kind === "scene" || seg.kind === "audio" ? "ias-speaking" : "ias-reading";
      if (!el.classList.contains(cls)) el.classList.add(cls);
      marked = el;
      // word-level highlight only while narrating (listen mode) a caption
      if (!(S.mode === "listen" && seg.kind === "scene" && seg.narrated) || !hasHighlights()) return;
      var wc = wordRanges(el);
      if (!wc.ranges.length) return;
      if (S.wordCacheSeen !== wc) {
        S.wordCacheSeen = wc; // overlay re-rendered: old ranges are detached
        hiWord = null;
      }
      if (!b._timing || b._timingN !== wc.words.length) {
        b._timing = wordTiming(b, wc.words) || proportionalWords(b, wc.words);
        b._timingN = wc.words.length;
      }
      var idx = -1;
      for (var i = 0; i < b._timing.length; i++) {
        if (t >= b._timing[i][0] && t < b._timing[i][1]) {
          idx = i;
          break;
        }
      }
      if (idx === hiWord) return;
      hiWord = idx;
      try {
        if (idx >= 0 && wc.ranges[idx]) CSS.highlights.set("ias-word", new Highlight(wc.ranges[idx]));
        else CSS.highlights.delete("ias-word");
      } catch (e) {}
    }

    /* ── UI: Listen & scroll control ── */
    var ctl = null;
    function hasNarration() {
      for (var k in SCENES) if (SCENES[k] && SCENES[k].narration && SCENES[k].narration.audioUrl) return true;
      var au = doc.querySelectorAll(".audio-section audio");
      for (var i = 0; i < au.length; i++) {
        var s = au[i].currentSrc || au[i].getAttribute("src") || (au[i].querySelector("source") || {}).src;
        if (s && !/^\s*(undefined|null)?\s*$/.test(String(s).split("/").pop())) return true;
      }
      return false;
    }
    function buildControl() {
      if (!hasNarration()) return;
      ctl = doc.createElement("div");
      ctl.className = "ias-listen";
      ctl.setAttribute("role", "group");
      ctl.setAttribute("aria-label", T("Listen and scroll"));
      ctl.innerHTML =
        '<button type="button" class="ias-listen-btn" aria-pressed="false"></button>' +
        '<span class="ias-listen-status" aria-hidden="true"></span>';
      var lb = ctl.querySelector("button");
      lb.title = T("Listen & scroll") + " (K)";
      lb.innerHTML = '<span class="ias-listen-ico" aria-hidden="true">&#9654;</span><span class="ias-listen-lbl"></span>';
      lb.querySelector(".ias-listen-lbl").textContent = T("Listen & scroll");
      ctl.querySelector("button").addEventListener("click", function () {
        toggle({ mode: S.active ? undefined : "listen" });
      });
      doc.body.appendChild(ctl);
    }
    function syncControl() {
      if (!ctl) return;
      var b = ctl.querySelector("button");
      b.setAttribute("aria-pressed", String(S.playing));
      ctl.classList.toggle("is-playing", S.playing);
      ctl.querySelector(".ias-listen-ico").innerHTML = S.playing ? "&#10073;&#10073;" : "&#9654;";
      var lbl = T(S.playing ? "Pause" : S.active ? "Resume" : "Listen & scroll");
      ctl.querySelector(".ias-listen-lbl").textContent = lbl;
      var st = "";
      if (S.loading) st = T("Loading audio…");
      else if (S.reason === "user" && S.active) st = T("Paused: you scrolled");
      else if (S.playing && S.simulate) st = T(S.mode === "listen" ? "Silent preview" : "Reading");
      else if (S.playing && S.plan && S.plan[S.i] && S.plan[S.i].kind === "scene" && !S.plan[S.i].narrated) st = T("Reading");
      ctl.querySelector(".ias-listen-status").textContent = st;
    }

    /* ── UI: reading settings ── */
    var rs = null;
    function buildSettings() {
      var btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ias-rs-btn";
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-controls", "ias-rs-panel");
      btn.setAttribute("aria-label", T("Reading settings"));
      btn.title = T("Reading settings");
      btn.innerHTML = '<span aria-hidden="true">Aa</span>';
      var p = doc.createElement("div");
      p.id = "ias-rs-panel";
      p.className = "ias-rs-panel";
      p.setAttribute("role", "dialog");
      p.setAttribute("aria-label", T("Reading settings"));
      p.hidden = true;
      var tx = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); };
      p.innerHTML =
        '<div class="ias-rs-title">' + tx(T("Reading settings")) + "</div>" +
        '<label class="ias-rs-row"><span>' + tx(T("Reduce motion")) + '<small class="ias-rs-sys"></small></span><input type="checkbox" role="switch" data-k="reduce"></label>' +
        '<div class="ias-rs-row"><span>' + tx(T("Text size")) + '</span><span class="ias-rs-seg">' +
        '<button type="button" data-k="smaller" aria-label="' + tx(T("Smaller text")) + '">A&minus;</button>' +
        '<output aria-live="polite">100%</output>' +
        '<button type="button" data-k="larger" aria-label="' + tx(T("Larger text")) + '">A+</button></span></div>' +
        '<label class="ias-rs-row"><span>' + tx(T("High-contrast captions")) + '</span><input type="checkbox" role="switch" data-k="hc"></label>' +
        '<button type="button" class="ias-rs-reset" data-k="reset">' + tx(T("Reset to defaults")) + "</button>";
      doc.body.appendChild(btn);
      doc.body.appendChild(p);
      rs = { btn: btn, panel: p };
      function open(on) {
        p.hidden = !on;
        btn.setAttribute("aria-expanded", String(on));
        if (on) {
          var f = p.querySelector("input");
          if (f) f.focus();
        }
      }
      btn.addEventListener("click", function () {
        open(p.hidden);
      });
      p.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.stopPropagation();
          open(false);
          btn.focus();
        }
      });
      // close on any press outside it (capture phase: the studio's click-to-edit layer
      // stops clicks), and when the reader clicks outside the page (the studio around the preview)
      var outside = function (e) {
        if (!p.hidden && !p.contains(e.target) && !btn.contains(e.target)) open(false);
      };
      doc.addEventListener("pointerdown", outside, true);
      doc.addEventListener("click", outside, true);
      window.addEventListener("blur", function () {
        setTimeout(function () { if (!p.hidden && !doc.hasFocus()) open(false); }, 0);
      });
      // studio preview: a press anywhere in the studio around the preview (same origin) closes it too
      try {
        if (window.parent && window.parent !== window && window.parent.document) {
          var pd = window.parent.document;
          var onParent = function () { if (!p.hidden) open(false); };
          pd.addEventListener("pointerdown", onParent, true);
          window.addEventListener("pagehide", function () { try { pd.removeEventListener("pointerdown", onParent, true); } catch (e) {} });
        }
      } catch (e) {} // a published page in another site's frame: no access, nothing to do
      p.addEventListener("change", function (e) {
        var k = e.target && e.target.getAttribute("data-k");
        if (k === "reduce") prefs.reduce = !!e.target.checked;
        else if (k === "hc") prefs.hc = !!e.target.checked;
        else return;
        savePrefs();
        applyPrefs();
      });
      p.addEventListener("click", function (e) {
        var b = e.target && e.target.closest ? e.target.closest("button[data-k]") : null;
        if (!b) return;
        var k = b.getAttribute("data-k");
        var steps = [0.875, 1, 1.125, 1.25, 1.5, 1.75];
        var i = steps.indexOf(prefs.scale);
        if (i < 0) i = 1;
        if (k === "smaller") prefs.scale = steps[Math.max(0, i - 1)];
        else if (k === "larger") prefs.scale = steps[Math.min(steps.length - 1, i + 1)];
        else if (k === "reset") prefs = { reduce: null, scale: 1, hc: false };
        else return;
        savePrefs();
        applyPrefs();
      });
    }
    function syncSettingsUI() {
      if (!rs) return;
      var p = rs.panel;
      var r = p.querySelector('[data-k="reduce"]');
      if (r) {
        r.checked = reduced();
        r.setAttribute("aria-checked", String(reduced()));
      }
      var h = p.querySelector('[data-k="hc"]');
      if (h) {
        h.checked = !!prefs.hc;
        h.setAttribute("aria-checked", String(!!prefs.hc));
      }
      var o = p.querySelector("output");
      if (o) o.textContent = Math.round(prefs.scale * 100) + "%";
      var sys = p.querySelector(".ias-rs-sys");
      if (sys) sys.textContent = prefs.reduce == null ? T(" (system setting)") : "";
    }

    /* ── input: keyboard + user scroll takes over ── */
    function isField(t) {
      return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    }
    function ours(t) {
      return t && t.closest && t.closest(".ias-listen, .ias-rs-btn, .ias-rs-panel");
    }
    doc.addEventListener("keydown", function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isField(e.target)) return;
      var k = e.key;
      if (k === "k" || k === "K" || (k === " " && S.active)) {
        if (k === " " && e.target && e.target.tagName === "BUTTON") return; // the button handles it
        if (!ctl && !S.active) return;
        e.preventDefault();
        toggle(S.active ? undefined : { mode: "listen" });
        return;
      }
      if (S.playing && /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(k)) pause("user");
    });
    var takeOver = function (e) {
      if (S.playing && !ours(e.target)) pause("user");
    };
    window.addEventListener("wheel", takeOver, { passive: true });
    window.addEventListener("touchstart", takeOver, { passive: true });
    window.addEventListener(
      "scroll",
      function () {
        if (!S.playing || S.lastY == null) return;
        if (Math.abs(sy() - S.lastY) > 6) pause("user"); // someone else moved the page
      },
      { passive: true },
    );
    doc.addEventListener("visibilitychange", function () {
      if (doc.hidden && S.playing && !S.simulate) pause("hidden");
    });

    /* ── API ── */
    var api = {
      version: 1,
      play: play,
      pause: function () {
        pause("paused");
      },
      stop: stop,
      toggle: toggle,
      isReduced: reduced,
      prefs: function () {
        return { reduce: prefs.reduce, scale: prefs.scale, hc: prefs.hc, reduced: reduced() };
      },
      setPrefs: function (o) {
        o = o || {};
        if ("reduce" in o) prefs.reduce = o.reduce == null ? null : !!o.reduce;
        if (o.scale >= 0.75 && o.scale <= 1.75) prefs.scale = +o.scale;
        if ("hc" in o) prefs.hc = !!o.hc;
        savePrefs();
        applyPrefs();
      },
      setWordTiming: function (fn) {
        if (typeof fn === "function") wordTiming = fn;
      },
      on: function (fn) {
        if (typeof fn === "function") listeners.push(fn);
        return function () {
          var i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
      state: function () {
        var seg = S.plan && S.plan[S.i];
        var bi = seg ? seg.beatAt(S.t) : -1;
        return {
          active: S.active,
          playing: S.playing,
          mode: S.mode,
          simulate: S.simulate,
          reason: S.reason,
          loading: S.loading,
          segment: S.i,
          segments: S.plan ? S.plan.length : 0,
          kind: seg ? seg.kind : null,
          section: seg && seg.id ? seg.id : null,
          time: S.t,
          duration: seg ? seg.dur : 0,
          beat: bi,
          text: seg && bi >= 0 && seg.beats[bi] ? seg.beats[bi].text : "",
          hasNarration: !!ctl,
        };
      },
      // test / preview hooks: advance the clock without rAF (hidden panes)
      debug: {
        step: function (ms) {
          step(+ms || 16);
          return api.state();
        },
        plan: function () {
          return (S.plan || buildPlan()).map(function (s) {
            return { kind: s.kind, id: s.id || null, dur: +s.dur.toFixed(2), narrated: !!s.narrated, beats: s.beats.map(function (b) { return { text: (b.text || "").slice(0, 40), start: +(+b.start).toFixed(2), end: +(+b.end).toFixed(2) }; }) };
          });
        },
        stills: function (id) {
          var c = anim();
          return c && c.currentSection === id ? stillFrames(c).slice() : null;
        },
        inPreview: inPreview,
      },
    };
    window.IAS_READER = api;

    /* ── article language: controls made by other parts of the page (2D steps, progress bar…) ── */
    function translateDom() {
      if (!DATA.t) return;
      var attrs = ["aria-label", "title", "placeholder", "aria-roledescription"];
      var all = doc.querySelectorAll("[aria-label],[title],[placeholder],button,label,.ias-ba-lbl,.ias-ts label");
      for (var i = 0; i < all.length; i++) {
        var e = all[i];
        for (var a = 0; a < attrs.length; a++) {
          var v = e.getAttribute(attrs[a]);
          if (v && Object.prototype.hasOwnProperty.call(TR, v.trim())) e.setAttribute(attrs[a], TR[v.trim()]);
        }
        if (!e.childElementCount) {
          var t = (e.textContent || "").trim();
          if (t && Object.prototype.hasOwnProperty.call(TR, t)) e.textContent = TR[t];
        }
      }
    }
    var trTimer = 0;
    function watchTranslate() {
      if (!DATA.t || typeof MutationObserver !== "function") return;
      new MutationObserver(function () {
        clearTimeout(trTimer);
        trTimer = setTimeout(translateDom, 120);
      }).observe(doc.body, { childList: true, subtree: true });
    }

    /* ── phones: short text sections are not a screen tall (journalist panel A2: big blank gaps) ──
     * A plain text section asks for min-height N vh (100 by default). On a narrow screen a few lines
     * centred in a whole screen read as a broken page, so N <= 100 shrinks to its text there. */
    function fitShortSections() {
      var narrow = (window.innerWidth || root.clientWidth || 0) < 768;
      var list = doc.querySelectorAll("section.article-section");
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        if (!s.hasAttribute("data-ias-mh")) {
          var m = /min-height:\s*(\d+(?:\.\d+)?)vh/i.exec(s.getAttribute("style") || "");
          s.setAttribute("data-ias-mh", m ? m[1] : "");
        }
        var mh = parseFloat(s.getAttribute("data-ias-mh"));
        var cls = " " + s.className + " ";
        var plain = !/ ias-l-| hotspot-section | audio-section /.test(cls) && (cls.indexOf(" ias-tc ") < 0 || cls.indexOf(" ias-tc-m-none ") >= 0);
        s.classList.toggle("ias-fit", narrow && plain && mh > 0 && mh <= 100);
      }
    }
    var fitTimer = 0;
    window.addEventListener("resize", function () {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(fitShortSections, 100);
    });

    /* ── boot ── */
    function boot() {
      fitShortSections();
      live = doc.createElement("div");
      live.className = "ias-sr";
      live.setAttribute("aria-live", "polite");
      live.setAttribute("role", "status");
      doc.body.appendChild(live);
      buildSettings();
      buildControl();
      applyPrefs();
      translateDom();
      watchTranslate();
      if (!patchAnimator()) {
        var tries = 0;
        var iv = setInterval(function () {
          if (patchAnimator() || ++tries > 200) {
            clearInterval(iv);
            if (tries <= 200) refreshAnimator();
          }
        }, 150);
      } else refreshAnimator();
    }
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  /* ═════════════════════════ export CSS ═════════════════════════ */
  var CSS_TEXT = [
    ".ias-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    ".ias-listen{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1200;display:flex;align-items:center;gap:8px;font:14px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}",
    ".ias-listen-btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:11px 18px;background:#1b1a17;color:#fff;font:inherit;font-weight:600;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25)}",
    ".ias-listen-btn:hover{background:#000}",
    ".ias-listen-btn:focus-visible,.ias-rs-btn:focus-visible,.ias-rs-panel button:focus-visible,.ias-rs-panel input:focus-visible,.ias-rm-play:focus-visible{outline:3px solid #2e8c99;outline-offset:2px}",
    ".ias-listen-ico{display:inline-block;width:1.1em;text-align:center;font-size:.9em;letter-spacing:-2px}",
    ".ias-listen-status{background:rgba(27,26,23,.82);color:#fff;border-radius:999px;padding:5px 10px;font-size:12px}",
    ".ias-listen-status:empty{display:none}",
    ".ias-rs-btn{position:fixed;left:16px;bottom:16px;z-index:1200;width:44px;height:44px;border-radius:50%;border:1px solid rgba(0,0,0,.15);background:#fff;color:#1b1a17;font:600 16px/1 Georgia,serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.18)}",
    ".ias-rs-panel{position:fixed;left:16px;bottom:70px;z-index:1201;width:min(300px,calc(100vw - 32px));background:#fff;color:#1b1a17;border-radius:12px;padding:14px 16px;box-shadow:0 12px 40px rgba(0,0,0,.28);font:14px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}",
    ".ias-rs-panel[hidden]{display:none}",
    ".ias-rs-title{font-weight:700;margin-bottom:8px}",
    ".ias-rs-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid #eee;cursor:pointer}",
    ".ias-rs-row small{display:block;color:#777;font-size:11px}",
    ".ias-rs-row input{width:20px;height:20px;accent-color:#1b1a17;cursor:pointer}",
    ".ias-rs-seg{display:inline-flex;align-items:center;gap:6px}",
    ".ias-rs-seg button,.ias-rs-reset{border:1px solid #ccc;background:#fafafa;color:#1b1a17;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer}",
    ".ias-rs-seg output{min-width:3.2em;text-align:center;font-variant-numeric:tabular-nums}",
    ".ias-rs-reset{margin-top:8px;width:100%;font-size:12px}",
    /* reading / speaking highlights */
    ".text-overlay.ias-speaking{box-shadow:0 0 0 3px rgba(46,140,153,.85),0 10px 30px rgba(0,0,0,.25)}",
    ".ias-reading{background:rgba(201,154,46,.16);box-shadow:-10px 0 0 rgba(201,154,46,.16),10px 0 0 rgba(201,154,46,.16);border-radius:4px;transition:background .3s}",
    "::highlight(ias-word){background-color:rgba(46,140,153,.35);color:inherit}",
    /* high-contrast captions */
    "html.ias-hc .text-overlay{background:#000!important;color:#fff!important;box-shadow:0 0 0 2px #fff!important}",
    "html.ias-hc .text-overlay *{color:#fff!important;background:transparent!important}",
    "html.ias-hc ::highlight(ias-word){background-color:#ff0;color:#000}",
    /* reduced motion: no fades / transitions, posters instead of scrubbed video */
    "html.ias-rm *,html.ias-rm *::before,html.ias-rm *::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}",
    "html.ias-rm body>video{display:none!important}",
    ".ias-rm-video{display:none}",
    "html.ias-rm .video-spacer{height:auto!important;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:40px 16px}",
    "html.ias-rm .ias-rm-video{display:block;position:relative;margin:0;width:min(960px,100%)}",
    ".ias-rm-video video{width:100%;height:auto;display:block;border-radius:10px;background:#000}",
    ".ias-rm-video figcaption{margin-top:8px;font-size:.95em;color:#4a5568;text-align:center}",
    ".ias-rm-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:76px;height:76px;border-radius:50%;border:0;background:rgba(27,26,23,.85);color:#fff;font-size:28px;cursor:pointer}",
    ".ias-rm-play[hidden]{display:none}",
    "@media (max-width:480px){.ias-listen-lbl{display:none}.ias-listen-btn{padding:12px 14px}}",
    /* phones: keep Aa / Listen inside the safe area (env() reads 0 without viewport-fit=cover, hence the
       floors, matching the caption rules in the export) and lift bottom captions above them; phone
       landscape: Aa clears the notch side and left-docked captions start to the right of it */
    "@media (max-width:768px){html body .ias-rs-btn,html body .ias-listen{bottom:max(44px,calc(16px + env(safe-area-inset-bottom,0px)))}html body .ias-rs-panel{bottom:max(98px,calc(70px + env(safe-area-inset-bottom,0px)))}" +
      "html body:has(.ias-rs-btn,.ias-listen) .text-overlay.dock-bottom{bottom:max(96px,calc(68px + env(safe-area-inset-bottom,0px)))}}",
    "@media (max-height:500px) and (orientation:landscape){html body .ias-rs-btn,html body .ias-rs-panel{left:max(56px,calc(16px + env(safe-area-inset-left,0px)))}html body .ias-rs-btn,html body .ias-listen{bottom:max(28px,calc(12px + env(safe-area-inset-bottom,0px)))}" +
      "html body .ias-rs-panel{bottom:max(82px,calc(66px + env(safe-area-inset-bottom,0px)));max-height:calc(100dvh - 96px);overflow:auto}" +
      "html body:has(.ias-rs-btn) .text-overlay.dock-left{left:max(108px,calc(68px + env(safe-area-inset-left,0px)))}html body:has(.ias-rs-btn,.ias-listen) .text-overlay.dock-bottom{bottom:max(80px,calc(64px + env(safe-area-inset-bottom,0px)))}}",
    "@media print{.ias-listen,.ias-rs-btn,.ias-rs-panel{display:none!important}}",
    /* phones: short plain text sections fit their text (fitShortSections) */
    "@media (max-width:767px){section.article-section.ias-fit{min-height:0!important}section.article-section.ias-fit:not(.ias-tc){padding-top:56px!important;padding-bottom:56px!important}}",
  ].join("\n");

  /* ═════════════════════════ editor side ═════════════════════════ */
  function sections() {
    try {
      // eslint-disable-next-line no-undef
      return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : [];
    } catch (e) {
      return [];
    }
  }
  function audios() {
    try {
      // eslint-disable-next-line no-undef
      return typeof audiosList !== "undefined" && Array.isArray(audiosList) ? audiosList : [];
    } catch (e) {
      return [];
    }
  }

  // Narration per exported scene id (scene-0, scene-1, ... counts every 3D section,
  // same as the export's generateHTMLSections).
  function buildData() {
    var scenes = {};
    var n = 0;
    sections().forEach(function (s) {
      if (!s || s.type !== "3d") return;
      var id = "scene-" + n++;
      var nar = s.narration;
      if (!nar || typeof nar !== "object") return;
      var url = nar.audioUrl;
      if (!url && nar.audioId) {
        var a = audios().filter(function (x) {
          return x && x.id === nar.audioId;
        })[0];
        url = a && a.audioUrl;
      }
      if (!url) return;
      var out = { audioUrl: String(url), title: nar.title || "" };
      if (nar.text) out.text = String(nar.text).slice(0, 20000);
      if (nar.duration > 0) out.duration = +nar.duration;
      if (Array.isArray(nar.cues)) out.cues = nar.cues;
      if (Array.isArray(nar.words)) out.words = nar.words;
      scenes[id] = { narration: out };
    });
    var out = { v: 1, wpm: 230, speechWpm: 160, scenes: scenes };
    var lang = getLang();
    out.lang = lang;
    if (LANG_T[lang]) out.t = LANG_T[lang];
    return out;
  }

  function safeJson(o) {
    return JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }

  /* ═════════════════ Article language (journalist panel D2) ═════════════════
   * articleStructure.lang (saved with the project; missing = English). It sets <html lang> of the
   * preview and the export, translates the reader controls (this runtime, plus the 2D steps, notes
   * and progress bar through DATA.t) and the default texts the studio writes (byline date, "Before" /
   * "After", "Source:"). The journalist's own words are never translated. */
  var LANGS = [
    { code: "en", label: "English", locale: "en-US" },
    { code: "es", label: "Español (Spanish)", locale: "es" },
    { code: "fr", label: "Français (French)", locale: "fr" },
    { code: "pt", label: "Português (Portuguese)", locale: "pt-BR" },
  ];
  var LANG_T = {
    es: {
      "Listen and scroll": "Escuchar y desplazarse", "Listen & scroll": "Escuchar y desplazarse", "Pause": "Pausa", "Resume": "Continuar",
      "Loading audio…": "Cargando el audio…", "Paused: you scrolled": "En pausa: te desplazaste", "Silent preview": "Vista previa sin sonido",
      "Reading": "Leyendo", "Reading settings": "Opciones de lectura", "Reduce motion": "Reducir el movimiento", " (system setting)": " (ajuste del sistema)",
      "Text size": "Tamaño del texto", "Smaller text": "Texto más pequeño", "Larger text": "Texto más grande", "High-contrast captions": "Textos con alto contraste",
      "Reset to defaults": "Restablecer", "End of article.": "Fin del artículo.", "Play video": "Reproducir el video", "Reading progress": "Progreso de lectura",
      "Previous step": "Paso anterior", "Next step": "Paso siguiente", "Previous event": "Evento anterior", "Next event": "Evento siguiente",
      "Jump to an event": "Ir a un evento", "Note": "Nota", "Close note": "Cerrar la nota", "Close": "Cerrar", "Hotspots on this picture": "Puntos destacados de esta imagen",
      "Search this table": "Buscar en esta tabla", "Before": "Antes", "After": "Después", "Source: ": "Fuente: ", "By": "Por", "Photo": "Foto", "Your name": "Tu nombre",
      "Gallery": "Galería", "use the arrow keys or scroll sideways": "usa las flechas o desliza de lado", "Compare": "Comparar", "and": "y",
      "move to reveal more of either image": "mueve para ver más de una u otra imagen",
      "Get the data (CSV)": "Descargar los datos (CSV)", "Notes: ": "Notas: ", "The numbers": "Las cifras", "Map: ": "Mapa: ", "How we did this": "Cómo lo hicimos", "arrow keys move the divider": "las flechas mueven la división",
    },
    fr: {
      "Listen and scroll": "Écouter et défiler", "Listen & scroll": "Écouter et défiler", "Pause": "Pause", "Resume": "Reprendre",
      "Loading audio…": "Chargement de l’audio…", "Paused: you scrolled": "En pause : vous avez fait défiler", "Silent preview": "Aperçu sans son",
      "Reading": "Lecture", "Reading settings": "Réglages de lecture", "Reduce motion": "Réduire les animations", " (system setting)": " (réglage du système)",
      "Text size": "Taille du texte", "Smaller text": "Texte plus petit", "Larger text": "Texte plus grand", "High-contrast captions": "Légendes à fort contraste",
      "Reset to defaults": "Réinitialiser", "End of article.": "Fin de l’article.", "Play video": "Lire la vidéo", "Reading progress": "Progression de la lecture",
      "Previous step": "Étape précédente", "Next step": "Étape suivante", "Previous event": "Événement précédent", "Next event": "Événement suivant",
      "Jump to an event": "Aller à un événement", "Note": "Note", "Close note": "Fermer la note", "Close": "Fermer", "Hotspots on this picture": "Points d’intérêt de cette image",
      "Search this table": "Rechercher dans ce tableau", "Before": "Avant", "After": "Après", "Source: ": "Source : ", "By": "Par", "Photo": "Photo", "Your name": "Votre nom",
      "Gallery": "Galerie", "use the arrow keys or scroll sideways": "utilisez les flèches ou faites défiler sur le côté", "Compare": "Comparer", "and": "et",
      "move to reveal more of either image": "déplacez pour voir davantage l’une ou l’autre image",
      "Get the data (CSV)": "Télécharger les données (CSV)", "Notes: ": "Notes : ", "The numbers": "Les chiffres", "Map: ": "Carte : ", "How we did this": "Notre méthode", "arrow keys move the divider": "les flèches déplacent la séparation",
    },
    pt: {
      "Listen and scroll": "Ouvir e rolar", "Listen & scroll": "Ouvir e rolar", "Pause": "Pausar", "Resume": "Continuar",
      "Loading audio…": "Carregando o áudio…", "Paused: you scrolled": "Pausado: você rolou a página", "Silent preview": "Prévia sem som",
      "Reading": "Lendo", "Reading settings": "Opções de leitura", "Reduce motion": "Reduzir movimento", " (system setting)": " (ajuste do sistema)",
      "Text size": "Tamanho do texto", "Smaller text": "Texto menor", "Larger text": "Texto maior", "High-contrast captions": "Legendas de alto contraste",
      "Reset to defaults": "Restaurar padrões", "End of article.": "Fim do artigo.", "Play video": "Reproduzir o vídeo", "Reading progress": "Progresso da leitura",
      "Previous step": "Etapa anterior", "Next step": "Próxima etapa", "Previous event": "Evento anterior", "Next event": "Próximo evento",
      "Jump to an event": "Ir para um evento", "Note": "Nota", "Close note": "Fechar a nota", "Close": "Fechar", "Hotspots on this picture": "Pontos de destaque nesta imagem",
      "Search this table": "Pesquisar nesta tabela", "Before": "Antes", "After": "Depois", "Source: ": "Fonte: ", "By": "Por", "Photo": "Foto", "Your name": "Seu nome",
      "Gallery": "Galeria", "use the arrow keys or scroll sideways": "use as setas ou role para o lado", "Compare": "Comparar", "and": "e",
      "move to reveal more of either image": "mova para ver mais de uma ou outra imagem",
      "Get the data (CSV)": "Baixar os dados (CSV)", "Notes: ": "Notas: ", "The numbers": "Os números", "Map: ": "Mapa: ", "How we did this": "Como fizemos", "arrow keys move the divider": "as setas movem a divisória",
    },
  };
  // plug-in interactives (ias-2d-x-*.js, 2026-11-28): reader words
  Object.assign(LANG_T.es, {"Show me": "Muéstrame", "Draw here": "Dibuja aquí", "Your guess": "Tu respuesta", "Actual": "Real", "Your guess for": "Tu respuesta para", "not set yet": "aún sin marcar", "You did not draw a line. Here is the real one.": "No dibujaste una línea. Esta es la real.", "Line chart": "Gráfico de líneas", "Very close!": "¡Muy cerca!", "Your line": "Tu línea", "Real line": "Línea real", "Draw the rest of the line with your finger or mouse, then press “Show me”. Keyboard: arrow keys up and down set a point, left and right move between points.": "Dibuja el resto de la línea con el dedo o el ratón y pulsa “Muéstrame”. Teclado: las flechas arriba y abajo marcan un punto; izquierda y derecha pasan de un punto a otro.", "The answer": "La respuesta", "Reveal": "Ver la respuesta", "Spot on!": "¡Exacto!", "You were off by": "Te equivocaste por", "The real number is higher.": "La cifra real es mayor.", "The real number is lower.": "La cifra real es menor.", "Correct!": "¡Correcto!", "Not quite.": "No exactamente.", "The right answer:": "La respuesta correcta:", "Score": "Puntuación", "of": "de", "Try again": "Intentar de nuevo", "your answer": "tu respuesta", "right answer": "respuesta correcta", "Question": "Pregunta", "Perfect score!": "¡Puntuación perfecta!", "Search": "Buscar", "Show all": "Mostrar todo", "Show fewer": "Mostrar menos", "No match": "Sin resultados", "Showing": "Mostrando", "Sort by": "Ordenar por", "All places": "Todos los lugares", "Find your place": "Busca tu lugar", "e.g.": "p. ej.", "suggestions": "sugerencias", "Average": "Promedio", "above average": "por encima del promedio", "below average": "por debajo del promedio", "about average": "cerca del promedio", "Card": "Tarjeta", "card": "tarjeta", "cards": "tarjetas", "Last card": "Última tarjeta", "Use the arrow keys or the buttons to move between them.": "Usa las flechas o los botones para pasar de una a otra.", "Previous card": "Tarjeta anterior", "Next card": "Tarjeta siguiente", "Step": "Paso", "What the video shows, step by step": "Lo que muestra el video, paso a paso", "Notes": "Notas", "Result:": "Resultado:", "Document": "Documento", "Value": "Valor", "No cards yet.": "Aún no hay tarjetas."});
  Object.assign(LANG_T.fr, {"Show me": "Montrez-moi", "Draw here": "Dessinez ici", "Your guess": "Votre estimation", "Actual": "Réel", "Your guess for": "Votre estimation pour", "not set yet": "pas encore indiqué", "You did not draw a line. Here is the real one.": "Vous n’avez pas tracé de ligne. Voici la vraie.", "Line chart": "Graphique linéaire", "Very close!": "Très proche !", "Your line": "Votre ligne", "Real line": "Ligne réelle", "Draw the rest of the line with your finger or mouse, then press “Show me”. Keyboard: arrow keys up and down set a point, left and right move between points.": "Tracez la suite de la ligne avec le doigt ou la souris, puis appuyez sur « Montrez-moi ». Clavier : les flèches haut et bas placent un point, gauche et droite passent d’un point à l’autre.", "The answer": "La réponse", "Reveal": "Voir la réponse", "Spot on!": "En plein dans le mille !", "You were off by": "Vous étiez à", "The real number is higher.": "Le vrai chiffre est plus élevé.", "The real number is lower.": "Le vrai chiffre est plus bas.", "Correct!": "Bonne réponse !", "Not quite.": "Pas tout à fait.", "The right answer:": "La bonne réponse :", "Score": "Score", "of": "sur", "Try again": "Réessayer", "your answer": "votre réponse", "right answer": "bonne réponse", "Question": "Question", "Perfect score!": "Score parfait !", "Search": "Rechercher", "Show all": "Tout afficher", "Show fewer": "Afficher moins", "No match": "Aucun résultat", "Showing": "Affichage de", "Sort by": "Trier par", "All places": "Tous les lieux", "Find your place": "Trouvez votre commune", "e.g.": "p. ex.", "suggestions": "suggestions", "Average": "Moyenne", "above average": "au-dessus de la moyenne", "below average": "en dessous de la moyenne", "about average": "proche de la moyenne", "Card": "Carte", "card": "carte", "cards": "cartes", "Last card": "Dernière carte", "Use the arrow keys or the buttons to move between them.": "Utilisez les flèches ou les boutons pour passer de l’une à l’autre.", "Previous card": "Carte précédente", "Next card": "Carte suivante", "Step": "Étape", "What the video shows, step by step": "Ce que montre la vidéo, étape par étape", "Notes": "Notes", "Result:": "Résultat :", "Document": "Document", "Value": "Valeur", "No cards yet.": "Pas encore de cartes."});
  Object.assign(LANG_T.pt, {"Show me": "Mostre", "Draw here": "Desenhe aqui", "Your guess": "Seu palpite", "Actual": "Real", "Your guess for": "Seu palpite para", "not set yet": "ainda não marcado", "You did not draw a line. Here is the real one.": "Você não desenhou uma linha. Esta é a real.", "Line chart": "Gráfico de linhas", "Very close!": "Muito perto!", "Your line": "Sua linha", "Real line": "Linha real", "Draw the rest of the line with your finger or mouse, then press “Show me”. Keyboard: arrow keys up and down set a point, left and right move between points.": "Desenhe o resto da linha com o dedo ou o mouse e toque em “Mostre”. Teclado: as setas para cima e para baixo marcam um ponto; esquerda e direita passam de um ponto a outro.", "The answer": "A resposta", "Reveal": "Ver a resposta", "Spot on!": "Na mosca!", "You were off by": "Você errou por", "The real number is higher.": "O número real é maior.", "The real number is lower.": "O número real é menor.", "Correct!": "Correto!", "Not quite.": "Não exatamente.", "The right answer:": "A resposta certa:", "Score": "Pontuação", "of": "de", "Try again": "Tentar de novo", "your answer": "sua resposta", "right answer": "resposta certa", "Question": "Pergunta", "Perfect score!": "Pontuação perfeita!", "Search": "Pesquisar", "Show all": "Mostrar tudo", "Show fewer": "Mostrar menos", "No match": "Nenhum resultado", "Showing": "Mostrando", "Sort by": "Ordenar por", "All places": "Todos os lugares", "Find your place": "Encontre seu lugar", "e.g.": "ex.:", "suggestions": "sugestões", "Average": "Média", "above average": "acima da média", "below average": "abaixo da média", "about average": "perto da média", "Card": "Cartão", "card": "cartão", "cards": "cartões", "Last card": "Último cartão", "Use the arrow keys or the buttons to move between them.": "Use as setas ou os botões para passar de um a outro.", "Previous card": "Cartão anterior", "Next card": "Próximo cartão", "Step": "Etapa", "What the video shows, step by step": "O que o vídeo mostra, passo a passo", "Notes": "Notas", "Result:": "Resultado:", "Document": "Documento", "Value": "Valor", "No cards yet.": "Ainda não há cartões."});
  // plug-in interactives: Where do you fit?, Compare places
  Object.assign(LANG_T.es, {"You": "Tú", "Your number": "Tu cifra", "more than 99%": "más del 99 %", "less than 1%": "menos del 1 %", "Half are below {median}.": "La mitad está por debajo de {median}.", "Place": "Lugar", "Compare by": "Comparar por", "optional": "opcional", "{a} is {n} times {b}.": "{a} es {n} veces {b}.", "{a} is {n}% higher than {b}.": "{a} es un {n} % más que {b}.", "{a} and {b} are about the same.": "{a} y {b} son casi iguales.", "{a} is {n} more than {b}.": "{a} es {n} más que {b}.", "{a}; the average is {avg}.": "{a}; el promedio es {avg}."});
  Object.assign(LANG_T.fr, {"You": "Vous", "Your number": "Votre chiffre", "more than 99%": "plus de 99 %", "less than 1%": "moins de 1 %", "Half are below {median}.": "La moitié est en dessous de {median}.", "Place": "Lieu", "Compare by": "Comparer par", "optional": "facultatif", "{a} is {n} times {b}.": "{a} représente {n} fois {b}.", "{a} is {n}% higher than {b}.": "{a} est {n} % plus élevé que {b}.", "{a} and {b} are about the same.": "{a} et {b} sont à peu près égaux.", "{a} is {n} more than {b}.": "{a} dépasse {b} de {n}.", "{a}; the average is {avg}.": "{a} ; la moyenne est de {avg}."});
  Object.assign(LANG_T.pt, {"You": "Você", "Your number": "Seu número", "more than 99%": "mais de 99%", "less than 1%": "menos de 1%", "Half are below {median}.": "Metade está abaixo de {median}.", "Place": "Lugar", "Compare by": "Comparar por", "optional": "opcional", "{a} is {n} times {b}.": "{a} é {n} vezes {b}.", "{a} is {n}% higher than {b}.": "{a} é {n}% maior que {b}.", "{a} and {b} are about the same.": "{a} e {b} são quase iguais.", "{a} is {n} more than {b}.": "{a} é {n} a mais que {b}.", "{a}; the average is {avg}.": "{a}; a média é {avg}."});
  function langInfo(code) {
    for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === code) return LANGS[i];
    return LANGS[0];
  }
  function getLang() {
    var c = "";
    try {
      // eslint-disable-next-line no-undef
      c = typeof articleStructure !== "undefined" && articleStructure && articleStructure.lang;
    } catch (e) {}
    return langInfo(c || "en").code;
  }
  function langT(s) {
    var d = LANG_T[getLang()];
    return d && Object.prototype.hasOwnProperty.call(d, s) ? d[s] : s;
  }
  function langDate(d) {
    d = d || new Date();
    try {
      // English keeps "Nov 28, 2026"; other languages write the month out ("28 de noviembre de 2026",
      // "28 novembre 2026", "28 de novembro de 2026"): their short months ("28 nov 2026") read as a typo
      var L = getLang();
      return d.toLocaleDateString(langInfo(L).locale, { month: L === "en" ? "short" : "long", day: "numeric", year: "numeric" });
    } catch (e) {
      return d.toDateString();
    }
  }
  var langCtl = null;
  function setLang(code, opts) {
    code = langInfo(code).code;
    var A;
    try {
      // eslint-disable-next-line no-undef
      A = typeof articleStructure !== "undefined" ? articleStructure : null;
    } catch (e) { A = null; }
    if (!A) return false;
    if (getLang() === code) return true;
    if (code === "en") delete A.lang;
    else A.lang = code;
    try { if (!(opts && opts.quiet) && IAS.history && IAS.history.capture) IAS.history.capture("Article language: " + langInfo(code).label); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:article-lang", { detail: { lang: code } })); } catch (e) {}
    try { if (IAS.preview && IAS.preview.scheduleRefresh) IAS.preview.scheduleRefresh(); } catch (e) {}
    syncLangControl();
    return true;
  }
  function syncLangControl() {
    if (!langCtl) return;
    var sel = langCtl.querySelector("select");
    if (sel && sel.value !== getLang()) sel.value = getLang();
  }
  // "Article language: [English ▾]" row. The studio mounts it under the Title card;
  // other code may put it elsewhere: IAS.articleLang.control() returns the (single) element.
  function langControl() {
    if (langCtl) { syncLangControl(); return langCtl; }
    var box = document.createElement("div");
    box.className = "ias-lang-row";
    box.id = "ias-article-lang";
    var lab = document.createElement("label");
    lab.htmlFor = "ias-article-lang-select";
    lab.textContent = "Article language";
    var sel = document.createElement("select");
    sel.id = "ias-article-lang-select";
    LANGS.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l.code;
      o.textContent = l.label;
      sel.appendChild(o);
    });
    sel.value = getLang();
    sel.addEventListener("change", function () { setLang(sel.value); });
    var hint = document.createElement("p");
    hint.className = "ias-lang-hint";
    hint.id = "ias-article-lang-hint";
    hint.textContent = "For readers: the buttons in your article, the date and the screen-reader voice follow this. Your own words are not translated.";
    sel.setAttribute("aria-describedby", hint.id);
    box.appendChild(lab);
    box.appendChild(sel);
    box.appendChild(hint);
    langCtl = box;
    return box;
  }
  var LANG_CSS =
    ".ias-lang-row{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:4px 10px;margin:10px 0 4px;padding:10px 12px;border:1px solid var(--rule,#d9d1c3);border-radius:10px;background:var(--surface,#fbf8f2);color:var(--ink,#1b1a17)}" +
    ".ias-lang-row label{font:600 13px/1.3 var(--font-ui,system-ui,sans-serif)}" +
    ".ias-lang-row select{font:inherit;font-size:14px;min-height:34px;padding:4px 8px;border-radius:6px;border:1px solid var(--rule,#d9d1c3);background:var(--paper,#fff);color:inherit;min-width:0}" +
    ".ias-lang-hint{grid-column:1/-1;margin:2px 0 0;font-size:12.5px;line-height:1.4;color:var(--text-muted,#6b665c)}" +
    ".ias-lang-row[hidden]{display:none}" +
    "@media (pointer:coarse){.ias-lang-row select{min-height:44px}}";
  // Put the row under the Title card (Title step) and keep it there when panels re-render.
  function mountLangControl() {
    if (!document.getElementById("ias-lang-css")) {
      var st = document.createElement("style");
      st.id = "ias-lang-css";
      st.textContent = LANG_CSS;
      document.head.appendChild(st);
    }
    var tc = document.getElementById("ias-fa-tc");
    if (!tc || !tc.parentNode) return false;
    var c = langControl();
    if (c.parentNode !== tc.parentNode || c.previousElementSibling !== tc) tc.parentNode.insertBefore(c, tc.nextSibling);
    langVisibility();
    syncLangControl();
    return true;
  }
  // shown only where the Title card is (the Title step), not above the Write step's sections
  function langVisibility() {
    if (!langCtl || !langCtl.parentNode) return;
    var tc = document.getElementById("ias-fa-tc");
    var hide = !tc || tc.hidden || getComputedStyle(tc).display === "none";
    if (langCtl.hidden !== hide) langCtl.hidden = hide;
  }
  setInterval(function () { try { mountLangControl(); } catch (e) {} }, 1200);
  setInterval(function () { try { langVisibility(); } catch (e) {} }, 250);
  ["ias:project-loaded", "ias:history"].forEach(function (ev) {
    window.addEventListener(ev, function () { syncLangControl(); });
  });

  IAS.articleLang = {
    list: function () { return LANGS.map(function (l) { return { code: l.code, label: l.label }; }); },
    get: getLang,
    set: setLang,
    t: langT,
    dict: function (code) { return LANG_T[code || getLang()] || null; },
    locale: function () { return langInfo(getLang()).locale; },
    formatDate: langDate,
    // default byline the studio writes, e.g. "By [Your name] · Nov 28, 2026" / "Por [Tu nombre] · 28 de noviembre de 2026"
    byline: function (name, d) { return langT("By") + " " + (name || "[" + langT("Your name") + "]") + " · " + langDate(d); },
    control: langControl,
    mount: mountLangControl,
  };

  /* ── searchable tables: <table data-ias-search="1"> gets a search box at reading time ──
   * The box is made by this small script, never stored in the article HTML (the sanitizer keeps no
   * <input>). Without JavaScript the table is simply shown in full. Optional: data-ias-search-label="Find a race"
   * (the box's visible label). Rows of the first <tbody> are filtered; a polite status line counts the matches. */
  function iasTableSearch() {
    function norm(s) { s = String(s || "").toLowerCase(); try { s = s.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {} return s.replace(/\s+/g, " "); }
    function setup() {
      var tables = document.querySelectorAll('table[data-ias-search="1"]');
      for (var k = 0; k < tables.length; k++) (function (t, k) {
        if (t.getAttribute("data-ias-search-ready")) return;
        var body = t.tBodies && t.tBodies[0];
        if (!body || !t.parentNode) return;
        t.setAttribute("data-ias-search-ready", "1");
        var id = "ias-ts-" + k;
        if (!t.id) t.id = id + "-table";
        var wrap = document.createElement("div");
        wrap.className = "ias-ts";
        var lab = document.createElement("label");
        lab.htmlFor = id;
        lab.textContent = t.getAttribute("data-ias-search-label") || "Search this table";
        var inp = document.createElement("input");
        inp.type = "search";
        inp.id = id;
        inp.autocomplete = "off";
        inp.spellcheck = false;
        inp.setAttribute("aria-controls", t.id);
        var st = document.createElement("p");
        st.className = "ias-ts-status";
        st.setAttribute("role", "status");
        st.setAttribute("aria-live", "polite");
        wrap.appendChild(lab);
        wrap.appendChild(inp);
        wrap.appendChild(st);
        t.parentNode.insertBefore(wrap, t);
        var timer = 0;
        inp.addEventListener("input", function () {
          clearTimeout(timer);
          timer = setTimeout(function () {
            var q = norm(inp.value).trim(), rows = body.rows, n = 0;
            for (var r = 0; r < rows.length; r++) {
              var hit = !q || norm(rows[r].textContent).indexOf(q) >= 0;
              rows[r].hidden = !hit;
              if (hit) n++;
            }
            st.textContent = q ? (n ? n + " of " + rows.length + " rows match “" + inp.value.trim() + "”." : "No rows match “" + inp.value.trim() + "”.") : "";
          }, 120);
        });
      })(tables[k], k);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
    else setup();
  }
  var TABLE_SEARCH_CSS =
    ".ias-ts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:10px 0 6px}" +
    ".ias-ts label{font:600 13px/1.3 system-ui,sans-serif}" +
    ".ias-ts input{flex:1 1 200px;min-width:0;max-width:360px;min-height:40px;padding:6px 10px;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:16px}" +
    ".ias-ts input:focus-visible{outline:2px solid #2e8c99;outline-offset:2px}" +
    ".ias-ts-status{flex-basis:100%;margin:0;font-size:13px;opacity:.8;min-height:1em}";
  function injectTableSearch(html) {
    if (html.indexOf('data-ias-search="1"') < 0 || html.indexOf('id="ias-table-search"') >= 0) return html;
    var bodyEnd = html.lastIndexOf("</body>"), headEnd = html.indexOf("</head>");
    if (bodyEnd < 0 || headEnd < 0 || headEnd > bodyEnd) return html;
    var script = '<script id="ias-table-search">(' + iasTableSearch.toString().replace(/<\/script/gi, "<\\/script") + ")();</script>\n";
    html = html.slice(0, bodyEnd) + script + html.slice(bodyEnd);
    return html.slice(0, headEnd) + '<style id="ias-table-search-css">' + TABLE_SEARCH_CSS + "</style>\n" + html.slice(headEnd);
  }

  // <html lang="…"> follows the article language (export and preview)
  function setHtmlLang(html) {
    var code = getLang();
    return html.replace(/<html\b([^>]*)>/i, function (m, at) {
      if (/\slang\s*=/i.test(at)) return "<html" + at.replace(/(\slang\s*=\s*)(["'])[^"']*\2/i, '$1"' + code + '"') + ">";
      return '<html lang="' + code + '"' + at + ">";
    });
  }

  function inject(html, opts) {
    html = String(html == null ? "" : html);
    html = injectTableSearch(html);
    if (/class="(article-section|scene-spacer|video-spacer)/.test(html)) html = setHtmlLang(html);
    if (html.indexOf('id="ias-reader-runtime"') >= 0) return html; // already there
    if (!/class="(article-section|scene-spacer|video-spacer)/.test(html)) return html; // not an article
    var bodyEnd = html.lastIndexOf("</body>");
    var headEnd = html.indexOf("</head>");
    if (bodyEnd < 0 || headEnd < 0 || headEnd > bodyEnd) return html;
    var data;
    try {
      data = (opts && opts.data) || buildData();
    } catch (e) {
      data = { v: 1, scenes: {} };
    }
    var style = '<style id="ias-reader-css">\n' + CSS_TEXT + "\n</style>\n";
    var src = "(" + iasReaderRuntime.toString() + ")(" + safeJson(data) + ");";
    src = src.replace(/<\/script/gi, "<\\/script");
    var script = '<script id="ias-reader-runtime">\n' + src + "\n</script>\n";
    html = html.slice(0, bodyEnd) + script + html.slice(bodyEnd);
    return html.slice(0, headEnd) + style + html.slice(headEnd);
  }

  /* ── 3D section modal: Narration picker ── */
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function stripHtml(h) {
    var d = document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(h || "");
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  function slidesForRecording(rec) {
    try {
      var e = document.querySelector("[scroll-animator]");
      var sc = e && e.components && e.components["scroll-animator"];
      if (sc && sc.currentRecordingIndex === rec && typeof sc.autoSaveCurrentSlides === "function") sc.autoSaveCurrentSlides();
      var list = (sc && sc.recordingTextSlides && sc.recordingTextSlides[rec]) || [];
      return list
        .filter(function (s) {
          return s && s.frameNumber > 0 && s.durationFrames > 0;
        })
        .sort(function (a, b) {
          return a.frameNumber - b.frameNumber;
        });
    } catch (e) {
      return [];
    }
  }

  var ui = null;
  function mountNarrationUI() {
    var modal = document.getElementById("3d-section-modal");
    if (!modal || ui) return;
    var anchor = document.getElementById("3d-section-text-slides");
    var box = el("div", { class: "ias-narr", style: "margin:12px 0" });
    var lbl = el("label", { for: "ias-narration-select" }, "Narration (optional)");
    var sel = el("select", { id: "ias-narration-select" });
    var row = el("div", { style: "display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap" });
    var gen = el("button", { type: "button", class: "ias-narr-gen" }, "Generate from camera stop text"); // styled in ias-studio.css
    var hint = el(
      "p",
      { style: "font-size:12px;color:#718096;margin:6px 0 0" },
      "One audio file read over this section. Readers get a “Listen & scroll” button; each camera stop gets a share of the audio by its word count.",
    );
    row.appendChild(gen);
    box.appendChild(lbl);
    box.appendChild(sel);
    box.appendChild(row);
    box.appendChild(hint);
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else {
      var btns = modal.querySelector(".modal-buttons");
      (btns ? btns.parentNode : modal).insertBefore(box, btns || null);
    }
    ui = { modal: modal, sel: sel, gen: gen, hint: hint };

    function fill(current) {
      sel.innerHTML = "";
      sel.appendChild(el("option", { value: "" }, "None"));
      var found = false;
      audios().forEach(function (a) {
        if (!a || !a.audioUrl) return;
        var o = el("option", { value: a.id }, a.title || a.id);
        if (current && (current.audioId === a.id || (!current.audioId && current.audioUrl === a.audioUrl))) {
          o.selected = true;
          found = true;
        }
        sel.appendChild(o);
      });
      if (current && current.audioUrl && !found) {
        // the audio file was deleted from the list but the section keeps its copy
        var keep = el("option", { value: "__keep" }, (current.title || "Current narration") + " (kept)");
        keep.selected = true;
        sel.appendChild(keep);
      }
    }
    function currentSection() {
      try {
        // eslint-disable-next-line no-undef
        var i = articleStructure.currentEditIndex;
        return i >= 0 ? sections()[i] : null;
      } catch (e) {
        return null;
      }
    }
    new MutationObserver(function () {
      if (modal.classList.contains("active") && !modal.__iasNarrOpen) {
        modal.__iasNarrOpen = true;
        var s = currentSection();
        fill(s && s.type === "3d" ? s.narration : null);
      } else if (!modal.classList.contains("active")) modal.__iasNarrOpen = false;
    }).observe(modal, { attributes: true, attributeFilter: ["class"] });

    // Saving is handled by save3DSection (index.html), which asks
    // narrationChoice(prev) and stores the result on the section object, so
    // every path that rebuilds a 3D section keeps (or sets) its narration.
    ui.fill = fill;

    // Generate narration audio from the selected path's slide text (Kokoro TTS
    // endpoint used by the Audio panel). Never plays anything.
    gen.addEventListener("click", function () {
      var recSel = document.getElementById("3d-section-recording");
      var rec = recSel ? parseInt(recSel.value, 10) : NaN;
      if (!(rec >= 0)) return note("Choose a camera path first.", "warning");
      var text = slidesForRecording(rec)
        .map(function (s) {
          return stripHtml(s.text);
        })
        .filter(Boolean)
        .join(" ");
      if (!text) return note("This camera path has no camera stops to read.", "warning");
      var voiceSel = document.getElementById("audio-voice-select");
      var dtypeSel = document.getElementById("audio-dtype-select");
      var voice = (voiceSel && voiceSel.value) || "af_heart";
      var dtype = (dtypeSel && dtypeSel.value) || "q8";
      gen.disabled = true;
      gen.textContent = "Generating…";
      var prog = IAS.progress && IAS.progress.start ? IAS.progress.start({ id: "ias-narration", label: "Generating narration", cancellable: false }) : null;
      fetch("/api/generate-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text, voice: voice, dtype: dtype, device: "cpu" }),
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (res) {
          if (!res || !res.success || !res.audioUrl) throw new Error((res && res.error) || "no audio returned");
          var nameEl = document.getElementById("3d-section-name");
          var a = {
            id: "audio-" + Date.now(),
            title: "Narration: " + ((nameEl && nameEl.value) || "3D section"),
            text: text,
            audioUrl: res.audioUrl,
            voice: voice,
            dtype: dtype,
          };
          audios().push(a);
          try {
            // eslint-disable-next-line no-undef
            if (typeof updateAudioFilesList === "function") updateAudioFilesList();
          } catch (e) {}
          fill({ audioId: a.id });
          if (prog) prog.done();
          note("Narration generated. Save the section to use it.", "success");
        })
        .catch(function (err) {
          if (prog) prog.fail(String((err && err.message) || err));
          note("Could not generate narration: " + ((err && err.message) || err), "error");
        })
        .then(function () {
          gen.disabled = false;
          gen.textContent = "Generate from camera stop text";
        });
    });
  }
  // The picker's current choice for a 3D section being saved.
  // undefined = no picker (leave the section as it is), null = no narration.
  function narrationChoice(prev) {
    if (!ui || !ui.sel) return undefined;
    var v = ui.sel.value;
    var choice = null;
    var pn = prev && prev.narration;
    if (v === "__keep" && pn) choice = pn;
    else if (v) {
      var a = audios().filter(function (x) {
        return x && x.id === v;
      })[0];
      if (a) {
        choice = { audioId: a.id, audioUrl: a.audioUrl, title: a.title || "", text: a.text || "" };
        if (pn && pn.audioId === a.id) {
          ["cues", "words", "duration"].forEach(function (k) {
            if (pn[k] != null) choice[k] = pn[k];
          });
        }
      } else if (pn) choice = pn; // option vanished meanwhile: keep what was there
    }
    setTimeout(function () {
      try {
        IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh();
      } catch (err) {}
    }, 0);
    return choice ? JSON.parse(JSON.stringify(choice)) : null;
  }
  // Fill the picker for the section the modal is opened for (sync, so code
  // that opens + saves the modal in one go never sees a stale choice).
  function fillNarration(current) {
    if (!ui || typeof ui.fill !== "function") return;
    ui.fill(current || null);
    ui.modal.__iasNarrOpen = true;
  }
  // Narration audio files an export plays (for the "files used" note).
  function narrationFiles() {
    var out = [];
    try {
      var sc = buildData().scenes || {};
      Object.keys(sc).forEach(function (k) {
        var u = sc[k] && sc[k].narration && sc[k].narration.audioUrl;
        if (u && out.indexOf(u) < 0) out.push(String(u));
      });
    } catch (e) {}
    return out;
  }

  function note(msg, kind) {
    try {
      // eslint-disable-next-line no-undef
      if (typeof showNotification === "function") return showNotification(msg, kind || "info");
    } catch (e) {}
    if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
  }

  window.IAS_READER_FEATURES = {
    inject: inject,
    tableSearch: iasTableSearch, // runtime of searchable tables (data-ias-search="1")
    buildData: buildData,
    narrationChoice: narrationChoice,
    fillNarration: fillNarration,
    narrationFiles: narrationFiles,
    runtime: iasReaderRuntime,
    css: CSS_TEXT,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountNarrationUI);
  else mountNarrationUI();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-animate.js ===== */
try {
/* Interactive Article Studio - scroll-triggered animation presets
 * (plain JS + CSS, no libraries, no build step).
 *
 * EXPORT SIDE (runs in the exported article and in the reader preview)
 *   IAS_ANIMATE.inject(html)   called from IAS.uploads.finalize (after the
 *       reader features): adds <style id="ias-anim-css"> + a tiny boot script
 *       to <head> and the runtime <script id="ias-anim-runtime"> before </body>.
 *       Idempotent; a no-op for pages without article sections or anything
 *       to animate.
 *   In the exported page, window.IAS_ANIMATE is the runtime API:
 *       { runtime:true, ready, style, isReduced(), revealAll(), replay(),
 *         refresh(), state(), debug:{ items(), scroll() } }
 *
 *   Progressive enhancement: content is visible without JS. The head boot
 *   script adds html.ias-anim-js (enhanced layouts) and html.ias-anim-on
 *   (motion: hide-then-reveal) and removes both again after 4 s if the
 *   runtime never booted. Reduced motion (prefers-reduced-motion, or the
 *   reader's "Reduce motion" setting = html.ias-rm / IAS_READER.isReduced())
 *   = no ias-anim-on = every element in its final state at once.
 *   Only transform / opacity / clip-path are animated (no layout shift);
 *   parallax uses CSS scroll-driven animations (animation-timeline: view())
 *   where supported, a passive scroll handler otherwise.
 *   Brand: --ias-brand-font-head (ias-brand.js), --ias-brand-accent; highlights use
 *   --ias-brand-highlight if set, else a translucent mix of the brand accent, else yellow.
 *
 * DATA MODEL (articleStructure.sections[i], Article Builder)
 *   section.anim = { preset, intensity, direction, stagger }
 *       preset    "" (= follow the motion style) | "none" | a preset id below
 *       intensity "subtle" | "normal" | "dramatic"
 *       direction "left" | "right" | "up" | "down" | "center" (where relevant)
 *       stagger   ms between elements revealed together (optional)
 *   section.motionStyle = one of STYLE_ORDER: "calm" | "newspaper" | "longread" | "magazine" |
 *       "bold" | "documentary" | "cinematic" | "datadesk" | "explainer" | "broadcast" | "swiss" |
 *       "playful" | "none"  (article-wide; stored on every section so it survives save / load /
 *       undo / collaboration, which all carry sections only)
 *   section.motionSpeed = "slower" | "faster", section.motionIntensity = "subtle" | "strong"
 *       (article-wide like motionStyle; absent = "normal")
 *   section.anim.style = a style id: this section uses that whole style instead of the article's
 *       ("Use article style" = absent)
 *   Text sections (type "article") may have a layout variant:
 *   section.layout = "quote" | "stats" | "gallery-strip" | "before-after" |
 *                    "sticky-split" | "chapter"   with section.data (see LAYOUTS).
 *   Per-element overrides inside rich text:
 *       <p data-anim="typewriter" data-anim-intensity="dramatic" data-anim-dir="left" data-anim-delay="200">
 *       <img data-anim="slow-zoom">  (or a <p data-anim> holding only the image)
 *       <mark> / <span data-highlight>   highlight-sweep
 *       <span class="ias-count" data-count="1200" data-prefix="$" data-suffix="+" data-decimals="0">$1,200+</span>
 *       data-anim="none" switches an element off.
 *
 * EDITOR SIDE (this file, loaded by index.html)
 *   IAS_ANIMATE.renderArticleSection(section, index) export HTML for a text
 *       section (null = no layout / no anim: the export's own markup is used)
 *   IAS_ANIMATE.attrs(section)        extra attributes for hotspot / video sections
 *   IAS_ANIMATE.fillModal(kind, sec) / readModal(kind, sec)   modal hooks
 *   IAS_ANIMATE.setMotionStyle(name) / getMotionStyle()
 *   IAS_ANIMATE.setMotionOptions({speed, intensity}) / getMotionOptions()
 *   IAS_ANIMATE.mountStylePanel() / openStylePanel()   the style cards in Publish › Brand
 *   IAS_ANIMATE.applySectionOpts(section, opts) / sectionOpts(layout, o)  template API
 *   IAS_ANIMATE.pacingExtra(section)  {words, sec} for ias-pacing.js
 *   IAS_ANIMATE.previewAnimations()   opens the reader preview and scrolls it through
 *   IAS_ANIMATE.PRESETS / STYLES / LAYOUTS
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});

  /* ═════════════════════════ shared definitions ═════════════════════════ */
  // targets: element types a preset can apply to when set on a whole section.
  var PRESETS = {
    "fade-up": { label: "Fade up", targets: ["text", "heading", "image", "hotspot", "quote", "chapter"], dirs: ["up", "down"] },
    "fade-in": { label: "Fade in (no movement)", targets: ["text", "heading", "image", "hotspot", "quote", "chapter"], dirs: null },
    "slide-in": { label: "Slide in", targets: ["text", "heading", "image", "hotspot"], dirs: ["left", "right"] },
    "line-by-line": { label: "Line by line (headings, short lines)", targets: ["text", "heading"], dirs: null },
    "word-by-word": { label: "Word by word (headings, short lines)", targets: ["text", "heading"], dirs: null },
    typewriter: { label: "Typewriter (headings, short lines)", targets: ["text", "heading"], dirs: null },
    "highlight-sweep": { label: "Highlight sweep", targets: ["highlight"], dirs: ["right", "left"] },
    "slow-zoom": { label: "Slow zoom", targets: ["image"], dirs: ["center", "left", "right", "up", "down"] },
    parallax: { label: "Parallax", targets: ["image"], dirs: ["up", "down"] },
    "reveal-wipe": { label: "Reveal wipe", targets: ["image", "hotspot", "chapter", "heading", "quote"], dirs: ["right", "left", "up", "down"] },
    "pinned-image": { label: "Pinned image", targets: ["image"], dirs: null },
    "before-after": { label: "Before / after", targets: ["ba"], dirs: null },
    "count-up": { label: "Count up", targets: ["number"], dirs: null },
    "progress-ring": { label: "Progress ring", targets: ["number"], dirs: null },
    "bar-grow": { label: "Bar grow", targets: ["number"], dirs: null },
    "sticky-split": { label: "Picture stays, text scrolls", targets: ["split"], dirs: null },
    "horizontal-strip": { label: "Photos slide sideways", targets: ["strip"], dirs: null },
    "color-shift": { label: "Colour shift", targets: ["section"], dirs: null },
    "chapter-card": { label: "Chapter card", targets: ["chapter"], dirs: null },
    "pull-quote": { label: "Pull quote", targets: ["quote"], dirs: null },
    // used by the article-wide styles only (not offered per section): title card, section change, 3D caption cards
    "title-rise": { label: "Title: lines rise in turn", targets: ["title"], dirs: null, internal: true },
    "title-letterbox": { label: "Title: letterbox opens, slow fade", targets: ["title"], dirs: null, internal: true },
    "title-wipe": { label: "Title: headline wipe, lower-third labels", targets: ["title"], dirs: null, internal: true },
    "title-lines": { label: "Title: crisp masked lines", targets: ["title"], dirs: null, internal: true },
    "sec-fade": { label: "Section: fade between sections", targets: ["section"], dirs: null, internal: true },
    "sec-dissolve": { label: "Section: long dissolve", targets: ["section"], dirs: null, internal: true },
    "cap-fade": { label: "3D captions: fade only", targets: ["caption"], dirs: null, internal: true },
    "cap-rise": { label: "3D captions: settle upwards", targets: ["caption"], dirs: null, internal: true },
    "cap-slide": { label: "3D captions: slide from the side", targets: ["caption"], dirs: null, internal: true },
    "cap-scale": { label: "3D captions: gentle zoom", targets: ["caption"], dirs: null, internal: true },
    "cap-wipe": { label: "3D captions: wipe", targets: ["caption"], dirs: null, internal: true },
  };
  var INTENSITIES = ["subtle", "normal", "dramatic"];
  var DIR_LABEL = { up: "Up", down: "Down", left: "From left", right: "From right", center: "Centre" };

  // Article-wide motion styles: element type -> [preset, intensity, direction]
  // A style is a coherent set for every kind of element: text, pictures, numbers, notes (hotspots),
  // the change between sections, the title card and the 3D caption cards. No entry = no motion.
  //   use   one line for the style picker (when to use it)
  //   pop   how hotspot markers / notes appear: bounce | soft | snap | step | none
  //   once  only the first visit animates (a returning reader sees the page settled)
  // The five original styles (none, calm, bold, documentary, playful) keep their element maps.
  var STYLES = {
    calm: {
      label: "Calm editorial",
      use: "Most stories. Gentle fades that let the writing lead.",
      hint: "Gentle fades, quiet counters. Lets the writing lead.",
      stagger: 70, pop: "soft",
      map: {
        heading: ["fade-up", "subtle"], text: ["fade-up", "subtle"], image: ["fade-up", "subtle"], hotspot: ["fade-up", "subtle"],
        number: ["count-up", "subtle"], highlight: ["highlight-sweep", "subtle"], quote: ["pull-quote", "subtle"],
        chapter: ["chapter-card", "subtle"], strip: ["horizontal-strip", "subtle"], split: ["sticky-split", "subtle"], ba: ["before-after", "subtle"],
        title: ["title-rise", "subtle"], caption: ["cap-rise", "subtle"],
      },
    },
    newspaper: {
      label: "Newspaper",
      use: "Daily news. A small fade-up on headings, no bounce, nothing slides.",
      hint: "Quiet fade-ups on headings, plain fades on text and pictures, no bounce.",
      stagger: 50, pop: "soft",
      map: {
        heading: ["fade-up", "subtle"], text: ["fade-in", "subtle"], image: ["fade-in", "subtle"], hotspot: ["fade-in", "subtle"],
        number: ["count-up", "subtle"], highlight: ["highlight-sweep", "subtle"], quote: ["fade-up", "subtle"],
        chapter: ["fade-up", "subtle"], strip: ["horizontal-strip", "subtle"], split: ["sticky-split", "subtle"], ba: ["before-after", "subtle"],
        title: ["title-rise", "subtle"], caption: ["cap-fade", "subtle"],
      },
    },
    longread: {
      label: "Gentle for long reads",
      use: "Long reads. Very little moves, and only on the reader's first visit.",
      hint: "Headings and pictures fade in once; body text and numbers stay still. Returning readers see the page settled.",
      stagger: 40, pop: "none", once: true,
      map: {
        heading: ["fade-in", "subtle"], image: ["fade-in", "subtle"], hotspot: ["fade-in", "subtle"],
        highlight: ["highlight-sweep", "subtle"], quote: ["fade-in", "subtle"], chapter: ["fade-in", "subtle"],
        strip: ["horizontal-strip", "subtle"], split: ["sticky-split", "subtle"], ba: ["none"],
        title: ["title-rise", "subtle"], caption: ["cap-fade", "subtle"],
      },
    },
    magazine: {
      label: "Magazine",
      use: "Features. Larger, slower reveals; pictures drift as you scroll.",
      hint: "Big heading reveals, slow parallax on pictures, generous pacing.",
      stagger: 110, pop: "soft",
      map: {
        heading: ["fade-up", "dramatic"], text: ["fade-up", "normal"], image: ["parallax", "subtle", "up"], hotspot: ["fade-up", "normal"],
        number: ["count-up", "normal"], highlight: ["highlight-sweep", "normal"], quote: ["pull-quote", "dramatic"],
        chapter: ["chapter-card", "dramatic"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "normal"],
        title: ["title-rise", "dramatic"], section: ["sec-fade", "subtle"], caption: ["cap-rise", "normal"],
      },
    },
    bold: {
      label: "Bold feature",
      use: "Big features and launches. Headlines slide in, pictures wipe open.",
      hint: "Big headline entrances, wiping images, punchy numbers.",
      stagger: 90, pop: "bounce",
      map: {
        heading: ["slide-in", "dramatic", "left"], text: ["fade-up", "normal"], image: ["reveal-wipe", "dramatic", "right"], hotspot: ["reveal-wipe", "normal", "up"],
        number: ["count-up", "dramatic"], highlight: ["highlight-sweep", "dramatic"], quote: ["pull-quote", "dramatic"],
        chapter: ["chapter-card", "dramatic"], strip: ["horizontal-strip", "dramatic"], split: ["sticky-split", "normal"], ba: ["before-after", "dramatic"],
        title: ["title-rise", "dramatic"], caption: ["cap-slide", "normal"],
      },
    },
    documentary: {
      label: "Documentary",
      use: "Photo-led stories. Slow Ken Burns pictures, quiet text.",
      hint: "Slow Ken Burns images, quiet text fades. Lets the pictures lead.",
      stagger: 110, pop: "soft",
      map: {
        heading: ["fade-up", "normal"], text: ["fade-up", "subtle"], image: ["slow-zoom", "normal", "center"], hotspot: ["fade-up", "normal"],
        number: ["count-up", "normal"], highlight: ["highlight-sweep", "normal"], quote: ["pull-quote", "normal"],
        chapter: ["chapter-card", "normal"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "normal"],
        title: ["title-rise", "normal"], caption: ["cap-rise", "subtle"],
      },
    },
    cinematic: {
      label: "Cinematic",
      use: "Visual stories and 3D. Slow fades, a letterbox title, long dissolves.",
      hint: "Letterboxed title picture that opens, slow fades, long dissolves between sections.",
      stagger: 160, pop: "soft",
      map: {
        heading: ["fade-in", "dramatic"], text: ["fade-in", "normal"], image: ["slow-zoom", "subtle", "center"], hotspot: ["fade-in", "normal"],
        number: ["count-up", "normal"], highlight: ["highlight-sweep", "subtle"], quote: ["pull-quote", "normal"],
        chapter: ["chapter-card", "normal"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "subtle"],
        title: ["title-letterbox", "normal"], section: ["sec-dissolve", "normal"], caption: ["cap-scale", "subtle"],
      },
    },
    datadesk: {
      label: "Data desk",
      use: "Numbers stories. Charts grow and numbers count; text stays still.",
      hint: "Count-ups, growing bars and rings, sweeping highlights on key figures. Headings and text do not move.",
      stagger: 60, pop: "soft",
      map: {
        image: ["fade-in", "subtle"], hotspot: ["fade-in", "subtle"],
        number: ["count-up", "normal"], highlight: ["highlight-sweep", "normal"], quote: ["fade-in", "subtle"], chapter: ["fade-in", "subtle"],
        strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "normal"],
        title: ["title-rise", "subtle"], caption: ["cap-fade", "subtle"],
      },
    },
    explainer: {
      label: "Explainer",
      use: "How-it-works pieces. One idea at a time: highlights, then notes.",
      hint: "Headings line by line, highlights sweep in turn, notes on pictures pop in one by one.",
      stagger: 140, pop: "step",
      map: {
        heading: ["line-by-line", "normal"], text: ["fade-up", "normal"], image: ["reveal-wipe", "normal", "up"], hotspot: ["fade-up", "normal"],
        number: ["count-up", "normal"], highlight: ["highlight-sweep", "dramatic"], quote: ["pull-quote", "normal"],
        chapter: ["chapter-card", "normal"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "dramatic"],
        title: ["title-rise", "normal"], caption: ["cap-rise", "normal"],
      },
    },
    broadcast: {
      label: "Broadcast",
      use: "Breaking news and video. Crisp wipes, labels like TV lower thirds.",
      hint: "Headings and pictures wipe in, title labels slide in like lower thirds, quick counters.",
      stagger: 70, pop: "snap",
      map: {
        heading: ["reveal-wipe", "normal", "right"], text: ["fade-in", "subtle"], image: ["reveal-wipe", "normal", "right"], hotspot: ["reveal-wipe", "normal", "right"],
        number: ["count-up", "dramatic"], highlight: ["highlight-sweep", "normal"], quote: ["reveal-wipe", "normal", "right"],
        chapter: ["reveal-wipe", "dramatic", "right"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "normal"],
        title: ["title-wipe", "normal"], caption: ["cap-wipe", "normal"],
      },
    },
    swiss: {
      label: "Swiss / minimal",
      use: "Design-led pieces. Short, crisp slides along straight lines.",
      hint: "Headings slide a short way, pictures open from the bottom edge, nothing floats or bounces.",
      stagger: 60, pop: "snap",
      map: {
        heading: ["slide-in", "subtle", "left"], text: ["fade-in", "subtle"], image: ["reveal-wipe", "subtle", "up"], hotspot: ["fade-in", "subtle"],
        number: ["count-up", "subtle"], highlight: ["highlight-sweep", "subtle"], quote: ["fade-up", "subtle"],
        chapter: ["reveal-wipe", "subtle", "up"], strip: ["horizontal-strip", "subtle"], split: ["sticky-split", "subtle"], ba: ["before-after", "subtle"],
        title: ["title-lines", "normal"], caption: ["cap-slide", "subtle"],
      },
    },
    playful: {
      label: "Playful explainer",
      use: "Light, upbeat stories. Word-by-word headings, bouncier reveals. Use sparingly.",
      hint: "Word-by-word headings (short ones), bouncy reveals, sweeping highlights.",
      stagger: 80, pop: "bounce",
      map: {
        heading: ["word-by-word", "normal"], text: ["fade-up", "normal"], image: ["reveal-wipe", "normal", "up"], hotspot: ["slide-in", "normal", "right"],
        number: ["count-up", "dramatic"], highlight: ["highlight-sweep", "dramatic"], quote: ["pull-quote", "dramatic"],
        chapter: ["chapter-card", "dramatic"], strip: ["horizontal-strip", "normal"], split: ["sticky-split", "normal"], ba: ["before-after", "dramatic"],
        title: ["title-rise", "dramatic"], caption: ["cap-scale", "normal"],
      },
    },
    none: { label: "None", use: "No automatic motion. Animations set on a section still play.", hint: "No automatic animation (presets set on a section or element still play).", stagger: 80, pop: "none", map: {} },
  };
  var STYLE_ORDER = ["calm", "newspaper", "longread", "magazine", "bold", "documentary", "cinematic", "datadesk", "explainer", "broadcast", "swiss", "playful", "none"];
  // Article-wide speed and intensity (stored on every section like motionStyle; "normal" = not stored)
  var SPEEDS = { slower: { label: "Slower", k: 1.45 }, normal: { label: "Normal", k: 1 }, faster: { label: "Faster", k: 0.7 } };
  var ART_INTENSITIES = { subtle: { label: "Subtle" }, normal: { label: "Normal" }, strong: { label: "Strong" } };

  // Reveal speeds shared by the runtime and the pacing model (ms).
  var SPEED = {
    typewriter: { subtle: 14, normal: 22, dramatic: 34, max: 6000 },
    words: { subtle: 45, normal: 70, dramatic: 110, max: 4000 },
    lines: { subtle: 110, normal: 170, dramatic: 260 },
    count: { subtle: 1000, normal: 1600, dramatic: 2400 },
    twMaxChars: 700,
    // Readability rule (NYT/WSJ practice): reading text appears whole. Word / line / typewriter reveals
    // only run on headings and short lines up to this many characters; longer text fades in as one block.
    splitMax: { text: 80, heading: 120 },
  };

  var LAYOUTS = {
    "": { label: "Standard text", icon: "📄" },
    quote: {
      label: "Pull quote", icon: "❝", preset: "pull-quote",
      fields: [{ k: "quote", label: "Quote", type: "textarea" }, { k: "attribution", label: "Attribution (name)" }, { k: "role", label: "Role / source" }],
    },
    stats: {
      label: "Stats (count-up cards)", icon: "🔢", preset: "count-up",
      fields: [
        { k: "style", label: "Style", type: "select", options: [["", "Number cards (count up)"], ["withChart", "Number + small chart (series)"], ["change", "Before → after (from)"], ["versus", "Versus (compare)"], ["units", "Picture units (unit, icon)"], ["ratio", "1 in N (of)"], ["list", "Ranked list"]] },
        { k: "source", label: "Source line" },
      ],
      rows: {
        k: "items", label: "Stats", add: "Add stat",
        cols: [
          { k: "value", label: "Value", type: "number" }, { k: "prefix", label: "Prefix" }, { k: "suffix", label: "Suffix" },
          { k: "label", label: "Label" },
          { k: "display", label: "Show as", type: "select", options: [["card", "Number"], ["ring", "Ring"], ["bar", "Bar"]] },
          { k: "max", label: "Max (ring/bar)", type: "number" },
          { k: "from", label: "From (change)", type: "number" },
          { k: "compare", label: "Compare (versus)", type: "number" },
          { k: "of", label: "N (1 in N)", type: "number" },
        ],
      },
    },
    "gallery-strip": {
      label: "Photo row (swipe)", icon: "🎞", preset: "horizontal-strip",
      rows: { k: "items", label: "Images", add: "Add image", cols: [{ k: "src", label: "Image", type: "image" }, { k: "caption", label: "Caption" }, { k: "alt", label: "Alt text" }] },
    },
    "before-after": {
      label: "Before / after", icon: "◧", preset: "before-after",
      fields: [
        { k: "before.src", label: "Before image", type: "image" }, { k: "before.alt", label: "Before alt text" }, { k: "before.label", label: "Before label" },
        { k: "after.src", label: "After image", type: "image" }, { k: "after.alt", label: "After alt text" }, { k: "after.label", label: "After label" },
        { k: "start", label: "Start position (%)", type: "number" }, { k: "caption", label: "Caption" },
      ],
    },
    "sticky-split": {
      label: "Picture with scrolling text", icon: "▥", preset: "sticky-split",
      fields: [
        { k: "media.src", label: "Picture", type: "image" }, { k: "media.alt", label: "Picture description (alt text)" },
        { k: "side", label: "Picture side", type: "select", options: [["left", "Left"], ["right", "Right"], ["full", "Full width (picture behind the text)"]] },
      ],
      rows: { k: "steps", label: "Text boxes (they scroll past the picture)", add: "Add text box", cols: [{ k: "html", label: "Text", type: "textarea" }, { k: "src", label: "Change the picture to (optional)", type: "image" }] },
    },
    chapter: {
      label: "Chapter title", icon: "§", preset: "chapter-card",
      fields: [{ k: "kicker", label: "Small line above (e.g. Chapter 2)" }, { k: "subtitle", label: "Subtitle" }],
    },
  };
  // Presets offered per modal / layout ("" = Auto, "none" = off)
  var TEXT_PRESETS = ["fade-up", "fade-in", "slide-in", "line-by-line", "word-by-word", "typewriter", "highlight-sweep", "slow-zoom", "parallax", "reveal-wipe", "pinned-image", "count-up", "color-shift"];
  var OFFER = {
    article: { "": TEXT_PRESETS, quote: ["pull-quote", "fade-up", "color-shift"], stats: ["count-up", "progress-ring", "bar-grow", "color-shift"], "gallery-strip": ["horizontal-strip", "color-shift"], "before-after": ["before-after", "color-shift"], "sticky-split": ["sticky-split", "fade-up", "slide-in", "color-shift"], chapter: ["chapter-card", "fade-up", "reveal-wipe", "color-shift"] },
    hotspot: ["fade-up", "fade-in", "slide-in", "reveal-wipe", "color-shift"],
    video: ["color-shift"],
  };

  function targetsMap() {
    var o = {};
    Object.keys(PRESETS).forEach(function (k) {
      o[k] = PRESETS[k].targets.slice();
    });
    return o;
  }

  /* ═════════════════════════ runtime (export side) ═════════════════════════
   * Serialized with Function.prototype.toString into the exported page, so it
   * must stay self-contained: no references to anything outside its body. */
  function iasAnimateRuntime(CFG) {
    "use strict";
    var W = window;
    if (W.IAS_ANIMATE && W.IAS_ANIMATE.runtime) return;
    CFG = CFG && typeof CFG === "object" ? CFG : {};
    var doc = document;
    var root = doc.documentElement;
    var STYLE = (CFG.styles && CFG.styles[CFG.style]) || { map: {}, stagger: 80 };
    var TARGETS = CFG.targets || {};
    var SPEED = CFG.speed || {};
    // article-wide speed (slower / normal / faster) and intensity (subtle / normal / strong)
    var MO = CFG.motion || {};
    var SP = +MO.k > 0 ? Math.max(0.4, Math.min(2.5, +MO.k)) : 1;
    var ART_I = MO.intensity === "subtle" || MO.intensity === "strong" ? MO.intensity : "normal";
    function scaled(o) {
      var r = {};
      for (var k in o) r[k] = typeof o[k] === "number" ? Math.round(o[k] * SP) : o[k];
      return r;
    }
    var TW = scaled(SPEED.typewriter || { subtle: 14, normal: 22, dramatic: 34, max: 6000 });
    var WD = scaled(SPEED.words || { subtle: 45, normal: 70, dramatic: 110, max: 4000 });
    var LN = scaled(SPEED.lines || { subtle: 110, normal: 170, dramatic: 260 });
    var CNT = scaled(SPEED.count || { subtle: 1000, normal: 1600, dramatic: 2400 });
    var TW_MAX = SPEED.twMaxChars || 700;
    var INHERENT = { strip: "horizontal-strip", split: "sticky-split", ba: "before-after" };
    var EXCL = ".ias-pq,.ias-stats,.ias-hs-track,.ias-ba,.ias-split-media,.ias-chapter,.ias-step-card,.text-overlay,.hotspot-container,.ias-an-sr";
    var SPLITS = { "line-by-line": 1, "word-by-word": 1, typewriter: 1 };
    var SPLIT_MAX = SPEED.splitMax || { text: 80, heading: 120 };

    var API = { runtime: true, version: 1, ready: false, style: CFG.style || "none", speed: SP, intensity: ART_I };
    W.IAS_ANIMATE = API;

    function clamp(v, a, b) {
      return v < a ? a : v > b ? b : v;
    }
    function vh() {
      return W.innerHeight || root.clientHeight || 800;
    }
    // rAF when it runs, a timer otherwise (hidden preview panes never paint)
    function frame(fn) {
      var done = false, t1 = 0, t2 = 0;
      function run() {
        if (done) return;
        done = true;
        try { if (t1) W.cancelAnimationFrame(t1); } catch (e) {}
        clearTimeout(t2);
        fn(W.performance && performance.now ? performance.now() : Date.now());
      }
      try { if (W.requestAnimationFrame) t1 = W.requestAnimationFrame(run); } catch (e) {}
      t2 = setTimeout(run, 34);
    }
    function now() {
      return W.performance && performance.now ? performance.now() : Date.now();
    }

    /* ── reduced motion: system setting or the reader's "Reduce motion" ── */
    var mq = null;
    try { mq = W.matchMedia ? W.matchMedia("(prefers-reduced-motion: reduce)") : null; } catch (e) {}
    function lsReduce() {
      try {
        var p = JSON.parse(localStorage.getItem("ias.reader.v1") || "{}");
        if (p && typeof p.reduce === "boolean") return p.reduce;
      } catch (e) {}
      return null;
    }
    function reduced() {
      try {
        if (W.IAS_READER && typeof W.IAS_READER.isReduced === "function") return !!W.IAS_READER.isReduced();
      } catch (e) {}
      if (root.classList.contains("ias-rm")) return true;
      var l = lsReduce();
      if (l != null) return l;
      return !!(mq && mq.matches);
    }
    var RM = reduced();
    function motion() {
      return !RM;
    }

    /* ── collect targets ── */
    var items = [];
    var scrollers = [];
    var io = null;
    var sda = false;
    try { sda = !!(W.CSS && CSS.supports && CSS.supports("animation-timeline: view()")); } catch (e) {}

    function parseAnim(s) {
      var p = String(s || "").split("|");
      var st = p[3] !== undefined && p[3] !== "" && isFinite(+p[3]) ? +p[3] : null;
      // 5th field: this section uses another article style ("Use article style" = empty)
      return { p: p[0] || "", i: p[1] || "", d: p[2] || "", s: st, st: p[4] || "" };
    }
    function styleOf(sa) {
      return (sa && sa.st && CFG.styles && CFG.styles[sa.st]) || STYLE;
    }
    // the article's intensity shifts what the style picked (an intensity set on a section or element wins)
    function shiftI(i) {
      i = INT(i);
      if (ART_I === "subtle") return i === "dramatic" ? "normal" : "subtle";
      if (ART_I === "strong") return i === "subtle" ? "normal" : "dramatic";
      return i;
    }
    function validFor(preset, type) {
      var t = TARGETS[preset];
      return !!(t && t.indexOf(type) >= 0);
    }
    function makeResolver(sa) {
      return function (type, el) {
        var own = el && el.getAttribute ? el.getAttribute("data-anim") : null;
        if (own) {
          if (own === "none") return null;
          if (!TARGETS[own]) own = "fade-up";
          return {
            p: own,
            i: (el.getAttribute("data-anim-intensity") || sa.i || "normal"),
            d: el.getAttribute("data-anim-dir") || sa.d || "",
            delay: +(el.getAttribute("data-anim-delay") || 0) || 0,
          };
        }
        if (sa.p === "none") return null;
        if (sa.p && validFor(sa.p, type)) return { p: sa.p, i: sa.i || "normal", d: sa.d || "", delay: 0 };
        var SS = styleOf(sa);
        var m = SS.map && SS.map[type];
        if (m && m[0] === "none") return null;
        if (m) return { p: m[0], i: sa.i || shiftI(m[1] || "normal"), d: sa.d || m[2] || "", delay: 0 };
        if (INHERENT[type]) return { p: INHERENT[type], i: sa.i || "normal", d: sa.d || "", delay: 0 };
        return null;
      };
    }
    function blockSafe(r) {
      if (r && SPLITS[r.p]) r.p = "fade-up";
      return r;
    }
    // reading text appears whole: no word / line / typewriter reveal on paragraphs (only headings and
    // short lines), no sideways slide on body text, gentle distance (see SPEED.splitMax)
    function readable(r, el, type) {
      if (!r) return r;
      var len = (el.textContent || "").replace(/\s+/g, " ").trim().length;
      if (SPLITS[r.p] && len > (type === "heading" ? SPLIT_MAX.heading : SPLIT_MAX.text)) r.p = "fade-up";
      if (type === "text" && r.p === "slide-in") r.p = "fade-up";
      return r;
    }
    function typeOf(el) {
      var t = el.tagName;
      if (/^H[1-6]$/.test(t)) return "heading";
      if (t === "IMG") return "image";
      return "text";
    }
    function onlyImages(el) {
      if (!el.querySelector("img")) return false;
      return !(el.textContent || "").replace(/\s+/g, "");
    }

    function addItem(el, type, r, sec, secIdx, stagger, extra) {
      if (!r || !el || el.__iasItem) return null;
      var it = { el: el, type: type, p: r.p, i: INT(r.i), d: r.d || "", delay: (r.delay || 0) + (extra || 0), sec: sec, secIdx: secIdx, stg: stagger, done: false };
      el.__iasItem = it;
      items.push(it);
      prep(it);
      return it;
    }
    function INT(i) {
      return i === "subtle" || i === "dramatic" ? i : "normal";
    }

    function collect() {
      var secs = doc.querySelectorAll(".article-section, .video-spacer");
      for (var si = 0; si < secs.length; si++) collectSection(secs[si], si);
    }
    function collectSection(sec, si) {
      if (sec.__iasSec) return;
      sec.__iasSec = true;
      var sa = parseAnim(sec.getAttribute("data-ias-anim"));
      var R = makeResolver(sa);
      var stg = Math.round((sa.s != null ? sa.s : styleOf(sa).stagger || 80) * SP);
      var layout = sec.getAttribute("data-ias-layout") || "";

      if (sa.p === "color-shift") colorStop(sec, sa);
      if (sec.classList.contains("video-spacer")) return;

      // title card (ias-design.js): one entrance for kicker, headline, dek and byline
      if (sec.getAttribute("data-ias-role") === "title-card") {
        var tr = R("title", null);
        if (tr && validFor(tr.p, "title")) addItem(sec, "title", tr, sec, si, stg);
      } else if (sa.p !== "color-shift" && !/^(sticky-split|gallery-strip|ias2d|before-after)$/.test(layout)) {
        // the change from one section to the next (opacity only: keeps sticky and pinned children working)
        var sr = R("section", null);
        if (sr && validFor(sr.p, "section")) addItem(sec, "section", sr, sec, si, stg);
      }

      // layouts
      if (layout === "gallery-strip") setupStrip(sec, R("strip", null));
      if (layout === "sticky-split") setupSplit(sec);
      var bas = sec.querySelectorAll(".ias-ba");
      for (var b = 0; b < bas.length; b++) setupBA(bas[b], R("ba", bas[b]));
      var q = sec.querySelectorAll(".ias-pq");
      for (var k = 0; k < q.length; k++) addItem(q[k], "quote", R("quote", q[k]), sec, si, stg);
      var ch = sec.querySelectorAll(".ias-chapter");
      for (k = 0; k < ch.length; k++) addItem(ch[k], "chapter", blockSafe(R("chapter", ch[k])), sec, si, stg);
      var cards = sec.querySelectorAll(".ias-stat, .ias-step-card, .ias-l-stats .ias-ns-item");
      for (k = 0; k < cards.length; k++) addItem(cards[k], "text", blockSafe(R("text", cards[k])), sec, si, stg);
      var hs = sec.querySelectorAll(".hotspot-container");
      for (k = 0; k < hs.length; k++) {
        var hr = R("hotspot", hs[k]);
        if (hr && !validFor(hr.p, "hotspot")) hr.p = "fade-up";
        if (addItem(hs[k], "hotspot", hr, sec, si, stg)) {
          var mk = hs[k].querySelectorAll(".hotspot-marker");
          for (var m = 0; m < mk.length; m++) mk[m].style.setProperty("--ias-k", String(m));
        }
      }

      // rich text
      var els = sec.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,img");
      for (var e = 0; e < els.length; e++) {
        var el = els[e];
        if (el.closest(EXCL)) continue;
        var claimed = false;
        for (var a = el.parentElement; a && a !== sec; a = a.parentElement) {
          if (a.__iasItem) { claimed = true; break; }
        }
        if (claimed) continue;
        if (el.tagName !== "IMG" && onlyImages(el)) {
          // Quill wraps images in <p>: a <p data-anim> holding only images animates them
          var own = el.getAttribute("data-anim");
          if (own) {
            var ims = el.querySelectorAll("img");
            for (var z = 0; z < ims.length; z++) if (!ims[z].hasAttribute("data-anim")) ims[z].setAttribute("data-anim", own);
          }
          continue;
        }
        var type = typeOf(el);
        var r = R(type, el);
        if (r && !validFor(r.p, type)) r.p = "fade-up";
        if (type !== "image") r = readable(r, el, type);
        addItem(el, type, r, sec, si, stg);
      }
      var nums = sec.querySelectorAll("[data-count]");
      for (k = 0; k < nums.length; k++) {
        var nr = R("number", nums[k]);
        if (nr && !validFor(nr.p, "number")) nr.p = "count-up";
        addItem(nums[k], "number", nr, sec, si, stg, 120);
      }
      var hl = sec.querySelectorAll("mark, [data-highlight]");
      for (k = 0; k < hl.length; k++) {
        var hr2 = R("highlight", hl[k]);
        if (hr2) hr2.p = "highlight-sweep";
        addItem(hl[k], "highlight", hr2, sec, si, stg, 280);
      }
    }

    /* ── per-preset preparation (DOM only, once) ── */
    function attrs(it) {
      it.el.setAttribute("data-ias-a", it.p);
      it.el.setAttribute("data-ias-i", it.i);
      if (it.d) it.el.setAttribute("data-ias-d", it.d);
    }
    function mediaWrap(img) {
      var p = img.parentNode;
      if (p && p.classList && p.classList.contains("ias-media")) return p;
      var w = doc.createElement("span");
      w.className = "ias-media";
      p.insertBefore(w, img);
      w.appendChild(img);
      return w;
    }
    function interactive(el) {
      return !!el.querySelector("a,button,input,select,textarea,[tabindex],video,audio,iframe");
    }
    function splitText(el, chars) {
      var out = [];
      var tw = doc.createTreeWalker(el, 4, null, false);
      var nodes = [], n;
      while ((n = tw.nextNode())) {
        var pe = n.parentNode;
        if (pe && pe.closest && pe.closest("[data-count],.ias-an-sr,script,style")) continue;
        if (!n.nodeValue || !/\S/.test(n.nodeValue)) continue;
        nodes.push(n);
      }
      nodes.forEach(function (t) {
        var parts = t.nodeValue.split(/(\s+)/);
        var frag = doc.createDocumentFragment();
        parts.forEach(function (p) {
          if (!p) return;
          if (/^\s+$/.test(p)) return frag.appendChild(doc.createTextNode(p));
          if (!chars) {
            var s = doc.createElement("span");
            s.className = "ias-w";
            s.textContent = p;
            frag.appendChild(s);
            out.push(s);
          } else {
            var cps = Array.from ? Array.from(p) : p.split("");
            for (var i = 0; i < cps.length; i++) {
              var c = doc.createElement("span");
              c.className = "ias-c";
              c.textContent = cps[i];
              frag.appendChild(c);
              out.push(c);
            }
          }
        });
        t.parentNode.replaceChild(frag, t);
      });
      return out;
    }
    function prep(it) {
      var el = it.el;
      var p = it.p;
      if (p === "typewriter" && (interactive(el) || (el.textContent || "").length > TW_MAX)) p = it.p = "word-by-word";
      if (p === "slow-zoom" || p === "parallax") {
        if (el.tagName === "IMG") {
          var w = mediaWrap(el);
          el.__iasItem = null;
          w.__iasItem = it;
          it.el = el = w;
        }
        if (p === "parallax") {
          var px = { subtle: "5%", normal: "9%", dramatic: "15%" }[it.i];
          el.style.setProperty("--ias-pxd", px);
          if (!sda) scrollers.push(function () { parallax(it); });
        }
      }
      attrs(it);
      if (p === "line-by-line" || p === "word-by-word") it.parts = splitText(el, false);
      else if (p === "typewriter") {
        var sr = doc.createElement("span");
        sr.className = "ias-an-sr";
        sr.textContent = el.textContent;
        var vis = doc.createElement("span");
        vis.setAttribute("aria-hidden", "true");
        vis.className = "ias-tw";
        while (el.firstChild) vis.appendChild(el.firstChild);
        el.appendChild(sr);
        el.appendChild(vis);
        it.parts = splitText(vis, true);
      } else if (p === "count-up" || p === "progress-ring" || p === "bar-grow") prepCount(it);
      else if (p === "pinned-image") pin(it);
      else if (p === "highlight-sweep") {
        // inline backgrounds: nothing to prepare
      }
    }
    function pin(it) {
      var img = it.el;
      it.done = true; // not a reveal: CSS sticky
      var block = img;
      var c = img.parentElement;
      while (c && !c.classList.contains("article-content") && c !== it.sec) {
        block = c;
        c = c.parentElement;
      }
      if (block === img) block = mediaWrap(img);
      block.classList.add("ias-pin");
      for (var s = block.nextElementSibling; s; s = s.nextElementSibling) s.classList.add("ias-over");
      try {
        var bg = getComputedStyle(it.sec).backgroundColor;
        if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) it.sec.style.setProperty("--ias-over-bg", bg);
      } catch (e) {}
    }

    /* ── count-up / progress-ring / bar-grow ── */
    function prepCount(it) {
      var el = it.el;
      var raw = String(el.getAttribute("data-count") || "");
      var to = parseFloat(raw.replace(/[^0-9.eE+\-]/g, ""));
      if (!isFinite(to)) return;
      var dec = el.hasAttribute("data-decimals") ? clamp(parseInt(el.getAttribute("data-decimals"), 10) || 0, 0, 6) : ((raw.split(".")[1] || "").replace(/\D/g, "").length);
      var loc = el.getAttribute("data-locale") || undefined;
      var fmt;
      try {
        fmt = new Intl.NumberFormat(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec });
      } catch (e) {
        fmt = { format: function (v) { return v.toFixed(dec); } };
      }
      var c = { to: to, dec: dec, fmt: fmt, pre: el.getAttribute("data-prefix") || "", suf: el.getAttribute("data-suffix") || "", final: el.textContent };
      if (!/\S/.test(c.final)) c.final = c.pre + fmt.format(to) + c.suf;
      it.count = c;
      var stat = el.closest(".ias-stat");
      if (stat) stat.setAttribute("data-ias-num", "1");
      it.stat = stat;
      if (motion() && !it.done) setZero(it);
    }
    function setZero(it) {
      var c = it.count, el = it.el;
      if (!c || it.zeroed) return;
      var w = el.getBoundingClientRect().width;
      if (getComputedStyle(el).display === "inline") el.style.display = "inline-block";
      if (w) el.style.minWidth = Math.ceil(w) + "px";
      el.textContent = c.pre + c.fmt.format(0) + c.suf;
      it.zeroed = true;
    }
    function countFinal(it) {
      var c = it.count;
      if (!c) return;
      it.counting = false;
      it.el.textContent = c.final;
      it.el.style.minWidth = "";
      it.zeroed = false;
      if (it.stat) it.stat.classList.add("ias-num-in");
    }
    function countUp(it, delay) {
      var c = it.count;
      if (!c) return;
      if (it.stat) {
        it.stat.style.setProperty("--ias-delay", delay + "ms");
        it.stat.classList.add("ias-num-in");
      }
      var dur = CNT[it.i] || 1600;
      it.counting = true;
      var t0 = 0;
      setTimeout(function () {
        t0 = now();
        (function step() {
          if (!it.counting) return;
          var k = clamp((now() - t0) / dur, 0, 1);
          var e = 1 - Math.pow(1 - k, 3);
          if (k >= 1) return countFinal(it);
          it.el.textContent = c.pre + c.fmt.format(c.to * e) + c.suf;
          frame(step);
        })();
      }, delay);
    }

    /* ── pull quote: letter-spacing settle on an overlay (no reflow of the real text) ── */
    function pullQuote(it, delay) {
      var fig = it.el;
      var bq = fig.querySelector("blockquote");
      if (!bq) return fig.classList.add("ias-pq-done");
      var dur = Math.round({ subtle: 900, normal: 1300, dramatic: 1800 }[it.i] * SP);
      var ls0 = { subtle: "0.06em", normal: "0.14em", dramatic: "0.3em" }[it.i];
      var fin = "0px";
      try {
        var cs = getComputedStyle(bq).letterSpacing;
        if (cs && cs !== "normal") fin = cs;
      } catch (e) {}
      var g = bq.cloneNode(true);
      g.classList.add("ias-pq-ghost");
      g.setAttribute("aria-hidden", "true");
      g.style.cssText =
        "position:absolute;left:" + bq.offsetLeft + "px;top:" + bq.offsetTop + "px;width:" + bq.offsetWidth + "px;margin:0;pointer-events:none;" +
        "letter-spacing:" + ls0 + ";opacity:0;transition:letter-spacing " + dur + "ms cubic-bezier(.16,1,.3,1) " + delay + "ms,opacity " + Math.round(dur * 0.7) + "ms ease " + delay + "ms";
      fig.appendChild(g);
      void g.offsetWidth;
      g.style.letterSpacing = fin;
      g.style.opacity = "1";
      it.ghost = g;
      setTimeout(function () {
        fig.classList.add("ias-pq-done");
        if (g.parentNode) g.parentNode.removeChild(g);
        it.ghost = null;
      }, delay + dur + 60);
    }

    /* ── split text delays ── */
    function lineDelays(it, delay) {
      var ws = it.parts || [];
      var tops = ws.map(function (w) { return w.offsetTop; });
      var line = -1, last = -1e9;
      var step = LN[it.i] || 170;
      for (var i = 0; i < ws.length; i++) {
        if (Math.abs(tops[i] - last) > 3) { line++; last = tops[i]; }
        ws[i].style.transitionDelay = delay + line * step + "ms";
      }
    }
    function seqDelays(it, delay, per, max) {
      var ws = it.parts || [];
      var step = Math.min(per, max / Math.max(1, ws.length));
      for (var i = 0; i < ws.length; i++) {
        var d = Math.round(delay + i * step) + "ms";
        ws[i].style.transitionDelay = d;
        ws[i].style.animationDelay = d;
      }
      it.el.style.setProperty("--ias-cs", Math.max(16, Math.round(step)) + "ms");
    }

    /* ── reveal ── */
    function reveal(it, delay) {
      if (it.done) return;
      it.done = true;
      if (!motion()) return finish(it);
      var el = it.el;
      delay = Math.round(delay || 0);
      el.style.setProperty("--ias-delay", delay + "ms");
      switch (it.p) {
        case "line-by-line": lineDelays(it, delay); break;
        case "word-by-word": seqDelays(it, delay, WD[it.i] || 70, WD.max || 4000); break;
        case "typewriter": seqDelays(it, delay, TW[it.i] || 22, TW.max || 6000); break;
        case "count-up": case "progress-ring": case "bar-grow": countUp(it, delay); break;
        case "pull-quote": pullQuote(it, delay); break;
      }
      if (it.intro) it.intro(delay);
      void el.offsetWidth; // commit the hidden state before switching
      el.classList.add("ias-in");
    }
    function finish(it) {
      it.done = true;
      var el = it.el;
      el.classList.add("ias-now");
      el.classList.add("ias-in");
      if (it.count) countFinal(it);
      if (it.p === "pull-quote") {
        if (it.ghost && it.ghost.parentNode) it.ghost.parentNode.removeChild(it.ghost);
        el.classList.add("ias-pq-done");
      }
      if (it.p === "parallax" && el.firstElementChild) el.firstElementChild.style.transform = "";
      if (it.finishBA) it.finishBA();
    }

    function revealBatch(ins) {
      ins.sort(function (a, b) {
        return a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1;
      });
      var per = {};
      ins.forEach(function (it) {
        var n = (per[it.secIdx] = (per[it.secIdx] || 0) + 1) - 1;
        if (io) io.unobserve(it.el);
        reveal(it, Math.min(n * it.stg, 450) + it.delay); // a screenful arrives together, not line after line
      });
    }
    // Geometry check, same rule as the observer: a backstop for frames that
    // never render (hidden preview panes) and for browsers without IO.
    var lastCheck = 0;
    function check(force) {
      var t = now();
      if (!force && t - lastCheck < 200) return;
      lastCheck = t;
      var H = vh() * 0.92, list = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.done) continue;
        var r = it.el.getBoundingClientRect();
        if (r.top < H && r.bottom > 0 && (r.width || r.height)) list.push(it);
      }
      if (list.length) revealBatch(list);
    }
    function observe() {
      if (!("IntersectionObserver" in W)) {
        items.forEach(function (it) { if (!it.done) finish(it); });
        return;
      }
      io = new IntersectionObserver(
        function (entries) {
          var ins = [];
          entries.forEach(function (e) {
            var it = e.target.__iasItem;
            if (e.isIntersecting && it && !it.done) ins.push(it);
          });
          revealBatch(ins);
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0 }
      );
      items.forEach(function (it) {
        if (!it.done) io.observe(it.el);
      });
    }

    /* ── scroll-linked bits (parallax fallback, strips, splits, colour shift) ── */
    var ticking = false;
    function runScrollers() {
      ticking = false;
      for (var i = 0; i < scrollers.length; i++) {
        try { scrollers[i](); } catch (e) {}
      }
    }
    var trail = 0;
    function onScroll() {
      check(false);
      clearTimeout(trail);
      trail = setTimeout(function () { check(true); }, 220);
      if (ticking) return;
      ticking = true;
      frame(runScrollers);
    }
    function parallax(it) {
      var img = it.el.firstElementChild;
      if (!img) return;
      if (!motion()) { img.style.transform = ""; return; }
      var r = it.el.getBoundingClientRect();
      var H = vh();
      if (r.bottom < -50 || r.top > H + 50) return;
      var p = clamp((H - r.top) / (H + r.height), 0, 1);
      var d = parseFloat(it.el.style.getPropertyValue("--ias-pxd")) || 9;
      var sign = it.d === "down" ? -1 : 1;
      img.style.transform = "translate3d(0," + ((p * 2 - 1) * d * sign).toFixed(2) + "%,0) scale(1.2)";
    }

    function setupStrip(sec, r) {
      var pinEl = sec.querySelector(".ias-hs-pin");
      var track = sec.querySelector(".ias-hs-track");
      if (!pinEl || !track) return;
      var st = { pinned: false, dist: 0 };
      function layout() {
        var want = motion() && !!r && r.p !== "none" && W.innerWidth >= 768 && vh() >= 420;
        if (want !== st.pinned) {
          st.pinned = want;
          sec.classList.toggle("ias-hs-pinned", want);
          if (!want) {
            sec.style.height = "";
            track.style.transform = "";
          }
        }
        if (st.pinned) {
          track.style.transform = "";
          st.dist = Math.max(0, track.scrollWidth - track.clientWidth + 24);
          sec.style.height = pinEl.offsetHeight + st.dist + "px";
          update();
        }
      }
      function update() {
        if (!st.pinned) return;
        var rc = sec.getBoundingClientRect();
        var span = Math.max(1, rc.height - pinEl.offsetHeight);
        var p = clamp(-rc.top / span, 0, 1);
        track.style.transform = "translate3d(" + (-p * st.dist).toFixed(1) + "px,0,0)";
      }
      track.addEventListener("keydown", function (e) {
        if (!st.pinned) return;
        var card = track.querySelector(".ias-hs-card");
        var stepPx = card ? card.offsetWidth + 20 : 300;
        var k = e.key;
        if (k === "ArrowRight" || k === "ArrowLeft" || k === "Home" || k === "End") {
          e.preventDefault();
          var top = sec.getBoundingClientRect().top + (W.pageYOffset || 0);
          if (k === "Home") W.scrollTo(0, top);
          else if (k === "End") W.scrollTo(0, top + st.dist);
          else W.scrollBy(0, k === "ArrowRight" ? stepPx : -stepPx);
        }
      });
      st.layout = layout;
      sec.__iasStrip = st;
      strips.push(layout);
      scrollers.push(update);
      layout();
    }
    var strips = [];

    function setupSplit(sec) {
      var imgs = sec.querySelectorAll(".ias-split-img");
      var steps = sec.querySelectorAll(".ias-step");
      if (!steps.length) return;
      var cur = -1;
      function activate(i) {
        if (i === cur) return;
        cur = i;
        var m = +(steps[i] && steps[i].getAttribute("data-img")) || 0;
        for (var s = 0; s < steps.length; s++) steps[s].classList.toggle("is-active", s === i);
        for (var k = 0; k < imgs.length; k++) imgs[k].classList.toggle("is-active", +imgs[k].getAttribute("data-img") === m);
      }
      function update() {
        var mid = vh() * 0.55;
        var best = 0;
        for (var s = 0; s < steps.length; s++) {
          var rc = steps[s].getBoundingClientRect();
          if (rc.top <= mid) best = s;
        }
        activate(best);
      }
      activate(0);
      scrollers.push(update);
    }

    function setupBA(fig, r) {
      var range = fig.querySelector(".ias-ba-range");
      if (!range) return;
      var start = clamp(+fig.getAttribute("data-start") || 50, 0, 100);
      function set(v) {
        v = clamp(+v, 0, 100);
        fig.style.setProperty("--pos", v + "%");
        if (+range.value !== Math.round(v)) range.value = String(Math.round(v));
        range.setAttribute("aria-valuetext", Math.round(v) + "% before, " + (100 - Math.round(v)) + "% after");
      }
      range.addEventListener("input", function () {
        fig.__iasTouched = true;
        set(range.value);
      });
      set(start);
      if (!r || r.p === "none") return;
      // intro sweep from fully "before" to the start position
      var it = addItem(fig, "ba", r, fig.closest(".article-section"), -1, 0);
      if (!it) return;
      it.intro = function (delay) {
        if (!motion() || fig.__iasTouched) return;
        var dur = Math.round({ subtle: 900, normal: 1400, dramatic: 2000 }[it.i] * SP);
        var from = it.i === "dramatic" ? 95 : 85;
        set(from);
        setTimeout(function () {
          var t0 = now();
          (function step() {
            if (fig.__iasTouched || !motion()) return set(fig.__iasTouched ? range.value : start);
            var k = clamp((now() - t0) / dur, 0, 1);
            var e = 1 - Math.pow(1 - k, 3);
            set(from + (start - from) * e);
            if (k < 1) frame(step);
          })();
        }, delay);
      };
      it.finishBA = function () { if (!fig.__iasTouched) set(start); };
    }

    /* colour shift: a fixed backdrop takes the colour of the section at the viewport centre */
    var stops = [];
    var backdrop = null;
    function colorStop(sec, sa) {
      var col = sec.getAttribute("data-ias-bg") || "";
      if (!col) {
        try { col = getComputedStyle(sec).backgroundColor; } catch (e) {}
      }
      if (!col) return;
      if (sec.classList.contains("article-section")) sec.classList.add("ias-cs");
      sec.setAttribute("data-ias-i", INT(sa.i));
      stops.push({ el: sec, color: col, i: INT(sa.i) });
      if (!backdrop) {
        backdrop = doc.createElement("div");
        backdrop.className = "ias-cs-bg";
        backdrop.setAttribute("aria-hidden", "true");
        doc.body.insertBefore(backdrop, doc.body.firstChild);
        scrollers.push(updateColor);
      }
    }
    function updateColor() {
      var mid = vh() * 0.5, on = null;
      for (var i = 0; i < stops.length; i++) {
        var r = stops[i].el.getBoundingClientRect();
        if (r.top <= mid && r.bottom >= mid) { on = stops[i]; break; }
      }
      if (on) {
        backdrop.style.backgroundColor = on.color;
        backdrop.setAttribute("data-ias-i", on.i);
        backdrop.classList.add("on");
      } else backdrop.classList.remove("on");
    }

    /* ── reduced-motion switching (system or reader setting, live) ── */
    function applyMotion() {
      var r = reduced();
      if (r === RM && API.ready) return;
      RM = r;
      root.classList.toggle("ias-anim-on", !r);
      if (r) {
        items.forEach(function (it) {
          if (it.counting || !it.done || it.p === "pull-quote" || it.p === "parallax" || it.intro) finish(it);
        });
      }
      strips.forEach(function (f) { f(); });
      runScrollers();
    }

    /* ── API ── */
    API.isReduced = function () { return RM; };
    API.revealAll = function () {
      items.forEach(function (it) {
        if (!it.done) {
          if (io) io.unobserve(it.el);
          reveal(it, 0);
        }
      });
    };
    API.replay = function () {
      if (RM) return false;
      items.forEach(function (it) {
        if (it.p === "pinned-image") return;
        it.done = false;
        it.counting = false;
        it.el.classList.remove("ias-in", "ias-now", "ias-pq-done");
        if (it.stat) it.stat.classList.remove("ias-num-in");
        if (it.count) setZero(it);
        if (io) { io.unobserve(it.el); io.observe(it.el); }
      });
      return true;
    };
    API.refresh = function () {
      collect();
      if (io) items.forEach(function (it) { if (!it.done) io.observe(it.el); });
      strips.forEach(function (f) { f(); });
      runScrollers();
    };
    API.state = function () {
      return {
        ready: API.ready, style: API.style, speed: SP, intensity: ART_I, caption: root.getAttribute("data-ias-cap") || "", seen: SEEN, reduced: RM, motion: root.classList.contains("ias-anim-on"),
        items: items.length, revealed: items.filter(function (i) { return i.done; }).length,
        scrollDriven: sda, strips: strips.length, colorStops: stops.length,
      };
    };
    API.check = function () { check(true); runScrollers(); };
    API.debug = {
      items: function () {
        return items.map(function (it) {
          return { tag: it.el.tagName.toLowerCase(), cls: it.el.className, type: it.type, preset: it.p, intensity: it.i, dir: it.d, done: it.done };
        });
      },
      scroll: runScrollers,
    };

    /* ── "only on the first visit" styles (Gentle for long reads) ── */
    var SEEN = false;
    var seenKey = "";
    try {
      if (STYLE.once && /^(https?|file):$/.test(location.protocol)) {
        seenKey = "ias.anim.seen:" + location.pathname;
        SEEN = localStorage.getItem(seenKey) === "1";
      }
    } catch (e) {}
    function markSeen() {
      if (!seenKey || SEEN) return;
      try { localStorage.setItem(seenKey, "1"); } catch (e) {}
    }

    /* ── boot ── */
    function boot() {
      try {
        root.classList.add("ias-anim-js");
        RM = reduced();
        root.classList.toggle("ias-anim-on", !RM);
        if (sda) root.classList.add("ias-sda");
        // article-wide hooks for CSS: style, speed, marker pop, 3D caption cards (made later by the 3D player)
        root.setAttribute("data-ias-ms", CFG.style || "none");
        root.setAttribute("data-ias-pop", STYLE.pop || "bounce");
        root.style.setProperty("--ias-sp", String(SP));
        var cap = STYLE.map && STYLE.map.caption;
        if (cap && cap[0] && cap[0] !== "cap-fade" && cap[0] !== "none") {
          root.setAttribute("data-ias-cap", cap[0]);
          root.setAttribute("data-ias-cap-i", shiftI(cap[1] || "normal"));
        }
        var late = W.__iasAnimLate === true; // boot script's failsafe already showed everything
        collect();
        var H = vh();
        if (seenKey && !SEEN) setTimeout(markSeen, 1500);
        items.forEach(function (it) {
          if (it.done) return;
          if (RM || SEEN) return finish(it);
          var r = it.el.getBoundingClientRect();
          if (r.bottom < 0 || (late && r.top < H)) finish(it); // already read: no replay on reload
        });
        observe();
        W.addEventListener("scroll", onScroll, { passive: true });
        W.addEventListener("resize", function () {
          strips.forEach(function (f) { f(); });
          onScroll();
        });
        try {
          new MutationObserver(function () { applyMotion(); }).observe(root, { attributes: true, attributeFilter: ["class"] });
        } catch (e) {}
        if (mq) {
          var onMq = function () { applyMotion(); };
          if (mq.addEventListener) mq.addEventListener("change", onMq);
          else if (mq.addListener) mq.addListener(onMq);
        }
        W.addEventListener("load", function () { strips.forEach(function (f) { f(); }); runScrollers(); });
        runScrollers();
        API.ready = true;
      } catch (err) {
        // never leave content hidden
        root.classList.remove("ias-anim-on");
        try { console.warn("[IAS_ANIMATE] disabled:", err); } catch (e) {}
        API.ready = true;
      }
    }
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  // Head boot: classes before first paint (no flash), failsafe if the runtime never boots.
  function iasAnimateBoot() {
    var r = document.documentElement;
    try {
      var red = null;
      try {
        var p = JSON.parse(localStorage.getItem("ias.reader.v1") || "{}");
        if (p && typeof p.reduce === "boolean") red = p.reduce;
      } catch (e) {}
      if (red == null) red = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      r.classList.add("ias-anim-js");
      if (!red) r.classList.add("ias-anim-on");
      setTimeout(function () {
        if (!window.IAS_ANIMATE || !window.IAS_ANIMATE.ready) {
          window.__iasAnimLate = true;
          r.classList.remove("ias-anim-on");
          r.classList.remove("ias-anim-js");
        }
      }, 4000);
    } catch (e) {
      r.classList.remove("ias-anim-on");
    }
  }

  /* ═════════════════════════ export CSS ═════════════════════════ */
  var ACC = "var(--ias-brand-accent,var(--brand-accent,#c99a2e))";
  var DISPLAY = "var(--ias-brand-font-head,var(--ias-brand-font-heading,Georgia,'Times New Roman',serif))"; // ias-brand.js sets --ias-brand-font-head
  var ON = "html.ias-anim-on ";
  var CSS_TEXT = [
    ".ias-an-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
    /* slide-ins start off-canvas: clip sideways overflow (clip keeps position:sticky working) */
    "html.ias-anim-on .article-section{overflow-x:clip}",
    /* generic reveal timing */
    ON + "[data-ias-a]{--ias-dist:28px;--ias-dur:.8s;--ias-ease:cubic-bezier(.2,.7,.2,1);--ias-scale:.92}",
    ON + "[data-ias-i=subtle]{--ias-dist:12px;--ias-dur:.6s;--ias-scale:.97}",
    ON + "[data-ias-i=dramatic]{--ias-dist:64px;--ias-dur:1.15s;--ias-ease:cubic-bezier(.16,1,.3,1);--ias-scale:.8}",
    ON + "[data-ias-a=fade-up]," + ON + "[data-ias-a=fade-in]," + ON + "[data-ias-a=slide-in]," + ON + "[data-ias-a=reveal-wipe]," + ON + "[data-ias-a=chapter-card]," + ON + ".ias-pq-attr{transition:opacity calc(var(--ias-dur)*var(--ias-sp,1)) var(--ias-ease) var(--ias-delay,0ms),transform calc(var(--ias-dur)*var(--ias-sp,1)) var(--ias-ease) var(--ias-delay,0ms),clip-path calc(var(--ias-dur)*1.4*var(--ias-sp,1)) var(--ias-ease) var(--ias-delay,0ms)}",
    ON + "[data-ias-a=fade-up]:not(.ias-in){opacity:0;transform:translate3d(0,var(--ias-dist),0)}",
    ON + "[data-ias-a=fade-in]:not(.ias-in){opacity:0}",
    ON + "[data-ias-a=fade-in]{--ias-dur:.7s;--ias-ease:ease}" + ON + "[data-ias-a=fade-in][data-ias-i=subtle]{--ias-dur:.5s}" + ON + "[data-ias-a=fade-in][data-ias-i=dramatic]{--ias-dur:1.5s}",
    /* reading text: a short, quiet fade whatever the intensity (motion belongs to pictures, not to sentences) */
    ON + "p[data-ias-a=fade-up]," + ON + "li[data-ias-a=fade-up]," + ON + "blockquote[data-ias-a=fade-up]," + ON + ".ias-step-card[data-ias-a=fade-up]{--ias-dist:10px;--ias-dur:.5s}",
    ON + "[data-ias-a=fade-up][data-ias-d=down]:not(.ias-in){transform:translate3d(0,calc(var(--ias-dist)*-1),0)}",
    ON + "[data-ias-a=slide-in]:not(.ias-in){opacity:0;transform:translate3d(calc(var(--ias-dist)*-2.5),0,0)}",
    ON + "[data-ias-a=slide-in][data-ias-d=right]:not(.ias-in){transform:translate3d(calc(var(--ias-dist)*2.5),0,0)}",
    ON + "[data-ias-a=reveal-wipe]:not(.ias-in){clip-path:inset(0 100% 0 0)}",
    ON + "[data-ias-a=reveal-wipe][data-ias-d=left]:not(.ias-in){clip-path:inset(0 0 0 100%)}",
    ON + "[data-ias-a=reveal-wipe][data-ias-d=up]:not(.ias-in){clip-path:inset(100% 0 0 0)}",
    ON + "[data-ias-a=reveal-wipe][data-ias-d=down]:not(.ias-in){clip-path:inset(0 0 100% 0)}",
    ON + "[data-ias-a=reveal-wipe].ias-in{clip-path:inset(0 0 0 0)}",
    ON + "[data-ias-a=chapter-card]:not(.ias-in){opacity:0;transform:scale(var(--ias-scale))}",
    ON + "[data-ias-a=chapter-card]>*{transition:opacity calc(.7s*var(--ias-sp,1)) ease,transform calc(.8s*var(--ias-sp,1)) var(--ias-ease)}",
    ON + "[data-ias-a=chapter-card]:not(.ias-in)>*{opacity:0;transform:translate3d(0,12px,0)}",
    ON + "[data-ias-a=chapter-card].ias-in>:nth-child(1){transition-delay:calc(var(--ias-delay,0ms) + .15s)}",
    ON + "[data-ias-a=chapter-card].ias-in>:nth-child(2){transition-delay:calc(var(--ias-delay,0ms) + .3s)}",
    ON + "[data-ias-a=chapter-card].ias-in>:nth-child(3){transition-delay:calc(var(--ias-delay,0ms) + .45s)}",
    ON + "[data-ias-a=chapter-card].ias-in>:nth-child(n+4){transition-delay:calc(var(--ias-delay,0ms) + .6s)}",
    /* hotspot markers pop in after their image */
    ON + ".hotspot-container[data-ias-a]:not(.ias-in) .hotspot-marker{opacity:0}",
    ON + ".hotspot-container[data-ias-a].ias-in .hotspot-marker{animation:ias-pop .5s cubic-bezier(.3,1.6,.5,1) both;animation-delay:calc(var(--ias-delay,0ms) + .5s + var(--ias-k,0)*90ms)}",
    "@keyframes ias-pop{from{opacity:0;scale:.3}to{opacity:1;scale:1}}",
    /* marker / note entrances per style (html[data-ias-pop], set by the runtime): soft = no bounce, snap = quick settle, step = one by one */
    "@keyframes ias-pop-soft{from{opacity:0;scale:.8}to{opacity:1;scale:1}}",
    "@keyframes ias-pop-snap{from{opacity:0;scale:1.35}to{opacity:1;scale:1}}",
    "html[data-ias-pop=soft] .hotspot-container[data-ias-a].ias-in .hotspot-marker{animation-name:ias-pop-soft;animation-timing-function:ease-out;animation-duration:calc(.6s*var(--ias-sp,1))}",
    "html[data-ias-pop=snap] .hotspot-container[data-ias-a].ias-in .hotspot-marker{animation-name:ias-pop-snap;animation-timing-function:cubic-bezier(.2,.7,.2,1);animation-duration:calc(.32s*var(--ias-sp,1));animation-delay:calc(var(--ias-delay,0ms) + .35s + var(--ias-k,0)*60ms)}",
    "html[data-ias-pop=step] .hotspot-container[data-ias-a].ias-in .hotspot-marker{animation-name:ias-pop-soft;animation-timing-function:ease-out;animation-duration:calc(.5s*var(--ias-sp,1));animation-delay:calc(var(--ias-delay,0ms) + .7s + var(--ias-k,0)*420ms*var(--ias-sp,1))}",
    "html[data-ias-pop=none] .hotspot-container[data-ias-a] .hotspot-marker{animation:none!important;opacity:inherit!important}",
    "html[data-ias-pop=bounce] .hotspot-container[data-ias-a].ias-in .hotspot-marker{animation-duration:calc(.5s*var(--ias-sp,1))}",
    /* style accents: Swiss = crisp straight easing; Broadcast = fast clean wipes; Cinematic = long, soft */
    "html.ias-anim-on[data-ias-ms=swiss] [data-ias-a]{--ias-ease:cubic-bezier(.7,0,.2,1)}",
    "html.ias-anim-on[data-ias-ms=broadcast] [data-ias-a=reveal-wipe]{--ias-ease:cubic-bezier(.8,0,.2,1);--ias-dur:.55s}",
    "html.ias-anim-on[data-ias-ms=cinematic] [data-ias-a]{--ias-ease:cubic-bezier(.33,0,.2,1)}",
    /* title card (ias-design.js) entrances: the section carries data-ias-a=title-* */
    ON + "[data-ias-a^=title-] .ias-tc-inner>*{transition:opacity calc(var(--ias-dur)*var(--ias-sp,1)) var(--ias-ease),transform calc(var(--ias-dur)*var(--ias-sp,1)) var(--ias-ease),clip-path calc(var(--ias-dur)*1.2*var(--ias-sp,1)) var(--ias-ease)}",
    ON + "[data-ias-a^=title-].ias-in .ias-tc-inner>:nth-child(1){transition-delay:calc(var(--ias-delay,0ms) + .1s*var(--ias-sp,1))}",
    ON + "[data-ias-a^=title-].ias-in .ias-tc-inner>:nth-child(2){transition-delay:calc(var(--ias-delay,0ms) + .25s*var(--ias-sp,1))}",
    ON + "[data-ias-a^=title-].ias-in .ias-tc-inner>:nth-child(3){transition-delay:calc(var(--ias-delay,0ms) + .45s*var(--ias-sp,1))}",
    ON + "[data-ias-a^=title-].ias-in .ias-tc-inner>:nth-child(n+4){transition-delay:calc(var(--ias-delay,0ms) + .65s*var(--ias-sp,1))}",
    ON + "[data-ias-a=title-rise]:not(.ias-in) .ias-tc-inner>*{opacity:0;transform:translate3d(0,var(--ias-dist),0)}",
    ON + "[data-ias-a=title-letterbox]{--ias-dur:1.8s}",
    ON + "[data-ias-a=title-letterbox] .ias-tc-media{transition:clip-path calc(2.2s*var(--ias-sp,1)) cubic-bezier(.33,0,.2,1) var(--ias-delay,0ms)}",
    ON + "[data-ias-a=title-letterbox]:not(.ias-in) .ias-tc-media{clip-path:inset(14% 0 14% 0)}",
    ON + "[data-ias-a=title-letterbox][data-ias-i=subtle]:not(.ias-in) .ias-tc-media{clip-path:inset(8% 0 8% 0)}",
    ON + "[data-ias-a=title-letterbox][data-ias-i=dramatic]:not(.ias-in) .ias-tc-media{clip-path:inset(22% 0 22% 0)}",
    ON + "[data-ias-a=title-letterbox].ias-in .ias-tc-media{clip-path:inset(0 0 0 0)}",
    ON + "[data-ias-a=title-letterbox]:not(.ias-in) .ias-tc-inner>*{opacity:0}",
    ON + "[data-ias-a=title-wipe]{--ias-dur:.6s;--ias-ease:cubic-bezier(.8,0,.2,1)}",
    ON + "[data-ias-a=title-wipe]:not(.ias-in) .ias-tc-headline{clip-path:inset(0 100% 0 0)}",
    ON + "[data-ias-a=title-wipe].ias-in .ias-tc-headline{clip-path:inset(0 0 0 0)}",
    ON + "[data-ias-a=title-wipe]:not(.ias-in) .ias-tc-inner>:not(.ias-tc-headline){opacity:0;transform:translate3d(calc(var(--ias-dist)*-1.5),0,0)}",
    ON + "[data-ias-a=title-lines]{--ias-dist:.6em;--ias-dur:.55s;--ias-ease:cubic-bezier(.7,0,.2,1)}",
    ON + "[data-ias-a=title-lines]:not(.ias-in) .ias-tc-inner>*{clip-path:inset(0 0 100% 0);transform:translate3d(0,var(--ias-dist),0)}",
    ON + "[data-ias-a=title-lines].ias-in .ias-tc-inner>*{clip-path:inset(-10% -10% -10% -10%)}",
    /* the change between sections: opacity only, so sticky and pinned children keep working */
    ON + "[data-ias-a=sec-fade]," + ON + "[data-ias-a=sec-dissolve]{transition:opacity calc(var(--ias-dur)*var(--ias-sp,1)) ease var(--ias-delay,0ms)}",
    ON + "[data-ias-a=sec-fade]{--ias-dur:.9s}" + ON + "[data-ias-a=sec-dissolve]{--ias-dur:1.8s}" + ON + "[data-ias-a=sec-dissolve][data-ias-i=dramatic]{--ias-dur:2.6s}" + ON + "[data-ias-a=sec-dissolve][data-ias-i=subtle]{--ias-dur:1.2s}",
    ON + "[data-ias-a=sec-fade]:not(.ias-in)," + ON + "[data-ias-a=sec-dissolve]:not(.ias-in){opacity:0}",
    ON + "[data-ias-a=sec-fade][data-ias-i=subtle]:not(.ias-in){opacity:.25}",
    /* 3D caption cards (.text-overlay, opacity driven by the 3D player): a settle while they become .visible.
       translate / scale are separate from the card's own transform (its position), so docking is untouched. */
    "html.ias-anim-on[data-ias-cap] .text-overlay{--ias-cd:14px;transition:translate calc(.7s*var(--ias-sp,1)) cubic-bezier(.2,.7,.2,1),scale calc(.8s*var(--ias-sp,1)) cubic-bezier(.2,.7,.2,1),clip-path calc(.55s*var(--ias-sp,1)) cubic-bezier(.8,0,.2,1)}",
    "html.ias-anim-on[data-ias-cap-i=subtle] .text-overlay{--ias-cd:8px}html.ias-anim-on[data-ias-cap-i=dramatic] .text-overlay{--ias-cd:28px}",
    "html.ias-anim-on[data-ias-cap=cap-rise] .text-overlay:not(.visible){translate:0 var(--ias-cd)}",
    "html.ias-anim-on[data-ias-cap=cap-slide] .text-overlay:not(.visible){translate:calc(var(--ias-cd)*-2) 0}",
    "html.ias-anim-on[data-ias-cap=cap-scale] .text-overlay:not(.visible){scale:.95}",
    "html.ias-anim-on[data-ias-cap=cap-wipe] .text-overlay:not(.visible){clip-path:inset(0 100% 0 0 round 12px)}",
    "html.ias-anim-on[data-ias-cap=cap-wipe] .text-overlay.visible{clip-path:inset(0 0 0 0 round 0)}",
    /* words / lines / typewriter */
    "[data-ias-a=word-by-word] .ias-w,[data-ias-a=line-by-line] .ias-w{display:inline-block}",
    ON + "[data-ias-a=word-by-word] .ias-w," + ON + "[data-ias-a=line-by-line] .ias-w{transition:opacity calc(.45s*var(--ias-sp,1)) ease,transform calc(.6s*var(--ias-sp,1)) cubic-bezier(.2,.7,.2,1)}",
    ON + "[data-ias-a=word-by-word]:not(.ias-in) .ias-w," + ON + "[data-ias-a=line-by-line]:not(.ias-in) .ias-w{opacity:0;transform:translate3d(0,.55em,0)}",
    ON + "[data-ias-i=subtle]:not(.ias-in) .ias-w{transform:translate3d(0,.25em,0)}",
    ON + "[data-ias-i=dramatic]:not(.ias-in) .ias-w{transform:translate3d(0,1.1em,0) rotate(2deg)}",
    ON + "[data-ias-a=typewriter] .ias-c{transition:opacity 0s linear}",
    ON + "[data-ias-a=typewriter]:not(.ias-in) .ias-c{opacity:0}",
    ON + "[data-ias-a=typewriter].ias-in .ias-c{animation:ias-caret var(--ias-cs,30ms) steps(1,end) 1 backwards}",
    "@keyframes ias-caret{0%,100%{box-shadow:2px 0 0 0 currentColor}}",
    /* highlights (also styled without JS) */
    ".article-section mark,.article-section [data-highlight]{--ias-hl:var(--ias-brand-highlight,color-mix(in srgb,var(--ias-brand-accent,rgb(255,206,72)) 45%,transparent));color:inherit;background-color:transparent;background-image:linear-gradient(var(--ias-hl),var(--ias-hl));background-repeat:no-repeat;background-position:0 100%;background-size:100% 100%;padding:0 .12em;border-radius:.15em}",
    ".article-section [data-ias-a=highlight-sweep][data-ias-i=subtle]{background-size:100% .42em}",
    ON + "[data-ias-a=highlight-sweep]{transition:background-size calc(1s*var(--ias-sp,1)) cubic-bezier(.6,.1,.2,1) var(--ias-delay,0ms)}",
    ON + "[data-ias-a=highlight-sweep][data-ias-i=dramatic]{--ias-hl:var(--ias-brand-highlight,color-mix(in srgb,var(--ias-brand-accent,rgb(255,190,40)) 65%,transparent));transition-duration:calc(1.4s*var(--ias-sp,1))}",
    ON + "[data-ias-a=highlight-sweep][data-ias-d=left]{background-position:100% 100%}",
    ON + "[data-ias-a=highlight-sweep]:not(.ias-in){background-size:0% 100%}",
    ON + "[data-ias-a=highlight-sweep][data-ias-i=subtle]:not(.ias-in){background-size:0% .42em}",
    /* images */
    ".ias-media{display:block;overflow:hidden;border-radius:8px;margin:30px 0}",
    ".ias-media>img{display:block;margin:0!important;border-radius:0!important}",
    ON + "[data-ias-a=slow-zoom]>img{transform-origin:50% 50%;transition:transform 12s cubic-bezier(.25,.1,.25,1) var(--ias-delay,0ms)}",
    ON + "[data-ias-a=slow-zoom][data-ias-i=subtle]>img{transition-duration:14s}",
    ON + "[data-ias-a=slow-zoom][data-ias-i=dramatic]>img{transition-duration:10s}",
    ON + "[data-ias-a=slow-zoom][data-ias-d=left]>img{transform-origin:0 50%}",
    ON + "[data-ias-a=slow-zoom][data-ias-d=right]>img{transform-origin:100% 50%}",
    ON + "[data-ias-a=slow-zoom][data-ias-d=up]>img{transform-origin:50% 0}",
    ON + "[data-ias-a=slow-zoom][data-ias-d=down]>img{transform-origin:50% 100%}",
    ON + "[data-ias-a=slow-zoom].ias-in>img{transform:scale(1.12)}",
    ON + "[data-ias-a=slow-zoom][data-ias-i=subtle].ias-in>img{transform:scale(1.05)}",
    ON + "[data-ias-a=slow-zoom][data-ias-i=dramatic].ias-in>img{transform:scale(1.25)}",
    ON + "[data-ias-a=parallax]>img{transform:scale(1.2);will-change:transform}",
    "@keyframes ias-px{from{transform:translate3d(0,calc(var(--ias-pxd,9%)*-1),0) scale(1.2)}to{transform:translate3d(0,var(--ias-pxd,9%),0) scale(1.2)}}",
    "@keyframes ias-px-r{from{transform:translate3d(0,var(--ias-pxd,9%),0) scale(1.2)}to{transform:translate3d(0,calc(var(--ias-pxd,9%)*-1),0) scale(1.2)}}",
    "@supports (animation-timeline: view()){html.ias-anim-on.ias-sda [data-ias-a=parallax]>img{animation:ias-px linear both;animation-timeline:view();animation-range:cover 0% cover 100%}html.ias-anim-on.ias-sda [data-ias-a=parallax][data-ias-d=down]>img{animation-name:ias-px-r}}",
    ".ias-pin{position:sticky;top:max(16px,8vh);z-index:0}",
    ".ias-over{position:relative;z-index:1;background:var(--ias-over-bg,rgba(255,255,255,.94));box-shadow:0 0 0 .8em var(--ias-over-bg,rgba(255,255,255,.94));border-radius:2px}",
    ".ias-now,.ias-now *,.ias-now>img{transition:none!important;animation:none!important}",
    /* colour shift backdrop */
    ".ias-cs-bg{position:fixed;inset:0;z-index:0;pointer-events:none;opacity:0;transition:opacity .6s ease,background-color .9s ease}",
    ".ias-cs-bg[data-ias-i=subtle]{transition-duration:.6s,1.4s}.ias-cs-bg[data-ias-i=dramatic]{transition-duration:.4s,.5s}",
    ".ias-cs-bg.on{opacity:1}",
    "html.ias-anim-js .article-section.ias-cs{background:transparent!important}",
    /* dark sections (layouts on dark backgrounds) */
    ".ias-dark,.ias-dark .article-content h2,.ias-dark .article-content h3,.ias-dark .article-content p,.ias-dark .article-content li,.ias-dark figcaption{color:#f3efe7!important}",
    ".ias-dark .ias-stat,.ias-dark .ias-step-card{background:rgba(255,255,255,.08);box-shadow:none}",
    /* pull quote */
    ".ias-pq{position:relative;margin:0 auto;text-align:center;max-width:900px}",
    ".ias-pq::before{content:'\\201C';display:block;font:700 5em/.6 " + DISPLAY + ";color:" + ACC + ";margin-bottom:.15em}",
    ".ias-pq blockquote{margin:0;font-family:" + DISPLAY + ";font-size:clamp(1.5em,3.3vw,2.5em);line-height:1.28;font-style:italic;color:inherit}",
    ".article-content .ias-pq blockquote p{font-size:1em;color:inherit;margin:0 0 .4em}",
    ".ias-pq-attr{margin-top:22px;font:600 .82em/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#718096}",
    ".ias-pq-attr .ias-pq-role{display:block;font-weight:400;letter-spacing:.06em;text-transform:none;margin-top:4px}",
    ON + ".ias-pq[data-ias-a=pull-quote]:not(.ias-pq-done) blockquote{opacity:0}",
    ON + ".ias-pq[data-ias-a=pull-quote]:not(.ias-in) .ias-pq-attr{opacity:0;transform:translate3d(0,10px,0)}",
    ON + ".ias-pq[data-ias-a=pull-quote].ias-in .ias-pq-attr{transition-delay:calc(var(--ias-delay,0ms) + .8s)}",
    ON + ".ias-pq[data-ias-a=pull-quote]::before{transition:opacity .6s ease var(--ias-delay,0ms),transform .8s var(--ias-ease) var(--ias-delay,0ms)}",
    ON + ".ias-pq[data-ias-a=pull-quote]:not(.ias-in)::before{opacity:0;transform:scale(.6)}",
    ".ias-pq-ghost{z-index:1}",
    /* chapter card */
    ".article-content.ias-chapter{text-align:center;max-width:960px}",
    ".article-content .ias-chapter-kicker{font:700 max(.82em,14px)/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:" + ACC + ";margin:0}",
    ".article-content .ias-chapter-title{font-family:" + DISPLAY + ";font-size:clamp(2.4em,6.4vw,5em);line-height:1.04;margin:.25em 0 0}",
    ".ias-chapter-rule{display:block;width:64px;height:3px;background:" + ACC + ";margin:26px auto}",
    ".article-content .ias-chapter-sub{font-size:1.35em;font-style:italic;margin:0 auto;max-width:640px}",
    ".ias-chapter-body{margin-top:24px;text-align:left}",
    /* stats */
    ".ias-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:20px;margin-top:28px}",
    ".ias-stat{background:rgba(255,255,255,.78);border-radius:14px;padding:24px 18px;text-align:center;box-shadow:0 1px 0 rgba(0,0,0,.06),0 8px 24px rgba(0,0,0,.06)}",
    ".ias-stat-num{font:700 clamp(2em,4.6vw,3.1em)/1.1 " + DISPLAY + ";color:" + ACC + ";font-variant-numeric:tabular-nums}",
    ".article-content .ias-stat-label{font-size:1em;margin:8px 0 0;color:inherit;opacity:.85}",
    ".ias-ring-wrap{display:grid;place-items:center;width:136px;height:136px;margin:0 auto 6px}",
    ".ias-ring-wrap>*{grid-area:1/1}",
    ".ias-ring-wrap .ias-stat-num{font-size:1.9em}",
    ".ias-ring{width:136px;height:136px;display:block}",
    ".ias-ring circle{fill:none;stroke-width:10}",
    ".ias-ring-bg{stroke:rgba(127,127,127,.18)}",
    ".ias-ring-fg{stroke:" + ACC + ";stroke-linecap:round;stroke-dasharray:100 100;stroke-dashoffset:calc(100 - var(--p,0));transform:rotate(-90deg);transform-origin:60px 60px}",
    ON + ".ias-ring-fg{transition:stroke-dashoffset calc(1.6s*var(--ias-sp,1)) cubic-bezier(.2,.7,.2,1) var(--ias-delay,0ms)}",
    ON + ".ias-stat[data-ias-num]:not(.ias-num-in) .ias-ring-fg{stroke-dashoffset:100}",
    ".ias-bar{height:10px;border-radius:99px;background:rgba(127,127,127,.18);overflow:hidden;margin:14px 0 4px}",
    ".ias-bar>i{display:block;height:100%;width:calc(var(--p,0)*1%);background:" + ACC + ";border-radius:inherit;transform-origin:0 50%}",
    ON + ".ias-bar>i{transition:transform calc(1.4s*var(--ias-sp,1)) cubic-bezier(.2,.7,.2,1) var(--ias-delay,0ms)}",
    ON + ".ias-stat[data-ias-num]:not(.ias-num-in) .ias-bar>i{transform:scaleX(0)}",
    /* gallery strip */
    ".article-section.ias-hs{display:block;padding:80px 0}",
    ".ias-hs-head{margin:0 auto 24px;padding:0 20px}",
    ".ias-hs-track{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;padding:8px 20px 20px;scrollbar-width:thin;outline-offset:-3px}",
    ".ias-hs-track:focus-visible{outline:3px solid #2e8c99}",
    ".ias-hs-card{flex:0 0 min(78vw,440px);scroll-snap-align:start;margin:0}",
    ".ias-hs-card img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;display:block;margin:0;background:rgba(127,127,127,.15)}",
    ".ias-hs-card figcaption{font-size:.98em;line-height:1.45;margin-top:10px;opacity:.85}",
    ".article-section.ias-hs.ias-hs-pinned{padding:0}",
    ".ias-hs.ias-hs-pinned .ias-hs-pin{position:sticky;top:0;height:100vh;height:100dvh;overflow:hidden;display:flex;flex-direction:column;justify-content:center}",
    ".ias-hs.ias-hs-pinned .ias-hs-track{overflow:visible;scroll-snap-type:none;will-change:transform;padding-left:max(20px,calc((100vw - 1200px)/2))}",
    ".ias-hs.ias-hs-pinned .ias-hs-head{max-width:1200px;width:100%}",
    /* before / after */
    ".ias-ba{margin:24px 0 0}",
    ".ias-ba-stage{display:grid;grid-template-columns:1fr 1fr;gap:12px;position:relative}",
    ".ias-ba-b,.ias-ba-a{position:relative;margin:0}",
    ".article-content .ias-ba img{width:100%;height:auto;display:block;margin:0;border-radius:8px}",
    ".ias-ba-lbl{position:absolute;top:10px;left:10px;background:rgba(27,26,23,.78);color:#fff;font:600 12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;letter-spacing:.08em;text-transform:uppercase;padding:6px 9px;border-radius:99px;pointer-events:none}",
    ".ias-ba-range,.ias-ba-handle{display:none}",
    ".ias-ba figcaption{margin-top:10px;font-size:.95em;opacity:.85;text-align:center}",
    "html.ias-anim-js .ias-ba-stage{display:block;border-radius:10px;overflow:hidden;touch-action:pan-y}",
    "html.ias-anim-js .ias-ba-a{position:absolute;inset:0;clip-path:inset(0 0 0 var(--pos,50%))}",
    "html.ias-anim-js .article-content .ias-ba img{border-radius:0}",
    "html.ias-anim-js .ias-ba-a img{width:100%;height:100%;object-fit:cover}",
    "html.ias-anim-js .ias-ba-a .ias-ba-lbl{left:auto;right:10px}",
    "html.ias-anim-js .ias-ba-range{display:block;position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;z-index:3;-webkit-appearance:none;appearance:none}",
    "html.ias-anim-js .ias-ba-handle{display:block;position:absolute;top:0;bottom:0;left:var(--pos,50%);width:3px;margin-left:-1.5px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.2);z-index:2;pointer-events:none}",
    ".ias-ba-handle::after{content:'\\2039\\00a0\\203A';position:absolute;top:50%;left:50%;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:#fff;color:#1b1a17;font:700 20px/44px Georgia,serif;text-align:center;box-shadow:0 2px 12px rgba(0,0,0,.3)}",
    "html.ias-anim-js .ias-ba-range:focus-visible~.ias-ba-handle::after{outline:3px solid #2e8c99;outline-offset:2px}",
    /* sticky split */
    ".article-section.ias-split{display:block;padding:0 20px}",
    ".ias-split-in{max-width:1200px;margin:0 auto;display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:start}",
    ".ias-split[data-side=right] .ias-split-media{order:2}",
    ".ias-split-media{padding:80px 0}",
    ".ias-split-frame img{width:100%;border-radius:10px;display:block;margin:0 0 16px}",
    ".ias-split-steps{padding:80px 0}",
    ".ias-step{margin:0 0 32px}",
    ".ias-step-card{background:rgba(255,255,255,.88);border-radius:12px;padding:22px 26px;box-shadow:0 8px 28px rgba(0,0,0,.08)}",
    ".article-content.ias-step-card p:last-child{margin-bottom:0}",
    "html.ias-anim-js .ias-split-media{position:sticky;top:0;height:100vh;height:100dvh;padding:0;display:flex;align-items:center;z-index:2}",
    "html.ias-anim-js .ias-split-frame{position:relative;width:100%;height:min(76vh,680px)}",
    "html.ias-anim-js .ias-split-frame img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;margin:0;opacity:0;transition:opacity .7s ease}",
    "html.ias-anim-js .ias-split-frame img.is-active{opacity:1}",
    "html.ias-anim-js .ias-split-steps{padding:35vh 0 45vh}",
    "html.ias-anim-js .ias-step{min-height:75vh;display:flex;align-items:center;margin:0}",
    "html.ias-anim-js .ias-step-card{transition:opacity .4s ease}",
    "html.ias-anim-js .ias-step:not(.is-active) .ias-step-card{opacity:.78}", /* readability: muted, never below 4.5:1 contrast */
    "@media (max-width:767px){.ias-split-in{display:block}.ias-split-media{padding:40px 0 0}html.ias-anim-js .ias-split-media{height:46vh;height:46dvh;background:var(--ias-sec-bg,#fff);align-items:stretch;padding:8px 0}html.ias-anim-js .ias-split-frame{height:100%}html.ias-anim-js .ias-split-steps{padding:10vh 0 30vh}html.ias-anim-js .ias-step{min-height:60vh}}",
    /* sticky split, full width (2D versions of 3D sections): picture pinned behind the caption cards */
    ".article-section.ias-split[data-side=full]{padding:0}",
    ".ias-split[data-side=full] .ias-split-in{display:block;max-width:none}",
    ".ias-split[data-side=full] .ias-split-media{padding:0}",
    ".ias-split[data-side=full] .ias-split-frame img{border-radius:0;margin:0}",
    ".ias-split[data-side=full] .ias-split-steps{padding:24px 16px}",
    ".ias-split[data-side=full] .ias-step{max-width:440px;margin:0 auto 24px}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-split-media{position:sticky;top:0;height:100vh;height:100dvh;padding:0;background:var(--ias-sec-bg,#111);z-index:1}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-split-frame{height:100%}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-split-frame img{object-fit:cover}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-split-frame img.ias-fit-contain{object-fit:contain;top:3vh;left:3vw;width:calc(100% - 6vw);height:calc(100% - 6vh)}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-split-steps{position:relative;z-index:3;margin-top:-100vh;margin-top:-100dvh;padding:70vh 0 40vh;pointer-events:none}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-step{min-height:95vh;align-items:flex-start;max-width:none;margin:0;padding:0 max(5vw,24px)}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-step-card{max-width:420px;pointer-events:auto;background:var(--ias-card-bg,rgba(255,255,255,.94));box-shadow:0 8px 28px rgba(0,0,0,.18)}",
    "html.ias-anim-js .ias-split[data-side=full][data-dock=right] .ias-step{justify-content:flex-end}",
    "html.ias-anim-js .ias-split[data-side=full] .ias-step:not(.is-active) .ias-step-card{opacity:1}",
    ".ias-split[data-side=full] .ias-step-card{color:var(--ias-card-ink,#1b1a17)}",
    ".ias-split[data-side=full] .ias-step-card h2,.ias-split[data-side=full] .ias-step-card h3,.ias-split[data-side=full] .ias-step-card p,.ias-split[data-side=full] .ias-step-card li{color:var(--ias-card-ink,#1b1a17)!important}",
    "@media (min-width:900px){html.ias-anim-js .ias-split[data-side=full][data-dock=left] .ias-split-frame img.ias-fit-contain{left:calc(max(5vw,24px) + 460px);width:calc(100% - max(5vw,24px) - 460px - 3vw)}html.ias-anim-js .ias-split[data-side=full][data-dock=right] .ias-split-frame img.ias-fit-contain{width:calc(100% - max(5vw,24px) - 460px - 3vw)}}",
    "@media (max-width:767px){html.ias-anim-js .ias-split[data-side=full] .ias-split-media{height:100vh;height:100dvh;padding:0;align-items:center}html.ias-anim-js .ias-split[data-side=full] .ias-split-frame img.ias-fit-contain{top:2vh;left:8px;width:calc(100% - 16px);height:calc(100% - 4vh)}html.ias-anim-js .ias-split[data-side=full] .ias-split-steps{padding:75vh 0 40vh}html.ias-anim-js .ias-split[data-side=full] .ias-step{min-height:90vh;padding:0 16px;justify-content:center}html.ias-anim-js .ias-split[data-side=full] .ias-step-card{max-width:none;width:100%;padding:18px 20px}}",
    "@media print{" + ON + "[data-ias-a]," + ON + "[data-ias-a] .ias-tc-inner>*," + ON + "[data-ias-a] .ias-tc-media{opacity:1!important;transform:none!important;clip-path:none!important}.ias-cs-bg{display:none}}",
  ].join("\n");

  /* ═════════════════════════ editor side ═════════════════════════ */
  function AS() {
    try {
      // eslint-disable-next-line no-undef
      return typeof articleStructure !== "undefined" && articleStructure ? articleStructure : null;
    } catch (e) {
      return null;
    }
  }
  function sections() {
    var a = AS();
    return (a && a.sections) || [];
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) {
    u = String(u == null ? "" : u).trim();
    if (/^(javascript|vbscript):/i.test(u.replace(/\s+/g, "")) || /^data:(?!image\/)/i.test(u)) return "";
    return u;
  }
  function cssColor(c) {
    c = String(c || "").trim();
    return /^#[0-9a-f]{3,8}$/i.test(c) || /^(rgb|hsl)a?\([\d\s.,%]+\)$/i.test(c) || /^[a-z]{3,20}$/i.test(c) ? c : "";
  }
  function isDark(c) {
    var m = /^#([0-9a-f]{6}|[0-9a-f]{3})(?:[0-9a-f]{2}|[0-9a-f])?$/i.exec(String(c || "").trim());
    if (!m) return false;
    var h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
    var r = parseInt(h.substr(0, 2), 16) / 255, g = parseInt(h.substr(2, 2), 16) / 255, b = parseInt(h.substr(4, 2), 16) / 255;
    var lin = function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) < 0.22;
  }
  function hasContent(html) {
    var s = String(html || "");
    if (/<(img|video|iframe|svg|table)\b/i.test(s)) return true;
    return /\S/.test(s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " "));
  }
  function paragraphs(text) {
    return String(text || "")
      .split(/\n{2,}|\r\n\r\n/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean)
      .map(function (p) { return "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>"; })
      .join("");
  }
  function toHtml(v) {
    v = String(v == null ? "" : v);
    return /<[a-z][\s\S]*>/i.test(v) ? v : paragraphs(v);
  }
  function getPath(o, path) {
    return String(path).split(".").reduce(function (a, k) { return a == null ? undefined : a[k]; }, o);
  }
  function setPath(o, path, v) {
    var ks = String(path).split(".");
    var cur = o;
    for (var i = 0; i < ks.length - 1; i++) {
      if (!cur[ks[i]] || typeof cur[ks[i]] !== "object") cur[ks[i]] = {};
      cur = cur[ks[i]];
    }
    cur[ks[ks.length - 1]] = v;
  }

  function normAnim(a) {
    if (a == null || a === "") return null;
    if (typeof a === "string") a = { preset: a };
    if (typeof a !== "object") return null;
    var o = {};
    var p = String(a.preset || "");
    if (p && p !== "none" && !PRESETS[p]) {
      console.warn('[IAS_ANIMATE] unknown preset "' + p + '"');
      p = "";
    }
    o.preset = p;
    o.intensity = INTENSITIES.indexOf(a.intensity) >= 0 ? a.intensity : "normal";
    if (a.direction && DIR_LABEL[a.direction]) o.direction = a.direction;
    if (a.stagger !== undefined && a.stagger !== null && a.stagger !== "" && isFinite(+a.stagger)) o.stagger = Math.max(0, Math.min(2000, Math.round(+a.stagger)));
    // a whole style for this section only ("" = use the article style)
    var st = styleId(a.style);
    if (st) o.style = st;
    if (!o.preset && o.intensity === "normal" && !o.direction && o.stagger === undefined && !o.style) return null;
    return o;
  }
  function animAttr(sec) {
    var a = sec && sec.anim;
    if (!a || typeof a !== "object") return "";
    var v = [a.preset || "", a.intensity || "", a.direction || "", a.stagger != null && a.stagger !== "" ? a.stagger : ""].join("|");
    var st = styleId(a.style);
    if (st) v += "|" + st;
    if (v === "|||") return "";
    return ' data-ias-anim="' + esc(v) + '"';
  }
  function attrs(sec) {
    var s = animAttr(sec);
    if (s && sec.anim && sec.anim.preset === "color-shift") {
      var c = cssColor(sec.bgColor);
      if (c) s += ' data-ias-bg="' + esc(c) + '"';
    }
    return s;
  }

  /* ── number formatting shared by export markup and editor ── */
  function numInfo(it) {
    var raw = it.value != null ? String(it.value) : "0";
    var val = parseFloat(raw.replace(/[^0-9.eE+\-]/g, ""));
    if (!isFinite(val)) val = 0;
    var dec = it.decimals != null && it.decimals !== "" ? Math.max(0, Math.min(6, parseInt(it.decimals, 10) || 0)) : ((raw.split(".")[1] || "").replace(/\D/g, "").length);
    var loc = it.locale || "en-US";
    var txt;
    try {
      txt = new Intl.NumberFormat(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(val);
    } catch (e) {
      txt = val.toFixed(dec);
    }
    return { val: val, dec: dec, loc: loc, text: (it.prefix || "") + txt + (it.suffix || "") };
  }
  function countSpan(it, cls) {
    var n = numInfo(it);
    return (
      '<span class="ias-count' + (cls ? " " + cls : "") + '" data-count="' + esc(n.val) + '" data-decimals="' + n.dec + '" data-locale="' + esc(n.loc) + '"' +
      (it.prefix ? ' data-prefix="' + esc(it.prefix) + '"' : "") + (it.suffix ? ' data-suffix="' + esc(it.suffix) + '"' : "") + ">" + esc(n.text) + "</span>"
    );
  }

  // default words the studio writes into the article follow the article language (D2)
  function L(s) {
    try { return IAS.articleLang && IAS.articleLang.t ? IAS.articleLang.t(s) : s; } catch (e) { return s; }
  }

  /* ── export markup for text sections ── */
  function renderArticleSection(section, index) {
    if (!section || section.type !== "article") return null;
    var layout = section.layout && LAYOUTS[section.layout] && section.layout !== "" ? section.layout : "";
    var at = attrs(section);
    var bgRaw = section.bgColor || "#ffffff";
    // plain sections use the export's own markup, except on dark backgrounds,
    // which need .ias-dark so their text turns light
    if (!layout && !at && !isDark(bgRaw)) return null;
    var mh = Math.max(10, parseInt(section.minHeight, 10) || 100);
    var title = section.title || "";
    var content = hasContent(section.content) ? section.content : "";
    if (!layout) {
      return (
        "\n    <!-- Article Section " + (index + 1) + " -->\n" +
        '    <section class="article-section' + (isDark(bgRaw) ? " ias-dark" : "") + '" style="min-height: ' + mh + "vh; background: " + bgRaw + ';"' + at + ">\n" +
        '        <div class="article-content">\n            <h2>' + esc(title) + "</h2>\n            " + (section.content || "") + "\n        </div>\n    </section>\n"
      );
    }
    var bg = cssColor(bgRaw) || "#ffffff";
    var d = section.data && typeof section.data === "object" ? section.data : {};
    var cls = "article-section ias-l-" + layout + (isDark(bg) ? " ias-dark" : "");
    var style = "min-height: " + mh + "vh; background: " + bg + "; --ias-sec-bg: " + bg + ";";
    var h2 = title ? "<h2>" + esc(title) + "</h2>" : "";
    var body = "";
    var extraAttr = "";
    if (layout === "quote") {
      var q = String(d.quote || "").trim();
      body =
        '<div class="article-content">' + h2 +
        '<figure class="ias-pq"><blockquote>' + (paragraphs(q) || "<p></p>") + "</blockquote>" +
        (d.attribution || d.role
          ? '<figcaption class="ias-pq-attr">' + (d.attribution ? '<span class="ias-pq-name">' + esc(d.attribution) + "</span>" : "") + (d.role ? '<span class="ias-pq-role">' + esc(d.role) + "</span>" : "") + "</figcaption>"
          : "") +
        "</figure>" + content + "</div>";
    } else if (layout === "chapter") {
      body =
        '<div class="article-content ias-chapter">' +
        (d.kicker ? '<p class="ias-chapter-kicker">' + esc(d.kicker) + "</p>" : "") +
        '<h2 class="ias-chapter-title">' + esc(title) + "</h2>" +
        '<span class="ias-chapter-rule" aria-hidden="true"></span>' +
        (d.subtitle ? '<p class="ias-chapter-sub">' + esc(d.subtitle) + "</p>" : "") +
        (content ? '<div class="ias-chapter-body">' + content + "</div>" : "") +
        "</div>";
    } else if (layout === "stats" && d.style && d.style !== "callout" && IAS.blocks2d && typeof IAS.blocks2d.numbers === "function" && (IAS.blocks2d.numberStyles || []).indexOf(d.style) > 0) {
      // "By the numbers" styles (ias-2d-blocks.js renders, NUM_CSS styles; the default stats cards stay as they were)
      body = '<div class="article-content">' + h2 + content + IAS.blocks2d.numbers(d, "stats", "ias-ns-" + index + "-") + "</div>";
    } else if (layout === "stats") {
      var defDisp = section.anim && section.anim.preset === "progress-ring" ? "ring" : section.anim && section.anim.preset === "bar-grow" ? "bar" : "card";
      var cards = (Array.isArray(d.items) ? d.items : []).map(function (it) {
        it = it || {};
        var disp = it.display === "ring" || it.display === "bar" || it.display === "card" ? it.display : defDisp;
        var n = numInfo(it);
        var max = +it.max > 0 ? +it.max : 100;
        var p = Math.max(0, Math.min(100, (n.val / max) * 100));
        p = Math.round(p * 10) / 10;
        var num = '<div class="ias-stat-num">' + (d.count === false ? "<span>" + esc(n.text) + "</span>" : countSpan(it)) + "</div>";
        var viz = num;
        if (disp === "ring") {
          viz =
            '<div class="ias-ring-wrap"><svg class="ias-ring" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="ias-ring-bg" cx="60" cy="60" r="52"/>' +
            '<circle class="ias-ring-fg" cx="60" cy="60" r="52" pathLength="100" style="--p:' + p + '"/></svg>' + num + "</div>";
        } else if (disp === "bar") {
          viz = num + '<div class="ias-bar" aria-hidden="true"><i style="--p:' + p + '"></i></div>';
        }
        return '<div class="ias-stat" role="listitem" data-display="' + disp + '">' + viz + (it.label ? '<p class="ias-stat-label">' + esc(it.label) + "</p>" : "") + "</div>";
      });
      var srcTxt = d.source != null ? String(d.source).replace(/<[^>]*>/g, "").trim() : "";
      var srcLine = srcTxt ? '<p class="ias-stats-src" style="font-size:14px;line-height:1.4;opacity:.75;margin:14px 0 0">' + esc(/^(source|sources|data|fuente|fuentes|datos|fonte|fontes|dados)\b/i.test(srcTxt) ? srcTxt : L("Source: ") + srcTxt) + "</p>" : "";
      body = '<div class="article-content">' + h2 + content + '<div class="ias-stats" role="list">' + cards.join("") + "</div>" + srcLine + "</div>";
    } else if (layout === "gallery-strip") {
      cls += " ias-hs";
      var figs = (Array.isArray(d.items) ? d.items : []).map(function (it) {
        it = it || {};
        var src = safeUrl(it.src || it.url);
        if (!src) return "";
        return (
          '<figure class="ias-hs-card" role="listitem"><img src="' + esc(src) + '" alt="' + esc(it.alt || it.caption || "") + '" loading="lazy" decoding="async">' +
          (it.caption ? "<figcaption>" + esc(it.caption) + "</figcaption>" : "") + "</figure>"
        );
      });
      body =
        '<div class="ias-hs-pin">' + (h2 || content ? '<div class="article-content ias-hs-head">' + h2 + content + "</div>" : "") +
        '<div class="ias-hs-track" role="list" tabindex="0" aria-label="' + esc((title || L("Gallery")) + ": " + L("use the arrow keys or scroll sideways")) + '">' + figs.join("") + "</div></div>";
    } else if (layout === "before-after") {
      var bf = d.before || {}, af = d.after || {};
      var start = Math.max(0, Math.min(100, isFinite(+d.start) && d.start !== "" && d.start != null ? +d.start : 50));
      var bl = bf.label || L("Before"), al = af.label || L("After");
      body =
        '<div class="article-content">' + h2 + content +
        '<figure class="ias-ba" data-start="' + start + '" style="--pos:' + start + '%"><div class="ias-ba-stage">' +
        '<div class="ias-ba-b"><img src="' + esc(safeUrl(bf.src || bf.url)) + '" alt="' + esc(bf.alt || bl) + '"><span class="ias-ba-lbl" aria-hidden="true">' + esc(bl) + "</span></div>" +
        '<div class="ias-ba-a"><img src="' + esc(safeUrl(af.src || af.url)) + '" alt="' + esc(af.alt || al) + '"><span class="ias-ba-lbl" aria-hidden="true">' + esc(al) + "</span></div>" +
        '<input class="ias-ba-range" type="range" min="0" max="100" step="1" value="' + start + '" aria-label="' + esc(L("Compare") + " " + bl + " " + L("and") + " " + al + ": " + L("move to reveal more of either image")) + '">' +
        '<span class="ias-ba-handle" aria-hidden="true"></span></div>' +
        (d.caption ? "<figcaption>" + esc(d.caption) + "</figcaption>" : "") + "</figure></div>";
    } else if (layout === "sticky-split") {
      cls += " ias-split";
      // side "full" (2D versions of 3D sections, templates/article2d.js): one full-width picture
      // pinned behind the captions; data.dock "left" | "right" places the caption cards
      var side = d.side === "right" ? "right" : d.side === "full" ? "full" : "left";
      extraAttr = ' data-side="' + side + '"' + (side === "full" ? ' data-dock="' + (d.dock === "right" ? "right" : "left") + '"' : "");
      // caption card colours of the 3D version (data.card = {bg, ink}: CSS colours)
      var cardOk = function (c) { return /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\))$/i.test(String(c || "").trim()); };
      if (side === "full" && d.card && cardOk(d.card.bg)) style += " --ias-card-bg: " + String(d.card.bg).trim() + ";";
      if (side === "full" && d.card && cardOk(d.card.ink)) style += " --ias-card-ink: " + String(d.card.ink).trim() + ";";
      var media = d.media || {};
      var imgs = [];
      var imgAlt = [];
      var imgFit = [];
      var imgPhone = []; // optional phone copy (srcPhone, e.g. a portrait chart): <picture> source
      var addImg = function (src, alt, fit, phone) {
        src = safeUrl(src);
        if (!src) return imgs.length ? imgs.length - 1 : -1;
        var k = imgs.indexOf(src);
        if (k >= 0) return k;
        imgs.push(src);
        imgAlt.push(alt || "");
        imgFit.push(fit === "contain");
        imgPhone.push(safeUrl(phone));
        return imgs.length - 1;
      };
      // the phone copy only belongs to the picture it was made for (phoneOf): a swapped picture drops it
      var phoneOf = function (x) { return x.srcPhone && (!x.phoneOf || x.phoneOf === (x.src || x.url)) ? x.srcPhone : ""; };
      var fitOf = function (x) { return x.fit && (!x.phoneOf || x.phoneOf === (x.src || x.url)) ? x.fit : ""; };
      addImg(media.src || media.url, media.alt, fitOf(media), phoneOf(media));
      var curImg = 0;
      var steps = (Array.isArray(d.steps) ? d.steps : []).map(function (st, k) {
        st = typeof st === "string" ? { html: st } : st || {};
        if (st.src || st.url) curImg = Math.max(0, addImg(st.src || st.url, st.alt, fitOf(st), phoneOf(st)));
        return '<div class="ias-step" data-step="' + k + '" data-img="' + curImg + '"><div class="ias-step-card article-content">' + toHtml(st.html != null ? st.html : st.text) + "</div></div>";
      });
      body =
        '<div class="ias-split-in"><div class="ias-split-media"><div class="ias-split-frame">' +
        imgs.map(function (src, k) {
          var tag = '<img class="ias-split-img' + (k === 0 ? " is-active" : "") + (imgFit[k] ? " ias-fit-contain" : "") + '" data-img="' + k + '" src="' + esc(src) + '" alt="' + esc(imgAlt[k]) + '"' + (k ? ' loading="lazy"' : "") + ">";
          return imgPhone[k] ? '<picture><source media="(max-width: 767px)" srcset="' + esc(imgPhone[k]) + '">' + tag + "</picture>" : tag;
        }).join("") +
        '</div></div><div class="ias-split-steps">' +
        (h2 || content ? '<div class="article-content ias-split-intro">' + h2 + content + "</div>" : "") +
        steps.join("") + "</div></div>";
    }
    return (
      "\n    <!-- Article Section " + (index + 1) + " (" + layout + ") -->\n" +
      '    <section class="' + cls + '" data-ias-layout="' + layout + '"' + extraAttr + ' style="' + style + '"' + at + ">\n        " + body + "\n    </section>\n"
    );
  }

  /* ── motion style (article-wide) ── */
  function getMotionStyle() {
    var a = AS();
    var s = sections();
    for (var i = 0; i < s.length; i++) if (s[i] && typeof s[i].motionStyle === "string" && STYLES[s[i].motionStyle]) return s[i].motionStyle;
    if (a && a.motionStyle && STYLES[a.motionStyle]) return a.motionStyle;
    return "none";
  }
  // style id from an id, a label or a common alias ("" when unknown)
  function styleId(name) {
    var n = String(name == null ? "" : name).trim().toLowerCase();
    if (!n) return "";
    if (STYLES[n]) return n;
    var alias = {
      "bold magazine": "bold", "bold feature": "bold", "calm editorial": "calm", "playful explainer": "playful", off: "none", still: "none",
      news: "newspaper", "long read": "longread", "long-read": "longread", "gentle for long reads": "longread", gentle: "longread",
      "data desk": "datadesk", "data-desk": "datadesk", data: "datadesk", cinema: "cinematic", film: "cinematic", "swiss / minimal": "swiss",
      "swiss/minimal": "swiss", minimal: "swiss", tv: "broadcast", feature: "magazine",
    };
    if (alias[n]) return alias[n];
    for (var k in STYLES) if (STYLES[k].label.toLowerCase() === n) return k;
    return "";
  }
  function setMotionStyle(name, opts) {
    var id = styleId(name == null || name === "" ? "none" : name);
    if (!id) throw new Error('Unknown motion style "' + name + '" (use ' + STYLE_ORDER.join(", ") + ")");
    name = id;
    var a = AS();
    if (a) a.motionStyle = name;
    sections().forEach(function (s) {
      if (s) s.motionStyle = name;
    });
    syncPicker();
    if (!(opts && opts.silent)) changed("Motion style");
    return name;
  }
  // Article-wide speed / intensity: stored on every section (like motionStyle); "normal" is not stored.
  function getMotionOptions() {
    var s = sections(), sp = "normal", it = "normal";
    for (var i = 0; i < s.length; i++) {
      if (s[i] && SPEEDS[s[i].motionSpeed]) { sp = s[i].motionSpeed; break; }
    }
    for (i = 0; i < s.length; i++) {
      if (s[i] && ART_INTENSITIES[s[i].motionIntensity]) { it = s[i].motionIntensity; break; }
    }
    return { speed: sp, intensity: it };
  }
  function setMotionOptions(o, opts) {
    o = o || {};
    var cur = getMotionOptions();
    var sp = o.speed == null ? cur.speed : String(o.speed).toLowerCase();
    var it = o.intensity == null ? cur.intensity : String(o.intensity).toLowerCase();
    if (sp === "slow") sp = "slower";
    if (sp === "fast") sp = "faster";
    if (it === "dramatic") it = "strong";
    if (!SPEEDS[sp]) throw new Error('Unknown animation speed "' + o.speed + '" (use slower, normal, faster)');
    if (!ART_INTENSITIES[it]) throw new Error('Unknown animation intensity "' + o.intensity + '" (use subtle, normal, strong)');
    sections().forEach(function (s) {
      if (!s) return;
      if (sp === "normal") delete s.motionSpeed; else s.motionSpeed = sp;
      if (it === "normal") delete s.motionIntensity; else s.motionIntensity = it;
    });
    syncPicker();
    if (!(opts && opts.silent)) changed("Animation " + (o.speed != null ? "speed" : "intensity"));
    return { speed: sp, intensity: it };
  }
  // copy the article-wide motion settings onto a new / edited section
  function stampMotion(t) {
    if (!t) return t;
    var ms = getMotionStyle();
    var as = AS();
    if (ms !== "none" || (as && as.motionStyle) || sections().some(function (s) { return s && s !== t && s.motionStyle; })) t.motionStyle = ms;
    var mo = getMotionOptions();
    if (mo.speed !== "normal") t.motionSpeed = mo.speed; else delete t.motionSpeed;
    if (mo.intensity !== "normal") t.motionIntensity = mo.intensity; else delete t.motionIntensity;
    return t;
  }
  function changed(label) {
    try {
      // eslint-disable-next-line no-undef
      if (typeof updateSectionsList === "function") updateSectionsList();
    } catch (e) {}
    try {
      if (IAS.history && typeof IAS.history.commit === "function") IAS.history.commit(label || "Animation");
    } catch (e) {}
    try {
      if (IAS.preview && IAS.preview.scheduleRefresh) IAS.preview.scheduleRefresh();
    } catch (e) {}
  }

  /* ── template API support ── */
  function applySectionOpts(t, opts) {
    if (!t || !opts) return t;
    if (opts.layout !== undefined && t.type === "article") {
      if (opts.layout && LAYOUTS[opts.layout]) t.layout = opts.layout;
      else delete t.layout;
    }
    if (opts.data !== undefined && t.type === "article") {
      if (opts.data && typeof opts.data === "object") t.data = JSON.parse(JSON.stringify(opts.data));
      else delete t.data;
    }
    if (opts.anim !== undefined) {
      var a = normAnim(opts.anim);
      if (a) t.anim = a;
      else delete t.anim;
    }
    var mo = getMotionOptions();
    if (mo.speed !== "normal") t.motionSpeed = mo.speed;
    if (mo.intensity !== "normal") t.motionIntensity = mo.intensity;
    var ms = getMotionStyle();
    var as = AS();
    if (as && (as.motionStyle || sections().some(function (s) { return s && s.motionStyle; }))) t.motionStyle = ms;
    return t;
  }
  // Options for addSection("text", ...) building a layout section.
  function sectionOpts(layout, o) {
    o = o || {};
    var base = { title: o.title || "", html: o.html || "", background: o.background, height: o.height || (layout === "sticky-split" || layout === "gallery-strip" ? 100 : 80), layout: layout, anim: o.anim };
    var src = function (x) { return typeof x === "string" ? { src: x } : x || {}; };
    if (layout === "quote") base.data = { quote: o.quote || o.text || "", attribution: o.attribution || o.by || "", role: o.role || "" };
    else if (layout === "stats") {
      // items keep their style fields (from, compare, of, unit, series…); "By the numbers" style + source line (2D-BLOCKS.md, Changes 3)
      base.data = { items: (o.items || o.stats || []).map(function (x) { return Object.assign({}, x); }) };
      if (typeof o.style === "string" && o.style && o.style !== "callout") base.data.style = o.style;
      if (o.source != null && String(o.source).trim()) base.data.source = String(o.source);
      if (o.count === false) base.data.count = false;
    } else if (layout === "gallery-strip") base.data = { items: (o.items || o.images || []).map(function (x) { x = src(x); return { src: x.src || x.url || "", caption: x.caption || "", alt: x.alt || "" }; }) };
    else if (layout === "before-after") base.data = { before: src(o.before), after: src(o.after), start: o.start != null ? o.start : 50, caption: o.caption || "" };
    else if (layout === "sticky-split") base.data = { media: src(o.media || o.image), side: o.side === "right" || o.side === "full" ? o.side : "left", steps: (o.steps || []).map(function (s) { return typeof s === "string" ? { html: s } : Object.assign({}, s); }) };
    else if (layout === "chapter") {
      base.data = { kicker: o.kicker || (o.number != null ? "Chapter " + o.number : ""), subtitle: o.subtitle || o.dek || "" };
      base.height = o.height || 100;
    }
    if (base.background === undefined) delete base.background;
    return base;
  }

  /* ── pacing: typewriter / word-by-word add reveal time ── */
  function pacingExtra(s) {
    var out = { words: 0, sec: 0 };
    if (!s || s.type !== "article") return out;
    var count = function (t) { var m = String(t || "").match(/\S+/g); return m ? m.length : 0; };
    var d = s.data || {};
    if (s.layout === "quote") out.words += count(d.quote) + count(d.attribution);
    else if (s.layout === "stats") (d.items || []).forEach(function (x) { out.words += 1 + count(x && x.label); });
    else if (s.layout === "gallery-strip") (d.items || []).forEach(function (x) { out.words += count(x && x.caption); });
    else if (s.layout === "before-after") out.words += count(d.caption);
    else if (s.layout === "chapter") out.words += count(d.kicker) + count(d.subtitle);
    var stepsHtml = "";
    if (s.layout === "sticky-split") (d.steps || []).forEach(function (x) { stepsHtml += toHtml(x && (x.html != null ? x.html : x.text)); });
    if (stepsHtml) out.words += count(stepsHtml.replace(/<[^>]*>/g, " "));
    // reveal time
    var a = s.anim || {};
    var style = STYLES[styleId(a.style) || s.motionStyle || getMotionStyle()] || STYLES.none;
    var pick = function (el, type) {
      var own = el.getAttribute("data-anim");
      if (own) return { p: own, i: el.getAttribute("data-anim-intensity") || a.intensity || "normal" };
      if (a.preset === "none") return null;
      if (a.preset && PRESETS[a.preset] && PRESETS[a.preset].targets.indexOf(type) >= 0) return { p: a.preset, i: a.intensity || "normal" };
      var m = style.map[type];
      return m ? { p: m[0], i: a.intensity && a.intensity !== "normal" ? a.intensity : m[1] || "normal" } : null;
    };
    try {
      var docx = new DOMParser().parseFromString("<div>" + (s.layout ? "" : "<h2>" + esc(s.title || "") + "</h2>") + (s.content || "") + stepsHtml + "</div>", "text/html");
      Array.prototype.forEach.call(docx.querySelectorAll("h1,h2,h3,h4,p,li,blockquote"), function (el) {
        var r = pick(el, /^H/.test(el.tagName) ? "heading" : "text");
        if (!r) return;
        var txt = el.textContent || "";
        if (txt.replace(/\s+/g, " ").trim().length > (/^H/.test(el.tagName) ? SPEED.splitMax.heading : SPEED.splitMax.text)) return; // fades in whole (runtime rule)
        var i = INTENSITIES.indexOf(r.i) >= 0 ? r.i : "normal";
        if (r.p === "typewriter" && txt.length <= SPEED.twMaxChars && !el.querySelector("a")) out.sec += Math.min(SPEED.typewriter.max, txt.length * SPEED.typewriter[i]) / 1000;
        else if (r.p === "word-by-word" || r.p === "typewriter") out.sec += Math.min(SPEED.words.max, count(txt) * SPEED.words[i]) / 1000;
      });
    } catch (e) {}
    out.sec = Math.round(out.sec * 10) / 10;
    return out;
  }

  /* ── export injection ── */
  function buildConfig() {
    var style = getMotionStyle();
    var styles = {};
    var put = function (k) {
      if (k && STYLES[k] && !styles[k]) styles[k] = { stagger: STYLES[k].stagger, map: STYLES[k].map, pop: STYLES[k].pop || "bounce", once: !!STYLES[k].once };
    };
    put(style);
    sections().forEach(function (s) { put(s && s.anim && styleId(s.anim.style)); }); // per-section style overrides
    var mo = getMotionOptions();
    return { v: 2, style: style, styles: styles, targets: targetsMap(), speed: SPEED, motion: { speed: mo.speed, intensity: mo.intensity, k: SPEEDS[mo.speed].k } };
  }
  function safeJson(o) {
    return JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }
  function inject(html, opts) {
    html = String(html == null ? "" : html);
    if (html.indexOf('id="ias-anim-runtime"') >= 0) return html;
    if (!/class="(article-section|video-spacer)/.test(html)) return html;
    // "By the numbers" styles: one copy of their CSS (ias-2d-blocks.js) in any export that uses them
    if (html.indexOf('class="ias-ns"') >= 0 && html.indexOf('id="ias-ns-css"') < 0 && IAS.blocks2d && IAS.blocks2d.numbersCSS) {
      var nh = html.indexOf("</head>");
      if (nh >= 0) html = html.slice(0, nh) + '<style id="ias-ns-css">\n' + IAS.blocks2d.numbersCSS + "\n</style>\n" + html.slice(nh);
    }
    var cfg = (opts && opts.config) || buildConfig();
    var needed = cfg.style !== "none" || /data-ias-anim=|data-ias-layout=|data-anim=|data-count=|<mark[\s>]|data-highlight/.test(html);
    if (!needed) {
      // no animations, but dark plain sections still need light text
      if (html.indexOf("ias-dark") < 0 || html.indexOf('id="ias-dark-css"') >= 0) return html;
      var he = html.indexOf("</head>");
      if (he < 0) return html;
      var darkCss = CSS_TEXT.split("\n").filter(function (l) { return l.indexOf(".ias-dark") === 0; }).join("\n");
      return html.slice(0, he) + '<style id="ias-dark-css">\n' + darkCss + "\n</style>\n" + html.slice(he);
    }
    var bodyEnd = html.lastIndexOf("</body>");
    var headEnd = html.indexOf("</head>");
    if (bodyEnd < 0 || headEnd < 0 || headEnd > bodyEnd) return html;
    var head =
      '<style id="ias-anim-css">\n' + CSS_TEXT + "\n</style>\n" +
      '<script id="ias-anim-boot">(' + iasAnimateBoot.toString() + ")();</script>\n";
    var src = ("(" + iasAnimateRuntime.toString() + ")(" + safeJson(cfg) + ");").replace(/<\/script/gi, "<\\/script");
    var body = '<script id="ias-anim-runtime">\n' + src + "\n</script>\n";
    html = html.slice(0, bodyEnd) + body + html.slice(bodyEnd);
    return html.slice(0, headEnd) + head + html.slice(headEnd);
  }

  /* ═════════════════════════ editor UI ═════════════════════════ */
  function note(msg, kind) {
    try {
      // eslint-disable-next-line no-undef
      if (typeof showNotification === "function") return showNotification(msg, kind || "info");
    } catch (e) {}
    if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
  }
  function h(tag, props, kids) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === "text") el.textContent = props[k];
      else if (k === "html") el.innerHTML = props[k];
      else if (k === "class") el.className = props[k];
      else if (k.indexOf("on") === 0 && typeof props[k] === "function") el.addEventListener(k.slice(2), props[k]);
      else if (props[k] != null && props[k] !== false) el.setAttribute(k, props[k] === true ? "" : props[k]);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  var uid = 0;

  /* Quill formats: <mark>, count-up numbers, data-anim on paragraphs */
  function registerQuill() {
    if (registerQuill.done || !window.Quill) return;
    registerQuill.done = true;
    try {
      var Q = window.Quill;
      var Inline = Q.import("blots/inline");
      var Parchment = Q.import("parchment");
      var MarkBlot = class extends Inline {};
      MarkBlot.blotName = "mark";
      MarkBlot.tagName = "MARK";
      var CountBlot = class extends Inline {
        static create(v) {
          var n = super.create(v);
          var o = {};
          try { o = typeof v === "string" ? JSON.parse(v) : v || {}; } catch (e) { o = { count: v }; }
          if (o.count != null) n.setAttribute("data-count", o.count);
          ["prefix", "suffix", "decimals"].forEach(function (k) { if (o[k] != null && o[k] !== "") n.setAttribute("data-" + k, o[k]); });
          return n;
        }
        static formats(n) {
          var o = { count: n.getAttribute("data-count") };
          ["prefix", "suffix", "decimals"].forEach(function (k) { if (n.hasAttribute("data-" + k)) o[k] = n.getAttribute("data-" + k); });
          return JSON.stringify(o);
        }
      };
      CountBlot.blotName = "count";
      CountBlot.tagName = "SPAN";
      CountBlot.className = "ias-count";
      var AnimAttr = new Parchment.Attributor.Attribute("anim", "data-anim", { scope: Parchment.Scope.BLOCK });
      // picture size in the article: data-ias-size="text" | "wide" | "full" on the picture's paragraph (ias-design .ias-pic)
      var SizeAttr = new Parchment.Attributor.Attribute("picsize", "data-ias-size", { scope: Parchment.Scope.BLOCK, whitelist: ["text", "wide", "full"] });
      Q.register(MarkBlot, true);
      Q.register(CountBlot, true);
      Q.register(AnimAttr, true);
      Q.register(SizeAttr, true);
    } catch (e) {
      console.warn("[IAS_ANIMATE] Quill formats not registered", e);
    }
  }

  function thumb(p) {
    return h("span", { class: "ias-th ias-th-" + (p || "auto"), "aria-hidden": "true" }, [h("i"), h("i"), h("i")]);
  }

  // Animation control group: preset radio grid (live CSS thumbnails), intensity, direction, stagger.
  function animGroup(kind) {
    var name = "ias-an-preset-" + kind + "-" + ++uid;
    var g = h("fieldset", { class: "ias-an-group", "data-kind": kind });
    g.appendChild(h("legend", { text: "Animation" }));
    var hint = h("p", { class: "ias-an-hint" });
    var grid = h("div", { class: "ias-an-grid", role: "radiogroup", "aria-label": "Animation preset" });
    var row = h("div", { class: "ias-an-row" });
    var selI = h("select", { "aria-label": "Intensity" });
    INTENSITIES.forEach(function (i) { selI.appendChild(h("option", { value: i, text: i.charAt(0).toUpperCase() + i.slice(1) })); });
    var selD = h("select", { "aria-label": "Direction" });
    var stg = h("input", { type: "number", min: "0", max: "2000", step: "10", placeholder: "auto", "aria-label": "Stagger between elements (ms)" });
    // whole style for this section only (default: the article's style)
    var selS = h("select", { "aria-label": "Animation style for this section", class: "ias-an-secstyle" });
    var styleRow = h("label", { class: "ias-an-row ias-an-stylerow" }, ["Style for this section ", selS]);
    function fillStyles(cur) {
      selS.innerHTML = "";
      selS.appendChild(h("option", { value: "", text: "Use article style (" + STYLES[getMotionStyle()].label + ")" }));
      STYLE_ORDER.forEach(function (k) { selS.appendChild(h("option", { value: k, text: STYLES[k].label })); });
      selS.value = cur && STYLES[cur] ? cur : "";
    }
    g.appendChild(styleRow);
    row.appendChild(h("label", null, ["Intensity ", selI]));
    row.appendChild(h("label", null, ["Direction ", selD]));
    row.appendChild(h("label", null, ["Stagger ms ", stg]));
    g.appendChild(hint);
    g.appendChild(grid);
    g.appendChild(row);
    var api = { el: g, grid: grid, list: [] };
    function value() {
      var c = grid.querySelector("input:checked");
      return c ? c.value : "";
    }
    function syncDirs(keep) {
      var p = PRESETS[value()];
      var dirs = (p && p.dirs) || [];
      var cur = keep != null ? keep : selD.value;
      selD.innerHTML = "";
      selD.appendChild(h("option", { value: "", text: dirs.length ? "Default" : "n/a" }));
      dirs.forEach(function (d) { selD.appendChild(h("option", { value: d, text: DIR_LABEL[d] || d })); });
      selD.value = dirs.indexOf(cur) >= 0 ? cur : "";
      selD.disabled = !dirs.length;
    }
    api.setList = function (list, keep) {
      var cur = keep != null ? keep : value();
      api.list = list;
      grid.innerHTML = "";
      ["", "none"].concat(list).forEach(function (p) {
        var lab = p === "" ? "Auto (follows the style)" : p === "none" ? "No animation" : PRESETS[p].label;
        var inp = h("input", { type: "radio", name: name, value: p });
        var opt = h("label", { class: "ias-an-opt", title: lab }, [inp, thumb(p || "auto"), h("span", { class: "ias-an-name", text: lab })]);
        grid.appendChild(opt);
      });
      var t = grid.querySelector('input[value="' + (list.indexOf(cur) >= 0 || cur === "none" ? cur : "") + '"]');
      if (t) t.checked = true;
      syncDirs();
    };
    grid.addEventListener("change", function () { syncDirs(); });
    api.fill = function (a) {
      a = a || {};
      var t = grid.querySelector('input[value="' + (a.preset && (api.list.indexOf(a.preset) >= 0 || a.preset === "none") ? a.preset : "") + '"]');
      if (t) t.checked = true;
      selI.value = INTENSITIES.indexOf(a.intensity) >= 0 ? a.intensity : "normal";
      syncDirs(a.direction || "");
      stg.value = a.stagger != null ? a.stagger : "";
      fillStyles(styleId(a.style));
      hint.textContent = "Article animation style: " + STYLES[getMotionStyle()].label + " (Publish › Brand). Auto follows the style; choose another style for this section, or one preset to override it.";
    };
    api.read = function () {
      return normAnim({ preset: value(), intensity: selI.value, direction: selD.disabled ? "" : selD.value, stagger: stg.value, style: selS.value });
    };
    return api;
  }

  // Generic fields + rows editor for a layout's data
  function imageInput(val) {
    var inp = h("input", { type: "text", placeholder: "Web address of a picture (optional)", value: val || "", "aria-label": "Picture web address" });
    var file = h("input", { type: "file", accept: "image/*", hidden: true });
    // UX pass 2: show the picture and one obvious "Replace picture" button;
    // the web-address field stays for people who paste a link.
    var prev = h("img", { class: "ias-an-img-prev", alt: "", loading: "lazy" });
    // "Pick from library" (incl. Sample pictures) first; the computer's file picker stays as an option.
    // The pick lands in the field like a typed address, so the section dialog's Save is the one Undo step.
    var btn = h("button", { type: "button", class: "ias-an-mini ias-an-replace", onclick: function () {
      if (!(IAS.pictures2d && IAS.pictures2d.openLibrary)) { file.click(); return; }
      try {
        IAS.pictures2d.openLibrary({ anchor: btn, current: (inp.value || "").trim() || null, title: inp.value ? "Replace this picture" : "Choose a picture",
          onPick: function (u, alt) { usePicked(u, alt); },
          onFile: function () { file.click(); } });
      } catch (e) { file.click(); }
    } });
    function usePicked(u, alt) {
      if (!u) return;
      inp.value = u;
      syncPrev();
      // fill an empty "Alt text" beside it (gallery row, or the field named like ours with .alt)
      try {
        var wrap = btn.parentNode, k = wrap && wrap.getAttribute("data-k") || "", a = null;
        var row = wrap && wrap.closest && wrap.closest(".ias-an-rowed");
        if (row) a = row.querySelector('[data-k="alt"]');
        else if (/\.src$/.test(k) && wrap.closest(".ias-an-fields")) a = wrap.closest(".ias-an-fields").querySelector('[data-k="' + k.replace(/src$/, "alt") + '"]');
        if (a && alt && !String(a.value || "").trim()) a.value = alt;
      } catch (e) {}
      try { inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
    }
    function syncPrev() {
      var v = (inp.value || "").trim();
      btn.textContent = v ? "Replace picture…" : "Choose picture…";
      if (v) { prev.src = v; prev.hidden = false; } else { prev.removeAttribute("src"); prev.hidden = true; }
    }
    prev.addEventListener("error", function () { prev.hidden = true; });
    inp.addEventListener("change", syncPrev);
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      if (IAS.upload) {
        btn.disabled = true;
        btn.textContent = "Uploading…";
        Promise.resolve(IAS.upload(f, { label: "Saving image" })).then(function (r) {
          inp.value = (r && r.url) || URL.createObjectURL(f);
        }, function () {
          inp.value = URL.createObjectURL(f);
        }).then(function () {
          btn.disabled = false;
          syncPrev();
          try { inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
        });
      } else { inp.value = URL.createObjectURL(f); syncPrev(); }
    });
    syncPrev();
    var wrap = h("span", { class: "ias-an-img" }, [prev, btn, inp, file]);
    wrap.input = inp;
    return wrap;
  }
  function fieldInput(f, val) {
    var el;
    if (f.type === "textarea") el = h("textarea", { rows: "3" });
    else if (f.type === "select") {
      el = h("select");
      f.options.forEach(function (o) { el.appendChild(h("option", { value: o[0], text: o[1] })); });
    } else if (f.type === "image") {
      var w = imageInput(val);
      w.setAttribute("data-k", f.k);
      return w;
    } else el = h("input", { type: f.type === "number" ? "number" : "text", step: "any" });
    // a text box whose value is only <p>/<br> markup shows plain text (a reporter saw "<p>[…]</p>");
    // readField() turns it back into the same markup on Save
    if (val != null && f.type === "textarea" && simpleHtml(val)) { el.value = htmlToPlain(val); el.__iasPlainHtml = true; }
    else if (val != null) el.value = val;
    el.setAttribute("data-k", f.k);
    return el;
  }
  function simpleHtml(v) {
    v = String(v || "");
    return /<(p|br)\b/i.test(v) && !/<(?!\/?(p|br)\b)[a-z!\/]/i.test(v) && !/<p\s+[^>]/i.test(v);
  }
  function decodeEnt(t) { return t.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, "&"); }
  function encodeEnt(t) { return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function htmlToPlain(v) {
    return decodeEnt(String(v).replace(/\s*<br\s*\/?>\s*/gi, "\n").replace(/\s*<\/p>\s*<p>\s*/gi, "\n\n").replace(/<\/?p>/gi, "")).trim();
  }
  function plainToHtml(t) {
    t = String(t || "").replace(/\r/g, "").trim();
    if (!t) return "";
    return t.split(/\n{2,}/).map(function (para) { return "<p>" + encodeEnt(para).replace(/\n/g, "<br>") + "</p>"; }).join("");
  }
  function readField(el) {
    var inp = el.input || el;
    var v = inp.value;
    // shown as plain text (see fieldInput): save it as paragraphs again, unless the reporter typed tags
    if (inp.__iasPlainHtml && !/<[a-z\/][^>]*>/i.test(v)) return plainToHtml(v);
    return v;
  }
  function layoutEditor() {
    var box = h("div", { class: "ias-an-fields" });
    var cur = { layout: "", fields: [], rows: null };
    function render(layout, data) {
      data = data || {};
      cur = { layout: layout, fields: [], rows: null };
      box.innerHTML = "";
      var L = LAYOUTS[layout];
      if (!L || !layout) return;
      (L.fields || []).forEach(function (f) {
        var v = getPath(data, f.k);
        var inp = fieldInput(f, v == null ? (f.type === "select" ? f.options[0][0] : "") : v);
        cur.fields.push({ f: f, el: inp });
        box.appendChild(h("label", { class: "ias-an-field" }, [h("span", { text: f.label }), inp]));
      });
      if (L.rows) {
        var R = L.rows;
        var list = h("div", { class: "ias-an-rows" });
        var addRow = function (rowData) {
          rowData = rowData || {};
          var r = h("div", { class: "ias-an-rowed" });
          var inputs = [];
          R.cols.forEach(function (c) {
            var v = rowData[c.k];
            if (c.k === "html" && v == null && rowData.text != null) v = rowData.text;
            if (c.k === "src" && v == null && rowData.url) v = rowData.url;
            var inp = fieldInput(c, v == null ? (c.type === "select" ? c.options[0][0] : "") : v);
            inputs.push({ c: c, el: inp });
            r.appendChild(h("label", { class: "ias-an-field ias-an-col-" + c.k }, [h("span", { text: c.label }), inp]));
          });
          r.appendChild(h("button", { type: "button", class: "ias-an-mini ias-an-del", "aria-label": "Remove", text: "✕", onclick: function () { r.remove(); cur.rows.items = cur.rows.items.filter(function (x) { return x.el !== r; }); } }));
          var rec = { el: r, inputs: inputs, extra: rowData };
          cur.rows.items.push(rec);
          list.appendChild(r);
        };
        cur.rows = { k: R.k, items: [] };
        box.appendChild(h("div", { class: "ias-an-rows-h", text: R.label }));
        box.appendChild(list);
        (Array.isArray(data[R.k]) ? data[R.k] : []).forEach(function (x) { addRow(typeof x === "string" ? { html: x } : x); });
        if (!cur.rows.items.length) addRow({});
        box.appendChild(h("button", { type: "button", class: "ias-an-mini", text: "+ " + R.add, onclick: function () { addRow({}); } }));
      }
    }
    function read(prev) {
      var out = prev && typeof prev === "object" ? JSON.parse(JSON.stringify(prev)) : {};
      cur.fields.forEach(function (x) {
        var v = readField(x.el);
        if (x.f.type === "number") v = v === "" ? "" : +v;
        setPath(out, x.f.k, v);
      });
      if (cur.rows) {
        out[cur.rows.k] = cur.rows.items.map(function (rec) {
          var o = Object.assign({}, rec.extra);
          rec.inputs.forEach(function (x) {
            var v = readField(x.el);
            if (x.c.type === "number") v = v === "" ? "" : +v;
            o[x.c.k] = v;
          });
          if (o.html != null) delete o.text;
          if (o.src) delete o.url;
          return o;
        }).filter(function (o) {
          return Object.keys(o).some(function (k) { return o[k] !== "" && o[k] != null && k !== "display"; });
        });
      }
      return out;
    }
    return { el: box, render: render, read: read, get layout() { return cur.layout; } };
  }

  var UI = {};
  function mountArticle() {
    var modal = document.getElementById("article-section-modal");
    if (!modal || modal.querySelector(".ias-an-layout")) return;
    var dlg = modal.querySelector(".modal-dialog") || modal;
    var title = document.getElementById("article-section-title");
    var sel = h("select", { id: "ias-an-layout-select" });
    Object.keys(LAYOUTS).forEach(function (k) { sel.appendChild(h("option", { value: k, text: LAYOUTS[k].icon + "  " + LAYOUTS[k].label })); });
    var ed = layoutEditor();
    // Layout as named cards (New Design 2026-11). The <select> stays the source of truth (other code
    // reads/sets its value and listens to "change"); it is only hidden. Cards follow its options.
    var LAYOUT_NOTE = {
      "": "Paragraphs, headings, pictures in the text",
      quote: "One big quote with the speaker's name",
      stats: "Number cards that count up",
      "gallery-strip": "Several photos side by side, readers swipe",
      "before-after": "Two pictures to compare",
      "sticky-split": "A picture stays while the text scrolls past",
      chapter: "A big title that starts a new part",
      ias2d: "Chart, map, picture with notes…",
    };
    var cards = h("div", { class: "ias-an-cards", role: "radiogroup", "aria-label": "Layout" });
    function syncCards(rebuild) {
      var opts = Array.prototype.slice.call(sel.options);
      if (rebuild || cards.childElementCount !== opts.length) {
        cards.textContent = "";
        opts.forEach(function (o) {
          var k = o.value, L = LAYOUTS[k] || {};
          var c = h("button", { type: "button", class: "ias-an-card", role: "radio", "data-layout": k }, [
            h("b", { text: (L.label || o.textContent).replace(/\s*\(.*\)$/, "") }),
            h("span", { text: LAYOUT_NOTE[k] || "" }),
          ]);
          c.addEventListener("click", function () {
            if (sel.value === k) return;
            sel.value = k;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            syncCards();
          });
          cards.appendChild(c);
        });
      }
      Array.prototype.forEach.call(cards.children, function (c, i) {
        var o = opts[i], on = !!o && o.value === sel.value;
        c.hidden = !o || !!o.hidden || (!!o.disabled && !on);
        c.setAttribute("aria-checked", on ? "true" : "false");
        c.tabIndex = on ? 0 : -1;
        c.classList.toggle("is-on", on);
      });
    }
    cards.addEventListener("keydown", function (e) {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
      e.preventDefault();
      var vis = Array.prototype.filter.call(cards.children, function (c) { return !c.hidden; });
      var i = vis.indexOf(document.activeElement);
      var n = vis[(i + (/Right|Down/.test(e.key) ? 1 : vis.length - 1)) % vis.length];
      if (n) { n.click(); n.focus(); }
    });
    sel.addEventListener("change", function () { syncCards(); });
    sel.classList.add("ias-an-layout-hidden");
    sel.setAttribute("aria-hidden", "true");
    sel.tabIndex = -1;
    if (typeof MutationObserver === "function") {
      // the dialog opens (value set by code, no "change") or a layout option appears later (2D blocks)
      new MutationObserver(function () { if (modal.classList.contains("active")) setTimeout(function () { syncCards(true); }, 0); }).observe(modal, { attributes: true, attributeFilter: ["class"] });
      new MutationObserver(function () { syncCards(true); }).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
    }
    syncCards(true);
    var lay = h("div", { class: "ias-an-layout" }, [h("p", { class: "ias-an-layout-l", text: "Layout" }), cards, sel, ed.el]);
    if (title && title.parentNode === dlg) dlg.insertBefore(lay, title.nextSibling);
    else dlg.insertBefore(lay, dlg.firstChild.nextSibling);
    var g = animGroup("article");
    // rich-text element tools (operate on the Quill editor)
    var tools = h("div", { class: "ias-an-tools" });
    var paraSel = h("select", { "aria-label": "Animation for the paragraph at the cursor" });
    paraSel.appendChild(h("option", { value: "", text: "Paragraph: section setting" }));
    paraSel.appendChild(h("option", { value: "none", text: "Paragraph: no animation" }));
    ["fade-up", "slide-in", "line-by-line", "word-by-word", "typewriter", "slow-zoom", "parallax", "reveal-wipe", "pinned-image"].forEach(function (p) {
      paraSel.appendChild(h("option", { value: p, text: "Paragraph: " + PRESETS[p].label }));
    });
    var Qz = function () {
      try {
        // eslint-disable-next-line no-undef
        return typeof articleSectionQuill !== "undefined" ? articleSectionQuill : null;
      } catch (e) {
        return null;
      }
    };
    var lastRange = null;
    var range = function () {
      var q = Qz();
      if (!q) return null;
      return q.getSelection() || lastRange;
    };
    tools.appendChild(h("span", { class: "ias-an-tools-h", text: "In the text:" }));
    tools.appendChild(h("button", { type: "button", class: "ias-an-mini", text: "Highlight (sweep)", title: "Wrap the selected words in a highlight that sweeps in", onmousedown: function (e) { e.preventDefault(); }, onclick: function () {
      var q = Qz(), r = range();
      if (!q || !r || !r.length) return note("Select some words in the text first.", "info");
      var f = q.getFormat(r);
      q.formatText(r.index, r.length, "mark", !f.mark, "user");
    } }));
    tools.appendChild(h("button", { type: "button", class: "ias-an-mini", text: "Count-up number", title: "Make the selected number count up when it scrolls into view", onmousedown: function (e) { e.preventDefault(); }, onclick: function () {
      var q = Qz(), r = range();
      if (!q || !r || !r.length) return note("Select a number in the text first (e.g. 1,200 or $3.5M).", "info");
      var f = q.getFormat(r);
      if (f.count) return q.formatText(r.index, r.length, "count", false, "user");
      var txt = q.getText(r.index, r.length);
      var m = /^(\D*?)(-?[\d.,\s]*\d)(\D*)$/.exec(txt.trim());
      if (!m) return note("That selection is not a number.", "warning");
      var num = m[2].replace(/[\s,]/g, "");
      q.formatText(r.index, r.length, "count", JSON.stringify({ count: num, prefix: m[1], suffix: m[3], decimals: (num.split(".")[1] || "").length }), "user");
    } }));
    // picture size (laptops / desktops): the paragraph at the cursor holding a picture
    var sizeSel = h("select", { "aria-label": "Size of the picture at the cursor", title: "Click on a picture in the text first. Wide: up to 1200 px, wider than the text (default). Text width: as wide as the text. Full width: edge to edge. Never bigger than the picture itself; phones always use the screen width." });
    [["", "Picture: Wide (default)"], ["text", "Picture: Text width"], ["full", "Picture: Full width"]].forEach(function (o) { sizeSel.appendChild(h("option", { value: o[0], text: o[1] })); });
    sizeSel.addEventListener("mousedown", function () { var q = Qz(); if (q) lastRange = q.getSelection() || lastRange; });
    sizeSel.addEventListener("change", function () {
      var q = Qz(), r = range();
      if (!q || !r) return note("Click on a picture in the text first.", "info");
      var hasPic = false;
      try { q.getLines(r.index, Math.max(1, r.length)).forEach(function (ln) { if (ln && ln.domNode && ln.domNode.querySelector && ln.domNode.querySelector("img")) hasPic = true; }); } catch (e) {}
      if (!hasPic) { sizeSel.value = ""; return note("Click on a picture in the text first (the size is for pictures).", "info"); }
      q.formatLine(r.index, Math.max(1, r.length), "picsize", sizeSel.value || false, "user");
    });
    paraSel.addEventListener("mousedown", function () { var q = Qz(); if (q) lastRange = q.getSelection() || lastRange; });
    paraSel.addEventListener("change", function () {
      var q = Qz(), r = range();
      if (!q || !r) return note("Click in a paragraph (or on an image line) first.", "info");
      q.formatLine(r.index, Math.max(1, r.length), "anim", paraSel.value || false, "user");
    });
    tools.appendChild(paraSel);
    g.el.appendChild(tools);
    // picture size: its own row right under the text editor (not hidden in Animation)
    var sizeRow = h("div", { class: "ias-an-picsize" }, [h("span", { text: "Picture size (click a picture first):" }), sizeSel]);
    var edEl = document.getElementById("article-section-editor");
    if (edEl && edEl.parentNode) edEl.parentNode.insertBefore(sizeRow, edEl.nextSibling);
    else g.el.appendChild(sizeRow);
    var buttons = dlg.querySelector(".modal-buttons");
    dlg.insertBefore(g.el, buttons);
    var q0 = Qz();
    if (q0) q0.on("selection-change", function (r) {
      if (r) {
        lastRange = r;
        var f = q0.getFormat(r);
        paraSel.value = f.anim || "";
        sizeSel.value = f.picsize === "text" || f.picsize === "full" ? f.picsize : "";
      }
    });
    function contentLabel(layout) {
      var ed2 = document.getElementById("article-section-editor");
      var lab = ed2 && ed2.previousElementSibling;
      while (lab && lab.tagName !== "LABEL") lab = lab.previousElementSibling;
      if (lab) lab.textContent = layout ? "Intro text (optional)" : "Content";
    }
    sel.addEventListener("change", function () {
      var keep = ed.read(UI.article.data);
      ed.render(sel.value, keep);
      g.setList(OFFER.article[sel.value] || TEXT_PRESETS);
      tools.hidden = !!sel.value && sel.value !== "chapter" && sel.value !== "sticky-split";
      sizeRow.hidden = !!sel.value;
      contentLabel(sel.value);
    });
    UI.article = {
      sel: sel, ed: ed, g: g, tools: tools, data: null,
      fill: function (sec) {
        var layout = sec && sec.layout && LAYOUTS[sec.layout] ? sec.layout : "";
        UI.article.data = (sec && sec.data) || {};
        sel.value = layout;
        ed.render(layout, UI.article.data);
        g.setList(OFFER.article[layout] || TEXT_PRESETS);
        g.fill(sec && sec.anim);
        paraSel.value = "";
        sizeSel.value = "";
        tools.hidden = !!layout && layout !== "chapter" && layout !== "sticky-split";
        sizeRow.hidden = !!sel.value;
        contentLabel(layout);
      },
      read: function (sec) {
        var layout = sel.value;
        if (layout) {
          sec.layout = layout;
          sec.data = ed.read(sec.data);
        } else {
          delete sec.layout;
          delete sec.data;
        }
        var a = g.read();
        if (a) sec.anim = a;
        else delete sec.anim;
      },
    };
  }
  function mountSimple(kind, modalId) {
    var modal = document.getElementById(modalId);
    if (!modal || modal.querySelector(".ias-an-group")) return;
    var dlg = modal.querySelector(".modal-dialog") || modal;
    var g = animGroup(kind);
    g.setList(OFFER[kind]);
    dlg.insertBefore(g.el, dlg.querySelector(".modal-buttons"));
    UI[kind] = {
      g: g,
      fill: function (sec) { g.fill(sec && sec.anim); },
      read: function (sec) {
        var a = g.read();
        if (a) sec.anim = a;
        else delete sec.anim;
      },
    };
  }
  function fillModal(kind, sec) {
    mountAll();
    var u = UI[kind];
    if (u) u.fill(sec || null);
  }
  function readModal(kind, sec) {
    var u = UI[kind];
    if (u && sec) {
      try { u.read(sec); } catch (e) { console.warn("[IAS_ANIMATE] read", e); }
    }
    if (sec) stampMotion(sec);
    return sec;
  }

  /* Animation style for the whole article.
   * The control lives in Publish › Brand, under Story look (mountStylePanel: one card per style with a
   * looping mini demo, Speed, Intensity, Preview). The Article Builder keeps a short summary that links there. */
  var picker = null; // Article Builder summary
  var panelUI = null; // Publish › Brand cards
  function motionSummary() {
    var mo = getMotionOptions();
    var bits = [STYLES[getMotionStyle()].label];
    if (mo.speed !== "normal") bits.push(SPEEDS[mo.speed].label.toLowerCase());
    if (mo.intensity !== "normal") bits.push(ART_INTENSITIES[mo.intensity].label.toLowerCase());
    return bits.join(" · ");
  }
  function syncPicker() {
    var ms = getMotionStyle();
    if (picker) {
      picker.val.textContent = motionSummary();
      picker.hint.textContent = STYLES[ms].use;
    }
    if (panelUI) panelUI.sync();
  }
  function openStylePanel() {
    try {
      if (IAS.brand && IAS.brand.open) IAS.brand.open();
    } catch (e) {}
    mountStylePanel();
    setTimeout(function () {
      var box = document.getElementById("ias-an-style-ui");
      if (!box) return note("Open Publish › Brand to choose the animation style.", "info");
      var sec = box.closest && box.closest("details");
      if (sec && !sec.open) sec.open = true;
      try { box.scrollIntoView({ block: "start", behavior: "auto" }); } catch (e) {}
      var c = box.querySelector("input:checked") || box.querySelector("input");
      if (c) try { c.focus({ preventScroll: true }); } catch (e) { c.focus(); }
    }, 60);
  }
  function mountPicker() {
    var panel = document.getElementById("article-structure-panel");
    if (!panel || panel.querySelector(".ias-an-motion")) return;
    var val = h("strong", { class: "ias-an-msum" });
    var hint = h("p", { class: "ias-an-hint" });
    var go = h("button", { type: "button", class: "ias-an-preview", text: "Change animation style…", title: "Publish › Brand › Animation style" });
    var btn = h("button", { type: "button", class: "ias-an-preview ias-btn-ghost", text: "▶ Preview animations" });
    var box = h("div", { class: "content-block ias-an-motion" }, [
      h("h4", { text: "Motion" }),
      h("p", { class: "ias-an-mline" }, ["Animation style: ", val]),
      hint, go, btn,
    ]);
    var list = document.getElementById("sections-list");
    var block = list && list.closest(".content-block");
    if (block && block.parentNode) {
      block.parentNode.insertBefore(box, block);
      block.parentNode.insertBefore(document.createElement("hr"), block);
    } else panel.appendChild(box);
    go.addEventListener("click", openStylePanel);
    btn.addEventListener("click", function () { previewAnimations(); });
    picker = { val: val, hint: hint, btn: btn };
    syncPicker();
  }

  // mini demo for a style card: derived from the style's own map, so it always matches the export
  var DEMO = {
    "fade-up": "fu", "fade-in": "fi", "slide-in": "sl", "reveal-wipe": "wipe", "line-by-line": "lines", "word-by-word": "lines", typewriter: "lines",
    "slow-zoom": "zoom", parallax: "px", "count-up": "count", "pinned-image": "fi", "chapter-card": "fu", "pull-quote": "fi",
  };
  function demoFor(k) {
    var m = STYLES[k].map || {};
    var code = function (t) { return (m[t] && DEMO[m[t][0]]) || "none"; };
    var img = code("image");
    if (img === "wipe" && m.image[2] === "up") img = "wipeup";
    if (m.title && m.title[0] === "title-letterbox") img = "box";
    var d = h("span", { class: "ias-ms-demo", "aria-hidden": "true", "data-p": img, "data-h": code("heading"), "data-t": code("text"), "data-n": code("number"), "data-pop": STYLES[k].pop || "none" });
    d.appendChild(h("b", { class: "d-pic" }, [h("i", { class: "d-dot" })]));
    d.appendChild(h("b", { class: "d-h" }, [h("i"), h("i"), h("i")]));
    d.appendChild(h("b", { class: "d-t" }));
    d.appendChild(h("b", { class: "d-t d-t2" }));
    d.appendChild(h("b", { class: "d-n" }));
    return d;
  }
  function seg(label, opts, cur, onPick) {
    var wrap = h("div", { class: "ias-ms-seg", role: "group", "aria-label": label });
    Object.keys(opts).forEach(function (k) {
      var b = h("button", { type: "button", "data-v": k, "aria-pressed": k === cur ? "true" : "false", text: opts[k].label });
      b.addEventListener("click", function () { onPick(k); });
      wrap.appendChild(b);
    });
    wrap.set = function (v) {
      Array.prototype.forEach.call(wrap.children, function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-v") === v ? "true" : "false"); });
    };
    return wrap;
  }
  function buildStylePanel() {
    var name = "ias-ms-" + ++uid;
    var box = h("div", { id: "ias-an-style-ui", class: "ib-sec" });
    box.appendChild(h("h4", { text: "Animation style" }));
    box.appendChild(h("p", { class: "ias-ms-hint", text: "How the whole article moves as readers scroll: text, pictures, numbers, notes, section changes, the title card and 3D captions. A section can still pick its own in its Animation box." }));
    var grid = h("div", { class: "ias-ms-grid", role: "radiogroup", "aria-label": "Animation style for the whole article" });
    STYLE_ORDER.forEach(function (k) {
      var inp = h("input", { type: "radio", name: name, value: k, "aria-describedby": name + "-" + k });
      var card = h("label", { class: "ias-ms-card", "data-style": k }, [
        inp, demoFor(k),
        h("span", { class: "ias-ms-txt" }, [h("span", { class: "ias-ms-name", text: STYLES[k].label }), h("span", { class: "ias-ms-use", id: name + "-" + k, text: STYLES[k].use })]),
      ]);
      grid.appendChild(card);
    });
    grid.addEventListener("change", function (e) {
      var v = e.target && e.target.value;
      if (v && STYLES[v] && v !== getMotionStyle()) setMotionStyle(v);
    });
    box.appendChild(grid);
    var mo = getMotionOptions();
    var sp = seg("Animation speed", SPEEDS, mo.speed, function (v) { setMotionOptions({ speed: v }); });
    var it = seg("Animation intensity", ART_INTENSITIES, mo.intensity, function (v) { setMotionOptions({ intensity: v }); });
    box.appendChild(h("div", { class: "ias-ms-row" }, [h("span", { class: "ias-ms-lab", text: "Speed" }), sp]));
    box.appendChild(h("div", { class: "ias-ms-row" }, [h("span", { class: "ias-ms-lab", text: "Intensity" }), it]));
    var pvb = h("button", { type: "button", class: "ias-ms-pv", text: "▶ Preview on my article" });
    pvb.addEventListener("click", function () { previewAnimations(); });
    box.appendChild(h("div", { class: "ias-ms-row" }, [pvb]));
    box.appendChild(h("p", { class: "ias-ms-hint", text: "Readers who ask for less motion (system setting or the reader’s “Reduce motion”) see every element in place, without animation." }));
    var ui = {
      el: box, btn: pvb,
      sync: function () {
        var ms = getMotionStyle();
        var c = grid.querySelector('input[value="' + ms + '"]');
        if (c && !c.checked) c.checked = true;
        var o = getMotionOptions();
        sp.set(o.speed);
        it.set(o.intensity);
        box.style.setProperty("--ias-ms-sp", String(SPEEDS[o.speed].k));
        box.setAttribute("data-int", o.intensity);
        // Publish › Look shows this inside a collapsed "Motion" section: keep its one-line summary current
        var sec = box.parentNode && box.parentNode.closest ? box.parentNode.closest("details") : null;
        var sv = sec && sec.querySelector(".ias-look-val");
        if (sv) sv.textContent = STYLES[ms].label + " · " + SPEEDS[o.speed].label + " speed, " + ART_INTENSITIES[o.intensity].label + " strength";
      },
    };
    return ui;
  }
  // Publish › Brand re-renders its panel on every change: put the cards back after Story look each time.
  var brandObs = null;
  function mountStylePanel() {
    var panel = document.getElementById((IAS.brand && IAS.brand._panelId) || "ias-brand-panel");
    if (!panel) return false;
    if (!panelUI) panelUI = buildStylePanel();
    // Simplify 2026-12 (a4): Publish › Look has a "Motion" section with a slot for these cards
    var slot = panel.querySelector(".ias-look-motion-slot");
    if (slot) {
      if (panelUI.el.parentNode !== slot) slot.appendChild(panelUI.el);
      panelUI.sync();
      if (!brandObs && window.MutationObserver) {
        brandObs = new MutationObserver(function () {
          var sl = panel.querySelector(".ias-look-motion-slot");
          if (sl && panelUI.el.parentNode !== sl) { sl.appendChild(panelUI.el); panelUI.sync(); }
        });
        brandObs.observe(panel, { childList: true });
      }
      return true;
    }
    var look = panel.querySelector("#ias-design-ui");
    var want = look ? look.nextSibling : panel.querySelector("h3") ? panel.querySelector("h3").nextSibling : panel.firstChild;
    if (panelUI.el.parentNode !== panel || (look && panelUI.el.previousSibling !== look)) {
      if (want === panelUI.el) want = panelUI.el.nextSibling;
      panel.insertBefore(panelUI.el, want || null);
    }
    panelUI.sync();
    if (!brandObs && window.MutationObserver) {
      brandObs = new MutationObserver(function () {
        if (panelUI.el.parentNode !== panel || (panel.querySelector("#ias-design-ui") && panelUI.el.previousSibling !== panel.querySelector("#ias-design-ui"))) {
          brandObs.disconnect();
          mountStylePanel();
          brandObs.observe(panel, { childList: true });
        }
      });
      brandObs.observe(panel, { childList: true });
    }
    return true;
  }
  (function waitBrand(n) {
    if (mountStylePanel() || n > 80) return;
    setTimeout(function () { waitBrand(n + 1); }, 250);
  })(0);

  /* "Preview animations": open the reader preview and scroll it top to bottom */
  var pv = null;
  function stopPreview() {
    if (!pv) return;
    pv.stop = true;
    pv = null;
    if (picker) picker.btn.textContent = "▶ Preview animations";
    if (panelUI) panelUI.btn.textContent = "▶ Preview on my article";
  }
  function previewFrame() {
    return document.querySelector('iframe[title="Article reader preview"]');
  }
  function previewAnimations(opts) {
    opts = opts || {};
    if (pv) return stopPreview();
    if (!IAS.preview) return note("The reader preview is not available.", "warning");
    if (!sections().length) return note("Add a section first.", "info");
    var run = (pv = { stop: false });
    if (picker) picker.btn.textContent = "■ Stop preview";
    if (panelUI) panelUI.btn.textContent = "■ Stop preview";
    var f0 = previewFrame();
    var oldDoc = null;
    try { oldDoc = f0 && f0.contentDocument; } catch (e) {}
    try {
      if (!IAS.preview.isOpen()) IAS.preview.open();
      IAS.preview.refresh();
    } catch (e) {}
    var t0 = Date.now();
    var readyAt = 0;
    return new Promise(function (resolve) {
      (function wait() {
        if (run.stop) return resolve(false);
        var f = previewFrame();
        var w = f && f.contentWindow;
        var rt = null;
        try { rt = w && w.document !== oldDoc && w.IAS_ANIMATE && w.IAS_ANIMATE.ready ? w.IAS_ANIMATE : null; } catch (e) {}
        if (rt && !readyAt) readyAt = Date.now();
        if (rt && Date.now() - readyAt < 400) return setTimeout(wait, 100); // let the preview restore its scroll first
        if (!rt) {
          if (Date.now() - t0 > 12000) {
            stopPreview();
            note("The preview did not load in time.", "warning");
            return resolve(false);
          }
          return setTimeout(wait, 150);
        }
        var d = w.document;
        var H = w.innerHeight || 600;
        var total = Math.max(0, (d.documentElement.scrollHeight || 0) - H);
        var dur = opts.duration || Math.max(4000, Math.min(45000, (total / H) * 1400));
        w.scrollTo(0, 0);
        rt.replay();
        if (rt.isReduced()) note("Reduce motion is on (system or reader setting): everything shows in its final state.", "info");
        var s0 = Date.now();
        (function step() {
          if (run.stop) return resolve(false);
          var k = Math.min(1, (Date.now() - s0) / dur);
          var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          try {
            w.scrollTo(0, total * e);
            if (rt.check) rt.check(); // also reveals when the preview pane is not painting
          } catch (err) {}
          if (k < 1) setTimeout(step, 16);
          else {
            stopPreview();
            resolve(true);
          }
        })();
      })();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (pv && e.key === "Escape") stopPreview();
  });

  /* section list: layout icon + preset label */
  function listInfo(sec) {
    if (!sec) return null;
    var out = {};
    if (sec.type === "article" && sec.layout && LAYOUTS[sec.layout]) {
      out.icon = LAYOUTS[sec.layout].icon;
      out.title = LAYOUTS[sec.layout].label;
      if (sec.layout === "quote" && sec.data && sec.data.quote) out.title = "“" + String(sec.data.quote).slice(0, 40) + (String(sec.data.quote).length > 40 ? "…" : "") + "”";
    }
    var a = sec.anim;
    if (a && a.preset) out.note = " · ✦ " + (a.preset === "none" ? "no animation" : PRESETS[a.preset] ? PRESETS[a.preset].label : a.preset) + (a.intensity && a.intensity !== "normal" ? " (" + a.intensity + ")" : "");
    else if (sec.layout && LAYOUTS[sec.layout]) out.note = " · " + LAYOUTS[sec.layout].label;
    return out;
  }

  /* ── editor CSS (modal controls + animated thumbnails) ── */
  var EDITOR_CSS = [
    ".ias-an-layout{margin:4px 0 12px}",
    ".ias-an-layout select{width:100%}",
    ".ias-an-layout select.ias-an-layout-hidden{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden}",
    ".ias-an-layout-l{margin:0 0 6px;font:600 12px/1.3 var(--font-ui,system-ui);letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted,#6b6358)}",
    ".ias-an-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin:0 0 10px}",
    ".ias-an-card{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;min-height:56px;margin:0;padding:8px 10px;text-align:left;border:1px solid var(--rule,#d9d1c3);border-radius:8px;background:var(--surface,#fbf8f2);color:var(--ink,#1b1a17);font:500 12px/1.35 var(--font-ui,system-ui);cursor:pointer;box-shadow:none;transform:none;text-transform:none;letter-spacing:0}",
    ".ias-an-card[hidden]{display:none}",
    ".ias-an-card b{font-weight:650;font-size:13px}",
    ".ias-an-card span{color:var(--text-muted,#6b6358)}",
    ".ias-an-card:hover{border-color:var(--ink,#1b1a17);background:var(--paper-2,#eae3d6)}",
    ".ias-an-card.is-on{border:2px solid var(--ink,#1b1a17);padding:7px 9px}",
    ".ias-an-card:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:1px}",
    ".ias-an-fields{display:grid;gap:8px;margin-top:8px}",
    ".ias-an-field{display:flex;flex-direction:column;gap:3px;font-size:12px;margin:0}",
    ".ias-an-field>span{font-weight:600;color:var(--muted,#555)}",
    ".ias-an-field textarea,.ias-an-field input,.ias-an-field select{width:100%;margin:0;box-sizing:border-box}",
    ".ias-an-img{display:flex;gap:6px;align-items:center}.ias-an-img input[type=text]{flex:1}",
    ".ias-an-rows-h{font-weight:700;font-size:12px;margin-top:6px}",
    ".ias-an-rows{display:grid;gap:8px}",
    ".ias-an-rowed{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px;align-items:end;padding:8px;border:1px solid rgba(0,0,0,.12);border-radius:8px;position:relative}",
    ".ias-an-rowed .ias-an-col-html,.ias-an-rowed .ias-an-col-src,.ias-an-rowed .ias-an-col-caption{grid-column:1/-1}",
    ".ias-an-del{position:absolute;top:4px;right:4px}",
    ".ias-an-mini{padding:4px 9px!important;margin:0!important;font-size:12px!important;width:auto!important;line-height:1.3}",
    ".ias-an-group{border:1px solid rgba(0,0,0,.14);border-radius:10px;padding:10px 12px 12px;margin:14px 0 8px}",
    ".ias-an-group legend{font-weight:700;padding:0 6px}",
    ".ias-an-hint{font-size:12px;color:var(--muted,#666);margin:0 0 8px}",
    ".ias-an-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px;max-height:230px;overflow:auto;padding:2px}",
    ".ias-an-opt{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 4px;border:1px solid rgba(0,0,0,.12);border-radius:8px;cursor:pointer;font-size:11px;text-align:center;line-height:1.2;margin:0;position:relative}",
    ".ias-an-opt input{position:absolute;opacity:0;pointer-events:none}",
    ".ias-an-opt:has(input:checked){border-color:#c99a2e;box-shadow:0 0 0 2px rgba(201,154,46,.35);background:rgba(201,154,46,.08)}",
    ".ias-an-opt:has(input:focus-visible){outline:3px solid #2e8c99;outline-offset:1px}",
    ".ias-an-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;font-size:12px}",
    ".ias-an-row label{display:flex;align-items:center;gap:6px;margin:0}",
    ".ias-an-row select,.ias-an-row input{width:auto;margin:0}.ias-an-row input{width:80px}",
    ".ias-an-tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:10px;font-size:12px}",
    ".ias-an-tools select{width:auto;margin:0;font-size:12px}",
    ".ias-an-tools[hidden]{display:none}",
    ".ias-an-tools-h{font-weight:600}",
    ".ias-an-motion select{width:100%}",
    ".ias-an-preview{margin-top:8px;width:100%}",
    ".ias-an-mline{margin:0 0 4px;font-size:13px}",
    ".ias-an-stylerow{margin:0 0 8px}.ias-an-stylerow select{max-width:100%}",
    /* Publish › Brand › Animation style: cards with looping mini demos */
    "#ias-an-style-ui h4{font:600 12px/1.3 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#6b6358);margin:0 0 8px}",
    "#ias-an-style-ui{margin:0 0 16px;padding:0 0 14px;border-bottom:1px solid var(--rule,#d9d1c3)}",
    "#ias-an-style-ui .ias-ms-hint{font-size:11px;color:var(--text-muted,#6b6358);margin:4px 0 8px;line-height:1.45}",
    "#ias-an-style-ui .ias-ms-grid{display:grid;gap:6px}",
    "#ias-an-style-ui .ias-ms-card{text-transform:none;letter-spacing:normal;font-weight:400;font-size:12px;color:inherit;display:flex;align-items:center;gap:10px;padding:7px 9px;border:1px solid var(--rule,#d9d1c3);border-radius:8px;background:var(--surface,#fbf8f2);cursor:pointer;margin:0;position:relative}",
    "#ias-an-style-ui .ias-ms-card input{position:absolute;opacity:0;pointer-events:none}",
    "#ias-an-style-ui .ias-ms-card:has(input:checked){border-color:var(--accent,#d6452f);box-shadow:0 0 0 2px var(--accent-soft,#f7ddd5)}",
    "#ias-an-style-ui .ias-ms-card:has(input:focus-visible){outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
    "#ias-an-style-ui .ias-ms-txt{display:flex;flex-direction:column;gap:2px;min-width:0}",
    "#ias-an-style-ui .ias-ms-name{font-size:13px;font-weight:600;color:var(--text,#1b1a17)}",
    "#ias-an-style-ui .ias-ms-use{font-size:11px;line-height:1.35;color:var(--text-muted,#6b6358)}",
    "#ias-an-style-ui .ias-ms-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 0}",
    "#ias-an-style-ui .ias-ms-lab{font-size:12px;font-weight:600;min-width:64px;color:var(--text-2,#3d3830)}",
    "#ias-an-style-ui .ias-ms-seg{display:flex;gap:4px;flex-wrap:wrap}",
    "#ias-an-style-ui .ias-ms-seg button{width:auto;margin:0;padding:5px 10px;font-size:12px;background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);border:1px solid var(--rule,#d9d1c3);border-radius:6px;font-weight:500}",
    "#ias-an-style-ui .ias-ms-seg button[aria-pressed=true]{background:var(--text,#1b1a17);color:var(--surface,#fbf8f2);border-color:var(--text,#1b1a17)}",
    "#ias-an-style-ui .ias-ms-pv{width:100%;margin:0}",
    /* mini demo: picture block, headline bar (3 words), two text lines, a number; one cycle = 3.6 s x speed */
    "#ias-an-style-ui .ias-ms-demo{--d:calc(3.6s*var(--ias-ms-sp,1));--k:#1b1a17;--a:#c99a2e;position:relative;flex:none;width:78px;height:50px;border-radius:6px;background:#f4efe6;overflow:hidden}",
    "#ias-an-style-ui .ias-ms-demo b{position:absolute;display:block}",
    "#ias-an-style-ui .ias-ms-demo .d-pic{left:5px;top:6px;width:26px;height:38px;border-radius:3px;background:linear-gradient(160deg,#9cc3d9,#2e8c99 55%,#c99a2e);overflow:hidden}",
    "#ias-an-style-ui .ias-ms-demo .d-dot{position:absolute;left:9px;top:13px;width:8px;height:8px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px var(--a)}",
    "#ias-an-style-ui .ias-ms-demo .d-h{left:36px;top:8px;width:36px;height:6px;display:flex;gap:2px}",
    "#ias-an-style-ui .ias-ms-demo .d-h i{flex:1;height:6px;border-radius:2px;background:var(--k)}",
    "#ias-an-style-ui .ias-ms-demo .d-t{left:36px;top:21px;width:34px;height:3px;border-radius:2px;background:var(--k);opacity:.45}",
    "#ias-an-style-ui .ias-ms-demo .d-t2{top:28px;width:26px}",
    "#ias-an-style-ui .ias-ms-demo .d-n{left:36px;top:34px;width:34px;height:12px;font:700 11px/12px Georgia,serif;color:var(--a)}",
    "#ias-an-style-ui .ias-ms-demo .d-n::after{content:'87%'}",
    "@keyframes iasD-fu{0%{opacity:0;transform:translateY(5px)}22%,84%{opacity:1;transform:none}100%{opacity:0}}",
    "@keyframes iasD-fi{0%{opacity:0}28%,84%{opacity:1}100%{opacity:0}}",
    "@keyframes iasD-sl{0%{opacity:0;transform:translateX(-12px)}20%,84%{opacity:1;transform:none}100%{opacity:0}}",
    "@keyframes iasD-wipe{0%{clip-path:inset(0 100% 0 0)}24%,84%{clip-path:inset(0 0 0 0)}100%{clip-path:inset(0 100% 0 0)}}",
    "@keyframes iasD-wipeup{0%{clip-path:inset(100% 0 0 0)}24%,84%{clip-path:inset(0 0 0 0)}100%{clip-path:inset(100% 0 0 0)}}",
    "@keyframes iasD-box{0%{clip-path:inset(30% 0 30% 0);opacity:.3}40%,86%{clip-path:inset(0 0 0 0);opacity:1}100%{clip-path:inset(30% 0 30% 0);opacity:.3}}",
    "@keyframes iasD-zoom{0%{transform:scale(1)}100%{transform:scale(1.22)}}",
    "@keyframes iasD-px{0%,100%{transform:translateY(-4px) scale(1.15)}50%{transform:translateY(4px) scale(1.15)}}",
    "@keyframes iasD-num{0%{content:'0%'}8%{content:'12%'}14%{content:'38%'}20%{content:'61%'}26%{content:'79%'}32%,100%{content:'87%'}}",
    "@keyframes iasD-pop{0%,30%{opacity:0;transform:scale(.4)}40%{opacity:1;transform:scale(1.3)}48%,88%{opacity:1;transform:scale(1)}100%{opacity:0}}",
    "@keyframes iasD-soft{0%,30%{opacity:0;transform:scale(.7)}44%,88%{opacity:1;transform:scale(1)}100%{opacity:0}}",
    "#ias-an-style-ui .ias-ms-demo[data-p=fu] .d-pic{animation:iasD-fu var(--d) ease infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=fi] .d-pic{animation:iasD-fi var(--d) ease infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=sl] .d-pic{animation:iasD-sl var(--d) ease infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=wipe] .d-pic{animation:iasD-wipe var(--d) cubic-bezier(.7,0,.2,1) infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=wipeup] .d-pic{animation:iasD-wipeup var(--d) cubic-bezier(.7,0,.2,1) infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=box] .d-pic{animation:iasD-box var(--d) cubic-bezier(.33,0,.2,1) infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-p=zoom] .d-pic{background-size:100% 100%;animation:iasD-zoom var(--d) ease-out infinite alternate}",
    "#ias-an-style-ui .ias-ms-demo[data-p=px] .d-pic{animation:iasD-px var(--d) ease-in-out infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-h=fu] .d-h{animation:iasD-fu var(--d) ease infinite .15s}",
    "#ias-an-style-ui .ias-ms-demo[data-h=fi] .d-h{animation:iasD-fi var(--d) ease infinite .15s}",
    "#ias-an-style-ui .ias-ms-demo[data-h=sl] .d-h{animation:iasD-sl var(--d) cubic-bezier(.2,.7,.2,1) infinite .15s}",
    "#ias-an-style-ui .ias-ms-demo[data-h=wipe] .d-h{animation:iasD-wipe var(--d) cubic-bezier(.7,0,.2,1) infinite .15s}",
    "#ias-an-style-ui .ias-ms-demo[data-h=lines] .d-h i{animation:iasD-fu var(--d) ease infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-h=lines] .d-h i:nth-child(2){animation-delay:.25s}.ias-ms-demo[data-h=lines] .d-h i:nth-child(3){animation-delay:.5s}",
    "#ias-an-style-ui .ias-ms-demo[data-t=fu] .d-t{animation:iasD-fu var(--d) ease infinite .35s}",
    "#ias-an-style-ui .ias-ms-demo[data-t=fi] .d-t{animation:iasD-fi var(--d) ease infinite .35s}",
    "#ias-an-style-ui .ias-ms-demo[data-t=fu] .d-t2,#ias-an-style-ui .ias-ms-demo[data-t=fi] .d-t2{animation-delay:.45s}",
    "#ias-an-style-ui .ias-ms-demo[data-n=count] .d-n::after{animation:iasD-num var(--d) steps(1) infinite .5s}",
    "#ias-an-style-ui .ias-ms-demo[data-pop=bounce] .d-dot{animation:iasD-pop var(--d) ease infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-pop=soft] .d-dot,#ias-an-style-ui .ias-ms-demo[data-pop=step] .d-dot{animation:iasD-soft var(--d) ease-out infinite}",
    "#ias-an-style-ui .ias-ms-demo[data-pop=snap] .d-dot{animation:iasD-soft var(--d) cubic-bezier(.2,.7,.2,1) infinite}",

    /* demos play on the chosen card and on hover / focus; still otherwise */
    "#ias-an-style-ui .ias-ms-card:not(:hover):not(:focus-within):not(:has(input:checked)) .ias-ms-demo *,#ias-an-style-ui .ias-ms-card:not(:hover):not(:focus-within):not(:has(input:checked)) .ias-ms-demo *::after{animation:none}",
    "@media (prefers-reduced-motion: reduce){#ias-an-style-ui .ias-ms-demo *,#ias-an-style-ui .ias-ms-demo *::after{animation:none!important}}",
    "#article-section-editor mark{background:rgba(255,206,72,.6);color:inherit}",
    "#article-section-editor .ias-count{border-bottom:2px dotted #c99a2e}",
    "#article-section-editor [data-anim]{box-shadow:-6px 0 0 -3px #c99a2e}",
    ".ias-an-picsize{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0 4px;font-size:13px;color:var(--text-2,#3d3830)}.ias-an-picsize select{width:auto;margin:0;padding:4px 8px;font-size:13px}",
    "#article-section-editor p[data-ias-size=text] img{max-width:62%}#article-section-editor p[data-ias-size=full] img{outline:3px solid #2e8c99;outline-offset:2px}",
    /* thumbnails */
    ".ias-th{position:relative;display:block;width:60px;height:40px;border-radius:6px;background:#f4efe6;overflow:hidden;flex:none;--a:#c99a2e;--k:#1b1a17}",
    ".ias-th i{position:absolute;left:8px;right:8px;height:5px;border-radius:3px;background:var(--k);opacity:.72}",
    ".ias-th i:nth-child(1){top:9px}.ias-th i:nth-child(2){top:18px;right:16px}.ias-th i:nth-child(3){top:27px;right:24px}",
    ".ias-th::before,.ias-th::after{content:'';position:absolute}",
    ".ias-th-auto i{opacity:.25}.ias-th-auto::after{content:'A';inset:0;display:grid;place-items:center;font:700 16px/1 Georgia,serif;color:var(--a)}",
    ".ias-th-none i{opacity:.35}",
    "@keyframes iasT-fu{0%{opacity:0;transform:translateY(7px)}30%,80%{opacity:.72;transform:none}100%{opacity:0}}",
    "@keyframes iasT-sl{0%{opacity:0;transform:translateX(-24px)}30%,80%{opacity:.72;transform:none}100%{opacity:0}}",
    "@keyframes iasT-tw{0%{transform:scaleX(0)}40%,85%{transform:scaleX(1)}100%{transform:scaleX(0)}}",
    "@keyframes iasT-zoom{0%{transform:scale(1)}100%{transform:scale(1.35)}}",
    "@keyframes iasT-px{0%,100%{transform:translateY(-6px)}50%{transform:translateY(6px)}}",
    "@keyframes iasT-wipe{0%{clip-path:inset(0 100% 0 0)}45%,90%{clip-path:inset(0 0 0 0)}100%{clip-path:inset(0 100% 0 0)}}",
    "@keyframes iasT-up{0%{transform:translateY(22px)}100%{transform:translateY(-22px)}}",
    "@keyframes iasT-ba{0%,100%{left:20%}50%{left:80%}}",
    "@keyframes iasT-num{0%{content:'0'}20%{content:'12'}40%{content:'47'}60%{content:'81'}80%,100%{content:'99'}}",
    "@keyframes iasT-ring{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}",
    "@keyframes iasT-strip{0%{transform:translateX(0)}100%{transform:translateX(-40px)}}",
    "@keyframes iasT-bg{0%,100%{background:#f4efe6}33%{background:#d9e8f5}66%{background:#f7d9cf}}",
    "@keyframes iasT-card{0%{opacity:0;transform:scale(.6)}35%,85%{opacity:1;transform:none}100%{opacity:0}}",
    "@keyframes iasT-ls{0%{letter-spacing:6px;opacity:0}45%,85%{letter-spacing:0;opacity:1}100%{opacity:0}}",
    ".ias-th-fade-up i,.ias-th-line-by-line i{animation:iasT-fu 2.6s ease infinite}",
    "@keyframes iasT-fi{0%{opacity:0}35%,80%{opacity:.72}100%{opacity:0}}.ias-th-fade-in i{animation:iasT-fi 2.6s ease infinite}",
    ".ias-th-line-by-line i:nth-child(2){animation-delay:.25s}.ias-th-line-by-line i:nth-child(3){animation-delay:.5s}",
    ".ias-th-slide-in i{animation:iasT-sl 2.6s cubic-bezier(.2,.7,.2,1) infinite}",
    ".ias-th-word-by-word i{animation:iasT-fu 2.6s ease infinite;right:auto;width:12px}",
    ".ias-th-word-by-word i:nth-child(1){left:8px}.ias-th-word-by-word i:nth-child(2){top:9px;left:24px;animation-delay:.18s}.ias-th-word-by-word i:nth-child(3){top:9px;left:40px;animation-delay:.36s}",
    ".ias-th-typewriter i{transform-origin:0 50%;animation:iasT-tw 2.8s steps(7) infinite}",
    ".ias-th-typewriter i:nth-child(2){animation-delay:.4s}.ias-th-typewriter i:nth-child(3){animation-delay:.8s}",
    ".ias-th-highlight-sweep::before{left:6px;top:15px;height:11px;width:48px;background:#ffd24d;transform-origin:0 50%;animation:iasT-tw 2.6s ease infinite}",
    ".ias-th-highlight-sweep i{z-index:1}",
    ".ias-th-slow-zoom::before,.ias-th-parallax::before,.ias-th-reveal-wipe::before{inset:0;background:linear-gradient(160deg,#9cc3d9,#2e8c99 55%,#c99a2e)}",
    ".ias-th-slow-zoom::before{animation:iasT-zoom 3s ease-out infinite alternate}",
    ".ias-th-parallax::before{inset:-8px 0;animation:iasT-px 3s ease-in-out infinite}",
    ".ias-th-reveal-wipe::before{animation:iasT-wipe 2.8s cubic-bezier(.6,.1,.2,1) infinite}",
    ".ias-th-slow-zoom i,.ias-th-parallax i,.ias-th-reveal-wipe i,.ias-th-before-after i,.ias-th-count-up i,.ias-th-progress-ring i,.ias-th-chapter-card i,.ias-th-pull-quote i,.ias-th-horizontal-strip i{display:none}",
    ".ias-th-pinned-image::before{left:6px;top:6px;width:22px;height:28px;border-radius:3px;background:linear-gradient(160deg,#9cc3d9,#2e8c99)}",
    ".ias-th-pinned-image i,.ias-th-sticky-split i{left:32px;right:6px;animation:iasT-up 2.6s linear infinite}",
    ".ias-th-sticky-split::before{left:0;top:0;bottom:0;width:28px;background:linear-gradient(160deg,#f7d9cf,#d6452f)}",
    ".ias-th-before-after::before{inset:0;background:linear-gradient(90deg,#c9c3b6 50%,#2e8c99 50%)}",
    ".ias-th-before-after::after{top:0;bottom:0;width:2px;background:#fff;animation:iasT-ba 3s ease-in-out infinite}",
    ".ias-th-count-up::after{content:'0';inset:0;display:grid;place-items:center;font:700 17px/1 Georgia,serif;color:var(--a);animation:iasT-num 2.4s steps(1) infinite}",
    ".ias-th-progress-ring::before{left:16px;top:6px;width:28px;height:28px;box-sizing:border-box;border-radius:50%;border:4px solid rgba(0,0,0,.1);border-top-color:var(--a);border-right-color:var(--a);animation:iasT-ring 2.4s linear infinite}",
    ".ias-th-bar-grow i{background:var(--a);transform-origin:0 50%;animation:iasT-tw 2.6s ease infinite}",
    ".ias-th-bar-grow i:nth-child(2){animation-delay:.2s}.ias-th-bar-grow i:nth-child(3){animation-delay:.4s}",
    ".ias-th-horizontal-strip::before{left:6px;top:8px;width:96px;height:24px;background:repeating-linear-gradient(90deg,#2e8c99 0 18px,transparent 18px 24px);animation:iasT-strip 2.6s linear infinite alternate}",
    ".ias-th-color-shift{animation:iasT-bg 3s linear infinite}",
    ".ias-th-chapter-card::before{left:12px;right:12px;top:8px;bottom:8px;border-radius:4px;background:var(--k);animation:iasT-card 2.6s ease infinite}",
    ".ias-th-pull-quote::after{content:'\\201CAa\\201D';inset:0;display:grid;place-items:center;font:italic 700 14px/1 Georgia,serif;color:var(--k);animation:iasT-ls 2.8s ease infinite}",
    ".ias-an-opt:not(:hover):not(:has(input:checked)) .ias-th{animation-play-state:paused}",
    "@media (prefers-reduced-motion: reduce){.ias-th,.ias-th *,.ias-th::before,.ias-th::after{animation:none!important}}",
  ].join("\n");
  function injectEditorCSS() {
    if (document.getElementById("ias-anim-editor-css")) return;
    var st = document.createElement("style");
    st.id = "ias-anim-editor-css";
    st.textContent = EDITOR_CSS;
    document.head.appendChild(st);
  }

  function mountAll() {
    injectEditorCSS();
    mountArticle();
    mountSimple("hotspot", "hotspot-section-modal");
    mountSimple("video", "video-section-modal");
    mountPicker();
  }

  registerQuill();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(mountAll, 0); });
  else mountAll();
  window.addEventListener("ias:project-loaded", function () {
    var a = AS();
    if (a) delete a.motionStyle;
    setTimeout(syncPicker, 0);
  });
  ["ias:history-change", "ias:change"].forEach(function (ev) {
    window.addEventListener(ev, function () { setTimeout(syncPicker, 0); });
  });

  window.IAS_ANIMATE = {
    PRESETS: PRESETS,
    STYLES: STYLES,
    LAYOUTS: LAYOUTS,
    SPEED: SPEED,
    inject: inject,
    buildConfig: buildConfig,
    renderArticleSection: renderArticleSection,
    attrs: attrs,
    fillModal: fillModal,
    readModal: readModal,
    listInfo: listInfo,
    isDark: isDark,
    STYLE_ORDER: STYLE_ORDER,
    SPEEDS: SPEEDS,
    getMotionStyle: getMotionStyle,
    setMotionStyle: setMotionStyle,
    getMotionOptions: getMotionOptions,
    setMotionOptions: setMotionOptions,
    styleId: styleId,
    openStylePanel: openStylePanel,
    mountStylePanel: mountStylePanel,
    applySectionOpts: applySectionOpts,
    sectionOpts: sectionOpts,
    normAnim: normAnim,
    pacingExtra: pacingExtra,
    previewAnimations: previewAnimations,
    stopPreview: stopPreview,
    runtime: iasAnimateRuntime,
    css: CSS_TEXT,
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
