/* Sailboat — Node server for Render.
 * Serves the static site and a small JSON API. Data lives in Postgres (Neon).
 * Needs one environment variable: DATABASE_URL (Neon pooled connection string).
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const CFG = require("../assets/js/config.js");
const Rules = require("../assets/js/plan-rules.js");
const Report = require("../assets/js/report.js");
const { DEMO_USER, DEMO_RELEASES, DEMO_PAYOUTS } = require("./demo-data.js");
const Storage = require("./storage.js");
const Archive = require("./archive.js");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL || "";
const NODE_ENV = process.env.NODE_ENV || "development";
const SEED_DEMO = process.env.SEED_DEMO !== "0";
const SESSION_DAYS = 30;
const COOKIE_NAME = "sb_session";
const MAX_BODY = 3 * 1024 * 1024; // 3 MB: enough for a 600x600 cover preview data URL
// The static site on GitHub Pages calls this API from another origin.
const CORS_ORIGINS = new Set(String(process.env.CORS_ORIGINS || "https://sailboat-distro.github.io,https://www.sailboat-distro.github.io").split(",").map(function (o) { return o.trim(); }).filter(Boolean));
function isCrossOrigin(req) { const o = req.headers.origin; return !!(o && CORS_ORIGINS.has(o)); }
function applyCors(req, res) {
  res.setHeader("Vary", "Origin");
  if (!isCrossOrigin(req)) return false;
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");
  return true;
}

if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL. Set it to your Neon Postgres connection string, for example:");
  console.error("  DATABASE_URL=postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require");
  process.exit(1);
}

function isLocalDb(url) {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  } catch (e) { return false; }
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: isLocalDb(DATABASE_URL) ? false : { rejectUnauthorized: false },
  max: Number(process.env.DB_POOL_MAX) || 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000
});
pool.on("error", function (err) { console.error("Postgres pool error:", err.message); });

/* ------------------------------- helpers -------------------------------- */

function uid(prefix) { return prefix + "_" + crypto.randomBytes(6).toString("hex"); }
function nowISO() { return new Date().toISOString(); }
function todayISO() {
  const d = new Date();
  const p = function (n) { return String(n).padStart(2, "0"); };
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
function slugify(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
function hashToken(token) { return crypto.createHash("sha256").update(token).digest("hex"); }
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 64);
  return "scrypt$" + salt.toString("hex") + "$" + key.toString("hex");
}
function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const salt = Buffer.from(parts[1], "hex");
    const want = Buffer.from(parts[2], "hex");
    const got = crypto.scryptSync(String(password), salt, want.length);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  } catch (e) { return false; }
}
function newUPC() {
  let s = "85";
  for (let i = 0; i < 10; i++) s += Math.floor(Math.random() * 10);
  return s;
}
function newISRC() {
  const yy = String(new Date().getFullYear()).slice(-2);
  return "QZ-SLB-" + yy + "-" + String(Math.floor(Math.random() * 100000)).padStart(5, "0");
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}
function fail(res, status, error, extra) {
  sendJson(res, status, Object.assign({ error: error }, extra || {}));
}

function readBody(req) {
  return new Promise(function (resolve) {
    let size = 0;
    const chunks = [];
    let done = false;
    function finish(result) { if (!done) { done = true; resolve(result); } }
    req.on("data", function (c) {
      size += c.length;
      if (size > MAX_BODY) { finish({ error: "The request is too large.", status: 413 }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () {
      if (!chunks.length) return finish({ data: {} });
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!data || typeof data !== "object" || Array.isArray(data)) return finish({ error: "Invalid request body.", status: 400 });
        finish({ data: data });
      } catch (e) { finish({ error: "Invalid request body.", status: 400 }); }
    });
    req.on("error", function () { finish({ error: "Could not read the request.", status: 400 }); });
  });
}

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(function (part) {
    const i = part.indexOf("=");
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* ignore */ }
    }
  });
  return out;
}

/* ----------------------------- users / sessions -------------------------- */

function userFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    legalName: row.legal_name || "",
    email: row.email,
    plan: row.plan,
    country: row.country,
    payoutMethod: row.payout_method,
    payoutEmail: row.payout_email || row.email,
    bio: row.bio || "",
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || "")
  };
}
function payoutFromRow(row) {
  return { id: row.id, userId: row.user_id, date: row.date, amount: Number(row.amount), method: row.method, status: row.status, note: row.note };
}
function releaseFromRow(row) { return row ? row.data : null; }
function paymentFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    plan: row.plan,
    amount: Number(row.amount),
    status: row.status,
    provider: row.provider,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ""),
    paidAt: row.paid_at ? (row.paid_at instanceof Date ? row.paid_at.toISOString() : String(row.paid_at)) : ""
  };
}

async function sessionUser(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const r = await pool.query(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
    [hashToken(token)]
  );
  return r.rows[0] || null;
}

function cookieFlags(req) {
  const cross = isCrossOrigin(req);
  const secure = cross || req.headers["x-forwarded-proto"] === "https";
  return "; HttpOnly; Path=/; SameSite=" + (cross ? "None" : "Lax") + (secure ? "; Secure" : "");
}
function setSessionCookie(req, res, token) {
  res.setHeader("Set-Cookie", COOKIE_NAME + "=" + token + cookieFlags(req) + "; Max-Age=" + (SESSION_DAYS * 86400));
}
function clearSessionCookie(req, res) {
  res.setHeader("Set-Cookie", COOKIE_NAME + "=" + cookieFlags(req) + "; Max-Age=0");
}
async function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query("DELETE FROM sessions WHERE expires_at < now()");
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ($3 || ' days')::interval)",
    [hashToken(token), userId, String(SESSION_DAYS)]
  );
  setSessionCookie(req, res, token);
}

/* ------------------------------- releases -------------------------------- */

function cleanRelease(src) {
  src = src || {};
  const str = function (v, n) { return String(v == null ? "" : v).replace(/\u0000/g, "").trim().slice(0, n); };
  const tracks = (Array.isArray(src.tracks) ? src.tracks.slice(0, 300) : []).map(function (t) { return str(t, 120); }).filter(Boolean);
  const splits = (Array.isArray(src.splits) ? src.splits.slice(0, 100) : []).map(function (s) {
    const pct = Number(s && s.percent);
    return { name: str(s && s.name, 80), role: str(s && s.role, 60) || "Collaborator", percent: Math.max(0, Math.min(100, isFinite(pct) ? pct : 0)) };
  });
  const stores = (Array.isArray(src.stores) ? src.stores.slice(0, CFG.stores.length) : [])
    .map(function (n) { return str(n, 60); })
    .filter(function (n, i, a) { return n && a.indexOf(n) === i && CFG.stores.some(function (s) { return s.name === n; }); });
  const c = src.cover && typeof src.cover === "object" ? src.cover : {};
  const hex = function (v, d) { return /^#[0-9a-fA-F]{6}$/.test(String(v || "")) ? String(v) : d; };
  const coverDataUrl = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(src.coverDataUrl || "")) ? String(src.coverDataUrl) : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(src.releaseDate || "")) ? String(src.releaseDate) : "";
  const upc = String(src.upc || "").replace(/[^\d]/g, "").slice(0, 14);
  const isrc = String(src.isrc || "").replace(/\s/g, "").toUpperCase().slice(0, 18);
  const audioSize = Number(src.audioSize);
  const audioKey = /^masters\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(String(src.audioKey || "")) ? String(src.audioKey) : "";
  const coverKey = /^covers\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(String(src.coverKey || "")) ? String(src.coverKey) : "";
  const audioFormat = /^(flac|wav|mp3|m4a|aac|ogg)$/.test(String(src.audioFormat || "")) ? String(src.audioFormat) : "";
  return {
    artist: str(src.artist, 80),
    title: str(src.title, 120),
    featuring: str(src.featuring, 140),
    genre: str(src.genre, 60),
    releaseDate: date,
    explicit: !!src.explicit,
    tracks: tracks,
    labelLine: str(src.labelLine, 160),
    copyrightLine: str(src.copyrightLine, 160),
    audioName: str(src.audioName, 200),
    audioSize: isFinite(audioSize) && audioSize > 0 ? Math.round(audioSize) : 0,
    audioKey: audioKey,
    audioFormat: audioFormat,
    coverKey: coverKey,
    coverDataUrl: coverDataUrl,
    cover: { pattern: ["ferry", "waves", "static", "harbor", "lantern", "signal"].includes(c.pattern) ? c.pattern : "ferry", bg: hex(c.bg, "#0a0a0c"), accent: hex(c.accent, "#e0362f") },
    upc: upc,
    isrc: isrc,
    lyrics: str(src.lyrics, 20000),
    stores: stores,
    splits: splits
  };
}

async function uniqueSlug(artist, title, excludeId) {
  const base = slugify((artist || "artist") + " " + (title || "release")) || "release";
  const r = await pool.query("SELECT slug FROM releases WHERE id <> $1 AND (slug = $2 OR slug LIKE $2 || '-%')", [excludeId || "", base]);
  const taken = new Set(r.rows.map(function (x) { return x.slug; }));
  let slug = base, n = 2;
  while (taken.has(slug)) { slug = base + "-" + n; n++; }
  return slug;
}

async function userReleases(userId) {
  const r = await pool.query("SELECT data FROM releases WHERE user_id = $1 ORDER BY created_at DESC", [userId]);
  return r.rows.map(function (x) { return x.data; });
}

async function saveReleaseRow(doc) {
  await pool.query(
    "INSERT INTO releases (id, user_id, slug, status, created_at, submitted_at, live_at, taken_down_at, data) " +
    "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) " +
    "ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, status = EXCLUDED.status, created_at = EXCLUDED.created_at, " +
    "submitted_at = EXCLUDED.submitted_at, live_at = EXCLUDED.live_at, taken_down_at = EXCLUDED.taken_down_at, data = EXCLUDED.data",
    [doc.id, doc.userId, doc.slug, doc.status, doc.createdAt, doc.submittedAt || null, doc.liveAt || null, doc.takenDownAt || null, JSON.stringify(doc)]
  );
}

/* ------------------------------- API routes ------------------------------ */

async function handleBootstrap(req, res) {
  const row = await sessionUser(req);
  if (!row) return sendJson(res, 200, { user: null, releases: [], payouts: [], monthEnd: Report.MONTH_END });
  const [rels, pays] = await Promise.all([
    pool.query("SELECT data FROM releases WHERE user_id = $1 ORDER BY created_at DESC", [row.id]),
    pool.query("SELECT id, user_id, to_char(date, 'YYYY-MM-DD') AS date, amount, method, status, note FROM payouts WHERE user_id = $1 ORDER BY date DESC, id DESC", [row.id])
  ]);
  sendJson(res, 200, {
    user: userFromRow(row),
    releases: rels.rows.map(function (r) { return r.data; }),
    payouts: pays.rows.map(payoutFromRow),
    monthEnd: Report.MONTH_END
  });
}

async function handleSignup(req, res) {
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const d = body.data;
  const name = String(d.name || "").trim();
  const email = String(d.email || "").trim().toLowerCase();
  const password = String(d.password || "");
  if (name.length < 2) return fail(res, 400, "Enter your artist or label name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail(res, 400, "Enter a valid email address.");
  if (password.length < 8) return fail(res, 400, "Your password needs at least 8 characters.");
  if (password.length > 200) return fail(res, 400, "That password is too long.");
  const planId = CFG.plans.some(function (p) { return p.id === d.plan; }) ? d.plan : "free";
  const country = CFG.countries.includes(d.country) ? d.country : "United States";
  const id = uid("u");
  try {
    const r = await pool.query(
      "INSERT INTO users (id, name, email, password_hash, plan, country, payout_method, payout_email) VALUES ($1, $2, $3, $4, $5, $6, 'PayPal', $3) RETURNING *",
      [id, name.slice(0, 80), email, hashPassword(password), planId, country]
    );
    await createSession(req, res, id);
    sendJson(res, 201, { user: userFromRow(r.rows[0]) });
  } catch (e) {
    if (e.code === "23505") return fail(res, 409, "An account with that email already exists. Log in instead.");
    throw e;
  }
}

async function handleLogin(req, res) {
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const email = String(body.data.email || "").trim().toLowerCase();
  const password = String(body.data.password || "");
  if (!email || !password) return fail(res, 400, "Enter your email and password.");
  const r = await pool.query("SELECT * FROM users WHERE lower(email) = $1", [email]);
  const row = r.rows[0];
  if (!row) return fail(res, 401, "No account found with that email.");
  if (!verifyPassword(password, row.password_hash)) return fail(res, 401, "That password does not match.");
  await createSession(req, res, row.id);
  sendJson(res, 200, { user: userFromRow(row) });
}

async function handleLogout(req, res) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
  clearSessionCookie(req, res);
  sendJson(res, 200, { ok: true });
}

async function handleProfile(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const d = body.data;
  const name = String(d.name == null ? row.name : d.name).trim();
  const legalName = String(d.legalName == null ? row.legal_name : d.legalName).trim();
  const email = String(d.email == null ? row.email : d.email).trim().toLowerCase();
  const payoutEmail = String(d.payoutEmail == null ? row.payout_email : d.payoutEmail).trim().toLowerCase();
  const country = CFG.countries.includes(d.country) ? d.country : row.country;
  const payoutMethod = CFG.payoutMethods.includes(d.payoutMethod) ? d.payoutMethod : row.payout_method;
  const bio = String(d.bio == null ? row.bio : d.bio).trim().slice(0, 400);
  if (name.length < 2) return fail(res, 400, "Enter your artist or label name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Enter a valid login email.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payoutEmail)) return fail(res, 400, "Enter a valid payout email.");
  try {
    const r = await pool.query(
      "UPDATE users SET name = $1, legal_name = $2, email = $3, country = $4, payout_method = $5, payout_email = $6, bio = $7 WHERE id = $8 RETURNING *",
      [name.slice(0, 80), legalName.slice(0, 80), email, country, payoutMethod, payoutEmail, bio, row.id]
    );
    sendJson(res, 200, { user: userFromRow(r.rows[0]) });
  } catch (e) {
    if (e.code === "23505") return fail(res, 409, "That email is already used by another account.");
    throw e;
  }
}

async function handleSaveRelease(req, res) {
  const userRow = await sessionUser(req);
  if (!userRow) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const input = body.data;
  const user = userFromRow(userRow);

  let existing = null;
  const wantedId = typeof input.id === "string" && /^rel_[a-z0-9_]{1,40}$/.test(input.id) ? input.id : "";
  if (wantedId) {
    const r = await pool.query("SELECT * FROM releases WHERE id = $1", [wantedId]);
    existing = r.rows[0] || null;
    if (!existing || existing.user_id !== user.id) return fail(res, 404, "Release not found.");
    if (existing.status !== "draft") return fail(res, 409, "Only drafts can be edited here.");
  }

  const status = input.status === "in_review" ? "in_review" : "draft";
  const doc = cleanRelease(input);
  doc.id = existing ? existing.id : uid("rel");
  doc.userId = user.id;
  doc.status = status;
  if (doc.audioKey && !doc.audioKey.startsWith("masters/" + user.id + "/")) doc.audioKey = "";
  if (doc.coverKey && !doc.coverKey.startsWith("covers/" + user.id + "/")) doc.coverKey = "";
  doc.demoStreams = existing ? (Number(existing.data.demoStreams) || 0) : 0;
  doc.createdAt = existing ? existing.data.createdAt : nowISO();
  doc.submittedAt = existing ? (existing.data.submittedAt || "") : "";
  doc.liveAt = "";
  doc.takenDownAt = "";
  doc.slug = existing ? existing.slug : await uniqueSlug(doc.artist, doc.title, doc.id);

  if (status === "in_review") {
    const missing = Rules.requiredMissing(doc, todayISO());
    if (missing.length) {
      const msg = "Before you submit, add: " + missing.join(", ") + ".";
      return fail(res, 422, msg, { errors: [{ code: "missing", message: msg }] });
    }
    if (!doc.tracks.length) doc.tracks = [doc.title];
    const check = Rules.checkReleaseAllowed(CFG, user, doc, await userReleases(user.id));
    if (!check.ok) {
      const message = check.errors.map(function (e) { return e.message; }).join(" ");
      return fail(res, 422, message, { errors: check.errors });
    }
    if (!doc.upc) doc.upc = newUPC();
    if (!doc.isrc) doc.isrc = newISRC();
    doc.submittedAt = nowISO();
  }

  await saveReleaseRow(doc);
  sendJson(res, 200, { release: doc });
}

async function handleDeleteRelease(req, res, id) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const r = await pool.query("SELECT id, user_id, status FROM releases WHERE id = $1", [id]);
  const rel = r.rows[0];
  if (!rel || rel.user_id !== row.id) return fail(res, 404, "Release not found.");
  if (rel.status !== "draft") return fail(res, 409, "Only drafts can be deleted.");
  await pool.query("DELETE FROM releases WHERE id = $1", [id]);
  sendJson(res, 200, { ok: true });
}

async function handleReleaseAction(req, res, id) {
  const userRow = await sessionUser(req);
  if (!userRow) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const action = String(body.data.action || "");
  const r = await pool.query("SELECT * FROM releases WHERE id = $1", [id]);
  const row = r.rows[0];
  if (!row || row.user_id !== userRow.id) return fail(res, 404, "Release not found.");
  const doc = row.data;
  const now = nowISO();
  if (action === "approve") {
    if (row.status !== "in_review") return fail(res, 409, "Only releases in review can be approved.");
    doc.status = "live";
    if (!doc.liveAt) doc.liveAt = now;
  } else if (action === "takedown") {
    if (row.status !== "live") return fail(res, 409, "Only live releases can be taken down.");
    doc.status = "taken_down";
    doc.takenDownAt = now;
  } else if (action === "relist") {
    if (row.status !== "taken_down") return fail(res, 409, "Only taken-down releases can be relisted.");
    doc.status = "live";
    doc.takenDownAt = "";
    if (!doc.liveAt) doc.liveAt = now;
  } else {
    return fail(res, 400, "Unknown action.");
  }
  await saveReleaseRow(doc);
  sendJson(res, 200, { release: doc });
}

async function handlePayout(req, res) {
  const userRow = await sessionUser(req);
  if (!userRow) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const amount = round2(Number(body.data.amount));
  const method = CFG.payoutMethods.includes(body.data.method) ? body.data.method : "PayPal";
  if (!isFinite(amount) || amount <= 0) return fail(res, 400, "Enter a valid amount.");
  if (amount < CFG.minPayout) return fail(res, 400, "The minimum payout is $" + CFG.minPayout + ".");
  const [rels, pays] = await Promise.all([
    userReleases(userRow.id),
    pool.query("SELECT id, user_id, to_char(date, 'YYYY-MM-DD') AS date, amount, method, status, note FROM payouts WHERE user_id = $1 ORDER BY date DESC, id DESC", [userRow.id])
  ]);
  const payoutRows = pays.rows.map(payoutFromRow);
  const sum = Report.summarize(rels, payoutRows, CFG);
  if (amount > sum.available) return fail(res, 400, "You can request up to $" + sum.available.toFixed(2) + " right now.");
  const rec = { id: uid("po"), userId: userRow.id, date: todayISO(), amount: amount, method: method, status: "processing", note: "Requested in demo" };
  await pool.query("INSERT INTO payouts (id, user_id, date, amount, method, status, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [rec.id, rec.userId, rec.date, rec.amount, rec.method, rec.status, rec.note]);
  sendJson(res, 201, { payout: rec });
}

/* -------------------------------- billing --------------------------------- */

function paymentLinks() {
  return (CFG.payments && CFG.payments.links) || {};
}

async function handleBillingGet(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const r = await pool.query("SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC, id DESC", [row.id]);
  sendJson(res, 200, {
    plan: row.plan,
    payments: r.rows.map(paymentFromRow),
    links: paymentLinks(),
    provider: (CFG.payments && CFG.payments.provider) || "demo",
    autoConfirm: !CFG.payments || CFG.payments.autoConfirm !== false
  });
}

async function handleBillingCheckout(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const plan = CFG.plans.find(function (p) { return p.id === body.data.plan; });
  if (!plan) return fail(res, 400, "Unknown plan.");
  if (plan.id === "free") return fail(res, 400, "The Free plan does not need a payment.");
  if (plan.id === row.plan) return fail(res, 400, "You are already on the " + plan.name + " plan.");
  const pending = await pool.query("SELECT id FROM payments WHERE user_id = $1 AND plan = $2 AND status = 'pending' LIMIT 1", [row.id, plan.id]);
  if (pending.rows.length) return fail(res, 409, "You already have a pending payment for this plan.");
  const link = String(paymentLinks()[plan.id] || "").trim();
  if (link && !/^https?:\/\//i.test(link)) return fail(res, 500, "The payment link for this plan is not valid.");
  const provider = link ? String((CFG.payments && CFG.payments.provider) || "link") : "demo";
  const rec = { id: uid("pay"), userId: row.id, plan: plan.id, amount: round2(Number(plan.price) || 0), status: "pending", provider: provider };
  const ins = await pool.query(
    "INSERT INTO payments (id, user_id, plan, amount, status, provider) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
    [rec.id, rec.userId, rec.plan, rec.amount, rec.status, rec.provider]
  );
  sendJson(res, 201, { payment: paymentFromRow(ins.rows[0]), url: link, demo: !link });
}

async function handleBillingConfirm(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const id = String(body.data.id || "");
  const r = await pool.query("SELECT * FROM payments WHERE id = $1 AND user_id = $2", [id, row.id]);
  const pay = r.rows[0];
  if (!pay) return fail(res, 404, "Payment not found.");
  if (pay.status !== "pending") return fail(res, 409, "This payment is not pending.");
  if (pay.provider !== "demo" && (!CFG.payments || CFG.payments.autoConfirm === false)) {
    return fail(res, 409, "This payment must be confirmed by the payment provider.");
  }
  const plan = CFG.plans.find(function (p) { return p.id === pay.plan; });
  if (!plan) return fail(res, 400, "Unknown plan on this payment.");
  await pool.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE id = $1", [id]);
  const u = await pool.query("UPDATE users SET plan = $1 WHERE id = $2 RETURNING *", [plan.id, row.id]);
  const fresh = await pool.query("SELECT * FROM payments WHERE id = $1", [id]);
  sendJson(res, 200, { payment: paymentFromRow(fresh.rows[0]), user: userFromRow(u.rows[0]) });
}

async function handleBillingCancel(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const id = String(body.data.id || "");
  const r = await pool.query("UPDATE payments SET status = 'canceled' WHERE id = $1 AND user_id = $2 AND status = 'pending' RETURNING *", [id, row.id]);
  if (!r.rows.length) return fail(res, 404, "No pending payment with that id.");
  sendJson(res, 200, { payment: paymentFromRow(r.rows[0]) });
}

async function handleBillingDowngrade(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  if (row.plan === "free") return fail(res, 400, "You are already on the Free plan.");
  const u = await pool.query("UPDATE users SET plan = 'free' WHERE id = $1 RETURNING *", [row.id]);
  await pool.query("UPDATE payments SET status = 'canceled' WHERE user_id = $1 AND status = 'pending'", [row.id]);
  sendJson(res, 200, { user: userFromRow(u.rows[0]) });
}

async function handlePublicRelease(req, res, query) {
  const slug = String(query.get("slug") || "");
  if (!slug) return sendJson(res, 200, { release: null });
  const r = await pool.query("SELECT data FROM releases WHERE slug = $1", [slug]);
  const rel = r.rows[0] && r.rows[0].data;
  if (!rel || rel.status === "draft") return sendJson(res, 200, { release: null });
  sendJson(res, 200, {
    release: {
      slug: rel.slug, artist: rel.artist, title: rel.title, featuring: rel.featuring, genre: rel.genre,
      releaseDate: rel.releaseDate, status: rel.status, explicit: rel.explicit, lyrics: rel.lyrics,
      stores: rel.stores, cover: rel.cover, coverDataUrl: rel.coverDataUrl, coverKey: rel.coverKey || "", tracks: rel.tracks
    }
  });
}

/* --------------------------- object storage ------------------------------ */

const AUDIO_TYPES = { wav: "audio/wav", flac: "audio/flac", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg" };
const COVER_TYPES = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
const AUDIO_MAX = 400 * 1024 * 1024;
const COVER_MAX = 15 * 1024 * 1024;

function readRaw(req, limit) {
  return new Promise(function (resolve) {
    let size = 0; const chunks = []; let done = false;
    function finish(r) { if (!done) { done = true; resolve(r); } }
    req.on("data", function (c) {
      size += c.length;
      if (size > limit) { finish({ error: "The file is too large.", status: 413 }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () { finish({ data: Buffer.concat(chunks) }); });
    req.on("error", function () { finish({ error: "Could not read the upload.", status: 400 }); });
  });
}

async function handleUploadInit(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const d = body.data;
  const kind = d.kind === "cover" ? "cover" : d.kind === "audio" ? "audio" : "";
  if (!kind) return fail(res, 400, "Unknown upload kind.");
  let ext = String(d.filename || "").toLowerCase().split(".").pop() || "";
  if (ext === "jpeg") ext = "jpg";
  const table = kind === "audio" ? AUDIO_TYPES : COVER_TYPES;
  if (!table[ext]) return fail(res, 400, kind === "audio" ? "Upload a WAV or FLAC audio file." : "Upload a JPG, PNG or WebP image.");
  const max = kind === "audio" ? AUDIO_MAX : COVER_MAX;
  if (Number(d.size) > max) return fail(res, 400, "The file is too large (" + (kind === "audio" ? "400 MB" : "15 MB") + " max).");
  const key = (kind === "audio" ? "masters/" : "covers/") + row.id + "/" + Date.now().toString(36) + "-" + crypto.randomBytes(6).toString("hex") + "." + ext;
  const contentType = table[ext];
  if (Storage.useS3) {
    const uploadUrl = await Storage.presignPut(key, contentType, 600);
    return sendJson(res, 200, { key: key, mode: "s3", uploadUrl: uploadUrl, method: "PUT", headers: { "Content-Type": contentType }, expiresIn: 600 });
  }
  const token = Storage.makeDiskUploadToken(key, row.id, contentType);
  sendJson(res, 200, { key: key, mode: "disk", uploadUrl: "/api/uploads/put?token=" + token, method: "PUT", headers: { "Content-Type": contentType }, expiresIn: 600 });
}

async function handleUploadPut(req, res, query) {
  const rec = Storage.useDiskUploadToken(String(query.get("token") || ""));
  if (!rec) return fail(res, 403, "Upload link expired. Try the upload again.");
  const limit = rec.key.startsWith("masters/") ? AUDIO_MAX : COVER_MAX;
  const raw = await readRaw(req, limit);
  if (raw.error) return fail(res, raw.status, raw.error);
  await Storage.putBuffer(rec.key, raw.data, rec.contentType);
  sendJson(res, 200, { ok: true, key: rec.key, size: raw.data.length });
}

async function handleUploadComplete(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const d = body.data;
  const key = String(d.key || "");
  const kind = d.kind === "cover" ? "cover" : "audio";
  const prefix = kind === "audio" ? "masters/" + row.id + "/" : "covers/" + row.id + "/";
  if (!key.startsWith(prefix) || !/^[A-Za-z0-9_.\/-]+$/.test(key) || key.includes("..")) return fail(res, 400, "Invalid upload key.");
  const st = await Storage.stat(key);
  if (!st) return fail(res, 404, "The uploaded file was not found. Try the upload again.");
  const ext = key.split(".").pop().toLowerCase();
  const filename = String(d.filename || "").slice(0, 200);

  if (kind === "audio" && ext === "wav") {
    const wav = await Storage.getBuffer(key);
    let flac;
    try { flac = await Archive.flacEncode(wav); }
    catch (e) { return fail(res, 422, "Could not convert this WAV file to FLAC. Use a standard PCM WAV file, or upload FLAC instead."); }
    const flacKey = key.replace(/\.wav$/i, ".flac");
    await Storage.putBuffer(flacKey, flac, "audio/flac");
    await Storage.remove(key);
    return sendJson(res, 200, { file: { key: flacKey, format: "flac", size: flac.length, originalSize: wav.length, converted: true, name: filename.replace(/\.wav$/i, ".flac") } });
  }
  sendJson(res, 200, { file: { key: key, format: ext, size: st.size, originalSize: st.size, converted: false, name: filename } });
}

function streamStored(res, key, contentType, cache) {
  const file = Storage.diskPath(key);
  const st = statOrNull(file);
  if (!st || !st.isFile()) return fail(res, 404, "File not found.");
  res.writeHead(200, { "Content-Type": contentType || "application/octet-stream", "Content-Length": st.size, "Cache-Control": cache || "private, no-store", "X-Content-Type-Options": "nosniff" });
  fs.createReadStream(file).pipe(res);
}

async function handleCover(req, res, query) {
  const key = String(query.get("key") || "");
  if (!/^covers\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key) || key.includes("..")) return fail(res, 404, "Cover not found.");
  const ext = key.split(".").pop().toLowerCase();
  const ct = COVER_TYPES[ext] || "application/octet-stream";
  if (Storage.publicUrl(key)) { res.writeHead(302, { Location: Storage.publicUrl(key), "Cache-Control": "public, max-age=300" }); return res.end(); }
  if (Storage.useS3) {
    if (!(await Storage.exists(key))) return fail(res, 404, "Cover not found.");
    res.writeHead(302, { Location: await Storage.presignGet(key, 600), "Cache-Control": "public, max-age=60" });
    return res.end();
  }
  streamStored(res, key, ct, "public, max-age=300");
}

async function handleAudio(req, res, id) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const r = await pool.query("SELECT data FROM releases WHERE id = $1 AND user_id = $2", [id, row.id]);
  const rel = r.rows[0] && r.rows[0].data;
  const key = rel && rel.audioKey;
  if (!key || !/^masters\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key)) return fail(res, 404, "This release has no stored audio.");
  if (Storage.useS3) {
    if (!(await Storage.exists(key))) return fail(res, 404, "The audio file is missing from storage.");
    res.writeHead(302, { Location: await Storage.presignGet(key, 300), "Cache-Control": "private, no-store" });
    return res.end();
  }
  const ext = key.split(".").pop().toLowerCase();
  streamStored(res, key, AUDIO_TYPES[ext] || "application/octet-stream");
}

async function handleArchive(req, res) {
  const row = await sessionUser(req);
  if (!row) return fail(res, 401, "You are logged out.");
  const summary = await Archive.archiveReleases(pool, { userId: row.id, all: false });
  sendJson(res, 200, {
    ok: true, checked: summary.checked, converted: summary.converted, savedBytes: summary.savedBytes,
    files: summary.files.map(function (f) { return { id: f.id, converted: !!f.converted, savedBytes: f.savedBytes || 0, skipped: f.skipped || null }; })
  });
}

async function handleApi(req, res, url) {
  const p = url.pathname.replace(/\/+$/, "") || "/api";
  const method = req.method || "GET";
  if (method === "GET" && p === "/api/health") {
    try {
      await pool.query("SELECT 1");
      return sendJson(res, 200, { ok: true, db: "up", time: nowISO() });
    } catch (e) {
      return sendJson(res, 503, { ok: false, db: "down", error: "Database is not reachable." });
    }
  }
  if (method === "GET" && p === "/api/bootstrap") return handleBootstrap(req, res);
  if (method === "POST" && p === "/api/auth/signup") return handleSignup(req, res);
  if (method === "POST" && p === "/api/auth/login") return handleLogin(req, res);
  if (method === "POST" && p === "/api/auth/logout") return handleLogout(req, res);
  if (method === "PATCH" && p === "/api/profile") return handleProfile(req, res);
  if (method === "POST" && p === "/api/releases") return handleSaveRelease(req, res);
  if (method === "POST" && p === "/api/payouts") return handlePayout(req, res);
  if (method === "GET" && p === "/api/billing") return handleBillingGet(req, res);
  if (method === "POST" && p === "/api/billing/checkout") return handleBillingCheckout(req, res);
  if (method === "POST" && p === "/api/billing/confirm") return handleBillingConfirm(req, res);
  if (method === "POST" && p === "/api/billing/cancel") return handleBillingCancel(req, res);
  if (method === "POST" && p === "/api/billing/downgrade") return handleBillingDowngrade(req, res);
  if (method === "GET" && p === "/api/public/release") return handlePublicRelease(req, res, url.searchParams);
  if (method === "POST" && p === "/api/uploads/init") return handleUploadInit(req, res);
  if (method === "POST" && p === "/api/uploads/complete") return handleUploadComplete(req, res);
  if (method === "POST" && p === "/api/archive") return handleArchive(req, res);
  if (method === "GET" && p === "/api/files/cover") return handleCover(req, res, url.searchParams);
  let um = p.match(/^\/api\/releases\/([A-Za-z0-9_]+)\/audio$/);
  if (um && method === "GET") return handleAudio(req, res, um[1]);
  let m = p.match(/^\/api\/releases\/([A-Za-z0-9_]+)$/);
  if (m && method === "DELETE") return handleDeleteRelease(req, res, m[1]);
  m = p.match(/^\/api\/releases\/([A-Za-z0-9_]+)\/action$/);
  if (m && method === "POST") return handleReleaseAction(req, res, m[1]);
  return fail(res, 404, "Not found.");
}

/* ----------------------------- static files ------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};
const BLOCKED = [
  /^\/server(\/|$)/, /^\/node_modules(\/|$)/, /^\/\./, /^\/package(-lock)?\.json$/, /^\/render\.yaml$/,
  /^\/README\.md$/i, /^\/\.gitignore$/
];

function safePath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (e) { return null; }
  if (decoded.includes("\u0000")) return null;
  const target = path.resolve(ROOT, "." + decoded);
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return null;
  return target;
}
function statOrNull(p) { try { return fs.statSync(p); } catch (e) { return null; } }

function serveStatic(req, res, url) {
  const pathname = url.pathname;
  if (BLOCKED.some(function (re) { return re.test(pathname); })) return notFound(req, res);
  const target = safePath(pathname);
  if (!target) return notFound(req, res);
  let st = statOrNull(target);
  if (st && st.isDirectory()) {
    if (!pathname.endsWith("/")) {
      res.writeHead(301, { Location: pathname + "/" + url.search });
      return res.end();
    }
    const index = path.join(target, "index.html");
    st = statOrNull(index);
    if (st && st.isFile()) return sendFile(req, res, index, st, 200);
    return notFound(req, res);
  }
  if (st && st.isFile()) return sendFile(req, res, target, st, 200);
  // Clean URL without the trailing slash: /plans -> /plans/
  const asDir = path.join(target, "index.html");
  const stDir = statOrNull(asDir);
  if (stDir && stDir.isFile()) {
    res.writeHead(301, { Location: pathname + "/" + url.search });
    return res.end();
  }
  return notFound(req, res);
}

function notFound(req, res) {
  const p = path.join(ROOT, "404.html");
  const st = statOrNull(p);
  if (!st) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not found");
  }
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(p).pipe(res);
}

function sendFile(req, res, file, st, status) {
  const ext = path.extname(file).toLowerCase();
  const isHtml = ext === ".html";
  res.statusCode = status;
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.setHeader("Content-Length", st.size);
  res.setHeader("Cache-Control", isHtml ? "no-cache" : "public, max-age=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).on("error", function () { res.destroy(); }).pipe(res);
}

/* -------------------------------- server --------------------------------- */

const server = http.createServer(function (req, res) {
  const started = Date.now();
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch (e) { res.writeHead(400); return res.end("Bad request"); }
  res.on("finish", function () {
    if (url.pathname.startsWith("/api/")) console.log(req.method + " " + url.pathname + " " + res.statusCode + " " + (Date.now() - started) + "ms");
  });
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    applyCors(req, res);
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (url.pathname === "/api/uploads/put" && req.method === "PUT") {
      Promise.resolve(handleUploadPut(req, res, url.searchParams)).catch(function (err) {
        console.error("Upload error:", err && err.message || err);
        if (!res.headersSent) fail(res, 500, "Upload failed. Try again.");
      });
      return;
    }
    Promise.resolve(handleApi(req, res, url)).catch(function (err) {
      console.error("API error on " + req.method + " " + url.pathname + ":", err && err.stack || err);
      if (!res.headersSent) fail(res, 500, "Server error. Try again in a moment.");
      else try { res.end(); } catch (e) { /* ignore */ }
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
    return res.end("Method not allowed");
  }
  serveStatic(req, res, url);
});

/* --------------------------------- boot ---------------------------------- */

async function seedDemo() {
  const hash = hashPassword(DEMO_USER.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO users (id, name, legal_name, email, password_hash, plan, country, payout_method, payout_email, bio, created_at) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING",
      [DEMO_USER.id, DEMO_USER.name, DEMO_USER.legalName, DEMO_USER.email, hash, DEMO_USER.plan, DEMO_USER.country, DEMO_USER.payoutMethod, DEMO_USER.payoutEmail, DEMO_USER.bio, DEMO_USER.createdAt]
    );
    for (const rel of DEMO_RELEASES) {
      await client.query(
        "INSERT INTO releases (id, user_id, slug, status, created_at, submitted_at, live_at, taken_down_at, data) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING",
        [rel.id, rel.userId, rel.slug, rel.status, rel.createdAt, rel.submittedAt || null, rel.liveAt || null, rel.takenDownAt || null, JSON.stringify(rel)]
      );
    }
    for (const po of DEMO_PAYOUTS) {
      await client.query(
        "INSERT INTO payouts (id, user_id, date, amount, method, status, note) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING",
        [po.id, po.userId, po.date, po.amount, po.method, po.status, po.note]
      );
    }
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

async function boot() {
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(schema);
  if (SEED_DEMO) await seedDemo();
  server.listen(PORT, "0.0.0.0", function () {
    console.log("Sailboat server listening on port " + PORT + " (env: " + NODE_ENV + ", db: " + (isLocalDb(DATABASE_URL) ? "local" : "remote") + ")");
  });
}

boot().catch(function (err) {
  console.error("Could not start Sailboat:", err && err.message || err);
  process.exit(1);
});

function shutdown() {
  server.close(function () { pool.end().then(function () { process.exit(0); }, function () { process.exit(0); }); });
  setTimeout(function () { process.exit(0); }, 8000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
