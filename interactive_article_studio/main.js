// main.js - Electron main process for Interactive Article Studio (ESM).
//
// Starts the Express server from server.js in-process on 127.0.0.1, then
// shows it in a BrowserWindow. `npm start` (plain Node, no Electron) is not
// affected by this file.
//
// Layout at runtime
//   packaged:  <resources>/app.asar        main.js, server.js, node_modules
//              <resources>/app.asar.unpacked  native addons (onnxruntime-node, sharp)
//              <resources>/public          web UI (extraResources, read-only)
//              <resources>/models/kokoro   TTS model (extraResources, read-only)
//   dev:       everything next to this file (`npm run dev:electron`)
//   data:      app.getPath("userData")     database.db, uploads/, audio/,
//                                          Chromium storage (IndexedDB autosave)
import { app, BrowserWindow, Menu, shell, dialog, session } from "electron";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_NAME = "Interactive Article Studio";
// Preferred port. The renderer's storage (IndexedDB autosave, localStorage)
// is keyed by origin = host + port, so the last port that worked is
// remembered and reused; another port is only used when that one is busy.
const DEFAULT_PORT = 3000;
const isDev = !app.isPackaged;

// Portable Windows build (electron-builder "portable" target): keep all data
// next to the .exe instead of %APPDATA%, as a portable app should.
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath("userData", path.join(process.env.PORTABLE_EXECUTABLE_DIR, `${APP_NAME} Data`));
}

app.setName(APP_NAME);

// --smoke-test runs against a throw-away profile so it never touches the
// user's projects and works even while the real app is open.
if (process.argv.includes("--smoke-test")) {
  app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "ias-smoke-")));
}

// WebGPU (WebSplat trainer) is on by default in Electron/Chromium on macOS and
// Windows. Linux still needs the unsafe flag + Vulkan; IAS_FORCE_WEBGPU=1
// lets users with a blocklisted GPU driver try it anyway.
if (process.platform === "linux" || process.env.IAS_FORCE_WEBGPU === "1") {
  app.commandLine.appendSwitch("enable-unsafe-webgpu");
  if (process.platform === "linux") app.commandLine.appendSwitch("enable-features", "Vulkan");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow = null;
  let serverInstance = null;
  let origin = null;
  let quitting = false;

  const resourcesDir = app.isPackaged ? process.resourcesPath : __dirname;
  const dataDir = app.getPath("userData");
  const settingsFile = path.join(dataDir, "desktop-settings.json");

  function readSettings() {
    try {
      return JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    } catch {
      return {};
    }
  }
  function writeSettings(patch) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), ...patch }, null, 2));
    } catch (err) {
      console.error("Could not save desktop settings:", err.message);
    }
  }

  function isAppUrl(url) {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  }

  function openExternal(url) {
    try {
      const { protocol } = new URL(url);
      if (protocol === "http:" || protocol === "https:" || protocol === "mailto:") {
        shell.openExternal(url);
      }
    } catch {
      /* ignore malformed URLs */
    }
  }

  const iconPath = path.join(resourcesDir, "public", "icon-512.png");

  function secureWebPreferences() {
    return {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    };
  }

  function hardenContents(contents) {
    // Same-origin pop-ups (e.g. "Open WebSplat in a new tab") open as app
    // windows; everything else goes to the default browser.
    contents.setWindowOpenHandler(({ url }) => {
      if (isAppUrl(url) || url === "about:blank") {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 1280,
            height: 860,
            icon: iconPath,
            autoHideMenuBar: process.platform !== "darwin",
            webPreferences: secureWebPreferences(),
          },
        };
      }
      openExternal(url);
      return { action: "deny" };
    });
    // A page with unsaved work asks before closing. Electron shows no question by
    // itself: without this the window would just refuse to close.
    contents.on("will-prevent-unload", (event) => {
      const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents) || undefined, {
        type: "question",
        buttons: ["Keep Editing", "Close Without Saving"],
        defaultId: 0,
        cancelId: 0,
        message: "You have changes that are not saved.",
        detail: "If you close now, these changes are lost.",
      });
      if (choice === 1) event.preventDefault(); // close anyway
    });
    // Never navigate an app window away to a foreign site.
    contents.on("will-navigate", (event, url) => {
      if (!isAppUrl(url)) {
        event.preventDefault();
        openExternal(url);
      }
    });
  }

  function createWindow() {
    mainWindow = new BrowserWindow({
      title: APP_NAME,
      width: 1440,
      height: 900,
      minWidth: 1024,
      minHeight: 680,
      show: false,
      icon: iconPath, // Windows/Linux taskbar; macOS uses the .icns in the bundle
      backgroundColor: "#F4EFE6",
      autoHideMenuBar: false,
      webPreferences: secureWebPreferences(),
    });
    mainWindow.once("ready-to-show", () => mainWindow.show());
    mainWindow.on("closed", () => {
      mainWindow = null;
    });
    // Keep the product name in the title bar instead of the page <title>.
    mainWindow.on("page-title-updated", (event) => event.preventDefault());
    mainWindow.webContents.on("render-process-gone", (_e, details) => {
      console.error("Renderer process gone:", details.reason);
    });
    mainWindow.loadURL(`${origin}/`);
  }

  function buildMenu() {
    const isMac = process.platform === "darwin";
    const viewSubmenu = [
      ...(isDev
        ? [{ role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }, { type: "separator" }]
        : []),
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ];
    const template = [
      ...(isMac ? [{ role: "appMenu" }] : []),
      {
        label: "File",
        submenu: [
          {
            label: "Open Data Folder",
            click: () => shell.openPath(dataDir),
          },
          {
            label: "Open in Browser",
            click: () => origin && shell.openExternal(`${origin}/`),
          },
          { type: "separator" },
          {
            // Published article links (/p/<slug>) can be opened from phones on
            // the same Wi-Fi only when the server listens on all interfaces.
            // Off by default. Other devices must log in with an account
            // (Admin page); this computer is always the built-in admin.
            label: "Allow Access from Local Network",
            type: "checkbox",
            checked: Boolean(readSettings().lanAccess),
            click: async (item) => {
              writeSettings({ lanAccess: item.checked });
              const { response } = await dialog.showMessageBox({
                type: "question",
                buttons: ["Restart Now", "Later"],
                defaultId: 0,
                message: item.checked
                  ? "Other devices on your network will be able to open published articles (and the studio) after a restart. People on other devices log in with an account you create in the studio: account menu (top right) › Admin: people & roles."
                  : "The studio will only be reachable from this computer after a restart.",
              });
              if (response === 0) {
                app.relaunch();
                app.quit();
              }
            },
          },
          { type: "separator" },
          isMac ? { role: "close" } : { role: "quit" },
        ],
      },
      { role: "editMenu" }, // undo/redo/cut/copy/paste/select all (+ macOS speech)
      { label: "View", submenu: viewSubmenu },
      { role: "windowMenu" },
      {
        role: "help",
        submenu: [
          {
            label: "Project on GitHub",
            click: () => shell.openExternal("https://github.com/akbartus/Interactive-Article-Studio"),
          },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function setupPermissions() {
    const allowed = new Set([
      "media", // camera for WebSplat "capture" pages (video only)
      "clipboard-sanitized-write",
      "fullscreen",
      "pointerLock", // A-Frame look controls
    ]);
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const fromApp = isAppUrl(details?.requestingUrl || webContents.getURL());
      callback(fromApp && allowed.has(permission));
    });
    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      return requestingOrigin === origin && allowed.has(permission);
    });
  }

  async function startServer() {
    const { start } = await import("./server.js");
    const settings = readSettings();
    const preferred = Number(settings.port) || DEFAULT_PORT;
    serverInstance = await start({
      port: preferred,
      // Local only unless the user ticked File > Allow Access from Local
      // Network. The window always uses 127.0.0.1 (a secure context for WebGPU).
      host: settings.lanAccess ? "0.0.0.0" : "127.0.0.1",
      strictPort: false,
      resourcesDir,
      dataDir,
      preloadModel: false, // voice model loads on first use (saves ~280 MB at launch)
      // Accounts: this computer is the built-in admin (no login screen).
      // Other devices (only with LAN access on) must log in with an account
      // made in the studio's Admin page. IAS_AUTH=accounts|off overrides.
      authMode: process.env.IAS_AUTH || "local",
    });
    origin = `http://127.0.0.1:${serverInstance.port}`;
    if (serverInstance.port !== preferred) {
      console.warn(
        `Port ${preferred} was busy, using ${serverInstance.port}. ` +
          "Browser storage (autosave) is per port, so it is remembered for next time.",
      );
    }
    writeSettings({ port: serverInstance.port });
  }

  // `<app executable> --smoke-test`: load the UI, check the
  // API, TTS and WebGPU from inside the real (packaged) app, print one JSON
  // line and quit with exit code 0/1. Used by CI and the release checklist.
  // Never plays audio (it only asks the server to write a .wav file).
  async function runSmokeTest() {
    const watchdog = setTimeout(() => {
      process.stdout.write("SMOKE_TEST {\"ok\":false,\"error\":\"timeout\"}\n");
      app.exit(1);
    }, 180000);
    const result = { ok: false, electron: process.versions.electron, node: process.versions.node, platform: `${process.platform}-${process.arch}`, origin, dataDir, resourcesDir };
    try {
      const wc = mainWindow.webContents;
      if (wc.isLoading()) await new Promise((r) => wc.once("did-finish-load", r));
      result.title = await wc.executeJavaScript("document.title");
      result.projects = await wc.executeJavaScript(`fetch("/api/projects").then(r => r.status)`);
      result.webgpu = await wc.executeJavaScript(
        `(async () => { if (!isSecureContext) return "insecure"; if (!navigator.gpu) return "none";
           const a = await navigator.gpu.requestAdapter(); return a ? "ok" : "noadapter"; })()`,
      );
      const tts = await wc.executeJavaScript(
        `fetch("/api/generate-audio", { method: "POST", headers: { "content-type": "application/json" },
           body: JSON.stringify({ text: "Smoke test." }) }).then(r => r.json())`,
      );
      result.tts = tts && tts.success ? tts.audioUrl : `FAILED: ${tts && (tts.details || tts.error)}`;
      result.ok = result.projects === 200 && Boolean(tts && tts.success);
      if (process.env.IAS_SMOKE_OUT) {
        // a picture of the window, next to the result file
        await new Promise((r) => setTimeout(r, 4000));
        const shot = await Promise.race([wc.capturePage(), new Promise((r) => setTimeout(r, 15000, null))]);
        if (shot && !shot.isEmpty()) fs.writeFileSync(`${process.env.IAS_SMOKE_OUT}.png`, shot.toPNG());
      }
    } catch (err) {
      result.error = String(err && err.stack ? err.stack : err);
    }
    clearTimeout(watchdog);
    process.stdout.write(`SMOKE_TEST ${JSON.stringify(result)}\n`);
    // Windows GUI apps have no console: CI reads the result from this file.
    if (process.env.IAS_SMOKE_OUT) {
      try {
        fs.writeFileSync(process.env.IAS_SMOKE_OUT, JSON.stringify(result, null, 2));
      } catch (err) {
        console.error("Could not write IAS_SMOKE_OUT:", err.message);
      }
    }
    process.exitCode = result.ok ? 0 : 1;
    app.quit();
  }

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on("web-contents-created", (_event, contents) => hardenContents(contents));

  app.whenReady().then(async () => {
    buildMenu();
    try {
      await startServer();
    } catch (err) {
      console.error(err);
      dialog.showErrorBox(
        `${APP_NAME} could not start`,
        `The built-in server failed to start:\n\n${err && err.stack ? err.stack : err}\n\n` +
          `Data folder: ${dataDir}`,
      );
      app.exit(1);
      return;
    }
    setupPermissions();
    createWindow();
    if (process.argv.includes("--smoke-test")) runSmokeTest();

    app.on("activate", () => {
      // macOS: re-create the window when the dock icon is clicked.
      if (BrowserWindow.getAllWindows().length === 0 && origin) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  // Close the server, the database and the TTS model once every window is closed
  // (not earlier: "Keep Editing" must leave a working studio).
  app.on("will-quit", (event) => {
    if (quitting || !serverInstance) return;
    event.preventDefault();
    quitting = true;
    // all windows are closed here; a second app.quit() would leave the process running on macOS
    const done = () => app.exit(process.exitCode || 0);
    const timer = setTimeout(done, 5000); // never hang on quit
    serverInstance
      .close()
      .catch((err) => console.error("Shutdown error:", err))
      .finally(() => {
        clearTimeout(timer);
        serverInstance = null;
        done();
      });
  });
}
