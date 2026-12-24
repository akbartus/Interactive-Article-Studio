/* Geometry of the 360 -> cubemap slice.
 *
 * Every failure mode here is silent. A transposed face rotation still
 * produces six plausible-looking photographs — they just do not agree about
 * where the world is, and SfM either fails to register them or registers them
 * into a scene that is subtly wrong. A latitude sign flip gives you a world
 * that is upside down but internally consistent, so it trains fine and looks
 * wrong. None of it throws.
 *
 * So the mapping is pinned against directions computed independently.
 *
 *   node pano360.test.js
 */
const P = require('../js/pano360.js');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const close = (a, b, t) => Math.abs(a - b) <= (t ?? 1e-9);

/* ---- 1. the face rotations are proper rotations ----------------------- */
{
  let allOrtho = true, allProper = true;
  for (const R of P.FACE_ROTS) {
    // R R^T = I
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += R[i * 3 + k] * R[j * 3 + k];
      if (!close(s, i === j ? 1 : 0, 1e-12)) allOrtho = false;
    }
    // det = +1, not -1: a reflection would mirror every face and flip
    // handedness, which reads as a plausible image and an impossible scene
    const det = R[0] * (R[4] * R[8] - R[5] * R[7])
              - R[1] * (R[3] * R[8] - R[5] * R[6])
              + R[2] * (R[3] * R[7] - R[4] * R[6]);
    if (!close(det, 1, 1e-12)) allProper = false;
  }
  ok('all six face rotations are orthonormal', allOrtho);
  ok('all six are proper rotations (det +1), not reflections', allProper);
}

/* ---- 2. face centres point where their names say -------------------- */
{
  const size = 64, fov = 100, f = P.faceFocal(size, fov);
  // the centre pixel of a face is its principal ray
  const centre = (k) => {
    const d = P.faceRay(k, size / 2 - 0.5, size / 2 - 0.5, size, f);
    const n = Math.hypot(d.x, d.y, d.z);
    return [d.x / n, d.y / n, d.z / n];
  };
  // camera convention: x right, y DOWN, z forward
  const want = [
    ['front', [0, 0, 1]],
    ['right', [1, 0, 0]],
    ['back', [0, 0, -1]],
    ['left', [-1, 0, 0]],
    ['down', [0, 1, 0]],
    ['up', [0, -1, 0]],
  ];
  let allOk = true;
  const got = [];
  for (let k = 0; k < 6; k++) {
    const c = centre(k), w = want[k][1];
    got.push(`${want[k][0]}(${c.map((v) => v.toFixed(2)).join(',')})`);
    if (!close(c[0], w[0], 1e-9) || !close(c[1], w[1], 1e-9) || !close(c[2], w[2], 1e-9)) allOk = false;
  }
  ok('each face looks along its own axis', allOk, got.join(' '));
  ok('the six names match the six rotations', P.FACE_NAMES.length === P.FACE_ROTS.length);
}

/* ---- 3. the six faces tile the whole sphere -------------------------- */
{
  // Sample directions uniformly and check every one lands inside at least one
  // face. A gap means part of the pano is never handed to the solver — the
  // scene simply has a hole in it, and nothing reports that.
  const size = 96, fov = 100, f = P.faceFocal(size, fov);
  let covered = 0, total = 0, minCover = 9;
  for (let a = 0; a < 60; a++) {
    for (let b = 0; b < 30; b++) {
      const lon = (a / 60) * 2 * Math.PI - Math.PI;
      const lat = (b / 30) * Math.PI - Math.PI / 2;
      // direction in camera convention (y down)
      const d = [Math.cos(lat) * Math.sin(lon), -Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
      let hits = 0;
      for (let k = 0; k < 6; k++) {
        const R = P.FACE_ROTS[k];
        // rig -> face
        const fx = R[0] * d[0] + R[1] * d[1] + R[2] * d[2];
        const fy = R[3] * d[0] + R[4] * d[1] + R[5] * d[2];
        const fz = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
        if (fz <= 1e-9) continue;
        const px = f * fx / fz + size / 2, py = f * fy / fz + size / 2;
        if (px >= 0 && px < size && py >= 0 && py < size) hits++;
      }
      total++;
      if (hits > 0) covered++;
      if (hits < minCover) minCover = hits;
    }
  }
  ok('the six faces cover the entire sphere with no gaps', covered === total,
     `${covered}/${total} directions covered`);
  ok('every direction lands in at least one face', minCover >= 1, `worst coverage ${minCover}`);
}

/* ---- 4. the overlap that makes seam features matchable ---------------- */
{
  // At 90 degrees the faces exactly abut and a feature on a seam appears in
  // one face only; nothing ties the faces of a pano together. The default 100
  // must actually produce double coverage near the seams.
  const count = (fov) => {
    const size = 96, f = P.faceFocal(size, fov);
    let multi = 0, total = 0;
    for (let a = 0; a < 120; a++) {
      const lon = (a / 120) * 2 * Math.PI - Math.PI;
      const d = [Math.sin(lon), 0, Math.cos(lon)];   // equator
      let hits = 0;
      for (let k = 0; k < 6; k++) {
        const R = P.FACE_ROTS[k];
        const fx = R[0] * d[0] + R[1] * d[1] + R[2] * d[2];
        const fy = R[3] * d[0] + R[4] * d[1] + R[5] * d[2];
        const fz = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
        if (fz <= 1e-9) continue;
        const px = f * fx / fz + size / 2, py = f * fy / fz + size / 2;
        if (px >= 0 && px < size && py >= 0 && py < size) hits++;
      }
      total++;
      if (hits >= 2) multi++;
    }
    return multi / total;
  };
  const at100 = count(100), at90 = count(90);
  // four side faces x 100 degrees over a 360-degree equator = 40 degrees of
  // overlap = 11.1% double-covered, i.e. 10 degrees at each of the four seams
  ok('100-degree faces overlap, so seam features appear in two views',
     at100 > 0.08 && at100 < 0.15, `${(at100 * 100).toFixed(1)}% of the equator is double-covered`);
  ok('90-degree faces would abut with almost no overlap',
     at90 < at100 / 3, `${(at90 * 100).toFixed(0)}% at 90 vs ${(at100 * 100).toFixed(0)}% at 100`);
}

/* ---- 5. focal is exact, not estimated -------------------------------- */
{
  // f = (size/2) / tan(fov/2) is the whole point: the Poses stage gets a
  // known field of view instead of a guess, and focal error is the largest
  // single source of drift in a monocular solve.
  const size = 1024;
  for (const fov of [90, 100, 120]) {
    const f = P.faceFocal(size, fov);
    // invert it: the horizontal half-angle subtended by half the face
    const back = 2 * Math.atan((size / 2) / f) * 180 / Math.PI;
    ok(`focal for a ${fov}-degree face inverts exactly`, close(back, fov, 1e-9),
       `f=${f.toFixed(2)}px -> ${back.toFixed(6)} deg`);
  }
}

/* ---- 6. equirect mapping round-trips --------------------------------- */
{
  const W = 4000, H = 2000;
  // pano centre pixel is lon 0, lat 0 = straight ahead (+z)
  const mid = P.rayToEquirect({ x: 0, y: 0, z: 1 }, W, H);
  ok('straight ahead maps to the centre of the pano',
     close(mid.sx, W / 2 - 0.5, 1e-6) && close(mid.sy, H / 2 - 0.5, 1e-6),
     `(${mid.sx.toFixed(1)}, ${mid.sy.toFixed(1)})`);

  const up = P.rayToEquirect({ x: 0, y: -1, z: 0 }, W, H);
  ok('up maps to the top row, not the bottom', close(up.sy, -0.5, 1e-6), `sy=${up.sy.toFixed(2)}`);

  const right = P.rayToEquirect({ x: 1, y: 0, z: 0 }, W, H);
  ok('+x maps a quarter of the way right', close(right.sx, W * 0.75 - 0.5, 1e-6), `sx=${right.sx.toFixed(1)}`);

  // longitude must wrap: the seam is the same meridian on both edges
  const a = P.rayToEquirect({ x: -1e-9, y: 0, z: -1 }, W, H);
  const b = P.rayToEquirect({ x: 1e-9, y: 0, z: -1 }, W, H);
  ok('the pano seam wraps rather than clamping',
     Math.abs(a.sx - b.sx) > W * 0.9, `${a.sx.toFixed(0)} vs ${b.sx.toFixed(0)}`);
}

/* ---- 7. aspect detection and face sizing ----------------------------- */
{
  ok('accepts a 2:1 pano', P.isEquirect(4096, 2048));
  ok('accepts a stitcher-sloppy 1.99:1', P.isEquirect(3980, 2000));
  ok('rejects an ordinary photo', !P.isEquirect(4000, 3000));
  ok('rejects a square', !P.isEquirect(2048, 2048));
  ok('rejects zero height without dividing by it', !P.isEquirect(4000, 0));

  ok('face size never invents pixels beyond a quarter of the pano width',
     P.faceSizeFor(4096) <= 4096 / 4, `${P.faceSizeFor(4096)}px from a 4096px pano`);
  ok('face size is clamped for enormous panos', P.faceSizeFor(11008) === 1280, `${P.faceSizeFor(11008)}px`);
  ok('face size has a floor for small panos', P.faceSizeFor(1024) === 512, `${P.faceSizeFor(1024)}px`);
  ok('face size is a multiple of 64', P.faceSizeFor(4096) % 64 === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
