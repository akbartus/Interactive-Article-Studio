# Interactive 2D blocks — shared contract (read before writing code)

Goal: the 2D version of a template should feel alive, not like a slideshow of stills.
Each template can replace its "sticky stills" with interactive or animated 2D blocks
(scroll-driven SVG, animated charts, before/after, zoom-and-pan, maps, timelines…).
Plain JavaScript, no build step, no new libraries from the internet (inline SVG/CSS/JS only).
Published 2D pages must still load no A-Frame/three.js/splat code.

## Owners (never edit another owner's files)

| Agent | Owns |
|---|---|
| **B — Blocks** | `public/ias-2d-blocks.js`, `public/ias-2d-blocks.css` (runtime used by editor preview AND exported pages), the `build2d` hook in `public/templates/api.js`, packaging in export (`iasExport2D` / `exportCompleteArticleWithName` in `public/index.html`, `public/ias-publish.js`), sanitizer allow-list additions in `public/ias-sanitize.js`, Help article "Interactive 2D blocks" |
| **T1 — Objects & explainers** | `templates/{product-teardown,architecture-tour,property-tour,museum-object,science-explainer,space-explainer}/template.js` (+ their own new assets in those folders) |
| **T2 — Places & time** | `templates/{place-story,landscape-flyover,travel-guide,wildlife-habitat,visual-investigation,history-timeline}/template.js` (+ assets) |
| **T3 — Data & sport** | `templates/{data-story,infographics,article-data-brief,sports-breakdown,brand-launch,article-product}/template.js` (+ assets) |

`templates/article2d.js` (generic stills conversion) stays as the fallback; B may add small
helpers there (e.g. `IAS.article2d.still(frame)` to get one still), T agents don't edit it.

## How a template provides its 2D version

In `template.js`, next to `build(api)`, add an optional:

```js
build2d: async function (api, ctx) {
  // ctx.sections  – the article sections after the normal build + generic 2D conversion
  // ctx.still(frameOrPose, opts) – Promise<src>: a still of this template's 3D scene (B provides)
  // ctx.charts    – chart calls recorded during the 3D build (same as article2d)
  // Replace or insert sections using api.blocks2d.* (below). Return nothing.
}
```

If `build2d` is missing, the template keeps today's generic stills. `build2d` runs only in
2D mode, after `article2d.convert()` and before `autoDesign`. One undo step for the whole build.

## Block section format

A block is an ordinary article section so save/undo/sanitize/AI drafts keep working:

```js
{ type: "article", title: "…", content: "<p>caption/intro html</p>",
  layout: "ias2d", data: { block: "<name>", ...blockData } }
```

`api.blocks2d.add(name, data, {title, content, at})` creates it; `api.blocks2d.replace(sectionIndex, name, data)`.
All text in `data` is plain text or simple HTML (sanitized). Pictures are URLs (uploads/, data:image/*, template assets).

## Blocks B provides (names and data — T agents build against these)

| name | what readers see | data |
|---|---|---|
| `zoomPan` | one big picture pinned while text scrolls; the view glides (pan/zoom) to a region per step — the 2D "camera move" | `{src, alt, steps:[{x,y,scale,text}]}` x,y = centre 0..1, scale ≥1 |
| `svgSteps` | an inline SVG diagram; each step shows/highlights/dims elements by id, optional draw-on lines and labels | `{svg, steps:[{show:[ids],highlight:[ids],dim:[ids],draw:[ids],text}]}` |
| `chartSteps` | an animated chart that changes between states per step (bars grow, highlight moves, values count) | `{type:"bar"\|"column"\|"line"\|"donut"\|"waffle"\|"ranking"\|"stat", steps:[{data,highlight,text,title}], options}` |
| `beforeAfter` | drag slider comparing two pictures (reuse the existing before/after look) | `{before:{src,alt,label}, after:{src,alt,label}, start:0.5}` |
| `hotspots` | a picture with numbered dots; tap/click opens a note | `{src, alt, spots:[{x,y,title,text}]}` |
| `mapRoute` | an SVG map/plan; a route line draws itself as you scroll, markers pop in | `{svg?, src?, points:[{x,y,label,text}], closed?}` (svg or picture background) |
| `timeline` | horizontal/vertical timeline; scroll or click steps; active event highlighted | `{events:[{when,title,text,src?}], direction?:"vertical", play?:"once"\|"manual"}` (horizontal plays once with the scroll, then readers click; vertical lights events as readers reach them) |
| `counter` | big numbers that count up when they come into view | `{items:[{value,prefix,suffix,label}]}` |
| `scrubber` | a range slider (or scroll) flips through a picture sequence (time-lapse, rotation) | `{frames:[src...], labels?:[...], alt, play?:"once"\|"scroll"\|"manual"}` (default "once": plays with the scroll the first time down, then a slider) |
| `layers` | parallax: 2–4 picture layers move at different speeds (depth without 3D) | `{layers:[{src,depth}], text?}` |

Every block must: work with mouse, touch and keyboard (buttons/sliders focusable, arrow keys);
honour `prefers-reduced-motion` (no animation, show final states); have text alternatives (alt,
captions, an accessible list of steps); fit phone 390×844 and desktop 1280×800; never autoplay sound;
degrade to a readable static version if JS is off.

## Order of work
B publishes the runtime with at least `zoomPan`, `svgSteps`, `chartSteps`, `counter`, `beforeAfter`
first (and `api.blocks2d` + the hook), then the rest. T agents start by writing a short storyboard
for each of their templates (which block for which part, and why it is better than a still), then
implement `build2d` against this contract, and re-test once B's runtime lands.

## Changes (B, 2026-11-21) — all backward-compatible; the runtime has landed

**Status:** all ten blocks work (`public/ias-2d-blocks.js` + `.css`), in the Reader preview, the
Article Builder and exports. Try every block in **`public/lab/blocks2d.html`** (`?rm=1` reduced
motion, `?dark=1` dark backgrounds); copy its data as a starting point.

1. **When `build2d` runs.** Order in 2D mode: `build()` → `autoDesign` (title card, accent, closing)
   → `article2d.convert()` → **`build2d(api, ctx)`**. So `ctx.sections` already has the title card
   (index 0, `iasTitleCard`) and the closing (`iasClosing`, last). The design defaults had to run
   first because `convert()` turns the title card / closing scene into stills. Blocks you add get
   the article accent automatically (CSS `--ias-accent`). Errors in `build2d` are caught: the
   generic stills stay, a warning is logged. Still one undo step.
2. **ctx:** `{sections, still, charts, chartSVG}`. `ctx.still(spec, opts)` → `Promise<src>`; spec =
   a frame number (in `opts.recording`, default the first camera path) | `{recording: index|name,
   frame}` | `{recording, t: 0..1}` | `{position:[x,y,z], rotation:[x°,y°,z°]}` |
   `{position, lookAt:[x,y,z]}`; opts = `{width:1600, height:1000, type:"jpeg"|"png", quality}`.
   Stills are queued (safe to `Promise.all`); the camera is restored after `build2d`.
3. **api.blocks2d** (synchronous, returns the section index):
   `add(name, data, {title, content, at, background, height})` — default `at` = before the closing
   section; `replace(index, name, data, {title, content, background, height})` — keeps the old
   title/text/background/`iasFrom3D` unless given; `find(nameOf3DSection)` → index of the 2D section
   made from that 3D section (`iasFrom3D.name`), `-1` if none; `names()`.
   `content` = intro text above the block (simple HTML). Default background `#ffffff`.
4. **Data additions (all optional):**
   - every block: `caption` (line under the block), `alt` where there is a picture/diagram.
   - `zoomPan`: `layout: "full"` (default: picture fills the screen, cards over it) | `"side"`
     (picture beside the cards, like the other step blocks). Steps without x/y/scale = centre, 1×.
   - `svgSteps`: per step also `hide:[ids]`. `show`/`draw` are **cumulative** (stay on in later
     steps until hidden); `highlight`/`dim` apply to that step only. Ids listed in any `show`/`draw`
     are hidden before their step. Use the SVG's own ids in data: the renderer prefixes them per
     section (no clashes). `draw` works on path/line/polyline/polygon/circle/rect/ellipse or a
     group of them (stroke-dash draw-on). Give the SVG a `viewBox`.
   - `chartSteps`: step = `{data, highlight, title, text, labels?, highlightSeries?, note?}`.
     `data` like `api.charts`: `[[label,value],…]` | `[{label,value,highlight?},…]` | `{label:value}`;
     `line`: `[numbers]` or `[{name, values:[…]}]` + `options.labels` (x labels, may also come per
     step), `highlight` = point index; `stat`: `[{value,label,prefix,suffix,highlight?}]`;
     `waffle`: count(s) out of `options.total` (100). `highlight` = index | label | array.
     `options`: `prefix, suffix, decimals, max, min, total, restLabel, centerLabel, source,
     seriesName, ascending, limit, zeroBase:false, labels`. Scale is shared by all steps (bars
     really grow/shrink). One accent for highlighted items, greys for the rest, direct labels.
   - `mapRoute`: point = `{x, y, label, text}` (x/y 0..1 of the background); `ratio` (w/h) for a
     `src` picture is read from the picture, for `svg` from its viewBox.
   - `counter` item: `value` may be `"22,000"` / `3.5`; `decimals`, `locale` optional.
   - `beforeAfter.start`: 0..100 (default 50). `timeline` event: `alt` for its picture.
   - `layers`: `depth` 0 (far, still) … 1 (near) … 2 (very near); `text` may be simple HTML.
5. **Safety (sanitizer):** text = plain or simple HTML; inline SVG keeps shapes, text, gradients,
   markers, `use` with `#id`; it loses scripts, `on*`, `<style>`, `<a>`, `<image>`,
   `<foreignObject>`, animation elements and any external reference (`url(#id)` only, also in
   `style`). Pictures: relative paths, http(s), `uploads/…`, `data:image/*` (incl. SVG pictures).
6. **Reader/accessibility behaviour you can rely on:** step blocks have ‹ › buttons and a live
   step counter on the stage; step cards are focusable targets; reduced motion (OS setting or the
   reader's "Reduce motion") shows final states without transitions, the scrubber becomes a plain
   slider and parallax stops. Without JS: picture/diagram/chart (first step) + all step texts,
   data tables for charts, notes list for hotspots, all frames of a scrubber.
7. **Exports:** `ias-2d-blocks.js/.css` are linked only when the article has an `ias2d` section
   (2D and 3D articles); ZIP and hosted links include them; 2D exports still load no A-Frame/three.

## Changes 2 (B, 2026-11-21, after T1–T3 feedback) — backward-compatible

- **Fixed blocker:** in the editor `IAS_ANIMATE.runtime` is a function, so the `ias2d` layout was
  never registered (empty sections in preview/export). Now checked as `runtime === true`. Blocks
  render in gallery-built 2D articles, the Reader preview and exports without any patch.
- **chartSteps scale:** `options.scale: "shared" | "perStep"`. Default: shared when every step shows
  the same categories/series, otherwise per step. The axis animates between scales.
- **chartSteps per step:** `step.options` (prefix, suffix, decimals… override the block options);
  `step.compare` (same format as `data`) draws a thin "ghost" tick at an earlier value per item,
  `step.compareLabel` names it (e.g. "2015"); `options.ghost: "previous"` = every step marks the
  previous step's values. **Negative values**: bar/column diverge from a zero line.
- **svgSteps:** `stepMode: "state"` = each step lists everything it shows (nothing carries over);
  default stays `"build"` (cumulative show/draw). Highlight/dim are cleared on every step for every
  id any step mentions. `svgPortrait`: optional upright copy of the drawing **with the same ids**,
  used below 600 px. Without it, phones zoom the drawing to the step: `step.focus:[ids]` (else the
  highlighted, else the shown ids); `phoneZoom: false` turns that off.
- **mapRoute:** on phones (< 600 px) the map zooms to the current stop (`phoneZoom`: factor, default
  1.8; `false` = off); pin labels flip to the left in the right third of the map.
- **timeline:** arrow keys / ‹ › always step one event; clicking a card centres it.
- **ctx.still:** uses the story camera's own lens (its `camera` fov, 80° default), not the editor
  stage's; `opts.fov` overrides; `IAS.article2d.lastLens()` → `{fov, aspect, width, height}`.
  The generic 2D stills use the same fixed lens.
- **Still sizes:** without a studio server (static hosting) stills are embedded as data: URLs;
  they are now re-encoded as WebP q0.8, max 1600 px (a 1600×1000 still: ~190 KB JPEG → ~80 KB).
  With `npm start` they are files in uploads/ as before.
- **SVG pictures:** in block data, `src`/`frames`/`layers[].src` may be `data:image/svg+xml`
  (shown in `<img>`, cannot run script; rejected only if it contains script/on…= ). In rich text
  (section content, step text) `<img src="data:image/svg+xml…">` stays blocked by the HTML
  sanitizer. For diagrams/charts the intended route is **inline SVG via `svgSteps`** (or
  `chartSteps` for data); PNG/WebP is fine for flat pictures.
- **Embeds:** every export posts `{type:"article-studio:height", height}` to its parent when framed
  (Drupal module's opt-in auto-height listens; the WordPress plugin has no listener). Hosts should
  keep auto-height off for scroll-driven articles: sticky steps need the frame to scroll itself.
- Not planned now: bubble/map/needle/hemicycle chart types.

## Changes 3 (2026-11-21): readability rules and "By the numbers" styles. Backward-compatible


- **Reading text never animates piece by piece** (ias-story.js animate runtime). Word-by-word,
  line-by-line and typewriter only play on headings ≤ 120 characters and lines ≤ 80 characters. Longer
  text fades in whole, 10 px over 0.5 s, whatever the intensity. Slide-in on body text becomes
  fade-up. The **Documentary** motion style now fades body text instead of revealing it line by line;
  that line-by-line reveal was the "sentence by sentence" effect in article-longform and
  article-timeline. Paragraphs revealed together are staggered by at most 450 ms (was 900).
- **Step cards stay readable.** Inactive cards in side-by-side scrollies are at 0.78 opacity, which
  keeps contrast above 4.5:1; the active card gets an accent edge. Cards over a full-screen picture
  (`zoomPan layout:"full"` etc.) are always fully visible, so text no longer fades in when it
  becomes active. The same applies to the `sticky-split` layout: inactive opacity is .78 instead of .55.
- **zoomPan zoom limit:** the runtime caps the scale at 4×, and also stops at 2.5 screen pixels per
  picture pixel so photos don't blur. Data may still say up to 8; it is capped when shown.
- **counter `style`** ("By the numbers"). Block data: `{style, items, source, caption, count}`.
  - `style`: `"callout"` (default; old data, unchanged markup, the only style that counts up) |
    `"withChart"` | `"change"` | `"versus"` | `"units"` | `"ratio"` | `"list"`.
  - `source`: source line under the numbers (`"Source: "` is added unless it starts with Source/Data).
  - `count: false`: the callout shows final values with no count-up. Use it for exact or sensitive
    figures. The other styles never count; they draw their small graphic once (bars grow, line draws,
    arrow fades in, icons/dots fill), and reduced motion shows the final state.
  - Every item: `{value, prefix, suffix, decimals, locale, label, sr?}`. `sr` overrides the
    sentence screen readers hear; by default one is built, e.g. "Bike share: 63% in 2025, up 39 points
    from 24% in 2015.". Per style:

  | style | extra item fields | shows |
  |---|---|---|
  | `withChart` | `series:[earlier values, oldest first]`, `seriesLabel` | number, label, sparkline ending at `value`, first value + period labelled |
  | `change` | `from`, `fromLabel`, `toLabel`, `change?` (own text) | from → to, change pill: **points** when the suffix is % or "pts", else per cent |
  | `versus` | `compare`, `compareLabel`, `toLabel` (name of this value) | two bars on one scale shared by all items, accent = this value |
  | `units` | `unit` (one icon = this many), `icon`: person, house, car, bike, tree, drop, coin, bolt | number, label, icons (partial last icon, max 100) + key |
  | `ratio` | `of` (N) | "1 in N" (or "3 in 10" when value < of; value = N when `of` is empty), N dots ≤ 100 |
  | `list` | `highlight: true` (default: the largest) | items ranked high → low, rank, bar, value, one accent |

  Empty fields from forms (`""`) count as not given.
- **Stats sections** (layout `"stats"`, any article, 2D or 3D) take the same `data.style` and
  `data.source`, and the item fields above (`from`, `compare`, `of`, `unit`…). With no style, or
  `"callout"`, the old count-up cards render exactly as before. The section dialog has a **Style**
  select, a **Source line** field and From / Compare / N columns.
- **One renderer, one CSS:** `IAS.blocks2d.numbers(data, "block"|"stats", idPrefix)` returns the
  markup. `IAS.blocks2d.numbersCSS` is injected once per export as `<style id="ias-ns-css">` by
  `IAS_ANIMATE.inject`, and into the editor page by ias-2d-blocks.js. `IAS.blocks2d.numberStyles`
  lists the ids. Classes are `.ias-ns*`. Stats items reveal through the animate runtime
  (`.ias-ns-item[data-ias-a]`); counter blocks get `.is-in` from the 2D runtime.
- The visual block editor's style picker (ias-2d-editor.js `COUNTER_STYLES`) uses exactly these field
  names. `versus` also has a field for `toLabel`.

## Changes 4 (2026-11-21): searchable tables, styled numbers in AI drafts / story sheets, versions. Backward-compatible

- **Searchable tables.** Mark a results table `<table data-ias-search="1">` (optional
  `data-ias-search-label="Find a race"`) in any text section's html. The exported page gets a small
  script (ias-story.js `injectTableSearch`, part of `IAS_READER_FEATURES.inject`) that adds a labelled
  search box above the table at reading time and hides the rows of the first `<tbody>` that don't match
  (accent- and case-insensitive, with a polite "N of M rows match" status). The box is never stored in the
  article HTML (the sanitizer still drops `<input>`); without JavaScript the full table shows. Not used by
  any template yet: civic-election-results ("Every race") and civic-council-decision ("Roll call") can opt
  in by adding the attribute to their `<table>`.
- **Styled numbers are fillable.** `api.addStats({style, source, …})` keeps `style`, `source` and
  `count:false` (callout stats sections also show the source line), and every item keeps its style fields.
  Counter blocks added in `build` (`api.blocks2d.add("counter", data, {title})`) and stats sections with a
  style are "numbers" slots for AI drafts and story sheets (`--- Counter: <title> ---` with Number, What it
  counts and the style's own fields: Before / When before / When after, Compared with…, Out of, Each icon
  stands for, Earlier numbers / Period, plus Source). Counters added in `build2d` are not slots.
- **AI drafts and story sheets keep build2d.** A 2D draft of a template with `build2d` gets the same
  interactive blocks; renamed 3D sections are matched back to the template's own names for `sec2d(ctx, name)`.
- **`versions`** (optional, in `register`): `["2d"]` hides "3D scene" in the gallery's Version picker.
  Templates without a 3D section are listed in templates/index.js `defaultVersions`; a template's own field wins.
- **Export:** an article with no 3D section never loads A-Frame / three.js, whatever version it was built as.

## Changes 5 (2026-11-26): pictures — one simple way to change every picture. Backward-compatible

Owner's complaint: "In 2D it gets images in the template but does not let me change them." Every picture of a
2D article (and the text pictures of a 3D article) is now edited the same way. Code: `IAS.pictures2d`
(end of `public/ias-2d-editor.js`), styles in `ias-2d-editor.css`.

**Picture fields (the contract template authors rely on).** A picture is editable when it sits in one of these
fields; anything else (a CSS background, an `<image>` inside inline SVG) is not a picture for the editor:

| where | field(s) | caption & credit stored as |
|---|---|---|
| title card | `section.tc.media = {type:"image", src, alt, caption, credit?}` | `caption` = printed line (caption + " " + credit), `credit` kept separately |
| closing | `section.closingMedia = {type:"image", src, alt, caption, credit?}` | same as title card |
| text of any article section | `<img src alt>` in `content` (ideally inside `<figure>`) | `<figcaption>caption <small class="ias-credit">credit</small></figcaption>` |
| `sticky-split` | `data.media.src/alt`, `data.steps[k].src/alt` | no caption (put it in the step text) |
| `gallery-strip` | `data.items[k].src/alt/caption` | `caption` + `credit` (joined like the title card) |
| `before-after` layout | `data.before/after` = `{src, alt, label}` or a string | `data.caption` + `data.credit` (joined) |
| `ias2d` blocks | `zoomPan.src`, `hotspots.src`, `mapRoute.src` (or `svg`; an own picture moves `svg` to `templateSvg`), `beforeAfter.before/after.src`, `timeline.events[k].src`, `scrubber.frames[k]`, `layers[k].src`; alt in `alt` (sequence/layers: one `data.alt`) | `data.caption` + **new `data.credit`**, printed by the block as `caption <span class="ias2d-credit">credit</span>` |

Use relative template paths, `uploads/…` or `data:image/*`; never `blob:`. Give every picture a real `alt`
(templates may use `[Describe …]` placeholders: they are cleared when the picture is replaced).

**What the reporter gets** (Reader preview, Edit mode on): click a picture (or Tab to its label and press Enter) →
a toolbar *Replace picture · Pick from library · Caption & credit · Alt text · Edit text · Remove*;
drop a file on any picture; paste a picture while the toolbar is open. After a replace the toolbar asks
"Update the description for the new picture". Every change: `IAS.sanitizeData` / `IAS.sanitizeHTML`, one undo
step `"Picture: …"`, preview refresh. *Pick from library* = pictures already in the article + this session's
uploads (there is no separate picture library). *Remove* is refused where a block needs its
picture (zoomPan, hotspots, before/after, the last frame of a sequence); the button says why.

**Template pictures = placeholders.** Right after `IAS.templates.apply` (and again 1.5 s / 5 s later, for stills
that land late) each section gets `section.iasTplPics = [fingerprints of its pictures]`. A picture whose
fingerprint is listed shows a red **Replace this picture** label in the preview (never exported) and in the
block editor. Replacing it ends that. Projects without `iasTplPics` treat `templates/<id>/…` files as
placeholders. Templates need nothing new for this.

**Block editor** (`Edit block visually…`): every picture field = thumbnail + *Replace picture…*, *Pick from
library*, drop or paste; the web address field stays folded under "Use a web address
instead" and is empty for `data:` pictures. Caption and **Credit** are two fields. Long texts (step texts,
notes, event texts) are edited as formatted text (no raw `<p>` / `<h3>` tags); they are still stored as
sanitized HTML. **Diagram steps** has *Use my own picture or SVG…*: an SVG replaces the drawing (sanitized,
steps kept, `templateSvg` keeps the old one for "Use the template's drawing again"); a photo turns the block
into `zoomPan` with the same step texts.

**Section dialog** (`Edit` on an interactive block): its pictures as thumbnails with *Replace…* / *Remove*
(sequences and layers also *+ Add pictures…*); `data:` / `blob:` addresses in picture fields are hidden behind
"Picture stored in the article".

**Adding blocks:** Story › Article › **+ Add section** (above and below the list, and a small + between
sections) opens one menu: Text · Picture · Picture with notes · Chart · Quote · Before/after · Picture sequence ·
Map · Timeline · Video · Audio · 3D scene (+ Hotspot picture from Scene when Scene has hotspot pictures). In a 2D
article (`articleStructure.articleMode === "2d"`) 3D scene and Hotspot picture from Scene are left out. Blocks come with
placeholder pictures (`IAS.blocks2d.placeholderPicture(label)`, a WebP data URL) and `[bracketed]` texts, are
inserted before the closing section and open in the block editor. `IAS.blocks2d.add(id)` does the same from code.

## Changes 6 (2026-11-28, journalist panel): one chart table, focus points, before/after alignment, "How we did this". Backward-compatible

- **chartSteps: one data table per chart.** New block-level `data` (and `labels` for line charts), same formats as
  `step.data`. A step without its own `data` uses it; a step only sets `title`, `text`, `highlight`
  (`highlightSeries`, `note`…). `step.data` still wins, so old charts and templates render as before.
  `IAS.blocks2d.chart.stepsOf(d)` returns the steps with the shared table filled in (the runtime and the editor use it).
  New charts from + Add section are made this way. The visual editor turns a chart whose steps all hold the
  *same* table into one table when it opens (renders the same). Steps with *different* numbers keep them: the
  editor warns and offers "Use these numbers for every step" (one undo step). Templates: prefer `data` on the
  block when the numbers don't change between steps.
- **chartSteps options (all optional):** `sort: "desc"|"asc"|"name"` (bar and column), `share: true` (each value
  also shows its share of the total, e.g. "$14,920 (31%)"), `showTotal: true` ("Total: …" under the chart),
  `notes` (small "Notes: …" line under the source), `download: true` (readers get a "Get the data (CSV)" button;
  it shows only with JavaScript; one table, or one table per step when steps differ).
- **Bar labels on narrow screens:** a bar/ranking chart puts each name *above* its bar when the names don't fit
  beside the bars (below 640 px wide when they need more than 36 % of the width; at any width above 45 %). Names
  beside bars may now take up to 45 % of the width (was 36 %, which cut "Riverside Elementary…").
- **beforeAfter:** `before.credit` / `after.credit` (printed as "Before: … · After: …" before the block's own
  `credit`), and the "after" picture can be lined up: `after.scale` (1–3), `after.dx` / `after.dy` (−50…50, % of
  the frame) → `transform` on that picture.
- **Focus point for pictures:** `focus: {x, y}` (0..1) on a picture object (`tc.media`, `closingMedia`, a
  gallery item, a before/after side, a sticky-split `media`/step, a timeline event, a layer) or `data.focus` for
  a picture sequence; a picture in section text gets `style="object-position:X% Y%"` on its `<img>`. The editor
  (IAS.pictures2d) adds `object-position` to those `<img>` tags when a section is rendered
  (`IAS_ANIMATE.renderArticleSection`, outermost wrapper), so the Reader preview and every export crop around it.
  Set it with the picture toolbar's **Focus point** (phone and desktop crop previews). zoomPan, hotspots and map
  pictures have none (framed per step / shown whole).
- **New block `method`** ("How we did this"): `{block:"method", text}` (simple HTML). A boxed note in small type;
  the section title is its heading. In + Add section (not in the Visuals cards). It is *not* in
  `IAS.blocks2d.names` (the interactive blocks for templates); `IAS.blocks2d.allNames` lists it.
- **Visuals › Picture / + Add section › Picture** open the picture chooser first (your pictures, samples, my
  computer); closing it adds nothing. Then the caption and credit are asked (also after the text editor's picture
  button). `IAS.pictures2d.askCaption(src)`.
- **chartSteps `options.compact: true`:** big numbers rounded on the chart ("$14.9K", "1.2M", "3B"); the readers'
  table, the aria-label and the CSV keep exact numbers. Off by default (old charts unchanged).
- **Chart-only page (editor):** "Download chart page (.html)": one self-contained HTML file (inline CSS, inline SVG
  in a wide and a phone version chosen by CSS, no script) + an iframe snippet to embed it once it is online.
- **Library:** sample pictures show their names under bigger thumbnails, with a search box.


## Owner feedback (2026-11-28)
- `chartSteps.options.walk: true`: one bar (line: one point; donut/waffle: one part) highlighted at a time, in display order, driven by the scroll over the whole block; ‹ › step one bar. A one-step chart with `walk` is pinned (not static). Step highlights are ignored.
- `scrubber.play` / `timeline.play`: "once" (default) pins the block and drives it by the page scroll on the way down; reaching the end, scrolling back up inside it, or touching its controls unpins it (`.ias2d-manual`) without a page jump. "scroll" = old behaviour (scrubber only); "manual" = never pinned.
- `timeline.direction: "vertical"`: cards down a line; `is-seen` once reached (stays), `is-active` at the middle of the screen.

## Plug-in blocks (2026-11-28)
New interactives live in their own files and register with `IAS2D_REGISTER(def)` (contract: the comment above `registerExt` in ias-2d-blocks.js). The export links a plug-in file and writes its CSS into the page only when the article uses one of its blocks; ZIPs pick the files up from the `src` references.

| File | Blocks (data.block) | Add menu group |
|---|---|---|
| ias-2d-x-reader.js | `drawIt` (You draw it), `guess` (Guess the number), `quiz` (Quiz) | Readers take part |
| ias-2d-x-data.js | `table` (Data table), `lookup` (Find your place), `fit` (Where do you fit?), `compare` (Compare places), `calc` (Calculator, safe formula parser, no eval), `units` (Dot groups, scroll) | Charts, maps and data |
| ias-2d-x-media.js | `cards` (Story cards), `scrollVideo` (Scroll video, always muted), `docNotes` (Annotated document) | Pictures and video / Words |

Plug-in blocks are edited in the section dialog (fields + rows), not the visual block editor. Reader words go through `H.langT` at render time (es/fr/pt entries in ias-story.js LANG_T).
