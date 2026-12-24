# architecture-tour — simplification (2026-11-21)

Owner's brief: the house is the hero; no forests of trees, extra buildings or random people; calm;
realistic rather than toy-like.

## Kept (and which text refers to it)
- **[Hollis House]** (library `modern-house`) — the subject of every caption.
- **Front path** — "The front path runs straight from the kerb to a glazed door".
- **Two hedge bushes (street garden)** — "behind a planted strip that is half garden, half pavement".
- **Street: one asphalt strip, kerbs, both pavements** — "From across the street", "from the kerb".
- **Two neighbours (west/east), muted** — dek: "glazed where its neighbours have garage doors";
  verdict "a modest house".
- **Two houses opposite, muted** — "looks back across the street at the [Northside] rooftops"
  (the roof shot frames exactly these two).
- **One visitor on the path** — scale for the front-path caption.
- **Cut-away plinth + ground floor (`house-interior`) + sofa and coffee table (Poly Haven)** —
  "Lift the roof", "The living room takes the full street front". Labels: Living room, Kitchen
  (the two rooms the captions name), now smaller and screen-parallel.

## Removed (why)
- 16 road tiles + crossing → one asphalt box (same look, 16 fewer models).
- 6 more neighbour houses, 8 street trees, 7 garden trees, 8-tree belt, 3 trees and 2 shrubs
  round the cut-away — background filler; nothing in the text mentions them.
- 3 street lamps, 2 benches, 2 parked cars, bicycle, 3 extra passers-by — props.
- Cut-away: TV, floor lamp, plant, armchair, dining table + 4 chairs, bed, bookcase, study chair,
  two residents, "Dining" and "Bedroom" labels — the captions only name the living room and kitchen.
- All three exterior 3D labels ("Timber-finned stair tower", "Roof terrace", "Street garden") —
  the captions name each part; the labels hung in every shot and slanted across the roof shot.

## Camera / look
- Verdict orbit tightened (radius 30→24 / 20→18 m, height 17→12 m) so the house fills the frame.
- Light: `daylight` preset (kloofendal HDRI), warm late-afternoon sun at 32° from the west corner,
  muted grade, gentle depth fog. (The `golden` preset was tried: it tinted the white house pink,
  against the caption "a white day wing".)

## Realism note
The house, neighbours and cut-away are low-poly library models; no realistic house is on disk.
Wanted, not downloaded: a CC0/CC-BY photoreal modern house model (glb, under ~10 MB; Poly Haven
has no buildings), and Poly Haven textures `asphalt_02`, `concrete_pavement` and a lawn texture
such as `aerial_grass_rock` (1k JPG sets, 2–4 MB each) for street, pavement and lawn.

## Realism pass (2026-11-21)
The Poly Haven textures/scans named above are now on disk and used where they clearly look more real; see this folder's ASSETS.md ("Realism pass"). Still missing (not on disk): the photoreal models listed above.
