/* ============================================================
   ias-perf.js: make the 3D view fit the computer it runs on.

   Loaded right after aframe.min.js (before post-processing.js and
   gaussian-splat-viewer.js) in the editor AND in exported articles.
   Dependency-free; everything editor-only (toasts, top-bar chip, modal)
   is skipped when window.IAS / the editor DOM is absent.

   window.IAS_PERF (also IAS.perf):
     tier            "low" | "medium" | "high"  (what is applied now)
     mode            "auto" | "low" | "medium" | "high" (localStorage "perfLevel")
     detectedTier    tier from the hardware check (+ frame-time sample)
     scale           dynamic resolution factor (floor..1)
     fps             smoothed frames per second while rendering
     setTier(t)      t = auto/low/medium/high, persisted, applied live
     on(ev, fn)      ev = "change" (any state) | "tier" (tier changed)
     poke()          "something changed, draw now" (wakes the idle throttle)

   Tiers change:
     pixel ratio cap      low 1 · medium min(dpr,1.25) · high min(dpr,2)
     canvas size cap      low 1024x864 · medium 1600x1200 · high = authored
                          (never larger than the scene's own maxCanvasWidth/Height)
     antialias            low forces "antialias:false" before the WebGL context
                          exists. It can't change after context creation, so a
                          later switch only takes effect after a reload. Higher
                          tiers keep whatever the page authored.
     shadows              low adds shadow="enabled:false" before scene init
                          (same reload caveat).
     effects              heavy stacks render at a lower pixel ratio on low /
                          medium; the editor panel marks slow effects. Exported
                          pages on low tier switch off the heaviest effects
                          (cost >= 4), see filterStack().
     gaussian splats      sort throttle + max splat count on low/medium.
     dynamic resolution   all tiers, floor differs.
     idle throttle        editor only, all tiers (see isActive()).
     shadow maps          all tiers: redrawn only when a shadow caster or a
                          shadow light changed (a moving camera alone does not
                          change a shadow map); low caps the map at 1024 px,
                          medium at 2048 (live, no reload).
     playback (editor)    while the timeline plays or is scrubbed, static
                          meshes are merged / instanced with ias-optimize.js
                          (as in the exported article) and frozen; restored
                          when playback stops or something in them changes.
                          Dynamic resolution may go down (never up) while it
                          plays. The reader preview iframe draws at a lower
                          rate while the editor plays (low/medium), and the
                          editor stage draws at a lower rate while the reader
                          preview drives it (low/medium).
     effects (low/medium) depth-only effect stacks reuse the scene's own depth
                          instead of a second scene pass (post-processing.js
                          Stack.depthOnly).
     auto tier            in Auto mode, a tier that stays far too slow even at
                          the lowest dynamic resolution steps down one tier.
   ============================================================ */
(function () {
  "use strict";
  if (window.IAS_PERF) return;

  var KEY = "perfLevel"; // shared with the Performance modal (old values low/medium/high still valid)
  var TOAST_KEY = "ias.perf.lightToastShown";
  var ORDER = ["low", "medium", "high"];
  var LABEL = { auto: "Auto", low: "Low", medium: "Medium", high: "High" };
  var MB = 1024 * 1024;

  var TIERS = {
    low: {
      prCap: 1, maxW: 1024, maxH: 864, floor: 0.5,
      fxHigh: 0.6, fxMed: 0.8, // extra pixel-ratio factor while a heavy effect stack is on
      sortMs: 100, maxSplats: 2000000,
      idleFxFps: 20, // idle frame rate when effects are on (they may animate)
      shadowCap: 1024, previewFps: 10, followFps: 15,
      forceNoAA: true, noShadows: true,
      warnSplat: 150 * MB, warnModel: 80 * MB,
    },
    medium: {
      prCap: 1.25, maxW: 1600, maxH: 1200, floor: 0.6,
      fxHigh: 0.85, fxMed: 1,
      sortMs: 50, maxSplats: 4000000,
      idleFxFps: 30,
      shadowCap: 2048, previewFps: 15, followFps: 20,
      warnSplat: 400 * MB, warnModel: 200 * MB,
    },
    high: {
      prCap: 2, maxW: 0, maxH: 0, floor: 0.75,
      fxHigh: 1, fxMed: 1,
      sortMs: 0, maxSplats: 0,
      idleFxFps: 0, // 0 = no idle throttle while effects are on (keeps output identical)
      shadowCap: 0, previewFps: 0, followFps: 0, // 0 = unchanged
      warnSplat: 0, warnModel: 0,
    },
  };
  var IDLE_AFTER_MS = 1500; // no input / change for this long = idle
  var IDLE_SAFETY_MS = 250; // still draw ~4 fps when idle, in case something we can't see animates

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function idx(t) { var i = ORDER.indexOf(t); return i < 0 ? 1 : i; }
  function minTier(a, b) { return ORDER[Math.min(idx(a), idx(b))]; }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function isEditor() { return !!document.getElementById("ias-topbar"); }

  /* ---------------- 1. hardware detection ---------------- */
  function probeGPU() {
    var info = { ok: false, renderer: "", vendor: "", webgl2: false, maxTex: 0, caveat: false };
    var tryCtx = function (type, strict) {
      try {
        var c = document.createElement("canvas");
        c.width = c.height = 1;
        return c.getContext(type, { failIfMajorPerformanceCaveat: strict, antialias: false, depth: false });
      } catch (e) { return null; }
    };
    var gl = tryCtx("webgl2", true);
    if (gl) info.webgl2 = true;
    else {
      gl = tryCtx("webgl2", false);
      if (gl) { info.webgl2 = true; info.caveat = true; } // the browser itself says "this will be slow"
      else {
        gl = tryCtx("webgl", true) || tryCtx("experimental-webgl", true);
        if (!gl) { gl = tryCtx("webgl", false); if (gl) info.caveat = true; }
      }
    }
    if (!gl) return info;
    info.ok = true;
    try {
      info.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
      var ext = gl.getExtension("WEBGL_debug_renderer_info");
      info.renderer = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "");
      info.vendor = String((ext && gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR) || "");
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext(); // free the probe context right away
    } catch (e) { /* ignore */ }
    return info;
  }

  function classify(info) {
    var r = (info.renderer + " " + info.vendor).toLowerCase();
    var why = [], tier = "medium", discrete = false;
    var cores = navigator.hardwareConcurrency || 0;
    var mem = navigator.deviceMemory || 0; // Chromium only, rounded, max 8
    var dpr = window.devicePixelRatio || 1;
    var scr = window.screen || { width: 1920, height: 1080 };
    var px = scr.width * scr.height * dpr * dpr;
    var mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");

    if (!info.ok) return { tier: "low", why: ["this browser can't show 3D"], discrete: false };
    if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(r) || info.caveat) {
      return { tier: "low", why: ["software rendering"], discrete: false };
    }
    if (/apple m\d/.test(r)) { tier = "high"; discrete = true; why.push("Apple silicon"); }
    else if (/apple gpu/.test(r)) {
      // Safari hides the model. Apple silicon Macs have >= 8 cores and a Retina screen.
      tier = !mobile && cores >= 8 && info.maxTex >= 16384 && dpr >= 2 ? "high" : "medium";
      why.push("Apple GPU (model hidden)");
    } else if (/nvidia|geforce|quadro|rtx|gtx|tesla/.test(r)) {
      if (/\bmx\s?\d{2,3}\b|\bgt\s?\d{3,4}\b|\bnvs\b|\bion\b|tegra/.test(r)) { tier = "medium"; why.push("entry NVIDIA GPU"); }
      else { tier = "high"; discrete = true; why.push("NVIDIA GPU"); }
    } else if (/radeon|amd|\bati\b/.test(r)) {
      if (/\brx\s?\d|radeon pro|vega ?(56|64)|radeon vii|\br9\b|\bw\d{4}\b|firepro/.test(r)) { tier = "high"; discrete = true; why.push("AMD Radeon GPU"); }
      else { tier = "medium"; why.push("AMD integrated graphics"); }
    } else if (/intel/.test(r)) {
      if (/\barc\b/.test(r)) { tier = "high"; discrete = true; why.push("Intel Arc GPU"); }
      else if (/iris.{0,14}xe/.test(r)) { tier = "medium"; why.push("Intel Iris Xe"); }
      else { tier = "low"; why.push(/iris/.test(r) ? "Intel Iris (older)" : "Intel HD/UHD graphics"); }
    } else if (/mali|adreno|powervr|videocore|apple a\d|immortalis/.test(r)) {
      tier = /adreno.{0,6}[6-9]\d\d|mali-g7\d|immortalis/.test(r) ? "medium" : "low";
      why.push("mobile GPU");
    } else why.push("unknown GPU");

    if (!info.webgl2) { tier = "low"; why.push("no WebGL2"); }
    if (info.maxTex && info.maxTex < 4096) { tier = "low"; why.push("small max texture"); }
    else if (info.maxTex && info.maxTex < 8192) { tier = minTier(tier, "medium"); why.push("max texture " + info.maxTex); }
    if (cores && cores <= 2) { tier = "low"; why.push(cores + " CPU threads"); }
    else if (cores && cores <= 4) { tier = minTier(tier, "medium"); why.push(cores + " CPU threads"); }
    if (mem && mem <= 2) { tier = "low"; why.push(mem + " GB memory"); }
    else if (mem && mem <= 4) { tier = minTier(tier, "medium"); why.push(mem + " GB memory"); }
    if (mobile) tier = minTier(tier, "medium");
    if (px >= 8e6 && tier === "medium" && !discrete) { tier = "low"; why.push("very high-res screen on integrated GPU"); }
    return { tier: tier, why: why, discrete: discrete };
  }

  /* ---------------- state ---------------- */
  var S = {
    gpu: null, detected: "medium", why: [], sampled: false, sampleMs: 0,
    mode: "auto", tier: "medium", scale: 1, fps: 0,
    scene: null, renderer: null, authoredMax: null, prCapExtra: 0,
    fxLevel: "none", lastPoke: now(), lastDraw: 0, prevFull: false, idle: false,
    dts: [], ema: 0, lowWins: 0, highWins: 0, lastChange: 0, winStart: 0,
    animActive: false, lastScan: 0, camM: new Float32Array(16), camP: new Float32Array(16),
    sample: null, listeners: { change: [], tier: [] }, warned: {}, chip: null,
    integrated: false, floorWins: 0, readerAt: -1e9, syncHooked: false,
  };

  function readMode() {
    var v = (lsGet(KEY) || "auto").toLowerCase();
    return v === "low" || v === "medium" || v === "high" ? v : "auto";
  }
  function emit(ev, detail) {
    var a = S.listeners[ev] || [];
    for (var i = 0; i < a.length; i++) { try { a[i](detail); } catch (e) { console.warn("[ias-perf] listener failed", e); } }
  }
  function snapshot() { return { tier: S.tier, mode: S.mode, scale: S.scale, fps: S.fps, detectedTier: S.detected }; }

  function setTierInternal(t, reason) {
    if (t === S.tier) return;
    var old = S.tier;
    S.tier = t;
    S.scale = 1; S.lowWins = S.highWins = 0; S.lastChange = now();
    applyRenderer();
    applySplatConfig();
    refilterExportStack();
    reapplyEffects();
    SH.needScan = true;
    emit("tier", { tier: t, from: old, reason: reason || "" });
    emit("change", snapshot());
    updateChip();
  }

  /* ---------------- 2. apply per tier ---------------- */
  function basePR() {
    var dpr = window.devicePixelRatio || 1;
    var b = Math.min(dpr, TIERS[S.tier].prCap);
    // integrated graphics on a scaled (125% / 150%) laptop screen: medium draws
    // one buffer pixel per CSS pixel instead of 1.25 (about 36% fewer pixels)
    if (S.tier === "medium" && S.integrated) b = Math.min(b, 1);
    if (S.prCapExtra > 0) b = Math.min(b, S.prCapExtra);
    return b;
  }
  function fxFactor() {
    var c = TIERS[S.tier];
    return S.fxLevel === "high" ? c.fxHigh : S.fxLevel === "medium" ? c.fxMed : 1;
  }
  function targetPR() {
    return basePR() * Math.max(0.4, S.scale * fxFactor());
  }
  function applyRenderer() {
    var r = S.renderer, sc = S.scene;
    if (!r || !sc || (r.xr && r.xr.isPresenting)) return;
    // Canvas cap. A-Frame clamps using window.devicePixelRatio, not the renderer's
    // ratio, so scale the cap by dpr/basePR to keep the intended buffer size.
    var cfg = TIERS[S.tier], a = S.authoredMax || { width: 1920, height: 1920 };
    // (Only the tier cap is compensated; a splat's own pixelRatio cap shrinks the
    // buffer exactly as it did before this file existed.)
    var dpr = window.devicePixelRatio || 1, k = dpr / Math.min(dpr, cfg.prCap);
    var capW = a.width === -1 ? cfg.maxW || -1 : cfg.maxW ? Math.min(a.width, cfg.maxW) : a.width;
    var capH = a.height === -1 ? cfg.maxH || -1 : cfg.maxH ? Math.min(a.height, cfg.maxH) : a.height;
    var w = capW === -1 ? -1 : Math.round(capW * k), h = capH === -1 ? -1 : Math.round(capH * k);
    // Medium/high: never let the cap shrink the drawing buffer below one
    // buffer pixel per CSS pixel of the stage (A-Frame applies the cap by
    // shrinking the buffer, which the 100% canvas then upscales = blurry).
    // Lift the size cap to the box and enforce the buffer cap through the
    // pixel ratio instead, floored at 1. Low tier keeps the hard cap.
    var prBufCap = Infinity;
    var box = sc.canvas && sc.canvas.parentElement;
    var bw = box ? box.offsetWidth : 0, bh = box ? box.offsetHeight : 0;
    if (S.tier !== "low" && bw > 0 && bh > 0 && (w !== -1 || h !== -1)) {
      if (w !== -1) { prBufCap = Math.min(prBufCap, Math.max(1, capW / bw)); w = Math.max(w, Math.ceil(bw * dpr) + 2); }
      if (h !== -1) { prBufCap = Math.min(prBufCap, Math.max(1, capH / bh)); h = Math.max(h, Math.ceil(bh * dpr) + 2); }
    }
    var m = sc.maxCanvasSize || {};
    var resized = false;
    if (m.width !== w || m.height !== h) {
      sc.maxCanvasSize = { width: w, height: h };
      try { sc.resize(); } catch (e) { /* camera not ready yet */ }
      resized = true;
    }
    var pr = Math.min(targetPR(), prBufCap);
    if (Math.abs(r.getPixelRatio() - pr) > 0.001) { r.setPixelRatio(pr); resized = true; }
    if (resized) poke(); // a resized canvas is blank until the next draw
  }
  // gaussian-splat-viewer asks for a pixel ratio (default 1); treat it as a cap.
  function capPixelRatio(v) {
    v = Number(v);
    if (!(v > 0)) return;
    S.prCapExtra = S.prCapExtra > 0 ? Math.min(S.prCapExtra, v) : v;
    applyRenderer();
  }
  var splatCfg = { sortIntervalMs: 0, maxSplats: 0 };
  function applySplatConfig() {
    var c = TIERS[S.tier];
    splatCfg.sortIntervalMs = c.sortMs;
    splatCfg.maxSplats = c.maxSplats;
  }

  // Before A-Frame creates the WebGL context (it waits for readyState "complete").
  function preInitScene() {
    var cfg = TIERS[S.tier];
    var scenes = document.querySelectorAll("a-scene");
    for (var i = 0; i < scenes.length; i++) {
      var sc = scenes[i];
      if (sc.hasLoaded || sc.renderer) continue;
      var raw = Element.prototype.getAttribute.call(sc, "renderer") || "";
      if (cfg.forceNoAA && !/antialias\s*:\s*false/i.test(raw)) {
        raw = raw.replace(/antialias\s*:\s*[^;]*;?/i, "").trim();
        raw = "antialias: false" + (raw ? "; " + raw : "");
        Element.prototype.setAttribute.call(sc, "renderer", raw);
      }
      if (cfg.noShadows && !Element.prototype.hasAttribute.call(sc, "shadow")) {
        Element.prototype.setAttribute.call(sc, "shadow", "enabled: false");
      }
    }
  }

  /* effect stack cost (drives fxFactor) */
  function updateFxLevel() {
    var sc = S.scene, comp = sc && sc.components && sc.components["post-processing"];
    var lvl = "none";
    if (comp && window.IAS_FX && IAS_FX.estimateCost) {
      try { lvl = IAS_FX.estimateCost(comp.list || []).level; } catch (e) { lvl = "none"; }
    }
    if (lvl !== S.fxLevel) { S.fxLevel = lvl; applyRenderer(); }
  }
  // Re-run the effect stack after a tier change (post-processing.js picks the
  // cheaper depth source on low / medium, see Stack.depthOnly).
  function reapplyEffects() {
    var comp = S.scene && S.scene.components && S.scene.components["post-processing"];
    if (comp && typeof comp.apply === "function") { try { comp.apply(); } catch (e) { /* ignore */ } }
  }
  function isHeavy(def) { return !!def && ((def.cost || 1) >= 3 || !!def.gbuffer); }
  // Exported pages on a low-tier computer: switch off the heaviest effects
  // (cost >= 4: bokeh DOF, painterly, watercolor) and, if the stack is still
  // "high", the remaining cost-3 / depth-buffer ones. The editor never drops
  // the author's effects; it only marks them (effectWarning) and lowers res.
  function filterStack(list) {
    if (!Array.isArray(list) || isEditor() || S.tier !== "low" || !window.IAS_FX || !IAS_FX.EFFECTS) return list;
    var E = IAS_FX.EFFECTS, dropped = [];
    var pass = function (lst, test) {
      return lst.map(function (e) {
        var d = e && E[e.type];
        if (d && e.on !== false && d.stage !== "render" && test(d)) { dropped.push(d.label || e.type); return Object.assign({}, e, { on: false }); }
        return e;
      });
    };
    var out = pass(list, function (d) { return (d.cost || 1) >= 4; });
    try { if (IAS_FX.estimateCost(out).level === "high") out = pass(out, isHeavy); } catch (e) { /* ignore */ }
    if (dropped.length) console.info("[ias-perf] light mode: skipped heavy effects on this computer: " + dropped.join(", "));
    return out;
  }
  function refilterExportStack() {
    if (isEditor() || !S.scene || !window.IAS_FX) return;
    var comp = S.scene.components && S.scene.components["post-processing"];
    if (!comp || !comp.data || !IAS_FX.listFromData) return;
    try { comp.list = filterStack(IAS_FX.listFromData(comp.data)); comp.apply(); } catch (e) { /* ignore */ }
    updateFxLevel();
  }
  function effectWarning(def) {
    if (!def) return "";
    if (S.tier === "low" && isHeavy(def)) return "May be slow on this computer";
    if (S.tier === "medium" && (def.cost || 1) >= 4) return "May be slow on this computer";
    return "";
  }
  function costNote(level) {
    if (S.tier === "low" && (level === "high" || level === "medium")) return "Rendered at reduced resolution on this computer";
    if (S.tier === "medium" && level === "high") return "Rendered at slightly reduced resolution on this computer";
    return "";
  }

  /* ---------------- 6. loading budget ---------------- */
  function notify(msg, kind) {
    if (window.IAS && typeof IAS.toast === "function" && isEditor()) {
      IAS.toast(msg, { kind: kind || "warning", timeout: 9000 });
    } else console.warn("[ias-perf] " + msg);
  }
  function kindOf(name) {
    var n = String(name || "").toLowerCase().split("?")[0];
    if (/\.(splat|ksplat|ply|spz)$/.test(n)) return "splat";
    if (/\.(glb|gltf|obj|fbx)$/.test(n)) return "model";
    return "";
  }
  function checkLoad(kind, bytes, name) {
    kind = kind || kindOf(name);
    bytes = Number(bytes) || 0;
    if (!kind || !bytes) return false;
    var c = TIERS[S.tier], lim = kind === "splat" ? c.warnSplat : c.warnModel;
    if (!lim || bytes <= lim) return false;
    var short = String(name || "this file").split(/[\\/]/).pop().split("?")[0];
    var key = short + ":" + Math.round(bytes / MB);
    if (S.warned[key] && now() - S.warned[key] < 120000) return true;
    S.warned[key] = now();
    notify("“" + short + "” is large (" + Math.round(bytes / MB) + " MB). It may use up the memory of this computer" +
      (kind === "splat" && c.maxSplats ? "; only part of it will be shown in light mode." : " and load slowly."));
    return true;
  }
  function watchFileInputs() {
    var scan = function (files) {
      if (!files) return;
      for (var i = 0; i < files.length; i++) checkLoad(kindOf(files[i].name), files[i].size, files[i].name);
    };
    document.addEventListener("change", function (e) {
      var t = e.target;
      if (t && t.tagName === "INPUT" && t.type === "file") scan(t.files);
    }, true);
    document.addEventListener("drop", function (e) { scan(e.dataTransfer && e.dataTransfer.files); }, true);
  }

  /* ---------------- 4. idle throttle (editor) ---------------- */
  function poke() { S.lastPoke = now(); }
  function timelinePlaying() {
    var tl = window.IAS && IAS.timeline;
    return !!(tl && tl.playing);
  }
  function cameraMoved() {
    var sc = S.scene, cam = sc && sc.camera;
    if (!cam) return true;
    cam.updateWorldMatrix(true, false); // render is skipped while idle, so refresh it ourselves
    var a = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, moved = false;
    for (var i = 0; i < 16; i++) {
      if (Math.abs(a[i] - S.camM[i]) > 1e-6 || Math.abs(p[i] - S.camP[i]) > 1e-6) moved = true;
      S.camM[i] = a[i]; S.camP[i] = p[i];
    }
    return moved;
  }
  // Things that animate without input: A-Frame animations, glTF mixers, videos.
  function scanAnimations() {
    var sc = S.scene, act = false;
    try {
      var els = sc.querySelectorAll("*");
      for (var i = 0; i < els.length && !act; i++) {
        var comps = els[i].components;
        if (!comps) continue;
        for (var k in comps) {
          if (k === "animation-mixer") { act = true; break; }
          if (k === "animation" || k.indexOf("animation__") === 0) {
            if (comps[k].animationIsPlaying !== false) { act = true; break; }
          }
        }
      }
      if (!act) {
        var vids = document.querySelectorAll("video");
        for (var j = 0; j < vids.length; j++) if (!vids[j].paused && !vids[j].ended) { act = true; break; }
      }
    } catch (e) { act = true; }
    S.animActive = act;
  }
  function isActive(t) {
    if (cameraMoved()) { S.lastPoke = t; return true; } // always run: keeps the stored matrix current
    if (t - S.lastPoke < IDLE_AFTER_MS) return true;
    if (S.sample) return true;
    if (timelinePlaying()) { S.lastPoke = t; return true; }
    if (window.AFRAME && AFRAME.INSPECTOR && AFRAME.INSPECTOR.opened) return true;
    if (t - S.lastScan > 1000) { S.lastScan = t; scanAnimations(); }
    return S.animActive;
  }
  function idleInterval() {
    if (S.fxLevel === "none") return IDLE_SAFETY_MS;
    var f = TIERS[S.tier].idleFxFps;
    return f ? 1000 / f : 0;
  }
  function watchActivity() {
    var p = function () { S.inputAt = now(); poke(); };
    ["pointerdown", "pointerup", "wheel", "keydown", "keyup", "input", "change", "touchstart", "touchmove", "focusin"].forEach(function (ev) {
      window.addEventListener(ev, p, { capture: true, passive: true });
    });
    // Mouse hover only counts over the 3D view or while a button is held.
    window.addEventListener("pointermove", function (e) {
      if (e.buttons || (e.target && e.target.tagName === "CANVAS")) { S.inputAt = now(); poke(); }
    }, { capture: true, passive: true });
    var rz = 0;
    window.addEventListener("resize", function () {
      poke();
      clearTimeout(rz);
      rz = setTimeout(applyRenderer, 150); // devicePixelRatio may change (window moved to another screen)
    });
    document.addEventListener("visibilitychange", function () {
      S.dts.length = 0; S.prevFull = false; S.lowWins = S.highWins = 0;
      if (!document.hidden) poke();
    });
  }
  function watchScene(sc) {
    var p = function () { poke(); };
    // Capture phase sees non-bubbling A-Frame events on every entity.
    ["componentchanged", "componentinitialized", "componentremoved", "child-attached", "child-detached", "object3dset", "object3dremove",
      "model-loaded", "materialtextureloaded", "textfontset", "rendererresize", "camera-set-active", "loaded"].forEach(function (ev) {
      sc.addEventListener(ev, p, true);
    });
    ["componentchanged", "child-attached", "child-detached", "object3dset", "object3dremove", "model-loaded"].forEach(function (ev) {
      sc.addEventListener(ev, function (e) {
        if (ev !== "componentchanged") SH.needScan = true;
        if (!MG.on || !MG.els) return;
        if (MG.anc && MG.anc.has(e.target)) { mergeOff(); MG.blocked = true; return; } // a frozen parent changed
        for (var t = e.target; t && t !== sc; t = t.parentNode) {
          if (MG.els.has(t)) { mergeOff(); MG.blocked = true; return; } // edited while merged: show the real objects
        }
      }, true);
    });
    try {
      new MutationObserver(p).observe(sc, { subtree: true, childList: true, attributes: true });
    } catch (e) { /* ignore */ }
    sc.addEventListener("postfx-stack-changed", function () { poke(); updateFxLevel(); });
    sc.addEventListener("exit-vr", function () { setTimeout(applyRenderer, 0); });
    // The stage box can change without a window resize (panels, timeline,
    // preview pane): re-derive the caps for the new box. applyRenderer only
    // resizes again when the cap actually changes, so this settles at once.
    var rr = 0;
    sc.addEventListener("rendererresize", function () {
      clearTimeout(rr);
      rr = setTimeout(applyRenderer, 0);
    });
  }

  /* ---------------- 3. frame loop: idle throttle + dynamic resolution ---------------- */
  function drawSuppressed(sc, r, t, frame) {
    var orig = r.render;
    r.render = function (scene) {
      if (scene === sc.object3D && r.getRenderTarget() === null) return; // keep last frame on screen
      return orig.apply(this, arguments);
    };
    try { sc.render.call(sc, t, frame); } finally { r.render = orig; }
  }
  function loop(t, frame) {
    var sc = S.scene, r = S.renderer, tn = now();
    var xr = r.xr && r.xr.isPresenting;
    if (S.stageHidden && !xr) {
      // 3D stage column hidden (ias-columns in ias-core.js): keep ticking, so
      // timeline playback / camera paths / the reader sync keep working, but
      // draw nothing (saves the GPU; the canvas is off screen anyway).
      var orig = r.render;
      r.render = function () {};
      try { sc.render.call(sc, t, frame); } finally { r.render = orig; }
      S.prevFull = false;
      return;
    }
    if (!xr) {
      if (S.idleOn) { mergeTick(tn); hookSync(); }
      shadowPre(tn);
    }
    var iv = S.idleOn && !xr && !document.hidden && !isActive(tn) ? idleInterval() : 0;
    if (iv) {
      // Idle: tick everything as usual, but draw only every `iv` ms.
      if (tn - S.lastDraw < iv) drawSuppressed(sc, r, t, frame);
      else { sc.render.call(sc, t, frame); S.lastDraw = tn; }
      S.idle = true; S.prevFull = false;
      if (!xr) shadowPost();
      return;
    }
    if (S.idle) { S.idle = false; S.prevFull = false; }
    var cap = xr || document.hidden ? 0 : followCap(tn);
    if (cap) {
      // Second view at a lower rate (reader preview while the editor plays,
      // editor stage while the reader preview drives it). No resolution sampling.
      if (tn - S.lastDraw < cap) drawSuppressed(sc, r, t, frame);
      else { sc.render.call(sc, t, frame); S.lastDraw = tn; }
      S.prevFull = false;
      shadowPost();
      return;
    }
    sc.render.call(sc, t, frame);
    if (S.prevFull && !xr) sampleFrame(tn - S.lastDraw, tn);
    S.lastDraw = tn; S.prevFull = true;
    if (!xr) shadowPost();
  }

  /* ---------------- 3b. shadow maps: redraw only when casters or lights change ---------------- */
  // The camera path only moves the camera, which never changes a shadow map,
  // yet three.js redraws every shadow map for every scene render (twice per
  // frame with a gbuffer effect). We keep a cheap signature of everything that
  // shapes the shadows (caster world matrices / visibility / bones / morphs /
  // geometry, light matrices and settings) and redraw on change, plus every 2 s
  // as a safety net. Casters with custom vertex shaders keep redrawing.
  var SH = { managed: false, casters: [], lights: [], needScan: true, scanAt: -1e9, sig: NaN, dirty: true, forceAt: 0, always: false };
  var T3 = window.THREE || (window.AFRAME && window.AFRAME.THREE) || null;
  var BASE_OBC = T3 && T3.Material && T3.Material.prototype.onBeforeCompile;
  function shadowManual(sc) {
    try { var d = sc.getAttribute("shadow"); return !!(d && d.autoUpdate === false); } catch (e) { return false; }
  }
  function shadowScan(tn) {
    SH.needScan = false; SH.scanAt = tn; SH.casters.length = 0; SH.lights.length = 0; SH.always = false;
    S.scene.object3D.traverse(function (o) {
      if (o.isLight) { if (o.castShadow && o.shadow) SH.lights.push(o); return; }
      if (!o.castShadow || !(o.isMesh || o.isPoints || o.isLine)) return;
      SH.casters.push(o);
      var m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && !o.customDepthMaterial && (m.isShaderMaterial || (m.onBeforeCompile && m.onBeforeCompile !== BASE_OBC))) SH.always = true;
    });
    capShadowMaps();
  }
  // low / medium: smaller shadow maps (authored size restored on a higher tier)
  function capShadowMaps() {
    var cap = TIERS[S.tier].shadowCap;
    for (var i = 0; i < SH.lights.length; i++) {
      var sh = SH.lights[i].shadow, ud = SH.lights[i].userData, cur = sh.mapSize.x;
      if (ud.iasShadowApplied !== cur) ud.iasShadowAuthored = cur; // first time, or changed by the author
      var a = ud.iasShadowAuthored, tgt = cap ? Math.min(a, cap) : a;
      if (cur !== tgt && cur > 0) {
        sh.mapSize.set(tgt, Math.max(1, Math.round(tgt * sh.mapSize.y / cur)));
        if (sh.map) { sh.map.dispose(); sh.map = null; }
        SH.dirty = true;
      }
      ud.iasShadowApplied = tgt;
    }
  }
  function shownInScene(o, root) {
    for (; o; o = o.parent) { if (!o.visible) return false; if (o === root) return true; }
    return false;
  }
  function addMatrix(s, e, w) {
    for (var k = 0; k < 16; k++) s += e[k] * w * (k + 1);
    return s;
  }
  function shadowSig() {
    var root = S.scene.object3D, s = SH.casters.length * 1.618 + SH.lights.length * 3.14159, i, k, o, w;
    for (i = 0; i < SH.casters.length; i++) {
      o = SH.casters[i]; w = (i % 13) + 1;
      if (!o.castShadow || !shownInScene(o, root)) { s += w * 0.577; continue; }
      s = addMatrix(s, o.matrixWorld.elements, w);
      if (o.geometry) s += o.geometry.id * 0.001 * w;
      if (o.isInstancedMesh) s += (o.instanceMatrix.version * 7 + o.count) * w;
      if (o.isSkinnedMesh && o.skeleton) {
        var b = o.skeleton.bones;
        for (k = 0; k < b.length; k++) s = addMatrix(s, b[k].matrixWorld.elements, k + 2);
      }
      var mi = o.morphTargetInfluences;
      if (mi) for (k = 0; k < mi.length; k++) s += mi[k] * (k + 1) * w;
    }
    for (i = 0; i < SH.lights.length; i++) {
      var l = SH.lights[i], sh = l.shadow, c = sh.camera;
      s = addMatrix(s, l.matrixWorld.elements, i + 3);
      if (l.target) s = addMatrix(s, l.target.matrixWorld.elements, i + 5);
      s += (shownInScene(l, root) ? 1 : 0) + l.intensity * 11 + sh.mapSize.x * 0.01 + sh.bias * 1e4 + sh.normalBias * 1e3 + sh.radius;
      if (c) s += (c.left || 0) + (c.right || 0) * 2 + (c.top || 0) * 3 + (c.bottom || 0) * 4 + c.near * 5 + c.far * 6 + (c.fov || 0) * 7;
    }
    return s;
  }
  function shadowPre(tn) {
    var sm = S.renderer.shadowMap;
    if (!sm.enabled || window.__IAS_SHADOW_ALWAYS || shadowManual(S.scene)) {
      if (SH.managed) { sm.autoUpdate = true; SH.managed = false; }
      return;
    }
    if (SH.needScan || tn - SH.scanAt > 1000) shadowScan(tn);
    if (SH.always || !SH.lights.length) { sm.autoUpdate = true; SH.managed = false; return; }
    SH.managed = true;
    sm.autoUpdate = false;
    if (SH.dirty || tn - SH.forceAt > 2000) { sm.needsUpdate = true; SH.dirty = false; SH.forceAt = tn; }
  }
  // After the frame (matrices are current): a change redraws the shadows next frame.
  function shadowPost() {
    if (!SH.managed) return;
    var sig = shadowSig();
    if (sig !== SH.sig) { SH.sig = sig; SH.dirty = true; }
  }

  /* ---------------- 3c. editor playback: merge static meshes while the timeline plays ---------------- */
  // ias-optimize.js merges / instances static meshes in exported articles. The
  // editor uses it only while the timeline plays or is scrubbed (nobody edits
  // then) and restores the real objects 0.4 s after it stops, or at once when
  // something inside a merged entity changes. Static entity subtrees are frozen
  // (matrixAutoUpdate off) meanwhile, so three.js stops recomputing them.
  var MG = { on: false, want: -1e9, blocked: false, els: null, frozen: [] };
  function timelineScrubbing() {
    var tl = window.IAS && IAS.timeline;
    return !!(tl && tl.scrubbing);
  }
  function mergeTick(tn) {
    var O = window.IAS_OPTIMIZE;
    if (!O || typeof O.run !== "function" || window.__IAS_NO_EDITOR_MERGE) return;
    if (timelinePlaying() || timelineScrubbing()) {
      MG.want = tn;
      if (!MG.on && !MG.blocked) mergeOn(O);
    } else if (tn - MG.want > 400) {
      if (MG.on) mergeOff();
      MG.blocked = false;
    }
  }
  function freeze(o, el) {
    if (o.el && o.el !== el) return; // a child entity: may animate, leave it alone
    if (o.matrixAutoUpdate) { o.updateMatrix(); o.matrixAutoUpdate = false; MG.frozen.push(o); }
    for (var i = 0; i < o.children.length; i++) freeze(o.children[i], el);
  }
  function mergeOn(O) {
    var sc = S.scene, st;
    try { st = O.run(sc); } catch (e) { console.warn("[ias-perf] playback merge skipped", e); }
    if (!st) { MG.blocked = true; return; }
    MG.on = true; MG.els = new Set(); MG.frozen = [];
    var box = sc.object3D.getObjectByName("ias-optimized");
    if (box) box.traverse(function (m) {
      var src = m.userData && m.userData.iasSources;
      if (!src) return;
      for (var i = 0; i < src.length; i++) {
        var o = src[i];
        while (o && !o.el) o = o.parent;
        if (o && o.el) MG.els.add(o.el);
      }
    });
    MG.els.forEach(function (el) { if (el.object3D) freeze(el.object3D, el); });
    // Their (static) parent entities and the scene root too: an auto-updating
    // parent recomputes the world matrix of its whole subtree every render.
    MG.anc = new Set();
    MG.els.forEach(function (el) {
      for (var p = el.parentEl; p && p !== sc && !MG.anc.has(p) && !MG.els.has(p); p = p.parentEl) MG.anc.add(p);
    });
    var hold = function (o) { if (o && o.matrixAutoUpdate) { o.updateMatrix(); o.matrixAutoUpdate = false; MG.frozen.push(o); } };
    MG.anc.forEach(function (el) { hold(el.object3D); });
    hold(sc.object3D);
    SH.needScan = true;
    poke();
  }
  function mergeOff() {
    for (var i = 0; i < MG.frozen.length; i++) MG.frozen[i].matrixAutoUpdate = true;
    MG.frozen = []; MG.els = null; MG.anc = null; MG.on = false;
    try { if (window.IAS_OPTIMIZE) IAS_OPTIMIZE.undo(); } catch (e) { /* ignore */ }
    SH.needScan = true;
    poke();
  }

  /* ---------------- 3d. two live views (editor + reader preview iframe) ---------------- */
  function parentPlaying() {
    if (S.noParent) return false;
    try {
      var w = window.parent;
      if (!w || w === window) { S.noParent = true; return false; }
      var tl = w.IAS && w.IAS.timeline;
      return !!(tl && tl.playing);
    } catch (e) { S.noParent = true; return false; }
  }
  function hookSync() {
    if (S.syncHooked || !window.IAS || !IAS.sync || typeof IAS.sync.on !== "function") return;
    S.syncHooked = true;
    IAS.sync.on(function (st, src) { if (src === "reader") S.readerAt = now(); });
  }
  // ms between draws, or 0 = every frame
  function followCap(tn) {
    var c = TIERS[S.tier];
    if (!S.idleOn) return c.previewFps && parentPlaying() ? 1000 / c.previewFps : 0;
    if (c.followFps && tn - S.readerAt < 700 && tn - (S.inputAt || -1e9) > 700 && !timelinePlaying()) return 1000 / c.followFps;
    return 0;
  }
  function sampleFrame(dt, t) {
    if (dt <= 0 || dt > 250) return; // hitches (loading, shader compile) are not the steady state
    S.ema = S.ema ? S.ema * 0.9 + dt * 0.1 : dt;
    S.fps = Math.round(1000 / S.ema);
    if (S.sample) { if (t >= S.sample.from) S.sample.dts.push(dt); return; }
    S.dts.push(dt);
    if (!S.winStart) S.winStart = t;
    if (t - S.winStart < 1000) return;
    // one evaluation window (~1 s)
    var n = S.dts.length, sum = 0;
    for (var i = 0; i < n; i++) sum += S.dts[i];
    S.dts.length = 0; S.winStart = t;
    if (n < 15 || t - S.lastChange < 2000) return;
    var fps = 1000 / (sum / n), cfg = TIERS[S.tier];
    // During playback the resolution may go down (smooth motion matters more
    // than sharpness) but never up; it recovers after playback.
    var playing = timelinePlaying();
    if (fps < 40) { S.lowWins++; S.highWins = 0; } else if (fps > 57 && !playing) { S.highWins++; S.lowWins = 0; } else { S.lowWins = S.highWins = 0; }
    // Auto mode: still far too slow at the lowest resolution step -> one tier down.
    if (S.mode === "auto" && S.tier !== "low" && S.scale <= cfg.floor + 1e-6 && fps < 24) {
      if (++S.floorWins >= 3) {
        S.floorWins = 0;
        S.detected = ORDER[idx(S.tier) - 1];
        S.why.push("measured " + Math.round(fps) + " fps");
        setTierInternal(S.detected, "slow frames");
        return;
      }
    } else S.floorWins = 0;
    var next = S.scale;
    if (S.lowWins >= (playing ? 1 : 2) && S.scale > cfg.floor) next = Math.max(cfg.floor, S.scale - (fps < 25 ? 0.2 : 0.1));
    else if (S.highWins >= 4 && S.scale < 1) next = Math.min(1, S.scale + 0.1);
    if (next !== S.scale) {
      S.scale = Math.round(next * 100) / 100;
      S.lowWins = S.highWins = 0; S.lastChange = t;
      applyRenderer();
      emit("change", snapshot());
    }
    updateChip();
  }
  // Refine the hardware guess with ~1.5 s of real frames (Auto only, only downgrades).
  function startSample() {
    var t = now();
    S.sample = { from: t + 300, dts: [] };
    setTimeout(function () {
      var s = S.sample; S.sample = null; S.sampled = true;
      if (!s || s.dts.length < 10) { maybeLightToast(); return; }
      var a = s.dts.slice().sort(function (x, y) { return x - y; });
      var med = a[Math.floor(a.length / 2)];
      S.sampleMs = Math.round(med * 10) / 10;
      var d = S.detected;
      if (med > 40 && d !== "low") d = ORDER[idx(d) - 1];
      else if (med > 28 && d === "high") d = "medium";
      if (d !== S.detected) { S.why.push("measured " + Math.round(1000 / med) + " fps"); S.detected = d; }
      if (S.mode === "auto") setTierInternal(S.detected, "frame sample");
      maybeLightToast();
      updateChip();
    }, 1800);
  }

  function onRenderStart(sc) {
    if (S.scene) return;
    S.scene = sc; S.renderer = sc.renderer;
    var m = sc.maxCanvasSize || { width: 1920, height: 1920 };
    S.authoredMax = { width: m.width, height: m.height };
    S.lastChange = now();
    updateFxLevel();
    applyRenderer();
    watchScene(sc);
    S.idleOn = isEditor();
    S.renderer.setAnimationLoop(loop); // A-Frame set sc.render a moment ago; we wrap it
    setTimeout(startSample, 1200); // skip the first-frames shader compile hitch
  }
  function hookScene() {
    var sc = document.querySelector("a-scene");
    if (!sc) return;
    if (sc.renderStarted && sc.renderer) onRenderStart(sc);
    else sc.addEventListener("renderstart", function () { onRenderStart(sc); }, { once: true });
  }

  /* ---------------- 5. UI (editor only) ---------------- */
  function injectCss() {
    if (document.getElementById("ias-perf-css")) return;
    var st = document.createElement("style");
    st.id = "ias-perf-css";
    st.textContent =
      ".ias-perf-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border:1px solid var(--rule,#d8d0c0);border-radius:999px;" +
      "background:var(--surface,#fff);color:var(--ink,#1B1A17);font:500 11.5px/1 var(--font-mono,'JetBrains Mono',monospace);cursor:pointer;white-space:nowrap}" +
      ".ias-perf-chip:hover{border-color:var(--accent-2,#2E8C99)}" +
      ".ias-perf-chip:focus-visible{outline:2px solid var(--accent-2,#2E8C99);outline-offset:2px}" +
      ".ias-perf-chip i{width:7px;height:7px;border-radius:50%;background:var(--accent-2,#2E8C99);flex:none}" +
      ".ias-perf-chip[data-tier=medium] i{background:var(--ochre,#E3B23C)}" +
      ".ias-perf-chip[data-tier=low] i{background:var(--accent,#D6452F)}" +
      ".ias-perf-chip--floating{position:fixed;right:12px;bottom:12px;z-index:9000}" +
      ".iasfx-slow{display:block;font-size:10.5px;color:var(--accent,#D6452F);font-weight:500}" +
      ".iasfx-cost-note{display:block;font-size:11px;color:var(--text-muted,#6b6357);margin:-6px 0 10px}" +
      ".iasfx-cost-note[hidden]{display:none}" +
      ".ias-perf-pop{position:fixed;z-index:9001;background:var(--surface,#fff);border:1px solid var(--rule,#d8d0c0);border-radius:10px;padding:8px;box-shadow:0 8px 24px rgba(0,0,0,.18);display:flex;gap:4px}" +
      ".ias-perf-pop button{padding:6px 10px;border:1px solid var(--rule,#d8d0c0);border-radius:6px;background:transparent;cursor:pointer;font:500 12px/1 inherit}" +
      ".ias-perf-pop button[aria-pressed=true]{background:var(--accent,#D6452F);color:#fff;border-color:var(--accent,#D6452F)}";
    (document.head || document.documentElement).appendChild(st);
  }
  // Plain words in the top bar; fps / resolution details live in the tooltip.
  function chipText() {
    return LABEL[S.tier] + " quality";
  }
  function updateChip() {
    var c = S.chip;
    if (!c) return;
    c.dataset.tier = S.tier;
    c.querySelector("span").textContent = chipText();
    var label = "Performance: " + LABEL[S.mode] + ", " + LABEL[S.tier] + " quality. Open performance settings.";
    if (c.getAttribute("aria-label") !== label) c.setAttribute("aria-label", label);
    c.title = describe();
  }
  function describe() {
    var g = S.gpu || {};
    return "Detected: " + LABEL[S.detected] + (S.why.length ? " (" + S.why.join(", ") + ")" : "") +
      (g.renderer ? "\nGPU: " + g.renderer : "") +
      (S.gpu && !S.gpu.ok ? "\nDetails: WebGL unavailable" : "") +
      "\nApplied: " + LABEL[S.tier] + (S.mode === "auto" ? " (automatic)" : " (manual)") +
      " · resolution " + Math.round(S.scale * fxFactor() * 100) + "%" +
      (S.fps ? " · " + S.fps + " fps" : "");
  }
  function openSettings(anchor) {
    if (typeof window.openPerformanceModal === "function" && document.getElementById("performance-modal")) {
      window.openPerformanceModal();
      return;
    }
    // Fallback popover when the modal is not on the page.
    var old = document.getElementById("ias-perf-pop");
    if (old) { old.remove(); return; }
    var pop = document.createElement("div");
    pop.id = "ias-perf-pop"; pop.className = "ias-perf-pop"; pop.setAttribute("role", "group"); pop.setAttribute("aria-label", "Performance");
    ["auto", "low", "medium", "high"].forEach(function (m) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = LABEL[m]; b.setAttribute("aria-pressed", String(S.mode === m));
      b.addEventListener("click", function () { setTier(m); pop.remove(); });
      pop.appendChild(b);
    });
    var rc = anchor.getBoundingClientRect();
    pop.style.top = Math.round(rc.bottom + 6) + "px";
    pop.style.left = Math.max(8, Math.round(Math.min(rc.left, window.innerWidth - 260))) + "px";
    document.body.appendChild(pop);
    setTimeout(function () {
      document.addEventListener("pointerdown", function off(e) {
        if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener("pointerdown", off, true); }
      }, true);
    }, 0);
  }
  function mountChip() {
    if (S.chip || !isEditor()) return;
    injectCss();
    var b = document.createElement("button");
    b.type = "button"; b.id = "ias-perf-indicator"; b.className = "ias-perf-chip";
    b.setAttribute("aria-live", "off");
    var dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
    var span = document.createElement("span"); span.setAttribute("aria-hidden", "true");
    b.appendChild(dot); b.appendChild(span);
    b.addEventListener("click", function () { openSettings(b); });
    var slot = document.getElementById("ias-topbar-status");
    if (slot) slot.insertBefore(b, slot.firstChild);
    else { b.classList.add("ias-perf-chip--floating"); document.body.appendChild(b); }
    S.chip = b;
    updateChip();
    setInterval(updateChip, 1000);
  }
  function maybeLightToast() {
    if (!isEditor() || S.mode !== "auto" || S.tier !== "low" || lsGet(TOAST_KEY)) return;
    if (!window.IAS || typeof IAS.toast !== "function") return;
    lsSet(TOAST_KEY, "1");
    IAS.toast("Running in light mode for this computer. Change it in Performance.", {
      kind: "info", timeout: 9000,
      action: { label: "Performance", onClick: function () { openSettings(S.chip || document.body); } },
    });
  }

  /* ---------------- public API ---------------- */
  function setTier(t) {
    t = String(t || "auto").toLowerCase();
    if (t !== "auto" && !TIERS[t]) return;
    var aaBefore = !!TIERS[S.tier].forceNoAA;
    S.mode = t;
    lsSet(KEY, t);
    if (t === "auto") setTierInternal(S.detected, "auto");
    else setTierInternal(t, "manual");
    if (aaBefore !== !!TIERS[S.tier].forceNoAA) S.needsReload = true; // antialias/shadows need a reload
    emit("change", snapshot());
    updateChip();
  }
  function on(ev, fn) { if (S.listeners[ev] && typeof fn === "function") S.listeners[ev].push(fn); return function () { off(ev, fn); }; }
  function off(ev, fn) { var a = S.listeners[ev]; if (a) { var i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } }

  var API = {
    TIERS: TIERS,
    get tier() { return S.tier; },
    get mode() { return S.mode; },
    get detectedTier() { return S.detected; },
    get reasons() { return S.why.slice(); },
    get gpu() { return S.gpu ? S.gpu.renderer : ""; },
    get scale() { return S.scale * fxFactor(); },
    get dynamicScale() { return S.scale; },
    get fps() { return S.fps; },
    get idle() { return S.idle; },
    get pixelRatio() { return S.renderer ? S.renderer.getPixelRatio() : targetPR(); },
    get needsReload() { return !!S.needsReload; },
    get playbackMerged() { return MG.on; },
    get shadowManaged() { return SH.managed; },
    splat: splatCfg,
    setTier: setTier,
    on: on,
    off: off,
    poke: poke,
    // Editor: the 3D stage column is hidden / shown again (draw nothing while hidden)
    setStageHidden: function (h) { S.stageHidden = !!h; S.dts.length = 0; S.lowWins = S.highWins = 0; poke(); },
    get stageHidden() { return !!S.stageHidden; },
    describe: describe,
    capPixelRatio: capPixelRatio,
    filterStack: filterStack,
    effectWarning: effectWarning,
    costNote: costNote,
    checkLoad: checkLoad,
    notify: notify,
    openSettings: function () { openSettings(S.chip || document.body); },
  };
  window.IAS_PERF = API;
  window.IAS = window.IAS || {};
  window.IAS.perf = API;

  /* ---------------- boot ---------------- */
  S.gpu = probeGPU();
  var c = classify(S.gpu);
  S.detected = c.tier; S.why = c.why;
  S.integrated = !c.discrete && /intel|amd|radeon|\bati\b|mali|adreno|powervr|videocore/i.test(S.gpu.renderer + " " + S.gpu.vendor);
  S.mode = readMode();
  S.tier = S.mode === "auto" ? S.detected : S.mode;
  applySplatConfig();

  function onDom() {
    preInitScene();
    hookScene();
    watchActivity();
    if (isEditor()) {
      mountChip();
      watchFileInputs();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", onDom, { once: true });
  else onDom();
})();
