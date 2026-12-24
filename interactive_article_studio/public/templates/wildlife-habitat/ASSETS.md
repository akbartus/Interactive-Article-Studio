# wildlife-habitat — assets

No downloaded files. All 3D models come from the shared library (`assets/library/`, credits in `assets/library/CREDITS.md`).

## Library models used

| id | used for | licence |
|---|---|---|
| `mountains` | ridges around the valley | CC0 |
| `cliff-waterfall`, `cliff-rock` | waterfall at the head of the valley | CC0 |
| `river-straight` | river tiles | CC0 |
| `rock-large-a`, `rock-large-b`, `rock-moss-set`, `boulder-scan` | rocks, the wolves' rock, boulder at the falls | CC0 |
| `pine-trees`, `pine-tall`, `pine-round`, `tree-oak`, `tree-default`, `bush-large` | forest, willow scrub, diorama plants | CC0 |
| `wolf`, `stag`, `deer`, `fox`, `rabbit`, `bird`, `fish`, `cow`, `horse` | animals | CC0 |
| `bear` | black bear | **CC-BY 3.0** (Poly by Google, via Poly Pizza): credited in the article's "Sources and credits" section |
| `cottage`, `car-sedan`, `pickup-truck`, `tent`, `wooden-crate`, `person-man-casual`, `person-woman` | farm, road, campsite | CC0 |

Primitives are used only for water surfaces, the meadow and pasture patches, the road, the fence, the planned overpass (ghost) and the food-web diagram (board, arrows).

## Files

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo), paper-cut prompt, seed 15151; 800×500, 128-colour PNG | Made for this project | ~150 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~5 KB | Interactive Article Studio |

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 13 KB | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `grass_ground` normal + roughness under ground.jpg (as place-story); `coastal-cliff-scan` (Poly Haven coastal_cliff_01, 462k triangles, once, no shadows) replaces the two low-poly `cliff-rock` blocks beside the waterfall.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
