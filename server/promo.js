/* Sailboat — promo requests.
 * Artist: POST /api/releases/:id/promo { type, note, budget }
 * Staff:  GET /api/admin/promo, POST /api/admin/promo/:id { status, staffNote }
 * A new request emails every staff account and sends a Discord alert.
 */
"use strict";

module.exports = function createPromo(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const round2 = deps.round2;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const discord = deps.discord;
  const center = deps.center;
  const siteUrl = String(deps.siteUrl || "").replace(/\/$/, "");

  const TYPES = ["playlist pitch", "sped-up edit", "cover artwork", "other"];
  const TYPE_LABELS = { "playlist pitch": "Playlist pitch", "sped-up edit": "Sped-up edit", "cover artwork": "Cover artwork", "other": "Other" };
  const STATUSES = ["new", "in_progress", "done", "rejected"];
  const STATUS_LABELS = { new: "New", in_progress: "In progress", done: "Done", rejected: "Rejected" };

  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }

  function iso(v) { return v instanceof Date ? v.toISOString() : String(v || ""); }

  function out(row) {
    return {
      id: row.id,
      userId: row.user_id,
      accountName: row.account_name || "",
      accountEmail: row.account_email || "",
      releaseId: row.release_id || "",
      releaseTitle: (row.release_data && row.release_data.title) || "",
      type: row.type,
      typeLabel: TYPE_LABELS[row.type] || row.type,
      note: row.note || "",
      budget: Number(row.budget) || 0,
      status: row.status,
      staffNote: row.staff_note || "",
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      updatedBy: row.updated_by || ""
    };
  }

  function requestQuery(where) {
    return "SELECT p.*, u.name AS account_name, u.email AS account_email, r.data AS release_data " +
      "FROM promo_requests p JOIN users u ON u.id = p.user_id LEFT JOIN releases r ON r.id = p.release_id " + (where || "");
  }

  async function handleCreate(req, res, releaseId) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const rel = await pool.query("SELECT id, user_id, data FROM releases WHERE id = $1", [releaseId]);
    if (!rel.rows.length || rel.rows[0].user_id !== user.id) return fail(res, 404, "Release not found.");
    const type = String(d.type || "").trim().toLowerCase();
    if (TYPES.indexOf(type) === -1) return fail(res, 400, "Choose what you want: playlist pitch, sped-up edit, cover artwork or other.");
    const note = String(d.note == null ? "" : d.note).replace(/\u0000/g, "").trim().slice(0, 2000);
    const rawBudget = d.budget === "" || d.budget == null ? 0 : Number(d.budget);
    if (!isFinite(rawBudget) || rawBudget < 0 || rawBudget > 10000000) return fail(res, 400, "Enter a budget of 0 or more.");
    const budget = round2(rawBudget);
    const id = uid("pr");
    await pool.query(
      "INSERT INTO promo_requests (id, user_id, release_id, type, note, budget, status) VALUES ($1, $2, $3, $4, $5, $6, 'new')",
      [id, user.id, releaseId, type, note, budget]
    );
    const r = await pool.query(requestQuery("WHERE p.id = $1"), [id]);
    const rec = out(r.rows[0]);
    await notifyTeam(rec, user);
    if (center) await center.alert("promo_request", { text: "New promo request: " + rec.typeLabel + " for \"" + (rec.releaseTitle || "Untitled") + "\" by " + (user.name || "Artist") + " (" + (user.email || "") + "), budget $" + rec.budget.toFixed(2) + ".", link: linkWithRelease(siteUrl + "/admin/promo/", rec.releaseId) });
    sendJson(res, 201, { ok: true, request: rec });
  }

  function linkWithRelease(base, releaseId) { return releaseId ? base + "?release=" + encodeURIComponent(releaseId) : base; }

  async function notifyTeam(rec, user) {
    try {
      const link = siteUrl + "/admin/promo/";
      const relLink = rec.releaseId ? siteUrl + "/admin/release/?id=" + encodeURIComponent(rec.releaseId) : "";
      const budgetText = "$" + rec.budget.toFixed(2);
      const summary = "New promo request: " + rec.typeLabel + " for \"" + (rec.releaseTitle || "Untitled") + "\" by " +
        (user.name || "Artist") + " (" + (user.email || "") + "), budget " + budgetText;
      if (discord) {
        await discord.send(summary + (relLink ? " — " + relLink : "") + " — " + link);
      }
      const staff = await pool.query("SELECT name, email FROM users WHERE is_staff = true ORDER BY created_at ASC LIMIT 20");
      const text = "Hi team,\n\n" +
        "A new promo request arrived on sailboat.\n\n" +
        "Release: " + (rec.releaseTitle || "Untitled") + (rec.releaseId ? " (" + rec.releaseId + ")" : "") + "\n" +
        "Account: " + (user.name || "") + " <" + (user.email || "") + ">\n" +
        "Type: " + rec.typeLabel + "\n" +
        "Budget: " + budgetText + "\n" +
        "Note: " + (rec.note || "(none)") + "\n\n" +
        "Review it at " + link + "\n\nsailboat";
      for (const row of staff.rows) {
        if (!row.email) continue;
        if (center) {
          await center.sendTemplate({ key: "promo_request_staff", to: row.email, mode: "template", data: {
            name: user.name || "", email: user.email || "", promo_type: rec.typeLabel, release_title: rec.releaseTitle || "Untitled",
            release_id: rec.releaseId || "", promo_budget: budgetText, promo_note: rec.note || ""
          } });
        } else {
          await mail.send({ to: row.email, subject: "New promo request: " + rec.typeLabel + " — " + (rec.releaseTitle || "Untitled"), text: text });
        }
      }
      if (!staff.rows.length) console.log("[promo] no staff email to notify for " + rec.id);
    } catch (e) {
      console.error("[promo] notify failed: " + (e && e.message || e));
    }
  }

  async function handleAdminList(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const r = await pool.query(requestQuery("") + " ORDER BY p.created_at DESC, p.id DESC LIMIT 500");
    sendJson(res, 200, { requests: r.rows.map(out), statuses: STATUSES, statusLabels: STATUS_LABELS, types: TYPES, typeLabels: TYPE_LABELS });
  }

  async function handleAdminUpdate(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const cur = await pool.query("SELECT * FROM promo_requests WHERE id = $1", [id]);
    if (!cur.rows.length) return fail(res, 404, "Promo request not found.");
    const row = cur.rows[0];
    const status = d.status == null ? row.status : String(d.status || "");
    if (STATUSES.indexOf(status) === -1) return fail(res, 400, "Unknown status.");
    const staffNote = d.staffNote == null ? (row.staff_note || "") : String(d.staffNote).replace(/\u0000/g, "").trim().slice(0, 4000);
    await pool.query(
      "UPDATE promo_requests SET status = $1, staff_note = $2, updated_by = $3, updated_at = now() WHERE id = $4",
      [status, staffNote, actor.name || actor.email || "", id]
    );
    const r = await pool.query(requestQuery("WHERE p.id = $1"), [id]);
    sendJson(res, 200, { ok: true, request: out(r.rows[0]) });
  }

  async function handle(req, res, p, method) {
    let m = p.match(/^\/api\/releases\/([A-Za-z0-9_]+)\/promo$/);
    if (m && method === "POST") { await handleCreate(req, res, m[1]); return true; }
    if (p.indexOf("/api/admin/promo") === 0) {
      if (method === "GET" && p === "/api/admin/promo") { await handleAdminList(req, res); return true; }
      m = p.match(/^\/api\/admin\/promo\/([A-Za-z0-9_]+)$/);
      if (m && (method === "POST" || method === "PATCH")) { await handleAdminUpdate(req, res, m[1]); return true; }
    }
    return false;
  }

  return { handle: handle, STATUSES: STATUSES, TYPES: TYPES };
};
