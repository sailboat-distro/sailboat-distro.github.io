/* Sailboat — plan requests: artists ask for a paid plan, staff activate it.
 * User:  GET /api/plan-requests, POST /api/plan-requests, POST /api/plan-requests/:id/cancel
 * Staff: GET /api/admin/plans, POST /api/admin/plans/:id/status
 */
"use strict";
const CFG = require("../assets/js/config.js");

module.exports = function createPlans(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const userFromRow = deps.userFromRow;
  const mail = deps.mail;
  const email = deps.email;
  const discord = deps.discord;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "").replace(/\/$/, "");

  const PLAN_IDS = CFG.plans.map(function (p) { return p.id; });
  function planName(id) {
    const p = CFG.plans.find(function (x) { return x.id === id; });
    return p ? p.name : id;
  }
  function iso(v) {
    if (!v) return "";
    return v instanceof Date ? v.toISOString() : String(v);
  }
  function requestOut(row) {
    return {
      id: row.id,
      userId: row.user_id,
      plan: row.plan,
      planName: planName(row.plan),
      status: row.status,
      note: row.note || "",
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      updatedBy: row.updated_by || "",
      accountName: row.account_name || "",
      accountEmail: row.account_email || "",
      accountPlan: row.account_plan || ""
    };
  }

  async function sendRequestReceived(to, name, plan) {
    if (!to || !email) return;
    try {
      const msg = email.planRequestReceivedEmail({ siteUrl: siteUrl, name: name || "there", plan: plan });
      await mail.send({ to: to, subject: msg.subject, text: msg.text, html: msg.html });
    } catch (e) {
      console.error("[mail] plan request email failed: " + (e && e.message || e));
    }
  }

  // Creates a pending plan request for a paid plan. Used by signup and checkout.
  async function createRequest(userId, planId) {
    const plan = CFG.plans.find(function (p) { return p.id === planId; });
    if (!plan || plan.id === "free") return { error: "Choose a paid plan." };
    const dup = await pool.query("SELECT * FROM plan_requests WHERE user_id = $1 AND plan = $2 AND status = 'pending' LIMIT 1", [userId, plan.id]);
    if (dup.rows.length) return { request: requestOut(dup.rows[0]), existing: true };
    const id = uid("plr");
    const r = await pool.query(
      "INSERT INTO plan_requests (id, user_id, plan, status) VALUES ($1, $2, $3, 'pending') RETURNING *",
      [id, userId, plan.id]
    );
    try {
      const u = await pool.query("SELECT name, email FROM users WHERE id = $1", [userId]);
      const ur = u.rows[0];
      if (ur) await sendRequestReceived(ur.email, ur.name, plan);
    } catch (e) { console.error("[mail] plan request user lookup failed: " + (e && e.message || e)); }
    return { request: requestOut(r.rows[0]) };
  }

  async function listForUser(userId) {
    const r = await pool.query("SELECT * FROM plan_requests WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50", [userId]);
    return r.rows.map(requestOut);
  }

  async function handleList(req, res) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    sendJson(res, 200, { requests: await listForUser(user.id), plan: user.plan });
  }

  async function handleCreate(req, res) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const planId = String((body.data || {}).plan || "");
    const plan = CFG.plans.find(function (p) { return p.id === planId; });
    if (!plan) return fail(res, 400, "Unknown plan.");
    if (plan.id === "free") return fail(res, 400, "The Free plan does not need a request.");
    if (user.plan === plan.id) return fail(res, 400, "You are already on the " + plan.name + " plan.");
    const note = String((body.data || {}).note || "").replace(/\u0000/g, "").trim().slice(0, 500);
    const dup = await pool.query("SELECT * FROM plan_requests WHERE user_id = $1 AND plan = $2 AND status = 'pending' LIMIT 1", [user.id, plan.id]);
    if (dup.rows.length) return fail(res, 409, "You already have a pending request for the " + plan.name + " plan.");
    const id = uid("plr");
    const r = await pool.query(
      "INSERT INTO plan_requests (id, user_id, plan, status, note) VALUES ($1, $2, $3, 'pending', $4) RETURNING *",
      [id, user.id, plan.id, note]
    );
    await sendRequestReceived(user.email, user.name, plan);
    await discord.send("Plan request: " + (user.name || user.email || "artist") + " asked for the " + plan.name + " plan ($" + plan.price + "/mo) — " + siteUrl + "/admin/plans/");
    sendJson(res, 201, { request: requestOut(r.rows[0]) });
  }

  async function handleCancel(req, res, id) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    const r = await pool.query(
      "UPDATE plan_requests SET status = 'canceled', updated_at = now(), updated_by = $1 WHERE id = $2 AND user_id = $3 AND status = 'pending' RETURNING *",
      [user.email || "", id, user.id]
    );
    if (!r.rows.length) return fail(res, 404, "No pending plan request with that id.");
    sendJson(res, 200, { request: requestOut(r.rows[0]) });
  }

  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }

  async function handleAdminList(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const r = await pool.query(
      "SELECT pr.*, u.name AS account_name, u.email AS account_email, u.plan AS account_plan " +
      "FROM plan_requests pr JOIN users u ON u.id = pr.user_id ORDER BY pr.created_at DESC, pr.id DESC LIMIT 300"
    );
    sendJson(res, 200, { requests: r.rows.map(requestOut) });
  }

  async function handleAdminStatus(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const want = String((body.data || {}).status || "");
    if (want !== "approved" && want !== "rejected") return fail(res, 400, "Status must be approved or rejected.");
    const r = await pool.query(
      "SELECT pr.*, u.name AS account_name, u.email AS account_email, u.plan AS account_plan, u.id AS account_id " +
      "FROM plan_requests pr JOIN users u ON u.id = pr.user_id WHERE pr.id = $1", [id]
    );
    if (!r.rows.length) return fail(res, 404, "Plan request not found.");
    const row = r.rows[0];
    if (row.status !== "pending") return fail(res, 409, "This plan request is already " + row.status + ".");
    const plan = CFG.plans.find(function (p) { return p.id === row.plan; });
    if (!plan) return fail(res, 400, "Unknown plan on this request.");
    await pool.query("UPDATE plan_requests SET status = $1, updated_at = now(), updated_by = $2 WHERE id = $3", [want, actor.name || actor.email || "", id]);
    let user = null;
    if (want === "approved") {
      const u = await pool.query("UPDATE users SET plan = $1 WHERE id = $2 RETURNING *", [plan.id, row.user_id]);
      user = userFromRow(u.rows[0]);
      await pool.query("UPDATE plan_requests SET status = 'canceled', updated_at = now(), updated_by = $1 WHERE user_id = $2 AND status = 'pending' AND id <> $3", [actor.name || actor.email || "", row.user_id, id]);
      await discord.send("Plan activated: " + (row.account_name || row.account_email || "artist") + " is now on " + plan.name + " — " + siteUrl + "/admin/plans/");
    }
    const fresh = await pool.query("SELECT * FROM plan_requests WHERE id = $1", [id]);
    const out = requestOut(Object.assign({}, fresh.rows[0], {
      account_name: row.account_name, account_email: row.account_email, account_plan: user ? user.plan : row.account_plan
    }));
    if (row.account_email) {
      if (want === "approved" && email) {
        const msg = email.planApprovedEmail({ siteUrl: siteUrl, name: row.account_name || "there", plan: plan });
        await mail.send({ to: row.account_email, subject: msg.subject, text: msg.text, html: msg.html });
      } else if (want !== "approved") {
        await mail.send({
          to: row.account_email,
          subject: "Your sailboat plan request",
          text: "Hi " + (row.account_name || "there") + ",\n\n" +
            "Your request for the " + plan.name + " plan was not activated. Reply to this email if you have questions about payment.\n\n" +
            "See your plan on the profile page in your sailboat dashboard.\n\nsailboat"
        });
      }
    }
    sendJson(res, 200, { ok: true, request: out, user: user });
  }

  async function handle(req, res, p, method) {
    if (method === "GET" && p === "/api/plan-requests") { await handleList(req, res); return true; }
    if (method === "POST" && p === "/api/plan-requests") { await handleCreate(req, res); return true; }
    let m = p.match(/^\/api\/plan-requests\/([A-Za-z0-9_]+)\/cancel$/);
    if (m && method === "POST") { await handleCancel(req, res, m[1]); return true; }
    if (method === "GET" && p === "/api/admin/plans") { await handleAdminList(req, res); return true; }
    m = p.match(/^\/api\/admin\/plans\/([A-Za-z0-9_]+)\/status$/);
    if (m && method === "POST") { await handleAdminStatus(req, res, m[1]); return true; }
    return false;
  }

  return { handle: handle, createRequest: createRequest, listForUser: listForUser, PLAN_IDS: PLAN_IDS };
};
