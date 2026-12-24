/* =====================================================================
 *  WebSplat — synthetic 360 panoramas
 *
 *  Real 360 photos are the one input you cannot improvise: you need a 360
 *  camera, and a place to walk it around. This renders a small textured room
 *  as equirectangular panoramas from several positions inside it, so the
 *  whole 360 GS path — slice, solve, train — can be exercised with one click.
 *
 *  It is a tiny ray caster, not a renderer: planes and boxes, analytic
 *  intersection, a fixed light, and procedural textures chosen for SfM
 *  rather than looks. Every surface carries a checker or stripe pattern PLUS
 *  hashed speckle, because the camera solver matches FEATURES: a smooth
 *  coloured wall is a wall it cannot register, however pretty.
 *
 *  Convention. The pixel -> ray mapping is the EXACT inverse of
 *  pano360.js rayToEquirect(): lon = atan2(x, z), lat = asin(-y), with y
 *  DOWN. Get that wrong and the slicer produces six perfectly good faces of
 *  a mirrored room — which SfM will happily solve, into a mirrored scene.
 *  The test in tests/panosynth.test.js round-trips it.
 * ===================================================================== */
'use strict';

/* ---- geometry --------------------------------------------------------- */
// direction for equirect pixel (px, py) in a W x H image, camera convention
function pixelToRay(px, py, W, H) {
  const lon = ((px + 0.5) / W) * 2 * Math.PI - Math.PI;
  const lat = (0.5 - (py + 0.5) / H) * Math.PI;
  const cl = Math.cos(lat);
  return [cl * Math.sin(lon), -Math.sin(lat), cl * Math.cos(lon)];
}

// hash noise in [0,1), stable per integer cell
function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/* Value noise: smooth, band-limited, and — crucially — RESOLVABLE.
 *
 * The first version of this scene used 3 mm hashed speckle, which sounds like
 * texture and is not. A 512 px face at 100 degrees spans ~14 mm per pixel at
 * 3 m, so those cells were sub-pixel: they aliased differently in every view,
 * destroying real matches and inventing false ones. What the matcher was left
 * with was brick courses and a checkerboard — the most repetitive patterns
 * possible — and only ~1% of its matches survived geometric verification.
 *
 * A feature detector needs blobs roughly 8-16 px across, at scales it can
 * find in more than one view, and NON-repeating so the ratio test can pick a
 * winner. Two octaves of value noise at 6 and 18 cells/metre give blobs of
 * ~12 and ~4 cm: 8-30 px at room distances, unique everywhere. */
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);            // smoothstep
  const u = s(xf), v = s(yf), w = s(zf);
  let a = 0;
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const wgt = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
    a += wgt * hash(xi + dx, yi + dy, zi + dz);
  }
  return a;
}
// the per-surface detail every material gets: two octaves, mean ~1
function grain(p) {
  return 0.72 + 0.40 * vnoise(p[0] * 6, p[1] * 6, p[2] * 6)
              + 0.16 * vnoise(p[0] * 18 + 31.7, p[1] * 18 + 11.3, p[2] * 18 + 57.1);
}

/* A room 6 m wide, 3 m tall, 5 m deep, y DOWN: floor at +1.5, ceiling at
 * -1.5. Walls are distinct hues so the solver's colour cloud reads at a
 * glance. Three boxes and a pillar give parallax between panoramas — a
 * bare room would solve, but would train into six flat walls. */
const ROOM = { min: [-3, -1.5, -2.5], max: [3, 1.5, 2.5] };
const BOXES = [
  { min: [-2.4, 0.7, -1.6], max: [-1.4, 1.5, -0.6], hue: [0.85, 0.35, 0.30] },   // crate, back-left
  { min: [1.2, 0.3, 0.4], max: [2.2, 1.5, 1.4], hue: [0.30, 0.55, 0.85] },      // tall box, front-right
  { min: [-0.4, 1.1, 1.3], max: [0.6, 1.5, 2.1], hue: [0.90, 0.75, 0.25] },     // low box, front
  { min: [0.4, -1.5, -1.9], max: [0.9, 1.5, -1.4], hue: [0.70, 0.70, 0.72] },   // pillar, floor to ceiling
];
const LIGHT = [0.35, -0.8, 0.45];   // from above-front-right, y down so "above" is -y

function normalize3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
const LIGHT_N = normalize3(LIGHT);

// ray vs axis-aligned box from INSIDE or outside; returns {t, n} of the
// nearest face hit with t > eps, or null
function hitBox(o, d, b, inside) {
  let t0 = -Infinity, t1 = Infinity, n0 = 0, n1 = 0;
  for (let a = 0; a < 3; a++) {
    const inv = 1 / (d[a] || 1e-12);
    let ta = (b.min[a] - o[a]) * inv, tb = (b.max[a] - o[a]) * inv;
    let na = -1, nb = 1;
    if (ta > tb) { const t = ta; ta = tb; tb = t; na = 1; nb = -1; }
    if (ta > t0) { t0 = ta; n0 = a * 2 + (na < 0 ? 0 : 1); }
    if (tb < t1) { t1 = tb; n1 = a * 2 + (nb < 0 ? 0 : 1); }
    if (t0 > t1) return null;
  }
  // inside the room we want the far face (t1); for a solid box the near one
  const t = inside ? t1 : t0;
  if (t <= 1e-4) return null;
  const face = inside ? n1 : n0;
  const n = [0, 0, 0]; n[face >> 1] = (face & 1) ? 1 : -1;
  if (inside) { n[face >> 1] = -n[face >> 1]; }                     // room walls face inward
  return { t, n, face: face >> 1 };
}

/* ---- surface shading -------------------------------------------------- */
function shade(p, n, face, hue, isRoom) {
  // texture coordinates: the two axes in the plane of the face
  const ax = face === 0 ? [1, 2] : face === 1 ? [0, 2] : [0, 1];
  const u = p[ax[0]], v = p[ax[1]];
  let r, g, b;
  if (isRoom && face === 1 && n[1] < 0) {
    // floor: 0.5 m checkerboard, warm/cool, plus speckle
    /* A plain checkerboard is the worst case for a matcher: every tile corner
     * has the same descriptor, so the ratio test rejects them all. Each tile
     * gets its own hue and lightness instead, so a corner is identifiable. */
    const tu = Math.floor(u * 2), tv = Math.floor(v * 2);
    const c = ((tu + tv) & 1) ? 0.74 : 0.44;
    const t = hash(tu, tv, 7);
    r = c * (0.80 + 0.34 * t); g = c * (0.80 + 0.26 * hash(tu, tv, 19)); b = c * (0.62 + 0.30 * hash(tu, tv, 43));
  } else if (isRoom && face === 1) {
    // ceiling: pale, faint 1 m grid so the top of the sphere is not featureless
    const grid = (Math.abs((u % 1 + 1) % 1 - 0.5) < 0.02 || Math.abs((v % 1 + 1) % 1 - 0.5) < 0.02) ? 0.66 : 0.88;
    // panels of varying tint, so the ceiling is not one flat tone
    const pan = 0.86 + 0.22 * hash(Math.floor(u * 1.5), Math.floor(v * 1.5), 3);
    r = grid * pan; g = grid * pan; b = grid * pan * 1.02;
  } else if (isRoom) {
    // walls: each wall its own hue, with 0.4 m brick courses and a poster or two
    const wall = face === 0 ? (n[0] > 0 ? 0 : 1) : (n[2] > 0 ? 2 : 3);
    const wallSeed = 101 + wall * 17;
    const hues = [[0.62, 0.72, 0.60], [0.75, 0.62, 0.55], [0.58, 0.64, 0.78], [0.80, 0.74, 0.58]][wall];
    const row = Math.floor(v * 2.5), off = (row & 1) ? 0.3 : 0;
    const col = Math.floor(u * 1.6 + off);
    const mortar = (Math.abs(((v * 2.5) % 1 + 1) % 1) < 0.06) || (Math.abs(((u * 1.6 + off) % 1 + 1) % 1) < 0.05);
    // every brick a slightly different shade — a wall of identical bricks
    // gives identical descriptors and matches nothing
    let k = mortar ? 0.52 : (0.80 + 0.34 * hash(col, row, wallSeed));
    // a "poster": a saturated rectangle with a border, one per wall
    const pu = u - (wall * 0.7 - 1.0), pv = v + 0.3;
    if (Math.abs(pu) < 0.45 && Math.abs(pv) < 0.3) {
      const border = Math.abs(pu) > 0.40 || Math.abs(pv) > 0.25;
      const pc = [[0.9, 0.2, 0.3], [0.2, 0.7, 0.4], [0.95, 0.6, 0.1], [0.4, 0.3, 0.9]][wall];
      r = border ? 0.1 : pc[0]; g = border ? 0.1 : pc[1]; b = border ? 0.1 : pc[2];
      const stripe = Math.floor((pu + 0.45) * 8) & 1;
      if (!border && stripe) { r *= 0.7; g *= 0.7; b *= 0.7; }
      k = 1;
      return [r, g, b, k];
    }
    r = hues[0] * k; g = hues[1] * k; b = hues[2] * k;
  } else {
    // boxes: hue with a contrasting stripe near each edge
    const eu = Math.min((u % 1 + 1) % 1, 1 - (u % 1 + 1) % 1), ev = Math.min((v % 1 + 1) % 1, 1 - (v % 1 + 1) % 1);
    const edge = eu < 0.08 || ev < 0.08;
    const band = Math.floor(v * 4) & 1;
    let k = edge ? 0.35 : (band ? 0.85 : 1.0);
    r = hue[0] * k; g = hue[1] * k; b = hue[2] * k;
  }
  return [r, g, b, 1];
}

/* Render one equirect panorama from position `pos`, yawed by `yaw` radians
 * about the vertical axis. Returns RGBA bytes, W x H. */
function renderEquirect(pos, yaw, W, H) {
  const out = new Uint8ClampedArray(W * H * 4);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      let d = pixelToRay(px, py, W, H);
      // yaw the camera: rotate the ray about y
      d = [d[0] * cy + d[2] * sy, d[1], -d[0] * sy + d[2] * cy];
      let best = null, bestHue = null, bestRoom = false;
      const room = hitBox(pos, d, ROOM, true);
      if (room) { best = room; bestRoom = true; }
      for (const bx of BOXES) {
        const h = hitBox(pos, d, bx, false);
        if (h && (!best || h.t < best.t)) { best = h; bestHue = bx.hue; bestRoom = false; }
      }
      const o = (py * W + px) * 4;
      if (!best) { out[o] = out[o + 1] = out[o + 2] = 0; out[o + 3] = 255; continue; }
      const p = [pos[0] + d[0] * best.t, pos[1] + d[1] * best.t, pos[2] + d[2] * best.t];
      const [r, g, b] = shade(p, best.n, best.face, bestHue, bestRoom);
      // lambert with a floor so shadowed faces still show texture
      const lam = Math.max(0, best.n[0] * LIGHT_N[0] + best.n[1] * LIGHT_N[1] + best.n[2] * LIGHT_N[2]);
      let L = 0.55 + 0.45 * lam;
      // resolvable surface grain — see grain() for why 3 mm speckle was worse
      // than nothing
      L *= grain(p);
      // faint distance fog for a depth cue
      const fog = Math.exp(-best.t * 0.06);
      out[o] = 255 * Math.min(1, r * L * fog + 0.02 * (1 - fog));
      out[o + 1] = 255 * Math.min(1, g * L * fog + 0.02 * (1 - fog));
      out[o + 2] = 255 * Math.min(1, b * L * fog + 0.025 * (1 - fog));
      out[o + 3] = 255;
    }
  }
  return out;
}

/* Six positions on a loop through the room, each yawed a little, so the
 * solver has to recover both translation and rotation. All well inside the
 * walls and clear of the boxes. */
const DEMO_POSITIONS = (() => {
  /* Eight positions on a gentle loop, ~1.3 m across, near the middle of the
   * room. Two constraints pull against each other and both matter:
   *
   *   - enough BASELINE that triangulation is well conditioned, and
   *   - enough OVERLAP that consecutive views share features.
   *
   * The first version put six cameras 2-3 m apart in a 6 m room. That is
   * plenty of baseline and far too little overlap: at 100 degrees per face,
   * neighbouring views barely saw the same wall, and SfM registered 13 of 36
   * images. A tighter loop with more stops registers nearly all of them, and
   * still has metres of parallax against walls 2-4 m away.
   *
   * Yaw varies slowly around the loop so the solver must recover rotation as
   * well as translation, but never so fast that a face jumps to new geometry. */
  const out = [];
  const N = 8, R = 0.65;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * 2 * Math.PI;
    out.push({
      pos: [R * Math.cos(t) * 1.5, 0.05 + 0.12 * Math.sin(t * 2), R * Math.sin(t) + 0.15],
      yaw: 0.30 * Math.sin(t + 0.6),
    });
  }
  return out;
})();

if (typeof module !== 'undefined' && module.exports)
  module.exports = { pixelToRay, hitBox, renderEquirect, DEMO_POSITIONS, ROOM, BOXES };
if (typeof window !== 'undefined')
  window.PanoSynth = { pixelToRay, hitBox, renderEquirect, DEMO_POSITIONS, ROOM, BOXES };
