# data-story — assets

| File | Source | License | Size | Credit |
|---|---|---|---|---|
| `template.js` | written for this project | project license | ~18 KB | Interactive Article Studio |
| `storyboard.svg` | hand-written SVG | project license | ~4 KB | Interactive Article Studio |
| `thumb.png` | generated locally with ComfyUI (Z-Image Turbo, paper-cut prompt) | made by the project | ~200 KB (800x500) | Interactive Article Studio |

The dataset ("How one city's commute changed, 2015–2025") is fictional sample data.

## Shared library assets used (`assets/library/`, credits in `assets/library/CREDITS.md`)

| Asset | Licence | Use |
|---|---|---|
| `hdri/studio_small_08_1k.hdr` (via `setLighting("studio")`) | CC0 (Poly Haven) | soft studio light and reflections |

No library models: the chart itself (floor, base, wall, gridlines, columns, value labels,
pointer) is built from primitives — that is the data graphic. The skyline, plaza furniture and
icon models were removed when the template was simplified.
