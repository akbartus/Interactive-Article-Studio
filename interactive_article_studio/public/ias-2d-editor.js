/* ias-2d-editor.js — visual editor for the interactive 2D blocks (IAS.blocks2dEditor).
 * Plain JavaScript, classic script, no build, no libraries. Loaded in <head> of index.html right after
 * ias-hotspots.js, so its window keydown capture listener runs before the studio's global shortcuts
 * (Escape would otherwise close the Article Builder dialog underneath, Delete would delete a 3D object).
 *
 *   IAS.blocks2dEditor.open(sectionIndex, {fromModal})   full-window editor for one ias2d section
 *   IAS.blocks2dEditor.close() / isOpen()
 *
 * Opened from the Article Builder section dialog ("Edit block visually…", ias-2d-blocks.js addNote).
 * It edits articleStructure.sections[i].data in place. Every action (move a frame, add a stop, paste
 * a table, replace a picture…) is one undo step: the data is cleaned with IAS.sanitizeData and
 * IAS.history.capture("2D block: …") records a project snapshot, so the studio's Undo / Redo (and
 * ⌘Z / Ctrl+Z) take changes back one at a time, also after the editor is closed. The editor root
 * carries "ias-safety-ui" so the history's automatic change detection ignores its clicks and typing
 * (no duplicate steps). After undo/redo the editor re-reads the section and re-draws.
 *
 * Block data formats: templates/2D-BLOCKS.md. Pictures: /api/upload (studio server) → uploads/…;
 * without a server (static hosting) a data: URL (JPEG/PNG re-encoded to WebP ≤1600 px when smaller).
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.blocks2dEditor) return;

  var S = { open: false, idx: -1, block: "", sel: 0, view: "desktop", part: "", session: 0, fromModal: false, modalIdx: -1, prevFocus: null, play: 0 };
  var R = null;
  var P_SVG = "ias2de-s-", P_MAP = "ias2de-m-";
  var isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform || "");
  // shape of the reader's picture area (width / height) for the zoomPan frames
  var VIEW = { full: { desktop: 1280 / 800, phone: 390 / 844 }, side: { desktop: 1.0, phone: 0.74 } };
  var CHART_NAMES = { bar: "Bars (sideways)", column: "Columns", line: "Line", donut: "Ring (parts of a whole)", waffle: "Squares (out of 100)", ranking: "Ranking", stat: "Big numbers" };

  /* ───────────────────────── small helpers ───────────────────────── */
  function h(tag, a, kids) {
    var e = document.createElement(tag);
    if (a) Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k === "html") e.innerHTML = v; // only markup built or sanitized here
      else if (k === "class") e.className = v;
      else if (k === "style") e.style.cssText = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return e;
  }
  function btn(text, onclick, a) {
    a = a || {};
    a.type = "button";
    a.text = text;
    a.onclick = onclick;
    if (!a.class) a.class = "ias2de-btn";
    return h("button", a);
  }
  function clone(o) {
    if (Array.isArray(o)) return o.map(clone);
    if (o && typeof o === "object") {
      var r = {};
      for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = clone(o[k]);
      return r;
    }
    return o; // strings are shared, not copied (big data: URLs)
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v, d) {
    if (typeof v === "string") v = v.replace(/[,\s]/g, "");
    v = Number(v);
    return isFinite(v) ? v : d;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function pct(v, d) { v = num(v, d); if (v > 1 && v <= 100) v = v / 100; return clamp(v, 0, 1); }
  function plain(s) {
    return String(s == null ? "" : s).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function short(s, n) { s = plain(s); n = n || 60; return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function moveItem(a, from, to) { if (!a || from === to || from < 0 || from >= a.length) return; var x = a.splice(from, 1)[0]; a.splice(clamp(to, 0, a.length), 0, x); }
  function idSafe(s) { return String(s == null ? "" : s).replace(/[^\w\-:.]/g, ""); }
  function listOf(v) { return arr(typeof v === "string" ? v.split(/[\s,]+/) : v).map(idSafe).filter(Boolean); }
  function reduced() {
    try { return document.documentElement.classList.contains("ias-rm") || W.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }
  function notify(msg, kind) {
    if (typeof W.showNotification === "function") W.showNotification(msg, kind || "info");
    else if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
  }
  function announce(msg) { if (R) { R.live.textContent = ""; setTimeout(function () { if (R) R.live.textContent = msg; }, 30); } }
  function isTyping(t) {
    if (!t || !t.tagName) return false;
    if (t.isContentEditable) return true;
    if (t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
    return t.tagName === "INPUT" && !/^(button|checkbox|radio|range|file|submit|reset|color)$/i.test(t.type || "");
  }
  // pictures in block data: http(s), uploads/…, data:image/*, or a relative path (template assets)
  function okUrl(u) {
    u = String(u || "").trim();
    if (!u) return false;
    var m = /^([a-z][a-z0-9+.\-]*):/i.exec(u.replace(/[\u0000-\u0020]/g, ""));
    if (!m) return !/^\/\//.test(u);
    var sc = m[1].toLowerCase();
    if (sc === "http" || sc === "https") return true;
    return sc === "data" && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(u);
  }
  function parseNum(s) {
    s = String(s == null ? "" : s).trim().replace(/[\s\u00a0]/g, "").replace(/^[$€£¥]/, "").replace(/%$/, "").replace(/−/g, "-");
    if (/^[+\-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
    else if (/^[+\-]?\d+,\d+$/.test(s)) s = s.replace(",", "."); // 3,5 → 3.5
    if (!/^[+\-]?(\d+\.?\d*|\.\d+)(e[+\-]?\d+)?$/i.test(s)) return null;
    var v = Number(s);
    return isFinite(v) ? v : null;
  }

  /* ───────────────────────── the section being edited ───────────────────────── */
  function sections() { try { return articleStructure.sections; } catch (e) { return null; } } // eslint-disable-line no-undef
  function sec() {
    var a = sections(), s = a && a[S.idx];
    return s && s.layout === "ias2d" && s.data && s.data.block === S.block ? s : null;
  }
  function D() { var s = sec(); return s ? s.data : null; }

  /* history: one snapshot per action */
  var pend = null;
  // a text field still being typed in is its own step, before the action that follows
  function blurField() {
    var a = document.activeElement;
    if (R && a && R.root.contains(a) && isTyping(a) && a.tagName !== "SELECT") { try { a.blur(); } catch (e) {} }
  }
  function commit(label) {
    blurField();
    var d = D();
    if (d && IAS.sanitizeData) { try { IAS.sanitizeData(d); } catch (e) {} }
    var r = null;
    S.committing = true; // our own step: onHistory must not re-draw in the middle of an action
    try { r = IAS.history && IAS.history.capture ? IAS.history.capture("2D block: " + label) : null; } catch (e) {}
    S.committing = false;
    changed();
    renderTools();
    return r;
  }
  function commitSoon(label, ms) {
    if (pend) clearTimeout(pend.t);
    pend = { label: label, t: setTimeout(function () { var l = pend && pend.label; pend = null; if (l) commit(l); }, ms || 800) };
  }
  function flushPend() {
    if (!pend) return;
    clearTimeout(pend.t);
    var l = pend.label;
    pend = null;
    commit(l);
  }
  function act(label, fn) {
    blurField();
    flushPend();
    var d = D();
    if (!d) return;
    if (fn(d) === false) return;
    commit(label);
    render();
  }
  function changed() {
    try { if (typeof W.updateSectionsList === "function") W.updateSectionsList(); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
  }

  /* ───────────────────────── pictures ───────────────────────── */
  var serverOK = null;
  function readAs(blob, how) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result || "")); };
      fr.onerror = function () { rej(fr.error); };
      if (how === "text") fr.readAsText(blob); else fr.readAsDataURL(blob);
    });
  }
  function compact(blob) {
    if (!/^image\/(jpeg|png)$/.test(blob.type) || typeof createImageBitmap !== "function") return Promise.resolve(blob);
    return createImageBitmap(blob).then(function (bmp) {
      var k = Math.min(1, 1600 / Math.max(1, bmp.width));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      return new Promise(function (res) { c.toBlob(function (b) { res(b && b.type === "image/webp" && b.size < blob.size ? b : blob); }, "image/webp", 0.8); });
    }).catch(function () { return blob; });
  }
  function savePicture(file) {
    if (!file || !/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/i.test(file.type || "")) return Promise.reject(new Error("That file is not a picture. Use JPEG, PNG, WebP, GIF, AVIF or SVG."));
    var server = serverOK !== false && location.protocol !== "file:" ? (function () {
      var fd = new FormData();
      fd.append("file", file, file.name || "picture");
      return fetch("/api/upload", { method: "POST", body: fd, credentials: "same-origin" }).then(function (r) {
        var ct = r.headers.get("content-type") || "";
        return r.ok && ct.indexOf("json") >= 0 ? r.json() : null;
      }).then(function (b) { return b && b.url ? b.url : null; }, function () { return null; });
    })() : Promise.resolve(null);
    return server.then(function (url) {
      if (url) { serverOK = true; return url; }
      serverOK = false;
      if (/svg/i.test(file.type)) {
        return readAs(file, "text").then(function (t) {
          if (/<script|\bon[a-z]+\s*=|javascript:|<foreignObject/i.test(t)) throw new Error("That drawing file contains program code, so it can't be used. Use a plain drawing or a photo (PNG or JPEG).");
          return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(t);
        });
      }
      return compact(file).then(function (b) {
        if (b.size > 6 * 1024 * 1024) throw new Error("That picture is very large (" + Math.round(b.size / 1048576) + " MB). Use a smaller one, or open the studio on your office computer, where big pictures work.");
        return readAs(b);
      });
    });
  }
  var natCache = {};
  function natSize(src) {
    var key = String(src).length > 300 ? String(src).slice(0, 120) + String(src).length + String(src).slice(-120) : String(src);
    if (natCache[key]) return Promise.resolve(natCache[key]);
    return new Promise(function (res) {
      var i = new Image();
      i.onload = function () { natCache[key] = { w: i.naturalWidth || 1, h: i.naturalHeight || 1 }; res(natCache[key]); };
      i.onerror = function () { res(null); };
      i.src = src;
    });
  }
  // file picker → saved picture(s) → cb(url, size) per file
  function pickImages(cb, multiple) {
    if (!R) return;
    R.file.__raw = null;
    R.file.multiple = !!multiple;
    R.file.value = "";
    R.file.__cb = cb;
    R.file.click();
  }
  function takeFiles(files, cb) {
    files = Array.prototype.slice.call(files || []).filter(Boolean);
    if (!files.length) return;
    var sid = S.session;
    announce("Saving the picture…");
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return savePicture(f).then(function (url) {
          return natSize(url).then(function (n) {
            if (sid !== S.session || !S.open) return;
            if (!n) { notify("Could not open that picture.", "error"); return; }
            cb(url, n, f);
          });
        }, function (err) { notify(err.message || String(err), "warning"); });
      });
    });
    return chain.then(function () { if (serverOK === false) announce("Picture added (kept inside the article)."); });
  }
  function pastedPicture(e) {
    var it = e.clipboardData && e.clipboardData.items;
    for (var i = 0; it && i < it.length; i++) if (it[i].kind === "file" && /^image\//.test(it[i].type)) return it[i].getAsFile();
    return null;
  }
  function hasFiles(e) { try { return Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") !== -1; } catch (er) { return false; } }
  function dropTarget(el, cb, multiple) {
    el.addEventListener("dragover", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = "copy"; } catch (er) {}
      el.classList.add("is-over");
    });
    el.addEventListener("dragleave", function () { el.classList.remove("is-over"); });
    el.addEventListener("drop", function (e) {
      el.classList.remove("is-over");
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      var fs = e.dataTransfer.files;
      takeFiles(multiple ? fs : [fs[0]], cb);
    });
  }

  // Diagram steps: the reporter's own drawing. SVG → replaces the drawing (sanitized, steps kept);
  // a photo → the block becomes Zoom & pan with the same step texts (one undo step).
  function ownDrawing() {
    if (!R) return;
    R.file.multiple = false;
    R.file.value = "";
    R.file.__cb = null;
    R.file.__raw = function (f) {
      if (!f) return;
      if (/svg/i.test(f.type || "") || /\.svg$/i.test(f.name || "")) {
        readAs(f, "text").then(function (t) {
          var clean = IAS.sanitizeHTML ? IAS.sanitizeHTML(String(t).replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, "")) : "";
          if (!/<svg[\s>]/i.test(clean)) { notify("That SVG file could not be read as a drawing.", "warning"); return; }
          act("own drawing", function (x) {
            if (!x.templateSvg) { x.templateSvg = x.svg; if (x.svgPortrait) x.templatePortrait = x.svgPortrait; }
            x.svg = clean;
            delete x.svgPortrait;
          });
          notify("Your drawing is in place. Steps keep their texts; parts light up where your drawing uses the same ids.", "success");
        }, function () { notify("Could not read that file.", "warning"); });
        return;
      }
      takeFiles([f], function (u) {
        var s0 = sec();
        if (!s0) return;
        var steps = arr(s0.data.steps).map(function (st) { return { text: stepText(st), x: 0.5, y: 0.5, scale: 1 }; });
        var nd = { block: "zoomPan", src: u, alt: "", steps: steps.length ? steps : [{ text: "", x: 0.5, y: 0.5, scale: 1 }], layout: "side" };
        if (s0.data.caption) nd.caption = s0.data.caption;
        if (s0.data.credit) nd.credit = s0.data.credit;
        s0.data = nd;
        S.block = "zoomPan";
        S.altNudge = "zp-pic";
        commit("own picture for the drawing");
        render();
        notify("The block is now a “Zoomed picture” with your picture and the same step texts. Drag each step's frame to the part it talks about.", "success");
      });
    };
    R.file.click();
  }

  /* A5: a [placeholder] such as "[Year]" is selected whole on the first click or tap (also on phones),
   * so typing replaces it. Later clicks place the caret as usual. */
  var PH_RE = /\[[^\[\]\n]{1,200}\]/g;
  function phRange(v, at, any) {
    PH_RE.lastIndex = 0;
    var m, first = null;
    while ((m = PH_RE.exec(v))) {
      if (!first) first = [m.index, m.index + m[0].length];
      if (at != null && at >= m.index && at <= m.index + m[0].length) return [m.index, m.index + m[0].length];
    }
    return any ? first : null;
  }
  function phWire(inp) {
    var fresh = false;
    var pick = function (any) {
      if (!fresh || document.activeElement !== inp) return;
      fresh = false;
      var v = inp.value, s0 = inp.selectionStart, e0 = inp.selectionEnd;
      if (s0 == null) return;
      if (s0 !== e0 && !(s0 === 0 && e0 === v.length)) return; // the reader already selected something
      var r = phRange(v, s0 === e0 ? s0 : null, any || (s0 === 0 && e0 === v.length));
      if (r) try { inp.setSelectionRange(r[0], r[1]); } catch (e) {}
    };
    inp.addEventListener("focus", function () { fresh = true; setTimeout(function () { pick(true); }, 160); });
    inp.addEventListener("pointerup", function () { setTimeout(function () { pick(false); }, 0); });
    inp.addEventListener("click", function () { setTimeout(function () { pick(false); }, 0); });
    inp.addEventListener("blur", function () { fresh = false; });
  }
  function phWireRich(ed) {
    var fresh = false;
    var pick = function (any) {
      if (!fresh || document.activeElement !== ed) return;
      fresh = false;
      var sl = W.getSelection && W.getSelection();
      if (!sl || !sl.rangeCount || !sl.isCollapsed) return;
      var n = sl.anchorNode, off = sl.anchorOffset;
      if (!n || !ed.contains(n)) return;
      if (n.nodeType !== 3) { // caret between nodes (keyboard focus): the first text node with a placeholder
        if (!any) return;
        var tw = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT), t;
        while ((t = tw.nextNode())) { if (phRange(t.nodeValue, null, true)) { n = t; off = null; break; } }
        if (!n || n.nodeType !== 3) return;
      }
      var r = phRange(n.nodeValue, off, any);
      if (!r) return;
      try { var rg = document.createRange(); rg.setStart(n, r[0]); rg.setEnd(n, r[1]); sl.removeAllRanges(); sl.addRange(rg); } catch (e) {}
    };
    ed.addEventListener("focus", function () { fresh = true; setTimeout(function () { pick(true); }, 160); });
    ed.addEventListener("pointerup", function () { setTimeout(function () { pick(false); }, 0); });
    ed.addEventListener("blur", function () { fresh = false; });
  }

  /* ───────────────────────── side-panel parts ───────────────────────── */
  function group(title, kids, cls) {
    return h("section", { class: "ias2de-group" + (cls ? " " + cls : "") }, [title ? h("h3", { text: title }) : null].concat(kids || []));
  }
  var fieldN = 0;
  // o: {label, fk, value, area, rows, type, min, max, step, required, hint, placeholder, onInput(v), onChange(v) → label|false, relabel}
  function field(o) {
    var id = "ias2de-f" + ++fieldN;
    var inp = o.area ? h("textarea", { rows: String(o.rows || 3) }) : h("input", { type: o.type === "number" ? "text" : o.type || "text" });
    if (o.type === "number") inp.setAttribute("inputmode", "decimal");
    inp.id = id;
    inp.setAttribute("data-fk", o.fk);
    inp.value = o.value == null ? "" : String(o.value);
    if (o.placeholder) inp.placeholder = o.placeholder;
    if (o.max != null && o.type !== "number") inp.maxLength = o.max;
    if (o.type !== "number") phWire(inp);
    var wrap = h("div", { class: "ias2de-field" }, [h("label", { for: id, text: o.label }), inp]);
    var msg = null;
    if (o.required || o.hint) {
      msg = h("p", { class: "ias2de-hint", id: id + "-h" });
      inp.setAttribute("aria-describedby", id + "-h");
      wrap.appendChild(msg);
    }
    function sync() {
      if (!msg) return;
      var empty = !!o.required && !inp.value.trim();
      // A8: the message keeps its place (and its length) once the field is filled, so nothing below jumps
      var done = o.hint || (o.required ? String(o.required).replace(/^Needed:\s*/, "").replace(/^./, function (c) { return c.toUpperCase(); }) : "");
      msg.textContent = empty ? o.required : done;
      wrap.classList.toggle("is-missing", empty);
      if (o.required) inp.setAttribute("aria-invalid", empty ? "true" : "false");
    }
    sync();
    var before = inp.value;
    inp.addEventListener("input", function () {
      sync();
      if (o.onInput) {
        o.onInput(inp.value);
        if (o.relabel != null) relabel(o.relabel, inp.value);
        if (S.light) S.light();
      }
    });
    inp.addEventListener("change", function () {
      if (inp.value === before) return;
      var r = o.onChange ? o.onChange(inp.value) : null;
      if (r === false) {
        inp.value = before;
        if (o.onInput) o.onInput(before);
        sync();
        if (S.light) S.light();
        return;
      }
      before = inp.value;
      commit(typeof r === "string" ? r : "edit " + o.label.replace(/\s*\(.*$/, "").toLowerCase());
      if (S.light) S.light();
      // no full re-draw here: the click that moved the focus must still land on its button
    });
    return wrap;
  }
  // rich text box (contenteditable): readers' text with bold/italic/links, never raw HTML tags.
  // Stores sanitized HTML; ⌘/Ctrl+B and ⌘/Ctrl+I work; pasting keeps the words only.
  function richF(label, fk, obj, key, o) {
    var id = "ias2de-f" + ++fieldN;
    var x = obj() || {};
    var v0 = String(x[key] == null ? "" : x[key]);
    var ed = h("div", { id: id, class: "ias2de-rich", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-labelledby": id + "-l", "data-fk": fk, spellcheck: "true" });
    ed.style.minHeight = (o.rows || 3) * 1.45 + 0.9 + "em";
    var html = /<[a-z][^>]*>/i.test(v0) ? v0 : v0 ? v0.split(/\n\s*\n/).map(function (p) { return "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>"; }).join("") : "";
    if (IAS.safeSetHTML) IAS.safeSetHTML(ed, html); else ed.innerHTML = IAS.sanitizeHTML ? IAS.sanitizeHTML(html) : esc(plain(html));
    phWireRich(ed);
    var wrap = h("div", { class: "ias2de-field" }, [h("label", { id: id + "-l", for: id, text: label, onclick: function () { ed.focus(); } }), ed,
      h("p", { class: "ias2de-hint", text: "Write as in a word processor: " + (isMac ? "⌘B" : "Ctrl+B") + " bold, " + (isMac ? "⌘I" : "Ctrl+I") + " italic, Enter starts a new paragraph." })]);
    var read = function () {
      var out = IAS.sanitizeHTML ? IAS.sanitizeHTML(ed.innerHTML) : ed.innerHTML;
      out = out.replace(/<div>/gi, "<p>").replace(/<\/div>/gi, "</p>").replace(/<p><br><\/p>/gi, "").trim();
      return plain(out) ? out : "";
    };
    var before = read();
    ed.addEventListener("paste", function (e) {
      var t = e.clipboardData && e.clipboardData.getData("text/plain");
      if (t == null) return;
      e.preventDefault();
      document.execCommand("insertText", false, t);
    });
    // also called by the dialog's key trap (window, capture), which stops the event before it reaches here
    ed.addEventListener("keydown", ed.__richKey = function (e) {
      if (e.__iasRich) return;
      e.__iasRich = true;
      var mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && !e.altKey && /^[bi]$/i.test(e.key)) { e.preventDefault(); document.execCommand(e.key.toLowerCase() === "b" ? "bold" : "italic"); }
      // ⌘/Ctrl+A: all of this field's text (not the whole dialog)
      if (mod && !e.altKey && !e.shiftKey && /^a$/i.test(e.key)) {
        e.preventDefault();
        try { var rg = document.createRange(); rg.selectNodeContents(ed); var sl = W.getSelection(); sl.removeAllRanges(); sl.addRange(rg); } catch (er) {}
      }
    });
    ed.addEventListener("input", function () {
      var t = obj(); if (!t) return;
      var v = read();
      if (v === "" && o.dropEmpty) delete t[key]; else t[key] = v;
      if (o.relabel != null) relabel(o.relabel, plain(v));
      if (S.light) S.light();
    });
    ed.addEventListener("blur", function () {
      var v = read();
      if (v === before) return;
      before = v;
      var t = obj(); if (!t) return;
      if (v === "" && o.dropEmpty) delete t[key]; else t[key] = v;
      commit("edit " + (o.label || label).replace(/\s*\(.*$/, "").toLowerCase());
      if (S.light) S.light();
    });
    return wrap;
  }
  // text field bound to obj()[key]
  function textF(label, fk, obj, key, o) {
    o = o || {};
    if (o.area && !o.plain && !/alt text|description/i.test(label)) return richF(label, fk, obj, key, o);
    var x = obj() || {};
    return field({
      label: label, fk: fk, value: x[key] == null ? "" : x[key], area: o.area, rows: o.rows, required: o.required, hint: o.hint, placeholder: o.placeholder, relabel: o.relabel, max: o.max,
      onInput: function (v) { var t = obj(); if (t) { if (v === "" && o.dropEmpty) delete t[key]; else t[key] = v; } },
      onChange: function (v) { var t = obj(); if (!t) return false; if (v === "" && o.dropEmpty) delete t[key]; else t[key] = v; return o.label || undefined; },
    });
  }
  // number field (validated on change)
  function numF(label, fk, value, min, max, set, o) {
    o = o || {};
    return field({
      label: label, fk: fk, value: value == null ? "" : value, type: "number", hint: o.hint || (min != null && max != null ? "From " + min + " to " + max + "." : ""),
      onChange: function (v) {
        if (v.trim() === "" && o.allowEmpty) { set(null); return o.label; }
        var n = parseNum(v);
        if (n == null) { notify("“" + v + "” is not a number. Type for example 12 or 3.5.", "warning"); return false; }
        if ((min != null && n < min) || (max != null && n > max)) { notify(label.replace(/\s*\(.*$/, "") + ": use a number from " + min + " to " + max + ".", "warning"); return false; }
        set(n);
        return o.label;
      },
    });
  }
  function checkF(label, fk, checked, set) {
    var id = "ias2de-f" + ++fieldN;
    var c = h("input", { type: "checkbox", id: id, "data-fk": fk });
    c.checked = !!checked;
    c.addEventListener("change", function () { set(c.checked); });
    return h("div", { class: "ias2de-check" }, [c, h("label", { for: id, text: label })]);
  }
  function seg(label, opts, cur, set) {
    var g = h("div", { class: "ias2de-seg", role: "group", "aria-label": label }, [h("span", { class: "ias2de-seg-l", text: label })]);
    opts.forEach(function (o) {
      g.appendChild(btn(o[1], function () { set(o[0]); }, { class: "ias2de-segb", "aria-pressed": o[0] === cur ? "true" : "false", "data-fk": "seg-" + label + "-" + o[0] }));
    });
    return g;
  }
  function relabel(i, v) {
    var sp = R && R.side.querySelector('.ias2de-row[data-i="' + i + '"] .ias2de-rowlbl');
    if (sp) sp.textContent = short(v, 48) || "(no text yet)";
  }

  // picture field: thumbnail, Replace (file / drop), address, alt text
  // o: {label, fk, src, set(url, size) (does its own act), alt: {obj, key} | null, altLabel, small}
  // Same buttons as the picture toolbar in the Reader preview (IAS.pictures2d, end of this file):
  // Replace (file / drop / paste), Pick from library; alt text below; template pictures
  // carry a "Replace this picture" label.
  function picField(o) {
    var box = h("div", { class: "ias2de-pic" + (o.small ? " is-small" : "") });
    var th = h("div", { class: "ias2de-thumb" });
    var P2 = IAS.pictures2d;
    var ph = !!(o.src && P2 && P2.isPlaceholder(sec(), o.src));
    if (o.src) th.appendChild(h("img", { src: o.src, alt: "" }));
    else th.appendChild(h("span", { text: "No picture" }));
    if (ph) { box.classList.add("is-placeholder"); th.appendChild(h("span", { class: "ias2de-ph", text: "Replace this picture" })); }
    // a new picture needs a new description: the alt field below is highlighted after a replace
    var setU = function (u, n) {
      if (o.alt) { var t = o.alt.obj(); if (t && /placeholder|^\s*\[/i.test(String(t[o.alt.key] || ""))) t[o.alt.key] = ""; }
      S.altNudge = o.fk;
      o.set(u, n);
    };
    var pick = btn(o.src ? "Replace picture…" : "Choose picture…", function () { pickImages(setU); }, { class: "ias2de-btn is-strong", "data-fk": o.fk + "-pick" });
    var acts = [pick];
    var panelHost = h("div", { class: "ias2de-picpanel" });
    if (P2) {
      acts.push(btn("Pick from library", function () { P2.panel("library", panelHost, { current: o.src, onPick: function (u) { natSize(u).then(function (n) { setU(u, n); }); } }); }, { class: "ias2de-btn", "data-fk": o.fk + "-lib" }));
    }
    acts.push(h("p", { class: "ias2de-hint", text: "…or drop or paste a picture file here." }));
    var row = h("div", { class: "ias2de-picrow" }, [th, h("div", { class: "ias2de-picact" }, acts)]);
    if (o.label) box.appendChild(h("div", { class: "ias2de-pic-l", text: o.label }));
    box.appendChild(row);
    box.appendChild(panelHost);
    dropTarget(box, setU);
    box.addEventListener("paste", function (e) {
      var f = pastedPicture(e);
      if (!f) return;
      e.preventDefault();
      takeFiles([f], setU);
    });
    var addr = field({
      label: "Picture address", fk: o.fk + "-url", value: o.src && !/^data:/.test(o.src) ? o.src : "", placeholder: o.src && /^data:/.test(o.src) ? "(stored inside the article)" : "https://…",
      hint: "A web address that starts with https://, or choose a picture above.",
      onChange: function (v) {
        v = v.trim();
        if (!v) return false;
        if (!okUrl(v)) { notify("That address can't be used. Use a web address that starts with https://, or choose a picture file.", "warning"); return false; }
        setTimeout(function () { natSize(v).then(function (n) { if (!n) notify("The picture at that address did not load; check it.", "warning"); o.set(v, n); }); }, 0);
        return false; // o.set records the step
      },
    });
    var det = h("details", { class: "ias2de-addr" }, [h("summary", { text: "Use a web address instead" }), addr]);
    box.appendChild(det);
    if (o.alt) {
      var nudge = S.altNudge === o.fk;
      var af = textF(o.altLabel || "Picture description (alt text)", o.fk + "-alt", o.alt.obj, o.alt.key, { required: "Needed: describe what the picture shows for readers who can't see it.", label: "alt text", area: true, rows: 2, plain: true });
      if (nudge) {
        S.altNudge = null;
        af.classList.add("is-nudge");
        var nb = h("p", { class: "ias2de-nudge", role: "status", text: "Update the description for the new picture." });
        af.insertBefore(nb, af.firstChild);
        // A8: the banner goes once a description is typed (in place: nothing below moves under the mouse)
        var ta0 = af.querySelector("textarea, input");
        if (ta0) ta0.addEventListener("input", function () { if (ta0.value.trim() && nb.isConnected) { nb.classList.add("is-done"); nb.textContent = "Thanks: description updated."; af.classList.remove("is-nudge"); } });
        S.refocus = o.fk + "-alt";
      }
      box.appendChild(af);
    } else if (S.altNudge === o.fk) S.altNudge = null;
    return box;
  }

  // reorderable list: buttons (↑ ↓ ✕), Alt+arrow keys, drag by the grip (pointer events)
  // o: {title, kind, items, sel, label(it,i), thumb(it,i)?, onSel(i), onMove(from,to), onDel(i), onAdd(), addLabel, fk, min}
  function listBox(o) {
    var ol = h("ol", { class: "ias2de-list", "aria-label": o.title });
    o.items.forEach(function (it, i) {
      var txt = o.label(it, i) || "(no text yet)";
      var li = h("li", { class: "ias2de-row" + (i === o.sel ? " is-sel" : ""), "data-i": String(i) });
      var grip = h("span", { class: "ias2de-grip", title: "Drag to change the order", "aria-hidden": "true" });
      var sel = h("button", { type: "button", class: "ias2de-rowsel", "aria-pressed": i === o.sel ? "true" : "false", "data-fk": o.fk + "-sel-" + i, "aria-label": o.kind + " " + (i + 1) + ": " + short(txt, 80) + ". Alt and arrow keys change the order; Delete removes it." });
      sel.appendChild(h("b", { text: String(i + 1) }));
      if (o.thumb) { var t = o.thumb(it, i); if (t) sel.appendChild(h("img", { class: "ias2de-rowthumb", src: t, alt: "" })); }
      sel.appendChild(h("span", { class: "ias2de-rowlbl", text: short(txt, 48) }));
      sel.addEventListener("click", function () { o.onSel(i); });
      sel.__key = function (e) {
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          var to = i + (e.key === "ArrowUp" ? -1 : 1);
          if (to >= 0 && to < o.items.length) { S.refocus = o.fk + "-sel-" + to; o.onMove(i, to); }
          return true;
        }
        if ((e.key === "Delete" || e.key === "Backspace") && !e.altKey) { tryDel(i); return true; }
        return false;
      };
      var up = btn("↑", function () { if (i > 0) { S.refocus = o.fk + "-up-" + (i - 1); o.onMove(i, i - 1); } }, { class: "ias2de-mini", "aria-label": "Move " + o.kind.toLowerCase() + " " + (i + 1) + " up", title: "Move up", disabled: i === 0, "data-fk": o.fk + "-up-" + i });
      var dn = btn("↓", function () { if (i < o.items.length - 1) { S.refocus = o.fk + "-dn-" + (i + 1); o.onMove(i, i + 1); } }, { class: "ias2de-mini", "aria-label": "Move " + o.kind.toLowerCase() + " " + (i + 1) + " down", title: "Move down", disabled: i === o.items.length - 1, "data-fk": o.fk + "-dn-" + i });
      var del = btn("✕", function () { tryDel(i); }, { class: "ias2de-mini is-del", "aria-label": "Remove " + o.kind.toLowerCase() + " " + (i + 1), title: "Remove", "data-fk": o.fk + "-del-" + i });
      li.appendChild(grip); li.appendChild(sel); li.appendChild(up); li.appendChild(dn); li.appendChild(del);
      ol.appendChild(li);
      grip.addEventListener("pointerdown", function (e) { startReorder(e, ol, i, o); });
    });
    function tryDel(i) {
      if (o.items.length <= (o.min || 0)) { notify("Keep at least " + o.min + " " + o.kind.toLowerCase() + (o.min > 1 ? "s" : "") + ".", "info"); return; }
      S.refocus = o.fk + "-sel-" + Math.max(0, Math.min(i, o.items.length - 2));
      o.onDel(i);
      announce(o.kind + " " + (i + 1) + " removed. Undo with " + (isMac ? "⌘Z" : "Ctrl+Z") + ".");
    }
    var kids = [ol];
    if (!o.items.length) kids.unshift(h("p", { class: "ias2de-hint", text: o.empty || "None yet." }));
    if (o.onAdd) kids.push(btn("+ " + o.addLabel, o.onAdd, { class: "ias2de-btn ias2de-add", "data-fk": o.fk + "-add" }));
    return group(o.title, kids, "ias2de-listg");
  }
  function startReorder(e, ol, from, o) {
    if (e.button > 0) return;
    e.preventDefault();
    var grip = e.currentTarget, pid = e.pointerId, to = from;
    var rows = Array.prototype.slice.call(ol.children);
    try { grip.setPointerCapture(pid); } catch (er) {}
    rows[from].classList.add("is-drag");
    function mv(ev) {
      if (ev.pointerId !== pid) return;
      to = rows.length - 1;
      for (var k = 0; k < rows.length; k++) {
        var r = rows[k].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { to = k; break; }
      }
      // index in the list after taking the dragged row out
      var tgt = to > from ? to - 1 : to;
      if (ev.clientY > rows[rows.length - 1].getBoundingClientRect().bottom - 2) tgt = rows.length - 1;
      rows.forEach(function (r, k) { r.classList.toggle("is-drop", k === (tgt >= from ? tgt : tgt) && k !== from); });
      grip.__to = tgt;
    }
    function up(ev) {
      if (ev.pointerId !== pid) return;
      grip.removeEventListener("pointermove", mv);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      rows.forEach(function (r) { r.classList.remove("is-drop", "is-drag"); });
      var t = grip.__to;
      if (t != null && t !== from) { S.refocus = o.fk + "-sel-" + t; o.onMove(from, t); }
    }
    grip.__to = null;
    grip.addEventListener("pointermove", mv);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  }

  // the block picture stage (picture inside a positioned frame); returns {wrap, frame, img}
  function picStage(src, cls) {
    var wrap = h("div", { class: "ias2de-picstage" + (cls ? " " + cls : "") });
    var frame = h("div", { class: "ias2de-picframe" });
    var img = h("img", { alt: "", draggable: "false" });
    if (src) img.src = src;
    frame.appendChild(img);
    wrap.appendChild(src ? frame : h("div", { class: "ias2de-empty", text: "No picture yet: choose one on the right or drop a picture file here." }));
    return { wrap: wrap, frame: frame, img: img };
  }
  function ptIn(el, e) {
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  }
  // dots / pins on a picture: click empty space = add, drag = move, keys on a focused dot
  // o: {frame, hit (element that receives empty clicks), list(), onAdd(p), onSel(i), onMoveLive(i,p), onMoved(i), onNudge(i,dx,dy), onDel(i), cls, label(i)}
  function pointLayer(o) {
    var drag = null, down = null;
    o.frame.addEventListener("dragstart", function (e) { e.preventDefault(); });
    o.frame.addEventListener("pointerdown", function (e) {
      if (e.button > 0) return;
      var dot = e.target.closest && e.target.closest("." + o.cls);
      if (dot) {
        e.preventDefault();
        var i = +dot.getAttribute("data-i");
        try { dot.setPointerCapture(e.pointerId); } catch (er) {}
        dot.focus({ preventScroll: true });
        if (i !== S.sel) { o.onSel(i, true); }
        drag = { i: i, pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, el: dot };
        return;
      }
      if (o.onAdd && (e.target === o.hit || (o.hit.contains(e.target) && !e.target.closest("button")))) down = { pid: e.pointerId, x: e.clientX, y: e.clientY };
    });
    o.frame.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.pid) return;
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return;
      e.preventDefault();
      drag.moved = true;
      drag.el.classList.add("is-drag");
      var p = ptIn(o.hit, e);
      if (!p) return;
      drag.el.style.left = p.x * 100 + "%";
      drag.el.style.top = p.y * 100 + "%";
      o.onMoveLive(drag.i, p);
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var d = drag;
      drag = null;
      d.el.classList.remove("is-drag");
      try { d.el.releasePointerCapture(e.pointerId); } catch (er) {}
      if (d.moved) o.onMoved(d.i);
      else o.onSel(d.i, false);
    }
    o.frame.addEventListener("pointerup", function (e) {
      if (drag) return end(e);
      if (!down || e.pointerId !== down.pid) return;
      var far = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 8;
      down = null;
      if (far) return;
      var p = ptIn(o.hit, e);
      if (p) o.onAdd(p);
    });
    o.frame.addEventListener("pointercancel", function (e) { if (drag) end(e); down = null; });
  }
  function markSel(box, cls) {
    box.querySelectorAll("." + cls).forEach(function (b) {
      var on = +b.getAttribute("data-i") === S.sel;
      b.classList.toggle("is-sel", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function dotKeys(i, o) {
    return function (e) {
      var k = e.key, st = e.shiftKey ? 0.05 : 0.005;
      if (k === "Delete" || k === "Backspace") { o.onDel(i); return true; }
      if (k === "ArrowLeft") o.onNudge(i, -st, 0);
      else if (k === "ArrowRight") o.onNudge(i, st, 0);
      else if (k === "ArrowUp") o.onNudge(i, 0, -st);
      else if (k === "ArrowDown") o.onNudge(i, 0, st);
      else return false;
      return true;
    };
  }

  /* ───────────────────────── editors per block ───────────────────────── */
  var ED = {};
  function captionF(d) {
    return h("div", { class: "ias2de-capcred" }, [
      textF("Caption (line under the block)", "caption", D, "caption", { label: "caption", dropEmpty: true, placeholder: "What readers see, in one line" }),
      textF("Credit", "credit", D, "credit", { label: "credit", dropEmpty: true, placeholder: "e.g. Photo: Jane Doe / Agency" }),
    ]);
  }
  function selOf(n) { S.sel = n ? clamp(S.sel | 0, 0, n - 1) : 0; return S.sel; }
  function stepText(s) { return s == null ? "" : typeof s === "string" ? s : s.text != null ? s.text : s.html != null ? s.html : ""; }
  // steps written as objects (old data may hold plain strings)
  function stepObj(d, key, i) {
    var a = d[key];
    if (!a || a[i] == null) return null;
    if (typeof a[i] === "string") a[i] = { text: a[i] };
    if (a[i].html != null && a[i].text == null) { a[i].text = a[i].html; delete a[i].html; }
    return a[i];
  }
  function stepsList(d, key, kind, opts) {
    opts = opts || {};
    var items = arr(d[key]);
    return listBox({
      title: opts.title || kind + "s", kind: kind, items: items, sel: S.sel, fk: key, min: opts.min == null ? 1 : opts.min,
      label: opts.label || function (it) { return stepText(it); },
      thumb: opts.thumb,
      onSel: function (i) { S.sel = i; S.refocus = key + "-sel-" + i; render(); if (S.onSel) S.onSel(i); },
      onMove: function (a, b) { act("reorder " + kind.toLowerCase() + "s", function (dd) { moveItem(dd[key], a, b); if (opts.alsoMove) opts.alsoMove(dd, a, b); S.sel = b; }); },
      onDel: function (i) { act("remove " + kind.toLowerCase(), function (dd) { dd[key].splice(i, 1); if (opts.alsoDel) opts.alsoDel(dd, i); S.sel = Math.max(0, Math.min(i, dd[key].length - 1)); }); },
      onAdd: opts.noAdd ? null : function () {
        act("add " + kind.toLowerCase(), function (dd) {
          if (!Array.isArray(dd[key])) dd[key] = [];
          var at = dd[key].length ? S.sel + 1 : 0;
          dd[key].splice(at, 0, opts.make ? opts.make(dd, at) : { text: "" });
          S.sel = at;
          S.refocus = opts.focusNew || null;
        });
      },
      addLabel: opts.addLabel || "Add " + kind.toLowerCase(),
      empty: opts.empty,
    });
  }

  /* ── zoomPan ── */
  function zpRect(s, ratio, A) {
    var sc = clamp(num(s && s.scale, 1), 1, 8), cw = Math.min(1, A / ratio), ch = Math.min(1, ratio / A);
    var w = cw / sc, hh = ch / sc;
    var x = clamp(pct(s && s.x, 0.5), 0.5 - cw / 2 + w / 2, 0.5 + cw / 2 - w / 2);
    var y = clamp(pct(s && s.y, 0.5), 0.5 - ch / 2 + hh / 2, 0.5 + ch / 2 - hh / 2);
    return { x: x, y: y, w: w, h: hh, cw: cw, ch: ch, sc: sc };
  }
  function zpAspect(d, view) { return VIEW[d.layout === "side" ? "side" : "full"][view]; }
  ED.zoomPan = {
    hint: "Each step has a frame on the picture: drag it to choose what readers see, drag a corner to zoom in or out. Desktop and phone screens have different shapes, so check both.",
    render: function (d, st, side) {
      var steps = arr(d.steps), k = selOf(steps.length), nat = null;
      st.appendChild(h("div", { class: "ias2de-bar" }, [
        seg("Frame shape", [["desktop", "Desktop screen"], ["phone", "Phone screen"]], S.view, function (v) { S.view = v; render(); }),
        seg("Picture", [["full", "Fills the screen"], ["side", "Beside the text"]], d.layout === "side" ? "side" : "full", function (v) { act("picture layout", function (dd) { if (v === "side") dd.layout = "side"; else delete dd.layout; }); }),
      ]));
      var ps = picStage(d.src);
      st.appendChild(ps.wrap);
      dropTarget(ps.wrap, setPic);
      var layer = h("div", { class: "ias2de-zlayer" });
      ps.frame.appendChild(layer);
      function setPic(u) { act("replace picture", function (dd) { dd.src = u; }); }
      function draw() {
        if (!nat || !layer.isConnected) return;
        var ratio = nat.w / nat.h, A = zpAspect(D() || d, S.view), A2 = zpAspect(D() || d, S.view === "desktop" ? "phone" : "desktop");
        var ss = arr((D() || d).steps), keep = layer.contains(document.activeElement);
        layer.textContent = "";
        ss.forEach(function (s, i) {
          if (i === S.sel) return;
          var g = zpRect(s, ratio, A);
          var f = h("div", { class: "ias2de-zf", "data-i": String(i), style: box(g), title: "Step " + (i + 1) + ": click to edit this step's frame" }, [h("span", { class: "ias2de-zn", text: String(i + 1) })]);
          layer.appendChild(f);
        });
        var s0 = ss[S.sel];
        if (!s0) return;
        var g2 = zpRect(s0, ratio, A2);
        layer.appendChild(h("div", { class: "ias2de-zf is-ghost", style: box(g2), "aria-hidden": "true" }, [h("span", { class: "ias2de-zg", text: S.view === "desktop" ? "phone" : "desktop" })]));
        var g = zpRect(s0, ratio, A);
        var f = h("div", { class: "ias2de-zf is-sel", "data-i": String(S.sel), style: box(g), tabindex: "0", role: "button", "data-fk": "zp-frame",
          "aria-label": "Frame of step " + (S.sel + 1) + ", zoom " + g.sc.toFixed(1) + " times, " + (S.view === "desktop" ? "desktop" : "phone") + " screen. Arrow keys move it, plus and minus zoom, Delete removes the step." }, [
          h("span", { class: "ias2de-zn", text: String(S.sel + 1) }),
        ]);
        ["nw", "ne", "sw", "se"].forEach(function (c) { f.appendChild(h("span", { class: "ias2de-h is-" + c, "data-c": c, "aria-hidden": "true" })); });
        f.__key = function (e) {
          var s = (D() || {}).steps && D().steps[S.sel];
          if (!s) return false;
          var stp = e.shiftKey ? 0.05 : 0.01, gg = zpRect(s, ratio, A);
          if (e.key === "Delete" || e.key === "Backspace") { removeStep(S.sel); return true; }
          if (/^Arrow/.test(e.key)) {
            var nx = gg.x + (e.key === "ArrowLeft" ? -stp : e.key === "ArrowRight" ? stp : 0), ny = gg.y + (e.key === "ArrowUp" ? -stp : e.key === "ArrowDown" ? stp : 0);
            var c2 = zpRect({ x: nx, y: ny, scale: gg.sc }, ratio, A);
            s.x = r3(c2.x); s.y = r3(c2.y);
            commitSoon("move frame");
          } else if (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_") {
            var sc = clamp(gg.sc * (e.key === "-" || e.key === "_" ? 1 / 1.1 : 1.1), 1, 8);
            var c3 = zpRect({ x: gg.x, y: gg.y, scale: sc }, ratio, A);
            s.scale = Math.round(sc * 100) / 100; s.x = r3(c3.x); s.y = r3(c3.y);
            commitSoon("zoom frame");
          } else return false;
          draw(); light();
          return true;
        };
        layer.appendChild(f);
        if (keep || S.lateFocus === "zp-frame") { S.lateFocus = null; f.focus({ preventScroll: true }); }
      }
      function box(g) { return "left:" + (g.x - g.w / 2) * 100 + "%;top:" + (g.y - g.h / 2) * 100 + "%;width:" + g.w * 100 + "%;height:" + g.h * 100 + "%"; }
      // drag the frame / a corner
      var drag = null;
      layer.addEventListener("pointerdown", function (e) {
        if (e.button > 0 || !nat) return;
        var f = e.target.closest(".ias2de-zf");
        if (!f || f.classList.contains("is-ghost")) return;
        e.preventDefault();
        var i = +f.getAttribute("data-i");
        if (i !== S.sel) { S.sel = i; draw(); renderSideOnly(); light(); f = layer.querySelector(".ias2de-zf.is-sel"); }
        var hd = e.target.closest(".ias2de-h");
        var ratio = nat.w / nat.h, A = zpAspect(D(), S.view), s = D().steps[i];
        drag = { i: i, c: hd ? hd.getAttribute("data-c") : "", sx: e.clientX, sy: e.clientY, rect: ps.frame.getBoundingClientRect(), g: zpRect(s, ratio, A), ratio: ratio, A: A, pid: e.pointerId, moved: false };
        try { layer.setPointerCapture(e.pointerId); } catch (er) {}
        f.focus({ preventScroll: true });
      });
      layer.addEventListener("pointermove", function (e) {
        if (!drag || e.pointerId !== drag.pid) return;
        var dx = (e.clientX - drag.sx) / drag.rect.width, dy = (e.clientY - drag.sy) / drag.rect.height;
        if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 3) return;
        drag.moved = true;
        var g = drag.g, s = D().steps[drag.i], out;
        if (!drag.c) out = zpRect({ x: g.x + dx, y: g.y + dy, scale: g.sc }, drag.ratio, drag.A);
        else {
          var c = drag.c, ax = g.x + (c.indexOf("w") >= 0 ? g.w / 2 : -g.w / 2), ay = g.y + (c.indexOf("n") >= 0 ? g.h / 2 : -g.h / 2);
          var px = (e.clientX - drag.rect.left) / drag.rect.width, py = (e.clientY - drag.rect.top) / drag.rect.height;
          var w = Math.max(Math.abs(px - ax), Math.abs(py - ay) * (g.cw / g.ch), 0.001);
          var sc = clamp(g.cw / w, 1, 8);
          w = g.cw / sc;
          var hh = g.ch / sc;
          out = zpRect({ x: ax + (c.indexOf("w") >= 0 ? -w / 2 : w / 2), y: ay + (c.indexOf("n") >= 0 ? -hh / 2 : hh / 2), scale: sc }, drag.ratio, drag.A);
          s.scale = Math.round(out.sc * 100) / 100;
        }
        s.x = r3(out.x); s.y = r3(out.y);
        var f = layer.querySelector(".ias2de-zf.is-sel");
        if (f) f.style.cssText = box(out);
        light();
      });
      function end(e) {
        if (!drag || e.pointerId !== drag.pid) return;
        var dd = drag;
        drag = null;
        try { layer.releasePointerCapture(e.pointerId); } catch (er) {}
        if (dd.moved) { commit(dd.c ? "zoom frame" : "move frame"); S.refocus = "zp-frame"; render(); }
      }
      layer.addEventListener("pointerup", end);
      layer.addEventListener("pointercancel", end);
      if (d.src) natSize(d.src).then(function (n) { if (n && S.open) { nat = n; draw(); light(); } });

      // side: preview, steps, step form, picture
      var pv = h("div", { class: "ias2de-zpv", style: "aspect-ratio:" + zpAspect(d, S.view) }, [d.src ? h("img", { src: d.src, alt: "" }) : null]);
      var playB = btn(S.play ? "Stop" : "▶ Play all steps", function () { togglePlay(); }, { class: "ias2de-btn", "aria-pressed": S.play ? "true" : "false", "data-fk": "zp-play" });
      side.appendChild(group("Preview (" + (S.view === "desktop" ? "desktop" : "phone") + ")", [h("div", { class: "ias2de-zpvwrap" }, [pv]), playB]));
      function light() {
        var im = pv.querySelector("img"), s = (D() || {}).steps && D().steps[S.sel];
        if (!im || !s || !nat) return;
        var Wb = pv.clientWidth || 1, Hb = pv.clientHeight || 1, k2 = Math.max(Wb / nat.w, Hb / nat.h), dw = nat.w * k2, dh = nat.h * k2;
        var sc = clamp(num(s.scale, 1), 1, 8), px = (Wb - dw) / 2 + pct(s.x, 0.5) * dw, py = (Hb - dh) / 2 + pct(s.y, 0.5) * dh;
        var tx = clamp(-sc * (px - Wb / 2), -(sc - 1) * Wb / 2, (sc - 1) * Wb / 2), ty = clamp(-sc * (py - Hb / 2), -(sc - 1) * Hb / 2, (sc - 1) * Hb / 2);
        im.style.transition = reduced() ? "none" : "";
        im.style.transform = "translate(" + Math.round(tx) + "px," + Math.round(ty) + "px) scale(" + sc + ")";
      }
      S.light = light;
      S.onSel = null;
      function togglePlay() {
        if (S.play) { clearInterval(S.play); S.play = 0; render(); return; }
        var n = arr(D().steps).length;
        if (n < 2) return notify("Add a second step to see the glide.", "info");
        S.sel = 0;
        S.play = setInterval(function () {
          if (!S.open || S.block !== "zoomPan") { clearInterval(S.play); S.play = 0; return; }
          S.sel = (S.sel + 1) % arr(D().steps).length;
          draw(); light(); renderSideOnly(true);
        }, reduced() ? 2200 : 1700);
        render();
      }
      function removeStep(i) {
        if (arr(D().steps).length <= 1) return notify("A zoom block needs at least one step.", "info");
        act("remove step", function (dd) { dd.steps.splice(i, 1); S.sel = Math.max(0, Math.min(i, dd.steps.length - 1)); });
        S.refocus = "zp-frame";
        announce("Step removed. Undo with " + (isMac ? "⌘Z" : "Ctrl+Z") + ".");
      }
      S.renderSide = function (sd) {
        var dd = D(), ss = arr(dd.steps);
        sd.appendChild(stepsList(dd, "steps", "Step", {
          title: "Steps", addLabel: "Add step (copies this frame)",
          make: function (x) { var c = x.steps[S.sel] || {}; return { x: c.x != null ? c.x : 0.5, y: c.y != null ? c.y : 0.5, scale: c.scale || 1, text: "" }; },
          focusNew: "zp-text",
        }));
        var s = ss[S.sel];
        if (s) {
          stepObj(dd, "steps", S.sel);
          var g = nat ? zpRect(s, nat.w / nat.h, zpAspect(dd, S.view)) : { sc: clamp(num(s.scale, 1), 1, 8) };
          sd.appendChild(group("Step " + (S.sel + 1), [
            textF("Text readers see at this step", "zp-text", function () { return D() && stepObj(D(), "steps", S.sel); }, "text", { area: true, rows: 4, relabel: S.sel, label: "step text", hint: "Plain text; a blank line starts a new paragraph." }),
            numF("Zoom (1 = whole picture)", "zp-zoom", Math.round(g.sc * 100) / 100, 1, 8, function (v) { var t = D().steps[S.sel]; t.scale = v; }, { label: "zoom", hint: "At zoom 1 the picture fills the reader's screen and the frame can't move. Zoom in (drag a corner inwards) to choose a part." }),
            h("div", { class: "ias2de-two" }, [
              numF("Across (%)", "zp-x", Math.round(pct(s.x, 0.5) * 1000) / 10, 0, 100, function (v) { D().steps[S.sel].x = r3(v / 100); }, { label: "move frame", hint: " " }),
              numF("Down (%)", "zp-y", Math.round(pct(s.y, 0.5) * 1000) / 10, 0, 100, function (v) { D().steps[S.sel].y = r3(v / 100); }, { label: "move frame", hint: " " }),
            ]),
          ]));
        }
        sd.appendChild(group("Picture", [
          picField({ fk: "zp-pic", src: dd.src, set: setPic, alt: { obj: D, key: "alt" } }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  /* ── mapRoute ── */
  ED.mapRoute = {
    hint: "Click the map to add a stop at the end of the route. Drag a stop to move it; select it to write its name and text. Arrow keys move a selected stop, Delete removes it.",
    render: function (d, st, side) {
      var pts = arr(d.points);
      selOf(pts.length);
      var sv = d.svg && IAS.blocks2d && IAS.blocks2d.prefixSVG ? IAS.blocks2d.prefixSVG(d.svg, P_MAP) : { html: "", ratio: 0 };
      var ratio = num(d.ratio, 0) || sv.ratio || 4 / 3;
      var playB = btn("▶ Play the route", function () { playRoute(); }, { class: "ias2de-btn", "data-fk": "map-play" });
      st.appendChild(h("div", { class: "ias2de-bar" }, [playB, h("span", { class: "ias2de-hint", text: pts.length + " stop" + (pts.length === 1 ? "" : "s") })]));
      var wrap = h("div", { class: "ias2de-picstage" });
      var map = h("div", { class: "ias2de-map", style: "--ar:" + ratio });
      var bg = h("div", { class: "ias2de-mapbg" });
      if (sv.html) bg.innerHTML = sv.html; // sanitized + ids prefixed by ias-2d-blocks.js
      else if (d.src) bg.appendChild(h("img", { src: d.src, alt: "", draggable: "false" }));
      else bg.appendChild(h("p", { class: "ias2de-empty", text: "No map drawing: use your own map picture (on the right)." }));
      map.appendChild(bg);
      var vbH = 1000 / ratio;
      var route = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      route.setAttribute("class", "ias2de-route");
      route.setAttribute("viewBox", "0 0 1000 " + vbH);
      route.setAttribute("preserveAspectRatio", "none");
      route.setAttribute("aria-hidden", "true");
      var line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      route.appendChild(line);
      map.appendChild(route);
      wrap.appendChild(map);
      st.appendChild(wrap);
      dropTarget(wrap, ownPic);
      function linePts() {
        var p = arr(D().points).map(function (q) { return Math.round(pct(q.x, 0.5) * 10000) / 10 + "," + Math.round(pct(q.y, 0.5) * vbH * 10) / 10; });
        if (D().closed && p.length > 2) p.push(p[0]);
        line.setAttribute("points", p.join(" "));
      }
      function pins() {
        map.querySelectorAll(".ias2de-pin").forEach(function (x) { x.remove(); });
        arr(D().points).forEach(function (q, i) {
          var b = h("button", { type: "button", class: "ias2de-pin" + (i === S.sel ? " is-sel" : "") + (pct(q.x, 0.5) > 0.62 ? " is-l" : ""), "data-i": String(i), "data-fk": "pin-" + i,
            style: "left:" + pct(q.x, 0.5) * 100 + "%;top:" + pct(q.y, 0.5) * 100 + "%", "aria-pressed": i === S.sel ? "true" : "false",
            "aria-label": "Stop " + (i + 1) + ": " + (plain(q.label) || "no name") + ". Arrow keys move it, Delete removes it." }, [h("b", { text: String(i + 1) }), q.label ? h("em", { text: short(q.label, 30) }) : null]);
          b.__key = dotKeys(i, L);
          map.appendChild(b);
        });
      }
      var L = {
        frame: map, hit: map, cls: "ias2de-pin",
        onAdd: function (p) { act("add stop", function (dd) { if (!Array.isArray(dd.points)) dd.points = []; dd.points.push({ x: r3(p.x), y: r3(p.y), label: "Stop " + (dd.points.length + 1), text: "" }); S.sel = dd.points.length - 1; S.refocus = "map-name"; }); },
        onSel: function (i, dragging) { S.sel = i; if (dragging) { markSel(map, "ias2de-pin"); renderSideOnly(); } else { S.refocus = "pin-" + i; render(); } },
        onMoveLive: function (i, p) { var q = D().points[i]; q.x = r3(p.x); q.y = r3(p.y); linePts(); },
        onMoved: function (i) { commit("move stop"); S.refocus = "pin-" + i; render(); },
        onNudge: function (i, dx, dy) {
          var q = D().points[i];
          q.x = r3(clamp(pct(q.x, 0.5) + dx, 0, 1)); q.y = r3(clamp(pct(q.y, 0.5) + dy, 0, 1));
          var b = map.querySelector('.ias2de-pin[data-i="' + i + '"]');
          if (b) { b.style.left = q.x * 100 + "%"; b.style.top = q.y * 100 + "%"; }
          linePts();
          commitSoon("move stop");
        },
        onDel: function (i) { act("remove stop", function (dd) { dd.points.splice(i, 1); S.sel = Math.max(0, Math.min(i, dd.points.length - 1)); S.refocus = dd.points.length ? "pin-" + S.sel : null; }); announce("Stop removed. Undo with " + (isMac ? "⌘Z" : "Ctrl+Z") + "."); },
      };
      pointLayer(L);
      linePts();
      pins();
      if (d.src && !d.svg && !num(d.ratio, 0)) natSize(d.src).then(function (n) { if (n && S.open && D() && !D().ratio) { D().ratio = r3(n.w / n.h); render(); } });
      function playRoute() {
        var len = 0, p = arr(D().points);
        for (var i = 1; i < p.length; i++) len += Math.hypot((pct(p[i].x) - pct(p[i - 1].x)) * 1000, (pct(p[i].y) - pct(p[i - 1].y)) * vbH);
        if (reduced() || !len) { announce("The route has " + p.length + " stops."); return; }
        line.style.transition = "none";
        line.style.strokeDasharray = len + " " + len;
        line.style.strokeDashoffset = String(len);
        map.querySelectorAll(".ias2de-pin").forEach(function (b, k) { b.style.transition = "none"; b.style.opacity = "0"; setTimeout(function () { b.style.transition = "opacity .3s"; b.style.opacity = ""; }, 120 + (k / Math.max(1, p.length - 1)) * 2200); });
        void line.getBoundingClientRect();
        line.style.transition = "stroke-dashoffset 2.4s ease-in-out";
        line.style.strokeDashoffset = "0";
        setTimeout(function () { line.style.strokeDasharray = ""; line.style.strokeDashoffset = ""; line.style.transition = ""; }, 2700);
      }
      function ownPic(u, n) {
        act("use own map picture", function (dd) {
          if (dd.svg) { dd.templateSvg = dd.svg; delete dd.svg; }
          dd.src = u;
          if (n) dd.ratio = r3(n.w / n.h);
        });
        notify("Map picture in place. The stops kept their places: drag them onto the right spots.", "info");
      }
      S.light = function () { pins(); linePts(); };
      S.renderSide = function (sd) {
        var dd = D(), q = arr(dd.points)[S.sel];
        sd.appendChild(stepsList(dd, "points", "Stop", {
          title: "Stops (in route order)", label: function (it) { return plain(it.label) || stepText(it); }, addLabel: "Add stop",
          make: function (x, at) { var a = x.points[at - 1] || { x: 0.5, y: 0.5 }; return { x: r3(clamp(pct(a.x, 0.5) + 0.06, 0, 1)), y: r3(pct(a.y, 0.5)), label: "Stop " + (at + 1), text: "" }; },
          focusNew: "map-name",
        }));
        if (q) {
          sd.appendChild(group("Stop " + (S.sel + 1), [
            textF("Name (shown on the map)", "map-name", function () { return D().points[S.sel]; }, "label", { relabel: S.sel, label: "stop name", max: 80 }),
            textF("Text", "map-text", function () { return D().points[S.sel]; }, "text", { area: true, rows: 4, label: "stop text" }),
          ]));
        }
        var mapKids = [];
        if (dd.svg) mapKids.push(h("p", { class: "ias2de-hint", text: "The map is a drawing that came with the template." }));
        else if (dd.src) mapKids.push(h("p", { class: "ias2de-hint", text: "The map is your own picture." }));
        mapKids.push(btn(dd.src && !dd.svg ? "Replace my map picture…" : "Use my own map picture…", function () { pickImages(ownPic); }, { class: "ias2de-btn is-strong", "data-fk": "map-own" }));
        if (!dd.svg && dd.templateSvg) mapKids.push(btn("Use the template's map drawing again", function () { act("use template map", function (x) { x.svg = x.templateSvg; delete x.templateSvg; delete x.src; delete x.ratio; }); }, { class: "ias2de-btn", "data-fk": "map-tpl" }));
        mapKids.push(h("p", { class: "ias2de-hint", text: "Tip: you can also drop a picture file on the map." }));
        mapKids.push(checkF("Route goes back to the first stop (loop)", "map-closed", !!dd.closed, function (v) { act(v ? "close the route" : "open the route", function (x) { if (v) x.closed = true; else delete x.closed; }); }));
        mapKids.push(textF("Map description (alt text)", "map-alt", D, "alt", { required: "Needed: say what the map shows, e.g. “Plan of the clearing with the route from the hut to the lookout”.", area: true, rows: 2, label: "alt text" }));
        mapKids.push(captionF(dd));
        sd.appendChild(group("Map", mapKids));
      };
      S.renderSide(side);
    },
  };

  /* ── hotspots ── */
  ED.hotspots = {
    hint: "Click or tap the picture to add a note. Drag a dot to move it; select it to write its title and text. With the keyboard: Tab to a dot, arrow keys move it (Shift = bigger steps), Delete removes it.",
    render: function (d, st, side) {
      var spots = arr(d.spots);
      selOf(spots.length);
      var ps = picStage(d.src, "is-hs");
      st.appendChild(ps.wrap);
      function setPic(u) { act("replace picture", function (dd) { dd.src = u; }); }
      dropTarget(ps.wrap, setPic);
      function dots() {
        ps.frame.querySelectorAll(".ias2de-dot").forEach(function (x) { x.remove(); });
        arr(D().spots).forEach(function (s, i) {
          var b = h("button", { type: "button", class: "ias2de-dot" + (i === S.sel ? " is-sel" : ""), "data-i": String(i), "data-fk": "dot-" + i,
            style: "left:" + pct(s.x, 0.5) * 100 + "%;top:" + pct(s.y, 0.5) * 100 + "%", "aria-pressed": i === S.sel ? "true" : "false",
            "aria-label": "Note " + (i + 1) + ": " + (plain(s.title || s.text) || "no text yet") + ". Arrow keys move it, Delete removes it." }, [String(i + 1)]);
          b.__key = dotKeys(i, L);
          ps.frame.appendChild(b);
        });
      }
      var L = {
        frame: ps.frame, hit: ps.img, cls: "ias2de-dot",
        onAdd: function (p) { act("add note", function (dd) { if (!Array.isArray(dd.spots)) dd.spots = []; dd.spots.push({ x: r3(p.x), y: r3(p.y), title: "", text: "" }); S.sel = dd.spots.length - 1; S.refocus = "hs-title"; }); },
        onSel: function (i, dragging) { S.sel = i; if (dragging) { markSel(ps.frame, "ias2de-dot"); renderSideOnly(); } else { S.refocus = "dot-" + i; render(); } },
        onMoveLive: function (i, p) { var s = D().spots[i]; s.x = r3(p.x); s.y = r3(p.y); },
        onMoved: function (i) { commit("move note"); S.refocus = "dot-" + i; render(); },
        onNudge: function (i, dx, dy) {
          var s = D().spots[i];
          s.x = r3(clamp(pct(s.x, 0.5) + dx, 0, 1)); s.y = r3(clamp(pct(s.y, 0.5) + dy, 0, 1));
          var b = ps.frame.querySelector('.ias2de-dot[data-i="' + i + '"]');
          if (b) { b.style.left = s.x * 100 + "%"; b.style.top = s.y * 100 + "%"; }
          commitSoon("move note");
        },
        onDel: function (i) { act("remove note", function (dd) { dd.spots.splice(i, 1); S.sel = Math.max(0, Math.min(i, dd.spots.length - 1)); S.refocus = dd.spots.length ? "dot-" + S.sel : null; }); announce("Note removed. Undo with " + (isMac ? "⌘Z" : "Ctrl+Z") + "."); },
      };
      if (d.src) { pointLayer(L); dots(); }
      S.light = null;
      S.renderSide = function (sd) {
        var dd = D(), s = arr(dd.spots)[S.sel];
        sd.appendChild(stepsList(dd, "spots", "Note", { title: "Notes on the picture", min: 0, label: function (it) { return plain(it.title) || stepText(it); }, noAdd: true, empty: "None yet: click the picture to add one." }));
        if (s) {
          sd.appendChild(group("Note " + (S.sel + 1), [
            textF("Title", "hs-title", function () { return D().spots[S.sel]; }, "title", { relabel: S.sel, label: "note title", max: 120 }),
            textF("Text", "hs-text", function () { return D().spots[S.sel]; }, "text", { area: true, rows: 4, label: "note text" }),
          ]));
        }
        sd.appendChild(group("Picture", [picField({ fk: "hs-pic", src: dd.src, set: setPic, alt: { obj: D, key: "alt" } }), captionF(dd)]));
      };
      S.renderSide(side);
    },
  };

  /* ── svgSteps ── */
  function svgDoc(svg) {
    if (!IAS.inertDiv) return null;
    var div = IAS.inertDiv();
    div.innerHTML = String(svg || "");
    var root = div.querySelector("svg");
    return root ? { div: div, root: root } : null;
  }
  function svgLeaves(root) {
    return Array.prototype.filter.call(root.querySelectorAll("text, tspan"), function (el) { return !el.children.length && el.textContent.trim(); });
  }
  function svgState(d, k) {
    var steps = arr(d.steps), stateMode = d.stepMode === "state";
    var vis = {}, ctl = {};
    steps.forEach(function (s) { s = s || {}; listOf(s.show).concat(listOf(s.draw)).forEach(function (id) { ctl[id] = 1; vis[id] = false; }); });
    var from = stateMode ? k : 0;
    for (var j = from; j <= k && j < steps.length; j++) {
      var s = steps[j] || {};
      listOf(s.show).concat(listOf(s.draw)).forEach(function (id) { vis[id] = true; });
      listOf(s.hide).forEach(function (id) { vis[id] = false; });
    }
    var cur = steps[k] || {};
    return { vis: vis, hl: listOf(cur.highlight), dim: listOf(cur.dim) };
  }
  var DRAWABLE = /^(path|line|polyline|polygon|circle|rect|ellipse|g)$/i;
  ED.svgSteps = {
    hint: "Pick a step on the right, then click a part of the drawing to choose whether that step shows, highlights, dims or hides it. Parts that are hidden at this step are drawn faintly so you can still click them.",
    render: function (d, st, side) {
      var steps = arr(d.steps), k = selOf(steps.length);
      var sv = IAS.blocks2d && IAS.blocks2d.prefixSVG ? IAS.blocks2d.prefixSVG(d.svg, P_SVG) : { html: "" };
      st.appendChild(h("div", { class: "ias2de-bar" }, [
        btn("‹", function () { if (S.sel > 0) { S.sel--; S.refocus = "svg-prev"; render(); } }, { class: "ias2de-btn", "aria-label": "Previous step", disabled: k === 0, "data-fk": "svg-prev" }),
        h("span", { class: "ias2de-stepc", text: "Step " + (k + 1) + " of " + Math.max(1, steps.length) }),
        btn("›", function () { if (S.sel < steps.length - 1) { S.sel++; S.refocus = "svg-next"; render(); } }, { class: "ias2de-btn", "aria-label": "Next step", disabled: k >= steps.length - 1, "data-fk": "svg-next" }),
        h("span", { class: "ias2de-legend", html: '<i class="lg-hl"></i>highlighted <i class="lg-dim"></i>dimmed <i class="lg-off"></i>hidden at this step' }),
      ]));
      var wrap = h("div", { class: "ias2de-picstage" });
      var box = h("div", { class: "ias2de-svg" });
      if (sv.html) box.innerHTML = sv.html; // sanitized and ids prefixed by ias-2d-blocks.js
      else box.appendChild(h("p", { class: "ias2de-empty", text: "This block has no drawing." }));
      wrap.appendChild(box);
      st.appendChild(wrap);
      var svgEl = box.querySelector("svg");
      function paint() {
        if (!svgEl) return;
        var s = svgState(D(), S.sel);
        svgEl.querySelectorAll(".is-off,.is-hl,.is-dim,.is-pick").forEach(function (el) { el.classList.remove("is-off", "is-hl", "is-dim", "is-pick"); });
        var get = function (id) { try { return svgEl.querySelector("#" + CSS.escape(P_SVG + id)); } catch (e) { return null; } };
        Object.keys(s.vis).forEach(function (id) { if (!s.vis[id]) { var el = get(id); if (el) el.classList.add("is-off"); } });
        s.hl.forEach(function (id) { var el = get(id); if (el) el.classList.add("is-hl"); });
        s.dim.forEach(function (id) { var el = get(id); if (el) el.classList.add("is-dim"); });
        if (S.part) { var p = get(S.part); if (p) p.classList.add("is-pick"); }
      }
      if (svgEl) {
        svgEl.removeAttribute("aria-hidden");
        svgEl.setAttribute("role", "img");
        svgEl.setAttribute("aria-label", "The drawing. Choose parts with the list on the right if you use the keyboard.");
        svgEl.addEventListener("click", function (e) {
          var el = e.target.closest && e.target.closest("[id]");
          if (!el || el === svgEl || !svgEl.contains(el) || el.id.indexOf(P_SVG) !== 0) return;
          S.part = el.id.slice(P_SVG.length);
          paint();
          renderSideOnly();
          var t = R.side.querySelector(".ias2de-partg");
          if (t) t.scrollIntoView({ block: "nearest" });
        });
        svgEl.addEventListener("mouseover", function (e) {
          var el = e.target.closest && e.target.closest("[id]");
          svgEl.querySelectorAll(".is-hover").forEach(function (x) { x.classList.remove("is-hover"); });
          if (el && el !== svgEl && el.id.indexOf(P_SVG) === 0) el.classList.add("is-hover");
        });
        paint();
      }
      S.light = null;
      S.renderSide = function (sd) {
        var dd = D(), ss = arr(dd.steps), doc = svgDoc(dd.svg);
        sd.appendChild(stepsList(dd, "steps", "Step", { title: "Steps", addLabel: "Add step", focusNew: "svg-text", make: function () { return { text: "" }; } }));
        if (ss[S.sel] != null) {
          stepObj(dd, "steps", S.sel);
          sd.appendChild(group("Step " + (S.sel + 1), [textF("Text readers see at this step", "svg-text", function () { return D() && stepObj(D(), "steps", S.sel); }, "text", { area: true, rows: 4, relabel: S.sel, label: "step text" })]));
        }
        // parts
        var ids = doc ? Array.prototype.filter.call(doc.root.querySelectorAll("[id]"), function (el) { return el !== doc.root; }).map(function (el) { return { id: idSafe(el.id), tag: el.tagName.toLowerCase(), label: plain(el.getAttribute("aria-label") || (el.tagName.toLowerCase() === "text" ? el.textContent : "") || "") }; }) : [];
        var psel = h("select", { id: "ias2de-partsel", "data-fk": "svg-part" });
        psel.appendChild(h("option", { value: "", text: ids.length ? "Choose a part…" : "No named parts in this drawing" }));
        ids.forEach(function (p) { var o = h("option", { value: p.id, text: p.id + (p.label ? " — " + short(p.label, 30) : "") }); if (p.id === S.part) o.selected = true; psel.appendChild(o); });
        psel.addEventListener("change", function () { S.part = psel.value; S.refocus = "svg-part"; render(); });
        var kids = [h("label", { for: "ias2de-partsel", text: "Part (or click it in the drawing)" }), psel];
        var part = ids.filter(function (p) { return p.id === S.part; })[0];
        if (part) {
          var cols = [["show", "Shows it"], ["highlight", "Highlights"], ["dim", "Dims"], ["hide", "Hides"]];
          if (DRAWABLE.test(part.tag)) cols.push(["draw", "Draws it on"]);
          var tb = h("table", { class: "ias2de-table ias2de-matrix" });
          var trh = h("tr", {}, [h("th", { scope: "col", text: "Step" })]);
          cols.forEach(function (c) { trh.appendChild(h("th", { scope: "col", text: c[1] })); });
          tb.appendChild(h("thead", {}, [trh]));
          var tbody = h("tbody");
          ss.forEach(function (s, i) {
            var tr = h("tr", { class: i === S.sel ? "is-sel" : "" }, [h("th", { scope: "row", text: String(i + 1) })]);
            cols.forEach(function (c) {
              var cb = h("input", { type: "checkbox", "data-fk": "mx-" + i + "-" + c[0], "aria-label": "Step " + (i + 1) + " " + c[1].toLowerCase() + " " + part.id });
              cb.checked = listOf((s || {})[c[0]]).indexOf(part.id) >= 0;
              cb.addEventListener("change", function () {
                S.refocus = "mx-" + i + "-" + c[0];
                act("step " + (i + 1) + " " + c[1].toLowerCase() + " " + part.id, function (x) {
                  var stp = stepObj(x, "steps", i);
                  var tog = function (key, on) {
                    var l = listOf(stp[key]).filter(function (v) { return v !== part.id; });
                    if (on) l.push(part.id);
                    if (l.length) stp[key] = l; else delete stp[key];
                  };
                  tog(c[0], cb.checked);
                  if (cb.checked) { // opposites
                    var opp = { show: ["hide"], draw: ["hide"], hide: ["show", "draw"], highlight: ["dim"], dim: ["highlight"] }[c[0]] || [];
                    opp.forEach(function (o2) { tog(o2, false); });
                  }
                });
              });
              tr.appendChild(h("td", {}, [cb]));
            });
            tbody.appendChild(tr);
          });
          tb.appendChild(tbody);
          kids.push(h("div", { class: "ias2de-tablewrap" }, [tb]));
          kids.push(h("p", { class: "ias2de-hint", text: dd.stepMode === "state" ? "Each step shows only what it lists." : "A part that a step shows stays on in later steps until a step hides it. Highlight and dim last one step." }));
        }
        sd.appendChild(group("Parts of the drawing", kids, "ias2de-partg"));
        var ms = h("select", { id: "ias2de-stepmode", "data-fk": "svg-mode" }, [h("option", { value: "build", text: "Parts that appear stay on in later steps" }), h("option", { value: "state", text: "Each step lists everything it shows" })]);
        ms.value = dd.stepMode === "state" ? "state" : "build";
        ms.addEventListener("change", function () { S.refocus = "svg-mode"; act("step behaviour", function (x) { if (ms.value === "state") x.stepMode = "state"; else delete x.stepMode; }); });
        var labs = [];
        if (doc) svgLeaves(doc.root).forEach(function (el, n) {
          labs.push(field({
            label: "Label " + (n + 1), fk: "svg-lbl-" + n, value: el.textContent, max: 200,
            onChange: function (v) {
              v = v.replace(/\s+/g, " ").trim();
              if (!v) { notify("A label can't be empty. To hide it, use the step table (Hides).", "info"); return false; }
              var cur = D(), dc = svgDoc(cur.svg);
              if (!dc) return false;
              var lv = svgLeaves(dc.root)[n];
              if (!lv) return false;
              var id = lv.id || (lv.parentNode && lv.parentNode.id);
              lv.textContent = v;
              cur.svg = dc.div.innerHTML;
              if (cur.svgPortrait && id) { // same label in the phone copy
                var dp = svgDoc(cur.svgPortrait), tgt = dp && dp.root.querySelector('[id="' + idSafe(lv.id || "") + '"]');
                if (tgt && !tgt.children.length) { tgt.textContent = v; cur.svgPortrait = dp.div.innerHTML; }
              }
              setTimeout(render, 0);
              return "edit label";
            },
          }));
        });
        sd.appendChild(group("Words in the drawing", labs.length ? labs : [h("p", { class: "ias2de-hint", text: "This drawing has no text labels." })]));
        sd.appendChild(group("Drawing", [
          btn("Use my own picture or drawing…", function () { ownDrawing(); }, { class: "ias2de-btn is-strong", "data-fk": "svg-own" }),
          dd.templateSvg ? btn("Use the template's drawing again", function () { act("template drawing", function (x) { x.svg = x.templateSvg; delete x.templateSvg; if (x.templatePortrait) { x.svgPortrait = x.templatePortrait; delete x.templatePortrait; } }); }, { class: "ias2de-btn", "data-fk": "svg-tpl" }) : null,
          h("p", { class: "ias2de-hint", text: "A drawing (SVG file) keeps the steps; parts with the same names still light up. A photo turns this block into a “Zoomed picture” with the same step texts." }),
          h("label", { for: "ias2de-stepmode", text: "How steps work" }), ms,
          textF("Drawing description (alt text)", "svg-alt", D, "alt", { required: "Needed: say what the drawing shows.", area: true, rows: 2, label: "alt text" }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  /* ── chartSteps ── */
  function isSeriesData(data) { return Array.isArray(data) && data.length && data.every(function (s) { return s && typeof s === "object" && !Array.isArray(s) && Array.isArray(s.values); }); }
  function isNumList(data) { return Array.isArray(data) && data.every(function (v) { return typeof v === "number" || (typeof v === "string" && parseNum(v) != null) || v == null; }); }
  // C1: where a step's numbers live: its own table (older charts, steps that differ) or the chart's one table
  function ownData(step) { return !!(step && typeof step === "object" && step.data != null); }
  function readTable(type, step, d) {
    step = step || {};
    var o = d.options || {}, shared = false;
    if (!ownData(step) && d.data != null) { // one table for all steps: data from the chart, highlight from the step
      var sx = {};
      for (var kx in step) sx[kx] = step[kx];
      sx.data = d.data;
      if (sx.labels == null && d.labels != null) sx.labels = d.labels;
      step = sx;
      shared = true;
    }
    if (type === "line") {
      var series = isSeriesData(step.data) ? step.data.map(function (s) { return { name: s.name || "", values: arr(s.values).slice() }; })
        : isNumList(step.data) ? [{ name: o.seriesName || "", values: arr(step.data).slice() }]
        : arr(step.data).map(function (s) { return Array.isArray(s) ? { name: "", values: s.slice() } : { name: (s && s.name) || "", values: arr(s && s.values).slice() }; });
      if (!series.length) series = [{ name: "", values: [] }];
      var labels = arr(step.labels).length ? step.labels.slice() : arr(o.labels).slice();
      var n = Math.max(labels.length, Math.max.apply(null, series.map(function (s) { return s.values.length; }).concat([0])));
      var rowsL = [];
      for (var i = 0; i < n; i++) rowsL.push({ label: labels[i] != null ? String(labels[i]) : "", vals: series.map(function (s) { return s.values[i] == null ? null : num(s.values[i], null); }), hl: step.highlight === i });
      return { line: true, series: series.map(function (s) { return s.name; }), rows: rowsL };
    }
    var data = step.data, list = [];
    if (data && !Array.isArray(data) && typeof data === "object") list = Object.keys(data).map(function (k) { return { label: k, value: num(data[k], 0), extra: {} }; });
    else list = arr(data).map(function (x, i) {
      if (Array.isArray(x)) return { label: String(x[0] == null ? "" : x[0]), value: num(x[1], 0), extra: {} };
      if (x && typeof x === "object") {
        var ex = {};
        Object.keys(x).forEach(function (k) { if (!/^(label|name|value|v|highlight)$/.test(k)) ex[k] = x[k]; });
        return { label: plain(x.label != null ? x.label : x.name != null ? x.name : ""), value: num(x.value != null ? x.value : x.v, 0), extra: ex, hlItem: !!x.highlight && !shared };
      }
      return { label: String(i + 1), value: num(x, 0), extra: {} };
    });
    var hs = step.highlight == null || step.highlight === false ? [] : Array.isArray(step.highlight) ? step.highlight : [step.highlight];
    list.forEach(function (it, i) { it.hl = it.hlItem || hs.some(function (x) { return x === i || String(x) === it.label; }); });
    return { line: false, rows: list };
  }
  // d given and the step has no table of its own: the numbers go into the chart's one table (d.data)
  function writeTable(type, step, t, d) {
    var tgt = d && !ownData(step) ? d : step;
    if (t.line) {
      tgt.data = t.series.map(function (name, si) { return { name: name || "", values: t.rows.map(function (r) { return r.vals[si] == null ? null : r.vals[si]; }) }; });
      tgt.labels = t.rows.map(function (r) { return r.label; });
      var hi = -1;
      t.rows.forEach(function (r, i) { if (r.hl && hi < 0) hi = i; });
      if (hi >= 0) step.highlight = hi; else delete step.highlight;
      return;
    }
    tgt.data = t.rows.map(function (r) { var o = Object.assign({}, r.extra || {}); o.label = r.label; o.value = r.value; return o; });
    var hl = [];
    t.rows.forEach(function (r, i) { if (r.hl) hl.push(i); });
    if (hl.length) step.highlight = hl; else delete step.highlight;
  }
  function parseGrid(text) {
    text = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    var lines = text.split("\n").filter(function (l) { return l.trim(); });
    var sep = text.indexOf("\t") >= 0 ? "\t" : text.indexOf(";") >= 0 ? ";" : ",";
    return lines.map(function (l) {
      if (sep === "\t") return l.split("\t").map(function (c) { return c.trim(); });
      var out = [], cur = "", q = false;
      for (var i = 0; i < l.length; i++) {
        var ch = l[i];
        if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === sep) { out.push(cur.trim()); cur = ""; }
        else cur += ch;
      }
      out.push(cur.trim());
      return out;
    });
  }
  // grid → table model (first column = labels; header row kept as series names for lines)
  function gridToTable(grid, line, oldT) {
    if (!grid.length) return null;
    var head = null;
    if (grid.length > 1 && grid[0].slice(1).some(function (c) { return c !== "" && parseNum(c) == null; }) && grid[1].slice(1).some(function (c) { return parseNum(c) != null; })) head = grid.shift();
    var oneCol = grid.every(function (r) { return r.length === 1; });
    var rowsG = grid.map(function (r, i) { return oneCol ? [oldT && oldT.rows[i] ? oldT.rows[i].label : String(i + 1), r[0]] : r; });
    var bad = 0;
    if (line) {
      var nS = Math.max.apply(null, rowsG.map(function (r) { return r.length - 1; }).concat([1]));
      var names = [];
      for (var s = 0; s < nS; s++) names.push(head && head[s + 1] != null ? head[s + 1] : oldT && oldT.series[s] != null ? oldT.series[s] : "");
      return { t: { line: true, series: names, rows: rowsG.map(function (r) { return { label: r[0] || "", vals: names.map(function (_, k) { var v = r[k + 1]; if (v == null || v === "") return null; var n = parseNum(v); if (n == null) bad++; return n; }), hl: false }; }) }, bad: bad };
    }
    return { t: { line: false, rows: rowsG.map(function (r) { var n = parseNum(r[1]); if (n == null) { bad++; n = 0; } return { label: r[0] || "", value: n, extra: {}, hl: false }; }) }, bad: bad };
  }
  // the chart as readers see it at step k: the section heading AND the step's chart title (both show
  // in the article, so both show here), the chart, source, notes. view "phone" = a phone-wide chart.
  function chartHTML(d, k, view) {
    var C = IAS.blocks2d && IAS.blocks2d.chart;
    if (!C) return "";
    var types = IAS.blocks2d.chartTypes || [];
    var type = types.indexOf(d.type) >= 0 ? d.type : "bar", o = C.opts(d.options);
    var steps = C.stepsOf ? C.stepsOf(d) : arr(d.steps).length ? arr(d.steps) : [{ data: [] }];
    var states = steps.map(function (s) { return C.state(type, s || {}, o); });
    var sc = C.scales(type, states, o);
    var stt = states[clamp(k, 0, states.length - 1)];
    var s0 = sec(), head = s0 && plain(s0.title);
    var w = view === "phone" ? 340 : 640, hh = view === "phone" ? 380 : 420;
    return '<div class="ias2d ias2de-chartpv' + (view === "phone" ? " is-phone" : "") + '">' +
      (head ? '<p class="ias2de-pvtag">Heading above the chart</p><h2 class="ias2de-sechead">' + esc(head) + "</h2>" : "") +
      '<div class="ias2d-chart">' + (stt.title ? '<p class="ias2de-pvtag">Chart title at this step</p>' : "") + '<p class="ias2d-chart-title">' + esc(stt.title || "") + '</p><div class="ias2d-chart-box" style="aspect-ratio:' + w + "/" + hh + '">' +
      C.svg(type, stt, o, stt.sc || sc, w, hh, "Chart preview") + "</div>" + (o.source ? '<p class="ias2d-chart-src">' + esc(o.source) + "</p>" : "") +
      (o.notes ? '<p class="ias2d-chart-notes">' + (/^(notes?|notas)\s*:/i.test(o.notes) ? "" : pgT("Notes: ")) + esc(o.notes) + "</p>" : "") +
      (o.download ? '<p class="ias2d-chart-notes"><u>Get the data (CSV)</u> (readers download the numbers)</p>' : "") + "</div></div>";
  }
  // C1: steps whose own tables are all the same become one table for the chart (renders the same).
  // Steps with different numbers keep them: the editor warns instead (nothing is lost).
  function stripHl(data) {
    if (!Array.isArray(data)) return data;
    return data.map(function (x) { if (x && typeof x === "object" && !Array.isArray(x) && "highlight" in x) { var c = Object.assign({}, x); delete c.highlight; return c; } return x; });
  }
  function chartMixed(d) {
    var st = arr(d.steps).filter(function (x) { return x && typeof x === "object"; });
    var own = st.filter(ownData);
    if (!own.length) return null;
    var key = function (x) { return JSON.stringify([stripHl(x.data), x.labels || null]); }, k0 = key(own[0]);
    var diff = [];
    arr(d.steps).forEach(function (x, i) { if (x && typeof x === "object" && ownData(x) && key(x) !== k0) diff.push(i + 1); });
    return { own: own.length, all: st.length, same: !diff.length && own.length === st.length && d.data == null, diff: diff };
  }
  function unifyChart(d, fromStep) {
    var steps = arr(d.steps), src = steps[fromStep] && ownData(steps[fromStep]) ? steps[fromStep] : steps.filter(ownData)[0];
    if (!src) return false;
    var type = d.type || "bar";
    // per-item highlights become each step's own highlight list
    steps.forEach(function (x, i) {
      x = stepObj(d, "steps", i);
      if (!x) return;
      if (ownData(x) && Array.isArray(x.data) && x.highlight == null && type !== "line") {
        var hl = [];
        x.data.forEach(function (it, j) { if (it && typeof it === "object" && !Array.isArray(it) && it.highlight) hl.push(j); });
        if (hl.length) x.highlight = hl;
      }
    });
    d.data = clone(stripHl(src.data));
    if (src.labels != null) d.labels = clone(src.labels); else delete d.labels;
    steps.forEach(function (x, i) { x = stepObj(d, "steps", i); if (x) { delete x.data; delete x.labels; } });
    return true;
  }
  // C5: "$14,920" / "31%" pasted → the chart's "before / after the number" (only when still empty)
  function affixOf(grid) {
    var cells = [];
    grid.forEach(function (r) { r.slice(1).forEach(function (c) { c = String(c == null ? "" : c).trim(); if (c && parseNum(c) != null) cells.push(c); }); });
    if (!cells.length) return null;
    var cur = (/^[+\-−]?([$€£¥])/.exec(cells[0]) || [])[1], pc = cells.every(function (c) { return /%\s*$/.test(c); });
    var allCur = cur && cells.every(function (c) { return /^[+\-−]?[$€£¥]/.test(c) && c.replace(/^[+\-−]/, "")[0] === cur; });
    return allCur || pc ? { prefix: allCur ? cur : "", suffix: pc ? "%" : "" } : null;
  }
  function useAffix(x, grid) {
    var a = affixOf(grid);
    if (!a) return "";
    if (!x.options || typeof x.options !== "object") x.options = {};
    var said = [];
    if (a.prefix && !x.options.prefix) { x.options.prefix = a.prefix; said.push("“" + a.prefix + "” before"); }
    if (a.suffix && !x.options.suffix) { x.options.suffix = a.suffix; said.push("“%” after"); }
    return said.length ? " The numbers now show " + said.join(" and ") + " them." : "";
  }
  // C5: the chart as a picture file (SVG or PNG) for print, newsletters or social posts
  function chartPicture(kind, d, k) {
    var f;
    try { f = chartFileSVG(d, k); } catch (e) { return Promise.reject(e); }
    var svg = f.svg, W0 = f.w, H0 = f.h;
    if (kind === "svg") return Promise.resolve(new Blob([svg], { type: "image/svg+xml" }));
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () {
        var c = document.createElement("canvas");
        c.width = W0 * 2; c.height = H0 * 2;
        var g = c.getContext("2d");
        g.scale(2, 2);
        g.drawImage(im, 0, 0);
        c.toBlob(function (b) { if (b) res(b); else rej(new Error("Could not make the picture.")); }, "image/png");
      };
      im.onerror = function () { rej(new Error("Could not make the picture.")); };
      im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  // the chart of step k as one stand-alone SVG (white background, colours inline, title, source, notes)
  function chartFileSVG(d, k) {
    var C = IAS.blocks2d && IAS.blocks2d.chart;
    if (!C) throw new Error("The chart tools are not loaded.");
    var type = (IAS.blocks2d.chartTypes || []).indexOf(d.type) >= 0 ? d.type : "bar", o = C.opts(d.options);
    var states = C.stepsOf(d).map(function (s) { return C.state(type, s, o); });
    var sc = C.scales(type, states, o), st = states[clamp(k, 0, states.length - 1)];
    var acc = "#D6452F";
    try { var a0 = IAS.articleDesign && IAS.articleDesign.accent && IAS.articleDesign.accent(); if (/^#[0-9a-f]{3,8}$/i.test(a0 || "")) acc = a0; } catch (e) {}
    var W0 = 1200, H0 = 760, top = st.title ? 70 : 24, bot = (o.source ? 40 : 0) + (o.notes ? 36 : 0) + 20;
    var inner = C.svg(type, st, o, st.sc || sc, W0 - 80, H0 - top - bot, C.alt ? C.alt(type, st, o) : "Chart");
    inner = inner.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
    var css = ".c-hl,.c-hlt{fill:" + acc + "}.c-base{fill:#c4bdb2}.c-g1{fill:#8f877b}.c-g2{fill:#b3ab9f}.c-g3{fill:#d3cdc3}.c-g4{fill:#a39b8f}.c-rest{fill:#e6e1d8}.c-ink{fill:#1b1a17}.c-muted{fill:#6b6358}" +
      ".c-grid{stroke:#e2dcd2;stroke-width:1}.c-axis{stroke:#6b6358;stroke-width:1.5}.c-ghost{stroke:#1b1a17;stroke-width:2.5;opacity:.75}.s-hl{stroke:" + acc + "}.s-base{stroke:#c4bdb2}.c-ring,.c-sep{stroke:#fff}text{font-family:Georgia,'Times New Roman',serif}";
    var foot = "", y = H0 - bot + 28;
    if (o.source) { foot += '<text x="40" y="' + y + '" font-size="18" class="c-muted">' + esc(o.source) + "</text>"; y += 36; }
    if (o.notes) foot += '<text x="40" y="' + y + '" font-size="16" class="c-muted">' + esc(short(o.notes, 130)) + "</text>";
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W0 + '" height="' + H0 + '" viewBox="0 0 ' + W0 + " " + H0 + '"><style>' + css + '</style><rect width="100%" height="100%" fill="#ffffff"/>' +
      (st.title ? '<text x="40" y="48" font-size="30" font-weight="700" class="c-ink">' + esc(st.title) + "</text>" : "") +
      '<g transform="translate(40,' + top + ')">' + inner + "</g>" + foot + "</svg>";
    return { svg: svg, w: W0, h: H0, title: st.title || "", acc: acc, type: type, st: st, o: o, inner: inner, sc: st.sc || sc, alt: C.alt ? C.alt(type, st, o) : "" };
  }
  // C5: a small chart-only web page (one file, inline CSS, no script, no editor code): the section heading, the
  // step's chart title, the chart (inline SVG that scales with the page), source, notes and the numbers as a table
  // QA 2026-11-28 (D2): the chart page follows Article language (lang attribute, "Notes:", "The numbers")
  function pgT(x) { try { return IAS.articleLang && IAS.articleLang.t ? IAS.articleLang.t(x) : x; } catch (e) { return x; } }
  function chartPage(d, k) {
    var C = IAS.blocks2d.chart, f = chartFileSVG(d, k), o = f.o, s0 = sec(), head = plain((s0 && s0.title) || "");
    var nI = Math.max(1, f.st.items.length), W1 = 760, H1 = f.type === "bar" || f.type === "ranking" ? Math.max(220, Math.min(480, 40 + 62 * nI)) : 480;
    var mk = function (w0, h0, cls) { return C.svg(f.type, f.st, o, f.sc, w0, h0, f.alt).replace(/^<svg /, '<svg preserveAspectRatio="xMidYMid meet" ').replace(/ width="[\d.]+" height="[\d.]+"/, "").replace(/class="ias2d-chart-svg"/, 'class="' + cls + '"'); };
    // two drawings, CSS picks one: wide screens, and phones (names above the bars, bigger text)
    var svg = mk(W1, H1, "wide") + mk(360, Math.max(300, Math.min(560, 60 + 52 * Math.max(1, f.st.items.length))), "narrow");
    var ox = {}; for (var kx in o) ox[kx] = o[kx]; delete ox.compact;
    var rows = f.type === "line" ? "" : f.st.items.slice().sort(function (a, b) { return a.pos - b.pos; }).map(function (it) { return "<tr><th scope=\"row\">" + esc(it.label) + "</th><td>" + esc(IAS.blocks2d.chart.fmt ? IAS.blocks2d.chart.fmt(it.value, ox) : String(it.value)) + "</td></tr>"; }).join("");
    var css = "html{-webkit-text-size-adjust:100%}body{margin:0;padding:16px;background:#fff;color:#1b1a17;font:16px/1.5 Georgia,'Times New Roman',serif}" +
      "main{max-width:760px;margin:0 auto}h1{font-size:1.35rem;line-height:1.25;margin:0 0 6px}h2{font-size:1.05rem;margin:0 0 8px}" +
      "svg{display:block;width:100%;height:auto;max-height:80vh;overflow:visible;font-family:system-ui,-apple-system,sans-serif}svg.narrow{display:none}@media (max-width:560px){svg.wide{display:none}svg.narrow{display:block;max-height:none}}" +
      ".c-hl,.c-hlt{fill:" + f.acc + "}.c-base{fill:#c4bdb2}.c-g1{fill:#8f877b}.c-g2{fill:#b3ab9f}.c-g3{fill:#d3cdc3}.c-g4{fill:#a39b8f}.c-rest{fill:#e6e1d8}.c-ink{fill:#1b1a17}.c-muted{fill:#6b6358}" +
      ".c-grid{stroke:#e2dcd2;stroke-width:1}.c-axis{stroke:#6b6358;stroke-width:1.5}.c-ghost{stroke:#1b1a17;stroke-width:2.5;opacity:.75}.s-hl{stroke:" + f.acc + "}.s-base{stroke:#c4bdb2}.c-ring,.c-sep{stroke:#fff}" +
      "p.src,p.notes{font-size:.85rem;color:#5b574f;margin:6px 0 0}details{margin-top:10px;font-size:.9rem}table{border-collapse:collapse}th,td{padding:3px 10px 3px 0;text-align:left;border-bottom:1px solid #e2dcd2}td{text-align:right}";
    var title = head || f.title || "Chart";
    return "<!doctype html>\n<html lang=\"" + esc(((IAS.articleLang && IAS.articleLang.get && IAS.articleLang.get()) || "en").slice(0, 12)) + "\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>" + esc(title) + "</title>\n<style>" + css + "</style>\n</head>\n<body>\n<main>\n" +
      (head ? "<h1>" + esc(head) + "</h1>\n" : "") + (f.title ? (head ? "<h2>" : "<h1>") + esc(f.title) + (head ? "</h2>" : "</h1>") + "\n" : "") +
      "<figure style=\"margin:0\">" + svg + "</figure>\n" +
      (o.source ? "<p class=\"src\">" + esc(o.source) + "</p>\n" : "") + (o.notes ? "<p class=\"notes\">" + (/^(notes?|notas)\s*:/i.test(o.notes) ? "" : pgT("Notes: ")) + esc(o.notes) + "</p>\n" : "") +
      (rows ? "<details><summary>" + esc(pgT("The numbers")) + "</summary><table>" + rows + "</table></details>\n" : "") +
      "</main>\n</body>\n</html>\n";
  }
  function saveBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  ED.chartSteps = {
    hint: "Type or paste the numbers into the table: one table for the whole chart. Each step only changes the chart title, the text and what is highlighted.",
    render: function (d, st, side) {
      var steps = arr(d.steps), k = selOf(steps.length);
      st.appendChild(h("div", { class: "ias2de-bar" }, [
        btn("‹", function () { if (S.sel > 0) { S.sel--; S.refocus = "ch-prev"; render(); } }, { class: "ias2de-btn", "aria-label": "Previous step", disabled: k === 0, "data-fk": "ch-prev" }),
        h("span", { class: "ias2de-stepc", text: "Step " + (k + 1) + " of " + Math.max(1, steps.length) }),
        btn("›", function () { if (S.sel < steps.length - 1) { S.sel++; S.refocus = "ch-next"; render(); } }, { class: "ias2de-btn", "aria-label": "Next step", disabled: k >= steps.length - 1, "data-fk": "ch-next" }),
        seg("Screen", [["desktop", "Desktop"], ["phone", "Phone"]], S.view, function (v) { S.view = v; S.refocus = "seg-Screen-" + v; render(); }),
      ]));
      var box = h("div", { class: "ias2de-chartbox", "aria-live": "polite" });
      st.appendChild(h("div", { class: "ias2de-picstage" }, [box]));
      function light() { var dd = D(); if (dd) box.innerHTML = chartHTML(dd, S.sel, S.view); }
      light();
      S.light = light;
      S.renderSide = function (sd) {
        var dd = D(), type = (IAS.blocks2d.chartTypes || []).indexOf(dd.type) >= 0 ? dd.type : "bar";
        var ts = h("select", { id: "ias2de-ctype", "data-fk": "ch-type" });
        Object.keys(CHART_NAMES).forEach(function (t) { ts.appendChild(h("option", { value: t, text: CHART_NAMES[t] })); });
        ts.value = type;
        ts.addEventListener("change", function () {
          var nt = ts.value;
          S.refocus = "ch-type";
          act("chart type", function (x) {
            var wasLine = (x.type || "bar") === "line", isLine = nt === "line";
            // read every step first: with one shared table the first write changes what the next step would read
            var tabs = arr(x.steps).map(function (s, i) { return readTable(x.type || "bar", stepObj(x, "steps", i), x); });
            if (wasLine !== isLine) arr(x.steps).forEach(function (s, i) {
              var t = tabs[i], nt2;
              if (isLine) nt2 = { line: true, series: [(x.options && x.options.seriesName) || ""], rows: t.rows.map(function (r) { return { label: r.label, vals: [r.value], hl: r.hl }; }) };
              else nt2 = { line: false, rows: t.rows.map(function (r) { return { label: r.label, value: r.vals[0] == null ? 0 : r.vals[0], extra: {}, hl: r.hl }; }) };
              var so = stepObj(x, "steps", i);
              delete so.labels;
              writeTable(nt, so, nt2, x);
            });
            x.type = nt;
          });
        });
        var opt = function () { var x = D(); if (!x.options || typeof x.options !== "object") x.options = {}; return x.options; };
        // the section heading above the chart and the Source line under it, here where the chart is
        // edited (final fix round: Check flagged "[Chart title]" and the Source line, both out of sight)
        sd.appendChild(group("Chart", [
          textF("Heading above the chart", "ch-heading", sec, "title", { label: "heading", max: 160, hint: "Shows above the chart (see the preview). Leave it empty for no heading. The chart's own title is set per step below." }),
          h("label", { for: "ias2de-ctype", text: "Kind of chart" }), ts,
          textF("Source line", "ch-source", opt, "source", { placeholder: "Source: …", label: "source", dropEmpty: true, max: 200 }),
          textF("Notes under the chart", "ch-notes", opt, "notes", { placeholder: "e.g. Figures are for the 2025–26 school year.", label: "notes", dropEmpty: true, max: 800, hint: "Small type under the chart: how the numbers were counted, rounding, gaps." }),
          checkF("Readers can download the numbers (a “Get the data” button, CSV file)", "ch-download", !!(dd.options || {}).download, function (v) { act(v ? "get the data on" : "get the data off", function (x) { if (v) opt().download = true; else delete opt().download; }); }),
        ]));
        sd.appendChild(stepsList(dd, "steps", "Step", {
          title: "Steps", addLabel: "Add step (same numbers)", focusNew: "ch-title",
          label: function (it) { return (it && it.title) || stepText(it); },
          make: function (x) {
            var c0 = x.steps[S.sel] || {};
            if (ownData(c0)) { var c = clone(c0); c.text = ""; return c; } // a chart whose steps keep their own tables
            return { title: c0.title || "", text: "", highlight: clone(c0.highlight) };
          },
        }));
        var s = steps.length ? stepObj(dd, "steps", S.sel) : null;
        if (s) {
          sd.appendChild(group("Step " + (S.sel + 1), [
            textF("Chart title at this step", "ch-title", function () { return D().steps[S.sel]; }, "title", { relabel: S.sel, label: "chart title", max: 160, hint: "Shows on the chart, under the heading (see the preview)." }),
            textF("Text readers see at this step", "ch-text", function () { return D().steps[S.sel]; }, "text", { area: true, rows: 3, label: "step text" }),
          ]));
          var mx = chartMixed(dd), kids = [];
          var mine = ownData(s);
          if (mx && !mx.same && (mx.diff.length || mx.own < mx.all || dd.data != null)) {
            // C1: steps with their own, different numbers: say so plainly, offer one table (an undo step)
            kids.push(h("div", { class: "ias2de-warn", role: "note" }, [
              h("p", { text: mx.diff.length ? "The steps of this chart have their own numbers (step" + (mx.diff.length > 1 ? "s " : " ") + mx.diff.join(", ") + (mx.diff.length > 1 ? " differ" : " differs") + " from the first). A change in this table changes step " + (S.sel + 1) + " only: check the other steps too." : "Some steps of this chart have their own numbers. A change in this table changes step " + (S.sel + 1) + " only." }),
              btn("Use these numbers for every step", function () {
                act("one table for every step", function (x) { return unifyChart(x, S.sel); });
                notify("Every step now uses one table. Undo with " + (isMac ? "⌘Z" : "Ctrl+Z") + " to get the steps' own numbers back.", "success");
              }, { class: "ias2de-btn", "data-fk": "ch-unify" }),
            ]));
          }
          var t = readTable(type, s, dd);
          kids.push(tableEditor(type, t));
          var pa = h("textarea", { id: "ias2de-paste", rows: "3", "data-fk": "ch-paste", placeholder: "Category<Tab>Value — one row per line" });
          kids.push(h("details", { class: "ias2de-addr" }, [
            h("summary", { text: "Paste rows from a spreadsheet" }),
            h("label", { for: "ias2de-paste", text: "Copy cells in Excel, Google Sheets or Numbers (or CSV text) and paste them here" }), pa,
            btn("Use these rows", function () {
              var grid = parseGrid(pa.value), g = gridToTable(grid.slice(), type === "line", t), more = "";
              if (!g || !g.t.rows.length) return notify("Nothing to use: paste at least one row.", "info");
              act("paste data", function (x) { writeTable(type, stepObj(x, "steps", S.sel), g.t, x); more = useAffix(x, grid); });
              notify(g.t.rows.length + " row" + (g.t.rows.length === 1 ? "" : "s") + " pasted." + more + (g.bad ? " " + g.bad + " value(s) were not numbers (set to 0 or left empty)." : ""), g.bad ? "warning" : "success");
            }, { class: "ias2de-btn", "data-fk": "ch-paste-go" }),
          ]));
          sd.appendChild(group(mine ? "Numbers of step " + (S.sel + 1) : "Numbers (one table for every step)", kids));
        }
        var sorts = h("select", { id: "ias2de-csort", "data-fk": "ch-sort" }, [h("option", { value: "", text: "As typed in the table" }), h("option", { value: "desc", text: "Largest first" }), h("option", { value: "asc", text: "Smallest first" }), h("option", { value: "name", text: "By name (A–Z)" })]);
        sorts.value = (dd.options || {}).sort || "";
        sorts.addEventListener("change", function () { var v = sorts.value; S.refocus = "ch-sort"; act("order of the bars", function () { if (v) opt().sort = v; else delete opt().sort; }); });
        var canSort = type === "bar" || type === "column";
        sd.appendChild(group("Numbers look like", [
          h("div", { class: "ias2de-two" }, [
            textF("Before the number", "ch-prefix", opt, "prefix", { placeholder: "$", label: "number format", dropEmpty: true, max: 12 }),
            textF("After the number", "ch-suffix", opt, "suffix", { placeholder: "%", label: "number format", dropEmpty: true, max: 20 }),
          ]),
          numF("Decimals", "ch-dec", (dd.options || {}).decimals, 0, 4, function (v) { if (v == null) delete opt().decimals; else opt().decimals = Math.round(v); }, { allowEmpty: true, label: "decimals", hint: "Empty = automatic." }),
          canSort ? h("div", { class: "ias2de-field" }, [h("label", { for: "ias2de-csort", text: "Order of the bars" }), sorts]) : null,
          canSort || type === "ranking" ? checkF("Show each bar's share of the total (e.g. 31%)", "ch-share", !!(dd.options || {}).share, function (v) { act(v ? "show shares" : "hide shares", function () { if (v) opt().share = true; else delete opt().share; }); }) : null,
          type !== "waffle" && type !== "donut" ? checkF("Round big numbers ($14.9K, 1.2M)", "ch-compact", !!(dd.options || {}).compact, function (v) { act(v ? "round big numbers" : "exact numbers", function () { if (v) opt().compact = true; else delete opt().compact; }); }) : null,
          canSort || type === "ranking" ? checkF("Show the total under the chart", "ch-total", !!(dd.options || {}).showTotal, function (v) { act(v ? "show total" : "hide total", function () { if (v) opt().showTotal = true; else delete opt().showTotal; }); }) : null,
          captionF(dd),
        ]));
        if (type !== "stat") {
          var walkOn = !!(dd.options || {}).walk;
          sd.appendChild(group("As readers scroll", [
            seg("Highlight", [["steps", "What each step says"], ["walk", type === "line" ? "Each point in turn" : "Each bar in turn"]], walkOn ? "walk" : "steps", function (v) {
              S.refocus = "seg-Highlight-" + v;
              act(v === "walk" ? "highlight one by one" : "highlight per step", function () { if (v === "walk") opt().walk = true; else delete opt().walk; });
            }),
            h("p", { class: "ias2de-hint", text: walkOn
              ? "Readers see one " + (type === "line" ? "point" : type === "donut" || type === "waffle" ? "part" : "bar") + " highlighted at a time, in order, as they scroll (the ‹ › buttons step too). The step highlights below are not used."
              : "Each step highlights what you tick for it below. Choose “in turn” to light up every " + (type === "line" ? "point" : "bar") + " one by one." }),
          ]));
        }
        var file = function () { var t0 = plain((sec() || {}).title) || plain((arr(D().steps)[S.sel] || {}).title) || "chart"; return t0.toLowerCase().replace(/[^a-z0-9À-ɏ]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "chart"; };
        var dl = function (kind) { chartPicture(kind, D(), S.sel).then(function (b) { saveBlob(b, file() + "." + kind); notify("Chart saved as a picture (" + kind.toUpperCase() + ") to your Downloads folder.", "success"); }, function (e) { notify(e.message || String(e), "warning"); }); };
        sd.appendChild(group("Chart as a picture", [
          h("p", { class: "ias2de-hint", text: "For print, a newsletter or a social post: this step's chart with its title and source." }),
          h("div", { class: "ias2de-row2" }, [btn("Download PNG", function () { dl("png"); }, { class: "ias2de-btn", "data-fk": "ch-png" }), btn("Download SVG (for print)", function () { dl("svg"); }, { class: "ias2de-btn", "data-fk": "ch-svg" })]),
        ]));
        // C5: the chart on its own web page, and the code to show that page inside another page (iframe)
        var emb = h("textarea", { id: "ias2de-embed", rows: "4", readonly: true, "data-fk": "ch-embed", class: "ias2de-code" });
        emb.value = '<iframe src="https://YOUR-WEBSITE/' + file() + '.html" title="' + esc(plain((sec() || {}).title) || plain((arr(dd.steps)[S.sel] || {}).title) || "Chart") + '" loading="lazy" style="width:100%;max-width:760px;aspect-ratio:760/640;border:0"></iframe>';
        sd.appendChild(group("This chart on its own", [
          h("p", { class: "ias2de-hint", text: "For a newsletter, a partner site or a social post that needs just the chart: one small web page with the chart, its title, source and notes (no studio code)." }),
          btn("Download chart page (.html)", function () { try { saveBlob(new Blob([chartPage(D(), S.sel)], { type: "text/html" }), file() + ".html"); notify("Chart page saved to your Downloads folder. Put it online, then use the embed code below.", "success"); } catch (e) { notify(e.message || String(e), "warning"); } }, { class: "ias2de-btn", "data-fk": "ch-page" }),
          h("label", { for: "ias2de-embed", text: "Embed code (after the page is online, replace YOUR-WEBSITE with its address)" }), emb,
          btn("Copy embed code", function () {
            emb.focus(); emb.select();
            var ok = function () { notify("Embed code copied. Paste it where the chart should appear.", "success"); };
            try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(emb.value).then(ok, function () { notify("Press " + (isMac ? "⌘C" : "Ctrl+C") + " to copy the selected code.", "info"); }); else if (document.execCommand("copy")) ok(); } catch (e) { notify("Press " + (isMac ? "⌘C" : "Ctrl+C") + " to copy the selected code.", "info"); }
          }, { class: "ias2de-btn", "data-fk": "ch-embed-copy" }),
        ]));
      };
      S.renderSide(side);
    },
  };
  function tableEditor(type, t) {
    var tb = h("table", { class: "ias2de-table ias2de-data" });
    var trh = h("tr", {}, [h("th", { scope: "col", text: t.line ? "Label" : type === "stat" ? "What it counts" : "Category" })]);
    if (t.line) t.series.forEach(function (name, si) {
      var inp = h("input", { type: "text", value: name || "", "data-fk": "ct-h-" + si, "aria-label": "Name of line " + (si + 1), placeholder: "Line " + (si + 1) });
      inp.addEventListener("input", function () { var x = stepObj(D(), "steps", S.sel), tt = readTable(type, x, D()); tt.series[si] = inp.value; writeTable(type, x, tt, D()); if (S.light) S.light(); });
      inp.addEventListener("change", function () { commit("line name"); });
      trh.appendChild(h("th", { scope: "col" }, [inp]));
    });
    else trh.appendChild(h("th", { scope: "col", text: "Value" }));
    trh.appendChild(h("th", { scope: "col", text: "Highlight" }));
    trh.appendChild(h("th", { scope: "col" }, [h("span", { class: "ias2de-sr", text: "Remove" })]));
    tb.appendChild(h("thead", {}, [trh]));
    var body = h("tbody");
    function upd(fn) { var x = stepObj(D(), "steps", S.sel), tt = readTable(type, x, D()); fn(tt); writeTable(type, x, tt, D()); if (S.light) S.light(); }
    t.rows.forEach(function (r, i) {
      var tr = h("tr");
      var lab = h("input", { type: "text", value: r.label, "data-fk": "ct-" + i + "-l", "aria-label": "Row " + (i + 1) + " label", maxlength: "80" });
      lab.addEventListener("input", function () { upd(function (tt) { tt.rows[i].label = lab.value; }); });
      lab.addEventListener("change", function () { commit("chart label"); });
      wirePaste(lab, i, 0);
      tr.appendChild(h("td", {}, [lab]));
      var vals = t.line ? r.vals : [r.value];
      vals.forEach(function (v, si) {
        var inp = h("input", { type: "text", inputmode: "decimal", value: v == null ? "" : String(v), "data-fk": "ct-" + i + "-v" + si, "aria-label": "Row " + (i + 1) + (t.line ? " line " + (si + 1) : "") + " value" });
        var before = inp.value;
        inp.addEventListener("input", function () {
          var n = parseNum(inp.value);
          inp.classList.toggle("is-bad", inp.value.trim() !== "" && n == null);
          if (n != null || (t.line && inp.value.trim() === "")) upd(function (tt) { if (tt.line) tt.rows[i].vals[si] = n; else tt.rows[i].value = n; });
        });
        inp.addEventListener("change", function () {
          var n = parseNum(inp.value);
          if (n == null && !(t.line && inp.value.trim() === "")) {
            notify("“" + inp.value + "” is not a number. Type for example 1200, 3.5 or -2.", "warning");
            inp.value = before;
            inp.classList.remove("is-bad");
            var b = parseNum(before);
            upd(function (tt) { if (tt.line) tt.rows[i].vals[si] = b; else tt.rows[i].value = b == null ? 0 : b; });
            return;
          }
          before = inp.value;
          commit("chart value");
        });
        wirePaste(inp, i, si + 1);
        tr.appendChild(h("td", {}, [inp]));
      });
      var cb = h("input", { type: "checkbox", "data-fk": "ct-" + i + "-hl", "aria-label": "Highlight row " + (i + 1) });
      cb.checked = !!r.hl;
      cb.addEventListener("change", function () {
        S.refocus = "ct-" + i + "-hl";
        act(cb.checked ? "highlight " + (r.label || "row") : "no highlight", function (x) {
          var so = stepObj(x, "steps", S.sel), tt = readTable(type, so, x);
          if (tt.line && cb.checked) tt.rows.forEach(function (rr) { rr.hl = false; });
          tt.rows[i].hl = cb.checked;
          writeTable(type, so, tt, x);
        });
      });
      tr.appendChild(h("td", { class: "is-c" }, [cb]));
      tr.appendChild(h("td", {}, [btn("✕", function () {
        S.refocus = "ct-" + Math.max(0, i - 1) + "-l";
        act("remove row", function (x) { var so = stepObj(x, "steps", S.sel), tt = readTable(type, so, x); tt.rows.splice(i, 1); writeTable(type, so, tt, x); });
      }, { class: "ias2de-mini is-del", "aria-label": "Remove row " + (i + 1), "data-fk": "ct-" + i + "-del" })]));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    function wirePaste(inp, row, col) {
      inp.addEventListener("paste", function (e) {
        var txt = "";
        try { txt = (e.clipboardData || W.clipboardData).getData("text"); } catch (er) {}
        if (!txt || (txt.indexOf("\t") < 0 && txt.indexOf("\n") < 0)) return; // one cell: normal paste
        e.preventDefault();
        var grid = parseGrid(txt), bad = 0, more = "";
        S.refocus = inp.getAttribute("data-fk");
        act("paste data", function (x) {
          var so = stepObj(x, "steps", S.sel), tt = readTable(type, so, x);
          grid.forEach(function (cells, gi) {
            var ri = row + gi;
            while (tt.rows.length <= ri) tt.rows.push(tt.line ? { label: "", vals: tt.series.map(function () { return null; }), hl: false } : { label: "", value: 0, extra: {}, hl: false });
            cells.forEach(function (c, ci) {
              var cc = col + ci;
              if (cc === 0) tt.rows[ri].label = c;
              else {
                var n = c === "" ? null : parseNum(c);
                if (c !== "" && n == null) bad++;
                if (tt.line) { while (tt.series.length < cc) { tt.series.push(""); tt.rows.forEach(function (rr) { rr.vals.push(null); }); } tt.rows[ri].vals[cc - 1] = n; }
                else if (cc === 1) tt.rows[ri].value = n == null ? 0 : n;
              }
            });
          });
          writeTable(type, so, tt, x);
          if (col === 0 || col === 1) more = useAffix(x, col === 1 ? grid.map(function (r) { return [""].concat(r); }) : grid);
        });
        notify(grid.length + " row" + (grid.length === 1 ? "" : "s") + " pasted." + more + (bad ? " " + bad + " value(s) were not numbers." : ""), bad ? "warning" : "success");
      });
    }
    var add = btn("+ Add row", function () {
      S.refocus = "ct-" + t.rows.length + "-l";
      act("add row", function (x) {
        var so = stepObj(x, "steps", S.sel), tt = readTable(type, so, x);
        tt.rows.push(tt.line ? { label: "", vals: tt.series.map(function () { return null; }), hl: false } : { label: "", value: 0, extra: {}, hl: false });
        writeTable(type, so, tt, x);
      });
    }, { class: "ias2de-btn", "data-fk": "ct-add" });
    var kids = [h("div", { class: "ias2de-tablewrap" }, [tb]), h("div", { class: "ias2de-row2" }, [add, t.line ? btn("+ Add line", function () {
      act("add line", function (x) { var so = stepObj(x, "steps", S.sel), tt = readTable(type, so, x); tt.series.push(""); tt.rows.forEach(function (rr) { rr.vals.push(null); }); writeTable(type, so, tt, x); });
    }, { class: "ias2de-btn", "data-fk": "ct-addline" }) : null])];
    kids.push(h("p", { class: "ias2de-hint", text: "Tip: paste several cells copied from a spreadsheet straight into the table." }));
    return h("div", { class: "ias2de-tablebox" }, kids);
  }

  /* ── counter ── */
  function staticPreview(box, name) {
    var dd = D();
    if (!dd || !IAS.blocks2d) return;
    try { box.innerHTML = IAS.blocks2d.renderBody({ type: "article", title: "", content: "", layout: "ias2d", data: dd }, 900 + (S.idx | 0)); } catch (e) { box.textContent = ""; }
    box.querySelectorAll("a,button,input,[tabindex]").forEach(function (el) { el.setAttribute("tabindex", "-1"); });
  }
  // Counter styles ("By the numbers"). Data: block-level `style` (old data = "callout") and per-item
  // fields below. Keep this table in step with templates/2D-BLOCKS.md (the runtime renders the styles).
  var COUNTER_STYLES = [
    { id: "callout", label: "Big number", pic: '<text x="30" y="27" text-anchor="middle" font-size="20" font-weight="700" fill="#D6452F">42%</text><rect x="14" y="33" width="32" height="3" rx="1.5" fill="#b9b2a6"/>', fields: [] },
    { id: "withChart", label: "Number + small chart", pic: '<text x="4" y="22" font-size="13" font-weight="700" fill="#D6452F">42</text><path d="M28 32 L36 24 L44 27 L56 12" fill="none" stroke="#D6452F" stroke-width="2.5" stroke-linecap="round"/><rect x="4" y="30" width="20" height="2.5" fill="#b9b2a6"/>',
      fields: [["series", "Small chart: earlier values, oldest first (comma-separated)", "list"], ["seriesLabel", "What the small chart shows (e.g. 2015–2025)", "text"]] },
    { id: "change", label: "Before → after", pic: '<text x="2" y="25" font-size="11" fill="#8f877b">24</text><path d="M18 21h14m-4-4 4 4-4 4" fill="none" stroke="#1B1A17" stroke-width="2"/><text x="36" y="25" font-size="14" font-weight="700" fill="#D6452F">63</text>',
      fields: [["from", "Earlier value (number)", "num"], ["fromLabel", "Earlier when (e.g. 2015)", "text"], ["toLabel", "Now when (e.g. 2025)", "text"]] },
    { id: "versus", label: "Versus", pic: '<rect x="6" y="10" width="20" height="24" rx="3" fill="#D6452F"/><text x="30" y="25" font-size="9" text-anchor="middle" fill="#5b574f">vs</text><rect x="34" y="18" width="20" height="16" rx="3" fill="#b9b2a6"/>',
      fields: [["toLabel", "Name of this number (e.g. By bike)", "text"], ["compare", "Compared with (number)", "num"], ["compareLabel", "Name of the comparison (e.g. By car)", "text"]] },
    { id: "units", label: "Picture units", pic: '<g fill="#D6452F"><circle cx="9" cy="14" r="4"/><rect x="5" y="19" width="8" height="10" rx="3"/><circle cx="23" cy="14" r="4"/><rect x="19" y="19" width="8" height="10" rx="3"/><circle cx="37" cy="14" r="4"/><rect x="33" y="19" width="8" height="10" rx="3"/></g><g fill="#c4bdb2"><circle cx="51" cy="14" r="4"/><rect x="47" y="19" width="8" height="10" rx="3"/></g>',
      fields: [["unit", "One picture stands for (number)", "num"], ["icon", "Picture", "icon"]] },
    { id: "ratio", label: "1 in N", pic: '<g fill="#c4bdb2"><circle cx="10" cy="12" r="4"/><circle cx="22" cy="12" r="4"/><circle cx="34" cy="12" r="4"/><circle cx="46" cy="12" r="4"/><circle cx="22" cy="26" r="4"/><circle cx="34" cy="26" r="4"/><circle cx="46" cy="26" r="4"/></g><circle cx="10" cy="26" r="4" fill="#D6452F"/>',
      fields: [["of", "1 in how many (N)", "num"]], note: "Shows “1 in N” as dots (up to 100). With N filled in, a number below N shows “3 in 10”; without it the number is N." },
    { id: "list", label: "Ranked list", pic: '<rect x="4" y="7" width="50" height="6" rx="2" fill="#D6452F"/><rect x="4" y="17" width="36" height="6" rx="2" fill="#b9b2a6"/><rect x="4" y="27" width="22" height="6" rx="2" fill="#b9b2a6"/>', fields: [] },
  ];
  var COUNTER_ICONS = [["person", "Person"], ["house", "Home"], ["car", "Car"], ["bike", "Bike"], ["tree", "Tree"], ["drop", "Water drop"], ["coin", "Coin"], ["bolt", "Energy"]];
  function counterStyle(d) { var id = d && d.style; return COUNTER_STYLES.filter(function (x) { return x.id === id; })[0] || COUNTER_STYLES[0]; }
  function styleThumb(d, sty) {
    // live preview when the runtime draws this style differently from the plain one; else a pictogram
    var live = "";
    try {
      if (IAS.blocks2d && sty.id !== "callout") {
        var a = IAS.blocks2d.renderBody({ type: "article", layout: "ias2d", data: Object.assign({}, d, { style: sty.id }) }, 950);
        var b = IAS.blocks2d.renderBody({ type: "article", layout: "ias2d", data: Object.assign({}, d, { style: "callout" }) }, 950);
        if (a !== b) live = a;
      }
    } catch (e) { live = ""; }
    if (live) { var w = h("div", { class: "ias2de-sthumb is-live", html: live }); w.querySelectorAll("[tabindex],button,input").forEach(function (x) { x.setAttribute("tabindex", "-1"); }); return w; }
    return h("div", { class: "ias2de-sthumb", html: '<svg viewBox="0 0 60 40" width="60" height="40" aria-hidden="true" font-family="system-ui,sans-serif">' + sty.pic + "</svg>" });
  }
  ED.counter = {
    hint: "Key numbers with context. Pick a style: “Big number” counts up once; the others draw a small chart, arrow, bars or pictures. Type the number without the unit; put $ or % in “Before” / “After”. Add a source line.",
    render: function (d, st, side) {
      var items = arr(d.items);
      selOf(items.length);
      var box = h("div", { class: "ias2de-prev", "aria-hidden": "true" });
      st.appendChild(h("div", { class: "ias2de-picstage is-prev" }, [h("p", { class: "ias2de-hint", text: "Preview (readers see the final numbers; “Big number” counts up once)" }), box]));
      S.light = function () { staticPreview(box); };
      S.light();
      S.renderSide = function (sd) {
        var dd = D(), it = arr(dd.items)[S.sel];
        var sty = counterStyle(dd);
        var pick = h("div", { class: "ias2de-styles", role: "radiogroup", "aria-label": "Style of the numbers" });
        COUNTER_STYLES.forEach(function (x, k) {
          var on = x.id === sty.id;
          var b = h("button", { type: "button", role: "radio", class: "ias2de-style", "aria-checked": on ? "true" : "false", tabindex: on ? "0" : "-1", "data-fk": "ct-style-" + x.id }, [styleThumb(dd, x), h("span", { text: x.label })]);
          b.addEventListener("click", function () { if (x.id === counterStyle(D()).id) return; S.refocus = "ct-style-" + x.id; act("number style: " + x.label.toLowerCase(), function (y) { if (x.id === "callout") delete y.style; else y.style = x.id; }); });
          b.__key = function (e) {
            var dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (!dir) return false;
            var nx = COUNTER_STYLES[(k + dir + COUNTER_STYLES.length) % COUNTER_STYLES.length];
            S.refocus = "ct-style-" + nx.id;
            act("number style: " + nx.label.toLowerCase(), function (y) { if (nx.id === "callout") delete y.style; else y.style = nx.id; });
            return true;
          };
          pick.appendChild(b);
        });
        sd.appendChild(group("Style", [pick, sty.note ? h("p", { class: "ias2de-hint", text: sty.note }) : null]));
        sd.appendChild(stepsList(dd, "items", "Number", {
          title: "Numbers", addLabel: "Add number", focusNew: "ct-value", min: 1,
          label: function (x) { return x ? (x.prefix || "") + (x.value == null ? "" : x.value) + (x.suffix || "") + (x.label ? " — " + plain(x.label) : "") : ""; },
          make: function () { return { value: 0, prefix: "", suffix: "", label: "" }; },
        }));
        if (it) {
          var cur = function () { return D().items[S.sel]; };
          sd.appendChild(group("Number " + (S.sel + 1), [
            numF("Number", "ct-value", it.value, -1e15, 1e15, function (v) { cur().value = v; }, { label: "number", hint: "For example 22000 or 3.5 (no units here)." }),
            h("div", { class: "ias2de-two" }, [
              textF("Before (e.g. $)", "ct-prefix", cur, "prefix", { label: "number format", max: 12 }),
              textF("After (e.g. %)", "ct-suffix", cur, "suffix", { label: "number format", max: 24 }),
            ]),
            textF("Label under the number", "ct-label", cur, "label", { label: "label", max: 160 }),
            numF("Decimals", "ct-dec", it.decimals, 0, 4, function (v) { if (v == null) delete cur().decimals; else cur().decimals = Math.round(v); }, { allowEmpty: true, label: "decimals", hint: "Empty = as typed." }),
          ].concat(sty.fields.map(function (f) { return styleField(f, it, cur); }))));
        }
        sd.appendChild(group("Block", [
          textF("Source line", "ct-source", D, "source", { label: "source", dropEmpty: true, max: 200, placeholder: "Source: …" }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  function styleField(f, it, cur) {
    var key = f[0], label = f[1], kind = f[2];
    if (kind === "num") return numF(label, "ct-" + key, it[key], -1e15, 1e15, function (v) { if (v == null) delete cur()[key]; else cur()[key] = v; }, { allowEmpty: true, label: label.replace(/\s*\(.*$/, "").toLowerCase(), hint: " " });
    if (kind === "list") {
      return field({
        label: label, fk: "ct-" + key, value: arr(it[key]).join(", "), hint: "Numbers only, e.g. 24, 31, 40, 52, 63.",
        onChange: function (v) {
          var parts = (/[;\t\n]|,\s/.test(v) ? v.split(/[;\t\n]|,\s+/) : v.split(",")).map(function (x) { return x.trim(); }).filter(Boolean);
          var nums = parts.map(parseNum);
          if (nums.some(function (n) { return n == null; })) { notify("The small chart takes numbers only, separated by commas.", "warning"); return false; }
          if (nums.length) cur()[key] = nums; else delete cur()[key];
          return "small chart values";
        },
      });
    }
    if (kind === "icon") {
      var id = "ias2de-f" + ++fieldN, sel = h("select", { id: id, "data-fk": "ct-" + key });
      COUNTER_ICONS.forEach(function (o) { sel.appendChild(h("option", { value: o[0], text: o[1] })); });
      sel.value = it[key] || "person";
      sel.addEventListener("change", function () { S.refocus = "ct-" + key; act("unit picture", function () { cur()[key] = sel.value; }); });
      return h("div", { class: "ias2de-field" }, [h("label", { for: id, text: label }), sel]);
    }
    return textF(label, "ct-" + key, cur, key, { label: label.replace(/\s*\(.*$/, "").toLowerCase(), dropEmpty: true, max: 80 });
  }

  /* ── timeline ── */
  ED.timeline = {
    hint: "Events in time order, side by side or top to bottom. Each can have a picture.",
    render: function (d, st, side) {
      var evs = arr(d.events);
      selOf(evs.length);
      var box = h("div", { class: "ias2de-prev", "aria-hidden": "true" });
      st.appendChild(h("div", { class: "ias2de-picstage is-prev" }, [h("p", { class: "ias2de-hint", text: "Preview" }), box]));
      S.light = function () { staticPreview(box); };
      S.light();
      S.renderSide = function (sd) {
        var dd = D(), e = arr(dd.events)[S.sel];
        sd.appendChild(stepsList(dd, "events", "Event", {
          title: "Events", addLabel: "Add event", focusNew: "tl-when", min: 1,
          label: function (x) { return x ? plain(x.when) + (x.title ? " — " + plain(x.title) : "") : ""; },
          thumb: function (x) { return x && x.src && okUrl(x.src) ? x.src : null; },
          make: function () { return { when: "", title: "", text: "" }; },
        }));
        if (e) {
          var cur = function () { return D().events[S.sel]; };
          sd.appendChild(group("Event " + (S.sel + 1), [
            textF("When", "tl-when", cur, "when", { relabel: S.sel, label: "when", max: 60, placeholder: "e.g. 1998 or 12 May" }),
            textF("Title", "tl-title", cur, "title", { label: "event title", max: 160 }),
            textF("Text", "tl-text", cur, "text", { area: true, rows: 3, label: "event text" }),
            picField({ fk: "tl-pic", small: true, src: e.src, label: "Picture (optional)", set: function (u) { act("event picture", function (x) { x.events[S.sel].src = u; }); }, alt: e.src ? { obj: cur, key: "alt" } : null }),
            e.src ? btn("Remove picture", function () { act("remove event picture", function (x) { delete x.events[S.sel].src; delete x.events[S.sel].alt; }); }, { class: "ias2de-btn is-del", "data-fk": "tl-nopic" }) : null,
          ]));
        }
        var vert = dd.direction === "vertical", pm = dd.play === "manual" ? "manual" : dd.play === "scroll" ? "scroll" : "once";
        sd.appendChild(group("Layout", [
          seg("Direction", [["h", "Side by side"], ["v", "Top to bottom"]], vert ? "v" : "h", function (v) {
            S.refocus = "seg-Direction-" + v;
            act(v === "v" ? "timeline top to bottom" : "timeline side by side", function (x) { if (v === "v") x.direction = "vertical"; else delete x.direction; });
          }),
          vert ? h("p", { class: "ias2de-hint", text: "Events run down the page along a line and light up as readers reach them." }) :
            seg("Moves", [["once", "With the scroll, once"], ["manual", "Only when readers click"]], pm === "scroll" ? "once" : pm, function (v) {
              S.refocus = "seg-Moves-" + v;
              act(v === "manual" ? "timeline: readers click" : "timeline: plays once", function (x) { if (v === "manual") x.play = "manual"; else delete x.play; });
            }),
          vert ? null : h("p", { class: "ias2de-hint", text: pm === "manual" ? "Readers swipe or click the dates." : "Scrolling down moves through the events once. When readers reach the end or scroll back up, it stops and they click or swipe through it themselves." }),
        ]));
        sd.appendChild(group("Block", [captionF(dd)]));
      };
      S.renderSide(side);
    },
  };

  /* ── beforeAfter ── */
  ED.beforeAfter = {
    hint: "Drag the divider (or focus it and use the arrow keys) to choose where it starts for readers. Replace either picture on the right.",
    render: function (d, st, side) {
      var bf = typeof d.before === "string" ? { src: d.before } : d.before || {}, af = typeof d.after === "string" ? { src: d.after } : d.after || {};
      var pos = clamp(num(d.start, 50), 0, 100);
      var wrap = h("div", { class: "ias2de-picstage" });
      var cmp = h("div", { class: "ias2de-ba" });
      if (af.src) cmp.appendChild(h("img", { class: "is-a", src: af.src, alt: "", draggable: "false" }));
      if (bf.src) cmp.appendChild(h("img", { class: "is-b", src: bf.src, alt: "", draggable: "false" }));
      cmp.appendChild(h("span", { class: "ias2de-balbl is-b", text: plain(bf.label || "Before") }));
      cmp.appendChild(h("span", { class: "ias2de-balbl is-a", text: plain(af.label || "After") }));
      var aImg = cmp.querySelector("img.is-a");
      function lineUp() { // B6: the "after" picture's size and offset, as readers will see it
        var a2 = (D() || {}).after, im = aImg;
        if (!im) return;
        a2 = a2 && typeof a2 === "object" ? a2 : {};
        var sc = clamp(num(a2.scale, 1), 1, 3), dx = clamp(num(a2.dx, 0), -50, 50), dy = clamp(num(a2.dy, 0), -50, 50);
        im.style.transform = sc !== 1 || dx || dy ? "translate(" + dx + "%," + dy + "%) scale(" + sc + ")" : "";
        var bI = cmp.querySelector("img.is-b");
        if (bI) bI.style.opacity = S.baGhost ? "0.5" : "";
        cmp.classList.toggle("is-ghost", !!S.baGhost);
      }
      lineUp();
      var hd = h("div", { class: "ias2de-bah", role: "slider", tabindex: "0", "aria-label": "Where the divider starts", "aria-valuemin": "0", "aria-valuemax": "100", "data-fk": "ba-handle" });
      cmp.appendChild(hd);
      wrap.appendChild(cmp);
      st.appendChild(wrap);
      function place(p) {
        cmp.style.setProperty("--pos", p + "%");
        hd.setAttribute("aria-valuenow", String(Math.round(p)));
        hd.setAttribute("aria-valuetext", Math.round(p) + "% from the left");
      }
      place(pos);
      var drag = null;
      cmp.addEventListener("pointerdown", function (e) {
        if (e.button > 0) return;
        e.preventDefault();
        drag = { pid: e.pointerId };
        try { cmp.setPointerCapture(e.pointerId); } catch (er) {}
        hd.focus({ preventScroll: true });
        mv(e);
      });
      function mv(e) { if (!drag || e.pointerId !== drag.pid) return; var p = ptIn(cmp, e); if (!p) return; D().start = Math.round(p.x * 100); place(D().start); }
      cmp.addEventListener("pointermove", mv);
      function end(e) { if (!drag || e.pointerId !== drag.pid) return; drag = null; commit("divider position"); S.refocus = "ba-handle"; render(); }
      cmp.addEventListener("pointerup", end);
      cmp.addEventListener("pointercancel", end);
      hd.__key = function (e) {
        var stp = e.shiftKey ? 10 : 1, p = clamp(num(D().start, 50), 0, 100);
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") p -= stp;
        else if (e.key === "ArrowRight" || e.key === "ArrowUp") p += stp;
        else if (e.key === "Home") p = 0;
        else if (e.key === "End") p = 100;
        else return false;
        D().start = clamp(p, 0, 100);
        place(D().start);
        commitSoon("divider position");
        return true;
      };
      S.light = lineUp;
      S.renderSide = function (sd) {
        var dd = D();
        function side2(key, title) {
          var get = function () { var x = D(); if (typeof x[key] === "string") x[key] = { src: x[key] }; if (!x[key] || typeof x[key] !== "object") x[key] = {}; return x[key]; };
          var o = typeof dd[key] === "string" ? { src: dd[key] } : dd[key] || {};
          return group(title, [
            picField({ fk: "ba-" + key, src: o.src, set: function (u) { act("replace " + key + " picture", function () { get().src = u; }); }, alt: { obj: get, key: "alt" } }),
            textF("Label on the picture", "ba-" + key + "-label", get, "label", { label: key + " label", max: 40, placeholder: key === "before" ? "Before" : "After" }),
            textF("Credit for this picture", "ba-" + key + "-credit", get, "credit", { label: key + " credit", max: 120, dropEmpty: true, placeholder: "e.g. Photo: Jane Doe / Agency", hint: "Shown under the slider, e.g. “" + (key === "before" ? "Before" : "After") + ": Photo: Jane Doe”." }),
          ]);
        }
        sd.appendChild(side2("before", "Before (left)"));
        sd.appendChild(side2("after", "After (right)"));
        // B6: line up the second picture with the first (size + offset), with a see-through check
        var aft = function () { var x = D(); if (typeof x.after === "string") x.after = { src: x.after }; if (!x.after || typeof x.after !== "object") x.after = {}; return x.after; };
        var a0 = aft();
        var rng = function (label, fk, key, min, max, stepv, def, unit) {
          var id = "ias2de-f" + ++fieldN, v0 = clamp(num(a0[key], def), min, max);
          var out = h("output", { for: id, text: (key === "scale" ? Math.round(v0 * 100) : v0) + unit });
          var r = h("input", { type: "range", id: id, min: String(min), max: String(max), step: String(stepv), value: String(v0), "data-fk": fk, class: "ias2de-range" });
          r.addEventListener("input", function () { var v = +r.value, t = aft(); if (v === def) delete t[key]; else t[key] = v; out.textContent = (key === "scale" ? Math.round(v * 100) : v) + unit; lineUp(); });
          r.addEventListener("change", function () { commit("line up the after picture"); });
          return h("div", { class: "ias2de-field" }, [h("label", { for: id, text: label }), h("div", { class: "ias2de-row2" }, [r, out])]);
        };
        sd.appendChild(group("Line up the “After” picture", [
          h("p", { class: "ias2de-hint", text: "If the two pictures were taken from slightly different spots, make the After picture bigger and move it until the buildings or the horizon line up." }),
          checkF("See both at once (preview only)", "ba-ghost", !!S.baGhost, function (v) { S.baGhost = v; lineUp(); }),
          rng("Size", "ba-scale", "scale", 1, 2, 0.01, 1, "%"),
          rng("Move across", "ba-dx", "dx", -25, 25, 0.5, 0, "%"),
          rng("Move up or down", "ba-dy", "dy", -25, 25, 0.5, 0, "%"),
          btn("Reset", function () { act("reset the after picture", function () { var t = aft(); delete t.scale; delete t.dx; delete t.dy; }); }, { class: "ias2de-btn", "data-fk": "ba-reset" }),
        ]));
        sd.appendChild(group("Slider", [
          numF("Divider starts at (% from the left)", "ba-start", Math.round(clamp(num(dd.start, 50), 0, 100)), 0, 100, function (v) { D().start = Math.round(v); }, { label: "divider position" }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  /* ── scrubber ── */
  function padLabels(d) {
    if (!Array.isArray(d.labels)) return;
    while (d.labels.length < arr(d.frames).length) d.labels.push("");
  }
  ED.scrubber = {
    hint: "Readers flip through these pictures by scrolling (once) and then with a slider. Drag the pictures in the strip or the list to change their order.",
    render: function (d, st, side) {
      var fr = arr(d.frames), k = selOf(fr.length), labs = arr(d.labels);
      var wrap = h("div", { class: "ias2de-picstage is-col" });
      var big = h("div", { class: "ias2de-scbig" }, [fr[k] ? h("img", { src: fr[k], alt: "" }) : h("p", { class: "ias2de-empty", text: "No pictures yet: add some on the right or drop picture files here." })]);
      wrap.appendChild(big);
      if (fr.length > 1) {
        var rg = h("input", { type: "range", min: "0", max: String(fr.length - 1), step: "1", value: String(k), "aria-label": "Show picture", "data-fk": "sc-range", class: "ias2de-range" });
        rg.addEventListener("input", function () { S.sel = +rg.value; var im = big.querySelector("img"); if (im) im.src = D().frames[S.sel]; strip.querySelectorAll(".ias2de-scf").forEach(function (b, i) { b.classList.toggle("is-sel", i === S.sel); }); });
        rg.addEventListener("change", function () { S.refocus = "sc-range"; render(); });
        wrap.appendChild(h("div", { class: "ias2de-row2" }, [rg, h("output", { text: labs[k] ? plain(labs[k]) : k + 1 + " / " + fr.length })]));
      }
      var strip = h("div", { class: "ias2de-strip", role: "list", "aria-label": "Picture order" });
      fr.forEach(function (src, i) {
        var b = h("button", { type: "button", role: "listitem", class: "ias2de-scf" + (i === k ? " is-sel" : ""), "data-i": String(i), "data-fk": "scf-" + i, "aria-label": "Picture " + (i + 1) + (labs[i] ? ": " + plain(labs[i]) : "") + ". Alt and arrow keys change the order." }, [h("img", { src: src, alt: "" }), h("b", { text: String(i + 1) })]);
        b.addEventListener("click", function () { S.sel = i; S.refocus = "scf-" + i; render(); });
        b.__key = function (e) {
          if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown")) {
            var to = i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1);
            if (to >= 0 && to < fr.length) { S.refocus = "scf-" + to; moveFrame(i, to); }
            return true;
          }
          if (e.key === "Delete" || e.key === "Backspace") { delFrame(i); return true; }
          return false;
        };
        strip.appendChild(b);
      });
      // drag in the strip (pointer)
      var dg = null;
      strip.addEventListener("pointerdown", function (e) {
        var b = e.target.closest(".ias2de-scf");
        if (!b || e.button > 0) return;
        dg = { from: +b.getAttribute("data-i"), pid: e.pointerId, sx: e.clientX, moved: false, el: b };
      });
      strip.addEventListener("pointermove", function (e) {
        if (!dg || e.pointerId !== dg.pid) return;
        if (!dg.moved && Math.abs(e.clientX - dg.sx) < 6) return;
        if (!dg.moved) { dg.moved = true; try { strip.setPointerCapture(e.pointerId); } catch (er) {} dg.el.classList.add("is-drag"); }
        var items = Array.prototype.slice.call(strip.children), to = items.length - 1;
        for (var j = 0; j < items.length; j++) { var r = items[j].getBoundingClientRect(); if (e.clientX < r.left + r.width / 2) { to = j; break; } }
        dg.to = to > dg.from ? to - 1 : to;
        if (e.clientX > items[items.length - 1].getBoundingClientRect().right - 2) dg.to = items.length - 1;
        items.forEach(function (it, j) { it.classList.toggle("is-drop", j === dg.to && j !== dg.from); });
      });
      function endDg(e) {
        if (!dg || e.pointerId !== dg.pid) return;
        var g = dg;
        dg = null;
        strip.querySelectorAll(".is-drop,.is-drag").forEach(function (x) { x.classList.remove("is-drop", "is-drag"); });
        if (g.moved) strip.__noclick = Date.now();
        if (g.moved && g.to != null && g.to !== g.from) { S.refocus = "scf-" + g.to; moveFrame(g.from, g.to); }
      }
      strip.addEventListener("pointerup", endDg);
      strip.addEventListener("pointercancel", endDg);
      // a drag must not also "click" the picture under the pointer
      strip.addEventListener("click", function (e) { if (strip.__noclick && Date.now() - strip.__noclick < 400) { e.stopPropagation(); e.preventDefault(); } strip.__noclick = 0; }, true);
      wrap.appendChild(strip);
      st.appendChild(wrap);
      dropTarget(wrap, addFrame, true);
      function moveFrame(a, b) { act("change picture order", function (x) { padLabels(x); moveItem(x.frames, a, b); if (Array.isArray(x.labels)) moveItem(x.labels, a, b); S.sel = b; }); }
      function delFrame(i) {
        if (arr(D().frames).length <= 1) return notify("Keep at least one picture.", "info");
        act("remove picture", function (x) { padLabels(x); x.frames.splice(i, 1); if (Array.isArray(x.labels)) x.labels.splice(i, 1); S.sel = Math.max(0, Math.min(i, x.frames.length - 1)); S.refocus = "scf-" + S.sel; });
      }
      function addFrame(u) { act("add picture", function (x) { if (!Array.isArray(x.frames)) x.frames = []; padLabels(x); var at = x.frames.length ? S.sel + 1 : 0; x.frames.splice(at, 0, u); if (Array.isArray(x.labels)) x.labels.splice(at, 0, ""); S.sel = at; }); }
      S.light = null;
      S.renderSide = function (sd) {
        var dd = D(), f2 = arr(dd.frames), l2 = arr(dd.labels);
        sd.appendChild(listBox({
          title: "Pictures (in order)", kind: "Picture", items: f2, sel: S.sel, fk: "frames", min: 1,
          label: function (src, i) { return l2[i] ? plain(l2[i]) : "Picture " + (i + 1); },
          thumb: function (src) { return src; },
          onSel: function (i) { S.sel = i; S.refocus = "frames-sel-" + i; render(); },
          onMove: moveFrame, onDel: delFrame,
          onAdd: function () { pickImages(addFrame, true); }, addLabel: "Add pictures…",
        }));
        if (f2[S.sel] != null) {
          sd.appendChild(group("Picture " + (S.sel + 1), [
            btn("Replace this picture…", function () { pickImages(function (u) { act("replace picture", function (x) { x.frames[S.sel] = u; }); }); }, { class: "ias2de-btn is-strong", "data-fk": "sc-replace" }),
            field({ label: "Label (e.g. a year or time)", fk: "sc-label", value: l2[S.sel] || "", max: 60,
              onInput: function (v) { var x = D(); if (!Array.isArray(x.labels)) x.labels = []; padLabels(x); x.labels[S.sel] = v; relabel(S.sel, v || "Picture " + (S.sel + 1)); },
              onChange: function (v) { var x = D(); if (!Array.isArray(x.labels)) x.labels = []; padLabels(x); x.labels[S.sel] = v; if (!x.labels.some(function (y) { return y; })) delete x.labels; return "picture label"; } }),
          ]));
        }
        var pm2 = dd.play === "manual" || dd.play === "scroll" ? dd.play : "once";
        sd.appendChild(group("Moves", [
          seg("Pictures change", [["once", "With the scroll, once"], ["scroll", "With the scroll, always"], ["manual", "Only with the slider"]], pm2, function (v) {
            S.refocus = "seg-Pictures change-" + v;
            act("picture sequence: " + v, function (x) { if (v === "once") delete x.play; else x.play = v; });
          }),
          h("p", { class: "ias2de-hint", text: pm2 === "once" ? "Scrolling down plays the pictures once. When readers reach the end or scroll back up, it stops and shows a slider they move themselves."
            : pm2 === "scroll" ? "The pictures follow the scroll every time, down and up." : "The pictures stay put; readers drag the slider." }),
        ]));
        sd.appendChild(group("Block", [
          textF("What the pictures show (alt text)", "sc-alt", D, "alt", { required: "Needed: describe the sequence, e.g. “The glacier from 1990 to 2024”.", area: true, rows: 2, label: "alt text" }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  /* ── layers ── */
  ED.layers = {
    hint: "Pictures stacked from far (first) to near (last). Near layers move more as readers scroll. Use pictures with transparent parts (PNG/WebP) for the front layers.",
    render: function (d, st, side) {
      var ls = arr(d.layers);
      selOf(ls.length);
      var wrap = h("div", { class: "ias2de-picstage is-col" });
      var stack = h("div", { class: "ias2de-ly" });
      ls.forEach(function (l, i) { if (l && l.src) stack.appendChild(h("img", { src: l.src, alt: "", "data-depth": String(clamp(num(l.depth, 0), 0, 2)), style: "z-index:" + (i + 1) + (i === S.sel ? ";outline:3px solid #2E8C99;outline-offset:-3px" : "") })); });
      if (d.text) stack.appendChild(h("div", { class: "ias2de-lytext", text: plain(d.text) }));
      if (!ls.length) stack.appendChild(h("p", { class: "ias2de-empty", text: "No layers yet: add pictures on the right or drop files here." }));
      wrap.appendChild(stack);
      var rg = h("input", { type: "range", min: "-100", max: "100", value: "0", "aria-label": "Try scrolling (preview only)", class: "ias2de-range", "data-fk": "ly-try" });
      rg.addEventListener("input", function () { var o = +rg.value; stack.querySelectorAll("img").forEach(function (im) { im.style.transform = "translateY(" + (o * 0.4 * num(im.getAttribute("data-depth"), 0)) + "px)"; }); });
      wrap.appendChild(h("label", { class: "ias2de-row2" }, [h("span", { text: "Try scrolling:" }), rg]));
      st.appendChild(wrap);
      dropTarget(wrap, addLayer, true);
      function addLayer(u) { act("add layer", function (x) { if (!Array.isArray(x.layers)) x.layers = []; x.layers.push({ src: u, depth: x.layers.length ? 1 : 0 }); S.sel = x.layers.length - 1; }); }
      S.light = null;
      S.renderSide = function (sd) {
        var dd = D(), l = arr(dd.layers)[S.sel];
        sd.appendChild(listBox({
          title: "Layers (far → near)", kind: "Layer", items: arr(dd.layers), sel: S.sel, fk: "layers", min: 1,
          label: function (x, i) { return (i === 0 ? "Far: " : "") + "depth " + clamp(num(x && x.depth, 0), 0, 2); },
          thumb: function (x) { return x && x.src; },
          onSel: function (i) { S.sel = i; S.refocus = "layers-sel-" + i; render(); },
          onMove: function (a, b) { act("change layer order", function (x) { moveItem(x.layers, a, b); S.sel = b; }); },
          onDel: function (i) { act("remove layer", function (x) { x.layers.splice(i, 1); S.sel = Math.max(0, Math.min(i, x.layers.length - 1)); }); },
          onAdd: function () { pickImages(addLayer, true); }, addLabel: "Add layer pictures…",
        }));
        if (l) {
          sd.appendChild(group("Layer " + (S.sel + 1), [
            btn("Replace this picture…", function () { pickImages(function (u) { act("replace layer picture", function (x) { x.layers[S.sel].src = u; }); }); }, { class: "ias2de-btn is-strong", "data-fk": "ly-replace" }),
            numF("Depth (0 = far and still, 1 = near, 2 = very near)", "ly-depth", clamp(num(l.depth, 0), 0, 2), 0, 2, function (v) { D().layers[S.sel].depth = Math.round(v * 100) / 100; }, { label: "layer depth" }),
          ]));
        }
        sd.appendChild(group("Block", [
          textF("Text over the picture", "ly-text", D, "text", { area: true, rows: 3, label: "text", dropEmpty: true }),
          textF("Picture description (alt text)", "ly-alt", D, "alt", { required: "Needed: describe the whole scene for readers who can't see it.", area: true, rows: 2, label: "alt text" }),
          captionF(dd),
        ]));
      };
      S.renderSide(side);
    },
  };

  /* ── method ("How we did this") ── */
  ED.method = {
    hint: "Tell readers how you reported this: documents and data you used, who you talked to, what the numbers can and can't show. It shows as a box in small type.",
    render: function (d, st, side) {
      var box = h("div", { class: "ias2de-prev", "aria-hidden": "true" });
      st.appendChild(h("div", { class: "ias2de-picstage is-prev" }, [h("p", { class: "ias2de-hint", text: "Preview" }), box]));
      S.light = function () { var dd = D(); if (!dd || !IAS.blocks2d) return; try { box.innerHTML = IAS.blocks2d.renderBody({ type: "article", title: (sec() || {}).title || "", content: "", layout: "ias2d", data: dd }, 900); } catch (e) { box.textContent = ""; } };
      S.light();
      S.renderSide = function (sd) {
        sd.appendChild(group("Text", [textF("How you reported it", "me-text", D, "text", { area: true, rows: 8, label: "methodology text" })]));
      };
      S.renderSide(side);
    },
  };

  /* ───────────────────────── frame (dialog) ───────────────────────── */
  var CSS_LINK = "ias-2d-blocks.css";
  function ensureCss() {
    if (!document.querySelector('link[href^="' + CSS_LINK + '"]')) document.head.appendChild(h("link", { rel: "stylesheet", href: CSS_LINK }));
    if (!document.querySelector('link[href^="ias-2d-editor.css"]')) document.head.appendChild(h("link", { rel: "stylesheet", href: "ias-2d-editor.css?v=2026-12-19m" }));
  }
  function build() {
    if (R) return R;
    R = {};
    R.root = h("div", { class: "ias2de ias-safety-ui", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias2de-title", "aria-describedby": "ias2de-hint", hidden: true });
    var dlg = h("div", { class: "ias2de-dlg" });
    R.title = h("h2", { id: "ias2de-title", text: "Edit" });
    R.hint = h("p", { id: "ias2de-hint", class: "ias2de-top-hint" });
    R.undo = btn("Undo", function () { flushPend(); IAS.history && IAS.history.undo(); }, { class: "ias2de-btn", "data-fk": "undo", title: "Undo (" + (isMac ? "⌘Z" : "Ctrl+Z") + ")" });
    R.redo = btn("Redo", function () { flushPend(); IAS.history && IAS.history.redo(); }, { class: "ias2de-btn", "data-fk": "redo", title: "Redo (" + (isMac ? "⇧⌘Z" : "Ctrl+Y") + ")" });
    R.done = btn("Done", function () { close(); }, { class: "ias2de-btn is-primary", "data-fk": "done", "aria-label": "Done: close the block editor" });
    var icon = h("span", { class: "ias2de-icon", "aria-hidden": "true" });
    R.head = h("header", { class: "ias2de-head" }, [icon, h("div", { class: "ias2de-titles" }, [R.title, R.hint]), h("div", { class: "ias2de-tools" }, [R.undo, R.redo, R.done])]);
    R.stage = h("div", { class: "ias2de-stage" });
    R.side = h("div", { class: "ias2de-side", role: "region", "aria-label": "Block settings" });
    R.main = h("div", { class: "ias2de-main" }, [R.stage, R.side]);
    R.foot = h("p", { class: "ias2de-foot", text: "Changes go into the article right away; Undo takes them back one at a time. Press Save in the section dialog (or the project) as usual." });
    R.live = h("div", { class: "ias2de-sr", "aria-live": "polite" });
    R.file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml", hidden: true, class: "ias2de-file" });
    R.file.addEventListener("change", function () {
      var raw = R.file.__raw;
      R.file.__raw = null;
      if (raw) { raw(R.file.files && R.file.files[0]); return; }
      var cb = R.file.__cb; if (cb) takeFiles(R.file.multiple ? R.file.files : [R.file.files[0]], cb);
    });
    R.file.accept = "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml,.svg";
    dlg.appendChild(R.head);
    dlg.appendChild(R.main);
    dlg.appendChild(R.foot);
    R.root.appendChild(dlg);
    R.root.appendChild(R.live);
    R.root.appendChild(R.file);
    R.root.addEventListener("dragover", function (e) { if (hasFiles(e)) e.preventDefault(); }); // a missed drop never opens the file in the tab
    R.root.addEventListener("drop", function (e) { if (hasFiles(e)) { e.preventDefault(); notify("Drop the picture on the picture area or on a picture field.", "info"); } });
    document.body.appendChild(R.root);
    W.addEventListener("ias:history", onHistory);
    return R;
  }
  function renderTools() {
    if (!R) return;
    var st = IAS.history && IAS.history.state ? IAS.history.state() : null;
    var mine = function (l) { return /^2D block:/.test(l || ""); };
    R.undo.disabled = !(st && st.canUndo && mine(st.undoLabel));
    R.redo.disabled = !(st && st.canRedo && mine(st.redoLabel));
    R.undo.title = st && st.undoLabel && mine(st.undoLabel) ? "Undo: " + st.undoLabel.replace(/^2D block:\s*/, "") : "Undo (" + (isMac ? "⌘Z" : "Ctrl+Z") + ")";
    R.redo.title = st && st.redoLabel && mine(st.redoLabel) ? "Redo: " + st.redoLabel.replace(/^2D block:\s*/, "") : "Redo";
  }
  function focusKey() {
    var a = document.activeElement;
    if (!a || !R.root.contains(a) || !a.getAttribute("data-fk")) return null;
    var k = { fk: a.getAttribute("data-fk") };
    try { if (typeof a.selectionStart === "number") { k.s = a.selectionStart; k.e = a.selectionEnd; } } catch (e) {}
    return k;
  }
  function restoreFocus(k) {
    var want = S.refocus ? { fk: S.refocus } : k;
    S.refocus = null;
    if (!want) return;
    var el = R.root.querySelector('[data-fk="' + String(want.fk).replace(/["\\]/g, "") + '"]');
    if (!el) { S.lateFocus = want.fk; return; }
    try { el.focus({ preventScroll: false }); if (want.s != null && typeof el.setSelectionRange === "function") el.setSelectionRange(want.s, want.e); } catch (e) {}
  }
  function render() {
    if (!S.open || !R) return;
    var d = D();
    if (!d) return;
    var k = focusKey(), scroll = R.side.scrollTop;
    var ed = ED[S.block];
    var plainName = (IAS.blocks2d && ((IAS.blocks2d.listNames || {})[S.block] || IAS.blocks2d.labels[S.block])) || "part";
    R.title.textContent = "Edit " + plainName.toLowerCase(); // "Edit chart", "Edit map", "Edit zoomed picture"
    R.hint.textContent = ed.hint;
    R.stage.textContent = "";
    R.side.textContent = "";
    S.light = null;
    S.renderSide = null;
    R.root.setAttribute("data-block", S.block);
    ed.render(d, R.stage, R.side);
    // A5: the section title (the heading readers see above this part, e.g. "[Timeline title]") at the top
    // of every block editor; the chart has it in its own "Chart" group
    if (S.block !== "chartSteps" && S.renderSide) {
      var rs0 = S.renderSide;
      S.renderSide = function (sd) { sd.appendChild(titleGroup()); rs0(sd); };
      R.side.insertBefore(titleGroup(), R.side.firstChild);
    }
    R.side.scrollTop = scroll;
    renderTools();
    restoreFocus(k);
  }
  function titleGroup() {
    return group("Section title", [textF(S.block === "method" ? "Heading of the box" : "Heading above this part", "sec-title", sec, "title", { label: "section title", max: 160, hint: "Readers see it as the heading of this part. Leave it empty for no heading." })], "ias2de-titleg");
  }
  // side panel only (keeps the stage, e.g. while dragging on it)
  function renderSideOnly(keepFocus) {
    if (!S.renderSide) return;
    var k = keepFocus ? focusKey() : null, scroll = R.side.scrollTop;
    R.side.textContent = "";
    S.renderSide(R.side);
    R.side.scrollTop = scroll;
    if (k) restoreFocus(k);
  }

  function onHistory() {
    renderTools();
    if (S.committing) return;
    if (S.modalIdx >= 0) fixModal();
    if (!S.open) return;
    if (!sec()) { notify("That block is no longer in the article (undone). The editor closed.", "info"); close(); return; }
    render();
  }
  function modalEl() { return document.getElementById("article-section-modal"); }
  // the studio's restore sets articleStructure.currentEditIndex = -1; the open section dialog must keep its section
  function fixModal() {
    var m = modalEl(), a = sections();
    if (!m || !m.classList.contains("active") || !a) { S.modalIdx = -1; return; }
    var s = a[S.modalIdx];
    if (!s || s.layout !== "ias2d") return;
    try { if (articleStructure.currentEditIndex !== S.modalIdx) articleStructure.currentEditIndex = S.modalIdx; } catch (e) {} // eslint-disable-line no-undef
    if (!S.open) refillModal();
  }
  function formAnim(s) {
    try { var t = clone(s); W.IAS_ANIMATE.readModal("article", t); return { has: true, anim: t.anim }; } catch (e) { return { has: false }; }
  }
  // the section dialog's text fields must show the current data (its Save writes them back)
  function refillModal() {
    var A = W.IAS_ANIMATE, a = sections(), s = a && a[S.modalIdx];
    if (!A || !A.fillModal || !s) return;
    var fa = formAnim(s), tmp = Object.assign({}, s);
    if (fa.has) { if (fa.anim) tmp.anim = fa.anim; else delete tmp.anim; }
    try { A.fillModal("article", tmp); } catch (e) { console.warn("[IAS.blocks2dEditor] refill", e); }
  }
  function same(a, b) {
    var rep = function (k, v) { return v === "" ? undefined : v; };
    return JSON.stringify(a, rep) === JSON.stringify(b, rep);
  }

  function open(index, opts) {
    opts = opts || {};
    var a = sections(), s = a && a[index];
    var names = (IAS.blocks2d && (IAS.blocks2d.allNames || IAS.blocks2d.names)) || [];
    if (!s || s.layout !== "ias2d" || !s.data || names.indexOf(s.data.block) < 0) { notify("This section is not an interactive 2D block.", "warning"); return false; }
    ensureCss();
    build();
    if (S.open) close();
    S.idx = index;
    S.block = s.data.block;
    S.sel = 0;
    S.part = "";
    S.view = "desktop";
    S.session++;
    var m = modalEl();
    S.fromModal = !!(opts.fromModal && m && m.classList.contains("active"));
    if (S.fromModal) {
      S.modalIdx = index;
      // texts already typed in the section dialog count
      try {
        var t = clone(s);
        W.IAS_ANIMATE.readModal("article", t);
        if (t.layout === "ias2d" && t.data && t.data.block === s.data.block && !same(t.data, s.data)) { s.data = t.data; commit("texts from the section dialog"); }
      } catch (e) {}
    }
    // C1: a chart whose steps all hold the same table gets one table for the chart (renders the same, no undo step)
    if (s.data.block === "chartSteps") { try { var mx0 = chartMixed(s.data); if (mx0 && mx0.same) unifyChart(s.data, 0); } catch (e) {} }
    S.open = true;
    S.prevFocus = document.activeElement;
    R.root.hidden = false;
    document.documentElement.classList.add("ias2de-lock");
    render();
    setTimeout(function () { if (S.open) { var f = R.side.querySelector("button, input, select, textarea"); (f || R.done).focus({ preventScroll: true }); } }, 30);
    return true;
  }
  function close() {
    if (!R || !S.open) return;
    flushPend();
    if (S.play) { clearInterval(S.play); S.play = 0; }
    S.open = false;
    S.session++;
    R.root.hidden = true;
    R.stage.textContent = "";
    R.side.textContent = "";
    document.documentElement.classList.remove("ias2de-lock");
    if (S.fromModal) refillModal();
    var pf = S.prevFocus;
    S.prevFocus = null;
    if (pf && document.contains(pf)) { try { pf.focus({ preventScroll: true }); } catch (e) {} }
    else { var b = modalEl() && modalEl().querySelector(".ias2d-ed-open"); if (b) b.focus({ preventScroll: true }); }
  }

  // Keys. Registered in <head> before ias-story.js, so this runs first. Inside the editor every key
  // goes to the editor's own handlers (element.__key) and never reaches the studio's shortcuts
  // (Escape closing the section dialog, Delete deleting a 3D object, Space playing the preview…).
  W.addEventListener("keydown", function (e) {
    if (!S.open || !R || e.isComposing || e.defaultPrevented) return;
    var t = e.target, inside = R.root.contains(t), typing = isTyping(t);
    var mod = isMac ? e.metaKey : e.ctrlKey, k = e.key || "", lower = k.length === 1 ? k.toLowerCase() : k;
    if (k === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (t && t.tagName === "SELECT") return;
      close();
      return;
    }
    if (mod && !e.altKey && (lower === "z" || lower === "y")) {
      e.stopImmediatePropagation();
      if (typing && !/^(SELECT)$/.test(t.tagName)) return; // text undo inside the field
      e.preventDefault();
      flushPend();
      if (lower === "y" || e.shiftKey) IAS.history && IAS.history.redo();
      else IAS.history && IAS.history.undo();
      return;
    }
    if (mod && lower === "s") return; // save the project: let the studio handle it
    if (k === "Tab") { // keep the focus inside the dialog
      var f = Array.prototype.filter.call(R.root.querySelectorAll('button:not([disabled]), input:not([type=hidden]):not([hidden]), select, textarea, summary, [tabindex="0"]'), function (x) { return x.offsetParent !== null || x === document.activeElement; });
      if (f.length) {
        var i = f.indexOf(document.activeElement);
        if (!inside || (e.shiftKey && i <= 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
      }
      e.stopImmediatePropagation();
      return;
    }
    if (!inside) { if (!mod) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    e.stopImmediatePropagation();
    if (typing) { if (typeof t.__richKey === "function") t.__richKey(e); return; } // ⌘B / ⌘I / ⌘A of a rich text box
    for (var el = t; el && el !== R.root; el = el.parentNode) {
      if (typeof el.__key === "function") {
        if (el.__key(e)) { e.preventDefault(); return; }
        break;
      }
    }
  }, true);

  IAS.blocks2dEditor = {
    open: open,
    close: close,
    isOpen: function () { return S.open; },
    _state: S,
    _savePicture: savePicture,
    // the open section dialog shows section i's current data again (after a change made outside the form)
    _refillModal: function (i) { var keep = S.modalIdx; S.modalIdx = i; try { refillModal(); } finally { S.modalIdx = keep; } },
    _natSize: natSize,
    _parseGrid: parseGrid,
    _parseNum: parseNum,
    _chartPicture: function (kind, i, k) { var a = sections(), x = a && a[i]; return chartPicture(kind, x && x.data, k | 0); },
    _unifyChart: unifyChart,
    _chartPage: function (i, k) { var keep = S.idx, kb = S.block, a = sections(); S.idx = i; S.block = a[i] && a[i].data && a[i].data.block; try { return chartPage(a[i].data, k | 0); } finally { S.idx = keep; S.block = kb; } },
  };
})();

/* ═══════════════════════ IAS.pictures2d — every picture of a 2D article, one simple way ═══════════════════════
 * In a 2D article (articleStructure.articleMode === "2d"), with the Reader preview's Edit mode on:
 *   - clicking a picture in the preview (or its "Replace this picture" label, or Enter on that label)
 *     opens a small toolbar next to it: Replace picture (file picker; drag-and-drop and paste work too),
 *     Pick from library (pictures already in this article + this session's uploads),
 *     Caption & credit, Alt text, Remove;
 *   - dropping a picture file on any picture in the preview replaces it;
 *   - pictures that came with the template carry a "Replace this picture" label (preview only, never
 *     exported). Template pictures are remembered per section at template time: section.iasTplPics =
 *     [fingerprints of the template's pictures]; a picture stops being a placeholder once replaced.
 * Covered pictures ("slots", see slotsOf): title card (tc.media), closing (closingMedia), pictures in
 * section text (<img>), sticky split (media + step pictures), gallery strip items, before/after layout,
 * and the 2D blocks zoomPan, hotspots, mapRoute (own picture or the template's map), beforeAfter,
 * timeline event pictures, scrubber frames, layers. Every change: sanitized (IAS.sanitizeData /
 * IAS.sanitizeHTML), one undo step (IAS.history.capture "Picture: …"), preview refresh.
 * Pictures are saved like the block editor's: /api/upload → uploads/… with the studio server, else a
 * data: URL inside the project (JPEG/PNG re-encoded to WebP ≤ 1600 px when smaller).
 *   IAS.pictures2d.slots() / slotsOf(section, index) / isPlaceholder(section, src) / stamp()
 *   IAS.pictures2d.open(sectionIndex, slotKey) / close()   the toolbar (anchored in the preview)
 *   IAS.pictures2d.panel("library", host, {current, onPick})   used by the block editor too
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.pictures2d) return;

  /* ── helpers ── */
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
  function arr(v) { return Array.isArray(v) ? v : []; }
  function secs() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  // The toolbar works in every article (it was made for 2D articles, whose pictures are all flat);
  // 3D scene sections are not pictures and are never touched.
  function is2D() { try { return !!articleStructure; } catch (e) { return false; } } // eslint-disable-line no-undef
  // a small toast (does not block the page); the studio's centred notice only as a fallback
  function notify(msg, kind) {
    if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
    else if (typeof W.showNotification === "function") W.showNotification(msg, kind || "info");
  }
  var isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform || "");
  var UNDO = isMac ? "⌘Z" : "Ctrl+Z";
  function plain(s) { var d = document.createElement("div"); d.innerHTML = String(s == null ? "" : s); return (d.textContent || "").replace(/\s+/g, " ").trim(); }
  function okUrl(u) {
    u = String(u || "").trim();
    if (!u) return false;
    var m = /^([a-z][a-z0-9+.\-]*):/i.exec(u.replace(/[\u0000- ]/g, ""));
    if (!m) return !/^\/\//.test(u);
    var sc = m[1].toLowerCase();
    return sc === "http" || sc === "https" || (sc === "data" && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i.test(u));
  }

  /* ── template pictures (placeholders) ── */
  var fpMemo = new Map();
  function fp(src) {
    src = String(src || "");
    if (fpMemo.has(src)) return fpMemo.get(src);
    var x = 5381;
    for (var i = 0; i < src.length; i++) x = ((x << 5) + x + src.charCodeAt(i)) | 0;
    var r = (x >>> 0).toString(36) + "." + src.length.toString(36);
    if (fpMemo.size > 400) fpMemo.clear();
    fpMemo.set(src, r);
    return r;
  }
  function isPlaceholder(s, src) {
    if (!s || !src) return false;
    if (isSample(src)) return true; // a sample picture from the library
    if (Array.isArray(s.iasTplPics)) return s.iasTplPics.indexOf(fp(src)) >= 0;
    return /(^|\/)templates\/[^/]+\//.test(String(src)); // older projects: a template's own asset file
  }
  // remember the template's pictures (called after IAS.templates.apply; again a little later, because
  // the title / closing stills can land after apply() resolves). merge: keep what is already listed.
  // Pictures the user added in this session are never listed.
  function stamp(merge) {
    var mine = recent.map(fp);
    secs().forEach(function (s, i) {
      if (!s) return;
      var list = merge && Array.isArray(s.iasTplPics) ? s.iasTplPics.slice() : [];
      slotsOf(s, i).forEach(function (x) { var f = x.src ? fp(x.src) : ""; if (f && list.indexOf(f) < 0 && mine.indexOf(f) < 0) list.push(f); });
      s.iasTplPics = list;
    });
  }

  /* ── caption + credit, for renderers that print one caption line (title card, closing, gallery, before/after) ── */
  function joinCap(cap, cred) { cap = String(cap || "").trim(); cred = String(cred || "").trim(); return cap && cred ? cap + " " + cred : cap || cred; }
  function splitCap(line, cred) {
    line = String(line || ""); cred = String(cred || "").trim();
    if (cred && line.slice(-cred.length) === cred) return { caption: line.slice(0, line.length - cred.length).trim(), credit: cred };
    return { caption: line, credit: "" };
  }
  // one placeholder split in two ("[Caption. Photo: name / organisation]" → "[Caption." + "Photo: …]"):
  // each box gets a whole placeholder, so a click selects it (ias-check.js phSelect)
  function phPair(o) {
    var c = o.caption, r = o.credit;
    if (/^\s*\[[^\]]*$/.test(c) && /^[^\[]*\]\s*$/.test(r)) { o.caption = c.replace(/\s+$/, "") + "]"; o.credit = "[" + r.replace(/^\s+/, ""); }
    return o;
  }
  // object o (media / item) holding caption (display line) + credit
  function joinedCap(get) {
    return {
      get: function () { var o = get() || {}; return phPair(splitCap(o.caption, o.credit)); },
      set: function (cap, cred) { var o = get(); if (!o) return; o.caption = joinCap(cap, cred); if (cred) o.credit = cred; else delete o.credit; },
    };
  }
  // 2D blocks render caption and credit themselves (ias-2d-blocks.js)
  function blockCap(d) {
    return {
      get: function () { return { caption: d.caption || "", credit: d.credit || "" }; },
      set: function (cap, cred) { if (cap) d.caption = cap; else delete d.caption; if (cred) d.credit = cred; else delete d.credit; },
      under: "block",
    };
  }

  /* ── slots: every picture of a section ── */
  // slot = {sec, key, label, src, srcPhone?, sel?, alt(), setAlt(v), cap: {get(), set(c, cr)} | null,
  //         set(url), remove() | null, why (no remove), part: "data"|"tc"|"closing"|"content"}
  // title card (s.tc.media) and closing (s.closingMedia): {type:"image"|…, src, alt, caption, credit}
  function mediaSlot(s, i, key, label, sel) {
    var get = function () { return key === "tc" ? (s.tc || {}).media : s.closingMedia; };
    var put = function (m) { if (key === "tc") { s.tc = s.tc || { mode: "overlay" }; s.tc.media = m; } else s.closingMedia = m; };
    var m = get() || {};
    var src = m.type === "image" ? m.src || "" : "";
    // "auto" / scene still: a picture still shows (made from the scene or the first picture), so the menu says
    // Replace and Remove works (Remove sets "none")
    if (!src && m.type && m.type !== "none") {
      try {
        var r = IAS.articleDesign && IAS.articleDesign.resolveMedia ? IAS.articleDesign.resolveMedia(m, key === "tc" ? "title" : "closing") : null;
        if (r && r.type === "image" && r.src) src = r.src;
      } catch (e) {}
    }
    return {
      sec: i, key: key, label: label, src: src, sel: sel, part: key,
      alt: function () { return (get() || {}).alt || ""; },
      setAlt: function (v) { var o = get(); if (!o) { o = { type: "none" }; put(o); } o.alt = v; },
      cap: joinedCap(get),
      focus: function () { var o = get(); return o && o.type === "image" ? readFocus(o.focus) : null; },
      setFocus: m.type === "image" ? function (x, y) { putFocus(get(), "focus", x, y); } : null,
      noFocus: "Set the focus point once a picture of your own is here.",
      set: function (u) { var o = get() && get().type === "image" ? get() : {}; var n = { type: "image", src: u, alt: o.alt || "", caption: o.caption || "" }; if (o.credit) n.credit = o.credit; put(n); },
      remove: src ? function () { put({ type: "none" }); } : null,
      why: "There is no picture here yet.",
    };
  }
  function contentDoc(s) {
    var t = document.createElement("template");
    t.innerHTML = String(s.content || "");
    return t;
  }
  function contentSlots(s, i) {
    var out = [], html = String(s.content || "");
    if (html.indexOf("<img") < 0) return out;
    var t = contentDoc(s);
    Array.prototype.forEach.call(t.content.querySelectorAll("img"), function (im, k) {
      var edit = function (fn) { var t2 = contentDoc(s), el = t2.content.querySelectorAll("img")[k]; if (!el) return; fn(el, t2); s.content = IAS.sanitizeHTML ? IAS.sanitizeHTML(t2.innerHTML) : t2.innerHTML; };
      out.push({
        sec: i, key: "img:" + k, label: "Picture in the text", src: im.getAttribute("src") || "", part: "content",
        alt: function () { var t2 = contentDoc(s), el = t2.content.querySelectorAll("img")[k]; return el ? el.getAttribute("alt") || "" : ""; },
        setAlt: function (v) { edit(function (el) { el.setAttribute("alt", v); }); },
        cap: {
          get: function () {
            var t2 = contentDoc(s), el = t2.content.querySelectorAll("img")[k], fig = el && el.closest("figure"), fc = fig && fig.querySelector("figcaption");
            if (!fc) { // a caption written as the italic line right under the picture (how Picture sections are made)
              var host = fig || (el && el.parentNode && el.parentNode.tagName === "P" ? el.parentNode : el), ln = host && host.nextElementSibling;
              if (ln && ln.tagName === "P" && ln.querySelector("em") && !ln.querySelector("img") && ln.textContent.trim() === ln.querySelector("em").textContent.trim()) {
                var x0 = ln.textContent.trim(), m0 = /^(.*?)\s*((?:Photo|Picture|Image|Credit|Graphic|Map)s?\s*:.*)$/i.exec(x0);
                return phPair(m0 ? { caption: m0[1], credit: m0[2] } : { caption: x0, credit: "" });
              }
              return { caption: "", credit: "" };
            }
            var cr = fc.querySelector("small.ias-credit"), credit = cr ? cr.textContent.trim() : "";
            if (cr) cr.remove();
            return { caption: fc.textContent.trim(), credit: credit };
          },
          set: function (cap, cred) {
            edit(function (el, t2) {
              var fig = el.closest("figure");
              if (!fig) { fig = t2.content.ownerDocument.createElement("figure"); var top = el.parentNode && el.parentNode.tagName === "P" && el.parentNode.textContent.trim() === "" ? el.parentNode : el; top.parentNode.insertBefore(fig, top); fig.appendChild(el); if (top !== el) top.remove(); }
              var fc = fig.querySelector("figcaption");
              if (!cap && !cred) { if (fc) fc.remove(); return; }
              if (!fc) { fc = t2.content.ownerDocument.createElement("figcaption"); fig.appendChild(fc); }
              // the old italic caption line under the picture ("[Caption. Photo: name / organisation]" from a new
              // Picture section, or a typed one) is replaced by the real caption: remove it (P1 hand-off: Visuals "1 left")
              var nx = fig.nextElementSibling;
              if (nx && nx.tagName === "P" && nx.querySelector("em") && !nx.querySelector("img") && nx.textContent.trim() === nx.querySelector("em").textContent.trim()) nx.remove();
              fc.textContent = cap;
              if (cred) { var sm = t2.content.ownerDocument.createElement("small"); sm.className = "ias-credit"; sm.textContent = cred; if (cap) fc.appendChild(t2.content.ownerDocument.createTextNode(" ")); fc.appendChild(sm); }
            });
          },
        },
        focus: function () { var t2 = contentDoc(s), el = t2.content.querySelectorAll("img")[k], m2 = el && /object-position:\s*([\d.]+)%\s+([\d.]+)%/i.exec(el.getAttribute("style") || ""); return m2 ? { x: +m2[1] / 100, y: +m2[2] / 100 } : null; },
        setFocus: function (x, y) {
          edit(function (el) {
            var st = String(el.getAttribute("style") || "").replace(/object-position:[^;]*;?/gi, "").trim();
            if (!(Math.abs(x - 0.5) < 0.005 && Math.abs(y - 0.5) < 0.005)) st = "object-position:" + fpct(x) + "% " + fpct(y) + "%" + (st ? ";" + st : "");
            if (st) el.setAttribute("style", st); else el.removeAttribute("style");
          });
        },
        set: function (u) { edit(function (el) { el.setAttribute("src", u); el.removeAttribute("srcset"); var st = String(el.getAttribute("style") || "").replace(/object-position:[^;]*;?/gi, "").trim(); if (st) el.setAttribute("style", st); else el.removeAttribute("style"); }); },
        remove: function () { edit(function (el) { var fig = el.closest("figure"); if (fig && fig.querySelectorAll("img").length === 1) fig.remove(); else { var p = el.parentNode; el.remove(); if (p && p.tagName === "P" && !p.textContent.trim() && !p.children.length) p.remove(); } }); },
      });
    });
    return out;
  }
  function slotsOf(s, i) {
    var out = [];
    if (!s || s.type !== "article") return out;
    if (s.iasTitleCard && s.tc) out.push(mediaSlot(s, i, "tc", "Title picture", ".ias-tc-media img"));
    if (s.iasClosing) out.push(mediaSlot(s, i, "closing", "Closing picture", ".ias-closing-media img"));
    out = out.concat(contentSlots(s, i));
    var d = s.data;
    if (!d || typeof d !== "object") return out;
    var L = s.layout || "";
    var simple = function (key, label, obj, prop, o) {
      o = o || {};
      return {
        sec: i, key: key, label: label, src: obj[prop] || "", part: "data", sel: o.sel,
        alt: o.alt || function () { return obj.alt || ""; },
        setAlt: o.setAlt || function (v) { obj.alt = v; },
        cap: o.cap === undefined ? blockCap(d) : o.cap,
        set: o.set || function (u) { obj[prop] = u; if (obj && !Array.isArray(obj)) delete obj.focus; },
        remove: o.remove || null,
        why: o.why || "This block needs a picture: replace it instead.",
        // B1: focus point on the picture object itself (a sequence: one for all its frames)
        focus: o.noFocus ? null : function () { return readFocus(Array.isArray(obj) ? d.focus : obj.focus); },
        setFocus: o.noFocus ? null : function (x, y) { if (Array.isArray(obj)) putFocus(d, "focus", x, y); else putFocus(obj, "focus", x, y); },
        noFocus: typeof o.noFocus === "string" ? o.noFocus : null,
      };
    };
    var sideOf = function (key) { if (typeof d[key] === "string") d[key] = { src: d[key] }; if (!d[key] || typeof d[key] !== "object") d[key] = {}; return d[key]; };
    var baSlots = function (cap) {
      ["before", "after"].forEach(function (k) {
        var o = typeof d[k] === "string" ? { src: d[k] } : d[k] || {};
        // B6 (blocks): caption for the block, credit for this picture (an old shared credit moves to the other picture)
        var capK = cap && cap.under === "block" ? {
          under: "block",
          get: function () { return { caption: d.caption || "", credit: sideOf(k).credit || d.credit || "" }; },
          set: function (c0, cr0) {
            if (c0) d.caption = c0; else delete d.caption;
            var other = sideOf(k === "before" ? "after" : "before");
            if (d.credit) { if (!other.credit) other.credit = d.credit; delete d.credit; }
            if (cr0) sideOf(k).credit = cr0; else delete sideOf(k).credit;
          },
        } : cap;
        out.push(simple("ba:" + k, (k === "before" ? "“Before”" : "“After”") + " picture", o, "src", {
          alt: function () { return (typeof d[k] === "object" && d[k] && d[k].alt) || ""; },
          setAlt: function (v) { sideOf(k).alt = v; },
          set: function (u) { sideOf(k).src = u; delete sideOf(k).focus; },
          cap: capK, why: "A before/after comparison needs both pictures: replace it instead.",
          noFocus: L === "ias2d" && k === "after" ? "Line the After picture up in the block editor (Edit pictures and parts…): size and position." : null,
        }));
        if (L === "ias2d" && k === "after") { out[out.length - 1].focus = null; out[out.length - 1].setFocus = null; }
      });
    };
    if (L === "sticky-split") {
      var m = d.media || {};
      if (m.src || m.url) out.push(simple("split:media", "Picture", m, m.src ? "src" : "url", { cap: null, srcPhone: m.srcPhone,
        set: function (u) { d.media = d.media || {}; d.media.src = u; delete d.media.url; delete d.media.srcPhone; delete d.media.phoneOf; delete d.media.fit; },
        setAlt: function (v) { d.media = d.media || {}; d.media.alt = v; }, why: "This layout needs a picture: replace it instead." }));
      arr(d.steps).forEach(function (st, k) {
        if (!st || typeof st !== "object" || !(st.src || st.url)) return;
        out.push(simple("split:step:" + k, "Picture for step " + (k + 1), st, st.src ? "src" : "url", { cap: null,
          set: function (u) { st.src = u; delete st.url; delete st.srcPhone; delete st.phoneOf; delete st.fit; },
          remove: function () { delete st.src; delete st.url; delete st.alt; delete st.srcPhone; delete st.phoneOf; delete st.fit; } }));
        out[out.length - 1].srcPhone = st.srcPhone;
      });
      if (out.length && m.srcPhone) out.forEach(function (x) { if (x.key === "split:media") x.srcPhone = m.srcPhone; });
    } else if (L === "gallery-strip") {
      arr(d.items).forEach(function (it, k) {
        if (!it || !it.src) return;
        out.push(simple("gal:" + k, "Gallery picture " + (k + 1), it, "src", { cap: joinedCap(function () { return it; }),
          remove: function () { if (arr(d.items).length <= 1) return false; d.items.splice(d.items.indexOf(it), 1); } }));
      });
    } else if (L === "before-after") {
      baSlots(joinedCap(function () { return d; }));
    } else if (L === "ias2d") {
      var b = d.block;
      if (b === "zoomPan" && d.src) out.push(simple("zp", "Zoomed picture", d, "src", { noFocus: "This picture's framing is set per step in the block editor (Edit pictures and parts…)." }));
      else if (b === "hotspots" && d.src) out.push(simple("hs", "Picture with notes", d, "src", { noFocus: "This picture is always shown whole: no focus point needed." }));
      else if (b === "mapRoute" && (d.src || d.svg)) out.push(simple("map", "Map", d, "src", { sel: ".ias2d-map-bg", noFocus: "A map is always shown whole: no focus point needed.",
        set: function (u) { if (d.svg) { d.templateSvg = d.svg; delete d.svg; } d.src = u; delete d.ratio; },
        remove: d.src && d.templateSvg ? function () { d.svg = d.templateSvg; delete d.templateSvg; delete d.src; delete d.ratio; } : null,
        why: "The map needs a background: replace it instead." }));
      else if (b === "beforeAfter") baSlots(blockCap(d));
      else if (b === "timeline") arr(d.events).forEach(function (e, k) {
        if (!e || !e.src) return;
        out.push(simple("tl:" + k, "Picture for “" + (plain(e.title || e.when) || "event " + (k + 1)) + "”", e, "src", {
          remove: function () { delete e.src; delete e.alt; } }));
      });
      else if (b === "scrubber") arr(d.frames).forEach(function (f, k) {
        if (!f) return;
        out.push(simple("sc:" + k, "Picture " + (k + 1) + " of the sequence", d.frames, k, {
          alt: function () { return d.alt || ""; }, setAlt: function (v) { d.alt = v; },
          set: function (u) { d.frames[k] = u; },
          remove: function () { if (arr(d.frames).length <= 1) return false; d.frames.splice(k, 1); if (Array.isArray(d.labels)) d.labels.splice(k, 1); },
          why: "Keep at least one picture." }));
      });
      else if (b === "layers") arr(d.layers).forEach(function (l, k) {
        if (!l || !l.src) return;
        out.push(simple("ly:" + k, "Layer " + (k + 1) + " picture", l, "src", {
          alt: function () { return d.alt || ""; }, setAlt: function (v) { d.alt = v; },
          remove: function () { if (arr(d.layers).length <= 1) return false; d.layers.splice(k, 1); },
          why: "Keep at least one layer." }));
      });
    }
    out.forEach(function (x) { if (x.src && typeof x.src !== "string") x.src = ""; });
    return out;
  }
  function allSlots() {
    var out = [];
    secs().forEach(function (s, i) { out = out.concat(slotsOf(s, i)); });
    return out;
  }
  function slotFor(i, key) {
    if (key === "qed") return edSlot(i);
    return slotsOf(secs()[i], i).filter(function (x) { return x.key === key; })[0] || null;
  }

  /* ── a picture inside the open section dialog's text editor (Quill): key "qed" ──
   * The dialog edits a working copy (saved with Save), so these changes go into the editor, not into
   * articleStructure. Caption = the italic line right under the picture (how new Picture sections are made). */
  var ED = { img: null };
  function edQuill() { try { return typeof articleSectionQuill !== "undefined" ? articleSectionQuill : null; } catch (e) { return null; } } // eslint-disable-line no-undef
  function edCapLine(img) {
    var p = img && img.closest ? img.closest("p, h1, h2, h3, li") : null, n = p && p.nextElementSibling;
    return n && n.tagName === "P" && n.querySelector("em") && !n.querySelector("img") && n.textContent.trim() === (n.querySelector("em").textContent || "").trim() ? n : null;
  }
  function edIndex(q, node) { try { var b = W.Quill && W.Quill.find(node); return b && b !== q ? q.getIndex(b) : -1; } catch (e) { return -1; } }
  function edSlot(i) {
    var img = ED.img, q = edQuill();
    if (!img || !img.isConnected || !q || !q.root.contains(img)) return null;
    return {
      sec: i, key: "qed", label: "Picture in the text", src: img.getAttribute("src") || "", part: "editor", ed: true,
      alt: function () { return img.getAttribute("alt") || ""; },
      setAlt: function (v) { img.setAttribute("alt", v); },
      cap: {
        get: function () { var t = edCapLine(img), x = t ? t.textContent.trim() : "", m = /^(.*?)\s*((?:Photo|Picture|Image|Credit|Graphic|Map)s?\s*:.*)$/i.exec(x); return phPair(m ? { caption: m[1], credit: m[2] } : splitCap(x, "")); },
        set: function (cap, cred) {
          var line = joinCap(cap, cred), n = edCapLine(img), ix;
          if (n) {
            ix = edIndex(q, n);
            if (ix < 0) return;
            q.deleteText(ix, Math.max(0, n.textContent.length), "user");
            if (line) q.insertText(ix, line, { italic: true }, "user");
            else q.deleteText(ix, 1, "user"); // the empty line
            return;
          }
          if (!line) return;
          ix = edIndex(q, img);
          if (ix < 0) return;
          var ln = q.getLine(ix)[0], end = ln ? q.getIndex(ln) + ln.length() : ix + 1;
          q.insertText(end, line + "\n", { italic: true }, "user");
        },
      },
      set: function (u) { img.setAttribute("src", u); img.removeAttribute("srcset"); },
      remove: function () { var ix = edIndex(q, img); if (ix < 0) return false; q.deleteText(ix, 1, "user"); ED.img = null; },
    };
  }
  // click (or Enter on) a picture in the section text editor: the same toolbar as in the preview
  document.addEventListener("click", function (e) {
    var img = e.target && e.target.closest ? e.target.closest("#article-section-editor .ql-editor img") : null;
    if (!img || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var i = -1;
    try { i = articleStructure.currentEditIndex; } catch (er) {} // eslint-disable-line no-undef
    if (i == null || i < 0) i = secs().length; // a new section: not saved yet (only the placeholder test uses it)
    ED.img = img;
    open(i, "qed");
  });

  /* ── changes: sanitize, one undo step, refresh ── */
  function change(i, key, label, fn) {
    if (key === "qed") { // section dialog editor: the dialog's Save keeps it (Cancel drops it)
      var es = slotFor(i, key);
      if (!es) { notify("That picture is no longer in the text. Click it again.", "info"); return false; }
      return fn(es, null) !== false;
    }
    var s = secs()[i], sl = slotFor(i, key);
    if (!s || !sl) { notify("That picture changed in the meantime. Try again.", "info"); return false; }
    if (fn(sl, s) === false) return false;
    try {
      if (IAS.sanitizeData) {
        if (s.data && typeof s.data === "object") IAS.sanitizeData(s.data, 0, "data");
        if (s.tc) IAS.sanitizeData(s.tc, 0, "tc");
        if (s.closingMedia) IAS.sanitizeData(s.closingMedia, 0, "closingMedia");
      }
    } catch (e) {}
    try { if (IAS.history && IAS.history.capture) IAS.history.capture("Picture: " + label); } catch (e) {}
    try { if (typeof W.updateSectionsList === "function") W.updateSectionsList(); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    return true;
  }
  // the description to offer after a replace: the one the author wrote stays; a suggestion (library / AI)
  // only fills an empty or placeholder one ("[…]", "placeholder", the samples' own text)
  // alt text typed in the open "Alt text" panel but not saved yet: it counts as the author's text
  function draftAlt() {
    var ta = T.host && T.host.querySelector('[data-kind="alt"] textarea');
    return ta ? ta.value.trim() : "";
  }
  function altFor(old, suggestion) {
    old = String(old || "").trim();
    if (old && !/placeholder|\[[^\]]*\]/i.test(old)) return old;
    return String(suggestion || "").trim();
  }
  var recent = []; // this session's new pictures (for the library)
  function remember(u) { if (u && recent.indexOf(u) < 0) { recent.unshift(u); recent = recent.slice(0, 24); } }
  function replaceWith(i, key, u, how) {
    if (!okUrl(u)) { notify("That picture can't be used.", "warning"); return false; }
    remember(u);
    var ok = change(i, key, how || "replace", function (sl) { sl.set(u); });
    if (ok) notify(key === "qed" ? "Picture replaced. Press Save to keep it." : "Picture replaced. Undo with " + UNDO + ".", "success");
    return ok;
  }
  function saveFile(file) {
    var E = IAS.blocks2dEditor;
    if (!E || !E._savePicture) return Promise.reject(new Error("The picture tools are not loaded."));
    return E._savePicture(file);
  }
  function pictureOf(list) {
    list = Array.prototype.slice.call(list || []);
    for (var k = 0; k < list.length; k++) {
      var it = list[k];
      if (it && it.kind === "file" && /^image\//.test(it.type)) return it.getAsFile();
      if (it && it.name != null && /^image\//.test(it.type || "")) return it;
    }
    return null;
  }

  /* ── panels: library, alt, caption (inside the toolbar, or inside the block editor) ── */
  // Sample pictures: local-news style pictures made for the studio with Z-Image Turbo (Apache-2.0)
  // in ComfyUI on this computer (assets/library/samples, see CREDITS.md there). They are AI-made
  // illustrations, not news photos: clearly placeholders, isPlaceholder() and the Check step flag them.
  var SAMPLE_DIR = "assets/library/samples/";
  var SAMPLES = [["flooded-street", "flooded street"], ["council-meeting", "council chamber"], ["school", "school building"], ["farmers-market", "farmers market"],
    ["road-works", "road works"], ["main-street", "main street shops"], ["bridge-river", "bridge over a river"], ["hospital", "hospital entrance"],
    ["snowstorm", "snow plow in a storm"], ["park-playground", "park and playground"], ["farm-field", "farm and corn field"], ["housing", "new housing under construction"]]
    .map(function (x) { return { src: SAMPLE_DIR + x[0] + ".webp", alt: "Sample picture (AI-made placeholder): " + x[1], name: x[1] }; });
  function isSample(src) { return String(src || "").indexOf(SAMPLE_DIR) >= 0; }
  function libraryList(current) {
    var seen = {}, out = [];
    var add = function (src, alt) { if (!src || !okUrl(src) || seen[src] || isSample(src)) return; seen[src] = 1; out.push({ src: src, alt: alt || "" }); };
    recent.forEach(function (u) { add(u, ""); });
    // placeholders ("Your picture here", template pictures) are not offered: they all look alike
    allSlots().forEach(function (x) { if (!isPlaceholder(secs()[x.sec], x.src)) add(x.src, x.alt()); });
    return out.filter(function (x) { return x.src !== current; });
  }
  function panel(kind, host, o) {
    o = o || {};
    var same = host.firstChild && host.firstChild.getAttribute("data-kind") === kind;
    host.textContent = "";
    if (same) return null; // second click on the same button closes it
    var p = h("div", { class: "ias-pt-panel", "data-kind": kind });
    var close = function () { host.textContent = ""; if (o.onClose) o.onClose(); };
    if (kind === "library") {
      var list = libraryList(o.current);
      p.appendChild(h("p", { class: "ias-pt-ph", text: list.length ? "Your pictures in this article and the ones you added. Choose one:" : "No pictures of your own in this article yet (placeholders are not listed). Try a sample below, or use “" + (o.fileLabel || "Replace picture") + "” to add your own." }));
      // A4: every picture carries its name under it (bigger thumbnails), and a search box filters them
      var cell = function (x, k, grid) {
        var nm = x.name || (x.alt ? x.alt.replace(/^Sample picture \(AI-made placeholder\):\s*/i, "") : "") || "Picture " + (k + 1);
        var b = h("button", { type: "button", class: "ias-pt-cell", role: "listitem", title: x.alt || nm, "data-name": (nm + " " + (x.alt || "")).toLowerCase(), "aria-label": "Use " + (x.alt ? "“" + x.alt.slice(0, 80) + "”" : nm) }, [
          h("span", { class: "ias-pt-cimg" }, [h("img", { src: x.src, alt: "", loading: "lazy" })]),
          h("span", { class: "ias-pt-cname", text: nm, "aria-hidden": "true" }),
        ]);
        b.addEventListener("click", function () { close(); o.onPick(x.src, x.alt); });
        grid.appendChild(b);
      };
      var q = h("input", { type: "search", class: "ias-pt-in ias-pt-search", placeholder: "Search pictures, e.g. snow, school, road", "aria-label": "Search the pictures" });
      var none = h("p", { class: "ias-pt-ph ias-pt-none", hidden: true, text: "No picture with that word." });
      q.addEventListener("input", function () {
        var w = q.value.trim().toLowerCase(), shown = 0;
        p.querySelectorAll(".ias-pt-cell").forEach(function (c) { var on = !w || (c.getAttribute("data-name") || "").indexOf(w) >= 0; c.hidden = !on; if (on) shown++; });
        none.hidden = !!shown || !w;
      });
      q.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); var c = p.querySelector(".ias-pt-cell:not([hidden])"); if (c) c.focus(); } });
      p.appendChild(q);
      p.appendChild(none);
      var grid = h("div", { class: "ias-pt-grid", role: "list", "aria-label": "Pictures in this article" });
      list.forEach(function (x, k) { cell(x, k, grid); });
      if (list.length) p.appendChild(grid);
      // sample pictures (files already in the studio, no download): to try things out; Check lists them as placeholders
      var smp = SAMPLES.filter(function (x) { return x.src !== o.current; });
      p.appendChild(h("p", { class: "ias-pt-ph ias-pt-smp", text: "Sample pictures: placeholders to try things out. Replace them with your own before you publish." }));
      var g2 = h("div", { class: "ias-pt-grid ias-pt-grid--smp", role: "list", "aria-label": "Sample pictures (placeholders)" });
      smp.forEach(function (x, k) { cell(x, k, g2); });
      p.appendChild(g2);
    } else if (kind === "alt") {
      var a = h("textarea", { rows: "3", class: "ias-pt-in", "aria-label": "Alt text" });
      a.value = o.value || "";
      var noteEl = o.note ? h("p", { class: "ias-pt-ph is-note", text: o.note }) : null;
      if (noteEl) p.appendChild(noteEl);
      // A8: the "Update the description…" banner changes (in place, same height) once the text no longer is the old one
      var a0 = a.value;
      if (noteEl) a.addEventListener("input", function () { var done = a.value.trim() && a.value !== a0; noteEl.classList.toggle("is-done", !!done); noteEl.textContent = done ? "New description typed: press Save alt text." : o.note; });
      p.appendChild(h("label", { class: "ias-pt-lbl", text: "Alt text: what the picture shows, for readers who can't see it" }));
      p.appendChild(a);
      var save = function () { close(); o.onSave(a.value.trim()); };
      a.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } });
      p.appendChild(h("div", { class: "ias-pt-row" }, [h("button", { type: "button", class: "ias-pt-b is-strong", text: "Save alt text", onclick: save }), h("button", { type: "button", class: "ias-pt-b", text: "Cancel", onclick: close })]));
      setTimeout(function () { a.focus(); a.select(); }, 0);
    } else if (kind === "caption") {
      var c = h("input", { type: "text", class: "ias-pt-in", maxlength: "300", placeholder: "What readers should notice" });
      var cr = h("input", { type: "text", class: "ias-pt-in", maxlength: "120", placeholder: "e.g. Photo: Jane Doe / Agency" });
      c.value = (o.value && o.value.caption) || "";
      cr.value = (o.value && o.value.credit) || "";
      [c, cr].forEach(phSel);
      if (o.note) p.appendChild(h("p", { class: "ias-pt-ph is-tip", text: o.note }));
      var saveC = function () { close(); o.onSave(c.value.trim(), cr.value.trim()); };
      [c, cr].forEach(function (x) { x.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); saveC(); } }); });
      p.appendChild(h("label", { class: "ias-pt-lbl", text: o.under === "block" ? "Caption (under this block)" : "Caption" }));
      p.appendChild(c);
      p.appendChild(h("label", { class: "ias-pt-lbl", text: "Credit" }));
      p.appendChild(cr);
      p.appendChild(h("div", { class: "ias-pt-row" }, [h("button", { type: "button", class: "ias-pt-b is-strong", text: "Save", onclick: saveC }), h("button", { type: "button", class: "ias-pt-b", text: "Cancel", onclick: close })]));
      setTimeout(function () { c.focus(); }, 0);
    } else if (kind === "focus") {
      focusPanel(p, o, close);
    }
    host.appendChild(p);
    return p;
  }

  // A5: a whole "[placeholder]" is selected on the first click / tap / Tab into the field
  function phSel(inp) {
    var fresh = false;
    var pick = function () {
      if (!fresh || document.activeElement !== inp) return;
      fresh = false;
      var m = /\[[^\[\]]{1,200}\]/.exec(inp.value);
      if (m) try { inp.setSelectionRange(m.index, m.index + m[0].length); } catch (e) {}
    };
    inp.addEventListener("focus", function () { fresh = true; setTimeout(pick, 120); });
    inp.addEventListener("pointerup", function () { setTimeout(pick, 0); });
    inp.addEventListener("blur", function () { fresh = false; });
  }

  /* ── B1: focus point (the part of the picture that must stay in view when it is cropped) ──
   * Stored per picture: {x, y} in 0..1 (media.focus, item.focus, before/after side .focus, data.focus of a
   * sequence) or, for a picture in section text, style="object-position: X% Y%" on the <img>. Exports and the
   * Reader preview get object-position from wrapFocus() below (renderArticleSection). */
  function fpct(v) { return Math.round(Math.max(0, Math.min(1, v)) * 1000) / 10; }
  function focusPanel(p, o, close) {
    var f = o.value || { x: 0.5, y: 0.5 }, x = f.x, y = f.y;
    p.appendChild(h("p", { class: "ias-pt-ph", text: "Click the part of the picture that must stay in view: phones and wide screens cut the picture differently." }));
    var stage = h("div", { class: "ias-pt-fstage", tabindex: "0", role: "slider", "aria-label": "Focus point. Arrow keys move it.", "aria-valuetext": "" });
    var im = h("img", { src: o.src, alt: "", draggable: "false" });
    var dot = h("span", { class: "ias-pt-fdot", "aria-hidden": "true" });
    stage.appendChild(im); stage.appendChild(dot);
    var phone = h("div", { class: "ias-pt-fprev is-phone" }, [h("img", { src: o.src, alt: "" })]);
    var desk = h("div", { class: "ias-pt-fprev is-desk" }, [h("img", { src: o.src, alt: "" })]);
    var show = function () {
      dot.style.left = x * 100 + "%"; dot.style.top = y * 100 + "%";
      var op = fpct(x) + "% " + fpct(y) + "%";
      phone.firstChild.style.objectPosition = op; desk.firstChild.style.objectPosition = op;
      stage.setAttribute("aria-valuetext", Math.round(x * 100) + "% across, " + Math.round(y * 100) + "% down");
    };
    var at = function (e) { var r = im.getBoundingClientRect(); if (!r.width) return; x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); show(); };
    var drag = false;
    stage.addEventListener("pointerdown", function (e) { drag = true; try { stage.setPointerCapture(e.pointerId); } catch (er) {} at(e); e.preventDefault(); stage.focus({ preventScroll: true }); });
    stage.addEventListener("pointermove", function (e) { if (drag) at(e); });
    stage.addEventListener("pointerup", function () { drag = false; });
    stage.addEventListener("keydown", function (e) {
      var st = e.shiftKey ? 0.1 : 0.02;
      if (e.key === "ArrowLeft") x -= st; else if (e.key === "ArrowRight") x += st; else if (e.key === "ArrowUp") y -= st; else if (e.key === "ArrowDown") y += st; else return;
      e.preventDefault(); x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y)); show();
    });
    p.appendChild(stage);
    p.appendChild(h("div", { class: "ias-pt-frow" }, [
      h("figure", { class: "ias-pt-ffig" }, [phone, h("figcaption", { text: "Phone" })]),
      h("figure", { class: "ias-pt-ffig" }, [desk, h("figcaption", { text: "Desktop" })]),
    ]));
    p.appendChild(h("div", { class: "ias-pt-row" }, [
      h("button", { type: "button", class: "ias-pt-b is-strong", text: "Save focus point", onclick: function () { close(); o.onSave(x, y); } }),
      h("button", { type: "button", class: "ias-pt-b", text: "Centre", onclick: function () { x = 0.5; y = 0.5; show(); } }),
      h("button", { type: "button", class: "ias-pt-b", text: "Cancel", onclick: close }),
    ]));
    show();
    setTimeout(function () { stage.focus({ preventScroll: true }); }, 0);
  }
  function readFocus(v) {
    if (!v || typeof v !== "object") return null;
    var x = +v.x, y = +v.y;
    return isFinite(x) && isFinite(y) ? { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) } : null;
  }
  function putFocus(obj, key, x, y) {
    if (!obj) return;
    if (Math.abs(x - 0.5) < 0.005 && Math.abs(y - 0.5) < 0.005) delete obj[key];
    else obj[key] = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
  }
  function escA(v) { return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  // add object-position to the <img> tags of this section's pictures that have a focus point
  function applyFocus(html, section, index) {
    if (typeof html !== "string" || html.indexOf("<img") < 0 || !section || section.type !== "article") return html;
    var list = [];
    try { list = slotsOf(section, index).filter(function (x) { return x.src && x.focus && x.part !== "content" && x.focus(); }); } catch (e) { return html; }
    list.forEach(function (sl) {
      var fo = sl.focus(), op = "object-position:" + fpct(fo.x) + "% " + fpct(fo.y) + "%";
      [sl.src, escA(sl.src)].forEach(function (src, n) {
        if (n && src === sl.src) return;
        var needle = 'src="' + src + '"', from = 0, k;
        while ((k = html.indexOf(needle, from)) >= 0) {
          var a = html.lastIndexOf("<img", k), b = html.indexOf(">", k);
          from = k + needle.length;
          if (a < 0 || b < 0 || html.lastIndexOf(">", k) > a) continue;
          var tag = html.slice(a, b + 1);
          if (/object-position/i.test(tag)) continue;
          var nt = /\sstyle="/i.test(tag) ? tag.replace(/(\sstyle=")/i, "$1" + op + ";") : tag.replace(/^<img/i, '<img style="' + op + '"');
          html = html.slice(0, a) + nt + html.slice(b + 1);
          from = a + nt.length;
        }
      });
    });
    return html;
  }
  // always the outermost wrapper (other modules wrap renderArticleSection too, and the title card returns early)
  function wrapFocus() {
    var A = W.IAS_ANIMATE;
    if (!A || A.runtime === true || typeof A.renderArticleSection !== "function" || A.renderArticleSection.__iasFocusOuter) return;
    var orig = A.renderArticleSection;
    var w = function (section, index) { var r = orig.apply(this, arguments); try { return applyFocus(r, section, index); } catch (e) { return r; } };
    Object.keys(orig).forEach(function (k) { w[k] = orig[k]; });
    Object.defineProperty(w, "__iasFocusOuter", { value: true }); // not copied by the others' Object.keys
    A.renderArticleSection = w;
  }
  var wfN = 0, wfIv = setInterval(function () { wrapFocus(); if (++wfN > 240) clearInterval(wfIv); }, 500);

  /* ── B2 / B3: ask for the caption and credit right after a picture lands in the section text editor ── */
  function editorImgs() { var r = document.querySelector("#article-section-editor .ql-editor"); return r ? Array.prototype.slice.call(r.querySelectorAll("img")) : []; }
  function askCaptionFor(img, note) {
    var i = -1;
    try { i = articleStructure.currentEditIndex; } catch (er) {} // eslint-disable-line no-undef
    if (i == null || i < 0) i = secs().length;
    ED.img = img;
    open(i, "qed", { then: "caption", note: note || "Add a caption and credit for this picture (you can change them later: click the picture)." });
  }
  // watch the text editor for a new picture (from the library: at once; from a file: when it has been saved)
  function watchNewPicture(before, src, ms) {
    var t0 = Date.now(), iv = setInterval(function () {
      var m = document.getElementById("article-section-modal");
      if (Date.now() - t0 > (ms || 60000) || (m && !m.classList.contains("active"))) { clearInterval(iv); return; }
      var fresh = editorImgs().filter(function (x) { return before.indexOf(x) < 0 && (!src || x.getAttribute("src") === src); })[0];
      if (fresh) { clearInterval(iv); setTimeout(function () { if (fresh.isConnected) askCaptionFor(fresh); }, 120); }
    }, 200);
  }

  /* ── the Reader preview: find pictures, labels, clicks, drops ── */
  function frameEl() { var p = document.getElementById("ias-preview-pane"); return p ? p.querySelector("iframe") : null; }
  function fdoc() { var f = frameEl(); try { return f && f.contentDocument; } catch (e) { return null; } }
  function editOn(d) { return !!(d && d.documentElement && d.documentElement.classList.contains("ias-ce-on")); }
  function sectionEls(d) {
    var out = [], w = d.createTreeWalker(d.body, NodeFilter.SHOW_COMMENT), n, re = /^\s*(?:Article|3D|Hotspot|Video|Audio) Section (\d+)/;
    while ((n = w.nextNode())) {
      var m = re.exec(n.nodeValue || "");
      if (!m) continue;
      var e = n.nextSibling;
      while (e && e.nodeType !== 1) e = e.nextSibling;
      if (e) out.push({ el: e, i: parseInt(m[1], 10) - 1 });
    }
    return out;
  }
  function norm(u) { return String(u || "").trim().replace(/^\.?\//, ""); }
  function srcMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    a = norm(a); b = norm(b);
    if (a === b) return true;
    if (/^data:/.test(a) || /^data:/.test(b)) return false;
    try { a = decodeURI(a); b = decodeURI(b); } catch (e) {}
    return a === b || a.slice(-b.length - 1) === "/" + b || b.slice(-a.length - 1) === "/" + a;
  }
  // [{sec, key, el, ph}] for the preview document
  function entries(d) {
    var out = [], all = secs();
    sectionEls(d).forEach(function (x) {
      var s = all[x.i];
      if (!s) return;
      var used = [];
      var imgs = Array.prototype.filter.call(x.el.querySelectorAll("img"), function (im) { return !im.closest(".ias-pt-layer"); });
      slotsOf(s, x.i).forEach(function (sl) {
        var el = null;
        if (sl.sel) el = x.el.querySelector(sl.sel);
        if (!el && sl.src) {
          for (var k = 0; k < imgs.length; k++) {
            if (used.indexOf(imgs[k]) >= 0) continue;
            var a = imgs[k].getAttribute("src");
            if (srcMatch(a, sl.src) || (sl.srcPhone && srcMatch(a, sl.srcPhone))) { el = imgs[k]; break; }
          }
        }
        if (!el || used.indexOf(el) >= 0) return;
        used.push(el);
        out.push({ sec: x.i, key: sl.key, el: el, ph: isPlaceholder(s, sl.src), label: sl.label });
      });
    });
    return out;
  }
  function shown(el, d) {
    var win = d.defaultView;
    for (var n = el, k = 0; n && n.nodeType === 1 && k < 6; n = n.parentNode, k++) {
      var cs = win.getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  }
  var TEXTY = "p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,button,a,input,select,textarea,label,summary,.ias2d-card,.ias-step-card,.ias2d-caption,.ias2d-ba-lbl";
  function texty(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.matches(TEXTY)) return true;
    for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.nodeValue.trim()) return true;
    return false;
  }
  // the picture under a point, unless text or a control lies on top of it
  function hitAt(d, x, y, list) {
    var stack = d.elementsFromPoint ? d.elementsFromPoint(x, y) : [];
    for (var k = 0; k < stack.length; k++) {
      var el = stack[k];
      if (el.closest && el.closest(".ias-pt-layer")) continue;
      var hit = null;
      for (var j = 0; j < list.length; j++) if (list[j].el === el || (list[j].el.tagName !== "IMG" && list[j].el.contains(el) && !texty(el))) { hit = list[j]; break; }
      if (hit && shown(hit.el, d)) return hit;
      if (hit) continue; // a hidden frame of a sequence: look further down
      if (texty(el)) return null;
      if (el === d.body || el === d.documentElement) return null;
    }
    return null;
  }

  // drops: anywhere on a picture counts, also on its dots, labels and step cards
  // (a picture still fading in counts; among stacked ones the visible one wins)
  function hitRect(d, x, y, list) {
    var best = null, area = Infinity, vis = false;
    list.forEach(function (e) {
      var r = e.el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
      var sh = shown(e.el, d), a = r.width * r.height;
      if ((sh && !vis) || (sh === vis && a < area)) { area = a; best = e; vis = sh; }
    });
    return best;
  }
  var CSS =
    ".ias-pt-layer{position:fixed;inset:0;pointer-events:none;z-index:2147483000}" +
    ".ias-pt-badge{position:fixed;pointer-events:auto;display:inline-flex;align-items:center;gap:6px;margin:0;padding:7px 11px;border:0;border-radius:999px;" +
    "font:600 13px/1.1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;letter-spacing:0;text-transform:none;cursor:pointer;" +
    "background:#1b1a17;color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.35);width:auto;max-width:calc(100vw - 24px);white-space:nowrap}" +
    ".ias-pt-badge.is-ph{background:#c8402e}" +
    ".ias-pt-badge:hover,.ias-pt-badge:focus-visible{outline:3px solid #fff;outline-offset:1px}" +
    ".ias-pt-badge svg{width:15px;height:15px;flex:none}" +
    ".ias-pt-ring{position:fixed;pointer-events:none;border:3px dashed #2E8C99;border-radius:4px;box-sizing:border-box}" +
    ".ias-pt-ring.is-drop{border-style:solid;border-color:#c8402e;background:rgba(200,64,46,.12)}";
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/></svg>';

  var F = { doc: null, list: [], layer: null, hover: null, drop: null, down: null, raf: 0, sig: "" };
  function instrument(d) {
    F.doc = d; F.list = []; F.hover = null; F.drop = null;
    var win = d.defaultView;
    if (!d.getElementById("ias-pt-css")) { var st = d.createElement("style"); st.id = "ias-pt-css"; st.textContent = CSS; d.head.appendChild(st); }
    F.sig = "";
    F.layer = d.createElement("div");
    F.layer.className = "ias-pt-layer";
    d.body.appendChild(F.layer);
    var on = function () { return is2D() && editOn(d) && !(IAS.blocks2dEditor && IAS.blocks2dEditor.isOpen()); };
    var hitE = function (e) {
      var b = e.target && e.target.closest && e.target.closest(".ias-pt-badge");
      if (b) return F.list[+b.getAttribute("data-n")] || null;
      return hitAt(d, e.clientX, e.clientY, F.list);
    };
    win.addEventListener("pointerdown", function (e) { F.down = { x: e.clientX, y: e.clientY }; }, true);
    win.addEventListener("click", function (e) {
      if (!on() || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (e.detail !== 0 && F.down && Math.abs(e.clientX - F.down.x) + Math.abs(e.clientY - F.down.y) > 8) return; // a drag
      F.list = entries(d);
      var hit = hitE(e);
      if (!hit) { if (T.root && !T.root.hidden) close(); return; }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      open(hit.sec, hit.key);
    }, true);
    win.addEventListener("pointermove", function (e) {
      if (!on() || e.pointerType === "touch") return;
      var hit = hitAt(d, e.clientX, e.clientY, F.list);
      if (hit && !e.buttons) { // (a drag, e.g. a before/after divider, goes on as usual)
        // over a picture: our outline and label, not the generic "Edit section" one of the click-to-edit runtime
        e.stopImmediatePropagation();
        if (!F.hover) try { d.dispatchEvent(new win.MouseEvent("mouseleave")); } catch (er) {}
      }
      if (!same(hit, F.hover) && (hit || F.hover)) { F.hover = hit; queue(); }
    }, true);
    d.addEventListener("mouseleave", function () { if (F.hover) { F.hover = null; queue(); } });
    var files = function (e) { try { return Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; } catch (er) { return false; } };
    win.addEventListener("dragover", function (e) {
      if (!is2D() || !files(e)) return;
      if (!F.list.length) F.list = entries(d);
      var hit = hitRect(d, e.clientX, e.clientY, F.list);
      if (hit) { e.preventDefault(); try { e.dataTransfer.dropEffect = "copy"; } catch (er) {} }
      if (!same(hit, F.drop)) { F.drop = hit; queue(); }
    }, true);
    win.addEventListener("dragleave", function (e) { if (!e.relatedTarget && F.drop) { F.drop = null; queue(); } }, true);
    win.addEventListener("drop", function (e) {
      if (!is2D() || !files(e)) return;
      if (!F.list.length) F.list = entries(d);
      var hit = hitRect(d, e.clientX, e.clientY, F.list) || F.drop;
      F.drop = null; queue();
      e.preventDefault(); // a missed drop never opens the file in the preview
      e.stopPropagation();
      if (!hit) { notify("Drop the picture file on a picture.", "info"); return; }
      var f = pictureOf(e.dataTransfer.files);
      if (!f) { notify("That file is not a picture. Use JPEG, PNG, WebP, GIF, AVIF or SVG.", "warning"); return; }
      takeFile(hit.sec, hit.key, f, "drop");
    }, true);
    d.addEventListener("paste", onPaste, true);
    win.addEventListener("scroll", queue, { passive: true });
    win.addEventListener("resize", queue);
    queue();
  }
  // entries are re-made on every layout: compare by section + key
  function same(a, b) { return !!(a && b && a.sec === b.sec && a.key === b.key); }
  function queue() {
    if (F.raf) return;
    F.raf = requestAnimationFrame(function () { F.raf = 0; layout(); });
  }
  function frameBox() {
    var f = frameEl();
    if (!f) return null;
    var r = f.getBoundingClientRect();
    return { r: r, k: f.offsetWidth ? r.width / f.offsetWidth : 1 };
  }
  // labels in the preview + the toolbar's place
  function layout() {
    var d = F.doc;
    if (!d || !F.layer || !F.layer.isConnected) return;
    var on = is2D() && editOn(d) && !(IAS.blocks2dEditor && IAS.blocks2dEditor.isOpen());
    if (!on) { F.layer.textContent = ""; F.sig = ""; if (T.root && !T.root.hidden && !(T.cur && T.cur.key === "qed")) close(); return; }
    // QA 2026-11-28: the preview document can be swapped out mid-layout (template build): no window, nothing to place
    if (!d.defaultView) return;
    F.list = entries(d);
    var win = d.defaultView, vw = win.innerWidth, vh = win.innerHeight, taken = [], want = [];
    F.list.forEach(function (x, n) {
      var r = x.el.getBoundingClientRect();
      if (r.width < 48 || r.height < 36 || r.bottom < 40 || r.top > vh - 30 || r.right < 0 || r.left > vw) return;
      var isHover = same(F.hover, x), isDrop = same(F.drop, x), isCur = T.cur && T.cur.sec === x.sec && T.cur.key === x.key;
      if (!x.ph && !isHover && !isDrop && !isCur) return;
      if (!shown(x.el, d)) return;
      var t = Math.max(r.top, 0), b = Math.min(r.bottom, vh);
      if (isHover || isDrop || isCur) want.push({ ring: 1, drop: isDrop, l: Math.round(r.left), t: Math.round(t), w: Math.round(r.width), h: Math.round(Math.max(0, b - t)) });
      if (isCur) return; // the toolbar sits there
      var top = Math.round(t) + (t < 40 ? 54 : 10), left = Math.round(Math.max(r.left, 0)) + 10; // clear of a phone frame's notch
      taken.forEach(function (p) { if (Math.abs(p[0] - top) < 34 && Math.abs(p[1] - left) < 160) top = p[0] + 38; });
      taken.push([top, left]);
      want.push({ n: n, ph: x.ph, drop: isDrop, label: x.label, t: top, l: left });
    });
    var sig = JSON.stringify(want);
    if (sig !== F.sig) {
      // re-draw only when something moved, so a label focused with the keyboard keeps its focus
      var a = d.activeElement, focusN = a && a.classList && a.classList.contains("ias-pt-badge") ? a.getAttribute("data-n") : null;
      F.sig = sig;
      F.layer.textContent = "";
      want.forEach(function (o) {
        if (o.ring) {
          var ring = d.createElement("div");
          ring.className = "ias-pt-ring" + (o.drop ? " is-drop" : "");
          ring.style.cssText = "left:" + o.l + "px;top:" + o.t + "px;width:" + o.w + "px;height:" + o.h + "px";
          F.layer.appendChild(ring);
          return;
        }
        var bt = d.createElement("button");
        bt.type = "button";
        bt.className = "ias-pt-badge" + (o.ph ? " is-ph" : "");
        bt.setAttribute("data-n", String(o.n));
        bt.innerHTML = ICON;
        bt.appendChild(d.createTextNode(o.drop ? "Drop to replace" : o.ph ? "Replace this picture" : "Change picture"));
        bt.setAttribute("aria-label", (o.ph ? "Replace this picture: " : "Change picture: ") + o.label);
        bt.style.top = o.t + "px";
        bt.style.left = o.l + "px";
        F.layer.appendChild(bt);
        if (focusN === String(o.n)) try { bt.focus({ preventScroll: true }); } catch (e) {}
      });
    }
    place();
  }

  /* ── the toolbar (in the studio page, over the preview) ── */
  var T = { root: null, cur: null, file: null, host: null, last: null };
  function build() {
    if (T.root) return;
    if (!document.querySelector('link[href^="ias-2d-editor.css"]')) document.head.appendChild(h("link", { rel: "stylesheet", href: "ias-2d-editor.css?v=2026-12-19m" }));
    T.root = h("div", { class: "ias-pt ias-safety-ui", role: "toolbar", "aria-label": "Picture", hidden: true });
    T.title = h("p", { class: "ias-pt-t" });
    T.ph = h("p", { class: "ias-pt-note", text: "This is a placeholder picture (from the template, a new section or the samples). Replace it with your own." });
    T.bar = h("div", { class: "ias-pt-bar" });
    T.host = h("div", { class: "ias-pt-host" });
    T.file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml", hidden: true });
    T.file.addEventListener("change", function () { var f = T.file.files && T.file.files[0]; if (f && T.cur) takeFile(T.cur.sec, T.cur.key, f, "replace"); T.file.value = ""; });
    T.root.appendChild(h("div", { class: "ias-pt-head" }, [T.title, h("button", { type: "button", class: "ias-pt-x", "aria-label": "Close the picture toolbar", title: "Close (Esc)", text: "✕", onclick: function () { close(true); } })]));
    T.root.appendChild(T.ph);
    T.root.appendChild(T.bar);
    T.root.appendChild(T.host);
    T.root.appendChild(h("p", { class: "ias-pt-tip", text: "Tip: drop a picture file on any picture in the preview, or paste one (" + (isMac ? "⌘V" : "Ctrl+V") + ") while this is open." }));
    T.root.appendChild(T.file);
    T.root.addEventListener("dragover", function (e) { e.preventDefault(); T.root.classList.add("is-over"); });
    T.root.addEventListener("dragleave", function () { T.root.classList.remove("is-over"); });
    T.root.addEventListener("drop", function (e) {
      e.preventDefault();
      T.root.classList.remove("is-over");
      var f = pictureOf(e.dataTransfer && e.dataTransfer.files);
      if (f && T.cur) takeFile(T.cur.sec, T.cur.key, f, "drop");
    });
    document.body.appendChild(T.root);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("pointerdown", function (e) {
      if (!T.root || T.root.hidden || T.root.contains(e.target)) return;
      if (e.target === frameEl()) return;
      close();
    }, true);
  }
  function onPaste(e) {
    if (!T.root || T.root.hidden || !T.cur) return;
    var t = e.target;
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
    var f = pictureOf(e.clipboardData && e.clipboardData.items);
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    takeFile(T.cur.sec, T.cur.key, f, "paste");
  }
  function takeFile(i, key, file, how) {
    if (!/^image\/(png|jpe?g|gif|webp|avif|svg\+xml)$/i.test(file.type || "")) { notify("That file is not a picture. Use JPEG, PNG, WebP, GIF, AVIF or SVG.", "warning"); return; }
    notify("Saving the picture…", "info");
    saveFile(file).then(function (u) {
      var sl = slotFor(i, key), old = draftAlt() || (sl ? sl.alt() : "");
      if (!replaceWith(i, key, u, how === "drop" ? "replace (dropped file)" : how === "paste" ? "replace (pasted)" : "replace")) return;
      // the old description belongs to the old picture: ask for a new one
      open(i, key, { then: "alt", note: "Update the description for the new picture:", alt: /placeholder|\[/i.test(old) ? "" : old });
    }, function (err) { notify((err && err.message) || String(err), "warning"); });
  }
  function bt(text, fn, o) {
    o = o || {};
    var b = h("button", { type: "button", class: "ias-pt-b" + (o.strong ? " is-strong" : "") + (o.del ? " is-del" : ""), text: text, title: o.title, "data-act": o.act });
    if (o.disabled) { b.setAttribute("aria-disabled", "true"); b.classList.add("is-off"); }
    b.addEventListener("click", function () { if (o.disabled) { notify(o.title || "Not possible here.", "info"); return; } fn(b); });
    return b;
  }
  function render(opts) {
    var c = T.cur, sl = c && slotFor(c.sec, c.key);
    if (!sl) { close(); return; }
    var s = secs()[c.sec];
    var st = s && s.title ? plain(s.title).slice(0, 40) : "";
    T.title.textContent = sl.label + (st && st.toLowerCase() !== sl.label.toLowerCase() ? " · " + st : "");
    T.ph.hidden = !isPlaceholder(s, sl.src);
    // J1-3: a sample from the library gets its own plain warning (not the generic placeholder text)
    T.ph.textContent = isSample(sl.src) ? "Sample picture: replace with your own before publishing." : "This is a placeholder picture (from the template, a new section or the samples). Replace it with your own.";
    T.bar.textContent = "";
    T.host.textContent = "";
    var i = c.sec, key = c.key;
    T.bar.appendChild(bt(sl.src ? "Replace picture" : "Add picture", function () { T.file.click(); }, { strong: true, act: "replace", title: "Choose a picture file (or drop / paste one)" }));
    T.bar.appendChild(bt("Pick from library", function () { var draft = draftAlt(); panel("library", T.host, { current: sl.src, onPick: function (u, alt) { var old = draft || sl.alt(); if (replaceWith(i, key, u, "from library")) open(i, key, { then: "alt", note: "Update the description for the new picture:", alt: altFor(old, alt) }); }, onClose: place }); place(); }, { act: "library" }));
    T.bar.appendChild(bt("Caption & credit", function () {
      panel("caption", T.host, { value: sl.cap.get(), under: sl.cap.under, onSave: function (cap, cred) { change(i, key, "caption & credit", function (x) { x.cap.set(cap, cred); }); }, onClose: place }); place();
    }, { act: "caption", disabled: !sl.cap, title: sl.cap ? null : "This layout shows no caption under its pictures. Write it in the step text instead." }));
    T.bar.appendChild(bt("Focus point", function () {
      panel("focus", T.host, { src: sl.src, value: sl.focus ? sl.focus() : null, onSave: function (x, y) { if (change(i, key, "focus point", function (z) { z.setFocus(x, y); })) notify("Focus point saved: phones and wide screens keep that part in view.", "success"); }, onClose: place }); place();
    }, { act: "focus", disabled: !(sl.src && sl.setFocus), title: sl.setFocus ? "Choose the part that stays in view when the picture is cropped" : sl.noFocus || (key === "qed" ? "Save the section first; then click the picture in the preview to set its focus point." : "This picture is never cropped: no focus point needed.") }));
    T.bar.appendChild(bt("Alt text", function () { panel("alt", T.host, { value: sl.alt(), onSave: function (v) { change(i, key, "alt text", function (x) { x.setAlt(v); }); }, onClose: place }); place(); }, { act: "alt" }));
    if (key !== "qed") T.bar.appendChild(bt("Edit text", function () {
      close();
      if (typeof W.editSection === "function") W.editSection(i);
    }, { act: "text", title: c.key === "closing" ? "Edit the closing's last line" : c.key === "tc" ? "Edit the headline, summary and byline" : "Edit this section's text" }));
    T.bar.appendChild(bt("Remove", function () {
      var ok = change(i, key, "remove", function (x) { return x.remove(); });
      if (ok) { notify(key === "qed" ? "Picture removed from the text. Cancel the dialog to keep it." : "Picture removed. Undo with " + UNDO + ".", "info"); close(); }
      else notify(sl.why || "This picture can't be removed.", "info");
    }, { del: true, act: "remove", disabled: !sl.remove, title: sl.remove ? null : sl.why }));
    if (opts && opts.then === "caption" && sl.cap) { panel("caption", T.host, { value: sl.cap.get(), under: sl.cap.under, note: opts.note, onSave: function (cap, cred) { change(i, key, "caption & credit", function (x) { x.cap.set(cap, cred); }); }, onClose: place }); }
    if (opts && opts.then === "alt") { panel("alt", T.host, { value: opts.alt || "", note: opts.note, onSave: function (v) { change(i, key, "alt text", function (x) { x.setAlt(v); }); }, onClose: place }); }
  }
  function open(i, key, opts) {
    if (!is2D()) return false;
    if (!slotFor(i, key)) return false;
    build();
    var again = T.cur && T.cur.sec === i && T.cur.key === key && !T.root.hidden;
    T.cur = { sec: i, key: key };
    T.anchor = opts && opts.anchor && opts.anchor.nodeType === 1 ? opts.anchor : opts && opts.then ? T.anchor : null; // a row in the Visuals list
    if (opts && opts.anchor) opts = null;
    T.root.hidden = false;
    if (!again || opts) render(opts);
    queue();
    place();
    if (!opts) setTimeout(function () { var b = T.bar.querySelector("button"); if (b && !T.root.contains(document.activeElement)) b.focus({ preventScroll: true }); }, 0);
    return true;
  }
  function close(refocus) {
    if (!T.root || T.root.hidden) return;
    T.root.hidden = true;
    T.host.textContent = "";
    T.cur = null;
    T.anchor = null;
    T.pin = null;
    queue();
    if (refocus) { var f = frameEl(); if (f) try { f.focus(); } catch (e) {} }
  }
  // put the toolbar on the picture (top-left of its visible part), inside the window
  function place() {
    if (!T.root || T.root.hidden || !T.cur) return;
    var fb = frameBox(), x = null;
    for (var k = 0; k < F.list.length; k++) if (F.list[k].sec === T.cur.sec && F.list[k].key === T.cur.key) { x = F.list[k]; break; }
    var w = T.root.offsetWidth || 340, hh = T.root.offsetHeight || 120;
    var left, top;
    if (T.anchor && T.anchor.isConnected && T.anchor.getClientRects().length) { // next to the Visuals list row
      var ra = T.anchor.getBoundingClientRect();
      left = ra.right + 8 + w > innerWidth ? ra.left : ra.right + 8;
      top = ra.right + 8 + w > innerWidth ? ra.bottom + 6 : ra.top;
    } else if (T.cur.key === "qed" && ED.img && ED.img.isConnected) { // on the picture in the section dialog
      var ri = ED.img.getBoundingClientRect(), box = ED.img.closest(".ql-container") || ED.img;
      var rb = box.getBoundingClientRect();
      left = Math.max(rb.left, ri.left) + 8;
      top = Math.min(Math.max(rb.top, ri.top), rb.bottom - 40) + 8;
      // one spot while it stays open (final fix round: it jumped up and down as its panels opened and closed):
      // high enough for the library, and a taller panel scrolls inside it
      var pk = T.cur.sec + ":" + innerWidth + "x" + innerHeight;
      if (T.pin && T.pin.k === pk) { left = T.pin.left; top = T.pin.top; }
      else { top = Math.max(8, Math.min(top, innerHeight - Math.min(460, innerHeight - 16) - 8)); T.pin = { k: pk, left: left, top: top }; }
      var pinned = true;
    } else if (fb && x && x.el.isConnected) {
      var r = x.el.getBoundingClientRect();
      var L = fb.r.left + r.left * fb.k, Tp = fb.r.top + Math.max(0, r.top) * fb.k, B = fb.r.top + r.bottom * fb.k;
      left = Math.max(fb.r.left, L) + 8;
      top = Tp + 8;
      if (B < fb.r.top || Tp > fb.r.bottom) top = fb.r.top + 8; // scrolled away: keep it at the preview's top
    } else if (fb) { left = fb.r.left + 8; top = fb.r.top + 8; }
    else { left = 16; top = 80; }
    left = Math.min(Math.max(8, left), innerWidth - w - 8);
    top = pinned ? top : Math.min(Math.max(8, top), innerHeight - hh - 8);
    T.root.style.maxHeight = pinned ? Math.round(innerHeight - top - 8) + "px" : "";
    T.root.style.left = Math.round(left) + "px";
    T.root.style.top = Math.round(top) + "px";
  }

  // keys inside the toolbar never reach the studio's shortcuts (Delete would delete a 3D object, Space plays…)
  W.addEventListener("keydown", function (e) {
    if (!T.root || T.root.hidden) return;
    var inside = T.root.contains(e.target);
    if (e.key === "Escape" && (inside || T.host.firstChild)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (T.host.firstChild) { T.host.textContent = ""; place(); var b = T.bar.querySelector("button"); if (b) b.focus(); }
      else close(true);
      return;
    }
    if (inside && !((isMac ? e.metaKey : e.ctrlKey) && /^[zZyYsS]$/.test(e.key || ""))) e.stopImmediatePropagation();
  }, true);

  /* ── watch the preview: new document after every refresh ── */
  setInterval(function () {
    // the section dialog closed (Save / Cancel / Esc) while its picture's toolbar was open
    if (T.root && !T.root.hidden && T.cur && T.cur.key === "qed" && !(ED.img && ED.img.isConnected && ED.img.offsetParent)) close();
    var d = fdoc();
    if (!d || !d.body || d.readyState === "loading") return;
    if (d !== F.doc || !F.layer || !F.layer.isConnected) {
      if (!is2D()) return;
      if (!sectionEls(d).length) return;
      instrument(d);
      return;
    }
    // sticky pictures, sequences and fades move without scrolling: keep labels and toolbar on them
    if (is2D() || (T.root && !T.root.hidden)) layout();
  }, 600);

  // template pictures: remembered right after a template is built
  function hookTemplates() {
    var TP = IAS.templates;
    if (!TP || typeof TP.apply !== "function" || TP.apply.__iasPics) return !!(TP && TP.apply && TP.apply.__iasPics);
    var orig = TP.apply;
    var wrapped = function () {
      var r = orig.apply(this, arguments);
      return Promise.resolve(r).then(function (v) {
        try { stamp(false); } catch (e) { console.warn("[IAS.pictures2d] stamp", e); }
        [1500, 5000].forEach(function (ms) { setTimeout(function () { try { stamp(true); } catch (e) {} }, ms); });
        return v;
      });
    };
    wrapped.__iasPics = true;
    TP.apply = wrapped;
    return true;
  }
  if (!hookTemplates()) {
    var tries = 0, t = setInterval(function () { if (hookTemplates() || ++tries > 120) clearInterval(t); }, 250);
  }

  /* ── the section dialog: the section's pictures as thumbnails (Replace / Remove / Add) ── */
  // what was typed in the open dialog counts before a picture changes (the dialog is re-filled after)
  function takeModal(i) {
    var A = W.IAS_ANIMATE, s = secs()[i];
    if (!A || !A.readModal || !s) return;
    try {
      var t = JSON.parse(JSON.stringify(s));
      A.readModal("article", t);
      ["title", "content"].forEach(function (k) { if (typeof t[k] === "string") s[k] = t[k]; });
      if (t.layout === s.layout && t.data && s.data && t.data.block === s.data.block) {
        Object.keys(t.data).forEach(function (k) { if (typeof t.data[k] === "string" && !/^(src|svg)$/.test(k)) s.data[k] = t.data[k]; });
      }
    } catch (e) {}
  }
  function refill(i) {
    try { if (IAS.blocks2dEditor && IAS.blocks2dEditor._refillModal) IAS.blocks2dEditor._refillModal(i); } catch (e) {}
  }
  function stripFile(cb, multiple) {
    var f = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml", hidden: true });
    if (multiple) f.multiple = true;
    document.body.appendChild(f);
    f.addEventListener("change", function () {
      var list = Array.prototype.slice.call(f.files || []);
      f.remove();
      var chain = Promise.resolve();
      list.forEach(function (file) { chain = chain.then(function () { return saveFile(file).then(cb, function (e) { notify((e && e.message) || String(e), "warning"); }); }); });
    });
    f.click();
  }
  function strip(i, host) {
    var s = secs()[i];
    if (!s || !host) return null;
    if (!document.querySelector('link[href^="ias-2d-editor.css"]')) document.head.appendChild(h("link", { rel: "stylesheet", href: "ias-2d-editor.css?v=2026-12-19m" }));
    var list = slotsOf(s, i);
    var d = s.data || {};
    var canAdd = s.layout === "ias2d" && (d.block === "scrubber" || d.block === "layers");
    if (!list.length && !canAdd) return null;
    var box = h("div", { class: "ias2d-picstrip", role: "list", "aria-label": "Pictures in this section" });
    var after = function () { refill(i); };
    list.forEach(function (sl) {
      var ph = isPlaceholder(s, sl.src);
      var item = h("div", { class: "ias2d-picstrip-i", role: "listitem" }, [
        sl.src ? h("img", { src: sl.src, alt: "" }) : h("div", { class: "ias2d-ps-l", text: "No picture" }),
        h("span", { class: "ias2d-ps-l", text: sl.label, title: sl.label }),
        ph ? h("span", { class: "ias2d-ps-ph", text: "Template picture: replace it" }) : null,
        h("div", { class: "ias2d-ps-row" }, [
          h("button", { type: "button", class: "ias2d-ps-b is-strong", text: "Replace…", "aria-label": "Replace " + sl.label, onclick: function () {
            stripFile(function (u) { takeModal(i); var x = slotFor(i, sl.key), old = x ? x.alt() : ""; if (replaceWith(i, sl.key, u, "replace")) { if (/placeholder|^\s*\[/i.test(old)) change(i, sl.key, "alt text", function (y) { y.setAlt(""); }); after(); notify("Picture replaced. Update the description (alt text) for the new picture.", "info"); } });
          } }),
          sl.remove ? h("button", { type: "button", class: "ias2d-ps-b is-del", text: "Remove", "aria-label": "Remove " + sl.label, onclick: function () {
            takeModal(i);
            if (change(i, sl.key, "remove", function (x) { return x.remove(); })) { after(); notify("Picture removed. Undo with " + UNDO + ".", "info"); }
            else notify(sl.why || "This picture can't be removed.", "info");
          } }) : null,
        ]),
      ]);
      // drop a file on a thumbnail
      item.addEventListener("dragover", function (e) { e.preventDefault(); item.classList.add("is-over"); });
      item.addEventListener("dragleave", function () { item.classList.remove("is-over"); });
      item.addEventListener("drop", function (e) {
        e.preventDefault(); item.classList.remove("is-over");
        var f = pictureOf(e.dataTransfer && e.dataTransfer.files);
        if (f) saveFile(f).then(function (u) { takeModal(i); if (replaceWith(i, sl.key, u, "replace (dropped file)")) after(); }, function (er) { notify(er.message, "warning"); });
      });
      box.appendChild(item);
    });
    if (canAdd) {
      box.appendChild(h("div", { class: "ias2d-picstrip-i", role: "listitem" }, [
        h("button", { type: "button", class: "ias2d-ps-b", text: d.block === "layers" ? "+ Add layer pictures…" : "+ Add pictures…", onclick: function () {
          stripFile(function (u) {
            takeModal(i);
            var s2 = secs()[i]; if (!s2 || !s2.data) return;
            remember(u);
            var dd = s2.data;
            if (dd.block === "layers") { if (!Array.isArray(dd.layers)) dd.layers = []; dd.layers.push({ src: u, depth: dd.layers.length ? 1 : 0 }); }
            else { if (!Array.isArray(dd.frames)) dd.frames = []; dd.frames.push(u); if (Array.isArray(dd.labels)) dd.labels.push(""); }
            if (IAS.sanitizeData) IAS.sanitizeData(dd, 0, "data");
            try { IAS.history.capture("Picture: add"); } catch (e) {}
            try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
            after();
          }, true);
        } }),
      ]));
    }
    host.appendChild(box);
    return box;
  }
  function markPlaceholders(i) {
    var s = secs()[i];
    if (!s) return;
    s.iasTplPics = slotsOf(s, i).filter(function (x) { return x.src; }).map(function (x) { return fp(x.src); });
  }

  /* ── Visuals step (new design): "Add a visual" cards + the pictures already in the article ──
   * IAS.blocks2d.renderVisualsGrid(el) → { refresh(), destroy() }. Cards = the "+ Add section" kinds
   * minus Text (IAS.blocks2d.addKinds / add). Pictures: thumbnail, where it is, Replace (the picture
   * toolbar: Replace / Library / Caption & credit / Alt text / Remove). Studio only. */
  var VIS_CSS =
    ".ias-vis{grid-column:1/-1;min-width:0;font:14px/1.45 var(--font-ui,system-ui,sans-serif);color:var(--text,#1b1a17)}" +
    ".ias-vis .ias-vis-h{margin:16px 0 6px;padding:0;font:600 13px/1.3 var(--font-ui,system-ui);letter-spacing:0;text-transform:none;color:var(--text-2,#3d3830)}" +
    ".ias-vis .ias-vis-h:first-child{margin-top:0}" +
    ".ias-vis-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}" +
    ".panel .ias-vis .ias-vis-card,.ias-vis .ias-vis-card{min-height:44px}" +
    ".ias-vis .ias-vis-card svg{flex:none;margin-bottom:2px;color:var(--accent,#d6452f)}" +
    ".ias-vis .ias-vis-card small{display:block;font-size:12px;line-height:1.35;color:var(--text-muted,#6b6358)}" +
    ".ias-vis-card:focus-visible,.ias-vis-th:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}" +
    ".ias-vis-pics{list-style:none;margin:0;padding:0;display:grid;gap:6px}" +
    ".ias-vis-pic{display:flex;gap:10px;align-items:center;min-width:0;padding:6px;border:1px solid var(--rule,#d9d1c3);border-radius:var(--radius,8px);background:var(--surface,#fbf8f2)}" +
    ".panel .ias-vis .ias-vis-th,.ias-vis .ias-vis-th{flex:none;width:56px;height:42px;min-height:0;margin:0;padding:0;border:0;border-radius:4px;overflow:hidden;background:var(--paper-2,#eae3d6);cursor:pointer;box-shadow:none;transform:none}" +
    ".ias-vis-th img{display:block;width:100%;height:100%;object-fit:cover}" +
    ".ias-vis-pic>div{flex:1;min-width:0}.ias-vis-pic b{display:block;font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ias-vis-pic small{display:block;font-size:12px;color:var(--text-muted,#6b6358);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ias-vis-pic small.is-ph{color:var(--danger,#a33222);font-weight:600}" +
    ".ias-vis-pic .ias-vis-rep{flex:none}" +
    ".ias-vis-empty{margin:0;padding:10px 12px;border:1px dashed var(--rule,#d9d1c3);border-radius:var(--radius,8px);font-size:13px;color:var(--text-muted,#6b6358)}";
  var VIS_ICON_FALLBACK = '<rect x="3" y="5" width="18" height="14" rx="2"/>';
  var VIS_TOP = ["picture", "chart", "quote", "map", "ba", "timeline"]; // the 6 most used: always shown as tiles
  var visAllOpen = false, visQuery = "", visSeq = 0;
  try { visAllOpen = localStorage.getItem("ias.simple.visuals.all") === "1"; } catch (e) {}
  function renderVisualsGrid(el) {
    if (!el) return null;
    if (el._iasVis) { el._iasVis.refresh(); return el._iasVis; }
    if (!document.getElementById("ias-vis-css")) { var st = document.createElement("style"); st.id = "ias-vis-css"; st.textContent = VIS_CSS; document.head.appendChild(st); }
    var B2 = IAS.blocks2d || {}, sig = "", iv = 0;
    var root = h("div", { class: "ias-vis" });
    el.textContent = "";
    el.appendChild(root);
    function secName(i) {
      var s = secs()[i];
      if (s && s.iasTitleCard) return "Title card";
      if (s && s.iasClosing) return "Closing";
      var t = s ? plain(s.title || "").replace(/^\[|\]$/g, "") : "";
      var off = secs()[0] && secs()[0].iasTitleCard ? 1 : 0; // numbered like the section list (title card not counted)
      return "Section " + (i + 1 - off) + (t ? ": " + t.slice(0, 40) : "");
    }
    function picSig() { return JSON.stringify(allSlots().map(function (x) { return [x.sec, x.key, fp(x.src), isPlaceholder(secs()[x.sec], x.src)]; })); }
    function draw() {
      sig = picSig();
      root.textContent = "";
      // the step box (ias-core.js) may already show the heading "Add a visual" and the lead
      var inStep = !!(el.closest && el.closest("#ias-visuals-step"));
      if (!inStep) root.appendChild(h("h4", { class: "ias-vis-h", text: "Add a visual" }));
      // same source as "+ Add section" (incl. plug-in blocks), in the same grouped order
      var kinds = [];
      try { kinds = (B2.groupedKinds ? B2.groupedKinds() : B2.addKinds ? B2.addKinds() : []).filter(function (k) { return k.id !== "text" && k.id !== "method"; }); } catch (e) {}
      var card = function (k) {
        var b = h("button", { type: "button", class: "ias-visual-card ias-vis-card", role: "listitem", "data-kind": k.id });
        var icon = (B2.addIcons && B2.addIcons[k.id]) || VIS_ICON_FALLBACK;
        b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon + "</svg>";
        b.appendChild(h("b", { text: k.label }));
        b.appendChild(h("small", { text: k.desc }));
        b.addEventListener("click", function () { if (B2.add) B2.add(k.id, undefined, b); });
        return b;
      };
      // simplify pass (a3): the 6 most used first; all of them (grouped, with a search box) one click away
      var top = VIS_TOP.map(function (id) { return kinds.filter(function (k) { return k.id === id; })[0]; }).filter(Boolean);
      var grid = h("div", { class: "ias-vis-grid", role: "list", "aria-label": "Most used visuals" });
      top.forEach(function (k) { grid.appendChild(card(k)); });
      root.appendChild(grid);
      var allId = "ias-vis-allbox-" + (++visSeq);
      var allBtn = h("button", { type: "button", class: "ias-vis-all", "aria-expanded": visAllOpen ? "true" : "false", "aria-controls": allId },
        [h("span", { text: "All visuals and interactives (" + kinds.length + ")" }), h("span", { class: "ias-vis-chev", "aria-hidden": "true", text: "›" })]);
      var box = h("div", { class: "ias-vis-allbox", id: allId });
      box.hidden = !visAllOpen;
      grid.hidden = visAllOpen; // each tile once: the full list replaces the 6 while it is open
      var find = h("input", { type: "search", class: "ias-vis-find", placeholder: "Search: chart, quiz, map…", "aria-label": "Search visuals and interactives", autocomplete: "off", spellcheck: "false" });
      find.value = visQuery;
      box.appendChild(find);
      var groups = B2.addGroups || {}, lastG = null, sects = [];
      var cur = null;
      kinds.forEach(function (k) {
        var g = B2.kindGroup ? B2.kindGroup(k) : "";
        if (g !== lastG || !cur) {
          lastG = g;
          var gh = groups[g] ? h("p", { class: "ias-vis-g", id: allId + "-" + g, text: groups[g] }) : null;
          cur = h("div", { class: "ias-vis-grid", role: "list", "aria-label": groups[g] || "Visuals" });
          if (gh) box.appendChild(gh);
          box.appendChild(cur);
          sects.push({ head: gh, grid: cur, cards: [] });
        }
        var c = card(k);
        c._find = (k.label + " " + (k.desc || "") + " " + k.id).toLowerCase();
        cur.appendChild(c);
        sects[sects.length - 1].cards.push(c);
      });
      var none = h("p", { class: "ias-vis-none", role: "status" });
      box.appendChild(none);
      var filter = function () {
        visQuery = find.value;
        var q = visQuery.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), shown = 0;
        sects.forEach(function (sx) {
          var n = 0;
          sx.cards.forEach(function (c) { var ok = words.every(function (w) { return c._find.indexOf(w) >= 0; }); c.hidden = !ok; if (ok) n++; });
          sx.grid.hidden = !n;
          if (sx.head) sx.head.hidden = !n;
          shown += n;
        });
        none.textContent = shown ? "" : "Nothing matches “" + find.value.trim() + "”. Try other words, or clear the search.";
      };
      find.addEventListener("input", filter);
      find.addEventListener("keydown", function (e) { if (e.key === "Escape" && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ""; filter(); } });
      filter();
      allBtn.addEventListener("click", function () {
        visAllOpen = !visAllOpen;
        try { localStorage.setItem("ias.simple.visuals.all", visAllOpen ? "1" : "0"); } catch (e) {}
        allBtn.setAttribute("aria-expanded", visAllOpen ? "true" : "false");
        box.hidden = !visAllOpen;
        grid.hidden = visAllOpen;
        if (visAllOpen) try { find.focus(); } catch (e) {}
      });
      root.appendChild(allBtn);
      root.appendChild(box);
      var pics = allSlots().filter(function (x) { return x.src; });
      root.appendChild(h("h4", { class: "ias-vis-h", text: "Pictures in your article" + (pics.length ? " (" + pics.length + ")" : "") }));
      if (!pics.length) {
        root.appendChild(h("p", { class: "ias-vis-empty", text: inStep ? "No pictures yet." : "No pictures or charts yet. Readers remember pictures: add one every 3–4 paragraphs." }));
        return;
      }
      var ul = h("ul", { class: "ias-vis-pics" });
      pics.forEach(function (x) {
        var ph = isPlaceholder(secs()[x.sec], x.src);
        var li = h("li", { class: "ias-vis-pic" });
        var go = function () { open(x.sec, x.key, { anchor: li }); };
        li.appendChild(h("button", { type: "button", class: "ias-vis-th", "aria-label": "Change " + x.label + " in " + secName(x.sec), title: "Change this picture", onclick: go }, [h("img", { src: x.src, alt: "", loading: "lazy" })]));
        var alt = "";
        try { alt = x.alt(); } catch (e) {}
        li.appendChild(h("div", null, [
          h("b", { text: secName(x.sec) }),
          h("small", { class: ph ? "is-ph" : null, text: ph ? "Placeholder: replace it" : (alt ? alt : "No description yet") }),
        ]));
        li.appendChild(h("button", { type: "button", class: "ias-vis-rep ias-btn ias-btn--secondary ias-btn--small", text: ph ? "Replace" : "Change", "aria-label": (ph ? "Replace " : "Change ") + x.label + " in " + secName(x.sec), onclick: go }));
        ul.appendChild(li);
      });
      root.appendChild(ul);
    }
    draw();
    iv = setInterval(function () {
      if (!el.isConnected) { clearInterval(iv); el._iasVis = null; return; }
      if (document.hidden || !el.offsetParent || root.contains(document.activeElement)) return;
      if (picSig() !== sig) draw();
    }, 2000);
    el._iasVis = { refresh: draw, destroy: function () { clearInterval(iv); el._iasVis = null; el.textContent = ""; } };
    return el._iasVis;
  }
  function exposeVisuals() { if (IAS.blocks2d && !IAS.blocks2d.renderVisualsGrid) IAS.blocks2d.renderVisualsGrid = renderVisualsGrid; }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", exposeVisuals); else exposeVisuals();
  setTimeout(exposeVisuals, 0);

  /* ── Section rows (simplify pass, a3): index.html updateSectionsList draws each row as
   *   ⠿ drag handle · type + title + badges (click / Enter = Edit, ✎ on hover) · "⋯" menu (Edit, Move up,
   *   Move down, Delete: the same editSection / moveSection / deleteSection buttons as before).
   *   Keyboard: Enter edits, Alt+↑ / Alt+↓ move the focused row. IAS.sectionRows.bind(list) (idempotent). */
  var rowMenu = null;
  function srSecs() { try { return articleStructure.sections || []; } catch (e) { return []; } } // eslint-disable-line no-undef
  function srOff() { var s = srSecs(); return s[0] && s[0].iasTitleCard ? 1 : 0; }
  function srIdx(row) { return row ? +row.getAttribute("data-index") : -1; }
  function srRow(list, i) { return list.querySelector('.project-list-item[data-index="' + i + '"]'); }
  function srFocus(list, i) { setTimeout(function () { var r = srRow(list, i); if (r) try { r.focus({ preventScroll: false }); } catch (e) {} }, 0); }
  function srItems(menu) { return Array.prototype.filter.call(menu.querySelectorAll('[role="menuitem"]'), function (b) { return b.offsetParent || b.getClientRects().length; }); }
  function closeRowMenu(refocus) {
    if (!rowMenu) return;
    var m = rowMenu;
    rowMenu = null;
    m.menu.hidden = true;
    m.btn.setAttribute("aria-expanded", "false");
    m.row.classList.remove("ias-sr-open");
    document.removeEventListener("pointerdown", m.out, true);
    W.removeEventListener("resize", m.out2);
    if (refocus && document.contains(m.btn)) try { m.btn.focus(); } catch (e) {}
  }
  function openRowMenu(btn) {
    if (rowMenu && rowMenu.btn === btn) { closeRowMenu(true); return; }
    closeRowMenu(false);
    var row = btn.closest(".project-list-item"), menu = row && row.querySelector(".ias-sr-menu");
    if (!menu) return;
    menu.hidden = false;
    var r = btn.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
    var top = r.bottom + 4;
    if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 4);
    menu.style.top = Math.round(top) + "px";
    menu.style.left = Math.round(Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8))) + "px";
    btn.setAttribute("aria-expanded", "true");
    row.classList.add("ias-sr-open");
    var out = function (e) { if (!menu.contains(e.target) && e.target !== btn) closeRowMenu(false); };
    var out2 = function () { closeRowMenu(false); };
    document.addEventListener("pointerdown", out, true);
    W.addEventListener("resize", out2);
    rowMenu = { btn: btn, menu: menu, row: row, out: out, out2: out2 };
    var it = srItems(menu);
    if (it[0]) it[0].focus();
  }
  // move section `from` to position `to` (final index); same effect as repeated moveSection
  function srMove(list, from, to) {
    var s = srSecs(), off = srOff();
    to = Math.max(off, Math.min(s.length - 1, to));
    if (from < off || from === to || from < 0 || from >= s.length) return false;
    var sec = s.splice(from, 1)[0];
    s.splice(to, 0, sec);
    if (typeof W.updateSectionsList === "function") W.updateSectionsList();
    srFocus(list, to);
    return true;
  }
  function srScroller(el) {
    for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      var o = getComputedStyle(p).overflowY;
      if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }
  function srDrag(list, handle, e) {
    var row = handle.closest(".project-list-item"), from = srIdx(row);
    if (from < srOff()) return;
    e.preventDefault();
    var sc = srScroller(list), to = from, timer = 0, lastY = e.clientY;
    row.classList.add("ias-sr-dragging");
    list.classList.add("ias-sr-dragmode");
    var clear = function () { Array.prototype.forEach.call(list.querySelectorAll(".ias-sr-drop-before,.ias-sr-drop-after"), function (x) { x.classList.remove("ias-sr-drop-before", "ias-sr-drop-after"); }); };
    var mark = function (y) {
      var rows = Array.prototype.filter.call(list.querySelectorAll(".project-list-item[data-index]"), function (x) { return x.offsetParent && srIdx(x) >= srOff(); });
      clear();
      if (!rows.length) return;
      var hit = null;
      for (var i = 0; i < rows.length; i++) { var b = rows[i].getBoundingClientRect(); if (y < b.top + b.height / 2) { hit = rows[i]; break; } }
      if (hit) { to = srIdx(hit); hit.classList.add("ias-sr-drop-before"); }
      else { var last = rows[rows.length - 1]; to = srIdx(last) + 1; last.classList.add("ias-sr-drop-after"); }
    };
    var tick = function () {
      if (!sc) return;
      var b = sc.getBoundingClientRect(), d = lastY < b.top + 40 ? -10 : lastY > b.bottom - 40 ? 10 : 0;
      if (d) { sc.scrollTop += d; mark(lastY); }
    };
    timer = setInterval(tick, 30);
    var move = function (ev) { lastY = ev.clientY; mark(ev.clientY); };
    var end = function (ev, cancel) {
      clearInterval(timer);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancelFn, true);
      document.removeEventListener("keydown", key, true);
      row.classList.remove("ias-sr-dragging");
      list.classList.remove("ias-sr-dragmode");
      clear();
      if (cancel) return;
      var fin = to > from ? to - 1 : to;
      srMove(list, from, fin);
    };
    var up = function (ev) { end(ev, false); };
    var cancelFn = function (ev) { end(ev, true); };
    var key = function (ev) { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); end(ev, true); } };
    // (document, not pointer capture: capture was lost when the row under the pointer changed class)
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancelFn, true);
    document.addEventListener("keydown", key, true);
    mark(e.clientY);
  }
  function bindSectionRows(list) {
    if (!list || list.__iasSr) return;
    list.__iasSr = true;
    list.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var more = t.closest(".ias-sr-more");
      if (more) { e.stopPropagation(); openRowMenu(more); return; }
      var mi = t.closest(".ias-sr-menu [role=menuitem]");
      if (mi) {
        // the item's own onclick (editSection / moveSection / deleteSection) has already run
        var i = srIdx(mi.closest(".project-list-item"));
        var mv = /moveSection\(\d+, (-?1)\)/.exec(mi.getAttribute("onclick") || "");
        closeRowMenu(false);
        if (mv) srFocus(list, i + +mv[1]);
        else if (mi.classList.contains("ias-sec-del")) srFocus(list, Math.min(i, srSecs().length - 1));
        return;
      }
      if (t.closest(".ias-sr-acts, .ias-sr-drag, .ias-addins, button, a, input, select, textarea, label, summary")) return;
      // the type + title + badges lines already open the editor (ias-studio-tools.js initListClick)
      if (t.closest(".project-name, .project-date")) return;
      var row = t.closest(".project-list-item.ias-sr");
      var ed = row && row.querySelector(".ias-sec-edit");
      if (ed) ed.click();
    });
    list.addEventListener("pointerdown", function (e) {
      var hd = e.target && e.target.closest && e.target.closest(".ias-sr-drag");
      if (hd && e.button === 0) srDrag(list, hd, e);
    });
  }
  // keys: handled first (window, capture) so the studio's own shortcuts never see them
  W.addEventListener("keydown", function (e) {
    var t = e.target;
    if (!t || !t.closest || !t.closest("#sections-list")) return;
    var list = t.closest("#sections-list");
    if (rowMenu && rowMenu.menu.contains(t)) {
      var it = srItems(rowMenu.menu), i = it.indexOf(t), n = it.length;
      var go = function (j) { e.preventDefault(); e.stopImmediatePropagation(); if (n) it[(j + n) % n].focus(); };
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeRowMenu(true); }
      else if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(n - 1);
      else if (e.key === "Tab") closeRowMenu(false);
      return;
    }
    if (!t.classList.contains("ias-sr")) return;
    var idx = srIdx(t);
    if ((e.key === "Enter" || e.key === " ") && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      var ed = t.querySelector(".ias-sec-edit");
      if (ed) ed.click();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault(); e.stopImmediatePropagation();
      srMove(list, idx, idx + (e.key === "ArrowUp" ? -1 : 1));
    }
  }, true);
  IAS.sectionRows = { bind: bindSectionRows, move: function (from, to) { var l = document.getElementById("sections-list"); return l ? srMove(l, from, to) : false; } };
  function bindRowsNow() { var l = document.getElementById("sections-list"); if (l) bindSectionRows(l); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindRowsNow); else bindRowsNow();

  // "Pick from library" anywhere (Title card "Change picture…", a gallery's "Choose picture…", the section
  // editor's picture button): IAS.pictures2d.openLibrary({ anchor, current, onPick(src, alt), title })
  var LIB = null;
  function closeLibrary() { if (LIB) { LIB.remove(); LIB = null; document.removeEventListener("pointerdown", libOut, true); document.removeEventListener("keydown", libKey, true); } }
  function libOut(e) { if (LIB && !LIB.contains(e.target)) closeLibrary(); }
  function libKey(e) { if (LIB && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeLibrary(); } }
  function openLibrary(o) {
    o = o || {};
    // B2: the text editor's picture button: once the picture is in, ask for its caption and credit
    if (o.anchor && o.anchor.closest && o.anchor.closest("#article-section-modal .ql-toolbar") && !o.__cap) {
      var o2 = Object.assign({}, o), before = editorImgs();
      o2.__cap = true;
      var pick0 = o.onPick, file0 = o.onFile;
      if (pick0) o2.onPick = function (u, alt) { var r = pick0(u, alt); watchNewPicture(before, u, 4000); return r; };
      if (file0) o2.onFile = function () { var r = file0(); watchNewPicture(before, null, 120000); return r; };
      o = o2;
    }
    build(); // the toolbar's CSS (ias-2d-editor.css) is loaded by build()
    closeLibrary();
    LIB = h("div", { class: "ias-pt ias-pt-lib ias-safety-ui", role: "dialog", "aria-label": o.title || "Pick a picture" });
    LIB.appendChild(h("div", { class: "ias-pt-head" }, [h("p", { class: "ias-pt-t", text: o.title || "Pick a picture" }),
      h("button", { type: "button", class: "ias-pt-x", "aria-label": "Close", title: "Close (Esc)", text: "✕", onclick: closeLibrary })]));
    var host = h("div", { class: "ias-pt-host" });
    LIB.appendChild(host);
    if (o.onFile) LIB.appendChild(h("div", { class: "ias-pt-row" }, [h("button", { type: "button", class: "ias-pt-b", text: "From my computer…", onclick: function () { closeLibrary(); o.onFile(); } })]));
    document.body.appendChild(LIB);
    panel("library", host, { current: o.current, fileLabel: o.onFile ? "From my computer…" : null, onPick: function (u, alt) { closeLibrary(); if (o.onPick) o.onPick(u, alt); }, onClose: closeLibrary });
    var r = o.anchor && o.anchor.getBoundingClientRect ? o.anchor.getBoundingClientRect() : { left: 16, bottom: 80, top: 80 };
    var w = LIB.offsetWidth || 360, hh = LIB.offsetHeight || 300;
    var top = r.bottom + 6;
    if (top + hh > innerHeight - 8) top = Math.max(8, r.top - hh - 6);
    LIB.style.left = Math.round(Math.min(Math.max(8, r.left), innerWidth - w - 8)) + "px";
    LIB.style.top = Math.round(Math.min(Math.max(8, top), innerHeight - hh - 8)) + "px";
    LIB.style.zIndex = "10080";
    setTimeout(function () { document.addEventListener("pointerdown", libOut, true); document.addEventListener("keydown", libKey, true); var c = LIB && LIB.querySelector(".ias-pt-cell"); if (c) c.focus(); }, 0);
    return LIB;
  }

  IAS.pictures2d = {
    openLibrary: openLibrary,
    closeLibrary: closeLibrary,
    renderVisualsGrid: renderVisualsGrid,
    strip: strip,
    markPlaceholders: markPlaceholders,
    slots: allSlots,
    slotsOf: slotsOf,
    isPlaceholder: isPlaceholder,
    isSample: isSample,
    stamp: stamp,
    open: open,
    close: close,
    panel: panel,
    replace: replaceWith,
    // B3: after a new picture section opens in the section dialog, ask for its caption and credit
    askCaption: function (src) { watchNewPicture([], src, 5000); },
    _entries: function () { var d = fdoc(); return d ? entries(d) : []; },
    _state: T,
  };
})();
