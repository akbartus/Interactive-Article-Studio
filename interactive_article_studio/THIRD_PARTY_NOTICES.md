# Third-party models and licences

Interactive Article Studio's own code is MIT-licensed (see LICENSE). The AI models below are separate works with their own licences. They are not bundled in the installers; the app downloads them or loads them from the `models/` folder.

| Model | Used for | Licence | Files |
|---|---|---|---|
| Gemma 4 E2B / E4B (Google) | AI drafts and the Ask assistant | Apache 2.0 | `models/gemma-4-*-onnx/` |
| Kokoro 82M | voice-over | Apache 2.0 | `models/kokoro/` |
| pdf.js (Mozilla) | reading PDFs | Apache 2.0 | `public/ai/vendor/pdfjs/LICENSE-pdfjs.txt` |
| Transformers.js (Hugging Face), ONNX Runtime Web (Microsoft) | running models in the browser | Apache 2.0 / MIT | `public/ai/vendor/` |

## Splat viewer (`public/gaussian-splat-viewer.js`)

Based on [aframe-gaussian-splatting](https://github.com/quadjr/aframe-gaussian-splatting), MIT, Copyright (c) 2023 Kevin Kwok, Mark Kellogg, Junya Kuwada. The full notice is at the top of the file, so exported articles carry it too.

## WebSplat (`public/websplat/`)

WebSplat's own code is MIT-licensed (`public/websplat/LICENSE`). It includes code from splaTV, Splat.js and ggml (MIT) and free-splatter.cpp (Apache 2.0): see `public/websplat/docs/LICENSES.md`.

## 3D models, textures and HDRIs (shipped in `public/assets/library/`)

| Source | Used for | Licence | Files |
|---|---|---|---|
| Poly Haven (polyhaven.com) — photoscanned models (boulder_01, shrub_01, grass_medium_01, coast_rocks_01, coastal_cliff_01 and others), PBR textures (asphalt_02, concrete_pavement, cobblestone_01, grass_ground, forest_floor, coast_sand_01, snow_02, wood_planks, knitted_fleece) and HDRIs | template scenes, model library, image-based lighting | CC0 1.0 (public domain; no attribution required) | `public/assets/library/nature-scans/`, `textures/`, `hdri/`, other Poly Haven rows in `public/assets/library/CREDITS.md` |
| Kenney, Quaternius, Poly Pizza authors, Khronos glTF-Sample-Assets | model library | CC0 1.0 / CC-BY 3.0 (per model) | see `public/assets/library/CREDITS.md` |
