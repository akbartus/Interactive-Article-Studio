# brand-launch — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo, workflow based on `paper/empty-stage.json`, seed 52817), downscaled to 800×500 and palette-quantised with ffmpeg | Made for this project (no third-party content) | ~176 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~4 KB | Interactive Article Studio |

## Shared library assets used (`assets/library/`, credits in `assets/library/CREDITS.md`)

All CC0 — no credit line required (the article still names the library in its last section).

| Library id | Use |
|---|---|
| `headphones` | the hero [Halo Studio], the detail copy with callouts, four colour variants (`tint`) |
| `smartphone` | the companion app, standing on its own plinth (rack-focus subject) |
| `hdri/studio_small_08_1k.hdr` (via `setLighting("studio")`) | studio light and reflections |

Plinths, colour swatch pucks and callout dots/leaders are `api.addPrimitive` shapes. The launch
stage, its 9× display copy, the 18-person audience, glow rings and light columns were removed when
the template was simplified (launch day is now a push-in on the product).

Wanted for a real product-render look (not downloaded): a CC0 PBR over-ear headphones model
(glTF/GLB, ~2–8 MB with 1–2k textures) and a PBR smartphone model. The current headphones are a
41 KB low-poly model.
