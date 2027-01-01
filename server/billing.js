/* Sailboat — billing routes: plan requests, payment links, cancel and downgrade.
 * Paid plans are never switched on here. Checkout opens the payment link (when
 * one is set in config) and saves a plan request. Staff activate the plan in
 * /admin/plans/ after they confirm the payment.
 */
"use strict";
const CFG = require("../assets/js/config.js");

module.exports = function createBilling(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const round2 = deps.round2;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const userFromRow = deps.userFromRow;
  const plans = deps.plans;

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
    planRequests: await plans.listForUser(row.id),
    links: paymentLinks(),
    provider: (CFG.payments && CFG.payments.provider) || "link"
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
  const link = String(paymentLinks()[plan.id] || "").trim();
  if (link && !/^https?:\/\//i.test(link)) return fail(res, 500, "The payment link for this plan is not valid.");
  const made = await plans.createRequest(row.id, plan.id);
  if (made.error) return fail(res, 400, made.error);
  let payment = null;
  if (link) {
    const pending = await pool.query("SELECT * FROM payments WHERE user_id = $1 AND plan = $2 AND status = 'pending' LIMIT 1", [row.id, plan.id]);
    let payRow = pending.rows[0];
    if (!payRow) {
      const provider = String((CFG.payments && CFG.payments.provider) || "link");
      const ins = await pool.query(
        "INSERT INTO payments (id, user_id, plan, amount, status, provider) VALUES ($1, $2, $3, $4, 'pending', $5) RETURNING *",
        [uid("pay"), row.id, plan.id, round2(Number(plan.price) || 0), provider]
      );
      payRow = ins.rows[0];
    }
    payment = paymentFromRow(payRow);
  }
  sendJson(res, 201, { payment: payment, planRequest: made.request, url: link, requested: true, existing: !!made.existing });
}

async function handleBillingConfirm(req, res) {
  return fail(res, 403, "Paid plans are activated by the sailboat team after payment is confirmed. Your plan request is saved.");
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
  await pool.query("UPDATE plan_requests SET status = 'canceled', updated_at = now() WHERE user_id = $1 AND status = 'pending'", [row.id]);
  sendJson(res, 200, { user: userFromRow(u.rows[0]) });
}

  async function handle(req, res, p, method) {
    if (method === "GET" && p === "/api/billing") { await handleBillingGet(req, res); return true; }
    if (method === "POST" && p === "/api/billing/checkout") { await handleBillingCheckout(req, res); return true; }
    if (method === "POST" && p === "/api/billing/confirm") { await handleBillingConfirm(req, res); return true; }
    if (method === "POST" && p === "/api/billing/cancel") { await handleBillingCancel(req, res); return true; }
    if (method === "POST" && p === "/api/billing/downgrade") { await handleBillingDowngrade(req, res); return true; }
    return false;
  }

  return { handle: handle };
};
