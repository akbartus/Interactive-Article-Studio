/* ias-scene-editor.js — SceneManager (editor scene UI) + GPU memory reclaim
 * One file instead of 2 (plain JavaScript, classic script, no build step). Each block below
 * was a separate <script>, kept verbatim and in the original load order. Every block keeps its own
 * IIFE and "use strict"; each runs inside its own try/catch, so an error in one block is reported
 * (window.reportError) and the next block still runs, as with separate <script> tags.
 *   scene-manager.js, ias-reclaim.js
 */

/* ===== was scene-manager.js ===== */
// Centring offset of a placed model / splat container (ias-pivot, ias-scene-core.js):
// saved as entity.pivot = {x, y, z[, src]}. Old saves have none and load unchanged.
function pivotOf(el) {
  const p = el && el.getAttribute && el.hasAttribute("ias-pivot") ? el.getAttribute("ias-pivot") : null;
  if (!p || typeof p !== "object") return null;
  const out = { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0 };
  if (p.src) out.src = String(p.src);
  return out;
}
function pivotFrom(p) {
  if (!p || typeof p !== "object") return null;
  const n = (v) => (typeof v === "number" && isFinite(v) && Math.abs(v) < 1e5 ? v : 0);
  const out = { x: n(p.x), y: n(p.y), z: n(p.z) };
  if (typeof p.src === "string" && p.src.length < 4096) out.src = p.src;
  return out;
}

// Save/Load Manager
class SceneManager {
  constructor() {
    this.currentProjectId = null;
    this.projectListElement = null;
    this.statusMessageElement = null;
  }

  init() {
    this.projectListElement = document.getElementById("project-list");
    this.statusMessageElement = document.getElementById("status-message");

    // Store instance globally so modal functions can access it
    window.sceneManagerInstance = this;

    // Set up event listeners
    document
      .getElementById("save-scene-btn")
      .addEventListener("click", () => openSaveSceneModal());
    document
      .getElementById("load-scene-btn")
      .addEventListener("click", () => this.loadSelectedScene());
    document
      .getElementById("refresh-projects-btn")
      .addEventListener("click", () => this.loadProjectList());
    document
      .getElementById("delete-project-btn")
      .addEventListener("click", () => openDeleteProjectsModal());

    // Load project list on init
    this.loadProjectList();
  }

  showStatus(message, type = "success") {
    // Use the new notification system instead of the panel message
    showNotification(message, type);
  }

  captureSceneData() {
    const scene = document.querySelector("a-scene");
    const data = {
      entities: [],
      tooltips: [],
      cameraRecordings: [],
      selectedRecording: null,
      scrollAnimation: null,
      articleStructure: null,
      effects: {},
      sky: {},
      grid: {},
      cameraSpeed: null,
    };

    // Capture all 3D models (GLTF and Gaussian Splats)
    const models = scene.querySelectorAll("[gltf-model]");
    models.forEach((model) => {
      const position = model.getAttribute("position");
      const rotation = model.getAttribute("rotation");
      const scale = model.getAttribute("scale");
      const src = model.getAttribute("gltf-model");

      const ent = {
        type: "gltf",
        src: src,
        position: position,
        rotation: rotation,
        scale: scale,
      };
      // templates/api.js addModel extras: name, shadows, tint/opacity (ias-scene-extras.js)
      const nm = model.getAttribute("data-ias-name");
      if (nm) ent.name = nm;
      if (model.id) ent.id = model.id;
      const sh = model.getAttribute("shadow");
      if (sh) ent.shadow = { cast: !!sh.cast, receive: !!sh.receive };
      const look = model.getAttribute("ias-model-look");
      if (look) ent.look = { tint: look.tint || "", opacity: look.opacity != null ? look.opacity : 1 };
      const pv = pivotOf(model);
      if (pv) ent.pivot = pv;
      data.entities.push(ent);
    });

    // Capture Gaussian Splats
    const splats = scene.querySelectorAll("[gaussian-splatting]");
    splats.forEach((splat) => {
      const parent = splat.parentElement;
      const position = parent.getAttribute("position");
      const rotation = parent.getAttribute("rotation");
      const scale = parent.getAttribute("scale");
      const splatAttr = splat.getAttribute("gaussian-splatting");

      const ent = {
        type: "splat",
        src: splatAttr.src,
        position: position,
        rotation: rotation,
        scale: scale,
        id: parent.id,
      };
      const pv = pivotOf(parent);
      if (pv) ent.pivot = pv;
      data.entities.push(ent);
    });

    // Capture image planes added via the asset loader (data-ias-image = file URL)
    scene.querySelectorAll("[data-ias-image]").forEach((plane) => {
      data.entities.push({
        type: "image",
        src: plane.getAttribute("data-ias-image"),
        position: plane.getAttribute("position"),
        rotation: plane.getAttribute("rotation"),
        scale: plane.getAttribute("scale"),
        width: plane.getAttribute("width"),
        height: plane.getAttribute("height"),
      });
    });

    // Capture primitive stand-in objects (templates/api.js addPrimitive: data-ias-primitive = kind)
    const MAT_KEYS = ["color", "opacity", "transparent", "metalness", "roughness", "emissive", "emissiveIntensity", "wireframe", "shader", "side"];
    // Groups (kind "group", templates/api.js addGroup) have no geometry; any
    // primitive may sit inside a group: `parent` = the group's id.
    scene.querySelectorAll("[data-ias-primitive]").forEach((prim) => {
      const parentEl = prim.parentElement;
      const parentId = parentEl && parentEl !== scene && parentEl.id ? parentEl.id : "";
      if (prim.getAttribute("data-ias-primitive") === "group") {
        const g = {
          type: "primitive",
          kind: "group",
          name: prim.getAttribute("data-ias-name") || "",
          id: prim.id || "",
          geometry: {},
          material: {},
          position: prim.getAttribute("position"),
          rotation: prim.getAttribute("rotation"),
          scale: prim.getAttribute("scale"),
        };
        if (parentId) g.parent = parentId;
        data.entities.push(g);
        return;
      }
      const geo = Object.assign({}, prim.getAttribute("geometry") || {});
      Object.keys(geo).forEach((k) => {
        if (geo[k] === undefined || typeof geo[k] === "object") delete geo[k];
      });
      const matRaw = prim.getAttribute("material") || {};
      const mat = {};
      MAT_KEYS.forEach((k) => {
        if (matRaw[k] !== undefined && typeof matRaw[k] !== "object") mat[k] = matRaw[k];
      });
      // textured primitives (templates/api.js addGround {texture}): URL + tiling
      if (typeof matRaw.src === "string" && matRaw.src) mat.src = matRaw.src;
      else if (matRaw.src && matRaw.src.getAttribute && matRaw.src.getAttribute("src")) mat.src = matRaw.src.getAttribute("src");
      if (mat.src && matRaw.repeat && typeof matRaw.repeat === "object") mat.repeat = matRaw.repeat.x + " " + matRaw.repeat.y;
      // PBR surfaces (templates/api.js texture()): normal + roughness maps, their tiling, filtering
      ["normalMap", "roughnessMap"].forEach((k) => { if (typeof matRaw[k] === "string" && matRaw[k]) mat[k] = matRaw[k]; });
      ["normalTextureRepeat", "roughnessTextureRepeat", "normalScale"].forEach((k) => {
        if (mat.normalMap && matRaw[k] && typeof matRaw[k] === "object") mat[k] = matRaw[k].x + " " + matRaw[k].y;
      });
      if (mat.src && matRaw.anisotropy) mat.anisotropy = matRaw.anisotropy;
      const tx = prim.getAttribute("data-ias-texture");
      data.entities.push({
        type: "primitive",
        kind: prim.getAttribute("data-ias-primitive"),
        name: prim.getAttribute("data-ias-name") || "",
        id: prim.id || "",
        geometry: geo,
        material: mat,
        position: prim.getAttribute("position"),
        rotation: prim.getAttribute("rotation"),
        scale: prim.getAttribute("scale"),
      });
      if (parentId) data.entities[data.entities.length - 1].parent = parentId;
      if (tx) data.entities[data.entities.length - 1].texture = tx;
      const psh = prim.getAttribute("shadow");
      if (psh) data.entities[data.entities.length - 1].shadow = { cast: !!psh.cast, receive: !!psh.receive };
    });

    // Capture lights + environment map (templates/api.js setLighting / addLight):
    // every [data-ias-light] entity, as its DOM attribute strings, in document order
    // (directional-light targets come before the lights that point at them).
    data.lights = [];
    scene.querySelectorAll("[data-ias-light]").forEach((el) => {
      try { el.flushToDOM(); } catch (e) {}
      const raw = (k) => HTMLElement.prototype.getAttribute.call(el, k);
      const l = { role: raw("data-ias-light") || "", id: el.id || "" };
      ["position", "rotation", "light", "ias-env", "data-ias-name"].forEach((k) => {
        const v = raw(k);
        if (v != null && v !== "") l[k] = v;
      });
      data.lights.push(l);
    });

    // Capture tooltips (troika-text)
    const tooltips = scene.querySelectorAll("a-troika-text");
    tooltips.forEach((tooltip) => {
      // Annotation texts are saved (with their container) under data.annotations;
      // capturing them here too duplicated them as loose text on load.
      if (tooltip.closest('[id^="annotation-"]')) return;
      data.tooltips.push({
        id: tooltip.getAttribute("id"),
        position: tooltip.getAttribute("position"),
        rotation: tooltip.getAttribute("rotation"),
        value: tooltip.getAttribute("value"),
        color: tooltip.getAttribute("color"),
        align: tooltip.getAttribute("align"),
        fillOpacity: tooltip.getAttribute("fill-opacity"),
        font: tooltip.getAttribute("font"),
        fontSize: tooltip.getAttribute("font-size"),
        letterSpacing: tooltip.getAttribute("letter-spacing"),
        lineHeight: tooltip.getAttribute("line-height"),
        maxWidth: tooltip.getAttribute("max-width"),
      });
    });

    // Capture all camera recordings
    const cameraEntity = document.querySelector("[camera-movement-recorder]");
    if (cameraEntity && cameraEntity.components["camera-movement-recorder"]) {
      const allRecordings =
        cameraEntity.components["camera-movement-recorder"].allRecordings || [];
      // Deep copy: storing the live array let later edits leak into saved
      // snapshots (the empty "New scene" baseline and undo steps).
      data.cameraRecordings = JSON.parse(JSON.stringify(allRecordings));
      data.selectedRecording =
        cameraEntity.components[
          "camera-movement-recorder"
        ].selectedRecordingIndex;
    }

    // Capture scroll animation text slides
    const textSlides = [];
    document.querySelectorAll(".text-input-row").forEach((row) => {
      const editorContainer = row.querySelector(".quill-editor-container");
      const quill = editorContainer ? editorContainer.quillInstance : null;
      const textContent = quill ? quill.root.innerHTML : "";

      const slide = {
        text: textContent,
        frameNumber: row.querySelector(".frameNumber").value,
        durationFrames: row.querySelector(".durationFrames").value,
      };
      if (row.dataset.dock) slide.dock = row.dataset.dock; // per-slide caption dock
      textSlides.push(slide);
    });

    // Get selected recording for scrollytelling
    const recordingSelect = document.getElementById("recording-select-scroll");
    const selectedScrollRecording = recordingSelect
      ? recordingSelect.value
      : null;

    data.scrollAnimation = {
      slides: textSlides,
      direction:
        document.getElementById("direction-select")?.value ||
        "bottom-to-center",
      speed: document.getElementById("speed-slider")?.value || 1,
      selectedRecording: selectedScrollRecording,
    };
    // Captions of EVERY camera path ({ pathIndex: slides[] }): "slides" above only holds
    // the path open in the editor, so the other paths' captions were lost on reopen.
    try {
      const saEl = document.querySelector("[scroll-animator]");
      const sa = saEl && saEl.components["scroll-animator"];
      if (sa && sa.recordingTextSlides) {
        const pathSlides = JSON.parse(JSON.stringify(sa.recordingTextSlides));
        if (sa.currentRecordingIndex >= 0) pathSlides[sa.currentRecordingIndex] = JSON.parse(JSON.stringify(textSlides));
        data.scrollAnimation.pathSlides = pathSlides;
      }
    } catch (e) {}

    // Capture post-processing effects
    const postProcessing = scene.getAttribute("post-processing");
    if (postProcessing) {
      data.effects = {
        effect: postProcessing.effect || "none",
        // Effect stack (post-processing.js / postfx-kernel.js): [{ type, on, params, mix?, solo? }]
        stack: window.IAS_FX ? window.IAS_FX.readStack(scene) : [],
      };
    }

    // Capture sky color
    const sky = scene.querySelector("a-sky");
    if (sky) {
      data.sky = {
        color: sky.getAttribute("color") || "#000000",
      };
    }

    // Capture grid state
    const grid = scene.querySelector("a-grid");
    data.grid = {
      enabled: !!grid,
    };

    // Capture Gaussian Splat effects
    const splatEntity = scene.querySelector("[gaussian-splatting]");
    if (splatEntity && splatEntity.components["gaussian-splatting"]) {
      const comp = splatEntity.components["gaussian-splatting"];
      data.splatEffects = {
        colorEffect: document.getElementById("colorEffect")?.value || "0",
        singleColor: document.getElementById("singleColor")?.value || "#FF0000",
        displayRadius: document.getElementById("displayRadius")?.value || "1.0",
      };
    }

    // Capture Article Structure
    if (typeof articleStructure !== "undefined") {
      data.articleStructure = JSON.parse(JSON.stringify(articleStructure));
    }

    // Capture Annotations
    if (typeof annotationsList !== "undefined") {
      data.annotations = JSON.parse(JSON.stringify(annotationsList));
      // Keep each annotation's placement (it can be moved with the gizmo)
      data.annotations.forEach((annotation) => {
        const el = scene.querySelector(`[id="${annotation.id}"]`);
        if (el) {
          annotation.position = el.getAttribute("position");
          annotation.rotation = el.getAttribute("rotation");
          annotation.scale = el.getAttribute("scale");
          // inside a group (templates/api.js addLabel {parent})
          const pe = el.parentElement;
          if (pe && pe !== scene && pe.id) annotation.parent = pe.id;
          else delete annotation.parent;
          // billboard (face the camera)
          const bb = el.getAttribute("ias-billboard");
          if (bb) annotation.face = bb.mode === "full" ? "camera-full" : "camera";
          else delete annotation.face;
          // A label that faces the camera turns every frame: its rotation is not
          // the user's, and saving it made every camera move an "unsaved change".
          if (bb) annotation.rotation = { x: 0, y: 0, z: 0 };
        }
      });
    }

    // Capture Hotspots
    if (typeof hotspotsList !== "undefined") {
      data.hotspots = JSON.parse(JSON.stringify(hotspotsList));
    }

    // Capture Videos
    if (typeof videosList !== "undefined") {
      data.videos = JSON.parse(JSON.stringify(videosList));
    }

    // Capture Audio
    if (typeof audiosList !== "undefined") {
      data.audio = JSON.parse(JSON.stringify(audiosList));
    }

    // Capture Camera Speed
    const cameraSpeedSlider = document.getElementById("camera-speed");
    if (cameraSpeedSlider) {
      data.cameraSpeed = cameraSpeedSlider.value;
    }
    // Capture Scrollytelling overlay settings
    data.scrollOverlaySettings = {
      bgColor: document.getElementById("overlay-bg-color")?.value || "#ffffff",
      bgOpacity: document.getElementById("overlay-bg-opacity")?.value || "95",
      width: document.getElementById("overlay-width-slider")?.value || "80",
      dock: document.getElementById("overlay-dock-select")?.value || "center",
      textColor: document.getElementById("overlay-text-color")?.value || "#2d3748",
    };

    return data;
  }

  async saveSceneWithName(projectName) {
    const sceneData = this.captureSceneData();

    try {
      const response = await fetch("/api/project/save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: projectName,
          data: sceneData,
        }),
      });

      const result = await response.json();

      if (response.ok) {
        this.currentProjectId = result.id;
        window.IAS?.autosave?.markSaved?.();
        // ias-project.js tracks the open project's id/name from this event
        window.dispatchEvent(new CustomEvent("ias:project-saved", { detail: { id: result.id, name: projectName } }));
        this.showStatus(
          `Project "${projectName}" saved successfully!`,
          "success",
        );
        this.loadProjectList();
      } else {
        this.showStatus(`Error: ${result.error}`, "error");
      }
    } catch (error) {
      console.error("Save error:", error);
      this.showStatus("Failed to save project", "error");
    }
  }

  async loadProjectList() {
    try {
      const response = await fetch("/api/projects");
      const projects = await response.json();

      this.projectListElement.innerHTML = "";

      if (projects.length === 0) {
        this.projectListElement.innerHTML =
          '<p style="color: #666;">No saved projects yet</p>';
        return;
      }

      projects.forEach((project) => {
        const item = document.createElement("div");
        item.className = "project-list-item";
        item.dataset.projectId = project.id;

        const date = new Date(project.updated_at);
        const dateStr = date.toLocaleString();

        item.innerHTML = `
    <div style="flex: 1; cursor: pointer;" class="project-click-area">
        <div class="project-name"></div>
        <div class="project-date"></div>
    </div>
`;
        item.querySelector(".project-name").textContent = project.name;
        item.querySelector(".project-date").textContent =
          `Version ${project.id} - ${dateStr}`;

        // Click on the text area to select project
        const clickArea = item.querySelector(".project-click-area");
        clickArea.addEventListener("click", () => {
          document.querySelectorAll(".project-list-item").forEach((el) => {
            el.classList.remove("selected");
          });
          item.classList.add("selected");
          this.currentProjectId = project.id;
        });

        this.projectListElement.appendChild(item);
      });
    } catch (error) {
      console.warn("Failed to load projects:", error);
      // Quiet, in-place message (a startup error popup scared first-time
      // users when no server is running, e.g. a static preview).
      if (this.projectListElement) {
        this.projectListElement.innerHTML =
          '<p class="ias-empty-note">Saved projects are not available right now (no connection to the studio server). Your work is still backed up in this browser — use <strong>Publish</strong> to download the article.</p>';
      }
    }
  }

  async loadSelectedScene() {
    if (!this.currentProjectId) {
      showNotification("Please select a project to load", "warning");
      return;
    }

    try {
      const response = await fetch(`/api/project/${this.currentProjectId}`);
      const project = await response.json();

      if (response.ok) {
        this.restoreScene(project.data);
        // A freshly loaded project is the new clean baseline for undo/autosave.
        window.IAS?.history?.reset?.("Loaded project");
        window.IAS?.autosave?.markSaved?.();
        window.dispatchEvent(new CustomEvent("ias:project-loaded", { detail: { id: project.id, name: project.name } }));
        showNotification(`Loaded "${project.name}"`, "success");
      } else {
        showNotification(`Error: ${project.error}`, "error");
      }
    } catch (error) {
      console.error("Load error:", error);
      showNotification("Failed to load project", "error");
    }
  }

  // Lights saved by captureSceneData (data.lights). A project without the key keeps
  // A-Frame's default lights; undo/redo (skipEntities) only touches lights when the
  // snapshot has them.
  restoreLights(data, skipEntities) {
    const scene = document.querySelector("a-scene");
    if (!scene) return;
    const list = Array.isArray(data.lights) ? data.lights : null;
    if (!list && skipEntities) return;
    const cur = [];
    scene.querySelectorAll("[data-ias-light]").forEach((el) => {
      try { el.flushToDOM(); } catch (e) {}
      cur.push(el);
    });
    // unchanged (typical undo step): leave the lights alone, no flicker or env reload
    const sig = (l) => [l.role, l.id, l.position, l.rotation, l.light, l["ias-env"]].join("|");
    const curSig = cur.map((el) => {
      const raw = (k) => HTMLElement.prototype.getAttribute.call(el, k) || "";
      return sig({ role: raw("data-ias-light"), id: el.id, position: raw("position"), rotation: raw("rotation"), light: raw("light"), "ias-env": raw("ias-env") });
    });
    const want = (list || []).map((l) => sig(Object.assign({ position: "", rotation: "", light: "", "ias-env": "" }, l)));
    if (curSig.join("\n") === want.join("\n")) return;
    cur.forEach((el) => el.remove());
    (list || []).forEach((l) => {
      const el = document.createElement("a-entity");
      el.setAttribute("data-ias-light", l.role || "light");
      if (l.id && !document.getElementById(l.id)) el.id = l.id;
      ["position", "rotation", "data-ias-name", "light", "ias-env"].forEach((k) => {
        if (l[k] != null && l[k] !== "") el.setAttribute(k, l[k]);
      });
      scene.appendChild(el);
    });
    if (list && list.some((l) => /castShadow:\s*true/.test(l.light || ""))) {
      try { scene.systems.shadow && scene.systems.shadow.data.enabled !== false && scene.systems.shadow.setShadowMapEnabled(true); } catch (e) {}
    }
    // A-Frame removes its default lights for good once a user light was added:
    // with no lights left, bring them back.
    if (!scene.querySelector("[light]:not([data-aframe-default-light])")) {
      setTimeout(() => {
        const sys = scene.systems && scene.systems.light;
        if (!sys || scene.querySelector("[light]:not([data-aframe-default-light])")) return;
        sys.userDefinedLights = false;
        sys.defaultLights = false;
        try { sys.setupDefaultLights(); } catch (e) {}
      }, 0);
    }
  }

  restoreScene(data, opts) {
    // Projects, autosaves, versions and collaboration state can come from other
    // people: strip anything that could run code before it reaches the editor.
    if (window.IAS && IAS.sanitizeProject) IAS.sanitizeProject(data);
    const scene = document.querySelector("a-scene");
    // opts.skipEntities (used by undo/redo in ias-history.js): leave models,
    // splats, loose texts and annotations in place and restore everything else.
    const skipEntities = !!(opts && opts.skipEntities);

    // Clear existing entities (except camera and sky)
    const toRemove = [];
    if (!skipEntities) scene
      .querySelectorAll("[gltf-model], [gaussian-splatting], a-troika-text")
      .forEach((el) => {
        toRemove.push(el.parentElement.id ? el.parentElement : el);
      });
    if (!skipEntities) scene.querySelectorAll("[data-ias-image], [data-ias-primitive]").forEach((el) => toRemove.push(el));
    toRemove.forEach((el) => el.remove());
    this.restoreLights(data, skipEntities);

    // Restore 3D models
    if (!skipEntities && data.entities) {
      let restoredSplatCount = 0;
      data.entities.forEach((entity) => {
        if (entity.type === "image") {
          // Image plane: <img> in <a-assets> + flat plane textured with it
          let assets = scene.querySelector("a-assets");
          if (!assets) {
            assets = document.createElement("a-assets");
            scene.insertBefore(assets, scene.firstChild);
          }
          const assetId = "img-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);
          const img = document.createElement("img");
          img.id = assetId;
          img.setAttribute("crossorigin", "anonymous");
          img.setAttribute("src", entity.src);
          assets.appendChild(img);
          const plane = document.createElement("a-plane");
          plane.setAttribute("data-ias-image", entity.src);
          plane.setAttribute("position", entity.position);
          plane.setAttribute("rotation", entity.rotation);
          if (entity.scale) plane.setAttribute("scale", entity.scale);
          plane.setAttribute("width", entity.width || 2);
          plane.setAttribute("height", entity.height || 2);
          plane.setAttribute("material", { src: "#" + assetId, side: "double", transparent: true, shader: "flat" });
          scene.appendChild(plane);
        } else if (entity.type === "primitive") {
          const prim = document.createElement("a-entity");
          prim.setAttribute("data-ias-primitive", entity.kind || (entity.geometry && entity.geometry.primitive) || "box");
          if (entity.name) prim.setAttribute("data-ias-name", entity.name);
          if (entity.id && !document.getElementById(entity.id)) prim.id = entity.id;
          if (entity.kind !== "group") {
            prim.setAttribute("geometry", Object.assign({ primitive: entity.kind || "box" }, entity.geometry || {}));
            prim.setAttribute("material", entity.material || { color: "#cccccc" });
            if (entity.texture) prim.setAttribute("data-ias-texture", entity.texture);
            if (entity.shadow) prim.setAttribute("shadow", entity.shadow);
          }
          prim.setAttribute("position", entity.position);
          prim.setAttribute("rotation", entity.rotation);
          if (entity.scale) prim.setAttribute("scale", entity.scale);
          // groups come before their children (document order), so the parent exists
          const parentEl = entity.parent ? document.getElementById(entity.parent) : null;
          (parentEl && scene.contains(parentEl) ? parentEl : scene).appendChild(prim);
        } else if (entity.type === "gltf") {
          const model = document.createElement("a-entity");
          model.setAttribute("gltf-model", entity.src);
          model.setAttribute("position", entity.position);
          model.setAttribute("rotation", entity.rotation);
          model.setAttribute("scale", entity.scale);
          if (entity.name) model.setAttribute("data-ias-name", entity.name);
          if (entity.id && !document.getElementById(entity.id)) model.id = entity.id;
          if (entity.shadow) model.setAttribute("shadow", entity.shadow);
          if (entity.look) model.setAttribute("ias-model-look", entity.look);
          // centring offset (ias-pivot); objects saved without one load exactly as before
          const gpv = pivotFrom(entity.pivot);
          if (gpv) model.setAttribute("ias-pivot", gpv);
          if (window.IAS && IAS.pivot) IAS.pivot.keep(model);
          scene.appendChild(model);
        } else if (entity.type === "splat") {
          restoredSplatCount++;
          const modelContainer = document.createElement("a-entity");
          modelContainer.id = entity.id || `splat${restoredSplatCount}`;
          modelContainer.setAttribute("geometry", {
            primitive: "box",
            width: 5,
            height: 5,
            depth: 5,
          });
          modelContainer.setAttribute("material", {
            color: "white",
            wireframe: true,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.1,
            visible: false,
          });
          modelContainer.setAttribute("position", entity.position);
          modelContainer.setAttribute("rotation", entity.rotation);
          if (entity.scale) {
            modelContainer.setAttribute("scale", entity.scale);
          }

          const splatEntity = document.createElement("a-entity");
          splatEntity.setAttribute("gaussian-splatting", `src: ${entity.src};`);

          modelContainer.appendChild(splatEntity);
          const spv = pivotFrom(entity.pivot);
          if (spv) modelContainer.setAttribute("ias-pivot", spv);
          if (window.IAS && IAS.pivot) IAS.pivot.keep(modelContainer);
          scene.appendChild(modelContainer);

          // Keep the editor's global splat counter ahead of restored ids so
          // later uploads do not create duplicate "splatN" ids
          // (splatEntityId is a top-level let in index.html's inline script)
          const m = /^splat(\d+)$/.exec(modelContainer.id);
          if (m && typeof splatEntityId !== "undefined") {
            splatEntityId = Math.max(splatEntityId, parseInt(m[1], 10));
          }
        }
      });
    }

    // Restore tooltips
    // (Older saves also stored annotation texts here; skip them when the
    // annotations themselves are restored below, otherwise they duplicate.)
    if (!skipEntities && data.tooltips && !data.annotations) {
      data.tooltips.forEach((tooltip) => {
        const newText = document.createElement("a-troika-text");
        Object.keys(tooltip).forEach((key) => {
          if (tooltip[key]) {
            // captured keys are camelCase; troika primitive attributes are kebab-case
            const attr = key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
            newText.setAttribute(attr, tooltip[key]);
          }
        });
        scene.appendChild(newText);
      });
      tooltipCount = data.tooltips.length;
    }

    // Restore camera recordings
    const cameraEntity = document.querySelector("[camera-movement-recorder]");
    if (
      data.cameraRecordings &&
      cameraEntity &&
      cameraEntity.components["camera-movement-recorder"]
    ) {
      cameraEntity.components["camera-movement-recorder"].allRecordings =
        data.cameraRecordings;
      cameraEntity.components[
        "camera-movement-recorder"
      ].selectedRecordingIndex = data.selectedRecording || 0;

      // Update the recording selector UI
      cameraEntity.components[
        "camera-movement-recorder"
      ].updateRecordingSelector();

      // Update scrollytelling recording selector
      const scrollEntity = document.querySelector("[scroll-animator]");
      if (scrollEntity && scrollEntity.components["scroll-animator"]) {
        scrollEntity.components["scroll-animator"].updateRecordingSelector();
      }
    }

    // Restore scroll animation
    if (data.scrollAnimation) {
      const container = document.querySelector(".text-inputs-container");
      // The rows below belong to the snapshot's path: point the captions editor at it
      // first, so an early auto-save cannot file them under the path open before
      // (undoing a camera-path delete mixed up two paths' captions).
      try {
        const saEl0 = document.querySelector("[scroll-animator]");
        const sa0 = saEl0 && saEl0.components["scroll-animator"];
        const sel0 = parseInt(data.scrollAnimation.selectedRecording, 10);
        if (sa0) sa0.currentRecordingIndex = isNaN(sel0) ? -1 : sel0;
      } catch (e) {}
      container.innerHTML = "";

      data.scrollAnimation.slides.forEach((slide, index) => {
        const editorId = "editor-" + Date.now() + "-" + index;
        const newTextInput = document.createElement("div");
        newTextInput.className = "text-input-row";
        if (slide.dock) newTextInput.dataset.dock = slide.dock;
        newTextInput.innerHTML = `
                    <label class="slideTitle">Stop ${index + 1}</label>
                    <input type="number" class="frameNumber" placeholder="Frame number..." value="${slide.frameNumber}">
                    <input type="number" class="durationFrames" placeholder="Duration in frames..." min="1" value="${slide.durationFrames}">
                    <div class="quill-editor-container">
                        <div id="${editorId}" class="scrollableText"></div>
                    </div>
                    <button class="delete-slide-button">Delete</button>
                `;
        container.appendChild(newTextInput);

        // Initialize Quill editor
        const quill = new Quill("#" + editorId, {
          theme: "snow",
          placeholder: "Enter text...",
          modules: {
            toolbar: [
              ["bold", "italic", "underline"],
              [{ color: [] }, { background: [] }],
              [{ align: [] }],
              ["image"],
              ["clean"],
            ],
          },
        });

        // Set the content from saved data
        if (window.IAS && IAS.safeSetHTML) IAS.safeSetHTML(quill.root, slide.text || "");
        else quill.root.innerHTML = slide.text || "";

        // Store quill instance
        newTextInput.querySelector(".quill-editor-container").quillInstance =
          quill;

        const deleteButton = newTextInput.querySelector(".delete-slide-button");
        deleteButton.addEventListener("click", () => {
          container.removeChild(newTextInput);
          const slides = container.querySelectorAll(".text-input-row");
          slides.forEach((slide, idx) => {
            slide.querySelector(".slideTitle").textContent =
              `Stop ${idx + 1}`;
          });
        });
      });

      if (document.getElementById("direction-select")) {
        document.getElementById("direction-select").value =
          data.scrollAnimation.direction;
      }
      if (document.getElementById("speed-slider")) {
        document.getElementById("speed-slider").value =
          data.scrollAnimation.speed;
        document.querySelector(".speed-value").textContent =
          data.scrollAnimation.speed;
      }

      // Restore selected recording for scrollytelling
      if (
        data.scrollAnimation.selectedRecording !== null &&
        data.scrollAnimation.selectedRecording !== undefined
      ) {
        const scrollEntity = document.querySelector("[scroll-animator]");
        if (scrollEntity && scrollEntity.components["scroll-animator"]) {
          // Update the recording selector and load the animation
          scrollEntity.components["scroll-animator"].updateRecordingSelector();
          setTimeout(() => {
            const recordingSelect = document.getElementById(
              "recording-select-scroll",
            );
            if (recordingSelect) {
              recordingSelect.value = data.scrollAnimation.selectedRecording;
              const sa = scrollEntity.components["scroll-animator"];
              sa.loadRecording(data.scrollAnimation.selectedRecording);
              // The restored slides belong to this path: make it the current one so the
              // timeline dropdown (and slide edits) follow it instead of "Select a camera path…".
              const idx = parseInt(data.scrollAnimation.selectedRecording, 10);
              if (idx >= 0 && sa.animationData) {
                sa.currentRecordingIndex = idx;
                try { sa.autoSaveCurrentSlides(); } catch (e) {}
                try { sa._iasReport && sa._iasReport(); } catch (e) {}
                try { window.IAS && IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
              }
            }
          }, 100);
        }
      }
    }

    // Captions of the other camera paths (scrollAnimation.slides only holds the selected
    // path's): from scrollAnimation.pathSlides, or for older saves from the 3D sections'
    // copies. Without this, opening another path showed no captions and the reader lost them.
    try {
      const saEl = document.querySelector("[scroll-animator]");
      const sa = saEl && saEl.components["scroll-animator"];
      if (sa) {
        if (!sa.recordingTextSlides) sa.recordingTextSlides = {};
        const sel = data.scrollAnimation ? parseInt(data.scrollAnimation.selectedRecording, 10) : NaN;
        const copy = (list) =>
          (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object").map((x) => {
            const o = { text: String(x.text == null ? "" : x.text), frameNumber: parseInt(x.frameNumber, 10) || 0, durationFrames: parseInt(x.durationFrames, 10) || 0 };
            if (typeof x.dock === "string") o.dock = x.dock;
            return o;
          });
        const saved = data.scrollAnimation && data.scrollAnimation.pathSlides;
        if (saved && typeof saved === "object") {
          Object.keys(saved).forEach((k) => {
            if (/^\d+$/.test(k) && +k !== sel) sa.recordingTextSlides[k] = copy(saved[k]);
          });
          // captions of paths that no longer exist (undo/redo of a path delete)
          if (Array.isArray(data.cameraRecordings)) {
            Object.keys(sa.recordingTextSlides).forEach((k) => {
              if (+k >= data.cameraRecordings.length) delete sa.recordingTextSlides[k];
            });
          }
        } else if (data.articleStructure && Array.isArray(data.articleStructure.sections)) {
          data.articleStructure.sections.forEach((s) => {
            const k = s && s.type === "3d" ? parseInt(s.recordingIndex, 10) : NaN;
            if (k >= 0 && k !== sel && !sa.recordingTextSlides[k] && s.hasTextSlides !== false && Array.isArray(s.textSlides) && s.textSlides.length) {
              sa.recordingTextSlides[k] = copy(s.textSlides);
            }
          });
        }
      }
    } catch (e) {
      console.warn("[restoreScene] path captions", e);
    }

    // Restore effects
    if (data.effects && (data.effects.effect || Array.isArray(data.effects.stack))) {
      // New saves carry the effect stack; old saves only "effect" (converted to a Classic entry).
      const hasStack = Array.isArray(data.effects.stack) && window.IAS_FX;
      scene.setAttribute("post-processing", {
        effect: hasStack ? "none" : data.effects.effect || "none",
        stack: hasStack ? window.IAS_FX.stringifyStack(data.effects.stack) : "",
      });
    }

    // Restore sky
    if (data.sky && data.sky.color) {
      const sky = scene.querySelector("a-sky");
      if (sky) {
        sky.setAttribute("color", data.sky.color);
      }
    }

    // Restore grid
    const existingGrid = scene.querySelector("a-grid");
    if (data.grid && data.grid.enabled && !existingGrid) {
      const gridElement = document.createElement("a-grid");
      gridElement.setAttribute("position", "0 -0.1 0");
      scene.appendChild(gridElement);
    } else if (!data.grid || !data.grid.enabled) {
      if (existingGrid) {
        existingGrid.remove();
      }
    }

    // Restore Gaussian Splat effects
    if (data.splatEffects) {
      if (document.getElementById("colorEffect")) {
        document.getElementById("colorEffect").value =
          data.splatEffects.colorEffect;
      }
      if (document.getElementById("singleColor")) {
        document.getElementById("singleColor").value =
          data.splatEffects.singleColor;
      }
      if (document.getElementById("displayRadius")) {
        document.getElementById("displayRadius").value =
          data.splatEffects.displayRadius;
        document.getElementById("displayRadiusValue").textContent =
          data.splatEffects.displayRadius;
      }
    }

    // Restore Article Structure
    if (data.articleStructure && typeof articleStructure !== "undefined") {
      articleStructure.sections = data.articleStructure.sections || [];
      // 2D article (templates/article2d.js): the export loads no 3D code.
      // "3d": a Blank article started as 3D (ias-first-article.js): stage + Scene/Camera steps shown.
      if (data.articleStructure.articleMode === "2d" || data.articleStructure.articleMode === "3d") articleStructure.articleMode = data.articleStructure.articleMode;
      else delete articleStructure.articleMode;
      // Article language (journalist panel D2; missing = English)
      if (typeof data.articleStructure.lang === "string" && /^[a-z]{2,3}$/.test(data.articleStructure.lang) && data.articleStructure.lang !== "en") articleStructure.lang = data.articleStructure.lang;
      else delete articleStructure.lang;
      articleStructure.currentEditIndex = -1;
      updateSectionsList();
    }

    // Restore Annotations
    if (!skipEntities && data.annotations && typeof annotationsList !== "undefined") {
      // Clear existing annotations from scene
      const scene = document.querySelector("a-scene");
      scene
        .querySelectorAll('[id^="annotation-"]')
        .forEach((el) => el.remove());

      // Restore annotations list
      annotationsList = JSON.parse(JSON.stringify(data.annotations));

      // Recreate annotations in scene
      annotationsList.forEach((annotation) => {
        const container = document.createElement("a-entity");
        container.setAttribute("id", annotation.id);
        container.setAttribute("position", annotation.position || "0 1.6 -2");
        container.setAttribute("rotation", annotation.rotation || "0 0 0");
        if (annotation.scale) container.setAttribute("scale", annotation.scale);

        const newText = document.createElement("a-troika-text");
        newText.setAttribute("color", annotation.textColor || "#2d3748");
        newText.setAttribute("value", annotation.text);
        newText.setAttribute("align", "center");
        newText.setAttribute("fill-opacity", "1");
        newText.setAttribute("font-size", annotation.fontSize);
        newText.setAttribute("line-height", "1.2");
        newText.setAttribute("max-width", annotation.maxWidth);
        newText.setAttribute("position", "0 0 0");
        newText.setAttribute("anchor", "center");
        newText.setAttribute("baseline", "center");
        newText.setAttribute("white-space", "normal");
        container.appendChild(newText);

        const background = document.createElement("a-plane");
        background.setAttribute("class", "annotation-background");
        background.setAttribute("color", annotation.bgColor);
        background.setAttribute("opacity", "0.9");
        background.setAttribute("shader", "flat"); // unlit: keeps its colour under dark lighting
        background.setAttribute("position", "0 0 -0.01");
        background.setAttribute("width", annotation.maxWidth + 0.2);
        background.setAttribute("height", annotation.fontSize * 2);
        container.appendChild(background);

        if (annotation.face) {
          container.setAttribute("ias-billboard", { mode: annotation.face === "camera-full" ? "full" : "yaw" });
        }
        const parentEl = annotation.parent ? document.getElementById(annotation.parent) : null;
        (parentEl && scene.contains(parentEl) ? parentEl : scene).appendChild(container);
        // opt-in panel fit (templates/api.js addLabel {panelPadding, minWidth, minHeight})
        const P = annotation.panel;
        if (P && typeof P === "object") {
          setTimeout(() => {
            try {
              const o = newText.object3D.children.find((ch) => ch.geometry);
              if (!o) return;
              o.geometry.computeBoundingBox();
              const bb = o.geometry.boundingBox;
              if (!bb || !isFinite(bb.max.x) || !isFinite(bb.min.x)) return;
              const pad = +P.padding >= 0 ? +P.padding : 0.15;
              background.setAttribute("width", Math.max(bb.max.x - bb.min.x + pad, +P.minWidth >= 0 ? +P.minWidth : 0.5));
              background.setAttribute("height", Math.max(bb.max.y - bb.min.y + pad, +P.minHeight >= 0 ? +P.minHeight : 0.3));
            } catch (e) {}
          }, 250);
        }
      });

      // Continue annotation ids after the highest restored one so new
      // annotations do not reuse an existing id
      if (typeof tooltipCount !== "undefined") {
        annotationsList.forEach((annotation) => {
          const n = parseInt(String(annotation.id).replace("annotation-", ""), 10);
          if (!isNaN(n) && n > tooltipCount) tooltipCount = n;
        });
      }

      // Update UI
      if (typeof updateAnnotationsList === "function") {
        updateAnnotationsList();
      }
    }

    // Restore Hotspots
    if (data.hotspots && typeof hotspotsList !== "undefined") {
      hotspotsList = JSON.parse(JSON.stringify(data.hotspots));
      if (typeof updateHotspotsList === "function") {
        updateHotspotsList();
      }
    }

    // Restore Videos
    if (data.videos && typeof videosList !== "undefined") {
      videosList = JSON.parse(JSON.stringify(data.videos));
      if (typeof updateVideosList === "function") {
        updateVideosList();
      }
    }

    // Restore Audio
    if (data.audio && typeof audiosList !== "undefined") {
      audiosList = JSON.parse(JSON.stringify(data.audio));
      if (typeof updateAudioFilesList === "function") {
        updateAudioFilesList();
      }
    }

    // Restore Camera Speed
    if (data.cameraSpeed) {
      const cameraSpeedSlider = document.getElementById("camera-speed");
      const cameraSpeedValue = document.getElementById("camera-speed-value");
      const wasdEntity = document.querySelector("a-entity[wasd-controls]");
      if (cameraSpeedSlider && cameraSpeedValue) {
        cameraSpeedSlider.value = data.cameraSpeed;
        cameraSpeedValue.textContent = data.cameraSpeed;
        if (wasdEntity) {
          wasdEntity.setAttribute(
            "wasd-controls",
            "acceleration",
            data.cameraSpeed,
          );
        }
      }
    }

    // Restore Scrollytelling overlay settings
    if (data.scrollOverlaySettings) {
      if (document.getElementById("overlay-bg-color")) {
        document.getElementById("overlay-bg-color").value =
          data.scrollOverlaySettings.bgColor;
      }
      if (document.getElementById("overlay-bg-opacity")) {
        document.getElementById("overlay-bg-opacity").value =
          data.scrollOverlaySettings.bgOpacity;
      }
      if (document.getElementById("overlay-width-slider")) {
        document.getElementById("overlay-width-slider").value =
          data.scrollOverlaySettings.width;
        document.getElementById("overlay-width-value").textContent =
          data.scrollOverlaySettings.width;
      }
      const dockSel = document.getElementById("overlay-dock-select");
      if (dockSel) dockSel.value = data.scrollOverlaySettings.dock || "center";
      const txtCol = document.getElementById("overlay-text-color");
      if (txtCol) txtCol.value = data.scrollOverlaySettings.textColor || "#2d3748";

      // Update the scroll-animator component settings if available
      const scrollEntity = document.querySelector("[scroll-animator]");
      if (scrollEntity && scrollEntity.components["scroll-animator"]) {
        const comp = scrollEntity.components["scroll-animator"];
        comp.overlayBgColor = data.scrollOverlaySettings.bgColor;
        comp.overlayBgOpacity =
          parseInt(data.scrollOverlaySettings.bgOpacity) / 100;
        comp.overlayWidth = parseInt(data.scrollOverlaySettings.width);
        comp.overlayDock = data.scrollOverlaySettings.dock || "center";
        comp.overlayTextColor = data.scrollOverlaySettings.textColor || "#2d3748";
        try { comp.updateOverlayStyles(); } catch (e) {}
      }
    }

    // Reinitialize Editor after a delay
    if (!skipEntities) setTimeout(() => {
      if (typeof Editor !== "undefined") {
        new Editor();
      }
    }, 500);
  }

  async deleteSelectedProjects() {
    if (!this.currentProjectId) {
      showNotification("Please select a project to delete", "warning");
      return;
    }

    try {
      const response = await fetch(`/api/project/${this.currentProjectId}`, {
        method: "DELETE",
      });

      if (response.ok) {
        this.showStatus("Project deleted successfully", "success");
        this.currentProjectId = null;
        this.loadProjectList();
      } else {
        this.showStatus("Failed to delete project", "error");
      }
    } catch (error) {
      console.error("Delete error:", error);
      this.showStatus("Failed to delete project", "error");
    }
  }
}

// Initialize when DOM is loaded
document.addEventListener("DOMContentLoaded", function () {
  const sceneManager = new SceneManager();
  sceneManager.init();
});

/* ===== was ias-reclaim.js ===== */
try {
/* ias-reclaim.js — free the GPU memory of 3D models that left the scene (editor only).
 *
 * A-Frame's gltf-model component drops a removed model without dispose(), so its
 * geometries, materials and textures stay on the GPU (and their vertex arrays in
 * the JS heap, held by three's VAO cache) until the page closes. Every template,
 * New scene, project load, undo/redo or model swap added another copy.
 *
 * This wraps gltf-model's remove(): the dropped model is queued and, once the
 * scene has been quiet for a moment, every geometry / material / texture of it
 * that nothing in the live scene still uses is disposed. Nothing visible changes:
 * the model is already out of the scene, and three re-uploads a disposed resource
 * by itself if it is ever drawn again. Not included in exported articles.
 *
 *   IAS.reclaim.stats   {models, geometries, materials, textures} freed so far
 *   IAS.reclaim.flush() run the pending sweep now
 */
(function () {
  "use strict";
  var W = window;
  W.IAS = W.IAS || {};
  if (W.IAS.reclaim) return;
  var queue = [];
  var timer = 0;
  var stats = { models: 0, geometries: 0, materials: 0, textures: 0 };
  var QUIET_MS = 1500;

  function sceneObj() {
    var sc = document.querySelector("a-scene");
    return sc && sc.object3D;
  }
  function attached(o, root) {
    for (var p = o; p; p = p.parent) if (p === root) return true;
    return false;
  }
  function eachResource(obj, fn) {
    obj.traverse(function (o) {
      if (o.geometry) fn(o.geometry, "g");
      var mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (var i = 0; i < mats.length; i++) {
        var m = mats[i];
        if (!m) continue;
        fn(m, "m");
        for (var k in m) {
          var v = m[k];
          if (v && v.isTexture) fn(v, "t");
        }
        var u = m.uniforms;
        if (u) for (var n in u) { var uv = u[n] && u[n].value; if (uv && uv.isTexture) fn(uv, "t"); }
      }
    });
  }
  function sweep() {
    timer = 0;
    var root = sceneObj();
    if (!root || !queue.length) return;
    // a template / project still building: wait until it settles
    try {
      if (W.IAS.templates && W.IAS.templates.isBuilding && W.IAS.templates.isBuilding()) return schedule();
    } catch (e) {}
    var dead = queue.filter(function (m) { return !attached(m, root); });
    queue = [];
    if (!dead.length) return;
    var live = new Set();
    eachResource(root, function (r) { live.add(r); });
    var done = new Set();
    dead.forEach(function (m) {
      stats.models++;
      eachResource(m, function (r, kind) {
        if (live.has(r) || done.has(r) || typeof r.dispose !== "function") return;
        done.add(r);
        try { r.dispose(); } catch (e) { return; }
        if (kind === "g") stats.geometries++;
        else if (kind === "m") stats.materials++;
        else stats.textures++;
      });
    });
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(sweep, QUIET_MS);
  }
  function hook() {
    var def = W.AFRAME && AFRAME.components && AFRAME.components["gltf-model"];
    var C = def && def.Component;
    if (!C || C.prototype.__iasReclaim) return !!C;
    var origRemove = C.prototype.remove;
    C.prototype.__iasReclaim = true;
    C.prototype.remove = function () {
      var m = this.model;
      var r = origRemove.apply(this, arguments);
      if (m && m.isObject3D) { queue.push(m); schedule(); }
      return r;
    };
    return true;
  }
  if (!hook()) document.addEventListener("DOMContentLoaded", hook, { once: true });

  W.IAS.reclaim = {
    stats: stats,
    flush: function () { clearTimeout(timer); sweep(); return stats; },
  };
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== was ias-onstage.js ===== */
try {
// Scene › 3D & pictures › "On stage": a plain list of what is in the 3D scene
// (models, 3D scans, pictures, shapes), grouped by name ("Pine (34)"). Click a
// row to select it on the stage and bring it into view. Before this list the
// only way to select something was to find and click it in 3D.
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.onStage) return;

  function plainName(el) {
    var id = el.id || "";
    var n = id.replace(/^tpl-/, "").replace(/[-_]?\d+$/, "").replace(/[-_]+/g, " ").trim();
    if (!n) {
      var src = (el.getAttribute("gltf-model") || "") + "";
      var m = /([^/\\]+?)(\.[a-z0-9]+)?$/i.exec(src.replace(/^url\(|\)$/g, ""));
      if (m && src) n = m[1].replace(/[-_]+/g, " ");
    }
    if (!n) n = el.hasAttribute("gaussian-splatting") ? "3D scan" : el.tagName === "A-IMAGE" ? "Picture" : "Shape";
    return n.charAt(0).toUpperCase() + n.slice(1);
  }
  function isContent(el) {
    if (!el || !el.components) return false;
    if (el.classList.contains("myCam") || el.hasAttribute("camera") || el.querySelector("[camera]")) return false;
    if (el.hasAttribute("light") || el.hasAttribute("ias-env")) return false;
    if (/^annotation-/.test(el.id || "")) return false; // labels have their own list below
    if (el.tagName === "A-SKY" || el.tagName === "A-GRID" || el.tagName === "A-ASSETS") return false;
    return el.hasAttribute("gltf-model") || el.hasAttribute("gaussian-splatting") || el.tagName === "A-IMAGE" ||
      el.hasAttribute("geometry") || !!el.querySelector("[gltf-model],[gaussian-splatting],a-image,[geometry]");
  }
  function groups() {
    var ed = W.__activeEditor;
    var list = (ed && ed.entities) || [];
    var by = {}, order = [];
    list.forEach(function (o) {
      var el = o && o.el;
      if (!isContent(el)) return;
      var n = plainName(el);
      if (!by[n]) { by[n] = []; order.push(n); }
      by[n].push(o);
    });
    return order.map(function (n) { return { name: n, objs: by[n] }; });
  }
  function selectGroup(g) {
    var ed = W.__activeEditor;
    if (!ed || typeof ed.select !== "function") return;
    try {
      ed.select(g.objs[0], false);
      for (var i = 1; i < g.objs.length; i++) ed.select(g.objs[i], true);
      var vc = ed.viewport && ed.viewport.editorControls;
      if (vc && typeof vc.focus === "function") vc.focus(g.objs[0]);
    } catch (e) { console.warn("[IAS.onStage] select failed", e); }
  }

  var box = null, listEl = null, countEl = null, lastKey = "";
  function mount() {
    if (box) return true;
    var add = document.getElementById("create-annotation-btn");
    var block = add && add.closest(".content-block");
    var h = block && block.previousElementSibling;
    if (!h || !block.parentNode) return false;
    box = document.createElement("div");
    box.className = "ias-onstage";
    box.innerHTML =
      '<h3>On stage <span class="ias-onstage-count"></span></h3>' +
      '<div class="content-block ias-list-block">' +
      "<p>What is in the 3D scene. Click a row to select it on the stage.</p>" +
      '<div class="ias-list-head"><span class="ias-list-empty">Nothing on the stage yet</span></div>' +
      '<div class="ias-list ias-onstage-list" aria-label="On stage"></div></div><hr />';
    h.parentNode.insertBefore(box, h);
    listEl = box.querySelector(".ias-onstage-list");
    countEl = box.querySelector(".ias-onstage-count");
    return true;
  }
  // simplify pass: what is on the stage comes first once there is something; empty → "Add to the scene" first
  function placeBox(first) {
    var p = document.getElementById("scene-elements-panel");
    var add = document.getElementById("ias-add-scene");
    if (!p || !add || add.parentNode !== p) return;
    var lab = document.getElementById("create-annotation-btn");
    var labBlock = lab && lab.closest(".content-block");
    var labH = labBlock && labBlock.previousElementSibling;
    var want = first ? add : labH;
    if (!want || want.parentNode !== p || box.nextSibling === want) return;
    p.insertBefore(box, want);
  }
  function visible() {
    var p = document.getElementById("scene-elements-panel");
    return !!(p && p.offsetParent !== null);
  }
  function render() {
    if (!visible() || !mount()) return;
    var gs = groups();
    var key = gs.map(function (g) { return g.name + g.objs.length; }).join("|");
    if (key === lastKey) return;
    lastKey = key;
    var total = gs.reduce(function (a, g) { return a + g.objs.length; }, 0);
    countEl.textContent = total ? "(" + total + ")" : "";
    placeBox(total > 0);
    var empty = box.querySelector(".ias-list-empty");
    if (empty) empty.hidden = gs.length > 0;
    listEl.textContent = "";
    gs.forEach(function (g) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ias-onstage-row";
      b.textContent = g.name;
      if (g.objs.length > 1) {
        var c = document.createElement("span");
        c.className = "ias-onstage-n";
        c.textContent = "× " + g.objs.length;
        b.appendChild(c);
      }
      b.title = g.objs.length > 1 ? "Select all " + g.objs.length + " on the stage" : "Select it on the stage";
      b.addEventListener("click", function () { selectGroup(g); });
      listEl.appendChild(b);
    });
  }
  var t = null;
  function soon() { clearTimeout(t); t = setTimeout(render, 300); }
  function init() {
    document.addEventListener("ias:navchange", soon);
    W.addEventListener("ias:change", soon);
    setInterval(function () { if (visible()) render(); }, 2000);
    soon();
  }
  IAS.onStage = { refresh: function () { lastKey = ""; render(); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }

/* ===== Scene › "Add to the scene" row (simplify pass 2026-12) ===== */
try {
// "Add a file…" opens the same file chooser (#asset-loader). "Something for scale ▾" opens the
// scale chips (built by ias-studio-tools.js into #ias-scale-slot). Open/closed is remembered.
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.sceneAdd) return;
  var KEY = "ias.simple.scene.scale";
  function set(open, remember) {
    var b = document.getElementById("ias-scale-toggle"), slot = document.getElementById("ias-scale-slot");
    if (!b || !slot) return false;
    b.setAttribute("aria-expanded", open ? "true" : "false");
    slot.hidden = !open;
    if (remember) try { localStorage.setItem(KEY, open ? "1" : "0"); } catch (e) {}
    return true;
  }
  function init() {
    var b = document.getElementById("ias-scale-toggle");
    if (!b) return;
    var open = false;
    try { open = localStorage.getItem(KEY) === "1"; } catch (e) {}
    set(open, false);
    b.addEventListener("click", function () { set(b.getAttribute("aria-expanded") !== "true", true); });
  }
  IAS.sceneAdd = { openScale: function (open) { return set(open !== false, true); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
} catch (e) { if (window.reportError) window.reportError(e); else setTimeout(function () { throw e; }); }
