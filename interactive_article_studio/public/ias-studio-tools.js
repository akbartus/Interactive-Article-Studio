/* ias-studio-tools.js — brand kits, story look, layout/design checks, scale, cinema, web lookups, public data, assistant, UX, guide, click-to-edit, trust
 * One file instead of 13 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-brand.js, ias-design.js, ias-layout-check.js, ias-design-check.js, ias-scale.js, ias-cinema.js, ias-web.js, ias-pubdata.js, ias-assistant.js, ias-ux.js, ias-guide.js, ias-clickedit.js, ias-trust.js
 */

/* ===== was ias-brand.js ===== */
try {
/* Interactive Article Studio - brand kits (editor side, plain JS, no build).
 *
 * IAS.brand
 *   .get()                      active brand (normalized copy) or null
 *   .set(brand|null, opts)      make it active; opts.apply (default true) restyles
 *                               slide-style defaults + section backgrounds;
 *                               opts.history: undo label (default "Brand")
 *   .applyKit(id|kit, opts)     set() a built-in / saved kit
 *   .applyToProject(brand?)     restyle slides + sections with the (active) brand
 *   .kits()                     [{id, name, builtIn, ...}] built-ins + saved
 *   .saveKit(name) / .deleteKit(id)   reusable kits in localStorage ("ias.brand.kits.v1")
 *   .extractColors(imgOrUrl, k) Promise<[{hex, count}]> k-means palette of an image
 *   .caption()                  effective caption look {bg, opacity, text, style} (layout checks)
 *   .sectionInk(bgHex)          text/heading colours used on a section background
 *   .css(brand, fixes)          the CSS injected into exports
 *   .inject(html)               adds brand CSS/fonts/logo/footer to an exported page
 *   .layoutFixes() / .setLayoutFixes(obj)   export CSS fixes written by IAS.layoutCheck
 *   .fonts, .builtIns, .contrast(a,b), .bestText(bg)
 *
 * Project data: captureSceneData() gains `brand` (object|null) and
 * `layoutFixes` (object); restoreScene() applies them when present (wrapper on
 * SceneManager.prototype, like ias-collab.js). Export: IAS.uploads.finalize is
 * wrapped so the brand is injected before uploads/ paths are relativized.
 * Templates: IAS.templates.apply is wrapped; after a build the active brand
 * restyles the slides and sections (template files are not touched).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.brand) return;

  /* ───────────────────────── colour helpers ───────────────────────── */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hexToRgb(hex) {
    var h = String(hex || "").trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, function (c) { return c + c; });
    if (/^[0-9a-f]{8}$/i.test(h)) h = h.slice(0, 6);
    if (!/^[0-9a-f]{6}$/i.test(h)) {
      var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(String(hex || ""));
      if (m) return { r: +m[1], g: +m[2], b: +m[3] };
      return null;
    }
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function rgbToHex(c) {
    function p(v) { var s = Math.round(clamp(v, 0, 255)).toString(16); return s.length < 2 ? "0" + s : s; }
    return "#" + p(c.r) + p(c.g) + p(c.b);
  }
  function normHex(h, dflt) {
    var c = hexToRgb(h);
    return c ? rgbToHex(c) : dflt;
  }
  function lum(c) {
    if (typeof c === "string") c = hexToRgb(c);
    if (!c) return 0;
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }
  function contrast(a, b) {
    var la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  // a over b with alpha (rgb objects or hex)
  function over(a, alpha, b) {
    a = typeof a === "string" ? hexToRgb(a) : a;
    b = typeof b === "string" ? hexToRgb(b) : b;
    return { r: a.r * alpha + b.r * (1 - alpha), g: a.g * alpha + b.g * (1 - alpha), b: a.b * alpha + b.b * (1 - alpha) };
  }
  function mix(a, b, t) { return rgbToHex(over(b, t, a)); }
  function bestText(bg, cands) {
    cands = (cands || []).concat(["#111111", "#ffffff"]);
    var best = cands[0], bc = 0;
    cands.forEach(function (c) {
      if (!hexToRgb(c)) return;
      var r = contrast(c, bg);
      if (r >= 4.5 && bc < 4.5) { best = c; bc = r; return; } // first candidate that passes wins
      if (bc < 4.5 && r > bc) { best = c; bc = r; }
    });
    return normHex(best, "#111111");
  }
  function saturation(c) {
    var mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
    return mx === 0 ? 0 : (mx - mn) / mx;
  }

  /* ───────────────────────── fonts ───────────────────────── */
  var SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  var SERIF = "Georgia, 'Times New Roman', Times, serif";
  var FONTS = [
    { id: "system-sans", label: "System sans", stack: SANS },
    { id: "system-serif", label: "System serif (Georgia)", stack: SERIF },
    { id: "system-mono", label: "System mono", stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
    { id: "Inter", label: "Inter", g: "Inter", stack: "'Inter', " + SANS },
    { id: "DM Sans", label: "DM Sans", g: "DM Sans", stack: "'DM Sans', " + SANS },
    { id: "Work Sans", label: "Work Sans", g: "Work Sans", stack: "'Work Sans', " + SANS },
    { id: "Libre Franklin", label: "Libre Franklin", g: "Libre Franklin", stack: "'Libre Franklin', " + SANS },
    { id: "IBM Plex Sans", label: "IBM Plex Sans", g: "IBM Plex Sans", stack: "'IBM Plex Sans', " + SANS },
    { id: "Space Grotesk", label: "Space Grotesk", g: "Space Grotesk", stack: "'Space Grotesk', " + SANS },
    { id: "Oswald", label: "Oswald (condensed)", g: "Oswald", stack: "'Oswald', 'Arial Narrow', " + SANS },
    { id: "Fraunces", label: "Fraunces", g: "Fraunces", stack: "'Fraunces', " + SERIF },
    { id: "Playfair Display", label: "Playfair Display", g: "Playfair Display", stack: "'Playfair Display', " + SERIF },
    { id: "Source Serif 4", label: "Source Serif 4", g: "Source Serif 4", stack: "'Source Serif 4', " + SERIF },
    { id: "Merriweather", label: "Merriweather", g: "Merriweather", stack: "'Merriweather', " + SERIF },
    { id: "Lora", label: "Lora", g: "Lora", stack: "'Lora', " + SERIF },
    { id: "Newsreader", label: "Newsreader", g: "Newsreader", stack: "'Newsreader', " + SERIF },
    { id: "IBM Plex Serif", label: "IBM Plex Serif", g: "IBM Plex Serif", stack: "'IBM Plex Serif', " + SERIF },
    { id: "Roboto Slab", label: "Roboto Slab", g: "Roboto Slab", stack: "'Roboto Slab', " + SERIF },
  ];
  function font(id) {
    for (var i = 0; i < FONTS.length; i++) if (FONTS[i].id === id) return FONTS[i];
    return FONTS[0];
  }
  function fontsHref(b) {
    var fams = [];
    [b.headingFont, b.bodyFont].forEach(function (id) {
      var f = font(id);
      if (f.g && fams.indexOf(f.g) < 0) fams.push(f.g);
    });
    if (!fams.length) return "";
    return "https://fonts.googleapis.com/css2?" + fams.map(function (g) {
      return "family=" + g.replace(/ /g, "+") + ":wght@400;700";
    }).join("&") + "&display=swap";
  }

  /* ───────────────────────── kits ───────────────────────── */
  var DEFAULT = {
    name: "Custom",
    primary: "#1b1a17", secondary: "#6b6358", accent: "#d6452f", background: "#fbf8f2", text: "#1b1a17",
    headingFont: "system-serif", bodyFont: "system-sans",
    captionStyle: "card", radius: 10, byline: "", logo: "", logoCorner: "none",
    typography: "", // "calm": large serif headline, 18–20 px body, 60–75 characters a line (ias-design.js)
  };
  var BUILT_INS = [
    // Calm (default for new projects): one serif family, quiet neutrals, one accent
    { id: "calm", name: "Calm", primary: "#1a1a1a", secondary: "#6b6b6b", accent: "#b03a2e", background: "#ffffff", text: "#1f1f1f",
      headingFont: "Source Serif 4", bodyFont: "Source Serif 4", captionStyle: "card", radius: 4, byline: "", typography: "calm" },
    { id: "editorial", name: "Editorial", primary: "#1b1a17", secondary: "#6b6358", accent: "#d6452f", background: "#fbf8f2", text: "#1b1a17",
      headingFont: "Fraunces", bodyFont: "Source Serif 4", captionStyle: "card", radius: 10, byline: "" },
    { id: "newsroom", name: "Newsroom Classic", primary: "#0b2545", secondary: "#13315c", accent: "#c1121f", background: "#ffffff", text: "#111111",
      headingFont: "Playfair Display", bodyFont: "Libre Franklin", captionStyle: "card", radius: 2, byline: "" },
    { id: "tech", name: "Tech Launch", primary: "#5b21b6", secondary: "#0ea5e9", accent: "#22d3ee", background: "#0b0d17", text: "#e8eaf6",
      headingFont: "Space Grotesk", bodyFont: "Inter", captionStyle: "banner", radius: 16, byline: "" },
    { id: "documentary", name: "Documentary", primary: "#2b2b2b", secondary: "#8c7851", accent: "#e0a526", background: "#f2efe9", text: "#222222",
      headingFont: "Oswald", bodyFont: "Lora", captionStyle: "minimal", radius: 0, byline: "" },
    // six more kits (2026-11-21): one accent each; text and accent pass WCAG AA (≥ 4.5:1) on the background
    { id: "investigation", name: "Investigation (dark)", primary: "#f2efe8", secondary: "#8a8f98", accent: "#f2c14e", background: "#111418", text: "#e9e6df",
      headingFont: "Newsreader", bodyFont: "IBM Plex Sans", captionStyle: "banner", radius: 2, byline: "" },
    { id: "climate", name: "Climate & Nature", primary: "#1f3d2b", secondary: "#5f7a67", accent: "#237a52", background: "#f4f7f2", text: "#1c2a22",
      headingFont: "Fraunces", bodyFont: "Work Sans", captionStyle: "card", radius: 12, byline: "" },
    { id: "civic", name: "City Hall", primary: "#1d3557", secondary: "#5c6b80", accent: "#1f6aa0", background: "#f7f7f5", text: "#1a1d24",
      headingFont: "Source Serif 4", bodyFont: "Libre Franklin", captionStyle: "card", radius: 4, byline: "" },
    { id: "sports", name: "Sports", primary: "#121212", secondary: "#555555", accent: "#c2410c", background: "#ffffff", text: "#121212",
      headingFont: "Oswald", bodyFont: "Inter", captionStyle: "banner", radius: 4, byline: "" },
    { id: "culture", name: "Culture & Arts", primary: "#3b1f2b", secondary: "#8a6f62", accent: "#b5336a", background: "#fbf6f0", text: "#2a1f1a",
      headingFont: "Playfair Display", bodyFont: "Lora", captionStyle: "minimal", radius: 8, byline: "" },
    { id: "business", name: "Business & Data", primary: "#262626", secondary: "#737373", accent: "#6d4bd1", background: "#fbfaf7", text: "#171717",
      headingFont: "IBM Plex Serif", bodyFont: "IBM Plex Sans", captionStyle: "card", radius: 6, byline: "" },
  ];
  var CORNERS = ["none", "top-left", "top-right", "bottom-left", "bottom-right"];
  var CAPTION_STYLES = { card: "Card", minimal: "Minimal", banner: "Bold banner" };

  function normalize(b) {
    if (!b || typeof b !== "object") return null;
    var o = {};
    Object.keys(DEFAULT).forEach(function (k) { o[k] = b[k] != null ? b[k] : DEFAULT[k]; });
    ["primary", "secondary", "accent", "background", "text"].forEach(function (k) { o[k] = normHex(o[k], DEFAULT[k]); });
    if (!CAPTION_STYLES[o.captionStyle]) o.captionStyle = "card";
    if (CORNERS.indexOf(o.logoCorner) < 0) o.logoCorner = "none";
    o.radius = clamp(Math.round(+o.radius || 0), 0, 32);
    o.name = String(o.name || "Custom").slice(0, 60);
    o.byline = String(o.byline || "").slice(0, 300);
    o.logo = String(o.logo || "");
    if (b.kitId) o.kitId = String(b.kitId);
    o.headingFont = font(o.headingFont).id;
    o.bodyFont = font(o.bodyFont).id;
    o.typography = o.typography === "calm" ? "calm" : "";
    return o;
  }

  var LS_KITS = "ias.brand.kits.v1";
  function savedKits() {
    try {
      var a = JSON.parse(localStorage.getItem(LS_KITS) || "[]");
      return Array.isArray(a) ? a.filter(function (k) { return k && k.id; }) : [];
    } catch (e) { return []; }
  }
  function writeKits(a) {
    try { localStorage.setItem(LS_KITS, JSON.stringify(a)); return true; } catch (e) { return false; }
  }
  function kits() {
    return BUILT_INS.map(function (k) { var o = normalize(k); o.id = k.id; o.builtIn = true; return o; })
      .concat(savedKits().map(function (k) { var o = normalize(k); o.id = k.id; o.builtIn = false; return o; }));
  }
  function findKit(id) {
    var all = kits();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  /* ───────────────────────── state ───────────────────────── */
  // New projects start with the Calm style; an opened older project without a
  // `brand` field resets it (see restoreScene below), so old files look unchanged.
  var active = (function () { var k = BUILT_INS[0]; var o = normalize(k); o.kitId = k.id; return o; })();
  var fixes = {};

  function onDark(bg) { return lum(bg) < 0.22; }
  // inks used on a section background, given a brand
  function sectionInk(bg, b) {
    b = b === undefined ? active : b;
    bg = normHex(bg, "#ffffff");
    if (!b) {
      // the export's own defaults
      return { text: "#4a5568", heading: "#2d3748", link: "#4299e1" };
    }
    var dark = onDark(bg);
    var text = bestText(bg, [b.text, dark ? "#f5f3ee" : "#1b1a17"]);
    var heading = bestText(bg, [b.primary, b.text]);
    if (contrast(heading, bg) < 3) heading = text;
    var link = bestText(bg, [b.accent, b.primary, text]);
    return { text: text, heading: heading, link: link };
  }
  function onColor(bg, b) { return bestText(bg, ["#ffffff", b ? b.text : "#111111"]); }

  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function sections() {
    try {
      // eslint-disable-next-line no-undef
      return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : [];
    } catch (e) { return []; }
  }
  function $(id) { return document.getElementById(id); }

  // the caption look the export will use
  function caption(b) {
    b = b === undefined ? active : b;
    var s = scroller();
    var bg = normHex(($("overlay-bg-color") || {}).value || (s && s.overlayBgColor) || "#ffffff", "#ffffff");
    var op = parseInt(($("overlay-bg-opacity") || {}).value, 10);
    op = isFinite(op) ? op / 100 : s && s.overlayBgOpacity != null ? s.overlayBgOpacity : 0.95;
    var tc = ($("overlay-text-color") || {}).value || (s && s.overlayTextColor) || "#2d3748";
    tc = normHex(tc, "#2d3748");
    var style = b ? b.captionStyle : "card";
    if (b && style === "banner") return { bg: b.primary, opacity: 1, text: onColor(b.primary, b), style: style, large: false };
    return { bg: bg, opacity: clamp(op, 0, 1), text: tc, style: style, large: false };
  }

  function setInput(id, val, evt) {
    var el = $(id);
    if (!el || val == null) return;
    el.value = String(val);
    try { el.dispatchEvent(new Event(evt, { bubbles: true })); } catch (e) {}
  }
  // same effect as templates/api.js setSlideStyle, usable outside a build
  function setSlideStyle(o) {
    setInput("overlay-bg-color", o.background, "change");
    if (o.opacity != null) setInput("overlay-bg-opacity", Math.round(o.opacity * 100), "input");
    if (o.width != null) setInput("overlay-width-slider", Math.round(clamp(o.width, 30, 100)), "input");
    if (o.textColor) setInput("overlay-text-color", o.textColor, "input");
    if (o.dock) setInput("overlay-dock-select", o.dock, "change");
    var s = scroller();
    if (s) {
      if (o.background) s.overlayBgColor = o.background;
      if (o.opacity != null) s.overlayBgOpacity = o.opacity;
      if (o.width != null) s.overlayWidth = Math.round(clamp(o.width, 30, 100));
      if (o.textColor) s.overlayTextColor = o.textColor;
      if (o.dock) s.overlayDock = o.dock;
      try { s.updateOverlayStyles && s.updateOverlayStyles(); } catch (e) {}
    }
  }

  function isNeutralLight(hex) {
    var c = hexToRgb(hex);
    return !!c && lum(c) > 0.62 && saturation(c) < 0.2;
  }

  function applyToProject(b) {
    b = normalize(b === undefined ? active : b);
    if (!b) return false;
    // slide-card defaults
    if (b.captionStyle === "banner") setSlideStyle({ background: b.primary, opacity: 1, textColor: onColor(b.primary, b) });
    else if (b.captionStyle === "minimal") setSlideStyle({ background: b.background, opacity: 0.72, textColor: bestText(b.background, [b.text]) });
    else setSlideStyle({ background: b.background, opacity: 0.95, textColor: bestText(b.background, [b.text]) });
    // section backgrounds: title card = primary band; neutral light (or
    // previously branded) text/hotspot/audio sections = brand background
    var touched = 0;
    sections().forEach(function (sec, i) {
      if (!sec) return;
      if (sec.iasTitleCard && i === 0) { sec.bgColor = b.primary; sec.iasBrandBg = true; touched++; return; }
      if (sec.type === "article" || sec.type === "hotspot" || sec.type === "audio") {
        if (sec.iasBrandBg || isNeutralLight(sec.bgColor)) { sec.bgColor = b.background; sec.iasBrandBg = true; touched++; }
      }
    });
    try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {}
    return touched;
  }

  function changed(label) {
    editorStyle();
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "brand" } })); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:brand-changed", { detail: { brand: active } })); } catch (e) {}
    if (label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
    renderPanel();
  }

  function set(b, opts) {
    opts = opts || {};
    active = normalize(b);
    if (active && opts.apply !== false) applyToProject(active);
    changed(opts.history === false ? null : opts.history || (active ? "Look: " + active.name : "Look removed"));
    return active;
  }
  function applyKit(idOrKit, opts) {
    var k = typeof idOrKit === "string" ? findKit(idOrKit) : idOrKit;
    if (!k) return null;
    var cur = active || {};
    var o = normalize(k);
    if (k.id) o.kitId = k.id;
    // a kit without its own logo/byline keeps the project's
    if (!k.logo && cur.logo) { o.logo = cur.logo; o.logoCorner = cur.logoCorner || "top-right"; }
    if (!k.byline && cur.byline) o.byline = cur.byline;
    return set(o, opts);
  }
  function saveKit(name) {
    if (!active) return null;
    var a = savedKits();
    var k = JSON.parse(JSON.stringify(active));
    k.name = String(name || active.name || "My kit").slice(0, 60);
    k.id = "kit-" + Date.now().toString(36);
    // a large dataURL logo would blow the storage quota: keep only URLs
    if (/^data:/.test(k.logo) && k.logo.length > 400000) k.logo = "";
    a.push(k);
    if (!writeKits(a)) return null;
    active.name = k.name;
    active.kitId = k.id;
    renderPanel();
    return k;
  }
  function deleteKit(id) {
    var a = savedKits().filter(function (k) { return k.id !== id; });
    writeKits(a);
    renderPanel();
  }

  /* ───────────────────────── export CSS ───────────────────────── */
  function css(b, f) {
    b = normalize(b);
    f = f || {};
    var out = [];
    if (b) {
      var bodyF = font(b.bodyFont).stack, headF = font(b.headingFont).stack;
      var ink = sectionInk(b.background, b);
      var onP = onColor(b.primary, b);
      out.push(
        ":root{--ias-brand-primary:" + b.primary + ";--ias-brand-secondary:" + b.secondary + ";--ias-brand-accent:" + b.accent +
          ";--ias-brand-bg:" + b.background + ";--ias-brand-text:" + b.text + ";--ias-brand-on-primary:" + onP +
          ";--ias-brand-radius:" + b.radius + "px;--ias-brand-font-body:" + bodyF + ";--ias-brand-font-head:" + headF + "}",
        "body{font-family:var(--ias-brand-font-body);color:" + ink.text + ";background:var(--ias-brand-bg)}",
        ".article-content h1,.article-content h2,.article-content h3{font-family:var(--ias-brand-font-head);color:" + ink.heading + ";letter-spacing:-.01em}",
        ".article-content p,.article-content li{color:" + ink.text + "}",
        ".article-content a{color:" + ink.link + ";text-decoration:underline;text-underline-offset:2px}",
        ".article-content img{border-radius:var(--ias-brand-radius)}"
      );
      // per-section inks (classes added by inject from each section's background)
      [["ias-on-dark", "#0b0b0b"], ["ias-on-light", "#ffffff"]].forEach(function (p) {
        var k = sectionInk(p[1], b);
        out.push(
          ".article-section." + p[0] + " .article-content h1,.article-section." + p[0] + " .article-content h2,.article-section." + p[0] + " .article-content h3{color:" + k.heading + "}",
          ".article-section." + p[0] + " .article-content p,.article-section." + p[0] + " .article-content li{color:" + k.text + "}",
          ".article-section." + p[0] + " .article-content a{color:" + k.link + "}"
        );
      });
      out.push(
        ".article-section.ias-brand-title .article-content{text-align:center}",
        ".article-section.ias-brand-title h2{font-size:clamp(2.2em,1.6em + 3vw,3.6em);line-height:1.08;margin-bottom:.4em}",
        ".article-section.ias-brand-title p strong{letter-spacing:.14em;font-size:.8em;color:" + bestText(b.primary, [b.accent, onP]) + "}",
        ".text-overlay{font-family:var(--ias-brand-font-body);border-radius:var(--ias-brand-radius)}",
        ".text-overlay h1,.text-overlay h2,.text-overlay h3{font-family:var(--ias-brand-font-head)}",
        ".scroll-progress{background:var(--ias-brand-accent)}",
        "html body .ias-rs-btn,html body .ias-listen-btn{background:var(--ias-brand-primary);color:var(--ias-brand-on-primary);border-color:transparent}",
        "html body .ias-listen-btn:hover{background:" + mix(b.primary, "#000000", 0.2) + "}",
        "html body .ias-rs-row input{accent-color:var(--ias-brand-primary)}",
        ".ias-brand-footer{padding:32px 20px calc(32px + env(safe-area-inset-bottom));text-align:center;font-size:14px;line-height:1.5;position:relative;z-index:1;" +
          "background:var(--ias-brand-primary);color:var(--ias-brand-on-primary);font-family:var(--ias-brand-font-body)}",
        ".ias-brand-logo{position:fixed;z-index:1100;height:36px;width:auto;max-width:140px;object-fit:contain;pointer-events:none}",
        ".ias-brand-logo.c-top-left{top:14px;left:16px}.ias-brand-logo.c-top-right{top:14px;right:16px}",
        ".ias-brand-logo.c-bottom-left{bottom:16px;left:16px}.ias-brand-logo.c-bottom-right{bottom:16px;right:16px}"
      );
      if (b.typography === "calm") out.push(calmCss());
      if (b.captionStyle === "card") out.push(".text-overlay{box-shadow:0 12px 32px rgba(0,0,0,.18)}");
      else if (b.captionStyle === "minimal") {
        var light = lum(caption(b).text) > 0.5;
        out.push(".text-overlay{box-shadow:none;text-shadow:" + (light ? "0 1px 3px rgba(0,0,0,.55)" : "0 1px 2px rgba(255,255,255,.6)") + "}");
      } else {
        out.push(
          ".text-overlay{background:var(--ias-brand-primary)!important;color:var(--ias-brand-on-primary)!important;border-left:6px solid var(--ias-brand-accent);" +
            "font-weight:600;box-shadow:0 14px 36px rgba(0,0,0,.28)}",
          ".text-overlay *{color:inherit}"
        );
      }
    }
    // layout fixes (IAS.layoutCheck) — also without a brand
    var phone = "@media (max-width:600px)", land = "@media (max-height:500px) and (orientation:landscape)";
    if (f.compact >= 1) {
      var sc = f.compact >= 2 ? 0.86 : 0.93;
      out.push(
        phone + "{html body .text-overlay{font-size:max(14px," + sc + "em);padding:14px 16px;line-height:1.45}}",
        land + "{html body .text-overlay{font-size:max(14px," + sc + "em);padding:12px 18px;line-height:1.4}html body .text-overlay.dock-bottom{max-height:62dvh;max-width:min(70vw,560px)}" +
          "html body .text-overlay.dock-left,html body .text-overlay.dock-right{max-width:min(46vw,420px)}}"
      );
    }
    if (f.headings) out.push(phone + "{html body .article-content h2{font-size:1.35em;line-height:1.2}html body .article-content h1{font-size:1.6em}html body .article-section.ias-brand-title h2{font-size:1.9em}}");
    if (f.minFont) out.push("html body .text-overlay,html body .text-overlay *,html body .article-content p,html body .article-content li,html body .ias-brand-footer{font-size:max(14px,1em)}");
    if (f.tapTargets) out.push("html body .ias-listen-btn,html body .ias-rs-btn{min-height:44px;min-width:44px}html body .ias-rs-seg button,html body .ias-rs-reset{min-height:44px;min-width:44px}");
    if (f.safeArea) {
      out.push(
        "@media (max-width:600px) and (orientation:portrait){html body .ias-rs-btn,html body .ias-listen{bottom:calc(46px + env(safe-area-inset-bottom))}html body .ias-rs-panel{bottom:calc(100px + env(safe-area-inset-bottom))}" +
          "html body .text-overlay.dock-bottom{bottom:calc(46px + env(safe-area-inset-bottom))}html body .ias-brand-logo.c-top-left,html body .ias-brand-logo.c-top-right{top:56px}" +
          "html body .ias-brand-logo.c-bottom-left,html body .ias-brand-logo.c-bottom-right{bottom:46px}}",
        land + "{html body .ias-rs-btn,html body .ias-rs-panel,html body .ias-brand-logo.c-top-left,html body .ias-brand-logo.c-bottom-left{left:calc(56px + env(safe-area-inset-left))}" +
          "html body .ias-brand-logo.c-top-right,html body .ias-brand-logo.c-bottom-right{right:calc(56px + env(safe-area-inset-right))}" +
          "html body .ias-rs-btn,html body .ias-listen{bottom:calc(28px + env(safe-area-inset-bottom))}html body .text-overlay.dock-bottom{bottom:calc(28px + env(safe-area-inset-bottom))}" +
          "html body .text-overlay.dock-left{left:calc(56px + env(safe-area-inset-left))}html body .text-overlay.dock-right{right:calc(56px + env(safe-area-inset-right))}}"
      );
    }
    if (f.clearControls) {
      // bottom captions sit above the reader buttons (Aa / Listen)
      out.push("html body .text-overlay.dock-bottom{bottom:calc(" + (f.safeArea ? 112 : 76) + "px + env(safe-area-inset-bottom))!important;max-height:calc(100dvh - " + (f.safeArea ? 180 : 130) + "px)}");
      out.push(land + "{html body .text-overlay.dock-bottom{bottom:calc(" + (f.safeArea ? 84 : 72) + "px + env(safe-area-inset-bottom))!important}}");
    }
    return out.join("\n");
  }

  // Calm typography: body 18–20 px, 60–75 characters a line, generous spacing between sections
  function calmCss() {
    var col = ".article-content>:is(p,ul,ol,h2,h3,h4,blockquote,figure):not([style*=\"width\"])";
    return [
      "html{-webkit-text-size-adjust:100%}",
      "body{line-height:1.65;font-feature-settings:'kern','liga'}",
      ".article-section{padding:clamp(72px,12vh,144px) 20px}",
      col + "{max-width:66ch;margin-left:auto;margin-right:auto}",
      ".article-content p,.article-content li{font-size:clamp(18px,1rem + .3vw,20px);line-height:1.68;margin-bottom:1.1em}",
      ".article-content h2{font-size:clamp(1.65rem,1.2rem + 1.6vw,2.4rem);line-height:1.14;margin-top:.2em;margin-bottom:.6em;font-weight:700;letter-spacing:-.012em}",
      ".article-content h3{font-size:clamp(1.25rem,1.1rem + .5vw,1.5rem);line-height:1.25;margin-top:1.4em;margin-bottom:.5em}",
      ".article-content img{margin:28px 0 12px}",
      ".article-content figcaption,.ias-pq-attr{font-family:" + SANS + "}",
      ".text-overlay{line-height:1.5}",
    ].join("\n");
  }

  function escAttr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }
  function escText(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // classes per article section from its inline background (dark/light inks)
  function classifySections(html, titleFirst) {
    var first = true;
    return html.replace(/<section class="article-section([^"]*)"([^>]*?)style="([^"]*)"/g, function (m, cls, mid, style) {
      var bg = /background:\s*([^;"]+)/.exec(style);
      var add = bg && hexToRgb(bg[1].trim()) ? (onDark(bg[1].trim()) ? " ias-on-dark" : " ias-on-light") : "";
      if (first && titleFirst) add += " ias-brand-title";
      first = false;
      return '<section class="article-section' + cls + add + '"' + mid + 'style="' + style + '"';
    });
  }

  function inject(html) {
    html = String(html);
    if (html.indexOf('id="ias-brand-css"') >= 0) return html;
    var b = active, f = fixes || {};
    var hasFix = Object.keys(f).some(function (k) { return !!f[k]; });
    if (!b && !hasFix) return html;
    var head = "";
    if (b) {
      var href = fontsHref(b);
      if (href) head += '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="' + escAttr(href) + '">\n';
      var secs = sections();
      html = classifySections(html, !!(secs[0] && secs[0].iasTitleCard));
    }
    head += '<style id="ias-brand-css">\n' + css(b, f) + "\n</style>\n";
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, head + "</head>") : head + html;
    if (b) {
      var bodyAdd = "";
      if (b.logo && b.logoCorner !== "none") {
        bodyAdd += '<img class="ias-brand-logo c-' + b.logoCorner + '" src="' + escAttr(b.logo) + '" alt="' + escAttr(b.name) + ' logo">\n';
      }
      if (b.byline) bodyAdd += '<footer class="ias-brand-footer">' + escText(b.byline) + "</footer>\n";
      if (bodyAdd) {
        var i = html.lastIndexOf("</body>");
        html = i >= 0 ? html.slice(0, i) + bodyAdd + html.slice(i) : html + bodyAdd;
      }
    }
    return html;
  }

  /* ───────────────────────── editor preview ───────────────────────── */
  function loadFonts(b) {
    var href = b ? fontsHref(b) : "";
    var l = $("ias-brand-fonts");
    if (!href) return;
    if (!l) { l = document.createElement("link"); l.id = "ias-brand-fonts"; l.rel = "stylesheet"; document.head.appendChild(l); }
    if (l.getAttribute("href") !== href) l.setAttribute("href", href);
  }
  function editorStyle() {
    var st = $("ias-brand-editor-css");
    if (!st) { st = document.createElement("style"); st.id = "ias-brand-editor-css"; document.head.appendChild(st); }
    var b = active;
    if (!b) { st.textContent = ""; return; }
    loadFonts(b);
    var t = [".text-overlay{font-family:" + font(b.bodyFont).stack + ";border-radius:" + b.radius + "px}",
      ".text-overlay h1,.text-overlay h2,.text-overlay h3{font-family:" + font(b.headingFont).stack + "}"];
    if (b.captionStyle === "banner") t.push(".text-overlay{background:" + b.primary + "!important;color:" + onColor(b.primary, b) + "!important;border-left:6px solid " + b.accent + ";font-weight:600}");
    if (b.captionStyle === "card") t.push(".text-overlay{box-shadow:0 12px 32px rgba(0,0,0,.18)}");
    st.textContent = t.join("\n");
  }

  /* ───────────────────────── colour extraction ───────────────────────── */
  function loadImage(src) {
    return new Promise(function (res, rej) {
      if (src && src.tagName === "IMG" && src.complete) return res(src);
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error("Image could not be read")); };
      img.src = typeof src === "string" ? src : src.src;
    });
  }
  function kmeans(px, k) {
    if (!px.length) return [];
    // deterministic k-means++ style seeding: start at the most common-ish (first) pixel, then farthest points
    var cents = [px[Math.floor(px.length / 2)].slice()];
    function d2(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x + y * y + z * z; }
    while (cents.length < k) {
      var best = null, bd = -1;
      for (var i = 0; i < px.length; i += 3) {
        var md = Infinity;
        for (var c = 0; c < cents.length; c++) md = Math.min(md, d2(px[i], cents[c]));
        if (md > bd) { bd = md; best = px[i]; }
      }
      if (!best || bd < 1) break;
      cents.push(best.slice());
    }
    var assign = new Array(px.length);
    for (var it = 0; it < 12; it++) {
      var sums = cents.map(function () { return [0, 0, 0, 0]; });
      for (var p = 0; p < px.length; p++) {
        var bi = 0, bv = Infinity;
        for (var j = 0; j < cents.length; j++) { var v = d2(px[p], cents[j]); if (v < bv) { bv = v; bi = j; } }
        assign[p] = bi;
        var s = sums[bi]; s[0] += px[p][0]; s[1] += px[p][1]; s[2] += px[p][2]; s[3]++;
      }
      cents = cents.map(function (c0, j2) { var s2 = sums[j2]; return s2[3] ? [s2[0] / s2[3], s2[1] / s2[3], s2[2] / s2[3], s2[3]] : c0; });
    }
    return cents.map(function (c) { return { hex: rgbToHex({ r: c[0], g: c[1], b: c[2] }), count: c[3] || 0 }; })
      .filter(function (c) { return c.count > 0; })
      .sort(function (a, b) { return b.count - a.count; });
  }
  function extractColors(src, k) {
    return loadImage(src).then(function (img) {
      var W = 64, H = 64;
      var cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      var ctx = cv.getContext("2d");
      ctx.drawImage(img, 0, 0, W, H);
      var d = ctx.getImageData(0, 0, W, H).data, px = [];
      for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 128) px.push([d[i], d[i + 1], d[i + 2]]);
      return kmeans(px, k || 5);
    });
  }
  // propose primary/accent/secondary from a palette
  function proposeFromPalette(pal, b) {
    if (!pal.length) return {};
    var cand = pal.map(function (p) { var c = hexToRgb(p.hex); return { hex: p.hex, s: saturation(c), l: lum(c), n: p.count }; });
    // background-ish (very light / very dark, low saturation) are ignored for primary
    var colourful = cand.filter(function (c) { return c.l > 0.02 && c.l < 0.85; });
    if (!colourful.length) colourful = cand;
    var primary = colourful.slice().sort(function (a, c) { return c.n * (0.4 + c.s) * (1.2 - c.l) - a.n * (0.4 + a.s) * (1.2 - a.l); })[0];
    var rest = colourful.filter(function (c) { return c !== primary; });
    var accent = rest.slice().sort(function (a, c) { return (c.s * 2 + contrast(c.hex, primary.hex) / 7) - (a.s * 2 + contrast(a.hex, primary.hex) / 7); })[0] || primary;
    var secondary = rest.filter(function (c) { return c !== accent; })[0] || accent;
    return { primary: primary.hex, accent: accent.hex, secondary: secondary.hex };
  }

  /* ───────────────────────── project data hooks ───────────────────────── */
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasBrand) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try {
        if (d && typeof d === "object") {
          d.brand = active ? JSON.parse(JSON.stringify(active)) : null;
          d.layoutFixes = JSON.parse(JSON.stringify(fixes || {}));
        }
      } catch (e) {}
      return d;
    };
    proto.restoreScene = function (data) {
      var r = res.apply(this, arguments);
      try {
        var touched = false;
        if (data && Object.prototype.hasOwnProperty.call(data, "brand")) { active = normalize(data.brand); touched = true; }
        else if (data && typeof data === "object" && "entities" in data && "articleStructure" in data && "cameraRecordings" in data) { active = null; touched = true; } // full project from before brand kits
        if (data && Object.prototype.hasOwnProperty.call(data, "layoutFixes")) { fixes = data.layoutFixes && typeof data.layoutFixes === "object" ? JSON.parse(JSON.stringify(data.layoutFixes)) : {}; touched = true; }
        if (touched) { editorStyle(); renderPanel(); }
      } catch (e) { console.warn("[IAS.brand] restore failed", e); }
      return r;
    };
    proto.__iasBrand = true;
    return true;
  }

  function wrapFinalize() {
    var U = IAS.uploads;
    if (!U || typeof U.finalize !== "function" || U.finalize.__iasBrand) return !!(U && U.finalize && U.finalize.__iasBrand);
    var orig = U.finalize;
    var w = function (html) {
      try { html = inject(html); } catch (e) { console.warn("[IAS.brand] inject failed", e); }
      return orig.apply(this, [html].concat([].slice.call(arguments, 1)));
    };
    w.__iasBrand = true;
    U.finalize = w;
    return true;
  }

  function wrapTemplates() {
    var T = IAS.templates;
    if (!T || typeof T.apply !== "function" || T.apply.__iasBrand) return !!(T && T.apply && T.apply.__iasBrand);
    var orig = T.apply;
    var w = function () {
      var keep = active ? JSON.parse(JSON.stringify(active)) : null;
      var p = orig.apply(this, arguments);
      return Promise.resolve(p).then(function (ok) {
        if (ok && keep) {
          try {
            active = normalize(keep);
            applyToProject(active);
            changed("Look: restyle template (" + active.name + ")");
            // the restyle belongs to the template's one undo step (templates/api.js apply)
            var la = T.lastApply;
            if (la && IAS.history && IAS.history.squash) IAS.history.squash(la.h0, la.label);
          } catch (e) { console.warn("[IAS.brand] template restyle failed", e); }
        }
        return ok;
      });
    };
    w.__iasBrand = true;
    T.apply = w;
    return true;
  }

  /* ───────────────────────── panel UI ───────────────────────── */
  var PANEL_ID = "ias-brand-panel";
  var UI_CSS = [
    "#ias-brand-panel .ib-sec{margin:0 0 16px;padding:0 0 14px;border-bottom:1px solid var(--rule,#d9d1c3)}",
    "#ias-brand-panel .ib-sec:last-child{border-bottom:0}",
    "#ias-brand-panel h4{font:600 12px/1.3 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#6b6358);margin:0 0 8px}",
    "#ias-brand-panel .ib-kits{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
    "#ias-brand-panel .ib-kit{display:flex;flex-direction:column;gap:6px;text-align:left;padding:8px 10px;border:1px solid var(--rule,#d9d1c3);border-radius:var(--radius,8px);background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);cursor:pointer;font:500 12px/1.2 var(--font-ui,system-ui);width:auto;margin:0}",
    "#ias-brand-panel .ib-kit[aria-pressed=true]{border-color:var(--accent,#d6452f);box-shadow:0 0 0 2px var(--accent-soft,#f7ddd5)}",
    "#ias-brand-panel .ib-kit:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
    "#ias-brand-panel .ib-sw{display:flex;gap:3px}#ias-brand-panel .ib-sw i{width:16px;height:16px;border-radius:3px;border:1px solid rgba(0,0,0,.12)}",
    "#ias-brand-panel .ib-kit small{color:var(--text-muted,#6b6358);font-size:11px}",
    "#ias-brand-panel .ib-kit .ib-del{align-self:flex-end;font-size:11px;color:var(--danger,#b3261e);background:none;border:0;padding:0;cursor:pointer;width:auto;margin:0}",
    "#ias-brand-panel .ib-row{display:grid;grid-template-columns:110px 1fr;align-items:center;gap:8px;margin:6px 0}",
    "#ias-brand-panel .ib-row label{font-size:12px;color:var(--text-2,#3d3830)}",
    "#ias-brand-panel .ib-row input[type=color]{width:44px;height:30px;padding:0;border:1px solid var(--rule,#d9d1c3);border-radius:6px;background:none}",
    "#ias-brand-panel .ib-row select,#ias-brand-panel .ib-row input[type=text],#ias-brand-panel .ib-row input[type=number]{width:100%;margin:0}",
    "#ias-brand-panel .ib-hint{font-size:11px;font-family:var(--font-mono,ui-monospace);color:var(--text-muted,#6b6358);margin:4px 0 0;line-height:1.5}",
    "#ias-brand-panel .ib-hint b.bad{color:var(--danger,#b3261e)}#ias-brand-panel .ib-hint b.ok{color:var(--ok-ink,#23472d)}",
    "#ias-brand-panel .ib-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}",
    "#ias-brand-panel .ib-btns button{width:auto;margin:0;padding:6px 12px;font-size:12px}",
    "#ias-brand-panel .ib-logo{display:flex;align-items:center;gap:10px}",
    "#ias-brand-panel .ib-logo img{max-width:96px;max-height:48px;object-fit:contain;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/12px 12px;border:1px solid var(--rule,#d9d1c3);border-radius:6px;padding:4px}",
    "#ias-brand-panel .ib-pal{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}",
    "#ias-brand-panel .ib-pal button{width:28px!important;height:28px;min-width:0;margin:0!important;padding:0!important;border-radius:50%!important;border:2px solid #fff!important;box-shadow:0 0 0 1px rgba(0,0,0,.2);cursor:pointer}",
    "#ias-brand-panel .ib-preview{border-radius:var(--radius,8px);overflow:hidden;border:1px solid var(--rule,#d9d1c3)}",
    "#ias-brand-panel .ib-pv-title{padding:14px;text-align:center}",
    "#ias-brand-panel .ib-pv-title b{display:block;font-size:20px;line-height:1.15}",
    "#ias-brand-panel .ib-pv-title small{display:block;font-size:10px;letter-spacing:.14em;margin-bottom:4px}",
    "#ias-brand-panel .ib-pv-body{padding:12px 14px;font-size:13px;line-height:1.5}",
    "#ias-brand-panel .ib-pv-cap{margin:10px auto 2px;max-width:85%;padding:10px 12px;font-size:12px}",
    "#ias-brand-panel .ib-pv-bar{height:4px}",
    "#ias-brand-panel .ib-empty{font-size:12px;color:var(--text-muted,#6b6358);margin:0 0 8px}",
  ].join("\n");

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.indexOf("on") === 0 && typeof attrs[k] === "function") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }

  var editTimer = null;
  function edit(patch, label) {
    var b = normalize(active || DEFAULT);
    Object.keys(patch).forEach(function (k) { b[k] = patch[k]; });
    b.kitId = null;
    if (b.name === DEFAULT.name || !active) b.name = (active && active.name) || "Custom";
    active = normalize(b);
    applyToProject(active);
    editorStyle();
    renderPreviewOnly();
    clearTimeout(editTimer);
    editTimer = setTimeout(function () { changed(label || "Look edit"); }, 400);
  }

  function ratioTxt(a, b, min) {
    var r = contrast(a, b);
    return '<b class="' + (r >= min ? "ok" : "bad") + '">' + r.toFixed(1) + ":1</b>";
  }

  function renderPreviewOnly() {
    var pv = document.querySelector("#" + PANEL_ID + " .ib-preview");
    if (!pv || !active) return;
    var b = active, onP = onColor(b.primary, b), ink = sectionInk(b.background, b), cap = caption(b);
    pv.innerHTML = "";
    var bar = el("div", { class: "ib-pv-bar" }); bar.style.background = b.accent; bar.style.width = "60%";
    var t = el("div", { class: "ib-pv-title" }, [el("small", { text: "KICKER" }), el("b", { text: "Your headline here" })]);
    t.style.background = b.primary; t.style.color = onP;
    t.querySelector("small").style.color = bestText(b.primary, [b.accent, onP]);
    t.querySelector("b").style.fontFamily = font(b.headingFont).stack;
    var body = el("div", { class: "ib-pv-body" }, [el("span", { text: "Body text in " + font(b.bodyFont).label + ", with " }), el("u", { text: "a link" }), el("span", { text: "." })]);
    body.style.background = b.background; body.style.color = ink.text; body.style.fontFamily = font(b.bodyFont).stack;
    body.querySelector("u").style.color = ink.link;
    var c = el("div", { class: "ib-pv-cap", text: "A caption card over the 3D scene." });
    var cb = hexToRgb(cap.bg);
    c.style.background = "rgba(" + cb.r + "," + cb.g + "," + cb.b + "," + cap.opacity + ")";
    c.style.color = cap.text; c.style.borderRadius = b.radius + "px"; c.style.fontFamily = font(b.bodyFont).stack;
    if (b.captionStyle === "banner") { c.style.borderLeft = "5px solid " + b.accent; c.style.fontWeight = "600"; }
    if (b.captionStyle === "card") c.style.boxShadow = "0 6px 16px rgba(0,0,0,.2)";
    var capWrap = el("div", {}, [c]); capWrap.style.background = "linear-gradient(135deg,#6b7a8f,#2b3440)"; capWrap.style.padding = "4px 0 10px";
    body.appendChild(capWrap);
    pv.appendChild(bar); pv.appendChild(t); pv.appendChild(body);
    var h = document.querySelector("#" + PANEL_ID + " .ib-contrast");
    if (h) {
      h.innerHTML = "Text on background " + ratioTxt(ink.text, b.background, 4.5) +
        " · on primary " + ratioTxt(onP, b.primary, 4.5) + "<br>Links " + ratioTxt(ink.link, b.background, 4.5) +
        " · caption " + ratioTxt(cap.text, rgbToHex(over(cap.bg, cap.opacity, "#808080")), 4.5) +
        (contrast(b.text, b.background) < 4.5 ? "<br>Text colour is adjusted automatically where it would be unreadable." : "");
    }
  }

  function readFileAsDataURL(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
      r.readAsDataURL(file);
    });
  }
  function onLogoFile(file) {
    if (!file) return;
    if (!/^image\/(svg\+xml|png)$/.test(file.type) && !/\.(svg|png)$/i.test(file.name)) {
      toast("Logo must be an SVG or PNG file.", "warning");
      return;
    }
    var viaDataURL = function () {
      if (file.size > 300 * 1024) { toast("The logo is larger than 300 KB and couldn't be saved with the project. Use a smaller file or the studio server.", "warning"); return; }
      readFileAsDataURL(file).then(function (u) { edit({ logo: u, logoCorner: (active && active.logoCorner !== "none" && active.logoCorner) || "top-right" }, "Look: logo"); });
    };
    if (location.protocol === "file:" || typeof IAS.upload !== "function") return viaDataURL();
    // small logos travel inside the project as a dataURL (no blob: URLs that die on reload)
    IAS.upload(file, { label: "Logo" }).then(function (r) {
      if (r && r.uploaded) edit({ logo: r.url, logoCorner: (active && active.logoCorner !== "none" && active.logoCorner) || "top-right" }, "Look: logo");
      else { try { if (r && /^blob:/.test(r.url)) URL.revokeObjectURL(r.url); } catch (e) {} viaDataURL(); }
    });
  }
  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
    try { if (typeof window.showNotification === "function") window.showNotification(msg, kind || "info"); } catch (e) {}
  }

  function colorRow(key, label) {
    var inp = el("input", { type: "color", id: "ib-" + key, value: active ? active[key] : DEFAULT[key] });
    inp.addEventListener("input", function () { var p = {}; p[key] = inp.value; edit(p, "Look: " + label.toLowerCase()); });
    return el("div", { class: "ib-row" }, [el("label", { for: "ib-" + key, text: label }), inp]);
  }
  function selectRow(key, label, options) {
    var s = el("select", { id: "ib-" + key });
    options.forEach(function (o) { var op = el("option", { value: o[0], text: o[1] }); s.appendChild(op); });
    s.value = active ? String(active[key]) : String(DEFAULT[key]);
    s.addEventListener("change", function () { var p = {}; p[key] = s.value; edit(p, "Look: " + label.toLowerCase()); });
    return el("div", { class: "ib-row" }, [el("label", { for: "ib-" + key, text: label }), s]);
  }

  // Simplify 2026-12 (a4): Look leads with "Pick a look" (cards); every other setting sits in a
  // collapsed section whose one-line summary shows the current value. Open sections are remembered.
  var LS_OPEN = "ias.simple.look.open";
  function lookOpen(key) {
    try { return (JSON.parse(localStorage.getItem(LS_OPEN) || "[]") || []).indexOf(key) >= 0; } catch (e) { return false; }
  }
  function lookSec(key, name, value, kids) {
    var d = el("details", { class: "ias-look-sec", "data-look": key });
    if (lookOpen(key)) d.open = true;
    d.appendChild(el("summary", {}, [el("span", { class: "ias-look-name", text: name }), el("span", { class: "ias-look-val", text: value || "" })]));
    var body = el("div", { class: "ias-look-body" }, kids || []);
    d.appendChild(body);
    d.addEventListener("toggle", function () {
      try {
        var a = JSON.parse(localStorage.getItem(LS_OPEN) || "[]") || [];
        a = a.filter(function (k) { return k !== key; });
        if (d.open) a.push(key);
        localStorage.setItem(LS_OPEN, JSON.stringify(a));
      } catch (e) {}
    });
    d.body = body;
    return d;
  }
  IAS.lookSec = lookSec; // the Article-look part (was ias-design.js) builds its sections with this too

  var CORNER_TXT = { none: "not shown", "top-left": "top left", "top-right": "top right", "bottom-left": "bottom left", "bottom-right": "bottom right" };
  function renderPanel() {
    var panel = $(PANEL_ID);
    if (!panel) return;
    var focusId = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.id : null;
    panel.innerHTML = "";
    panel.appendChild(el("h3", { text: "Look" }));

    // 1. Pick a look: one click applies
    var kitSec = el("div", { class: "ib-sec ib-looks" }, [el("h4", { id: "ib-pick-h", text: "Pick a look" })]);
    var grid = el("div", { class: "ib-kits", role: "group", "aria-labelledby": "ib-pick-h" });
    kits().forEach(function (k) {
      var on = !!(active && active.kitId === k.id);
      var sw = el("span", { class: "ib-sw", "aria-hidden": "true" });
      [k.primary, k.accent, k.background, k.text].forEach(function (c) { var i = el("i"); i.style.background = c; sw.appendChild(i); });
      var nm = el("span", { class: "ib-kit-name", text: k.name });
      nm.style.fontFamily = font(k.headingFont).stack;
      var b = el("button", { type: "button", id: "ib-kit-" + k.id, class: "ib-kit", "aria-pressed": on ? "true" : "false", title: "Apply " + k.name + " (" + font(k.headingFont).label + " / " + font(k.bodyFont).label + ")" },
        [el("span", { class: "ib-kit-check", "aria-hidden": "true", text: on ? "✓" : "" }), nm, sw]);
      b.addEventListener("click", function () { applyKit(k.id); toast("Look “" + k.name + "” applied.", "success"); });
      grid.appendChild(b);
    });
    kitSec.appendChild(grid);
    if (!active) {
      kitSec.appendChild(el("p", { class: "ib-empty" }, ["No look yet: pick one above, or ",
        el("button", { type: "button", class: "ib-linkbtn", text: "start your own look", onclick: function () { set(JSON.parse(JSON.stringify(DEFAULT))); } }), "."]));
    }
    // Manage looks (quiet): save, stop using, delete saved ones
    var man = el("details", { class: "ib-manage" }, [el("summary", { text: "Manage looks" })]);
    if (lookOpen("manage")) man.open = true;
    man.addEventListener("toggle", function () {
      try {
        var a = (JSON.parse(localStorage.getItem(LS_OPEN) || "[]") || []).filter(function (x) { return x !== "manage"; });
        if (man.open) a.push("manage");
        localStorage.setItem(LS_OPEN, JSON.stringify(a));
      } catch (e) {}
    });
    var btns = el("div", { class: "ib-btns" });
    btns.appendChild(el("button", { type: "button", text: "Save this look…", disabled: active ? null : "disabled", onclick: function () {
      if (!IAS.promptDialog) { toast("The studio is still loading. Try again in a moment.", "info"); return; }
      IAS.promptDialog({ title: "Save as brand kit", label: "Kit name", value: (active && active.name) || "My kit", ok: "Save kit" }).then(function (n) {
        if (n) { if (saveKit(n)) toast("Saved kit “" + n + "”.", "success"); else toast("Could not save the kit (browser storage unavailable).", "warning"); }
      });
    } }));
    btns.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Remove look", title: "Stop using a look: the article style's own colours and fonts", disabled: active ? null : "disabled", onclick: function () { set(null); } }));
    man.appendChild(btns);
    var mine = kits().filter(function (k) { return !k.builtIn; });
    if (mine.length) {
      var del = el("div", { class: "ib-btns ib-mine" }, [el("span", { class: "ib-hint", text: "Your saved looks:" })]);
      mine.forEach(function (k) {
        del.appendChild(el("button", { type: "button", class: "ias-btn-ghost ib-del", text: "Delete “" + k.name + "”…", "aria-label": "Delete saved look " + k.name, onclick: function () {
          var ask = IAS.confirmDialog ? IAS.confirmDialog({ title: "Delete the saved look “" + k.name + "”?", text: "This removes it from this computer. Articles that use it keep their colours and fonts.", ok: "Delete", danger: true }) : Promise.resolve(window.confirm("Delete the saved kit “" + k.name + "”?"));
          ask.then(function (yes) { if (yes) deleteKit(k.id); });
        } }));
      });
      man.appendChild(del);
    }
    kitSec.appendChild(man);
    panel.appendChild(kitSec);

    // 2. Colours (the article accent from Article look joins here, in .ib-accent-slot)
    var colKids = [el("div", { class: "ib-accent-slot" })];
    var colVal = "from the look";
    if (active) {
      if (!active.kitId) colVal = "your own";
      [["primary", "Primary"], ["secondary", "Secondary"], ["accent", "Accent"], ["background", "Background"], ["text", "Text"]].forEach(function (p) { colKids.push(colorRow(p[0], p[1])); });
      colKids.push(el("p", { class: "ib-hint ib-contrast", "aria-live": "polite" }));
      colKids.push(el("p", { class: "ib-sub-h", text: "Sample" }));
      colKids.push(el("div", { class: "ib-preview" }));
      // was "Re-apply to camera stops & sections" (applyToProject: caption-card colours + section backgrounds)
      colKids.push(el("div", { class: "ib-btns" }, [
        el("button", { type: "button", text: "Recolour all sections to match", title: "Gives the title band, text sections" + (hasScene3d() ? " and the captions over the 3D scene" : "") + " this look's colours again (after you changed one by hand)", onclick: function () { applyToProject(); changed("Look: re-apply"); } }),
      ]));
    } else {
      colVal = "the style's own";
      colKids.push(el("p", { class: "ib-hint", text: "Pick a look above to set all the colours at once." }));
    }
    var colSec = lookSec("colours", "Colours", colVal, colKids);
    colSec.querySelector(".ias-look-val").classList.add("ib-col-val");
    colSec.querySelector(".ias-look-val").setAttribute("data-base", colVal);
    panel.appendChild(colSec);

    if (active) {
      // 3. Fonts and shapes
      var fontOpts = FONTS.map(function (f) { return [f.id, f.label]; });
      var rad = el("input", { type: "number", id: "ib-radius", min: "0", max: "32", step: "1", value: String(active.radius) });
      rad.addEventListener("input", function () { edit({ radius: +rad.value || 0 }, "Look: corner radius"); });
      var by = el("input", { type: "text", id: "ib-byline", maxlength: "300", value: active.byline, placeholder: "© 2026 Your Newsroom · Story by …" });
      by.addEventListener("input", function () { edit({ byline: by.value }, "Look: footer line"); });
      panel.appendChild(lookSec("fonts", "Fonts and shapes", font(active.headingFont).label + " / " + font(active.bodyFont).label, [
        selectRow("headingFont", "Headings", fontOpts),
        selectRow("bodyFont", "Body", fontOpts),
        selectRow("captionStyle", "Captions", [["card", "Card"], ["minimal", "Minimal"], ["banner", "Bold banner"]]),
        el("div", { class: "ib-row" }, [el("label", { for: "ib-radius", text: "Corner radius (px)" }), rad]),
        el("div", { class: "ib-row" }, [el("label", { for: "ib-byline", text: "Footer line" }), by]),
      ]));

      // 4. Logo
      var file = el("input", { type: "file", accept: ".svg,.png,image/svg+xml,image/png", id: "ib-logo-file" });
      file.style.display = "none";
      file.addEventListener("change", function () { onLogoFile(file.files && file.files[0]); file.value = ""; });
      var lw = el("div", { class: "ib-logo" });
      if (active.logo) { var im = el("img", { alt: "Logo preview", src: active.logo }); lw.appendChild(im); }
      lw.appendChild(el("button", { type: "button", id: "ib-logo-btn", text: active.logo ? "Replace…" : "Upload SVG/PNG…", onclick: function () { file.click(); } }));
      if (active.logo) lw.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Remove", onclick: function () { edit({ logo: "", logoCorner: "none" }, "Look: remove logo"); renderPanel(); } }));
      var logoSec = lookSec("logo", "Logo", active.logo ? (active.logoCorner === "none" ? "added, not shown" : CORNER_TXT[active.logoCorner] + " corner") : "none", [lw, file,
        selectRow("logoCorner", "In the reader", [["none", "Not shown"], ["top-left", "Top left corner"], ["top-right", "Top right corner"], ["bottom-left", "Bottom left"], ["bottom-right", "Bottom right"]])]);
      if (active.logo) {
        var pal = el("div", { class: "ib-pal", "aria-label": "Colours from the logo" });
        logoSec.body.appendChild(el("div", { class: "ib-btns" }, [el("button", { type: "button", text: "Extract colours from logo", onclick: function () {
          extractColors(active.logo, 5).then(function (p) {
            pal.innerHTML = "";
            var prop = proposeFromPalette(p, active);
            p.forEach(function (c) {
              var sw = el("button", { type: "button", title: c.hex + " — click to use as primary (shift: accent)", "aria-label": "Use " + c.hex });
              sw.style.background = c.hex;
              sw.addEventListener("click", function (e) { edit(e.shiftKey ? { accent: c.hex } : { primary: c.hex }, "Look: colour from logo"); renderPanel(); });
              pal.appendChild(sw);
            });
            pal.appendChild(el("button", { type: "button", text: "Use proposal", title: "primary " + prop.primary + ", accent " + prop.accent, onclick: function () { edit(prop, "Look: colours from logo"); renderPanel(); } }));
            pal.lastChild.setAttribute("style", "width:auto!important;border-radius:6px!important;padding:2px 10px!important;height:28px;box-shadow:none;border:1px solid var(--rule)!important");
          }).catch(function (err) { toast("Couldn't read colours: " + err.message, "warning"); });
        } })]));
        logoSec.body.appendChild(pal);
      }
      panel.appendChild(logoSec);
    }

    // 5. Motion (the animation-style cards from ias-animate are moved into this slot)
    panel.appendChild(lookSec("motion", "Motion", "", [el("div", { class: "ias-look-motion-slot" })]));

    // Article look (title card, text width, ending, pull quotes, accent): placed after "Pick a look"
    try { if (IAS.articleDesign && IAS.articleDesign._renderInto) IAS.articleDesign._renderInto(panel); } catch (e) { console.warn("[IAS.brand] story look panel failed", e); }
    renderPreviewOnly();
    if (focusId && $(focusId)) $(focusId).focus();
  }
  function hasScene3d() {
    try { return sections().some(function (s) { return s && s.type === "3d"; }); } catch (e) { return false; }
  }

  function buildPanel() {
    if (!$("ias-brand-ui-css")) {
      var st = document.createElement("style");
      st.id = "ias-brand-ui-css";
      st.textContent = UI_CSS;
      document.head.appendChild(st);
    }
    var anchor = $("save-load-panel");
    if (!anchor) return false;
    if (!$(PANEL_ID)) {
      var p = el("div", { id: PANEL_ID, class: "panel" });
      anchor.parentNode.insertBefore(p, anchor.nextSibling);
    }
    try {
      var st2 = IAS.nav && IAS.nav.stages && IAS.nav.stages.filter(function (s) { return s.id === "publish"; })[0];
      if (st2 && !st2.panels.some(function (x) { return x.id === PANEL_ID; })) {
        var at = st2.panels.findIndex(function (x) { return x.id === "save-load-panel"; });
        st2.panels.splice(at + 1, 0, { id: PANEL_ID, label: "Look" });
      }
    } catch (e) {}
    renderPanel();
    return true;
  }

  IAS.brand = {
    get: function () { return active ? JSON.parse(JSON.stringify(active)) : null; },
    set: set,
    applyKit: applyKit,
    applyToProject: applyToProject,
    kits: kits,
    builtIns: BUILT_INS.map(function (k) { return k.id; }),
    saveKit: saveKit,
    deleteKit: deleteKit,
    extractColors: extractColors,
    proposeFromPalette: proposeFromPalette,
    caption: caption,
    sectionInk: sectionInk,
    css: css,
    inject: inject,
    fonts: FONTS,
    contrast: contrast,
    bestText: bestText,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    over: over,
    lum: lum,
    setSlideStyle: setSlideStyle,
    layoutFixes: function () { return JSON.parse(JSON.stringify(fixes || {})); },
    setLayoutFixes: function (f, label) {
      fixes = f && typeof f === "object" ? JSON.parse(JSON.stringify(f)) : {};
      changed(label === undefined ? "Layout fix" : label);
    },
    setLogoCorner: function (c, label) {
      if (!active || CORNERS.indexOf(c) < 0) return false;
      active.logoCorner = c;
      changed(label || "Look: logo corner");
      return true;
    },
    open: function () { try { IAS.nav && IAS.nav.go && IAS.nav.go("publish", PANEL_ID); } catch (e) {} },
    _panelId: PANEL_ID,
  };

  patchSceneManager();
  wrapFinalize();
  function boot() {
    patchSceneManager();
    wrapFinalize();
    wrapTemplates();
    var n = 0;
    (function again() {
      var ok = buildPanel() && wrapTemplates() && wrapFinalize();
      if (!ok && ++n < 40) setTimeout(again, 250);
    })();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-design.js ===== */
try {
/* Interactive Article Studio - article design: title card, one accent colour,
 * closing picture, pull-quote roles (plain JS, classic script, no build).
 *
 * IAS.articleDesign
 *   .get()                     {titleCard:{enabled, mode, hasMedia}, accent, style, closing:{present}}
 *   .accent()                  effective accent (article accent, else the article style's, else null)
 *   .setAccent(hex|null, label)            article-level accent ("" / null = follow the style)
 *   .accentFromTitlePicture()  Promise<{accent, palette}> k-means palette (IAS.brand.extractColors)
 *   .setTitleCard(mode, opts)  mode "overlay" | "below" | "off"; opts.media {type, src, alt, caption}
 *                              Adds a title card section when the article has none.
 *   .setTitleMedia(media)      {type:"auto"|"image"|"video"|"scene"|"none", src, alt, caption}
 *   .addClosing(opts) / .removeClosing()   final full-width picture / scene + a short last line
 *   .addPullQuote(opts)        a pull-quote section (layout "quote") before the closing
 *   .autoDesign(opts)          template default: card + accent + muted colours + closing
 *   .pictures()                pictures found in the article [{src, alt, sec, leading}]
 *   .css(opts) / .transform(html)          export pieces (also used by the preview)
 *
 * Data
 *   Title card: section 0 with iasTitleCard (templates/api.js setTitleCard) gains
 *     sec.tc = {mode:"overlay"|"below", media:{type, src, alt, caption}}. No sec.tc = the
 *     classic title section (old projects look unchanged).
 *   Closing: a text section with sec.iasClosing = true, sec.closingMedia = {type, src, alt,
 *     caption}; its text (sec.content) is the short last line.
 *   Accent: project data `articleDesign` = {v:1, accent:"#hex"|null} via captureSceneData /
 *     restoreScene (wrapper on SceneManager.prototype, like ias-brand.js). A full project
 *     without the field (old file) resets it.
 * Export (IAS.uploads.finalize + IAS_ANIMATE.renderArticleSection wrappers):
 *   data-ias-role="title-card" (inside: "headline", "dek"), "closing", "pull-quote";
 *   --ias-accent on <html> and <body> (data-ias-article on body).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.articleDesign) return;

  var design = null; // {v:1, accent}
  var MODES = { overlay: 1, below: 1 };
  var MEDIA = { auto: 1, image: 1, video: 1, scene: 1, none: 1 };

  /* ───────────────────────── helpers ───────────────────────── */
  function $(id) { return document.getElementById(id); }
  function secs() {
    try { return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : []; } catch (e) { return []; } // eslint-disable-line no-undef
  }
  function videos() {
    try { return typeof videosList !== "undefined" && videosList ? videosList : []; } catch (e) { return []; } // eslint-disable-line no-undef
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) {
    u = String(u == null ? "" : u).trim();
    if (/^(javascript|vbscript):/i.test(u.replace(/\s+/g, "")) || /^data:(?!image\/|video\/)/i.test(u)) return "";
    return u;
  }
  function normHex(h) {
    var s = String(h || "").trim();
    if (/^#[0-9a-f]{3}$/i.test(s)) s = "#" + s.slice(1).replace(/./g, "$&$&");
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null;
  }
  function rgb(h) { h = normHex(h) || "#888888"; return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function hex(c) { return "#" + c.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))).toString(16); return v.length < 2 ? "0" + v : v; }).join(""); }
  function lum(h) {
    var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function sat(h) { var c = rgb(h), mx = Math.max.apply(null, c), mn = Math.min.apply(null, c); return mx ? (mx - mn) / mx : 0; }
  function plain(html) { return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); }
  // plain text with the entities decoded: callers escape it again (esc), so "&#39;" must not stay (J1-1: "Millbrook&#39;s")
  function text(html) { return plain(html).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/gi, "'").replace(/&amp;/g, "&"); }
  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
    try { if (typeof window.showNotification === "function") window.showNotification(msg, kind || "info"); } catch (e) {}
  }
  function brand() { try { return IAS.brand && IAS.brand.get ? IAS.brand.get() : null; } catch (e) { return null; } }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  function changed(label) {
    try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "article-design" } })); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:article-design-changed", { detail: get() })); } catch (e) {}
    if (label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
    renderUI();
  }

  /* ───────────────────────── reading the article ───────────────────────── */
  function titleSec() { var s = secs()[0]; return s && s.iasTitleCard ? s : null; }
  function tcOn(sec) { return !!(sec && sec.iasTitleCard && sec.tc && MODES[sec.tc.mode]); }
  function closingIndex() {
    var a = secs();
    for (var i = a.length - 1; i >= 0; i--) if (a[i] && a[i].iasClosing) return i;
    return -1;
  }
  function parts(sec) {
    var out = { title: (sec && sec.title) || "", kicker: "", dek: "", byline: "", extra: [] };
    var html = String((sec && sec.content) || "");
    var re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi, m, any = false;
    while ((m = re.exec(html))) {
      any = true;
      var inner = m[1], txt = text(inner);
      if (!txt) continue;
      var st = /^\s*<strong>([\s\S]*?)<\/strong>\s*$/i.exec(inner);
      if (st && !out.kicker && !out.dek) out.kicker = text(st[1]);
      else if (/<em>/i.test(inner) && !out.dek) out.dek = text(inner);
      else if (!out.byline) out.byline = txt;
      else out.extra.push(txt);
    }
    if (!any && plain(html)) out.dek = text(html);
    return out;
  }
  function imgsIn(html) {
    var out = [];
    String(html || "").replace(/<img\b[^>]*>/gi, function (tag) {
      var s = /\bsrc="([^"]*)"/i.exec(tag), a = /\balt="([^"]*)"/i.exec(tag);
      if (s && s[1]) out.push({ src: s[1].replace(/&amp;/g, "&"), alt: a ? a[1].replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&") : "" });
      return tag;
    });
    return out;
  }
  // a section whose text starts with a picture paragraph (an "opening" figure)
  function leadingFigure(sec) {
    if (!sec || sec.type !== "article" || sec.layout) return null;
    var html = String(sec.content || "");
    var m = /^\s*(<p\b[^>]*>\s*<img\b[^>]*>\s*<\/p>)/i.exec(html);
    if (!m) return null;
    var img = imgsIn(m[1])[0];
    if (!img) return null;
    var rest = html.slice(m[0].length);
    var cap = /^\s*(<p\b([^>]*)>([\s\S]*?)<\/p>)/i.exec(rest), caption = "", capLen = 0;
    if (cap && !/<img/i.test(cap[3]) && /style="[^"]*(font-size|opacity)|class="[^"]*caption/i.test(cap[2]) && plain(cap[3]).length < 260) {
      caption = text(cap[3]);
      capLen = cap[0].length;
    }
    return { src: img.src, alt: img.alt, caption: caption, cut: m[0].length + capLen };
  }
  function pictures() {
    var out = [];
    secs().forEach(function (s, i) {
      if (!s || s.type !== "article" || s.iasClosing || (s.iasTitleCard && i === 0)) return;
      var lead = leadingFigure(s);
      imgsIn(s.content).forEach(function (im, k) { out.push({ src: im.src, alt: im.alt, sec: i, leading: !!(lead && k === 0) }); });
      var d = s.data || {};
      [d.media, d.before, d.after].forEach(function (x) { if (x) out.push({ src: typeof x === "string" ? x : x.src, alt: (x && x.alt) || "", sec: i }); });
      (Array.isArray(d.items) ? d.items : []).concat(Array.isArray(d.steps) ? d.steps : []).forEach(function (x) {
        if (x && (typeof x === "string" ? /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(x) : x.src)) out.push({ src: typeof x === "string" ? x : x.src, alt: (x && x.alt) || "", sec: i });
      });
    });
    return out.filter(function (p) { return p.src; });
  }
  function hasScene() { return secs().some(function (s) { return s && s.type === "3d"; }); }
  function firstContentSec() {
    var a = secs();
    for (var i = 0; i < a.length; i++) if (a[i] && !(a[i].iasTitleCard && i === 0)) return a[i];
    return null;
  }
  // "auto" media: a 3D opening → the live scene, else the first picture, else a 3D scene anywhere
  function resolveMedia(media, role) {
    media = media || { type: "auto" };
    var t = MEDIA[media.type] ? media.type : "auto";
    if (t === "image" || t === "video") return media.src ? { type: t, src: media.src, alt: media.alt || "", caption: media.caption || "" } : { type: "none" };
    if (t === "scene") return hasScene() ? { type: "scene", caption: media.caption || "" } : { type: "none" };
    if (t === "none") return { type: "none" };
    if (role === "closing") return hasScene() ? { type: "scene" } : { type: "none" };
    var first = firstContentSec();
    if (first && first.type === "3d") return { type: "scene" };
    if (first && first.type === "video") {
      var v = videos()[first.videoIndex];
      if (v && (v.filename || v.src)) return { type: "video", src: v.filename || v.src, alt: v.title || "" };
    }
    var p = pictures()[0];
    if (p) return { type: "image", src: p.src, alt: p.alt };
    return hasScene() ? { type: "scene" } : { type: "none" };
  }

  /* ───────────────────────── accent ───────────────────────── */
  function accent() {
    if (design && normHex(design.accent)) return normHex(design.accent);
    var b = brand();
    return b && normHex(b.accent) ? normHex(b.accent) : null;
  }
  function styleName() { var b = brand(); return b ? b.kitId || b.name : null; }
  function calmOn() { var b = brand(); return !!(b && b.typography === "calm"); }
  function setAccent(h, label) {
    var v = h ? normHex(h) : null;
    if (h && !v) return false;
    design = design || { v: 1 };
    design.accent = v;
    changed(label === undefined ? (v ? "Accent colour" : "Accent: follow style") : label);
    return true;
  }
  // most useful accent from a palette: colourful, readable on white
  function pickAccent(pal) {
    var best = null, bs = -1;
    (pal || []).forEach(function (p) {
      var h = normHex(p.hex);
      if (!h) return;
      var s = sat(h), l = lum(h);
      if (l > 0.6 || l < 0.02) return;
      var score = s * 3 + Math.min(contrast(h, "#ffffff"), 4.5) / 9 + Math.min(p.count || 0, 800) / 1600;
      if (score > bs) { bs = score; best = h; }
    });
    if (!best) return null;
    // darken until it reads on white (links, pull-quote rule)
    var c = rgb(best), k = 0;
    while (contrast(hex(c), "#ffffff") < 4.5 && k++ < 20) c = c.map(function (v) { return v * 0.9; });
    return hex(c);
  }
  function titlePictureSrc() {
    var sec = titleSec();
    var m = resolveMedia(sec && sec.tc ? sec.tc.media : null, "title");
    if (m.type === "image") return m.src;
    var p = pictures()[0];
    return p ? p.src : null;
  }
  function accentFromTitlePicture() {
    var src = titlePictureSrc();
    if (!src) return Promise.reject(new Error("This article has no title picture yet."));
    if (!(IAS.brand && IAS.brand.extractColors)) return Promise.reject(new Error("Colour reader not loaded."));
    return IAS.brand.extractColors(src, 6).then(function (pal) {
      var a = pickAccent(pal);
      if (!a) throw new Error("No clear colour in the picture.");
      return { accent: a, palette: pal };
    });
  }

  /* ───────────────────────── title card ───────────────────────── */
  function projectName() { try { return (IAS.project && IAS.project.name) || ""; } catch (e) { return ""; } }
  function ensureTitleSec() {
    var a = secs();
    if (titleSec()) return a[0];
    var name = projectName();
    var sec = {
      type: "article", iasTitleCard: true,
      title: name && !/^untitled/i.test(name) ? name : "Your headline in a few words",
      // no "By [Your name] · [Date]" line: an empty byline lets P1's guessByline() show its hint, and a
      // bracketed one kept "Make the title yours" from ever being done
      content: "<p><em>One sentence that tells the reader what this story is about.</em></p>",
      bgColor: "#ffffff", minHeight: 100,
    };
    a.unshift(sec);
    return sec;
  }
  // move an opening figure of the first text section into the card (no duplicate picture)
  function adoptOpening() {
    var a = secs();
    for (var i = 1; i < Math.min(a.length, 4); i++) {
      var s = a[i];
      if (!s || s.type !== "article") { if (s && s.type === "3d") return null; continue; }
      if (s.layout) continue; // stats / quote cards before the first text
      var lf = leadingFigure(s);
      if (!lf) return null;
      var rest = String(s.content || "").slice(lf.cut);
      if (!plain(rest) && !/<img/i.test(rest) && !s.title) a.splice(i, 1); // the section was only the picture
      else s.content = rest;
      return { type: "image", src: lf.src, alt: lf.alt, caption: lf.caption };
    }
    return null;
  }
  function setTitleCard(mode, opts) {
    opts = opts || {};
    if (mode === "off") {
      var t = titleSec();
      if (!t || !t.tc) return false;
      t.tc.mode = "off";
      changed(opts.history === false ? null : "Title card off");
      return true;
    }
    if (!MODES[mode]) mode = "overlay";
    var sec = ensureTitleSec();
    var prev = sec.tc || {};
    var media = opts.media || prev.media;
    if (!media) media = adoptOpening() || { type: "auto" };
    sec.tc = { mode: mode, media: clone(media) };
    changed(opts.history === false ? null : "Title card: " + (mode === "below" ? "headline below picture" : "text over picture"));
    return true;
  }
  function setTitleMedia(media, opts) {
    var sec = titleSec();
    if (!sec) return false;
    if (!media || !MEDIA[media.type]) return false;
    sec.tc = sec.tc || { mode: "overlay" };
    sec.tc.media = clone(media);
    changed((opts && opts.history === false) ? null : "Title card picture");
    return true;
  }

  /* ───────────────────────── closing ───────────────────────── */
  var TAIL_RE = /source|method|credit|about this|how we|notes?\b|correction|acknowledg|further reading|data:/i;
  function closingInsertAt() {
    var a = secs(), at = a.length;
    while (at > 1 && a[at - 1] && a[at - 1].type === "article" && !a[at - 1].iasTitleCard && TAIL_RE.test((a[at - 1].title || "") + " " + plain(a[at - 1].content).slice(0, 60))) at--;
    return at;
  }
  // last section of the article that opens with a picture (second half only)
  function adoptClosingPicture() {
    var a = secs();
    for (var i = a.length - 1; i >= Math.max(1, Math.floor(a.length / 2)); i--) {
      var s = a[i];
      if (!s || s.iasClosing || s.iasTitleCard) continue;
      var lf = leadingFigure(s);
      if (lf) {
        var rest = String(s.content || "").slice(lf.cut);
        // keep the section's text; the picture moves to the end of the story
        if (!plain(rest) && !/<img/i.test(rest) && !s.title) a.splice(i, 1);
        else s.content = rest;
        return { type: "image", src: lf.src, alt: lf.alt, caption: lf.caption };
      }
    }
    return null;
  }
  function addClosing(opts) {
    opts = opts || {};
    var a = secs();
    var i = closingIndex();
    var sec = i >= 0 ? a[i] : null;
    var media = opts.media || (sec && sec.closingMedia) || adoptClosingPicture() || (hasScene() ? { type: "scene" } : { type: "none" });
    if (!sec) {
      sec = {
        type: "article", iasClosing: true, title: "Closing picture",
        content: "<p>" + esc(opts.kicker || "[Last line: one short sentence the reader takes with them.]") + "</p>",
        bgColor: opts.background || "#ffffff", minHeight: 100,
      };
      a.splice(closingInsertAt(), 0, sec);
    } else if (opts.kicker) sec.content = "<p>" + esc(opts.kicker) + "</p>";
    sec.closingMedia = clone(media);
    changed(opts.history === false ? null : "Closing picture");
    return a.indexOf(sec);
  }
  function removeClosing(opts) {
    var i = closingIndex();
    if (i < 0) return false;
    secs().splice(i, 1);
    changed(opts && opts.history === false ? null : "Closing removed");
    return true;
  }
  function addPullQuote(opts) {
    opts = opts || {};
    var a = secs();
    var ci = closingIndex();
    var at = ci >= 0 ? ci : a.length;
    a.splice(at, 0, {
      type: "article", layout: "quote", title: "", content: "",
      data: { quote: opts.quote || "A short, strong sentence from someone in the story.", attribution: opts.attribution || "[Name]", role: opts.role || "[Who they are]" },
      bgColor: opts.background || "#ffffff", minHeight: 70,
      anim: { preset: "pull-quote", intensity: "normal" },
    });
    changed(opts.history === false ? null : "Pull quote");
    return at;
  }

  // Template default: card over the opening picture/scene, one accent, quiet colours, closing.
  function muteColor(h) {
    var c = normHex(h);
    if (!c) return h;
    var v = rgb(c), g = (v[0] + v[1] + v[2]) / 3;
    if (lum(c) < 0.22) return h; // dark bands (night, investigation) keep their mood
    return hex(v.map(function (x) { return g + (x - g) * 0.25; }));
  }
  function autoDesign(opts) {
    opts = opts || {};
    var sec = titleSec();
    if (sec && !sec.tc) {
      var media = adoptOpening() || resolveMedia({ type: "auto" }, "title");
      sec.tc = { mode: media.type === "none" ? "below" : "overlay", media: media.type === "none" ? { type: "none" } : media };
    }
    var b = brand();
    if (!design || !design.accent) { design = design || { v: 1 }; design.accent = (b && normHex(b.accent)) || "#b03a2e"; }
    if (opts.mute !== false) {
      secs().forEach(function (s) { if (s && s.bgColor && !s.iasTitleCard) s.bgColor = muteColor(s.bgColor); });
    }
    if (closingIndex() < 0 && opts.closing !== false) addClosing({ history: false });
    changed(null);
  }

  /* ───────────────────────── export markup ───────────────────────── */
  function mediaTag(m, eager) {
    var src = esc(safeUrl(m.src));
    if (!src) return "";
    if (m.type === "video") return '<video data-anim="none" src="' + src + '" muted playsinline autoplay loop preload="metadata" aria-hidden="true"></video>';
    return '<img data-anim="none" src="' + src + '" alt="' + esc(m.alt || "") + '"' + (eager ? ' fetchpriority="high"' : ' loading="lazy"') + ">";
  }
  // the templates' own drawings explain the story: show them whole, never cropped to the screen.
  // (A journalist's own picture has another address, so it fills the space as before.)
  var DRAWN_RE = /templates\/[\w-]+\/2d\/[\w-]+-drawn\.webp$|templates\/civic-[\w-]+\/img\/[\w-]+\.\w+$/;
  function drawnCls(m) { return m.type === "image" && DRAWN_RE.test(String(m.src || "")) ? " ias-pic-whole" : ""; }
  function renderTitleCard(sec, index) {
    var p = parts(sec);
    var mode = sec.tc.mode === "below" ? "below" : "overlay";
    var m = resolveMedia(sec.tc.media, "title");
    if ((m.type === "image" || m.type === "video") && !safeUrl(m.src)) m = { type: "none" };
    var cls = "article-section ias-tc ias-tc-" + mode + " ias-tc-m-" + m.type + (mode === "below" ? drawnCls(m) : "");
    var hold = m.type === "scene" ? ' data-ias-scene-hold="start"' : "";
    var bg = m.type === "scene" ? "transparent" : mode === "overlay" && m.type !== "none" ? "#111111" : "var(--ias-brand-bg,#ffffff)";
    var media = m.type === "image" || m.type === "video" ? '<div class="ias-tc-media">' + mediaTag(m, true) + "</div>" : m.type === "scene" ? '<div class="ias-tc-media ias-tc-window" aria-hidden="true"></div>' : "";
    var text =
      '<div class="article-content ias-tc-text"><div class="ias-tc-inner">' +
      (p.kicker ? '<p class="ias-tc-kicker" data-anim="none">' + esc(p.kicker) + "</p>" : "") +
      '<h1 class="ias-tc-headline" data-ias-role="headline" data-anim="none">' + esc(p.title) + "</h1>" +
      (p.dek ? '<p class="ias-tc-dek" data-ias-role="dek" data-anim="none">' + esc(p.dek) + "</p>" : "") +
      (p.byline ? '<p class="ias-tc-byline" data-ias-role="byline" data-anim="none">' + esc(p.byline) + "</p>" : "") +
      p.extra.map(function (x) { return '<p class="ias-tc-byline" data-anim="none">' + esc(x) + "</p>"; }).join("") +
      (m.caption ? '<p class="ias-tc-credit" data-anim="none">' + esc(m.caption) + "</p>" : "") +
      "</div></div>";
    return (
      "\n    <!-- Article Section " + (index + 1) + " (title card) -->\n" +
      '    <section class="' + cls + '" data-ias-role="title-card" data-ias-tc-mode="' + mode + '" data-ias-tc-media="' + m.type + '"' + hold + ' style="min-height: 100vh; background: ' + bg + ';">' +
      media + text + "</section>\n"
    );
  }
  function renderClosing(sec, index) {
    var m = resolveMedia(sec.closingMedia, "closing");
    if ((m.type === "image" || m.type === "video") && !safeUrl(m.src)) m = { type: "none" };
    var hold = m.type === "scene" ? ' data-ias-scene-hold="end"' : "";
    var bg = /^#[0-9a-f]{3,8}$/i.test(sec.bgColor || "") ? sec.bgColor : "#ffffff";
    var media = m.type === "image" || m.type === "video" ? '<figure class="ias-closing-media">' + mediaTag(m, false) + "</figure>" : m.type === "scene" ? '<div class="ias-closing-media ias-closing-window" aria-hidden="true"></div>' : "";
    var kick = String(sec.content || "").trim() || "<p></p>";
    return (
      "\n    <!-- Article Section " + (index + 1) + " (closing) -->\n" +
      '    <section class="article-section ias-closing ias-closing-m-' + m.type + drawnCls(m) + '" data-ias-role="closing" data-ias-closing-media="' + m.type + '"' + hold + ' style="min-height: 100vh; background: ' + bg + ';">' +
      media + '<div class="article-content ias-closing-text"><span class="ias-closing-rule" aria-hidden="true"></span><div class="ias-closing-kicker" data-ias-role="kicker">' + kick + "</div>" +
      (m.caption ? '<p class="ias-closing-credit">' + esc(m.caption) + "</p>" : "") + "</div></section>\n"
    );
  }

  var SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  var HEAD = "var(--ias-brand-font-head,Georgia,'Times New Roman',serif)";
  var BODY = "var(--ias-brand-font-body,Georgia,'Times New Roman',serif)";
  // the plain text column of a section (not the cards / intro of a sticky split)
  var COL = ".article-section:not(.ias-split)>.article-content:not(.ias-step-card):not(.ias-split-intro)";
  function css(o) {
    o = o || {};
    var out = [];
    var acc = o.accent;
    if (o.titleCard) {
      var S = ".article-section.ias-tc";
      out.push(
        S + "{display:block;position:relative;padding:0;min-height:100vh;min-height:100svh;overflow:hidden;align-items:initial;justify-content:initial}",
        S + " .ias-tc-media{position:absolute;inset:0;margin:0}",
        S + " .ias-tc-media img," + S + " .ias-tc-media video{display:block;width:100%;height:100%;object-fit:cover;margin:0;border-radius:0;max-width:none}",
        S + " .ias-tc-media .ias-media," + ".article-section.ias-closing .ias-closing-media .ias-media{position:absolute;inset:0;margin:0}",
        S + " .article-content.ias-tc-text{max-width:none;width:100%;text-align:left}",
        S + " .ias-tc-inner{max-width:1040px;margin:0 auto}",
        S + " .article-content .ias-tc-kicker{font:700 13px/1.3 " + SANS + ";letter-spacing:.16em;text-transform:uppercase;margin:0 0 14px;display:flex;align-items:center;gap:10px}",
        S + " .ias-tc-kicker::before{content:'';width:28px;height:3px;background:var(--ias-accent,#b03a2e);flex:none}",
        S + " .article-content .ias-tc-headline{font-family:" + HEAD + ";font-weight:700;font-size:clamp(2.2rem,1.1rem + 4.4vw,4.75rem);line-height:1.03;letter-spacing:-.018em;margin:0 0 .32em;max-width:17ch;text-wrap:balance}",
        S + " .article-content .ias-tc-dek{font-family:" + BODY + ";font-style:normal;font-size:clamp(1.08rem,.98rem + .55vw,1.45rem);line-height:1.42;margin:0 0 18px;max-width:36em}",
        S + " .article-content .ias-tc-byline{font:600 13px/1.5 " + SANS + ";letter-spacing:.04em;margin:0 0 2px}",
        S + " .article-content .ias-tc-credit{font:400 12px/1.4 " + SANS + ";margin:14px 0 0;opacity:.75}",
        /* text over the picture: dark gradient at the bottom */
        S + ".ias-tc-overlay:not(.ias-tc-m-none) .ias-tc-media::after," + S + ".ias-tc-overlay.ias-tc-m-scene .ias-tc-window{content:'';position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.86) 0%,rgba(0,0,0,.55) 34%,rgba(0,0,0,.08) 62%,rgba(0,0,0,0) 75%)}",
        S + ".ias-tc-overlay:not(.ias-tc-m-none) .ias-tc-text{position:absolute;left:0;right:0;bottom:0;padding:0 max(20px,5vw) calc(56px + env(safe-area-inset-bottom))}",
        S + ".ias-tc-overlay:not(.ias-tc-m-none) .article-content p," + S + ".ias-tc-overlay:not(.ias-tc-m-none) .article-content h1{color:#fff;text-shadow:0 1px 12px rgba(0,0,0,.35)}",
        S + ".ias-tc-overlay:not(.ias-tc-m-none) .article-content .ias-tc-dek{color:rgba(255,255,255,.92)}",
        /* headline below the picture */
        S + ".ias-tc-below{display:flex;flex-direction:column}",
        S + ".ias-tc-below .ias-tc-media{position:relative;inset:auto;height:62vh;height:62svh;flex:none}",
        S + ".ias-tc-below .ias-tc-text{flex:1;padding:clamp(24px,4vh,48px) max(20px,5vw) 48px;background:var(--ias-brand-bg,#fff)}",
        S + ".ias-tc-below .ias-tc-inner{max-width:68ch}",
        S + ".ias-tc-below .article-content h1," + S + ".ias-tc-m-none .article-content h1{color:var(--ias-brand-text,#151515)}",
        S + ".ias-tc-below .article-content p," + S + ".ias-tc-m-none .article-content p{color:var(--ias-brand-text,#2b2b2b)}",
        S + ".ias-tc-below .article-content .ias-tc-byline," + S + ".ias-tc-m-none .article-content .ias-tc-byline{color:#5f5f5f}",
        /* a template drawing: whole picture on its own paper colour */
        S + ".ias-tc-below.ias-pic-whole{min-height:0!important}",
        S + ".ias-tc-below.ias-pic-whole .ias-tc-media{height:auto;min-height:0;background:#f1e8d8}",
        S + ".ias-tc-below.ias-pic-whole .ias-tc-media img{height:auto;aspect-ratio:16/9;max-height:66vh;max-height:66svh;object-fit:contain}",
        "@media (min-width:1000px){" + S + ".ias-tc-below.ias-pic-whole .ias-tc-media img{-webkit-mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);width:auto;max-width:100%;margin:0 auto}}",
        /* no picture: a quiet typographic card */
        S + ".ias-tc-m-none{display:flex;align-items:center;min-height:0!important}", /* beats the section's inline 100vh */ /* J1-7: no screen-high blank gap under a headline without a picture */
        S + ".ias-tc-m-none .ias-tc-text{padding:80px max(20px,5vw)}",
        /* live 3D scene behind the card */
        S + ".ias-tc-m-scene{background:transparent!important}",
        S + ".ias-tc-below.ias-tc-m-scene .ias-tc-window{background:transparent}",
        /* phones */
        /* phones (portrait and landscape): small print stays at 14 px; hierarchy comes from weight, caps and colour */
        "@media (max-width:600px),(max-height:500px) and (orientation:landscape){" + S + " .article-content .ias-tc-kicker," + S + " .article-content .ias-tc-byline," + S + " .article-content .ias-tc-credit{font-size:14px}}",
        "@media (max-width:600px){" + S + ".ias-tc-overlay:not(.ias-tc-m-none) .ias-tc-text{padding-bottom:calc(72px + env(safe-area-inset-bottom))}" + S + ".ias-tc-below .ias-tc-media{height:54svh}" + S + " .article-content .ias-tc-headline{max-width:none}}",
        "@media (max-height:500px) and (orientation:landscape){" + S + " .article-content .ias-tc-headline{font-size:clamp(1.6rem,9vh,2.6rem);max-width:24ch}" +
          S + " .article-content .ias-tc-dek{font-size:1rem;margin-bottom:10px;max-width:46em}" + S + ".ias-tc-overlay:not(.ias-tc-m-none) .ias-tc-text{padding:0 max(56px,6vw) calc(64px + env(safe-area-inset-bottom))}" +
          S + ".ias-tc-below{display:grid;grid-template-columns:1.1fr 1fr}" + S + ".ias-tc-below .ias-tc-media{height:auto;min-height:100svh}" + S + ".ias-tc-below .ias-tc-text{display:flex;align-items:center}}"
      );
    }
    if (o.closing) {
      var C = ".article-section.ias-closing";
      out.push(
        C + "{display:flex;flex-direction:column;padding:0;min-height:100vh;min-height:100svh;align-items:stretch;justify-content:flex-start}",
        C + " .ias-closing-media{margin:0;height:78vh;height:78svh;flex:none;position:relative}",
        C + " .ias-closing-media img," + C + " .ias-closing-media video{display:block;width:100%;height:100%;object-fit:cover;margin:0;border-radius:0;max-width:none}",
        C + ".ias-pic-whole{min-height:0!important}",
        C + ".ias-pic-whole .ias-closing-media{height:auto;background:#f1e8d8}",
        C + ".ias-pic-whole .ias-closing-media img{height:auto;aspect-ratio:16/9;max-height:78vh;max-height:78svh;object-fit:contain}",
        "@media (min-width:1000px){" + C + ".ias-pic-whole .ias-closing-media img{-webkit-mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);width:auto;max-width:100%;margin:0 auto}}",
        C + ".ias-closing-m-scene{background:transparent!important}",
        C + ".ias-closing-m-scene .ias-closing-text{background:var(--ias-brand-bg,#fff)}",
        C + " .article-content.ias-closing-text{flex:1;max-width:none;width:100%;padding:44px 20px calc(64px + env(safe-area-inset-bottom));text-align:center;display:flex;flex-direction:column;align-items:center;justify-content:center}",
        C + " .ias-closing-rule{display:block;width:40px;height:3px;background:var(--ias-accent,#b03a2e);margin:0 auto 22px}",
        C + " .ias-closing-kicker{max-width:30ch;margin:0 auto}",
        C + " .article-content .ias-closing-kicker p{font-family:" + HEAD + ";font-size:clamp(1.4rem,1rem + 1.6vw,2.2rem);line-height:1.3;font-style:italic;margin:0;color:inherit}",
        C + " .article-content .ias-closing-credit{font:400 12px/1.4 " + SANS + ";margin:18px 0 0;opacity:.7}",
        C + ".ias-closing-m-none{justify-content:center}",
        "@media (max-width:600px),(max-height:500px) and (orientation:landscape){" + C + " .article-content .ias-closing-credit{font-size:14px}}",
        "@media (max-height:500px) and (orientation:landscape){" + C + " .ias-closing-media{height:72svh}}"
      );
    }
    if (o.measure) {
      /* Text width (Story look): characters per line on laptops / desktops. Wider than the
         800 px column = the text block breaks out of it, centred; phones: full width minus margins. */
      out.push(
        // in em, not ch: "0" is much wider in some sans fonts (66ch of Libre Franklin ≈ 100 letters);
        // .53em = 1ch of the Calm serif, so N here ≈ N characters in any font
        ":root{--ias-measure:calc(" + o.measure + " * .53em)}",
        "html body " + COL + ">:is(p,ul,ol,h2,h3,h4,blockquote,figure:not([class*=ias-])):not(.ias-pic):not([style*=\"width\"]){--ias-tw:min(var(--ias-measure),max(100%,calc(var(--ias-vw,100vw) - 40px)));" +
          "width:var(--ias-tw);max-width:none;margin-left:calc(50% - var(--ias-tw) / 2);margin-right:0;box-sizing:border-box}"
      );
    } else if (o.calm) out.push(":root{--ias-measure:66ch}");
    if (o.pictures) {
      /* Picture sizes (NYT / WSJ style): .ias-pic = a picture paragraph / figure / hotspot picture.
         data-ias-size: "text" (text column) | "wide" (default: up to 1200 px) | "full" (edge to edge).
         Never wider than the picture itself (--ias-nat, set by the runtime / the hotspot data).
         No size + an inline width (older template bleeds) = that width is kept. */
      var P = "html body " + COL + ">.ias-pic", NAT = "var(--ias-nat,100000px)";
      var WIDE = "min(1200px,max(100%,calc(var(--ias-vw,100vw) - 48px))," + NAT + ")";
      var TEXT = "min(100%,var(--ias-measure,100%)," + NAT + ")";
      var FULL = "min(var(--ias-vw,100vw)," + NAT + ")";
      var box = function (w, imp) { imp = imp ? "!important" : ""; return "{--ias-pw:" + w + ";width:var(--ias-pw)" + imp + ";max-width:none" + imp + ";margin-left:calc(50% - var(--ias-pw) / 2)" + imp + ";margin-right:0" + imp + ";box-sizing:border-box}"; };
      out.push(
        P + ":not([data-ias-size]):not([style*=\"width\"])" + box(WIDE),
        P + "[data-ias-size=wide]" + box(WIDE, 1),
        P + "[data-ias-size=text]" + box(TEXT, 1),
        P + "[data-ias-size=full]" + box(FULL, 1),
        P + ">img," + P + ">a>img{display:block;width:100%;max-width:100%;height:auto;margin-left:0;margin-right:0}",
        P + "[data-ias-size=full]>img{border-radius:0}",
        // hotspot pictures (div): body-text size, so "Text width" (in ch) matches the text column
        "html body " + COL + ">div.ias-pic{font-size:" + (o.calm ? "clamp(18px,1rem + .3vw,20px)" : "1.2em") + "}",
        P + ">figcaption{max-width:min(100%,var(--ias-measure,66ch))}"
      );
    }
    if (acc) {
      out.push(
        ":root{--ias-accent:" + acc + ";--ias-brand-accent:" + acc + "}",
        ".article-content a{color:var(--ias-accent)}",
        ".ias-dark .article-content a,.ias-on-dark .article-content a{color:inherit;text-decoration-color:var(--ias-accent)}",
        ".scroll-progress,#scroll-progress{background:var(--ias-accent)!important}",
        ".article-section mark,.article-section [data-highlight]{--ias-brand-highlight:color-mix(in srgb,var(--ias-accent) 26%,transparent)}",
        /* pull quote: big type, one accent rule */
        ".ias-pq{padding-top:28px;border-top:3px solid var(--ias-accent);max-width:min(900px,100%)}",
        ".ias-pq::before{color:var(--ias-accent)}",
        ".ias-pq blockquote{font-size:clamp(1.6rem,1.1rem + 2.6vw,3rem);line-height:1.22}",
        ".ias-pq-attr{color:#6b6b6b}"
      );
    }
    return out.join("\n");
  }

  // keeps the live 3D scene visible behind a scene title card / closing
  var RUNTIME =
    "(function(){var H=[].slice.call(document.querySelectorAll('[data-ias-scene-hold]'));if(!H.length)return;" +
    "function A(){var e=document.querySelector('[unified-scroll-animator]');return e&&e.components&&e.components['unified-scroll-animator'];}" +
    "function chk(){var host=document.getElementById('main-3d-scene');if(!host)return;var vh=innerHeight,on=null;" +
    "H.forEach(function(h){var r=h.getBoundingClientRect();if(r.top<vh&&r.bottom>0)on=h;});if(!on)return;" +
    "var sp=[].slice.call(document.querySelectorAll('.scene-spacer'));" +
    "if(sp.some(function(s){var r=s.getBoundingClientRect();return r.top<vh&&r.bottom>0;}))return;" +
    "var a=A();if(a&&sp.length){var t=on.getAttribute('data-ias-scene-hold')==='start'?sp[0]:sp[sp.length-1];var id=t.dataset.sectionId;" +
    "if(a.currentSection!==id){try{a.loadAnimation(id);if(on.getAttribute('data-ias-scene-hold')==='end'&&a.totalFrames)a.jumpToFrame(a.totalFrames-1);}catch(e){}}}" +
    "host.classList.add('active');}" +
    "function q(){var d=0;function go(){if(!d){d=1;chk();}}requestAnimationFrame(go);setTimeout(go,80);}addEventListener('scroll',q,{passive:true});addEventListener('resize',q);addEventListener('load',q);" +
    "[50,400,1200,2500].forEach(function(t){setTimeout(chk,t);});})();";

  function transform(html) {
    html = String(html);
    if (html.indexOf('id="ias-design-css"') >= 0) return html;
    if (!/class="(article-section|scene-spacer|video-spacer)/.test(html)) return html;
    var acc = accent();
    var hasTc = html.indexOf('data-ias-role="title-card"') >= 0;
    var hasCl = html.indexOf('data-ias-role="closing"') >= 0;
    var accentOn = !!((design && normHex(design.accent)) || calmOn());
    html = markPictures(html);
    var hasPic = html.indexOf("ias-pic") >= 0;
    var c = css({ titleCard: hasTc, closing: hasCl, accent: accentOn ? acc : null, measure: textWidth(), calm: calmOn(), pictures: hasPic });
    var tag = "--ias-accent:" + (acc || "#b03a2e");
    var head = '<style id="ias-design-css">\n:root{' + tag + "}\n" + c + "\n</style>\n";
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, head + "</head>") : head + html;
    html = html.replace(/<body([^>]*)>/i, function (m, attrs) {
      if (/data-ias-article/.test(attrs)) return m;
      if (/\bstyle="/i.test(attrs)) return "<body" + attrs.replace(/\bstyle="/i, 'style="' + tag + ";") + ' data-ias-article="1">';
      return "<body" + attrs + ' data-ias-article="1" style="' + tag + '">';
    });
    if (/data-ias-scene-hold=/.test(html)) {
      var i = html.lastIndexOf("</body>");
      var s = '<script id="ias-design-runtime">' + RUNTIME + "<\/script>\n";
      html = i >= 0 ? html.slice(0, i) + s + html.slice(i) : html + s;
    }
    if (hasPic || textWidth()) {
      var j = html.lastIndexOf("</body>");
      var s2 = '<script id="ias-pic-runtime">' + PIC_RUNTIME + "<\/script>\n";
      html = j >= 0 ? html.slice(0, j) + s2 + html.slice(j) : html + s2;
    }
    return html;
  }

  /* Text width + picture sizes ---------------------------------------------------------- */
  var TEXT_WIDTHS = { narrow: 58, standard: 66, wide: 74 };
  // characters per line (CSS ch) chosen in Story look, else null (= the style's own column)
  function textWidth() {
    var n = design && +design.textWidth;
    return n >= 45 && n <= 100 ? Math.round(n) : null;
  }
  function setTextWidth(v, label) {
    if (typeof v === "string" && TEXT_WIDTHS[v]) v = TEXT_WIDTHS[v];
    var n = v == null || v === "" ? null : Math.round(+v);
    if (n != null && !(n >= 45 && n <= 100)) return false;
    design = design || { v: 1 };
    if (n == null) delete design.textWidth; else design.textWidth = n;
    changed(label === undefined ? "Text width" : label);
    return true;
  }
  // Exported page: exact viewport width without the scrollbar (--ias-vw) and each picture's own
  // width (--ias-nat) so a picture is never shown bigger than it is.
  var PIC_RUNTIME =
    "(function(){var R=document.documentElement;function vw(){R.style.setProperty('--ias-vw',R.clientWidth+'px');}vw();addEventListener('resize',vw);" +
    "function nat(im){var p=im.closest&&im.closest('.ias-pic');if(!p||p.hasAttribute('data-ias-nat')||!(im.naturalWidth>0))return;p.style.setProperty('--ias-nat',im.naturalWidth+'px');}" +
    "[].forEach.call(document.querySelectorAll('.ias-pic img'),function(im){if(im.complete)nat(im);im.addEventListener('load',function(){nat(im);});});})();";
  // Picture paragraphs (<p> holding only a picture, as Quill and the templates write them) and
  // figures with a picture inside text sections get class "ias-pic" (sized by css()).
  function markPictures(html) {
    var addCls = function (attrs) {
      if (/\bclass="/i.test(attrs)) return attrs.replace(/\bclass="([^"]*)"/i, function (m, c) { return /\bias-pic\b/.test(c) ? m : 'class="' + c + ' ias-pic"'; });
      return attrs + ' class="ias-pic"';
    };
    return String(html).replace(/(<div class="article-content(?![\w-])[^"]*"[^>]*>)([\s\S]*?)(?=<\/section>)/g, function (m, open, body) {
      // elements with a class of their own (layouts, 2D blocks, title card…) are left alone
      body = body.replace(/<p(\s[^>]*)?>(\s*(?:<a\b[^>]*>\s*)?<img\b[^>]*>\s*(?:<\/a>\s*)?(?:<br\s*\/?>\s*)?)<\/p>/gi, function (pm, attrs, inner) {
        attrs = attrs || "";
        if (/\bclass="/i.test(attrs)) return pm;
        return "<p" + addCls(attrs) + ">" + inner + "</p>";
      });
      body = body.replace(/<figure(\s[^>]*)?>(\s*<img\b)/gi, function (fm, attrs, rest) {
        attrs = attrs || "";
        if (/\bclass="/i.test(attrs)) return fm;
        return "<figure" + addCls(attrs) + ">" + rest;
      });
      return open + body;
    });
  }

  /* ───────────────────────── hooks ───────────────────────── */
  function wrapRender() {
    var A = window.IAS_ANIMATE;
    if (!A || typeof A.renderArticleSection !== "function") return false;
    if (A.renderArticleSection.__iasDesign) return true;
    var orig = A.renderArticleSection;
    var w = function (section, index) {
      try {
        if (section && section.type === "article") {
          if (index === 0 && tcOn(section)) return renderTitleCard(section, index);
          if (section.iasClosing) return renderClosing(section, index);
        }
      } catch (e) { console.warn("[IAS.articleDesign] render failed", e); }
      var r = orig.apply(this, arguments);
      if (typeof r === "string" && section && section.layout === "quote") r = r.replace(/<figure class="ias-pq"/g, '<figure class="ias-pq" data-ias-role="pull-quote"');
      return r;
    };
    w.__iasDesign = true;
    A.renderArticleSection = w;
    return true;
  }
  function wrapFinalize() {
    var U = IAS.uploads;
    if (!U || typeof U.finalize !== "function") return false;
    if (U.finalize.__iasDesign) return true;
    var orig = U.finalize;
    var w = function (html) {
      try { html = transform(html); } catch (e) { console.warn("[IAS.articleDesign] transform failed", e); }
      return orig.apply(this, [html].concat([].slice.call(arguments, 1)));
    };
    // keep the flags of the wrappers underneath (ias-brand / ias-trust check their own)
    Object.keys(orig).forEach(function (k) { w[k] = orig[k]; });
    w.__iasDesign = true;
    U.finalize = w;
    return true;
  }
  function isFullProject(d) {
    return !!d && typeof d === "object" && "entities" in d && "articleStructure" in d && "cameraRecordings" in d;
  }
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasDesign) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { if (d && typeof d === "object") d.articleDesign = design ? clone(design) : null; } catch (e) {}
      return d;
    };
    proto.restoreScene = function (data) {
      var r = res.apply(this, arguments);
      try {
        if (data && Object.prototype.hasOwnProperty.call(data, "articleDesign")) design = data.articleDesign && typeof data.articleDesign === "object" ? clone(data.articleDesign) : null;
        else if (isFullProject(data)) design = null; // an older project file: no accent of its own
        setTimeout(renderUI, 0);
      } catch (e) { console.warn("[IAS.articleDesign] restore failed", e); }
      return r;
    };
    proto.__iasDesign = true;
    return true;
  }

  function get() {
    var t = titleSec();
    var on = tcOn(t);
    var m = on ? resolveMedia(t.tc.media, "title") : null;
    return {
      titleCard: { enabled: on, mode: on ? t.tc.mode : "off", hasMedia: !!(m && m.type !== "none"), media: m ? m.type : null, exists: !!t },
      accent: accent(),
      accentSource: design && normHex(design.accent) ? "article" : accent() ? "style" : null,
      style: styleName(),
      calm: calmOn(),
      closing: { present: closingIndex() >= 0, media: closingIndex() >= 0 ? resolveMedia(secs()[closingIndex()].closingMedia, "closing").type : null },
      pullQuotes: secs().filter(function (s) { return s && s.layout === "quote"; }).length,
      textWidth: textWidth(),
    };
  }

  /* ───────────────────────── panel (inside Publish › Brand) ───────────────────────── */
  var UI_CSS = [
    "#ias-design-ui{margin:0 0 16px;padding:0 0 14px;border-bottom:1px solid var(--rule,#d9d1c3)}",
    "#ias-design-ui h4{font:600 12px/1.3 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#6b6358);margin:0 0 8px}",
    "#ias-design-ui .idg-row{display:flex;flex-direction:column;align-items:stretch;gap:4px;margin:8px 0}",
    "#ias-design-ui .idg-row>label{font-size:12px;font-weight:600;color:var(--text-2,#3d3830)}",
    "#ias-design-ui select{width:100%;margin:0}",
    "#ias-design-ui .idg-seg{display:flex;flex-wrap:wrap;gap:4px}",
    "#ias-design-ui .idg-seg button,#ias-design-ui .idg-btns button{width:auto;margin:0;padding:6px 10px;font-size:12px}",
    "#ias-design-ui .idg-seg button,#ias-design-ui .idg-btns button.idg-light{background:var(--surface,#fbf8f2);color:var(--text,#1b1a17);border:1px solid var(--rule,#d9d1c3);border-radius:6px;font-weight:500}",
    "#ias-design-ui .idg-seg button[aria-pressed=true]{background:var(--text,#1b1a17);color:var(--surface,#fbf8f2);border-color:var(--text,#1b1a17)}",
    "#ias-design-ui .idg-seg button:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
    "#ias-design-ui .idg-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}",
    "#ias-design-ui input[type=color]{width:44px;height:30px;padding:0;border:1px solid var(--rule,#d9d1c3);border-radius:6px;background:none}",
    "#ias-design-ui .idg-acc{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    "#ias-design-ui .idg-pal{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}",
    "#ias-design-ui .idg-pal button{width:26px!important;height:26px;min-width:0;margin:0!important;padding:0!important;border-radius:50%!important;border:2px solid #fff!important;box-shadow:0 0 0 1px rgba(0,0,0,.2);cursor:pointer}",
    "#ias-design-ui .idg-hint{font-size:11px;color:var(--text-muted,#6b6358);margin:4px 0 0;line-height:1.45}",
    "#ias-design-ui .idg-sub{margin-top:12px}",
  ].join("\n");
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.indexOf("on") === 0 && typeof attrs[k] === "function") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function shortName(src) { return String(src || "").split(/[\/?#]/).filter(Boolean).slice(-1)[0] || "picture"; }
  function mediaKey(m) { m = m || { type: "auto" }; return m.type === "image" || m.type === "video" ? m.type + ":" + m.src : m.type; }
  function mediaSelect(id, cur, role, onPick) {
    var s = el("select", { id: id });
    var opts = [["auto", role === "closing" ? "Automatic (3D scene or nothing)" : "Automatic (opening picture or 3D scene)"]];
    if (hasScene()) opts.push(["scene", "Live 3D scene"]);
    var seen = {};
    pictures().forEach(function (p) { var k = "image:" + p.src; if (seen[k]) return; seen[k] = 1; opts.push([k, "Picture: " + (p.alt ? p.alt.slice(0, 40) : shortName(p.src))]); });
    videos().forEach(function (v) { var src = v.filename || v.src; if (src) opts.push(["video:" + src, "Video: " + (v.title || shortName(src)) + " (muted)"]); });
    var ck = mediaKey(cur);
    if (cur && (cur.type === "image" || cur.type === "video") && !opts.some(function (o) { return o[0] === ck; })) opts.push([ck, (cur.type === "video" ? "Video: " : "Picture: ") + (cur.alt ? cur.alt.slice(0, 40) : shortName(cur.src))]);
    opts.push(["none", "No picture"]);
    opts.push(["upload", "Upload a picture…"]);
    opts.forEach(function (o) { s.appendChild(el("option", { value: o[0], text: o[1] })); });
    s.value = ck;
    if (s.value !== ck) s.value = "auto";
    s.addEventListener("change", function () {
      var v = s.value;
      if (v === "upload") { s.value = ck; return uploadPicture(function (m) { onPick(m); }); }
      if (v.indexOf("image:") === 0 || v.indexOf("video:") === 0) {
        var type = v.slice(0, 5), src = v.slice(6);
        var p = pictures().filter(function (x) { return x.src === src; })[0];
        var keep = cur && cur.src === src ? cur : null;
        onPick({ type: type, src: src, alt: (keep && keep.alt) || (p && p.alt) || "", caption: (keep && keep.caption) || "" });
      } else onPick({ type: v });
    });
    return s;
  }
  function uploadPicture(done) {
    var f = el("input", { type: "file", accept: "image/*" });
    f.style.display = "none";
    document.body.appendChild(f);
    f.addEventListener("change", function () {
      var file = f.files && f.files[0];
      f.remove();
      if (!file) return;
      var alt = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
      var viaData = function () {
        if (file.size > 1.5 * 1024 * 1024) { toast("That picture is over 1.5 MB. Use a smaller file, or open the studio on your office computer, where big pictures work.", "warning"); return; }
        var r = new FileReader();
        r.onload = function () { done({ type: "image", src: r.result, alt: alt }); };
        r.readAsDataURL(file);
      };
      if (location.protocol === "file:" || typeof IAS.upload !== "function") return viaData();
      IAS.upload(file, { label: "Title picture" }).then(function (res) {
        if (res && res.uploaded) done({ type: "image", src: res.url, alt: alt });
        else { try { if (res && /^blob:/.test(res.url)) URL.revokeObjectURL(res.url); } catch (e) {} viaData(); }
      }, viaData);
    });
    f.click();
  }

  function buildUI(panel) {
    var box = el("div", { id: "ias-design-ui", class: "ib-sec" });
    var st = get();
    // Simplify 2026-12 (a4): one collapsed section per setting, the current value in its summary line.
    // IAS.lookSec (Publish › Look, was ias-brand.js) remembers which sections are open.
    var sec = IAS.lookSec || function (key, name, value, kids) {
      var d = el("details", { class: "ias-look-sec", "data-look": key }, [el("summary", {}, [el("span", { class: "ias-look-name", text: name }), el("span", { class: "ias-look-val", text: value })])]);
      d.body = el("div", { class: "ias-look-body" }, kids);
      d.appendChild(d.body);
      return d;
    };

    // title card: the style is chosen on the Title step (one editor); the picture SOURCE list here has
    // more than the Title step offers (automatic, live 3D scene, a video, a picture already in the article)
    var t = titleSec();
    var TC = { off: "Classic", overlay: "Text over picture", below: "Headline below the picture" };
    var tcKids = [
      el("p", { class: "idg-hint idg-lead" }, [
        t ? "Style, headline, summary and byline are set on the Title step. " : "This article has no title card yet. ",
        el("button", { type: "button", class: "idg-link", text: "Change on the Title step", onclick: function () {
          try {
            if (IAS.nav && IAS.nav.go) IAS.nav.go("title");
            if (IAS.firstArticle && IAS.firstArticle.openTitle) IAS.firstArticle.openTitle();
          } catch (e) {}
        } }),
      ]),
    ];
    if (st.titleCard.enabled) {
      tcKids.push(el("div", { class: "idg-row" }, [el("label", { for: "idg-tc-media", text: "What is behind the headline" }), mediaSelect("idg-tc-media", t.tc.media, "title", function (m) { setTitleMedia(m); })]));
      tcKids.push(el("p", { class: "idg-hint", text: "Here you can also show the live 3D scene, a video, or a picture that is already in the article." }));
    }
    box.appendChild(sec("titlecard", "Title card", t ? TC[st.titleCard.mode] || "Classic" : "none yet", tcKids));

    // text width (characters per line on laptops / desktops)
    var tw = st.textWidth || (st.calm ? TEXT_WIDTHS.standard : null);
    var twName = null;
    var twSeg = el("div", { class: "idg-seg", role: "group", "aria-label": "Text width" });
    [["narrow", "Narrow"], ["standard", "Standard"], ["wide", "Wide"]].forEach(function (o) {
      var n = TEXT_WIDTHS[o[0]];
      if (tw === n) twName = o[1];
      twSeg.appendChild(el("button", { type: "button", "aria-pressed": tw === n ? "true" : "false", text: o[1], title: "About " + n + " characters a line on a laptop or desktop",
        onclick: function () { setTextWidth(o[0] === "standard" && st.calm ? null : n, "Text width: " + o[1]); } }));
    });
    var twVal = el("span", { class: "idg-hint", id: "idg-tw-val", text: tw ? tw + " characters" : "the style's own (800 px)" });
    var twRange = el("input", { type: "range", id: "idg-tw", min: "55", max: "90", step: "1", value: String(tw || 80), "aria-label": "Text width in characters a line", style: "width:100%;margin:4px 0 0" });
    twRange.addEventListener("input", function () { twVal.textContent = twRange.value + " characters"; });
    twRange.addEventListener("change", function () { setTextWidth(+twRange.value, "Text width " + twRange.value); });
    box.appendChild(sec("textwidth", "Text width", twName || (tw ? tw + " characters" : "the style's own"), [
      el("div", { class: "idg-row" }, [twSeg, twRange, twVal]),
      el("p", { class: "idg-hint", text: "How long a line of text is on laptops and desktops (phones always use the full width). Standard ≈ 66 characters; above ~80 lines get tiring to read. Pictures have their own size: Text width, Wide or Full width." }),
    ]));

    // accent (shown in Look › Colours, see renderInto)
    var acc = st.accent || "#b03a2e";
    var col = el("input", { type: "color", id: "idg-accent", value: acc, "aria-label": "Accent colour" });
    var timer = null;
    col.addEventListener("input", function () { design = design || { v: 1 }; design.accent = normHex(col.value); clearTimeout(timer); timer = setTimeout(function () { changed("Accent colour"); }, 350); });
    var pal = el("div", { class: "idg-pal", "aria-label": "Colours from the title picture" });
    var accRow = el("div", { class: "idg-acc" }, [
      col,
      el("button", { type: "button", text: "Pick from my title picture", onclick: function () {
        accentFromTitlePicture().then(function (r) {
          setAccent(r.accent, "Accent from title picture");
          pal = document.querySelector("#ias-design-acc .idg-pal");
          if (!pal) return;
          pal.innerHTML = "";
          r.palette.forEach(function (c) {
            var b = el("button", { type: "button", title: c.hex, "aria-label": "Use " + c.hex });
            b.style.background = c.hex;
            b.addEventListener("click", function () { setAccent(c.hex); });
            pal.appendChild(b);
          });
          toast("Accent colour taken from the title picture.", "success");
        }).catch(function (e) { toast("Couldn't pick a colour: " + e.message, "warning"); });
      } }),
      st.accentSource === "article" ? el("button", { type: "button", class: "ias-btn-ghost", text: "Use the style's", onclick: function () { setAccent(null); } }) : null,
    ]);
    box._accent = el("div", { id: "ias-design-acc", class: "idg-sub" }, [el("div", { class: "idg-row" }, [el("label", { for: "idg-accent", text: "Accent colour" }), accRow]), pal,
      el("p", { class: "idg-hint", text: "One colour for links, chart highlights, the pull-quote rule and the progress bar. Everything else stays quiet." })]);
    box._accentOwn = st.accentSource === "article";

    // ending (closing picture)
    var ci = closingIndex();
    var clKids = [];
    if (ci >= 0) {
      clKids.push(el("div", { class: "idg-row" }, [el("label", { for: "idg-cl-media", text: "Closing picture" }), mediaSelect("idg-cl-media", secs()[ci].closingMedia, "closing", function (m) { addClosing({ media: m }); })]));
      clKids.push(el("div", { class: "idg-btns" }, [el("button", { type: "button", class: "ias-btn-ghost", text: "Remove closing", onclick: function () { removeClosing(); } })]));
      clKids.push(el("p", { class: "idg-hint", text: "The last line is the text of the “Closing picture” section in Write." }));
    } else {
      clKids.push(el("div", { class: "idg-btns" }, [el("button", { type: "button", text: "Add closing picture", onclick: function () { addClosing(); } })]));
      clKids.push(el("p", { class: "idg-hint", text: "A full-screen picture with one last line, at the end of the article." }));
    }
    box.appendChild(sec("ending", "Ending", ci >= 0 ? "closing picture" : "none", clKids));

    // pull quotes
    var n = st.pullQuotes;
    box.appendChild(sec("pullquotes", "Pull quotes", n ? n + " in this article" : "none yet", [
      el("div", { class: "idg-btns" }, [
        el("button", { type: "button", text: "Add pull quote", onclick: function () { addPullQuote(); toast("Pull quote added before the end — edit its words in Write.", "success"); } }),
      ]),
      el("p", { class: "idg-hint", text: "Use one every few screens: a short sentence someone said, in big type." }),
    ]));
    return box;
  }
  function renderInto(panel) {
    if (!panel) return;
    if (!$("ias-design-ui-css")) { var s = document.createElement("style"); s.id = "ias-design-ui-css"; s.textContent = UI_CSS; document.head.appendChild(s); }
    var old = $("ias-design-ui");
    var oldAcc = $("ias-design-acc");
    var act = document.activeElement;
    var focusId = act && ((old && old.contains(act)) || (oldAcc && oldAcc.contains(act))) ? act.id : null;
    var box = buildUI(panel);
    if (old) old.parentNode.replaceChild(box, old);
    else {
      var after = panel.querySelector(".ib-looks") || panel.querySelector("h3");
      if (after && after.nextSibling) panel.insertBefore(box, after.nextSibling); else panel.appendChild(box);
    }
    // the accent colour lives in Look › Colours (one place for colours)
    var slot = panel.querySelector(".ib-accent-slot");
    if (slot) {
      slot.innerHTML = "";
      slot.appendChild(box._accent);
      var cv = panel.querySelector(".ib-col-val");
      if (cv) cv.textContent = (cv.getAttribute("data-base") || cv.textContent) + (box._accentOwn ? ", own accent colour" : "");
    } else box.appendChild(box._accent);
    if (focusId && $(focusId)) $(focusId).focus();
  }
  function renderUI() {
    var p = IAS.brand && IAS.brand._panelId ? $(IAS.brand._panelId) : null;
    if (p) renderInto(p);
  }

  IAS.articleDesign = {
    get: get,
    accent: accent,
    setAccent: setAccent,
    accentFromTitlePicture: accentFromTitlePicture,
    pickAccent: pickAccent,
    setTitleCard: setTitleCard,
    setTitleMedia: setTitleMedia,
    addClosing: addClosing,
    removeClosing: removeClosing,
    addPullQuote: addPullQuote,
    setTextWidth: setTextWidth,
    textWidths: TEXT_WIDTHS,
    autoDesign: autoDesign,
    pictures: pictures,
    resolveMedia: resolveMedia,
    css: css,
    transform: transform,
    renderTitleCard: renderTitleCard,
    renderClosing: renderClosing,
    _renderInto: renderInto,
    _data: function () { return design ? clone(design) : null; },
  };

  patchSceneManager();
  function boot() {
    var n = 0;
    (function again() {
      var ok = patchSceneManager() & wrapFinalize() & wrapRender();
      if (ok) { renderUI(); return; }
      if (++n < 60) setTimeout(again, 250);
    })();
    window.addEventListener("ias:change", function (e) { if (!(e.detail && e.detail.source === "article-design")) { clearTimeout(boot._t); boot._t = setTimeout(renderUI, 300); } });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-layout-check.js ===== */
try {
/* Interactive Article Studio - smart layout checks (editor only, plain JS).
 *
 * IAS.layoutCheck
 *   .quick()            synchronous checks (contrast vs worst-case scene, section
 *                       contrast, long captions) -> issues[]
 *   .run(opts)          Promise<issues[]>: quick checks + scene sampling behind
 *                       transparent cards + the exported page measured in offscreen
 *                       iframes at 390x844, 844x390 and 1280x800 (safe areas,
 *                       overflow, font sizes, tap targets, collisions, caption over
 *                       the subject, heading wrap)
 *   .fix(issue|id)      apply an issue's auto-fix (one undo step each)
 *   .fixAllSafe()       every fix that doesn't rewrite content
 *   .show(issue|id)     jump the editor stage + reader preview to it
 *   .issues             last results;  .thresholds  numbers used
 *
 * Issue: { id, check, severity: "error"|"warning"|"info", title, detail,
 *          where: { label, rec?, slide?, frame?, section? }, fix?: { label, safe, kind, ... } }
 * Fixes that change export CSS go through IAS.brand.setLayoutFixes (saved in the
 * project as data.layoutFixes); caption/slide fixes edit the slide data.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.layoutCheck) return;

  var T = {
    contrast: 4.5, contrastLarge: 3, longCaptionWords: 60, headingMaxLines: 3, minFontPx: 14, tapPx: 44,
    viewports: [
      { id: "phone", label: "Phone portrait 390×844", w: 390, h: 844, inset: { t: 47, b: 34, l: 0, r: 0 } },
      { id: "phone-land", label: "Phone landscape 844×390", w: 844, h: 390, inset: { t: 0, b: 21, l: 47, r: 47 } },
      { id: "desktop", label: "Desktop 1280×800", w: 1280, h: 800, inset: { t: 0, b: 0, l: 0, r: 0 } },
    ],
    baseFov: 80,
  };

  var B = function () { return IAS.brand; };
  var issues = [];
  // Extensions (e.g. ias-design-check.js): IAS.layoutCheck.register({ id, quick?() -> issues[],
  //   measure?(win, doc, vp, ctx) -> data (stored as m.ext[id]), checks?(measures[], ctx) -> issues[],
  //   fix?(issue) -> bool, show?(issue) -> bool }). Issues use the same format; fix.kind "ext"
  //   with fix.ext = id is routed back to the extension's fix().
  var exts = [];
  function extCall(x, name, args) {
    try { return typeof x[name] === "function" ? x[name].apply(x, args || []) : null; }
    catch (e) { console.warn("[IAS.layoutCheck] extension " + x.id + "." + name + " failed", e); return null; }
  }
  function extById(id) { for (var i = 0; i < exts.length; i++) if (exts[i].id === id) return exts[i]; return null; }
  function extCtx() { return { sections: sections, sectionForOrdinal: sectionForOrdinal, subject: subjectPoint, thresholds: T, plain: plain, words: words }; }
  var lastRunAt = 0;
  var running = null;

  /* ───────────────────────── data access ───────────────────────── */
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return (e && e.components && e.components["scroll-animator"]) || null;
  }
  function recordings() {
    var e = document.querySelector("[camera-movement-recorder]");
    var r = e && e.components && e.components["camera-movement-recorder"];
    return (r && r.allRecordings) || [];
  }
  function sections() {
    try {
      // eslint-disable-next-line no-undef
      return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : [];
    } catch (e) { return []; }
  }
  function plain(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(html || "");
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  function words(t) { var m = String(t || "").match(/\S+/g); return m ? m.length : 0; }
  function normDock(d) { return { center: 1, left: 1, right: 1, bottom: 1 }[d] ? d : ""; }
  function globalDock() {
    var s = scroller();
    return normDock((document.getElementById("overlay-dock-select") || {}).value) || (s && normDock(s.overlayDock)) || "center";
  }

  // every slide the export shows, with where it lives
  function slides() {
    var s = scroller();
    try { if (s && s.currentRecordingIndex >= 0) s.autoSaveCurrentSlides(); } catch (e) {}
    var out = [];
    var sceneN = 0;
    sections().forEach(function (sec, secIdx) {
      if (!sec || sec.type !== "3d") return;
      var sceneId = "scene-" + sceneN++;
      var rec = Number(sec.recordingIndex);
      var live = s && s.recordingTextSlides && s.recordingTextSlides[rec];
      var list = sec.hasTextSlides && Array.isArray(live) ? live : null;
      var fromLive = !!list;
      if (!list) list = sec.textSlides || [];
      list.forEach(function (sl, i) {
        if (!sl || !(sl.frameNumber > 0 && sl.durationFrames > 0)) return;
        out.push({
          rec: rec, secIdx: secIdx, sceneId: sceneId, slide: i, live: fromLive,
          html: String(sl.text || ""), text: plain(sl.text), frame: +sl.frameNumber, dur: +sl.durationFrames,
          dock: normDock(sl.dock) || "", raw: sl,
        });
      });
    });
    return out;
  }
  function recName(rec) { var r = recordings()[rec]; return (r && r.name) || "path " + (rec + 1); }
  // J1-6: section numbers as in the section list, Check and the toasts (the pinned title card is not counted)
  function secNo(i) { var a = sections(); return i + 1 - (a[0] && a[0].iasTitleCard ? 1 : 0); }
  function slideWhere(sl) {
    return { label: "Section " + secNo(sl.secIdx) + " · " + recName(sl.rec) + " · camera stop " + (sl.slide + 1) + " · frame " + sl.frame, rec: sl.rec, slide: sl.slide, frame: sl.frame, section: sl.secIdx };
  }
  function effDock(dock, vw) {
    var d = normDock(dock) || globalDock();
    if (d !== "center" && vw < 600) d = "bottom";
    return d;
  }

  /* ───────────────────────── colour ───────────────────────── */
  function C() { return B() || null; }
  function worstCaptionRatio(cap) {
    var b = C();
    var black = b.over(cap.bg, cap.opacity, "#000000"), white = b.over(cap.bg, cap.opacity, "#ffffff");
    return Math.min(b.contrast(cap.text, b.rgbToHex(black)), b.contrast(cap.text, b.rgbToHex(white)));
  }

  // Text colours a section really gets in the export. Layout sections from
  // ias-animate.js (quote, chapter, stats…) bring their own CSS: on a dark
  // background they add .ias-dark and light text (!important), which the
  // plain sectionInk() default (dark text) does not know about. Render the
  // export markup into a detached shadow root with the export's default ink
  // as the base and the layout CSS on top, then read the computed colours.
  var inkMemo = new Map();
  // the markup can hold embedded pictures (data: URLs): key the memo by length + two 32-bit hashes
  function inkHash(str) {
    var h1 = 0x811c9dc5, h2 = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = (h2 * 31 + c) | 0;
    }
    return str.length + ":" + (h1 >>> 0).toString(36) + ":" + (h2 >>> 0).toString(36);
  }
  function renderedInk(sec, idx, ink, b) {
    var A = window.IAS_ANIMATE;
    if (!A || typeof A.renderArticleSection !== "function" || sec.type !== "article" || !document.body || !document.body.attachShadow) return ink;
    var html = null;
    try { html = A.renderArticleSection(sec, idx); } catch (e) { html = null; }
    if (!html) return ink; // the export's own markup: default ink applies
    // Same markup + same base ink + same layout CSS → same colours: reuse them. This runs on every
    // status refresh (IAS.check.summary, every change and every 2.5 s) and each render costs a style pass.
    var memoKey = ink.text + "|" + ink.heading + "|" + ink.link + "|" + (A.css || "").length + "|" + inkHash(html);
    if (inkMemo.has(memoKey)) return inkMemo.get(memoKey);
    var host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-30000px;top:0;width:800px;visibility:hidden;pointer-events:none;contain:strict;height:10px;overflow:hidden";
    try {
      var root = host.attachShadow({ mode: "open" });
      root.innerHTML =
        "<style>.article-content{color:" + ink.text + "}.article-content h1,.article-content h2,.article-content h3{color:" + ink.heading + "}.article-content a{color:" + ink.link + "}</style>" +
        "<style>" + (A.css || "") + "</style>" + html;
      document.body.appendChild(host);
      var sect = root.querySelector(".article-section") || root;
      // selectors in priority order (a selector list would return the
      // first element in document order, e.g. the .article-content wrapper)
      var col = function (sel) {
        var el = null;
        sel.split(/\s*,\s*/).some(function (q) { return (el = sect.querySelector(q)); });
        if (!el) return null;
        var c = b.hexToRgb(getComputedStyle(el).color);
        return c ? b.rgbToHex(c) : null;
      };
      var out = {
        text: col(".article-content p:not([class*=kicker]), .article-content li, blockquote, .ias-pq, .ias-stat, .ias-step-card, .article-content") || ink.text,
        heading: col(".article-content h2, .article-content h1, .article-content h3, h2") || ink.heading,
        link: col(".article-content a, a") || ink.link,
      };
      if (inkMemo.size > 300) inkMemo.clear();
      inkMemo.set(memoKey, out);
      return out;
    } catch (e) {
      return ink;
    } finally {
      if (host.parentNode) host.parentNode.removeChild(host);
    }
  }

  /* ───────────────────────── quick checks ───────────────────────── */
  var seq = 0;
  function issue(o) { o.id = o.id || o.check + "-" + ++seq; return o; }

  function quick() {
    var out = [];
    var b = C();
    if (!b) return out;
    var sl = slides();
    var cap = b.caption();
    // a) caption contrast — worst case over a pure black or white scene
    if (sl.length) {
      var worst = worstCaptionRatio(cap);
      var solid = cap.opacity >= 0.999;
      if (worst < T.contrast) {
        out.push(issue({
          id: "cap-contrast", check: "contrast", severity: solid || worst < T.contrastLarge ? "error" : "warning",
          title: solid ? "Caption text is hard to read on its card (" + worst.toFixed(1) + ":1)" : "Captions may be unreadable over bright or dark parts of the scene",
          detail: "Text " + cap.text + " on card " + cap.bg + " at " + Math.round(cap.opacity * 100) + "% opacity: worst case " + worst.toFixed(1) + ":1 (needs " + T.contrast + ":1)." +
            (solid ? "" : " “Check layout” samples the scene behind each card."),
          where: { label: "All camera stops (Camera › Camera stops › Caption style)" },
          fix: { label: solid ? "Switch text colour / darken card" : "Raise card opacity & fix text colour", safe: true, kind: "captionContrast" },
          worst: worst,
        }));
      }
      // inline colours inside a caption
      sl.forEach(function (s) {
        var re = /color:\s*(#[0-9a-f]{3,6}|rgba?\([^)]*\))/gi, m, seen = {};
        var effBg = b.rgbToHex(b.over(cap.bg, cap.opacity, "#808080"));
        while ((m = re.exec(s.html))) {
          var pre = s.html.slice(Math.max(0, m.index - 12), m.index);
          if (/background-$/i.test(pre) || seen[m[1]]) continue;
          seen[m[1]] = 1;
          var r = b.contrast(m[1], effBg);
          if (r < T.contrast) out.push(issue({
            check: "contrast", severity: "warning", title: "Coloured text in a caption is hard to read (" + r.toFixed(1) + ":1)",
            detail: "Text coloured " + m[1] + " on the caption card. Remove the colour in the camera stop editor (Clean formatting) or pick a darker/lighter one.",
            where: slideWhere(s), fix: { label: "Remove text colour", safe: true, kind: "stripColor", color: m[1] }, sl: s,
          }));
        }
      });
    }
    // a) section text vs background
    sections().forEach(function (sec, i) {
      // Hotspot sections show only an image with markers (no text on the
      // background), so there is nothing to read against it.
      if (!sec || !(sec.type === "article" || sec.type === "audio")) return;
      if (sec.type === "article" && !sec.layout && !plain(sec.title || "").trim() && !plain(sec.content || "").trim()) return;
      var bg = b.hexToRgb(sec.bgColor) ? b.rgbToHex(b.hexToRgb(sec.bgColor)) : null;
      if (!bg) return;
      var ink = renderedInk(sec, i, b.sectionInk(bg), b);
      var rt = b.contrast(ink.text, bg), rh = b.contrast(ink.heading, bg), rl = b.contrast(ink.link, bg);
      var bad = [];
      if (rt < T.contrast) bad.push("body text " + rt.toFixed(1) + ":1");
      if (rh < T.contrastLarge) bad.push("heading " + rh.toFixed(1) + ":1");
      if (sec.type === "article" && /<a\s/i.test(sec.content || "") && rl < T.contrast) bad.push("links " + rl.toFixed(1) + ":1");
      if (!bad.length) return;
      out.push(issue({
        check: "contrast", severity: rt < T.contrastLarge ? "error" : "warning",
        title: "Text is hard to read on " + (sec.iasTitleCard ? "the title card" : "section " + secNo(i)) + "’s background",
        detail: "Background " + bg + ": " + bad.join(", ") + " (needs " + T.contrast + ":1 for text, " + T.contrastLarge + ":1 for headings)." + (b.get() ? "" : " A brand kit picks readable text colours automatically."),
        where: { label: (sec.iasTitleCard ? "Title card" : "Section " + secNo(i)) + (sec.title ? " · " + plain(sec.title).slice(0, 40) : sec.name ? " · " + sec.name : ""), section: i },
        fix: { label: b.get() ? "Use brand background" : "Use a light background", safe: false, kind: "sectionBg", section: i },
      }));
    });
    // d) long captions
    sl.forEach(function (s) {
      var n = words(s.text);
      if (n > T.longCaptionWords) out.push(issue({
        check: "long", severity: n > T.longCaptionWords * 1.6 ? "warning" : "info",
        title: "Long caption (" + n + " words)",
        detail: "Captions over ~" + T.longCaptionWords + " words cover much of a phone screen and scroll by before they are read. Split it into two camera stops or trim it.",
        where: slideWhere(s), fix: { label: "Split into two camera stops…", safe: false, kind: "split" }, sl: s,
      }));
    });
    exts.forEach(function (x) {
      var r = extCall(x, "quick", [extCtx()]);
      if (Array.isArray(r)) r.forEach(function (o) { if (o) out.push(issue(o)); });
    });
    return out;
  }

  /* ───────────────────────── scene: subject + sampling ───────────────────────── */
  function sceneEl() { return document.querySelector("a-scene"); }
  function subjectPoint() {
    var THREE = window.THREE, sc = sceneEl();
    if (!THREE || !sc) return null;
    var box = new THREE.Box3(), tmp = new THREE.Box3(), v = new THREE.Vector3(), any = false;
    sc.querySelectorAll("[gltf-model],[gaussian-splatting],[data-ias-primitive],[data-ias-image]").forEach(function (el) {
      var o = el.object3D;
      if (!o || o.visible === false) return;
      try {
        tmp.setFromObject(o);
        if (!tmp.isEmpty() && isFinite(tmp.min.x) && isFinite(tmp.max.x)) { box.union(tmp); any = true; }
        else { o.getWorldPosition(v); box.expandByPoint(v); any = true; }
      } catch (e) {}
    });
    if (!any || box.isEmpty()) return null;
    return box.getCenter(new THREE.Vector3());
  }
  function poseCamera(rec, frameIdx, aspect) {
    var THREE = window.THREE;
    var r = recordings()[rec];
    var st = r && r.step_1;
    if (!THREE || !st || !st.position || !st.position.length) return null;
    var f = Math.max(0, Math.min(st.position.length - 1, Math.round(frameIdx)));
    var p = st.position[f], ro = st.rotation[f];
    if (!p || !ro) return null;
    var fov = T.baseFov;
    if (aspect < 1) fov = Math.min(120, (Math.atan(Math.tan((T.baseFov * Math.PI) / 360) / aspect) * 360) / Math.PI);
    var cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 5000);
    cam.position.set(p[0], p[1], p[2]);
    cam.quaternion.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(ro[0]), THREE.MathUtils.degToRad(ro[1]), THREE.MathUtils.degToRad(ro[2]), "YXZ"));
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    return cam;
  }
  function midFrame(s) { return Math.max(0, s.frame - 1 + Math.floor(s.dur / 2)); }
  // subject position in px for a viewport, or null when off screen / behind
  function projectSubject(pt, s, vp) {
    if (!pt) return null;
    var cam = poseCamera(s.rec, midFrame(s), vp.w / vp.h);
    if (!cam) return null;
    var v = pt.clone().project(cam);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
    return { x: ((v.x + 1) / 2) * vp.w, y: ((1 - v.y) / 2) * vp.h };
  }
  function srgb(v) {
    v /= 255;
    v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, v * 255));
  }
  // render the path's frame into a small offscreen target and read the pixels
  // under rect (fractions of the viewport); never touches the visible canvas
  function sampleScene(s, rectFrac, aspect) {
    var THREE = window.THREE, sc = sceneEl();
    var renderer = sc && sc.renderer;
    if (!THREE || !renderer || !sc.object3D) return null;
    var W = 192, H = Math.max(24, Math.round(W / aspect));
    var cam = poseCamera(s.rec, midFrame(s), aspect);
    if (!cam) return null;
    var rt = new THREE.WebGLRenderTarget(W, H);
    var prev = renderer.getRenderTarget();
    var xr = renderer.xr && renderer.xr.enabled;
    var buf = new Uint8Array(W * H * 4);
    try {
      if (renderer.xr) renderer.xr.enabled = false;
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(sc.object3D, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    } catch (e) {
      return null;
    } finally {
      renderer.setRenderTarget(prev);
      if (renderer.xr) renderer.xr.enabled = xr;
      rt.dispose();
    }
    var x0 = Math.max(0, Math.floor(rectFrac.x * W)), x1 = Math.min(W, Math.ceil((rectFrac.x + rectFrac.w) * W));
    var y0 = Math.max(0, Math.floor(rectFrac.y * H)), y1 = Math.min(H, Math.ceil((rectFrac.y + rectFrac.h) * H));
    var px = [];
    for (var y = y0; y < y1; y++) {
      var row = H - 1 - y; // readPixels origin is bottom-left
      for (var x = x0; x < x1; x++) {
        var i = (row * W + x) * 4;
        px.push({ r: srgb(buf[i]), g: srgb(buf[i + 1]), b: srgb(buf[i + 2]) });
      }
    }
    return px;
  }

  /* ───────────────────────── offscreen export measurement ───────────────────────── */
  function baseHref() { try { return new URL(".", location.href).href; } catch (e) { return "./"; } }
  var STUB =
    "<script>window.__IAS_PREVIEW=1;window.__IAS_LAYOUT_CHECK=1;(function(){" +
    "var n=function(){};window.AFRAME={registerComponent:n,registerSystem:n,registerShader:n,registerPrimitive:n,registerGeometry:n,components:{},systems:{},utils:{},THREE:{}};" +
    "try{var P=HTMLMediaElement.prototype;P.play=function(){try{this.muted=true;this.pause();}catch(e){}return Promise.resolve();};}catch(e){}" +
    "var AC=window.AudioContext||window.webkitAudioContext;if(AC){var F=function(){var c=new AC();try{c.suspend();}catch(e){}c.resume=function(){return Promise.resolve();};return c;};window.AudioContext=F;window.webkitAudioContext=F;}" +
    "if(window.speechSynthesis){window.speechSynthesis.speak=function(){};}" +
    "})();<\/script>";
  function prepareHTML(html) {
    html = String(html)
      .replace(/<script\b[^>]*\bsrc\s*=[^>]*>\s*<\/script>/gi, "") // no A-Frame / splat viewers: layout only
      .replace(/\sautoplay(?:=("[^"]*"|'[^']*'))?/gi, "")
      .replace(/<(video|audio)\b/gi, '<$1 preload="none"');
    var inject = '\n<base href="' + baseHref().replace(/"/g, "&quot;") + '">\n' + STUB + "\n";
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, function (m) { return m + inject; }) : inject + html;
  }
  function loadFrame(html, vp) {
    return new Promise(function (resolve) {
      var f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts allow-same-origin");
      f.setAttribute("aria-hidden", "true");
      f.setAttribute("allow", "autoplay 'none'");
      f.tabIndex = -1;
      f.style.cssText = "position:fixed;left:-30000px;top:0;width:" + vp.w + "px;height:" + vp.h + "px;border:0;opacity:0;pointer-events:none;";
      var done = false;
      var finish = function () { if (done) return; done = true; resolve(f); };
      f.addEventListener("load", function () {
        var d = f.contentDocument;
        var fonts = d && d.fonts && d.fonts.ready ? d.fonts.ready : Promise.resolve();
        Promise.race([fonts, new Promise(function (r) { setTimeout(r, 2500); })]).then(function () { setTimeout(finish, 150); });
      });
      setTimeout(finish, 8000);
      document.body.appendChild(f);
      f.srcdoc = html;
    });
  }
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
  }
  function visible(el, win) {
    if (!el) return false;
    var cs = win.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || el.hidden) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function overlap(a, b, tol) {
    tol = tol || 0;
    var w = Math.min(a.r, b.r) - Math.max(a.x, b.x), h = Math.min(a.b, b.b) - Math.max(a.y, b.y);
    return w > tol && h > tol ? w * h : 0;
  }
  function measure(frame, vp, sl) {
    var win = frame.contentWindow, doc = frame.contentDocument;
    var res = { vp: vp, controls: [], captions: [], headings: [], smallText: [], hscroll: false };
    if (!doc || !doc.body) return res;
    res.hscroll = doc.documentElement.scrollWidth > vp.w + 1;
    // fixed reader chrome
    [[".scroll-progress", "progress bar", false], [".ias-rs-btn", "reader “Aa” button", true], [".ias-listen-btn", "Listen button", true], [".ias-brand-logo", "logo", false]].forEach(function (q) {
      doc.querySelectorAll(q[0]).forEach(function (el) {
        if (!visible(el, win)) return;
        res.controls.push({ name: q[1], sel: q[0], tap: q[2], rect: rectOf(el) });
      });
    });
    // captions, one at a time, in their real dock
    sl.forEach(function (s, i) {
      var d = doc.createElement("div");
      var dock = effDock(s.dock, vp.w);
      d.className = "text-overlay visible" + (dock !== "center" ? " dock-" + dock : "");
      d.setAttribute("data-section", s.sceneId);
      d.style.opacity = "1";
      d.innerHTML = IAS.sanitizeHTML ? IAS.sanitizeHTML(s.html) : s.html; // the measuring frame runs scripts
      doc.body.appendChild(d);
      var rc = rectOf(d);
      var cut = d.scrollHeight > d.clientHeight + 2;
      var minFs = Infinity;
      var walker = doc.createTreeWalker(d, NodeFilter.SHOW_TEXT, null);
      var n;
      while ((n = walker.nextNode())) {
        if (!n.nodeValue.trim() || !n.parentElement) continue;
        minFs = Math.min(minFs, parseFloat(win.getComputedStyle(n.parentElement).fontSize) || 99);
      }
      res.captions.push({ i: i, dock: dock, rect: rc, cut: cut, minFont: minFs });
      d.remove();
    });
    // headings (wrap count) + small body text
    doc.querySelectorAll(".article-section .article-content h1, .article-section .article-content h2").forEach(function (h, k) {
      if (!h.textContent.trim()) return;
      var cs = win.getComputedStyle(h);
      var lh = parseFloat(cs.lineHeight);
      if (!isFinite(lh)) lh = parseFloat(cs.fontSize) * 1.2;
      var sec = h.closest(".article-section");
      var all = Array.prototype.slice.call(doc.querySelectorAll(".article-section"));
      res.headings.push({ text: h.textContent.trim().slice(0, 60), lines: Math.round(h.getBoundingClientRect().height / lh), overflow: h.scrollWidth > h.clientWidth + 1, sectionOrdinal: all.indexOf(sec), k: k });
    });
    doc.querySelectorAll(".article-content p, .article-content li, .ias-brand-footer").forEach(function (p) {
      if (!p.textContent.trim() || !visible(p, win)) return;
      var fs = parseFloat(win.getComputedStyle(p).fontSize);
      if (fs < T.minFontPx) res.smallText.push({ text: p.textContent.trim().slice(0, 40), fs: fs });
    });
    res.ext = {};
    exts.forEach(function (x) { if (typeof x.measure === "function") res.ext[x.id] = extCall(x, "measure", [win, doc, vp, extCtx()]); });
    return res;
  }
  // map the n-th exported .article-section back to articleStructure
  function sectionForOrdinal(ord) {
    var k = -1, secs = sections();
    for (var i = 0; i < secs.length; i++) {
      var t = secs[i] && secs[i].type;
      if (t === "article" || t === "audio" || (t === "hotspot")) { k++; if (k === ord) return i; }
    }
    return -1;
  }

  function deepChecks(sl, frames) {
    var out = [];
    var b = C();
    var cap = b.caption();
    var pt = subjectPoint();
    var reported = {};
    function once(key, o) {
      if (reported[key]) { var r0 = reported[key]; r0.count = (r0.count || 1) + 1; if (r0.group) r0.title = r0.group.replace("#", r0.count); return; }
      reported[key] = o; o.id = key; o._deep = true; out.push(issue(o));
    }
    frames.forEach(function (m) {
      var vp = m.vp;
      var inset = vp.inset;
      var safe = { x: inset.l, y: inset.t, r: vp.w - inset.r, b: vp.h - inset.b };
      var isPhone = vp.id !== "desktop";
      if (m.hscroll) once("hscroll-" + vp.id, { check: "safe", severity: "warning", title: "The page scrolls sideways on " + vp.label, detail: "Something is wider than the screen (wide image, table or long word).", where: { label: vp.label } });
      // controls: safe area + tap size
      m.controls.forEach(function (c) {
        var rc = c.rect;
        if (isPhone && c.sel !== ".scroll-progress" && (rc.x < safe.x - 0.5 || rc.y < safe.y - 0.5 || rc.r > safe.r + 0.5 || rc.b > safe.b + 0.5)) {
          once("safe-" + c.sel + vp.id, { check: "safe", severity: "warning", title: "The " + c.name + " sits outside the safe area on " + vp.label, detail: "Rounded corners, the notch or the home indicator can cover it (safe insets T" + inset.t + " B" + inset.b + " L" + inset.l + " R" + inset.r + ").", where: { label: vp.label }, fix: { label: "Keep reader controls inside the safe area", safe: true, kind: "css", key: "safeArea" } });
        }
        if (c.tap && (rc.w < T.tapPx - 0.5 || rc.h < T.tapPx - 0.5)) {
          once("tap-" + c.sel, { check: "safe", severity: "warning", title: "The " + c.name + " is a small tap target (" + Math.round(rc.w) + "×" + Math.round(rc.h) + " px)", detail: "Tap targets should be at least " + T.tapPx + "×" + T.tapPx + " px.", where: { label: vp.label }, fix: { label: "Make reader buttons ≥ 44 px", safe: true, kind: "css", key: "tapTargets" } });
        }
      });
      // controls vs each other (logo)
      var logo = m.controls.filter(function (c) { return c.sel === ".ias-brand-logo"; })[0];
      if (logo) m.controls.forEach(function (c) {
        if (c === logo || !overlap(logo.rect, c.rect, 1)) return;
        once("logo-" + c.sel, { check: "collision", severity: "warning", title: "The logo overlaps the " + c.name + " on " + vp.label, detail: "Fixed elements in the reader are on top of each other.", where: { label: vp.label }, fix: { label: "Move the logo to a free corner", safe: true, kind: "logoCorner" } });
      });
      // captions
      m.captions.forEach(function (c) {
        var s = sl[c.i];
        var rc = c.rect;
        if (c.cut) once("cut-" + vp.id, { check: "safe", severity: "error", title: "Caption is cut off on " + vp.label, group: "# captions are cut off on " + vp.label, detail: "The text is taller than the caption card can be (" + effDock(s.dock, vp.w) + " dock); the end is hidden.", where: slideWhere(s), sl: s, fix: { label: "Compact captions on phones", safe: true, kind: "css", key: "compact", level: 1 } });
        if (isPhone && (rc.x < safe.x - 0.5 || rc.y < safe.y - 0.5 || rc.r > safe.r + 0.5 || rc.b > safe.b + 0.5)) {
          once("capsafe-" + vp.id, { check: "safe", severity: "warning", title: "Caption reaches outside the safe area on " + vp.label, group: "# captions reach outside the safe area on " + vp.label, detail: "Card " + Math.round(rc.x) + "," + Math.round(rc.y) + " – " + Math.round(rc.r) + "," + Math.round(rc.b) + " px; safe area " + safe.x + "," + safe.y + " – " + safe.r + "," + safe.b + ".", where: slideWhere(s), sl: s, fix: { label: "Keep captions inside the safe area", safe: true, kind: "css", key: rc.h > vp.h * 0.6 ? "compact" : "safeArea", level: 1 } });
        }
        if (c.minFont < T.minFontPx) once("capfont-" + vp.id, { check: "safe", severity: "warning", title: "Caption text smaller than " + T.minFontPx + " px on " + vp.label + " (" + Math.round(c.minFont) + " px)", detail: "Small type is hard to read on phones.", where: slideWhere(s), sl: s, fix: { label: "Minimum 14 px text", safe: true, kind: "css", key: "minFont" } });
        // c) caption vs reader chrome
        m.controls.forEach(function (ctl) {
          if (!overlap(rc, ctl.rect, 2)) return;
          if (ctl.sel === ".ias-brand-logo") once("caplogo-" + vp.id, { check: "collision", severity: "warning", title: "A caption covers the logo on " + vp.label, detail: "Caption card and the corner logo overlap.", where: slideWhere(s), sl: s, fix: { label: "Move the logo to a free corner", safe: true, kind: "logoCorner" } });
          else {
            var lf = B().layoutFixes();
            var cfix = c.dock === "bottom" ? (lf.clearControls ? null : { label: "Lift bottom captions above the controls", safe: true, kind: "css", key: "clearControls" })
              : c.dock === "center" ? { label: "Dock this caption to the side (bottom on phones)", safe: true, kind: "dock", dock: "right" }
                : (lf.compact || 0) < 2 ? { label: "Compact captions on phones", safe: true, kind: "css", key: "compact", level: 2 } : null;
            once("capctl-" + ctl.sel + vp.id + (cfix && cfix.kind === "dock" ? "-" + c.i : ""), { check: "collision", severity: ctl.tap ? "warning" : "info", title: "A caption overlaps the " + ctl.name + " on " + vp.label, detail: c.dock === "bottom" ? "Bottom captions and the reader controls share the bottom edge." : "A tall " + c.dock + " caption reaches down to the reader controls.", where: slideWhere(s), sl: s, fix: cfix || undefined });
          }
        });
        // c) caption covers the subject
        var sp = projectSubject(pt, s, vp);
        if (sp && sp.x > rc.x + 8 && sp.x < rc.r - 8 && sp.y > rc.y + 8 && sp.y < rc.b - 8) {
          var dockNow = effDock(s.dock, vp.w);
          var to = sp.x < vp.w / 2 ? "right" : "left";
          var fix = !isPhone ? { label: "Dock this caption " + to, safe: true, kind: "dock", dock: to }
            : dockNow === "center" ? { label: "Dock this caption " + to + " (bottom on phones)", safe: true, kind: "dock", dock: to }
              : (B().layoutFixes().compact || 0) < 2 ? { label: "Compact captions on phones", safe: true, kind: "css", key: "compact", level: 2 } : null;
          once("subj-" + c.i + "-" + (isPhone ? "p" : "d"), { check: "collision", severity: fix ? "warning" : "info", title: "Caption covers the subject on " + vp.label, detail: "The middle of the scene projects under the " + dockNow + " caption at frame " + (midFrame(s) + 1) + ". " + (fix ? "Docking it to the side keeps the subject visible." : "On a phone the caption already sits at the bottom in its most compact form: shorten it or reframe the shot.") + "", where: slideWhere(s), sl: s, fix: fix || undefined });
        }
        // a) contrast against the actual scene (desktop framing) when the card lets it through
        if (vp.id === "desktop" && cap.opacity < 0.999 && worstCaptionRatio(cap) < T.contrast) {
          var px = sampleScene(s, { x: rc.x / vp.w, y: rc.y / vp.h, w: rc.w / vp.w, h: rc.h / vp.h }, vp.w / vp.h);
          if (px && px.length) {
            var ratios = px.map(function (p) { return b.contrast(cap.text, b.rgbToHex(b.over(cap.bg, cap.opacity, p))); }).sort(function (x, y) { return x - y; });
            var p10 = ratios[Math.floor(ratios.length * 0.1)];
            if (p10 < T.contrast) once("scene-" + c.i, { check: "contrast", severity: p10 < T.contrastLarge ? "error" : "warning", title: "Caption hard to read over the scene (" + p10.toFixed(1) + ":1)", detail: "Sampled the rendered frame " + (midFrame(s) + 1) + " behind the card: 10% of it falls below " + p10.toFixed(1) + ":1 (needs " + T.contrast + ":1).", where: slideWhere(s), sl: s, fix: { label: "Raise card opacity & fix text colour", safe: true, kind: "captionContrast" } });
          }
        }
      });
      // d) headings wrapping on phone
      if (vp.id === "phone") m.headings.forEach(function (h) {
        var secIdx = sectionForOrdinal(h.sectionOrdinal);
        if (h.lines > T.headingMaxLines) once("head-" + h.k, { check: "long", severity: "warning", title: "Heading wraps to " + h.lines + " lines on a phone", detail: "“" + h.text + "” — keep headings to " + T.headingMaxLines + " lines or fewer at 390 px.", where: { label: secIdx >= 0 ? "Section " + (secIdx + 1) : "Article", section: secIdx }, fix: { label: "Smaller headings on phones", safe: true, kind: "css", key: "headings" } });
        if (h.overflow) once("headov-" + h.k, { check: "safe", severity: "warning", title: "Heading overflows the screen on a phone", detail: "“" + h.text + "” has a word wider than 390 px.", where: { label: secIdx >= 0 ? "Section " + (secIdx + 1) : "Article", section: secIdx }, fix: { label: "Smaller headings on phones", safe: true, kind: "css", key: "headings" } });
      });
      if (isPhone && m.smallText.length) once("small-" + vp.id, { check: "safe", severity: "warning", title: m.smallText.length + " text block(s) under " + T.minFontPx + " px on " + vp.label, detail: "e.g. “" + m.smallText[0].text + "” at " + m.smallText[0].fs + " px.", where: { label: vp.label }, fix: { label: "Minimum 14 px text", safe: true, kind: "css", key: "minFont" } });
    });
    exts.forEach(function (x) {
      if (typeof x.checks !== "function") return;
      var r = extCall(x, "checks", [frames, extCtx()]);
      if (Array.isArray(r)) r.forEach(function (o) { if (o && !reported[o.id || ""]) { if (o.id) reported[o.id] = o; o._deep = true; out.push(issue(o)); } });
    });
    return out;
  }

  function run(opts) {
    opts = opts || {};
    if (running) return running;
    var q = quick();
    var sl = slides();
    var html;
    try {
      html = IAS.preview && IAS.preview.buildHTML ? IAS.preview.buildHTML() : window.exportCompleteArticleWithName("layout-check", { returnHTML: true });
    } catch (e) {
      issues = q;
      render();
      return Promise.resolve(q);
    }
    if (!sections().length) { issues = q; render(); return Promise.resolve(q); }
    var page = prepareHTML(html);
    setStatus("Checking layout on phone and desktop…");
    var vps = opts.viewports || T.viewports;
    running = Promise.all(vps.map(function (vp) {
      return loadFrame(page, vp).then(function (f) {
        var m;
        try { m = measure(f, vp, sl); } catch (e) { console.warn("[IAS.layoutCheck] measure failed", e); m = null; }
        f.remove();
        return m;
      });
    })).then(function (ms) {
      var deep = [];
      try { deep = deepChecks(sl, ms.filter(Boolean)); } catch (e) { console.warn("[IAS.layoutCheck] checks failed", e); }
      // scene sampling supersedes the worst-case caption warning
      lastRunAt = Date.now();
      issues = sortIssues(mergeQuick(q).concat(deep));
      running = null;
      render();
      return issues;
    }, function (e) {
      running = null;
      issues = q;
      render();
      return q;
    });
    return running;
  }
  // after a full run with scene sampling, the worst-case caption warning is
  // replaced by the per-slide sampled results
  function mergeQuick(q) {
    var sampled = lastRunAt && hasSampling();
    return q.filter(function (i) { return !(sampled && i.id === "cap-contrast" && i.severity !== "error"); });
  }
  function hasSampling() { var sc = sceneEl(); return !!(sc && sc.renderer && window.THREE); }
  var SEV = { error: 0, warning: 1, info: 2 };
  function sortIssues(a) { return a.slice().sort(function (x, y) { return SEV[x.severity] - SEV[y.severity]; }); }

  /* ───────────────────────── fixes ───────────────────────── */
  function capture(label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
  function find(x) { if (typeof x === "object") return x; for (var i = 0; i < issues.length; i++) if (issues[i].id === x) return issues[i]; return null; }
  function setFix(key, val) {
    var f = B().layoutFixes();
    if (key === "compact") f.compact = Math.max(f.compact || 0, val || 1);
    else f[key] = true;
    B().setLayoutFixes(f, null);
  }
  function fixCaptionContrast() {
    var b = B();
    var brand = b.get();
    var cap = b.caption();
    if (brand && brand.captionStyle === "banner") {
      var p = brand.primary, n = 0;
      while (b.contrast(b.bestText(p), p) < T.contrast && n++ < 6) p = b.rgbToHex(b.over("#000000", 0.25, p));
      brand.primary = p;
      b.set(brand, { history: false });
      return;
    }
    var op = Math.max(cap.opacity, 0.92);
    var bg = cap.bg;
    var text = b.bestText(bg, [cap.text]);
    var worst = function () { return Math.min(b.contrast(text, b.rgbToHex(b.over(bg, op, "#000000"))), b.contrast(text, b.rgbToHex(b.over(bg, op, "#ffffff")))); };
    var k = 0;
    while (worst() < T.contrast && k++ < 8) {
      if (k > 2) op = Math.min(1, op + 0.04);
      bg = b.lum(text) > 0.5 ? b.rgbToHex(b.over("#000000", 0.3, bg)) : b.rgbToHex(b.over("#ffffff", 0.3, bg));
      text = b.bestText(bg, [text]);
    }
    b.setSlideStyle({ background: bg, opacity: op, textColor: text });
    if (brand && brand.captionStyle === "minimal") { brand.captionStyle = "card"; b.set(brand, { apply: false, history: false }); }
  }
  function setSlideDock(s, dock) {
    var sc = scroller();
    if (!sc) return false;
    if (s.live && sc.recordingTextSlides && sc.recordingTextSlides[s.rec] && sc.recordingTextSlides[s.rec][s.slide]) sc.recordingTextSlides[s.rec][s.slide].dock = dock;
    else if (s.raw) s.raw.dock = dock;
    if (sc.currentRecordingIndex === s.rec) {
      var row = document.querySelectorAll(".text-inputs-container .text-input-row")[s.slide];
      if (row) row.dataset.dock = dock;
      try { sc.autoSaveCurrentSlides(); sc.updateTextOverlay(); } catch (e) {}
    }
    try { document.dispatchEvent(new CustomEvent("ias:slides-changed")); } catch (e) {}
    return true;
  }
  function freeCorner() {
    var brand = B().get();
    var order = ["top-right", "top-left", "bottom-right", "bottom-left"];
    var bad = {};
    issues.forEach(function (i) { if (i.fix && i.fix.kind === "logoCorner" && brand) bad[brand.logoCorner] = 1; });
    // the "Aa" button lives bottom-left, Listen bottom-centre
    bad["bottom-left"] = 1;
    for (var k = 0; k < order.length; k++) if (!bad[order[k]] && order[k] !== (brand && brand.logoCorner)) return order[k];
    return "top-right";
  }
  function splitHTML(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = html;
    var blocks = Array.prototype.slice.call(d.children).filter(function (c) { return c.textContent.trim(); });
    if (blocks.length >= 2) {
      var total = words(d.textContent), acc = 0, cut = 1;
      for (var i = 0; i < blocks.length - 1; i++) { acc += words(blocks[i].textContent); if (acc >= total / 2) { cut = i + 1; break; } cut = i + 1; }
      return [blocks.slice(0, cut).map(function (b) { return b.outerHTML; }).join(""), blocks.slice(cut).map(function (b) { return b.outerHTML; }).join("")];
    }
    var t = (d.textContent || "").trim();
    var sents = t.match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g) || [t];
    var tot = words(t), a = [], n = 0, k2 = 0;
    for (; k2 < sents.length - 1; k2++) { a.push(sents[k2]); n += words(sents[k2]); if (n >= tot / 2) { k2++; break; } }
    if (!a.length || k2 >= sents.length) {
      var w = t.split(/\s+/), h = Math.ceil(w.length / 2);
      return ["<p>" + esc(w.slice(0, h).join(" ")) + "</p>", "<p>" + esc(w.slice(h).join(" ")) + "</p>"];
    }
    return ["<p>" + esc(a.join("").trim()) + "</p>", "<p>" + esc(sents.slice(k2).join("").trim()) + "</p>"];
  }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function splitSlide(s) {
    var sc = scroller();
    if (!sc) return false;
    if (sc.currentRecordingIndex !== s.rec) {
      try { IAS.sync && IAS.sync.set(s.frame - 1, "layout", { rec: s.rec }); } catch (e) {}
    }
    if (sc.currentRecordingIndex !== s.rec) { toast("Open the camera stop’s 3D section first (Camera › Camera stops), then try again.", "warning"); return false; }
    var rows = document.querySelectorAll(".text-inputs-container .text-input-row");
    var row = rows[s.slide];
    var q = row && row.querySelector(".quill-editor-container");
    q = q && q.quillInstance;
    if (!q) return false;
    var parts = splitHTML(q.root.innerHTML);
    var d = s.dur, d1, start2, d2;
    if (d >= 42) { d1 = Math.floor((d - 20) / 2); start2 = s.frame + d1 + 20; d2 = Math.max(1, d - d1 - 20); }
    else { d1 = Math.max(1, Math.floor(d / 2)); start2 = s.frame + d1 + 20; d2 = d1; }
    try { q.clipboard && q.clipboard.dangerouslyPasteHTML ? q.clipboard.dangerouslyPasteHTML(parts[0]) : (q.root.innerHTML = parts[0]); } catch (e) { q.root.innerHTML = parts[0]; }
    var dur = row.querySelector(".durationFrames");
    if (dur) dur.value = String(d1);
    var data = { text: parts[1], frameNumber: start2, durationFrames: d2 };
    if (s.dock) data.dock = s.dock;
    sc.recreateTextSlide(data, rows.length + 1);
    try { sc.autoSaveCurrentSlides(); sc.updateTextOverlay(); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent("ias:slides-changed")); } catch (e) {}
    return true;
  }
  function stripColor(s, color) {
    var sc = scroller();
    var re = new RegExp("color:\\s*" + color.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*;?", "gi");
    var clean = function (h) { return String(h).replace(/(^|[^-])color:\s*/gi, "$1color:").replace(re, function (m, off, str) { return /background-$/i.test(str.slice(Math.max(0, off - 11), off)) ? m : ""; }); };
    if (sc && sc.currentRecordingIndex === s.rec) {
      var row = document.querySelectorAll(".text-inputs-container .text-input-row")[s.slide];
      var q = row && row.querySelector(".quill-editor-container");
      q = q && q.quillInstance;
      if (q) { q.root.innerHTML = clean(q.root.innerHTML); try { sc.autoSaveCurrentSlides(); } catch (e) {} return true; }
    }
    var arr = sc && sc.recordingTextSlides && sc.recordingTextSlides[s.rec];
    if (arr && arr[s.slide]) { arr[s.slide].text = clean(arr[s.slide].text); return true; }
    return false;
  }

  function applyFix(it, opts) {
    var f = it.fix;
    if (!f) return false;
    opts = opts || {};
    var ok = false, later = null;
    try {
      switch (f.kind) {
        case "captionContrast": fixCaptionContrast(); ok = true; break;
        case "css": setFix(f.key, f.level); ok = true; break;
        case "logoCorner": {
          var br = B().get();
          if (br) ok = B().setLogoCorner(freeCorner(), null);
          break;
        }
        case "dock": ok = setSlideDock(it.sl, f.dock); break;
        case "stripColor": ok = stripColor(it.sl, f.color); break;
        case "sectionBg": {
          var sec = sections()[f.section];
          var brand = B().get();
          if (sec) { sec.bgColor = brand ? brand.background : "#ffffff"; if (brand) sec.iasBrandBg = true; ok = true; }
          try { if (typeof window.updateSectionsList === "function") window.updateSectionsList(); } catch (e) {}
          break;
        }
        case "ext": {
          var xt = extById(f.ext);
          var xr = xt ? extCall(xt, "fix", [it, opts]) : null;
          // an extension fix may be async (e.g. loading a model): it records its own undo step
          if (xr && typeof xr.then === "function") { later = xr; ok = true; } else ok = !!xr;
          break;
        }
        case "split":
          if (!opts.confirmed) {
            // in-page confirm (no blocking window.confirm); applied with confirmed:true after Yes
            var ask = IAS.confirmDialog ? IAS.confirmDialog({ title: "Split this " + words(it.sl.text) + "-word caption into two camera stops?", text: "The second half becomes a new camera stop 20 frames after the first one ends (inline formatting inside a single paragraph is dropped).", ok: "Split" }) : Promise.resolve(window.confirm("Split this caption into two camera stops?"));
            return ask.then(function (yes) { return yes ? applyFix(it, Object.assign({}, opts, { confirmed: true })) : "cancel"; });
          }
          ok = splitSlide(it.sl);
          break;
      }
    } catch (e) {
      console.warn("[IAS.layoutCheck] fix failed", e);
      ok = false;
    }
    if (later) return later;
    if (ok) {
      if (!opts.noCapture) capture("Layout fix: " + f.label);
      try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "layout-check" } })); } catch (e) {}
    }
    return ok;
  }
  function fix(x) {
    var it = find(x);
    if (!it) return Promise.resolve(false);
    var ok = applyFix(it);
    if (ok && typeof ok.then === "function") {
      return ok.then(function (r) {
        if (r === "cancel") return false;
        if (!r) { toast("Could not apply: " + it.fix.label + ".", "warning"); return false; }
        toast("Done: " + it.fix.label + ". Re-checking…", "success");
        return run().then(function () { return true; });
      });
    }
    if (!ok) return Promise.resolve(false);
    toast("Fixed: " + it.fix.label + ". Re-checking…", "success");
    return run().then(function () { return true; });
  }
  function fixAllSafe() {
    var done = {}, n = 0;
    issues.forEach(function (it) {
      if (!it.fix || !it.fix.safe) return;
      var key = it.fix.kind + "|" + (it.fix.key || "") + (it.fix.level || "") + "|" + (it.fix.kind === "dock" || it.fix.kind === "stripColor" ? it.id : "");
      if (done[key]) return;
      done[key] = 1;
      if (applyFix(it, { noCapture: true })) n++;
    });
    if (n) capture("Layout: fix " + n + " issue" + (n > 1 ? "s" : ""));
    toast(n ? "Applied " + n + " fix" + (n > 1 ? "es" : "") + " (one undo step). Re-checking…" : "Nothing safe to fix automatically.", n ? "success" : "info");
    return run().then(function (r) { return { fixed: n, remaining: r.length }; });
  }

  function show(x) {
    var it = find(x);
    if (!it) return;
    var w = it.where || {};
    var xs = it.fix && it.fix.ext ? extById(it.fix.ext) : it.ext ? extById(it.ext) : null;
    if (xs && extCall(xs, "show", [it])) return;
    try {
      if (w.rec != null && w.frame != null) {
        IAS.nav && IAS.nav.go && IAS.nav.go("story", "scroll-panel");
        IAS.sync && IAS.sync.set && IAS.sync.set(Math.max(0, w.frame - 1 + Math.floor(((it.sl && it.sl.dur) || 0) / 2)), "layout", { rec: w.rec });
        if (IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen()) IAS.preview.scrollToFrame(Math.max(0, w.frame - 1), w.rec);
        setTimeout(function () {
          var row = document.querySelectorAll(".text-inputs-container .text-input-row")[w.slide];
          if (row) { row.scrollIntoView({ block: "center", behavior: "smooth" }); row.classList.add("ias-lc-flash"); setTimeout(function () { row.classList.remove("ias-lc-flash"); }, 1600); }
        }, 250);
      } else if (w.section != null && w.section >= 0) {
        IAS.nav && IAS.nav.go && IAS.nav.go("story", "article-structure-panel");
        if (IAS.preview) { if (IAS.preview.isOpen && !IAS.preview.isOpen()) IAS.preview.open(); setTimeout(function () { try { IAS.preview.scrollToSection(w.section); } catch (e) {} }, 300); }
      } else if (/caption/i.test(w.label || "")) {
        IAS.nav && IAS.nav.go && IAS.nav.go("story", "scroll-panel");
      } else if (IAS.preview) {
        if (IAS.preview.isOpen && !IAS.preview.isOpen()) IAS.preview.open();
        if (/Phone/.test(w.label || "")) { try { IAS.preview.setDevice("phone"); IAS.preview.setLandscape(/landscape/.test(w.label)); } catch (e) {} }
      }
    } catch (e) { console.warn("[IAS.layoutCheck] show failed", e); }
  }

  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info" }); } catch (e) {}
    try { if (typeof window.showNotification === "function") window.showNotification(msg, kind || "info"); } catch (e) {}
  }

  /* ───────────────────────── UI ───────────────────────── */
  var PANEL_ID = "ias-layout-panel";
  var CSS = [
    "#ias-layout-panel .lc-head{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}",
    "#ias-layout-panel .lc-head button{width:auto;margin:0;padding:7px 12px;font-size:12px}",
    "#ias-layout-panel .lc-status{font:12px/1.4 var(--font-mono,ui-monospace);color:var(--text-muted,#6b6358);margin:0 0 10px}",
    "#ias-layout-panel .lc-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}",
    ".lc-item{border:1px solid var(--rule,#d9d1c3);border-left-width:4px;border-radius:var(--radius,8px);padding:8px 10px;background:var(--surface,#fbf8f2)}",
    ".lc-item.is-error{border-left-color:var(--danger,#b3261e)}.lc-item.is-warning{border-left-color:var(--ochre,#c99a2e)}.lc-item.is-info{border-left-color:var(--accent-2,#2e8c99)}",
    ".lc-item b{display:block;font:600 13px/1.3 var(--font-ui,system-ui);color:var(--text,#1b1a17)}",
    ".lc-item small{display:block;font-size:11px;color:var(--text-muted,#6b6358);margin:2px 0}",
    ".lc-item p{font-size:12px;line-height:1.4;color:var(--text-2,#3d3830);margin:4px 0}",
    ".lc-item .lc-sev{font:600 10px/1 var(--font-ui,system-ui);letter-spacing:.06em;text-transform:uppercase;margin-right:6px}",
    ".lc-item.is-error .lc-sev{color:var(--danger-ink,#7a1a14)}.lc-item.is-warning .lc-sev{color:#6b4e0e}.lc-item.is-info .lc-sev{color:var(--accent-2-ink,#1f6e79)}",
    ".lc-acts{display:flex;gap:6px;margin-top:6px}.lc-acts button{width:auto!important;margin:0!important;padding:4px 10px!important;font-size:11px!important;border-radius:999px!important}",
    ".lc-ok{font-size:13px;color:var(--ok-ink,#23472d);background:var(--ok-soft,#dcebdd);padding:8px 10px;border-radius:var(--radius,8px)}",
    ".ias-lc{display:inline-flex;align-items:center;gap:4px;margin:2px 0 6px 6px;font:600 11px/1 var(--font-ui,system-ui);padding:4px 8px;border-radius:999px;cursor:pointer;border:1px solid currentColor;background:transparent}",
    ".ias-lc.is-error{color:#8a2414;background:#f6d6cf}.ias-lc.is-warning{color:#6b4e0e;background:#f4e6c4}.ias-lc.is-info{color:var(--accent-2-ink,#1f6e79);background:#dceef0}",
    ".ias-lc:focus-visible{outline:2px solid var(--focus,#2e8c99);outline-offset:2px}",
    ".text-input-row.ias-lc-flash{outline:2px solid var(--accent,#d6452f);outline-offset:2px;transition:outline-color .6s}",
    ".lc-export{margin:0 0 14px;padding:10px 12px;border-radius:8px;border:1px solid var(--rule,#d9d1c3);background:var(--surface,#fbf8f2);font-size:12px;line-height:1.45;color:var(--text-2,#3d3830)}",
    ".lc-export b{color:var(--text,#1b1a17)}.lc-export button{width:auto;margin:6px 6px 0 0;padding:4px 10px;font-size:11px}",
  ].join("\n");

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.indexOf("on") === 0 && typeof attrs[k] === "function") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function setStatus(t) { var s = document.querySelector("#" + PANEL_ID + " .lc-status"); if (s) s.textContent = t; }
  function counts(list) {
    var c = { error: 0, warning: 0, info: 0 };
    list.forEach(function (i) { c[i.severity]++; });
    return c;
  }
  function summary(list) {
    var c = counts(list);
    if (!list.length) return "No layout problems found.";
    return [c.error && c.error + " error" + (c.error > 1 ? "s" : ""), c.warning && c.warning + " warning" + (c.warning > 1 ? "s" : ""), c.info && c.info + " note" + (c.info > 1 ? "s" : "")].filter(Boolean).join(" · ");
  }
  function itemNode(it) {
    var li = el("li", { class: "lc-item is-" + it.severity }, [
      el("b", {}, [el("span", { class: "lc-sev", text: it.severity }), it.title]),
      el("small", { text: (it.where && it.where.label) || "" }),
      el("p", { text: it.detail || "" }),
    ]);
    var acts = el("div", { class: "lc-acts" });
    acts.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Show", onclick: function () { show(it); } }));
    if (it.fix) acts.appendChild(el("button", { type: "button", text: it.fix.label, title: it.fix.safe ? "Undoable" : "Changes content — undoable", onclick: function () { fix(it); } }));
    li.appendChild(acts);
    return li;
  }
  function render() {
    var panel = document.getElementById(PANEL_ID);
    if (panel) {
      var list = panel.querySelector(".lc-list");
      list.innerHTML = "";
      if (!issues.length && lastRunAt) list.appendChild(el("li", { class: "lc-ok", text: "No layout problems found at 390×844, 844×390 and 1280×800." }));
      issues.forEach(function (it) { list.appendChild(itemNode(it)); });
      setStatus(lastRunAt ? summary(issues) + " · checked " + new Date(lastRunAt).toLocaleTimeString() : "Quick checks: " + summary(issues).replace(/\.$/, "") + ". Run “Check layout” for phone & scene checks.");
      var fa = panel.querySelector(".lc-fixall");
      if (fa) fa.disabled = !issues.some(function (i) { return i.fix && i.fix.safe; });
    }
    updateNavLabel();
    decorateRows();
  }
  function updateNavLabel() {
    // J2-4: the same count as Check's "Layout on phones: N issues" (camera stops without a view have their own Check row)
    var c = counts(issues.filter(function (x) { return x.check !== "slide-camera"; }));
    var n = c.error + c.warning;
    var label = "Layout on phones" + (n ? " (" + n + ")" : "");
    try { // whichever step shows it (Publish today; Check in the new design)
      (IAS.nav && IAS.nav.stages || []).forEach(function (st) { (st.panels || []).forEach(function (x) { if (x.id === PANEL_ID) x.label = label; }); });
    } catch (e) {}
    var btn = document.querySelector('#ias-subnav [data-panel="' + PANEL_ID + '"]');
    if (btn && btn.textContent !== label) btn.textContent = label;
  }
  // live badges on the slide rows (current path)
  function decorateRows() {
    var sc = scroller();
    var rows = document.querySelectorAll(".text-inputs-container .text-input-row");
    Array.prototype.forEach.call(rows, function (row, i) {
      var mine = issues.filter(function (it) { return it.where && it.where.rec === (sc && sc.currentRecordingIndex) && it.where.slide === i; });
      var old = row.querySelector(":scope > .ias-lc");
      if (!mine.length) { if (old) old.remove(); return; }
      var sev = mine.some(function (m) { return m.severity === "error"; }) ? "error" : mine.some(function (m) { return m.severity === "warning"; }) ? "warning" : "info";
      var key = sev + mine.length + mine.map(function (m) { return m.title; }).join("|");
      if (old && old.getAttribute("data-key") === key) return;
      var b = el("button", { type: "button", class: "ias-lc is-" + sev, "data-key": key, title: mine.map(function (m) { return "• " + m.title; }).join("\n") + "\nClick to review in Publish › Layout.",
        text: "Layout: " + mine.length + " issue" + (mine.length > 1 ? "s" : ""), "aria-label": "Layout check: " + mine.length + " issue(s). " + mine[0].title });
      b.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); try { IAS.nav.go("publish", PANEL_ID); } catch (er) {} });
      if (old) old.replaceWith(b);
      else {
        var anchor = row.querySelector(":scope > .ias-pace") || row.querySelector(".slideTitle");
        if (anchor && anchor.nextSibling) row.insertBefore(b, anchor.nextSibling); else row.appendChild(b);
      }
    });
  }

  function buildPanel() {
    if (!document.getElementById("ias-layout-css")) {
      var st = document.createElement("style");
      st.id = "ias-layout-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var anchor = document.getElementById("ias-brand-panel") || document.getElementById("save-load-panel");
    if (!anchor) return false;
    if (!document.getElementById(PANEL_ID)) {
      var p = el("div", { id: PANEL_ID, class: "panel" }, [
        el("h3", { text: "Layout check" }),
        el("p", { class: "lc-status", "aria-live": "polite", text: "" }),
        el("div", { class: "lc-head" }, [
          el("button", { type: "button", class: "lc-run", text: "Check layout", onclick: function () { run(); } }),
          el("button", { type: "button", class: "lc-fixall ias-btn-ghost", text: "Fix all safe issues", onclick: function () { fixAllSafe(); } }),
        ]),
        el("ul", { class: "lc-list", "aria-label": "Layout issues" }),
      ]);
      anchor.parentNode.insertBefore(p, anchor.nextSibling);
    }
    try {
      var st2 = IAS.nav && IAS.nav.stages && IAS.nav.stages.filter(function (s) { return s.id === "publish"; })[0];
      if (st2 && !st2.panels.some(function (x) { return x.id === PANEL_ID; })) {
        var at = st2.panels.findIndex(function (x) { return x.id === "ias-brand-panel"; });
        if (at < 0) at = st2.panels.findIndex(function (x) { return x.id === "save-load-panel"; });
        st2.panels.splice(at + 1, 0, { id: PANEL_ID, label: "Layout on phones" });
      }
    } catch (e) {}
    render();
    return true;
  }

  // summary in the Export dialog (runs automatically when it opens)
  function exportSummary() {
    var m = document.getElementById("export-article-modal");
    var dlg = m && m.querySelector(".modal-dialog");
    if (!dlg) return;
    var box = dlg.querySelector(".lc-export");
    if (!box) {
      box = el("div", { class: "lc-export", role: "status", "aria-live": "polite" });
      var btns = dlg.querySelector(".modal-buttons");
      dlg.insertBefore(box, btns || null);
    }
    box.textContent = "Checking layout…";
    run().then(function (list) {
      box.innerHTML = "";
      var c = counts(list);
      box.appendChild(el("b", { text: "Layout check: " }));
      box.appendChild(document.createTextNode(summary(list)));
      if (list.length) {
        var top = list.slice(0, 3).map(function (i) { return "• " + i.title; }).join("\n");
        box.appendChild(el("div", { text: top, style: "white-space:pre-line;margin-top:4px" }));
        if (list.some(function (i) { return i.fix && i.fix.safe; })) box.appendChild(el("button", { type: "button", text: "Fix all safe issues", onclick: function () { fixAllSafe().then(exportSummary); } }));
        box.appendChild(el("button", { type: "button", class: "ias-btn-ghost", text: "Review", onclick: function () {
          try { window.closeExportArticleModal && window.closeExportArticleModal(); } catch (e) {}
          try { IAS.nav.go("publish", PANEL_ID); } catch (e) {}
        } }));
      }
      box.setAttribute("data-errors", String(c.error));
    });
  }

  var lastSig = "";
  function liveTick() {
    if (document.hidden || running) return;
    var sig;
    try {
      var b = B(), cap = b ? b.caption() : {};
      sig = JSON.stringify([cap, b && b.get(), sections().map(function (s) { return s && [s.type, s.bgColor, (s.content || "").length]; }),
        slides().map(function (s) { return [s.rec, s.slide, s.text.length, s.frame, s.dur, s.dock]; }), globalDock()]);
    } catch (e) { return; }
    if (sig === lastSig) { decorateRows(); return; }
    lastSig = sig;
    // keep deep results that are still relevant; refresh the quick ones
    var deep = issues.filter(function (i) { return i._deep; });
    issues = sortIssues(mergeQuick(quick()).concat(deep));
    render();
  }

  function init() {
    var n = 0;
    (function again() { if (!buildPanel() && ++n < 40) setTimeout(again, 250); })();
    setInterval(liveTick, 1500);
    ["ias:slides-changed", "ias:project-loaded", "ias:brand-changed"].forEach(function (ev) {
      document.addEventListener(ev, function () { lastSig = ""; setTimeout(liveTick, 50); });
    });
    var m = document.getElementById("export-article-modal");
    if (m && typeof MutationObserver === "function") {
      var was = false;
      new MutationObserver(function () {
        var on = m.classList.contains("active");
        if (on && !was) exportSummary();
        was = on;
      }).observe(m, { attributes: true, attributeFilter: ["class"] });
    }
  }

  IAS.layoutCheck = {
    quick: function () { return sortIssues(quick()); },
    run: run,
    fix: fix,
    fixAllSafe: fixAllSafe,
    show: show,
    get issues() { return issues; },
    thresholds: T,
    summary: function () { return summary(issues); },
    /** Add a check module (see `exts` above). Re-registering an id replaces it. */
    register: function (x) {
      if (!x || !x.id) return false;
      exts = exts.filter(function (e) { return e.id !== x.id; });
      exts.push(x);
      lastSig = "";
      return true;
    },
    extensions: function () { return exts.slice(); },
    _slides: slides,
    _subject: subjectPoint,
    _splitHTML: splitHTML,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-design-check.js ===== */
try {
/* Interactive Article Studio - design check (editor only, plain JS).
 *
 * Adds editorial design checks to IAS.layoutCheck (Publish › Layout). They run on the same
 * exported page the layout check measures in offscreen iframes (phone 390×844, phone landscape,
 * desktop 1280×800) plus the editor's 3D scene:
 *
 *   design-opening    no big picture/scene on the first screen; headline > 12 words or > 3 lines
 *                     on a phone; no one-line summary (dek) or a dek > 30 words
 *   design-colours    more than one accent: distinct saturated hues in text, backgrounds, charts
 *   design-legend     chart legends (2D legend elements, 3D waffle/seat/swing charts) instead
 *                     of labels on the lines/bars
 *   design-space      body text < 17 px, lines > 80 or < 45 characters, paragraphs too close,
 *                     very long paragraphs, long runs of text without a visual
 *   design-closing    the last story section isn't a big picture or the 3D scene
 *   design-pullquote  none in a long article (> 1200 words), or more than 1 per 600 words
 *   design-scale      a big 3D object with no person/car/known object next to it
 *
 * Uses Agent D's markers when present (data-ias-role="title-card" | "headline" | "dek" |
 * "closing" | "pull-quote", --ias-accent, IAS.articleDesign.get()) and falls back to heuristics
 * (first heading, first large picture, last section) for older projects.
 *
 *   IAS.designCheck.thresholds          numbers used (editable)
 *   IAS.designCheck.issues()            design issues from the last layout-check run
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.designCheck) return;

  var T = {
    headlineWords: 12, headlineLines: 3, dekWords: 30, openingCover: 0.5,
    saturation: 0.3, hueGap: 28, huesWarn: 4, huesInfo: 3,
    bodyPx: 17, cplMax: 80, cplMin: 45, longParaWords: 110, runWords: 450,
    pqLongWords: 1200, wordsPerPq: 600, bigObjectM: 6,
    chartPx: 12, upscale: 1.05,
  };
  // section numbers as the section list shows them (the pinned title card is not counted)
  function secNo(i) { var a = []; try { a = articleStructure.sections || []; } catch (e) {} return i + 1 - (a[0] && a[0].iasTitleCard ? 1 : 0); } // eslint-disable-line no-undef
  var EXT = "design";
  var BACKMATTER = /^(about (this|these|the)|how we|methodology|method|data\b|data and|sources?|credits?|notes?\b|corrections?|read more|related|acknowledg|reporting|editor'?s note|disclosure|about the)/i;
  var MEDIA_SEL = "img,video,picture,canvas,iframe,svg";
  var VISUAL_SEL = "img,video,picture,canvas,iframe,figure,.ias-pq,.ias-stats,.ias-ba,.ias-hs,.ias-hs-track,.ias-split-media,.hotspot-container,.scene-spacer,[data-ias-role='pull-quote'],[data-ias-role='closing'],[data-ias-chart]";

  function words(t) { var m = String(t || "").match(/\S+/g); return m ? m.length : 0; }
  function clip(t, n) { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }
  function parseRgb(c) {
    var m = String(c || "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/i);
    if (m) { var a = m[4] == null ? 1 : /%$/.test(m[4]) ? parseFloat(m[4]) / 100 : +m[4]; return { r: +m[1], g: +m[2], b: +m[3], a: a }; }
    m = String(c || "").trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) { var h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]; return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }; }
    return null;
  }
  function hsl(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, h = 0, s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h: h, s: s, l: l, chroma: d };
  }
  function hex(c) { return "#" + [c.r, c.g, c.b].map(function (v) { v = Math.round(v).toString(16); return v.length < 2 ? "0" + v : v; }).join(""); }
  function hueName(h) {
    var n = [[15, "red"], [40, "orange"], [65, "yellow"], [160, "green"], [200, "teal"], [255, "blue"], [290, "purple"], [335, "pink"], [360, "red"]];
    for (var i = 0; i < n.length; i++) if (h < n[i][0]) return n[i][1];
    return "red";
  }
  function design() {
    try { return IAS.articleDesign && typeof IAS.articleDesign.get === "function" ? IAS.articleDesign.get() || null : null; } catch (e) { return null; }
  }

  /* ───────────────────── measuring the exported page (inside the iframe) ───────────────────── */
  function visibleEl(el, win) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    var cs = win.getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden";
  }
  function inScene(el) { return !!(el.closest && el.closest("a-scene,#main-3d-scene")); }
  // top-level story blocks in reading order
  function blocks(doc) {
    var all = Array.prototype.slice.call(doc.querySelectorAll("[data-ias-role='title-card'],[data-ias-role='closing'],.article-section,.scene-spacer,.video-section,.hotspot-section"));
    return all.filter(function (el) { return !all.some(function (o) { return o !== el && o.contains(el); }) && !inScene(el); });
  }
  function sectionRef(el, doc, ctx) {
    var s = el && el.closest ? el.closest(".article-section") : null;
    if (!s) return -1;
    var a = s.getAttribute("data-ias-sec");
    if (a != null && a !== "" && isFinite(+a)) return +a;
    var list = Array.prototype.slice.call(doc.querySelectorAll(".article-section"));
    return ctx && ctx.sectionForOrdinal ? ctx.sectionForOrdinal(list.indexOf(s)) : -1;
  }
  function bigMedia(el, win, minH) {
    var found = null;
    if (el.classList && el.classList.contains("scene-spacer")) return el;
    Array.prototype.some.call(el.querySelectorAll(MEDIA_SEL + ",[style*='background-image']"), function (m) {
      if (inScene(m) || !visibleEl(m, win)) return false;
      if (m.tagName.toLowerCase() === "svg" && m.closest("button,a")) return false;
      if (m.getBoundingClientRect().height >= minH) { found = m; return true; }
      return false;
    });
    return found;
  }
  function textBlocks(doc, win) {
    return Array.prototype.slice.call(doc.querySelectorAll(".article-content p, .article-content li, [data-ias-role] p, .ias-body p")).filter(function (p, i, arr) {
      if (inScene(p) || arr.indexOf(p) !== i) return false;
      if (p.closest("figcaption,blockquote,.ias-pq,.ias-stats,.text-overlay,.ias-hs-card,[data-ias-role='title-card'],[data-ias-role='dek'],[data-ias-role='pull-quote'],.ias-brand-footer")) return false;
      if (words(p.textContent) < 8 || !visibleEl(p, win)) return false;
      if (p.querySelector("img,video,canvas") && words(p.textContent) < 12) return false;
      return true;
    });
  }

  function opening(win, doc, vp, ctx, hasScene) {
    var res = { cover: 0, headline: null, dek: null, roles: !!doc.querySelector("[data-ias-role='title-card']") };
    // how much of the first screen is picture or visible 3D scene (coarse grid, elementFromPoint)
    var cols = 12, rows = 20, hit = 0, n = 0;
    var mediaRe = /^(img|video|picture|canvas|iframe|svg)$/i;
    // pictures that may not be hit-testable (pointer-events:none, behind an overlay)
    var mlist = Array.prototype.slice.call(doc.querySelectorAll("img,video,picture,canvas,iframe")).filter(function (m) { return !inScene(m) && visibleEl(m, win); })
      .map(function (m) { return { el: m, r: m.getBoundingClientRect() }; });
    function mediaUnder(e, x, y) {
      for (var k = 0; k < mlist.length; k++) { var q = mlist[k]; if (e.contains(q.el) && x >= q.r.left && x <= q.r.right && y >= q.r.top && y <= q.r.bottom) return true; }
      return false;
    }
    for (var yi = 0; yi < rows; yi++) for (var xi = 0; xi < cols; xi++) {
      var x = (xi + 0.5) * vp.w / cols, y = (yi + 0.5) * vp.h / rows;
      var e = doc.elementFromPoint(x, y);
      n++;
      var media = false;
      while (e && e.nodeType === 1) {
        if (mediaRe.test(e.tagName) || (e.id === "main-3d-scene" && hasScene) || (e.tagName === "A-SCENE" && hasScene) || mediaUnder(e, x, y)) { media = true; break; }
        // the body's background is painted on the canvas, under the fixed 3D scene
        if (e === doc.body || e === doc.documentElement) { media = hasScene; break; }
        var cs = win.getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== "none" && !/gradient/.test(cs.backgroundImage)) { media = true; break; }
        var bg = parseRgb(cs.backgroundColor);
        if (bg && bg.a > 0.5) break;
        e = e.parentElement;
      }
      if (media) hit++;
    }
    res.cover = n ? hit / n : 0;
    var first = blocks(doc)[0] || doc.body;
    var h = doc.querySelector("[data-ias-role='headline']") || doc.querySelector("h1:not(a-scene h1)") || (first && first.querySelector("h1,h2,h3"));
    if (h && h.textContent.trim() && !inScene(h)) {
      var cs2 = win.getComputedStyle(h);
      var lh = parseFloat(cs2.lineHeight);
      if (!isFinite(lh)) lh = parseFloat(cs2.fontSize) * 1.2;
      res.headline = { text: h.textContent.trim(), words: words(h.textContent), lines: Math.round(h.getBoundingClientRect().height / lh), section: sectionRef(h, doc, ctx) };
    }
    var d = doc.querySelector("[data-ias-role='dek']");
    if (!d && first) {
      var ps = Array.prototype.slice.call(first.querySelectorAll("p,.dek,.subtitle,.ias-dek,h2 + p,h1 + p"));
      d = ps.filter(function (p) { return p.matches(".dek,.subtitle,.ias-dek"); })[0] ||
        ps.filter(function (p) { var t = p.textContent.trim(), em = p.querySelector("em,i"); return em && words(em.textContent) >= 0.8 * words(t) && words(t) >= 4; })[0] ||
        ps.filter(function (p) {
          var t = p.textContent.trim(), st = p.querySelector("strong,b");
          if (!t || /^by\s/i.test(t) || words(t) < 5) return false;
          if (st && words(st.textContent) >= words(t) * 0.8) return false; // kicker
          return h ? !!(h.compareDocumentPosition(p) & 4) : true;
        })[0] || null;
    }
    if (d && d.textContent.trim()) res.dek = { text: d.textContent.trim(), words: words(d.textContent) };
    // C2: a chart near the top is a fine opening visual for a data story
    res.chartLead = Array.prototype.some.call(doc.querySelectorAll(CHART_SEL), function (c) {
      if (inScene(c) || !visibleEl(c, win)) return false;
      return c.getBoundingClientRect().top + (win.scrollY || 0) < vp.h * 2;
    });
    return res;
  }

  /* ── C2: chart labels cut off ("Riverside Element…") and tiny chart text, as the reader draws them ──
   * The measuring frame runs no block scripts, so the static chart is drawn again here at the size the
   * reader's script uses (ias-2d-blocks.js initChart: the box's own width and height). */
  var CHART_SEL = ".ias2d-chart,[data-ias-chart],.ias-chart,svg.ias2d-chart-svg";
  function charts(win, doc, vp, ctx) {
    var out = [], CH = IAS.blocks2d && IAS.blocks2d.chart;
    Array.prototype.forEach.call(doc.querySelectorAll(".ias2d-chart"), function (box, n) {
      if (inScene(box) || !visibleEl(box, win)) return;
      var area = box.querySelector(".ias2d-chart-box") || box;
      var w = area.clientWidth || 0, h = area.clientHeight || 0;
      var svgs = [];
      var parse = function (a, d) { try { return JSON.parse(box.getAttribute(a) || "") || d; } catch (e) { return d; } };
      var type = box.getAttribute("data-type") || "bar", o = parse("data-opts", {}), sc = parse("data-scale", { max: 1, min: 0 });
      var blk = box.closest(".article-section") || doc;
      var steps = Array.prototype.map.call(blk.querySelectorAll("[data-chart]"), function (s) { try { return JSON.parse(s.getAttribute("data-chart") || "{}"); } catch (e) { return {}; } });
      if (CH && CH.svg && CH.state && w > 0 && h > 0) {
        if (!steps.length) steps = [{}];
        steps.forEach(function (sd) { try { svgs.push({ html: CH.svg(type, CH.state(type, sd, o), o, sc, w, h, ""), scale: 1 }); } catch (e) {} });
      }
      if (!svgs.length) { // fallback: the static drawing, scaled into its box
        var sv = area.querySelector("svg");
        if (!sv) return;
        var vb = sv.viewBox && sv.viewBox.baseVal, rw = sv.getBoundingClientRect().width;
        svgs.push({ html: sv.outerHTML, scale: vb && vb.width ? rw / vb.width : 1 });
      }
      var cut = [], minFs = Infinity, seen = {};
      svgs.forEach(function (x) {
        var re = /<text\b[^>]*font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g, m;
        while ((m = re.exec(x.html))) {
          var fs = parseFloat(m[1]) * x.scale, t = m[2].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
          if (t.trim()) minFs = Math.min(minFs, fs);
          if (/…$/.test(t) && !seen[t]) { seen[t] = 1; cut.push(t); }
        }
      });
      var tEl = box.querySelector(".ias2d-chart-title");
      out.push({ n: n, cut: cut, minFs: isFinite(minFs) ? minFs : null, title: clip((tEl && tEl.textContent) || "", 50), section: sectionRef(box, doc, ctx) });
    });
    return out;
  }

  /* ── B5: pictures shown larger than their pixels ── */
  var natural = {}; // absolute src -> {w, h} | "loading" | "error"
  function naturalSize(src, base) {
    if (!src || /^data:image\/svg|\.svg(\?|#|$)/i.test(src)) return null;
    var abs = src;
    try { abs = new URL(src, base || location.href).href; } catch (e) {}
    var v = natural[abs];
    if (v && typeof v === "object") return v;
    if (v) return null;
    natural[abs] = "loading";
    try {
      var im = new Image();
      im.onload = function () { natural[abs] = im.naturalWidth ? { w: im.naturalWidth, h: im.naturalHeight } : "error"; };
      im.onerror = function () { natural[abs] = "error"; };
      im.src = abs;
    } catch (e) { natural[abs] = "error"; }
    return null;
  }
  function pictureSizes(win, doc, vp, ctx) {
    var out = [];
    Array.prototype.forEach.call(doc.querySelectorAll("img"), function (im) {
      if (inScene(im) || im.closest("button,a,.ias-brand-logo,.ias-brand-footer") || !visibleEl(im, win)) return;
      var r = im.getBoundingClientRect();
      if (r.width < 160 && r.height < 160) return; // icons, thumbnails
      var src = im.currentSrc || im.getAttribute("src") || "";
      var nw = im.naturalWidth, nh = im.naturalHeight;
      if (!(im.complete && nw)) { var ns = naturalSize(src, doc.baseURI); if (!ns) return; nw = ns.w; nh = ns.h; }
      if (!nw || !nh) return;
      var fit = win.getComputedStyle(im).objectFit;
      var sx = r.width / nw, sy = r.height / nh;
      var scale = fit === "contain" || fit === "scale-down" ? Math.min(sx, sy) : Math.max(sx, sy);
      out.push({ src: src, attr: im.getAttribute("src") || "", w: Math.round(r.width), h: Math.round(r.height), nw: nw, nh: nh, scale: scale, section: sectionRef(im, doc, ctx), alt: clip(im.getAttribute("alt") || "", 40) });
    });
    return out;
  }

  function colours(win, doc) {
    var hues = [];
    function add(c, w, where) {
      var rgb = parseRgb(c);
      if (!rgb || rgb.a < 0.4) return;
      var q = hsl(rgb);
      if (q.s < T.saturation || q.chroma < 0.18 || q.l < 0.12 || q.l > 0.9) return;
      hues.push({ h: q.h, w: w, hex: hex(rgb), where: where });
    }
    var all = doc.body ? doc.body.querySelectorAll("*") : [];
    for (var i = 0; i < all.length && i < 6000; i++) {
      var e = all[i];
      if (inScene(e) || /^(script|style|br|img|video|source|canvas|iframe)$/i.test(e.tagName)) continue;
      var r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      var cs = win.getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0 && !e.hasAttribute("data-anim") && !e.closest("[data-anim],[data-ias-a],[data-ias-anim]")) continue;
      var hasText = Array.prototype.some.call(e.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim(); });
      if (hasText) add(cs.color, 1, e.tagName.toLowerCase());
      var bg = parseRgb(cs.backgroundColor);
      if (bg && bg.a > 0.4) add(cs.backgroundColor, Math.min(6, (r.width * r.height) / 40000 + 1), "background");
      if (parseFloat(cs.borderLeftWidth) >= 2 && cs.borderLeftStyle !== "none") add(cs.borderLeftColor, 1, "border");
      if (parseFloat(cs.borderBottomWidth) >= 2 && cs.borderBottomStyle !== "none") add(cs.borderBottomColor, 1, "border");
      if (e instanceof win.SVGElement) { add(cs.fill, 1, "chart"); add(cs.stroke, 1, "chart"); }
      if (e.classList && (e.classList.contains("ias-pq") || e.classList.contains("ias-chapter"))) {
        try { add(win.getComputedStyle(e, "::before").color, 1, "quote mark"); } catch (er) {}
      }
    }
    var accent = "";
    [doc.querySelector("[data-ias-role='title-card']"), doc.querySelector(".ias-article"), doc.body, doc.documentElement].some(function (el) {
      if (!el) return false;
      accent = (win.getComputedStyle(el).getPropertyValue("--ias-accent") || "").trim();
      return !!accent;
    });
    return { hues: hues, accent: accent };
  }

  function legends(win, doc) {
    var out = [];
    Array.prototype.forEach.call(doc.querySelectorAll("[class*='legend' i],[id*='legend' i],[data-legend]"), function (el) {
      if (inScene(el) || el.tagName.toLowerCase() === "legend" || el.closest("fieldset,form") || !visibleEl(el, win)) return;
      if (out.some(function (o) { return o.el.contains(el); })) return;
      out.push({ el: el, text: clip(el.textContent, 50) });
    });
    return out.map(function (o) { return { text: o.text }; });
  }

  function space(win, doc, vp, ctx) {
    var ps = textBlocks(doc, win);
    var fonts = [], cpls = [], longParas = [], tight = 0, tightEx = null;
    ps.forEach(function (p) {
      var cs = win.getComputedStyle(p);
      var fs = parseFloat(cs.fontSize) || 16;
      fonts.push(fs);
      var lh = parseFloat(cs.lineHeight);
      if (!isFinite(lh)) lh = fs * 1.4;
      var r = p.getBoundingClientRect();
      var lines = Math.max(1, Math.round((r.height - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0)) / lh));
      var len = p.textContent.replace(/\s+/g, " ").trim().length;
      if (lines >= 3) cpls.push(len / (lines - 0.5));
      var w = words(p.textContent);
      if (w > T.longParaWords || (vp.id === "phone" && lines > 14)) longParas.push({ words: w, lines: lines, text: clip(p.textContent, 50), section: sectionRef(p, doc, ctx) });
      // gap to the next text block in the same container
      var nx = p.nextElementSibling;
      while (nx && !nx.textContent.trim()) nx = nx.nextElementSibling;
      if (nx && /^(p|ul|ol|h2|h3|h4|blockquote)$/i.test(nx.tagName) && visibleEl(nx, win)) {
        // layout boxes (offsetTop ignores the transforms of scroll animations such as fade-up)
        var gap = nx.offsetParent && nx.offsetParent === p.offsetParent ? nx.offsetTop - (p.offsetTop + p.offsetHeight) : nx.getBoundingClientRect().top - r.bottom;
        // gap < 0: a float (drop cap) overlaps the next block, not a spacing problem
        if (gap >= 0 && gap < Math.max(6, fs * 0.5)) { tight++; if (!tightEx) tightEx = { gap: Math.round(gap), text: clip(p.textContent, 40), section: sectionRef(p, doc, ctx) }; }
      }
    });
    // runs of text without a visual (reading order)
    var runMax = 0, run = 0, runStart = null, runBest = null;
    var items = Array.prototype.slice.call(doc.querySelectorAll(VISUAL_SEL + ",.article-content p,.article-content li"));
    items.forEach(function (el) {
      if (inScene(el)) return;
      var isVisual = el.matches(VISUAL_SEL) && !(el.matches("svg") && el.getBoundingClientRect().height < 80) && !(el.matches("img,svg") && el.closest("button,a") && el.getBoundingClientRect().height < 80);
      if (isVisual) { run = 0; runStart = null; return; }
      if (el.closest(VISUAL_SEL)) return;
      if (ps.indexOf(el) < 0) return;
      if (!runStart) runStart = el;
      run += words(el.textContent);
      if (run > runMax) { runMax = run; runBest = runStart; }
    });
    return {
      font: median(fonts), cpl: median(cpls), n: ps.length, longParas: longParas, tight: tight, tightEx: tightEx,
      runMax: runMax, runSection: runBest ? sectionRef(runBest, doc, ctx) : -1, runText: runBest ? clip(runBest.textContent, 40) : "",
    };
  }

  function closing(win, doc, vp, ctx) {
    var role = doc.querySelector("[data-ias-role='closing']");
    if (role) return { role: true, media: !!bigMedia(role, win, vp.h * 0.3), label: "Closing image" };
    var bl = blocks(doc).filter(function (b) { return visibleEl(b, win) || b.classList.contains("scene-spacer"); });
    var i = bl.length - 1;
    while (i > 0) {
      var b = bl[i];
      if (b.classList.contains("scene-spacer")) break;
      var hd = b.querySelector("h1,h2,h3,h4");
      var t = (hd && hd.textContent.trim()) || "";
      var small = !bigMedia(b, win, 80) && (BACKMATTER.test(t) || (!t && words(b.textContent) < 60 && b.querySelector("small,em")));
      if (!small) break;
      i--;
    }
    var last = bl[i];
    if (!last) return null;
    var hd2 = last.querySelector("h1,h2,h3");
    return {
      role: false,
      media: !!bigMedia(last, win, vp.h * 0.35),
      scene: last.classList.contains("scene-spacer"),
      label: hd2 && hd2.textContent.trim() ? "“" + clip(hd2.textContent, 40) + "”" : "the last section",
      section: sectionRef(last.querySelector("*") || last, doc, ctx),
      skipped: bl.length - 1 - i,
    };
  }

  function pullQuotes(win, doc) {
    var pq = Array.prototype.slice.call(doc.querySelectorAll("[data-ias-role='pull-quote'],.ias-pq,blockquote")).filter(function (el, i, arr) {
      if (inScene(el)) return false;
      return !arr.some(function (o) { return o !== el && o.contains(el); });
    });
    var total = 0;
    blocks(doc).forEach(function (b) {
      if (b.classList.contains("scene-spacer")) return;
      var hd = b.querySelector("h1,h2,h3");
      if (hd && BACKMATTER.test(hd.textContent.trim())) return;
      total += words(b.textContent);
    });
    // 3D captions are part of the story too
    Array.prototype.forEach.call(doc.querySelectorAll(".text-overlay"), function (o) { total += words(o.textContent); });
    return { n: pq.length, words: total };
  }

  function measure(win, doc, vp, ctx) {
    var hasScene = !!(ctx && ctx.subject && ctx.subject());
    var out = { vp: vp, opening: null, space: null };
    try { out.opening = opening(win, doc, vp, ctx, hasScene); } catch (e) { console.warn("[IAS.designCheck] opening", e); }
    try { out.space = space(win, doc, vp, ctx); } catch (e) { console.warn("[IAS.designCheck] space", e); }
    try { out.charts = charts(win, doc, vp, ctx); } catch (e) { console.warn("[IAS.designCheck] charts", e); }
    try { out.pictures = pictureSizes(win, doc, vp, ctx); } catch (e) { console.warn("[IAS.designCheck] pictures", e); }
    if (vp.id === "desktop" || vp.id === "phone") {
      try { out.closing = closing(win, doc, vp, ctx); } catch (e) { console.warn("[IAS.designCheck] closing", e); }
    }
    if (vp.id === "desktop") {
      try { out.colours = colours(win, doc); } catch (e) { console.warn("[IAS.designCheck] colours", e); }
      try { out.legends = legends(win, doc); } catch (e) { console.warn("[IAS.designCheck] legends", e); }
      try { out.pq = pullQuotes(win, doc); } catch (e) { console.warn("[IAS.designCheck] pq", e); }
    }
    return out;
  }

  /* ───────────────────── editor scene (3D charts, scale) ───────────────────── */
  function matColor(el) {
    var m = el.getAttribute("material");
    var c = m && (typeof m === "object" ? m.color : (String(m).match(/color:\s*([^;]+)/) || [])[1]);
    return c ? String(c).trim() : null;
  }
  // colours of data marks in the 3D scene: charts.js charts, and in a "data scene" (one with a
  // chart, legend, axis or gridlines) the repeated series primitives ("Car 1", "Car 2", …)
  function sceneChartColours() {
    var out = [];
    var sc = document.querySelector("a-scene");
    if (!sc) return out;
    sc.querySelectorAll("[data-ias-chart] [material]").forEach(function (el) { var c = matColor(el); if (c) out.push(c); });
    var prims = Array.prototype.slice.call(sc.querySelectorAll("[data-ias-primitive][data-ias-name]")).filter(function (el) { return !el.closest("[data-ias-chart]"); });
    var dataScene = prims.some(function (el) { return /legend|chart|gridline|axis|baseline/i.test(el.getAttribute("data-ias-name")); });
    if (!dataScene) return out;
    var groups = {};
    prims.forEach(function (el) {
      var key = el.getAttribute("data-ias-name").replace(/[\d.]+/g, "#").trim();
      if (/legend|swatch/i.test(key)) return;
      (groups[key] = groups[key] || []).push(el);
    });
    Object.keys(groups).forEach(function (k) {
      if (groups[k].length < 2) return;
      groups[k].forEach(function (el) { var c = matColor(el); if (c) out.push(c); });
    });
    return out;
  }
  // 3D charts from templates/charts.js that explain colours with a legend
  function sceneLegends() {
    var out = [];
    var sc = document.querySelector("a-scene");
    if (!sc) return out;
    sc.querySelectorAll("[data-ias-chart]").forEach(function (g) {
      var type = g.getAttribute("data-ias-chart");
      var info = g.__chart || {};
      var name = g.getAttribute("data-ias-name") || type;
      if (type === "seatBar" || type === "swingArrows") out.push({ type: type, name: name });
      else if (type === "waffle") {
        // a waffle with one category labels itself; more need the legend row
        var cols = {};
        g.querySelectorAll("[material]").forEach(function (el) { var m = el.getAttribute("material"); var c = m && m.color; if (c) cols[c] = 1; });
        if (Object.keys(cols).length > 3) out.push({ type: type, name: name });
      }
      void info;
    });
    // hand-built 3D legends (e.g. "Legend swatch" boxes in a template's chart)
    var sw = sc.querySelectorAll("[data-ias-primitive][data-ias-name]");
    var n = Array.prototype.filter.call(sw, function (el) { return /legend|swatch|key\b/i.test(el.getAttribute("data-ias-name")) && !el.closest("[data-ias-chart]"); }).length;
    if (n) out.push({ type: "legend", name: n + " legend swatch" + (n > 1 ? "es" : "") });
    return out;
  }
  function scaleCheck() {
    var S = IAS.scale, THREE = window.THREE;
    if (!S || !THREE || S.hasReference()) return null;
    var best = null, bestM = 0;
    S._sceneObjects().forEach(function (el) {
      if (el.closest("[data-ias-chart]") || el.hasAttribute("data-ias-chart")) return;
      if (el.hasAttribute("gaussian-splatting") && !el.hasAttribute("data-ias-name")) { /* scans count too */ }
      var b = S._boxOf(el);
      if (!b || S._isGround(el, b)) return;
      var s = b.getSize(new THREE.Vector3());
      var m = Math.max(s.x, s.y, s.z);
      if (m > 5000) return;
      if (m > bestM) { bestM = m; best = el; }
    });
    if (!best || bestM < T.bigObjectM) return null;
    return { el: best, size: bestM, name: best.getAttribute("data-ias-name") || best.id || "the main object" };
  }

  /* ───────────────────── turning measurements into issues ───────────────────── */
  function px(v) { return String(Math.round(v * 10) / 10); }
  function where(label, section) { var w = { label: "Design · " + label }; if (section != null && section >= 0) w.section = section; return w; }
  function iss(o) { o.check = o.check || "design"; o.ext = EXT; return o; }
  function callFirst(obj, names, args) {
    if (!obj) return false;
    for (var i = 0; i < names.length; i++) if (typeof obj[names[i]] === "function") { try { var r = obj[names[i]].apply(obj, args || []); return r === undefined ? true : r; } catch (e) { console.warn("[IAS.designCheck]", names[i], e); return false; } }
    return false;
  }
  function hasFn(obj, names) { return !!obj && names.some(function (n) { return typeof obj[n] === "function"; }); }
  // IAS.articleDesign (ias-design.js): setTitleCard(mode), addClosing(), setAccent(hex)
  var AD_TITLE = ["setTitleCard"];
  var AD_CLOSING = ["addClosing"];
  var AD_ACCENT = ["setAccent"];

  function checks(frames, ctx) {
    var out = [];
    var by = {};
    frames.forEach(function (m) { if (m && m.ext && m.ext[EXT]) by[m.vp.id] = m.ext[EXT]; });
    var ph = by.phone, dk = by.desktop;
    lastMeasures = by;
    var D = design();
    var AD = IAS.articleDesign;

    // 1. opening screen
    var opP = ph && ph.opening, opD = dk && dk.opening;
    if (opP || opD) {
      var cover = Math.max(opP ? opP.cover : 0, opD ? opD.cover : 0);
      var tcMedia = D && D.titleCard && D.titleCard.enabled && D.titleCard.hasMedia;
      var chartLead = !!((opP && opP.chartLead) || (opD && opD.chartLead)); // C2: a data story may open on its chart
      if (cover < T.openingCover && !tcMedia && !chartLead) {
        var canTitle = hasFn(AD, AD_TITLE) && !(D && D.titleCard && D.titleCard.enabled);
        out.push(iss({
          id: "design-opening-visual", severity: "warning",
          title: "The start of the article has no big picture",
          detail: "Pictures " + (IAS.check && IAS.check.is2D && IAS.check.is2D() ? "or a chart " : "or the 3D scene ") + "fill only " + Math.round(cover * 100) + "% of the first screen (phone " + (opP ? Math.round(opP.cover * 100) : "–") + "%, desktop " + (opD ? Math.round(opD.cover * 100) : "–") + "%). Readers decide in a few seconds: start with a strong picture" + (IAS.check && IAS.check.is2D && IAS.check.is2D() ? " or your chart" : " or the scene") + ", with the headline on top of it or right under it.",
          where: where("Opening screen", 0),
          fix: canTitle ? { label: "Turn on title card", safe: false, kind: "ext", ext: EXT, action: "titleCard" } : undefined,
        }));
      } else if (!tcMedia && !chartLead && opP && opD && Math.min(opP.cover, opD.cover) < 0.3) {
        var weakOn = opP.cover < opD.cover ? "a phone" : "desktop";
        out.push(iss({
          id: "design-opening-visual", severity: "info",
          title: "Opening picture is small on " + weakOn,
          detail: "It fills " + Math.round(Math.min(opP.cover, opD.cover) * 100) + "% of the first screen on " + weakOn + " (" + Math.round(Math.max(opP.cover, opD.cover) * 100) + "% on the other). A crop that suits both, or the 3D scene behind the headline, opens stronger.",
          where: where("Opening screen", 0),
        }));
      }
      var hl = (opP && opP.headline) || (opD && opD.headline);
      if (hl) {
        if (hl.words > T.headlineWords) out.push(iss({ id: "design-opening-headline", severity: "warning", title: "Headline is long (" + hl.words + " words)", detail: "“" + clip(hl.text, 90) + "” — headlines over ~" + T.headlineWords + " words lose the reader on the first screen. Keep it short and put the detail in the one-line summary under it.", where: where("Opening screen · headline", hl.section) }));
        else if (opP && opP.headline && opP.headline.lines > T.headlineLines) out.push(iss({ id: "design-opening-headline", severity: "warning", title: "Headline wraps to " + opP.headline.lines + " lines on a phone", detail: "“" + clip(hl.text, 90) + "” — keep the opening headline to " + T.headlineLines + " lines at 390 px (shorter words or a smaller title size).", where: where("Opening screen · headline", hl.section) }));
      } else {
        out.push(iss({ id: "design-opening-headline", severity: "warning", title: "No headline on the opening screen", detail: "The first section has no heading. Start with a headline (Title step or a heading in the first section).", where: where("Opening screen", 0) }));
      }
      var dek = (opP && opP.dek) || (opD && opD.dek);
      if (!dek) out.push(iss({ id: "design-opening-dek", severity: "info", title: "No one-line summary (dek) under the headline", detail: "One sentence that says what the story is about and why it matters helps readers decide to scroll.", where: where("Opening screen", 0) }));
      else if (dek.words > T.dekWords) out.push(iss({ id: "design-opening-dek", severity: "warning", title: "The summary under the headline is long (" + dek.words + " words)", detail: "“" + clip(dek.text, 80) + "” — keep the dek to one sentence of about " + T.dekWords + " words or fewer.", where: where("Opening screen · dek", 0) }));
    }

    // 2. colours
    if (dk && dk.colours) {
      var hs = dk.colours.hues.slice();
      sceneChartColours().forEach(function (c) { var rgb = parseRgb(c); if (!rgb) return; var q = hsl(rgb); if (q.s >= T.saturation && q.chroma >= 0.18 && q.l >= 0.12 && q.l <= 0.9) hs.push({ h: q.h, w: 1, hex: hex(rgb), where: "3D chart" }); });
      // cluster hues (circular), keep clusters that matter (≥ 2 uses or a big background)
      hs.sort(function (a, b) { return a.h - b.h; });
      var cl = [];
      hs.forEach(function (x) {
        var c = cl[cl.length - 1];
        if (c && x.h - c.hi <= T.hueGap) { c.hi = x.h; c.w += x.w; c.items.push(x); }
        else cl.push({ lo: x.h, hi: x.h, w: x.w, items: [x] });
      });
      if (cl.length > 1 && cl[0].lo + 360 - cl[cl.length - 1].hi <= T.hueGap) { var l0 = cl.pop(); cl[0].w += l0.w; cl[0].items = l0.items.concat(cl[0].items); }
      cl = cl.filter(function (c) { return c.w >= 2; });
      if (cl.length >= T.huesInfo) {
        var names = cl.sort(function (a, b) { return b.w - a.w; }).map(function (c) {
          var top = c.items.slice().sort(function (a, b) { return b.w - a.w; })[0];
          var srcs = {}; c.items.forEach(function (it) { srcs[/^(p|span|a|strong|em|h\d|li|div|small|mark|figcaption|b|i)$/.test(it.where) ? "text" : it.where] = 1; });
          return hueName(top.h) + " " + top.hex + " (" + Object.keys(srcs).slice(0, 3).join(", ") + ")";
        });
        var canAcc = hasFn(AD, AD_ACCENT) && !(D && D.accentSource === "article");
        var topHex = cl[0].items.slice().sort(function (a, b) { return b.w - a.w; })[0].hex;
        out.push(iss({
          id: "design-colours", severity: cl.length >= T.huesWarn ? "warning" : "info",
          title: cl.length + " different accent colours on the page",
          detail: "Found " + names.join("; ") + ". Calm articles use neutrals plus ONE accent colour" + (dk.colours.accent ? " (your accent: " + dk.colours.accent + ")" : "") + "; in charts, grey for context and the accent for the thing that matters.",
          where: where("Whole article"),
          fix: canAcc ? { label: "Use one accent colour", safe: false, kind: "ext", ext: EXT, action: "accent", color: (D && D.accent) || topHex } : undefined,
        }));
      }
    }

    // 3. legends
    var lg = ((dk && dk.legends) || []).map(function (x) { return "legend “" + x.text + "”"; })
      .concat(sceneLegends().map(function (x) { return (x.type === "legend" ? "3D chart legend (" + x.name + ")" : "3D " + x.type.replace(/([A-Z])/g, " $1").toLowerCase() + " chart “" + clip(x.name.replace(/^Chart:\s*/, ""), 40) + "”"); }));
    if (lg.length) out.push(iss({ id: "design-legend", severity: "info", title: "Chart" + (lg.length > 1 ? "s use" : " uses") + " a colour legend", detail: "Readers have to look back and forth between the legend and the chart: " + lg.slice(0, 3).join(", ") + (lg.length > 3 ? " and " + (lg.length - 3) + " more" : "") + ". Write the names directly on the lines or bars instead (like the line chart’s end labels).", where: where("Charts") }));

    // 4. breathing room
    var spP = ph && ph.space, spD = dk && dk.space;
    if (spD && spD.n) {
      if (spD.font && spD.font < T.bodyPx) out.push(iss({ id: "design-space-font", severity: "info", title: "Body text is small (" + px(spD.font) + " px on desktop" + (spP && spP.font ? ", " + px(spP.font) + " px on a phone" : "") + ")", detail: "Long reads are calmer at " + T.bodyPx + "–20 px with generous line spacing.", where: where("Body text") }));
      if (spD.cpl && spD.cpl > T.cplMax) out.push(iss({ id: "design-space-measure", severity: "warning", title: "Lines are long (~" + Math.round(spD.cpl) + " characters on desktop)", detail: "Lines over ~" + T.cplMax + " characters are tiring to follow; aim for 45–75 (Publish › Look › Text width: Standard or Narrow, or bigger text).", where: where("Body text") }));
      else if (spD.cpl && spD.cpl < T.cplMin) out.push(iss({ id: "design-space-measure", severity: "info", title: "Lines are short (~" + Math.round(spD.cpl) + " characters on desktop)", detail: "Lines under ~" + T.cplMin + " characters break the rhythm of reading on a big screen; aim for 45–75 (Publish › Look › Text width).", where: where("Body text") }));
    }
    var tight = Math.max(spP ? spP.tight : 0, spD ? spD.tight : 0);
    var tEx = (spP && spP.tightEx) || (spD && spD.tightEx);
    if (tight && tEx) out.push(iss({ id: "design-space-gaps", severity: "info", title: tight + " paragraph" + (tight > 1 ? "s sit" : " sits") + " too close to the next block", detail: "e.g. after “" + tEx.text + "” the gap is " + tEx.gap + " px. Give text room: about half a line or more between paragraphs.", where: where(tEx.section >= 0 ? "Section " + (tEx.section + 1) : "Article", tEx.section) }));
    var lp = (spP && spP.longParas) || [];
    if (lp.length) out.push(iss({ id: "design-space-wall", severity: "info", title: lp.length + " very long paragraph" + (lp.length > 1 ? "s" : ""), detail: "e.g. “" + lp[0].text + "” (" + lp[0].words + " words, " + lp[0].lines + " lines on a phone). Split paragraphs over ~" + T.longParaWords + " words.", where: where(lp[0].section >= 0 ? "Section " + (lp[0].section + 1) : "Article", lp[0].section) }));
    var sp = spD || spP;
    if (sp && sp.runMax > T.runWords) out.push(iss({ id: "design-space-run", severity: "info", title: "Wall of text: " + sp.runMax + " words without a picture", detail: "From “" + sp.runText + "” readers get no picture, chart, quote or scene for " + sp.runMax + " words. Break it up every ~" + T.runWords + " words.", where: where(sp.runSection >= 0 ? "Section " + (sp.runSection + 1) : "Article", sp.runSection) }));

    // 5. closing
    var cP = ph && ph.closing, cD = dk && dk.closing;
    var dClosing = D && D.closing && D.closing.present ? D.closing : null;
    var closingOk = dClosing ? dClosing.media && dClosing.media !== "none" : (cD && (cD.media || cD.scene)) || (cP && (cP.media || cP.scene));
    if (!closingOk && (cP || cD)) {
      var c0 = cD || cP;
      var canClose = hasFn(AD, AD_CLOSING) && !dClosing;
      if (dClosing) c0 = { role: true, label: "Closing", section: -1 };
      out.push(iss({ id: "design-closing", severity: "info", title: "No closing image", detail: (c0.role ? "The closing slot has no picture yet." : "The story ends on text (" + c0.label + (c0.skipped ? ", before the notes/credits" : "") + ").") + " End on a big picture or the 3D scene so the article lands.", where: where("End of the article", c0.section), fix: canClose ? { label: "Add closing image", safe: false, kind: "ext", ext: EXT, action: "closing" } : undefined }));
    }

    // 6. pull quotes
    var pq = dk && dk.pq;
    if (pq) {
      if (pq.words > T.pqLongWords && pq.n === 0) out.push(iss({ id: "design-pullquote", severity: "info", title: "Long article (" + pq.words + " words) without a pull quote", detail: "One strong quote set large gives the eye a rest and a reason to keep reading (Write › section layout “Pull quote”).", where: where("Whole article"), fix: hasFn(IAS.articleDesign, ["addPullQuote"]) ? { label: "Add a pull quote section", safe: false, kind: "ext", ext: EXT, action: "pullQuote" } : undefined }));
      else if (pq.n >= 2 && pq.n > Math.max(1, Math.ceil(pq.words / T.wordsPerPq))) out.push(iss({ id: "design-pullquote", severity: "warning", title: "Too many pull quotes (" + pq.n + " in " + pq.words + " words)", detail: "More than one per ~" + T.wordsPerPq + " words and they stop standing out. Keep the strongest.", where: where("Whole article") }));
    }

    // 6b. charts on a phone (C2): labels cut off, tiny text
    ((ph && ph.charts) || []).forEach(function (c) {
      var wh = where(c.section >= 0 ? "Section " + secNo(c.section) + " · chart" : "Chart", c.section);
      var name = c.title ? "“" + c.title + "”" : "A chart";
      if (c.cut.length) out.push(iss({ id: "design-chart-cut-" + c.n, check: "chart", severity: "warning",
        title: "Chart labels are cut off on a phone",
        detail: name + ": " + c.cut.slice(0, 3).map(function (t) { return "“" + t + "”"; }).join(", ") + (c.cut.length > 3 ? " and " + (c.cut.length - 3) + " more" : "") + ". Readers can't tell which bar is which. Use shorter labels (for example “Riverside” instead of “Riverside Elementary”).",
        where: wh }));
      if (c.minFs != null && c.minFs < T.chartPx) out.push(iss({ id: "design-chart-small-" + c.n, check: "chart", severity: "warning",
        title: "Chart text is tiny on a phone (" + px(c.minFs) + " px)",
        detail: name + ": the smallest words are " + px(c.minFs) + " px on a 390 px wide phone; " + T.chartPx + " px or more is readable. Fewer bars or shorter labels give the text more room.",
        where: wh }));
    });
    // 6c. pictures shown larger than their pixels (B5)
    var big = {};
    [ph, dk].forEach(function (m) {
      ((m && m.pictures) || []).forEach(function (p) {
        if (p.scale <= T.upscale) return;
        var k = p.attr || p.src, was = big[k];
        if (!was || p.scale > was.scale) big[k] = Object.assign({ on: m === ph ? "a phone" : "desktop" }, p);
      });
    });
    Object.keys(big).forEach(function (k, n) {
      var p = big[k];
      var need = Math.ceil((p.nw * p.scale * 1.5) / 100) * 100; // sharp on most screens
      out.push(iss({ id: "design-picture-size-" + n, check: "picture-size", severity: "warning",
        title: "A picture is shown larger than its size",
        detail: (p.alt ? "“" + p.alt + "”: " : "") + p.nw + " × " + p.nh + " px, shown " + (p.scale >= 1.95 ? "about " + Math.round(p.scale * 10) / 10 + " times its size" : Math.round((p.scale - 1) * 100) + "% larger than its size") + " on " + p.on + ", so it looks soft. Use a bigger file (about " + need + " px wide or more).",
        where: where(p.section >= 0 ? "Section " + secNo(p.section) + " · picture" : "Picture", p.section),
        picture: { src: p.attr || p.src, section: p.section, nw: p.nw, nh: p.nh, scale: p.scale, on: p.on, need: need } }));
    });

    // 7. scale
    var sc = null;
    try { sc = scaleCheck(); } catch (e) {}
    if (sc) out.push(iss({ id: "design-scale", severity: "info", title: "No familiar object for scale", detail: "“" + clip(sc.name, 40) + "” is about " + (sc.size >= 100 ? Math.round(sc.size) : sc.size.toFixed(1)) + " m across, but nothing readers know (a person, car, bus) stands next to it. Add something for scale (Scene › On the stage).", where: where("3D scene"), fix: { label: "Add " + scaleKind(sc.size).label + " for scale", safe: false, kind: "ext", ext: EXT, action: "scale", target: sc.el, kind2: scaleKind(sc.size).id } }));

    return out;
  }

  // something that stays visible next to an object of this size (metres)
  function scaleKind(m) {
    return m > 150 ? { id: "football", label: "a football field" } : m > 30 ? { id: "bus", label: "a school bus" } : m > 12 ? { id: "car", label: "a car" } : { id: "person", label: "a person" };
  }
  function fix(it) {
    var f = it.fix || {};
    var AD = IAS.articleDesign;
    switch (f.action) {
      case "scale":
        if (!IAS.scale) return false;
        return IAS.scale.add(f.kind2 || "person", { target: f.target && f.target.isConnected ? f.target : null }).then(function (r) { return !!(r && r.ok); });
      case "titleCard": return !!callFirst(AD, AD_TITLE, ["overlay"]);
      case "closing": { var ci = callFirst(AD, AD_CLOSING, [{}]); return ci !== false && ci !== null && ci !== -1; }
      case "pullQuote": { var pi = callFirst(AD, ["addPullQuote"], [{}]); return pi !== false && pi !== null && pi !== -1; }
      case "accent": return !!callFirst(AD, AD_ACCENT, [f.color, "One accent colour"]);
    }
    return false;
  }
  function show(it) {
    if (it.id === "design-scale") { if (IAS.scale) IAS.scale.openPanel(); return true; }
    return false; // default: the layout check shows the section / preview
  }

  var lastIssues = [], lastMeasures = null;
  function register() {
    if (!IAS.layoutCheck || typeof IAS.layoutCheck.register !== "function") return false;
    IAS.layoutCheck.register({
      id: EXT,
      measure: measure,
      checks: function (frames, ctx) { lastIssues = checks(frames, ctx); return lastIssues; },
      fix: fix,
      show: show,
    });
    return true;
  }
  (function again(n) { if (!register() && n < 40) setTimeout(function () { again(n + 1); }, 250); })(0);

  IAS.designCheck = {
    thresholds: T,
    issues: function () { return lastIssues.slice(); },
    naturalSize: naturalSize, // (src) -> {w, h} once loaded (starts loading on the first call)
    _measure: measure,
    _sceneColours: sceneChartColours,
    _lastMeasures: function () { return lastMeasures; },
    _checks: checks,
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-scale.js ===== */
try {
/* Interactive Article Studio - "Add something for scale" (editor only, plain JS).
 *
 * Readers can't judge the size of an unfamiliar thing (a crater, a ship, a new building) unless
 * something they know stands next to it. This adds a familiar object at TRUE size, on the ground,
 * next to the selected object (or the middle of the scene), with an optional 3D label.
 *
 *   IAS.scale.kinds                       [{id, label, size, ...}]
 *   IAS.scale.add(kind, {label, target})  Promise<{ok, summary, el}>  (one undo step)
 *   IAS.scale.hasReference()              true when the scene already has a person/vehicle/known object
 *   IAS.scale.openPanel()                 Scene › 3D & pictures, scrolled to the block
 *
 * Models come from assets/library/manifest.json (person-*, car-sedan, bus; they are already in
 * metres, base on y=0). The football field and basketball court are built from primitives.
 * Also registers the "Ask the studio" action add_scale_reference (IAS.assistant.actions).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.scale) return;

  var KINDS = [
    { id: "person", label: "Person", sizeText: "1.75 m", lib: "person-man", alt: ["person-man-a", "person-worker"], height: 1.75 },
    { id: "car", label: "Car", sizeText: "4.5 m long", lib: "car-sedan", length: 4.5 },
    { id: "bus", label: "School bus", sizeText: "12 m long", lib: "bus", length: 12, tint: "#f4c21c" },
    { id: "football", label: "Football field", sizeText: "110 × 49 m", build: "football", w: 48.8, l: 109.7 },
    { id: "basketball", label: "Basketball court", sizeText: "28.7 × 15.2 m", build: "basketball", w: 15.24, l: 28.65 },
  ];
  // things a reader already knows the size of (used by the design check too)
  var KNOWN_RE = /assets\/library\/(people|vehicles)\/|person|people|human|car-|sedan|taxi|bus\b|bus\.glb|truck|van\b|bicycle|tram/i;

  function kind(id) {
    id = String(id || "").toLowerCase();
    var alias = { man: "person", woman: "person", human: "person", people: "person", vehicle: "car", "school bus": "bus", "football field": "football", "american football": "football", field: "football", pitch: "football", court: "basketball", "basketball court": "basketball" };
    id = alias[id] || id;
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].id === id) return KINDS[i];
    return null;
  }
  function sceneEl() { return document.querySelector("a-scene"); }
  function api() {
    if (!IAS.templates || !IAS.templates.makeApi) throw new Error("The studio is still starting.");
    return IAS.templates.makeApi("scale");
  }
  function toast(msg, kindName) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kindName || "info" }); } catch (e) {}
    try { if (typeof window.showNotification === "function") window.showNotification(msg, kindName || "info"); } catch (e) {}
  }
  function changed() {
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "scale" } })); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
  }

  /* ── where to put it ── */
  function selectedEl() {
    var ed = window.__activeEditor;
    var sel = ed && ed.selectedEntities;
    var el = sel && sel.length ? sel[0] && sel[0].el : null;
    return el && el.object3D ? el : null;
  }
  function boxOf(el) {
    var THREE = window.THREE;
    if (!THREE || !el || !el.object3D) return null;
    try {
      el.object3D.updateMatrixWorld(true);
      var b = new THREE.Box3().setFromObject(el.object3D);
      if (b.isEmpty() || !isFinite(b.min.x) || !isFinite(b.max.x)) return null;
      return b;
    } catch (e) { return null; }
  }
  // the scene's objects (not lights, sky, cameras, annotations, huge ground planes)
  function sceneObjects() {
    var sc = sceneEl();
    if (!sc) return [];
    var out = [];
    sc.querySelectorAll("[gltf-model],[gaussian-splatting],[data-ias-primitive],[data-ias-image]").forEach(function (el) {
      if (el.closest("[data-ias-scale]")) return;
      var p = el.parentElement;
      // only top-level objects (children of groups are measured through the group)
      while (p && p !== sc) { if (p.hasAttribute("data-ias-primitive") || p.hasAttribute("gltf-model")) return; p = p.parentElement; }
      out.push(el);
    });
    return out;
  }
  function isGround(el, b) {
    var THREE = window.THREE;
    var s = b.getSize(new THREE.Vector3());
    var name = (el.getAttribute("data-ias-name") || el.id || "").toLowerCase();
    return (s.y < 0.6 && Math.max(s.x, s.z) > 30) || /ground|floor|terrain|water|sea|ocean|grass plane|base plate/.test(name);
  }
  function groundY() {
    // top of the widest flat object (a ground plane) under the scene, else 0
    var THREE = window.THREE, y = null;
    if (!THREE) return 0;
    sceneObjects().forEach(function (el) {
      var b = boxOf(el);
      if (!b || !isGround(el, b)) return;
      if (y === null || b.max.y > y) y = b.max.y;
    });
    return y === null ? 0 : Math.min(y, 5);
  }
  function camPos() {
    var THREE = window.THREE, sc = sceneEl();
    try { if (sc && sc.camera) return sc.camera.getWorldPosition(new THREE.Vector3()); } catch (e) {}
    return new THREE.Vector3(0, 1.6, 5);
  }
  function camDir() {
    var THREE = window.THREE, sc = sceneEl();
    var d = new THREE.Vector3(0, 0, -1);
    try { if (sc && sc.camera) sc.camera.getWorldDirection(d); } catch (e) {}
    d.y = 0;
    if (d.lengthSq() < 1e-6) d.set(0, 0, -1);
    return d.normalize();
  }
  // height of the surface under (x, z): first mesh hit straight down (not sky, labels or scale refs)
  function surfaceY(x, z, fromY, fallback) {
    var THREE = window.THREE, sc = sceneEl();
    if (!THREE || !sc || !sc.object3D) return fallback;
    try {
      var rc = new THREE.Raycaster(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0), 0, fromY + 1000);
      var hits = rc.intersectObject(sc.object3D, true);
      for (var i = 0; i < hits.length; i++) {
        var o = hits[i].object, skip = false;
        if (!o.isMesh || o.visible === false) continue;
        for (var q = o; q; q = q.parent) {
          var el = q.el;
          if (q.visible === false || (el && (el.tagName === "A-SKY" || el.hasAttribute("data-ias-scale") || /^annotation-/.test(el.id || "") || el.tagName === "A-TROIKA-TEXT" || el.hasAttribute("ias-billboard")))) { skip = true; break; }
        }
        if (skip) continue;
        // only ground-like surfaces (a ground plane, terrain): not a roof or a tree top
        var top = null;
        for (var q2 = o; q2; q2 = q2.parent) if (q2.el && q2.el.hasAttribute && (q2.el.hasAttribute("gltf-model") || q2.el.hasAttribute("data-ias-primitive"))) top = q2.el;
        var tb = top ? boxOf(top) : null;
        if (top && tb && isGround(top, tb)) return hits[i].point.y;
      }
    } catch (e) {}
    return fallback;
  }
  // the biggest object in the scene (what a reader would want to compare against)
  function biggest() {
    var THREE = window.THREE, best = null, bestM = 0;
    if (!THREE) return null;
    sceneObjects().forEach(function (el) {
      if (el.closest("[data-ias-chart]")) return;
      var b = boxOf(el);
      if (!b || isGround(el, b)) return;
      var sz = b.getSize(new THREE.Vector3());
      var m = Math.max(sz.x, sz.y, sz.z);
      if (m < 5000 && m > bestM) { bestM = m; best = el; }
    });
    return best;
  }
  // step sideways until the spot is clear of earlier scale references
  function free(x, z, side, foot) {
    var THREE = window.THREE, sc = sceneEl();
    var refs = sc ? Array.prototype.slice.call(sc.querySelectorAll("[data-ias-scale]")).map(boxOf).filter(Boolean) : [];
    var r = foot / 2 + 0.3;
    for (var i = 0; i < 12; i++) {
      var hit = refs.filter(function (b) { return x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z; })[0];
      if (!hit) break;
      var sz = hit.getSize(new THREE.Vector3());
      var step = Math.max(sz.x, sz.z) / 2 + r + 0.3;
      x += side.x * step; z += side.z * step;
    }
    return { x: x, z: z };
  }
  // the object nearest the middle of the camera view (within 60°)
  function inView() {
    var THREE = window.THREE, cam = camPos(), sc = sceneEl(), fwd = new THREE.Vector3(0, 0, -1);
    try { sc.camera.getWorldDirection(fwd); } catch (e) {}
    var best = null, bestA = Math.PI / 3;
    sceneObjects().forEach(function (el) {
      if (el.closest("[data-ias-chart]") || el.hasAttribute("data-ias-scale")) return;
      var b = boxOf(el);
      if (!b || isGround(el, b)) return;
      var sz = b.getSize(new THREE.Vector3());
      if (Math.max(sz.x, sz.y, sz.z) > 2000) return;
      var v = b.getCenter(new THREE.Vector3()).sub(cam);
      var dist = v.length();
      if (dist < 1e-3) return;
      var ang = v.angleTo(fwd) + dist / 5000; // ties: the nearer one
      if (ang < bestA) { bestA = ang; best = el; }
    });
    return best;
  }
  function yawTo(dx, dz) { return (Math.atan2(dx, dz) * 180) / Math.PI; }
  function placement(k, target) {
    var THREE = window.THREE;
    var sel = selectedEl();
    var el = target || sel || inView(); // nothing selected: the object the camera looks at
    var b = el ? boxOf(el) : null;
    var label = el ? (el.getAttribute("data-ias-name") || el.id || "the selected object") : "the camera view";
    var foot = k.build ? Math.max(k.w, k.l) : (k.length || 0.6);
    var cam = camPos();
    if (b) {
      var c = b.getCenter(new THREE.Vector3());
      var size = b.getSize(new THREE.Vector3());
      // stand it on the camera's side of the object, turned 35° off the line of sight so it doesn't hide it
      var dir = new THREE.Vector3(cam.x - c.x, 0, cam.z - c.z);
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (35 * Math.PI) / 180);
      var r = Math.max(size.x, size.z) / 2;
      var gap = Math.max(0.6, foot * 0.15);
      var d = r + gap + (k.build ? Math.min(k.w, k.l) / 2 : foot / 2);
      var x = c.x + dir.x * d, z = c.z + dir.z * d;
      var side = new THREE.Vector3(-dir.z, 0, dir.x);
      var p = free(x, z, side, foot);
      return { x: p.x, y: surfaceY(p.x, p.z, b.max.y + 50, b.min.y), z: p.z, near: label, yaw: yawTo(cam.x - p.x, cam.z - p.z) };
    }
    // empty scene: in front of the camera, far enough to see it whole
    var f = camDir(), dist = Math.max(4, foot * 1.4);
    var q = free(cam.x + f.x * dist, cam.z + f.z * dist, new THREE.Vector3(-f.z, 0, f.x), foot);
    return { x: q.x, y: surfaceY(q.x, q.z, cam.y + 50, groundY()), z: q.z, near: label, yaw: yawTo(cam.x - q.x, cam.z - q.z) };
  }

  /* ── builders ── */
  function flat(a, parent, w, l, x, z, y, color, name) {
    return a.addPrimitive("plane", { parent: parent, width: w, height: l, position: [x, y, z], rotation: [-90, 0, 0], color: color, roughness: 1, name: name, flat: true });
  }
  // American football field: 100 yd + two 10 yd end zones (109.7 × 48.8 m), yard lines every 5 yd
  function buildFootball(a, g) {
    var Y = 0.4572, W = 48.8, L = 109.7, ez = 10 * Y;
    flat(a, g, W + 4, L + 4, 0, 0, 0.02, "#4f8a3a", "Field surround");
    flat(a, g, W, L, 0, 0, 0.04, "#5f9e44", "Playing field");
    flat(a, g, W, ez, 0, -L / 2 + ez / 2, 0.06, "#2e6e9e", "End zone");
    flat(a, g, W, ez, 0, L / 2 - ez / 2, 0.06, "#b8402e", "End zone");
    for (var yd = 0; yd <= 100; yd += 5) {
      var z = -L / 2 + ez + yd * Y;
      flat(a, g, W, yd % 10 === 0 ? 0.2 : 0.12, 0, z, 0.08, "#ffffff", null);
    }
    // sidelines
    flat(a, g, 0.2, L, -W / 2, 0, 0.08, "#ffffff", null);
    flat(a, g, 0.2, L, W / 2, 0, 0.08, "#ffffff", null);
    // goal posts (simple)
    [-1, 1].forEach(function (s) {
      var zz = s * (L / 2);
      a.addPrimitive("cylinder", { parent: g, radius: 0.08, height: 3.05, position: [0, 1.52, zz], color: "#f2d23c" });
      a.addPrimitive("box", { parent: g, width: 5.64, height: 0.12, depth: 0.12, position: [0, 3.05, zz], color: "#f2d23c" });
      a.addPrimitive("cylinder", { parent: g, radius: 0.06, height: 6, position: [-2.82, 6.05, zz], color: "#f2d23c" });
      a.addPrimitive("cylinder", { parent: g, radius: 0.06, height: 6, position: [2.82, 6.05, zz], color: "#f2d23c" });
    });
    return 3.05 + 6;
  }
  // NBA court 28.65 × 15.24 m
  function buildBasketball(a, g) {
    var W = 15.24, L = 28.65, line = "#ffffff";
    flat(a, g, W + 2, L + 2, 0, 0, 0.02, "#8c5a34", "Court surround");
    flat(a, g, W, L, 0, 0, 0.04, "#d9a066", "Court");
    flat(a, g, W, 0.05, 0, 0, 0.08, line, null);
    flat(a, g, 0.05, L, -W / 2, 0, 0.08, line, null);
    flat(a, g, 0.05, L, W / 2, 0, 0.08, line, null);
    flat(a, g, W, 0.05, 0, -L / 2, 0.08, line, null);
    flat(a, g, W, 0.05, 0, L / 2, 0.08, line, null);
    a.addPrimitive("ring", { parent: g, radiusInner: 1.78, radiusOuter: 1.83, position: [0, 0.08, 0], rotation: [-90, 0, 0], color: line, flat: true });
    [-1, 1].forEach(function (s) {
      var zb = s * (L / 2);
      // the key (paint)
      flat(a, g, 4.88, 5.79, 0, zb - s * 2.895, 0.06, "#b5502c", "Key");
      // three-point arc (half ring facing the court)
      a.addPrimitive("ring", { parent: g, radiusInner: 7.2, radiusOuter: 7.25, position: [0, 0.08, zb - s * 1.6], rotation: [-90, 0, s > 0 ? 0 : 180], geometry: { thetaStart: 22, thetaLength: 136 }, color: line, flat: true });
      // hoop
      a.addPrimitive("box", { parent: g, width: 1.83, height: 1.07, depth: 0.05, position: [0, 3.35, zb - s * 1.2], color: "#ffffff" });
      a.addPrimitive("torus", { parent: g, radius: 0.23, radiusTubular: 0.02, position: [0, 3.05, zb - s * 1.6], rotation: [90, 0, 0], color: "#e0572a" });
      a.addPrimitive("cylinder", { parent: g, radius: 0.08, height: 3.9, position: [0, 1.95, zb + s * 0.3], color: "#555555" });
    });
    return 3.9;
  }

  /* ── add ── */
  var busy = false;
  async function add(kindId, opts) {
    opts = opts || {};
    var k = kind(kindId);
    if (!k) return { ok: false, error: 'Unknown scale reference "' + kindId + '". Use person, car, bus, football or basketball.' };
    if (busy) return { ok: false, error: "Still adding the last one." };
    if (IAS.auth && IAS.auth.can && !IAS.auth.can("editScene")) return { ok: false, error: "Your role can't change the 3D scene." };
    if (!sceneEl()) return { ok: false, error: "No 3D scene." };
    busy = true;
    var H = IAS.history;
    var from = -1;
    try { if (H && H.state) { if (H.flush) H.flush(); from = H.state().index; } } catch (e) {}
    var el = null, top = 2;
    try {
      var a = api();
      var at = placement(k, opts.target);
      var name = k.label + " (for scale)";
      if (k.lib) {
        try { if (IAS.templates.libraryReady) await IAS.templates.libraryReady(); } catch (e) {}
        var lib = IAS.templates.library ? IAS.templates.library() : [];
        var ids = [k.lib].concat(k.alt || []);
        var m = null;
        for (var i = 0; i < ids.length && !m; i++) m = lib.filter(function (x) { return x.id === ids[i]; })[0] || null;
        var url = m ? m.file : "lib:" + k.lib;
        // library models are normalised to metres; fit only when sizeMeters disagrees with the real size
        var fit = null;
        if (m && m.sizeMeters) {
          var sm = m.sizeMeters;
          if (k.height && Math.abs(sm[1] - k.height) > 0.1) fit = null; // heights 1.68–1.75 are fine
          if (k.length && Math.abs(Math.max(sm[0], sm[2]) - k.length) > k.length * 0.12) fit = k.length;
          top = sm[1];
        } else top = k.height || 2;
        // turn vehicles side-on to the default camera (models are long on z)
        el = await a.addModel(url, { name: name, position: [at.x, at.y, at.z], rotation: [0, (at.yaw || 0) + (k.length ? 90 : 0), 0], ground: true, center: true, fit: fit || undefined, tint: k.tint || undefined });
        if (!el) throw new Error("The " + k.label.toLowerCase() + " model did not load.");
      } else {
        el = a.addGroup({ name: name, position: [at.x, at.y, at.z], rotation: [0, (at.yaw || 0) + 90, 0] });
        top = k.build === "football" ? buildFootball(a, el) : buildBasketball(a, el);
      }
      el.setAttribute("data-ias-scale", k.id);
      var labelText = opts.label === false ? null : typeof opts.label === "string" && opts.label.trim() ? opts.label.trim() : k.label + ", " + k.sizeText;
      if (labelText) {
        var big = k.build ? Math.max(k.w, k.l) : (k.length || k.height || 2);
        var size = Math.max(0.22, Math.min(4, big * 0.07));
        a.addLabel(labelText, { position: [at.x, at.y + (k.build ? Math.max(top, big * 0.12) : top) + size * 2, at.z], size: size, maxWidth: size * 14, face: "camera", name: labelText });
      }
      // let the scene observers and the label's panel fitting (250 ms) settle, so the history's own
      // change detection doesn't record a second "Add/remove asset" step after ours
      await new Promise(function (r) { setTimeout(r, 400); });
      try {
        if (H && H.capture) {
          H.capture("Add " + k.label.toLowerCase() + " for scale");
          if (from >= 0 && H.squash) H.squash(from, "Add " + k.label.toLowerCase() + " for scale");
        }
      } catch (e) {}
      changed();
      busy = false;
      return { ok: true, summary: "Added a " + k.label.toLowerCase() + " (" + k.sizeText + ") next to " + at.near, el: el };
    } catch (e) {
      busy = false;
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  }

  function hasReference() {
    var sc = sceneEl();
    if (!sc) return false;
    if (sc.querySelector("[data-ias-scale]")) return true;
    if (Array.prototype.some.call(sc.querySelectorAll("[data-ias-name]"), function (el) { return /\(for scale\)/i.test(el.getAttribute("data-ias-name")); })) return true;
    var found = false;
    sc.querySelectorAll("[gltf-model]").forEach(function (el) {
      var v = el.getAttribute("gltf-model");
      v = typeof v === "string" ? v : (v && v.src) || "";
      if (KNOWN_RE.test(v) || KNOWN_RE.test(el.getAttribute("data-ias-name") || "")) found = true;
    });
    return found;
  }

  /* ── panel block: Scene › 3D & pictures ── */
  var CSS = [
    "#ias-scale-block .ias-sc-row{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}",
    "#ias-scale-block .ias-sc-row button{width:auto;margin:0;padding:6px 10px;font-size:12px}",
    "#ias-scale-block .ias-sc-blurb{font-size:12px;line-height:1.4;margin:2px 0 4px;color:var(--text-muted,#6b6358)}",
    "#ias-scale-block label.ias-sc-opt{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:400;margin:4px 0 0}",
    "#ias-scale-block label.ias-sc-opt input{width:auto;margin:0}",
    "#ias-scale-block.ias-sc-flash{outline:2px solid var(--accent,#d6452f);outline-offset:4px;border-radius:8px}",
  ].join("\n");
  function buildBlock() {
    var panel = document.getElementById("scene-elements-panel");
    if (!panel) return false;
    if (document.getElementById("ias-scale-block")) return true;
    if (!document.getElementById("ias-scale-css")) {
      var st = document.createElement("style");
      st.id = "ias-scale-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var block = document.createElement("div");
    block.id = "ias-scale-block";
    block.className = "content-block";
    block.innerHTML =
      "<label>Add something for scale</label>" +
      '<p class="ias-sc-blurb">Put a familiar thing at its true size next to the selected object (or the object the camera looks at), so readers can judge how big it is.</p>' +
      '<div class="ias-sc-row" role="group" aria-label="Add something for scale">' +
      KINDS.map(function (k) { return '<button type="button" data-scale="' + k.id + '" title="' + k.label + ", " + k.sizeText + '">' + k.label + "</button>"; }).join("") +
      "</div>" +
      '<label class="ias-sc-opt"><input type="checkbox" id="ias-scale-label" checked> Show a label (e.g. “Person, 1.75 m”)</label>';
    block.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button[data-scale]");
      if (!b) return;
      var lab = document.getElementById("ias-scale-label");
      var btns = block.querySelectorAll("button[data-scale]");
      Array.prototype.forEach.call(btns, function (x) { x.disabled = true; });
      add(b.getAttribute("data-scale"), { label: lab && !lab.checked ? false : undefined }).then(function (r) {
        Array.prototype.forEach.call(btns, function (x) { x.disabled = false; });
        toast(r.ok ? r.summary + ". Undo removes it." : r.error, r.ok ? "success" : "warning");
      });
    });
    // inside "Add to the scene › Something for scale" (simplify pass); else after the upload block (and the splat block when present)
    var slot = document.getElementById("ias-scale-slot");
    var anchor = document.getElementById("ias-se-block") || panel.querySelector(".content-block");
    if (slot) slot.appendChild(block);
    else if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(block, anchor.nextSibling);
    else panel.appendChild(block);
    return true;
  }
  function openPanel() {
    try { IAS.nav && IAS.nav.go && IAS.nav.go("scene", "scene-elements-panel"); } catch (e) {}
    setTimeout(function () {
      buildBlock();
      var b = document.getElementById("ias-scale-block");
      if (!b) return;
      if (IAS.sceneAdd && IAS.sceneAdd.openScale) IAS.sceneAdd.openScale(true);
      try { b.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
      b.classList.add("ias-sc-flash");
      setTimeout(function () { b.classList.remove("ias-sc-flash"); }, 1600);
    }, 200);
  }

  /* ── "Ask the studio" action ── */
  function registerAction() {
    var A = IAS.assistant;
    if (!A || !Array.isArray(A.actions)) return false;
    if (A.actions.some(function (x) { return x.name === "add_scale_reference"; })) return true;
    A.actions.push({
      name: "add_scale_reference",
      cat: "look",
      need: "editScene",
      description: "Add a familiar object at true size next to a scene object so readers can judge its size: a person (1.75 m), car (4.5 m), school bus (12 m), American football field or basketball court.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", description: "what to add", enum: ["person", "car", "bus", "football", "basketball"] },
          next_to: { type: "string", description: "object name to stand it next to (omit: the selected object or the middle of the scene)" },
          label: { type: "boolean", description: "show a label like 'Person, 1.75 m' (default true)" },
        },
        required: ["kind"],
      },
      run: async function (args) {
        var target = null;
        if (args.next_to && A.findTarget) {
          try { var T = A.findTarget(args.next_to); target = T && T.ref && T.ref.nodeType === 1 ? T.ref : null; } catch (e) { return { ok: false, error: e.message }; }
        }
        var r = await add(args.kind, { target: target, label: args.label === false ? false : undefined });
        return r.ok ? { ok: true, summary: r.summary } : { ok: false, error: r.error };
      },
    });
    return true;
  }

  function init() {
    var n = 0;
    (function again() {
      var a = buildBlock(), b = registerAction();
      if ((!a || !b) && ++n < 60) setTimeout(again, 500);
    })();
  }

  IAS.scale = {
    kinds: KINDS,
    add: add,
    hasReference: hasReference,
    knownPattern: KNOWN_RE,
    openPanel: openPanel,
    _sceneObjects: sceneObjects,
    _isGround: isGround,
    _boxOf: boxOf,
    _biggest: biggest,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-cinema.js ===== */
try {
/* Interactive Article Studio - cinematic camera shots + story moods (plain JS, no build).
 *
 * IAS.cinema.shots
 *   .list()                         [{id, label, desc, needs:[...]}]
 *   .has(type)                      true for a shot id (also used by api.addCameraPath)
 *   .build(name, type, opts)        recorder-format recording (not registered)
 *   .add(name, type, opts)          build + register as a new camera path -> index
 *   .append(pathRef, type, opts)    build + append to an existing path (with a short bridge)
 *   .targets()                      [{el, id, label}] pickable scene objects
 *   .resolve(target)                {center:[x,y,z], radius, el} from a point / id / element / {center, radius}
 *   opts: target, target2 (whip-pan / rack-focus / push-past foreground), frames (duration),
 *         distance (m, default: framed from the bounding box), height (m above the target centre),
 *         angle (deg; 0 = camera on +Z, 90 = on +X), ease, intensity (0.25-2), direction, points.
 *
 * Recording format extensions (optional, backward compatible; same length as position[]):
 *   step_1.fov[]    vertical field of view in degrees per frame (dolly-zoom)
 *   step_1.focus[]  bokeh_dof focus distance in metres per frame (rack focus)
 *   rec.cinema      {shot, opts} metadata (informational)
 *   The editor scroll-animator (via IAS.cinema.applyFrameExtras) and the exported
 *   unified-scroll-animator (index.html) apply them when present.
 *
 * IAS.cinema.moods
 *   .list() / .get(id)              mood definitions
 *   .apply(id, opts)                lighting + sky + effects + slide style + camera defaults
 *                                   (an active IAS.brand keeps its caption colours/fonts)
 *   .current()                      active mood id or null (saved as project data `cinema`)
 * IAS.cinema.defaults               {ease, pace} used by new shots (set by moods)
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.cinema) return;

  var FPS = 30;
  var BASE_FOV = 80;
  var state = { mood: null, ease: "inOut", pace: 1 };

  /* ───────────────────────── helpers ───────────────────────── */
  function $(id) { return document.getElementById(id); }
  function sceneEl() { return document.querySelector("a-scene"); }
  function recorder() {
    var el = document.querySelector("[camera-movement-recorder]");
    return el && el.components && el.components["camera-movement-recorder"];
  }
  function scroller() {
    var el = document.querySelector("[scroll-animator]");
    return el && el.components && el.components["scroll-animator"];
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function hdir(deg) { var a = (deg * Math.PI) / 180; return [Math.sin(a), 0, Math.cos(a)]; }
  function sideOf(dir) { return [dir[2], 0, -dir[0]]; } // right-hand side when looking along -dir
  function horiz(v) { var h = [v[0], 0, v[2]]; return len(h) < 1e-6 ? [0, 0, 1] : norm(h); }
  var UP = [0, 1, 0];
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function smoother(t) { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }

  var EASE = {
    linear: function (k) { return k; },
    inOut: smooth,
    in: function (k) { return k * k; },
    out: function (k) { return 1 - (1 - k) * (1 - k); },
    expo: function (k) { return k <= 0 ? 0 : k >= 1 ? 1 : k < 0.5 ? Math.pow(2, 20 * k - 10) / 2 : (2 - Math.pow(2, -20 * k + 10)) / 2; },
    smooth: smoother,
  };
  function easeFn(name) { return EASE[name] || EASE[state.ease] || smooth; }

  function lookRotation(eye, target) {
    var dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2];
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) target = [target[0], target[1], target[2] - 1e-3];
    var T = window.THREE;
    var rx, ry;
    if (T) {
      var m = new T.Matrix4().lookAt(new T.Vector3(eye[0], eye[1], eye[2]), new T.Vector3(target[0], target[1], target[2]), new T.Vector3(0, 1, 0));
      var eu = new T.Euler().setFromRotationMatrix(m, "YXZ");
      rx = T.MathUtils.radToDeg(eu.x);
      ry = T.MathUtils.radToDeg(eu.y);
    } else {
      ry = (Math.atan2(-dx, -dz) * 180) / Math.PI;
      rx = (Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)) * 180) / Math.PI;
    }
    return [rx, ry, 0];
  }
  // camera forward (-Z) for a YXZ degree rotation
  function forwardOf(rot) {
    var x = (rot[0] * Math.PI) / 180, y = (rot[1] * Math.PI) / 180;
    return [-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x)];
  }
  function viewDepth(pos, rot, p) {
    var f = forwardOf(rot);
    var d = sub(p, pos);
    return Math.max(0.1, d[0] * f[0] + d[1] * f[1] + d[2] * f[2]);
  }
  function spline(points) {
    var T = window.THREE;
    if (T && T.CatmullRomCurve3 && points.length >= 2) {
      var c = new T.CatmullRomCurve3(points.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); }), false, "centripetal");
      return function (u) { var v = c.getPointAt(clamp(u, 0, 1)); return [v.x, v.y, v.z]; };
    }
    return function (u) {
      var n = points.length - 1;
      var f = Math.min(n - 1e-9, Math.max(0, u * n));
      var i = Math.floor(f);
      return lerp3(points[i], points[i + 1], f - i);
    };
  }
  function cameraFov() {
    try {
      var sc = scroller();
      var cd = sc && sc.el && sc.el.getAttribute("camera");
      if (sc && sc.el && sc.el.__iasBaseFov != null) return sc.el.__iasBaseFov;
      if (cd && cd.fov) return +cd.fov;
    } catch (e) {}
    return BASE_FOV;
  }
  // Distance at which a sphere of radius r fills `fill` of the frame height.
  function frameDist(r, fov, fill) {
    var t = Math.tan(((fov || BASE_FOV) * Math.PI) / 360);
    return Math.max(r * 1.15, r / t / (fill || 0.7));
  }
  // deterministic smooth noise in [-1, 1]
  function wobble(t, seed) {
    return (Math.sin(t * 1.37 + seed) * 0.5 + Math.sin(t * 2.71 + seed * 1.7) * 0.3 + Math.sin(t * 5.13 + seed * 2.3) * 0.2);
  }

  /* ───────────────────────── targets ───────────────────────── */
  var PICK_SEL = "[gltf-model], [gaussian-splatting], [data-ias-primitive], [data-ias-image], [id^='annotation-']";
  function isPickable(el) {
    if (!el || !el.matches || !el.matches(PICK_SEL)) return false;
    if (el.getAttribute("data-ias-primitive") === "group") return true;
    if (el.closest && el.closest("[camera]")) return false;
    return true;
  }
  function labelOf(el) {
    var n = el.getAttribute("data-ias-name") || el.getAttribute("data-name") || "";
    if (!n) {
      var src = el.getAttribute("gltf-model") || "";
      if (typeof src === "string" && src) n = src.split("/").pop().replace(/\.(glb|gltf)$/i, "");
    }
    if (!n && el.getAttribute("data-ias-primitive")) n = el.getAttribute("data-ias-primitive");
    if (!n && el.hasAttribute("gaussian-splatting")) n = "splat";
    // A7: no developer ids ("The hut #tpl-the-hut") when the object has a name
    return n || (el.id ? el.id.replace(/^tpl-/, "").replace(/[-_]+/g, " ") : el.tagName.toLowerCase());
  }
  function targets() {
    var s = sceneEl();
    if (!s) return [];
    var out = [];
    Array.prototype.forEach.call(s.querySelectorAll(PICK_SEL), function (el) {
      if (!isPickable(el)) return;
      // skip parts nested in another pickable (e.g. a primitive inside a group is fine, but a model inside a model is not)
      var p = el.parentElement;
      while (p && p !== s) {
        if (p.matches && p.matches("[gltf-model]")) return;
        p = p.parentElement;
      }
      out.push({ el: el, id: el.id || "", label: labelOf(el) });
    });
    return out;
  }
  function ensureId(el) {
    if (!el.id) {
      var base = "shot-target", i = 1;
      while ($(base + "-" + i)) i++;
      el.id = base + "-" + i;
    }
    return el.id;
  }
  function findEl(ref) {
    if (!ref) return null;
    if (ref.nodeType === 1) return ref;
    if (typeof ref !== "string") return null;
    var s = sceneEl();
    var id = ref.charAt(0) === "#" ? ref.slice(1) : ref;
    var el = $(id);
    if (el) return el;
    if (s) {
      var all = s.querySelectorAll("[data-ias-name]");
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-ias-name") === ref) return all[i];
    }
    return null;
  }
  // true when the entity and all its ancestors have initialised their components
  function ready(el) {
    for (var p = el; p && p.tagName !== "A-SCENE"; p = p.parentNode) {
      if (p.isEntity && !p.hasLoaded) return false;
    }
    return true;
  }
  function attrVec(n, name, def) {
    var v = n.getDOMAttribute ? n.getDOMAttribute(name) : null;
    if (v == null || v === "") return [def, def, def];
    if (typeof v === "number") return [v, v, v];
    if (typeof v === "string") {
      var parts = v.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 1 && isFinite(parts[0])) return [parts[0], parts[0], parts[0]];
      return [num(parts[0], def), num(parts[1], def), num(parts[2], def)];
    }
    return [num(v.x, def), num(v.y, def), num(v.z, def)];
  }
  // World bounds of a not-yet-initialised entity from its attributes (nearest
  // loaded ancestor's real matrix, then position/rotation/scale attributes down
  // the chain) and its geometry component's params. null when nothing usable.
  function estimateFromAttrs(el) {
    var T = window.THREE, A = window.AFRAME;
    try {
      var chain = [];
      for (var p = el; p && p.tagName !== "A-SCENE"; p = p.parentNode) chain.unshift(p);
      var m = new T.Matrix4();
      var D = T.MathUtils.degToRad;
      chain.forEach(function (n) {
        if (n.hasLoaded && n.object3D) { n.object3D.updateMatrixWorld(true); m.copy(n.object3D.matrixWorld); return; }
        var ps = attrVec(n, "position", 0), rt = attrVec(n, "rotation", 0), sc = attrVec(n, "scale", 1);
        var q = new T.Quaternion().setFromEuler(new T.Euler(D(rt[0]), D(rt[1]), D(rt[2]), "YXZ"));
        m.multiply(new T.Matrix4().compose(new T.Vector3(ps[0], ps[1], ps[2]), q, new T.Vector3(sc[0], sc[1], sc[2])));
      });
      var box = null;
      var gd = el.getAttribute && el.getAttribute("geometry");
      if (gd && typeof gd === "string" && A && A.utils && A.utils.styleParser) gd = A.utils.styleParser.parse(gd);
      var G = gd && A && A.geometries && A.geometries[gd.primitive];
      if (G && G.Geometry) {
        var data = {};
        var schema = G.schema || {};
        Object.keys(schema).forEach(function (k) { data[k] = gd[k] != null ? (typeof schema[k].default === "number" ? +gd[k] : gd[k]) : schema[k].default; });
        var inst = new G.Geometry();
        inst.init(data);
        if (inst.geometry) {
          inst.geometry.computeBoundingBox();
          box = inst.geometry.boundingBox.clone();
          inst.geometry.dispose();
        }
      }
      if (!box || box.isEmpty()) {
        var wp = new T.Vector3().setFromMatrixPosition(m);
        return { center: [wp.x, wp.y, wp.z], radius: el.hasAttribute("gaussian-splatting") ? 2.5 : 1, size: null, el: el };
      }
      box.applyMatrix4(m);
      var v = box.getCenter(new T.Vector3()), sz = box.getSize(new T.Vector3());
      return { center: [v.x, v.y, v.z], radius: Math.max(0.05, sz.length() / 2), size: [sz.x, sz.y, sz.z], el: el };
    } catch (e) {
      return null;
    }
  }
  /** -> {center:[x,y,z], radius, size:[x,y,z], el|null} */
  function resolve(t) {
    if (t && typeof t === "object" && !Array.isArray(t) && t.nodeType !== 1 && t.center) {
      return { center: t.center.slice(0, 3).map(Number), radius: num(t.radius, 1), size: null, el: null };
    }
    if (Array.isArray(t) && t.length >= 3) return { center: t.slice(0, 3).map(Number), radius: 1, size: null, el: null };
    if (t && typeof t === "object" && t.nodeType !== 1 && t.x != null) return { center: [+t.x, +t.y, +t.z], radius: 1, size: null, el: null };
    var el = findEl(t);
    if (!el) throw new Error("Shot target not found: " + (typeof t === "string" ? t : JSON.stringify(t)));
    var T = window.THREE, o = el.object3D;
    var c = [0, 0, 0], r = 1, size = null;
    // A just-added entity (e.g. api.addPrimitive right before api.addShot) has no
    // components yet: object3D sits at the origin with no mesh. Estimate from its
    // DOM attributes (transform chain + geometry params) instead of reading origin.
    if (T && o && !ready(el)) {
      var est = estimateFromAttrs(el);
      if (est) return est;
    }
    if (T && o) {
      o.updateMatrixWorld(true);
      var box = new T.Box3().setFromObject(o);
      if (!box.isEmpty() && isFinite(box.min.x) && isFinite(box.max.x)) {
        var v = box.getCenter(new T.Vector3());
        var sz = box.getSize(new T.Vector3());
        c = [v.x, v.y, v.z];
        size = [sz.x, sz.y, sz.z];
        r = Math.max(0.05, sz.length() / 2);
      } else {
        var wp = o.getWorldPosition(new T.Vector3());
        c = [wp.x, wp.y, wp.z];
        r = el.hasAttribute("gaussian-splatting") ? 2.5 : 1;
      }
    }
    return { center: c, radius: r, size: size, el: el };
  }
  // Another object near the subject, for push-past when no foreground is given.
  function autoForeground(T0) {
    var best = null, bestD = Infinity;
    targets().forEach(function (t) {
      if (T0.el && (t.el === T0.el || t.el.contains(T0.el) || T0.el.contains(t.el))) return;
      try {
        var R = resolve(t.el);
        var d = len(sub(R.center, T0.center));
        if (d > 0.3 && d < Math.max(12, T0.radius * 8) && d < bestD) { bestD = d; best = R; }
      } catch (e) {}
    });
    return best;
  }

  /* ───────────────────────── shot library ───────────────────────── */
  // Each build(ctx) returns poseAt(k) -> {pos, look | rot, fov?, focusAt?: [x,y,z], roll?}
  // ctx: {T (target), T2, o (options), c, r, dist, h, dir, side, fov, ease}
  var SHOTS = {
    "dolly-in": {
      label: "Dolly in", frames: 240,
      desc: "Move steadily toward the subject: focus, intimacy, importance.",
      build: function (x) {
        var I = x.I, d0 = x.dist * (1 + 0.7 * I), d1 = x.dist * Math.max(0.35, 1 - 0.25 * I);
        return function (k) { var e = x.ease(k); return { pos: add(add(x.c, mul(x.dir, lerp(d0, d1, e))), mul(UP, x.h)), look: x.c }; };
      },
    },
    "dolly-out": {
      label: "Dolly out", frames: 240,
      desc: "Pull back from the subject to reveal context or leave it alone.",
      build: function (x) {
        var I = x.I, d1 = x.dist * (1 + 0.9 * I), d0 = x.dist * Math.max(0.35, 1 - 0.25 * I);
        return function (k) { var e = x.ease(k); return { pos: add(add(x.c, mul(x.dir, lerp(d0, d1, e))), mul(UP, x.h * (1 + 0.5 * e))), look: x.c }; };
      },
    },
    truck: {
      label: "Truck", frames: 240,
      desc: "Track sideways past the subject; parallax separates foreground and background.",
      build: function (x) {
        var w = x.r * 1.3 * x.I * (x.o.direction === "left" ? -1 : 1);
        var track = clamp(num(x.o.track, 0.65), 0, 1);
        return function (k) {
          var off = lerp(-w, w, x.ease(k));
          return { pos: add(add(add(x.c, mul(x.dir, x.dist)), mul(UP, x.h)), mul(x.side, off)), look: add(x.c, mul(x.side, off * (1 - track))) };
        };
      },
    },
    "crane-up": {
      label: "Crane up", frames: 240,
      desc: "Rise while tilting down to keep the subject: grandeur, an overview.",
      build: function (x) {
        var y0 = -x.r * 0.35, y1 = x.r * 0.9 + x.dist * 0.6 * x.I;
        return function (k) { var e = x.ease(k); return { pos: add(add(x.c, mul(x.dir, x.dist * lerp(1, 1.1, e))), mul(UP, lerp(y0, y1, e))), look: x.c }; };
      },
    },
    "crane-down": {
      label: "Crane down", frames: 240,
      desc: "Descend from above to the subject's eye level: arriving in the scene.",
      build: function (x) {
        var y0 = x.r * 0.9 + x.dist * 0.6 * x.I, y1 = Math.max(-x.r * 0.2, x.h * 0.3);
        return function (k) { var e = x.ease(k); return { pos: add(add(x.c, mul(x.dir, x.dist * lerp(1.1, 1, e))), mul(UP, lerp(y0, y1, e))), look: x.c }; };
      },
    },
    "pedestal-up": {
      label: "Pedestal up", frames: 200,
      desc: "Raise the camera without tilting: scan a tall subject bottom to top.",
      build: function (x) {
        var hgt = x.size ? x.size[1] : x.r * 1.4;
        var y0 = -hgt * 0.45, y1 = hgt * 0.45 * x.I + (x.I - 1) * 0.2 * hgt;
        return function (k) { var y = lerp(y0, y1, x.ease(k)); return { pos: add(add(x.c, mul(x.dir, x.dist * 0.8)), mul(UP, y)), look: add(x.c, mul(UP, y)) }; };
      },
    },
    "pedestal-down": {
      label: "Pedestal down", frames: 200,
      desc: "Lower the camera without tilting: top to bottom of the subject.",
      build: function (x) {
        var hgt = x.size ? x.size[1] : x.r * 1.4;
        var y0 = hgt * 0.45 * x.I + (x.I - 1) * 0.2 * hgt, y1 = -hgt * 0.45;
        return function (k) { var y = lerp(y0, y1, x.ease(k)); return { pos: add(add(x.c, mul(x.dir, x.dist * 0.8)), mul(UP, y)), look: add(x.c, mul(UP, y)) }; };
      },
    },
    orbit: {
      label: "Orbit", frames: 420,
      desc: "Circle the subject at a steady distance: show it from every side.",
      build: function (x) {
        var sweep = num(x.o.sweep, 360) * (x.o.direction === "left" ? -1 : 1);
        return function (k) { var a = x.angle + sweep * x.ease(k); return { pos: add(add(x.c, mul(hdir(a), x.dist)), mul(UP, x.h)), look: x.c }; };
      },
    },
    "reveal-orbit": {
      label: "Slow reveal orbit", frames: 360,
      desc: "Start low and wide, then sweep in and up to the hero view.",
      build: function (x) {
        var sweep = num(x.o.sweep, 140) * x.I * (x.o.direction === "left" ? -1 : 1);
        var e = EASE[x.o.ease] || EASE.out;
        return function (k) {
          var t = e(k);
          var a = x.angle - sweep * (1 - t);
          var d = x.dist * lerp(1.55, 1, t);
          return { pos: add(add(x.c, mul(hdir(a), d)), mul(UP, lerp(-x.r * 0.25, x.h, t))), look: add(x.c, mul(UP, lerp(-x.r * 0.15, 0, t))) };
        };
      },
    },
    "push-past": {
      label: "Push past", frames: 260, needs: ["foreground"],
      desc: "Glide past a foreground object to reveal the subject behind it.",
      build: function (x) {
        var F = x.T2 || autoForeground(x.T);
        var dirF, rF, Fc;
        if (F) { dirF = horiz(sub(F.center, x.c)); rF = F.radius; Fc = F.center; }
        else { dirF = x.dir; rF = x.r * 0.6; Fc = add(x.c, mul(dirF, x.dist * 1.8)); }
        var sideF = sideOf(dirF), sgn = x.o.direction === "left" ? -1 : 1;
        var start = add(add(add(Fc, mul(dirF, rF * 1.4 + 0.4)), mul(sideF, sgn * rF * 0.55)), [0, Math.max(0, x.c[1] + x.h - Fc[1]) * 0.5, 0]);
        var mid = add(add(Fc, mul(sideF, sgn * (rF * 1.25 + 0.25))), [0, (x.c[1] + x.h - Fc[1]) * 0.6, 0]);
        var dEnd = Math.min(x.dist, Math.max(x.r * 1.3, len(sub(Fc, x.c)) - rF - 0.3));
        var end = add(add(x.c, mul(dirF, dEnd)), mul(UP, x.h));
        var curve = spline([start, mid, end]);
        return function (k) { return { pos: curve(x.ease(k)), look: x.c }; };
      },
    },
    "whip-pan": {
      label: "Whip pan", frames: 150, needs: ["target2"],
      desc: "Hold on one subject, snap the camera to a second one (fast yaw, smooth ends).",
      build: function (x) {
        var A = x.c, B;
        if (x.T2) B = x.T2.center;
        else B = add(x.c, mul(hdir(x.angle + 180 + 75), x.dist * 2));
        var M = lerp3(A, B, 0.5), ab = sub(B, A);
        var perp = horiz([-ab[2], 0, ab[0]]);
        if (perp[0] * x.dir[0] + perp[2] * x.dir[2] < 0) perp = mul(perp, -1);
        var P = x.o.position ? x.o.position.slice(0, 3) : add(add(M, mul(perp, Math.max(len(ab) * 0.6, x.dist))), mul(UP, x.h));
        var rA = lookRotation(P, A), rB = lookRotation(P, B);
        var dy = ((rB[1] - rA[1] + 540) % 360) - 180;
        var hold = clamp(0.36 - 0.08 * (x.I - 1), 0.15, 0.45);
        return function (k) {
          var t = smoother((k - hold) / (1 - 2 * hold));
          return { pos: P, rot: [lerp(rA[0], rB[0], t), rA[1] + dy * t, 0], focusAt: t < 0.5 ? A : B };
        };
      },
    },
    "dolly-zoom": {
      label: "Dolly zoom", frames: 240,
      desc: "Vertigo: move in while widening the lens; the subject stays the same size, the world stretches.",
      build: function (x) {
        var fill = 0.6;
        var outward = x.o.direction === "out";
        var Fn = clamp(num(x.o.fovStart, 28), 10, 60);
        var dFar = x.r / Math.tan((Fn * Math.PI) / 360) / fill;
        var Kc = Math.tan((Fn * Math.PI) / 360) * dFar;
        var dNearMin = Kc / Math.tan((105 * Math.PI) / 360);
        var dNear = Math.max(dNearMin, x.r * 1.1, dFar * (1 - 0.6 * clamp(x.I, 0.25, 1.5)));
        var d0 = outward ? dNear : dFar, d1 = outward ? dFar : dNear;
        var hRatio = x.h / Math.max(0.01, x.dist);
        return function (k) {
          var d = lerp(d0, d1, x.ease(k));
          var fov = (Math.atan(Kc / d) * 360) / Math.PI;
          return { pos: add(add(x.c, mul(x.dir, d)), mul(UP, d * hRatio * 0.5)), look: x.c, fov: fov };
        };
      },
    },
    "rack-focus": {
      label: "Rack focus", frames: 240, needs: ["target2"], focus: true,
      desc: "Two subjects in frame; the sharp focus pulls from the near one to the far one.",
      build: function (x) {
        var A = x.T, B = x.T2;
        if (!B) B = { center: add(x.c, mul(x.dir, -x.dist * 2.2)), radius: x.r };
        var u = horiz(sub(A.center, B.center));
        if (len(sub(A.center, B.center)) < 0.05) u = x.dir;
        var sd = sideOf(u);
        var back = A.radius * 2.4 + 0.6;
        var P0 = add(add(add(A.center, mul(u, back)), mul(sd, A.radius * 0.9)), mul(UP, A.radius * 0.35));
        var P1 = add(P0, mul(u, -back * 0.18 * x.I));
        var hold = 0.28;
        return function (k) {
          var t = smoother((k - hold) / (1 - 2 * hold));
          var pos = lerp3(P0, P1, smooth(k));
          return { pos: pos, look: lerp3(A.center, B.center, lerp(0.35, 0.6, t)), focusAt: null, focusT: t, A: A.center, B: B.center };
        };
      },
    },
    handheld: {
      label: "Handheld", frames: 300,
      desc: "Subtle breathing and drift, like a camera held by a person: presence, urgency.",
      build: function (x) {
        var I = x.I, seed = num(x.o.seed, 7.3);
        var base = add(add(x.c, mul(x.dir, x.dist)), mul(UP, x.h));
        var push = num(x.o.drift, 0.06) * x.dist;
        var frames = x.frames;
        return function (k) {
          var t = (k * frames) / FPS; // seconds
          var pos = add(base, mul(x.dir, -push * smooth(k)));
          var amp = 0.012 * x.dist * I;
          pos = add(pos, [wobble(t * 0.8, seed) * amp, (wobble(t * 0.9, seed + 3) * 0.6 + Math.sin(t * 1.6) * 0.4) * amp, wobble(t * 0.7, seed + 6) * amp * 0.6]);
          var r = lookRotation(pos, x.c);
          r[0] += (wobble(t * 1.1, seed + 9) * 0.5 + Math.sin(t * 1.6 + 0.4) * 0.35) * I;
          r[1] += wobble(t * 0.95, seed + 12) * 0.6 * I;
          r[2] += wobble(t * 0.6, seed + 15) * 0.45 * I;
          return { pos: pos, rot: r };
        };
      },
    },
    "fly-through": {
      label: "Fly-through", frames: 420, needs: ["points?"],
      desc: "Smooth spline flight past and around the subject (or through your own points).",
      build: function (x) {
        var pts = Array.isArray(x.o.points) && x.o.points.length >= 2 ? x.o.points.map(function (p) { return p.slice(0, 3).map(Number); }) : null;
        var sgn = x.o.direction === "left" ? -1 : 1;
        if (!pts) {
          var D = x.dist, R = x.r, dir = x.dir, sd = mul(x.side, sgn);
          pts = [
            add(add(add(x.c, mul(dir, D * 2.6)), mul(sd, -D * 0.9)), mul(UP, x.h + R * 0.8)),
            add(add(add(x.c, mul(dir, D * 1.3)), mul(sd, -D * 0.2)), mul(UP, x.h * 0.7)),
            add(add(x.c, mul(sd, R * 1.25 + 0.4)), mul(UP, x.h * 0.4)),
            add(add(add(x.c, mul(dir, -D * 1.1)), mul(sd, R * 0.8)), mul(UP, x.h + R * 0.3)),
            add(add(add(x.c, mul(dir, -D * 1.6)), mul(sd, -D * 0.4)), mul(UP, x.h + R * 0.9)),
          ];
        }
        var curve = spline(pts);
        var aimed = !x.T.virtual;
        var lock = clamp(num(x.o.targetLock, aimed ? 0.55 : 0), 0, 1);
        return function (k) {
          var u = x.ease(k);
          var p = curve(u), ahead;
          if (u + 0.04 <= 1) ahead = curve(u + 0.04);
          else { var pb = curve(Math.max(0, u - 0.04)); ahead = add(p, sub(p, pb)); }
          var aheadFar = add(p, mul(norm(sub(ahead, p)), Math.max(1, x.dist)));
          return { pos: p, look: aimed ? lerp3(aheadFar, x.c, lock) : aheadFar };
        };
      },
    },
    "top-down-hero": {
      label: "Top-down to hero", frames: 300,
      desc: "Bird's-eye view that descends and swings into a low 3/4 hero angle.",
      build: function (x) {
        var endEl = num(x.o.endElevation, 6), az0 = x.angle - 70 * x.I;
        return function (k) {
          var e = x.ease(k);
          var el = lerp(88, endEl, e), az = lerp(az0, x.angle, e), rr = x.dist * lerp(1.7, 0.95, e);
          var er = (el * Math.PI) / 180;
          var h = hdir(az);
          var pos = add(x.c, [h[0] * Math.cos(er) * rr, Math.sin(er) * rr, h[2] * Math.cos(er) * rr]);
          return { pos: pos, look: add(x.c, mul(UP, x.r * 0.15 * e)) };
        };
      },
    },
  };
  var ORDER = ["dolly-in", "dolly-out", "truck", "crane-up", "crane-down", "pedestal-up", "pedestal-down", "orbit", "reveal-orbit",
    "push-past", "whip-pan", "dolly-zoom", "rack-focus", "handheld", "fly-through", "top-down-hero"];
  var ALIAS = { "slow-reveal-orbit": "reveal-orbit", vertigo: "dolly-zoom", "top-down-to-hero": "top-down-hero", flythrough: "fly-through",
    "pedestal-up-down": "pedestal-up", breathing: "handheld", "rack": "rack-focus", "whip": "whip-pan", "truck-left": "truck", "truck-right": "truck" };
  function shotId(t) { t = String(t || ""); return SHOTS[t] ? t : ALIAS[t] && SHOTS[ALIAS[t]] ? ALIAS[t] : null; }

  function serializableOpts(o) {
    var out = {};
    Object.keys(o || {}).forEach(function (k) {
      var v = o[k];
      if (v && v.nodeType === 1) v = "#" + ensureId(v);
      if (typeof v === "function") return;
      out[k] = v;
    });
    return out;
  }

  /** Builds a recording {name, step_1:{position, rotation, frameCount, duration, frameRate, fov?, focus?}, cinema}. */
  function build(name, type, opts) {
    var id = shotId(type);
    if (!id) throw new Error('Unknown shot "' + type + '" (use ' + ORDER.join(", ") + ")");
    var S = SHOTS[id];
    var o = Object.assign({}, opts || {});
    if (o.target == null && Array.isArray(o.points)) o.target = null;
    var T = o.target != null ? resolve(o.target) : o.points ? null : resolve([0, 1, 0]);
    var T2 = o.target2 != null ? resolve(o.target2) : o.foreground != null ? resolve(o.foreground) : null;
    var fov = num(o.baseFov, cameraFov());
    var r = T ? T.radius : 1;
    var c = T ? T.center : [0, 1, 0];
    var dist = o.distance != null ? num(o.distance, 4) : frameDist(r, fov, num(o.fill, 0.7));
    var angle = num(o.angle, 35);
    var dir = hdir(angle);
    var frames = Math.max(2, Math.round(num(o.frames != null ? o.frames : o.duration, S.frames * (state.pace || 1))));
    var ctx = {
      T: T || { center: c, radius: r, virtual: true }, T2: T2, o: o, c: c, r: r, size: T && T.size, dist: dist, angle: angle,
      h: o.height != null ? num(o.height, 0) : r * 0.3, dir: dir, side: sideOf(dir), fov: fov,
      I: clamp(num(o.intensity, 1), 0.1, 3), frames: frames,
      ease: easeFn(o.ease),
    };
    var poseAt = S.build(ctx);
    var st = { position: [], rotation: [], frameCount: frames, duration: frames / FPS, frameRate: FPS };
    var fovs = [], focus = [], anyFov = false, wantFocus = !!S.focus || o.focus === true;
    for (var i = 0; i < frames; i++) {
      var k = i / (frames - 1);
      var p = poseAt(k);
      var rot = p.rot ? p.rot.slice() : lookRotation(p.pos, p.look);
      st.position.push([+p.pos[0].toFixed(3), +p.pos[1].toFixed(3), +p.pos[2].toFixed(3)]);
      st.rotation.push([+rot[0].toFixed(2), +rot[1].toFixed(2), +(rot[2] || 0).toFixed(2)]);
      if (p.fov != null) { anyFov = true; fovs.push(+p.fov.toFixed(2)); } else fovs.push(fov);
      if (p.focusT != null) {
        var dA = viewDepth(p.pos, rot, p.A), dB = viewDepth(p.pos, rot, p.B);
        focus.push(+lerp(dA, dB, p.focusT).toFixed(3));
      } else focus.push(+viewDepth(p.pos, rot, p.focusAt || c).toFixed(3));
    }
    if (anyFov) st.fov = fovs;
    if (wantFocus) st.focus = focus;
    var rec = { name: name || S.label, step_1: st, timestamp: new Date().toLocaleString(), cinema: { shot: id, opts: serializableOpts(o) } };
    if (wantFocus && o.ensureEffect !== false) ensureDof(focus[0]);
    return rec;
  }

  function ppComp() {
    var s = sceneEl();
    return s && s.components && s.components["post-processing"];
  }
  function fxList() {
    var pp = ppComp();
    if (pp && pp.getList) return pp.getList();
    try { return window.IAS_FX && IAS_FX.readStack ? IAS_FX.readStack(sceneEl()) : []; } catch (e) { return []; }
  }
  function setFxList(list) {
    var s = sceneEl(), pp = ppComp(), FX = window.IAS_FX;
    if (pp && typeof pp.setList === "function") pp.setList(list);
    else if (FX && FX.stringifyStack) s.setAttribute("post-processing", { effect: "none", stack: FX.stringifyStack(list) });
  }
  function ensureDof(focus) {
    var FX = window.IAS_FX;
    if (!FX || !FX.EFFECTS || !FX.EFFECTS.bokeh_dof) return false;
    var list = fxList();
    if (list.some(function (e) { return e && e.type === "bokeh_dof" && e.on !== false; })) return true;
    list = list.filter(function (e) { return e && e.type !== "bokeh_dof"; });
    list.unshift({ type: "bokeh_dof", on: true, params: { focus: +(focus || 6).toFixed(2), aperture: 1.4, maxBlur: 14 } });
    setFxList(list);
    return true;
  }

  /* ───────────────────────── register / append ───────────────────────── */
  function refreshAfterPaths(idx, label) {
    var r = recorder(), s = scroller();
    try { r.updateRecordingSelector && r.updateRecordingSelector(); } catch (e) {}
    try { r.updateRecordingInfo && r.updateRecordingInfo(); } catch (e) {}
    try { s && s.updateRecordingSelector && s.updateRecordingSelector(); } catch (e) {}
    if (!(IAS.templates && IAS.templates.isBuilding && IAS.templates.isBuilding())) {
      var sel = $("recording-select-scroll");
      if (sel && sel.querySelector('option[value="' + idx + '"]')) {
        sel.value = String(idx);
        try { sel.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
      } else if (s && s.currentRecordingIndex === idx && s.loadRecording) {
        try { s.loadRecording(idx); } catch (e) {}
      }
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "cinema" } })); } catch (e) {}
      try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {}
      try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
    }
  }
  function uniqueName(base) {
    var r = recorder();
    var nm = base, n = 2;
    var taken = function (x) { return r.allRecordings.some(function (rec) { return rec.name === x; }); };
    while (taken(nm)) nm = base + " " + n++;
    return nm;
  }
  function addShot(name, type, opts) {
    var r = recorder();
    if (!r) throw new Error("Camera recorder not ready");
    var id = shotId(type);
    var rec = build(uniqueName(String(name || (id && SHOTS[id].label) || "Shot")), type, opts);
    r.allRecordings.push(rec);
    r.selectedRecordingIndex = r.allRecordings.length - 1;
    var idx = r.allRecordings.length - 1;
    refreshAfterPaths(idx, "Shot: " + SHOTS[id].label);
    return idx;
  }
  function pathIdx(ref) {
    var r = recorder();
    if (typeof ref === "number") return ref;
    for (var i = 0; i < r.allRecordings.length; i++) if (r.allRecordings[i].name === ref) return i;
    return -1;
  }
  function fillArr(arr, n, val) { var a = []; for (var i = 0; i < n; i++) a.push(val); return a; }
  /** Appends `add` (a recording) to recording `rec` in place, with a short eased bridge between the poses. */
  function concat(rec, more, bridge) {
    var A = rec.step_1, B = more.step_1;
    var nA = A.position.length, nB = B.position.length;
    var base = cameraFov();
    var lastP = A.position[nA - 1], lastR = A.rotation[nA - 1], firstP = B.position[0], firstR = B.rotation[0];
    var gap = len(sub(lastP, firstP)) + Math.abs(((firstR[1] - lastR[1] + 540) % 360) - 180) / 30 + Math.abs(firstR[0] - lastR[0]) / 30;
    var nBr = gap > 0.05 ? Math.max(0, Math.round(bridge == null ? 30 : bridge)) : 0;
    var bp = [], br = [];
    for (var i = 1; i <= nBr; i++) {
      var t = smoother(i / (nBr + 1));
      bp.push(lerp3(lastP, firstP, t).map(function (v) { return +v.toFixed(3); }));
      var dy = ((firstR[1] - lastR[1] + 540) % 360) - 180;
      br.push([+lerp(lastR[0], firstR[0], t).toFixed(2), +(lastR[1] + dy * t).toFixed(2), +lerp(lastR[2] || 0, firstR[2] || 0, t).toFixed(2)]);
    }
    var hasFov = A.fov || B.fov, hasFocus = A.focus || B.focus;
    var fa = A.fov || fillArr(null, nA, base), fb = B.fov || fillArr(null, nB, base);
    var ca = A.focus, cb = B.focus;
    if (hasFocus) {
      if (!ca) ca = fillArr(null, nA, cb[0]);
      if (!cb) cb = fillArr(null, nB, ca[nA - 1]);
    }
    A.position = A.position.concat(bp, B.position);
    A.rotation = A.rotation.concat(br, B.rotation);
    if (hasFov) A.fov = fa.concat(bp.map(function (_, i) { return +lerp(fa[nA - 1], fb[0], smoother((i + 1) / (nBr + 1))).toFixed(2); }), fb);
    if (hasFocus) A.focus = ca.concat(bp.map(function (_, i) { return +lerp(ca[nA - 1], cb[0], smoother((i + 1) / (nBr + 1))).toFixed(3); }), cb);
    A.frameCount = A.position.length;
    A.duration = A.frameCount / (A.frameRate || FPS);
    rec.cinema = rec.cinema || {};
    (rec.cinema.appended = rec.cinema.appended || []).push(more.cinema);
    return rec;
  }
  function appendShot(pathRef, type, opts) {
    var r = recorder();
    if (!r) throw new Error("Camera recorder not ready");
    var idx = pathIdx(pathRef);
    var rec = r.allRecordings[idx];
    if (!rec) throw new Error("No camera path " + pathRef);
    var o = Object.assign({}, opts || {});
    var more = build(rec.name, type, o);
    concat(rec, more, o.bridge);
    refreshAfterPaths(idx, "Append shot: " + SHOTS[shotId(type)].label);
    return idx;
  }

  /* ───────────────────────── per-frame extras (editor) ───────────────────────── */
  function sample(arr, f) {
    if (!arr || !arr.length) return null;
    f = clamp(f, 0, arr.length - 1);
    var i0 = Math.floor(f), i1 = Math.min(i0 + 1, arr.length - 1), a = f - i0;
    var v0 = +arr[i0], v1 = +arr[i1];
    if (!isFinite(v0)) return isFinite(v1) ? v1 : null;
    if (!isFinite(v1)) return v0;
    return v0 + (v1 - v0) * a;
  }
  var focusDriven = false;
  // Does any camera path of the project carry a focus track (rack focus)? Then
  // bokeh_dof is that shot's lens: it is switched off on every other path.
  function anyFocusPath() {
    var r = recorder();
    return !!(r && r.allRecordings && r.allRecordings.some(function (x) { return x && x.step_1 && x.step_1.focus && x.step_1.focus.length; }));
  }
  function driveFocus(v) {
    var pp = ppComp();
    if (!pp || !pp.fx || !pp.list) return;
    // post-processing.js setPathFocus: number = focus distance, false = lens off, null = stack as authored
    if (typeof pp.setPathFocus === "function") {
      pp.setPathFocus(v != null && isFinite(v) ? +v : anyFocusPath() ? false : null);
      return;
    }
    if (v == null) {
      if (focusDriven) { focusDriven = false; try { pp.apply(); } catch (e) {} }
      return;
    }
    if (!pp.list.some(function (e) { return e && e.type === "bokeh_dof"; })) return;
    var list = pp.list.map(function (e) {
      return e && e.type === "bokeh_dof" ? Object.assign({}, e, { params: Object.assign({}, e.params || {}, { focus: v }) }) : e;
    });
    var cam = (pp.el.sceneEl || pp.el).camera;
    try { pp.fx.set(list, cam); focusDriven = true; } catch (e) {}
  }
  function setFov(el, v) {
    if (!el) return;
    var cd = el.getAttribute("camera");
    if (!cd) return;
    if (v == null) {
      if (el.__iasBaseFov == null) return;
      var b = el.__iasBaseFov;
      el.__iasBaseFov = null;
      el.setAttribute("camera", "fov", b);
    } else {
      if (el.__iasBaseFov == null) el.__iasBaseFov = +cd.fov || BASE_FOV;
      if (Math.abs((+cd.fov || 0) - v) < 0.01) return;
      el.setAttribute("camera", "fov", v);
    }
    try { IAS.sync && IAS.sync.fitCamera && IAS.sync.fitCamera(el.sceneEl); } catch (e) {}
  }
  /** Called by the editor scroll-animator after it placed the camera at (fractional) frame f. */
  function applyFrameExtras(el, st, f) {
    if (!st) return;
    setFov(el, st.fov && st.fov.length ? sample(st.fov, f) : null);
    driveFocus(st.focus && st.focus.length ? sample(st.focus, f) : null);
  }

  /* ───────────────────────── moods ───────────────────────── */
  var MOODS = [
    { id: "serious-investigation", label: "Serious investigation", tone: "Muted, cool and contrasty: documentary weight.",
      swatch: ["#1c2026", "#56616c", "#c9d1d9"],
      lighting: { preset: "overcast", intensity: 0.85, sunColor: "#dde5ee", envIntensity: 0.45 },
      sky: "#1c2026",
      effects: [
        { type: "grade", params: { contrast: 0.18, saturation: -0.38, temperature: -0.18, lift: -0.02, gain: 0.96 } },
        { type: "vignette", params: { amount: 0.45, softness: 0.55, color: "#000000" } },
        { type: "film", params: { intensity: 0.12, grayscale: false } },
      ],
      slide: { background: "#111418", opacity: 88, textColor: "#e9e6df", position: "left" },
      camera: { ease: "inOut", pace: 1.25 } },
    { id: "upbeat-explainer", label: "Upbeat explainer", tone: "Bright, saturated and quick: friendly clarity.",
      swatch: ["#bfe3ff", "#ffcf4a", "#ff6b4a"],
      lighting: { preset: "daylight", intensity: 1.1, elevation: 55 },
      sky: "#bfe3ff",
      effects: [
        { type: "grade", params: { exposure: 0.08, contrast: 0.08, saturation: 0.22, temperature: 0.05 } },
        { type: "bloom", params: { strength: 0.2, radius: 0.35, threshold: 0.95 } },
      ],
      slide: { background: "#ffffff", opacity: 96, textColor: "#1b1a17", position: "right" },
      camera: { ease: "out", pace: 0.8 } },
    { id: "nostalgic-history", label: "Nostalgic history", tone: "Warm, faded film: memory and time.",
      swatch: ["#e9d9bd", "#b07a45", "#5a3d26"],
      lighting: { preset: "golden", intensity: 0.9, elevation: 22 },
      sky: "#e6d5b8",
      effects: [
        { type: "grade", params: { temperature: 0.35, saturation: -0.28, contrast: -0.04, lift: 0.04 } },
        { type: "film_look", params: { grain: 0.38, grainSize: 1.3, halation: 0.35, weave: 0.25, fade: 0.1, warmth: 0.3, vignette: 0.4 } },
      ],
      slide: { background: "#f3e9d6", opacity: 92, textColor: "#3b2f22", position: "center" },
      camera: { ease: "smooth", pace: 1.3 } },
    { id: "cinematic-drama", label: "Cinematic drama", tone: "Low sun, teal and orange, deep shadows.",
      swatch: ["#0e0f14", "#1f6e79", "#e0823a"],
      lighting: { preset: "golden", intensity: 1.15, elevation: 9, azimuth: -80 },
      sky: "#0e0f14",
      effects: [
        { type: "lut", params: { look: "teal_orange", intensity: 0.6 } },
        { type: "grade", params: { contrast: 0.22, saturation: 0.05, lift: -0.03 } },
        { type: "bloom", params: { strength: 0.35, radius: 0.5, threshold: 0.85 } },
        { type: "vignette", params: { amount: 0.55, softness: 0.5, color: "#000000" } },
        { type: "film_look", params: { grain: 0.18, halation: 0.25, weave: 0.1, fade: 0.03, warmth: 0.05, vignette: 0.2 } },
      ],
      slide: { background: "#000000", opacity: 70, textColor: "#ffffff", position: "bottom" },
      camera: { ease: "smooth", pace: 1.4 } },
    { id: "calm-nature", label: "Calm nature", tone: "Soft daylight, gentle haze, unhurried.",
      swatch: ["#d6e8e1", "#7fa88f", "#3f5a48"],
      lighting: { preset: "daylight", intensity: 0.9, elevation: 35, sunColor: "#fff1d6" },
      sky: "#d6e8e1",
      effects: [
        { type: "height_fog", params: { color: "#cfdcd6", density: 0.02, falloff: 0.3, sunGlow: 0.6 } },
        { type: "grade", params: { saturation: 0.06, temperature: 0.1, contrast: -0.05 } },
        { type: "bloom", params: { strength: 0.15, radius: 0.6, threshold: 0.95 } },
      ],
      slide: { background: "#f7f5ef", opacity: 90, textColor: "#2f3a33", position: "left" },
      camera: { ease: "smooth", pace: 1.5 } },
    { id: "clean-product", label: "Clean product", tone: "Neutral studio light, crisp and bright.",
      swatch: ["#f4f4f2", "#c9c9c4", "#1d1d1f"],
      lighting: { preset: "studio", intensity: 1.0 },
      sky: "#f4f4f2",
      effects: [
        { type: "grade", params: { exposure: 0.05, contrast: 0.06, saturation: 0.02 } },
        { type: "sharpen", params: { amount: 0.25 } },
        { type: "vignette", params: { amount: 0.15, softness: 0.8, color: "#000000" } },
      ],
      slide: { background: "#ffffff", opacity: 100, textColor: "#111111", position: "right" },
      camera: { ease: "inOut", pace: 1.0 } },
    { id: "night-city", label: "Night city", tone: "Dark blues, glowing practicals, neon bloom.",
      swatch: ["#05070d", "#2c3d6e", "#ffb45e"],
      lighting: { preset: "night", intensity: 1.1 },
      sky: "#05070d",
      effects: [
        { type: "bloom", params: { strength: 0.9, radius: 0.5, threshold: 0.6 } },
        { type: "grade", params: { temperature: -0.25, contrast: 0.15, saturation: 0.12 } },
        { type: "chromatic", params: { amount: 0.002 } },
        { type: "vignette", params: { amount: 0.5, softness: 0.5, color: "#000000" } },
      ],
      slide: { background: "#0b0e1a", opacity: 82, textColor: "#e6ecff", position: "left" },
      camera: { ease: "inOut", pace: 1.15 } },
    { id: "data-newsroom", label: "Data newsroom", tone: "Cool neutral, clean, focused on information.",
      swatch: ["#101820", "#2e8c99", "#f2f5f7"],
      lighting: { preset: "studio", intensity: 0.9, envIntensity: 0.5 },
      sky: "#101820",
      effects: [
        { type: "grade", params: { contrast: 0.1, saturation: -0.12, temperature: -0.1 } },
        { type: "vignette", params: { amount: 0.25, softness: 0.7, color: "#000000" } },
      ],
      slide: { background: "#0f1720", opacity: 90, textColor: "#f2f5f7", position: "right" },
      camera: { ease: "inOut", pace: 0.9 } },
  ];
  function moodById(id) {
    var s = String(id || "").toLowerCase().replace(/[\s_]+/g, "-");
    for (var i = 0; i < MOODS.length; i++) if (MOODS[i].id === s || MOODS[i].label.toLowerCase() === String(id).toLowerCase()) return MOODS[i];
    return null;
  }
  function sceneBounds() {
    var T = window.THREE;
    var box = T ? new T.Box3() : null;
    targets().forEach(function (t) {
      try { t.el.object3D.updateMatrixWorld(true); box.expandByObject(t.el.object3D); } catch (e) {}
    });
    if (!box || box.isEmpty() || !isFinite(box.min.x)) return { center: [0, 0, 0], size: 20 };
    var c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
    return { center: [c.x, box.min.y, c.z], size: Math.max(s.x, s.z) };
  }
  function setInput(id, val, evt) {
    var el = $(id);
    if (!el || val == null) return;
    el.value = String(val);
    el.dispatchEvent(new Event(evt, { bubbles: true }));
  }
  function setSlideStyle(o, brandOn) {
    var s = scroller();
    if (!brandOn) {
      setInput("overlay-bg-color", o.background, "change");
      if (o.opacity != null) setInput("overlay-bg-opacity", Math.round(o.opacity), "input");
      setInput("overlay-text-color", o.textColor, "input");
    }
    if (o.position) setInput("overlay-dock-select", o.position, "change");
    if (s) {
      if (o.position) s.overlayDock = o.position;
      if (!brandOn) {
        if (o.textColor) s.overlayTextColor = o.textColor;
        if (o.background) s.overlayBgColor = o.background;
        if (o.opacity != null) s.overlayBgOpacity = o.opacity / 100;
      }
      try { s.updateOverlayStyles && s.updateOverlayStyles(); } catch (e) {}
    }
  }
  function activeBrand() {
    try { return IAS.brand && IAS.brand.get ? IAS.brand.get() : null; } catch (e) { return null; }
  }
  /**
   * Applies a mood. opts: {history:false|label, lighting:false, effects:false, slides:false, sky:false}
   */
  function applyMood(id, opts) {
    opts = opts || {};
    var M = moodById(id);
    if (!M) throw new Error('Unknown mood "' + id + '" (use ' + MOODS.map(function (m) { return m.id; }).join(", ") + ")");
    var brand = activeBrand();
    if (opts.lighting !== false && IAS.lighting && IAS.lighting.set) {
      var b = sceneBounds();
      var L = Object.assign({ center: b.center, area: Math.max(20, Math.min(200, b.size * 1.6)) }, M.lighting);
      try { IAS.lighting.set(L); } catch (e) { console.warn("[IAS.cinema] lighting", e); }
    }
    if (opts.sky !== false) {
      var s = sceneEl();
      var sky = s.querySelector("a-sky");
      if (!sky) { sky = document.createElement("a-sky"); sky.setAttribute("radius", 5000); s.appendChild(sky); }
      sky.setAttribute("color", M.sky);
    }
    if (opts.effects !== false) {
      var FX = window.IAS_FX;
      var keep = fxList().filter(function (e) { return e && e.type === "bokeh_dof"; }); // a rack-focus lens stays
      var list = keep.concat(M.effects.filter(function (e) { return !FX || !FX.EFFECTS || FX.EFFECTS[e.type]; }).map(function (e) {
        return { type: e.type, on: true, params: Object.assign({}, e.params) };
      }));
      setFxList(list);
    }
    if (opts.slides !== false) setSlideStyle(M.slide, !!brand);
    state.mood = M.id;
    state.ease = M.camera.ease;
    state.pace = M.camera.pace;
    try { window.dispatchEvent(new CustomEvent("ias:mood", { detail: { mood: M.id } })); } catch (e) {}
    if (opts.history !== false && !(IAS.templates && IAS.templates.isBuilding && IAS.templates.isBuilding())) {
      try { IAS.history && IAS.history.capture && IAS.history.capture(typeof opts.history === "string" ? opts.history : "Mood: " + M.label); } catch (e) {}
    }
    renderMoodPanel();
    return M.id;
  }

  // Snapshot of everything a mood touches (for Revert / compare in the picker).
  function moodSnapshot() {
    var s = sceneEl();
    var lights = [];
    Array.prototype.forEach.call(s.querySelectorAll("[data-ias-light]"), function (el) {
      try { el.flushToDOM(); } catch (e) {}
      var raw = function (k) { return HTMLElement.prototype.getAttribute.call(el, k); };
      var l = { role: raw("data-ias-light") || "", id: el.id || "" };
      ["position", "rotation", "light", "ias-env", "data-ias-name"].forEach(function (k) { var v = raw(k); if (v != null && v !== "") l[k] = v; });
      lights.push(l);
    });
    var sky = s.querySelector("a-sky");
    var slide = {};
    ["overlay-bg-color", "overlay-bg-opacity", "overlay-text-color", "overlay-dock-select"].forEach(function (k) { var e = $(k); if (e) slide[k] = e.value; });
    return { lights: lights, sky: sky ? sky.getAttribute("color") : null, fx: fxList(), slide: slide, state: Object.assign({}, state) };
  }
  function restoreSnapshot(snap) {
    var s = sceneEl();
    Array.prototype.forEach.call(s.querySelectorAll("[data-ias-light]"), function (el) { el.remove(); });
    snap.lights.forEach(function (l) {
      var el = document.createElement("a-entity");
      el.setAttribute("data-ias-light", l.role || "light");
      if (l.id) el.id = l.id;
      ["position", "rotation", "data-ias-name", "light", "ias-env"].forEach(function (k) { if (l[k] != null) el.setAttribute(k, l[k]); });
      s.appendChild(el);
    });
    if (!snap.lights.length) {
      setTimeout(function () {
        var sys = s.systems && s.systems.light;
        if (!sys || s.querySelector("[light]:not([data-aframe-default-light])")) return;
        sys.userDefinedLights = false; sys.defaultLights = false;
        try { sys.setupDefaultLights(); } catch (e) {}
      }, 0);
    }
    var sky = s.querySelector("a-sky");
    if (sky && snap.sky) sky.setAttribute("color", snap.sky);
    setFxList(snap.fx);
    setInput("overlay-bg-color", snap.slide["overlay-bg-color"], "change");
    setInput("overlay-bg-opacity", snap.slide["overlay-bg-opacity"], "input");
    setInput("overlay-text-color", snap.slide["overlay-text-color"], "input");
    setInput("overlay-dock-select", snap.slide["overlay-dock-select"], "change");
    var sc = scroller();
    if (sc) {
      if (snap.slide["overlay-dock-select"]) sc.overlayDock = snap.slide["overlay-dock-select"];
      if (snap.slide["overlay-text-color"]) sc.overlayTextColor = snap.slide["overlay-text-color"];
      if (snap.slide["overlay-bg-color"]) sc.overlayBgColor = snap.slide["overlay-bg-color"];
      if (snap.slide["overlay-bg-opacity"]) sc.overlayBgOpacity = +snap.slide["overlay-bg-opacity"] / 100;
      try { sc.updateOverlayStyles && sc.updateOverlayStyles(); } catch (e) {}
    }
    Object.assign(state, snap.state);
  }

  // Small JPEG of the stage, rendered now (WebGL buffers are only valid right after a render).
  function grabStage(w) {
    var s = sceneEl();
    if (!s || !s.renderer || !s.camera || !s.canvas) return null;
    try {
      s.renderer.render(s.object3D, s.camera);
      var c = s.canvas, W = w || 320, H = Math.round((W * c.height) / Math.max(1, c.width));
      var cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      cv.getContext("2d").drawImage(c, 0, 0, W, H);
      return cv.toDataURL("image/jpeg", 0.8);
    } catch (e) { return null; }
  }
  function frames(n) {
    return new Promise(function (res) {
      var i = 0;
      (function step() { if (++i >= n) res(); else requestAnimationFrame(step); })();
    });
  }

  /* ───────────────────────── project data ───────────────────────── */
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasCinema) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { if (d && typeof d === "object") d.cinema = { mood: state.mood, ease: state.ease, pace: state.pace }; } catch (e) {}
      return d;
    };
    if (typeof res === "function") {
      proto.restoreScene = function (data) {
        var r = res.apply(this, arguments);
        try {
          var c = data && data.cinema;
          if (c && typeof c === "object") {
            state.mood = c.mood || null;
            state.ease = c.ease || "inOut";
            state.pace = num(c.pace, 1);
          } else if (data && !("cinema" in data)) { state.mood = null; state.ease = "inOut"; state.pace = 1; }
          renderMoodPanel();
        } catch (e) {}
        return r;
      };
    }
    proto.__iasCinema = true;
    return true;
  }

  /* ───────────────────────── editor UI ───────────────────────── */
  var CSS = [
    ".iasc{font-size:13px;color:var(--text,#1b1a17)}",
    ".iasc h4{margin:12px 0 6px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted,#6b6358)}",
    ".iasc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px}",
    ".panel .iasc-card{width:auto;font-weight:400;display:flex;flex-direction:column;align-items:stretch;gap:3px;padding:5px;border:1px solid var(--rule,#d9d1c3);border-radius:6px;background:var(--surface,#fbf8f2);cursor:pointer;text-align:left;font:inherit;color:inherit}",
    ".panel .iasc-card:hover,.panel .iasc-mood:hover,.panel .iasc-btn:not(.primary):not(.active):hover{border-color:var(--rule-strong,#c3b9a7);background:var(--paper,#f4efe6);color:inherit}",
    ".panel .iasc-btn.primary:hover{background:var(--accent-hover,#b8371f)}",
    ".panel .iasc-card[aria-pressed=true]{border-color:var(--accent,#d6452f);box-shadow:0 0 0 2px var(--accent-soft,#f7ddd5)}",
    ".panel .iasc-card svg{width:100%;height:auto;display:block;background:var(--paper-2,#eae3d6);border-radius:4px}",
    ".panel .iasc-card strong{font-size:11.5px;font-weight:600;line-height:1.2}",
    ".iasc-desc{margin:6px 0;color:var(--text-muted,#6b6358);font-size:12px;min-height:2.4em}",
    ".iasc-row{display:flex;gap:6px;align-items:center;margin:5px 0;flex-wrap:wrap}",
    ".iasc-row label{flex:0 0 92px;font-size:12px;color:var(--text-2,#3d3830)}",
    ".iasc-row select,.iasc-row input[type=number]{flex:1;min-width:0;padding:4px 6px;border:1px solid var(--rule,#d9d1c3);border-radius:4px;background:#fff;font:inherit}",
    ".iasc-row input[type=range]{flex:1;min-width:0}",
    ".iasc-row output{flex:0 0 36px;text-align:right;font-variant-numeric:tabular-nums;font-size:12px}",
    ".iasc-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}",
    ".panel .iasc-btn{flex:1 1 auto;width:auto;padding:7px 10px;border:1px solid var(--rule-strong,#c3b9a7);border-radius:5px;background:var(--surface,#fbf8f2);cursor:pointer;font:inherit;font-size:12.5px;color:inherit}",
    ".panel .iasc-btn.primary{background:var(--accent,#d6452f);border-color:var(--accent,#d6452f);color:#fff}",
    ".panel .iasc-btn:disabled{opacity:.5;cursor:default}",
    ".panel .iasc-pick.active{background:var(--accent-2,#2e8c99);color:#fff;border-color:var(--accent-2,#2e8c99)}",
    ".iasc-note{font-size:11.5px;color:var(--text-faint,#8a8172);margin:4px 0}",
    ".iasc-moods{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}",
    ".panel .iasc-mood{width:auto;font-weight:400;padding:7px;border:1px solid var(--rule,#d9d1c3);border-radius:6px;background:var(--surface,#fbf8f2);cursor:pointer;text-align:left;font:inherit;color:inherit}",
    ".panel .iasc-mood[aria-pressed=true]{border-color:var(--accent,#d6452f);box-shadow:0 0 0 2px var(--accent-soft,#f7ddd5)}",
    ".panel .iasc-mood strong{display:block;font-size:12px}",
    ".panel .iasc-mood small{display:block;font-size:11px;color:var(--text-muted,#6b6358);line-height:1.25;margin-top:2px}",
    ".iasc-sw{display:flex;gap:2px;margin-bottom:5px}.iasc-sw i{flex:1;height:10px;border-radius:2px}",
    ".iasc-ba{position:relative;margin-top:8px;border-radius:6px;overflow:hidden;background:#000;aspect-ratio:16/9}",
    ".iasc-ba img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
    ".iasc-ba .after{clip-path:inset(0 0 0 var(--cut,50%))}",
    ".iasc-ba span{position:absolute;top:4px;font-size:10px;background:rgba(0,0,0,.55);color:#fff;padding:1px 5px;border-radius:3px}",
    ".iasc-ba input{position:absolute;left:0;right:0;bottom:4px;width:100%}",
    "@media (prefers-reduced-motion: reduce){.iasc-card svg *{animation:none!important}}",
  ].join("\n");

  // Tiny looping diagrams: subject (filled), camera (triangle = its view), drawn top-down or side-on.
  function svgFor(id) {
    // camera icon looks toward +x; `g(pre, anims, rot)` wraps it with a transform and animations
    var ICON = '<polygon points="0,-5 9,-11 9,1" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="-6" y="-8" width="7" height="6" rx="1" fill="currentColor"/>';
    var D = "2.6s";
    function g(pre, anims, rot) { return "<g" + (pre ? ' transform="' + pre + '"' : "") + ">" + (rot ? '<g transform="rotate(' + rot + ')">' + ICON + "</g>" : ICON) + anims + "</g>"; }
    function mv(path, auto, dur) { return '<animateMotion dur="' + (dur || D) + '" repeatCount="indefinite" path="' + path + '"' + (auto ? ' rotate="auto"' : "") + "/>"; }
    function spin(vals, keys, dur) { return '<animateTransform attributeName="transform" type="rotate" values="' + vals + '"' + (keys ? ' keyTimes="' + keys + '"' : "") + ' dur="' + (dur || D) + '" repeatCount="indefinite" additive="sum"/>'; }
    var subj = '<circle cx="60" cy="30" r="8" fill="#d6452f"/>';
    var ground = '<line x1="0" y1="52" x2="120" y2="52" stroke="#8a8172"/>';
    var dash = function (d) { return '<path d="' + d + '" fill="none" stroke="#c3b9a7" stroke-dasharray="2 3"/>'; };
    var body;
    switch (id) {
      case "dolly-in": body = subj + g("translate(0,35)", mv("M8,0 L34,0")); break;
      case "dolly-out": body = subj + g("translate(0,35)", mv("M34,0 L8,0")); break;
      case "truck": body = '<circle cx="62" cy="12" r="6" fill="#d6452f"/><rect x="34" y="20" width="6" height="12" fill="#8a8172"/>' + g("", mv("M14,48 L104,48"), -90); break;
      case "crane-up": body = '<rect x="54" y="30" width="14" height="22" fill="#d6452f"/>' + ground + g("", mv("M18,44 Q20,20 26,10") + spin("0;35;0")); break;
      case "crane-down": body = '<rect x="54" y="30" width="14" height="22" fill="#d6452f"/>' + ground + g("", mv("M26,10 Q20,20 18,44") + spin("35;0;35")); break;
      case "pedestal-up": body = '<rect x="56" y="6" width="12" height="46" fill="#d6452f"/>' + ground + g("", mv("M24,46 L24,12")); break;
      case "pedestal-down": body = '<rect x="56" y="6" width="12" height="46" fill="#d6452f"/>' + ground + g("", mv("M24,12 L24,46")); break;
      case "orbit": body = subj + '<circle cx="60" cy="30" r="22" fill="none" stroke="#c3b9a7" stroke-dasharray="2 3"/>' + g("", mv("M60,8 A22,22 0 1,1 59.9,8", true, "3.4s"), 90); break;
      case "reveal-orbit": body = subj + dash("M14,46 Q24,8 60,8") + g("", mv("M14,46 Q24,8 60,8", true), 70); break;
      case "push-past": body = '<circle cx="92" cy="30" r="7" fill="#d6452f"/><rect x="44" y="18" width="10" height="20" rx="2" fill="#8a8172"/>' + g("", mv("M8,30 Q46,52 72,30", true)); break;
      case "whip-pan": body = '<circle cx="20" cy="12" r="6" fill="#d6452f"/><circle cx="100" cy="12" r="6" fill="#2e8c99"/>' + g("translate(60,48)", spin("-145;-145;-35;-35;-145", "0;.35;.5;.85;1")); break;
      case "dolly-zoom": body = '<rect x="0" y="0" width="120" height="60" fill="url(#iascz)"/><circle cx="60" cy="30" r="9" fill="#d6452f"/><polygon fill="none" stroke="currentColor" stroke-width="1.2"><animate attributeName="points" dur="' + D + '" repeatCount="indefinite" values="6,30 52,24 52,36;32,30 52,12 52,48;6,30 52,24 52,36"/></polygon>'; break;
      case "rack-focus": body = '<circle cx="42" cy="32" r="10" fill="#d6452f"><animate attributeName="opacity" values="1;1;.3;.3;1" keyTimes="0;.3;.5;.8;1" dur="' + D + '" repeatCount="indefinite"/></circle><circle cx="88" cy="22" r="7" fill="#2e8c99"><animate attributeName="opacity" values=".3;.3;1;1;.3" keyTimes="0;.3;.5;.8;1" dur="' + D + '" repeatCount="indefinite"/></circle>' + g("translate(12,40)", ""); break;
      case "handheld": body = subj + g("translate(22,32)", '<animateTransform attributeName="transform" type="translate" values="0,0;1,-1.5;-1,1;1.5,.5;0,0" dur="1.7s" repeatCount="indefinite" additive="sum"/>'); break;
      case "fly-through": body = '<circle cx="60" cy="30" r="6" fill="#d6452f"/>' + dash("M6,50 C30,40 50,10 70,22 S100,52 114,14") + g("", mv("M6,50 C30,40 50,10 70,22 S100,52 114,14", true, "3s")); break;
      case "top-down-hero": body = '<rect x="54" y="34" width="12" height="18" fill="#d6452f"/>' + ground + dash("M60,6 Q24,8 22,46") + g("", mv("M60,6 Q24,8 22,46") + spin("90;10")); break;
      default: body = subj;
    }
    return '<svg viewBox="0 0 120 60" aria-hidden="true" focusable="false" style="color:var(--text,#1b1a17)"><defs><pattern id="iascz" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0,10 L10,0" stroke="#d9d1c3"/></pattern></defs>' + body + "</svg>";
  }

  var ui = { shot: "dolly-in", target: null, target2: null, picking: null, previewing: false };
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "html") el.innerHTML = attrs[k];
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null && attrs[k] !== false) el.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function toast(msg, kind) {
    try { if (IAS.toast) return IAS.toast(msg, kind || "info", 3500); } catch (e) {}
    console.info("[IAS.cinema] " + msg);
  }

  function mountShotTab() {
    var panel = $("camera-panel");
    if (!panel || $("iasc-shots-tab")) return !!panel;
    var tabs = panel.querySelector(".tabs-container");
    var wrapper = panel.querySelector(".tabs-wrapper");
    if (!tabs || !wrapper) return false;
    var btn = h("button", { class: "tab-header", type: "button", text: "Presets", title: "Ready-made camera moves: orbit, push-in, flyover…", id: "iasc-shots-tabbtn" });
    btn.addEventListener("click", function (e) {
      if (typeof window.switchCameraTab === "function") window.switchCameraTab(e, "iasc-shots-tab");
      renderTargets();
    });
    tabs.appendChild(btn);
    var tab = h("div", { id: "iasc-shots-tab", class: "tab-content hidden" });
    wrapper.appendChild(tab);
    var root = h("div", { class: "content-block iasc" });
    tab.appendChild(root);

    root.appendChild(h("p", { class: "iasc-note", text: "Pick a subject and a shot: the camera is framed from the object's size automatically." }));
    root.appendChild(h("h4", { text: "1 · Shot" }));
    var grid = h("div", { class: "iasc-grid", role: "group", "aria-label": "Shot presets" });
    ORDER.forEach(function (id) {
      var card = h("button", { type: "button", class: "iasc-card", "data-shot": id, "aria-pressed": String(id === ui.shot), title: SHOTS[id].desc });
      card.innerHTML = svgFor(id);
      card.appendChild(h("strong", { text: SHOTS[id].label }));
      card.addEventListener("click", function () { ui.shot = id; syncShotUI(); });
      grid.appendChild(card);
    });
    root.appendChild(grid);
    root.appendChild(h("p", { class: "iasc-desc", id: "iasc-desc" }));

    root.appendChild(h("h4", { text: "2 · Target" }));
    var tRow = h("div", { class: "iasc-row" }, [h("label", { for: "iasc-target", text: "Subject" }), h("select", { id: "iasc-target" }),
      h("button", { type: "button", class: "iasc-btn iasc-pick", id: "iasc-pick1", text: "Pick in scene", "aria-pressed": "false" })]);
    var t2Row = h("div", { class: "iasc-row", id: "iasc-t2row" }, [h("label", { for: "iasc-target2", id: "iasc-t2label", text: "Second subject" }), h("select", { id: "iasc-target2" }),
      h("button", { type: "button", class: "iasc-btn iasc-pick", id: "iasc-pick2", text: "Pick in scene", "aria-pressed": "false" })]);
    root.appendChild(tRow);
    root.appendChild(t2Row);

    root.appendChild(h("h4", { text: "3 · Parameters" }));
    function rng(id, label, min, max, step, val, fmt) {
      var out = h("output", { id: id + "-out", for: id });
      var inp = h("input", { type: "range", id: id, min: min, max: max, step: step, value: val });
      var upd = function () { out.textContent = fmt ? fmt(+inp.value) : inp.value; };
      inp.addEventListener("input", upd); upd();
      return h("div", { class: "iasc-row" }, [h("label", { for: id, text: label }), inp, out]);
    }
    root.appendChild(rng("iasc-frames", "Duration", 60, 900, 10, 240, function (v) { return (v / FPS).toFixed(1) + "s"; }));
    root.appendChild(rng("iasc-dist", "Distance", 0.4, 2.5, 0.05, 1, function (v) { return "×" + v.toFixed(2); }));
    root.appendChild(rng("iasc-height", "Height", -1, 2, 0.05, 0.3, function (v) { return v.toFixed(2); }));
    root.appendChild(rng("iasc-angle", "Angle", -180, 180, 5, 35, function (v) { return v + "°"; }));
    root.appendChild(rng("iasc-int", "Intensity", 0.25, 2, 0.05, 1, function (v) { return v.toFixed(2); }));
    var easeSel = h("select", { id: "iasc-ease" });
    [["", "Mood default"], ["inOut", "Ease in-out"], ["smooth", "Extra smooth"], ["out", "Ease out (settle)"], ["in", "Ease in (accelerate)"], ["linear", "Linear"], ["expo", "Snappy"]].forEach(function (o) {
      easeSel.appendChild(h("option", { value: o[0], text: o[1] }));
    });
    root.appendChild(h("div", { class: "iasc-row" }, [h("label", { for: "iasc-ease", text: "Ease" }), easeSel]));
    var dirSel = h("select", { id: "iasc-dir" });
    [["", "Default"], ["right", "Right"], ["left", "Left"], ["in", "In"], ["out", "Out"]].forEach(function (o) { dirSel.appendChild(h("option", { value: o[0], text: o[1] })); });
    root.appendChild(h("div", { class: "iasc-row" }, [h("label", { for: "iasc-dir", text: "Direction" }), dirSel]));

    root.appendChild(h("h4", { text: "4 · Use it" }));
    var appendSel = h("select", { id: "iasc-append-path", "aria-label": "Path to append to" });
    root.appendChild(h("div", { class: "iasc-btns" }, [
      h("button", { type: "button", class: "iasc-btn", id: "iasc-preview", text: "▶ Preview" }),
      h("button", { type: "button", class: "iasc-btn primary", id: "iasc-add", text: "Add as new path" }),
    ]));
    root.appendChild(h("div", { class: "iasc-row" }, [h("label", { for: "iasc-append-path", text: "Append to" }), appendSel,
      h("button", { type: "button", class: "iasc-btn", id: "iasc-append", text: "Append" })]));
    root.appendChild(h("p", { class: "iasc-note", id: "iasc-status", role: "status" }));

    $("iasc-pick1").addEventListener("click", function () { startPick(1); });
    $("iasc-pick2").addEventListener("click", function () { startPick(2); });
    $("iasc-target").addEventListener("change", function (e) { ui.target = e.target.value || null; });
    $("iasc-target2").addEventListener("change", function (e) { ui.target2 = e.target.value || null; });
    $("iasc-preview").addEventListener("click", function () { previewShot(); });
    $("iasc-add").addEventListener("click", function () {
      try {
        var o = uiOpts();
        var idx = addShot(SHOTS[ui.shot].label, ui.shot, o);
        status("Added “" + recorder().allRecordings[idx].name + "” (" + recorder().allRecordings[idx].step_1.frameCount + " frames). Scrub it on the timeline.");
        renderTargets();
      } catch (err) { status(err.message); }
    });
    $("iasc-append").addEventListener("click", function () {
      var v = $("iasc-append-path").value;
      if (v === "") { status("Choose a path to append to."); return; }
      try {
        var idx = appendShot(+v, ui.shot, uiOpts());
        status("Appended to “" + recorder().allRecordings[idx].name + "” (now " + recorder().allRecordings[idx].step_1.frameCount + " frames).");
        renderTargets();
      } catch (err) { status(err.message); }
    });
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) Array.prototype.forEach.call(grid.querySelectorAll("svg"), function (s) { try { s.pauseAnimations(); } catch (e) {} });
    syncShotUI();
    renderTargets();
    // Easiest first: open on Ready-made, then Point by point and Draw; Record
    // (W A S D keys and the mouse) moves to the end as the advanced option.
    try {
      tabs.insertBefore(btn, tabs.firstChild);
      var recBtn = Array.prototype.filter.call(tabs.querySelectorAll(".tab-header"), function (b) {
        return /record-live-tab/.test(b.getAttribute("onclick") || "");
      })[0];
      if (recBtn) {
        tabs.appendChild(recBtn);
        recBtn.title = "Advanced: fly through the scene with the W A S D keys and the mouse, and record it";
      }
      Array.prototype.forEach.call(wrapper.querySelectorAll(".tab-content"), function (c) { c.classList.toggle("hidden", c !== tab); });
      Array.prototype.forEach.call(tabs.querySelectorAll(".tab-header"), function (b) { b.classList.toggle("active", b === btn); });
    } catch (e) {}
    return true;
  }
  // Record tab: End / Preview / Save only make sense around a recording
  function syncRecordButtons() {
    var r = recorder();
    if (!r) return;
    var recording = !!r.isRecording;
    var cr = r.currentRecording;
    var has = !recording && !!(cr && cr.step_1 && cr.step_1.position && cr.step_1.position.length);
    var set = function (id, on, why) {
      var b = $(id);
      if (!b || b.disabled === !on) return;
      b.disabled = !on;
      b.title = on ? "" : why;
    };
    set("endButton", recording, "Start a recording first");
    set("play-current-recording-btn", has, "Record a camera move first");
    set("save-current-as-recording", has, "Record a camera move first");
  }
  setInterval(function () {
    var p = $("camera-panel");
    if (p && p.offsetParent !== null) syncRecordButtons();
  }, 400);
  function status(msg) { var s = $("iasc-status"); if (s) s.textContent = msg; }
  function syncShotUI() {
    var S = SHOTS[ui.shot];
    Array.prototype.forEach.call(document.querySelectorAll(".iasc-card"), function (c) { c.setAttribute("aria-pressed", String(c.getAttribute("data-shot") === ui.shot)); });
    var d = $("iasc-desc"); if (d) d.textContent = S.desc;
    var fr = $("iasc-frames");
    if (fr) { fr.value = Math.round(S.frames * (state.pace || 1)); fr.dispatchEvent(new Event("input")); }
    var needs = S.needs || [];
    var row = $("iasc-t2row"), lab = $("iasc-t2label");
    var show = needs.indexOf("target2") >= 0 || needs.indexOf("foreground") >= 0;
    if (row) row.style.display = show ? "" : "none";
    if (lab) lab.textContent = needs.indexOf("foreground") >= 0 ? "Foreground (optional)" : ui.shot === "rack-focus" ? "Far subject" : "Second subject";
  }
  function renderTargets() {
    var list = targets();
    ["iasc-target", "iasc-target2"].forEach(function (sid, n) {
      var sel = $(sid);
      if (!sel) return;
      var cur = n === 0 ? ui.target : ui.target2;
      sel.innerHTML = "";
      sel.appendChild(h("option", { value: "", text: n === 0 ? (list.length ? "Choose an object…" : "Origin (no objects yet)") : "None (automatic)" }));
      // plain names (no "#tpl-…" ids); a repeated name gets a number: "Pine 2"
      var seen = {};
      list.forEach(function (t) {
        var id = ensureId(t.el);
        var name = t.label.replace(/\s+#.*$/, "").replace(/^tpl-/, "").replace(/[-_]+/g, " ").trim() || "Object";
        name = name.charAt(0).toUpperCase() + name.slice(1);
        seen[name] = (seen[name] || 0) + 1;
        sel.appendChild(h("option", { value: id, text: seen[name] > 1 ? name + " " + seen[name] : name, title: name }));
      });
      if (cur && sel.querySelector('option[value="' + cur + '"]')) sel.value = cur;
      else if (n === 0 && list.length) { sel.value = ensureId(list[0].el); ui.target = sel.value; }
    });
    var ap = $("iasc-append-path"), r = recorder();
    if (ap && r) {
      var cv = ap.value;
      ap.innerHTML = "";
      ap.appendChild(h("option", { value: "", text: r.allRecordings.length ? "Choose a path…" : "No paths yet" }));
      r.allRecordings.forEach(function (rec, i) { ap.appendChild(h("option", { value: String(i), text: rec.name })); });
      if (cv) ap.value = cv;
    }
  }
  function uiOpts() {
    var S = SHOTS[ui.shot];
    var o = { target: ui.target ? "#" + ui.target : [0, 1, 0], frames: +$("iasc-frames").value, intensity: +$("iasc-int").value, angle: +$("iasc-angle").value };
    var tgt = resolve(o.target);
    var df = frameDist(tgt.radius, cameraFov(), 0.7);
    o.distance = +(df * +$("iasc-dist").value).toFixed(3);
    o.height = +(tgt.radius * +$("iasc-height").value).toFixed(3);
    var ez = $("iasc-ease").value; if (ez) o.ease = ez;
    var dr = $("iasc-dir").value; if (dr) o.direction = dr;
    if (ui.target2 && (S.needs || []).length) o.target2 = "#" + ui.target2;
    return o;
  }
  function startPick(which) {
    var s = sceneEl();
    if (!s || !s.canvas) return;
    if (ui.picking) { stopPick(); return; }
    var btn = $("iasc-pick" + which);
    btn.classList.add("active");
    btn.setAttribute("aria-pressed", "true");
    status("Click an object on the stage (Esc cancels).");
    var T = window.THREE;
    var onDown = function (e) {
      e.preventDefault();
      e.stopPropagation();
      var rect = s.canvas.getBoundingClientRect();
      var ndc = new T.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      var ray = new T.Raycaster();
      ray.setFromCamera(ndc, s.camera);
      var cands = targets();
      var objs = cands.map(function (t) { return t.el.object3D; });
      var hits = ray.intersectObjects(objs, true);
      var found = null;
      for (var i = 0; i < hits.length && !found; i++) {
        var o = hits[i].object;
        while (o && !found) {
          for (var j = 0; j < cands.length; j++) if (cands[j].el.object3D === o) { found = cands[j].el; break; }
          o = o.parent;
        }
      }
      stopPick();
      if (!found) { status("No object there. Try again or choose from the list."); return; }
      var id = ensureId(found);
      if (which === 1) ui.target = id; else ui.target2 = id;
      renderTargets();
      status("Target: " + labelOf(found));
    };
    var onKey = function (e) { if (e.key === "Escape") { stopPick(); status("Picking cancelled."); } };
    s.canvas.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    ui.picking = function () {
      s.canvas.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      btn.classList.remove("active");
      btn.setAttribute("aria-pressed", "false");
    };
  }
  function stopPick() { if (ui.picking) { var f = ui.picking; ui.picking = null; f(); } }

  /** Plays a recording on the stage camera (not registered), then restores the previous view. */
  function previewRecording(rec, seconds) {
    var sc = scroller();
    if (!sc || ui.previewing) return Promise.resolve(false);
    ui.previewing = true;
    var el = sc.el, o = el.object3D;
    var prev = { data: sc.animationData, steps: sc.steps, idx: sc.currentIndex, step: sc.currentStepIndex, pos: o.position.clone(), quat: o.quaternion.clone() };
    var actives = [];
    Array.prototype.forEach.call(document.querySelectorAll("a-scene [camera]"), function (c) {
      var cd = c.getAttribute("camera"); if (cd && cd.active) actives.push(c);
    });
    var cd0 = el.getAttribute("camera");
    if (!cd0.active) el.setAttribute("camera", "active", true);
    var lc = el.components["look-controls"];
    var lcWas = lc && lc.data && lc.data.enabled !== false;
    if (lc) el.setAttribute("look-controls", "enabled", false);
    sc.animationData = rec;
    sc.steps = ["step_1"];
    sc.currentStepIndex = 0;
    var n = rec.step_1.position.length;
    var dur = (seconds || Math.min(8, Math.max(2.5, n / FPS))) * 1000;
    var t0 = performance.now();
    var btn = $("iasc-preview"); if (btn) btn.disabled = true;
    return new Promise(function (res) {
      (function step(now) {
        var k = clamp((now - t0) / dur, 0, 1);
        try { sc.syncToFrame(k * (n - 1)); } catch (e) {}
        if (k < 1 && ui.previewing) return requestAnimationFrame(step);
        setTimeout(function () {
          sc.animationData = prev.data; sc.steps = prev.steps; sc.currentIndex = prev.idx; sc.currentStepIndex = prev.step;
          o.position.copy(prev.pos); o.quaternion.copy(prev.quat);
          setFov(el, null); driveFocus(null);
          if (lc && lcWas) el.setAttribute("look-controls", "enabled", true);
          if (!cd0.active && actives.length) actives.forEach(function (c) { c.setAttribute("camera", "active", true); });
          try { if (prev.data && sc.updateCameraPosition) sc.updateCameraPosition(prev.data[prev.steps[prev.step]]); } catch (e) {}
          ui.previewing = false;
          if (btn) btn.disabled = false;
          res(true);
        }, 400);
      })(t0);
    });
  }
  function previewShot() {
    try {
      var o = uiOpts();
      o.ensureEffect = SHOTS[ui.shot].focus ? true : o.ensureEffect;
      var rec = build("preview", ui.shot, o);
      status("Previewing " + SHOTS[ui.shot].label + "…");
      previewRecording(rec).then(function () { status("Preview done. Add it as a new path or append it to one."); });
    } catch (err) { status(err.message); }
  }

  /* ── Mood picker (Scene › Effects) ── */
  var moodUI = { before: null, snapBefore: null, pending: null };
  function mountMoodPanel() {
    var panel = $("effects-panel");
    if (!panel || $("iasc-mood-block")) return !!panel;
    var block = h("div", { class: "content-block iasc", id: "iasc-mood-block" });
    var h3 = panel.querySelector("h3");
    if (h3 && h3.nextSibling) panel.insertBefore(block, h3.nextSibling); else panel.appendChild(block);
    panel.insertBefore(h("hr"), block.nextSibling);
    renderMoodPanel();
    return true;
  }
  function renderMoodPanel() {
    var block = $("iasc-mood-block");
    if (!block) return;
    block.innerHTML = "";
    block.appendChild(h("h4", { text: "Mood" }));
    block.appendChild(h("p", { class: "iasc-note", text: "One click sets lighting, sky, the effect stack, caption style and the default camera pace for the story's tone." + (activeBrand() ? " Your brand kit keeps its caption colours and fonts." : "") }));
    var grid = h("div", { class: "iasc-moods", role: "group", "aria-label": "Moods" });
    MOODS.forEach(function (m) {
      var b = h("button", { type: "button", class: "iasc-mood", "data-mood": m.id, "aria-pressed": String(state.mood === m.id), title: m.tone });
      var sw = h("div", { class: "iasc-sw", "aria-hidden": "true" });
      m.swatch.forEach(function (c) { var i = document.createElement("i"); i.style.background = c; sw.appendChild(i); });
      b.appendChild(sw);
      b.appendChild(h("strong", { text: m.label }));
      b.appendChild(h("small", { text: m.tone }));
      b.addEventListener("click", function () { tryMood(m.id); });
      grid.appendChild(b);
    });
    block.appendChild(grid);
    var cmp = h("div", { id: "iasc-mood-compare" });
    block.appendChild(cmp);
    if (moodUI.pending) renderCompare();
  }
  function tryMood(id) {
    if (moodUI.pending) restoreSnapshot(moodUI.snapBefore); // switching between candidates: start from the original
    else { moodUI.snapBefore = moodSnapshot(); moodUI.before = grabStage(480); }
    moodUI.pending = id;
    applyMood(id, { history: false });
    renderCompare(true);
    var token = id;
    // HDR environments load asynchronously; give them a moment before the "after" picture.
    setTimeout(function () {
      frames(3).then(function () {
        if (moodUI.pending !== token) return;
        moodUI.after = grabStage(480);
        renderCompare();
      });
    }, 900);
  }
  function renderCompare(loading) {
    var host = $("iasc-mood-compare");
    if (!host) return;
    host.innerHTML = "";
    if (!moodUI.pending) return;
    var M = moodById(moodUI.pending);
    var ba = h("div", { class: "iasc-ba", style: "--cut:50%" });
    if (moodUI.before) ba.appendChild(h("img", { src: moodUI.before, alt: "Before" }));
    if (moodUI.after && !loading) ba.appendChild(h("img", { class: "after", src: moodUI.after, alt: "After: " + M.label }));
    ba.appendChild(h("span", { style: "left:4px", text: "Before" }));
    ba.appendChild(h("span", { style: "right:4px", text: loading ? "Rendering…" : M.label }));
    var sl = h("input", { type: "range", min: 0, max: 100, value: 50, "aria-label": "Compare before and after" });
    sl.addEventListener("input", function () { ba.style.setProperty("--cut", sl.value + "%"); });
    ba.appendChild(sl);
    host.appendChild(ba);
    host.appendChild(h("div", { class: "iasc-btns" }, [
      h("button", { type: "button", class: "iasc-btn primary", text: "Keep " + M.label, onclick: function () {
        var id = moodUI.pending;
        moodUI.pending = null; moodUI.snapBefore = null; moodUI.before = moodUI.after = null;
        try { IAS.history && IAS.history.capture && IAS.history.capture("Mood: " + moodById(id).label); } catch (e) {}
        renderMoodPanel();
        toast("Mood: " + moodById(id).label, "success");
      } }),
      h("button", { type: "button", class: "iasc-btn", text: "Revert", onclick: function () {
        restoreSnapshot(moodUI.snapBefore);
        moodUI.pending = null; moodUI.snapBefore = null; moodUI.before = moodUI.after = null;
        renderMoodPanel();
      } }),
    ]));
  }

  /* ───────────────────────── boot ───────────────────────── */
  function injectCss() {
    if ($("iasc-css")) return;
    var st = document.createElement("style");
    st.id = "iasc-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function boot() {
    injectCss();
    patchSceneManager();
    mountShotTab();
    mountMoodPanel();
    document.addEventListener("ias:navchange", function (e) {
      var st = e.detail && e.detail.stage;
      if (st === "camera") renderTargets();
      if (st === "scene") { // free editing: back to the normal lens
        var sc = scroller();
        if (sc && !ui.previewing) { setFov(sc.el, null); driveFocus(null); }
      }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", function () { patchSceneManager(); mountShotTab(); mountMoodPanel(); });

  IAS.cinema = {
    __iasCinema: true,
    shots: {
      list: function () { return ORDER.map(function (id) { return { id: id, label: SHOTS[id].label, desc: SHOTS[id].desc, needs: SHOTS[id].needs || [], frames: SHOTS[id].frames }; }); },
      has: function (t) { return !!shotId(t); },
      build: build,
      add: addShot,
      append: appendShot,
      concat: concat,
      targets: targets,
      resolve: resolve,
      preview: previewRecording,
      frameDistance: frameDist,
    },
    moods: {
      list: function () { return MOODS.map(function (m) { return { id: m.id, label: m.label, tone: m.tone }; }); },
      get: function (id) { var m = moodById(id); return m ? JSON.parse(JSON.stringify(m)) : null; },
      apply: applyMood,
      current: function () { return state.mood; },
      snapshot: moodSnapshot,
      restore: restoreSnapshot,
    },
    get defaults() { return { ease: state.ease, pace: state.pace }; },
    applyFrameExtras: applyFrameExtras,
    grabStage: grabStage,
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-web.js ===== */
try {
/* ias-web.js — opt-in web lookups (Wikipedia, Wikidata, your own search API) for the assistant
 * and AI drafts. Plain JS, classic script, window.IAS.
 *
 * Privacy first: OFF by default. When on, every lookup shows the exact query before it is sent
 * (Allow once / Always for this session / Cancel; optional auto-allow for Wikipedia + Wikidata).
 * Only the short query leaves the computer — never article text. A project can forbid lookups.
 *
 *   IAS.web.enabled()                    user setting ON and the project does not forbid it
 *   IAS.web.settings() / save(patch)     per browser (localStorage "ias.web"); keys in "ias.web.keys"
 *   IAS.web.projectPolicy() / setProjectPolicy("allow"|"block")   saved with the project (data.webPolicy)
 *   IAS.web.openSettings()               the settings dialog
 *   IAS.web.wikiSearch(q, {lang}) / wikiArticle(title, {section, find, lang}) / wikiSummary(title)
 *   IAS.web.wikidataSearch(q) / wikidataFacts(id)
 *   IAS.web.search(q)                    configured provider through the studio server (POST /api/web/search)
 *   IAS.web.readPage(url, {find})        readable text through the studio server (POST /api/web/fetch)
 *   IAS.web.factCheck(claim, {topic})    search → read → verdict hint + quotes + links
 *   IAS.web.duckduckgo(q)                DuckDuckGo Instant Answer (short abstract/definition; browser, CORS ok)
 *   IAS.web.waybackSnapshots(url,{from,to}) / waybackRead(url, date, {find}) / compareSnapshots(url, a, b)
 *                                        Internet Archive (availability API in the browser; CDX + snapshot text via the server)
 *   every call takes opts.ask(question, {warn, kind}) → Promise<"once"|"session"|"cancel">
 *   (the assistant shows it inline; default = a small dialog). Results: {ok, text, sources:[{title,url}], …}
 *   or {ok:false, error, offline?}.
 * Wikipedia / Wikidata are called from the browser (CORS, origin=*); search APIs and page reading
 * need the studio server (npm start or the desktop app) — see server-web.js.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.web) return;

  var LS = "ias.web", LS_KEYS = "ias.web.keys";
  var SNIP = 600, TIMEOUT = 9000, MAX_QUERY = 200;
  var PROVIDERS = {
    none: { label: "None (Wikipedia and Wikidata only)" },
    brave: { label: "Brave Search API (your key)", note: "Paid per request with a monthly free credit; sign up at brave.com/search/api. Results may not be stored without a custom plan." },
    google: { label: "Google Programmable Search — JSON API (your key + cx)", note: "Google says the Custom Search JSON API is closed to new customers, and existing customers must move off it by 1 January 2027. Only usable if you already have it." },
    searxng: { label: "SearXNG (your self-hosted server)", note: "Your own SearXNG address, e.g. http://searx.newsroom.lan. JSON output must be enabled in its settings.yml (search: formats: [html, json])." },
  };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function jget(k, d) { try { var v = JSON.parse(lsGet(k) || "null"); return v && typeof v === "object" ? v : d; } catch (e) { return d; } }
  function clip(t, n) { t = String(t == null ? "" : t).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function toast(m, k) { try { IAS.toast ? IAS.toast(m, k || "info") : console.info(m); } catch (e) {} }

  /* ═════════════ settings ═════════════ */
  var DEF = { on: false, autoWiki: false, lang: "en", provider: "none", serverKey: false, searxUrl: "" };
  function settings() { return Object.assign({}, DEF, jget(LS, {})); }
  function save(p) { var s = Object.assign(settings(), p || {}); lsSet(LS, JSON.stringify(s)); fire(); return s; }
  function keys() { return jget(LS_KEYS, {}); }
  function saveKeys(k) { lsSet(LS_KEYS, JSON.stringify(k || {})); }
  var policy = "allow"; // project policy (data.webPolicy)
  function projectPolicy() { return policy; }
  function setProjectPolicy(v) { policy = v === "block" ? "block" : "allow"; fire(); try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "web-policy" } })); } catch (e) {} }
  function enabled() { return !!settings().on && policy !== "block"; }
  function lang() { var l = String(settings().lang || "en").toLowerCase().replace(/[^a-z-]/g, ""); return l || "en"; }
  function providerConfigured() {
    var s = settings(), k = keys();
    if (s.provider === "brave") return !!(s.serverKey || k.brave);
    if (s.provider === "google") return !!(s.serverKey || (k.googleKey && k.googleCx));
    if (s.provider === "searxng") return !!(s.serverKey || s.searxUrl);
    return false;
  }
  function fire() { try { window.dispatchEvent(new CustomEvent("ias:web-settings", { detail: { enabled: enabled() } })); } catch (e) {} }
  function notice() {
    var s = settings();
    return "Web lookups are on: your short queries (never the article text) are sent to Wikipedia/Wikidata, DuckDuckGo Instant Answers or the Internet Archive when those are used" + (s.provider !== "none" ? " and " + (s.provider === "brave" ? "Brave Search" : s.provider === "google" ? "Google" : "your SearXNG server") : "") + ". You see each query before it is sent.";
  }

  // project data hook (SceneManager capture/restore, like ias-trust.js)
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasWeb) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () { var d = cap.apply(this, arguments); try { if (d && typeof d === "object" && policy === "block") d.webPolicy = "block"; } catch (e) {} return d; };
    proto.restoreScene = function (data) { var r = res.apply(this, arguments); try { policy = data && data.webPolicy === "block" ? "block" : "allow"; fire(); } catch (e) {} return r; };
    proto.__iasWeb = true;
    return true;
  }

  /* ═════════════ consent ═════════════ */
  var sessionOk = {}; // kind → true ("Always for this session")
  function privateText(extra) {
    var t = String(extra || "");
    try { if (IAS.trust && IAS.trust.articleText) t += "\n" + IAS.trust.articleText(); } catch (e) {}
    try { var ta = document.getElementById("ias-dr-text"); if (ta && ta.value) t += "\n" + ta.value; } catch (e) {}
    return t.toLowerCase().replace(/[“”"‘’']/g, "").replace(/\s+/g, " ");
  }
  // a quoted phrase (≥ 3 words) from the user's unpublished text inside the query → warn
  function quotedWarning(query, extra) {
    var qs = [], m, re = /["“]([^"”]{8,})["”]/g;
    while ((m = re.exec(query))) qs.push(m[1]);
    var w = query.split(/\s+/);
    for (var i = 0; i + 6 <= w.length; i++) qs.push(w.slice(i, i + 6).join(" "));
    var pt = null;
    for (var k = 0; k < qs.length; k++) {
      var ph = qs[k].toLowerCase().replace(/[“”"‘’']/g, "").replace(/\s+/g, " ").trim();
      if (ph.split(" ").length < 3) continue;
      pt = pt || privateText(extra);
      if (pt.indexOf(ph) >= 0) return "This query contains words quoted from your unpublished notes or article (“" + clip(qs[k], 60) + "”). Search engines may log queries.";
    }
    return null;
  }
  function cleanQuery(q) {
    q = String(q == null ? "" : q).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
    if (!q) throw userErr("The search is empty.");
    if (q.length > MAX_QUERY) throw userErr("That query is too long (" + q.length + " characters). Web lookups send short queries only (up to " + MAX_QUERY + "), never article text.");
    return q;
  }
  function userErr(msg, extra) { var e = new Error(msg); e.user = true; Object.assign(e, extra || {}); return e; }
  async function consent(kind, question, opts) {
    opts = opts || {};
    if (!enabled()) throw userErr(policy === "block" ? "Web lookups are switched off for this project." : "Web lookups are off. Turn them on in Web lookups settings to let me check online.", { off: true });
    if (opts.preapproved) return true;
    var warn = opts.query ? quotedWarning(opts.query, opts.privateText) : null;
    var s = settings();
    if (!warn && (sessionOk[kind] || (s.autoWiki && (kind === "wikipedia" || kind === "wikidata")))) return true;
    var ask = opts.ask || dialogAsk;
    var ans = await ask(question, { warn: warn, kind: kind });
    if (ans === "session") { sessionOk[kind] = true; return true; }
    if (ans === "once" || ans === true) return true;
    throw userErr("Cancelled: nothing was sent.", { cancelled: true });
  }
  // default asker: a small modal with the exact query
  function dialogAsk(question, o) {
    return new Promise(function (resolve) {
      ensureCss();
      var back = document.createElement("div");
      back.className = "ias-web-back";
      back.innerHTML = '<div class="ias-web-dlg" role="dialog" aria-modal="true" aria-labelledby="ias-web-q"><h3 id="ias-web-q">' + esc(question) + "</h3>" +
        (o && o.warn ? '<p class="ias-web-warn">⚠ ' + esc(o.warn) + "</p>" : "") +
        '<p class="ias-web-small">Only this query is sent. Nothing from your article is uploaded.</p>' +
        '<div class="ias-web-btns"><button type="button" data-a="cancel">Cancel</button><button type="button" data-a="session">Always for this session</button><button type="button" class="pri" data-a="once">Allow once</button></div></div>';
      function done(v) { back.remove(); document.removeEventListener("keydown", key, true); resolve(v); }
      function key(e) { if (e.key === "Escape") { e.stopPropagation(); done("cancel"); } }
      back.addEventListener("click", function (e) { var b = e.target.closest("button[data-a]"); if (b) done(b.dataset.a); });
      document.addEventListener("keydown", key, true);
      document.body.appendChild(back);
      setTimeout(function () { var b = back.querySelector('[data-a="once"]'); b && b.focus(); }, 20);
    });
  }

  /* ═════════════ network helpers ═════════════ */
  function offline() { return typeof navigator !== "undefined" && navigator.onLine === false; }
  async function getJson(url, ms) {
    if (offline()) throw userErr("Offline: this computer has no internet connection, so nothing could be looked up.", { offline: true });
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, ms || TIMEOUT);
    try {
      var r = await fetch(url, { signal: ctl.signal, credentials: "omit", headers: { Accept: "application/json" } });
      if (!r.ok) throw userErr("The site answered " + r.status + (r.status === 404 ? " (not found)." : r.status === 429 ? " (too many requests — wait a moment)." : "."));
      return await r.json();
    } catch (e) {
      if (e.user) throw e;
      if (e.name === "AbortError") throw userErr("The site took too long to answer (over " + Math.round((ms || TIMEOUT) / 1000) + " s). Try again.");
      throw userErr(offline() ? "Offline: no internet connection." : "Could not reach the site (no internet, or it is blocked here).", { offline: true });
    } finally { clearTimeout(t); }
  }
  var serverState = null; // null = unknown, false = no studio server, object = status
  async function server() {
    if (serverState !== null) return serverState;
    try {
      var r = await fetch("/api/web/status", { credentials: "same-origin" });
      if (r.status === 401) serverState = { login: true };
      else serverState = r.ok ? await r.json() : false;
    } catch (e) { serverState = false; }
    return serverState;
  }
  async function postJson(path, body) {
    if (offline()) throw userErr("Offline: this computer has no internet connection.", { offline: true });
    var st = await server();
    if (!st) throw userErr("This needs the studio running on your office computer (or the desktop app): web search, reading pages, Census figures and weather go through it. This page is served by a plain file server; Wikipedia, Wikidata, USGS and FEMA still work.", { noServer: true });
    if (st.login) throw userErr("Please log in to the studio first.");
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 15000);
    try {
      var r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
      if (r.status === 404 || r.status === 405 || r.status === 501) { serverState = false; throw userErr("Web search and page reading need the studio running on your office computer (or the desktop app).", { noServer: true }); }
      var j = null; try { j = await r.json(); } catch (e) {}
      if (!r.ok || !j || !j.ok) throw userErr((j && j.error) || "The studio server could not do it (" + r.status + ").");
      return j;
    } catch (e) {
      if (e.user) throw e;
      if (e.name === "AbortError") throw userErr("That took too long (over 15 s). Try again.");
      throw userErr("Could not reach the studio server.");
    } finally { clearTimeout(t); }
  }
  function wrap(fn) {
    return async function () {
      try { return await fn.apply(null, arguments); } catch (e) {
        if (!e.user) console.warn("[IAS.web]", e);
        return { ok: false, error: e.user ? e.message : "Something went wrong: " + (e.message || e), offline: !!e.offline, off: !!e.off, cancelled: !!e.cancelled, noServer: !!e.noServer };
      }
    };
  }

  /* ═════════════ Wikipedia ═════════════ */
  function wikiBase(l) { return "https://" + (l || lang()) + ".wikipedia.org"; }
  function wikiUrl(title, l) { return wikiBase(l) + "/wiki/" + encodeURIComponent(String(title).replace(/ /g, "_")).replace(/%2C/g, ",").replace(/%3A/g, ":").replace(/%2F/g, "/"); }
  function src(title, url) { return { title: title, url: url, retrieved: today() }; }
  function cite(s) { return "Source: " + s.title + " — " + s.url + " (retrieved " + s.retrieved + ")"; }
  var cache = {};
  async function wikiSearchRaw(q, l) {
    var key = "s|" + l + "|" + q;
    if (cache[key]) return cache[key];
    var u = wikiBase(l) + "/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&generator=search&gsrlimit=3&gsrsearch=" + encodeURIComponent(q) +
      "&prop=extracts|info|pageprops&ppprop=disambiguation&inprop=url&exintro=1&explaintext=1&exlimit=3";
    var j = await getJson(u);
    var pages = ((j.query && j.query.pages) || []).sort(function (a, b) { return (a.index || 0) - (b.index || 0); });
    return (cache[key] = pages.map(function (p) { return { title: p.title, url: p.fullurl || wikiUrl(p.title, l), extract: p.extract || "", disambig: !!(p.pageprops && p.pageprops.disambiguation != null) || /\bmay (also )?refer to\b/.test(p.extract || "") }; }));
  }
  var wikiSearch = wrap(async function (q, opts) {
    opts = opts || {};
    q = cleanQuery(q);
    var l = opts.lang || lang();
    await consent("wikipedia", "Search Wikipedia" + (l !== "en" ? " (" + l + ")" : "") + " for “" + q + "”?", { query: q, ask: opts.ask, preapproved: opts.preapproved, privateText: opts.privateText });
    var res = await wikiSearchRaw(q, l);
    if (!res.length) return { ok: true, text: "No Wikipedia article found for “" + q + "”.", results: [], sources: [] };
    var out = res.slice(0, 3).map(function (r, i) { return { title: r.title, url: r.url, retrieved: today(), text: clip(r.extract, i === 0 ? SNIP : 220) }; });
    return { ok: true, results: out, sources: out.map(function (r) { return src(r.title, r.url); }),
      text: out.map(function (r, i) { return (i + 1) + ". " + r.title + " — " + r.url + "\n" + r.text; }).join("\n\n") + "\n(Wikipedia, retrieved " + today() + ")" };
  });
  async function wikiExtract(title, l) {
    var key = "x|" + l + "|" + title;
    if (cache[key]) return cache[key];
    var u = wikiBase(l) + "/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=extracts|info&inprop=url&explaintext=1&titles=" + encodeURIComponent(title);
    var j = await getJson(u, 12000);
    var p = j.query && j.query.pages && j.query.pages[0];
    if (!p || p.missing || !p.extract) return null;
    return (cache[key] = { title: p.title, url: p.fullurl || wikiUrl(p.title, l), text: p.extract });
  }
  // "== History ==" headings → sections
  function sectionsOf(text) {
    var out = [{ heading: "(lead)", level: 1, text: "" }], cur = out[0];
    String(text).split("\n").forEach(function (line) {
      var m = /^(=={1,4})\s*(.*?)\s*\1\s*$/.exec(line);
      if (m) { cur = { heading: m[2], level: m[1].length, text: "" }; out.push(cur); }
      else cur.text += line + "\n";
    });
    out.forEach(function (s) { s.text = s.text.replace(/\n{2,}/g, "\n").trim(); });
    return out;
  }
  function sentencesOf(text) { return String(text).replace(/\s+/g, " ").match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || []; }
  var STOP = { the: 1, a: 1, an: 1, of: 1, in: 1, on: 1, at: 1, to: 1, and: 1, or: 1, is: 1, was: 1, are: 1, were: 1, has: 1, had: 1, have: 1, it: 1, its: 1, by: 1, for: 1, with: 1, as: 1, that: 1, this: 1, from: 1, about: 1, around: 1, approximately: 1, roughly: 1, nearly: 1, some: 1, over: 1, more: 1, than: 1, when: 1, what: 1, which: 1, who: 1, how: 1, according: 1, wikipedia: 1, check: 1, did: 1, does: 1, be: 1, been: 1 };
  function kw(t) { return (String(t || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(function (w) { return !STOP[w] && w.length > 1; }); }
  var SYN = { residents: ["population", "inhabitants", "people"], inhabitants: ["population", "residents"], people: ["population"], founded: ["established", "founded", "chartered", "incorporated", "inception"], established: ["founded"], built: ["constructed", "completed", "opened"], opened: ["opened", "established"], population: ["residents", "inhabitants", "census"] };
  function expand(words) { var o = words.slice(); words.forEach(function (w) { (SYN[w] || []).forEach(function (s) { if (o.indexOf(s) < 0) o.push(s); }); }); return o; }
  function stem(w) { return w.replace(/(ing|ed|es|s)$/, ""); }
  // best passages for a set of words (sentence + neighbour)
  function passages(text, words, n, maxLen) {
    var ws = expand(words).map(stem), sents = sentencesOf(text), scored = [];
    sents.forEach(function (s, i) {
      var low = s.toLowerCase(), sc = 0;
      ws.forEach(function (w) { if (w && low.indexOf(w) >= 0) sc += w.length > 3 ? 2 : 1; });
      if (/\d/.test(s)) sc += 0.5;
      if (sc > 0) scored.push({ i: i, sc: sc });
    });
    scored.sort(function (a, b) { return b.sc - a.sc || a.i - b.i; });
    var used = {}, out = [];
    scored.forEach(function (x) {
      if (out.length >= n || used[x.i]) return;
      used[x.i] = 1;
      out.push({ text: clip(sents[x.i].trim(), maxLen || 320), score: x.sc });
    });
    return out;
  }
  var wikiArticle = wrap(async function (title, opts) {
    opts = opts || {};
    title = cleanQuery(title);
    var l = opts.lang || lang();
    await consent("wikipedia", "Open the Wikipedia article “" + title + "”" + (l !== "en" ? " (" + l + ")" : "") + "?", { query: title, ask: opts.ask, preapproved: opts.preapproved });
    var a = await wikiExtract(title, l);
    if (!a) {
      var hits = await wikiSearchRaw(title, l);
      if (hits[0]) a = await wikiExtract(hits[0].title, l);
    }
    if (!a) return { ok: true, text: "No Wikipedia article called “" + title + "”.", sources: [] };
    var s = src(a.title, a.url), secs = sectionsOf(a.text), body;
    if (opts.section) {
      var want = String(opts.section).toLowerCase();
      var hit = secs.filter(function (x) { return x.heading.toLowerCase() === want; })[0] || secs.filter(function (x) { return x.heading.toLowerCase().indexOf(want) >= 0; })[0];
      body = hit ? "Section “" + hit.heading + "”: " + clip(hit.text || "(no text in this section; see the next ones)", 1400) : "No section “" + opts.section + "”. Sections: " + secs.slice(1).map(function (x) { return x.heading; }).filter(function (hh, i, arr) { return arr.indexOf(hh) === i; }).slice(0, 25).join(", ");
    } else if (opts.find) {
      var ps = passages(a.text, kw(opts.find), 3);
      body = ps.length ? "Passages about “" + opts.find + "”:\n" + ps.map(function (p) { return "• “" + p.text + "”"; }).join("\n") : "Nothing about “" + opts.find + "” in this article. Lead: " + clip(secs[0].text, SNIP);
    } else {
      body = clip(secs[0].text, SNIP) + "\nSections: " + secs.slice(1).filter(function (x) { return x.level === 2; }).map(function (x) { return x.heading; }).slice(0, 20).join(", ");
    }
    return { ok: true, title: a.title, url: a.url, sources: [s], text: a.title + "\n" + body + "\n" + cite(s), fullText: a.text };
  });
  // REST summary (used for grounding drafts)
  var wikiSummary = wrap(async function (title, opts) {
    opts = opts || {};
    title = cleanQuery(title);
    var l = opts.lang || lang();
    await consent("wikipedia", "Read the Wikipedia summary of “" + title + "”?", { query: title, ask: opts.ask, preapproved: opts.preapproved });
    var j;
    try { j = await getJson(wikiBase(l) + "/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/ /g, "_")) + "?redirect=true"); }
    catch (e) {
      if (e.offline) throw e;
      var hits = await wikiSearchRaw(title, l);
      if (!hits[0]) return { ok: true, text: "No Wikipedia article found for “" + title + "”.", sources: [] };
      j = await getJson(wikiBase(l) + "/api/rest_v1/page/summary/" + encodeURIComponent(hits[0].title.replace(/ /g, "_")) + "?redirect=true");
    }
    if (j.type === "disambiguation") {
      var h2 = await wikiSearchRaw(title, l);
      var alt = h2.filter(function (x) { return x.title !== j.title; })[0];
      if (alt) return { ok: true, title: alt.title, url: alt.url, extract: alt.extract, sources: [src(alt.title, alt.url)], text: alt.title + ": " + clip(alt.extract, SNIP) + "\n" + cite(src(alt.title, alt.url)) };
    }
    var url = (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || wikiUrl(j.title, l), s = src(j.title, url);
    return { ok: true, title: j.title, url: url, extract: j.extract || "", sources: [s], text: j.title + ": " + clip(j.extract, SNIP) + "\n" + cite(s) };
  });

  /* ═════════════ Wikidata ═════════════ */
  var WD = "https://www.wikidata.org/w/api.php?format=json&origin=*&";
  async function wdSearchRaw(q) {
    var j = await getJson(WD + "action=wbsearchentities&limit=3&type=item&language=" + lang() + "&uselang=" + lang() + "&search=" + encodeURIComponent(q));
    return (j.search || []).map(function (x) { return { id: x.id, label: x.label || x.id, description: x.description || "", url: "https://www.wikidata.org/wiki/" + x.id }; });
  }
  var wikidataSearch = wrap(async function (q, opts) {
    opts = opts || {};
    q = cleanQuery(q);
    await consent("wikidata", "Search Wikidata for “" + q + "”?", { query: q, ask: opts.ask, preapproved: opts.preapproved });
    var r = await wdSearchRaw(q);
    if (!r.length) return { ok: true, text: "No Wikidata item found for “" + q + "”.", results: [], sources: [] };
    return { ok: true, results: r, sources: r.map(function (x) { return src(x.label, x.url); }), text: r.map(function (x, i) { return (i + 1) + ". " + x.id + " " + x.label + (x.description ? " — " + x.description : "") + " — " + x.url; }).join("\n") + "\n(Wikidata, retrieved " + today() + ")" };
  });
  function wdTime(v) {
    if (!v || !v.time) return "";
    var m = /^([+-])0*(\d+)-(\d\d)-(\d\d)/.exec(v.time);
    if (!m) return v.time;
    var y = (m[1] === "-" ? "-" : "") + m[2];
    return v.precision >= 11 ? y + "-" + m[3] + "-" + m[4] : v.precision === 10 ? y + "-" + m[3] : y;
  }
  function bestClaim(list) {
    list = (list || []).filter(function (c) { return c.rank !== "deprecated" && c.mainsnak && c.mainsnak.datavalue; });
    var pref = list.filter(function (c) { return c.rank === "preferred"; });
    if (pref.length) list = pref;
    // latest "point in time" (P585) first
    list.sort(function (a, b) { var ta = qTime(a), tb = qTime(b); return tb.localeCompare(ta); });
    return list[0] || null;
  }
  function qTime(c) { var q = c.qualifiers && c.qualifiers.P585 && c.qualifiers.P585[0]; return q && q.datavalue ? String(q.datavalue.value.time) : ""; }
  function refDate(c) {
    var r = (c.references || [])[0];
    var d = r && r.snaks && r.snaks.P813 && r.snaks.P813[0] && r.snaks.P813[0].datavalue;
    return d ? wdTime(d.value) : "";
  }
  var wikidataFacts = wrap(async function (id, opts) {
    opts = opts || {};
    id = String(id || "").trim();
    if (/^q\d+$/i.test(id)) id = id.toUpperCase();
    else {
      // a name instead of an id: search first
      var name = cleanQuery(id);
      await consent("wikidata", "Look up “" + name + "” on Wikidata?", { query: name, ask: opts.ask, preapproved: opts.preapproved });
      var hits = await wdSearchRaw(name);
      if (!hits[0]) return { ok: true, text: "No Wikidata item found for “" + name + "”.", sources: [] };
      id = hits[0].id;
      opts = Object.assign({}, opts, { preapproved: true });
    }
    await consent("wikidata", "Read the Wikidata facts of " + id + "?", { query: id, ask: opts.ask, preapproved: opts.preapproved });
    var j = await getJson(WD + "action=wbgetentities&props=labels|descriptions|claims&languages=" + lang() + "|en&ids=" + id);
    var e = j.entities && j.entities[id];
    if (!e || e.missing != null) return { ok: true, text: "Wikidata has no item " + id + ".", sources: [] };
    var label = (e.labels[lang()] || e.labels.en || {}).value || id, desc = (e.descriptions[lang()] || e.descriptions.en || {}).value || "";
    var C = e.claims || {}, facts = {}, lines = [];
    var pop = bestClaim(C.P1082);
    if (pop) { var pv = pop.mainsnak.datavalue.value.amount; facts.population = { value: Math.round(+pv), date: wdTime(pop.qualifiers && pop.qualifiers.P585 && pop.qualifiers.P585[0].datavalue && pop.qualifiers.P585[0].datavalue.value), ref: refDate(pop) }; lines.push("population: " + facts.population.value.toLocaleString("en-US") + (facts.population.date ? " (as of " + facts.population.date + ")" : "") + (facts.population.ref ? " [reference retrieved " + facts.population.ref + "]" : "")); }
    var co = bestClaim(C.P625);
    if (co) { var cv = co.mainsnak.datavalue.value; facts.coordinates = { lat: cv.latitude, lon: cv.longitude }; lines.push("coordinates: " + (+cv.latitude).toFixed(4) + ", " + (+cv.longitude).toFixed(4)); }
    var inc = bestClaim(C.P571);
    if (inc) { facts.inception = { value: wdTime(inc.mainsnak.datavalue.value), ref: refDate(inc) }; lines.push("inception / founded: " + facts.inception.value + (facts.inception.ref ? " [reference retrieved " + facts.inception.ref + "]" : "")); }
    var web = bestClaim(C.P856);
    if (web) { facts.website = web.mainsnak.datavalue.value; lines.push("official website: " + facts.website); }
    var url = "https://www.wikidata.org/wiki/" + id, s = src(label + " (Wikidata " + id + ")", url);
    return { ok: true, id: id, label: label, facts: facts, sources: [s], text: label + (desc ? " — " + desc : "") + "\n" + (lines.join("\n") || "(no population, coordinates, inception or website recorded)") + "\n" + cite(s) };
  });

  /* ═════════════ web search + page reading (studio server) ═════════════ */
  var search = wrap(async function (q, opts) {
    opts = opts || {};
    q = cleanQuery(q);
    var s = settings(), k = keys();
    if (s.provider === "none" || !providerConfigured()) throw userErr("No web search is set up. Add a search provider and your own key in Web lookups settings (Wikipedia lookups work without one).");
    var name = s.provider === "brave" ? "Brave Search" : s.provider === "google" ? "Google Programmable Search" : "SearXNG";
    await consent("search", "Search " + name + " for “" + q + "”?", { query: q, ask: opts.ask, preapproved: opts.preapproved, privateText: opts.privateText });
    var body = { provider: s.provider, q: q };
    if (!s.serverKey) {
      if (s.provider === "brave") body.key = k.brave;
      if (s.provider === "google") { body.key = k.googleKey; body.cx = k.googleCx; }
      if (s.provider === "searxng") body.url = s.searxUrl;
    }
    var j = await postJson("/api/web/search", body);
    var res = (j.results || []).slice(0, 3).map(function (r) { return { title: r.title, url: r.url, snippet: clip(r.snippet, 300), retrieved: today() }; });
    if (!res.length) return { ok: true, text: "No results for “" + q + "”.", results: [], sources: [] };
    return { ok: true, results: res, sources: res.map(function (r) { return src(r.title, r.url); }), text: res.map(function (r, i) { return (i + 1) + ". " + r.title + " — " + r.url + "\n" + r.snippet; }).join("\n\n") + "\n(" + name + ", retrieved " + today() + ". Snippets only: read a page before quoting it.)" };
  });
  var readPage = wrap(async function (url, opts) {
    opts = opts || {};
    var u;
    try { u = new URL(String(url || "").trim()); } catch (e) { throw userErr("That is not a valid web address."); }
    if (!/^https?:$/.test(u.protocol)) throw userErr("Only http:// and https:// pages can be read.");
    await consent("page", "Read the web page " + clip(u.host + u.pathname, 90) + "?", { ask: opts.ask, preapproved: opts.preapproved });
    var title, text, finalUrl = u.toString();
    try {
      var j = await postJson("/api/web/fetch", { url: finalUrl });
      title = j.title || u.host; text = j.text || ""; finalUrl = j.url || finalUrl;
    } catch (e) {
      // no studio server: Wikipedia pages can still be read through the Wikipedia API
      var m = e.noServer && /^([a-z-]+)\.(?:m\.)?wikipedia\.org$/.exec(u.hostname) && /^\/wiki\/(.+)$/.exec(u.pathname);
      if (!m) throw e;
      var l = /^([a-z-]+)\./.exec(u.hostname)[1];
      var a = await wikiExtract(decodeURIComponent(m[1]).replace(/_/g, " "), l);
      if (!a) throw userErr("That Wikipedia page was not found.");
      title = a.title; text = a.text; finalUrl = a.url;
    }
    var s = src(title, finalUrl), body;
    if (opts.find) {
      var ps = passages(text, kw(opts.find), 3);
      body = ps.length ? ps.map(function (p) { return "• “" + p.text + "”"; }).join("\n") : "Nothing about “" + opts.find + "” on this page. Start: " + clip(text, SNIP);
    } else body = clip(text, 1200);
    return { ok: true, title: title, url: finalUrl, sources: [s], fullText: text, text: title + "\n" + body + "\n" + cite(s) };
  });

  /* ═════════════ DuckDuckGo Instant Answers (no key; short abstracts, NOT a web search) ═════════════ */
  // api.duckduckgo.com sends Access-Control-Allow-Origin: *, so the browser calls it directly.
  // Light use only: results cached, at most one request per second. Never the HTML results pages.
  var ddgLast = 0;
  var duckduckgo = wrap(async function (q, opts) {
    opts = opts || {};
    q = cleanQuery(q);
    await consent("duckduckgo", "Ask DuckDuckGo Instant Answers about “" + q + "”?", { query: q, ask: opts.ask, preapproved: opts.preapproved, privateText: opts.privateText });
    var key = "ddg|" + q.toLowerCase(), j = cache[key];
    if (!j) {
      var wait = ddgLast + 1100 - Date.now();
      if (wait > 0) await new Promise(function (r) { setTimeout(r, wait); });
      ddgLast = Date.now();
      j = cache[key] = await getJson("https://api.duckduckgo.com/?q=" + encodeURIComponent(q) + "&format=json&no_html=1&skip_disambig=1&t=interactive-article-studio");
    }
    var lines = [], sources = [];
    if (j.AbstractText) { lines.push(clip(j.AbstractText, SNIP)); if (j.AbstractURL) { lines.push("Source: " + (j.AbstractSource || "abstract") + " — " + j.AbstractURL); sources.push(src(j.Heading || q, j.AbstractURL)); } }
    if (j.Definition) { lines.push("Definition: " + clip(j.Definition, 300) + (j.DefinitionURL ? " — " + j.DefinitionURL : "")); if (j.DefinitionURL) sources.push(src(j.DefinitionSource || "Definition", j.DefinitionURL)); }
    if (j.Answer && typeof j.Answer === "string") lines.push("Answer: " + clip(j.Answer, 200));
    if (!lines.length) {
      var rel = (j.RelatedTopics || []).filter(function (t) { return t && t.Text && t.FirstURL; }).slice(0, 3);
      rel.forEach(function (t) { lines.push("• " + clip(t.Text, 200) + " — " + t.FirstURL); sources.push(src(clip(t.Text, 60), t.FirstURL)); });
    }
    if (!lines.length) return { ok: true, text: "DuckDuckGo has no instant answer for “" + q + "” (it only knows short abstracts and definitions, not full web results).", sources: [] };
    return { ok: true, sources: sources, text: lines.join("\n") + "\n(DuckDuckGo Instant Answer, retrieved " + today() + ")" };
  });

  /* ═════════════ Internet Archive Wayback Machine (no key) ═════════════ */
  // availability API: CORS allowed (browser). CDX API and snapshot pages: no CORS → studio server.
  function ts(d, pad) { var s = String(d || "").replace(/\D/g, ""); if (/^\d{4}$/.test(s)) s += pad || "0701"; else if (/^\d{6}$/.test(s)) s += pad ? pad.slice(2) : "15"; return s.slice(0, 14); }
  function tsDate(t) { t = String(t || ""); return t.slice(0, 4) + (t.length >= 6 ? "-" + t.slice(4, 6) : "") + (t.length >= 8 ? "-" + t.slice(6, 8) : ""); }
  function cleanUrl(u) {
    u = String(u || "").trim();
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    var x; try { x = new URL(u); } catch (e) { throw userErr("That is not a valid web address."); }
    if (!/^https?:$/.test(x.protocol)) throw userErr("Only http:// and https:// pages are archived.");
    return x.toString();
  }
  async function closest(url, when) {
    var j = await getJson("https://archive.org/wayback/available?url=" + encodeURIComponent(url) + (when ? "&timestamp=" + ts(when) : ""), 12000);
    var c = j && j.archived_snapshots && j.archived_snapshots.closest;
    return c && c.available ? { timestamp: c.timestamp, url: c.url.replace(/^http:/, "https:") } : null;
  }
  function rawSnap(t, url) { return "https://web.archive.org/web/" + t + "id_/" + url; }
  function viewSnap(t, url) { return "https://web.archive.org/web/" + t + "/" + url; }
  var waybackSnapshots = wrap(async function (url, opts) {
    opts = opts || {};
    url = cleanUrl(url);
    await consent("archive", "Ask the Internet Archive for snapshots of " + clip(url, 80) + "?", { query: url, ask: opts.ask, preapproved: opts.preapproved });
    var list = null, viaServer = true;
    try {
      var j = await postJson("/api/web/wayback-cdx", { url: url, from: ts(opts.from, "0101"), to: ts(opts.to, "1231"), limit: opts.limit || 8, last: !opts.from });
      list = j.snapshots || [];
    } catch (e) {
      if (!e.noServer) throw e;
      viaServer = false; // no studio server: only the closest snapshot (availability API allows CORS)
      var c = await closest(url, opts.to || opts.from || "");
      list = c ? [{ timestamp: c.timestamp, original: url }] : [];
    }
    if (!list.length) return { ok: true, text: "The Internet Archive has no snapshot of " + url + (opts.from || opts.to ? " in that period." : "."), sources: [] };
    var lines = list.slice(0, 10).map(function (x) { return "• " + tsDate(x.timestamp) + " — " + viewSnap(x.timestamp, x.original || url); });
    return { ok: true, snapshots: list, sources: [src("Internet Archive snapshots of " + url, "https://web.archive.org/web/*/" + url)],
      text: "Snapshots of " + url + ":\n" + lines.join("\n") + (viaServer ? "" : "\n(Only the closest snapshot: the full list needs the studio server.)") + "\n(Internet Archive, retrieved " + today() + ")" };
  });
  async function snapText(url, when, opts) {
    var c = await closest(url, when);
    if (!c) throw userErr("The Internet Archive has no snapshot of " + url + " near " + (when || "that date") + ".");
    var j = await postJson("/api/web/fetch", { url: rawSnap(c.timestamp, url) });
    return { timestamp: c.timestamp, view: viewSnap(c.timestamp, url), title: j.title || url, text: j.text || "" };
  }
  var waybackRead = wrap(async function (url, when, opts) {
    opts = opts || {};
    url = cleanUrl(url);
    await consent("archive", "Read the Internet Archive copy of " + clip(url, 70) + " from " + (when || "the latest snapshot") + "?", { query: url, ask: opts.ask, preapproved: opts.preapproved });
    var s = await snapText(url, when, opts), body;
    if (opts.find) { var ps = passages(s.text, kw(opts.find), 3); body = ps.length ? ps.map(function (p) { return "• “" + p.text + "”"; }).join("\n") : "Nothing about “" + opts.find + "” in that snapshot. Start: " + clip(s.text, SNIP); }
    else body = clip(s.text, 1200);
    var so = src(s.title + " (archived " + tsDate(s.timestamp) + ")", s.view);
    return { ok: true, sources: [so], fullText: s.text, text: "Archived copy of " + url + " from " + tsDate(s.timestamp) + (when && ts(when).slice(0, 4) !== s.timestamp.slice(0, 4) ? " (closest snapshot to " + when + ")" : "") + ":\n" + body + "\n" + cite(so) };
  });
  // line diff of the readable text (paragraph level)
  function diffLines(a, b) {
    var A = a.split(/\n+/).map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 25; });
    var B = b.split(/\n+/).map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 25; });
    var setA = {}, setB = {};
    A.forEach(function (x) { setA[x] = 1; }); B.forEach(function (x) { setB[x] = 1; });
    return { removed: A.filter(function (x) { return !setB[x]; }), added: B.filter(function (x) { return !setA[x]; }), same: A.filter(function (x) { return setB[x]; }).length };
  }
  var compareSnapshots = wrap(async function (url, dateA, dateB, opts) {
    opts = opts || {};
    url = cleanUrl(url);
    await consent("archive", "Compare Internet Archive copies of " + clip(url, 60) + " (" + (dateA || "?") + " vs " + (dateB || "latest") + ")?", { query: url, ask: opts.ask, preapproved: opts.preapproved });
    var a = await snapText(url, dateA, opts), b = await snapText(url, dateB || "", opts);
    if (a.timestamp === b.timestamp) return { ok: true, text: "Both dates map to the same snapshot (" + tsDate(a.timestamp) + "): no difference to show.", sources: [src("Archived " + tsDate(a.timestamp), a.view)] };
    var d = diffLines(a.text, b.text);
    var txt = "Changes on " + url + " between " + tsDate(a.timestamp) + " and " + tsDate(b.timestamp) + " (" + d.same + " paragraphs unchanged):\n" +
      (d.removed.length ? "Removed:\n" + d.removed.slice(0, 4).map(function (x) { return "− " + clip(x, 180); }).join("\n") + (d.removed.length > 4 ? "\n… and " + (d.removed.length - 4) + " more" : "") + "\n" : "") +
      (d.added.length ? "Added:\n" + d.added.slice(0, 4).map(function (x) { return "+ " + clip(x, 180); }).join("\n") + (d.added.length > 4 ? "\n… and " + (d.added.length - 4) + " more" : "") + "\n" : "") +
      (!d.removed.length && !d.added.length ? "No text changes found (only layout or very short lines changed).\n" : "") +
      "Sources: " + a.view + " and " + b.view + " (retrieved " + today() + ")";
    return { ok: true, diff: d, sources: [src("Archived " + tsDate(a.timestamp), a.view), src("Archived " + tsDate(b.timestamp), b.view)], text: txt };
  });

  /* ═════════════ fact check ═════════════ */
  // numbers in a claim: "130,000" "1.2 million" "1839"
  function nums(t) {
    var out = [], re = /(\d[\d,]*(?:\.\d+)?)\s*(million|billion|thousand|m\b|bn\b|k\b)?/gi, m;
    while ((m = re.exec(String(t || "")))) {
      var raw = m[1].replace(/[.,]$/, ""), n = parseFloat(raw.replace(/,/g, ""));
      if (!isFinite(n)) continue;
      var mul = { million: 1e6, m: 1e6, billion: 1e9, bn: 1e9, thousand: 1e3, k: 1e3 }[(m[2] || "").toLowerCase()] || 1;
      n *= mul;
      out.push({ n: n, raw: m[0].trim(), year: mul === 1 && /^\d{4}$/.test(raw) && n >= 1000 && n <= 2100 });
    }
    return out;
  }
  function close(a, b, approx) {
    if (a.year || b.year) return a.n === b.n;
    var tol = approx ? 0.1 : 0.02;
    return Math.abs(a.n - b.n) <= Math.max(1e-9, Math.abs(b.n) * tol);
  }
  // capitalised names in a claim ("Columbia", "University of Missouri")
  function entityOf(claim) {
    var m = String(claim).match(/\b[A-Z][\p{L}'’.-]+(?:\s+(?:of|de|la|du|von|the|and|[A-Z][\p{L}'’.-]+))*(?:,\s*[A-Z][\p{L}.-]+)?/gu) || [];
    m = m.map(function (x) { return x.replace(/\s+(of|de|la|du|von|the|and)$/i, "").replace(/^(The|A|An)\s+(?=[A-Z])/, ""); }).filter(function (x) { return !/^(The|A|An|In|On|It|This|That|Check|Fact|About|According|Wikipedia)$/.test(x); });
    m.sort(function (a, b) { return b.length - a.length; });
    return m[0] || "";
  }
  var factCheck = wrap(async function (claim, opts) {
    opts = opts || {};
    claim = String(claim || "").replace(/^\s*(fact[- ]?check|check)\s*:?\s*/i, "").trim();
    if (!claim) throw userErr("No claim to check.");
    if (claim.length > 300) claim = claim.slice(0, 300);
    var topic = String(opts.topic || entityOf(claim) || "").trim();
    var query = cleanQuery(topic || kw(claim).slice(0, 8).join(" "));
    await consent("wikipedia", "Fact-check on Wikipedia and Wikidata: search for “" + query + "”?", { query: query, ask: opts.ask, preapproved: opts.preapproved, privateText: opts.privateText });
    var l = opts.lang || lang();
    var hits = null;
    // a one-word name ("Columbia") is ambiguous: search with the context first (e.g. "Missouri" from the user's text)
    if (opts.context && !/\s/.test(query) && query.toLowerCase().indexOf(String(opts.context).toLowerCase()) < 0) {
      hits = (await wikiSearchRaw(clip(query + " " + opts.context, 120), l)).filter(function (h) { return !h.disambig; });
    }
    if (!hits || !hits.length) hits = (await wikiSearchRaw(query, l)).filter(function (h) { return !h.disambig; });
    var cn = nums(claim), approx = /\b(about|around|approximately|roughly|nearly|almost|some|over|more than|under|less than|circa|c\.|~)\b/i.test(claim);
    var claimWords = kw(claim).filter(function (w) { return kw(topic).indexOf(w) < 0; });
    var quotes = [], sources = [], verdict = "not found", matched = null, conflict = null;
    function consider(text, url, title) {
      var ps = passages(text, claimWords.length ? claimWords : kw(claim), 3, 360);
      ps.forEach(function (p) {
        quotes.push({ text: p.text, url: url, title: title, score: p.score });
        if (!cn.length) return;
        var pn = nums(p.text);
        cn.forEach(function (c) {
          pn.forEach(function (x) {
            if (close(x, c, approx)) { if (!matched || p.score > matched.score) matched = { q: p.text, url: url, score: p.score, n: x.raw }; }
            else if (p.score >= 2 && x.year === c.year && x.n > 0 && (c.year || (x.n / c.n > 0.2 && x.n / c.n < 5))) { if (!conflict || p.score > conflict.score) conflict = { q: p.text, url: url, score: p.score, n: x.raw }; }
          });
        });
      });
    }
    for (var i = 0; i < Math.min(2, hits.length); i++) {
      var page = hits[i];
      if (i > 0 && hits[0] && topic && hits[0].title.toLowerCase().indexOf(topic.toLowerCase().split(",")[0]) === 0) break; // the first hit is the topic page
      var a = await wikiExtract(page.title, l);
      if (!a) continue;
      sources.push(src(a.title, a.url));
      consider(a.text, a.url, a.title);
      if (matched) break;
    }
    // Wikidata: population / founding
    var wdLine = "";
    if (/\b(population|residents|inhabitants|people live|founded|established|inception|chartered|incorporated)\b/i.test(claim) && (topic || hits[0])) {
      try {
        var wd = await wdSearchRaw(hits[0] ? hits[0].title : topic);
        if (wd[0]) {
          var f = await wikidataFacts(wd[0].id, { preapproved: true, ask: opts.ask });
          if (f.ok && f.facts) {
            sources.push(f.sources[0]);
            var pf = f.facts.population, inc = f.facts.inception;
            if (pf && /\b(population|residents|inhabitants|people)\b/i.test(claim)) {
              wdLine = "Wikidata: population " + pf.value.toLocaleString("en-US") + (pf.date ? " (" + pf.date + ")" : "");
              cn.forEach(function (c) { if (!c.year) { if (close({ n: pf.value }, c, approx)) matched = matched || { q: wdLine, url: f.sources[0].url, n: String(pf.value) }; else if (!matched) conflict = { q: wdLine, url: f.sources[0].url, n: pf.value.toLocaleString("en-US"), score: 99 }; } });
            }
            if (inc && /\b(founded|established|inception|chartered|incorporated)\b/i.test(claim)) {
              wdLine += (wdLine ? "; " : "Wikidata: ") + "inception " + inc.value;
              cn.forEach(function (c) {
                if (!c.year) return;
                if (String(inc.value).slice(0, 4) === String(c.n)) matched = matched || { q: "Wikidata inception " + inc.value, url: f.sources[0].url, n: inc.value };
                else if (!matched) conflict = { q: "Wikidata: inception (founded) " + inc.value, url: f.sources[0].url, n: inc.value, score: 99 }; // the structured date beats a passage
              });
            }
          }
        }
      } catch (e) { /* Wikidata is extra; Wikipedia result stands */ }
    }
    if (matched) verdict = "supported";
    else if (conflict) verdict = "contradicted";
    else if (!cn.length && quotes.length && quotes[0].score >= Math.max(4, claimWords.length * 1.5)) verdict = "possibly supported (no number to compare — read the quote)";
    quotes.sort(function (a, b) { return b.score - a.score; });
    var top = quotes.slice(0, 3);
    // the passage that decided the verdict goes first
    var lead = matched || (verdict === "contradicted" ? conflict : null);
    if (lead) { top = top.filter(function (x) { return x.text !== lead.q; }); top.unshift({ text: lead.q, url: lead.url }); }
    top = top.slice(0, 3);
    var text = "Claim: " + claim + "\nVerdict (automatic, check the quotes): " + verdict.toUpperCase() +
      (matched ? " — the source says " + matched.n : conflict ? " — the source says " + conflict.n : "") + "\n" +
      (top.length ? top.map(function (x) { return "• “" + clip(x.text, 300) + "” — " + x.url; }).join("\n") : "No matching passage found.") +
      (wdLine ? "\n" + wdLine : "") + "\nSources: " + (sources.map(function (s) { return s.url; }).filter(function (u, i, a) { return a.indexOf(u) === i; }).join(" ") || "none") + " (retrieved " + today() + ")";
    return { ok: true, claim: claim, verdict: verdict, quotes: top, sources: sources, match: matched, conflict: conflict, text: text };
  });

  /* ═════════════ AI drafts: "Check facts online" ═════════════ */
  var pendingAccepted = []; // accepted while the draft dialog is open; recorded when the article is built
  function draftTexts(st) {
    var out = [];
    function add(t) { if (t && typeof t === "string") out.push(t); }
    var p = st && st.plan;
    if (p) {
      add(p.title); add(p.dek);
      (p.sections || []).forEach(function (s) {
        if (!s) return;
        add(s.heading); add(s.body); add(s.title); add(s.text);
        (s.items || []).forEach(function (it) { if (it) add((it.prefix || "") + (it.value != null ? it.value : "") + (it.suffix || "") + " " + (it.label || "")); });
        (s.events || []).forEach(function (e) { if (e) add((e.when ? e.when + ": " : "") + (e.text || "")); });
      });
    }
    var f = st && st.fill && st.fill.json && st.fill.json.slots;
    (f || []).forEach(function (sl) {
      if (!sl) return;
      ["title", "dek", "heading", "body", "text", "quote"].forEach(function (k) { add(sl[k]); });
      (sl.items || []).forEach(function (it) { if (typeof it === "string") add(it); else if (it) add(((it.prefix || "") + (it.value != null ? it.value : "") + (it.suffix || "") + " " + (it.label || it.text || it.heading || "")).trim()); });
    });
    return out;
  }
  // sentences with a number or a name that the user's source text doesn't contain
  function claimsOf(st, source) {
    var low = String(source || "").toLowerCase(), have = {};
    nums(source).forEach(function (x) { have[x.n] = 1; });
    var seen = {}, out = [];
    draftTexts(st).forEach(function (t) {
      sentencesOf(t).forEach(function (s) {
        s = s.trim();
        if (s.length < 12 || seen[s]) return;
        seen[s] = 1;
        var ws = s.split(/\s+/), caps = ws.filter(function (w) { return /^[A-Z0-9$]/.test(w); }).length;
        if (ws.length < 9 && caps / ws.length > 0.6) return; // a headline or heading, not a claim
        var newNum = nums(s).filter(function (x) { return !have[x.n]; });
        // a name is new only if one of its words (titles and articles aside) is missing from the source
        var names = (s.match(/\b[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+)+/gu) || []).filter(function (n) {
          return n.split(/\s+/).filter(function (w) { return !/^(The|A|An|Mayor|President|Dr|Mr|Ms|Mrs|Governor|Senator|Chief|Director|City|County|University)$/.test(w); })
            .some(function (w) { return low.indexOf(w.toLowerCase().replace(/[’']s$/, "")) < 0; });
        });
        if (newNum.length || names.length) out.push({ text: clip(s, 240), why: newNum.length ? "number " + newNum.map(function (x) { return x.raw; }).join(", ") + " is not in your text" : "name " + names[0] + " is not in your text" });
      });
    });
    return out.slice(0, 6);
  }
  // the most frequent capitalised word of the user's text that is not in the claim's name: "Missouri"
  function contextOf(source, claim) {
    var ent = entityOf(claim).toLowerCase(), cnt = {};
    (String(source || "").match(/\b[A-Z][\p{L}-]{3,}\b/gu) || []).forEach(function (w) { if (ent.indexOf(w.toLowerCase()) < 0 && !STOP[w.toLowerCase()] && !/^(The|This|That|Mayor|City|Work|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(w)) cnt[w] = (cnt[w] || 0) + 1; });
    return Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0] || "";
  }
  function draftHook(ul, source, st) {
    if (!ul || ul.querySelector(".ias-web-drow")) return;
    if (!enabled()) return;
    ensureCss();
    var claims = claimsOf(st, source);
    var li = document.createElement("li");
    li.className = "ias-web-drow";
    li.innerHTML = '<span class="ias-dr-tag">Online</span><span>' + (claims.length ? claims.length + " claim" + (claims.length > 1 ? "s" : "") + " with numbers or names not in your text. " : "Every number and name is in your text. ") +
      (claims.length ? '<button type="button" class="ias-web-go">🌐 Check facts online</button>' : "") + ' <small class="ias-web-small">Sends short queries to Wikipedia/Wikidata' + (providerConfigured() ? " or your search provider" : "") + ", never your text. Web facts are never inserted for you.</small></span>";
    ul.appendChild(li);
    var b = li.querySelector(".ias-web-go");
    if (b) b.addEventListener("click", async function () {
      b.disabled = true; b.textContent = "Checking…";
      var stopAsk = false;
      for (var i = 0; i < claims.length; i++) {
        var c = claims[i];
        var row = document.createElement("li");
        row.className = "st-dr-sub ias-web-res";
        row.innerHTML = "<span>• " + esc(c.text) + ' <small class="ias-web-small">(' + esc(c.why) + ")</small> <i>checking…</i></span>";
        ul.appendChild(row);
        if (stopAsk) { row.querySelector("i").textContent = "skipped"; continue; }
        var r = await factCheck(c.text, { topic: entityOf(c.text) || (st && st.plan && st.plan.title) || "", context: contextOf(source, c.text), privateText: source });
        if (!r.ok && r.cancelled) { stopAsk = true; row.querySelector("i").textContent = "not checked (cancelled)"; continue; }
        if (!r.ok) { row.querySelector("i").textContent = r.error; if (r.offline || r.off) stopAsk = true; continue; }
        var cls = r.verdict === "supported" ? "ok" : r.verdict === "contradicted" ? "bad" : "na";
        var q0 = r.quotes[0];
        row.innerHTML = '<span>• <b class="ias-web-v ' + cls + '">' + esc(r.verdict.split(" (")[0]) + "</b> " + esc(c.text) +
          (q0 ? '<br><small>“' + esc(clip(q0.text, 220)) + '” — <a href="' + esc(q0.url) + '" target="_blank" rel="noopener noreferrer">' + esc(decodeURIComponent(q0.url.replace(/^https?:\/\//, "")).slice(0, 70)) + "</a></small>" : "<br><small>No matching passage found on Wikipedia/Wikidata.</small>") +
          (q0 ? ' <button type="button" class="ias-web-acc">Accept source</button>' : "") + "</span>";
        var acc = row.querySelector(".ias-web-acc");
        if (acc) (function (r, q0, acc) {
          acc.addEventListener("click", function () {
            pendingAccepted.push({ claim: r.claim, verdict: r.verdict, url: q0.url, title: (r.sources[0] && r.sources[0].title) || "", quote: clip(q0.text, 300), at: new Date().toISOString() });
            acc.replaceWith(document.createTextNode(" ✓ recorded (shown in Publish › AI & review)"));
          });
        })(r, q0, acc);
      }
      b.textContent = "Checked";
    });
  }
  // an AI draft was built: record the accepted web sources in provenance
  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (!d || d.source !== "template" || !/^ai-draft/.test(String(d.template || "")) || !pendingAccepted.length) return;
    var list = pendingAccepted.splice(0);
    setTimeout(function () { list.forEach(function (x) { try { IAS.trust && IAS.trust.addWebSource && IAS.trust.addWebSource(x); } catch (err) {} }); }, 50);
  });

  /* ═════════════ settings dialog ═════════════ */
  var CSS =
    ".ias-web-back{position:fixed;inset:0;z-index:10080;background:rgba(27,26,23,.5);display:flex;align-items:center;justify-content:center;padding:16px}" +
    ".ias-web-dlg{background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.35);width:min(560px,100%);max-height:calc(100dvh - 32px);overflow:auto;padding:18px 20px;font:14px/1.5 'Inter Tight',Helvetica,Arial,sans-serif}" +
    ".ias-web-dlg h3{margin:0 0 8px;font:600 17px/1.3 Georgia,serif}.ias-web-dlg h4{margin:14px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#5b564d}" +
    ".ias-web-dlg label{display:block;margin:6px 0}.ias-web-dlg input[type=text],.ias-web-dlg input[type=password],.ias-web-dlg select{width:100%;box-sizing:border-box;height:34px;border:1px solid #cfc6b6;border-radius:6px;padding:0 8px;background:#fffdf8;color:inherit;font:inherit}" +
    ".ias-web-small{font-size:12px;color:#5b564d}.ias-web-warn{background:#fbe9e5;border:1px solid #e3a497;border-radius:8px;padding:8px 10px;color:#7a2416}" +
    ".ias-web-note{background:#e9f3f4;border-radius:8px;padding:8px 10px;font-size:13px}" +
    ".ias-web-btns{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}.ias-web-btns button,.ias-web-dlg .ias-web-b{min-height:34px;padding:0 14px;border-radius:6px;border:1px solid #1B1A17;background:#fffdf8;color:#1B1A17;cursor:pointer;font-weight:600}" +
    ".ias-web-btns button.pri{background:#D6452F;border-color:#D6452F;color:#fff}" +
    ".ias-web-dlg :focus-visible,.ias-web-drow :focus-visible{outline:2px solid #2E8C99;outline-offset:2px}" +
    ".ias-web-go,.ias-web-acc{min-height:28px!important;padding:0 10px!important;font-size:12.5px!important;border-radius:6px;border:1px solid #2E8C99!important;background:#fff!important;color:#1f6a74!important;cursor:pointer;width:auto!important;margin:0 4px!important}" +
    ".ias-web-v{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;text-transform:uppercase}.ias-web-v.ok{background:#dcebdd;color:#23472d}.ias-web-v.bad{background:#f6d6cf;color:#7a2416}.ias-web-v.na{background:#eee5d6;color:#5b564d}";
  function ensureCss() { if (document.getElementById("ias-web-css")) return; var s = document.createElement("style"); s.id = "ias-web-css"; s.textContent = CSS; document.head.appendChild(s); }
  function canSetPolicy() { try { return !IAS.auth || !IAS.auth.can || IAS.auth.can("editStory"); } catch (e) { return true; } }
  async function openSettings() {
    ensureCss();
    var s = settings(), k = keys(), st = await server();
    var back = document.createElement("div");
    back.className = "ias-web-back";
    var prov = Object.keys(PROVIDERS).map(function (id) { return '<option value="' + id + '"' + (s.provider === id ? " selected" : "") + ">" + esc(PROVIDERS[id].label) + "</option>"; }).join("");
    var sv = st && st.providers ? st.providers : {};
    back.innerHTML = '<div class="ias-web-dlg" role="dialog" aria-modal="true" aria-labelledby="ias-web-st"><h3 id="ias-web-st">🌐 Web lookups</h3>' +
      '<p class="ias-web-small">The studio works fully offline. Web lookups let the assistant and AI drafts check facts on Wikipedia, Wikidata or your own search service. Off by default.</p>' +
      '<label><input type="checkbox" data-k="on"' + (s.on ? " checked" : "") + "> <b>Allow web lookups</b> (this browser)</label>" +
      (policy === "block" ? '<p class="ias-web-warn">This project forbids web lookups (project setting below).</p>' : "") +
      '<p class="ias-web-note">When on, queries are sent to Wikipedia/Wikidata, DuckDuckGo Instant Answers, the Internet Archive (Wayback Machine)' + " and your search provider, only when a lookup needs them. Only the short query is sent — never the article text. You see each query before it goes out.</p>" +
      '<label><input type="checkbox" data-k="autoWiki"' + (s.autoWiki ? " checked" : "") + "> Don’t ask for Wikipedia and Wikidata (other searches and pages still ask)</label>" +
      '<label>Wikipedia language <input type="text" data-k="lang" value="' + esc(s.lang) + '" maxlength="12" style="width:90px;display:inline-block;margin-left:6px" aria-label="Wikipedia language code, e.g. en, de, fr"></label>' +
      "<h4>Web search (optional, your own key)</h4>" +
      '<label for="ias-web-prov">Provider</label><select id="ias-web-prov" data-k="provider">' + prov + "</select>" +
      '<p class="ias-web-small" data-x="pnote"></p>' +
      '<div data-x="brave"><label>Brave Search API key <input type="password" data-key="brave" value="' + esc(k.brave || "") + '" autocomplete="off"></label></div>' +
      '<div data-x="google"><label>Google API key <input type="password" data-key="googleKey" value="' + esc(k.googleKey || "") + '" autocomplete="off"></label><label>Search engine ID (cx) <input type="text" data-key="googleCx" value="' + esc(k.googleCx || "") + '" autocomplete="off"></label></div>' +
      '<div data-x="searxng"><label>SearXNG address <input type="text" data-k="searxUrl" value="' + esc(s.searxUrl) + '" placeholder="https://searx.example.org"></label></div>' +
      '<label data-x="srv"><input type="checkbox" data-k="serverKey"' + (s.serverKey ? " checked" : "") + "> Use the key / address stored on the studio server instead</label>" +
      '<p class="ias-web-small">Keys are kept in this browser only (never saved in projects or exports). Web search and page reading go through the studio server: ' +
      (st && !st.login ? "<b>available</b>" + (sv.brave || sv.google || sv.searxng ? " (server has: " + ["brave", "google", "searxng"].filter(function (x) { return sv[x]; }).join(", ") + ")" : "") : st && st.login ? "log in first" : "<b>not available here</b> — web search needs the studio running on your office computer (or the desktop app). Wikipedia and Wikidata still work. (Details: the Article Studio server, npm start.)") + "</p>" +
      "<h4>Public data (optional key)</h4>" +
      '<label>U.S. Census API key <input type="password" data-key="census" value="' + esc(k.census || "") + '" autocomplete="off"></label><p class="ias-web-small">Free from api.census.gov/data/key_signup.html. Needed for American Community Survey figures (income, poverty, rent…); population estimates work without it. NWS, USGS and FEMA need no key.</p>' +
      "<h4>This project</h4>" +
      '<label><select data-k="policy"' + (canSetPolicy() ? "" : " disabled") + '><option value="allow"' + (policy !== "block" ? " selected" : "") + '>Follow each person’s setting</option><option value="block"' + (policy === "block" ? " selected" : "") + ">Never allow web lookups in this project (e.g. embargoed story)</option></select></label>" +
      '<div class="ias-web-btns"><button type="button" data-a="forget">Forget keys</button><button type="button" data-a="help">Help</button><button type="button" class="pri" data-a="close">Done</button></div></div>';
    var dlg = back.querySelector(".ias-web-dlg");
    function q(sel) { return dlg.querySelector(sel); }
    function sync() {
      var p = q('[data-k="provider"]').value;
      ["brave", "google", "searxng"].forEach(function (x) { q('[data-x="' + x + '"]').hidden = p !== x; });
      q('[data-x="srv"]').hidden = p === "none";
      q('[data-x="pnote"]').textContent = (PROVIDERS[p] && PROVIDERS[p].note) || "";
    }
    sync();
    dlg.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset.k === "policy") { setProjectPolicy(t.value); return; }
      if (t.dataset.k) { var o = {}; o[t.dataset.k] = t.type === "checkbox" ? t.checked : t.value.trim(); save(o); if (t.dataset.k === "provider") sync(); if (t.dataset.k === "on" && t.checked) toast(notice(), "info"); }
      if (t.dataset.key) { var kk = keys(); kk[t.dataset.key] = t.value.trim(); saveKeys(kk); }
    });
    function done() { back.remove(); document.removeEventListener("keydown", key, true); }
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); done(); } }
    dlg.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-a]");
      if (!b) return;
      if (b.dataset.a === "close") done();
      if (b.dataset.a === "forget") { saveKeys({}); Array.prototype.forEach.call(dlg.querySelectorAll("[data-key]"), function (i) { i.value = ""; }); toast("Search keys removed from this browser.", "success"); }
      if (b.dataset.a === "help") { try { IAS.help.open("web-lookups"); } catch (err) {} }
    });
    back.addEventListener("mousedown", function (e) { if (e.target === back) done(); });
    document.addEventListener("keydown", key, true);
    document.body.appendChild(back);
    setTimeout(function () { var c = q('[data-k="on"]'); c && c.focus(); }, 20);
  }

  function boot() { var n = 0; (function again() { if (!patchSceneManager() && ++n < 60) setTimeout(again, 500); })(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  IAS.web = {
    enabled: enabled, settings: settings, save: save, keys: keys, saveKeys: saveKeys,
    projectPolicy: projectPolicy, setProjectPolicy: setProjectPolicy,
    providerConfigured: providerConfigured, providers: PROVIDERS, notice: notice,
    openSettings: openSettings, server: server,
    wikiSearch: wikiSearch, wikiArticle: wikiArticle, wikiSummary: wikiSummary,
    wikidataSearch: wikidataSearch, wikidataFacts: wikidataFacts,
    search: search, readPage: readPage, factCheck: factCheck,
    duckduckgo: duckduckgo, waybackSnapshots: waybackSnapshots, waybackRead: waybackRead, compareSnapshots: compareSnapshots,
    draftHook: draftHook, claimsOf: claimsOf, entityOf: entityOf, contextOf: contextOf,
    resetSession: function () { sessionOk = {}; },
    _nums: nums, _passages: passages,
    // shared with ias-pubdata.js (public data sources)
    _i: { consent: consent, getJson: getJson, postJson: postJson, wrap: wrap, cleanQuery: cleanQuery, userErr: userErr, src: src, cite: cite, today: today, clip: clip, esc: esc, ensureCss: ensureCss },
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-pubdata.js ===== */
try {
/* ias-pubdata.js — public data sources for the opt-in web lookups (needs ias-web.js). Plain JS.
 *
 *   IAS.web.data.censusPlace(place, state)        population (Vintage PEP) + ACS 5-year facts, with year + table
 *   IAS.web.data.censusCompare(a, b)  / censusTrend(place, metric, years)
 *   IAS.web.data.nwsForecast(where) / nwsAlerts(stateOrPlace) / nwsObservations(where)
 *   IAS.web.data.earthquakes(area, {since, minmag, radiusKm})
 *   IAS.web.data.riverLevel(siteOrPlace, {period})  gauge height + discharge series (+ chart data)
 *   IAS.web.data.femaDisasters(state, county, since) / femaNfipClaims(county, state, sinceYear) / femaAssistance(disasterNumber)
 *   IAS.web.data.toChart(series, n)                 → {labels, values} (≤ n points) for api.charts.line
 * Every result: {ok, text (short, with "Source: <dataset> — <url> (retrieved …)"), sources, dataset, table?: {head, rows}}
 *
 * Where each call goes (checked 2026-11-21):
 *   browser direct (CORS): USGS earthquakes (earthquake.usgs.gov), USGS Water Data OGC API v1 (api.waterdata.usgs.gov),
 *                          OpenFEMA (www.fema.gov/api/open)
 *   studio server (/api/web/data): Census API (key required: unkeyed calls are redirected to "missing key"),
 *                          Census population-estimate CSV files (no CORS), NWS (wants a User-Agent), Nominatim (1 req/s)
 * Same rules as ias-web.js: off unless web lookups are on, every request shown first, short queries only.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  function boot() {
    if (!IAS.web || !IAS.web._i) return false;
    if (IAS.web.data) return true;
    var W = IAS.web, X = W._i;
    var consent = X.consent, getJson = X.getJson, postJson = X.postJson, wrap = X.wrap, userErr = X.userErr, src = X.src, cite = X.cite, today = X.today, clip = X.clip;
    var cache = {};
    function fmt(n) { return n == null || !isFinite(n) ? "n/a" : Math.round(n).toLocaleString("en-US"); }
    function money(n) { return n == null || !isFinite(n) || n < 0 ? "n/a" : "$" + Math.round(n).toLocaleString("en-US"); }
    function pct(n) { return n == null || !isFinite(n) ? "n/a" : (Math.round(n * 10) / 10) + "%"; }
    async function server(url, extra) {
      var body = Object.assign({ url: url }, extra || {});
      var key = "srv|" + url;
      if (cache[key]) return cache[key];
      var j = await postJson("/api/web/data", body);
      return (cache[key] = j);
    }
    async function direct(url, ms) { var key = "d|" + url; if (cache[key]) return cache[key]; var j = await getJson(url, ms || 15000); return (cache[key] = j); }

    /* ── states + places ── */
    var ST = "AL01Alabama AK02Alaska AZ04Arizona AR05Arkansas CA06California CO08Colorado CT09Connecticut DE10Delaware DC11District of Columbia FL12Florida GA13Georgia HI15Hawaii ID16Idaho IL17Illinois IN18Indiana IA19Iowa KS20Kansas KY21Kentucky LA22Louisiana ME23Maine MD24Maryland MA25Massachusetts MI26Michigan MN27Minnesota MS28Mississippi MO29Missouri MT30Montana NE31Nebraska NV32Nevada NH33New Hampshire NJ34New Jersey NM35New Mexico NY36New York NC37North Carolina ND38North Dakota OH39Ohio OK40Oklahoma OR41Oregon PA42Pennsylvania RI44Rhode Island SC45South Carolina SD46South Dakota TN47Tennessee TX48Texas UT49Utah VT50Vermont VA51Virginia WA53Washington WV54West Virginia WI55Wisconsin WY56Wyoming PR72Puerto Rico";
    var STATES = ST.split(/ (?=[A-Z]{2}\d\d)/).map(function (x) { return { ab: x.slice(0, 2), fips: x.slice(2, 4), name: x.slice(4) }; });
    function state(s) {
      s = String(s || "").trim().toLowerCase().replace(/\./g, "");
      return STATES.filter(function (x) { return x.ab.toLowerCase() === s || x.name.toLowerCase() === s || x.fips === s; })[0] || null;
    }
    // "Columbia, Missouri" / "Columbia, MO" / ("Columbia", "Missouri")
    function splitPlace(place, st) {
      var p = String(place || "").trim(), s = st;
      if (!s) { var m = /^(.*?),\s*([A-Za-z .]+)$/.exec(p); if (m && state(m[2])) { p = m[1]; s = m[2]; } }
      var S = state(s);
      if (!S) throw userErr("Which state? Say it like “Columbia, Missouri”.");
      return { name: p.replace(/\s+(city|town|village|cdp)$/i, ""), state: S };
    }
    var PEP_V = "2025", PEP_DS = "Vintage 2025 Population Estimates (PEP), table SUB-EST2025, U.S. Census Bureau";
    async function pepRows(S) {
      var url = "https://www2.census.gov/programs-surveys/popest/datasets/2020-" + PEP_V + "/cities/totals/sub-est" + PEP_V + "_" + (+S.fips) + ".csv";
      var j = await server(url);
      var lines = String(j.body || "").split(/\r?\n/).filter(Boolean);
      var head = (lines.shift() || "").split(",");
      var rows = lines.map(function (l) { var c = l.split(","), o = {}; head.forEach(function (h, i) { o[h] = c[i]; }); return o; });
      return { url: url, rows: rows };
    }
    async function findPlace(place, st) {
      var P = splitPlace(place, st), d = await pepRows(P.state), want = P.name.toLowerCase();
      var isCounty = /\bcounty$/i.test(P.name);
      var cand = d.rows.filter(function (r) { return isCounty ? r.SUMLEV === "050" : r.SUMLEV === "162"; });
      var hit = cand.filter(function (r) { return r.NAME.toLowerCase() === want; })[0] ||
        cand.filter(function (r) { return r.NAME.toLowerCase().replace(/\s+(city|town|village|borough|municipality|cdp)$/, "") === want; })[0] ||
        cand.filter(function (r) { return r.NAME.toLowerCase().indexOf(want) === 0; })[0];
      if (!hit) throw userErr("No place called “" + P.name + "” in " + P.state.name + " in the Census population estimates.");
      var years = [];
      for (var y = 2020; y <= +PEP_V; y++) years.push({ year: y, value: +hit["POPESTIMATE" + y] });
      return { name: hit.NAME + ", " + P.state.name, stateFips: P.state.fips, placeFips: hit.PLACE, countyFips: hit.COUNTY, county: isCounty, pop: years, csv: d.url };
    }
    // ACS 5-year detailed tables (stable codes)
    var ACS = [
      { id: "income", label: "Median household income", vars: ["B19013_001E"], f: function (v) { return money(v[0]); }, n: function (v) { return v[0]; }, table: "B19013" },
      { id: "poverty", label: "Poverty rate", vars: ["B17001_002E", "B17001_001E"], f: function (v) { return pct((v[0] / v[1]) * 100); }, n: function (v) { return (v[0] / v[1]) * 100; }, table: "B17001" },
      { id: "bachelors", label: "Bachelor's degree or higher (age 25+)", vars: ["B15003_022E", "B15003_023E", "B15003_024E", "B15003_025E", "B15003_001E"], f: function (v) { return pct(((v[0] + v[1] + v[2] + v[3]) / v[4]) * 100); }, n: function (v) { return ((v[0] + v[1] + v[2] + v[3]) / v[4]) * 100; }, table: "B15003" },
      { id: "home_value", label: "Median home value", vars: ["B25077_001E"], f: function (v) { return money(v[0]); }, n: function (v) { return v[0]; }, table: "B25077" },
      { id: "rent", label: "Median gross rent", vars: ["B25064_001E"], f: function (v) { return money(v[0]); }, n: function (v) { return v[0]; }, table: "B25064" },
      { id: "owner", label: "Owner-occupied homes", vars: ["B25003_002E", "B25003_001E"], f: function (v) { return pct((v[0] / v[1]) * 100); }, n: function (v) { return (v[0] / v[1]) * 100; }, table: "B25003" },
    ];
    var ACS_YEARS = [2024, 2023];
    async function acs(pl, year, items) {
      items = items || ACS;
      var vars = [];
      items.forEach(function (m) { m.vars.forEach(function (v) { if (vars.indexOf(v) < 0) vars.push(v); }); });
      var geo = pl.county ? "&for=county:" + pl.countyFips + "&in=state:" + pl.stateFips : "&for=place:" + pl.placeFips + "&in=state:" + pl.stateFips;
      var url = "https://api.census.gov/data/" + year + "/acs/acs5?get=NAME," + vars.join(",") + geo;
      var j = await server(url, { key: (W.keys().census || "") });
      var rows = JSON.parse(j.body || "[]"), head = rows[0] || [], row = rows[1] || [];
      var val = function (v) { var x = +row[head.indexOf(v)]; return x < -100000 ? null : x; };
      return { year: year, url: url.replace(/&key=[^&]*/, ""), facts: items.map(function (m) { var v = m.vars.map(val); return { id: m.id, label: m.label, text: m.f(v), value: m.n(v), table: m.table }; }) };
    }
    async function acsLatest(pl, items) {
      var last;
      for (var i = 0; i < ACS_YEARS.length; i++) {
        try { return await acs(pl, ACS_YEARS[i], items); } catch (e) { last = e; if (e.needKey || /key/i.test(e.message)) throw e; }
      }
      throw last;
    }
    function acsDs(y) { return "American Community Survey 5-year estimates " + (y - 4) + "–" + y + ", U.S. Census Bureau"; }
    var censusPlace = wrap(async function (place, st, opts) {
      opts = opts || {};
      var label = String(place) + (st ? ", " + st : "");
      await consent("census", "Look up Census figures for “" + clip(label, 60) + "” (U.S. Census Bureau)?", { query: label, ask: opts.ask, preapproved: opts.preapproved });
      var pl = await findPlace(place, st);
      var p = pl.pop[pl.pop.length - 1];
      var lines = [pl.name, "Population " + fmt(p.value) + " (July 1, " + p.year + " estimate; July 2020: " + fmt(pl.pop[0].value) + ") — " + PEP_DS];
      var sources = [src(PEP_DS, pl.csv)], table = { head: ["Measure", "Value", "Year", "Table"], rows: [["Population", p.value, String(p.year), "SUB-EST" + PEP_V]] }, a = null, acsNote = "";
      try {
        a = await acsLatest(pl);
        a.facts.forEach(function (f) { lines.push(f.label + ": " + f.text + " (" + (a.year - 4) + "–" + a.year + ", table " + f.table + ")"); table.rows.push([f.label, f.value == null ? "" : Math.round(f.value * 10) / 10, (a.year - 4) + "–" + a.year, f.table]); });
        sources.push(src(acsDs(a.year), a.url));
        lines.push("ACS: " + acsDs(a.year) + " — " + a.url);
      } catch (e) {
        acsNote = /key/i.test(e.message || "") ? "Income, poverty, education and housing need a free Census API key (🌐 Web lookups settings)." : "ACS figures unavailable: " + (e.message || e);
        lines.push(acsNote);
      }
      lines.push(cite(sources[0]));
      return { ok: true, place: pl, acs: a, sources: sources, dataset: PEP_DS + (a ? "; " + acsDs(a.year) : ""), table: table, text: lines.join("\n") };
    });
    var censusCompare = wrap(async function (a, b, opts) {
      opts = opts || {};
      await consent("census", "Compare Census figures for “" + clip(a, 40) + "” and “" + clip(b, 40) + "”?", { query: a + " / " + b, ask: opts.ask, preapproved: opts.preapproved });
      var o = Object.assign({}, opts, { preapproved: true });
      var A = await censusPlace(a, null, o), B = await censusPlace(b, null, o);
      if (!A.ok) return A; if (!B.ok) return B;
      var rows = A.table.rows.map(function (r, i) { var rb = B.table.rows.filter(function (x) { return x[0] === r[0]; })[0]; return [r[0], r[1], rb ? rb[1] : "", r[2]]; });
      return { ok: true, sources: A.sources.concat(B.sources.slice(1)), dataset: A.dataset, table: { head: ["Measure", A.place.name, B.place.name, "Year"], rows: rows },
        text: "Measure | " + A.place.name + " | " + B.place.name + "\n" + rows.map(function (r) { return r[0] + ": " + (typeof r[1] === "number" ? r[1].toLocaleString("en-US") : r[1]) + " | " + (typeof r[2] === "number" ? r[2].toLocaleString("en-US") : r[2]) + " (" + r[3] + ")"; }).join("\n") + "\nSources: " + A.dataset + " (retrieved " + today() + ")" };
    });
    var censusTrend = wrap(async function (place, metric, years, opts) {
      opts = opts || {};
      metric = String(metric || "population").toLowerCase();
      await consent("census", "Look up the Census " + metric + " trend for “" + clip(place, 50) + "”?", { query: place, ask: opts.ask, preapproved: opts.preapproved });
      var pl = await findPlace(place, null), series = [], ds, url;
      if (/pop/.test(metric)) { series = pl.pop.map(function (x) { return { label: String(x.year), value: x.value }; }); ds = PEP_DS; url = pl.csv; }
      else {
        var m = ACS.filter(function (x) { return metric.indexOf(x.id.replace("_", " ")) >= 0 || x.label.toLowerCase().indexOf(metric) >= 0 || x.id === metric; })[0];
        if (!m) throw userErr("Trend metrics: population, income, poverty, bachelors, home value, rent, owner.");
        var n = Math.max(2, Math.min(6, +years || 5));
        for (var y = ACS_YEARS[0]; y > ACS_YEARS[0] - n; y--) { try { var r = await acs(pl, y, [m]); series.unshift({ label: (y - 4) + "–" + y, value: r.facts[0].value }); url = r.url; } catch (e) { if (/key/i.test(e.message)) throw e; } }
        ds = "American Community Survey 5-year estimates, table " + m.table + ", U.S. Census Bureau (overlapping 5-year periods: compare with care)";
      }
      var s = src(ds, url);
      return { ok: true, sources: [s], dataset: ds, table: { head: ["Year", metric], rows: series.map(function (x) { return [x.label, Math.round(x.value * 10) / 10]; }) }, chart: { labels: series.map(function (x) { return x.label; }), values: series.map(function (x) { return x.value; }) },
        text: pl.name + " — " + metric + ": " + series.map(function (x) { return x.label + " " + (Math.abs(x.value) > 1000 ? fmt(x.value) : Math.round(x.value * 10) / 10); }).join(", ") + "\n" + cite(s) };
    });

    /* ── geocoding (Nominatim through the server: 1 request/s, cached) ── */
    async function geocode(where) {
      var m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(where || ""));
      if (m) return { lat: +m[1], lon: +m[2], name: m[1] + ", " + m[2] };
      var j = await server("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=" + encodeURIComponent(String(where).slice(0, 120)));
      var r = JSON.parse(j.body || "[]")[0];
      if (!r) throw userErr("Couldn't find “" + where + "” on the map (OpenStreetMap Nominatim).");
      return { lat: +(+r.lat).toFixed(4), lon: +(+r.lon).toFixed(4), name: String(r.display_name || where).split(",").slice(0, 3).join(",") };
    }

    /* ── National Weather Service (server: it asks for a User-Agent) ── */
    var NWS = "National Weather Service API (api.weather.gov)";
    async function nwsPoint(where) {
      var g = await geocode(where);
      var j = await server("https://api.weather.gov/points/" + g.lat + "," + g.lon);
      return { g: g, p: JSON.parse(j.body).properties };
    }
    var nwsForecast = wrap(async function (where, opts) {
      opts = opts || {};
      await consent("weather", "Get the National Weather Service forecast for “" + clip(where, 60) + "”?", { query: where, ask: opts.ask, preapproved: opts.preapproved });
      var P = await nwsPoint(where);
      if (!P.p || !P.p.forecast) throw userErr("The National Weather Service has no forecast for that place (U.S. only).");
      var f = JSON.parse((await server(P.p.forecast)).body).properties;
      var per = (f.periods || []).slice(0, 4);
      var s = src(NWS + " forecast, office " + P.p.gridId, P.p.forecast);
      return { ok: true, sources: [s], dataset: NWS, text: "Forecast for " + P.g.name + " (updated " + String(f.updated || f.generatedAt || "").slice(0, 16).replace("T", " ") + " UTC):\n" + per.map(function (x) { return "• " + x.name + ": " + x.temperature + "°" + x.temperatureUnit + ", " + x.shortForecast + (x.windSpeed ? ", wind " + x.windSpeed + " " + (x.windDirection || "") : ""); }).join("\n") + "\n" + cite(s) };
    });
    var nwsAlerts = wrap(async function (where, opts) {
      opts = opts || {};
      await consent("weather", "Get active weather alerts for “" + clip(where, 60) + "” (National Weather Service)?", { query: where, ask: opts.ask, preapproved: opts.preapproved });
      var S = state(where), url;
      if (S) url = "https://api.weather.gov/alerts/active?area=" + S.ab;
      else { var g = await geocode(where); url = "https://api.weather.gov/alerts/active?point=" + g.lat + "," + g.lon; }
      var j = JSON.parse((await server(url)).body), fs = j.features || [];
      var s = src(NWS + " active alerts", url);
      return { ok: true, sources: [s], dataset: NWS, text: (fs.length ? fs.length + " active alert" + (fs.length > 1 ? "s" : "") + ":\n" + fs.slice(0, 5).map(function (f) { var p = f.properties; return "• " + p.event + " — " + clip(p.areaDesc, 80) + " (until " + String(p.ends || p.expires || "").slice(0, 16).replace("T", " ") + ")"; }).join("\n") : "No active weather alerts for " + where + ".") + "\n" + cite(s) };
    });
    var nwsObservations = wrap(async function (where, opts) {
      opts = opts || {};
      await consent("weather", "Get the latest weather observation near “" + clip(where, 60) + "” (National Weather Service)?", { query: where, ask: opts.ask, preapproved: opts.preapproved });
      var station = /^[A-Z0-9]{4}$/.test(String(where).trim()) ? String(where).trim() : null;
      if (!station) { var P = await nwsPoint(where); var st = JSON.parse((await server(P.p.observationStations)).body); station = st.features && st.features[0] && st.features[0].properties.stationIdentifier; }
      if (!station) throw userErr("No weather station found nearby.");
      var url = "https://api.weather.gov/stations/" + station + "/observations/latest", o = JSON.parse((await server(url)).body).properties;
      var c = o.temperature && o.temperature.value, w = o.windSpeed && o.windSpeed.value;
      var s = src(NWS + " observation, station " + station, url);
      return { ok: true, sources: [s], dataset: NWS, text: "Station " + station + " at " + String(o.timestamp || "").slice(0, 16).replace("T", " ") + " UTC: " + (o.textDescription || "") + (c != null ? ", " + Math.round(c) + "°C (" + Math.round(c * 9 / 5 + 32) + "°F)" : "") + (w != null ? ", wind " + Math.round(w) + " km/h" : "") + "\n" + cite(s) };
    });

    /* ── USGS (browser direct) ── */
    var earthquakes = wrap(async function (area, opts) {
      opts = opts || {};
      var since = String(opts.since || "").match(/^\d{4}(-\d\d(-\d\d)?)?$/) ? opts.since : new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
      var minmag = isFinite(+opts.minmag) && opts.minmag !== "" && opts.minmag != null ? +opts.minmag : 2.5, rad = Math.max(10, Math.min(1000, +opts.radiusKm || 250));
      await consent("usgs", "Search USGS earthquakes within " + rad + " km of “" + clip(area, 50) + "” since " + since + " (M" + minmag + "+)?", { query: area, ask: opts.ask, preapproved: opts.preapproved });
      var g = await geocode(area);
      var url = "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&orderby=magnitude&limit=200&latitude=" + g.lat + "&longitude=" + g.lon + "&maxradiuskm=" + rad + "&starttime=" + since + "&minmagnitude=" + minmag;
      var j = await direct(url), fs = j.features || [];
      var s = src("USGS Earthquake Catalog (ComCat)", url.replace("format=geojson", "format=geojson"));
      var rows = fs.slice(0, 5).map(function (f) { var p = f.properties; return ["M" + (p.mag != null ? p.mag.toFixed(1) : "?"), p.place, new Date(p.time).toISOString().slice(0, 10)]; });
      return { ok: true, sources: [s], dataset: "USGS Earthquake Catalog", table: { head: ["Magnitude", "Place", "Date"], rows: fs.map(function (f) { var p = f.properties; return [p.mag, p.place, new Date(p.time).toISOString().slice(0, 10)]; }) },
        text: fs.length + " earthquake" + (fs.length === 1 ? "" : "s") + " M" + minmag + "+ within " + rad + " km of " + g.name + " since " + since + (rows.length ? ". Largest:\n" + rows.map(function (r) { return "• " + r.join(" — "); }).join("\n") : ".") + "\n" + cite(s) };
    });
    var WD = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/";
    function toChart(series, n) {
      n = n || 60;
      var step = Math.max(1, Math.ceil(series.length / n)), labels = [], values = [];
      for (var i = 0; i < series.length; i += step) { labels.push(series[i].t.slice(5, 16).replace("T", " ")); values.push(series[i].v); }
      if (series.length && labels.length && values[values.length - 1] !== series[series.length - 1].v) { labels.push(series[series.length - 1].t.slice(5, 16).replace("T", " ")); values.push(series[series.length - 1].v); }
      return { labels: labels, values: values };
    }
    async function seriesOf(site, code, period) {
      var url = WD + "continuous/items?f=json&limit=10000&sortby=time&monitoring_location_id=" + site + "&parameter_code=" + code + "&time=" + period + "&properties=time,value";
      var j = await direct(url, 20000);
      return { url: url, s: (j.features || []).map(function (f) { return { t: f.properties.time, v: +f.properties.value }; }).filter(function (x) { return isFinite(x.v); }) };
    }
    var riverLevel = wrap(async function (where, opts) {
      opts = opts || {};
      var period = /^P\d+[DW]$/i.test(opts.period || "") ? opts.period.toUpperCase() : "P7D";
      await consent("usgs", "Get USGS river gauge data for “" + clip(where, 50) + "” (" + period + ")?", { query: where, ask: opts.ask, preapproved: opts.preapproved });
      var site = null, m = /^(?:USGS-)?(\d{8,15})$/.exec(String(where).trim());
      if (m) site = "USGS-" + m[1];
      else {
        var g = await geocode(where), d = 0.25;
        var j = await direct(WD + "latest-continuous/items?f=json&limit=50&parameter_code=00065&bbox=" + [g.lon - d, g.lat - d, g.lon + d, g.lat + d].map(function (x) { return x.toFixed(3); }).join(","));
        var best = (j.features || []).map(function (f) { var c = f.geometry && f.geometry.coordinates; return { id: f.properties.monitoring_location_id, dist: c ? Math.hypot(c[0] - g.lon, c[1] - g.lat) : 9 }; }).sort(function (a, b) { return a.dist - b.dist; })[0];
        if (!best) throw userErr("No USGS river gauge with live water levels within about 25 km of " + g.name + ".");
        site = best.id;
      }
      var loc = await direct(WD + "monitoring-locations/items?f=json&id=" + site);
      var name = (loc.features && loc.features[0] && loc.features[0].properties.monitoring_location_name) || site;
      var gh = await seriesOf(site, "00065", period), q = await seriesOf(site, "00060", period);
      if (!gh.s.length && !q.s.length) throw userErr("The gauge " + name + " has no readings in that period.");
      function sum(s, unit) { if (!s.length) return "n/a"; var vs = s.map(function (x) { return x.v; }), mx = Math.max.apply(null, vs), mn = Math.min.apply(null, vs); return "latest " + s[s.length - 1].v + " " + unit + " (" + s[s.length - 1].t.slice(0, 16).replace("T", " ") + " UTC), range " + mn + "–" + mx + " " + unit; }
      var page = "https://waterdata.usgs.gov/monitoring-location/" + site.replace("USGS-", "") + "/";
      var s = src("USGS Water Data API (continuous values), " + name, page);
      return { ok: true, site: site, name: name, sources: [s], dataset: "USGS Water Data, continuous values (provisional data subject to revision)",
        series: { gaugeHeight: gh.s, discharge: q.s }, chart: toChart(gh.s.length ? gh.s : q.s, 60), table: { head: ["Time (UTC)", "Gauge height (ft)"], rows: toChart(gh.s, 60).labels.map(function (l, i) { return [l, toChart(gh.s, 60).values[i]]; }) },
        text: name + " (" + site + "), last " + period.slice(1).toLowerCase() + ":\nGauge height: " + sum(gh.s, "ft") + "\nDischarge: " + sum(q.s, "ft³/s") + "\nUSGS data are provisional.\n" + cite(s) };
    });

    /* ── OpenFEMA (browser direct, $top/$skip paging) ── */
    var FEMA = "https://www.fema.gov/api/open/";
    function odata(path, params) { return FEMA + path + "?" + Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&"); }
    async function femaAll(path, params, key, maxPages) {
      var out = [], top = 1000;
      for (var p = 0; p < (maxPages || 5); p++) {
        var j = await direct(odata(path, Object.assign({}, params, { $top: top, $skip: p * top })), 20000);
        var rows = j[key] || [];
        out = out.concat(rows);
        if (rows.length < top) return { rows: out, more: false };
      }
      return { rows: out, more: true };
    }
    var femaDisasters = wrap(async function (st, county, since, opts) {
      opts = opts || {};
      var S = state(st); if (!S) throw userErr("Which state? e.g. Missouri or MO.");
      var label = (county ? county + ", " : "") + S.name;
      await consent("fema", "Look up FEMA disaster declarations for " + label + (since ? " since " + since : "") + "?", { query: label, ask: opts.ask, preapproved: opts.preapproved });
      var f = "state eq '" + S.ab + "'";
      if (county) f += " and designatedArea eq '" + String(county).replace(/\s+county$/i, "").replace(/'/g, "''") + " (County)'";
      if (since) f += " and declarationDate ge '" + String(since).slice(0, 10).replace(/^(\d{4})$/, "$1-01-01") + "'";
      var r = await femaAll("v2/DisasterDeclarationsSummaries", { $filter: f, $orderby: "declarationDate desc", $select: "disasterNumber,declarationDate,declarationTitle,incidentType,declarationType,designatedArea" }, "DisasterDeclarationsSummaries", 3);
      var seen = {}, list = r.rows.filter(function (x) { if (seen[x.disasterNumber]) return false; seen[x.disasterNumber] = 1; return true; });
      var url = odata("v2/DisasterDeclarationsSummaries", { $filter: f });
      var s = src("OpenFEMA Disaster Declarations Summaries (v2)", url);
      return { ok: true, sources: [s], dataset: "OpenFEMA Disaster Declarations Summaries v2", table: { head: ["Disaster", "Date", "Type", "Title"], rows: list.map(function (x) { return [x.declarationType + "-" + x.disasterNumber, x.declarationDate.slice(0, 10), x.incidentType, x.declarationTitle]; }) },
        text: list.length + " declaration" + (list.length === 1 ? "" : "s") + " for " + label + (since ? " since " + since : "") + (list.length ? ", latest:\n" + list.slice(0, 5).map(function (x) { return "• " + x.declarationDate.slice(0, 10) + " " + x.declarationType + "-" + x.disasterNumber + " " + x.incidentType + ": " + clip(x.declarationTitle, 70); }).join("\n") : ".") + "\n" + cite(s) };
    });
    var femaNfipClaims = wrap(async function (county, st, sinceYear, opts) {
      opts = opts || {};
      var label = county + (st ? ", " + st : "");
      await consent("fema", "Look up FEMA flood-insurance (NFIP) claims for " + label + "?", { query: label, ask: opts.ask, preapproved: opts.preapproved });
      var pl = await findPlace(/county$/i.test(county) ? county : county + " County", st);
      var code = pl.stateFips + pl.countyFips, y0 = +sinceYear || new Date().getFullYear() - 10;
      var r = await femaAll("v3/NfipClaims", { $filter: "countyCode eq '" + code + "' and yearOfLoss ge " + y0, $select: "yearOfLoss,amountPaidOnBuildingClaim,amountPaidOnContentsClaim" }, "NfipClaims", 10);
      var by = {};
      r.rows.forEach(function (x) { var y = x.yearOfLoss; by[y] = by[y] || { n: 0, paid: 0 }; by[y].n++; by[y].paid += (+x.amountPaidOnBuildingClaim || 0) + (+x.amountPaidOnContentsClaim || 0); });
      var years = Object.keys(by).sort();
      var total = years.reduce(function (a, y) { return a + by[y].paid; }, 0);
      var url = odata("v3/NfipClaims", { $filter: "countyCode eq '" + code + "' and yearOfLoss ge " + y0 });
      var s = src("OpenFEMA FIMA NFIP Redacted Claims (v3)", url);
      return { ok: true, sources: [s], dataset: "OpenFEMA FIMA NFIP Redacted Claims v3", table: { head: ["Year of loss", "Claims", "Paid ($)"], rows: years.map(function (y) { return [y, by[y].n, Math.round(by[y].paid)]; }) }, chart: { labels: years, values: years.map(function (y) { return Math.round(by[y].paid); }) },
        text: pl.name + ": " + r.rows.length + " flood-insurance claims since " + y0 + (r.more ? "+ (first pages only)" : "") + ", " + money(total) + " paid (building + contents).\n" + years.map(function (y) { return y + ": " + by[y].n + " claims, " + money(by[y].paid); }).join("\n") + "\n" + cite(s) };
    });
    var femaAssistance = wrap(async function (num, opts) {
      opts = opts || {};
      num = parseInt(String(num).replace(/\D/g, ""), 10);
      if (!num) throw userErr("Give a FEMA disaster number, e.g. 4612.");
      await consent("fema", "Look up FEMA assistance totals for disaster " + num + "?", { query: String(num), ask: opts.ask, preapproved: opts.preapproved });
      var f = "disasterNumber eq " + num;
      var own = await femaAll("v2/HousingAssistanceOwners", { $filter: f, $select: "validRegistrations,totalApprovedIhpAmount" }, "HousingAssistanceOwners", 5);
      var ren = await femaAll("v2/HousingAssistanceRenters", { $filter: f, $select: "validRegistrations,totalApprovedIhpAmount" }, "HousingAssistanceRenters", 5);
      var pa = await femaAll("v1/PublicAssistanceFundedProjectsSummaries", { $filter: f, $select: "numberOfProjects,federalObligatedAmount" }, "PublicAssistanceFundedProjectsSummaries", 5);
      function tot(rows, k) { return rows.reduce(function (a, x) { return a + (+x[k] || 0); }, 0); }
      var reg = tot(own.rows, "validRegistrations") + tot(ren.rows, "validRegistrations"), ihp = tot(own.rows, "totalApprovedIhpAmount") + tot(ren.rows, "totalApprovedIhpAmount");
      var paAmt = tot(pa.rows, "federalObligatedAmount"), paN = tot(pa.rows, "numberOfProjects");
      var s1 = src("OpenFEMA Housing Assistance Program Data (Owners v2, Renters v2)", odata("v2/HousingAssistanceOwners", { $filter: f })), s2 = src("OpenFEMA Public Assistance Funded Projects Summaries (v1)", odata("v1/PublicAssistanceFundedProjectsSummaries", { $filter: f }));
      return { ok: true, sources: [s1, s2], dataset: "OpenFEMA Housing Assistance + Public Assistance Funded Projects Summaries",
        table: { head: ["Program", "Count", "Amount ($)"], rows: [["Individual housing assistance (registrations / approved)", reg, Math.round(ihp)], ["Public Assistance (projects / federal obligated)", paN, Math.round(paAmt)]] },
        text: "Disaster " + num + ":\n• Housing assistance: " + (reg ? fmt(reg) + " valid registrations, " + money(ihp) + " approved (individuals & households)" : "no housing-assistance records") + "\n• Public Assistance: " + (paN ? fmt(paN) + " projects, " + money(paAmt) + " federal share obligated" : "no public-assistance records") + "\n" + cite(s1) + "\n" + cite(s2) };
    });

    W.data = { censusPlace: censusPlace, censusCompare: censusCompare, censusTrend: censusTrend, nwsForecast: nwsForecast, nwsAlerts: nwsAlerts, nwsObservations: nwsObservations, earthquakes: earthquakes, riverLevel: riverLevel, femaDisasters: femaDisasters, femaNfipClaims: femaNfipClaims, femaAssistance: femaAssistance, toChart: toChart, geocode: geocode, states: STATES };
    watchDataMode();
    return true;
  }

  /* ── Data → story: "Fetch public data" (fills the table box of ias-datastory.js) ── */
  function watchDataMode() {
    function mount(ta) {
      if (!ta || ta.dataset.iasPub) return;
      ta.dataset.iasPub = "1";
      var esc = IAS.web._i.esc;
      var row = document.createElement("div");
      row.className = "ias-pub-row";
      row.style.cssText = "margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center";
      row.innerHTML = '<label for="ias-pub-kind" style="margin:0">Fetch public data</label>' +
        '<select id="ias-pub-kind" style="width:auto;height:34px"><option value="census">Census: place facts</option><option value="trend">Census: population trend</option><option value="fema">FEMA: disaster declarations</option><option value="nfip">FEMA: flood-insurance claims by year</option><option value="quakes">USGS: earthquakes nearby</option><option value="river">USGS: river gauge (7 days)</option></select>' +
        '<input id="ias-pub-q" type="text" placeholder="e.g. Columbia, Missouri  ·  Boone County, Missouri" style="flex:1;min-width:180px;height:34px" aria-label="Place for the public data">' +
        '<button type="button" id="ias-pub-go" style="min-height:34px">Fetch</button><span id="ias-pub-st" class="ias-web-small" role="status" aria-live="polite"></span>';
      var anchor = ta.nextSibling;
      ta.parentNode.insertBefore(row, anchor && anchor.nextSibling ? anchor.nextSibling : null);
      function sync() { var on = IAS.web.enabled(); row.querySelector("#ias-pub-go").disabled = !on; row.querySelector("#ias-pub-st").textContent = on ? "" : "Turn on 🌐 Web lookups to fetch public data."; }
      sync();
      window.addEventListener("ias:web-settings", sync);
      row.querySelector("#ias-pub-go").addEventListener("click", async function () {
        var kind = row.querySelector("#ias-pub-kind").value, qv = row.querySelector("#ias-pub-q").value.trim(), st = row.querySelector("#ias-pub-st");
        if (!qv) { st.textContent = "Type a place first."; return; }
        st.textContent = "Fetching…";
        var D = IAS.web.data, r, m = /^(.*?),\s*([^,]+)$/.exec(qv);
        if (kind === "census") r = await D.censusPlace(qv);
        else if (kind === "trend") r = await D.censusTrend(qv, "population");
        else if (kind === "fema") r = await D.femaDisasters(m ? m[2] : qv, m ? m[1] : "", "");
        else if (kind === "nfip") r = await D.femaNfipClaims(m ? m[1] : qv, m ? m[2] : "", "");
        else if (kind === "quakes") r = await D.earthquakes(qv, {});
        else r = await D.riverLevel(qv, {});
        if (!r.ok) { st.textContent = r.error; return; }
        if (!r.table || !r.table.rows.length) { st.textContent = "No rows to use."; return; }
        var numeric = r.table.rows.filter(function (x) { return x.some(function (c) { return typeof c === "number"; }); });
        var tsv = [r.table.head.join("\t")].concat(numeric.map(function (x) { return x.map(function (c) { return c == null ? "" : String(c).replace(/\t/g, " "); }).join("\t"); })).join("\n");
        ta.value = tsv;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        var src = document.getElementById("ias-ds-source"), topic = document.getElementById("ias-ds-topic");
        if (src) { src.value = r.dataset + " (" + (r.sources[0] && r.sources[0].url) + ", retrieved " + IAS.web._i.today() + ")"; src.dispatchEvent(new Event("input", { bubbles: true })); }
        if (topic && !topic.value) { topic.value = row.querySelector("#ias-pub-kind").selectedOptions[0].textContent.replace(/^[^:]+:\s*/, "") + " — " + qv; topic.dispatchEvent(new Event("input", { bubbles: true })); }
        st.innerHTML = "Filled " + numeric.length + " rows from " + esc(r.dataset) + ". Check them before writing.";
      });
    }
    var t = document.getElementById("ias-ds-text"); if (t) mount(t);
    new MutationObserver(function () { var x = document.getElementById("ias-ds-text"); if (x && !x.dataset.iasPub) mount(x); }).observe(document.body, { childList: true, subtree: true });
  }

  function start() { var n = 0; (function again() { if (!boot() && ++n < 60) setTimeout(again, 250); })(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-assistant.js ===== */
try {
/* ias-assistant.js — "Ask the studio": an in-app AI assistant (plain JS, classic script).
 *
 * The user types a request in plain language; a local Gemma 4 model (E4B or E2B, WebGPU, loaded
 * through IAS.ai in ias-draft.js) performs it by calling studio ACTIONS — Gemma's native function
 * calling (the model's chat template renders the tool declarations; replies come back as
 * <|tool_call>call:name{…}<tool_call|>). Nothing leaves the computer — except, when the user has switched on
 * opt-in web lookups (ias-web.js), the short queries of the Research tools, each shown to the user first.
 *
 *   IAS.assistant.open() / close() / toggle()
 *   IAS.assistant.ask(text, {model, autoConfirm})  → Promise<{ok, reply, actions:[…], ms}>
 *   IAS.assistant.actions                        the action registry (MCP-style definitions)
 *   IAS.assistant.run(name, args)                run one action directly (validated, one undo step)
 *
 * Action definition: { name, cat, description, inputSchema (JSON Schema), risky, need (IAS.auth
 * capability), final (ends the turn: slow GPU work), confirm(args) → question, run(args) → {ok, summary} }
 * Each user command becomes ONE undo step (IAS.history.squash). Risky actions ask inline first.
 * The model can only call registered actions: no code, files, accounts or settings; network only through the
 * Research tools (Wikipedia/Wikidata/your search provider; hidden from the model while web lookups are off).
 * Routing: a keyword router (model fallback) picks 1–2 categories, so the model only sees the
 * tools it needs (smaller prompt, better choices on the small model).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.assistant) return;

  var MAX_STEPS = 5;
  var LS_MODEL = "ias.assistant.model", LS_POS = "ias.assistant.pos";
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function clip(t, n) { t = String(t == null ? "" : t).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  // Parse article/model HTML in an inert document: no scripts, no onerror/onload
  // handlers, no image requests (a detached div of the live page would run them).
  var inertDoc = null;
  function scratch() {
    try { inertDoc = inertDoc || document.implementation.createHTMLDocument(""); return inertDoc.createElement("div"); } catch (e) { return document.createElement("template").content.appendChild(document.createElement("div")); }
  }
  function plain(html) { var d = scratch(); d.innerHTML = String(html || ""); return (d.textContent || "").replace(/\s+/g, " ").trim(); }
  // only http(s) links may leave the panel (never data:, javascript:, blob:, file:)
  function safeUrl(u) { try { var x = new URL(String(u || ""), location.href); return /^https?:$/.test(x.protocol) ? x.href : null; } catch (e) { return null; } }
  function words(t) { return (String(t || "").match(/\S+/g) || []).length; }
  function q(s) { return "“" + clip(s, 50) + "”"; }

  /* ════════════════════ studio access ════════════════════ */
  /* eslint-disable no-undef */
  function secs() { try { return articleStructure.sections; } catch (e) { return []; } }
  function hotspots() { try { return hotspotsList; } catch (e) { return []; } }
  function refreshSections() { try { updateSectionsList(); } catch (e) {} }
  /* eslint-enable no-undef */
  function recorder() { var el = document.querySelector("[camera-movement-recorder]"); return el && el.components && el.components["camera-movement-recorder"]; }
  function scroller() { var el = document.querySelector("[scroll-animator]"); return el && el.components && el.components["scroll-animator"]; }
  function recs() { var r = recorder(); return (r && r.allRecordings) || []; }
  var _api = null;
  function api() { if (!_api) { if (!IAS.templates || !IAS.templates.makeApi) throw new Error("The studio is still starting."); _api = IAS.templates.makeApi("assistant"); } return _api; }
  function changed() {
    refreshSections();
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "assistant" } })); } catch (e) {}
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
    try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
  }
  // ias-trust.js: label what the assistant wrote as AI content ("Needs review" before publishing)
  function aiMark(i, pictures) {
    var list = [].concat(i).filter(function (x) { return x >= 0; });
    if (!list.length) return;
    try { window.dispatchEvent(new CustomEvent("ias:ai-change", { detail: { indices: list, text: !pictures, pictures: !!pictures, model: "Gemma 4 " + String(state.model || "").toUpperCase() + " (Ask the studio)", source: "assistant" } })); } catch (e) {}
  }
  function secsOfPath(idx) { var o = []; secs().forEach(function (s, k) { if (s.type === "3d" && +s.recordingIndex === idx) o.push(k); }); return o; }
  function fail(msg) { return { ok: false, error: msg }; }
  function okr(summary, extra) { return Object.assign({ ok: true, summary: summary }, extra || {}); }

  function secKind(s) {
    if (!s) return "?";
    if (s.type === "article") return s.iasTitleCard ? "title card" : s.layout ? ({ "gallery-strip": "gallery", "before-after": "before/after", "sticky-split": "sticky steps" })[s.layout] || s.layout : "text";
    return { "3d": "3D scene", hotspot: "hotspot image", video: "video", audio: "audio" }[s.type] || s.type;
  }
  function secTitle(s) {
    if (!s) return "";
    if (s.layout === "quote" && s.data) return s.data.quote || s.title;
    return s.title || s.name || (s.data && (s.data.subtitle || s.data.kicker)) || "";
  }
  function secLabel(i) { var s = secs()[i]; return "section " + (i + 1) + " " + q(secTitle(s) || secKind(s)); }
  // 1-based section number from the model → 0-based index (−1 / "last" = the last one)
  function secIndex(n, allowEnd) {
    var list = secs();
    if (typeof n === "string") {
      var t = n.trim().toLowerCase();
      if (/^(last|end|bottom)$/.test(t)) n = -1;
      else if (/^(first|start|top)$/.test(t)) n = 1;
      else n = parseInt(t, 10);
    }
    n = Math.round(Number(n));
    if (n === -1 || (allowEnd && n === list.length + 1)) return allowEnd && n !== -1 ? list.length : list.length - 1;
    if (!(n >= 1 && n <= list.length)) return -2;
    return n - 1;
  }
  function needSec(n) {
    var i = secIndex(n);
    if (i < 0) throw new Error("There is no section " + n + " (the article has " + secs().length + " sections).");
    return i;
  }
  // after api.addSection appended a section: move it to just after section `after` (1-based; default end)
  function placeNew(after) {
    var list = secs();
    var sec = list.pop();
    var pos = list.length;
    if (after != null && after !== "") {
      var a = secIndex(after, true);
      if (a >= -1) pos = Math.min(list.length, a + 1);
    }
    if (pos < 1 && list[0] && list[0].iasTitleCard) pos = 1;
    list.splice(pos, 0, sec);
    changed();
    return pos;
  }
  function paragraphs(text) {
    return String(text || "").split(/\n{2,}|\r\n\r\n|\n(?=\S)/).map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("");
  }
  function mediaOf(html) {
    var d = scratch();
    d.innerHTML = String(html || "");
    var keep = [];
    Array.prototype.forEach.call(d.children, function (c) { if (c.matches("figure, img, video, iframe") || c.querySelector("img, video, iframe")) keep.push(c.outerHTML); });
    return keep.join("");
  }
  function toHex(c) {
    c = String(c || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    if (/\s/.test(c) && !/[(,]/.test(c)) c = c.replace(/\s+/g, "").toLowerCase(); // "dark blue" → darkblue
    try {
      var cv = document.createElement("canvas").getContext("2d");
      cv.fillStyle = "#010203";
      cv.fillStyle = c;
      var v = cv.fillStyle;
      if (v === "#010203" && !/^#?010203$/i.test(c)) return null;
      if (/^#/.test(v)) return v;
      var m = v.match(/\d+(\.\d+)?/g);
      if (m) return "#" + m.slice(0, 3).map(function (x) { return ("0" + (+x).toString(16)).slice(-2); }).join("");
    } catch (e) {}
    return null;
  }

  /* ── title card ── */
  function titleCardParts() {
    var s = secs()[0];
    if (!s || !s.iasTitleCard) return null;
    var d = scratch();
    d.innerHTML = s.content || "";
    var out = { title: s.title || "", kicker: "", dek: "", byline: "", bg: s.bgColor };
    Array.prototype.forEach.call(d.querySelectorAll("p"), function (p) {
      var st = p.querySelector("strong"), em = p.querySelector("em");
      if (st && !out.kicker && plain(st.outerHTML) === plain(p.innerHTML)) out.kicker = st.textContent.trim();
      else if (em && !out.dek) out.dek = em.textContent.trim();
      else if (!out.byline) out.byline = p.textContent.trim();
    });
    return out;
  }

  /* ── pictures in the article (in reading order) ── */

  /* ════════════════════ scene objects + camera helpers ════════════════════ */
  function baseName(label) { return String(label || "").replace(/\s+#.*$/, "").replace(/\s*\([^)]*\)|\s+[\d.]+$/g, "").trim(); }
  function boxOf(el) {
    var T = window.THREE;
    try { var R = IAS.cinema.shots.resolve(el); return R; } catch (e) {}
    if (!T || !el.object3D) return null;
    return null;
  }
  function objectGroups() {
    var groups = {}, order = [];
    var list = (IAS.cinema && IAS.cinema.shots && IAS.cinema.shots.targets()) || [];
    list.forEach(function (t) {
      if (/^annotation-/.test(t.label)) return;
      var b = baseName(t.label) || t.id;
      if (!groups[b]) { groups[b] = { name: b, els: [] }; order.push(b); }
      groups[b].els.push(t.el);
    });
    return order.map(function (k) { return groups[k]; });
  }
  function unionOf(els) {
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], any = false;
    els.forEach(function (el) {
      var R = boxOf(el);
      if (!R) return;
      var h = R.size ? [R.size[0] / 2, R.size[1] / 2, R.size[2] / 2] : [R.radius, R.radius, R.radius];
      for (var k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], R.center[k] - h[k]); mx[k] = Math.max(mx[k], R.center[k] + h[k]); }
      any = true;
    });
    if (!any) return null;
    var c = [0, 1, 2].map(function (k) { return (mn[k] + mx[k]) / 2; });
    var sz = [0, 1, 2].map(function (k) { return mx[k] - mn[k]; });
    return { center: c, size: sz, radius: Math.max(0.2, Math.sqrt(sz[0] * sz[0] + sz[1] * sz[1] + sz[2] * sz[2]) / 2) };
  }
  // where the story happens: the middle 70 % of object centres (ignores huge grounds and far mountains)
  var _rs = { t: 0, v: null };
  function robustScene() {
    if (Date.now() - _rs.t < 3000) return _rs.v;
    _rs.t = Date.now();
    return (_rs.v = robustScene0());
  }
  function robustScene0() {
    var cs = [];
    objectGroups().forEach(function (g) { g.els.forEach(function (el) { var R = boxOf(el); if (R) cs.push(R); }); });
    if (!cs.length) return null;
    function pct(k, p) { var v = cs.map(function (r) { return r.center[k]; }).sort(function (a, b) { return a - b; }); return v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * p)))]; }
    var x0 = pct(0, 0.15), x1 = pct(0, 0.85), z0 = pct(2, 0.15), z1 = pct(2, 0.85), y0 = pct(1, 0.1), y1 = pct(1, 0.85);
    var c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], sz = [x1 - x0, Math.max(1, y1 - y0), z1 - z0];
    return { center: c, size: sz, radius: Math.max(3, Math.sqrt(sz[0] * sz[0] + sz[2] * sz[2]) / 2) };
  }
  function tame(t) {
    // a huge flat ground or a far mountain range would put the camera kilometres away
    var R = robustScene();
    if (!R || t.radius <= R.radius * 2.5) return t;
    var c = [R.center[0], Math.min(t.center[1], R.center[1]), R.center[2]];
    return { ref: { center: c, radius: R.radius }, label: t.label, center: c, radius: R.radius, size: R.size };
  }
  var STOP = { the: 1, a: 1, an: 1, of: 1, on: 1, at: 1, to: 1, in: 1, little: 1, small: 1, big: 1, old: 1 };
  function toks(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(function (w) { return w && !STOP[w]; }).map(function (w) { return w.replace(/(es|s)$/, ""); }); }
  // a scene object (or group of same-named objects) by name → {ref, label, center, radius}
  function findTarget(name) {
    if (name && typeof name === "object") return null;
    var n = String(name || "").trim();
    var groups = objectGroups();
    if (!groups.length) throw new Error("The scene has no objects to aim the camera at.");
    var all = function () { var U = robustScene(); return U && { ref: { center: U.center, radius: U.radius }, label: "the whole scene", center: U.center, radius: U.radius, size: U.size }; };
    if (!n || /^(scene|whole scene|everything|all|the scene|the whole scene|landscape|world)$/i.test(n)) return all();
    var qt = toks(n), best = null, bestS = 0;
    groups.forEach(function (g) {
      var gt = toks(g.name), s = 0;
      var gl = g.name.toLowerCase(), nl = n.toLowerCase().replace(/^the\s+/, "");
      if (gl === nl || gl === "the " + nl) s = 100;
      else {
        qt.forEach(function (w) { if (gt.indexOf(w) >= 0) s += 20; else if (gt.some(function (x) { return x.indexOf(w) === 0 || w.indexOf(x) === 0; })) s += 8; });
        if (s) s -= Math.max(0, gt.length - qt.length) * 3; // prefer "The hut" over "Hiker reading the sign"
      }
      if (s > bestS) { bestS = s; best = g; }
    });
    if (!best) {
      // ids (#tpl-…) and words like "valley", "town" that may match many parts
      if (/^(valley|town|village|city|landscape|area|scene)$/i.test(n)) return all();
      throw new Error('No object called "' + n + '" in the scene. Objects: ' + groups.slice(0, 12).map(function (g) { return g.name; }).join(", "));
    }
    if (best.els.length === 1) {
      var R = boxOf(best.els[0]) || { center: [0, 0, 0], radius: 1 };
      return tame({ ref: best.els[0], label: best.name, center: R.center, radius: R.radius, size: R.size });
    }
    var U = unionOf(best.els);
    return tame({ ref: { center: U.center, radius: U.radius }, label: best.name + " (" + best.els.length + ")", center: U.center, radius: U.radius, size: U.size });
  }
  function pathIndex(ref, allowDefault) {
    var list = recs();
    if (!list.length) throw new Error("There are no camera paths yet.");
    if (ref == null || ref === "") {
      if (!allowDefault) throw new Error("Which camera path?");
      var s = scroller();
      var cur = s && s.currentRecordingIndex;
      return cur >= 0 && list[cur] ? cur : list.length - 1;
    }
    if (typeof ref === "number" || /^\d+$/.test(String(ref).trim())) {
      var k = +ref - 1;
      if (list[k]) return k;
    }
    var t = String(ref).toLowerCase().trim();
    for (var i = 0; i < list.length; i++) if (String(list[i].name).toLowerCase() === t) return i;
    // a 3D section's title
    var ss = secs();
    for (var j = 0; j < ss.length; j++) if (ss[j].type === "3d" && String(ss[j].name || "").toLowerCase() === t && list[ss[j].recordingIndex]) return ss[j].recordingIndex;
    for (var m = 0; m < list.length; m++) if (String(list[m].name).toLowerCase().indexOf(t) >= 0 || t.indexOf(String(list[m].name).toLowerCase()) >= 0) return m;
    throw new Error('No camera path called "' + ref + '". Paths: ' + list.map(function (r, x) { return x + 1 + ". " + r.name; }).join(", "));
  }
  function frames(idx) { var r = recs()[idx]; return (r && r.step_1 && r.step_1.position && r.step_1.position.length) || 0; }
  function secsOf(n) { return Math.round((n / 30) * 10) / 10; }
  function pathsChanged(idx) {
    var r = recorder(), s = scroller();
    try { r.updateRecordingSelector && r.updateRecordingSelector(); } catch (e) {}
    try { r.updateRecordingInfo && r.updateRecordingInfo(); } catch (e) {}
    try { s && s.updateRecordingSelector && s.updateRecordingSelector(); } catch (e) {}
    if (idx != null) showPath(idx, 0);
    changed();
  }
  function showPath(idx, frame) {
    try {
      if (IAS.timeline && IAS.timeline.selectPath) IAS.timeline.selectPath(idx);
      else { var sel = document.getElementById("recording-select-scroll"); if (sel) { sel.value = String(idx); sel.dispatchEvent(new Event("change", { bubbles: true })); } }
      var s = scroller();
      if (s && s.currentRecordingIndex !== idx && s.loadRecording) s.loadRecording(idx);
      if (frame != null && s && s.jumpToFrame) s.jumpToFrame(Math.max(0, Math.min(frames(idx) - 1, frame)));
    } catch (e) {}
  }
  // captions (text slides) of a path: read / write with the editor rows kept in step
  function getSlides(idx) {
    var s = scroller();
    if (!s) return [];
    try { if (s.currentRecordingIndex >= 0 && s.autoSaveCurrentSlides) s.autoSaveCurrentSlides(); } catch (e) {}
    return ((s.recordingTextSlides && s.recordingTextSlides[idx]) || []).map(function (x) { return Object.assign({}, x); });
  }
  function setSlides(idx, list) {
    var s = scroller();
    if (!s) throw new Error("Captions are not ready.");
    list = list.slice().sort(function (a, b) { return a.frameNumber - b.frameNumber; });
    s.recordingTextSlides[idx] = list;
    if (s.currentRecordingIndex === idx && s.loadTextSlidesForRecording) s.loadTextSlidesForRecording(idx);
    secs().forEach(function (sec) {
      if (sec.type === "3d" && +sec.recordingIndex === idx && sec.hasTextSlides) sec.textSlides = list.filter(function (x) { return x.frameNumber > 0 && x.durationFrames > 0; }).map(function (x) { var o = { text: x.text, frameNumber: x.frameNumber, durationFrames: x.durationFrames }; if (x.dock) o.dock = x.dock; return o; });
    });
    try { document.dispatchEvent(new CustomEvent("ias:slides-changed")); } catch (e) {}
    try { IAS.pacing && IAS.pacing.refresh && IAS.pacing.refresh(); } catch (e) {}
  }
  function captionHtml(text) {
    text = String(text || "").trim();
    var m = /^(.{3,60}?)[:—–-]\s+(.+)$/.exec(text);
    if (m && words(m[1]) <= 6) return "<h2>" + esc(m[1].trim()) + "</h2><p>" + esc(m[2].trim()) + "</p>";
    return "<p>" + esc(text) + "</p>";
  }
  function cameraFrameOf(idx, target) {
    // the frame where the target is most centred and close in the view
    var st = recs()[idx].step_1, best = 0, bestS = Infinity;
    for (var i = 0; i < st.position.length; i++) {
      var p = st.position[i], r = st.rotation[i];
      var pitch = (r[0] * Math.PI) / 180, yaw = (r[1] * Math.PI) / 180;
      var f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      var d = [target.center[0] - p[0], target.center[1] - p[1], target.center[2] - p[2]];
      var L = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
      var cos = (f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) / L;
      var s = (1 - cos) * 10 + L / Math.max(1, target.radius * 6);
      if (s < bestS) { bestS = s; best = i; }
    }
    return best;
  }
  function lookRot(eye, target) {
    var dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2];
    var ry = (Math.atan2(-dx, -dz) * 180) / Math.PI;
    var rx = (Math.atan2(dy, Math.sqrt(dx * dx + dz * dz) || 1e-4) * 180) / Math.PI;
    return [+rx.toFixed(2), +ry.toFixed(2), 0];
  }
  function fwdOf(rot) { var p = (rot[0] * Math.PI) / 180, y = (rot[1] * Math.PI) / 180; return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function len3(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }

  // words → numbers
  var SPEED = { "very slow": 2.2, slow: 1.6, normal: 1, medium: 1, fast: 0.65, "very fast": 0.45 };
  var DIST = { "very close": 0.45, close: 0.65, medium: 1, normal: 1, far: 1.7, "very far": 2.6 };
  var HEIGHT = { ground: -0.25, low: 0.05, eye: 0.3, medium: 0.3, normal: 0.3, high: 1.1, "very high": 2.2, overhead: 3 };
  var SIDE = { front: 0, south: 0, right: 90, east: 90, back: 180, behind: 180, north: 180, left: 270, west: 270 };
  var SHOT_TYPES = ["fly-over", "fly-to", "hold", "orbit", "reveal-orbit", "dolly-in", "dolly-out", "push-past", "crane-up", "crane-down", "pedestal-up", "pedestal-down", "truck", "fly-through", "top-down-hero", "whip-pan", "rack-focus", "dolly-zoom", "handheld"];
  var CINEMA_ALIAS = { "push-in": "dolly-in", "zoom-in": "dolly-in", "pull-back": "dolly-out", "pull-out": "dolly-out", "zoom-out": "dolly-out", "circle": "orbit", "rise": "crane-up", "descend": "crane-down", "glide": "fly-to", "fly": "fly-to", "flyover": "fly-over", "fly over": "fly-over", "track": "truck", "bird's-eye": "top-down-hero", "birds-eye": "top-down-hero", "static": "hold" };

  function shotFrames(type, speed, explicit) {
    if (explicit > 1) return Math.round(explicit);
    var baseF = { "fly-over": 360, "fly-to": 240, hold: 90 }[type];
    if (!baseF) { var l = IAS.cinema.shots.list().filter(function (x) { return x.id === type; })[0]; baseF = (l && l.frames) || 240; }
    var mult = SPEED[String(speed || "normal").toLowerCase()] || 1;
    return Math.max(20, Math.round(baseF * mult));
  }
  // one shot → recording {step_1:{position, rotation}}; prev = previous recording (to start where it ended)
  function buildShot(sh, prev, name) {
    // no move type (small models forget it): an area → fly over it; an object → travel to it
    if (!sh.type) sh.type = /^(scene|valley|landscape|town|village|city|area|everything)$/i.test(String(sh.target || "").trim()) ? "fly-over" : "fly-to";
    var type = String(sh.type || "").toLowerCase().trim();
    type = CINEMA_ALIAS[type] || type;
    if (SHOT_TYPES.indexOf(type) < 0) throw new Error('Unknown camera move "' + sh.type + '". Use one of: ' + SHOT_TYPES.join(", "));
    var T = findTarget(sh.target);
    var T2 = sh.target2 ? findTarget(sh.target2) : null;
    var n = shotFrames(type, sh.speed, +sh.frames);
    var fd = (IAS.cinema.shots.frameDistance && IAS.cinema.shots.frameDistance(T.radius, 60, 0.7)) || T.radius * 2.5;
    var distW = DIST[String(sh.distance || "").toLowerCase()];
    var hW = HEIGHT[String(sh.height || "").toLowerCase()];
    var side = sh.side != null ? (SIDE[String(sh.side).toLowerCase()] != null ? SIDE[String(sh.side).toLowerCase()] : +sh.side) : null;
    var st0 = prev && prev.step_1, lastP = st0 ? st0.position[st0.position.length - 1] : null, lastR = st0 ? st0.rotation[st0.rotation.length - 1] : null;
    var B = IAS.templates.buildRecording;
    var c = T.center, R = T.radius;
    if (type === "fly-over") {
      var h = R * (hW != null ? Math.max(0.25, hW * 0.6) : 0.55);
      var ang = ((side != null ? side : 200) * Math.PI) / 180;
      var dir = [Math.sin(ang), 0, Math.cos(ang)]; // from this side across to the other
      var top = c[1] + (T.size ? T.size[1] / 2 : 0);
      var span = R * 0.9;
      var pts = [-1, -0.33, 0.33, 1].map(function (k) { return [c[0] - dir[0] * span * k, top + h * (1 - 0.15 * k), c[2] - dir[2] * span * k]; });
      if (lastP) pts.unshift(lastP);
      var keys = pts.map(function (p, i) { var ahead = [p[0] - dir[0] * R * 1.1, c[1], p[2] - dir[2] * R * 1.1]; return { position: p, lookAt: i === 0 && lastR ? add3(p, mul3(fwdOf(lastR), 10)) : ahead }; });
      return B(name, { type: "keyframes", keys: keys, frames: n, ease: "smooth" });
    }
    if (type === "fly-to" || type === "hold") {
      var dist = fd * (distW || (type === "hold" ? 1 : 0.8));
      var hh = R * (hW != null ? hW : 0.3);
      var from = lastP || null;
      var adir;
      if (side != null) { var a2 = (side * Math.PI) / 180; adir = [Math.sin(a2), 0, Math.cos(a2)]; }
      else if (from) { var dd = [from[0] - c[0], 0, from[2] - c[2]]; var L = len3(dd) || 1; adir = [dd[0] / L, 0, dd[2] / L]; }
      else adir = [Math.sin(0.6), 0, Math.cos(0.6)];
      var end = [c[0] + adir[0] * dist, c[1] + hh, c[2] + adir[2] * dist];
      if (type === "hold") {
        var near = [c[0] + adir[0] * dist * 0.94, c[1] + hh, c[2] + adir[2] * dist * 0.94];
        return B(name, { type: "dolly", from: end, to: near, lookAt: c, frames: n, ease: "inOut" });
      }
      if (!from) from = [c[0] + adir[0] * dist * 4, c[1] + Math.max(dist * 2, R * 3), c[2] + adir[2] * dist * 4];
      var via = (sh.via ? [].concat(sh.via) : []).map(function (v) { var V = findTarget(v); return [V.center[0], V.center[1] + Math.max(V.radius, R) * 1.2, V.center[2]]; });
      var mid = [from[0] + (end[0] - from[0]) * 0.55, Math.max(end[1], from[1] * 0.6 + end[1] * 0.4), from[2] + (end[2] - from[2]) * 0.55];
      var kp = [from].concat(via.length ? via : [mid], [end]);
      var k2 = kp.map(function (p, i) { return { position: p, lookAt: i === 0 && lastR ? add3(p, mul3(fwdOf(lastR), Math.max(5, dist))) : c }; });
      return B(name, { type: "keyframes", keys: k2, frames: n, ease: "smooth" });
    }
    var o = { target: T.ref, frames: n };
    if (T2) o.target2 = T2.ref;
    if (distW) o.distance = fd * distW;
    if (hW != null) o.height = R * hW;
    if (side != null) o.angle = side;
    return IAS.cinema.shots.build(name, type, o);
  }
  function describeShot(sh) {
    var t = CINEMA_ALIAS[String(sh.type || "").toLowerCase()] || sh.type;
    return [sh.speed && sh.speed !== "normal" ? sh.speed : "", t, sh.target ? (t === "fly-to" ? "to " : "on ") + sh.target : "", sh.height ? "(" + sh.height + ")" : "", sh.distance ? "(" + sh.distance + ")" : ""].filter(Boolean).join(" ");
  }
  function resample(rec, n) {
    var st = rec.step_1, N = st.position.length;
    if (n < 2 || N < 2) return;
    function at(arr, f, ang) {
      var i0 = Math.floor(f), i1 = Math.min(N - 1, i0 + 1), a = f - i0;
      if (typeof arr[0] === "number") return +(arr[i0] + (arr[i1] - arr[i0]) * a).toFixed(3);
      return arr[i0].map(function (v, k) { var w = arr[i1][k]; var d = w - v; if (ang) d = ((d + 540) % 360) - 180; return +(v + d * a).toFixed(3); });
    }
    var P = [], Rr = [], F = [], C = [];
    for (var i = 0; i < n; i++) {
      var f = (i * (N - 1)) / (n - 1);
      P.push(at(st.position, f)); Rr.push(at(st.rotation, f, true));
      if (st.fov) F.push(at(st.fov, f)); if (st.focus) C.push(at(st.focus, f));
    }
    st.position = P; st.rotation = Rr;
    if (st.fov) st.fov = F; if (st.focus) st.focus = C;
    st.frameCount = n; st.duration = n / (st.frameRate || 30);
  }
  function retimeSlides(idx, factor, maxF) {
    var sl = getSlides(idx);
    if (!sl.length) return 0;
    sl.forEach(function (x) { x.frameNumber = Math.max(1, Math.round(x.frameNumber * factor)); x.durationFrames = Math.max(10, Math.round(x.durationFrames * factor)); if (maxF && x.frameNumber + x.durationFrames > maxF) x.durationFrames = Math.max(10, maxF - x.frameNumber); });
    setSlides(idx, sl);
    return sl.length;
  }

  /* ════════════════════ help lookup ════════════════════ */
  async function helpData() {
    if (!IAS.helpData) {
      // help/articles.js loads with the Help Center (ias-help.js registers the lazy bundle on first open)
      try { if (IAS.lazy && IAS.lazy.manifest && !IAS.lazy.manifest.help) IAS.lazy.manifest.help = { js: ["help/articles.js", "help/help-center.js"], css: ["help/help.css"] }; await IAS.lazy("help"); } catch (e) {}
    }
    for (var i = 0; i < 30 && !IAS.helpData; i++) await sleep(100);
    return IAS.helpData || null;
  }
  var QSTOP = { how: 1, do: 1, i: 1, can: 1, my: 1, you: 1, what: 1, where: 1, is: 1, it: 1, me: 1, with: 1, for: 1, and: 1, or: 1, way: 1 };
  function bestArticle(data, query) {
    var arts = data.articles || [];
    var exact = arts.filter(function (a) { return a.id === query; })[0];
    if (exact) return exact;
    var qt = toks(query).filter(function (w) { return !QSTOP[w]; });
    var docs = arts.map(function (a) { return { a: a, title: toks(a.title), hay: toks([a.title, a.summary, (a.keywords || []).join(" ")].join(" ")) }; });
    var idf = {};
    qt.forEach(function (w) { var df = docs.filter(function (d) { return d.hay.indexOf(w) >= 0; }).length; idf[w] = Math.log((docs.length + 1) / (df + 0.5)); });
    var best = null, bs = 0;
    docs.forEach(function (d) {
      var s = 0;
      qt.forEach(function (w) { if (d.hay.indexOf(w) >= 0) s += idf[w]; if (d.title.indexOf(w) >= 0) s += 2 * idf[w]; });
      if (qt.length && d.title[0] === qt[0]) s += idf[qt[0]] + 1; // "Publish: …" for "publish"
      s -= d.title.length * 0.05;
      if (s > bs) { bs = s; best = d.a; }
    });
    return best;
  }
  function stripMd(t) { return String(t || "").replace(/\*\*/g, "").replace(/\[\[[^|\]]*\|([^\]]*)\]\]/g, "$1").replace(/\[\[([^\]]*)\]\]/g, "$1"); }

  /* ════════════════════ ACTION REGISTRY ════════════════════ */
  var CATS = {
    text: "Change the words: headline, kicker, dek, byline, write/edit/shorten/rewrite text sections, highlight words, count-up numbers, section animation, motion style, section background colour",
    structure: "Add, move, delete sections; add quotes, stats (numbers), chapters, timelines",
    pictures: "Pictures already in the article: hotspot image markers, gallery captions, before/after labels",
    look: "Look of the 3D scene: mood, lighting (golden hour, night…), accent lights, effects (vignette, film, bloom…), sky colour, brand kits and brand colours/fonts",
    camera: "3D camera moves and paths (fly, orbit, push in, crane, glide, slow down/speed up, higher/lower, closer), the 3D captions (add, edit, timing, position left/right/bottom, style)",
    checks: "Run the layout check or pacing check and fix problems",
    output: "Preview on phone/tablet/desktop, play the camera timeline, save, rename, publish/export, template gallery, apply a template, draft from text, voice-over",
    write: "Write a whole new article or story about a topic (any length), a sample article, start afresh / start over / a new empty article",
    research: "Look things up on Wikipedia, Wikidata or the web, fact-check a claim, check the article's facts online, answer 'according to Wikipedia'",
    help: "Questions about how to use the studio",
  };
  var ROUTES = {
    text: /\b(headline|title|kicker|dek|subtitle|byline|intro|paragraph|text|section \d+ (shorter|longer)|shorter|longer|rewrite|reword|summari[sz]e|tone|edit|highlight|mark|count.?up|animation|animate|motion|typewriter|fade|background colou?r|words?)\b/i,
    structure: /\b(add|insert|move|delete|remove|swap|reorder|put)\b.*\b(section|quote|stats?|numbers?|chapter|timeline)\b|\b(quote|chapter|timeline|stats)\b|\bto the (end|top|start)\b/i,
    pictures: /\b(picture|image|photo|drawing|draw|illustration|hotspot|marker|gallery|before.?after)\b/i,
    look: /\b(mood|light|lighting|golden|sunset|sunrise|dawn|dusk|night|overcast|daylight|studio light|accent|effect|vignette|bloom|film|grain|sepia|duotone|halftone|fog|blur|depth of field|sky|brand|newsroom|editorial|documentary kit|tech launch|font|colou?rs?|look like|darker|brighter|warmer|cooler)\b/i,
    camera: /\b(camera|shot|path|fly|flies|flying|orbit|circle|push|pull|dolly|crane|glide|zoom|pan|tilt|track|truck|move|slow(er|ly)?|fast(er)?|speed|higher|lower|closer|farther|further|caption|slide|captions|dock)\b/i,
    checks: /\b(check|layout check|pacing|too fast|readable|problems|issues|fix (the )?(layout|pacing))\b/i,
    output: /\b(preview|phone|mobile|tablet|desktop|laptop|show (it|me)|play|timeline|save|rename|publish|export|download|template|gallery|draft|voice|narrat)/i,
    write: /\b(write|compose|create|make|draft)\b[^.?!]*\b(article|story|piece|feature|essay|report)\b|\b(start (afresh|over|again|from scratch|anew)|new (blank |empty )?article|blank article|empty article|sample article|deep dive|\d{3,4}\s*words?)\b|\bwrite (about|on)\b/i,
    research: /https?:\/\/|\b[\w-]+\.(gov|com|org|edu|net|us|uk|de|io)\b|\b(census|population of|median (household )?income|poverty rate|forecast|weather|alerts?|earthquakes?|river (level|gauge)|gauge|flood(ing)? (claims|insurance)|nfip|fema|disaster declarations?|usgs|nws|wikipedia|wikidata|wiki|duckduckgo|ddg|wayback|internet archive|archived?|snapshots?|what did (this|the|that) (page|site)|what changed on|look (it )?up|lookup|search (the )?(web|online|internet)|google|fact[- ]?check|check (it |this |that |the facts |facts )?(on|online|with|against)|according to|verify|cite|sources?\b)/i,
  };
  var ACTIONS = [];
  function def(a) { ACTIONS.push(a); return a; }
  var S = function (d, extra) { return Object.assign({ type: "string", description: d }, extra || {}); };
  var I = function (d) { return { type: "integer", description: d }; };
  var N_ = function (d) { return { type: "number", description: d }; };
  var B_ = function (d) { return { type: "boolean", description: d }; };
  var SEC = I("section number from the outline (-1 = last section)");
  var AFTER = I("the section number the new one goes after, exactly as the user says ('after section 8' = 8; omit = at the end)");
  var PATH = S("camera path name or number (omit = the current path)");

  /* ── read ── */
  def({ name: "get_article_outline", read: true, cat: "core", description: "Read the numbered list of sections (already given above; use only if it changed).", inputSchema: { type: "object", properties: {} }, run: function () { return okr("Outline read", { outline: outline(true) }); } });
  def({ name: "get_section", read: true, cat: "text", description: "Read the full text of one section (needed before rewriting or shortening it).", inputSchema: { type: "object", properties: { section: SEC }, required: ["section"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i], o = { section: i + 1, kind: secKind(s), heading: secTitle(s) };
    if (s.type === "article") { o.text = clip(plain(s.content), 2400); o.words = words(o.text); if (s.data) o.data = JSON.parse(JSON.stringify(s.data)); o.pictures = (String(s.content || "").match(/<img/gi) || []).length; }
    if (s.type === "3d") o.captions = getSlides(s.recordingIndex).map(function (x, k) { return k + 1 + ": " + clip(plain(x.text), 120); });
    if (s.type === "hotspot") { var h = hotspots()[s.hotspotIndex]; o.markers = h ? h.markers.map(function (m, k) { return k + 1 + ": " + clip(m.text, 100); }) : []; }
    return okr("Read " + secLabel(i), o);
  } });

  /* ── text ── */
  def({ name: "set_title_card", cat: "text", need: "editStory", description: "Change the title card at the top: headline, kicker (small label above), dek (one-line summary under the headline) or byline. Give only what changes.", inputSchema: { type: "object", properties: { title: S("the headline"), kicker: S("small label above the headline"), dek: S("one-sentence summary under the headline"), byline: S("e.g. By Ana Ruiz") } }, run: async function (a) {
    var p = titleCardParts() || { title: "", kicker: "", dek: "", byline: "" };
    var ch = [];
    ["title", "kicker", "dek", "byline"].forEach(function (k) { if (a[k] != null && a[k] !== p[k]) { p[k] = a[k]; ch.push(k === "title" ? "headline" : k); } });
    if (!ch.length) return okr("Title card unchanged");
    await api().setTitleCard({ title: p.title, kicker: p.kicker, dek: p.dek, byline: p.byline, background: p.bg });
    changed(); aiMark(0);
    return okr("Changed the " + ch.join(", ") + (a.title ? " to " + q(a.title) : ""));
  } });
  def({ name: "add_text_section", cat: "text", need: "editStory", description: "Add a new text section with a heading and body text.", inputSchema: { type: "object", properties: { heading: S("section heading"), body: S("the text; blank line between paragraphs"), after: AFTER }, required: ["body"] }, run: async function (a) {
    await api().addSection("text", { title: a.heading || "", html: paragraphs(a.body) });
    var pos = placeNew(a.after); aiMark(pos);
    return okr("Added a text section " + q(a.heading || clip(a.body, 30)) + " as section " + (pos + 1));
  } });
  def({ name: "edit_section_text", cat: "text", need: "editStory", description: "Replace the heading and/or body text of a section (use to shorten, lengthen, rewrite or fix text). Pictures in the section are kept. For a quote section use edit_quote.", inputSchema: { type: "object", properties: { section: SEC, heading: S("new heading (omit to keep)"), body: S("new full body text (omit to keep); blank line between paragraphs") }, required: ["section"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    if (s.iasTitleCard) return fail("Section 1 is the title card: use set_title_card.");
    if (a.heading == null && a.body == null) return fail("Give a heading or a body.");
    var before = words(plain(s.content));
    if (s.type === "article") {
      if (a.heading != null) s.title = a.heading;
      if (a.body != null) {
        if (s.layout === "chapter") { s.data = Object.assign({}, s.data, { subtitle: a.body }); }
        else if (s.layout === "quote") { s.data = Object.assign({}, s.data, { quote: a.body }); }
        else s.content = paragraphs(a.body) + mediaOf(s.content);
      }
    } else if (a.heading != null) s.name = a.heading;
    else return fail("That section has no body text (it is a " + secKind(s) + ").");
    changed(); aiMark(i);
    var after = words(plain(s.content));
    return okr("Edited " + secLabel(i) + (a.body != null && s.type === "article" && !s.layout ? " (" + before + " → " + after + " words)" : ""));
  } });
  def({ name: "highlight_text", cat: "text", need: "editStory", description: "Highlight a phrase in a text section (marker sweep when scrolled to).", inputSchema: { type: "object", properties: { section: SEC, phrase: S("exact words to highlight, as written in the section") }, required: ["section", "phrase"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    var r = wrapPhrase(s, a.phrase, function (t) { var m = document.createElement("mark"); m.textContent = t; return m; });
    if (!r) return fail("Could not find " + q(a.phrase) + " in " + secLabel(i) + ".");
    changed();
    return okr("Highlighted " + q(a.phrase) + " in " + secLabel(i));
  } });
  def({ name: "count_up_number", cat: "text", need: "editStory", description: "Make a number in a text section count up when the reader scrolls to it.", inputSchema: { type: "object", properties: { section: SEC, number: S("the number exactly as written, e.g. 1,200 or $38 or 72%") }, required: ["section", "number"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    var m = /^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/.exec(String(a.number).trim());
    if (!m) return fail("That is not a number.");
    var val = parseFloat(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] || "").length;
    var r = wrapPhrase(s, a.number, function (t) { var e = document.createElement("span"); e.className = "ias-count"; e.setAttribute("data-count", String(val)); if (m[1].trim()) e.setAttribute("data-prefix", m[1].trim()); if (m[3]) e.setAttribute("data-suffix", m[3]); if (dec) e.setAttribute("data-decimals", String(dec)); e.textContent = t; return e; });
    if (!r) return fail("Could not find " + q(a.number) + " in " + secLabel(i) + ".");
    changed();
    return okr(q(a.number) + " in " + secLabel(i) + " now counts up");
  } });
  var PRESETS = ["fade-up", "slide-in", "line-by-line", "word-by-word", "typewriter", "highlight-sweep", "slow-zoom", "parallax", "reveal-wipe", "pinned-image", "count-up", "progress-ring", "bar-grow", "color-shift", "chapter-card", "pull-quote", "none"];
  def({ name: "set_section_animation", cat: "text", need: "editStory", description: "Set how a section animates as the reader scrolls.", inputSchema: { type: "object", properties: { section: SEC, preset: S("animation", { enum: PRESETS }), intensity: S("strength", { enum: ["subtle", "normal", "dramatic"] }) }, required: ["section", "preset"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    s.anim = a.preset === "none" ? "none" : Object.assign({}, typeof s.anim === "object" ? s.anim : {}, { preset: a.preset }, a.intensity ? { intensity: a.intensity } : {});
    changed();
    return okr(secLabel(i) + " animation: " + a.preset + (a.intensity ? " (" + a.intensity + ")" : ""));
  } });
  def({ name: "set_motion_style", cat: "text", need: "editStory", description: "Set the motion style of the whole article.", inputSchema: { type: "object", properties: { style: S("motion style", { enum: ["calm", "newspaper", "longread", "magazine", "bold", "documentary", "cinematic", "datadesk", "explainer", "broadcast", "swiss", "playful", "none"] }), speed: S("animation speed", { enum: ["slower", "normal", "faster"] }), intensity: S("animation intensity", { enum: ["subtle", "normal", "strong"] }) }, required: ["style"] }, run: function (a) {
    if (!window.IAS_ANIMATE) return fail("Animations are not loaded.");
    IAS_ANIMATE.setMotionStyle(a.style);
    if ((a.speed || a.intensity) && IAS_ANIMATE.setMotionOptions) IAS_ANIMATE.setMotionOptions({ speed: a.speed || undefined, intensity: a.intensity || undefined });
    changed();
    return okr("Motion style: " + a.style);
  } });
  def({ name: "set_section_background", cat: "text", need: "editStory", description: "Change the background colour of a section.", inputSchema: { type: "object", properties: { section: SEC, color: S("colour name or #hex") }, required: ["section", "color"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i], c = toHex(a.color);
    if (!c) return fail("Unknown colour " + q(a.color) + ".");
    s.bgColor = c; changed();
    return okr(secLabel(i) + " background → " + c);
  } });

  /* ── structure ── */
  def({ name: "move_section", cat: "structure", need: "editStory", description: "Move a section to another place.", inputSchema: { type: "object", properties: { section: SEC, to: S("new position: a section number, 'start' or 'end'") }, required: ["section", "to"] }, run: function (a) {
    var list = secs(), i = needSec(a.section);
    if (list[i].iasTitleCard) return fail("The title card always stays at the top.");
    var t = String(a.to).toLowerCase().trim(), j;
    var lo = list[0] && list[0].iasTitleCard ? 1 : 0;
    if (/^(end|last|bottom)$/.test(t)) j = list.length - 1;
    else if (/^(start|top|first|beginning)$/.test(t)) j = lo;
    else { j = parseInt(t, 10) - 1; if (!(j >= 0)) return fail("Give a section number, 'start' or 'end'."); }
    j = Math.max(lo, Math.min(list.length - 1, j));
    var label = secLabel(i);
    var sec = list.splice(i, 1)[0];
    list.splice(j, 0, sec);
    changed();
    return okr("Moved " + label + " to position " + (j + 1) + (j === list.length - 1 ? " (the end)" : ""));
  } });
  def({ name: "delete_section", cat: "structure", need: "editStory", risky: true, description: "Delete a section.", inputSchema: { type: "object", properties: { section: SEC }, required: ["section"] },
    confirm: function (a) { var i = secIndex(a.section); return i >= 0 ? "Delete " + secLabel(i) + "?" : null; },
    run: function (a) {
      var i = needSec(a.section), label = secLabel(i);
      secs().splice(i, 1); changed();
      return okr("Deleted " + label);
    } });
  def({ name: "add_quote", cat: "structure", need: "editStory", description: "Add a pull-quote section.", inputSchema: { type: "object", properties: { quote: S("the quote, without quotation marks"), name: S("who said it"), role: S("their role, e.g. Ferry captain"), after: AFTER }, required: ["quote"] }, run: async function (a) {
    await api().addQuote({ quote: String(a.quote).replace(/^["“”']+|["“”']+$/g, ""), attribution: a.name || "", role: a.role || "" });
    var pos = placeNew(a.after); aiMark(pos);
    return okr("Added a quote" + (a.name ? " from " + a.name : "") + " as section " + (pos + 1));
  } });
  def({ name: "edit_quote", cat: "structure", need: "editStory", description: "Change the words, name or role of a quote section.", inputSchema: { type: "object", properties: { section: SEC, quote: S("new quote"), name: S("who said it"), role: S("their role") }, required: ["section"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    if (s.layout !== "quote") return fail(secLabel(i) + " is not a quote.");
    s.data = Object.assign({}, s.data);
    if (a.quote != null) s.data.quote = a.quote; if (a.name != null) s.data.attribution = a.name; if (a.role != null) s.data.role = a.role;
    changed(); aiMark(i); return okr("Edited the quote in " + secLabel(i));
  } });
  def({ name: "add_stats", cat: "structure", need: "editStory", description: "Add a 'by the numbers' section with up to 3 count-up numbers.", inputSchema: { type: "object", properties: { title: S("heading, e.g. By the numbers"), items: { type: "array", description: "the numbers", items: { type: "object", properties: { value: N_("plain number, e.g. 1200"), label: S("what it counts"), prefix: S("e.g. $"), suffix: S("e.g. % or  km") }, required: ["value", "label"] } }, after: AFTER }, required: ["items"] }, run: async function (a) {
    var items = (a.items || []).slice(0, 3).map(function (x) { return { value: Number(String(x.value).replace(/,/g, "")), label: x.label || "", prefix: x.prefix || "", suffix: x.suffix || "" }; }).filter(function (x) { return isFinite(x.value); });
    if (!items.length) return fail("No numbers given.");
    await api().addStats({ title: a.title || "By the numbers", items: items });
    var pos = placeNew(a.after); aiMark(pos);
    return okr("Added " + items.length + " number" + (items.length > 1 ? "s" : "") + " as section " + (pos + 1));
  } });
  def({ name: "add_chapter", cat: "structure", need: "editStory", description: "Add a chapter title card.", inputSchema: { type: "object", properties: { title: S("chapter title"), subtitle: S("optional line under it"), number: I("chapter number"), after: AFTER }, required: ["title"] }, run: async function (a) {
    await api().addChapter({ title: a.title, subtitle: a.subtitle || "", number: a.number != null ? a.number : undefined });
    var pos = placeNew(a.after); aiMark(pos);
    return okr("Added chapter " + q(a.title) + " as section " + (pos + 1));
  } });
  def({ name: "add_timeline", cat: "structure", need: "editStory", description: "Add a timeline section of dated events.", inputSchema: { type: "object", properties: { title: S("heading (default Timeline)"), events: { type: "array", items: { type: "object", properties: { when: S("date or year"), text: S("what happened") }, required: ["text"] } }, after: AFTER }, required: ["events"] }, run: async function (a) {
    var ev = (a.events || []).filter(function (e) { return e && e.text; });
    if (!ev.length) return fail("No events given.");
    var html = '<ul class="ias-draft-timeline">' + ev.map(function (e) { return "<li>" + (e.when ? "<strong>" + esc(e.when) + "</strong> — " : "") + esc(e.text) + "</li>"; }).join("") + "</ul>";
    await api().addSection("text", { title: a.title || "Timeline", html: html, anim: { preset: "fade-up", stagger: 120 } });
    var pos = placeNew(a.after); aiMark(pos);
    return okr("Added a timeline with " + ev.length + " events as section " + (pos + 1));
  } });

  /* ── pictures ── */
  def({ name: "edit_hotspot_marker", cat: "pictures", need: "editStory", description: "Change the note of a marker on a hotspot image section.", inputSchema: { type: "object", properties: { section: SEC, marker: I("marker number (1 = first)"), text: S("new note text") }, required: ["section", "marker", "text"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    if (s.type !== "hotspot") return fail(secLabel(i) + " is not a hotspot image.");
    var h = hotspots()[s.hotspotIndex], m = h && h.markers[a.marker - 1];
    if (!m) return fail("No marker " + a.marker + " (there are " + (h ? h.markers.length : 0) + ").");
    m.text = a.text;
    try { updateHotspotsList(); } catch (e) {} // eslint-disable-line no-undef
    changed(); aiMark(i); return okr("Marker " + a.marker + " of " + secLabel(i) + " now says " + q(a.text));
  } });
  def({ name: "edit_gallery_caption", cat: "pictures", need: "editStory", description: "Change a caption in a gallery section.", inputSchema: { type: "object", properties: { section: SEC, item: I("picture number in the gallery"), caption: S("new caption") }, required: ["section", "item", "caption"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    if (s.layout !== "gallery-strip") return fail(secLabel(i) + " is not a gallery.");
    var it = s.data && s.data.items && s.data.items[a.item - 1];
    if (!it) return fail("No picture " + a.item + " in that gallery.");
    it.caption = a.caption; changed(); aiMark(i);
    return okr("Gallery picture " + a.item + " caption → " + q(a.caption));
  } });
  def({ name: "edit_before_after", cat: "pictures", need: "editStory", description: "Change the labels or caption of a before/after slider section.", inputSchema: { type: "object", properties: { section: SEC, before_label: S("label of the left picture"), after_label: S("label of the right picture"), caption: S("caption") }, required: ["section"] }, run: function (a) {
    var i = needSec(a.section), s = secs()[i];
    if (s.layout !== "before-after") return fail(secLabel(i) + " is not a before/after slider.");
    var d = s.data = Object.assign({}, s.data);
    if (a.before_label != null) d.before = Object.assign({}, d.before, { label: a.before_label });
    if (a.after_label != null) d.after = Object.assign({}, d.after, { label: a.after_label });
    if (a.caption != null) d.caption = a.caption;
    changed(); aiMark(i); return okr("Edited the before/after labels in " + secLabel(i));
  } });

  /* ── look ── */
  function moodIds() { try { return IAS.cinema.moods.list().map(function (m) { return m.id; }); } catch (e) { return []; } }
  function fxIds() { try { return Object.keys(window.IAS_FX.EFFECTS); } catch (e) { return []; } }
  function ppComp() { var s = document.querySelector("a-scene"); return s && s.components && s.components["post-processing"]; }
  function fxList() { var pp = ppComp(); try { return pp && pp.getList ? pp.getList().map(function (e) { return Object.assign({}, e); }) : []; } catch (e) { return []; } }
  def({ name: "set_mood", cat: "look", need: "editScene", description: "Apply a story mood (lighting, sky, effects, caption style, camera pace together).", inputSchema: { type: "object", properties: { mood: S("mood id", { enum: moodIds }) }, required: ["mood"] }, run: function (a) { api().setMood(a.mood); changed(); return okr("Mood: " + a.mood); } });
  def({ name: "set_lighting", cat: "look", need: "editScene", description: "Set the scene lighting. golden = golden hour / sunset; night = moonlight; overcast = soft grey day.", inputSchema: { type: "object", properties: { preset: S("lighting", { enum: ["daylight", "golden", "overcast", "night", "studio", "gallery", "space"] }), brightness: N_("1 = normal, 0.5 = darker, 1.5 = brighter"), sun_from: S("direction the light comes from", { enum: ["front", "left", "right", "back"] }), sun_height: S("sun height", { enum: ["low", "medium", "high"] }) }, required: ["preset"] }, run: function (a) {
    var o = {};
    if (a.brightness) o.intensity = Math.max(0.1, Math.min(3, +a.brightness));
    if (a.sun_from) o.azimuth = SIDE[a.sun_from];
    if (a.sun_height) o.elevation = { low: 8, medium: 30, high: 65 }[a.sun_height];
    IAS.lighting.set(a.preset, o); changed();
    return okr("Lighting: " + a.preset + (a.brightness ? " ×" + a.brightness : "") + (a.sun_from ? ", light from the " + a.sun_from : ""));
  } });
  def({ name: "add_accent_light", cat: "look", need: "editScene", description: "Add a coloured spot or point light on a scene object.", inputSchema: { type: "object", properties: { target: S("object name"), color: S("colour name or #hex"), kind: S("spot or point", { enum: ["spot", "point"] }), brightness: N_("1 = normal") }, required: ["target"] }, run: function (a) {
    var T = findTarget(a.target), c = toHex(a.color || "#ffd9a0") || "#ffd9a0";
    var pos = [T.center[0] + T.radius * 0.6, T.center[1] + T.radius * 1.4 + 1, T.center[2] + T.radius * 0.9];
    IAS.lighting.add(a.kind || "spot", { color: c, intensity: (+a.brightness || 1) * 2, position: pos, target: T.center, distance: T.radius * 8 + 4, name: "Accent on " + T.label });
    changed(); return okr("Added a " + (a.kind || "spot") + " light (" + c + ") on " + T.label);
  } });
  def({ name: "add_effect", cat: "look", need: "editScene", description: "Add (or update) a post-processing effect.", inputSchema: { type: "object", properties: { effect: S("effect id", { enum: fxIds }), strength: N_("0-100 (default 70)") }, required: ["effect"] }, run: function (a) {
    var list = fxList(), mix = a.strength != null ? Math.max(0, Math.min(100, +a.strength)) / 100 : 0.7;
    var e = list.filter(function (x) { return x.type === a.effect; })[0];
    if (e) { e.on = true; e.mix = mix; } else list.push({ type: a.effect, on: true, params: {}, mix: mix });
    api().setEffects(list); changed();
    return okr((e ? "Updated" : "Added") + " effect " + a.effect + " at " + Math.round(mix * 100) + "%");
  } });
  def({ name: "remove_effect", cat: "look", need: "editScene", description: "Remove a post-processing effect (or 'all').", inputSchema: { type: "object", properties: { effect: S("effect id or all") }, required: ["effect"] }, run: function (a) {
    var list = fxList(), n = list.length;
    list = /^all$/i.test(a.effect) ? [] : list.filter(function (x) { return x.type !== a.effect; });
    if (list.length === n) return fail("Effect " + a.effect + " is not on. On now: " + (n ? fxList().map(function (x) { return x.type; }).join(", ") : "none"));
    api().setEffects(list); changed();
    return okr(/^all$/i.test(a.effect) ? "Removed all effects" : "Removed effect " + a.effect);
  } });
  def({ name: "set_sky_color", cat: "look", need: "editScene", description: "Change the sky / background colour of the 3D scene.", inputSchema: { type: "object", properties: { color: S("colour name or #hex") }, required: ["color"] }, run: function (a) {
    var c = toHex(a.color); if (!c) return fail("Unknown colour " + q(a.color) + ".");
    api().setSky(c); changed(); return okr("Sky colour → " + c);
  } });
  function kitList() { try { return IAS.brand.kits(); } catch (e) { return []; } }
  def({ name: "apply_brand_kit", cat: "look", need: "editStory", description: "Apply a brand kit (colours, fonts, caption style) to the article.", inputSchema: { type: "object", properties: { kit: S("kit name", { enum: function () { return kitList().map(function (k) { return k.name; }); } }) }, required: ["kit"] }, run: function (a) {
    var t = toks(a.kit), k = kitList().filter(function (x) { return x.id === a.kit || x.name.toLowerCase() === String(a.kit).toLowerCase(); })[0] || kitList().filter(function (x) { return toks(x.name).some(function (w) { return t.indexOf(w) >= 0; }); })[0];
    if (!k) return fail("No brand kit called " + q(a.kit) + ". Kits: " + kitList().map(function (x) { return x.name; }).join(", "));
    IAS.brand.applyKit(k.id, { history: false }); changed();
    return okr("Applied the " + k.name + " brand kit");
  } });
  def({ name: "edit_brand", cat: "look", need: "editStory", description: "Change colours or fonts of the active brand (starts from Editorial if none).", inputSchema: { type: "object", properties: { accent: S("accent colour"), primary: S("main colour"), background: S("page background colour"), text: S("text colour"), heading_font: S("font name, e.g. Playfair Display"), body_font: S("font name"), caption_style: S("caption look", { enum: ["card", "minimal", "banner"] }), byline: S("byline text") } }, run: function (a) {
    var b = IAS.brand.get() || (kitList()[0] ? JSON.parse(JSON.stringify(kitList()[0])) : {});
    var ch = [];
    [["accent", "accent"], ["primary", "primary"], ["background", "background"], ["text", "text"]].forEach(function (p) { if (a[p[0]]) { var c = toHex(a[p[0]]); if (c) { b[p[1]] = c; ch.push(p[0] + " " + c); } } });
    if (a.heading_font) { b.headingFont = a.heading_font; ch.push("headings " + a.heading_font); }
    if (a.body_font) { b.bodyFont = a.body_font; ch.push("body " + a.body_font); }
    if (a.caption_style) { b.captionStyle = a.caption_style; ch.push("captions " + a.caption_style); }
    if (a.byline != null) { b.byline = a.byline; ch.push("byline"); }
    if (!ch.length) return fail("Nothing to change.");
    IAS.brand.set(b, { history: false }); changed();
    return okr("Brand: " + ch.join(", "));
  } });

  /* ── camera ── */
  def({ name: "list_scene_objects", read: true, cat: "camera", description: "List the objects in the 3D scene (names, positions, sizes) to aim the camera at.", inputSchema: { type: "object", properties: {} }, run: function () { return okr("Listed scene objects", { objects: sceneObjectsText(40) }); } });
  def({ name: "list_camera_paths", read: true, cat: "camera", description: "List camera paths with length and captions.", inputSchema: { type: "object", properties: {} }, run: function () { return okr("Listed camera paths", { paths: pathsText() }); } });
  var SHOT_ITEM = { type: "object", properties: {
    type: S("camera move", { enum: SHOT_TYPES }),
    target: S("object name to look at / move to (from the scene objects), or 'scene'"),
    target2: S("second object (whip-pan, rack-focus, push-past foreground)"),
    speed: S("speed", { enum: ["very slow", "slow", "normal", "fast", "very fast"] }),
    height: S("camera height", { enum: ["ground", "low", "eye", "high", "very high"] }),
    distance: S("distance to the target", { enum: ["very close", "close", "medium", "far", "very far"] }),
    side: S("side the camera is on", { enum: ["front", "right", "back", "left"] }),
  }, required: ["target"] };
  var SHOT_HELP = " Moves: fly-over = glide high across an area; fly-to = travel to an object and end framed on it ('end close on X'); hold = stay on an object; orbit = circle around; reveal-orbit = low sweep up to a hero view; dolly-in / push in = move closer; dolly-out = pull back; crane-up/down = rise/descend while looking at it; top-down-hero = start high above, descend; push-past = glide past target2 to target; fly-through = weave past it; whip-pan = fast turn from target to target2; rack-focus = focus shift.";
  def({ name: "create_camera_path", cat: "camera", need: "editScene", description: "Create a camera path from one or more camera moves played in order. Words: slow/fast = speed, high/low = height, close/far = distance, 'end on X' = last move fly-to X." + SHOT_HELP, inputSchema: { type: "object", properties: { name: S("path name"), shots: { type: "array", description: "the moves in order", items: SHOT_ITEM }, section: I("only when the user names an existing 3D section to change: its number (omit = add a new 3D section at the end)") }, required: ["shots"] }, run: function (a) {
    var shots = (a.shots || []).filter(Boolean);
    if (!shots.length) return fail("Give at least one camera move.");
    var r = recorder(); if (!r) return fail("The camera recorder is not ready.");
    var nm = String(a.name || "Camera: " + clip(shots[shots.length - 1].target || "scene", 30));
    var taken = function (x) { return r.allRecordings.some(function (rec) { return rec.name === x; }); }, base = nm, k = 2;
    while (taken(nm)) nm = base + " " + k++;
    var rec = null;
    shots.forEach(function (sh) { var more = buildShot(sh, rec, nm); rec = rec ? IAS.cinema.shots.concat(rec, more, 24) : more; });
    rec.name = nm;
    rec.assistant = { shots: shots };
    r.allRecordings.push(rec);
    var idx = r.allRecordings.length - 1, n = frames(idx), where;
    if (a.section != null) {
      var si = needSec(a.section), s = secs()[si];
      if (s.type !== "3d") return fail(secLabel(si) + " is not a 3D section.");
      var old = +s.recordingIndex, oldN = frames(old);
      var sl = getSlides(old);
      if (sl.length) { var f = n / Math.max(1, oldN); setSlides(idx, sl.map(function (x) { return Object.assign({}, x, { frameNumber: Math.max(1, Math.round(x.frameNumber * f)), durationFrames: Math.max(10, Math.round(x.durationFrames * f)) }); })); }
      s.recordingIndex = idx;
      where = "now used by " + secLabel(si) + (sl.length ? " (its " + sl.length + " captions re-timed)" : "");
    } else {
      api().addSection("3d", { title: nm, path: idx, height: Math.max(250, Math.round((n / 360) * 400)) });
      where = "added as 3D " + secLabel(secs().length - 1);
    }
    pathsChanged(idx);
    return okr("Made camera path " + q(nm) + ": " + shots.map(describeShot).join(", then ") + " — " + n + " frames (" + secsOf(n) + " s of recording), " + where);
  } });
  def({ name: "append_shot", cat: "camera", need: "editScene", description: "Add a camera move to the end of an existing path." + SHOT_HELP, inputSchema: { type: "object", properties: Object.assign({ path: PATH }, SHOT_ITEM.properties, { shots: { type: "array", description: "or several moves in order", items: SHOT_ITEM } }) }, run: function (a) {
    var idx = pathIndex(a.path, true), rec = recs()[idx], n0 = frames(idx);
    var list = a.shots && a.shots.length ? a.shots : [a];
    list.forEach(function (sh) {
      if (!sh.target) throw new Error("Each move needs a target.");
      IAS.cinema.shots.concat(rec, buildShot(sh, rec, rec.name), 24);
    });
    pathsChanged(idx);
    return okr("Added " + list.map(describeShot).join(", then ") + " to path " + q(rec.name) + " (" + n0 + " → " + frames(idx) + " frames)");
  } });
  def({ name: "set_path_speed", cat: "camera", need: "editScene", description: "Make a camera path slower or faster (captions are re-timed to match).", inputSchema: { type: "object", properties: { path: PATH, speed: S("change", { enum: ["much slower", "slower", "faster", "much faster"] }), seconds: N_("or: the exact length in seconds of recording") } }, run: function (a) {
    var idx = pathIndex(a.path, true), rec = recs()[idx], n0 = frames(idx);
    var f = a.seconds > 0 ? (a.seconds * 30) / n0 : { "much slower": 2, slower: 1.4, faster: 0.7, "much faster": 0.5 }[a.speed];
    if (!f) return fail("Say slower, faster, or a length in seconds.");
    var n = Math.max(20, Math.min(4000, Math.round(n0 * f)));
    resample(rec, n);
    var c = retimeSlides(idx, n / n0, n);
    pathsChanged(idx);
    return okr("Path " + q(rec.name) + " is now " + (n > n0 ? "slower" : "faster") + ": " + n0 + " → " + n + " frames" + (c ? " (" + c + " captions re-timed)" : ""));
  } });
  def({ name: "adjust_camera", cat: "camera", need: "editScene", description: "Move the whole camera path higher/lower and/or closer/farther, keeping what it looks at.", inputSchema: { type: "object", properties: { path: PATH, height: S("height change", { enum: ["much lower", "lower", "same", "higher", "much higher"] }), distance: S("distance change", { enum: ["much closer", "closer", "same", "farther", "much farther"] }) } }, run: function (a) {
    var idx = pathIndex(a.path, true), rec = recs()[idx], st = rec.step_1;
    var U = unionOf((IAS.cinema.shots.targets() || []).map(function (t) { return t.el; })) || { center: [0, 0, 0], radius: 10 };
    var dy = { "much lower": -0.25, lower: -0.12, higher: 0.12, "much higher": 0.25 }[a.height] || 0;
    var ds = { "much closer": 0.55, closer: 0.75, farther: 1.35, "much farther": 1.8 }[a.distance] || 1;
    if (!dy && ds === 1) return fail("Say higher/lower or closer/farther.");
    var span = Math.max(2, U.radius);
    st.position = st.position.map(function (p, i) {
      var fw = fwdOf(st.rotation[i]);
      var D = Math.max(1, len3([U.center[0] - p[0], U.center[1] - p[1], U.center[2] - p[2]]) * 0.6);
      var L = add3(p, mul3(fw, D));
      var np = add3(L, mul3([p[0] - L[0], p[1] - L[1], p[2] - L[2]], ds));
      np[1] += dy * span;
      st.rotation[i] = lookRot(np, L);
      return np.map(function (v) { return +v.toFixed(3); });
    });
    pathsChanged(idx);
    return okr("Camera of " + q(rec.name) + " moved" + (dy ? " " + a.height : "") + (ds !== 1 ? " " + a.distance : ""));
  } });
  def({ name: "add_caption", cat: "camera", need: "editStory", description: "Add a text caption to a camera path at a moment: start, middle, end, a frame number, or the name of an object ('when we reach the hut').", inputSchema: { type: "object", properties: { path: PATH, text: S("caption text, max 25 words; 'Heading: text' makes a heading"), at: S("start | middle | end | frame number | object name"), seconds: N_("how long it stays, in seconds of recording (default 3)") }, required: ["text"] }, run: function (a) {
    var idx = pathIndex(a.path, true), n = frames(idx), at = String(a.at == null ? "middle" : a.at).trim(), f;
    if (/^\d+$/.test(at)) f = +at;
    else if (/^(start|beginning|begin)$/i.test(at)) f = 5;
    else if (/^(middle|centre|center|halfway)$/i.test(at)) f = Math.round(n / 2);
    else if (/^(end|finish|last)$/i.test(at)) f = n - 90;
    else { var T = findTarget(at.replace(/^(at|when we reach|near|on)\s+/i, "")); f = cameraFrameOf(idx, T) - 30; }
    var dur = Math.max(30, Math.round((+a.seconds || 3) * 30));
    f = Math.max(1, Math.min(n - dur, Math.round(f)));
    var sl = getSlides(idx);
    var clash = sl.filter(function (x) { return f < x.frameNumber + x.durationFrames && x.frameNumber < f + dur; });
    sl.push({ text: captionHtml(a.text), frameNumber: f, durationFrames: dur });
    setSlides(idx, sl);
    changed(); aiMark(secsOfPath(idx));
    return okr("Added a caption to " + q(recs()[idx].name) + " at frame " + f + " for " + dur + " frames" + (clash.length ? " (it overlaps " + clash.length + " other caption" + (clash.length > 1 ? "s" : "") + ")" : ""));
  } });
  def({ name: "edit_caption", cat: "camera", need: "editStory", description: "Change the words of one caption of a camera path.", inputSchema: { type: "object", properties: { path: PATH, caption: I("caption number (1 = first, -1 = last)"), text: S("new caption text; 'Heading: text' makes a heading") }, required: ["caption", "text"] }, run: function (a) {
    var idx = pathIndex(a.path, true), sl = getSlides(idx), k = +a.caption === -1 ? sl.length - 1 : a.caption - 1;
    if (!sl[k]) return fail("Path " + q(recs()[idx].name) + " has " + sl.length + " captions.");
    sl[k].text = captionHtml(a.text); setSlides(idx, sl); changed(); aiMark(secsOfPath(idx));
    return okr("Caption " + (k + 1) + " of " + q(recs()[idx].name) + " → " + q(a.text));
  } });
  def({ name: "remove_caption", cat: "camera", need: "editStory", risky: true, description: "Remove one caption from a camera path.", inputSchema: { type: "object", properties: { path: PATH, caption: I("caption number") }, required: ["caption"] },
    confirm: function (a) { try { var idx = pathIndex(a.path, true), sl = getSlides(idx), k = +a.caption === -1 ? sl.length - 1 : a.caption - 1; return sl[k] ? "Remove caption " + (k + 1) + " " + q(plain(sl[k].text)) + "?" : null; } catch (e) { return null; } },
    run: function (a) {
      var idx = pathIndex(a.path, true), sl = getSlides(idx), k = +a.caption === -1 ? sl.length - 1 : a.caption - 1;
      if (!sl[k]) return fail("No caption " + a.caption + ".");
      sl.splice(k, 1); setSlides(idx, sl); changed();
      return okr("Removed caption " + (k + 1) + " from " + q(recs()[idx].name));
    } });
  def({ name: "set_caption_timing", cat: "camera", need: "editStory", description: "Change when a caption appears (frame) and how long it stays.", inputSchema: { type: "object", properties: { path: PATH, caption: I("caption number"), start_frame: I("first frame"), seconds: N_("how long it stays, in seconds of recording") }, required: ["caption"] }, run: function (a) {
    var idx = pathIndex(a.path, true), sl = getSlides(idx), k = +a.caption === -1 ? sl.length - 1 : a.caption - 1, n = frames(idx);
    if (!sl[k]) return fail("No caption " + a.caption + ".");
    if (a.start_frame != null) sl[k].frameNumber = Math.max(1, Math.min(n - 10, Math.round(a.start_frame)));
    if (a.seconds > 0) sl[k].durationFrames = Math.max(10, Math.min(n - sl[k].frameNumber, Math.round(a.seconds * 30)));
    setSlides(idx, sl); changed();
    return okr("Caption " + (k + 1) + ": frames " + sl[k].frameNumber + "–" + (sl[k].frameNumber + sl[k].durationFrames));
  } });
  def({ name: "set_caption_dock", cat: "camera", need: "editStory", description: "Put the 3D captions on the left, right, bottom or centre (all captions, or one caption of a path).", inputSchema: { type: "object", properties: { position: S("where", { enum: ["left", "right", "bottom", "center"] }), path: PATH, caption: I("only this caption number (omit = all captions in the article)") }, required: ["position"] }, run: function (a) {
    if (a.caption != null) {
      var idx = pathIndex(a.path, true), sl = getSlides(idx), k = a.caption - 1;
      if (!sl[k]) return fail("No caption " + a.caption + ".");
      sl[k].dock = a.position; setSlides(idx, sl); changed();
      return okr("Caption " + a.caption + " of " + q(recs()[idx].name) + " sits " + (a.position === "center" ? "in the centre" : "on the " + a.position));
    }
    api().setSlideStyle({ position: a.position });
    var n = 0;
    recs().forEach(function (r, i) { var sl2 = getSlides(i); var hit = sl2.filter(function (x) { return x.dock; }); if (hit.length) { sl2.forEach(function (x) { delete x.dock; }); setSlides(i, sl2); n += hit.length; } });
    changed();
    return okr("Captions now sit " + (a.position === "center" ? "in the centre" : "on the " + a.position) + (n ? " (" + n + " per-caption positions cleared)" : "") + "; phones always show them at the bottom");
  } });
  def({ name: "set_caption_style", cat: "camera", need: "editStory", description: "Change the look of the 3D caption cards.", inputSchema: { type: "object", properties: { background: S("card colour"), opacity: N_("0-100"), width: N_("30-100 (% of the screen)"), text_color: S("text colour") } }, run: function (a) {
    var o = {}, ch = [];
    if (a.background) { var c = toHex(a.background); if (c) { o.background = c; ch.push("background " + c); } }
    if (a.opacity != null) { o.opacity = Math.max(0, Math.min(100, +a.opacity)); ch.push("opacity " + o.opacity + "%"); }
    if (a.width != null) { o.width = +a.width; ch.push("width " + a.width + "%"); }
    if (a.text_color) { var t = toHex(a.text_color); if (t) { o.textColor = t; ch.push("text " + t); } }
    if (!ch.length) return fail("Nothing to change.");
    api().setSlideStyle(o); changed();
    return okr("Caption style: " + ch.join(", "));
  } });
  def({ name: "show_camera_frame", cat: "camera", description: "Show a camera path in the stage at a frame (or play it).", inputSchema: { type: "object", properties: { path: PATH, frame: I("frame number (omit = start)"), play: B_("play it") } }, run: function (a) {
    var idx = pathIndex(a.path, true);
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("camera"); } catch (e) {}
    showPath(idx, a.frame || 0);
    try { if (a.play && IAS.timeline) IAS.timeline.play(); } catch (e) {}
    return okr((a.play ? "Playing " : "Showing ") + q(recs()[idx].name) + (a.frame ? " at frame " + a.frame : ""));
  } });

  /* ── checks ── */
  def({ name: "run_layout_check", cat: "checks", description: "Check captions, contrast and layout on phone/tablet/desktop; optionally apply the safe fixes.", inputSchema: { type: "object", properties: { fix_safe: B_("apply the fixes that do not change words") } }, need: null, run: async function (a) {
    if (!IAS.layoutCheck) return fail("The layout check is not loaded.");
    var issues = (await IAS.layoutCheck.run()) || [];
    var n = { error: 0, warning: 0, info: 0 };
    issues.forEach(function (x) { n[x.severity] = (n[x.severity] || 0) + 1; });
    var fixed = 0;
    if (a.fix_safe && issues.some(function (x) { return x.fix && x.fix.safe; })) {
      if (IAS.auth && !IAS.auth.can("editStory")) return fail("Your role can't change the article.");
      var r = await IAS.layoutCheck.fixAllSafe(); fixed = typeof r === "number" ? r : (r && r.length) || issues.filter(function (x) { return x.fix && x.fix.safe; }).length;
    }
    var top = issues.filter(function (x) { return x.severity !== "info"; }).slice(0, 4).map(function (x) { return x.title + (x.where && x.where.label ? " (" + x.where.label + ")" : ""); });
    return okr("Layout check: " + n.error + " errors, " + n.warning + " warnings" + (fixed ? ", " + fixed + " safe fixes applied" : ""), { issues: top });
  } });
  def({ name: "run_pacing_check", cat: "checks", description: "Check whether readers have time to read each 3D caption; optionally lengthen captions that are too fast.", inputSchema: { type: "object", properties: { fix: B_("lengthen captions that are too fast") } }, run: async function (a) {
    if (!IAS.pacing) { try { await IAS.lazy("pacing"); } catch (e) {} }
    if (!IAS.pacing) return fail("The pacing check is not loaded.");
    var out = [], fixed = 0, keep = scroller() && scroller().currentRecordingIndex;
    for (var i = 0; i < recs().length; i++) {
      if (!getSlides(i).length) continue;
      showPath(i, null);
      await sleep(30);
      var cur = IAS.pacing.current();
      if (!cur) continue;
      var bad = cur.list.filter(function (p) { return p.status === "fast" || p.status === "tight" || p.status === "too-fast"; });
      if (a.fix) bad.forEach(function (p) { if (IAS.pacing.fix(p.index)) fixed++; });
      var st = {}; cur.list.forEach(function (p) { st[p.status] = (st[p.status] || 0) + 1; });
      out.push(recs()[i].name + ": " + Object.keys(st).map(function (k) { return st[k] + " " + k; }).join(", "));
    }
    if (keep >= 0) showPath(keep, null);
    var est = ""; try { est = IAS.pacing.estimateText(); } catch (e) {}
    return okr("Pacing: " + (out.join("; ") || "no captions") + (fixed ? ". Lengthened " + fixed + " captions" : "") + (est ? ". " + est : ""), { model: "250 words/min, at least 2.5 s per caption; ok = comfortable, tight = barely, fast = too fast to read" });
  } });

  /* ── output ── */
  def({ name: "preview", cat: "output", description: "Show the article in the Reader preview on a device.", inputSchema: { type: "object", properties: { device: S("device", { enum: ["phone", "tablet", "laptop", "desktop"] }), landscape: B_("rotate phone/tablet") }, required: ["device"] }, run: function (a) {
    if (!IAS.preview) return fail("The preview is not available.");
    if (!IAS.preview.isOpen()) IAS.preview.open();
    IAS.preview.setDevice(a.device);
    if (a.landscape != null && IAS.preview.setLandscape) IAS.preview.setLandscape(!!a.landscape);
    return okr("Reader preview on " + a.device + (a.landscape ? " (landscape)" : ""));
  } });
  def({ name: "play_timeline", cat: "output", description: "Play, pause or jump the camera timeline.", inputSchema: { type: "object", properties: { action: S("what", { enum: ["play", "pause", "seek"] }), frame: I("frame for seek") }, required: ["action"] }, run: function (a) {
    if (!IAS.timeline) return fail("The timeline is not available.");
    if (a.action === "play") IAS.timeline.play(); else if (a.action === "pause") IAS.timeline.pause(); else IAS.timeline.seek(+a.frame || 0);
    return okr("Timeline: " + a.action + (a.action === "seek" ? " to frame " + (a.frame || 0) : ""));
  } });
  def({ name: "save_project", cat: "output", need: "editScene", description: "Save the project.", inputSchema: { type: "object", properties: {} }, run: async function () { if (!IAS.project) return fail("Saving is not available."); await IAS.project.save(); return okr("Save started (see the top bar for the result)"); } });
  def({ name: "rename_project", cat: "output", need: "editScene", description: "Rename the project.", inputSchema: { type: "object", properties: { name: S("new project name") }, required: ["name"] }, run: function (a) { if (!IAS.project || !IAS.project.setName) return fail("Renaming is not available."); IAS.project.setName(a.name); return okr("Project renamed to " + q(a.name)); } });
  def({ name: "open_template_gallery", cat: "output", description: "Open the template gallery, optionally filtered by a category.", inputSchema: { type: "object", properties: { category: S("category, e.g. Culture, Data, Place") } }, run: async function (a) {
    if (!IAS.onboarding || !IAS.onboarding.showStart) return fail("The gallery is not available.");
    IAS.onboarding.showStart({ fromMenu: true });
    if (a.category) { await sleep(150); var b = Array.prototype.filter.call(document.querySelectorAll(".ias-tpl-filter"), function (x) { return x.dataset.cat.toLowerCase().indexOf(String(a.category).toLowerCase()) >= 0; })[0]; if (b) b.click(); }
    return okr("Opened the template gallery" + (a.category ? " (" + a.category + ")" : ""));
  } });
  def({ name: "apply_template", cat: "output", need: "createProject", risky: true, final: true, description: "Start over from a template (replaces the whole article).", inputSchema: { type: "object", properties: { id: S("template id", { enum: function () { try { return IAS.templates.list().map(function (d) { return d.id; }); } catch (e) { return []; } } }) }, required: ["id"] },
    confirm: function (a) { var d = IAS.templates && IAS.templates.get(a.id); return d ? "Replace the whole article with the “" + d.title + "” template? (Undo brings it back.)" : null; },
    run: async function (a) { var ok = await IAS.templates.apply(a.id, { force: true }); _api = null; return ok ? okr("Applied the template " + a.id) : fail("The template did not finish."); } });
  def({ name: "open_publish", cat: "output", need: "publish", risky: true, description: "Open the Publish dialog (download HTML/ZIP, share link, embed). Nothing is published until the user clicks there.", inputSchema: { type: "object", properties: { what: S("what the user wants", { enum: ["download", "publish", "embed"] }) } },
    confirm: function () { return "Open the Publish dialog? (Nothing is published until you click there.)"; },
    run: async function () { try { await IAS.lazy("publish"); } catch (e) {} if (!IAS.publish || !IAS.publish.open) return fail("Publishing is not available."); IAS.publish.open(); return okr("Opened the Publish dialog"); } });
  def({ name: "draft_from_text", cat: "output", need: "editStory", description: "Open the 'Draft article from text' dialog with the user's text filled in.", inputSchema: { type: "object", properties: { text: S("the user's notes or story text") } }, run: function (a) { if (!IAS.draft) return fail("Drafting is not available."); IAS.draft.open(a.text || ""); return okr("Opened the draft dialog" + (a.text ? " with your text" : "")); } });
  def({ name: "generate_voiceover", cat: "output", need: "voice", final: true, description: "Generate a narration voice-over for a 3D section from its captions (studio server with Kokoro needed). Not played aloud.", inputSchema: { type: "object", properties: { section: SEC, voice: S("voice id, e.g. af_heart, am_adam, bf_emma") }, required: ["section"] }, run: async function (a, ctx) {
    var i = needSec(a.section), s = secs()[i];
    if (s.type !== "3d") return fail(secLabel(i) + " is not a 3D section.");
    var text = getSlides(s.recordingIndex).map(function (x) { return plain(x.text); }).filter(Boolean).join(" ");
    if (!text) return fail("That section has no captions to read.");
    var probe = await fetch("/api/voices", { method: "GET" }).catch(function () { return null; });
    if (!probe || !probe.ok) return fail("Voice-overs need the studio running on your office computer; it is not running here.");
    ctx.status("Generating the voice-over (Kokoro)…", null);
    var r = await fetch("/api/generate-audio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text, voice: a.voice || "af_heart", dtype: "q8", device: "cpu" }) });
    var j = await r.json();
    if (!j || !j.success) return fail("Speech generation failed: " + ((j && j.error) || r.status));
    s.narration = { audioUrl: j.audioUrl, title: s.name || "Narration", text: text, voice: j.voice };
    changed();
    return okr("Generated a voice-over for " + secLabel(i) + " (" + words(text) + " words, voice " + j.voice + "). It plays in the published article; it was not played now.");
  } });
  /* ── research (opt-in web lookups, ias-web.js): read-only, every query shown to the user first ── */
  function webRes(r, label) {
    if (!r || !r.ok) {
      var why = (r && r.error) || "The lookup failed.";
      if (r && r.off) why += " (Tell the user: web lookups are off — they can turn them on with the 🌐 button in this panel.)";
      return fail(why);
    }
    (/^Searched|^Asked|^Listed/.test(label) ? (r.sources || []).slice(0, 1) : r.sources || []).forEach(function (s) { if (s && s.url && !state.turnSources.some(function (x) { return x.url === s.url; })) state.turnSources.push({ url: s.url, title: s.title }); });
    return okr(label, { result: r.text, cite: "Answer only from this result, quote the exact words or number, and give the source URL." });
  }
  function webCtx(ctx) { return { ask: ctx && ctx.choose, privateText: state.lastText || "" }; }
  var LANG = S("Wikipedia language code (default en)");
  def({ name: "search_wikipedia", read: true, show: true, cat: "research", description: "Search Wikipedia. Returns the top 3 articles with the start of the first one and their URLs.", inputSchema: { type: "object", properties: { query: S("a short search, e.g. Columbia, Missouri"), lang: LANG }, required: ["query"] }, run: async function (a, ctx) {
    var r = await IAS.web.wikiSearch(a.query, Object.assign(webCtx(ctx), { lang: a.lang }));
    return webRes(r, "Searched Wikipedia for " + q(a.query));
  } });
  def({ name: "get_wikipedia_article", read: true, show: true, cat: "research", description: "Read a Wikipedia article: its start and section list, one section, or the passages about a word (find).", inputSchema: { type: "object", properties: { title: S("exact article title, e.g. University of Missouri"), section: S("a section name, e.g. History (optional)"), find: S("words to look for, e.g. population or founded (optional)"), lang: LANG }, required: ["title"] }, run: async function (a, ctx) {
    var r = await IAS.web.wikiArticle(a.title, Object.assign(webCtx(ctx), { section: a.section, find: a.find, lang: a.lang }));
    return webRes(r, "Read the Wikipedia article " + q(a.title));
  } });
  def({ name: "search_wikidata", read: true, show: true, cat: "research", description: "Search Wikidata items (returns ids like Q123).", inputSchema: { type: "object", properties: { query: S("name of a place, person, organisation") }, required: ["query"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.wikidataSearch(a.query, webCtx(ctx)), "Searched Wikidata for " + q(a.query));
  } });
  def({ name: "get_wikidata_facts", read: true, show: true, cat: "research", description: "Key facts of a Wikidata item: population (with date), coordinates, inception/founded, official website.", inputSchema: { type: "object", properties: { id: S("Wikidata id like Q123, or a name") }, required: ["id"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.wikidataFacts(a.id, webCtx(ctx)), "Read Wikidata facts of " + q(a.id));
  } });
  def({ name: "web_search", read: true, show: true, cat: "research", web: "search", description: "Search the web with the newsroom's search provider (top 3 results with snippets). Read a page before quoting it.", inputSchema: { type: "object", properties: { query: S("a short search") }, required: ["query"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.search(a.query, webCtx(ctx)), "Searched the web for " + q(a.query));
  } });
  def({ name: "read_web_page", read: true, show: true, cat: "research", description: "Read the text of a web page (after the user approves the address). Optionally only the passages about some words.", inputSchema: { type: "object", properties: { url: S("the full https:// address"), find: S("words to look for (optional)") }, required: ["url"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.readPage(a.url, Object.assign(webCtx(ctx), { find: a.find })), "Read " + clip(a.url, 60));
  } });
  def({ name: "duckduckgo_answer", read: true, show: true, cat: "research", description: "DuckDuckGo Instant Answer: a short abstract or definition of a well-known topic (NOT a full web search, often empty for specific questions).", inputSchema: { type: "object", properties: { query: S("a topic or term, e.g. Tashkent") }, required: ["query"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.duckduckgo(a.query, webCtx(ctx)), "Asked DuckDuckGo about " + q(a.query));
  } });
  def({ name: "wayback_snapshots", read: true, show: true, cat: "research", description: "List Internet Archive (Wayback Machine) snapshots of a web page, optionally between two dates.", inputSchema: { type: "object", properties: { url: S("the page address, e.g. https://www.como.gov/"), from: S("start date or year, e.g. 2023 (optional)"), to: S("end date or year (optional)") }, required: ["url"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.waybackSnapshots(a.url, Object.assign(webCtx(ctx), { from: a.from, to: a.to })), "Listed archived copies of " + clip(a.url, 50));
  } });
  def({ name: "wayback_read", read: true, show: true, cat: "research", description: "Read what a web page said on a past date (the closest Internet Archive snapshot). For 'what did this page say in 2023?'.", inputSchema: { type: "object", properties: { url: S("the page address"), date: S("date or year, e.g. 2023 or 2023-05-01"), find: S("words to look for (optional)") }, required: ["url", "date"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.waybackRead(a.url, a.date, Object.assign(webCtx(ctx), { find: a.find })), "Read the archived " + clip(a.url, 40) + " (" + a.date + ")");
  } });
  def({ name: "compare_snapshots", read: true, show: true, cat: "research", description: "What changed on a web page between two dates (Internet Archive snapshots): paragraphs removed and added.", inputSchema: { type: "object", properties: { url: S("the page address"), date_a: S("earlier date or year"), date_b: S("later date or year (omit = latest)") }, required: ["url", "date_a"] }, run: async function (a, ctx) {
    return webRes(await IAS.web.compareSnapshots(a.url, a.date_a, a.date_b, webCtx(ctx)), "Compared archived copies of " + clip(a.url, 40));
  } });
  /* public data (ias-pubdata.js): Census, NWS, USGS, OpenFEMA — numbers with dataset + year */
  function D() { if (!IAS.web || !IAS.web.data) throw new Error("Public data sources are not loaded."); return IAS.web.data; }
  def({ name: "census_place_facts", read: true, show: true, cat: "research", description: "U.S. Census facts for a city/town or county: population (latest estimate), median household income, poverty rate, bachelor's+, median home value, median rent, owner-occupied rate, each with year and table.", inputSchema: { type: "object", properties: { place: S("e.g. Columbia, Missouri or Boone County, Missouri") }, required: ["place"] }, run: async function (a, ctx) { return webRes(await D().censusPlace(a.place, null, webCtx(ctx)), "Census facts for " + q(a.place)); } });
  def({ name: "census_compare", read: true, show: true, cat: "research", description: "Compare Census facts of two places side by side.", inputSchema: { type: "object", properties: { place_a: S("first place, e.g. Columbia, Missouri"), place_b: S("second place, e.g. Jefferson City, Missouri") }, required: ["place_a", "place_b"] }, run: async function (a, ctx) { return webRes(await D().censusCompare(a.place_a, a.place_b, webCtx(ctx)), "Compared " + q(a.place_a) + " and " + q(a.place_b)); } });
  def({ name: "census_trend", read: true, show: true, cat: "research", description: "A Census figure over the years for one place (population 2020-latest, or income/poverty/rent… from ACS).", inputSchema: { type: "object", properties: { place: S("e.g. Columbia, Missouri"), metric: S("population, income, poverty, bachelors, home value, rent or owner"), years: I("how many years (ACS, default 5)") }, required: ["place"] }, run: async function (a, ctx) { return webRes(await D().censusTrend(a.place, a.metric || "population", a.years, webCtx(ctx)), "Census trend for " + q(a.place)); } });
  def({ name: "nws_forecast", read: true, show: true, cat: "research", description: "National Weather Service forecast (next 2 days) for a U.S. place or lat,lon.", inputSchema: { type: "object", properties: { place: S("e.g. Columbia, Missouri or 38.95,-92.33") }, required: ["place"] }, run: async function (a, ctx) { return webRes(await D().nwsForecast(a.place, webCtx(ctx)), "Weather forecast for " + q(a.place)); } });
  def({ name: "nws_alerts", read: true, show: true, cat: "research", description: "Active National Weather Service alerts for a state (e.g. MO) or a place.", inputSchema: { type: "object", properties: { area: S("state like MO, or a place") }, required: ["area"] }, run: async function (a, ctx) { return webRes(await D().nwsAlerts(a.area, webCtx(ctx)), "Weather alerts for " + q(a.area)); } });
  def({ name: "nws_observations", read: true, show: true, cat: "research", description: "Latest weather observation at the station nearest a place (or a station id like KCOU).", inputSchema: { type: "object", properties: { place: S("place or station id") }, required: ["place"] }, run: async function (a, ctx) { return webRes(await D().nwsObservations(a.place, webCtx(ctx)), "Weather now at " + q(a.place)); } });
  def({ name: "usgs_earthquakes", read: true, show: true, cat: "research", description: "USGS earthquakes near a place since a date.", inputSchema: { type: "object", properties: { area: S("place"), since: S("YYYY-MM-DD (default: last 12 months)"), minmag: N_("minimum magnitude (default 2.5)"), radius_km: N_("search radius in km (default 250)") }, required: ["area"] }, run: async function (a, ctx) { return webRes(await D().earthquakes(a.area, Object.assign(webCtx(ctx), { since: a.since, minmag: a.minmag, radiusKm: a.radius_km })), "USGS earthquakes near " + q(a.area)); } });
  def({ name: "usgs_river_level", read: true, show: true, cat: "research", description: "River gauge height and discharge from the nearest USGS gauge (or a site number) over a period, for flood stories.", inputSchema: { type: "object", properties: { site: S("USGS site number, or a place to use the nearest gauge"), period: S("P1D, P7D (default) or P30D") }, required: ["site"] }, run: async function (a, ctx) { return webRes(await D().riverLevel(a.site, Object.assign(webCtx(ctx), { period: a.period })), "USGS river level " + q(a.site)); } });
  def({ name: "fema_disasters", read: true, show: true, cat: "research", description: "FEMA disaster declarations for a state, optionally one county and a start date.", inputSchema: { type: "object", properties: { state: S("state name or MO"), county: S("county name, e.g. Boone (optional)"), since: S("YYYY or YYYY-MM-DD (optional)") }, required: ["state"] }, run: async function (a, ctx) { return webRes(await D().femaDisasters(a.state, a.county, a.since, webCtx(ctx)), "FEMA declarations for " + q((a.county ? a.county + ", " : "") + a.state)); } });
  def({ name: "fema_nfip_claims", read: true, show: true, cat: "research", description: "Flood-insurance (NFIP) claims per year for a county.", inputSchema: { type: "object", properties: { county: S("e.g. Boone County"), state: S("e.g. Missouri"), since_year: I("first year (default 10 years ago)") }, required: ["county", "state"] }, run: async function (a, ctx) { return webRes(await D().femaNfipClaims(a.county, a.state, a.since_year, webCtx(ctx)), "NFIP claims for " + q(a.county)); } });
  def({ name: "fema_assistance", read: true, show: true, cat: "research", description: "FEMA housing assistance and Public Assistance totals for a disaster number.", inputSchema: { type: "object", properties: { disaster: I("FEMA disaster number, e.g. 4612") }, required: ["disaster"] }, run: async function (a, ctx) { return webRes(await D().femaAssistance(a.disaster, webCtx(ctx)), "FEMA assistance for disaster " + a.disaster); } });
  def({ name: "fact_check", read: true, show: true, cat: "research", description: "Check one claim on Wikipedia and Wikidata: returns supported / contradicted / not found with quotes and links. Give the full place or name as topic.", inputSchema: { type: "object", properties: { claim: S("the claim, e.g. Columbia has about 130,000 residents"), topic: S("the Wikipedia page it is about, e.g. Columbia, Missouri") }, required: ["claim"] }, run: async function (a, ctx) {
    var r = await IAS.web.factCheck(a.claim, Object.assign(webCtx(ctx), { topic: a.topic }));
    if (r && r.ok) r.text += "\nReply with: Supported / Contradicted / Not found, the quote, and the link.";
    return webRes(r, "Fact-checked " + q(a.claim) + (r && r.ok ? " → " + r.verdict.split(" (")[0] : ""));
  } });
  def({ name: "check_article_online", read: true, show: true, final: true, cat: "research", description: "Check the article's own facts (sentences with numbers or names) on Wikipedia/Wikidata. Use for 'check Wikipedia' / 'check the facts' without a specific claim.", inputSchema: { type: "object", properties: { section: I("only this section number (omit = whole article)"), max: I("how many claims (default 4)") } }, run: async function (a, ctx) {
    var list = secs(), tc = titleCardParts(), topic = (tc && tc.title) || "";
    var text = list.map(function (s, i) { return (a.section != null && i !== secIndex(a.section)) || !s || s.type !== "article" || s.iasTitleCard ? "" : plain(s.content); }).join(" ");
    var claims = IAS.web.claimsOf({ plan: { sections: [{ body: text }] } }, "").slice(0, Math.max(1, Math.min(6, a.max || 4)));
    if (!claims.length) return okr("No sentences with numbers or names to check", { result: "Nothing to check: no sentence with a number or a name." });
    var out = [], c = webCtx(ctx), n = { supported: 0, contradicted: 0, other: 0 };
    for (var k = 0; k < claims.length; k++) {
      ctx.status && ctx.status("Checking claim " + (k + 1) + " of " + claims.length + " online…", (k / claims.length) * 100);
      var r = await IAS.web.factCheck(claims[k].text, Object.assign({}, c, { topic: IAS.web.entityOf(claims[k].text) || IAS.web.entityOf(topic) || topic, context: IAS.web.contextOf(topic + " " + text, claims[k].text) }));
      if (!r.ok) { if (r.cancelled || r.off || r.offline) return webRes(r); out.push("• " + clip(claims[k].text, 120) + " → " + r.error); continue; }
      webRes(r, "");
      var v = r.verdict.split(" (")[0]; n[v === "supported" ? "supported" : v === "contradicted" ? "contradicted" : "other"]++;
      out.push("• " + clip(claims[k].text, 140) + " → " + v.toUpperCase() + (r.quotes[0] ? ": “" + clip(r.quotes[0].text, 160) + "” " + r.quotes[0].url : ""));
    }
    return okr("Checked " + claims.length + " claims online: " + n.supported + " supported, " + n.contradicted + " contradicted, " + n.other + " not found.\n" + out.join("\n") + "\nNothing was changed in the article.", { result: out.join("\n") });
  } });

  /* ── write a whole article (reuses the draft pipeline: IAS.ai + IAS.draft.build) ── */
  var GK_NOTE = "Written from the AI's general knowledge — check every fact";
  function hasContent() { var l = secs(); return l.length > 1 || (l.length === 1 && words(plain(l[0].content) + " " + (l[0].title || "")) > 12); }
  function articleWords() { return secs().reduce(function (n, s) { return n + (s && s.type === "article" ? words(plain(s.content)) : 0); }, 0); }
  function userLang() { var t = state.lastText || ""; return /[а-яё]/i.test(t) ? "Russian" : /[äöüß]/i.test(t) && /\b(der|die|und|ist)\b/i.test(t) ? "German" : /[áéíóúñ¿¡]/i.test(t) && /\b(el|la|de|que|y)\b/i.test(t) ? "Spanish" : /[àâçéèêëîïôûù]/i.test(t) && /\b(le|la|les|des|et)\b/i.test(t) ? "French" : "English"; }
  async function gen(msgs, max, ctx, label) {
    var t0 = performance.now();
    return IAS.ai.generate(msgs, function (s) { ctx.status && ctx.status(label + " " + Math.round((performance.now() - t0) / 1000) + " s"); }, max, {});
  }
  function cleanBody(t) {
    return String(t || "").replace(/^\s*```[\s\S]*?\n|```\s*$/g, "").replace(/^\s*#+\s.*\n/, "").replace(/\*\*/g, "").replace(/^\s*(heading|section)\s*:.*\n/i, "").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  async function sourceFor(topic, angle, ctx) {
    if (!(IAS.web && IAS.web.enabled())) return null;
    var c = webCtx(ctx);
    var sum = await IAS.web.wikiSummary(topic, c);
    if (!sum.ok) return sum.cancelled || sum.off ? null : { error: sum.error };
    var parts = [sum.extract || ""], sources = sum.sources.slice();
    var art = await IAS.web.wikiArticle(sum.title || topic, Object.assign({}, c, { preapproved: true }));
    if (art.ok && art.fullText) {
      // the sections that fit the angle (history, geography…) first, then the rest, up to ~7000 characters
      var A = String(angle || "").toLowerCase(), chunks = art.fullText.split(/\n(?===)/), want = [], rest = [];
      chunks.slice(1).forEach(function (ch) {
        var head = (/^==+\s*(.*?)\s*==+/.exec(ch) || [])[1] || "";
        if (/^(see also|references|notes|external links|further reading|bibliography|sources|citations)$/i.test(head)) return;
        var hit = A && head && A.split(/\W+/).some(function (w) { return w.length > 3 && head.toLowerCase().indexOf(w.slice(0, 5)) >= 0; });
        (hit ? want : rest).push(ch.replace(/^==+\s*(.*?)\s*==+/gm, "$1:"));
      });
      parts = parts.concat(want, rest);
    }
    return { text: parts.join("\n\n").slice(0, 7000), sources: sources, title: sum.title || topic };
  }
  def({ name: "write_article", cat: "write", need: "editStory", final: true,
    risky: function (a) { return a.mode !== "add" && hasContent(); },
    confirm: function (a) { return "Replace the current article with a new one about “" + clip(a.topic, 40) + "”? (Undo brings the old one back.)"; },
    description: "Write a whole article about a topic (or several new sections with mode add). Use for 'write a story/article about X', 'a sample article', '1000 words', 'deep dive'. Defaults: general overview, about 800 words. Only when the user names the topic: never invent one, and never for a question about how to use the studio (use explain).",
    inputSchema: { type: "object", properties: { topic: S("what the article is about, e.g. Tashkent"), angle: S("angle or tone, e.g. historical deep dive, travel guide, general overview"), target_words: I("length in words, 300-2000 (default 800)"), mode: S("new = replace the article (default); add = append sections to the current article", { enum: ["new", "add"] }), use_wikipedia: B_("ground the article in Wikipedia (only if web lookups are on; default yes)") }, required: ["topic"] },
    run: async function (a, ctx) {
      if (!IAS.ai) return fail("The local AI is not available.");
      var t0 = performance.now();
      var tw = Math.max(300, Math.min(2000, Math.round(+a.target_words || (/(\d{3,4})\s*words?/i.exec(state.lastText || "") || [])[1] || 800)));
      var angle = a.angle || "general overview", lang = userLang();
      var nSec = Math.max(2, Math.min(10, Math.round(tw / 200))), per = Math.round(tw / nSec);
      // 1. source: Wikipedia when allowed (grounding checks then apply), else general knowledge
      var src = null;
      if (a.use_wikipedia !== false) { ctx.status && ctx.status("Looking up “" + a.topic + "” on Wikipedia…"); src = await sourceFor(a.topic, angle, ctx); }
      var srcErr = src && src.error; if (srcErr) src = null;
      var brief = "Topic: " + a.topic + ". Angle: " + angle + ". Language: " + lang + ". " + (IAS.style && IAS.style.brief ? (function () { try { return IAS.style.brief(); } catch (e) { return ""; } })() : "");
      var ground = src ? "Use ONLY facts from this source text (from Wikipedia). If something is not in it, leave it out.\nSOURCE:\n" + src.text : "No source text is available: write from general knowledge, avoid exact figures you are not sure of, never invent quotes or named people.";
      // 2. outline
      var outMsg = [{ role: "system", content: "You plan a feature article for a scroll-driven news page. Reply with ONE JSON object only: {\"title\":string,\"kicker\":string,\"dek\":string,\"sections\":[{\"heading\":string,\"points\":string}]} with exactly " + nSec + " sections that follow a clear arc. points = 1 sentence on what the section covers. " + brief },
        { role: "user", content: (src ? "SOURCE:\n" + src.text.slice(0, 3500) + "\n\n" : "") + "Plan a " + tw + "-word article: " + a.topic + " (" + angle + ")." }];
      var plan = IAS.ai.parse(await gen(outMsg, 500, ctx, "Planning the article…")).json || {};
      var heads = (Array.isArray(plan.sections) ? plan.sections : []).filter(function (s) { return s && (s.heading || s.points); }).slice(0, nSec);
      while (heads.length < nSec) heads.push({ heading: heads.length ? "More about " + a.topic : a.topic, points: "" });
      // 3. one section at a time (≈ per words each)
      var done = [];
      for (var i = 0; i < heads.length; i++) {
        if (state.stop) break;
        var prev = done.map(function (d) { return "- " + d.heading; }).join("\n");
        var m = [{ role: "system", content: "You write one section of a feature article in " + lang + ". Plain text paragraphs only (2-4 paragraphs, blank line between), no heading, no markdown, no bullet points. About " + per + " words. " + ground },
          { role: "user", content: "Article: " + (plan.title || a.topic) + " (" + angle + ").\n" + (prev ? "Sections already written:\n" + prev + "\n" : "") + "Write the section “" + (heads[i].heading || a.topic) + "”" + (heads[i].points ? ": " + heads[i].points : "") + ". About " + per + " words." }];
        var body = cleanBody(await gen(m, Math.round(per * 2.2) + 80, ctx, "Writing section " + (i + 1) + " of " + heads.length + "…"));
        if (body) done.push({ type: "text", heading: String(heads[i].heading || "").replace(/^\d+[.)]\s*/, ""), body: body });
      }
      if (!done.length) return fail("The model did not write any text. Try again.");
      var title = String(plan.title || a.topic), dek = String(plan.dek || ""), kicker = String(plan.kicker || "");
      var draftPlan = { title: title, kicker: kicker, dek: dek, motion: "documentary", sections: done };
      if (src && IAS.style && IAS.style.processDraft) { try { IAS.style.processDraft(draftPlan, src.text); } catch (e) {} } // quote check + remembers the source
      // 4. build
      var flagsBy = function (txt) { return src && IAS.trust && IAS.trust.checkNumbers ? IAS.trust.checkNumbers(txt, src.text) : []; };
      var note = src ? "Based on Wikipedia (" + src.sources.map(function (s) { return s.url; }).join(", ") + ") — check the facts" : GK_NOTE;
      var webSources = src ? src.sources.map(function (s) { return { url: s.url, title: s.title, verdict: "source" }; }) : null;
      var marks = [];
      if (a.mode === "add") {
        for (var k = 0; k < done.length; k++) {
          await api().addSection("text", { title: done[k].heading, html: paragraphs(done[k].body) });
          marks.push(placeNew());
        }
      } else {
        var ok = await IAS.draft.build(draftPlan, { force: true });
        _api = null;
        if (!ok) return fail("Building the article did not finish.");
        secs().forEach(function (s, k2) { if (s && s.type === "article" && !/delete before publishing/i.test(s.title || "")) marks.push(k2); });
      }
      changed();
      marks.forEach(function (k3) {
        var s = secs()[k3]; if (!s) return;
        try { IAS.trust && IAS.trust.markAI(k3, { text: true, pictures: /<img/i.test(s.content || ""), source: "assistant: write article", model: "Gemma 4 " + String(state.model).toUpperCase(), note: note, flags: flagsBy(plain(s.content) + " " + (s.title || "")), webSources: webSources }); } catch (e) {}
      });
      var w = done.reduce(function (n, d) { return n + words(d.body); }, 0);
      var secsN = Math.round((performance.now() - t0) / 1000);
      return okr((a.mode === "add" ? "Added " + done.length + " sections" : "Wrote “" + clip(title, 60) + "”: " + done.length + " sections") + ", " + w + " words (asked " + tw + ") in " + secsN + " s. " +
        (src ? "Based on Wikipedia (" + src.sources.map(function (s) { return s.url; }).join(" ") + "); every section is marked Needs review." : GK_NOTE + " (every section is marked Needs review)." + (srcErr ? " Wikipedia lookup failed: " + srcErr : IAS.web && !IAS.web.enabled() ? " Turn on web lookups (🌐) to ground it in Wikipedia." : "")) +
        " Want it longer, with a timeline" + (src ? "" : ", or checked on Wikipedia") + "?", { words: w, sections: done.length });
    } });
  def({ name: "new_article", cat: "write", need: "createProject", risky: function () { return hasContent(); }, final: true, description: "Start afresh / over / a new article: an empty article (no template). Use apply_template only when the user names a template.", inputSchema: { type: "object", properties: {} },
    confirm: function () { return "Start a new, empty article? The current one is cleared (Undo brings it back)."; },
    run: async function () {
      if (!IAS.project || !IAS.project.newScene) return fail("Starting a new article is not available.");
      var ok = await IAS.project.newScene({ confirm: false });
      _api = null;
      return ok ? okr("Started a new, empty article. Tell me the topic and I'll write it, e.g. “Write about the Great Silk Road, 800 words”.") : fail("The new article was not started.");
    } });
  def({ name: "open_help", cat: "help", description: "Answer a how-to question: finds and opens the matching Help article and returns its steps.", inputSchema: { type: "object", properties: { topic: S("what the user wants to know, in a few words") }, required: ["topic"] }, run: async function (a) {
    var d = await helpData();
    var art = d && bestArticle(d, a.topic);
    try { IAS.help.open(art ? art.id : a.topic); } catch (e) {}
    if (!art) return okr("Opened Help search for " + q(a.topic));
    return okr("Opened the Help article " + q(art.title), { article_summary: stripMd(art.summary), steps: (art.steps || []).slice(0, 5).map(stripMd) });
  } });

  // help mode: a short answer from the best Help article (never changes the article)
  var SHOW_ME = {
    "iap-dlg": ["Open Publish", function () { IAS.publish && IAS.publish.open && IAS.publish.open(); }],
    "export-article-modal": ["Open Publish", function () { IAS.publish && IAS.publish.open && IAS.publish.open(); }],
    "ias-preview-pane": ["Open the preview", function () { var b = document.getElementById("ias-preview-toggle"); if (b && !(IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen())) b.click(); }],
    "ias-onb-start": ["Open the template gallery", function () { IAS.onboarding && IAS.onboarding.showStart && IAS.onboarding.showStart({ fromMenu: true }); }],
    "ias-project-menu": ["Open the Project menu", function () { IAS.project && IAS.project.openMenu && IAS.project.openMenu(); }],
    "performance-modal": ["Open Speed on slow computers", function () { IAS.perf && IAS.perf.openSettings && IAS.perf.openSettings(); }],
    "iasc-share": ["Open Share", function () { IAS.collab && IAS.collab.open && IAS.collab.open(); }],
  };
  // "Show me" for a Help article's panel: the editor's own stage list (IAS.nav), as the Help Center does
  function showMeFor(panel) {
    if (!panel) return null;
    var st = IAS.nav && IAS.nav.stages;
    if (st && IAS.nav.go) for (var i = 0; i < st.length; i++) for (var j = 0; j < (st[i].panels || []).length; j++) if (st[i].panels[j].id === panel) {
      var sid = st[i].id;
      // new names: the step the reporter sees (Story stage = Write), then the tab when the step has several
      var stepName = { story: "Write", scene: "Scene", camera: "Camera", publish: "Publish", check: "Check" }[sid] || st[i].label;
      var tabName = st[i].panels.length > 1 ? " › " + st[i].panels[j].label : "";
      return { label: "Show me: " + stepName + tabName, run: function () { IAS.nav.go(sid, panel); } };
    }
    return SHOW_ME[panel] ? { label: SHOW_ME[panel][0], run: SHOW_ME[panel][1] } : null;
  }
  // "Do it for me": Help articles with one clear matching action (asked first, then run as a normal request)
  var DO_IT = { "pull-quotes": "Add a quote", "reader-preview": "Show on phone", "layout-check": "Run the layout check", "pacing": "Run the pacing check", "save-projects": "Save the project", "templates": "Open the template gallery", "publish-overview": "Open the Publish dialog", "export-zip": "Open the Publish dialog", "house-style": "Run the style check" };
  async function helpAnswer(text) {
    var q = INTENT.helpQuery(text), d = await helpData(), art = null;
    if (d) {
      try { if (IAS.helpCenter && IAS.helpCenter.search) { var r = INTENT.rerank(IAS.helpCenter.search(q), q); if (r[0] && r[0].score >= 6) art = r[0].article; } } catch (e) {}
      if (!art) try { art = bestArticle(d, q); } catch (e) {}
    }
    if (!art) return { reply: "As far as I know the studio doesn't have that: Help has nothing about “" + q + "”. Try other words, or open Help (?) to look around.", query: q, steps: [] };
    var steps = (art.steps || []).slice(0, 5).map(function (x) { return clip(stripMd(x), 220); });
    var lead = stripMd(art.summary);
    // Gemma only rephrases the lead, and only when it is already loaded and answers quickly
    try {
      if (IAS.ai && IAS.ai.loaded && IAS.ai.loaded() && !(IAS.ai.isBusy && IAS.ai.isBusy())) {
        var timer, quick = new Promise(function (res) { timer = setTimeout(function () { try { IAS.ai.interrupt && IAS.ai.interrupt(); } catch (e) {} res(""); }, 6000); });
        var said = await Promise.race([IAS.ai.generate([{ role: "system", content: "Answer the user's question about the editor in ONE short plain sentence, using only this help text. No steps, no lists." }, { role: "user", content: "Help: " + lead + " " + steps.join(" ") + "\nQuestion: " + text }], null, 60, {}), quick]);
        clearTimeout(timer);
        said = cleanReply(said);
        if (said && said.length > 12 && said.length < 260 && !/<|\{/.test(said)) lead = said;
      }
    } catch (e) {}
    var show = showMeFor(art.panel);
    var reply = lead + "\n" + steps.map(function (x, k) { return k + 1 + ". " + x; }).join("\n");
    return { reply: reply, lead: lead, steps: steps, article: { id: art.id, title: art.title }, show: show, doIt: DO_IT[art.id] || null, query: q };
  }
  def({ name: "explain", cat: "core", read: true, final: true, description: "The user asks HOW to do something, WHERE something is, WHAT a button or feature does, or WHY: explain it from Help (steps and a Show me button). Never changes the article.", inputSchema: { type: "object", properties: { question: S("the user's question, in a few words") } }, run: async function (a) {
    state.helpCard = await helpAnswer(state.lastText || a.question || "");
    return okr(state.helpCard.article ? "Explained from Help: " + state.helpCard.article.title : "No Help article found");
  } });

  function wrapPhrase(s, phrase, make) {
    if (!s || s.type !== "article" || !phrase) return false;
    var d = scratch();
    d.innerHTML = s.content || "";
    var walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), node, ph = String(phrase).toLowerCase();
    while ((node = walker.nextNode())) {
      var k = node.nodeValue.toLowerCase().indexOf(ph);
      if (k < 0) continue;
      var mid = node.splitText(k); mid.splitText(phrase.length);
      mid.parentNode.replaceChild(make(mid.nodeValue), mid);
      s.content = d.innerHTML;
      return true;
    }
    return false;
  }

  /* ════════════════════ context text for the model ════════════════════ */
  function outline(full) {
    var list = secs();
    if (!list.length) return "(the article is empty)";
    return list.map(function (s, i) {
      var k = secKind(s), t = clip(secTitle(s), full ? 80 : 48), extra = "";
      if (s.type === "article" && !s.layout && !s.iasTitleCard) { var w = words(plain(s.content)); extra = " — " + w + " words" + ((String(s.content).match(/<img/gi) || []).length ? ", " + (String(s.content).match(/<img/gi) || []).length + " picture(s)" : ""); }
      if (s.iasTitleCard) { var p = titleCardParts(); if (p && p.kicker) extra = " (kicker " + q(p.kicker) + ")"; }
      if (s.layout === "quote" && s.data) extra = " — " + (s.data.attribution || "");
      if (s.type === "3d") { var r = recs()[s.recordingIndex]; extra = " — camera path " + q(r ? r.name : "?") + ", " + getSlides(s.recordingIndex).length + " captions"; }
      return i + 1 + ". [" + k + "] " + q(t) + extra;
    }).join("\n");
  }
  function sceneObjectsText(max) {
    var g = objectGroups().map(function (x) { var U = x.els.length === 1 ? boxOf(x.els[0]) : unionOf(x.els); return U ? { n: x.name, c: x.els.length, U: U } : null; }).filter(Boolean);
    g.sort(function (a, b) { return b.U.radius - a.U.radius; });
    var big = g.slice(0, 12).map(function (x) { var c = x.U.center.map(function (v) { return Math.round(v); }); return x.n + (x.c > 1 ? " (×" + x.c + ")" : "") + " at [" + c.join(",") + "] ~" + Math.round(x.U.radius * 2) + " m"; });
    var rest = g.slice(12, max || 70).map(function (x) { return x.n + (x.c > 1 ? " (×" + x.c + ")" : ""); });
    return big.join("; ") + (rest.length ? ". Also: " + rest.join(", ") : "");
  }
  function pathsText() {
    return recs().map(function (r, i) {
      var used = secs().map(function (s, k) { return s.type === "3d" && +s.recordingIndex === i ? k + 1 : 0; }).filter(Boolean);
      return i + 1 + ". " + q(r.name) + " " + frames(i) + " frames, " + getSlides(i).length + " captions" + (used.length ? ", in section " + used.join(",") : "");
    }).join("\n") || "(none)";
  }

  /* ════════════════════ validation ════════════════════ */
  function enumOf(p) { var e = p.enum; return typeof e === "function" ? e() : e; }
  function coerce(p, v, path) {
    if (v == null) return v;
    var t = p.type;
    if (t === "string") {
      if (typeof v === "object") v = JSON.stringify(v);
      v = String(v);
      var en = enumOf(p);
      if (en && en.length) {
        var lv = v.toLowerCase().trim().replace(/_/g, " ");
        var hit = en.filter(function (x) { return String(x).toLowerCase() === lv || String(x).toLowerCase().replace(/-/g, " ") === lv.replace(/-/g, " "); })[0] ||
          en.filter(function (x) { return String(x).toLowerCase().indexOf(lv) >= 0 || lv.indexOf(String(x).toLowerCase()) >= 0; })[0];
        if (!hit && p === SHOT_ITEM.properties.type && (CINEMA_ALIAS[lv] || CINEMA_ALIAS[lv.replace(/ /g, "-")])) hit = CINEMA_ALIAS[lv] || CINEMA_ALIAS[lv.replace(/ /g, "-")];
        if (!hit) throw new Error(path + " must be one of: " + en.join(", ") + " (got " + q(v) + ")");
        v = hit;
      }
      return v;
    }
    if (t === "integer" || t === "number") {
      if (typeof v === "string") { var s = v.trim().toLowerCase(); if (/^(last|end)$/.test(s)) return -1; if (/^first$/.test(s)) return 1; v = parseFloat(s.replace(/,/g, "")); }
      if (typeof v !== "number" || !isFinite(v)) throw new Error(path + " must be a number");
      return t === "integer" ? Math.round(v) : v;
    }
    if (t === "boolean") return v === true || v === "true" || v === 1 || v === "yes";
    if (t === "array") {
      if (!Array.isArray(v)) v = [v];
      return v.map(function (x, i) { return coerce(p.items || {}, x, path + "[" + (i + 1) + "]"); });
    }
    if (t === "object") {
      if (typeof v !== "object" || Array.isArray(v)) throw new Error(path + " must be an object");
      var out = {};
      Object.keys(p.properties || {}).forEach(function (k) { if (v[k] != null && v[k] !== "") out[k] = coerce(p.properties[k], v[k], k); });
      (p.required || []).forEach(function (k) { if (out[k] == null) throw new Error("missing " + (path ? path + "." : "") + k); });
      return out;
    }
    return v;
  }
  var ALIAS = { body: ["text", "content", "new_text", "paragraphs", "new_body"], heading: ["title", "header", "new_heading"], section: ["index", "section_number", "number", "section_index"], quote: ["text", "words"], name: ["attribution", "author", "speaker", "person"], text: ["caption", "body", "content", "new_text"], to: ["position", "target", "destination", "where"], prompt: ["description", "drawing", "subject"], kit: ["name", "brand"], device: ["on"], topic: ["question", "query"], color: ["colour"] };
  function validate(a, args) {
    args = Object.assign({}, args || {});
    var props = a.inputSchema.properties || {};
    Object.keys(ALIAS).forEach(function (k) {
      if (!props[k] || args[k] != null) return;
      ALIAS[k].some(function (al) { if (args[al] != null && !props[al]) { args[k] = args[al]; delete args[al]; return true; } return false; });
    });
    return coerce(a.inputSchema, args, "");
  }
  // there is no picture model: a plain "add pictures" gets this answer without asking the text model
  var NO_PICS = "The AI only writes text in this studio, it doesn't draw pictures. Add your own picture: click a picture in the preview, then Replace picture or Pick from library.";
  function allowed(a) { return !a.need || !IAS.auth || !IAS.auth.can || IAS.auth.can(a.need); }
  // Research tools exist for the model only while web lookups are on (web_search: only with a configured provider)
  function webOn() { try { return !!(IAS.web && IAS.web.enabled()); } catch (e) { return false; } }
  function webOk(a) { if (a.cat !== "research") return true; if (!webOn()) return false; return a.web !== "search" || IAS.web.providerConfigured(); }
  function byName(n) { return ACTIONS.filter(function (a) { return a.name === n; })[0] || null; }

  /* ════════════════════ tool declarations (native Gemma tools) ════════════════════ */
  function schemaFor(p) {
    var o = { type: p.type };
    if (p.description) o.description = p.description;
    var en = enumOf(p); if (en && en.length) o.enum = en.slice();
    if (p.type === "array" && p.items) o.items = schemaFor(p.items);
    if (p.type === "object") { o.properties = {}; Object.keys(p.properties || {}).forEach(function (k) { o.properties[k] = schemaFor(p.properties[k]); }); if (p.required) o.required = p.required.slice(); }
    return o;
  }
  function toolsFor(cats) {
    return ACTIONS.filter(function (a) { return (a.cat === "core" || cats.indexOf(a.cat) >= 0) && allowed(a) && webOk(a); }).map(function (a) {
      return { type: "function", function: { name: a.name, description: a.description, parameters: schemaFor(a.inputSchema) } };
    });
  }

  /* ════════════════════ parsing the model's reply ════════════════════ */
  var CALL_RE = /<\|tool_call>\s*call:([\w-]+)\s*(\{[\s\S]*?\})\s*<tool_call\|>/g;
  function argsJson(s) {
    var strs = [];
    var t = s.replace(/<\|"\|>([\s\S]*?)<\|"\|>/g, function (m, c) { strs.push(c); return "\u0001" + (strs.length - 1) + "\u0001"; });
    t = t.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":');
    t = t.replace(/([:\[,]\s*)([A-Za-z_][\w -]*?)(\s*[,}\]])/g, function (m, a, w, b) { return /^(true|false|null)$/.test(w) ? m : a + JSON.stringify(w) + b; });
    t = t.replace(/\u0001(\d+)\u0001/g, function (m, i) { return JSON.stringify(strs[+i]); });
    try { return JSON.parse(t); } catch (e) {}
    var r = IAS.ai && IAS.ai.parse ? IAS.ai.parse(t) : { json: null };
    if (r.json) return r.json;
    throw new Error("unreadable arguments");
  }
  function parseCalls(out) {
    var calls = [], m;
    CALL_RE.lastIndex = 0;
    while ((m = CALL_RE.exec(out))) {
      var c = { name: m[1], raw: m[2] };
      try { c.args = argsJson(m[2]); } catch (e) { c.error = "Could not read the arguments: " + m[2].slice(0, 120); }
      calls.push(c);
    }
    // fallback: a plain JSON {"action": …, "args": …} (if the model ignores the native format)
    if (!calls.length && /"action"\s*:/.test(out)) {
      var j = IAS.ai.parse(out).json;
      if (j && j.action) calls.push({ name: j.action, args: j.args || {} });
    }
    return calls;
  }
  function cleanReply(out) {
    return String(out || "").replace(CALL_RE, "").replace(/<\|tool_response>[\s\S]*$/, "").replace(/<\|?[a-z_"]+\|?>/gi, "").replace(/<eos>|<turn\|>|<\|turn>/g, "").replace(/^\s*model\s*/i, "").trim();
  }

  /* ── intent router (pure, no DOM): tools/assistant-intent-tests.js runs this block in node ──
   * Questions about the studio ("how do I…", "where is…", "what does… do", typos too) are answered
   * from Help and never run tools; clear requests act; a bare "new article" asks first.
   *   INTENT.classify(text) → { route: "help" | "act" | "clarify", why }
   *   INTENT.writeTopic(text) → the topic the user named ("write an article about Tashkent" → "Tashkent") or null
   *   INTENT.destructive(name, args, text) → null when OK, else { ask: "topic" | "clarify", why }
   *   INTENT.rerank(results, query) → Help search results re-sorted for a question (help-center.js scores)
   *   INTENT.helpQuery(text) → the words worth searching Help for */
  var INTENT = (function () {
    var TYPO = { hwo: "how", hw: "how", hoe: "how", howw: "how", hoow: "how", waht: "what", wat: "what", whta: "what", wht: "what", whar: "what", wher: "where", whre: "where", wehre: "where", whee: "where", wy: "why", whys: "why is", whats: "what is", wheres: "where is", hows: "how is", cna: "can", cn: "can", plz: "please", pls: "please", pleas: "please", u: "you", ya: "you", ur: "your", r: "are", im: "i am", dont: "don't", cant: "can't", doesnt: "doesn't", isnt: "isn't", wont: "won't", artical: "article", artcle: "article", aritcle: "article", articel: "article", wirte: "write", wrtie: "write", writ: "write", crete: "create", craete: "create", creat: "create" };
    function norm(text) {
      var t = String(text || "").toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
      t = t.split(" ").map(function (w) { var m = /^([a-z']+)([^a-z']*)$/.exec(w); return m && TYPO[m[1]] ? TYPO[m[1]] + m[2] : w; }).join(" ");
      // greetings and fillers in front ("hi, how do I…", "ok so where is…", "studio: …")
      for (var i = 0; i < 4; i++) t = t.replace(/^(hi|hey|hello|ok(ay)?|so|um+|uh+|well|sorry|quick question|question|studio|thanks?( you)?)\b[\s,!.:;-]*/, "");
      return t.trim();
    }
    var ACT_VERB = /^(please\s+)?(write|add|insert|make|create|put|move|delete|remove|change|set|turn|use|shorten|lengthen|rewrite|reword|summari[sz]e|translate|draw|fly|orbit|show|preview|publish|export|apply|start|generate|fix|check|run|play|save|rename|highlight|replace|swap|give|bring|let's|lets|try|zoom|slow|speed|darken|brighten|open|close|undo|redo|clear|draft|compose|edit|update|center|centre|align|resize|crop|split|merge|duplicate|copy|paste|animate|narrate|record|import|upload|fact[- ]?check|verify|look|search|find|tell|count|list|read|convert)\b/;
    var RESEARCH = /https?:\/\/|\b(wikipedia|wikidata|according to|population of|fact[- ]?check|look (it |this |that )?up|census|weather|forecast|earthquakes?|median (household )?income|poverty rate)\b/;
    var POLITE = /^(please\s+)?(can|could|would|will|wouldn't|won't) (you|ya)\b/;
    var LEARN_AFTER_POLITE = /^(please\s+)?(can|could|would|will) you (please )?((tell|show|explain( to)?|teach) (me |us )?(how|where|what|why|which)|explain\b|help me (understand|find|learn))/;
    var HELP_START = [
      /^(how|where|why|which|when|who)\b/,
      /^what\b/,
      /^(can|could|may|should|shall|do|does|did|is|are|am|will|would) (i|we|one|people|readers|it|there|the|this|that|my|our|a|an|you guys)\b/,
      /^is it (possible|ok|okay)\b/,
      /^(help|explain|tutorial|guide|instructions?)\b/,
      /^(i|we) (don't|do not|can't|cannot|couldn't|could not|still can't) (know|find|see|figure|understand|work out|get)\b/,
      /^(i|we)('d| would)? (want|need|like|wanna|would like) to (know|learn|understand|find out|see how)\b/,
      /^i('m| am) (lost|confused|stuck|not sure)\b/,
      /^(tell|show) me (how|where|what|why|which)\b/,
      /^any (way|idea|tips?)\b/,
      // D4: questions in Spanish, French or Portuguese ("¿cómo pongo…", "comment…", "como faço…")
      /^¿/,
      /^(cómo|como|dónde|donde|qué|cuál|cual|cuándo|por ?qué|puedo|se puede|hay (una )?manera|comment|où|pourquoi|est-ce que|onde|posso|é possível)\b/,
    ];
    var WRITE_NOUN = "article|story|piece|feature|essay|report|post|blog post|profile|explainer|longread|long read";
    var TOPIC_RE = [
      new RegExp("\\b(?:write|create|make|draft|compose|generate|produce|do|give me|start)\\b(?:\\s+(?:me|us))?(?:\\s+(?:a|an|the|one|new|short|long|quick|brief|full|whole|another|sample|\\d{3,4}[- ]words?|\\d{3,4}))*\\s+(?:" + WRITE_NOUN + ")s?\\s+(?:about|on|covering|regarding|of|for|explaining)\\s+(.+)$"),
      /\b(?:write|draft|compose)\b(?:\s+(?:me|us|something|a bit|some(?:thing)?))?\s+(?:about|on|covering|regarding)\s+(.+)$/,
      new RegExp("^(?:a|an)?\\s*(?:new\\s+|short\\s+|long\\s+)?(?:" + WRITE_NOUN + ")\\s+(?:about|on)\\s+(.+)$"),
    ];
    var ARTICLEISH = new RegExp("\\b(" + WRITE_NOUN + ")s?\\b");
    function writeTopic(text) {
      var t = norm(text).replace(/[\s.!?]+$/, "");
      for (var i = 0; i < TOPIC_RE.length; i++) {
        var m = TOPIC_RE[i].exec(t);
        if (!m) continue;
        var topic = m[1].replace(/\s*(,|\bwith\b|\bin (about )?\d{3,4}\b|\b\d{3,4} words?\b|\bplease\b|\bfor me\b|\bin (english|spanish|french|german|russian|uzbek)\b).*$/, "").replace(/^(the topic of|the subject of)\s+/, "").trim();
        if (/^(it|this|that|something|anything|whatever|a topic|any topic|some topic|your choice|you choose|this computer|the page|the screen|my article|the article|this article)$/.test(topic)) return null;
        if (topic.replace(/\b(a|an|the|of|and)\b/g, "").trim().length >= 2) return topic;
      }
      return null;
    }
    function bareNew(t) {
      t = t.replace(/[\s.!?]+$/, "");
      return /^(a |an )?(new|blank|empty|fresh|another)( blank| empty| new)?( (article|story|project|page|one|doc|document))?( please)?$/.test(t) ||
        new RegExp("^(please )?(write|create|make|draft|start|generate|give me)( me| us)?( a| an| one| the)?( new| blank| empty| fresh| sample| another)? (" + WRITE_NOUN + "|something|one)( please| now| for me)?$").test(t) ||
        /^(article|story|new one|write)$/.test(t);
    }
    function classify(text) {
      var t = norm(text);
      if (!t) return { route: "act", why: "empty" };
      if (bareNew(t)) return { route: "clarify", why: "no topic / unclear: new article" };
      if (LEARN_AFTER_POLITE.test(t)) return { route: "help", why: "asks to be told how" };
      if (POLITE.test(t)) return { route: "act", why: "polite request" };
      if (RESEARCH.test(t) && !/^(how|where) (do|can|to|does)\b/.test(t)) return { route: "act", why: "research question" };
      if (/^how (many|much)\b/.test(t) || /^how long is (the|this|my) (article|story|text|intro)\b/.test(t)) return { route: "act", why: "question about the article" };
      if (/^what (is|are|was) (the|my|this) (headline|title|word count|reading time)\b/.test(t)) return { route: "act", why: "question about the article" };
      for (var i = 0; i < HELP_START.length; i++) if (HELP_START[i].test(t)) return { route: "help", why: "question" };
      if (/^(i|we) (want|need|would like|wanna|'d like)\b/.test(t)) return { route: "act", why: "wish" };
      if (ACT_VERB.test(t)) return { route: "act", why: "imperative" };
      if (/\?\s*$/.test(t)) return { route: "help", why: "question mark" };
      if (/\b(how (do|can|to|does)|where (is|are|do|can)|what (is|does|do))\b/.test(t)) return { route: "help", why: "question inside" };
      return { route: "act", why: "default" };
    }
    function helpQuery(text) {
      return norm(text).replace(/[?!.]+$/, "")
        .replace(/^(please\s+)?((can|could|would|will) you (please )?)?((tell|show|explain( to)?|teach) (me |us )?)?/, "")
        .replace(/^(how (do|can|could|should|would|does|did|to|is|are)( i| we| you| one| it)?|how|where (is|are|do|can|does|did)( i| we| you| the)?|where|what (is|are|does|do|did)( i| we| you| the)?|what|why (is|are|does|do|did|can't|won't|doesn't)?|why|which|can (i|we)|could (i|we)|is it possible to|is there (a way to|a|an|any)?|i (don't|do not|can't|cannot) (know how to|find|see|figure out how to|understand)|i (want|need|would like) to (know|learn|understand|find out) (how to )?|help( me)?( with| to)?|explain)\b\s*/, "")
        .replace(/^¿?\s*(cómo|como|dónde|donde|qué|cuál|cual|puedo|se puede)\s+/, "")
        .replace(/\b(button|thing|option|feature|please|exactly|actually|again|here|there)\b/g, " ").replace(/\s+/g, " ").trim() || norm(text);
    }
    function ow(s) { return String(s || "").toLowerCase().split(/[^a-z0-9À-ɏ]+/).filter(function (w) { return w.length > 2; }); }
    function near(a, b) {
      if (a === b) return true;
      if (a.length >= 4 && (b.indexOf(a) === 0 || a.indexOf(b) === 0) && Math.min(a.length, b.length) >= 4) return true;
      if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
      var d = 0, i = 0, j = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++d > 1) { if (d === 2 && a[i - 1] === b[j] && a[i] === b[j - 1]) { i++; j++; continue; } return false; }
        if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
      }
      return d + (a.length - i) + (b.length - j) <= 2;
    }
    var WEAKW = { add: 1, make: 1, use: 1, change: 1, set: 1, put: 1, create: 1, show: 1, see: 1, edit: 1, new: 1, turn: 1, get: 1, article: 1, the: 1, and: 1, for: 1, with: 1, does: 1 };
    var TROUBLE = /\b(not|n't|no|black|blank|empty|missing|slow|fail|fails|failed|error|wrong|broken|stuck|disappear|grey|gray|greyed|can't|cannot|why|allowed)\b/;
    // a few questions whose best article the word scores miss (the article must still be in the results)
    var PREFER = [[/\b(charts?|graphs?|bar chart|line chart|pie chart)\b/, "blocks-2d"], [/\bfix all( safe)?\b/, "layout-check"], [/\b(title|headline|cover|hero) (picture|image|photo|background)\b/, "title-card"],
      [/\b(languages?|spanish|español|espanol|castellano|idioma|lengua|french|français|portuguese|português|in english|lang)\b/, "article-language"],
      [/\b(downloads?|downloaded|zip)\b[^.?!]*\b(go|went|gone|find|saved|where|folder|next|share|send|upload)\b|\bwhere\b[^.?!]*\b(downloads?|zip|file|saved)\b|\bupload\b[^.?!]*\b(wordpress|website|site)\b/, "share-download"],
      [/\b(bigger|larger|smaller|tiny|small)\s+(text|font|letters|print|words)\b|\b(text|font) size\b|\breading glasses\b|\bzoom (in )?the (editor|studio)\b/, "text-size"],
      [/\b(methodology|how we did (this|it)|how we reported|how we got the (data|numbers))\b/, "methodology", 30],
      // P3: the chart editor's "This chart on its own" (chart page + embed), PNG / SVG, rounding
      [/\bcharts?\b[^.?!]*\b(on its own|alone|by itself|only|png|svg|image|picture|embed|iframe|round|rounded|14\.9k)\b|\b(embed|download|export)\b[^.?!]*\bcharts?\b/, "chart-data", 25]];
    // D4: things the studio can't do (yet): say so plainly, with the nearest way to get there
    var NOT_THERE = [
      [/\b(street|road|real|google|base|world|osm|openstreetmap|interactive) ?maps?\b|\bmaps?\b[^.?!]*\b(address|search|location|zoom in)\b/, "The studio has no street map of its own. Use a map picture you may publish (for example an OpenStreetMap screenshot with its credit), then add the numbered stops on it (Visuals › Map)."],
      [/\b(publish|post|send|upload|push)\b[^.?!]*\b(straight|directly|automatically)\b[^.?!]*\b(wordpress|cms|website|site)\b|\b(schedule|scheduled)\b[^.?!]*\bpublish/, "The studio can't publish straight into WordPress or schedule a post. Download the ZIP for your web person, then put the shortcode or embed code in your post (Publish › Embed)."],
      [/\b(iptc|exif|metadata)\b/, "The studio doesn't read the caption or credit stored inside a photo file yet. Type them in the picture’s Caption & credit."],
      [/\b(paywall|comments? section|reader comments|live ?blog|newsletter sign ?up)\b/, "The studio doesn't have that: it makes the article page itself. Your website adds paywalls, comments and sign-up forms around it."],
    ];
    function missing(text) {
      var t = norm(text);
      for (var i = 0; i < NOT_THERE.length; i++) if (NOT_THERE[i][0].test(t)) return NOT_THERE[i][1];
      return null;
    }
    function plainText(a) { return [a.title, a.summary].concat(a.steps || [], a.body || [], a.tips || [], a.keywords || []).join(" ").replace(/\*\*/g, "").replace(/\[\[[^|\]]*\|([^\]]*)\]\]/g, "$1").toLowerCase(); }
    function rerank(results, query) {
      var q = String(query || "").toLowerCase(), qw = ow(q).filter(function (w) { return !WEAKW[w]; }), trouble = TROUBLE.test(q);
      var phrase = qw.join(" ");
      return (results || []).slice(0, 10).map(function (r) {
        var a = r.article || r, s = r.score || 0, title = ow(a.title), txt = plainText(a);
        qw.forEach(function (w) { if (title.some(function (x) { return near(w, x); })) s += 8; });
        if (qw.length >= 2 && txt.indexOf(phrase) >= 0) s += 20;
        if (/^faq-/.test(a.id || "") && !trouble) s *= 0.55;
        PREFER.forEach(function (p) { if (p[1] === a.id && p[0].test(q)) s += p[2] || 15; });
        return { article: a, score: s };
      }).sort(function (x, y) { return y.score - x.score; });
    }
    // actions that replace or wipe the article need a request that clearly asks for it
    function destructive(name, args, text) {
      args = args || {};
      var t = norm(text), c = classify(text).route;
      if (name === "write_article" && args.mode !== "add") {
        if (c === "help") return { ask: "clarify", why: "a question, not a request to write" };
        var topic = writeTopic(text);
        if (!topic) return { ask: "topic", why: "no topic named" };
        var tw = ow(topic + " " + t), aw = ow(args.topic).filter(function (w) { return !WEAKW[w]; });
        if (aw.length && !aw.some(function (w) { return tw.some(function (x) { return near(w, x); }); })) return { ask: "topic", why: "the topic is not the user's" };
        return null;
      }
      if (name === "new_article") {
        if (c === "help") return { ask: "clarify", why: "a question" };
        return /\b(new|blank|empty|fresh) (blank |empty )?(article|story|project|one|page)\b|\bstart (afresh|over|again|from scratch|anew|fresh|a new)\b|\bclear (the|this|my) (article|page|story)\b|\bfrom scratch\b/.test(t) ? null : { ask: "clarify", why: "the request did not ask for an empty article" };
      }
      if (name === "apply_template") {
        if (c === "help") return { ask: "clarify", why: "a question" };
        return /\btemplates?\b/.test(t) ? null : { ask: "clarify", why: "no template asked for" };
      }
      return null;
    }
    return { classify: classify, writeTopic: writeTopic, destructive: destructive, rerank: rerank, helpQuery: helpQuery, norm: norm, missing: missing, articleish: function (t) { return ARTICLEISH.test(norm(t)); } };
  })();
  /* ── end intent router ── */

  /* ════════════════════ routing ════════════════════ */
  function route(text) {
    var t = String(text || "");
    // write / research first: "what is … according to Wikipedia?" is research, not a how-to question
    if (ROUTES.research.test(t) && !/\b(write|compose)\b[^.?!]*\b(article|story)\b/i.test(t)) return /\b(add|insert|put)\b/i.test(t) ? ["research", "text"] : ["research"];
    if (ROUTES.write.test(t)) return /\b(picture|illustrat|image|photo)/i.test(t) && !/\b(with|and) (illustrations|pictures|images)/i.test(t) ? ["write", "pictures"] : ["write"];
    if (/^\s*(how|where|what|why|can i|is there|do i|does)\b/i.test(t) && /\?\s*$/.test(t) && !/\b(you|please)\b/i.test(t)) return ["help"];
    var scores = Object.keys(ROUTES).map(function (k) { var m = t.match(new RegExp(ROUTES[k].source, "gi")); return { k: k, s: m ? m.length : 0 }; }).filter(function (x) { return x.s; });
    // "caption(s)" belongs to camera; "section N shorter" to text
    scores.sort(function (a, b) { return b.s - a.s; });
    var cats = scores.slice(0, 2).map(function (x) { return x.k; });
    if (/\bcaptions?\b/i.test(t) && cats.indexOf("camera") < 0) cats = ["camera"].concat(cats).slice(0, 2);
    if (/\b(shorter|longer|rewrite|summari[sz]e)\b/i.test(t) && cats.indexOf("text") < 0) cats = ["text"].concat(cats).slice(0, 2);
    return cats;
  }
  async function routeWithModel(text) {
    var names = Object.keys(CATS);
    var msg = [{ role: "system", content: "Classify the editing request into 1 or 2 categories. Categories:\n" + names.map(function (k) { return k + ": " + CATS[k]; }).join("\n") + "\nReply with the category names only, comma-separated." }, { role: "user", content: text }];
    var out = await IAS.ai.generate(msg, null, 12, {});
    var got = names.filter(function (k) { return new RegExp("\\b" + k + "\\b", "i").test(out); }).slice(0, 2);
    return got.length ? got : ["text", "structure"];
  }

  /* ════════════════════ agent loop ════════════════════ */
  var state = { busy: false, stop: false, history: [], panel: null, model: lsGet(LS_MODEL) === "e2b" ? "e2b" : "e4b", pending: null, lastInput: 0, turnSources: [] };
  function systemPrompt(cats) {
    var role = IAS.auth && IAS.auth.role ? IAS.auth.role : null;
    var p = "You are the assistant inside Interactive Article Studio, an editor for scroll-driven 3D articles. Do what the user asks by calling the tools. " +
      "Act only on the newest user message; earlier messages are context. If a request is a bit vague, pick the most likely meaning and do it ('the captions' = all captions; 'the intro' = the first text section after the title card; a new camera move = a new path unless the user names a section). After a check, explain the result in one or two plain sentences. Section numbers are the numbers in the outline (1 = title card). Use only the tools. If a request can't be done with them, say so in one short sentence and suggest the closest thing. " +
      "Don't ask the user to confirm: the studio asks before risky steps. Don't ask for details or prompts: act with sensible defaults (a general overview, about 800 words, the house style, the user's language; picture prompts are written for you). Ask a question only when the request is truly ambiguous AND acting could destroy work. " +
      "When the tools are done, reply with one short sentence saying what changed, then offer one short follow-up that fits what you just did (after writing: 'Want it longer, or with a timeline?'; after a lookup: 'Want me to add this to the article?'). " +
      "Questions about using the studio (how do I…, where is…, what does… do, why…) = explain; never change the article for a question. To write a new article or story about a topic the user names use write_article (mode add when the user says add); never invent a topic: if none is given, ask for it. 'Start afresh / over / new' = new_article (empty), never a template unless the user names one. You can't draw pictures: when asked for one, say the writer adds their own picture (click a picture in the preview, then Replace picture or Pick from library). " +
      "Never say something changed unless a tool did it. When you write article text keep the article's language and tone and never invent facts, names or numbers the user didn't give. To shorten or rewrite a section, first call get_section, then edit_section_text with the full new text." +
      (role ? " The user's role is " + role + "." : "") +
      (cats.indexOf("research") >= 0 ? " Research: you CAN look things up with the research tools (Wikipedia, Wikidata" + (IAS.web && IAS.web.providerConfigured() ? ", web search" : "") + "); never say you cannot browse. Use one or two lookups, then answer from the results only: give the exact number or words and the source URL. For 'fact-check X' use fact_check; for 'check Wikipedia' about the article use check_article_online. Never put web facts into the article unless the user asks." : "") +
      "\n\nArticle outline:\n" + outline(false);
    if (cats.indexOf("camera") >= 0) {
      p += "\n\nCamera paths:\n" + pathsText() + "\n\nScene objects (name at [x,y,z] ~size): " + (sceneObjectsText(70) || "(none)");
      var s = scroller(); if (s && s.currentRecordingIndex >= 0 && recs()[s.currentRecordingIndex]) p += "\nCurrent path: " + q(recs()[s.currentRecordingIndex].name);
    }
    if (cats.indexOf("look") >= 0) {
      var on = fxList().filter(function (e) { return e.on !== false; }).map(function (e) { return e.type; });
      p += "\n\nEffects on now: " + (on.join(", ") || "none") + ". Mood: " + ((IAS.cinema && IAS.cinema.moods.current()) || "none") + ". Brand: " + ((IAS.brand && IAS.brand.get() && IAS.brand.get().name) || "none") + ".";
    }
    return p;
  }
  function stopOn(out) { return /<\|tool_response>|<turn\|>/.test(out); }

  // D4: one plain message (and one "Set up AI (size)" button in the panel) instead of model names
  function modelSize() { try { return (IAS.ai && IAS.ai.models && IAS.ai.models[state.model] && IAS.ai.models[state.model].size) || (state.model === "e2b" ? "2.9 GB" : "4.9 GB"); } catch (e) { return ""; } }
  function setupError() {
    var e = new Error(navigator.gpu ? "To change your article for you, Ask needs the AI on this computer first: a one-time download of about " + modelSize() + ". Questions about how to use the studio work without it." :
      "This browser can't run the AI (it needs a recent Chrome or Edge on a computer). Questions about how to use the studio still work here.");
    e.setup = !!navigator.gpu;
    return e;
  }
  async function ensureModel(ui) {
    if (!navigator.gpu) throw setupError();
    if (!IAS.ai) throw new Error("The AI part of the studio is not loaded. Reload the page and try again.");
    if (IAS.ai.isBusy()) throw new Error("The draft dialog is using the AI model right now. Try again when it has finished.");
    if (IAS.ai.loaded() === state.model) return;
    ui.status("Loading the AI on this computer (" + (state.model === "e4b" ? "best quality" : "faster") + "; the first time takes a moment)…");
    try {
      await IAS.ai.loadText(state.model, function (pc) { ui.status("Loading the model… " + pc + "%", pc); });
    } catch (e) {
      if (e && e.code === "missing") throw setupError();
      throw e;
    }
  }

  // ui: {status(msg, pct), action(line), confirm(question) → Promise<bool>, text(t)}
  async function ask(text, opts, ui) {
    opts = opts || {};
    ui = ui || nullUi(opts);
    if (state.busy) return { ok: false, reply: "I'm still working on the last request." };
    state.busy = true; state.stop = false; state.lastText = text; state.helpCard = null;
    var t0 = performance.now(), actions = [], reply = "", label = "Ask: " + clip(text, 40), webOffReply = false, clarify = null, needSetup = false;
    // how-to / where / what / why questions are answered from Help, before any model or tool runs;
    // a bare "new article" asks first (opts.route = "help" | "act" forces a route: the clarify buttons)
    var intent = opts.route === "help" || opts.route === "act" ? opts.route : INTENT.classify(text).route;
    if (opts.model) state.model = opts.model === "e2b" ? "e2b" : "e4b";
    var H = IAS.history, from = null;
    try {
      var gone = INTENT.missing(text);
      if (gone && opts.route !== "act") { reply = gone; throw { quiet: true }; }
      if (intent === "help") { ui.status("Looking in Help…"); state.helpCard = await helpAnswer(text); reply = state.helpCard.reply; throw { quiet: true }; }
      if (intent === "clarify") { clarify = { text: text }; reply = "Do you want me to explain how, or do it?"; throw { quiet: true }; }
      if (IAS.auth && IAS.auth.can && !IAS.auth.can("editStory") && !IAS.auth.can("editScene")) ui.status("Your role can look and comment; I can preview and answer questions only.");
      await ensureModel(ui);
      var cats = route(text);
      if (!cats.length) { ui.status("Thinking which tools fit…"); cats = await routeWithModel(text); }
      state.turnSources = [];
      if (cats.indexOf("research") >= 0 && !webOn()) {
        cats = cats.filter(function (c) { return c !== "research"; });
        if (!cats.length) {
          var blocked = IAS.web && IAS.web.projectPolicy && IAS.web.projectPolicy() === "block";
          reply = blocked ? "Web lookups are switched off for this project, so I can't check Wikipedia here. A project editor can change that in 🌐 Web lookups." : "Web lookups are off — turn them on in 🌐 Web lookups to let me check Wikipedia. Only short queries are sent, and you see each one first.";
          webOffReply = true;
          throw { quiet: true };
        }
      }
      var tools = toolsFor(cats);
      var msgs = [{ role: "system", content: systemPrompt(cats) }];
      state.history.slice(-2).forEach(function (m) { msgs.push(m.role === "user" ? { role: "user", content: "(earlier request, already handled) " + m.content } : m); });
      msgs.push({ role: "user", content: text });
      try { if (H) { H.flush(); from = H.state().index; } } catch (e) {}
      var fixTries = 0, ended = false, wrote = false, attempted = false, nudged = false, trace = [];
      for (var step = 0; step < MAX_STEPS && !ended; step++) {
        if (state.stop) { reply = "Stopped."; break; }
        ui.status(step ? "Thinking about the next step…" : "Thinking…");
        if (!step && /^\s*(please\s+)?(can you\s+)?add (some |more |a few )?(ai )?(pictures|illustrations|images|drawings)( to (all|every|each)( of)?( the)? sections?)?( please)?\s*[.!?]?\s*$/i.test(text)) { reply = NO_PICS; break; }
        // "check Wikipedia" / "check the facts" with no claim = check the article's own facts (no model guess needed)
        var forced = step > 0 ? null
          : cats.indexOf("research") >= 0 && words(text) <= 5 && /^\s*(please\s+)?(check|verify|fact[- ]?check)\b/i.test(text) && !/\d/.test(text) && articleWords() > 0 ? "check_article_online"
          : null;
        var out = forced ? "<|tool_call>call:" + forced + "{}<tool_call|>" : await IAS.ai.generate(msgs, null, 700, { tools: tools, raw: true, stop: stopOn });
        if (state.stop) { reply = "Stopped."; break; }
        var calls = parseCalls(out);
        trace.push(out);
        if (!calls.length) {
          reply = cleanReply(out);
          // a reply that claims a change no tool made: nudge once
          // asking for details instead of acting (or answering a research question without looking): nudge once
          if (!attempted && !nudged && step < MAX_STEPS - 1 && (/\b(i need (more|a|some)|could you (please )?(provide|specify|tell|give)|please (provide|specify|tell me|give)|can you (provide|specify|give)|what (topics?|kind|type|sections?|quality)|which (topics?|sections?|pictures?|quality)|do you want me to|would you like|let me know)\b/i.test(reply) || (cats.indexOf("research") >= 0 && !trace.slice(0, -1).some(function (o) { return CALL_RE.test(o) || (CALL_RE.lastIndex = 0); }) && step === 0))) {
            nudged = true;
            msgs.push({ role: "assistant", content: reply });
            msgs.push({ role: "user", content: cats.indexOf("research") >= 0 && step === 0 ? "(Studio note: look it up with a research tool now, then answer with the source URL.)" : "(Studio note: don't ask me; pick sensible defaults and call the tool now.)" });
            reply = "";
            continue;
          }
          if (!attempted && !nudged && step < MAX_STEPS - 1 && cats.some(function (c) { return c !== "help" && c !== "checks" && c !== "research"; }) && /\b(has been|have been|was|were|is now|are now|done|added|changed|moved|removed|deleted|shortened|updated|replaced|will)\b/i.test(reply)) {
            nudged = true;
            msgs.push({ role: "assistant", content: reply });
            msgs.push({ role: "user", content: "(Studio note: no tool changed anything yet. Call the tool that makes the change now, or say plainly why you can't.)" });
            reply = "";
            continue;
          }
          break;
        }
        var tc = calls.map(function (c, k) { return { id: "c" + step + "_" + k, type: "function", function: { name: c.name, arguments: c.args || {} } }; });
        msgs.push({ role: "assistant", content: "", tool_calls: tc });
        var bad = false;
        for (var k = 0; k < calls.length; k++) {
          var c = calls[k], A = byName(c.name), res = null;
          if (A && !A.read) attempted = true;
          if (!A) res = fail("There is no tool called " + c.name + ".");
          else if (!allowed(A)) res = fail("Your account role can't do that (" + A.need + ").");
          else if (c.error) res = fail(c.error);
          else {
            var args = null; // (reset every call)
            try { args = validate(A, c.args); } catch (e) { res = fail("Bad arguments: " + e.message + ". Fix them and call " + A.name + " again."); }
            // replace / wipe the article only when the newest request clearly asks for it (never on a question or an invented topic)
            var guard = args ? INTENT.destructive(A.name, args, text) : null;
            if (guard) {
              actions.push({ name: A.name, ok: false, summary: "Not done: " + guard.why });
              if (guard.ask === "topic") reply = "What should the article be about? Say, for example, “write an article about Tashkent”. I didn't change anything.";
              else { clarify = { text: text }; reply = "Do you want me to explain how, or do it? I didn't change anything."; }
              ended = true; break;
            }
            if (args) {
              var risky = typeof A.risky === "function" ? !!A.risky(args) : !!A.risky;
              if (risky && !opts.autoConfirm) {
                var question = (A.confirm && A.confirm(args)) || "Run " + A.name + "?";
                ui.status("Waiting for your answer…");
                var yes = await ui.confirm(question);
                if (!yes) { res = fail("The user said no. Don't do it."); actions.push({ name: A.name, ok: false, summary: "Not done: " + question.replace(/\?$/, "") + " (you said no)" }); ui.action(actions[actions.length - 1]); msgs.push({ role: "tool", tool_call_id: tc[k].id, name: c.name, content: JSON.stringify(res) }); reply = "OK, I left it as it was."; ended = true; break; }
              } else if (risky && opts.autoConfirm === "no") { res = fail("The user said no."); }
              if (!res) {
                ui.status("Running " + A.name.replace(/_/g, " ") + "…");
                try { res = await A.run(args, { status: ui.status, choose: ui.choose }); } catch (e) { res = fail(e && e.message ? e.message : String(e)); }
              }
            }
          }
          if (!res.ok) bad = true;
          var line = { name: c.name, args: c.args, ok: !!res.ok, summary: res.ok ? res.summary : res.error, read: !!(A && A.read) };
          if (res.ok && (!(A && A.read) || A.show)) { actions.push(line); ui.action(line); }
          else if (!res.ok) actions.push(line);
          msgs.push({ role: "tool", tool_call_id: tc[k].id, name: c.name, content: JSON.stringify(res).slice(0, 3000) });
          if (res.ok && A && !A.read) wrote = true;
          if (res.ok && A && A.final) ended = true;
        }
        if (ended) break;
        if (bad) {
          fixTries++;
          if (fixTries > 1) { var last = actions.filter(function (x) { return !x.ok; }).pop(); reply = "I couldn't do that: " + String(last ? last.summary : "the request didn't fit the studio tools").replace(/\.+$/, "") + "."; break; }
        }
      }
      if (state.helpCard) reply = state.helpCard.reply; // the model chose explain
      if (!reply) {
        var done = actions.filter(function (x) { return x.ok; });
        reply = done.length > 2 ? shortSummary(done) : done.length ? done.map(function (x) { return x.summary; }).join(". ").replace(/\.\./g, ".") + (/[.?!]$/.test(done[done.length - 1].summary) ? "" : ".") : "Done.";
      }
    } catch (e) {
      if (!(e && e.quiet)) { if (!(e && e.setup != null)) console.warn("[IAS.assistant]", e); reply = (e && e.message) || "Something went wrong."; if (e && e.setup) needSetup = true; }
      // QA 2026-11-28 (D4): no AI here, but Help knows the nearest way ("translate my article" → Article language)
      if (e && e.setup != null && !state.helpCard) {
        try { var hc = await helpAnswer(text); if (hc && hc.article) { reply += "\nWhat you can do now, from Help: " + hc.lead; state.helpCard = Object.assign({}, hc, { lead: reply, reply: reply }); } } catch (e2) {}
      }
    } finally {
      state.busy = false;
    }
    // research answers always carry their source, even when the small model forgets the URL
    if (state.turnSources.length && !/https?:\/\//.test(reply) && actions.some(function (x) { return x.read && x.ok; })) reply += "\nSource: " + state.turnSources[state.turnSources.length - 1].url + " (retrieved " + new Date().toISOString().slice(0, 10) + ")";
    var okActs = actions.filter(function (x) { return x.ok && !x.read; });
    var undoIndex = null;
    if (H && from != null && okActs.length) {
      try { H.capture(label); H.squash(from, label); undoIndex = H.state().index; } catch (e) {}
      // late captures (debounced change detection) are folded into the same step
      var mark = Date.now();
      [900, 2000].forEach(function (ms) { setTimeout(function () { try { if (state.lastInput < mark && !state.busy) { H.capture(label); if (H.state().index > undoIndex) H.squash(from, label); } } catch (e) {} }, ms); });
    }
    state.history.push({ role: "user", content: text }, { role: "assistant", content: clip(reply, 300) });
    if (state.history.length > 8) state.history = state.history.slice(-8);
    var ms = Math.round(performance.now() - t0);
    var res2 = { text: text, help: state.helpCard || null, clarify: clarify, route: intent, setup: needSetup ? { size: modelSize() } : null, ok: okActs.length > 0 || !actions.length, webOff: webOffReply, sources: state.turnSources.slice(), reply: reply, actions: actions, trace: typeof trace !== "undefined" ? trace : [], ms: ms, label: okActs.length ? label : null, undoIndex: undoIndex, model: state.model };
    try { console.info("[IAS.assistant]", state.model, ms + " ms", JSON.stringify(text), "→", actions.map(function (a) { return (a.ok ? "✓ " : "✗ ") + a.name; }).join(", "), "|", reply); } catch (e) {}
    return res2;
  }
  function nullUi(opts) { var yes = opts.autoConfirm === true || opts.autoConfirm === "yes"; return { status: function () {}, action: function () {}, confirm: function () { return Promise.resolve(yes); }, choose: function () { return Promise.resolve(yes ? "session" : "cancel"); } }; }
  // one readable sentence for many actions ("Added 3 text sections and 2 pictures"); the list is under Details
  var VERB = { add_text_section: ["Added", "text section"], add_quote: ["Added", "quote"], add_stats: ["Added", "numbers section"], add_chapter: ["Added", "chapter"], add_timeline: ["Added", "timeline"], edit_section_text: ["Edited", "section"], set_section_animation: ["Animated", "section"], highlight_text: ["Highlighted", "phrase"], count_up_number: ["Made", "count-up number"], add_caption: ["Added", "caption"], edit_caption: ["Edited", "caption"], move_section: ["Moved", "section"], delete_section: ["Deleted", "section"], add_effect: ["Added", "effect"], search_wikipedia: ["Looked up", "Wikipedia search"], get_wikipedia_article: ["Read", "Wikipedia article"], fact_check: ["Checked", "claim"] };
  function shortSummary(done) {
    var counts = {}, order = [];
    done.forEach(function (x) { var k = VERB[x.name] ? x.name : "other"; if (!counts[k]) { counts[k] = 0; order.push(k); } counts[k]++; });
    var parts = order.map(function (k) { var n = counts[k]; if (k === "other") return n + " other change" + (n > 1 ? "s" : ""); var v = VERB[k]; return v[0].toLowerCase() + " " + (n > 1 ? n + " " + v[1] + "s" : "a " + v[1]); });
    var t = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
    return t.charAt(0).toUpperCase() + t.slice(1) + " (" + done.length + " steps, see Details).";
  }

  // run one action directly (tests / other modules): validated, one undo step
  async function runAction(name, args) {
    var A = byName(name);
    if (!A) return fail("No action " + name);
    if (!allowed(A)) return fail("Not allowed for this role");
    var H = IAS.history, from = null;
    try { H.flush(); from = H.state().index; } catch (e) {}
    var res;
    try { res = await A.run(validate(A, args), { status: function () {} }); } catch (e) { res = fail(e.message); }
    if (res.ok && H && from != null) try { H.capture("Assistant: " + name); H.squash(from, "Assistant: " + name); } catch (e) {}
    return res;
  }

  /* ════════════════════ UI ════════════════════ */
  var CSS =
    ".ias-as{position:fixed;z-index:10040;width:380px;max-width:calc(100vw - 24px);height:min(560px,calc(100dvh - 90px));display:flex;flex-direction:column;background:var(--paper,#F4EFE6);color:var(--ink,#1B1A17);border:1px solid var(--rule-strong,#cfc6b6);border-radius:12px;box-shadow:0 14px 44px rgba(27,26,23,.28);font:14px/1.45 'Inter Tight',Helvetica,Arial,sans-serif}" +
    ".ias-as[hidden]{display:none}" +
    ".ias-as.is-dock-right{right:0!important;left:auto!important;top:56px!important;bottom:0;height:auto;border-radius:12px 0 0 0}.ias-as.is-dock-left{left:0!important;right:auto!important;top:56px!important;bottom:0;height:auto;border-radius:0 12px 0 0}" +
    ".ias-as-head{display:flex;align-items:center;gap:6px;padding:8px 8px 8px 12px;border-bottom:1px solid var(--rule,#ddd4c4);cursor:move;user-select:none;touch-action:none}" +
    ".ias-as-head h2{margin:0;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:600 15px/1.2 Georgia,serif}" +
    ".ias-as-head select{height:28px;border:1px solid var(--rule-strong,#cfc6b6);border-radius:6px;background:var(--surface,#fffdf8);color:inherit;font:12px/1 inherit;max-width:118px}" +
    ".ias-as-ib{min-width:28px;height:28px;border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;font-size:15px;line-height:1}" +
    ".ias-as-ib:hover{background:var(--paper-2,#e9e1d3)}" +
    ".ias-as-log{flex:1;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px}" +
    ".ias-as-msg{max-width:92%;padding:8px 10px;border-radius:10px;white-space:pre-wrap;word-wrap:break-word}" +
    ".ias-as-msg.u{align-self:flex-end;background:var(--ink,#1B1A17);color:var(--paper,#F4EFE6);border-bottom-right-radius:3px}" +
    ".ias-as-msg.a{align-self:flex-start;background:var(--surface,#fffdf8);border:1px solid var(--rule,#e2d9c9);border-bottom-left-radius:3px}" +
    ".ias-as-msg.hint{align-self:stretch;max-width:none;background:transparent;color:var(--text-muted,#5b564d);font-size:13px;padding:0 2px}" +
    ".ias-as-acts{list-style:none;margin:6px 0 0;padding:0;font-size:12.5px;color:var(--text-2,#3e3a33)}" +
    ".ias-as-acts li{padding:2px 0 2px 18px;position:relative}.ias-as-acts li:before{content:'✓';position:absolute;left:2px;color:var(--accent-2,#2E8C99);font-weight:700}.ias-as-acts li.no:before{content:'✗';color:#D6452F}" +
    ".ias-as-meta{display:flex;gap:10px;align-items:center;margin-top:6px;font-size:11.5px;color:var(--text-muted,#7a7368)}" +
    ".ias-as-link{border:0;background:none;padding:0;color:var(--accent-2,#2E8C99);text-decoration:underline;cursor:pointer;font:inherit}" +
    ".ias-as-confirm{display:flex;gap:8px;margin-top:8px}.ias-as-confirm button{min-height:32px;padding:0 14px;border-radius:6px;border:1px solid var(--ink,#1B1A17);background:var(--surface,#fffdf8);color:var(--ink,#1B1A17);cursor:pointer;font-weight:600}" +
    ".ias-as-confirm button.yes{background:#D6452F;border-color:#D6452F;color:#fff}" +
    ".ias-as-chips{display:flex;flex-wrap:wrap;gap:6px;padding:6px 12px 0}" +
    ".ias-as-chip{border:1px solid var(--rule-strong,#cfc6b6);background:var(--surface,#fffdf8);color:inherit;border-radius:14px;padding:3px 10px;font-size:12.5px;cursor:pointer}.ias-as-chip:hover{border-color:var(--accent-2,#2E8C99)}" +
    ".ias-as-status{min-height:18px;padding:4px 12px 0;font-size:12px;color:var(--text-muted,#5b564d);display:flex;align-items:center;gap:8px}" +
    ".ias-as-status i{display:block;height:3px;background:var(--accent-2,#2E8C99);border-radius:2px;transition:width .2s}" +
    ".ias-as-form{display:flex;gap:6px;padding:8px 12px 12px;align-items:flex-end}" +
    ".ias-as-form textarea{flex:1;min-height:40px;max-height:120px;resize:none;border:1px solid var(--rule-strong,#cfc6b6);border-radius:8px;padding:8px 10px;font:14px/1.4 inherit;background:var(--surface,#fffdf8);color:inherit;box-sizing:border-box}" +
    ".ias-as-send{min-height:40px;padding:0 14px;border:0;border-radius:8px;background:#D6452F;color:#fff;font-weight:600;cursor:pointer}.ias-as-send.stop{background:var(--ink,#1B1A17);color:var(--paper,#fff)}" +
    ".ias-as :focus-visible{outline:2px solid var(--accent-2,#2E8C99);outline-offset:2px}" +
    "#ias-ask-btn{display:inline-flex;align-items:center;gap:5px}" +
    ".ias-as-web{margin:0 12px;padding:5px 8px;border-radius:6px;background:var(--paper-2,#e9f3f4);color:var(--accent-2-ink,#1f6a74);font-size:12px}.ias-as-web[hidden]{display:none}" +
    ".ias-as-ib.on{background:var(--paper-2,#e9f3f4);color:var(--accent-2-ink,#1f6a74)}" +
    ".ias-as-det{margin-top:6px;font-size:12.5px;color:var(--text-2,#3e3a33)}.ias-as-det summary{cursor:pointer;color:var(--accent-2,#2E8C99)}" +
    ".ias-as-choose{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.ias-as-choose button{min-height:30px;padding:0 10px;border-radius:6px;border:1px solid var(--ink,#1B1A17);background:var(--surface,#fffdf8);color:var(--ink,#1B1A17);cursor:pointer;font-weight:600;font-size:12.5px}.ias-as-choose button.yes{background:var(--accent-2,#2E8C99);border-color:var(--accent-2,#2E8C99);color:#fff}" +
    ".ias-as-warn{margin-top:6px;padding:6px 8px;border-radius:6px;background:var(--danger-soft,#fbe9e5);color:var(--danger-ink,#7a2416);font-size:12.5px}" +
    ".ias-as-src{margin-top:6px;font-size:12px}.ias-as-src a{color:var(--accent-2-ink,#1f6a74);word-break:break-all}" +
    ".ias-as-chip.reset{border-style:dashed}" +
    ".ias-as-steps{margin:6px 0 0;padding-left:20px;white-space:normal}.ias-as-steps li{margin:2px 0}" +
    ".ias-as-head{flex-wrap:wrap}.ias-as-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:4px 12px;border-bottom:1px solid var(--rule,#ddd4c4);font-size:12px;color:var(--text-muted,#5b564d)}" +
    ".ias-as-tools select{height:26px;border:1px solid var(--rule-strong,#cfc6b6);border-radius:6px;background:var(--surface,#fffdf8);color:inherit;font:12px/1 inherit;max-width:100%;min-width:0;flex:1 1 150px}.ias-as-tools .sp{flex:1 1 0}.ias-as-tools select.ias-as-model{flex:0 0 auto;width:auto}.ias-as-head h2{flex:1 0 auto}" +
    ".ias-as-grip{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 50%,#bfb6a6 50%,#bfb6a6 58%,transparent 58%,transparent 70%,#bfb6a6 70%,#bfb6a6 78%,transparent 78%);border-bottom-right-radius:12px}" +
    ".ias-as-edge{position:absolute;top:0;bottom:0;width:8px;cursor:ew-resize;touch-action:none;display:none}.ias-as.is-dock-right .ias-as-edge{display:block;left:-4px}.ias-as.is-dock-left .ias-as-edge{display:block;right:-4px}" +
    ".ias-as.is-dock-left .ias-as-grip,.ias-as.is-dock-right .ias-as-grip,.ias-as.is-expanded .ias-as-grip{display:none}" +
    ".ias-as.is-expanded{left:15vw!important;top:12vh!important;width:70vw!important;height:76vh!important;max-width:none}" +
    ".ias-as-form textarea{min-width:0}.ias-as-log{min-height:60px}.ias-as{overflow:hidden;min-width:340px;min-height:280px}.ias-as-head,.ias-as-tools{flex-wrap:nowrap!important;min-width:0}.ias-as-head>*:not(#ias-as-title):not(.ias-as-title),.ias-as-tools>button{flex:none}#ias-as-title,.ias-as-title{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.ias-as-tools select{flex:1 1 0;min-width:0;width:auto;text-overflow:ellipsis}.ias-as>*:not(.ias-as-log){flex-shrink:0}" +
    ".ias-as-chips{display:none!important}" + // suggestions removed (owner's choice, 2026-11-21); the row stays in the DOM only for old references
    ".ias-as-chips-off{flex-wrap:wrap;overflow:visible;padding-bottom:4px;flex:none}.ias-as-chip{flex:none;white-space:nowrap}" + // wrap, never a scroller
    ".ias-as-web{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}.ias-as.is-expanded .ias-as-web{white-space:normal}" +
    "@media (max-width:600px){.ias-as{left:6px!important;right:6px!important;width:auto!important;top:auto!important;bottom:6px!important}.ias-as-grip,.ias-as-edge{display:none!important}}";
  var CHIPS = ["Make the intro shorter", "Add a quote", "Show on phone", "Make the headline clearer", ["Slow fly-over, end close up", "Fly slowly over the scene and end close on the main object"], "Put the captions on the left"];

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { var v = attrs[k]; if (v == null || v === false) return; if (k === "text") e.textContent = v; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  var ui = null;
  function build() {
    if (ui) return ui;
    if (!document.getElementById("ias-as-css")) { var st = document.createElement("style"); st.id = "ias-as-css"; st.textContent = CSS; document.head.appendChild(st); }
    var model = h("select", { "aria-label": "AI model" }, [h("option", { value: "e4b", text: "Best quality, slower" }), h("option", { value: "e2b", text: "Faster, good quality" })]);
    model.value = state.model;
    model.addEventListener("change", function () { state.model = model.value; lsSet(LS_MODEL, model.value); });
    var log = h("div", { class: "ias-as-log", role: "log", "aria-live": "polite", "aria-relevant": "additions", tabindex: "0", "aria-label": "Conversation" });
    var statusText = h("span", { text: "" }), bar = h("i", { style: "width:0" }), barWrap = h("span", { style: "flex:0 0 70px;background:#e2d9c9;border-radius:2px;display:none" }, [bar]);
    var status = h("div", { class: "ias-as-status", role: "status", "aria-live": "polite" }, [statusText, barWrap]);
    var input = h("textarea", { rows: "1", placeholder: "Ask the studio… e.g. “Move the timeline to the end”", "aria-label": "Your request" });
    var send = h("button", { type: "button", class: "ias-as-send", text: "Send" });
    var chips = h("div", { class: "ias-as-chips", role: "group", "aria-label": "Suggestions" }, CHIPS.map(function (c) { var label = Array.isArray(c) ? c[0] : c, ask = Array.isArray(c) ? c[1] : c; return h("button", { type: "button", class: "ias-as-chip", text: label, title: ask, onclick: function () { input.value = ask; submit(); } }); }));
    var title = h("h2", { id: "ias-as-title", text: "✨ Ask the studio" });
    var dockL = h("button", { type: "button", class: "ias-as-ib", title: "Dock left", "aria-label": "Dock the panel on the left", text: "⇤" });
    var dockR = h("button", { type: "button", class: "ias-as-ib", title: "Dock right", "aria-label": "Dock the panel on the right", text: "⇥" });
    var close = h("button", { type: "button", class: "ias-as-ib", title: "Close (Esc)", "aria-label": "Close Ask the studio", text: "✕" });
    var webBtn = h("button", { type: "button", class: "ias-as-ib", title: "Web lookups (Wikipedia, search): off", "aria-label": "Web lookups settings", text: "🌐" });
    var clearBtn = h("button", { type: "button", class: "ias-as-ib", title: "Clear chat", "aria-label": "Clear chat", text: "🗑" });
    var head = h("div", { class: "ias-as-head" }, [title, webBtn, clearBtn, dockL, dockR, close]); // model select lives in the tools row so the title has room
    // second row: text model + size controls; wraps at small sizes
    var smaller = h("button", { type: "button", class: "ias-as-ib", title: "Smaller (Alt+Shift+←/↑)", "aria-label": "Make the panel smaller", text: "−" });
    var bigger = h("button", { type: "button", class: "ias-as-ib", title: "Bigger (Alt+Shift+→/↓)", "aria-label": "Make the panel bigger", text: "+" });
    var expand = h("button", { type: "button", class: "ias-as-ib", title: "Expand for reading", "aria-label": "Expand the panel", "aria-pressed": "false", text: "⤢" });
    model.className = "ias-as-model"; model.title = "Which AI answers your requests. Details: Best = Gemma 4 E4B, Faster = Gemma 4 E2B (both run on this computer).";
    var tools = h("div", { class: "ias-as-tools" }, [model, h("span", { class: "sp" }), smaller, bigger, expand]);
    var webLine = h("div", { class: "ias-as-web", role: "note", hidden: true });
    var grip = h("div", { class: "ias-as-grip", title: "Drag to resize", "aria-hidden": "true" }), edge = h("div", { class: "ias-as-edge", title: "Drag to resize", "aria-hidden": "true" });
    var root = h("section", { class: "ias-as ias-safety-ui", role: "dialog", "aria-modal": "false", "aria-labelledby": "ias-as-title", hidden: true }, [head, tools, log, chips, webLine, status, h("div", { class: "ias-as-form" }, [input, send]), grip, edge]);
    document.body.appendChild(root);
    ui = { root: root, log: log, input: input, send: send, status: statusText, bar: bar, barWrap: barWrap, chips: chips, model: model, webLine: webLine, webBtn: webBtn };
    // "New topic": forget the conversation context, keep the screen
    chips.appendChild(h("button", { type: "button", class: "ias-as-chip reset", text: "New topic", title: "Forget earlier requests (the chat stays on screen)", onclick: function () { state.history = []; hint("New topic: I've forgotten the earlier requests."); ui.log.scrollTop = ui.log.scrollHeight; } }));
    function syncWeb() {
      var on = webOn();
      webBtn.classList.toggle("on", on);
      webBtn.title = "Web lookups (Wikipedia, search): " + (on ? "on" : "off");
      webLine.hidden = !on;
      webLine.textContent = on ? "🌐 " + IAS.web.notice() : "";
      webLine.title = webLine.textContent;
    }
    syncWeb();
    window.addEventListener("ias:web-settings", syncWeb);
    webBtn.addEventListener("click", function () { if (IAS.web) IAS.web.openSettings(); else setStatus("Web lookups are not available in this build."); });
    clearBtn.addEventListener("click", function () {
      if (state.busy || ui.log.querySelector(".ias-as-clear")) return;
      var box = h("div", { class: "ias-as-msg a ias-as-clear", role: "group", "aria-label": "Clear the chat?" }, [h("div", { text: "Clear this conversation? Your article stays as it is.", style: "font-weight:600" })]);
      var row = h("div", { class: "ias-as-confirm" });
      var yes = h("button", { type: "button", class: "yes", text: "Clear" }), no = h("button", { type: "button", text: "Keep" });
      yes.addEventListener("click", function () { ui.log.innerHTML = ""; state.history = []; try { IAS.web && IAS.web.resetSession(); } catch (e) {} welcome(); ui.input.focus(); });
      no.addEventListener("click", function () { box.remove(); ui.input.focus(); });
      row.appendChild(yes); row.appendChild(no); box.appendChild(row);
      ui.log.appendChild(box); ui.log.scrollTop = ui.log.scrollHeight;
      setTimeout(function () { no.focus(); }, 20);
    });

    // position / docking (saved)
    var pos = {}; try { pos = JSON.parse(lsGet(LS_POS) || "{}"); } catch (e) {}
    // size (saved with the position): never smaller than what its rows need (header, tools,
    // suggestions, notices and the request box all stay inside the panel, plus ≥ 80 px of chat),
    // max the viewport minus a margin; docked = width only
    var LOG_MIN = 80;
    // width: a fixed floor; the header and tools rows wrap instead of overflowing (CSS below),
    // and fitHeight() grows the height to fit any wrapped rows
    function needW() { return 340; }
    function needH() {
      var sum = 2; // borders
      Array.prototype.forEach.call(root.children, function (c) {
        if (c === log || c === grip || c === edge || c.offsetParent === null) return;
        var cs = getComputedStyle(c);
        if (cs.position === "absolute" || cs.position === "fixed") return;
        sum += c.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
      });
      return Math.ceil(sum + LOG_MIN);
    }
    function clampW(w) { return Math.round(Math.max(Math.min(needW(), innerWidth - 16), Math.min(innerWidth - 16, w))); }
    function clampH(v) { return Math.round(Math.max(Math.min(Math.max(280, needH()), innerHeight - 64), Math.min(innerHeight - 64, v))); }
    // after the width changes the suggestions may wrap onto more rows: grow the height to fit
    function fitHeight() {
      if (pos.dock || pos.expanded || root.hidden) return;
      var need = Math.min(Math.max(280, needH()), innerHeight - 64);
      if (root.getBoundingClientRect().height < need - 1) root.style.height = need + "px";
    }
    function place() {
      root.classList.toggle("is-dock-left", pos.dock === "left");
      root.classList.toggle("is-dock-right", pos.dock === "right");
      root.classList.toggle("is-expanded", !!pos.expanded);
      expand.setAttribute("aria-pressed", pos.expanded ? "true" : "false");
      expand.title = pos.expanded ? "Back to normal size" : "Expand for reading";
      root.style.width = pos.w ? clampW(pos.w) + "px" : "";
      root.style.height = pos.h && !pos.dock ? clampH(pos.h) + "px" : "";
      if (!pos.dock) {
        var w = root.offsetWidth || 380;
        root.style.left = (pos.x != null ? Math.max(0, Math.min(innerWidth - 120, pos.x)) : innerWidth - w - 20) + "px";
        root.style.top = (pos.y != null ? Math.max(48, Math.min(innerHeight - 80, pos.y)) : 70) + "px";
      }
      fitHeight();
    }
    function savePos() { lsSet(LS_POS, JSON.stringify(pos)); }
    place();
    window.addEventListener("resize", place);
    dockL.addEventListener("click", function () { pos.dock = pos.dock === "left" ? null : "left"; pos.expanded = false; savePos(); place(); });
    dockR.addEventListener("click", function () { pos.dock = pos.dock === "right" ? null : "right"; pos.expanded = false; savePos(); place(); });
    expand.addEventListener("click", function () { pos.expanded = !pos.expanded; if (pos.expanded) pos.dock = null; savePos(); place(); });
    function resizeBy(dw, dh) {
      var r = root.getBoundingClientRect();
      pos.expanded = false;
      pos.w = clampW(r.width + dw);
      if (!pos.dock) pos.h = clampH(r.height + dh);
      if (!pos.dock && pos.x != null) pos.x = Math.min(pos.x, innerWidth - pos.w - 4);
      savePos(); place();
    }
    smaller.addEventListener("click", function () { resizeBy(-60, -60); });
    bigger.addEventListener("click", function () { resizeBy(60, 60); });
    function dragResize(e, mode) {
      e.preventDefault(); e.stopPropagation();
      var r = root.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, el = e.currentTarget;
      if (!pos.dock && pos.x == null) { pos.x = r.left; pos.y = r.top; }
      pos.expanded = false; place();
      el.setPointerCapture(e.pointerId);
      function mv(ev) {
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (mode === "edge") pos.w = clampW(r.width + (pos.dock === "right" ? -dx : dx));
        else { pos.w = clampW(r.width + dx); pos.h = clampH(r.height + dy); }
        place();
      }
      function up() { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); savePos(); }
      el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    }
    grip.addEventListener("pointerdown", function (e) { dragResize(e, "corner"); });
    edge.addEventListener("pointerdown", function (e) { dragResize(e, "edge"); });
    head.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, select")) return;
      var r = root.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      pos.dock = null; pos.expanded = false; place();
      head.setPointerCapture(e.pointerId);
      function mv(ev) { pos.x = ev.clientX - dx; pos.y = ev.clientY - dy; place(); }
      function up() { head.removeEventListener("pointermove", mv); head.removeEventListener("pointerup", up); savePos(); }
      head.addEventListener("pointermove", mv); head.addEventListener("pointerup", up);
    });
    close.addEventListener("click", closePanel);
    root.addEventListener("keydown", function (e) {
      e.stopPropagation(); // editor shortcuts (W/E/R, Delete, Space…) stay out while typing here
      if (e.key === "Escape") { e.preventDefault(); if (state.busy) stop(); else closePanel(); }
      // keyboard resizing: Alt+Shift+Arrows
      if (e.altKey && e.shiftKey && /^Arrow/.test(e.key)) {
        e.preventDefault();
        var st = 40;
        resizeBy(e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0, e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0);
        setStatus("Panel size " + Math.round(root.offsetWidth) + " × " + Math.round(root.offsetHeight));
      }
    });
    // Nothing in the panel may navigate the studio away: links open in a new tab
    // (http/https only); a drop that isn't on the text box is cancelled.
    root.addEventListener("click", function (e) {
      var l = e.target && e.target.closest && e.target.closest("a[href]");
      if (!l || !root.contains(l)) return;
      var href = l.getAttribute("href");
      if (href && href.charAt(0) === "#") return;
      e.preventDefault();
      var u = safeUrl(href);
      if (u) { try { window.open(u, "_blank", "noopener,noreferrer"); } catch (er) {} }
    });
    root.addEventListener("dragover", function (e) { if (e.target !== input) e.preventDefault(); });
    root.addEventListener("drop", function (e) { if (e.target !== input) e.preventDefault(); });
    input.addEventListener("keydown", function () { state.lastType = Date.now(); }, true);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
    input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(120, input.scrollHeight) + "px"; });
    send.addEventListener("click", function () { if (state.busy) stop(); else submit(); });
    welcome();
    return ui;
  }
  function welcome() {
    hint("Tell me what to change in plain words — write a whole article, text, sections, the look, camera moves, captions, preview. I run on this computer; nothing is sent anywhere" + (webOn() ? " except the web lookups you approve (🌐)" : "") + ". Each request is one undo step (Ctrl/⌘+Z).");
    if (IAS.auth && IAS.auth.can && !IAS.auth.can("editStory") && !IAS.auth.can("editScene")) hint("Your role can look and comment, so I can only preview and answer questions here.");
    // D4: say up front what works on this device (no model jargon)
    if (!navigator.gpu) hint("On this device I answer questions about using the studio (from Help). Changing the article for you needs the AI, which runs on a computer with a recent Chrome or Edge.");
    else if (IAS.ai && IAS.ai.hasModel) {
      Promise.resolve(IAS.ai.hasModel(state.model)).then(function (ok) {
        if (ok || !ui) return;
        var m = h("div", { class: "ias-as-msg hint" }, [h("div", { text: "Questions about using the studio work now. To change your article for you, I need the AI on this computer first (one-time download, about " + modelSize() + ")." })]);
        m.appendChild(h("div", { class: "ias-as-confirm" }, [h("button", { type: "button", class: "yes", text: "Set up AI (" + modelSize() + ")", onclick: function () { try { IAS.draft && IAS.draft.open && IAS.draft.open(); } catch (e) {} } })]));
        ui.log.appendChild(m);
      }, function () {});
    }
  }
  function hint(t) { var m = h("div", { class: "ias-as-msg hint", text: t }); ui.log.appendChild(m); }
  function bubble(cls, text) { var m = h("div", { class: "ias-as-msg " + cls }); if (text) m.appendChild(h("div", { text: text })); ui.log.appendChild(m); ui.log.scrollTop = ui.log.scrollHeight; return m; }
  function setStatus(msg, pct) {
    if (!ui) return;
    ui.status.textContent = msg || "";
    if (pct != null && isFinite(pct)) { ui.barWrap.style.display = "block"; ui.bar.style.width = Math.max(2, Math.min(100, pct)) + "%"; } else ui.barWrap.style.display = "none";
  }
  function setBusy(b) {
    ui.send.textContent = b ? "Stop" : "Send";
    ui.send.classList.toggle("stop", b);
    ui.send.setAttribute("aria-label", b ? "Stop" : "Send");
    ui.input.disabled = false;
    ui.model.disabled = b;
    Array.prototype.forEach.call(ui.chips.children, function (c) { c.disabled = b; });
  }
  // Focus a just-shown answer button, but never while the person is still typing
  // in the box: their next Space/Enter would press it (and later keys would hit
  // the editor's shortcuts once the button is gone).
  function focusSoon(btn) {
    setTimeout(function () {
      if (document.activeElement === ui.input && Date.now() - (state.lastType || 0) < 2000) return;
      btn.focus();
    }, 30);
  }
  function stop() { state.stop = true; try { IAS.ai && IAS.ai.interrupt(); } catch (e) {} setStatus("Stopping…"); }
  // submit(): the text box; submit(text, route): a button (clarify / Do it for me) re-asks with a fixed route
  async function submit(forText, route) {
    var typed = typeof forText !== "string";
    var text = typed ? ui.input.value.trim() : forText;
    if (!text || state.busy) return;
    if (typed) { ui.input.value = ""; ui.input.style.height = ""; }
    bubble("u", typed ? text : route === "help" ? "Explain how: " + text : text);
    var a = bubble("a", "");
    var acts = h("ul", { class: "ias-as-acts", "aria-label": "Actions performed" });
    var det = h("details", { class: "ias-as-det", open: true }, [h("summary", { text: "Details" }), acts]);
    var said = h("div", { text: "…" });
    a.appendChild(said);
    setBusy(true);
    var r = await ask(text, { route: route }, {
      status: setStatus,
      action: function (line) { if (!det.parentNode) a.appendChild(det); acts.appendChild(h("li", { class: line.ok ? "" : "no", text: line.summary })); ui.log.scrollTop = ui.log.scrollHeight; },
      // web lookup consent: the exact query, Allow once / Always for this session / Cancel
      choose: function (question, o) {
        return new Promise(function (resolve) {
          var qn = h("div", { text: "🌐 " + question, style: "font-weight:600;margin-top:6px" });
          var warn = o && o.warn ? h("div", { class: "ias-as-warn", text: "⚠ " + o.warn }) : null;
          var box = h("div", { class: "ias-as-choose", role: "group", "aria-label": question });
          function done(v, label) { var had = box.contains(document.activeElement); box.remove(); if (warn) warn.remove(); if (had) ui.input.focus(); qn.textContent = "🌐 " + question + " — " + label; qn.style.fontWeight = "400"; resolve(v); }
          var once = h("button", { type: "button", class: "yes", text: "Allow once" }), ses = h("button", { type: "button", text: "Always for this session" }), no = h("button", { type: "button", text: "Cancel" });
          once.addEventListener("click", function () { done("once", "allowed"); });
          ses.addEventListener("click", function () { done("session", "allowed for this session"); });
          no.addEventListener("click", function () { done("cancel", "cancelled, nothing sent"); });
          box.appendChild(once); box.appendChild(ses); box.appendChild(no);
          a.appendChild(qn); if (warn) a.appendChild(warn); a.appendChild(box);
          setStatus("Waiting for your answer…");
          ui.log.scrollTop = ui.log.scrollHeight;
          focusSoon(once);
        });
      },
      confirm: function (question) {
        return new Promise(function (resolve) {
          var box = h("div", { class: "ias-as-confirm", role: "group", "aria-label": question });
          var qn = h("div", { text: question, style: "font-weight:600;margin-top:6px" });
          var yes = h("button", { type: "button", class: "yes", text: "Yes" }), no = h("button", { type: "button", text: "No" });
          function done(v) { var had = box.contains(document.activeElement); box.remove(); if (had) ui.input.focus(); qn.textContent = question + (v ? " — Yes" : " — No"); qn.style.fontWeight = "400"; resolve(v); }
          yes.addEventListener("click", function () { done(true); }); no.addEventListener("click", function () { done(false); });
          box.appendChild(yes); box.appendChild(no);
          a.appendChild(qn); a.appendChild(box);
          ui.log.scrollTop = ui.log.scrollHeight;
          focusSoon(no);
        });
      },
    });
    said.textContent = r.reply;
    if (r.help && r.help.article) renderHelp(a, said, r.help);
    if (r.clarify) {
      var cq = r.clarify.text, cbox = h("div", { class: "ias-as-choose", role: "group", "aria-label": "Explain how, or do it?" });
      var cExp = h("button", { type: "button", class: "yes", text: "Explain how" }), cDo = h("button", { type: "button", text: "Do it" });
      cExp.addEventListener("click", function () { if (state.busy) return; cbox.remove(); submit(cq, "help"); });
      cDo.addEventListener("click", function () { if (state.busy) return; cbox.remove(); submit(cq, "act"); });
      cbox.appendChild(cExp); cbox.appendChild(cDo); a.appendChild(cbox);
    }
    if (det.parentNode && acts.children.length === 1 && !acts.querySelector("li.no") && String(r.reply).indexOf(acts.textContent.trim().slice(0, 60)) >= 0) det.remove(); // the reply already says it
    if (det.parentNode) {
      if (acts.children.length > 2) { det.open = false; det.querySelector("summary").textContent = "Details (" + acts.children.length + " steps)"; }
      a.appendChild(det); // after the reply
    }
    if (r.sources && r.sources.length) {
      var sl = h("div", { class: "ias-as-src" }, [h("span", { text: "Sources: " })]);
      r.sources.slice(0, 5).forEach(function (x, i) { if (i) sl.appendChild(document.createTextNode(" · ")); var u = safeUrl(x.url); sl.appendChild(u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer", text: clip(x.title || x.url, 60) }) : h("span", { text: clip(x.title || x.url, 60) })); });
      a.appendChild(sl);
    }
    if (r.webOff && IAS.web) a.appendChild(h("div", { class: "ias-as-confirm" }, [h("button", { type: "button", class: "yes", text: "🌐 Web lookups settings", onclick: function () { IAS.web.openSettings(); } })]));
    if (r.setup) a.appendChild(h("div", { class: "ias-as-confirm" }, [h("button", { type: "button", class: "yes", text: "Set up AI (" + r.setup.size + ")", title: "Opens “Draft from my text”, which downloads the AI once (nothing is downloaded until you start it there)", onclick: function () { try { IAS.draft && IAS.draft.open && IAS.draft.open(); } catch (e) {} } })]));
    var meta = h("div", { class: "ias-as-meta" }, [h("span", { text: (r.ms / 1000).toFixed(1) + " s · " + (r.setup ? "AI not set up" : r.route === "help" || r.route === "clarify" || !r.actions.length && !r.trace.length ? "answered from Help" : (r.model || state.model) === "e2b" ? "AI: faster" : "AI: best quality") })]);
    if (r.label) {
      var undo = h("button", { type: "button", class: "ias-as-link", text: "Undo", "aria-label": "Undo: " + r.label });
      undo.addEventListener("click", function () {
        var st = IAS.history && IAS.history.state();
        if (st && st.undoLabel === r.label) { IAS.history.undo(); undo.replaceWith(h("span", { text: "Undone" })); }
        else setStatus("Newer changes came after this one: use Ctrl/⌘+Z (or Edit › Undo) step by step.");
      });
      meta.appendChild(undo);
    }
    a.appendChild(meta);
    setBusy(false);
    setStatus("");
    ui.log.scrollTop = ui.log.scrollHeight;
    ui.input.focus();
  }
  // a help answer: the lead, the steps as a list, Show me / Open the Help article / Do it for me
  function renderHelp(a, said, card) {
    said.textContent = card.lead;
    var ol = h("ol", { class: "ias-as-steps", "aria-label": "Steps from Help: " + card.article.title });
    card.steps.forEach(function (x) { ol.appendChild(h("li", { text: x })); });
    said.after(ol);
    var row = h("div", { class: "ias-as-choose", role: "group", "aria-label": "Help actions" });
    if (card.show) row.appendChild(h("button", { type: "button", class: "yes", text: card.show.label, onclick: function () { try { card.show.run(); } catch (e) { console.warn("[IAS.assistant] show me", e); } } }));
    row.appendChild(h("button", { type: "button", text: "Open the Help article", onclick: function () { try { IAS.help.open(card.article.id); } catch (e) {} } }));
    if (card.doIt) {
      var doBtn = h("button", { type: "button", text: "Do it for me" });
      doBtn.addEventListener("click", function () {
        if (state.busy) return;
        var box = h("div", { class: "ias-as-confirm", role: "group" }), qn = h("div", { text: "Do it: “" + card.doIt + "”?", style: "font-weight:600;margin-top:6px" });
        var yes = h("button", { type: "button", class: "yes", text: "Yes" }), no = h("button", { type: "button", text: "No" });
        yes.addEventListener("click", function () { box.remove(); qn.remove(); submit(card.doIt, "act"); });
        no.addEventListener("click", function () { box.remove(); qn.remove(); });
        box.appendChild(yes); box.appendChild(no); row.after(qn); qn.after(box); focusSoon(no);
      });
      row.appendChild(doBtn);
    }
    ol.after(row);
    row.after(h("div", { class: "ias-as-src", text: "From Help: " + card.article.title }));
  }
  var returnFocus = null;
  function openPanel(prefill) {
    build();
    if (ui.root.hidden) returnFocus = document.activeElement;
    ui.root.hidden = false;
    if (prefill) ui.input.value = prefill;
    var b = document.getElementById("ias-ask-btn"); if (b) b.setAttribute("aria-expanded", "true");
    try { ui.input.focus(); } catch (e) {}
    setTimeout(function () { if (document.activeElement !== ui.input && ui.root.contains(document.activeElement) === false) ui.input.focus(); }, 30);
  }
  function closePanel() {
    if (!ui) return;
    ui.root.hidden = true;
    var b = document.getElementById("ias-ask-btn"); if (b) b.setAttribute("aria-expanded", "false");
    try { if (returnFocus && returnFocus.focus) returnFocus.focus(); } catch (e) {}
  }
  function toggle() { if (ui && !ui.root.hidden) closePanel(); else openPanel(); }

  // top-bar button + shortcuts
  function mountButton() {
    var slot = document.getElementById("ias-topbar-actions");
    if (!slot) return false;
    if (document.getElementById("ias-ask-btn")) return true;
    var b = h("button", { type: "button", id: "ias-ask-btn", class: "ias-hc-launch", title: "Ask the studio: tell the local AI what to change (Ctrl/⌘+K)", "aria-label": "Ask the studio", "aria-keyshortcuts": "Control+K Meta+K Slash", "aria-expanded": "false", "aria-haspopup": "dialog" }, [h("span", { "aria-hidden": "true", text: "✨" }), h("span", { class: "ias-hc-launch-label", text: "Ask" })]);
    b.addEventListener("click", toggle);
    var help = document.getElementById("ias-helpcenter-btn");
    if (help && help.parentNode === slot) slot.insertBefore(b, help); else slot.appendChild(b);
    return true;
  }
  function typing(el) {
    if (IAS.shortcuts && IAS.shortcuts.isTyping) return IAS.shortcuts.isTyping(el);
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }
  window.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) {
      if (e.target && e.target.closest && e.target.closest(".ql-editor") ) return; // Quill: Ctrl+K = link
      e.preventDefault(); e.stopImmediatePropagation(); toggle(); return;
    }
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)) {
      if (ui && !ui.root.hidden && ui.root.contains(e.target)) return;
      e.preventDefault(); e.stopImmediatePropagation(); openPanel();
    }
  }, true);
  ["pointerdown", "keydown"].forEach(function (t) { document.addEventListener(t, function (e) { if (!(ui && ui.root.contains(e.target))) state.lastInput = Date.now(); }, true); });
  // A drop nobody handled must never navigate the studio away (an image dragged
  // from the page opens its data:/blob: URL, a file opens file://). Runs last
  // (window, bubble phase); text dropped into a text field still works.
  function dropTarget(e) {
    var t = e.target, files = false;
    try { files = Array.prototype.indexOf.call((e.dataTransfer && e.dataTransfer.types) || [], "Files") !== -1; } catch (er) {}
    return files || !typing(t && t.nodeType === 1 ? t : t && t.parentElement);
  }
  window.addEventListener("dragover", function (e) { if (!e.defaultPrevented && dropTarget(e)) { e.preventDefault(); try { e.dataTransfer.dropEffect = "none"; } catch (er) {} } });
  window.addEventListener("drop", function (e) { if (!e.defaultPrevented && dropTarget(e)) e.preventDefault(); });
  function boot() {
    if (!mountButton()) { var n = 0, t = setInterval(function () { if (mountButton() || ++n > 40) clearInterval(t); }, 500); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  IAS.assistant = {
    open: openPanel, close: closePanel, toggle: toggle,
    ask: function (text, opts) { return ask(text, opts || {}); },
    run: runAction,
    actions: ACTIONS,
    categories: CATS,
    route: route,
    intent: function (t) { return INTENT.classify(t); },
    helpAnswer: function (t) { return helpAnswer(t); },
    outline: outline,
    findTarget: findTarget,
    _parseCalls: parseCalls,
    _toolsFor: toolsFor,
    get busy() { return state.busy; },
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-ux.js ===== */
try {
/* ias-ux.js — UX simplicity pass (editor only; classic script, window.IAS).
 *
 * Progressive disclosure and plain-language labels on top of the existing
 * panels and dialogs. It only MOVES existing nodes into <details> wrappers and
 * adds hint text, so every id, listener and handler keeps working; nothing
 * here touches exported articles.
 *
 *  - Story › Text slides: slides first; "Caption style" and "Preview playback"
 *    collapsed below.
 *  - Story › Article: section list before the Add buttons; "Export" moved to
 *    the bottom (it lives in Publish).
 *  - Scene › Effects: Mood stays open; the effect stack and 3D-scan colour
 *    settings collapse into "Fine-tune effects" / "3D scan colour".
 *  - Section dialogs: Animation and "More options" (background, height)
 *    collapsed; vh sliders get "≈ N screens" next to the number.
 *  - Editor stage captions scale with the stage width (CSS in ias-ux.css).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.ux) return;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Wrap nodes (in document order, same parent) into a collapsed <details>.
  function disclose(nodes, title, opts) {
    opts = opts || {};
    nodes = nodes.filter(Boolean);
    if (!nodes.length || nodes[0].closest("details.ias-more")) return null;
    var d = el("details", "ias-more" + (opts.cls ? " " + opts.cls : ""));
    var sum = el("summary", null, title);
    var note = null;
    if (opts.note) {
      note = el("span", "ias-more-note");
      sum.appendChild(note);
    }
    var body = el("div", "ias-more-body");
    d.appendChild(sum);
    d.appendChild(body);
    var anchor = opts.before || nodes[0];
    anchor.parentNode.insertBefore(d, anchor);
    nodes.forEach(function (n) { body.appendChild(n); });
    if (opts.open) d.open = true;
    d._note = note;
    return d;
  }

  /* ── vh → "≈ N screens" ─────────────────────────────────────────── */
  function screensText(v) {
    var n = (Number(v) || 0) / 100;
    n = n >= 3 ? Math.round(n) : Math.round(n * 10) / 10;
    return n ? "≈ " + n + " screen" + (n === 1 ? "" : "s") : "";
  }
  var RENAME = [
    [/^\s*min height\s*\(vh\)\s*$/i, "Height"],
    [/^\s*scroll duration\s*\(vh\)\s*$/i, "Scroll length"],
    [/^\s*scroll height\s*\(vh\)\s*$/i, "Scroll length"],
    [/\s*\(vh\)\s*$/i, ""],
  ];
  function enhanceVhSliders(root) {
    var heads = root.querySelectorAll(".slider-container .slider-header");
    Array.prototype.forEach.call(heads, function (hd) {
      if (hd.dataset.iasUx) return;
      var lab = hd.querySelector("label");
      if (!lab || !/\(vh\)/i.test(lab.textContent)) return;
      hd.dataset.iasUx = "1";
      var t = lab.textContent;
      for (var i = 0; i < RENAME.length; i++) if (RENAME[i][0].test(t)) { t = t.replace(RENAME[i][0], RENAME[i][1]); break; }
      lab.textContent = t.trim();
      lab.title = "Measured in screen heights: 100 = one screen of scrolling";
      var range = hd.parentNode.querySelector('input[type="range"]');
      var valEl = hd.querySelector(".slider-value");
      var hint = el("span", "ias-ux-screens");
      if (valEl && valEl.nextSibling) hd.insertBefore(hint, valEl.nextSibling);
      else hd.appendChild(hint);
      var upd = function () {
        var shown = valEl ? parseFloat(valEl.textContent) : NaN;
        hint.textContent = screensText(isFinite(shown) ? shown : range && range.value);
      };
      if (range) range.addEventListener("input", upd);
      if (valEl) new MutationObserver(upd).observe(valEl, { childList: true, characterData: true, subtree: true });
      upd();
      hd._iasUxUpdate = upd;
    });
  }
  function refreshVh(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".slider-header"), function (hd) {
      if (hd._iasUxUpdate) hd._iasUxUpdate();
    });
  }

  // Section length sliders: templates use longer 3D sections (e.g. 2010 vh)
  // than the slider max (500). Setting .value clamped it, so opening a
  // section and pressing Save silently cut a 20-screen scene to 5 screens.
  // Let the slider range grow to fit the value it is given.
  var STRETCH = ["3d-section-duration", "video-section-duration", "article-section-height", "hotspot-section-height", "audio-section-height"];
  function stretchRanges() {
    var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (!desc || !desc.set) return;
    STRETCH.forEach(function (id) {
      var inp = $(id);
      if (!inp || inp._iasStretch) return;
      inp._iasStretch = true;
      Object.defineProperty(inp, "value", {
        configurable: true,
        get: function () { return desc.get.call(this); },
        set: function (v) {
          var n = parseFloat(v);
          if (isFinite(n)) {
            if (n > parseFloat(this.max)) this.max = String(n);
            if (n < parseFloat(this.min)) this.min = String(n);
            // a value off the step grid would be snapped (2010 → 2000)
            var st = parseFloat(this.step);
            if (isFinite(st) && st > 0 && Math.abs(((n - (parseFloat(this.min) || 0)) / st) % 1) > 1e-9) this.step = "any";
          }
          desc.set.call(this, v);
        },
      });
    });
  }

  /* ── Story › Text slides ───────────────────────────────────────── */
  function simplifyScrollPanel() {
    var p = $("scroll-panel");
    if (!p || p.dataset.iasUx) return;
    var blocks = Array.prototype.filter.call(p.children, function (c) { return c.classList.contains("content-block"); });
    var playback = blocks.filter(function (b) { return b.querySelector("#frame-slider"); })[0];
    var style = blocks.filter(function (b) { return b.querySelector("#direction-select"); })[0];
    if (!playback || !style) return;
    p.dataset.iasUx = "1";
    var list = style.querySelector(".text-inputs-container");
    var add = $("add-slide-button");
    // Slides + "Add Slide" first, in their own block.
    var main = el("div", "content-block ias-ux-slides");
    main.appendChild(el("h4", null, "Camera stops"));
    var hint = el("p", null, "Each camera stop is a caption that appears while the reader scrolls along the camera path. Drag camera stops on the timeline below to move them.");
    hint.style.cssText = "font-size:13px;margin:0 0 10px";
    main.appendChild(hint);
    // the (normally hidden) path selector: "Choose a path" in the blocked
    // state shows and focuses it, so it must not sit in a closed section
    var pathSel = $("recording-select-scroll");
    if (pathSel) {
      var pl = pathSel.previousElementSibling;
      if (pl && pl.tagName === "LABEL") main.appendChild(pl);
      main.appendChild(pathSel);
    }
    // "+ Add caption" on top of the list, "No captions yet" beside it (shared list pattern)
    main.classList.add("ias-list-block");
    if (add) {
      var head = el("div", "ias-list-head");
      add.classList.add("ias-list-add");
      add.textContent = "+ Add stop";
      head.appendChild(add);
      var none = el("span", "ias-list-empty", "No camera stops yet");
      none.hidden = true;
      head.appendChild(none);
      main.appendChild(head);
    }
    if (list) main.appendChild(list);
    p.insertBefore(main, playback);
    // Drop the <hr> separators between the old blocks.
    Array.prototype.forEach.call(p.querySelectorAll(":scope > hr"), function (hr) { hr.remove(); });
    var h4s = style.querySelector("h4");
    if (h4s) h4s.remove();
    // plain words for the caption-card settings
    var RELABEL = { "Text Direction": "Caption movement", "Background Color": "Card colour", "BG Opacity (%)": "Card opacity (%)", "Overlay Width (%)": "Caption width (% of screen)" };
    Array.prototype.forEach.call(style.querySelectorAll("label"), function (l) {
      var t = l.textContent.trim();
      if (RELABEL[t]) l.textContent = RELABEL[t];
    });
    var h4p = playback.querySelector("h4");
    if (h4p) h4p.remove();
    var dPlay = disclose([playback], "Preview playback", { cls: "ias-ux-playback" });
    var dStyle = disclose([style], "Caption style", { cls: "ias-ux-capstyle" });
    if (dPlay && dStyle) p.insertBefore(dStyle, dPlay);
  }

  // Slide rows: the frame inputs had only placeholders, so a filled row
  // showed two bare numbers ("10", "75"). Add visible captions.
  function labelSlideRows() {
    Array.prototype.forEach.call(document.querySelectorAll(".text-input-row"), function (row) {
      var a = row.querySelector(":scope > input.frameNumber");
      var b = row.querySelector(":scope > input.durationFrames");
      if (!a || !b || row.querySelector(":scope > .ias-ux-frames")) return;
      var cap = el("div", "ias-ux-frames");
      cap.appendChild(el("span", null, "Starts at frame"));
      cap.appendChild(el("span", null, "Shows for (frames)"));
      cap.title = "The camera path is a sequence of frames (about 30 per second of scrolling).";
      row.insertBefore(cap, a);
      a.setAttribute("aria-label", "Starts at frame");
      b.setAttribute("aria-label", "Shows for how many frames");
      a.classList.add("ias-ux-half");
      b.classList.add("ias-ux-half");
    });
    // per-caption Delete: the shared small icon button, named after the caption
    var rows = document.querySelectorAll("#scroll-panel .text-input-row");
    var label = function (row) {
      var ed = row.querySelector(".ql-editor");
      var t = ed ? Array.prototype.map.call(ed.children.length ? ed.children : [ed], function (n) { return n.textContent; }).join(" ").trim().replace(/\s+/g, " ") : "";
      var n = Array.prototype.indexOf.call(document.querySelectorAll("#scroll-panel .text-input-row"), row) + 1;
      return "Delete caption " + n + (t ? " \u2018" + (t.length > 40 ? t.slice(0, 40) + "\u2026" : t) + "\u2019" : "");
    };
    Array.prototype.forEach.call(rows, function (row) {
      var del = row.querySelector(":scope > .delete-slide-button");
      if (!del) return;
      if (!del.classList.contains("ias-row-act")) {
        del.classList.add("ias-row-act", "ias-row-del");
        del.type = "button";
        del.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        var relabel = function () { var l = label(row); del.setAttribute("aria-label", l); del.title = l; };
        del.addEventListener("focus", relabel);
        del.addEventListener("mouseenter", relabel);
      }
      var l = label(row);
      del.setAttribute("aria-label", l);
      del.title = l;
    });
    // "No captions yet" beside "+ Add caption" (only when a path is chosen and has none)
    var none = document.querySelector("#scroll-panel .ias-ux-slides .ias-list-empty");
    var c = document.querySelector("#scroll-panel .text-inputs-container");
    if (none && c) none.hidden = rows.length > 0 || !!c.querySelector(":scope > [data-ias-empty]");
  }
  function watchSlides() {
    var c = document.querySelector("#scroll-panel .text-inputs-container");
    if (!c) return;
    labelSlideRows();
    new MutationObserver(labelSlideRows).observe(c, { childList: true });
    // every caption delete is one Undo step with an Undo button (capture phase:
    // runs before the row's own handler removes it)
    c.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest(".delete-slide-button");
      if (!b || !c.contains(b) || !IAS.history || !IAS.history.trackDelete) return;
      var row = b.closest(".text-input-row");
      var n = Array.prototype.indexOf.call(c.querySelectorAll(".text-input-row"), row) + 1;
      IAS.history.trackDelete("Caption " + (n > 0 ? n + " " : "") + "deleted");
    }, true);
  }

  /* ── Story › Article ───────────────────────────────────────────── */
  function simplifyArticlePanel() {
    var p = $("article-structure-panel");
    if (!p) return;
    var list = $("sections-list");
    var listBlock = list && list.closest(".content-block");
    if (!listBlock) return;
    if (!p.dataset.iasUx) {
      p.dataset.iasUx = "1";
      var h4 = listBlock.querySelector("h4");
      if (h4) h4.textContent = "Your sections";
    }
    Array.prototype.forEach.call(p.querySelectorAll(":scope > hr"), function (hr) { hr.remove(); });
    // Whole-article motion style (ias-animate.js) is an expert setting.
    var motion = p.querySelector(":scope > .ias-an-motion");
    if (motion) {
      p.insertBefore(motion, listBlock.nextSibling);
      var mh = motion.querySelector("h4");
      if (mh) mh.remove();
      disclose([motion], "Animation style for the whole article");
    }
    // No export button here: exporting lives in Publish (top-bar Publish button); the
    // Story hint's "Next: Publish →" is the way there.
  }

  /* ── Scene › Effects ───────────────────────────────────────────── */
  function simplifyEffectsPanel() {
    var p = $("effects-panel");
    if (!p || p.dataset.iasUx) return;
    var stack = $("effect-stack");
    var fx = stack && stack.closest(".content-block");
    var splat = $("colorEffect") && $("colorEffect").closest(".content-block");
    if (!fx) return;
    p.dataset.iasUx = "1";
    Array.prototype.forEach.call(p.querySelectorAll(":scope > hr"), function (hr) { hr.remove(); });
    var hasMood = !!$("iasc-mood-block");
    disclose([fx], "Fine-tune effects", { open: !hasMood });
    if (splat) disclose([splat], "3D scan (splat) colour");
  }

  /* ── Section dialogs ───────────────────────────────────────────── */
  var MORE = {
    "article-section-modal": ["article-section-bg", "article-section-height"],
    "hotspot-section-modal": ["hotspot-section-bg", "hotspot-section-height"],
    "audio-section-modal": ["audio-section-bg", "audio-section-height"],
  };
  // The label/control pair (or .slider-container) that holds a control.
  function fieldNodes(ctrl) {
    if (!ctrl) return [];
    var sc = ctrl.closest(".slider-container");
    if (sc) return [sc];
    var grp = ctrl.closest(".input-group, .input-row");
    if (grp && grp.parentNode && grp.parentNode.classList.contains("modal-dialog")) return [grp];
    var out = [];
    var lab = ctrl.previousElementSibling;
    if (lab && lab.tagName === "LABEL") out.push(lab);
    out.push(ctrl);
    return out;
  }
  function animNote(group) {
    var c = group.querySelector(".ias-an-grid input:checked");
    var opt = c && c.closest(".ias-an-opt");
    var name = opt && opt.querySelector(".ias-an-name");
    return name ? name.textContent : "";
  }
  function enhanceModal(m) {
    var dlg = m.querySelector(".modal-dialog");
    if (!dlg) return;
    enhanceVhSliders(dlg);
    refreshVh(dlg);
    // Background + height → "More options"
    var ids = MORE[m.id];
    if (ids && !dlg.querySelector("details.ias-ux-moreopts")) {
      var nodes = [];
      ids.forEach(function (id) { nodes = nodes.concat(fieldNodes($(id))); });
      if (nodes.length && nodes.every(function (n) { return n.parentNode === dlg; })) {
        disclose(nodes, "More options", { cls: "ias-ux-moreopts", note: true });
      }
    }
    var more = dlg.querySelector("details.ias-ux-moreopts");
    if (more && more._note) {
      var bits = [];
      var sw = null;
      ids.forEach(function (id) {
        var c = $(id);
        if (!c) return;
        if (c.type === "color") {
          sw = el("i", "ias-ux-swatch");
          sw.style.background = c.value;
          sw.title = "Background colour";
        } else if (c.type === "range") bits.push(screensText(c.value).replace("≈ ", "") + " tall");
      });
      more._note.textContent = bits.join(" · ");
      if (sw) more._note.insertBefore(sw, more._note.firstChild);
    }
    // Animation fieldset (ias-animate.js) → collapsed
    Array.prototype.forEach.call(dlg.querySelectorAll("fieldset.ias-an-group"), function (g) {
      var d = g.closest("details.ias-more");
      if (!d) {
        var parent = g.parentNode;
        if (!parent) return;
        d = disclose([g], "Animation", { cls: "ias-ux-anim", note: true });
        if (d) d.querySelector(".ias-more-body").addEventListener("change", function () { d._note.textContent = animNote(g); });
      }
      if (d && d._note) d._note.textContent = animNote(g);
    });
  }

  function watchModals() {
    var seen = new WeakSet();
    function check() {
      Array.prototype.forEach.call(document.querySelectorAll(".modal-overlay.active"), function (m) {
        if (seen.has(m) && m.dataset.iasUxOpen === "1") return;
        seen.add(m);
        m.dataset.iasUxOpen = "1";
        // after the opener filled the fields (and ias-animate mounted its UI)
        setTimeout(function () { enhanceModal(m); }, 0);
        setTimeout(function () { enhanceModal(m); }, 120);
      });
      Array.prototype.forEach.call(document.querySelectorAll(".modal-overlay:not(.active)[data-ias-ux-open]"), function (m) {
        m.dataset.iasUxOpen = "0";
        // collapse disclosures again for the next open (simple by default)
        Array.prototype.forEach.call(m.querySelectorAll("details.ias-more[open]"), function (d) { d.open = false; });
      });
    }
    new MutationObserver(check).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
    check();
  }

  /* ── Captions scale with the editor stage ──────────────────────── */
  function watchStageCaptions() {
    var layer = $("ias-stage-overlay");
    if (!layer) return false;
    function upd() {
      var w = layer.clientWidth || 0;
      if (!w) return;
      var s = Math.max(0.74, Math.min(1, w / 1000));
      layer.style.setProperty("--ias-cap-s", s.toFixed(3));
      layer.classList.toggle("ias-cap-narrow", w < 640);
    }
    upd();
    if (typeof ResizeObserver === "function") new ResizeObserver(upd).observe(layer);
    window.addEventListener("resize", upd);
    return true;
  }

  function init() {
    stretchRanges();
    simplifyScrollPanel();
    watchSlides();
    simplifyArticlePanel();
    enhanceVhSliders(document);
    watchModals();
    if (!watchStageCaptions()) {
      var n = 0;
      var iv = setInterval(function () { if (watchStageCaptions() || ++n > 40) clearInterval(iv); }, 250);
    }
    // Panels built later by other modules (mood block, motion picker).
    var later = function () { simplifyEffectsPanel(); simplifyArticlePanel(); };
    setTimeout(later, 1500);
    setTimeout(later, 4000);
    document.addEventListener("ias:navchange", later);
  }

  IAS.ux = { disclose: disclose, screensText: screensText, refresh: init };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-guide.js ===== */
try {
/* ias-guide.js — "where am I / what next" guide (UX pass 2; editor only).
 *
 * Classic script, window.IAS. Builds on ias-nav.js and ias-ux.js; nothing
 * here reaches exported articles.
 *
 *  - Plain stage tab names (Story › Article first, "3D captions", "Camera
 *    moves" …) and no duplicate "Export HTML" tab (Publish… covers it).
 *  - One-line hint + a visible "Next" button under the stage tabs.
 *  - A "Next step" card on the 3D stage when no panel is open (teaching
 *    empty state for a new article).
 *  - A persistent primary "Publish" button in the top bar.
 *  - Click a section (in Story › Article or in the reader preview) to edit it.
 *  - Plain words for a few expert labels, with tooltips.
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.guide) return;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(text, cls, onclick, title) {
    var b = el("button", cls, text);
    b.type = "button";
    if (title) b.title = title;
    if (onclick) b.addEventListener("click", onclick);
    return b;
  }

  /* ── 1. Plain stage tab names (must run before ias-nav renders) ───── */
  var LABELS = {
    // plain names, new design §3 (ids unchanged)
    "scene-elements-panel": "On the stage",
    "hotspots-panel": "Pop-up pictures (3D stage)",
    "effects-panel": "Light & mood",
    "capture-panel": "Make a 3D scan",
    "camera-panel": "Camera moves",
    "scroll-panel": "Camera stops",
    "article-structure-panel": "Your article",
    "videos-panel": "Videos",
    "audio-panel": "Audio",
  };
  function relabelStages() {
    var st = IAS.nav && IAS.nav.stages;
    if (!st) return false;
    st.forEach(function (s) {
      s.panels.forEach(function (p) { if (LABELS[p.id]) p.label = LABELS[p.id]; });
      if (s.id === "story") {
        // The article is what a journalist builds first; captions are a 3D detail.
        var i = -1;
        s.panels.forEach(function (p, j) { if (p.id === "article-structure-panel") i = j; });
        if (i > 0) s.panels.unshift(s.panels.splice(i, 1)[0]);
      }
      if (s.id === "publish") {
        // "Export HTML" duplicated Publish… › Download › Single HTML file.
        for (var k = s.panels.length - 1; k >= 0; k--) if (s.panels[k].id === "export") s.panels.splice(k, 1);
      }
    });
    return true;
  }
  relabelStages();

  /* ── 2. Hint + Next button under the stage tabs ───────────────────── */
  var HINTS = {
    scene: { text: "Put what readers will look at on the stage: a 3D model, a 3D scan or a picture.", next: "camera", label: "Next: Camera" },
    camera: { text: "Choose how the camera moves while readers scroll. Easiest: a ready-made move.", next: "check", label: "Next: Check" },
    // the step's own "Next: … →" at the bottom of the panel names the next step (ias-core.js stepFooter);
    // this hint names only the to-do of the step on screen (final fix round: two different "Next" were shown)
    story: { text: "Write the article in sections. Click a section to edit it.", next: null, label: "" },
    publish: { text: "Check it in Preview, then press Publish… at the end of the Publish step to download the page or get a link.", next: null, label: "" },
  };
  // Story has four different jobs: one hint each (the Article hint is the stage default)
  var PANEL_HINTS = {
    "scroll-panel": "Each camera stop is a text card over the 3D view plus the camera view it shows. Pick a camera stop here, on the timeline, on the stage or in the preview: they all follow.",
    "videos-panel": "Videos that move frame by frame as readers scroll. Add a video here, then place it in the article.",
    "audio-panel": "Turn your text into a spoken voice-over (text to speech), then place it in the article.",
  };
  var STAGE_TIPS = {
    scene: "Step 1 · Scene: put 3D models, 3D scans and pictures on the stage",
    camera: "Step 2 · Camera: how the camera moves while readers scroll",
    story: "Step 3 · Story: text sections, captions, video and audio",
    publish: "Step 4 · Publish: brand, checks and publish",
  };

  function openPublish() {
    var p = IAS.publish;
    if (p && typeof p.open === "function" && p.open.toString().replace(/\s/g, "") !== "function(){}") { p.open(); return; }
    if (IAS.nav) IAS.nav.go("publish", "export");
  }

  var hintBox = null;
  function placeholdersLeft() {
    try { return (IAS.nav && IAS.nav.placeholders && IAS.nav.placeholders()) || []; } catch (e) { return []; }
  }
  function renderHint(stage, panelId) {
    var sub = $("ias-subnav");
    if (!sub) return;
    if (!hintBox) {
      hintBox = el("div", "ias-guide-hint");
      hintBox.setAttribute("role", "note");
      hintBox._text = el("p", "ias-guide-hint-text");
      hintBox._next = btn("", "ias-guide-next");
      hintBox.appendChild(hintBox._text);
      hintBox.appendChild(hintBox._next);
      hintBox._next.addEventListener("click", function () {
        if (typeof hintBox._go === "function") { hintBox._go(); return; }
        if (hintBox._fix >= 0 && typeof window.editSection === "function") { window.editSection(hintBox._fix); return; }
        var h = HINTS[hintBox.dataset.stage];
        if (!h) return;
        if (h.next) {
          IAS.nav.go(h.next);
          var nb = document.querySelector('#ias-stage-nav button[data-stage="' + h.next + '"]');
          if (nb) nb.focus();
        } else openPublish();
      });
    }
    var h = stage && HINTS[stage];
    if (!h) { hintBox.hidden = true; return; }
    hintBox.hidden = false;
    hintBox.dataset.stage = stage;
    var text = (panelId && PANEL_HINTS[panelId]) || h.text;
    var label = h.label + (h.next ? " →" : "");
    hintBox._fix = -1;
    hintBox._go = null;
    // Story › Article: the next job follows the article (never "Next: Publish" on an empty one)
    if (stage === "story" && panelId === "article-structure-panel") {
      var A = null;
      try { A = IAS.nav && IAS.nav.article ? IAS.nav.article() : null; } catch (e) { A = null; }
      var ph = placeholdersLeft();
      if (A && A.title.state === "empty") {
        // follow what is actually missing (IAS.nav.article().title: headline, or only the one-line summary)
        var onlyDek = !!(A.title.headline && /summary/i.test(A.title.why || ""));
        text = onlyDek ? "Headline done. Add the one-line summary under it: it tells readers why to read on." : "Start with the headline: it is the first thing readers see.";
        label = onlyDek ? "Add the summary →" : "Write your headline →";
        hintBox._go = function () { IAS.nav.go("title"); };
      } else if (A && !A.write.count) {
        text = "Now write your story: add your first text section.";
        label = "Add a text section →";
        hintBox._go = function () {
          if (IAS.guide && IAS.guide.markNew) IAS.guide.markNew("article-section-modal");
          if (typeof window.openArticleSectionModal === "function") window.openArticleSectionModal(-1);
        };
      } else if (ph.length) {
        // Template not yet made your own: the next job is replacing the [bracketed] words
        // A3: the same number as Check and the walk-through bar (IAS.check.placeholderTexts: words and template pictures)
        text = (ph.pictures && !ph.words ? "To do here: replace the template’s pictures with yours. " : ph.pictures ? "To do here: replace the template’s [bracketed] words and pictures with yours. " : "To do here: replace the [bracketed] text with your story. ") + ph.length + " placeholder" + (ph.length > 1 ? "s" : "") + " left.";
        if (ph.firstSection >= 0) { hintBox._fix = ph.firstSection; label = "Edit the first one →"; }
      } else if (A && A.write.state !== "done") {
        text = A.write.toReplace ? "Some sections still have the template's words: rewrite them with your story." : "Write the text of your sections.";
        label = "";
      } else if (A && A.visuals.state === "empty") {
        text = "Optional: add a picture, chart, quote or map with + Add section.";
        label = "";
      } else {
        text = "Your sections are written. Click a section to change it.";
        label = "";
      }
    }
    // J1-8 / J2-7: the Check step shares this stage; the Publish step leads with its one main action, Publish…
    var mainPub = false;
    if (stage === "publish") {
      var onCheck = /^(ias-check-panel|ias-layout-panel|ias-style-panel)$/.test(panelId || "") || document.body.classList.contains("ias-step-check");
      if (onCheck) text = "Fix what readers would notice. Then go on to the Publish step.";
      else {
        text = "Publish… downloads the page or gives you the embed code or a link. Below: the look of your article (optional).";
        label = "Publish…";
        mainPub = true;
      }
    }
    hintBox._text.textContent = text;
    // simplify pass (a2): the next-step strip (ias-first-article.js) says the Story › Article to-do; this hint hides then (ias-simple-a2.css)
    if (stage === "story" && panelId === "article-structure-panel") hintBox.dataset.kind = "article"; else delete hintBox.dataset.kind;
    hintBox._next.textContent = label;
    hintBox._next.hidden = !label;
    hintBox._next.className = "ias-guide-next" + (hintBox._fix >= 0 || mainPub ? " is-primary" : "") + (mainPub ? " ias-step-publish-main" : "");
    if (mainPub) hintBox._next.title = "Download for your website, copy the embed code, or more";
    else hintBox._next.removeAttribute("title");
    // the Publish step: its Publish… comes first, above the Look / Read-through tabs
    var seg = mainPub ? sub.querySelector(":scope > .ias-segmented") : null;
    if (seg) { if (hintBox.nextElementSibling !== seg) sub.insertBefore(hintBox, seg); }
    else if (hintBox.parentNode !== sub || sub.lastElementChild !== hintBox) sub.appendChild(hintBox);
  }

  /* ── 3. Next-step card on the stage (no panel open) ───────────────── */
  var card = null, cardHidden = false;
  function status() {
    try { return (IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus()) || {}; } catch (e) { return {}; }
  }
  function blocking() {
    if (document.documentElement.classList.contains("ias-hc-open")) return true;
    var list = document.querySelectorAll(".ias-onb-backdrop, .ias-tour-layer, .modal-overlay.active, .iap-dlg, .ias-dr");
    for (var i = 0; i < list.length; i++) if (list[i].getClientRects().length) return true;
    return false;
  }
  // Follows the article the way a reporter writes it (Title → Write → Visuals → Check → Publish);
  // Draft / Template are offered only when nothing was chosen on the start screen yet.
  function cardContent() {
    // simplify pass (a2): the same one message as the next-step strip in the panel (never a second wording)
    var fa = IAS.firstArticle && IAS.firstArticle.next ? IAS.firstArticle.next({ card: true }) : null;
    if (fa && fa.hidden) return null;
    if (fa && fa.say) return { title: fa.say, text: fa.progress, actions: fa.label ? [[fa.label, fa.run, true]] : [] };
    var s = status();
    var A = null;
    try { A = IAS.nav && IAS.nav.article ? IAS.nav.article() : null; } catch (e) { A = null; }
    var chose = IAS.firstArticle && IAS.firstArticle.choice ? IAS.firstArticle.choice() : null;
    var addText = function () {
      IAS.nav.go("write");
      if (typeof window.openArticleSectionModal === "function") { markNew("article-section-modal"); window.openArticleSectionModal(-1); }
    };
    if (!A) {
      if (s.story === "empty") return { title: "Next: write your article", text: "Start with the headline, then add a text section.", actions: [["Go to Title", function () { IAS.nav.go("title"); }, true]] };
      return { title: "Ready to check", text: "Read it the way readers will, then publish.", actions: [["Publish…", openPublish, true]] };
    }
    var nothing = A.title.state === "empty" && !A.write.count && s.scene === "empty";
    if (nothing) {
      return {
        title: "Write your headline",
        text: "Every article starts with a headline. Then write your sections; pictures, charts and 3D come after.",
        actions: [
          ["Write your headline", function () { IAS.nav.go("title"); }, true],
          ["Add a text section", addText],
          !chose && IAS.draft ? ["Draft from my text", function () { IAS.draft.open(); }] : null,
          !chose ? ["Start from a template", function () { IAS.onboarding && IAS.onboarding.showStart({ fromMenu: true }); }] : null,
        ],
      };
    }
    if (A.title.state === "empty" && A.title.headline) return { title: "Next: add the summary", text: "Headline done. Add the one-line summary under it, and your byline.", actions: [["Add the summary", function () { IAS.nav.go("title"); }, true]] };
    if (A.title.state === "empty") return { title: "Next: write your headline", text: "The first thing readers see. Add a one-line summary and your byline too.", actions: [["Write your headline", function () { IAS.nav.go("title"); }, true]] };
    if (!A.write.count) return { title: "Next: write your sections", text: "Type or paste your story into a text section.", actions: [["Add a text section", addText, true]] };
    if (A.title.state === "partial" || A.write.state !== "done") return { title: "Next: make it your story", text: "Replace the template's words and pictures with yours. The [brackets] show where.", actions: [["Open Story", function () { IAS.nav.go("write"); }, true], ["Title card", function () { IAS.nav.go("title"); }]] };
    if (A.has3D && s.camera === "empty") return { title: "Next: make a camera move", text: "Your 3D section plays it while readers scroll. Pick a ready-made move to start.", actions: [["Open Camera", function () { IAS.nav.go("camera"); }, true]] };
    if (A.check.state !== "done") return { title: "Next: check it", text: "Leftover [placeholders], pictures without a description, empty sections.", actions: [["Check", function () { IAS.nav.go("check"); }, true], A.visuals.state === "empty" ? ["Add a picture or chart", function () { IAS.nav.go("visuals"); }] : null] };
    return {
      title: "Ready to publish",
      text: "Read it the way readers will, then publish.",
      actions: [
        ["Preview", function () { var b = $("ias-preview-toggle"); if (b && !(IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen())) b.click(); }],
        ["Publish…", openPublish, true],
      ],
    };
  }
  var lastKey = "";
  function renderCard() {
    var scene = document.querySelector("a-scene");
    var show = !cardHidden && document.body.classList.contains("ias-no-panel") && !blocking() && scene;
    var c = show ? cardContent() : null;
    if (!c) { if (card) card.hidden = true; return; }
    if (!card) {
      card = el("section", "ias-guide-card");
      card.setAttribute("aria-label", "Next step");
      document.body.appendChild(card);
    }
    var key = c.title + "|" + c.actions.filter(Boolean).map(function (a) { return a[0]; }).join(",");
    if (key !== lastKey) {
      lastKey = key;
      card.textContent = "";
      var x = btn("×", "ias-guide-card-x", function () { cardHidden = true; card.hidden = true; }, "Hide this tip");
      x.setAttribute("aria-label", "Hide next-step tip");
      card.appendChild(x);
      card.appendChild(el("h2", "ias-guide-card-title", c.title));
      card.appendChild(el("p", "ias-guide-card-text", c.text));
      var acts = el("div", "ias-guide-card-actions");
      c.actions.filter(Boolean).forEach(function (a) {
        acts.appendChild(btn(a[0], a[2] ? "ias-guide-btn is-primary" : "ias-guide-btn", a[1]));
      });
      card.appendChild(acts);
    }
    var r = scene.getBoundingClientRect();
    card.style.left = Math.round(r.left + 16) + "px";
    card.style.bottom = Math.max(16, Math.round(window.innerHeight - r.bottom + 16)) + "px";
    card.style.maxWidth = Math.max(220, Math.min(380, r.width - 32)) + "px";
    card.hidden = r.width < 260 || r.height < 200;
  }

  /* ── 4. Persistent primary "Publish" in the top bar ───────────────── */
  function mountPublish() {
    var slot = $("ias-topbar-actions");
    if (!slot) return false;
    if ($("ias-guide-publish")) return true;
    var b = btn("Publish", "ias-guide-publish", openPublish, "Download the article or get a link (Publish…)");
    b.id = "ias-guide-publish";
    b.setAttribute("aria-haspopup", "dialog");
    slot.appendChild(b);
    return true;
  }

  /* ── 5. Click to edit ─────────────────────────────────────────────── */
  function initListClick() {
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var info = t.closest("#sections-list .project-name, #sections-list .project-date");
      if (!info) return;
      var item = info.closest(".project-list-item");
      var edit = item && item.querySelector('button[onclick^="editSection"]');
      if (edit) edit.click();
    });
  }
  function markListRows() {
    Array.prototype.forEach.call(document.querySelectorAll("#sections-list .project-list-item"), function (it) {
      if (it.dataset.iasGuide) return;
      it.dataset.iasGuide = "1";
      var n = it.querySelector(".project-name");
      if (n) { n.title = "Click to edit this section"; n.classList.add("ias-guide-editable"); }
    });
  }

  // Reader preview: hover a section → "Edit this section" chip; click → editor.
  function sectionEls(doc) {
    var out = [];
    try {
      var w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
      var n, re = /Section\s+(\d+)/;
      while ((n = w.nextNode())) {
        var m = re.exec(n.nodeValue || "");
        if (!m) continue;
        var e = n.nextSibling;
        while (e && e.nodeType !== 1) e = e.nextSibling;
        if (e) out.push({ el: e, index: parseInt(m[1], 10) - 1 });
      }
    } catch (e) {}
    return out;
  }
  function hookPreviewFrame(frame) {
    if (!frame || frame._iasGuide) return;
    frame._iasGuide = true;
    frame.addEventListener("load", function () { attach(frame); });
    attach(frame);
  }
  function attach(frame) {
    var doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || !doc.body || doc._iasGuide) return;
    doc._iasGuide = true;
    // New design (B): in the studio preview only, the reader's round "Aa" (reading settings) button is
    // smaller and faded so it does not hide the text being edited (exported pages are unchanged)
    try {
      if (!doc.getElementById("ias-pv-rs-css")) {
        var rsCss = doc.createElement("style");
        rsCss.id = "ias-pv-rs-css";
        rsCss.textContent = "html body .ias-rs-btn.ias-rs-btn{left:6px;bottom:6px;width:30px;height:30px;font-size:12px;opacity:.55;box-shadow:none}" +
          "html body .ias-rs-btn.ias-rs-btn:hover,html body .ias-rs-btn.ias-rs-btn:focus-visible,html body .ias-rs-btn.ias-rs-btn[aria-expanded=true]{opacity:1}";
        (doc.head || doc.body).appendChild(rsCss);
      }
    } catch (e) {}
    var secs = sectionEls(doc);
    if (!secs.length) return;
    // The chip lives in the editor (not in the scaled preview, where it
    // shrank to ~6 px on the phone frame) and sits over the preview's top edge.
    var chip = previewChip();
    var cur = -1, hideT = 0;
    function find(y) {
      for (var i = secs.length - 1; i >= 0; i--) {
        var r = secs[i].el.getBoundingClientRect();
        if (y >= r.top && y <= r.bottom) return secs[i].index;
      }
      return -1;
    }
    function label(i) {
      var s = null;
      /* global articleStructure */
      try { s = articleStructure.sections[i]; } catch (e) {}
      var name = s ? (s.title || s.name || "") : "";
      if (s && s.iasTitleCard) return "✎ Edit the title card";
      var nOff = articleStructure.sections[0] && articleStructure.sections[0].iasTitleCard ? 1 : 0;
      return "✎ Edit section " + (i + 1 - nOff) + (name ? ": " + String(name).slice(0, 28) : "");
    }
    function place() {
      var r = frame.getBoundingClientRect();
      chip.style.top = Math.round(Math.max(0, r.top) + 8) + "px";
      chip.style.left = Math.round(r.left + r.width / 2) + "px";
    }
    doc.addEventListener("mousemove", function (e) {
      if (IAS.clickEdit) return; // click-to-edit drives the chip (partChip) and the Edit mode toggle
      clearTimeout(hideT);
      var i = find(e.clientY);
      chip._frame = frame;
      if (i !== cur || chip.hidden) {
        cur = i;
        chip._index = i;
        chip.hidden = i < 0;
        if (i >= 0) { chip.textContent = label(i); place(); }
      }
    }, { passive: true });
    doc.addEventListener("mouseleave", function () {
      if (IAS.clickEdit) return;
      clearTimeout(hideT);
      hideT = setTimeout(function () { if (!chip.matches(":hover")) { chip.hidden = true; cur = -1; } }, 900);
    });
  }
  var chipEl = null;
  function previewChip() {
    if (chipEl) return chipEl;
    chipEl = btn("", "ias-guide-pvchip", function () {
      var i = chipEl._index, part = chipEl._part;
      chipEl.hidden = true;
      if (part && IAS.clickEdit) return IAS.clickEdit.route(part);
      if (i >= 0 && typeof window.editSection === "function") window.editSection(i);
    }, "Open the editor for this section");
    chipEl.hidden = true;
    chipEl.addEventListener("mouseleave", function () { setTimeout(function () { if (!chipEl.matches(":hover")) chipEl.hidden = true; }, 600); });
    document.body.appendChild(chipEl);
    return chipEl;
  }
  // Click-to-edit (ias-clickedit.js): the same chip names the exact part under
  // the pointer ("✎ Edit paragraph · section 3") just above it; d.rect is in
  // the preview's own (unscaled) pixels. d = null hides it (after a moment, so
  // the pointer can reach the chip).
  var partHideT = 0;
  function partChip(d, frame) {
    var chip = previewChip();
    clearTimeout(partHideT);
    if (!d || !frame || !d.rect) {
      partHideT = setTimeout(function () { if (!chip.matches(":hover")) { chip.hidden = true; chip._part = null; } }, 500);
      return;
    }
    var r = frame.getBoundingClientRect();
    var s = frame.offsetWidth ? r.width / frame.offsetWidth : 1;
    chip._part = d;
    chip._index = d.sec;
    chip.classList.add("is-part");
    chip.textContent = "✎ " + d.label + (d.sec >= 0 ? " · section " + (d.sec + 1) : "");
    chip.title = "Open the editor at this part";
    chip.hidden = false;
    var h = chip.offsetHeight || 26;
    var top = r.top + d.rect.y * s - h - 6;
    if (top < r.top + 2) top = Math.min(r.bottom - h - 2, r.top + (d.rect.y + d.rect.h) * s + 6);
    if (top < r.top + 2) top = r.top + 2;
    var x = r.left + (d.rect.x + d.rect.w / 2) * s;
    var half = Math.min(chip.offsetWidth / 2 || 80, r.width / 2);
    chip.style.top = Math.round(top) + "px";
    chip.style.left = Math.round(Math.max(r.left + half, Math.min(r.right - half, x))) + "px";
  }
  function watchPreview() {
    var pane = $("ias-preview-pane");
    if (!pane) return;
    Array.prototype.forEach.call(pane.querySelectorAll("iframe"), hookPreviewFrame);
  }

  /* ── 6. Plain words for expert labels ─────────────────────────────── */
  var WORDS = [
    ["Post-Processing Effects", "Picture effects", "Filters over the whole 3D view (colour, grain, glow…)"],
    ["Gaussian Splat Effects", "3D scan colour", "A 3D scan (Gaussian splat) is a 3D photo made from many pictures"],
    ["3D scan (splat) colour", "3D scan colour", "A 3D scan (Gaussian splat) is a 3D photo made from many pictures"],
    ["Display Radius", "Visible area", "How much of the 3D scan is shown around its centre"],
    ["GPU cost", "Speed cost", "How much the effects slow down older phones and laptops"],
    ["Keyframes", "Point by point", "Place the camera at a few points; it glides between them"],
    ["Presets", "Ready-made", "Ready-made camera moves: orbit, fly-over, push-in…"],
    ["Create a path by adding keyframe positions.", "Put the camera where you want it, press “Add camera point”, move, repeat. The camera glides between the points.", null],
    ["Add Keyframe", "Add camera point", null],
    ["Record your movement in the scene manually using WASD and mouse.", "Press Start, move with the W A S D keys and the mouse, then press End.", null],
    ["Design custom camera paths by drawing them on a 2D canvas.", "Draw the camera’s route on a map seen from above.", null],
    ["3D Text Annotations", "Labels in 3D", "Text labels that float next to things in the 3D scene"],
    ["Create and manage text annotations in your 3D scene", "Text labels that float next to things in the 3D scene.", null],
    ["Create Annotation", "Add label", null],
    ["Upload Assets", "Add your own file", null],
    ["Manage Image & Hotspots", "Pop-up pictures (3D stage)", null],
    ["Add interactive hotspots to images in your scene", "Readers click a point on the picture to read a note.", null],
    ["Current frame", "Position", "Where you are along the camera move (in steps)"],
    ["Total frames", "Length", "How many steps the camera move has"],
  ];
  function plainWords(root) {
    var nodes = (root || document).querySelectorAll(".panel h3, .panel h4, .panel label, .panel p, .panel button, .panel summary, .panel span, .panel legend");
    Array.prototype.forEach.call(nodes, function (n) {
      if (n.children.length && n.tagName !== "SUMMARY") return;
      var t = (n.firstChild && n.firstChild.nodeType === 3 ? n.firstChild.nodeValue : n.textContent) || "";
      var tt = t.trim();
      if (!tt) return;
      for (var i = 0; i < WORDS.length; i++) {
        if (tt === WORDS[i][0]) {
          if (n.firstChild && n.firstChild.nodeType === 3) n.firstChild.nodeValue = t.replace(WORDS[i][0], WORDS[i][1]);
          else n.textContent = WORDS[i][1];
          if (WORDS[i][2] && !n.title) n.title = WORDS[i][2];
          break;
        }
      }
    });
  }

  /* ── 7. Small clutter / clarity fixes ─────────────────────────────── */
  function tidyTopbar() {
    Array.prototype.forEach.call(document.querySelectorAll("#ias-stage-nav button[data-stage]"), function (b) {
      if (STAGE_TIPS[b.dataset.stage] && !b.title) b.title = STAGE_TIPS[b.dataset.stage];
    });
    var tlAdd = document.querySelector(".ias-tl-head .ias-tl-btn.is-primary");
    if (tlAdd && !tlAdd.title) tlAdd.title = "Add a camera stop (a caption) at this point of the camera move";
  }

  /* ── 8. Section dialogs: "Add …" vs "Edit …", sensible defaults ─── */
  // The openers are called by local name inside index.html, so instead of
  // wrapping them: a click on an "Add …" button marks the next opening of
  // that dialog as new; every other opening is an edit.
  var ADD_BTNS = {
    "add-article-section-btn": "article-section-modal",
    "add-3d-section-btn": "3d-section-modal",
    "add-hotspot-section-btn": "hotspot-section-modal",
    "add-video-section-btn": "video-section-modal",
    "add-audio-section-btn": "audio-section-modal",
  };
  var pendingNew = {};
  // "+ Add section" (ias-2d-blocks.js) calls the openers directly: it marks the dialog as new here
  function markNew(modalId) { if (modalId) pendingNew[modalId] = true; }
  function setTitle(modalId, isNew) {
    var m = $(modalId);
    var h = m && m.querySelector(".modal-dialog h3, .modal-dialog h2");
    var t = h && h.firstChild && h.firstChild.nodeType === 3 ? h.firstChild : null;
    if (!t) return;
    if (!h._iasBase) h._iasBase = t.nodeValue.replace(/^\s*(Edit|Add)\s+/i, "").replace(/\s+$/, "");
    var base = h._iasBase.replace(/\bSection\b/, "section");
    // plain words (new design): the text section dialog is "New text section" / "Edit section"
    if (modalId === "article-section-modal") { t.nodeValue = isNew ? "New text section" : "Edit section"; return; }
    t.nodeValue = (isNew ? "Add " : "Edit ") + base;
  }
  function defaults3D() {
    var sel = $("3d-section-recording");
    if (sel && !sel.value && sel.options.length > 1) {
      // the newest camera move is the one the user just made
      sel.value = sel.options[sel.options.length - 1].value;
      try { sel.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
    }
    var name = $("3d-section-name");
    if (name && !name.value && sel && sel.selectedIndex > 0) name.value = sel.options[sel.selectedIndex].textContent; // a list row never reads "Untitled"
    var cb = $("3d-section-has-text");
    if (cb && !cb.checked) { cb.checked = true; try { cb.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {} }
  }
  function onModalOpen(id) {
    var isNew = !!pendingNew[id];
    pendingNew[id] = false;
    setTitle(id, isNew);
    if (isNew && id === "3d-section-modal") defaults3D();
  }
  function wrapOpeners() {
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest("button[id]");
      if (b && ADD_BTNS[b.id]) pendingNew[ADD_BTNS[b.id]] = true;
    }, true);
    Object.keys(ADD_BTNS).forEach(function (k) {
      var m = $(ADD_BTNS[k]);
      if (!m || m._iasGuideObs) return;
      m._iasGuideObs = true;
      var was = m.classList.contains("active");
      new MutationObserver(function () {
        var now = m.classList.contains("active");
        if (now && !was) setTimeout(function () { onModalOpen(m.id); }, 0);
        was = now;
      }).observe(m, { attributes: true, attributeFilter: ["class"] });
    });
    // plain label for the 3D-section caption switch
    var m3 = $("3d-section-modal");
    if (m3) Array.prototype.forEach.call(m3.querySelectorAll("label, span"), function (n) {
      if (!n.children.length && /^\s*Enable Text Overlays\s*$/i.test(n.textContent)) n.textContent = "Show captions over the 3D view";
    });
  }

  /* ── init ─────────────────────────────────────────────────────────── */
  var queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    // rAF normally; the timeout covers background / throttled windows.
    var ran = false;
    var run = function () {
      if (ran) return;
      ran = true;
      queued = false;
      var cur = IAS.nav && IAS.nav.current ? IAS.nav.current() : {};
      renderHint(cur.stage, cur.panelId);
      renderCard();
      markListRows();
      watchPreview();
      if (chipEl && !chipEl.hidden && !(IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen())) chipEl.hidden = true;
    };
    requestAnimationFrame(run);
    setTimeout(run, 120);
  }
  function init() {
    relabelStages();
    wrapOpeners();
    mountPublish();
    initListClick();
    plainWords();
    tidyTopbar();
    refresh();
    document.addEventListener("ias:navchange", function (e) {
      refresh();
      if (e && e.detail && e.detail.panelId) plainWords($(e.detail.panelId));
    });
    window.addEventListener("resize", refresh);
    new MutationObserver(refresh).observe(document.body, { childList: true });
    var sl = $("sections-list");
    if (sl) new MutationObserver(markListRows).observe(sl, { childList: true });
    var n = 0;
    var iv = setInterval(function () {
      mountPublish();
      tidyTopbar();
      plainWords();
      refresh();
      if (++n > 12) { clearInterval(iv); setInterval(refresh, 2000); }
    }, 1000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  IAS.guide = { refresh: refresh, openPublish: openPublish, labels: LABELS, hints: HINTS, partChip: partChip, markNew: markNew };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-clickedit.js ===== */
try {
/* ias-clickedit.js — Reader preview: "click any part to edit it" (editor only).
 *
 * Classic script, window.IAS, plain JS. Nothing here reaches exported articles:
 * IAS.preview's prepare() calls IAS.clickEdit.inject(html) on the PREVIEW copy
 * only (after the real export builder ran), which adds a small runtime that
 *   - marks the article's parts at load: data-ias-edit-sec="<uid or #index>",
 *     data-ias-part="title|heading|kicker|dek|byline|paragraph:N|list-item:N|
 *     point:N|subheading:N|image:N|quote|attribution|role|stat:N|chapter|
 *     subtitle|gallery-item:N|caption|label|step:N|picture|hotspot-marker:N|
 *     canvas|video|audio" (+ data-ias-field / data-ias-line / data-ias-img),
 *     and on 3D captions data-ias-path / data-ias-slide while one is shown;
 *   - in Edit mode: outline on hover (150 ms delay), Tab between parts,
 *     click / Enter posts { __iasCE, type:"edit", ... } to the editor
 *     (postMessage, origin + source checked both ways). Ctrl/⌘+click, or Edit
 *     mode off, leaves links and controls to the reader as usual.
 * The editor side routes the message to the right editor (section modal +
 * Quill line / layout field / Replace picture, 3D captions panel + timeline
 * slide, Camera + frame, hotspot marker…), respecting roles (ias-auth.js,
 * ias-collab.js). The hover label is the reader-preview chip of ias-guide.js.
 *
 * Public: IAS.clickEdit = { inject(html), route(target), setMode(on), get on, enabled() }
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.clickEdit) return;

  /* ═══════════════ in-frame runtime (stringified; preview only) ═══════════════ */
  function iasClickEditRuntime(CFG) {
    var W = window, D = document;
    var on = false, scale = 1;
    var SECS = CFG.secs || [];
    var ORIGIN = CFG.origin || "*";
    function post(m) {
      m.__iasCE = 1;
      try { W.parent.postMessage(m, ORIGIN); } catch (e) {}
    }
    function norm(t) { return String(t || "").replace(/\s+/g, " ").trim().slice(0, 160); }
    function mark(n, part, extra) {
      if (!n || n.nodeType !== 1) return;
      n.setAttribute("data-ias-part", part);
      if (extra) for (var k in extra) if (extra[k] != null) n.setAttribute("data-ias-" + k, extra[k]);
    }
    function q(root, sel) { return root ? root.querySelector(sel) : null; }
    function qa(root, sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }

    /* ── marking ── */
    function sections() {
      var out = [];
      var w = D.createTreeWalker(D.body, NodeFilter.SHOW_COMMENT), n, re = /^\s*(?:Article|3D|Hotspot|Video|Audio) Section (\d+)/;
      while ((n = w.nextNode())) {
        var m = re.exec(n.nodeValue || "");
        if (!m) continue;
        var e = n.nextSibling;
        while (e && e.nodeType !== 1) e = e.nextSibling;
        if (e) out.push({ el: e, i: parseInt(m[1], 10) - 1 });
      }
      return out;
    }
    var SKIP = /^(SCRIPT|STYLE|TEMPLATE)$/;
    // Text blocks of the section's rich text in Quill line order (lists: one line per item).
    function markContent(box, s, firstSkip) {
      if (!box) return;
      var line = 0, img = 0;
      Array.prototype.forEach.call(box.children, function (c) {
        if (c === firstSkip || SKIP.test(c.tagName)) return;
        if (c.matches(".ias-pq, .ias-stats, .ias-ba, .ias-ai-note, .ias-chapter-kicker, .ias-chapter-title, .ias-chapter-rule, .ias-chapter-sub, .ias-chapter-body, [data-ias-part]")) return;
        var lines = /^(UL|OL)$/.test(c.tagName) ? qa(c, ":scope > li") : [c];
        lines.forEach(function (b) {
          var part;
          if (s.tc && b.tagName === "P") {
            var st = q(b, "strong"), em = q(b, "em");
            if (st && norm(st.textContent) === norm(b.textContent)) part = "kicker";
            else if (em) part = "dek";
            else part = "byline";
          } else if (s.kp && b.tagName === "LI") part = "point:" + line;
          else if (b.tagName === "LI") part = "list-item:" + line;
          else if (/^H[1-6]$/.test(b.tagName)) part = "subheading:" + line;
          else part = "paragraph:" + line;
          mark(b, part, { line: line });
          qa(b, "img").forEach(function (im) { mark(im, "image:" + img, { img: img }); img++; });
          line++;
        });
      });
    }
    function markSection(x) {
      var el = x.el, s = SECS[x.i] || {};
      el.setAttribute("data-ias-edit-sec", s.uid || "#" + x.i);
      el.setAttribute("data-ias-edit-idx", x.i);
      if (s.type === "3d") { mark(el, "canvas"); return; }
      if (s.type === "video") { mark(el, "video"); return; }
      if (s.type === "audio") {
        mark(q(el, "h2"), "heading");
        mark(q(el, "audio"), "audio");
        return;
      }
      if (s.type === "hotspot") {
        mark(q(el, ".hotspot-container img"), "picture");
        qa(el, ".hotspot-marker").forEach(function (m, k) { mark(m, "hotspot-marker:" + k, { row: k }); });
        return;
      }
      if (s.type !== "article") return;
      var L = s.layout || "";
      var h2;
      if (L === "chapter") {
        mark(q(el, ".ias-chapter-kicker"), "kicker", { field: "kicker" });
        mark(q(el, ".ias-chapter-title"), "chapter");
        mark(q(el, ".ias-chapter-sub"), "subtitle", { field: "subtitle" });
        markContent(q(el, ".ias-chapter-body"), s);
        return;
      }
      if (L === "gallery-strip") {
        var head = q(el, ".ias-hs-head");
        h2 = head && q(head, ":scope > h2");
        mark(h2, "heading");
        markContent(head, s, h2);
        qa(el, ".ias-hs-card").forEach(function (f, k) {
          mark(f, "gallery-item:" + k, { row: k });
          mark(q(f, "img"), "gallery-item:" + k, { row: k, field: "src" });
          mark(q(f, "figcaption"), "gallery-item:" + k, { row: k, field: "caption" });
        });
        return;
      }
      if (L === "sticky-split") {
        var intro = q(el, ".ias-split-intro");
        h2 = intro && q(intro, ":scope > h2");
        mark(h2, "heading");
        markContent(intro, s, h2);
        qa(el, ".ias-split-img").forEach(function (im) { mark(im, "picture", { img: im.getAttribute("data-img") || 0 }); });
        qa(el, ".ias-step").forEach(function (st, k) { mark(q(st, ".ias-step-card") || st, "step:" + k, { row: k, field: "html" }); });
        return;
      }
      var box = q(el, ".article-content");
      h2 = box && q(box, ":scope > h2");
      mark(h2, s.tc ? "title" : "heading");
      if (L === "quote") {
        mark(q(el, ".ias-pq blockquote"), "quote", { field: "quote" });
        mark(q(el, ".ias-pq-name"), "attribution", { field: "attribution" });
        mark(q(el, ".ias-pq-role"), "role", { field: "role" });
      } else if (L === "stats") {
        qa(el, ".ias-stat").forEach(function (c, k) {
          mark(c, "stat:" + k, { row: k, field: "value" });
          mark(q(c, ".ias-stat-label"), "stat:" + k, { row: k, field: "label" });
        });
      } else if (L === "before-after") {
        ["b", "a"].forEach(function (w) {
          var side = w === "b" ? "before" : "after";
          mark(q(el, ".ias-ba-" + w + " img"), "picture", { field: side + ".src" });
          mark(q(el, ".ias-ba-" + w + " .ias-ba-lbl"), "label", { field: side + ".label" });
        });
        mark(q(el, ".ias-ba > figcaption"), "caption", { field: "caption" });
      }
      markContent(box, s, h2);
    }
    function markAll() {
      try { sections().forEach(markSection); } catch (e) {}
      if (on) setTabbable(true);
    }

    /* ── labels ── */
    function labelOf(n) {
      var p = n.getAttribute("data-ias-part") || "", f = n.getAttribute("data-ias-field") || "";
      var base = p.split(":")[0];
      if (base === "image" || base === "picture" || /(^|\.)src$/.test(f)) return "Replace picture";
      if (f === "caption" || base === "caption") return "Edit camera stop text";
      var L = {
        title: "Edit title", heading: "Edit title", chapter: "Edit chapter title", kicker: "Edit kicker", dek: "Edit summary line",
        byline: "Edit byline", paragraph: "Edit paragraph", "list-item": "Edit list item", point: "Edit key point", subheading: "Edit heading",
        quote: "Edit quote", attribution: "Edit attribution", role: "Edit role", subtitle: "Edit subtitle", label: "Edit label",
        step: "Edit step", "hotspot-marker": "Edit hotspot", canvas: "Edit camera here", video: "Edit video section", audio: "Edit audio section",
        "gallery-item": "Edit picture",
      };
      if (base === "stat") return f === "label" ? "Edit stat label" : "Edit stat";
      return L[base] || "Edit section";
    }
    var leafSel = "[data-ias-part]";
    function setTabbable(yes) {
      qa(D, leafSel).forEach(function (n) {
        if (yes) {
          if (n.querySelector(leafSel) && n.getAttribute("data-ias-part") !== "canvas") return; // parent of finer parts
          if (n.hasAttribute("data-ias-ce-tab")) return;
          if (n.hasAttribute("tabindex") || /^(A|BUTTON|INPUT|SELECT|TEXTAREA|AUDIO|VIDEO)$/.test(n.tagName)) return;
          n.setAttribute("data-ias-ce-tab", "1");
          n.setAttribute("tabindex", "0");
          n.setAttribute("role", "button");
          var snip = norm(n.textContent).slice(0, 60) || n.getAttribute("alt") || "";
          n.setAttribute("aria-label", labelOf(n) + (snip ? ": " + snip : ""));
        } else if (n.hasAttribute("data-ias-ce-tab")) {
          n.removeAttribute("data-ias-ce-tab");
          n.removeAttribute("tabindex");
          n.removeAttribute("role");
          n.removeAttribute("aria-label");
        }
      });
    }

    /* ── 3D state ── */
    function animComp() {
      try {
        var ce = D.querySelector("[unified-scroll-animator]");
        return ce && ce.components && ce.components["unified-scroll-animator"];
      } catch (e) { return null; }
    }
    function visibleCaption(x, y) {
      var list = qa(D, ".text-overlay");
      for (var i = 0; i < list.length; i++) {
        var o = list[i];
        if ((parseFloat(o.style.opacity) || 0) < 0.25) continue;
        var r = o.getBoundingClientRect();
        if (x == null || (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) return o;
      }
      return null;
    }
    function captionInfo(o) {
      var c = animComp();
      var sceneId = o.getAttribute("data-section");
      var spacer = D.querySelector('.scene-spacer[data-section-id="' + sceneId + '"]');
      var cur = c ? c.currentFrame + 1 : 0;
      var slide = null;
      if (c && c.textSlides) {
        c.textSlides.forEach(function (s) {
          var inCore = cur >= s.frameNumber && cur <= s.frameNumber + s.durationFrames;
          var near = cur >= s.frameNumber - 10 && cur <= s.frameNumber + s.durationFrames + 10;
          if (inCore && (!slide || !slide.core)) slide = { s: s, core: true };
          else if (near && !slide) slide = { s: s, core: false };
        });
      }
      var rec = spacer ? +spacer.getAttribute("data-recording-index") : -1;
      if (slide) {
        o.setAttribute("data-ias-part", "caption");
        o.setAttribute("data-ias-path", rec);
        o.setAttribute("data-ias-slide", slide.s.frameNumber);
      }
      return {
        part: "caption", kind: "caption", label: "Edit camera stop text",
        sec: spacer ? +spacer.getAttribute("data-ias-edit-idx") : -1,
        uid: spacer ? spacer.getAttribute("data-ias-edit-sec") : "",
        rec: rec, frame: c ? c.currentFrame : 0,
        slideFrame: slide ? slide.s.frameNumber : null,
        text: norm(o.textContent), el: o,
      };
    }
    function canvasInfo(spacer) {
      var c = animComp();
      var sid = spacer.getAttribute("data-section-id");
      var frame = 0;
      if (c && c.currentSection === sid) frame = c.currentFrame;
      else if (c && c.totalFrames) {
        var r = spacer.getBoundingClientRect(), vh = W.innerHeight;
        frame = Math.round(Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height))) * (c.totalFrames - 1));
      }
      return {
        part: "canvas", kind: "canvas", label: "Edit camera here",
        sec: +spacer.getAttribute("data-ias-edit-idx"), uid: spacer.getAttribute("data-ias-edit-sec"),
        rec: +spacer.getAttribute("data-recording-index"), frame: frame, el: spacer,
      };
    }

    /* ── resolve what is under the pointer / focused ── */
    function infoFor(n) {
      if (!n) return null;
      var part = n.getAttribute("data-ias-part");
      if (part === "canvas") {
        var cap = visibleCaption();
        return cap && n === D.activeElement ? captionInfo(cap) : canvasInfo(n);
      }
      var sec = n.closest("[data-ias-edit-sec]");
      if (!sec) return null;
      var num = function (k) { var v = n.getAttribute("data-ias-" + k); return v == null || v === "" ? null : +v; };
      return {
        part: part || "section", kind: "part", label: part ? labelOf(n) : "Edit section",
        sec: +sec.getAttribute("data-ias-edit-idx"), uid: sec.getAttribute("data-ias-edit-sec"),
        field: n.getAttribute("data-ias-field") || null, line: num("line"), img: num("img"), row: num("row"),
        text: part ? norm(n.textContent) : "", tag: n.tagName, el: n,
      };
    }
    function resolveAt(x, y) {
      var list = D.elementsFromPoint ? D.elementsFromPoint(x, y) : [D.elementFromPoint(x, y)];
      if (!list.length || !list[0]) return null;
      var top = list[0];
      if (top.id === "ias-ce-box") top = list[1];
      if (!top) return null;
      // reader chrome (toolbars, Ask box…) and controls outside the article: leave alone
      if (top !== D.body && top !== D.documentElement && !top.closest("[data-ias-edit-sec]")) return null;
      var secEl = null, hidden = null;
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (!e || e.nodeType !== 1 || e.id === "ias-ce-box") continue;
        var p = e.closest("[data-ias-part]");
        if (p && p === e && W.getComputedStyle(e).opacity === "0") { hidden = hidden || p; continue; } // hidden layer (next sticky picture) or not faded in yet
        if (p) {
          if (p.getAttribute("data-ias-part") === "canvas") {
            var cap = visibleCaption(x, y);
            return cap ? captionInfo(cap) : canvasInfo(p);
          }
          // labels that ignore the pointer (before/after) lie on top of the picture
          var fig = p.closest(".ias-ba");
          if (fig) {
            var lb = qa(fig, '[data-ias-part="label"]').filter(function (l) {
              var r = l.getBoundingClientRect();
              return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
            })[0];
            if (lb) return infoFor(lb);
          }
          return infoFor(p);
        }
        if (!secEl) secEl = e.closest("[data-ias-edit-sec]");
      }
      if (hidden) return infoFor(hidden);
      return secEl ? infoFor(secEl) : null;
    }

    /* ── outline box ── */
    var box = null, cur = null, hoverT = 0;
    function ensureBox() {
      if (box && box.isConnected) return box;
      box = D.createElement("div");
      box.id = "ias-ce-box";
      box.setAttribute("aria-hidden", "true");
      D.body.appendChild(box);
      return box;
    }
    function rectOf(info) {
      var r = info.el.getBoundingClientRect();
      // tall 3D / video spacers: outline only the visible part
      var t = Math.max(r.top, 0), b = Math.min(r.bottom, W.innerHeight);
      return { x: r.left, y: t, w: r.width, h: Math.max(0, b - t) };
    }
    function showBox(info) {
      var b = ensureBox(), r = rectOf(info);
      var bw = Math.max(1.5, 2 / scale);
      b.style.cssText = "left:" + (r.x - 3) + "px;top:" + (r.y - 3) + "px;width:" + (r.w + 6) + "px;height:" + (r.h + 6) + "px;border-width:" + bw + "px";
      b.hidden = false;
      return r;
    }
    function hide(noPost) {
      clearTimeout(hoverT);
      cur = null;
      if (box) box.hidden = true;
      if (!noPost) post({ type: "hover", none: true });
    }
    function strip(info) {
      var o = {};
      for (var k in info) if (k !== "el") o[k] = info[k];
      return o;
    }
    function same(a, b) { return a && b && a.el === b.el && a.part === b.part && a.slideFrame === b.slideFrame; }
    function hover(info) {
      if (same(info, cur)) return;
      clearTimeout(hoverT);
      if (!info) { if (cur) hide(); return; }
      cur = info;
      hoverT = setTimeout(function () {
        if (cur !== info) return;
        var m = strip(info);
        m.type = "hover";
        m.rect = showBox(info);
        post(m);
      }, 150);
    }
    function edit(info) {
      if (!info) return;
      var m = strip(info);
      m.type = "edit";
      post(m);
    }

    /* ── events ── */
    D.addEventListener("pointermove", function (e) {
      if (!on || e.pointerType === "touch") return;
      hover(resolveAt(e.clientX, e.clientY));
    }, { passive: true });
    D.addEventListener("mouseleave", function () { if (cur) hide(); });
    W.addEventListener("scroll", function () {
      if (!cur || !box || box.hidden) return;
      if (cur.part === "canvas" || cur.part === "caption") { hide(); return; }
      var m = strip(cur);
      m.type = "hover";
      m.rect = showBox(cur);
      post(m);
    }, { passive: true });
    var down = null;
    D.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY }; }, true);
    D.addEventListener("click", function (e) {
      if (!on || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 8) return; // a drag (slider, strip)
      var info;
      if (e.detail === 0 && e.target && e.target.closest) info = infoFor(e.target.closest("[data-ias-part]")); // keyboard "click"
      else info = resolveAt(e.clientX, e.clientY);
      if (!info) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      edit(info);
    }, true);
    D.addEventListener("keydown", function (e) {
      if (!on || (e.key !== "Enter" && e.key !== " ")) return;
      var t = e.target;
      if (!t || !t.hasAttribute || !t.hasAttribute("data-ias-ce-tab")) return;
      e.preventDefault();
      e.stopPropagation();
      edit(infoFor(t));
    }, true);
    D.addEventListener("focusin", function (e) {
      if (!on) return;
      var t = e.target;
      if (t && t.hasAttribute && t.hasAttribute("data-ias-ce-tab")) {
        var info = infoFor(t);
        cur = info;
        var m = strip(info);
        m.type = "hover";
        m.rect = showBox(info);
        post(m);
      }
    });
    D.addEventListener("focusout", function (e) {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-ias-ce-tab")) hide();
    });

    function setMode(v, s) {
      on = !!v;
      if (s > 0) scale = s;
      D.documentElement.classList.toggle("ias-ce-on", on);
      setTabbable(on);
      if (!on) hide(true);
    }
    W.addEventListener("message", function (e) {
      var d = e.data;
      if (!d || !d.__iasCE || e.source !== W.parent) return;
      if (ORIGIN !== "*" && e.origin !== ORIGIN) return;
      if (d.type === "mode") setMode(d.on, d.scale);
    });
    function boot() {
      markAll();
      post({ type: "ready" });
    }
    if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", boot);
    else boot();
    W.addEventListener("load", function () { markAll(); setTimeout(markAll, 1200); });
    W.__iasClickEdit = { mark: markAll, setMode: setMode, resolveAt: resolveAt };
  }

  var FRAME_CSS = [
    "#ias-ce-box{position:fixed;z-index:2147483000;pointer-events:none;border:2px solid #2E8C99;border-radius:6px;box-shadow:0 0 0 9999px rgba(27,26,23,.04);background:rgba(46,140,153,.06)}",
    "#ias-ce-box[hidden]{display:none}",
    "@media (prefers-reduced-motion:no-preference){html:not(.ias-rm) #ias-ce-box{transition:left .12s ease,top .12s ease,width .12s ease,height .12s ease}}",
    "html.ias-ce-on [data-ias-part],html.ias-ce-on [data-ias-edit-sec]{cursor:pointer}",
    "html.ias-ce-on [data-ias-ce-tab]:focus{outline:2px solid #2E8C99;outline-offset:3px}",
    "html.ias-ce-on [data-ias-ce-tab]:focus:not(:focus-visible){outline:none}",
  ].join("\n");

  /* ═══════════════ editor side ═══════════════ */
  var LS = "ias.clickedit.v1";
  var S = { on: true, current: -1 };
  try {
    var saved = JSON.parse(localStorage.getItem(LS) || "{}");
    if (typeof saved.on === "boolean") S.on = saved.on;
  } catch (e) {}

  function sections() {
    try {
      /* global articleStructure */
      return typeof articleStructure !== "undefined" ? articleStructure.sections : [];
    } catch (e) {
      return [];
    }
  }
  function frameEl() {
    var p = document.getElementById("ias-preview-pane");
    return p ? p.querySelector("iframe") : null;
  }
  function originOk(o) {
    return o === location.origin || (location.origin === "null" && o === "null");
  }
  function safeJson(o) {
    return JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }
  function inject(html) {
    html = String(html == null ? "" : html);
    if (html.indexOf('id="ias-ce-runtime"') >= 0) return html;
    var cfg = {
      origin: location.origin && location.origin !== "null" ? location.origin : "*",
      secs: sections().map(function (s) {
        s = s || {};
        return { uid: s.uid || "", type: s.type || "", layout: s.layout || "", tc: !!s.iasTitleCard, kp: !!s.iasKeyPoints };
      }),
    };
    var code = ("(" + iasClickEditRuntime.toString() + ")(" + safeJson(cfg) + ");").replace(/<\/script/gi, "<\\/script");
    var add = '<style id="ias-ce-css">\n' + FRAME_CSS + "\n</style>\n<script id=\"ias-ce-runtime\">\n" + code + "\n</script>\n";
    var end = html.lastIndexOf("</body>");
    return end >= 0 ? html.slice(0, end) + add + html.slice(end) : html + add;
  }

  /* ── edit mode ── */
  function readerMode() {
    try { return !!(IAS.preview && IAS.preview.state && IAS.preview.state.reader); } catch (e) { return false; }
  }
  function effective() { return S.on && !readerMode(); }
  function frameScale() {
    var w = document.querySelector("#ias-preview-pane .ias-pv-device");
    var s = w ? parseFloat(w.getAttribute("data-scale")) : 1;
    return s > 0 ? s : 1;
  }
  function sendMode() {
    var f = frameEl();
    if (!f || !f.contentWindow) return;
    try {
      f.contentWindow.postMessage({ __iasCE: 1, type: "mode", on: effective(), scale: frameScale() }, location.origin && location.origin !== "null" ? location.origin : "*");
    } catch (e) {}
    if (!effective()) chip(null);
  }
  function setMode(on) {
    S.on = !!on;
    try { localStorage.setItem(LS, JSON.stringify({ on: S.on })); } catch (e) {}
    if (toggleCb) toggleCb.checked = S.on;
    sendMode();
  }
  var toggleCb = null;
  function mountToggle() {
    var bar = document.querySelector("#ias-preview-pane .ias-pv-bar");
    if (!bar || bar.querySelector(".ias-ce-toggle")) return !!bar;
    var lbl = document.createElement("label");
    lbl.className = "ias-pv-auto ias-ce-toggle";
    lbl.title = "Click to edit: click any part of the article to edit it (Ctrl/⌘+click follows links). Off: read only.";
    toggleCb = document.createElement("input");
    toggleCb.type = "checkbox";
    toggleCb.checked = S.on;
    lbl.appendChild(toggleCb);
    lbl.appendChild(document.createTextNode(" Click to edit"));
    toggleCb.addEventListener("change", function () { setMode(toggleCb.checked); });
    var auto = bar.querySelector(".ias-pv-auto:not(.ias-ce-toggle)");
    var rm = bar.querySelector(".ias-pv-rm-only");
    var ref = rm && rm.nextSibling ? rm.nextSibling : auto;
    bar.insertBefore(lbl, ref || null);
    var f = frameEl();
    if (f) f.addEventListener("load", function () { setTimeout(sendMode, 0); });
    var pane = document.getElementById("ias-preview-pane");
    if (pane) new MutationObserver(sendMode).observe(pane, { attributes: true, attributeFilter: ["class"] });
    var dev = pane && pane.querySelector(".ias-pv-device");
    if (dev) new MutationObserver(function () { sendMode(); }).observe(dev, { attributes: true, attributeFilter: ["data-scale"] });
    return true;
  }

  /* ── hover chip (ias-guide.js) ── */
  function chip(d) {
    if (IAS.guide && typeof IAS.guide.partChip === "function") IAS.guide.partChip(d, d ? frameEl() : null);
  }

  /* ── helpers ── */
  function toast(msg, opts) {
    if (typeof IAS.toast === "function") IAS.toast(msg, opts || { kind: "info" });
    else console.info("[IAS.clickEdit]", msg);
  }
  function norm(t) { return String(t || "").replace(/\s+/g, " ").trim().slice(0, 160); }
  function wait(test, ms, cb) {
    var t0 = Date.now();
    (function poll() {
      var v = null;
      try { v = test(); } catch (e) {}
      if (v) return cb(v);
      if (Date.now() - t0 > ms) return cb(null);
      setTimeout(poll, 50);
    })();
  }
  function reduced() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }
  // Brief highlight over an element in the editor (an overlay: no change to Quill's DOM).
  function flash(el) {
    if (!el || !el.getBoundingClientRect) return;
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return;
    var f = document.createElement("div");
    f.className = "ias-ce-flash";
    f.setAttribute("aria-hidden", "true");
    f.style.left = r.left - 4 + "px";
    f.style.top = r.top - 3 + "px";
    f.style.width = r.width + 8 + "px";
    f.style.height = r.height + 6 + "px";
    document.body.appendChild(f);
    setTimeout(function () { f.classList.add("is-out"); }, reduced() ? 1400 : 900);
    setTimeout(function () { f.remove(); }, 1800);
  }
  function center(el) {
    if (!el) return;
    try { el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); } catch (e) { el.scrollIntoView(); }
  }

  /* ── section list highlight ── */
  function markRow(idx) {
    S.current = idx;
    var rows = document.querySelectorAll("#sections-list .project-list-item");
    Array.prototype.forEach.call(rows, function (r, i) {
      r.classList.toggle("ias-ce-current", i === idx);
      if (i === idx) r.setAttribute("aria-current", "true");
      else r.removeAttribute("aria-current");
    });
    var row = rows[idx];
    if (row && row.offsetParent) { try { row.scrollIntoView({ block: "nearest" }); } catch (e) {} }
  }

  /* ── roles ── */
  // need: "story" (words, captions, sections) | "scene" (camera) | "either" (pictures with hotspots)
  function needFor(d, s) {
    if (d.part === "canvas") return "scene";
    if (s && s.type === "hotspot" && (d.part === "picture" || /^hotspot-marker/.test(d.part))) return "either";
    return "story";
  }
  function permission(need) {
    var A = IAS.auth, can = function (a) { try { return !A || typeof A.can !== "function" || A.can(a); } catch (e) { return true; } };
    var story = can("editStory"), scene = can("editScene");
    var role = (A && A.role) || "";
    var cr = "";
    try { cr = (IAS.collab && IAS.collab.state && IAS.collab.state.status === "live" && IAS.collab.state.role) || ""; } catch (e) {}
    if (cr === "reviewer") { story = false; scene = false; role = "reviewer"; }
    else if (cr === "writer") scene = false;
    else if (cr === "3d-editor") { story = false; if (!role) role = "3d-editor"; }
    var ok = need === "story" ? story : need === "scene" ? scene : story || scene;
    if (ok) return { ok: true };
    if (role === "reviewer" || (!story && !scene)) return { ok: false, reviewer: true, why: "Reviewers can read and comment, but can't change the article." };
    if (need === "story") return { ok: false, why: "Your role works on Scene and Camera: the words and captions are for editors." };
    return { ok: false, why: "Your role can't change the camera: Scene and Camera are for editors and 3D editors." };
  }
  function partName(d) {
    return String(d.label || "Edit section").replace(/^Edit |^Replace /, "").replace(/^camera here$/, "camera");
  }
  function denied(p, d, idx) {
    var opts = { kind: "warning", timeout: 7000 };
    var live = false;
    try { live = !!(IAS.collab && IAS.collab.state && IAS.collab.state.status === "live" && typeof IAS.collab.openComments === "function"); } catch (e) {}
    if (p.reviewer && live) {
      opts.action = {
        label: "Add a comment here",
        onClick: function () {
          IAS.collab.openComments();
          var hint = "Section " + (idx + 1) + ", " + partName(d) + (d.text ? " (“" + d.text.slice(0, 50) + (d.text.length > 50 ? "…" : "") + "”)" : "") + ": ";
          wait(function () { return document.querySelector(".iasc-compose textarea"); }, 2000, function (ta) {
            if (!ta) return;
            if (!ta.value) ta.value = hint;
            ta.focus();
            try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
          });
        },
      };
    }
    toast(p.why, opts);
  }

  /* ── routing ── */
  function indexOf(d) {
    var secs = sections();
    if (d.uid && d.uid.charAt(0) !== "#") {
      for (var i = 0; i < secs.length; i++) if (secs[i] && secs[i].uid === d.uid) return i;
    }
    var n = +d.sec;
    return n >= 0 && n < secs.length ? n : -1;
  }
  function route(d) {
    if (!d) return;
    chip(null);
    var idx = indexOf(d);
    var s = sections()[idx];
    if (!s) {
      toast("That part changed since the preview was built. Try again in a moment.", { kind: "info" });
      if (IAS.preview && IAS.preview.scheduleRefresh) IAS.preview.scheduleRefresh();
      return;
    }
    var p = permission(needFor(d, s));
    if (!p.ok) return denied(p, d, idx);
    if (readerMode() && IAS.preview && IAS.preview.setReader) IAS.preview.setReader(false);
    markRow(idx);
    try {
      if (s.type === "3d") return d.part === "caption" ? openCaption(idx, s, d) : openCamera(idx, s, d);
      if (s.type === "hotspot") return openHotspot(idx, s, d);
      if (s.type === "article") return openText(idx, s, d);
      goStory();
      openSection(idx);
    } catch (e) {
      console.warn("[IAS.clickEdit] route failed", e);
      openSection(idx);
    }
  }
  function goStory() {
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("story", "article-structure-panel"); } catch (e) {}
    markRow(S.current);
  }
  function openSection(idx) {
    if (typeof window.editSection === "function") window.editSection(idx);
  }
  function activeModal(id) {
    var m = document.getElementById(id);
    return m && m.classList.contains("active") ? m : null;
  }

  /* text sections, title card, key points, layouts */
  function Q() {
    try {
      /* global articleSectionQuill */
      return typeof articleSectionQuill !== "undefined" ? articleSectionQuill : null;
    } catch (e) {
      return null;
    }
  }
  function openText(idx, s, d) {
    goStory();
    openSection(idx);
    wait(function () { return activeModal("article-section-modal"); }, 1500, function (m) {
      if (!m) return;
      setTimeout(function () {
        var base = String(d.part || "").split(":")[0];
        if (base === "title" || base === "heading" || base === "chapter") return focusTitle();
        if (d.field || (s.layout === "sticky-split" && base === "picture")) {
          var f = layoutField(m, s, d);
          if (f) return f;
        }
        if (d.img != null && base === "image") return quillImage(d.img);
        if (d.line != null) return quillLine(d.line, d.text);
        focusTitle(true);
      }, 60);
    });
  }
  function focusTitle(noSelect) {
    var t = document.getElementById("article-section-title");
    if (!t) return;
    center(t);
    t.focus({ preventScroll: true });
    if (!noSelect) try { t.select(); } catch (e) {}
    flash(t);
  }
  // the sticky-split media picture k -> its field (same order as IAS_ANIMATE's renderer)
  function splitImageField(s, k) {
    var d = s.data || {}, imgs = [], owner = [];
    var add = function (src, who) {
      if (!src) return;
      if (imgs.indexOf(src) >= 0) return;
      imgs.push(src);
      owner.push(who);
    };
    add(d.media && (d.media.src || d.media.url), { field: "media.src" });
    (d.steps || []).forEach(function (st, i) { if (st && typeof st === "object") add(st.src || st.url, { row: i, field: "src" }); });
    return owner[k] || { field: "media.src" };
  }
  function layoutField(m, s, d) {
    var field = d.field, row = d.row;
    if (s.layout === "sticky-split" && d.part === "picture") {
      var o = splitImageField(s, +d.img || 0);
      field = o.field;
      row = o.row != null ? o.row : null;
    }
    var box = m.querySelector(".ias-an-fields");
    if (!box) return null;
    var el = null;
    if (row != null) {
      var r = box.querySelectorAll(".ias-an-rows .ias-an-rowed")[row];
      el = r && r.querySelector('[data-k="' + field + '"]');
    } else {
      el = box.querySelector(':scope > label > [data-k="' + field + '"]');
    }
    if (!el) return null;
    var target = el.classList.contains("ias-an-img") ? el.querySelector(".ias-an-replace") || el.querySelector("input") : el;
    var lab = el.closest("label") || el;
    var hl = row != null ? el.closest(".ias-an-rowed") || lab : lab;
    center(hl);
    setTimeout(function () {
      target.focus({ preventScroll: true });
      if (target.select && target.tagName !== "BUTTON" && target.tagName !== "SELECT") try { target.select(); } catch (e) {}
      flash(hl);
    }, reduced() ? 0 : 250);
    return target;
  }
  function quillLine(n, text) {
    var q = Q();
    if (!q) return;
    try { q.update("silent"); } catch (e) {}
    var lines = q.getLines(0, q.getLength());
    if (!lines.length) return;
    var want = norm(text), pick = null, best = Infinity;
    if (want) {
      lines.forEach(function (l, i) {
        var t = norm(l.domNode.textContent);
        var hit = t === want || (want.length >= 24 && t.slice(0, 60) === want.slice(0, 60));
        if (hit && Math.abs(i - n) < best) { best = Math.abs(i - n); pick = l; }
      });
    }
    if (!pick) pick = lines[Math.min(Math.max(0, n), lines.length - 1)];
    var at = q.getIndex(pick);
    var len = Math.max(0, pick.length() - 1);
    center(pick.domNode);
    setTimeout(function () {
      q.focus();
      q.setSelection(at, len, "api");
      flash(pick.domNode);
    }, reduced() ? 0 : 250);
  }
  var replaceBtn = null;
  function quillImage(k) {
    var q = Q();
    if (!q) return;
    try { q.update("silent"); } catch (e) {}
    var img = q.root.querySelectorAll("img")[k];
    if (!img || !window.Quill) return;
    var blot = window.Quill.find(img);
    if (!blot || blot === q) return;
    var at = q.getIndex(blot);
    center(img);
    setTimeout(function () {
      q.setSelection(at, 1, "api");
      flash(img);
      showReplace(q, img);
    }, reduced() ? 0 : 250);
  }
  // "Replace picture…" next to a picture in the rich text (Quill has no such button).
  function showReplace(q, img) {
    if (replaceBtn) replaceBtn.remove();
    var host = img.closest(".modal-dialog") || document.body;
    var wrap = document.createElement("div");
    wrap.className = "ias-ce-replace";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ias-an-mini ias-an-replace";
    b.textContent = "Replace picture…";
    var file = document.createElement("input");
    file.type = "file";
    file.accept = "image/*";
    file.hidden = true;
    var x = document.createElement("button");
    x.type = "button";
    x.className = "ias-an-mini";
    x.setAttribute("aria-label", "Close");
    x.textContent = "✕";
    wrap.appendChild(b);
    wrap.appendChild(x);
    wrap.appendChild(file);
    replaceBtn = wrap;
    function place() {
      if (!img.isConnected || !wrap.isConnected) return;
      var r = img.getBoundingClientRect();
      wrap.style.left = Math.round(r.left + 8) + "px";
      wrap.style.top = Math.round(Math.max(8, r.top + 8)) + "px";
    }
    function done() {
      wrap.remove();
      if (replaceBtn === wrap) replaceBtn = null;
      window.removeEventListener("scroll", place, true);
    }
    document.body.appendChild(wrap);
    place();
    window.addEventListener("scroll", place, true);
    x.addEventListener("click", done);
    b.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      b.disabled = true;
      b.textContent = "Uploading…";
      var put = function (url) {
        var blot = window.Quill.find(img);
        if (!blot || blot === q) return done();
        var at = q.getIndex(blot);
        var alt = img.getAttribute("alt");
        q.deleteText(at, 1, "user");
        q.insertEmbed(at, "image", url, "user");
        if (alt) try { q.formatText(at, 1, "alt", alt, "user"); } catch (e) {}
        q.setSelection(at, 1, "api");
        done();
      };
      if (IAS.upload) {
        Promise.resolve(IAS.upload(f, { label: "Saving image" })).then(function (r) { put((r && r.url) || URL.createObjectURL(f)); }, function () { put(URL.createObjectURL(f)); });
      } else put(URL.createObjectURL(f));
    });
    var obs = new MutationObserver(function () {
      if (!host.closest(".modal-overlay") || !host.closest(".modal-overlay").classList.contains("active")) { done(); obs.disconnect(); }
    });
    var ov = host.closest(".modal-overlay");
    if (ov) obs.observe(ov, { attributes: true, attributeFilter: ["class"] });
    setTimeout(function () { b.focus({ preventScroll: true }); }, 30);
  }

  /* 3D: caption -> Story › 3D captions + timeline slide; canvas -> Camera + frame */
  function slideRows() {
    return Array.prototype.slice.call(document.querySelectorAll(".text-inputs-container .text-input-row"));
  }
  function openCaption(idx, s, d) {
    var rec = Number(s.recordingIndex);
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("story", { panel: "scroll-panel" }); } catch (e) {}
    if (IAS.timeline && IAS.timeline.selectPath) IAS.timeline.selectPath(rec);
    wait(function () {
      var sc = document.querySelector("[scroll-animator]");
      var c = sc && sc.components["scroll-animator"];
      return c && Number(c.currentRecordingIndex) === rec ? c : null;
    }, 1500, function () {
      setTimeout(function () {
        var rows = slideRows(), pick = -1;
        rows.forEach(function (r, i) {
          var fn = parseInt((r.querySelector(".frameNumber") || {}).value, 10);
          if (pick < 0 && d.slideFrame != null && fn === d.slideFrame) pick = i;
        });
        if (pick < 0 && d.text) {
          rows.forEach(function (r, i) { if (pick < 0 && norm(r.textContent).indexOf(d.text.slice(0, 40)) >= 0) pick = i; });
        }
        if (pick >= 0 && IAS.timeline && typeof IAS.timeline.openSlide === "function") {
          IAS.timeline.openSlide(pick);
          var clip = document.querySelector('.ias-tl-clip[data-index="' + pick + '"]');
          if (clip) { clip.classList.add("ias-ce-picked"); setTimeout(function () { clip.classList.remove("ias-ce-picked"); }, 1600); }
        } else {
          if (IAS.timeline && IAS.timeline.seek) IAS.timeline.seek((d.frame || 0) + 1);
          toast("Couldn’t find that camera stop in Camera › Camera stops; showing its moment instead.", { kind: "info" });
        }
      }, 120);
    });
  }
  function openCamera(idx, s, d) {
    var rec = d.rec >= 0 ? d.rec : Number(s.recordingIndex);
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("camera"); } catch (e) {}
    // the reader clicked the 3D view: show the 3D stage if its column is hidden
    try { if (IAS.columns && !IAS.columns.isOn("stage")) IAS.columns.set("stage", true); } catch (e) {}
    if (IAS.timeline && IAS.timeline.selectPath) IAS.timeline.selectPath(rec);
    setTimeout(function () {
      if (IAS.timeline && IAS.timeline.seek) IAS.timeline.seek(Math.round(d.frame || 0) + 1);
      var tl = document.querySelector(".ias-tl-playhead, .ias-tl");
      if (tl) flash(tl);
    }, 150);
  }

  /* hotspot section: marker -> marker editor; picture -> image upload; else section modal */
  function openHotspot(idx, s, d) {
    var list = typeof hotspotsList !== "undefined" ? hotspotsList : null; // eslint-disable-line no-undef
    var hs = list && list[s.hotspotIndex];
    var marker = /^hotspot-marker/.test(d.part);
    if (!hs || (!marker && d.part !== "picture") || typeof window.openHotspotModalForEdit !== "function") {
      goStory();
      return openSection(idx);
    }
    try { if (IAS.nav && IAS.nav.go) IAS.nav.go("scene", "hotspots-panel"); } catch (e) {}
    try { if (typeof window.selectHotspot === "function") window.selectHotspot(hs.id); } catch (e) {}
    var cont = document.getElementById("hotspot-canvas-container");
    var before = cont ? cont.querySelectorAll(".hotspot-marker").length : 0;
    window.openHotspotModalForEdit(hs);
    if (!marker) {
      wait(function () { return activeModal("hotspot-modal"); }, 1500, function () {
        // P3: the picture is chosen with "Choose picture…" now; the file input is hidden
        var up = document.getElementById("ias-hse-choose");
        if (!up || !up.getClientRects().length) up = document.getElementById("hotspot-image-upload");
        if (!up) return;
        center(up);
        up.focus({ preventScroll: true });
        flash(up);
      });
      return;
    }
    var n = (hs.markers || []).length;
    wait(function () {
      var all = cont ? cont.querySelectorAll(".hotspot-marker") : [];
      return all.length >= before + n && n ? all : null;
    }, 3000, function (all) {
      if (!all) return;
      var mk = all[all.length - n + Math.min(n - 1, Math.max(0, +d.row || 0))];
      if (!mk) return;
      center(mk);
      flash(mk);
      setTimeout(function () {
        mk.click();
        var ti = document.getElementById("hotspot-text-input");
        if (ti && activeModal("hotspot-info-modal")) setTimeout(function () { ti.focus(); flash(ti); }, 60);
      }, reduced() ? 0 : 300);
    });
  }

  /* ── messages from the preview ── */
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || d.__iasCE !== 1) return;
    var f = frameEl();
    if (!f || e.source !== f.contentWindow || !originOk(e.origin)) return;
    if (d.type === "ready") return sendMode();
    if (!effective()) return;
    if (d.type === "hover") return chip(d.none ? null : d);
    if (d.type === "edit") return route(d);
  });

  /* ── editor CSS ── */
  function injectCSS() {
    if (document.getElementById("ias-ce-editor-css")) return;
    var st = document.createElement("style");
    st.id = "ias-ce-editor-css";
    st.textContent = [
      ".ias-ce-flash{position:fixed;z-index:100000;pointer-events:none;border:2px solid var(--accent-2,#2E8C99);border-radius:6px;background:rgba(46,140,153,.14);opacity:1}",
      "@media (prefers-reduced-motion:no-preference){.ias-ce-flash{transition:opacity .8s ease}}",
      ".ias-ce-flash.is-out{opacity:0}",
      ".ias-ce-replace{position:fixed;z-index:100001;display:flex;gap:6px;padding:6px;border-radius:8px;background:var(--surface,#FBF8F2);box-shadow:0 4px 14px rgba(0,0,0,.25)}",
      "#sections-list .project-list-item.ias-ce-current{outline:2px solid var(--accent-2,#2E8C99);outline-offset:-2px}",
      ".ias-tl-clip.ias-ce-picked{outline:2px solid var(--accent,#D6452F);outline-offset:1px}",
      ".ias-guide-pvchip.is-part{min-height:26px;padding:0 12px;font-size:12px}",
    ].join("\n");
    document.head.appendChild(st);
  }

  function init() {
    injectCSS();
    var n = 0;
    (function tryMount() {
      if (mountToggle() || ++n > 40) return;
      setTimeout(tryMount, 250);
    })();
    var sl = document.getElementById("sections-list");
    if (sl) new MutationObserver(function () { if (S.current >= 0) markRow(S.current); }).observe(sl, { childList: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  IAS.clickEdit = {
    inject: inject,
    route: route,
    setMode: setMode,
    get on() { return S.on; },
    enabled: effective,
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-trust.js ===== */
try {
/* ias-trust.js — newsroom "responsible AI" features (plain JS, classic script, window.IAS).
 *
 * Principle (NYT / WSJ / WaPo / AP / Reuters / BBC practice): AI assists, a human
 * is responsible, readers are told.
 *
 *   1. Provenance   section.ai = { text, pictures, model, source, at, review:"needs"|"reviewed",
 *                                  reviewedBy, reviewedAt, flags:[…] }
 *                   kept in articleStructure.sections → saved, loaded and undone with the project.
 *                   Project-level settings live in data.trust (SceneManager capture/restore hooks,
 *                   like ias-brand.js). "AI" badges in Story › Article, dashed outline + tag on AI
 *                   pictures in the section editor.
 *   2. Disclosure   exported article / Reader preview: an "AI-assisted" note (end or byline) and
 *                   "AI illustration — not a photograph" captions + alt text on AI pictures.
 *                   Switching the note off while AI content exists needs a confirm with a reason.
 *   3. Review       checklist + per-section "Mark reviewed"; publishing (Download HTML, Publish…
 *                   ZIP / link / embed / video) is blocked until done or an editor overrides
 *                   (who / when / why recorded). Roles from ias-auth.js.
 *   4. Key points   Gemma writes 3 bullets from the article text only; every number is checked
 *                   against the article; the editor approves → section after the title card.
 *   5. Ask this article  reader Q&A in the export: keyword (BM25) retrieval over the article's own
 *                   passages, no model download. Opt-in per article.
 *
 * Public API (other modules, e.g. ias-assistant.js):
 *   IAS.trust.markAI(indexOrSection, {text, pictures, model, source})   AI changed this section
 *   IAS.trust.notePicture(src)            this picture was drawn by a local AI model
 *   window event "ias:ai-change" {detail:{index|indices, text, pictures, model, source}} = markAI
 *   IAS.trust.status() / blocksPublish() / openGate(onContinue) / openKeyPoints() / get() / set()
 *   IAS.trust.inject(html)                export hook (wraps IAS.uploads.finalize)
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.trust) return;

  var DEFAULT_NOTE = "Parts of this article were drafted with AI and reviewed by [newsroom].";
  var PIC_CAPTION = "AI illustration — not a photograph";
  var KP_LABEL_AI = "AI-generated summary, reviewed by editors";
  var KP_LABEL_MAN = "Summary selected from the article, reviewed by editors";
  var CHECKS = [
    { id: "facts", label: "Facts and numbers checked against the source" },
    { id: "quotes", label: "Quotes verified with the person or source" },
    { id: "pictures", label: "AI pictures labelled, or replaced by real photos" },
    { id: "names", label: "Names spelled correctly" },
  ];
  var MODEL_LABEL = { e2b: "Gemma 4 E2B", e4b: "Gemma 4 E4B" };

  function defaults() {
    return {
      v: 1,
      disclosure: { on: true, text: DEFAULT_NOTE, newsroom: "", position: "end", picCaption: PIC_CAPTION, off: null },
      checks: {},
      override: null,
      ask: { on: false },
      aiPics: [],
      webSources: [], // facts the editor checked online and accepted (ias-web.js): {claim, verdict, url, title, quote, at, by}
      log: [],
    };
  }
  var T = defaults();
  var sessionPics = {}; // every AI picture drawn in this tab (survives the project reset of a template build)

  /* ───────────────────────── helpers ───────────────────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function plain(html) {
    var d = IAS.inertDiv ? IAS.inertDiv() : document.implementation.createHTMLDocument("").createElement("div"); // inert: no onerror / requests
    d.innerHTML = String(html || "").replace(/<(br|\/p|\/li|\/h\d|\/blockquote|\/div)[^>]*>/gi, "$& ");
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  }
  function now() { return new Date().toISOString(); }
  function fmtWhen(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return String(iso);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function toast(msg, kind, timeout) {
    try { if (IAS.toast) return IAS.toast(msg, { kind: kind || "info", timeout: timeout }); } catch (e) {}
    try { if (typeof showNotification === "function") showNotification(msg, kind || "info"); } catch (e) {} // eslint-disable-line no-undef
  }
  function sections() {
    try { return typeof articleStructure !== "undefined" && articleStructure ? articleStructure.sections || [] : []; } catch (e) { return []; } // eslint-disable-line no-undef
  }
  function refreshList() {
    try { if (typeof updateSectionsList === "function") updateSectionsList(); } catch (e) {} // eslint-disable-line no-undef
  }
  function secTitle(s, i) {
    if (!s) return "Section " + (i + 1);
    var t = s.title || s.name || "";
    if (!t && s.data && s.data.title) t = s.data.title;
    if (!t && s.layout) t = s.layout.replace(/-/g, " ");
    if (s.iasTitleCard) t = (t || "Title") + " (title card)";
    return t || "Section " + (i + 1);
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* ── who is working: ias-auth.js account, else a name typed once on this computer ── */
  function who() {
    var A = IAS.auth;
    var u = A && A.user;
    if (u) return { name: u.name || u.email || "Account", role: u.role || null, account: true };
    return { name: lsGet("ias.trust.name") || "", role: null, account: false };
  }
  function roleOk(list) {
    var r = who().role;
    return !r || list.indexOf(r) >= 0;
  }
  function canReview() { return roleOk(["admin", "editor", "reviewer"]); }
  function canOverride() { return roleOk(["admin", "editor"]); }
  function canEditSettings() { return roleOk(["admin", "editor"]); }

  function modelLabel() {
    try {
      var k = IAS.ai && IAS.ai.loaded && IAS.ai.loaded();
      if (k) return MODEL_LABEL[k] || k;
    } catch (e) {}
    var saved = lsGet("ias.draft.model");
    return MODEL_LABEL[saved] || "Gemma 4 (local)";
  }

  function log(what) {
    var w = who();
    T.log.push({ at: now(), by: w.name || "(no name)", role: w.role || "", what: String(what) });
    if (T.log.length > 200) T.log = T.log.slice(-200);
  }

  function changed(label) {
    try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "trust" } })); } catch (e) {}
    if (label) { try { IAS.history && IAS.history.capture && IAS.history.capture(label); } catch (e) {} }
    renderAll();
  }

  /* ───────────────────────── AI pictures ───────────────────────── */
  // same key function in the export runtime (keep both in sync)
  function picKey(src) {
    var s = String(src || "").trim();
    if (!s) return "";
    if (/^data:/i.test(s)) return "d:" + s.length + ":" + s.slice(-48);
    s = s.split("#")[0].split("?")[0];
    return "f:" + s.slice(s.lastIndexOf("/") + 1);
  }
  function notePicture(src) {
    var k = picKey(src);
    if (!k) return;
    sessionPics[k] = 1;
    if (T.aiPics.indexOf(k) < 0) T.aiPics.push(k);
    editorPicCss();
  }
  function isAIPic(src) {
    var k = picKey(src);
    return !!k && (sessionPics[k] === 1 || T.aiPics.indexOf(k) >= 0);
  }
  var IMG_SRC_RE = /(data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+)|([^"'\s<>()\\]+\.(?:jpe?g|png|webp|gif))/gi;
  function sectionImages(sec) {
    var out = [];
    var json;
    try { json = JSON.stringify([sec.content || "", sec.data || null]); } catch (e) { return out; }
    json.replace(IMG_SRC_RE, function (m) { if (out.indexOf(m) < 0) out.push(m); return m; });
    return out;
  }
  function aiPicsIn(sec) { return sectionImages(sec).filter(isAIPic); }

  /* ───────────────────────── provenance ───────────────────────── */
  function newAI(o) {
    o = o || {};
    return {
      text: !!o.text,
      pictures: !!o.pictures,
      model: o.model || modelLabel(),
      source: o.source || "assistant",
      at: now(),
      review: "needs",
      reviewedBy: null,
      reviewedAt: null,
    };
  }
  function markAI(target, o) {
    o = o || {};
    var secs = sections();
    var sec = typeof target === "number" ? secs[target] : target;
    if (!sec || typeof sec !== "object") return false;
    var prev = sec.ai && typeof sec.ai === "object" ? sec.ai : null;
    var ai = newAI(o);
    if (prev) {
      ai.text = ai.text || !!prev.text;
      ai.pictures = ai.pictures || !!prev.pictures;
      // keep where the content came from when a later AI edit re-marks the section
      ["files", "webSources"].forEach(function (k) { if (prev[k] && !ai[k]) ai[k] = prev[k]; });
      if (prev.source && ai.source && prev.source !== ai.source && ai.source.indexOf(prev.source) < 0) ai.source = prev.source + " + " + ai.source;
      if (prev.flags && prev.flags.length && !(o.flags && o.flags.length)) ai.flags = prev.flags.slice(0, 30);
    }
    if (aiPicsIn(sec).length) ai.pictures = true;
    if (o.flags && o.flags.length) ai.flags = o.flags.slice(0, 30);
    if (o.note) ai.note = String(o.note).slice(0, 240); else if (prev && prev.note) ai.note = prev.note; // e.g. "Written from the AI's general knowledge"
    if (o.webSources && o.webSources.length) ai.webSources = o.webSources.slice(0, 20);
    if (o.reviewed) { ai.review = "reviewed"; ai.reviewedBy = o.reviewed.by; ai.reviewedAt = o.reviewed.at; }
    if (!ai.text && !ai.pictures) ai.text = true;
    sec.ai = ai;
    if (!o.reviewed) T.override = null; // new AI content: an earlier override no longer covers it
    if (!o.silent) {
      log("AI " + (ai.text ? "text" : "") + (ai.text && ai.pictures ? " + " : "") + (ai.pictures ? "pictures" : "") + " in “" + secTitle(sec, secs.indexOf(sec)) + "” (" + ai.source + ", " + ai.model + ")");
    }
    return true;
  }
  // pictures drawn by AI found in a section that is not marked yet (e.g. an AI picture pasted elsewhere)
  function scan() {
    var touched = false;
    sections().forEach(function (sec) {
      if (!sec || typeof sec !== "object") return;
      var pics = aiPicsIn(sec);
      pics.forEach(function (src) { var k = picKey(src); if (T.aiPics.indexOf(k) < 0) { T.aiPics.push(k); touched = true; } });
      if (pics.length && !(sec.ai && sec.ai.pictures)) {
        var keepText = sec.ai && sec.ai.text;
        markAI(sec, { pictures: true, text: !!keepText, source: (sec.ai && sec.ai.source) || "picture", model: "local picture model" });
        if (!keepText) sec.ai.text = false;
        touched = true;
      }
    });
    return touched;
  }

  function aiSections() {
    var out = [];
    sections().forEach(function (s, i) { if (s && s.ai && (s.ai.text || s.ai.pictures)) out.push({ i: i, sec: s }); });
    return out;
  }
  function anyAIPictures() {
    return sections().some(function (s) { return s && s.ai && s.ai.pictures; });
  }
  function status() {
    var ai = aiSections();
    var needs = ai.filter(function (x) { return x.sec.ai.review !== "reviewed"; });
    var picsNeeded = anyAIPictures();
    var open = CHECKS.filter(function (c) {
      if (c.id === "pictures" && !picsNeeded) return false;
      return !(T.checks[c.id] && T.checks[c.id].ok);
    });
    var aiAny = ai.length > 0;
    var incomplete = aiAny && (needs.length > 0 || open.length > 0);
    return {
      aiAny: aiAny,
      ai: ai,
      needs: needs,
      checksOpen: open,
      picsNeeded: picsNeeded,
      override: T.override,
      blocked: incomplete && !T.override,
      incomplete: incomplete,
    };
  }

  function markReviewed(i, on) {
    var sec = sections()[i];
    if (!sec || !sec.ai) return;
    if (!canReview()) { toast("Your role can't mark sections as reviewed.", "warning"); return; }
    var w = who();
    if (!w.name && !askName(function () { markReviewed(i, on); })) return;
    w = who();
    if (on === false) {
      sec.ai.review = "needs";
      sec.ai.reviewedBy = sec.ai.reviewedAt = null;
      log("Review undone for “" + secTitle(sec, i) + "”");
    } else {
      sec.ai.review = "reviewed";
      sec.ai.reviewedBy = w.name;
      sec.ai.reviewedAt = now();
      log("Reviewed “" + secTitle(sec, i) + "”");
    }
    refreshList();
    changed(on === false ? "Review undone" : "Section reviewed");
  }
  function setCheck(id, ok) {
    if (!canReview()) { toast("Your role can't tick the review checklist.", "warning"); renderAll(); return; }
    var w = who();
    if (!w.name && !askName(function () { setCheck(id, ok); })) { renderAll(); return; }
    w = who();
    T.checks[id] = ok ? { ok: true, by: w.name, at: now() } : { ok: false };
    var c = CHECKS.filter(function (x) { return x.id === id; })[0];
    log((ok ? "Checked: " : "Unchecked: ") + (c ? c.label : id));
    changed("Review checklist");
  }
  // The reviewer's name is asked once, inline (no window.prompt: Electron has none, and a
  // blocking dialog breaks the quiet design). askName(then, host) → true when a name is already
  // known (then is NOT called); otherwise shows the name field in the open review gate / panel
  // (or in `host`, e.g. the key points dialog), returns false and calls then() after Save.
  var nameAsk = false, namePending = null;
  // in-page yes/no (IAS.confirmDialog from ias-start.js; the trust modal as a fallback)
  function askYes(o) {
    if (IAS.confirmDialog) return IAS.confirmDialog(o);
    return new Promise(function (resolve) {
      var answered = false;
      var m = modal(o.title, "<p>" + esc(o.text || "") + "</p>", '<button type="button" data-x="no">Cancel</button><button type="button" class="pri" data-x="yes">' + esc(o.ok || "OK") + "</button>",
        { onClose: function () { if (!answered) resolve(false); } });
      m.el.addEventListener("click", function (e) {
        var x = e.target.getAttribute && e.target.getAttribute("data-x");
        if (x !== "yes" && x !== "no") return;
        answered = true; m.close(); resolve(x === "yes");
      });
    });
  }
  function askName(then, host) {
    if (who().name) return true;
    namePending = then || null;
    if (host) {
      if (!host.querySelector(".it-name")) host.insertAdjacentHTML("afterbegin", nameFieldHtml(host.id ? "h" + host.id : "k", true));
      focusNameField(host);
    } else {
      nameAsk = true;
      renderAll();
      focusNameField(gate ? gate.el : $(PANEL_ID));
      if (!gate && !visible($(PANEL_ID))) {
        try { IAS.nav && IAS.nav.go && IAS.nav.go("publish", PANEL_ID); } catch (e) {}
        setTimeout(function () { focusNameField($(PANEL_ID)); }, 120);
      }
    }
    toast("Type your name once: it is recorded with the review.", "info");
    return false;
  }
  function visible(n) { return !!(n && n.offsetParent !== null); }
  function focusNameField(root) {
    setTimeout(function () {
      var f = root && root.querySelector("[data-it=nameinput]");
      if (!f) return;
      try { f.scrollIntoView({ block: "nearest" }); } catch (e) {}
      f.focus();
      try { f.select(); } catch (e) {}
    }, 30);
  }
  function nameFieldHtml(suffix, force) {
    if (who().account || !(nameAsk || force)) return "";
    var id = "it-name-" + suffix;
    return '<div class="it-name"><label class="it-lbl" for="' + id + '">Your name (recorded with the review)</label>' +
      '<div class="it-name-row"><input id="' + id + '" type="text" data-it="nameinput" maxlength="80" autocomplete="name" value="' + esc(lsGet("ias.trust.name") || "") + '">' +
      '<button type="button" class="pri" data-it="namesave">Save name</button><button type="button" data-it="namecancel">Cancel</button></div></div>';
  }
  function saveName(box) {
    var input = box && box.querySelector("[data-it=nameinput]");
    var v = ((input && input.value) || "").trim();
    if (!v) { if (input) input.focus(); toast("Please type your name.", "warning"); return; }
    if (input) input.blur();
    lsSet("ias.trust.name", v.slice(0, 80));
    nameAsk = false;
    var then = namePending;
    namePending = null;
    document.querySelectorAll(".it-name").forEach(function (n) { n.remove(); });
    renderAll();
    if (then) then();
  }
  function cancelName() {
    nameAsk = false;
    namePending = null;
    document.querySelectorAll(".it-name").forEach(function (n) { n.remove(); });
    renderAll();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".it-name [data-it=namesave], .it-name [data-it=namecancel]");
    if (!b) return;
    e.stopPropagation();
    if (b.getAttribute("data-it") === "namesave") saveName(b.closest(".it-name"));
    else cancelName();
  }, true);
  document.addEventListener("keydown", function (e) {
    var t = e.target;
    if (!t || !t.matches || !t.matches(".it-name [data-it=nameinput]")) return;
    if (e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); saveName(t.closest(".it-name")); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); cancelName(); }
  }, true);

  /* ───────────────────────── project data hooks ───────────────────────── */
  function normalize(t) {
    var d = defaults();
    if (!t || typeof t !== "object") return d;
    var o = JSON.parse(JSON.stringify(t));
    d.disclosure = Object.assign(d.disclosure, o.disclosure && typeof o.disclosure === "object" ? o.disclosure : {});
    d.disclosure.position = d.disclosure.position === "byline" ? "byline" : "end";
    d.checks = o.checks && typeof o.checks === "object" ? o.checks : {};
    d.override = o.override && typeof o.override === "object" ? o.override : null;
    d.ask = { on: !!(o.ask && o.ask.on) };
    d.aiPics = Array.isArray(o.aiPics) ? o.aiPics.filter(function (k) { return typeof k === "string"; }) : [];
    d.log = Array.isArray(o.log) ? o.log.slice(-200) : [];
    d.webSources = Array.isArray(o.webSources) ? o.webSources.filter(function (x) { return x && typeof x.url === "string"; }).slice(-100) : [];
    return d;
  }
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasTrust) return true;
    var cap = proto.captureSceneData, res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { if (d && typeof d === "object") d.trust = JSON.parse(JSON.stringify(T)); } catch (e) {}
      return d;
    };
    proto.restoreScene = function (data) {
      var r = res.apply(this, arguments);
      try {
        T = normalize(data && data.trust);
        snapshotSigs();
        editorPicCss();
        renderAll();
      } catch (e) { console.warn("[IAS.trust] restore failed", e); }
      return r;
    };
    proto.__iasTrust = true;
    return true;
  }

  // AI drafts (ias-draft.js) build through IAS.templates.apply("ai-draft" | "ai-draft-tpl").
  // "ias:change" fires before the template's history capture, so the marks are in that undo step.
  // The assistant (ias-assistant.js) dispatches "ias:change" {source:"assistant"} after each action,
  // synchronously after re-rendering the section list. Sections whose words are new since the last
  // human-visible state were written by the model → mark them (pictures are caught by scan()).
  var lastSeen = null;
  function textSig(s) {
    var d = "";
    try { d = s.data ? JSON.stringify(s.data).replace(IMG_SRC_RE, "") : ""; } catch (e) {}
    return (s.title || "") + "\u0001" + plain(String(s.content || "").replace(/<img\b[^>]*>/gi, "")) + "\u0001" + d;
  }
  function snapshotSigs() {
    lastSeen = {};
    sections().forEach(function (s) { if (s) lastSeen[textSig(s)] = 1; });
  }
  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (!d || d.source !== "assistant") return;
    var secs = sections(), n = 0;
    if (lastSeen && (Object.keys(lastSeen).length || secs.length <= 1)) {
      secs.forEach(function (s) {
        if (!s || lastSeen[textSig(s)]) return;
        var sig = textSig(s).replace(/\u0001/g, "").trim();
        if (!sig) return;
        markAI(s, { text: true, source: "assistant", model: modelLabel() });
        n++;
      });
    }
    var pics = scan();
    snapshotSigs();
    if (n || pics) { decorateList(); setTimeout(renderAll, 0); }
  });
  window.addEventListener("ias:change", function (e) {
    var d = e && e.detail;
    if (d && d.source !== "assistant") setTimeout(snapshotSigs, 0);
    if (!d || d.source !== "template") return;
    var id = String(d.template || "");
    if (id === "ai-draft" || id === "ai-draft-tpl") {
      var m = modelLabel();
      sections().forEach(function (sec) { markAI(sec, { text: true, pictures: aiPicsIn(sec).length > 0, model: m, source: "draft", silent: true }); });
      log("AI draft created (" + m + "): " + sections().length + " sections need review");
      T.checks = {};
      T.override = null;
    } else if (id === "ai-data-story") {
      var n = aiSections().length;
      if (n) log("Data story created: " + n + " AI-written sections need review (numbers computed by the studio)");
      T.checks = {};
      T.override = null;
    }
    scan();
    editorPicCss();
    setTimeout(renderAll, 0);
  });
  window.addEventListener("ias:ai-change", function (e) {
    var d = (e && e.detail) || {};
    var list = Array.isArray(d.indices) ? d.indices : d.index != null ? [d.index] : [];
    list.forEach(function (i) { markAI(+i, d); });
    if (list.length) { refreshList(); changed("AI change marked"); }
  });

  /* ───────────────────────── editor CSS + badges ───────────────────────── */
  function ensureCss() {
    if ($("ias-trust-css")) return;
    var l = document.createElement("link");
    l.id = "ias-trust-css";
    l.rel = "stylesheet";
    l.href = "ias-trust.css";
    document.head.appendChild(l);
  }
  function editorPicCss() {
    var keys = Object.keys(sessionPics).concat(T.aiPics).filter(function (k, i, a) { return a.indexOf(k) === i; });
    var sel = [];
    keys.forEach(function (k) {
      if (k.indexOf("f:") === 0) {
        var f = k.slice(2).replace(/["\\]/g, "");
        if (f) sel.push('img[src$="/' + f + '"]', 'img[src="' + f + '"]');
      } else if (k.indexOf("d:") === 0) {
        var tail = k.slice(k.indexOf(":", 2) + 1).replace(/["\\]/g, "");
        if (tail.length > 20) sel.push('img[src$="' + tail + '"]');
      }
    });
    var st = $("ias-trust-pics");
    if (!st) { st = document.createElement("style"); st.id = "ias-trust-pics"; document.head.appendChild(st); }
    st.textContent = sel.length ? sel.join(",") + "{outline:3px dashed #c99a2e!important;outline-offset:2px}" : "";
    picTags();
  }
  function badgeHtml(sec) {
    var a = sec.ai;
    var what = [a.text ? "text" : "", a.pictures ? "pictures" : ""].filter(Boolean).join(" + ");
    var rev = a.review === "reviewed";
    var tip = "Made with AI (" + what + ", " + (a.model || "local model") + ")" + (rev ? " · reviewed by " + (a.reviewedBy || "?") + " " + fmtWhen(a.reviewedAt) : " · needs review");
    return '<span class="ias-trust-badge" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">AI' + (a.pictures ? ' <span aria-hidden="true">▣</span>' : "") + "</span>" +
      '<span class="ias-trust-chip ' + (rev ? "ok" : "needs") + '">' + (rev ? "Reviewed" : "Needs review") + "</span>" +
      (a.flags && a.flags.length && !rev ? '<span class="ias-trust-chip warn" title="Numbers not found in the source text or computed facts: ' + esc(a.flags.join(", ")) + '">Check numbers</span>' : "") +
      (a.quoteFlags && a.quoteFlags.length && !rev ? '<span class="ias-trust-chip warn" title="Quotes not found word for word in the source text: ' + esc(a.quoteFlags.join(" · ")) + '">Check quotes</span>' : "");
  }
  function decorateList() {
    var box = $("sections-list");
    if (!box) return;
    var items = box.querySelectorAll(".project-list-item");
    if (!items.length) items = box.children;
    var secs = sections();
    Array.prototype.forEach.call(items, function (item, i) {
      var sec = secs[i];
      var want = sec && sec.ai && (sec.ai.text || sec.ai.pictures) ? badgeHtml(sec) : "";
      var holder = item.querySelector(".ias-trust-tags");
      if ((holder ? holder.innerHTML : "") === want) return;
      if (!want) { if (holder) holder.remove(); return; }
      if (!holder) {
        holder = document.createElement("span");
        holder.className = "ias-trust-tags";
        var name = item.querySelector(".project-name") || item.firstElementChild || item;
        name.appendChild(holder);
      }
      holder.innerHTML = want;
    });
  }
  var listObs = null;
  function watchList() {
    var box = $("sections-list");
    if (!box || listObs) return !!box;
    listObs = new MutationObserver(function () { decorateList(); });
    listObs.observe(box, { childList: true, subtree: false });
    decorateList();
    return true;
  }
  // "AI illustration" tags over AI pictures in the article section editor (Quill)
  function picTags() {
    var ed = document.querySelector("#article-section-editor .ql-editor");
    var host = ed && ed.parentNode;
    if (!host) return;
    var layer = host.querySelector(".ias-trust-piclayer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "ias-trust-piclayer";
      layer.setAttribute("aria-hidden", "true");
      host.appendChild(layer);
      ed.addEventListener("scroll", picTags, { passive: true });
    }
    layer.textContent = "";
    var hr = host.getBoundingClientRect();
    Array.prototype.forEach.call(ed.querySelectorAll("img"), function (im) {
      if (!isAIPic(im.getAttribute("src"))) return;
      var r = im.getBoundingClientRect();
      if (r.bottom < hr.top || r.top > hr.bottom || !r.width) return;
      var t = document.createElement("span");
      t.className = "ias-trust-pictag";
      t.textContent = "AI picture";
      t.style.left = Math.max(0, r.left - hr.left + 6) + "px";
      t.style.top = Math.max(0, r.top - hr.top + 6) + "px";
      layer.appendChild(t);
    });
  }
  function watchEditor() {
    var modal = $("article-section-modal");
    if (!modal || modal.__iasTrust) return !!modal;
    modal.__iasTrust = true;
    new MutationObserver(function () { setTimeout(picTags, 60); }).observe(modal, { attributes: true, attributeFilter: ["class"], subtree: false });
    var ed = document.querySelector("#article-section-editor .ql-editor");
    if (ed) new MutationObserver(function () { clearTimeout(picTags._t); picTags._t = setTimeout(picTags, 120); }).observe(ed, { childList: true, subtree: true });
    window.addEventListener("resize", function () { setTimeout(picTags, 60); });
    return true;
  }

  /* ───────────────────────── Publish panel: AI & review ───────────────────────── */
  var PANEL_ID = "ias-trust-panel";
  function resolvedNote() {
    var nr = (T.disclosure.newsroom || "").trim() || "our editors";
    return String(T.disclosure.text || DEFAULT_NOTE).replace(/\[newsroom\]/gi, nr);
  }
  function reviewHtml(inDialog) {
    var st = status();
    var h = nameFieldHtml(inDialog ? "g" : "p");
    if (!st.aiAny) {
      h += '<p class="it-muted">No section is marked as made with AI. The checklist below is optional for this article.</p>';
    } else {
      h += '<ul class="it-list" aria-label="Sections made with AI">';
      st.ai.forEach(function (x) {
        var a = x.sec.ai, rev = a.review === "reviewed";
        var what = [a.text ? "text" : "", a.pictures ? "pictures" : ""].filter(Boolean).join(" + ");
        h += '<li class="' + (rev ? "ok" : "needs") + '"><div class="it-li-main"><span class="ias-trust-badge">AI</span> <b>' + esc(secTitle(x.sec, x.i)) + "</b>" +
          '<small>' + esc(what + " · " + (a.model || "") + " · " + (a.source || "") + " · " + fmtWhen(a.at)) + "</small>" +
          (rev ? '<small class="it-okline">Reviewed by ' + esc(a.reviewedBy || "?") + " · " + esc(fmtWhen(a.reviewedAt)) + "</small>" : '<small class="it-needline">Needs review</small>') +
          (a.flags && a.flags.length ? '<small class="it-warnline">Numbers not found in the source text or computed facts: ' + esc(a.flags.join(", ")) + "</small>" : "") +
          (a.note ? '<small class="it-warnline">' + esc(a.note) + "</small>" : "") +
          (a.webSources && a.webSources.length ? '<small class="it-src">Checked online: ' + esc(a.webSources.map(function (w) { return (w.title || w.url) + " (" + (w.verdict || "") + ")"; }).join(" · ")) + "</small>" : "") +
          (a.quoteFlags && a.quoteFlags.length ? '<small class="it-warnline">Quotes not found word for word in the source text: ' + esc(a.quoteFlags.map(function (q) { return "“" + String(q).slice(0, 90) + "”"; }).join(" · ")) + "</small>" : "") +
          '</div><div class="it-li-btns">' +
          (inDialog ? "" : '<button type="button" data-it="open" data-i="' + x.i + '">Open</button>') +
          (rev ? '<button type="button" data-it="unreview" data-i="' + x.i + '"' + (canReview() ? "" : " disabled") + ">Undo</button>"
            : '<button type="button" class="pri" data-it="review" data-i="' + x.i + '"' + (canReview() ? "" : ' disabled title="Your role cannot mark sections reviewed"') + ">Mark reviewed</button>") +
          "</div></li>";
      });
      h += "</ul>";
      if (st.needs.length > 1 && canReview()) h += '<p class="it-row"><button type="button" data-it="reviewall">Mark all ' + st.needs.length + " as reviewed…</button></p>";
    }
    h += '<fieldset class="it-checks"><legend>Before you publish</legend>';
    CHECKS.forEach(function (c) {
      var rec = T.checks[c.id] || {};
      var na = c.id === "pictures" && !st.picsNeeded;
      h += '<label class="it-check' + (na ? " na" : "") + '"><input type="checkbox" data-it="check" data-c="' + c.id + '"' + (rec.ok ? " checked" : "") + (na || !canReview() ? " disabled" : "") + "> <span>" + esc(c.label) +
        (c.id === "facts" && IAS.files && IAS.files.sourceLine && IAS.files.sourceLine() ? ' <small class="it-src">' + esc(IAS.files.sourceLine()) + "</small>" : "") + // files the AI draft was written from (ias-files.js)
        (c.id === "facts" && T.webSources && T.webSources.length ? ' <small class="it-src">' + esc(webSourcesLine()) + "</small>" : "") + // facts checked online (ias-web.js)
        (na ? " <small>(not needed: no AI pictures)</small>" : rec.ok ? " <small>✓ " + esc(rec.by || "") + " · " + esc(fmtWhen(rec.at)) + "</small>" : "") + "</span></label>";
    });
    h += "</fieldset>";
    // house style summary (ias-style.js) — information only, never blocks publishing
    try { if (IAS.style && IAS.style.reviewHtml) h += IAS.style.reviewHtml(); } catch (e) {}
    // gate status
    if (!st.aiAny) h += '<p class="it-gate ok" role="status">Ready to publish.</p>';
    else if (!st.incomplete) h += '<p class="it-gate ok" role="status">Review complete — ready to publish.</p>';
    else if (st.override) h += '<p class="it-gate warn" role="status">Review not finished, publishing allowed by an editor override: ' + esc(st.override.by) + " · " + esc(fmtWhen(st.override.at)) + " · “" + esc(st.override.reason) + '” <button type="button" data-it="clearoverride">Remove override</button></p>';
    else {
      var parts = [];
      if (st.needs.length) parts.push(st.needs.length + " section" + (st.needs.length > 1 ? "s" : "") + " need review");
      if (st.checksOpen.length) parts.push(st.checksOpen.length + " checklist item" + (st.checksOpen.length > 1 ? "s" : "") + " open");
      h += '<p class="it-gate blocked" role="status"><b>Publishing is blocked:</b> ' + esc(parts.join(", ")) + ".</p>";
      if (inDialog) { /* the dialog footer has its own override button */ }
      else if (canOverride()) h += '<p class="it-row"><button type="button" data-it="override">Publish without finishing (editor override)…</button></p>';
      else h += '<p class="it-muted">Only an editor or admin can override the review.</p>';
    }
    return h;
  }
  function webSourcesLine() {
    var urls = T.webSources.map(function (w) { return w.url; }).filter(function (u, i, a) { return a.indexOf(u) === i; });
    return "Facts checked online: " + T.webSources.length + ", sources: " + urls.slice(0, 5).map(function (u) { try { var x = new URL(u); return x.host + decodeURIComponent(x.pathname); } catch (e) { return u; } }).join(", ") + (urls.length > 5 ? " …" : "");
  }
  // an editor accepted a fact checked online: project record + the section that contains the claim
  function addWebSource(x) {
    if (!x || typeof x.url !== "string") return false;
    var rec = { claim: String(x.claim || "").slice(0, 300), verdict: String(x.verdict || ""), url: x.url, title: String(x.title || "").slice(0, 120), quote: String(x.quote || "").slice(0, 300), at: x.at || now(), by: who().name || "" };
    T.webSources.push(rec);
    if (T.webSources.length > 100) T.webSources = T.webSources.slice(-100);
    var key = (rec.claim.match(/\d[\d,.]*|[A-Z][a-z]{3,}/g) || []).slice(0, 3);
    sections().forEach(function (s) {
      if (!s || !s.ai || !key.length) return;
      var t = plain(s.content || "") + " " + (s.title || "") + " " + (s.data ? JSON.stringify(s.data) : "");
      if (key.every(function (k) { return t.indexOf(k) >= 0; })) { s.ai.webSources = (s.ai.webSources || []).concat([{ url: rec.url, title: rec.title, verdict: rec.verdict }]).slice(-20); }
    });
    log("Fact checked online (" + rec.verdict + "): “" + rec.claim.slice(0, 80) + "” — " + rec.url);
    refreshList();
    changed("Fact checked online");
    return true;
  }
  function panelHtml() {
    var D = T.disclosure;
    var st = status();
    var ed = canEditSettings();
    var w = who();
    var h = "<h3>AI review</h3>";
    h += '<p class="it-lead">Check everything the AI wrote or made before you publish, and choose what readers are told about it. ' +
      (w.account ? "You: <b>" + esc(w.name) + "</b> (" + esc(w.role || "") + ")." : (w.name ? "Reviewer name on this computer: <b>" + esc(w.name) + '</b> <button type="button" class="it-link" data-it="name">change</button>' : '<button type="button" class="it-link" data-it="name">Set your name for the review record</button>')) +
      ' <button type="button" class="it-link" data-help="ai-review">Help</button></p>';
    h += '<div class="it-sec"><h4>Made with AI · review</h4>' + reviewHtml(false) + "</div>";
    // disclosure
    h += '<div class="it-sec"><h4>Reader disclosure</h4>';
    h += '<label class="it-check"><input type="checkbox" data-it="discl"' + (D.on ? " checked" : "") + (ed ? "" : " disabled") + "> <span>Show an “AI-assisted” note to readers" + (st.aiAny ? "" : " <small>(appears only when the article has AI content)</small>") + "</span></label>";
    if (!D.on && D.off) h += '<p class="it-warnline">Switched off by ' + esc(D.off.by) + " · " + esc(fmtWhen(D.off.at)) + " · reason: “" + esc(D.off.reason) + "”</p>";
    h += '<label class="it-lbl" for="it-newsroom">Newsroom name (replaces [newsroom])</label><input id="it-newsroom" type="text" data-it="newsroom" value="' + esc(D.newsroom) + '" placeholder="e.g. the Metro desk"' + (ed ? "" : " disabled") + ">";
    h += '<label class="it-lbl" for="it-note">Wording</label><textarea id="it-note" rows="3" data-it="note"' + (ed ? "" : " disabled") + ">" + esc(D.text) + "</textarea>";
    h += '<div class="it-2"><div><label class="it-lbl" for="it-pos">Position</label><select id="it-pos" data-it="pos"' + (ed ? "" : " disabled") + '><option value="end"' + (D.position === "end" ? " selected" : "") + '>End of the article</option><option value="byline"' + (D.position === "byline" ? " selected" : "") + ">Under the byline (title card)</option></select></div>" +
      '<div><label class="it-lbl" for="it-cap">AI picture caption</label><input id="it-cap" type="text" data-it="cap" value="' + esc(D.picCaption) + '"' + (ed ? "" : " disabled") + "></div></div>";
    h += '<p class="it-preview" aria-label="Preview of the note"><b>Preview:</b> ' + esc(resolvedNote()) + "</p></div>";
    // key points
    var kp = sections().filter(function (s) { return s && s.iasKeyPoints; })[0];
    h += '<div class="it-sec"><h4>Key points</h4><p class="it-muted">Three bullets written from the article text only; every number is checked against the article. You approve them before they go in after the title card.</p>' +
      '<p class="it-row"><button type="button" class="pri" data-it="kp">' + (kp ? "Rewrite key points…" : "Write key points…") + "</button></p></div>";
    // ask this article
    h += '<div class="it-sec"><h4>Ask this article</h4><label class="it-check"><input type="checkbox" data-it="ask"' + (T.ask.on ? " checked" : "") + (ed ? "" : " disabled") + "> <span>Let readers ask questions. Answers are passages quoted from this article (keyword search in the reader's browser, no AI, nothing downloaded).</span></label></div>";
    // history
    if (T.log.length) {
      h += '<details class="it-sec it-log"><summary>Review record (' + T.log.length + ")</summary><ol>" + T.log.slice().reverse().slice(0, 60).map(function (l) {
        return "<li><small>" + esc(fmtWhen(l.at)) + " · " + esc(l.by) + (l.role ? " (" + esc(l.role) + ")" : "") + "</small> " + esc(l.what) + "</li>";
      }).join("") + "</ol></details>";
    }
    return h;
  }
  function renderPanel() {
    var p = $(PANEL_ID);
    if (!p) return;
    var a = document.activeElement;
    var keep = a && p.contains(a) && a.matches && a.matches("input[type=text],textarea") ? a.id : null;
    if (keep) return; // don't re-render under the user's typing; the change event re-renders
    p.innerHTML = panelHtml();
  }
  function renderAll() {
    renderPanel();
    var g = $("ias-trust-gate-body");
    if (g) g.innerHTML = reviewHtml(true);
    updateGateFoot();
    decorateList();
  }
  function onPanelClick(e) {
    var hb = e.target.closest && e.target.closest("[data-help]");
    if (hb) { try { IAS.help && IAS.help.open && IAS.help.open(hb.getAttribute("data-help")); } catch (err) {} return; }
    var b = e.target.closest && e.target.closest("[data-it]");
    if (!b) return;
    var k = b.getAttribute("data-it");
    var i = +b.getAttribute("data-i");
    if (k === "review") markReviewed(i, true);
    else if (k === "unreview") markReviewed(i, false);
    else if (k === "reviewall") {
      var n0 = status().needs.length;
      askYes({ title: "Mark all " + n0 + " AI sections as reviewed?", text: "Only do this if you have read and checked each of them.", ok: "Mark all reviewed" }).then(function (yes) {
        if (!yes) return;
        var doAll = function () {
          var st = status();
          var w = who();
          st.needs.forEach(function (x) { x.sec.ai.review = "reviewed"; x.sec.ai.reviewedBy = w.name; x.sec.ai.reviewedAt = now(); });
          log("Reviewed all " + st.needs.length + " AI sections");
          refreshList();
          changed("Sections reviewed");
        };
        if (who().name || askName(doAll)) doAll();
      });
    } else if (k === "open") {
      try { if (typeof editSection === "function") editSection(i); } catch (err) {} // eslint-disable-line no-undef
    } else if (k === "override") openOverride();
    else if (k === "clearoverride") { T.override = null; log("Override removed"); changed("Override removed"); }
    else if (k === "kp") openKeyPoints();
    else if (k === "name") { nameAsk = true; namePending = null; renderAll(); focusNameField(e.currentTarget && e.currentTarget.nodeType === 1 ? e.currentTarget : $(PANEL_ID)); }
  }
  function onPanelChange(e) {
    var t = e.target;
    var k = t && t.getAttribute && t.getAttribute("data-it");
    if (!k) return;
    var D = T.disclosure;
    if (k === "check") setCheck(t.getAttribute("data-c"), t.checked);
    else if (k === "discl") {
      if (t.checked) { D.on = true; D.off = null; log("Disclosure note switched on"); changed("Disclosure on"); }
      else {
        t.checked = true;
        if (!status().aiAny) { D.on = false; D.off = null; log("Disclosure note switched off (no AI content)"); changed("Disclosure off"); return; }
        openConfirmReason({
          title: "Switch off the AI disclosure?",
          body: "This article contains AI-made content. Readers will no longer be told. Newsroom policy usually requires the note; switching it off is recorded with your name and reason.",
          action: "Switch off the note",
          onOk: function (reason, name) {
            D.on = false;
            D.off = { by: name, at: now(), reason: reason };
            log("Disclosure note switched OFF — reason: " + reason);
            changed("Disclosure off");
          },
        });
      }
    } else if (k === "newsroom") { D.newsroom = t.value.trim().slice(0, 120); log("Disclosure newsroom: " + D.newsroom); changed("Disclosure wording"); }
    else if (k === "note") {
      var v = t.value.trim().slice(0, 600);
      if (!v && status().aiAny) { toast("The note can't be empty while the article has AI content. Switch it off instead (needs a reason).", "warning"); t.value = D.text; return; }
      D.text = v || DEFAULT_NOTE; log("Disclosure wording changed"); changed("Disclosure wording");
    } else if (k === "pos") { D.position = t.value === "byline" ? "byline" : "end"; changed("Disclosure position"); }
    else if (k === "cap") {
      var c = t.value.trim().slice(0, 120);
      if (!/\bAI\b/.test(c)) { toast("The caption must say that the picture was made with AI (include “AI”).", "warning"); t.value = D.picCaption; return; }
      D.picCaption = c; changed("AI picture caption");
    } else if (k === "ask") { T.ask.on = !!t.checked; log("Ask this article " + (T.ask.on ? "on" : "off")); changed("Ask this article"); }
  }
  function mountPanel() {
    var anchor = $("ias-brand-panel") || $("save-load-panel");
    if (!anchor) return false;
    if (!$(PANEL_ID)) {
      var p = document.createElement("div");
      p.id = PANEL_ID;
      p.className = "panel";
      anchor.parentNode.insertBefore(p, anchor.nextSibling);
      p.addEventListener("click", onPanelClick);
      p.addEventListener("change", onPanelChange);
    }
    try {
      var st = IAS.nav && IAS.nav.stages && IAS.nav.stages.filter(function (s) { return s.id === "publish"; })[0];
      if (st && !st.panels.some(function (x) { return x.id === PANEL_ID; })) {
        var at = -1;
        st.panels.forEach(function (x, j) { if (x.id === "ias-brand-panel" || x.id === "save-load-panel") at = j; });
        st.panels.splice(at + 1, 0, { id: PANEL_ID, label: "AI review" }); // A7 (was "Read-through (AI)")
      }
    } catch (e) {}
    renderPanel();
    return true;
  }

  /* ───────────────────────── dialogs ───────────────────────── */
  function modal(title, bodyHtml, footHtml, opts) {
    opts = opts || {};
    var prev = document.activeElement;
    var back = document.createElement("div");
    back.className = "ias-trust-back";
    back.innerHTML = '<div class="ias-trust-dlg' + (opts.wide ? " wide" : "") + '" role="dialog" aria-modal="true" aria-labelledby="ias-trust-dlg-t"><h2 id="ias-trust-dlg-t">' + esc(title) + '</h2><div class="it-body">' + bodyHtml + '</div><div class="it-foot">' + footHtml + "</div></div>";
    document.body.appendChild(back);
    function close() {
      back.remove();
      document.removeEventListener("keydown", key, true);
      try { prev && prev.focus && prev.focus(); } catch (e) {}
      if (opts.onClose) opts.onClose();
    }
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
    document.addEventListener("keydown", key, true);
    setTimeout(function () { var f = back.querySelector("textarea,input:not([disabled]),button.pri,button"); if (f) f.focus(); }, 30);
    return { el: back, close: close };
  }
  function openConfirmReason(o) {
    var w = who();
    var m = modal(o.title,
      "<p>" + esc(o.body) + '</p><label class="it-lbl" for="it-reason">Reason (required)</label><textarea id="it-reason" rows="3"></textarea>' +
      '<label class="it-lbl" for="it-who">Your name</label><input id="it-who" type="text" value="' + esc(w.name) + '"' + (w.account ? " readonly" : "") + ">" +
      '<p class="it-muted">Recorded: name, role, date and time, reason.</p>',
      '<button type="button" data-x="cancel">Cancel</button><button type="button" class="danger" data-x="ok">' + esc(o.action) + "</button>");
    m.el.addEventListener("click", function (e) {
      var x = e.target.getAttribute && e.target.getAttribute("data-x");
      if (x === "cancel") m.close();
      if (x !== "ok") return;
      var reason = m.el.querySelector("#it-reason").value.trim();
      var name = m.el.querySelector("#it-who").value.trim();
      if (reason.length < 4) { m.el.querySelector("#it-reason").focus(); toast("Please give a reason.", "warning"); return; }
      if (!name) { m.el.querySelector("#it-who").focus(); toast("Please give your name.", "warning"); return; }
      if (!w.account) lsSet("ias.trust.name", name.slice(0, 80));
      m.close();
      o.onOk(reason.slice(0, 500), name.slice(0, 80));
    });
    return m;
  }
  function openOverride(after) {
    if (!canOverride()) { toast("Only an editor or admin can override the review.", "warning"); return; }
    var st = status();
    openConfirmReason({
      title: "Publish without finishing the review?",
      body: "Still open: " + [st.needs.length ? st.needs.length + " AI section(s) not reviewed" : "", st.checksOpen.length ? st.checksOpen.map(function (c) { return c.label; }).join("; ") : ""].filter(Boolean).join(" · ") + ". You take responsibility as the editor.",
      action: "Override and allow publishing",
      onOk: function (reason, name) {
        T.override = { by: name, role: who().role || "", at: now(), reason: reason };
        log("Editor override — publishing allowed without full review. Reason: " + reason);
        changed("Review override");
        if (after) after();
      },
    });
  }

  /* ── the publish gate ── */
  var gate = null;
  function updateGateFoot() {
    if (!gate) return;
    var st = status();
    var go = gate.el.querySelector('[data-x="go"]');
    if (go) go.disabled = st.blocked;
    var ov = gate.el.querySelector('[data-x="override"]');
    if (ov) ov.hidden = !st.blocked || !canOverride();
  }
  function openGate(onContinue) {
    if (gate) { try { gate.close(); } catch (e) {} }
    var body = '<p class="it-lead">This article contains AI-made content. A person must check it before it is published.</p><div id="ias-trust-gate-body">' + reviewHtml(true) + "</div>";
    gate = modal("Review before publishing", body,
      '<button type="button" data-x="cancel">Not now</button><button type="button" data-x="override">Editor override…</button><button type="button" class="pri" data-x="go">' + (onContinue ? "Continue to publish" : "Done") + "</button>",
      { wide: true, onClose: function () { gate = null; } });
    var g = gate;
    g.el.addEventListener("click", function (e) {
      var x = e.target.getAttribute && e.target.getAttribute("data-x");
      if (x === "cancel") g.close();
      else if (x === "override") openOverride(function () { updateGateFoot(); });
      else if (x === "go" && !status().blocked) { g.close(); if (onContinue) setTimeout(onContinue, 30); }
      else onPanelClick(e);
    });
    g.el.addEventListener("change", onPanelChange);
    updateGateFoot();
    return g;
  }
  function blocksPublish() { return status().blocked; }
  function blockedMessage() {
    var st = status();
    return "Review needed before publishing: " + [st.needs.length ? st.needs.length + " AI section(s) need review" : "", st.checksOpen.length ? st.checksOpen.length + " checklist item(s) open" : ""].filter(Boolean).join(", ") + " (Publish › AI & review).";
  }
  // plain "Download HTML" export (index.html) — returnHTML callers (preview, ias-publish) pass through;
  // ias-publish.js checks blocksPublish() itself in buildArticleHTML.
  function wrapExport() {
    var f = window.exportCompleteArticleWithName;
    if (typeof f !== "function") return false;
    if (f.__iasTrust) return true;
    var w = function (name, options) {
      if (!(options && options.returnHTML) && blocksPublish()) {
        var self = this, args = arguments;
        openGate(function () { f.apply(self, args); });
        return undefined;
      }
      return f.apply(this, arguments);
    };
    w.__iasTrust = true;
    window.exportCompleteArticleWithName = w;
    return true;
  }

  /* ───────────────────────── Key points ───────────────────────── */
  function dataText(d, out, depth) {
    if (d == null || depth > 5) return;
    if (typeof d === "string") {
      if (/^(data:|blob:|https?:|#[0-9a-f]{3,8}$)/i.test(d) || /\.(jpe?g|png|webp|gif|mp4|glb|svg)$/i.test(d)) return;
      var t = plain(d);
      if (t) out.push(t);
    } else if (typeof d === "number") out.push(String(d));
    else if (Array.isArray(d)) d.forEach(function (x) { dataText(x, out, depth + 1); });
    else if (typeof d === "object") {
      if (d.value != null && (d.label != null || d.suffix != null)) {
        out.push((d.prefix || "") + d.value + (d.suffix || "") + " " + (d.label || ""));
        return;
      }
      Object.keys(d).forEach(function (k) { if (!/^(src|image|media|color|bg|background|anim|display|max|locale|decimals)$/i.test(k)) dataText(d[k], out, depth + 1); });
    }
  }
  function isEditorNote(s) { return /delete before publishing|notes for the editor/i.test((s.title || "") + " " + (s.content || "").slice(0, 200)); }
  function articleText() {
    var parts = [];
    sections().forEach(function (s) {
      if (!s || s.type !== "article" || s.iasKeyPoints || isEditorNote(s)) return;
      if (s.title) parts.push(s.title + (/[.!?:]$/.test(s.title) ? "" : "."));
      var c = plain(s.content);
      if (c) parts.push(c);
      if (s.data) { var o = []; dataText(s.data, o, 0); if (o.length) parts.push(o.join(". ")); }
    });
    return parts.join("\n");
  }
  // numbers as canonical strings: "12,400" → "12400", "$4.50" → "4.5", "18%" → "18"
  function numbersIn(text) {
    var out = [];
    String(text || "").replace(/\d[\d,]*(?:\.\d+)?/g, function (m) {
      var n = parseFloat(m.replace(/,(?=\d{3}\b)/g, "").replace(/,/g, ""));
      if (isFinite(n)) out.push({ raw: m.replace(/[.,]$/, ""), n: String(+n.toFixed(4)) });
      return m;
    });
    return out;
  }
  function checkNumbers(bullet, source) {
    var have = {};
    numbersIn(source).forEach(function (x) { have[x.n] = 1; });
    return numbersIn(bullet).filter(function (x) { return !have[x.n]; }).map(function (x) { return x.raw; });
  }
  function sentencesOf(t) { return (String(t).replace(/\s+/g, " ").match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || []).map(function (s) { return s.trim(); }).filter(Boolean); }
  function extractivePoints(text) {
    var paras = String(text).split("\n");
    var cands = [];
    paras.forEach(function (p, pi) {
      sentencesOf(p).forEach(function (s, si) {
        var w = s.split(/\s+/).length;
        if (w < 7 || w > 40) return;
        var score = (/\d/.test(s) ? 2 : 0) + (pi < 3 ? 1 : 0) + (si === 0 ? 0.5 : 0) - Math.abs(w - 20) / 30;
        cands.push({ s: s, score: score, at: pi * 100 + si });
      });
    });
    var picked = cands.sort(function (a, b) { return b.score - a.score; }).slice(0, 3).sort(function (a, b) { return a.at - b.at; });
    return picked.map(function (c) { return c.s; });
  }
  var KP_SYSTEM = "You write the \"Key points\" box for a news article. Use ONLY facts stated in the article. " +
    "Do not add facts, opinions, causes or numbers that are not in the article. Copy every number exactly as the article writes it. " +
    "Write exactly 3 bullet points, each one plain sentence of at most 25 words. Reply with JSON only: {\"points\":[\"...\",\"...\",\"...\"]}";
  function kpMessages(text) {
    return [{ role: "system", content: KP_SYSTEM }, { role: "user", content: "Article:\n\n" + text.slice(0, 12000) }];
  }
  function parsePoints(out) {
    var pts = null;
    try { var p = IAS.ai && IAS.ai.parse ? IAS.ai.parse(out).json : JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); pts = p && p.points; } catch (e) {}
    if (!Array.isArray(pts)) pts = String(out).split(/\n+/).map(function (l) { return l.replace(/^\s*([-*•]|\d+[.)])\s*/, "").trim(); }).filter(function (l) { return l.length > 10 && l.indexOf("{") < 0; });
    return pts.map(function (s) { return String(s).replace(/\s+/g, " ").trim(); }).filter(Boolean).slice(0, 3);
  }
  async function generatePoints(text, onStatus) {
    var A = IAS.ai;
    if (!A || !A.generate) throw Object.assign(new Error("The local AI module is not loaded."), { code: "noai" });
    if (!navigator.gpu) throw Object.assign(new Error("This browser has no WebGPU, so the local model can't run here."), { code: "nogpu" });
    if (A.isBusy && A.isBusy()) throw Object.assign(new Error("The AI model is busy with another job. Try again in a moment."), { code: "busy" });
    var key = lsGet("ias.draft.model");
    if (!MODEL_LABEL[key]) key = "e2b";
    if (!(A.loaded && A.loaded() === key)) {
      if (A.hasModel && !(await A.hasModel(key))) throw Object.assign(new Error("The AI isn’t set up on this computer yet (a one-time download of about " + ((A.models && A.models[key] && A.models[key].size) || "3–5 GB") + " from “Draft from my text”). “Pick sentences instead (no AI)” works without it."), { code: "missing" });
      onStatus("Loading " + MODEL_LABEL[key] + "…");
      await A.loadText(key);
    }
    onStatus("Writing key points with " + MODEL_LABEL[key] + "…");
    var out = await A.generate(kpMessages(text), function (t) { onStatus("Writing key points… " + t.length + " characters"); }, 320, { stop: A.jsonDone });
    return { points: parsePoints(out), model: MODEL_LABEL[key] };
  }
  function openKeyPoints() {
    var text = articleText();
    if (text.split(/\s+/).length < 40) { toast("Write the article first: key points need at least a few paragraphs of text.", "warning"); return; }
    if (!roleOk(["admin", "editor"])) { toast("Your role can't change the story text.", "warning"); return; }
    var state = { ai: true, model: "" };
    var m = modal("Key points",
      '<p class="it-muted">Three bullets from this article’s text only. Every number is checked against the article. Edit them, then approve.</p>' +
      '<p class="it-kp-status" role="status" aria-live="polite"></p>' +
      '<div class="it-kp-list"></div>',
      '<button type="button" data-x="cancel">Cancel</button><button type="button" data-x="extract">Pick sentences instead (no AI)</button><button type="button" data-x="gen">Write with AI</button><button type="button" class="pri" data-x="ok" disabled>Approve &amp; insert after title card</button>',
      { wide: true });
    var statusEl = m.el.querySelector(".it-kp-status");
    var list = m.el.querySelector(".it-kp-list");
    function setStatus(s, err) { statusEl.textContent = s || ""; statusEl.className = "it-kp-status" + (err ? " err" : ""); }
    function show(points) {
      list.innerHTML = points.map(function (p, i) {
        return '<div class="it-kp-item"><label class="it-lbl" for="it-kp-' + i + '">Point ' + (i + 1) + '</label><textarea id="it-kp-' + i + '" rows="2">' + esc(p) + '</textarea><p class="it-kp-check" aria-live="polite"></p></div>';
      }).join("");
      validate();
    }
    function validate() {
      var ok = true, n = 0;
      Array.prototype.forEach.call(list.querySelectorAll(".it-kp-item"), function (it) {
        var v = it.querySelector("textarea").value.trim();
        var c = it.querySelector(".it-kp-check");
        if (!v) { c.textContent = ""; return; }
        n++;
        var bad = checkNumbers(v, text);
        if (bad.length) { c.className = "it-kp-check warn"; c.textContent = "⚠ Not in the article: " + bad.join(", ") + ". Fix the number or remove it."; ok = false; }
        else { c.className = "it-kp-check ok"; c.textContent = numbersIn(v).length ? "✓ Every number appears in the article." : "✓ No numbers to check."; }
      });
      var btn = m.el.querySelector('[data-x="ok"]');
      btn.disabled = n === 0;
      btn.dataset.warn = ok ? "" : "1";
    }
    list.addEventListener("input", validate);
    var running = false;
    m.el.addEventListener("click", function (e) {
      var x = e.target.getAttribute && e.target.getAttribute("data-x");
      if (x === "cancel") { if (running) try { IAS.ai.interrupt(); } catch (err) {} m.close(); }
      else if (x === "extract") { state.ai = false; state.model = ""; show(extractivePoints(text)); setStatus("Three sentences picked from the article (no AI). Edit them if needed."); }
      else if (x === "gen" && !running) {
        running = true;
        e.target.disabled = true;
        generatePoints(text, setStatus).then(function (r) {
          state.ai = true; state.model = r.model;
          if (!r.points.length) throw new Error("The model did not return bullet points. Try again or pick sentences instead.");
          show(r.points);
          setStatus("Written by " + r.model + ". Check each point against the article.");
        }).catch(function (err) {
          setStatus((err && err.message) || String(err), true);
          if (!list.children.length) { state.ai = false; show(extractivePoints(text)); setStatus(((err && err.message) || String(err)) + " Showing sentences picked from the article instead (no AI).", true); }
        }).then(function () { running = false; e.target.disabled = false; });
      } else if (x === "ok") {
        var pts = Array.prototype.map.call(list.querySelectorAll("textarea"), function (t) { return t.value.trim(); }).filter(Boolean);
        if (!pts.length) return;
        var clean = !e.target.dataset.warn;
        var insert = function () { insertKeyPoints(pts, state, clean); m.close(); };
        (clean ? Promise.resolve(true) : askYes({ title: "Insert anyway?", text: "Some numbers are not in the article. The section will stay “Needs review”.", ok: "Insert anyway" })).then(function (yes) {
          if (!yes) return;
          if (who().name || askName(insert, m.el.querySelector(".it-body"))) insert();
        });
      }
    });
    if (navigator.gpu && IAS.ai && IAS.ai.generate) m.el.querySelector('[data-x="gen"]').click();
    else { state.ai = false; show(extractivePoints(text)); setStatus("No local AI available here (WebGPU or model missing): showing three sentences picked from the article. Edit them, then approve."); }
  }
  function insertKeyPoints(points, st, clean) {
    var secs = sections();
    var w = who();
    var label = st.ai ? KP_LABEL_AI : KP_LABEL_MAN;
    var html = "<ul>" + points.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul><p><em>" + esc(label) + "</em></p>";
    for (var i = secs.length - 1; i >= 0; i--) if (secs[i] && secs[i].iasKeyPoints) secs.splice(i, 1);
    var at = 0;
    secs.forEach(function (s, j) { if (s && s.iasTitleCard) at = j + 1; });
    var sec = { type: "article", title: "Key points", content: html, bgColor: "#ffffff", minHeight: 50, iasKeyPoints: true };
    try { if (IAS.history && IAS.history.flush) IAS.history.flush(); } catch (e) {}
    secs.splice(at, 0, sec);
    if (st.ai) {
      markAI(sec, { text: true, model: st.model || modelLabel(), source: "key points", reviewed: clean ? { by: w.name, at: now() } : null, silent: true });
      log("Key points (" + (st.model || "AI") + ") " + (clean ? "approved and inserted" : "inserted with unverified numbers"));
    } else log("Key points picked from the article (no AI) inserted");
    refreshList();
    changed("Key points");
    toast("Key points inserted after the title card.", "success");
  }

  /* ───────────────────────── export: runtime (self-contained, serialized) ───────────────────────── */
  function iasTrustRuntime(D) {
    "use strict";
    if (window.IAS_TRUST) return;
    window.IAS_TRUST = { v: 1 };
    var d = document;
    function key(s) {
      s = String(s || "").trim();
      if (!s) return "";
      if (/^data:/i.test(s)) return "d:" + s.length + ":" + s.slice(-48);
      s = s.split("#")[0].split("?")[0];
      return "f:" + s.slice(s.lastIndexOf("/") + 1);
    }
    function el(t, c, txt) { var e = d.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
    function pics() {
      if (!D.pics || !D.pics.length) return;
      var set = {};
      D.pics.forEach(function (k) { set[k] = 1; });
      [].forEach.call(d.querySelectorAll("img:not([data-ias-ai])"), function (im) {
        if (!set[key(im.getAttribute("src"))]) return;
        im.setAttribute("data-ias-ai", "1");
        var alt = im.getAttribute("alt") || "";
        if (!/^AI illustration/i.test(alt)) im.setAttribute("alt", "AI illustration" + (alt ? ": " + alt : ""));
        var fig = im.closest("figure");
        var fc = fig && fig.querySelector("figcaption");
        var tag = el("span", "ias-ai-cap", D.cap);
        if (fc) { fc.insertBefore(tag, fc.firstChild); return; }
        im.insertAdjacentElement("afterend", tag);
      });
    }
    function note() {
      if (!D.note || d.querySelector(".ias-ai-note")) return;
      if (D.note.pos === "byline") {
        var tc = d.querySelector('[data-ias-sec="0"] .article-content') || d.querySelector('[data-ias-sec="0"]');
        if (tc && D.titleCard) { var p = el("p", "ias-ai-note ias-ai-byline"); p.setAttribute("role", "note"); p.textContent = D.note.text; tc.appendChild(p); return; }
      }
      var all = d.querySelectorAll(".article-section, .scene-spacer, .video-spacer");
      var last = all[all.length - 1];
      if (!last) return;
      var a = el("aside", "ias-ai-note ias-ai-end");
      a.setAttribute("role", "note");
      a.setAttribute("aria-label", "About this article");
      var b = el("div", "ias-ai-in");
      b.appendChild(el("strong", null, "About this article"));
      b.appendChild(el("p", null, D.note.text));
      a.appendChild(b);
      last.insertAdjacentElement("afterend", a);
    }
    /* ── Ask this article: BM25 over the article's own passages ── */
    var STOP = " a an and are as at be been but by can could did do does for from had has have how i if in into is it its of on or that the their them then there these they this to was were what when where which who whom why will with would you your about after before does more most much many than also not no yes our we he she his her him say said says tell me please article story happen happened happens thing things know mean get got going ";
    function stem(w) {
      if (/\d/.test(w)) return w;
      if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + "y";
      else if (/(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
      else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
      if (w.length > 3 && /(ing|ed)$/.test(w) && w.replace(/(ing|ed)$/, "").length > 1) { w = w.replace(/(ing|ed)$/, ""); if (/([^aeiouls])\1$/.test(w)) w = w.slice(0, -1); }
      if (w.length > 2 && /e$/.test(w)) w = w.slice(0, -1);
      return w;
    }
    // text of an element; count-up numbers (.ias-count) read from their final value, blocks spaced
    function txt(e) {
      var k = e.cloneNode(true);
      [].forEach.call(k.querySelectorAll(".ias-count[data-count]"), function (x) { x.textContent = (x.getAttribute("data-prefix") || "") + x.getAttribute("data-count") + (x.getAttribute("data-suffix") || ""); });
      [].forEach.call(k.querySelectorAll("p,div,li,span.ias-count,br,h3,td,th,dd,dt"), function (x) { x.appendChild(d.createTextNode(" ")); });
      return (k.textContent || "").replace(/\s+/g, " ").trim();
    }
    function toks(t) {
      return String(t).toLowerCase().replace(/(\d),(\d)/g, "$1$2").match(/[a-z0-9\u00c0-\u024f]+/g) || [];
    }
    function terms(t) { return toks(t).filter(function (w) { return STOP.indexOf(" " + w + " ") < 0 && (w.length > 1 || /\d/.test(w)); }).map(stem); }
    var P = null, df = {}, avg = 1;
    function index() {
      if (P) return;
      P = [];
      [].forEach.call(d.querySelectorAll(".article-section"), function (sec) {
        if (sec.closest(".ias-ask") || sec.hasAttribute("data-ias-kp")) return;
        var h = sec.querySelector("h2");
        var head = h ? h.textContent.trim() : "";
        var els = sec.querySelectorAll("p, li, blockquote, h3, td, figcaption, .ias-stat, dd");
        var cur = null;
        [].forEach.call(els, function (e) {
          if (e.closest(".ias-ai-note, .ias-ai-cap") || (e.parentElement && e.parentElement.closest("p, li, blockquote, td, figcaption, .ias-stat, dd"))) return;
          var t = txt(e);
          if (!t) return;
          var n = t.split(" ").length;
          if (cur && cur.n < 14) { cur.text += " " + t; cur.n += n; return; }
          cur = { el: e, text: t, n: n, head: head };
          P.push(cur);
        });
        if (!els.length) {
          var t2 = txt(sec);
          if (t2) P.push({ el: sec, text: t2, n: t2.split(" ").length, head: head });
        }
      });
      var tot = 0;
      P.forEach(function (p, i) {
        p.tf = {};
        p.len = 0;
        terms(p.text).forEach(function (w) { p.tf[w] = (p.tf[w] || 0) + 1; p.len++; });
        terms(p.head).forEach(function (w) { p.tf[w] = (p.tf[w] || 0) + 0.3; }); // the section heading counts a little
        Object.keys(p.tf).forEach(function (w) { df[w] = (df[w] || 0) + 1; });
        tot += p.len;
        if (!p.el.id) p.el.id = "ias-ask-" + i;
      });
      avg = tot / Math.max(1, P.length);
    }
    function search(q) {
      index();
      var qt = terms(q).filter(function (w, i, a) { return a.indexOf(w) === i; });
      if (!qt.length || !P.length) return { qt: qt, hits: [] };
      var N = P.length, k1 = 1.2, b = 0.75;
      var idf = {}, all = 0;
      qt.forEach(function (w) { idf[w] = Math.log(1 + (N - (df[w] || 0) + 0.5) / ((df[w] || 0) + 0.5)); all += idf[w]; });
      var hits = P.map(function (p) {
        var s = 0, m = 0;
        qt.forEach(function (w) {
          var f = p.tf[w] || 0;
          if (!f) return;
          m += idf[w];
          s += idf[w] * (f * (k1 + 1)) / (f + k1 * (1 - b + b * p.len / avg));
        });
        return { p: p, s: s, cov: m / all };
      }).filter(function (h) { return h.s > 0; }).sort(function (a, c) { return c.s - a.s; });
      return { qt: qt, hits: hits };
    }
    function good(h) {
      // the passage must hold at least half of the question's weight (rare words count more:
      // a question about something the article never mentions fails), and score clearly
      return h.cov >= 0.5 && h.s >= 1;
    }
    function mark(text, qt) {
      var frag = d.createDocumentFragment();
      text.split(/(\s+)/).forEach(function (w) {
        var t = toks(w)[0];
        if (t && qt.indexOf(stem(t)) >= 0) frag.appendChild(el("mark", null, w));
        else frag.appendChild(d.createTextNode(w));
      });
      return frag;
    }
    function jump(e, p) {
      e.preventDefault();
      var red = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      p.el.scrollIntoView({ behavior: red ? "auto" : "smooth", block: "center" });
      p.el.setAttribute("tabindex", "-1");
      p.el.classList.add("ias-ask-hl");
      setTimeout(function () { try { p.el.focus({ preventScroll: true }); } catch (x) {} }, red ? 0 : 450);
      setTimeout(function () { p.el.classList.remove("ias-ask-hl"); }, 2600);
    }
    function ask() {
      var box = el("div", "ias-ask");
      var btn = el("button", "ias-ask-btn", "Ask this article");
      btn.type = "button";
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-controls", "ias-ask-panel");
      var pan = el("div", "ias-ask-panel");
      pan.id = "ias-ask-panel";
      pan.hidden = true;
      pan.setAttribute("role", "dialog");
      pan.setAttribute("aria-label", "Ask this article");
      var f = el("form");
      var lab = el("label", null, "Ask a question about this article");
      lab.setAttribute("for", "ias-ask-q");
      var row = el("div", "ias-ask-row");
      var inp = el("input");
      inp.id = "ias-ask-q";
      inp.type = "search";
      inp.autocomplete = "off";
      inp.maxLength = 200;
      inp.placeholder = "e.g. How much did it cost?";
      var go = el("button", null, "Ask");
      go.type = "submit";
      var x = el("button", "ias-ask-x", "×");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      row.appendChild(inp);
      row.appendChild(go);
      f.appendChild(lab);
      f.appendChild(row);
      var out = el("div", "ias-ask-out");
      out.setAttribute("aria-live", "polite");
      var fine = el("p", "ias-ask-fine", "Answers are passages quoted from this article, found by keyword search. No AI writes them.");
      pan.appendChild(x);
      pan.appendChild(f);
      pan.appendChild(out);
      pan.appendChild(fine);
      box.appendChild(pan);
      box.appendChild(btn);
      d.body.appendChild(box);
      function open(on) {
        pan.hidden = !on;
        btn.setAttribute("aria-expanded", on ? "true" : "false");
        if (on) inp.focus(); else btn.focus();
      }
      btn.onclick = function () { open(pan.hidden); };
      x.onclick = function () { open(false); };
      pan.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); open(false); } });
      f.onsubmit = function (e) {
        e.preventDefault();
        var q = inp.value.trim();
        out.textContent = "";
        if (!q) return;
        var r = search(q);
        var top = r.hits.filter(function (h) { return good(h, r.qt); });
        if (!top.length) { out.appendChild(el("p", "ias-ask-none", "This article doesn't say.")); return; }
        top = top.slice(0, top[1] && top[1].s >= top[0].s * 0.6 ? 2 : 1);
        out.appendChild(el("p", "ias-ask-from", "From this article:"));
        top.forEach(function (h) {
          var bq = el("blockquote");
          var t = h.p.text.length > 420 ? h.p.text.slice(0, 417) + "…" : h.p.text;
          bq.appendChild(mark(t, r.qt));
          out.appendChild(bq);
          var a = el("a", "ias-ask-jump", "Jump to this part" + (h.p.head ? " (" + h.p.head + ")" : ""));
          a.href = "#" + h.p.el.id;
          a.onclick = function (e) { jump(e, h.p); };
          out.appendChild(a);
        });
      };
      window.IAS_TRUST.ask = function (q) { var r = search(q); return r.hits.filter(function (h) { return good(h, r.qt); }).slice(0, 2).map(function (h) { return { text: h.p.text, id: h.p.el.id, score: +h.s.toFixed(2), coverage: +h.cov.toFixed(2) }; }); };
    }
    function run() {
      pics();
      note();
      if (D.ask && !d.querySelector(".ias-ask")) ask();
    }
    if (d.readyState === "loading") d.addEventListener("DOMContentLoaded", run); else run();
    window.addEventListener("load", pics);
    setTimeout(pics, 2500);
  }

  var EXPORT_CSS = [
    ".ias-ai-cap{display:block;margin:6px 0 0;font:600 12px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;letter-spacing:.02em;color:#5b564d}",
    ".ias-ai-cap::before{content:'';display:inline-block;width:8px;height:8px;margin:0 6px 1px 0;border-radius:2px;background:#c99a2e;vertical-align:middle}",
    ".ias-dark .ias-ai-cap{color:#e9e2d4}",
    ".ias-ai-end{position:relative;z-index:2;background:#f7f5f0;color:#1b1a17;padding:28px 16px 84px}",
    ".ias-ai-end .ias-ai-in{max-width:680px;margin:0 auto;border-top:1px solid #c9c2b4;padding-top:14px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}",
    ".ias-ai-end strong{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#6b6358;margin-bottom:4px}.ias-ai-end p{margin:0}",
    ".ias-ai-byline{font:italic 13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;opacity:.85;margin-top:10px}",
    "[data-ias-kp] .article-content{max-width:680px;margin:0 auto;border-top:3px solid #1b1a17;border-bottom:1px solid #c9c2b4;padding:12px 0 6px}",
    "[data-ias-kp] h2{font:700 13px/1.2 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif!important;letter-spacing:.12em;text-transform:uppercase;margin:0 0 10px!important}",
    "[data-ias-kp] ul{margin:0;padding-left:1.1em;list-style:square}[data-ias-kp] li{margin:0 0 8px;font-size:1.02em;line-height:1.45}",
    "[data-ias-kp] li::marker{color:#d6452f}[data-ias-kp] em{display:block;font:12px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#6b6358;margin-top:6px}",
    ".ias-ask{position:fixed;right:16px;bottom:16px;z-index:1250;font:14px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}",
    ".ias-ask-btn{min-height:44px;padding:0 16px;border-radius:22px;border:1px solid rgba(0,0,0,.15);background:#1b1a17;color:#fff;font:600 14px/1 inherit;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.2)}",
    ".ias-ask-panel{position:absolute;right:0;bottom:54px;width:min(380px,calc(100vw - 32px));max-height:min(70vh,560px);overflow:auto;background:#fff;color:#1b1a17;border-radius:12px;padding:14px 16px;box-shadow:0 12px 40px rgba(0,0,0,.3)}",
    ".ias-ask-panel label{display:block;font-weight:600;margin:0 28px 6px 0}.ias-ask-row{display:flex;gap:6px}",
    ".ias-ask-row input{flex:1;min-width:0;min-height:40px;border:1px solid #bdb5a8;border-radius:8px;padding:0 10px;font:inherit;color:inherit;background:#fff}",
    ".ias-ask-row button{min-height:40px;padding:0 14px;border-radius:8px;border:0;background:#d6452f;color:#fff;font:600 14px/1 inherit;cursor:pointer}",
    ".ias-ask-x{position:absolute;top:6px;right:8px;width:32px;height:32px;border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#5b564d}",
    ".ias-ask-from{margin:12px 0 4px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6b6358}",
    ".ias-ask-out blockquote{margin:0 0 4px;padding:8px 10px;border-left:3px solid #2e8c99;background:#f4f8f8;font:15px/1.5 Georgia,serif}",
    ".ias-ask-out mark{background:#fbe6a6;color:inherit}.ias-ask-jump{display:inline-block;margin:0 0 10px;color:#1f6a74;font-weight:600}",
    ".ias-ask-none{margin:12px 0 0;font-weight:600}.ias-ask-fine{margin:10px 0 0;font-size:12px;color:#6b6358}",
    ".ias-ask-hl{outline:3px solid #2e8c99;outline-offset:4px;transition:outline-color .6s}",
    ".ias-ask button:focus-visible,.ias-ask input:focus-visible,.ias-ask a:focus-visible{outline:2px solid #2e8c99;outline-offset:2px}",
    "@media print{.ias-ask{display:none}}",
  ].join("\n");

  function safeJson(o) {
    return JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }
  function exportData() {
    var st = status();
    var secs = sections();
    var used = {};
    secs.forEach(function (s) { if (s) aiPicsIn(s).forEach(function (src) { used[picKey(src)] = 1; }); });
    var keys = Object.keys(used);
    var D = T.disclosure;
    return {
      v: 1,
      note: st.aiAny && D.on ? { text: resolvedNote(), pos: D.position } : null,
      titleCard: !!(secs[0] && secs[0].iasTitleCard),
      cap: D.picCaption || PIC_CAPTION,
      pics: keys,
      ask: !!T.ask.on,
    };
  }
  function inject(html) {
    html = String(html == null ? "" : html);
    if (html.indexOf('id="ias-trust-runtime"') >= 0) return html;
    if (!/class="(article-section|scene-spacer|video-spacer)/.test(html)) return html;
    try { scan(); } catch (e) {}
    var secs = sections();
    // tag sections with their index (key points layout, byline note, provenance attribute)
    html = html.replace(/<!-- (?:Article|Hotspot|Audio) Section (\d+)[^>]*?-->(\s*)<section\b/g, function (m, n, ws) {
      var i = +n - 1, s = secs[i], extra = ' data-ias-sec="' + i + '"';
      if (s && s.iasKeyPoints) extra += ' data-ias-kp="1"';
      if (s && s.ai && (s.ai.text || s.ai.pictures)) extra += ' data-ias-ai="' + (s.ai.text ? "text" : "") + (s.ai.text && s.ai.pictures ? " " : "") + (s.ai.pictures ? "pictures" : "") + '"';
      return m + extra;
    });
    var data = exportData();
    var hasKp = secs.some(function (s) { return s && s.iasKeyPoints; });
    if (!data.note && !data.pics.length && !data.ask && !hasKp) return html;
    var bodyEnd = html.lastIndexOf("</body>");
    var headEnd = html.indexOf("</head>");
    if (bodyEnd < 0 || headEnd < 0 || headEnd > bodyEnd) return html;
    var src = ("(" + iasTrustRuntime.toString() + ")(" + safeJson(data) + ");").replace(/<\/script/gi, "<\\/script");
    html = html.slice(0, bodyEnd) + '<script id="ias-trust-runtime">\n' + src + "\n</script>\n" + html.slice(bodyEnd);
    return html.slice(0, headEnd) + '<style id="ias-trust-css-export">\n' + EXPORT_CSS + "\n</style>\n" + html.slice(headEnd);
  }
  function wrapFinalize() {
    var U = IAS.uploads;
    if (!U || typeof U.finalize !== "function") return false;
    if (U.finalize.__iasTrust) return true;
    var orig = U.finalize;
    var w = function (html) {
      try { html = inject(html); } catch (e) { console.warn("[IAS.trust] inject failed", e); }
      return orig.apply(this, [html].concat([].slice.call(arguments, 1)));
    };
    w.__iasTrust = true;
    // keep other wrappers' flags visible (ias-brand.js checks its own flag)
    for (var k in orig) if (Object.prototype.hasOwnProperty.call(orig, k)) w[k] = orig[k];
    U.finalize = w;
    return true;
  }

  /* ───────────────────────── boot ───────────────────────── */
  IAS.trust = {
    markAI: function (t, o) { var r = markAI(t, o); if (r) { refreshList(); changed("AI change marked"); } return r; },
    render: function () { try { renderAll(); } catch (e) {} }, // re-draw panel/gate (ias-style.js after quote flags change)
    notePicture: notePicture,
    isAIPicture: isAIPic,
    markReviewed: markReviewed,
    // reviewer name asked inline once (other check lists can reuse it): askName(then, host) → true when
    // known; nameField(host) re-draws a pending name field after the host was re-rendered
    askName: function (then, host) { return askName(then, host); },
    nameField: function (host) {
      if (!host || who().name || who().account || !(nameAsk || namePending)) return false;
      if (!host.querySelector(".it-name")) host.insertAdjacentHTML("afterbegin", nameFieldHtml("c", true));
      return true;
    },
    status: status,
    blocksPublish: blocksPublish,
    blockedMessage: blockedMessage,
    openGate: openGate,
    openKeyPoints: openKeyPoints,
    checkNumbers: checkNumbers,
    numbersIn: numbersIn,
    articleText: articleText,
    inject: inject,
    runtime: iasTrustRuntime,
    get: function () { return JSON.parse(JSON.stringify(T)); },
    set: function (o) { T = normalize(Object.assign(JSON.parse(JSON.stringify(T)), o || {})); changed("AI & review settings"); },
    CHECKS: CHECKS,
    addWebSource: addWebSource, // ias-web.js
  };
  // pictures drawn before this file loaded (ias-draft.js loads in <head>)
  (IAS.aiPictureLog || []).forEach(notePicture);

  // a person saving the article section editor: their words are the new baseline (not AI)
  // (a click on a modal's save button; programmatic saves — templates, the assistant — don't click)
  var saveHooked = false;
  function wrapSave() {
    if (saveHooked) return true;
    saveHooked = true;
    document.addEventListener("click", function (e) {
      var b = e.target && e.target.closest && e.target.closest(".modal-overlay button, .modal button");
      if (b && /save/i.test((b.getAttribute("onclick") || "") + " " + (b.id || "") + " " + b.textContent)) setTimeout(snapshotSigs, 0);
    }, true);
    return true;
  }
  function boot() {
    ensureCss();
    var tries = 0;
    (function again() {
      var a = patchSceneManager(), b = wrapFinalize(), c = wrapExport(), d = mountPanel(), e = watchList(), f = wrapSave();
      watchEditor();
      if (!(a && b && c && d && e && f) && ++tries < 60) setTimeout(again, 500);
      else { scan(); editorPicCss(); decorateList(); snapshotSigs(); }
    })();
    // ias-auth.js resolves later: re-render with the account name / role
    try { if (IAS.auth && IAS.auth.ready && IAS.auth.ready.then) IAS.auth.ready.then(function () { renderAll(); }); } catch (e) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
