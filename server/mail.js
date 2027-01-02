/* Sailboat — mail sender.
 * Main transport: Brevo SMTP relay (SMTP_HOST=smtp-relay.brevo.com, SMTP_PORT=587,
 * STARTTLS, SMTP_USER=Brevo account login email, SMTP_PASS=Brevo SMTP key).
 * Optional extra: Resend HTTPS API (RESEND_API_KEY), used first when it is set.
 * Order: Resend key if set, else Brevo SMTP, else skip and log.
 * Sender address: MAIL_FROM (default hello@sailboat.us.ci).
 * When no transport is configured, mail is skipped and logged. Mail never throws.
 */
"use strict";
const net = require("net");
const tls = require("tls");

const DEFAULT_FROM = "hello@sailboat.us.ci";
const DEFAULT_REPLY_TO = "hello@sailboat.us.ci";
const DEFAULT_SMTP_HOST = "smtp-relay.brevo.com";
const DEFAULT_SMTP_PORT = 587;
const RESEND_URL = "https://api.resend.com/emails";

// Optional suppression check set by the server: async (email) => true when the address must be skipped.
let suppressor = null;
function setSuppressor(fn) { suppressor = typeof fn === "function" ? fn : null; }
function defaultReplyTo() { return String(process.env.REPLY_TO || "").trim() || DEFAULT_REPLY_TO; }

function config() {
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const host = String(process.env.SMTP_HOST || "").trim() || DEFAULT_SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || DEFAULT_SMTP_PORT;
  const user = String(process.env.SMTP_USER || "").trim();
  const pass = String(process.env.SMTP_PASS || "");
  const from = String(process.env.MAIL_FROM || "").trim() || DEFAULT_FROM;
  const replyTo = defaultReplyTo();
  const smtpReady = !!(host && user && pass);
  return { resendKey: resendKey, host: host, port: port, user: user, pass: pass, from: from, replyTo: replyTo, smtpReady: smtpReady, ready: !!(resendKey || smtpReady) };
}

function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }
function newMessageId(from) {
  const domain = (String(from || "").match(/@([^\s>]+)/) || [])[1] || "sailboat.us.ci";
  return "<" + Date.now().toString(36) + "." + Math.random().toString(36).slice(2, 12) + "@" + domain + ">";
}

function buildMessage(from, to, subject, text, html, replyTo, messageId) {
  const date = new Date().toUTCString();
  const headers = [
    "From: " + cleanLine(from),
    "To: " + cleanLine(to),
    "Subject: " + cleanLine(subject),
    "Date: " + date,
    "Reply-To: " + cleanLine(replyTo || defaultReplyTo()),
    "Message-ID: " + cleanLine(messageId || newMessageId(from)),
    "MIME-Version: 1.0"
  ];
  let body;
  if (html) {
    const boundary = "sb_" + Date.now().toString(36) + Math.random().toString(36).slice(2);
    headers.push('Content-Type: multipart/alternative; boundary="' + boundary + '"');
    body = [
      "--" + boundary,
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      String(text || "").replace(/\r\n/g, "\n"),
      "--" + boundary,
      "Content-Type: text/html; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      String(html).replace(/\r\n/g, "\n"),
      "--" + boundary + "--"
    ].join("\r\n");
  } else {
    headers.push("Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: 8bit");
    body = String(text || "").replace(/\r\n/g, "\n");
  }
  const raw = (headers.join("\r\n") + "\r\n\r\n" + body).replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  return raw.split("\r\n").map(function (line) { return line.charAt(0) === "." ? "." + line : line; }).join("\r\n");
}

// One SMTP session. Resolves on success, rejects on any error or timeout.
function smtpSend(cfg, to, subject, text, html, replyTo, messageId) {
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
      socket.write(buildMessage(cfg.from, to, subject, text, html, replyTo, messageId) + "\r\n.\r\n");
      await cmd(null, [250]);
      try { await cmd("QUIT", [221]); } catch (e) { /* message was accepted */ }
      finish();
    }
    run().catch(finish);
  });
}

// Resend HTTPS API. Resolves on success, rejects on any error or timeout.
async function resendSend(cfg, to, subject, text, html, replyTo) {
  const payload = { from: cfg.from, to: [to], subject: subject };
  if (text) payload.text = text;
  if (html) payload.html = html;
  payload.reply_to = replyTo || cfg.replyTo || defaultReplyTo();
  let signal;
  try { if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) signal = AbortSignal.timeout(15000); } catch (e) { /* ignore */ }
  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: { "Authorization": "Bearer " + cfg.resendKey, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: signal
  });
  const raw = await res.text();
  if (!res.ok) throw new Error("Resend error " + res.status + ": " + raw.slice(0, 300));
  let id = "";
  try { id = String((JSON.parse(raw) || {}).id || ""); } catch (e) { id = ""; }
  return { raw: raw, id: id };
}

async function send(options) {
  const cfg = config();
  const to = cleanLine(options && options.to);
  const subject = cleanLine(options && options.subject);
  const text = String((options && options.text) || "");
  const html = String((options && options.html) || "");
  const replyTo = cleanLine((options && options.replyTo) || cfg.replyTo || defaultReplyTo());
  const messageId = (options && options.messageId) || newMessageId(cfg.from);
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.log("[mail] skipped (no valid recipient): " + subject);
    return { ok: false, skipped: true };
  }
  if (suppressor) {
    try {
      if (await suppressor(to)) {
        console.log("[mail] skipped (suppressed address): " + subject + " -> " + to);
        return { ok: false, skipped: true, suppressed: true };
      }
    } catch (e) { /* never block mail on a check error */ }
  }
  if (!cfg.ready) {
    console.log("[mail] skipped (no mail transport is configured): " + subject + " -> " + to);
    return { ok: false, skipped: true };
  }
  try {
    if (cfg.resendKey) {
      const out = await resendSend(cfg, to, subject, text, html, replyTo);
      console.log("[mail] sent via Resend: " + subject + " -> " + to);
      return { ok: true, via: "resend", messageId: out.id || messageId, replyTo: replyTo };
    }
    await smtpSend(cfg, to, subject, text, html, replyTo, messageId);
    console.log("[mail] sent via SMTP (" + cfg.host + ":" + cfg.port + "): " + subject + " -> " + to);
    return { ok: true, via: "smtp", messageId: messageId, replyTo: replyTo };
  } catch (e) {
    console.error("[mail] failed: " + subject + " -> " + to + ": " + (e && e.message || e));
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { send: send, config: config, buildMessage: buildMessage, setSuppressor: setSuppressor, defaultReplyTo: defaultReplyTo, DEFAULT_FROM: DEFAULT_FROM, DEFAULT_REPLY_TO: DEFAULT_REPLY_TO, DEFAULT_SMTP_HOST: DEFAULT_SMTP_HOST, DEFAULT_SMTP_PORT: DEFAULT_SMTP_PORT };
