// server-web.js — opt-in web lookups for Interactive Article Studio (no dependencies).
//
//   import { registerWebRoutes } from "./server-web.js";
//   registerWebRoutes(app, { auth });   // after auth.middleware (every /api route needs a login)
//
//   GET  /api/web/status   → { ok, providers: { brave, google, searxng } (true = key/URL stored on the server), fetch: true }
//   POST /api/web/search   { provider: "brave"|"google"|"searxng", q, key?, cx?, url? }
//                          → { ok, provider, results: [{ title, url, snippet }] }  (top 3)
//   POST /api/web/fetch    { url } → { ok, url, title, text, chars, truncated }  readable text only
//                          (also Wayback snapshots: web.archive.org/web/<ts>id_/<url> = the original page, no toolbar)
//   POST /api/web/wayback-cdx { url, from?, to?, limit? } → { ok, snapshots: [{ timestamp, original, status, mimetype }] }
//                          (the Internet Archive CDX API sends no CORS header, so browsers can't call it directly)
//   POST /api/web/data     { url, key? } → { ok, status, type, body }   public-data APIs that need a server:
//                          api.census.gov (needs a free key: body.key or IAS_CENSUS_KEY), www2.census.gov popest
//                          files (no CORS), api.weather.gov (asks for a User-Agent; a generic app one is sent, no
//                          personal contact), nominatim.openstreetmap.org (1 request/s, cached). Allow-list only.
//                          USGS and OpenFEMA allow CORS and are called from the browser.
//
// Why a proxy: most search APIs do not allow browser (CORS) calls, and page text can't be read
// cross-origin. Wikipedia / Wikidata are called from the browser directly (they allow CORS).
// Keys: sent by the browser per request (stored only in that browser's localStorage) or set on the
// server with IAS_BRAVE_KEY, IAS_GOOGLE_KEY + IAS_GOOGLE_CX, IAS_SEARXNG_URL. Keys are never logged.
// Never scrapes search-engine HTML result pages: only official JSON APIs.
// Safety: login required (server-auth.js middleware), CSRF check (same middleware), per-user rate
// limits, 10 s timeouts, 2 MB download cap, text/html + text/plain only, http(s) only, and private /
// loopback / link-local addresses are refused (except a SearXNG URL set by an admin or on the server).
import dns from "node:dns/promises";
import net from "node:net";
import express from "express";

const TIMEOUT_MS = 10000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 20000;
const LIMITS = { search: { max: 30, windowMs: 60000 }, fetch: { max: 20, windowMs: 60000 } };
const UA = "InteractiveArticleStudio/1.0 (web lookups; local newsroom tool)";

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}
async function checkHost(u, allowPrivate) {
  if (!/^https?:$/.test(u.protocol)) throw httpErr(400, "Only http:// and https:// addresses can be read.");
  if (u.username || u.password) throw httpErr(400, "Addresses with a user name or password are not allowed.");
  if (allowPrivate) return;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw httpErr(400, "Addresses on this computer or the local network can't be read.");
  let addrs;
  if (net.isIP(host)) addrs = [{ address: host }];
  else {
    try { addrs = await dns.lookup(host, { all: true }); } catch { throw httpErr(502, "That web address could not be found (" + host + ")."); }
  }
  if (addrs.some((a) => privateIp(a.address))) throw httpErr(400, "Addresses on this computer or the local network can't be read.");
}
function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

// fetch with timeout, manual redirects (each hop re-checked), size cap
async function safeFetch(url, { headers = {}, allowPrivate = false, accept = null } = {}) {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await checkHost(u, allowPrivate);
    let r;
    try {
      r = await fetch(u, { headers: { "User-Agent": UA, ...headers }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      if (e && (e.name === "TimeoutError" || e.name === "AbortError")) throw httpErr(504, "The site took too long to answer (over " + TIMEOUT_MS / 1000 + " s).");
      throw httpErr(502, "Could not reach " + u.hostname + " (" + ((e && e.cause && e.cause.code) || (e && e.message) || "network error") + ").");
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      u = new URL(r.headers.get("location"), u);
      continue;
    }
    const type = (r.headers.get("content-type") || "").toLowerCase();
    if (accept && !accept.some((t) => type.includes(t))) throw httpErr(415, "That address is not a web page (" + (type.split(";")[0] || "unknown type") + "). Only text pages can be read.");
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw httpErr(413, "That page is too large to read (over 2 MB).");
    const reader = r.body ? r.body.getReader() : null;
    const chunks = [];
    let size = 0, truncated = false;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) { truncated = true; try { await reader.cancel(); } catch {} break; }
        chunks.push(value);
      }
    }
    const body = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
    return { status: r.status, ok: r.ok, url: u.toString(), type, body, truncated };
  }
  throw httpErr(508, "Too many redirects.");
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", deg: "°" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return m; } }
    return ENT[e.toLowerCase()] ?? m;
  });
}
// a tag, attribute values may contain ">" (Wikipedia's data-mw JSON does)
const TAG = /<(?:"[^"]*"|'[^']*'|[^'">])*>/g;
// readable text: drop scripts/styles/navigation, prefer <article>/<main>/Wikipedia content
export function readableText(html) {
  let h = String(html || "");
  const title = decode(((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").replace(/\s+/g, " ").trim());
  h = h.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(?:link|meta|img|input)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|object|canvas|form|button|select|nav|footer|header|aside)\b[\s\S]*?<\/\1>/gi, " ");
  const pick = h.match(/<div[^>]+id=["']mw-content-text["'][\s\S]*$/i) || h.match(/<article\b[\s\S]*?<\/article>/i) || h.match(/<main\b[\s\S]*?<\/main>/i) || h.match(/<body\b[\s\S]*?<\/body>/i);
  if (pick) h = pick[0];
  h = h.replace(/<(table|sup)\b[^>]*class=["'][^"']*(navbox|reference|metadata|mw-editsection)[^"']*["'][\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|blockquote|pre)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h([1-6])(?:"[^"]*"|'[^']*'|[^'">])*>/gi, "\n## ").replace(/<li(?:"[^"]*"|'[^']*'|[^'">])*>/gi, "• ").replace(TAG, " ");
  let text = decode(h).replace(/\[\d+\]|\[edit\]|\[citation needed\]/gi, "").replace(/[ \t\f\v ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { title, text };
}

function rateLimiter() {
  const hits = new Map();
  return (key, kind) => {
    const L = LIMITS[kind], now = Date.now(), k = kind + ":" + key;
    const list = (hits.get(k) || []).filter((t) => now - t < L.windowMs);
    if (list.length >= L.max) { hits.set(k, list); return false; }
    list.push(now); hits.set(k, list);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

function clipS(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
function strip(s) { return decode(String(s || "").replace(/<[^>]+>/g, "")); }

async function searchBrave(q, key) {
  if (!key) throw httpErr(400, "Add your Brave Search API key in Web lookups settings first.");
  const r = await safeFetch("https://api.search.brave.com/res/v1/web/search?count=3&q=" + encodeURIComponent(q), { headers: { Accept: "application/json", "X-Subscription-Token": key } });
  let j; try { j = JSON.parse(r.body); } catch { j = null; }
  if (!r.ok) throw httpErr(r.status === 401 || r.status === 403 || r.status === 422 ? 401 : 502, "Brave Search said no (" + r.status + ")" + (r.status === 429 ? ": too many searches, wait a moment or check your plan." : r.status === 401 || r.status === 422 ? ": check the API key." : "."));
  return ((j && j.web && j.web.results) || []).slice(0, 3).map((x) => ({ title: strip(x.title), url: x.url, snippet: clipS(strip(x.description), 400) }));
}
async function searchGoogle(q, key, cx) {
  if (!key || !cx) throw httpErr(400, "Add your Google API key and search engine ID (cx) in Web lookups settings first.");
  const r = await safeFetch("https://www.googleapis.com/customsearch/v1?num=3&key=" + encodeURIComponent(key) + "&cx=" + encodeURIComponent(cx) + "&q=" + encodeURIComponent(q), { headers: { Accept: "application/json" } });
  let j; try { j = JSON.parse(r.body); } catch { j = null; }
  if (!r.ok) throw httpErr(r.status === 400 || r.status === 403 ? 401 : 502, "Google Custom Search said no (" + r.status + "): " + clipS((j && j.error && j.error.message) || "", 160));
  return ((j && j.items) || []).slice(0, 3).map((x) => ({ title: x.title, url: x.link, snippet: clipS(x.snippet, 400) }));
}
async function searchSearx(q, base, allowPrivate) {
  if (!base) throw httpErr(400, "Add the address of your SearXNG server in Web lookups settings first.");
  let u;
  try { u = new URL("search", base.endsWith("/") ? base : base + "/"); } catch { throw httpErr(400, "The SearXNG address is not a valid web address."); }
  u.searchParams.set("q", q); u.searchParams.set("format", "json");
  const r = await safeFetch(u.toString(), { headers: { Accept: "application/json" }, allowPrivate });
  if (r.status === 403) throw httpErr(502, "SearXNG refused JSON results (403). Enable “json” under search: formats in its settings.yml.");
  let j; try { j = JSON.parse(r.body); } catch { j = null; }
  if (!r.ok || !j) throw httpErr(502, "SearXNG did not answer with results (" + r.status + ").");
  return (j.results || []).slice(0, 3).map((x) => ({ title: x.title, url: x.url, snippet: clipS(x.content, 400) }));
}

export function registerWebRoutes(app, { auth } = {}) {
  const small = express.json({ limit: "8kb" });
  const allow = rateLimiter();
  const who = (req) => (req.user && req.user.id ? "u" + req.user.id : "ip" + (req.ip || req.socket.remoteAddress || ""));
  const isAdmin = (req) => !auth || auth.mode === "off" || (req.user && req.user.role === "admin");
  const send = (res, e) => res.status(e.status || 500).json({ ok: false, error: e.message || "Something went wrong." });
  const env = process.env;

  app.get("/api/web/status", (req, res) => {
    res.json({ ok: true, fetch: true, providers: { brave: !!env.IAS_BRAVE_KEY, google: !!(env.IAS_GOOGLE_KEY && env.IAS_GOOGLE_CX), searxng: !!env.IAS_SEARXNG_URL } });
  });

  app.post("/api/web/search", small, async (req, res) => {
    const b = req.body || {};
    const q = String(b.q || "").replace(/\s+/g, " ").trim();
    const provider = String(b.provider || "");
    if (!q) return res.status(400).json({ ok: false, error: "The search is empty." });
    if (q.length > 300) return res.status(400).json({ ok: false, error: "Searches are limited to 300 characters (send a short query, not article text)." });
    if (!allow(who(req), "search")) return res.status(429).json({ ok: false, error: "Too many searches in a minute. Wait a moment and try again." });
    console.log(`[web] search ${provider} by ${who(req)} (${q.length} chars)`);
    try {
      let results;
      if (provider === "brave") results = await searchBrave(q, String(b.key || env.IAS_BRAVE_KEY || ""));
      else if (provider === "google") results = await searchGoogle(q, String(b.key || env.IAS_GOOGLE_KEY || ""), String(b.cx || env.IAS_GOOGLE_CX || ""));
      else if (provider === "searxng") {
        const fromServer = !b.url && !!env.IAS_SEARXNG_URL;
        results = await searchSearx(q, String(b.url || env.IAS_SEARXNG_URL || ""), fromServer || isAdmin(req));
      } else return res.status(400).json({ ok: false, error: "Unknown search provider." });
      res.json({ ok: true, provider, results });
    } catch (e) { send(res, e); }
  });

  app.post("/api/web/wayback-cdx", small, async (req, res) => {
    const b = req.body || {};
    const target = String(b.url || "").trim();
    if (!target || target.length > 500) return res.status(400).json({ ok: false, error: "Give the address of the page (up to 500 characters)." });
    if (!allow(who(req), "fetch")) return res.status(429).json({ ok: false, error: "Too many lookups in a minute. Wait a moment and try again." });
    const d = (v) => String(v || "").replace(/\D/g, "").slice(0, 14);
    const limit = Math.max(1, Math.min(50, Number(b.limit) || 10));
    const u = new URL("https://web.archive.org/cdx/search/cdx");
    u.searchParams.set("url", target); u.searchParams.set("output", "json"); u.searchParams.set("filter", "statuscode:200");
    u.searchParams.set("collapse", "timestamp:8"); // at most one per day
    if (d(b.from)) u.searchParams.set("from", d(b.from));
    if (d(b.to)) u.searchParams.set("to", d(b.to));
    u.searchParams.set("limit", b.last ? String(-limit) : String(limit));
    console.log(`[web] wayback-cdx by ${who(req)}`);
    try {
      const r = await safeFetch(u.toString(), { headers: { Accept: "application/json" } });
      if (!r.ok) return res.status(502).json({ ok: false, error: "The Internet Archive answered " + r.status + "." });
      let rows; try { rows = JSON.parse(r.body || "[]"); } catch { rows = []; }
      const head = rows.shift() || [];
      const ix = (k) => head.indexOf(k);
      res.json({ ok: true, snapshots: rows.map((x) => ({ timestamp: x[ix("timestamp")], original: x[ix("original")], status: x[ix("statuscode")], mimetype: x[ix("mimetype")] })) });
    } catch (e) { send(res, e); }
  });

  const DATA_HOSTS = [
    { host: "api.census.gov", path: /^\/data\//, key: true },
    { host: "www2.census.gov", path: /^\/programs-surveys\/popest\/datasets\/[\w\-/.]+\.csv$/ },
    { host: "api.weather.gov", path: /^\/(points|gridpoints|alerts|stations)\b/ },
    { host: "nominatim.openstreetmap.org", path: /^\/search$/, throttle: 1100 },
  ];
  const dataCache = new Map();
  let nominatimNext = 0;
  app.post("/api/web/data", small, async (req, res) => {
    const b = req.body || {};
    let u;
    try { u = new URL(String(b.url || "")); } catch { return res.status(400).json({ ok: false, error: "Not a valid data address." }); }
    const rule = DATA_HOSTS.find((r) => u.protocol === "https:" && u.hostname === r.host && r.path.test(u.pathname));
    if (!rule) return res.status(400).json({ ok: false, error: "That data service is not on the studio's list." });
    if (!allow(who(req), "search")) return res.status(429).json({ ok: false, error: "Too many data requests in a minute. Wait a moment and try again." });
    if (rule.key) { const k = String(b.key || env.IAS_CENSUS_KEY || ""); if (k) u.searchParams.set("key", k); }
    const ck = u.toString();
    const hit = dataCache.get(ck);
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return res.json(hit.v);
    if (rule.throttle) { const wait = nominatimNext - Date.now(); nominatimNext = Math.max(Date.now(), nominatimNext) + rule.throttle; if (wait > 0) await new Promise((r) => setTimeout(r, wait)); }
    console.log(`[web] data ${u.hostname}${u.pathname.slice(0, 40)} by ${who(req)}`);
    try {
      const r = await safeFetch(ck, { headers: { Accept: "application/json, application/geo+json, text/csv;q=0.9" } });
      if (rule.key && r.status === 302 || /missing_key|invalid_key/.test(r.url)) return res.status(401).json({ ok: false, needKey: true, error: "The Census API needs a free key now. Get one at api.census.gov/data/key_signup.html and paste it in 🌐 Web lookups settings." });
      if (r.status === 204) return res.json({ ok: true, status: 204, type: "", body: "" });
      const v = { ok: r.ok, status: r.status, type: r.type.split(";")[0], body: r.body };
      if (!r.ok) return res.status(502).json({ ok: false, status: r.status, error: u.hostname + " answered " + r.status + (r.status === 404 ? " (not found)." : r.status === 503 ? " (busy — try again shortly)." : ".") });
      dataCache.set(ck, { at: Date.now(), v });
      if (dataCache.size > 300) dataCache.delete(dataCache.keys().next().value);
      res.json(v);
    } catch (e) { send(res, e); }
  });

  app.post("/api/web/fetch", small, async (req, res) => {
    const raw = String((req.body && req.body.url) || "").trim();
    let u;
    try { u = new URL(raw); } catch { return res.status(400).json({ ok: false, error: "That is not a valid web address." }); }
    if (!allow(who(req), "fetch")) return res.status(429).json({ ok: false, error: "Too many pages in a minute. Wait a moment and try again." });
    console.log(`[web] fetch ${u.hostname} by ${who(req)}`);
    try {
      const r = await safeFetch(u.toString(), { headers: { Accept: "text/html,text/plain;q=0.9" }, accept: ["text/html", "text/plain", "application/xhtml"] });
      if (!r.ok) return res.status(502).json({ ok: false, error: "The site answered " + r.status + (r.status === 404 ? " (page not found)." : r.status === 403 ? " (it does not allow reading this page)." : ".") });
      const isHtml = !r.type.includes("text/plain");
      const out = isHtml ? readableText(r.body) : { title: "", text: r.body.replace(/\r/g, "") };
      const text = out.text.slice(0, MAX_TEXT);
      res.json({ ok: true, url: r.url, title: out.title, text, chars: out.text.length, truncated: r.truncated || out.text.length > MAX_TEXT });
    } catch (e) { send(res, e); }
  });
}
