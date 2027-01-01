/* Sailboat — Discord webhook alerts.
 * The webhook URL is a staff setting stored in app_settings (key: discord_webhook).
 * The alert message has two states: default (built-in alerts) or custom (staff text).
 * When no webhook is set, sending is skipped and logged. Sending never throws.
 * Staff routes: GET/POST /api/admin/settings, POST /api/admin/discord/test
 */
"use strict";

module.exports = function createDiscord(deps) {
  const pool = deps.pool;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;
  const siteUrl = String(deps.siteUrl || "").replace(/\/$/, "");

  const WEBHOOK_RE = /^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
  const LOCAL_WEBHOOK_RE = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/[A-Za-z0-9_\/-]+$/;
  function validWebhook(url) {
    if (WEBHOOK_RE.test(url)) return true;
    return process.env.NODE_ENV !== "production" && LOCAL_WEBHOOK_RE.test(url);
  }

  async function staffUser(req) {
    const row = await sessionUser(req);
    if (!row || !row.is_staff) return null;
    return row;
  }

  const MODES = ["default", "custom"];

  async function getSettings() {
    const out = { webhook: "", mode: "default", customMessage: "" };
    try {
      const r = await pool.query("SELECT key, value FROM app_settings WHERE key IN ('discord_webhook', 'discord_message_mode', 'discord_custom_message')");
      r.rows.forEach(function (row) {
        const v = String(row.value || "");
        if (row.key === "discord_webhook") out.webhook = v;
        else if (row.key === "discord_message_mode") out.mode = MODES.indexOf(v) !== -1 ? v : "default";
        else if (row.key === "discord_custom_message") out.customMessage = v;
      });
    } catch (e) {
      console.error("[discord] could not read webhook setting: " + (e && e.message || e));
    }
    return out;
  }

  async function getWebhook() {
    return (await getSettings()).webhook;
  }

  async function setSetting(key, value, actor) {
    await pool.query(
      "INSERT INTO app_settings (key, value, updated_by, updated_by_email, updated_at) VALUES ($1, $2, $3, $4, now()) " +
      "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
      [key, value, (actor && (actor.name || actor.email)) || "staff", (actor && actor.email) || ""]
    );
  }

  function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }
  function cleanMessage(s) {
    return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  }
  function cleanCustom(s) { return cleanMessage(s).slice(0, 1000); }

  // Picks the message for one alert: default built-in text, or the staff custom message.
  // opts.messageMode / opts.customMessage override the saved settings when given.
  async function messageFor(defaultContent, opts) {
    const saved = await getSettings();
    const mode = opts && MODES.indexOf(opts.messageMode) !== -1 ? opts.messageMode : saved.mode;
    const custom = opts && opts.customMessage != null ? cleanCustom(opts.customMessage) : saved.customMessage;
    if (mode === "custom" && custom) {
      return { text: custom.slice(0, 1800), mode: "custom" };
    }
    return { text: cleanLine(defaultContent).slice(0, 1800), mode: "default" };
  }

  // Sends one short message. Never throws. Returns { ok, skipped?, error? }.
  async function send(content, webhookOverride, opts) {
    try {
      const url = String(webhookOverride == null ? await getWebhook() : webhookOverride).trim();
      const chosen = await messageFor(content, opts);
      const text = chosen.text;
      if (!url) {
        console.log("[discord] skipped (no webhook set): " + text);
        return { ok: false, skipped: true };
      }
      if (!validWebhook(url)) {
        console.log("[discord] skipped (invalid webhook URL): " + text);
        return { ok: false, skipped: true, error: "Invalid Discord webhook URL." };
      }
      if (typeof fetch !== "function") {
        console.error("[discord] failed (fetch is not available in this Node version): " + text);
        return { ok: false, error: "fetch is not available." };
      }
      const controller = new AbortController();
      const timer = setTimeout(function () { controller.abort(); }, 6000);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }),
          signal: controller.signal
        });
        if (!res.ok) {
          console.error("[discord] failed (" + res.status + "): " + text);
          return { ok: false, error: "Discord returned " + res.status + "." };
        }
        console.log("[discord] sent: " + text.slice(0, 80));
        return { ok: true };
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      console.error("[discord] failed: " + (e && e.message || e));
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  async function handleSettingsGet(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const settings = await getSettings();
    sendJson(res, 200, {
      discordWebhook: settings.webhook,
      messageMode: settings.mode,
      customMessage: settings.customMessage,
      siteUrl: siteUrl,
      configured: !!settings.webhook
    });
  }

  async function handleSettingsSave(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const saved = await getSettings();
    const raw = String(d.discordWebhook == null ? "" : d.discordWebhook).trim();
    if (raw && !validWebhook(raw)) {
      return fail(res, 400, "Enter a Discord webhook URL that starts with https://discord.com/api/webhooks/.");
    }
    if (raw.length > 500) return fail(res, 400, "That webhook URL is too long.");
    let mode = saved.mode;
    if (d.messageMode != null) {
      mode = String(d.messageMode).trim().toLowerCase();
      if (MODES.indexOf(mode) === -1) return fail(res, 400, "Choose the default message or a custom message.");
    }
    const customMessage = d.customMessage == null ? saved.customMessage : cleanCustom(d.customMessage);
    if (String(d.customMessage || "").length > 1000) return fail(res, 400, "The custom message can be up to 1000 characters.");
    if (mode === "custom" && !customMessage) {
      return fail(res, 400, "Write a custom message or choose the default message.");
    }
    await setSetting("discord_webhook", raw, actor);
    await setSetting("discord_message_mode", mode, actor);
    await setSetting("discord_custom_message", customMessage, actor);
    sendJson(res, 200, { ok: true, discordWebhook: raw, messageMode: mode, customMessage: customMessage, configured: !!raw });
  }

  async function handleTest(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const supplied = String(d.webhook || "").trim();
    const url = supplied || await getWebhook();
    if (!url) return fail(res, 400, "Add and save a Discord webhook URL first.");
    if (!validWebhook(url)) return fail(res, 400, "Enter a Discord webhook URL that starts with https://discord.com/api/webhooks/.");
    const opts = {};
    if (d.messageMode != null) {
      const m = String(d.messageMode).trim().toLowerCase();
      if (MODES.indexOf(m) === -1) return fail(res, 400, "Choose the default message or a custom message.");
      opts.messageMode = m;
    }
    if (d.customMessage != null) opts.customMessage = cleanCustom(d.customMessage);
    const result = await send("Test message from sailboat. Discord alerts are connected. " + siteUrl + "/admin/", url, opts);
    if (!result.ok) return fail(res, 502, "Discord did not accept the test message. Check the webhook URL and try again.");
    sendJson(res, 200, { ok: true });
  }

  async function handle(req, res, p, method) {
    if (method === "GET" && p === "/api/admin/settings") { await handleSettingsGet(req, res); return true; }
    if (method === "POST" && p === "/api/admin/settings") { await handleSettingsSave(req, res); return true; }
    if (method === "POST" && p === "/api/admin/discord/test") { await handleTest(req, res); return true; }
    return false;
  }

  return { handle: handle, send: send, getWebhook: getWebhook, getSettings: getSettings, siteUrl: siteUrl };
};
