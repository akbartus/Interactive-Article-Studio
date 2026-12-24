# space-explainer — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `thumb.png` | Generated locally with ComfyUI (Z-Image Turbo, workflow based on `paper/empty-stage.json`, seed 71231), downscaled to 800×500 and palette-quantised with ffmpeg | Made for this project (no third-party content) | ~187 KB | Interactive Article Studio |
| `storyboard.svg` | Hand-written SVG | Made for this project | ~4 KB | Interactive Article Studio |

## Shared library models used (`assets/library/`, credits in `assets/library/CREDITS.md`)

| Library id | License | Use |
|---|---|---|
| `rocket` | **CC-BY 3.0** — “Rocketship” by Gabriel Valdivia (Poly Pizza) | the [Selene-1] launcher at the pad (modelled mid-lift-off); tiny copy as the upper stage in the diagram |
| `satellite` | **CC-BY 3.0** — “Satellite” by Poly by Google (Poly Pizza) | the [Selene] orbiter in lunar orbit |
| `sun` | **CC-BY 3.0** — “Sun” by Poly by Google (Poly Pizza) | the Sun behind the Earth–Moon diagram |
| `satellite-dish` | CC0 | two ground-station dishes at the launch site |
| `pylon` | CC0 | three lightning-protection towers around the pad |
| `shipping-container`, `construction-cone`, `person-worker` | CC0 | launch-site set dressing |
| `rover` | CC0 | the [Selene] rover |
| `astronaut`, `flag` | CC0 | future crew, mission flag |
| `moon-rock` | CC0 | regolith samples (real size) |
| `boulder-scan` | CC0 | boulders and the crater-rim ridge (tinted grey) |
| `mountains` | CC0 | lunar highlands ringing the landing site (tinted grey) |

The CC-BY credit line is in the article's last section ("What's next").
Diagram elements (Earth, Moon, maria, dashed orbits and trajectory, craters, starfield, sun glow,
pad deck) are `api.addPrimitive` shapes. The library planets (`planet-rocky`, `planet-ringed`) were
tried for the Moon but are stylised low-poly/ringed shapes that do not read as our Moon.

## Realism pass (2026-11-21)

Photographed surfaces from `assets/library/textures/` (Poly Haven, CC0, credited in `assets/library/CREDITS.md`; no credit line required) via `api.texture()`: `coast_sand_01` relief only (`photo: false`, the original regolith grey) on the lunar ground.
Colour: ACES Filmic tone mapping everywhere (editor, export, effect stack, 2D stills).
