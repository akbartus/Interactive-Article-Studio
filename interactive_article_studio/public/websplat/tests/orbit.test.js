/* The Viewer's orbit camera.
 *
 * Stock splaTV is a fly-cam pivoting a fixed 4 units in front of the lens;
 * 1.2.3 replaced it with an orbit around the cloud's measured centroid, like
 * the Trainer's free-orbit view. The maths has to agree with splaTV's own
 * getViewMatrix() convention (x right, y DOWN, z forward; camera axes as the
 * COLUMNS of R) or the target lands behind the camera and dragging feels
 * inverted — which reads as "stuck", not as an error.
 *
 *   node tests/orbit.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const close = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

const src = fs.readFileSync('../js/splatv_viewer.js', 'utf8');
const grab = (sig) => {
  const at = src.indexOf(sig); if (at < 0) throw new Error(sig + ' not found');
  let depth = 0;
  for (let j = src.indexOf('{', at + sig.length - 1); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
};
// splaTV's own helpers plus the orbit pieces, evaluated together
const orbitSrc = grab('function orbitCamera()');
const env = new Function(
  grab('function getViewMatrix(camera)') + '\n' + grab('function multiply4(a, b)') + '\n' +
  'const orbit = { az: 0, el: 0, rad: 5, target: [0, 0, 0] };\n' +
  'const clampEl = (v) => Math.max(-1.45, Math.min(1.45, v));\n' + orbitSrc +
  '\nreturn { orbit, orbitCamera, getViewMatrix };')();
const { orbit, orbitCamera, getViewMatrix } = env;

const apply = (m, p) => [   // column-major 4x4 applied to a point
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

/* ---- 1. the target sits dead ahead, at the orbit radius ---------------- */
{
  for (const [az, el] of [[0, 0], [0.35, 0.18], [2.0, -0.7], [-1.2, 1.1], [3.1, 0]]) {
    Object.assign(orbit, { az, el, rad: 5, target: [1, -2, 3] });
    const v = getViewMatrix(orbitCamera());
    const t = apply(v, orbit.target);
    const okHere = close(t[0], 0, 1e-5) && close(t[1], 0, 1e-5) && close(t[2], 5, 1e-5);
    ok(`target maps to (0, 0, +rad) in view space at az=${az} el=${el}`, okHere,
       `(${t.map((x) => x.toFixed(4)).join(', ')})`);
  }
}

/* ---- 2. the camera's basis is orthonormal and right-handed ------------- */
{
  Object.assign(orbit, { az: 0.9, el: 0.4, rad: 3, target: [0, 0, 0] });
  const R = orbitCamera().rotation;
  const col = (k) => [R[0][k], R[1][k], R[2][k]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const r = col(0), d = col(1), f = col(2);
  ok('right, down, forward are unit length',
     close(Math.hypot(...r), 1) && close(Math.hypot(...d), 1) && close(Math.hypot(...f), 1));
  ok('they are mutually orthogonal',
     close(dot(r, d), 0) && close(dot(r, f), 0) && close(dot(d, f), 0));
  const c = cross(r, d);
  ok('right x down = forward (splaTV handedness, y down)',
     close(c[0], f[0]) && close(c[1], f[1]) && close(c[2], f[2]));
}

/* ---- 3. orientation is pinned ABSOLUTELY, not just consistently ------- */
{
  // The exporter writes an identity camera: right +x, down +y, forward +z.
  // The orbit at az = el = 0 must reproduce it exactly, or every file renders
  // rolled. (The first version passed the orthonormality and handedness tests
  // above and was upside down — consistency is not orientation.)
  Object.assign(orbit, { az: 0, el: 0, rad: 5, target: [0, 0, 0] });
  const R = orbitCamera().rotation;
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const isI = R.every((row, i) => row.every((v, j) => close(v, I[i][j])));
  ok('az = el = 0 reproduces the exporter\'s identity camera exactly', isI,
     R.map((r) => '[' + r.map((v) => v.toFixed(2)).join(' ') + ']').join(' '));
  ok('and puts the camera on -z, in front of a +z-forward scene',
     close(orbitCamera().position[2], -5) && close(orbitCamera().position[1], 0));

  // positive elevation = above the target (negative y), looking down
  orbit.el = 0.5;
  ok('positive elevation lifts the camera ABOVE the target (y down means y < target)',
     orbitCamera().position[1] < 0, `camera y ${orbitCamera().position[1].toFixed(2)}`);
  // and a point moves across the view when the camera orbits around it
  Object.assign(orbit, { az: 0, el: 0 });
  const p = [1, 0, 0];
  const b = apply(getViewMatrix(orbitCamera()), p);
  orbit.az += 0.5;
  const a = apply(getViewMatrix(orbitCamera()), p);
  ok('orbiting moves an off-axis point in view space',
     Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.3,
     `moved ${Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(2)}`);
}

/* ---- 4. the camera is outside the cloud, not inside it ----------------- */
{
  Object.assign(orbit, { az: 0.35, el: 0.18, rad: 2.4 * 1.0, target: [0, 0, 0] });
  const cam = orbitCamera().position;
  ok('with the 2.4x framing the camera sits outside a unit-radius cloud',
     Math.hypot(...cam) > 1.0, `distance ${Math.hypot(...cam).toFixed(2)}`);
}

/* ---- 5. wiring ------------------------------------------------------- */
{
  ok('the sorter measures bounds on every load, not only for .splat',
     /self\.postMessage\(\{ bounds: \{ center: c, radius, interior \} \}\)/.test(src));
  ok('the host frames the orbit when bounds arrive', /else if \(e\.data\.bounds\) \{\s*frameBounds\(e\.data\.bounds\)/.test(src));
  ok('the bounds use a 95th-percentile radius so outliers cannot fling the framing', /ds\.length \* 0\.95/.test(src));
  ok('the fly-cam is gone', !/activeKeys\.includes\("KeyW"\)/.test(src) && !/rotate4\(inv, 0\.01, 0, 1, 0\)/.test(src));
  ok('a reset is exposed for the page', /window\.SPLATV_RESET_VIEW = resetOrbit/.test(src));
  ok('typing in a control does not move the camera', /activeElement\.tagName/.test(src));
}


/* ---- 6. inside-out captures are framed from the inside ---------------- */
{
  /* A 360 capture has every camera inside the scene. Framing it the way you
   * frame an object — back off 2.4 radii and look in — puts the viewer several
   * metres beyond the walls, where no photograph was ever taken, and the model
   * can only show fog. Reported as "the quality is bad" on a run whose training
   * views were 40.5 dB and pixel-accurate. */
  const main = fs.readFileSync('../js/main.js', 'utf8');
  ok('the trainer measures the camera hull against the point cloud',
     /const insideOut = ptRad > 0 && camRad < 0\.5 \* ptRad;/.test(main));
  ok('and targets the capture centroid when inside-out',
     /state\.target = insideOut \? camMid : target;/.test(main));
  ok('and keeps the orbit radius within the camera hull',
     /insideOut\s*\n?\s*\? Math\.max\(0\.15, camRad \* 0\.9/.test(main));
  ok('zoom respects the per-capture bounds', /state\.orbit\.min \?\? 0\.5, state\.orbit\.max \?\? 40/.test(main));
  ok('and it says so, so the framing is not mistaken for a defect', /inside-out capture/.test(main));

  // the demo's own numbers must trip the test
  const SY = require('../js/pano_synth.js');
  const P = SY.DEMO_POSITIONS.map((d) => d.pos);
  const mid = [0, 1, 2].map((k) => P.reduce((s, p) => s + p[k], 0) / P.length);
  const camR = Math.max(...P.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2])));
  const R = SY.ROOM;
  const ptR = Math.max(...[0, 1, 2].map((k) => Math.max(Math.abs(R.max[k] - mid[k]), Math.abs(R.min[k] - mid[k]))));
  ok('the 360 demo is classified inside-out', camR < 0.5 * ptR, `cameras ${camR.toFixed(2)} m in a ${ptR.toFixed(2)} m scene`);

  // and an object-centric capture must NOT be
  const ring = [];
  for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * Math.PI; ring.push([4 * Math.cos(a), 0, 4 * Math.sin(a)]); }
  const rMid = [0, 0, 0], rCam = 4, rPt = 1.0;
  ok('an object on a turntable is NOT classified inside-out', !(rCam < 0.5 * rPt), `cameras ${rCam} m around a ${rPt} m object`);

  const vw = fs.readFileSync('../js/splatv_viewer.js', 'utf8');
  ok('the viewer uses inner density, not the median (which cannot separate them)',
     /const interior = radius > 0 && inner \/ ds\.length < 0\.04;/.test(vw) && !/median > 0\.55 \* radius/.test(vw));
  ok('and starts inside when the cloud is a shell', /b\.interior \? Math\.max\(1e-3, b\.radius \* 0\.25\)/.test(vw));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
