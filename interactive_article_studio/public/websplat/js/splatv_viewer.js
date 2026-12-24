/* =====================================================================
 *  WebSplat .splatv viewer — a fork of splaTV by Kevin Kwok (antimatter15)
 *  https://github.com/antimatter15/splaTV   ·  MIT License, (c) 2024 Kevin Kwok
 *  Full licence text in docs/LICENSES.md.
 *
 *  ONLY CHANGE OF SUBSTANCE: stock splaTV drives the shader's `time` uniform as
 *      Math.sin(Date.now() / 1000) / 2 + 1 / 2
 *  which is a fixed PI-second sweep with sinusoidal easing — so a sequence plays
 *  in ~3.14 s no matter how long it actually is, fast through the middle and
 *  stalled at the ends. Here `time` comes from SPLATV_PLAYER instead, which has
 *  an explicit duration, play/pause, scrubbing, loop vs ping-pong, and a choice
 *  of linear or sine easing. Files written by the WebSplat FlipBook GS carry
 *  a `websplat` block in their JSON chunk, so the player configures itself to
 *  match how the file was authored.
 * ===================================================================== */
const SPLATV_PLAYER = {
  duration: 6,          // seconds for one pass
  easing: 'linear',     // 'linear' = constant rate · 'sine' = stock splaTV easing
  bounce: false,        // false = loop, true = ping-pong
  /* Starts PAUSED. A file that begins flipping the instant it loads gives you
   * no chance to look at frame one, and on a long sequence you are already
   * somewhere in the middle before you have found the play button. Press play,
   * or scrub. */
  playing: false,
  t: 0,                 // last emitted time, always 0..1
  meta: null,
  _base: Date.now(),
  onmeta: null,
  // u -> t, and its inverse, so scrubbing can rebase the clock correctly
  _ease(u) { return this.easing === 'sine' ? 0.5 - 0.5 * Math.cos(Math.PI * u) : u; },
  _unease(t) { return this.easing === 'sine' ? Math.acos(1 - 2 * Math.min(1, Math.max(0, t))) / Math.PI : t; },
  now() {
    if (!this.playing) return this.t;
    const d = Math.max(0.05, this.duration);
    let p = ((Date.now() - this._base) / 1000) / d;
    let u;
    if (this.bounce) { u = p % 2; if (u < 0) u += 2; if (u > 1) u = 2 - u; }
    else { u = p % 1; if (u < 0) u += 1; }
    this.t = this._ease(u);
    return this.t;
  },
  seek(t) { this.t = Math.min(1, Math.max(0, t)); this._base = Date.now() - this._unease(this.t) * Math.max(0.05, this.duration) * 1000; },
  setDuration(d) { const t = this.t; this.duration = Math.max(0.05, d); this.seek(t); },
  setEasing(e) { const t = this.t; this.easing = e; this.seek(t); },
  setBounce(b) { const t = this.t; this.bounce = b; this.seek(t); },
  play() { if (!this.playing) { this.playing = true; this.seek(this.t); } },
  pause() { this.now(); this.playing = false; },
  /* Which page of the flipbook is showing at time t. Frame i owns the slot
   * [i/N, (i+1)/N), matching the trbf_centers the exporter wrote, so this
   * agrees exactly with what the temporal RBF would have selected. */
  frameAt(t) {
    const N = this.frames;
    if (!N) return 0;
    const i = Math.floor((t === undefined ? this.t : t) * N);
    return i < 0 ? 0 : (i >= N ? N - 1 : i);
  },
  frames: 0,            // 0 = not a WebSplat flipbook
  // configure from a file's websplat metadata
  adopt(meta) {
    this.meta = meta || null;
    this.frames = 0;
    if (!meta) { this.playing = false; if (this.onmeta) this.onmeta(null); return; }
    // Legacy files carried a pre-compensation for stock splaTV's sine sweep.
    // Flipbooks are authored on a plain linear timeline.
    this.easing = meta.timing === 'sine' ? 'sine' : 'linear';
    if (meta.frames > 1 && Array.isArray(meta.frameOffsets) && Array.isArray(meta.frameCounts)
        && meta.frameOffsets.length === meta.frames && meta.frameCounts.length === meta.frames)
      this.frames = meta.frames;
    if (meta.durationSeconds > 0) this.duration = meta.durationSeconds;
    else if (meta.sourceDurationSeconds > 0) this.duration = meta.sourceDurationSeconds;
    else if (meta.frames > 1) this.duration = meta.frames / 25;
    // a newly opened file shows its first page and waits
    this.playing = false;
    this.seek(0);
    if (this.onmeta) this.onmeta(meta);
  }
};
if (typeof window !== 'undefined') window.SPLATV_PLAYER = SPLATV_PLAYER;

let cameras = [
  {
    id: 0,
    img_name: "00001",
    width: 1959,
    height: 1090,
    position: [-3.0089893469241797, -0.11086489695181866, -3.7527640949141428],
    rotation: [
      [0.876134201218856, 0.06925962026449776, 0.47706599800804744],
      [-0.04747421839895102, 0.9972110940209488, -0.057586739349882114],
      [-0.4797239414934443, 0.027805376500959853, 0.8769787916452908],
    ],
    fy: 1164.6601287484507,
    fx: 1159.5880733038064,
  },
];

let camera = cameras[0];

function createWorker(self) {
  let vertexCount = 0;
  let viewProj;
  let lastProj = [];
  let depthIndex = new Uint32Array();
  let lastVertexCount = 0;
  let positions;

  var _floatView = new Float32Array(1);
  var _int32View = new Int32Array(_floatView.buffer);

  function floatToHalf(float) {
    _floatView[0] = float;
    var f = _int32View[0];
    var sign = (f >> 31) & 0x0001;
    var exp = (f >> 23) & 0x00ff;
    var frac = f & 0x007fffff;
    var newExp;
    if (exp == 0) {
      newExp = 0;
    } else if (exp < 113) {
      newExp = 0;
      frac |= 0x00800000;
      frac = frac >> (113 - exp);
      if (frac & 0x01000000) {
        newExp = 1;
        frac = 0;
      }
    } else if (exp < 142) {
      newExp = exp - 112;
    } else {
      newExp = 31;
      frac = 0;
    }
    return (sign << 15) | (newExp << 10) | (frac >> 13);
  }

  function packHalf2x16(x, y) {
    return (floatToHalf(x) | (floatToHalf(y) << 16)) >>> 0;
  }

  /* WebSplat flipbooks hand us the [start, count) span each frame occupies in
   * the texture. Sorting every span SEPARATELY costs the same total work as one
   * global sort, but it means the renderer can draw a single frame's slice and
   * have it already correctly depth-ordered — so switching pages is free, with
   * no re-sort and no one-frame lag. Null = a stock file, sorted as one span. */
  let segments = null;

  function runSort(viewProj) {
    if (!positions) return;
    if (lastVertexCount == vertexCount) {
      let dist = Math.hypot(...[2, 6, 10].map((k) => lastProj[k] - viewProj[k]));
      if (dist < 0.01) return;
    } else {
      lastVertexCount = vertexCount;
    }

    console.time("sort");
    const segs = segments || [{ start: 0, len: vertexCount }];
    const out = new Uint32Array(vertexCount);
    const sizeList = new Int32Array(vertexCount);
    // Bin count follows the span size: a 200-frame flipbook would otherwise
    // spend most of the sort zeroing a 65536-entry histogram 200 times over.
    let maxLen = 0;
    for (const seg of segs) if (seg.len > maxLen) maxLen = seg.len;
    let BINS = 256;
    while (BINS < maxLen && BINS < 65536) BINS <<= 1;
    const counts0 = new Uint32Array(BINS);
    const starts0 = new Uint32Array(BINS);

    for (const seg of segs) {
      const s = seg.start, n = seg.len;
      if (n <= 0 || s + n > vertexCount) continue;
      let maxDepth = -Infinity, minDepth = Infinity;
      for (let i = 0; i < n; i++) {
        const j = s + i;
        const depth =
          ((viewProj[2] * positions[3 * j + 0] + viewProj[6] * positions[3 * j + 1] + viewProj[10] * positions[3 * j + 2]) * 4096) | 0;
        sizeList[i] = depth;
        if (depth > maxDepth) maxDepth = depth;
        if (depth < minDepth) minDepth = depth;
      }
      // single-pass counting sort. The clamp matters: the deepest splat maps to
      // exactly BINS, one past the end, which silently corrupted the histogram.
      const depthInv = maxDepth > minDepth ? BINS / (maxDepth - minDepth) : 0;
      counts0.fill(0);
      for (let i = 0; i < n; i++) {
        let b = ((sizeList[i] - minDepth) * depthInv) | 0;
        if (b < 0) b = 0; else if (b >= BINS) b = BINS - 1;
        sizeList[i] = b;
        counts0[b]++;
      }
      starts0[0] = 0;
      for (let i = 1; i < BINS; i++) starts0[i] = starts0[i - 1] + counts0[i - 1];
      for (let i = 0; i < n; i++) out[s + starts0[sizeList[i]]++] = s + i;
    }

    console.timeEnd("sort");

    depthIndex = out;
    lastProj = viewProj;
    self.postMessage({ depthIndex, viewProj, vertexCount }, [depthIndex.buffer]);
  }

  const throttledSort = () => {
    if (!sortRunning) {
      sortRunning = true;
      let lastView = viewProj;
      runSort(lastView);
      setTimeout(() => {
        sortRunning = false;
        if (lastView !== viewProj) {
          throttledSort();
        }
      }, 0);
    }
  };

  let sortRunning;

  /* A plain .splat is a still photograph: 32 bytes per gaussian, no time axis
   * at all. The Trainer and the Splatter tab both write it, and being able to
   * open one here is what makes this the single place to look at any WebSplat
   * output rather than one viewer per stage.
   *
   * It becomes a one-page flipbook. The temporal slot is centred at 0.5 and
   * made wide enough that the RBF never dips near splaTV's 0.02 cull threshold
   * anywhere in [0,1], so the cloud is simply always visible whatever the clock
   * is doing — and the host draws it with flipbook mode off, since there is
   * nothing to page between.
   *
   *   in  [0..11] xyz f32 · [12..23] scale f32x3 · [24..27] RGBA u8 · [28..31] quat u8x4
   *   out 16 u32 per gaussian, the layout the shader indexes
   */
  function processSplatBuffer(inputBuffer) {
    const ROW = 32;
    const count = Math.floor(inputBuffer.byteLength / ROW);
    if (!count) throw new Error("that .splat file contains no gaussians");
    const dv = new DataView(inputBuffer);

    const texwidth = 1024 * 4;
    const texheight = Math.ceil((4 * count) / texwidth);
    const texdata = new Uint32Array(texwidth * texheight * 4);
    const texdata_c = new Uint8Array(texdata.buffer);
    const texdata_f = new Float32Array(texdata.buffer);

    for (let i = 0; i < count; i++) {
      const o = i * ROW, b = 16 * i;

      // three.js convention (-Z forward, +Y up) -> splaTV (+Z forward, +Y down):
      // a 180-degree rotation about X, applied to position and quaternion alike.
      texdata_f[b + 0] = dv.getFloat32(o, true);
      texdata_f[b + 1] = -dv.getFloat32(o + 4, true);
      texdata_f[b + 2] = -dv.getFloat32(o + 8, true);

      const qw = dv.getUint8(o + 28) / 255 * 2 - 1;
      const qx = dv.getUint8(o + 29) / 255 * 2 - 1;
      const qy = dv.getUint8(o + 30) / 255 * 2 - 1;
      const qz = dv.getUint8(o + 31) / 255 * 2 - 1;
      texdata[b + 3] = packHalf2x16(-qx, qw);
      texdata[b + 4] = packHalf2x16(-qz, qy);

      // .splat stores LINEAR scale, which is what the shader wants
      texdata[b + 5] = packHalf2x16(dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true));
      texdata[b + 6] = packHalf2x16(dv.getFloat32(o + 20, true), 0);

      texdata_c[4 * (b + 7) + 0] = dv.getUint8(o + 24);
      texdata_c[4 * (b + 7) + 1] = dv.getUint8(o + 25);
      texdata_c[4 * (b + 7) + 2] = dv.getUint8(o + 26);
      texdata_c[4 * (b + 7) + 3] = dv.getUint8(o + 27);

      // no trajectory, no spin
      for (let k = 8; k <= 14; k++) texdata[b + k] = 0;

      // centre 0.5, width 8: exp(-(dt/8)^2) >= 0.996 across the whole timeline
      texdata[b + 15] = packHalf2x16(0.5, 8);
    }

    /* A still cloud carries no camera, and dropping the viewer at the origin
     * routinely lands it inside the model or facing away from it. Measure the
     * centroid and radius here, where the positions are, so the host can frame
     * the thing on arrival. Both are in the FLIPPED (splaTV) space written
     * above, which is the space the view matrix works in. */
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < count; i++) { cx += texdata_f[16 * i]; cy += texdata_f[16 * i + 1]; cz += texdata_f[16 * i + 2]; }
    cx /= count; cy /= count; cz /= count;
    let r2 = 0;
    for (let i = 0; i < count; i++) {
      const dx = texdata_f[16 * i] - cx, dy = texdata_f[16 * i + 1] - cy, dz = texdata_f[16 * i + 2] - cz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > r2) r2 = d;
    }
    const bounds = { center: [cx, cy, cz], radius: Math.sqrt(r2) || 1 };

    self.postMessage({ texdata, texwidth, texheight, staticSplat: true, bounds }, [texdata.buffer]);
    return count;
  }

  function processPlyBuffer(inputBuffer) {
    const ubuf = new Uint8Array(inputBuffer);
    // 10KB ought to be enough for a header...
    const header = new TextDecoder().decode(ubuf.slice(0, 1024 * 10));
    const header_end = "end_header\n";
    const header_end_index = header.indexOf(header_end);
    if (header_end_index < 0) throw new Error("Unable to read .ply file header");
    const vertexCount = parseInt(/element vertex (\d+)\n/.exec(header)[1]);
    console.log("Vertex Count", vertexCount);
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
      const arrayType = TYPE_MAP[type] || "getInt8";
      types[name] = arrayType;
      offsets[name] = row_offset;
      row_offset += parseInt(arrayType.replace(/[^\d]/g, "")) / 8;
    }

    console.log("Bytes per row", row_offset, types, offsets);

    let dataView = new DataView(inputBuffer, header_end_index + header_end.length);
    let row = 0;
    const attrs = new Proxy(
      {},
      {
        get(target, prop) {
          if (!types[prop]) throw new Error(prop + " not found");
          return dataView[types[prop]](row * row_offset + offsets[prop], true);
        },
      }
    );

    console.time("calculate importance");
    let sizeList = new Float32Array(vertexCount);
    let sizeIndex = new Uint32Array(vertexCount);
    for (row = 0; row < vertexCount; row++) {
      sizeIndex[row] = row;
      if (!types["scale_0"]) continue;
      const size = Math.exp(attrs.scale_0) * Math.exp(attrs.scale_1) * Math.exp(attrs.scale_2);
      const opacity = 1 / (1 + Math.exp(-attrs.opacity));
      sizeList[row] = size * opacity;
    }
    console.timeEnd("calculate importance");

    for (let type in types) {
      let min = Infinity,
        max = -Infinity;
      for (row = 0; row < vertexCount; row++) {
        sizeIndex[row] = row;
        min = Math.min(min, attrs[type]);
        max = Math.max(max, attrs[type]);
      }
      console.log(type, min, max);
    }

    console.time("sort");
    sizeIndex.sort((b, a) => sizeList[a] - sizeList[b]);
    console.timeEnd("sort");

    const position_buffer = new Float32Array(3 * vertexCount);

    var texwidth = 1024 * 4; // Set to your desired width
    var texheight = Math.ceil((4 * vertexCount) / texwidth); // Set to your desired height
    var texdata = new Uint32Array(texwidth * texheight * 4); // 4 components per pixel (RGBA)
    var texdata_c = new Uint8Array(texdata.buffer);
    var texdata_f = new Float32Array(texdata.buffer);

    // Real gaussian-splat .ply files (3DGS / 4DGS / Spacetime Gaussians) store
    // colour as SPHERICAL-HARMONIC coefficients, not RGB. The base (0th-order,
    // view-independent) colour is  0.5 + C0 * f_dc , where C0 is the SH DC
    // normalisation constant. Treating f_dc as raw RGB (the old code did
    // `f_dc * 255`) is the classic splaTV colour bug — washed-out / wrong hues.
    // splaTV bakes one colour per gaussian and does not re-evaluate per view, so
    // the DC term is the correct choice; higher bands (view-dependent sheen)
    // can't be represented in this texture format.
    const SH_C0 = 0.28209479177387814;
    const dcToRgb = (dc) => Math.max(0, Math.min(255, (0.5 + SH_C0 * dc) * 255));

    console.time("build buffer");
    for (let j = 0; j < vertexCount; j++) {
      row = sizeIndex[j];

      // x, y, z
      position_buffer[3 * j + 0] = attrs.x;
      position_buffer[3 * j + 1] = attrs.y;
      position_buffer[3 * j + 2] = attrs.z;

      texdata_f[16 * j + 0] = attrs.x;
      texdata_f[16 * j + 1] = attrs.y;
      texdata_f[16 * j + 2] = attrs.z;

      // quaternions
      texdata[16 * j + 3] = packHalf2x16(attrs.rot_0, attrs.rot_1);
      texdata[16 * j + 4] = packHalf2x16(attrs.rot_2, attrs.rot_3);

      // scale
      texdata[16 * j + 5] = packHalf2x16(Math.exp(attrs.scale_0), Math.exp(attrs.scale_1));
      texdata[16 * j + 6] = packHalf2x16(Math.exp(attrs.scale_2), 0);

      // rgb — SH DC coefficient -> base colour
      texdata_c[4 * (16 * j + 7) + 0] = dcToRgb(attrs.f_dc_0);
      texdata_c[4 * (16 * j + 7) + 1] = dcToRgb(attrs.f_dc_1);
      texdata_c[4 * (16 * j + 7) + 2] = dcToRgb(attrs.f_dc_2);

      // opacity
      texdata_c[4 * (16 * j + 7) + 3] = (1 / (1 + Math.exp(-attrs.opacity))) * 255;

      // movement over time
      texdata[16 * j + 8 + 0] = packHalf2x16(attrs.motion_0, attrs.motion_1);
      texdata[16 * j + 8 + 1] = packHalf2x16(attrs.motion_2, attrs.motion_3);
      texdata[16 * j + 8 + 2] = packHalf2x16(attrs.motion_4, attrs.motion_5);
      texdata[16 * j + 8 + 3] = packHalf2x16(attrs.motion_6, attrs.motion_7);
      texdata[16 * j + 8 + 4] = packHalf2x16(attrs.motion_8, 0);

      // rotation over time
      texdata[16 * j + 8 + 5] = packHalf2x16(attrs.omega_0, attrs.omega_1);
      texdata[16 * j + 8 + 6] = packHalf2x16(attrs.omega_2, attrs.omega_3);

      // trbf temporal radial basis function parameters
      texdata[16 * j + 8 + 7] = packHalf2x16(attrs.trbf_center, Math.exp(attrs.trbf_scale));
    }
    console.timeEnd("build buffer");

    console.log("Scene Bytes", texdata.buffer.byteLength);

    self.postMessage({ texdata, texwidth, texheight }, [texdata.buffer]);
  }

  self.onmessage = (e) => {
    if (e.data.segments !== undefined) {
      segments = e.data.segments;   // array of {start,len}, or null for stock files
      lastProj = [];                // force the next sort to actually run
    }
    if (e.data.texture) {
      let texture = e.data.texture;
      vertexCount = Math.floor((texture.byteLength - e.data.remaining) / 4 / 16);
      positions = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i++) {
        positions[3 * i + 0] = texture[16 * i + 0];
        positions[3 * i + 1] = texture[16 * i + 1];
        positions[3 * i + 2] = texture[16 * i + 2];
      }
      /* The orbit camera needs one thing the file does not carry: where the
       * cloud IS. Measure it here, once, while the positions are in hand —
       * a robust centroid (median of a stride) and the radius that encloses
       * 95% of it, so a few stray far-off gaussians cannot fling the framing
       * to the horizon. */
      if (vertexCount > 0) {
        const step = Math.max(1, Math.floor(vertexCount / 20000));
        const xs = [], ys = [], zs = [];
        for (let i = 0; i < vertexCount; i += step) { xs.push(positions[3 * i]); ys.push(positions[3 * i + 1]); zs.push(positions[3 * i + 2]); }
        const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
        const c = [med(xs), med(ys), med(zs)];
        const ds = [];
        for (let i = 0; i < vertexCount; i += step)
          ds.push(Math.hypot(positions[3 * i] - c[0], positions[3 * i + 1] - c[1], positions[3 * i + 2] - c[2]));
        ds.sort((p, q) => p - q);
        const radius = ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.95))] || 1;
        /* Interior or object?
         *
         * The middle of a room is air, so almost no gaussian sits near the
         * centre; an object has substance there. Count what falls inside half
         * the radius: a room gives ~0%, a solid ~12%, a typical object surface
         * ~25%. Below 4% is a shell.
         *
         * (The obvious test — median distance vs radius — does NOT work: a
         * uniformly filled ball has its median at 0.79 R, the same as a box
         * shell, because volume grows as r^3. It was tried and discarded.)
         *
         * This cannot separate a room from a hollow spherical object, and
         * nothing about a bare point cloud can. It errs toward the outside
         * view, which is merely a worse framing rather than a blank one, and
         * scrolling in reaches the interior either way. */
        let inner = 0;
        for (const d of ds) if (d < 0.5 * radius) inner++;
        const interior = radius > 0 && inner / ds.length < 0.04;
        self.postMessage({ bounds: { center: c, radius, interior } });
      }
      throttledSort();
    } else if (e.data.vertexCount) {
      vertexCount = e.data.vertexCount;
    } else if (e.data.view) {
      viewProj = e.data.view;
      throttledSort();
    } else if (e.data.ply) {
      vertexCount = 0;
      vertexCount = processPlyBuffer(e.data.ply);
    } else if (e.data.staticSplat) {
      vertexCount = 0;
      vertexCount = processSplatBuffer(e.data.staticSplat);
    }
  };
}

const vertexShaderSource = `
  #version 300 es
  precision highp float;
  precision highp int;
  
  uniform highp usampler2D u_texture;
  uniform mat4 projection, view;
  uniform vec2 focal;
  uniform vec2 viewport;
  uniform float time;
  // 1.0 when the host is drawing one flipbook page at a time. Every instance in
  // the draw call is then known to belong to the visible frame, so the temporal
  // RBF is redundant: skipping it removes a texture fetch and a pow() per
  // gaussian, and shows each page at full opacity instead of the RBF's
  // fade-in/fade-out. 0.0 = stock 4DGS file, take the original path.
  uniform float flipbook;
  
  in vec2 position;
  in int index;
  
  out vec4 vColor;
  out vec2 vPosition;
  
  void main () {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);

      float topacity = 1.0;
      vec3 tpos = vec3(0.0);
      vec4 trot = vec4(0.0);

      if (flipbook < 0.5) {
        uvec4 motion1 = texelFetch(u_texture, ivec2(((uint(index) & 0x3ffu) << 2) | 3u, uint(index) >> 10), 0);
        vec2 trbf = unpackHalf2x16(motion1.w);
        float dt = time - trbf.x;

        topacity = exp(-1.0 * pow(dt / trbf.y, 2.0));
        if(topacity < 0.02) return;

        uvec4 motion0 = texelFetch(u_texture, ivec2(((uint(index) & 0x3ffu) << 2) | 2u, uint(index) >> 10), 0);

        vec2 m0 = unpackHalf2x16(motion0.x), m1 = unpackHalf2x16(motion0.y), m2 = unpackHalf2x16(motion0.z), 
             m3 = unpackHalf2x16(motion0.w), m4 = unpackHalf2x16(motion1.x); 
      
        trot = vec4(unpackHalf2x16(motion1.y).xy, unpackHalf2x16(motion1.z).xy) * dt;
        tpos = (vec3(m0.xy, m1.x) * dt + vec3(m1.y, m2.xy) * dt*dt + vec3(m3.xy, m4.x) * dt*dt*dt);
      }

      uvec4 static0 = texelFetch(u_texture, ivec2(((uint(index) & 0x3ffu) << 2), uint(index) >> 10), 0);
      
      vec4 cam = view * vec4(uintBitsToFloat(static0.xyz) + tpos, 1);
      vec4 pos = projection * cam;
  
      float clip = 1.2 * pos.w;
      if (pos.z < -clip || pos.x < -clip || pos.x > clip || pos.y < -clip || pos.y > clip) return;
      uvec4 static1 = texelFetch(u_texture, ivec2(((uint(index) & 0x3ffu) << 2) | 1u, uint(index) >> 10), 0);

      vec4 rot = vec4(unpackHalf2x16(static0.w).xy, unpackHalf2x16(static1.x).xy) + trot;
      vec3 scale = vec3(unpackHalf2x16(static1.y).xy, unpackHalf2x16(static1.z).x);
      rot /= sqrt(dot(rot, rot));
  
      mat3 S = mat3(scale.x, 0.0, 0.0, 0.0, scale.y, 0.0, 0.0, 0.0, scale.z);
      mat3 R = mat3(
        1.0 - 2.0 * (rot.z * rot.z + rot.w * rot.w), 2.0 * (rot.y * rot.z - rot.x * rot.w), 2.0 * (rot.y * rot.w + rot.x * rot.z),
        2.0 * (rot.y * rot.z + rot.x * rot.w), 1.0 - 2.0 * (rot.y * rot.y + rot.w * rot.w), 2.0 * (rot.z * rot.w - rot.x * rot.y),
        2.0 * (rot.y * rot.w - rot.x * rot.z), 2.0 * (rot.z * rot.w + rot.x * rot.y), 1.0 - 2.0 * (rot.y * rot.y + rot.z * rot.z));
      mat3 M = S * R;
      mat3 Vrk = 4.0 * transpose(M) * M;
      mat3 J = mat3(
          focal.x / cam.z, 0., -(focal.x * cam.x) / (cam.z * cam.z), 
          0., -focal.y / cam.z, (focal.y * cam.y) / (cam.z * cam.z), 
          0., 0., 0.
      );
  
      mat3 T = transpose(mat3(view)) * J;
      mat3 cov2d = transpose(T) * Vrk * T;
  
      float mid = (cov2d[0][0] + cov2d[1][1]) / 2.0;
      float radius = length(vec2((cov2d[0][0] - cov2d[1][1]) / 2.0, cov2d[0][1]));
      float lambda1 = mid + radius, lambda2 = mid - radius;
  
      if(lambda2 < 0.0) return;
      vec2 diagonalVector = normalize(vec2(cov2d[0][1], lambda1 - cov2d[0][0]));
      vec2 majorAxis = min(sqrt(2.0 * lambda1), 1024.0) * diagonalVector;
      vec2 minorAxis = min(sqrt(2.0 * lambda2), 1024.0) * vec2(diagonalVector.y, -diagonalVector.x);
      
      uint rgba = static1.w;
      vColor = 
        clamp(pos.z/pos.w+1.0, 0.0, 1.0) * 
        vec4(1.0, 1.0, 1.0, topacity) *
        vec4(
          (rgba) & 0xffu, 
          (rgba >> 8) & 0xffu, 
          (rgba >> 16) & 0xffu, 
          (rgba >> 24) & 0xffu) / 255.0;

      vec2 vCenter = vec2(pos) / pos.w;
      gl_Position = vec4(
          vCenter 
          + position.x * majorAxis / viewport 
          + position.y * minorAxis / viewport, 0.0, 1.0);

      vPosition = position;
  }
  `.trim();

const fragmentShaderSource = `
  #version 300 es
  precision highp float;
  
  in vec4 vColor;
  in vec2 vPosition;
  
  out vec4 fragColor;
  
  void main () {
      float A = -dot(vPosition, vPosition);
      if (A < -4.0) discard;
      float B = exp(A) * vColor.a;
      fragColor = vec4(B * vColor.rgb, B);
  }
  
  `.trim();

let defaultViewMatrix = [0.99, 0.01, -0.14, 0, 0.02, 0.99, 0.12, 0, 0.14, -0.12, 0.98, 0, -0.09, -0.26, 0.2, 1];

let viewMatrix = defaultViewMatrix;
async function main() {
  const params = new URLSearchParams(location.search);
  try {
    viewMatrix = JSON.parse(decodeURIComponent(location.hash.slice(1)));
  } catch (err) {}

  const rowLength = 3 * 4 + 3 * 4 + 4 + 4;
  let splatData = new Uint8Array([]);
  // (stock splaTV's fixed `downsample` constant is gone: resolution is now
  //  driven by renderScale below, which adapts to hold the fps target)

  const worker = new Worker(
    URL.createObjectURL(
      new Blob(["(", createWorker.toString(), ")(self)"], {
        type: "application/javascript",
      })
    )
  );

  const canvas = document.getElementById("canvas");
  const fps = document.getElementById("fps");
  //   const camid = document.getElementById("camid");

  let projectionMatrix;

  const gl = canvas.getContext("webgl2", {
    antialias: false,
  });

  const vertexShader = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vertexShader, vertexShaderSource);
  gl.compileShader(vertexShader);
  if (!gl.getShaderParameter(vertexShader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(vertexShader));

  const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fragmentShader, fragmentShaderSource);
  gl.compileShader(fragmentShader);
  if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(fragmentShader));

  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.useProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(program));

  gl.disable(gl.DEPTH_TEST); // Disable depth testing

  // Enable blending
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE_MINUS_DST_ALPHA, gl.ONE);
  gl.blendEquationSeparate(gl.FUNC_ADD, gl.FUNC_ADD);

  const u_projection = gl.getUniformLocation(program, "projection");
  const u_viewport = gl.getUniformLocation(program, "viewport");
  const u_focal = gl.getUniformLocation(program, "focal");
  const u_view = gl.getUniformLocation(program, "view");
  const u_time = gl.getUniformLocation(program, "time");
  const u_flipbook = gl.getUniformLocation(program, "flipbook");

  /* Adaptive resolution. Splat rasterisation is almost entirely fragment-bound,
   * so render scale is the one knob that reliably buys frame rate. `auto` walks
   * it down until we clear the 30 fps target and back up again when there is
   * headroom; the fixed modes pin it. */
  const FPS_TARGET = 30;
  let qualityMode = "auto";      // auto | high | balanced | fast
  let renderScale = 1;           // multiplier on top of devicePixelRatio
  let lastAdapt = 0;

  // set once a WebSplat flipbook is loaded: {offsets, counts, n}
  let flip = null;
  let shownFrame = -1;
  let depthIndexReady = false;   // page spans are only meaningful once sorted

  // positions
  const triangleVertices = new Float32Array([-2, -2, 2, -2, 2, 2, -2, 2]);
  const vertexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, triangleVertices, gl.STATIC_DRAW);
  const a_position = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(a_position);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.vertexAttribPointer(a_position, 2, gl.FLOAT, false, 0, 0);

  var texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);

  var u_textureLocation = gl.getUniformLocation(program, "u_texture");
  gl.uniform1i(u_textureLocation, 0);

  const indexBuffer = gl.createBuffer();
  const a_index = gl.getAttribLocation(program, "index");
  gl.enableVertexAttribArray(a_index);
  gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
  gl.vertexAttribIPointer(a_index, 1, gl.INT, 0, 0);   // (index, size, type, stride, offset)
  gl.vertexAttribDivisor(a_index, 1);

  /* Stock splaTV is a full-window app, so it sized everything from innerWidth /
   * innerHeight. Here the canvas is a panel inside a scrolling page, and those
   * two aspect ratios are not the same — which is exactly why the scene looked
   * horizontally squashed. Everything below is derived from the canvas's own
   * CSS box instead.
   *
   * fx is authored against camera.width, so rescaling it by (backing width /
   * camera.width) keeps the horizontal field of view fixed at whatever the
   * export intended, whatever size the panel happens to be. Using the same
   * focal for fy then keeps pixels square and lets the vertical FOV follow the
   * aspect ratio, instead of stretching the image to fill. */
  const resize = () => {
    const cssW = Math.max(1, canvas.clientWidth || canvas.width);
    const cssH = Math.max(1, canvas.clientHeight || canvas.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.round(cssW * dpr * renderScale));
    const bh = Math.max(1, Math.round(cssH * dpr * renderScale));

    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    gl.viewport(0, 0, bw, bh);

    const f = (camera.fx || bw) * (bw / (camera.width || bw));
    gl.uniform2fv(u_focal, new Float32Array([f, f]));
    gl.uniform2fv(u_viewport, new Float32Array([bw, bh]));

    projectionMatrix = getProjectionMatrix(f, f, bw, bh);
    gl.uniformMatrix4fv(u_projection, false, projectionMatrix);
  };

  window.addEventListener("resize", resize);
  // the canvas is laid out by CSS, so window resize is not the only thing that
  // can change its box (panel collapse, orientation change, zoom)
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => resize()).observe(canvas);
  resize();

  window.SPLATV_SET_QUALITY = (mode) => {
    qualityMode = mode || "auto";
    if (qualityMode === "high") renderScale = 1;
    else if (qualityMode === "balanced") renderScale = 0.75;
    else if (qualityMode === "fast") renderScale = 0.5;
    resize();
  };

  worker.onmessage = (e) => {
    if (e.data.texdata) {
      const { texdata, texwidth, texheight } = e.data;

      if (e.data.staticSplat && e.data.bounds) {
        const { center, radius } = e.data.bounds;
        // identity rotation looks down +Z in splaTV's frame, so backing off
        // along -Z by a couple of radii puts the whole cloud in shot
        cameras = [{
          id: 0, img_name: "splat", width: 1600, height: 900,
          position: [center[0], center[1], center[2] - 2.4 * radius],
          rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
          fx: 1400, fy: 1400,
        }];
        camera = cameras[0];
        viewMatrix = getViewMatrix(camera);
        resize();
      }

      const json = new TextEncoder().encode(
        JSON.stringify([
          {
            type: "splat",
            size: texdata.byteLength,
            texwidth: texwidth,
            texheight: texheight,
            cameras: cameras,
          },
        ])
      );
      const magic = new Uint32Array(2);
      magic[0] = 0x674b;
      magic[1] = json.length;
      const blob = new Blob([magic.buffer, json.buffer, texdata.buffer], {
        type: "application/octet-stream",
      });

      readChunks(new Response(blob).body.getReader(), [{ size: 8, type: "magic" }], chunkHandler);

      /* Converting a .ply is a one-way trip worth keeping, so stock splaTV
       * downloads the result. Converting a .splat is not: the user opened a
       * file to LOOK at it, and handing them a second file they did not ask
       * for is noise. Only the ply path still saves. */
      if (!e.data.staticSplat) {
        const link = document.createElement("a");
        link.download = "model.splatv";
        link.href = URL.createObjectURL(blob);
        document.body.appendChild(link);
        link.click();
      }
    } else if (e.data.bounds) {
      frameBounds(e.data.bounds);
    } else if (e.data.depthIndex) {
      const { depthIndex, viewProj } = e.data;
      gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, depthIndex, gl.DYNAMIC_DRAW);
      vertexCount = e.data.vertexCount;
      depthIndexReady = true;
    }
  };

  /* =====================================================================
   *  Camera: ORBIT, like Simple GS's free-orbit view.
   *
   *  Stock splaTV is a fly-cam: drag rotates about a point a fixed 4 units in
   *  front of the lens, WASD/QE/IJKL translate and roll, and the scroll wheel
   *  dollies. On a model you did not author, that means you cannot find it,
   *  cannot circle it, and fall through it. An orbit camera has one target —
   *  the cloud's own centroid, measured by the sorter when the file loads —
   *  and everything revolves around that:
   *
   *      drag              orbit (azimuth / elevation)
   *      wheel / pinch     zoom toward the target
   *      right- or shift-drag, two-finger drag   pan the target
   *      double-click / R  reset to the framing chosen at load
   *
   *  splaTV's view matrix convention is x right, y DOWN, z forward, and
   *  getViewMatrix() takes the camera's axes as the COLUMNS of R with its
   *  world position; the orbit builds exactly that, so nothing downstream
   *  changes.
   * =================================================================== */
  const orbit = { az: 0.35, el: 0.18, rad: 4, target: [0, 0, 0], home: null };
  const clampEl = (v) => Math.max(-1.45, Math.min(1.45, v));

  function orbitCamera() {
    const { az, el, rad, target } = orbit;
    const ce = Math.cos(el), se = Math.sin(el);
    // camera sits at target - rad * forward; forward points AT the target
    // forward points AT the target. y is DOWN in this convention, so a
    // positive elevation means forward tips toward +y — the camera is above
    // the target, looking down on it.
    const fwd = [Math.sin(az) * ce, se, Math.cos(az) * ce];
    const pos = [target[0] - fwd[0] * rad, target[1] - fwd[1] * rad, target[2] - fwd[2] * rad];
    /* Build the basis so that az = el = 0 gives EXACTLY the identity the
     * exporter writes for its camera (right +x, down +y, forward +z). The
     * first version of this used world-up in the cross product and came out
     * as a 180-degree roll: internally consistent, right-handed, and upside
     * down. right = worldDown x forward is the orientation that matches. */
    const worldDown = [0, 1, 0];
    let right = [worldDown[1] * fwd[2] - worldDown[2] * fwd[1], worldDown[2] * fwd[0] - worldDown[0] * fwd[2], worldDown[0] * fwd[1] - worldDown[1] * fwd[0]];
    const rl = Math.hypot(...right) || 1; right = right.map((v) => v / rl);
    const down = [fwd[1] * right[2] - fwd[2] * right[1], fwd[2] * right[0] - fwd[0] * right[2], fwd[0] * right[1] - fwd[1] * right[0]];
    return {
      position: pos,
      rotation: [[right[0], down[0], fwd[0]], [right[1], down[1], fwd[1]], [right[2], down[2], fwd[2]]],
    };
  }
  const applyOrbit = () => { viewMatrix = getViewMatrix(orbitCamera()); };

  /* Frame the cloud: called with the bounds the sorter measures on load. */
  const frameBounds = (b) => {
    if (!b || !b.center) return;
    orbit.target = b.center.slice();
    /* 2.4 radii out is right for an object and wrong for a room. An interior
     * capture has no photograph taken from outside its own walls, so framing
     * it from out there shows fog. `interior` is set by the sorter when the
     * cloud looks like a shell around its own centre; then the camera starts
     * near the middle, where the photos were. */
    orbit.rad = b.interior ? Math.max(1e-3, b.radius * 0.25) : Math.max(1e-3, b.radius * 2.4);
    orbit.az = 0.35; orbit.el = 0.18;
    orbit.home = { az: orbit.az, el: orbit.el, rad: orbit.rad, target: orbit.target.slice() };
    applyOrbit();
  };
  const resetOrbit = () => {
    if (!orbit.home) return;
    Object.assign(orbit, { az: orbit.home.az, el: orbit.home.el, rad: orbit.home.rad, target: orbit.home.target.slice() });
    applyOrbit();
  };
  window.SPLATV_RESET_VIEW = resetOrbit;

  // pan in the camera's own right/down plane, scaled by distance so it feels
  // the same close up and far away
  const pan = (dx, dy) => {
    const c = orbitCamera().rotation;               // columns: right, down, forward
    const k = orbit.rad * 0.0016;
    orbit.target[0] -= (c[0][0] * dx + c[0][1] * dy) * k;
    orbit.target[1] -= (c[1][0] * dx + c[1][1] * dy) * k;
    orbit.target[2] -= (c[2][0] * dx + c[2][1] * dy) * k;
  };

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const s = e.deltaMode === 1 ? 10 : e.deltaMode === 2 ? canvas.clientHeight : 1;
    orbit.rad *= Math.exp(Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY * s) * 0.0025));
    orbit.rad = Math.max(1e-3, orbit.rad);
    applyOrbit();
  }, { passive: false });

  let drag = null;
  canvas.addEventListener("mousedown", (e) => {
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey };
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("mousemove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.pan) pan(dx, dy);
    else { orbit.az -= dx * 0.008; orbit.el = clampEl(orbit.el + dy * 0.008); }
    applyOrbit();
  });
  window.addEventListener("mouseup", () => { drag = null; });
  canvas.addEventListener("dblclick", (e) => { e.preventDefault(); resetOrbit(); });

  // touch: one finger orbits, two fingers pinch-zoom and pan
  let touch = null;
  const tdist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const tmid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  canvas.addEventListener("touchstart", (e) => {
    e.preventDefault();
    const t = e.touches;
    touch = t.length === 1 ? { x: t[0].clientX, y: t[0].clientY }
          : t.length >= 2 ? { d: tdist(t), mid: tmid(t) } : null;
  }, { passive: false });
  canvas.addEventListener("touchmove", (e) => {
    e.preventDefault();
    const t = e.touches;
    if (!touch) return;
    if (t.length === 1 && touch.x !== undefined) {
      orbit.az -= (t[0].clientX - touch.x) * 0.008; orbit.el = clampEl(orbit.el + (t[0].clientY - touch.y) * 0.008);
      touch = { x: t[0].clientX, y: t[0].clientY };
    } else if (t.length >= 2 && touch.d !== undefined) {
      const d = tdist(t), m = tmid(t);
      orbit.rad = Math.max(1e-3, orbit.rad * (touch.d / Math.max(1, d)));
      pan(m[0] - touch.mid[0], m[1] - touch.mid[1]);
      touch = { d, mid: m };
    }
    applyOrbit();
  }, { passive: false });
  canvas.addEventListener("touchend", (e) => { touch = e.touches.length ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; });

  // keyboard: arrows orbit, +/- zoom, R resets. Only when the page has focus
  // on the stage, so typing in the duration box does not move the camera.
  window.addEventListener("keydown", (e) => {
    if (document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const step = 0.06;
    if (e.code === "ArrowLeft") orbit.az += step;
    else if (e.code === "ArrowRight") orbit.az -= step;
    else if (e.code === "ArrowUp") orbit.el = clampEl(orbit.el + step);
    else if (e.code === "ArrowDown") orbit.el = clampEl(orbit.el - step);
    else if (e.key === "+" || e.key === "=") orbit.rad *= 0.9;
    else if (e.key === "-" || e.key === "_") orbit.rad *= 1.1;
    else if (e.code === "KeyR") { resetOrbit(); return; }
    else return;
    e.preventDefault();
    applyOrbit();
  });

  let start = Date.now();
  let lastFrame = 0;
  let avgFps = 0;
  /* Declared here, next to the other frame-loop state, because it used to be
   * declared inside the fly-cam block that 1.2.3 replaced — and was lost with
   * it. main() swallowed the resulting ReferenceError into the page's message
   * div, so the viewer opened, said nothing useful, and drew nothing. */
  let vertexCount = 0;

  const frame = (now) => {
    const actualViewMatrix = viewMatrix;

    const viewProj = multiply4(projectionMatrix, actualViewMatrix);
    worker.postMessage({ view: viewProj });

    const currentFps = 1000 / (now - lastFrame) || 0;
    avgFps = (isFinite(avgFps) && avgFps) * 0.9 + currentFps * 0.1;

    const t = SPLATV_PLAYER.now();

    if (vertexCount > 0) {
      document.getElementById("spinner").style.display = "none";
      gl.uniformMatrix4fv(u_view, false, actualViewMatrix);
      gl.uniform1f(u_time, t);   // was: Math.sin(Date.now()/1000)/2 + 1/2

      gl.clear(gl.COLOR_BUFFER_BIT);

      if (flip && depthIndexReady) {
        /* BOOK FLIP. Stock splaTV issues one instanced draw over every gaussian
         * in the whole sequence and lets the shader discard ~1-1/N of them —
         * with 30 pages that is 30x the vertex work for the same picture, and
         * it is the single biggest reason playback crawled. Because the sorter
         * ordered each page's span in place, we can instead re-point the index
         * attribute at just the visible page and draw only that. */
        const fi = SPLATV_PLAYER.frameAt(t);
        const count = flip.counts[fi] | 0;
        if (fi !== shownFrame) shownFrame = fi;
        if (count > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
          gl.vertexAttribIPointer(a_index, 1, gl.INT, 0, (flip.offsets[fi] | 0) * 4);
          gl.uniform1f(u_flipbook, 1.0);
          gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, count);
        }
      } else {
        gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
        gl.vertexAttribIPointer(a_index, 1, gl.INT, 0, 0);
        gl.uniform1f(u_flipbook, 0.0);
        gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, vertexCount);
      }
    } else {
      gl.clear(gl.COLOR_BUFFER_BIT);
      document.getElementById("spinner").style.display = "";
      start = Date.now() + 2000;
    }
    const progress = (100 * vertexCount) / (splatData.length / rowLength);
    if (progress < 100) {
      document.getElementById("progress").style.width = progress + "%";
    } else {
      document.getElementById("progress").style.display = "none";
    }

    /* Adaptive resolution: nudge the render scale until we clear the target,
     * no more than twice a second so it settles instead of oscillating. */
    if (qualityMode === "auto" && vertexCount > 0 && now - lastAdapt > 500) {
      lastAdapt = now;
      if (avgFps < FPS_TARGET && renderScale > 0.4) {
        renderScale = Math.max(0.4, renderScale - 0.1);
        resize();
      } else if (avgFps > 55 && renderScale < 1) {
        renderScale = Math.min(1, renderScale + 0.1);
        resize();
      }
    }

    fps.innerText =
      Math.round(avgFps) + " fps" +
      (flip ? " · page " + (shownFrame + 1) + "/" + flip.n : "") +
      (renderScale < 0.999 ? " · " + Math.round(renderScale * 100) + "%" : "");
    lastFrame = now;
    requestAnimationFrame(frame);
  };

  frame();

  const selectFile = (file) => {
    const fr = new FileReader();
    if (/\.json$/i.test(file.name)) {
      fr.onload = () => {
        cameras = JSON.parse(fr.result);
        viewMatrix = getViewMatrix(cameras[0]);
        resize();

        console.log("Loaded Cameras");
      };
      fr.readAsText(file);
    } else {
      stopLoading = true;
      flip = null;
      shownFrame = -1;
      depthIndexReady = false;
      fr.onload = () => {
        splatData = new Uint8Array(fr.result);
        console.log("Loaded", Math.floor(splatData.length / rowLength));

        if (splatData[0] == 112 && splatData[1] == 108 && splatData[2] == 121 && splatData[3] == 10) {
          // ply file magic header means it should be handled differently
          worker.postMessage({ ply: splatData.buffer });
        } else if (/\.splat$/i.test(file.name) && splatData.length % 32 === 0) {
          /* A plain .splat has no magic number of its own — it is a bare array
           * of 32-byte records — so it is identified by extension plus an exact
           * record-size fit, checked only after the two formats that DO have
           * magic bytes have been ruled out. */
          worker.postMessage({ staticSplat: splatData.buffer });
        } else if (splatData[0] == 75 && splatData[1] == 103) {
          // splatv file
          readChunks(new Response(splatData).body.getReader(), [{ size: 8, type: "magic" }], chunkHandler).then(() => {
            currentCameraIndex = 0;
            camera = cameras[currentCameraIndex];
            viewMatrix = getViewMatrix(camera);
          });
        } else {
          alert("Unsupported file format!");
        }
      };
      fr.readAsArrayBuffer(file);
    }
  };

  window.SPLATV_SELECT_FILE = selectFile;
  window.addEventListener("hashchange", (e) => {
    try {
      viewMatrix = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    } catch (err) {}
  });

  const preventDefault = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener("dragenter", preventDefault);
  document.addEventListener("dragover", preventDefault);
  document.addEventListener("dragleave", preventDefault);
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    selectFile(e.dataTransfer.files[0]);
  });

  let lastVertexCount = -1;
  const chunkHandler = (chunk, buffer, remaining, chunks) => {
    if (!remaining && chunk.type === "magic") {
      let intView = new Uint32Array(buffer);
      if (intView[0] !== 0x674b) throw new Error("This does not look like a splatv file");
      chunks.push({ size: intView[1], type: "chunks" });
    } else if (!remaining && chunk.type === "chunks") {
      for (let chunk of JSON.parse(new TextDecoder("utf-8").decode(buffer))) {
        chunks.push(chunk);
        if (chunk.type === "splat") {
          cameras = chunk.cameras;
          camera = chunk.cameras[0];
          resize();
          /* The metadata key was `websplat` before the project was renamed.
           * Every .splatv already exported carries the old one, and a viewer
           * that stopped recognising them would silently downgrade those files
           * from a flipbook to a cross-faded blur. Read both, write the new. */
          const wsMeta = chunk.websplat || chunk.splatworks;
          SPLATV_PLAYER.adopt(wsMeta);
          /* A WebSplat flipbook tells us where each page lives in the
           * texture. Hand those spans to the sorter so every page comes back
           * independently depth-ordered, and switch the renderer into
           * one-page-at-a-time mode. */
          const meta = wsMeta;
          if (SPLATV_PLAYER.frames > 0) {
            flip = { offsets: meta.frameOffsets, counts: meta.frameCounts, n: SPLATV_PLAYER.frames };
            worker.postMessage({
              segments: flip.offsets.map((o, i) => ({ start: o, len: flip.counts[i] })),
            });
          } else {
            flip = null;
            worker.postMessage({ segments: null });
          }
        }
      }
    } else if (chunk.type === "splat") {
      if (vertexCount > lastVertexCount || remaining === 0) {
        lastVertexCount = vertexCount;
        worker.postMessage({ texture: new Float32Array(buffer), remaining: remaining });
        console.log("splat", remaining);

        const texdata = new Uint32Array(buffer);
        // console.log(texdata);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, chunk.texwidth, chunk.texheight, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, texdata);
      }
    } else if (!remaining) {
      console.log("chunk", chunk, buffer);
    }
  };

  /* Stock splaTV throws if model.splatv is absent. Here an empty start is a
   * normal state: the page simply waits for a dropped or picked file. */
  const wanted = params.get("url");
  const url = wanted ? new URL(wanted, location.href) : "model.splatv";
  let req = null;
  try { req = await fetch(url, { mode: "cors", credentials: "omit" }); } catch (e) { req = null; }
  if (!req || req.status != 200) {
    const m = document.getElementById("message");
    if (m) m.innerText = wanted ? ("Could not load " + url) : "";
    const sp = document.getElementById("spinner");
    if (sp) sp.style.display = "none";
    if (window.SPLATV_ON_EMPTY) window.SPLATV_ON_EMPTY();
    return;
  }
  await readChunks(req.body.getReader(), [{ size: 8, type: "magic" }], chunkHandler);
}

main().catch((err) => {
  document.getElementById("spinner").style.display = "none";
  document.getElementById("message").innerText = err.toString();
});

function attachShaders(gl, vertexShaderSource, fragmentShaderSource) {
  const vertexShader = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vertexShader, vertexShaderSource);
  gl.compileShader(vertexShader);
  if (!gl.getShaderParameter(vertexShader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(vertexShader));

  const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fragmentShader, fragmentShaderSource);
  gl.compileShader(fragmentShader);
  if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(fragmentShader));

  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.useProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(program));
  return program;
}

async function readChunks(reader, chunks, handleChunk) {
  let chunk = chunks.shift();
  let buffer = new Uint8Array(chunk.size);
  let offset = 0;
  while (chunk) {
    let { done, value } = await reader.read();
    if (done) break;
    while (value.length + offset >= chunk.size) {
      buffer.set(value.subarray(0, chunk.size - offset), offset);
      value = value.subarray(chunk.size - offset);
      handleChunk(chunk, buffer.buffer, 0, chunks);
      chunk = chunks.shift();
      if (!chunk) break;
      buffer = new Uint8Array(chunk.size);
      offset = 0;
    }
    if (!chunk) break;
    buffer.set(value, offset);
    offset += value.length;
    handleChunk(chunk, buffer.buffer, buffer.byteLength - offset, chunks);
  }
  if (chunk) handleChunk(chunk, buffer.buffer, 0, chunks);
}

function getProjectionMatrix(fx, fy, width, height) {
  const znear = 0.2;
  const zfar = 200;
  return [
    [(2 * fx) / width, 0, 0, 0],
    [0, -(2 * fy) / height, 0, 0],
    [0, 0, zfar / (zfar - znear), 1],
    [0, 0, -(zfar * znear) / (zfar - znear), 0],
  ].flat();
}

function getViewMatrix(camera) {
  const R = camera.rotation.flat();
  const t = camera.position;
  const camToWorld = [
    [R[0], R[1], R[2], 0],
    [R[3], R[4], R[5], 0],
    [R[6], R[7], R[8], 0],
    [-t[0] * R[0] - t[1] * R[3] - t[2] * R[6], -t[0] * R[1] - t[1] * R[4] - t[2] * R[7], -t[0] * R[2] - t[1] * R[5] - t[2] * R[8], 1],
  ].flat();
  return camToWorld;
}

function multiply4(a, b) {
  return [
    b[0] * a[0] + b[1] * a[4] + b[2] * a[8] + b[3] * a[12],
    b[0] * a[1] + b[1] * a[5] + b[2] * a[9] + b[3] * a[13],
    b[0] * a[2] + b[1] * a[6] + b[2] * a[10] + b[3] * a[14],
    b[0] * a[3] + b[1] * a[7] + b[2] * a[11] + b[3] * a[15],
    b[4] * a[0] + b[5] * a[4] + b[6] * a[8] + b[7] * a[12],
    b[4] * a[1] + b[5] * a[5] + b[6] * a[9] + b[7] * a[13],
    b[4] * a[2] + b[5] * a[6] + b[6] * a[10] + b[7] * a[14],
    b[4] * a[3] + b[5] * a[7] + b[6] * a[11] + b[7] * a[15],
    b[8] * a[0] + b[9] * a[4] + b[10] * a[8] + b[11] * a[12],
    b[8] * a[1] + b[9] * a[5] + b[10] * a[9] + b[11] * a[13],
    b[8] * a[2] + b[9] * a[6] + b[10] * a[10] + b[11] * a[14],
    b[8] * a[3] + b[9] * a[7] + b[10] * a[11] + b[11] * a[15],
    b[12] * a[0] + b[13] * a[4] + b[14] * a[8] + b[15] * a[12],
    b[12] * a[1] + b[13] * a[5] + b[14] * a[9] + b[15] * a[13],
    b[12] * a[2] + b[13] * a[6] + b[14] * a[10] + b[15] * a[14],
    b[12] * a[3] + b[13] * a[7] + b[14] * a[11] + b[15] * a[15],
  ];
}

function invert4(a) {
  let b00 = a[0] * a[5] - a[1] * a[4];
  let b01 = a[0] * a[6] - a[2] * a[4];
  let b02 = a[0] * a[7] - a[3] * a[4];
  let b03 = a[1] * a[6] - a[2] * a[5];
  let b04 = a[1] * a[7] - a[3] * a[5];
  let b05 = a[2] * a[7] - a[3] * a[6];
  let b06 = a[8] * a[13] - a[9] * a[12];
  let b07 = a[8] * a[14] - a[10] * a[12];
  let b08 = a[8] * a[15] - a[11] * a[12];
  let b09 = a[9] * a[14] - a[10] * a[13];
  let b10 = a[9] * a[15] - a[11] * a[13];
  let b11 = a[10] * a[15] - a[11] * a[14];
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  return [
    (a[5] * b11 - a[6] * b10 + a[7] * b09) / det,
    (a[2] * b10 - a[1] * b11 - a[3] * b09) / det,
    (a[13] * b05 - a[14] * b04 + a[15] * b03) / det,
    (a[10] * b04 - a[9] * b05 - a[11] * b03) / det,
    (a[6] * b08 - a[4] * b11 - a[7] * b07) / det,
    (a[0] * b11 - a[2] * b08 + a[3] * b07) / det,
    (a[14] * b02 - a[12] * b05 - a[15] * b01) / det,
    (a[8] * b05 - a[10] * b02 + a[11] * b01) / det,
    (a[4] * b10 - a[5] * b08 + a[7] * b06) / det,
    (a[1] * b08 - a[0] * b10 - a[3] * b06) / det,
    (a[12] * b04 - a[13] * b02 + a[15] * b00) / det,
    (a[9] * b02 - a[8] * b04 - a[11] * b00) / det,
    (a[5] * b07 - a[4] * b09 - a[6] * b06) / det,
    (a[0] * b09 - a[1] * b07 + a[2] * b06) / det,
    (a[13] * b01 - a[12] * b03 - a[14] * b00) / det,
    (a[8] * b03 - a[9] * b01 + a[10] * b00) / det,
  ];
}

function rotate4(a, rad, x, y, z) {
  let len = Math.hypot(x, y, z);
  x /= len;
  y /= len;
  z /= len;
  let s = Math.sin(rad);
  let c = Math.cos(rad);
  let t = 1 - c;
  let b00 = x * x * t + c;
  let b01 = y * x * t + z * s;
  let b02 = z * x * t - y * s;
  let b10 = x * y * t - z * s;
  let b11 = y * y * t + c;
  let b12 = z * y * t + x * s;
  let b20 = x * z * t + y * s;
  let b21 = y * z * t - x * s;
  let b22 = z * z * t + c;
  return [
    a[0] * b00 + a[4] * b01 + a[8] * b02,
    a[1] * b00 + a[5] * b01 + a[9] * b02,
    a[2] * b00 + a[6] * b01 + a[10] * b02,
    a[3] * b00 + a[7] * b01 + a[11] * b02,
    a[0] * b10 + a[4] * b11 + a[8] * b12,
    a[1] * b10 + a[5] * b11 + a[9] * b12,
    a[2] * b10 + a[6] * b11 + a[10] * b12,
    a[3] * b10 + a[7] * b11 + a[11] * b12,
    a[0] * b20 + a[4] * b21 + a[8] * b22,
    a[1] * b20 + a[5] * b21 + a[9] * b22,
    a[2] * b20 + a[6] * b21 + a[10] * b22,
    a[3] * b20 + a[7] * b21 + a[11] * b22,
    ...a.slice(12, 16),
  ];
}

function translate4(a, x, y, z) {
  return [
    ...a.slice(0, 12),
    a[0] * x + a[4] * y + a[8] * z + a[12],
    a[1] * x + a[5] * y + a[9] * z + a[13],
    a[2] * x + a[6] * y + a[10] * z + a[14],
    a[3] * x + a[7] * y + a[11] * z + a[15],
  ];
}
