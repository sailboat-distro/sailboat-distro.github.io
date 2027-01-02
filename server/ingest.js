/* Sailboat — server-to-server release ingest for Cyntron Records label ops.
 * Creates and updates draft releases in the Softmap account only.
 * Auth: X-API-Key header matched against INGEST_API_KEY. No cookie, no CORS.
 */
"use strict";
const crypto = require("crypto");
const CFG = require("../assets/js/config.js");

const TARGET_EMAIL = "softmapyt@gmail.com";
const DISTRIBUTOR = "Cyntron Label Ops";
const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_TIMEOUT_MS = 12000;

module.exports = function createIngest(deps) {
  const pool = deps.pool;
  const uid = deps.uid;
  const readBody = deps.readBody;
  const sendJson = deps.sendJson;
  const fail = deps.fail;
  const nowISO = deps.nowISO;
  const uniqueSlug = deps.uniqueSlug;
  const saveReleaseRow = deps.saveReleaseRow;
  const Storage = deps.Storage;

  function configuredKey() { return String(process.env.INGEST_API_KEY || ""); }

  function keyMatches(given) {
    const want = Buffer.from(configuredKey(), "utf8");
    const got = Buffer.from(String(given || ""), "utf8");
    if (!want.length || want.length !== got.length) return false;
    return crypto.timingSafeEqual(want, got);
  }

  function isPublicHttpUrl(raw) {
    let u;
    try { u = new URL(raw); } catch (e) { return false; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!h) return false;
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
      const p = h.split(".").map(Number);
      if (p.some(function (n) { return n > 255; })) return false;
      if (p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224) return false;
      if (p[0] === 169 && p[1] === 254) return false;
      if (p[0] === 192 && p[1] === 168) return false;
      if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
    }
    if (h.includes(":")) {
      if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe8") || h.startsWith("fe9") || h.startsWith("fea") || h.startsWith("feb")) return false;
    }
    return true;
  }

  function sniffImage(buf) {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
    if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
    if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    return "";
  }

  async function copyCover(url, userId) {
    if (!isPublicHttpUrl(url)) throw new Error("coverUrl is not a public http(s) URL");
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, COVER_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: ctrl.signal,
        headers: { "Accept": "image/webp,image/png,image/jpeg,*/*;q=0.5", "User-Agent": "Sailboat-Ingest/1.0" }
      });
      if (!res.ok) throw new Error("cover URL returned HTTP " + res.status);
      if (res.url && !isPublicHttpUrl(res.url)) throw new Error("cover URL redirected to a private address");
      const declared = Number(res.headers.get("content-length") || 0);
      if (declared && declared > MAX_COVER_BYTES) throw new Error("image is larger than 10 MB");
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length) throw new Error("image is empty");
      if (buf.length > MAX_COVER_BYTES) throw new Error("image is larger than 10 MB");
      const type = sniffImage(buf);
      if (!type) throw new Error("URL is not a JPEG, PNG or WebP image");
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      const key = "covers/" + userId + "/ingest-" + crypto.randomBytes(8).toString("hex") + "." + ext;
      await Storage.putBuffer(key, buf, type);
      return key;
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("cover download timed out");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const p = s.split("-").map(Number);
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  async function logIngest(releaseId, detail) {
    try {
      await pool.query(
        "INSERT INTO admin_history (id, release_id, actor_id, actor_name, actor_email, action, detail) VALUES ($1, $2, 'ingest', $3, '', 'ingest', $4)",
        [uid("ev"), releaseId, DISTRIBUTOR, String(detail || "").slice(0, 500)]
      );
    } catch (e) { /* history is best-effort */ }
  }

  function labelLines(label, artist, releaseDate, existing) {
    if (!label) {
      return {
        labelLine: existing ? String(existing.labelLine || "") : "",
        copyrightLine: existing ? String(existing.copyrightLine || "") : ""
      };
    }
    const year = (releaseDate || (existing && existing.releaseDate) || nowISO()).slice(0, 4);
    const clean = label.replace(/^[\u2117\u00a9]\s*/, "").trim() || artist;
    return {
      labelLine: /^[\u2117\u00a9]/.test(label) ? label : "\u2117 " + year + " " + label,
      copyrightLine: "\u00a9 " + year + " " + clean + ". All rights reserved."
    };
  }

  async function handle(req, res, p, method) {
    if (p !== "/api/ingest/releases") return false;
    if (method !== "POST") { fail(res, 405, "Use POST for this route."); return true; }
    if (!configuredKey()) { fail(res, 503, "Ingest is not configured. Set INGEST_API_KEY."); return true; }
    if (!keyMatches(req.headers["x-api-key"])) { fail(res, 401, "Invalid or missing API key."); return true; }

    const body = await readBody(req);
    if (body.error) { fail(res, body.status, body.error); return true; }
    const raw = body.data || {};
    const str = function (v, n) { return String(v == null ? "" : v).replace(/\u0000/g, "").trim().slice(0, n); };

    const title = str(raw.title, 120);
    const artist = str(raw.artist, 80);
    if (!title || !artist) { fail(res, 400, "title and artist are required."); return true; }
    const releaseDateRaw = str(raw.releaseDate, 40);
    if (releaseDateRaw && !validDate(releaseDateRaw)) { fail(res, 400, "releaseDate must be YYYY-MM-DD."); return true; }
    const externalId = str(raw.externalId, 200);
    const genre = str(raw.genre, 60);
    const label = str(raw.label, 120);
    const coverUrl = str(raw.coverUrl, 1000);
    const audioUrl = str(raw.audioUrl, 1000);
    const notes = str(raw.notes, 5000);
    const tracks = (Array.isArray(raw.tracks) ? raw.tracks.slice(0, 300) : [])
      .map(function (t) { return str(typeof t === "string" ? t : (t && t.title), 120); })
      .filter(Boolean);

    const userRes = await pool.query("SELECT * FROM users WHERE lower(email) = $1 LIMIT 1", [TARGET_EMAIL]);
    const owner = userRes.rows[0];
    if (!owner) { fail(res, 503, "The target account is not available."); return true; }

    async function findExisting() {
      if (!externalId) return null;
      const r = await pool.query(
        "SELECT * FROM releases WHERE user_id = $1 AND data->>'externalId' = $2 ORDER BY created_at ASC LIMIT 1",
        [owner.id, externalId]
      );
      return r.rows[0] || null;
    }

    async function applyCover(doc, existingDoc, warnings) {
      if (!coverUrl) return;
      try {
        const key = await copyCover(coverUrl, owner.id);
        doc.coverKey = key;
        doc.coverDataUrl = "";
      } catch (e) {
        doc.coverKey = "";
        doc.coverDataUrl = "";
        warnings.push("Cover was not copied: " + String((e && e.message) || "download failed").slice(0, 180));
      }
    }

    async function updateExisting(row) {
      if (row.status !== "draft") {
        sendJson(res, 200, {
          id: row.id,
          status: row.status,
          warnings: ["A release with this externalId already exists and is not a draft. It was not changed."]
        });
        return;
      }
      const existingDoc = row.data || {};
      const doc = Object.assign({}, existingDoc, {
        id: row.id,
        userId: owner.id,
        slug: row.slug,
        status: "draft",
        createdAt: existingDoc.createdAt || (row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || nowISO())),
        submittedAt: existingDoc.submittedAt || "",
        liveAt: existingDoc.liveAt || "",
        takenDownAt: existingDoc.takenDownAt || "",
        reviewNote: existingDoc.reviewNote || "",
        reviewAt: existingDoc.reviewAt || "",
        artist: artist,
        title: title,
        genre: genre,
        releaseDate: releaseDateRaw || String(existingDoc.releaseDate || ""),
        tracks: tracks,
        externalId: externalId,
        audioUrl: audioUrl,
        notes: notes,
        distributor: DISTRIBUTOR
      });
      Object.assign(doc, labelLines(label, artist, doc.releaseDate, existingDoc));
      const warnings = [];
      await applyCover(doc, existingDoc, warnings);
      await saveReleaseRow(doc);
      await logIngest(doc.id, "Draft updated by ingest (" + DISTRIBUTOR + ")" + (externalId ? ", externalId " + externalId : "") + ".");
      sendJson(res, 200, { id: doc.id, status: "draft", warnings: warnings });
    }

    const existing = await findExisting();
    if (existing) { await updateExisting(existing); return true; }

    const id = uid("rel");
    const now = nowISO();
    const doc = {
      id: id,
      userId: owner.id,
      slug: await uniqueSlug(artist, title, id),
      status: "draft",
      createdAt: now,
      submittedAt: "",
      liveAt: "",
      takenDownAt: "",
      reviewNote: "",
      reviewAt: "",
      artist: artist,
      title: title,
      featuring: "",
      genre: genre,
      releaseDate: releaseDateRaw,
      explicit: false,
      tracks: tracks,
      labelLine: "",
      copyrightLine: "",
      audioName: "",
      audioSize: 0,
      audioKey: "",
      audioFormat: "",
      coverKey: "",
      coverDataUrl: "",
      cover: { pattern: "ferry", bg: "#0a0a0c", accent: "#e0362f" },
      upc: "",
      isrc: "",
      lyrics: "",
      stores: CFG.stores.map(function (s) { return s.name; }),
      splits: [{ name: artist, role: "Primary artist", percent: 100 }],
      externalId: externalId,
      audioUrl: audioUrl,
      notes: notes,
      distributor: DISTRIBUTOR
    };
    Object.assign(doc, labelLines(label, artist, releaseDateRaw, null));
    const warnings = [];
    await applyCover(doc, null, warnings);
    try {
      await saveReleaseRow(doc);
    } catch (e) {
      if (e && e.code === "23505" && externalId) {
        const raced = await findExisting();
        if (raced) { await updateExisting(raced); return true; }
      }
      throw e;
    }
    await logIngest(doc.id, "Draft created by ingest (" + DISTRIBUTOR + ")" + (externalId ? ", externalId " + externalId : "") + ".");
    sendJson(res, 201, { id: doc.id, status: "draft", warnings: warnings });
    return true;
  }

  return { handle: handle };
};
