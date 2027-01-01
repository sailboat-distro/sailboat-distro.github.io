/* Sailboat — browser checks for cover art and audio before upload.
 * Hard rules return status "fail" and block submit. Soft rules return "warn".
 */
window.SBMedia = (function () {
  "use strict";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
  function mb(bytes) { return (bytes / (1024 * 1024)).toFixed(2) + " MB"; }
  function fmtDur(sec) {
    if (!isFinite(sec) || sec <= 0) return "—";
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return m + ":" + String(s).padStart(2, "0");
  }
  function check(name, status, detail, hint) { return { name: name, status: status, detail: detail || "", hint: hint || "" }; }
  function result(checks) { return { ok: checks.every(function (c) { return c.status !== "fail"; }), checks: checks }; }

  function extOf(name) {
    const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }

  function checkCover(file, dims) {
    const checks = [];
    const ext = extOf(file && file.name);
    const type = String((file && file.type) || "").toLowerCase();
    const isJpg = type === "image/jpeg" || ext === "jpg" || ext === "jpeg";
    const isPng = type === "image/png" || ext === "png";
    if (isJpg || isPng) {
      checks.push(check("Format", "pass", isPng ? "PNG" : "JPG", ""));
    } else {
      checks.push(check("Format", "fail", (type || ext || "unknown") + " is not supported", "Use a JPG or PNG file."));
    }
    const size = Number(file && file.size) || 0;
    if (size > 0 && size <= 10 * 1024 * 1024) checks.push(check("File size", "pass", mb(size) + " (under 10 MB)", ""));
    else if (size > 10 * 1024 * 1024) checks.push(check("File size", "fail", mb(size) + " (over 10 MB)", "Keep the cover under 10 MB. Save it at a lower quality."));
    else checks.push(check("File size", "fail", "Empty file", "Pick a cover image again."));

    if (!dims || !dims.width || !dims.height) {
      checks.push(check("Dimensions", "fail", "Could not read the image size", "Try another JPG or PNG file."));
      return result(checks);
    }
    const w = dims.width, h = dims.height;
    if (w === h) checks.push(check("Square", "pass", w + " × " + h + " px", ""));
    else checks.push(check("Square", "fail", w + " × " + h + " px is not square", "Crop the cover to a square. Example: 3000 × 3000 px."));
    if (w >= 3000 && h >= 3000) checks.push(check("Resolution", "pass", w + " × " + h + " px (at least 3000 × 3000)", ""));
    else checks.push(check("Resolution", "fail", w + " × " + h + " px is too small", "Use a cover of at least 3000 × 3000 px."));
    return result(checks);
  }

  async function slice(file, start, end) {
    const blob = file.slice(start, Math.min(end, file.size));
    if (blob.arrayBuffer) return await blob.arrayBuffer();
    return await new Promise(function (resolve, reject) {
      const fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error("read failed")); };
      fr.readAsArrayBuffer(blob);
    });
  }

  function parseWav(buf, fileSize) {
    const dv = new DataView(buf);
    function tag(off) { return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3)); }
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
    let fmt = null, dataSize = 0;
    let off = 12;
    while (off + 8 <= buf.byteLength) {
      const id = tag(off), len = dv.getUint32(off + 4, true);
      if (id === "fmt " && off + 8 + 16 <= buf.byteLength) {
        fmt = {
          channels: dv.getUint16(off + 10, true),
          sampleRate: dv.getUint32(off + 12, true),
          bits: dv.getUint16(off + 22, true)
        };
      } else if (id === "data") {
        dataSize = len || Math.max(0, fileSize - (off + 8));
        break;
      }
      off += 8 + len + (len % 2);
      if (len <= 0 && id !== "data") break;
    }
    if (!fmt || !fmt.sampleRate || !fmt.channels) return null;
    const bytesPerSec = fmt.sampleRate * fmt.channels * Math.max(8, fmt.bits) / 8;
    return { format: "WAV", sampleRate: fmt.sampleRate, channels: fmt.channels, duration: bytesPerSec ? dataSize / bytesPerSec : 0, bits: fmt.bits };
  }

  function parseFlac(buf) {
    const dv = new DataView(buf);
    if (buf.byteLength < 42) return null;
    const sig = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (sig !== "fLaC") return null;
    const b = [];
    for (let i = 0; i < 18; i++) b.push(dv.getUint8(i));
    const rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
    const channels = ((b[12] >> 1) & 7) + 1;
    const total = ((b[13] & 0x0f) * 4294967296) + ((b[14] << 24) >>> 0) + (b[15] << 16) + (b[16] << 8) + b[17];
    if (!rate) return null;
    return { format: "FLAC", sampleRate: rate, channels: channels, duration: total / rate, bits: (((b[12] & 1) << 4) | (b[13] >> 4)) + 1 };
  }

  function parseMp3(buf, fileSize) {
    const dv = new DataView(buf);
    let start = 0;
    if (buf.byteLength > 10 && dv.getUint8(0) === 0x49 && dv.getUint8(1) === 0x44 && dv.getUint8(2) === 0x33) {
      const size = ((dv.getUint8(6) & 0x7f) << 21) | ((dv.getUint8(7) & 0x7f) << 14) | ((dv.getUint8(8) & 0x7f) << 7) | (dv.getUint8(9) & 0x7f);
      start = 10 + size;
    }
    const scanEnd = Math.min(buf.byteLength - 4, start + 65536);
    let frame = -1;
    for (let i = start; i < scanEnd; i++) {
      if (dv.getUint8(i) === 0xff && (dv.getUint8(i + 1) & 0xe0) === 0xe0) {
        const ver = (dv.getUint8(i + 1) >> 3) & 3;
        const layer = (dv.getUint8(i + 1) >> 1) & 3;
        const brIdx = (dv.getUint8(i + 2) >> 4) & 0x0f;
        const srIdx = (dv.getUint8(i + 2) >> 2) & 3;
        if (ver !== 1 && layer !== 0 && brIdx !== 0 && brIdx !== 15 && srIdx !== 3) { frame = i; break; }
      }
    }
    if (frame < 0) return null;
    const b1 = dv.getUint8(frame + 1), b2 = dv.getUint8(frame + 2), b3 = dv.getUint8(frame + 3);
    const ver = (b1 >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (b1 >> 1) & 3;
    const brIdx = (b2 >> 4) & 0x0f, srIdx = (b2 >> 2) & 3;
    const mode = (b3 >> 6) & 3;
    const br1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const br2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    const sr1 = [44100, 48000, 32000];
    // Only Layer III bitrate tables are common for masters; fall back to the MPEG1 table for other layers.
    const kbps = layer === 1 ? (ver === 3 ? br1[brIdx] : br2[brIdx]) : (ver === 3 ? br1[brIdx] : br2[brIdx]);
    let sampleRate = sr1[srIdx] || 0;
    if (ver === 2) sampleRate = sampleRate / 2;
    else if (ver === 0) sampleRate = sampleRate / 4;
    const channels = mode === 3 ? 1 : 2;
    const audioBytes = Math.max(0, fileSize - start);
    const duration = kbps > 0 ? audioBytes * 8 / (kbps * 1000) : 0;
    return { format: "MP3", sampleRate: sampleRate, channels: channels, duration: duration, kbps: kbps };
  }

  async function checkAudio(file) {
    const checks = [];
    const ext = extOf(file && file.name);
    const type = String((file && file.type) || "").toLowerCase();
    const isWav = ext === "wav" || type === "audio/wav" || type === "audio/x-wav" || type === "audio/wave";
    const isFlac = ext === "flac" || type === "audio/flac" || type === "audio/x-flac";
    const isMp3 = ext === "mp3" || type === "audio/mpeg" || type === "audio/mp3";
    const fmtName = isWav ? "WAV" : isFlac ? "FLAC" : isMp3 ? "MP3" : (ext || type || "unknown").toUpperCase();
    if (isWav || isFlac || isMp3) checks.push(check("Format", "pass", fmtName, ""));
    else checks.push(check("Format", "fail", fmtName + " is not supported", "Use a WAV, FLAC or MP3 file."));

    let meta = null;
    if (isWav || isFlac || isMp3) {
      try {
        const buf = await slice(file, 0, isWav ? 65536 : isMp3 ? 131072 : 65536);
        if (isWav) meta = parseWav(buf, file.size);
        else if (isFlac) meta = parseFlac(buf);
        else meta = parseMp3(buf, file.size);
      } catch (e) { meta = null; }
    }
    if (!meta) {
      checks.push(check("Sample rate", "fail", "Could not read the audio header", "Try a standard WAV, FLAC or MP3 file."));
      checks.push(check("Channels", "fail", "Could not read the channel count", "Try a standard WAV, FLAC or MP3 file."));
      checks.push(check("Duration", "fail", "Could not read the track length", "Try a standard WAV, FLAC or MP3 file."));
      return Object.assign(result(checks), { meta: null });
    }
    const khz = (meta.sampleRate / 1000).toFixed(meta.sampleRate % 1000 ? 1 : 0) + " kHz";
    if (meta.sampleRate >= 44100) checks.push(check("Sample rate", "pass", khz + " (" + meta.sampleRate + " Hz)", ""));
    else checks.push(check("Sample rate", "warn", khz + " is below CD quality", "44.1 kHz or higher is best for stores. 48 kHz is common for masters."));
    if (meta.channels === 1 || meta.channels === 2) checks.push(check("Channels", "pass", meta.channels === 1 ? "Mono (1 channel)" : "Stereo (2 channels)", ""));
    else checks.push(check("Channels", "warn", meta.channels + " channels", "Stereo or mono is best for stores. Check the mix."));
    if (meta.duration > 0) {
      if (meta.duration < 30) checks.push(check("Duration", "warn", fmtDur(meta.duration) + " (short)", "Tracks under 30 seconds may be flagged by some stores."));
      else if (meta.duration > 15 * 60) checks.push(check("Duration", "warn", fmtDur(meta.duration) + " (long)", "Tracks over 15 minutes are unusual. Check you picked the right file."));
      else checks.push(check("Duration", "pass", fmtDur(meta.duration), ""));
    } else {
      checks.push(check("Duration", "warn", "Unknown length", "Check the file in a player before you submit."));
    }
    if (fmtName === "MP3") checks.push(check("Quality", "warn", "MP3 is a lossy format", "WAV or FLAC is better for masters. MP3 is still accepted."));
    return Object.assign(result(checks), { meta: meta });
  }

  const ICON = { pass: "✓", warn: "!", fail: "✕" };
  const WORD = { pass: "Pass", warn: "Warning", fail: "Fail" };

  function renderSection(title, res, emptyText) {
    let html = '<div class="media-check"><div class="mono-label">' + esc(title) + "</div>";
    if (!res) { html += '<p class="hint">' + esc(emptyText) + "</p></div>"; return html; }
    html += '<ul class="media-list">' + res.checks.map(function (c) {
      return '<li class="media-item media-item--' + c.status + '">' +
        '<span class="media-icon" aria-hidden="true">' + (ICON[c.status] || "·") + "</span>" +
        '<div><div class="media-top"><strong>' + esc(c.name) + '</strong> <span class="media-word">' + WORD[c.status] + "</span></div>" +
        (c.detail ? '<div class="media-detail">' + esc(c.detail) + "</div>" : "") +
        (c.hint ? '<div class="media-hint">' + esc(c.hint) + "</div>" : "") +
        "</div></li>";
    }).join("") + "</ul></div>";
    return html;
  }

  return { checkCover: checkCover, checkAudio: checkAudio, renderSection: renderSection, fmtDur: fmtDur, mb: mb };
})();
