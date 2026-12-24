/**
 * GGUF container parser.
 *
 * Reads the header, metadata key/value block and tensor directory of a GGUF
 * file. Does not read tensor payloads — those stay on disk / in the Response
 * body so you can stream them straight into GPU buffers.
 *
 * Format reference: ggml/docs/gguf.md (versions 2 and 3).
 *
 * Layout:
 *   magic         u32   "GGUF"
 *   version       u32
 *   tensor_count  u64
 *   kv_count      u64
 *   kv[kv_count]
 *   tensor_info[tensor_count]
 *   <pad to general.alignment>
 *   tensor data
 */

export const GGUF_MAGIC = 0x46554747; // "GGUF" little-endian

/** GGUF metadata value types. */
export const VT = {
  UINT8: 0, INT8: 1, UINT16: 2, INT16: 3, UINT32: 4, INT32: 5,
  FLOAT32: 6, BOOL: 7, STRING: 8, ARRAY: 9, UINT64: 10, INT64: 11,
  FLOAT64: 12,
};

/** ggml tensor types we recognise. */
export const GGML = {
  F32: 0, F16: 1, Q4_0: 2, Q4_1: 3, Q5_0: 6, Q5_1: 7, Q8_0: 8, Q8_1: 9,
  Q2_K: 10, Q3_K: 11, Q4_K: 12, Q5_K: 13, Q6_K: 14, Q8_K: 15,
  I8: 24, I16: 25, I32: 26, I64: 27, F64: 28, BF16: 30,
};

/**
 * blockSize  = elements encoded per block
 * typeSize   = bytes occupied by one block
 */
export const TYPE_INFO = {
  [GGML.F32]:  { name: 'F32',  blockSize: 1,   typeSize: 4   },
  [GGML.F16]:  { name: 'F16',  blockSize: 1,   typeSize: 2   },
  [GGML.BF16]: { name: 'BF16', blockSize: 1,   typeSize: 2   },
  [GGML.Q4_0]: { name: 'Q4_0', blockSize: 32,  typeSize: 18  },
  [GGML.Q4_1]: { name: 'Q4_1', blockSize: 32,  typeSize: 20  },
  [GGML.Q5_0]: { name: 'Q5_0', blockSize: 32,  typeSize: 22  },
  [GGML.Q5_1]: { name: 'Q5_1', blockSize: 32,  typeSize: 24  },
  [GGML.Q8_0]: { name: 'Q8_0', blockSize: 32,  typeSize: 34  },
  [GGML.Q8_1]: { name: 'Q8_1', blockSize: 32,  typeSize: 36  },
  [GGML.Q2_K]: { name: 'Q2_K', blockSize: 256, typeSize: 84  },
  [GGML.Q3_K]: { name: 'Q3_K', blockSize: 256, typeSize: 110 },
  [GGML.Q4_K]: { name: 'Q4_K', blockSize: 256, typeSize: 144 },
  [GGML.Q5_K]: { name: 'Q5_K', blockSize: 256, typeSize: 176 },
  [GGML.Q6_K]: { name: 'Q6_K', blockSize: 256, typeSize: 210 },
  [GGML.Q8_K]: { name: 'Q8_K', blockSize: 256, typeSize: 292 },
  [GGML.I8]:   { name: 'I8',   blockSize: 1,   typeSize: 1   },
  [GGML.I16]:  { name: 'I16',  blockSize: 1,   typeSize: 2   },
  [GGML.I32]:  { name: 'I32',  blockSize: 1,   typeSize: 4   },
  [GGML.I64]:  { name: 'I64',  blockSize: 1,   typeSize: 8   },
  [GGML.F64]:  { name: 'F64',  blockSize: 1,   typeSize: 8   },
};

/**
 * Types this engine can name but deliberately does not implement.
 *
 * The IQ family stores weights as indices into learned codebooks, which needs
 * a lookup per weight rather than the shifts and multiplies a K-quant needs.
 * That is decode COMPUTE, and on the hardware this engine targets it costs
 * more than the bits it saves: pulsar measured Q4_K_XL decoding at 51.8 tok/s
 * where the SMALLER Q3_K_XL managed 36, on the same model and machine. So the
 * omission is a choice, and a file using them should say so plainly rather
 * than failing with a number.
 */
const KNOWN_UNSUPPORTED = {
  16: 'IQ2_XXS', 17: 'IQ2_XS', 18: 'IQ3_XXS', 19: 'IQ1_S',
  20: 'IQ4_NL', 21: 'IQ3_S', 22: 'IQ2_S', 23: 'IQ4_XS', 29: 'IQ1_M',
  4: 'Q4_2 (removed from ggml)', 5: 'Q4_3 (removed from ggml)',
};

/** Byte length of a tensor with the given element count and ggml type. */
export function tensorByteLength(elements, type) {
  const info = TYPE_INFO[type];
  if (!info) {
    const named = KNOWN_UNSUPPORTED[type];
    if (named && named.startsWith('IQ')) {
      throw new Error(
        `this file uses ${named} (ggml type ${type}), a codebook quantisation ` +
        `this engine does not implement: decoding it needs a table lookup per ` +
        `weight, which on integrated GPUs costs more time than the smaller ` +
        `file saves. Use a K-quant build instead — Q4_K_M is the usual ` +
        `recommendation, and Q2_K, Q3_K, Q5_K, Q6_K and Q8_0 all work.`);
    }
    if (named) {
      throw new Error(`this file uses ${named}, which ggml itself no longer supports`);
    }
    throw new Error(
      `unknown ggml type ${type}. This engine supports F32, F16, Q4_0, Q4_1, ` +
      `Q8_0, Q2_K, Q3_K, Q4_K, Q5_K and Q6_K.`);
  }
  if (elements % info.blockSize !== 0) {
    throw new Error(
      `element count ${elements} is not a multiple of block size ` +
      `${info.blockSize} for ${info.name}`);
  }
  return (elements / info.blockSize) * info.typeSize;
}

/** Sequential little-endian reader over an ArrayBuffer. */
class Cursor {
  constructor(buffer, offset = 0) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
    this.pos = offset;
  }
  u8()  { return this.view.getUint8(this.pos++); }
  i8()  { return this.view.getInt8(this.pos++); }
  u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16() { const v = this.view.getInt16(this.pos, true);  this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i32() { const v = this.view.getInt32(this.pos, true);  this.pos += 4; return v; }
  f32() { const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v; }
  f64() { const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v; }
  bool() { return this.u8() !== 0; }

  /**
   * u64 as a JS number. Counts and offsets in real GGUF files stay far below
   * 2^53, so this is safe; we throw rather than silently lose precision.
   */
  u64() {
    const v = this.view.getBigUint64(this.pos, true);
    this.pos += 8;
    if (v > Number.MAX_SAFE_INTEGER) throw new Error(`u64 ${v} exceeds safe range`);
    return Number(v);
  }
  i64() {
    const v = this.view.getBigInt64(this.pos, true);
    this.pos += 8;
    if (v > Number.MAX_SAFE_INTEGER || v < Number.MIN_SAFE_INTEGER) {
      throw new Error(`i64 ${v} exceeds safe range`);
    }
    return Number(v);
  }

  string() {
    const len = this.u64();
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return new TextDecoder('utf-8').decode(slice);
  }

  value(type) {
    switch (type) {
      case VT.UINT8:   return this.u8();
      case VT.INT8:    return this.i8();
      case VT.UINT16:  return this.u16();
      case VT.INT16:   return this.i16();
      case VT.UINT32:  return this.u32();
      case VT.INT32:   return this.i32();
      case VT.FLOAT32: return this.f32();
      case VT.BOOL:    return this.bool();
      case VT.STRING:  return this.string();
      case VT.UINT64:  return this.u64();
      case VT.INT64:   return this.i64();
      case VT.FLOAT64: return this.f64();
      case VT.ARRAY: {
        const elemType = this.u32();
        const n = this.u64();
        // Strings dominate vocab arrays; keep the hot path tight.
        if (elemType === VT.STRING) {
          const out = new Array(n);
          for (let i = 0; i < n; i++) out[i] = this.string();
          return out;
        }
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = this.value(elemType);
        return out;
      }
      default:
        throw new Error(`unknown metadata value type ${type}`);
    }
  }
}

/**
 * Parse a GGUF header from an ArrayBuffer.
 *
 * The buffer only needs to contain the header region, not the tensor data —
 * see `readHeader` for the streaming path.
 *
 * @returns {{
 *   version: number,
 *   alignment: number,
 *   metadata: Map<string, any>,
 *   tensors: Map<string, {name, shape, type, typeName, elements,
 *                         byteLength, offset, fileOffset}>,
 *   dataStart: number,
 *   headerLength: number
 * }}
 */
export function parseGGUF(buffer) {
  const c = new Cursor(buffer);

  const magic = c.u32();
  if (magic !== GGUF_MAGIC) {
    throw new Error(
      `not a GGUF file (magic 0x${magic.toString(16)}). ` +
      `If this is a .pt or .safetensors file, convert it first — see README.`);
  }

  const version = c.u32();
  if (version !== 2 && version !== 3) {
    throw new Error(`unsupported GGUF version ${version} (need 2 or 3)`);
  }

  const tensorCount = c.u64();
  const kvCount = c.u64();

  const metadata = new Map();
  for (let i = 0; i < kvCount; i++) {
    const key = c.string();
    const type = c.u32();
    metadata.set(key, c.value(type));
  }

  const tensors = new Map();
  for (let i = 0; i < tensorCount; i++) {
    const name = c.string();
    const nDims = c.u32();
    // GGUF stores dims fastest-varying first.
    const shape = [];
    for (let d = 0; d < nDims; d++) shape.push(c.u64());
    const type = c.u32();
    const offset = c.u64();

    const elements = shape.reduce((a, b) => a * b, 1);
    const info = TYPE_INFO[type];
    tensors.set(name, {
      name,
      shape,
      type,
      typeName: info ? info.name : `UNKNOWN(${type})`,
      elements,
      byteLength: tensorByteLength(elements, type),
      offset,          // relative to dataStart
      fileOffset: 0,   // filled in below
    });
  }

  const alignment = metadata.get('general.alignment') ?? 32;
  const headerLength = c.pos;
  const dataStart = Math.ceil(headerLength / alignment) * alignment;

  for (const t of tensors.values()) t.fileOffset = dataStart + t.offset;

  return { version, alignment, metadata, tensors, dataStart, headerLength };
}

/**
 * Read just enough of a GGUF file to parse its header.
 *
 * Uses HTTP range requests so you don't download a multi-gigabyte file to read
 * its metadata. Doubles the probe size until the header fits.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {number} [opts.initialProbe=4194304] first range request size
 * @param {number} [opts.maxProbe=134217728]   give up past this
 */
export async function readHeader(url, opts = {}) {
  const initial = opts.initialProbe ?? 4 * 1024 * 1024;
  const max = opts.maxProbe ?? 128 * 1024 * 1024;

  let size = initial;
  let lastError = null;

  while (size <= max) {
    const res = await fetch(url, { headers: { Range: `bytes=0-${size - 1}` } });
    if (!res.ok && res.status !== 206) {
      throw new Error(`fetch failed: ${res.status} ${res.statusText}`);
    }
    const buf = await res.arrayBuffer();
    try {
      return parseGGUF(buf);
    } catch (err) {
      // A truncated header shows up as an out-of-range DataView read.
      if (err instanceof RangeError || /out of bounds/i.test(err.message)) {
        lastError = err;
        // If the server ignored Range and sent everything, retrying won't help.
        if (buf.byteLength < size) throw err;
        size *= 2;
        continue;
      }
      throw err;
    }
  }
  throw new Error(`GGUF header exceeds ${max} bytes; last error: ${lastError?.message}`);
}

/**
 * Group tensors by transformer block index.
 * Names follow the ggml convention: `blk.<i>.<part>`, plus non-block tensors
 * such as `token_embd.weight` and `output_norm.weight`.
 */
export function groupByBlock(tensors) {
  const blocks = new Map();
  const global = new Map();
  for (const [name, t] of tensors) {
    const m = /^blk\.(\d+)\.(.+)$/.exec(name);
    if (m) {
      const idx = Number(m[1]);
      if (!blocks.has(idx)) blocks.set(idx, new Map());
      blocks.get(idx).set(m[2], t);
    } else {
      global.set(name, t);
    }
  }
  return { blocks, global };
}

/** Human-readable summary, handy when a model won't load. */
export function describe(header) {
  const md = header.metadata;
  const arch = md.get('general.architecture') ?? 'unknown';
  const lines = [];
  lines.push(`GGUF v${header.version}  arch=${arch}`);
  lines.push(`name: ${md.get('general.name') ?? '(unnamed)'}`);
  lines.push(`tensors: ${header.tensors.size}   metadata keys: ${md.size}`);

  const typeCounts = new Map();
  let totalBytes = 0;
  for (const t of header.tensors.values()) {
    typeCounts.set(t.typeName, (typeCounts.get(t.typeName) ?? 0) + 1);
    totalBytes += t.byteLength;
  }
  const types = [...typeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([n, c]) => `${n}×${c}`)
    .join(', ');
  lines.push(`quant mix: ${types}`);
  lines.push(`tensor bytes: ${(totalBytes / 1e9).toFixed(3)} GB`);

  for (const key of [
    `${arch}.block_count`,
    `${arch}.embedding_length`,
    `${arch}.attention.head_count`,
    `${arch}.attention.head_count_kv`,
    `${arch}.attention.key_length`,
    `${arch}.attention.value_length`,
    `${arch}.feed_forward_length`,
    `${arch}.context_length`,
    `${arch}.rope.freq_base`,
    `${arch}.attention.sliding_window`,
  ]) {
    if (md.has(key)) lines.push(`  ${key} = ${md.get(key)}`);
  }
  return lines.join('\n');
}
