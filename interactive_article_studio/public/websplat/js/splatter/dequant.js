/**
 * CPU dequantisation for GGUF block formats.
 *
 * Two jobs:
 *   1. Convert weight types the GPU path doesn't handle natively into F16,
 *      at load time.
 *   2. Act as the reference implementation when you diff a WGSL kernel against
 *      known-good output. Correctness here matters more than speed.
 *
 * Ported from ggml-quants.c. Block layouts:
 *   Q4_0  32 elems / 18 B  : f16 d,          16 B nibbles (offset 8)
 *   Q8_0  32 elems / 34 B  : f16 d,          32 B int8
 *   Q4_K 256 elems / 144 B : f16 d, f16 dmin, 12 B 6-bit scales+mins, 128 B nibbles
 *   Q6_K 256 elems / 210 B : 128 B low nibbles, 64 B high bits, 16 B int8 scales, f16 d
 */

import { GGML, TYPE_INFO } from './gguf.js';

/** IEEE half -> float. */
export function f16ToF32(h) {
  const sign = (h & 0x8000) ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const frac = h & 0x03ff;
  if (exp === 0) return sign * frac * 2 ** -24;              // subnormal / zero
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * (1024 + frac) * 2 ** (exp - 25);
}

/** float -> IEEE half, round-to-nearest-even. */
/**
 * Round to nearest, ties to even — the IEEE-754 default.
 *
 * `Math.round` rounds ties away from zero, so 2.5 becomes 3 where the hardware
 * gives 2. Every value converted here is later read by a shader whose own
 * conversions round to even, so using the wrong rule puts the CPU reference one
 * mantissa step away from the GPU on exactly the ties, and the disagreement is
 * invisible until something compares them.
 */
function roundTiesToEven(x) {
  const fl = Math.floor(x);
  const diff = x - fl;
  if (diff > 0.5) return fl + 1;
  if (diff < 0.5) return fl;
  return (fl % 2 === 0) ? fl : fl + 1;
}

export function f32ToF16(f) {
  if (Number.isNaN(f)) return 0x7e00;
  const sign = f < 0 || Object.is(f, -0) ? 0x8000 : 0;
  f = Math.abs(f);
  if (f === Infinity) return sign | 0x7c00;
  if (f === 0) return sign;
  if (f >= 65520) return sign | 0x7c00;                       // overflow -> inf
  if (f < 2 ** -24) return sign;                              // underflow -> zero

  if (f < 2 ** -14) {                                         // subnormal
    const frac = roundTiesToEven(f / 2 ** -24);
    return sign | (frac & 0x3ff);
  }
  let exp = Math.floor(Math.log2(f));
  let mant = f / 2 ** exp - 1;
  let frac = roundTiesToEven(mant * 1024);
  if (frac === 1024) { frac = 0; exp += 1; }                  // mantissa carried
  if (exp > 15) return sign | 0x7c00;
  return sign | ((exp + 15) << 10) | frac;
}

/** bfloat16 -> float: the top 16 bits of an f32. */
export function bf16ToF32(h) {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setUint32(0, h << 16, true);
  return new DataView(buf).getFloat32(0, true);
}

/**
 * llama.cpp's get_scale_min_k4: unpacks the j-th 6-bit scale and min from the
 * 12-byte K-quant scale block.
 */
function scaleMinK4(scales, base, j) {
  if (j < 4) {
    return [scales[base + j] & 63, scales[base + j + 4] & 63];
  }
  return [
    (scales[base + j + 4] & 0x0f) | ((scales[base + j - 4] >> 6) << 4),
    (scales[base + j + 4] >> 4) | ((scales[base + j] >> 6) << 4),
  ];
}

/**
 * Dequantise `elements` values starting at `byteOffset` in `bytes`.
 * @returns {Float32Array}
 */
export function dequantize(bytes, byteOffset, elements, type) {
  const info = TYPE_INFO[type];
  if (!info) throw new Error(`unknown ggml type ${type}`);
  const out = new Float32Array(elements);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  switch (type) {
    case GGML.F32: {
      for (let i = 0; i < elements; i++) out[i] = dv.getFloat32(byteOffset + i * 4, true);
      return out;
    }
    case GGML.F16: {
      for (let i = 0; i < elements; i++) out[i] = f16ToF32(dv.getUint16(byteOffset + i * 2, true));
      return out;
    }
    case GGML.BF16: {
      for (let i = 0; i < elements; i++) out[i] = bf16ToF32(dv.getUint16(byteOffset + i * 2, true));
      return out;
    }

    case GGML.Q4_0: {
      const nb = elements / 32;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 18;
        const d = f16ToF32(dv.getUint16(o, true));
        for (let j = 0; j < 16; j++) {
          const q = bytes[o + 2 + j];
          out[b * 32 + j]      = ((q & 0x0f) - 8) * d;
          out[b * 32 + j + 16] = ((q >> 4)   - 8) * d;
        }
      }
      return out;
    }

    case GGML.Q8_0: {
      const nb = elements / 32;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 34;
        const d = f16ToF32(dv.getUint16(o, true));
        for (let j = 0; j < 32; j++) {
          out[b * 32 + j] = dv.getInt8(o + 2 + j) * d;
        }
      }
      return out;
    }

    case GGML.Q4_1: {
      // 20 bytes: f16 d, f16 m, 16 bytes of nibbles. Unlike Q4_0 there is no
      // zero-point offset — the minimum is stored explicitly.
      const nb = elements / 32;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 20;
        const d = f16ToF32(dv.getUint16(o, true));
        const m = f16ToF32(dv.getUint16(o + 2, true));
        for (let j = 0; j < 16; j++) {
          const q = bytes[o + 4 + j];
          out[b * 32 + j]      = (q & 0x0f) * d + m;
          out[b * 32 + j + 16] = (q >> 4)   * d + m;
        }
      }
      return out;
    }

    case GGML.Q5_0: {
      // 22 bytes: f16 d, 4 bytes holding the fifth bit of each quant, then 16
      // bytes of nibbles. The high bits are indexed j and j+16 within a u32.
      const nb = elements / 32;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 22;
        const d = f16ToF32(dv.getUint16(o, true));
        const qh = dv.getUint32(o + 2, true);
        for (let j = 0; j < 16; j++) {
          const q = bytes[o + 6 + j];
          const h0 = ((qh >>> j) & 1) << 4;
          const h1 = ((qh >>> (j + 16)) & 1) << 4;
          out[b * 32 + j]      = (((q & 0x0f) | h0) - 16) * d;
          out[b * 32 + j + 16] = (((q >> 4)   | h1) - 16) * d;
        }
      }
      return out;
    }

    case GGML.Q5_1: {
      // 24 bytes: f16 d, f16 m, 4 bytes of fifth bits, 16 bytes of nibbles.
      const nb = elements / 32;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 24;
        const d = f16ToF32(dv.getUint16(o, true));
        const m = f16ToF32(dv.getUint16(o + 2, true));
        const qh = dv.getUint32(o + 4, true);
        for (let j = 0; j < 16; j++) {
          const q = bytes[o + 8 + j];
          const h0 = ((qh >>> j) & 1) << 4;
          const h1 = ((qh >>> (j + 16)) & 1) << 4;
          out[b * 32 + j]      = ((q & 0x0f) | h0) * d + m;
          out[b * 32 + j + 16] = ((q >> 4)   | h1) * d + m;
        }
      }
      return out;
    }

    case GGML.Q4_K: {
      const nb = elements / 256;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 144;
        const d = f16ToF32(dv.getUint16(o, true));
        const dmin = f16ToF32(dv.getUint16(o + 2, true));
        const sc = o + 4;          // 12 bytes of packed scales/mins
        const qs = o + 16;         // 128 bytes of nibbles
        let y = b * 256, is = 0, q = 0;
        for (let group = 0; group < 4; group++) {
          const [s1, m1] = scaleMinK4(bytes, sc, is);
          const [s2, m2] = scaleMinK4(bytes, sc, is + 1);
          const d1 = d * s1, min1 = dmin * m1;
          const d2 = d * s2, min2 = dmin * m2;
          for (let l = 0; l < 32; l++) {
            const v = bytes[qs + q + l];
            out[y + l]      = d1 * (v & 0x0f) - min1;
            out[y + 32 + l] = d2 * (v >> 4)   - min2;
          }
          y += 64; q += 32; is += 2;
        }
      }
      return out;
    }

    case GGML.Q5_K: {
      // 176 bytes / 256 values: f16 d, f16 dmin, 12 packed 6-bit scales+mins,
      // 32 bytes of fifth bits, 128 bytes of nibbles. The fifth-bit mask shifts
      // left by two for each 64-value group.
      const nb = elements / 256;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 176;
        const d = f16ToF32(dv.getUint16(o, true));
        const dmin = f16ToF32(dv.getUint16(o + 2, true));
        const sc = o + 4;
        const qh = o + 16;
        const ql = o + 48;
        let y = b * 256, is = 0, u1 = 1, u2 = 2, qo = 0;
        for (let group = 0; group < 4; group++) {
          const [s1, m1] = scaleMinK4(bytes, sc, is);
          const [s2, m2] = scaleMinK4(bytes, sc, is + 1);
          const d1 = d * s1, min1 = dmin * m1;
          const d2 = d * s2, min2 = dmin * m2;
          for (let l = 0; l < 32; l++) {
            const v = bytes[ql + qo + l];
            const h = bytes[qh + l];
            out[y + l]      = d1 * ((v & 0x0f) + ((h & u1) ? 16 : 0)) - min1;
            out[y + 32 + l] = d2 * ((v >> 4)   + ((h & u2) ? 16 : 0)) - min2;
          }
          y += 64; qo += 32; is += 2;
          u1 <<= 2; u2 <<= 2;
        }
      }
      return out;
    }

    /**
     * Q2_K — 84 bytes per 256 values: 16 packed scale/min bytes, 64 quant
     * bytes, then the two f16 super-scales.
     *
     *   value = d * (scale & 15) * q  -  dmin * (scale >> 4)
     *
     * The index arithmetic is the fiddly part and is shared with Q3_K. Values
     * come in two halves of 128; within a half, four 2-bit planes selected by
     * `shift`, and each plane covers two sub-blocks of 16 that use consecutive
     * scale bytes. Reading the loop in llama.cpp's dequantize_row_q2_K, the
     * element at (half, j, sub, l) reads quant byte `half*32 + sub*16 + l`
     * shifted right by `2*j`, with scale index `half*8 + j*2 + sub`.
     */
    case GGML.Q2_K: {
      const nb = elements / 256;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 84;
        const scales = o;             // 16 bytes
        const qs = o + 16;            // 64 bytes
        const d = f16ToF32(dv.getUint16(o + 80, true));
        const dmin = f16ToF32(dv.getUint16(o + 82, true));
        for (let half = 0; half < 2; half++) {
          for (let j = 0; j < 4; j++) {
            const shift = j * 2;
            for (let sub = 0; sub < 2; sub++) {
              const sc = bytes[scales + half * 8 + j * 2 + sub];
              const dl = d * (sc & 15);
              const ml = dmin * (sc >> 4);
              const qb = qs + half * 32 + sub * 16;
              const yb = b * 256 + half * 128 + j * 32 + sub * 16;
              for (let l = 0; l < 16; l++) {
                out[yb + l] = dl * ((bytes[qb + l] >> shift) & 3) - ml;
              }
            }
          }
        }
      }
      return out;
    }

    /**
     * Q3_K — 110 bytes per 256 values: 32 bytes of high-bit mask, 64 quant
     * bytes, 12 bytes of packed 6-bit scales, one f16 super-scale.
     *
     *   value = d * (scale - 32) * (q - (hmask_bit ? 0 : 4))
     *
     * The scales are the awkward part: sixteen 6-bit values packed into twelve
     * bytes, with the low four bits of each of the first eight in `aux[0..1]`
     * and the top two bits distributed through `aux[2]`. The unpack below is
     * llama.cpp's kmask shuffle written out element by element, which is
     * slower and much easier to check.
     *
     * The high-bit plane is inverted: a SET bit means "do not subtract 4". That
     * is not a typo in the reference and it is the first thing to suspect if a
     * Q3_K model comes out systematically shifted.
     */
    case GGML.Q3_K: {
      const nb = elements / 256;
      const sc = new Int32Array(16);
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 110;
        const hmask = o;              // 32 bytes
        const qs = o + 32;            // 64 bytes
        const sbase = o + 96;         // 12 bytes
        const d = f16ToF32(dv.getUint16(o + 108, true));

        // Six-bit scales: low nibble from bytes 0..7, high two bits from 8..11.
        for (let i = 0; i < 8; i++) {
          const lo = bytes[sbase + i] & 15;
          const hi = (bytes[sbase + 8 + (i % 4)] >> (2 * Math.floor(i / 4))) & 3;
          sc[i] = (lo | (hi << 4)) - 32;
        }
        for (let i = 0; i < 8; i++) {
          const lo = bytes[sbase + i] >> 4;
          const hi = (bytes[sbase + 8 + (i % 4)] >> (2 * (Math.floor(i / 4) + 2))) & 3;
          sc[8 + i] = (lo | (hi << 4)) - 32;
        }

        for (let half = 0; half < 2; half++) {
          for (let j = 0; j < 4; j++) {
            const shift = j * 2;
            const hbit = 1 << (half * 4 + j);
            for (let sub = 0; sub < 2; sub++) {
              const dl = d * sc[half * 8 + j * 2 + sub];
              const qb = qs + half * 32 + sub * 16;
              const hb = hmask + sub * 16;
              const yb = b * 256 + half * 128 + j * 32 + sub * 16;
              for (let l = 0; l < 16; l++) {
                const q = (bytes[qb + l] >> shift) & 3;
                const h = (bytes[hb + l] & hbit) ? 0 : 4;
                out[yb + l] = dl * (q - h);
              }
            }
          }
        }
      }
      return out;
    }

    case GGML.Q6_K: {
      const nb = elements / 256;
      for (let b = 0; b < nb; b++) {
        const o = byteOffset + b * 210;
        const ql = o;              // 128 bytes low nibbles
        const qh = o + 128;        // 64 bytes high 2-bit pairs
        const sc = o + 192;        // 16 int8 scales
        const d = f16ToF32(dv.getUint16(o + 208, true));
        for (let half = 0; half < 2; half++) {
          const qlB = ql + half * 64;
          const qhB = qh + half * 32;
          const scB = sc + half * 8;
          const yB = b * 256 + half * 128;
          for (let l = 0; l < 32; l++) {
            const is = l >> 4;
            const hi = bytes[qhB + l];
            const q1 = ((bytes[qlB + l]      & 0x0f) | (((hi >> 0) & 3) << 4)) - 32;
            const q2 = ((bytes[qlB + l + 32] & 0x0f) | (((hi >> 2) & 3) << 4)) - 32;
            const q3 = ((bytes[qlB + l]      >> 4)   | (((hi >> 4) & 3) << 4)) - 32;
            const q4 = ((bytes[qlB + l + 32] >> 4)   | (((hi >> 6) & 3) << 4)) - 32;
            out[yB + l]      = d * dv.getInt8(scB + is)     * q1;
            out[yB + l + 32] = d * dv.getInt8(scB + is + 2) * q2;
            out[yB + l + 64] = d * dv.getInt8(scB + is + 4) * q3;
            out[yB + l + 96] = d * dv.getInt8(scB + is + 6) * q4;
          }
        }
      }
      return out;
    }

    default:
      throw new Error(
        `dequantisation for ${info.name} is not implemented. ` +
        `Requantise the model to Q4_K, Q6_K, Q8_0, Q4_0, F16 or F32.`);
  }
}

/**
 * Elements and bytes per block, for the formats the CPU dequantiser handles.
 *
 * Widening a large tensor in one call needs a Float32Array the size of the
 * whole tensor — 5 GB for a 27B embedding table, which no JS engine will
 * allocate. Chunking needs block geometry so a chunk starts on a block
 * boundary. F16 and BF16 report a two-element block so chunks stay even and
 * pack cleanly into whole u32 words.
 *
 * @returns {{elements: number, bytes: number} | null} null if the type has no
 *   CPU dequantiser, in which case there is nothing to chunk.
 */
export function blockGeometry(type) {
  switch (type) {
    case GGML.F32:  return { elements: 1, bytes: 4 };
    case GGML.F16:
    case GGML.BF16: return { elements: 2, bytes: 4 };
    case GGML.Q4_0: return { elements: 32, bytes: 18 };
    case GGML.Q4_1: return { elements: 32, bytes: 20 };
    case GGML.Q5_0: return { elements: 32, bytes: 22 };
    case GGML.Q5_1: return { elements: 32, bytes: 24 };
    case GGML.Q8_0: return { elements: 32, bytes: 34 };
    case GGML.Q2_K: return { elements: 256, bytes: 84 };
    case GGML.Q3_K: return { elements: 256, bytes: 110 };
    case GGML.Q4_K: return { elements: 256, bytes: 144 };
    case GGML.Q5_K: return { elements: 256, bytes: 176 };
    case GGML.Q6_K: return { elements: 256, bytes: 210 };
    default: return null;
  }
}

/** Pack a Float32Array into f16 stored two-per-u32, ready for a storage buffer. */
export function toPackedF16(src) {
  const n = src.length;
  const out = new Uint32Array(Math.ceil(n / 2));
  for (let i = 0; i < n; i += 2) {
    const lo = f32ToF16(src[i]);
    const hi = i + 1 < n ? f32ToF16(src[i + 1]) : 0;
    out[i >> 1] = (hi << 16) | lo;
  }
  return out;
}

/**
 * Repack a quantised tensor into a split, coalescing-friendly GPU layout.
 *
 * The on-disk formats interleave a block's scale with its quants. A kernel that
 * gives each thread a whole block therefore has adjacent threads reading
 * addresses a block-stride apart — on a 36-byte block with 64 threads that is
 * 2304 bytes, so every lane touches its own cache line and the memory system
 * delivers a fraction of peak bandwidth. Decode is bandwidth bound, so this
 * dominates everything else.
 *
 * Splitting the tensor per row into a scale region followed by a quant region
 * lets consecutive threads read consecutive words:
 *
 *   row = [ scales ... ][ quants ................................. ]
 *
 * Block index is then a shift of the word index rather than a division, and one
 * cache line serves many lanes. The layouts below are chosen so the packed size
 * exactly equals the on-disk size — the split costs no memory.
 */

/**
 * Row layout note.
 *
 * Every split layout below is applied **per row**, not across the tensor as a
 * whole. A matvec kernel computes each row's base address independently, so a
 * whole-tensor split would place row 1's scales where the kernel expects row
 * 0's quants — row 0 would come out correct and every other row would read
 * unrelated bytes. `rowElements` is the length of one row, which for a GGUF
 * tensor is `shape[0]` because dimensions are stored fastest-varying first.
 */

/**
 * Q8_0 -> per row: [ceil(nb/2) scale words (2 f16 each)][nb*8 quant words].
 * 34 bytes per block on disk, 34 bytes packed.
 */
export function toQ8Split(bytes, byteOffset, elements, rowElements = elements) {
  const { rows, nb, scaleWords, rowWords } = splitPlan(elements, rowElements, 32, 8);
  const out = new Uint32Array(rows * rowWords);
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nb * 34;
    for (let b = 0; b < nb; b++) {
      const src = rowIn + b * 34;
      const scale = bytes[src] | (bytes[src + 1] << 8);
      // Two f16 scales share a word; even blocks take the low half.
      if ((b & 1) === 0) out[rowOut + (b >> 1)] |= scale;
      else out[rowOut + (b >> 1)] |= scale << 16;
      for (let w = 0; w < 8; w++) {
        const o = src + 2 + w * 4;
        out[rowOut + scaleWords + b * 8 + w] =
          (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
      }
    }
  }
  return out;
}

/** Q4_0 -> per row: [ceil(nb/2) scale words][nb*4 quant words]. 18 bytes either way. */
export function toQ40Split(bytes, byteOffset, elements, rowElements = elements) {
  const { rows, nb, scaleWords, rowWords } = splitPlan(elements, rowElements, 32, 4);
  const out = new Uint32Array(rows * rowWords);
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nb * 18;
    for (let b = 0; b < nb; b++) {
      const src = rowIn + b * 18;
      const scale = bytes[src] | (bytes[src + 1] << 8);
      if ((b & 1) === 0) out[rowOut + (b >> 1)] |= scale;
      else out[rowOut + (b >> 1)] |= scale << 16;
      for (let w = 0; w < 4; w++) {
        const o = src + 2 + w * 4;
        out[rowOut + scaleWords + b * 4 + w] =
          (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
      }
    }
  }
  return out;
}

/**
 * Q4_1 -> per row: [nb scale/min words (scale low, minimum high)][nb*4 quant
 * words]. 20 bytes either way.
 */
export function toQ41Split(bytes, byteOffset, elements, rowElements = elements) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % 32 !== 0) {
    throw new Error(`Q4_1 rows need a multiple of 32 elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nb = rowElements / 32;
  const rowWords = nb + nb * 4;
  const out = new Uint32Array(rows * rowWords);
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nb * 20;
    for (let b = 0; b < nb; b++) {
      const src = rowIn + b * 20;
      out[rowOut + b] = (bytes[src] | (bytes[src + 1] << 8) |
                         (bytes[src + 2] << 16) | (bytes[src + 3] << 24)) >>> 0;
      for (let w = 0; w < 4; w++) {
        const o = src + 4 + w * 4;
        out[rowOut + nb + b * 4 + w] =
          (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
      }
    }
  }
  return out;
}

/**
 * Q4_K -> per row: [nsb*4 metadata words][nsb*32 quant words].
 *
 * Metadata is the f16 scale/minimum pair followed by the twelve bytes packing
 * eight 6-bit scales and eight 6-bit minimums. 144 bytes either way.
 */
export function toQ4KSplit(bytes, byteOffset, elements, rowElements = elements) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % 256 !== 0) {
    throw new Error(`Q4_K rows need a multiple of 256 elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nsb = rowElements / 256;
  const rowWords = nsb * 36;
  const out = new Uint32Array(rows * rowWords);
  const word = (o) =>
    (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nsb * 144;
    for (let b = 0; b < nsb; b++) {
      const src = rowIn + b * 144;
      for (let w = 0; w < 4; w++) out[rowOut + b * 4 + w] = word(src + w * 4);
      for (let w = 0; w < 32; w++) out[rowOut + nsb * 4 + b * 32 + w] = word(src + 16 + w * 4);
    }
  }
  return out;
}


/**
 * Q2_K -> per row: [nsb*5 metadata words][nsb*16 quant words].
 *
 * A superblock is 84 bytes: 16 packed scale/min bytes, 64 quant bytes, and the
 * f16 d/dmin pair. Metadata packs to 5 words (16 scale bytes plus the two f16
 * as one word) and the quants to 16, so the split form is 84 bytes exactly —
 * no growth, unlike widening to f16 which would cost 512.
 *
 * The split matters because a GPU thread reading a superblock wants its scales
 * and its quants at predictable word offsets, not interleaved with the next
 * block's. Same discipline as toQ4KSplit.
 */
export function toQ2KSplit(bytes, byteOffset, elements, rowElements = elements) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % 256 !== 0) {
    throw new Error(`Q2_K rows need a multiple of 256 elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nsb = rowElements / 256;
  const rowWords = nsb * 21;                    // 5 metadata + 16 quants
  const out = new Uint32Array(rows * rowWords);
  const word = (o) =>
    (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nsb * 84;
    for (let b = 0; b < nsb; b++) {
      const src = rowIn + b * 84;
      // 4 words of scale bytes, then d|dmin as one word.
      for (let w = 0; w < 4; w++) out[rowOut + b * 5 + w] = word(src + w * 4);
      out[rowOut + b * 5 + 4] = word(src + 80);
      for (let w = 0; w < 16; w++) out[rowOut + nsb * 5 + b * 16 + w] = word(src + 16 + w * 4);
    }
  }
  return out;
}

/**
 * Q3_K -> per row: [nsb*4 metadata words][nsb*24 plane words].
 *
 * 110 bytes per superblock: 32 of high-bit mask, 64 of 2-bit quants, 12 of
 * packed 6-bit scales, one f16. Metadata is the 12 scale bytes plus the f16,
 * which is 3.5 words — rounded to 4, so the split form is 112 bytes against
 * 110 on disk. Under 2% over, against 512 for f16.
 *
 * hmask and qs are kept as one 24-word plane block in that order, because the
 * shader reads one byte from each per element and consecutive lanes then touch
 * consecutive words in both.
 */
export function toQ3KSplit(bytes, byteOffset, elements, rowElements = elements) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % 256 !== 0) {
    throw new Error(`Q3_K rows need a multiple of 256 elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nsb = rowElements / 256;
  const rowWords = nsb * 28;                    // 4 metadata + 8 hmask + 16 quants
  const out = new Uint32Array(rows * rowWords);
  const word = (o) =>
    (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const rowIn = byteOffset + r * nsb * 110;
    for (let b = 0; b < nsb; b++) {
      const src = rowIn + b * 110;
      // 3 words of scale bytes (12), then the f16 in the low half of word 3.
      for (let w = 0; w < 3; w++) out[rowOut + b * 4 + w] = word(src + 96 + w * 4);
      out[rowOut + b * 4 + 3] = (bytes[src + 108] | (bytes[src + 109] << 8)) >>> 0;
      const planes = rowOut + nsb * 4 + b * 24;
      for (let w = 0; w < 8; w++) out[planes + w] = word(src + w * 4);              // hmask
      for (let w = 0; w < 16; w++) out[planes + 8 + w] = word(src + 32 + w * 4);           // qs
    }
  }
  return out;
}

/**
 * Q6_K -> per row: [nsb*5 metadata words][nsb*48 quant words].
 *
 * A superblock is 210 bytes for 256 values: 128 bytes of low nibbles, 64 bytes
 * of high bit-pairs, 16 signed scales, and an f16 super-scale. Metadata packs
 * to 5 words (the f16 plus the 16 scales) and the quants to 48, so the packed
 * form is 212 bytes — under 1% over the on-disk size, against the 512 bytes
 * widening to f16 would cost.
 *
 * That matters more than it sounds: a tied embedding table at Q6_K is often the
 * single largest tensor in a K-quant file, and widening it can be most of a
 * model's GPU footprint.
 */
export function toQ6KSplit(bytes, byteOffset, elements, rowElements = elements) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % 256 !== 0) {
    throw new Error(`Q6_K rows need a multiple of 256 elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nsb = rowElements / 256;
  const rowWords = nsb * 53;
  const out = new Uint32Array(rows * rowWords);
  const word = (o) =>
    (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;

  for (let r = 0; r < rows; r++) {
    const rowOut = r * rowWords;
    const qOut = rowOut + nsb * 5;
    const rowIn = byteOffset + r * nsb * 210;
    for (let b = 0; b < nsb; b++) {
      const src = rowIn + b * 210;          // ql[128] qh[64] scales[16] d[2]
      const mo = rowOut + b * 5;
      out[mo] = bytes[src + 208] | (bytes[src + 209] << 8);       // f16 super-scale
      for (let w = 0; w < 4; w++) out[mo + 1 + w] = word(src + 192 + w * 4);
      const qo = qOut + b * 48;
      for (let w = 0; w < 32; w++) out[qo + w] = word(src + w * 4);          // ql
      for (let w = 0; w < 16; w++) out[qo + 32 + w] = word(src + 128 + w * 4); // qh
    }
  }
  return out;
}

/** Shared validation and geometry for the 32-value block formats. */
function splitPlan(elements, rowElements, blockSize, quantWordsPerBlock) {
  if (elements % rowElements !== 0) {
    throw new Error(`${elements} elements is not a whole number of ${rowElements}-element rows`);
  }
  if (rowElements % blockSize !== 0) {
    throw new Error(`rows need a multiple of ${blockSize} elements, got ${rowElements}`);
  }
  const rows = elements / rowElements;
  const nb = rowElements / blockSize;
  const scaleWords = (nb + 1) >> 1;
  return { rows, nb, scaleWords, rowWords: scaleWords + nb * quantWordsPerBlock };
}

/** f32 -> f16 bits, round-to-nearest-even; mirrors dequant.js's f16ToF32. */
// Uses this module's own f32ToF16 / f16ToF32 — the encoder must round the
// scale exactly as the decoder will read it back.
/**
 * Quantise f32 to GGUF Q4_0 — the exact inverse of src/dequant.js's decoder
 * (18-byte blocks of 32: f16 scale d = max/-8, element j in the low nibble
 * and j+16 in the high, value = (q - 8) * d). Mirrors llama.cpp
 * quantize_row_q4_0_ref, and quantises against the f16-ROUNDED scale the
 * decoder will actually use so the roundtrip carries no scale bias. Exists so
 * fixture files can carry the REAL file's quant mix and the GPU quant kernels
 * get tested IN COMPOSITION, not one dispatch at a time.
 */
export function quantizeQ40(values) {
  if (values.length % 32 !== 0) throw new Error(`q4_0 needs %32, got ${values.length}`);
  const nb = values.length / 32;
  const out = new Uint8Array(nb * 18);
  const dv = new DataView(out.buffer);
  for (let b = 0; b < nb; b++) {
    let amax = 0, maxv = 0;
    for (let j = 0; j < 32; j++) {
      const v = values[b * 32 + j];
      if (Math.abs(v) > amax) { amax = Math.abs(v); maxv = v; }
    }
    const d = maxv / -8;
    const dBits = f32ToF16(d);
    dv.setUint16(b * 18, dBits, true);
    const dStored = f16ToF32(dBits);
    const inv = dStored ? 1 / dStored : 0;
    for (let j = 0; j < 16; j++) {
      const q0 = Math.max(0, Math.min(15, Math.round(values[b * 32 + j] * inv) + 8));
      const q1 = Math.max(0, Math.min(15, Math.round(values[b * 32 + j + 16] * inv) + 8));
      out[b * 18 + 2 + j] = q0 | (q1 << 4);
    }
  }
  return out;
}
