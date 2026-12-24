// Switch to Camera Mode and the camera entity from the scene
document.addEventListener("keydown", (event) => {
  if (event.altKey && event.key === "c") {
    // Check for 'E' key press
    // Get the camera entity
    const cameras = document.querySelectorAll("[camera]");
    // Check if the camera entity exists
    if (cameras) {
      // Get the current 'active' state of the camera component
      let isActive = cameras[1].getAttribute("camera").active;
      // Toggle the 'active' state
      cameras[1].setAttribute("camera", "active", isActive ? "false" : "true");
      cameras[0].setAttribute("camera", "active", isActive ? "true" : "false");
    }
  }
});
/////////////////////////////
// Transform Controls ///////
////////////////////////////
// The editing camera's view survives "new Editor()" (called after every model
// load, label, panel switch). Without this it jumped back to (5, 5, 5), which in
// a template scene is often inside a model. A new project / template starts from
// what the reader camera shows instead.
window.__iasEditorView = null;
window.addEventListener("ias:change", (e) => {
  if (e && e.detail && e.detail.source === "template") window.__iasEditorView = null;
});
document.addEventListener("ias:project-loaded", () => { window.__iasEditorView = null; });
function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  if (t.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
}
// "Focus" in the stage toolbar (under Move / Rotate / Scale): frame + orbit around the selection.
function ensureFocusButton() {
  if (document.getElementById("focusIcon")) return;
  const group = document.querySelector(".transform-controls");
  if (!group) return;
  if (!document.getElementById("ias-focus-css")) {
    const st = document.createElement("style");
    st.id = "ias-focus-css";
    st.textContent =
      ".transform-icon.ias-focus-btn{height:auto;min-height:36px;padding:4px 0 3px;grid-template-rows:auto auto;gap:1px}" +
      ".transform-icon.ias-focus-btn svg{width:17px;height:17px}" +
      ".ias-focus-btn .ias-focus-label{font-size:9px;line-height:1;letter-spacing:.02em;pointer-events:none}";
    document.head.appendChild(st);
  }
  const b = document.createElement("button");
  b.type = "button";
  b.id = "focusIcon";
  b.className = "transform-icon ias-focus-btn";
  b.setAttribute("aria-label", "Focus on the selected object (F)");
  b.setAttribute("data-tip", "Focus: orbit around the selection (F, or double-click it)");
  b.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3.2"/>' +
    '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/></svg>' +
    '<span class="ias-focus-label">Focus</span>';
  group.appendChild(b);
}
class Editor {
constructor() {
  // Only one Editor may be live: tear down the previous instance so its
  // listeners, gizmos and helper scenes do not accumulate on every re-init.
  if (window.__activeEditor && window.__activeEditor !== this) {
    try {
      window.__activeEditor.destroy();
    } catch (e) {
      console.warn("Failed to destroy previous Editor:", e);
    }
  }
  window.__activeEditor = this;
  this.selectedEntities = [];
  this.sceneEl = document.querySelector("a-scene");
  this.scene = this.sceneEl.object3D;
  this.camera = null;
  this.cameraEl = null;
  this.entities = [];
  this.geometry = new THREE.SphereGeometry(2, 4, 2);
  this.material = new THREE.MeshBasicMaterial({
    color: 0xff0000,
    visible: false,
    side: THREE.FrontSide,
  });
  this.initEntities();
  this.createCamera();
  this.createHelper();
  // Initialize currentMode to 'translate'
  this.currentMode = "translate";
  // Track the previous transform mode
  this.previousTransformMode = "translate";
  // Add event listeners (now safe - checks for existence)
  this.addTooltipEventListeners();
  this.addTransformIconListeners();
  this.addAlignmentIconListeners();
  this.addColorPickerListener();
  
  this._onKeyDown = (event) => {
    if (event.key === "Delete") {
      this.deleteSelectedEntities();
    } else if (event.altKey && event.key === "r") {
      // rotate mode
      this.toggleTransformMode();
    } else if ((event.key === "f" || event.key === "F") && !event.altKey && !event.ctrlKey && !event.metaKey &&
        !isTypingTarget(event.target) && this.stageShown()) {
      // F: orbit around / frame the selection (everything placed when nothing is selected)
      event.preventDefault();
      this.focusSelection();
    } else if (event.altKey && event.key === "t") {
      // scale mode
      if (this.currentMode === "scale") {
        this.setTransformMode(this.previousTransformMode);
      } else {
        this.previousTransformMode = this.currentMode;
        this.setTransformMode("scale");
      }
    }
  };
  document.addEventListener("keydown", this._onKeyDown);
  
  // Safe delete button listener
  const deleteButton = document.getElementById("deleteButton");
  if (deleteButton) {
    this._onDeleteClick = () => {
      this.deleteSelectedEntities();
    };
    deleteButton.addEventListener("click", this._onDeleteClick);
  }
}
  destroy() {
    this._destroyed = true;
    document.removeEventListener("keydown", this._onKeyDown);
    const deleteButton = document.getElementById("deleteButton");
    if (deleteButton && this._onDeleteClick) {
      deleteButton.removeEventListener("click", this._onDeleteClick);
    }
    (this._iconListeners || []).forEach(([el, fn]) => {
      el.removeEventListener("click", fn);
    });
    this._iconListeners = [];
    if (this.viewport) {
      this.viewport.destroy();
      this.viewport = null;
    }
    if (this.sceneHelpers) {
      this.scene.remove(this.sceneHelpers);
      this.sceneHelpers = null;
    }
    if (this.geometry) this.geometry.dispose();
    if (this.material) this.material.dispose();
    if (window.__activeEditor === this) window.__activeEditor = null;
  }
  addTransformIconListeners() {
    this._iconListeners = [];
    ensureFocusButton();
    const focusBtn = document.getElementById("focusIcon");
    if (focusBtn) {
      const fn = () => this.focusSelection();
      focusBtn.addEventListener("click", fn);
      this._iconListeners.push([focusBtn, fn]);
    }
    [
      ["translateIcon", "translate"],
      ["rotateIcon", "rotate"],
      ["scaleIcon", "scale"],
    ].forEach(([id, mode]) => {
      const el = document.getElementById(id);
      if (!el) return;
      const fn = () => {
        this.setTransformMode(mode);
      };
      el.addEventListener("click", fn);
      this._iconListeners.push([el, fn]);
    });
  }
  addAlignmentIconListeners() {
  // Legacy method - alignment icons removed in new Annotations panel
  return;
}
  addColorPickerListener() {
  // Legacy method - color picker removed in new Annotations panel
  return;
}
  
  addTooltipEventListeners() {
  // These inputs no longer exist in the new Annotations panel
  // Keep method for backward compatibility but make it safe
  return;
}

updateSelectedTooltip() {
  // Legacy method - no longer used with new Annotations system
  return;
}

clearSelection() {
  this.selectedEntities = [];
  this.updateSelectionUI();
  this.viewport.updateTransform();
}

select(entity, add = false) {
  if (!add) {
    this.selectedEntities = [];
  }
  if (entity && !this.selectedEntities.includes(entity)) {
    this.selectedEntities.push(entity);
  }
  this.updateSelectionUI();
  this.viewport.updateTransform();
  // the orbit turns around what was just picked (its visual middle), not a spot far behind it
  if (!add && entity && this.selectedEntities.length === 1) this.orbitTo(entity, false);
}

// Glide the editor camera to orbit around `target` (frame: fit it in view).
orbitTo(target, frame, box) {
  const vc = this.viewport && this.viewport.editorControls;
  if (!vc || typeof vc.focus !== "function" || !target) return;
  // Camera mode (reader camera active, e.g. while recording a path): leave the editor camera alone
  if (this.sceneEl && this.sceneEl.camera && this.camera && this.sceneEl.camera !== this.camera) return;
  vc.focus(target, { frame: !!frame, box: box || null });
}

// F / Focus button / double-click: frame the selection; with nothing selected, all placed objects.
focusSelection() {
  const vc = this.viewport && this.viewport.editorControls;
  if (!vc || typeof vc.boundsOf !== "function") return;
  let list = this.selectedEntities.slice();
  if (!list.length) {
    list = this.entities.filter((o) => {
      const el = o && o.el;
      if (!el || !el.isConnected || el.classList.contains("myCam")) return false;
      if (el.hasAttribute("camera") || el.hasAttribute("light") || el.tagName === "A-SKY" || el.tagName === "A-GRID") return false;
      return el.hasAttribute("gltf-model") || el.hasAttribute("data-ias-primitive") || el.hasAttribute("data-ias-image") ||
        !!el.querySelector("[gaussian-splatting]");
    });
  }
  if (!list.length) {
    if (window.IAS && typeof IAS.toast === "function") IAS.toast("Select an object first (click it), then press F or Focus.", { timeout: 3500 });
    return;
  }
  let box = null;
  list.forEach((o) => {
    const b = vc.boundsOf(o);
    if (b) box = box ? box.union(b) : b;
  });
  this.orbitTo(list[0], true, box);
}

stageShown() {
  const c = this.sceneEl && this.sceneEl.canvas;
  if (!c || !c.isConnected) return false;
  const r = c.getBoundingClientRect();
  return r.width > 40 && r.height > 40 && c.offsetParent !== null;
}

updateSelectionUI() {
  // Legacy method - kept for compatibility
  // Annotations now managed separately
  return;
}
  
  toggleTransformMode() {
    if (this.viewport) {
      if (this.currentMode === "translate") {
        this.viewport.setTransformMode("rotate");
        this.currentMode = "rotate";
      } else {
        this.viewport.setTransformMode("translate");
        this.currentMode = "translate";
      }
    }
  }
  // Method to set a specific transform mode
  setTransformMode(mode) {
    if (this.viewport) {
      this.viewport.setTransformMode(mode);
      this.currentMode = mode; // Update the current mode
    }
  }
  deleteSelectedEntities() {
    if (this.selectedEntities.length > 0) {
      this.selectedEntities.forEach((ent) => {
        // Get the A-Frame entity associated with the selected Object3D
        const aframeEntity = ent.el;
        if (aframeEntity) {
          // Remove the A-Frame entity from the DOM
          aframeEntity.parentNode.removeChild(aframeEntity);
        }
        // Remove the entity from the entities array
        const index = this.entities.indexOf(ent);
        if (index !== -1) {
          this.entities.splice(index, 1);
        }
      });
      // Clear the selected entities
      this.clearSelection();
      console.log("Selected entities deleted.");
    } else {
      console.log("No entities selected to delete.");
    }
  }
  createCamera() {
    const existingCameras = document.querySelectorAll(".myCam");
    if (existingCameras.length >= 1) {
      const firstCamera = existingCameras[0];
      // remember where the user was looking (and orbiting around)
      try {
        const oc = firstCamera.getObject3D("camera");
        if (oc && oc.userData.iasCenter) {
          window.__iasEditorView = { pos: oc.position.clone(), quat: oc.quaternion.clone(), center: oc.userData.iasCenter.clone() };
        }
      } catch (e) {}
      // Detach transform controls from the old camera
      if (this.viewport && this.viewport.transformControls) {
        this.viewport.transformControls.detach();
      }
      firstCamera.parentNode.removeChild(firstCamera);
    }
    // Create the new camera entity
    this.cameraEl = document.createElement("a-entity");
    this.cameraEl.classList.add("myCam");
    this.cameraEl.setAttribute("camera", {
      far: 10000,
      fov: 75,
      near: 0.05,
      active: true,
    });
    this.cameraEl.addEventListener("loaded", () => {
      if (this._destroyed) return;
      this.camera = this.cameraEl.getObject3D("camera");
      this.initCamera();
      // Reinitialize transform controls for the new camera
      this.viewport = new Viewport(this);
    });
    this.sceneEl.appendChild(this.cameraEl);
  }
  createHelper() {
    this.sceneHelpers = new THREE.Scene();
    this.sceneHelpers.visible = true; //false;
    this.scene.add(this.sceneHelpers);
  }
  initCamera() {
    const v = window.__iasEditorView;
    this.startCenter = new THREE.Vector3();
    if (v) {
      this.camera.position.copy(v.pos);
      this.camera.quaternion.copy(v.quat);
      this.startCenter.copy(v.center);
    } else if (!this.startFromReaderCamera()) {
      this.camera.position.set(5, 5, 5);
      this.camera.lookAt(new THREE.Vector3());
    }
    this.camera.updateMatrixWorld();
  }
  // First view of a project: where the reader camera is, looking where it looks
  // (orbiting around a point a little ahead), not a fixed spot inside a model.
  startFromReaderCamera() {
    try {
      const el = document.querySelector("[scroll-animator]");
      const rc = el && el.object3D;
      if (!rc || !el.getAttribute("camera")) return false;
      rc.updateMatrixWorld(true);
      const pos = rc.getWorldPosition(new THREE.Vector3());
      const quat = rc.getWorldQuaternion(new THREE.Quaternion());
      if (!isFinite(pos.x) || pos.lengthSq() === 0) return false;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
      this.camera.position.copy(pos);
      this.camera.quaternion.copy(quat);
      this.startCenter.copy(pos).addScaledVector(fwd, 15);
      return true;
    } catch (e) {
      return false;
    }
  }
  initEntities() {
    this.scene.children.forEach((entity) => {
      if (entity.el) {
        // Exclude the grid entity from the list of selectable entities
        if (entity.el.tagName !== "A-SKY" && entity.el.tagName !== "A-GRID") {
          this.entities.push(entity);
        }
      }
    });
  }
  removeHelper(object) {}
  initEvents() {}
  selectById(id) {}
  createNewEntity(definition) {}
  addEntity(entity) {
    var entity = document.createElement("a-entity");
    //for (var attr in definition.components) {
    // entity.setAttribute(attr, definition.components[attr]);
    //}
    entity.setAttribute("geometry", "primitive:box");
    entity.setAttribute("material", "color:#f00");
    entity.setAttribute("position", "-5 2 0");
    this.sceneEl.appendChild(entity);
    this.entities.push(entity.object3D);
    return entity;
  }
  rodationYChange(y) {
    if (this.selectedEntities.length === 1) {
      this.selectedEntities[0].rotation.y = THREE.MathUtils.degToRad(y);
    }
  }
  rodationXChange(x) {
    if (this.selectedEntities.length === 1) {
      this.selectedEntities[0].rotation.x = THREE.MathUtils.degToRad(x);
      this.viewport.selectionBoxes[0].setFromObject(this.selectedEntities[0]).update();
    }
  }
  widthChange(size) {
    if (this.selectedEntities.length === 1) {
      this.selectedEntities[0].scale.set(
        size,
        this.selectedEntities[0].scale.y,
        this.selectedEntities[0].scale.z
      );
      this.viewport.selectionBoxes[0].setFromObject(this.selectedEntities[0]).update();
    }
  }
  heightChange(size) {
    if (this.selectedEntities.length === 1) {
      this.selectedEntities[0].scale.set(
        this.selectedEntities[0].scale.x,
        size,
        this.selectedEntities[0].scale.z
      );
      this.viewport.selectionBoxes[0].setFromObject(this.selectedEntities[0]).update();
    }
  }
}
class Viewport {
  constructor(editor) {
    this.editor = editor;
    this.canvasEl = document.querySelector(".a-canvas");
    this.camera = editor.camera;
    this.onDownPosition = new THREE.Vector2();
    this.onUpPosition = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.selectionBoxes = [];
    this.pivot = null;
    this.initialPivotPos = null;
    this.initialPivotQuat = null;
    this.initialPivotScale = null;
    this.initialStates = null;
    this.createEditorControls();
    this.createTransformControls();
    this.initEvent();
    this.watchStage();
  }
  // The canvas fills the window but the panels cover part of it; only the <a-scene> box (the
  // "3D stage") is seen. Shift the editing camera's projection centre to the middle of that box,
  // so what the camera orbits (and frames) is in the middle of the visible stage, not hidden
  // behind the left panel. Editing camera only: the reader camera and camera paths are untouched.
  watchStage() {
    // (deferred to the next frame: never part of a ResizeObserver loop)
    this._stageTick = () => {
      if (this._stageRaf) return;
      this._stageRaf = requestAnimationFrame(() => {
        this._stageRaf = 0;
        this.updateStageOffset();
      });
    };
    window.addEventListener("resize", this._stageTick);
    if (window.ResizeObserver) {
      this._stageRO = new ResizeObserver(this._stageTick);
      if (this.editor.sceneEl) this._stageRO.observe(this.editor.sceneEl);
      if (this.canvasEl) this._stageRO.observe(this.canvasEl);
    }
    this._stageTimer = setInterval(this._stageTick, 1000); // panels sliding without a resize
    this.updateStageOffset();
  }
  updateStageOffset() {
    const cam = this.camera, canvas = this.canvasEl, sc = this.editor && this.editor.sceneEl;
    if (!cam || !cam.isPerspectiveCamera || !canvas || !sc) return;
    const cr = canvas.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    const fw = cr.width, fh = cr.height;
    let dx = 0, dy = 0, fracW = 1, fracH = 1;
    if (fw > 10 && fh > 10 && sr.width > 10 && sr.height > 10) {
      dx = sr.left + sr.width / 2 - (cr.left + fw / 2);
      dy = sr.top + sr.height / 2 - (cr.top + fh / 2);
      fracW = Math.min(1, sr.width / fw);
      fracH = Math.min(1, sr.height / fh);
    }
    if (this.editorControls) this.editorControls.viewFrac = { w: fracW, h: fracH };
    const key = [fw, fh, dx, dy].map((v) => Math.round(v)).join(",");
    if (key === this._stageKey) return;
    this._stageKey = key;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
      if (cam.view && cam.view.enabled) cam.clearViewOffset();
    } else {
      cam.setViewOffset(fw, fh, -dx, -dy, fw, fh);
    }
    if (window.IAS_PERF && IAS_PERF.poke) IAS_PERF.poke();
  }
  setTransformMode(mode) {
    if (this.transformControls) {
      this.transformControls.setMode(mode);
    }
  }
  initEvent() {
    const handleLeftClick = (event) => {
      if (this.onDownPosition.distanceTo(this.onUpPosition) === 0) {
        const intersects = this.getIntersects(
          this.onUpPosition,
          this.editor.entities
        );
        if (intersects.length > 0) {
          let object = intersects[0].object;
          while (object && !object.el) {
            object = object.parent;
          }
          // A-Frame tags every mesh of a loaded model with its entity (obj.el): select the entity
          // itself, not the one sub-mesh that was hit (moving that was never saved, and the
          // orbit would turn around one part of the model)
          if (object && object.el && object.el.object3D) object = object.el.object3D;
          // Part of a group (templates/api.js addGroup)? Alt+click picks the
          // group; a plain click picks the part and offers the group.
          let group = null;
          if (object && object.el && object.el.parentElement && object.el.parentElement.closest) {
            group = object.el.parentElement.closest('[data-ias-primitive="group"]');
          }
          if (group && group.object3D && event.altKey) {
            object = group.object3D;
            group = null;
          }
          if (object && object.el) {
            if (group && group.object3D && !event.shiftKey && window.IAS && typeof IAS.toast === "function" &&
                this._lastGroupHint !== object) {
              this._lastGroupHint = object;
              const gObj = group.object3D;
              const gName = group.getAttribute("data-ias-name") || group.id || "group";
              IAS.toast("Part of group “" + gName + "” (Alt+click selects the group).", {
                timeout: 5000,
                action: { label: "Select group", onClick: () => this.editor.select(gObj) },
              });
            }
            if (event.shiftKey) {
              if (this.editor.selectedEntities.includes(object)) {
                this.editor.selectedEntities = this.editor.selectedEntities.filter(
                  (ent) => ent !== object
                );
              } else {
                this.editor.select(object, true);
              }
            } else {
              this.editor.select(object);
            }
          }
        } else {
          if (!event.shiftKey) {
            this.editor.clearSelection();
          }
        }
      }
    };
    const onStartEvent = (event) => {
      if (!event.changedTouches) {
        const array = this.getMousePosition(
          this.canvasEl,
          event.clientX,
          event.clientY
        );
        this.onDownPosition.fromArray(array);
      } else {
        const touch = event.changedTouches[0];
        const array = this.getMousePosition(
          this.canvasEl,
          touch.clientX,
          touch.clientY
        );
        this.onDownPosition.fromArray(array);
      }
      document.addEventListener(ENDEVENT, onEndEvent, false);
    };
    const onEndEvent = (event) => {
      if (!event.changedTouches) {
        const array = this.getMousePosition(
          this.canvasEl,
          event.clientX,
          event.clientY
        );
        this.onUpPosition.fromArray(array);
      } else {
        const touch = event.changedTouches[0];
        const array = this.getMousePosition(
          this.canvasEl,
          touch.clientX,
          touch.clientY
        );
        this.onUpPosition.fromArray(array);
      }
      if (event.button === 0) {
        handleLeftClick(event);
      }
      document.removeEventListener(ENDEVENT, onEndEvent, false);
    };
    this._onStartEvent = onStartEvent;
    this._onEndEvent = onEndEvent;
    this.canvasEl.addEventListener(STARTEVENT, onStartEvent, false);
    // Double-click an object: select it and frame it (the orbit then turns around it)
    this._onDblClick = (event) => {
      if (this.transformControls && this.transformControls.dragging) return;
      const pos = this.getMousePosition(this.canvasEl, event.clientX, event.clientY);
      const hits = this.getIntersects(new THREE.Vector2(pos[0], pos[1]));
      if (!hits.length) return;
      let object = hits[0].object;
      while (object && !object.el) object = object.parent;
      if (!object || !object.el) return;
      if (object.el.object3D) object = object.el.object3D; // the entity, not one sub-mesh
      if (!this.editor.selectedEntities.includes(object) || this.editor.selectedEntities.length !== 1) {
        this.editor.selectedEntities = [object];
        this.editor.updateSelectionUI();
        this.updateTransform();
      }
      this.editor.orbitTo(object, true);
    };
    this.canvasEl.addEventListener("dblclick", this._onDblClick, false);
  }
  destroy() {
    if (this._stageTick) window.removeEventListener("resize", this._stageTick);
    if (this._stageRO) this._stageRO.disconnect();
    if (this._stageTimer) clearInterval(this._stageTimer);
    if (this._stageRaf) cancelAnimationFrame(this._stageRaf);
    if (this.camera && this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
    if (this.canvasEl && this._onStartEvent) {
      this.canvasEl.removeEventListener(STARTEVENT, this._onStartEvent, false);
    }
    if (this._onEndEvent) {
      document.removeEventListener(ENDEVENT, this._onEndEvent, false);
    }
    if (this.canvasEl && this._onDblClick) {
      this.canvasEl.removeEventListener("dblclick", this._onDblClick, false);
    }
    this.selectionBoxes.forEach((box) => {
      this.editor.scene.remove(box);
      if (box.geometry) box.geometry.dispose();
      if (box.material) box.material.dispose();
    });
    this.selectionBoxes = [];
    if (this.pivot) {
      this.editor.scene.remove(this.pivot);
      this.pivot = null;
    }
    if (this.transformControls) {
      this.transformControls.detach();
      this.editor.scene.remove(this.transformControls);
      this.transformControls.dispose();
    }
    if (this.editorControls && this.editorControls.dispose) {
      this.editorControls.dispose();
    }
  }
  updateTransform() {
    this.transformControls.detach();
    // Remove old selection boxes
    this.selectionBoxes.forEach((box) => {
      this.editor.scene.remove(box);
    });
    this.selectionBoxes = [];
    if (this.pivot) {
      this.editor.scene.remove(this.pivot);
      this.pivot = null;
    }
    const selected = this.editor.selectedEntities;
    if (selected.length === 0) {
      this.transformControls.visible = false;
      return;
    }
    this.transformControls.visible = true;
    if (selected.length === 1) {
      const entity = selected[0];
      if (entity.el && entity.el.tagName !== "A-SKY") {
        const box = new THREE.BoxHelper(entity, 0x1faaf2);
        box.material.depthTest = false;
        box.material.transparent = true;
        this.editor.scene.add(box);
        this.selectionBoxes.push(box);
        box.setFromObject(entity).update();
        this.transformControls.attach(entity);
      }
    } else {
      // Multiple selection
      this.pivot = new THREE.Object3D();
      this.editor.scene.add(this.pivot);
      // Compute average position
      const avgPos = new THREE.Vector3();
      selected.forEach((ent) => {
        avgPos.add(ent.position);
      });
      avgPos.divideScalar(selected.length);
      this.pivot.position.copy(avgPos);
      this.pivot.quaternion.copy(new THREE.Quaternion());
      this.pivot.scale.set(1, 1, 1);
      this.transformControls.attach(this.pivot);
      // Create selection boxes for each
      selected.forEach((ent) => {
        if (ent.el && ent.el.tagName !== "A-SKY") {
          const box = new THREE.BoxHelper(ent, 0x1faaf2);
          box.material.depthTest = false;
          box.material.transparent = true;
          this.editor.scene.add(box);
          this.selectionBoxes.push(box);
          box.setFromObject(ent).update();
        }
      });
    }
  }
  createEditorControls() {
    //canvas zoom & drag
    this.editorControls = new THREE.EditorControls(this.camera, this.canvasEl);
    if (this.editor.startCenter) this.editorControls.center.copy(this.editor.startCenter);
    this.camera.userData.iasCenter = this.editorControls.center; // read when the camera is replaced
  }
  createTransformControls() {
    this.transformControls = new TransformControls(this.camera, this.canvasEl);
    this.transformControls.size = 0.75;
    this.transformControls.addEventListener("objectChange", (evt) => {
      const object = this.transformControls.object;
      if (!object) {
        return;
      }
      const selected = this.editor.selectedEntities;
      if (object === this.pivot) {
        // Multi-object transformation
        const deltaPosition = this.pivot.position.clone().sub(this.initialPivotPos);
        const deltaQuaternion = this.pivot.quaternion.clone().multiply(this.initialPivotQuat.clone().invert());
        const deltaScale = this.pivot.scale.clone().divide(this.initialPivotScale);
        for (let i = 0; i < selected.length; i++) {
          const ent = selected[i];
          const init = this.initialStates[i];
          const relPos = init.position.clone().sub(this.initialPivotPos);
          relPos.applyQuaternion(deltaQuaternion);
          relPos.multiply(deltaScale);
          ent.position.copy(this.initialPivotPos).add(deltaPosition).add(relPos);
          ent.quaternion.copy(deltaQuaternion).multiply(init.quaternion).normalize();
          ent.scale.copy(init.scale).multiply(deltaScale);
          // (Splat containers used to send objectPositionUpdate / objectRotationUpdate here; the
          // listener in index.html copied the container's transform onto its child splat, which
          // sits INSIDE the container, so a splat moved and turned twice as far as its handles
          // and jumped back after a reload. The child now only carries the ias-pivot offset.)
          this.selectionBoxes[i].setFromObject(ent).update();
        }
      } else {
        // Single object (no splat events any more: see the multi-object branch above)
        this.selectionBoxes[0].setFromObject(object).update();
      }
    });
    this.transformControls.addEventListener("mouseDown", () => {
      this.editorControls.enabled = false;
      const selected = this.editor.selectedEntities;
      if (selected.length > 1 && this.pivot) {
        this.initialPivotPos = this.pivot.position.clone();
        this.initialPivotQuat = this.pivot.quaternion.clone();
        this.initialPivotScale = this.pivot.scale.clone();
        this.initialStates = selected.map((ent) => ({
          position: ent.position.clone(),
          quaternion: ent.quaternion.clone(),
          scale: ent.scale.clone(),
        }));
      }
    });
    this.transformControls.addEventListener("mouseUp", () => {
      this.editorControls.enabled = true;
      this.initialStates = null;
    });
    this.editor.scene.add(this.transformControls);
  }
  getMousePosition(dom, x, y) {
    const rect = dom.getBoundingClientRect();
    return [(x - rect.left) / rect.width, (y - rect.top) / rect.height];
  }
  getIntersects(point) {
    this.mouse.set(point.x * 2 - 1, -(point.y * 2) + 1);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    return this.raycaster.intersectObjects(this.editor.entities, true);
  }
  setRotation() {
    const object = this.transformControls.object;
    //object.rotation.y = THREE.MathUtils.degToRad( 90 );
    window.obj = object;
  }
}
THREE.Box3.prototype.expandByObject = (function () {
  // Computes the world-axis-aligned bounding box of an object (including its children),
  // accounting for both the object's, and children's, world transforms
  var scope, i, l;
  var v1 = new THREE.Vector3();
  function traverse(node) {
    var geometry = node.geometry;
    // splat quads (gaussian-splat-viewer.js) and invisible pick boxes are not what the author sees;
    // a splat's visual box comes from its data (IAS.pivot.worldBounds)
    if (geometry !== undefined && node.userData && node.userData.iasSplat) {
      var sb = window.IAS && IAS.pivot && IAS.pivot.worldBounds ? IAS.pivot.worldBounds(node.parent) : null;
      if (sb) scope.union(sb);
      return;
    }
    if (geometry !== undefined && node.material && node.material.visible === false) return;
    if (geometry !== undefined) {
      if (geometry.isGeometry) {
        var vertices = geometry.vertices;
        for (i = 0, l = vertices.length; i < l; i++) {
          v1.copy(vertices[i]);
          v1.applyMatrix4(node.matrixWorld);
          if (isNaN(v1.x) || isNaN(v1.y) || isNaN(v1.z)) {
            continue;
          }
          scope.expandByPoint(v1);
        }
      } else if (geometry.isBufferGeometry) {
        var attribute = geometry.attributes.position;
        if (attribute !== undefined) {
          for (i = 0, l = attribute.count; i < l; i++) {
            v1.fromBufferAttribute(attribute, i).applyMatrix4(node.matrixWorld);
            if (isNaN(v1.x) || isNaN(v1.y) || isNaN(v1.z)) {
              continue;
            }
            scope.expandByPoint(v1);
          }
        }
      }
    }
  }
  return function expandByObject(object) {
    scope = this;
    object.updateMatrixWorld(true);
    object.traverse(traverse);
    return this;
  };
})();
/**
 * @author qiao / https://github.com/qiao
 * @author mrdoob / http://mrdoob.com
 * @author alteredq / http://alteredqualia.com/
 * @author WestLangley / http://github.com/WestLangley
 */
THREE.EditorControls = function (_object, domElement) {
  domElement = domElement !== undefined ? domElement : document;
  // API
  this.enabled = true;
  this.center = new THREE.Vector3();
  this.panSpeed = 0.001;
  this.zoomSpeed = 0.1;
  this.rotationSpeed = 0.005;
  var object = _object;
  // internals
  var scope = this;
  var vector = new THREE.Vector3();
  var delta = new THREE.Vector3();
  var box = new THREE.Box3();
  var STATE = { NONE: -1, ROTATE: 0, ZOOM: 1, PAN: 2 };
  var state = STATE.NONE;
  var center = this.center;
  var normalMatrix = new THREE.Matrix3();
  var pointer = new THREE.Vector2();
  var pointerOld = new THREE.Vector2();
  var spherical = new THREE.Spherical();
  var sphere = new THREE.Sphere();
  this.isOrthographic = false;
  this.rotationEnabled = true;
  this.setCamera = function (_object) {
    object = _object;
    if (object.type === "OrthographicCamera") {
      this.rotationEnabled = false;
      this.isOrthographic = true;
    } else {
      this.rotationEnabled = true;
      this.isOrthographic = false;
    }
  };
  this.setCamera(_object);
  // events
  var changeEvent = { type: "change" };
  // Orbit around an object: the orbit centre moves to the middle of the object's VISUAL box
  // (IAS.pivot.worldBounds: splats measured from their data, not their 5 m pick box) and the
  // camera glides there (~0.45 s), staying on its side of the object.
  //   opts.frame: true -> distance that fits the whole object (F, Focus button, double-click);
  //   otherwise (selecting) the distance is kept unless the object would not fit or is far away.
  //   opts.instant: no animation.
  // (It used to jump to the object's own +z side, aim at its origin and orbit its box centre,
  // so a splat whose data sits off its origin swung across the screen while orbiting.)
  var anim = null;
  this.stopFocus = function () {
    if (anim) cancelAnimationFrame(anim);
    anim = null;
  };
  this.boundsOf = function (target) {
    var obj = target && (target.object3D || target);
    if (!obj) return null;
    var wb = window.IAS && IAS.pivot && IAS.pivot.worldBounds ? IAS.pivot.worldBounds(obj) : null;
    if (!wb) {
      box.setFromObject(obj);
      if (!box.isEmpty() && isFinite(box.min.x) && isFinite(box.max.x)) wb = box.clone();
    }
    return wb;
  };
  this.focus = function (target, opts) {
    opts = opts || {};
    var obj = target && (target.object3D || target);
    if (!obj) return;
    var wb = opts.box || this.boundsOf(obj);
    var tc = new THREE.Vector3();
    var radius;
    if (wb) {
      wb.getCenter(tc);
      radius = Math.max(0.05, wb.getBoundingSphere(sphere).radius);
    } else {
      // a group without geometry, a light, a splat still loading…
      obj.updateMatrixWorld(true);
      tc.setFromMatrixPosition(obj.matrixWorld);
      radius = 0.5;
    }
    var fit = radius * 1.2;
    if (!this.isOrthographic && object.fov) {
      // only the visible stage counts (panels cover part of the canvas: Viewport.updateStageOffset)
      var vfr = this.viewFrac || { w: 1, h: 1 };
      var tv = Math.tan(THREE.MathUtils.degToRad(object.fov) / 2);
      var vf = Math.atan(tv * vfr.h);
      var hf = Math.atan(tv * (object.aspect || 1) * vfr.w);
      fit = (radius * 1.1) / Math.sin(Math.min(vf, hf));
    }
    var p0 = object.position.clone();
    var c0 = center.clone();
    var d0 = Math.max(1e-3, p0.distanceTo(c0));
    var cur = p0.distanceTo(tc);
    var dist = opts.frame ? fit : Math.min(Math.max(cur, fit), fit * 2.5);
    var dir0 = p0.clone().sub(c0).divideScalar(d0);
    var dirF = p0.clone().sub(tc);
    if (dirF.lengthSq() < 1e-8) dirF.copy(dir0);
    dirF.normalize();
    // stay a little above the object's middle rather than level with or under it
    if (dirF.y < 0.15) {
      dirF.y = 0.15;
      dirF.normalize();
    }
    this.stopFocus();
    var reduce = false;
    try {
      reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {}
    var ms = opts.instant || reduce ? 0 : 450;
    var t0 = performance.now();
    var C = new THREE.Vector3(), D = new THREE.Vector3();
    var step = function () {
      var t = ms ? Math.min(1, (performance.now() - t0) / ms) : 1;
      var k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in-out
      C.copy(c0).lerp(tc, k);
      D.copy(dir0).lerp(dirF, k);
      if (D.lengthSq() < 1e-8) D.copy(dirF);
      D.normalize();
      object.position.copy(C).addScaledVector(D, d0 + (dist - d0) * k);
      object.lookAt(C);
      center.copy(C);
      if (window.IAS_PERF && IAS_PERF.poke) IAS_PERF.poke(); // the editor may idle-throttle frames
      scope.dispatchEvent(changeEvent);
      anim = t < 1 ? requestAnimationFrame(step) : null;
    };
    step();
  };
  this.pan = function (delta) {
    var distance;
    if (this.isOrthographic) {
      distance = Math.abs(object.right);
    } else {
      distance = object.position.distanceTo(center);
    }
    delta.multiplyScalar(distance * scope.panSpeed);
    delta.applyMatrix3(normalMatrix.getNormalMatrix(object.matrix));
    object.position.add(delta);
    center.add(delta);
  };
  var ratio = 1;
  this.setAspectRatio = function (_ratio) {
    ratio = _ratio;
  };
  this.zoom = function (delta) {
    var distance = object.position.distanceTo(center);
    delta.multiplyScalar(distance * scope.zoomSpeed);
    if (delta.length() > distance) return;
    delta.applyMatrix3(normalMatrix.getNormalMatrix(object.matrix));
    if (this.isOrthographic) {
      // Change FOV for ortho.
      let factor = 1;
      if (delta.x + delta.y + delta.z < 0) {
        factor = -1;
      }
      delta = distance * scope.zoomSpeed * factor;
      object.left -= delta * ratio;
      object.bottom -= delta;
      object.right += delta * ratio;
      object.top += delta;
      if (object.left >= -0.0001) {
        return;
      }
      object.updateProjectionMatrix();
    } else {
      object.position.add(delta);
    }
  };
  this.rotate = function (delta) {
    if (!this.rotationEnabled) {
      return;
    }
    vector.copy(object.position).sub(center);
    spherical.setFromVector3(vector);
    spherical.theta += delta.x;
    spherical.phi += delta.y;
    spherical.makeSafe();
    vector.setFromSpherical(spherical);
    object.position.copy(center).add(vector);
    object.lookAt(center);
  };
  // mouse
  function onMouseDown(event) {
    if (scope.enabled === false) return;
    scope.stopFocus();
    if (event.button === 0) {
      state = STATE.ROTATE;
    } else if (event.button === 1) {
      state = STATE.ZOOM;
    } else if (event.button === 2) {
      state = STATE.PAN;
    }
    pointerOld.set(event.clientX, event.clientY);
    domElement.addEventListener("mousemove", onMouseMove, false);
    domElement.addEventListener("mouseup", onMouseUp, false);
    domElement.addEventListener("mouseout", onMouseUp, false);
    domElement.addEventListener("dblclick", onMouseUp, false);
  }
  function onMouseMove(event) {
    if (scope.enabled === false) return;
    pointer.set(event.clientX, event.clientY);
    var movementX = pointer.x - pointerOld.x;
    var movementY = pointer.y - pointerOld.y;
    if (state === STATE.ROTATE) {
      scope.rotate(
        delta.set(
          -movementX * scope.rotationSpeed,
          -movementY * scope.rotationSpeed,
          0
        )
      );
    } else if (state === STATE.ZOOM) {
      scope.zoom(delta.set(0, 0, movementY));
    } else if (state === STATE.PAN) {
      scope.pan(delta.set(-movementX, movementY, 0));
    }
    pointerOld.set(event.clientX, event.clientY);
  }
  function onMouseUp(event) {
    domElement.removeEventListener("mousemove", onMouseMove, false);
    domElement.removeEventListener("mouseup", onMouseUp, false);
    domElement.removeEventListener("mouseout", onMouseUp, false);
    domElement.removeEventListener("dblclick", onMouseUp, false);
    state = STATE.NONE;
  }
  function onMouseWheel(event) {
    event.preventDefault();
    scope.stopFocus();
    // Normalize deltaY due to https://bugzilla.mozilla.org/show_bug.cgi?id=1392460
    scope.zoom(delta.set(0, 0, event.deltaY > 0 ? 1 : -1));
  }
  function contextmenu(event) {
    event.preventDefault();
  }
  this.dispose = function () {
    scope.stopFocus();
    domElement.removeEventListener("contextmenu", contextmenu, false);
    domElement.removeEventListener("mousedown", onMouseDown, false);
    domElement.removeEventListener("wheel", onMouseWheel, false);
    domElement.removeEventListener("mousemove", onMouseMove, false);
    domElement.removeEventListener("mouseup", onMouseUp, false);
    domElement.removeEventListener("mouseout", onMouseUp, false);
    domElement.removeEventListener("dblclick", onMouseUp, false);
    domElement.removeEventListener("touchstart", touchStart, false);
    domElement.removeEventListener("touchmove", touchMove, false);
  };
  domElement.addEventListener("contextmenu", contextmenu, false);
  domElement.addEventListener("mousedown", onMouseDown, false);
  domElement.addEventListener("wheel", onMouseWheel, { passive: false });
  // touch
  var touches = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  var prevTouches = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  var prevDistance = null;
  function touchStart(event) {
    if (scope.enabled === false) return;
    scope.stopFocus();
    switch (event.touches.length) {
      case 1:
        touches[0].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        touches[1].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        break;
      case 2:
        touches[0].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        touches[1].set(event.touches[1].pageX, event.touches[1].pageY, 0);
        prevDistance = touches[0].distanceTo(touches[1]);
        break;
    }
    prevTouches[0].copy(touches[0]);
    prevTouches[1].copy(touches[1]);
  }
  function touchMove(event) {
    if (scope.enabled === false) return;
    event.preventDefault();
    event.stopPropagation();
    function getClosest(touch, touches) {
      var closest = touches[0];
      for (var i in touches) {
        if (closest.distanceTo(touch) > touches[i].distanceTo(touch))
          closest = touches[i];
      }
      return closest;
    }
    switch (event.touches.length) {
      case 1:
        touches[0].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        touches[1].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        scope.rotate(
          touches[0]
            .sub(getClosest(touches[0], prevTouches))
            .multiplyScalar(-scope.rotationSpeed)
        );
        break;
      case 2:
        touches[0].set(event.touches[0].pageX, event.touches[0].pageY, 0);
        touches[1].set(event.touches[1].pageX, event.touches[1].pageY, 0);
        var distance = touches[0].distanceTo(touches[1]);
        scope.zoom(delta.set(0, 0, prevDistance - distance));
        prevDistance = distance;
        var offset0 = touches[0]
          .clone()
          .sub(getClosest(touches[0], prevTouches));
        var offset1 = touches[1]
          .clone()
          .sub(getClosest(touches[1], prevTouches));
        offset0.x = -offset0.x;
        offset1.x = -offset1.x;
        scope.pan(offset0.add(offset1).multiplyScalar(0.5));
        break;
    }
    prevTouches[0].copy(touches[0]);
    prevTouches[1].copy(touches[1]);
  }
  domElement.addEventListener("touchstart", touchStart, false);
  domElement.addEventListener("touchmove", touchMove, false);
};
THREE.EditorControls.prototype = Object.create(THREE.EventDispatcher.prototype);
THREE.EditorControls.prototype.constructor = THREE.EditorControls;
const _raycaster = new THREE.Raycaster();
const _tempVector = new THREE.Vector3();
const _tempVector2 = new THREE.Vector3();
const _tempQuaternion = new THREE.Quaternion();
const _unit = {
  X: new THREE.Vector3(1, 0, 0),
  Y: new THREE.Vector3(0, 1, 0),
  Z: new THREE.Vector3(0, 0, 1),
};
const _changeEvent = { type: "change" };
const _mouseDownEvent = { type: "mouseDown" };
const _mouseUpEvent = { type: "mouseUp", mode: null };
const _objectChangeEvent = { type: "objectChange" };
class TransformControls extends THREE.Object3D {
  constructor(camera, domElement) {
    super();
    if (domElement === undefined) {
      console.warn(
        'THREE.TransformControls: The second parameter "domElement" is now mandatory.'
      );
      domElement = document;
    }
    this.visible = false;
    this.domElement = domElement;
    this.domElement.style.touchAction = "none"; // disable touch scroll
    const _gizmo = new TransformControlsGizmo();
    this._gizmo = _gizmo;
    this.add(_gizmo);
    const _plane = new TransformControlsPlane();
    this._plane = _plane;
    this.add(_plane);
    const scope = this;
    // Defined getter, setter and store for a property
    function defineProperty(propName, defaultValue) {
      let propValue = defaultValue;
      Object.defineProperty(scope, propName, {
        get: function () {
          return propValue !== undefined ? propValue : defaultValue;
        },
        set: function (value) {
          if (propValue !== value) {
            propValue = value;
            _plane[propName] = value;
            _gizmo[propName] = value;
            scope.dispatchEvent({ type: propName + "-changed", value: value });
            scope.dispatchEvent(_changeEvent);
          }
        },
      });
      scope[propName] = defaultValue;
      _plane[propName] = defaultValue;
      _gizmo[propName] = defaultValue;
    }
    // Define properties with getters/setter
    // Setting the defined property will automatically trigger change event
    // Defined properties are passed down to gizmo and plane
    defineProperty("camera", camera);
    defineProperty("object", undefined);
    defineProperty("enabled", true);
    defineProperty("axis", null);
    defineProperty("mode", "translate");
    defineProperty("translationSnap", null);
    defineProperty("rotationSnap", null);
    defineProperty("scaleSnap", null);
    defineProperty("space", "world");
    defineProperty("size", 1);
    defineProperty("dragging", false);
    defineProperty("showX", true);
    defineProperty("showY", true);
    defineProperty("showZ", true);
    // Reusable utility variables
    const worldPosition = new THREE.Vector3();
    const worldPositionStart = new THREE.Vector3();
    const worldQuaternion = new THREE.Quaternion();
    const worldQuaternionStart = new THREE.Quaternion();
    const cameraPosition = new THREE.Vector3();
    const cameraQuaternion = new THREE.Quaternion();
    const pointStart = new THREE.Vector3();
    const pointEnd = new THREE.Vector3();
    const rotationAxis = new THREE.Vector3();
    const rotationAngle = 0;
    const eye = new THREE.Vector3();
    // TODO: remove properties unused in plane and gizmo
    defineProperty("worldPosition", worldPosition);
    defineProperty("worldPositionStart", worldPositionStart);
    defineProperty("worldQuaternion", worldQuaternion);
    defineProperty("worldQuaternionStart", worldQuaternionStart);
    defineProperty("cameraPosition", cameraPosition);
    defineProperty("cameraQuaternion", cameraQuaternion);
    defineProperty("pointStart", pointStart);
    defineProperty("pointEnd", pointEnd);
    defineProperty("rotationAxis", rotationAxis);
    defineProperty("rotationAngle", rotationAngle);
    defineProperty("eye", eye);
    this._offset = new THREE.Vector3();
    this._startNorm = new THREE.Vector3();
    this._endNorm = new THREE.Vector3();
    this._cameraScale = new THREE.Vector3();
    this._parentPosition = new THREE.Vector3();
    this._parentQuaternion = new THREE.Quaternion();
    this._parentQuaternionInv = new THREE.Quaternion();
    this._parentScale = new THREE.Vector3();
    this._worldScaleStart = new THREE.Vector3();
    this._worldQuaternionInv = new THREE.Quaternion();
    this._worldScale = new THREE.Vector3();
    this._positionStart = new THREE.Vector3();
    this._quaternionStart = new THREE.Quaternion();
    this._scaleStart = new THREE.Vector3();
    this._getPointer = getPointer.bind(this);
    this._onPointerDown = onPointerDown.bind(this);
    this._onPointerHover = onPointerHover.bind(this);
    this._onPointerMove = onPointerMove.bind(this);
    this._onPointerUp = onPointerUp.bind(this);
    this.domElement.addEventListener("pointerdown", this._onPointerDown);
    this.domElement.addEventListener("pointermove", this._onPointerHover);
    this.domElement.addEventListener("pointerup", this._onPointerUp);
  }
  // updateMatrixWorld updates key transformation variables
  updateMatrixWorld() {
    if (this.object !== undefined && this.object.parent === null) {
      // The selected entity was removed (a project or template loaded, deleted elsewhere):
      // let go quietly instead of logging an error every frame until the editor is rebuilt.
      this.detach();
      setTimeout(() => {
        const ed = window.__activeEditor;
        if (ed && ed.viewport && ed.viewport.transformControls === this) {
          ed.selectedEntities = ed.selectedEntities.filter((o) => o && o.parent);
          ed.viewport.updateTransform();
        }
      }, 0);
    }
    if (this.object !== undefined) {
      this.object.updateMatrixWorld();
      if (this.object.parent === null) {
        console.error(
          "TransformControls: The attached 3D object must be a part of the scene graph."
        );
      } else {
        this.object.parent.matrixWorld.decompose(
          this._parentPosition,
          this._parentQuaternion,
          this._parentScale
        );
      }
      this.object.matrixWorld.decompose(
        this.worldPosition,
        this.worldQuaternion,
        this._worldScale
      );
      this._parentQuaternionInv.copy(this._parentQuaternion).invert();
      this._worldQuaternionInv.copy(this.worldQuaternion).invert();
    }
    this.camera.updateMatrixWorld();
    this.camera.matrixWorld.decompose(
      this.cameraPosition,
      this.cameraQuaternion,
      this._cameraScale
    );
    this.eye.copy(this.cameraPosition).sub(this.worldPosition).normalize();
    super.updateMatrixWorld(this);
  }
  pointerHover(pointer) {
    if (this.object === undefined || this.dragging === true) return;
    _raycaster.setFromCamera(pointer, this.camera);
    const intersect = intersectObjectWithRay(
      this._gizmo.picker[this.mode],
      _raycaster
    );
    if (intersect) {
      this.axis = intersect.object.name;
    } else {
      this.axis = null;
    }
  }
  pointerDown(pointer) {
    if (
      this.object === undefined ||
      this.dragging === true ||
      pointer.button !== 0
    )
      return;
    if (this.axis !== null) {
      _raycaster.setFromCamera(pointer, this.camera);
      const planeIntersect = intersectObjectWithRay(
        this._plane,
        _raycaster,
        true
      );
      if (planeIntersect) {
        let space = this.space;
        if (this.mode === "scale") {
          space = "local";
        } else if (
          this.axis === "E" ||
          this.axis === "XYZE" ||
          this.axis === "XYZ"
        ) {
          space = "world";
        }
        if (space === "local" && this.mode === "rotate") {
          const snap = this.rotationSnap;
          if (this.axis === "X" && snap)
            this.object.rotation.x =
              Math.round(this.object.rotation.x / snap) * snap;
          if (this.axis === "Y" && snap)
            this.object.rotation.y =
              Math.round(this.object.rotation.y / snap) * snap;
          if (this.axis === "Z" && snap)
            this.object.rotation.z =
              Math.round(this.object.rotation.z / snap) * snap;
        }
        this.object.updateMatrixWorld();
        this.object.parent.updateMatrixWorld();
        this._positionStart.copy(this.object.position);
        this._quaternionStart.copy(this.object.quaternion);
        this._scaleStart.copy(this.object.scale);
        this.object.matrixWorld.decompose(
          this.worldPositionStart,
          this.worldQuaternionStart,
          this._worldScaleStart
        );
        this.pointStart.copy(planeIntersect.point).sub(this.worldPositionStart);
      }
      this.dragging = true;
      _mouseDownEvent.mode = this.mode;
      this.dispatchEvent(_mouseDownEvent);
    }
  }
  pointerMove(pointer) {
    const axis = this.axis;
    const mode = this.mode;
    const object = this.object;
    let space = this.space;
    if (mode === "scale") {
      space = "local";
    } else if (axis === "E" || axis === "XYZE" || axis === "XYZ") {
      space = "world";
    }
    if (
      object === undefined ||
      axis === null ||
      this.dragging === false ||
      pointer.button !== -1
    )
      return;
    _raycaster.setFromCamera(pointer, this.camera);
    const planeIntersect = intersectObjectWithRay(
      this._plane,
      _raycaster,
      true
    );
    if (!planeIntersect) return;
    this.pointEnd.copy(planeIntersect.point).sub(this.worldPositionStart);
    if (mode === "translate") {
      // Apply translate
      this._offset.copy(this.pointEnd).sub(this.pointStart);
      if (space === "local" && axis !== "XYZ") {
        this._offset.applyQuaternion(this._worldQuaternionInv);
      }
      if (axis.indexOf("X") === -1) this._offset.x = 0;
      if (axis.indexOf("Y") === -1) this._offset.y = 0;
      if (axis.indexOf("Z") === -1) this._offset.z = 0;
      if (space === "local" && axis !== "XYZ") {
        this._offset
          .applyQuaternion(this._quaternionStart)
          .divide(this._parentScale);
      } else {
        this._offset
          .applyQuaternion(this._parentQuaternionInv)
          .divide(this._parentScale);
      }
      object.position.copy(this._offset).add(this._positionStart);
      // Apply translation snap
      if (this.translationSnap) {
        if (space === "local") {
          object.position.applyQuaternion(
            _tempQuaternion.copy(this._quaternionStart).invert()
          );
          if (axis.search("X") !== -1) {
            object.position.x =
              Math.round(object.position.x / this.translationSnap) *
              this.translationSnap;
          }
          if (axis.search("Y") !== -1) {
            object.position.y =
              Math.round(object.position.y / this.translationSnap) *
              this.translationSnap;
          }
          if (axis.search("Z") !== -1) {
            object.position.z =
              Math.round(object.position.z / this.translationSnap) *
              this.translationSnap;
          }
          object.position.applyQuaternion(this._quaternionStart);
        }
        if (space === "world") {
          if (object.parent) {
            object.position.add(
              _tempVector.setFromMatrixPosition(object.parent.matrixWorld)
            );
          }
          if (axis.search("X") !== -1) {
            object.position.x =
              Math.round(object.position.x / this.translationSnap) *
              this.translationSnap;
          }
          if (axis.search("Y") !== -1) {
            object.position.y =
              Math.round(object.position.y / this.translationSnap) *
              this.translationSnap;
          }
          if (axis.search("Z") !== -1) {
            object.position.z =
              Math.round(object.position.z / this.translationSnap) *
              this.translationSnap;
          }
          if (object.parent) {
            object.position.sub(
              _tempVector.setFromMatrixPosition(object.parent.matrixWorld)
            );
          }
        }
      }
    } else if (mode === "scale") {
      if (axis.search("XYZ") !== -1) {
        let d = this.pointEnd.length() / this.pointStart.length();
        if (this.pointEnd.dot(this.pointStart) < 0) d *= -1;
        _tempVector2.set(d, d, d);
      } else {
        _tempVector.copy(this.pointStart);
        _tempVector2.copy(this.pointEnd);
        _tempVector.applyQuaternion(this._worldQuaternionInv);
        _tempVector2.applyQuaternion(this._worldQuaternionInv);
        _tempVector2.divide(_tempVector);
        if (axis.search("X") === -1) {
          _tempVector2.x = 1;
        }
        if (axis.search("Y") === -1) {
          _tempVector2.y = 1;
        }
        if (axis.search("Z") === -1) {
          _tempVector2.z = 1;
        }
      }
      // Apply scale
      object.scale.copy(this._scaleStart).multiply(_tempVector2);
      if (this.scaleSnap) {
        if (axis.search("X") !== -1) {
          object.scale.x =
            Math.round(object.scale.x / this.scaleSnap) * this.scaleSnap ||
            this.scaleSnap;
        }
        if (axis.search("Y") !== -1) {
          object.scale.y =
            Math.round(object.scale.y / this.scaleSnap) * this.scaleSnap ||
            this.scaleSnap;
        }
        if (axis.search("Z") !== -1) {
          object.scale.z =
            Math.round(object.scale.z / this.scaleSnap) * this.scaleSnap ||
            this.scaleSnap;
        }
      }
    } else if (mode === "rotate") {
      this._offset.copy(this.pointEnd).sub(this.pointStart);
      const ROTATION_SPEED =
        20 /
        this.worldPosition.distanceTo(
          _tempVector.setFromMatrixPosition(this.camera.matrixWorld)
        );
      if (axis === "E") {
        this.rotationAxis.copy(this.eye);
        this.rotationAngle = this.pointEnd.angleTo(this.pointStart);
        this._startNorm.copy(this.pointStart).normalize();
        this._endNorm.copy(this.pointEnd).normalize();
        this.rotationAngle *=
          this._endNorm.cross(this._startNorm).dot(this.eye) < 0 ? 1 : -1;
      } else if (axis === "XYZE") {
        this.rotationAxis.copy(this._offset).cross(this.eye).normalize();
        this.rotationAngle =
          this._offset.dot(
            _tempVector.copy(this.rotationAxis).cross(this.eye)
          ) * ROTATION_SPEED;
      } else if (axis === "X" || axis === "Y" || axis === "Z") {
        this.rotationAxis.copy(_unit[axis]);
        _tempVector.copy(_unit[axis]);
        if (space === "local") {
          _tempVector.applyQuaternion(this.worldQuaternion);
        }
        this.rotationAngle =
          this._offset.dot(_tempVector.cross(this.eye).normalize()) *
          ROTATION_SPEED;
      }
      // Apply rotation snap
      if (this.rotationSnap)
        this.rotationAngle =
          Math.round(this.rotationAngle / this.rotationSnap) *
          this.rotationSnap;
      // Apply rotate
      if (space === "local" && axis !== "E" && axis !== "XYZE") {
        object.quaternion.copy(this._quaternionStart);
        object.quaternion
          .multiply(
            _tempQuaternion.setFromAxisAngle(
              this.rotationAxis,
              this.rotationAngle
            )
          )
          .normalize();
      } else {
        this.rotationAxis.applyQuaternion(this._parentQuaternionInv);
        object.quaternion.copy(
          _tempQuaternion.setFromAxisAngle(
            this.rotationAxis,
            this.rotationAngle
          )
        );
        object.quaternion.multiply(this._quaternionStart).normalize();
      }
    }
    this.dispatchEvent(_changeEvent);
    this.dispatchEvent(_objectChangeEvent);
  }
  pointerUp(pointer) {
    if (pointer.button !== 0) return;
    if (this.dragging && this.axis !== null) {
      _mouseUpEvent.mode = this.mode;
      this.dispatchEvent(_mouseUpEvent);
    }
    this.dragging = false;
    this.axis = null;
  }
  dispose() {
    this.domElement.removeEventListener("pointerdown", this._onPointerDown);
    this.domElement.removeEventListener("pointermove", this._onPointerHover);
    this.domElement.removeEventListener("pointermove", this._onPointerMove);
    this.domElement.removeEventListener("pointerup", this._onPointerUp);
    this.traverse(function (child) {
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    });
  }
  // Set current object
  attach(object) {
    this.object = object;
    this.visible = true;
    return this;
  }
  // Detatch from object
  detach() {
    this.object = undefined;
    this.visible = false;
    this.axis = null;
    return this;
  }
  getRaycaster() {
    return _raycaster;
  }
  // TODO: deprecate
  getMode() {
    return this.mode;
  }
  setMode(mode) {
    this.mode = mode;
  }
  setTranslationSnap(translationSnap) {
    this.translationSnap = translationSnap;
  }
  setRotationSnap(rotationSnap) {
    this.rotationSnap = rotationSnap;
  }
  setScaleSnap(scaleSnap) {
    this.scaleSnap = scaleSnap;
  }
  setSize(size) {
    this.size = size;
  }
  setSpace(space) {
    this.space = space;
  }
  update() {
    console.warn(
      "THREE.TransformControls: update function has no more functionality and therefore has been deprecated."
    );
  }
}
TransformControls.prototype.isTransformControls = true;
// mouse / touch event handlers
function getPointer(event) {
  if (this.domElement.ownerDocument.pointerLockElement) {
    return {
      x: 0,
      y: 0,
      button: event.button,
    };
  } else {
    const rect = this.domElement.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: (-(event.clientY - rect.top) / rect.height) * 2 + 1,
      button: event.button,
    };
  }
}
function onPointerHover(event) {
  if (!this.enabled) return;
  switch (event.pointerType) {
    case "mouse":
    case "pen":
      this.pointerHover(this._getPointer(event));
      break;
  }
}
function onPointerDown(event) {
  if (!this.enabled) return;
  this.domElement.setPointerCapture(event.pointerId);
  this.domElement.addEventListener("pointermove", this._onPointerMove);
  this.pointerHover(this._getPointer(event));
  this.pointerDown(this._getPointer(event));
}
function onPointerMove(event) {
  if (!this.enabled) return;
  this.pointerMove(this._getPointer(event));
}
function onPointerUp(event) {
  if (!this.enabled) return;
  this.domElement.releasePointerCapture(event.pointerId);
  this.domElement.removeEventListener("pointermove", this._onPointerMove);
  this.pointerUp(this._getPointer(event));
}
function intersectObjectWithRay(object, raycaster, includeInvisible) {
  const allIntersections = raycaster.intersectObject(object, true);
  for (let i = 0; i < allIntersections.length; i++) {
    if (allIntersections[i].object.visible || includeInvisible) {
      return allIntersections[i];
    }
  }
  return false;
}
//
// Reusable utility variables
const _tempEuler = new THREE.Euler();
const _alignVector = new THREE.Vector3(0, 1, 0);
const _zeroVector = new THREE.Vector3(0, 0, 0);
const _lookAtMatrix = new THREE.Matrix4();
const _tempQuaternion2 = new THREE.Quaternion();
const _identityQuaternion = new THREE.Quaternion();
const _dirVector = new THREE.Vector3();
const _tempMatrix = new THREE.Matrix4();
const _unitX = new THREE.Vector3(1, 0, 0);
const _unitY = new THREE.Vector3(0, 1, 0);
const _unitZ = new THREE.Vector3(0, 0, 1);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
class TransformControlsGizmo extends THREE.Object3D {
  constructor() {
    super();
    this.type = "TransformControlsGizmo";
    // shared materials
    const gizmoMaterial = new THREE.MeshBasicMaterial({
      depthTest: false,
      depthWrite: false,
      fog: false,
        transparent: true,
        opacity: 0.1,
      side: THREE.FrontSide,
    });
    const gizmoLineMaterial = new THREE.LineBasicMaterial({
      depthTest: false,
      depthWrite: false,
      fog: false,
        transparent: true,
        opacity: 0.1,
    });
    // Make unique material for each axis/color
    const matInvisible = gizmoMaterial.clone();
    matInvisible.opacity = 0.15;
    const matHelper = gizmoLineMaterial.clone();
    matHelper.opacity = 0.5;
    const matRed = gizmoMaterial.clone();
    matRed.color.setHex(0xff0000);
    const matGreen = gizmoMaterial.clone();
    matGreen.color.setHex(0x00ff00);
    const matBlue = gizmoMaterial.clone();
    matBlue.color.setHex(0x0000ff);
    const matRedTransparent = gizmoMaterial.clone();
    matRedTransparent.color.setHex(0xff0000);
    matRedTransparent.opacity = 0.5;
    const matGreenTransparent = gizmoMaterial.clone();
    matGreenTransparent.color.setHex(0x00ff00);
    matGreenTransparent.opacity = 0.5;
    const matBlueTransparent = gizmoMaterial.clone();
    matBlueTransparent.color.setHex(0x0000ff);
    matBlueTransparent.opacity = 0.5;
    const matWhiteTransparent = gizmoMaterial.clone();
    matWhiteTransparent.opacity = 0.25;
    const matYellowTransparent = gizmoMaterial.clone();
    matYellowTransparent.color.setHex(0xffff00);
    matYellowTransparent.opacity = 0.25;
    const matYellow = gizmoMaterial.clone();
    matYellow.color.setHex(0xffff00);
    const matGray = gizmoMaterial.clone();
    matGray.color.setHex(0x787878);
    // reusable geometry
    const arrowGeometry = new THREE.CylinderGeometry(0, 0.04, 0.1, 12);
    arrowGeometry.translate(0, 0.05, 0);
    const scaleHandleGeometry = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    scaleHandleGeometry.translate(0, 0.04, 0);
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3)
    );
    const lineGeometry2 = new THREE.CylinderGeometry(0.0075, 0.0075, 0.5, 3);
    lineGeometry2.translate(0, 0.25, 0);
    function CircleGeometry(radius, arc) {
      const geometry = new THREE.TorusGeometry(
        radius,
        0.0075,
        3,
        64,
        arc * Math.PI * 2
      );
      geometry.rotateY(Math.PI / 2);
      geometry.rotateX(Math.PI / 2);
      return geometry;
    }
    // Special geometry for transform helper. If scaled with position vector it spans from [0,0,0] to position
    function TranslateHelperGeometry() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3)
      );
      return geometry;
    }
    // Gizmo definitions - custom hierarchy definitions for setupGizmo() function
    const gizmoTranslate = {
      X: [
        [
          new THREE.Mesh(arrowGeometry, matRed),
          [0.5, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
        [
          new THREE.Mesh(arrowGeometry, matRed),
          [-0.5, 0, 0],
          [0, 0, Math.PI / 2],
        ],
        [
          new THREE.Mesh(lineGeometry2, matRed),
          [0, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
      ],
      Y: [
        [new THREE.Mesh(arrowGeometry, matGreen), [0, 0.5, 0]],
        [
          new THREE.Mesh(arrowGeometry, matGreen),
          [0, -0.5, 0],
          [Math.PI, 0, 0],
        ],
        [new THREE.Mesh(lineGeometry2, matGreen)],
      ],
      Z: [
        [
          new THREE.Mesh(arrowGeometry, matBlue),
          [0, 0, 0.5],
          [Math.PI / 2, 0, 0],
        ],
        [
          new THREE.Mesh(arrowGeometry, matBlue),
          [0, 0, -0.5],
          [-Math.PI / 2, 0, 0],
        ],
        [new THREE.Mesh(lineGeometry2, matBlue), null, [Math.PI / 2, 0, 0]],
      ],
      XYZ: [
        [
          new THREE.Mesh(
            new THREE.OctahedronGeometry(0.1, 0),
            matWhiteTransparent.clone()
          ),
          [0, 0, 0],
        ],
      ],
      XY: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matBlueTransparent.clone()
          ),
          [0.15, 0.15, 0],
        ],
      ],
      YZ: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matRedTransparent.clone()
          ),
          [0, 0.15, 0.15],
          [0, Math.PI / 2, 0],
        ],
      ],
      XZ: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matGreenTransparent.clone()
          ),
          [0.15, 0, 0.15],
          [-Math.PI / 2, 0, 0],
        ],
      ],
    };
    const pickerTranslate = {
      X: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0.3, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [-0.3, 0, 0],
          [0, 0, Math.PI / 2],
        ],
      ],
      Y: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0.3, 0],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, -0.3, 0],
          [0, 0, Math.PI],
        ],
      ],
      Z: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0, 0.3],
          [Math.PI / 2, 0, 0],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0, -0.3],
          [-Math.PI / 2, 0, 0],
        ],
      ],
      XYZ: [
        [new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), matInvisible)],
      ],
      XY: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0.15, 0.15, 0],
        ],
      ],
      YZ: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0, 0.15, 0.15],
          [0, Math.PI / 2, 0],
        ],
      ],
      XZ: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0.15, 0, 0.15],
          [-Math.PI / 2, 0, 0],
        ],
      ],
    };
    const helperTranslate = {
      START: [
        [
          new THREE.Mesh(new THREE.OctahedronGeometry(0.01, 2), matHelper),
          null,
          null,
          null,
          "helper",
        ],
      ],
      END: [
        [
          new THREE.Mesh(new THREE.OctahedronGeometry(0.01, 2), matHelper),
          null,
          null,
          null,
          "helper",
        ],
      ],
      DELTA: [
        [
          new THREE.Line(TranslateHelperGeometry(), matHelper),
          null,
          null,
          null,
          "helper",
        ],
      ],
      X: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [-1e3, 0, 0],
          null,
          [1e6, 1, 1],
          "helper",
        ],
      ],
      Y: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [0, -1e3, 0],
          [0, 0, Math.PI / 2],
          [1e6, 1, 1],
          "helper",
        ],
      ],
      Z: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [0, 0, -1e3],
          [0, -Math.PI / 2, 0],
          [1e6, 1, 1],
          "helper",
        ],
      ],
    };
    const gizmoRotate = {
      XYZE: [
        [
          new THREE.Mesh(CircleGeometry(0.5, 1), matGray),
          null,
          [0, Math.PI / 2, 0],
        ],
      ],
      X: [[new THREE.Mesh(CircleGeometry(0.5, 0.5), matRed)]],
      Y: [
        [
          new THREE.Mesh(CircleGeometry(0.5, 0.5), matGreen),
          null,
          [0, 0, -Math.PI / 2],
        ],
      ],
      Z: [
        [
          new THREE.Mesh(CircleGeometry(0.5, 0.5), matBlue),
          null,
          [0, Math.PI / 2, 0],
        ],
      ],
      E: [
        [
          new THREE.Mesh(CircleGeometry(0.75, 1), matYellowTransparent),
          null,
          [0, Math.PI / 2, 0],
        ],
      ],
    };
    const helperRotate = {
      AXIS: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [-1e3, 0, 0],
          null,
          [1e6, 1, 1],
          "helper",
        ],
      ],
    };
    const pickerRotate = {
      XYZE: [
        [new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), matInvisible)],
      ],
      X: [
        [
          new THREE.Mesh(
            new THREE.TorusGeometry(0.5, 0.1, 4, 24),
            matInvisible
          ),
          [0, 0, 0],
          [0, -Math.PI / 2, -Math.PI / 2],
        ],
      ],
      Y: [
        [
          new THREE.Mesh(
            new THREE.TorusGeometry(0.5, 0.1, 4, 24),
            matInvisible
          ),
          [0, 0, 0],
          [Math.PI / 2, 0, 0],
        ],
      ],
      Z: [
        [
          new THREE.Mesh(
            new THREE.TorusGeometry(0.5, 0.1, 4, 24),
            matInvisible
          ),
          [0, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
      ],
      E: [
        [
          new THREE.Mesh(
            new THREE.TorusGeometry(0.75, 0.1, 2, 24),
            matInvisible
          ),
        ],
      ],
    };
    const gizmoScale = {
      X: [
        [
          new THREE.Mesh(scaleHandleGeometry, matRed),
          [0.5, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
        [
          new THREE.Mesh(lineGeometry2, matRed),
          [0, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
        [
          new THREE.Mesh(scaleHandleGeometry, matRed),
          [-0.5, 0, 0],
          [0, 0, Math.PI / 2],
        ],
      ],
      Y: [
        [new THREE.Mesh(scaleHandleGeometry, matGreen), [0, 0.5, 0]],
        [new THREE.Mesh(lineGeometry2, matGreen)],
        [
          new THREE.Mesh(scaleHandleGeometry, matGreen),
          [0, -0.5, 0],
          [0, 0, Math.PI],
        ],
      ],
      Z: [
        [
          new THREE.Mesh(scaleHandleGeometry, matBlue),
          [0, 0, 0.5],
          [Math.PI / 2, 0, 0],
        ],
        [
          new THREE.Mesh(lineGeometry2, matBlue),
          [0, 0, 0],
          [Math.PI / 2, 0, 0],
        ],
        [
          new THREE.Mesh(scaleHandleGeometry, matBlue),
          [0, 0, -0.5],
          [-Math.PI / 2, 0, 0],
        ],
      ],
      XY: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matBlueTransparent
          ),
          [0.15, 0.15, 0],
        ],
      ],
      YZ: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matRedTransparent
          ),
          [0, 0.15, 0.15],
          [0, Math.PI / 2, 0],
        ],
      ],
      XZ: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 0.15, 0.01),
            matGreenTransparent
          ),
          [0.15, 0, 0.15],
          [-Math.PI / 2, 0, 0],
        ],
      ],
      XYZ: [
        [
          new THREE.Mesh(
            new THREE.BoxGeometry(0.1, 0.1, 0.1),
            matWhiteTransparent.clone()
          ),
        ],
      ],
    };
    const pickerScale = {
      X: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0.3, 0, 0],
          [0, 0, -Math.PI / 2],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [-0.3, 0, 0],
          [0, 0, Math.PI / 2],
        ],
      ],
      Y: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0.3, 0],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, -0.3, 0],
          [0, 0, Math.PI],
        ],
      ],
      Z: [
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0, 0.3],
          [Math.PI / 2, 0, 0],
        ],
        [
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0, 0.6, 4),
            matInvisible
          ),
          [0, 0, -0.3],
          [-Math.PI / 2, 0, 0],
        ],
      ],
      XY: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0.15, 0.15, 0],
        ],
      ],
      YZ: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0, 0.15, 0.15],
          [0, Math.PI / 2, 0],
        ],
      ],
      XZ: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.01), matInvisible),
          [0.15, 0, 0.15],
          [-Math.PI / 2, 0, 0],
        ],
      ],
      XYZ: [
        [
          new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), matInvisible),
          [0, 0, 0],
        ],
      ],
    };
    const helperScale = {
      X: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [-1e3, 0, 0],
          null,
          [1e6, 1, 1],
          "helper",
        ],
      ],
      Y: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [0, -1e3, 0],
          [0, 0, Math.PI / 2],
          [1e6, 1, 1],
          "helper",
        ],
      ],
      Z: [
        [
          new THREE.Line(lineGeometry, matHelper.clone()),
          [0, 0, -1e3],
          [0, -Math.PI / 2, 0],
          [1e6, 1, 1],
          "helper",
        ],
      ],
    };
    // Creates an Object3D with gizmos described in custom hierarchy definition.
    function setupGizmo(gizmoMap) {
      const gizmo = new THREE.Object3D();
      for (const name in gizmoMap) {
        for (let i = gizmoMap[name].length; i--; ) {
          const object = gizmoMap[name][i][0].clone();
          const position = gizmoMap[name][i][1];
          const rotation = gizmoMap[name][i][2];
          const scale = gizmoMap[name][i][3];
          const tag = gizmoMap[name][i][4];
          // name and tag properties are essential for picking and updating logic.
          object.name = name;
          object.tag = tag;
          if (position) {
            object.position.set(position[0], position[1], position[2]);
          }
          if (rotation) {
            object.rotation.set(rotation[0], rotation[1], rotation[2]);
          }
          if (scale) {
            object.scale.set(scale[0], scale[1], scale[2]);
          }
          object.updateMatrix();
          const tempGeometry = object.geometry.clone();
          tempGeometry.applyMatrix4(object.matrix);
          object.geometry = tempGeometry;
          object.renderOrder = Infinity;
          object.position.set(0, 0, 0);
          object.rotation.set(0, 0, 0);
          object.scale.set(1, 1, 1);
          gizmo.add(object);
        }
      }
      return gizmo;
    }
    // Gizmo creation
    this.gizmo = {};
    this.picker = {};
    this.helper = {};
    this.add((this.gizmo["translate"] = setupGizmo(gizmoTranslate)));
    this.add((this.gizmo["rotate"] = setupGizmo(gizmoRotate)));
    this.add((this.gizmo["scale"] = setupGizmo(gizmoScale)));
    this.add((this.picker["translate"] = setupGizmo(pickerTranslate)));
    this.add((this.picker["rotate"] = setupGizmo(pickerRotate)));
    this.add((this.picker["scale"] = setupGizmo(pickerScale)));
    this.add((this.helper["translate"] = setupGizmo(helperTranslate)));
    this.add((this.helper["rotate"] = setupGizmo(helperRotate)));
    this.add((this.helper["scale"] = setupGizmo(helperScale)));
    // Pickers should be hidden always
    this.picker["translate"].visible = false;
    this.picker["rotate"].visible = false;
    this.picker["scale"].visible = false;
  }
  // updateMatrixWorld will update transformations and appearance of individual handles
  updateMatrixWorld(force) {
    const space = this.mode === "scale" ? "local" : this.space; // scale always oriented to local rotation
    const quaternion =
      space === "local" ? this.worldQuaternion : _identityQuaternion;
    // Show only gizmos for current transform mode
    this.gizmo["translate"].visible = this.mode === "translate";
    this.gizmo["rotate"].visible = this.mode === "rotate";
    this.gizmo["scale"].visible = this.mode === "scale";
    this.helper["translate"].visible = this.mode === "translate";
    this.helper["rotate"].visible = this.mode === "rotate";
    this.helper["scale"].visible = this.mode === "scale";
    let handles = [];
    handles = handles.concat(this.picker[this.mode].children);
    handles = handles.concat(this.gizmo[this.mode].children);
    handles = handles.concat(this.helper[this.mode].children);
    for (let i = 0; i < handles.length; i++) {
      const handle = handles[i];
      // hide aligned to camera
      handle.visible = true;
      handle.rotation.set(0, 0, 0);
      handle.position.copy(this.worldPosition);
      let factor;
      if (this.camera.isOrthographicCamera) {
        factor = (this.camera.top - this.camera.bottom) / this.camera.zoom;
      } else {
        factor =
          this.worldPosition.distanceTo(this.cameraPosition) *
          Math.min(
            (1.9 * Math.tan((Math.PI * this.camera.fov) / 360)) /
              this.camera.zoom,
            7
          );
      }
      handle.scale.set(1, 1, 1).multiplyScalar((factor * this.size) / 4);
      // TODO: simplify helpers and consider decoupling from gizmo
      if (handle.tag === "helper") {
        handle.visible = false;
        if (handle.name === "AXIS") {
          handle.position.copy(this.worldPositionStart);
          handle.visible = !!this.axis;
          if (this.axis === "X") {
            _tempQuaternion.setFromEuler(_tempEuler.set(0, 0, 0));
            handle.quaternion.copy(quaternion).multiply(_tempQuaternion);
            if (
              Math.abs(
                _alignVector
                  .copy(_unitX)
                  .applyQuaternion(quaternion)
                  .dot(this.eye)
              ) > 0.9
            ) {
              handle.visible = false;
            }
          }
          if (this.axis === "Y") {
            _tempQuaternion.setFromEuler(_tempEuler.set(0, 0, Math.PI / 2));
            handle.quaternion.copy(quaternion).multiply(_tempQuaternion);
            if (
              Math.abs(
                _alignVector
                  .copy(_unitY)
                  .applyQuaternion(quaternion)
                  .dot(this.eye)
              ) > 0.9
            ) {
              handle.visible = false;
            }
          }
          if (this.axis === "Z") {
            _tempQuaternion.setFromEuler(_tempEuler.set(0, Math.PI / 2, 0));
            handle.quaternion.copy(quaternion).multiply(_tempQuaternion);
            if (
              Math.abs(
                _alignVector
                  .copy(_unitZ)
                  .applyQuaternion(quaternion)
                  .dot(this.eye)
              ) > 0.9
            ) {
              handle.visible = false;
            }
          }
          if (this.axis === "XYZE") {
            _tempQuaternion.setFromEuler(_tempEuler.set(0, Math.PI / 2, 0));
            _alignVector.copy(this.rotationAxis);
            handle.quaternion.setFromRotationMatrix(
              _lookAtMatrix.lookAt(_zeroVector, _alignVector, _unitY)
            );
            handle.quaternion.multiply(_tempQuaternion);
            handle.visible = this.dragging;
          }
          if (this.axis === "E") {
            handle.visible = false;
          }
        } else if (handle.name === "START") {
          handle.position.copy(this.worldPositionStart);
          handle.visible = this.dragging;
        } else if (handle.name === "END") {
          handle.position.copy(this.worldPosition);
          handle.visible = this.dragging;
        } else if (handle.name === "DELTA") {
          handle.position.copy(this.worldPositionStart);
          handle.quaternion.copy(this.worldQuaternionStart);
          _tempVector
            .set(1e-10, 1e-10, 1e-10)
            .add(this.worldPositionStart)
            .sub(this.worldPosition)
            .multiplyScalar(-1);
          _tempVector.applyQuaternion(
            this.worldQuaternionStart.clone().invert()
          );
          handle.scale.copy(_tempVector);
          handle.visible = this.dragging;
        } else {
          handle.quaternion.copy(quaternion);
          if (this.dragging) {
            handle.position.copy(this.worldPositionStart);
          } else {
            handle.position.copy(this.worldPosition);
          }
          if (this.axis) {
            handle.visible = this.axis.search(handle.name) !== -1;
          }
        }
        // If updating helper, skip rest of the loop
        continue;
      }
      // Align handles to current local or world rotation
      handle.quaternion.copy(quaternion);
      if (this.mode === "translate" || this.mode === "scale") {
        // Hide translate and scale axis facing the camera
        const AXIS_HIDE_TRESHOLD = 0.99;
        const PLANE_HIDE_TRESHOLD = 0.2;
        if (handle.name === "X") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitX)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) > AXIS_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
        if (handle.name === "Y") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitY)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) > AXIS_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
        if (handle.name === "Z") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitZ)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) > AXIS_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
        if (handle.name === "XY") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitZ)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) < PLANE_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
        if (handle.name === "YZ") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitX)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) < PLANE_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
        if (handle.name === "XZ") {
          if (
            Math.abs(
              _alignVector
                .copy(_unitY)
                .applyQuaternion(quaternion)
                .dot(this.eye)
            ) < PLANE_HIDE_TRESHOLD
          ) {
            handle.scale.set(1e-10, 1e-10, 1e-10);
            handle.visible = false;
          }
        }
      } else if (this.mode === "rotate") {
        // Align handles to current local or world rotation
        _tempQuaternion2.copy(quaternion);
        _alignVector
          .copy(this.eye)
          .applyQuaternion(_tempQuaternion.copy(quaternion).invert());
        if (handle.name.search("E") !== -1) {
          handle.quaternion.setFromRotationMatrix(
            _lookAtMatrix.lookAt(this.eye, _zeroVector, _unitY)
          );
        }
        if (handle.name === "X") {
          _tempQuaternion.setFromAxisAngle(
            _unitX,
            Math.atan2(-_alignVector.y, _alignVector.z)
          );
          _tempQuaternion.multiplyQuaternions(
            _tempQuaternion2,
            _tempQuaternion
          );
          handle.quaternion.copy(_tempQuaternion);
        }
        if (handle.name === "Y") {
          _tempQuaternion.setFromAxisAngle(
            _unitY,
            Math.atan2(_alignVector.x, _alignVector.z)
          );
          _tempQuaternion.multiplyQuaternions(
            _tempQuaternion2,
            _tempQuaternion
          );
          handle.quaternion.copy(_tempQuaternion);
        }
        if (handle.name === "Z") {
          _tempQuaternion.setFromAxisAngle(
            _unitZ,
            Math.atan2(_alignVector.y, _alignVector.x)
          );
          _tempQuaternion.multiplyQuaternions(
            _tempQuaternion2,
            _tempQuaternion
          );
          handle.quaternion.copy(_tempQuaternion);
        }
      }
      // Hide disabled axes
      handle.visible =
        handle.visible && (handle.name.indexOf("X") === -1 || this.showX);
      handle.visible =
        handle.visible && (handle.name.indexOf("Y") === -1 || this.showY);
      handle.visible =
        handle.visible && (handle.name.indexOf("Z") === -1 || this.showZ);
      handle.visible =
        handle.visible &&
        (handle.name.indexOf("E") === -1 ||
          (this.showX && this.showY && this.showZ));
      // highlight selected axis
      handle.material._color =
        handle.material._color || handle.material.color.clone();
      handle.material._opacity =
        handle.material._opacity || handle.material.opacity;
      handle.material.color.copy(handle.material._color);
      handle.material.opacity = handle.material._opacity;
      if (this.enabled && this.axis) {
        if (handle.name === this.axis) {
          handle.material.color.setHex(0xffff00);
          handle.material.opacity = 1.0;
        } else if (
          this.axis.split("").some(function (a) {
            return handle.name === a;
          })
        ) {
          handle.material.color.setHex(0xffff00);
          handle.material.opacity = 1.0;
        }
      }
    }
    super.updateMatrixWorld(force);
  }
}
TransformControlsGizmo.prototype.isTransformControlsGizmo = true;
//
class TransformControlsPlane extends THREE.Mesh {
  constructor() {
    super(
      new THREE.PlaneGeometry(100000, 100000, 2, 2),
      new THREE.MeshBasicMaterial({
        visible: false,
        wireframe: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.1,
      })
    );
    this.type = "TransformControlsPlane";
  }
  updateMatrixWorld(force) {
    let space = this.space;
    this.position.copy(this.worldPosition);
    if (this.mode === "scale") space = "local"; // scale always oriented to local rotation
    _v1
      .copy(_unitX)
      .applyQuaternion(
        space === "local" ? this.worldQuaternion : _identityQuaternion
      );
    _v2
      .copy(_unitY)
      .applyQuaternion(
        space === "local" ? this.worldQuaternion : _identityQuaternion
      );
    _v3
      .copy(_unitZ)
      .applyQuaternion(
        space === "local" ? this.worldQuaternion : _identityQuaternion
      );
    // Align the plane for current transform mode, axis and space.
    _alignVector.copy(_v2);
    switch (this.mode) {
      case "translate":
      case "scale":
        switch (this.axis) {
          case "X":
            _alignVector.copy(this.eye).cross(_v1);
            _dirVector.copy(_v1).cross(_alignVector);
            break;
          case "Y":
            _alignVector.copy(this.eye).cross(_v2);
            _dirVector.copy(_v2).cross(_alignVector);
            break;
          case "Z":
            _alignVector.copy(this.eye).cross(_v3);
            _dirVector.copy(_v3).cross(_alignVector);
            break;
          case "XY":
            _dirVector.copy(_v3);
            break;
          case "YZ":
            _dirVector.copy(_v1);
            break;
          case "XZ":
            _alignVector.copy(_v3);
            _dirVector.copy(_v2);
            break;
          case "XYZ":
          case "E":
            _dirVector.set(0, 0, 0);
            break;
        }
        break;
      case "rotate":
      default:
        // special case for rotate
        _dirVector.set(0, 0, 0);
    }
    if (_dirVector.length() === 0) {
      // If in rotate mode, make the plane parallel to camera
      this.quaternion.copy(this.cameraQuaternion);
    } else {
      _tempMatrix.lookAt(_tempVector.set(0, 0, 0), _dirVector, _alignVector);
      this.quaternion.setFromRotationMatrix(_tempMatrix);
    }
    super.updateMatrixWorld(force);
  }
}
TransformControlsPlane.prototype.isTransformControlsPlane = true;
const getNumber = (value) => {
  return parseFloat(value.toFixed(2));
};
const isTouch = (() => {
  return (
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    navigator.msMaxTouchPoints > 0
  );
})();
const STARTEVENT = (() => {
  return isTouch ? "touchstart" : "mousedown";
})();
const ENDEVENT = (() => {
  return isTouch ? "touchend" : "mouseup";
})();
// window.setTimeout(() => {
// new Editor();
// }, 100);