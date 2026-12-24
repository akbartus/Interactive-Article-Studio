# Story templates

The start screen ("Start from a template", also **Project menu › New from template…**) lists every
template registered here. A template is one plain-JavaScript file that builds a complete scroll
story — scene, camera paths, text slides and Article Builder sections — through a small, stable
`api`. Template authors never touch editor internals.

```
templates/
  api.js                 registry + api (do not edit from a template)
  index.js               manifest: display order + loader (do not edit from a template)
  ASSETS.md              provenance of every bundled asset (append your rows)
  _example/template.js   reference template — copy this
  <id>/template.js       one template (classic script)
  <id>/thumb.png         gallery thumbnail (optional; fallback illustration if missing)
  <id>/…                 the template's own assets (models, images, video)
```

Reserved ids, in gallery order: `product-teardown`, `place-story`, `visual-investigation`,
`data-story`, `architecture-tour`, `science-explainer`, `history-timeline`, `landscape-flyover`,
`sports-breakdown`, `museum-object`, `travel-guide`, `property-tour`, `space-explainer`,
`brand-launch`, `wildlife-habitat`, `infographics`.

## Rules for template authors

1. Work only in `templates/<your-id>/`. The folder name must equal the reserved id. Do not edit
   `api.js`, `index.js`, other templates, or any editor file. Need something the api lacks?
   Report it instead of working around it.
2. `template.js` is a classic script: wrap it in an IIFE, `"use strict"`, guard with
   `if (!window.IAS || !IAS.templates) return;`, then call `IAS.templates.register({...})` exactly once.
   No `import`/`export`, no TypeScript, no build step, no npm.
3. Inside `build(api)` use only `api.*`. No `document.*`, no editor globals, no `fetch` to other
   servers, no timers except `api.wait`. Never play audio or video, never generate speech (TTS).
4. `await` every async call: `addModel`, `addSplat`, `addImagePlane`, `addSection`, `setTitleCard`, `wait`.
5. Assets: use the shared model library (`api.lib("deer")`, see *Model library* below), bundled files
   (`api.assets.*`) or files inside your own folder (`api.url("file.glb")`).
   Relative URLs only — no hotlinking. Licences must allow redistribution (CC0, CC-BY with credit,
   public domain, or made by you). Add one row per file to `templates/ASSETS.md`. Keep your folder
   under ~15 MB in total; prefer `.glb` with compressed textures.
6. Thumbnail: `templates/<id>/thumb.png`, 16:10 (e.g. 800×500), under ~250 KB, in the studio's
   paper-cut / editorial style (warm paper `#f4efe6`, ink `#1b1a17`, red `#d6452f`, teal `#2e8c99`,
   ochre `#c99a2e`). Missing → a generated fallback illustration.
7. Placeholder copy the user must replace goes in square brackets: `[Headline]`, `[Name]`.
   Write real, sensible sample text everywhere else so the result reads like a finished piece.
8. Test: open the studio, **Project › New from template…**, pick yours. It must finish without errors
   (warnings are listed in the console as `[template <id>] …`), play in the Reader preview, survive
   **Save** → **Open**, and export.

## Register

```js
IAS.templates.register({
  id: "museum-object",                      // = folder name
  title: "Museum object",                   // card title
  category: "Culture",                      // filter chip (share categories where it makes sense)
  inspiredBy: "NYT “Close Read” object stories", // short, shown as “Inspired by …”
  description: "One or two lines on what the reader gets.",
  thumbnail: "templates/museum-object/thumb.png", // default; may be omitted
  estMinutes: 10,                           // time to customise
  landing: "story",                         // stage opened afterwards (default and "publish": Story › Article)
  storyboard: "storyboard.svg",             // optional 3-step explainer shown on the gallery card
                                            // (file in your folder, or a templates/… path)
  build: async function (api) { /* … */ },
});
```

`apply(id)` (run by the gallery) resets the project first (with the usual Save / Don’t save dialog
when there are unsaved changes), shows “Building <title>…”, awaits `build(api)`, names the project,
records one undo step “Template: <title>”, refreshes the timeline / status / preview, opens the
landing stage and the Reader preview. If `build` throws, what was built so far stays and an error
toast is shown.

## Conventions

- Metres, Y up. Ground is y = 0. Library models (`lib:<id>`) are real-world size, base on
  y = 0. To force a size use e.g. `addModel("lib:cottage", { fit: 16, ground: true, center: true })`
  (largest side 16 m, base on y = 0, centred on position.x/z).
- Camera paths run at 30 frames per second of *recording*; in the article one frame is one scroll step.
  A 360-frame path in a 3D section with `height: 400` (vh) scrolls comfortably.
- Path angles: 0° puts the camera on +Z of the centre, 90° on +X.
- Slides: `frame` ≥ 1 and inside the path; `duration` in frames. Leave gaps; avoid overlaps.
- Colours are CSS hex strings.

## Model library and lighting

`assets/library/` holds ≈150 free, redistributable glTF models (CC0, a few CC-BY 3.0) in
categories `animals buildings city furniture interior museum nature people products props space
sports terrain vehicles` plus three small CC0 HDRIs (`hdri/`). Every model is **normalised**:
real-world metres, Y up, base on y = 0, centred on x/z — so `addModel(api.lib(id), {position})`
puts it on the ground at the right size; `fit` is only needed to override the size.
`assets/library/manifest.json` lists `{id, file, category, title, source, sourceUrl, author,
license, licenseUrl, bytes, sizeMeters:[x,y,z], up, notes}` (also `api.assets.library`);
`assets/library/CREDITS.md` has the credits. CC-BY models (bicycle, bus, tram, rocket, satellite,
sun, stadium, soccer goal/ball/pitch, modern house, apartment building, house interior, amphora,
radiator, ballot box, bear, sports stands, stadium seats) need a credit line in the article.
Library files are served from `public/`, packed into ZIP exports and the desktop build.

```js
api.setLighting("daylight", { area: 60 });          // sun + sky + HDRI, soft shadows over 60 m
api.addGround({ size: 120, color: "#c9c2ad" });      // receives shadows
await api.addModel(api.lib("house-suburban-a"), { position: [-8, 0, -4], rotation: [0, 30, 0] });
await api.addModel("lib:car-taxi", { position: [3, 0, 2], tint: "#ffd04a" });
await api.addModel(api.lib("person-woman"), { position: [1, 0, 4] });
```

Lighting presets (`api.setLighting(name, opts)`): `studio` (soft key + fill + rim, neutral, studio
HDRI), `daylight` (sun with soft shadows + sky hemisphere + sky HDRI), `golden` (low warm sun),
`overcast` (bright soft sky, faint shadows), `night` (cool moon + two warm practical point lights),
`gallery` (three spotlights on the centre), `space` (one hard sun, near-black ambient, no HDRI).
Options: `intensity` (multiplier), `azimuth` / `elevation` (sun direction in degrees; 0° = from +Z,
90° = from +X), `shadows` (true), `area` (size of the shadowed region, m, 40), `center` (what the
lights aim at), `env` (`false`, or `{src, intensity}` / `{top, bottom, intensity}` for a gradient),
`envIntensity`, `sunColor`. Calling it again replaces the rig. Lights are A-Frame light entities
marked `data-ias-light`: saved with the project, restored by Open / Undo, exported with the
article (the HDRI is packed into the ZIP), removed by **New scene** (A-Frame's default lights come
back). Shadows follow the reader's computer (`IAS_PERF` tier): none in light mode, 1024 px shadow
maps on medium, 2048 px on high.

**Colour pipeline.** The editor and every exported page render with sRGB output and **ACES Filmic
tone mapping** (`<a-scene renderer="colorManagement: true; toneMapping: ACESFilmic">`); the effect
stack's output pass uses the same tone mapping, exposure and exact sRGB curve, so a scene looks the
same with and without effects and in the 2D stills. `setLighting(…, { exposure: 0.9 })` sets the
scene's exposure (1 = neutral); it is stored on the `ias-env` light entity, so it is saved, undone
and exported with the lights. Light intensities are physical-ish again: no need to turn them down
to stop whites clipping.

**Photographed surfaces.** `api.texture(name, {tile, repeat, color, roughness, normalScale})` returns a
PBR surface from `assets/library/textures/` (Poly Haven, CC0, 1k): colour map (sRGB) + normal map
(OpenGL) + roughness map, repeat wrapping, 8× anisotropic filtering. Pass it as `texture` to
`addGround` / `addPrimitive`, or `api.applyTexture(el, spec)` on a primitive you already made. By
default it tiles to real size (`tile` metres per repeat, e.g. asphalt 3 m, setts 1.1 m) from the
primitive's main face (top of a box). `color` tints (multiplies) the photo. Names: `asphalt_02`,
`concrete_pavement`, `cobblestone_01`, `grass_ground`, `forest_floor`, `coast_sand_01`, `snow_02`,
`wood_planks`, `knitted_fleece` (`api.textures()` lists them).

```js
api.addGround({ size: 240, texture: api.texture("asphalt_02") });
api.applyTexture(slab("Pavement", 0, 6, 90, 3, 0.1), api.texture("concrete_pavement", { color: "#eeebe4" }));
```

Photoscanned nature (`assets/library/nature-scans/`, glTF + .bin + textures, packaged together on
export): `boulder-scan-large` (66k triangles), `shrub-scan` (a 2.6 m row of low shrubs, 156k),
`grass-clumps-scan` (17 clumps, 25k, 17 draw calls), `coast-rocks-scan` (60 × 43 m shore, 680k) and
`coastal-cliff-scan` (92 m cliff, 462k). The last two are heavy: one copy per scene at most, and pass
`castShadow: false` for any scan bigger than a boulder.

## api reference

All methods work on an empty scene and in any order (except: a path must exist before slides or a
3D section reference it by name).

| Method | Returns | Notes |
|---|---|---|
| `api.setProjectName(name)` | – | Top-bar project name (defaults to the template title). |
| `api.setSky(color)` / `api.setBackground(color)` | – | `<a-sky>` colour, exported. |
| `api.setGrid(on)` | – | Editor ground grid on/off (view aid). |
| `await api.addModel(url, {position, rotation, scale, name, fit, ground, center, timeout, castShadow, receiveShadow, tint, opacity})` | entity or `null` | glTF/GLB (`url` may be `"lib:<id>"`). `fit: 4` scales so the largest side is 4 m; `ground` puts its lowest point at `position.y`; `center` centres it on `position.x/z`. `castShadow` (default **true** for library models, false otherwise) / `receiveShadow` (false); `tint`: colour multiplied into the model; `opacity` 0–1. Waits for `model-loaded` (20 s timeout). |
| `api.lib(id)` | string | URL of a library model, e.g. `api.lib("deer")` → `assets/library/animals/deer.glb`. Unknown id → warning. |
| `api.setLighting(preset, opts)` | entities | Lighting rig + environment map (see *Model library and lighting*). Replaces earlier lights. |
| `api.addLight(kind, {color, groundColor, intensity, position, target, castShadow, area, angle, penumbra, distance, decay, soft, name})` | entity | One extra light: `ambient hemisphere directional point spot`. Directional/spot shine from `position` towards `target`. Saved, exported. |
| `api.addGround({size, color, texture, repeat, receiveShadow, position, roughness, shape, name})` | entity | Flat ground plane at y = 0 (`size` m or `[w, d]`, default 60; `shape: "circle"`), receives shadows. `texture`: an image URL or an `api.texture()` spec. Saved, undoable, exported. |
| `api.texture(name, {tile, repeat, color, roughness, normalScale, anisotropy})` | spec | Photographed PBR surface (see *Photographed surfaces*); `api.textures()` lists the names. |
| `api.applyTexture(el, spec, [u, v])` | entity | Puts a texture spec on an existing primitive (`[u, v]`: metres of its main face, default from its geometry). |
| `await api.addSplat(url, {position, rotation, scale})` | container | Gaussian splat (`.splat`) via the editor’s own loader. |
| `await api.addImagePlane(url, {position, rotation, width, height, scale})` | plane | Double-sided image; a missing width/height follows the image aspect. |
| `api.addPrimitive(kind, {position, rotation, scale, color, opacity, name, width, height, depth, radius, radiusTop, radiusBottom, radiusTubular, radiusInner, radiusOuter, length, geometry, metalness, roughness, emissive, emissiveIntensity, wireframe, flat, parent})` | entity | `box sphere cylinder cone plane torus circle ring dodecahedron icosahedron octahedron tetrahedron torusKnot triangle capsule`. Saved, undoable, exported. `flat: true` = unlit. `cylinder` with `radiusTop`/`radiusBottom` is built as a `cone` automatically (A-Frame's cylinder has one `radius`). `capsule`: `radius` (0.25) + `height` (total, incl. the rounded ends) or `length` (straight part). `geometry` passes any A-Frame geometry prop, e.g. partial shapes `{thetaLength: 180}` (cylinder/cone/circle/ring/sphere) or `{arc: 180}` (torus). `parent`: a group (see `addGroup`). |
| `api.addGroup({name, position, rotation, scale, parent})` | entity | Empty pivot. Pass it as `parent` to `addPrimitive` / `addLabel` / `addGroup`; children are in its local space. Saved, undoable, exported. In the editor, clicking a child offers **Select group** (Alt+click selects the group). |
| `api.addLabel(text, {position, rotation, color, background, size, maxWidth, name, face, parent})` | entity | 3D text annotation with a panel. `size` = font size in m (0.3), `maxWidth` m (2.5). `face: "camera"` turns it towards the camera every frame (yaw only — stays upright), `face: "camera-full"` keeps it screen-parallel. Works in the editor and in exports. The panel is unlit (keeps its colour under dark lighting such as `"space"`), never z-fights with the text at any distance, and depth effects (`depth_fog`, `height_fog`, DOF) see the text at its real depth. Opt-in panel fit: `panelPadding` (m, default 0.15), `minWidth` (0.5), `minHeight` (0.3) — defaults are unchanged. |
| `api.addCameraPath(name, spec)` | index | See specs below. A taken name gets a numeric suffix; refer to it by the name you passed. Any spec also takes `fov` (degrees, 5–150): this path's lens (e.g. 35 long, 90 wide), honoured by the editor stage, Reader preview and exports; other paths keep the camera's own lens. |
| `api.addShot(name, shotType, {target, target2, frames, …})` | index | Cinematic shot framed on an object (see *Cinematic shots and moods*). A target added just before (same tick) is framed from its attributes, not the origin. |
| `api.appendShot(path, {type, target, …, bridge})` | index | Appends a cinematic shot to an existing path (name or index) with an eased bridge (`bridge` frames, default 30). Also `appendShot(path, "dolly-in", {target})`. |
| `api.setMood(id)` | id | Story mood: lighting + sky + effects + caption style + camera pace. |
| `api.addSlides(path, [{frame, duration, html, dock}])` | – | Replaces that path’s slides. HTML: `<h2> <p> <strong> <em> <br>`. `dock` (`center left right bottom`) overrides the caption position for that slide. |
| `await api.addSection(type, opts)` | section index | Appends an Article Builder section (see below). |
| `await api.setTitleCard({kicker, title, dek, byline, background, height, mode, media})` | 0 | Text section forced to the top; calling again replaces it. `mode`: `"overlay"` (text on a dark gradient over a full-screen picture), `"below"` (headline under the picture) or `"off"`; `media`: picture/video URL, `"scene"` (live 3D scene) or `{type, src, alt, caption}`. Without them the build picks the card automatically (see below). |
| `api.setClosing({media, alt, caption, kicker, background})` | index | Final full-width picture (or `"scene"`) with one short last line, placed before trailing "About this story"/sources sections. |

**Article design defaults.** After `build()` the studio turns the title section into a title card over the
opening picture (an opening figure of the first text section moves into the card) or the 3D scene, sets one
accent colour (charts highlight with it, other series grey), mutes light section colours and adds a closing
picture when the template has none (the last section that opens with a picture, else the 3D scene).
Opt out with `design: false` in the template definition, or `design: {mute: false, closing: false}`.
| `api.setEffects([ "vignette", {type:"grade", params:{…}, mix:0.8}, … ])` | – | Post-processing stack; `[]` clears. Unknown ids are skipped with a warning. |
| `api.listEffects()` | string[] | Available effect ids (e.g. `vignette grade film_look bloom tilt_shift depth_fog sepia duotone halftone`). |
| `api.setSlideStyle({background, opacity, width, direction, position, textColor})` | – | Slide card look: opacity 0–100, width 30–100 (% of viewport), direction `bottom-to-center` / `left-to-center` / `right-to-center` / `top-to-center`. `position` (caption docking): `center` (default) / `left` / `right` / `bottom` — cards sit beside or under the subject instead of over it; left/right cap the width at 42 %; screens narrower than 600 px always use `bottom`. `textColor`: caption text colour. Editor, Reader preview and export. |
| `api.info()` | object | Read-back: `{paths: [{name, frames, slides}], sections, primitives, groups, labels}`. |
| `await api.wait(ms)` | – | |
| `api.log(msg)` | – | Status line in the “Building…” overlay + console. |
| `api.url(file)` | string | `"templates/<id>/" + file`. |
| `api.esc(text)` | string | HTML-escape. |
| `api.assets` | object | `video` (sample_video.mp4), `images.{hero, emptyStage, emptyCameraPath, emptyStory, thumbScene, thumbText, thumbVideo, thumbAudio}` (ui-assets/*.png), `library` (the library manifest array), `hdri.{daylight, studio, golden}` (.hdr URLs). |

### Camera path specs (`frames` default 360, `ease` default `"inOut"`; also `"linear" "in" "out"`)

```js
{ type: "orbit", center: [0, 1, 0], radius: 8 /* or radiusStart, radiusEnd */,
  height: 2.5 /* or heightStart, heightEnd */, startAngle: 35, endAngle: 395, lookAt: [0, 1, 0], frames: 360 }

{ type: "dolly", from: [0, 1.6, 12], to: [0, 1.6, 4], lookAt: [0, 1, 0] /* or {from:[…], to:[…]} */, frames: 240 }

{ type: "flyover", points: [[-30, 15, 30], [0, 10, 10], [20, 6, -10]],   // smooth spline
  lookAt: [0, 0, 0] /* omit → looks ahead along the path */, lookAheadDistance: 0.04, lookDown: 2, frames: 480 }

{ type: "keyframes", keys: [ { position: [6, 2, 6], lookAt: [0, 1, 0], frame: 0 },
                             { position: [-3, 1.6, 2], lookAt: [0, 2, 0] } ],  // frame optional (even spacing)
  frames: 300, ease: "inOut" /* settles on each key — ideal for “stations” with a slide each */
  /* | "linear" | "smooth" (one spline through all keys, no stops) */ }
```

### Cinematic shots and moods (`ias-cinema.js`, now a block in `ias-studio-tools.js`)

Film-language shots frame an object automatically from its bounding box — pass the entity
`addModel`/`addPrimitive` returned (or `"#id"`, a `data-ias-name`, or a point `[x,y,z]`):

```js
const statue = await api.addModel("lib:person-woman", { position: [0, 0, 0] });
api.addShot("Reveal", "reveal-orbit", { target: statue, frames: 300 });
api.addCameraPath("Vertigo", { type: "dolly-zoom", target: statue });   // same thing via addCameraPath
const car = await api.addModel("lib:car-taxi", { position: [4, 0, -6] });
api.addShot("Look over there", "whip-pan", { target: statue, target2: car });
api.addShot("Focus pull", "rack-focus", { target: statue, target2: car }); // near → far; adds bokeh_dof if missing
// When any path has a focus track (rack-focus), bokeh_dof is that shot's lens: paths without
// a focus track render without DOF (editor and export). The saved effect stack is unchanged.
api.setMood("nostalgic-history");
```

| shot | what it does |
| --- | --- |
| `dolly-in` / `dolly-out` | move toward / away from the subject |
| `truck` | sideways track (`direction: "left"`, `track` 0–1 = how much the view follows) |
| `crane-up` / `crane-down` | rise / descend while tilting to keep the subject |
| `pedestal-up` / `pedestal-down` | rise / descend without tilting (scan a tall subject) |
| `orbit` / `reveal-orbit` | full circle (`sweep` deg) / low-wide sweep in and up to the hero view |
| `push-past` | glide past a foreground object (`target2`, else the nearest other object) to the subject |
| `whip-pan` | hold, fast smooth yaw to `target2`, hold |
| `dolly-zoom` | Vertigo: move while changing the lens; subject size constant (`direction: "out"`, `fovStart` 28) |
| `rack-focus` | `target` (near) and `target2` (far) in frame; focus pulls from one to the other |
| `handheld` | subtle breathing / drift (`intensity` 0.25–2, `seed`) |
| `fly-through` | spline past and around the subject, or through your `points` |
| `top-down-hero` | bird's-eye descending into a low 3/4 hero angle |

Shared options: `frames` (default per shot × the mood's pace), `distance` (m; default framed from the
bounding box), `height` (m above the target centre), `angle` (deg, 0 = camera on +Z, 90 = on +X),
`ease` (`inOut smooth out in linear expo`), `intensity` (1). Recordings may carry two optional
per-frame arrays next to `position`/`rotation`: `step_1.fov` (degrees) and `step_1.focus` (metres,
drives the `bokeh_dof` effect). Editor, timeline, reader preview and export all apply them.

Moods (`api.setMood(id)`): `serious-investigation upbeat-explainer nostalgic-history cinematic-drama
calm-nature clean-product night-city data-newsroom` — each sets lighting, sky, the effect stack
(an existing `bokeh_dof` is kept), caption style (not with an active brand kit) and the default camera
ease/pace. Call it before `setEffects`/`setSlideStyle` if you want to fine-tune on top of it.

### Section types (`await api.addSection(type, opts)`)

| type | opts |
|---|---|
| `"text"` | `{title, html, background = "#ffffff", height = 100}` (height in vh) |
| `"3d"` | `{title, path (name or index), height = 300, withSlides = true}` — `height` is the scroll length in vh; slides from `addSlides` are attached (also if added later). |
| `"hotspot"` | `{title, imageUrl, background, height = 100, hotspots: [{x, y, type: "info" \| "eye", title, text, imageUrl}]}` — `x, y` are 0–1 fractions of the image; `eye` markers can show `imageUrl`. |
| `"video"` | `{title, url, scrollDuration = 300, background = "#000000"}` — scroll-scrubbed, always muted. |
| `"audio"` | `{title, text, url, background, height}` — needs a recorded file `url`. Without `url` it becomes a text section with the transcript (no speech is generated). |

## 2D version (templates/article2d.js)

Every template also has a 2D version: the gallery's template detail has a **Version** choice
(`3D scene` | `2D (pictures, no 3D)`, remembered in `localStorage["ias.tpl.version"]`), the AI draft
dialog has the same choice, and code calls `IAS.templates.apply(id, {mode: "2d"})`. Templates need no
changes: the studio runs `build(api)` as usual, then `IAS.article2d.convert()`:

- each 3D section becomes a text section with `layout: "sticky-split"` and `data.side: "full"`: one
  full-width picture pinned behind the captions, crossfading at each step. Step pictures are stills of
  the scene rendered at each slide's middle frame (1600×1000 JPEG, saved via `/api/upload`; data: URLs
  without a server). 3D labels in view are part of the still. `data.dock` (`left`/`right`) places the
  caption cards, `data.card` = `{bg, ink}` keeps the 3D caption colours.
- a step whose view is mostly one `api.charts.*` chart gets a flat SVG chart of the same data instead
  (`step.fit: "contain"`, plus a portrait copy for phones in `step.srcPhone`). Charts are captured by
  wrapping `api.charts` during the build, so call charts through `api.charts`.
- a title card / closing that showed the live scene gets a still of the path's first / last frame.
- `articleStructure.articleMode = "2d"` (saved with the project): the article export then leaves out
  A-Frame, troika, three.js, effects and splat code. The middle stage shows a "2D article" note.

Keep captions meaningful on their own (they become the step text over a still picture), and put the
subject near the centre of the frame at each slide's middle frame: phones crop the still to portrait.

## Charts (`api.charts`, templates/charts.js)

Data-driven 3D infographics. Each call builds **one movable group** (`api.addGroup`) from
primitives and labels only — saved, undoable and exported like any primitive — scaled into a box and
styled from the active brand kit (`IAS.brand`: accent → highlight, then secondary/primary) or a
newsroom palette. Loaded by `templates/index.js`; `api.charts` is `undefined` if the file is missing.

```js
var C = api.charts;
C.setTheme("dark");                                   // "light" (paper, default) | "dark" (studio)
var box = { position: [0, 0, 0], width: 8, depth: 2.4, height: 5, rotation: 0 /* yaw */ };
C.bar([["North", 640], ["South", 210]], box, { title: "New homes", sorted: true, highlight: "North", source: "Source: …" });
```

Every chart is `fn(data, box, opts)` (`versus(left, right, box, opts)`) and returns the group
(its `__chart` holds metadata, e.g. `process` → `anchors` = world-space tops of the steps,
`choroplethMap` → `regions[{name, center}]`). Common `opts`: `title`, `subtitle`, `source`,
`theme`, `palette`, `highlight` (label, index or array), `prefix`/`suffix`/`decimals`, `fontSize`,
`plate:false` (no base), `face:"none"` (labels don't turn to the camera), `name`. Upright charts
(stat cards, bar, ranking, line, needle, versus) stand on a backboard at the back of the box;
the others lie on the floor. Data: `[["A", 3], …]`, `[{label, value, color}]` or `{A: 3}`.

| chart | data / options |
|---|---|
| `statCards(items)` | `[{value, label, prefix, suffix, decimals, delta, deltaSuffix, deltaLabel, goodWhen:"down", note, color, highlight, display}]` |
| `bar(data, box, {horizontal, sorted:true\|"asc", highlight, colorBy:"category", max})` / `column` | sorted bars, one colour, highlight in red |
| `ranking(data, box, {limit, medals})` | leaderboard, gold/silver/bronze medals |
| `line(series, box, {labels, highlightIndex, highlightNote, min, max, zeroBase})` | `series`: numbers, or `[{name, values, color}]`; tube line, markers, end labels |
| `donut(parts, box, {highlight, centerLabel, showValues})` / `pie` | flat 3D ring segments with % labels; highlight pops out |
| `waffle(units, box, {total, cols, icon:"person"\|"cell", restLabel, caption})` | `units`: number or `[{label, value, color}]`; people = capsule + head primitives (library people would be too heavy ×100) |
| `bubbles(items, box, {layout:"row"\|"cluster"})` | spheres, **area** ∝ value |
| `choroplethMap(regions, box, {seed, cells, bins, colorBy:"category", categories, extrude, legendTitle})` | fictional country/district map: procedural hex cells grouped into regions, extruded by value, binned colours + legend; `regions[{name, value, category}]` |
| `electionNeedle({value, range, labels, colors, band, note}, box)` | semicircle gauge; negative values lean to `labels[0]` |
| `seatBar(parties, box, {mode:"hemicycle"\|"bar", majority, centerLabel})` | `[{name, seats, color}]`; one puck per seat |
| `swingArrows(regions, box, {colors, labels})` | `[[name, swing]]`: hex cartogram, arrow per region (negative = to the left party) |
| `timeline(events, box, {scale:"time"})` | `[{date, label, note, highlight}]` on a ribbon |
| `process(steps, box, {loop, loopLabel, stairs, modelRoom})` | `[{title, text}]` numbered blocks + arrows |
| `versus(left, right, box, {units})` | `{name, color, rows:[[label, value, display]]}` per side; butterfly bars |

Helpers: `C.colors(opts)` (effective theme + palette), `C.format(v, {prefix, suffix, decimals, signed})`,
`C.list()`. Charts are static: there is no scroll-driven build-up (the exported reader has no
per-object frame hook). Keep a scene under ~1,000 primitives (a 150-cell map ≈ 150; a 51-seat
hemicycle ≈ 51). Example: `templates/infographics/`.

## Complete example

`templates/_example/template.js` (the “Forest house sample”, also used by *Start from sample*):

```js
(function () {
  "use strict";
  if (!window.IAS || !IAS.templates) return;

  IAS.templates.register({
    id: "_example",
    title: "Forest house sample",
    category: "Sample",
    inspiredBy: "Classic scroll-driven orbit",
    description: "A cabin in the woods: one orbit path, three slides, a title card, text, 3D, image-hotspot and video sections.",
    thumbnail: "ui-assets/hero-sample-project.png",
    estMinutes: 5,
    hidden: true,
    build: async function (api) {
      api.setProjectName("The forest house");
      api.setSky("#dfe7e2");
      api.setGrid(false);
      api.setEffects([{ type: "vignette" }]);
      api.setSlideStyle({ background: "#fbf8f2", opacity: 95, width: 60 });

      api.log("Loading the house");
      await api.addModel("lib:cottage", { position: [0, 0, 0], name: "Cottage" });
      api.addPrimitive("cone", { position: [3.6, 0.6, 3.2], radiusBottom: 0.35, radiusTop: 0, height: 1.2, color: "#d6452f" });
      api.addLabel("The cabin", { position: [0, 4.4, 0], size: 0.35, color: "#1b1a17", background: "#fbf8f2" });
      await api.addImagePlane(api.assets.images.hero, { position: [-4.5, 1.4, -2.5], rotation: [0, 35, 0], height: 1.6 });

      api.addCameraPath("Around the house", {
        type: "orbit", center: [0, 1.2, 0], radiusStart: 10, radiusEnd: 8,
        heightStart: 3.2, heightEnd: 2.2, startAngle: 35, endAngle: 395, frames: 360,
      });
      api.addSlides("Around the house", [
        { frame: 20, duration: 80, html: "<h2>A house in the forest</h2><p>Scroll to circle the cabin.</p>" },
        { frame: 140, duration: 80, html: "<p>Every frame is tied to the reader’s <strong>scroll</strong>.</p>" },
        { frame: 260, duration: 80, html: "<p><em>Text slides appear on chosen frame ranges.</em></p>" },
      ]);

      await api.setTitleCard({ kicker: "Sample", title: "The forest house", dek: "A scroll-driven 3D story in three moves.", byline: "By [Your name]" });
      await api.addSection("text", { title: "Where we are", html: "<p>Scroll down to start the camera move.</p>" });
      await api.addSection("3d", { title: "Around the house", path: "Around the house", height: 400 });
      await api.addSection("hotspot", { title: "Look closer", imageUrl: api.assets.images.hero,
        hotspots: [{ x: 0.3, y: 0.4, type: "info", title: "Roof", text: "Click markers to read notes." }] });
      await api.addSection("video", { title: "Scrubbed video", url: api.assets.video, scrollDuration: 250 });
      await api.addSection("audio", { title: "Listen", text: "Transcript shown as text when there is no audio file." });
      await api.addSection("text", { title: "What next?", html: "<p>Swap in your own model under <strong>Scene</strong>…</p>" });
    },
  });
})();
```

## Loading

`templates/index.js` holds the display order and injects `templates/<id>/template.js` for every id
(plus `_example`) as ordered classic scripts after `templates/api.js`. A missing or failing file is
skipped (`IAS.templates.failed` lists it). `IAS.templates.ready` resolves when all files were tried;
the gallery re-renders on the `ias:templates-changed` event. Templates with `hidden: true` appear
only while no visible template is registered.

Console helpers: `IAS.templates.list()`, `IAS.templates.apply("<id>")` (`apply("<id>", {force: true})`
replaces the current project without the "Save changes?" dialog — for scripts/tests; Undo still restores it), `IAS.templates.library()`
(library manifest), `IAS.lighting.set("golden")` / `IAS.lighting.clear()` (try a lighting preset),
`IAS.templates.buildRecording(name, spec)` (path data without registering it),
`IAS.timeline.selectPath(nameOrIndex)` (show a path in the stage and timeline),
`IAS.preview.open()` (opens the Reader preview; does nothing when it is already open).

## Scroll animations (ias-animate.js, now a block in ias-story.js)

Article sections can animate as the reader scrolls. Everything is plain CSS transitions /
keyframes driven by an IntersectionObserver (parallax uses CSS `animation-timeline: view()` when
the browser has it). The runtime is injected into every export (and the Reader preview) next to
the reader runtime. Content stays visible without JS; with *Reduce motion* (system setting or the
reader's own setting) everything shows in its final state immediately. Only transform, opacity and
clip-path animate, so nothing shifts the layout.

**Motion style** (whole article; Publish › Brand › Animation style, or `api.setMotionStyle(name)`):

| id | label | headings | text | images | numbers |
|---|---|---|---|---|---|
| `none` | None (default) | – | – | – | – |
| `calm` | Calm editorial | fade-up subtle | fade-up subtle | fade-up subtle | count-up |
| `bold` | Bold feature | slide-in dramatic | fade-up | reveal-wipe dramatic | count-up dramatic |
| `documentary` | Documentary | fade-up | line-by-line | slow-zoom (Ken Burns) | count-up |
| `playful` | Playful explainer | word-by-word | fade-up | reveal-wipe up | count-up dramatic |

The table shows the five original styles. There are 12 styles + `none` in all (ids, in picker order:
`calm newspaper longread magazine bold documentary cinematic datadesk explainer broadcast swiss playful none`;
the full element maps are `STYLES` in `public/ias-story.js`). The article-wide **Speed** (slower / normal /
faster) and **Intensity** (subtle / normal / strong) apply to every style.

Every style also covers highlights (`highlight-sweep`), quotes (`pull-quote`) and chapter cards
(`chapter-card`). `none` turns off only the automatic choices: presets set on a section or an
element still play.

**Presets** (`anim.preset`; intensity `subtle` | `normal` | `dramatic`; direction where it applies):

- text: `fade-up` (up/down), `slide-in` (left/right), `line-by-line`, `word-by-word`, `typewriter`,
  `highlight-sweep` (on `<mark>` / `[data-highlight]`, right/left)
- images: `slow-zoom` (center/left/right/up/down), `parallax` (up/down), `reveal-wipe`
  (right/left/up/down), `pinned-image` (sticky image, following text scrolls over it),
  `before-after` (slider)
- numbers: `count-up`, `progress-ring`, `bar-grow`
- sections: `sticky-split`, `horizontal-strip`, `color-shift` (page background fades to this
  section's colour), `chapter-card`, `pull-quote`

A section preset applies to every element of its kind in the section (e.g. `typewriter` on a text
section types every paragraph; `slow-zoom` zooms its images); other kinds follow the motion style.
`anim: "none"` switches a section off. `stagger` = ms between elements revealed together.

```js
await api.setMotionStyle("documentary");
await api.addSection("text", {
  title: "The harbour at dawn",
  html: '<p data-anim="typewriter">It was 5:12 a.m.</p>' +
        '<p>Boats landed <span class="ias-count" data-count="1200" data-suffix=" t">1,200 t</span> of fish — ' +
        'a <mark>record</mark> for March.</p><p data-anim="parallax"><img src="uploads/harbour.jpg" alt="Harbour"></p>',
  anim: { preset: "fade-up", intensity: "subtle", stagger: 120 },
});
await api.addChapter({ number: 2, title: "The market", subtitle: "Where the catch goes", background: "#1b1a17" });
await api.addQuote({ quote: "We sell before the sun is up.", attribution: "Ana Ruiz", role: "Fish trader", anim: { preset: "pull-quote", intensity: "dramatic" } });
await api.addStats({ title: "By the numbers", items: [
  { value: 1200, suffix: " t", label: "landed in March" },
  { value: 72, suffix: "%", label: "sold before 8 a.m.", display: "ring" },
  { value: 38, label: "boats", display: "bar", max: 50 },
] });
await api.addGallery({ title: "On the quay", items: [{ src: "uploads/a.jpg", caption: "Unloading" }, "uploads/b.jpg"] });
await api.addBeforeAfter({ title: "The quay, 1950 and today", before: { src: "uploads/1950.jpg", label: "1950" }, after: { src: "uploads/today.jpg", label: "Today" }, start: 50 });
await api.addStickySplit({ title: "How an auction works", media: "uploads/hall.jpg", side: "left", steps: [
  "Crates are weighed and tagged.",
  { html: "<p>Buyers bid <strong>downwards</strong>.</p>", src: "uploads/clock.jpg" },
] });
await api.addSection("text", { title: "Colour", html: "<p>…</p>", background: "#0e3b43", anim: "color-shift" });
```

Helpers (all return the new section index; all accept `title`, `html` (intro text), `background`,
`height` and `anim`): `addQuote({quote, attribution, role})`, `addStats({items:[{value, label,
prefix, suffix, decimals, display:"card"|"ring"|"bar", max, locale}]})`, `addGallery({items:[src |
{src, caption, alt}]})`, `addBeforeAfter({before, after, start, caption})` (before/after = src or
`{src, alt, label}`), `addStickySplit({media, side, steps:[text | {html|text, src, alt}]})` (a step
with `src` swaps the media), `addChapter({title, number|kicker, subtitle})`, `setMotionStyle(name)`.
They are `addSection("text", {layout, data, …})` underneath; `addSection("hotspot" | "video", {…,
anim})` take `anim` too (hotspot: fade-up / slide-in / reveal-wipe / color-shift; video: color-shift).

**Per-element overrides** in rich text (`html`, or the editor's *Animation › In the text* tools):
`data-anim="<preset>|none"`, `data-anim-intensity`, `data-anim-dir`, `data-anim-delay` (ms) on
paragraphs, headings, list items or images (a `<p data-anim>` holding only an image animates the
image); `<mark>` / `<span data-highlight>` for highlights; `<span class="ias-count" data-count="1200"
data-prefix="$" data-suffix="+" data-decimals="0">` for numbers (the text inside is what shows
without JS and at the end of the count).

Brand colours: the export uses `--ias-brand-accent`, `--ias-brand-highlight` and
`--ias-brand-font-heading` (or `--brand-accent`) when the page defines them.
Pacing: typewriter and word-by-word reveals add their reveal time to the reading estimate.
Pacing badges (ias-pacing.js, `IAS.pacing.model`): 250 words/min, at least 2.5 s per caption,
~2.2 s of scrolling per screen while a caption is up (1.2 s/screen for time estimates). A 3D
section of H vh with F frames gives a caption of D frames `(D + 10) × (100 + H) / 100 × 2.2 / (F − 1)`
seconds on screen. Statuses: lingers (≥ 3.5× the reading time), comfortable (≥ 1×), tight (≥ 0.7×),
too fast. Roughly 2.5 screens (250 vh) per ~20-word caption is enough; you no longer need 4000+ vh.
In an export, `window.IAS_ANIMATE` is the runtime (`state()`, `replay()`, `revealAll()`,
`isReduced()`); in the editor it is the editor API (`IAS_ANIMATE.previewAnimations()` scrolls the
Reader preview through the article).
