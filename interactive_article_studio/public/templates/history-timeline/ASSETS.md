# history-timeline — assets

| File | Source | Licence | Notes |
|---|---|---|---|
| `template.js` | written for this project | project licence | |
| `thumb.png` | made for this template with local ComfyUI (Z-Image Turbo, seed 7182), 800x500, palette-quantised | made by us | paper-cut harbour through the eras |
| `storyboard.svg` | hand-written SVG | made by us | three-panel explainer |
| `ui-assets/hero-sample-project.png`, `thumb-scene-section.png`, `empty-stage.png` (via `api.assets.images`) | bundled with the studio | see `templates/ASSETS.md` | placeholders in the then-and-now hotspot section |

## Shared library models used (`assets/library/`, no new downloads)

| Library id | Era / use | Licence |
|---|---|---|
| `apartment-building` | 1965 council flats | **CC-BY 3.0** — Poly by Google (credit line in the article’s last section) |
| `cottage`, `cabin`, `windmill-historic` | 1825 village; cottage and windmill reappear in 2025 | CC0 |
| `fishing-boat`, `sail-ship`, `sailing-boat`, `cargo-ship` | boats and ships of every era | CC0 |
| `modular-house`, `house-suburban-b` | 1870/1910 terraces, herring shed | CC0 (Kenney) |
| `factory-hall`, `factory-works`, `water-tower` | warehouses, cannery chimneys, water tower | CC0 (Kenney) |
| `shipping-container`, `crane`, `truck`, `delivery-truck` | 1965 container berth | CC0 |
| `skyscraper-a`, `skyscraper-b`, `modular-tower`, `shop-row`, `cafe-parasol`, `street-tree` | 2025 waterfront | CC0 (Kenney) |
| `wind-turbine-kenney` | offshore wind farm | CC0 (Kenney) |
| `mountains` | far headlands across the bay | CC0 |
| `tree-default`, `pine-round` | trees and copses | CC0 (Kenney) |
| `wooden-crate`, `horse`, `cow` | quay and village life | CC0 |
| `person-man`, `person-woman`, `person-woman-dress`, `person-man-casual` | townspeople | CC0 |

Primitives are used only for the timeline ribbon (ticks, station markers), quays/breakwater/jetty/yards, the railway bed and the 1851 lighthouse.

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 13 KB | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `coast_sand_01` (the 1825 fishing beach west of the 1870 quay). `coast-rocks-scan` was tried at the lighthouse and dropped: invisible in every main shot for 680k triangles.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
