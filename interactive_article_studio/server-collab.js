// server-collab.js — live collaboration for Interactive Article Studio.
//
//   import { attachCollab, registerCollabRoutes } from "./server-collab.js";
//   registerCollabRoutes(app, { dataDir });      // GET /api/collab/status, /api/collab/model.js, POST /api/collab/share
//   attachCollab(httpServer, { dataDir });       // WebSocket endpoint /api/collab/ws
//
// No dependencies: the WebSocket server (RFC 6455) is implemented here on
// Node's http "upgrade" event, storage uses the built-in node:sqlite in the
// same database.db as the projects table.
//
// Sync model (see iasCollabModel below, shared with the browser):
//   project data  ->  flat "records" map:
//     ent:<uid>   one 3D object (fields: type, src, position, rotation, scale, ...)
//     path:<uid>  one camera path (camera recording)
//     slide:<uid> one text slide (text, frameNumber, durationFrames)
//     sec:<uid>   one article section
//     order:ent|path|slide|sec   arrays of uids
//     fx          effects (stack replaced as a whole)
//     meta:<key>  every other top-level value (sky, annotations, hotspots, ...)
//   ops: { k, f?, v? , d? }  set record k (or field f of record k) to v, or
//   delete it (d:1). The server applies batches in arrival order, numbers them
//   (seq) and rebroadcasts them; the last write to a field wins.
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

// ─────────────────────────────────────────────────────────────────────────────
// Shared model (also served to the browser as /api/collab/model.js, so it must
// stay self-contained ES5 with no outer references).
// ─────────────────────────────────────────────────────────────────────────────
function iasCollabModel() {
  "use strict";
  var FIELD_KINDS = { ent: 1, path: 1, slide: 1, sec: 1 };
  var LOCAL_KEYS = { grid: 1, selectedRecording: 1 };
  var HANDLED = { entities: 1, cameraRecordings: 1, scrollAnimation: 1, articleStructure: 1, effects: 1 };
  var VEC = { position: 1, rotation: 1, scale: 1 };
  var ROLES = ["owner", "writer", "3d-editor", "reviewer"];

  function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  function stable(v) {
    // JSON with sorted object keys, so equal values compare equal
    if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    return "{" + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) {
      return JSON.stringify(k) + ":" + stable(v[k]);
    }).join(",") + "}";
  }
  function eq(a, b) {
    if (a === b) return true;
    return stable(a) === stable(b);
  }
  function r4(n) {
    n = Number(n);
    return isFinite(n) ? Math.round(n * 1e4) / 1e4 : 0;
  }
  function vec(v) {
    if (v === null || v === undefined || v === "") return v;
    if (typeof v === "string") {
      var p = v.trim().split(/[\s,]+/).map(Number);
      return { x: r4(p[0]), y: r4(p[1]), z: r4(p[2]) };
    }
    if (typeof v === "object") return { x: r4(v.x), y: r4(v.y), z: r4(v.z) };
    return v;
  }
  function newUid(prefix) {
    var s = "";
    for (var i = 0; i < 10; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789".charAt(Math.floor(Math.random() * 36));
    return (prefix || "u") + s;
  }
  function kindOf(k) {
    var i = k.indexOf(":");
    return i < 0 ? k : k.slice(0, i);
  }

  // project data (captureSceneData format, items carrying .uid) -> records
  function toRecords(data) {
    var R = {};
    data = data || {};
    function list(kind, arr, normalise) {
      var order = [];
      (arr || []).forEach(function (item, i) {
        if (!item || typeof item !== "object") return;
        var u = typeof item.uid === "string" && item.uid ? item.uid : kind + "_" + i;
        if (R[kind + ":" + u]) u = u + "_" + i; // duplicate uid: keep both
        var rec = clone(item);
        delete rec.uid;
        if (normalise) normalise(rec);
        R[kind + ":" + u] = rec;
        order.push(u);
      });
      R["order:" + kind] = order;
    }
    list("ent", data.entities, function (rec) {
      Object.keys(VEC).forEach(function (f) { if (f in rec) rec[f] = vec(rec[f]); });
    });
    list("path", data.cameraRecordings);
    var sa = data.scrollAnimation;
    list("slide", sa && sa.slides, function (rec) {
      if ("frameNumber" in rec) rec.frameNumber = String(rec.frameNumber);
      if ("durationFrames" in rec) rec.durationFrames = String(rec.durationFrames);
    });
    if (sa && typeof sa === "object") {
      var m = clone(sa);
      delete m.slides;
      // Which camera path someone is LOOKING at is per-person view state, not a
      // shared edit (otherwise a 3D editor's path choice was a "writer" change
      // that got rejected and reverted, leaving their timeline empty).
      delete m.selectedRecording;
      R["meta:scroll"] = m;
    }
    var as = data.articleStructure;
    list("sec", as && as.sections);
    if (data.effects !== undefined) R.fx = clone(data.effects);
    Object.keys(data).forEach(function (k) {
      if (HANDLED[k] || LOCAL_KEYS[k] || k === "uid") return;
      if (data[k] === undefined) return;
      R["meta:" + k] = clone(data[k]);
    });
    return R;
  }

  function ordered(R, kind) {
    var out = [];
    var seen = {};
    (Array.isArray(R["order:" + kind]) ? R["order:" + kind] : []).forEach(function (u) {
      if (typeof u !== "string" || seen[u] || !R[kind + ":" + u]) return;
      seen[u] = 1;
      out.push(u);
    });
    // records missing from the order (concurrent adds) are kept, never lost
    Object.keys(R).sort().forEach(function (k) {
      if (kindOf(k) !== kind) return;
      var u = k.slice(kind.length + 1);
      if (!seen[u]) { seen[u] = 1; out.push(u); }
    });
    return out;
  }

  // records -> project data; view-only keys are taken from `local`
  function fromRecords(R, local) {
    var d = {};
    function items(kind) {
      return ordered(R, kind).map(function (u) {
        var o = clone(R[kind + ":" + u]) || {};
        o.uid = u;
        return o;
      });
    }
    d.entities = items("ent");
    d.cameraRecordings = items("path");
    d.scrollAnimation = Object.assign({ direction: "bottom-to-center", speed: 1, selectedRecording: null }, clone(R["meta:scroll"]) || {});
    delete d.scrollAnimation.selectedRecording; // older states may still carry it
    var localSel = local && local.scrollAnimation ? local.scrollAnimation.selectedRecording : undefined;
    var nPaths = d.cameraRecordings.length;
    d.scrollAnimation.selectedRecording =
      localSel != null && localSel >= 0 && localSel < nPaths ? localSel : nPaths ? 0 : null; // keep my own view, else first path
    d.scrollAnimation.slides = items("slide");
    d.articleStructure = { sections: items("sec"), currentEditIndex: -1 };
    d.effects = R.fx !== undefined ? clone(R.fx) : {};
    Object.keys(R).forEach(function (k) {
      if (k.indexOf("meta:") === 0 && k !== "meta:scroll") d[k.slice(5)] = clone(R[k]);
    });
    if (local) Object.keys(LOCAL_KEYS).forEach(function (k) { if (local[k] !== undefined) d[k] = clone(local[k]); });
    return d;
  }

  // ops turning records a into records b (only `keys` are compared when given)
  function diff(a, b, keys) {
    var ops = [];
    var ks = keys || Object.keys(Object.assign({}, a, b));
    ks.forEach(function (k) {
      var inA = Object.prototype.hasOwnProperty.call(a, k);
      var inB = Object.prototype.hasOwnProperty.call(b, k);
      if (!inA && !inB) return;
      if (!inB) return ops.push({ k: k, d: 1 });
      if (!inA) return ops.push({ k: k, v: clone(b[k]) });
      var x = a[k], y = b[k];
      if (x === y || eq(x, y)) return;
      if (FIELD_KINDS[kindOf(k)] && x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) {
        Object.keys(Object.assign({}, x, y)).forEach(function (f) {
          if (eq(x[f], y[f])) return;
          if (y[f] === undefined) ops.push({ k: k, f: f, d: 1 });
          else ops.push({ k: k, f: f, v: clone(y[f]) });
        });
        return;
      }
      ops.push({ k: k, v: clone(y) });
    });
    return ops;
  }

  // apply ops copy-on-write (records objects are never mutated in place)
  function apply(R, ops) {
    ops.forEach(function (op) {
      if (op.f !== undefined && op.f !== null) {
        var rec = R[op.k];
        if (!rec || typeof rec !== "object" || Array.isArray(rec)) return; // record gone: field edit dropped
        var n = Object.assign({}, rec);
        if (op.d) delete n[op.f];
        else n[op.f] = clone(op.v);
        R[op.k] = n;
      } else if (op.d) {
        delete R[op.k];
      } else {
        R[op.k] = clone(op.v);
      }
    });
    return R;
  }

  // inverse of ops when applied to R (for undo)
  function invert(R, ops) {
    var tmp = Object.assign({}, R);
    var inv = [];
    ops.forEach(function (op) {
      if (op.f !== undefined && op.f !== null) {
        var rec = tmp[op.k];
        if (!rec || typeof rec !== "object") return;
        inv.push(rec[op.f] === undefined ? { k: op.k, f: op.f, d: 1 } : { k: op.k, f: op.f, v: clone(rec[op.f]) });
      } else {
        inv.push(tmp[op.k] === undefined ? { k: op.k, d: 1 } : { k: op.k, v: clone(tmp[op.k]) });
      }
      apply(tmp, [op]);
    });
    return inv.reverse();
  }

  // what each role may change
  function category(k) {
    var kind = kindOf(k);
    if (kind === "slide" || kind === "sec" || k === "order:slide" || k === "order:sec" || k === "meta:scroll" || k === "meta:scrollOverlaySettings") return "text";
    if (kind === "ent" || kind === "path" || k === "order:ent" || k === "order:path" || k === "fx" ||
        k === "meta:sky" || k === "meta:cameraSpeed" || k === "meta:splatEffects" || k === "meta:__fx" || k === "meta:effects") return "3d";
    return "both"; // annotations, hotspots, videos, audio, tooltips, other meta
  }
  function allowed(role, k) {
    if (role === "owner") return true;
    var c = category(k);
    if (role === "writer") return c === "text" || c === "both";
    if (role === "3d-editor") return c === "3d" || c === "both";
    return false;
  }
  function canEdit(role) {
    return role === "owner" || role === "writer" || role === "3d-editor";
  }

  // ── human-readable diff between two record sets ──
  function stripHtml(s) {
    return String(s || "").replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|div|h\d|li)>/gi, " ").replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, " ").trim();
  }
  function textDiff(a, b) {
    var A = stripHtml(a).split(" ").filter(Boolean), B = stripHtml(b).split(" ").filter(Boolean);
    if (A.length * B.length > 250000) {
      return [{ o: "-", t: A.join(" ") }, { o: "+", t: B.join(" ") }].filter(function (s) { return s.t; });
    }
    var n = A.length, m = B.length, i, j;
    var L = [];
    for (i = 0; i <= n; i++) { L.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var out = [];
    function push(o, t) {
      var last = out[out.length - 1];
      if (last && last.o === o) last.t += " " + t;
      else out.push({ o: o, t: t });
    }
    i = 0; j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { push("=", A[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { push("-", A[i]); i++; }
      else { push("+", B[j]); j++; }
    }
    while (i < n) push("-", A[i++]);
    while (j < m) push("+", B[j++]);
    return out;
  }
  function short(s, n) {
    s = String(s == null ? "" : s);
    if (/^data:/.test(s)) return "embedded file";
    s = s.split(/[\\/]/).pop();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  function entLabel(e) {
    if (!e) return "object";
    if (e.name) return e.name;
    if (e.type === "primitive") return (e.kind || "shape") + (e.id ? " " + e.id : "");
    return (e.type || "object") + " " + short(e.src || e.id || "", 28);
  }
  function v3(v) { v = vec(v) || { x: 0, y: 0, z: 0 }; return [v.x, v.y, v.z]; }
  function delta(a, b, ratio) {
    var A = v3(a), B = v3(b);
    var d = B.map(function (x, i) { return ratio ? (A[i] ? r4(x / A[i]) : x) : r4(x - A[i]); });
    var same = ratio ? d.every(function (x) { return x === 1; }) : d.every(function (x) { return x === 0; });
    return same ? null : d;
  }
  function humanDiff(a, b) {
    a = a || {}; b = b || {};
    var groups = { Scene: [], Camera: [], Story: [] };
    function add(g, item) { groups[g].push(item); }
    function lists(kind, group, label, detail) {
      var keys = {};
      Object.keys(a).concat(Object.keys(b)).forEach(function (k) { if (kindOf(k) === kind) keys[k] = 1; });
      Object.keys(keys).sort().forEach(function (k) {
        var x = a[k], y = b[k];
        if (x && !y) add(group, { kind: "removed", label: label(x, k) });
        else if (!x && y) add(group, { kind: "added", label: label(y, k) });
        else if (!eq(x, y)) add(group, Object.assign({ kind: "changed", label: label(y, k) }, detail(x, y)));
      });
      var oa = ordered(a, kind).filter(function (u) { return b[kind + ":" + u]; });
      var ob = ordered(b, kind).filter(function (u) { return a[kind + ":" + u]; });
      if (oa.join() !== ob.join()) add(group, { kind: "changed", label: "Order of " + ({ ent: "objects", path: "camera paths", slide: "slides", sec: "sections" })[kind] + " changed" });
    }
    lists("ent", "Scene", entLabel, function (x, y) {
      var r = { fields: [] };
      var tf = {};
      var dp = delta(x.position, y.position), dr = delta(x.rotation, y.rotation), ds = delta(x.scale || "1 1 1", y.scale || "1 1 1", true);
      if (dp) tf.move = dp;
      if (dr) tf.rotate = dr;
      if (ds) tf.scale = ds;
      if (Object.keys(tf).length) r.tf = tf;
      Object.keys(Object.assign({}, x, y)).forEach(function (f) {
        if (!VEC[f] && !eq(x[f], y[f])) r.fields.push(f);
      });
      return r;
    });
    lists("path", "Camera", function (p) { return p.name || "Camera path"; }, function (x, y) {
      var fields = Object.keys(Object.assign({}, x, y)).filter(function (f) { return !eq(x[f], y[f]); });
      var r = { fields: fields };
      if (x.name !== y.name) r.detail = "renamed from “" + (x.name || "") + "”";
      return r;
    });
    var slideNo = {};
    ordered(b, "slide").forEach(function (u, i) { slideNo[u] = i + 1; });
    ordered(a, "slide").forEach(function (u, i) { if (!slideNo[u]) slideNo[u] = i + 1; });
    lists("slide", "Story", function (s, k) {
      var t = stripHtml(s.text);
      return "Slide " + (slideNo[k.slice(6)] || "") + (t ? ": “" + short(t, 40) + "”" : "");
    }, function (x, y) {
      var r = { fields: [] };
      if (x.text !== y.text) r.text = textDiff(x.text, y.text);
      if (String(x.frameNumber) !== String(y.frameNumber)) r.fields.push("frame " + x.frameNumber + " → " + y.frameNumber);
      if (String(x.durationFrames) !== String(y.durationFrames)) r.fields.push("duration " + x.durationFrames + " → " + y.durationFrames);
      return r;
    });
    lists("sec", "Story", function (s) { return "Section “" + short(s.title || s.name || s.type || "section", 40) + "”"; }, function (x, y) {
      var r = { fields: Object.keys(Object.assign({}, x, y)).filter(function (f) { return !eq(x[f], y[f]); }) };
      if (x.content !== y.content && (x.content || y.content)) r.text = textDiff(x.content, y.content);
      if (x.title !== y.title && (x.title || y.title)) r.detail = "title “" + (x.title || "") + "” → “" + (y.title || "") + "”";
      return r;
    });
    function single(k, group, label) {
      var x = a[k], y = b[k];
      if (x === undefined && y === undefined) return;
      if (!eq(x, y)) add(group, { kind: x === undefined ? "added" : y === undefined ? "removed" : "changed", label: label });
    }
    if (!eq(a.fx, b.fx)) {
      var sa = (a.fx && a.fx.stack) || [], sb = (b.fx && b.fx.stack) || [];
      add("Scene", { kind: "changed", label: "Effects", detail: sa.map(function (e) { return e.type; }).join(", ") + " → " + (sb.map(function (e) { return e.type; }).join(", ") || "none") });
    }
    single("meta:sky", "Scene", "Sky colour");
    single("meta:annotations", "Scene", "Annotations");
    single("meta:tooltips", "Scene", "Text labels");
    single("meta:hotspots", "Scene", "Hotspots");
    single("meta:splatEffects", "Scene", "Splat effects");
    single("meta:cameraSpeed", "Camera", "Camera speed");
    single("meta:scroll", "Story", "Scroll settings");
    single("meta:scrollOverlaySettings", "Story", "Text overlay style");
    single("meta:videos", "Story", "Videos");
    single("meta:audio", "Story", "Audio");
    var counts = { added: 0, removed: 0, changed: 0 };
    var out = Object.keys(groups).map(function (g) {
      groups[g].forEach(function (it) { counts[it.kind]++; });
      return { name: g, items: groups[g] };
    });
    return { groups: out, counts: counts };
  }

  return {
    ROLES: ROLES,
    clone: clone,
    eq: eq,
    vec: vec,
    newUid: newUid,
    kindOf: kindOf,
    toRecords: toRecords,
    fromRecords: fromRecords,
    ordered: ordered,
    diff: diff,
    apply: apply,
    invert: invert,
    category: category,
    allowed: allowed,
    canEdit: canEdit,
    humanDiff: humanDiff,
    textDiff: textDiff,
    stripHtml: stripHtml,
  };
}

export const model = iasCollabModel();
const MODEL_JS =
  "/* generated by server-collab.js */\n(function(){var M=(" + iasCollabModel.toString() + ")();" +
  "window.IAS=window.IAS||{};window.IAS.collabModel=M;})();\n";

// ─────────────────────────────────────────────────────────────────────────────
// Limits
// ─────────────────────────────────────────────────────────────────────────────
const WS_PATH = "/api/collab/ws";
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 16 * 1024 * 1024; // project data can hold inline images
const MAX_SMALL = 64 * 1024; // non-op messages
const MAX_OPS = 5000;
const PING_MS = 25000;
const RATE = { perSec: 40, burst: 200 }; // messages per connection
const MAX_BUFFERED = 64 * 1024 * 1024;
const AUTO_VERSION_MS = 10 * 60 * 1000;
const ROOM_GRACE_MS = 20000;
const MAX_COMMENT = 4000;
const MAX_THUMB = 400 * 1024;
const ROLES = ["owner", "writer", "3d-editor", "reviewer"];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function cleanText(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max);
}
function cleanName(s) {
  return cleanText(s, 40).replace(/\s+/g, " ").trim() || "Guest";
}
function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function isPlainObject(o) {
  return !!o && typeof o === "object" && !Array.isArray(o);
}
function jsonSize(v) {
  try { return JSON.stringify(v).length; } catch { return Infinity; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hub: one per data directory (shared by the routes and the WebSocket server)
// ─────────────────────────────────────────────────────────────────────────────
const hubs = new Map();
function getHub(dataDir) {
  const dir = path.resolve(dataDir || process.cwd());
  if (!hubs.has(dir)) hubs.set(dir, new Hub(dir));
  return hubs.get(dir);
}

class Hub {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.secret = this.loadSecret();
    this.db = new DatabaseSync(path.join(dir, "database.db"));
    try { this.db.exec("PRAGMA busy_timeout = 4000"); } catch {}
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT DEFAULT 'Untitled Project',
        data TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS collab_rooms (
        project_id INTEGER PRIMARY KEY,
        owner_pub TEXT,
        link_version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS collab_members (
        project_id INTEGER NOT NULL,
        user_pub TEXT NOT NULL,
        name TEXT,
        color TEXT,
        role_override TEXT,
        first_seen INTEGER,
        last_seen INTEGER,
        PRIMARY KEY (project_id, user_pub)
      );
      CREATE TABLE IF NOT EXISTS collab_state (
        project_id INTEGER PRIMARY KEY,
        seq INTEGER NOT NULL,
        records TEXT NOT NULL,
        base_updated_at TEXT,
        saved_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS collab_ops (
        project_id INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        user_pub TEXT,
        ops TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, seq)
      );
      CREATE TABLE IF NOT EXISTS collab_comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL,
        parent_id INTEGER,
        author_pub TEXT,
        author_name TEXT,
        author_color TEXT,
        rec INTEGER,
        frame INTEGER,
        entity_uid TEXT,
        text TEXT NOT NULL,
        mentions TEXT,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS collab_comments_project ON collab_comments(project_id);
      CREATE TABLE IF NOT EXISTS collab_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        author_pub TEXT,
        author_name TEXT,
        seq INTEGER,
        records TEXT NOT NULL,
        thumb TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS collab_versions_project ON collab_versions(project_id);
    `);
    this.rooms = new Map(); // projectId -> Room
    this.connections = new Set();
    this.closed = false;
  }

  loadSecret() {
    const f = path.join(this.dir, "collab-secret.key");
    try {
      const s = fs.readFileSync(f, "utf8").trim();
      if (s.length >= 32) return s;
    } catch {}
    const s = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(f, s, { mode: 0o600 });
    return s;
  }

  // ── signed room tokens: base64url(payload).base64url(hmac) ──
  sign(payload) {
    const body = b64url(JSON.stringify(payload));
    const mac = b64url(crypto.createHmac("sha256", this.secret).update(body).digest());
    return body + "." + mac;
  }
  verify(token) {
    if (typeof token !== "string" || token.length > 600) return null;
    const i = token.indexOf(".");
    if (i < 1) return null;
    const body = token.slice(0, i);
    const mac = Buffer.from(token.slice(i + 1).replace(/-/g, "+").replace(/_/g, "/"), "base64");
    const want = crypto.createHmac("sha256", this.secret).update(body).digest();
    if (mac.length !== want.length || !crypto.timingSafeEqual(mac, want)) return null;
    let p;
    try { p = JSON.parse(Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch { return null; }
    if (!isPlainObject(p) || !Number.isInteger(p.p) || !ROLES.includes(p.r)) return null;
    const room = this.roomRow(p.p);
    if (!room) return null;
    if (p.r !== "owner" && p.v !== room.link_version) return null; // links were reset
    return p;
  }
  pubOf(userId) {
    return crypto.createHash("sha256").update("ias-collab:" + userId).digest("hex").slice(0, 16);
  }

  roomRow(projectId) {
    return this.db.prepare("SELECT project_id, owner_pub, link_version FROM collab_rooms WHERE project_id = ?").get(projectId);
  }
  projectRow(projectId) {
    return this.db.prepare("SELECT id, name, data, updated_at FROM projects WHERE id = ?").get(projectId);
  }
  invites(projectId) {
    const room = this.roomRow(projectId);
    const out = {};
    for (const r of ["writer", "3d-editor", "reviewer"]) out[r] = this.sign({ p: projectId, r, v: room.link_version, n: b64url(crypto.randomBytes(6)) });
    return out;
  }

  // POST /api/collab/share
  share({ projectId, ownerToken, userId, loopback, resetLinks, accountOwner }) {
    if (!Number.isInteger(projectId) || projectId < 1) return { status: 400, body: { error: "Invalid project id" } };
    if (!this.projectRow(projectId)) return { status: 404, body: { error: "Save the project to the server first" } };
    if (typeof userId !== "string" || userId.length < 8 || userId.length > 80) return { status: 400, body: { error: "Invalid user id" } };
    const pub = this.pubOf(userId);
    let room = this.roomRow(projectId);
    let isOwner = false;
    if (!room) {
      this.db.prepare("INSERT INTO collab_rooms (project_id, owner_pub, link_version, created_at) VALUES (?, ?, 1, ?)").run(projectId, pub, Date.now());
      room = this.roomRow(projectId);
      isOwner = true;
    } else {
      const t = ownerToken ? this.verify(ownerToken) : null;
      isOwner = (t && t.r === "owner" && t.p === projectId) || room.owner_pub === pub || !!loopback;
    }
    // With accounts (server-auth.js) the account decides: project owner or admin.
    if (accountOwner !== undefined) isOwner = !!accountOwner;
    if (!isOwner) return { status: 403, body: { error: "Only the owner can create invite links. Ask them for a link." } };
    if (resetLinks) {
      this.db.prepare("UPDATE collab_rooms SET link_version = link_version + 1 WHERE project_id = ?").run(projectId);
      const live = this.rooms.get(projectId);
      if (live) for (const c of live.clients) if (c.role !== "owner" && c.tokenVersion !== live.linkVersion() ) c.close(4001, "Invite links were reset");
    }
    return {
      status: 200,
      body: { projectId, ownerToken: this.sign({ p: projectId, r: "owner", n: b64url(crypto.randomBytes(6)) }), invites: this.invites(projectId) },
    };
  }

  room(projectId) {
    let r = this.rooms.get(projectId);
    if (!r) {
      r = new Room(this, projectId);
      this.rooms.set(projectId, r);
    }
    return r;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const r of this.rooms.values()) r.shutdown();
    this.rooms.clear();
    try { this.db.close(); } catch {}
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Room: authoritative state for one project
// ─────────────────────────────────────────────────────────────────────────────
class Room {
  constructor(hub, projectId) {
    this.hub = hub;
    this.db = hub.db;
    this.id = projectId;
    this.clients = new Set();
    this.lastPresence = new Map(); // sid -> presence
    this.saveTimer = null;
    this.emptyTimer = null;
    this.lastVersionAt = Date.now();
    this.dirtySinceVersion = false;
    this.load();
  }
  linkVersion() {
    const r = this.hub.roomRow(this.id);
    return r ? r.link_version : 0;
  }
  load() {
    const proj = this.hub.projectRow(this.id);
    const st = this.db.prepare("SELECT seq, records, base_updated_at FROM collab_state WHERE project_id = ?").get(this.id);
    this.name = proj ? proj.name : "Untitled";
    if (st && (!proj || st.base_updated_at === proj.updated_at)) {
      this.seq = st.seq;
      this.records = JSON.parse(st.records);
    } else {
      // first session, or the project was saved without a session since
      let data = {};
      try { data = proj ? JSON.parse(proj.data) : {}; } catch {}
      for (const listName of ["entities", "cameraRecordings"]) {
        if (Array.isArray(data[listName])) data[listName].forEach((it) => { if (isPlainObject(it) && !it.uid) it.uid = model.newUid(listName === "entities" ? "e" : "p"); });
      }
      const sa = data.scrollAnimation;
      if (sa && Array.isArray(sa.slides)) sa.slides.forEach((s) => { if (isPlainObject(s) && !s.uid) s.uid = model.newUid("s"); });
      const as = data.articleStructure;
      if (as && Array.isArray(as.sections)) as.sections.forEach((s) => { if (isPlainObject(s) && !s.uid) s.uid = model.newUid("c"); });
      this.records = model.toRecords(data);
      this.seq = (st && st.seq) || 0;
      this.persistState(proj ? proj.updated_at : null);
    }
    const lv = this.db.prepare("SELECT MAX(created_at) AS t FROM collab_versions WHERE project_id = ?").get(this.id);
    if (lv && lv.t) this.lastVersionAt = lv.t;
  }
  persistState(baseUpdatedAt) {
    if (baseUpdatedAt === undefined) {
      const st = this.db.prepare("SELECT base_updated_at FROM collab_state WHERE project_id = ?").get(this.id);
      baseUpdatedAt = st ? st.base_updated_at : null;
      // a regular Save during the session moved updated_at: it saved this same state
      const proj = this.hub.projectRow(this.id);
      if (proj) baseUpdatedAt = proj.updated_at;
    }
    this.db.prepare(
      "INSERT INTO collab_state (project_id, seq, records, base_updated_at, saved_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(project_id) DO UPDATE SET seq = excluded.seq, records = excluded.records, base_updated_at = excluded.base_updated_at, saved_at = excluded.saved_at",
    ).run(this.id, this.seq, JSON.stringify(this.records), baseUpdatedAt, Date.now());
  }
  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try { this.persistState(); } catch (e) { console.error("[collab] save failed:", e.message); }
    }, 2000);
  }
  // Last person left: write the shared state into the project itself.
  flushToProject() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const proj = this.hub.projectRow(this.id);
    if (!proj) return;
    try {
      let local = {};
      try { local = JSON.parse(proj.data); } catch {}
      const data = model.fromRecords(this.records, local);
      this.db.prepare("UPDATE projects SET data = ? WHERE id = ?").run(JSON.stringify(data), this.id);
      const after = this.hub.projectRow(this.id);
      this.persistState(after ? after.updated_at : null);
    } catch (e) {
      console.error("[collab] could not write the shared state to the project:", e.message);
    }
  }
  shutdown() {
    clearTimeout(this.emptyTimer);
    for (const c of this.clients) c.close(1001, "Server shutting down");
    try { this.flushToProject(); } catch {}
  }

  members() {
    return this.db.prepare("SELECT user_pub, name, color, role_override, last_seen FROM collab_members WHERE project_id = ?").all(this.id);
  }
  userList() {
    return [...this.clients].filter((c) => c.joined).map((c) => c.publicInfo());
  }
  broadcast(msg, except) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.joined && c !== except) c.sendRaw(s);
  }

  join(client, hello, tok) {
    clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
    const pub = this.hub.pubOf(hello.user.id);
    const member = this.db.prepare("SELECT role_override, first_seen FROM collab_members WHERE project_id = ? AND user_pub = ?").get(this.id, pub);
    const roomRow = this.hub.roomRow(this.id);
    let role = tok.r;
    if (role !== "owner") {
      if (roomRow && roomRow.owner_pub === pub) role = "owner";
      else if (member && ROLES.includes(member.role_override)) role = member.role_override;
    }
    // Accounts: the account role is the most a person can do; the link can
    // only lower it. Joining also adds the project to their Open list.
    const auth = this.hub.auth;
    if (auth && client.account) {
      role = auth.sessionRole(client.account, this.id, role);
      auth.recordMember(client.account, this.id, role);
    }
    const firstJoin = !member;
    const now = Date.now();
    this.db.prepare(
      "INSERT INTO collab_members (project_id, user_pub, name, color, role_override, first_seen, last_seen) VALUES (?, ?, ?, ?, NULL, ?, ?) " +
      "ON CONFLICT(project_id, user_pub) DO UPDATE SET name = excluded.name, color = excluded.color, last_seen = excluded.last_seen",
    ).run(this.id, pub, hello.user.name, hello.user.color, now, now);

    client.pub = pub;
    client.role = role;
    client.tokenVersion = tok.v;
    client.name = hello.user.name;
    client.color = hello.user.color;
    client.joined = true;
    client.room = this;
    this.clients.add(client);

    client.send({
      t: "welcome",
      proto: 1,
      you: client.publicInfo(),
      project: { id: this.id, name: this.name },
      seq: this.seq,
      state: this.records,
      users: this.userList(),
      presence: Object.fromEntries(this.lastPresence),
      comments: this.comments(),
      versions: this.versionList(),
      members: role === "owner" ? this.memberList() : undefined,
    });
    this.broadcast({ t: "join", user: client.publicInfo() }, client);
    if (firstJoin) {
      // automatic version on each first join (the joiner sends the thumbnail)
      const v = this.saveVersion({ name: "Before " + client.name + " joined", kind: "join", author: client });
      client.send({ t: "thumb.request", id: v.id, delay: 2500 });
    }
  }
  leave(client) {
    if (!this.clients.delete(client)) return;
    this.lastPresence.delete(client.sid);
    if (this.hub.closed) return;
    if (client.joined) {
      this.db.prepare("UPDATE collab_members SET last_seen = ? WHERE project_id = ? AND user_pub = ?").run(Date.now(), this.id, client.pub);
      this.broadcast({ t: "leave", sid: client.sid });
    }
    if (!this.clients.size && !this.hub.closed) {
      this.emptyTimer = setTimeout(() => {
        if (this.clients.size) return;
        this.flushToProject();
        this.hub.rooms.delete(this.id);
      }, ROOM_GRACE_MS);
      this.emptyTimer.unref?.();
    }
  }

  // ── ops ──
  validOp(op) {
    if (!isPlainObject(op) || typeof op.k !== "string" || op.k.length > 200) return false;
    if (!/^(ent|path|slide|sec):[A-Za-z0-9_~.-]{1,64}$|^order:(ent|path|slide|sec)$|^fx$|^meta:[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(op.k)) return false;
    if (op.f !== undefined && (typeof op.f !== "string" || !/^[A-Za-z_$][A-Za-z0-9_$-]{0,63}$/.test(op.f) || op.f === "__proto__" || op.f === "constructor" || op.f === "prototype")) return false;
    if (op.d !== undefined && op.d !== 1) return false;
    if (op.d === undefined && !("v" in op)) return false;
    if (op.k.startsWith("order:") && !op.d && (op.f !== undefined || !Array.isArray(op.v) || op.v.length > 10000 || !op.v.every((u) => typeof u === "string" && u.length <= 64))) return false;
    if (/^(ent|path|slide|sec):/.test(op.k) && op.f === undefined && !op.d && !isPlainObject(op.v)) return false;
    for (const k of Object.keys(op)) if (!["k", "f", "v", "d"].includes(k)) return false;
    return true;
  }
  onOps(client, msg) {
    const cid = typeof msg.cid === "string" ? msg.cid.slice(0, 40) : null;
    const reject = (reason) => client.send({ t: "reject", cid, reason });
    if (!Array.isArray(msg.ops) || !msg.ops.length || msg.ops.length > MAX_OPS) return reject("Invalid change");
    if (!msg.ops.every((op) => this.validOp(op))) return reject("Invalid change");
    const denied = msg.ops.find((op) => !model.allowed(client.role, op.k));
    if (denied) {
      return reject(client.role === "reviewer"
        ? "Reviewers can comment only"
        : (client.role === "writer" ? "Writers can edit text only (slides, sections, titles, captions)" : "3D editors can edit the scene, camera paths, effects and timeline only"));
    }
    model.apply(this.records, msg.ops);
    this.seq++;
    const out = { t: "ops", seq: this.seq, by: client.sid, cid, ops: msg.ops };
    if (msg.label) out.label = cleanText(msg.label, 60);
    this.broadcast(out);
    try {
      this.db.prepare("INSERT INTO collab_ops (project_id, seq, user_pub, ops, created_at) VALUES (?, ?, ?, ?, ?)").run(this.id, this.seq, client.pub, JSON.stringify(msg.ops), Date.now());
      if (this.seq % 500 === 0) this.db.prepare("DELETE FROM collab_ops WHERE project_id = ? AND seq < ?").run(this.id, this.seq - 5000);
    } catch (e) {
      console.error("[collab] op log:", e.message);
    }
    this.scheduleSave();
    this.dirtySinceVersion = true;
    if (Date.now() - this.lastVersionAt >= AUTO_VERSION_MS) {
      const v = this.saveVersion({ name: "Auto-save", kind: "auto", author: client });
      client.send({ t: "thumb.request", id: v.id, delay: 300 });
    }
  }

  // ── versions ──
  saveVersion({ name, kind, author, records, thumb }) {
    const now = Date.now();
    const r = this.db.prepare(
      "INSERT INTO collab_versions (project_id, name, kind, author_pub, author_name, seq, records, thumb, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(this.id, cleanText(name, 80) || "Version", kind, author ? author.pub : null, author ? author.name : "Server", this.seq, JSON.stringify(records || this.records), thumb || null, now);
    this.lastVersionAt = now;
    this.dirtySinceVersion = false;
    // keep the 60 newest automatic versions; named ones are kept
    this.db.prepare(
      "DELETE FROM collab_versions WHERE project_id = ? AND kind IN ('auto','join') AND id NOT IN (SELECT id FROM collab_versions WHERE project_id = ? AND kind IN ('auto','join') ORDER BY id DESC LIMIT 60)",
    ).run(this.id, this.id);
    const v = this.versionMeta(Number(r.lastInsertRowid));
    this.broadcast({ t: "version.added", v });
    return v;
  }
  versionMeta(id) {
    const row = this.db.prepare("SELECT id, name, kind, author_name, seq, created_at, thumb IS NOT NULL AS has_thumb FROM collab_versions WHERE project_id = ? AND id = ?").get(this.id, id);
    return row ? { id: row.id, name: row.name, kind: row.kind, author: row.author_name, seq: row.seq, created: row.created_at, thumb: !!row.has_thumb } : null;
  }
  versionList() {
    return this.db.prepare("SELECT id, name, kind, author_name, seq, created_at, thumb IS NOT NULL AS has_thumb FROM collab_versions WHERE project_id = ? ORDER BY id DESC LIMIT 200").all(this.id)
      .map((row) => ({ id: row.id, name: row.name, kind: row.kind, author: row.author_name, seq: row.seq, created: row.created_at, thumb: !!row.has_thumb }));
  }
  versionRecords(id) {
    if (id === "current") return this.records;
    if (!Number.isInteger(id)) return null;
    const row = this.db.prepare("SELECT records FROM collab_versions WHERE project_id = ? AND id = ?").get(this.id, id);
    return row ? JSON.parse(row.records) : null;
  }

  // ── comments ──
  commentRow(row) {
    return {
      id: row.id, parent: row.parent_id, author: row.author_name, authorPub: row.author_pub, color: row.author_color,
      rec: row.rec, frame: row.frame, uid: row.entity_uid, text: row.text, mentions: row.mentions ? JSON.parse(row.mentions) : [],
      resolved: !!row.resolved, created: row.created_at, updated: row.updated_at,
    };
  }
  comments() {
    return this.db.prepare("SELECT * FROM collab_comments WHERE project_id = ? ORDER BY id").all(this.id).map((r) => this.commentRow(r));
  }
  comment(id) {
    const row = this.db.prepare("SELECT * FROM collab_comments WHERE project_id = ? AND id = ?").get(this.id, id);
    return row ? this.commentRow(row) : null;
  }
  mentionsIn(text) {
    const names = this.members().map((m) => m.name).filter(Boolean);
    const out = [];
    const lower = text.toLowerCase();
    for (const n of names) {
      const variants = [n, n.split(" ")[0], n.replace(/\s+/g, "")];
      if (variants.some((v) => v && new RegExp("@" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w])", "i").test(lower)) && !out.includes(n)) out.push(n);
    }
    return out.slice(0, 20);
  }
  onComment(client, msg) {
    const now = Date.now();
    if (msg.t === "comment.add") {
      const c = msg.c;
      if (!isPlainObject(c)) return client.error("bad_comment", "Invalid comment");
      const text = cleanText(c.text, MAX_COMMENT).trim();
      if (!text) return client.error("bad_comment", "Comment is empty");
      let parent = null, rec = null, frame = null, uid = null;
      if (c.parent !== undefined && c.parent !== null) {
        const p = Number.isInteger(c.parent) ? this.comment(c.parent) : null;
        if (!p || p.parent) return client.error("bad_comment", "Reply target not found");
        parent = p.id; rec = p.rec; frame = p.frame; uid = p.uid;
      } else {
        rec = Number.isInteger(c.rec) && c.rec >= -1 && c.rec < 10000 ? c.rec : -1;
        frame = Number.isInteger(c.frame) && c.frame >= 1 && c.frame < 1e7 ? c.frame : 1;
        uid = typeof c.uid === "string" && /^[A-Za-z0-9_~.-]{1,64}$/.test(c.uid) ? c.uid : null;
      }
      const mentions = this.mentionsIn(text);
      const r = this.db.prepare(
        "INSERT INTO collab_comments (project_id, parent_id, author_pub, author_name, author_color, rec, frame, entity_uid, text, mentions, resolved, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
      ).run(this.id, parent, client.pub, client.name, client.color, rec, frame, uid, text, JSON.stringify(mentions), now, now);
      return this.broadcast({ t: "comment", c: this.comment(Number(r.lastInsertRowid)), by: client.sid });
    }
    const id = msg.id;
    const cur = Number.isInteger(id) ? this.comment(id) : null;
    if (!cur) return client.error("bad_comment", "Comment not found");
    if (msg.t === "comment.resolve") {
      if (cur.parent) return client.error("bad_comment", "Resolve the thread, not a reply");
      this.db.prepare("UPDATE collab_comments SET resolved = ?, updated_at = ? WHERE project_id = ? AND id = ?").run(msg.resolved ? 1 : 0, now, this.id, id);
      return this.broadcast({ t: "comment", c: this.comment(id), by: client.sid });
    }
    if (cur.authorPub !== client.pub && client.role !== "owner") return client.error("forbidden", "Only the author or the owner can change this comment");
    if (msg.t === "comment.edit") {
      const text = cleanText(msg.text, MAX_COMMENT).trim();
      if (!text) return client.error("bad_comment", "Comment is empty");
      this.db.prepare("UPDATE collab_comments SET text = ?, mentions = ?, updated_at = ? WHERE project_id = ? AND id = ?").run(text, JSON.stringify(this.mentionsIn(text)), now, this.id, id);
      return this.broadcast({ t: "comment", c: this.comment(id), by: client.sid });
    }
    if (msg.t === "comment.delete") {
      this.db.prepare("DELETE FROM collab_comments WHERE project_id = ? AND (id = ? OR parent_id = ?)").run(this.id, id, id);
      return this.broadcast({ t: "comment.del", id });
    }
  }

  memberList() {
    const online = new Set([...this.clients].map((c) => c.pub));
    const owner = this.hub.roomRow(this.id);
    return this.members().map((m) => ({
      pub: m.user_pub, name: m.name, color: m.color, online: online.has(m.user_pub),
      role: owner && owner.owner_pub === m.user_pub ? "owner" : m.role_override || ([...this.clients].find((c) => c.pub === m.user_pub) || {}).role || null,
      lastSeen: m.last_seen,
    }));
  }

  onMessage(client, msg) {
    switch (msg.t) {
      case "ops":
        return this.onOps(client, msg);
      case "presence": {
        if (!isPlainObject(msg.p) || jsonSize(msg.p) > 4096) return;
        const p = sanitizePresence(msg.p);
        this.lastPresence.set(client.sid, p);
        return this.broadcast({ t: "presence", sid: client.sid, p }, client);
      }
      case "sync":
        return client.send({ t: "state", seq: this.seq, state: this.records });
      case "comment.add":
      case "comment.resolve":
      case "comment.edit":
      case "comment.delete":
        return this.onComment(client, msg);
      case "version.save": {
        if (!model.canEdit(client.role)) return client.error("forbidden", "Reviewers can comment only");
        const thumb = validThumb(msg.thumb);
        const v = this.saveVersion({ name: cleanText(msg.name, 80).trim() || "Version", kind: "manual", author: client, thumb });
        return client.send({ t: "version.saved", v });
      }
      case "version.thumb": {
        const thumb = validThumb(msg.thumb);
        if (!thumb || !Number.isInteger(msg.id)) return;
        this.db.prepare("UPDATE collab_versions SET thumb = ? WHERE project_id = ? AND id = ? AND thumb IS NULL").run(thumb, this.id, msg.id);
        const v = this.versionMeta(msg.id);
        if (v) this.broadcast({ t: "version.updated", v });
        return;
      }
      case "version.list":
        return client.send({ t: "versions", list: this.versionList() });
      case "version.thumbs": {
        if (!Array.isArray(msg.ids) || msg.ids.length > 50) return;
        const out = {};
        for (const id of msg.ids) {
          if (!Number.isInteger(id)) continue;
          const row = this.db.prepare("SELECT thumb FROM collab_versions WHERE project_id = ? AND id = ?").get(this.id, id);
          if (row && row.thumb) out[id] = row.thumb;
        }
        return client.send({ t: "thumbs", thumbs: out });
      }
      case "version.get": {
        const records = this.versionRecords(msg.id);
        if (!records) return client.error("not_found", "Version not found");
        return client.send({ t: "version", id: msg.id, meta: msg.id === "current" ? null : this.versionMeta(msg.id), state: records });
      }
      case "version.diff": {
        const a = this.versionRecords(msg.a), b = this.versionRecords(msg.b);
        if (!a || !b) return client.error("not_found", "Version not found");
        return client.send({ t: "diff", a: msg.a, b: msg.b, diff: model.humanDiff(a, b) });
      }
      case "version.restore": {
        if (!model.canEdit(client.role)) return client.error("forbidden", "Reviewers can comment only");
        const target = this.versionRecords(msg.id);
        if (!target || msg.id === "current") return client.error("not_found", "Version not found");
        const ops = model.diff(this.records, target).filter((op) => model.allowed(client.role, op.k));
        const meta = this.versionMeta(msg.id);
        this.saveVersion({ name: "Before restoring “" + meta.name + "”", kind: "restore", author: client });
        if (!ops.length) return client.send({ t: "toast", msg: "Nothing to restore: the project already matches that version." });
        model.apply(this.records, ops);
        this.seq++;
        this.broadcast({ t: "ops", seq: this.seq, by: client.sid, cid: null, ops, restore: msg.id, label: "Restore “" + meta.name + "”" });
        this.scheduleSave();
        return;
      }
      case "role.set": {
        if (client.role !== "owner") return client.error("forbidden", "Only the owner can change roles");
        if (typeof msg.pub !== "string" || !["writer", "3d-editor", "reviewer"].includes(msg.role)) return client.error("bad_role", "Invalid role");
        const owner = this.hub.roomRow(this.id);
        if (owner && owner.owner_pub === msg.pub) return client.error("bad_role", "The owner's role cannot be changed");
        this.db.prepare("UPDATE collab_members SET role_override = ? WHERE project_id = ? AND user_pub = ?").run(msg.role, this.id, msg.pub);
        for (const c of this.clients) {
          if (c.pub === msg.pub && c.role !== "owner") {
            const auth = this.hub.auth;
            c.role = auth && c.account ? auth.sessionRole(c.account, this.id, msg.role) : msg.role;
            if (auth && c.account) auth.recordMember(c.account, this.id, c.role);
            this.broadcast({ t: "role", sid: c.sid, role: c.role });
          }
        }
        return client.send({ t: "members", members: this.memberList() });
      }
      case "members":
        if (client.role !== "owner") return client.error("forbidden", "Only the owner can manage people");
        return client.send({ t: "members", members: this.memberList() });
      case "invites": {
        if (client.role !== "owner") return client.error("forbidden", "Only the owner can create invite links");
        return client.send({ t: "invites", invites: this.hub.invites(this.id) });
      }
      case "ping":
        return client.send({ t: "pong", now: Date.now() });
      default:
        return client.error("bad_type", "Unknown message type");
    }
  }
}

function validThumb(t) {
  if (typeof t !== "string" || t.length > MAX_THUMB) return null;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t) ? t : null;
}
function num(v, lo, hi) {
  v = Number(v);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
}
function sanitizePresence(p) {
  const o = {};
  if (Array.isArray(p.cam) && p.cam.length === 7) o.cam = p.cam.map((x) => num(x, -1e6, 1e6) ?? 0);
  if (Array.isArray(p.sel)) o.sel = p.sel.filter((u) => typeof u === "string" && /^[A-Za-z0-9_~.-]{1,64}$/.test(u)).slice(0, 20);
  if (p.frame !== undefined) o.frame = num(p.frame, 0, 1e7);
  if (p.rec !== undefined) o.rec = num(p.rec, -1, 1e4);
  if (typeof p.stage === "string") o.stage = p.stage.slice(0, 20);
  if (p.away !== undefined) o.away = !!p.away;
  if (isPlainObject(p.edit) && typeof p.edit.k === "string" && /^(slide|sec):[A-Za-z0-9_~.-]{1,64}$/.test(p.edit.k)) {
    o.edit = { k: p.edit.k };
    if (p.edit.i !== undefined) o.edit.i = num(p.edit.i, 0, 1e7);
    if (p.edit.l !== undefined) o.edit.l = num(p.edit.l, 0, 1e7);
  }
  return o;
}

// ─────────────────────────────────────────────────────────────────────────────
// WebSocket connection (RFC 6455, server side)
// ─────────────────────────────────────────────────────────────────────────────
let sidCounter = 0;
class Client {
  constructor(hub, socket, ip) {
    this.hub = hub;
    this.socket = socket;
    this.ip = ip;
    this.sid = "c" + (++sidCounter).toString(36) + crypto.randomBytes(3).toString("hex");
    this.buf = Buffer.alloc(0);
    this.frag = null; // { opcode, parts, size }
    this.closed = false;
    this.closeSent = false;
    this.alive = true;
    this.joined = false;
    this.room = null;
    this.tokens = RATE.burst;
    this.lastRefill = Date.now();
    this.strikes = 0;
    this.decoder = new TextDecoder("utf-8", { fatal: true });
    socket.setNoDelay(true);
    socket.on("data", (d) => this.onData(d));
    socket.on("close", () => this.cleanup());
    socket.on("error", () => this.cleanup());
    socket.on("end", () => this.cleanup());
    this.helloTimer = setTimeout(() => { if (!this.joined) this.close(4000, "No hello"); }, 10000);
  }
  publicInfo() {
    return { sid: this.sid, pub: this.pub, name: this.name, color: this.color, role: this.role };
  }

  onData(chunk) {
    if (this.closed) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (this.buf.length > MAX_MESSAGE + 16) return this.fail(1009, "Message too big");
    while (!this.closed) {
      const f = this.parseFrame();
      if (!f) break;
      this.onFrame(f);
    }
  }
  parseFrame() {
    const b = this.buf;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const rsv = b[0] & 0x70;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (rsv) { this.fail(1002, "RSV bits set"); return null; }
    if (!masked) { this.fail(1002, "Client frames must be masked"); return null; }
    if (len === 126) {
      if (b.length < 4) return null;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) return null;
      const hi = b.readUInt32BE(2);
      const lo = b.readUInt32BE(6);
      if (hi !== 0 || lo > MAX_MESSAGE) { this.fail(1009, "Message too big"); return null; }
      len = lo;
      off = 10;
    }
    if (opcode >= 8 && (len > 125 || !fin)) { this.fail(1002, "Bad control frame"); return null; }
    if (len > MAX_MESSAGE) { this.fail(1009, "Message too big"); return null; }
    if (b.length < off + 4 + len) return null;
    const mask = b.subarray(off, off + 4);
    off += 4;
    const payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) payload[i] = b[off + i] ^ mask[i & 3];
    this.buf = b.subarray(off + len);
    if (!this.buf.length) this.buf = Buffer.alloc(0);
    return { fin, opcode, payload };
  }
  onFrame({ fin, opcode, payload }) {
    switch (opcode) {
      case 0x0: // continuation
        if (!this.frag) return this.fail(1002, "Unexpected continuation");
        this.frag.parts.push(payload);
        this.frag.size += payload.length;
        if (this.frag.size > MAX_MESSAGE) return this.fail(1009, "Message too big");
        if (fin) {
          const whole = Buffer.concat(this.frag.parts);
          const op = this.frag.opcode;
          this.frag = null;
          this.onMessageFrame(op, whole);
        }
        return;
      case 0x1:
      case 0x2:
        if (this.frag) return this.fail(1002, "Expected continuation");
        if (!fin) {
          this.frag = { opcode, parts: [payload], size: payload.length };
          return;
        }
        return this.onMessageFrame(opcode, payload);
      case 0x8: { // close
        let code = 1000;
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          if (code < 1000 || (code >= 1004 && code <= 1006) || (code >= 1015 && code < 3000) || code >= 5000) code = 1002;
        } else if (payload.length === 1) code = 1002;
        if (!this.closeSent) this.writeFrame(0x8, closePayload(code === 1002 ? 1002 : code, ""));
        this.closeSent = true;
        this.socket.end();
        this.cleanup();
        return;
      }
      case 0x9: // ping
        return this.writeFrame(0xa, payload);
      case 0xa: // pong
        this.alive = true;
        return;
      default:
        return this.fail(1002, "Unknown opcode");
    }
  }
  onMessageFrame(opcode, data) {
    if (opcode === 0x2) return this.fail(1003, "Binary messages are not supported");
    let text;
    try { text = this.decoder.decode(data); } catch { return this.fail(1007, "Invalid UTF-8"); }
    // rate limit (token bucket)
    const now = Date.now();
    this.tokens = Math.min(RATE.burst, this.tokens + ((now - this.lastRefill) / 1000) * RATE.perSec);
    this.lastRefill = now;
    if (this.tokens < 1) {
      if (++this.strikes > 200) return this.fail(1008, "Too many messages");
      return this.error("rate_limited", "Slow down: too many messages");
    }
    this.tokens -= 1;
    let msg;
    try { msg = JSON.parse(text); } catch { return this.error("bad_json", "Invalid JSON"); }
    if (!isPlainObject(msg) || typeof msg.t !== "string" || msg.t.length > 32) return this.error("bad_type", "Invalid message");
    if (msg.t !== "ops" && text.length > MAX_SMALL && msg.t !== "version.save" && msg.t !== "version.thumb") return this.error("too_big", "Message too big");
    try {
      if (!this.joined) return this.onHello(msg);
      this.room.onMessage(this, msg);
    } catch (e) {
      console.error("[collab] message error:", e);
      this.error("server_error", "Server error");
    }
  }
  onHello(msg) {
    if (msg.t !== "hello") return this.fail(4000, "Expected hello");
    const tok = this.hub.verify(msg.token);
    if (!tok) return this.fail(4003, "Invalid or expired room link");
    const u = msg.user;
    if (!isPlainObject(u) || typeof u.id !== "string" || u.id.length < 8 || u.id.length > 80) return this.fail(4000, "Invalid user");
    if (this.account) { // logged in: the account is the identity (same on every device)
      u.id = "acct:" + this.account.id + ":" + (this.account.is_local ? "local" : "user");
      u.name = this.account.name;
    }
    if (!this.hub.projectRow(tok.p)) return this.fail(4004, "Project not found");
    clearTimeout(this.helloTimer);
    this.hub.room(tok.p).join(this, { user: { id: u.id, name: cleanName(u.name), color: COLOR_RE.test(u.color) ? u.color : "#2E8C99" } }, tok);
  }

  send(obj) {
    this.sendRaw(JSON.stringify(obj));
  }
  sendRaw(str) {
    if (this.closed || this.closeSent) return;
    if (this.socket.writableLength > MAX_BUFFERED) return this.terminate(); // hopelessly slow reader
    this.writeFrame(0x1, Buffer.from(str, "utf8"));
  }
  error(code, msg) {
    this.send({ t: "error", code, msg });
  }
  writeFrame(opcode, payload) {
    if (this.socket.destroyed) return;
    const len = payload.length;
    let head;
    if (len < 126) {
      head = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      head = Buffer.alloc(4);
      head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | opcode; head[1] = 127; head.writeUInt32BE(Math.floor(len / 2 ** 32), 2); head.writeUInt32BE(len >>> 0, 6);
    }
    this.socket.write(Buffer.concat([head, payload]));
  }
  ping() {
    if (this.closed) return;
    if (!this.alive) return this.terminate();
    this.alive = false;
    this.writeFrame(0x9, Buffer.from("ias"));
  }
  close(code = 1000, reason = "") {
    if (this.closed || this.closeSent) return;
    this.closeSent = true;
    this.writeFrame(0x8, closePayload(code, reason));
    this.socket.end();
    setTimeout(() => this.terminate(), 2000).unref?.();
  }
  fail(code, reason) {
    this.close(code, reason);
    this.cleanup();
  }
  terminate() {
    try { this.socket.destroy(); } catch {}
    this.cleanup();
  }
  cleanup() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.helloTimer);
    // peer went away without a close handshake: do not keep a half-open socket
    if (!this.closeSent) { try { this.socket.destroy(); } catch {} }
    this.hub.connections.delete(this);
    if (this.room) this.room.leave(this);
  }
}
function closePayload(code, reason) {
  const r = Buffer.from(String(reason || "").slice(0, 100), "utf8");
  const p = Buffer.alloc(2 + r.length);
  p.writeUInt16BE(code, 0);
  r.copy(p, 2);
  return p;
}

function isLoopback(addr) {
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

/**
 * Accept collaboration WebSockets on an http.Server (path /api/collab/ws).
 * Returns { close() }; closing the http server also closes all sessions.
 */
export function attachCollab(httpServer, { dataDir, auth } = {}) {
  const hub = getHub(dataDir);
  if (auth) hub.auth = auth;
  const onUpgrade = (req, socket, head) => {
    let url;
    try { url = new URL(req.url, "http://x"); } catch { return; }
    if (url.pathname !== WS_PATH) {
      if (httpServer.listenerCount("upgrade") === 1) socket.destroy();
      return;
    }
    const reject = (status, text) => {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${text.length}\r\n\r\n${text}`);
    };
    const key = req.headers["sec-websocket-key"];
    if (req.method !== "GET" || String(req.headers.upgrade || "").toLowerCase() !== "websocket" ||
        !/\bupgrade\b/i.test(String(req.headers.connection || "")) || typeof key !== "string" ||
        Buffer.from(key, "base64").length !== 16) {
      return reject(400, "Bad Request");
    }
    if (req.headers["sec-websocket-version"] !== "13") {
      return socket.end("HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    }
    // Cross-site WebSocket hijacking guard: a browser Origin must match the host.
    const origin = req.headers.origin;
    if (origin) {
      let oh = "";
      try { oh = new URL(origin).host; } catch {}
      if (oh !== req.headers.host && origin !== "null" && !/^file:/.test(origin)) return reject(403, "Forbidden");
    }
    if (hub.connections.size >= 500) return reject(503, "Busy");
    // Accounts: only logged-in people can join a live session.
    const account = hub.auth ? hub.auth.userFromRequest(req) : null;
    if (hub.auth && hub.auth.required(req) && !account) return reject(401, "Unauthorized");
    const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const c = new Client(hub, socket, req.socket.remoteAddress);
    c.account = account;
    hub.connections.add(c);
    if (head && head.length) c.onData(head);
  };
  httpServer.on("upgrade", onUpgrade);
  const pinger = setInterval(() => { for (const c of hub.connections) c.ping(); }, PING_MS);
  pinger.unref?.();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(pinger);
    httpServer.off("upgrade", onUpgrade);
    for (const c of hub.connections) c.close(1001, "Server shutting down");
    for (const c of hub.connections) setTimeout(() => c.terminate(), 300).unref?.();
    hub.close();
    hubs.delete(hub.dir);
  }
  // Upgraded sockets would keep server.close() waiting: close them first.
  const origClose = httpServer.close;
  httpServer.close = function (...args) {
    close();
    for (const c of [...hub.connections]) c.terminate();
    return origClose.apply(this, args);
  };
  return { close, hub };
}

// Read a small JSON body whether or not express.json() already parsed it.
function readJson(req, limit = 64 * 1024) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on("data", (d) => {
      size += d.length;
      if (size > limit) { reject(Object.assign(new Error("Body too large"), { status: 413 })); req.destroy(); return; }
      parts.push(d);
    });
    req.on("end", () => {
      try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {}); } catch { reject(Object.assign(new Error("Invalid JSON"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}

/**
 * HTTP routes: works with Express (app.get/app.post) or a plain router that
 * exposes the same two methods.
 */
export function registerCollabRoutes(app, { dataDir, auth } = {}) {
  const hub = () => {
    const h = getHub(dataDir);
    if (auth) h.auth = auth;
    return h;
  };
  const json = (res, status, body) => {
    if (typeof res.status === "function") return res.status(status).json(body);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  app.get("/api/collab/status", (req, res) => {
    // LAN addresses, so invite links made on "localhost" work for others on the network
    const hosts = [];
    try {
      for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) if (a.family === "IPv4" && !a.internal) hosts.push(a.address);
      }
    } catch {}
    json(res, 200, { ok: true, proto: 1, ws: WS_PATH, hosts: hosts.slice(0, 4) });
  });
  app.get("/api/collab/model.js", (req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.end(MODEL_JS);
  });
  app.post("/api/collab/share", async (req, res) => {
    let body;
    try { body = await readJson(req); } catch (e) { return json(res, e.status || 400, { error: e.message }); }
    try {
      const account = auth && auth.mode !== "off" ? req.user || auth.userFromRequest(req) : null;
      const r = hub().share({
        projectId: Number(body.projectId),
        ownerToken: typeof body.ownerToken === "string" ? body.ownerToken : null,
        // same identity as the WebSocket hello uses for a logged-in account
        userId: account ? "acct:" + account.id + ":" + (account.is_local ? "local" : "user") : body.userId,
        loopback: isLoopback(req.socket && req.socket.remoteAddress),
        resetLinks: !!body.resetLinks,
        accountOwner: auth && auth.mode !== "off" ? auth.canManageProject(account, Number(body.projectId)) : undefined,
      });
      json(res, r.status, r.body);
    } catch (e) {
      console.error("[collab] share:", e);
      json(res, 500, { error: "Could not create the session" });
    }
  });
}

// For tests: route handler for a bare node:http server (no Express).
export function collabHttpHandler({ dataDir } = {}) {
  const routes = { GET: {}, POST: {} };
  registerCollabRoutes({
    get: (p, h) => { routes.GET[p] = h; },
    post: (p, h) => { routes.POST[p] = h; },
  }, { dataDir });
  return (req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    const h = routes[req.method] && routes[req.method][p];
    if (!h) return false;
    h(req, res);
    return true;
  };
}
