/* Sailboat — account rewards, plan expiry and upgrade nudges.
 * Staff: POST /api/admin/accounts/:id/reward
 *        POST /api/admin/accounts/:id/upgrade-offer
 * Rewards: free plan upgrade for a set time, bonus month on a paid plan,
 * or a discount code for the next plan. On expiry the account drops back to
 * the plan it had before the gift (Free if none).
 */
"use strict";
const CFG = require("../assets/js/config.js");

module.exports = function createRewards(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const email = deps.email;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");

  function iso(v) {
    if (!v) return "";
    return v instanceof Date ? v.toISOString() : String(v);
  }
  function planById(id) { return CFG.plans.find(function (p) { return p.id === id; }) || null; }
  function addMonths(date, months) {
    const d = new Date(date.getTime());
    d.setMonth(d.getMonth() + months);
    return d;
  }
  function rewardFromRow(row) {
    if (!row) return null;
    const plan = row.plan ? planById(row.plan) : null;
    return {
      id: row.id,
      type: row.type,
      plan: row.plan || "",
      planName: plan ? plan.name : (row.plan || ""),
      basePlan: row.base_plan || "",
      expiresAt: iso(row.expires_at),
      code: row.discount_code || "",
      note: row.note || "",
      status: row.status || "active",
      createdAt: iso(row.created_at),
      createdBy: row.created_by || ""
    };
  }
  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }

  // Drops expired gifts back to the earlier plan and marks the reward expired.
  async function expireDuePlans(userId) {
    let due;
    if (userId) {
      due = await pool.query("SELECT id, plan, plan_base_plan FROM users WHERE id = $1 AND plan_expires_at IS NOT NULL AND plan_expires_at <= now()", [userId]);
    } else {
      due = await pool.query("SELECT id, plan, plan_base_plan FROM users WHERE plan_expires_at IS NOT NULL AND plan_expires_at <= now()");
    }
    for (const row of due.rows) {
      const base = planById(row.plan_base_plan) ? row.plan_base_plan : "free";
      await pool.query("UPDATE users SET plan = $1, plan_expires_at = NULL, plan_base_plan = '' WHERE id = $2", [base, row.id]);
      await pool.query("UPDATE account_rewards SET status = 'expired', expired_at = now() WHERE user_id = $1 AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= now()", [row.id]);
    }
    return due.rows.length;
  }

  // Called when a Free or Basic account reaches the track or release limit.
  // Sends at most one nudge email per user in 7 days.
  async function sendLimitNudge(userRow, errors) {
    try {
      if (!userRow || !userRow.email) return { sent: false };
      const plan = planById(userRow.plan) || CFG.plans[0];
      if (plan.id !== "free" && plan.id !== "basic") return { sent: false };
      const codes = (Array.isArray(errors) ? errors : []).map(function (e) { return e && e.code; }).filter(function (c) { return c === "tracks" || c === "frequency"; });
      if (!codes.length) return { sent: false };
      const next = email.nextPlanFor(plan.id);
      if (!next) return { sent: false };
      const claim = await pool.query(
        "UPDATE users SET nudge_sent_at = now() WHERE id = $1 AND (nudge_sent_at IS NULL OR nudge_sent_at < now() - interval '7 days') RETURNING id",
        [userRow.id]
      );
      if (!claim.rows.length) return { sent: false, throttled: true };
      const limitLine = email.planLimitLine(plan, codes);
      const msg = email.planLimitNudgeEmail({
        siteUrl: siteUrl, name: userRow.name || "there", plan: plan, nextPlan: next, limitLine: limitLine
      });
      await mail.send({ to: userRow.email, subject: msg.subject, text: msg.text, html: msg.html });
      return { sent: true };
    } catch (e) {
      console.error("[nudge] failed: " + (e && e.message || e));
      return { sent: false, error: String(e && e.message || e) };
    }
  }

  async function handleGrantReward(req, res, userId) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    await expireDuePlans(userId);
    const r = await pool.query("SELECT * FROM users WHERE id = $1", [userId]);
    const user = r.rows[0];
    if (!user) return fail(res, 404, "Account not found.");
    const type = String(d.type || "");
    const note = String(d.note == null ? "" : d.note).replace(/\u0000/g, "").trim().slice(0, 200);
    const actorName = actor.name || actor.email || "";
    const currentPlan = planById(user.plan) || CFG.plans[0];

    if (type === "free_upgrade") {
      const plan = planById(String(d.plan || ""));
      if (!plan || plan.price <= 0) return fail(res, 400, "Choose a paid plan.");
      const curIdx = CFG.plans.findIndex(function (p) { return p.id === currentPlan.id; });
      const newIdx = CFG.plans.findIndex(function (p) { return p.id === plan.id; });
      if (newIdx <= curIdx) return fail(res, 400, "Choose a plan above the current plan (" + currentPlan.name + ").");
      const months = Number(d.months);
      if (!isFinite(months) || Math.floor(months) !== months || months < 1 || months > 24) return fail(res, 400, "Choose a length from 1 to 24 months.");
      const now = new Date();
      const expiresAt = addMonths(now, months);
      const base = user.plan_expires_at && planById(user.plan_base_plan) ? user.plan_base_plan : currentPlan.id;
      const basePlan = planById(base) || CFG.plans[0];
      await pool.query("UPDATE users SET plan = $1, plan_expires_at = $2, plan_base_plan = $3 WHERE id = $4", [plan.id, expiresAt, base, user.id]);
      const id = uid("rew");
      const ins = await pool.query(
        "INSERT INTO account_rewards (id, user_id, type, plan, base_plan, expires_at, note, status, created_by, created_by_email) VALUES ($1, $2, 'free_upgrade', $3, $4, $5, $6, 'active', $7, $8) RETURNING *",
        [id, user.id, plan.id, base, expiresAt, note, actorName, actor.email || ""]
      );
      const untilText = email.formatDay(expiresAt);
      const msg = email.rewardEmail({ siteUrl: siteUrl, name: user.name, type: "free_upgrade", plan: plan, basePlan: basePlan, untilText: untilText });
      const mailed = await mail.send({ to: user.email, subject: msg.subject, text: msg.text, html: msg.html });
      return sendJson(res, 200, { ok: true, reward: rewardFromRow(ins.rows[0]), untilText: untilText, mailed: mailed });
    }

    if (type === "bonus_month") {
      if (currentPlan.price <= 0) return fail(res, 400, "Bonus months are only for paid plans. Use a free upgrade instead.");
      if (user.plan_expires_at && user.plan_base_plan && user.plan_base_plan !== user.plan) {
        return fail(res, 400, "This account has an active free upgrade. Give the bonus month after it ends.");
      }
      const now = new Date();
      const baseDate = user.plan_expires_at && new Date(user.plan_expires_at).getTime() > now.getTime() ? new Date(user.plan_expires_at) : now;
      const expiresAt = addMonths(baseDate, 1);
      await pool.query("UPDATE users SET plan_expires_at = $1, plan_base_plan = $2 WHERE id = $3", [expiresAt, currentPlan.id, user.id]);
      const id = uid("rew");
      const ins = await pool.query(
        "INSERT INTO account_rewards (id, user_id, type, plan, base_plan, expires_at, note, status, created_by, created_by_email) VALUES ($1, $2, 'bonus_month', $3, $4, $5, $6, 'active', $7, $8) RETURNING *",
        [id, user.id, currentPlan.id, currentPlan.id, expiresAt, note, actorName, actor.email || ""]
      );
      const untilText = email.formatDay(expiresAt);
      const msg = email.rewardEmail({ siteUrl: siteUrl, name: user.name, type: "bonus_month", plan: currentPlan, untilText: untilText });
      const mailed = await mail.send({ to: user.email, subject: msg.subject, text: msg.text, html: msg.html });
      return sendJson(res, 200, { ok: true, reward: rewardFromRow(ins.rows[0]), untilText: untilText, mailed: mailed });
    }

    if (type === "discount") {
      const code = String(d.code == null ? "" : d.code).replace(/\u0000/g, "").trim().slice(0, 80);
      if (!code) return fail(res, 400, "Enter the discount code text.");
      const target = d.plan ? planById(String(d.plan)) : null;
      if (d.plan && !target) return fail(res, 400, "Unknown plan.");
      const id = uid("rew");
      const ins = await pool.query(
        "INSERT INTO account_rewards (id, user_id, type, plan, base_plan, discount_code, note, status, created_by, created_by_email) VALUES ($1, $2, 'discount', $3, '', $4, $5, 'active', $6, $7) RETURNING *",
        [id, user.id, target ? target.id : "", code, note, actorName, actor.email || ""]
      );
      const msg = email.rewardEmail({ siteUrl: siteUrl, name: user.name, type: "discount", plan: target, code: code });
      const mailed = await mail.send({ to: user.email, subject: msg.subject, text: msg.text, html: msg.html });
      return sendJson(res, 200, { ok: true, reward: rewardFromRow(ins.rows[0]), mailed: mailed });
    }

    return fail(res, 400, "Choose a reward type: free upgrade, bonus month or discount code.");
  }

  async function handleUpgradeOffer(req, res, userId) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    await expireDuePlans(userId);
    const r = await pool.query("SELECT * FROM users WHERE id = $1", [userId]);
    const user = r.rows[0];
    if (!user) return fail(res, 404, "Account not found.");
    const plan = planById(user.plan) || CFG.plans[0];
    const next = email.nextPlanFor(plan.id);
    if (!next) return fail(res, 400, "This account is already on the top plan.");
    const limitLine = plan.id === "free" || plan.id === "basic" ? email.planLimitLine(plan, []) : "";
    await pool.query("UPDATE users SET nudge_sent_at = now() WHERE id = $1", [user.id]);
    const msg = email.planLimitNudgeEmail({ siteUrl: siteUrl, name: user.name || "there", plan: plan, nextPlan: next, limitLine: limitLine });
    const mailed = await mail.send({ to: user.email, subject: msg.subject, text: msg.text, html: msg.html });
    sendJson(res, 200, { ok: true, to: user.email, nextPlan: next.id, mailed: mailed });
  }

  async function handle(req, res, p, method) {
    let m = p.match(/^\/api\/admin\/accounts\/([A-Za-z0-9_]+)\/reward$/);
    if (m && method === "POST") { await handleGrantReward(req, res, m[1]); return true; }
    m = p.match(/^\/api\/admin\/accounts\/([A-Za-z0-9_]+)\/upgrade-offer$/);
    if (m && method === "POST") { await handleUpgradeOffer(req, res, m[1]); return true; }
    return false;
  }

  return { handle: handle, expireDuePlans: expireDuePlans, sendLimitNudge: sendLimitNudge, rewardFromRow: rewardFromRow };
};
