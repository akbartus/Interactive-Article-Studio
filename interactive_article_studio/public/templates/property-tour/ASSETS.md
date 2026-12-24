# property-tour assets

No downloads. The scene uses only the shared model library (`assets/library/`, credits in
`assets/library/CREDITS.md`) plus primitives for paths, steps, the terrace deck and the interior set's lawn. The interior's
kitchen, den sofa/desk and stairs are part of the `house-interior` model itself.

| File | Source | Licence | Credit |
|---|---|---|---|
| `thumb.png` | generated for this project (local ComfyUI, Z-Image Turbo, paper-cut prompt), 256-colour PNG; also the placeholder image of the floor-plan hotspot section | project asset | Interactive Article Studio |
| `storyboard.svg` | hand-written SVG | project asset | Interactive Article Studio |

Library ids used: **`modern-house` (CC-BY 3.0, henry ham)**, **`house-interior` (CC-BY 3.0,
Gabriele Romagnoli)** — credited in the article's last section — and CC0: `road-straight`,
`house-suburban-a`, `house-suburban-b`, `car-suv`, `bush-large`, `tree-default`, `tree-oak`,
`pine-round`, `pine-tall`, `street-tree`, `street-lamp`, `bench-painted`, `cafe-parasol`,
`dining-table`, `dining-chair`, `sofa-scan`, `armchair-scan`, `coffee-table-modern`, `tv-modern`,
`floor-lamp`, `potted-plant`, `bed-double`, `bookcase`, `designer-chair`, `person-woman`, `person-woman-dress`, `person-man-casual`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `asphalt_02` (Linden Road), `concrete_pavement` (pavement, front path, driveway), `wood_planks` (terrace deck). Lawn stays flat (matches the house model's lot); `shrub-scan` tried for the planting beds and dropped.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
