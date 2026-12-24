/* Splat editor core: WebGL2 renderer (own code; ideas from the studio's
   gaussian-splat-viewer.js: covariance packed as int16 + per-splat scale).
   Textures (TEX_W = 2048 wide):
     uCenters RGBA32F  : x, y, z, covScale       (local / file coordinates)
     uCovCol  RGBA32UI : int16 covariance ×6, rgba8 colour
     uFlags   R8UI     : bit0 selected, bit1 hidden, bit2 deleted
   One instanced quad per splat, instance attribute = sorted splat index.
   Exposes SplatRenderer. */
(function (root) {
  "use strict";
  var D = root.SplatData;

  var SPLAT_VS = [
    "#version 300 es",
    "precision highp float; precision highp int;",
    "precision highp sampler2D; precision highp usampler2D;",
    "uniform sampler2D uCenters; uniform usampler2D uCovCol; uniform usampler2D uFlags;",
    "uniform mat4 uView;        // local → camera (OpenCV: x right, y down, z forward)",
    "uniform mat4 uSelXform;    // local-space preview transform for selected splats",
    "uniform int uSelPreview;",
    "uniform vec2 uFocal; uniform vec2 uViewport;",
    "uniform float uScale; uniform int uMode; uniform float uPointPx;",
    "uniform int uShowSel; uniform vec3 uSelColor;",
    "uniform int uColPreview; uniform int uColSelOnly; uniform mat3 uColMat; uniform vec3 uColOff; uniform float uColAlpha;",
    "#ifdef VID",
    "uniform highp usampler2D uOrder; uniform uint uStride;",
    "#else",
    "in vec2 aCorner; in uint aIndex;",
    "#endif",
    "out vec4 vColor; out vec2 vPos; flat out uint vIndex;",
    "vec2 unpackI16(uint v) { int a = int(v << 16) >> 16; int b = int(v) >> 16; return vec2(float(a), float(b)); }",
    "void cull() { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }",
    "void main() {",
    "#ifdef VID",
    "  uint vid = uint(gl_VertexID), inst = vid / 6u, cv = vid - inst * 6u;",
    "  inst *= uStride;",
    "  vec2 aCorner = vec2((cv == 1u || cv == 4u || cv == 5u) ? 2.0 : -2.0, (cv == 2u || cv == 3u || cv == 5u) ? 2.0 : -2.0);",
    "  uint aIndex = texelFetch(uOrder, ivec2(int(inst & 2047u), int(inst >> 11u)), 0).r;",
    "#endif",
    "  ivec2 tp = ivec2(int(aIndex & 2047u), int(aIndex >> 11u));",
    "  uint fl = texelFetch(uFlags, tp, 0).r;",
    "  if ((fl & 6u) != 0u) { cull(); return; }",
    "  bool sel = (fl & 1u) != 0u;",
    "  vec4 cs = texelFetch(uCenters, tp, 0);",
    "  mat4 V = uView;",
    "  if (uSelPreview == 1 && sel) V = uView * uSelXform;",
    "  vec4 cam = V * vec4(cs.xyz, 1.0);",
    "  if (cam.z < 0.02) { cull(); return; }",
    "  vec2 ndc = vec2(uFocal.x * cam.x / cam.z, -uFocal.y * cam.y / cam.z) / (0.5 * uViewport);",
    "  if (abs(ndc.x) > 1.3 || abs(ndc.y) > 1.3) { cull(); return; }",
    "  uvec4 cc = texelFetch(uCovCol, tp, 0);",
    "  uint cu = cc.w;",
    "  vec4 color = vec4(float(cu & 255u), float((cu >> 8u) & 255u), float((cu >> 16u) & 255u), float(cu >> 24u)) / 255.0;",
    "  if (uColPreview == 1 && (uColSelOnly == 0 || sel)) {",
    "    color.rgb = clamp(uColMat * color.rgb + uColOff, 0.0, 1.0); color.a = clamp(color.a * uColAlpha, 0.0, 1.0);",
    "  }",
    "  if (sel && uShowSel == 1) { color.rgb = mix(color.rgb, uSelColor, 0.6); color.a = max(color.a, 0.3); }",
    "  vColor = color; vIndex = aIndex; vPos = aCorner;",
    "  vec2 off;",
    "  if (uMode == 1) {",
    "    off = aCorner * 0.5 * uPointPx;",
    "  } else {",
    "    vec2 a = unpackI16(cc.x) * cs.w, b = unpackI16(cc.y) * cs.w, c = unpackI16(cc.z) * cs.w;",
    "    mat3 Vrk = mat3(a.x, a.y, b.x,  a.y, b.y, c.x,  b.x, c.x, c.y);",
    "    float z2 = cam.z * cam.z;",
    "    mat3 J = mat3(uFocal.x / cam.z, 0.0, -(uFocal.x * cam.x) / z2,  0.0, uFocal.y / cam.z, -(uFocal.y * cam.y) / z2,  0.0, 0.0, 0.0);",
    "    mat3 T = transpose(mat3(V)) * J;",
    "    mat3 cov = transpose(T) * Vrk * T;",
    "    float d1 = cov[0][0] + 0.3, od = cov[0][1], d2 = cov[1][1] + 0.3;",
    "    float mid = 0.5 * (d1 + d2), rad = length(vec2(0.5 * (d1 - d2), od));",
    "    float l1 = mid + rad, l2 = max(mid - rad, 0.1);",
    "    vec2 dv = (abs(od) < 1e-12 && d1 >= d2) ? vec2(1.0, 0.0) : normalize(vec2(od, l1 - d1));",
    "    vec2 v1 = min(sqrt(2.0 * l1), 1024.0) * dv * uScale;",
    "    vec2 v2 = min(sqrt(2.0 * l2), 1024.0) * vec2(dv.y, -dv.x) * uScale;",
    "    float ext = clamp(sqrt(max(log(255.0 * color.a), 0.0)) * 0.5, 0.05, 1.0);",
    "    vPos = aCorner * ext;",
    "    off = vPos.x * v1 + vPos.y * v2;",
    "  }",
    "  gl_Position = vec4(ndc + vec2(off.x, -off.y) / (0.5 * uViewport), 0.0, 1.0);",
    "}"
  ].join("\n");

  function splatFS(pick) {
    return [
      "#version 300 es",
      "precision highp float; precision highp int;",
      "uniform int uMode;",
      "in vec4 vColor; in vec2 vPos; flat in uint vIndex;",
      pick ? "out uvec4 outIdx;" : "out vec4 outColor;",
      "void main() {",
      "  float r2 = dot(vPos, vPos);",
      "  if (r2 > 4.0) discard;",
      "  float a;",
      "  if (uMode == 1) a = 1.0;",
      "  else if (uMode == 2) a = r2 > 2.6 ? 1.0 : 0.08 * vColor.a;",
      "  else a = exp(-r2) * vColor.a;",
      pick ? "  if (a < 0.25) discard; outIdx = uvec4(vIndex + 1u, 0u, 0u, 0u);"
        : "  if (a < 0.004) discard; outColor = vec4(vColor.rgb * a, a);",
      "}"
    ].join("\n");
  }

  var LINE_VS = "#version 300 es\nuniform mat4 uClip; in vec3 aPos; void main(){ gl_Position = uClip * vec4(aPos, 1.0); }";
  var LINE_FS = "#version 300 es\nprecision mediump float; uniform vec4 uColor; out vec4 o; void main(){ o = vec4(uColor.rgb * uColor.a, uColor.a); }";

  function withDefine(src, def) { return def ? src.replace("#version 300 es\n", "#version 300 es\n#define " + def + "\n") : src; }
  function compile(gl, vs, fs) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader error: " + gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "aCorner"); gl.bindAttribLocation(p, 1, "aIndex"); gl.bindAttribLocation(p, 2, "aPos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link error: " + gl.getProgramInfoLog(p));
    var u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < nu; i++) { var info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }

  function Renderer(canvas) {
    var gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 is not available in this browser");
    this.gl = gl; this.canvas = canvas;
    this.prog = compile(gl, SPLAT_VS, splatFS(false));
    this.pickProg = compile(gl, SPLAT_VS, splatFS(true));
    // non-instanced variant: 6 vertices per splat from gl_VertexID, sorted order in a texture
    this.progVid = compile(gl, withDefine(SPLAT_VS, "VID"), splatFS(false));
    this.pickVid = compile(gl, withDefine(SPLAT_VS, "VID"), splatFS(true));
    this.vid = true; this.texO = null; this._stride = 1;
    this.emptyVao = gl.createVertexArray();
    this.lineProg = compile(gl, LINE_VS, LINE_FS);
    this.n = 0; this.count = 0; this.texH = 0;
    // quad
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-2, -2, 2, -2, -2, 2, 2, 2]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    // lines
    this.lineVao = gl.createVertexArray();
    this.lineBuf = gl.createBuffer();
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.lineSets = []; // {first, count, color:[r,g,b,a], space:"world"|"local"}
    this.texA = this.texB = this.texF = null;
    this.pickFbo = null; this.pickRb = null; this.pickW = 0; this.pickH = 0;
    this.pickPixels = new Uint32Array(4 * 15 * 15);
    this._clip = new Float32Array(16); this._tmp = new Float32Array(16);
  }

  Renderer.prototype._tex = function (fmt, w, h, type, data, format) {
    var gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data);
    return t;
  };

  // n splats; A/B are packed for TEX_W × H texels; flags padded Uint8Array(TEX_W × H)
  Renderer.prototype.setData = function (n, A, B, H, flagsFull) {
    var gl = this.gl;
    this.freeData();
    if (H > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error("Too many splats for this GPU (" + n + ")");
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.texA = this._tex(gl.RGBA32F, D.TEX_W, H, gl.FLOAT, A, gl.RGBA);
    this.texB = this._tex(gl.RGBA32UI, D.TEX_W, H, gl.UNSIGNED_INT, B, gl.RGBA_INTEGER);
    this.texF = this._tex(gl.R8UI, D.TEX_W, H, gl.UNSIGNED_BYTE, flagsFull, gl.RED_INTEGER);
    this.texO = this._tex(gl.R32UI, D.TEX_W, H, gl.UNSIGNED_INT, null, gl.RED_INTEGER);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, Math.max(4, n * 4), gl.DYNAMIC_DRAW);
    this.n = n; this.texH = H; this.count = 0;
  };
  Renderer.prototype.updateRows = function (row0, rows, A, B) {
    var gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row0, D.TEX_W, rows, gl.RGBA, gl.FLOAT, A);
    gl.bindTexture(gl.TEXTURE_2D, this.texB);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row0, D.TEX_W, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, B);
  };
  // Upload flag rows [row0, row1) from the padded flags array.
  Renderer.prototype.updateFlags = function (flagsFull, row0, row1) {
    var gl = this.gl;
    if (!this.texF) return;
    row0 = row0 || 0; row1 = row1 == null ? this.texH : Math.min(row1, this.texH);
    if (row1 <= row0) return;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.texF);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row0, D.TEX_W, row1 - row0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, flagsFull, row0 * D.TEX_W);
  };
  // idx length must be a multiple of TEX_W (the sort worker pads it)
  Renderer.prototype.setOrder = function (idx, count) {
    var gl = this.gl;
    if (this.vid) {
      var rows = Math.ceil(count / D.TEX_W);
      if (rows) {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.bindTexture(gl.TEXTURE_2D, this.texO);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, D.TEX_W, rows, gl.RED_INTEGER, gl.UNSIGNED_INT, idx, 0);
      }
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.idxBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, idx, 0, count);
    }
    this.count = count;
  };
  Renderer.prototype._draw = function () {
    var gl = this.gl;
    if (this.vid) { gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, Math.ceil(this.count / this._stride) * 6); }
    else { gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count); }
    gl.bindVertexArray(null);
  };
  // sets: [{ verts: Float32Array, color: [r,g,b,a], local: bool }]
  Renderer.prototype.setLines = function (sets) {
    var gl = this.gl, total = 0, i;
    for (i = 0; i < sets.length; i++) total += sets[i].verts.length;
    var all = new Float32Array(total), o = 0;
    this.lineSets = [];
    for (i = 0; i < sets.length; i++) {
      all.set(sets[i].verts, o);
      this.lineSets.push({ first: o / 3, count: sets[i].verts.length / 3, color: sets[i].color, local: !!sets[i].local, late: !!sets[i].late });
      o += sets[i].verts.length;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
  };

  Renderer.prototype._bindSplat = function (P, s) {
    var gl = this.gl, u = P.u;
    gl.useProgram(P.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texA); gl.uniform1i(u.uCenters, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texB); gl.uniform1i(u.uCovCol, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texF); gl.uniform1i(u.uFlags, 2);
    if (u.uOrder) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texO); gl.uniform1i(u.uOrder, 3); gl.uniform1ui(u.uStride, this._stride); }
    gl.uniformMatrix4fv(u.uView, false, s.viewLocal);
    gl.uniformMatrix4fv(u.uSelXform, false, s.selXform);
    gl.uniform1i(u.uSelPreview, s.selPreview ? 1 : 0);
    gl.uniform2f(u.uFocal, s.fx, s.fy);
    gl.uniform2f(u.uViewport, s.width, s.height);
    gl.uniform1f(u.uScale, s.splatScale);
    gl.uniform1i(u.uMode, s.mode);
    gl.uniform1f(u.uPointPx, s.pointPx);
    gl.uniform1i(u.uShowSel, s.showSelection ? 1 : 0);
    gl.uniform3fv(u.uSelColor, s.selColor);
    gl.uniform1i(u.uColPreview, s.colPreview ? 1 : 0);
    gl.uniform1i(u.uColSelOnly, s.colSelOnly ? 1 : 0);
    gl.uniformMatrix3fv(u.uColMat, true, s.colMat); // colMat is row-major
    gl.uniform3fv(u.uColOff, s.colOff);
    gl.uniform1f(u.uColAlpha, s.colAlpha);
  };

  Renderer.prototype._drawLines = function (s, late) {
    if (!this.lineSets.length) return;
    var gl = this.gl, P = this.lineProg;
    gl.useProgram(P.p);
    gl.bindVertexArray(this.lineVao);
    for (var i = 0; i < this.lineSets.length; i++) {
      var L = this.lineSets[i];
      if (L.late !== late) continue;
      gl.uniformMatrix4fv(P.u.uClip, false, L.local ? s.clipLocal : s.clipWorld);
      gl.uniform4fv(P.u.uColor, L.color);
      gl.drawArrays(gl.LINES, L.first, L.count);
    }
    gl.bindVertexArray(null);
  };

  // s: render state prepared by the core (no allocation here)
  Renderer.prototype.render = function (s) {
    var gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, s.width, s.height);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(s.bg[0], s.bg[1], s.bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this._drawLines(s, false);
    if (this.count > 0 && this.texA) {
      this._stride = this.vid && s.stride > 1 ? s.stride : 1;
      this._bindSplat(this.vid ? this.progVid : this.prog, s);
      this._draw();
      this._stride = 1;
    }
    this._drawLines(s, true);
  };

  // GPU pick: index of the front-most visible splat near device pixel (px, py), or -1.
  Renderer.prototype.pick = function (s, px, py, radius) {
    var gl = this.gl;
    if (!this.count || !this.texA) return -1;
    radius = Math.max(0, Math.min(7, radius | 0));
    if (!this.pickFbo || this.pickW !== s.width || this.pickH !== s.height) {
      if (this.pickFbo) { gl.deleteFramebuffer(this.pickFbo); gl.deleteRenderbuffer(this.pickRb); }
      this.pickRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.pickRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.R32UI, s.width, s.height);
      this.pickFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.pickRb);
      this.pickW = s.width; this.pickH = s.height;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.viewport(0, 0, s.width, s.height);
    var x0 = Math.max(0, Math.round(px) - radius), y0 = Math.max(0, s.height - 1 - Math.round(py) - radius);
    var w = Math.min(s.width - x0, 2 * radius + 1), h = Math.min(s.height - y0, 2 * radius + 1);
    if (w <= 0 || h <= 0) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return -1; }
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, w, h);
    gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array([0, 0, 0, 0]));
    gl.disable(gl.BLEND);
    this._bindSplat(this.vid ? this.pickVid : this.pickProg, s);
    this._draw();
    var px4 = this.pickPixels;
    gl.readPixels(x0, y0, w, h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, px4);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    var best = -1, bd = Infinity, cx = Math.round(px) - x0, cy = s.height - 1 - Math.round(py) - y0;
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      var v = px4[(yy * w + xx) * 4];
      if (!v) continue;
      var dd = (xx - cx) * (xx - cx) + (yy - cy) * (yy - cy);
      if (dd < bd) { bd = dd; best = v - 1; }
    }
    return best;
  };

  Renderer.prototype.freeData = function () {
    var gl = this.gl;
    [this.texA, this.texB, this.texF, this.texO].forEach(function (t) { if (t) gl.deleteTexture(t); });
    this.texA = this.texB = this.texF = this.texO = null; this.n = 0; this.count = 0;
  };
  Renderer.prototype.dispose = function () {
    var gl = this.gl;
    this.freeData();
    gl.deleteBuffer(this.quad); gl.deleteBuffer(this.idxBuf); gl.deleteBuffer(this.lineBuf);
    gl.deleteVertexArray(this.vao); gl.deleteVertexArray(this.lineVao); gl.deleteVertexArray(this.emptyVao);
    [this.prog, this.pickProg, this.progVid, this.pickVid, this.lineProg].forEach(function (P) { gl.deleteProgram(P.p); });
    if (this.pickFbo) { gl.deleteFramebuffer(this.pickFbo); gl.deleteRenderbuffer(this.pickRb); }
    var ext = gl.getExtension("WEBGL_lose_context");
    if (ext) ext.loseContext();
  };

  root.SplatRenderer = Renderer;
})(typeof window !== "undefined" ? window : self);
