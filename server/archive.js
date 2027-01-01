/* Sailboat — archive pass for uncompressed masters.
 *
 * Finds stored masters that are still uncompressed (a .wav master), converts
 * them to FLAC with wav2flac, writes the FLAC master, drops the raw WAV and
 * saves the release row with the new key, size and format.
 *
 * Run from a terminal:   npm run archive            (old or non-live releases)
 *                        npm run archive -- --all   (every release, any age)
 * Or from the API:       POST /api/archive         (the signed-in user's releases)
 */
"use strict";

const Storage = require("./storage.js");

async function flacEncode(buf) {
  const { encode } = await import("wav2flac");
  return Buffer.from(await encode(new Uint8Array(buf)));
}

// Compress one release's master when it is still a WAV. Returns a small result record.
async function compressRelease(rel) {
  const audioKey = rel && rel.audioKey;
  if (!audioKey) return { id: rel.id, skipped: "no audio" };
  if (!/\.wav$/i.test(audioKey)) return { id: rel.id, skipped: "already compressed (" + audioKey.split(".").pop() + ")" };
  if (!(await Storage.exists(audioKey))) return { id: rel.id, skipped: "raw file missing from storage" };
  const wav = await Storage.getBuffer(audioKey);
  const flac = await flacEncode(wav);
  if (flac.length >= wav.length) {
    return { id: rel.id, skipped: "FLAC would not be smaller (" + wav.length + " -> " + flac.length + ")" };
  }
  const flacKey = audioKey.replace(/\.wav$/i, ".flac");
  const next = Object.assign({}, rel, {
    audioKey: flacKey,
    audioFormat: "flac",
    audioSize: flac.size || flac.length,
    audioName: String(rel.audioName || "master.wav").replace(/\.wav$/i, ".flac"),
    rawAudioKey: "",
    archivedAt: new Date().toISOString()
  });
  await Storage.putBuffer(flacKey, flac, "audio/flac");
  await Storage.remove(audioKey);
  return { id: rel.id, converted: true, from: audioKey, to: flacKey, before: wav.length, after: flac.length, savedBytes: wav.length - flac.length, release: next };
}

/* Archive all uncompressed masters in the database.
 * opts.userId  limit to one user's releases
 * opts.all     include live releases of any age (default: only non-live or live > 30 days)
 * Returns { checked, converted, savedBytes, files: [...] }
 */
async function archiveReleases(pool, opts) {
  opts = opts || {};
  const params = [];
  let where = "data ? 'audioKey' AND data->>'audioKey' <> ''";
  if (opts.userId) { params.push(opts.userId); where += " AND user_id = $" + params.length; }
  if (!opts.all) {
    // Default scope: releases that are old or not live. Live releases younger than 30 days are left alone.
    where += " AND (status <> 'live' OR (live_at IS NOT NULL AND live_at < now() - interval '30 days'))";
  }
  const q = await pool.query("SELECT * FROM releases WHERE " + where + " ORDER BY created_at ASC", params);
  const summary = { checked: q.rows.length, converted: 0, savedBytes: 0, files: [] };
  for (const row of q.rows) {
    const res = await compressRelease(row.data);
    summary.files.push(res);
    if (res.converted) {
      summary.converted++;
      summary.savedBytes += res.savedBytes;
      await pool.query(
        "UPDATE releases SET data = $1, submitted_at = COALESCE(submitted_at, $2), live_at = COALESCE(live_at, $3) WHERE id = $4",
        [JSON.stringify(res.release), res.release.submittedAt || null, res.release.liveAt || null, row.id]
      );
    }
  }
  return summary;
}

module.exports = { archiveReleases, compressRelease, flacEncode };

if (require.main === module) {
  (async function () {
    const { Pool } = require("pg");
    const url = process.env.DATABASE_URL || "";
    if (!url) { console.error("Missing DATABASE_URL."); process.exit(1); }
    const local = /localhost|127\.0\.0\.1|::1/.test(url);
    const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 2 });
    try {
      const all = process.argv.includes("--all");
      const summary = await archiveReleases(pool, { all: all });
      console.log("Archive pass (" + Storage.driver() + " storage) — checked " + summary.checked + ", converted " + summary.converted + ", saved " + summary.savedBytes + " bytes");
      summary.files.forEach(function (f) {
        console.log("  " + f.id + ": " + (f.converted ? "WAV -> FLAC " + f.before + " -> " + f.after + " bytes" : "skipped (" + f.skipped + ")"));
      });
    } catch (e) {
      console.error("Archive failed:", e && e.message || e);
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  })();
}
