/**
 * Gaussian splat viewer.
 *
 * WebGL2 rather than WebGPU: the technique is EWA splatting (Kerbl et al., in
 * the formulation antimatter15 popularised), the reference viewer that ships
 * with free-splatter.cpp is WebGL, and rewriting a working rasteriser into a
 * second API would risk the reconstruction looking wrong for rendering reasons.
 *
 * The shaders below are adapted from that viewer, including two degeneracy
 * guards its comments call out — both produce screen-spanning streaks rather
 * than an obvious failure:
 *
 *  - a splat near the camera apex, where projecting the covariance explodes;
 *  - the axis-aligned case where the major-axis eigenvector normalises
 *    vec2(0, 0) into NaN.
 */

const VERT = `#version 300 es
precision highp float; precision highp int;
uniform highp usampler2D u_tex;
uniform mat4 u_proj, u_view;
uniform vec2 u_focal, u_viewport;
in vec2 a_corner;
in uint a_index;
out vec4 v_color;
out vec2 v_pos;
void main() {
  uint t = a_index * 2u;
  ivec2 wh = textureSize(u_tex, 0);
  uvec4 A = texelFetch(u_tex, ivec2(int(t % uint(wh.x)), int(t / uint(wh.x))), 0);
  uvec4 B = texelFetch(u_tex, ivec2(int((t+1u) % uint(wh.x)), int((t+1u) / uint(wh.x))), 0);
  vec3 center = uintBitsToFloat(A.xyz);
  vec3 scale  = vec3(uintBitsToFloat(A.w), uintBitsToFloat(B.x), uintBitsToFloat(B.y));
  uint rgba = B.z, rotp = B.w;
  v_color = vec4(float(rgba & 0xffu), float((rgba>>8)&0xffu),
                 float((rgba>>16)&0xffu), float((rgba>>24)&0xffu)) / 255.0;
  vec4 q = (vec4(float(rotp&0xffu), float((rotp>>8)&0xffu),
                 float((rotp>>16)&0xffu), float((rotp>>24)&0xffu)) - 128.0) / 128.0;
  q = normalize(q);
  float w=q.x, x=q.y, y=q.z, z=q.w;
  mat3 R = mat3(
    1.-2.*(y*y+z*z), 2.*(x*y+w*z),   2.*(x*z-w*y),
    2.*(x*y-w*z),    1.-2.*(x*x+z*z),2.*(y*z+w*x),
    2.*(x*z+w*y),    2.*(y*z-w*x),   1.-2.*(x*x+y*y));
  mat3 S = mat3(scale.x,0.,0., 0.,scale.y,0., 0.,0.,scale.z);
  mat3 M = R * S;
  mat3 cov3d = M * transpose(M);

  vec4 cam = u_view * vec4(center, 1.0);
  if (cam.z >= -0.2) { gl_Position = vec4(0.0,0.0,2.0,1.0); return; }
  vec4 clip = u_proj * cam;
  if (clip.w <= 0.0 || abs(clip.x) > 1.3*clip.w || abs(clip.y) > 1.3*clip.w) {
    gl_Position = vec4(0.0,0.0,2.0,1.0); return;
  }
  mat3 J = mat3(
    u_focal.x/cam.z, 0.0, -(u_focal.x*cam.x)/(cam.z*cam.z),
    0.0, -u_focal.y/cam.z, (u_focal.y*cam.y)/(cam.z*cam.z),
    0.0, 0.0, 0.0);
  mat3 W = transpose(mat3(u_view));
  mat3 T = W * J;
  mat3 cov2 = transpose(T) * cov3d * T;
  float a = cov2[0][0] + 0.3, b = cov2[0][1], c = cov2[1][1] + 0.3;
  float det = a*c - b*b;
  if (det <= 0.0) { gl_Position = vec4(0.0,0.0,2.0,1.0); return; }
  float mid = 0.5*(a+c);
  float rad = sqrt(max(0.0, mid*mid - det));
  float l1 = mid + rad;
  float l2 = max(mid - rad, 0.1);
  vec2 d = vec2(b, l1 - a);
  vec2 e1 = (dot(d,d) > 1e-9) ? normalize(d) : vec2(1.0, 0.0);
  float MAXPX = 0.3 * min(u_viewport.x, u_viewport.y);
  vec2 v1 = min(sqrt(2.0*l1), MAXPX) * e1;
  vec2 v2 = min(sqrt(2.0*l2), MAXPX) * vec2(e1.y, -e1.x);

  vec2 ndc = clip.xy / clip.w;
  vec2 offset = (a_corner.x*v1 + a_corner.y*v2) / u_viewport * 2.0;
  v_pos = a_corner;
  gl_Position = vec4(ndc + offset, clip.z/clip.w, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec4 v_color; in vec2 v_pos;
out vec4 o;
void main() {
  float p = -dot(v_pos, v_pos);
  if (p < -4.0) discard;
  float alpha = exp(p) * v_color.a;
  o = vec4(v_color.rgb * alpha, alpha);
}`;

/** 4x4 helpers, column-major to match WebGL. */
function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0,
  ]);
}

function lookAt(eye, target, up) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}

export class SplatViewer {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false, premultipliedAlpha: true, alpha: false,
    });
    if (!gl) throw new Error('WebGL2 is required to display the reconstruction');
    this.gl = gl;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(`splat shader: ${gl.getShaderInfoLog(s)}`);
      }
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`splat program: ${gl.getProgramInfoLog(prog)}`);
    }
    this.prog = prog;
    gl.useProgram(prog);

    this.loc = {
      tex: gl.getUniformLocation(prog, 'u_tex'),
      proj: gl.getUniformLocation(prog, 'u_proj'),
      view: gl.getUniformLocation(prog, 'u_view'),
      focal: gl.getUniformLocation(prog, 'u_focal'),
      viewport: gl.getUniformLocation(prog, 'u_viewport'),
      corner: gl.getAttribLocation(prog, 'a_corner'),
      index: gl.getAttribLocation(prog, 'a_index'),
    };

    // Two triangles covering [-2, 2], the extent past which the Gaussian is
    // below any visible alpha.
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-2, -2, 2, -2, 2, 2, -2, -2, 2, 2, -2, 2]), gl.STATIC_DRAW);

    this.indexBuf = gl.createBuffer();
    this.tex = gl.createTexture();
    this.count = 0;
    this.orbit = { yaw: 0.6, pitch: 0.3, dist: 4 };
    this._bindInput();
  }

  /**
   * Upload a .splat buffer.
   *
   * Records go into a texture rather than vertex attributes so the sort order
   * can change every frame without re-uploading the geometry: only the index
   * buffer moves.
   */
  load(splatBytes) {
    const gl = this.gl;
    const ROW = 32;
    this.count = Math.floor(splatBytes.byteLength / ROW);
    if (this.count === 0) throw new Error('the reconstruction contains no splats');

    // Two texels per splat, in an RGBA32UI texture.
    const texels = this.count * 2;
    const width = 2048;
    const height = Math.ceil(texels / width);
    const data = new Uint32Array(width * height * 4);
    data.set(new Uint32Array(splatBytes.buffer, splatBytes.byteOffset, this.count * 8));

    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, width, height, 0,
      gl.RGBA_INTEGER, gl.UNSIGNED_INT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    // Centre the orbit on the cloud rather than the origin: the reconstruction
    // arrives in the reference view's frame, which is not centred on anything.
    const f32 = new Float32Array(splatBytes.buffer, splatBytes.byteOffset);
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < this.count; i++) {
      cx += f32[i * 8]; cy += f32[i * 8 + 1]; cz += f32[i * 8 + 2];
    }
    /* Centre and radius, both outlier-proof.
     *
     * FreeSplatter emits one gaussian PER PIXEL PER VIEW, so every background
     * pixel becomes a splat — and background depth is the least certain thing
     * the network predicts. Those land far behind the subject and form a dark
     * shell around it.
     *
     * Framing on the mean and the MAX distance therefore parked the camera
     * outside that shell, looking at its back face: a black box, with the
     * subject only visible once you had scrolled inside. Both statistics are
     * now robust — a median centre and the 80th-percentile radius — so the
     * camera frames the bulk of the cloud and the shell, if any, is behind it. */
    const n = this.count;
    const xs = new Float32Array(n), ys = new Float32Array(n), zs = new Float32Array(n);
    for (let i = 0; i < n; i++) { xs[i] = f32[i * 8]; ys[i] = f32[i * 8 + 1]; zs[i] = f32[i * 8 + 2]; }
    const med = (a) => { const b = Array.from(a).sort((p, q) => p - q); return b[b.length >> 1]; };
    this.center = [med(xs), med(ys), med(zs)];
    const ds = new Float32Array(n);
    for (let i = 0; i < n; i++)
      ds[i] = Math.hypot(xs[i] - this.center[0], ys[i] - this.center[1], zs[i] - this.center[2]);
    const sorted = Array.from(ds).sort((a, b) => a - b);
    const r80 = sorted[Math.floor(sorted.length * 0.8)] || sorted[sorted.length - 1] || 1;
    this.radius = r80;
    this.orbit.dist = Math.max(1e-3, r80 * 2.4);
    this.homeDist = this.orbit.dist;
    this.positions = f32;
    this.render();
  }

  /** Return to the framing chosen when the cloud was loaded. */
  resetCamera() {
    this.orbit.yaw = 0.6;
    this.orbit.pitch = 0.3;
    if (this.homeDist) this.orbit.dist = this.homeDist;
    this.render();
  }

  /** Depth-sort back to front, which alpha blending requires. */
  _sort(viewMatrix) {
    const n = this.count;
    const depth = new Float32Array(n);
    const p = this.positions;
    // Only the third row of the view matrix contributes to depth.
    const a = viewMatrix[2], b = viewMatrix[6], c = viewMatrix[10];
    for (let i = 0; i < n; i++) {
      depth[i] = a * p[i * 8] + b * p[i * 8 + 1] + c * p[i * 8 + 2];
    }
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    // Furthest first: more negative z is further away in view space.
    const order = Array.from(idx).sort((x, y) => depth[x] - depth[y]);
    return Uint32Array.from(order);
  }

  render() {
    const gl = this.gl;
    if (!this.count) return;
    const { yaw, pitch, dist } = this.orbit;
    const w = this.canvas.clientWidth || 640;
    const h = this.canvas.clientHeight || 480;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.05, 0.05, 0.05, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // Premultiplied alpha, matching the fragment shader's output.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const eye = [
      this.center[0] + dist * Math.cos(pitch) * Math.sin(yaw),
      this.center[1] + dist * Math.sin(pitch),
      this.center[2] + dist * Math.cos(pitch) * Math.cos(yaw),
    ];
    const view = lookAt(eye, this.center, [0, 1, 0]);
    const fov = 0.9;
    const proj = perspective(fov, w / h, 0.01, 1000);
    const focal = [h / (2 * Math.tan(fov / 2)), h / (2 * Math.tan(fov / 2))];

    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.loc.proj, false, proj);
    gl.uniformMatrix4fv(this.loc.view, false, view);
    gl.uniform2fv(this.loc.focal, focal);
    gl.uniform2fv(this.loc.viewport, [w, h]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.loc.tex, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.indexBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this._sort(view), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.loc.index);
    gl.vertexAttribIPointer(this.loc.index, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(this.loc.index, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(this.loc.corner);
    gl.vertexAttribPointer(this.loc.corner, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(this.loc.corner, 0);

    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
  }

  _bindInput() {
    let dragging = false, lx = 0, ly = 0;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      dragging = true; lx = e.clientX; ly = e.clientY; c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointerup', (e) => {
      dragging = false; c.releasePointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.orbit.yaw -= (e.clientX - lx) * 0.01;
      // Clamp the pitch short of the poles, where the up vector degenerates.
      this.orbit.pitch = Math.max(-1.5, Math.min(1.5,
        this.orbit.pitch + (e.clientY - ly) * 0.01));
      lx = e.clientX; ly = e.clientY;
      this.render();
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.orbit.dist *= Math.exp(e.deltaY * 0.001);
      this.render();
    }, { passive: false });
  }
}
