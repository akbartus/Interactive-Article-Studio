# WebSplat — brand mark

A sub-brand of **LogicPals**, drawn to sit in the same family.

## The idea

The mark is four concentric ellipses: the **isodensity contours of a 2D
gaussian**, which is exactly the primitive this app renders. A splat, drawn in
section. It carries the LogicPals palette — navy core through blue to a pale
tint — and keeps the navy/blue wordmark split, `Web` / `Splat`.

It is **1.82 : 1**, not square. Sized into a square box it becomes a sliver in
a mostly-empty frame, which is why the topbar uses 40 × 22 rather than 30 × 30
and the viewBox is cropped to the shape.

## Files

| File | Use |
|---|---|
| `websplat-logo.svg` | full lockup (mark + wordmark + rule), light backgrounds |
| `websplat-logo-dark.svg` | full lockup for dark backgrounds |
| `websplat-mark.svg` | the tile mark alone — app icon, social avatar, 240 px+ |
| `websplat-favicon.svg` | simplified mark (fewer scatter dots, thicker spine) for ≤ 64 px; wired into every page as the tab icon |

All are SVG, so they scale without loss; rasterise to PNG at whatever size a
target needs.

## Palette (shared with LogicPals)

| Name | Hex | Role |
|---|---|---|
| Navy | `#12245b` | wordmark "Splat", tile gradient start, dark type |
| Blue | `#1a73e8` | wordmark "works", primary accent (matches the app's `--blue`) |
| Sky | `#4d97f7` | tile gradient end, dark-mode accent |
| Slate | `#5b6b8c` | subtitle / secondary text |
| Tint | `#e8f0fe` | soft fills (matches the app's `--blue-tint`) |

The tile gradient runs navy → blue → sky on the top-left→bottom-right diagonal,
the same direction LogicPals shades its `p`.

## Clear space & minimum size

- Keep clear space of at least half the tile's width on all sides.
- The mark stays legible down to **32 px** (verified); below that, prefer a
  solid-blue tile with a plain white "S" if you need it smaller.
- Don't recolour the wordmark halves, stretch the tile, or add effects — the
  scatter dots are the only "motion" the mark needs.

## Relationship to the app  *(applied in 1.8.0)*

The app now wears the brand rather than approximating it:

- The **mark itself** sits in every page's topbar (`brand/websplat-mark.svg`)
  in place of the old four-square CSS glyph, with the name split
  **Splat** (navy) / **works** (blue) to match the lockup.
- The **topbar hairline** is the mark's own gradient, navy → blue → sky,
  replacing the Google blue/red/yellow/green bar.
- **Ink is navy-tinted**: `--ink #14213f`, `--ink-2 #4a5978`, `--ink-3 #7c88a3`,
  so headings and body copy sit in the same family as the logo instead of
  neutral grey.
- **Surfaces carry a faint cool cast** (`--bg #eef1f7`, `--surface-2 #f6f8fc`,
  `--line #d3d9e6`) so white cards read as warm against them.
- `--navy`, `--blue` and `--sky` are first-class CSS variables, so any new
  component can reach for the brand directly.

Red / yellow / green survive only as **status** colours (errors, warnings, the
backend badge) — they carry meaning, not identity.


## Wordmark spacing

The full lockup keeps the descender of the **p** in "Splat" clear of the
"GAUSSIAN SPLATS" subtitle: baseline of the wordmark at y=172, subtitle at
y=238 — a 66 px gap at the 116 px type size. If you re-typeset the lockup, keep
at least half the cap-height of the subtitle between the two rows so no
descender touches the caps below.

## Mark variations

The shipping mark is **A**. Five alternatives are in `brand/variations/`;
any can replace `websplat-mark.svg` and `websplat-favicon.svg`.

| | Direction | Note |
|---|---|---|
| **A** | chrome removed, scatter tail kept *(shipping)* | the mark as it was, minus the browser dots and rule |
| **B** | bare S, no tail | quietest; the tail is what says "splat", so this reads more like a letter |
| **C** | light tile, gradient S | inverts the weight — good on dark UI, weaker as an app icon |
| **D** | circular tile | softer; loses the family resemblance to LogicPals' rounded square |
| **E** | S within a splat cloud | more atmosphere, busier at 32 px |
| **F** | navy tile, gradient S | the most contrast; the S reads lighter than the tile rather than white |

Every one was checked at 32 px.

## Why the browser chrome went

The 2.0.0 mark added three window dots and a title-bar rule above the S, so
the glyph would say *Web* as well as *Splat*. It was doing real conceptual
work and it crowded the mark — at 32 px the dots became noise above an
already-detailed S. The name carries "Web"; the mark does not have to.
