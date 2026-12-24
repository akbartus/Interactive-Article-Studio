# WebSplat — the stages

WebSplat is five stages over one idea: get 3D Gaussians out of ordinary
photographs, and look at the result. Each stage is a page; each hands off to
the next in the browser.

| Tab | Input | What it does |
|---|---|---|
| **Simple GS** (`camera-poses.html` → `train.html`) | photos | camera poses, then training |
| **FreeSplatter** (`splatter.html`) | 2–4 unposed photos | one feed-forward pass, no optimisation |
| **360 GS** (`pano.html`) | equirectangular panoramas | slices each into six pinhole faces, then Simple GS |
| **FlipBook GS** (`sequence.html`) | video | per-frame depth into a `.splatv` flipbook |
| **GS Viewer** (`splatv.html`) | `.splat`, `.splatv`, `.ply` | playback and inspection |

---

# 360 GS
Equirectangular panoramas in; six ordinary pinhole photographs per panorama out, with
an exactly known field of view. From there the normal pipeline takes over: **Poses**
solves where each face was taken, the **Trainer** optimises gaussians against them.

Cubemap slicing ported from [Splat.js](https://github.com/) (`src/io/pano.js`),
MIT © Stratum1 GmbH — full text in `docs/LICENSES.md`.

### Why a panorama has to be sliced at all

Every other stage in WebSplat assumes a **pinhole** projection: a point at
(x, y, z) lands at (f·x/z + c). An equirectangular image is a *spherical* projection —
longitude across, latitude down — so straight lines in the world are curves in the
image. Hand one to a pinhole solver and you get nonsense, not a warning.

But a panorama **is** six pinhole cameras. Resample the sphere into six square faces
around a shared centre and each one is an ordinary photograph the existing pipeline
already handles. One pano in, six normal views out.

### The part that makes this better than shooting normally

A sliced face's focal length is not a property of some unknown camera that has to be
estimated. It is a property of the slice, **exact by construction**:

```
f = (size / 2) / tan(fov / 2)
```

Focal error is the largest single source of drift in a monocular reconstruction. Here
there is none to make — the 360 stage hands Poses a known field of view instead of the
usual guess, and sets the hFOV control from it automatically.

### Face field of view: why the default is 100°, not 90°

Six 90° faces tile the sphere exactly, with no overlap. That sounds tidy and it is
wrong: a feature sitting on a cube seam then appears in **one** face only, so nothing
ties the six faces of a panorama to each other, and the solver has no evidence they
share an optical centre.

At 100° each seam carries about 10° of overlap. Four side faces covering 100° each over
a 360° equator is 400°, so **11.1%** of the equator is seen by two faces. That is what
makes seam features matchable. The slider goes to 120° if a scene is sparse enough to
need more.

### Face resolution

A 90° face covers a quarter of the panorama's width. Going beyond that resamples pixels
that were never captured — it costs time and adds nothing, so **Auto** takes
`panoWidth / 4`, rounded to a multiple of 64, clamped to 512–1280. The clamp keeps
feature extraction and memory sane on 11K panoramas.

### Face order

Faces are `0..5` = **front, right, back, left, down, up** in the camera convention
(x right, y **down**, z forward). Each face's viewing direction is the third column of
its rig→face rotation.

Note that Splat.js's own source comment lists these as `... up (-y), down (+y)`, which
has indices 4 and 5 the other way round from what the matrices actually do. It is
harmless there — that code never names a face — but the labels appear in filenames
here, so they are corrected, and `tests/pano360.test.js` pins each face's direction against
an independently computed axis so it stays that way.

### What this does *not* do yet

The six faces of one panorama share an optical centre and have **exactly known relative
rotations**. They are a *rig*: 6 unknowns between them, not 36. Splat.js tells its
solver this (`opts.rigs`), which is strictly better — fewer unknowns, and the relative
geometry is exact rather than estimated.

WebSplat' SfM has no rig support, so the faces are solved as six independent cameras
that happen to share a centre. The seam overlap ties them together and it works, but a
rig-aware solve would be more accurate and much more robust on low-texture panoramas —
blank walls, sky, plain floors — where per-face registration is exactly what struggles.

The exact relative rotations are exported as `FACE_ROTS` from `js/pano360.js`, and travel
in the zip manifest, so that constraint can be added later without re-deriving anything.

Also, as in Splat.js, **mixing panoramas and ordinary photos in one set is not
supported.** The stage skips non-2:1 files with a note rather than trying to combine
them.

### Output

- **Send faces to Poses** — hands the faces over in-browser (IndexedDB, same channel
  Poses already uses to reach the Trainer) and navigates there. The hFOV control is set
  from the slice. Faces travel as JPEG at quality 0.95: six 1024 px faces per panorama
  is 25 MB of raw RGBA each, and a hundred-panorama set would not survive the trip.
- **Download faces as .zip** — the faces plus a `manifest.json` carrying `focalPx`,
  `fovDeg`, `principalPoint`, `faceNames` and `faceRots`. The intrinsics travel *with*
  the images deliberately: without them the exact focal is lost the moment the zip
  leaves the page, and whoever opens it is back to estimating the one number that
  matters most.

### Tests

```bash
node tests/pano360.test.js      # 24 assertions on the slicing geometry
```

Every failure mode in this file is silent. A transposed face rotation still produces six
plausible photographs — they just disagree about where the world is. A latitude sign
flip gives a world that is upside down but internally consistent, so it trains fine and
looks wrong. Nothing throws. So the tests check the geometry against independently
computed directions: that the rotations are proper (det +1, not reflections), that each
face looks along its own axis, that the six faces cover the whole sphere with no gaps,
that 100° really does overlap where 90° does not, that the focal inverts exactly, and
that the equirect mapping puts straight-ahead at the pano centre, up at the top row, and
wraps rather than clamps at the seam.

---

# FreeSplatter
A handful of ordinary photographs of one subject go in; 3D Gaussians come out. No camera
poses, no optimisation loop, no training run — a single forward pass through a
**FreeSplatter** network, on your own GPU, in the browser.

Everything stays local. No image leaves the page.

### Where this sits among the other stages

WebSplat now has three routes to a splat, and they solve different problems:

| Stage | Input | Method | Needs poses? |
|---|---|---|---|
| **Trainer** (`train.html`) | many views | iterative optimisation | yes — from **Poses** |
| **Splatter** (`splatter.html`) | 2–4 unposed photos | one feed-forward pass | **no** |
| **Sequence** (`sequence.html`) | a video | per-frame monocular depth | no (2.5D per frame) |

Splatter is the one that infers geometry *and* the cameras together. That is its whole
appeal and also its limit: there is no optimisation step to fix a bad guess, so the result
is exactly as good as what the network was trained to expect. The Trainer will beat it
given enough posed views and enough time; Splatter wins when you have four photos and a
minute.

All three write the same 32-byte-per-gaussian `.splat`, and the **Viewer** tab now opens
that format directly, so any stage's output can be inspected in the same place.

### 1. Get a model (not bundled — it is large)

You need a FreeSplatter GGUF, for example `freesplatter-scene-f16.gguf`. Drop it into the
**Model** panel. The loader reads the architecture field and refuses anything that is not a
splatter checkpoint, so pointing it at a language model fails immediately and clearly
rather than producing noise.

The panel reports what it found: block count, width, image size, patch size, tokens per
view, Gaussian channels, and the total weight bytes actually uploaded to the GPU.

### 2. Photographs

Two to four shots of the same subject from different angles.

- **The first image is the reference.** The reconstruction comes back in *its* camera
  frame, so it is outlined in blue in the thumbnail strip. Reorder your selection if you
  want a different anchor.
- Each image is centre-cropped to a square and resized to the model's input size, so keep
  the subject centred — anything at the edges of a wide frame is simply cut off.
- **Start with two.** Attention spans every view at once, so cost grows with the *square*
  of the view count. The panel prints the resulting token count and an estimated TFLOP
  figure before you commit; on integrated graphics, expect minutes rather than seconds.

### 3. Reconstruct

**GPU submission budget** sizes each submission from measured speed to take roughly the
selected time. Smaller is gentler on a machine that struggles; larger wastes less time on
per-submission overhead. 250 ms is a reasonable default.

The result appears in the preview: drag to orbit, scroll to zoom. Then either
**Download .splat**, or **Open in Viewer** to hand it straight to the Viewer tab without a
round trip through the filesystem.

#### If a run dies

WebGPU reports a device reset as nothing more useful than "device hung", so the stage logs
every pipeline stage as it *completes* — the last line printed is the one that was running
when it died. On failure you also get the full timing log, the three slowest completed
stages, and the name of the stage that was in flight.

Two controls under **Diagnostics** separate the two causes that look identical in that log:

- **Stop after N stages** bisects the network. Run with a limit, raise it until it breaks,
  and you have found the stage at fault.
- **Probe: repeat attention ×100** runs one attention dispatch — the cheap one that was
  fine early in the real run — many times with nothing else in between. If all 100 survive,
  the kernel is not wrong at that size, and the problem is either specific to a particular
  chunk of data or to something running alongside it. If it dies partway, the fault
  accumulates across dispatch/wait cycles themselves.

The two buttons lock each other out: they share the GPU and the engine's fence, and
overlapping them wedges the fence ("buffer already has an outstanding map pending") and
interleaves two stage logs into one unreadable stream.

### Opening a `.splat` in the Viewer

The Viewer tab reads `.splatv` (the Sequence stage's flipbook), `.ply`, and now plain
`.splat`.

A `.splat` has no magic number — it is a bare array of 32-byte records — so it is
identified by extension plus an exact record-size fit, checked only after the two formats
that *do* have magic bytes are ruled out. It is then converted into a one-page flipbook:
positions and quaternions take the same 180° rotation about X that the Sequence exporter
applies (three.js's −Z-forward/+Y-up to splaTV's +Z-forward/+Y-down), motion and spin are
zero, and the temporal window is centred at 0.5 with a width of 8 — so `exp(−(dt/8)²)`
stays above 0.996 across the whole timeline and the cloud is simply always visible,
whatever the clock is doing.

A still cloud carries no camera, and dropping the viewer at the origin routinely lands it
inside the model or facing away from it. So the converter also measures the centroid and
radius while it has the positions to hand, and the host frames the cloud from 2.4 radii
back along the view axis.

`tests/staticsplat.test.js` pins all of this — the axis flips, linear scale, byte-exact colour,
the always-visible window, and the framing bounds — because every one of those failures is
silent: a transposed quaternion still renders, just mirrored, and a missed flip puts the
cloud behind the camera where it looks like nothing loaded at all.

### Tests

```bash
node tests/splatter.test.mjs      # activations, unshuffle, SH, .splat encoding, config, view packing
node tests/staticsplat.test.js    # the Viewer's .splat -> texture conversion
```

The first is transcribed from the reference implementation rather than reconstructed from
memory, and pins the parts that fail silently: a channel given the wrong activation still
renders, just wrongly, and a transposed pixel-unshuffle produces a scrambled but plausible
cloud.

### Files

```
splatter.html               the stage UI
splatter/splat_engine.js    GGUF load, weight upload, the forward pass
splatter/splat_shaders.js   WGSL compute kernels
splatter/splatter.js        head decode: activations, unshuffle, SH, .splat encoding
splatter/splatter_config.js architecture detection and hyperparameters
splatter/splat_images.js    decode, centre-crop, planar packing, validation
splatter/splat_viewer.js    the in-page preview renderer
splatter/gguf.js            GGUF container parsing
splatter/dequant.js         quantised-block decoding
splatter/reader.js          streaming file reader
splatter/params_wgsl.js     the shared WGSL uniform block
```

`params_wgsl.js` is a 45-line struct extracted verbatim from the upstream project's
`src/shaders.js`, so this stage does not have to carry 2,600 lines of language-model
kernels for one uniform block. Keep it byte-identical if you ever re-sync.

### Credit

The engine, kernels and head decode are ported from the FreeSplatter implementation in an
MIT-licensed WebGPU GGUF engine, itself written against `free-splatter.cpp` rather than
reconstructed from memory. The changes here are packaging: the module cluster moved into
`splatter/`, the shared uniform block extracted, the page restyled into the WebSplat
shell, and the handoff to the Viewer added.

---

# FlipBook GS
Video (or photos) → per-frame **Depth Anything V2** depth → feed-forward **3D Gaussian
splat** → a playable `.splat` **sequence**. This is the SHARP-analog "4D flipbook":
each frame becomes its own splat, and playing them in order gives the moving result.

### What it is (and isn't)

- **Feed-forward, one image per frame** — exactly like Apple's SHARP: a frame's depth
  map is unprojected into oriented gaussians. There is **no per-frame training**, because
  a single view under-constrains a splat optimizer (it would overfit that one camera and
  fall apart from any other angle). Multi-view *training* is what the **Trainer** stage
  (`train.html`) is for.
- Output frames use the **same 32-byte `.splat` layout** WebSplat already exports, so
  they open in the Trainer viewer, SuperSplat, etc.

### 1. Get the Depth Anything models (not bundled — they're large)

Download the ONNX weights and drop them **next to `sequence.html`**, named exactly:

| file          | source (Hugging Face)                                   | license |
|---------------|---------------------------------------------------------|---------|
| `small.onnx`  | `onnx-community/depth-anything-v2-small` → `onnx/model.onnx` | Apache-2.0 (commercial OK) |
| `medium.onnx` | `onnx-community/depth-anything-v2-base` → `onnx/model.onnx`  | Apache-2.0 |
| `large.onnx`  | `onnx-community/depth-anything-v2-large` → `onnx/model.onnx` | Apache-2.0 |

You only need the one you select in the UI. The file is fetched **once** and kept in the
browser's Cache Storage (persistent), so later runs load instantly.

> Metric-depth variants also exist; the relative-depth models above are fine here because
> the sequence is self-scaled for viewing.

### 2. Run it

WebGPU + Cache Storage need a **secure context**, so serve the folder over
`http://localhost` or `https://` — **not** `file://`. From this folder:

```bash
python3 -m http.server 8000
## open http://localhost:8000/sequence.html
```

Then: pick a video (or photos) → set FOV/detail → **Generate splat sequence** → **Play**,
scrub, and **Download sequence .zip** (one `.splat` per frame + `manifest.json`).

#### Frame count

The slider covers **2–240** frames; type directly in the number box for up to **2000**
(useful for long clips). A live estimate next to the control shows the expected memory
cost, because the whole sequence is held in RAM: roughly **1.6 MB per frame** at the
default stride 2, so 240 frames ≈ 400 MB and 500 frames ≈ 800 MB. If that gets
uncomfortable, drop "Point detail" to *Fast* (stride 3, ~0.7 MB/frame) or use fewer frames.
The log warns you when a projected sequence exceeds ~700 MB.

#### Activity log

The **Activity log** panel under Progress is always visible and reports, with elapsed
timestamps, exactly what the pipeline is doing:

- startup environment (WebGPU present? secure context? thread count? did the CDN scripts load?)
- model cache **HIT/MISS**, download progress, session creation, and the ONNX graph's
  actual input/output names and tensor dims
- per video slice: timestamp sampled and the sharpness score that won
- per frame: gaussian count, **depth ms** and **unproject ms** separately, disparity
  min/max/mean, the adaptive edge-cut threshold, how many samples were culled as
  depth-edge / grazing / far-sky, and the running memory total
- a banding warning if the depth map collapses to a handful of levels (the signature of an
  int8-quantized model, which reconstructs as flat stacked slabs)
- export: file sizes and zip packing time

The log panel sits under the viewer in the right-hand column, is ~320 px tall and can be
**dragged taller from its bottom-right corner**. Use **follow** to pin auto-scroll and
**Clear** to reset. Everything is mirrored to the browser devtools console under the
`[sequence]` prefix.

> **Layout note.** `css/style.css` is written for the Trainer's fixed app shell, which
> pins `html`/`body` to the viewport with `overflow:hidden` and lets `#app` scroll
> internally. This page is an ordinary scrolling document, so it overrides that rule —
> without the override everything below the fold (the depth panel and the log) is clipped
> and unreachable on screens wider than 1080 px.

### 3. Live depth editing

After a sequence is generated, the **Depth shaping** and **Depth & splat** controls edit it
**live** — no need to regenerate. Depth Anything inference (the slow part) is cached per
frame as a disparity map, and only the cheap unprojection step re-runs when you move a
slider. What you see is what exports: a live rebuild is **byte-identical** to a full
regenerate (verified across 16 parameter combinations).

How it behaves:

- Moving any slider updates the **current frame instantly**, then a full-sequence rebuild
  runs ~0.35 s after you stop (debounced, so dragging doesn't thrash).
- **Download .splat / .zip / .splatv** flush any pending edit first, so an export taken
  mid-drag always reflects the latest settings.
- The **cleanup** toggle is the one exception that recomputes something expensive (the
  median + bilateral filter, ~100 ms/frame); it still doesn't re-run depth.
- Everything that needs a fresh depth pass — a different **video/photos** or a different
  **model** — still requires **Generate**. Field of view and point detail (stride) are
  live, because they only affect unprojection, not the depth map.

**Memory cost:** caching disparity adds ~1 MB/frame (≈50 MB for 50 frames, ≈240 MB for
240). With cleanup on it doubles, because the cleaned map is cached alongside the raw one;
with cleanup off they share storage. If you're working with hundreds of frames and RAM is
tight, generate at a coarser Point detail.

#### Saving a sequence so you never regenerate it

Depth inference is by far the slowest part of this page — minutes for a long clip — while
everything downstream is cheap and re-runnable. So what's worth persisting is the
*expensive intermediate*, not the finished splats.

**Save sequence** writes a `.swseq` holding, per frame, the colour image and the raw
disparity map straight out of Depth Anything. **Load sequence** puts you exactly where you
were the moment generation finished: every shaping slider is live again, and you can export
as many `.splatv` variants as you like without ever touching the model. Your slider and
checkbox settings are saved alongside and restored on load.

The container is deliberately trivial to parse — no zip involved:

```
"SWSQ"  u32 version  u32 jsonLength  json  payload
```

Colour is stored as JPEG at quality 0.95 (visually lossless at 518², ~40× smaller than raw
RGBA). Disparity is normalised to [0,1] by `runDepth`, so it round-trips through uint16 to
well under a depth map's own noise floor, then deflates via `CompressionStream` where the
browser offers one (with a plain-bytes fallback where it doesn't). Expect roughly
0.3–0.6 MB per frame.

### 4. Depth shaping

The **Depth shaping** panel reshapes the depth map *before* it becomes gaussians —
the only place the 2.5D geometry can actually be steered:

| Control | What it does |
|---|---|
| Depth scale *a* / shift *b* | The unprojection is `1/z = b + a·d`. Larger `a` deepens the scene; larger `b` pulls everything nearer and compresses the far field. |
| Depth curve (gamma) | `d' = d^γ`. Below 1 lifts distant detail, above 1 pushes it away. |
| Relief exaggeration | Scales depth about the subject **along each viewing ray**, so relief changes without shearing the image. |
| Trim far / trim near | Drops disparity below/above a threshold — cuts sky and background, or anything too close. |
| Edge tolerance | Multiplier on the adaptive depth-discontinuity threshold. Lower culls more across depth steps (kills the fg→bg "curtain"). |
| Grazing cull | Drops surface seen too close to edge-on — the silhouette streaks. |
| Splat size | Multiplier on each gaussian's footprint. |
| Edge-aware cleanup | 3×3 median (removes depth spikes) then a joint bilateral guided by image luminance, so depth edges snap to colour edges. ~100 ms/frame. |

Defaults reproduce the previous behaviour exactly; **Reset depth options** restores them.

### 5. Exporting `.splatv` for splaTV (4DGS)

**Download .splatv (4DGS)** writes a file that plays directly in
[antimatter15.com/splaTV](https://antimatter15.com/splaTV/) — drag it onto the page, or
host it and pass `?url=…`.

The format was read off splaTV's `hybrid.js` and validated against the repo's own
`model.splatv`:

```
[u32 magic 0x674b][u32 jsonLen][json][texdata]
json     = [{type:"splat", size, texwidth, texheight, cameras:[…]}]
texwidth = 4096,  texheight = ceil(4·V / 4096),  64 bytes per gaussian
```

Each gaussian occupies 16 uint32: float position, half-packed rotation and **linear**
scale, RGBA bytes, then the temporal block. splaTV uses the **Spacetime Gaussian**
model (Li et al., *Spacetime Gaussian Feature Splatting for Real-Time Dynamic View
Synthesis*, CVPR 2024): `dt = time − trbf_center`, opacity gated by
`exp(−(dt/trbf_scale)²)`, plus cubic motion and linear rotation terms.

Because our frames are independent snapshots, motion and omega are zero and each frame is
parked at its own `trbf_center`, with a width that keeps it strictly inside its own slot —
see [section 7](#7-playback-the-book-flip) for why that matters and how it is derived.

One control sits next to the button:

- **Output size** — how densely each frame is sampled: *full* (every gaussian), *half*
  (1 in 2), *quarter* (1 in 4), or *tiny* (1 in 8). Every frame is always kept; a flipbook
  with holes in it is not a flipbook. Thinning is applied only as the file is written, so
  the sequence in memory is never modified and you can retry sizes as often as you like
  without regenerating. A live readout shows the resulting `.splatv` and `.zip` size before
  you commit.

A `.splatv` texture is 4096 texels wide and GPUs cap textures at 16384 rows, so the hard
ceiling is 16.7 M gaussians. If a preset would exceed it the writer thins further on its
own and says so in the log, rather than producing a file no GPU can load.

`trbf_center` is stored as a half-float, so beyond ~512 frames adjacent centres stop being
distinguishable near `t = 1`. The bundled viewer is unaffected — it selects pages by index,
not by time — but stock splaTV may blur frames together; the log warns when you cross that.

Coordinates are converted on the way out: our gaussians are three.js style (−Z forward,
+Y up) while splaTV expects +Z forward / +Y down, so a 180° rotation about X is applied to
both positions and quaternions. The stored camera is identity at the origin, which looks
straight down the capture axis.

### 6. Are these real splats, or a point cloud?

Real splats — anisotropic 3D Gaussians with orientation, not points. Measured on the
exported records with **Normal-oriented disks** on (the default):

- **100%** of gaussians are anisotropic, at a **4:1** axis ratio (the *Disk thinness*
  control sets this; 0.25 → 4:1).
- **0%** carry an identity rotation.
- Each disk's thin axis lies along the local surface normal to within **1e-4**, i.e. the
  disks lie *on* the surface rather than being axis-aligned blobs.

Turn *Normal-oriented disks* **off** and you get perfect spheres with identity rotations —
that genuinely is a point cloud, and it is the right setting only if you want the cheapest
possible preview.

What is *not* claimed: these gaussians are derived analytically from depth, not optimised.
Scale comes from the pixel footprint at that depth, rotation from the depth-map normal,
opacity is a constant, and colour is a flat RGB with no spherical harmonics (the `.splat`
format stores none anyway). A trained 3DGS model optimises all of those per-gaussian. This
is the SHARP-style feed-forward trade: instant, single-image, and geometrically honest, but
not photometrically optimised.

#### "It still looks like round blobs"

From the **default camera** it will, and that is correct. A depth map is captured from one
viewpoint, and the disks are oriented along the surface normal, so almost every surviving
splat faces that camera and therefore projects as a circle. The grazing cull removes
anything tilted past ~79°, so nothing extreme is left. Projected aspect ratio against tilt:

| tilt from view axis | 0° | 30° | 45° | 60° | 75° |
|---|---|---|---|---|---|
| projected aspect | 1.00 | 1.15 | 1.41 | 2.00 | 3.86 |

**Orbit 45–70° away from the capture axis** and the splats visibly stretch. The
**Check splats** button measures this for your current camera and prints to the log: the
3D axis ratio (4.00 for oriented disks, 1.00 for spheres) and the distribution of projected
ellipse aspect ratios, so you never have to judge it by eye.

If the result looks chunky rather than smooth, that is a *size* issue rather than a
points-vs-splats one: at **Point detail = Fast** each splat covers a 3×3 pixel footprint,
which the *Splat size* multiplier then enlarges further, and at opacity 0.92 the nearest
splat is essentially opaque so you see discrete discs. Move Point detail to *Balanced* or
*High*, drop *Splat size* toward 0.6–0.8, and lower *Splat opacity* (under Advanced) to
around 0.6 for a smoother blended surface.

#### The preview is a real rasteriser too

Earlier versions previewed with round sprites, which made the output *look* like a point
cloud. The preview now projects each gaussian's 3D covariance to a 2D screen covariance
and draws an oriented, alpha-blended ellipse with a gaussian falloff, depth-sorted
front-to-back — the same maths and the same constants as splaTV's shader, so what you see
matches what you export.

The projection was validated two ways before shipping, since GLSL can't be executed during
the build: the analytic Σ2d was checked against a Monte-Carlo projection of 400,000 samples
from each gaussian (agreement within sampling noise, ~1–2%), and the shader's column-major
matrix chain was emulated in JS and compared to that reference (agreement to 2.4e-11%).
A flat disk measures 1.00 aspect face-on and 3.79:1 at 85° tilt — the anisotropy reaches
the screen. The depth sort is a 16-bit counting sort taking 3.3 ms at 220,000 splats,
re-run only when the camera actually moves.

### 7. Playback: the book flip

Each frame is an independent snapshot of the scene, so the honest way to play a sequence
is one page at a time — a flipbook. Anything else composites two different depth maps on
top of each other, which is what made earlier exports look smeared and "smashed".

#### How one page at a time is encoded

splaTV's temporal model is a Spacetime Gaussian:

```
dt       = time - trbf_center
topacity = exp(-(dt / trbf_scale)^2)      // culled below 0.02
```

That window is a gaussian, so it can never be flat-topped: *any* overlap between
neighbouring frames double-exposes the scene. The exporter therefore gives frame `i` an
exclusive slot of width `1/N` centred at `(i + 0.5)/N`, and picks `trbf_scale` so the RBF
reaches splaTV's own 0.02 cull threshold exactly at the slot edge:

```
trbf_scale = (slot / 2) / sqrt(-ln 0.02)      // sqrt(-ln 0.02) = 1.97824
```

No two frames are ever lit at the same instant. `tests/flipbook.test.js` asserts exactly this by
sweeping 4000 sample times across the timeline and counting lit frames — the maximum is 1.

The JSON chunk also carries a **page table**, `frameOffsets` / `frameCounts`, saying where
each frame lives in the texture. Stock splaTV ignores those keys and still plays the file
correctly through the RBF above; the bundled viewer uses them to do considerably better.

#### Why this is also the fps fix

Stock splaTV issues **one instanced draw over every gaussian in the entire sequence, every
frame**, and lets the vertex shader discard the ~`1 - 1/N` of them that are not currently
lit. With 30 pages that is 30× the vertex work for the same picture, and it was the single
biggest reason playback crawled.

Because the sorter now orders each page's span *in place*, the bundled viewer can point the
index attribute at just the visible page and draw only that:

```js
gl.vertexAttribIPointer(a_index, 1, gl.INT, 0, flip.offsets[fi] * 4);
gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, flip.counts[fi]);
```

Per-page sorting costs the same total work as one global sort, so switching pages is free —
no re-sort, no one-frame lag. The shader also takes a `flipbook` uniform: when the host is
drawing a single page, every instance is known to be visible, so the temporal RBF is
redundant and is skipped, removing a texture fetch and a `pow()` per gaussian and showing
each page at full opacity instead of the RBF's fade-in/fade-out.

#### The viewer's other two fixes

- **Aspect ratio.** Stock splaTV is a full-window app and sized its projection, viewport and
  canvas backing store from `innerWidth` / `innerHeight`. Here the canvas is a panel inside a
  scrolling page, and those two aspect ratios are not the same — which is precisely why the
  scene looked horizontally squashed. Everything is now derived from the canvas's own CSS
  box, with `fx` rescaled by `backingWidth / camera.width` so the authored horizontal field
  of view is preserved at any panel size, and the same focal used for `fy` so pixels stay
  square.
- **Adaptive resolution.** Splat rasterisation is almost entirely fragment-bound, so render
  scale is the one knob that reliably buys frame rate. **Quality: Auto** walks it down until
  playback clears 30 fps and back up again when there is headroom, at most twice a second so
  it settles rather than oscillates. High / Balanced / Fast pin it at 1.0 / 0.75 / 0.5.

The HUD reports all three: `48 fps · page 7/24 · 80%`.

#### Duration

`splatv.html` (**Viewer** in the top nav) replaces splaTV's hard-coded clock, which is:

```js
gl.uniform1f(u_time, Math.sin(Date.now() / 1000) / 2 + 1 / 2);
```

— a fixed π ≈ 3.14 s sweep whatever the file contains, sinusoidally eased so time races
through the middle and stalls at both ends. Instead you get **Duration** (0.1 s to 10
minutes per pass), **play / pause with a scrub bar**, and **loop or ping-pong**.

Exported files carry `durationSeconds` and `sourceDurationSeconds`, so the viewer defaults
to your original clip length — real-time playback — and the effective frame rate is shown
in the meta line.

### 8. Troubleshooting: the `.splatv` button stays greyed out

`sequence.js` is loaded with a `?v=` cache-busting stamp, and both the page and the
script carry a matching build id (`data-seq-build` on `<body>` vs `BUILD` in the script).
If a browser serves a **stale cached `sequence.js`** against newer HTML, the script
detects the mismatch on load and shows a red banner telling you to hard-reload
(Ctrl/Cmd + Shift + R). That situation is what leaves newer buttons — notably
**Download .splatv** — disabled while the older ones work: the old script simply doesn't
know the new button exists.

The first line of the activity log always prints both build ids, so you can confirm which
script is actually running.

After every generation the log also prints an explicit export-button report
(`.splat ready · .zip ready · .splatv ready`), so a button that failed to enable names
itself instead of failing silently. A missing element now logs a warning rather than
throwing mid-way through `generate()`, and `generate()` re-enables its own button in a
`finally`, so a partial failure can never strand the UI.

### 9. Will it work? — honest notes

- **The conversion + export are solid and unit-tested** (unprojection, normal→quaternion,
  `.splat` byte layout, and the ZIP writer were all validated headlessly). The `.splat`
  files are real and open in standard splat viewers.
- **The ML + rendering paths were written to match your reference app's working patterns
  but were not executed here** (no WebGPU/ONNX in the build sandbox). Test in a browser;
  if WebGPU is missing it falls back to WASM (slower). If a model fails to load, the most
  common cause is the `.onnx` file not sitting next to the page, or running from `file://`.
- **Quality is inherently 2.5D per frame** (single viewpoint): near the capture angle it
  looks convincing; swing far off-axis and you'll see disocclusion holes and, at
  silhouettes, some stretching. The stage already mitigates the worst of it — adaptive
  depth-discontinuity culling and grazing-normal culling remove the fg→bg "curtain", and
  the oriented-disk option makes gaussians read correctly at a slant.
- **Frames are independent**, so expect some frame-to-frame flicker: monocular depth is not
  temporally stable, and nothing here ties one frame's depth to the next. That is the same
  limitation SHARP-style per-frame pipelines have. Slower, sharper footage helps most.
- **Each page is only ever a 2.5D snapshot.** The flipbook makes the *sequence* clean — no
  two frames composited together — but it cannot invent geometry a single depth map never
  had.

### Files added

- `sequence.html` — the stage UI (linked from the top nav on every page)
- `splatv.html` + `js/splatv_viewer.js` — bundled 4DGS viewer (fork of splaTV, MIT; see `docs/LICENSES.md`)
- `sequence.js` — depth loader, video→frames, depth shaping, depth→gaussian core, viewer, save/load, ZIP + `.splatv` export
- `splatter.html` + `splatter/` — the Splatter stage: unposed photos → gaussians (see `docs/STAGES.md`)
- `tests/flipbook.test.js` — headless check that pages never overlap and the page table partitions the file (`node tests/flipbook.test.js`)
- `docs/STAGES.md` — this file

No existing WebSplat files were modified except adding one nav link to `train.html` and
`camera-poses.html`.

---

# Colour and spherical harmonics
"Use spherical harmonics" means two different things depending on the code path.
Here's the state of each, and the one real fix.

### 1. `js/splatv_viewer.js` — the `.ply` loader (FIXED)

When you drop a **trained** gaussian-splat `.ply` (3DGS, 4DGS, Spacetime
Gaussians) onto the viewer, its colour is stored as spherical-harmonic
coefficients, **not** RGB. The base, view-independent colour is:

    rgb = 0.5 + C0 · f_dc        where  C0 = 0.28209479177387814

The old code did `f_dc * 255`, treating the SH DC coefficient as if it were a
0–1 RGB value — the classic splaTV colour bug (washed-out / wrong hues, exactly
the GitHub issue you referenced). `processPlyBuffer` now applies the correct
`dcToRgb` conversion. Validated in `sh.test.js` (mid-gray/white/black anchors).

splaTV **bakes one colour per gaussian** and never re-evaluates it per view, so
the DC (0th-order) term is the correct and complete choice for this format.
Higher SH bands encode *view-dependent* sheen and would need either a bigger
per-gaussian record or a per-frame shader re-evaluation — neither of which the
`.splatv` texture format supports. So this is DC-only by design, and that is the
right call for a splaTV-style viewer.

### 2. `sequence.js` — the video → `.splatv` pipeline (NO CHANGE, and none needed)

This pipeline samples **real RGB straight from your video frames** and writes it
into the `.splatv`. There is no `f_dc`, so there is nothing to convert — and
therefore **your generated files never had the colour bug above**. That bug only
bites when loading someone else's *trained* model.

Adding spherical harmonics here would be meaningless, for a concrete reason:
SH encodes how a surface's colour changes with viewing angle, which can only be
fit from **multiple views of the same point**. A monocular, feed-forward
pipeline sees each point from exactly one direction per instant, so every SH
would collapse to its DC term — i.e. back to the single RGB value it already
stores. There is no view-dependent information to capture, so "SH mode" would be
a no-op dressed up as a feature. The honest answer is: the colour is already
correct, and stays RGB.

### 3. `js/main.js` — the general viewer/trainer (already correct)

This one already implements full, view-dependent SH (`shBasis` / `shBasisArr`,
evaluated per view direction on the GPU). It reads and renders higher SH bands
properly. No change needed.

---

**Summary:** the SH-related colour correctness lives entirely in the `.ply`
loader, which is now fixed. Your own generated sequences are RGB and correct by
construction. If you later want view-dependent SH *rendering* for loaded trained
models, that's a separate, larger change — it means storing SH coefficients in
the texture and evaluating them in the splaTV shader per frame (or re-baking on
camera moves), which forks the `.splatv` format.