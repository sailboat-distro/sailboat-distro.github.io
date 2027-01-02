/* Sailboat — staff admin routes: releases, store delivery, notes, history and accounts. */
"use strict";
const CFG = require("../assets/js/config.js");

module.exports = function createAdmin(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const discord = deps.discord;
  const expirePlans = deps.expirePlans || function () { return Promise.resolve(0); };
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "").replace(/\/$/, "");

// Real release lifecycle: draft -> in_review -> approved / changes_requested -> live -> takedown.
const ADMIN_STATUSES = ["draft", "in_review", "approved", "changes_requested", "live", "takedown"];
const ADMIN_STATUS_LABELS = { draft: "Draft", in_review: "In review", approved: "Approved", changes_requested: "Changes requested", live: "Live", takedown: "Takedown", submitted: "Submitted", delivered: "Delivered", rejected: "Rejected" };
const STORE_STATUSES = ["pending", "delivered", "failed"];
const RELEASE_STATUS_FOR = { draft: "draft", in_review: "in_review", approved: "approved", changes_requested: "changes_requested", live: "live", takedown: "taken_down" };

function isoOrEmpty(v) {
  if (!v) return "";
  return v instanceof Date ? v.toISOString() : String(v);
}
function baseAdminStatus(releaseStatus) {
  if (releaseStatus === "in_review") return "in_review";
  if (releaseStatus === "approved") return "approved";
  if (releaseStatus === "changes_requested") return "changes_requested";
  if (releaseStatus === "live") return "live";
  if (releaseStatus === "taken_down") return "takedown";
  return "draft";
}
function effectiveAdminStatus(releaseStatus, override) {
  return ADMIN_STATUSES.indexOf(override) !== -1 ? override : baseAdminStatus(releaseStatus);
}
function releaseFormat(data) {
  const f = String((data && data.audioFormat) || "").toLowerCase();
  if (f) return f.toUpperCase();
  const m = String((data && data.audioName) || "").match(/\.([A-Za-z0-9]+)$/);
  return m ? m[1].toUpperCase() : "—";
}
function adminLabelName(data, planId) {
  const plan = CFG.plans.find(function (p) { return p.id === planId; });
  const line = String((data && data.labelLine) || "").trim();
  let name = line
    ? line.replace(/^[\u2117\u00a9]\s*/, "").replace(/^\d{4}\s*/, "").replace(/\.\s*All rights reserved\.?$/i, "").trim()
    : "";
  if (!name) name = plan ? (plan.customLabel ? String((data && data.artist) || "") : plan.labelName) : "";
  return name || "sailboat";
}
function adminReleaseSummary(row) {
  const data = row.data || {};
  const tracks = Array.isArray(data.tracks) ? data.tracks : [];
  return {
    id: row.id,
    slug: row.slug || "",
    title: data.title || "Untitled",
    artist: data.artist || "",
    accountId: row.user_id,
    accountName: row.account_name || "",
    accountEmail: row.account_email || "",
    plan: row.account_plan || "free",
    format: releaseFormat(data),
    trackCount: tracks.length || (data.title ? 1 : 0),
    labelName: adminLabelName(data, row.account_plan),
    releaseDate: data.releaseDate || "",
    status: effectiveAdminStatus(row.status, row.admin_status),
    baseStatus: row.status,
    createdAt: isoOrEmpty(row.created_at),
    submittedAt: isoOrEmpty(row.submitted_at),
    liveAt: isoOrEmpty(row.live_at),
    updatedAt: isoOrEmpty(row.admin_updated_at),
    distributor: String(data.distributor || ""),
    externalId: String(data.externalId || "")
  };
}
async function staffUser(req) {
  const row = await sessionUser(req);
  if (!row || !row.is_staff) return null;
  return row;
}
async function logAdmin(releaseId, actor, action, detail) {
  await pool.query(
    "INSERT INTO admin_history (id, release_id, actor_id, actor_name, actor_email, action, detail) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [uid("ev"), releaseId, actor.id, actor.name || "", actor.email || "", action, String(detail || "").slice(0, 500)]
  );
}

async function handleAdminReleases(req, res) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const r = await pool.query(
    "SELECT r.id, r.user_id, r.slug, r.status, r.created_at, r.submitted_at, r.live_at, r.data, " +
    "u.name AS account_name, u.email AS account_email, u.plan AS account_plan, ra.status AS admin_status, ra.updated_at AS admin_updated_at " +
    "FROM releases r JOIN users u ON u.id = r.user_id LEFT JOIN release_admin ra ON ra.release_id = r.id " +
    "ORDER BY r.created_at DESC, r.id DESC"
  );
  sendJson(res, 200, { releases: r.rows.map(adminReleaseSummary), statuses: ADMIN_STATUSES });
}

async function handleAdminReleaseGet(req, res, id) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const r = await pool.query(
    "SELECT r.*, u.name AS account_name, u.email AS account_email, u.plan AS account_plan, u.is_staff AS account_staff, " +
    "ra.status AS admin_status, ra.notes AS admin_notes, ra.updated_at AS admin_updated_at " +
    "FROM releases r JOIN users u ON u.id = r.user_id LEFT JOIN release_admin ra ON ra.release_id = r.id WHERE r.id = $1",
    [id]
  );
  const row = r.rows[0];
  if (!row) return fail(res, 404, "Release not found.");
  const data = row.data || {};
  const effective = effectiveAdminStatus(row.status, row.admin_status);
  const releaseStatus = row.status;
  const [deliv, hist, pre] = await Promise.all([
    pool.query("SELECT store, status, updated_by, updated_at FROM release_store_delivery WHERE release_id = $1", [id]),
    pool.query("SELECT * FROM admin_history WHERE release_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100", [id]),
    pool.query("SELECT count(*)::int AS n FROM presaves WHERE release_id = $1", [id])
  ]);
  const presaveCount = Number(pre.rows[0] && pre.rows[0].n) || 0;
  const storeNames = Array.isArray(data.stores) ? data.stores : [];
  const defaultStoreStatus = (effective === "live" || effective === "delivered") ? "delivered" : "pending";
  const stores = storeNames.map(function (name) {
    const rec = deliv.rows.find(function (d) { return d.store === name; });
    const status = rec && STORE_STATUSES.indexOf(rec.status) !== -1 ? rec.status : defaultStoreStatus;
    return { name: name, status: status, updatedBy: rec ? (rec.updated_by || "") : "", updatedAt: rec ? isoOrEmpty(rec.updated_at) : "" };
  });
  const labelName = adminLabelName(data, row.account_plan);
  const tracks = Array.isArray(data.tracks) ? data.tracks : [];
  sendJson(res, 200, {
    release: data,
    releaseStatus: releaseStatus,
    account: { id: row.user_id, name: row.account_name || "", email: row.account_email || "", plan: row.account_plan || "free", isStaff: !!row.account_staff },
    admin: {
      status: effective,
      statusOverride: ADMIN_STATUSES.indexOf(row.admin_status) !== -1 ? row.admin_status : "",
      notes: row.admin_notes || "",
      updatedAt: isoOrEmpty(row.admin_updated_at),
      labelName: labelName,
      format: releaseFormat(data),
      trackCount: tracks.length || (data.title ? 1 : 0),
      youtubeCredit: "Provided to YouTube by " + labelName,
      stores: stores,
      presaveCount: presaveCount,
      history: hist.rows.map(function (h) {
        return { id: h.id, actorName: h.actor_name || "", actorEmail: h.actor_email || "", action: h.action, detail: h.detail || "", createdAt: isoOrEmpty(h.created_at) };
      })
    }
  });
}

async function handleAdminReleaseStatus(req, res, id) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const status = String(body.data.status || "");
  if (ADMIN_STATUSES.indexOf(status) === -1) return fail(res, 400, "Unknown status.");
  const r = await pool.query("SELECT r.status AS base_status, ra.status AS admin_status, r.data, u.email AS owner_email, u.name AS owner_name FROM releases r JOIN users u ON u.id = r.user_id LEFT JOIN release_admin ra ON ra.release_id = r.id WHERE r.id = $1", [id]);
  if (!r.rows.length) return fail(res, 404, "Release not found.");
  const prev = effectiveAdminStatus(r.rows[0].base_status, r.rows[0].admin_status);
  if (prev === status) return sendJson(res, 200, { ok: true, status: status, unchanged: true });
  const now = new Date().toISOString();
  const doc = Object.assign({}, r.rows[0].data || {});
  const releaseStatus = RELEASE_STATUS_FOR[status] || "draft";
  const note = String((body.data || {}).note == null ? "" : body.data.note).replace(/\u0000/g, "").trim().slice(0, 1000);
  doc.status = releaseStatus;
  if (status === "live" && !doc.liveAt) doc.liveAt = now;
  if (status === "takedown") doc.takenDownAt = now;
  if (status === "changes_requested") {
    doc.reviewNote = note || "Please check the release details and submit it again.";
    doc.reviewAt = now;
  } else if (status === "in_review") {
    doc.reviewNote = "";
    doc.reviewAt = "";
  }
  await pool.query(
    "UPDATE releases SET status = $1, live_at = $2, taken_down_at = $3, data = $4 WHERE id = $5",
    [releaseStatus, doc.liveAt || null, doc.takenDownAt || null, JSON.stringify(doc), id]
  );
  await pool.query(
    "INSERT INTO release_admin (release_id, status, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, now()) " +
    "ON CONFLICT (release_id) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
    [id, status, actor.name || actor.email, actor.email]
  );
  await logAdmin(id, actor, "Status changed", (ADMIN_STATUS_LABELS[prev] || prev) + " → " + (ADMIN_STATUS_LABELS[status] || status) + (note && status === "changes_requested" ? " · " + note : ""));
  if (discord && (status === "approved" || status === "live" || status === "changes_requested" || status === "takedown")) {
    await discord.send("Release " + (ADMIN_STATUS_LABELS[status] || status).toLowerCase() + ": \"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "Artist") + " — " + siteUrl + "/admin/release/?id=" + encodeURIComponent(id));
  }
  const notice = {
    approved: { subject: "Your release was approved", line: "was approved. The sailboat team is preparing it for delivery to your stores." },
    live: { subject: "Your release is live", line: "is now live. The sailboat team has delivered it to your selected stores." },
    changes_requested: { subject: "Changes requested for your release", line: "needs a few changes before it can be approved.\n\nReview note:\n" + doc.reviewNote + "\n\nOpen the release page in your dashboard, edit the details and submit it again." },
    takedown: { subject: "Your release was taken down", line: "was taken down. The sailboat team removes it from the stores you selected." }
  }[status];
  if (notice && r.rows[0].owner_email) {
    await mail.send({
      to: r.rows[0].owner_email,
      subject: notice.subject,
      text: "Hi " + (r.rows[0].owner_name || "there") + ",\n\n" +
        "Your release \"" + (doc.title || "Untitled") + "\" by " + (doc.artist || "") + " " + notice.line + "\n" +
        "Release date: " + (doc.releaseDate || "") + "\n\n" +
        "You can see the release on its page in your sailboat dashboard.\n\nsailboat"
    });
  }
  sendJson(res, 200, { ok: true, status: status, releaseStatus: releaseStatus, reviewNote: doc.reviewNote || "" });
}

async function handleAdminReleaseStore(req, res, id) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const store = String(body.data.store || "");
  const status = String(body.data.status || "");
  if (STORE_STATUSES.indexOf(status) === -1) return fail(res, 400, "Unknown delivery status.");
  const r = await pool.query("SELECT data FROM releases WHERE id = $1", [id]);
  if (!r.rows.length) return fail(res, 404, "Release not found.");
  const data = r.rows[0].data || {};
  const names = Array.isArray(data.stores) ? data.stores : [];
  if (names.indexOf(store) === -1) return fail(res, 400, "That store is not on this release.");
  const prevRow = await pool.query("SELECT status FROM release_store_delivery WHERE release_id = $1 AND store = $2", [id, store]);
  const prev = prevRow.rows.length ? prevRow.rows[0].status : "";
  if (prev === status) return sendJson(res, 200, { ok: true, store: store, status: status, unchanged: true });
  await pool.query(
    "INSERT INTO release_store_delivery (release_id, store, status, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, $5, now()) " +
    "ON CONFLICT (release_id, store) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
    [id, store, status, actor.name || actor.email, actor.email]
  );
  await logAdmin(id, actor, "Store delivery", store + ": " + (prev || "pending") + " → " + status);
  sendJson(res, 200, { ok: true, store: store, status: status });
}

async function handleAdminReleaseNotes(req, res, id) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const notes = String(body.data.notes == null ? "" : body.data.notes).replace(/\u0000/g, "").trim().slice(0, 10000);
  const exists = await pool.query("SELECT id FROM releases WHERE id = $1", [id]);
  if (!exists.rows.length) return fail(res, 404, "Release not found.");
  const r = await pool.query("SELECT notes FROM release_admin WHERE release_id = $1", [id]);
  const prev = r.rows.length ? r.rows[0].notes : "";
  if (prev === notes) return sendJson(res, 200, { ok: true, notes: notes, unchanged: true });
  await pool.query(
    "INSERT INTO release_admin (release_id, notes, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, now()) " +
    "ON CONFLICT (release_id) DO UPDATE SET notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
    [id, notes, actor.name || actor.email, actor.email]
  );
  await logAdmin(id, actor, "Notes saved", notes ? "Internal notes updated." : "Internal notes cleared.");
  sendJson(res, 200, { ok: true, notes: notes });
}

async function handleAdminAccounts(req, res) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  await expirePlans();
  const [users, rels, rewards] = await Promise.all([
    pool.query("SELECT id, name, email, plan, is_staff, created_at, plan_expires_at FROM users ORDER BY created_at DESC, id DESC"),
    pool.query("SELECT user_id, data FROM releases"),
    pool.query("SELECT * FROM account_rewards WHERE status = 'active' ORDER BY created_at DESC, id DESC")
  ]);
  const byUser = {};
  rels.rows.forEach(function (row) {
    if (!byUser[row.user_id]) byUser[row.user_id] = { releases: 0, artists: {} };
    byUser[row.user_id].releases += 1;
    const artist = String((row.data && row.data.artist) || "").trim();
    if (artist) byUser[row.user_id].artists[artist.toLowerCase()] = true;
  });
  const rewardByUser = {};
  rewards.rows.forEach(function (r) {
    if (rewardByUser[r.user_id]) return;
    const plan = CFG.plans.find(function (p) { return p.id === r.plan; });
    rewardByUser[r.user_id] = {
      id: r.id, type: r.type, plan: r.plan || "", planName: plan ? plan.name : (r.plan || ""),
      expiresAt: isoOrEmpty(r.expires_at), code: r.discount_code || "", note: r.note || "", createdAt: isoOrEmpty(r.created_at)
    };
  });
  sendJson(res, 200, {
    accounts: users.rows.map(function (u) {
      const agg = byUser[u.id] || { releases: 0, artists: {} };
      return {
        id: u.id, name: u.name, email: u.email, plan: u.plan, isStaff: !!u.is_staff,
        joinedAt: isoOrEmpty(u.created_at), releaseCount: agg.releases, artistCount: Object.keys(agg.artists).length,
        planExpiresAt: isoOrEmpty(u.plan_expires_at), reward: rewardByUser[u.id] || null
      };
    })
  });
}

async function handleAdminAccountStaff(req, res, id) {
  const actor = await staffUser(req);
  if (!actor) return fail(res, 403, "Staff only.");
  const body = await readBody(req);
  if (body.error) return fail(res, body.status, body.error);
  const want = !!body.data.isStaff;
  if (id === actor.id && !want) return fail(res, 409, "You cannot remove your own staff access.");
  const r = await pool.query("UPDATE users SET is_staff = $1 WHERE id = $2 RETURNING id, name, email, plan, is_staff, created_at", [want, id]);
  if (!r.rows.length) return fail(res, 404, "Account not found.");
  const u = r.rows[0];
  sendJson(res, 200, { account: { id: u.id, name: u.name, email: u.email, plan: u.plan, isStaff: !!u.is_staff, joinedAt: isoOrEmpty(u.created_at) } });
}

  async function handle(req, res, p, method) {
    if (p.indexOf("/api/admin/") !== 0) return false;
    if (method === "GET" && p === "/api/admin/releases") { await handleAdminReleases(req, res); return true; }
    if (method === "GET" && p === "/api/admin/accounts") { await handleAdminAccounts(req, res); return true; }
    let am = p.match(/^\/api\/admin\/releases\/([A-Za-z0-9_]+)$/);
    if (am && method === "GET") { await handleAdminReleaseGet(req, res, am[1]); return true; }
    am = p.match(/^\/api\/admin\/releases\/([A-Za-z0-9_]+)\/status$/);
    if (am && method === "POST") { await handleAdminReleaseStatus(req, res, am[1]); return true; }
    am = p.match(/^\/api\/admin\/releases\/([A-Za-z0-9_]+)\/store$/);
    if (am && method === "POST") { await handleAdminReleaseStore(req, res, am[1]); return true; }
    am = p.match(/^\/api\/admin\/releases\/([A-Za-z0-9_]+)\/notes$/);
    if (am && method === "POST") { await handleAdminReleaseNotes(req, res, am[1]); return true; }
    am = p.match(/^\/api\/admin\/accounts\/([A-Za-z0-9_]+)\/staff$/);
    if (am && method === "POST") { await handleAdminAccountStaff(req, res, am[1]); return true; }
    return false;
  }

  return { handle: handle, statuses: ADMIN_STATUSES };
};
