/* Sailboat — email center: queue, schedules, sequences, editable templates, suppression,
 * unsubscribe, Brevo webhook, presale "out now", staff alerts, expiry warnings and win-back.
 * One small tick (started in server/index.js, every minute) sends due work in small batches.
 * Mail always goes through server/mail.js (Reply-To, suppression check, Resend/Brevo/skip).
 */
"use strict";
const crypto = require("crypto");
const CFG = require("../assets/js/config.js");

module.exports = function createEmailCenter(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const mail = deps.mail;
  const email = deps.email;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");
  const templates = require("./email-templates.js")({ email: email, siteUrl: siteUrl });

  const DIRECT_MAX = 10;      // sends done inline before the rest waits in the queue
  const QUEUE_BATCH = 10;     // queue rows sent per tick
  const DAILY_DEFAULT = 280;  // under Brevo's free ~300/day limit
  const LOG_LIMIT = 100;
  const MODES = ["custom", "template", "test", "sequence", "presale", "warning", "winback", "alert"];
  const ALERT_TYPES = [
    { key: "release_submitted", label: "New release submitted for review" },
    { key: "plan_request", label: "New plan request" },
    { key: "payout_request", label: "New payout request" },
    { key: "promo_request", label: "New promo request" },
    { key: "signup", label: "New account signup" }
  ];
  const SEQUENCE_STEPS = [
    { step: 1, days: 1, key: "sequence_day1" },
    { step: 3, days: 3, key: "sequence_day3" },
    { step: 7, days: 7, key: "sequence_day7" }
  ];

  function iso(v) { if (!v) return ""; return v instanceof Date ? v.toISOString() : String(v); }
  function todayISO() { return new Date().toISOString().slice(0, 10); }
  function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").replace(/\u0000/g, "").trim(); }
  function cleanText(s) { return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim(); }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim()); }
  function planById(id) { return CFG.plans.find(function (p) { return p.id === id; }) || null; }
  function planName(id) { const p = planById(id); return p ? p.name : (id || ""); }
  function parseJson(v, fallback) {
    if (Array.isArray(v) || (v && typeof v === "object")) return v;
    try { const x = JSON.parse(v == null ? "" : String(v)); return x == null ? fallback : x; } catch (e) { return fallback; }
  }
  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }
  function alertEmail() { return String(process.env.STAFF_ALERT_EMAIL || "").trim() || "softmapyt@gmail.com"; }
  function discordEnvWebhook() { return String(process.env.DISCORD_WEBHOOK_URL || "").trim(); }
  function dailyCap() { return Number(process.env.EMAIL_DAILY_CAP) || DAILY_DEFAULT; }

  /* --------------------------- suppression list ----------------------------- */

  async function isSuppressed(addr) {
    const a = String(addr || "").trim().toLowerCase();
    if (!a) return false;
    const r = await pool.query("SELECT 1 FROM email_suppression WHERE email = $1 LIMIT 1", [a]);
    return r.rows.length > 0;
  }
  async function suppress(addr, reason) {
    const a = String(addr || "").trim().toLowerCase();
    if (!validEmail(a)) return false;
    const why = ["hard_bounce", "unsubscribe", "spam"].indexOf(String(reason || "")) !== -1 ? String(reason) : "unsubscribe";
    await pool.query("INSERT INTO email_suppression (email, reason) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING", [a, why]);
    return true;
  }
  async function suppressedAmong(emails) {
    const list = [];
    const seen = {};
    (emails || []).forEach(function (e) {
      const a = String(e || "").trim().toLowerCase();
      if (a && !seen[a]) { seen[a] = true; list.push(a); }
    });
    if (!list.length) return [];
    const out = [];
    for (let i = 0; i < list.length; i += 200) {
      const chunk = list.slice(i, i + 200);
      const ph = chunk.map(function (_, j) { return "$" + (j + 1); }).join(",");
      const r = await pool.query("SELECT email FROM email_suppression WHERE email IN (" + ph + ")", chunk);
      r.rows.forEach(function (row) { out.push(String(row.email || "").toLowerCase()); });
    }
    return out;
  }
  async function allSuppressed() {
    const r = await pool.query("SELECT email, reason, created_at FROM email_suppression ORDER BY created_at DESC LIMIT 5000");
    return r.rows.map(function (row) { return { email: row.email, reason: row.reason || "unsubscribe", createdAt: iso(row.created_at) }; });
  }

  /* --------------------------- unsubscribe tokens --------------------------- */

  function signSecret() {
    return String(process.env.UNSUBSCRIBE_SECRET || process.env.BREVO_WEBHOOK_SECRET || process.env.SMTP_PASS || "sailboat-unsubscribe");
  }
  function signEmail(addr) {
    const a = String(addr || "").trim().toLowerCase();
    const sig = crypto.createHmac("sha256", signSecret()).update(a).digest("hex").slice(0, 32);
    return Buffer.from(a, "utf8").toString("base64url") + "." + sig;
  }
  function verifyToken(token) {
    const parts = String(token || "").split(".");
    if (parts.length !== 2) return "";
    try {
      const addr = Buffer.from(parts[0], "base64url").toString("utf8").trim().toLowerCase();
      if (!validEmail(addr)) return "";
      const want = crypto.createHmac("sha256", signSecret()).update(addr).digest("hex").slice(0, 32);
      const got = String(parts[1] || "");
      if (want.length !== got.length) return "";
      if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return "";
      return addr;
    } catch (e) { return ""; }
  }
  function unsubscribeUrl(addr) { return siteUrl + "/unsubscribe?t=" + encodeURIComponent(signEmail(addr)); }

  /* ------------------------- template override store ------------------------ */

  function overrideOut(row) {
    if (!row) return null;
    return {
      key: row.key,
      subject: row.subject || "",
      preheader: row.preheader || "",
      body: row.body || "",
      buttonText: row.button_text || row.button_label || "",
      buttonLink: row.button_link || "",
      updatedBy: row.updated_by || "",
      updatedAt: iso(row.updated_at)
    };
  }
  async function getOverride(key) {
    const r = await pool.query("SELECT * FROM email_templates WHERE key = $1", [String(key || "")]);
    return r.rows[0] || null;
  }
  async function getOverrides() {
    const r = await pool.query("SELECT * FROM email_templates");
    const map = {};
    r.rows.forEach(function (row) { map[row.key] = row; });
    return map;
  }
  async function saveTemplate(actor, key, d) {
    const t = templates.find(key);
    if (!t) return { error: "Choose a built-in template." };
    d = d || {};
    const subject = cleanLine(d.subject).slice(0, 200);
    const preheader = cleanLine(d.preheader).slice(0, 200);
    const body = cleanText(d.body);
    const buttonText = cleanLine(d.buttonText).slice(0, 80);
    const buttonLink = cleanLine(d.buttonLink);
    if (body.length > 10000) return { error: "The message is too long. Use 10,000 characters or less." };
    if (buttonLink && !/^https?:\/\//i.test(buttonLink)) return { error: "The button link must start with https:// or http://." };
    if (buttonLink.length > 500) return { error: "The button link is too long." };
    if (!subject && !preheader && !body && !buttonText && !buttonLink) {
      await pool.query("DELETE FROM email_templates WHERE key = $1", [t.key]);
      return { ok: true, reset: true };
    }
    await pool.query(
      "INSERT INTO email_templates (key, subject, preheader, body, button_text, button_label, button_link, updated_by, updated_at) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now()) " +
      "ON CONFLICT (key) DO UPDATE SET subject = EXCLUDED.subject, preheader = EXCLUDED.preheader, body = EXCLUDED.body, " +
      "button_text = EXCLUDED.button_text, button_label = EXCLUDED.button_label, button_link = EXCLUDED.button_link, " +
      "updated_by = EXCLUDED.updated_by, updated_at = now()",
      [t.key, subject, preheader, body, buttonText, "", buttonLink, (actor && (actor.name || actor.email)) || "staff"]
    );
    return { ok: true, custom: overrideOut(await getOverride(t.key)) };
  }
  async function resetTemplate(key) {
    const t = templates.find(key);
    if (!t) return { error: "Choose a built-in template." };
    await pool.query("DELETE FROM email_templates WHERE key = $1", [t.key]);
    return { ok: true, reset: true };
  }
  async function templateInfo(key) {
    const t = templates.find(key);
    if (!t) return null;
    const def = templates.defaultFields(key);
    const ov = overrideOut(await getOverride(key));
    const preview = templates.render(key, { unsubscribe_url: templates.defaultData().unsubscribe_url }, await getOverride(key));
    return {
      key: t.key, name: t.name, trigger: t.trigger, category: t.category, marketing: !!t.marketing,
      defaultFields: def, custom: ov, preview: preview
    };
  }
  async function templateListWithState() {
    const ovs = await getOverrides();
    return templates.list().map(function (x) {
      const ov = ovs[x.key];
      return Object.assign({}, x, {
        customized: !!ov,
        subject: ov && ov.subject ? ov.subject : x.defaultSubject,
        updatedBy: ov ? (ov.updated_by || "") : "",
        updatedAt: ov ? iso(ov.updated_at) : ""
      });
    });
  }

  async function renderTemplateFor(key, data, opts) {
    const ov = await getOverride(key);
    const d = Object.assign({}, data || {});
    if (opts && opts.to) d.unsubscribe_url = unsubscribeUrl(opts.to);
    if (opts && opts.unsubscribe_url) d.unsubscribe_url = opts.unsubscribe_url;
    if (!d.dashboard_url) d.dashboard_url = siteUrl + "/dashboard/";
    return templates.render(key, d, ov);
  }

  // Preview a template with sample values and optional unsaved editor fields.
  function previewTemplate(key, draftFields) {
    const t = templates.find(key);
    if (!t) return null;
    const ov = draftFields && typeof draftFields === "object" ? {
      subject: cleanLine(draftFields.subject), preheader: cleanLine(draftFields.preheader),
      body: cleanText(draftFields.body), button_text: cleanLine(draftFields.buttonText), button_link: cleanLine(draftFields.buttonLink)
    } : null;
    const sample = templates.defaultData();
    return templates.render(key, { unsubscribe_url: sample.unsubscribe_url }, ov);
  }

  /* ------------------------------ custom compose ---------------------------- */

  function validateCompose(d) {
    d = d || {};
    const subject = cleanLine(d.subject).slice(0, 200);
    if (!subject) return { error: "Enter a subject." };
    const body = cleanText(d.body);
    if (!body) return { error: "Enter a message." };
    if (body.length > 10000) return { error: "The message is too long. Use 10,000 characters or less." };
    const buttonText = cleanLine(d.buttonText).slice(0, 80);
    const rawUrl = cleanLine(d.buttonUrl);
    if (rawUrl) {
      if (!/^https?:\/\//i.test(rawUrl)) return { error: "The button link must start with https:// or http://." };
      if (rawUrl.length > 500) return { error: "The button link is too long." };
    }
    const replyTo = cleanLine(d.replyTo);
    if (replyTo && !validEmail(replyTo)) return { error: "Enter a valid reply-to email address." };
    return { fields: { subject: subject, preheader: cleanLine(d.preheader).slice(0, 200), body: body, buttonText: buttonText, buttonUrl: rawUrl || (buttonText ? siteUrl + "/dashboard/" : ""), replyTo: replyTo } };
  }
  function previewCustom(d) {
    const v = validateCompose(d);
    if (v.error) return v;
    const msg = templates.renderCustom(v.fields, {}, {});
    return { subject: msg.subject, text: msg.text, html: msg.html, format: "html" };
  }

  function parseAddressList(input) {
    let raw = "";
    if (Array.isArray(input)) raw = input.map(function (x) { return String(x == null ? "" : x); }).join("\n");
    else raw = String(input == null ? "" : input);
    return raw.split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  }
  function validUniqueEmails(input) {
    const seen = {};
    const out = [];
    (Array.isArray(input) ? input : parseAddressList(input)).forEach(function (raw) {
      const a = String(raw == null ? "" : raw).trim();
      const k = a.toLowerCase();
      if (!validEmail(a) || seen[k]) return;
      seen[k] = true;
      out.push(a);
    });
    return out;
  }

  function recipientSpec(d) {
    d = d || {};
    let mode = String(d.recipientMode || "one");
    if (["one", "all", "plan", "emails"].indexOf(mode) === -1) mode = "one";
    return {
      recipientMode: mode,
      accountId: String(d.accountId || "").trim(),
      plan: String(d.plan || "").trim(),
      emails: mode === "emails" ? validUniqueEmails(d.emails) : []
    };
  }
  async function resolveRecipients(spec) {
    const mode = spec && spec.recipientMode ? spec.recipientMode : "one";
    if (mode === "one") {
      const id = String((spec && spec.accountId) || "").trim();
      if (!id) return { error: "Choose an account." };
      const r = await pool.query("SELECT id, name, email, plan FROM users WHERE id = $1", [id]);
      if (!r.rows.length) return { error: "Account not found." };
      return { recipients: r.rows.map(cleanRecip), label: "one account" };
    }
    if (mode === "all") {
      const r = await pool.query("SELECT id, name, email, plan FROM users ORDER BY created_at ASC, id ASC");
      return { recipients: r.rows.map(cleanRecip), label: "all accounts" };
    }
    if (mode === "plan") {
      const planId = String((spec && spec.plan) || "").trim();
      if (!planById(planId)) return { error: "Choose a plan." };
      const r = await pool.query("SELECT id, name, email, plan FROM users WHERE plan = $1 ORDER BY created_at ASC, id ASC", [planId]);
      return { recipients: r.rows.map(cleanRecip), label: "plan " + planId };
    }
    if (mode === "emails") {
      const list = validUniqueEmails(spec && spec.emails);
      if (!list.length) return { error: "Enter at least one valid email address." };
      return { recipients: list.map(function (e) { return { email: e }; }), label: "listed email addresses" };
    }
    return { error: "Choose who to send to." };
  }
  function cleanRecip(u) { return { id: u.id || "", name: u.name || "", email: String(u.email || "").trim(), plan: u.plan || "free" }; }

  /* ------------------------------ log helpers ------------------------------- */

  async function insertLog(o) {
    const id = uid("eml");
    const recipients = Array.isArray(o.recipients) ? o.recipients : [];
    await pool.query(
      "INSERT INTO email_log (id, staff_id, staff_name, staff_email, subject, recipient_count, mode, template, is_test, recipients, sent_count, failed_count, skipped_count, queued_count, reply_to) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
      [id, (o.actor && o.actor.id) || "", (o.actor && o.actor.name) || "", (o.actor && o.actor.email) || "",
        o.subject || "", Number(o.recipientCount != null ? o.recipientCount : recipients.length) || 0,
        o.mode || "custom", o.template || "", !!o.isTest, JSON.stringify(recipients),
        Number(o.sent) || 0, Number(o.failed) || 0, Number(o.skipped) || 0, Number(o.queued) || 0, o.replyTo || ""]
    );
    return id;
  }
  async function recordMessage(messageId, logId, addr) {
    if (!messageId) return;
    try {
      await pool.query("INSERT INTO email_messages (message_id, log_id, email) VALUES ($1, $2, $3) ON CONFLICT (message_id) DO NOTHING", [String(messageId), logId || "", String(addr || "").toLowerCase()]);
    } catch (e) { /* never block mail on a bookkeeping error */ }
  }
  async function adjustLog(logId, delta) {
    if (!logId) return;
    const sets = [];
    const vals = [];
    let i = 1;
    if (delta.sent) { sets.push("sent_count = sent_count + $" + i); vals.push(delta.sent); i++; }
    if (delta.failed) { sets.push("failed_count = failed_count + $" + i); vals.push(delta.failed); i++; }
    if (delta.skipped) { sets.push("skipped_count = skipped_count + $" + i); vals.push(delta.skipped); i++; }
    if (delta.queued) { sets.push("queued_count = queued_count + $" + i); vals.push(delta.queued); i++; }
    if (delta.unqueue) sets.push("queued_count = GREATEST(queued_count - 1, 0)");
    if (!sets.length) return;
    vals.push(logId);
    await pool.query("UPDATE email_log SET " + sets.join(", ") + " WHERE id = $" + i, vals);
  }

  function logOut(row, stats) {
    let recipients = [];
    try { recipients = Array.isArray(row.recipients) ? row.recipients : JSON.parse(row.recipients || "[]"); } catch (e) { recipients = []; }
    const mode = row.is_test ? "test" : (MODES.indexOf(row.mode) !== -1 ? row.mode : "custom");
    return {
      id: row.id,
      createdAt: iso(row.created_at),
      staffName: row.staff_name || "",
      staffEmail: row.staff_email || "",
      subject: row.subject || "",
      recipientCount: Number(row.recipient_count) || 0,
      mode: mode,
      template: row.template || "",
      templateName: (templates.find(row.template) || {}).name || "",
      isTest: !!row.is_test,
      recipients: Array.isArray(recipients) ? recipients.filter(function (x) { return typeof x === "string"; }) : [],
      sentCount: Number(row.sent_count) || 0,
      failedCount: Number(row.failed_count) || 0,
      skippedCount: Number(row.skipped_count) || 0,
      queuedCount: Number(row.queued_count) || 0,
      replyTo: row.reply_to || "",
      stats: stats || { delivered: 0, bounced: 0, opened: 0, clicked: 0 }
    };
  }
  function eventCounts(rows) {
    const s = { delivered: 0, bounced: 0, opened: 0, clicked: 0 };
    (rows || []).forEach(function (e) {
      const n = Number(e.n) || 1;
      const ev = String(e.event || "");
      if (ev === "delivered") s.delivered += n;
      else if (ev === "hard_bounce" || ev === "soft_bounce" || ev === "blocked") s.bounced += n;
      else if (ev === "opened") s.opened += n;
      else if (ev === "click" || ev === "clicked") s.clicked += n;
    });
    return s;
  }
  async function listLog() {
    const r = await pool.query("SELECT * FROM email_log ORDER BY created_at DESC, id DESC LIMIT " + LOG_LIMIT);
    const ids = r.rows.map(function (x) { return x.id; });
    const stats = {};
    if (ids.length) {
      const ph = ids.map(function (_, i) { return "$" + (i + 1); }).join(",");
      const ev = await pool.query("SELECT log_id, event, count(*)::int AS n FROM email_events WHERE log_id IN (" + ph + ") GROUP BY log_id, event", ids);
      const byLog = {};
      ev.rows.forEach(function (row) { (byLog[row.log_id] || (byLog[row.log_id] = [])).push(row); });
      Object.keys(byLog).forEach(function (id) { stats[id] = eventCounts(byLog[id]); });
    }
    return r.rows.map(function (row) { return logOut(row, stats[row.id]); });
  }
  async function logDetail(id) {
    const r = await pool.query("SELECT * FROM email_log WHERE id = $1", [String(id || "")]);
    const row = r.rows[0];
    if (!row) return null;
    const [msgs, evs] = await Promise.all([
      pool.query("SELECT * FROM email_messages WHERE log_id = $1 ORDER BY created_at ASC", [row.id]),
      pool.query("SELECT * FROM email_events WHERE log_id = $1 ORDER BY created_at ASC, id ASC", [row.id])
    ]);
    const log = logOut(row, eventCounts(evs.rows.reduce(function (acc, e) { acc.push({ event: e.event, n: 1 }); return acc; }, [])));
    const byEmail = {};
    function slot(addr) {
      const a = String(addr || "").toLowerCase();
      if (!byEmail[a]) byEmail[a] = { email: a, messageId: "", events: [] };
      return byEmail[a];
    }
    log.recipients.forEach(function (addr) { slot(addr); });
    msgs.rows.forEach(function (m) { const s = slot(m.email); if (m.message_id) s.messageId = m.message_id; });
    evs.rows.forEach(function (e) {
      if (!e.email && !byEmail[String(e.email || "").toLowerCase()]) return;
      const s = slot(e.email);
      if (e.message_id && !s.messageId) s.messageId = e.message_id;
      s.events.push({ event: e.event, at: iso(e.occurred_at || e.created_at) });
    });
    return { log: log, recipients: Object.keys(byEmail).map(function (k) { return byEmail[k]; }) };
  }

  /* --------------------------------- queue ---------------------------------- */

  async function deliverOne(job) {
    try {
      const res = await mail.send({ to: job.to, subject: job.subject, text: job.text, html: job.html || "", replyTo: job.replyTo || "", messageId: job.messageId || undefined });
      return res || { ok: false, error: "Could not send." };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  async function enqueueJob(job) {
    const id = uid("emq");
    await pool.query(
      "INSERT INTO email_queue (id, log_id, to_email, subject, text, html, reply_to) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, job.logId || "", job.to, job.subject || "", job.text || "", job.html || "", job.replyTo || ""]
    );
    return id;
  }
  async function sentTodayCount() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const r = await pool.query("SELECT count(*)::int AS n FROM email_queue WHERE sent_at IS NOT NULL AND error = '' AND sent_at >= $1", [start]);
    return Number(r.rows[0] && r.rows[0].n) || 0;
  }
  async function drainQueue(max) {
    const limit = Math.max(1, Math.min(50, Number(max) || QUEUE_BATCH));
    const cap = dailyCap();
    let used = await sentTodayCount();
    let sent = 0, failed = 0, skipped = 0;
    const r = await pool.query("SELECT * FROM email_queue WHERE sent_at IS NULL AND failed_at IS NULL ORDER BY created_at ASC, id ASC LIMIT $1", [limit]);
    for (const row of r.rows) {
      if (used >= cap) break;
      const claim = await pool.query("UPDATE email_queue SET sent_at = now() WHERE id = $1 AND sent_at IS NULL AND failed_at IS NULL RETURNING id", [row.id]);
      if (!claim.rows.length) continue;
      if (await isSuppressed(row.to_email)) {
        await pool.query("UPDATE email_queue SET error = 'suppressed' WHERE id = $1", [row.id]);
        await adjustLog(row.log_id, { skipped: 1, unqueue: 1 });
        skipped++; continue;
      }
      const res = await deliverOne({ to: row.to_email, subject: row.subject, text: row.text, html: row.html, replyTo: row.reply_to });
      if (res.ok) {
        const mid = res.messageId || "";
        await pool.query("UPDATE email_queue SET message_id = $1, error = '' WHERE id = $2", [mid, row.id]);
        if (mid) await recordMessage(mid, row.log_id, row.to_email);
        await adjustLog(row.log_id, { sent: 1, unqueue: 1 });
        used++; sent++;
      } else if (res.skipped) {
        await pool.query("UPDATE email_queue SET error = 'skipped' WHERE id = $1", [row.id]);
        await adjustLog(row.log_id, { skipped: 1, unqueue: 1 });
        skipped++;
      } else {
        await pool.query("UPDATE email_queue SET failed_at = now(), error = $1 WHERE id = $2", [String(res.error || "Could not send.").slice(0, 300), row.id]);
        await adjustLog(row.log_id, { failed: 1, unqueue: 1 });
        failed++;
      }
    }
    return { sent: sent, failed: failed, skipped: skipped };
  }

  /* --------------------------- automatic template send ---------------------- */

  async function sendTemplate(opts) {
    opts = opts || {};
    const key = String(opts.key || "");
    const to = String(opts.to || "").trim();
    const mode = MODES.indexOf(opts.mode) !== -1 ? opts.mode : "template";
    if (!validEmail(to)) return { ok: false, error: "No valid recipient." };
    const msg = await renderTemplateFor(key, opts.data || {}, { to: to });
    if (!msg) return { ok: false, error: "Unknown template." };
    const actor = opts.actor || null;
    const data = Object.assign({}, opts.data || {});
    if (opts.suppressCheck !== false && await isSuppressed(to)) {
      const logId = await insertLog({ actor: actor, subject: msg.subject, mode: mode, template: key, recipients: [to], recipientCount: 1, skipped: 1 });
      return { ok: true, skipped: true, suppressed: true, logId: logId, subject: msg.subject };
    }
    const res = await deliverOne({ to: to, subject: msg.subject, text: msg.text, html: msg.html, replyTo: data.reply_to || (opts.replyTo || "") });
    const ok = !!(res && res.ok);
    const wasSkipped = !ok && !!(res && res.skipped);
    const failed = !ok && !wasSkipped;
    const logId = await insertLog({
      actor: actor, subject: msg.subject, mode: mode, template: key, recipients: [to], recipientCount: 1,
      sent: ok ? 1 : 0, skipped: wasSkipped ? 1 : 0, failed: failed ? 1 : 0
    });
    if (ok && res.messageId) await recordMessage(res.messageId, logId, to);
    return { ok: ok, skipped: wasSkipped, messageId: res && res.messageId, logId: logId, subject: msg.subject, error: res && res.error };
  }

  /* ------------------------- staff custom / template send ------------------- */

  function recipientDataFor(r) {
    if (r && typeof r === "object") {
      const name = String(r.name || "");
      const out = { name: name, first_name: name ? name.split(/\s+/)[0] : "", email: String(r.email || "") };
      if (r.plan) out.plan = planName(r.plan);
      if (name) out.label = name;
      return out;
    }
    return { email: String(r || "") };
  }
  async function renderForRecipient(opts, addr, recip) {
    const data = recipientDataFor(recip || { email: addr });
    if (!data.email) data.email = addr;
    if (opts.isTemplate) {
      return renderTemplateFor(opts.templateKey, data, { to: addr });
    }
    data.unsubscribe_url = unsubscribeUrl(addr);
    return templates.renderCustom(opts.fields, data, { unsubscribeUrl: data.unsubscribe_url });
  }
  // Sends a custom email or a built-in template to a list of recipients.
  // Small lists send inline; larger lists go to the queue in small batches.
  async function sendCustom(opts) {
    opts = opts || {};
    const isTest = !!opts.isTest;
    const isTemplate = !!opts.isTemplate;
    const actor = opts.actor || null;
    const replyTo = cleanLine(opts.replyTo || (opts.fields && opts.fields.replyTo) || "");
    if (replyTo && !validEmail(replyTo)) return { error: "Enter a valid reply-to email address." };
    const rawList = Array.isArray(opts.recipients) ? opts.recipients : [];
    const seen = {};
    const list = [];
    rawList.forEach(function (r) {
      const addr = String((r && typeof r === "object" ? r.email : r) || "").trim();
      const k = addr.toLowerCase();
      if (!validEmail(addr) || seen[k]) return;
      seen[k] = true;
      list.push(typeof r === "object" && r ? Object.assign({}, r, { email: addr }) : { email: addr });
    });
    if (!list.length) return { error: "No recipients match this choice. Choose at least one account or email address." };
    // Typed addresses may belong to an account: fill name and plan so tokens work.
    if (!isTemplate) {
      const missing = list.filter(function (r) { return !r.name && r.email; });
      if (missing.length) {
        const byEmail = {};
        for (let i = 0; i < missing.length; i += 100) {
          const chunk = missing.slice(i, i + 100);
          const ph = chunk.map(function (_, j) { return "$" + (j + 1); }).join(",");
          const ur = await pool.query("SELECT id, name, email, plan FROM users WHERE lower(email) IN (" + ph + ")", chunk.map(function (r) { return r.email.toLowerCase(); }));
          ur.rows.forEach(function (u) { byEmail[String(u.email || "").toLowerCase()] = u; });
        }
        list.forEach(function (r) {
          const u = byEmail[r.email.toLowerCase()];
          if (u) { r.name = u.name || r.name || ""; r.plan = r.plan || u.plan || ""; r.id = r.id || u.id || ""; }
        });
      }
    }
    const sup = await suppressedAmong(list.map(function (r) { return r.email; }));
    const supSet = {};
    sup.forEach(function (a) { supSet[a] = true; });
    const allowed = list.filter(function (r) { return !supSet[r.email.toLowerCase()]; });
    // Render the first message to learn the subject (each recipient gets its own tokens).
    const firstName = list[0].email;
    const firstMsg = await renderForRecipient({ isTemplate: isTemplate, templateKey: opts.templateKey, fields: opts.fields }, firstName, list[0]);
    if (!firstMsg) return { error: "Could not build the email." };
    const subject = firstMsg.subject;
    const mode = isTest ? "test" : (isTemplate ? "template" : "custom");
    const templateKey = isTemplate ? String(opts.templateKey || "") : "";
    const recipientCount = list.length;
    const errors = [];
    let sent = 0, failed = 0, skipped = 0, queued = 0;
    let logId = "";
    const delivered = [];
    if (isTest || allowed.length <= DIRECT_MAX) {
      for (const r of allowed) {
        const msg = await renderForRecipient({ isTemplate: isTemplate, templateKey: opts.templateKey, fields: opts.fields }, r.email, r);
        const res = await deliverOne({ to: r.email, subject: msg.subject, text: msg.text, html: msg.html, replyTo: replyTo });
        if (res.ok) { sent++; delivered.push({ email: r.email, messageId: res.messageId }); }
        else if (res.skipped) skipped++;
        else { failed++; if (errors.length < 5) errors.push({ to: r.email, error: res.error || "Could not send." }); }
      }
      skipped += sup.length;
      logId = await insertLog({
        actor: actor, subject: subject, mode: mode, template: templateKey, isTest: isTest,
        recipients: list.map(function (r) { return r.email; }), recipientCount: recipientCount,
        sent: sent, failed: failed, skipped: skipped, queued: 0, replyTo: replyTo
      });
      if (isTest) await pool.query("UPDATE email_log SET is_test = true WHERE id = $1", [logId]);
      for (const d of delivered) if (d.messageId) await recordMessage(d.messageId, logId, d.email);
    } else {
      // Big list: one log row, messages queued, first batch sent now, the rest by the tick.
      logId = await insertLog({
        actor: actor, subject: subject, mode: mode, template: templateKey, isTest: isTest,
        recipients: list.map(function (r) { return r.email; }), recipientCount: recipientCount,
        sent: 0, failed: 0, skipped: sup.length, queued: allowed.length, replyTo: replyTo
      });
      for (const r of allowed) {
        const msg = await renderForRecipient({ isTemplate: isTemplate, templateKey: opts.templateKey, fields: opts.fields }, r.email, r);
        await enqueueJob({ logId: logId, to: r.email, subject: msg.subject, text: msg.text, html: msg.html, replyTo: replyTo });
      }
      const drained = await drainQueue(DIRECT_MAX);
      const lr = await pool.query("SELECT sent_count, failed_count, skipped_count, queued_count FROM email_log WHERE id = $1", [logId]);
      const row = lr.rows[0] || {};
      sent = drained.sent;
      failed = drained.failed;
      skipped = sup.length + drained.skipped;
      queued = Number(row.queued_count) || 0;
    }
    return {
      logId: logId, mode: mode, template: templateKey, subject: subject,
      recipientCount: recipientCount, sent: sent, failed: failed, skipped: skipped,
      queued: queued, suppressedCount: sup.length, errors: errors
    };
  }

  /* ------------------------------ schedules --------------------------------- */

  function scheduleOut(row) {
    const payload = parseJson(row.recipient_payload, {}) || {};
    const recips = parseJson(row.recipients, []) || [];
    return {
      id: row.id,
      status: row.status,
      subject: row.subject || "",
      preheader: row.preheader || "",
      body: row.body || "",
      buttonText: row.button_text || "",
      buttonUrl: row.button_url || "",
      replyTo: row.reply_to || "",
      recipientMode: row.recipient_mode || "one",
      recipientPayload: {
        recipientMode: payload.recipientMode || row.recipient_mode || "one",
        accountId: payload.accountId || "",
        plan: payload.plan || "",
        emails: Array.isArray(payload.emails) ? payload.emails : []
      },
      recipientCount: Array.isArray(recips) ? recips.length : 0,
      recipients: Array.isArray(recips) ? recips : [],
      scheduledAt: iso(row.scheduled_at),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      sentAt: iso(row.sent_at),
      error: row.error || "",
      logId: row.log_id || "",
      createdBy: row.created_by || ""
    };
  }
  async function listSchedules() {
    const r = await pool.query("SELECT * FROM email_schedules WHERE status IN ('draft', 'scheduled', 'failed', 'sending') ORDER BY updated_at DESC, id DESC LIMIT 100");
    return r.rows.map(scheduleOut);
  }
  async function saveSchedule(actor, d, asSchedule) {
    d = d || {};
    const v = validateCompose(d);
    if (v.error) return { error: v.error };
    const spec = recipientSpec(d);
    const who = await resolveRecipients(spec);
    if (who.error) return { error: who.error };
    let scheduledAt = null;
    if (asSchedule) {
      const raw = d.scheduledAt;
      const t = raw ? new Date(String(raw)) : null;
      if (!t || isNaN(t.getTime())) return { error: "Choose a date and time to schedule the email." };
      scheduledAt = t.toISOString();
    }
    const recips = who.recipients.map(function (r) { return r.email; });
    const fields = v.fields;
    const status = asSchedule ? "scheduled" : "draft";
    const existingId = String(d.id || "").trim();
    if (existingId) {
      const cur = await pool.query("SELECT * FROM email_schedules WHERE id = $1", [existingId]);
      if (!cur.rows.length) return { error: "Scheduled email not found." };
      if (["draft", "scheduled", "failed"].indexOf(cur.rows[0].status) === -1) return { error: "This email was already sent or canceled." };
      const r = await pool.query(
        "UPDATE email_schedules SET status = $1, subject = $2, preheader = $3, body = $4, button_text = $5, button_url = $6, reply_to = $7, " +
        "recipient_mode = $8, recipient_payload = $9, recipients = $10, scheduled_at = $11, updated_at = now(), error = '' WHERE id = $12 RETURNING *",
        [status, fields.subject, fields.preheader, fields.body, fields.buttonText, fields.buttonUrl, fields.replyTo,
          spec.recipientMode, JSON.stringify(spec), JSON.stringify(recips), scheduledAt, existingId]
      );
      return { ok: true, schedule: scheduleOut(r.rows[0]) };
    }
    const id = uid("ems");
    const r = await pool.query(
      "INSERT INTO email_schedules (id, status, subject, preheader, body, button_text, button_url, reply_to, recipient_mode, recipient_payload, recipients, scheduled_at, created_by, created_by_email) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *",
      [id, status, fields.subject, fields.preheader, fields.body, fields.buttonText, fields.buttonUrl, fields.replyTo,
        spec.recipientMode, JSON.stringify(spec), JSON.stringify(recips), scheduledAt, (actor && (actor.name || "")), (actor && actor.email) || ""]
    );
    return { ok: true, schedule: scheduleOut(r.rows[0]) };
  }
  async function cancelSchedule(id) {
    const r = await pool.query("UPDATE email_schedules SET status = 'canceled', updated_at = now() WHERE id = $1 AND status IN ('draft', 'scheduled', 'failed') RETURNING *", [String(id || "")]);
    if (!r.rows.length) {
      const cur = await pool.query("SELECT status FROM email_schedules WHERE id = $1", [String(id || "")]);
      if (!cur.rows.length) return { error: "Scheduled email not found.", status: 404 };
      return { error: "This email was already sent or canceled.", status: 409 };
    }
    return { ok: true, schedule: scheduleOut(r.rows[0]) };
  }
  async function dispatchScheduleRow(row) {
    const spec = parseJson(row.recipient_payload, { recipientMode: row.recipient_mode || "one" }) || { recipientMode: row.recipient_mode || "one" };
    if (spec.recipientMode && ["one", "all", "plan", "emails"].indexOf(spec.recipientMode) === -1) spec.recipientMode = row.recipient_mode || "one";
    const who = await resolveRecipients(spec);
    if (who.error) {
      await pool.query("UPDATE email_schedules SET status = 'failed', error = $1, updated_at = now() WHERE id = $2", [who.error, row.id]);
      return { ok: false, error: who.error };
    }
    const fields = { subject: row.subject, preheader: row.preheader, body: row.body, buttonText: row.button_text, buttonUrl: row.button_url, replyTo: row.reply_to };
    const actor = { id: row.created_by || "", name: row.created_by || "Scheduled", email: row.created_by_email || "" };
    const result = await sendCustom({ actor: actor, fields: fields, recipients: who.recipients, replyTo: row.reply_to });
    if (result.error) {
      await pool.query("UPDATE email_schedules SET status = 'failed', error = $1, updated_at = now() WHERE id = $2", [String(result.error).slice(0, 300), row.id]);
      return { ok: false, error: result.error };
    }
    await pool.query(
      "UPDATE email_schedules SET status = 'sent', sent_at = now(), updated_at = now(), error = '', log_id = $1, recipients = $2 WHERE id = $3",
      [result.logId || "", JSON.stringify(who.recipients.map(function (r) { return r.email; })), row.id]
    );
    return Object.assign({ ok: true, scheduleId: row.id }, result);
  }
  async function sendScheduleNow(id) {
    const claim = await pool.query("UPDATE email_schedules SET status = 'sending', updated_at = now() WHERE id = $1 AND status IN ('draft', 'scheduled', 'failed') RETURNING *", [String(id || "")]);
    if (!claim.rows.length) {
      const cur = await pool.query("SELECT status FROM email_schedules WHERE id = $1", [String(id || "")]);
      if (!cur.rows.length) return { error: "Scheduled email not found.", status: 404 };
      return { error: "This email was already sent or canceled.", status: 409 };
    }
    return dispatchScheduleRow(claim.rows[0]);
  }

  /* ------------------------------- sequence --------------------------------- */

  async function stopSequence(emailAddr) {
    const u = await pool.query("SELECT id FROM users WHERE lower(email) = $1 LIMIT 1", [String(emailAddr || "").trim().toLowerCase()]);
    if (!u.rows.length) return;
    for (const st of SEQUENCE_STEPS) {
      await pool.query("INSERT INTO email_sequence (user_id, step, sent_at) VALUES ($1, $2, now()) ON CONFLICT (user_id, step) DO NOTHING", [u.rows[0].id, st.step]);
    }
  }
  async function runSequence() {
    let sent = 0, skipped = 0, failed = 0;
    for (const st of SEQUENCE_STEPS) {
      const cutoff = new Date(Date.now() - st.days * 24 * 60 * 60 * 1000).toISOString();
      const r = await pool.query(
        "SELECT u.id, u.name, u.email, u.plan, u.created_at FROM users u " +
        "WHERE u.is_staff = false AND u.plan = 'free' AND u.created_at <= $1::timestamptz " +
        "ORDER BY u.created_at ASC LIMIT 200", [cutoff]
      );
      if (!r.rows.length) continue;
      const done = await pool.query("SELECT user_id FROM email_sequence WHERE step = $1", [st.step]);
      const doneSet = {};
      done.rows.forEach(function (x) { doneSet[x.user_id] = true; });
      let count = 0;
      for (const u of r.rows) {
        if (doneSet[u.id]) continue;
        if (count >= 50) break;
        const live = await pool.query("SELECT plan, is_staff, email, name FROM users WHERE id = $1", [u.id]);
        const row = live.rows[0];
        if (!row || row.is_staff || row.plan !== "free") continue;
        if (await isSuppressed(row.email || u.email)) continue;
        count++;
        const res = await sendTemplate({
          key: st.key, to: row.email || u.email, mode: "sequence",
          data: { name: row.name || u.name || "", email: row.email || u.email, label: row.name || u.name || "", plan: "Free" }
        });
        if (res.ok || res.skipped) {
          if (!res.suppressed) await pool.query("INSERT INTO email_sequence (user_id, step, sent_at) VALUES ($1, $2, now()) ON CONFLICT (user_id, step) DO NOTHING", [u.id, st.step]);
          if (res.ok && !res.skipped) sent++; else if (res.skipped) skipped++;
        } else failed++;
      }
    }
    return { sent: sent, skipped: skipped, failed: failed };
  }

  /* --------------------------- presave "out now" ---------------------------- */

  async function sendPresaleOutNow(releaseId) {
    const rr = await pool.query("SELECT id, slug, status, data FROM releases WHERE id = $1", [String(releaseId || "")]);
    const row = rr.rows[0];
    if (!row || row.status !== "live") return { sent: 0, skipped: 0, failed: 0, total: 0 };
    const rel = row.data || {};
    const ps = await pool.query("SELECT id, email FROM presaves WHERE release_id = $1 AND sent_at IS NULL ORDER BY created_at ASC", [row.id]);
    if (!ps.rows.length) return { sent: 0, skipped: 0, failed: 0, total: 0 };
    let cover = "";
    if (typeof deps.coverUrl === "function") {
      try { cover = await deps.coverUrl(rel) || ""; } catch (e) { cover = ""; }
    }
    const look = siteUrl + "/listen/?r=" + encodeURIComponent(row.slug || "");
    let sent = 0, skipped = 0, failed = 0;
    const recips = [];
    const delivered = [];
    let subject = (rel.title || "Untitled") + " is out now";
    for (const p of ps.rows) {
      const claim = await pool.query("UPDATE presaves SET sent_at = now() WHERE id = $1 AND sent_at IS NULL RETURNING id", [p.id]);
      if (!claim.rows.length) continue;
      recips.push(p.email);
      if (await isSuppressed(p.email)) { skipped++; continue; }
      const msg = await renderTemplateFor("presale_out_now", {
        email: p.email, name: "", first_name: "there",
        release_title: rel.title || "Untitled", artist: rel.artist || "",
        cover_url: cover, listen_url: look
      }, { to: p.email });
      if (msg && msg.subject) subject = msg.subject;
      const res = await deliverOne({ to: p.email, subject: msg.subject, text: msg.text, html: msg.html });
      if (res.ok) { sent++; delivered.push({ email: p.email, messageId: res.messageId }); }
      else if (res.skipped) skipped++;
      else failed++;
    }
    if (recips.length) {
      const logId = await insertLog({ actor: null, subject: subject, mode: "presale", template: "presale_out_now", recipients: recips, recipientCount: recips.length, sent: sent, skipped: skipped, failed: failed });
      for (const d of delivered) if (d.messageId) await recordMessage(d.messageId, logId, d.email);
    }
    return { sent: sent, skipped: skipped, failed: failed, total: recips.length };
  }

  /* ------------------------------ staff alerts ------------------------------ */

  const pendingAlerts = {};
  const ALERT_GROUP_MS = 2 * 60 * 1000;
  async function alertEnabled(type) {
    const r = await pool.query("SELECT value FROM app_settings WHERE key = $1", ["staff_alert_" + type]);
    if (!r.rows.length) return true;
    return String(r.rows[0].value) !== "off";
  }
  async function getAlertSettings() {
    const r = await pool.query("SELECT key, value FROM app_settings WHERE key LIKE 'staff_alert_%'");
    const map = {};
    ALERT_TYPES.forEach(function (t) { map[t.key] = true; });
    r.rows.forEach(function (row) {
      const k = String(row.key || "").replace("staff_alert_", "");
      if (k in map) map[k] = String(row.value) !== "off";
    });
    return {
      alerts: ALERT_TYPES.map(function (t) { return { key: t.key, label: t.label, enabled: map[t.key] }; }),
      staffAlertEmail: alertEmail(),
      discordConfigured: !!discordEnvWebhook()
    };
  }
  async function saveAlertSettings(actor, d) {
    const body = d || {};
    const src = body.alerts && typeof body.alerts === "object" ? body.alerts : {};
    for (const t of ALERT_TYPES) {
      const val = src[t.key] ? "on" : "off";
      await pool.query(
        "INSERT INTO app_settings (key, value, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, now()) " +
        "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
        ["staff_alert_" + t.key, val, (actor && (actor.name || actor.email)) || "staff", (actor && actor.email) || ""]
      );
    }
    return { ok: true, settings: await getAlertSettings() };
  }
  async function deliverAlert(type, items) {
    const def = ALERT_TYPES.find(function (t) { return t.key === type; });
    const label = def ? def.label : (type === "test" ? "Test staff alert" : type);
    const list = Array.isArray(items) ? items : [];
    const subject = list.length > 1 ? label + " (" + list.length + ")" : label;
    const lines = list.map(function (it) { return "• " + it.text + (it.link ? " — " + it.link : ""); });
    const paras = [];
    paras.push("Hi team,");
    paras.push(list.length > 1 ? list.length + " new items on sailboat:" : "A new alert on sailboat:");
    paras.push(lines.join("\n"));
    const msg = email.renderEmail({ siteUrl: siteUrl, heading: subject, preheader: label, paragraphs: paras, button: null, reason: "You get this email because staff email alerts are on." });
    const to = alertEmail();
    let emailed = false, skipped = false;
    if (!(await isSuppressed(to))) {
      const res = await deliverOne({ to: to, subject: subject, text: msg.text, html: msg.html });
      emailed = !!(res && res.ok);
      skipped = !!(res && res.skipped);
      const logId = await insertLog({ actor: null, subject: subject, mode: "alert", template: "", recipients: [to], recipientCount: 1, sent: emailed ? 1 : 0, skipped: skipped ? 1 : 0, failed: (!emailed && !skipped) ? 1 : 0 });
      if (emailed && res.messageId) await recordMessage(res.messageId, logId, to);
    } else { skipped = true; }
    let discord = { ok: false, skipped: true };
    const hook = discordEnvWebhook();
    if (hook && typeof fetch === "function") {
      try {
        const controller = new AbortController();
        const timer = setTimeout(function () { controller.abort(); }, 6000);
        try {
          const res = await fetch(hook, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: ("**" + subject + "**\n" + lines.join("\n")).slice(0, 1900), allowed_mentions: { parse: [] } }),
            signal: controller.signal
          });
          discord = { ok: !!res.ok, skipped: false };
        } finally { clearTimeout(timer); }
      } catch (e) { discord = { ok: false, error: String(e && e.message || e) }; }
    }
    return { ok: emailed || !!discord.ok, emailed: emailed, skipped: skipped, discord: discord.ok, to: to, subject: subject };
  }
  // Queues one alert. Bursts within 2 minutes group into one message.
  async function alert(type, item) {
    try {
      if (!(await alertEnabled(type))) return;
      if (!pendingAlerts[type]) {
        pendingAlerts[type] = { items: [], timer: null };
        pendingAlerts[type].timer = setTimeout(function () {
          flushAlert(type).catch(function (e) { console.error("[alert] flush failed: " + (e && e.message || e)); });
        }, ALERT_GROUP_MS);
        if (pendingAlerts[type].timer.unref) pendingAlerts[type].timer.unref();
      }
      pendingAlerts[type].items.push({ text: String(item && item.text || ""), link: String(item && item.link || "") });
      if (pendingAlerts[type].items.length > 50) pendingAlerts[type].items = pendingAlerts[type].items.slice(-50);
    } catch (e) {
      console.error("[alert] queue failed: " + (e && e.message || e));
    }
  }
  async function flushAlert(type) {
    const grp = pendingAlerts[type];
    if (!grp) return null;
    delete pendingAlerts[type];
    if (grp.timer) clearTimeout(grp.timer);
    return deliverAlert(type, grp.items);
  }
  async function flushAlerts() {
    const types = Object.keys(pendingAlerts);
    const out = [];
    for (const t of types) { try { out.push(await flushAlert(t)); } catch (e) { out.push({ ok: false, error: String(e && e.message || e) }); } }
    return out;
  }
  async function sendTestAlert(actor) {
    const result = await deliverAlert("test", [{
      text: "Test alert from sailboat" + (actor && actor.name ? " (" + actor.name + ")" : "") + ". Staff alerts are connected.",
      link: siteUrl + "/admin/email/"
    }]);
    return result;
  }

  /* --------------------------- daily checks: expiry / win-back ------------- */

  async function runExpiryWarnings() {
    const nowIso = new Date().toISOString();
    const soonIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const r = await pool.query(
      "SELECT id, name, email, plan, plan_expires_at FROM users " +
      "WHERE is_staff = false AND plan_expires_at IS NOT NULL AND plan_expires_at > $1::timestamptz AND plan_expires_at <= $2::timestamptz " +
      "ORDER BY plan_expires_at ASC LIMIT 100", [nowIso, soonIso]
    );
    let sent = 0, skipped = 0;
    for (const u of r.rows) {
      const exp = new Date(u.plan_expires_at);
      if (isNaN(exp.getTime())) continue;
      const dateKey = exp.toISOString().slice(0, 10);
      const seen = await pool.query("SELECT 1 FROM email_once WHERE user_id = $1 AND kind = 'plan_expiring' AND date = $2 LIMIT 1", [u.id, dateKey]);
      if (seen.rows.length) continue;
      // Re-read the account: skip when the plan was renewed (date moved) or already ended.
      const live = await pool.query("SELECT id, name, email, plan, plan_expires_at, is_staff FROM users WHERE id = $1", [u.id]);
      const u2 = live.rows[0];
      if (!u2 || u2.is_staff || !u2.plan_expires_at) continue;
      const exp2 = new Date(u2.plan_expires_at);
      if (isNaN(exp2.getTime()) || exp2.toISOString().slice(0, 10) !== dateKey || exp2.getTime() <= Date.now()) continue;
      if (await isSuppressed(u2.email)) continue;
      const res = await sendTemplate({
        key: "plan_expiring", to: u2.email, mode: "warning",
        data: { name: u2.name || u.name || "", email: u2.email, plan: planName(u2.plan), plan_end: email.formatDay(exp2) }
      });
      if (res.ok || res.skipped) {
        if (!res.suppressed) await pool.query("INSERT INTO email_once (user_id, kind, date) VALUES ($1, 'plan_expiring', $2) ON CONFLICT (user_id, kind, date) DO NOTHING", [u.id, dateKey]);
        if (res.ok && !res.skipped) sent++; else skipped++;
      }
    }
    return { sent: sent, skipped: skipped };
  }
  async function runWinback() {
    const r = await pool.query("SELECT id, name, email, plan, created_at FROM users WHERE is_staff = false AND plan = 'free' ORDER BY created_at ASC LIMIT 500");
    let sent = 0, skipped = 0;
    const today = todayISO();
    const cutoff30 = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const cutoff90 = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const recent = await pool.query("SELECT user_id FROM email_once WHERE kind = 'winback' AND created_at > $1::timestamptz", [cutoff90]);
    const recentSet = {};
    recent.rows.forEach(function (x) { recentSet[x.user_id] = true; });
    let count = 0;
    for (const u of r.rows) {
      if (count >= 100) break;
      if (recentSet[u.id]) continue;
      const live = await pool.query("SELECT id, name, email, plan, is_staff FROM users WHERE id = $1", [u.id]);
      const u2 = live.rows[0];
      if (!u2 || u2.is_staff || u2.plan !== "free") continue;
      if (await isSuppressed(u2.email)) continue;
      // Last release or signup: needs 30 days of quiet on Free.
      const lr = await pool.query("SELECT max(created_at) AS last_release FROM releases WHERE user_id = $1", [u.id]);
      const lastRelease = lr.rows[0] && lr.rows[0].last_release ? new Date(lr.rows[0].last_release).getTime() : 0;
      const signup = new Date(u.created_at).getTime() || 0;
      const lastActivity = Math.max(lastRelease, signup);
      if (!lastActivity || lastActivity > cutoff30) continue;
      count++;
      const res = await sendTemplate({
        key: "winback", to: u2.email, mode: "winback",
        data: { name: u2.name || u.name || "", email: u2.email, label: u2.name || u.name || "", plan: "Free" }
      });
      if (res.ok || res.skipped) {
        if (!res.suppressed) await pool.query("INSERT INTO email_once (user_id, kind, date) VALUES ($1, 'winback', $2) ON CONFLICT (user_id, kind, date) DO NOTHING", [u.id, today]);
        if (res.ok && !res.skipped) sent++; else skipped++;
      }
    }
    return { sent: sent, skipped: skipped };
  }

  /* ---------------------------------- tick ---------------------------------- */

  let ticking = false;
  async function dailyDue() {
    const r = await pool.query("SELECT value FROM app_settings WHERE key = 'email_daily_last'");
    if (!r.rows.length) return true;
    return String(r.rows[0].value || "") !== todayISO();
  }
  async function runDaily() {
    const out = { sequence: null, warnings: null, winback: null };
    try { out.sequence = await runSequence(); } catch (e) { console.error("[email] sequence failed: " + (e && e.message || e)); out.sequence = { error: String(e && e.message || e) }; }
    try { out.warnings = await runExpiryWarnings(); } catch (e) { console.error("[email] expiry warnings failed: " + (e && e.message || e)); out.warnings = { error: String(e && e.message || e) }; }
    try { out.winback = await runWinback(); } catch (e) { console.error("[email] winback failed: " + (e && e.message || e)); out.winback = { error: String(e && e.message || e) }; }
    try {
      await pool.query(
        "INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('email_daily_last', $1, 'email tick', now()) " +
        "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()",
        [todayISO()]
      );
    } catch (e) { /* ignore */ }
    return out;
  }
  async function tick(opts) {
    opts = opts || {};
    if (ticking) return { busy: true };
    ticking = true;
    const summary = { queue: null, schedules: 0, daily: null };
    try {
      summary.queue = await drainQueue(opts.queueBatch || QUEUE_BATCH);
      const due = await pool.query("SELECT id FROM email_schedules WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= now() ORDER BY scheduled_at ASC, id ASC LIMIT 5");
      for (const row of due.rows) {
        const claim = await pool.query("UPDATE email_schedules SET status = 'sending', updated_at = now() WHERE id = $1 AND status = 'scheduled' RETURNING *", [row.id]);
        if (!claim.rows.length) continue;
        try { await dispatchScheduleRow(claim.rows[0]); summary.schedules++; }
        catch (e) { await pool.query("UPDATE email_schedules SET status = 'failed', error = $1, updated_at = now() WHERE id = $2", [String(e && e.message || e).slice(0, 300), row.id]); }
      }
      if (opts.daily || (opts.daily !== false && await dailyDue())) summary.daily = await runDaily();
    } finally {
      ticking = false;
    }
    return summary;
  }

  /* ------------------------------- webhook ---------------------------------- */

  function normalizeEvent(e) {
    const ev = String(e || "").trim().toLowerCase().replace(/\s+/g, "_");
    if (ev === "clicked") return "click";
    if (ev === "unsubscribed") return "unsubscribed";
    if (ev === "hard_bounce" || ev === "hardbounce") return "hard_bounce";
    if (ev === "soft_bounce" || ev === "softbounce") return "soft_bounce";
    if (ev === "spam_complaint" || ev === "complaint") return "spam";
    return ev;
  }
  function timingSafeEq(a, b) {
    const x = Buffer.from(String(a || ""));
    const y = Buffer.from(String(b || ""));
    if (!x.length || x.length !== y.length) return false;
    return crypto.timingSafeEqual(x, y);
  }
  async function handleBrevoWebhook(req, res, query) {
    const secret = String(process.env.BREVO_WEBHOOK_SECRET || "").trim();
    if (!secret) return fail(res, 503, "Brevo webhook is not configured. Set BREVO_WEBHOOK_SECRET on the server.");
    const given = String(query.get("token") || query.get("secret") || req.headers["x-brevo-secret"] || req.headers["x-webhook-token"] || "").trim();
    if (!timingSafeEq(given, secret)) return fail(res, 401, "Invalid webhook token.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const payload = body.data || {};
    const list = Array.isArray(payload) ? payload : (Array.isArray(payload.events) ? payload.events : [payload]);
    const accepted = ["delivered", "hard_bounce", "soft_bounce", "blocked", "opened", "click", "spam", "unsubscribed"];
    let processed = 0, suppressed = 0;
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const event = normalizeEvent(raw.event || raw.type);
      if (accepted.indexOf(event) === -1) continue;
      const addr = String(raw.email || raw.recipient || "").trim().toLowerCase();
      const messageId = String(raw["message-id"] || raw.messageId || raw.message_id || "").trim();
      let occurredAt = null;
      const ts = raw.ts != null ? raw.ts : (raw.ts_event != null ? raw.ts_event : raw.date);
      if (ts != null && ts !== "") {
        const n = Number(ts);
        const dt = isFinite(n) && String(ts).replace(/\./g, "").match(/^\d+$/) ? new Date(n > 1e12 ? n : n * 1000) : new Date(ts);
        if (!isNaN(dt.getTime())) occurredAt = dt;
      }
      let logId = "";
      if (messageId) {
        const m = await pool.query("SELECT log_id FROM email_messages WHERE message_id = $1 LIMIT 1", [messageId]);
        if (m.rows.length) logId = m.rows[0].log_id || "";
      }
      await pool.query(
        "INSERT INTO email_events (id, log_id, message_id, email, event, occurred_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [uid("evt"), logId, messageId, addr, event, occurredAt]
      );
      const reason = event === "hard_bounce" ? "hard_bounce" : (event === "spam" ? "spam" : (event === "unsubscribed" ? "unsubscribe" : ""));
      if (reason && addr) {
        if (await suppress(addr, reason)) suppressed++;
        if (event === "unsubscribed") await stopSequence(addr);
      }
      processed++;
    }
    sendJson(res, 200, { ok: true, processed: processed, suppressed: suppressed });
  }
  async function handleUnsubscribe(req, res) {
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const token = String((body.data || {}).token || "");
    const addr = verifyToken(token);
    if (!addr) return fail(res, 400, "This unsubscribe link is not valid or has expired.");
    await suppress(addr, "unsubscribe");
    await stopSequence(addr);
    sendJson(res, 200, { ok: true, email: addr });
  }

  /* ------------------------------- routes ----------------------------------- */

  async function handleAdminSchedules(req, res, method) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const action = String(d.action || "draft") === "schedule" ? true : false;
    const out = await saveSchedule(actor, d, action);
    if (out.error) return fail(res, 400, out.error);
    sendJson(res, 200, Object.assign({ ok: true }, out));
  }
  async function handleAdminScheduleCancel(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const out = await cancelSchedule(id);
    if (out.error) return fail(res, out.status || 400, out.error);
    sendJson(res, 200, out);
  }
  async function handleAdminScheduleSend(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const out = await sendScheduleNow(id);
    if (out.error) return fail(res, out.status || 400, out.error);
    sendJson(res, 200, out);
  }
  async function handleAdminTemplateGet(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const info = await templateInfo(String((body.data || {}).key || ""));
    if (!info) return fail(res, 400, "Choose a built-in template.");
    sendJson(res, 200, info);
  }
  async function handleAdminTemplateSave(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const out = await saveTemplate(actor, String(d.key || ""), d);
    if (out.error) return fail(res, 400, out.error);
    sendJson(res, 200, out);
  }
  async function handleAdminTemplateReset(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const out = await resetTemplate(String((body.data || {}).key || ""));
    if (out.error) return fail(res, 400, out.error);
    sendJson(res, 200, out);
  }
  async function handleAdminTemplatePreview(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const preview = previewTemplate(String(d.key || d.template || ""), d.fields || d);
    if (!preview) return fail(res, 400, "Choose a built-in template.");
    sendJson(res, 200, { ok: true, preview: preview });
  }
  async function handleAdminLogDetail(req, res, id) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const detail = await logDetail(id);
    if (!detail) return fail(res, 404, "Send not found.");
    sendJson(res, 200, detail);
  }
  async function handleAdminAlertsSave(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const out = await saveAlertSettings(actor, body.data || {});
    sendJson(res, 200, out);
  }
  async function handleAdminAlertsTest(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const result = await sendTestAlert(actor);
    sendJson(res, 200, Object.assign({ ok: true }, result));
  }
  async function handleAdminTick(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const out = await tick({ daily: !!d.daily, queueBatch: d.queueBatch });
    sendJson(res, 200, { ok: true, tick: out });
  }

  // Handles the new email routes. Returns true when the route was handled.
  async function handle(req, res, p, method, url) {
    if (method === "POST" && p === "/api/webhooks/brevo") { await handleBrevoWebhook(req, res, url.searchParams); return true; }
    if (method === "POST" && p === "/api/public/unsubscribe") { await handleUnsubscribe(req, res); return true; }
    if (p.indexOf("/api/admin/email") !== 0) return false;
    if (method === "POST" && p === "/api/admin/email/schedules") { await handleAdminSchedules(req, res); return true; }
    let m = p.match(/^\/api\/admin\/email\/schedules\/([A-Za-z0-9_]+)\/cancel$/);
    if (m && method === "POST") { await handleAdminScheduleCancel(req, res, m[1]); return true; }
    m = p.match(/^\/api\/admin\/email\/schedules\/([A-Za-z0-9_]+)\/send$/);
    if (m && method === "POST") { await handleAdminScheduleSend(req, res, m[1]); return true; }
    if (method === "POST" && p === "/api/admin/email/template/get") { await handleAdminTemplateGet(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/template/save") { await handleAdminTemplateSave(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/template/reset") { await handleAdminTemplateReset(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/template/preview") { await handleAdminTemplatePreview(req, res); return true; }
    m = p.match(/^\/api\/admin\/email\/log\/([A-Za-z0-9_]+)$/);
    if (m && method === "GET") { await handleAdminLogDetail(req, res, m[1]); return true; }
    if (method === "POST" && p === "/api/admin/email/alerts/save") { await handleAdminAlertsSave(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/alerts/test") { await handleAdminAlertsTest(req, res); return true; }
    if (method === "POST" && p === "/api/admin/email/tick") { await handleAdminTick(req, res); return true; }
    return false;
  }

  function startTicker(intervalMs) {
    const ms = Number(intervalMs) || 60 * 1000;
    const timer = setInterval(function () {
      tick().catch(function (e) { console.error("[email] tick failed: " + (e && e.message || e)); });
    }, ms);
    if (timer.unref) timer.unref();
    const first = setTimeout(function () {
      tick().catch(function (e) { console.error("[email] tick failed: " + (e && e.message || e)); });
    }, 4000);
    if (first.unref) first.unref();
    return timer;
  }

  return {
    handle: handle,
    tick: tick,
    startTicker: startTicker,
    templates: templates,
    renderTemplateFor: renderTemplateFor,
    previewTemplate: previewTemplate,
    templateInfo: templateInfo,
    templateListWithState: templateListWithState,
    saveTemplate: saveTemplate,
    resetTemplate: resetTemplate,
    getAlertSettings: getAlertSettings,
    saveAlertSettings: saveAlertSettings,
    sendTemplate: sendTemplate,
    sendCustom: sendCustom,
    validateCompose: validateCompose,
    previewCustom: previewCustom,
    recipientSpec: recipientSpec,
    resolveRecipients: resolveRecipients,
    validUniqueEmails: validUniqueEmails,
    parseAddressList: parseAddressList,
    listLog: listLog,
    logDetail: logDetail,
    listSchedules: listSchedules,
    saveSchedule: saveSchedule,
    cancelSchedule: cancelSchedule,
    sendScheduleNow: sendScheduleNow,
    dispatchScheduleRow: dispatchScheduleRow,
    drainQueue: drainQueue,
    runSequence: runSequence,
    runExpiryWarnings: runExpiryWarnings,
    runWinback: runWinback,
    runDaily: runDaily,
    sendPresaleOutNow: sendPresaleOutNow,
    alert: alert,
    flushAlerts: flushAlerts,
    sendTestAlert: sendTestAlert,
    isSuppressed: isSuppressed,
    suppress: suppress,
    suppressedAmong: suppressedAmong,
    allSuppressed: allSuppressed,
    signEmail: signEmail,
    verifyToken: verifyToken,
    unsubscribeUrl: unsubscribeUrl,
    stopSequence: stopSequence,
    ALERT_TYPES: ALERT_TYPES,
    MODES: MODES
  };
};
