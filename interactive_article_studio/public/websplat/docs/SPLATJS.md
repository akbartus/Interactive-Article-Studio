# Splat.js vs the WebSplat trainer — what I found, and what I took

Three questions were asked: how does Splat.js implement training, can any of it be
copied, and is it faster. Taking them in reverse order, because the last one changes
what the answer to the second one should be.

## Is it faster?

**I could not measure it, and I want to be plain about that.** There is no GPU in the
environment I am working in, so neither trainer can be run, let alone raced. Anyone who
tells you a number here without running both on one machine is guessing.

What I can do is compare architectures and read the published figures.

### What Splat.js publishes

Splat.js reports **26.30 dB novel-view PSNR on the Tanks & Temples *Truck* scene** —
251 photographs at native 979 px, 2 M Gaussians, degree-3 SH, 250 k cycles, roughly
55 minutes in one Chrome tab on a desktop NVIDIA GPU. It also reports **25.49 dB from a
ten-minute, 40 k-cycle run**. The protocol is the standard one (every 8th photo held
out), and its own table places the 250 k figure above 3DGS-MCMC (26.11 dB) and just
below Student Splatting & Scooping (26.41 dB).

Those are credible numbers, and the repository is set up to reproduce them
(`?eval` in the app, `npm run test:quality` gates in headless Chrome). But they are
*its* numbers on *its* machine. WebSplat publishes none, so there is nothing to
compare against.

**If you want a real answer, this is the experiment:** run both on the same photo set,
same resolution, same held-out-every-8th split, same wall-clock budget, on your machine.
Anything less is architecture-gazing.

### What architecture-gazing does tell us

The two trainers are far more alike than I expected. Both are WebGPU tiled 3DGS with:
a projection pass, tile binning, a GPU radix/counting sort, tiled forward rasterisation,
an analytic backward pass with atomic gradient accumulation, spherical harmonics, and
Adam. WebSplat additionally carries a CPU fallback backend, which Splat.js does not.

So this is not "a real trainer versus a toy". It is two mature implementations that
made different choices in a handful of specific places. I found four that matter, and
two of them are concrete enough to act on.

---

## Finding 1 — the binning radius is opacity-blind  *(applied in 1.2.4)*

This is the one I would chase first.

Both trainers discard a pixel's contribution once its alpha falls below **1/255**.
WebSplat does it in the render loop (`if (alpha < 1.0/255.0) { continue; }`, four
places); Splat.js uses the same 0.0039 as its `A_MIN`.

The difference is *when* they use that threshold. WebSplat computes a splat's tile
footprint as a fixed **3σ**:

```wgsl
let radius = ceil(3.0*sqrt(lambda));      // worker.js, PREPROCESS_WGSL
```

Splat.js sizes the footprint from the alpha threshold instead — bin only where the
splat can still exceed 1/255:

```wgsl
let eMax = min(E_CUT, log(max(opa * comp / A_MIN, 1.0001)));
let rad  = min(sqrt(2.0 * eMax) * sqrt(mid + disc), RADCL * cam.size.x);
```

For an opaque splat these agree *exactly* — `log(1/0.0039) = 5.55`, capped at
`E_CUT = 4.5`, gives `sqrt(9) = 3.0σ`. The saving is entirely at the faint end:

| splat opacity | Splat.js radius | WebSplat | tile area |
|---|---|---|---|
| ≥ 0.5 | 3.00 σ | 3.00 σ | 100% |
| 0.2 | 2.81 σ | 3.00 σ | 87% |
| 0.1 | 2.55 σ | 3.00 σ | **72%** |
| 0.05 | 2.26 σ | 3.00 σ | **57%** |
| 0.02 | 1.81 σ | 3.00 σ | **36%** |
| 0.01 | 1.37 σ | 3.00 σ | **21%** |

Every tile a faint splat is binned into costs a (key, id) entry to generate, a slot in
the radix sort, and a per-pixel conic evaluation in both forward and backward — all of
it thrown away at the `alpha < 1/255` test. Splats are initialised at opacity 0.1 in
WebSplat (`initOpacity = 0.1`), and MCMC-style training deliberately keeps a large
low-opacity population alive, so this is not a rare corner: it is most of the
population for much of the run.

**Applied in 1.2.4.** This was held back at first because `radius` also feeds
`addDensifyStats` → `maxRadius`, which drives pruning. Shrinking it would quietly alter
which splats got deleted. Since 1.2.1 size control only ever *splits*, so a
smaller radius on a faint splat can at worst make it less likely to be split —
and that is the right direction. The formula is exact at the 1/255 alpha
threshold, so the rendered image is bit-identical; only the work is smaller.
`tests/radius.test.js` pins the exactness, the unchanged behaviour for opaque
splats, and that the GPU kernel and both CPU rasterisers agree.

## Finding 2 — dilation without compensation (a quality difference)

WebSplat dilates the 2D covariance by 0.3 px before inverting it:

```wgsl
c11 += DILATE; c22 += DILATE;             // DILATE = 0.3
```

so that a splat smaller than a pixel still covers one. That is standard. What is
missing is the other half of Mip-Splatting: **dilation adds energy, and the opacity has
to be scaled down to compensate.** Splat.js does both:

```wgsl
let comp = sqrt(max(detV / detVd, 0.0));  // det(raw) / det(dilated)
if (opa * comp < A_MIN) { return; }
```

Without `comp`, every splat is slightly more opaque than its covariance justifies, and
the error is largest exactly where the dilation is largest relative to the splat — fine
detail, thin structure, anything near sub-pixel. That is a systematic bias, not noise:
it does not average out over iterations, and it is the kind of thing that shows up as
detail looking soft or over-thick rather than as an obvious failure.

I have **not** applied this either, and here the reason is stronger. Splat.js
differentiates through `comp` — there is a full gradient block for it in the covariance
backward. Adding the forward factor without the matching gradient would leave forward
and backward inconsistent, which is worse than not having it: the optimiser would be
descending a loss that is not the one being rendered. WebSplat has **four** backward
shader variants (`BACKWARD_WGSL`, `BACKWARD_TILED_WGSL`, `BACKWARD_TILED_FP_WGSL`,
`BACKWARD_SM_WGSL`) plus a CPU backward, and all of them would need the same change,
verified by finite-difference gradcheck on a GPU. Doing that blind is how you end up
with a trainer that runs and silently learns the wrong thing.

Splat.js ships a gradcheck harness (`src/gs/gradcheck.js`) for exactly this. If you
want this change, that is the order: port the gradcheck first, confirm it passes on the
*current* code, then add `comp` to forward and backward together and confirm it still
passes.

## Finding 3 — tile-shared gradient accumulation

Splat.js accumulates gradients in workgroup-shared memory per tile before flushing to
global atomics, rather than hitting contended global atomics per pixel. Their note says
it was built for Apple TBDR GPUs, where contended global atomics are ruinous, but
measured **+11% iterations/sec on desktop NVIDIA too**, so it is on by default
everywhere.

WebSplat already has something in this family — `BACKWARD_TILED_WGSL` and a
fixed-point variant `BACKWARD_TILED_FP_WGSL` — so this may already be covered. Worth
comparing directly if you go looking for throughput.

Their note also records a dead end worth not repeating: subgroup-aggregated atomics are
**off** in Splat.js, because Tint only permits subgroup builtins in fully-uniform
control flow, the unconditional version TDR-crashed training, and the gated version
fails validation.

## Finding 4 — a silent capacity bug they hit, worth checking for

From `trainer.js`:

> the (key,id) entry budget scales with an explicit splat ceiling — the fixed 12M cap
> silently dropped tiles at 800k splats (fast iterations, collapsing PSNR)

The failure signature is worth memorising: **iterations get faster while quality gets
worse.** If WebSplat has a fixed entry cap anywhere in its binning, it has the same
trap. Dropped tile entries do not error; they just stop being rendered.

---

## What I did copy: the 360 rig

Given the above, porting the trainer was the wrong move — it is two mature systems with
different buffer layouts and gradient conventions, and the valuable differences are
precisely the ones I cannot validate without a GPU.

What I *could* take cleanly is the piece that serves your 360 goal directly, and it is a
good piece: `src/io/pano.js`, the equirectangular → cubemap slicer. It is self-contained
geometry, it is testable headlessly, and it is exactly what "training 360 gaussian
splats" needs. See `docs/STAGES.md`.

Two corrections were needed on the way in. Splat.js's own comment labels the face
rotations `+z, +x, -z, -x, up (-y), down (+y)`, but computing each face's viewing
direction (the third column of its rig→face matrix) gives `+y` then `−y` for indices 4
and 5 — down then up. Harmless upstream, where faces are never named; here the labels
end up in filenames, so they are swapped and the derivation is written down. And the
100° default gives **11.1%** double coverage of the equator (four faces × 100° over
360°), not the ~15% I first assumed — 10° at each of the four seams, which is the
number the test now pins.


---

## Why Splat.js reaches millions of splats and WebSplat stopped at 40k

This turned out to have almost nothing to do with the trainers, which is why it
is worth writing down separately.

**WebSplat had no architectural cap.** The GPU tile sort measures its own
entry count on-device with a prefix sum and allocates from the result
(`_ensureInst(M)`), so it has no fixed budget to overflow — better, in fact,
than Splat.js's `maxSplats * 24` heuristic. Parameter buffers grow in
8192-splat chunks. The CPU-binning fallback reallocates when it overflows.
Nothing there breaks at a million splats.

What limited it was two unrelated ceilings stacked on top:

1. **The budget slider ran 6,000 to 40,000.** That is `densifyTargetCount`, and
   40k was simply where the input element stopped.
2. **`maxGaussians` was pinned at 400,000** in `js/worker.js` and never sent from
   the UI, so it could not be raised from the app at all.

Note that `densifyTargetCount` is not a hard cap — passing it only switches the
growth rate from 15% to 5% of the population per densify pass. The hard stop is
`maxGaussians`, at line 4030: `... && this.model.count < this.maxGaussians`.

Splat.js by contrast sizes its cap from the run:

```js
this.cap = Math.min(
  Math.max(Math.floor(gaussians.n * (this.opts.capMult ?? 4)), gaussians.n),
  this.opts.maxSplats ?? 600000);
```

— a 4× multiple of the seed, and its app auto-sizes `maxSplats` from the cycle
budget and the device, reaching 2M for the Truck benchmark and 4M for the Bar.

Both ceilings are lifted in 1.1.0: the slider is exponential from 5,000 to
2,000,000, and `maxGaussians` follows the target at the same 4× headroom.

**One thing this does not change.** WebSplat grows by classic adaptive
density control — clone or split where the view-space gradient is high, prune
low opacity — with a percentile floor (`minDensifyFrac`) that forces at least
the top 15% to densify while below target. It already relocates pruned splats
onto high-gradient donors, which is the MCMC-flavoured part. What it does not
do is Splat.js's *deterministic* growth to a target regardless of gradient. In
practice the percentile floor compounds fast enough (1.15^n over the
densification window) that reaching a large target should not be the problem;
if a run still stalls well below its budget after this change, that is the next
thing to look at, and the schedule log now prints the target and ceiling so a
stall is visible rather than assumed.

---

## Finding 5 — size control: delete versus split  *(applied in 1.2.1)*

WebSplat' density control had a rule the reference 3DGS also has: past a
size limit, split; past 2.5× the limit, **delete**. Splat.js has no size-based
removal at all — `refine()` classifies only by opacity (dead < 0.02, donor
> 0.4), relocates the dead onto donors, and grows by *splitting the biggest
well-supported splats*, footprint conserved. Nothing is ever deleted for being
large.

The difference is invisible when size control has been on from the start and
nothing gets very big. It is catastrophic when size control switches on
abruptly: everything that grew during the warm-up goes at once, and what goes
is precisely the large, well-supported gaussians carrying the background.
WebSplat now splits instead — the population only ever moves.

## Finding 6 — no opacity reset  *(not applied)*

Splat.js has no opacity reset. Floaters are removed by an L1 opacity
regulariser (`opacityReg` 0.01, "matches standard 3DGS-MCMC") plus the
relocation of anything that drops below 0.02. WebSplat keeps the reference's
periodic reset to 0.01, which is why its loss trace jumps every
`opacityResetInterval` iterations and recovers.

Dropping the reset is attractive — no spikes, no vulnerable window — but it
only works *with* the regulariser, and that is a gradient term on opacity that
has to be added identically to the readback optimiser path and the
GPU-resident one, then gradchecked. The 1.2.1 change of not restructuring on
the reset pass removes most of the damage; the reset itself stays until that
can be validated on hardware.

---

# Part 2 — the camera solver

Measured, not inferred: both SIFT front ends run on the **same 48 cube faces**
of the 360 demo (512 px, 100°, 1128 pairs), scored with **WebSplat' own**
`verifyPair`, so only the descriptor changes.

| | feat/img | candidate pairs | **verified** | raw matches consistent | detect | match |
|---|---|---|---|---|---|---|
| WebSplat SIFT (before) | 881 | 923 | 359 | 51% | 38 s | 147 s |
| WebSplat + RootSIFT | 881 | 869 | **371** | **59%** | 38 s | 149 s |
| Splat.js RootSIFT | 492 | 347 | 298 | **89%** | 16 s | 83 s |

Read it carefully. WebSplat finds **more** verified pairs (371 vs 298) —
more features, so more of the graph is covered. Splat.js's matches are far
**cleaner** (89% vs 59%) from half as many features, and its whole front end
is ~2× faster. Neither is simply better: one favours coverage, the other
precision. For incremental SfM, coverage builds the graph and precision keeps
RANSAC cheap and poses accurate.

The comparison is not perfectly matched — WebSplat ran at `threshold 0.02,
levels 4`, Splat.js at its own default peak threshold with no spatial
spreading. Treat the feature counts as "as each is normally configured", not
as a controlled ablation.

## Applied — RootSIFT  *(1.3.4)*

The two descriptor pipelines were **identical** through L2 → clamp 0.2 → L2.
Splat.js adds one step: divide by the L1 norm, take the square root
(Arandjelovic & Zisserman 2012; COLMAP's `L1_ROOT` default). Euclidean
distance between the results is then the Hellinger distance between the
original histograms, which is much less dominated by a few large bins — so the
ratio test discriminates better on repetitive texture, which is exactly what a
room full of brick and floor tiles is.

Four lines. End to end on the 360 demo: **41/48 cameras → 48/48**, 5,072 →
6,129 points.

## Not applied, in order of value

1. **Focal search.** Splat.js does not ask the user for a field of view: it
   tries a grid of focal candidates, runs the whole reconstruction at each,
   and keeps the one that registers the most cameras (tie-broken on
   reprojection error). WebSplat has a slider that defaults to 60°, and a
   user who uploads 100° cube faces gets a 2× focal error and almost nothing
   registers — which is precisely the bug reported against 1.3.2. Splat.js
   also has an explicit escape for this case: *"sliced cubemap faces know f
   exactly … the search only sweeps photo-like FOVs (0.78–1.56× maxDim), which
   a 100-degree face (0.42×) sits far outside of."* They hit it too.
   1.3.3 patched the symptom (read the manifest, widen the slider); the search
   would remove the failure mode.

2. **Tracks from raw matches, not verified pairs.** WebSplat builds its
   track graph only from pairs that survive geometric verification, so when
   verification fails the graph collapses to nothing — 2 of 36 cameras.
   Splat.js builds tracks from raw mutual matches and filters later by
   reprojection: *"This keeps tracks connected on low-parallax video-style
   input where per-pair essential matrices are ill-conditioned."* This is an
   architectural change to `computeFeaturesAndMatches`, and it is what makes a
   solver degrade instead of collapse.

3. **Subpixel scale-space localisation and two orientations per keypoint.**
   Most of the remaining 59% → 89% gap. Splat.js interpolates the DoG extremum
   in 3D (x, y, scale) and emits up to two orientations per keypoint, as
   COLMAP does. Contained work inside the detector.

4. **GLOMAP-style global initialisation** (`src/sfm/global.js`): solve all
   rotations at once by rotation averaging, then all positions from pairwise
   translation directions, then bundle-adjust. Their note on why —
   incremental growth *"locks into whatever basin early drift selects — the
   'dives into the ground' failure class"* — describes a real failure mode.
   The largest of the four by far.


---

# Part 3 — the training loop, audited end to end

Asked, in effect: "does this train correctly, and would Splat.js's methods make
it train better?" This time the whole loop was read against the reference
recipe (Kerbl et al. 2023, the official `gaussian-splatting` code) rather than
spot-checked. Splat.js is compared alongside because it publishes a benchmark
above that reference.

## What matches the reference — and does not need touching

| | Reference | WebSplat | Splat.js |
|---|---|---|---|
| Loss | 0.8·L1 + 0.2·(1−SSIM) | same, λ 0.2 | same, λ 0.2 |
| Position LR | 1.6e-4·extent → 1.6e-6, exp decay | same | 3e-4·r → 1%, decay to 75% of horizon |
| Scale / rotation LR | 5e-3 / 1e-3 | same | — |
| Colour / SH LR | 2.5e-3 / ÷20 | same | — |
| Opacity LR | 0.05 | same | — |
| Adam | β 0.9/0.999, ε 1e-15 | same | same |
| Split-vs-clone threshold | 0.01·extent | same (`percentDense`) | n/a (no gradient) |
| Opacity reset | every 3000 | same | **none** (L1 regulariser instead) |
| Prune opacity | < 0.005 | same | relocate below 0.02 |

The optimiser and learning rates are the reference's, exactly. Nothing here
explains poor results.

## What does not match — two findings, one large

### 1. The densification statistic was not the reference's  *(fixed in 1.4.4)*

The reference densifies where the **L2 norm of a splat's per-view net
screen-space gradient** — the gradient w.r.t. its projected mean, pixel
contributions summed first, then measured, in NDC units — exceeds **2×10⁻⁴**.

WebSplat accumulated `|gu| + |gv|` **per pixel, inside the raster loop**:

```wgsl
acc(i, GA.screen, abs(gu) + abs(gv));   // inside the per-pixel loop
```

The sum of absolutes is always ≥ the absolute sum, and it grows with the
number of pixels covered. So it rewards *large* splats whether or not they are
wrong: a big, well-fitted wall gaussian whose per-pixel gradients point every
which way and cancel has a net gradient near zero — the reference leaves it
alone — but a large sum of absolutes, so it gets split. That is the mechanism
behind "splits outnumber clones 17:1" on interiors, and it also means the
threshold slider was in units that cannot be compared to the paper's.

Both `g_u` and `g_v` — the net accumulators the reference statistic is built
from — were already being summed. The fix is to form `‖(g_u, g_v)‖ · W/2`
*after* the loop, on the GPU (gradproj) and the CPU backward alike, and to
set the threshold to the reference's 2×10⁻⁴. The legacy statistic remains
selectable for a same-scene comparison.

### 2. The default iteration count was a preview setting  *(fixed in 1.4.4)*

The reference trains for **30,000 iterations** with densification over the
first 15,000; every published quality figure is at that count, and this
trainer's schedule is expressed as fractions of the total. The default was
5,000, with densification stopping at 2,500 — on a real scene the model has
barely finished growing. The 40.5 dB result on the synthetic room does not
contradict this: a rendered room is far easier than a photographed one.
Default is now 30,000 on desktop (5,000 stays on phones). At the reported
139 it/s that is under four minutes.

## Splat.js's methods, and whether to port them

Ranked by expected effect on quality, with an honest note on risk.

1. **The two fixes above** were the reference's own recipe, not Splat.js's,
   and are applied. Everything below is on top of a now-correct baseline.

2. **Scale floor** (`minScale` 1e-4·r) *(applied in 1.5.0, always on)*. Splat.js's note: *"capacity converts
   to real sharpness now (truck 52k → 235k splats = +0.84 dB holdout); the
   old timid 0.05 predates the floor fix, when extra splats bought nothing."*
   A one-line clamp in the optimiser step, and the single most credible
   quality gain left. Not yet applied only because the two changes above
   should be evaluated first; it is the next thing.

3. **No opacity reset + L1 opacity regulariser** (λ 0.01) *(applied in 1.5.0 as the \"Regulariser\" opacity control)*. Removes the loss
   spikes and the fragile post-reset window entirely. Needs a gradient term in
   both the readback and GPU-resident paths, gradchecked on a GPU. Still the
   right thing to do, still not something to do blind.

4. **Gradient-free growth** *(applied in 1.5.0 as the \"MCMC\" density policy)* (donors by opacity and size, random jitter, no
   densification statistic at all). This is the MCMC-style recipe and it is
   what Splat.js benchmarks with. It would replace, not fix, the densifier —
   a larger change, and only worth it if the reference statistic does not
   deliver.

5. **Per-image exposure** and **Mip-Splatting opacity compensation** — both
   real, both need gradient work, both documented earlier.

## What I would do next, in order

Run one real scene under 1.4.4 defaults (reference signal, 2×10⁻⁴, 30k, Classic).
If it looks right: apply the scale floor. If splits still dominate clones on
interiors: try Bounded. If the loss spikes at each reset are visible in the
result: that is the case for the regulariser. Each is one variable at a time,
which is the thing this project has not yet had.


---

## Licence

Splat.js is MIT © Stratum1 GmbH; the full text is in `docs/LICENSES.md`. The ported
slicer carries its attribution in `js/pano360.js`.
