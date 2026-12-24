# Changelog

Splatworks uses semantic versioning from 1.1.0 onward. The current version is
in `version.js` and shows in every page's topbar.

- **MAJOR** — a stored artefact stops loading, or a stage's output means
  something different than it used to
- **MINOR** — a new stage, a change to what training or export produces, or a
  change to the stages a user navigates
- **PATCH** — fixes and UI work that leave outputs byte-identical

This is separate from the per-file cache-busting stamps (`?v=` and
`data-seq-build`). Those answer "is this browser holding a stale file"; the
version answers "which release is this", and the two move on different
schedules.

---

## 2.6.0 — 2026-09-03

### Changed — stage icons are small scenes

Five directions were drawn and compared — tile badges, isometric planes,
duotone blocks, medallions, and scenes. The scene set shipped: each icon is a
small illustration of what the stage *does*, rather than one object standing
for it.

| | |
|---|---|
| **Simple GS** | a camera rig with sightlines converging on the splat they resolve |
| **FreeSplatter** | a stack of photos, one arrow, one splat — nothing between |
| **360 GS** | a sphere beside the flat faces cut from it |
| **FlipBook GS** | receding frames on a timeline, the front one playing |
| **Viewer** | a splat through a lens, a few scattering free |
| **GPU vs CPU** | the same splat rendered by two backends, side by side |

Filled in the brand palette with gradients on the subject, and verified at 96,
34 and 22 px by rendering them **through the shipping module** rather than from
the design script — so what was checked is what runs.

Eighteen gradient ids across the six icons, all unique per instance. That
matters because SVG resolves `url(#id)` against the whole document: shared ids
would make every icon on the landing page paint with the first one's colours,
silently.

---

## 2.5.0 — 2026-09-03

### Changed — stage icons, in the palette

The single-stroke set was legible but generic — it would have suited any photo
app. The icons are now filled shapes in the brand palette with a gradient on
whichever element is the subject, and each shows the stage's **input and its
output** rather than a single object:

| | |
|---|---|
| **Simple GS** | three camera frames arcing over the splat they resolve into |
| **FreeSplatter** | a small stack of photos beside one splat — no loop between |
| **360 GS** | a gradient sphere with its meridian, and two flat faces cut from it |
| **FlipBook GS** | three receding frames, the front one playing |
| **Viewer** | a splat seen through a lens |
| **GPU vs CPU** | two panels compared |

Checked at 96, 34 and 22 px — the three sizes the app actually uses.

### Fixed before it shipped — gradient id collisions

SVG resolves `url(#id)` against the whole **document**, not the element it sits
in. Five icons on the landing page sharing a gradient id would every one paint
with whichever the browser found first: all the same colour, and nothing in the
console to say why. The definitions carry an `__ID__` placeholder and
`websplatIconSvg` stamps a per-instance suffix on each call. The test builds two
icons and asserts they share no id and that every `url()` resolves inside its
own `<svg>`.

---

## 2.4.1 — 2026-09-03

### Changed — stage icons

Three sets were drawn and compared: the splat shape plus its input, familiar
primitives, and every icon built from the logo's own ellipse. The third had the
strongest family resemblance but *Simple GS* and *Viewer* came out nearly
identical, and an icon set whose members cannot be told apart has failed at the
only thing it does.

Shipped the familiar-primitive set: **camera**, **overlapping frames**,
**globe**, **filmstrip**, **eye**, **activity**. They are immediately legible
because they borrow shapes people already know, and each is one or two paths.

The swap touched only `js/icons.js` — the landing menu and all seven page
headers pick it up automatically, because the icons are injected into
`[data-icon]` slots rather than pasted into each page. That was the point of
doing it that way, and the full suite passed with no other change.

---

## 2.4.0 — 2026-09-03

### Changed — new mark: a gaussian in section

Four concentric ellipses — the isodensity contours of a 2D gaussian, which is
the primitive this app actually renders. Recoloured from the supplied purple
into the brand palette: navy `#12245b` core, through `#3f86ec` and `#9cc2f8`,
to a `#dbe7fb` outer ring. Measured off the original: −20° rotation, 2.5 : 1
axis ratio, ring scales 1 / 0.74 / 0.50 / 0.27.

Two things the rebuild had to get right:

- **The mark is 1.82 : 1, not square.** In a square box it rendered as a sliver
  in a mostly-empty frame — at 28 px in the topbar it was a speck. The viewBox
  is cropped to the shape and the topbar uses 40 × 22.
- **The favicon keeps a tile.** Four pale concentric rings on white vanish at
  32 px, so the favicon inverts them — white rings on a navy-to-blue tile —
  which holds. It uses `fill-opacity` rather than 8-digit hex, because
  `#ffffff22` is ignored by some renderers and paints fully opaque; the first
  attempt collapsed into one white ellipse for exactly that reason.

Mark, favicon, and both lockups updated; the dark lockup inverts the ring order
so the core glows rather than disappears.

---

## 2.3.0 — 2026-09-03

### Changed — simpler icons, defined once

The landing icons were hand-drawn, filled, multi-part shapes that needed
redrawing to work at two sizes. Replaced with single-stroke outlines in the
Feather / Lucide convention — 24×24, 2 px, round caps — using that set's common
vocabulary: **camera** (Simple GS), **layers** (FreeSplatter), **globe**
(360 GS), **film** (FlipBook GS), **eye** (Viewer), **activity** (GPU vs CPU).
They read at 22 px in a header and 34 px in the menu without change, and take
`currentColor` so one definition serves every context.

They live in `js/icons.js` and are injected into `[data-icon]` slots. Two
copies of an icon set is one copy that is wrong, so the menu and the page
headers now cannot disagree — a test checks they use the same keys.

### Changed — each page announces its stage

Every page header now shows its stage icon with the name left-aligned beneath
it — the same icon the menu used to get there. The landing menu items are
left-aligned under their icons too, rather than centred.

---

## 2.2.0 — 2026-09-03

### Added — draggable column widths

Every stage is a CSS grid (`rail | stage | telemetry`, or `rail | stage` on the
Viewer) whose widths were fixed in the stylesheet — a guess about what each
person needs. Someone reading a long log wants a wide third column; someone
framing a render wants the middle one. `js/columns.js` puts a drag handle
between each pair.

Four decisions worth recording:

- The handles are **real grid tracks**, not absolutely-positioned overlays, so
  they cannot drift out of alignment when the layout reflows.
- Widths **persist per page** in localStorage. A width that resets on every
  visit is worse than no control.
- Only the side columns are sized; the middle stays `minmax(0,1fr)` and absorbs
  the difference, so the layout keeps fitting the window.
- Dragging fires a `resize` event, because the canvases size themselves from
  their CSS box and would otherwise stay stretched until the next window
  resize.

Double-click a handle to reset it to the stylesheet width; it is focusable and
arrow keys nudge it. Below 900 px the grid stacks and the handles hide.

### Changed — the topbar carries the page, not the product

The stage nav put a copy of the whole product in every page's header. The
landing page is the index now, so each stage needs a way *back* and its own
identity instead: a **back arrow** to `index.html`, the logo (also a link home)
with the version immediately after it, the **page name**, and whatever status
that page actually has — *Idle*, *Backend: webgpu*, *Device: WebGPU ready*.
Pages with no status show none. The Simple GS step strip stays, since it is
navigation *within* a stage.

### Changed — geometric landing background

An isometric lattice whose cells dissolve left-to-right: crisp outlined
diamonds, then filled ones, then soft gaussians. Same idea as before — the
app's own transformation — in pure geometry, and fading at the edges so the
menu stays readable.

---

## 2.1.2 — 2026-09-03

### Fixed — every topbar still read "Splatworks"

Spotted in a screenshot. The tab titles, nav and copy all said WebSplat, but
the wordmark itself did not — because it splits the name across two elements
(`<b>Splat</b>works`), so the literal string "Splatworks" never appeared and
the 2.0.0 rename never saw it. Eight pages, all showing the old name in the
most visible place there is.

`tests/ui.test.js` now asserts the halves rather than the whole string, and
sweeps every page for the old spelling.

### Fixed — the background shell was still hiding the model

1.8.1 removed a **distant** shell by finding the radial gap between it and the
subject. The reported case is a different shape: a tabletop capture where the
backdrop sits a little *behind* the subject, so there is **no gap** — and the
shell was ~64% of the cloud, so the 10% percentile fallback could not reach it
either. The result was a dark sphere you had to fly inside.

The radial histogram still separates them: the subject is one hump, the shell
another, with a **valley** between. Auto now tries the gap test first (distant
shells) and the valley test second (adjacent ones). Measured on the reported
shape — shell at 1.4–3.2× the subject radius, 64% of the cloud — it removes the
shell entirely while keeping **4000 of 4000** subject splats, and leaves a
solid object with no shell untouched.

The **Background** control also gained a usable range: *Auto*, keep nearest
75% / 50% / 30%, or *Keep everything*. `auto` and `off` are now explicit
sentinels rather than the magic numbers `0.9` and `1`, which had made "keep
everything" and "trim a little" nearly the same setting.

### Changed — FreeSplatter diagnostics moved

**Diagnostics** and the run log moved from under the Reconstruct button to the
third column, with the other readouts.

---

## 2.1.1 — 2026-09-03

### Fixed — the old icon kept showing after the rename

The favicon file and every page's link were correct — the bare splat-S, no
browser chrome, pointing at `brand/websplat-favicon.svg`. What was wrong is
that **the favicon was the only asset on the page with no `?v=`**. Every script
carried one; the icon did not. Browsers cache favicons harder than almost
anything else and will keep serving one across a hard reload, so the pre-rename
icon simply stayed.

Both brand assets — the favicon and the topbar mark — are now versioned like
the scripts.

### Added — `bump-version.sh`

The version is in `js/version.js`, but it is *also* the cache-buster on every
script and asset. Updating those by hand is exactly how this shipped: the
scripts moved and the icon did not. One command now moves all of them:

```
./bump-version.sh 2.1.1
```

`tests/nav.test.js` gained the matching check: every `brand/*.svg` reference on
every page must carry a `?v=` **equal to the current version**. A stale or
missing one now fails the suite rather than shipping an invisible change.

---

## 2.1.0 — 2026-09-03

### Fixed — "Send to trainer" went to the wrong page

`camera-poses.js` still navigated to `index.html`, which stopped being the
trainer in 1.9.0 and is now the landing page. Every hand-off from the camera
solve dropped you on the front door instead of step 2. Now goes to
`train.html`.

### Changed — `poses.html` → `camera-poses.html`

Renamed with its script (`js/camera-poses.js`); every link, hand-off and test
follows.

### Changed — the Simple GS steps sit below the main nav

The two steps used to live inside the topbar beside the product nav, which read
as two more top-level destinations. They now sit in their own band directly
beneath it, labelled **SIMPLE GS**, so it is clear they belong to that stage
only.

### Changed — trimmed each stage

- **Simple GS** — removed the *Run SfM on demo renders* button and its handler.
  The **Reconstruction** stats moved to the third column, above Status, where
  the other readouts already were. Removed the hand-off and training-resolution
  explanations.
- **FreeSplatter** — removed the **Device** panel entirely and the two
  paragraphs below the viewer.
- **360 GS** — removed the four explanatory paragraphs.
- **FlipBook GS** — removed the rasteriser and per-frame-conversion notes, and
  the whole **Save / Load sequence** feature: the controls, the handlers, and
  the 194-line `.swseq` reader/writer.

### Changed — logo

The mark is now the splat-S alone, without the browser chrome, everywhere it
appears.

---

### A note on how this was done

The first pass at removing the prose used `<p class="hint">.*?FRAGMENT.*?</p>`
with `re.S`. That is wrong: the leading `.*?` can start at an *earlier*
paragraph and swallow everything up to the fragment. It silently deleted 35
element ids from `sequence.html` — which the id audit caught, not the eye. The
page was restored and the removals redone with a pattern that cannot cross a
`</p>`, plus a guard that refuses any match containing a second `<p`.

---

## 2.0.1 — 2026-09-03

### Changed — the browser chrome is out of the mark

2.0.0 put three window dots and a title-bar rule above the splat-S, so the
glyph would say *Web* as well as *Splat*. It was doing real conceptual work and
it crowded the mark — at 32 px the dots read as noise above an already-detailed
S. Removed. The name carries "Web"; the mark does not have to.

The S and its scatter tail are unchanged, so the lockup, mark and favicon are
the 2.0.0 design minus the chrome.

Five alternatives are in `brand/variations/`, each checked at 32 px: bare S
with no tail, a light tile with a gradient S, a circular tile, an S set within
a wider splat cloud, and a navy tile with a gradient S. `brand/README.md`
compares them and records why the chrome went, so it does not get re-added.

---

## 2.0.0 — 2026-09-03

### Changed — the project is now **WebSplat**

Renamed throughout: page titles, nav, body copy, the version constant
(`WEBSPLAT_VERSION`), the IndexedDB database, the brand assets and the docs.
A major version because the name is the most externally visible thing there is.

**New logo.** The mark keeps the rounded tile, the navy→blue→sky gradient and
the splat-built **S** — "Splat" is still the name, and the S reads at 32 px.
What is new is the **browser chrome**: three window dots above a title-bar rule,
so the mark says *Web* and *Splat* in one glyph rather than only the second
half. The wordmark splits **Web** (navy) / **Splat** (blue).

I first tried building a **W** from gaussians, to match the new initial. It
does not work: an S is one continuous stroke, so overlapping blobs trace it,
but a W has four sharp vertices that blobs round away into a flower. Kept the S
and encoded "Web" as the frame instead.

### Compatibility

`.splatv` files carry their flipbook metadata under a `splatworks` key. Every
file exported before today has it, and a viewer that stopped recognising it
would quietly downgrade those files from one-page-at-a-time playback to a
cross-faded blur — **with no error**. So the exporter now writes `websplat` and
the viewer reads **either**. `tests/nav.test.js` pins both halves, along with
the three IndexedDB names agreeing so the stage hand-offs keep working.

---

## 1.10.0 — 2026-09-03

### Changed — landing page

- **Everything centred**: mark, wordmark and version stacked at the top, five
  menu items in one centred row beneath.
- **Smaller items** — 152 px each, icon over a two-word label, no paragraphs.
- **New background**: the same abstract scene rendered twice, photograph on the
  left and gaussian splats on the right with a seam between them, in the style
  of the usual 3DGS comparison shot.
- **Removed**: the tagline, the WebGPU note, and the Docs and Changelog links.
- **Icons redrawn.** Every one now carries the two stacked input frames as its
  left half, with a different right half per stage: a dashed orbit for Simple
  GS, a splat cluster for FreeSplatter, a sliced sphere for 360 GS, a play
  frame for FlipBook GS, a lens for the Viewer.

### Changed — GS Viewer is now **Viewer**

Renamed throughout: nav, titles, subtitles, hand-off buttons and body copy.

### Changed — every stage shares one layout

Simple GS always used the `rail · stage · telemetry` three-column shell; the
others were two-column scrolling documents, so each read like a different
product. Now:

- **FreeSplatter** — Model / Views / Reconstruct · the preview · Device
- **360 GS** — Panoramas / Slice / Send on · the faces · Progress
- **FlipBook GS** — Frames / Depth options · the preview · Progress
- **Viewer** — controls · the canvas *(two columns; it has no telemetry)*

Controls on the left, the thing you are looking at in the middle, progress and
output on the right. Each page's bespoke `#spl` / `#pan` / `#seq` / `#vwrap`
grid was removed rather than left to fight the shell, and every control id
survived the move — the id audit and `tests/nav.test.js` both check it.

---

## 1.9.2 — 2026-09-03

### Fixed — Verify GPU vs CPU: a real trainer bug, not a page bug

1.9.1 corrected the parity page's config keys and message protocol, and it
still failed with the same WebGPU error. Those were real faults, but not *the*
fault. Traced properly this time — by stubbing a GPU device and driving the
worker headlessly until it threw:

**When no gaussian lands in any tile (`M = 0`), the sorter returned early with
`this.valA` as the id buffer — but `valA` is allocated by `_ensureInst`, which
is only reached *after* that return.** On a first frame where nothing is yet
visible, it was `undefined`, and the forward pass failed to bind it.

This is a trainer bug, not a parity-page bug. It is reachable from the app
whenever a scene starts out invisible — a small synthetic scene, a bad initial
pose, a camera facing away. It surfaced here only because the parity page uses
a deliberately tiny scene, and because the app defaults to **GPU-resident**
training while the parity page forces the non-resident path.

Also: **both** `_bind` implementations now name the missing buffer and the bind
group it belongs to. WebGPU's own message — *"Failed to read the 'buffer'
property from 'GPUBufferBinding': Required member is undefined"* — identifies
neither, in a file with a dozen bind groups. That is what made three attempts
necessary.

### Changed — the landing page, redesigned

- **Five equal blocks**, one per stage, centred with a drawn icon each —
  an orbiting camera, frames collapsing to a result, a sphere unwrapping into
  faces, stacked frames with a play mark, an eye over splats — instead of text
  abbreviations.
- **The Simple GS 1/2 steps are gone** from this page. Someone choosing a route
  does not need to know it has two screens; they enter at step 1, which carries
  the strip itself.
- **A background that states the product**: a generated point cloud on the left
  resolving into soft gaussian splats on the right, in the brand palette,
  fading at the edges so text stays readable (`brand/hero-splats.svg`).
- Blocks are translucent over it, and still fit one screen with no scrolling at
  desktop width.

---

## 1.9.1 — 2026-09-03

### Fixed — Verify GPU vs CPU could never run

It failed with *"Failed to read the 'buffer' property from 'GPUBufferBinding':
Required member is undefined"*. The page's config used **invented key names**:
it sent `densifyEnabled`, `residentTraining` and `coarseToFine`, while the
worker reads `densifyFrom` / `densifyUntil`, `residentGPU` and `progressive`.
Every one was silently ignored — so GPU-resident mode stayed **on**, and the run
died binding a resident buffer the non-resident setup had never allocated.

The message protocol was wrong too, in the same way: the page listened for
`iter` and `exported`, which the worker never emits, so even with a valid
config it would have hung waiting for a reply. Both halves are now checked
against the worker rather than assumed:

- Config keys are the worker's own (`residentGPU: false`, densification
  disabled by pushing its window past the run, every fast path off so the
  comparison is like-for-like).
- The flow is `ready → start → progress… → done → exportModel → model`, using
  only types the worker actually emits and handles.

`tests/parity.test.mjs` (20 assertions) enforces the agreement: every config
key must be one the worker reads, every message type must exist on the other
side, and every array compared must be one the `model` reply contains. Two
files agreeing on a protocol by assumption is what broke this.

### Changed — the landing page fits one screen, and lost its nav bar

`index.html` carried the same top nav as every stage, which is odd on the page
whose job is to *introduce* that nav — and between a tall hero, two stacked
grids and a footnote block it ran past 1000 px, so it scrolled.

Rebuilt as a fixed-height column: a compact header, **all five stages in a
single row**, and a slim footer carrying the WebGPU note, the diagnostic and
the docs links. `overflow:hidden` at desktop width, so it cannot scroll; below
1180 px it drops to three across and re-enables scrolling rather than clipping,
and a short-viewport query trims the header so the row still fits. Same
palette throughout — navy, blue, sky and the blue tints.

---

## 1.9.0 — 2026-09-03

### Changed — a home page, and one page per stage

`index.html` was the Trainer, so the app had no front door and the trainer was
sharing an address with the product.

- **`index.html` is now a home page**: a short statement of what Splatworks
  does, then a tile per stage with what each takes, how long it runs and what
  it is best for — plus the Simple GS two-step strip, the GPU-vs-CPU
  diagnostic, and a note on the WebGPU secure-context requirement and the two
  optional model downloads.
- **The Trainer moved to `train.html`.** Every link, the Simple GS step strip
  and the Poses hand-off follow it.
- **Renamed**: Fast GS → **FreeSplatter**, Dynamic GS → **FlipBook GS**, in the
  nav, page titles, subtitles and body copy.
- The nav is now six items, **Home** first.

### Changed — Advanced sections on every stage

Each page kept only the decisions that matter in the main flow; the rest is
behind a collapsed **Advanced**, matching the Trainer:

- **Simple GS (poses)** — feature engine, field of view.
- **FreeSplatter** — framing, GPU submission budget (Diagnostics was already
  collapsed).
- **360 GS** — face field of view, face resolution.
- **GS Viewer** — playback loop mode and render quality, in an inline popover
  so the control row stays short.
- **FlipBook GS** already had one; unchanged.

No control was removed — every id is still present and wired, which the page
audit and `tests/nav.test.js` both check.

---

## 1.8.1 — 2026-09-03

### Fixed — Fast GS results were hidden inside a black box

Two faults compounding. FreeSplatter emits one gaussian **per pixel per view**,
so every background pixel becomes a splat — and background *depth* is the least
reliable thing the network predicts. Those land far behind the subject and form
a dark shell around it.

- `writeSplat` kept every splat above opacity 0.02, shell included.
- The preview framed the camera at **max distance from the mean × 2.2**, which
  parked it *outside* that shell, looking at its back face. Measured on a
  synthetic case: **88 units out from a subject of radius 1**. Scrolling inside
  revealed the reconstruction, which is exactly what was reported.

**Background trim.** A fixed percentile was tried first and was the wrong tool —
the shell can be a few percent of the cloud or a third of it, depending how much
of each photo was background, so any fixed cut is either too weak or eats the
subject. Instead the trim finds the **radial gap**: subject and shell are always
separated by a large jump in radius, because nothing physical sits between them.
On the test case it removes the shell exactly, keeping **2000 of 2000** subject
splats. Where there is no clear gap — a scene capture, where the background *is*
the subject — it falls back to a percentile and only clips genuine outliers.

**Robust framing.** Median centre and 80th-percentile radius instead of mean and
max. On the same case the camera now sits **2.23 units out instead of 88** — 40×
closer.

The control is in the viewer HUD: *Trim far shell* (default), *Trim outliers
only*, *Keep everything*. The raw gaussians stay in memory, so changing it
re-trims and reframes instantly rather than re-running the network.

`tests/splatframing.test.mjs` (16 assertions) builds a subject-plus-shell cloud
and measures both the trim and both framings.

---

## 1.8.0 — 2026-09-03

### Changed — the app now wears the brand

The logo existed in `brand/` but the product still drew a four-square CSS glyph
and Google's blue/red/yellow/green hairline, so the identity was in the repo
and not on screen. Now:

- **The mark is in every topbar**, replacing the glyph, with the name split
  **Splat** (navy `#12245b`) / **works** (blue `#1a73e8`) to match the lockup.
  The favicon was already linked; both now point at the curved-S mark.
- **The topbar hairline is the mark's own gradient** — navy → blue → sky —
  instead of the four-colour Google bar.
- **Ink is navy-tinted**: `--ink` `#14213f`, `--ink-2` `#4a5978`, `--ink-3`
  `#7c88a3`. Headings and body copy now sit in the logo's family rather than
  neutral grey.
- **Surfaces take a faint cool cast** (`--bg` `#eef1f7`, `--surface-2`
  `#f6f8fc`, `--line` `#d3d9e6`) so white cards read warm against them.
- `--navy`, `--blue` and `--sky` are first-class variables, so new components
  can reach for the brand directly.

Red, yellow and green survive only as **status** colours — errors, warnings,
the backend badge. They carry meaning, not identity.

`tests/ui.test.js` now checks every page shows the mark and links the favicon,
that no four-square glyph survives, that the hairline is the brand gradient,
and — generally — that every CSS variable used is actually defined, since an
undefined one silently drops a component's colour.

---

## 1.7.2 — 2026-09-03

### Changed — the mark's S actually reads as an S

The splat-S had a straight diagonal waist, which read as a 5 or a Z. Reshaped
it into two genuine curved bowls — the top hooks up and left, the waist pinches
in, the bottom curls back — by tracing an S spine and placing the gaussians
along it. Applied to the full lockup (light and dark), the standalone mark and
the favicon; still legible at 32 px.

---

## 1.7.1 — 2026-09-03

### Fixed — wordmark rows overlapped, and added logo variations

The descender of the **p** in "Splat" was nearly touching the **SS** of
"GAUSSIAN SPLATS" beneath it — the two rows were only 44 px apart at a 116 px
type size. Opened the gap to 66 px (wordmark baseline 172, subtitle 238) in both
the light and dark lockups, and documented a minimum row gap so a re-typeset
cannot reintroduce it.

### Added — six mark variations

`brand/variations/` and a contact sheet: A (S from splats, current), B (solid S
+ scatter burst), C (single gaussian orb), D (splat cluster), E (isometric splat
cube), F (SW monogram). Any drops into the lockup or favicon. `brand/README.md`
compares them and recommends B for the crispest icon, A to keep the concept
literal.

---

## 1.7.0 — 2026-09-03

### Added — a proper logo, in the LogicPals family

Splatworks now has a real mark instead of the four-square glyph, drawn as a
sub-brand of LogicPals: the same rounded-square tile, the same navy→blue
palette, and the same navy/blue wordmark split (`Splat` / `works`, mirroring
`Logic` / `Pals`). Where the LogicPals mark encloses a chip, this one builds an
**S from overlapping gaussian splats** that scatter free toward the bright
corner of the tile — the app's own primitive, and a pun on the name.

In `brand/`: the full lockup (`splatworks-logo.svg`), a dark-background variant,
the mark alone, a simplified favicon that stays legible to 32 px, a palette
sheet, and `brand/README.md` with usage. The favicon is wired into every page's
tab. `--blue` `#1a73e8` is already the app's primary colour, so the mark needs
no palette change to fit the existing UI.

---

## 1.6.1 — 2026-09-03

### Fixed — live config patch crashed with "Cannot create property '_optExtras' on string 'auto'"

Mine, and it fired on **every pause/resume and every slider change** once a run
was going — so in practice, immediately.

`applyConfig` copied every field of a live setConfig patch onto the trainer
with a blanket `this[k] = v`. That was harmless until the config grew a
`backend` field ("auto" | "cpu", added in 1.5.3 for the CPU selector): the copy
overwrote `this.backend` — the live GPU/CPU backend **object** — with the
string `"auto"`, and the next `_applyOptExtras` threw trying to set
`_optExtras` on a string.

`backend` and `recipe` are both chosen once at init and cannot change mid-run,
so neither belongs in a live patch; both are now skipped. And the copy loop
now refuses to overwrite any field that currently holds a function or an
object with a non-object value, so no future config field can clobber a live
handle this way again.

`tests/applyconfig.test.js` (7 assertions) reconstructs the real copy loop,
reproduces the crash on the old form, and confirms a realistic patch —
`backend`, `recipe` and scalars together — now leaves the backend object intact
while still applying the scalars.

---

## 1.6.0 — 2026-09-03

### Changed — one "Training recipe" switch; the original trainer is the default

The author supplied the pre-versioning source and asked for its behaviour back.
Diffing it against 1.5.4 found **five** things that differed at default
settings, every one of them mine:

| | original | what 1.5.4 did |
|---|---|---|
| densify signal | per-pixel `\|gu\|+\|gv\|` | norm of net gradient (1.4.4) |
| extent for thresholds | camera hull | point cloud (1.5.1) |
| scale floor | none | 10⁻⁴ × extent, always on (1.5.0) |
| binning radius | fixed 3σ | opacity-aware (1.2.4) |
| size control | every pass | skipped on the reset pass (1.2.1) |

Each was added on its own, with a reason, and never evaluated together against
the original. The author reported the original worked and the composite did
not. That is a fair verdict on the process, and the fix is structural rather
than another adjustment:

**Training recipe** — one selector, up front:
- **Splatworks original** *(default)* — all five restored, plus classic density
  control and the opacity reset. Byte-for-byte the pre-1.1 trainer's choices.
- **Reference 3DGS** — the paper's statistic and scene-extent thresholds,
  scale floor on.
- **MCMC** — Splat.js / 3DGS-MCMC growth with the L1 regulariser.
- **Custom** — the three method controls unlock.

The recipe resolves before anything reads the options, and the binning radius
now reaches the GPU preprocess through `Cam.shcfg.w`, so all three code paths
(GPU, worker CPU, preview CPU) follow it. The log prints the recipe and each
flag. The position learning rate stays on the camera hull under every recipe
(the 1.5.4 fix).

### Added — a ceiling control

`Ceiling` in the main panel: 2×–16× the budget, default 4×, capped at what the
device can hold and saying so in the readout.

### Fixed — "the loss goes up and down"

Each sample is the loss of ONE randomly chosen view, and views differ — a
close-up of textured wall and a view of flat ceiling can be a factor of two
apart on the same model. The raw trace always zig-zags; that is the view order,
not the training. It is now drawn faint, with a 25-sample moving average in
bold carrying the trend.

### Fixed — the free orbit looked at air

1.4.1 put the orbit *inside* the room, which was right, but it still orbited
*around* the capture centroid — looking at the empty middle of the room, the
one place the model has nothing, with the walls 3 m behind it. That reads as
fog. For an inside-out capture the eye now stays at the centroid and drag turns
the head; scroll walks along the view. The caption says so.

Note: the run in the report was on **1.5.2**, which still carried the 4.3×
learning-rate bug fixed in 1.5.4. Some of what was seen was that.

`tests/recipe.test.js` (25 assertions) pins the original recipe's five flags,
that each reaches its code path, and the UI coupling.

---

## 1.5.4 — 2026-09-03

### Fixed — 1.5.1 quadrupled the position learning rate

A regression I introduced, reported as "my original was working really well".

1.5.1 widened `extent` from the camera hull to the point cloud, which the
clone/split line and the size limit genuinely needed — those describe geometry,
and on an inside-out capture the camera hull is nothing like the room. But the
**same number scales the position learning rate**, and I did not notice:

```
position LR = 1.6e-4 x extent
  before 1.5.1 (camera hull 0.73 m):  1.17e-4
  1.5.1        (point cloud 3.12 m):  4.99e-4   <- 4.3x
```

The reference calls this `spatial_lr_scale` and derives it from the *camera*
extent; every published learning rate is tuned against that. Multiplying it
moves gaussians four times further per step, and the run destabilises after the
first few thousand iterations — which is what was reported.

The two are separate now: **`extent`** sizes the geometry thresholds,
**`lrExtent`** sizes the learning rate and is the camera hull as it always was.
The schedule log prints both, so this cannot hide again.

### Changed — the opacity reset now says how to turn it off

Quality dipping every 3000 iterations is the **opacity reset** doing what the
reference designed it to do: every gaussian capped at 0.01 so floaters can be
pruned, at the cost of a few hundred fragile iterations each time. It is
visible as the sawtooth in the loss trace. The log already announced it; it now
also names the control that removes it — *Advanced → Opacity control → L1
regulariser*, which does the same job continuously without the dip.

### Note — why growth stops

Two independent limits, both already in the log:

- **the ceiling**, which is 4× the budget — a 100k target caps at 400k, and a
  run stopping at 412,565 has hit it. Showcase (300k) gives 1.2M.
- **the densification window**, `400–15000` on a 30k run. Past it, training
  refines what exists and adds nothing, whatever the ceiling says.

---

## 1.5.3 — 2026-09-02

### Added — the CPU backend is selectable, not only a silent fallback

Correcting 1.5.2. The CPU path was never removed — `chooseBackend` has always
honoured `cfg.backend === "cpu"`, and it still falls back on its own when
WebGPU is missing or fails to build its shaders. But **nothing in the UI ever
sent that flag**, so the fallback could not be chosen deliberately, and 1.5.2
deleted the one sentence that mentioned it existed. Both wrong.

**Advanced → Compute backend** now offers *Auto* (WebGPU, falling back to CPU)
and *CPU only*. The worker already understood it.

### Added — gpu_parity.html, instead of deleting the link to it

1.5.2 found the "Verify GPU vs CPU" link pointed at a page that does not
exist and removed the link. That was the lazy fix: the capability it named is
real — there are two backends, implementing the same maths in very different
ways (WGSL kernels with tiled rasterisation and fixed-point atomics on one
side, plain loops on the other), and they can drift apart without anything
failing.

The page now exists. It builds a small deterministic scene, runs it through
the **real worker** twice — once per backend, via the worker's own message
API, so nothing is reimplemented — and compares the final loss, the gaussian
count and the trained parameter arrays, with the two renders and their
difference shown side by side. Densification, sparse Adam, coarse-to-fine and
GPU-resident mode are switched off for the comparison so both paths see the
same population; otherwise it would measure the schedule, not the backends.

Relative difference is `‖a−b‖ / max(‖a‖,‖b‖)`. Exact equality is not expected —
different summation orders, and the GPU accumulates gradients in fixed point —
but the page flags anything above 1% as a real disagreement.

`tests/ui.test.js` now checks the link resolves *and* that the page exists,
that the CPU option is present and sent, and that the worker still honours it.

---

## 1.5.2 — 2026-09-02

### Fixed — the Iterations label said 5,000 while the field said 30,000

`bindSlider` only updates a readout on `input`, so the label kept whatever the
HTML was authored with until the control was touched — and the *field* is what
trains. Every bound readout is now synced once at startup, so none can drift
from its control again. Both now read the reference 30,000.

### Fixed — "Verify GPU vs CPU" linked to a page that does not exist

`gpu_parity.html` is not in the project. The link is replaced with a line
pointing at the backend badge, which reports the same thing. `tests/ui.test.js`
now walks every local link in the Trainer and fails on any that does not
resolve.

### Changed — the Trainer's control panel

Twenty controls sat in one flat list, reading as twenty equally-important
knobs, several carrying multi-sentence hints that were really changelog entries
(*"Bounded was added in 1.2.1–1.3.5 after Classic misbehaved…"*). A person
choosing settings does not need the argument that produced them.

- **Five decisions up front**: iterations, quality preset, gaussian budget, SH
  degree, SSIM weight.
- **Everything else behind a collapsed "Advanced"**, labelled *defaults follow
  the 3DGS paper* so nobody feels obliged to open it: density control, opacity
  control, densify signal, gradient threshold, position LR, batch size and the
  four toggles.
- The essay-length hints are gone; what remains is one or two sentences, and
  the test caps any hint at 260 characters.

### Fixed — the topbar overflowed and the nav grew

It was a fixed 64 px, non-wrapping flex row carrying five tabs, a two-step
strip, a version badge, a subtitle and a backend badge. Now, in priority
order: the tabs never shrink, the subtitle is dropped below 1400 px, the step
strip collapses to its numbers below 1150 px, the bar wraps below 980 px, and
below 820 px the wordmark keeps its glyph and drops the word. Every page shares
the topbar, so the rules were checked against all six.

`tests/ui.test.js` (23 assertions) pins all of it, including the general form
of the label bug: every `<b id="vX">` readout must match the authored value of
its `id="pX"` control.

---

## 1.5.1 — 2026-09-02

### Fixed — scene extent was the camera hull, ~5× too small for interiors

Found by reading one line of a 360 log: `scale floor 7.15e-5` means
extent = 0.715 m — the 1.1× camera-hull radius the reference uses — in a room
whose walls are 3–4 m away. Every extent-scaled parameter followed:

| | at 0.715 m | what that means on a 3 m wall |
|---|---|---|
| clone/split line (0.01×) | **7 mm** | every gaussian is a split candidate |
| size limit (0.1×) | **7 cm** | 175–225k "size violators" per pass |
| position LR (1.6e-4×) | 1.1e-4 | five times too timid |

That is why splits dominated clones in **every** configuration in that log —
Classic, Bounded, MCMC, reset or regulariser — and why the Bounded warning
counted two hundred thousand violators. The reference's camera-hull extent
assumes the cameras orbit *around* the subject; an inside-out capture breaks
that assumption completely.

Extent is now the larger of the camera hull and a robust (90th-percentile)
radius of the point cloud around the camera centroid. For an object on a
turntable the cameras sit outside the points and nothing changes; for a room,
the room sets the scale. The schedule log now prints the extent, which source
set it, and the resulting clone/split line and size limit in centimetres —
and says when the camera hull would have been too small.

Also: the Bounded size-violator warning no longer leaks under the MCMC policy.

`tests/extent.test.js` (11 assertions) runs the real estimators on a synthetic
room with SfM outliers and on a turntable capture.

---

## 1.5.0 — 2026-09-02

### Added — the three Splat.js training methods, as selectable options

All three from `docs/SPLATJS.md` Part 3, implemented on both optimiser paths
(the CPU Adam and the GPU-resident kernel, identically), with the reference
recipe left as the default so a same-scene comparison is one dropdown away.

- **Scale floor** — `logScale` is clamped to `log(10⁻⁴ × scene radius)` after
  every optimiser step. A gaussian below that is sub-pixel from everywhere and
  contributes nothing while still costing a sort slot; Splat.js credits the
  floor with letting added capacity become real sharpness (*+0.84 dB on
  Truck*). Always on — it only prevents collapse.

- **Opacity control: L1 regulariser** — the 3DGS-MCMC / Splat.js alternative
  to the periodic reset. `d/d(raw)` of `λ·sigmoid(raw)` is `λ·s(1−s)`, added to
  the opacity gradient before Adam (λ 0.01, divided by N so the total pull is
  independent of population), and the reset is skipped. A steady pressure
  toward transparency that lets unneeded gaussians fade and be relocated, with
  no loss spike and no fragile window. The reference *reset* stays the default.

- **Density control: MCMC** — Splat.js's gradient-free growth as a third
  policy. No densification statistic, no size rules: donors are gaussians with
  opacity > 0.4; each pass spawns the same fraction gradient densification is
  allowed, 70% by splitting one of the largest ~30% of donors (each at most
  once, both halves ÷1.6, opacity kept) and 30% by cloning a random donor
  nearby at opacity 0.25 and scale ×0.85, which must then earn its place. The
  dead are relocated as before. *Classic* stays the default.

Both Adam implementations gained a per-group `extras` table carrying `floor`
and `reg`; the GPU uniform grew from 32 to 48 bytes to hold them, and the
extras survive a resident-Adam rebuild.

`tests/mcmc.test.js` (24 assertions) runs the real CPU Adam and checks the two
optimiser extras **numerically** — the regulariser lowers every opacity with
no data gradient, the floor lifts exactly the log-scales below it and touches
no other group — and pins the GPU kernel to the same maths. One thing it
taught me: Adam normalises step size, so the regulariser acts as a constant
push rather than one proportional to `s(1−s)`; that is how it behaves in the
reference implementations too, and the test now checks the gradient and the
step separately.

### How to compare

Same scene, 30k iterations, change one control at a time from the defaults
(Classic · Reset · Reference signal): first Opacity → Regulariser, then
Density → MCMC. The scale floor is already on in every run. Judge on held-out
views, not the training views.

---

## 1.4.4 — 2026-09-02

### Fixed — the densification statistic was not the reference's

An end-to-end audit of the training loop against the reference 3DGS recipe.
The optimiser, every learning rate, Adam's ε, the SSIM weight, the split
threshold and the opacity reset all match the paper exactly. Two things did
not, and one is large.

The reference densifies where the **L2 norm of a splat's per-view net
screen-space gradient** exceeds 2×10⁻⁴ — pixel contributions summed *first*,
then measured. This trainer accumulated `|gu| + |gv|` **per pixel**, inside the
raster loop. The sum of absolutes is always ≥ the absolute sum and grows with
pixels covered, so it rewards large splats whether or not they are wrong: a
big, well-fitted wall whose pixel pulls cancel scores highly and gets split.
That is the mechanism behind "splits outnumber clones 17:1" on interiors.

- **Densify signal** is now a control: **Reference 3DGS** (default) forms
  `‖(g_u, g_v)‖ · W/2` after the pixel loop — on the GPU in gradproj and in
  the CPU backward alike — with the paper's threshold, 2×10⁻⁴. **Legacy**
  keeps the old statistic for a same-scene comparison.
- The threshold slider re-scales to each signal's units (×10⁻⁴ vs ×10⁻⁶); the
  schedule log names both.

### Changed — default iterations 5,000 → 30,000

The reference trains for 30,000 with densification over the first half; every
published figure is at that count and this trainer's schedule is expressed as
fractions of it. 5k was a preview. Phones keep 5k.

### Not changed, deliberately

The Splat.js methods are ranked in `docs/SPLATJS.md` Part 3. The most credible
remaining gain is their **scale floor** (their note: +0.84 dB on Truck); it is
one line and is the next thing after these two are evaluated — one variable at
a time, which this project has not yet had.

`tests/densify_signal.test.js` (18 assertions) pins the arithmetic — the two
statistics agree when pulls align and diverge when they cancel — and that both
paths implement it.

---

## 1.4.3 — 2026-09-02

### Changed — the Fast GS view limit was arbitrary; raised 16 → 32

Asked why Fast GS refuses more than 16 photographs. The honest answer is that
16 was a guard rail someone wrote with the note *"the cost is quadratic and the
intent suspect"*, and nobody had measured what actually binds. So I did.

**Memory does not bind.** Attention in this engine is FlashAttention-style —
streaming softmax with a running maximum, tiled 128 keys at a time — so no
S × S score matrix is ever materialised and memory grows *linearly*:
**43 MiB of activations at 16 views, 86 MiB at 32.** (My first estimate assumed
a materialised score matrix and came out at 1.8 GiB; reading the kernel showed
that was wrong.)

Two things do bind:

- **Compute**, which is genuinely quadratic: 1.5 TFLOP at 4 views, 5.9 at 8,
  23.6 at 16, 94.3 at 32. On integrated graphics the last of those is tens of
  minutes.
- **The model.** FreeSplatter is trained for *sparse* input. Past roughly eight
  views you are outside the distribution it learned, and more photographs often
  make the reconstruction **worse**, not better. Nothing in the GGUF records the
  trained view count, so this can only be warned about, not checked.

The ceiling is now **32**, chosen as the point where a run stops being
interactive on modest hardware, with `TYPICAL_MAX_VIEWS = 8` marking the
trained range. Past eight views the page warns — with the cost relative to a
4-view run — rather than refusing, since it is your hardware and your call. The
panel now says plainly that memory is not the constraint.

The arithmetic is recorded in `tests/splatter.test.mjs`, so a future change to
the ceiling has to argue with the numbers rather than a hunch.

---

## 1.4.2 — 2026-09-02

### Added — Fast GS framing control, and a real fix to how photos are scaled

Asked for an image-size selector for better reconstruction quality. **There is
no input resolution to raise:** the network takes a fixed square set by the
model file's `vision.image_size`, and feeding it anything else is a shape
error, not a quality setting. A size selector would have been a control that
did nothing.

Two things *do* decide how much of a photograph survives, and one was quietly
costing most of it:

- **The downsample was point-sampling.** A single `drawImage` from a 3000 px
  crop to a 518 px input reads 2×2 source pixels per output pixel — about
  **12% of the crop**. The other 88% never reached the network, and the detail
  that did arrive was aliased: high frequencies folded into false patterns,
  which is worse than not having them. Now it halves repeatedly, averaging
  every pixel on the way down, for a few milliseconds. This is the single
  largest quality lever on the page. A 1 px checkerboard now resolves to flat
  grey (0.502–0.502) where before it produced arbitrary stripes.

- **Framing is now a choice.** *Centre crop* (default, unchanged) takes the
  largest centred square and matches a real camera's geometry. *Fit whole
  frame* keeps the entire photo and pads to square — use it when the subject
  fills a wide frame and a square would cut it off. Padding uses the photo's
  own mean colour rather than black, since the network was trained on
  photographs and a hard black border is an edge it will try to explain with
  geometry.

**Thumbnails now show what the network receives**, not the file you picked.
Seeing that a wide photo loses its sides is worth more before a multi-minute
run than after, and the previews re-render when the framing changes.

`tests/framing.test.mjs` (12 assertions) runs the real ingest against a stub
canvas with correct box-filter scaling, and checks the properties rather than
the code: a marker at the far edge is lost by crop and kept by contain, and a
1 px checkerboard averages to flat grey.

---

## 1.4.1 — 2026-09-02

### Fixed — the free orbit framed interior captures from outside the walls

Reported as "classic 3DGS quality is not good", with a screenshot showing a
fuzzy grey cube. The training was fine: **40.5 dB, loss 0.0163**, reference and
live render pixel-identical. Only the free-orbit view was wrong.

A 360 capture puts every camera **inside** the scene, looking out. The orbit
framed it the way you frame an object on a table — back off 2.4 scene radii and
look inward — which for that scene meant **7.2 m out from a room whose walls are
3.0 m away**. You were looking at the back faces of the walls. No photograph was
ever taken from there, so the model had nothing to show but fog.

The trainer now measures the camera hull against the point cloud (cameras
spanning 0.98 m inside a 3.0 m scene ⇒ inside-out), targets the capture
centroid, keeps the orbit radius within the camera hull, and says so in the log
so the framing is not mistaken for a defect. An object-centric capture —
cameras on a ring *around* a small subject — is unaffected.

The GS Viewer gets the same treatment for bare point clouds, where there are no
cameras to consult: the middle of a room is air, so it counts what falls inside
half the radius — ~0% for a room, ~12% for a solid, ~25% for an object surface.

Worth recording that the obvious test does **not** work: median distance vs
radius is 0.79 for a uniformly filled ball and 0.82 for a box shell, because
volume grows as r³. I wrote it, measured it, and threw it away.

This heuristic cannot separate a room from a hollow spherical object, and
nothing about a bare point cloud can. It errs toward the outside view — a worse
framing rather than a blank one — and scrolling in reaches the interior either
way.

---

## 1.4.0 — 2026-09-02

### Changed — the original density policy is the default again

The author reported that the trainer produced results they were happy with,
at around 280k splats, **before** any of my changes to it. I had changed the
density policy three times — 1.2.1 (never delete for size), 1.3.5 (budget the
size splits), and the raised presets in 1.1.0 that exposed both — without a
GPU to validate any of it. Each change fixed a real failure I could see in a
log, and none was compared against the original on the same scene.

That is the wrong footing for a default. So:

- **Density control** is now a control, with two policies:
  - **Classic** *(default)* — the reference 3DGS behaviour this trainer
    shipped with, verbatim: past the size limit, split; past 2.5× it, delete;
    every pass, no cap. The policy that produced the good results.
  - **Bounded** — the 1.2.1/1.3.5 policy: never delete for size, split only
    the worst 15% per pass. Kept as an opt-in, because it does fix two real
    failures at high budgets (a 138k one-pass deletion; an 846k wall-fragment
    explosion), and because nobody has yet run both on one scene.
- Presets back near the range that worked: **Draft 30k · Balanced 100k ·
  Showcase 300k**, down from 30k / 200k / 1M.

Both policies still skip the size pass on an opacity-reset iteration; that
change was harmless on its own and stays.

### Changed — SIFT is the default feature engine, everywhere

Poses defaulted to the built-in ORB-style detector. It is now RootSIFT — on
the selector, in the code path when the selector is absent, in the fallback
when `opencv.js` fails to load, and forced on for a 360 handoff (cube faces
are brick, floor tiles and repeated structure, which is precisely where a
ratio test on gradient histograms beats binary descriptors). Measured on the
360 demo: 48/48 cameras.

---

## 1.3.5 — 2026-09-02

### Fixed — size-driven splits had no budget, and ran away

Reported from a 360 run that reached 846,395 gaussians at 23.9 dB. The densify
log was the diagnosis: **splits outnumbered clones 17:1**, touching 30–80% of
the population every pass.

```
 84,583 → 155,725  (+658 clone · +70,484 split)     83% of the population
436,057 → 636,467  (+6,767 clone · +193,643 split)  44%
636,467 → 846,395  (+11,565 clone · +198,363 split) 31%
```

In healthy 3DGS, clones dominate — small under-reconstructed gaussians. Splits
dominating like this is not gradient-driven growth; it is size control with no
limit on how many gaussians it may act on.

`maxScreenRadius` is a hard threshold: `max(16, 0.025 × imageSide)`. On a
512 px cube face at 100° that is **16 px — a 37 cm patch on a wall 2.5 m
away**. A wall at 2.5 m is naturally described by patches much larger than
that, so most wall gaussians violate, split, and their children violate too.
The population doubled every pass until the ceiling stopped it, and nearly a
million gaussians were spent on wall fragments rather than detail.

1.2.1 made these split instead of delete, which removed the catastrophic
pruning and replaced it with this runaway. Both come from the same root: size
control acting on an unbounded share of the population.

**Splat.js never treats size as a violation at all** — its growth step splits
the biggest *well-supported* splats up to a budget, and size alone is never a
reason to act. The same discipline now applies here: violators are ranked by
how badly they overflow and only the worst `minDensifyFrac` of the population
is split per pass (15% below target, 5% above — the same allowance gradient
densification gets). The rest wait for the next pass, by which time they may
have shrunk on their own. Nothing is deleted; growth is bounded.

At 436k, size splits can now add at most ~65k rather than the 194k observed.
When violators far exceed the budget the log says so, since that is normal for
an interior scene and should not look like a stall.

---

## 1.3.4 — 2026-09-02

### Changed — RootSIFT descriptors (from Splat.js)

I read Splat.js's camera solver and benchmarked its SIFT against ours on the
**same 48 cube faces**, scored with **our own** `verifyPair` so only the
descriptor differs:

| | feat/img | verified pairs | raw matches consistent |
|---|---|---|---|
| Splatworks (before) | 881 | 359 | 51% |
| **Splatworks + RootSIFT** | 881 | **371** | **59%** |
| Splat.js | 492 | 298 | 89% |

The two descriptor pipelines were **identical** through L2 → clamp 0.2 → L2.
Splat.js adds one step — divide by the L1 norm, take the square root
(RootSIFT; COLMAP's `L1_ROOT` default). Euclidean distance then measures the
Hellinger distance between the original histograms, which is far less
dominated by a few large bins, so the ratio test discriminates better on
repetitive texture — a room of brick and floor tiles being the worst case.

**Four lines.** End to end on the 360 demo: **41/48 cameras → 48/48**, 5,072 →
6,129 points.

Worth being honest about the table: we find *more* verified pairs (371 vs
298) because we detect nearly twice the features; Splat.js's are far
*cleaner* and its front end is ~2× faster. Neither is simply better. And it
is not a controlled ablation — each ran at its own normal settings.

`docs/SPLATJS.md` gained a full "Part 2 — the camera solver" section with the
four things still not ported, ranked. The top one is a **focal search**: Splat.js
never asks for a field of view, it tries a grid and keeps whatever registers
the most cameras. That would have made the 1.3.2 report impossible rather than
patched.

---

## 1.3.3 — 2026-09-02

### Fixed — the 360 demo could not be posed (2 of 36 cameras)

Reported from a real run, and the cause was my demo scene, not the solver.
I measured it rather than guessed: rendering the faces and running the actual
detector and verifier, **89 of 90 pairs had matches and ~1% of them survived
geometric verification**. The matches were wrong, not missing.

Two reasons, both mine:

- **The "speckle" was sub-pixel.** I textured every surface with 3 mm hashed
  noise and a test asserting "local contrast", and called it done. A 512 px
  face at 100° spans ~14 mm per pixel at 3 m, so those cells were *below one
  pixel*: they aliased differently in every view, destroying real matches and
  inventing false ones. Replaced with two octaves of value noise at 6 and
  18 cells/m — blobs of 4–12 cm, i.e. 8–30 px at room distances, which is the
  scale a detector can actually find.
- **What was left to match on was maximally repetitive.** A plain
  checkerboard floor and uniform brick courses give thousands of identical
  descriptors, and the ratio test correctly throws them all away. Every floor
  tile and every brick now has its own hue and lightness.

Also: the camera loop was six stops 2–3 m apart in a 6 m room — ample
baseline, far too little overlap at 100° per face. Now **eight stops on a
~1.3 m loop**, which keeps metres of parallax against walls 2–4 m away while
consecutive views actually share geometry.

Measured end to end with the real pipeline: **2/36 cameras and 27 points →
41/48 cameras and 5,072 points**, and every image now has verified overlap.

`tests/panosynth.test.js` gained the two assertions that would have caught
this: detail must survive a 4× downsample (per-pixel noise vanishes;
resolvable blobs do not), and same-parity floor tiles must differ in colour.
The old "local contrast" test passed on the broken scene — contrast is not
distinctiveness.

### Fixed — the hFOV slider silently clamped, and a downloaded zip lost its focal

The run that reported this used **Download faces as .zip** and re-uploaded
them, so the hFOV control kept its default 60° against faces cut at 100° — a
2× focal error. Two fixes:

- The slider ran 35–100, so slicing at 110° or 120° clamped **silently**. Now
  35–140.
- Uploading a face folder now reads its `manifest.json` and sets the field of
  view from `fovDeg`, exactly as the in-browser handoff does. The manifest was
  already written; nothing read it.

Worth knowing: the focal error was *not* the main cause here. Correcting it
alone moved verification from 2 pairs to 1. The textures were.

---

## 1.3.2 — 2026-09-02

### Added — a synthetic demo for 360 GS

**Generate synthetic panoramas**, next to the file picker, like Simple GS has.
Real 360 photos are the one input you cannot improvise — you need a 360
camera and somewhere to walk it — so `js/pano_synth.js` ray-casts a small
textured room (6 × 3 × 5 m, four boxes, a floor-to-ceiling pillar) as
equirectangular panoramas from six positions on a loop through it, each
yawed a little so the solver has to recover rotation as well as translation.
Six 2048 × 1024 renders take a second or two.

Two things about it are deliberate rather than decorative:

- **Every surface carries a pattern plus fine speckle** — checkerboard floor,
  brick courses and a poster on each wall, edge stripes on the boxes, 3 mm
  hashed noise over all of it. The pose solver matches *features*; a smooth
  coloured wall is one it cannot register, however nice it looks.
- **The pixel → ray mapping is the exact inverse of the slicer's ray → pixel
  mapping** in `pano360.js`. Get that wrong and the six faces are perfect
  pictures of a *mirrored* room, and SfM happily solves a mirrored scene.
  `tests/panosynth.test.js` round-trips it to sub-pixel precision, and also
  checks that no ray misses the room, that panoramas from different positions
  actually differ, and that the textures have local contrast.

The demo feeds the *same* ingest path a real photo takes — PNG-encoded,
header-probed for 2:1, decoded — so it exercises the code a real panorama
would, not a shortcut around it. I rendered one and looked at it, and at the
front face the slicer cuts from it: floor down, ceiling up, seam wrapping
cleanly, straight lines straight in the pinhole view.

---

## 1.3.1 — 2026-09-02

### Fixed — GS Viewer opened to "ReferenceError: vertexCount is not defined"

Mine, from 1.2.3. The fly-cam block that the orbit camera replaced also held
`let vertexCount = 0`; I restored the three neighbouring declarations
(`start`, `lastFrame`, `avgFps`) and missed that one. The viewer's `main()`
catches its own errors and writes them into the page's `#message` element, so
the page opened, printed the error in small red text, and drew nothing.

Why no test caught it: `js/splatv_viewer.js` is not a worker, so
`tests/workers.test.mjs` never loads it, and the error never reached the
console — it was swallowed into the DOM.

- Declaration restored, next to the other frame-loop state, with a note
  saying where it went and why.
- **`tests/viewer.test.mjs`** now evaluates the viewer on a stubbed page with a
  fake WebGL2 context, drives `main()` through its first frames, and fails on
  anything it wrote to the message element that looks like an error. It
  reproduced this bug before the fix and passes after. It is a "does the page
  come up" test, not a rendering test — the first real load is still yours.

---

## 1.3.0 — 2026-09-02

### Changed — the stages are now named for what they make

Six pages, five tabs, one name each:

| Tab | Was | Page |
|---|---|---|
| **Simple GS** | Poses → Trainer | `poses.html` → `index.html` |
| **Fast GS** | Splatter | `splatter.html` |
| **360 GS** | 360 | `pano.html` |
| **Dynamic GS** | Sequence | `sequence.html` |
| **GS Viewer** | Viewer | `splatv.html` |

**Simple GS is one product on two pages.** Camera poses and training were two
tabs that only made sense in order; they are now one tab with a step strip —
*① Camera poses → ② Train* — that lights the step you are on and links both
ways. The 360 GS handoff lands on step 1, as before.

**GS Viewer** already opened every format the app makes (`.splat`, `.splatv`,
`.ply`, since 1.0.0); it now says so on its face.

File names are unchanged on purpose: the pages hand off to each other by URL,
the 360 and Fast GS stages fetch optional model files from beside
`index.html`, and a saved bookmark should keep working. The README maps tab
names to files.

Called a MINOR release rather than a PATCH: outputs are byte-identical, but a
user opening the app sees a different product. Adding that case to the
versioning rule.

`tests/nav.test.js` (35 assertions) reads every page and checks the five tabs
agree, exactly one is lit, no old name survives, and the two Simple GS pages
carry the step strip with the right step on.

---

## 1.2.5 — 2026-09-02

### Added — the ceiling that matters on a phone, and the reason phones fail first

Four concrete things for phones and tablets, each fixing something the 1.2.4
audit could see but had not acted on:

- **A memory ceiling on the gaussian budget.** The Trainer holds ~720 B per
  gaussian on the CPU (the model plus Adam's two moments) and ~1.7 KB more on
  the GPU at its 1.5× capacity — about **2.5 KB all-in**. A 200k model is
  500 MB; the 1M "Showcase" preset is 2.5 GB. iOS Safari kills a tab around
  1–1.5 GB with no error and no message. The 1.2.1 clamp is about the largest
  single GPU *binding*, which a phone reaches long after it has run out of
  memory. So `js/device.js` now estimates a memory budget — 320 MB on a
  phone (~130k gaussians), 35% of `navigator.deviceMemory` where a browser
  reports it, 2 GB otherwise — and `maxGaussians` is clamped by it on top of
  the 4× target. The schedule log names it. A phone also starts from the
  Draft preset (30k, RGB) instead of Balanced (200k, SH 2).
- **The secure-context banner.** WebGPU exists only on https:// or
  http://localhost. The first thing anyone does to try this on a phone is
  open http://192.168.x.x:5500 from their laptop, and on that URL
  `navigator.gpu` is simply undefined — no error, the trainer falls back to
  CPU, the viewer shows nothing. Every page now says exactly that, with the
  address it saw and the two ways to fix it. This is the single most likely
  reason "it doesn't work on my phone", and it is not a bug in the app.
- **The 360 handoff stores bytes, not Blobs.** iOS Safari has shipped more
  than one version that writes a Blob to IndexedDB and reads back nothing.
- **`touch-action: none` on the Trainer's orbit canvas**, so a finger drag
  orbits instead of scrolling the page.

`tests/device.test.js` (26 assertions) pins the arithmetic, the
classification against real iPhone / iPadOS / Android / touchscreen-laptop
user agents, the secure-context message, and the wiring.

Still true: none of this has been run on a device.

---

## 1.2.4 — 2026-09-02

### Changed — faint splats are binned only where they can be seen (from Splat.js)

The rasteriser skips any pixel whose alpha falls below 1/255, but the binning
step gave every gaussian a fixed **3σ** tile footprint regardless of opacity.
That is right for an opaque splat and generous for a faint one: each tile a
faint splat is binned into costs a sort slot and a conic evaluation in forward
*and* backward, all discarded at the alpha test. With `power = −½d²` the exact
cut is `d² = 2·ln(255·opa)` — 3σ at opacity ≥ 0.35, and shrinking below it:

| opacity | footprint area vs before |
|---|---|
| ≥ 0.35 | 100% — unchanged |
| 0.1 | 72% |
| 0.02 | 36% |

Splats initialise at 0.1 and the faint population is large for most of a run.
The formula is **exact at the threshold**, so any pixel it excludes would have
been skipped anyway and the rendered image is bit-identical; only the work is
smaller. Applied to the GPU preprocess and to both CPU rasterisers (worker and
preview) with the same formula, so the GPU/CPU parity check still agrees on
which tiles a splat touches.

This was documented in 1.1.0 and deliberately held back: `radius` also feeds
`maxRadius`, which then drove *deletions*. Since 1.2.1 size control only ever
splits, so a smaller radius on a faint splat can at worst make it less likely
to be split — the right direction. `tests/radius.test.js` (13 assertions).

I cannot measure the speed-up here; expect it to be largest early in a run
and on scenes with a lot of soft background.

### Added — a phone/tablet audit in the README

Every kernel fits WebGPU's *baseline* limits (≤ 8 storage buffers, ≤ 10 KiB
workgroup memory against a guaranteed 16 KiB), the backward pass uses integer
fixed-point atomics rather than float CAS (which Splat.js reports as ruinous on
Apple's tile-based GPUs), device limits are requested rather than assumed, and
both orbit views take touch. The realistic limit on a phone is memory, not
shaders — use GPU-resident training and modest budgets. None of it has been
run on a device; the README says so.

---

## 1.2.3 — 2026-09-02

### Fixed — the free-orbit preview freezing on large models

Two causes, both on the **preview renderer** in `main.js`, which draws the
Trainer's free-orbit view on the main thread with its own WebGPU device:

- **It never got 1.2.1's raised limits.** That fix went to the worker's device
  only. Past ~500,000 gaussians the preview's projection buffer exceeded the
  128 MiB default binding limit, every bind group failed, and the orbit view
  froze while training carried on underneath it — the console full of
  *"Binding size (243091968) … larger than the maximum"* from a device the
  trainer was no longer even using.
- **It never got 1.1.1's folded dispatch grid either.** `main.js` carried its
  own 1,195-line copy of the shader sources, which had quietly fallen behind.
  The preview would have hit the 65,535-workgroup wall at ~233,000 splats
  regardless.

The copy is deleted. The preview now imports `shaders/raster.js` and
`shaders/sort.js` — the same sources the worker uses — requests the adapter's
real limits, and folds its dispatches with the same `wgGrid`. Two copies of a
kernel is one copy that is wrong.

### Changed — the Viewer's camera is now an orbit

Stock splaTV is a fly-cam: drag pivots about a point a fixed 4 units in front
of the lens, WASD/QE/IJKL translate and roll, scroll dollies. On a model you
did not author that means you cannot find it, cannot circle it, and fall
through it. Replaced with the Trainer's orbit:

- **drag** orbits around the cloud · **scroll / pinch** zooms toward it ·
  **right-drag, shift-drag, two-finger drag** pans · **double-click, R, or the
  Reset view button** returns to the framing chosen at load · arrow keys orbit,
  `+`/`-` zoom · keys are ignored while a control has focus.
- The target is the cloud's own centroid, measured by the sorter the moment a
  file loads: median of a stride for the centre, 95th-percentile radius so a
  few stray gaussians cannot fling the framing to the horizon. Works for
  `.splatv`, `.splat` and `.ply` alike.

The orbit basis is pinned to the exporter's identity camera — at az = el = 0
it *is* right +x, down +y, forward +z. The first version passed the
orthonormality and handedness checks and was upside down: it used world-up in
the cross product and came out as a 180° roll. `tests/orbit.test.js` now
asserts orientation absolutely, not just consistency.

---

## 1.2.2 — 2026-09-02

### Fixed — 1.2.1 could not start training at all

My mistake, and a bad one: the buffer-growth clamp added in 1.2.1 declared
`let cap` one line above the existing `const cap`, so `js/worker.js` could not
be parsed. `node --check` passed it — the file is an ES module, and `--check`
does not evaluate it as one — and it was never loaded in a browser before it
shipped.

The failure was silent by construction. A module worker that fails to load
sends no message; it fires `error` on the Worker object, and nothing listened.
So the page said "training started" and then sat on a black canvas at
iteration 0, with the backend badge stuck on its pre-worker default of
*"webgpu render · cpu train"*.

Two guards so this class cannot ship again:

- **`tests/workers.test.mjs`** evaluates both workers as the ES modules they
  are, with the browser globals they touch at module scope stubbed, and asserts
  each installs its `onmessage`. A parse error, a bad import path, or a
  top-level throw now fails the suite. This is the test that was missing: the
  existing source-string assertions in `density.test.js` passed on the broken
  file, because they read the text without ever running it.
- **`worker.addEventListener("error")`** on both the training and SfM workers.
  A worker that dies on load is now announced in the log with file and line,
  the backend badge reads *"worker failed"*, and the Poses page resets its busy
  state instead of hanging on "decoding".

---

## 1.2.1 — 2026-09-02

### Fixed — the loss climbing and patches of the model vanishing

This was **two things on the same iteration**, and the log showed both:

```
densify: 224185→171148 (+1180 clone · +61248 split · −138596 prune)
```

Size control used to switch from *off* to a hard threshold at one iteration
(`min(opacityResetInterval, 0.6·densifyUntil)` = 2500 here), and anything that
had grown past **2.5× the limit** during the unconstrained warm-up was
**deleted outright** in a single pass. Those 138,596 were mostly the big,
well-supported background splats carrying whole regions of the image. Coverage
vanished in patches, the loss jumped, and the model spent the rest of the run
rediscovering geometry it already had.

The same iteration was the **opacity reset** — every gaussian capped at 0.01 —
so the model was restructured at its dimmest and least certain moment.

Splat.js never prunes by size: its growth step *splits* the biggest
well-supported splats, shrinking both halves so the footprint is conserved and
each can sharpen. Adopted:

- **Oversized gaussians are now split, never deleted.** A split keeps the region
  covered and the optimiser reshapes it; a delete leaves a hole. The only thing
  that removes a gaussian now is transparency.
- **Size control skips any densify pass that coincides with an opacity reset**,
  so the two shocks no longer compound.
- **The reset announces itself** in the log — *"the loss will JUMP for a few
  hundred iterations while opacities regrow; that is deliberate"* — because a
  spike that is expected and explained reads very differently from one that
  is not.

### Fixed — "Binding size … larger than the maximum storage buffer binding size"

The 1.1.1 halt caught this cleanly at 436,416 splats, which is the point.

A WebGPU device is created with baseline limits unless asked otherwise, and the
baseline `maxStorageBufferBindingSize` is **128 MiB**. The projection buffer is
64 floats per gaussian, so that is a hard wall at 524,288 capacity — about
350,000 live splats — on hardware that advertises **4 GiB**. The Splatter stage
already requested the adapter's real limits; the trainer never did.

- The backend now requests the adapter's actual limits for everything that
  scales with the model, falling back to defaults (with a warning) if the
  adapter refuses.
- It derives a **capacity** from the granted limit and `PROJ_STRIDE`, and the
  trainer **clamps `maxGaussians` to it on attach** — reported in the schedule
  as *"ceiling clamped to N: that is what this GPU's storage-binding limit can
  hold"*. Growth stops there; nothing is removed. Buffer growth is clamped the
  same way, so a bind can no longer be rejected mid-run.

### On the Splat.js question

The split-not-delete rule above is the part of Splat.js's MCMC-style density
control that ports cleanly, and it was the direct cause of the symptom. The
rest of that recipe — **no opacity reset at all**, with an L1 opacity
regulariser (λ = 0.01) doing the floater-removal instead — is the next step,
and it is *not* applied here: it needs a gradient term added consistently to
both the readback and GPU-resident optimiser paths, and that is the kind of
change that should be gradchecked on a GPU before it ships. `docs/SPLATJS.md`
has the details.

`tests/density.test.js` (19 assertions) pins all of it.

---

## 1.2.0 — 2026-09-02

### Changed — file layout

Everything moved into folders. No behaviour changed and no output differs, but
anyone deploying this has to re-copy the tree, so it is a minor rather than a
patch.

```
js/         all application code (was 10 files at the root)
shaders/    every WGSL source (was 1,564 lines inlined in worker.js)
css/        unchanged
docs/       3 files (was 7 loose .md and .txt at the root)
tests/      7 test files plus `node tests/run.mjs` to run them all
*.html      the six stage pages, still at the root
```

`worker.js` went from 4,680 lines to 3,274: the shader sources are now five
modules under `shaders/`, split on the boundaries the original build already
had. The extraction is byte-identical — the blocks were sliced by line range
and given an export list, not retyped — and `tests/dispatch.test.js` reads both
halves and asserts the host and the kernels still agree on the dispatch stride.

The shaders are `.js`, not `.wgsl`, deliberately. Every kernel interpolates
buffer strides and field offsets (`${PROJ_STRIDE}`, `${OFF.keep}`) that are
defined once and shared with the JS that binds those buffers. As tagged template
literals the two cannot drift; as plain `.wgsl` the offsets would have to be
duplicated, and a duplicated offset is a bug that renders fine and trains wrong.

The HTML stays at the root because the pages fetch `opencv.js` and the Depth
Anything `.onnx` models from beside themselves, and moving the pages would
silently break both.

Added `README.md` with the layout and how to serve it.

---

## 1.1.1 — 2026-09-02

### Fixed — dispatches past 65535 workgroups (the cause of the collapsing runs)

Raising the splat budget in 1.1.0 exposed a latent limit. **WebGPU guarantees
only 65535 workgroups per dispatch dimension.** At 64 threads per group a flat
1D grid tops out at **4,194,240 elements** — and the tile-entry list (one entry
per gaussian per tile it covers) passes that at roughly **233,000 splats**,
nowhere near any buffer limit. Note this is the *entry* count, not the splat
count: at ~18 entries per splat, 4.19M entries arrives far earlier than the
numbers in the error suggest.

The failure mode is what made it so destructive. A rejected dispatch invalidates
the **whole command buffer**, so the step is dropped — no render, no gradients,
no loss. But the gradient buffers still hold the *previous* step's values, and
the optimiser applies them again, and again, every step, marching parameters one
direction with no correction. Scales explode, size-control pruning culls them,
and the model eats itself:

```
densify: 322924→185689 (+559 clone · +81046 split · −229531 prune)
densify: 284227→63985  (+360 clone ·     +6 split · −227467 prune)
```

Training never stopped. It just stopped learning and then destroyed what it had
— which is exactly the "quality gets worse the longer it runs" symptom, and the
loss trace zig-zagging between 0.42 and 0.62 without ever descending.

Three changes:

- **The grid folds into Y** once it no longer fits in X. X is pinned at the full
  65535 when folding so the row stride is a compile-time constant, and all
  sixteen 1D kernels reassemble the index as `gid.y * DISPATCH_SPAN_X + gid.x`.
  Below the cap `gid.y` is 0 and the path is bit-identical, so nothing changes
  for runs that already worked.
- **A rejected command now halts the run** instead of logging one line and
  continuing. Stopping is far better than thousands of iterations of stale
  gradients.
- `wgGrid` refuses to return a grid that is still out of range, rather than
  wrapping silently.

`tests/dispatch.test.js` (15 assertions) pins the grid maths, the host/shader stride
agreement, and that no kernel or dispatch site was left on the old flat path.

---

## 1.1.0 — 2026-09-02

### The splat ceiling is gone

**This was the headline bug, and it was not where it looked.** Nothing in the
pipeline required a low splat count: the GPU tile sort sizes its key buffers
from an entry count it measures on-device, and the parameter buffers grow in
8192-splat chunks. Two unrelated limits were stacked on top of that:

1. The budget slider ran **6,000 to 40,000, linearly**. 40k was simply where
   the input stopped.
2. `maxGaussians` defaulted to **400,000** in `js/worker.js` and `js/main.js` never
   sent it — so even reaching past the slider would have hit a wall the UI
   could not move.

Both are fixed:

- The slider is now an **exponent**, 5,000 to 2,000,000, so equal travel
  multiplies the count by a near-constant factor (~1.8× per 100 positions).
  A linear control cannot cover a range spanning a factor of 400 — steps fine
  enough to be useful at 10k leave the top of the range unusable.
- **`maxGaussians` now follows the budget** at 4× the target (the same
  `capMult` Splat.js uses), so densification has room to overshoot and prune
  back instead of being clamped.
- Presets rescaled: Draft 30k · Balanced 200k · Showcase 1M. The old defaults
  (8k/14k/20k) were an order of magnitude below what the trainer could carry.
- The schedule log now states the target and the ceiling, so a run that stops
  growing says why.

For scale: the reference 3DGS papers train 2–2.6M Gaussians, and Splat.js
reports 26.30 dB on Tanks & Temples *Truck* at 2M. A 20k "max quality" preset
was not in the same conversation.

### Added — 360 stage (`pano.html`)

Equirectangular panoramas sliced into six overlapping pinhole faces per pano,
which then go through Poses and the Trainer as ordinary photographs. Cubemap
slicing ported from [Splat.js](https://github.com/) (MIT © Stratum1 GmbH).

The face focal is **exact by construction** — `f = (size/2)/tan(fov/2)` — so
Poses receives a known field of view instead of an estimate. Faces are cut at
100°, not the geometric 90°, giving ~10° of overlap at each seam; without it a
feature on a cube seam appears in one face only and nothing ties the six faces
of a panorama together.

Two corrections were needed against the upstream source: its comment labels
face rotations 4 and 5 as up/down, but computing each face's viewing direction
gives the opposite order (harmless there, since it never names a face; here the
labels reach filenames). And 100° faces double-cover **11.1%** of the equator,
not the ~15% first assumed.

Not yet done: the six faces of one panorama are a *rig* with exactly known
relative rotations — 6 unknowns rather than 36. Splatworks' SfM has no rig
support, so they solve as independent cameras. `FACE_ROTS` is exported so that
constraint can be added later.

### Added — comparison against Splat.js

`docs/SPLATJS.md` records what a read of Splat.js's trainer turned up,
including two changes worth making that are **not** applied here because they
cannot be validated without a GPU:

- **The binning radius is opacity-blind.** Both trainers cull pixels below
  alpha 1/255, but Splatworks computes tile footprints at a fixed 3σ regardless
  of opacity. At full opacity the two agree exactly; at opacity 0.1 the
  footprint could be 72% of the area, at 0.02 it could be 36%. Splats
  initialise at 0.1, so this is most of the population for much of a run.
  Not applied because `radius` also drives pruning through `maxRadius`.
- **Dilation without opacity compensation.** The 2D covariance is dilated by
  0.3 px without Mip-Splatting's `comp = sqrt(det(raw)/det(dilated))`, so every
  splat is slightly more opaque than its covariance justifies — worst on fine
  detail. Not applied because Splat.js differentiates through `comp`, and
  adding it to forward only would leave the optimiser descending a loss that
  is not the one being rendered. Four backward shader variants plus a CPU path
  would all need it, gradchecked on a GPU.

### Added — versioning

`version.js` carries one version for all stages and stamps a badge into every
topbar, so a stale cached build announces itself rather than being mistaken for
a bug.

### Tests

`tests/budget.test.js` (17) pins the slider mapping — an off-by-one there does not
throw, it just trains a different number of splats than the label claims.
`tests/pano360.test.js` (24) pins the slicing geometry.

---

## 1.0.0 — earlier work, versioned retroactively

- **Sequence** stage: video → per-frame monocular depth → `.splatv` flipbook.
  Temporal coherence (optical flow) removed; frames given exclusive temporal
  slots so no two are ever lit at once; per-page drawing in the viewer.
- **Splatter** stage: FreeSplatter GGUF, 2–4 unposed photos → gaussians in one
  feed-forward pass.
- **Viewer**: `.splatv`, `.ply` and plain `.splat`; aspect-ratio fix (the
  canvas was sized from the window, not its own box); adaptive render scale;
  starts paused.
- **Trainer**, **Poses**: the original pipeline.
