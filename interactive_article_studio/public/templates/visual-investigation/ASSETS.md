# visual-investigation — assets

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo), paper-cut style | Made for this project | ~150 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~4 KB | Interactive Article Studio |
| (bundled) `api.assets.video` | `sample_video.mp4`, shared studio asset | See `templates/ASSETS.md` | – | Placeholder for the verified Camera 2 clip |

## Shared library models used (`assets/library/`, credits in `assets/library/CREDITS.md`)

| Library id | Licence | Use |
|---|---|---|
| `bicycle` | **CC-BY 3.0** (Poly by Google) — credited in the article's "How we did this" section | the cyclist, solid and ghost copies |
| `delivery-truck` | CC0 | the box truck, solid and ghost copies |
| `person-man`, `person-woman`, `person-woman-dress` | CC0 | rider, pedestrians, witnesses A and B |
| `car-sedan`, `car-taxi`, `car-suv`, `van` | CC0 | Witness C's car, background traffic |
| `shop-corner`, `shop-row`, `office-block`, `modular-tower`, `skyscraper-a` | CC0 | two rows of buildings on each block |
| `traffic-light`, `street-lamp`, `street-tree`, `cafe-parasol`, `park-bench` | CC0 | signals, lamps, trees, café terrace, bus stop |

Diagram primitives: the measured street plan (asphalt via `addGround`, sidewalks, lane paint, bike
lanes, stop lines, crosswalks), route dots, closest-approach ring and gap, witness rings, sightlines,
camera devices and field-of-view cones, and the small bus-shelter roof. The library's 6 m road tiles
are two-lane streets and cannot represent this four-lane avenue with bike lanes, so the street
surface stays a measured plan.

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 9 KB | Interactive Article Studio |
| `stripes-v.jpg`, `stripes-h.jpg` | made for this project (ffmpeg: one paint stripe on asphalt, tiled for lane dashes and zebra crossings) | project asset | < 1 KB each | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `asphalt_02` (whole street surface, replaces ground.jpg in the build; the file stays for older projects), `concrete_pavement` (four sidewalk blocks).
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
