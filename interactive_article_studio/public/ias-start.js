/* ias-start.js — start screen / onboarding and project open/save
 * One file instead of 2 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-onboarding.js, ias-project.js
 */

/* The old "calm layout" (?ui=calm) was removed on 2026-11-26. Forget its saved switch and
 * settings so a browser that had it on simply opens the classic studio. */
try {
  ["ias.ui", "ias.calm.adv", "ias.calm.mode", "ias.calm.classic"].forEach(function (k) {
    try { localStorage.removeItem(k); } catch (e) {}
    try { sessionStorage.removeItem(k); } catch (e) {}
  });
} catch (e) {}

/* ===== was ias-onboarding.js ===== */
try {
/* IAS.onboarding — first-run "Start from a template" gallery (templates from
 * IAS.templates; plus Blank), legacy sample builder,
 * 5-step coach-mark tour, and inline empty / blocked states.
 * Uses the editor's own functions (camera-movement-recorder, scroll-animator,
 * openArticleSectionModal/saveArticleSection, open3DSectionModal/save3DSection,
 * #preloadGLTF) instead of writing DOM directly. Plain JS. */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.onboarding) return;

  var LS_KEY = "ias.onboarding.v1";
  var STAGE_PANEL = {
    scene: "scene-elements-panel",
    camera: "camera-panel",
    story: "scroll-panel",
    publish: "article-structure-panel",
  };

  function readFlags() {
    try {
      return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {};
    } catch (e) {
      return {};
    }
  }
  function writeFlags(patch) {
    try {
      var f = readFlags();
      for (var k in patch) f[k] = patch[k];
      localStorage.setItem(LS_KEY, JSON.stringify(f));
    } catch (e) {}
  }

  function toast(msg, type) {
    try {
      if (typeof IAS.toast === "function") return IAS.toast(msg, type);
      if (IAS.toast && typeof IAS.toast.show === "function") return IAS.toast.show(msg, type);
    } catch (e) {}
    if (typeof showNotification === "function") showNotification(msg, type || "info");
  }

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs)
      for (var k in attrs) {
        if (k === "text") n.textContent = attrs[k];
        else if (k === "class") n.className = attrs[k];
        else if (k === "onclick") n.addEventListener("click", attrs[k]);
        else n.setAttribute(k, attrs[k]);
      }
    (children || []).forEach(function (c) {
      if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return n;
  }
  function button(label, onclick, cls) {
    var b = el("button", { type: "button", class: cls || "", text: label });
    if (onclick) b.addEventListener("click", onclick);
    return b;
  }

  // ── Art: ComfyUI images in ui-assets/ if present, else inline SVG ────
  var ART_FILES = {
    hero: "ui-assets/hero-sample-project.png",
    "empty-stage": "ui-assets/empty-stage.png",
    "empty-camera-path": "ui-assets/empty-camera-path.png",
    "empty-story": "ui-assets/empty-story.png",
  };
  var artMissing = {};
  function svgFor(name) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 160 110");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var accent = "var(--accent, #D6452F)",
      teal = "var(--accent-2, #2E8C99)",
      ochre = "var(--ochre, #C99A2E)",
      ink = "var(--ink, #1B1A17)";
    var body;
    if (name === "empty-camera-path") {
      body =
        '<path d="M20 80 C 50 20, 110 20, 140 70" fill="none" stroke="' + teal + '" stroke-width="3" stroke-dasharray="6 6"/>' +
        '<rect x="8" y="70" width="26" height="18" rx="3" fill="' + ink + '"/><circle cx="34" cy="79" r="5" fill="' + accent + '"/>' +
        '<circle cx="140" cy="70" r="6" fill="' + ochre + '"/>';
    } else if (name === "empty-story") {
      body =
        '<rect x="30" y="14" width="100" height="82" rx="6" fill="none" stroke="' + ink + '" stroke-width="3"/>' +
        '<rect x="42" y="28" width="60" height="6" rx="3" fill="' + accent + '"/>' +
        '<rect x="42" y="44" width="76" height="4" rx="2" fill="' + ink + '" opacity=".35"/>' +
        '<rect x="42" y="56" width="70" height="4" rx="2" fill="' + ink + '" opacity=".35"/>' +
        '<rect x="42" y="68" width="50" height="4" rx="2" fill="' + ink + '" opacity=".35"/>' +
        '<circle cx="124" cy="88" r="12" fill="' + teal + '"/>';
    } else {
      // stage / hero: a little house on a ground plane
      body =
        '<ellipse cx="80" cy="92" rx="62" ry="10" fill="' + ink + '" opacity=".15"/>' +
        '<path d="M50 88 V56 L80 32 L110 56 V88 Z" fill="none" stroke="' + ink + '" stroke-width="3" stroke-linejoin="round"/>' +
        '<path d="M44 60 L80 30 L116 60" fill="none" stroke="' + accent + '" stroke-width="4" stroke-linejoin="round"/>' +
        '<rect x="72" y="66" width="16" height="22" fill="' + ochre + '"/>' +
        '<circle cx="128" cy="26" r="8" fill="' + teal + '"/>';
    }
    s.innerHTML = body;
    return s;
  }
  function art(name) {
    var wrap = el("span", { class: "ias-art", "aria-hidden": "true" });
    var file = ART_FILES[name] || ART_FILES["empty-stage"];
    if (artMissing[file]) {
      wrap.appendChild(svgFor(name));
      return wrap;
    }
    var img = el("img", { src: file, alt: "", decoding: "async" });
    img.addEventListener("error", function () {
      artMissing[file] = true;
      if (img.parentNode) img.parentNode.replaceChild(svgFor(name), img);
    });
    wrap.appendChild(img);
    return wrap;
  }

  // ── Navigation helper ────────────────────────────────────────────────
  function goStage(stage, sub) {
    try {
      if (IAS.nav && typeof IAS.nav.go === "function") {
        IAS.nav.go(stage, sub);
        return;
      }
    } catch (e) {}
    var id = STAGE_PANEL[stage];
    var p = id && document.getElementById(id);
    if (p && p.style.display !== "block" && typeof togglePanel === "function") togglePanel(id);
  }
  function refreshStatus() {
    try {
      IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus();
    } catch (e) {}
  }

  // ── Editor model accessors ───────────────────────────────────────────
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return e && e.components ? e.components["camera-movement-recorder"] : null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return e && e.components ? e.components["scroll-animator"] : null;
  }
  function recordings() {
    var r = recorder();
    return (r && r.allRecordings) || [];
  }
  function sections() {
    try {
      return typeof articleStructure !== "undefined" ? articleStructure.sections : [];
    } catch (e) {
      return [];
    }
  }
  function sceneAssetCount() {
    var s = document.querySelector("a-scene");
    if (!s) return 0;
    return s.querySelectorAll("[gltf-model], [gaussian-splatting], a-image, [hotspot-image], a-video").length;
  }
  function projectIsEmpty() {
    return !sections().length && !recordings().length && !sceneAssetCount();
  }

  function whenSceneReady() {
    return new Promise(function (resolve) {
      var s = document.querySelector("a-scene");
      var done = function () {
        // components attach on scene load; poll briefly for them
        var n = 0;
        (function wait() {
          if ((recorder() && scroller()) || n++ > 50) resolve();
          else setTimeout(wait, 100);
        })();
      };
      if (!s || s.hasLoaded) done();
      else s.addEventListener("loaded", done, { once: true });
    });
  }

  // ── Programmatic camera paths (same format as the recorder) ──────────
  // opts: radiusStart, radiusEnd, heightStart, heightEnd, target [x,y,z],
  //       frames, turns, startAngle (deg)
  function makePath(name, opts) {
    var o = opts || {};
    var frames = o.frames || 360;
    var r0 = o.radiusStart || 9,
      r1 = o.radiusEnd != null ? o.radiusEnd : r0;
    var h0 = o.heightStart != null ? o.heightStart : 2.5,
      h1 = o.heightEnd != null ? o.heightEnd : h0;
    var t = o.target || [0, 1, 0];
    var turns = o.turns != null ? o.turns : 1;
    var a0 = ((o.startAngle || 35) * Math.PI) / 180;
    var frameRate = 30;
    var rec = {
      name: name,
      step_1: { position: [], rotation: [], frameCount: 0, duration: 0, frameRate: frameRate },
      timestamp: new Date().toLocaleString(),
    };
    var T = window.THREE;
    for (var i = 0; i < frames; i++) {
      var k = frames > 1 ? i / (frames - 1) : 0;
      var e = k * k * (3 - 2 * k); // ease in-out
      var ang = a0 + e * turns * Math.PI * 2;
      var rad = r0 + (r1 - r0) * e;
      var x = t[0] + Math.sin(ang) * rad;
      var y = h0 + (h1 - h0) * e;
      var z = t[2] + Math.cos(ang) * rad;
      rec.step_1.position.push([+x.toFixed(3), +y.toFixed(3), +z.toFixed(3)]);
      var rx, ry;
      if (T) {
        var m = new T.Matrix4().lookAt(new T.Vector3(x, y, z), new T.Vector3(t[0], t[1], t[2]), new T.Vector3(0, 1, 0));
        var eu = new T.Euler().setFromRotationMatrix(m, "YXZ");
        rx = T.MathUtils.radToDeg(eu.x);
        ry = T.MathUtils.radToDeg(eu.y);
      } else {
        var dx = t[0] - x,
          dy = t[1] - y,
          dz = t[2] - z;
        ry = (Math.atan2(-dx, -dz) * 180) / Math.PI;
        rx = (Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)) * 180) / Math.PI;
      }
      rec.step_1.rotation.push([+rx.toFixed(2), +ry.toFixed(2), 0]);
    }
    rec.step_1.frameCount = frames;
    rec.step_1.duration = frames / frameRate;
    return rec;
  }

  // Adds a recording via the recorder component, mirroring its own save flow.
  function addRecording(rec) {
    var r = recorder();
    if (!r) throw new Error("Camera recorder not ready");
    r.allRecordings.push(rec);
    r.selectedRecordingIndex = r.allRecordings.length - 1;
    if (r.updateRecordingSelector) r.updateRecordingSelector();
    if (r.updateRecordingInfo) r.updateRecordingInfo();
    var s = scroller();
    if (s && s.updateRecordingSelector) s.updateRecordingSelector();
    return r.allRecordings.length - 1;
  }

  // Selects the path in the Text Slides panel (same as the user picking it)
  // and loads slides through scroll-animator.
  function setSlides(recIndex, slides) {
    var s = scroller();
    if (!s) return;
    var sel = document.getElementById("recording-select-scroll");
    if (sel) {
      sel.value = String(recIndex);
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      s.loadRecording(recIndex);
    }
    s.recordingTextSlides[recIndex] = slides.map(function (x) {
      return { text: x.text, frameNumber: x.frameNumber, durationFrames: x.durationFrames };
    });
    s.loadTextSlidesForRecording(recIndex);
  }

  function addArticleSection(title, html, bg) {
    if (typeof openArticleSectionModal === "function" && typeof saveArticleSection === "function") {
      openArticleSectionModal(-1);
      document.getElementById("article-section-title").value = title;
      try {
        articleSectionQuill.root.innerHTML = html;
      } catch (e) {}
      if (bg) document.getElementById("article-section-bg").value = bg;
      saveArticleSection();
    }
  }

  function add3DSection(name, recIndex, scrollDuration, withSlides) {
    if (typeof open3DSectionModal === "function" && typeof save3DSection === "function") {
      open3DSectionModal(-1);
      document.getElementById("3d-section-name").value = name;
      document.getElementById("3d-section-recording").value = String(recIndex);
      var d = document.getElementById("3d-section-duration");
      // (a new 3D section is 2 screens of scrolling unless the template says otherwise; was 3)
      if (d) d.value = scrollDuration || 200;
      var dv = document.getElementById("3d-section-duration-value");
      if (dv) dv.textContent = String(scrollDuration || 200);
      document.getElementById("3d-section-has-text").checked = !!withSlides;
      save3DSection();
    }
  }

  function loadSampleModel() {
    return new Promise(function (resolve) {
      var already = document.querySelector('a-scene [gltf-model*="foresthouse.glb"]');
      var b = document.getElementById("preloadGLTF");
      if (already || !b) return resolve();
      var settled = false;
      var finish = function () {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      var s = document.querySelector("a-scene");
      if (s) s.addEventListener("model-loaded", finish, { once: true });
      b.click(); // the editor's own "Samples → GLTF" handler
      setTimeout(finish, 6000);
    });
  }

  function p(text) {
    return "<p>" + text + "</p>";
  }

  var TEMPLATES = {
    product: {
      title: "Product reveal",
      path: { name: "Product turntable", radiusStart: 4.5, radiusEnd: 3, heightStart: 1.8, heightEnd: 1.1, target: [0, 0.8, 0], frames: 300, turns: 1 },
      slides: [
        { text: "<p><strong>Introducing [product]</strong></p>", frameNumber: 15, durationFrames: 70 },
        { text: "<p>Call out a key detail here.</p>", frameNumber: 110, durationFrames: 70 },
        { text: "<p>And one more reason to care.</p>", frameNumber: 205, durationFrames: 70 },
      ],
      before: [{ title: "Meet [product]", html: p("One sentence that says what it is and who it is for.") }],
      sceneName: "The reveal",
      scrollDuration: 350,
      after: [{ title: "Specs", html: "<ul><li>Spec one</li><li>Spec two</li><li>Spec three</li></ul>" }],
      hint: "Add your product model in Scene, centred at the origin.",
    },
    place: {
      title: "Place story",
      path: { name: "Arrival fly-in", radiusStart: 16, radiusEnd: 7, heightStart: 7, heightEnd: 1.8, target: [0, 1, 0], frames: 420, turns: 0.5, startAngle: 200 },
      slides: [
        { text: "<p><strong>Arriving at [place]</strong></p>", frameNumber: 20, durationFrames: 90 },
        { text: "<p>What you notice first.</p>", frameNumber: 160, durationFrames: 90 },
        { text: "<p>The detail locals point out.</p>", frameNumber: 300, durationFrames: 90 },
      ],
      before: [{ title: "[Place name]", html: p("Set the scene: where we are and why it matters.") }],
      sceneName: "Arrival",
      scrollDuration: 450,
      after: [
        { title: "A little history", html: p("A short paragraph of background.") },
        { title: "Visit", html: p("Practical details for the reader.") },
      ],
      hint: "Add a model or Gaussian splat of the place in Scene.",
    },
    explainer: {
      title: "Explainer",
      path: { name: "Explainer orbit", radiusStart: 7, heightStart: 3, heightEnd: 2, target: [0, 1, 0], frames: 360, turns: 0.75 },
      slides: [
        { text: "<p><strong>Step 1</strong> — the first idea.</p>", frameNumber: 20, durationFrames: 90 },
        { text: "<p><strong>Step 2</strong> — how it connects.</p>", frameNumber: 140, durationFrames: 90 },
        { text: "<p><strong>Step 3</strong> — the result.</p>", frameNumber: 260, durationFrames: 90 },
      ],
      before: [{ title: "How [thing] works", html: p("The question this explainer answers, in one line.") }],
      sceneName: "Walkthrough",
      scrollDuration: 400,
      after: [{ title: "In short", html: p("Summarise the three steps in a sentence.") }],
      hint: "Add the object you are explaining in Scene.",
    },
  };

  var building = false;
  function buildFromTemplate(key) {
    var t = TEMPLATES[key];
    if (!t || building) return Promise.resolve();
    building = true;
    toast(key === "sample" ? "Building the sample project…" : "Setting up “" + t.title + "”…", "info");
    return whenSceneReady()
      .then(function () {
        return t.loadModel ? loadSampleModel() : null;
      })
      .then(function () {
        var idx = addRecording(makePath(t.path.name, t.path));
        setSlides(idx, t.slides);
        (t.before || []).forEach(function (s) {
          addArticleSection(s.title, s.html, s.bg || "#ffffff");
        });
        add3DSection(t.sceneName, idx, t.scrollDuration, true);
        (t.after || []).forEach(function (s) {
          addArticleSection(s.title, s.html, s.bg || "#ffffff");
        });
        refreshStatus();
        try {
          window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "onboarding", template: key } }));
        } catch (e) {}
        try {
          IAS.history && IAS.history.commit && IAS.history.commit("Start: " + t.title);
        } catch (e) {}
        if (key === "sample") {
          toast("Sample ready: model, orbit path, 3 slides and 3 sections.", "success");
          goStage("publish");
          try {
            IAS.preview && IAS.preview.open && IAS.preview.open();
          } catch (e) {}
        } else {
          toast((t.hint || "Template ready.") + "", "info");
          goStage("scene");
        }
        updateEmptyStates();
      })
      .catch(function (err) {
        console.warn("[IAS.onboarding] template failed:", err);
        toast("Could not build the project: " + (err && err.message ? err.message : err), "error");
      })
      .then(function () {
        building = false;
      });
  }

  // ── Dialog focus trap ────────────────────────────────────────────────
  function focusables(root) {
    return Array.prototype.filter.call(
      root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      function (n) {
        return !n.disabled && n.offsetParent !== null;
      },
    );
  }
  function trapFocus(root, onEscape) {
    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onEscape && onEscape();
        return;
      }
      if (e.key !== "Tab") return;
      var f = focusables(root);
      if (!f.length) return;
      var first = f[0],
        last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    }
    root.addEventListener("keydown", onKey);
    return function () {
      root.removeEventListener("keydown", onKey);
    };
  }

  // ── Start screen ─────────────────────────────────────────────────────
  var startEl = null,
    startCleanup = null,
    startRelease = null,
    startReturnFocus = null;
  // Thumbnail with a paper-cut fallback (templates/<id>/thumb.png may be missing)
  var CAT_TINT = ["var(--accent, #D6452F)", "var(--accent-2, #2E8C99)", "var(--ochre, #C99A2E)"];
  function thumbFallback(def) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 160 100");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var h = 0;
    String(def.category || def.id).split("").forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    var a = CAT_TINT[h % 3], b = CAT_TINT[(h + 1) % 3];
    s.innerHTML =
      '<rect width="160" height="100" fill="var(--paper-2, #eae3d6)"/>' +
      '<path d="M0 78 Q40 58 80 72 T160 64 V100 H0 Z" fill="' + a + '" opacity=".85"/>' +
      '<path d="M0 88 Q50 74 100 86 T160 82 V100 H0 Z" fill="var(--ink, #1B1A17)" opacity=".18"/>' +
      '<rect x="62" y="30" width="36" height="36" rx="3" fill="none" stroke="var(--ink, #1B1A17)" stroke-width="3"/>' +
      '<path d="M18 30 C 50 6, 110 6, 142 28" fill="none" stroke="' + b + '" stroke-width="3" stroke-dasharray="6 6"/>' +
      '<circle cx="142" cy="28" r="5" fill="' + b + '"/>';
    return s;
  }
  function thumb(def) {
    var wrap = el("span", { class: "ias-tpl-thumb", "aria-hidden": "true" });
    var src = def.thumbnail;
    if (!src || artMissing[src]) {
      wrap.appendChild(thumbFallback(def));
      return wrap;
    }
    var img = el("img", { src: src, alt: "", decoding: "async", loading: "lazy" });
    img.addEventListener("error", function () {
      artMissing[src] = true;
      if (img.parentNode) img.parentNode.replaceChild(thumbFallback(def), img);
    });
    wrap.appendChild(img);
    return wrap;
  }

  function galleryTemplates() {
    var T = IAS.templates;
    if (!T || typeof T.list !== "function") return [];
    var l = T.list();
    // while no real template is installed, show hidden reference ones (the sample)
    if (!l.length) l = T.list({ includeHidden: true });
    return l;
  }

  // "Start from sample" was removed: point to the template gallery instead
  function runSample() {
    return showStart();
  }

  function startBlank(fromMenu) {
    if (fromMenu && !projectIsEmpty() && IAS.project && typeof IAS.project.newScene === "function") return IAS.project.newScene();
    return null;
  }

  // One set of words for the article kind: Blank, a template's Version, Project › New article…, AI draft
  var KIND_LABEL = IAS.articleKinds = IAS.articleKinds || { "2d": "Words & pictures (2D)", "3d": "With a 3D scene (3D)" };
  var galleryFilter = "All";
  // simplify pass 2026-12 (a2): the template kinds shown first on the start screen; the rest sit behind "More ▾"
  var TOP_CATS = ["Civic", "Data", "Investigation", "Explainer", "Feature", "Article"];
  var galleryMore = false;
  try { galleryMore = localStorage.getItem("ias.simple.tplMore") === "1"; } catch (e) {}
  // "2D" (words & pictures) / "3D" (needs a faster computer) / "2D · 3D": what versions a template offers (def.versions)
  function kindBadge(def) {
    var v = (def && Array.isArray(def.versions) && def.versions.length) ? def.versions : ["3d", "2d"];
    var has2 = v.indexOf("2d") >= 0, has3 = v.indexOf("3d") >= 0;
    var text = has2 && has3 ? "2D · 3D" : has3 ? "3D" : "2D";
    var say = has2 && has3 ? "Words and pictures (2D), or a 3D scene that needs a faster computer (3D)" : has3 ? "3D scene: needs a faster computer" : "Words and pictures (2D): works on any phone";
    return { text: text, say: say };
  }
  function showStart(opts) {
    if (startEl) return;
    opts = opts || {};
    var fromMenu = !!opts.fromMenu;
    startReturnFocus = document.activeElement;
    var flags = readFlags();
    var dontShow = el("input", { type: "checkbox", id: "ias-onb-dontshow" });
    // Unticked by default: the gallery shows on every start until the user explicitly opts out.
    dontShow.checked = flags.optOut === true;

    function choose(fn) {
      return function () {
        writeFlags({ seen: true, startDismissed: !!dontShow.checked, optOut: !!dontShow.checked });
        closeStart();
        var after = function () {
          // The "Your first article" checklist (ias-first-article.js) is the guide now: Blank,
          // Template and Draft all land on it, so the tour no longer starts by itself (Help › Tour).
          if (IAS.firstArticle) return;
          // through IAS.onboarding so a module that replaces the tour can provide its own
          if (!readFlags().tourDone) setTimeout(function () { var ob = window.IAS && IAS.onboarding; (ob && ob.startTour ? ob.startTour : startTour)(); }, 500);
        };
        var r = fn && fn();
        if (r && r.then) r.then(after, after);
        else after();
      };
    }

    var head = el("div", { class: "ias-onb-head" }, [
      el("div", { class: "ias-onb-head-art" }, [art("hero")]),
      el("div", { class: "ias-onb-head-text" }, [
        el("h2", { id: "ias-onb-title", text: "Start your article" }),
        el("p", {
          id: "ias-onb-desc",
          text: "Pick one way to begin. You can change everything later, and Ctrl/⌘+Z undoes any step.",
        }),
      ]),
    ]);

    // Three big, plain choices (UX pass 2): recognition over a 25-card wall.
    function bigChoice(key, icon, title, text, onclick) {
      var b = el("button", { type: "button", class: "ias-onb-choice", "data-choice": key }, [
        el("span", { class: "ias-onb-choice-icon", "aria-hidden": "true", text: icon }),
        el("span", { class: "ias-onb-choice-text" }, [
          el("strong", { text: title }),
          el("span", { text: text }),
        ]),
      ]);
      b.addEventListener("click", onclick);
      return b;
    }
    var choices = el("div", { class: "ias-onb-choices", role: "group", "aria-label": "How do you want to start?" }, [
      IAS.draft ? bigChoice("draft", "✨", "Draft from my text", "Paste your story or notes. The AI on this computer lays it out as an interactive article.", function () {
        writeFlags({ seen: true, startDismissed: !!dontShow.checked, optOut: !!dontShow.checked });
        closeStart();
        if (IAS.draft && IAS.draft.open) IAS.draft.open();
      }) : null,
      bigChoice("template", "▦", "Start from a template", "A finished example story. Replace the words and pictures with yours.", function () {
        var tl = dlg.querySelector(".ias-onb-templates");
        if (tl && tl.scrollIntoView) tl.scrollIntoView({ behavior: "smooth", block: "start" });
        var first = grid.querySelector(".ias-tpl-card");
        if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 350);
      }),
      bigChoice("blank", "+", "Blank article", "An empty page: " + KIND_LABEL["2d"].toLowerCase().replace(" (2d)", " (2D)") + " or " + KIND_LABEL["3d"].toLowerCase().replace(" (3d)", " (3D)") + ".", function () { showBlankKind(); }),
    ]);
    // Blank › 2D or 3D: the type decides which columns and steps the studio shows (ias-first-article.js)
    function blankWith(kind) {
      return choose(function () {
        var r = startBlank(fromMenu);
        var land = function () { if (IAS.firstArticle && IAS.firstArticle.startBlank) IAS.firstArticle.startBlank(kind); };
        if (r && r.then) r.then(land, land); else land();
        return r;
      });
    }
    // Blank › the same Version picker as a template (3D scene / 2D), then "Start blank article"
    var savedChoices = null;
    var BLANK_NOTE = {
      "3d": "Readers scroll through a live 3D scene. Needs a 3D file and is heavier. The studio adds the 3D stage and two steps: 3D scene and Camera path (7 steps). Your last choice is remembered.",
      "2d": "Text, pictures, charts, maps and video. Light, and works on any phone (5 steps).",
    };
    function showBlankKind() {
      if (savedChoices) return;
      savedChoices = Array.prototype.slice.call(choices.childNodes);
      // the same picker (words, remembered choice) as a template's Version; 2D only on the very first use
      var ver = versionPicker(null, null, BLANK_NOTE);
      var go = el("button", { type: "button", class: "ias-btn-primary ias-tpl-use", text: "Start blank article" });
      go.addEventListener("click", function () { blankWith(ver.getMode())(); });
      var back = el("button", { type: "button", class: "ias-btn-ghost ias-tpl-back", text: "← Back" });
      back.addEventListener("click", function () {
        choices.textContent = "";
        savedChoices.forEach(function (n) { choices.appendChild(n); });
        savedChoices = null;
        choices.classList.remove("ias-onb-blank");
        var bl = choices.querySelector('[data-choice="blank"]');
        if (bl) bl.focus();
      });
      var box = el("div", { class: "ias-onb-blank-box", role: "group", "aria-labelledby": "ias-onb-blank-q" }, [
        el("div", { class: "ias-tpl-detail-top" }, [back]),
        el("h3", { class: "ias-tpl-detail-title", id: "ias-onb-blank-q", text: "Blank article" }),
        el("p", { class: "ias-tpl-desc", text: "An empty page. Pick the kind of article. You can switch later in the Project menu." }),
        ver,
        go,
      ]);
      choices.textContent = "";
      choices.classList.add("ias-onb-blank");
      choices.appendChild(box);
      setTimeout(function () { var r = box.querySelector("input:checked"); (r || go).focus({ preventScroll: true }); }, 0);
    }
    var tplHeading = el("h3", { class: "ias-onb-tpl-heading", id: "ias-onb-tpl-heading", text: "Templates" });

    var filters = el("div", { class: "ias-tpl-filters", role: "group", "aria-label": "Filter templates by category" });
    var grid = el("div", { class: "ias-tpl-grid", role: "list" });
    var status = el("p", { class: "ias-tpl-status", "aria-live": "polite" });

    // "How it works" strip: the template's 3-panel storyboard SVG (hidden if missing)
    function storyboard(def) {
      if (!def.storyboard) return null;
      var img = el("img", { class: "ias-tpl-storyboard", src: def.storyboard, alt: "", loading: "lazy", decoding: "async" });
      img.addEventListener("error", function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); });
      var wrap = el("span", { class: "ias-tpl-howto" }, [el("span", { class: "ias-tpl-howto-label", text: "How it works" }), img]);
      return wrap;
    }
    // Detail view: big picture + full-size "how it works" storyboard + Use button.
    var detailEl = null;
    function closeDetail(returnTo) {
      if (!detailEl) return;
      detailEl.remove(); detailEl = null;
      dlg.classList.remove("ias-tpl-has-detail");
      if (dlg.__tplScroll != null) { dlg.scrollTop = dlg.__tplScroll; dlg.__tplScroll = null; }
      if (returnTo && returnTo.focus) returnTo.focus({ preventScroll: true });
    }
    // Version: 3D scene or 2D pictures (templates/article2d.js); the last choice is remembered
    function versionPicker(def, onMode, notes, vo) {
      vo = vo || {};
      // remembered last choice (Blank, template, Project › New article, AI draft share it); first time: 2D
      var mode = "2d";
      try { mode = localStorage.getItem("ias.tpl.version") === "3d" ? "3d" : "2d"; } catch (e) {}
      if (vo.mode === "2d" || vo.mode === "3d") mode = vo.mode;
      // a template that offers one version only (def.versions, e.g. ["2d"] for templates without 3D): no choice to make
      var only = def && Array.isArray(def.versions) && def.versions.length === 1 ? def.versions[0] : null;
      if (only) {
        var one = el("p", { class: "ias-tpl-ver-note", text: only === "2d" ? "2D article: pictures, text and flat charts. No 3D in the published page." : "3D scene: readers scroll through a live 3D scene." });
        one.getMode = function () { return only; };
        return one;
      }
      var NOTE = notes || {
        "3d": "Readers scroll through a live 3D scene. Needs a phone or computer that can show 3D.",
        "2d": "Pictures and flat charts made from the same scene, with the same words. No 3D in the published page: lighter and works on any phone.",
      };
      var note = el("p", { class: "ias-tpl-ver-note", id: "ias-tpl-ver-note", "aria-live": "polite", text: NOTE[mode] });
      // the tech detail lives in the tooltip, not the sentence
      var NOTE_TIP = { "3d": "Details: the browser needs WebGL (3D graphics)." };
      function noteTip() { if (NOTE_TIP[mode] && !notes) note.title = NOTE_TIP[mode]; else note.removeAttribute("title"); }
      noteTip();
      var opts = [["2d", KIND_LABEL["2d"]], ["3d", KIND_LABEL["3d"]]].map(function (o) {
        var inp = el("input", { type: "radio", name: "ias-tpl-ver", value: o[0], "aria-describedby": "ias-tpl-ver-note" });
        inp.checked = o[0] === mode;
        inp.addEventListener("change", function () {
          if (!inp.checked) return;
          mode = o[0];
          note.textContent = NOTE[mode];
          noteTip();
          if (onMode) onMode(mode);
          if (!vo.noSave) { try { localStorage.setItem("ias.tpl.version", mode); } catch (e) {} }
        });
        return el("label", { class: "ias-tpl-ver-opt" }, [inp, el("span", { text: o[1] })]);
      });
      var box = el("fieldset", { class: "ias-tpl-ver" }, [el("legend", { text: "Kind of article" }), el("div", { class: "ias-tpl-ver-opts" }, opts), note]);
      box.getMode = function () { return mode; };
      return box;
    }
    function openDetail(def, fromBtn) {
      closeDetail();
      var ver = versionPicker(def, function (m) { show2d(m); });
      // the description and "How it works" follow the chosen version: three drawings each
      // (IAS.article2d.galleryHow); a template without drawings keeps its sketch (storyboard.svg)
      function show2d(m) {
        if (!detailEl) return;
        var box = detailEl;
        var d = box.querySelector(".ias-tpl-desc"), fig = box.querySelector(".ias-tpl-detail-story:not(.ias-tpl-story2d)");
        var sketch = function () {
          var old = box.querySelector(".ias-tpl-story2d");
          if (old) old.remove();
          if (d) d.textContent = def.description || "";
          if (fig) fig.style.display = "";
        };
        var A = IAS.article2d;
        if (!A || !A.galleryHow) return sketch();
        A.galleryHow(def, m).then(function (g) {
          if (box !== detailEl || ver.getMode() !== m) return;
          if (!g) return sketch();
          if (d) d.textContent = g.text || def.description || "";
          if (fig) fig.style.display = "none";
          var both = !(Array.isArray(def.versions) && def.versions.length === 1);
          var f2 = el("figure", { class: "ias-tpl-detail-story ias-tpl-story2d" }, [el("figcaption", { class: "ias-tpl-howto-label", text: both ? "How it works (" + m.toUpperCase() + " version)" : "How it works" }), A.galleryStrip(g)]);
          var cur = box.querySelector(".ias-tpl-story2d");
          if (cur) cur.replaceWith(f2); else box.appendChild(f2);
        });
      }
      var use = el("button", { type: "button", class: "ias-btn-primary ias-tpl-use", text: "Use this template" });
      use.addEventListener("click", choose(function () { return IAS.templates.apply(def.id, ver.getMode() === "2d" ? { mode: "2d" } : undefined); }));
      var back = el("button", { type: "button", class: "ias-btn-ghost ias-tpl-back", text: "← All templates" });
      back.addEventListener("click", function () { closeDetail(fromBtn); });
      var story = def.storyboard
        ? el("figure", { class: "ias-tpl-detail-story" }, [
            el("figcaption", { class: "ias-tpl-howto-label", text: "How it works" }),
            el("img", { src: def.storyboard, alt: "How the " + def.title + " template works, in three steps" }),
          ])
        : null;
      detailEl = el("div", { class: "ias-tpl-detail", role: "group", "aria-label": def.title + " template details" }, [
        el("div", { class: "ias-tpl-detail-top" }, [back]),
        el("div", { class: "ias-tpl-detail-main" }, [
          el("div", { class: "ias-tpl-detail-art" }, [thumb(def)]),
          el("div", { class: "ias-tpl-detail-text" }, [
            el("span", { class: "ias-tpl-cat", text: def.category || "" }),
            el("h3", { class: "ias-tpl-detail-title", text: def.title }),
            el("p", { class: "ias-tpl-desc", text: def.description || "" }),
            def.estMinutes ? el("p", { class: "ias-tpl-time", text: "≈ " + def.estMinutes + " min to customise" }) : null,
            ver,
            use,
            IAS.storysheet && IAS.storysheet.detailButton ? IAS.storysheet.detailButton(def) : null, // "Write it in a doc" (ias-storysheet.js)
          ]),
        ]),
        story,
      ]);
      detailEl.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDetail(fromBtn); }
      }, true);
      // the gallery behind must not scroll into view under the detail: pin the dialog at the top
      dlg.__tplScroll = dlg.scrollTop;
      dlg.scrollTop = 0;
      dlg.classList.add("ias-tpl-has-detail");
      dlg.appendChild(detailEl);
      show2d(ver.getMode());
      setTimeout(function () { use.focus({ preventScroll: true }); }, 30);
    }
    function card(def) {
      var meta = [];
      var b = el(
        "button",
        {
          type: "button",
          class: "ias-tpl-card",
          "data-template": def.id,
          "aria-label": def.title + ". " + (def.category || "") + ". " + kindBadge(def).say + ". " + (def.description || "") + (def.estMinutes ? ". About " + def.estMinutes + " minutes." : ""),
        },
        [
          thumb(def),
          el("span", { class: "ias-tpl-kind", "aria-hidden": "true", title: kindBadge(def).say, text: kindBadge(def).text }),
          el("span", { class: "ias-tpl-body" }, [
            el("span", { class: "ias-tpl-cat", text: def.category || "" }),
            el("strong", { class: "ias-tpl-title", text: def.title }),
            meta[0] || null,
            el("span", { class: "ias-tpl-desc", text: def.description || "" }),
            def.estMinutes ? el("span", { class: "ias-tpl-time", text: "≈ " + def.estMinutes + " min to customise" }) : null,
          ]),
          def.storyboard ? el("span", { class: "ias-tpl-howto-hint", text: "See how it works →" }) : null,
        ],
      );
      b.addEventListener("click", function () { openDetail(def, b); });
      return el("div", { role: "listitem" }, [b]);
    }
    function render() {
      var all = galleryTemplates();
      var cats = ["All"];
      all.forEach(function (d) {
        if (d.category && cats.indexOf(d.category) < 0) cats.push(d.category);
      });
      if (cats.indexOf(galleryFilter) < 0) galleryFilter = "All";
      var hadFocus = startEl && startEl.contains(document.activeElement) ? document.activeElement.getAttribute("data-template") || document.activeElement.getAttribute("data-cat") : null;
      // Templates arrived after the first paint (only "Blank scene" was there):
      // keep focus on the first card instead of jumping to Blank at the bottom.
      if ((hadFocus === "blank" || !hadFocus) && grid.children.length <= 1 && startEl && startEl.contains(document.activeElement) && !document.activeElement.closest(".ias-onb-choices")) hadFocus = "__first";
      filters.innerHTML = "";
      filters.style.display = cats.length > 2 ? "" : "none";
      // simplify pass 2026-12 (a2): "All" + the kinds a local reporter uses most, the rest behind "More ▾"
      var main = ["All"].concat(TOP_CATS.filter(function (c) { return cats.indexOf(c) >= 0; }));
      var rest = cats.filter(function (c) { return main.indexOf(c) < 0; });
      var moreOn = galleryMore || rest.indexOf(galleryFilter) >= 0;
      cats = rest.length > 1 ? main.concat(moreOn ? rest : []) : main.concat(rest);
      cats.forEach(function (c) {
        var f = el("button", { type: "button", class: "ias-tpl-filter", "data-cat": c, "aria-pressed": String(c === galleryFilter), text: c });
        f.addEventListener("click", function () {
          galleryFilter = c;
          render();
          var again = filters.querySelector('[data-cat="' + c.replace(/"/g, "") + '"]');
          if (again) again.focus();
        });
        filters.appendChild(f);
      });
      if (rest.length > 1) {
        var more = el("button", { type: "button", class: "ias-tpl-filter ias-tpl-more", "data-cat": "__more", "aria-expanded": String(moreOn), title: moreOn ? "Show fewer kinds" : "Show " + rest.length + " more kinds: " + rest.join(", "), text: moreOn ? "Fewer ▴" : "More ▾" });
        more.addEventListener("click", function () {
          galleryMore = !moreOn;
          if (!galleryMore && rest.indexOf(galleryFilter) >= 0) galleryFilter = "All";
          try { localStorage.setItem("ias.simple.tplMore", galleryMore ? "1" : "0"); } catch (e) {}
          render();
          var again = filters.querySelector('[data-cat="__more"]');
          if (again) again.focus();
        });
        filters.appendChild(more);
      }
      grid.innerHTML = "";
      var shown = all.filter(function (d) {
        return galleryFilter === "All" || d.category === galleryFilter;
      });
      shown.forEach(function (d) {
        grid.appendChild(card(d));
      });
      status.textContent = all.length ? shown.length + " of " + all.length + " templates" : "Loading templates…";
      if (hadFocus === "__first") {
        var first = grid.querySelector(".ias-tpl-card");
        if (first) first.focus({ preventScroll: true });
        if (dlg) dlg.scrollTop = 0;
      } else if (hadFocus) {
        var back = startEl && startEl.querySelector('[data-template="' + hadFocus + '"], [data-cat="' + hadFocus + '"]');
        if (back) back.focus();
      }
    }
    render();

    // Sticky footer (ias-ux.css): "Blank scene" and Close stay visible
    // without scrolling past every template.
    var foot = el("div", { class: "ias-onb-foot" }, [
      el("label", { for: "ias-onb-dontshow" }, [dontShow, "Don’t show this at startup"]),
      status,
      el("span", { class: "ias-onb-foot-actions" }, [
        button(fromMenu ? "Cancel" : "Close", function () {
          writeFlags({ seen: true, startDismissed: !!dontShow.checked, optOut: !!dontShow.checked });
          closeStart();
        }),
      ]),
    ]);

    var dlg = el(
      "div",
      { class: "ias-onb-start ias-onb-gallery", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias-onb-title", "aria-describedby": "ias-onb-desc" },
      [head, choices, el("div", { class: "ias-onb-templates", role: "region", "aria-labelledby": "ias-onb-tpl-heading" }, [tplHeading, filters, grid]), foot],
    );
    startEl = el("div", { class: "ias-onb ias-onb-backdrop" }, [dlg]);
    document.body.appendChild(startEl);
    startRelease = trapFocus(startEl, function () {
      writeFlags({ seen: true, startDismissed: !!dontShow.checked, optOut: !!dontShow.checked });
      closeStart();
    });
    var onChange = function () {
      if (startEl) render();
    };
    window.addEventListener("ias:templates-changed", onChange);
    startCleanup = function () {
      window.removeEventListener("ias:templates-changed", onChange);
    };
    if (IAS.templates && IAS.templates.ready && IAS.templates.ready.then) IAS.templates.ready.then(onChange, onChange);
    setTimeout(function () {
      var first = choices.querySelector(".ias-onb-choice");
      if (first) first.focus();
    }, 30);
  }
  // the first-load cover (index.html) goes away once the start choice is made or not needed
  function removeBootCover() {
    window.__iasBootDone = true;
    var c = document.getElementById("ias-boot-cover");
    if (c) c.remove();
  }
  function closeStart() {
    removeBootCover();
    if (!startEl) return;
    startRelease && startRelease();
    startCleanup && startCleanup();
    startCleanup = null;
    startEl.remove();
    startEl = null;
    try {
      startReturnFocus && startReturnFocus.focus && startReturnFocus.focus();
    } catch (e) {}
  }

  // ── Coach-mark tour ──────────────────────────────────────────────────
  function stageTarget(stage) {
    var n = document.querySelector('#ias-stage-nav [data-stage="' + stage + '"]') || document.querySelector('[data-stage="' + stage + '"]');
    if (n) return n;
    var panel = STAGE_PANEL[stage];
    return document.querySelector('#buttons-container button[onclick*="' + panel + '"]');
  }
  // the reporter's steps on the top bar (ias-core.js): Title → Write → Visuals → Check → Publish
  function stepTarget(step, stage) {
    return document.querySelector('#ias-stage-nav [data-step="' + step + '"]') || stageTarget(stage);
  }
  var TOUR = [
    { target: function () { return stepTarget("title", "story"); }, title: "1 · Title", text: "Start with the headline, a one-line summary, your byline and, if you like, a title picture. Click Title any time to change them." },
    { target: function () { return stepTarget("write", "story"); }, title: "2 · Write", text: "Write your story in sections, in reading order. Click a section in the list or in the preview to edit it." },
    { target: function () { return stepTarget("visuals", "scene"); }, title: "3 · Visuals (optional)", text: "Add a picture, a picture with notes, a chart, a quote, a map or a before/after. A 3D scene is the last option; Scene and Camera appear here when the article has one." },
    { target: function () { return stepTarget("check", "publish"); }, title: "4 · Check", text: "Find leftover [placeholders], pictures without a description and empty sections before readers do. The preview on the right shows the article the way readers see it." },
    { target: function () { return document.getElementById("ias-guide-publish") || stepTarget("publish", "publish"); }, title: "5 · Publish", text: "When it reads right, press Publish to download the page for your website or copy the embed code. Your work is backed up in this browser as you go." },
  ];
  var tour = null;
  function startTour() {
    if (tour) return;
    closeStart();
    var layer = el("div", { class: "ias-tour-layer" });
    var spot = el("div", { class: "ias-tour-spot" });
    var stepLbl = el("div", { class: "ias-tour-step", "aria-live": "polite" });
    var h = el("h3", { id: "ias-tour-title" });
    var txt = el("p", { id: "ias-tour-text" });
    var back = button("Back", function () {
      show(tour.i - 1);
    });
    var next = button("Next", function () {
      if (tour.i >= TOUR.length - 1) endTour(true);
      else show(tour.i + 1);
    }, "ias-primary");
    var skip = button("Skip tour", function () {
      endTour(true);
    }, "ias-tour-skip");
    var card = el(
      "div",
      { class: "ias-tour-card ias-onb", role: "dialog", "aria-modal": "true", "aria-labelledby": "ias-tour-title", "aria-describedby": "ias-tour-text" },
      [stepLbl, h, txt, el("div", { class: "ias-tour-nav" }, [skip, back, next])],
    );
    layer.appendChild(spot);
    layer.appendChild(card);
    document.body.appendChild(layer);
    tour = { i: 0, layer: layer, spot: spot, card: card, h: h, txt: txt, stepLbl: stepLbl, back: back, next: next, ret: document.activeElement };
    tour.release = trapFocus(card, function () {
      endTour(true);
    });
    card.addEventListener("keydown", function (e) {
      if (e.target && e.target.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next.click();
      } else if (e.key === "ArrowLeft" && tour.i > 0) {
        e.preventDefault();
        back.click();
      }
    });
    tour.onResize = function () {
      position();
      // the top bar and panels re-flow after the resize event (and animate):
      // measure again once they have settled, or the ring stays at the old place
      requestAnimationFrame(position);
      clearTimeout(tour.resizeT1);
      clearTimeout(tour.resizeT2);
      tour.resizeT1 = setTimeout(position, 250);
      tour.resizeT2 = setTimeout(position, 700);
    };
    window.addEventListener("resize", tour.onResize);
    show(0);
  }
  function position() {
    if (!tour) return;
    var step = TOUR[tour.i];
    var t = step.target();
    var r = t && t.getBoundingClientRect ? t.getBoundingClientRect() : null;
    var card = tour.card;
    var cw = card.offsetWidth || 300,
      ch = card.offsetHeight || 160;
    var vw = window.innerWidth,
      vh = window.innerHeight;
    if (r && r.width && r.height) {
      var pad = 6;
      tour.spot.style.display = "block";
      tour.spot.style.left = r.left - pad + "px";
      tour.spot.style.top = r.top - pad + "px";
      tour.spot.style.width = r.width + pad * 2 + "px";
      tour.spot.style.height = r.height + pad * 2 + "px";
      var top = r.bottom + 14;
      if (top + ch > vh - 8) top = Math.max(8, r.top - ch - 14);
      var left = Math.min(Math.max(8, r.left + r.width / 2 - cw / 2), vw - cw - 8);
      card.style.left = left + "px";
      card.style.top = top + "px";
    } else {
      // Target not on screen: centre the card, dim everything.
      tour.spot.style.display = "block";
      tour.spot.style.left = vw / 2 + "px";
      tour.spot.style.top = vh / 2 + "px";
      tour.spot.style.width = "0px";
      tour.spot.style.height = "0px";
      card.style.left = Math.max(8, vw / 2 - cw / 2) + "px";
      card.style.top = Math.max(8, vh / 2 - ch / 2) + "px";
    }
  }
  function show(i) {
    if (!tour) return;
    tour.i = Math.max(0, Math.min(TOUR.length - 1, i));
    var s = TOUR[tour.i];
    tour.stepLbl.textContent = "Step " + (tour.i + 1) + " of " + TOUR.length;
    tour.h.textContent = s.title;
    tour.txt.textContent = s.text;
    tour.back.disabled = tour.i === 0;
    tour.next.textContent = tour.i === TOUR.length - 1 ? "Done" : "Next";
    position();
    setTimeout(function () {
      tour && tour.next.focus();
    }, 20);
  }
  function endTour(markDone) {
    if (!tour) return;
    if (markDone) writeFlags({ tourDone: true });
    tour.release && tour.release();
    window.removeEventListener("resize", tour.onResize);
    tour.layer.remove();
    var ret = tour.ret;
    tour = null;
    var hb = document.getElementById("ias-help-btn");
    try {
      (hb || ret) && (hb || ret).focus();
    } catch (e) {}
  }

  // ── Help button (re-open tour / start screen) ────────────────────────
  function mountHelp() {
    var b = el("button", {
      type: "button",
      id: "ias-help-btn",
      class: "ias-help-btn",
      "aria-label": "Help: take the tour (Shift-click for the start screen)",
      title: "Take the tour · Shift-click: start screen",
      text: "Tour",
    });
    b.addEventListener("click", function (e) {
      if (e.shiftKey || e.altKey) showStart();
      else startTour();
    });
    var slot = document.getElementById("ias-topbar-actions");
    if (slot) {
      slot.appendChild(b);
      return;
    }
    b.classList.add("ias-fixed-fallback");
    document.body.appendChild(b);
    var tries = 0;
    var iv = setInterval(function () {
      var s = document.getElementById("ias-topbar-actions");
      if (s) {
        b.classList.remove("ias-fixed-fallback");
        s.appendChild(b);
        clearInterval(iv);
      } else if (++tries > 40) clearInterval(iv);
    }, 500);
  }

  // ── Empty states ─────────────────────────────────────────────────────
  // Each spec: container, condition → render. Legacy "No … yet" <p> is kept
  // in the DOM (core code looks for it) but visually hidden.
  function emptyBox(key, artName, title, text, actions, blocked) {
    var box = el("div", { class: "ias-empty" + (blocked ? " is-blocked" : ""), "data-ias-empty": key, role: blocked ? "alert" : "note" });
    var body = el("div", { class: "ias-empty-body" }, [el("h4", { text: title }), el("p", { text: text })]);
    var acts = el("div", { class: "ias-empty-actions" });
    (actions || []).forEach(function (a, i) {
      acts.appendChild(button(a[0], a[1], i === 0 ? "ias-empty-action" : a[2] || ""));
    });
    body.appendChild(acts);
    box.appendChild(el("div", { class: "ias-empty-art" }, [art(artName)]));
    box.appendChild(body);
    return box;
  }

  function setEmpty(container, key, factory) {
    // factory === null → remove empty state, unhide legacy text
    var cur = container.querySelector(':scope > [data-ias-empty]');
    var legacy = container.querySelectorAll(':scope > p[style*="a0aec0"], :scope > p[style*="A0AEC0"]');
    if (!factory) {
      if (cur) cur.remove();
      return;
    }
    Array.prototype.forEach.call(legacy, function (n) {
      n.classList.add("ias-hide-legacy");
    });
    if (cur && cur.getAttribute("data-ias-empty") === key) return;
    if (cur) cur.remove();
    container.appendChild(factory());
  }

  var goCameraAction = ["Record a camera path → Go to Camera", function () { goStage("camera"); }];

  function evalSections() {
    var c = document.getElementById("sections-list");
    if (!c) return;
    // the title card is pinned above the list (ias-first-article.js): it is not a "section yet"
    var body = sections().filter(function (s, i) { return s && !(i === 0 && s.iasTitleCard); });
    if (body.length) return setEmpty(c, null, null);
    var hasPath = recordings().length > 0;
    // Blank / Template / Draft chosen on the start screen: don't offer the declined ones again
    var chose = IAS.firstArticle && IAS.firstArticle.choice ? IAS.firstArticle.choice() : null;
    var key = (hasPath ? "sections" : "sections-nopath") + (chose ? "-" + chose : "");
    setEmpty(c, key, function () {
      var acts = [["Add a text section", function () {
        try { if (IAS.guide && IAS.guide.markNew) IAS.guide.markNew("article-section-modal"); } catch (e) {}
        typeof openArticleSectionModal === "function" && openArticleSectionModal(-1);
      }]];
      if (hasPath) acts.push(["Add a 3D section", function () { typeof open3DSectionModal === "function" && open3DSectionModal(-1); }]);
      if (!chose) acts.push(["Start from a template", function () { showStart(); }]);
      return emptyBox(
        key,
        "empty-story",
        "No sections yet",
        hasPath ? "An article is a stack of sections. Start with an intro, then add a 3D section that plays a camera path." : "Write your story in sections. Start with a text section; pictures, charts and 3D come later with + Add section.",
        acts,
      );
    });
  }

  function evalSlides() {
    var c = document.querySelector(".text-inputs-container");
    if (!c) return;
    if (c.querySelector(".text-input-row")) return setEmpty(c, null, null);
    var s = scroller();
    if (!recordings().length) {
      return setEmpty(c, "slides-nopath", function () {
        return emptyBox("slides-nopath", "empty-camera-path", "Record a camera path first", "Captions over the 3D view follow a camera move. Make one in Camera, then come back here.", [goCameraAction]);
      });
    }
    if (!s || s.currentRecordingIndex < 0 || isNaN(s.currentRecordingIndex)) {
      return setEmpty(c, "slides-nosel", function () {
        return emptyBox("slides-nosel", "empty-camera-path", "Choose a camera path", "Pick the path these slides belong to in the selector above.", [
          ["Choose a path", function () {
            var sel = document.getElementById("recording-select-scroll");
            if (sel) {
              sel.style.display = "block";
              sel.focus();
            }
          }],
        ]);
      });
    }
    // "+ Add caption" / "No captions yet" line above the list (ias-studio-tools.js)
    if (document.querySelector("#scroll-panel .ias-ux-slides .ias-list-head")) return setEmpty(c, null, null);
    setEmpty(c, "slides", function () {
      return emptyBox("slides", "empty-story", "No camera stops yet", "Add a camera stop (a text card with its camera view) and give it a start and a length.", [
        ["+ Add stop", function () { typeof openAddSlideModal === "function" && openAddSlideModal(); }],
      ]);
    });
  }

  function evalPaths() {
    // The Saved paths list has its own "+ Add camera path" / "No camera paths yet" line.
    if (document.getElementById("camera-paths-list")) return;
    var sel = document.getElementById("saved-recordings-select");
    var block = sel && sel.closest(".content-block");
    if (!block) return;
    var host = block.querySelector(":scope > .ias-paths-empty-host");
    if (!host) {
      host = el("div", { class: "ias-paths-empty-host" });
      var ig = sel.closest(".input-group") || sel;
      ig.parentNode.insertBefore(host, ig);
    }
    if (recordings().length) return setEmpty(host, null, null);
    setEmpty(host, "paths", function () {
      return emptyBox("paths", "empty-camera-path", "No camera paths yet", "Record one with Start Recording, add keyframes, or draw a path. Or generate a gentle orbit around the scene centre.", [
        ["Generate an orbit path", function () {
          whenSceneReady().then(function () {
            addRecording(makePath("Orbit " + (recordings().length + 1), { radiusStart: 9, heightStart: 2.6, target: [0, 1.2, 0], frames: 360, turns: 1 }));
            refreshStatus();
            updateEmptyStates();
            toast("Orbit camera path added.", "success");
          });
        }],
      ]);
    });
  }

  function evalAssets() {
    var panel = document.getElementById("scene-elements-panel");
    if (!panel) return;
    var host = panel.querySelector(":scope > .ias-assets-empty-host");
    if (!host) {
      host = el("div", { class: "ias-assets-empty-host" });
      var h = panel.querySelector(":scope > h3");
      panel.insertBefore(host, h ? h.nextSibling : panel.firstChild);
    }
    if (sceneAssetCount()) return setEmpty(host, null, null);
    setEmpty(host, "assets", function () {
      return emptyBox("assets", "empty-stage", "Your stage is empty", "Upload a .glb, .gltf, .splat or image — or start from a template.", [
        ["Start from a template", function () { showStart(); }],
        ["Upload a file", function () { var i = document.getElementById("asset-loader"); i && i.click(); }],
      ]);
    });
  }

  var evalTimer = null;
  function updateEmptyStates() {
    clearTimeout(evalTimer);
    evalTimer = setTimeout(function () {
      try { evalSections(); } catch (e) {}
      try { evalSlides(); } catch (e) {}
      try { evalPaths(); } catch (e) {}
      try { evalAssets(); } catch (e) {}
      try { evalBlocked(); } catch (e) {}
    }, 60);
  }

  // ── Blocked states (replace blocking alerts) ─────────────────────────
  var BLOCKED = {
    "slides-need-path": {
      panel: "scroll-panel",
      stage: "story",
      resolved: function () {
        var s = scroller();
        return s && s.currentRecordingIndex >= 0;
      },
      render: function () {
        var has = recordings().length > 0;
        return emptyBox(
          "slides-need-path",
          "empty-camera-path",
          has ? "Choose a camera path first" : "Record a camera path first",
          has ? "Slides belong to a camera path. Pick one in the selector above, then add slides." : "Slides are pinned to frames of a camera path, and there isn’t one yet.",
          has
            ? [["Choose a path", function () { var sel = document.getElementById("recording-select-scroll"); if (sel) { sel.style.display = "block"; sel.focus(); } }], ["Dismiss", function () { clearBlocked("slides-need-path"); }, "ias-empty-dismiss"]]
            : [goCameraAction, ["Dismiss", function () { clearBlocked("slides-need-path"); }, "ias-empty-dismiss"]],
          true,
        );
      },
    },
    "export-need-sections": {
      panel: "article-structure-panel",
      stage: "publish",
      resolved: function () {
        return sections().length > 0;
      },
      render: function () {
        return emptyBox("export-need-sections", "empty-story", "Add a section before exporting", "The exported article is built from your sections. Add at least one text or 3D section.", [
          ["Add a text section", function () { typeof openArticleSectionModal === "function" && openArticleSectionModal(-1); }],
          ["Start from a template", function () { showStart(); }],
          ["Dismiss", function () { clearBlocked("export-need-sections"); }, "ias-empty-dismiss"],
        ], true);
      },
    },
  };
  var activeBlocked = {};
  function blocked(kind) {
    var spec = BLOCKED[kind];
    if (!spec) return;
    goStage(spec.stage);
    var panel = document.getElementById(spec.panel);
    if (!panel) {
      toast("Can’t do that yet.", "warning");
      return;
    }
    clearBlocked(kind);
    var box = spec.render();
    box.setAttribute("data-ias-blocked", kind);
    var h = panel.querySelector(":scope > h3");
    panel.insertBefore(box, h ? h.nextSibling : panel.firstChild);
    activeBlocked[kind] = box;
    try {
      box.scrollIntoView({ block: "nearest" });
    } catch (e) {}
    var first = box.querySelector("button");
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function clearBlocked(kind) {
    var b = activeBlocked[kind];
    if (b) b.remove();
    delete activeBlocked[kind];
  }
  function evalBlocked() {
    Object.keys(activeBlocked).forEach(function (k) {
      if (BLOCKED[k].resolved()) clearBlocked(k);
    });
  }

  function wireObservers() {
    var obs = new MutationObserver(updateEmptyStates);
    ["sections-list", "saved-recordings-select", "recording-select-scroll"].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) obs.observe(n, { childList: true });
    });
    var tc = document.querySelector(".text-inputs-container");
    if (tc) obs.observe(tc, { childList: true });
    var sc = document.querySelector("a-scene");
    if (sc) {
      sc.addEventListener("child-attached", updateEmptyStates);
      sc.addEventListener("child-detached", updateEmptyStates);
      sc.addEventListener("model-loaded", updateEmptyStates);
    }
    var rs = document.getElementById("recording-select-scroll");
    if (rs) rs.addEventListener("change", updateEmptyStates);
    // Panels opening (togglePanel sets style.display)
    var panels = document.querySelectorAll(".panel");
    var pobs = new MutationObserver(updateEmptyStates);
    Array.prototype.forEach.call(panels, function (p) {
      pobs.observe(p, { attributes: true, attributeFilter: ["style", "class", "hidden"] });
    });
    ["ias:change", "ias:history-change", "ias:project-loaded"].forEach(function (ev) {
      window.addEventListener(ev, updateEmptyStates);
    });
  }

  function init() {
    if (!document.getElementById("ias-preview-css-link")) {
      var link = document.createElement("link");
      link.id = "ias-preview-css-link";
      link.rel = "stylesheet";
      link.href = "ias-preview.css?v=2026-11-28p2b"; // same version as ias-story.js (same link id)
      document.head.appendChild(link);
    }
    mountHelp();
    wireObservers();
    updateEmptyStates();
    var f = readFlags();
    // Show unless the user ticked "Don’t show this at startup" (optOut). The old
    // startDismissed flag was set automatically on first close, so it is ignored.
    if (f.optOut !== true) {
      // Give autosave/restore (safety agent) a moment, then only show on an empty project.
      var show = function () {
        setTimeout(function () {
          whenSceneReady().then(function () {
            // Opened from a collaboration invite (?room=…): the shared project is
            // about to load, so don't put the template gallery over the join dialog.
            var invited = false;
            try { invited = new URLSearchParams(location.search).has("room"); } catch (e) {}
            // After a browser refresh the article that was open comes back first (ias-story.js).
            var back = IAS.autosave && IAS.autosave.refreshed ? IAS.autosave.refreshed() : Promise.resolve(false);
            back.then(function (restored) {
              if (!restored && !invited && projectIsEmpty()) showStart();
              else removeBootCover();
            });
          });
        }, 700);
      };
      if (document.readyState === "complete") show();
      else window.addEventListener("load", show, { once: true });
    }
  }

  IAS.onboarding = {
    showStart: showStart,
    closeStart: closeStart,
    startTour: startTour,
    endTour: endTour,
    startSample: function () {
      closeStart();
      return runSample();
    },
    applyTemplate: buildFromTemplate,
    makePath: makePath,
    blocked: blocked,
    clearBlocked: clearBlocked,
    updateEmptyStates: updateEmptyStates,
    goStage: goStage,
    art: art,
    reset: function () {
      try {
        localStorage.removeItem(LS_KEY);
      } catch (e) {}
    },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-project.js ===== */
try {
// IAS.project — project menu in the top bar: New article, Open…, Save, Save as…,
// Rename…, Close article. Tracks the open project's server id + name, shows it in
// the top bar and document.title, and asks "Save changes?" before discarding work.
//
// Reset strategy: an EMPTY baseline snapshot is taken right after the A-Frame
// scene and SceneManager are ready (before any template, sample or autosave
// restore can run). "New scene" re-applies that baseline through the undo
// system (IAS.history._apply → SceneManager.restoreScene) and records it as one
// undoable step, then clears the editor state restoreScene does not cover
// (camera keyframes, per-path slides, camera pose, selection, open media).
//
// Public: IAS.project = { newScene, closeScene, open, save, saveAs, rename,
//                         isDirty, get name, get id, refresh }
(function () {
  "use strict";
  window.IAS = window.IAS || {};
  var IAS = window.IAS;
  if (IAS.project) return;

  var UNTITLED = "Untitled article";
  var APP = "Article Studio";
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var MOD = isMac ? "⌘" : "Ctrl+";
  var ALT = isMac ? "⌥" : "Alt+";
  var SHIFT = isMac ? "⇧" : "Shift+";

  var state = {
    id: null, // server id (null = never saved / unsaved copy)
    name: UNTITLED,
    unsavedUntil: 0,
    savedSnap: null, // serialized project when it was last saved / opened / reset
    savedName: UNTITLED,
    dirty: false,
    ready: false,
    // Snapshot right after a template finished building (and after any brand
    // kit applied to that untouched template). Matching it means "nothing the
    // user did would be lost", so no "Save changes?" prompt.
    pristineSnap: null,
    pristine: false,
  };
  var baseline = null; // empty-scene snapshot (history.serialize() format)
  var cameraPose = null; // initial camera position / rotation
  var busy = false;

  // ───────────────────────── helpers ─────────────────────────
  function sm() {
    return window.sceneManagerInstance || null;
  }
  function sceneEl() {
    return document.querySelector("a-scene");
  }
  function toast(msg, opts) {
    if (IAS.toast) return IAS.toast(msg, opts);
    if (typeof window.showNotification === "function") window.showNotification(msg, (opts && opts.kind) || "info");
  }
  function serialize() {
    try {
      if (IAS.history && typeof IAS.history.serialize === "function") return IAS.history.serialize();
      var m = sm();
      if (!m) return null;
      var d = m.captureSceneData();
      delete d.grid; // view toggle, not project content
      return d;
    } catch (e) {
      console.warn("[IAS.project] serialize failed", e);
      return null;
    }
  }
  function snapStr() {
    var d = serialize();
    // Switching the camera path shown in the timeline is only viewing: it changes
    // which path's captions sit in the editable list (with new collaboration ids),
    // not the captions themselves. Compare the captions per path instead.
    try {
      var sa = d && d.scrollAnimation;
      if (sa) {
        var ps = sa.pathSlides && typeof sa.pathSlides === "object" ? sa.pathSlides : {};
        var sel = sa.selectedRecording;
        if (sel !== "" && sel != null && Array.isArray(sa.slides)) ps[String(sel)] = sa.slides;
        var norm = {};
        Object.keys(ps).sort().forEach(function (k) {
          norm[k] = (Array.isArray(ps[k]) ? ps[k] : []).map(function (s) {
            var o = {};
            Object.keys(s || {}).sort().forEach(function (f) {
              if (f === "uid") return;
              o[f] = f === "frameNumber" || f === "durationFrames" ? +s[f] : s[f];
            });
            return o;
          });
        });
        sa.pathSlides = norm;
        delete sa.slides;
        delete sa.selectedRecording;
      }
      // Labels that face the camera turn whenever the view moves: not an edit either.
      ((d && d.annotations) || []).forEach(function (a) { if (a && a.face === "camera") delete a.rotation; });
    } catch (e) {}
    try {
      return d ? JSON.stringify(d) : null;
    } catch (e) {
      return null;
    }
  }
  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return e && e.components ? e.components["camera-movement-recorder"] : null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return e && e.components ? e.components["scroll-animator"] : null;
  }
  function cameraEntity() {
    return document.querySelector("a-entity[wasd-controls]") || document.querySelector("[camera]");
  }
  function displayName() {
    return state.name || UNTITLED;
  }

  // ───────────────────────── dirty tracking ─────────────────────────
  function computeDirty() {
    if (!state.ready) return false;
    var s = snapStr();
    return (s !== null && s !== state.savedSnap) || state.name !== state.savedName;
  }
  var dirtyTimer = null;
  function scheduleDirty(delay) {
    clearTimeout(dirtyTimer);
    dirtyTimer = setTimeout(function () {
      state.dirty = computeDirty();
      if (state.pristineSnap) isPristine();
      render();
      if (editSeen) maybeNoteSave();
    }, delay == null ? 400 : delay);
  }
  // Take the current project as the "saved" reference once restoreScene's
  // timers (recording selectors, Editor re-init) have settled.
  function markClean(delay) {
    setTimeout(function () {
      state.pristineSnap = null;
      state.pristine = false;
      state.savedSnap = snapStr();
      state.savedName = state.name;
      state.dirty = false;
      render();
    }, delay == null ? 1300 : delay);
  }
  function setMeta(id, name) {
    state.id = id == null ? null : id;
    state.name = (name && String(name).trim()) || UNTITLED;
    var m = sm();
    if (m) m.currentProjectId = state.id;
    render();
  }

  // ───────────────────────── server API ─────────────────────────
  // Plain words for reporters; the technical detail sits behind "Details" (serverDetails()).
  // A9 (journalist panel): ONE plain save status wherever saving is mentioned. The studio keeps the article
  // in this browser by itself; nothing is "off" or lost, but a downloaded copy is the safe one.
  var SAVE_LINE = "Kept in this browser · Download a copy to be safe";
  var OFFLINE_MSG = "Your article is kept in this browser. Download a copy to be safe (Publish › Download).";
  var OFFLINE_DETAILS = "Where your work is: the studio keeps your article in this browser by itself, as you type " +
    "(Project › Restore from autosave… shows them). Clearing the browser's data would remove it, so download " +
    "a copy to your computer (Publish › Download). Save and Open from a shared folder are only in the newsroom's own studio.";
  // null = not known yet, true = the server answers, false = no server (static copy)
  var serverOn = null;
  var serverProbe = null;
  function checkServer() {
    if (serverProbe) return serverProbe;
    serverProbe = fetch("/api/projects", { method: "GET", credentials: "same-origin" }).then(function (res) {
      var ct = (res.headers.get("content-type") || "").toLowerCase();
      serverOn = ct.indexOf("json") !== -1;
      return serverOn;
    }, function () { serverOn = false; return false; }).then(function (v) {
      try { document.documentElement.classList.toggle("ias-server-off", !v); } catch (e) {}
      render();
      if (!v) noteServerOff();
      return v;
    });
    return serverProbe;
  }
  function serverDetails() {
    toast(OFFLINE_DETAILS, { kind: "info", timeout: 0 });
  }
  function openDownload() {
    closeMenu();
    try { if (IAS.guide && IAS.guide.openPublish) return IAS.guide.openPublish(); } catch (e) {}
    try { if (IAS.nav && IAS.nav.go) return IAS.nav.go("publish", "export"); } catch (e) {}
  }
  // Simplify pass 2026-12 (a2): said once per article, after its first real edit (not on every load),
  // and never while another guidance message is on screen. The Project menu line is its permanent home.
  // Remembered per article in localStorage "ias.simple.saveNoted.<id or name>".
  var saveNote = { wanted: false, loadedAt: Date.now(), timer: 0 };
  function noteServerOff() {
    saveNote.wanted = true;
  }
  // a new / opened / template article: what happens in the next seconds is it settling, not an edit
  function saveNoteFresh() { saveNote.loadedAt = Date.now(); editSeen = false; }
  function saveNoteKey() { return "ias.simple.saveNoted." + (state.id != null ? "id:" + state.id : "name:" + displayName()); }
  function guidanceOnScreen() {
    var sel = ".ias-toast, .ias-guide-card:not([hidden]), #ias-fa.is-pop, .modal-overlay.active, .iap-ov, .ias-onb-backdrop, .ias-tour-layer, .ias-chk-fp";
    var l = document.querySelectorAll(sel);
    for (var i = 0; i < l.length; i++) if (l[i].getClientRects().length) return true;
    return false;
  }
  function maybeNoteSave() {
    if (!saveNote.wanted || serverOn !== false || !state.dirty || state.pristine) return;
    if (Date.now() - saveNote.loadedAt < 4000) return; // a template / project still settling is not an edit
    try { if (nothingToLose()) return; } catch (e) {}
    var k = saveNoteKey();
    try { if (localStorage.getItem(k) === "1") return; } catch (e) {}
    if (guidanceOnScreen()) {
      clearTimeout(saveNote.timer);
      saveNote.timer = setTimeout(maybeNoteSave, 4000);
      return;
    }
    try { localStorage.setItem(k, "1"); } catch (e) {}
    toast(SAVE_LINE + ".", {
      kind: "info",
      timeout: 12000,
      action: { label: "Download a copy…", ariaLabel: "Download a copy of your article", onClick: openDownload },
    });
  }
  function saveOffNotice() {
    toast(OFFLINE_MSG, {
      kind: "info",
      timeout: 9000,
      action: { label: "Download…", ariaLabel: "Open Publish to download a copy", onClick: openDownload },
    });
    return Promise.resolve(false);
  }
  function api(url, opts) {
    return fetch(url, opts).then(
      function (res) {
        var ct = res.headers.get("content-type") || "";
        if (ct.indexOf("json") === -1) {
          var err = new Error("offline");
          err.offline = true;
          throw err;
        }
        return res.json().then(function (body) {
          if (!res.ok) {
            var e = new Error((body && (body.error || body.message)) || "Request failed (" + res.status + ")");
            e.status = res.status;
            throw e;
          }
          return body;
        });
      },
      function () {
        var err = new Error("offline");
        err.offline = true;
        throw err;
      }
    );
  }
  function apiError(err, what) {
    if (err && err.offline) toast(OFFLINE_MSG, { kind: "info", timeout: 7000 });
    else toast(what + ": " + ((err && err.message) || err), { kind: "error" });
  }
  function afterServerSave() {
    try { IAS.autosave && IAS.autosave.markSaved && IAS.autosave.markSaved(); } catch (e) {}
    try { IAS.nav && IAS.nav.markPublished && IAS.nav.markPublished(); } catch (e) {}
    try { sm() && sm().loadProjectList(); } catch (e) {}
  }

  // ───────────────────────── dialogs ─────────────────────────
  // Small modal built on the editor's .modal-overlay / .modal-dialog styles.
  // buttons: [{ label, value, kind: "primary"|"ghost"|"danger" }]; resolves with
  // the chosen value (or null on Esc / backdrop). opts.input → resolves {value, text}.
  function dialog(opts) {
    return new Promise(function (resolve) {
      var returnFocus = document.activeElement;
      var overlay = document.createElement("div");
      overlay.className = "modal-overlay active ias-proj-modal";
      if (opts.top) {
        overlay.style.zIndex = "2147480000"; // above other studio overlays (asked from inside one)
        overlay.classList.add("ias-ask-top"); // ias-story.js leaves Esc to it (no click on its Cancel)
      }
      var dlg = document.createElement("div");
      dlg.className = "modal-dialog";
      dlg.setAttribute("role", opts.alert ? "alertdialog" : "dialog");
      dlg.setAttribute("aria-modal", "true");
      var tid = "ias-proj-dlg-title-" + Date.now();
      dlg.setAttribute("aria-labelledby", tid);
      var h = document.createElement("h3");
      h.id = tid;
      h.textContent = opts.title;
      dlg.appendChild(h);
      if (opts.text) {
        var p = document.createElement("p");
        p.className = "ias-proj-dlg-text";
        p.id = tid + "-d";
        p.textContent = opts.text;
        dlg.setAttribute("aria-describedby", p.id);
        dlg.appendChild(p);
      }
      var input = null;
      if (opts.input) {
        var lab = document.createElement("label");
        lab.setAttribute("for", tid + "-in");
        lab.textContent = opts.input.label || "Name";
        input = document.createElement("input");
        input.type = "text";
        input.id = tid + "-in";
        input.maxLength = 120;
        input.value = opts.input.value || "";
        input.placeholder = opts.input.placeholder || "";
        input.autocomplete = "off";
        dlg.appendChild(lab);
        dlg.appendChild(input);
      }
      if (opts.body) dlg.appendChild(opts.body);
      var row = document.createElement("div");
      row.className = "modal-buttons";
      var first = null;
      (opts.buttons || []).forEach(function (b) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = b.label;
        btn.className =
          b.kind === "primary" ? "btn-save" : b.kind === "danger" ? "btn-cancel ias-btn-danger" : "btn-cancel";
        btn.addEventListener("click", function () {
          if (b.kind === "primary" && input && !input.value.trim()) {
            input.focus();
            return;
          }
          done(b.value);
        });
        row.appendChild(btn);
        if (b.autofocus) first = btn;
      });
      dlg.appendChild(row);
      overlay.appendChild(dlg);
      document.body.appendChild(overlay);

      function focusables() {
        return Array.prototype.filter.call(
          dlg.querySelectorAll("button, input, [tabindex]:not([tabindex='-1'])"),
          function (n) { return !n.disabled && n.offsetParent !== null; }
        );
      }
      function onKey(e) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          done(null);
        } else if (e.key === "Enter" && input && e.target === input) {
          e.preventDefault();
          var primary = (opts.buttons || []).filter(function (b) { return b.kind === "primary"; })[0];
          if (primary && input.value.trim()) done(primary.value);
        } else if (e.key === "Tab") {
          var f = focusables();
          if (!f.length) return;
          var i = f.indexOf(document.activeElement);
          if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
        e.stopPropagation(); // keep the editor's document-level listeners out of the dialog
      }
      // A top dialog can open over another studio overlay (recovery, AI review…) whose own
      // document-level key handlers would otherwise take Esc / Tab first: route keys here first.
      function onTopKey(e) { onKey(e); e.stopImmediatePropagation(); }
      if (opts.top) window.addEventListener("keydown", onTopKey, true);
      else overlay.addEventListener("keydown", onKey);
      overlay.addEventListener("mousedown", function (e) {
        if (e.target === overlay) done(null);
      });
      var closed = false;
      function done(v) {
        if (closed) return;
        closed = true;
        if (opts.top) window.removeEventListener("keydown", onTopKey, true);
        overlay.remove();
        try { returnFocus && returnFocus.focus && returnFocus.focus(); } catch (e) {}
        resolve(input ? (v == null ? null : { value: v, text: input.value.trim() }) : v);
      }
      setTimeout(function () {
        if (input) {
          input.focus();
          input.select();
        } else (first || row.querySelector(".btn-save") || row.querySelector("button")).focus();
      }, 20);
      if (opts.onMount) opts.onMount(dlg, done);
    });
  }
  // Shared in-page replacements for window.confirm / alert (Electron has no window.prompt and
  // blocking browser dialogs break the calm design). Other modules use these when present.
  IAS.dialog = dialog;
  // IAS.confirmDialog({ title, text, ok, cancel, danger }) → Promise<boolean>
  IAS.confirmDialog = function (o) {
    o = o || {};
    return dialog({
      alert: true,
      top: true,
      title: o.title || "Are you sure?",
      text: o.text || "",
      buttons: [
        { label: o.cancel || "Cancel", value: false },
        { label: o.ok || "OK", value: true, kind: o.danger ? "danger" : "primary", autofocus: true },
      ],
    }).then(function (v) { return v === true; });
  };
  // IAS.promptDialog({ title, text, label, value, placeholder, ok }) → Promise<string|null>
  IAS.promptDialog = function (o) {
    o = o || {};
    return dialog({
      top: true,
      title: o.title || "Name",
      text: o.text || "",
      input: { label: o.label || "Name", value: o.value || "", placeholder: o.placeholder || "" },
      buttons: [
        { label: o.cancel || "Cancel", value: null },
        { label: o.ok || "OK", value: "ok", kind: "primary" },
      ],
    }).then(function (r) { return r && r.value === "ok" ? r.text : null; });
  };

  // True when the article holds no content at all: no sections and nothing in any saved list
  // (3D objects, labels, tooltips, hotspots, videos, audio, camera paths, lights). Settings alone
  // (look, sky, grid…) don't count — an untouched blank article never asks to be saved.
  function nothingToLose() {
    var m = sm();
    if (!m || typeof m.captureSceneData !== "function") return false;
    var d = m.captureSceneData() || {};
    if (d.articleStructure && (d.articleStructure.sections || []).length) return false;
    var lists = ["entities", "tooltips", "cameraRecordings", "lights", "annotations", "hotspots", "videos", "audio"];
    for (var i = 0; i < lists.length; i++) if (Array.isArray(d[lists[i]]) && d[lists[i]].length) return false;
    return true;
  }
  // Resolves true when it is OK to discard the current scene.
  function isPristine() {
    var cur = state.pristineSnap ? snapStr() : null;
    state.pristine = !!cur && cur === state.pristineSnap;
    return state.pristine;
  }
  function confirmDiscard() {
    state.dirty = computeDirty();
    render();
    if (!state.dirty || isPristine()) return Promise.resolve(true);
    // An empty article (no sections, camera paths, 3D objects or pictures) has nothing to lose:
    // small automatic changes (scene settling, labels turning to the camera) must not ask to save it.
    try { if (nothingToLose()) return Promise.resolve(true); } catch (e) {}
    if (serverOn === false) {
      // No saving server here: never offer a Save that cannot work
      return dialog({
        alert: true,
        title: "Keep a copy of “" + displayName() + "” first?",
        text: "Your article is kept in this browser (Project › Restore from autosave…), but that copy is lost if the browser's data is cleared. To be safe, download a copy first.",
        buttons: [
          { label: "Cancel", value: "cancel" },
          { label: "Continue without saving", value: "discard", kind: "danger" },
          { label: "Download a copy…", value: "download", kind: "primary", autofocus: true },
        ],
      }).then(function (v) {
        if (v === "discard") return true;
        if (v === "download") openDownload();
        return false;
      });
    }
    return dialog({
      alert: true,
      title: "Save changes to “" + displayName() + "”?",
      text: "Your changes will be lost if you don’t save them.",
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Don’t save", value: "discard", kind: "danger" },
        { label: "Save", value: "save", kind: "primary", autofocus: true },
      ],
    }).then(function (v) {
      if (v === "discard") return true;
      if (v === "save") return save();
      return false;
    });
  }

  // ───────────────────────── save / rename ─────────────────────────
  function postNew(name) {
    var m = sm();
    if (!m) return Promise.resolve(false);
    var data = m.captureSceneData();
    var snap = snapStr();
    return api("/api/project/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name, data: data }),
    }).then(function (res) {
      setMeta(res.id, name);
      state.savedSnap = snap;
      state.savedName = name;
      state.dirty = false;
      render();
      afterServerSave();
      toast("Saved “" + name + "”", { kind: "success", timeout: 2500 });
      return true;
    });
  }

  // Save: update the open project in place (PUT); first save → Save as.
  function save() {
    if (busy) return Promise.resolve(false);
    if (serverOn === false) return saveOffNotice();
    if (!state.id) return saveAs();
    var m = sm();
    if (!m) return Promise.resolve(false);
    busy = true;
    var name = displayName();
    var data = m.captureSceneData();
    var snap = snapStr();
    return api("/api/project/" + encodeURIComponent(state.id), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name, data: data }),
    })
      .then(function () {
        state.savedSnap = snap;
        state.savedName = name;
        state.dirty = false;
        render();
        afterServerSave();
        toast("Saved “" + name + "”", { kind: "success", timeout: 2500 });
        return true;
      })
      .catch(function (err) {
        if (err && err.status === 404) {
          // deleted on the server meanwhile → save a fresh copy
          state.id = null;
          return postNew(name);
        }
        throw err;
      })
      .catch(function (err) {
        apiError(err, "Could not save");
        return false;
      })
      .then(function (ok) {
        busy = false;
        return ok;
      });
  }

  function saveAs() {
    if (busy) return Promise.resolve(false);
    if (serverOn === false) return saveOffNotice();
    var suggested = state.name === UNTITLED ? "" : state.id ? state.name + " copy" : state.name;
    return dialog({
      title: "Save article as",
      input: { label: "Project name", value: suggested, placeholder: "My scrolling article" },
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Save", value: "save", kind: "primary" },
      ],
    }).then(function (r) {
      if (!r || r.value !== "save" || !r.text) return false;
      busy = true;
      return postNew(r.text)
        .catch(function (err) {
          apiError(err, "Could not save");
          return false;
        })
        .then(function (ok) {
          busy = false;
          return ok;
        });
    });
  }

  function applyName(n) {
    n = String(n || "").trim();
    if (!n || n === state.name) return;
    state.name = n;
    render();
    scheduleDirty(0);
    toast(state.id ? "Renamed. Save (" + MOD + "S) to keep the new name." : "Renamed to “" + n + "”", {
      kind: "info",
      timeout: 3000,
    });
  }
  function rename() {
    return dialog({
      title: "Rename article",
      input: { label: "Project name", value: state.name === UNTITLED ? "" : state.name, placeholder: UNTITLED },
      buttons: [
        { label: "Cancel", value: "cancel" },
        { label: "Rename", value: "ok", kind: "primary" },
      ],
    }).then(function (r) {
      if (r && r.value === "ok") applyName(r.text);
    });
  }

  // ───────────────────────── reset (New / Close) ─────────────────────────
  function stopMedia() {
    // never let anything keep playing across a reset
    document.querySelectorAll("audio, video").forEach(function (m) {
      try { m.pause(); } catch (e) {}
    });
    var cam = cameraEntity();
    var anim = cam && cam.components && cam.components["camera-movement-animator"];
    try { if (anim && anim.isAnimating) anim.stopAnimation(); } catch (e) {}
  }

  function clearExtras() {
    // Editor state restoreScene() does not reset.
    // Caption cards of the previous project's slides would otherwise stay on the stage.
    try {
      Array.prototype.forEach.call(document.querySelectorAll(".text-overlay"), function (el) {
        el.classList.remove("visible");
        el.style.opacity = "0";
        el.innerHTML = "";
      });
    } catch (e) {}
    var r = recorder();
    if (r) {
      try { r.clearCameraWaypoints && r.clearCameraWaypoints(); } catch (e) {}
      r.selectedRecordingIndex = -1;
      r.currentRecording = null;
      try { r.updateRecordingSelector && r.updateRecordingSelector(); } catch (e) {}
    }
    var s = scroller();
    if (s) {
      s.recordingTextSlides = {};
      s.currentRecordingIndex = -1;
      s.animationData = null;
      s.steps = [];
      s.currentStepIndex = 0;
      s.currentIndex = 0;
      try { s.updateRecordingSelector && s.updateRecordingSelector(); } catch (e) {}
    }
    var sel = document.getElementById("recording-select-scroll");
    if (sel && sel.options.length <= 1) {
      sel.value = "";
      sel.style.display = "none";
      var lab = document.querySelector('label[for="recording-select-scroll"]');
      if (lab) lab.style.display = "none";
    }
    // selections in the side-panel lists (top-level lets in index.html)
    try { selectedHotspotId = null; } catch (e) {}
    try { selectedVideoId = null; } catch (e) {}
    try { selectedAudioId = null; } catch (e) {}
    try { selectedAnnotationId = null; } catch (e) {}
    try { typeof updateHotspotsList === "function" && updateHotspotsList(); } catch (e) {}
    try { typeof updateVideosList === "function" && updateVideosList(); } catch (e) {}
    try { typeof updateAudioFilesList === "function" && updateAudioFilesList(); } catch (e) {}
    try { typeof updateAnnotationsList === "function" && updateAnnotationsList(); } catch (e) {}
    // effects stack → empty
    var scene = sceneEl();
    var pp = scene && scene.components && scene.components["post-processing"];
    try { if (pp && typeof pp.setList === "function") pp.setList([]); } catch (e) {}
    // camera back to its start pose
    var cam = cameraEntity();
    if (cam && cameraPose) {
      try {
        cam.setAttribute("position", cameraPose.position);
        cam.setAttribute("rotation", cameraPose.rotation);
        var lc = cam.components && cam.components["look-controls"];
        if (lc && lc.pitchObject && lc.yawObject && window.THREE) {
          lc.pitchObject.rotation.x = THREE.MathUtils.degToRad(cameraPose.rotation.x || 0);
          lc.yawObject.rotation.y = THREE.MathUtils.degToRad(cameraPose.rotation.y || 0);
        }
      } catch (e) {}
    }
    // project list: nothing selected
    document.querySelectorAll("#project-list .project-list-item.selected").forEach(function (el) {
      el.classList.remove("selected");
    });
  }

  var undoWatch = null; // { index, before:{id,name,savedSnap,savedName}, after:{…} }

  function resetScene(label) {
    if (!baseline) {
      toast("The editor is still starting — try again in a moment.", { kind: "warning" });
      return false;
    }
    var r = recorder();
    if (r && r.isRecording) {
      toast("Stop the camera recording first.", { kind: "warning" });
      return false;
    }
    // commit any edit the history has not recorded yet, so Undo returns to it
    try { IAS.history && IAS.history.capture && IAS.history.capture("Edit"); } catch (e) {}
    var before = { id: state.id, name: state.name, savedSnap: state.savedSnap, savedName: state.savedName };
    stopMedia();
    try { window.__activeEditor && window.__activeEditor.clearSelection && window.__activeEditor.clearSelection(); } catch (e) {}

    var target = clone(baseline);
    try {
      if (IAS.history && typeof IAS.history._apply === "function") {
        IAS.history._apply(target, { full: true }); // keeps grid, refreshes timeline/preview
      } else {
        var scene = sceneEl();
        target.grid = { enabled: !!(scene && scene.querySelector("a-grid")) };
        sm().restoreScene(target);
      }
    } catch (e) {
      console.error("[IAS.project] reset failed", e);
      toast("Could not clear the scene: " + (e && e.message ? e.message : e), { kind: "error" });
      return false;
    }
    clearExtras();
    setMeta(null, UNTITLED);
    // the preview drops the old article now, not after its 1.5 s wait (final fix round: it showed the old one)
    try { IAS.preview && IAS.preview.refresh && IAS.preview.refresh(); } catch (e) {}
    // land on the article (not the 3D Scene step: a new article may well be 2D)
    try { IAS.nav && IAS.nav.go && IAS.nav.go("story", "article-structure-panel"); } catch (e) {}

    // restoreScene finishes on timers (recording selector 100ms, Editor 500ms).
    // Record the reset as ONE undoable step before the history debounce fires.
    var p = new Promise(function (resolve) {
      setTimeout(function () {
        clearExtras(); // selectors may have been re-shown by restoreScene's timers
        var entry = null;
        try { entry = IAS.history && IAS.history.capture ? IAS.history.capture(label) : null; } catch (e) {}
        saveNoteFresh(); // simplify pass (a2): a new article is not an edit (save reminder)
        state.savedSnap = snapStr();
        state.savedName = state.name;
        state.dirty = false;
        undoWatch = entry
          ? {
              index: IAS.history.state().index,
              label: label,
              before: before,
              after: { id: null, name: UNTITLED, savedSnap: state.savedSnap, savedName: UNTITLED },
            }
          : null;
        render();
        try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
        try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
        try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
        try { IAS.progress && IAS.progress.refresh && IAS.progress.refresh(); } catch (e) {}
        try { IAS.onboarding && IAS.onboarding.updateEmptyStates && IAS.onboarding.updateEmptyStates(); } catch (e) {}
        resolve(entry);
      }, 900);
    });
    return p;
  }

  function undoToast(msg, entry) {
    toast(
      msg + (entry ? " · Undo" : ""),
      entry
        ? {
            kind: "info",
            timeout: 8000,
            action: {
              label: "Undo",
              ariaLabel: "Undo: " + msg,
              onClick: function () {
                var st = IAS.history.state();
                if (undoWatch && st.undoLabel === undoWatch.label && st.index === undoWatch.index) IAS.history.undo();
              },
            },
          }
        : { kind: "success", timeout: 2500 }
    );
  }

  // Undo/redo across a New/Close step also swaps the project name/id back.
  var editSeen = false; // a history step after load = the user changed something (save reminder, maybeNoteSave)
  function onHistoryChange(st) {
    if (st && st.size > 0 && Date.now() - saveNote.loadedAt > 4000) editSeen = true;
    if (st && st.size === 0) {
      // the article came back after a browser refresh with unsaved work: it stays unsaved
      if (Date.now() < state.unsavedUntil) return;
      // history (re)took a clean baseline: startup, or a project was loaded
      markClean(1300);
      return;
    }
    scheduleDirty();
    if (!undoWatch || !st) return;
    var w = undoWatch;
    var meta = null;
    if (st.redoLabel === w.label && st.index === w.index - 1) meta = w.before;
    else if (st.undoLabel === w.label && st.index === w.index) meta = w.after;
    else if (st.size < w.index) undoWatch = null; // the step is gone (new edits after undo)
    if (meta && (meta.id !== state.id || meta.name !== state.name)) {
      state.id = meta.id;
      state.name = meta.name;
      state.savedSnap = meta.savedSnap;
      state.savedName = meta.savedName;
      var m = sm();
      if (m) m.currentProjectId = state.id;
      render();
      scheduleDirty(1300);
    }
  }

  var resetting = false;
  // opts.confirm === false: no "Save changes?" dialog (programmatic use, e.g.
  // IAS.templates.apply(id, {force:true})); the reset is still one Undo step.
  // Project › New article (and its shortcut) asks the same question as Blank on the start
  // screen: words & pictures (2D, the default) or a 3D scene. Resolves "2d" | "3d" | null (Cancel).
  function askKind() {
    // the same words and the same remembered choice as the start screen's picker (ias.tpl.version)
    var K = IAS.articleKinds || { "2d": "Words & pictures (2D)", "3d": "With a 3D scene (3D)" };
    var last = "2d";
    try { last = localStorage.getItem("ias.tpl.version") === "3d" ? "3d" : "2d"; } catch (e) {}
    var body = document.createElement("div");
    body.className = "ias-kind-help";
    var p2 = document.createElement("p"), p3 = document.createElement("p");
    p2.innerHTML = "<b></b>: text, pictures, charts, maps and video. Light, works on any phone.";
    p2.firstChild.textContent = K["2d"];
    p3.innerHTML = "<b></b>: readers scroll through a live 3D scene. Needs a 3D file, heavier.";
    p3.firstChild.textContent = K["3d"];
    body.appendChild(p2);
    body.appendChild(p3);
    return dialog({
      title: "New article: which kind?",
      body: body,
      buttons: [
        { label: "Cancel", value: null },
        { label: K["3d"], value: "3d", kind: last === "3d" ? "primary" : null, autofocus: last === "3d" },
        { label: K["2d"], value: "2d", kind: last === "2d" ? "primary" : null, autofocus: last === "2d" },
      ],
    }).then(function (v) {
      if (v !== "2d" && v !== "3d") return null;
      try { localStorage.setItem("ias.tpl.version", v); } catch (e) {}
      return v;
    });
  }
  function newScene(opts) {
    if (resetting) return Promise.resolve(false);
    closeMenu();
    var o = opts && typeof opts === "object" ? opts : {};
    var skip = o.confirm === false;
    var kind = null;
    return (skip ? Promise.resolve(true) : confirmDiscard()).then(function (ok) {
      if (!ok) return false;
      if (!o.ask) return true;
      return askKind().then(function (k) { kind = k; return !!k; });
    }).then(function (ok) {
      if (!ok) return false;
      resetting = true;
      var p = resetScene("New article");
      if (!p) { resetting = false; return false; }
      return p.then(function (entry) {
        resetting = false;
        undoToast("New article", entry);
        // land like Blank: the chosen type decides the steps and columns (no 3D stage in 2D)
        if (kind) { try { if (IAS.firstArticle && IAS.firstArticle.startBlank) IAS.firstArticle.startBlank(kind); } catch (e) {} }
        return true;
      });
    });
  }

  function closeScene() {
    if (resetting) return Promise.resolve(false);
    closeMenu();
    return confirmDiscard().then(function (ok) {
      if (!ok) return false;
      resetting = true;
      var p = resetScene("Close article");
      if (!p) { resetting = false; return false; }
      return p.then(function (entry) {
        resetting = false;
        undoToast("Article closed", entry);
        try { IAS.onboarding && IAS.onboarding.showStart && IAS.onboarding.showStart(); } catch (e) {}
        return true;
      });
    });
  }

  // ───────────────────────── open / delete ─────────────────────────
  function fmtDate(s) {
    if (!s) return "";
    // SQLite CURRENT_TIMESTAMP is UTC without a zone marker
    var d = new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : String(s).replace(" ", "T") + "Z");
    if (isNaN(d)) return String(s);
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function loadProject(id) {
    return api("/api/project/" + encodeURIComponent(id)).then(function (project) {
      var m = sm();
      try { IAS.history && IAS.history.flush && IAS.history.flush(); } catch (e) {}
      stopMedia();
      try { window.__activeEditor && window.__activeEditor.clearSelection && window.__activeEditor.clearSelection(); } catch (e) {}
      clearExtras(); // per-path slides etc. from the previous project
      m.restoreScene(project.data);
      try { IAS.history && IAS.history.reset && IAS.history.reset("Loaded project"); } catch (e) {}
      try { IAS.autosave && IAS.autosave.markSaved && IAS.autosave.markSaved(); } catch (e) {}
      undoWatch = null;
      setMeta(project.id, project.name);
      markClean(1300);
      try { window.dispatchEvent(new CustomEvent("ias:project-loaded", { detail: { id: project.id, name: project.name, source: "project-menu" } })); } catch (e) {}
      setTimeout(function () {
        try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
        try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
        try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
      }, 300);
      toast("Opened “" + project.name + "”", { kind: "success", timeout: 2500 });
      return true;
    });
  }

  function open() {
    if (serverOn === false) {
      toast("Open lists articles saved in the newsroom’s own studio, which is not running here. To open a backup file you saved: Publish › Backup file › Open a backup file….", {
        kind: "warning", timeout: 10000, action: { label: "Details", onClick: serverDetails },
      });
      return Promise.resolve(false);
    }
    closeMenu();
    var body = document.createElement("div");
    body.className = "ias-proj-list";
    body.setAttribute("role", "list");
    body.innerHTML = '<p class="ias-proj-empty">Loading projects…</p>';

    // One row per saved article: click the name to open it; its own Rename and
    // Delete buttons (Delete asks first, naming the article: it is removed from the server).
    function row(p, close) {
      var nmTxt = p.name || "Untitled";
      var q = "‘" + nmTxt + "’";
      var role = p.myRole || "owner"; // local / accounts-off: everything is yours
      var li = document.createElement("div");
      li.className = "ias-proj-row" + (p.id === state.id ? " is-current" : "");
      li.setAttribute("role", "listitem");
      var openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "ias-proj-open";
      var nm = document.createElement("span");
      nm.className = "ias-proj-row-name";
      nm.textContent = nmTxt;
      var dt = document.createElement("span");
      dt.className = "ias-proj-row-date";
      dt.textContent = (p.id === state.id ? "Open now · " : "") + "Saved " + fmtDate(p.updated_at || p.created_at);
      openBtn.appendChild(nm);
      openBtn.appendChild(dt);
      openBtn.setAttribute("aria-label", "Open " + nmTxt + ", saved " + fmtDate(p.updated_at || p.created_at));
      openBtn.addEventListener("click", function () {
        close("open:" + p.id);
      });
      function iconBtn(cls, label, path) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ias-row-act " + cls;
        b.setAttribute("aria-label", label);
        b.title = label;
        b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        return b;
      }
      function clearInline() {
        var old = li.querySelector(".ias-proj-confirm");
        if (old) old.remove();
      }
      var ren = null;
      if (role === "owner" || role === "writer") {
        ren = iconBtn("ias-row-edit ias-proj-ren", "Rename article " + q, "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4");
        ren.addEventListener("click", function () {
          if (li.querySelector(".ias-proj-rename")) return;
          clearInline();
          var c = document.createElement("div");
          c.className = "ias-proj-confirm ias-proj-rename";
          var input = document.createElement("input");
          input.type = "text";
          input.maxLength = 120;
          input.value = nmTxt;
          input.setAttribute("aria-label", "New name for " + q);
          var ok = document.createElement("button");
          ok.type = "button";
          ok.className = "btn-save";
          ok.textContent = "Rename";
          var no = document.createElement("button");
          no.type = "button";
          no.className = "ias-btn-ghost";
          no.textContent = "Cancel";
          function cancel() { c.remove(); ren.focus(); }
          function commit() {
            var v = input.value.trim();
            if (!v || v === nmTxt) return cancel();
            ok.disabled = true;
            // keep the saved content, change only the name (existing GET + PUT API)
            api("/api/project/" + encodeURIComponent(p.id))
              .then(function (full) {
                return api("/api/project/" + encodeURIComponent(p.id), {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name: v, data: full.data }),
                });
              })
              .then(function () {
                if (p.id === state.id) {
                  state.name = v;
                  state.savedName = v;
                  render();
                  scheduleDirty(0);
                }
                toast("Renamed to “" + v + "”", { kind: "success", timeout: 2500 });
                fill(close);
              })
              .catch(function (err) {
                ok.disabled = false;
                apiError(err, "Could not rename");
              });
          }
          input.addEventListener("keydown", function (e) {
            e.stopPropagation(); // Esc / Enter belong to this field, not the dialog
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            else if (e.key === "Escape") { e.preventDefault(); cancel(); }
          });
          ok.addEventListener("click", commit);
          no.addEventListener("click", cancel);
          c.appendChild(input);
          c.appendChild(no);
          c.appendChild(ok);
          li.appendChild(c);
          input.focus();
          input.select();
        });
      }
      var del = null;
      if (role === "owner") {
        del = iconBtn("ias-row-del ias-proj-del", "Delete article " + q, "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3");
        del.addEventListener("click", function () {
          if (li.querySelector(".ias-proj-confirm:not(.ias-proj-rename)")) return;
          clearInline();
          var c = document.createElement("div");
          c.className = "ias-proj-confirm";
          c.setAttribute("role", "group");
          c.setAttribute("aria-label", "Confirm delete");
          var t = document.createElement("span");
          t.textContent = "Delete “" + nmTxt + "” for good? This can’t be undone.";
          var yes = document.createElement("button");
          yes.type = "button";
          yes.className = "ias-btn-danger";
          yes.textContent = "Delete";
          yes.setAttribute("aria-label", "Delete " + q + " for good");
          var no = document.createElement("button");
          no.type = "button";
          no.className = "ias-btn-ghost";
          no.textContent = "Keep";
          no.addEventListener("click", function () {
            c.remove();
            del.focus();
          });
          yes.addEventListener("click", function () {
            yes.disabled = true;
            api("/api/project/" + encodeURIComponent(p.id), { method: "DELETE" })
              .then(function () {
                if (p.id === state.id) {
                  state.id = null; // keep the article open as an unsaved copy
                  var m = sm();
                  if (m) m.currentProjectId = null;
                  scheduleDirty(0);
                }
                try { sm() && sm().loadProjectList(); } catch (e) {}
                toast("Deleted “" + nmTxt + "”", { kind: "info", timeout: 2500 });
                fill(close);
              })
              .catch(function (err) {
                yes.disabled = false;
                apiError(err, "Could not delete");
              });
          });
          c.appendChild(t);
          c.appendChild(no);
          c.appendChild(yes);
          li.appendChild(c);
          no.focus();
        });
      }
      li.appendChild(openBtn);
      var acts = document.createElement("span");
      acts.className = "ias-li-acts";
      if (ren) acts.appendChild(ren);
      if (del) acts.appendChild(del);
      li.appendChild(acts);
      return li;
    }

    function fill(close) {
      api("/api/projects")
        .then(function (list) {
          body.innerHTML = "";
          if (!list || !list.length) {
            body.innerHTML = '<p class="ias-proj-empty">No saved articles yet. Use Save (' + MOD + "S) to keep this one.</p>";
            return;
          }
          list.forEach(function (p) {
            body.appendChild(row(p, close));
          });
          var f = body.querySelector(".ias-proj-open");
          if (f && !body.contains(document.activeElement)) f.focus();
        })
        .catch(function (err) {
          body.innerHTML = "";
          var msg = document.createElement("p");
          msg.className = "ias-proj-empty";
          msg.textContent = err && err.offline ? OFFLINE_MSG : "Could not load projects: " + ((err && err.message) || err);
          body.appendChild(msg);
        });
    }

    return dialog({
      title: "Open article",
      body: body,
      buttons: [{ label: "Cancel", value: "cancel", autofocus: true }],
      onMount: function (dlg, close) {
        dlg.classList.add("ias-proj-open-dlg");
        fill(close);
      },
    }).then(function (v) {
      if (!v || String(v).indexOf("open:") !== 0) return false;
      var id = String(v).slice(5);
      return confirmDiscard().then(function (ok) {
        if (!ok) return false;
        return loadProject(id).catch(function (err) {
          apiError(err, "Could not open");
          return false;
        });
      });
    });
  }

  // ───────────────────────── top-bar menu ─────────────────────────
  var root, trigger, nameEl, dotEl, menu, items;
  var MENU = [
    { id: "new", label: "New article…", keys: MOD + ALT + "N", run: function () { newScene({ ask: true }); } },
    { id: "template", label: "New from template…", keys: "", run: function () { openTemplateGallery(); } },
    { id: "draft", label: "New from my text (AI draft)…", keys: "", run: function () {
      if (IAS.draft && IAS.draft.open) IAS.draft.open();
      else toast("Drafting is not available.", { kind: "warning" });
    } },
    { id: "open", label: "Open…", keys: MOD + ALT + "O", run: function () { open(); } },
    { sep: true },
    { id: "serveroff", label: "Kept in this browser · Download a copy to be safe", keys: "", note: true, run: function () { serverDetails(); } },
    { id: "download", label: "Download a copy…", keys: "", run: function () { openDownload(); } },
    { id: "save", label: "Save", keys: MOD + "S", run: function () { save(); } },
    { id: "saveas", label: "Save as…", keys: MOD + SHIFT + "S", run: function () { saveAs(); } },
    { id: "rename", label: "Rename…", keys: "F2", run: function () { rename(); } },
    { id: "autosaves", label: "Restore from autosave…", keys: "", run: function () {
      if (IAS.autosave && IAS.autosave.openTimeline) IAS.autosave.openTimeline();
      else toast("Autosave is not available.", { kind: "warning" });
    } },
    { sep: true },
    { id: "articletype", label: "Switch to 3D article", keys: "", run: function () {
      var F = IAS.firstArticle;
      if (!F || !F.setMode) return toast("Not available.", { kind: "warning" });
      F.setMode(articleIs3D() ? "2d" : "3d");
    } },
    { id: "close", label: "Close article", keys: "", run: function () { closeScene(); } },
    { sep: true },
    { id: "appearance", label: "Appearance: Auto", keys: "", keep: true, run: function () { cycleTheme(); } },
    { id: "textsize", label: "Text size: Normal", keys: "", keep: true, run: function () { cycleTextSize(); } },
    { id: "performance", label: "Speed on slow computers…", keys: "", run: function () {
      if (IAS.perf && IAS.perf.openSettings) IAS.perf.openSettings();
      else if (typeof window.openPerformanceModal === "function") window.openPerformanceModal();
    } },
  ];

  // Appearance: Auto (follows the computer) / Light / Dark. Sets data-theme on <html> (ias-studio.css
  // has the dark tokens); remembered per browser. The article preview keeps the article's own colours.
  var THEMES = ["auto", "light", "dark"];
  var THEME_NAME = { auto: "Auto", light: "Light", dark: "Dark" };
  function theme() {
    var t = "auto";
    try { t = localStorage.getItem("ias.theme") || "auto"; } catch (e) {}
    return THEMES.indexOf(t) < 0 ? "auto" : t;
  }
  function applyTheme(t) {
    var r = document.documentElement;
    if (t === "light" || t === "dark") r.setAttribute("data-theme", t);
    else r.removeAttribute("data-theme");
  }
  function cycleTheme() {
    var t = THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length];
    try { localStorage.setItem("ias.theme", t); } catch (e) {}
    applyTheme(t);
    labelMenu();
    toast("Appearance: " + THEME_NAME[t] + (t === "auto" ? " (follows your computer)" : ""), { kind: "info", timeout: 2500 });
  }
  applyTheme(theme());

  // D1 (journalist panel): Text size Normal / Large / Extra large for the studio's own words (panel, top
  // bar, dialogs), not the article. Sets data-ias-text on <html> (ias-studio.css scales the editor);
  // remembered per browser. index.html applies it before the first paint.
  var SIZES = ["normal", "large", "xl"];
  var SIZE_NAME = { normal: "Normal", large: "Large", xl: "Extra large" };
  function textSize() {
    var t = "normal";
    try { t = localStorage.getItem("ias.textSize") || "normal"; } catch (e) {}
    return SIZES.indexOf(t) < 0 ? "normal" : t;
  }
  function applyTextSize(t) {
    var r = document.documentElement;
    if (t === "large" || t === "xl") r.setAttribute("data-ias-text", t);
    else r.removeAttribute("data-ias-text");
    // the columns, the 3D canvas and the preview follow the new panel width
    try { window.dispatchEvent(new Event("resize")); } catch (e) {}
  }
  function setTextSize(t) {
    t = SIZES.indexOf(t) < 0 ? "normal" : t;
    try { localStorage.setItem("ias.textSize", t); } catch (e) {}
    applyTextSize(t);
    labelMenu();
  }
  function cycleTextSize() {
    var t = SIZES[(SIZES.indexOf(textSize()) + 1) % SIZES.length];
    setTextSize(t);
    toast("Text size: " + SIZE_NAME[t] + ". Only the studio changes, not your article.", { kind: "info", timeout: 3000 });
  }
  applyTextSize(textSize());
  IAS.textSize = { get: textSize, set: setTextSize };

  // Template gallery (ias-onboarding.js start screen; templates/api.js builds)
  function openTemplateGallery() {
    closeMenu();
    if (IAS.onboarding && typeof IAS.onboarding.showStart === "function") IAS.onboarding.showStart({ fromMenu: true });
    else toast("Templates are not available.", { kind: "warning" });
  }

  function injectStyle() {
    if (document.getElementById("ias-project-style")) return;
    var css =
      "#ias-project{position:relative;flex-shrink:1;min-width:0;display:flex;align-items:center}" +
      "#ias-project-btn{display:inline-flex;flex:0 0 auto;align-items:center;gap:8px;max-width:260px;min-width:0;height:40px;padding:0 10px 0 12px;" +
      "border:1px solid var(--rule,#D9D1C3);border-radius:var(--radius,8px);background:var(--surface,#FBF8F2);color:var(--ink,#1B1A17);" +
      "cursor:pointer;font:inherit;text-align:left;transition:background var(--motion,180ms ease-out),border-color var(--motion,180ms ease-out)}" +
      "#ias-project-btn:hover,#ias-project-btn[aria-expanded='true']{background:var(--paper-2,#EAE3D6);border-color:var(--rule-strong,#C3B9A7)}" +
      "#ias-project-btn:focus-visible,#ias-project-menu [role=menuitem]:focus-visible,.ias-proj-modal button:focus-visible,#ias-project-rename:focus-visible" +
      "{outline:2px solid var(--focus,#2E8C99);outline-offset:2px}" +
      ".ias-proj-text{display:flex;flex-direction:column;min-width:0;line-height:1.1}" +
      ".ias-proj-cap{font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted,#6B6358)}" +
      ".ias-proj-name{font-family:var(--font-serif,Fraunces,Georgia,serif);font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px}" +
      ".ias-proj-dot{color:var(--accent,#D6452F);font-size:18px;line-height:0;margin-left:-2px}" +
      ".ias-proj-dot[hidden]{display:none}" +
      ".ias-proj-caret{flex-shrink:0;color:var(--text-muted,#6B6358)}" +
      "#ias-project-rename{width:200px;height:30px;padding:0 8px;border:1px solid var(--accent,#D6452F);border-radius:var(--radius-sm,4px);" +
      "background:var(--surface,#FBF8F2);color:var(--ink,#1B1A17);font-family:var(--font-serif,Fraunces,Georgia,serif);font-size:14.5px;font-weight:600}" +
      "#ias-project-menu{position:absolute;top:calc(100% + 6px);left:0;z-index:1100;min-width:240px;padding:6px;margin:0;list-style:none;" +
      "background:var(--surface,#FBF8F2);border:1px solid var(--rule,#D9D1C3);border-radius:var(--radius,8px);box-shadow:var(--shadow-2,0 8px 24px rgba(0,0,0,.14))}" +
      "#ias-project-menu[hidden]{display:none}" +
      "#ias-project-menu [role=menuitem]{display:flex;align-items:center;justify-content:space-between;gap:24px;width:100%;height:34px;padding:0 10px;" +
      "border:0;border-radius:var(--radius-sm,4px);background:transparent;color:var(--ink,#1B1A17);font:inherit;font-size:13.5px;font-weight:500;cursor:pointer;text-align:left}" +
      "#ias-project-menu [role=menuitem]:hover,#ias-project-menu [role=menuitem]:focus{background:var(--paper-2,#EAE3D6);outline:none}" +
      "#ias-project-menu [role=menuitem]:focus-visible{outline:2px solid var(--focus,#2E8C99);outline-offset:-2px}" +
      "#ias-project-menu [data-id=new]{font-weight:650}" +
      "#ias-project-menu [role=menuitem][hidden]{display:none}" +
      "#ias-project-menu [role=menuitem][aria-disabled=true]{color:var(--text-muted,#6B6358)}" +
      "#ias-project-menu [role=menuitem][aria-disabled=true] kbd{opacity:.6}" +
      "#ias-project-menu .ias-proj-note{height:auto;min-height:34px;padding:6px 10px;white-space:normal;font-size:12.5px;font-weight:600;color:var(--text-2,#3D3830);background:var(--paper-2,#EAE3D6)}" +
      ".ias-kind-help p{margin:0 0 10px;font-size:14px;line-height:1.45;color:var(--text-2,#3D3830)}" +
      "#ias-project-menu kbd{font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-size:11px;color:var(--text-muted,#6B6358);background:none;border:0}" +
      "#ias-project-menu [role=separator]{height:1px;margin:5px 4px;background:var(--rule,#D9D1C3)}" +
      ".ias-proj-dlg-text{font-size:14px;color:var(--text-2,#3D3830);margin:-8px 0 22px}" +
      ".ias-proj-modal .modal-buttons{flex-wrap:wrap}" +
      ".ias-proj-modal .modal-buttons .ias-btn-danger{margin-right:auto}" +
      ".ias-proj-open-dlg{max-width:520px}" +
      ".ias-proj-list{max-height:min(52vh,420px);overflow:auto;margin:-6px 0 20px;border-top:1px solid var(--rule,#D9D1C3)}" +
      ".ias-proj-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px;border-bottom:1px solid var(--rule,#D9D1C3);padding:4px 0}" +
      ".ias-proj-row.is-current .ias-proj-row-name{color:var(--accent-hover,#B8371F)}" +
      ".ias-proj-open{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 10px;border:0;border-radius:var(--radius-sm,4px);" +
      "background:transparent;color:var(--ink,#1B1A17);font:inherit;cursor:pointer;text-align:left}" +
      ".ias-proj-open:hover{background:var(--paper-2,#EAE3D6)}" +
      ".ias-proj-row-name{font-weight:600;font-size:14px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".ias-proj-row-date{font-family:var(--font-mono,'JetBrains Mono',ui-monospace,monospace);font-size:11px;color:var(--text-muted,#6B6358)}" +
      ".ias-proj-rename input{flex:1 1 auto;min-width:0;height:30px;padding:0 8px;border:1px solid var(--accent-2,#2E8C99);border-radius:var(--radius-sm,4px);font:inherit;font-size:13.5px}" +
      ".ias-proj-confirm{flex:1 1 100%;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:2px 6px 8px;font-size:13px;color:var(--danger-ink,#7A1A14)}" +
      ".ias-proj-confirm button{height:30px;padding:0 12px;border-radius:var(--radius-sm,4px);font:inherit;font-size:13px;font-weight:600;cursor:pointer}" +
      ".ias-proj-empty{color:var(--text-muted,#6B6358);font-size:14px;padding:18px 4px;margin:0}" +
      "@media (max-width:1100px){#ias-project-btn{flex:0 1 auto}}@media (max-width:900px){.ias-proj-name{max-width:140px}}" +
      "@media (max-width:600px){.ias-proj-cap{display:none}#ias-project-btn{height:34px}.ias-proj-name{max-width:110px}}";
    var st = document.createElement("style");
    st.id = "ias-project-style";
    st.textContent = css;
    document.head.appendChild(st);
  }

  function buildMenu() {
    var brand = document.getElementById("ias-brand");
    var bar = document.getElementById("ias-topbar");
    if (!bar || document.getElementById("ias-project")) return !!document.getElementById("ias-project");
    injectStyle();
    root = document.createElement("div");
    root.id = "ias-project";
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = "ias-project-btn";
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "ias-project-menu");
    trigger.title = "Project: New, Open, Save, Rename, Close, Appearance, Text size (double-click the name to rename)";
    trigger.innerHTML =
      '<span class="ias-proj-text"><span class="ias-proj-cap" aria-hidden="true">Project</span>' +
      '<span class="ias-proj-name"></span></span><span class="ias-proj-dot" aria-hidden="true" hidden>•</span>' +
      '<svg class="ias-proj-caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    nameEl = trigger.querySelector(".ias-proj-name");
    dotEl = trigger.querySelector(".ias-proj-dot");

    menu = document.createElement("div");
    menu.id = "ias-project-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Project");
    menu.hidden = true;
    MENU.forEach(function (it) {
      if (it.sep) {
        var s = document.createElement("div");
        s.setAttribute("role", "separator");
        menu.appendChild(s);
        return;
      }
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.setAttribute("tabindex", "-1");
      b.dataset.id = it.id;
      var l = document.createElement("span");
      l.textContent = it.label;
      b.appendChild(l);
      if (it.keys) {
        var k = document.createElement("kbd");
        k.textContent = it.keys;
        b.appendChild(k);
        b.setAttribute("aria-keyshortcuts", it.keys.replace("⌘", "Meta+").replace("⌥", "Alt+").replace("⇧", "Shift+").replace("Ctrl+", "Control+"));
      }
      if (it.note) b.className = "ias-proj-note";
      b.addEventListener("click", function () {
        if (it.keep) { it.run(); return; } // Appearance: the menu stays open on the new value
        closeMenu(true);
        it.run();
      });
      menu.appendChild(b);
    });
    items = Array.prototype.slice.call(menu.querySelectorAll("[role=menuitem]"));

    root.appendChild(trigger);
    root.appendChild(menu);
    if (brand && brand.parentNode === bar) bar.insertBefore(root, brand.nextSibling);
    else bar.insertBefore(root, bar.firstChild);

    var clickTimer = null;
    trigger.addEventListener("click", function (e) {
      // single click → menu; double click on the name → inline rename
      // (opens at once: a 180 ms wait for a possible double click read as "nothing happens" on phones, J3/J5;
      // a double click still renames: dblclick closes the menu again)
      if (e.detail > 1) return;
      clearTimeout(clickTimer);
      if (!menu.hidden) return closeMenu(true);
      openMenu(e.detail === 0 ? 0 : -1);
    });
    trigger.addEventListener("dblclick", function (e) {
      clearTimeout(clickTimer);
      closeMenu();
      e.preventDefault();
      inlineRename();
    });
    trigger.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu(e.key === "ArrowUp" ? items.length - 1 : 0);
      } else if (e.key === "F2") {
        e.preventDefault();
        inlineRename();
      }
    });
    menu.addEventListener("keydown", function (e) {
      var vis = items.filter(function (b) { return !b.hidden; });
      var i = vis.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); vis[(i + 1) % vis.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); vis[(i - 1 + vis.length) % vis.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); vis[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); vis[vis.length - 1].focus(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else if (e.key === "Tab") { closeMenu(); }
      // (no letter type-ahead: single letters are editor shortcuts — W/E/R/G)
    });
    document.addEventListener("mousedown", function (e) {
      if (!menu.hidden && !root.contains(e.target)) closeMenu();
    }, true);
    // Another window took the focus (Help via F1 or "?", a dialog): don't leave the menu open behind it
    document.addEventListener("focusin", function (e) {
      if (!menu.hidden && e.target && e.target !== document.body && !root.contains(e.target)) closeMenu();
    }, true);
    render();
    return true;
  }

  function articleIs3D() {
    var F = IAS.firstArticle, cur = F && F.mode ? F.mode() : null, has3d = false;
    try { has3d = articleStructure.sections.some(function (x) { return x && x.type === "3d"; }); } catch (e) {} // eslint-disable-line no-undef
    return cur === "3d" || (cur !== "2d" && has3d);
  }
  function openMenu(focusIndex) {
    if (!menu) return;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    labelMenu();
    var vis = items.filter(function (b) { return !b.hidden; });
    var idx = focusIndex == null || focusIndex < 0 ? 0 : Math.min(focusIndex, vis.length - 1);
    setTimeout(function () { vis[idx] && vis[idx].focus(); }, 0);
  }
  function labelMenu() {
    if (!menu) return;
    var off = serverOn === false;
    var saveBtn = menu.querySelector('[data-id="save"]'), saveAsBtn = menu.querySelector('[data-id="saveas"]'), openBtn = menu.querySelector('[data-id="open"]');
    var saveItem = saveBtn && saveBtn.querySelector("span");
    if (saveItem) saveItem.textContent = off ? "Save (off here)" : state.id ? "Save" : "Save…";
    // Save / Save as / Open cannot work without the server: hidden (A7: hide what can't work here);
    // ⌘S still answers with the plain save line
    [saveBtn, saveAsBtn, openBtn].forEach(function (b) {
      if (!b) return;
      b.hidden = !!off;
      b.removeAttribute("aria-disabled");
      b.removeAttribute("title");
    });
    var note = menu.querySelector('[data-id="serveroff"]'), dl = menu.querySelector('[data-id="download"]');
    if (note) { note.hidden = !off; note.title = "Where your work is kept"; }
    if (dl) dl.hidden = !off;
    // article type (ias-first-article.js): the item names the type you would switch to
    var typeItem = menu.querySelector('[data-id="articletype"] span');
    if (typeItem) typeItem.textContent = articleIs3D() ? "Switch to 2D article (words & pictures)" : "Switch to 3D article";
    var ap = menu.querySelector('[data-id="appearance"]');
    if (ap) {
      ap.querySelector("span").textContent = "Appearance: " + THEME_NAME[theme()];
      ap.setAttribute("aria-label", "Appearance: " + THEME_NAME[theme()] + ". Click to change (Auto, Light, Dark)");
    }
    var ts = menu.querySelector('[data-id="textsize"]');
    if (ts) {
      ts.querySelector("span").textContent = "Text size: " + SIZE_NAME[textSize()];
      ts.setAttribute("aria-label", "Text size of the studio: " + SIZE_NAME[textSize()] + ". Click to change (Normal, Large, Extra large)");
      ts.title = "Bigger words in the studio's panels, top bar and dialogs (your article does not change). Ctrl/⌘ + also zooms the whole page.";
    }
  }
  function closeMenu(refocus) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (refocus) trigger.focus();
  }

  function inlineRename() {
    if (!trigger || document.getElementById("ias-project-rename")) return;
    var input = document.createElement("input");
    input.type = "text";
    input.id = "ias-project-rename";
    input.maxLength = 120;
    input.value = state.name === UNTITLED ? "" : state.name;
    input.placeholder = UNTITLED;
    input.setAttribute("aria-label", "Project name");
    trigger.hidden = true;
    root.insertBefore(input, trigger);
    input.focus();
    input.select();
    var done = false;
    function finish(commit) {
      if (done) return;
      done = true;
      var v = input.value.trim();
      input.remove();
      trigger.hidden = false;
      trigger.focus();
      if (commit && v) applyName(v);
    }
    input.addEventListener("keydown", function (e) {
      e.stopPropagation(); // typing must not trigger editor shortcuts
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", function () { finish(true); });
  }

  function render() {
    var n = displayName();
    var dirty = !!state.dirty;
    if (nameEl) {
      nameEl.textContent = n;
      dotEl.hidden = !dirty;
      trigger.setAttribute(
        "aria-label",
        "Project: " + n + (dirty ? ", unsaved changes" : "") + ". Open project menu"
      );
    }
    var t = (dirty ? "• " : "") + n + " — " + APP;
    if (document.title !== t) document.title = t;
  }

  // ───────────────────────── keyboard ─────────────────────────
  function onKey(e) {
    if (e.defaultPrevented || e.isComposing) return;
    var mod = isMac ? e.metaKey : e.ctrlKey;
    if (!mod || !e.altKey || e.shiftKey) return;
    // e.code: Option+N on macOS produces a dead key in e.key
    if (e.code === "KeyN") {
      e.preventDefault();
      newScene({ ask: true });
    } else if (e.code === "KeyO") {
      e.preventDefault();
      open();
    }
  }

  // Ctrl/Cmd+S (ias-shortcuts.js) and the Save & load panel call
  // openSaveSceneModal(): route them through Save (in place) / Save as.
  function hookSave() {
    window.openSaveSceneModal = function () {
      var ev = window.event;
      if (ev && ev.type === "keydown" && ev.shiftKey) return saveAs();
      return save();
    };
  }

  // ───────────────────────── boot ─────────────────────────
  function takeBaseline() {
    var m = sm();
    if (!m || typeof m.captureSceneData !== "function") return false;
    var d = serialize();
    if (!d) return false;
    baseline = d;
    var cam = cameraEntity();
    if (cam) {
      var pos = cam.getAttribute("position") || { x: 0, y: 1.6, z: 0 };
      var rot = cam.getAttribute("rotation") || { x: 0, y: 0, z: 0 };
      cameraPose = {
        position: { x: pos.x, y: pos.y, z: pos.z },
        rotation: { x: rot.x || 0, y: rot.y || 0, z: rot.z || 0 },
      };
    }
    state.savedSnap = JSON.stringify(d);
    state.savedName = state.name;
    state.ready = true;
    return true;
  }

  function boot() {
    hookSave();
    setTimeout(checkServer, 400);
    var tries = 0;
    (function mount() {
      if (!buildMenu() && ++tries < 40) setTimeout(mount, 250);
    })();
    render();
    window.addEventListener("keydown", onKey, true);

    // Baseline: as soon as the scene + SceneManager exist, before any user action.
    var scene = sceneEl();
    function start() {
      var n = 0;
      (function wait() {
        if (takeBaseline()) return;
        if (++n < 100) setTimeout(wait, 50);
      })();
    }
    if (scene && !scene.hasLoaded) scene.addEventListener("loaded", start, { once: true });
    else start();

    if (IAS.history && typeof IAS.history.on === "function") IAS.history.on("change", onHistoryChange);
    else window.addEventListener("ias:history", function (e) { onHistoryChange(e.detail); });

    // An untouched template (optionally with a brand kit applied) is not
    // "user work": switching templates should not ask "Save changes?".
    var pristineTimer = null;
    function takePristine(delay) {
      clearTimeout(pristineTimer);
      pristineTimer = setTimeout(function () {
        state.pristineSnap = snapStr();
        state.pristine = true;
      }, delay);
    }
    window.addEventListener("ias:change", function (e) {
      var d = (e && e.detail) || {};
      if (d.source === "template") { takePristine(2500); saveNoteFresh(); }
    });
    // a choice on the start screen (Blank, template, AI draft) builds a new article: not an edit
    document.addEventListener("click", function (e) { if (e.target && e.target.closest && e.target.closest(".ias-onb")) saveNoteFresh(); }, true);
    document.addEventListener("ias:brand-changed", function () {
      if (state.pristineSnap && state.pristine) takePristine(600);
    });

    // Saved / loaded through the Publish › Save & load panel
    window.addEventListener("ias:project-saved", function (e) {
      var d = e.detail || {};
      setMeta(d.id, d.name);
      state.savedSnap = snapStr();
      state.savedName = state.name;
      state.dirty = false;
      render();
    });
    window.addEventListener("ias:project-loaded", function (e) {
      var d = e.detail || {};
      saveNoteFresh();
      if (d.source === "project-menu" || d.id == null) return;
      undoWatch = null;
      setMeta(d.id, d.name);
      markClean(1300);
    });
  }

  IAS.project = {
    newScene: newScene,
    closeScene: closeScene,
    open: open,
    save: save,
    saveAs: saveAs,
    rename: rename,
    isDirty: function () {
      state.dirty = computeDirty();
      render();
      return state.dirty;
    },
    refresh: function () { scheduleDirty(0); },
    // Set the project name without a toast (used by templates/api.js).
    setName: function (n) {
      n = String(n || "").trim();
      if (!n) return;
      state.name = n;
      render();
      scheduleDirty(0);
    },
    // Adopt another project's identity (id + name) without loading anything:
    // used when restoring an autosave of a different project, so a later Save
    // goes to that project and never overwrites the one this tab had open.
    setIdentity: function (id, name) {
      undoWatch = null;
      setMeta(id, name);
      scheduleDirty(0);
    },
    /** After a browser refresh: the restored article still has unsaved work. */
    markUnsaved: function () { state.unsavedUntil = Date.now() + 4000; state.savedSnap = ""; scheduleDirty(0); },
    /** The empty studio was recorded (what a new article starts from): content may be loaded now. */
    get ready() { return state.ready; },
    openTemplates: function () { openTemplateGallery(); },
    // open the Project menu (Help › "Show me")
    openMenu: function () { openMenu(0); },
    get name() { return displayName(); },
    get id() { return state.id; },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
