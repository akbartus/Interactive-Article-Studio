/* Splat editor worker. Two instances are used by splat-core.js:
   - "select" worker: parses files (load), keeps its own copy of positions/colours,
     answers selection queries (screen shapes, world shapes, floaters, colour flood).
   - "sort" worker: keeps positions + visibility flags, depth-sorts for rendering.
   Messages: { op, id, ... } → reply { id, ok, ... } (or { id, error }). */
importScripts("splat-data.js");
var D = self.SplatData;

var n = 0, pos = null, col = null;
// select state
var proj = null, projKey = "";
// sort state
var flags = null, depth = null, sortIdx = null, counts = new Uint32Array(65536);

function reply(id, data, transfer) { data.id = id; data.ok = true; self.postMessage(data, transfer || []); }

async function gunzip(buf) {
  if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot unpack .spz (no DecompressionStream)");
  var ds = new DecompressionStream("gzip");
  var stream = new Blob([buf]).stream().pipeThrough(ds);
  return await new Response(stream).arrayBuffer();
}

async function load(msg) {
  var buf = msg.buffer, fmt = D.detectFormat(buf, msg.name), d;
  var prog = function (f) { self.postMessage({ progress: true, id: msg.id, frac: f, label: "Reading " + fmt }); };
  prog(0);
  if (fmt === "ply") d = D.parsePly(buf, prog);
  else if (fmt === "spz") {
    var u = new Uint8Array(buf, 0, 2);
    d = D.parseSpzRaw(u[0] === 0x1f && u[1] === 0x8b ? await gunzip(buf) : buf);
  } else if (fmt === "ksplat") throw new Error(".ksplat files are not supported yet - convert to .splat or .ply first");
  else d = D.parseSplat(buf);
  buf = null; msg.buffer = null;
  self.postMessage({ progress: true, id: msg.id, frac: 0.8, label: "Preparing GPU data" });
  var N = d.n, H = Math.ceil(N / D.TEX_W) || 1;
  var A = new Float32Array(D.TEX_W * H * 4), B = new Uint32Array(D.TEX_W * H * 4);
  D.packRange(d, 0, N, A, B);
  var bounds = D.computeBounds(d, null, null);
  // keep our own copies for selection queries
  n = N; pos = d.pos.slice(); col = d.col.slice(); proj = null; projKey = "";
  reply(msg.id, { n: N, format: fmt, pointCloud: !!d.pointCloud, pos: d.pos, scl: d.scl, rot: d.rot, col: d.col, texA: A, texB: B, texH: H, bounds: bounds },
    [d.pos.buffer, d.scl.buffer, d.rot.buffer, d.col.buffer, A.buffer, B.buffer]);
}

function ensureProj(msg) {
  if (proj && projKey === msg.camKey && proj.length >= n * 2) return;
  if (!proj || proj.length < n * 2) proj = new Float32Array(n * 2);
  D.projectAll(pos, n, msg.view, msg.fx, msg.fy, msg.cx, msg.cy, proj);
  projKey = msg.camKey;
}

function sort(msg) {
  var t0 = performance.now();
  var padded = Math.ceil(n / D.TEX_W) * D.TEX_W || D.TEX_W; // whole texture rows for the order texture
  var out = msg.out ? new Uint32Array(msg.out) : new Uint32Array(padded);
  if (out.length < padded) out = new Uint32Array(padded);
  if (!depth || depth.length < n) depth = new Float32Array(n);
  if (!sortIdx || sortIdx.length < n) sortIdx = new Uint32Array(n);
  var a = msg.row[0], b = msg.row[1], c = msg.row[2], d = msg.row[3];
  var mn = Infinity, mx = -Infinity, cnt = 0, fl = flags;
  for (var i = 0; i < n; i++) {
    if (fl && (fl[i] & 6)) continue;
    var z = a * pos[3 * i] + b * pos[3 * i + 1] + c * pos[3 * i + 2] + d;
    depth[cnt] = z; sortIdx[cnt++] = i;
    if (z > 0) { if (z < mn) mn = z; if (z > mx) mx = z; } // range from splats in front of the camera
  }
  if (!(mx >= mn)) { mn = 0; mx = 1; }
  var scale = mx > mn ? 65535 / (mx - mn) : 1;
  counts.fill(0);
  for (var k = 0; k < cnt; k++) {
    var bin = ((depth[k] - mn) * scale) | 0;
    bin = bin < 0 ? 0 : bin > 65535 ? 65535 : bin;
    bin = 65535 - bin; // far first (back to front)
    depth[k] = bin;    // reuse as bin store
    counts[bin]++;
  }
  for (var j = 1; j < 65536; j++) counts[j] += counts[j - 1];
  for (var k2 = cnt - 1; k2 >= 0; k2--) out[--counts[depth[k2]]] = sortIdx[k2];
  reply(msg.id, { out: out.buffer, count: cnt, ms: performance.now() - t0 }, [out.buffer]);
}

function select(msg) {
  var hits, t0 = performance.now();
  switch (msg.shape) {
    case "rect": ensureProj(msg); hits = D.hitsRect(proj, n, msg.x0, msg.y0, msg.x1, msg.y1); break;
    case "brush": ensureProj(msg); hits = D.hitsCircle(proj, n, msg.x, msg.y, msg.r); break;
    case "lasso": ensureProj(msg); hits = D.hitsLasso(proj, n, msg.points); break;
    case "sphere": hits = D.hitsSphere(pos, n, msg.model, msg.center, msg.radius); break;
    case "box": hits = D.hitsBox(pos, n, msg.model, msg.min, msg.max); break;
    case "floaters": hits = D.findFloaters(pos, n, msg.flags, msg.radius, msg.minNeighbors); break;
    case "color": hits = D.colorFlood(pos, col, n, msg.flags, msg.seed, msg.tol, msg.cell); break;
    default: throw new Error("unknown selection shape " + msg.shape);
  }
  reply(msg.id, { hits: hits, ms: performance.now() - t0 }, [hits.buffer]);
}

self.onmessage = function (e) {
  var msg = e.data;
  Promise.resolve().then(function () {
    switch (msg.op) {
      case "load": return load(msg);
      case "setData":
        n = msg.n;
        if (msg.pos) pos = msg.pos;
        if (msg.col) col = msg.col;
        if (msg.flags !== undefined) flags = msg.flags;
        proj = proj && proj.length >= n * 2 ? proj : null; projKey = "";
        return reply(msg.id, {});
      case "setFlags": flags = msg.flags; return reply(msg.id, {});
      case "sort": return sort(msg);
      case "select": return select(msg);
      case "clear": n = 0; pos = col = flags = proj = depth = sortIdx = null; projKey = ""; return reply(msg.id, {});
      default: throw new Error("unknown op " + msg.op);
    }
  }).catch(function (err) {
    self.postMessage({ id: msg.id, ok: false, error: (err && err.message) || String(err) });
  });
};
