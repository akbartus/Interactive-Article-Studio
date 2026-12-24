# sports-breakdown — assets

## Library assets used (`assets/library/`, no files copied into this folder)

| Asset | Use | Licence |
|---|---|---|
| `hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr` (via `setLighting("daylight")`) | sky light and reflections | CC0 (Poly Haven) |

No library models. The pitch is one texture (below); goals, players (two legs, shirt and head in the
team colour), ball, passing lanes, runs, touch rings, team rings, the pocket disc and the back line
are `api.addPrimitive` shapes. Earlier versions used CC-BY stadium models (stands, seats, field,
goal, ball) and 22 Quaternius people; they were removed when the template was simplified.

## Files in this folder

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `template.js` | written for this template | made by the studio | ~45 KB | — |
| `pitch.jpg` | drawn procedurally in a browser canvas (mown stripes, wear, grain, IFAB markings 105 × 68 m + 3 m run-off), 2048×1365 JPEG | made by the studio | ~450 KB | — |
| `thumb.png` | generated locally with ComfyUI (Z-Image Turbo), paper-cut prompt, 800×500, quantized | made by the studio | ~171 KB | — |
| `storyboard.svg` | hand-written SVG | made by the studio | ~5 KB | — |

The hotspot section reuses `thumb.png` as its image.
