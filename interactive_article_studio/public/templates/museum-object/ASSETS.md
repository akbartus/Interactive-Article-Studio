# museum-object — assets

## Library models used (`assets/library/`, no files copied into this folder)

| Library id | Use | Licence |
|---|---|---|
| `amphora` | the hero object (a one-handled painted jug, told as an oinochoe) | **CC-BY 3.0** — Bruno Oliveira |

CC-BY credit line is in the article's last section ("See it in person").
The plinth, back wall, wall panel, the repair overlay (crack + lead rivets) and the numbered detail markers
are `api.addPrimitive` / `api.addLabel` shapes.

## Files in this folder

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| template.js | written for this project | project asset | ~20 KB | Interactive Article Studio |
| thumb.png | generated locally with ComfyUI (Z-Image Turbo), paper-cut style | project asset | ~130 KB | Interactive Article Studio |
| storyboard.svg | hand-written SVG | project asset | ~5 KB | Interactive Article Studio |

The hotspot section uses the bundled `ui-assets/hero-sample-project.png`, `thumb-scene-section.png`
and `thumb-text-section.png` as placeholders (replace with photographs of your object).

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `wood_planks` (gallery floor, cool grey tint, roughness ×0.6).
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
