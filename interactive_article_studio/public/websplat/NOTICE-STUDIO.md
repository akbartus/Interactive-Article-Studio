# WebSplat inside Interactive Article Studio — licence notes

This folder is WebSplat v2.6.0, bundled with the studio and served at `/websplat/`.
Studio integration (dialog, download hand-off, .ply → .splat) lives outside this
folder in `public/ias-websplat.js`. Inside the folder there is only a small,
presentation-only studio theme, listed below.

## Studio modifications (re-apply after dropping in a newer WebSplat)

The FlipBook stage (video to animated splat) was removed on 2026-12-24: `sequence.html`,
`js/sequence.js`, its test, menu entry, icon and docs. Do not copy them back when upgrading.
The rest of WebSplat's `js/`, `shaders/`, `css/style.css` and `brand/` is untouched.

1. **Two added files** in this folder (keep them when replacing WebSplat):
   - `ias-theme.css` — restyles WebSplat in the studio's "Editorial Darkroom"
     palette and fonts. It re-points WebSplat's CSS variables (`--blue`, `--navy`,
     `--surface`, `--ink`, `--line`, …) at studio tokens and overrides the colours
     the pages hard-code in their inline `<style>` blocks.
   - `ias-embed.js` — sets `<html class="ias-embedded">` when the page runs inside
     the studio's Capture dialog (same-origin parent, or `?embed=1`), otherwise
     `ias-standalone` and adds the studio logo, "Article Studio · Capture" and a
     "Back to studio" link (`../index.html`) to the top bar. It also swaps the
     page favicon for the studio's (`../favicon.svg`, `../icon.ico`).
2. **Two added lines per page**, directly after `<link rel="stylesheet" href="css/style.css">`,
   in `index.html`, `camera-poses.html`, `train.html`, `pano.html`, `splatter.html`,
   `splatv.html`, `gpu_parity.html` (and any new page):
   ```html
   <link rel="stylesheet" href="ias-theme.css">
   <script src="ias-embed.js"></script>
   ```
3. **This file** (`NOTICE-STUDIO.md`).

After an upgrade, open each page directly and inside the studio and check for
leftover WebSplat blue: new hard-coded colours in a page's inline `<style>` need a
matching rule in `ias-theme.css`. If WebSplat renames its CSS variables, update the
"WebSplat's own variables, re-pointed" block at the top of `ias-theme.css`.
`ias-websplat.js` also adds `ias-embedded` to the iframe page on load, as a
fallback if the `<script>` line is forgotten (the theme then still applies, but the
standalone top bar would be missing).

## WebSplat itself

WebSplat's own code is MIT-licensed: see `LICENSE` in this folder.

## Bundled third-party code

Full notices are in `docs/LICENSES.md`, which must stay with this folder.

- splaTV, the `.splatv` viewer (`js/splatv_viewer.js`): MIT, © 2024 Kevin Kwok
- Splat.js, the 360 cubemap slicer (`js/pano360.js`): MIT, © 2026 Stratum1 GmbH
- free-splatter.cpp, the FreeSplatter stage (`js/splatter/`, `shaders/splatter/`): Apache-2.0
- ggml, dequantisation (`js/splatter/dequant.js`): MIT, © 2023-2026 The ggml authors

## Optional model files (not included; place them beside the HTML in this folder)

None of these ship with the studio. Users add them themselves.

| File | What | Licence | Commercial use |
|---|---|---|---|
| `opencv.js` | OpenCV.js (camera poses) | Apache-2.0 | yes |
| `*.gguf` | FreeSplatter weights (FreeSplatter stage) | Apache-2.0, see the EU note below | yes, outside the EU |

**FreeSplatter and the EU:** Tencent's [licence for FreeSplatter](https://github.com/TencentARC/FreeSplatter/blob/main/LICENSE)
says the model "is not intended for use within the European Union". Its
[Hugging Face page](https://huggingface.co/TencentARC/FreeSplatter) says only Apache-2.0. Check the
licence before using the model in the EU.

## Loaded from CDNs at runtime (not bundled)

The pages use Google Fonts, so they need an internet connection.
