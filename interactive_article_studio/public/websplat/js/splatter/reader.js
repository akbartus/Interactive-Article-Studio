/**
 * Byte-range reader over a model file.
 *
 * Calling `file.arrayBuffer()` on a multi-gigabyte GGUF asks the browser for one
 * contiguous allocation and fails with NotReadableError well before the
 * filesystem is the problem. Tensors are uploaded one at a time instead, so
 * peak memory is a single tensor rather than the whole model.
 *
 * Accepts a File or Blob (streams), or an ArrayBuffer/Uint8Array (already in
 * memory, so ranges are just views).
 */
export function makeReader(source) {
  if (source instanceof Uint8Array) {
    return {
      size: source.byteLength,
      streaming: false,
      async read(start, end) { return source.subarray(start, end); },
      release() {},
    };
  }
  if (source instanceof ArrayBuffer) {
    const view = new Uint8Array(source);
    return {
      size: view.byteLength,
      streaming: false,
      async read(start, end) { return view.subarray(start, end); },
      release() {},
    };
  }
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    return {
      size: source.size,
      streaming: true,
      async read(start, end) {
        const slice = source.slice(start, Math.min(end, source.size));
        try {
          return new Uint8Array(await slice.arrayBuffer());
        } catch (err) {
          const mb = ((end - start) / 1e6).toFixed(0);
          throw new Error(
            `could not read ${mb} MB at offset ${start}: ${err.message}. ` +
            `If the file was moved or modified after you selected it, ` +
            `pick it again.`);
        }
      },
      release() {},
    };
  }
  throw new Error('unsupported model source: expected a File, Blob, ArrayBuffer or Uint8Array');
}

/**
 * Read the GGUF header, growing the probe until it parses.
 *
 * A header is normally a few megabytes — dominated by the vocabulary — but a
 * large-vocabulary model can exceed a small probe, so this doubles until the
 * parse succeeds rather than guessing.
 */
export async function readHeaderFrom(reader, parseGGUF, initial = 8 * 1024 * 1024) {
  let size = Math.min(initial, reader.size);
  for (;;) {
    const bytes = await reader.read(0, size);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    try {
      return parseGGUF(ab);
    } catch (err) {
      const truncated = err instanceof RangeError || /out of bounds|offset is outside/i.test(err.message);
      if (!truncated || size >= reader.size) throw err;
      size = Math.min(size * 2, reader.size);
    }
  }
}
