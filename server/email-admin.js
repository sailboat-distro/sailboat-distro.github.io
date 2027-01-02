/* Sailboat — staff Email tab: compose, built-in templates, test sends and send log.
 * Staff routes:
 *   GET  /api/admin/email          mail status, accounts, plans, templates, log
 *   POST /api/admin/email/preview  render a custom email or a template preview
 *   POST /api/admin/email/send     send a custom email or a template to accounts or plain email addresses
 *   POST /api/admin/email/test     send only to the signed-in staff account
 * Mail always goes through the shared mail path (mail.send). Custom message bodies
 * are plain text: line breaks only, never HTML. Every send writes one email_log row.
 */
"use strict";
const CFG = require("../assets/js/config.js");

module.exports = function createEmailAdmin(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const email = deps.email;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");

  const MAX_RECIPIENTS = 500;
  const LOG_LIMIT = 100;
  const SAMPLE_NAME = "Maya Chen";
  const SAMPLE_UNTIL = "2 February 2027";
  const SAMPLE_RELEASE = { title: "Night Ferry", artist: "Maya Chen", releaseDate: "12 February 2027", reviewNote: "Please upload a higher resolution cover image." };

  function iso(v) {
    if (!v) return "";
    return v instanceof Date ? v.toISOString() : String(v);
  }
  function planById(id) { return CFG.plans.find(function (p) { return p.id === id; }) || null; }
  function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").replace(/\u0000/g, "").trim(); }
  function cleanText(s) { return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim(); }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "")); }

  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }

  /* ------------------------------ mail status ------------------------------ */

  // Reads the server env through mail.config(). Never returns key values.
  function mailStatus() {
    const cfg = mail.config ? mail.config() : {};
    let provider = "none";
    let label = "Not configured";
    if (cfg.resendKey) { provider = "resend"; label = "Resend"; }
    else if (cfg.smtpReady) { provider = "brevo"; label = "Brevo SMTP"; }
    return {
      provider: provider,
      label: label,
      configured: provider !== "none",
      from: cfg.from || "",
      host: provider === "brevo" ? (cfg.host || "") : "",
      port: provider === "brevo" ? (Number(cfg.port) || 0) : 0
    };
  }

  /* ------------------------ built-in email templates ----------------------- */

  function welcomeMessage() {
    const m = email.welcomeEmail({ siteUrl: siteUrl, name: SAMPLE_NAME });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function planRequestMessage() {
    const plan = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const m = email.planRequestReceivedEmail({ siteUrl: siteUrl, name: SAMPLE_NAME, plan: plan });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function planApprovedMessage() {
    const plan = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const m = email.planApprovedEmail({ siteUrl: siteUrl, name: SAMPLE_NAME, plan: plan });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function planLimitNudgeMessage() {
    const plan = planById("free") || CFG.plans[0];
    const next = email.nextPlanFor(plan.id) || planById("basic") || plan;
    const m = email.planLimitNudgeEmail({
      siteUrl: siteUrl, name: SAMPLE_NAME, plan: plan, nextPlan: next,
      limitLine: email.planLimitLine(plan, ["tracks"])
    });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function rewardFreeUpgradeMessage() {
    const plan = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const basePlan = planById("free") || CFG.plans[0];
    const m = email.rewardEmail({ siteUrl: siteUrl, name: SAMPLE_NAME, type: "free_upgrade", plan: plan, basePlan: basePlan, untilText: SAMPLE_UNTIL });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function rewardBonusMonthMessage() {
    const plan = planById("basic") || planById("artist") || CFG.plans[CFG.plans.length - 1];
    const m = email.rewardEmail({ siteUrl: siteUrl, name: SAMPLE_NAME, type: "bonus_month", plan: plan, untilText: SAMPLE_UNTIL });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function rewardDiscountMessage() {
    const plan = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const m = email.rewardEmail({ siteUrl: siteUrl, name: SAMPLE_NAME, type: "discount", plan: plan, code: "SAIL20" });
    return { subject: m.subject, text: m.text, html: m.html, format: "html" };
  }
  function payoutPaidMessage() {
    const subject = "Your sailboat payout was paid";
    const text = "Hi " + SAMPLE_NAME + ",\n\n" +
      "Your payout of $24.50 was sent by PayPal.\n" +
      "Payout ID: po_SAMPLE\n\n" +
      "You can see your payout history on the Payouts page in your sailboat dashboard.\n\n" +
      "sailboat";
    return { subject: subject, text: text, html: "", format: "text" };
  }
  function releaseMessage(status) {
    const notices = {
      approved: { subject: "Your release was approved", line: "was approved. The sailboat team is preparing it for delivery to your stores." },
      live: { subject: "Your release is live", line: "is now live. The sailboat team has delivered it to your selected stores." },
      changes_requested: { subject: "Changes requested for your release", line: "needs a few changes before it can be approved.\n\nReview note:\n" + SAMPLE_RELEASE.reviewNote + "\n\nOpen the release page in your dashboard, edit the details and submit it again." },
      takedown: { subject: "Your release was taken down", line: "was taken down. The sailboat team removes it from the stores you selected." }
    };
    const notice = notices[status];
    const text = "Hi " + SAMPLE_NAME + ",\n\n" +
      "Your release \"" + SAMPLE_RELEASE.title + "\" by " + SAMPLE_RELEASE.artist + " " + notice.line + "\n" +
      "Release date: " + SAMPLE_RELEASE.releaseDate + "\n\n" +
      "You can see the release on its page in your sailboat dashboard.\n\nsailboat";
    return { subject: notice.subject, text: text, html: "", format: "text" };
  }
  function planNotActivatedMessage() {
    const plan = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const text = "Hi " + SAMPLE_NAME + ",\n\n" +
      "Your request for the " + plan.name + " plan was not activated. Reply to this email if you have questions about payment.\n\n" +
      "See your plan on the profile page in your sailboat dashboard.\n\nsailboat";
    return { subject: "Your sailboat plan request", text: text, html: "", format: "text" };
  }
  function promoStaffMessage() {
    const text = "Hi team,\n\n" +
      "A new promo request arrived on sailboat.\n\n" +
      "Release: " + SAMPLE_RELEASE.title + " (rel_SAMPLE)\n" +
      "Account: " + SAMPLE_NAME + " <maya@example.com>\n" +
      "Type: Playlist pitch\n" +
      "Budget: $25.00\n" +
      "Note: Please pitch my new single to editorial playlists.\n\n" +
      "Review it at " + siteUrl + "/admin/promo/\n\nsailboat";
    return { subject: "New promo request: Playlist pitch — " + SAMPLE_RELEASE.title, text: text, html: "", format: "text" };
  }

  const TEMPLATES = [
    { key: "welcome", name: "Welcome", trigger: "Sent when a new account signs up.", build: welcomeMessage },
    { key: "plan_request_received", name: "Plan request received", trigger: "Sent when an artist asks for a paid plan at signup or from the profile page.", build: planRequestMessage },
    { key: "plan_approved", name: "Plan approved", trigger: "Sent when staff activate a plan request on the Plans tab.", build: planApprovedMessage },
    { key: "plan_not_activated", name: "Plan request not activated", trigger: "Sent when staff close a plan request without activating it.", build: planNotActivatedMessage },
    { key: "plan_limit_nudge", name: "Plan limit nudge", trigger: "Sent when a Free or Basic account reaches a track or release limit (at most once every 7 days). Also sent by Send upgrade offer on Accounts.", build: planLimitNudgeMessage },
    { key: "reward_free_upgrade", name: "Reward granted — free upgrade", trigger: "Sent when staff grant a free plan upgrade on Accounts.", build: rewardFreeUpgradeMessage },
    { key: "reward_bonus_month", name: "Reward granted — bonus month", trigger: "Sent when staff grant a bonus month on a paid plan on Accounts.", build: rewardBonusMonthMessage },
    { key: "reward_discount", name: "Reward granted — discount code", trigger: "Sent when staff grant a discount code on Accounts.", build: rewardDiscountMessage },
    { key: "payout_paid", name: "Payout paid", trigger: "Sent when staff mark a payout request paid on Payouts.", build: payoutPaidMessage },
    { key: "release_approved", name: "Release approved", trigger: "Sent when staff set a release to Approved.", build: function () { return releaseMessage("approved"); } },
    { key: "release_live", name: "Release live", trigger: "Sent when staff set a release to Live.", build: function () { return releaseMessage("live"); } },
    { key: "release_changes_requested", name: "Release changes requested", trigger: "Sent when staff request changes to a release. Includes the review note.", build: function () { return releaseMessage("changes_requested"); } },
    { key: "release_takedown", name: "Release taken down", trigger: "Sent when staff set a release to Takedown.", build: function () { return releaseMessage("takedown"); } },
    { key: "promo_request_staff", name: "New promo request (staff notice)", trigger: "Sent to every staff account when an artist sends a promo request.", build: promoStaffMessage }
  ];
  function findTemplate(key) { return TEMPLATES.find(function (t) { return t.key === String(key || ""); }) || null; }
  function templateList() {
    return TEMPLATES.map(function (t) {
      const sample = t.build();
      return { key: t.key, name: t.name, trigger: t.trigger, format: sample.format, subject: sample.subject };
    });
  }
  function templateMessage(key) {
    const t = findTemplate(key);
    if (!t) return null;
    const m = t.build();
    return { template: t.key, subject: m.subject, text: m.text, html: m.html || "", format: m.format };
  }

  /* ----------------------------- custom email ------------------------------ */

  function customMessage(d) {
    d = d || {};
    const subject = cleanLine(d.subject).slice(0, 200);
    if (!subject) return { error: "Enter a subject." };
    const body = cleanText(d.body);
    if (!body) return { error: "Enter a message." };
    if (body.length > 10000) return { error: "The message is too long. Use 10,000 characters or less." };
    const preheader = cleanLine(d.preheader).slice(0, 200);
    const buttonText = cleanLine(d.buttonText).slice(0, 80);
    const rawUrl = cleanLine(d.buttonUrl);
    if (rawUrl) {
      if (!/^https?:\/\//i.test(rawUrl)) return { error: "The button link must start with https:// or http://." };
      if (rawUrl.length > 500) return { error: "The button link is too long." };
    }
    const buttonUrl = rawUrl || (buttonText ? siteUrl + "/dashboard/" : "");
    const msg = email.customEmail({
      siteUrl: siteUrl, subject: subject, body: body, preheader: preheader,
      buttonText: buttonText, buttonUrl: buttonUrl || (siteUrl + "/dashboard/")
    });
    return { subject: msg.subject, text: msg.text, html: msg.html };
  }

  function messageFromBody(d) {
    const isTemplate = String(d.mode || "custom") === "template";
    if (isTemplate) {
      const key = String(d.template || "");
      const t = findTemplate(key);
      if (!t) return { error: "Choose a built-in template." };
      const msg = templateMessage(key);
      return { mode: "template", template: key, subject: msg.subject, text: msg.text, html: msg.html, format: msg.format };
    }
    const msg = customMessage(d);
    if (msg.error) return msg;
    return { mode: "custom", template: "", subject: msg.subject, text: msg.text, html: msg.html, format: "html" };
  }

  /* --------------------------- send and log helpers ------------------------- */

  async function resolveRecipients(d) {
    const mode = String((d && d.recipientMode) || "one");
    if (mode === "one") {
      const id = String((d && d.accountId) || "").trim();
      if (!id) return { error: "Choose an account." };
      const r = await pool.query("SELECT id, name, email, plan FROM users WHERE id = $1", [id]);
      if (!r.rows.length) return { error: "Account not found." };
      return { recipients: r.rows, label: "one account" };
    }
    if (mode === "all") {
      const r = await pool.query("SELECT id, name, email, plan FROM users ORDER BY created_at ASC, id ASC");
      return { recipients: r.rows, label: "all accounts" };
    }
    if (mode === "plan") {
      const planId = String((d && d.plan) || "").trim();
      if (!planById(planId)) return { error: "Choose a plan." };
      const r = await pool.query("SELECT id, name, email, plan FROM users WHERE plan = $1 ORDER BY created_at ASC, id ASC", [planId]);
      return { recipients: r.rows, label: "plan " + planId };
    }
    if (mode === "emails") {
      const tokens = parseAddressList(d && d.emails);
      const seen = {};
      const recipients = [];
      tokens.forEach(function (addr) {
        const key = addr.toLowerCase();
        if (!validEmail(addr) || seen[key]) return;
        seen[key] = true;
        recipients.push({ email: addr });
      });
      if (!recipients.length) return { error: "Enter at least one valid email address." };
      return { recipients: recipients, label: "listed email addresses" };
    }
    return { error: "Choose who to send to." };
  }

  // Splits a plain address list on commas, spaces, semicolons or new lines.
  // Accepts a string or an array of strings. Keeps valid addresses only.
  function parseAddressList(input) {
    let raw = "";
    if (Array.isArray(input)) raw = input.map(function (x) { return String(x == null ? "" : x); }).join("\n");
    else raw = String(input == null ? "" : input);
    return raw.split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  }

  function uniqueEmails(recipients) {
    const seen = {};
    const out = [];
    (recipients || []).forEach(function (r) {
      const addr = String((r && r.email) || "").trim();
      const key = addr.toLowerCase();
      if (!validEmail(addr) || seen[key]) return;
      seen[key] = true;
      out.push(addr);
    });
    return out;
  }

  async function sendAndLog(actor, message, emails, isTest) {
    let sent = 0, failed = 0, skipped = 0;
    const errors = [];
    for (const to of emails) {
      let res;
      try {
        res = await mail.send({ to: to, subject: message.subject, text: message.text, html: message.html || "" });
      } catch (e) {
        res = { ok: false, error: String(e && e.message || e) };
      }
      if (res && res.ok) sent++;
      else if (res && res.skipped) skipped++;
      else {
        failed++;
        if (errors.length < 5) errors.push({ to: to, error: (res && res.error) || "Could not send." });
      }
    }
    const id = uid("eml");
    await pool.query(
      "INSERT INTO email_log (id, staff_id, staff_name, staff_email, subject, recipient_count, mode, template, is_test, recipients, sent_count, failed_count, skipped_count) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13)",
      [id, actor.id || "", actor.name || "", actor.email || "", message.subject, emails.length, message.mode, message.template || "", !!isTest,
        JSON.stringify(emails), sent, failed, skipped]
    );
    return { id: id, recipientCount: emails.length, sent: sent, failed: failed, skipped: skipped, errors: errors };
  }

  async function listLog() {
    const r = await pool.query("SELECT * FROM email_log ORDER BY created_at DESC, id DESC LIMIT " + LOG_LIMIT);
    return r.rows.map(function (row) {
      let recipients = [];
      try { recipients = Array.isArray(row.recipients) ? row.recipients : JSON.parse(row.recipients || "[]"); } catch (e) { recipients = []; }
      return {
        id: row.id,
        createdAt: iso(row.created_at),
        staffName: row.staff_name || "",
        staffEmail: row.staff_email || "",
        subject: row.subject || "",
        recipientCount: Number(row.recipient_count) || 0,
        mode: row.mode === "template" ? "template" : "custom",
        template: row.template || "",
        templateName: (findTemplate(row.template) || {}).name || "",
        isTest: !!row.is_test,
        recipients: Array.isArray(recipients) ? recipients.filter(function (x) { return typeof x === "string"; }) : [],
        sentCount: Number(row.sent_count) || 0,
        failedCount: Number(row.failed_count) || 0,
        skippedCount: Number(row.skipped_count) || 0
      };
    });
  }

  /* -------------------------------- handlers ------------------------------- */

  async function handleList(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const [accounts, log] = await Promise.all([
      pool.query("SELECT id, name, email, plan FROM users ORDER BY created_at DESC, id DESC"),
      listLog()
    ]);
    sendJson(res, 200, {
      status: mailStatus(),
      plans: CFG.plans.map(function (p) { return { id: p.id, name: p.name, price: p.price }; }),
      accounts: accounts.rows.map(function (u) { return { id: u.id, name: u.name || "", email: u.email || "", plan: u.plan || "free" }; }),
      templates: templateList(),
      log: log,
      siteUrl: siteUrl,
      defaultButtonUrl: siteUrl + "/dashboard/"
    });
  }

  async function handlePreview(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    if (String(d.mode || "custom") === "template") {
      const key = String(d.template || "");
      const msg = templateMessage(key);
      if (!msg) return fail(res, 400, "Choose a built-in template.");
      return sendJson(res, 200, { ok: true, preview: msg });
    }
    const msg = customMessage(d);
    if (msg.error) return fail(res, 400, msg.error);
    sendJson(res, 200, { ok: true, preview: { subject: msg.subject, text: msg.text, html: msg.html, format: "html" } });
  }

  async function handleSend(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const message = messageFromBody(d);
    if (message.error) return fail(res, 400, message.error);
    const who = await resolveRecipients(d);
    if (who.error) return fail(res, 400, who.error);
    const emails = uniqueEmails(who.recipients);
    if (!emails.length) return fail(res, 400, "No recipients match this choice. Choose at least one account or email address.");
    if (emails.length > MAX_RECIPIENTS) return fail(res, 400, "Too many recipients (" + emails.length + "). The limit is " + MAX_RECIPIENTS + ".");
    const result = await sendAndLog(actor, message, emails, false);
    sendJson(res, 200, Object.assign({ ok: true, mode: message.mode, template: message.template || "", subject: message.subject }, result));
  }

  async function handleTest(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const emailAddr = String(actor.email || "").trim();
    if (!validEmail(emailAddr)) return fail(res, 400, "Your staff account has no valid email address.");
    const message = messageFromBody(d);
    if (message.error) return fail(res, 400, message.error);
    // Test sends always go to the signed-in staff account only.
    const result = await sendAndLog(actor, message, [emailAddr], true);
    sendJson(res, 200, Object.assign({ ok: true, to: emailAddr, mode: message.mode, template: message.template || "", subject: message.subject }, result));
  }

  async function handle(req, res, p, method) {
    if (p.indexOf("/api/admin/email") !== 0) return false;
    if (method === "GET" && p === "/api/admin/email") { await handleList(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/preview") { await handlePreview(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/send") { await handleSend(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/test") { await handleTest(req, res); return true; }
    return false;
  }

  return { handle: handle, mailStatus: mailStatus, templateList: templateList, templateMessage: templateMessage, customMessage: customMessage };
};
