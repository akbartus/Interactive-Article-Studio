# place-story assets

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | generated for this project (local ComfyUI, Z-Image Turbo, paper-cut prompt) | project asset | 0.15 MB | Interactive Article Studio |
| `storyboard.svg` | hand-written SVG | project asset | 7 KB | Interactive Article Studio |
| `ui-assets/hero-sample-project.png` (via `api.assets.images.hero`, hotspot photo) | bundled, generated for this project | project asset | 1.3 MB | already listed in `templates/ASSETS.md` |

## Shared library models used (`assets/library/`, credits in `assets/library/CREDITS.md`)

All CC0 — no credit line required; the article's last section names the library anyway.

| Library id | Use |
|---|---|
| `cottage` | the hut |
| `cabin` | the winter room beside it |
| `mountains` | the range to the north (three copies) |
| `pine-trees` | dense forest stands (repeated) |
| `pine-tall`, `pine-round` | single pines at the forest edge, larches on the meadow |
| `bush-large`, `rock-large-a`, `rock-large-b`, `rock-moss-set`, `boulder-scan` | meadow, scree, spring, lookout, cairn |
| `tent`, `wooden-crate`, `bench-painted` | overflow tent, trough / kindling crate, lookout bench |
| `person-man`, `person-man-casual`, `person-woman`, `person-woman-dress`, `person-man-a`, `person-worker` | hikers, the keeper, a volunteer |
| `deer` | two deer at the forest edge |

Primitives remain only for the trail strips, the lake and spring pool, the signpost (no library model)
and the woodpile logs.

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 15 KB | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `grass_ground` normal + roughness maps (3 m tiles) under the template's own ground.jpg colour (the photo's dry brown grass and its tiling looked worse from the air).
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
