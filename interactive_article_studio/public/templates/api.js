/* IAS.templates — template registry + the stable, high-level "api" object
 * handed to every template's build(api) function.
 *
 * Template authors: read templates/README.md and copy templates/_example/.
 * You never need to touch editor internals; everything goes through `api`.
 *
 *   IAS.templates.register(def)  def = { id, title, category, inspiredBy,
 *                                        description, thumbnail, estMinutes,
 *                                        build: async (api) => {...} }
 *   IAS.templates.list()          registered defs, manifest order first
 *   IAS.templates.get(id)
 *   IAS.templates.apply(id)       reset project → build → land in Publish
 *   IAS.templates.api             the api object of the build in progress (null otherwise)
 *
 * Plain JavaScript (classic script). Uses the editor's own functions
 * (camera-movement-recorder, scroll-animator, Article Builder modals,
 * iasAddSplat, post-processing.setList, IAS.project/history/nav/preview).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.templates) return;

  var FRAME_RATE = 30;
  var registry = {}; // id -> def
  var regOrder = []; // registration order
  var building = null; // { def, api }

  // ───────────────────────── small helpers ─────────────────────────
  function sceneEl() {
    return document.querySelector("a-scene");
  }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return e && e.components ? e.components["camera-movement-recorder"] : null;
  }
  function scroller() {
    var e = document.querySelector("[scroll-animator]");
    return e && e.components ? e.components["scroll-animator"] : null;
  }
  function $(id) {
    return document.getElementById(id);
  }
  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, Math.max(0, ms || 0));
    });
  }
  function toast(msg, kind, timeout) {
    try {
      if (typeof IAS.toast === "function") return IAS.toast(msg, { kind: kind || "info", timeout: timeout });
    } catch (e) {}
    try {
      if (typeof showNotification === "function") showNotification(msg, kind || "info"); // eslint-disable-line no-undef
    } catch (e) {}
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function slug(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
  }
  var uid = 0;
  function uniqueId(base) {
    var b = "tpl-" + (slug(base) || "item");
    var id = b;
    while (document.getElementById(id)) id = b + "-" + ++uid;
    return id;
  }
  // [x,y,z] | {x,y,z} | "x y z" | number (uniform) → {x,y,z}
  function vec(v, def) {
    if (v == null) return def ? { x: def[0], y: def[1], z: def[2] } : null;
    if (typeof v === "number") return { x: v, y: v, z: v };
    if (typeof v === "string") {
      var p = v.trim().split(/\s+/).map(Number);
      return { x: p[0] || 0, y: p[1] || 0, z: p[2] || 0 };
    }
    if (Array.isArray(v)) return { x: +v[0] || 0, y: +v[1] || 0, z: +v[2] || 0 };
    return { x: +v.x || 0, y: +v.y || 0, z: +v.z || 0 };
  }
  function arr(v, def) {
    var o = vec(v, def);
    return [o.x, o.y, o.z];
  }
  // {parent} option: a group entity (api.addGroup) or its id → container element
  function parentOf(p) {
    if (!p) return sceneEl();
    var el = typeof p === "string" ? document.getElementById(p.replace(/^#/, "")) : p;
    if (el && el.nodeType === 1 && sceneEl().contains(el)) return el;
    return null;
  }
  function normDock(d) {
    d = String(d || "").toLowerCase();
    return d === "left" || d === "right" || d === "bottom" || d === "center" ? d : "";
  }
  function applyTransform(el, o) {
    o = o || {};
    if (o.position != null) el.setAttribute("position", vec(o.position));
    if (o.rotation != null) el.setAttribute("rotation", vec(o.rotation));
    if (o.scale != null) el.setAttribute("scale", vec(o.scale));
  }
  function waitEvent(el, okEvents, failEvents, timeout) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) {
        if (done) return;
        done = true;
        okEvents.forEach(function (e) { el.removeEventListener(e, ok); });
        failEvents.forEach(function (e) { el.removeEventListener(e, fail); });
        resolve(v);
      }
      function ok() { finish("ok"); }
      function fail() { finish("error"); }
      okEvents.forEach(function (e) { el.addEventListener(e, ok); });
      failEvents.forEach(function (e) { el.addEventListener(e, fail); });
      setTimeout(function () { finish("timeout"); }, timeout || 15000);
    });
  }
  var editorTimer = null;
  function scheduleEditor() {
    clearTimeout(editorTimer);
    editorTimer = setTimeout(function () {
      try {
        if (typeof Editor !== "undefined") new Editor(); // eslint-disable-line no-undef
      } catch (e) {}
    }, 150);
  }
  function whenSceneReady() {
    return new Promise(function (resolve) {
      var s = sceneEl();
      function done() {
        var n = 0;
        (function wait() {
          if ((recorder() && scroller() && typeof window.iasAddSplat === "function") || n++ > 80) resolve();
          else setTimeout(wait, 100);
        })();
      }
      if (!s || s.hasLoaded) done();
      else s.addEventListener("loaded", done, { once: true });
    });
  }
  function hasGlobalFn(name) {
    return typeof window[name] === "function";
  }
  // Top-level `let` lists in index.html are global bindings but not window props.
  /* eslint-disable no-undef */
  function G() {
    var g = {};
    try { g.articleStructure = articleStructure; } catch (e) {}
    try { g.hotspotsList = hotspotsList; } catch (e) {}
    try { g.videosList = videosList; } catch (e) {}
    try { g.audiosList = audiosList; } catch (e) {}
    try { g.annotationsList = annotationsList; } catch (e) {}
    return g;
  }
  function nextAnnotationId() {
    try {
      tooltipCount++;
      return "annotation-" + tooltipCount;
    } catch (e) {
      var n = 1;
      while (document.getElementById("annotation-" + n)) n++;
      return "annotation-" + n;
    }
  }
  /* eslint-enable no-undef */
  function sections() {
    var a = G().articleStructure;
    return a ? a.sections : [];
  }
  function refreshSections() {
    try { if (hasGlobalFn("updateSectionsList")) updateSectionsList(); } catch (e) {} // eslint-disable-line no-undef
  }

  // ───────────────────────── camera path math ─────────────────────────
  // Same format as camera-movement-recorder recordings and the same rotation
  // convention scroll playback uses (degrees, Euler order YXZ, camera looks
  // down its -Z axis): see makePath() in ias-onboarding.js and jumpToFrame().
  var EASE = {
    linear: function (k) { return k; },
    inOut: function (k) { return k * k * (3 - 2 * k); },
    in: function (k) { return k * k; },
    out: function (k) { return 1 - (1 - k) * (1 - k); },
  };
  function easeFn(name) {
    return EASE[name] || EASE.inOut;
  }
  function lookRotation(eye, target) {
    var dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2];
    // Avoid a degenerate lookAt when looking straight up/down
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) {
      target = [target[0], target[1], target[2] - 1e-3];
    }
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
    return [+rx.toFixed(2), +ry.toFixed(2), 0];
  }
  function lerp3(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  // Centripetal-ish Catmull-Rom through points; uses THREE when present.
  function spline(points) {
    var T = window.THREE;
    if (T && T.CatmullRomCurve3 && points.length >= 2) {
      var c = new T.CatmullRomCurve3(points.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); }), false, "centripetal");
      return function (u) {
        var v = c.getPointAt(Math.min(1, Math.max(0, u)));
        return [v.x, v.y, v.z];
      };
    }
    return function (u) {
      var n = points.length - 1;
      if (n < 1) return points[0].slice();
      var f = Math.min(n - 1e-9, Math.max(0, u * n));
      var i = Math.floor(f);
      return lerp3(points[i], points[i + 1], f - i);
    };
  }
  /**
   * Builds a recording object { name, step_1: { position[], rotation[], frameCount, duration, frameRate } }.
   * @param {string} name
   * @param {object} spec  see api.addCameraPath
   */
  function buildRecording(name, spec) {
    spec = spec || {};
    var type = spec.type || "orbit";
    // Film-language shots (ias-cinema.js): dolly-in, dolly-zoom, rack-focus, whip-pan, …
    if (!/^(orbit|dolly|flyover|keyframes)$/.test(type) && IAS.cinema && IAS.cinema.shots && IAS.cinema.shots.has(type)) {
      return IAS.cinema.shots.build(name, type, spec);
    }
    var frames = Math.max(2, Math.round(spec.frames || 360));
    var ease = easeFn(spec.ease);
    var poseAt; // k in [0,1] → { pos:[x,y,z], look:[x,y,z] }

    if (type === "orbit") {
      var c = arr(spec.center, [0, 1, 0]);
      var r0 = spec.radiusStart != null ? spec.radiusStart : spec.radius != null ? spec.radius : 8;
      var r1 = spec.radiusEnd != null ? spec.radiusEnd : r0;
      var h0 = spec.heightStart != null ? spec.heightStart : spec.height != null ? spec.height : c[1] + 1.5;
      var h1 = spec.heightEnd != null ? spec.heightEnd : h0;
      var a0 = spec.startAngle != null ? spec.startAngle : 35;
      var a1 = spec.endAngle != null ? spec.endAngle : a0 + 360;
      var lookAt = spec.lookAt ? arr(spec.lookAt) : c;
      poseAt = function (k) {
        var e = ease(k);
        var ang = ((a0 + (a1 - a0) * e) * Math.PI) / 180;
        var rad = r0 + (r1 - r0) * e;
        return { pos: [c[0] + Math.sin(ang) * rad, h0 + (h1 - h0) * e, c[2] + Math.cos(ang) * rad], look: lookAt };
      };
    } else if (type === "dolly") {
      var from = arr(spec.from, [0, 1.6, 8]);
      var to = arr(spec.to, [0, 1.6, 3]);
      var la = spec.lookAt;
      var lookFrom, lookTo;
      if (la && !Array.isArray(la) && la.from) {
        lookFrom = arr(la.from);
        lookTo = arr(la.to || la.from);
      } else {
        lookFrom = lookTo = arr(la, [0, 1, 0]);
      }
      poseAt = function (k) {
        var e = ease(k);
        return { pos: lerp3(from, to, e), look: lerp3(lookFrom, lookTo, e) };
      };
    } else if (type === "flyover") {
      var pts = (spec.points || []).map(function (p) { return arr(p); });
      if (pts.length < 2) throw new Error("flyover needs at least 2 points");
      var curve = spline(pts);
      var ahead = spec.lookAheadDistance || 0.04;
      var fixedLook = spec.lookAt ? arr(spec.lookAt) : null;
      var lookDown = spec.lookDown || 0; // metres the look-ahead point is lowered
      poseAt = function (k) {
        var u = ease(k);
        var p = curve(u);
        var look;
        if (fixedLook) look = fixedLook;
        else {
          var u2 = u + ahead;
          if (u2 <= 1) look = curve(u2);
          else {
            var pb = curve(Math.max(0, u - ahead));
            look = [p[0] + (p[0] - pb[0]), p[1] + (p[1] - pb[1]), p[2] + (p[2] - pb[2])];
          }
          look = [look[0], look[1] - lookDown, look[2]];
        }
        return { pos: p, look: look };
      };
    } else if (type === "keyframes") {
      var keys = (spec.keys || []).map(function (k) {
        return { pos: arr(k.position), look: arr(k.lookAt, [0, 1, 0]), frame: k.frame };
      });
      if (keys.length < 2) throw new Error("keyframes needs at least 2 keys");
      var mode = spec.ease || "inOut";
      if (mode === "smooth") {
        var pc = spline(keys.map(function (k) { return k.pos; }));
        var lc = spline(keys.map(function (k) { return k.look; }));
        poseAt = function (k) {
          var u = EASE.inOut(k);
          return { pos: pc(u), look: lc(u) };
        };
      } else {
        // Each key gets a frame (explicit key.frame or evenly spaced); the
        // camera eases between neighbouring keys and settles on each one.
        var n = keys.length;
        keys.forEach(function (k, i) {
          if (k.frame == null) k.frame = Math.round((i / (n - 1)) * (frames - 1));
        });
        var segEase = mode === "linear" ? EASE.linear : easeFn(mode);
        poseAt = function (k) {
          var f = k * (frames - 1);
          var i = 0;
          while (i < n - 2 && f > keys[i + 1].frame) i++;
          var A = keys[i], B = keys[i + 1];
          var span = Math.max(1, B.frame - A.frame);
          var t = Math.min(1, Math.max(0, (f - A.frame) / span));
          var e = segEase(t);
          return { pos: lerp3(A.pos, B.pos, e), look: lerp3(A.look, B.look, e) };
        };
      }
    } else {
      throw new Error('Unknown camera path type "' + type + '" (use orbit, dolly, flyover, keyframes' +
        (IAS.cinema && IAS.cinema.shots ? ", " + IAS.cinema.shots.list().map(function (s) { return s.id; }).join(", ") : "") + ")");
    }

    var rec = {
      name: name,
      step_1: { position: [], rotation: [], frameCount: frames, duration: frames / FRAME_RATE, frameRate: FRAME_RATE },
      timestamp: new Date().toLocaleString(),
    };
    for (var i = 0; i < frames; i++) {
      var k = i / (frames - 1);
      var pose = poseAt(k);
      rec.step_1.position.push([+pose.pos[0].toFixed(3), +pose.pos[1].toFixed(3), +pose.pos[2].toFixed(3)]);
      rec.step_1.rotation.push(lookRotation(pose.pos, pose.look));
    }
    return rec;
  }

  // ───────────────────────── progress overlay ─────────────────────────
  var overlay = null;
  function showOverlay(title) {
    hideOverlay();
    var back = document.createElement("div");
    back.className = "ias-onb ias-onb-backdrop ias-tpl-progress";
    var card = document.createElement("div");
    card.className = "ias-tpl-progress-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-busy", "true");
    card.setAttribute("aria-labelledby", "ias-tpl-progress-title");
    card.setAttribute("tabindex", "-1");
    var spin = document.createElement("div");
    spin.className = "ias-tpl-spinner";
    spin.setAttribute("aria-hidden", "true");
    var h = document.createElement("h2");
    h.id = "ias-tpl-progress-title";
    h.textContent = "Building " + title + "…";
    var line = document.createElement("p");
    line.className = "ias-tpl-progress-line";
    line.setAttribute("aria-live", "polite");
    line.textContent = "Resetting the scene";
    card.appendChild(spin);
    card.appendChild(h);
    card.appendChild(line);
    back.appendChild(card);
    // swallow keys while building (no Esc-cancel: a half-built scene is worse)
    back.addEventListener("keydown", function (e) {
      if (e.key === "Tab" || e.key === "Escape") e.preventDefault();
    });
    document.body.appendChild(back);
    setTimeout(function () { try { card.focus(); } catch (e) {} }, 20);
    overlay = { el: back, line: line, ret: document.activeElement };
  }
  function overlayLog(msg) {
    if (overlay) overlay.line.textContent = String(msg);
  }
  function hideOverlay() {
    if (!overlay) return;
    overlay.el.remove();
    overlay = null;
  }

  // ───────────────────────── model library ─────────────────────────
  // assets/library/manifest.json: [{id, file, category, title, source, sourceUrl, author,
  // license, licenseUrl, bytes, sizeMeters, up, notes}] — loaded once, before any build.
  var library = { list: null, byId: {} };
  var libraryReady = null;
  function loadLibrary() {
    if (libraryReady) return libraryReady;
    libraryReady = (typeof fetch === "function" ? fetch("assets/library/manifest.json", { cache: "no-cache" }) : Promise.reject())
      .then(function (r) { return r.ok ? r.json() : []; })
      .catch(function () { return []; })
      .then(function (list) {
        library.list = Array.isArray(list) ? list : [];
        library.byId = {};
        library.list.forEach(function (m) { if (m && m.id) library.byId[m.id] = m; });
        return library.list;
      });
    return libraryReady;
  }
  loadLibrary();
  function isLibraryUrl(u) {
    return /^(\.\/)?assets\/library\//.test(String(u || ""));
  }

  // ───────────────────────── lighting ─────────────────────────
  // Lights are plain A-Frame light entities marked data-ias-light="<role>" (saved by
  // scene-manager.js, exported with the scene, removed by New scene). An optional
  // environment map is an <a-entity ias-env> (ias-scene-extras.js) with the same mark.
  var HDRI = {
    daylight: "assets/library/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr",
    studio: "assets/library/hdri/studio_small_08_1k.hdr",
    golden: "assets/library/hdri/venice_sunset_1k.hdr",
  };
  // sun: azimuth (deg, 0 = from +Z, 90 = from +X) / elevation (deg above the horizon)
  var PRESETS = {
    studio: {
      lights: [
        { role: "fill-sky", type: "hemisphere", color: "#ffffff", groundColor: "#3d3a36", intensity: 0.7 },
        { role: "key", type: "directional", color: "#fff3e6", intensity: 2.4, azimuth: 40, elevation: 45, castShadow: true, soft: 3 },
        { role: "fill", type: "directional", color: "#e6eeff", intensity: 0.8, azimuth: -60, elevation: 25 },
        { role: "rim", type: "directional", color: "#ffffff", intensity: 1.4, azimuth: 180, elevation: 35 },
      ],
      env: { src: HDRI.studio, intensity: 0.7 },
    },
    daylight: {
      lights: [
        { role: "sky", type: "hemisphere", color: "#cfe2ff", groundColor: "#8a7d66", intensity: 0.6 },
        { role: "sun", type: "directional", color: "#fff4e0", intensity: 2.2, azimuth: 35, elevation: 50, castShadow: true, soft: 2 },
      ],
      env: { src: HDRI.daylight, intensity: 0.35 },
    },
    golden: {
      lights: [
        { role: "sky", type: "hemisphere", color: "#ffd8a8", groundColor: "#4d3b2e", intensity: 0.7 },
        { role: "sun", type: "directional", color: "#ffad66", intensity: 2.6, azimuth: -65, elevation: 14, castShadow: true, soft: 2 },
      ],
      env: { src: HDRI.golden, intensity: 0.6 },
    },
    overcast: {
      lights: [
        { role: "sky", type: "hemisphere", color: "#eef1f4", groundColor: "#77756e", intensity: 1.9 },
        { role: "sun", type: "directional", color: "#f2f4f7", intensity: 0.7, azimuth: 20, elevation: 70, castShadow: true, soft: 8 },
      ],
      env: { top: "#e9edf1", bottom: "#6e6c66", intensity: 0.6 },
    },
    night: {
      lights: [
        { role: "ambient", type: "ambient", color: "#1d2745", intensity: 0.5 },
        { role: "sky", type: "hemisphere", color: "#2c3d6e", groundColor: "#07080d", intensity: 0.35 },
        { role: "moon", type: "directional", color: "#a9bcff", intensity: 0.6, azimuth: -120, elevation: 45, castShadow: true, soft: 3 },
        { role: "practical", type: "point", color: "#ffb45e", intensity: 6, distance: 18, decay: 2, offset: [4, 3, 3] },
        { role: "practical", type: "point", color: "#ffc27a", intensity: 5, distance: 16, decay: 2, offset: [-5, 3, -2] },
      ],
      env: { top: "#1a2238", bottom: "#05060a", intensity: 0.35 },
    },
    gallery: {
      lights: [
        { role: "ambient", type: "ambient", color: "#fffaf2", intensity: 0.25 },
        { role: "sky", type: "hemisphere", color: "#fffaf2", groundColor: "#2a2724", intensity: 0.35 },
        { role: "spot", type: "spot", color: "#fff1dc", intensity: 40, angle: 28, penumbra: 0.6, decay: 1.5, offset: [0, 6, 3], castShadow: true },
        { role: "spot", type: "spot", color: "#fff1dc", intensity: 18, angle: 35, penumbra: 0.8, decay: 1.5, offset: [-3.5, 5, -1.5] },
        { role: "spot", type: "spot", color: "#fff1dc", intensity: 18, angle: 35, penumbra: 0.8, decay: 1.5, offset: [3.5, 5, -1.5] },
      ],
      env: { src: HDRI.studio, intensity: 0.35 },
    },
    space: {
      lights: [
        { role: "ambient", type: "ambient", color: "#0b0e1a", intensity: 0.25 },
        { role: "sun", type: "directional", color: "#ffffff", intensity: 3.6, azimuth: -70, elevation: 12, castShadow: true, soft: 0 },
      ],
      env: null,
    },
  };
  function perfTier() {
    try { return (window.IAS_PERF && window.IAS_PERF.tier) || "high"; } catch (e) { return "high"; }
  }
  function shadowMapSize() {
    var t = perfTier();
    return t === "low" ? 0 : t === "medium" ? 1024 : 2048;
  }
  function defaultLightsBack() {
    var s = sceneEl();
    var sys = s && s.systems && s.systems.light;
    if (!sys || s.querySelector("[light]:not([data-aframe-default-light])")) return;
    sys.userDefinedLights = false;
    sys.defaultLights = false;
    try { sys.setupDefaultLights(); } catch (e) {}
  }
  function clearLights() {
    var s = sceneEl();
    if (!s) return 0;
    var els = s.querySelectorAll("[data-ias-light]");
    Array.prototype.forEach.call(els, function (el) { el.remove(); });
    // A-Frame drops its default lights for good once a user light exists: bring them back.
    setTimeout(defaultLightsBack, 0);
    return els.length;
  }
  function enableShadows() {
    var s = sceneEl();
    try {
      var sys = s.systems && s.systems.shadow;
      // honours <a-scene shadow="enabled: false"> (set by ias-perf.js on low-end computers)
      if (sys && sys.data && sys.data.enabled !== false) sys.setShadowMapEnabled(true);
    } catch (e) {}
  }
  function sunPos(center, az, el, dist) {
    var a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    return [center[0] + Math.sin(a) * Math.cos(e) * dist, center[1] + Math.sin(e) * dist, center[2] + Math.cos(a) * Math.cos(e) * dist];
  }
  /**
   * Adds one light entity. kind: ambient | hemisphere | directional | point | spot.
   * o: {color, groundColor, intensity, position, target:[x,y,z], castShadow, area, angle,
   *     penumbra, distance, decay, soft, name, role}
   */
  function addLightEntity(kind, o) {
    o = o || {};
    var s = sceneEl();
    var L = { type: kind };
    if (o.color) L.color = o.color;
    if (o.groundColor && kind === "hemisphere") L.groundColor = o.groundColor;
    if (o.intensity != null) L.intensity = o.intensity;
    if (kind === "point" || kind === "spot") {
      if (o.distance != null) L.distance = o.distance;
      if (o.decay != null) L.decay = o.decay;
    }
    if (kind === "spot") {
      L.angle = o.angle != null ? o.angle : 40;
      L.penumbra = o.penumbra != null ? o.penumbra : 0.5;
    }
    var size = shadowMapSize();
    var cast = !!o.castShadow && size > 0 && (kind === "directional" || kind === "spot" || kind === "point");
    if (cast) {
      L.castShadow = true;
      L.shadowMapWidth = L.shadowMapHeight = kind === "point" ? Math.min(size, 1024) : size;
      L.shadowBias = -0.0004;
      L.shadowRadius = o.soft != null ? o.soft : 2;
      if (kind === "directional") {
        var half = (o.area || 40) / 2;
        L.shadowCameraLeft = L.shadowCameraBottom = -half;
        L.shadowCameraRight = L.shadowCameraTop = half;
        L.shadowCameraNear = 0.5;
        L.shadowCameraFar = Math.max(200, (o.dist || 60) * 3);
      } else {
        L.shadowCameraNear = 0.2;
        L.shadowCameraFar = 100;
      }
    }
    var el = document.createElement("a-entity");
    el.setAttribute("data-ias-light", o.role || kind);
    el.id = uniqueId("light-" + (o.name || o.role || kind));
    if (o.name) el.setAttribute("data-ias-name", o.name);
    var pos = o.position ? arr(o.position) : kind === "directional" ? [20, 30, 15] : [0, 3, 0];
    el.setAttribute("position", { x: pos[0], y: pos[1], z: pos[2] });
    // directional: aimed at a (saved) target entity; spot: rotated to look at its target
    if (kind === "directional") {
      var tg = arr(o.target || [0, 0, 0]);
      var te = document.createElement("a-entity");
      te.setAttribute("data-ias-light", "target");
      te.id = uniqueId("light-target");
      te.setAttribute("position", { x: tg[0], y: tg[1], z: tg[2] });
      s.appendChild(te);
      L.target = "#" + te.id;
    } else if (kind === "spot") {
      var st = arr(o.target || [pos[0], 0, pos[2] - 0.001]);
      var r = lookRotation(pos, st);
      el.setAttribute("rotation", { x: r[0], y: r[1], z: 0 });
    }
    el.setAttribute("light", L);
    s.appendChild(el);
    if (cast) enableShadows();
    return el;
  }
  function addEnv(o) {
    var el = document.createElement("a-entity");
    el.setAttribute("data-ias-light", "env");
    el.id = uniqueId("light-env");
    var e = { intensity: o.intensity != null ? o.intensity : 1 };
    if (o.src) e.src = o.src;
    if (o.top) e.top = o.top;
    if (o.bottom) e.bottom = o.bottom;
    if (o.background) e.background = true;
    if (o.exposure > 0) e.exposure = o.exposure;
    if (o.map === false) e.map = false;
    el.setAttribute("ias-env", e);
    sceneEl().appendChild(el);
    return el;
  }
  /**
   * Replaces all data-ias-light entities with a preset rig.
   * @param {string|object} preset  name, or {preset, intensity (multiplier), azimuth, elevation,
   *        shadows (true), area (shadow box, m, 40), center [x,y,z], env (true | false | {src|top,bottom,intensity}),
   *        envIntensity, sunColor}
   * @returns {Element[]} the created entities
   */
  function setLighting(preset, extra) {
    var o = typeof preset === "string" ? Object.assign({ preset: preset }, extra || {}) : Object.assign({}, preset || {});
    var name = o.preset || "daylight";
    var P = PRESETS[name];
    if (!P) throw new Error('Unknown lighting preset "' + name + '" (use ' + Object.keys(PRESETS).join(", ") + ")");
    clearLights();
    var center = arr(o.center || [0, 0, 0]);
    var mult = o.intensity != null ? o.intensity : 1;
    var area = o.area || 40;
    var dist = Math.max(30, area * 1.2);
    var out = [];
    P.lights.forEach(function (l) {
      var opts = { role: name + ":" + l.role, color: l.color, groundColor: l.groundColor, intensity: l.intensity * mult,
        angle: l.angle, penumbra: l.penumbra, distance: l.distance, decay: l.decay, soft: l.soft,
        castShadow: l.castShadow && o.shadows !== false, area: area, dist: dist };
      if (l.type === "directional") {
        var main = l.castShadow;
        var az = main && o.azimuth != null ? o.azimuth : l.azimuth;
        var ev = main && o.elevation != null ? o.elevation : l.elevation;
        if (main && o.sunColor) opts.color = o.sunColor;
        opts.position = sunPos(center, az, ev, dist);
        opts.target = center;
      } else if (l.offset) {
        opts.position = [center[0] + l.offset[0], center[1] + l.offset[1], center[2] + l.offset[2]];
        opts.target = center;
      }
      out.push(addLightEntity(l.type, opts));
    });
    var env = o.env === false ? null : o.env && typeof o.env === "object" ? o.env : P.env;
    // exposure (ACES Filmic, 1 = neutral): stored on the ias-env entity so it is saved and exported
    var exposure = o.exposure != null ? +o.exposure : P.exposure != null ? P.exposure : 0;
    if (env) {
      var eo = Object.assign({}, env);
      if (o.envIntensity != null) eo.intensity = o.envIntensity;
      if (exposure > 0) eo.exposure = exposure;
      out.push(addEnv(eo));
    } else if (exposure > 0) {
      out.push(addEnv({ exposure: exposure, map: false }));
    }
    return out;
  }
  IAS.lighting = {
    presets: function () { return Object.keys(PRESETS); },
    set: setLighting,
    add: function (kind, o) { return addLightEntity(kind, o); },
    clear: clearLights,
    hdri: HDRI,
  };

  // ───────────────────────── PBR surface textures ─────────────────────────
  // assets/library/textures/<name>/<name>_{diff,nor_gl,rough}_1k.jpg (Poly Haven, CC0).
  // tile: metres of real surface one texture repeat covers (used when no `repeat` is given).
  var TEX_ROOT = "assets/library/textures/";
  var TEXTURES = {
    asphalt_02: { tile: 3, title: "Worn asphalt" },
    concrete_pavement: { tile: 2, title: "Concrete paving slabs" },
    cobblestone_01: { tile: 1.1, title: "Granite setts (cobblestones)" },
    grass_ground: { tile: 2.5, title: "Short dry grass" },
    forest_floor: { tile: 2, title: "Forest floor, autumn leaves" },
    coast_sand_01: { tile: 2.5, title: "Coastal sand" },
    snow_02: { tile: 2.5, title: "Trodden snow" },
    wood_planks: { tile: 1.6, title: "Wood planks (deck / floor)" },
    knitted_fleece: { tile: 0.12, title: "Knitted fabric" },
  };
  function textureList() {
    return Object.keys(TEXTURES).map(function (k) { return { id: k, title: TEXTURES[k].title, tile: TEXTURES[k].tile }; });
  }
  /**
   * A PBR surface from the texture library, for addGround / addPrimitive `texture` or applyTexture.
   * Colour map in sRGB, normal (OpenGL) + roughness maps linear (A-Frame handles the colour spaces),
   * repeat wrapping, 8× anisotropic filtering so far-away ground stays sharp.
   * @param {string} name  asphalt_02 | concrete_pavement | cobblestone_01 | grass_ground | forest_floor |
   *                       coast_sand_01 | snow_02 | wood_planks | knitted_fleece
   * @param {{repeat?:number|number[], tile?:number, color?:string, roughness?:number,
   *          normalScale?:number, anisotropy?:number, map?:string, mapRepeat?:number|number[], photo?:boolean}} [o]
   *   repeat: tiles across the surface (fixed); otherwise computed from the surface size / tile (m).
   *   color: tint multiplied into the colour map (#ffffff = as photographed).
   *   roughness: multiplier on the roughness map (1). normalScale: bump strength (1).
   * @returns {object} a texture spec (plain data)
   */
  function textureSpec(name, o) {
    o = o || {};
    var t = TEXTURES[name];
    if (!t) throw new Error('Unknown texture "' + name + '" (use ' + Object.keys(TEXTURES).join(", ") + ")");
    var base = TEX_ROOT + name + "/" + name;
    return {
      iasTexture: name,
      // photo: false keeps only the relief (normal + roughness) under a plain `color`
      src: o.photo === false ? "" : o.map || base + "_diff_1k.jpg",
      // map: an own colour map instead of the photo (e.g. a large painted colour-variation image),
      // tiled mapRepeat times; normal + roughness detail still tile at real size
      mapRepeat: o.map ? (Array.isArray(o.mapRepeat) ? [+o.mapRepeat[0], +o.mapRepeat[1]] : [+(o.mapRepeat || 1), +(o.mapRepeat || 1)]) : null,
      normalMap: base + "_nor_gl_1k.jpg",
      roughnessMap: base + "_rough_1k.jpg",
      tile: o.tile > 0 ? +o.tile : t.tile,
      repeat: o.repeat != null ? (Array.isArray(o.repeat) ? [+o.repeat[0], +o.repeat[1]] : [+o.repeat, +o.repeat]) : null,
      color: o.color || "#ffffff",
      roughness: o.roughness != null ? +o.roughness : 1,
      normalScale: o.normalScale != null ? +o.normalScale : 1,
      anisotropy: o.anisotropy != null ? +o.anisotropy : 8,
    };
  }
  function round2(v) { return Math.round(v * 100) / 100; }
  // Writes the spec onto an entity's material. size: [u, v] metres of the face to cover.
  function applyTextureSpec(el, spec, size) {
    var rp = spec.repeat || [Math.max(0.05, (size && size[0] || spec.tile) / spec.tile), Math.max(0.05, (size && size[1] || spec.tile) / spec.tile)];
    var r = round2(rp[0]) + " " + round2(rp[1]);
    var rm = spec.mapRepeat ? round2(spec.mapRepeat[0]) + " " + round2(spec.mapRepeat[1]) : r;
    var ns = spec.normalScale;
    el.setAttribute("material", {
      color: spec.color, src: spec.src, normalMap: spec.normalMap, roughnessMap: spec.roughnessMap,
      repeat: rm, normalTextureRepeat: r, roughnessTextureRepeat: r,
      roughness: spec.roughness, metalness: 0, normalScale: ns + " " + ns, anisotropy: spec.anisotropy,
    });
    el.setAttribute("data-ias-texture", spec.iasTexture);
    return el;
  }
  // [u, v] metres of a primitive's main face (top of a box, the face of a plane/circle).
  function faceSize(geo) {
    var k = geo.primitive;
    if (k === "box") return [geo.width != null ? geo.width : 1, geo.depth != null ? geo.depth : 1];
    if (k === "plane") return [geo.width != null ? geo.width : 1, geo.height != null ? geo.height : 1];
    if (k === "circle" || k === "ring") { var d = 2 * (geo.radius != null ? geo.radius : geo.radiusOuter != null ? geo.radiusOuter : 1); return [d, d]; }
    if (k === "cylinder" || k === "cone") { var rr = geo.radius != null ? geo.radius : Math.max(geo.radiusTop || 0, geo.radiusBottom || 0) || 1; return [2 * Math.PI * rr, geo.height != null ? geo.height : 1]; }
    if (k === "sphere") { var rs = geo.radius != null ? geo.radius : 1; return [2 * Math.PI * rs, Math.PI * rs]; }
    return [1, 1];
  }

  // ───────────────────────── the api object ─────────────────────────
  function makeApi(def) {
    var paths = {}; // name -> index
    var slidesByPath = {}; // index -> slides[]
    var projectName = null;
    var warnings = [];

    function warn(msg) {
      warnings.push(msg);
      console.warn("[template " + def.id + "] " + msg);
    }
    function pathIndex(ref) {
      if (typeof ref === "number") return ref;
      if (paths[ref] != null) return paths[ref];
      var r = recorder();
      var list = (r && r.allRecordings) || [];
      for (var i = 0; i < list.length; i++) if (list[i].name === ref) return i;
      throw new Error('No camera path named "' + ref + '" — call addCameraPath first');
    }
    // addSection("text") options for an animated layout (ias-animate.js)
    function animOpts(layout, o) {
      if (!window.IAS_ANIMATE || typeof IAS_ANIMATE.sectionOpts !== "function") throw new Error("Animation presets (ias-animate.js) not loaded");
      return IAS_ANIMATE.sectionOpts(layout, o);
    }
    function loadSlidesInto(idx, slides) {
      var s = scroller();
      if (!s) throw new Error("Scroll animator not ready");
      var sel = $("recording-select-scroll");
      if (sel) {
        sel.value = String(idx);
        sel.dispatchEvent(new Event("change", { bubbles: true })); // saves the previous path's slides, loads this one
      } else {
        s.loadRecording(idx);
      }
      s.recordingTextSlides[idx] = slides.map(function (x) {
        var o = { text: x.text, frameNumber: x.frameNumber, durationFrames: x.durationFrames };
        if (x.dock) o.dock = x.dock;
        return o;
      });
      s.loadTextSlidesForRecording(idx);
    }

    /** @namespace api */
    var api = {
      /** Template id (folder name). */
      id: def.id,
      /** The registered definition. */
      def: def,

      /** Bundled sample files that ship with the studio (relative URLs). */
      assets: {
        video: "sample_video.mp4",
        images: {
          hero: "ui-assets/hero-sample-project.png",
          emptyStage: "ui-assets/empty-stage.png",
          emptyCameraPath: "ui-assets/empty-camera-path.png",
          emptyStory: "ui-assets/empty-story.png",
          thumbScene: "ui-assets/thumb-scene-section.png",
          thumbText: "ui-assets/thumb-text-section.png",
          thumbVideo: "ui-assets/thumb-video-section.png",
          thumbAudio: "ui-assets/thumb-audio-section.png",
        },
        /** The model library manifest: [{id, file, category, title, author, license, sizeMeters, …}]. */
        library: library.list || [],
        /** Small CC0 Poly Haven HDRIs for setLighting({env:{src}}): daylight, studio, golden. */
        hdri: HDRI,
      },

      /**
       * URL of a model in the shared library (assets/library/manifest.json).
       * @param {string} id  e.g. "deer", "car-taxi", "skyscraper-a" (see api.assets.library)
       * @returns {string} relative URL, e.g. "assets/library/animals/deer.glb"
       *   (unknown id: a warning, and the URL is guessed as assets/library/<id>.glb)
       */
      lib: function (id) {
        var m = library.byId[id];
        if (m) return m.file;
        warn('lib: no library model "' + id + '"');
        return "assets/library/" + String(id).replace(/[^A-Za-z0-9_-]/g, "") + ".glb";
      },

      /**
       * URL of a file inside this template's own folder.
       * @param {string} file  e.g. "model.glb" → "templates/<id>/model.glb"
       * @returns {string}
       */
      url: function (file) {
        return "templates/" + def.id + "/" + String(file).replace(/^\/+/, "");
      },

      /** HTML-escape a string (for building slide / section HTML). */
      esc: esc,

      /**
       * Sets the project name shown in the top bar (also applied at the end of the build).
       * @param {string} name
       */
      setProjectName: function (name) {
        projectName = String(name || "").trim() || null;
        if (projectName && IAS.project && typeof IAS.project.setName === "function") IAS.project.setName(projectName);
      },

      /**
       * Scene background colour (the <a-sky>). Exported with the article.
       * @param {string} color  CSS hex, e.g. "#0f1115"
       */
      setSky: function (color) {
        var s = sceneEl();
        var sky = s.querySelector("a-sky");
        if (!sky) {
          sky = document.createElement("a-sky");
          s.appendChild(sky);
        }
        sky.setAttribute("color", color || "#000000");
      },
      /** Alias of setSky. */
      setBackground: function (color) {
        api.setSky(color);
      },

      /**
       * Shows/hides the editor's ground grid (editor view aid; not part of the story).
       * @param {boolean} on
       */
      setGrid: function (on) {
        on = !!on;
        var s = sceneEl();
        var btn = $("gridToggle");
        var btnOn = btn ? btn.classList.contains("active") : !!s.querySelector("a-grid");
        if (btn && btnOn !== on) {
          try { btn.click(); } catch (e) {}
        }
        var grids = s.querySelectorAll("a-grid");
        if (on && !grids.length) {
          var g = document.createElement("a-grid");
          g.setAttribute("position", "0 -0.1 0");
          s.appendChild(g);
        } else if (!on) {
          Array.prototype.forEach.call(grids, function (g) { g.remove(); });
        }
      },

      /**
       * Adds a glTF/GLB model and waits for it to load.
       * @param {string} url  e.g. api.assets.house or api.url("model.glb")
       * @param {{position?:number[], rotation?:number[], scale?:number|number[], name?:string,
       *          fit?:number, ground?:boolean, center?:boolean, timeout?:number,
       *          castShadow?:boolean, receiveShadow?:boolean, tint?:string, opacity?:number}} [opts]
       *   fit: scale uniformly so the largest dimension is `fit` metres;
       *   ground: move it so its lowest point sits at position.y;
       *   center: centre it horizontally on position.x/z.
       *   castShadow / receiveShadow: shadows from setLighting / addLight lights
       *     (library models cast shadows by default; other files only when asked).
       *   tint: CSS colour multiplied into the model's colours; opacity: 0–1 (fades the model).
       *   url may also be "lib:<id>" (same as api.lib(id)).
       * @returns {Promise<Element>} the <a-entity gltf-model> (null if the file failed)
       */
      addModel: async function (url, opts) {
        opts = opts || {};
        if (/^lib:/.test(String(url))) url = api.lib(String(url).slice(4));
        var ent = document.createElement("a-entity");
        if (opts.name) {
          ent.id = uniqueId(opts.name);
          ent.setAttribute("data-ias-name", opts.name);
        }
        ent.setAttribute("gltf-model", "url(" + url + ")");
        applyTransform(ent, { position: opts.position || [0, 0, 0], rotation: opts.rotation || [0, 0, 0], scale: opts.scale != null ? opts.scale : 1 });
        var cast = opts.castShadow != null ? !!opts.castShadow : isLibraryUrl(url);
        var recv = !!opts.receiveShadow;
        if (cast || recv) {
          ent.setAttribute("shadow", { cast: cast, receive: recv });
          enableShadows();
        }
        if (opts.tint || (opts.opacity != null && opts.opacity < 1)) {
          var look = {};
          if (opts.tint) look.tint = String(opts.tint);
          if (opts.opacity != null && opts.opacity < 1) look.opacity = Math.max(0, +opts.opacity);
          ent.setAttribute("ias-model-look", look);
        }
        sceneEl().appendChild(ent);
        var res = await waitEvent(ent, ["model-loaded"], ["model-error"], opts.timeout || 20000);
        if (res === "error") {
          warn("Model failed to load: " + url);
          ent.remove();
          return null;
        }
        if (res === "timeout") warn("Model still loading after timeout: " + url);
        if (res === "ok" && (opts.fit || opts.ground || opts.center) && window.THREE) {
          try {
            var T = window.THREE;
            var o3 = ent.object3D;
            var target = vec(opts.position || [0, 0, 0]);
            o3.updateMatrixWorld(true);
            var box = new T.Box3().setFromObject(o3);
            if (opts.fit && !box.isEmpty()) {
              var size = box.getSize(new T.Vector3());
              var maxDim = Math.max(size.x, size.y, size.z) || 1;
              var k = opts.fit / maxDim;
              var sc = ent.getAttribute("scale") || { x: 1, y: 1, z: 1 };
              ent.setAttribute("scale", { x: sc.x * k, y: sc.y * k, z: sc.z * k });
              o3.updateMatrixWorld(true);
              box = new T.Box3().setFromObject(o3);
            }
            if ((opts.ground || opts.center) && !box.isEmpty()) {
              var p = ent.getAttribute("position");
              var np = { x: p.x, y: p.y, z: p.z };
              if (opts.ground) np.y += target.y - box.min.y;
              if (opts.center) {
                var c = box.getCenter(new T.Vector3());
                np.x += target.x - c.x;
                np.z += target.z - c.z;
              }
              ent.setAttribute("position", np);
            }
          } catch (e) {
            warn("Could not fit model: " + e.message);
          }
        }
        scheduleEditor();
        return ent;
      },

      /**
       * Lights the scene with a preset rig (replaces earlier setLighting / addLight lights).
       * Presets: "studio" (key + fill + rim, neutral), "daylight" (sun with soft shadows + sky),
       * "golden" (low warm sun), "overcast" (soft sky, faint shadows), "night" (cool moon + warm
       * practical lights), "gallery" (spotlights on the centre), "space" (one hard sun, black ambient).
       * Lights are saved with the project, exported with the article and removed by New scene.
       * Shadows follow the reader's computer: none in light mode, 1024 px maps on medium, 2048 on high.
       * @param {string|object} preset  name, or {preset, intensity (multiplier, 1), azimuth, elevation (sun,
       *        degrees; 0° = from +Z, 90° = from +X), shadows (true), area (shadow box in m, 40),
       *        center [x,y,z] (what the lights aim at), env (true | false | {src, intensity} | {top, bottom}),
       *        envIntensity, sunColor}
       * @param {object} [opts]  same keys when preset is a name
       * @returns {Element[]} the light entities
       */
      setLighting: function (preset, opts) {
        return setLighting(preset, opts);
      },

      /**
       * Adds one custom light (kept alongside setLighting's rig; saved and exported).
       * @param {"ambient"|"hemisphere"|"directional"|"point"|"spot"} kind
       * @param {{color?:string, groundColor?:string, intensity?:number, position?:number[], target?:number[],
       *          castShadow?:boolean, area?:number, angle?:number, penumbra?:number, distance?:number,
       *          decay?:number, soft?:number, name?:string}} [opts]
       *   directional: shines from position towards target ([0,0,0]); area = shadow box (40 m).
       *   spot: from position towards target (default straight down); angle in degrees (40).
       * @returns {Element} the light entity
       */
      addLight: function (kind, opts) {
        var ok = ["ambient", "hemisphere", "directional", "point", "spot"];
        if (ok.indexOf(kind) < 0) throw new Error('Unknown light "' + kind + '" (use ' + ok.join(", ") + ")");
        return addLightEntity(kind, opts || {});
      },

      /**
       * A photographed PBR surface from assets/library/textures (Poly Haven, CC0): colour, normal and
       * roughness maps, tiled to real size. Pass it as `texture` to addGround / addPrimitive, or use
       * applyTexture on an existing primitive. Saved, undoable and exported (ZIP / hosted packages
       * include the image files).
       * @param {string} name  see api.textures(): asphalt_02, concrete_pavement, cobblestone_01,
       *   grass_ground, forest_floor, coast_sand_01, snow_02, wood_planks, knitted_fleece
       * @param {{repeat?:number|number[], tile?:number, color?:string, roughness?:number,
       *          normalScale?:number, anisotropy?:number, map?:string, mapRepeat?:number|number[]}} [opts]
       *   map: your own colour map (URL) tiled mapRepeat times, keeping the photo's normal + roughness
       *   detail at real size — e.g. a painted large-scale meadow colour with real grass relief.
       *   photo: false — no colour photo, only its relief under `color` (e.g. a grey knit fabric).
       *   tile: metres per repeat (default per texture, e.g. asphalt 3 m) — repeat is then computed from
       *   the surface size; repeat: fixed count instead. color: tint (multiplies the photo).
       * @returns {object} texture spec
       */
      texture: function (name, opts) { return textureSpec(name, opts); },
      /** The surface textures: [{id, title, tile}]. */
      textures: function () { return textureList(); },
      /**
       * Puts a texture spec on an existing primitive (e.g. one made by a template's own slab helper).
       * @param {Element} el  from addPrimitive / addGround
       * @param {object} spec  api.texture(...)
       * @param {number[]} [size]  [u, v] metres of the main face (default: from its geometry)
       * @returns {Element}
       */
      applyTexture: function (el, spec, size) {
        if (!el || !spec) return el;
        var geo = el.getAttribute("geometry") || {};
        return applyTextureSpec(el, spec, size || faceSize(geo));
      },

      /**
       * Adds a flat ground (a plane at y = 0 that receives shadows). Saved, undoable, exported.
       * @param {{size?:number|number[], color?:string, texture?:string, repeat?:number|number[],
       *          receiveShadow?:boolean, position?:number[], roughness?:number, name?:string,
       *          shape?:"square"|"circle"}} [opts]
       *   size: metres (60) or [width, depth]; texture: image URL (tiled `repeat` times).
       * @returns {Element}
       */
      addGround: function (opts) {
        opts = opts || {};
        var sz = Array.isArray(opts.size) ? opts.size : [opts.size || 60, opts.size || 60];
        var circle = opts.shape === "circle";
        var g = api.addPrimitive(circle ? "circle" : "plane", {
          name: opts.name || "Ground",
          position: opts.position || [0, 0, 0],
          rotation: [-90, 0, 0],
          width: circle ? undefined : sz[0],
          height: circle ? undefined : sz[1],
          radius: circle ? sz[0] / 2 : undefined,
          color: opts.color || (opts.texture ? (opts.texture.color || "#ffffff") : "#d9d2c3"),
          roughness: opts.roughness != null ? opts.roughness : 1,
          metalness: 0,
        });
        if (circle) g.setAttribute("geometry", "segments", 64);
        if (opts.texture && typeof opts.texture === "object") {
          applyTextureSpec(g, opts.repeat != null ? Object.assign({}, opts.texture, { repeat: Array.isArray(opts.repeat) ? opts.repeat : [opts.repeat, opts.repeat] }) : opts.texture, circle ? [sz[0], sz[0]] : sz);
          if (opts.roughness != null) g.setAttribute("material", "roughness", opts.roughness);
        } else if (opts.texture) {
          var rp = opts.repeat != null ? (Array.isArray(opts.repeat) ? opts.repeat : [opts.repeat, opts.repeat]) : [sz[0] / 4, sz[1] / 4];
          g.setAttribute("material", "src", opts.texture);
          g.setAttribute("material", "repeat", rp[0] + " " + rp[1]);
        }
        if (opts.receiveShadow !== false) {
          g.setAttribute("shadow", { cast: false, receive: true });
          enableShadows();
        }
        return g;
      },

      /**
       * Adds a Gaussian splat (.splat) the same way the asset loader does.
       * @param {string} url  e.g. "uploads/my-scan.splat"
       * @param {{position?:number[], rotation?:number[], scale?:number|number[]}} [opts]
       * @returns {Promise<Element>} the container entity (id "splatN")
       */
      addSplat: async function (url, opts) {
        if (typeof window.iasAddSplat !== "function") throw new Error("Splat loader not ready");
        var c = window.iasAddSplat(url);
        applyTransform(c, opts || {});
        scheduleEditor();
        await sleep(50);
        return c;
      },

      /**
       * Adds a flat, double-sided image plane (saved/exported like uploaded images).
       * Give width and/or height in metres; a missing one follows the image's aspect ratio.
       * @param {string} url
       * @param {{position?:number[], rotation?:number[], width?:number, height?:number}} [opts]
       * @returns {Promise<Element>} the <a-plane data-ias-image>
       */
      addImagePlane: async function (url, opts) {
        opts = opts || {};
        var s = sceneEl();
        var assets = s.querySelector("a-assets");
        if (!assets) {
          assets = document.createElement("a-assets");
          s.insertBefore(assets, s.firstChild);
        }
        var assetId = "img-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);
        var img = document.createElement("img");
        img.id = assetId;
        img.setAttribute("crossorigin", "anonymous");
        var loaded = new Promise(function (resolve) {
          img.addEventListener("load", function () { resolve(true); }, { once: true });
          img.addEventListener("error", function () { resolve(false); }, { once: true });
          setTimeout(function () { resolve(false); }, 8000);
        });
        img.setAttribute("src", url);
        assets.appendChild(img);
        var plane = document.createElement("a-plane");
        plane.setAttribute("data-ias-image", url);
        applyTransform(plane, { position: opts.position || [0, 1.6, -3], rotation: opts.rotation || [0, 0, 0] });
        if (opts.scale != null) plane.setAttribute("scale", vec(opts.scale));
        plane.setAttribute("width", opts.width || 2);
        plane.setAttribute("height", opts.height || 2);
        plane.setAttribute("material", { src: "#" + assetId, side: "double", transparent: true, shader: "flat" });
        s.appendChild(plane);
        var ok = await loaded;
        if (!ok) warn("Image failed to load: " + url);
        else if (!(opts.width && opts.height) && img.naturalWidth && img.naturalHeight) {
          var ar = img.naturalWidth / img.naturalHeight;
          if (opts.width) plane.setAttribute("height", opts.width / ar);
          else {
            var h = opts.height || 2;
            plane.setAttribute("height", h);
            plane.setAttribute("width", h * ar);
          }
        }
        scheduleEditor();
        return plane;
      },

      /**
       * Adds a stand-in object built from an A-Frame primitive. Saved, undoable and exported.
       * @param {"box"|"sphere"|"cylinder"|"cone"|"plane"|"torus"|"circle"|"ring"|"dodecahedron"|"icosahedron"|"octahedron"|"tetrahedron"|"torusKnot"} kind
       * @param {{position?:number[], rotation?:number[], scale?:number|number[], color?:string,
       *          opacity?:number, name?:string, width?:number, height?:number, depth?:number,
       *          radius?:number, geometry?:object, metalness?:number, roughness?:number,
       *          emissive?:string, emissiveIntensity?:number, wireframe?:boolean, flat?:boolean}} [opts]
       *   geometry: extra A-Frame geometry props (e.g. {radiusTop:0, segmentsRadial:6}).
       *   flat: unlit (shader "flat") — good for diagrams and labels.
       *   parent: a group from addGroup (or its id): position/rotation/scale are then local to it.
       *   "capsule": radius (0.25) + height (total, incl. the rounded ends) or length (straight part).
       *   "cylinder" with radiusTop/radiusBottom is built as a cone (A-Frame's cylinder has one radius).
       * @returns {Element} the <a-entity data-ias-primitive>
       */
      addPrimitive: function (kind, opts) {
        opts = opts || {};
        var ok = ["box", "sphere", "cylinder", "cone", "plane", "torus", "circle", "ring", "dodecahedron", "icosahedron", "octahedron", "tetrahedron", "torusKnot", "triangle", "capsule"];
        if (ok.indexOf(kind) < 0) throw new Error('Unknown primitive "' + kind + '"');
        var host = parentOf(opts.parent);
        if (!host) {
          warn("addPrimitive: parent not found, added to the scene instead");
          host = sceneEl();
        }
        var geo = { primitive: kind };
        if (kind === "capsule") {
          // ias-scene-extras.js geometry: radius + length (straight part).
          // `height` = total height including the two rounded ends.
          var cr = opts.radius != null ? opts.radius : 0.25;
          geo.radius = cr;
          geo.length = opts.length != null ? opts.length : opts.height != null ? Math.max(0, opts.height - 2 * cr) : 0.5;
          if (opts.geometry) for (var cg in opts.geometry) geo[cg] = opts.geometry[cg];
        } else {
          ["width", "height", "depth", "radius", "radiusTop", "radiusBottom", "radiusTubular", "radiusInner", "radiusOuter"].forEach(function (k) {
            if (opts[k] != null) geo[k] = opts[k];
          });
          if (opts.geometry) for (var g in opts.geometry) geo[g] = opts.geometry[g];
        }
        // A-Frame's cylinder has only `radius`; radiusTop/radiusBottom were silently
        // ignored (-> default 1 m). A tapered cylinder is A-Frame's cone.
        if (geo.primitive === "cylinder" && (geo.radiusTop != null || geo.radiusBottom != null)) {
          var r0 = geo.radius != null ? geo.radius : 1;
          geo.primitive = "cone";
          if (geo.radiusTop == null) geo.radiusTop = r0;
          if (geo.radiusBottom == null) geo.radiusBottom = r0;
          delete geo.radius;
        }
        // ...and the reverse: cone given only `radius` means a straight cylinder.
        if (geo.primitive === "cone" && geo.radius != null && geo.radiusTop == null && geo.radiusBottom == null) {
          geo.radiusTop = geo.radiusBottom = geo.radius;
          delete geo.radius;
        }
        var mat = { color: opts.color || "#cccccc" };
        if (opts.opacity != null && opts.opacity < 1) {
          mat.opacity = opts.opacity;
          mat.transparent = true;
        }
        if (opts.metalness != null) mat.metalness = opts.metalness;
        if (opts.roughness != null) mat.roughness = opts.roughness;
        if (opts.emissive) mat.emissive = opts.emissive;
        if (opts.emissiveIntensity != null) mat.emissiveIntensity = opts.emissiveIntensity;
        if (opts.wireframe) mat.wireframe = true;
        if (opts.flat) mat.shader = "flat";
        if (kind === "plane" || kind === "circle" || kind === "ring" || kind === "triangle") mat.side = "double";
        var ent = document.createElement("a-entity");
        ent.setAttribute("data-ias-primitive", kind);
        if (opts.name) {
          ent.id = uniqueId(opts.name);
          ent.setAttribute("data-ias-name", opts.name);
        }
        ent.setAttribute("geometry", geo);
        ent.setAttribute("material", mat);
        if (opts.texture && typeof opts.texture === "object") {
          applyTextureSpec(ent, opts.texture, faceSize(geo)); // the spec's color (tint) replaces opts.color
          if (opts.roughness != null) ent.setAttribute("material", "roughness", opts.roughness);
        }
        applyTransform(ent, { position: opts.position || [0, 0.5, 0], rotation: opts.rotation || [0, 0, 0], scale: opts.scale != null ? opts.scale : 1 });
        host.appendChild(ent);
        scheduleEditor();
        return ent;
      },

      /**
       * Adds an empty group (a pivot). Pass it as `parent` to addPrimitive / addLabel /
       * addGroup: children use the group's local space, so moving, turning or scaling the
       * group moves them all. Saved, undoable, exported; in the editor a click on a child
       * offers “Select group” (Alt+click selects the group directly).
       * @param {{name?:string, position?:number[], rotation?:number[], scale?:number|number[], parent?:Element|string}} [opts]
       * @returns {Element} the <a-entity data-ias-primitive="group"> (always has an id)
       */
      addGroup: function (opts) {
        opts = opts || {};
        var host = parentOf(opts.parent) || sceneEl();
        var ent = document.createElement("a-entity");
        ent.setAttribute("data-ias-primitive", "group");
        ent.id = uniqueId(opts.name || "group");
        if (opts.name) ent.setAttribute("data-ias-name", opts.name);
        applyTransform(ent, { position: opts.position || [0, 0, 0], rotation: opts.rotation || [0, 0, 0], scale: opts.scale != null ? opts.scale : 1 });
        host.appendChild(ent);
        scheduleEditor();
        return ent;
      },

      /**
       * Adds a 3D text annotation (same data as Scene › Annotations; saved and exported).
       * @param {string} text  plain text (line breaks allowed)
       * @param {{position?:number[], rotation?:number[], color?:string, background?:string,
       *          size?:number, maxWidth?:number, name?:string}} [opts]
       *   color: text colour (default #2d3748); background: panel colour (default #ffffff);
       *   size: font size in metres (default 0.3); maxWidth: wrap width in metres (default 2.5).
       *   face: "camera" turns the label towards the active camera every frame (around Y only),
       *         "camera-full" keeps it screen-parallel (also tilts). Editor and export.
       *   parent: a group from addGroup (or its id).
       *   panelPadding / minWidth / minHeight (metres, opt-in): the background panel is fitted to
       *         the laid-out text plus panelPadding (default 0.15), never smaller than minWidth x
       *         minHeight (defaults 0.5 x 0.3, unchanged). The panel is unlit (keeps its colour
       *         under dark lighting) and drawn behind the text without z-fighting at any distance.
       * @returns {Element} the annotation container <a-entity id="annotation-N">
       */
      addLabel: function (text, opts) {
        opts = opts || {};
        var list = G().annotationsList;
        var id = nextAnnotationId();
        var fontSize = opts.size || 0.3;
        var maxWidth = opts.maxWidth || 2.5;
        var bg = opts.background || "#ffffff";
        var color = opts.color || "#2d3748";
        var pos = vec(opts.position || [0, 1.6, -2]);
        var rot = vec(opts.rotation || [0, 0, 0]);
        var c = document.createElement("a-entity");
        c.setAttribute("id", id);
        c.setAttribute("position", pos);
        c.setAttribute("rotation", rot);
        // face: "camera" (turn around Y towards the camera) | "camera-full" (screen-parallel)
        var face = opts.face === "camera" || opts.face === "camera-full" ? opts.face : "";
        if (opts.face && !face) warn('addLabel: unknown face "' + opts.face + '" (use "camera" or "camera-full")');
        if (face) c.setAttribute("ias-billboard", { mode: face === "camera-full" ? "full" : "yaw" });
        var host = parentOf(opts.parent);
        if (!host) {
          warn("addLabel: parent not found, added to the scene instead");
          host = sceneEl();
        }
        var t = document.createElement("a-troika-text");
        t.setAttribute("color", color);
        t.setAttribute("value", String(text));
        t.setAttribute("align", "center");
        t.setAttribute("fill-opacity", "1");
        t.setAttribute("font-size", fontSize);
        t.setAttribute("line-height", "1.2");
        t.setAttribute("max-width", maxWidth);
        t.setAttribute("position", "0 0 0");
        t.setAttribute("anchor", "center");
        t.setAttribute("baseline", "center");
        t.setAttribute("white-space", "normal");
        c.appendChild(t);
        var b = document.createElement("a-plane");
        b.setAttribute("class", "annotation-background");
        b.setAttribute("color", bg);
        b.setAttribute("opacity", "0.9");
        b.setAttribute("shader", "flat"); // unlit: keeps its colour under dark lighting
        b.setAttribute("position", "0 0 -0.01");
        b.setAttribute("width", maxWidth + 0.2);
        b.setAttribute("height", fontSize * 2);
        c.appendChild(b);
        host.appendChild(c);
        // fit the panel to the laid-out text (same as createAnnotation)
        var panel = null;
        if (opts.panelPadding != null || opts.minWidth != null || opts.minHeight != null) {
          panel = {
            padding: opts.panelPadding != null ? Math.max(0, +opts.panelPadding || 0) : 0.15,
            minWidth: opts.minWidth != null ? Math.max(0, +opts.minWidth || 0) : 0.5,
            minHeight: opts.minHeight != null ? Math.max(0, +opts.minHeight || 0) : 0.3,
          };
        }
        var P = panel || { padding: 0.15, minWidth: 0.5, minHeight: 0.3 };
        // troika lays the text out asynchronously (later on a busy page): retry until it has
        // (textRenderInfo), else the panel kept its full maxWidth as a long white bar
        var fitTries = 0;
        setTimeout(function fit() {
          try {
            var o = t.object3D.children.find(function (ch) { return ch.geometry; });
            if ((!o || !o.textRenderInfo) && ++fitTries < 40) { setTimeout(fit, 150); return; }
            if (o && o.geometry) {
              o.geometry.computeBoundingBox();
              var bb = o.geometry.boundingBox;
              if (bb && isFinite(bb.max.x) && isFinite(bb.min.x)) {
                b.setAttribute("width", Math.max(bb.max.x - bb.min.x + P.padding, P.minWidth));
                b.setAttribute("height", Math.max(bb.max.y - bb.min.y + P.padding, P.minHeight));
              }
            }
          } catch (e) {}
        }, 250);
        if (list) {
          var entry = {
            id: id,
            name: opts.name || String(text).split("\n")[0].slice(0, 40),
            text: String(text),
            htmlContent: "<p>" + esc(text).replace(/\n/g, "<br>") + "</p>",
            fontSize: fontSize,
            maxWidth: maxWidth,
            bgColor: bg,
            textColor: color,
            position: pos,
            rotation: rot,
          };
          if (face) entry.face = face;
          if (panel) entry.panel = panel;
          if (host !== sceneEl() && host.id) entry.parent = host.id;
          list.push(entry);
          try { if (hasGlobalFn("updateAnnotationsList")) updateAnnotationsList(); } catch (e) {} // eslint-disable-line no-undef
        }
        scheduleEditor();
        return c;
      },

      /**
       * Generates a camera path in the recorder format and registers it (Camera › Saved paths).
       * Frames run at 30 fps; one frame ≈ one scroll step.
       * @param {string} name  unique name (a suffix is added if taken)
       * @param {object} spec  one of:
       *   {type:"orbit", center:[x,y,z], radius|radiusStart+radiusEnd, height|heightStart+heightEnd,
       *    startAngle:deg (default 35), endAngle:deg (default start+360), lookAt?, frames, ease?}
       *   {type:"dolly", from:[x,y,z], to:[x,y,z], lookAt:[x,y,z] | {from:[..],to:[..]}, frames, ease?}
       *   {type:"flyover", points:[[x,y,z],...], lookAt?:[x,y,z] | (omit → look ahead along the path),
       *    lookAheadDistance?:0.04, lookDown?:metres, frames, ease?}
       *   {type:"keyframes", keys:[{position, lookAt, frame?}], frames, ease?: "inOut"(settle on each key)|"linear"|"smooth"(spline, no stops)}
       *   ease: "inOut" (default) | "linear" | "in" | "out".
       *   Angles: 0° puts the camera on +Z of the centre, 90° on +X.
       *   fov (any type, optional): vertical field of view in degrees for this path (e.g. 35 for a
       *   long lens, 90 for a wide one). Stored per frame (step_1.fov) and honoured by the editor
       *   stage, the Reader preview and both exports; other paths keep the camera's own lens.
       *   Film shots also frame their subject for this lens.
       * @returns {number} the path index
       */
      addCameraPath: function (name, spec) {
        var r = recorder();
        if (!r) throw new Error("Camera recorder not ready");
        var base = String(name || "Camera path");
        var nm = base, n = 2;
        var taken = function (x) { return r.allRecordings.some(function (rec) { return rec.name === x; }); };
        while (taken(nm)) nm = base + " " + n++;
        spec = spec || {};
        var fov = spec.fov != null ? +spec.fov : null;
        if (fov != null && !(fov >= 5 && fov <= 150)) {
          warn("addCameraPath: fov " + spec.fov + " ignored (use 5–150 degrees)");
          fov = null;
        }
        if (fov != null && spec.baseFov == null) spec = Object.assign({}, spec, { baseFov: fov });
        var rec = buildRecording(nm, spec);
        if (fov != null && rec && rec.step_1 && !(rec.step_1.fov && rec.step_1.fov.length)) {
          var nf = (rec.step_1.position || []).length;
          rec.step_1.fov = [];
          for (var fi = 0; fi < nf; fi++) rec.step_1.fov.push(fov);
        }
        r.allRecordings.push(rec);
        r.selectedRecordingIndex = r.allRecordings.length - 1;
        try { r.updateRecordingSelector && r.updateRecordingSelector(); } catch (e) {}
        try { r.updateRecordingInfo && r.updateRecordingInfo(); } catch (e) {}
        var s = scroller();
        try { s && s.updateRecordingSelector && s.updateRecordingSelector(); } catch (e) {}
        var idx = r.allRecordings.length - 1;
        paths[base] = idx;
        paths[nm] = idx;
        return idx;
      },

      /**
       * Pins text slides to frames of a camera path (Story stage). Replaces that path's slides.
       * @param {string|number} path  path name (as given to addCameraPath) or index
       * @param {{frame:number, duration:number, html:string, dock?:"center"|"left"|"right"|"bottom"}[]} slides
       *   frame ≥ 1, duration in frames; html may use <h2>, <p>, <strong>, <em>, <br>.
       *   dock: this slide's caption position (overrides setSlideStyle's position).
       */
      addSlides: function (path, slides) {
        var idx = pathIndex(path);
        var list = (slides || []).map(function (x) {
          var o = {
            text: x.html != null ? String(x.html) : "<p>" + esc(x.text || "") + "</p>",
            frameNumber: Math.max(1, Math.round(x.frame || 1)),
            durationFrames: Math.max(1, Math.round(x.duration || 60)),
          };
          var d = normDock(x.dock);
          if (x.dock && !d) warn('addSlides: unknown dock "' + x.dock + '" (use center, left, right or bottom)');
          if (d) o.dock = d;
          return o;
        });
        slidesByPath[idx] = list;
        loadSlidesInto(idx, list);
        // keep 3D sections already added for this path in sync
        sections().forEach(function (sec) {
          if (sec.type === "3d" && sec.recordingIndex === idx && sec.hasTextSlides) sec.textSlides = JSON.parse(JSON.stringify(list));
        });
        refreshSections();
      },

      /**
       * Appends an Article Builder section (Publish stage), using the builder's own modal functions.
       * @param {"text"|"3d"|"hotspot"|"video"|"audio"} type
       * @param {object} opts
       *   text:    {title, html, background?:"#ffffff", height?:vh(100)}
       *   3d:      {title, path:name|index (alias pathName), height?:scroll vh(300), withSlides?:true}
       *   hotspot: {title, imageUrl, background?, height?:vh(100),
       *             hotspots:[{x:0..1, y:0..1, type:"info"|"eye", title?, text, imageUrl?}]}
       *   video:   {title, url, scrollDuration?:vh(300), background?:"#000000"}  (scroll-scrubbed, muted)
       *   audio:   {title, text, url?, background?, height?}  — without `url` this becomes a text
       *            section with the transcript (no speech is generated).
       * @returns {Promise<number>} the section's index
       */
      addSection: async function (type, opts) {
        opts = opts || {};
        var g = G();
        if (!g.articleStructure) throw new Error("Article Builder not ready");
        var secs = g.articleStructure.sections;
        var before = secs.length;
        var last = function () { return secs.length > before ? secs[secs.length - 1] : null; };

        if (type === "text") {
          if (hasGlobalFn("openArticleSectionModal") && hasGlobalFn("saveArticleSection") && $("article-section-title")) {
            openArticleSectionModal(-1); // eslint-disable-line no-undef
            $("article-section-title").value = opts.title || "";
            try { window.IAS && IAS.safeSetHTML ? IAS.safeSetHTML(articleSectionQuill.root, opts.html || "") : (articleSectionQuill.root.innerHTML = opts.html || ""); } catch (e) {} // eslint-disable-line no-undef
            if (opts.background) $("article-section-bg").value = opts.background;
            saveArticleSection(); // eslint-disable-line no-undef
          }
          var t = last();
          if (!t) {
            t = { type: "article", title: "", content: "", bgColor: "#ffffff", minHeight: 100 };
            secs.push(t);
          }
          t.title = opts.title || "";
          t.content = window.IAS && IAS.sanitizeHTML ? IAS.sanitizeHTML(opts.html || "") : opts.html || "";
          t.bgColor = opts.background || t.bgColor || "#ffffff";
          t.minHeight = Math.max(20, Math.round(opts.height || t.minHeight || 100));
          // opts.anim / opts.layout / opts.data (ias-animate.js: animation presets, layout variants)
          if (window.IAS_ANIMATE && IAS_ANIMATE.applySectionOpts) IAS_ANIMATE.applySectionOpts(t, opts);
        } else if (type === "3d") {
          var ref = opts.path != null ? opts.path : opts.pathName != null ? opts.pathName : opts.pathIndex;
          var idx = pathIndex(ref == null ? 0 : ref);
          var withSlides = opts.withSlides !== false;
          if (hasGlobalFn("open3DSectionModal") && hasGlobalFn("save3DSection") && $("3d-section-name")) {
            open3DSectionModal(-1); // eslint-disable-line no-undef
            $("3d-section-name").value = opts.title || "";
            $("3d-section-recording").value = String(idx);
            $("3d-section-has-text").checked = withSlides;
            save3DSection(); // eslint-disable-line no-undef
          }
          var d = last();
          if (!d) {
            d = { type: "3d", name: "", recordingIndex: idx, scrollDuration: 300, hasTextSlides: withSlides, textSlides: [] };
            secs.push(d);
          }
          d.name = opts.title || "";
          d.recordingIndex = idx;
          d.scrollDuration = Math.max(50, Math.round(opts.height || opts.scrollDuration || 300));
          d.hasTextSlides = withSlides;
          if (withSlides && slidesByPath[idx]) d.textSlides = JSON.parse(JSON.stringify(slidesByPath[idx]));
          if (!withSlides) d.textSlides = [];
        } else if (type === "hotspot") {
          if (!g.hotspotsList) throw new Error("Hotspots not available");
          if (!opts.imageUrl) throw new Error("hotspot section needs imageUrl");
          var dim = await new Promise(function (resolve) {
            var im = new Image();
            var fin = function (w, h) { resolve({ w: w, h: h }); };
            im.onload = function () { fin(im.naturalWidth || 1000, im.naturalHeight || 1000); };
            im.onerror = function () { warn("Hotspot image failed to load: " + opts.imageUrl); fin(1000, 1000); };
            setTimeout(function () { fin(1000, 1000); }, 8000);
            im.src = opts.imageUrl;
          });
          var markers = (opts.hotspots || []).map(function (h, i) {
            var fx = h.x > 1 ? h.x / 100 : h.x; // accept 0..1 or 0..100
            var fy = h.y > 1 ? h.y / 100 : h.y;
            var txt = h.title ? h.title + (h.text ? " — " + h.text : "") : h.text || "";
            return {
              id: "marker-" + Date.now() + "-" + i,
              x: Math.round((fx || 0) * dim.w),
              y: Math.round((fy || 0) * dim.h),
              type: h.type === "eye" ? "eye" : "info",
              text: txt,
              image: h.type === "eye" && h.imageUrl ? h.imageUrl : null,
            };
          });
          g.hotspotsList.push({
            id: "hotspot-" + Date.now() + "-" + Math.floor(Math.random() * 1e4),
            name: opts.title || "Hotspot " + (g.hotspotsList.length + 1),
            image: opts.imageUrl,
            imageWidth: dim.w,
            imageHeight: dim.h,
            markers: markers,
          });
          try { if (hasGlobalFn("updateHotspotsList")) updateHotspotsList(); } catch (e) {} // eslint-disable-line no-undef
          var hIdx = g.hotspotsList.length - 1;
          if (hasGlobalFn("openHotspotSectionModal") && hasGlobalFn("saveHotspotSection") && $("hotspot-section-select")) {
            openHotspotSectionModal(-1); // eslint-disable-line no-undef
            $("hotspot-section-name").value = opts.title || "";
            $("hotspot-section-select").value = String(hIdx);
            if (opts.background) $("hotspot-section-bg").value = opts.background;
            saveHotspotSection(); // eslint-disable-line no-undef
          }
          var hs = last();
          if (!hs) {
            hs = { type: "hotspot", name: "", hotspotIndex: hIdx, bgColor: "#ffffff", minHeight: 100 };
            secs.push(hs);
          }
          hs.name = opts.title || "";
          hs.hotspotIndex = hIdx;
          hs.bgColor = opts.background || hs.bgColor || "#ffffff";
          hs.minHeight = Math.max(20, Math.round(opts.height || hs.minHeight || 100));
          if (window.IAS_ANIMATE && IAS_ANIMATE.applySectionOpts) IAS_ANIMATE.applySectionOpts(hs, { anim: opts.anim });
        } else if (type === "video") {
          if (!g.videosList) throw new Error("Videos not available");
          if (!opts.url) throw new Error("video section needs url");
          var meta = await new Promise(function (resolve) {
            var v = document.createElement("video");
            v.muted = true;
            v.defaultMuted = true;
            v.autoplay = false;
            v.preload = "metadata";
            var fin = function (m) {
              try { v.removeAttribute("src"); v.load(); } catch (e) {}
              resolve(m);
            };
            v.addEventListener("loadedmetadata", function () {
              fin({ duration: v.duration || 10, width: v.videoWidth || 1920, height: v.videoHeight || 1080 });
            }, { once: true });
            v.addEventListener("error", function () { warn("Video failed to load: " + opts.url); fin(null); }, { once: true });
            setTimeout(function () { fin({ duration: 10, width: 1920, height: 1080 }); }, 8000);
            v.src = opts.url;
          });
          if (!meta) meta = { duration: 10, width: 1920, height: 1080 };
          g.videosList.push({
            id: "video-" + Date.now() + "-" + Math.floor(Math.random() * 1e4),
            title: opts.title || "Video",
            src: opts.url,
            filename: String(opts.url).replace(/^\//, ""),
            duration: meta.duration,
            width: meta.width,
            height: meta.height,
          });
          try { if (hasGlobalFn("updateVideosList")) updateVideosList(); } catch (e) {} // eslint-disable-line no-undef
          var vIdx = g.videosList.length - 1;
          if (hasGlobalFn("openVideoSectionModal") && hasGlobalFn("saveVideoSection") && $("video-section-select")) {
            openVideoSectionModal(-1); // eslint-disable-line no-undef
            $("video-section-name").value = opts.title || "";
            $("video-section-select").value = String(vIdx);
            if (opts.background) $("video-section-bg").value = opts.background;
            saveVideoSection(); // eslint-disable-line no-undef
          }
          var vs = last();
          if (!vs) {
            vs = { type: "video", name: "", videoIndex: vIdx, bgColor: "#000000", scrollDuration: 300 };
            secs.push(vs);
          }
          vs.name = opts.title || "";
          vs.videoIndex = vIdx;
          vs.bgColor = opts.background || vs.bgColor || "#000000";
          vs.scrollDuration = Math.max(50, Math.round(opts.scrollDuration || opts.height || 300));
          if (window.IAS_ANIMATE && IAS_ANIMATE.applySectionOpts) IAS_ANIMATE.applySectionOpts(vs, { anim: opts.anim });
        } else if (type === "audio") {
          if (!opts.url) {
            warn('Audio section "' + (opts.title || "") + '" has no url: added its transcript as a text section instead.');
            var paras = String(opts.text || "")
              .split(/\n{2,}/)
              .filter(Boolean)
              .map(function (p) { return "<p>" + esc(p) + "</p>"; })
              .join("");
            return api.addSection("text", {
              title: opts.title || "Listen",
              html: "<p><em>Audio transcript</em></p>" + (paras || "<p>Transcript goes here.</p>"),
              background: opts.background || "#f7fafc",
              height: opts.height || 80,
            });
          }
          if (!g.audiosList) throw new Error("Audio not available");
          g.audiosList.push({
            id: "audio-" + Date.now() + "-" + Math.floor(Math.random() * 1e4),
            title: opts.title || "Audio",
            text: opts.text || "",
            audioUrl: opts.url,
            voice: opts.voice || "file",
            dtype: "file",
          });
          try { if (hasGlobalFn("updateAudioFilesList")) updateAudioFilesList(); } catch (e) {} // eslint-disable-line no-undef
          var aIdx = g.audiosList.length - 1;
          if (hasGlobalFn("openAudioSectionModal") && hasGlobalFn("saveAudioSection") && $("audio-section-select")) {
            openAudioSectionModal(-1); // eslint-disable-line no-undef
            $("audio-section-title").value = opts.title || "Audio";
            $("audio-section-select").value = String(aIdx);
            if (opts.background) $("audio-section-bg").value = opts.background;
            saveAudioSection(); // eslint-disable-line no-undef
          }
          var as = last();
          if (!as) {
            var au = g.audiosList[aIdx];
            as = { type: "audio", title: "", audioIndex: aIdx, text: au.text, audioUrl: au.audioUrl, voice: au.voice, dtype: au.dtype, bgColor: "#f7fafc", minHeight: 80 };
            secs.push(as);
          }
          as.title = opts.title || "Audio";
          as.bgColor = opts.background || as.bgColor || "#f7fafc";
          as.minHeight = Math.max(20, Math.round(opts.height || as.minHeight || 80));
        } else {
          throw new Error('Unknown section type "' + type + '" (use text, 3d, hotspot, video or audio)');
        }
        refreshSections();
        return secs.length - 1;
      },

      /**
       * Puts a title card (headline, dek, byline) as the FIRST section; calling again replaces it.
       * @param {{title:string, dek?:string, byline?:string, kicker?:string, background?:string, height?:number}} o
       * @returns {Promise<number>} 0
       */
      setTitleCard: async function (o) {
        o = o || {};
        var html = "";
        if (o.kicker) html += "<p><strong>" + esc(String(o.kicker).toUpperCase()) + "</strong></p>";
        if (o.dek) html += "<p><em>" + esc(o.dek) + "</em></p>";
        if (o.byline) html += "<p>" + esc(o.byline) + "</p>";
        var secs = sections();
        for (var i = secs.length - 1; i >= 0; i--) if (secs[i].iasTitleCard) secs.splice(i, 1);
        var idx = await api.addSection("text", { title: o.title || "", html: html, background: o.background || "#ffffff", height: o.height || 100, anim: o.anim });
        var sec = secs.splice(idx, 1)[0];
        sec.iasTitleCard = true;
        // title-card look (ias-design.js): mode "overlay" (text over the picture) | "below" | "off";
        // media: picture URL | "scene" | {type:"image"|"video"|"scene"|"none", src, alt, caption}
        if (o.mode || o.media) {
          var md = o.media;
          if (typeof md === "string") md = md === "scene" || md === "none" ? { type: md } : { type: /\.(mp4|webm|mov)(\?|$)/i.test(md) ? "video" : "image", src: md, alt: o.mediaAlt || "" };
          sec.tc = { mode: o.mode === "below" || o.mode === "off" ? o.mode : "overlay", media: md || { type: "auto" } };
        }
        secs.unshift(sec);
        refreshSections();
        return 0;
      },

      /**
       * Closing: a final full-width picture (or the live 3D scene) with one short last line.
       * Templates without one get it automatically after build (ias-design.js autoDesign).
       * @param {{kicker?:string, media?:string|{type:"image"|"video"|"scene"|"none", src?:string, alt?:string, caption?:string}, alt?:string, caption?:string, background?:string}} o
       * @returns {number} the section index
       */
      setClosing: function (o) {
        o = o || {};
        if (!(IAS.articleDesign && IAS.articleDesign.addClosing)) { warn("setClosing needs ias-design.js"); return -1; }
        var md = o.media;
        if (typeof md === "string") md = md === "scene" || md === "none" ? { type: md } : { type: /\.(mp4|webm|mov)(\?|$)/i.test(md) ? "video" : "image", src: md, alt: o.alt || "", caption: o.caption || "" };
        var i = IAS.articleDesign.addClosing({ media: md, kicker: o.kicker, background: o.background, history: false });
        refreshSections();
        return i;
      },

      // ── Animated article layouts (ias-animate.js; see README "Scroll animations") ──
      // Each is a text section with a `layout` + `data`; all accept title, html (intro),
      // background, height and anim {preset, intensity, direction, stagger}. Return the section index.

      /** Pull quote. @param {{quote:string, attribution?:string, role?:string}} o */
      addQuote: function (o) { return api.addSection("text", animOpts("quote", o)); },
      /** Stat cards that count up. @param {{items:Array<{value:number|string, label?:string, prefix?:string, suffix?:string, decimals?:number, display?:"card"|"ring"|"bar", max?:number, locale?:string}>}} o */
      addStats: function (o) { return api.addSection("text", animOpts("stats", o)); },
      /** Horizontal strip of image cards (pinned + scrolls sideways on desktop). @param {{items:Array<string|{src:string, caption?:string, alt?:string}>}} o */
      addGallery: function (o) { return api.addSection("text", animOpts("gallery-strip", o)); },
      /** Before/after comparison slider. @param {{before:string|{src,alt?,label?}, after:string|{src,alt?,label?}, start?:number, caption?:string}} o */
      addBeforeAfter: function (o) { return api.addSection("text", animOpts("before-after", o)); },
      /** Sticky media + scrolling text steps. @param {{media:string|{src,alt?}, side?:"left"|"right", steps:Array<string|{html?:string, text?:string, src?:string, alt?:string}>}} o */
      addStickySplit: function (o) { return api.addSection("text", animOpts("sticky-split", o)); },
      /** Chapter title card. @param {{title:string, number?:number|string, kicker?:string, subtitle?:string}} o */
      addChapter: function (o) { return api.addSection("text", animOpts("chapter", o)); },

      /**
       * Interactive 2D blocks (ias-2d-blocks.js; contract templates/2D-BLOCKS.md). A block is a text
       * section {layout:"ias2d", data:{block, ...}}; works in 2D and 3D articles. Synchronous.
       *   add(name, data, {title, content, at, background, height}) → index. `at` = section index to
       *       insert at; default: before the closing section (Article design), else at the end.
       *   replace(index, name, data, {title, content, background, height}) → index. Keeps the old
       *       section's title, text, background and iasFrom3D unless given.
       *   find(nameOf3DPart) → index of the 2D section made from the 3D section of that name (-1)
       *   names() → block names
       */
      blocks2d: {
        names: function () { return IAS.blocks2d ? IAS.blocks2d.names.slice() : []; },
        add: function (name, data, o) {
          if (!IAS.blocks2d) throw new Error("Interactive 2D blocks (ias-2d-blocks.js) not loaded");
          o = o || {};
          var secs = sections();
          var t = IAS.blocks2d.make(name, data, o);
          var at = o.at;
          if (at == null) {
            at = secs.length;
            for (var i = secs.length - 1; i >= 0; i--) if (secs[i] && secs[i].iasClosing) { at = i; break; }
          }
          at = Math.max(0, Math.min(secs.length, Math.round(+at) || 0));
          if (window.IAS_ANIMATE && IAS_ANIMATE.applySectionOpts) IAS_ANIMATE.applySectionOpts(t, {}); // motion style
          secs.splice(at, 0, t);
          refreshSections();
          return at;
        },
        replace: function (index, name, data, o) {
          if (!IAS.blocks2d) throw new Error("Interactive 2D blocks (ias-2d-blocks.js) not loaded");
          o = o || {};
          var secs = sections();
          var old = secs[index];
          if (!old) throw new Error("api.blocks2d.replace: no section " + index);
          var t = IAS.blocks2d.make(name, data, {
            title: o.title != null ? o.title : old.title || old.name || "",
            content: o.content != null ? o.content : old.type === "article" && old.layout !== "sticky-split" ? old.content || "" : "",
            background: o.background || old.bgColor,
            height: o.height,
          });
          ["iasFrom3D", "motionStyle", "motionSpeed", "motionIntensity", "ai", "anim"].forEach(function (k) { if (old[k] != null) t[k] = old[k]; });
          secs[index] = t;
          refreshSections();
          return index;
        },
        find: function (name3d) {
          var secs = sections();
          for (var i = 0; i < secs.length; i++) if (secs[i] && secs[i].iasFrom3D && secs[i].iasFrom3D.name === name3d) return i;
          return -1;
        },
      },
      /**
       * Article-wide animation style: "calm" | "newspaper" | "longread" | "magazine" | "bold" |
       * "documentary" | "cinematic" | "datadesk" | "explainer" | "broadcast" | "swiss" | "playful" | "none"
       * (labels work too: "Calm editorial", "Bold feature", "Data desk", "Gentle for long reads"…).
       * Optional opts {speed: "slower"|"normal"|"faster", intensity: "subtle"|"normal"|"strong"}.
       * @returns {string} the style id
       */
      setMotionStyle: function (name, opts) {
        if (!window.IAS_ANIMATE) { warn("Animation presets (ias-animate.js) not loaded: setMotionStyle ignored"); return "none"; }
        var id = IAS_ANIMATE.setMotionStyle(name);
        if (opts && (opts.speed != null || opts.intensity != null) && IAS_ANIMATE.setMotionOptions) IAS_ANIMATE.setMotionOptions(opts);
        return id;
      },

      /**
       * Replaces the post-processing effect stack (Scene › Effects).
       * @param {Array<string|{type:string, on?:boolean, params?:object, mix?:number}>} stack
       *   ids from IAS_FX.EFFECTS, e.g. "vignette", "grade", "film_look", "bloom", "tilt_shift".
       *   Unknown ids are skipped with a warning. [] clears all effects.
       */
      setEffects: function (stack) {
        var FX = window.IAS_FX;
        var list = (stack || [])
          .map(function (e) { return typeof e === "string" ? { type: e, on: true } : e; })
          .filter(function (e) {
            if (!e || !e.type) return false;
            if (FX && FX.EFFECTS && !FX.EFFECTS[e.type]) {
              warn('Unknown effect "' + e.type + '" skipped');
              return false;
            }
            return true;
          })
          .map(function (e) {
            var o = { type: e.type, on: e.on !== false, params: e.params || {} };
            if (e.mix != null) o.mix = e.mix;
            return o;
          });
        var s = sceneEl();
        var pp = s.components && s.components["post-processing"];
        if (pp && typeof pp.setList === "function") pp.setList(list);
        else if (FX && FX.stringifyStack) s.setAttribute("post-processing", { effect: "none", stack: FX.stringifyStack(list) });
        else warn("Effects are not available");
      },

      /**
       * Adds a film-language camera shot framed on an object (ias-cinema.js) as a new path.
       * Same as addCameraPath(name, {type: shotType, ...opts}).
       * @param {string} name
       * @param {string} shotType  dolly-in | dolly-out | truck | crane-up | crane-down | pedestal-up |
       *   pedestal-down | orbit | reveal-orbit | push-past | whip-pan | dolly-zoom | rack-focus |
       *   handheld | fly-through | top-down-hero   (IAS.cinema.shots.list())
       * @param {object} opts  {target: element | "#id" | data-ias-name | [x,y,z] | {center, radius},
       *   target2 (whip-pan / rack-focus far subject / push-past foreground), frames, distance (m),
       *   height (m above the target centre), angle (deg, 0 = +Z), ease, intensity, direction, points}
       * @returns {number} the path index
       */
      addShot: function (name, shotType, opts) {
        if (!(IAS.cinema && IAS.cinema.shots)) throw new Error("Shots need ias-cinema.js");
        return api.addCameraPath(name, Object.assign({}, opts || {}, { type: shotType }));
      },

      /**
       * Appends a film-language shot to the end of an existing camera path (ias-cinema.js),
       * with a short eased bridge from the path's last pose. Slides already pinned to the
       * path keep their frames; the new frames follow them.
       * @param {string|number} path  path name (as given to addCameraPath / addShot) or index
       * @param {object} shotSpec  {type: shot id (see addShot), target, target2, frames, distance,
       *   height, angle, ease, intensity, bridge?: frames of the bridge (default 30)}
       *   (also accepted: appendShot(path, "dolly-in", {target, ...}))
       * @returns {number} the path index
       */
      appendShot: function (path, shotSpec, maybeOpts) {
        if (!(IAS.cinema && IAS.cinema.shots && typeof IAS.cinema.shots.append === "function")) throw new Error("appendShot needs ias-cinema.js");
        var spec = typeof shotSpec === "string" ? Object.assign({}, maybeOpts || {}, { type: shotSpec }) : Object.assign({}, shotSpec || {});
        if (!spec.type) throw new Error("appendShot: shotSpec.type is required (e.g. \"dolly-in\")");
        var type = spec.type;
        delete spec.type;
        var idx = pathIndex(path);
        return IAS.cinema.shots.append(idx, type, spec);
      },

      /**
       * Applies a story mood (ias-cinema.js): lighting, sky, effect stack, caption style and
       * the default camera ease/pace. An active brand kit keeps its caption colours.
       * @param {string} name  serious-investigation | upbeat-explainer | nostalgic-history |
       *   cinematic-drama | calm-nature | clean-product | night-city | data-newsroom
       */
      setMood: function (name) {
        if (!(IAS.cinema && IAS.cinema.moods)) { warn("setMood needs ias-cinema.js"); return null; }
        return IAS.cinema.moods.apply(name, { history: false });
      },

      /** Effect ids available in this build (for reference while authoring). */
      listEffects: function () {
        var FX = window.IAS_FX;
        return FX && FX.EFFECTS ? Object.keys(FX.EFFECTS) : [];
      },

      /**
       * Look of the text-slide overlay cards in 3D sections (Story › overlay settings).
       * @param {{background?:string, opacity?:number, width?:number, direction?:"bottom-to-center"|"left-to-center"|"right-to-center"|"top-to-center",
       *          position?:"center"|"left"|"right"|"bottom", textColor?:string}} o
       *   opacity 0–100 (or 0–1), width 30–100 (% of the viewport; left/right docks cap it at 42).
       *   position (alias dock): where cards sit — beside the subject (left/right) or under it
       *   (bottom); phones (< 600 px wide) always use bottom. A slide's own {dock} wins.
       *   textColor: caption text colour (CSS hex).
       */
      setSlideStyle: function (o) {
        o = o || {};
        function setInput(id, val, evt) {
          var el = $(id);
          if (!el || val == null) return;
          el.value = String(val);
          el.dispatchEvent(new Event(evt, { bubbles: true }));
        }
        setInput("overlay-bg-color", o.background, "change");
        if (o.opacity != null) setInput("overlay-bg-opacity", Math.round(o.opacity <= 1 ? o.opacity * 100 : o.opacity), "input");
        if (o.width != null) setInput("overlay-width-slider", Math.round(Math.min(100, Math.max(30, o.width))), "input");
        setInput("direction-select", o.direction, "change");
        var dock = normDock(o.position != null ? o.position : o.dock);
        if ((o.position != null || o.dock != null) && !dock) warn('setSlideStyle: unknown position "' + (o.position || o.dock) + '" (use center, left, right or bottom)');
        if (dock) setInput("overlay-dock-select", dock, "change");
        if (o.textColor) setInput("overlay-text-color", o.textColor, "input");
        var s = scroller();
        if (s) {
          if (dock) s.overlayDock = dock;
          if (o.textColor) s.overlayTextColor = o.textColor;
          if (o.background) s.overlayBgColor = o.background;
          if (o.opacity != null) s.overlayBgOpacity = (o.opacity <= 1 ? o.opacity * 100 : o.opacity) / 100;
          if (o.width != null) s.overlayWidth = Math.round(Math.min(100, Math.max(30, o.width)));
          try { s.updateOverlayStyles && s.updateOverlayStyles(); } catch (e) {}
        }
      },

      /**
       * Read-back for authors and tests: what the build has made so far.
       * @returns {{paths:{name:string, frames:number, slides:number}[], sections:number, primitives:number, groups:number, labels:number}}
       */
      info: function () {
        var r = recorder();
        var s = scroller();
        try { if (s && s.currentRecordingIndex >= 0 && s.autoSaveCurrentSlides) s.autoSaveCurrentSlides(); } catch (e) {}
        var recs = (r && r.allRecordings) || [];
        var sc = sceneEl();
        return {
          paths: recs.map(function (rec, i) {
            var st = rec && rec.step_1;
            var sl = (s && s.recordingTextSlides && s.recordingTextSlides[i]) || slidesByPath[i] || [];
            return {
              name: rec && rec.name,
              frames: (st && st.position && st.position.length) || (st && st.frameCount) || 0,
              slides: sl.filter(function (x) { return x && x.frameNumber > 0 && x.durationFrames > 0; }).length,
            };
          }),
          sections: sections().length,
          primitives: sc ? sc.querySelectorAll("[data-ias-primitive]:not([data-ias-primitive='group'])").length : 0,
          groups: sc ? sc.querySelectorAll("[data-ias-primitive='group']").length : 0,
          labels: sc ? sc.querySelectorAll("[id^='annotation-']").length : 0,
        };
      },

      /** Wait `ms` milliseconds (e.g. to let a heavy asset settle). */
      wait: function (ms) {
        return sleep(ms);
      },

      /** Shows a status line in the "Building…" overlay and logs it to the console. */
      log: function (msg) {
        overlayLog(msg);
        console.info("[template " + def.id + "] " + msg);
      },

      /** @private */
      _warnings: warnings,
      /** @private */
      _projectName: function () {
        return projectName;
      },
    };
    // api.charts.* — 3D chart toolkit (templates/charts.js, loaded by templates/index.js)
    if (IAS.charts && typeof IAS.charts.create === "function") {
      try { api.charts = IAS.charts.create(api); } catch (e) { console.warn("[IAS.templates] charts unavailable", e); }
    }
    return api;
  }

  // ───────────────────────── registry ─────────────────────────
  function normVersions(v) {
    var out = (Array.isArray(v) ? v : []).map(function (x) { return String(x).toLowerCase(); }).filter(function (x, i, a) { return (x === "3d" || x === "2d") && a.indexOf(x) === i; });
    return out.length ? out : ["3d", "2d"];
  }
  function register(def) {
    if (!def || typeof def !== "object") throw new Error("IAS.templates.register: def must be an object");
    if (!/^[a-z0-9_-]{1,48}$/.test(def.id || "")) throw new Error("IAS.templates.register: bad id " + def.id);
    if (typeof def.build !== "function") throw new Error("IAS.templates.register: " + def.id + " has no build()");
    if (registry[def.id]) console.warn("[IAS.templates] replacing template " + def.id);
    else regOrder.push(def.id);
    registry[def.id] = {
      id: def.id,
      title: def.title || def.id,
      category: def.category || "Other",
      inspiredBy: def.inspiredBy || "",
      description: def.description || "",
      thumbnail: def.thumbnail || "templates/" + def.id + "/thumb.png",
      estMinutes: def.estMinutes || null,
      // explanatory 3-step storyboard (SVG in the template folder), shown on the gallery card
      storyboard: def.storyboard ? (/^(templates\/|\/|https?:)/.test(def.storyboard) ? def.storyboard : "templates/" + def.id + "/" + def.storyboard) : "",
      landing: def.landing || "publish",
      hidden: !!def.hidden,
      design: def.design, // false = no automatic title card / accent / closing; or {mute:false, closing:false}
      build: def.build,
      // optional: async build2d(api, ctx) — interactive 2D blocks for the 2D version (templates/2D-BLOCKS.md)
      build2d: typeof def.build2d === "function" ? def.build2d : null,
      // which versions the gallery offers: ["3d","2d"] (default) or ["2d"] for templates without a 3D
      // section (the Version picker then hides "3D scene"). Fallback: IAS.templates.defaultVersions[id] (templates/index.js)
      versions: normVersions(def.versions || (IAS.templates && IAS.templates.defaultVersions && IAS.templates.defaultVersions[def.id])),
    };
    try { window.dispatchEvent(new CustomEvent("ias:templates-changed", { detail: { id: def.id } })); } catch (e) {}
    return registry[def.id];
  }
  function list(opts) {
    var order = (IAS.templates && IAS.templates.order) || [];
    var out = [];
    order.forEach(function (id) {
      if (registry[id]) out.push(registry[id]);
    });
    regOrder.forEach(function (id) {
      if (order.indexOf(id) < 0) out.push(registry[id]);
    });
    if (!(opts && opts.includeHidden)) out = out.filter(function (d) { return !d.hidden; });
    return out;
  }

  // ───────────────────────── apply ─────────────────────────
  function projectHasContent() {
    var r = recorder();
    var s = sceneEl();
    var assets = s ? s.querySelectorAll("[gltf-model], [gaussian-splatting], [data-ias-image], [data-ias-primitive], [data-ias-light], [id^='annotation-']").length : 0;
    return sections().length > 0 || ((r && r.allRecordings) || []).length > 0 || assets > 0;
  }

  // After a build the stage must look through the story camera (the camera-path
  // camera), not the editor's free camera. Every `new Editor()` (scheduleEditor,
  // restoreScene's timers) creates a fresh editor camera with active:true, and
  // when that happened after the landing stage was chosen the rendered view
  // (and the post-processing composer, which follows the active camera) stayed
  // on the editor camera at its default pose instead of frame 0 of the path.
  function settleCamera(landing) {
    if (editorTimer) {
      clearTimeout(editorTimer);
      editorTimer = null;
      try {
        if (typeof Editor !== "undefined") new Editor(); // eslint-disable-line no-undef
      } catch (e) {}
    }
    if (landing === "scene") return; // Scene stage edits with the editor camera
    var s = scroller();
    var el = s && s.el;
    if (!el || !el.getAttribute("camera")) return;
    Array.prototype.forEach.call(document.querySelectorAll("a-scene [camera]"), function (c) {
      if (c !== el && c.getAttribute("camera").active) c.setAttribute("camera", "active", false);
    });
    if (!el.getAttribute("camera").active) el.setAttribute("camera", "active", true);
    try { IAS.sync && IAS.sync.fitCamera && IAS.sync.fitCamera(el.sceneEl); } catch (e) {}
  }

  /**
   * @param {string} id
   * @param {{force?:boolean, confirm?:boolean, mode?:"3d"|"2d"}} [opts]  force:true (or confirm:false) replaces
   *   the current project without the "Save changes?" dialog (programmatic use; unsaved
   *   changes are discarded, Undo still restores them). The UI always asks.
   *   mode "2d": after the normal build, templates/article2d.js turns every 3D part into pictures
   *   and flat charts (articleStructure.articleMode = "2d": the export loads no 3D code).
   */
  async function apply(id, opts) {
    opts = opts || {};
    var force = opts.force === true || opts.confirm === false;
    var def = registry[id];
    if (!def) {
      toast("Template “" + id + "” is not available.", "error");
      return false;
    }
    if (building) return false;
    try { IAS.onboarding && IAS.onboarding.closeStart && IAS.onboarding.closeStart(); } catch (e) {}

    // (a) reset — through IAS.project so unsaved changes get the Save / Don't save dialog
    var dirty = false;
    try { dirty = !!(IAS.project && IAS.project.isDirty && IAS.project.isDirty()); } catch (e) {}
    if (IAS.project && typeof IAS.project.newScene === "function" && (dirty || projectHasContent())) {
      var ok = await IAS.project.newScene(force ? { confirm: false } : undefined);
      if (!ok) return false; // cancelled (or editor still starting)
    }

    var api = makeApi(def);
    var mode2d = opts.mode === "2d" && !!(IAS.article2d && IAS.article2d.convert);
    if (opts.mode === "2d" && !mode2d) api._warnings.push("2D version unavailable (templates/article2d.js not loaded): built the 3D version");
    // One undo step per template: steps captured during the build (article design defaults, debounced
    // change detection during 2D stills) are merged into the one "Template" step below (IAS.history.squash);
    // the brand restyle after apply (ias-studio-tools.js) joins it through IAS.templates.lastApply
    var h0 = null;
    try { if (IAS.history && IAS.history.state) { IAS.history.flush && IAS.history.flush(); h0 = IAS.history.state().index; } } catch (e) {}
    var stepLabel = "Template: " + def.title + (mode2d ? " (2D)" : "");
    building = { def: def, api: api };
    IAS.templates.api = api;
    showOverlay(def.title + (mode2d ? " (2D)" : ""));
    var failed = null;
    try {
      await whenSceneReady();
      await loadLibrary();
      api.assets.library = library.list || [];
      var charts2d = mode2d ? IAS.article2d.wrapCharts(api) : null; // record chart data for the flat 2D charts
      overlayLog("Building the scene");
      await def.build(api);
      // Article design defaults (ias-design.js): title card over the opening picture/scene,
      // one accent colour, quiet section colours, a closing picture. def.design === false opts out.
      if (def.design !== false && IAS.articleDesign && IAS.articleDesign.autoDesign) {
        try { IAS.articleDesign.autoDesign(def.design || {}); } catch (e) { console.warn("[IAS.templates] article design defaults failed", e); }
      }
      if (mode2d) {
        overlayLog("Making the 2D version: pictures of the scene");
        await sleep(600); // let models, textures and labels settle before the stills
        // build2d written with IAS.simple2d starts with S.clear(): it replaces every middle section,
        // so convert only the title card and closing pictures (if build2d fails, convert the rest below)
        var replaces = typeof def.build2d === "function" && /\bS\.clear\(\)/.test(String(def.build2d));
        var st2 = await IAS.article2d.convert({ log: overlayLog, keep3D: replaces });
        console.info("[IAS.templates] " + id + " 2D version:", st2);
        if (st2 && st2.failed) api._warnings.push(st2.failed + " 3D section(s) had no camera path: kept as text");
        // Interactive 2D blocks (templates/2D-BLOCKS.md): the template replaces or adds sections with
        // api.blocks2d.*; the 3D scene is still there for ctx.still(). Same undo step as the build.
        if (typeof def.build2d === "function") {
          overlayLog("Making the 2D version: interactive blocks");
          try {
            await def.build2d(api, {
              sections: sections(),
              still: function (frameOrPose, o) { return IAS.article2d.still ? IAS.article2d.still(frameOrPose, o) : Promise.reject(new Error("IAS.article2d.still unavailable")); },
              charts: charts2d || [],
              chartSVG: IAS.article2d.chartSVG,
            });
          } catch (e2) {
            console.warn("[IAS.templates] " + id + " build2d failed:", e2);
            api._warnings.push("Interactive 2D blocks failed (" + (e2 && e2.message ? e2.message : e2) + "): the generic 2D pictures are kept where nothing was replaced");
            if (replaces) {
              try { await IAS.article2d.convert({ log: overlayLog }); } catch (e4) { console.warn("[IAS.templates] " + id + " 2D pictures failed:", e4); }
            }
          }
          try { if (IAS.article2d.restoreCamera) IAS.article2d.restoreCamera(); } catch (e3) {}
        }
      }
    } catch (err) {
      failed = err;
      console.error("[IAS.templates] " + id + " failed:", err);
    }

    // (d) finish — also after an error, so the scene stays usable
    try {
      var name = api._projectName() || def.title;
      if (IAS.project && typeof IAS.project.setName === "function") IAS.project.setName(name);
      var s = scroller();
      if (s && s.currentRecordingIndex >= 0 && s.animationData) {
        try { s.jumpToFrame(0); } catch (e) {}
      }
      refreshSections();
      try { window.dispatchEvent(new CustomEvent("ias:change", { detail: { source: "template", template: id } })); } catch (e) {}
      try { IAS.history && IAS.history.capture && IAS.history.capture(stepLabel); } catch (e) {}
      try { if (h0 != null && IAS.history.squash) IAS.history.squash(h0, stepLabel); } catch (e) {}
      IAS.templates.lastApply = h0 != null ? { h0: h0, label: stepLabel, id: id } : null;
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
      try { IAS.nav && IAS.nav.refreshStatus && IAS.nav.refreshStatus(); } catch (e) {}
      try { IAS.progress && IAS.progress.refresh && IAS.progress.refresh(); } catch (e) {}
      try { IAS.project && IAS.project.refresh && IAS.project.refresh(); } catch (e) {}
      try { IAS.onboarding && IAS.onboarding.updateEmptyStates && IAS.onboarding.updateEmptyStates(); } catch (e) {}
      // Land on the next real job: Story › Article, where the [bracketed] placeholders
      // are replaced (an old landing: "publish" said "done" before the user did anything).
      var landing = failed ? "scene" : def.landing && def.landing !== "publish" ? def.landing : "story";
      try { settleCamera(landing); } catch (e) {}
      try { IAS.nav && IAS.nav.go && IAS.nav.go(landing, landing === "story" ? "article-structure-panel" : undefined); } catch (e) {}
      try { settleCamera(landing); } catch (e) {}
      if (s && s.currentRecordingIndex >= 0 && s.animationData && landing !== "scene") {
        try { s.jumpToFrame(0); } catch (e) {}
      }
      if (!failed && sections().length) {
        try {
          if (IAS.preview) {
            if (IAS.preview.isOpen && !IAS.preview.isOpen()) IAS.preview.open();
            setTimeout(function () { try { IAS.preview.refresh(); } catch (e) {} }, 400);
          }
        } catch (e) {}
      }
    } catch (e) {
      console.warn("[IAS.templates] finishing failed", e);
    }
    hideOverlay();
    building = null;
    IAS.templates.api = null;

    if (failed) {
      toast("“" + def.title + "” stopped early: " + (failed && failed.message ? failed.message : failed) + ". What was built so far is kept — Undo removes it.", "error", 10000);
      return false;
    }
    var w = api._warnings.length;
    var ph = 0;
    try { ph = (IAS.nav && IAS.nav.placeholders) ? IAS.nav.placeholders().length : 0; } catch (e) {}
    // simplify pass (a2): the next-step strip at the top of the panel already says what to do next (say it once)
    var strip = false;
    try { var fs = IAS.firstArticle && IAS.firstArticle.state ? IAS.firstArticle.state() : null; strip = !!(fs && !fs.dismissed); } catch (e) {}
    if (strip) toast("“" + def.title + "” is ready." + (w ? " (" + w + " warning" + (w > 1 ? "s" : "") + " in the console)" : ""), "success", 4000);
    else toast("“" + def.title + "” is ready. Next step: " + (ph ? "replace the " + ph + " [bracketed] placeholder" + (ph > 1 ? "s" : "") + " with your story." : "make it your story.") + (w ? " (" + w + " warning" + (w > 1 ? "s" : "") + " in the console)" : ""), "success", 6000);
    return true;
  }

  IAS.templates = {
    /** Display order (filled by templates/index.js). */
    order: [],
    register: register,
    list: list,
    get: function (id) {
      return registry[id] || null;
    },
    apply: apply,
    isBuilding: function () {
      return !!building;
    },
    /** api of the build in progress, else null */
    api: null,
    /** Exposed for tests / tools: build a recorder-format path without registering it. */
    buildRecording: buildRecording,
    /** A template api bound to the open project, for tools outside a template build (ias-assistant.js). */
    makeApi: function (id) { return makeApi({ id: id || "assistant", title: "Assistant" }); },
    /** Model library manifest (array; empty until loaded) and a promise for it. */
    library: function () { return library.list || []; },
    libraryReady: function () { return loadLibrary(); },
    /** Resolves when templates/index.js has tried to load every template file. */
    ready: Promise.resolve(),
  };
})();
