# Article Studio story format (`.story.json`)

A story file holds a whole Interactive Article Studio project (3D scene, camera
paths, text slides, article sections, media lists, effects) as one open JSON
document. It is written by **Publish… › Story file › Export story** and read by
**Import story…** (`public/ias-publish.js`).

Use it to archive stories, keep them in version control, move them between
studios, or build your own tools (converters, CMS importers, linters).

## Example

```json
{
  "format": "article-studio-story",
  "version": 1,
  "createdWith": "Interactive Article Studio (A-Frame 1.8.0)",
  "createdAt": "2026-11-20T12:00:00.000Z",
  "project": { "name": "Kelmouth: a harbour through 200 years" },
  "assets": [
    { "path": "uploads/1732104000000-ab12cd34-harbour.glb", "size": 4182016,
      "sha256": "d7e5…a137" },
    { "path": "audio/tts-1732104000000-x1y2z3.wav", "size": 182044 }
  ],
  "data": { "entities": [], "cameraRecordings": [], "articleStructure": { "sections": [] } }
}
```

## Fields

| Field | Type | Required | Meaning |
|---|---|---|---|
| `format` | string | yes | Always `"article-studio-story"`. Readers must reject anything else. |
| `version` | integer ≥ 1 | yes | Format version (see *Versioning*). Current: `1`. |
| `createdWith` | string | no | Free text naming the program that wrote the file. |
| `createdAt` | string | no | ISO 8601 time the file was written. |
| `project.name` | string | no | Human title of the story. Import uses it as the project name. |
| `assets` | array | no | Media files the story uses (see *Assets*). Informational: import does not need it. |
| `data` | object | yes | The project itself: exactly what `SceneManager.captureSceneData()` returns and `SceneManager.restoreScene()` accepts (the same object the studio stores in its database). |

### `data` (version 1)

`data` is the studio's native project object. Keys you will find today
(all optional; readers must ignore keys they don't know):

- `entities`: scene objects (primitives, models, splats, lights, text) with transforms and components
- `cameraRecordings`: camera paths; each has `name` and `step_1 { position[[x,y,z]…], rotation[[x,y,z]…] (degrees), frameCount, duration, frameRate }`
- `selectedRecording`, `scrollAnimation`: camera-path selection and per-path text slides
- `articleStructure.sections[]`: the article, in reading order (`type`: `article` | `3d` | `video` | `hotspot`, plus type-specific fields)
- `effects`, `sky`, `cameraSpeed`, `annotations`, `hotspots`, `videos`, `audio`, `scrollOverlaySettings`

The editor-only view setting `grid` is removed on export.

### Assets

Media are **referenced by path, not embedded**, to keep story files small and
diff-friendly. `assets[]` lists every file the exporter found in `data`
(model / splat / image / video / audio references, including images inside
article HTML):

- `path`: relative to the studio's `public/` folder, e.g. `uploads/…`,
  `audio/…`, `foresthouse.glb`. Never absolute, never containing `..`.
- `size`: bytes, when the file could be read at export time.
- `sha256`: lowercase hex digest, when the browser allowed hashing (secure
  context: `localhost` or HTTPS). Use it to check a copied file is the same.
- `missing: true`: the file was referenced but could not be read when exporting.

Inside `data` the same files appear as the editor uses them: `/uploads/…`,
`/audio/…` or relative names. Remote URLs (`https://…`) are left as they are
and are not listed. Files that were only in browser memory (`blob:` URLs,
added while the server was not running) cannot be represented and will be missing.

## Moving or self-hosting a story

1. Export the story file.
2. Copy the files listed in `assets` along with it, keeping their paths
   (`uploads/`, `audio/` and any root files such as models).
3. On the target studio, put those files into its `public/` folder (or its
   data folder's `uploads/` / `audio/` when it runs with a separate data
   directory), then **Import story…**.

To publish the *article* (not the editable project) on your own website, use
**Publish… › Download › ZIP package** instead: it contains `index.html` and all
media with relative paths, ready for any static host.

## Versioning rules

- `version` is an integer. It changes only for **breaking** changes: a field
  removed, renamed or with a new meaning.
- Adding new optional keys (top level or inside `data`) is **not** breaking and
  keeps the version. Readers must ignore unknown keys and must keep them when
  re-saving where possible.
- A reader must refuse a file whose `version` is higher than it understands
  and say so ("made with a newer Article Studio"). The studio does this.
- A reader should accept every lower version it knows; when version 2 exists,
  the studio will upgrade version-1 files on import.

## Import behaviour (studio)

1. Checks `format`, `version` (integer, 1 ≤ v ≤ 1) and that `data` is an object.
2. Runs the same flow as **Project › New scene**: if the current scene has
   unsaved changes it asks *Save changes?* (Save / Don't save / Cancel).
3. Restores `data` (`restoreScene`), names the project after `project.name`
   and leaves it unsaved, so you choose where to save it. The import is one
   undoable step.
