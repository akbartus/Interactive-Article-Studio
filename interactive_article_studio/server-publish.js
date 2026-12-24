// server-publish.js: hosted article links + privacy-friendly analytics.
//
//   import { registerPublishRoutes } from "./server-publish.js";
//   registerPublishRoutes(app, { publicDir, dataDir, uploadDir });
//
// Routes
//   POST   /api/publish                 {slug, title?, html, files[], blobs[]?, analytics?, sections?}
//                                         files: paths relative to publicDir to copy (runtime
//                                         scripts, uploads/…, audio/…); blobs: generated files
//                                         [{path, base64}] (offline libraries, fallback video).
//                                         -> {url, path, lanUrls[], files, bytes}
//   GET    /api/publish                 list published articles
//   DELETE /api/publish/:slug           unpublish (removes the folder, keeps nothing served)
//   GET    /p/:slug/…                   the published article (static; index.html gets the
//                                         oEmbed discovery link and absolute og:image/og:url)
//   GET    /oembed?url=…&format=json    oEmbed 1.0 "rich" response for our own /p/<slug>/ links
//   POST   /api/analytics/:slug         one event (sendBeacon, text/plain JSON, <= 4 KB)
//   GET    /api/analytics/:slug         aggregated numbers for the Publish dialog
//
// Storage: <dataDir || publicDir>/published/<slug>/ (index.html + copied files + .meta.json)
//          <dataDir || publicDir>/published-analytics/<slug>.jsonl
// Analytics rows hold no IP, no user agent, no cookies: {t, e, v, d, s, ms, done}.
// "v" is a random id made per page view in the reader's memory (never stored on the
// reader's device) so the last summary of a view replaces earlier ones.

import express from "express";
import path from "path";
import os from "os";
import fs from "fs/promises";
import { createReadStream } from "fs";

export const LIMITS = {
  htmlBytes: 25 * 1024 * 1024, // index.html
  blobBytes: 90 * 1024 * 1024, // all generated files together (decoded)
  copyBytes: 2 * 1024 * 1024 * 1024, // files copied from the studio folder
  files: 800,
  analyticsBody: 4096,
  analyticsFileBytes: 20 * 1024 * 1024, // per slug; further events are dropped
  analyticsPerMinute: 120, // per client address per slug (address kept in memory only)
};

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const RESERVED = new Set(["api", "p", "uploads", "audio", "published", "con", "nul", "prn", "aux"]);

export function validSlug(slug) {
  return typeof slug === "string" && SLUG_RE.test(slug) && !slug.includes("--") && !RESERVED.has(slug);
}

// A relative path inside a folder: no absolute paths, no "..", no backslashes,
// no hidden segments, only plain URL-safe characters.
export function safeRelPath(p) {
  if (typeof p !== "string" || !p || p.length > 300) return null;
  let s = p.replace(/^\.\//, "");
  try {
    s = decodeURIComponent(s);
  } catch (e) {
    return null;
  }
  if (s.startsWith("/") || s.includes("\\") || s.includes("\0")) return null;
  const parts = s.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === ".." || part.startsWith(".")) return null;
    if (!/^[A-Za-z0-9._@+-]+$/.test(part)) return null;
  }
  return parts.join("/");
}

function inside(base, target) {
  const rel = path.relative(base, target);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function lanAddresses() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const a of ifs[name] || []) {
      if (a && a.family === "IPv4" && !a.internal) out.push(a.address);
    }
  }
  return out;
}

function escAttr(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Slug of one of OUR published links (same host as the request, or this
// computer's localhost / LAN address on the same port), else null.
export function ownSlugFromUrl(raw, { host, port } = {}) {
  let u;
  try {
    u = new URL(String(raw || ""));
  } catch (e) {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const m = /^\/p\/([a-z0-9-]+)\/?(?:index\.html)?$/.exec(u.pathname);
  if (!m || !validSlug(m[1])) return null;
  const local = ["localhost", "127.0.0.1", "[::1]"].concat(lanAddresses());
  const uPort = u.port || (u.protocol === "https:" ? "443" : "80");
  const sameHost = host && u.host.toLowerCase() === String(host).toLowerCase();
  const thisMachine = local.includes(u.hostname) && port && uPort === String(port);
  return sameHost || thisMachine ? m[1] : null;
}

// oEmbed 1.0 rich response (https://oembed.com/), sized to maxwidth/maxheight.
export function oembedResponse({ pageUrl, title, providerUrl, thumbnailUrl, maxwidth, maxheight }) {
  const mw = parseInt(maxwidth, 10), mh = parseInt(maxheight, 10);
  const width = Math.max(200, Math.min(mw > 0 ? mw : 1200, 1200));
  const height = Math.max(200, Math.min(mh > 0 ? mh : 800, 4000));
  const t = String(title || "Interactive article").slice(0, 200);
  const out = {
    version: "1.0",
    type: "rich",
    title: t,
    provider_name: "Interactive Article Studio",
    provider_url: providerUrl,
    width,
    height,
    html:
      `<iframe src="${escAttr(pageUrl)}" title="${escAttr(t)}" width="${width}" height="${height}" loading="lazy" ` +
      `allow="fullscreen; xr-spatial-tracking" allowfullscreen style="width:100%;max-width:100%;border:0;"></iframe>`,
    cache_age: 3600,
  };
  if (thumbnailUrl) Object.assign(out, { thumbnail_url: thumbnailUrl, thumbnail_width: 1200, thumbnail_height: 630 });
  return out;
}

// Published index.html as served: oEmbed discovery + absolute og:image / og:url.
export function injectServeTags(html, { pageUrl, oembedUrl, title }) {
  let out = String(html);
  const abs = (v) => {
    try {
      return new URL(v.replace(/&amp;/g, "&"), pageUrl).href;
    } catch (e) {
      return v;
    }
  };
  out = out.replace(/(<meta\s+(?:property|name)="(?:og:image|twitter:image)"\s+content=")([^"]*)(")/gi, (m0, a, v, b) => a + escAttr(abs(v)) + b);
  const tags = [];
  if (!/<link\s[^>]*application\/json\+oembed/i.test(out)) {
    tags.push(`<link rel="alternate" type="application/json+oembed" href="${escAttr(oembedUrl)}" title="${escAttr(title || "Interactive article")}" />`);
  }
  if (/property="og:title"/i.test(out) && !/property="og:url"/i.test(out)) tags.push(`<meta property="og:url" content="${escAttr(pageUrl)}" />`);
  if (!tags.length) return out;
  const i = out.search(/<\/head>/i);
  return i < 0 ? out : out.slice(0, i) + tags.join("\n") + "\n" + out.slice(i);
}

function median(nums) {
  if (!nums.length) return 0;
  const a = nums.slice().sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Aggregate JSONL rows into what the dialog shows.
export function aggregate(rows, sectionLabels) {
  let views = 0;
  const lastByView = new Map();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    if (r.e === "view") views++;
    else if (r.e === "sum" && typeof r.v === "string") lastByView.set(r.v, r);
  }
  const sums = Array.from(lastByView.values());
  const labels = Array.isArray(sectionLabels) ? sectionLabels : [];
  let n = labels.length;
  for (const s of sums) if (Array.isArray(s.s)) n = Math.max(n, Math.min(s.s.length, 200));
  const reached = new Array(n).fill(0);
  const timeIn = new Array(n).fill(0);
  for (const s of sums) {
    const arr = Array.isArray(s.s) ? s.s : [];
    for (let i = 0; i < n; i++) {
      const ms = Number(arr[i]) || 0;
      if (ms > 0) reached[i]++;
      timeIn[i] += ms;
    }
  }
  const readSecs = sums.map((s) => Math.max(0, Number(s.ms) || 0) / 1000);
  const completed = sums.filter((s) => s.done === 1 || s.done === true).length;
  const base = Math.max(sums.length, 1);
  return {
    views,
    measured: sums.length,
    medianReadSec: Math.round(median(readSecs)),
    completionRate: sums.length ? completed / sums.length : 0,
    medianDepth: Math.round(median(sums.map((s) => Math.min(100, Math.max(0, Number(s.d) || 0))))),
    sections: reached.map((c, i) => ({
      index: i,
      label: labels[i] || "Section " + (i + 1),
      reachedRate: sums.length ? c / base : 0,
      avgSec: c ? Math.round(timeIn[i] / c / 100) / 10 : 0,
    })),
  };
}

// Keep only the fields we accept, with bounded sizes.
export function cleanEvent(body) {
  let o = body;
  if (typeof o === "string") {
    if (o.length > LIMITS.analyticsBody) return null;
    try {
      o = JSON.parse(o);
    } catch (e) {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const hour = new Date();
  hour.setMinutes(0, 0, 0); // coarse time only
  if (o.e === "view") return { t: hour.toISOString(), e: "view" };
  if (o.e !== "sum") return null;
  if (typeof o.v !== "string" || !/^[a-z0-9]{6,24}$/.test(o.v)) return null;
  const s = Array.isArray(o.s) ? o.s.slice(0, 200).map((x) => Math.max(0, Math.min(36e5, Math.round(Number(x) || 0)))) : [];
  return {
    t: hour.toISOString(),
    e: "sum",
    v: o.v,
    d: Math.max(0, Math.min(100, Math.round(Number(o.d) || 0))),
    ms: Math.max(0, Math.min(6 * 36e5, Math.round(Number(o.ms) || 0))),
    s,
    done: o.done ? 1 : 0,
  };
}

export function registerPublishRoutes(app, { publicDir, dataDir, uploadDir, audioDir } = {}) {
  if (!publicDir) throw new Error("registerPublishRoutes: publicDir is required");
  const root = path.resolve(dataDir || publicDir);
  const pubRoot = path.join(root, "published");
  const anaRoot = path.join(root, "published-analytics");
  const pub = path.resolve(publicDir);
  const upl = uploadDir ? path.resolve(uploadDir) : path.join(pub, "uploads");
  const aud = audioDir ? path.resolve(audioDir) : path.join(pub, "audio");
  const ready = Promise.all([fs.mkdir(pubRoot, { recursive: true }), fs.mkdir(anaRoot, { recursive: true })]).catch((e) =>
    console.error("[publish] cannot create folders:", e.message),
  );

  const jsonParser = express.json({ limit: "160mb" });
  const textParser = express.text({ type: "*/*", limit: LIMITS.analyticsBody });
  const bigJson = (req, res, next) =>
    jsonParser(req, res, (err) =>
      err
        ? res.status(err.status || 400).json({
            error: err.type === "entity.too.large" ? "The article is too large to publish (over 160 MB)." : "Invalid request body",
          })
        : next(),
    );
  const smallText = (req, res, next) => textParser(req, res, (err) => (err ? res.status(err.status || 400).end() : next()));

  // Where a "files" entry is read from: uploads/ and audio/ may live outside public/.
  function sourceOf(rel) {
    const base = rel.startsWith("uploads/") ? upl : rel.startsWith("audio/") ? aud : pub;
    const full = base === pub ? path.join(pub, rel) : path.join(base, rel.slice(rel.indexOf("/") + 1));
    if (!inside(base, full)) return null;
    if (inside(pubRoot, full) || inside(anaRoot, full)) return null; // never re-publish published copies
    return full;
  }

  async function readMeta(slug) {
    try {
      return JSON.parse(await fs.readFile(path.join(pubRoot, slug, ".meta.json"), "utf8"));
    } catch (e) {
      return null;
    }
  }

  function baseUrl(req) {
    return `${req.protocol}://${req.get("host")}`;
  }

  // ── publish ───────────────────────────────────────────────────
  app.post("/api/publish", bigJson, async (req, res) => {
    try {
      await ready;
      const b = req.body || {};
      const slug = String(b.slug || "").toLowerCase();
      if (!validSlug(slug)) {
        return res.status(400).json({ error: "Link name: use 1–64 lowercase letters, digits and single hyphens (a-z, 0-9, -)." });
      }
      if (typeof b.html !== "string" || !/<html[\s>]/i.test(b.html)) {
        return res.status(400).json({ error: "No article HTML was sent." });
      }
      if (Buffer.byteLength(b.html) > LIMITS.htmlBytes) return res.status(413).json({ error: "The article page is too large." });
      const files = Array.isArray(b.files) ? b.files : [];
      const blobs = Array.isArray(b.blobs) ? b.blobs : [];
      if (files.length + blobs.length > LIMITS.files) return res.status(413).json({ error: "Too many files." });

      // Validate everything before touching the disk.
      const copies = [];
      let copyBytes = 0;
      const missing = [];
      for (const f of files) {
        const rel = safeRelPath(f);
        if (!rel) return res.status(400).json({ error: "Invalid file path: " + String(f).slice(0, 80) });
        const src = sourceOf(rel);
        if (!src) return res.status(400).json({ error: "File outside the studio folder: " + rel });
        try {
          const st = await fs.stat(src);
          if (!st.isFile()) throw new Error("not a file");
          copyBytes += st.size;
          copies.push({ rel, src, size: st.size });
        } catch (e) {
          missing.push(rel);
        }
      }
      if (copyBytes > LIMITS.copyBytes) return res.status(413).json({ error: "The referenced files are larger than 2 GB." });
      const writes = [];
      let blobBytes = 0;
      for (const bl of blobs) {
        const rel = safeRelPath(bl && bl.path);
        if (!rel || typeof bl.base64 !== "string") return res.status(400).json({ error: "Invalid generated file." });
        const buf = Buffer.from(bl.base64, "base64");
        blobBytes += buf.length;
        if (blobBytes > LIMITS.blobBytes) return res.status(413).json({ error: "Generated files (video, libraries) are too large." });
        writes.push({ rel, buf });
      }

      // Write into a temp folder, then swap it in so readers never see a half copy.
      const dest = path.join(pubRoot, slug);
      const tmp = path.join(pubRoot, `.tmp-${slug}-${Date.now()}`);
      await fs.mkdir(tmp, { recursive: true });
      try {
        await fs.writeFile(path.join(tmp, "index.html"), b.html);
        for (const c of copies) {
          const to = path.join(tmp, c.rel);
          if (!inside(tmp, to)) throw new Error("bad path");
          await fs.mkdir(path.dirname(to), { recursive: true });
          await fs.copyFile(c.src, to);
        }
        for (const w of writes) {
          const to = path.join(tmp, w.rel);
          if (!inside(tmp, to) || w.rel === "index.html") throw new Error("bad path");
          await fs.mkdir(path.dirname(to), { recursive: true });
          await fs.writeFile(to, w.buf);
        }
        const prev = await readMeta(slug);
        const meta = {
          slug,
          title: String(b.title || slug).slice(0, 200),
          createdAt: prev && prev.createdAt ? prev.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          analytics: !!b.analytics,
          sections: Array.isArray(b.sections) ? b.sections.slice(0, 200).map((s) => String(s).slice(0, 120)) : [],
          bytes: Buffer.byteLength(b.html) + copyBytes + blobBytes,
          files: copies.length + writes.length + 1,
        };
        await fs.writeFile(path.join(tmp, ".meta.json"), JSON.stringify(meta, null, 2));
        await fs.rm(dest, { recursive: true, force: true });
        await fs.rename(tmp, dest);
        const rel = `/p/${slug}/`;
        const port = req.socket && req.socket.localPort;
        res.json({
          success: true,
          slug,
          path: rel,
          url: baseUrl(req) + rel,
          lanUrls: lanAddresses().map((ip) => `${req.protocol}://${ip}:${port}${rel}`),
          files: meta.files,
          bytes: meta.bytes,
          missing,
        });
      } catch (e) {
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
        throw e;
      }
    } catch (err) {
      console.error("POST /api/publish error:", err.message);
      res.status(500).json({ error: "Publishing failed: " + err.message });
    }
  });

  app.get("/api/publish", async (req, res) => {
    try {
      await ready;
      const names = await fs.readdir(pubRoot).catch(() => []);
      const list = [];
      for (const n of names) {
        if (!validSlug(n)) continue;
        const m = await readMeta(n);
        if (!m) continue;
        list.push({ ...m, path: `/p/${n}/`, url: baseUrl(req) + `/p/${n}/` });
      }
      list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      res.json({ items: list, lan: lanAddresses(), port: req.socket && req.socket.localPort });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/publish/:slug", async (req, res) => {
    const slug = req.params.slug;
    if (!validSlug(slug)) return res.status(400).json({ error: "Invalid link name" });
    try {
      await fs.rm(path.join(pubRoot, slug), { recursive: true, force: true });
      if (req.query.analytics === "delete") await fs.rm(path.join(anaRoot, slug + ".jsonl"), { force: true });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── serve published articles ──────────────────────────────────
  app.get("/p/:slug", (req, res, next) => {
    if (!validSlug(req.params.slug) || req.path.endsWith("/")) return next();
    res.redirect(301, `/p/${req.params.slug}/`); // relative asset paths need the slash
  });
  app.use("/p/:slug", async (req, res, next) => {
    const slug = req.params.slug;
    if (!validSlug(slug) || (req.method !== "GET" && req.method !== "HEAD")) return next();
    let rel = req.path === "/" || req.path === "" ? "index.html" : safeRelPath(req.path.slice(1));
    if (!rel) return res.status(404).end();
    const dir = path.join(pubRoot, slug);
    const full = path.join(dir, rel);
    if (!inside(dir, full)) return res.status(404).end();
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    if (rel === "index.html") {
      // Discovery tags need this request's address, so they are added when served.
      let html;
      try {
        html = await fs.readFile(full, "utf8");
      } catch (e) {
        return res.status(404).end();
      }
      const pageUrl = baseUrl(req) + `/p/${slug}/`;
      const meta = await readMeta(slug);
      html = injectServeTags(html, {
        pageUrl,
        title: meta && meta.title,
        oembedUrl: baseUrl(req) + "/oembed?url=" + encodeURIComponent(pageUrl) + "&format=json",
      });
      res.type("html");
      return res.send(html);
    }
    res.sendFile(full, { dotfiles: "deny" }, (err) => {
      if (err && !res.headersSent) res.status(err.statusCode === 404 || err.code === "ENOENT" ? 404 : 500).end();
    });
  });

  // ── oEmbed (public, read-only; only our own published links) ──
  app.get("/oembed", async (req, res) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("X-Content-Type-Options", "nosniff");
    const format = String(req.query.format || "json").toLowerCase();
    if (format !== "json") return res.status(501).json({ error: "Only format=json is supported." });
    const slug = ownSlugFromUrl(req.query.url, { host: req.get("host"), port: req.socket && req.socket.localPort });
    if (!slug) return res.status(404).json({ error: "Not a story published by this studio." });
    await ready;
    const meta = await readMeta(slug);
    if (!meta) return res.status(404).json({ error: "Not a story published by this studio." });
    const u = new URL(String(req.query.url));
    const pageUrl = `${u.protocol}//${u.host}/p/${slug}/`;
    let thumb = null;
    try {
      await fs.access(path.join(pubRoot, slug, "share-card.png"));
      thumb = pageUrl + "share-card.png";
    } catch (e) {}
    res.json(oembedResponse({ pageUrl, title: meta.title, providerUrl: `${u.protocol}//${u.host}/`, thumbnailUrl: thumb, maxwidth: req.query.maxwidth, maxheight: req.query.maxheight }));
  });

  // ── analytics ─────────────────────────────────────────────────
  const buckets = new Map(); // "ip|slug" -> {n, reset}; memory only, never written
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  }, 60000).unref();

  app.post("/api/analytics/:slug", smallText, async (req, res) => {
    const slug = req.params.slug;
    res.set("Cache-Control", "no-store");
    if (!validSlug(slug)) return res.status(204).end();
    const key = (req.ip || "") + "|" + slug;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.reset < now) b = { n: 0, reset: now + 60000 };
    b.n++;
    buckets.set(key, b);
    if (b.n > LIMITS.analyticsPerMinute) return res.status(429).end();
    try {
      const meta = await readMeta(slug);
      if (!meta || !meta.analytics) return res.status(204).end();
      const ev = cleanEvent(typeof req.body === "string" ? req.body : req.body && JSON.stringify(req.body));
      if (!ev) return res.status(400).end();
      const file = path.join(anaRoot, slug + ".jsonl");
      const st = await fs.stat(file).catch(() => null);
      if (st && st.size > LIMITS.analyticsFileBytes) return res.status(204).end();
      await fs.appendFile(file, JSON.stringify(ev) + "\n");
      res.status(204).end();
    } catch (err) {
      res.status(204).end();
    }
  });

  app.get("/api/analytics/:slug", async (req, res) => {
    const slug = req.params.slug;
    if (!validSlug(slug)) return res.status(400).json({ error: "Invalid link name" });
    try {
      const meta = (await readMeta(slug)) || {};
      const file = path.join(anaRoot, slug + ".jsonl");
      const rows = [];
      const st = await fs.stat(file).catch(() => null);
      if (st) {
        let buf = "";
        await new Promise((resolve, reject) => {
          createReadStream(file, { encoding: "utf8" })
            .on("data", (chunk) => {
              buf += chunk;
              let i;
              while ((i = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, i);
                buf = buf.slice(i + 1);
                try {
                  rows.push(JSON.parse(line));
                } catch (e) {}
              }
            })
            .on("end", resolve)
            .on("error", reject);
        });
      }
      res.json({ slug, analytics: !!meta.analytics, ...aggregate(rows, meta.sections) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
