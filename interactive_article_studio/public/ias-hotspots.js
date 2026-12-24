/* ias-hotspots.js — picture hotspots: icon set, types, on-picture editor and the reader runtime.
 * Plain JS, classic script, window.IAS. Loaded in <head> of index.html (before ias-story.js, so
 * its keydown capture listener runs before the studio's global Delete / arrow shortcuts).
 *
 *   IAS.hotspotIcons            { type: svg-string }   colour paper-cut icons (pickers, cards)
 *   IAS.hotspots.icon(type, {mono, size})            one icon; mono = currentColor (inside dots)
 *   IAS.hotspots.types          [{ id, label, fields:[[key,label,kind]], note }]
 *   IAS.hotspots.normType(t)    "eye" (old files) -> "image"; unknown -> "info"
 *   IAS.hotspots.pct(h, m)      marker position in % of the picture {x, y}
 *   IAS.hotspots.exportMarkup(h, alt)   reader HTML for one hotspot picture
 *   IAS.hotspots.readerAssets() <style> + <script> for the exported page (popup cards)
 *   IAS.hotspots.pictures()     the pop-up pictures placed in the article (for Check), read-only
 *   IAS.hotspots.editor         open(hotspot|null), close(), save() — the #hotspot-modal editor
 *
 * DATA (hotspotsList[i]; unchanged format): { id, name, image, imageWidth, imageHeight,
 *   size? ("" = wide | "text" | "full": width in the article, see ias-design .ias-pic), coords:"natural", markers:[{ id, type, x, y, title, text, image, videoUrl, audioUrl, url,
 *   name, value, answer }] }. x / y are pixels of the picture's natural size (what templates/api.js
 *   and the export always assumed). The old editor stored pixels of the on-screen preview instead;
 *   those markers (id "marker-<time>-0.<random>", no `coords`) are scaled once when read.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.hotspots) return;

  /* ───────────────────────── icon set ───────────────────────── */
  var INK = "#1B1A17", RED = "#D6452F", TEAL = "#2E8C99", OCHRE = "#E3A23B";
  // piece = the cut-paper shape (filled), lines = ink strokes on top. 24×24 grid.
  var ICONS = {
    info: { tint: TEAL, piece: '<circle cx="12" cy="12" r="9"/>', lines: '<path d="M12 11v6"/><path d="M12 7.4v.1"/>' },
    text: { tint: OCHRE, piece: '<rect x="4" y="3.5" width="16" height="17" rx="2.6"/>', lines: '<path d="M8 8.5h8"/><path d="M8 12h8"/><path d="M8 15.5h5"/>' },
    image: { tint: TEAL, piece: '<rect x="3" y="5" width="18" height="14" rx="2.6"/>', lines: '<path d="M4.5 17.5l4.8-5 3.7 3.8 2.4-2.4 4.1 3.6"/><circle cx="15.6" cy="9.4" r="1.5"/>' },
    video: { tint: RED, piece: '<rect x="3" y="10.5" width="18" height="9.5" rx="2"/><path d="M3.3 8.4l15.6-4.2.8 2.9-15.6 4.2z"/>', lines: '<path d="M7.6 7.1l2.1 2.4"/><path d="M12.4 5.8l2.1 2.4"/><path d="M3 10.5h18"/>' },
    audio: { tint: TEAL, piece: '<rect x="3.5" y="13" width="4.6" height="7.2" rx="1.8"/><rect x="15.9" y="13" width="4.6" height="7.2" rx="1.8"/>', lines: '<path d="M4.2 15.5V12a7.8 7.8 0 0 1 15.6 0v3.5"/>' },
    link: { tint: TEAL, piece: '<circle cx="12" cy="12" r="9"/>', lines: '<path d="M10.6 13.4a3 3 0 0 0 4.2 0l2.3-2.3a3 3 0 0 0-4.2-4.2l-.8.8"/><path d="M13.4 10.6a3 3 0 0 0-4.2 0l-2.3 2.3a3 3 0 0 0 4.2 4.2l.8-.8"/>' },
    quote: { tint: TEAL, piece: '<path d="M5.5 4h13A2.5 2.5 0 0 1 21 6.5v8a2.5 2.5 0 0 1-2.5 2.5h-7L7 20.5V17H5.5A2.5 2.5 0 0 1 3 14.5v-8A2.5 2.5 0 0 1 5.5 4z"/>', lines: '<path d="M8.6 8.4c-1.1.6-1.6 1.6-1.6 3h2.2v-1.9"/><path d="M13.6 8.4c-1.1.6-1.6 1.6-1.6 3h2.2v-1.9"/>' },
    stat: { tint: TEAL, piece: '<rect x="4.2" y="15" width="4" height="5.2" rx=".8"/><rect x="10" y="12.2" width="4" height="8" rx=".8"/><rect x="15.8" y="10" width="4" height="10.2" rx=".8"/>', lines: '<path d="M3 20.6h18"/><path d="M4.4 11.2l5-4.4 3.4 2.4 6.6-5.6"/><path d="M15.6 3.6h3.8v3.8"/>' },
    pin: { tint: RED, piece: '<path d="M12 21.2s-6.6-6-6.6-11.3a6.6 6.6 0 0 1 13.2 0c0 5.3-6.6 11.3-6.6 11.3z"/>', lines: '<circle cx="12" cy="9.9" r="2.3"/>' },
    qa: { tint: TEAL, piece: '<path d="M5.5 3.8h13A2.5 2.5 0 0 1 21 6.3v8a2.5 2.5 0 0 1-2.5 2.5h-7l-4.5 3.6v-3.6H5.5A2.5 2.5 0 0 1 3 14.3v-8a2.5 2.5 0 0 1 2.5-2.5z"/>', lines: '<path d="M9.9 8.4a2.2 2.2 0 1 1 3 2.1c-.6.3-.9.8-.9 1.4v.3"/><path d="M12 14.5v.1"/>' },
    warning: { tint: OCHRE, piece: '<path d="M10.4 4.6a1.85 1.85 0 0 1 3.2 0l7.3 12.7a1.85 1.85 0 0 1-1.6 2.8H4.7a1.85 1.85 0 0 1-1.6-2.8z"/>', lines: '<path d="M12 9.4v4.4"/><path d="M12 16.8v.1"/>' },
  };
  function icon(type, o) {
    o = o || {};
    var d = ICONS[normType(type)] || ICONS.info;
    var s = o.size || 24;
    var head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="' + s + '" height="' + s +
      '" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">';
    if (o.mono) {
      return head + '<g fill="currentColor" opacity=".24">' + d.piece + "</g>" +
        '<g stroke="currentColor" stroke-width="2.2">' + d.lines + "</g></svg>";
    }
    return head +
      '<g fill="' + INK + '" opacity=".2" transform="translate(1.1 1.3)">' + d.piece + "</g>" +
      '<g fill="' + d.tint + '">' + d.piece + "</g>" +
      '<g stroke="' + INK + '" stroke-width="2">' + d.lines + "</g></svg>";
  }

  /* ───────────────────────── types ───────────────────────── */
  var TYPES = [
    { id: "info", label: "Info note", fields: [["title", "Title (optional)"], ["text", "Text", "area"]] },
    { id: "text", label: "Text", fields: [["title", "Heading (optional)"], ["text", "Text", "area"]] },
    { id: "image", label: "Picture", fields: [["image", "Picture", "image"], ["title", "Title (optional)"], ["text", "Caption", "area"]] },
    { id: "video", label: "Video", fields: [["videoUrl", "Video", "video"], ["title", "Title (optional)"], ["text", "Caption", "area"]],
      note: "Never plays by itself. Starts with the sound off; the reader can turn it on." },
    { id: "audio", label: "Audio clip", fields: [["audioUrl", "Audio", "audio"], ["title", "Title (optional)"], ["text", "Caption", "area"]],
      note: "Never plays by itself: the reader presses play." },
    { id: "link", label: "Link", fields: [["url", "Web address (https://…)", "url"], ["title", "Link text"], ["text", "Short description (optional)", "area"]],
      note: "Opens in a new tab. Only http:// and https:// addresses." },
    { id: "quote", label: "Quote", fields: [["text", "Quote", "area"], ["name", "Who said it"], ["title", "Role or place (optional)"], ["image", "Photo of the person (optional)", "image"]] },
    { id: "stat", label: "Number", fields: [["value", "Number (for example 42%)"], ["title", "What it counts"], ["text", "More detail (optional)", "area"]] },
    { id: "pin", label: "Place", fields: [["title", "Place name"], ["text", "About this place", "area"]] },
    { id: "qa", label: "Question", fields: [["title", "Question"], ["answer", "Answer (shown when the reader taps)", "area"]] },
    { id: "warning", label: "Warning", fields: [["title", "Warning"], ["text", "Details", "area"]] },
  ];
  var TYPE = {};
  TYPES.forEach(function (t) { TYPE[t.id] = t; });
  var KEYS = ["title", "text", "image", "videoUrl", "audioUrl", "url", "name", "value", "answer"];

  function normType(t) {
    t = String(t || "");
    if (t === "eye") return "image";
    return TYPE[t] ? t : "info";
  }
  IAS.hotspotIcons = {};
  TYPES.forEach(function (t) { IAS.hotspotIcons[t.id] = icon(t.id); });

  /* Paper-cut picture icons (ComfyUI, ui-assets/hotspot-icons/*.webp) for the type picker, the list
   * rows and the popup card header. The tiny dots on the picture keep the crisp SVG glyphs above.
   * Exports embed the used ones as data: URLs (fetched once here) so the page stays one file. */
  var ART_DIR = "ui-assets/hotspot-icons/";
  var ART = { info: "info", text: "text", image: "image", video: "video", audio: "audio", link: "link",
    quote: "quote", stat: "stat", pin: "pin", qa: "question", warning: "warning", person: "person" };
  var ART_DATA = {};
  function artUrl(type) { return ART_DIR + (ART[type] || ART[normType(type)]) + ".webp"; }
  function artImg(type, size) {
    var s = size || 28;
    return '<img src="' + artUrl(type) + '" alt="" width="' + s + '" height="' + s + '" loading="lazy" decoding="async" draggable="false" style="border-radius:22%;flex:none;display:block">';
  }
  var artLoading = null;
  function loadArt() {
    if (artLoading || typeof fetch !== "function" || typeof FileReader === "undefined") return artLoading;
    artLoading = Promise.all(Object.keys(ART).map(function (k) {
      return fetch(artUrl(k)).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) {
        if (!b || !/^image\/webp/.test(b.type || "image/webp")) return;
        return new Promise(function (res) {
          var fr = new FileReader();
          fr.onload = function () { if (/^data:image\/webp;base64,/.test(String(fr.result))) ART_DATA[k] = String(fr.result); res(); };
          fr.onerror = function () { res(); };
          fr.readAsDataURL(b);
        });
      }).catch(function () {});
    }));
    return artLoading;
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("load", function () { setTimeout(loadArt, 2500); });
  }

  /* ───────────────────────── coordinates ───────────────────────── */
  var LEGACY_ID = /^marker-\d+-0\.\d+$/;
  // Width the old editor showed the picture at (modal 1200 px - padding - border, smaller screens less).
  function legacyWidth() {
    var vw = (typeof window !== "undefined" && window.innerWidth) || 1280;
    return Math.min(1116, Math.max(240, vw - 132));
  }
  function num(v) { v = parseFloat(v); return isFinite(v) ? v : 0; }
  function clamp(v) { return Math.max(0, Math.min(100, v)); }
  // marker position in percent of the picture
  function pct(h, m) {
    var W = num(h && h.imageWidth), H = num(h && h.imageHeight);
    var x = num(m && m.x), y = num(m && m.y);
    if (!(W > 0 && H > 0)) return { x: clamp(x), y: clamp(y) };
    if (!h.coords && m && LEGACY_ID.test(String(m.id || ""))) {
      var f = W / Math.min(W, legacyWidth());
      x *= f; y *= f;
    }
    return { x: clamp((x / W) * 100), y: clamp((y / H) * 100) };
  }

  /* ───────────────────────── helpers ───────────────────────── */
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function markerLabel(m) {
    var t = TYPE[normType(m.type)];
    var s = String(m.title || m.name || m.value || m.text || "").replace(/\s+/g, " ").trim();
    if (s.length > 48) s = s.slice(0, 47) + "…";
    return s || t.label;
  }
  function cleanMarker(m) {
    var out = { type: normType(m.type) };
    KEYS.forEach(function (k) { if (m[k] != null && m[k] !== "") out[k] = String(m[k]); });
    return out;
  }

  /* ───────────────────────── export (reader) ───────────────────────── */
  // picture size in the article (ias-design css: .ias-pic); "" = wide
  var SIZES = { text: 1, wide: 1, full: 1 };
  function exportMarkup(h, alt) {
    var nat = Math.round(num(h && h.imageWidth));
    var size = h && SIZES[h.size] ? h.size : "";
    var html = '<div class="hotspot-container ias-hsp ias-pic"' + (size ? ' data-ias-size="' + size + '"' : "") + (nat > 0 ? ' data-ias-nat="' + nat + '"' : "") +
      ' style="position: relative;' + (nat > 0 ? " --ias-nat: " + nat + "px;" : "") + '">' +
      '<img src="' + esc(h.image) + '" style="width: 100%; height: auto; display: block;" alt="' + esc(alt || h.name || "") + '">';
    (h.markers || []).forEach(function (m, i) {
      var p = pct(h, m), d = cleanMarker(m), t = TYPE[d.type];
      html += '<button type="button" class="hotspot-marker ias-hsp-dot" data-type="' + d.type + '" style="left: ' +
        p.x.toFixed(3) + "%; top: " + p.y.toFixed(3) + '%;" aria-haspopup="dialog" aria-label="' +
        esc((i + 1) + ". " + markerLabel(m) + " (" + t.label + ")") + '" data-hs="' + esc(JSON.stringify(d)) + '">' +
        icon(d.type, { mono: true, size: 20 }) + "</button>";
    });
    return html + "</div>";
  }

  var READER_CSS = [
    ".ias-hsp{position:relative}",
    ".ias-hsp-dot{position:absolute;box-sizing:border-box;width:40px;height:40px;margin:0;padding:0;border-radius:50%;border:3px solid #fff;",
    "background:var(--ias-accent,var(--ias-brand-accent,#D6452F));color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;",
    "transform:translate(-50%,-50%);box-shadow:2px 3px 0 rgba(27,26,23,.28),0 3px 10px rgba(0,0,0,.25);transition:scale .15s ease;touch-action:manipulation;z-index:2}",
    ".ias-hsp-dot:hover{scale:1.12}.ias-hsp-dot:focus-visible{outline:3px solid #1B1A17;outline-offset:3px}",
    ".ias-hsp-dot svg{width:21px;height:21px;display:block}",
    "@media (max-width:600px){.ias-hsp-dot{width:34px;height:34px;border-width:2.5px}.ias-hsp-dot svg{width:18px;height:18px}}",
    ".ias-hsp-back{position:fixed;inset:0;z-index:10000;background:rgba(27,26,23,.45);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}",
    ".ias-hsp-card{position:relative;box-sizing:border-box;width:min(520px,100%);max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:auto;",
    "background:#FBF8F2;color:#1B1A17;border-radius:14px;padding:20px 22px 22px;box-shadow:6px 8px 0 rgba(27,26,23,.18),0 18px 50px rgba(0,0,0,.3);",
    "font:16px/1.55 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:left}",
    ".ias-hsp-card.is-warning{border-left:6px solid #D6452F}",
    ".ias-hsp-kicker{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#5b574f;margin:0 40px 8px 0}",
    ".ias-hsp-art{width:40px;height:40px;border-radius:9px;display:block;flex:none}",
    ".ias-hsp-card h3{font:600 21px/1.3 Georgia,'Times New Roman',serif;margin:0 0 8px}",
    ".ias-hsp-card p{margin:0 0 10px;white-space:pre-line}",
    ".ias-hsp-x{position:absolute;top:10px;right:10px;width:36px;height:36px;border-radius:50%;border:0;background:#F4EFE6;color:#1B1A17;font-size:22px;line-height:1;cursor:pointer}",
    ".ias-hsp-x:focus-visible,.ias-hsp-card a:focus-visible,.ias-hsp-card button:focus-visible{outline:3px solid #2E8C99;outline-offset:2px}",
    ".ias-hsp-media{display:block;width:100%;max-height:55vh;object-fit:contain;border-radius:10px;margin:4px 0 12px;background:#F4EFE6}",
    ".ias-hsp-card audio{width:100%;margin:4px 0 12px}",
    ".ias-hsp-stat{font:700 44px/1.1 Georgia,'Times New Roman',serif;color:var(--ias-accent,var(--ias-brand-accent,#D6452F));margin:2px 0 6px}",
    ".ias-hsp-quote{margin:0 0 10px;font:italic 19px/1.5 Georgia,'Times New Roman',serif}",
    ".ias-hsp-who{display:flex;align-items:center;gap:12px;font-size:14px}.ias-hsp-who img{width:56px;height:56px;border-radius:50%;object-fit:cover}",
    ".ias-hsp-btn{display:inline-block;padding:10px 16px;border-radius:8px;border:0;background:#1B1A17;color:#FBF8F2;font:600 15px/1.2 inherit;text-decoration:none;cursor:pointer}",
    ".ias-hsp-host{display:block;font-size:13px;color:#5b574f;margin-top:6px}",
    "@media (max-width:600px){.ias-hsp-back{align-items:flex-end;padding:0}.ias-hsp-card{width:100%;border-radius:16px 16px 0 0;max-height:85vh;max-height:85dvh;padding:18px 18px 24px}}",
  ].join("");

  // Runs in the exported page. Builds the card with DOM APIs only (no innerHTML of article data).
  function readerRuntime(ICONS_JSON, LABELS_JSON, ART_JSON) {
    if (window.__iasHsp) return;
    window.__iasHsp = 1;
    var ICON = ICONS_JSON, LABEL = LABELS_JSON, ART = ART_JSON || {};
    function url(u, kind) {
      u = String(u || "").trim();
      if (!u) return "";
      var m = /^([a-z][a-z0-9+.\-]*):/i.exec(u);
      if (!m) return kind === "link" ? "" : u; // relative file next to the page (uploads/…)
      var s = m[1].toLowerCase();
      if (s === "http" || s === "https") return u;
      if (s === "data" && kind !== "link" && new RegExp("^data:" + kind + "/", "i").test(u) && !/^data:image\/svg/i.test(u)) return u;
      if (s === "blob" && kind !== "link") return u;
      return "";
    }
    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null && text !== "") e.textContent = String(text);
      return e;
    }
    var open = null;
    function close() {
      if (!open) return;
      var o = open;
      open = null;
      o.back.querySelectorAll("video,audio").forEach(function (m) { try { m.pause(); } catch (e) {} });
      o.back.remove();
      document.removeEventListener("keydown", onKey, true);
      try { o.from.focus({ preventScroll: true }); } catch (e) {}
    }
    function onKey(e) {
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "Tab") {
        var f = open.card.querySelectorAll("button,a[href],video[controls],audio[controls],[tabindex='0']");
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    function show(btn) {
      close();
      var d;
      try { d = JSON.parse(btn.getAttribute("data-hs") || "{}") || {}; } catch (e) { d = {}; }
      var type = ICON[d.type] ? d.type : "info";
      var back = el("div", "ias-hsp-back");
      var card = el("div", "ias-hsp-card is-" + type);
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-modal", "true");
      var id = "ias-hsp-t" + Math.floor(Math.random() * 1e9);
      var kick = el("div", "ias-hsp-kicker");
      var ic;
      if (ART && ART[type]) { ic = el("img", "ias-hsp-art"); ic.src = ART[type]; ic.alt = ""; ic.width = 40; ic.height = 40; }
      else { ic = el("span"); ic.innerHTML = ICON[type]; } // static icon from this script, not article data
      kick.appendChild(ic);
      kick.appendChild(el("span", "", LABEL[type]));
      kick.id = id;
      card.setAttribute("aria-labelledby", id);
      card.appendChild(kick);
      var x = el("button", "ias-hsp-x", "\u00d7");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      x.addEventListener("click", close);
      card.appendChild(x);
      function title() { if (d.title) { var h = el("h3", "", d.title); h.id = id + "h"; card.setAttribute("aria-labelledby", id + " " + id + "h"); card.appendChild(h); } }
      function text(k) { if (d[k || "text"]) card.appendChild(el("p", "", d[k || "text"])); }
      var src;
      if (type === "image") {
        src = url(d.image, "image");
        if (src) { var im = el("img", "ias-hsp-media"); im.src = src; im.alt = d.title || d.text || ""; card.appendChild(im); }
        title(); text();
      } else if (type === "video") {
        src = url(d.videoUrl, "video");
        if (src) {
          var v = el("video", "ias-hsp-media");
          v.controls = true; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "metadata";
          v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
          v.src = src;
          card.appendChild(v);
        }
        title(); text();
      } else if (type === "audio") {
        title();
        src = url(d.audioUrl, "audio");
        if (src) { var a = el("audio"); a.controls = true; a.preload = "none"; a.src = src; card.appendChild(a); }
        text();
      } else if (type === "link") {
        title(); text();
        src = url(d.url, "link");
        if (src) {
          var l = el("a", "ias-hsp-btn", "Open link \u2197");
          l.href = src; l.target = "_blank"; l.rel = "noopener noreferrer";
          card.appendChild(l);
          try { card.appendChild(el("span", "ias-hsp-host", new URL(src).hostname)); } catch (e) {}
        }
      } else if (type === "quote") {
        if (d.text) card.appendChild(el("blockquote", "ias-hsp-quote", "\u201c" + d.text + "\u201d"));
        var who = el("div", "ias-hsp-who");
        src = url(d.image, "image") || ART.person;
        if (src) { var ph = el("img"); ph.src = src; ph.alt = src === ART.person ? "" : d.name || ""; who.appendChild(ph); }
        var nm = el("div");
        if (d.name) nm.appendChild(el("strong", "", d.name));
        if (d.title) { if (d.name) nm.appendChild(document.createElement("br")); nm.appendChild(el("span", "", d.title)); }
        who.appendChild(nm);
        card.appendChild(who);
      } else if (type === "stat") {
        if (d.value) card.appendChild(el("div", "ias-hsp-stat", d.value));
        title(); text();
      } else if (type === "qa") {
        title();
        if (d.answer) {
          var ans = el("p", "", d.answer);
          ans.hidden = true;
          ans.id = id + "a";
          var b = el("button", "ias-hsp-btn", "Show answer");
          b.type = "button";
          b.setAttribute("aria-expanded", "false");
          b.setAttribute("aria-controls", ans.id);
          b.addEventListener("click", function () {
            ans.hidden = !ans.hidden;
            b.setAttribute("aria-expanded", ans.hidden ? "false" : "true");
            b.textContent = ans.hidden ? "Show answer" : "Hide answer";
          });
          card.appendChild(b);
          card.appendChild(ans);
          ans.style.marginTop = "12px";
        }
      } else {
        title(); text();
      }
      back.appendChild(card);
      back.addEventListener("click", function (e) { if (e.target === back) close(); });
      document.body.appendChild(back);
      open = { back: back, card: card, from: btn };
      document.addEventListener("keydown", onKey, true);
      x.focus({ preventScroll: true });
    }
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest(".ias-hsp-dot");
      if (!b || e.defaultPrevented) return;
      e.preventDefault();
      show(b);
    });
  }

  // used: list of type ids in the article (only their pictures are embedded)
  function readerAssets(used) {
    var mono = {}, labels = {}, art = {};
    TYPES.forEach(function (t) { mono[t.id] = icon(t.id, { size: 22 }); labels[t.id] = t.label; });
    (used || TYPES.map(function (t) { return t.id; })).forEach(function (t) {
      t = normType(t);
      if (ART_DATA[t]) art[t] = ART_DATA[t];
      if (t === "quote" && ART_DATA.person) art.person = ART_DATA.person;
    });
    var js = "(" + readerRuntime.toString() + ")(" + JSON.stringify(mono) + "," + JSON.stringify(labels) + "," + JSON.stringify(art) + ");";
    js = js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
    return '<style id="ias-hsp-css">' + READER_CSS + "</style>\n<script id=\"ias-hsp-js\">" + js + "<\/script>";
  }

  /* ───────────────────────── editor (#hotspot-modal) ───────────────────────── */
  var S = { session: 0, hotspot: null, img: null, markers: [], sel: null, nextType: "info", open: false };
  var R = null; // DOM refs
  var EDITOR_CSS = [
    ".ias-hse{margin:14px 0 0}",
    ".ias-hse-drop{border:2px dashed var(--rule,#d8d0c2);border-radius:12px;padding:26px 16px;text-align:center;color:var(--ink-2,#5b574f);background:var(--paper,#FBF8F2)}",
    ".ias-hse-drop.is-over,.ias-hse-frame.is-over{outline:3px solid #2E8C99;outline-offset:3px}",
    ".ias-hse-types{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px;padding:0;border:0}",
    ".ias-hse-types legend{font-weight:600;font-size:13px;margin:0 0 6px;padding:0}",
    ".ias-hse-type{display:inline-flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border:1.5px solid var(--rule,#d8d0c2);border-radius:999px;background:#fefdfc;color:#1B1A17;font:500 13px/1.2 inherit;cursor:pointer}",
    ".ias-hse-type[aria-checked=true]{border-color:#1B1A17;background:#f2f0ed;box-shadow:inset 0 0 0 1px #1B1A17}",
    ".ias-hse-type:focus-visible{outline:3px solid #2E8C99;outline-offset:2px}",
    ".ias-hse-hint{font-size:13px;color:var(--ink-2,#5b574f);margin:0 0 10px}",
    ".ias-hse-main{display:flex;gap:18px;align-items:flex-start}",
    ".ias-hse-stagewrap{flex:1 1 auto;min-width:0}",
    "#hotspot-canvas-container.ias-hse-stage{position:static;margin:0;border:0;display:block;max-height:none;overflow:visible;text-align:center;background:#f2f0ed;border-radius:10px;padding:8px}",
    ".ias-hse-frame{position:relative;display:inline-block;max-width:100%;line-height:0;cursor:crosshair;touch-action:manipulation;user-select:none;-webkit-user-select:none}",
    ".ias-hse-frame img{display:block;max-width:100%;max-height:62vh;width:auto;height:auto;-webkit-user-drag:none;pointer-events:auto}",
    ".ias-hse .ias-hse-dot{position:absolute;box-sizing:border-box;width:36px;height:36px;margin:0;padding:0;border-radius:50%;border:3px solid #fff;",
    "background:var(--ias-accent,#D6452F);color:#fff;display:flex;align-items:center;justify-content:center;font-size:0;cursor:grab;transform:translate(-50%,-50%);",
    "box-shadow:2px 3px 0 rgba(27,26,23,.3),0 2px 8px rgba(0,0,0,.25);touch-action:none;z-index:2;transition:scale .12s}",
    ".ias-hse .ias-hse-dot:hover{scale:1.1;transform:translate(-50%,-50%)}",
    ".ias-hse .ias-hse-dot.is-drag{cursor:grabbing;scale:1.15;transition:none}",
    ".ias-hse .ias-hse-dot.is-sel{box-shadow:0 0 0 3px #1B1A17,0 0 0 6px #fff,2px 3px 0 6px rgba(27,26,23,.25)}",
    ".ias-hse .ias-hse-dot:focus-visible{outline:3px solid #2E8C99;outline-offset:5px}",
    ".ias-hse-dot svg{width:19px;height:19px}",
    ".ias-hse-num{position:absolute;top:-9px;right:-9px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#1B1A17;color:#fff;font:700 11px/18px system-ui,sans-serif}",
    ".ias-hse-side{flex:0 0 300px;max-width:300px;min-height:620px}", /* steady height: the dialog does not jump while the form changes */
    ".ias-hse-list{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-direction:column;gap:4px;max-height:220px;overflow:auto}",
    ".ias-hse-row{display:flex;align-items:center;gap:4px}",
    ".ias-hse-rowsel{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:6px 8px;border:1.5px solid transparent;border-radius:8px;background:#fefdfc;color:#1B1A17;text-align:left;font:500 13px/1.3 inherit;cursor:pointer}",
    ".ias-hse-rowsel[aria-pressed=true]{border-color:#1B1A17;background:#f2f0ed}",
    ".ias-hse-rowsel b{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#1B1A17;color:#fff;font:700 11px/18px system-ui,sans-serif;text-align:center}",
    ".ias-hse-rowsel span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".ias-hse-rowdel{flex:0 0 auto;width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:#a33222;cursor:pointer;font-size:16px}",
    ".ias-hse-rowdel:hover{background:#f6e2dc}",
    ".ias-hse-form{border-top:1px solid var(--rule,#d8d0c2);padding-top:10px}",
    ".ias-hse-form label{display:block;font-size:13px;font-weight:600;margin:8px 0 4px}",
    ".ias-hse-form input[type=text],.ias-hse-form input[type=url],.ias-hse-form textarea,.ias-hse-form select{width:100%;box-sizing:border-box}",
    ".ias-hse-form textarea{min-height:70px}",
    ".ias-hse-note{font-size:12px;color:var(--ink-2,#5b574f);margin:6px 0 0}",
    ".ias-hse-mediarow{display:flex;gap:6px;align-items:center}.ias-hse-mediarow input[type=text]{flex:1;min-width:0}",
    ".ias-hse-mediarow button{flex:none;padding:7px 10px;border-radius:6px;border:1.5px solid #1B1A17;background:#fefdfc;color:#1B1A17;font:600 13px/1.2 inherit;cursor:pointer}",
    ".ias-hse-choose{display:inline-block;margin:2px 0 6px;padding:8px 14px;border-radius:8px;border:1.5px solid #1B1A17;background:#1B1A17;color:#fff;font:600 13.5px/1.2 inherit;cursor:pointer}",
    ".ias-hse-choose:focus-visible{outline:3px solid #2E8C99;outline-offset:2px}",
    "@media (prefers-color-scheme: dark){:root:not([data-theme=light]) .ias-hse-choose{background:#ece6da;border-color:#ece6da;color:#17161a}}",
    ":root[data-theme=dark] .ias-hse-choose{background:#ece6da;border-color:#ece6da;color:#17161a}",
    ".ias-hse-thumb{display:block;max-width:100%;max-height:90px;margin-top:6px;border-radius:6px}",
    ".ias-hse-del{margin-top:14px;width:100%;padding:8px 10px;border:1.5px solid #D6452F;border-radius:8px;background:#fff;color:#a33222;font-weight:600;cursor:pointer}",
    ".ias-hse-del:hover{background:#f6e2dc}",
    ".ias-hse-size{margin-left:auto;display:flex;align-items:center;gap:6px;font:500 13px inherit}.ias-hse-size select{width:auto;margin:0;padding:4px 6px}",
    ".ias-hse-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 0}.ias-hse-tools button{padding:5px 10px;border-radius:6px;border:1px solid var(--rule,#d8d0c2);background:#fefdfc;cursor:pointer;font:500 13px inherit}",
    ".ias-hse-tools button:disabled{opacity:.45;cursor:default}",
    ".ias-hse-empty{font-size:13px;color:var(--ink-2,#5b574f);margin:0}",
    "@media (max-width:820px){.ias-hse-main{flex-direction:column}.ias-hse-side{flex:none;max-width:none;width:100%;min-height:0}}",
  ].join("");

  function $(id) { return document.getElementById(id); }
  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function uid() { return "hs-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36); }
  function find(id) { for (var i = 0; i < S.markers.length; i++) if (S.markers[i].id === id) return i; return -1; }
  function cur() { var i = find(S.sel); return i >= 0 ? S.markers[i] : null; }

  function build() {
    if (R) return R;
    var root = $("ias-hse");
    if (!root) return null;
    if (!$("ias-hse-css")) {
      var st = document.createElement("style");
      st.id = "ias-hse-css";
      st.textContent = EDITOR_CSS;
      document.head.appendChild(st);
    }
    root.className = "ias-hse";
    root.textContent = "";
    R = { root: root };
    // empty state: drop zone
    R.drop = mk("div", "ias-hse-drop");
    R.drop.appendChild(mk("p", "", "Choose a picture above, or drop a picture file here."));
    root.appendChild(R.drop);
    // editor
    R.ed = mk("div", "ias-hse-ed");
    R.types = mk("div", "ias-hse-types");
    R.types.setAttribute("role", "radiogroup");
    R.types.setAttribute("aria-label", "Type of the next hotspot");
    var lg = mk("div", "", "Next hotspot:");
    lg.style.cssText = "width:100%;font-weight:600;font-size:13px";
    R.types.appendChild(lg);
    TYPES.forEach(function (t) {
      var b = mk("button", "ias-hse-type");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.type = t.id;
      b.innerHTML = artImg(t.id, 30);
      b.appendChild(mk("span", "", t.label));
      b.addEventListener("click", function () { S.nextType = t.id; renderTypes(); });
      R.types.appendChild(b);
    });
    R.types.addEventListener("keydown", function (e) {
      var k = e.key, i = TYPES.findIndex(function (t) { return t.id === S.nextType; });
      if (k !== "ArrowRight" && k !== "ArrowLeft" && k !== "ArrowDown" && k !== "ArrowUp") return;
      e.preventDefault();
      i = (i + (k === "ArrowRight" || k === "ArrowDown" ? 1 : -1) + TYPES.length) % TYPES.length;
      S.nextType = TYPES[i].id;
      renderTypes();
      var b = R.types.querySelector('[data-type="' + S.nextType + '"]');
      if (b) b.focus();
    });
    R.ed.appendChild(R.types);
    R.ed.appendChild(mk("p", "ias-hse-hint",
      "Click or tap the picture to add a hotspot of this type. Drag a dot to move it. Select a dot to write its text; Delete removes it. With the keyboard: Tab to a dot, arrow keys move it (Shift = bigger steps)."));
    var main = mk("div", "ias-hse-main");
    var sw = mk("div", "ias-hse-stagewrap");
    R.stage = mk("div", "ias-hse-stage");
    R.stage.id = "hotspot-canvas-container";
    R.frame = mk("div", "ias-hse-frame");
    R.img = document.createElement("img");
    R.img.id = "hotspot-preview-image";
    R.img.alt = "";
    R.img.draggable = false;
    R.frame.appendChild(R.img);
    R.stage.appendChild(R.frame);
    sw.appendChild(R.stage);
    R.tools = mk("div", "ias-hse-tools");
    R.undo = mk("button", "", "Undo");
    R.undo.type = "button";
    R.redo = mk("button", "", "Redo");
    R.redo.type = "button";
    R.undo.addEventListener("click", function () { IAS.history && IAS.history.undo(); });
    R.redo.addEventListener("click", function () { IAS.history && IAS.history.redo(); });
    R.tools.appendChild(R.undo);
    R.tools.appendChild(R.redo);
    // size of the picture in the article (laptops / desktops; phones: always the screen width)
    var sz = mk("label", "ias-hse-size", "Size in the article ");
    R.size = document.createElement("select");
    R.size.id = "ias-hse-size";
    [["", "Wide (default)"], ["text", "Text width"], ["full", "Full width"]].forEach(function (o) {
      var op = document.createElement("option");
      op.value = o[0];
      op.textContent = o[1];
      R.size.appendChild(op);
    });
    R.size.title = "Wide: up to 1200 px, wider than the text. Text width: as wide as the text. Full width: edge to edge. Never bigger than the picture itself.";
    sz.appendChild(R.size);
    R.tools.appendChild(sz);
    sw.appendChild(R.tools);
    main.appendChild(sw);
    var side = mk("div", "ias-hse-side");
    side.appendChild(mk("div", "", "Hotspots on this picture")).style.cssText = "font-weight:600;font-size:13px;margin:0 0 6px";
    R.list = mk("ol", "ias-hse-list");
    R.list.setAttribute("aria-label", "Hotspots on this picture");
    side.appendChild(R.list);
    R.form = mk("div", "ias-hse-form");
    side.appendChild(R.form);
    main.appendChild(side);
    R.ed.appendChild(main);
    root.appendChild(R.ed);

    wireStage();
    wireDrop(root);
    window.addEventListener("ias:history", renderTools);
    var up = $("hotspot-image-upload");
    if (up) up.addEventListener("change", function () { var f = up.files && up.files[0]; if (f) readPicture(f); });
    // B4: the same picture chooser as everywhere else (your pictures, samples, my computer) instead of a bare file button
    if (up && !$("ias-hse-choose")) {
      var cb = mk("button", "ias-hse-choose", "Choose picture…");
      cb.type = "button";
      cb.id = "ias-hse-choose";
      cb.addEventListener("click", function () {
        var P2 = IAS.pictures2d;
        if (!(P2 && P2.openLibrary)) { up.click(); return; }
        P2.openLibrary({ anchor: cb, current: S.img ? S.img.src : null, title: S.img ? "Replace the picture" : "Choose the picture", onPick: function (u) { setPicture(u); }, onFile: function () { up.click(); } });
      });
      up.style.display = "none";
      up.parentNode.insertBefore(cb, up.nextSibling);
      var lab = document.querySelector('label[for="hotspot-image-upload"]');
      if (lab) lab.htmlFor = "ias-hse-choose";
    }
    return R;
  }

  /* picture */
  function readPicture(file) {
    if (!file || !/^image\//.test(file.type || "")) {
      notify("That file is not a picture.", "warning");
      return;
    }
    var fr = new FileReader();
    fr.onload = function () { setPicture(String(fr.result || "")); };
    fr.readAsDataURL(file);
  }
  function setPicture(src, done) {
    if (!R) return;
    var sid = S.session;
    var prev = S.img;
    R.img.onload = function () {
      if (sid !== S.session) return;
      S.img = { src: src, w: R.img.naturalWidth || 1000, h: R.img.naturalHeight || 1000 };
      render();
      if (done) done();
      else if (prev && prev.src !== src) {
        cmd("Hotspot: change picture", function () { setPicture(prev.src, function () {}); }, function () { setPicture(src, function () {}); });
      }
    };
    R.img.onerror = function () { if (sid === S.session) notify("Could not load that picture.", "error"); };
    R.img.src = src;
  }
  function wireDrop(root) {
    function hasFiles(e) {
      try { return Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") !== -1; } catch (er) { return false; }
    }
    root.addEventListener("dragover", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = "copy"; } catch (er) {}
      (S.img ? R.frame : R.drop).classList.add("is-over");
    });
    root.addEventListener("dragleave", function () { R.frame.classList.remove("is-over"); R.drop.classList.remove("is-over"); });
    root.addEventListener("drop", function (e) {
      R.frame.classList.remove("is-over");
      R.drop.classList.remove("is-over");
      if (!hasFiles(e)) { e.preventDefault(); return; } // e.g. a dot or the picture itself: never a new hotspot
      e.preventDefault();
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readPicture(f);
    });
  }

  /* pointer: click = add, drag a dot = move */
  var drag = null, down = null, lastPtr = 0;
  function pointPct(e) {
    var r = R.img.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
  }
  function wireStage() {
    var f = R.frame;
    f.addEventListener("dragstart", function (e) { e.preventDefault(); });
    f.addEventListener("pointerdown", function (e) {
      if (e.button > 0 || !S.img) return;
      lastPtr = Date.now();
      var dot = e.target.closest && e.target.closest(".ias-hse-dot");
      if (dot) {
        e.preventDefault();
        var m = S.markers[find(dot.dataset.markerId)];
        if (!m) return;
        select(m.id);
        var d2 = dotEl(m.id);
        if (d2) d2.focus({ preventScroll: true });
        try { (d2 || dot).setPointerCapture(e.pointerId); } catch (er) {}
        drag = { id: m.id, pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, from: { x: m.xp, y: m.yp }, el: d2 || dot };
        return;
      }
      if (e.target === R.img) down = { pid: e.pointerId, x: e.clientX, y: e.clientY };
    });
    f.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.pid) return;
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return;
      e.preventDefault();
      drag.moved = true;
      drag.el.classList.add("is-drag");
      var p = pointPct(e), m = S.markers[find(drag.id)];
      if (!p || !m) return;
      m.xp = p.x; m.yp = p.y;
      drag.el.style.left = p.x + "%";
      drag.el.style.top = p.y + "%";
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.pid) return;
      var d = drag;
      drag = null;
      d.el.classList.remove("is-drag");
      try { d.el.releasePointerCapture(e.pointerId); } catch (er) {}
      var m = S.markers[find(d.id)];
      if (!d.moved || !m) return;
      var to = { x: m.xp, y: m.yp }, id = d.id, from = d.from;
      cmd("Hotspot: move", function () { setPos(id, from); }, function () { setPos(id, to); });
      render();
    }
    f.addEventListener("pointerup", function (e) {
      if (drag) return endDrag(e);
      if (!down || e.pointerId !== down.pid) return;
      var far = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 10;
      down = null;
      if (far || e.target !== R.img) return;
      var p = pointPct(e);
      if (p) addMarker(p);
    });
    f.addEventListener("pointercancel", function (e) { if (drag) endDrag(e); down = null; });
    // keyboard / script click on a dot (ias-studio-tools.js clicks the dot to open its editor)
    f.addEventListener("click", function (e) {
      var dot = e.target.closest && e.target.closest(".ias-hse-dot");
      if (!dot || Date.now() - lastPtr < 600) return;
      select(dot.dataset.markerId);
      focusFirstField();
    });
  }
  function setPos(id, p) {
    var m = S.markers[find(id)];
    if (!m) return;
    m.xp = p.x; m.yp = p.y;
  }

  /* history: every add / move / delete / edit is one undo step (IAS.history custom command) */
  function cmd(label, undo, redo) {
    var sid = S.session;
    var h = IAS.history;
    var c = {
      label: label,
      undo: function () { if (sid === S.session && S.open) { undo(); render(); } },
      redo: function () { if (sid === S.session && S.open) { redo(); render(); } },
    };
    if (h && typeof h.push === "function") h.push(c);
    renderTools();
    return c;
  }

  function addMarker(p) {
    var m = { id: uid(), type: S.nextType, xp: p.x, yp: p.y };
    S.markers.push(m);
    var copy = Object.assign({}, m), at = S.markers.length - 1;
    select(m.id);
    cmd("Hotspot: add " + TYPE[m.type].label.toLowerCase(),
      function () { var i = find(copy.id); if (i >= 0) S.markers.splice(i, 1); if (S.sel === copy.id) S.sel = null; },
      function () { if (find(copy.id) < 0) S.markers.splice(Math.min(at, S.markers.length), 0, Object.assign({}, copy)); S.sel = copy.id; });
  }
  function removeMarker(id) {
    var i = find(id);
    if (i < 0) return;
    var copy = Object.assign({}, S.markers[i]);
    S.markers.splice(i, 1);
    var next = S.markers[Math.min(i, S.markers.length - 1)];
    S.sel = next ? next.id : null;
    render();
    cmd("Hotspot: delete",
      function () { if (find(copy.id) < 0) S.markers.splice(Math.min(i, S.markers.length), 0, Object.assign({}, copy)); S.sel = copy.id; },
      function () { var j = find(copy.id); if (j >= 0) S.markers.splice(j, 1); if (S.sel === copy.id) S.sel = null; });
    var d = S.sel && dotEl(S.sel);
    if (d) d.focus({ preventScroll: true });
    else if (R.img) R.frame.focus && R.frame.focus();
    announce("Hotspot deleted. Undo with " + (/Mac|iP/.test(navigator.platform) ? "\u2318" : "Ctrl+") + "Z.");
  }
  var nudge = null;
  function nudgeMarker(id, dx, dy) {
    var m = S.markers[find(id)];
    if (!m) return;
    var from = { x: m.xp, y: m.yp };
    m.xp = clamp(m.xp + dx);
    m.yp = clamp(m.yp + dy);
    var to = { x: m.xp, y: m.yp };
    var d = dotEl(id);
    if (d) { d.style.left = m.xp + "%"; d.style.top = m.yp + "%"; }
    // one undo step per burst of arrow presses on the same dot
    if (nudge && nudge.id === id && Date.now() - nudge.t < 900 && nudge.session === S.session) {
      nudge.t = Date.now();
      nudge.to = to;
      return;
    }
    var n = { id: id, t: Date.now(), from: from, to: to, session: S.session };
    nudge = n;
    cmd("Hotspot: move", function () { setPos(id, n.from); }, function () { setPos(id, n.to); });
  }

  function select(id) {
    S.sel = id;
    render();
  }
  function dotEl(id) {
    return R && R.frame.querySelector('.ias-hse-dot[data-marker-id="' + String(id).replace(/["\\]/g, "") + '"]');
  }
  function focusFirstField() {
    var f = R && R.form.querySelector("input[type=text],input[type=url],textarea");
    if (f) f.focus();
  }

  /* render */
  function renderTypes() {
    R.types.querySelectorAll(".ias-hse-type").forEach(function (b) {
      var on = b.dataset.type === S.nextType;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
  }
  function renderTools() {
    if (!R || !IAS.history || !IAS.history.state) { if (R) R.tools.hidden = true; return; }
    var st = IAS.history.state();
    R.tools.hidden = false;
    R.undo.disabled = !(st.canUndo && /^Hotspot:/.test(st.undoLabel || ""));
    R.redo.disabled = !(st.canRedo && /^Hotspot:/.test(st.redoLabel || ""));
  }
  function render() {
    if (!R) return;
    R.drop.hidden = !!S.img;
    R.ed.hidden = !S.img;
    renderTypes();
    renderTools();
    // dots
    R.frame.querySelectorAll(".ias-hse-dot").forEach(function (d) { d.remove(); });
    S.markers.forEach(function (m, i) {
      var t = TYPE[normType(m.type)];
      var d = mk("button", "hotspot-marker ias-hse-dot" + (m.id === S.sel ? " is-sel" : ""));
      d.type = "button";
      d.dataset.markerId = m.id;
      d.dataset.type = t.id;
      d.style.left = m.xp + "%";
      d.style.top = m.yp + "%";
      d.innerHTML = icon(t.id, { mono: true, size: 19 });
      d.appendChild(mk("span", "ias-hse-num", String(i + 1)));
      d.setAttribute("aria-label", "Hotspot " + (i + 1) + ": " + markerLabel(m) + " (" + t.label + "). Arrow keys move it, Delete removes it.");
      d.setAttribute("aria-pressed", m.id === S.sel ? "true" : "false");
      d.addEventListener("focus", function () { if (S.sel !== m.id && !drag) { S.sel = m.id; renderSide(); markSel(); } });
      R.frame.appendChild(d);
    });
    renderSide();
  }
  function markSel() {
    R.frame.querySelectorAll(".ias-hse-dot").forEach(function (d) {
      var on = d.dataset.markerId === S.sel;
      d.classList.toggle("is-sel", on);
      d.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function renderSide() {
    R.list.textContent = "";
    S.markers.forEach(function (m, i) {
      var t = TYPE[normType(m.type)];
      var li = mk("li", "ias-hse-row");
      var b = mk("button", "ias-hse-rowsel");
      b.type = "button";
      b.setAttribute("aria-pressed", m.id === S.sel ? "true" : "false");
      b.appendChild(mk("b", "", String(i + 1)));
      var ic = mk("span");
      ic.innerHTML = artImg(t.id, 26);
      ic.style.cssText = "display:inline-flex;flex:none";
      b.appendChild(ic);
      b.appendChild(mk("span", "", markerLabel(m)));
      b.addEventListener("click", function () { select(m.id); });
      var del = mk("button", "ias-hse-rowdel", "\u2715");
      del.type = "button";
      del.setAttribute("aria-label", "Delete hotspot " + (i + 1) + " " + markerLabel(m));
      del.title = "Delete hotspot";
      del.addEventListener("click", function () { removeMarker(m.id); });
      li.appendChild(b);
      li.appendChild(del);
      R.list.appendChild(li);
    });
    if (!S.markers.length) R.list.appendChild(mk("li", "ias-hse-empty", "None yet: click the picture to add one."));
    renderForm();
  }
  function renderForm() {
    var keep = document.activeElement && R.form.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    R.form.textContent = "";
    var m = cur();
    if (!m) {
      R.form.appendChild(mk("p", "ias-hse-empty", S.markers.length ? "Select a dot or a row to edit it." : ""));
      return;
    }
    var n = find(m.id) + 1, t = TYPE[normType(m.type)];
    var h = mk("div", "", "Hotspot " + n);
    h.style.cssText = "font-weight:700;margin-bottom:4px";
    R.form.appendChild(h);
    var lt = mk("label", "", "Type");
    lt.htmlFor = "ias-hse-f-type";
    R.form.appendChild(lt);
    var sel = mk("select");
    sel.id = "ias-hse-f-type";
    TYPES.forEach(function (x) { var o = mk("option", "", x.label); o.value = x.id; sel.appendChild(o); });
    sel.value = t.id;
    sel.addEventListener("change", function () {
      var id = m.id, from = m.type, to = sel.value;
      m.type = to;
      cmd("Hotspot: change type", function () { var x = S.markers[find(id)]; if (x) x.type = from; }, function () { var x = S.markers[find(id)]; if (x) x.type = to; });
      render();
    });
    R.form.appendChild(sel);
    t.fields.forEach(function (f) { R.form.appendChild(field(m, f[0], f[1], f[2] || "line")); });
    if (t.note) R.form.appendChild(mk("p", "ias-hse-note", t.note));
    var del = mk("button", "ias-hse-del", "Delete hotspot");
    del.type = "button";
    del.addEventListener("click", function () { removeMarker(m.id); });
    R.form.appendChild(del);
    if (keep) { var k = R.form.querySelector('[data-k="' + keep + '"]'); if (k) k.focus(); }
  }
  function field(m, key, label, kind) {
    var wrap = mk("div");
    var id = "ias-hse-f-" + key;
    var l = mk("label", "", label);
    l.htmlFor = id;
    wrap.appendChild(l);
    var input;
    if (kind === "area") { input = mk("textarea"); input.rows = 3; }
    else { input = mk("input"); input.type = kind === "url" ? "url" : "text"; }
    input.id = id;
    input.dataset.k = key;
    input.value = m[key] || "";
    if (kind === "url") input.placeholder = "https://";
    if (kind === "image" || kind === "video" || kind === "audio") input.placeholder = "Choose a file or paste a web address";
    var before = input.value;
    input.addEventListener("input", function () {
      m[key] = input.value;
      // keep the list row / dot label in step without re-rendering the form
      var i = find(m.id), row = R.list.children[i];
      var sp = row && row.querySelector(".ias-hse-rowsel span:last-child");
      if (sp) sp.textContent = markerLabel(m);
    });
    input.addEventListener("change", function () {
      var id = m.id, from = before, to = input.value;
      if (from === to) return;
      before = to;
      if (kind === "url" && to && !/^https?:\/\//i.test(to)) notify("Links must start with http:// or https://", "warning");
      cmd("Hotspot: edit " + label.replace(/\s*\(.*$/, "").toLowerCase(),
        function () { var x = S.markers[find(id)]; if (x) x[key] = from; },
        function () { var x = S.markers[find(id)]; if (x) x[key] = to; });
      var d = dotEl(id);
      if (d) d.setAttribute("aria-label", "Hotspot " + (find(id) + 1) + ": " + markerLabel(m) + " (" + TYPE[normType(m.type)].label + "). Arrow keys move it, Delete removes it.");
    });
    if (kind === "image" || kind === "video" || kind === "audio") {
      var row = mk("div", "ias-hse-mediarow");
      row.appendChild(input);
      var file = mk("input");
      file.type = "file";
      file.accept = kind + "/*";
      file.hidden = true;
      var pick = mk("button", "", kind === "image" ? "Choose picture…" : "Choose file");
      pick.type = "button";
      pick.addEventListener("click", function () {
        // B4: a picture in a pop-up card: the same chooser (your pictures, samples, my computer)
        var P2 = IAS.pictures2d;
        if (kind !== "image" || !(P2 && P2.openLibrary)) { file.click(); return; }
        P2.openLibrary({ anchor: pick, current: m[key] || null, title: "Picture for this hotspot", onFile: function () { file.click(); },
          onPick: function (u) { input.value = u; m[key] = u; input.dispatchEvent(new Event("change")); renderForm(); } });
      });
      file.addEventListener("change", function () {
        var fl = file.files && file.files[0];
        if (!fl) return;
        if (fl.type.indexOf(kind + "/") !== 0) { notify("Please choose a " + kind + " file.", "warning"); return; }
        var fr = new FileReader();
        fr.onload = function () {
          input.value = String(fr.result || "");
          m[key] = input.value;
          input.dispatchEvent(new Event("change"));
          renderForm();
        };
        fr.readAsDataURL(fl);
      });
      row.appendChild(pick);
      row.appendChild(file);
      wrap.appendChild(row);
      if (kind === "image" && m[key]) {
        var th = mk("img", "ias-hse-thumb");
        th.src = m[key];
        th.alt = "";
        wrap.appendChild(th);
      }
    } else {
      wrap.appendChild(input);
    }
    return wrap;
  }

  // Delete / arrows on a focused dot. Capture on window, registered before ias-story.js, so the
  // studio's global Delete (removes the selected 3D object) never sees these keys.
  window.addEventListener("keydown", function (e) {
    if (!S.open || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target, dot = t && t.closest && t.closest(".ias-hse-dot");
    if (!dot) return;
    var id = dot.dataset.markerId, k = e.key, step = e.shiftKey ? 5 : 0.5;
    if (k === "Delete" || k === "Backspace") removeMarker(id);
    else if (k === "ArrowLeft") nudgeMarker(id, -step, 0);
    else if (k === "ArrowRight") nudgeMarker(id, step, 0);
    else if (k === "ArrowUp") nudgeMarker(id, 0, -step);
    else if (k === "ArrowDown") nudgeMarker(id, 0, step);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  var live = null;
  function announce(msg) {
    if (!live) {
      live = mk("div");
      live.setAttribute("aria-live", "polite");
      live.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)";
      document.body.appendChild(live);
    }
    live.textContent = msg;
  }
  function notify(msg, kind) {
    if (typeof window.showNotification === "function") window.showNotification(msg, kind || "info");
    else if (IAS.toast) IAS.toast(msg, { kind: kind || "info" });
  }

  /* open / save */
  function open(h) {
    if (!build()) return;
    loadArt();
    S.session++;
    S.open = true;
    S.hotspot = h || null;
    S.sel = null;
    S.img = null;
    S.markers = [];
    nudge = null;
    var up = $("hotspot-image-upload");
    if (up) up.value = "";
    if (R.size) R.size.value = h && SIZES[h.size] ? h.size : "";
    R.img.removeAttribute("src");
    if (h && h.image) {
      var list = h.markers || [];
      // positions in % from the stored data; needs the natural size, so wait for the picture
      setPicture(h.image, function () {
        var hh = Object.assign({}, h);
        if (!(num(hh.imageWidth) > 0)) { hh.imageWidth = S.img.w; hh.imageHeight = S.img.h; }
        S.markers = list.map(function (m) {
          var p = pct(hh, m), o = cleanMarker(m);
          o.id = uid();
          o.xp = p.x;
          o.yp = p.y;
          return o;
        });
        render();
      });
    }
    render();
  }
  function close() {
    S.open = false;
    S.session++;
    S.img = null;
    S.markers = [];
    S.sel = null;
    if (R) { R.img.removeAttribute("src"); render(); }
  }
  // -> the hotspotsList record (unchanged format) or null with a message
  function collect(name) {
    if (!S.img) { notify("Please choose a picture first.", "warning"); return null; }
    if (!S.markers.length) { notify("Click the picture to add at least one hotspot.", "warning"); return null; }
    var W = S.img.w, H = S.img.h;
    return {
      name: name,
      image: S.img.src,
      imageWidth: W,
      imageHeight: H,
      size: R.size && SIZES[R.size.value] ? R.size.value : "",
      coords: "natural",
      markers: S.markers.map(function (m, i) {
        var o = cleanMarker(m);
        o.id = "marker-" + Date.now() + "-" + i + "-" + Math.floor(Math.random() * 1e5);
        o.x = Math.round((m.xp / 100) * W * 10) / 10;
        o.y = Math.round((m.yp / 100) * H * 10) / 10;
        if (o.text == null) o.text = "";
        return o;
      }),
    };
  }

  // build early: ias-studio-tools.js looks up #hotspot-canvas-container before opening the editor
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();

  IAS.hotspots = {
    icon: icon,
    types: TYPES,
    normType: normType,
    pct: pct,
    markerLabel: markerLabel,
    exportMarkup: exportMarkup,
    readerAssets: readerAssets,
    // For Check (B7, P4): the pop-up pictures placed in the article (sections of type "hotspot"), read-only.
    // [{sec, hotspotIndex, name, src, alt, altIsName, caption, credit, markers:[{n, title, src}]}]. These pictures have no
    // alt / caption / credit fields of their own: the export uses the section name as alt text (altIsName: true).
    pictures: function () {
      var list = [], secs = [], out = [];
      try { list = hotspotsList || []; } catch (e) {} // eslint-disable-line no-undef
      try { secs = articleStructure.sections || []; } catch (e) {} // eslint-disable-line no-undef
      secs.forEach(function (s, i) {
        if (!s || s.type !== "hotspot") return;
        var h = list[s.hotspotIndex];
        if (!h || !h.image) return;
        out.push({
          sec: i, hotspotIndex: s.hotspotIndex, name: s.name || h.name || "", src: h.image, alt: s.name || h.name || "", altIsName: true, caption: "", credit: "",
          markers: (h.markers || []).map(function (m, k) { return { n: k + 1, title: m.title || "", src: m.image || "" }; }).filter(function (m) { return m.src; }),
        });
      });
      return out;
    },
    artUrl: artUrl,
    loadArt: loadArt,
    editor: {
      open: open,
      close: close,
      collect: collect,
      isOpen: function () { return S.open; },
      _state: S,
    },
  };
})();
