// server-auth.js — accounts, login and roles for Interactive Article Studio.
//
//   import { createAuth } from "./server-auth.js";
//   const auth = createAuth({ dataDir, mode });   // before any /api route
//   app.use(auth.middleware);                     // sets req.user, CSRF + login + role gate
//   auth.registerRoutes(app);                     // /api/auth/*, /api/admin/*
//
// No dependencies: passwords use node:crypto scrypt with a per-user salt,
// sessions are random tokens (only their SHA-256 is stored) in an httpOnly
// SameSite=Lax cookie. Storage: the same database.db (node:sqlite).
//
// Modes
//   "accounts" (default for `node server.js`): everyone logs in. When there is
//              no account yet, the first visit creates the admin.
//   "local"    (desktop app): requests from this computer (127.0.0.1) are the
//              built-in "This computer" admin, no password. Other devices (only
//              when LAN access is on) must log in with an account the admin made.
//   "off"      (IAS_AUTH=off): no accounts at all, the old open behaviour.
//
// Roles (the account's role is the MOST a person can do anywhere; a project's
// invite link can lower it for that project, never raise it):
//   admin      everything, all projects, manages people
//   editor     creates projects; full control of own projects; works on shared
//              projects with the role of the invite link; publishes; voice-over
//   3d-editor  Scene + Camera of projects shared with them; cannot change words,
//              create projects or publish
//   reviewer   looks at shared projects and comments; cannot change anything
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import { DatabaseSync } from "node:sqlite";

export const ROLES = ["admin", "editor", "3d-editor", "reviewer"];
export const ROLE_LABEL = { admin: "Admin", editor: "Editor", "3d-editor": "3D editor", reviewer: "Reviewer" };

const COOKIE = "ias_sid";
const SESSION_DAYS = 14;
const MIN_PASSWORD = 8;
const LOCKOUT = { max: 5, ipMax: 30, windowMs: 15 * 60 * 1000 };
const SCRYPT = { N: 16384, r: 8, p: 1, len: 64 };
const LOCAL_EMAIL = "local@this-computer";

// ── what each account role may do (used by routes and sent to the browser) ──
const CAN = {
  admin: { manageUsers: 1, createProject: 1, publish: 1, upload: 1, voice: 1, editStory: 1, editScene: 1, comment: 1, allProjects: 1 },
  editor: { createProject: 1, publish: 1, upload: 1, voice: 1, editStory: 1, editScene: 1, comment: 1 },
  "3d-editor": { upload: 1, editScene: 1, comment: 1 },
  reviewer: { comment: 1 },
};
export function can(user, action) {
  if (!user) return false;
  return !!(CAN[user.role] || {})[action];
}

// Collaboration role (server-collab.js: owner > writer | 3d-editor > reviewer)
// allowed for an account, given the role a link or membership would give.
export function capCollabRole(accountRole, r) {
  if (r === "owner") r = "writer"; // only managers are owners (see projectRole)
  if (accountRole === "admin" || accountRole === "editor") return r;
  if (accountRole === "3d-editor") return r === "3d-editor" ? "3d-editor" : r === "writer" ? "reviewer" : "reviewer";
  return "reviewer";
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, SCRYPT.len, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${h.toString("base64")}`;
}
function verifyPassword(pw, stored) {
  const fallback = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");
  const parts = String(stored || fallback).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, "base64");
  let got;
  try {
    got = crypto.scryptSync(String(pw), Buffer.from(salt, "base64"), want.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  } catch {
    return false;
  }
  return got.length === want.length && crypto.timingSafeEqual(got, want) && !!stored;
}
function sha256(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex");
}
// Temporary passwords: easy to read aloud / type (no 0/O, 1/l/I).
function tempPassword() {
  const A = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = crypto.randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += A[b[i] % A.length];
  return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8);
}
function cleanEmail(e) {
  return String(e == null ? "" : e).trim().toLowerCase().slice(0, 200);
}
function validEmail(e) {
  return /^[^\s@]+@[^\s@]+$/.test(e) && e !== LOCAL_EMAIL;
}
function cleanName(s) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001F\u007F<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
}
function isLoopback(addr) {
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}
function parseCookies(header) {
  const out = {};
  String(header || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

export function createAuth({ dataDir, mode } = {}) {
  mode = ["accounts", "local", "off"].includes(mode) ? mode : "accounts";
  const dir = path.resolve(dataDir || process.cwd());
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "database.db"));
  try { db.exec("PRAGMA busy_timeout = 4000"); } catch {}
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT DEFAULT 'Untitled Project',
      data TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT,
      role TEXT NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      must_change INTEGER NOT NULL DEFAULT 0,
      is_local INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen INTEGER
    );
    CREATE TABLE IF NOT EXISTS project_members (
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (project_id, user_id)
    );
  `);
  // Migration: projects get an owner (existing ones go to the first admin).
  const cols = db.prepare("PRAGMA table_info(projects)").all().map((c) => c.name);
  if (!cols.includes("owner_user_id")) db.exec("ALTER TABLE projects ADD COLUMN owner_user_id INTEGER");

  const q = {
    countReal: db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_local = 0"),
    countAdmins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0"),
    byEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    byId: db.prepare("SELECT * FROM users WHERE id = ?"),
    local: db.prepare("SELECT * FROM users WHERE is_local = 1 LIMIT 1"),
    insert: db.prepare("INSERT INTO users (email, name, password_hash, role, must_change, is_local, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    session: db.prepare("SELECT s.token_hash, s.expires_at, s.last_seen, u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?"),
    addSession: db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?)"),
    touch: db.prepare("UPDATE auth_sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?"),
    delSession: db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?"),
    delUserSessions: db.prepare("DELETE FROM auth_sessions WHERE user_id = ?"),
    delOtherSessions: db.prepare("DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?"),
    purge: db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?"),
    claimOrphans: db.prepare("UPDATE projects SET owner_user_id = ? WHERE owner_user_id IS NULL"),
    project: db.prepare("SELECT id, owner_user_id FROM projects WHERE id = ?"),
    member: db.prepare("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?"),
    upsertMember: db.prepare(
      "INSERT INTO project_members (project_id, user_id, role, added_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role",
    ),
  };
  q.purge.run(Date.now());

  function localAdmin() {
    let u = q.local.get();
    if (!u) {
      q.insert.run(LOCAL_EMAIL, "This computer", null, "admin", 0, 1, Date.now());
      u = q.local.get();
    }
    return u;
  }
  if (mode === "local") {
    const u = localAdmin();
    q.claimOrphans.run(u.id);
  }

  function publicUser(u) {
    if (!u) return null;
    return {
      id: Number(u.id), email: u.is_local ? "" : u.email, name: u.name, role: u.role, roleLabel: ROLE_LABEL[u.role] || u.role,
      local: !!u.is_local, mustChangePassword: !!u.must_change, disabled: !!u.disabled,
      createdAt: u.created_at, lastLogin: u.last_login || null,
    };
  }

  // ── who is asking ──
  function userFromRequest(req) {
    if (mode === "off") return null;
    const addr = req.socket && req.socket.remoteAddress;
    if (mode === "local" && isLoopback(addr)) {
      const u = localAdmin();
      return u.disabled ? null : u;
    }
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (!tok || tok.length > 200) return null;
    const th = sha256(tok);
    const row = q.session.get(th);
    if (!row) return null;
    const now = Date.now();
    if (row.expires_at < now || row.disabled || row.is_local) {
      q.delSession.run(th);
      return null;
    }
    if (!row.last_seen || now - row.last_seen > 5 * 60 * 1000) q.touch.run(now, now + SESSION_DAYS * 86400000, th);
    row._tokenHash = th;
    return row;
  }

  function setCookie(req, res, value, maxAgeSec) {
    const secure = req.secure ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
  }
  function startSession(req, res, user) {
    const tok = crypto.randomBytes(32).toString("base64url");
    const now = Date.now();
    q.addSession.run(sha256(tok), user.id, now, now + SESSION_DAYS * 86400000, now);
    db.prepare("UPDATE users SET last_login = ? WHERE id = ?").run(now, user.id);
    setCookie(req, res, tok, SESSION_DAYS * 86400);
  }

  // ── failed-login limiter (memory; per IP+email and per IP) ──
  const fails = new Map();
  function failKey(req, email) {
    return [String((req.socket && req.socket.remoteAddress) || "?"), String((req.socket && req.socket.remoteAddress) || "?") + "|" + email];
  }
  function blocked(req, email) {
    const now = Date.now();
    const [ipK, k] = failKey(req, email);
    const a = (fails.get(k) || []).filter((t) => now - t < LOCKOUT.windowMs);
    const b = (fails.get(ipK) || []).filter((t) => now - t < LOCKOUT.windowMs);
    return a.length >= LOCKOUT.max || b.length >= LOCKOUT.ipMax;
  }
  function noteFail(req, email) {
    const now = Date.now();
    for (const k of failKey(req, email)) {
      const a = (fails.get(k) || []).filter((t) => now - t < LOCKOUT.windowMs);
      a.push(now);
      fails.set(k, a);
    }
    if (fails.size > 5000) fails.clear();
  }
  function clearFails(req, email) {
    fails.delete(failKey(req, email)[1]);
  }

  // ── project permissions ──
  // "owner" | "writer" | "3d-editor" | "reviewer" | null  (null = not visible)
  function projectRole(user, projectId) {
    if (mode === "off") return "owner";
    if (!user) return null;
    if (user.role === "admin") return "owner";
    const p = q.project.get(Number(projectId));
    if (!p) return null;
    if (p.owner_user_id === user.id && user.role === "editor") return "owner";
    const m = q.member.get(Number(projectId), user.id);
    if (m) return capCollabRole(user.role, m.role);
    if (p.owner_user_id === user.id) return capCollabRole(user.role, "writer");
    return null;
  }
  function canManageProject(user, projectId) {
    return projectRole(user, projectId) === "owner";
  }
  // SQL filter for project lists
  function visibleProjectsSql(user) {
    if (mode === "off" || (user && user.role === "admin")) return { where: "", params: [] };
    if (!user) return { where: "WHERE 0", params: [] };
    return {
      where: "WHERE (owner_user_id = ? OR id IN (SELECT project_id FROM project_members WHERE user_id = ?))",
      params: [user.id, user.id],
    };
  }
  function recordMember(user, projectId, collabRole) {
    if (!user || mode === "off" || collabRole === "owner") return;
    try { q.upsertMember.run(Number(projectId), user.id, collabRole, Date.now()); } catch (e) { console.error("[auth] member:", e.message); }
  }
  function setProjectOwner(projectId, user) {
    if (!user) return;
    db.prepare("UPDATE projects SET owner_user_id = ? WHERE id = ?").run(user.id, Number(projectId));
  }
  // Role inside a live session: managers are owners, others get the link
  // role capped by their account role.
  function sessionRole(user, projectId, linkRole) {
    if (mode === "off" || !user) return linkRole;
    if (canManageProject(user, projectId)) return "owner";
    return capCollabRole(user.role, linkRole);
  }

  // ── middleware: CSRF, login gate, role table ──
  const PUBLIC = [
    ["GET", /^\/api\/auth\/state$/],
    ["POST", /^\/api\/auth\/(login|setup|logout)$/],
    ["GET", /^\/api\/collab\/(status|model\.js)$/],
    ["POST", /^\/api\/analytics\/[^/]+$/], // reader beacons from published articles
  ];
  const RULES = [
    ["POST", /^\/api\/upload$/, "upload", "Reviewers can look and comment, but cannot add files."],
    ["POST", /^\/api\/generate-audio$/, "voice", "Only editors and admins can make voice-overs (Story stage)."],
    ["POST", /^\/api\/publish$/, "publish", "Only editors and admins can publish. Ask an editor to publish this article."],
    ["DELETE", /^\/api\/publish\//, "publish", "Only editors and admins can take a published article down."],
    ["POST", /^\/api\/project\/save$/, "createProject", "Only editors and admins can create new projects. Ask an editor to share one with you."],
    ["*", /^\/api\/admin\//, "manageUsers", "Only admins can manage people and roles."],
  ];
  function middleware(req, res, next) {
    const p = req.path;
    if (!p.startsWith("/api/")) return next();
    const m = req.method;
    const unsafe = !(m === "GET" || m === "HEAD" || m === "OPTIONS");
    const isPublic = PUBLIC.some(([pm, re]) => pm === m && re.test(p));
    if (unsafe && mode !== "off" && !/^\/api\/analytics\//.test(p)) {
      // CSRF: state-changing calls must come from this site's own pages.
      const site = req.headers["sec-fetch-site"];
      let bad = site && site !== "same-origin" && site !== "none";
      const origin = req.headers.origin;
      if (!bad && origin && origin !== "null") {
        let oh = "";
        try { oh = new URL(origin).host; } catch {}
        bad = oh !== req.headers.host;
      }
      if (bad) return res.status(403).json({ error: "Blocked: this request did not come from the studio page.", code: "csrf" });
    }
    if (mode === "off") return next();
    req.user = userFromRequest(req);
    if (isPublic) return next();
    if (!req.user) return res.status(401).json({ error: "Please log in first.", code: "login" });
    for (const [rm, re, action, msg] of RULES) {
      if ((rm === "*" || rm === m) && re.test(p) && !can(req.user, action)) {
        return res.status(403).json({ error: msg, code: "role", role: req.user.role });
      }
    }
    next();
  }

  // ── routes ──
  function registerRoutes(app) {
    const small = express.json({ limit: "32kb" });
    const bad = (res, status, error) => res.status(status).json({ error });

    app.get("/api/auth/state", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const u = mode === "off" ? null : req.user || userFromRequest(req);
      res.json({
        mode,
        setupNeeded: mode === "accounts" && q.countReal.get().n === 0,
        user: publicUser(u),
        can: u ? CAN[u.role] || {} : mode === "off" ? CAN.admin : {},
        roles: ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r], can: CAN[r] })),
      });
    });

    app.post("/api/auth/setup", small, (req, res) => {
      if (mode !== "accounts") return bad(res, 400, "Accounts are not used here.");
      if (q.countReal.get().n > 0) return bad(res, 409, "The admin account already exists. Please log in.");
      const b = req.body || {};
      const email = cleanEmail(b.email), name = cleanName(b.name), pw = String(b.password || "");
      if (!validEmail(email)) return bad(res, 400, "Please type a valid email address.");
      if (!name) return bad(res, 400, "Please type your name.");
      if (pw.length < MIN_PASSWORD) return bad(res, 400, `The password needs at least ${MIN_PASSWORD} characters.`);
      q.insert.run(email, name, hashPassword(pw), "admin", 0, 0, Date.now());
      const u = q.byEmail.get(email);
      q.claimOrphans.run(u.id); // existing projects belong to the first admin
      startSession(req, res, u);
      res.json({ ok: true, user: publicUser(u) });
    });

    app.post("/api/auth/login", small, (req, res) => {
      if (mode === "off") return bad(res, 400, "Accounts are not used here.");
      const b = req.body || {};
      const email = cleanEmail(b.email), pw = String(b.password || "").slice(0, 500);
      if (blocked(req, email)) {
        return res.status(429).json({ error: "Too many wrong tries. Please wait 15 minutes, or ask your admin to reset your password.", code: "rate" });
      }
      const u = email ? q.byEmail.get(email) : null;
      const ok = verifyPassword(pw, u && !u.is_local ? u.password_hash : null); // always runs scrypt (same timing)
      if (!u || !ok || u.disabled || u.is_local) {
        noteFail(req, email);
        return bad(res, 401, "That email and password do not match an account.");
      }
      clearFails(req, email);
      startSession(req, res, u);
      res.json({ ok: true, user: publicUser(u) });
    });

    app.post("/api/auth/logout", (req, res) => {
      const tok = parseCookies(req.headers.cookie)[COOKIE];
      if (tok) q.delSession.run(sha256(tok));
      setCookie(req, res, "", 0);
      res.json({ ok: true });
    });

    app.post("/api/auth/password", small, (req, res) => {
      const u = req.user;
      if (u.is_local) return bad(res, 400, "The built-in “This computer” account has no password.");
      const b = req.body || {};
      const next = String(b.newPassword || "");
      if (!verifyPassword(String(b.currentPassword || ""), u.password_hash)) return bad(res, 400, "Your current password is not right.");
      if (next.length < MIN_PASSWORD) return bad(res, 400, `The new password needs at least ${MIN_PASSWORD} characters.`);
      db.prepare("UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?").run(hashPassword(next), u.id);
      if (u._tokenHash) q.delOtherSessions.run(u.id, u._tokenHash); // log out other devices
      res.json({ ok: true });
    });

    // ── admin ──
    app.get("/api/admin/users", (req, res) => {
      const rows = db.prepare("SELECT * FROM users ORDER BY is_local DESC, disabled ASC, name COLLATE NOCASE").all();
      const counts = {};
      for (const r of db.prepare("SELECT owner_user_id AS id, COUNT(*) AS n FROM projects GROUP BY owner_user_id").all()) counts[r.id] = r.n;
      res.json({ users: rows.map((r) => ({ ...publicUser(r), projects: counts[r.id] || 0 })), roles: ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r] })) });
    });

    app.post("/api/admin/users", small, (req, res) => {
      const b = req.body || {};
      const email = cleanEmail(b.email), name = cleanName(b.name), role = String(b.role || "");
      if (!validEmail(email)) return bad(res, 400, "Please type a valid email address.");
      if (!name) return bad(res, 400, "Please type the person's name.");
      if (!ROLES.includes(role)) return bad(res, 400, "Please choose a role.");
      if (q.byEmail.get(email)) return bad(res, 409, "There is already an account with this email.");
      let pw = String(b.password || "");
      let temp = false;
      if (!pw) { pw = tempPassword(); temp = true; }
      if (pw.length < MIN_PASSWORD) return bad(res, 400, `The password needs at least ${MIN_PASSWORD} characters.`);
      q.insert.run(email, name, hashPassword(pw), role, 1, 0, Date.now());
      res.json({ ok: true, user: publicUser(q.byEmail.get(email)), tempPassword: temp ? pw : undefined });
    });

    function lastAdminGuard(target, change) {
      if (target.role !== "admin" || target.disabled) return null;
      const losing = (change.role && change.role !== "admin") || change.disabled;
      if (losing && q.countAdmins.get().n <= 1) return "There must always be at least one active admin.";
      return null;
    }

    app.patch("/api/admin/users/:id", small, (req, res) => {
      const t = q.byId.get(Number(req.params.id));
      if (!t) return bad(res, 404, "Account not found.");
      const b = req.body || {};
      const change = {};
      if (b.role !== undefined) {
        if (!ROLES.includes(b.role)) return bad(res, 400, "Unknown role.");
        if (t.is_local && b.role !== "admin") return bad(res, 400, "The “This computer” account is always an admin.");
        change.role = b.role;
      }
      if (b.disabled !== undefined) {
        change.disabled = !!b.disabled;
        if (change.disabled && t.id === req.user.id) return bad(res, 400, "You cannot switch off your own account.");
        if (change.disabled && t.is_local) return bad(res, 400, "The “This computer” account cannot be switched off.");
      }
      if (b.name !== undefined) {
        change.name = cleanName(b.name);
        if (!change.name) return bad(res, 400, "Please type a name.");
      }
      const g = lastAdminGuard(t, change);
      if (g) return bad(res, 400, g);
      if (change.role) db.prepare("UPDATE users SET role = ? WHERE id = ?").run(change.role, t.id);
      if (change.name) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(change.name, t.id);
      if (change.disabled !== undefined) {
        db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(change.disabled ? 1 : 0, t.id);
        if (change.disabled) q.delUserSessions.run(t.id);
      }
      res.json({ ok: true, user: publicUser(q.byId.get(t.id)) });
    });

    app.post("/api/admin/users/:id/reset-password", small, (req, res) => {
      const t = q.byId.get(Number(req.params.id));
      if (!t) return bad(res, 404, "Account not found.");
      if (t.is_local) return bad(res, 400, "The “This computer” account has no password.");
      let pw = String((req.body && req.body.password) || "");
      if (!pw) pw = tempPassword();
      if (pw.length < MIN_PASSWORD) return bad(res, 400, `The password needs at least ${MIN_PASSWORD} characters.`);
      db.prepare("UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?").run(hashPassword(pw), t.id);
      q.delUserSessions.run(t.id);
      for (const k of [...fails.keys()]) if (k.endsWith("|" + t.email.toLowerCase())) fails.delete(k);
      res.json({ ok: true, tempPassword: pw });
    });
  }

  function close() {
    try { db.close(); } catch {}
  }

  return {
    mode, middleware, registerRoutes, userFromRequest, projectRole, canManageProject, visibleProjectsSql,
    recordMember, setProjectOwner, sessionRole, can, close, publicUser,
    required: (req) => mode === "accounts" || (mode === "local" && !isLoopback(req.socket && req.socket.remoteAddress)),
  };
}
