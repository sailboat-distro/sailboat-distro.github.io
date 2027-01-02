/* Sailboat — staff Email tab: compose, built-in templates, test sends and send log.
 * Staff routes:
 *   GET  /api/admin/email          mail status, accounts, plans, templates, schedules, alerts, log
 *   POST /api/admin/email/preview  render a custom email or a template preview
 *   POST /api/admin/email/send     send a custom email or a template to accounts or plain email addresses
 *   POST /api/admin/email/test     send only to the signed-in staff account
 * New routes (schedules, template editor, alerts, log detail, tick) live in server/email-center.js.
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
  const center = deps.center;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");

  const MAX_RECIPIENTS = 500;

  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim()); }
  function planById(id) { return CFG.plans.find(function (p) { return p.id === id; }) || null; }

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
      replyTo: cfg.replyTo || "",
      host: provider === "brevo" ? (cfg.host || "") : "",
      port: provider === "brevo" ? (Number(cfg.port) || 0) : 0,
      webhookConfigured: !!String(process.env.BREVO_WEBHOOK_SECRET || "").trim(),
      staffAlertEmail: String(process.env.STAFF_ALERT_EMAIL || "").trim() || "softmapyt@gmail.com",
      discordConfigured: !!String(process.env.DISCORD_WEBHOOK_URL || "").trim()
    };
  }

  /* ------------------------ built-in email templates ----------------------- */

  async function asyncTemplateList() { return await center.templateListWithState(); }
  async function templateList() { return await center.templateListWithState(); }
  function findTemplate(key) { return center.templates.find(key); }
  function templateMessage(key) {
    const t = findTemplate(key);
    if (!t) return null;
    const preview = center.previewTemplate(t.key);
    if (!preview) return null;
    return { template: t.key, subject: preview.subject, text: preview.text, html: preview.html || "", format: preview.format || "html" };
  }

  async function previewForBody(d) {
    const isTemplate = String(d.mode || "custom") === "template";
    if (isTemplate) {
      const key = String(d.template || "");
      if (!findTemplate(key)) return { error: "Choose a built-in template." };
      const fields = d.override && typeof d.override === "object" ? d.override : null;
      const preview = fields ? center.previewTemplate(key, fields) : templateMessage(key);
      if (!preview) return { error: "Choose a built-in template." };
      return { preview: { subject: preview.subject, text: preview.text, html: preview.html || "", format: preview.format || "html" } };
    }
    const preview = center.previewCustom(d);
    if (preview.error) return { error: preview.error };
    return { preview: preview };
  }

  /* -------------------------------- handlers ------------------------------- */

  async function handleList(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const [accounts, log, schedules, templates, alerts, suppressed] = await Promise.all([
      pool.query("SELECT id, name, email, plan FROM users ORDER BY created_at DESC, id DESC"),
      center.listLog(),
      center.listSchedules(),
      asyncTemplateList(),
      center.getAlertSettings(),
      center.allSuppressed()
    ]);
    const cfg = mail.config ? mail.config() : {};
    const status = mailStatus();
    sendJson(res, 200, {
      status: status,
      plans: CFG.plans.map(function (p) { return { id: p.id, name: p.name, price: p.price }; }),
      accounts: accounts.rows.map(function (u) { return { id: u.id, name: u.name || "", email: u.email || "", plan: u.plan || "free" }; }),
      templates: templates,
      log: log,
      schedules: schedules,
      alerts: alerts,
      suppressed: suppressed.map(function (s) { return s.email; }),
      tokens: center.templates.TOKEN_KEYS,
      tokensLine: center.templates.tokensLine,
      replyTo: cfg.replyTo || mail.defaultReplyTo(),
      siteUrl: siteUrl,
      defaultButtonUrl: siteUrl + "/dashboard/"
    });
  }

  async function handlePreview(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const out = await previewForBody(body.data || {});
    if (out.error) return fail(res, 400, out.error);
    sendJson(res, 200, { ok: true, preview: out.preview });
  }

  async function handleSend(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const isTemplate = String(d.mode || "custom") === "template";
    let opts;
    if (isTemplate) {
      const key = String(d.template || "");
      if (!findTemplate(key)) return fail(res, 400, "Choose a built-in template.");
      opts = { isTemplate: true, templateKey: key };
    } else {
      const v = center.validateCompose(d);
      if (v.error) return fail(res, 400, v.error);
      opts = { isTemplate: false, fields: v.fields };
    }
    const spec = center.recipientSpec(d);
    const who = await center.resolveRecipients(spec);
    if (who.error) return fail(res, 400, who.error);
    const emails = center.validUniqueEmails(who.recipients.map(function (r) { return r.email; }));
    if (!emails.length) return fail(res, 400, "No recipients match this choice. Choose at least one account or email address.");
    if (emails.length > MAX_RECIPIENTS) return fail(res, 400, "Too many recipients (" + emails.length + "). The limit is " + MAX_RECIPIENTS + ".");
    const result = await center.sendCustom({
      actor: actor, isTemplate: opts.isTemplate, templateKey: opts.templateKey, fields: opts.fields,
      recipients: who.recipients, replyTo: d.replyTo || ""
    });
    if (result.error) return fail(res, 400, result.error);
    sendJson(res, 200, Object.assign({ ok: true }, result));
  }

  async function handleTest(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const emailAddr = String(actor.email || "").trim();
    if (!validEmail(emailAddr)) return fail(res, 400, "Your staff account has no valid email address.");
    const isTemplate = String(d.mode || "custom") === "template";
    let opts;
    if (isTemplate) {
      const key = String(d.template || "");
      if (!findTemplate(key)) return fail(res, 400, "Choose a built-in template.");
      opts = { isTemplate: true, templateKey: key };
    } else {
      const v = center.validateCompose(d);
      if (v.error) return fail(res, 400, v.error);
      opts = { isTemplate: false, fields: v.fields };
    }
    // Test sends always go to the signed-in staff account only.
    const result = await center.sendCustom({
      actor: actor, isTest: true, isTemplate: opts.isTemplate, templateKey: opts.templateKey, fields: opts.fields,
      recipients: [{ email: emailAddr, name: actor.name || "", plan: actor.plan || "" }], replyTo: d.replyTo || ""
    });
    if (result.error) return fail(res, 400, result.error);
    sendJson(res, 200, Object.assign({ ok: true, to: emailAddr }, result));
  }

  async function handle(req, res, p, method) {
    if (p.indexOf("/api/admin/email") !== 0) return false;
    if (method === "GET" && p === "/api/admin/email") { await handleList(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/preview") { await handlePreview(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/send") { await handleSend(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/test") { await handleTest(req, res); return true; }
    return false;
  }

  return { handle: handle, mailStatus: mailStatus, templateList: templateList, templateMessage: templateMessage };
};
