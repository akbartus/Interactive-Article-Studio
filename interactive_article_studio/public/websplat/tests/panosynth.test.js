/* The synthetic 360 demo.
 *
 * Two things can go quietly wrong. The pixel -> ray mapping can fail to be
 * the inverse of the slicer's ray -> pixel mapping, in which case the six
 * faces are perfect pictures of a mirrored room and SfM solves a mirrored
 * scene. And the textures can be too smooth for the feature detector, in
 * which case the demo renders beautifully and registers nothing.
 *
 *   node tests/panosynth.test.js   (or: node tests/run.mjs)
 */
const S = require('../js/pano_synth.js');
const P = require('../js/pano360.js');

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };
const close = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

/* ---- 1. exact inverse of the slicer's mapping -------------------------- */
{
  const W = 512, H = 256;
  let worst = 0;
  for (let py = 0; py < H; py += 7) for (let px = 0; px < W; px += 11) {
    const d = S.pixelToRay(px, py, W, H);
    const back = P.rayToEquirect({ x: d[0], y: d[1], z: d[2] }, W, H);
    // sx wraps at the seam; compare modulo W
    let dx = Math.abs(back.sx - px); dx = Math.min(dx, W - dx);
    worst = Math.max(worst, dx, Math.abs(back.sy - py));
  }
  ok('pixelToRay is the inverse of pano360.rayToEquirect to sub-pixel precision', worst < 1e-3, `worst ${worst.toExponential(2)} px`);
  const c = S.pixelToRay(W / 2 - 0.5, H / 2 - 0.5, W, H);
  ok('the centre pixel looks straight ahead (+z)', close(c[0], 0, 1e-9) && close(c[1], 0, 1e-9) && close(c[2], 1, 1e-9));
  const top = S.pixelToRay(W / 2, 0, W, H);
  ok('the top row looks UP, which is -y in this convention', top[1] < -0.99, `y ${top[1].toFixed(3)}`);
  const rgt = S.pixelToRay(W * 0.75 - 0.5, H / 2 - 0.5, W, H);
  ok('three-quarters across looks +x', close(rgt[0], 1, 1e-9), `x ${rgt[0].toFixed(3)}`);
}

/* ---- 2. every pixel hits the room; the camera is inside it ------------ */
{
  for (const { pos } of S.DEMO_POSITIONS) {
    const inside = pos.every((v, i) => v > S.ROOM.min[i] && v < S.ROOM.max[i]);
    const clear = S.BOXES.every((b) => !pos.every((v, i) => v > b.min[i] - 0.15 && v < b.max[i] + 0.15));
    ok(`position (${pos.join(', ')}) is inside the room and clear of every box`, inside && clear);
  }
  const W = 128, H = 64;
  const img = S.renderEquirect(S.DEMO_POSITIONS[0].pos, S.DEMO_POSITIONS[0].yaw, W, H);
  let black = 0;
  for (let i = 0; i < W * H; i++) if (img[4 * i] + img[4 * i + 1] + img[4 * i + 2] === 0) black++;
  ok('no pixel misses the room (nothing renders black)', black === 0, `${black} black`);
  ok('the image is 2:1 with an opaque alpha channel', img.length === W * H * 4 && img[3] === 255 && img[W * H * 4 - 1] === 255);
}

/* ---- 3. the scene has parallax and features --------------------------- */
{
  const W = 256, H = 128;
  const a = S.renderEquirect(S.DEMO_POSITIONS[0].pos, S.DEMO_POSITIONS[0].yaw, W, H);
  const b = S.renderEquirect(S.DEMO_POSITIONS[3].pos, S.DEMO_POSITIONS[3].yaw, W, H);
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) diff += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  diff /= (a.length / 4) * 3;
  ok('two panoramas from different positions differ substantially (parallax + rotation)', diff > 20, `mean |diff| ${diff.toFixed(1)}/255`);

  // local contrast: the fraction of pixels whose right neighbour differs by
  // more than a few levels. Smooth walls would score near zero.
  let edges = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) {
    const i = (y * W + x) * 4;
    if (Math.abs(a[i] - a[i + 4]) + Math.abs(a[i + 1] - a[i + 5]) + Math.abs(a[i + 2] - a[i + 6]) > 12) edges++;
  }
  const frac = edges / (W * H);
  ok('the textures carry local contrast for the feature detector', frac > 0.15, `${(frac * 100).toFixed(0)}% of pixels sit on an edge`);

  /* The contrast test above passed on the ORIGINAL scene, which SfM could not
   * solve at all (2 of 36 cameras). Contrast is not distinctiveness: 3 mm
   * hashed speckle is sub-pixel at room distances and aliases differently in
   * every view, and what the matcher was left with — brick courses and a plain
   * checkerboard — is the most repetitive texture there is.
   *
   * So: detail must exist at a scale a detector can FIND. Downsample 4x and
   * most of the contrast must survive; pure per-pixel noise would vanish. */
  const q = W / 4, qh = H / 4;
  const half = new Uint8ClampedArray(q * qh * 4);
  for (let y = 0; y < qh; y++) for (let x = 0; x < q; x++) {
    let r0 = 0, g0 = 0, b0 = 0;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const i2 = ((y * 4 + dy) * W + x * 4 + dx) * 4;
      r0 += a[i2]; g0 += a[i2 + 1]; b0 += a[i2 + 2];
    }
    const o = (y * q + x) * 4;
    half[o] = r0 / 16; half[o + 1] = g0 / 16; half[o + 2] = b0 / 16; half[o + 3] = 255;
  }
  let e2 = 0;
  for (let y = 0; y < qh; y++) for (let x = 0; x < q - 1; x++) {
    const i2 = (y * q + x) * 4;
    if (Math.abs(half[i2] - half[i2 + 4]) + Math.abs(half[i2 + 1] - half[i2 + 5]) + Math.abs(half[i2 + 2] - half[i2 + 6]) > 12) e2++;
  }
  const frac4 = e2 / (q * qh);
  ok('the detail survives a 4x downsample — resolvable blobs, not sub-pixel noise',
     frac4 > 0.12, `${(frac4 * 100).toFixed(0)}% at quarter scale vs ${(frac * 100).toFixed(0)}% at full`);

  /* And the repeats must be broken: two floor tiles of the same checker parity
   * must differ, or every tile corner has an identical descriptor and the
   * ratio test throws them all away. */
  const tone = (x, z) => { const im = S.renderEquirect([x, -1.0, z], 0, 32, 16); return im[(14 * 32 + 16) * 4]; };
  const tiles = new Set([tone(-1.0, 0.2), tone(0.0, 0.2), tone(1.0, 0.2), tone(-1.0, 1.2)]);
  ok('same-parity floor tiles differ, so tile corners are distinguishable',
     tiles.size >= 3, `${tiles.size} distinct tones from 4 same-parity tiles`);


  // the floor is a checkerboard: looking straight down from position 1
  // (y is down) should give two distinct tones along a line
  const down = S.renderEquirect([0, 0, 0], 0, W, H);
  const row = H - 2, tones = new Set();
  for (let x = 0; x < W; x += 4) tones.add(Math.round(down[(row * W + x) * 4] / 32));
  ok('the floor reads as a checkerboard, not one tone', tones.size >= 2, `${tones.size} tone bands`);
}

/* ---- 4. the wiring -------------------------------------------------------- */
{
  const fs = require('fs');
  const html = fs.readFileSync('../pano.html', 'utf8');
  const js = fs.readFileSync('../js/pano.js', 'utf8');
  ok('pano.html loads the renderer and has the button', /js\/pano_synth\.js/.test(html) && /id="synthBtn"/.test(html));
  ok('the button renders every demo position and feeds the normal ingest path',
     /synthPanos\(\)/.test(js) && /DEMO_POSITIONS/.test(js) && /ingest\(files\)/.test(js));
  ok('the demo renders at a width the slicer turns into 512 px faces', /const W = 2048, H = 1024;/.test(js) && /renderEquirect\(pos, yaw, W, H\)/.test(js));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
