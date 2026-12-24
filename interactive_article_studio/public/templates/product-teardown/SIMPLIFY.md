# product-teardown — simplification (2026-11-21)

Owner's brief: the product is the hero; no decorative 3D clutter; calm; realistic, not toy-like.

## Kept (and which text refers to it)
- **The speaker, assembled** — every "The finished product" and "Back together" caption. Now a clean
  product-render model (matte cabinet, knit grille, light bar) instead of the toy-like library
  `speaker` (a PA box with a cartoon woofer that contradicted "knit fabric grille").
- **Status light bar** — "A thin light bar along the top edge … glows when the wake word is heard".
- **Coffee table** (Poly Haven scan) — "set on a coffee table"; **sofa** (Poly Haven scan) — the
  "living room" the first caption and the 2D alt text name; also gives scale.
- **Exploded view: six parts + red assembly axis + six part labels with leaders** — one caption per
  part ("1 · The cabinet" … "6 · The front grille"), "Pulled apart along the red line".
- Inside the parts only what a caption names: bass port, foam, battery + glue strip, processor,
  heat spreader, memory, storage, Wi-Fi module, amplifier, woofer magnet/coil/cone, tweeter,
  four mics, the twelve LEDs (now one glowing ring), grille + light bar.
- Studio light (studio HDRI) + one cool rim spot on the exploded view; depth fog keeps the two
  sets apart.

## Removed (why)
- Armchair, floor lamp (+ its point light), potted plant — room filler, never mentioned.
- Smartphone and headphones on the table — props, never mentioned.
- Six capacitors on the logic board — not in the caption; read as noise at that size.
- Twelve separate LED spheres → one LED ring (same look, 11 fewer draw calls).
- Big slanted "fig. 1" title label over the exploded view — duplicated the caption.

## Camera / captions
- "Back together" used to show empty fog for its first caption ("Six layers, about 160
  components…") while the camera flew from the exploded view to the room. It now holds on the six
  layers for that caption, then flies; captions 2 and 3 start when the room is in frame
  (frames 185 and 262, same scroll length).

## Realism note
No realistic smart-speaker model is on disk (`boombox` is a toy-like retro radio). Wanted, not
downloaded: a CC0 photoreal fabric smart-speaker model (~2–5 MB glb) and Poly Haven `fabric_knit`
/ `wood_floor_deck` textures (1k, ~2 MB each) for the grille and floor.

## Realism pass (2026-11-21)
The Poly Haven textures/scans named above are now on disk and used where they clearly look more real; see this folder's ASSETS.md ("Realism pass"). Still missing (not on disk): the photoreal models listed above.
