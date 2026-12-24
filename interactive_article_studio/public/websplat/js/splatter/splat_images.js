/**
 * Image ingest for FreeSplatter.
 *
 * The network takes exactly image_size x image_size views in [0, 1], laid out
 * view-major NCHW: view, then channel, then row, then column. Photographs are
 * none of those things, so this centre-crops to a square, resizes, and
 * transposes from the browser's interleaved RGBA.
 *
 * Validation mirrors free-splatter.cpp's `ingest_images`, which treats caller
 * pixels as the untrusted surface: a non-finite value here becomes a NaN that
 * propagates through twenty-four transformer blocks and emerges as an empty
 * reconstruction with no indication of why.
 */

/**
 * Hard ceiling on view count.
 *
 * This is a guard rail, not a hardware limit, and it is worth being precise
 * about which. Attention here is FlashAttention-style — streaming softmax with
 * a running maximum, tiled 128 keys at a time — so no S x S score matrix is
 * ever materialised and memory grows LINEARLY: at 518px/patch 14 that is
 * 1369 tokens per view, so 43 MiB of activations at 16 views and 86 MiB at 32.
 * Memory is not what stops you.
 *
 * Two things actually do:
 *
 *   - COMPUTE. Attention compares every token with every other, so cost grows
 *     with the SQUARE of the view count: 1.5 TFLOP at 4 views, 23.6 at 16,
 *     94.3 at 32. On integrated graphics the last of those is tens of minutes.
 *   - THE MODEL. FreeSplatter is trained for sparse input. Past roughly eight
 *     views you are outside the distribution it learned, and more photographs
 *     may make the reconstruction worse rather than better. Nothing in the
 *     GGUF records the trained view count, so this cannot be checked — only
 *     warned about.
 *
 * 32 is chosen as the point where a run stops being interactive on modest
 * hardware. The page shows the projected cost before you commit.
 */
export const MAX_VIEWS = 32;

/** Past this, you are likely outside what the network was trained on. */
export const TYPICAL_MAX_VIEWS = 8;

/**
 * Centre-crop an ImageBitmap to a square and resize it, returning planar RGB.
 *
 * Cropping rather than squashing keeps the geometry the network sees
 * consistent with a real camera; a stretched image implies a lens that does not
 * exist and the reconstruction inherits the distortion.
 *
 * @returns {Float32Array} [C, size, size] in [0, 1]
 */
export function bitmapToPlanar(bitmap, size, channels = 3, opts = {}) {
  const fit = opts.fit === 'contain' ? 'contain' : 'crop';
  const mk = (w, h) => (typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h }));

  /* Source rectangle. `crop` takes the largest centred square, which keeps the
   * geometry consistent with a real camera but throws away the sides of a 4:3
   * or 3:2 photo — if the subject fills a wide frame, the parts that fall
   * outside the square are simply not reconstructed. `contain` fits the whole
   * frame and pads, trading resolution on the subject for keeping all of it. */
  let sx, sy, sw, sh, dx, dy, dw, dh;
  if (fit === 'crop') {
    sw = sh = Math.min(bitmap.width, bitmap.height);
    sx = (bitmap.width - sw) / 2;
    sy = (bitmap.height - sh) / 2;
    dx = dy = 0; dw = dh = size;
  } else {
    sx = sy = 0; sw = bitmap.width; sh = bitmap.height;
    const k = Math.min(size / sw, size / sh);
    dw = Math.round(sw * k); dh = Math.round(sh * k);
    dx = Math.round((size - dw) / 2); dy = Math.round((size - dh) / 2);
  }

  /* Downsample in halving steps.
   *
   * A single drawImage from a 3000px crop to 518px is a bilinear sample: it
   * reads 2x2 source pixels per output pixel, which is about 12% of the crop.
   * The other 88% of the photograph never reaches the network, and what does
   * arrive is aliased — high-frequency detail folded into false low-frequency
   * patterns, which is worse than not having it.
   *
   * Halving repeatedly averages every pixel on the way down, at a cost of a
   * few milliseconds. This is the single largest quality lever on this page,
   * because the network's input size is fixed by the model and cannot be
   * raised: the only question is how faithfully the photo reaches it. */
  let src = bitmap, curW = sw, curH = sh, curX = sx, curY = sy;
  while (curW > dw * 2 && curH > dh * 2) {
    const hw = Math.max(dw, Math.floor(curW / 2));
    const hh = Math.max(dh, Math.floor(curH / 2));
    const step = mk(hw, hh);
    const sctx = step.getContext('2d');
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(src, curX, curY, curW, curH, 0, 0, hw, hh);
    src = step; curX = 0; curY = 0; curW = hw; curH = hh;
  }

  const canvas = mk(size, size);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fit === 'contain') {
    /* Pad with the photo's own mean colour rather than black. The network was
     * trained on photographs; a hard black border is an edge it has never seen
     * and will try to explain with geometry. */
    const probe = mk(8, 8);
    const pc = probe.getContext('2d', { willReadFrequently: true });
    pc.drawImage(src, curX, curY, curW, curH, 0, 0, 8, 8);
    const px = pc.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < 64; i++) { r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; }
    ctx.fillStyle = `rgb(${Math.round(r / 64)},${Math.round(g / 64)},${Math.round(b / 64)})`;
    ctx.fillRect(0, 0, size, size);
  }
  ctx.drawImage(src, curX, curY, curW, curH, dx, dy, dw, dh);
  const rgba = ctx.getImageData(0, 0, size, size).data;

  // Interleaved RGBA to planar RGB. The alpha channel is dropped: the model
  // has three input channels and a transparent background would otherwise
  // become an arbitrary colour.
  const out = new Float32Array(channels * size * size);
  const plane = size * size;
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < channels; c++) {
      out[c * plane + i] = rgba[i * 4 + c] / 255;
    }
  }
  return out;
}

/**
 * Assemble several images into one view-major batch, validating as the C++ does.
 *
 * @param {Float32Array[]} views  each [C, size, size]
 * @param {object} cfg
 * @returns {Float32Array} [N, C, size, size]
 */
export function packViews(views, cfg) {
  const { imageSize: size, inChannels: C } = cfg;
  const n = views.length;
  if (n === 0) throw new Error('at least one view is required');
  if (n > MAX_VIEWS) {
    throw new Error(
      `${n} views requested; the limit is ${MAX_VIEWS}. Attention spans every ` +
      `token of every view, so cost grows with the square of this number — ` +
      `and FreeSplatter is trained for sparse input, so past about ` +
      `${TYPICAL_MAX_VIEWS} views more photographs often make the ` +
      `reconstruction worse, not better.`);
  }

  const perView = C * size * size;
  const out = new Float32Array(n * perView);
  for (let v = 0; v < n; v++) {
    const src = views[v];
    if (src.length !== perView) {
      throw new Error(
        `view ${v} has ${src.length} values but ${perView} were expected ` +
        `(${C} channels of ${size}x${size})`);
    }
    for (let i = 0; i < perView; i++) {
      const px = src[i];
      if (!Number.isFinite(px)) {
        throw new Error(`view ${v} contains a non-finite value at index ${i}`);
      }
      out[v * perView + i] = px;
    }
  }
  return out;
}

/**
 * Load image files into a packed batch.
 *
 * The first view is the reference: the reconstruction comes back in its camera
 * frame, so the order matters even though the network is otherwise symmetric.
 */
export async function loadViews(files, cfg, onProgress = () => {}, opts = {}) {
  const views = [];
  for (let i = 0; i < files.length; i++) {
    onProgress('decoding', i, files.length);
    const bitmap = await createImageBitmap(files[i]);
    try {
      views.push(bitmapToPlanar(bitmap, cfg.imageSize, cfg.inChannels, opts));
    } finally {
      bitmap.close();
    }
  }
  onProgress('decoding', files.length, files.length);
  return packViews(views, cfg);
}
