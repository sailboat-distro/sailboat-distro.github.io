/* Sailboat — pre-saves for smart links.
 * Public: POST /api/public/presave { slug, email }
 * Owner:  GET /api/releases/:id/presaves -> { count }
 */
"use strict";

module.exports = function createPresaves(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const sessionUser = deps.sessionUser;

  function todayISO() { return new Date().toISOString().slice(0, 10); }

  async function countFor(releaseId) {
    const r = await pool.query("SELECT count(*)::int AS n FROM presaves WHERE release_id = $1", [releaseId]);
    return Number(r.rows[0] && r.rows[0].n) || 0;
  }

  async function handlePublicPresave(req, res) {
    const body = await readBody(req);
    if (body.error) return fail(res, body.status, body.error);
    const d = body.data || {};
    const slug = String(d.slug || "").trim();
    const email = String(d.email || "").trim().toLowerCase();
    if (!slug) return fail(res, 400, "No release was given.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail(res, 400, "Enter a valid email address.");
    const r = await pool.query("SELECT id, status, data FROM releases WHERE slug = $1", [slug]);
    const row = r.rows[0];
    if (!row || row.status === "draft" || row.status === "taken_down") return fail(res, 404, "This smart link is not available.");
    const rel = row.data || {};
    if (!rel.releaseDate || rel.releaseDate <= todayISO()) return fail(res, 409, "Pre-save is closed. The release is out now.");
    const existing = await pool.query("SELECT id FROM presaves WHERE release_id = $1 AND email = $2", [row.id, email]);
    let added = false;
    if (!existing.rows.length) {
      try {
        await pool.query("INSERT INTO presaves (id, release_id, email) VALUES ($1, $2, $3)", [uid("ps"), row.id, email]);
        added = true;
      } catch (e) {
        if (e.code !== "23505") throw e;
      }
    }
    const count = await countFor(row.id);
    sendJson(res, 201, { ok: true, added: added, count: count });
  }

  async function handleOwnerCount(req, res, id) {
    const row = await sessionUser(req);
    if (!row) return fail(res, 401, "You are logged out.");
    const r = await pool.query("SELECT user_id FROM releases WHERE id = $1", [id]);
    if (!r.rows.length || r.rows[0].user_id !== row.id) return fail(res, 404, "Release not found.");
    sendJson(res, 200, { count: await countFor(id) });
  }

  async function handle(req, res, p, method) {
    if (method === "POST" && p === "/api/public/presave") { await handlePublicPresave(req, res); return true; }
    const m = p.match(/^\/api\/releases\/([A-Za-z0-9_]+)\/presaves$/);
    if (m && method === "GET") { await handleOwnerCount(req, res, m[1]); return true; }
    return false;
  }

  return { handle: handle, countFor: countFor };
};
