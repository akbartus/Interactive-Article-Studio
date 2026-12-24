/* ias-scene-core.js — scene extras (labels, billboards, capsule) + draw-call optimizer; both also inlined into exports via .source()
 * One file instead of 2 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   ias-scene-extras.js, ias-optimize.js
 */

/* ===== was ias-scene-extras.js ===== */
try {
/* IAS scene extras: small A-Frame pieces used by the editor AND by exported
 * articles (plain JS, no build step).
 *
 *   ias-billboard="mode: yaw|full"   turns an entity (e.g. a label) to face the
 *       active camera every frame. "yaw" (default) only turns around the
 *       vertical axis, "full" also tilts (screen-parallel). Works inside
 *       rotated/scaled parents (groups).
 *   geometry="primitive: capsule; radius: 0.3; length: 1"   THREE.CapsuleGeometry
 *       (length = straight middle part; total height = length + 2 * radius).
 *   ias-model-look="tint: #hex; opacity: 0..1"   multiplies a glTF model's colours by
 *       tint and/or fades it (templates/api.js addModel {tint, opacity}).
 *   ias-env="src: x.hdr; intensity: 1; top; bottom; background"   image-based lighting
 *       (scene.environment) from a Radiance .hdr, or a sky/ground gradient without src
 *       (templates/api.js setLighting).
 *
 * The exported page gets this exact code inline: the export builder calls
 * window.IAS_SCENE_EXTRAS.source() (Function.prototype.toString of the
 * function below), so it must stay self-contained.
 */
(function () {
  "use strict";

  function iasSceneExtras() {
    "use strict";
    var A = window.AFRAME;
    if (!A || !A.THREE) return;
    var T = A.THREE;

    if (!A.components["ias-billboard"]) {
      A.registerComponent("ias-billboard", {
        schema: { mode: { type: "string", default: "yaw" } },
        init: function () {
          this._cam = new T.Vector3();
          this._me = new T.Vector3();
          this._pq = new T.Quaternion();
          this._q = new T.Quaternion();
          this._up = new T.Vector3(0, 1, 0);
        },
        tick: function () {
          var sc = this.el.sceneEl;
          var cam = sc && sc.camera;
          var o = this.el.object3D;
          if (!cam || !o) return;
          cam.updateMatrixWorld();
          if (o.parent) o.parent.updateMatrixWorld();
          if (this.data.mode === "full") {
            cam.getWorldQuaternion(this._q);
          } else {
            cam.getWorldPosition(this._cam);
            o.getWorldPosition(this._me);
            var dx = this._cam.x - this._me.x;
            var dz = this._cam.z - this._me.z;
            if (dx * dx + dz * dz < 1e-10) return;
            this._q.setFromAxisAngle(this._up, Math.atan2(dx, dz));
          }
          // world -> local (undo the parent's rotation)
          if (o.parent) {
            o.parent.getWorldQuaternion(this._pq);
            this._q.premultiply(this._pq.invert());
          }
          o.quaternion.copy(this._q);
        },
      });
    }

    // ias-model-look="tint: #c0d0ff; opacity: 0.5" — recolours (multiplies) and/or fades a
    // glTF model once it has loaded. Materials are cloned per mesh, originals kept, so
    // changing or removing the component restores the model's own look.
    if (!A.components["ias-model-look"]) {
      A.registerComponent("ias-model-look", {
        schema: { tint: { type: "string", default: "" }, opacity: { default: 1, min: 0, max: 1 } },
        init: function () {
          this.apply = this.apply.bind(this);
          this.el.addEventListener("model-loaded", this.apply);
        },
        update: function () { this.apply(); },
        remove: function () {
          this.el.removeEventListener("model-loaded", this.apply);
          this.apply(true);
        },
        apply: function (reset) {
          reset = reset === true; // also the "model-loaded" handler (event argument)
          var mesh = this.el.getObject3D("mesh");
          if (!mesh) return;
          var d = this.data;
          var tint = !reset && d.tint ? new T.Color(d.tint) : null;
          var op = reset ? 1 : d.opacity;
          mesh.traverse(function (o) {
            if (!o.isMesh || !o.material) return;
            var arr = Array.isArray(o.material) ? o.material : [o.material];
            var out = arr.map(function (m) {
              if (!m.userData || !m.userData.iasLook) {
                m = m.clone();
                m.userData.iasLook = { color: m.color ? m.color.getHex() : null, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
              }
              var o0 = m.userData.iasLook;
              if (m.color && o0.color != null) {
                m.color.setHex(o0.color);
                if (tint) m.color.multiply(tint);
              }
              if (op < 1) {
                m.transparent = true;
                m.opacity = o0.opacity * op;
                m.depthWrite = op > 0.6;
              } else {
                m.transparent = o0.transparent;
                m.opacity = o0.opacity;
                m.depthWrite = o0.depthWrite;
              }
              m.needsUpdate = true;
              return m;
            });
            o.material = Array.isArray(o.material) ? out : out[0];
          });
        },
      });
    }

    // ias-pivot="x: 0.1; y: 1.5; z: -0.3; src: …" — the placed object's inner wrapper: shifts the
    // content by (x, y, z) inside the entity, so the entity's own origin (where the move / rotate /
    // scale handles sit and what it turns around) is the content's bottom centre. glTF entity: the
    // loaded model is shifted; splat container: its child gaussian-splatting entity. The editor
    // measures the offset when an object is placed; entities without it draw exactly as before.
    // src: the splat file the offset was measured for (the editor measures again after a replace).
    if (!A.components["ias-pivot"]) {
      A.registerComponent("ias-pivot", {
        schema: { x: { default: 0 }, y: { default: 0 }, z: { default: 0 }, src: { type: "string", default: "" } },
        init: function () {
          this.apply = this.apply.bind(this);
          this.el.addEventListener("model-loaded", this.apply);
          this.el.addEventListener("child-attached", this.apply);
        },
        update: function () { this.apply(); },
        remove: function () {
          this.el.removeEventListener("model-loaded", this.apply);
          this.el.removeEventListener("child-attached", this.apply);
          this.apply(true);
        },
        apply: function (reset) {
          reset = reset === true; // also the event handlers (event argument)
          var d = this.data;
          var x = reset ? 0 : +d.x || 0, y = reset ? 0 : +d.y || 0, z = reset ? 0 : +d.z || 0;
          var el = this.el;
          if (el.hasAttribute("gltf-model")) {
            var mesh = el.getObject3D("mesh");
            if (!mesh) return;
            var ud = mesh.userData;
            if (!ud.iasPivotBase) ud.iasPivotBase = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
            mesh.position.set(ud.iasPivotBase.x + x, ud.iasPivotBase.y + y, ud.iasPivotBase.z + z);
            return;
          }
          for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
            if (c.hasAttribute && c.hasAttribute("gaussian-splatting")) {
              var p = c.getAttribute("position");
              if (!p || p.x !== x || p.y !== y || p.z !== z) c.setAttribute("position", { x: x, y: y, z: z });
            }
          }
        },
      });
    }

    // ias-env="src: <an .hdr under assets/library/hdri>; intensity: 0.8" — image-based lighting
    // (no literal path in this comment: the exporter scans inlined code for file refs)
    // (scene.environment) from a small Radiance .hdr, parsed here (no RGBELoader needed).
    // Without src: a soft sky/ground gradient (top/bottom colours). background: also show it.
    if (!A.components["ias-env"]) {
      var parseHDR = function (buf) {
        var b = new Uint8Array(buf), p = 0;
        function line() {
          var s = "";
          while (p < b.length && b[p] !== 10) s += String.fromCharCode(b[p++]);
          p++;
          return s;
        }
        if (!/^#\?(RADIANCE|RGBE)/.test(line())) throw new Error("not a Radiance HDR");
        var l;
        while ((l = line()) !== "" && p < b.length) {}
        var m = /^-Y (\d+) \+X (\d+)$/.exec(line().trim());
        if (!m) throw new Error("unsupported HDR orientation");
        var h = +m[1], w = +m[2], data = new Uint8Array(w * h * 4), sc = new Uint8Array(w * 4);
        for (var y = 0; y < h; y++) {
          if (w < 8 || w > 0x7fff || b[p] !== 2 || b[p + 1] !== 2 || b[p + 2] & 0x80) {
            data.set(b.subarray(p, p + w * 4), y * w * 4); // flat scanline
            p += w * 4;
            continue;
          }
          p += 4;
          for (var c = 0; c < 4; c++) {
            var x = 0;
            while (x < w) {
              var n = b[p++];
              if (n > 128) {
                n -= 128;
                var v = b[p++];
                while (n--) sc[c * w + x++] = v;
              } else {
                while (n--) sc[c * w + x++] = b[p++];
              }
            }
          }
          for (var i = 0; i < w; i++) {
            var o = (y * w + i) * 4;
            data[o] = sc[i]; data[o + 1] = sc[w + i]; data[o + 2] = sc[2 * w + i]; data[o + 3] = sc[3 * w + i];
          }
        }
        var half = new Uint16Array(w * h * 4), toHalf = T.DataUtils.toHalfFloat;
        for (var k = 0; k < w * h; k++) {
          var e = data[k * 4 + 3], f = e ? Math.pow(2, e - 136) : 0;
          half[k * 4] = toHalf(data[k * 4] * f);
          half[k * 4 + 1] = toHalf(data[k * 4 + 1] * f);
          half[k * 4 + 2] = toHalf(data[k * 4 + 2] * f);
          half[k * 4 + 3] = toHalf(1);
        }
        var tex = new T.DataTexture(half, w, h, T.RGBAFormat, T.HalfFloatType);
        tex.colorSpace = T.LinearSRGBColorSpace;
        tex.minFilter = tex.magFilter = T.LinearFilter;
        tex.generateMipmaps = false;
        tex.flipY = true;
        tex.mapping = T.EquirectangularReflectionMapping;
        tex.needsUpdate = true;
        return tex;
      };
      A.registerComponent("ias-env", {
        schema: {
          src: { type: "string", default: "" },
          intensity: { default: 1, min: 0 },
          top: { type: "color", default: "#dfe8f5" },
          bottom: { type: "color", default: "#6f6a60" },
          background: { default: false },
          // exposure > 0: renderer.toneMappingExposure for this scene (ACES Filmic tone mapping);
          // 0 = leave it. map: false = exposure only, no environment light (e.g. the "space" preset).
          exposure: { default: 0, min: 0 },
          map: { default: true },
        },
        update: function () {
          var self = this, sc = this.el.sceneEl, d = this.data, tok = (this._tok = (this._tok || 0) + 1);
          var setExp = function () {
            if (!sc.renderer) return;
            var was = sc.renderer.toneMappingExposure;
            if (d.exposure > 0) { sc.renderer.toneMappingExposure = d.exposure; self._exp = true; }
            else if (self._exp) { sc.renderer.toneMappingExposure = 1; self._exp = false; }
            if (was !== sc.renderer.toneMappingExposure) sc.emit("ias-exposure", {}, false);
          };
          if (sc.renderer) setExp(); else sc.addEventListener("renderstart", setExp, { once: true });
          if (!d.map) { this.clear(); return; }
          function go() {
            if (tok !== self._tok) return;
            var r = sc.renderer;
            if (!r) return;
            var pm = new T.PMREMGenerator(r);
            var done = function (rt, bg) {
              pm.dispose();
              if (tok !== self._tok) { rt.dispose(); return; }
              self.clear();
              self._rt = rt;
              self._bg = bg || null;
              sc.object3D.environment = rt.texture;
              if ("environmentIntensity" in sc.object3D) sc.object3D.environmentIntensity = d.intensity;
              if (d.background && bg) sc.object3D.background = bg;
              self.el.emit("ias-env-loaded", {}, false);
            };
            if (d.src) {
              fetch(d.src).then(function (res) {
                if (!res.ok) throw new Error(res.status + " " + d.src);
                return res.arrayBuffer();
              }).then(function (buf) {
                var t = parseHDR(buf);
                done(pm.fromEquirectangular(t), d.background ? t : (t.dispose(), null));
              }).catch(function (err) {
                pm.dispose();
                console.warn("[ias-env] " + err.message);
              });
            } else {
              var gs = new T.Scene();
              var geo = new T.SphereGeometry(10, 32, 16);
              var cols = [], top = new T.Color(d.top), bot = new T.Color(d.bottom), pos = geo.attributes.position, tmp = new T.Color();
              for (var i = 0; i < pos.count; i++) {
                var k = Math.min(1, Math.max(0, pos.getY(i) / 10 * 0.5 + 0.5));
                tmp.copy(bot).lerp(top, Math.pow(k, 0.8));
                cols.push(tmp.r, tmp.g, tmp.b);
              }
              geo.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
              gs.add(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
              done(pm.fromScene(gs, 0.04));
              geo.dispose();
            }
          }
          if (sc.renderer) go();
          else sc.addEventListener("renderstart", go, { once: true });
        },
        clear: function () {
          var o = this.el.sceneEl && this.el.sceneEl.object3D;
          if (this._rt) {
            if (o && o.environment === this._rt.texture) o.environment = null;
            this._rt.dispose();
            this._rt = null;
          }
          if (this._bg) {
            if (o && o.background === this._bg) o.background = null;
            this._bg.dispose();
            this._bg = null;
          }
        },
        remove: function () {
          this._tok = (this._tok || 0) + 1;
          this.clear();
          if (this._exp && this.el.sceneEl && this.el.sceneEl.renderer) { this.el.sceneEl.renderer.toneMappingExposure = 1; this.el.sceneEl.emit("ias-exposure", {}, false); }
          this._exp = false;
        },
      });
    }

    // Label panels (the .annotation-background plane behind a 3D label's text):
    //  - unlit ("flat" shader) so dark lighting presets (e.g. "space") do not turn
    //    them black; the panel shows exactly its chosen colour.
    //  - polygonOffset pushes the panel back in the depth buffer by a few depth
    //    steps, so the text 1 cm in front never z-fights with it, even far away
    //    where 1 cm is below the depth precision (24-bit depth, near 0.05).
    if (!A.systems["ias-label-panels"]) {
      // Tone mapping (ACES Filmic) would turn a paper-white panel grey and a dark panel black:
      // feed the panel the colour that comes OUT of the tone mapper as the chosen colour
      // (same curve in the renderer and in the effect stack's output pass).
      var acesOut = function (c, k) {
        var r = c[0] * k, g = c[1] * k, b = c[2] * k;
        var x = 0.59719 * r + 0.35458 * g + 0.04823 * b, y = 0.076 * r + 0.90834 * g + 0.01566 * b, z = 0.0284 * r + 0.13383 * g + 0.83777 * b;
        var f = function (v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081); };
        x = f(x); y = f(y); z = f(z);
        return [1.60475 * x - 0.53108 * y - 0.07367 * z, -0.10208 * x + 1.10813 * y - 0.00605 * z, -0.00327 * x - 0.07276 * y + 1.07602 * z];
      };
      var untone = function (color, renderer) {
        var tm = renderer && renderer.toneMapping;
        if (tm !== T.ACESFilmicToneMapping) return color.clone();
        var k = (renderer.toneMappingExposure || 1) / 0.6;
        var want = [color.r, color.g, color.b].map(function (v) { return Math.min(0.95, Math.max(0, v)); });
        var x = want.slice();
        for (var it = 0; it < 40; it++) {
          var o = acesOut(x, k);
          for (var i = 0; i < 3; i++) x[i] = Math.max(0, x[i] * (want[i] > 1e-4 ? Math.min(4, Math.max(0.25, want[i] / Math.max(1e-5, o[i]))) : 0.5));
        }
        return new T.Color(x[0], x[1], x[2]);
      };
      var fixPanel = function (el) {
        if (!el || !el.classList || !el.classList.contains("annotation-background")) return;
        var mesh = el.getObject3D && el.getObject3D("mesh");
        if (!mesh || !mesh.material) return;
        var mc = el.components && el.components.material;
        if (!el.hasLoaded || !mc) return; // "loaded" calls again
        var md = el.getAttribute("material");
        if (md && md.shader !== "flat") el.setAttribute("material", "shader", "flat");
        // a shader switch during the entity's first init could leave the mesh on the old material
        if (mc.material && mesh.material !== mc.material) mesh.material = mc.material;
        var mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        var want = md && md.color ? new T.Color(md.color) : null; // sRGB hex -> working (linear)
        var rnd = el.sceneEl && el.sceneEl.renderer;
        if (want && rnd) mats.forEach(function (m) { if (m && m.color) { m.color.copy(untone(want, rnd)); m.toneMapped = true; } });
        mats.forEach(function (m) {
          if (!m || (m.polygonOffset && m.polygonOffsetUnits === 4)) return;
          m.polygonOffset = true;
          m.polygonOffsetFactor = 1;
          m.polygonOffsetUnits = 4;
          m.needsUpdate = true;
        });
      };
      var watchPanel = function (el) {
        if (!el || el.__iasPanel) return;
        el.__iasPanel = true;
        var again = function () { fixPanel(el); };
        el.addEventListener("object3dset", again);
        el.addEventListener("componentchanged", function (e) { if (e.detail && e.detail.name === "material") again(); });
        el.addEventListener("loaded", again);
        again();
      };
      A.registerSystem("ias-label-panels", {
        init: function () {
          var sc = this.sceneEl;
          var scan = function (root) {
            if (!root || root.nodeType !== 1) return;
            if (root.classList.contains("annotation-background")) watchPanel(root);
            var list = root.querySelectorAll ? root.querySelectorAll(".annotation-background") : [];
            for (var i = 0; i < list.length; i++) watchPanel(list[i]);
          };
          scan(sc);
          // exposure changes (ias-env) and a late renderer: recompute every panel's colour
          var again = function () { var l = sc.querySelectorAll(".annotation-background"); for (var i = 0; i < l.length; i++) fixPanel(l[i]); };
          sc.addEventListener("ias-exposure", again);
          sc.addEventListener("renderstart", again);
          if (window.MutationObserver) {
            this._mo = new MutationObserver(function (recs) {
              recs.forEach(function (r) { for (var i = 0; i < r.addedNodes.length; i++) scan(r.addedNodes[i]); });
            });
            this._mo.observe(sc, { childList: true, subtree: true });
          }
        },
      });
    }

    if (!A.geometries || !A.geometries.capsule) {
      A.registerGeometry("capsule", {
        schema: {
          radius: { default: 0.5, min: 0 },
          length: { default: 1, min: 0 },
          capSegments: { default: 8, min: 1, type: "int" },
          segmentsRadial: { default: 18, min: 3, type: "int" },
        },
        init: function (d) {
          if (T.CapsuleGeometry) {
            this.geometry = new T.CapsuleGeometry(d.radius, d.length, d.capSegments, d.segmentsRadial);
          } else {
            this.geometry = new T.CylinderGeometry(d.radius, d.radius, d.length + 2 * d.radius, d.segmentsRadial);
          }
        },
      });
    }
  }

  iasSceneExtras();
  window.IAS_SCENE_EXTRAS = {
    run: iasSceneExtras,
    /** Inline script source for exported pages. */
    source: function () {
      return "(" + iasSceneExtras.toString() + ")();";
    },
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-optimize.js ===== */
try {
/* ias-optimize.js — draw-call reduction for exported articles (plain JS).
 *
 * The reader's scene never changes after it loads (only the camera moves), so
 * once everything is loaded we can:
 *   1. MERGE static meshes that share a material (data-ias-primitive shapes and
 *      glTF models) into a few world-space BufferGeometry meshes (one draw each),
 *   2. INSTANCE repeated glTF models (same src -> shared geometry) as one
 *      THREE.InstancedMesh per sub-mesh/material.
 * Originals stay in the DOM; only their meshes are hidden (mesh.visible = false).
 *
 * Left alone (drawn exactly as before): transparent materials (need per-object
 * sorting; only flat horizontal pieces in one plane with disjoint footprints, such
 * as contact shadows, are merged), anything with or under a component other than geometry / material /
 * position / rotation / scale / visible / shadow (+ gltf-model, ias-model-look, ias-pivot on
 * models) — so animations, ias-billboard labels, troika text, gaussian splats,
 * click targets, look-at… are never touched — invisible objects, skinned/morph/
 * animated models, multi-material meshes, ShaderMaterials.
 *
 * Editor: never runs (the scene must stay editable). The studio's reader preview
 * uses the export builder, so it runs there unless the author switched
 * "Optimize reader preview" off (Performance settings; localStorage
 * "ias.optimize.preview" = "0"). Readers can disable it with ?noopt in the URL.
 *
 *   window.IAS_OPTIMIZE.run(sceneEl?)   -> stats   (merge now; idempotent)
 *   window.IAS_OPTIMIZE.undo()          restore the original meshes
 *   window.IAS_OPTIMIZE.drawCalls(sc?)  -> Promise<{calls, triangles}> of one frame
 *   window.IAS_OPTIMIZE.stats           last run's stats
 *   window.IAS_OPTIMIZE.source()        inline script source for exported pages
 *                                       (the function below; keep it self-contained)
 */
(function () {
  "use strict";

  function iasOptimize() {
    "use strict";
    var W = window;
    if (W.IAS_OPTIMIZE && W.IAS_OPTIMIZE.run) return;
    var A = W.AFRAME;
    if (!A || !A.THREE) return;
    var T = A.THREE;

    var ALLOWED_PRIM = { geometry: 1, material: 1, position: 1, rotation: 1, scale: 1, visible: 1, shadow: 1 };
    var ALLOWED_MODEL = { "gltf-model": 1, "ias-model-look": 1, "ias-pivot": 1, position: 1, rotation: 1, scale: 1, visible: 1, shadow: 1 };
    var ALLOWED_PARENT = { position: 1, rotation: 1, scale: 1, visible: 1 };
    var ATTRS = ["position", "normal", "uv", "uv1", "uv2", "color", "tangent"];

    var state = { container: null, hidden: [], stats: null };

    function isEditor() { return !!document.getElementById("ias-topbar"); }
    function disabled() {
      try {
        if (W.__IAS_NO_OPTIMIZE) return true;
        if (/[?&]noopt\b/.test(W.location.search)) return true;
        if (W.__IAS_PREVIEW && W.localStorage && W.localStorage.getItem("ias.optimize.preview") === "0") return true;
      } catch (e) { /* storage blocked */ }
      return false;
    }

    function onlyAllowed(el, allowed) {
      var c = el.components || {};
      for (var k in c) {
        if (!Object.prototype.hasOwnProperty.call(c, k)) continue;
        if (!allowed[k.split("__")[0]] || k.indexOf("__") > 0) return false;
      }
      // attributes that are A-Frame components but not initialised yet
      var names = el.getAttributeNames ? el.getAttributeNames() : [];
      for (var i = 0; i < names.length; i++) {
        var n = names[i];
        if (A.components[n.split("__")[0]] && !allowed[n.split("__")[0]]) return false;
      }
      return true;
    }
    function staticChain(el, sc) {
      for (var p = el.parentElement; p && p !== sc; p = p.parentElement) {
        if (!p.isEntity) return false;
        if (!onlyAllowed(p, ALLOWED_PARENT)) return false;
      }
      return true;
    }
    function shownInScene(o, sceneObj) {
      for (var p = o; p; p = p.parent) {
        if (!p.visible) return false;
        if (p === sceneObj) return true;
      }
      return false;
    }

    function texId(t) { return t ? t.uuid : ""; }
    function colorHex(c) { return c && c.getHexString ? c.getHexString() : ""; }
    // anyColor: leave the base colour out of the key (merged with per-vertex colours)
    function matKey(m, anyColor) {
      return [
        m.type, anyColor ? "*" : colorHex(m.color), colorHex(m.emissive), m.emissiveIntensity, m.opacity, m.transparent,
        m.metalness, m.roughness, m.side, m.wireframe, m.flatShading, m.vertexColors, m.alphaTest,
        m.depthWrite, m.depthTest, m.fog, m.toneMapped, m.blending, m.colorWrite, m.polygonOffset,
        m.envMapIntensity, colorHex(m.specularColor), m.clearcoat, m.transmission, m.sheen,
        texId(m.map), texId(m.normalMap), texId(m.roughnessMap), texId(m.metalnessMap), texId(m.emissiveMap),
        texId(m.aoMap), m.aoMapIntensity, texId(m.alphaMap), texId(m.bumpMap), texId(m.lightMap), texId(m.envMap),
        texId(m.specularMap), m.normalScale ? m.normalScale.x + "," + m.normalScale.y : "",
      ].join("|");
    }
    function matOk(m) {
      if (!m || Array.isArray(m)) return false;
      if (m.isShaderMaterial || m.isRawShaderMaterial) return false;
      if (m.displacementMap) return false;
      if (m.clippingPlanes && m.clippingPlanes.length) return false;
      if (m.onBeforeCompile && T.Material && m.onBeforeCompile !== T.Material.prototype.onBeforeCompile) return false;
      return true;
    }
    function attrSig(g) {
      var s = [];
      for (var i = 0; i < ATTRS.length; i++) {
        var a = g.attributes[ATTRS[i]];
        if (a) s.push(ATTRS[i] + a.itemSize);
      }
      return s.join(",");
    }
    function geomOk(g) {
      if (!g || !g.isBufferGeometry || !g.attributes.position) return false;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
      if (g.drawRange && (g.drawRange.start !== 0 || g.drawRange.count !== Infinity)) return false;
      for (var k in g.attributes) if (ATTRS.indexOf(k) < 0) return false; // unknown attribute: keep as is
      return true;
    }
    function meshOk(o) {
      return o && o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !o.isLine && !o.isPoints &&
        !o.morphTargetInfluences && matOk(o.material) && geomOk(o.geometry);
    }

    /* ---- geometry merge (world-space, index-aware; BufferGeometryUtils is not bundled) ---- */
    // colorize: add a "color" attribute holding each item's material colour (linear,
    // exactly what the shader multiplies by), for a white vertexColors material.
    function mergeItems(items, colorize) {
      var g0 = items[0].mesh.geometry;
      var names = ATTRS.filter(function (n) { return !!g0.attributes[n]; });
      var vcol = colorize ? new Float32Array(items.reduce(function (s, it) { return s + it.mesh.geometry.attributes.position.count; }, 0) * 3) : null;
      var vtx = 0, idx = 0;
      items.forEach(function (it) {
        var g = it.mesh.geometry;
        vtx += g.attributes.position.count;
        idx += g.index ? g.index.count : g.attributes.position.count;
      });
      var out = {};
      names.forEach(function (n) { out[n] = new Float32Array(vtx * g0.attributes[n].itemSize); });
      var index = vtx > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
      var v = new T.Vector3(), nm = new T.Matrix3(), vo = 0, io = 0;
      items.forEach(function (it) {
        var g = it.mesh.geometry, m = it.matrix, cnt = g.attributes.position.count;
        var flip = m.determinant() < 0;
        nm.getNormalMatrix(m);
        names.forEach(function (n) {
          var a = g.attributes[n], s = a.itemSize, dst = out[n], i, base;
          for (i = 0; i < cnt; i++) {
            base = (vo + i) * s;
            if (n === "position") {
              v.set(a.getX(i), a.getY(i), a.getZ(i)).applyMatrix4(m);
              dst[base] = v.x; dst[base + 1] = v.y; dst[base + 2] = v.z;
            } else if (n === "normal") {
              v.set(a.getX(i), a.getY(i), a.getZ(i)).applyMatrix3(nm).normalize();
              dst[base] = v.x; dst[base + 1] = v.y; dst[base + 2] = v.z;
            } else if (n === "tangent") {
              v.set(a.getX(i), a.getY(i), a.getZ(i)).transformDirection(m);
              dst[base] = v.x; dst[base + 1] = v.y; dst[base + 2] = v.z;
              dst[base + 3] = flip ? -a.getW(i) : a.getW(i);
            } else {
              dst[base] = a.getX(i);
              if (s > 1) dst[base + 1] = a.getY(i);
              if (s > 2) dst[base + 2] = a.getZ(i);
              if (s > 3) dst[base + 3] = a.getW(i);
            }
          }
        });
        if (vcol) {
          var col = it.mesh.material.color;
          for (var q = 0; q < cnt; q++) { vcol[(vo + q) * 3] = col.r; vcol[(vo + q) * 3 + 1] = col.g; vcol[(vo + q) * 3 + 2] = col.b; }
        }
        var n2 = g.index ? g.index.count : cnt, j, t0;
        for (j = 0; j < n2; j++) index[io + j] = vo + (g.index ? g.index.getX(j) : j);
        if (flip) for (j = 0; j + 2 < n2; j += 3) { t0 = index[io + j + 1]; index[io + j + 1] = index[io + j + 2]; index[io + j + 2] = t0; }
        vo += cnt; io += n2;
      });
      var geo = new T.BufferGeometry();
      names.forEach(function (n) { geo.setAttribute(n, new T.BufferAttribute(out[n], g0.attributes[n].itemSize)); });
      if (vcol) geo.setAttribute("color", new T.BufferAttribute(vcol, 3));
      geo.setIndex(new T.BufferAttribute(index, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    }

    function relMatrix(o, inv) { return new T.Matrix4().multiplyMatrices(inv, o.matrixWorld); }

    function collect(sc) {
      var sceneObj = sc.object3D;
      sceneObj.updateMatrixWorld(true);
      var inv = new T.Matrix4().copy(sceneObj.matrixWorld).invert();
      var merge = [];    // {mesh, matrix, key}
      var models = {};   // src|look -> [{el, meshes}]
      var skipped = 0;

      var prims = sc.querySelectorAll("[data-ias-primitive]");
      for (var i = 0; i < prims.length; i++) {
        var el = prims[i];
        if (el.getAttribute("data-ias-primitive") === "group") continue;
        var mesh = el.getObject3D && el.getObject3D("mesh");
        if (!mesh) continue;
        if (!onlyAllowed(el, ALLOWED_PRIM) || !staticChain(el, sc) || !meshOk(mesh) || !shownInScene(mesh, sceneObj)) { skipped++; continue; }
        merge.push({ mesh: mesh, matrix: relMatrix(mesh, inv) });
      }

      var mods = sc.querySelectorAll("[gltf-model]");
      for (i = 0; i < mods.length; i++) {
        el = mods[i];
        var root = el.getObject3D && el.getObject3D("mesh");
        if (!root) continue;
        if (!onlyAllowed(el, ALLOWED_MODEL) || !staticChain(el, sc) || !shownInScene(root, sceneObj) ||
            (root.animations && root.animations.length)) { skipped++; continue; }
        var meshes = [], bad = false;
        root.traverse(function (o) {
          if (o.isSkinnedMesh || o.isLine || o.isPoints || o.isInstancedMesh) bad = true;
          if (o.isMesh) meshes.push(o);
        });
        if (bad || !meshes.length) { skipped++; continue; }
        var look = el.getAttribute("ias-model-look");
        var key = String(el.getAttribute("gltf-model")) + "|" + (look ? JSON.stringify(look) : "");
        (models[key] = models[key] || []).push({ el: el, meshes: meshes });
      }

      var instances = [];
      Object.keys(models).forEach(function (k) {
        var list = models[k];
        // Same file + same look = the same meshes (each entity parses its own copy, so
        // compare structure: mesh count, vertex and index counts per mesh). Then all
        // copies are drawn from the first one's geometry and material.
        var same = list.length >= 2 && list.every(function (e) {
          return e.meshes.length === list[0].meshes.length && e.meshes.every(function (m, j) {
            var g = m.geometry, g0 = list[0].meshes[j].geometry;
            return g === g0 || (g.attributes.position.count === g0.attributes.position.count &&
              (g.index ? g.index.count : -1) === (g0.index ? g0.index.count : -1) && attrSig(g) === attrSig(g0) &&
              m.material.type === list[0].meshes[j].material.type);
          });
        });
        list.forEach(function (e) {
          e.meshes.forEach(function (m, j) {
            if (!meshOk(m) || !shownInScene(m, sceneObj)) return;
            var mx = relMatrix(m, inv);
            if (same && mx.determinant() > 0) instances.push({ mesh: m, matrix: mx, slot: k + "#" + j, first: list[0].meshes[j] });
            else merge.push({ mesh: m, matrix: mx });
          });
        });
      });
      return { merge: merge, instances: instances, skipped: skipped };
    }

    function shadowKey(m) { return (m.castShadow ? "c" : "") + (m.receiveShadow ? "r" : "") + "|" + m.renderOrder + "|" + m.layers.mask; }

    // Transparent objects are depth-sorted per object, so merging them is only
    // safe when they can never overlap each other on screen. That holds for flat,
    // horizontal pieces lying in the same plane with disjoint footprints (contact
    // shadows under players, floor decals): a plane maps to the screen one-to-one.
    // Every other transparent object stays a separate draw.
    function transparentChunks(items) {
      var groups = {};
      items.forEach(function (it) {
        var g = it.mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        var b = g.boundingBox.clone().applyMatrix4(it.matrix);
        var sz = b.getSize(new T.Vector3());
        if (sz.y > 0.002 || sz.y > 0.01 * Math.max(sz.x, sz.z)) return; // not flat & horizontal
        var k = Math.round(b.min.y * 1000);
        (groups[k] = groups[k] || []).push({ it: it, b: b });
      });
      var out = [];
      Object.keys(groups).forEach(function (k) {
        var chunks = [];
        groups[k].forEach(function (e) {
          for (var c = 0; c < chunks.length; c++) {
            var ok = chunks[c].every(function (o) {
              return o.b.max.x <= e.b.min.x || e.b.max.x <= o.b.min.x || o.b.max.z <= e.b.min.z || e.b.max.z <= o.b.min.z;
            });
            if (ok && chunks[c].length < 256) { chunks[c].push(e); return; }
          }
          chunks.push([e]);
        });
        chunks.forEach(function (c) { out.push(c.map(function (e) { return e.it; })); });
      });
      return out;
    }

    function run(sc) {
      sc = sc || document.querySelector("a-scene");
      if (!sc || !sc.object3D) return null;
      if (state.container) return state.stats;
      var t0 = (W.performance || Date).now();
      var c = collect(sc);
      var container = new T.Group();
      container.name = "ias-optimized";
      var stats = { mergedMeshes: 0, mergedDraws: 0, recoloredDraws: 0, instancedMeshes: 0, instancedDraws: 0, skippedEntities: c.skipped, ms: 0 };

      // ---- merge buckets ----
      var buckets = {};
      c.merge.forEach(function (it) {
        var mm = it.mesh.material, g = it.mesh.geometry;
        // Materials that differ only in colour share one draw (colour moves to the vertices).
        var anyColor = !!mm.color && !mm.vertexColors && !g.attributes.color;
        var k = matKey(mm, anyColor) + "#" + attrSig(g) + "#" + shadowKey(it.mesh);
        (buckets[k] = buckets[k] || []).push(it);
      });
      Object.keys(buckets).forEach(function (k) {
        var items = buckets[k];
        if (items.length < 2) return; // nothing to gain
        if (items[0].mesh.material.transparent) items = transparentChunks(items);
        else items = [items];
        items.forEach(function (list) { mergeList(list); });
      });
      function mergeList(items) {
        if (items.length < 2) return;
        var MAXV = 4000000, chunk = [], verts = 0;
        var flush = function () {
          if (chunk.length < 2) { chunk = []; verts = 0; return; }
          var src = chunk[0].mesh;
          var c0 = src.material.color, colorize = !!c0 && !src.material.vertexColors && !src.geometry.attributes.color &&
            chunk.some(function (it) { return !it.mesh.material.color.equals(c0); });
          var mat = src.material;
          if (colorize) {
            mat = src.material.clone();
            mat.color.setRGB(1, 1, 1);
            mat.vertexColors = true;
            stats.recoloredDraws++;
          }
          var m = new T.Mesh(mergeItems(chunk, colorize), mat);
          m.castShadow = src.castShadow; m.receiveShadow = src.receiveShadow;
          m.renderOrder = src.renderOrder; m.layers.mask = src.layers.mask;
          m.matrixAutoUpdate = false;
          m.name = "ias-merged";
          m.userData.iasOwnMaterial = colorize;
          m.userData.iasSources = chunk.map(function (it) { return it.mesh; });
          container.add(m);
          chunk.forEach(function (it) { it.mesh.visible = false; state.hidden.push(it.mesh); });
          stats.mergedMeshes += chunk.length; stats.mergedDraws++;
          chunk = []; verts = 0;
        };
        items.forEach(function (it) {
          var n = it.mesh.geometry.attributes.position.count;
          if (verts + n > MAXV) flush();
          chunk.push(it); verts += n;
        });
        flush();
      }

      // ---- instanced repeated models ----
      var slots = {};
      c.instances.forEach(function (it) {
        var k = it.slot + "#" + shadowKey(it.mesh);
        (slots[k] = slots[k] || []).push(it);
      });
      Object.keys(slots).forEach(function (k) {
        var list = slots[k];
        var src = list[0].mesh, model = list[0].first || src;
        if (list.length < 2) {
          return; // a lone mesh: left as is
        }
        var im = new T.InstancedMesh(model.geometry, model.material, list.length);
        list.forEach(function (it, j) { im.setMatrixAt(j, it.matrix); });
        im.instanceMatrix.needsUpdate = true;
        if (im.computeBoundingSphere) im.computeBoundingSphere(); else im.frustumCulled = false;
        im.castShadow = src.castShadow; im.receiveShadow = src.receiveShadow;
        im.renderOrder = src.renderOrder; im.layers.mask = src.layers.mask;
        im.matrixAutoUpdate = false;
        im.name = "ias-instanced";
        im.userData.iasSources = list.map(function (it) { return it.mesh; });
        container.add(im);
        list.forEach(function (it) { it.mesh.visible = false; state.hidden.push(it.mesh); });
        stats.instancedMeshes += list.length; stats.instancedDraws++;
      });

      sc.object3D.add(container);
      container.updateMatrixWorld(true);
      state.container = container;
      stats.ms = Math.round((W.performance || Date).now() - t0);
      state.stats = stats;
      if (W.IAS_PERF && W.IAS_PERF.poke) W.IAS_PERF.poke();
      try { sc.emit("ias-optimized", stats); } catch (e) { /* ignore */ }
      return stats;
    }

    function undo() {
      if (!state.container) return;
      state.hidden.forEach(function (m) { m.visible = true; });
      state.hidden = [];
      if (state.container.parent) state.container.parent.remove(state.container);
      state.container.traverse(function (o) {
        if (!o.isMesh || o.name !== "ias-merged") return;
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material.vertexColors && o.userData.iasOwnMaterial) o.material.dispose();
      });
      state.container = null;
      state.stats = null;
      if (W.IAS_PERF && W.IAS_PERF.poke) W.IAS_PERF.poke();
    }

    // Draw calls of one rendered frame (sums every renderer.render in the frame,
    // so post-processing passes are counted too).
    function drawCalls(sc) {
      sc = sc || document.querySelector("a-scene");
      var r = sc && sc.renderer;
      if (!r) return Promise.resolve(null);
      return new Promise(function (resolve) {
        var calls = 0, tris = 0, orig = r.render;
        r.render = function () {
          var res = orig.apply(this, arguments);
          calls += r.info.render.calls; tris += r.info.render.triangles;
          return res;
        };
        if (W.IAS_PERF && W.IAS_PERF.poke) W.IAS_PERF.poke();
        requestAnimationFrame(function () {
          calls = 0; tris = 0; // start on a frame boundary
          requestAnimationFrame(function () {
            r.render = orig;
            resolve({ calls: calls, triangles: tris });
          });
        });
      });
    }

    // Reader: run once everything is loaded (models included), off the first frame.
    function auto() {
      if (isEditor() || disabled()) return;
      var sc = document.querySelector("a-scene");
      if (!sc) return;
      var go = function () {
        var pending = [].slice.call(sc.querySelectorAll("[gltf-model]")).filter(function (el) {
          return !(el.getObject3D && el.getObject3D("mesh"));
        });
        var left = pending.length, done = false;
        var finish = function () {
          if (done) return;
          done = true;
          // a moment later (two frames, or 250 ms in a background tab that does not
          // draw): geometry/material updates and ias-model-look have applied
          var ran = false, go2 = function () {
            if (ran) return;
            ran = true;
            try { run(sc); } catch (e) { console.warn("[ias-optimize] skipped:", e); }
          };
          requestAnimationFrame(function () { requestAnimationFrame(go2); });
          setTimeout(go2, 250);
        };
        if (!left) return finish();
        pending.forEach(function (el) {
          var one = function () { if (--left <= 0) finish(); };
          el.addEventListener("model-loaded", one, { once: true });
          el.addEventListener("model-error", one, { once: true });
        });
        setTimeout(finish, 20000); // a model that never loads must not block the rest
      };
      if (sc.hasLoaded) go(); else sc.addEventListener("loaded", go, { once: true });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto, { once: true });
    else auto();

    W.IAS_OPTIMIZE = {
      run: run,
      undo: undo,
      drawCalls: drawCalls,
      get stats() { return state.stats; },
      _mergeItems: mergeItems,
    };
  }

  iasOptimize();
  var api = window.IAS_OPTIMIZE || {};
  api.source = function () { return "(" + iasOptimize.toString() + ")();"; };
  window.IAS_OPTIMIZE = api;

  // Editor only: "Optimize reader preview" switch in the Performance settings dialog.
  function mountToggle() {
    var modal = document.getElementById("performance-modal");
    if (!modal || document.getElementById("ias-opt-preview")) return;
    var buttons = modal.querySelector(".modal-buttons");
    if (!buttons) return;
    var on = true;
    try { on = window.localStorage.getItem("ias.optimize.preview") !== "0"; } catch (e) { /* ignore */ }
    var label = document.createElement("label");
    label.className = "ias-opt-label"; // styled in ias-studio.css (left-aligned like other checkboxes)
    label.innerHTML =
      '<input type="checkbox" id="ias-opt-preview">' +
      "<span>Optimize reader preview<br><small>Merges static shapes and instances repeated models, " +
      "as the exported article does. The editor itself stays fully editable.</small></span>";
    var cb = label.querySelector("input");
    cb.checked = on;
    cb.addEventListener("change", function () {
      try { window.localStorage.setItem("ias.optimize.preview", cb.checked ? "1" : "0"); } catch (e) { /* ignore */ }
    });
    buttons.parentNode.insertBefore(label, buttons);
  }
  if (document.getElementById("ias-topbar") || document.readyState === "loading") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountToggle, { once: true });
    else mountToggle();
  }
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== object pivots (editor only, not inlined into exports) ===== */
try {
/* IAS.pivot — placed 3D objects land where the author is looking and turn around their middle.
 *
 *  • A model or splat the author adds (file upload, Truck button, WebSplat, splat editor "add") —
 *    i.e. appended to <a-scene> WITHOUT a position attribute — is put on the ground (y = 0) at the
 *    centre of the view, and once loaded it gets ias-pivot (scene extras above): its visual
 *    bounding box is centred over the entity's origin in x/z with its bottom at the origin, so the
 *    move/rotate/scale handles sit at its bottom centre. Then it is selected and framed.
 *  • Code that places things itself (templates, restore, scale references…) sets position: left alone.
 *  • Saved projects: the offset is saved (entity.pivot, ias-scene-editor.js). Objects saved before
 *    this existed have no pivot and load exactly where they were (never re-centred).
 *  • A splat whose file is replaced (splat editor "Save to article") is measured again, so the
 *    cleaned splat is centred the same way.
 *  • worldBounds(obj) — the visual world box (splats from their data, not their 5 m pick box);
 *    the editor camera (transform-controls-multi.js) orbits around and frames its centre.
 *
 *   IAS.pivot.worldBounds(object3D|el) -> THREE.Box3|null     IAS.pivot.localBounds(el) -> {min,max}|null
 *   IAS.pivot.centre(el)   measure + apply now               IAS.pivot.viewPoint() -> ground point ahead
 *   IAS.pivot.keep(el)     never auto-place / centre this element (restoreScene uses it)
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  function TH() { return W.THREE || (W.AFRAME && W.AFRAME.THREE); }
  var keepSet = new WeakSet();    // restored / code-placed: never touched
  var pendingSet = new WeakSet(); // newly placed by the author: centre when loaded
  var watched = new WeakSet();    // splat elements with our splat-data-ready listener
  var histFrom = new WeakMap();   // undo-stack index when the author added it
  var r3 = function (v) { return Math.round(v * 1000) / 1000; };

  function childSplat(el) {
    if (!el || !el.firstElementChild) return null;
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      if (c.hasAttribute && c.hasAttribute("gaussian-splatting")) return c;
    }
    return null;
  }
  function isGltf(el) { return !!(el && el.hasAttribute && el.hasAttribute("gltf-model")); }
  function splatComp(splatEl) {
    var c = splatEl && splatEl.components && splatEl.components["gaussian-splatting"];
    return c && typeof c.getLocalBounds === "function" ? c : null;
  }
  function baseSrc(s) { return String(s || "").split("#lod0=")[0]; }

  // Content bounds in the entity's own space WITHOUT any ias-pivot offset ({min,max} plain objects).
  function localBounds(el) {
    var T = TH();
    if (!T || !el) return null;
    var s = childSplat(el) || (el.hasAttribute && el.hasAttribute("gaussian-splatting") ? el : null);
    if (s && !isGltf(el)) {
      var c = splatComp(s);
      var b = c && c.getLocalBounds();
      return b ? { min: { x: b.min.x, y: b.min.y, z: b.min.z }, max: { x: b.max.x, y: b.max.y, z: b.max.z } } : null;
    }
    var mesh = el.getObject3D && el.getObject3D("mesh");
    if (!mesh) return null;
    el.object3D.updateMatrixWorld(true);
    var inv = new T.Matrix4().copy(el.object3D.matrixWorld).invert();
    var box = new T.Box3(), tmp = new T.Box3(), m = new T.Matrix4();
    mesh.traverse(function (o) {
      if (!o.geometry || !o.visible || (o.material && o.material.visible === false)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (!o.geometry.boundingBox || o.geometry.boundingBox.isEmpty()) return;
      tmp.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
      box.union(tmp);
    });
    if (box.isEmpty()) return null;
    // remove the pivot already applied to the model (measure the raw model)
    var pv = el.getAttribute("ias-pivot");
    if (pv) box.translate(new T.Vector3(-(+pv.x || 0), -(+pv.y || 0), -(+pv.z || 0)));
    return { min: { x: box.min.x, y: box.min.y, z: box.min.z }, max: { x: box.max.x, y: box.max.y, z: box.max.z } };
  }

  // Visual world-space box of an object (entity or object3D). Splats: from their data.
  // Skips hidden things (the splat container's invisible pick box, helpers).
  function worldBounds(target) {
    var T = TH();
    if (!T || !target) return null;
    var obj = target.object3D || target;
    obj.updateMatrixWorld(true);
    var box = new T.Box3(), tmp = new T.Box3();
    (function walk(o) {
      if (!o.visible) return;
      var el = o.el;
      if (el && o === el.object3D && el.hasAttribute && el.hasAttribute("gaussian-splatting")) {
        var c = splatComp(el), b = c && c.getLocalBounds();
        if (b) {
          tmp.min.set(b.min.x, b.min.y, b.min.z);
          tmp.max.set(b.max.x, b.max.y, b.max.z);
          box.union(tmp.applyMatrix4(o.matrixWorld));
        }
        return; // its own quad mesh says nothing about the scan's size
      }
      if (o.geometry && !(o.material && o.material.visible === false) && !o.isLine && !o.isTransformControls) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        var gb = o.geometry.boundingBox;
        if (gb && !gb.isEmpty() && isFinite(gb.min.x) && isFinite(gb.max.x)) box.union(tmp.copy(gb).applyMatrix4(o.matrixWorld));
      }
      for (var i = 0; i < o.children.length; i++) walk(o.children[i]);
    })(obj);
    return box.isEmpty() ? null : box;
  }

  // Where the author is looking, on the ground (y = 0).
  function viewPoint() {
    var T = TH();
    var sc = document.querySelector("a-scene");
    var ed = W.__activeEditor;
    var cam = ed && ed.camera && sc && sc.camera === ed.camera ? ed.camera : sc && sc.camera;
    if (!T || !cam) return { x: 0, y: 0, z: 0 };
    cam.updateMatrixWorld(true);
    var pos = cam.getWorldPosition(new T.Vector3());
    var dir = cam.getWorldDirection(new T.Vector3());
    // A: the ground under the point the editor camera orbits (the middle of the view)
    var A = null, B = null;
    var vc = ed && ed.viewport && ed.viewport.editorControls;
    if (vc && vc.center && cam === ed.camera) {
      var toC = vc.center.clone().sub(pos);
      if (toC.dot(dir) > 0 && toC.length() < 60) A = new T.Vector3(vc.center.x, 0, vc.center.z);
    }
    // B: where the line of sight meets the ground (looking down)
    if (dir.y < -0.03) {
      var t = -pos.y / dir.y;
      if (t > 0.5 && t < 60) B = pos.clone().addScaledVector(dir, t).setY(0);
    }
    var flat = function (v) { return Math.hypot(v.x - pos.x, v.z - pos.z); };
    if (A && B) return flat(B) < flat(A) ? B : A;
    if (A || B) return A || B;
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    return pos.addScaledVector(dir.normalize(), 10).setY(0);
  }

  // Splat containers carry an invisible 5 m box to click on; fit it to the scan.
  function fitPickBox(container) {
    var T = TH();
    var s = childSplat(container);
    var mesh = container.getObject3D && container.getObject3D("mesh");
    if (!T || !s || !mesh || !mesh.material || mesh.material.visible !== false) return;
    var c = splatComp(s), b = c && c.getLocalBounds();
    if (!b) return;
    var p = s.object3D.position;
    var g = new T.BoxGeometry(Math.max(0.05, b.max.x - b.min.x), Math.max(0.05, b.max.y - b.min.y), Math.max(0.05, b.max.z - b.min.z));
    g.translate(p.x + (b.min.x + b.max.x) / 2, p.y + (b.min.y + b.max.y) / 2, p.z + (b.min.z + b.max.z) / 2);
    mesh.geometry = g; // the shared cached 5 m box stays with A-Frame's geometry system
  }

  function centre(el) {
    var b = localBounds(el);
    if (!b) return false;
    var off = { x: r3(-(b.min.x + b.max.x) / 2), y: r3(-b.min.y), z: r3(-(b.min.z + b.max.z) / 2) };
    var s = !isGltf(el) && childSplat(el);
    if (s) {
      var sd = s.getAttribute("gaussian-splatting");
      off.src = baseSrc(sd && sd.src);
    }
    el.setAttribute("ias-pivot", off);
    if (s) fitPickBox(el);
    return true;
  }

  function selectAndFrame(el, tries) {
    tries = tries || 0;
    var ed = W.__activeEditor;
    var vc = ed && ed.viewport && ed.viewport.editorControls;
    if (!vc || !el.isConnected) {
      if (tries < 30 && el.isConnected) setTimeout(function () { selectAndFrame(el, tries + 1); }, 100);
      return;
    }
    try {
      ed.select(el.object3D);
      if (typeof vc.focus === "function") vc.focus(el.object3D, { frame: true });
    } catch (e) { console.warn("[IAS.pivot] select failed", e); }
  }

  function onLoaded(el) {
    if (!pendingSet.has(el) || !el.isConnected) return;
    pendingSet.delete(el);
    if (!centre(el)) return;
    // one undo step for "add + centre" (the history may already have recorded the add alone)
    var H = IAS.history, from = histFrom.get(el);
    if (H && typeof H.capture === "function") {
      try {
        H.capture("Add 3D object");
        if (typeof from === "number" && typeof H.squash === "function") H.squash(from, "Add 3D object");
      } catch (e) {}
    }
    // index.html rebuilds the editor ~100 ms after a load: select once that one is up
    setTimeout(function () { selectAndFrame(el); }, 350);
  }

  function watchSplat(s) {
    if (watched.has(s)) return;
    watched.add(s);
    s.addEventListener("splat-data-ready", function () {
      var container = s.parentElement;
      if (!container || container.tagName === "A-SCENE" || isGltf(container)) return;
      if (pendingSet.has(container)) return onLoaded(container);
      // replaced file (splat editor "Save to article"): measure the new data the same way
      var pv = container.getAttribute("ias-pivot");
      var sd = s.getAttribute("gaussian-splatting");
      if (pv && pv.src && sd && baseSrc(sd.src) !== pv.src) centre(container);
      else fitPickBox(container);
    });
  }

  function onAdded(el) {
    if (!el || el.nodeType !== 1 || !el.isEntity) return;
    if (el.querySelectorAll) [].forEach.call(el.querySelectorAll("[gaussian-splatting]"), watchSplat);
    if (el.hasAttribute("gaussian-splatting")) watchSplat(el);
    if (!el.parentElement || el.parentElement.tagName !== "A-SCENE") return;
    if (keepSet.has(el) || el.hasAttribute("position") || el.hasAttribute("ias-pivot")) return;
    var gl = isGltf(el), s = !gl && childSplat(el);
    if (!gl && !s) return;
    if (el.classList && el.classList.contains("myCam")) return;
    var p = viewPoint();
    el.setAttribute("position", { x: r3(p.x), y: 0, z: r3(p.z) });
    pendingSet.add(el);
    try { if (IAS.history && IAS.history.state) histFrom.set(el, IAS.history.state().index); } catch (e) {}
    if (gl) {
      if (el.getObject3D("mesh")) onLoaded(el);
      else el.addEventListener("model-loaded", function () { onLoaded(el); }, { once: true });
    } else {
      var c = splatComp(s);
      if (c && c._iasReadyFor && c.getLocalBounds()) onLoaded(el); // already loaded
    }
  }

  function start() {
    var sc = document.querySelector("a-scene");
    if (!sc || !W.MutationObserver) return;
    [].forEach.call(sc.querySelectorAll("[gaussian-splatting]"), watchSplat);
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        // a splat container gets its child after it is appended: look again at the parent
        if (m.target && m.target !== sc && m.target.parentElement === sc) onAdded(m.target);
        [].forEach.call(m.addedNodes, onAdded);
      });
    }).observe(sc, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();

  IAS.pivot = {
    worldBounds: worldBounds,
    localBounds: localBounds,
    viewPoint: viewPoint,
    centre: centre,
    fitPickBox: fitPickBox,
    keep: function (el) { if (el) keepSet.add(el); },
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
