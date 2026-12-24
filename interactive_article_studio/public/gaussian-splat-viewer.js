/* gaussian-splat-viewer.js — A-Frame "gaussian-splatting" component (.splat / .ply).
 *
 * Loading is progressive so something is on screen fast, even for big files:
 *   - HTTP Range: the first 256 KB (~8k splats) is fetched on its own and drawn as soon
 *     as it is sorted, while the rest arrives in 4 parallel 4 MB range requests
 *     (processed in order). Servers without Range support (200 instead of 206) fall back to one
 *     streamed request, which is also drawn chunk by chunk.
 *   - antimatter15-style .splat files are ordered by importance (size x opacity), so
 *     the first chunk is the most visible part of the scene.
 *   - While loading, depth sorts are throttled (the first one is immediate) and a
 *     small "Loading detail…" note shows in exported pages (the editor has its
 *     progress stack instead).
 *   - LOD preview: src "big.splat#lod0=big-lod0.splat" loads the small file first, then
 *     the full one in the background and swaps when the full one has caught up. The
 *     editor makes the lod0 file when a .splat over 30 MB is added
 *     (IAS_SPLAT_LOD.attach: every 10th splat, radii x1.58 to close the gaps, uploaded
 *     with IAS.upload); the "#lod0=" part travels with the src through saves and
 *     exports (relativize turns "=/uploads/" into "=uploads/", so it is packaged).
 *   - ias-perf.js caps (max splats, sort interval) still apply.
 * Events on the entity: "splat-first-frame" {ms, count}, "splat-loaded" {ms, count, lod}.
 *
 * Based on aframe-gaussian-splatting (https://github.com/quadjr/aframe-gaussian-splatting), changed.
 * MIT License. Copyright (c) 2023 Kevin Kwok, Mark Kellogg, Junya Kuwada
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
AFRAME.registerComponent("gaussian-splatting", {
  schema: {
    src: { type: "string", default: "" },
    cutoutEntity: { type: "selector" },
    pixelRatio: { type: "number", default: 1 },
    xrPixelRatio: { type: "number", default: 0.5 },
    depthWrite: { type: "boolean", default: false },
    discardFilter: { type: "number", default: 0.0 },
    colorEffect: { type: "number", default: 0 }, // 0 = normal, 1 = grayscale, 2 = single color
    singleColor: { type: "color", default: "blue" }, // Default to red
    displayRadius: { type: "vec3", default: { x: 10.0, y: 10.0, z: 10.0 } }, // Accepts x, y, z value
  },
  init: function () {
    // aframe-specific data
    if (this.data.pixelRatio > 0) {
      // ias-perf.js (when loaded) owns the pixel ratio; the splat's value becomes a cap.
      if (window.IAS_PERF && IAS_PERF.capPixelRatio) IAS_PERF.capPixelRatio(this.data.pixelRatio);
      else this.el.sceneEl.renderer.setPixelRatio(this.data.pixelRatio);
    }
    if (this.data.xrPixelRatio > 0) {
      this.el.sceneEl.renderer.xr.setFramebufferScaleFactor(
        this.data.xrPixelRatio
      );
    }
  },
    // Removal of redundant setTimeout load that caused double-loading
    // loadData is already called in the first update() call
  update: function (oldData) {
    // Check if the src attribute has changed
    if (oldData.colorEffect !== this.data.colorEffect) {
      this.setColorEffect(this.data.colorEffect);
    }
    if (oldData.singleColor !== this.data.singleColor) {
      this.setSingleColor(this.data.singleColor);
    }
    if (oldData.displayRadius !== this.data.displayRadius) {
      this.setDisplayRadius(this.data.displayRadius);
    }
    // const cameraEl = this.el.sceneEl?.camera?.el;

    //   if (!cameraEl || !cameraEl.components.camera) {
    // console.warn("Camera not yet initialized.");
    // return;
    //   }

    // Only the "#lod0=" part changed (the editor just made a preview file): no reload.
    const baseSrc = (v) => String(v || "").split("#lod0=")[0];
    if (oldData.src !== this.data.src && (baseSrc(oldData.src) !== baseSrc(this.data.src) || !this.worker)) {
      this.loadData(
        this.el.sceneEl.camera.el.components.camera.camera,
        this.el.object3D,
        this.el.sceneEl.renderer,
        this.data.src
      );
    }

    // Check if the cutoutEntity has changed
    if (oldData.cutoutEntity !== this.data.cutoutEntity) {
      if (!!this.data.cutoutEntity) {
        this.cutout = this.data.cutoutEntity.object3D;
      } else {
        this.cutout = null;
      }
    }
  },
  initGL: async function (numVertexes) {
    if (this.removed || !this.worker) return;
    console.log("initGL", numVertexes);
    this.object.frustumCulled = false;

    let gl = this.renderer.getContext();
    let mexTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.maxVertexes = mexTextureSize * mexTextureSize;
    // Light mode (ias-perf.js): cap the splat count so 8 GB machines don't run out of memory.
    const perfCap = window.IAS_PERF && IAS_PERF.splat ? IAS_PERF.splat.maxSplats : 0;
    if (perfCap > 0 && perfCap < this.maxVertexes) {
      this.maxVertexes = perfCap;
      if (numVertexes > perfCap && IAS_PERF.notify) {
        IAS_PERF.notify("Showing " + (perfCap / 1e6).toFixed(1) + " M of " + (numVertexes / 1e6).toFixed(1) + " M splats to fit this computer (Performance setting).", "info");
      }
    }

    if (numVertexes > this.maxVertexes) {
      console.log("numVertexes limited to ", this.maxVertexes, numVertexes);
      numVertexes = this.maxVertexes;
    }
    this.bufferTextureWidth = mexTextureSize;
    this.bufferTextureHeight =
      Math.floor((numVertexes - 1) / mexTextureSize) + 1;

    this.centerAndScaleData = new Float32Array(
      this.bufferTextureWidth * this.bufferTextureHeight * 4
    );
    this.covAndColorData = new Uint32Array(
      this.bufferTextureWidth * this.bufferTextureHeight * 4
    );
    this.centerAndScaleTexture = new THREE.DataTexture(
      this.centerAndScaleData,
      this.bufferTextureWidth,
      this.bufferTextureHeight,
      THREE.RGBA,
      THREE.FloatType
    );
    this.centerAndScaleTexture.needsUpdate = true;
    this.covAndColorTexture = new THREE.DataTexture(
      this.covAndColorData,
      this.bufferTextureWidth,
      this.bufferTextureHeight,
      THREE.RGBAIntegerFormat,
      THREE.UnsignedIntType
    );
    this.covAndColorTexture.internalFormat = "RGBA32UI";
    this.covAndColorTexture.needsUpdate = true;
    // Create the GPU textures now instead of waiting for the first draw of the mesh
    // (which may be hidden behind a LOD preview, and costs a frame otherwise).
    if (typeof this.renderer.initTexture === "function") {
      try {
        this.renderer.initTexture(this.centerAndScaleTexture);
        this.renderer.initTexture(this.covAndColorTexture);
      } catch (err) { /* falls back to waiting for the first draw */ }
    }

    let splatIndexArray = new Uint32Array(
      this.bufferTextureWidth * this.bufferTextureHeight
    );
    const splatIndexes = new THREE.InstancedBufferAttribute(
      splatIndexArray,
      1,
      false
    );
    splatIndexes.setUsage(THREE.DynamicDrawUsage);

    const baseGeometry = new THREE.BufferGeometry();
    const positionsArray = new Float32Array(6 * 3);
    const positions = new THREE.BufferAttribute(positionsArray, 3);
    baseGeometry.setAttribute("position", positions);
    positions.setXYZ(0, -2.0, -2.0, 0.0);
    positions.setXYZ(1, 2.0, -2.0, 0.0);
    positions.setXYZ(2, -2.0, 2.0, 0.0);
    positions.setXYZ(3, 2.0, -2.0, 0.0);
    positions.setXYZ(4, 2.0, 2.0, 0.0);
    positions.setXYZ(5, -2.0, 2.0, 0.0);
    positions.needsUpdate = true;

    const geometry = new THREE.InstancedBufferGeometry().copy(baseGeometry);
    geometry.setAttribute("splatIndex", splatIndexes);
    geometry.instanceCount = 1;

    // Convert the singleColor hex string to a THREE.Color object
    const singleColor = new THREE.Color(this.data.singleColor);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        viewport: { value: new Float32Array([1980, 1080]) }, // Dummy. will be overwritten
        focal: { value: 1000.0 }, // Dummy. will be overwritten
        centerAndScaleTexture: { value: this.centerAndScaleTexture },
        covAndColorTexture: { value: this.covAndColorTexture },
        gsProjectionMatrix: { value: this.getProjectionMatrix() },
        gsModelViewMatrix: { value: this.getModelViewMatrix() },
        discardFilter: { value: this.data.discardFilter },
        colorEffect: { value: this.data.colorEffect },
        singleColor: { value: new THREE.Color(this.data.singleColor) },
        displayRadius: {
          value: new THREE.Vector3().copy(this.data.displayRadius),
        },
      },
      vertexShader: `
        precision highp sampler2D;
        precision highp usampler2D;
  
        out vec4 vColor;
        out vec2 vPosition;
        out float fDF;
        uniform vec2 viewport;
        uniform float focal;
        uniform mat4 gsProjectionMatrix;
        uniform mat4 gsModelViewMatrix;
        uniform float discardFilter;
        uniform vec3 displayRadius;
  
        attribute uint splatIndex;
        uniform sampler2D centerAndScaleTexture;
        uniform usampler2D covAndColorTexture;
  
        vec2 unpackInt16(in uint value) {
          int v = int(value);
          int v0 = v >> 16;
          int v1 = (v & 0xFFFF);
          if((v & 0x8000) != 0)
            v1 |= 0xFFFF0000;
          return vec2(float(v1), float(v0));
        }
  
        void main () {
          ivec2 texSize = textureSize(centerAndScaleTexture, 0);
          ivec2 texPos = ivec2(splatIndex%uint(texSize.x), splatIndex/uint(texSize.x));
          vec4 centerAndScaleData = texelFetch(centerAndScaleTexture, texPos, 0);
  
          vec4 center = vec4(centerAndScaleData.xyz, 1);
          vec4 camspace = gsModelViewMatrix * center;
          vec4 pos2d = gsProjectionMatrix * camspace;
  
          // Calculate distance from origin in each axis
          vec3 distanceFromOrigin = abs(center.xyz) / displayRadius;
  
          // Discard if outside the display radius in any axis
          if (distanceFromOrigin.x > 1.0 || distanceFromOrigin.y > 1.0 || distanceFromOrigin.z > 1.0) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            return;
          }
  
          float bounds = 1.2 * pos2d.w;
          if (pos2d.z < -pos2d.w || pos2d.x < -bounds || pos2d.x > bounds
            || pos2d.y < -bounds || pos2d.y > bounds) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            return;
          }
  
          uvec4 covAndColorData = texelFetch(covAndColorTexture, texPos, 0);
          vec2 cov3D_M11_M12 = unpackInt16(covAndColorData.x) * centerAndScaleData.w;
          vec2 cov3D_M13_M22 = unpackInt16(covAndColorData.y) * centerAndScaleData.w;
          vec2 cov3D_M23_M33 = unpackInt16(covAndColorData.z) * centerAndScaleData.w;
          mat3 Vrk = mat3(
            cov3D_M11_M12.x, cov3D_M11_M12.y, cov3D_M13_M22.x,
            cov3D_M11_M12.y, cov3D_M13_M22.y, cov3D_M23_M33.x,
            cov3D_M13_M22.x, cov3D_M23_M33.x, cov3D_M23_M33.y
          );
  
          mat3 J = mat3(
            focal / camspace.z, 0., -(focal * camspace.x) / (camspace.z * camspace.z), 
            0., -focal / camspace.z, (focal * camspace.y) / (camspace.z * camspace.z), 
            0., 0., 0.
          );
  
          mat3 W = transpose(mat3(gsModelViewMatrix));
          mat3 T = W * J;
          mat3 cov = transpose(T) * Vrk * T;
  
          vec2 vCenter = vec2(pos2d) / pos2d.w;
  
          float diagonal1 = cov[0][0] + 0.3;
          float offDiagonal = cov[0][1];
          float diagonal2 = cov[1][1] + 0.3;
  
          float mid = 0.5 * (diagonal1 + diagonal2);
          float radius = length(vec2((diagonal1 - diagonal2) / 2.0, offDiagonal));
          float lambda1 = mid + radius;
          float lambda2 = max(mid - radius, 0.1);
          vec2 diagonalVector = normalize(vec2(offDiagonal, lambda1 - diagonal1));
          vec2 v1 = min(sqrt(2.0 * lambda1), 1024.0) * diagonalVector;
          vec2 v2 = min(sqrt(2.0 * lambda2), 1024.0) * vec2(diagonalVector.y, -diagonalVector.x);
  
          uint colorUint = covAndColorData.w;
          vColor = vec4(
            float(colorUint & uint(0xFF)) / 255.0,
            float((colorUint >> uint(8)) & uint(0xFF)) / 255.0,
            float((colorUint >> uint(16)) & uint(0xFF)) / 255.0,
            float(colorUint >> uint(24)) / 255.0
          );
          vPosition = position.xy;
          fDF = discardFilter;
  
          gl_Position = vec4(
            vCenter 
              + position.x * v2 / viewport * 2.0 
              + position.y * v1 / viewport * 2.0, pos2d.z / pos2d.w, 1.0);
        }
      `,
      fragmentShader: `
      uniform int colorEffect;
uniform vec3 singleColor;

in vec4 vColor;
in vec2 vPosition;
in float fDF;

void main () {
  float A = -dot(vPosition, vPosition);
  if (A < -4.0) discard;
  float B = exp(A) * vColor.a;
  if(B < fDF) discard;

  vec3 finalColor = vColor.rgb;

  if (colorEffect == 1) {
    // Grayscale effect
    float gray = dot(finalColor, vec3(0.299, 0.587, 0.114));
    finalColor = vec3(gray);
  } else if (colorEffect == 2) {
    // Single color + white effect
    // Blend the original color with white using a 50% mix
    finalColor = mix(finalColor, vec3(1.0), 0.5); // 50% white, 50% original color
    // Apply the single color as a tint
    finalColor *= singleColor;
  }

  gl_FragColor = vec4(finalColor, B);
}
      `,
      blending: THREE.CustomBlending,
      blendSrcAlpha: THREE.OneFactor,
      depthTest: true,
      depthWrite: this.data.depthWrite,
      transparent: true,
    });

    material.onBeforeRender = (
      renderer,
      scene,
      camera,
      geometry,
      object,
      group
    ) => {
      let projectionMatrix = this.getProjectionMatrix(camera);
      mesh.material.uniforms.gsProjectionMatrix.value = projectionMatrix;
      mesh.material.uniforms.gsModelViewMatrix.value =
        this.getModelViewMatrix(camera);

      let viewport = new THREE.Vector4();
      renderer.getCurrentViewport(viewport);
      const focal = (viewport.w / 2.0) * Math.abs(projectionMatrix.elements[5]);
      material.uniforms.viewport.value[0] = viewport.z;
      material.uniforms.viewport.value[1] = viewport.w;
      material.uniforms.focal.value = focal;
    };

    const mesh = new THREE.Mesh(geometry, material);
    this.mesh = mesh;
    mesh.frustumCulled = false;
    mesh.userData.iasSplat = true; // its quad says nothing about the scan's size (editor bounds skip it)
    // A lower-detail version is still on screen: show this one once it has caught up.
    if (this._prev) mesh.visible = false;
    this.object.add(mesh);

    // this.worker.onmessage = (e) => {
    //   let indexes = new Uint32Array(e.data.sortedIndexes);

    //   mesh.geometry.attributes.splatIndex.set(indexes);
    //   mesh.geometry.attributes.splatIndex.needsUpdate = true;
    //   mesh.geometry.instanceCount = indexes.length;
    //   this.sortReady = true;
    // };

    const worker = this.worker;
    worker.onmessage = (e) => {
      if (window.IAS_PERF) IAS_PERF.poke(); // new splat data: wake the editor's idle throttle
      const current = worker === this.worker; // false for a stashed LOD preview's worker
      if (e.data.method === "preprocessed") {
        if (!current) return;
        const { centerAndScaleChunk, covAndColorChunk, vertexCount, loadedVertexCount } = e.data;
        
        // Update local arrays for reference if needed
        this.centerAndScaleData.set(new Float32Array(centerAndScaleChunk), loadedVertexCount * 4);
        this.covAndColorData.set(new Uint32Array(covAndColorChunk), loadedVertexCount * 4);
        this._iasProcessed = Math.max(this._iasProcessed || 0, loadedVertexCount + vertexCount);
        this._iasCheckReady();

        const gl = this.renderer.getContext();
        let currentLoaded = loadedVertexCount;
        let remaining = vertexCount;

        while (remaining > 0) {
          let width = 0;
          let height = 1;
          let xoffset = currentLoaded % this.bufferTextureWidth;
          let yoffset = Math.floor(currentLoaded / this.bufferTextureWidth);

          if (xoffset !== 0) {
            width = Math.min(this.bufferTextureWidth - xoffset, remaining);
          } else if (remaining >= this.bufferTextureWidth) {
            width = this.bufferTextureWidth;
            height = Math.floor(remaining / this.bufferTextureWidth);
          } else {
            width = remaining;
          }

          // Update centerAndScaleTexture
          const centerAndScaleTextureProperties = this.renderer.properties.get(this.centerAndScaleTexture);
          gl.bindTexture(gl.TEXTURE_2D, centerAndScaleTextureProperties.__webglTexture);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, xoffset, yoffset, width, height, gl.RGBA, gl.FLOAT, this.centerAndScaleData, currentLoaded * 4);

          // Update covAndColorTexture
          const covAndColorTextureProperties = this.renderer.properties.get(this.covAndColorTexture);
          gl.bindTexture(gl.TEXTURE_2D, covAndColorTextureProperties.__webglTexture);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, xoffset, yoffset, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.covAndColorData, currentLoaded * 4);

          const processed = width * height;
          currentLoaded += processed;
          remaining -= processed;
        }

        return;
      }

      let indexes = new Uint32Array(e.data.sortedIndexes);
      if (current && e.data.count > 0 && indexes.length > 0 && this._firstFrameMs == null && this._t0 != null) {
        this._firstFrameMs = Math.round(performance.now() - this._t0);
        try { this.el.emit("splat-first-frame", { ms: this._firstFrameMs, count: e.data.count, src: this._curSrc }, false); } catch (err) {}
      }
      if (current && this._prev && (e.data.count >= this._prev.count || !this._loading)) this._dropPrev();
      if (indexes.length > mesh.geometry.attributes.splatIndex.array.length) {
        const newSplatIndexArray = new Uint32Array(indexes.length);
        mesh.geometry.attributes.splatIndex = new THREE.InstancedBufferAttribute(newSplatIndexArray, 1, false);
        mesh.geometry.attributes.splatIndex.setUsage(THREE.DynamicDrawUsage);
      }
      mesh.geometry.attributes.splatIndex.set(indexes);
      mesh.geometry.attributes.splatIndex.needsUpdate = true;
      mesh.geometry.instanceCount = indexes.length;
      if (current) this.sortReady = true;
      else if (this._prev && this._prev.worker === worker) this._prev.sortReady = true;
    };

    // Wait texture is ready
    let waits = 0;
    while (true) {
      const centerAndScaleTextureProperties = this.renderer.properties.get(
        this.centerAndScaleTexture
      );
      const covAndColorTextureProperties = this.renderer.properties.get(
        this.covAndColorTexture
      );
      if (
        centerAndScaleTextureProperties &&
        centerAndScaleTextureProperties.__webglTexture &&
        covAndColorTextureProperties &&
        covAndColorTextureProperties.__webglTexture
      ) {
        break;
      }
      if (this.removed) return;
      // a hidden mesh never gets drawn: stop hiding it behind the LOD preview
      if (this._prev && ++waits > 100) this._dropPrev();
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    this.sortReady = true;
  },
  loadData: async function (camera, object, renderer, src) {
    this.camera = camera;
    this.object = object;
    this.renderer = renderer;
    const parts = String(src || "").split("#lod0=");
    const token = (this._loadToken = (this._loadToken || 0) + 1);
    this._prev && this._dropPrev();
    if (parts[1]) {
      // Small preview first, then the full file (kept hidden until it has caught up).
      const ok = await this._loadOne(parts[1], false, true);
      if (token !== this._loadToken || this.removed) return;
      // let the preview be sorted and drawn before the full file takes over the sorting
      for (let i = 0; ok && this._firstFrameMs == null && i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (token !== this._loadToken || this.removed) return;
      }
      await this._loadOne(parts[0], ok, false);
    } else {
      await this._loadOne(parts[0], false, false);
    }
  },
  // Loads one file into this component. keepPrev: leave the current splat on screen
  // until the new one has as many splats sorted (LOD swap).
  _loadOne: async function (src, keepPrev, isLod) {
    this.loadedVertexCount = 0;
    this._iasProcessed = 0; // splats the worker has unpacked into centerAndScaleData
    this._iasBounds = null;
    this.rowLength = 3 * 4 + 3 * 4 + 4 + 4;
    this._curSrc = src;
    this._isLod = !!isLod;

    // Release resources from a previous src before loading a new one
    if (keepPrev && this.mesh) this._stashPrev();
    this.disposeSplat();
    this.removed = false;
    this._lastSortKey = null;
    this._lastSortAt = 0;
    this._lastSortCount = 0;
    this._t0 = performance.now();
    this._firstFrameMs = null;
    this._loading = true;

    this.workerUrl = URL.createObjectURL(
      new Blob(["(", this.createWorker.toString(), ")(self)"], {
        type: "application/javascript",
      })
    );
    this.worker = new Worker(this.workerUrl);
    this.worker.postMessage({ method: "clear" });

    // IAS progress hook (no-op when IAS.progress is absent, e.g. exported pages)
    if (!keepPrev) this._iasStartProgress(src);
    let ok = false;
    try {
      const signal = this._iasAbort ? this._iasAbort.signal : undefined;
      const isPly = /\.ply$/i.test(src);
      const rangeable = !isPly && !/^(blob:|data:)/i.test(src);
      let data;
      if (rangeable) {
        // Ask for the first chunk only; a server with Range support answers 206.
        try {
          data = await fetch(src, { signal, headers: { Range: "bytes=0-" + (this.FIRST_RANGE - 1) } });
        } catch (err) {
          if (this._iasCancelled || this.removed) return false;
          data = null;
        }
        if (data && data.status === 206) {
          const total = this._rangeTotal(data);
          if (total > this.FIRST_RANGE) {
            ok = await this.parseRanged(data, src, total);
            return ok;
          }
          if (total > 0) data = new Response(await data.arrayBuffer(), { headers: { "Content-Length": String(total) } });
          else data = null; // unknown size: plain request below
        } else if (data && !data.ok) {
          data = null;
        }
      }
      let attempts = 0;
      while (!data) {
        const res = await fetch(src, signal ? { signal } : undefined);
        if (res.ok) { data = res; break; }
        if (this.removed || this._iasCancelled || ++attempts >= (isLod ? 1 : 10)) {
          throw new Error("Failed to load splat: " + src + " (HTTP " + res.status + ")");
        }
        console.log("retry", src);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (this.removed) return false;
      ok = await this.parseData(data, src);
    } catch (error) {
      this._loading = false;
      if (this._iasCancelled) return false;
      if (isLod) {
        console.warn("[splat] preview file not available, loading the full one:", src);
        return false;
      }
      console.error(error);
      if (this._iasProg) this._iasProg.fail(error && error.message ? error.message : "Splat failed to load");
      this._iasProg = null;
      this._detail(false);
    }
    return ok;
  },
  FIRST_SPLATS: 16384, // first slice drawn on its own before the rest is processed
  // Resolves once the first slice is sorted and drawn (or after 400 ms), so the worker
  // is not busy with the whole file before anything shows.
  _afterFirst: function () {
    const t = performance.now();
    return new Promise((resolve) => {
      const check = () => {
        if (this._firstFrameMs != null || this.removed || !this.worker || performance.now() - t > 400) resolve();
        else setTimeout(check, 8);
      };
      check();
    });
  },
  FIRST_RANGE: 256 * 1024, // ~8k splats: drawn as soon as they arrive (multiple of 32 bytes)
  RANGE_CHUNK: 4 * 1024 * 1024,
  RANGE_PARALLEL: 4,
  _rangeTotal: function (res) {
    const cr = res.headers.get("Content-Range") || "";
    const m = /\/(\d+)\s*$/.exec(cr);
    return m ? parseInt(m[1], 10) : 0;
  },
  // 206 path: first chunk now, the rest in parallel range requests, processed in order.
  parseRanged: async function (first, src, total) {
    const signal = this._iasAbort ? this._iasAbort.signal : undefined;
    if (window.IAS_PERF && IAS_PERF.checkLoad) IAS_PERF.checkLoad("splat", total, src);
    await this.initGL(Math.floor(total / this.rowLength));
    if (this.removed || !this.worker) return false;
    let carry = null;
    let done = 0;
    const feed = (buf) => {
      let bytes = new Uint8Array(buf);
      if (carry && carry.length) {
        const joined = new Uint8Array(carry.length + bytes.length);
        joined.set(carry, 0);
        joined.set(bytes, carry.length);
        bytes = joined;
      }
      const rows = Math.floor(bytes.length / this.rowLength);
      const used = rows * this.rowLength;
      carry = used < bytes.length ? bytes.slice(used) : null;
      if (rows > 0) {
        const own = used === bytes.byteLength && bytes.byteOffset === 0 && bytes.buffer.byteLength === used
          ? bytes.buffer : bytes.slice(0, used).buffer;
        this.pushDataBuffer(own, rows);
      }
      done += buf.byteLength;
      if (this._iasProg) this._iasProg.update(done, total);
      this._detail(true, done / total);
    };
    const ranges = [];
    for (let a = this.FIRST_RANGE; a < total; a += this.RANGE_CHUNK) ranges.push([a, Math.min(total, a + this.RANGE_CHUNK) - 1]);
    const getRange = async (r) => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(src, { signal, headers: { Range: "bytes=" + r[0] + "-" + r[1] } });
        if (res.status === 206) return res.arrayBuffer();
        if (attempt >= 2) throw new Error("Range request failed: HTTP " + res.status);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    };
    const inflight = [];
    let next = 0;
    try {
      // the rest starts downloading now, in parallel with the first chunk
      while (next < ranges.length && inflight.length < this.RANGE_PARALLEL) inflight.push(getRange(ranges[next++]));
      feed(await first.arrayBuffer());
      await this._afterFirst();
      while (inflight.length) {
        const buf = await inflight.shift();
        if (this.removed || !this.worker) {
          inflight.forEach((p) => p.catch(() => {}));
          return false;
        }
        if (next < ranges.length) inflight.push(getRange(ranges[next++]));
        feed(buf);
      }
    } catch (error) {
      inflight.forEach((p) => p.catch(() => {}));
      if (this._iasCancelled || this.removed) return false;
      throw error;
    }
    this._finishLoad();
    return true;
  },
  _finishLoad: function () {
    this._loading = false;
    this._lastSortKey = null; // sort once more with everything
    this._lastSortAt = 0;
    if (!this._isLod) {
      if (this._iasProg) this._iasProg.done();
      this._iasProg = null;
      this._detail(false);
    }
    const ms = Math.round(performance.now() - (this._t0 || 0));
    this._iasBounds = null; // new data: getLocalBounds() measures again
    try { this.el.emit("splat-loaded", { ms, count: this.loadedVertexCount, lod: this._isLod, src: this._curSrc }, false); } catch (err) {}
    this._iasCheckReady();
  },
  // "splat-data-ready": the file is read AND the worker has unpacked every splat, so
  // centerAndScaleData (and getLocalBounds) is complete ("splat-loaded" comes before that).
  _iasCheckReady: function () {
    if (this._loading || !this.loadedVertexCount || this._iasReadyFor === this._curSrc + "|" + this.loadedVertexCount) return;
    if ((this._iasProcessed || 0) < this.loadedVertexCount) return;
    this._iasReadyFor = this._curSrc + "|" + this.loadedVertexCount;
    this._iasBounds = null;
    try { this.el.emit("splat-data-ready", { count: this.loadedVertexCount, lod: this._isLod, src: this._curSrc }, false); } catch (err) {}
  },
  // Visual bounding box of the loaded splats in this entity's local space (metres), or null.
  // The shader draws a splat stored at (x, y, z) at local (x, -y, z) (see getModelViewMatrix),
  // so y is flipped here. Robust: the 0.5 % / 99.5 % percentile on each axis, so a few stray
  // floaters far away don't drag the centre; splats hidden by displayRadius are left out.
  // Used by the editor to centre a placed splat over its origin and to aim the orbit camera.
  getLocalBounds: function () {
    const n = Math.min(this.loadedVertexCount || 0, this._iasProcessed || 0, this.centerAndScaleData ? this.centerAndScaleData.length / 4 : 0);
    if (!n) return null;
    if (this._iasBounds && this._iasBounds.n === n) return this._iasBounds;
    const d = this.centerAndScaleData;
    const r = this.data.displayRadius || { x: 10, y: 10, z: 10 };
    const step = Math.max(1, Math.floor(n / 200000)); // a sample is plenty for percentiles
    const xs = [], ys = [], zs = [];
    for (let i = 0; i < n; i += step) {
      const x = d[i * 4], y = d[i * 4 + 1], z = d[i * 4 + 2];
      if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
      if (Math.abs(x) > r.x || Math.abs(y) > r.y || Math.abs(z) > r.z) continue;
      xs.push(x); ys.push(-y); zs.push(z);
    }
    if (!xs.length) return null;
    const pick = (arr) => {
      const a = Float32Array.from(arr).sort();
      const lo = a[Math.floor(0.005 * (a.length - 1))], hi = a[Math.ceil(0.995 * (a.length - 1))];
      return [lo, hi];
    };
    const bx = pick(xs), by = pick(ys), bz = pick(zs);
    this._iasBounds = { n: n, min: { x: bx[0], y: by[0], z: bz[0] }, max: { x: bx[1], y: by[1], z: bz[1] } };
    return this._iasBounds;
  },
  // Subtle "Loading detail…" note for readers (exported pages have no progress stack).
  _detail: function (show, frac) {
    if (window.IAS && IAS.progress && typeof IAS.progress.start === "function") return;
    let n = this._detailEl;
    if (!show) {
      if (n) n.remove();
      this._detailEl = null;
      return;
    }
    if (this._firstFrameMs == null && !this._prev) return; // nothing drawn yet: keep the screen calm
    if (!n) {
      n = this._detailEl = document.createElement("div");
      n.setAttribute("role", "status");
      n.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483000;pointer-events:none;" +
        "font:12px/1.2 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.45);padding:5px 9px;border-radius:999px;opacity:.85";
      document.body.appendChild(n);
    }
    n.textContent = "Loading detail… " + (frac > 0 ? Math.min(99, Math.round(frac * 100)) + "%" : "");
  },
  _stashPrev: function () {
    this._dropPrev();
    this._prev = {
      count: this.loadedVertexCount,
      worker: this.worker, workerUrl: this.workerUrl, mesh: this.mesh,
      t1: this.centerAndScaleTexture, t2: this.covAndColorTexture,
    };
    this.worker = null; this.workerUrl = null; this.mesh = null;
    this.centerAndScaleTexture = null; this.covAndColorTexture = null;
  },
  _dropPrev: function () {
    const p = this._prev;
    if (!p) return;
    this._prev = null;
    if (p.worker) p.worker.terminate();
    if (p.workerUrl) URL.revokeObjectURL(p.workerUrl);
    if (p.mesh) {
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    if (p.t1) p.t1.dispose();
    if (p.t2) p.t2.dispose();
    if (this.mesh) this.mesh.visible = true;
  },
  parseData: async function (data, src) {
    const reader = data.body.getReader();

    let glInitialized = false;
    let bytesDownloaded = 0;
    let bytesProcesses = 0;
    let _totalDownloadBytes = data.headers.get("Content-Length");
    let totalDownloadBytes = _totalDownloadBytes
      ? parseInt(_totalDownloadBytes)
      : undefined;
    // A gzip-encoded response reports the compressed length: don't size buffers from it.
    if (data.headers.get("Content-Encoding")) totalDownloadBytes = undefined;

    if (totalDownloadBytes && window.IAS_PERF && IAS_PERF.checkLoad) {
      IAS_PERF.checkLoad("splat", totalDownloadBytes, src);
    }
    if (totalDownloadBytes != undefined) {
      let numVertexes = Math.floor(totalDownloadBytes / this.rowLength);
      await this.initGL(numVertexes);
      glInitialized = true;
    }

    const chunks = [];
    let isPly = /\.ply$/i.test(src);
    let processed = 0; // pushes so far: the first one is small so it shows quickly

    while (true) {
      try {
        const { value, done } = await reader.read();
        if (this.removed || !this.worker) {
          reader.cancel();
          return false;
        }
        if (done) {
          break;
        }
        bytesDownloaded += value.length;
        if (this._iasProg) this._iasProg.update(bytesDownloaded, totalDownloadBytes);
        if (totalDownloadBytes) this._detail(true, bytesDownloaded / totalDownloadBytes);
        chunks.push(value);

        const bytesRemains = bytesDownloaded - bytesProcesses;
        // First push at 256 KB (~8k splats) so a frame appears almost at once,
        // later ones at 2 MB (fewer messages and texture uploads).
        const PROCESS_THRESHOLD = processed === 0 ? 1024 * 256 : 1024 * 1024 * 2;
        if (!isPly && totalDownloadBytes && bytesRemains > PROCESS_THRESHOLD) {
          let vertexCount = Math.floor(bytesRemains / this.rowLength);
          // the first push stays small even when the stream hands over a huge chunk
          if (processed === 0) vertexCount = Math.min(vertexCount, this.FIRST_SPLATS);
          const concatenatedChunksbuffer = new Uint8Array(bytesRemains);
          let offset = 0;
          for (const chunk of chunks) {
            concatenatedChunksbuffer.set(chunk, offset);
            offset += chunk.length;
          }
          chunks.length = 0;
          if (bytesRemains > vertexCount * this.rowLength) {
            const extra_data = new Uint8Array(
              bytesRemains - vertexCount * this.rowLength
            );
            extra_data.set(
              concatenatedChunksbuffer.subarray(
                bytesRemains - extra_data.length,
                bytesRemains
              ),
              0
            );
            chunks.push(extra_data);
          }
          const buffer = new Uint8Array(vertexCount * this.rowLength);
          buffer.set(
            concatenatedChunksbuffer.subarray(0, buffer.byteLength),
            0
          );
          this.pushDataBuffer(buffer.buffer, vertexCount);
          processed++;
          bytesProcesses += vertexCount * this.rowLength;
          if (processed === 1) await this._afterFirst();
        }
      } catch (error) {
        if (this._iasCancelled) return false;
        console.error(error);
        if (this._iasProg) this._iasProg.fail("Splat download interrupted");
        this._iasProg = null;
        this._detail(false);
        this._loading = false;
        return false;
      }
    }

    if (bytesDownloaded - bytesProcesses > 0) {
      // Concatenate the chunks into a single Uint8Array
      let concatenatedChunks = new Uint8Array(
        chunks.reduce((acc, chunk) => acc + chunk.length, 0)
      );
      let offset = 0;
      for (const chunk of chunks) {
        concatenatedChunks.set(chunk, offset);
        offset += chunk.length;
      }
      if (isPly) {
        concatenatedChunks = new Uint8Array(
          this.processPlyBuffer(concatenatedChunks.buffer)
        );
      }

      let numVertexes = Math.floor(
        concatenatedChunks.byteLength / this.rowLength
      );
      if (!glInitialized) {
        await this.initGL(numVertexes);
        glInitialized = true;
      }
      if (numVertexes * this.rowLength !== concatenatedChunks.byteLength) {
        concatenatedChunks = concatenatedChunks.slice(0, numVertexes * this.rowLength);
      }
      // Nothing drawn yet (small file, unknown size or .ply): show a first slice, then the rest.
      if (processed === 0 && numVertexes > this.FIRST_SPLATS * 2) {
        const head = concatenatedChunks.slice(0, this.FIRST_SPLATS * this.rowLength);
        this.pushDataBuffer(head.buffer, this.FIRST_SPLATS);
        await this._afterFirst();
        if (this.removed || !this.worker) return false;
        concatenatedChunks = concatenatedChunks.slice(this.FIRST_SPLATS * this.rowLength);
        numVertexes -= this.FIRST_SPLATS;
      }
      this.pushDataBuffer(concatenatedChunks.buffer, numVertexes);
    }
    this._finishLoad();
    return true;
  },
  // Shows download progress in the editor's IAS.progress stack, if present.
  _iasStartProgress: function (src) {
    if (this._iasProg) this._iasProg.done();
    this._iasProg = null;
    this._iasCancelled = false;
    this._iasAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
    const ias = typeof window !== "undefined" ? window.IAS : null;
    if (!ias || !ias.progress || typeof ias.progress.start !== "function") return;
    const self = this;
    const name = /^blob:|^data:/.test(String(src)) ? "uploaded splat" : String(src).split(/[?#]/)[0].split("/").pop();
    this._iasProg = ias.progress.start({
      id: "splat-" + (this.el && this.el.id ? this.el.id : Math.random().toString(36).slice(2)),
      label: "Loading splat: " + name,
      cancellable: !!this._iasAbort,
      onCancel: function () {
        self._iasCancelled = true;
        self._iasProg = null;
        if (self._iasAbort) self._iasAbort.abort();
      },
    });
  },
  pushDataBuffer: function (buffer, vertexCount) {
    if (!this.worker) return;
    if (this.loadedVertexCount + vertexCount > this.maxVertexes) {
      vertexCount = this.maxVertexes - this.loadedVertexCount;
    }
    if (vertexCount <= 0) return;

    // Send raw buffer to worker for heavy math processing
    this.worker.postMessage({
      method: "preprocess",
      buffer: buffer,
      vertexCount: vertexCount,
      loadedVertexCount: this.loadedVertexCount
    }, [buffer]);
    
    // Update offset immediately to prevent race conditions during async ingestion
    this.loadedVertexCount += vertexCount;
  },
  tick: function (time, timeDelta) {
    if (this.sortReady) {
      // ias-perf.js: sort less often on slower tiers.
      let sortMs = window.IAS_PERF && IAS_PERF.splat ? IAS_PERF.splat.sortIntervalMs : 0;
      // While streaming, new splats arrive many times a second: re-sort at most ~5x/s
      // (the first sort is immediate so the first chunk shows at once).
      if (this._loading && this._lastSortCount > 0) sortMs = Math.max(sortMs, 200);
      if (sortMs > 0 && this._lastSortAt && this._lastSortCount > 0 && time - this._lastSortAt < sortMs) return;
      this.sortReady = false;

      // Always use the active camera from the scene
      const activeCamera = this.el.sceneEl.camera;
      if (!activeCamera) {
          this.sortReady = true;
          return;
      }
      
      // Ensure camera matrix is up to date
      activeCamera.updateMatrixWorld();

      let camera_mtx = this.getModelViewMatrix(activeCamera).elements;
      let view = new Float32Array([
        camera_mtx[2],
        camera_mtx[6],
        camera_mtx[10],
        camera_mtx[14],
      ]);
      let worldToCutout = new THREE.Matrix4();
      if (this.cutout) {
        worldToCutout.copy(this.cutout.matrixWorld);
        worldToCutout.invert();
        worldToCutout.multiply(this.object.matrixWorld);
      }
      // Skip a sort that would give the same order (same view, cutout and splat
      // count): saves CPU and lets the editor go idle while nothing moves.
      const sortKey = view.join(",") + "|" + this.loadedVertexCount + "|" + (this.cutout ? worldToCutout.elements.join(",") : "");
      if (sortKey === this._lastSortKey) {
        this.sortReady = true;
        return;
      }
      this._lastSortKey = sortKey;
      this._lastSortAt = time;
      this._lastSortCount = this.loadedVertexCount;
      // keep the LOD preview that is still on screen in the right order too
      const prev = this._prev;
      if (prev && prev.worker && prev.sortReady !== false) {
        prev.sortReady = false;
        prev.worker.postMessage({ method: "sort", view: view.slice().buffer, cutout: this.cutout ? new Float32Array(worldToCutout.elements) : undefined });
      }
      this.worker.postMessage(
        {
          method: "sort",
          view: view.buffer,
          cutout: this.cutout
            ? new Float32Array(worldToCutout.elements)
            : undefined,
        },
        [view.buffer]
      );
    }
  },
  getProjectionMatrix: function (camera) {
    if (!camera) {
      camera = this.el.sceneEl.camera;
    }
    let mtx = camera.projectionMatrix.clone();
    mtx.elements[4] *= -1;
    mtx.elements[5] *= -1;
    mtx.elements[6] *= -1;
    mtx.elements[7] *= -1;
    return mtx;
  },
  getModelViewMatrix: function (camera) {
    if (!camera) {
      camera = this.el.sceneEl.camera;
    }
    const viewMatrix = camera.matrixWorld.clone();
    viewMatrix.elements[1] *= -1.0;
    viewMatrix.elements[4] *= -1.0;
    viewMatrix.elements[6] *= -1.0;
    viewMatrix.elements[9] *= -1.0;
    viewMatrix.elements[13] *= -1.0;
    const mtx = this.object.matrixWorld.clone();
    mtx.invert();
    mtx.elements[1] *= -1.0;
    mtx.elements[4] *= -1.0;
    mtx.elements[6] *= -1.0;
    mtx.elements[9] *= -1.0;
    mtx.elements[13] *= -1.0;
    mtx.multiply(viewMatrix);
    mtx.invert();
    return mtx;
  },
  createWorker: function (self) {
    // Sort data: x, y, z, importance per splat (4 floats), indexed like the textures.
    let centers = undefined;
    let count = 0;
    const ensure = function (n) {
      if (centers && centers.length >= n * 4) return;
      const cap = Math.max(n, centers ? (centers.length / 4) * 2 : 0, 65536);
      const next = new Float32Array(cap * 4);
      if (centers) next.set(centers.subarray(0, count * 4));
      centers = next;
    };

    // multiply: matrix4x4 * vector3
    const mul = function mul(e, x, y, z) {
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);

      return [
        (e[0] * x + e[4] * y + e[8] * z + e[12]) * w,
        (e[1] * x + e[5] * y + e[9] * z + e[13]) * w,
        (e[2] * x + e[6] * y + e[10] * z + e[14]) * w,
      ];
    };

    // dot: vector3 * vector3
    const dot = function dot(vec1, vec2) {
      return vec1[0] * vec2[0] + vec1[1] * vec2[1] + vec1[2] * vec2[2];
    };

    const sortSplats = function (matrices, vertexCount, view, cutout = undefined) {
      const threshold = -0.0001;

      let maxDepth = -Infinity,
        minDepth = Infinity;
      const depthList = new Float32Array(vertexCount);
      const validIndexList = new Int32Array(vertexCount);
      let validCount = 0;

      for (let i = 0; i < vertexCount; i++) {
        const base = i * 4;
        const depth =
          view[0] * matrices[base] +
          view[1] * matrices[base + 1] +
          view[2] * matrices[base + 2] +
          view[3];

        if (cutout !== undefined) {
          const posX = matrices[base],
            posY = matrices[base + 1],
            posZ = matrices[base + 2];
          const cutoutSpacePos = mul(cutout, posX, -posY, posZ);

          if (
            cutoutSpacePos[0] < -0.5 ||
            cutoutSpacePos[0] > 0.5 ||
            cutoutSpacePos[1] < -0.5 ||
            cutoutSpacePos[1] > 0.5 ||
            cutoutSpacePos[2] < -0.5 ||
            cutoutSpacePos[2] > 0.5
          )
            continue;
        }

        if (depth < 0 && matrices[base + 3] > threshold * depth) {
          depthList[validCount] = depth;
          validIndexList[validCount++] = i;
          if (depth > maxDepth) maxDepth = depth;
          if (depth < minDepth) minDepth = depth;
        }
      }

      if (validCount === 0) return new Uint32Array(0);

      const depthInv =
        maxDepth !== minDepth ? 65535 / (maxDepth - minDepth) : 1;
      const counts = new Uint32Array(65536);
      for (let i = 0; i < validCount; i++) {
        counts[((depthList[i] - minDepth) * depthInv) | 0]++;
      }

      for (let i = 1; i < 65536; i++) counts[i] += counts[i - 1];

      const sortedIndices = new Uint32Array(validCount);
      for (let i = validCount - 1; i >= 0; i--) {
        const depthBin = ((depthList[i] - minDepth) * depthInv) | 0;
        sortedIndices[--counts[depthBin]] = validIndexList[i];
      }

      return sortedIndices;
    };

    self.onmessage = (e) => {
      if (e.data.method == "preprocess") {
        const { buffer, vertexCount, loadedVertexCount } = e.data;
        const u_buffer = new Uint8Array(buffer);
        const f_buffer = new Float32Array(buffer);
        
        const centerAndScaleChunk = new Float32Array(vertexCount * 4);
        const covAndColorChunk = new Uint32Array(vertexCount * 4);
        ensure(loadedVertexCount + vertexCount);
        const new_matrices = centers;

        const covAndColorChunk_uint8 = new Uint8ClampedArray(covAndColorChunk.buffer);
        const covAndColorChunk_int16 = new Int16Array(covAndColorChunk.buffer);

        for (let i = 0; i < vertexCount; i++) {
          const x = (u_buffer[32 * i + 28 + 1] - 128) / 128.0;
          const y = (u_buffer[32 * i + 28 + 2] - 128) / 128.0;
          const z = -(u_buffer[32 * i + 28 + 3] - 128) / 128.0;
          const w = (u_buffer[32 * i + 28 + 0] - 128) / 128.0;

          const cx = f_buffer[8 * i + 0];
          const cy = f_buffer[8 * i + 1];
          const cz = -f_buffer[8 * i + 2];

          const sx = f_buffer[8 * i + 3 + 0];
          const sy = f_buffer[8 * i + 3 + 1];
          const sz = f_buffer[8 * i + 3 + 2];

          const opac = u_buffer[32 * i + 24 + 3] / 255.0;

          // Matrix from quaternion and scale
          const x2 = x + x, y2 = y + y, z2 = z + z;
          const xx = x * x2, xy = x * y2, xz = x * z2;
          const yy = y * y2, yz = y * z2, zz = z * z2;
          const wx = w * x2, wy = w * y2, wz = w * z2;

          let r0 = (1 - (yy + zz)) * sx;
          let r1 = (xy - wz) * sx;
          let r2 = (xz + wy) * sx;

          let r4 = (xy + wz) * sy;
          let r5 = (1 - (xx + zz)) * sy;
          let r6 = (yz - wx) * sy;

          let r8 = (xz - wy) * sz;
          let r9 = (yz + wx) * sz;
          let r10 = (1 - (xx + yy)) * sz;

          // Covariance = M * M^T
          const c0 = r0 * r0 + r4 * r4 + r8 * r8;
          const c1 = r0 * r1 + r4 * r5 + r8 * r9;
          const c2 = r0 * r2 + r4 * r6 + r8 * r10;
          const c5 = r1 * r1 + r5 * r5 + r9 * r9;
          const c6 = r1 * r2 + r5 * r6 + r9 * r10;
          const c10 = r2 * r2 + r6 * r6 + r10 * r10;

          const max_v = Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2), Math.abs(c5), Math.abs(c6), Math.abs(c10));
          
          centerAndScaleChunk[i * 4 + 0] = cx;
          centerAndScaleChunk[i * 4 + 1] = cy;
          centerAndScaleChunk[i * 4 + 2] = cz;
          centerAndScaleChunk[i * 4 + 3] = max_v / 32767.0;

          const factor = 32767.0 / max_v;
          covAndColorChunk_int16[i * 8 + 0] = c0 * factor;
          covAndColorChunk_int16[i * 8 + 1] = c1 * factor;
          covAndColorChunk_int16[i * 8 + 2] = c2 * factor;
          covAndColorChunk_int16[i * 8 + 3] = c5 * factor;
          covAndColorChunk_int16[i * 8 + 4] = c6 * factor;
          covAndColorChunk_int16[i * 8 + 5] = c10 * factor;

          covAndColorChunk_uint8[i * 16 + 12] = u_buffer[32 * i + 24 + 0];
          covAndColorChunk_uint8[i * 16 + 13] = u_buffer[32 * i + 24 + 1];
          covAndColorChunk_uint8[i * 16 + 14] = u_buffer[32 * i + 24 + 2];
          covAndColorChunk_uint8[i * 16 + 15] = u_buffer[32 * i + 24 + 3];

          // Store for sorting (at the same index as in the textures)
          const base = (loadedVertexCount + i) * 4;
          new_matrices[base + 0] = cx;
          new_matrices[base + 1] = cy;
          new_matrices[base + 2] = cz;
          new_matrices[base + 3] = Math.max(sx, sy, sz) * opac;
        }
        count = Math.max(count, loadedVertexCount + vertexCount);

        self.postMessage({
          method: "preprocessed",
          centerAndScaleChunk: centerAndScaleChunk.buffer,
          covAndColorChunk: covAndColorChunk.buffer,
          vertexCount,
          loadedVertexCount
        }, [centerAndScaleChunk.buffer, covAndColorChunk.buffer]);
        return;
      }
      if (e.data.method == "clear") {
        centers = undefined;
        count = 0;
      }
      if (e.data.method == "push") {
        // legacy: 4x4 matrices per splat (translation in 12..14, importance in 15)
        const m = new Float32Array(e.data.matrices);
        const n = m.length / 16;
        ensure(count + n);
        for (let i = 0; i < n; i++) {
          centers[(count + i) * 4] = m[i * 16 + 12];
          centers[(count + i) * 4 + 1] = m[i * 16 + 13];
          centers[(count + i) * 4 + 2] = m[i * 16 + 14];
          centers[(count + i) * 4 + 3] = m[i * 16 + 15];
        }
        count += n;
      }
      if (e.data.method == "sort") {
        if (centers === undefined || count === 0) {
          const sortedIndexes = new Uint32Array(1);
          self.postMessage({ sortedIndexes, count: 0 }, [sortedIndexes.buffer]);
        } else {
          const view = new Float32Array(e.data.view);
          const cutout =
            e.data.cutout !== undefined
              ? new Float32Array(e.data.cutout)
              : undefined;
          const sortedIndexes = sortSplats(centers, count, view, cutout);
          self.postMessage({ sortedIndexes, count }, [sortedIndexes.buffer]);
        }
      }
    };
  },
  processPlyBuffer: function (inputBuffer) {
    const ubuf = new Uint8Array(inputBuffer);
    const header = new TextDecoder().decode(ubuf.slice(0, 1024 * 10));
    const header_end = "end_header\n";
    const header_end_index = header.indexOf(header_end);
    if (header_end_index < 0)
      throw new Error("Unable to read .ply file header");

    const vertexCount = parseInt(/element vertex (\d+)\n/.exec(header)[1]);
    let row_offset = 0,
      offsets = {},
      types = {};
    const TYPE_MAP = {
      double: "getFloat64",
      int: "getInt32",
      uint: "getUint32",
      float: "getFloat32",
      short: "getInt16",
      ushort: "getUint16",
      uchar: "getUint8",
    };

    for (let prop of header
      .slice(0, header_end_index)
      .split("\n")
      .filter((k) => k.startsWith("property "))) {
      const [p, type, name] = prop.split(" ");
      types[name] = TYPE_MAP[type] || "getInt8";
      offsets[name] = row_offset;
      row_offset += parseInt(types[name].replace(/[^\d]/g, "")) / 8;
    }

    const dataView = new DataView(
      inputBuffer,
      header_end_index + header_end.length
    );
    const rowLength = 3 * 4 + 3 * 4 + 4 + 4;
    const buffer = new ArrayBuffer(rowLength * vertexCount);

    console.time("calculate importance");
    const sizeList = new Float32Array(vertexCount);
    const sizeIndex = new Uint32Array(vertexCount);
    for (let row = 0; row < vertexCount; row++) {
      sizeIndex[row] = row;
      if (types["scale_0"]) {
        const scale0 = Math.exp(
          dataView[types["scale_0"]](
            row * row_offset + offsets["scale_0"],
            true
          )
        );
        const scale1 = Math.exp(
          dataView[types["scale_1"]](
            row * row_offset + offsets["scale_1"],
            true
          )
        );
        const scale2 = Math.exp(
          dataView[types["scale_2"]](
            row * row_offset + offsets["scale_2"],
            true
          )
        );
        const opacity =
          1 /
          (1 +
            Math.exp(
              -dataView[types["opacity"]](
                row * row_offset + offsets["opacity"],
                true
              )
            ));
        sizeList[row] = scale0 * scale1 * scale2 * opacity;
      }
    }
    console.timeEnd("calculate importance");

    console.time("sort");
    sizeIndex.sort((b, a) => sizeList[a] - sizeList[b]);
    console.timeEnd("sort");

    console.time("build buffer");
    for (let j = 0; j < vertexCount; j++) {
      const row = sizeIndex[j];
      const position = new Float32Array(buffer, j * rowLength, 3);
      const scales = new Float32Array(buffer, j * rowLength + 4 * 3, 3);
      const rgba = new Uint8ClampedArray(
        buffer,
        j * rowLength + 4 * 3 + 4 * 3,
        4
      );
      const rot = new Uint8ClampedArray(
        buffer,
        j * rowLength + 4 * 3 + 4 * 3 + 4,
        4
      );

      if (types["scale_0"]) {
        const rot0 = dataView[types["rot_0"]](
          row * row_offset + offsets["rot_0"],
          true
        );
        const rot1 = dataView[types["rot_1"]](
          row * row_offset + offsets["rot_1"],
          true
        );
        const rot2 = dataView[types["rot_2"]](
          row * row_offset + offsets["rot_2"],
          true
        );
        const rot3 = dataView[types["rot_3"]](
          row * row_offset + offsets["rot_3"],
          true
        );
        const qlen = Math.sqrt(rot0 ** 2 + rot1 ** 2 + rot2 ** 2 + rot3 ** 2);

        rot[0] = (rot0 / qlen) * 128 + 128;
        rot[1] = (rot1 / qlen) * 128 + 128;
        rot[2] = (rot2 / qlen) * 128 + 128;
        rot[3] = (rot3 / qlen) * 128 + 128;

        scales[0] = Math.exp(
          dataView[types["scale_0"]](
            row * row_offset + offsets["scale_0"],
            true
          )
        );
        scales[1] = Math.exp(
          dataView[types["scale_1"]](
            row * row_offset + offsets["scale_1"],
            true
          )
        );
        scales[2] = Math.exp(
          dataView[types["scale_2"]](
            row * row_offset + offsets["scale_2"],
            true
          )
        );
      } else {
        scales[0] = scales[1] = scales[2] = 0.01;
        rot[0] = 255;
        rot[1] = rot[2] = rot[3] = 0;
      }

      position[0] = dataView[types["x"]](row * row_offset + offsets["x"], true);
      position[1] = dataView[types["y"]](row * row_offset + offsets["y"], true);
      position[2] = dataView[types["z"]](row * row_offset + offsets["z"], true);

      if (types["f_dc_0"]) {
        const SH_C0 = 0.28209479177387814;
        rgba[0] =
          (0.5 +
            SH_C0 *
              dataView[types["f_dc_0"]](
                row * row_offset + offsets["f_dc_0"],
                true
              )) *
          255;
        rgba[1] =
          (0.5 +
            SH_C0 *
              dataView[types["f_dc_1"]](
                row * row_offset + offsets["f_dc_1"],
                true
              )) *
          255;
        rgba[2] =
          (0.5 +
            SH_C0 *
              dataView[types["f_dc_2"]](
                row * row_offset + offsets["f_dc_2"],
                true
              )) *
          255;
      } else {
        rgba[0] = dataView[types["red"]](
          row * row_offset + offsets["red"],
          true
        );
        rgba[1] = dataView[types["green"]](
          row * row_offset + offsets["green"],
          true
        );
        rgba[2] = dataView[types["blue"]](
          row * row_offset + offsets["blue"],
          true
        );
      }
      rgba[3] = types["opacity"]
        ? (1 /
            (1 +
              Math.exp(
                -dataView[types["opacity"]](
                  row * row_offset + offsets["opacity"],
                  true
                )
              ))) *
          255
        : 255;
    }
    console.timeEnd("build buffer");
    return buffer;
  },
  disposeSplat: function () {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
    if (this.mesh) {
      if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
      if (this.mesh.geometry) this.mesh.geometry.dispose();
      if (this.mesh.material) this.mesh.material.dispose();
      this.mesh = null;
    }
    if (this.centerAndScaleTexture) {
      this.centerAndScaleTexture.dispose();
      this.centerAndScaleTexture = null;
    }
    if (this.covAndColorTexture) {
      this.covAndColorTexture.dispose();
      this.covAndColorTexture = null;
    }
    this.sortReady = false;
  },
  remove: function () {
    this.removed = true;
    this._loadToken = (this._loadToken || 0) + 1;
    this._loading = false;
    this._detail(false);
    this._dropPrev();
    if (this._iasProg) this._iasProg.fail("Splat removed before it finished loading");
    this._iasProg = null;
    this.disposeSplat();
  },
  setColorEffect: function (effect) {
    this.data.colorEffect = effect;
    if (this.mesh && this.mesh.material) {
      this.mesh.material.uniforms.colorEffect.value = effect;
      this.mesh.material.uniformsNeedUpdate = true;
    }
  },
  setSingleColor: function (color) {
    this.data.singleColor = color;
    if (this.mesh && this.mesh.material) {
      const singleColor = new THREE.Color(color);
      this.mesh.material.uniforms.singleColor.value.set(
        singleColor.r,
        singleColor.g,
        singleColor.b
      );
      this.mesh.material.uniformsNeedUpdate = true;
    }
  },
  setDisplayRadius: function (radius) {
    this.data.displayRadius = radius;
    if (this.mesh && this.mesh.material) {
      this.mesh.material.uniforms.displayRadius.value.copy(radius);
      this.mesh.material.uniformsNeedUpdate = true;
    }
  },
});

/* LOD preview files for big .splat uploads (editor). A "lod0" file keeps every
 * EVERY-th splat (antimatter15 rows: 32 bytes = position f32x3, scale f32x3,
 * rgba u8x4, rotation u8x4) with its scale multiplied by SCALE so the thinner
 * cloud still covers the surfaces. It is uploaded next to the original
 * (IAS.upload -> /uploads/…lod0.splat) and the entity's src becomes
 * "<full>#lod0=<preview>", which the component above loads first. */
(function () {
  if (window.IAS_SPLAT_LOD) return;
  const ROW = 32;
  const api = {
    THRESHOLD: 30 * 1024 * 1024,
    EVERY: 10,
    SCALE: 1.58, // ~EVERY^0.2: fills most gaps without visibly blobbing
    make: function (buffer, every, scale) {
      every = every || api.EVERY;
      scale = scale || api.SCALE;
      const n = Math.floor(buffer.byteLength / ROW);
      const m = Math.ceil(n / every);
      const src = new Uint8Array(buffer, 0, n * ROW);
      const out = new Uint8Array(m * ROW);
      const f = new Float32Array(out.buffer);
      for (let i = 0, j = 0; i < n; i += every, j++) {
        out.set(src.subarray(i * ROW, i * ROW + ROW), j * ROW);
        f[j * 8 + 3] *= scale;
        f[j * 8 + 4] *= scale;
        f[j * 8 + 5] *= scale;
      }
      return out.buffer;
    },
    // file: the original File/Blob; url: its /uploads/ URL; splatEl: the entity with gaussian-splatting.
    attach: async function (file, url, splatEl) {
      try {
        if (!file || file.size < api.THRESHOLD || !/\.splat$/i.test(file.name || "")) return null;
        if (!window.IAS || typeof IAS.upload !== "function" || !/^\/?uploads\//.test(String(url))) return null;
        const lod = api.make(await file.arrayBuffer());
        const name = String(file.name).replace(/\.splat$/i, "") + ".lod0.splat";
        const res = await IAS.upload(new File([lod], name, { type: "application/octet-stream" }), { label: "Saving preview of" });
        if (!res || !res.uploaded) return null;
        const full = String(url).split("#lod0=")[0];
        const src = full + "#lod0=" + res.url;
        if (splatEl && splatEl.isConnected) {
          const cur = splatEl.getAttribute("gaussian-splatting");
          if (cur && String(cur.src).split("#lod0=")[0] === full) splatEl.setAttribute("gaussian-splatting", "src", src);
        }
        return src;
      } catch (e) {
        console.warn("[splat] could not make a preview file:", e);
        return null;
      }
    },
  };
  window.IAS_SPLAT_LOD = api;
})();
