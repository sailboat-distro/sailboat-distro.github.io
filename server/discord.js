/* Sailboat — Discord webhook alerts.
 * The webhook URL is a staff setting stored in app_settings (key: discord_webhook).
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

  async function getWebhook() {
    try {
      const r = await pool.query("SELECT value FROM app_settings WHERE key = 'discord_webhook'");
      return r.rows.length ? String(r.rows[0].value || "") : "";
    } catch (e) {
      console.error("[discord] could not read webhook setting: " + (e && e.message || e));
      return "";
    }
  }

  async function setWebhook(url, actor) {
    await pool.query(
      "INSERT INTO app_settings (key, value, updated_by, updated_by_email, updated_at) VALUES ('discord_webhook', $1, $2, $3, now()) " +
      "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_by_email = EXCLUDED.updated_by_email, updated_at = now()",
      [url, (actor && (actor.name || actor.email)) || "staff", (actor && actor.email) || ""]
    );
  }

  function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }

  // Sends one short message. Never throws. Returns { ok, skipped?, error? }.
  async function send(content, webhookOverride) {
    const text = cleanLine(content).slice(0, 1800);
    try {
      const url = String(webhookOverride == null ? await getWebhook() : webhookOverride).trim();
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
    const webhook = await getWebhook();
    sendJson(res, 200, { discordWebhook: webhook, siteUrl: siteUrl, configured: !!webhook });
  }

  async function handleSettingsSave(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const raw = String((body.data || {}).discordWebhook == null ? "" : body.data.discordWebhook).trim();
    if (raw && !validWebhook(raw)) {
      return fail(res, 400, "Enter a Discord webhook URL that starts with https://discord.com/api/webhooks/.");
    }
    if (raw.length > 500) return fail(res, 400, "That webhook URL is too long.");
    await setWebhook(raw, actor);
    sendJson(res, 200, { ok: true, discordWebhook: raw, configured: !!raw });
  }

  async function handleTest(req, res) {
    const actor = await staffUser(req);
    if (!actor) return fail(res, 403, "Staff only.");
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const supplied = String((body.data || {}).webhook || "").trim();
    const url = supplied || await getWebhook();
    if (!url) return fail(res, 400, "Add and save a Discord webhook URL first.");
    if (!validWebhook(url)) return fail(res, 400, "Enter a Discord webhook URL that starts with https://discord.com/api/webhooks/.");
    const result = await send("Test message from sailboat. Discord alerts are connected. " + siteUrl + "/admin/", url);
    if (!result.ok) return fail(res, 502, "Discord did not accept the test message. Check the webhook URL and try again.");
    sendJson(res, 200, { ok: true });
  }

  async function handle(req, res, p, method) {
    if (method === "GET" && p === "/api/admin/settings") { await handleSettingsGet(req, res); return true; }
    if (method === "POST" && p === "/api/admin/settings") { await handleSettingsSave(req, res); return true; }
    if (method === "POST" && p === "/api/admin/discord/test") { await handleTest(req, res); return true; }
    return false;
  }

  return { handle: handle, send: send, getWebhook: getWebhook, siteUrl: siteUrl };
};
