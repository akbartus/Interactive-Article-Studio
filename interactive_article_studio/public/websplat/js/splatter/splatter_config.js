/**
 * FreeSplatter hyperparameters, read from GGUF metadata.
 *
 * Split from the engine so it can be exercised without a GPU: the validation
 * here is the difference between a clear rejection at load and a shape mismatch
 * inside a kernel twenty seconds later.
 */

export const ARCH = 'free-splatter';

/** Read the hyperparameters, with the same validation the C++ loader applies. */
export function readSplatterConfig(header) {
  const md = header.metadata;
  const arch = md.get('general.architecture');
  if (arch !== ARCH) {
    throw new Error(
      `this is a "${arch}" model, not a FreeSplatter one. ` +
      `The language engine handles "${arch}" files; load it there instead.`);
  }
  const k = (name, dflt) => {
    const v = md.get(`${ARCH}.${name}`);
    return v === undefined ? dflt : v;
  };
  const cfg = {
    nLayer: k('block_count'),
    nEmbd: k('embedding_length'),
    nFF: k('feed_forward_length'),
    nHead: k('attention.head_count'),
    headDim: k('attention.key_length'),
    patchSize: k('vision.patch_size'),
    imageSize: k('vision.image_size'),
    inChannels: k('vision.in_channels', 3),
    gaussianChannels: k('vision.gaussian_channels'),
    shDegree: k('sh_degree', 1),
    shResidual: !!k('sh_residual', false),
    use2dgs: !!k('use_2dgs', false),
    lnEps: k('attention.layer_norm_epsilon', 1e-5),
    scaleMin: k('scale_min_act', 1e-4),
    scaleMax: k('scale_max_act', 0.02),
  };

  // The same two invariants the C++ checks before touching any memory. Both
  // would otherwise surface much later as a shape mismatch inside a kernel.
  if (!(cfg.patchSize > 0) || !(cfg.imageSize > 0) ||
      cfg.imageSize % cfg.patchSize !== 0) {
    throw new Error(
      `image_size (${cfg.imageSize}) must be a positive multiple of ` +
      `patch_size (${cfg.patchSize})`);
  }
  if (cfg.nHead * cfg.headDim !== cfg.nEmbd) {
    throw new Error(
      `head_count * key_length = ${cfg.nHead * cfg.headDim} but ` +
      `embedding_length is ${cfg.nEmbd}; they must agree`);
  }

  const g = cfg.imageSize / cfg.patchSize;
  cfg.tokensPerView = g * g;
  cfg.patchesPerSide = g;
  return cfg;
}

