# landscape-flyover — assets

## Library models used (`assets/library/`, no files copied into this folder)

| Library id | Use | Licence |
|---|---|---|
| `mountains` | valley walls, headwall, downstream ranges (10×, scaled 0.5–0.95) | CC0 (Quaternius) |
| `cliff-waterfall` | side-stream waterfall | CC0 (Kenney) |
| `boulder-scan` | glacial erratic on the 1990 moraine (photoscan) | CC0 (Poly Haven) |
| `rock-large-a`, `rock-large-b`, `rock-moss-set` | scree and moraine rocks | CC0 (Kenney, Quaternius, Poly Haven) |
| `pine-trees`, `pine-tall`, `pine-round` | forest and single pines | CC0 (Quaternius, Kenney) |
| `river-straight` | river tiles from the lake to the village | CC0 (Kenney) |
| `cottage`, `cabin`, `house-suburban-a`, `house-suburban-b` | village of [Strand], monitoring hut | CC0 (CreativeTrio, Kenney) |
| `factory-hall`, `pipes`, `pylon`, `satellite-dish` | power station, penstock, pylons, monitoring antenna | CC0 (Kenney, Quaternius, iPoly3D) |

No CC-BY models. The glacier tongue, ice ghosts, lake, moraine lines, marker posts, bridge and weir are
`api.addPrimitive` diagram shapes. Credit line (CC0, courtesy only) is in "Methodology and sources".

## Files in this folder

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo), paper-cut prompt, seed 7101; 800×500, 128-colour PNG | Made for this project | ~180 KB | Interactive Article Studio |
| `valley-map.png` | Generated locally with ComfyUI (Z-Image Turbo), paper-cut prompt, seed 7202; 1000×625, 128-colour PNG (hotspot image) | Made for this project | ~215 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~5 KB | Interactive Article Studio |

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 10 KB | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `grass_ground` normal + roughness (4 m tiles) under ground.jpg.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
