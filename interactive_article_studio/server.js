// server.js
//
// Two ways to run this file:
//   1. `node server.js` / `npm start`  -> starts on port 3000 exactly as before
//      (database.db next to this file, uploads in public/uploads, audio in
//      public/audio, model in models/kokoro).
//   2. `import { start } from "./server.js"` (the Electron main process does
//      this) -> start({ port, host, dataDir, resourcesDir, ... }) returns
//      { app, server, port, url, close } and writes data under dataDir instead
//      of inside the (read-only) app bundle.
import express from "express";
import { DatabaseSync } from "node:sqlite";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import fs from "fs/promises";
import { realpathSync } from "fs";
import { registerPublishRoutes } from "./server-publish.js";
import { attachCollab, registerCollabRoutes, model as collabModel } from "./server-collab.js";
import { createAuth } from "./server-auth.js";
import { registerWebRoutes } from "./server-web.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Listen on `port`; when it is taken and strictPort is false, try the next
// ports and finally let the OS pick one (port 0).
function listen(app, port, host, strictPort) {
  const candidates = strictPort
    ? [port]
    : [...Array.from({ length: 20 }, (_, i) => port + i), 0];
  return new Promise((resolve, reject) => {
    const tryNext = () => {
      const p = candidates.shift();
      const server = app.listen(p, host);
      server.once("listening", () => resolve(server));
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && candidates.length) {
          console.warn(`Port ${p} is in use, trying another one...`);
          tryNext();
        } else {
          reject(err);
        }
      });
    };
    tryNext();
  });
}

/**
 * Start the studio server.
 * @param {object} [opts]
 * @param {number} [opts.port=3000]       preferred port
 * @param {string} [opts.host]            bind address (default: all interfaces, as before)
 * @param {boolean} [opts.strictPort=true] fail instead of falling back when the port is busy
 * @param {string} [opts.resourcesDir]    folder holding public/ and models/ (read-only is fine)
 * @param {string} [opts.dataDir]         writable folder for database.db, uploads/, audio/
 * @param {boolean} [opts.preloadModel=false] warm up the TTS model in the background (off: it loads on first use, saving ~280 MB)
 * @param {string} [opts.authMode]       "accounts" (default; env IAS_AUTH) | "local" (desktop: this computer is admin) | "off"
 */
export async function start(opts = {}) {
  const {
    port = 3000,
    host,
    strictPort = true,
    resourcesDir = __dirname,
    dataDir,
    preloadModel = false,
    authMode = process.env.IAS_AUTH || "accounts",
  } = opts;

  const app = express();
  const publicDir = path.join(resourcesDir, "public");

  // ────────────────────────────────────────────────────────────────
  // Path setup. Without dataDir the old layout is kept: database.db next to
  // server.js, uploads and audio inside public/.
  // ────────────────────────────────────────────────────────────────
  const dbDir = dataDir || __dirname;
  const uploadDir = dataDir ? path.join(dataDir, "uploads") : path.join(publicDir, "uploads");
  const audioDir = dataDir ? path.join(dataDir, "audio") : path.join(publicDir, "audio");

  await fs.mkdir(dbDir, { recursive: true });
  // Ensure upload directory exists
  await fs.mkdir(uploadDir, { recursive: true });
  // Audio directory setup
  await fs.mkdir(audioDir, { recursive: true });

  // ────────────────────────────────────────────────────────────────
  // TTS Model setup
  // ────────────────────────────────────────────────────────────────
  let tts = null;
  let currentDtype = null;
  let currentDevice = null;

  // Define local model path
  const localModelPath = path.join(resourcesDir, "models", "kokoro");
  console.log(`Model directory: ${localModelPath}`);

  let loadingPromise = null;
  let loadingKey = null;

  async function loadModel(dtype, device) {
    if (tts && currentDtype === dtype && currentDevice === device) {
      return tts;
    }
    // Share an in-flight load instead of starting a second one concurrently
    const key = `${dtype}|${device}`;
    if (loadingPromise && loadingKey === key) {
      return loadingPromise;
    }
    loadingKey = key;
    loadingPromise = loadModelUncached(dtype, device).finally(() => {
      loadingPromise = null;
      loadingKey = null;
    });
    return loadingPromise;
  }

  async function loadModelUncached(dtype, device) {
    console.log(`Loading Kokoro model from local path (dtype=${dtype}, device=${device}) ...`);
    console.log(`Model path: ${localModelPath}`);
    try {
      // Check if model directory exists
      try {
        await fs.access(localModelPath);
        console.log('Model directory found ✓');
      } catch (err) {
        console.error('Model directory not found!');
        throw new Error(`Model directory does not exist: ${localModelPath}`);
      }

      // Imported lazily: kokoro-js pulls in native addons (onnxruntime-node,
      // sharp). If one of them is missing for this platform only TTS fails,
      // the rest of the studio still starts.
      const { KokoroTTS } = await import("kokoro-js");

      // Suppress console.table during library operations
      const originalTable = console.table;
      console.table = () => {};

      try {
        tts = await KokoroTTS.from_pretrained(
          localModelPath,
          {
            dtype,
            device,
            local_files_only: true,
          },
        );
      } finally {
        // Restore even if loading throws
        console.table = originalTable;
      }

      currentDtype = dtype;
      currentDevice = device;
      console.log("Model loaded successfully from local files ✓");
      return tts;
    } catch (err) {
      console.error("Model loading failed:", err.message);
      console.error("Make sure the model files are in:", localModelPath);
      throw err;
    }
  }

  // ────────────────────────────────────────────────────────────────
  // Multer setup – file uploads
  // ────────────────────────────────────────────────────────────────
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      // Never trust the client-supplied name: strip any path components and
      // unsafe characters so it cannot escape uploadDir or break URLs.
      const safeName =
        path
          .basename(String(file.originalname || "file"))
          .replace(/[^A-Za-z0-9._-]/g, "_")
          .replace(/^\.+/, "_")
          .slice(-150) || "file";
      const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
      cb(null, uniqueName);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB max per file
    fileFilter: (req, file, cb) => {
      // Models, splats, images and videos added in the editor are all stored here
      // so they survive reloads, saved projects and exports.
      const allowed = [
        ".gltf", ".glb", ".splat", ".ply", // .ply: WebSplat results
        ".jpg", ".jpeg", ".png", ".gif", ".webp",
        ".mp4", ".webm", ".ogg", ".ogv", ".mov",
      ];
      const ext = path.extname(file.originalname).toLowerCase();
      if (allowed.includes(ext)) {
        cb(null, true);
      } else {
        const err = new Error("Unsupported file type: " + (ext || "none") + ". Allowed: " + allowed.join(" "));
        err.status = 400;
        cb(err, false);
      }
    },
  });

  // ────────────────────────────────────────────────────────────────
  // Middleware
  // ────────────────────────────────────────────────────────────────
  // Accounts + roles (server-auth.js): login gate, CSRF check and role table
  // for every /api route, plus /api/auth/* and /api/admin/*.
  const auth = createAuth({ dataDir: dbDir, mode: authMode });
  console.log(`Accounts: ${auth.mode}`);
  app.use(auth.middleware);
  auth.registerRoutes(app);
  registerPublishRoutes(app, { publicDir, dataDir: dbDir, uploadDir, audioDir }); // hosted links + analytics (own body parsers, before the 50 MB JSON limit)
  registerCollabRoutes(app, { dataDir: dbDir, auth }); // live collaboration: /api/collab/* (server-collab.js)
  registerWebRoutes(app, { auth }); // opt-in web lookups: /api/web/* (server-web.js; own small body parser)
  app.use(express.json({ limit: "50mb" }) /* hotspot images are stored inline as base64 */);

  // Serve uploaded files from the correct directory (registered before the
  // public/ static handler so a dataDir outside public/ wins for /uploads)
  app.use("/uploads", express.static(uploadDir));
  // Serve audio files
  app.use("/audio", express.static(audioDir));
  // Big local AI models (Gemma: drafts and Ask) are not in the installers:
  // the desktop app also looks for them in <data folder>/models (or IAS_MODELS_DIR). Files found
  // there win; anything else falls through to public/ai/models (installer: kokoro only).
  for (const dir of [process.env.IAS_MODELS_DIR, dataDir && path.join(dataDir, "models")]) {
    if (dir) app.use("/ai/models", express.static(dir));
  }
  app.use(express.static(publicDir));

  // ────────────────────────────────────────────────────────────────
  // TTS Endpoints
  // ────────────────────────────────────────────────────────────────
  // Which Kokoro precisions are installed: each one is its own ONNX file in models/kokoro/onnx/.
  // The studio ships only q8 (model_quantized.onnx); others are used only if their file is there.
  const DTYPE_FILES = { fp32: "model.onnx", fp16: "model_fp16.onnx", q8: "model_quantized.onnx", q4: "model_q4.onnx", q4f16: "model_q4f16.onnx" };
  async function installedDtypes() {
    const out = [];
    for (const [k, f] of Object.entries(DTYPE_FILES)) {
      try { await fs.access(path.join(localModelPath, "onnx", f)); out.push(k); } catch (e) {}
    }
    return out;
  }
  app.get("/api/tts-dtypes", async (req, res) => {
    res.json({ installed: await installedDtypes(), default: "q8" });
  });

  app.post("/api/generate-audio", async (req, res) => {
    try {
      let { text, voice, dtype, device } = req.body;

      text = typeof text === "string" ? text.trim() : "";
      if (!text) {
        return res.status(400).json({ error: "Text is required" });
      }
      voice = typeof voice === "string" && voice ? voice : "af_heart";
      dtype = dtype || "q8";
      device = device || "cpu";

      const validDtypes = ["fp32", "fp16", "q8", "q4", "q4f16"];
      const validDevices = ["cpu"];

      if (!validDtypes.includes(dtype)) {
        return res
          .status(400)
          .json({ error: `Invalid dtype. Allowed: ${validDtypes.join(", ")}` });
      }
      if (!validDevices.includes(device)) {
        return res
          .status(400)
          .json({ error: `Invalid device. Allowed: ${validDevices.join(", ")}` });
      }

      // A quality whose file isn't installed falls back to an installed one (q8 first)
      const requested = dtype;
      const have = await installedDtypes();
      if (have.length && !have.includes(dtype)) {
        dtype = have.includes("q8") ? "q8" : have[0];
        console.log(`TTS: "${requested}" is not installed; using "${dtype}" instead.`);
      }

      await loadModel(dtype, device);
      const audio = await tts.generate(text, { voice });

      const timestamp = Date.now();
      const filename = `tts-${timestamp}-${Math.random().toString(36).slice(2, 8)}.wav`;
      const filepath = path.join(audioDir, filename);

      await audio.save(filepath);

      res.json({
        success: true,
        audioUrl: `/audio/${filename}`,
        filename: filename,
        voice,
        dtype,
        requestedDtype: requested,
        device,
        text,
      });
    } catch (err) {
      console.error("TTS generation error:", err);
      res.status(500).json({
        error: "Failed to generate speech",
        details: err.message,
      });
    }
  });

  app.get("/api/voices", async (req, res) => {
    try {
      if (!tts) {
        await loadModel("q8", "cpu");
      }
      const voices = await tts.list_voices();

      // Ensure we return an array
      if (!voices || !Array.isArray(voices)) {
        return res.json([
          "af_heart",
          "af_bella",
          "af_sarah",
          "am_adam",
          "am_michael",
        ]); // fallback defaults
      }

      res.json(voices);
    } catch (err) {
      console.error("Voices endpoint error:", err);
      // Return default voices on error
      res.json(["af_heart", "af_bella", "af_sarah", "am_adam", "am_michael"]);
    }
  });

  // ────────────────────────────────────────────────────────────────
  // Database setup: Node's built-in SQLite (node:sqlite, Node 22.13+ / 23.4+,
  // no npm package or native build). The file is created on first start if
  // it does not exist.
  // ────────────────────────────────────────────────────────────────
  const dbPath = path.join(dbDir, "database.db");
  let db;
  try {
    db = new DatabaseSync(dbPath);
    console.log(`Connected to SQLite database at ${dbPath}`);
  } catch (err) {
    console.error("Failed to open database:", err.message);
    throw err;
  }

  // Same promise-returning helpers as before, so the routes stay unchanged.
  async function runAsync(sql, params = []) {
    const r = db.prepare(sql).run(...params);
    return { lastID: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  async function getAsync(sql, params = []) {
    return db.prepare(sql).get(...params);
  }
  async function allAsync(sql, params = []) {
    return db.prepare(sql).all(...params);
  }

  // Initialize schema (runs once on startup)
  (async () => {
    try {
      await runAsync(`
        CREATE TABLE IF NOT EXISTS projects (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT DEFAULT 'Untitled Project',
          data TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      await runAsync(`
        CREATE TRIGGER IF NOT EXISTS update_timestamp
        AFTER UPDATE ON projects
        FOR EACH ROW
        BEGIN
          UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
        END;
      `);

      console.log("Database schema initialized");
    } catch (err) {
      console.error("Failed to create tables/triggers:", err);
    }
  })();

  // ────────────────────────────────────────────────────────────────
  // API Endpoints
  // ────────────────────────────────────────────────────────────────

  app.get("/api/projects", async (req, res) => {
    try {
      const vis = auth.visibleProjectsSql(req.user);
      const rows = await allAsync(`
        SELECT id, name, created_at, updated_at, owner_user_id
        FROM projects ${vis.where}
        ORDER BY updated_at DESC
      `, vis.params);
      // myRole: what this person may do with each project (owner | writer | 3d-editor | reviewer)
      res.json(rows.map(({ owner_user_id, ...r }) => ({ ...r, myRole: auth.projectRole(req.user, r.id) })));
    } catch (err) {
      console.error("GET /projects error:", err.message);
      res.status(500).json({ error: "Failed to load projects" });
    }
  });

  app.get("/api/project/latest", async (req, res) => {
    try {
      const vis = auth.visibleProjectsSql(req.user);
      const row = await getAsync(`
        SELECT id, name, data, created_at, updated_at
        FROM projects ${vis.where}
        ORDER BY updated_at DESC
        LIMIT 1
      `, vis.params);

      if (!row) {
        return res.status(404).json({ message: "No saved project found yet" });
      }

      const parsedData = JSON.parse(row.data);
      res.json({
        ...row,
        data: parsedData,
      });
    } catch (err) {
      console.error("GET /latest error:", err.message);
      res.status(500).json({ error: "Failed to load latest project" });
    }
  });

  app.get("/api/project/:id", async (req, res) => {
    const { id } = req.params;
    try {
      const row = await getAsync(
        `
        SELECT id, name, data, created_at, updated_at
        FROM projects
        WHERE id = ?
      `,
        [Number(id)],
      );

      if (!row || !auth.projectRole(req.user, row.id)) {
        return res.status(404).json({ error: "Project not found" });
      }

      const parsedData = JSON.parse(row.data);
      res.json({
        ...row,
        data: parsedData,
        myRole: auth.projectRole(req.user, row.id),
      });
    } catch (err) {
      console.error("GET /project/:id error:", err.message);
      res.status(500).json({ error: "Failed to load project" });
    }
  });

  app.post("/api/project/save", async (req, res) => {
    const { name = "Untitled Project", data } = req.body;

    if (!data || typeof data !== "object") {
      return res.status(400).json({ error: "Missing or invalid data object" });
    }

    const jsonString = JSON.stringify(data);

    try {
      const { lastID } = await runAsync(
        `
        INSERT INTO projects (name, data)
        VALUES (?, ?)
      `,
        [name, jsonString],
      );
      auth.setProjectOwner(lastID, req.user); // the creator owns the project

      res.json({
        id: lastID,
        message: "Project saved successfully",
        name,
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      console.error("POST /save error:", err.message);
      res.status(500).json({ error: "Failed to save project" });
    }
  });

  app.put("/api/project/:id", async (req, res) => {
    let { name, data } = req.body;
    const { id } = req.params;

    if (!data || typeof data !== "object") {
      return res.status(400).json({ error: "Missing or invalid data" });
    }

    try {
      // Roles: owners save everything; writers and 3D editors only their part
      // (the rest is kept from the saved copy); reviewers cannot save.
      const role = auth.projectRole(req.user, Number(id));
      if (!role) return res.status(404).json({ error: "Project not found" });
      if (role === "reviewer") {
        return res.status(403).json({ error: "Reviewers can look and comment, but cannot save changes.", code: "role" });
      }
      let ignored = 0;
      if (role !== "owner") {
        const cur = await getAsync(`SELECT name, data FROM projects WHERE id = ?`, [Number(id)]);
        if (!cur) return res.status(404).json({ error: "Project not found" });
        let old = {};
        try { old = JSON.parse(cur.data); } catch {}
        const R = collabModel.toRecords(old);
        const ops = collabModel.diff(R, collabModel.toRecords(data));
        const ok = ops.filter((op) => collabModel.allowed(role, op.k));
        ignored = ops.length - ok.length;
        collabModel.apply(R, ok);
        data = collabModel.fromRecords(R, data);
        if (role !== "writer") name = cur.name; // the title is part of the story
      }
      const { changes } = await runAsync(
        `
        UPDATE projects
        SET name = ?,
            data = ?
        WHERE id = ?
      `,
        [name || "Untitled Project", JSON.stringify(data), Number(id)],
      );

      if (changes === 0) {
        return res.status(404).json({ error: "Project not found" });
      }

      res.json({
        message: "Project updated successfully",
        role,
        ignored,
        note: ignored ? `${ignored} change(s) outside your role were not saved.` : undefined,
      });
    } catch (err) {
      console.error("PUT /:id error:", err.message);
      res.status(500).json({ error: "Failed to update project" });
    }
  });

  app.delete("/api/project/:id", async (req, res) => {
    const { id } = req.params;

    try {
      const role = auth.projectRole(req.user, Number(id));
      if (!role) return res.status(404).json({ error: "Project not found" });
      if (role !== "owner") {
        return res.status(403).json({ error: "Only the project's owner or an admin can delete it.", code: "role" });
      }
      const { changes } = await runAsync(
        `
        DELETE FROM projects WHERE id = ?
      `,
        [Number(id)],
      );

      if (changes === 0) {
        return res.status(404).json({ error: "Project not found" });
      }

      res.json({ message: "Project deleted successfully" });
    } catch (err) {
      console.error("DELETE /:id error:", err.message);
      res.status(500).json({ error: "Failed to delete project" });
    }
  });

  // File upload endpoint
  app.post("/api/upload", upload.single("file"), (req, res) => {
    if (!req.file) {
      return res
        .status(400)
        .json({ error: "No file uploaded or invalid file type" });
    }

    const relativePath = `/uploads/${req.file.filename}`;
    const fullUrl = `${req.protocol}://${req.get("host")}${relativePath}`;

    res.json({
      success: true,
      url: relativePath,
      fullUrl: fullUrl,
      // multer reads the name as latin1: turn it back into UTF-8 (é, ñ …)
      filename: Buffer.from(req.file.originalname, "latin1").toString("utf8"),
      size: req.file.size,
    });
  });

  // Serve main page
  app.get("/", (req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  // JSON error handler (multer rejections, oversize/invalid JSON bodies, etc.)
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    console.error(`${req.method} ${req.path} error:`, err.message);
    const status =
      err instanceof multer.MulterError ? 400 : err.status || err.statusCode || 500;
    res.status(status).json({ error: err.message || "Request failed" });
  });

  // Pre-load model on startup (optional - makes first request faster)
  if (preloadModel) {
    (async () => {
      try {
        console.log("Pre-loading TTS model...");
        await loadModel("q8", "cpu");
        console.log("TTS model ready");
      } catch (err) {
        console.error("Failed to pre-load model:", err.message);
        console.log("TTS model will load on first request");
      }
    })();
  }

  // ────────────────────────────────────────────────────────────────
  // Start server
  // ────────────────────────────────────────────────────────────────
  let server;
  try {
    server = await listen(app, port, host, strictPort);
    attachCollab(server, { dataDir: dbDir, auth }); // collaboration WebSocket on /api/collab/ws
  } catch (err) {
    try { db.close(); } catch {}
    throw err;
  }
  const actualPort = server.address().port;
  // Lets routes (e.g. publish LAN links) know whether other devices can reach us.
  app.set("lanAccess", !(host === "127.0.0.1" || host === "localhost" || host === "::1"));
  const url = `http://${host && host !== "0.0.0.0" && host !== "::" ? host : "localhost"}:${actualPort}`;
  console.log(`Server running at ${url}`);
  console.log(`Open in browser → ${url}`);

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await new Promise((resolve) => {
      server.close(() => resolve());
      // Keep-alive connections would otherwise hold close() open.
      server.closeAllConnections?.();
    });
    try {
      db.close();
    } catch (err) {
      console.error("Error closing database:", err.message);
    }
    auth.close();
    // Release the ONNX Runtime sessions before the process exits; without this
    // onnxruntime-node aborts in its static destructors on macOS
    // ("libc++abi: ... mutex lock failed"), which Electron reports as a crash.
    try {
      if (loadingPromise) await loadingPromise.catch(() => {});
      await tts?.model?.dispose?.();
    } catch (err) {
      console.error("Error releasing TTS model:", err.message);
    }
    tts = null;
  }

  return { app, server, port: actualPort, url, close, paths: { publicDir, localModelPath, dbPath, uploadDir, audioDir } };
}

// ────────────────────────────────────────────────────────────────
// Run directly: `node server.js` / `npm start` (same behaviour as before)
// ────────────────────────────────────────────────────────────────
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(__filename);
  } catch {
    return false;
  }
}

if (isMain()) {
  let instance;
  try {
    instance = await start({ port: Number(process.env.PORT) || 3000 });
  } catch (err) {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  }

  // Graceful shutdown
  process.on("SIGINT", async () => {
    console.log("Shutting down server...");
    try {
      await instance.close();
    } catch (err) {
      console.error("Error closing server:", err.message);
    }
    // Let Node exit on its own once the server and model are released:
    // process.exit() right after onnxruntime-node was used aborts on macOS
    // ("libc++abi: ... mutex lock failed"). The unref'd timer is only a
    // safety net in case something still holds the event loop open.
    process.exitCode = 0;
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
