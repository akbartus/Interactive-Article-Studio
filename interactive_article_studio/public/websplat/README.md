# WebSplat

3D Gaussian splats in the browser. Photographs in, a trained splat out — camera
solve, WebGPU training, and playback, all in one tab with no server and no build
step.

Serve the folder and open `train.html`:

```
python3 -m http.server 5500      # or any static server
# http://localhost:5500/index.html   (the home page)
```

Needs WebGPU. Two optional files go **next to the HTML**, not in a subfolder,
because that is where the pages fetch them from: `opencv.js` (the Poses stage's
optional ORB engine) and the Depth Anything models `small.onnx` /
`medium.onnx` / `large.onnx` (the Sequence stage). Both stages work without
them — Poses falls back to its built-in detector, and Sequence tells you what
is missing.

## The stages

`index.html` is the home page; each stage is its own page.

| Page | Tab | What it does |
|---|---|---|
| `index.html` | **Home** | landing page linking every stage |
| `camera-poses.html` → `train.html` | **Simple GS** | camera poses, then training — the full 3DGS pipeline |
| `splatter.html` | **FreeSplatter** | 2–4 unposed photos → gaussians in one forward pass |
| `pano.html` | **360 GS** | panoramas → six pinhole views each, then Simple GS |
| `sequence.html` | **FlipBook GS** | video → per-frame depth → a `.splatv` flipbook |
| `splatv.html` | **GS Viewer** | opens `.splat`, `.splatv` and `.ply` |
| `gpu_parity.html` | — | compares the GPU and CPU training backends |

Each page keeps only the decisions that matter on screen; everything else is
behind a collapsed **Advanced** section whose defaults follow the reference
recipe.

The file names predate the tab names and are kept: the pages hand off to each
other by URL, and the 360 and FreeSplatter stages fetch the optional model files
from beside `train.html`.

Full documentation: [`docs/STAGES.md`](docs/STAGES.md).

## Layout

```
*.html            one entry point per stage; these stay at the root because the
                  pages fetch opencv.js and the .onnx models beside themselves
css/              style.css — one stylesheet, shared by every stage
js/               all application code
  main.js           Trainer UI
  worker.js         the training loop and the WebGPU backend
  poses.js          Poses UI          sfm_worker.js   SfM solver
  sequence.js       Sequence stage    splatv_viewer.js  the .splatv viewer
  pano.js           360 UI            pano360.js      cubemap slicing
  version.js        one version number, stamped into every topbar
  splatter/         FreeSplatter engine, GGUF reader, preview renderer
shaders/          every WGSL source
  raster.js         projection, tiled forward, four backward variants, gradproj
  sort.js           tile binning and the radix depth sort
  loss.js           L1 and SSIM, forward and adjoint
  resident.js       GPU-resident gradient split and stats
  adam.js           the optimiser kernel
  splatter/         the FreeSplatter kernels
docs/             STAGES.md, SPLATJS.md, LICENSES.md
tests/            headless tests; `node tests/run.mjs` runs them all
CHANGELOG.md      what changed, and why
```

The shaders are `.js` rather than `.wgsl` on purpose: every kernel interpolates
buffer strides and field offsets (`${PROJ_STRIDE}`, `${OFF.keep}`) that are
defined once and shared with the JS that binds those buffers. Keeping them as
tagged template literals means the two cannot drift apart — a plain `.wgsl` file
would need the offsets duplicated, and a duplicated offset is a bug that renders
fine and trains wrong.

## Phones and tablets

**What I can say from the code, having no iPhone to test on.** WebGPU shipped
on iOS in Safari 26, and Splat.js reports its trainer running there. WebSplat
was audited against the same bar:

- **Every kernel fits WebGPU's baseline limits** — at most 8 storage buffers
  per stage and ≤ 10 KiB of workgroup memory (the spec guarantees 8 and
  16 KiB). Nothing requires an Apple-specific extension.
- **The backward pass accumulates gradients with integer fixed-point atomics**
  (`BACKWARD_TILED_FP_WGSL`, the default), not float compare-and-swap. Splat.js
  notes contended global atomics are ruinous on Apple's tile-based GPUs; the
  fixed-point path is the right one there.
- **Device limits are requested, not assumed**, and the splat budget is
  clamped to what the device grants (1.2.1). An Apple GPU offers far less than
  the 4 GiB a desktop card does; the ceiling shows in the schedule log.
- **The Trainer's orbit uses pointer events and the Viewer has one- and
  two-finger touch** (orbit, pinch-zoom, two-finger pan).

What will actually limit a phone is memory, not shaders: the Trainer keeps
the model and its Adam state on the CPU too, and reads gradients back every
step unless **GPU-resident training** is on — turn it on. Keep the budget in
the tens of thousands of splats and images at 512 px. The **Sequence** and
**Splatter** stages load 50–350 MB neural networks and are not realistic on a
phone.

**Reaching it from a phone.** WebGPU exists only on a secure page — https://,
or http://localhost. Opening `http://192.168.x.x:5500` from your laptop's
server will never have `navigator.gpu`; the page tells you so. Serve over
https (Caddy issues a local certificate automatically; `npx serve` takes
`--ssl-cert`/`--ssl-key`), or tunnel the port so the phone sees localhost.

**The ceiling.** `js/device.js` estimates what the tab can hold at ~2.5 KB per
gaussian — 320 MB on a phone, ~130k gaussians — and the Trainer will not
grow past it however the slider is set. That is the limit a phone hits first,
long before any GPU binding limit, and the tab dies without a message when
it is crossed.

None of this has been run on a device. The first person to try it will find
what the audit could not.

## Tests

```
node tests/run.mjs
```

Everything testable without a GPU: the dispatch grid maths, the splat-budget
mapping, the flipbook timing, the 360 slicing geometry, the `.splat` conversion,
and the FreeSplatter head decode. Each file argues one failure mode, and they
are the silent ones — a transposed rotation still renders, it is just wrong.

## Licence and credits

WebSplat is MIT-licensed ([`LICENSE`](LICENSE)). It includes code from other projects:
the `.splatv` viewer is a fork of [antimatter15/splaTV](https://github.com/antimatter15/splaTV)
(MIT), the 360 cubemap slicer is ported from Splat.js (MIT), the FreeSplatter stage is ported from
[free-splatter.cpp](https://github.com/localai-org/free-splatter.cpp) (Apache 2.0), and its
dequantisation from [ggml](https://github.com/ggml-org/ggml) (MIT). Full notices in
[`docs/LICENSES.md`](docs/LICENSES.md).
