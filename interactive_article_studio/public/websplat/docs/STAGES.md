# WebSplat — the stages

WebSplat is four stages over one idea: get 3D Gaussians out of ordinary
photographs, and look at the result. Each stage is a page; each hands off to
the next in the browser.

| Tab | Input | What it does |
|---|---|---|
| **Simple GS** (`camera-poses.html` → `train.html`) | photos | camera poses, then training |
| **FreeSplatter** (`splatter.html`) | 2–4 unposed photos | one feed-forward pass, no optimisation |
| **360 GS** (`pano.html`) | equirectangular panoramas | slices each into six pinhole faces, then Simple GS |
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

WebSplat has two routes to a splat, and they solve different problems:

| Stage | Input | Method | Needs poses? |
|---|---|---|---|
| **Trainer** (`train.html`) | many views | iterative optimisation | yes — from **Poses** |
| **Splatter** (`splatter.html`) | 2–4 unposed photos | one feed-forward pass | **no** |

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

The Viewer tab reads `.splatv`, `.ply` and plain `.splat`.

A `.splat` has no magic number — it is a bare array of 32-byte records — so it is
identified by extension plus an exact record-size fit, checked only after the two formats
that *do* have magic bytes are ruled out. It is then converted into a one-page `.splatv`:
positions and quaternions take the same 180° rotation about X that a `.splatv`
needs (three.js's −Z-forward/+Y-up to splaTV's +Z-forward/+Y-down), motion and spin are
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

### 2. `js/main.js` — the general viewer/trainer (already correct)

This one already implements full, view-dependent SH (`shBasis` / `shBasisArr`,
evaluated per view direction on the GPU). It reads and renders higher SH bands
properly. No change needed.

---

**Summary:** the SH-related colour correctness lives entirely in the `.ply`
loader, which is now fixed. If you later want view-dependent SH *rendering* for loaded trained
models, that's a separate, larger change — it means storing SH coefficients in
the texture and evaluating them in the splaTV shader per frame (or re-baking on
camera moves), which forks the `.splatv` format.