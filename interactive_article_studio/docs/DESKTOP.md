# Desktop app (macOS + Windows)

Interactive Article Studio ships as an Electron app. The Electron main process
(`main.js`) starts the same Express server as `npm start` (`server.js`) inside
the app, on `127.0.0.1`, and shows it in a window. `npm start` / `node server.js`
work exactly as before and do not need Electron.

```
main.js                 Electron main process (ESM)
server.js               Express server; `node server.js` or start({...}) from main.js
server-publish.js       published links + analytics (imported by server.js)
build/icon.icns         macOS icon      (scripts/make-icons.sh regenerates all icons
build/icon.ico          Windows icon     from public/favicon.svg, no downloads)
build/icon.png          1024 px master
build/entitlements.mac.plist   hardened-runtime entitlements
scripts/before-pack.cjs stops a build whose native binaries do not match the target
scripts/notarize.cjs    notarizes on macOS when the APPLE_* variables are set
.github/workflows/desktop.yml  (repo root) CI builds for mac arm64, mac x64, win x64
```

## How the packaged app is laid out

| What | Where in the package | Why |
|---|---|---|
| `main.js`, `server*.js`, production `node_modules` | `resources/app.asar` | read-only code |
| `onnxruntime-node/bin/**`, `sharp`, `@img/*` | `resources/app.asar.unpacked` (`asarUnpack`) | native `.node` addons and their `.dylib`/`.dll` must be real files |
| `public/` (web UI, WebSplat) | `resources/public` (`extraResources`) | served by Express from a plain folder |
| `models/kokoro` (124 MB TTS model) | `resources/models/kokoro` (`extraResources`) | read by onnxruntime from a plain folder |

Left out of the package: `docs/`, `OLD/`, `database.db`, `public/uploads`,
`public/audio`, `public/websplat/tests`, `onnxruntime-web` (browser-only, 92 MB),
other platforms' onnxruntime binaries, source maps, TypeScript sources.
`npmRebuild` is off: onnxruntime-node and sharp are N-API prebuilds that load in
Electron without recompiling.

### Where user data lives

Nothing is ever written inside the app (the bundle is read-only and macOS may
run it from a randomized "translocated" path).

| OS | Folder |
|---|---|
| macOS | `~/Library/Application Support/Interactive Article Studio/` |
| Windows (installer / zip) | `%APPDATA%\Interactive Article Studio\` |
| Windows portable `.exe` | `Interactive Article Studio Data\` next to the `.exe` |

It contains `database.db`, `uploads/` (served at `/uploads/...` as before),
`audio/` (generated speech), `published/`, `published-analytics/`,
`desktop-settings.json` (port, LAN setting) and Chromium's own storage
(IndexedDB autosave, localStorage). **File > Open Data Folder** opens it.
Uninstalling keeps this folder.

Moving data from an `npm start` install: copy `database.db`, the contents of
`public/uploads/` into `uploads/` and `public/audio/` into `audio/` while the app
is closed. Browser autosave (IndexedDB) is tied to the address, so export/import
unsaved work through the editor instead.

### Port

The app prefers port 3000 on `127.0.0.1`, falls back to the next free port
(3001...3019, then any) and remembers the port that worked. Browser storage
(autosave) is per port, so the remembered port keeps autosave stable.
`http://127.0.0.1` is a secure context, so WebGPU (WebSplat trainer) and the
camera work.

The server only listens on `127.0.0.1`. **File > Allow Access from Local
Network** (off by default, needs a restart) makes it listen on all interfaces so
published links (`/p/<slug>`) open on phones on the same Wi-Fi. Other
devices must log in to use the editor, with an account made on this computer.
Express exposes the choice
as `app.get("lanAccess")`.

## Build

### First-time setup (downloads, needs approval)

```sh
cd interactive_article_studio
npm run get-voice    # voice model, about 120 MB, once (not in git)
npm install          # adds electron + electron-builder (see "What gets downloaded")
git add package-lock.json   # CI uses `npm ci`, which needs the updated lock file
```

### Try it without packaging

```sh
npm run dev:electron     # opens the app from the source folder (DevTools in the View menu)
npm run smoke:electron   # loads the UI, checks API + TTS + WebGPU, prints one SMOKE_TEST line, quits
```

`smoke:electron` uses a throw-away profile, never plays sound, and is the
fastest way to confirm that Electron's built-in Node has `node:sqlite` and can
load onnxruntime-node (see Troubleshooting).

### macOS

```sh
npm run dist:mac:arm64   # Apple Silicon: dist/*-mac-arm64.dmg and .zip
npm run dist:mac:x64     # Intel:         dist/*-mac-x64.dmg and .zip
npm run dist:mac         # both
```

Separate arm64 and x64 builds, not a universal one: the native addons
(onnxruntime-node ~32-36 MB per arch, sharp/libvips ~17 MB per arch) would be
doubled in a universal app, and electron-builder's universal merge needs both
arches' sharp packages installed at once. Each download is ~half the size.

### Windows

```sh
npm run dist:win         # x64: NSIS installer (*-setup.exe), portable .exe, .zip
npm run dist:win:arm64   # optional arm64 NSIS installer
```

The `.zip` is the same layout as the earlier Windows releases (unzip, run
`Interactive Article Studio.exe`). GitHub release assets must be under 2 GB each,
which these are (~200-300 MB), so the zip no longer needs splitting.

### Cross-building

Build each target on its own OS and CPU. That is what the CI workflow does
(`macos-14` = Apple Silicon, `macos-15-intel` = Intel, `windows-latest`). Push a
tag like `v0.0.3` (or run the workflow by hand) and download the artifacts from
the run.

Why: electron-builder copies `node_modules` from the build machine.
`onnxruntime-node` already contains binaries for every platform, but `sharp`
(imported by transformers.js, which kokoro-js uses) installs only the build
machine's binary (`@img/sharp-<os>-<arch>`). `scripts/before-pack.cjs` stops the
build with a clear message when the target's binaries are missing, instead of
shipping an app whose text-to-speech fails.

To cross-build anyway from this Mac, add the target's sharp binaries first
(npm 10+, small downloads):

```sh
V=$(node -p "require('sharp/package.json').version")
npm install --no-save --os=darwin --cpu=x64 sharp@$V   # for dist:mac:x64
npm install --no-save --os=win32  --cpu=x64 sharp@$V   # for dist:win
```

then run `npm ci` afterwards to return to a clean tree. Building the Windows
installer on macOS may additionally need Wine for editing the `.exe` resources
(icon, version info), depending on the electron-builder version; CI avoids this.

## Signing and notarization

Without certificates the builds are unsigned and still work, with the warnings
described under Troubleshooting.

**macOS** (Apple Developer Program, 99 USD/year):

1. Create a "Developer ID Application" certificate, export it as `.p12`.
2. Locally: keep it in the login keychain (auto-discovered), or set
   `CSC_LINK=/path/cert.p12` and `CSC_KEY_PASSWORD=...`.
3. Notarization: create an app-specific password at appleid.apple.com, then
   ```sh
   export APPLE_ID=you@example.com
   export APPLE_APP_SPECIFIC_PASSWORD=xxxx-xxxx-xxxx-xxxx
   export APPLE_TEAM_ID=ABCDE12345
   npm run dist:mac
   ```
   `scripts/notarize.cjs` (afterSign) submits with notarytool and staples the
   ticket. Without the three variables it prints "notarization skipped".
4. Check: `spctl -a -vvv "dist/mac-arm64/Interactive Article Studio.app"` should
   say `accepted, source=Notarized Developer ID`.

Hardened runtime is on; `build/entitlements.mac.plist` allows JIT /
unsigned executable memory (V8, WebAssembly), disables library validation (the
native addons' dylibs) and allows the camera (WebSplat capture pages;
`NSCameraUsageDescription` is set in Info.plist).

**Windows**: an OV/EV code-signing certificate (`.pfx`): set `CSC_LINK` and
`CSC_KEY_PASSWORD` (or `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD`). EV or Azure
Trusted Signing removes SmartScreen warnings fastest.

**CI**: add the secrets listed at the top of `.github/workflows/desktop.yml`.

## What gets downloaded

| Package / file | When | Approx. size |
|---|---|---|
| `electron@45.4.1` (npm) + Electron runtime zip for this Mac (`electron-v45.4.1-darwin-arm64.zip`) | `npm install` (postinstall) | ~0.3 MB + ~110 MB |
| `electron-builder@26.18.0` and its deps (app-builder-lib, app-builder-bin, 7zip-bin, dmg-builder, @electron/notarize, @electron/osx-sign, @electron/universal, ...) | `npm install` | ~70-100 MB in node_modules |
| Electron runtime zips for other targets (`darwin-x64`, `win32-x64`, `win32-arm64`) | first build for that target | ~105-115 MB each |
| electron-builder tool bundles from github.com/electron-userland/electron-builder-binaries: `nsis` + `nsis-resources`, `winCodeSign` (rcedit/signtool), dmg tooling | first Windows / mac build | ~5-15 MB each |
| `@img/sharp-darwin-x64` + `@img/sharp-libvips-darwin-x64` | only to cross-build mac x64 from Apple Silicon | ~8 MB download |
| `@img/sharp-win32-x64` | only to cross-build Windows from a Mac | ~8 MB download |
| Wine (Homebrew) | only if cross-building Windows on macOS needs it | ~1 GB |

Caches: `~/Library/Caches/electron/` and `~/Library/Caches/electron-builder/`
(Windows: `%LOCALAPPDATA%\electron\Cache`, `%LOCALAPPDATA%\electron-builder\Cache`).

`node:sqlite` needs Node >= 22.13, in Electron too: re-run `npm run smoke:electron` after changing the
Electron version.

Expected app sizes: ~450-550 MB installed (Electron ~250 MB, model 124 MB, node
modules ~135 MB, web UI 31 MB); DMG/installer ~200-280 MB.

## Offline use

The app itself, TTS and WebSplat run offline. Some pages load from CDNs and need
the internet: A-Frame (`aframe.io/releases/1.8.0`), `aframe-troika-text`
(unpkg), three.js r147 and onnxruntime-web (jsdelivr), Quill 1.3.6
(`cdn.quilljs.com`), Google Fonts (Roboto, Roboto Mono, Roboto Condensed,
Fraunces, Inter Tight, JetBrains Mono). Vendoring these into `public/vendor/`
later would make the app fully offline.

## Troubleshooting

**macOS: "Interactive Article Studio is damaged / cannot be opened" (unsigned
build).** macOS 15+: try to open it once, then System Settings > Privacy &
Security > "Open Anyway". Or, after copying it to Applications:
`xattr -dr com.apple.quarantine "/Applications/Interactive Article Studio.app"`.
On Apple Silicon the app must carry at least an ad-hoc signature; check with
`codesign -dv "/Applications/Interactive Article Studio.app"`. If it reports
"not signed": `codesign --force --deep --sign - "/Applications/Interactive Article Studio.app"`.

**Windows: "Windows protected your PC" (SmartScreen).** Click "More info" >
"Run anyway". Goes away with a signed build that has built up reputation (EV:
immediately).

**"could not start" dialog mentioning `node:sqlite`.** The Electron version's
built-in Node lacks the SQLite module. Use an Electron release whose Node is >=
22.13 and includes `node:sqlite` (check with `npm run smoke:electron`).

**Port in use.** Handled automatically (next free port, remembered). If
autosaved work seems missing after a port change, another program took the old
port: free it, delete `"port"` from `desktop-settings.json` or set it back, and
restart.

**WebSplat says "no WebGPU" / "no GPU adapter".** WebGPU is on by default on
macOS and Windows. In VMs, Remote Desktop sessions or with blocklisted drivers
there is no adapter; update the GPU driver. Advanced: start the app with
`IAS_FORCE_WEBGPU=1` to pass `--enable-unsafe-webgpu`.

**Text-to-speech fails, everything else works.** The native TTS libraries did not
load: the package was built on a different OS/CPU than it runs on (rebuild on
the matching CI runner) or antivirus quarantined `onnxruntime.dll`/`DirectML.dll`
in `resources\app.asar.unpacked`.

**Camera does not start (WebSplat capture).** macOS: System Settings > Privacy &
Security > Camera > enable Interactive Article Studio.

## Release checklist

1. Bump `"version"` in `package.json`; update README "Changes".
2. `node --check server.js && node --check main.js`; `npm start` still works.
3. `npm run smoke:electron` prints `"ok":true`.
4. Tag `vX.Y.Z` and push; wait for the three CI jobs (each runs the packaged
   app with `--smoke-test`).
5. On a real Mac (arm64 and, if possible, Intel) and a Windows PC: install from
   the artifacts, create a project, upload a GLB/splat, generate speech, export
   HTML, open WebSplat, quit and reopen (project + autosave still there).
6. macOS signed builds: `spctl -a -vvv` shows Notarized Developer ID.
7. Create the GitHub release; attach the `.dmg`/`.zip` (mac arm64 + x64) and
   `-setup.exe`/`-portable.exe`/`.zip` (Windows); note in the release text which
   builds are unsigned and how to open them (see Troubleshooting).
