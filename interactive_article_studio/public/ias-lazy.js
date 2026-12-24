/* ias-lazy.js — startup timing + on-demand script loader for the studio.
 *
 *   IAS.startup            {dcl, sceneLoaded, renderStart, firstFrame, load, interactive} in ms since
 *                          navigation start (performance.now()), filled as they happen.
 *   IAS.lazy(name)         -> Promise; loads the scripts listed under `name` in the
 *                          manifest below (once; later calls reuse the same promise).
 *   IAS.lazy.loaded(name)  true once that bundle finished loading.
 *   IAS.lazy.manifest      the manifest (name -> {js: [...], css: [...]}).
 *   IAS.lazy.stub(path, name)  defines window.a.b.c as a function that loads `name`
 *                          and then forwards the call to the real function (returns a
 *                          Promise of its result). Stubs are replaced by the real
 *                          function when the bundle defines it.
 *
 * Must load first in <head> (plain script, no dependencies).
 */
(function () {
  "use strict";
  var W = window;
  W.IAS = W.IAS || {};
  var now = function () { return W.performance && performance.now ? Math.round(performance.now()) : Date.now(); };

  /* ---------------- startup timing ---------------- */
  var T = (W.IAS.startup = W.IAS.startup || {});
  function mark(k) { if (T[k] == null) T[k] = now(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { mark("dcl"); }, { once: true });
  else mark("dcl");
  function watchScene() {
    var sc = document.querySelector("a-scene");
    if (!sc) return setTimeout(watchScene, 30);
    var onLoaded = function () {
      mark("sceneLoaded");
      // first frame actually drawn: two RAFs after the renderer starts
      var r = function () { mark("renderStart"); requestAnimationFrame(function () { mark("firstFrame"); }); };
      if (sc.renderStarted) r(); else sc.addEventListener("renderstart", r, { once: true });
    };
    if (sc.hasLoaded) onLoaded(); else sc.addEventListener("loaded", onLoaded, { once: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchScene, { once: true });
  else watchScene();
  // Long main-thread stretches during the first 10 s (diagnostics): IAS.startup.long =
  // [{at, ms, scripts: [[url, ms], ...]}], biggest first (long-animation-frame where available).
  try {
    var LT = (T.long = []);
    var po = new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (e) {
        if (e.startTime > 10000) return;
        LT.push({
          at: Math.round(e.startTime), ms: Math.round(e.duration),
          scripts: (e.scripts || []).filter(function (x) { return x.duration > 20; }).map(function (x) {
            return [String(x.sourceURL || x.invoker || "").replace(location.origin, "").slice(0, 80) + (x.sourceFunctionName ? " " + x.sourceFunctionName : ""), Math.round(x.duration)];
          }),
        });
        LT.sort(function (a, b) { return b.ms - a.ms; });
        if (LT.length > 12) LT.length = 12;
      });
    });
    var types = PerformanceObserver.supportedEntryTypes || [];
    po.observe({ type: types.indexOf("long-animation-frame") >= 0 ? "long-animation-frame" : "longtask" });
    setTimeout(function () { po.disconnect(); }, 10000);
  } catch (e) { /* not supported */ }
  // "interactive": window load fired and the main thread was free for one task.
  W.addEventListener("load", function () {
    mark("load");
    setTimeout(function () { mark("interactive"); }, 0);
  }, { once: true });

  /* ---------------- lazy loader ---------------- */
  // Bundles that are not needed for the first screen. index.html replaces their
  // <script> tags with IAS.lazy.defer(name[, when]); they then load right after the
  // first 3D frame ("frame") or when the browser is idle ("idle"), or at once when
  // something needs them (IAS.lazy(name), a stub call, a click on their button).
  var MANIFEST = {
    // Scene › Capture (WebSplat). Also used for .ply -> .splat conversion.
    websplat: { js: ["ias-websplat.js"], stubs: { "IAS.websplat": ["open"] } },
    // Story › pacing badges
    pacing: { js: ["ias-pacing.js"] },
    // start-screen templates: templates/index.js loads templates/<id>/template.js
    templates: { js: ["templates/index.js?v=2026-12-19m"], ready: function () { return W.IAS.templates && W.IAS.templates.ready; } },
    // Publish dialog (+ IAS.publish.transform used by exports)
    publish: { js: ["ias-publish.js"], stubs: { "IAS.publish": ["open"] } },
    // live collaboration (Invite); loaded at once with ?room= / ?collab=
    collab: { js: ["ias-collab.js"], stubs: { "IAS.collab": ["open", "openComments", "openHistory"] } },
  };
  var promises = {}, done = {}, deferred = [];

  function getPath(path) {
    var o = W;
    var parts = path.split(".");
    for (var i = 0; i < parts.length; i++) { if (!o) return undefined; o = o[parts[i]]; }
    return o;
  }
  function addScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.async = false; // keep manifest order
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("could not load " + src)); };
      (document.body || document.head || document.documentElement).appendChild(s);
    });
  }
  function clearStubs(entry) {
    var st = entry.stubs || {};
    Object.keys(st).forEach(function (path) {
      var o = getPath(path);
      // the real modules bail out when their global exists: remove our placeholder first
      if (o && o.__iasLazyStub) {
        var parts = path.split("."), host = getPath(parts.slice(0, -1).join(".")) || W;
        try { delete host[parts[parts.length - 1]]; } catch (e) { host[parts[parts.length - 1]] = undefined; }
      }
    });
  }
  function lazy(name) {
    if (promises[name]) return promises[name];
    var entry = MANIFEST[name];
    if (!entry) return Promise.reject(new Error("IAS.lazy: unknown bundle " + name));
    var t0 = now();
    clearStubs(entry);
    (entry.css || []).forEach(function (href) {
      var l = document.createElement("link");
      l.rel = "stylesheet"; l.href = href;
      document.head.appendChild(l);
    });
    promises[name] = Promise.all(entry.js.map(addScript))
      .then(function () { return entry.ready ? entry.ready() : null; })
      .then(function () {
        done[name] = now() - t0;
        try { W.dispatchEvent(new CustomEvent("ias:lazy-loaded", { detail: { name: name } })); } catch (e) {}
      }, function (err) {
        console.warn("[IAS.lazy]", err && err.message ? err.message : err);
        delete promises[name];
        throw err;
      });
    return promises[name];
  }
  // A placeholder object whose methods load the bundle, then call the real method.
  function stub(path, name, methods) {
    if (getPath(path)) return;
    var parts = path.split("."), host = getPath(parts.slice(0, -1).join(".")) || W;
    var o = { __iasLazyStub: true };
    methods.forEach(function (m) {
      o[m] = function () {
        var args = arguments;
        return lazy(name).then(function () {
          var real = getPath(path);
          if (!real || real.__iasLazyStub || typeof real[m] !== "function") throw new Error(path + "." + m + " is not available");
          return real[m].apply(real, args);
        });
      };
    });
    host[parts[parts.length - 1]] = o;
  }
  // Called from index.html where the <script> tag used to be.
  function defer(name, when) {
    var entry = MANIFEST[name];
    if (!entry) return;
    Object.keys(entry.stubs || {}).forEach(function (p) { stub(p, name, entry.stubs[p]); });
    if (name === "templates") templatesShim();
    if (name === "collab" && /[?&](room|collab)=/.test(W.location.search)) when = "now";
    if (when === "now") return void lazy(name).catch(function () {});
    deferred.push({ name: name, when: when || "idle" });
  }
  // IAS.templates.ready / apply keep working before templates/index.js is loaded.
  function templatesShim() {
    var T = W.IAS.templates;
    if (!T || T.__iasLazy) return;
    T.__iasLazy = true;
    if (!T.ready) {
      // settles when the templates arrive (without starting the download itself)
      T.ready = new Promise(function (resolve) {
        W.addEventListener("ias:lazy-loaded", function on(e) {
          if (!e.detail || e.detail.name !== "templates") return;
          W.removeEventListener("ias:lazy-loaded", on);
          resolve(W.IAS.templates.list());
        });
      });
    }
    var apply = T.apply;
    if (typeof apply === "function") {
      T.apply = function (id) {
        var self = this, args = arguments;
        if (done.templates != null || (T.get && T.get(id))) return apply.apply(self, args);
        return lazy("templates").then(function () { return apply.apply(self, args); });
      };
    }
  }
  function runDeferred(when) {
    deferred.filter(function (d) { return d.when === when; }).forEach(function (d) {
      lazy(d.name).catch(function () {});
    });
  }
  function afterFirstFrame(fn) {
    var tries = 0;
    (function wait() {
      // (a background tab never draws: then go 1 s after the scene loaded, at most 5 s)
      if (T.firstFrame != null || (T.sceneLoaded != null && now() - T.sceneLoaded > 1000) || ++tries > 100) return fn();
      setTimeout(wait, 50);
    })();
  }
  afterFirstFrame(function () {
    runDeferred("frame");
    var idle = W.requestIdleCallback || function (f) { return setTimeout(f, 200); };
    idle(function () { runDeferred("idle"); }, { timeout: 1500 });
  });
  // A click on a launcher of a bundle that is not loaded yet: load it, then act.
  var CLICK = [
    { sel: '[data-panel="capture-panel"], [data-sub="capture-panel"]', name: "websplat", replay: true },
    { sel: '.ias-seg-action[data-panel="ias-publish"]', name: "publish", then: function () { return W.IAS.publish && W.IAS.publish.open && W.IAS.publish.open(); } },
  ];
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    for (var i = 0; i < CLICK.length; i++) {
      var c = CLICK[i], el = t.closest(c.sel);
      if (!el || done[c.name] != null) continue;
      if (!MANIFEST[c.name] || !deferred.some(function (d) { return d.name === c.name; })) continue;
      e.preventDefault();
      e.stopImmediatePropagation();
      lazy(c.name).then(function () {
        if (c.then) c.then();
        else if (c.replay) el.click();
      }, function () {});
      return;
    }
  }, true);

  lazy.manifest = MANIFEST;
  lazy.defer = defer;
  lazy.stub = function (path, name) { stub(path, name, Array.prototype.slice.call(arguments, 2)); };
  lazy.loaded = function (name) { return done[name] != null; };
  lazy.timings = done;
  W.IAS.lazy = lazy;
})();
