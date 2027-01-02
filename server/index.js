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
const Storage = require("./storage.js");
const Archive = require("./archive.js");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL || "";
const NODE_ENV = process.env.NODE_ENV || "development";
const SESSION_DAYS = 30;
const COOKIE_NAME = "sb_session";
const MAX_BODY = 3 * 1024 * 1024; // 3 MB: enough for a 600x600 cover preview data URL
// The static site on GitHub Pages calls this API from another origin.
const SITE_URL = String(process.env.SITE_URL || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/$/, "");
const DEFAULT_CORS_ORIGINS = [
  "https://sailboat.us.ci",
  "https://www.sailboat.us.ci",
  "https://sailboat-distro.github.io",
  "https://www.sailboat-distro.github.io",
  "https://cyntron-records.github.io"
];
// These origins are always allowed, even when CORS_ORIGINS replaces the defaults.
const ALWAYS_CORS_ORIGINS = ["https://cyntron-records.github.io"];
const CORS_ORIGINS = new Set(ALWAYS_CORS_ORIGINS.concat(
  String(process.env.CORS_ORIGINS || DEFAULT_CORS_ORIGINS.join(",")).split(",")
    .map(function (o) { return o.trim(); }).filter(Boolean)
));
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

const Mail = require("./mail.js");
const Email = require("./email.js");
function publicCoverUrl(rel) {
  const key = String((rel && rel.coverKey) || "");
  if (/^covers\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key)) {
    const pub = Storage.publicUrl(key);
    if (pub) return pub;
    return SITE_URL + "/api/files/cover?key=" + encodeURIComponent(key);
  }
  const dataUrl = String((rel && rel.coverDataUrl) || "");
  return /^data:image\/(jpeg|png|webp);base64,/.test(dataUrl) ? dataUrl : "";
}
const Discord = require("./discord.js")({ pool: pool, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, siteUrl: SITE_URL });
const EmailCenter = require("./email-center.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, email: Email, siteUrl: SITE_URL, coverUrl: publicCoverUrl });
Mail.setSuppressor(function (addr) { return EmailCenter.isSuppressed(addr); });
const Plans = require("./plans.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, userFromRow: userFromRow, mail: Mail, email: Email, discord: Discord, center: EmailCenter, siteUrl: SITE_URL });
const Billing = require("./billing.js")({ pool: pool, uid: uid, round2: round2, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, userFromRow: userFromRow, plans: Plans });
const Rewards = require("./rewards.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, email: Email, center: EmailCenter, siteUrl: SITE_URL });
const EmailAdmin = require("./email-admin.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, email: Email, center: EmailCenter, siteUrl: SITE_URL });
const Admin = require("./admin.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, discord: Discord, expirePlans: Rewards.expireDuePlans, center: EmailCenter, siteUrl: SITE_URL });
const Presaves = require("./presaves.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser });
const Finance = require("./finance.js")({ pool: pool, uid: uid, round2: round2, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, discord: Discord, center: EmailCenter, siteUrl: SITE_URL, todayISO: todayISO, plans: Plans });
const Promo = require("./promo.js")({ pool: pool, uid: uid, round2: round2, readBody: readBody, sendJson: sendJson, fail: fail, sessionUser: sessionUser, mail: Mail, discord: Discord, center: EmailCenter, siteUrl: SITE_URL });
const Ingest = require("./ingest.js")({ pool: pool, uid: uid, readBody: readBody, sendJson: sendJson, fail: fail, nowISO: nowISO, uniqueSlug: uniqueSlug, saveReleaseRow: saveReleaseRow, Storage: Storage });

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

function sendJson(res, status, obj, cacheControl) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": cacheControl || "no-store",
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
    payoutDetails: row.payout_details || "",
    bio: row.bio || "",
    isStaff: !!row.is_staff,
    planExpiresAt: row.plan_expires_at ? (row.plan_expires_at instanceof Date ? row.plan_expires_at.toISOString() : String(row.plan_expires_at)) : "",
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || "")
  };
}
function payoutFromRow(row) {
  return { id: row.id, userId: row.user_id, date: row.date, amount: Number(row.amount), method: row.method, status: row.status === "processing" ? "pending" : row.status, note: row.note };
}
function releaseFromRow(row) { return row ? row.data : null; }

async function sessionUser(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const r = await pool.query(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
    [hashToken(token)]
  );
  const row = r.rows[0] || null;
  if (row && row.plan_expires_at && new Date(row.plan_expires_at).getTime() <= Date.now()) {
    await Rewards.expireDuePlans(row.id);
    const fresh = await pool.query("SELECT * FROM users WHERE id = $1", [row.id]);
    return fresh.rows[0] || null;
  }
  return row;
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
  if (!row) return sendJson(res, 200, { user: null, releases: [], payouts: [], earnings: [], planRequests: [] });
  const [rels, pays, earn, planReqs] = await Promise.all([
    pool.query("SELECT data FROM releases WHERE user_id = $1 ORDER BY created_at DESC", [row.id]),
    pool.query("SELECT id, user_id, to_char(date, 'YYYY-MM-DD') AS date, amount, method, status, note FROM payouts WHERE user_id = $1 ORDER BY date DESC, id DESC", [row.id]),
    pool.query("SELECT e.release_id, e.month, e.amount FROM release_earnings e JOIN releases r ON r.id = e.release_id WHERE r.user_id = $1", [row.id]),
    Plans.listForUser(row.id)
  ]);
  sendJson(res, 200, {
    user: userFromRow(row),
    releases: rels.rows.map(function (r) { return r.data; }),
    payouts: pays.rows.map(payoutFromRow),
    earnings: earn.rows.map(function (e) { return { releaseId: e.release_id, month: e.month, amount: Number(e.amount) || 0 }; }),
    planRequests: planReqs,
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
  const wantedPlan = CFG.plans.find(function (p) { return p.id === d.plan; });
  const paidPlan = wantedPlan && wantedPlan.price > 0 ? wantedPlan : null;
  // Paid plans are never granted for free: the account starts on Free and a
  // plan request waits for staff to confirm the payment.
  const planId = paidPlan ? "free" : (wantedPlan ? wantedPlan.id : "free");
  const country = CFG.countries.includes(d.country) ? d.country : "United States";
  const id = uid("u");
  try {
    const r = await pool.query(
      "INSERT INTO users (id, name, email, password_hash, plan, country, payout_method, payout_email) VALUES ($1, $2, $3, $4, $5, $6, 'PayPal', $3) RETURNING *",
      [id, name.slice(0, 80), email, hashPassword(password), planId, country]
    );
    await createSession(req, res, id);
    let planRequest = null;
    if (paidPlan) {
      const reqRes = await Plans.createRequest(id, paidPlan.id);
      planRequest = reqRes.request || null;
    }
    await Discord.send("New account: " + name.slice(0, 80) + " (" + email + ")" + (paidPlan ? " — asked for the " + paidPlan.name + " plan" : "") + " — " + SITE_URL + (paidPlan ? "/admin/plans/" : "/admin/accounts/"));
    await EmailCenter.sendTemplate({ key: "welcome", to: email, mode: "template", data: { name: name.slice(0, 80), email: email, plan: "Free", label: name.slice(0, 80) } });
    await EmailCenter.alert("signup", { text: "New account: " + name.slice(0, 80) + " (" + email + ")" + (paidPlan ? " — asked for the " + paidPlan.name + " plan" : ""), link: SITE_URL + (paidPlan ? "/admin/plans/" : "/admin/accounts/") });
    sendJson(res, 201, { user: userFromRow(r.rows[0]), planRequest: planRequest });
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
  let row = r.rows[0];
  if (!row) return fail(res, 401, "No account found with that email.");
  if (!verifyPassword(password, row.password_hash)) return fail(res, 401, "That password does not match.");
  if (row.plan_expires_at && new Date(row.plan_expires_at).getTime() <= Date.now()) {
    await Rewards.expireDuePlans(row.id);
    const fresh = await pool.query("SELECT * FROM users WHERE id = $1", [row.id]);
    row = fresh.rows[0] || row;
  }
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
  const payoutDetails = String(d.payoutDetails == null ? (row.payout_details || "") : d.payoutDetails).replace(/[\u0000]/g, "").trim().slice(0, 500);
  const bio = String(d.bio == null ? row.bio : d.bio).trim().slice(0, 400);
  if (name.length < 2) return fail(res, 400, "Enter your artist or label name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Enter a valid login email.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payoutEmail)) return fail(res, 400, "Enter a valid payout email.");
  try {
    const r = await pool.query(
      "UPDATE users SET name = $1, legal_name = $2, email = $3, country = $4, payout_method = $5, payout_email = $6, payout_details = $7, bio = $8 WHERE id = $9 RETURNING *",
      [name.slice(0, 80), legalName.slice(0, 80), email, country, payoutMethod, payoutEmail, payoutDetails, bio, row.id]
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
    if (existing.status !== "draft" && existing.status !== "changes_requested") return fail(res, 409, "Only drafts and releases with changes requested can be edited here.");
  }

  const status = input.status === "in_review" ? "in_review" : (existing && existing.status === "changes_requested" ? "changes_requested" : "draft");
  const doc = cleanRelease(input);
  doc.id = existing ? existing.id : uid("rel");
  doc.userId = user.id;
  doc.status = status;
  if (doc.audioKey && !doc.audioKey.startsWith("masters/" + user.id + "/")) doc.audioKey = "";
  if (doc.coverKey && !doc.coverKey.startsWith("covers/" + user.id + "/")) doc.coverKey = "";
  doc.createdAt = existing ? existing.data.createdAt : nowISO();
  doc.submittedAt = existing ? (existing.data.submittedAt || "") : "";
  doc.liveAt = "";
  doc.takenDownAt = "";
  doc.reviewNote = existing ? String(existing.data.reviewNote || "") : "";
  doc.reviewAt = existing ? String(existing.data.reviewAt || "") : "";
  // Keep origin fields from an ingested draft when the account or staff save it.
  doc.externalId = existing ? String(existing.data.externalId || "") : "";
  doc.audioUrl = existing ? String(existing.data.audioUrl || "") : "";
  doc.distributor = existing ? String(existing.data.distributor || "") : "";
  doc.notes = existing ? String(existing.data.notes || "") : "";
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
      await Rewards.sendLimitNudge(userRow, check.errors);
      const message = check.errors.map(function (e) { return e.message; }).join(" ");
      return fail(res, 422, message, { errors: check.errors });
    }
    if (!doc.upc) doc.upc = newUPC();
    if (!doc.isrc) doc.isrc = newISRC();
    doc.submittedAt = nowISO();
    doc.reviewNote = "";
    doc.reviewAt = "";
  }

  await saveReleaseRow(doc);
  if (status === "in_review") {
    await Discord.send("Release submitted: \"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "Artist") + " (" + user.name + ") — " + SITE_URL + "/admin/release/?id=" + encodeURIComponent(doc.id));
    await EmailCenter.sendTemplate({
      key: "release_submitted", to: user.email, mode: "template",
      data: { name: user.name || "", email: user.email, plan: user.plan || "free", label: user.name || "", release_title: doc.title || "Untitled", artist: doc.artist || "", release_date: doc.releaseDate || "", release_id: doc.id }
    });
    await EmailCenter.alert("release_submitted", { text: "\"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "Artist") + " from " + (user.name || user.email) + " was submitted for review.", link: SITE_URL + "/admin/release/?id=" + encodeURIComponent(doc.id) });
  }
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
    // Review decisions belong to staff. Artists see the result on their release page.
    return fail(res, 403, "Staff review their releases. You get an email and a status update as soon as it is approved or needs changes.");
  } else if (action === "takedown") {
    if (row.status !== "live" && row.status !== "approved") return fail(res, 409, "Only live releases can be taken down.");
    doc.status = "taken_down";
    doc.takenDownAt = now;
  } else if (action === "relist") {
    if (row.status !== "taken_down") return fail(res, 409, "Only taken-down releases can be relisted.");
    // A relist goes back to review so staff can deliver it again.
    doc.status = "in_review";
    doc.takenDownAt = "";
    doc.submittedAt = now;
  } else {
    return fail(res, 400, "Unknown action.");
  }
  await saveReleaseRow(doc);
  if (action === "takedown") {
    await Discord.send("Takedown requested: \"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "Artist") + " (" + (userRow.name || userRow.email) + ") — " + SITE_URL + "/admin/release/?id=" + encodeURIComponent(doc.id));
    await Mail.send({
      to: userRow.email,
      subject: "Takedown started for your release",
      text: "Hi " + (userRow.name || "there") + ",\n\n" +
        "Your release \"" + (doc.title || "Untitled") + "\" is marked as taken down. The sailboat team removes it from the stores you selected.\n\n" +
        "You can relist it later from the release page in your dashboard.\n\nsailboat"
    });
  } else if (action === "relist") {
    await Discord.send("Relist requested: \"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "Artist") + " — " + SITE_URL + "/admin/release/?id=" + encodeURIComponent(doc.id));
    await Mail.send({
      to: userRow.email,
      subject: "Your relist request is in review",
      text: "Hi " + (userRow.name || "there") + ",\n\n" +
        "Your request to relist \"" + (doc.title || "Untitled") + "\" was sent to review. The sailboat team will deliver it to your stores again.\n\n" +
        "sailboat"
    });
  }
  sendJson(res, 200, { release: doc });
}

async function handlePublicRelease(req, res, query) {
  const slug = String(query.get("slug") || "");
  if (!slug) return sendJson(res, 200, { release: null });
  const r = await pool.query("SELECT id, data FROM releases WHERE slug = $1", [slug]);
  const rel = r.rows[0] && r.rows[0].data;
  if (!rel || rel.status === "draft" || rel.status === "changes_requested") return sendJson(res, 200, { release: null });
  const pc = await pool.query("SELECT count(*)::int AS n FROM presaves WHERE release_id = $1", [r.rows[0].id]);
  const presaveCount = Number(pc.rows[0] && pc.rows[0].n) || 0;
  sendJson(res, 200, {
    presaveCount: presaveCount,
    release: {
      slug: rel.slug, artist: rel.artist, title: rel.title, featuring: rel.featuring, genre: rel.genre,
      releaseDate: rel.releaseDate, status: rel.status, explicit: rel.explicit, lyrics: rel.lyrics,
      stores: rel.stores, cover: rel.cover, coverDataUrl: rel.coverDataUrl, coverKey: rel.coverKey || "", tracks: rel.tracks
    }
  });
}

/* --------------------------- public catalogue ---------------------------- */

// Public read-only routes for other sites (for example https://cyntron-records.github.io).
// No cookie and no login. Responses are cached for about 60 seconds in memory and in HTTP headers.
const PUBLIC_CACHE_MS = 60 * 1000;
const PUBLIC_CACHE_MAX = 200;
const PUBLIC_CACHE_CONTROL = "public, max-age=60";
const publicCache = new Map();

function publicCacheGet(key) {
  const hit = publicCache.get(key);
  if (hit && Date.now() - hit.at < PUBLIC_CACHE_MS) return hit.body;
  if (hit) publicCache.delete(key);
  return null;
}
function publicCachePut(key, body) {
  if (publicCache.size >= PUBLIC_CACHE_MAX) publicCache.clear();
  publicCache.set(key, { at: Date.now(), body: body });
}
function requestBaseUrl(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() || (req.socket && req.socket.encrypted ? "https" : "http");
  const host = String(req.headers.host || "").trim();
  return host ? proto + "://" + host : "";
}
function catalogueCoverUrl(req, rel) {
  const key = String(rel.coverKey || "");
  if (/^covers\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key)) {
    const pub = Storage.publicUrl(key);
    if (pub) return pub;
    const base = requestBaseUrl(req);
    if (base) return base + "/api/files/cover?key=" + encodeURIComponent(key);
  }
  const dataUrl = String(rel.coverDataUrl || "");
  if (/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) return dataUrl;
  return "";
}
function smartLinkFor(slug) {
  return SITE_URL + "/listen/?r=" + encodeURIComponent(String(slug || ""));
}
// Label name shown on the release: read from the label line, or from the plan rule.
function labelNameOf(rel, userPlan) {
  const line = String(rel.labelLine || "").replace(/[\u2117\u00a9]/g, " ").replace(/\b(?:19|20)\d{2}\b/g, " ").replace(/\s+/g, " ").trim();
  if (line) return line;
  return Rules.planLabelName(Rules.planFor(CFG, { plan: userPlan || "free" }), rel.artist || "Artist");
}
// Tracks: title, plus duration and isrc only when they are stored.
function publicTracks(rel) {
  const raw = Array.isArray(rel.tracks) ? rel.tracks : [];
  const list = raw.length ? raw : (rel.title ? [rel.title] : []);
  const single = list.length === 1;
  return list.map(function (t) {
    if (t && typeof t === "object") {
      const out = { title: String(t.title || t.name || "").slice(0, 200) };
      const dur = t.duration != null ? t.duration : (t.length != null ? t.length : null);
      if (dur != null && String(dur).trim() !== "") out.duration = dur;
      const isrc = String(t.isrc || "").trim();
      if (isrc) out.isrc = isrc;
      return out;
    }
    const out = { title: String(t || "").slice(0, 200) };
    if (single && rel.isrc) out.isrc = String(rel.isrc);
    return out;
  });
}
function catalogueItem(req, rel, userPlan) {
  return {
    id: rel.id,
    slug: rel.slug,
    title: rel.title || "",
    artist: rel.artist || "",
    label: labelNameOf(rel, userPlan),
    genre: rel.genre || "",
    releaseDate: rel.releaseDate || "",
    coverUrl: catalogueCoverUrl(req, rel),
    smartLink: smartLinkFor(rel.slug),
    storesCount: Array.isArray(rel.stores) ? rel.stores.length : 0,
    trackCount: publicTracks(rel).length
  };
}
async function liveReleaseRows() {
  const r = await pool.query(
    "SELECT r.data, u.plan AS user_plan FROM releases r LEFT JOIN users u ON u.id = r.user_id " +
    "WHERE r.status = 'live' ORDER BY (r.data->>'releaseDate') DESC NULLS LAST, r.created_at DESC"
  );
  return r.rows;
}
async function handlePublicCatalogue(req, res, query) {
  const base = requestBaseUrl(req);
  const artist = String(query.get("artist") || "").trim().toLowerCase();
  const cacheKey = "catalogue|" + base + "|" + artist;
  let body = publicCacheGet(cacheKey);
  if (!body) {
    const rows = await liveReleaseRows();
    const all = rows.map(function (row) { return catalogueItem(req, row.data || {}, row.user_plan); });
    const filtered = artist ? all.filter(function (x) { return String(x.artist || "").toLowerCase() === artist; }) : all;
    body = { total: filtered.length, releases: filtered };
    publicCachePut(cacheKey, body);
  }
  let limit = parseInt(query.get("limit"), 10);
  if (!isFinite(limit) || limit < 1) limit = 50;
  if (limit > 100) limit = 100;
  let offset = parseInt(query.get("offset"), 10);
  if (!isFinite(offset) || offset < 0) offset = 0;
  const list = Array.isArray(body.releases) ? body.releases : [];
  sendJson(res, 200, {
    total: Number(body.total) || list.length,
    limit: limit,
    offset: offset,
    releases: list.slice(offset, offset + limit)
  }, PUBLIC_CACHE_CONTROL);
}
async function handlePublicCatalogueItem(req, res, rawSlug) {
  let slug = "";
  try { slug = decodeURIComponent(rawSlug); } catch (e) { slug = ""; }
  const cacheKey = "release|" + requestBaseUrl(req) + "|" + slug;
  if (!slug) return sendJson(res, 404, { error: "Release not found." });
  let body = publicCacheGet(cacheKey);
  if (!body) {
    const r = await pool.query(
      "SELECT r.status, r.data, u.plan AS user_plan FROM releases r LEFT JOIN users u ON u.id = r.user_id WHERE r.slug = $1 LIMIT 1",
      [slug]
    );
    const row = r.rows[0];
    if (!row || row.status !== "live") return sendJson(res, 404, { error: "Release not found." });
    const rel = row.data || {};
    const credits = (Array.isArray(rel.splits) ? rel.splits : []).map(function (s) {
      return {
        name: String((s && s.name) || "").slice(0, 120),
        role: String((s && s.role) || "Collaborator").slice(0, 80),
        percent: Number(s && s.percent) || 0
      };
    });
    body = {
      release: {
        id: rel.id,
        slug: rel.slug,
        title: rel.title || "",
        artist: rel.artist || "",
        featuring: rel.featuring || "",
        label: labelNameOf(rel, row.user_plan),
        genre: rel.genre || "",
        releaseDate: rel.releaseDate || "",
        explicit: !!rel.explicit,
        isrc: rel.isrc || "",
        coverUrl: catalogueCoverUrl(req, rel),
        smartLink: smartLinkFor(rel.slug),
        tracks: publicTracks(rel),
        credits: credits
      }
    };
    publicCachePut(cacheKey, body);
  }
  sendJson(res, 200, body, PUBLIC_CACHE_CONTROL);
}
async function handlePublicPlans(req, res) {
  let body = publicCacheGet("plans");
  if (!body) {
    body = {
      currency: CFG.currency,
      plans: CFG.plans.map(function (p) {
        return {
          id: p.id,
          name: p.name,
          price: p.price,
          royaltyShare: p.keep,
          trackLimit: p.maxTracks == null ? null : p.maxTracks,
          releaseLimit: p.releaseLimit == null ? null : p.releaseLimit,
          releaseWindowDays: p.releaseWindowDays == null ? null : Number(p.releaseWindowDays),
          artistLimit: p.artists == null ? null : p.artists,
          releaseLeadDays: p.releaseLeadDays == null ? 0 : Number(p.releaseLeadDays),
          features: Array.isArray(p.highlights) ? p.highlights.slice() : []
        };
      })
    };
    publicCachePut("plans", body);
  }
  sendJson(res, 200, body, PUBLIC_CACHE_CONTROL);
}
async function handlePublicStats(req, res) {
  let body = publicCacheGet("stats");
  if (!body) {
    const r = await pool.query(
      "SELECT count(*)::int AS live_releases, " +
      "(count(DISTINCT lower(btrim(r.data->>'artist'))) FILTER (WHERE COALESCE(btrim(r.data->>'artist'), '') <> ''))::int AS artists " +
      "FROM releases r WHERE r.status = 'live'"
    );
    const row = r.rows[0] || {};
    body = {
      liveReleases: Number(row.live_releases) || 0,
      artists: Number(row.artists) || 0,
      stores: CFG.stores.length
    };
    publicCachePut("stats", body);
  }
  sendJson(res, 200, body, PUBLIC_CACHE_CONTROL);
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
  if (await Ingest.handle(req, res, p, method)) return;
  if (method === "GET" && p === "/api/bootstrap") return handleBootstrap(req, res);
  if (await Plans.handle(req, res, p, method)) return;
  if (method === "POST" && p === "/api/auth/signup") return handleSignup(req, res);
  if (method === "POST" && p === "/api/auth/login") return handleLogin(req, res);
  if (method === "POST" && p === "/api/auth/logout") return handleLogout(req, res);
  if (method === "PATCH" && p === "/api/profile") return handleProfile(req, res);
  if (method === "POST" && p === "/api/releases") return handleSaveRelease(req, res);
  if (await Finance.handle(req, res, p, method)) return;
  if (await Presaves.handle(req, res, p, method)) return;
  if (await Promo.handle(req, res, p, method)) return;
  if (await Discord.handle(req, res, p, method)) return;
  if (await Billing.handle(req, res, p, method)) return;
  if (await Rewards.handle(req, res, p, method)) return;
  if (await EmailCenter.handle(req, res, p, method, url)) return;
  if (await EmailAdmin.handle(req, res, p, method)) return;
  if (await Admin.handle(req, res, p, method)) return;
  if (method === "GET" && p === "/api/public/release") return handlePublicRelease(req, res, url.searchParams);
  if (method === "GET" && p === "/api/public/catalogue") return handlePublicCatalogue(req, res, url.searchParams);
  if (method === "GET" && p === "/api/public/plans") return handlePublicPlans(req, res);
  if (method === "GET" && p === "/api/public/stats") return handlePublicStats(req, res);
  let pubm = p.match(/^\/api\/public\/catalogue\/([^\/]+)$/);
  if (pubm && method === "GET") return handlePublicCatalogueItem(req, res, pubm[1]);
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

// Safe cleanup for databases that still hold the old sample artist and sample data.
// The demo account (u_demo / demo@sailboat.fm) is removed when it exists; real
// accounts such as Tide & Ember are never touched. Safe to run on every boot.
async function cleanupDemoData() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const delEarn = await client.query("DELETE FROM release_earnings WHERE updated_by_email = 'demo@sailboat.fm' OR updated_by = 'Demo data'");
    const delUsers = await client.query("DELETE FROM users WHERE id = 'u_demo' OR lower(email) = 'demo@sailboat.fm' RETURNING id");
    const delRels = await client.query("DELETE FROM releases WHERE id IN ('rel_night_ferry','rel_salt_static','rel_old_signal','rel_harbor_lights','rel_lantern_tape','rel_signal_draft') OR user_id = 'u_demo'");
    await client.query("COMMIT");
    const removed = (delUsers.rowCount || 0) + (delRels.rowCount || 0) + (delEarn.rowCount || 0);
    if (removed) console.log("[cleanup] removed old sample rows: " + delUsers.rowCount + " account(s), " + delRels.rowCount + " release(s), " + delEarn.rowCount + " earnings row(s)");
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("[cleanup] skipped:", e && e.message || e);
  } finally {
    client.release();
  }
}

async function boot() {
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(schema);
  await cleanupDemoData();
  EmailCenter.startTicker();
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
