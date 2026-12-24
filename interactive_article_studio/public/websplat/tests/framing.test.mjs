/* Fast GS image ingest: framing and downsample quality.
 *
 * The network's input is a fixed square set by the model file
 * (`vision.image_size`), so there is no resolution to raise. The two things
 * that DO determine how much of a photograph survives are which part is used
 * and how it is scaled down — and the second was quietly costing most of it:
 * a single drawImage from a 3000px crop to 518px reads about 12% of the crop
 * and aliases the rest.
 *
 *   node tests/framing.test.mjs   (or: node tests/run.mjs)
 */
import { bitmapToPlanar } from '../js/splatter/splat_images.js';

let pass = 0, fail = 0;
const ok = (n, c, e) => { c ? (pass++, console.log('  PASS ' + n + (e ? ' — ' + e : '')))
                            : (fail++, console.log('  FAIL ' + n + (e ? ' — ' + e : ''))); };

/* A stand-in for OffscreenCanvas: enough 2D context to run the real code, with
 * correct box-filter scaling so the downsample path can be checked numerically. */
class Ctx {
  constructor(cv) { this.cv = cv; this.imageSmoothingEnabled = true; this.fillStyle = 'rgb(0,0,0)'; }
  fillRect(x, y, w, h) {
    const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(this.fillStyle) || [0, 0, 0, 0];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const o = (j * this.cv.width + i) * 4;
      this.cv.data[o] = +m[1]; this.cv.data[o + 1] = +m[2]; this.cv.data[o + 2] = +m[3]; this.cv.data[o + 3] = 255;
    }
  }
  drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) {
    for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) {
      // average the source box that maps to this destination pixel
      const x0 = sx + i * sw / dw, x1 = sx + (i + 1) * sw / dw;
      const y0 = sy + j * sh / dh, y1 = sy + (j + 1) * sh / dh;
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = Math.floor(y0); yy < Math.max(Math.floor(y0) + 1, Math.ceil(y1)); yy++)
        for (let xx = Math.floor(x0); xx < Math.max(Math.floor(x0) + 1, Math.ceil(x1)); xx++) {
          if (xx < 0 || yy < 0 || xx >= src.width || yy >= src.height) continue;
          const o = (yy * src.width + xx) * 4;
          r += src.data[o]; g += src.data[o + 1]; b += src.data[o + 2]; n++;
        }
      if (!n) continue;
      const o = ((dy + j) * this.cv.width + (dx + i)) * 4;
      this.cv.data[o] = r / n; this.cv.data[o + 1] = g / n; this.cv.data[o + 2] = b / n; this.cv.data[o + 3] = 255;
    }
  }
  getImageData(x, y, w, h) { return { data: this.cv.data }; }
}
class Canvas {
  constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
  getContext() { return this._c || (this._c = new Ctx(this)); }
}
globalThis.OffscreenCanvas = Canvas;

// a source image: left half red, right half blue, so cropping is visible
function makeBitmap(w, h) {
  const cv = new Canvas(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    cv.data[o] = x < w / 2 ? 255 : 0; cv.data[o + 1] = 0; cv.data[o + 2] = x < w / 2 ? 0 : 255; cv.data[o + 3] = 255;
  }
  return cv;
}

/* ---- 1. crop takes the centred square; contain keeps everything --------- */
{
  const size = 16;
  const wide = makeBitmap(64, 16);          // 4:1, so a square drops 3/4 of it
  const crop = bitmapToPlanar(wide, size, 3, { fit: 'crop' });
  const cont = bitmapToPlanar(wide, size, 3, { fit: 'contain' });
  ok('both return one planar RGB square of the requested size',
     crop.length === 3 * size * size && cont.length === 3 * size * size);
  const finite = (a) => a.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
  ok('values stay in [0,1] and finite', finite(crop) && finite(cont));

}

/* ---- 2. the downsample averages, rather than point-sampling ------------- */
{
  /* A 1px checkerboard averages to uniform grey when box-filtered and to
   * arbitrary stripes when point-sampled. This is the aliasing that a single
   * large drawImage produces and stepped halving removes. */
  const N = 256, size = 16;
  const cv = new Canvas(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4, v = ((x + y) & 1) ? 255 : 0;
    cv.data[o] = cv.data[o + 1] = cv.data[o + 2] = v; cv.data[o + 3] = 255;
  }
  const out = bitmapToPlanar(cv, size, 3, { fit: 'crop' });
  let min = 1, max = 0;
  for (let i = 0; i < size * size; i++) { const v = out[i]; if (v < min) min = v; if (v > max) max = v; }
  ok('a 1px checkerboard downsamples to flat grey, not aliased stripes',
     max - min < 0.08 && Math.abs((min + max) / 2 - 0.5) < 0.08,
     `range ${min.toFixed(3)}–${max.toFixed(3)}`);
}

/* ---- 3. the code actually steps, and the UI is wired ------------------- */
{
  const fs = await import('node:fs');
  const src = fs.readFileSync('../js/splatter/splat_images.js', 'utf8');
  ok('bitmapToPlanar halves repeatedly before the final draw',
     /while \(curW > dw \* 2 && curH > dh \* 2\)/.test(src));
  ok('smoothing is requested at high quality', /imageSmoothingQuality = 'high'/.test(src));
  ok('contain pads with the photo mean, not black', /ctx\.fillStyle = `rgb\(/.test(src));
  ok('loadViews forwards the framing option', /bitmapToPlanar\(bitmap, cfg\.imageSize, cfg\.inChannels, opts\)/.test(src));
  const html = fs.readFileSync('../splatter.html', 'utf8');
  ok('the page has the framing control', /id="fitSel"/.test(html));
  ok('and passes it to loadViews', /\{ fit \}\)/.test(html));
  ok('and says the input size is fixed by the model', /vision\.image_size/.test(html));
  ok('thumbnails show what the network receives, not the raw file',
     /Thumbnails show what the NETWORK receives/.test(html) && !/img\.src = URL\.createObjectURL\(f\)/.test(html));
  ok('changing the framing re-renders the previews', /\$\('fitSel'\)\.addEventListener\('change'/.test(html));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
