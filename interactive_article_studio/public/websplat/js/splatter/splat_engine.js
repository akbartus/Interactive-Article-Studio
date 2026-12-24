/**
 * FreeSplatter engine: images in, 3D Gaussians out.
 *
 * Shares this project's GGUF reader, quantised matvec kernels and WebGPU device
 * with the language engine, and nothing else — there is no KV cache, no
 * sampler and no tokenizer. The graph runs once over a fixed token set rather
 * than one token at a time.
 *
 * Everything here follows free-splatter.cpp's `model.cpp` rather than a
 * reconstruction of it: the metadata keys, the tensor names, the order of
 * operations, and the validation the loader performs before allocating
 * anything.
 */

import { parseGGUF } from './gguf.js';
import { makeReader, readHeaderFrom } from './reader.js';
import { toPackedF16, dequantize, blockGeometry } from './dequant.js';
import {
  SPLAT_LAYERNORM_WGSL, SPLAT_GELU_WGSL, SPLAT_ATTN_WGSL,
  SPLAT_PATCHIFY_WGSL, SPLAT_ADD_EMBED_WGSL, SPLAT_ADD_WGSL,
  SPLAT_MATMUL_WGSL, ATTN_QUERIES_PER_WG, MATMUL_ROWS_PER_WG,
  MATMUL_TOKENS_PER_WG,
} from '../../shaders/splatter/splat_shaders.js';
import { unshuffleHead, activateGaussian, writeSplat } from './splatter.js';

import { readSplatterConfig, ARCH } from './splatter_config.js';
export { readSplatterConfig };

const PARAM_SLOT = 256;
const PARAM_FIELDS = 20;

/** Decode one IEEE binary16 half to f32. */
function halfToF32(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * f * 2 ** -24;
  if (e === 31) return f ? NaN : s * Infinity;
  return s * (1024 + f) * 2 ** (e - 25);
}

let nextBufferId = 1;
const bufferIds = new WeakMap();
/** Stable identity for a GPUBuffer, used to key the bind-group cache. */
function bufferId(buf) {
  let id = bufferIds.get(buf);
  if (id === undefined) { id = nextBufferId++; bufferIds.set(buf, id); }
  return id;
}

/** Ring allocator over a uniform buffer, one slot per dispatch. */
class Params {
  constructor(device, slots) {
    this.device = device;
    this.slots = slots;
    this.staging = new ArrayBuffer(slots * PARAM_SLOT);
    this.u32 = new Uint32Array(this.staging);
    this.f32 = new Float32Array(this.staging);
    this.buffer = device.createBuffer({
      size: slots * PARAM_SLOT,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      label: 'splat-params',
    });
    this.next = 0;
  }
  reset() { this.next = 0; }
  alloc(f) {
    if (this.next >= this.slots) {
      throw new Error(`uniform pool exhausted at ${this.slots} slots`);
    }
    const off = this.next++ * PARAM_SLOT;
    const w = off / 4;
    this.u32[w + 0] = f.n_in ?? 0;
    this.u32[w + 1] = f.n_out ?? 0;
    this.u32[w + 2] = f.n_head ?? 0;
    this.u32[w + 3] = f.n_kv_head ?? 0;
    this.u32[w + 4] = f.head_dim ?? 0;
    this.u32[w + 5] = f.pos ?? 0;
    this.u32[w + 6] = f.kv_len ?? 0;
    this.u32[w + 7] = f.layer ?? 0;
    this.u32[w + 8] = f.max_ctx ?? 0;
    this.u32[w + 9] = f.window ?? 0;
    this.f32[w + 10] = f.rope_base ?? 0;
    this.f32[w + 11] = f.rope_scale ?? 0;
    this.f32[w + 12] = f.eps ?? 1e-5;
    this.f32[w + 13] = f.scale ?? 1;
    this.u32[w + 14] = f.flags ?? 0;
    this.u32[w + 15] = f.off_a ?? 0;
    this.u32[w + 16] = f.off_b ?? 0;
    this.u32[w + 17] = f.rope_dim ?? 0;
    this.u32[w + 18] = f.off_c ?? 0;
    this.u32[w + 19] = f.off_d ?? 0;
    return off;
  }
  flush() {
    if (this.next === 0) return;
    this.device.queue.writeBuffer(
      this.buffer, 0, this.staging, 0, this.next * PARAM_SLOT);
  }
}

export class SplatterEngine {
  constructor(device) {
    this.device = device;
    this.pipelines = new Map();
    this.bindGroups = new Map();
    this.weights = new Map();
    this.buffers = {};
    this._modules = [];
    /**
     * Time budget per submission. Windows resets a GPU that cannot be
     * preempted for about two seconds, and this machine has demonstrated it
     * will; a quarter of a second leaves room for the estimate below to be
     * off by several times before a submission approaches the watchdog.
     */
    this.targetMs = 250;
    /** Roughly what an empty submit-and-drain costs, subtracted before
     * estimating per-item cost so tiny calibration runs are not dominated by
     * fixed overhead. */
    this.overheadMs = 8;
    /**
     * Measured cost per item (per token, per query, per element) for each
     * stage family, learned as the run goes. Stage names share a family
     * across layers — "3.ffn_up" and "17.ffn_up" are the same work — so one
     * layer's measurement sizes the next layer's submissions. Nothing here
     * is guessed: the first submission of an unmeasured family is deliberately
     * tiny, and every later one is sized from what was actually observed.
     * Fixed chunk sizes are what took the device down twice: any constant is
     * wrong on some machine, and the reactive throttle could only shrink a
     * submission after one had already completed — the first oversized one
     * never completes.
     */
    this._msPerItem = {};
    this._lastN = {};
    this.slowStageMs = 500;
    /**
     * Stop after this many stages. A device reset names only the device, so the
     * way to identify the offending kernel is to stop short of it and see
     * whether the reset still happens.
     */
    this.stopAfter = 0;
    /** Called with a stage's name when it is submitted, before the wait. */
    this.onStageStart = null;
    /** Called with each stage's name and duration as it completes. */
    this.onStage = null;
    /** True while reconstruct or probeRepeat is between start and finish. */
    this._busy = false;
    /** Every completed stage, in order, with its duration. */
    this.timings = [];
    /** The one fence buffer _drain reuses for the whole run. */
    this._fence = null;
  }

  _pipeline(name, code, storageCount, readWriteMask) {
    const entries = [];
    for (let i = 0; i < storageCount; i++) {
      entries.push({
        binding: i,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: ((readWriteMask >> i) & 1) ? 'storage' : 'read-only-storage' },
      });
    }
    entries.push({
      binding: storageCount,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: PARAM_SLOT },
    });
    const bindGroupLayout = this.device.createBindGroupLayout({ entries });
    const module = this.device.createShaderModule({ code, label: name });
    this._modules.push({ name, module });
    const pipeline = this.device.createComputePipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }),
      compute: { module, entryPoint: 'main' },
      label: name,
    });
    this.pipelines.set(name, { pipeline, bindGroupLayout, storageCount });
  }

  _buildPipelines() {
    this._pipeline('layernorm', SPLAT_LAYERNORM_WGSL, 3, 0b100);
    this._pipeline('gelu', SPLAT_GELU_WGSL, 1, 0b1);
    this._pipeline('attn', SPLAT_ATTN_WGSL, 4, 0b1000);
    this._pipeline('patchify', SPLAT_PATCHIFY_WGSL, 3, 0b100);
    this._pipeline('add_embed', SPLAT_ADD_EMBED_WGSL, 3, 0b001);
    this._pipeline('matvec', SPLAT_MATMUL_WGSL, 3, 0b100);
    this._pipeline('add', SPLAT_ADD_WGSL, 2, 0b01);
  }

  /** Report any shader that failed to compile, by name. */
  async _checkShaders() {
    const broken = [];
    for (const { name, module } of this._modules) {
      if (typeof module.getCompilationInfo !== 'function') continue;
      const info = await module.getCompilationInfo();
      const errs = [...info.messages].filter((m) => m.type === 'error');
      if (errs.length) {
        broken.push(`${name}: ${errs.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
      }
    }
    this._modules = [];
    if (broken.length) {
      throw new Error(`${broken.length} shader(s) failed to compile:\n  ${broken.join('\n  ')}`);
    }
  }

  _storage(size, label) {
    return this.device.createBuffer({
      size: Math.max(4, Math.ceil(size / 4) * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      label,
    });
  }

  _dispatch(pass, name, buffers, fields, workgroups) {
    const rec = this.pipelines.get(name);
    if (!rec) throw new Error(`pipeline ${name} was never built`);
    // Key on buffer identity, not label: two scratch buffers can share a size,
    // and a label survives the reallocation that invalidates the group.
    let key = name;
    for (const b of buffers) key += '|' + bufferId(b);
    let bg = this.bindGroups.get(key);
    if (!bg) {
      const entries = buffers.map((b, i) => ({ binding: i, resource: { buffer: b } }));
      entries.push({
        binding: rec.storageCount,
        resource: { buffer: this.params.buffer, size: PARAM_SLOT },
      });
      bg = this.device.createBindGroup({ layout: rec.bindGroupLayout, entries });
      this.bindGroups.set(key, bg);
    }
    const off = this.params.alloc(fields);
    pass.setPipeline(rec.pipeline);
    pass.setBindGroup(0, bg, [off]);
    pass.dispatchWorkgroups(...workgroups);
  }

  /**
   * Load a FreeSplatter GGUF.
   *
   * Tensors are streamed one at a time, as the language engine does, so a
   * multi-gigabyte file never needs one contiguous host allocation.
   */
  async load(source, onProgress = () => {}) {
    const reader = makeReader(source);
    onProgress('reading header', 0, 1);
    const header = await readHeaderFrom(reader, parseGGUF);
    this.header = header;
    const cfg = readSplatterConfig(header);
    this.cfg = cfg;

    // Every tensor the graph needs, checked before anything is allocated.
    const need = ['patch_embed.weight', 'pos_embed', 'view_embed.ref',
                  'view_embed.src', 'output_norm.weight', 'unpatch.weight',
                  'unpatch.bias'];
    for (let l = 0; l < cfg.nLayer; l++) {
      const p = `blk.${l}.`;
      need.push(`${p}attn_norm.weight`, `${p}attn_q.weight`, `${p}attn_k.weight`,
                `${p}attn_v.weight`, `${p}attn_out.weight`, `${p}ffn_norm.weight`,
                `${p}ffn_up.weight`, `${p}ffn_down.weight`);
    }
    const missing = need.filter((n) => !header.tensors.has(n));
    if (missing.length) {
      throw new Error(
        `${missing.length} tensor(s) missing, starting with ${missing[0]}. ` +
        `This does not look like a complete FreeSplatter checkpoint.`);
    }

    this._buildPipelines();
    await this._checkShaders();

    let done = 0;
    for (const name of need) {
      const t = header.tensors.get(name);
      const bytes = await reader.read(t.fileOffset, t.fileOffset + t.byteLength);
      // The matvec kernel unpacks two f16 halves per word; every other kernel
      // here (patchify, layernorm, add_embed) declares its weights as
      // array<f32> and indexes element-wise. Uploading everything as packed
      // f16 fed those kernels f16 bit-pairs reinterpreted as f32 — garbage
      // values from a half-sized buffer. Only the matrices matvec consumes may
      // be packed.
      const packed = /\.(attn_q|attn_k|attn_v|attn_out|ffn_up|ffn_down)\.weight$/.test(name)
        || name === 'unpatch.weight';
      this.weights.set(name, this._uploadTensor(t, bytes, !packed));
      done++;
      if (done % 8 === 0 || done === need.length) {
        onProgress('uploading weights', done, need.length);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    // One uniform slot per dispatch: 7 per block plus the tokenizer and head.
    // The uniform pool is sized in _allocScratch, once the sequence length —
    // and so the attention chunk count — is known.
    this.params = null;
    this.memory = { weightBytes: [...this.weights.values()].reduce((a, w) => a + w.buffer.size, 0) };
    return cfg;
  }

  /**
   * Upload one tensor as packed f16.
   *
   * Widening happens in chunks so a large tensor never needs a Float32Array of
   * its full size — the same constraint the language engine hit on embedding
   * tables.
   */
  _uploadTensor(t, bytes, asF32 = false) {
    const geo = blockGeometry(t.type);
    if (!geo) {
      throw new Error(`no dequantiser for ${t.typeName} (tensor ${t.name})`);
    }
    const byteLength = asF32 ? t.elements * 4 : Math.ceil(t.elements / 2) * 4;
    const buf = this._storage(byteLength, t.name);
    const perChunk = Math.max(1, Math.floor((16 << 20) / 4 / geo.elements)) * geo.elements;
    for (let off = 0; off < t.elements; off += perChunk) {
      const n = Math.min(perChunk, t.elements - off);
      const src = (off / geo.elements) * geo.bytes;
      const values = dequantize(bytes, src, n, t.type);
      this.device.queue.writeBuffer(
        buf, off * (asF32 ? 4 : 2), asF32 ? values : toPackedF16(values));
    }
    return { buffer: buf, tensor: t, f32: asF32 };
  }

  /**
   * Allocate the scratch the graph needs for a given number of views.
   *
   * Sequence length is views * tokens_per_view and attention spans all of it,
   * so both memory and time grow with the view count — memory linearly, time
   * quadratically. Sized here rather than at load because the view count is
   * not known until the images arrive.
   */
  _allocScratch(nViews) {
    const c = this.cfg;
    const S = nViews * c.tokensPerView;
    const D = c.nEmbd;
    const U = c.patchSize * c.patchSize * c.gaussianChannels;
    // Activations are packed f16: two elements per u32 word. Only the input
    // image stays f32 (read once, by one kernel).
    const f = 2;

    // Reuse the existing buffers when the view count has not changed; a
    // reconstruction is often run repeatedly on the same rig.
    if (this.scratchViews === nViews && this.params) return S;
    // Bind groups hold references to these buffers. Destroying a buffer without
    // dropping the groups that name it leaves entries that fail at submit with
    // "used in submit while destroyed" — long after the allocation that caused
    // it.
    this.bindGroups.clear();
    for (const b of Object.values(this.buffers)) b?.destroy?.();

    if (U % 2 !== 0 || D % 2 !== 0 || c.nFF % 2 !== 0) {
      throw new Error(
        `packed-f16 activations need even widths; got D=${D}, nFF=${c.nFF}, U=${U}`);
    }
    const limit = this.device.limits?.maxStorageBufferBindingSize ?? Infinity;
    const largest = Math.max(S * D, S * c.nFF, S * U) * f;
    if (largest > limit) {
      throw new Error(
        `${nViews} views needs a ${(largest / 1e6).toFixed(0)} MB buffer, over ` +
        `this device's ${(limit / 1e6).toFixed(0)} MB limit. Use fewer views.`);
    }

    // Every submission is a single dispatch (the calibrated chunker sizes
    // the dispatch, not a dispatch count), so a small fixed pool covers it
    // with a wide margin.
    const slots = 64;
    if (!this.params || this.params.slots < slots) {
      this.params?.buffer?.destroy();
      this.params = new Params(this.device, slots);
      this.bindGroups.clear();
    }

    this.buffers = {
      img: this._storage(nViews * c.inChannels * c.imageSize * c.imageSize * 4, 'img'),
      x: this._storage(S * D * f, 'x'),
      xb: this._storage(S * D * f, 'xb'),
      q: this._storage(S * D * f, 'q'),
      k: this._storage(S * D * f, 'k'),
      v: this._storage(S * D * f, 'v'),
      att: this._storage(S * D * f, 'att'),
      hb: this._storage(S * c.nFF * f, 'hb'),
      logits: this._storage(S * U * f, 'logits'),
    };
    this.scratchViews = nViews;
    this.seqLen = S;
    this.memory = {
      ...this.memory,
      scratchBytes: Object.values(this.buffers).reduce((a, b) => a + b.size, 0),
    };
    return S;
  }

  /**
   * Run the network over `images` and return activated Gaussians.
   *
   * @param {Float32Array} images  view-major NCHW in [0,1], [N, C, IMG, IMG]
   * @param {number} nViews
   * @param {(stage: string, done: number, total: number) => void} [onProgress]
   * @returns {Promise<Float32Array>} [N*IMG*IMG, gaussian_channels]
   */
  async reconstruct(images, nViews, onProgress = () => {}) {
    const c = this.cfg;
    const expect = nViews * c.inChannels * c.imageSize * c.imageSize;
    if (images.length !== expect) {
      throw new Error(
        `expected ${expect} floats for ${nViews} views of ` +
        `${c.inChannels}x${c.imageSize}x${c.imageSize}, got ${images.length}`);
    }
    if (this._busy) throw new Error('a run is already in progress');
    const S = this._allocScratch(nViews);
    const b = this.buffers;
    const U = c.patchSize * c.patchSize * c.gaussianChannels;

    this.device.queue.writeBuffer(b.img, 0, images);

    this.timings = [];
    this._busy = true;
    try {
      // Flush everything already queued (weight uploads, the image write)
      // before the first compute dispatch, as its own named step: if this one
      // never completes, the problem is in the queued copies, not in a kernel.
      await this._stage('sync', () => {}, false);

      const ok = await this._runGraph(S, onProgress);
      if (!ok) {
        // stopAfter cut the run short; there are no logits worth reading.
        return new Float32Array(0);
      }
    } finally {
      this._busy = false;
    }

    // --- readback and host-side finish (only reached when _runGraph ran to
    // the end) ---
    // Read the logits back; the unshuffle, SH residual and activations run on
    // the host, as they do in the C++ — there is no clean primitive for the
    // six-dimensional reshuffle and the result leaves the GPU anyway.
    // Read the logits back in slices. The whole tensor is 48 MB at two views,
    // and a mapped buffer of that size is both a large allocation and a single
    // long wait; slicing keeps each step small and lets progress be reported.
    // The logits are packed f16 like every activation; decode on the host.
    // Half the bytes cross the bus compared to f32, and the decode is a tight
    // integer loop over a few million halves.
    const logits = new Float32Array(S * U);
    const rowsPerSlice = Math.max(1, Math.floor((8 << 20) / (U * 2)));
    const sliceBytes = rowsPerSlice * U * 2;
    const staging = this.device.createBuffer({
      size: sliceBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      label: 'logit-readback',
    });
    for (let r0 = 0; r0 < S; r0 += rowsPerSlice) {
      const rows = Math.min(rowsPerSlice, S - r0);
      const bytes = rows * U * 2;
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(b.logits, r0 * U * 2, staging, 0, bytes);
      this.device.queue.submit([enc.finish()]);
      await staging.mapAsync(GPUMapMode.READ, 0, bytes);
      const words = new Uint32Array(staging.getMappedRange(0, bytes));
      const out0 = r0 * U;
      for (let i = 0; i < rows * U; i += 2) {
        const wd = words[i >> 1];
        logits[out0 + i] = halfToF32(wd & 0xffff);
        logits[out0 + i + 1] = halfToF32(wd >>> 16);
      }
      staging.unmap();
      if (this.onStage) this.onStage(`readback[${r0}]`, 0);
    }
    staging.destroy();
    onProgress('head', c.nLayer + 2, c.nLayer + 2);

    // The unpatch bias is applied here rather than in a kernel: it is one add
    // over a value the host already holds.
    const bias = await this._readWeight('unpatch.bias', U);
    for (let s = 0; s < S; s++) {
      for (let j = 0; j < U; j++) logits[j + U * s] += bias[j];
    }

    const raw = unshuffleHead(logits, images, { ...c, nViews });
    const Gc = c.gaussianChannels;
    for (let r = 0; r < raw.length / Gc; r++) {
      activateGaussian(raw, r * Gc, Gc, c.scaleMin, c.scaleMax);
    }
    return raw;
  }

  /**
   * Submit one stage, wait for the GPU to actually finish it, and record how
   * long it took.
   *
   * A GPU reset gives no indication of which dispatch caused it — the whole
   * context is gone and the error names only the device — so each submission
   * is drained and timed separately: the last entry in the log is the culprit,
   * and `onStageStart` names the stage while it is still running, which is the
   * only line that appears at all if it never comes back.
   */
  async _stage(name, encode, counts = true) {
    if (counts && this.stopAfter && this._nStages >= this.stopAfter) return false;
    if (counts) this._nStages = (this._nStages ?? 0) + 1;
    if (this.onStageStart) this.onStageStart(name);
    this.params.reset();
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    encode(pass);
    pass.end();
    this.params.flush();
    const t0 = performance.now();
    this.device.queue.submit([enc.finish()]);
    await this._drain();
    const ms = performance.now() - t0;
    this.timings.push({ name, ms });
    if (this.onStage) this.onStage(name, ms);
    // The chunker resizes from measurements; a submission this close to the
    // ~2 s watchdog means the estimate was badly off (or the machine stalled)
    // and is worth a line in the console even when it survives.
    if (ms > 1400) {
      console.warn(`[splatter] ${name} took ${ms.toFixed(0)} ms — ` +
        `uncomfortably close to the OS watchdog`);
    }
    return true;
  }

  /**
   * Run one logical stage as a series of submissions over `total` items,
   * each sized from the measured cost of the ones before it.
   *
   * `encodeRange(pass, start, n)` encodes the work for items [start,
   * start+n); item-addressed slicing means any partition is exact. The first
   * submission of an unmeasured family is `first` items — small enough that
   * even a wildly slow machine finishes it well inside the watchdog — and
   * every later one targets `targetMs` from the running per-item estimate,
   * growing at most 4x per step so one anomalously quick measurement cannot
   * produce one enormous submission. Fixed sizes are what killed the device:
   * a constant that is generous on one GPU is lethal on another, and no
   * after-the-fact throttle can shrink a submission that never completes.
   */
  async _chunked(name, total, { first, wgPerItem = 1 }, encodeRange) {
    const fam = name.replace(/^\d+\./, '');
    // Hard ceiling on workgroups per submission, independent of the timing
    // estimate: the estimate is measured wall time and a clock hiccup — one
    // anomalously fast reading — must not be able to quadruple its way into
    // a dispatch big enough to hang the device on its own.
    const cap = Math.max(1, Math.floor((1 << 19) / wgPerItem));
    let c0 = 0;
    while (c0 < total) {
      const per = this._msPerItem[fam];
      let n;
      if (per === undefined) {
        n = first;
      } else {
        n = Math.floor(this.targetMs / per) || 1;
        n = Math.min(n, (this._lastN[fam] ?? first) * 4);
      }
      n = Math.max(1, Math.min(n, cap, total - c0));
      const ok = await this._stage(`${name}[${c0}/${total}]`,
        (pass) => encodeRange(pass, c0, n));
      if (!ok) return false;
      const ms = this.timings[this.timings.length - 1].ms;
      const seen = Math.max(ms - this.overheadMs, 0.25) / n;
      this._msPerItem[fam] = per === undefined ? seen : per * 0.4 + seen * 0.6;
      this._lastN[fam] = n;
      c0 += n;
    }
    return true;
  }

  /** Encode one projection over tokens [t0, t0+n) of a sequence.
   *
   * Tiled matmul: rows fold across x (MATMUL_ROWS_PER_WG per workgroup) and
   * token blocks take z, so each weight word is read once per workgroup and
   * serves MATMUL_TOKENS_PER_WG tokens. off_a carries the token count for
   * the partial last block's bound. */
  _matvecRange(pass, weight, src, dst, nIn, nOut, t0, n) {
    this._dispatch(pass, 'matvec', [weight, src, dst],
      { n_in: nIn, n_out: nOut, off_a: n, off_b: t0 * nIn, off_d: t0 * nOut },
      this._grid(nOut, n));
  }

  /**
   * The concatenated view embeddings, built on first use.
   *
   * add_embed reads the reference and source embeddings from one buffer at
   * offsets 0 and n_in, but the checkpoint stores them as two tensors — and
   * only the reference was ever bound, so every non-reference view read
   * clamped garbage past the end of a D-element buffer. Lazy so it works for
   * any way the weights were seeded, not just load().
   */
  _viewEmbed() {
    let cat = this.weights.get('view_embed.cat');
    if (cat) return cat.buffer;
    const refW = this.weights.get('view_embed.ref');
    const srcW = this.weights.get('view_embed.src');
    const buf = this._storage(refW.buffer.size + srcW.buffer.size, 'view_embed.cat');
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(refW.buffer, 0, buf, 0, refW.buffer.size);
    enc.copyBufferToBuffer(srcW.buffer, 0, buf, refW.buffer.size, srcW.buffer.size);
    this.device.queue.submit([enc.finish()]);
    cat = { buffer: buf, f32: true };
    this.weights.set('view_embed.cat', cat);
    return buf;
  }

  /** The transformer graph: every stage runs as calibrated submissions. */
  async _runGraph(S, onProgress = () => {}) {
    const c = this.cfg;
    const b = this.buffers;
    const D = c.nEmbd;
    const U = c.patchSize * c.patchSize * c.gaussianChannels;
    const w = (name) => this.weights.get(name).buffer;
    this._nStages = 0;
    // Items per workgroup differ by kind, so the dispatch-grid cap differs:
    // one workgroup per token or query, 64 elements per workgroup for the
    // elementwise passes.
    const TOK = { first: 256, wgPerItem: 1 };
    const ATT = { first: 16, wgPerItem: c.nHead / ATTN_QUERIES_PER_WG };
    // Elementwise stages are chunked in PAIRS (one packed word each), 64 per
    // workgroup.
    const ELEM = { first: 1 << 20, wgPerItem: 1 / 64 };
    // A projection is (rows/128) x (tokens/8) workgroups, so per token it is
    // ceil(nOut/128)/8 of a workgroup.
    const MV = (nOut) => ({
      first: 128,
      wgPerItem: Math.ceil(nOut / MATMUL_ROWS_PER_WG) / MATMUL_TOKENS_PER_WG,
    });

    const norm = (name, weight) => this._chunked(name, S, TOK, (pass, t0, n) => {
      this._dispatch(pass, 'layernorm', [b.x, w(weight), b.xb],
        { n_in: D, kv_len: S, eps: c.lnEps, off_a: t0 }, this._fold(n));
    });
    const matvec = (name, weight, src, dst, nIn, nOut) =>
      this._chunked(name, S, MV(nOut), (pass, t0, n) =>
        this._matvecRange(pass, w(weight), src, dst, nIn, nOut, t0, n));
    const residual = (name) => this._chunked(name, S * D / 2, ELEM, (pass, p0, n) => {
      this._dispatch(pass, 'add', [b.x, b.xb],
        { off_a: p0, off_b: n }, this._elementwise(n));
    });

    // --- tokenizer ---
    if (!await this._chunked('patchify', S, TOK, (pass, t0, n) => {
      this._dispatch(pass, 'patchify',
        [b.img, w('patch_embed.weight'), b.x],
        { n_out: D, kv_len: S, window: c.patchSize, max_ctx: c.imageSize,
          n_kv_head: c.inChannels, off_a: t0 },
        this._fold(n));
    })) return false;
    if (!await this._chunked('add_embed', S * D / 2, ELEM, (pass, p0, n) => {
      this._dispatch(pass, 'add_embed',
        [b.x, w('pos_embed'), this._viewEmbed()],
        { n_in: D, n_out: c.tokensPerView, kv_len: S, off_a: p0, off_b: n },
        this._elementwise(n));
    })) return false;
    onProgress('tokenizing', 1, c.nLayer + 2);

    const scale = 1 / Math.sqrt(c.headDim);
    for (let l = 0; l < c.nLayer; l++) {
      const p = `blk.${l}.`;

      if (!await norm(`${l}.attn_norm`, `${p}attn_norm.weight`)) return false;
      for (const [name, dst] of [['attn_q', b.q], ['attn_k', b.k], ['attn_v', b.v]]) {
        if (!await matvec(`${l}.${name}`, `${p}${name}.weight`, b.xb, dst, D, D)) return false;
      }
      if (!await this._chunked(`${l}.attn`, S, ATT, (pass, q0, n) => {
        this._dispatch(pass, 'attn', [b.q, b.k, b.v, b.att],
          { n_head: c.nHead, head_dim: c.headDim, kv_len: S, scale,
            off_a: q0, off_b: n },
          [Math.ceil(n / ATTN_QUERIES_PER_WG), c.nHead, 1]);
      })) return false;
      if (!await matvec(`${l}.attn_out`, `${p}attn_out.weight`, b.att, b.xb, D, D)) return false;
      if (!await residual(`${l}.res+`)) return false;

      if (!await norm(`${l}.ffn_norm`, `${p}ffn_norm.weight`)) return false;
      if (!await matvec(`${l}.ffn_up`, `${p}ffn_up.weight`, b.xb, b.hb, D, c.nFF)) return false;
      if (!await this._chunked(`${l}.gelu`, S * c.nFF / 2, ELEM, (pass, p0, n) => {
        this._dispatch(pass, 'gelu', [b.hb],
          { off_a: p0, off_b: n }, this._elementwise(n));
      })) return false;
      if (!await matvec(`${l}.ffn_down`, `${p}ffn_down.weight`, b.hb, b.xb, c.nFF, D)) return false;
      if (!await residual(`${l}.res+2`)) return false;

      onProgress('transformer', l + 2, c.nLayer + 2);
    }

    // --- head ---
    if (!await norm('head_norm', 'output_norm.weight')) return false;
    return matvec('unpatch', 'unpatch.weight', b.xb, b.logits, D, U);
  }

  /**
   * Fold `n` workgroups into a grid that fits the per-dimension cap.
   *
   * Every dimension caps at 65535. A language model decodes one token at a
   * time, where nothing approaches that; here the sequence is thousands of
   * tokens and an elementwise pass over it wants half a million workgroups.
   * The kernels recover the index as `wg.x + wg.y * num_workgroups.x`.
   */
  _fold(n) {
    const limit = this.device.limits?.maxComputeWorkgroupsPerDimension ?? 65535;
    if (n <= limit) return [n, 1, 1];
    const y = Math.ceil(n / limit);
    const x = Math.ceil(n / y);
    if (y > limit) throw new Error(`${n} workgroups exceeds a ${limit}x${limit} grid`);
    return [x, y, 1];
  }

  /** A two-dimensional grid, checking both extents against the cap. */
  _grid2(x, y) {
    const limit = this.device.limits?.maxComputeWorkgroupsPerDimension ?? 65535;
    if (x > limit || y > limit) {
      throw new Error(`a ${x}x${y} grid exceeds the ${limit} per-dimension limit`);
    }
    return [x, y, 1];
  }

  /** Workgroups for an elementwise pass over `n` values, 64 per group. */
  _elementwise(n) {
    return this._fold(Math.ceil(n / 64));
  }

  /**
   * Block until the GPU has actually finished the submitted work.
   *
   * mapAsync only orders against prior work THAT USES THE MAPPED BUFFER. A
   * buffer no command ever touches has nothing to wait for, so mapping it
   * resolves almost immediately regardless of what is still running — it is
   * not a fence, and the previous version of this function (map a 4-byte
   * buffer that nothing writes) was a no-op wait. Every stage "completed" in
   * a few milliseconds because only submission overhead was being timed,
   * dozens of submissions piled up on the queue, and the GPU then executed
   * the whole backlog as one uninterrupted burst — exactly the condition the
   * chunking was meant to prevent — until the Windows watchdog reset it
   * (DXGI_ERROR_DEVICE_HUNG).
   *
   * To make the wait real, the fence buffer must be the destination of a
   * command in the queue: a 4-byte copy submitted after the work. Queue
   * execution is in order, so the copy runs only after everything ahead of
   * it, and mapAsync cannot resolve before the copy has run.
   *
   * queue.onSubmittedWorkDone() is the simpler spelling and is also awaited
   * here, belt and braces; the copy fence stays because it is guaranteed by
   * ordering alone, independent of how any implementation schedules
   * onSubmittedWorkDone callbacks.
   */
  async _drain() {
    if (!this._fence) {
      this._fence = this.device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        label: 'fence',
      });
      this._fenceSrc = this.device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.COPY_SRC,
        label: 'fence-src',
      });
    }
    const enc = this.device.createCommandEncoder({ label: 'fence-copy' });
    enc.copyBufferToBuffer(this._fenceSrc, 0, this._fence, 0, 4);
    this.device.queue.submit([enc.finish()]);
    const done = this.device.queue.onSubmittedWorkDone();
    try {
      await this._fence.mapAsync(GPUMapMode.READ);
      this._fence.unmap();
      await done;
    } catch (err) {
      // A rejected map leaves the fence in an unusable state; if it is kept,
      // the next attempt fails with "buffer already has an outstanding map
      // pending" — a confusing symptom of this failure, not a new one. Throw
      // the fence away so the next run starts clean, and name the real cause.
      this._fence?.destroy();
      this._fenceSrc?.destroy();
      this._fence = null;
      this._fenceSrc = null;
      done.catch(() => {});
      throw new Error(
        `the GPU did not come back from this submission (${err.message}). ` +
        `If the device was lost, reload the page; a lost device cannot be reused.`);
    }
  }

  /**
   * Grid for a projection producing `rows` outputs for each of `cols` tokens.
   *
   * Rows go in x (MATMUL_ROWS_PER_WG per workgroup) and token blocks in z
   * (MATMUL_TOKENS_PER_WG per workgroup): tokens must not share y with the
   * row fold — doing so makes every workgroup past the first token block
   * compute an out-of-range row and exit, which looks like a very fast
   * dispatch rather than a wrong one. Both extents are checked, because
   * exceeding either fails the whole submission rather than the one dispatch.
   */
  _grid(rows, cols) {
    const limit = this.device.limits?.maxComputeWorkgroupsPerDimension ?? 65535;
    const wgs = Math.ceil(rows / MATMUL_ROWS_PER_WG);
    const zb = Math.ceil(cols / MATMUL_TOKENS_PER_WG);
    if (wgs > limit) {
      throw new Error(`${rows} rows needs ${wgs} workgroups, over the ${limit} limit`);
    }
    if (zb > limit) {
      throw new Error(
        `${cols} tokens needs ${zb} token blocks, over the ${limit} limit. ` +
        `That is ${cols / this.cfg.tokensPerView} views; use fewer.`);
    }
    return [wgs, 1, zb];
  }

  /** Read a small weight back to the host, honouring how it was uploaded. */
  async _readWeight(name, elements) {
    const w = this.weights.get(name);
    const staging = this.device.createBuffer({
      size: w.buffer.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      label: `readback-${name}`,
    });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(w.buffer, 0, staging, 0, w.buffer.size);
    this.device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    if (w.f32) {
      const out = new Float32Array(staging.getMappedRange()).slice(0, elements);
      staging.unmap();
      staging.destroy();
      return out;
    }
    const words = new Uint32Array(staging.getMappedRange()).slice();
    staging.unmap();
    staging.destroy();
    const out = new Float32Array(elements);
    for (let i = 0; i < elements; i++) {
      const wd = words[i >> 1];
      out[i] = halfToF32((i & 1) ? wd >>> 16 : wd & 0xffff);
    }
    return out;
  }

  /**
   * Diagnostic: run the identical first attention chunk many times in a row,
   * with nothing else in between, and report how many completed.
   *
   * A stage log can look identical for two very different causes: a kernel
   * that misbehaves on particular data partway through a sequence, or a
   * dispatch/wait cycle that degrades after enough repetitions regardless of
   * what it computes. This isolates the second by holding the computation
   * fixed and varying only the repeat count.
   *
   * @returns {Promise<number>} how many repeats completed before failure
   */
  async probeRepeat(images, nViews, times) {
    if (this._busy) throw new Error('a run is already in progress');
    this._busy = true;
    try {
      const S = this._allocScratch(nViews);
      const b = this.buffers;
      const c = this.cfg;
      const D = c.nEmbd;
      this.device.queue.writeBuffer(b.img, 0, images);
      this.timings = [];
      this._nStages = 0;

      // One real pass through the tokenizer and one projection, so q/k/v hold
      // real data and the probe exercises the same buffers and bind groups the
      // full run does — through the same calibrated chunker, so the setup
      // itself cannot take the device down.
      const TOK = { first: 256, wgPerItem: 1 };
      const MV = { first: 128,
        wgPerItem: Math.ceil(D / MATMUL_ROWS_PER_WG) / MATMUL_TOKENS_PER_WG };
      await this._stage('sync', () => {}, false);
      await this._chunked('patchify', S, TOK, (pass, t0, n) => {
        this._dispatch(pass, 'patchify',
          [b.img, this.weights.get('patch_embed.weight').buffer, b.x],
          { n_out: D, kv_len: S, window: c.patchSize, max_ctx: c.imageSize,
            n_kv_head: c.inChannels, off_a: t0 },
          this._fold(n));
      });
      const p = 'blk.0.';
      for (const [name, dst] of [['attn_q', b.q], ['attn_k', b.k], ['attn_v', b.v]]) {
        await this._chunked(`probe-${name}`, S, MV,
          (pass, t0, n) => this._matvecRange(pass,
            this.weights.get(`${p}${name}.weight`).buffer, b.x, dst, D, D, t0, n));
      }

      // The repeats themselves go through the same calibration: the first is
      // 16 queries, and each later one is sized to targetMs from what was
      // measured — the interesting number is how many complete, not how big
      // each was, and the per-repeat sizes appear in the log.
      const scale = 1 / Math.sqrt(c.headDim);
      let completed = 0;
      while (completed < times) {
        const per = this._msPerItem['probe-attn'];
        let n = per === undefined ? 16
          : Math.max(1, Math.min(Math.floor(this.targetMs / per) || 1,
              (this._lastN['probe-attn'] ?? 16) * 4, S));
        const label = `probe[${completed}] q=${n}`;
        const ok = await this._stage(label, (pass) => {
          this._dispatch(pass, 'attn', [b.q, b.k, b.v, b.att],
            { n_head: c.nHead, head_dim: c.headDim, kv_len: S, scale,
              off_a: 0, off_b: n },
            [Math.ceil(n / ATTN_QUERIES_PER_WG), c.nHead, 1]);
        }, false);
        if (!ok) break;
        const ms = this.timings[this.timings.length - 1].ms;
        const seen = Math.max(ms - this.overheadMs, 0.25) / n;
        this._msPerItem['probe-attn'] = per === undefined ? seen : per * 0.4 + seen * 0.6;
        this._lastN['probe-attn'] = n;
        completed += 1;
        // A device that is about to be lost gives no warning through the
        // normal control flow — logging every submission means a partial run
        // still shows how far it got and whether the trend was flat or
        // climbing.
        console.log(`[splatter] ${label} ${ms.toFixed(0)} ms`);
      }
      return completed;
    } finally {
      this._busy = false;
    }
  }

    /** Turn activated Gaussians into a .splat file. */
  toSplat(gaussians, opts) {
    return writeSplat(gaussians, this.cfg, opts);
  }

  destroy() {
    for (const w of this.weights.values()) w.buffer?.destroy();
    for (const b of Object.values(this.buffers)) b?.destroy?.();
    this._fence?.destroy();
    this._fence = null;
    this._fenceSrc?.destroy();
    this._fenceSrc = null;
    this.params?.buffer?.destroy();
    this.weights.clear();
    this.bindGroups.clear();
  }
}