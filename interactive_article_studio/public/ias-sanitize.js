/* ias-sanitize.js — one shared HTML sanitizer for article content (plain JS, classic script, window.IAS).
 *
 * Section / caption / hotspot / annotation / title-card HTML can come from other people (collaboration
 * rooms, opened or imported projects, autosaves), from pasted text, AI output or web lookups. It must
 * never run code in the editor, the preview or an exported page.
 *
 *   IAS.sanitizeHTML(html)        → safe HTML string. Allowlist of elements/attributes; parsed in an
 *                                   inert document (no scripts, no onerror, no image requests).
 *                                   Clean input comes back byte-for-byte unchanged.
 *   IAS.safeSetHTML(el, html)     → el.innerHTML = IAS.sanitizeHTML(html)
 *   IAS.inertDiv()                → a <div> owned by an inert document, for parsing HTML just to read
 *                                   text or structure (a detached div of the live page runs onerror)
 *   IAS.sanitizeData(obj)         → walks plain data (project JSON, collab messages) in place: strings
 *                                   with tags are sanitized; URL / colour / id / number fields lose
 *                                   characters that could break out of an attribute. Returns obj.
 *   IAS.sanitizeProject(data)     → sanitizeData + project-specific rules (scene text attributes)
 *   IAS.sanitizeRules             → the pure rules (url, style, attribute checks) — node-testable
 *
 * Removed: script, style, iframe/frame, object, embed, base, meta, link, form controls, template,
 * MathML, SVG scripting/animation/foreignObject, comments, every on* attribute, javascript:/vbscript:/
 * data: URLs (except data:image/png|jpeg|gif|webp|avif for images — AI pictures are data:image/jpeg),
 * style attributes with expression()/javascript:/url(non-image). The studio's own markup (figures,
 * img with data-anim, data-* attributes, inline styles, classes, aria, tables, video/audio, simple
 * inline SVG) passes unchanged.
 */
(function (root) {
  "use strict";
  var IAS = (root.IAS = root.IAS || {});
  if (IAS.sanitizeHTML) return;

  var HTML_NS = "http://www.w3.org/1999/xhtml";
  var SVG_NS = "http://www.w3.org/2000/svg";

  function set(s) {
    var o = Object.create(null);
    s.split(/\s+/).forEach(function (k) { if (k) o[k] = true; });
    return o;
  }

  // removed together with everything inside
  var DROP = set(
    "script style iframe frame frameset object embed applet base basefont meta link form input button select textarea " +
    "option optgroup datalist output keygen noscript noembed noframes xmp plaintext listing template title head math " +
    "param portal dialog slot marquee image"
  );
  // kept (with allowed attributes); any other HTML element is unwrapped (its children stay)
  var HTML_OK = set(
    "a abbr address article aside audio b bdi bdo blockquote br caption cite code col colgroup data dd del details dfn " +
    "div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark nav ol p " +
    "picture pre q rp rt ruby s samp section small source span strong sub summary sup table tbody td tfoot th thead " +
    "time tr track u ul var video wbr"
  );
  // inline SVG (charts, icons); unknown SVG elements (script, foreignObject, animate, set, a, image…) are removed
  var SVG_OK = set(
    "svg g path rect circle ellipse line polyline polygon text tspan textpath title desc defs marker " +
    "lineargradient radialgradient stop clippath mask pattern symbol use"
  );

  var GLOBAL_ATTR = set("class id title lang dir role hidden style translate");
  var TAG_ATTR = {
    a: set("href target rel name hreflang download type"),
    img: set("src alt width height loading decoding srcset sizes referrerpolicy"),
    video: set("src poster controls autoplay muted loop playsinline preload width height"),
    audio: set("src controls loop muted preload"),
    source: set("src type srcset media sizes"),
    track: set("src kind srclang label default"),
    td: set("colspan rowspan headers scope width align valign"),
    th: set("colspan rowspan headers scope abbr width align valign"),
    col: set("span width"),
    colgroup: set("span width"),
    table: set("summary width"),
    ol: set("start reversed type"),
    ul: set("type"),
    li: set("value"),
    time: set("datetime"),
    data: set("value"),
    blockquote: set("cite"),
    q: set("cite"),
    del: set("cite datetime"),
    ins: set("cite datetime"),
    details: set("open"),
    abbr: set("title"),
  };
  var SVG_ATTR = set(
    "id class style role focusable xmlns version viewbox preserveaspectratio width height x y x1 y1 x2 y2 cx cy r rx ry " +
    "fx fy d points transform pathlength fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-dasharray " +
    "stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit opacity clip-rule clip-path mask font-size " +
    "font-weight font-family font-style text-anchor dominant-baseline alignment-baseline letter-spacing word-spacing " +
    "text-decoration dx dy rotate textlength lengthadjust refx refy orient markerwidth markerheight markerunits " +
    "marker-start marker-mid marker-end offset stop-color stop-opacity gradientunits gradienttransform spreadmethod " +
    "patternunits patterncontentunits patterntransform clippathunits maskunits maskcontentunits visibility display " +
    "color vector-effect shape-rendering href xlink:href"
  );
  var URL_ATTR = { href: "href", src: "src", poster: "src", cite: "cite", srcset: "srcset" };
  // element ids that would shadow the studio's own globals (DOM clobbering)
  var RESERVED_ID = set(
    "IAS IAS_ANIMATE IAS_FX IAS_CINEMA articleStructure hotspotsList videosList audiosList annotationsList " +
    "sceneManagerInstance THREE AFRAME Quill showHotspotTooltip"
  );
  var TARGETS = set("_blank _self _parent _top");

  /* ───────────────────────── pure rules (node-testable) ───────────────────────── */

  // strip what browsers ignore inside a URL scheme (whitespace, controls, soft hyphen, zero-width chars)
  function squash(v) {
    return String(v == null ? "" : v).replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, "");
  }
  var DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif)(;[a-z0-9=.+\-]+)*,/i;
  // kind: "href" (links), "src" (img / poster / css url), "media" (video/audio/source/track), "cite"
  function urlOk(v, kind) {
    var s = squash(v);
    var m = /^([a-z][a-z0-9+.\-]*):/i.exec(s);
    if (!m) return true; // relative, #fragment, //host, empty
    var scheme = m[1].toLowerCase();
    if (scheme === "http" || scheme === "https") return true;
    if (kind === "href") return scheme === "mailto" || scheme === "tel" || scheme === "sms";
    if (kind === "src") return scheme === "blob" || (scheme === "data" && DATA_IMAGE.test(s));
    if (kind === "media") return scheme === "blob";
    return false;
  }
  function srcsetOk(v) {
    return String(v || "").split(",").every(function (part) {
      var u = part.trim().split(/\s+/)[0] || "";
      return !u || urlOk(u, "src");
    });
  }
  function decodeCss(s) {
    return String(s)
      .replace(/\/\*[\s\S]*?(\*\/|$)/g, "")
      .replace(/\\([0-9a-f]{1,6})[ \t\n\f\r]?/gi, function (_, h) {
        var n = parseInt(h, 16);
        try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; } catch (e) { return ""; }
      })
      .replace(/\\(.)/g, "$1");
  }
  // inline style: allowed unless it can run script or load a non-image URL
  function styleOk(v) {
    var s = decodeCss(v);
    if (/expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:|@import|<\s*\/?\s*style/i.test(s)) return false;
    var re = /url\s*\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, m;
    while ((m = re.exec(s))) if (!urlOk(m[2], "src")) return false;
    if (/url\s*\(/i.test(s.replace(re, ""))) return false; // unbalanced url(
    return true;
  }
  // one attribute on one element: true = keep
  function attrOk(tag, name, value, svg) {
    name = String(name).toLowerCase();
    if (/^on/.test(name)) return false;
    if (svg) {
      if (!SVG_ATTR[name]) return /^(aria-[a-z\-]+|data-[a-z0-9_.\-]+)$/.test(name);
      if (name === "href" || name === "xlink:href") return /^#[\w\-:.]*$/.test(String(value).trim());
      // inline SVG never loads anything: url() in a style may only point inside the document (#id)
      if (name === "style") return styleOk(value) && !/url\s*\(\s*(?!['"]?#)/i.test(decodeCss(value));
      if (/url\s*\(/i.test(value)) return /^\s*url\s*\(\s*['"]?#[\w\-:.]+['"]?\s*\)\s*$/i.test(value);
      return true;
    }
    if (/^(aria-[a-z\-]+|data-[a-z0-9_.\-]+)$/.test(name)) return true;
    if (!GLOBAL_ATTR[name] && !(TAG_ATTR[tag] && TAG_ATTR[tag][name])) return false;
    if (name === "style") return styleOk(value);
    if ((name === "id" || name === "name") && RESERVED_ID[String(value)]) return false;
    if (name === "target") return !!TARGETS[String(value).toLowerCase()];
    if (name === "srcset") return srcsetOk(value);
    if (URL_ATTR[name]) {
      var kind = URL_ATTR[name];
      if (kind === "src" && (tag === "video" || tag === "audio" || tag === "source" || tag === "track") && name === "src") kind = "media";
      if (tag === "video" && name === "poster") kind = "src";
      return urlOk(value, kind);
    }
    return true;
  }

  // plain-data fields that the editor/export put into attributes
  // (frames: picture lists of the interactive 2D "scrubber" block, ias-2d-blocks.js)
  var URL_KEY = /^(src|image|imageUrl|imgUrl|url|audioUrl|videoUrl|poster|href|link|thumb|thumbnail|logo|media|frames|normalMap|roughnessMap)$/i;
  var COLOR_KEY = /(^bg|color$|colour$|^background$)/i;
  var ID_KEY = /^(id|uid|sid|parent)$|Id$/;
  var NUM_KEY = /^(minHeight|scrollDuration|frameNumber|durationFrames|fontSize|maxWidth|recordingIndex|videoIndex|hotspotIndex|audioIndex|start|height|width)$/;
  // a non-HTML string field: neutralise attribute break-outs; returns the (maybe) new value
  function dataString(key, v) {
    var k = String(key || "");
    if (URL_KEY.test(k)) {
      var s = squash(v), m = /^([a-z][a-z0-9+.\-]*):/i.exec(s);
      if (m) {
        var sc = m[1].toLowerCase();
        if (sc === "javascript" || sc === "vbscript") return "";
        if (sc === "data" && !/^data:(image|audio|video)\//i.test(s)) return "";
        // test the unsquashed text: squash() glues "<svg onload=" into "<svgonload=" (no word boundary)
        if (sc === "data" && /^data:image\/svg/i.test(s) && /<script|\bon[a-z]+\s*=|javascript:/i.test(decodeURIComponentSafe(String(v)))) return "";
      }
      return v.replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E").replace(/`/g, "%60");
    }
    if (COLOR_KEY.test(k) && /[";<>{}`\\]|url\s*\(|expression|javascript/i.test(v)) return "";
    if (ID_KEY.test(k)) return v.replace(/["'`<>\\]/g, "");
    if (NUM_KEY.test(k) && /[^0-9.eE+\-\s%a-z]/i.test(v)) return (/^\s*[+\-]?[0-9.]+/.exec(v) || [""])[0].trim();
    if (/["'`]/.test(v) && /\bon[a-z]{3,}\s*=|javascript\s*:|vbscript\s*:/i.test(v)) {
      return v.replace(/"/g, "\u201d").replace(/'/g, "\u2019").replace(/`/g, "");
    }
    return v;
  }
  function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  var TAGLIKE = /<[a-zA-Z!\/?]/;

  /* ───────────────────────── DOM part (browser) ───────────────────────── */

  var inert = null;
  function inertDoc() {
    if (inert) return inert;
    if (typeof document === "undefined") return null;
    try { inert = document.implementation.createHTMLDocument(""); } catch (e) { inert = null; }
    return inert;
  }
  function inertDiv() {
    var d = inertDoc();
    if (d) return d.createElement("div");
    // last resort: a <template>'s content is inert too
    return document.createElement("template").content.appendChild(document.createElement("div"));
  }

  function classify(el, parent) {
    var ns = el.namespaceURI, name = String(el.localName || "").toLowerCase();
    var pns = parent.namespaceURI;
    if (ns === HTML_NS) {
      if (pns === SVG_NS) return "drop"; // HTML inside SVG is a namespace-confusion trick
      if (DROP[name]) return "drop";
      return HTML_OK[name] ? "keep" : "unwrap";
    }
    if (ns === SVG_NS) {
      if (!SVG_OK[name]) return "drop";
      if (name === "svg") return pns === HTML_NS || pns === SVG_NS ? "keep" : "drop";
      return pns === SVG_NS ? "keep" : "drop";
    }
    return "drop"; // MathML and anything else
  }
  function cleanAttrs(el, st) {
    var svg = el.namespaceURI === SVG_NS;
    var tag = String(el.localName || "").toLowerCase();
    for (var i = el.attributes.length - 1; i >= 0; i--) {
      var a = el.attributes[i];
      if (!attrOk(tag, a.name, a.value, svg)) {
        el.removeAttributeNode(a);
        st.removed++;
      }
    }
  }
  function clean(node, st) {
    var child = node.firstChild;
    while (child) {
      var next = child.nextSibling;
      if (child.nodeType === 1) {
        var v = classify(child, node);
        if (v === "drop") {
          node.removeChild(child);
          st.removed++;
        } else if (v === "unwrap") {
          clean(child, st);
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          node.removeChild(child);
          st.removed++;
        } else {
          cleanAttrs(child, st);
          clean(child, st);
        }
      } else if (child.nodeType !== 3) {
        node.removeChild(child); // comments, processing instructions, CDATA
        st.removed++;
      }
      child = next;
    }
  }
  function pass(html) {
    var d = inertDiv();
    d.innerHTML = html;
    var st = { removed: 0 };
    clean(d, st);
    return { html: d.innerHTML, removed: st.removed, div: d };
  }
  // The string must end where it seems to end: an unclosed tag, attribute, comment, <textarea>,
  // <svg> or <math> would swallow or re-namespace whatever the export puts after it.
  function closesCleanly(html) {
    var d = inertDiv();
    d.innerHTML = html + "<ias-sentinel></ias-sentinel>";
    var s = d.getElementsByTagName("ias-sentinel");
    if (s.length !== 1) return false;
    var e = s[0];
    if (e.namespaceURI !== HTML_NS || e.attributes.length) return false;
    for (var p = e.parentNode; p && p !== d; p = p.parentNode) if (p.namespaceURI !== HTML_NS) return false;
    return true;
  }
  function escText(t) {
    return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function sanitizeHTML(html) {
    if (html == null) return "";
    html = String(html);
    if (!TAGLIKE.test(html)) return html; // no tags: entities alone cannot create markup
    if (!inertDoc() && typeof document === "undefined") return escText(html);
    var p1 = pass(html);
    if (!p1.removed && closesCleanly(html)) return html; // clean: keep the author's exact markup
    // mutation-XSS guard: the result must be stable when parsed again
    var out = p1.html;
    for (var i = 0; i < 3; i++) {
      var p = pass(out);
      if (!p.removed && p.html === out && closesCleanly(out)) return out;
      out = p.html;
    }
    return escText(p1.div.textContent || "");
  }
  function safeSetHTML(el, html) {
    if (!el) return el;
    el.innerHTML = sanitizeHTML(html);
    return el;
  }

  function sanitizeData(obj, depth, key) {
    depth = depth || 0;
    if (obj == null || depth > 60) return obj;
    if (typeof obj === "string") return obj; // top-level strings: use sanitizeHTML
    if (Array.isArray(obj)) {
      for (var i = 0; i < obj.length; i++) {
        var v = obj[i];
        if (typeof v === "string") obj[i] = fixString(key, v);
        else if (v && typeof v === "object") sanitizeData(v, depth + 1, key);
      }
      return obj;
    }
    if (typeof obj !== "object") return obj;
    if (typeof Node !== "undefined" && obj instanceof Node) return obj;
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (typeof v === "string") {
        var nv = fixString(k, v);
        if (nv !== v) obj[k] = nv;
      } else if (v && typeof v === "object") sanitizeData(v, depth + 1, k);
    });
    return obj;
  }
  var BREAKOUT = /\bon[a-z]{3,}\s*=|javascript\s*:|vbscript\s*:/i;
  function fixString(key, v) {
    if (!TAGLIKE.test(v)) return dataString(key, v);
    var s = sanitizeHTML(v);
    if (URL_KEY.test(String(key || ""))) return dataString(key, s);
    // markup is safe now; text that would break out of an attribute (if some code put this
    // field into one unescaped) gets typographic quotes — only in text nodes, never in tags
    if (/["'`]/.test(s) && BREAKOUT.test(s)) {
      var d = inertDiv(), changed = false;
      d.innerHTML = s;
      var w = d.ownerDocument.createTreeWalker(d, 4), n;
      while ((n = w.nextNode())) {
        if (/["'`]/.test(n.nodeValue) && BREAKOUT.test(n.nodeValue)) {
          n.nodeValue = dataString("", n.nodeValue);
          changed = true;
        }
      }
      if (changed) s = d.innerHTML;
    }
    return s;
  }

  function sanitizeProject(data) {
    if (!data || typeof data !== "object") return data;
    try {
      sanitizeData(data);
      // loose scene texts: every key becomes an attribute on <a-troika-text>
      (Array.isArray(data.tooltips) ? data.tooltips : []).forEach(function (t) {
        if (t && typeof t === "object") Object.keys(t).forEach(function (k) { if (/^on/i.test(k) || /[^A-Za-z0-9_\-]/.test(k)) delete t[k]; });
      });
    } catch (e) {
      try { console.warn("[IAS.sanitize] project check failed", e); } catch (e2) {}
    }
    return data;
  }

  IAS.sanitizeHTML = sanitizeHTML;
  IAS.safeSetHTML = safeSetHTML;
  IAS.inertDiv = inertDiv;
  IAS.sanitizeData = sanitizeData;
  IAS.sanitizeProject = sanitizeProject;
  IAS.sanitizeRules = { urlOk: urlOk, styleOk: styleOk, attrOk: attrOk, srcsetOk: srcsetOk, dataString: dataString, classify: classify };

  if (typeof module !== "undefined" && module.exports) module.exports = IAS;
})(typeof window !== "undefined" ? window : globalThis);
