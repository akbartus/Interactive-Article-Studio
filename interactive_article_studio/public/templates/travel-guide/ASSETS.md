# travel-guide assets

No downloads. The scene uses only the shared model library (`assets/library/`, credits in
`assets/library/CREDITS.md`) plus primitives for pavements, kerbs and the square's paving.

| File | Source | Licence | Credit |
|---|---|---|---|
| `thumb.png` | generated for this project (local ComfyUI, Z-Image Turbo, paper-cut prompt), 256-colour PNG | project asset | Interactive Article Studio |
| `storyboard.svg` | hand-written SVG | project asset | Interactive Article Studio |

Library ids used: `road-straight`, `road-crossroad`, `road-crossing`, `shop-row`, `shop-corner`,
`office-block`, `skyscraper-a`, `skyscraper-b`, `windmill-historic`, `statue`, `street-tree`,
`tree-oak`, `tree-default`, `pine-round`, `park-bench`, `bench-painted`, `street-lamp`,
`street-lantern`, `traffic-light`, `flag`, `cafe-parasol`, `potted-plant`, `market-fruit`,
`wooden-crate`, `shopping-cart`, `person-woman`, `person-woman-a`, `person-woman-dress`,
`person-man`, `person-man-a`, `person-man-casual`, `person-worker`,
**`tram` (CC-BY 3.0, jeremy)**, **`bus` (CC-BY 3.0, Poly by Google)**,
**`bicycle` (CC-BY 3.0, Poly by Google)** — credited in the article's last section.
All other ids are CC0.

## Added 2026-11-21 (simplification + realistic look)

| File | Source | Licence | Size | Credit |
|---|---|---|---|---|
| `ground.jpg` | made for this project (procedural tileable noise, 512 px, scratch script; no download) | project asset | 9 KB | Interactive Article Studio |

The scene was simplified: see the SIMPLIFIED block at the top of `template.js` for what was kept
(and which caption refers to it) and what was removed. Light uses the bundled Poly Haven HDRIs
(`assets/library/hdri`, CC0) through `setLighting`.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `concrete_pavement` (high-street pavements), `cobblestone_01` (Windmill Square). Road tiles stay library models (they carry the lane markings).
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
