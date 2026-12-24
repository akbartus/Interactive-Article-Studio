# Help Center: how to re-take the screenshots

The Help Center (`ias-help.js` + `help/`) shows annotated screenshots of the real editor.
When the UI changes, re-take them with these steps. Each needs about 2 minutes.

## Files

| Image (help/img/) | Used by article (help/articles.js) | Size | What it shows (how it was set up, 2026-12-19) |
|---|---|---|---|
| shot-editor.webp | four-stages | 1280×800, 42 KB | IAS.templates.apply('place-story') (3D), IAS.nav.goStep('write'), preview iframe scrolled to the top, no menu open; viewport 1280×800, full window |
| shot-scene-elements.webp | add-models | 1280×1040, 67 KB | place-story, Scene › On the stage, the next-step line at the top of the panel hidden with its × ("Hide the next-step line"); add the stand-in scan (see below) with Add a file…, set #splat1 position to 5 0 7.5, open Something for scale ▾, click the Splat row in On stage, scroll the panel so the On stage heading is at the top; stage camera at world 7.5 1.9 10.3 looking at 4.95 0.75 7.3. Viewport 1280×1040, full window. |
| shot-camera.webp | camera-paths | 1280×1262, 100 KB | product-teardown, Camera step, the next-step line at the top of the panel hidden with its × ("Hide the next-step line"); timeline made shorter (its resize handle, Arrow Down ×4 → 180 px); click the Back together path, scroll the panel so Saved paths is at the top; no point picked, More camera tools closed; stage camera at world -3.2 3 6.2 looking at 2.6 0.5 0.6. Viewport 1280×1300, crop 0,0 1280×1262 (the old 860×620 crop cannot hold the three steps and the timeline). |
| shot-text-slides.webp | text-slides | 1280×1262, 91 KB | place-story, Camera step, the next-step line at the top of the panel hidden with its × ("Hide the next-step line"); timeline 180 px high; click stop 2 in the timeline's Stops row with a real mouse click (element.click() does nothing): the panel changes to Camera stops with Stop 2 open and the playhead on it; scroll the panel so Stop 2 is at the top. Viewport 1280×1300, crop 0,0 1280×1262. |
| shot-article.webp | article-builder | 1280×880, 42 KB | place-story, IAS.nav.goStep('write') (panel + preview, stage hidden), Phone; IAS.preview.scrollToSection(1) then scroll the preview 120 px back; click ⋯ on the second row (3D scene ‘Arrival’); mouse away from the preview. Viewport 1280×880, full window. |
| shot-preview.webp | reader-preview | 919×824, 28 KB | place-story, Publish step (panel + preview, stage hidden), Phone. Click ⋯ More in the preview bar, move the mouse over the title in the phone (the Click to edit label shows), blur the focused menu item. Viewport 1280×880, crop to the preview pane 361,56 919×824. |
| shot-effects.webp | effects | 1280×880, 63 KB | Fresh place-story (no test scan), Scene › Light & mood, the next-step line at the top of the panel hidden with its × ("Hide the next-step line"); stage camera at world 15 4.5 21 looking at 2.5 2.2 3. Viewport 1280×880, full window. |
| shot-brand.webp | brand-kit | 360×1023, 24 KB | place-story, Publish step (opens on Look). Open Manage looks (the small line under the look cards). Viewport 1280×1500 so the panel does not scroll; crop the left panel 0,229 360×1023 (from the Look / AI review tabs to the Motion row). |
| shot-publish.webp | publish-overview | 860×713, 41 KB | place-story (3D) template, IAS.publish.open() (opens on Before you publish), click Publish anyway; right pane scrolled 14 px so the Download button is whole; viewport 1280×1000, crop to the dialog .iap-dlg 210,144 860×713. Static server, so the Preview link tab is hidden. |
| shot-title-card.webp | title-card | 1280×880, 53 KB | place-story, IAS.nav.goStep('title') (panel + preview, stage hidden), Phone; blur the Headline field, mouse away from the preview. Viewport 1280×880, full window. |
| shot-accent-colour.webp | accent-colour | 350×288, 8 KB | place-story, Publish › Look, click the Colours row to open it. Viewport 1280×1500 (panel scrolls little); crop 0,1032 350×288 (from the Colours row to the hint under the two buttons). |
| shot-closing-picture.webp | closing-picture | 1280×880, 43 KB | place-story, Publish › Look, click the Ending row to open it and scroll it into the middle of the panel; IAS.preview.scrollToSection(9) (the Closing picture section), then scroll the preview 150 px further so the last line shows. Viewport 1280×880, full window. |
| shot-pull-quotes.webp | pull-quotes | 1280×880, 42 KB | place-story, Publish › Look, click the Pull quotes row to open it, click Add pull quote (it becomes section 9, before the closing); IAS.preview.scrollToSection(9), then scroll the preview 200 px back so the quote sits in the middle. Viewport 1280×880, full window. |
| shot-scale-reference.webp | scale-reference | 1100×400, 38 KB | Same set-up as shot-scene-elements, then click Person (scan selected), click the Splat row again so the scan shows its selection box; stage camera at world 9.2 2.1 12.2 looking at 5.7 3.45 7.4. Viewport 1280×1040, crop 0,600 1100×400. |
| shot-ai-draft.webp | ai-draft | 760×904 | Start screen closed, IAS.draft.open(), the hut notes (100 words) set in Your text, textarea blurred; viewport 1280×1080, crop to the dialog .ias-dr 260,88 760×904 (retaken 2026-12-24: no picture options) |
| shot-web-lookups.webp | web-lookups | 560×760, 43 KB | IAS.web.openSettings() on a fresh profile (everything off); viewport 1280×880, crop to the dialog .ias-web-dlg 360,60 560×760 |
| shot-splat-editor.webp | splat-editor | 1232×832, 74 KB | place-story, Scene › On the stage, add the stand-in scan with Add a file…, click Edit splat (under Gaussian splats, below Add to the scene), then Floaters → Find them inside the editor (it is an iframe: splat-editor/index.html). Viewport 1280×880, crop 24,24 1232×832. |
| shot-templates.webp | templates | 1120×705, 64 KB | IAS.onboarding.showStart() (opens by itself on load), click the Civic chip, wait for the card pictures; viewport 1280×800, crop to the dialog box 80,16 1120×705 |
| shot-template-version.webp | template-2d | 1120×440, 34 KB | Start screen, Civic chip, click the Flood risk card (civic-flood-risk); Kind of article left on Words & pictures (2D); viewport 1280×800, crop 80,16 1120×440 (dialog top down to just above How it works) |
| shot-text-width.webp | text-width-pictures | 360×344, 10 KB | place-story, Publish › Look, click the Text width row to open it. Viewport 1280×1500; crop 0,856 360×344 (from the Title card row to the Pull quotes row). |
| shot-hotspot-editor.webp | hotspots | 960×906, 33 KB | IAS.templates.apply('museum-object'); Scene › Pop-up pictures (3D stage) (IAS.nav.go('scene','hotspots-panel')), click the pencil of ‘Look closer’, click row 2 in the list. Viewport 1280×1180, crop to the dialog 40,24 1200×1132, resized to 960 wide. |
| shot-block-editor.webp | blocks-2d | 1280×1240, 81 KB | IAS.templates.apply('civic-city-budget',{mode:'2d'}); IAS.blocks2dEditor.open(2) (the Chart section); click step 2 in Steps; scroll the right column (.ias2de-side) to 135 so Kind of chart is at the top and the numbers table shows. Viewport 1280×1240, full window. |
| shot-story-sheet.webp | story-sheets | 820×530, 52 KB | Start screen › Civic › Council or school board decision (civic-council-decision) › 📝 Write it in a doc (story sheet)…; viewport 1280×800, crop to the dialog .ias-ss 230,103 820×530 |
| shot-ask-studio.webp | ask-studio | 420×610 | Fresh profile, start screen closed, blank article, IAS.assistant.open() (AI not set up, so the panel offers Set up AI); viewport 1280×880, crop 860,36 420×610 (panel .ias-as at 880,70 380×560); retaken 2026-12-24 without the picture menu |
| shot-design-check.webp | design-check | 360×860, 31 KB | IAS.templates.apply('data-story') (3D), IAS.nav.goStep('check'), click Layout on phones, click Check layout, wait, scroll #ias-layout-panel to the bottom; viewport 1280×916, crop 0,56 360×860 |

Illustrations (paper-cut, made with the local ComfyUI, Z-Image Turbo) are not UI pictures:
getting-started, scroll-camera, templates, publishing, collaboration, brand-kit, performance,
voice, effects-mood, recovery, capture, reader. Their prompts are in the section at the end.

## Status (2026-12-19): all 25 shots retaken for the simplified UI

All 25 UI screenshots were retaken on 2026-12-19 after the UI was simplified (step pills without numbers,
**View** menu, one next-step line at the top of the panel, **Publish** › **Look** with **Pick a look**, the Camera
step as a 3-step recipe, **Camera stops** opened from the timeline, preview bar Phone / Tablet / Desktop /
Read like a reader / ⋯ More). Their alt text and callouts in `help/articles.js` were rewritten, the article
sentences that named old buttons were corrected, and every article was opened in the Help Center to check
that the picture loads, its dots sit inside it and the legend is complete.

Which article uses each shot:
shot-editor → four-stages, shot-scene-elements → add-models, shot-camera → camera-paths, shot-text-slides → text-slides, shot-article → article-builder, shot-preview → reader-preview, shot-effects → effects, shot-brand → brand-kit, shot-publish → publish-overview, shot-title-card → title-card, shot-accent-colour → accent-colour, shot-closing-picture → closing-picture, shot-pull-quotes → pull-quotes, shot-scale-reference → scale-reference, shot-ai-draft → ai-draft, shot-web-lookups → web-lookups, shot-splat-editor → splat-editor, shot-templates → templates, shot-template-version → template-2d, shot-text-width → text-width-pictures, shot-hotspot-editor → hotspots, shot-block-editor → blocks-2d, shot-story-sheet → story-sheets, shot-ask-studio → ask-studio, shot-design-check → design-check.

Four shots that had been taken out on 2026-11-26 are back in their articles: shot-editor → four-stages,
shot-article → article-builder, shot-camera → camera-paths, shot-text-slides → text-slides.

Tall shots: `help.css` now caps a screenshot at 720 px high in the Help Center (the box shrinks with the
picture, so the dots still line up). That affects shot-brand (360×1023), shot-ai-draft (760×904),
shot-design-check (360×860) and shot-web-lookups (560×760); the 1280-wide shots are shown 718 px wide as before.

Known small mismatch: shot-closing-picture shows the Publish intro line above the next-step line. Since
2026-12-19 the next-step line is always first (as in shot-pull-quotes); the callouts are not affected.

Recipe notes from this pass (they replace the older method notes below where they differ):

- Headless Chrome with its own fresh profile and `--mute-audio`, the static server
  (`python3 -m http.server <port> --bind 127.0.0.1` in `public/`), driven over the DevTools protocol from a
  small Node script (built-in `fetch` and `WebSocket`), `Page.captureScreenshot` with a clip, `cwebp -q 80`.
- Set the window size with `Browser.setWindowBounds` (add the difference between the wanted and the current
  `innerHeight`). `Emulation.setDeviceMetricsOverride` is lost when the DevTools connection closes, so it
  only works if one script keeps one connection open for the whole shot.
- A stop on the timeline needs a real mouse click (`Input.dispatchMouseEvent`: moved, pressed, released);
  `element.click()` does nothing there. The click changes the panel to **Camera stops**.
- Set the stage view on `document.querySelector('a-scene').camera` in world coordinates; the table gives the numbers used for each 3D shot.
- WebGL in headless Chrome needs `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` (macOS).
- Steps are opened with `IAS.nav.goStep('title'|'write'|'visuals'|'scene'|'camera'|'check'|'publish')`; a
  template with `IAS.templates.apply(id)` (click **Continue without saving** if it asks). The next-step line
  can be hidden with its **×** when it would push the subject out of the picture.
- The helper and the set-up table under **Steps** below are from the November layout; use the
  "What it shows" column above for the current set-up of each shot.

## Status (2026-11-26): help text updated, some shots out of date

The help text was updated for the new UI (top-bar steps Title → Write → Visuals → Check → Publish, Blank 2D/3D,
"+ Add section" menu, one Camera paths editor, slide editor, Before you publish, picture toolbar, Ask help answers).
Shots that no longer matched were taken out of their articles (files kept in help/img/): shot-editor (four-stages),
shot-camera (record-camera), shot-text-slides (text-slides), shot-article (article-builder).

To retake (new UI): shot-editor (top bar with the five steps + Your article card + Title card), shot-camera
(Camera paths: Saved paths, + New camera path, a path in the editor; use it in camera-paths), shot-text-slides
(Story › Slides slide editor with "Camera for this slide"), shot-article (Story › Article with Title card and
+ Add section menu open). Still roughly right but showing the old top bar (Scene / Camera / Story / Publish):
shot-scene-elements, shot-scale-reference, shot-effects, shot-preview, shot-title-card, shot-closing-picture,
shot-pull-quotes, shot-accent-colour, shot-text-width, shot-brand (Brand now also has Animation style),
shot-publish (the dialog now opens on Before you publish), shot-templates (Blank article now asks 2D / 3D).
New articles without pictures that would benefit from one: start-article, article-type, add-section,
change-pictures, camera-paths, focus-object.

## Status (2026-11-21, all shots current at the time)

All UI screenshots are current as of 2026-11-21 (classic layout, place-story template; the 2D shots use
the civic templates named in the table). Last pass: retook the 15 that still showed the old top bar
(**Share**, no View buttons): shot-article, shot-text-slides, shot-preview, shot-title-card, shot-closing-picture,
shot-pull-quotes, shot-scene-elements, shot-camera, shot-effects, shot-scale-reference, shot-publish,
shot-ai-draft, shot-web-lookups, shot-accent-colour, shot-splat-editor. They now show the View switch
(Panel / 3D stage / Preview), **Invite**, **Close panel**, the Story sub-tabs, the Publish tabs
(Brand / AI & review / Layout / Style), Story look with **Text width**, and Camera tabs in the new order
(Ready-made first, Record last). Method: headless Chrome (own profile, `--mute-audio`), static server on
port 8765, viewport set with `Emulation.setDeviceMetricsOverride` (1280×800 / 880 / 1040 / 1080, see the table),
`Page.captureScreenshot` with a clip, `cwebp -q 80` (5–76 KB). Every callout was re-placed beside (not on) its
label and checked on an overlay drawn like the Help center (720 px wide, 26 px dots); the Help center was
opened on each article to check the picture loads and shows its dots. Old images: scratchpad `helpshots2/old/`.
Earlier pass the same day: shot-editor, shot-templates, shot-brand, shot-ask-studio, shot-design-check, and the new
shot-template-version, shot-text-width, shot-hotspot-editor, shot-block-editor, shot-story-sheet. (shot-calm-layout was removed with the calm layout on 2026-11-26.)

### Earlier status (2026-11-21)

All shots were retaken on 2026-11-21 with headless Chrome at 1280 px wide (place-story template +
the Truck test scan), clipped from the page and converted with `cwebp -q 80` (5–70 KB each).
Retaken: shot-editor, shot-templates, shot-scene-elements, shot-camera, shot-effects,
shot-text-slides, shot-article, shot-preview, shot-publish, shot-brand.
New: shot-splat-editor, shot-title-card, shot-accent-colour, shot-closing-picture, shot-pull-quotes,
shot-scale-reference, shot-design-check, shot-web-lookups, shot-ai-draft, shot-ask-studio.

### The stand-in scan (2026-12-24)

The three pictures with a splat (shot-scene-elements, shot-scale-reference, shot-splat-editor) use a scan made from
our own CC0 library model `assets/library/museum/antique-camera.glb`: about 170,000 small splats sampled on its
surface, a round patch of ground and, for the splat editor only, 450 loose specks. It is not shipped. Any scan
you have the rights to works too. The old Truck sample was removed on 2026-12-24 because its licence was unclear.

## Rules

- Use a browser window of about 930×670 CSS px (the screenshots were 800×580 or 800×500).
  For the overview (shot-editor) a 1100×688 viewport was used (the screenshot comes out 800×500).
- Never play sound: mute every `<audio>`/`<video>` before each capture (snippet below).
- Size limit: 150 KB per image. Convert with `cwebp -q 86 [-crop x y w h] in.jpg -o out.webp`.

## Steps

1. Open the studio (`npm start`, then http://localhost:3000/ or the static server).
2. Paste the helper into the DevTools console (or a browser automation tool):

```js
window.__cap = {
  wait: ms => new Promise(r => setTimeout(r, ms)),
  mute() { document.querySelectorAll('audio,video').forEach(m => { m.muted = true; m.pause(); }); try { speechSynthesis.cancel(); } catch (e) {} },
  clean() {
    document.querySelectorAll('[aria-label="Notifications"]').forEach(e => e.style.visibility = 'hidden');
    const st = document.querySelector('.ias-onb-start');
    if (st) { const c = [...st.querySelectorAll('button')].find(b => /^(Close|Cancel)$/.test(b.textContent.trim())); c && c.click(); }
    if (IAS.helpCenter) IAS.helpCenter.close();
  },
  async prep(tpl) {
    this.mute(); this.clean();
    await IAS.lazy('templates'); await IAS.templates.apply(tpl || 'place-story'); await this.wait(5000);
    this.mute(); this.clean();
    if (IAS.preview && IAS.preview.isOpen && IAS.preview.isOpen()) document.getElementById('ias-preview-toggle').click();
    await this.wait(400); this.clean(); return 'ready';
  },
  // callout positions in % of a crop box (CSS px) for [n, selector, label]
  rects(crop, list) {
    return list.map(([n, sel, label]) => {
      const el = document.querySelector(sel); if (!el) return { n, label, missing: sel };
      const r = el.getBoundingClientRect();
      return { n, x: Math.round((r.left + r.width / 2 - crop.x) / crop.w * 1000) / 10,
               y: Math.round((r.top + r.height / 2 - crop.y) / crop.h * 1000) / 10, label };
    });
  },
};
await __cap.prep('place-story');
```

3. For each picture, set up the view, then take the screenshot:

| Image | Set-up in the console |
|---|---|
| shot-editor | `IAS.nav.go('story','scroll-panel'); document.getElementById('ias-preview-toggle').click()` |
| shot-scene-elements | `IAS.nav.go('scene','scene-elements-panel')`; give the stage a nice view: `const c=document.querySelector('a-scene').camera.el.object3D; c.position.set(16,5,20); c.rotation.set(-0.12,0.62,0)` |
| shot-camera | `IAS.nav.go('camera','camera-panel')`, then click the **Record** tab (Camera opens on Ready-made) |
| shot-text-slides | `IAS.nav.go('story','scroll-panel'); IAS.timeline.seek(90)` (a caption is visible on the stage) |
| shot-article + shot-preview | `IAS.nav.go('story','article-structure-panel')`, scroll the panel so **+ Add section** is near the top, open Preview |
| shot-effects | `IAS.nav.go('scene','effects-panel')` |
| shot-brand | `IAS.nav.go('publish','ias-brand-panel')` |
| shot-publish | `IAS.publish.open()` |
| shot-templates | `IAS.onboarding.showStart()` |

4. Crop and convert (crop numbers are in screenshot pixels; see the table at the top).
5. Check the numbered dots: open Help (F1), open the article, and compare each dot with the
   picture. Dot positions are the `callouts` of the article's `img` in `help/articles.js`
   (`x`/`y` = % of the image width/height). `__cap.rects(...)` gives a first guess; then move
   each dot a little to the side of its control so it does not hide the label.
6. Also check the article text: button names in the steps must match the UI.

## Checks after a UI change

- `node --check public/ias-help.js public/help/help-center.js public/help/articles.js`
- Open Help with the **Help** button, **F1** and **?**; search for "record camera", "export",
  "share link", "voice", "make it faster", "recrod camra" (typo): the right article is in the top 3.
- The small **?** next to the stage title (above the side panel) opens the article for that section
  (map: `PANEL_ARTICLE` in `ias-help.js`). Dialogs get a **?** next to their title (`CONTEXT`).

## Illustration prompts (ComfyUI, Z-Image Turbo, 1024×640, 8 steps)

Workflow: a copy of `empty-stage.json` (UNETLoader z_image_turbo_bf16, CLIP qwen_3_4b lumina2,
VAE ae, ModelSamplingAuraFlow 3.0, KSampler res_multistep/simple, cfg 1). Prompt =
prefix + subject + suffix.

- Prefix: "Layered paper-cut craft illustration, stacked cut-paper layers with soft drop shadows
  giving depth, matte colored papers in warm cream, muted teal #2E8C99, ochre #C99A2E, deep green
  and press red #D6452F, clean crafted edges, tactile handmade diorama look, soft even studio
  lighting, plain warm cream paper background (#F4EFE6), generous negative space."
- Suffix: "Absolutely no text, no letters, no words, no logos, no UI."
- Subjects (seed 7100 + i×37, in this order): getting-started (pop-up book with a house and a red
  camera), scroll-camera (paper city, camera on a dotted path, a scroll), templates (fan of five
  cards with dioramas), publishing (paper airplane from a laptop to a phone and tablet),
  collaboration (three paper figures around one diorama table), brand-kit (colour swatch fan and
  a stamp), performance (speedometer and rocket), voice (megaphone with sound rings and
  headphones), effects-mood (paper stage with three coloured spotlights), recovery (life ring
  catching pages), capture (toy truck on a turntable with a ring of photos), reader (phone and
  tablet with a magnifying glass, sun and moon).
- Output: `cwebp -q 84 -resize 800 0 in.png -o help/img/<name>.webp` (≤ 120 KB).
