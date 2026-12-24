# architecture-tour — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `template.js` | Written for this project | Project licence | ~22 KB | Interactive Article Studio |
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo, shared paper-cut prompt, seed 424242), 1216×760 downscaled to 800×500, palette-quantised | Made for this project | ~65 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~6 KB | Interactive Article Studio |
| (bundled) ui-assets/thumb-scene-section.png | Studio ui-assets, used as floor-plan placeholder | Studio asset | – | Interactive Article Studio |
| (bundled) ui-assets/empty-stage.png | Studio ui-assets, hotspot image placeholder | Studio asset | – | Interactive Article Studio |

## Shared library models used (`assets/library/`, no new downloads)

| Library id | Use | Licence |
|---|---|---|
| `modern-house` | the reviewed house ([Hollis House]), scale 1.6 | **CC-BY 3.0** — henry ham (credit line in the article’s last section) |
| `house-interior` | cut-away of the ground floor (scale 2.5) | **CC-BY 3.0** — Gabriele Romagnoli (credited) |
| `bicycle` | street dressing | **CC-BY 3.0** — Poly by Google (credited) |
| `road-straight`, `road-crossing` | the street | CC0 (Kenney) |
| `house-suburban-a`, `house-suburban-b` | neighbours | CC0 (Kenney) |
| `street-tree`, `tree-oak`, `tree-default`, `pine-round`, `pine-tall`, `bush-large` | trees, hedges | CC0 (Kenney) |
| `street-lamp`, `bench-painted` | street furniture | CC0 (Poly Haven) |
| `park-bench` | street furniture | CC0 |
| `car-sedan`, `car-suv` | parked cars | CC0 (Kenney) |
| `person-woman-dress`, `person-man`, `person-man-casual`, `person-woman` | people for scale | CC0 |
| `sofa-scan`, `armchair-scan`, `coffee-table-modern` | living room | CC0 (Poly Haven) |
| `tv-modern`, `floor-lamp`, `potted-plant`, `dining-table`, `dining-chair`, `bed-double`, `bookcase` | furniture | CC0 (Kenney) |
| `designer-chair` | study | CC0 (Khronos sample) |

Primitives are used only for flat paving (pavements, kerbs, front path) and the cut-away plinth.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `asphalt_02` (Linden Street), `concrete_pavement` (both pavements, front path). The lawn stays a flat colour to match the house model's painted lot; the photoscanned `shrub-scan` was tried for the street garden and dropped (it reads as sparse seedlings, not a planted strip).
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
