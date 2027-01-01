/* Sailboat — simple SMTP mailer. No dependencies.
 * Env vars: SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, MAIL_FROM.
 * When the vars are missing, mail is skipped and logged. Mail never throws.
 */
"use strict";
const net = require("net");
const tls = require("tls");

const DEFAULT_FROM = "hello@sailboat-distro.github.io";

function config() {
  const host = String(process.env.SMTP_HOST || "").trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = String(process.env.SMTP_USER || "").trim();
  const pass = String(process.env.SMTP_PASS || "");
  const from = String(process.env.MAIL_FROM || "").trim() || DEFAULT_FROM;
  return { host: host, port: port, user: user, pass: pass, from: from, ready: !!(host && user && pass) };
}

function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }

function buildMessage(from, to, subject, text) {
  const date = new Date().toUTCString();
  const body = String(text || "").replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  const stuffed = body.split("\r\n").map(function (line) { return line.charAt(0) === "." ? "." + line : line; }).join("\r\n");
  return [
    "From: " + cleanLine(from),
    "To: " + cleanLine(to),
    "Subject: " + cleanLine(subject),
    "Date: " + date,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    stuffed
  ].join("\r\n");
}

// One SMTP session. Resolves on success, rejects on any error or timeout.
function smtpSend(cfg, to, subject, text) {
  return new Promise(function (resolve, reject) {
    let socket = null;
    let settled = false;
    let buffer = "";
    const lines = [];
    let waiter = null;
    const timer = setTimeout(function () { finish(new Error("SMTP timeout.")); }, 12000);

    function finish(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (socket) socket.destroy(); } catch (e) { /* ignore */ }
      if (err) reject(err);
      else resolve();
    }
    function deliverLines() {
      if (!waiter) return;
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^(\d{3})([ -]?)(.*)$/);
        if (m && m[2] !== "-") {
          const reply = { code: Number(m[1]), text: lines.slice(0, i + 1).join("\n"), all: lines.slice(0, i + 1).slice() };
          lines.splice(0, i + 1);
          const w = waiter;
          waiter = null;
          w(reply);
          return;
        }
      }
    }
    function read(sock) {
      sock.setEncoding("utf8");
      sock.on("data", function (chunk) {
        buffer += chunk;
        let idx;
        while ((idx = buffer.indexOf("\n")) !== -1) {
          lines.push(buffer.slice(0, idx).replace(/\r$/, ""));
          buffer = buffer.slice(idx + 1);
        }
        deliverLines();
      });
      sock.on("error", function (e) { finish(e); });
      sock.on("close", function () { finish(new Error("SMTP connection closed.")); });
    }
    function waitReply() {
      return new Promise(function (res) {
        waiter = res;
        deliverLines();
      });
    }
    async function cmd(line, okCodes) {
      if (line !== null) socket.write(line + "\r\n");
      const r = await waitReply();
      if (okCodes && okCodes.indexOf(r.code) === -1) throw new Error("SMTP error " + r.code + ": " + r.text.split("\n").pop());
      return r;
    }

    async function run() {
      if (cfg.port === 465) {
        socket = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host });
      } else {
        socket = net.connect({ host: cfg.host, port: cfg.port });
      }
      read(socket);
      await cmd(null, [220]);
      let ehlo = await cmd("EHLO sailboat.local", [250]);
      if (cfg.port !== 465 && /STARTTLS/i.test(ehlo.text)) {
        await cmd("STARTTLS", [220]);
        socket.removeAllListeners();
        socket = tls.connect({ socket: socket, servername: cfg.host });
        buffer = ""; lines.length = 0; waiter = null;
        read(socket);
        ehlo = await cmd("EHLO sailboat.local", [250]);
      }
      const authPlain = /AUTH[^\n]*PLAIN/i.test(ehlo.text);
      const authLogin = /AUTH[^\n]*LOGIN/i.test(ehlo.text);
      if (authPlain && !authLogin) {
        const token = Buffer.from("\u0000" + cfg.user + "\u0000" + cfg.pass, "utf8").toString("base64");
        await cmd("AUTH PLAIN " + token, [235]);
      } else {
        await cmd("AUTH LOGIN", [334]);
        await cmd(Buffer.from(cfg.user, "utf8").toString("base64"), [334]);
        await cmd(Buffer.from(cfg.pass, "utf8").toString("base64"), [235]);
      }
      await cmd("MAIL FROM:<" + cleanLine(cfg.from) + ">", [250]);
      await cmd("RCPT TO:<" + cleanLine(to) + ">", [250, 251]);
      await cmd("DATA", [354]);
      socket.write(buildMessage(cfg.from, to, subject, text) + "\r\n.\r\n");
      await cmd(null, [250]);
      try { await cmd("QUIT", [221]); } catch (e) { /* message was accepted */ }
      finish();
    }
    run().catch(finish);
  });
}

async function send(options) {
  const cfg = config();
  const to = cleanLine(options && options.to);
  const subject = cleanLine(options && options.subject);
  const text = String((options && options.text) || "");
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.log("[mail] skipped (no valid recipient): " + subject);
    return { ok: false, skipped: true };
  }
  if (!cfg.ready) {
    console.log("[mail] skipped (SMTP is not configured): " + subject + " -> " + to);
    return { ok: false, skipped: true };
  }
  try {
    await smtpSend(cfg, to, subject, text);
    console.log("[mail] sent: " + subject + " -> " + to);
    return { ok: true };
  } catch (e) {
    console.error("[mail] failed: " + subject + " -> " + to + ": " + (e && e.message || e));
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { send: send, config: config, DEFAULT_FROM: DEFAULT_FROM };
