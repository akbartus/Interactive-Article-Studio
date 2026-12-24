# property-tour — simplification (2026-11-21)

Owner's brief: the property is the hero; no decorative clutter, neighbours, forests or random
people; calm; realistic rather than toy-like.

## Kept (and which text refers to it)
- **The house** (library `modern-house`) — "[12 Linden Road]", every exterior caption.
- **Road (one asphalt strip), pavement, kerb** — "one of [Northside]'s quietest streets".
- **Front path + step, driveway, the car** — "Off-street parking for two cars … a level path to
  the door"; 2D: "Two parking spaces on the drive".
- **Two planting beds by the path** — "a planted front garden".
- **Terrace deck + garden steps** — "A raised timber terrace steps down to a [22] m lawn",
  "a [36] m² timber deck".
- **Old oak + apple tree** — "Mature oak and apple trees"; 2D zoom stops on the oak.
- **Interior set** (`house-interior`) with only named furniture: TV (media wall), sofa + coffee
  table (living room; Poly Haven scans), dining table + 4 chairs ("a table for eight"), bed (main
  bedroom), shelves (study nook). Labels: Hall · study, Living room, Kitchen, Dining, Main bedroom
  — one per room the captions walk through.

## Removed (why)
- 15 road tiles → one asphalt box; far-side pavement.
- 5 neighbour houses, 6 belt trees, street lamp, 2 street trees, front-garden tree, side-lawn
  tree, 3 more front hedges, 2 side shrubs, 7 terrace-planting bushes, 8 border shrubs, pine,
  2 lawn trees — background filler, not in any caption.
- Garden table, 4 chairs, parasol, bench, 3 planters, owner and guest figures — props.
- Interior: armchair, 2 floor lamps, 2 plants, bookcase, designer chair (4 MB), agent figure,
  "Den" label — not named in the 3D captions.

## Camera / look
- "First look" was a reveal-orbit that framed mostly road with the house small at the edge; it is
  now an orbit centred on the house (19→16 m, 5→3.6 m high, −40°→15°, so the car on the drive
  never fills the foreground), same 360 frames.
- Room labels are smaller (0.24 m) and screen-parallel, so they no longer slant across the
  close room shots.
- Garden: apple tree moved to (6, −13), oak to (−6, −16), and the last two garden keys moved to the
  centre line ([3, 2.3, −17] → [0, 8, −33]) so both named trees stay whole in frame (the second
  garden caption used to show a wall of leaves / a crown cut by the frame edge). 2D oak stop updated.
- Muted grass and grade; daylight preset (kloofendal HDRI).

## Realism note
House, car, trees and interior are low-poly library models; nothing photoreal for them is on disk.
Wanted, not downloaded: a CC0/CC-BY photoreal house (glb under ~10 MB), CC0 photoreal trees
(e.g. Poly Haven `tree_small_02`, `fir_sapling`, ~5–20 MB each, heavy), and Poly Haven textures
`asphalt_02`, `concrete_pavement`, `wood_planks_grey` (deck), lawn (1k sets, 2–4 MB each).

## Realism pass (2026-11-21)
The Poly Haven textures/scans named above are now on disk and used where they clearly look more real; see this folder's ASSETS.md ("Realism pass"). Still missing (not on disk): the photoreal models listed above.
