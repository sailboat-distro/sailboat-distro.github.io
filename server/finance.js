/* Sailboat — payouts and monthly earnings.
 * Artist: GET /api/payouts/summary, POST /api/payouts
 * Staff:  GET /api/admin/payouts, POST /api/admin/payouts/:id/status,
 *         GET /api/admin/earnings, POST /api/admin/earnings, POST /api/admin/earnings/import
 * Balances come from release_earnings rows entered by staff (or CSV import).
 */
"use strict";
const CFG = require("../assets/js/config.js");

const DEMO_EARNINGS = {
  rel_night_ferry: { "2026-10": 120.50, "2026-11": 240.80, "2026-12": 310.40 },
  rel_salt_static: { "2026-08": 210.00, "2026-09": 420.00, "2026-10": 390.00, "2026-11": 330.00, "2026-12": 280.00 },
  rel_old_signal: {
    "2026-03": 90.00, "2026-04": 120.00, "2026-05": 100.00, "2026-06": 140.00,
    "2026-07": 130.00, "2026-08": 110.00, "2026-09": 95.00, "2026-10": 150.00
  }
};

module.exports = function createFinance(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const round2 = deps.round2;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const discord = deps.discord;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "").replace(/\/$/, "");
  const todayISO = deps.todayISO || function () { return new Date().toISOString().slice(0, 10); };

  function normStatus(s) { return s === "processing" ? "pending" : String(s || "pending"); }
  function payoutOut(row) {
    return {
      id: row.id, userId: row.user_id, accountName: row.account_name || "", accountEmail: row.account_email || "",
      date: row.date, amount: Number(row.amount), method: row.method, status: normStatus(row.status), note: row.note || "",
      payoutEmail: row.payout_email || "", payoutDetails: row.payout_details || ""
    };
  }
  function monthOK(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || "")); }

  async function getSummary(userId) {
    const [earn, pays] = await Promise.all([
      pool.query(
        "SELECT e.release_id, e.month, e.amount FROM release_earnings e JOIN releases r ON r.id = e.release_id WHERE r.user_id = $1",
        [userId]
      ),
      pool.query(
        "SELECT * FROM payouts WHERE user_id = $1 ORDER BY date DESC, id DESC",
        [userId]
      )
    ]);
    const rows = earn.rows.map(function (r) { return { releaseId: r.release_id, month: r.month, amount: Number(r.amount) || 0 }; });
    const lifetime = round2(rows.reduce(function (a, r) { return a + r.amount; }, 0));
    const months = rows.map(function (r) { return r.month; }).sort();
    const latest = months.length ? months[months.length - 1] : "";
    const pending = round2(rows.filter(function (r) { return r.month === latest; }).reduce(function (a, r) { return a + r.amount; }, 0));
    const payouts = pays.rows.map(payoutOut);
    const requested = round2(payouts.filter(function (p) { return p.status !== "rejected"; }).reduce(function (a, p) { return a + p.amount; }, 0));
    const paid = round2(payouts.filter(function (p) { return p.status === "paid"; }).reduce(function (a, p) { return a + p.amount; }, 0));
    const available = Math.max(0, round2(lifetime - pending - requested));
    return {
      lifetimeEarnings: lifetime, pendingClearance: pending, available: available, requested: requested, paidToDate: paid,
      latestMonth: latest, earningsRows: rows.length, minPayout: CFG.minPayout, payoutSchedule: CFG.payoutSchedule
    };
  }

  async function handleSummary(req, res) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    const sum = await getSummary(user.id);
    const pays = await pool.query("SELECT * FROM payouts WHERE user_id = $1 ORDER BY date DESC, id DESC", [user.id]);
    sendJson(res, 200, Object.assign({}, sum, {
      payouts: pays.rows.map(payoutOut),
      payoutMethod: user.payout_method || "PayPal",
      payoutEmail: user.payout_email || user.email,
      payoutDetails: user.payout_details || "",
      payoutMethods: CFG.payoutMethods
    }));
  }

  async function handleCreate(req, res) {
    const user = await sessionUser(req);
    if (!user) return fail(res, 401, "You are logged out.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const amount = round2(Number(d.amount));
    const method = CFG.payoutMethods.includes(d.method) ? d.method : "PayPal";
    if (!isFinite(amount) || amount <= 0) return fail(res, 400, "Enter a valid amount.");
    if (amount < CFG.minPayout) return fail(res, 400, "The minimum payout is $" + CFG.minPayout + ".");
    if (method !== "PayPal" && !String(user.payout_details || "").trim()) {
      return fail(res, 400, "Add your bank details in your profile before you request a bank payout.");
    }
    const sum = await getSummary(user.id);
    if (amount > sum.available) return fail(res, 400, "You can request up to $" + sum.available.toFixed(2) + " right now.");
    const rec = { id: uid("po"), userId: user.id, date: todayISO(), amount: amount, method: method, status: "pending", note: "Requested in dashboard" };
    await pool.query(
      "INSERT INTO payouts (id, user_id, date, amount, method, status, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [rec.id, rec.userId, rec.date, rec.amount, rec.method, rec.status, rec.note]
    );
    if (discord) {
      await discord.send("Payout requested: $" + rec.amount.toFixed(2) + " by " + (user.name || user.email || "artist") + " via " + rec.method + " — " + siteUrl + "/admin/payouts/");
    }
    sendJson(res, 201, { payout: Object.assign({ accountName: user.name || "", accountEmail: user.email || "" }, rec) });
  }

  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }
  async function logPayout(payoutId, actor, action, detail) {
    await pool.query(
      "INSERT INTO admin_history (id, release_id, payout_id, actor_id, actor_name, actor_email, action, detail) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)",
      [uid("ev"), payoutId, actor.id, actor.name || "", actor.email || "", action, String(detail || "").slice(0, 500)]
    );
  }
  async function logEarning(releaseId, actor, detail) {
    await pool.query(
      "INSERT INTO admin_history (id, release_id, payout_id, actor_id, actor_name, actor_email, action, detail) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)",
      [uid("ev"), releaseId, actor.id, actor.name || "", actor.email || "", "Earnings entered", String(detail || "").slice(0, 500)]
    );
  }

  async function handleAdminPayouts(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const [pays, hist] = await Promise.all([
      pool.query(
        "SELECT p.*, u.name AS account_name, u.email AS account_email, u.payout_email AS payout_email, u.payout_details AS payout_details " +
        "FROM payouts p JOIN users u ON u.id = p.user_id ORDER BY p.date DESC, p.id DESC"
      ),
      pool.query("SELECT * FROM admin_history WHERE payout_id IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 100")
    ]);
    sendJson(res, 200, {
      payouts: pays.rows.map(payoutOut),
      history: hist.rows.map(function (h) {
        return { id: h.id, payoutId: h.payout_id || "", actorName: h.actor_name || "", actorEmail: h.actor_email || "", action: h.action, detail: h.detail || "", createdAt: h.created_at instanceof Date ? h.created_at.toISOString() : String(h.created_at || "") };
      })
    });
  }

  async function handleAdminPayoutStatus(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const want = String((body.data || {}).status || "");
    if (want !== "paid" && want !== "rejected") return fail(res, 400, "Status must be paid or rejected.");
    const r = await pool.query(
      "SELECT p.*, u.name AS account_name, u.email AS account_email, u.payout_email AS payout_email, u.payout_details AS payout_details " +
      "FROM payouts p JOIN users u ON u.id = p.user_id WHERE p.id = $1", [id]
    );
    if (!r.rows.length) return fail(res, 404, "Payout not found.");
    const row = r.rows[0];
    const prev = normStatus(row.status);
    if (prev !== "pending") return fail(res, 409, "This payout is already marked " + prev + ".");
    await pool.query("UPDATE payouts SET status = $1 WHERE id = $2", [want, id]);
    row.status = want;
    const p = payoutOut(row);
    const detail = p.accountName + " · $" + p.amount.toFixed(2) + " via " + p.method;
    await logPayout(p.id, actor, want === "paid" ? "Payout paid" : "Payout rejected", detail);
    if (want === "paid") {
      await mail.send({
        to: p.accountEmail,
        subject: "Your sailboat payout was paid",
        text: "Hi " + (p.accountName || "there") + ",\n\n" +
          "Your payout of $" + p.amount.toFixed(2) + " was sent by " + p.method + ".\n" +
          "Payout ID: " + p.id + "\n\n" +
          "You can see your payout history on the Payouts page in your sailboat dashboard.\n\n" +
          "sailboat"
      });
    }
    sendJson(res, 200, { ok: true, payout: p });
  }

  async function handleAdminEarningsGet(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const [rels, earn] = await Promise.all([
      pool.query("SELECT r.id, r.status, r.data, u.name AS account_name, u.email AS account_email FROM releases r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC, r.id DESC"),
      pool.query("SELECT * FROM release_earnings ORDER BY month DESC, release_id ASC")
    ]);
    sendJson(res, 200, {
      releases: rels.rows.map(function (r) {
        const d = r.data || {};
        return { id: r.id, title: d.title || "Untitled", artist: d.artist || "", accountName: r.account_name || "", accountEmail: r.account_email || "", releaseDate: d.releaseDate || "", status: r.status };
      }),
      earnings: earn.rows.map(function (e) {
        return { releaseId: e.release_id, month: e.month, amount: Number(e.amount) || 0, updatedBy: e.updated_by || "", updatedAt: e.updated_at instanceof Date ? e.updated_at.toISOString() : String(e.updated_at || "") };
      })
    });
  }

  async function saveEarning(releaseId, month, amount, actor) {
    await pool.query(
      "INSERT INTO release_earnings (release_id, month, amount, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, $5, now()) " +
      "ON CONFLICT (release_id, month) DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
      [releaseId, month, amount, actor.name || actor.email || "", actor.email || ""]
    );
  }

  async function handleAdminEarningsSave(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const releaseId = String(d.releaseId || "").trim();
    const month = String(d.month || "").trim();
    const amount = round2(Number(d.amount));
    if (!releaseId) return fail(res, 400, "Choose a release.");
    if (!monthOK(month)) return fail(res, 400, "Month must look like 2026-12.");
    if (!isFinite(amount) || amount < 0 || amount > 100000000) return fail(res, 400, "Enter a valid amount of 0 or more.");
    const rel = await pool.query("SELECT id FROM releases WHERE id = $1", [releaseId]);
    if (!rel.rows.length) return fail(res, 404, "Release not found.");
    await saveEarning(releaseId, month, amount, actor);
    await logEarning(releaseId, actor, month + " · $" + amount.toFixed(2));
    sendJson(res, 200, { ok: true, earning: { releaseId: releaseId, month: month, amount: amount, updatedBy: actor.name || actor.email || "" } });
  }

  function parseCsvLine(line) {
    const out = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }

  async function handleAdminEarningsImport(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const csv = String((body.data || {}).csv || "");
    if (!csv.trim()) return fail(res, 400, "Paste CSV rows first.");
    if (csv.length > 500000) return fail(res, 400, "The CSV is too large. Use 500 KB or less.");
    const relRows = await pool.query("SELECT id FROM releases");
    const ids = {};
    relRows.rows.forEach(function (r) { ids[r.id] = true; });
    const lines = csv.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    const errors = [];
    let imported = 0, skipped = 0;
    for (let i = 0; i < lines.length && imported + errors.length < 2000; i++) {
      const raw = lines[i].trim();
      if (!raw) continue;
      const cols = parseCsvLine(raw);
      if (i === 0 && /^release[_\s-]?id$/i.test(cols[0] || "")) continue;
      if (cols.length !== 3) { errors.push({ line: i + 1, message: "Expected 3 columns: release_id, month, amount." }); skipped++; continue; }
      const releaseId = cols[0], month = cols[1];
      const amount = round2(Number(String(cols[2]).replace(/[$,\s]/g, "")));
      if (!ids[releaseId]) { errors.push({ line: i + 1, message: "Unknown release_id “" + releaseId + "”." }); skipped++; continue; }
      if (!monthOK(month)) { errors.push({ line: i + 1, message: "Month “" + month + "” must look like 2026-12." }); skipped++; continue; }
      if (!isFinite(amount) || amount < 0 || amount > 100000000) { errors.push({ line: i + 1, message: "Amount “" + cols[2] + "” is not valid." }); skipped++; continue; }
      await saveEarning(releaseId, month, amount, actor);
      await logEarning(releaseId, actor, "CSV · " + month + " · $" + amount.toFixed(2));
      imported++;
    }
    sendJson(res, 200, { ok: true, imported: imported, skipped: skipped, errors: errors.slice(0, 50) });
  }

  async function handle(req, res, p, method) {
    if (method === "GET" && p === "/api/payouts/summary") { await handleSummary(req, res); return true; }
    if (method === "POST" && p === "/api/payouts") { await handleCreate(req, res); return true; }
    if (p.indexOf("/api/admin/") === 0) {
      if (method === "GET" && p === "/api/admin/payouts") { await handleAdminPayouts(req, res); return true; }
      if (method === "GET" && p === "/api/admin/earnings") { await handleAdminEarningsGet(req, res); return true; }
      if (method === "POST" && p === "/api/admin/earnings") { await handleAdminEarningsSave(req, res); return true; }
      if (method === "POST" && p === "/api/admin/earnings/import") { await handleAdminEarningsImport(req, res); return true; }
      let m = p.match(/^\/api\/admin\/payouts\/([A-Za-z0-9_]+)\/status$/);
      if (m && method === "POST") { await handleAdminPayoutStatus(req, res, m[1]); return true; }
    }
    return false;
  }

  async function seedDemoEarnings(client) {
    for (const releaseId of Object.keys(DEMO_EARNINGS)) {
      const months = DEMO_EARNINGS[releaseId];
      for (const month of Object.keys(months)) {
        await client.query(
          "INSERT INTO release_earnings (release_id, month, amount, updated_by, updated_by_email) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (release_id, month) DO NOTHING",
          [releaseId, month, months[month], "Demo data", "demo@sailboat.fm"]
        );
      }
    }
  }

  return {
    handle: handle, getSummary: getSummary,
    seedDemoEarnings: seedDemoEarnings, normStatus: normStatus
  };
};
