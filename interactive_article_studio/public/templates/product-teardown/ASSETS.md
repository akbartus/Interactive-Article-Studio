# product-teardown — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo, workflow based on `paper/empty-stage.json`, seed 40417), downscaled to 800×500 and palette-quantised with ffmpeg | Made for this project (no third-party content) | ~175 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~4 KB | Interactive Article Studio |

`thumb.png` is also the image of the "The parts at a glance" hotspot section.

## Shared library models used (`assets/library/`, credits in `assets/library/CREDITS.md`)

All CC0 — no credit line required (the article still names the library in its last section).

| Library id | Use |
|---|---|
| `coffee-table-modern`, `sofa-scan` | living room (Poly Haven scans) |

The assembled speaker is built from `api.addPrimitive` shapes (cabinet, knit grille, light bar).

The exploded view is diagram work: six cut-away components (cabinet shell, battery, logic board,
woofer, tweeter + mic board, front grille) built as groups of `api.addPrimitive` shapes, with an
assembly axis, leader lines and camera-facing labels.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `wood_planks` (living-room floor); `knitted_fleece` relief only (`photo: false`, grey) on the knit grille.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
