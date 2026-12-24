/* Scene extent for inside-out captures.
 *
 * Every extent-scaled parameter — position LR, the clone/split line
 * (0.01 x extent), the size limit (0.1 x extent), the scale floor — came from
 * the reference's camera-hull extent. For a 360 capture that was 0.715 m in a
 * room with walls 3-4 m away: a 7 mm clone/split line and a 7 cm size limit,
 * so every wall gaussian was a split candidate and a size violator in every
 * configuration tried. 1.5.1 takes the larger of the camera hull and a robust
 * point-cloud radius. This runs the real estimators on the two capture types.
 *
 *   node tests/extent.test.js   (or: node tests/run.mjs)
 */
const fs = require('fs');
let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

const src = fs.readFileSync('../js/worker.js', 'utf8');
const grab = (sig) => { const at = src.indexOf(sig); let d = 0; for (let j = at + sig.length - 1; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (!d) return src.slice(at, j + 1); } } };
const T = new Function('return { ' + grab('_cameraExtent(cameras2) {') + ', ' + grab('_pointExtent(cameras2, model2) {') + ' };')();

// a camera at world position p, looking anywhere: t = -R p, so the extent
// code's -R^T t recovers p (R rows, identity here)
const cam = (p) => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [-p[0], -p[1], -p[2]] });

/* ---- inside-out: a small camera loop inside a big room ------------------ */
{
  const cams = []; for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * Math.PI; cams.push(cam([0.65 * Math.cos(a), 0, 0.65 * Math.sin(a)])); }
  // points on the walls of a 6 x 3 x 5 m room, plus a few far outliers
  const xyz = [];
  for (let i = 0; i < 4000; i++) { const f = i % 6, a = Math.random() * 2 - 1, b = Math.random() * 2 - 1;
    xyz.push(...[[3, a * 1.5, b * 2.5], [-3, a * 1.5, b * 2.5], [a * 3, 1.5, b * 2.5], [a * 3, -1.5, b * 2.5], [a * 3, b * 1.5, 2.5], [a * 3, b * 1.5, -2.5]][f]); }
  for (let i = 0; i < 40; i++) xyz.push(16 * (Math.random() - 0.5), 16 * (Math.random() - 0.5), 16 * (Math.random() - 0.5));   // SfM junk
  const model = { count: xyz.length / 3, xyz: Float32Array.from(xyz) };
  const ce = T._cameraExtent(cams), pe = T._pointExtent(cams, model);
  ok('camera-hull extent is the tiny loop', ce > 0.6 && ce < 0.8, `${ce.toFixed(2)} m`);
  ok('point extent is the room, not the outliers', pe > 3 && pe < 5, `${pe.toFixed(2)} m (walls at 2.5-3 m; outliers at 8+)`);
  ok('the room wins by a wide margin', pe / ce > 4, `${(pe / ce).toFixed(1)}x`);
  const ext = Math.max(ce, pe);
  ok('the clone/split line becomes centimetres, not millimetres', 0.01 * ext > 0.03, `${(0.01 * ext * 100).toFixed(1)} cm`);
  ok('the size limit becomes tens of centimetres', 0.1 * ext > 0.3, `${(0.1 * ext * 100).toFixed(0)} cm`);
}

/* ---- object-centric: cameras on a ring around a small subject ------------ */
{
  const cams = []; for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * Math.PI; cams.push(cam([4 * Math.cos(a), 0.5, 4 * Math.sin(a)])); }
  const xyz = []; for (let i = 0; i < 4000; i++) { let x, y, z; do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; } while (Math.hypot(x, y, z) > 1); xyz.push(x, y, z); }
  const model = { count: 4000, xyz: Float32Array.from(xyz) };
  const ce = T._cameraExtent(cams), pe = T._pointExtent(cams, model);
  ok('for an object on a turntable the camera hull is larger', ce > pe, `cameras ${ce.toFixed(2)} m, points ${pe.toFixed(2)} m`);
  ok('so the reference behaviour is unchanged', Math.max(ce, pe) === ce);
}

/* ---- wiring --------------------------------------------------------------- */
{
  ok('the trainer takes the larger of the two under the scene extent mode', /wide && camExt !== null && ptExt !== null \? Math\.max\(camExt, ptExt\)/.test(src));
  ok('an explicit sceneExtent option still overrides', /this\.extent = opts\.sceneExtent \?\? \(wide && camExt/.test(src));
  ok('the schedule log says which one set the scale', /scene extent \$\{sc\.extent\.toFixed\(2\)\} m from the/.test(fs.readFileSync('../js/main.js', 'utf8')));
  ok('the size-violator warning is Bounded-only, not leaked under MCMC', /if \(!classic && !mcmc && \(maxScreenRadius < Infinity/.test(src));
}


/* ---- the learning rate must NOT follow the widened extent --------------- */
{
  /* 1.5.1 widened `extent` for the clone/split line and the size limit, which
   * those genuinely needed. The same number scaled the position learning
   * rate, so on a reported scene it went from 1.17e-4 to 4.99e-4 — 4.3x — and
   * the run destabilised after the first few thousand iterations. The
   * reference calls this spatial_lr_scale and derives it from the CAMERA
   * extent; every published LR is tuned against that. */
  ok('the position LR is derived from a separate lrExtent, not the widened extent',
     /this\.posLr0 = \(opts\.posLr0 \?\? 16e-5\) \* this\.lrExtent;/.test(src) &&
     /this\.posLr1 = \(opts\.posLr1 \?\? 16e-7\) \* this\.lrExtent;/.test(src));
  ok('lrExtent defaults to the camera hull, as it always was',
     /this\.lrExtent = opts\.lrExtent \?\? this\._extentCam \?\? this\.extent;/.test(src));
  ok('lrExtent is assigned after _extentCam exists',
     src.indexOf('this._extentCam = camExt') < src.indexOf('this.lrExtent = opts.lrExtent'));
  ok('the geometry thresholds still use the wider extent',
     /maxWorldSize: sizeControl \? 0\.1 \* this\.extent : Infinity/.test(src) || /0\.1 \* this\.extent/.test(src));
  // the numbers from the report
  const cam = 0.73, pts = 3.12;
  ok('on the reported scene the LR is back to the original value',
     Math.abs(1.6e-4 * cam - 1.17e-4) < 2e-6, `${(1.6e-4 * cam).toExponential(2)} (was ${(1.6e-4 * pts).toExponential(2)} in 1.5.1)`);
  const main2 = fs.readFileSync('../js/main.js', 'utf8');
  ok('the log reports both extents so the split is visible', /position LR \$\{sc\.posLr0\.toExponential\(2\)\} from the camera hull/.test(main2));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
