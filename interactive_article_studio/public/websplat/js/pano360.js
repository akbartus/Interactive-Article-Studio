/* =====================================================================
 *  WebSplat — 360 stage: equirectangular panorama -> cubemap camera rig
 *
 *  Ported from Splat.js (`src/io/pano.js`), MIT (c) Stratum1 GmbH.
 *  https://github.com/  ·  see docs/LICENSES.md
 *
 *  WHY SLICE AT ALL
 *
 *  A 360 panorama is not a camera any of the rest of WebSplat can use. SfM,
 *  the trainer and the splat rasteriser all assume a PINHOLE projection: a
 *  point at (x, y, z) lands at (f·x/z + cx, f·y/z + cy). An equirectangular
 *  image is a spherical projection — longitude across, latitude down — and
 *  feeding one to a pinhole solver produces nonsense, because straight lines
 *  in the world are curves in the image.
 *
 *  But a pano IS six pinhole cameras: resample the sphere into six square
 *  faces around a shared centre and every one of them is an ordinary
 *  photograph the existing pipeline already handles. One pano in, six normal
 *  views out.
 *
 *  WHAT THIS BUYS YOU OVER GUESSING
 *
 *  A sliced face's focal length is not a property of some unknown camera that
 *  has to be estimated — it is a property of the slice, exact by construction:
 *
 *      f = (size / 2) / tan(fov / 2)
 *
 *  So the 360 stage hands the Poses stage an exactly known field of view
 *  instead of the usual estimate. Focal error is the single largest source of
 *  drift in a monocular reconstruction, and here there is none.
 *
 *  Faces are cut at 100 degrees rather than the geometric 90, so adjacent
 *  faces OVERLAP by about 10 degrees on each edge. Without that overlap a
 *  feature sitting exactly on a cube seam appears in only one face and cannot
 *  be matched, and the six faces of one pano fail to tie to each other.
 *
 *  WHAT IS NOT PORTED
 *
 *  Splat.js additionally tells its solver that the six faces form a RIG — one
 *  shared 6-DOF pose with fixed relative rotations, rather than six free
 *  cameras. That is strictly better (6 unknowns per pano instead of 36, and
 *  the relative geometry is exact) but it needs solver support that
 *  WebSplat' SfM does not have. Here the faces are solved as independent
 *  cameras that happen to share an optical centre. It works — the overlap
 *  ties them together — but a rig-aware solver would be more accurate and
 *  more robust on low-texture panos. `FACE_ROTS` below is exported precisely
 *  so that constraint can be added later without re-deriving anything.
 * ===================================================================== */
'use strict';

/* Rig -> face rotations for the six cube faces, in the camera convention
 * (x right, y DOWN, z forward): +z, +x, -z, -x, +y (down), -y (up).
 * Row-major 3x3. These are the exact relative rotations between the six
 * cameras of one pano — the constraint a rig-aware solver would consume. */
const FACE_ROTS = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0, 0, -1, 0, 1, 0, 1, 0, 0],
  [-1, 0, 0, 0, 1, 0, 0, 0, -1],
  [0, 0, 1, 0, 1, 0, -1, 0, 0],
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [1, 0, 0, 0, 0, 1, 0, -1, 0],
];
/* Names verified against the rotations rather than copied: a face's viewing
 * direction is the third COLUMN of its rig->face matrix, and indices 4 and 5
 * come out +y then -y — down then up, in a y-down convention. (Splat.js's own
 * comment lists them the other way round; harmless there, since it never names
 * a face, but the labels appear in filenames here and a photo called "up"
 * showing the floor is the kind of thing that wastes an afternoon.) */
const FACE_NAMES = ['front', 'right', 'back', 'left', 'down', 'up'];

/* An equirectangular pano is 2:1 — within tolerance, because stitchers write
 * 1.99 or 2.01 often enough that an exact test rejects real files. */
function isEquirect(w, h) {
  return h > 0 && Math.abs(w / h - 2) < 0.05;
}

/* Image dimensions from the file HEADER, with no decode. Decoding every
 * candidate just to measure it costs seconds per pano and hundreds of MB; a
 * set of ordinary photos then pays nothing to be told it contains no panos.
 * JPEG (SOF scan) and PNG (IHDR) cover what 360 cameras write. Anything else
 * returns null and is simply not treated as a pano. */
async function probeImageSize(src) {
  if (src && typeof src.width === 'number' && typeof src.height === 'number')
    return { w: src.width, h: src.height };
  if (!(src instanceof Blob)) return null;
  const head = new Uint8Array(await src.slice(0, 262144).arrayBuffer());
  // PNG: 8-byte signature, then IHDR width/height at offsets 16 and 20
  if (head.length > 24 && head[0] === 0x89 && head[1] === 0x50) {
    const dv = new DataView(head.buffer);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  // JPEG: walk the segment chain to the first SOFn
  if (head.length > 4 && head[0] === 0xff && head[1] === 0xd8) {
    let p = 2;
    while (p + 9 < head.length) {
      if (head[p] !== 0xff) { p++; continue; }
      const m = head[p + 1];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd9)) { p += 2; continue; }
      const len = (head[p + 2] << 8) | head[p + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return { w: (head[p + 7] << 8) | head[p + 8], h: (head[p + 5] << 8) | head[p + 6] };
      p += 2 + len;
    }
  }
  return null;
}

/* Face size for a given pano width. A 90-degree face covers a quarter of the
 * pano's width; going beyond that invents pixels that were never captured.
 * Clamped so feature extraction and memory stay sane on 11K panos. */
function faceSizeFor(panoW) {
  return Math.max(512, Math.min(1280, Math.round(panoW / 4 / 64) * 64));
}

/* Focal length of a sliced face, in pixels. Exact by construction. */
function faceFocal(size, fovDeg) {
  return (size / 2) / Math.tan((fovDeg / 2) * Math.PI / 180);
}

/* ---------------------------------------------------------------------
 *  The mapping, isolated so it can be tested without a canvas.
 *
 *  Given a pixel (px, py) on face k, where does it come from on the pano?
 *  Returns { sx, sy } in pano pixel coordinates (sx wraps, sy clamps), or
 *  the longitude/latitude if you want the direction itself.
 * ------------------------------------------------------------------- */
function faceRay(k, px, py, size, f) {
  const c = size / 2;
  const vx = (px + 0.5 - c) / f;
  const vy = (py + 0.5 - c) / f;
  const Rf = FACE_ROTS[k];
  // Rf is rig->face, so a face-space ray goes back to rig space through Rf^T
  return {
    x: Rf[0] * vx + Rf[3] * vy + Rf[6],
    y: Rf[1] * vx + Rf[4] * vy + Rf[7],
    z: Rf[2] * vx + Rf[5] * vy + Rf[8],
  };
}
function rayToEquirect(d, W, H) {
  const inv = 1 / Math.hypot(d.x, d.y, d.z);
  const lon = Math.atan2(d.x, d.z);
  const lat = Math.asin(-d.y * inv);
  return {
    sx: (lon / (2 * Math.PI) + 0.5) * W - 0.5,
    sy: (0.5 - lat / Math.PI) * H - 0.5,
    lon, lat,
  };
}

/**
 * Slice one equirectangular image into six overlapping pinhole faces.
 *
 * Sampling is bilinear, wrapping in longitude (the pano's left and right
 * edges are the same meridian — clamping there would smear a seam down every
 * face that crosses it) and clamped in latitude (the poles are real edges).
 *
 * @param {ImageBitmap|HTMLCanvasElement|OffscreenCanvas} source
 * @param {number} size    square face size in pixels
 * @param {number} fovDeg  face field of view; >90 gives adjacent overlap
 * @returns {{ faces: HTMLCanvasElement[], f: number, size: number, fovDeg: number }}
 */
function sliceEquirect(source, size, fovDeg = 100) {
  const W = source.width, H = source.height;
  const mkCanvas = (w, h) => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv;
  };
  const rd = mkCanvas(W, H).getContext('2d', { willReadFrequently: true });
  rd.drawImage(source, 0, 0);
  const src = rd.getImageData(0, 0, W, H).data;

  const f = faceFocal(size, fovDeg);
  const faces = [];
  for (let k = 0; k < 6; k++) {
    const cv = mkCanvas(size, size);
    const ctx = cv.getContext('2d');
    const out = ctx.createImageData(size, size);
    const od = out.data;
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const { sx, sy } = rayToEquirect(faceRay(k, px, py, size, f), W, H);
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const ax = sx - x0, ay = sy - y0;
        const xw0 = ((x0 % W) + W) % W, xw1 = (xw0 + 1) % W;
        const yc0 = Math.min(H - 1, Math.max(0, y0)), yc1 = Math.min(H - 1, Math.max(0, y0 + 1));
        const i00 = (yc0 * W + xw0) * 4, i10 = (yc0 * W + xw1) * 4;
        const i01 = (yc1 * W + xw0) * 4, i11 = (yc1 * W + xw1) * 4;
        const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
        const oi = (py * size + px) * 4;
        od[oi]     = src[i00]     * w00 + src[i10]     * w10 + src[i01]     * w01 + src[i11]     * w11;
        od[oi + 1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
        od[oi + 2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
        od[oi + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    faces.push(cv);
  }
  return { faces, f, size, fovDeg };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FACE_ROTS, FACE_NAMES, isEquirect, probeImageSize, faceSizeFor, faceFocal, faceRay, rayToEquirect, sliceEquirect };
}
if (typeof window !== 'undefined') {
  window.Pano360 = { FACE_ROTS, FACE_NAMES, isEquirect, probeImageSize, faceSizeFor, faceFocal, faceRay, rayToEquirect, sliceEquirect };
}
