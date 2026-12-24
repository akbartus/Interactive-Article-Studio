# Windows test checklist

Built on a Mac (cross-build, unsigned), so it has never been started on Windows.
Use a real Windows 10/11 x64 PC. Tick each line; note anything odd with a screenshot.

Files (in `dist/`):
- `Interactive-Article-Studio-0.0.3-win-x64-setup.exe` (installer)
- `Interactive-Article-Studio-0.0.3-win-x64-portable.exe` (no install)
- `Interactive-Article-Studio-0.0.3-win-x64.zip` (unzip and run)

## 1. Install and first start
- [ ] Run the setup .exe. SmartScreen says "Windows protected your PC" (the app is not signed): More info > Run anyway.
- [ ] Installer lets you pick the folder; finishes; Desktop + Start menu shortcuts exist.
- [ ] Start the app. A window opens with the start screen in a few seconds (no "could not start" error box).
- [ ] Title bar shows "Interactive Article Studio"; taskbar shows the app icon (not the default Electron icon).
- [ ] No Windows Firewall prompt on first start (the server only listens on 127.0.0.1).
- [ ] File > Open Data Folder opens `%APPDATA%\Interactive Article Studio\` (database.db, uploads, audio appear there).
- [ ] Start a second copy from the shortcut: the existing window comes to the front, no second window.

## 2. Firewall / local network (optional)
- [ ] File > Allow Access from Local Network > Restart Now. Now Windows Firewall asks: allow on Private networks only.
- [ ] From a phone on the same Wi-Fi, a published article link (/p/...) opens. Then turn the option off again.

## 3. Templates and editing
- [ ] Start from a template: open 3-4 different ones (one "article-*", one 3D, e.g. Architecture tour, Infographics). Thumbnails, pictures and 3D models load.
- [ ] Add an image and a .glb model from your disk (Upload). They show and are still there after closing and reopening the app.
- [ ] Save the project, close the app, reopen: the project is in the list.
- [ ] Undo/redo, copy/paste text (Ctrl+C / Ctrl+V) work.

## 3b. New features (Nov 2026 build)
Checks
- [ ] The checks list offers "Fix" on an issue; the toast says "undo with Ctrl+Z" (not ⌘), and Ctrl+Z really takes it back.

2D blocks and the 2D editor
- [ ] Open a civic template (2D version) and a 2D block (chart, map stops, picture with notes). The 2D editor opens; add, move and delete an item.
- [ ] Undo/Redo buttons show "Ctrl+Z" / "Ctrl+Y" tooltips; Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z work inside the editor.
- [ ] Export as ZIP: the zip contains `ias-2d-blocks.css` and `ias-2d-blocks.js`; the exported page shows the blocks in Edge.

Story sheets
- [ ] Story sheet > Download a blank sheet (.txt). Open it in Notepad: line breaks are correct (not one long line).
- [ ] Fill it in Notepad, save, Open a sheet file: the story is built; Ctrl+Z undoes it.
- [ ] Write a sheet in Word, save as .docx, open it here: text comes in (headings, lists). Also try a .docx saved from Google Docs.
- [ ] A file whose name has spaces or non-English letters (e.g. `Ma histoire é.docx`) opens.

Hotspot editor
- [ ] Add a picture with hotspots: click the picture = new dot, drag = move. The type picker shows the 12 paper-cut icons (none broken).
- [ ] Delete a dot: message says "Undo with Ctrl+Z", and it works. Export to HTML: icons still show offline (they are embedded).

Civic templates
- [ ] Start from each of the six civic templates (City budget, Ballot measure, Flood risk, Council decision, Election results, Development). Thumbnails and pictures load, no broken image icons.

Realistic textures and nature scans (3D)
- [ ] Open a 3D template with ground/streets (e.g. Visual investigation, Place story, Architecture tour): asphalt, paving, grass, wood look photographic (not flat colour). Colours look natural, not washed out or too dark (ACES tone mapping).
- [ ] Asset library > Nature: add Boulder, Shrub, Grass, Coast rocks, Coastal cliff. Each appears with its texture (not white/grey). Test this also with the app installed in a long folder path, e.g. `C:\Users\<long name>\AppData\Local\Programs\Interactive Article Studio\`.
- [ ] Note frame rate / smoothness on an integrated GPU with these scenes.

Voice model on first use
- [ ] Right after start, Task Manager shows the app well under ~300 MB more than before generating voice (the voice model is not loaded yet).
- [ ] First voice-over Generate takes longer (model loads, ~10-40 s); later ones are faster. No error if you press Generate twice quickly.

Models folder for AI (Gemma)
- [ ] File > Open Data Folder, create a `models` folder there and copy a model folder into it with its exact name, e.g. `%APPDATA%\Interactive Article Studio\models\gemma-4-e2b-it-onnx\`. Restart the app: writing help uses it without downloading.
- [ ] Alternatively set environment variable `IAS_MODELS_DIR=D:\AI\models` (a folder containing the model folders) and start the app: the models are found there. Try a path with spaces too.
- [ ] Portable build: the models folder is `Interactive Article Studio Data\models\` next to the .exe.

## 4. Splat editor / WebSplat
- [ ] Add a .splat or .ply and open the splat editor. It opens in the app, you can select/crop, and Save returns to the story.
- [ ] (Optional) Open WebSplat; if the PC has a webcam, the capture page asks for the camera.

## 5. AI on WebGPU (integrated GPU, e.g. Intel Iris / AMD Radeon graphics)
The big model files are NOT in the installer. Expected behaviour without them:
- [ ] Writing help (Gemma): with internet, it offers to download the model from Hugging Face (2.9 GB) and then answers. Without internet it explains the model is missing. It must not crash the window.
- [ ] Note the GPU name and whether WebGPU works: in the AI panel, or Settings that show the GPU. If "WebGPU not available", try starting with environment variable `IAS_FORCE_WEBGPU=1`.
- [ ] While AI runs, Task Manager > Memory: note the peak; after closing the AI panel memory should go down again.

## 6. Voice-over (Kokoro)
Keep the PC volume low, voice will play.
- [ ] Add a voice-over to a section, press Generate. Within ~10-30 s a voice clip appears and plays. (Only q8 quality is installed; other qualities fall back to q8.)
- [ ] Voice list shows several voices; a second generation is faster.

## 7. Export and publish
- [ ] Export the story (HTML / zip). Open the exported file in Edge or Chrome: text, pictures, 3D and audio work.
- [ ] Publish to a link; "Open" shows the article at `http://127.0.0.1:<port>/p/<name>/`.
- [ ] Publish the same article again (update): no error (Windows can lock folders; antivirus may interfere).

## 8. Portable and zip builds
- [ ] Portable .exe starts (first start is slower: it unpacks itself) and creates `Interactive Article Studio Data\` next to the .exe.
- [ ] Zip: unzip to a folder whose path has spaces, e.g. `C:\Users\<you>\My Apps\IAS\`, run `Interactive Article Studio.exe`. Works the same.

## 9. Uninstall
- [ ] Settings > Apps > Interactive Article Studio > Uninstall. The app folder is removed; your data in `%APPDATA%\Interactive Article Studio\` is kept.

## If it fails to start
Run from a Command Prompt to see the error:
```
cd "%LOCALAPPDATA%\Programs\Interactive Article Studio"
"Interactive Article Studio.exe" --smoke-test
```
or set `IAS_SMOKE_OUT=C:\temp\smoke.json` first; the smoke test writes its result (UI, API, voice, WebGPU) to that file.
