# science-explainer — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `template.js` | Written for this project | Project licence | ~22 KB | Interactive Article Studio |
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo, seed 60611), 1216×760 downscaled to 800×500, palette-quantised | Made for this project | ~180 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~5 KB | Interactive Article Studio |

## Shared library models used (`assets/library/`, no new downloads)

| Library id | Use | Licence |
|---|---|---|
| `house-interior` | the cut-away house (scale 2.5) | **CC-BY 3.0** — Gabriele Romagnoli (credit line in the article’s last section) |
| `radiator` | two radiators on the east wall | **CC-BY 3.0** — Poly by Google (credited) |
| `air-conditioner` | heat-pump outdoor unit | CC0 (Quaternius) |
| `pipes` | line-set cover along the wall | CC0 |
| `sofa-scan`, `armchair-scan`, `coffee-table-modern` | living room | CC0 (Poly Haven) |
| `floor-lamp`, `potted-plant` | living room | CC0 (Kenney) |
| `person-woman` | resident for scale | CC0 |
| `pine-tall`, `pine-round` | snowy garden | CC0 (Kenney) |
| `boulder-scan`, `rock-moss-set` | rocks in the snow | CC0 (Poly Haven) |
| `house-suburban-a`, `house-suburban-b` | neighbours | CC0 (Kenney) |
| `bench-painted` | garden bench | CC0 (Poly Haven) |

Primitives are used only for the diagram: refrigerant and water pipes (red = hot, cyan = cold), flow/air arrows, the indoor heat exchanger, the expansion valve and the concrete pad. The hotspot section reuses `thumb.png`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `snow_02` (ground, 6 m tiles); exposure 1.1 (`setLighting(…, {exposure})`) for snow light.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
