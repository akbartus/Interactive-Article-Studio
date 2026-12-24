# Splat Editor — shared contract (read before writing code)

The Gaussian splat editor is a standalone same-origin page, `public/splat-editor/index.html`,
opened by the studio in a full-stage dialog with an `<iframe>` (like WebSplat in
`public/ias-websplat.js`). Plain JavaScript only (no TypeScript, no build step, no npm
packages at runtime). Classic scripts or ES modules are both fine inside `splat-editor/`.
WebGL2 is required; WebGPU is optional and must never be required.

**Scope: simple, SuperSplat-style cleanup editor** (own design, not a copy of SuperSplat's UI).
The job is to tidy splats people just generated (WebSplat capture, phone scans): look around,
select junk/floaters/background, delete, crop, straighten (rotate/scale/move), small colour fix,
save back to the article. Keep the tool count small; anything beyond that is optional.
Must-have: orbit camera, rect + brush + sphere/box select, add/subtract, delete, hide/unhide,
invert, crop to box, find floaters, whole-splat transform, undo/redo, Save to article / download.
Nice-to-have (only after must-haves work): lasso, pick by colour, colour adjust, selection transform.

Three agents build it in parallel. **Each owns only its files; never edit another's.**

| Owner | Files |
|---|---|
| A — Core | `public/splat-editor/core/*` (data, renderer, sort worker, picking, edit ops, history, I/O) |
| B — UI   | `public/splat-editor/index.html`, `public/splat-editor/ui/*` (layout, tools, gizmo, panels, shortcuts) |
| C — Integration | `public/ias-splat-editor.js` (+ `.css`), small hooks in `public/index.html`, `public/help/articles.js`, `tools/splat-editor-tests.js`, `public/splat-editor/test/*` |

`index.html` (B) loads core with: `<script src="core/splat-core.js"></script>` (A may make that
file load or bundle the rest of `core/`), then B's `ui/*.js`.

## A → B: `window.SplatCore`

```js
const ed = await SplatCore.create(canvas, { background: "#1b1a17" });

// I/O
await ed.load(source, { name })   // source: URL string | File | Blob | ArrayBuffer; .splat, .ply (3DGS + plain point cloud), also .ksplat/.spz if feasible
ed.export(format)                 // "splat" | "ply" → Promise<Blob>; deleted splats are dropped; respects transforms
ed.info()                         // { name, count, visible, selected, deleted, bounds:{min:[x,y,z],max:[x,y,z]} }

// Camera (orbit around a target; B wires pointer input to these)
ed.camera.orbit(dx, dy); ed.camera.pan(dx, dy); ed.camera.dolly(delta);
ed.camera.frame(which)            // "all" | "selection"
ed.camera.get() / ed.camera.set({ position, target, fov })
ed.camera.view(name)              // "front"|"back"|"left"|"right"|"top"|"bottom"

// Selection — mode: "set" | "add" | "subtract"
ed.select.rect(x0, y0, x1, y1, mode)          // canvas CSS pixels
ed.select.lasso(points /*[[x,y],...]*/, mode)
ed.select.brush(x, y, radiusPx, mode)         // call repeatedly while dragging; one history step per stroke via ed.history.begin()/end()
ed.select.sphere(center, radius, mode)        // world units
ed.select.box(min, max, mode)                 // world units
ed.select.byColor(x, y, tolerance, mode)      // flood by similar colour around the picked splat
ed.select.byOpacity(maxAlpha, mode)           // e.g. faint "floaters"
ed.select.all(); ed.select.none(); ed.select.invert();
ed.pick(x, y)                                 // → { index, position:[x,y,z] } | null (nearest visible splat under cursor)

// Edits (all undoable)
ed.edit.deleteSelected(); ed.edit.hideSelected(); ed.edit.unhideAll();
ed.edit.separate()                            // keep only selection (delete the rest)
ed.edit.cropToBox(min, max)                   // delete outside
ed.edit.transformSelected(mat4 /*Float32Array(16), column-major, world*/)  // or whole scene when nothing selected
ed.edit.setSceneTransform({ position, rotation /*deg*/, scale })           // whole-splat transform
ed.edit.adjustColor({ brightness, contrast, saturation, hue, tint /*"#rrggbb"*/, opacity }, { selectedOnly })
ed.edit.removeFloaters({ minNeighbors, radius })  // statistical outlier removal → selects them (user then deletes)

// History
ed.history.undo(); ed.history.redo(); ed.history.canUndo(); ed.history.canRedo();
ed.history.begin(label); ed.history.end();    // group many ops into one step

// Display
ed.display.set({ mode /*"splats"|"points"|"rings"*/, splatScale /*0..2*/, showSelection, showBounds, showGrid, background })
ed.gizmoAnchor()                              // → [x,y,z] centre of selection (or scene)

// Events
ed.on(name, fn) / ed.off(name, fn)   // "loaded" {count} · "progress" {frac, label} · "selection" {selected} · "change" {} · "history" {canUndo, canRedo} · "error" {message}
ed.dispose()
```

Per-splat state is a `Uint8Array` of flags: bit0 selected, bit1 hidden, bit2 deleted.
Selected splats render tinted (yellow-ish); hidden/deleted are not drawn or picked.
It must stay responsive with **3 million splats on a regular laptop** (integrated GPU):
selection on GPU or in a worker, sorting in a worker, no per-frame allocations.

## Page ↔ studio: `postMessage` (B implements the page side, C the studio side)

Always check `event.origin === location.origin`. Messages are `{ type, ... }`.

| Direction | type | payload |
|---|---|---|
| page → parent | `splat-editor:ready` | `{}` — page is loaded and listening |
| parent → page | `splat-editor:open` | `{ url?, blob?, name }` — load this splat |
| page → parent | `splat-editor:dirty` | `{ dirty: boolean }` |
| page → parent | `splat-editor:save` | `{ blob, name, count, format: "splat" }` — user clicked **Save to article** |
| page → parent | `splat-editor:close` | `{ dirty }` — user clicked Close (parent asks to confirm if dirty) |
| parent → page | `splat-editor:request-save` | `{}` — parent wants a save (page answers with `splat-editor:save`) |

Standalone use (no parent) also works: open file / drag-drop, **Download .splat / .ply**.
URL `?src=<same-origin url>` loads a file on start (used for tests).

## Studio side (C)

- `window.iasAddSplat(url)` (in `public/index.html`) adds a splat entity; existing entity's
  inner `[gaussian-splatting]` element holds `src`.
- `IAS.upload(file, { label })` → `Promise<{ url, uploaded }>` (`public/ias-core.js`, block "was ias-upload.js").
- `IAS_SPLAT_LOD.attach(file, url, splatEl)` makes a preview LOD for files > 30 MB.
- `IAS.history.capture(label)` records an undo step in the studio.
- WebSplat's "Add to scene" offer is in `public/ias-websplat.js` (do **not** edit that file;
  C may add an "Edit first" path from its own file if it can hook in without edits, else skip).
