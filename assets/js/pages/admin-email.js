/* Sailboat — admin: Email tab (compose, drafts/schedules, templates, alerts, log) */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const A = window.SBAdmin;
  const user = await A.start("email", "admin-email-root");
  if (!user) return;

  const root = document.getElementById("admin-email-root");
  const main = document.getElementById("main");
  const defaultLink = ((CFG.brand && CFG.brand.siteUrl) || "https://sailboat.us.ci").replace(/\/+$/, "") + "/dashboard/";

  const state = {
    status: null,
    plans: [],
    accounts: [],
    templates: [],
    log: [],
    schedules: [],
    alerts: null,
    suppressedSet: {},
    tokens: [],
    recipientMode: "one",
    accountId: "",
    accountQuery: "",
    plan: "",
    emailsText: "",
    subject: "",
    preheader: "",
    body: "",
    buttonText: "",
    buttonUrl: defaultLink,
    replyTo: "",
    editingScheduleId: "",
    preview: { subject: "", text: "", html: "", format: "html", error: "" },
    previewWidth: "desktop",
    modalTemplate: null,
    modalPreview: null,
    modalWidth: "desktop",
    editor: null,
    logDetail: null,
    sending: false,
    previewSeq: 0,
    previewTimer: null,
    editorSeq: 0,
    editorTimer: null,
    toastTimer: null
  };

  const MODE_LABELS = { custom: "Custom", template: "Template", test: "Test", sequence: "Sequence", presale: "Presale", warning: "Warning", winback: "Win-back", alert: "Alert" };

  /* ------------------------------- helpers -------------------------------- */

  function planName(id) { return A.planName(id); }
  function accountById(id) { return state.accounts.find(function (a) { return a.id === id; }) || null; }
  function filteredAccounts() {
    const q = state.accountQuery.trim().toLowerCase();
    if (!q) return state.accounts;
    return state.accounts.filter(function (a) {
      return (String(a.name || "") + " " + String(a.email || "")).toLowerCase().indexOf(q) !== -1;
    });
  }
  function parseEmailList(text) {
    const tokens = String(text || "").split(/[\s,;]+/).map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
    const seen = {};
    const valid = [];
    const invalid = [];
    let duplicates = 0;
    tokens.forEach(function (t) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) { invalid.push(t); return; }
      const key = t.toLowerCase();
      if (seen[key]) { duplicates++; return; }
      seen[key] = true;
      valid.push(t);
    });
    return { valid: valid, invalid: invalid, duplicates: duplicates };
  }
  function recipientEmails() {
    if (state.recipientMode === "one") {
      const acc = accountById(state.accountId);
      return acc && acc.email ? [acc.email] : [];
    }
    if (state.recipientMode === "all") return state.accounts.map(function (a) { return a.email; }).filter(Boolean);
    if (state.recipientMode === "plan") return state.accounts.filter(function (a) { return a.plan === state.plan; }).map(function (a) { return a.email; }).filter(Boolean);
    if (state.recipientMode === "emails") return parseEmailList(state.emailsText).valid;
    return [];
  }
  function recipientCount() { return recipientEmails().length; }
  function suppressedCount() {
    return recipientEmails().filter(function (e) { return !!state.suppressedSet[String(e || "").toLowerCase()]; }).length;
  }
  function composePayload() {
    return {
      mode: "custom",
      subject: state.subject,
      preheader: state.preheader,
      body: state.body,
      buttonText: state.buttonText,
      buttonUrl: state.buttonUrl,
      replyTo: state.replyTo
    };
  }
  function recipientPayload() {
    return {
      recipientMode: state.recipientMode,
      accountId: state.accountId,
      plan: state.plan,
      emails: state.recipientMode === "emails" ? parseEmailList(state.emailsText).valid : []
    };
  }
  function readCompose() {
    const val = function (id) { const el = root.querySelector(id); return el ? el.value : ""; };
    state.emailsText = val("#mail-emails");
    state.subject = val("#mail-subject");
    state.preheader = val("#mail-preheader");
    state.body = val("#mail-body");
    state.buttonText = val("#mail-button-text");
    state.buttonUrl = val("#mail-button-url");
    state.replyTo = val("#mail-reply-to");
  }
  function validateCompose() {
    if (!state.subject.trim()) return "Enter a subject.";
    if (!state.body.trim()) return "Enter a message.";
    const url = state.buttonUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) return "The button link must start with https:// or http://.";
    if (state.replyTo.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.replyTo.trim())) return "Enter a valid reply-to email address.";
    return "";
  }
  function showComposeError(msg) {
    const el = root.querySelector("#mail-compose-error");
    if (el) el.textContent = msg || "";
  }
  function updateComposeButtons() {
    const sendBtn = root.querySelector("#mail-send-btn");
    const testBtn = root.querySelector("#mail-test-btn");
    const draftBtn = root.querySelector("#mail-draft-btn");
    const schedBtn = root.querySelector("#mail-schedule-btn");
    const hint = root.querySelector("#mail-send-hint");
    const none = recipientCount() === 0;
    if (sendBtn) sendBtn.disabled = state.sending || none;
    if (testBtn) testBtn.disabled = state.sending;
    if (draftBtn) draftBtn.disabled = state.sending || none;
    if (schedBtn) schedBtn.disabled = state.sending || none;
    if (hint) hint.textContent = state.sending ? "Sending…" : "";
  }
  function isoToLocalInput(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function localInputToIso(v) {
    if (!v) return "";
    const d = new Date(v);
    return isNaN(d.getTime()) ? "" : d.toISOString();
  }
  function alertToast(msg, kind) {
    try { UI.toast(msg, kind || "ok"); } catch (e) { /* ignore */ }
  }

  /* ------------------------------- rendering ------------------------------- */

  function renderStatus() {
    const host = root.querySelector("#mail-status");
    if (!host) return;
    const st = state.status || {};
    const pillClass = st.provider === "brevo" ? "mail-pill--ok" : (st.provider === "resend" ? "mail-pill--resend" : "mail-pill--warn");
    const detail = st.provider === "brevo" && st.host
      ? UI.esc(st.host) + (st.port ? ":" + UI.esc(String(st.port)) : "") + " · STARTTLS"
      : (st.provider === "resend" ? "HTTPS API · used first when set" : "");
    host.innerHTML =
      '<section class="panel mail-status" aria-label="Mail status">' +
        '<div class="mail-status-main">' +
          '<div class="mail-status-block">' +
            '<div class="mono-label">Active sender</div>' +
            '<div class="mail-status-row"><span class="mail-pill ' + pillClass + '">' + UI.esc(st.label || "Not configured") + '</span>' + (detail ? '<span class="hint">' + detail + "</span>" : "") + "</div>" +
          "</div>" +
          '<div class="mail-status-block mail-status-from">' +
            '<div class="mono-label">MAIL_FROM</div>' +
            '<div class="mail-from-value">' + UI.esc(st.from || "—") + "</div>" +
          "</div>" +
        "</div>" +
        '<div class="mail-status-extra">' +
          '<span class="mail-mini"><span class="mono-label">Reply-To</span> ' + UI.esc(st.replyTo || "hello@sailboat.us.ci") + "</span>" +
          '<span class="mail-mini"><span class="mono-label">Brevo webhook</span> ' + (st.webhookConfigured ? "Configured" : "Not configured") + "</span>" +
          '<span class="mail-mini"><span class="mono-label">Staff alerts</span> ' + (st.discordConfigured ? "Discord on" : "Off · add DISCORD_WEBHOOK_URL") + "</span>" +
        "</div>" +
        '<p class="hint mail-status-note">' + (st.configured
          ? "Read from the server environment. Key values are never shown. Mail sends in small batches through a queue under Brevo's daily limit."
          : "No mail sender is configured. Sends are skipped and logged. Set Brevo SMTP or Resend on the server.") + "</p>" +
      "</section>";
  }

  function renderRepliesNote() {
    const host = root.querySelector("#mail-replies-note");
    if (!host) return;
    host.innerHTML =
      '<section class="panel mail-note" aria-label="Replies">' +
        '<div class="panel-head"><h2 class="panel-title">Replies</h2><span class="mono-label">How to read replies</span></div>' +
        '<p class="hint">Every email sets a Reply-To header: <code>REPLY_TO</code> when set on the server, else <code>hello@sailboat.us.ci</code>. To read replies in Gmail:</p>' +
        '<ol class="mail-note-list">' +
          '<li>Forward <strong>hello@</strong> and <strong>softmap@</strong> on the domain to the owner Gmail with ImprovMX. Add two MX records: <code>mx1.improvmx.com</code> priority <code>10</code> and <code>mx2.improvmx.com</code> priority <code>20</code>. Sailboat does not add MX records for you.</li>' +
          "<li>In Gmail, add the Brevo account as a \"Send mail as\" address and use the Brevo SMTP key to send. Replies then come from the same address your artists see.</li>" +
          "<li>Use the Reply-To field in the composer when one email needs a different reply address.</li>" +
        "</ol>" +
      "</section>";
  }

  function renderAccountOptions() {
    const sel = root.querySelector("#mail-account");
    const list = filteredAccounts();
    if (sel) {
      if (!list.some(function (a) { return a.id === state.accountId; })) {
        state.accountId = list.length ? list[0].id : "";
      }
      sel.innerHTML = list.length
        ? list.map(function (a) {
            return '<option value="' + UI.esc(a.id) + '">' + UI.esc(a.name || a.email) + " — " + UI.esc(a.email) + " (" + UI.esc(planName(a.plan)) + ")</option>";
          }).join("")
        : '<option value="">No account matches</option>';
      sel.value = state.accountId;
      sel.disabled = !list.length;
    }
    const summary = root.querySelector("#mail-recip-summary");
    if (summary) summary.textContent = recipientSummaryText();
    updateComposeButtons();
  }

  function renderPlanOptions() {
    const sel = root.querySelector("#mail-plan");
    if (!sel) return;
    sel.innerHTML = state.plans.map(function (p) {
      return '<option value="' + UI.esc(p.id) + '">' + UI.esc(p.name) + " ($" + UI.esc(String(p.price)) + "/mo)</option>";
    }).join("");
    if (!state.plans.some(function (p) { return p.id === state.plan; })) {
      state.plan = state.plans.length ? state.plans[0].id : "";
    }
    sel.value = state.plan;
    const summary = root.querySelector("#mail-recip-summary");
    if (summary) summary.textContent = recipientSummaryText();
    updateComposeButtons();
  }

  function recipientSummaryText() {
    const skip = suppressedCount();
    const skipText = skip ? " · " + skip + " suppressed will be skipped" : "";
    if (state.recipientMode === "one") {
      const acc = accountById(state.accountId);
      return (acc ? "1 recipient: " + (acc.name || acc.email) + " <" + acc.email + ">" : "Choose an account.") + (acc ? skipText : "");
    }
    if (state.recipientMode === "all") {
      const n = state.accounts.length;
      return (n ? n + (n === 1 ? " recipient" : " recipients") + ": all accounts" : "No accounts yet.") + (n ? skipText : "");
    }
    if (state.recipientMode === "emails") {
      const n = parseEmailList(state.emailsText).valid.length;
      return (n ? n + (n === 1 ? " recipient" : " recipients") + ": typed email addresses" : "No valid email addresses yet.") + (n ? skipText : "");
    }
    const n = state.accounts.filter(function (a) { return a.plan === state.plan; }).length;
    const name = state.plan ? planName(state.plan) : "";
    return (n ? n + (n === 1 ? " recipient" : " recipients") + " on the " + name + " plan" : "No accounts on the " + (name || "chosen") + " plan.") + (n ? skipText : "");
  }

  function renderEmailList() {
    const host = root.querySelector("#mail-email-feedback");
    const summary = root.querySelector("#mail-recip-summary");
    if (summary) summary.textContent = recipientSummaryText();
    updateComposeButtons();
    if (!host) return;
    const parsed = parseEmailList(state.emailsText);
    if (!parsed.valid.length && !parsed.invalid.length) {
      host.innerHTML = '<p class="hint mail-email-empty">Type or paste addresses. Separate them with commas, spaces or new lines. Any valid address works, with or without a Sailboat account.</p>';
      return;
    }
    let html = "";
    if (parsed.valid.length) {
      html += '<div class="mail-email-clean"><div class="mono-label">Clean list · ' + UI.esc(String(parsed.valid.length)) + (parsed.valid.length === 1 ? " address" : " addresses") + '</div>' +
        '<div class="mail-email-chips">' + parsed.valid.map(function (a) {
          const sup = !!state.suppressedSet[a.toLowerCase()];
          return '<span class="mail-email-chip' + (sup ? " is-suppressed" : "") + '">' + UI.esc(a) + (sup ? " · suppressed" : "") + "</span>";
        }).join("") + "</div></div>";
    } else {
      html += '<p class="hint mail-email-empty">No valid address yet. Fix the entries below.</p>';
    }
    if (parsed.invalid.length) {
      html += '<div class="mail-email-bad-wrap"><div class="mono-label">Not valid · fix or remove</div>' +
        '<div class="mail-email-bad-list">' + parsed.invalid.map(function (a) { return '<span class="mail-email-bad">' + UI.esc(a) + "</span>"; }).join("") + "</div></div>";
    }
    if (parsed.duplicates) {
      html += '<p class="hint">' + UI.esc(String(parsed.duplicates)) + " duplicate" + (parsed.duplicates === 1 ? "" : "s") + " dropped.</p>";
    }
    host.innerHTML = html;
  }

  function fitFrame(frame) {
    if (!frame || frame.hidden) return;
    try {
      const doc = frame.contentDocument;
      if (doc && doc.documentElement) {
        const bodyH = doc.body ? doc.body.scrollHeight : 0;
        const h = Math.max(doc.documentElement.scrollHeight, bodyH);
        frame.style.height = Math.max(280, Math.min(2600, h + 12)) + "px";
      }
    } catch (e) {
      frame.style.height = "620px";
    }
  }

  function applyPreview(stage, preview) {
    if (!stage) return;
    const frame = stage.querySelector("iframe");
    const pre = stage.querySelector("pre");
    const p = preview || {};
    if (p.format === "text") {
      if (pre) { pre.hidden = false; pre.textContent = p.text || ""; }
      if (frame) { frame.hidden = true; frame.removeAttribute("srcdoc"); }
      return;
    }
    if (pre) pre.hidden = true;
    if (frame) { frame.hidden = false; frame.srcdoc = p.html || ""; }
  }

  function renderComposePreview() {
    const subjectEl = root.querySelector("#mail-preview-subject");
    const stage = root.querySelector("#mail-preview-stage");
    const errEl = root.querySelector("#mail-preview-error");
    const p = state.preview || {};
    if (subjectEl) subjectEl.textContent = p.error ? "Live preview" : (p.subject ? "Subject: " + p.subject : "Subject preview");
    if (errEl) {
      errEl.textContent = p.error || "";
      errEl.classList.toggle("is-error", !!p.error && !p.neutral);
    }
    if (stage) {
      stage.classList.toggle("is-phone", state.previewWidth === "phone");
      applyPreview(stage, p);
    }
    root.querySelectorAll("[data-preview-width]").forEach(function (btn) {
      const on = btn.dataset.previewWidth === state.previewWidth;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderTemplates() {
    const host = root.querySelector("#mail-template-list");
    const countEl = root.querySelector("#mail-template-count");
    if (!host) return;
    if (countEl) countEl.textContent = state.templates.length + " template" + (state.templates.length === 1 ? "" : "s");
    if (!state.templates.length) { host.innerHTML = '<p class="hint">No templates found.</p>'; return; }
    host.innerHTML = '<div class="table-wrap"><table class="table admin-table mail-template-table">' +
      "<thead><tr><th>Email</th><th>When it sends</th><th>Format</th><th>Actions</th></tr></thead><tbody>" +
      state.templates.map(function (t) {
        return '<tr data-template-row="' + UI.esc(t.key) + '">' +
          '<td><span class="cell-main">' + UI.esc(t.name) + (t.customized ? ' <span class="pill mail-edit-pill">Edited</span>' : "") + '</span><span class="cell-sub">' + UI.esc(t.subject || "") + "</span></td>" +
          '<td class="wrap">' + UI.esc(t.trigger) + "</td>" +
          '<td><span class="pill mail-format-pill">' + UI.esc(t.category || "Branded layout") + (t.marketing ? " · unsubscribe" : "") + "</span></td>" +
          '<td class="wrap"><div class="payout-actions">' +
            '<button type="button" class="btn btn--sm" data-template-preview="' + UI.esc(t.key) + '">Preview</button>' +
            '<button type="button" class="btn btn--sm" data-template-edit="' + UI.esc(t.key) + '">Edit</button>' +
            '<button type="button" class="btn btn--sm btn--ink" data-template-test="' + UI.esc(t.key) + '">Send test to me</button>' +
          "</div></td>" +
        "</tr>";
      }).join("") +
      "</tbody></table></div>";
  }

  function renderSchedules() {
    const host = root.querySelector("#mail-schedule-list");
    const countEl = root.querySelector("#mail-schedule-count");
    if (!host) return;
    if (countEl) countEl.textContent = state.schedules.length + (state.schedules.length === 1 ? " item" : " items");
    if (!state.schedules.length) {
      host.innerHTML = '<p class="hint">No drafts or scheduled emails. Use Save draft or Schedule in the composer.</p>';
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table admin-table mail-schedule-table">' +
      "<thead><tr><th>Subject</th><th>When (your local time)</th><th>Recipients</th><th>Status</th><th>Actions</th></tr></thead><tbody>" +
      state.schedules.map(function (s) {
        const when = s.status === "scheduled" && s.scheduledAt
          ? A.fmtDateTime(s.scheduledAt)
          : (s.status === "failed" ? "Not sent" : "No date yet");
        const rc = s.recipientCount ? s.recipientCount + (s.recipientCount === 1 ? " recipient" : " recipients") : "No recipients";
        const statusPill = s.status === "failed"
          ? '<span class="pill mail-sched-pill mail-sched-pill--fail">Failed</span>' + (s.error ? '<span class="cell-sub">' + UI.esc(s.error) + "</span>" : "")
          : (s.status === "scheduled" ? '<span class="pill mail-sched-pill mail-sched-pill--on">Scheduled</span>' : '<span class="pill mail-sched-pill">Draft</span>');
        return "<tr>" +
          '<td class="wrap"><span class="cell-main">' + UI.esc(s.subject || "—") + "</span></td>" +
          "<td>" + UI.esc(when) + "</td>" +
          "<td>" + UI.esc(rc) + "</td>" +
          "<td>" + statusPill + "</td>" +
          '<td class="wrap"><div class="payout-actions">' +
            '<button type="button" class="btn btn--sm" data-sched-edit="' + UI.esc(s.id) + '">Edit</button>' +
            '<button type="button" class="btn btn--sm btn--ink" data-sched-send="' + UI.esc(s.id) + '">Send now</button>' +
            '<button type="button" class="btn btn--sm" data-sched-cancel="' + UI.esc(s.id) + '">Cancel</button>' +
          "</div></td>" +
        "</tr>";
      }).join("") +
      "</tbody></table></div>";
  }

  function renderAlerts() {
    const host = root.querySelector("#mail-alerts-panel-body");
    if (!host) return;
    const a = state.alerts || { alerts: [] };
    const on = !!a.discordConfigured;
    host.innerHTML =
      (on ? "" : '<p class="mail-alert-off"><strong>Staff alerts are off.</strong> Add <code>DISCORD_WEBHOOK_URL</code> on Render to turn alerts on.</p>') +
      '<div class="mail-alert-list">' +
        (a.alerts || []).map(function (t) {
          return '<label class="mail-alert-item"><input type="checkbox" data-alert-key="' + UI.esc(t.key) + '"' + (t.enabled ? " checked" : "") + '><span>' + UI.esc(t.label) + "</span></label>";
        }).join("") +
      "</div>" +
      '<p class="hint">' + (on
        ? "Alerts post to your Discord webhook only. No alert email is sent. Bursts within 2 minutes group into one message. Each alert names the event and links to the right admin page."
        : "Toggles are saved, but no alert posts until <code>DISCORD_WEBHOOK_URL</code> is set on Render. No alert email is sent.") + "</p>" +
      '<div class="form-actions"><button type="button" class="btn btn--ink" id="mail-alerts-save">Save alert settings</button><button type="button" class="btn" id="mail-alerts-test">Send test alert</button><span class="hint" id="mail-alerts-hint"></span></div>';
  }

  function eventSummary(s) {
    if (!s) return "";
    const bits = [];
    bits.push('<span class="mail-stat"><span class="mono-label">Delivered</span> ' + UI.esc(String(s.delivered || 0)) + "</span>");
    bits.push('<span class="mail-stat"><span class="mono-label">Bounced</span> ' + UI.esc(String(s.bounced || 0)) + "</span>");
    bits.push('<span class="mail-stat"><span class="mono-label">Opened</span> ' + UI.esc(String(s.opened || 0)) + "</span>");
    bits.push('<span class="mail-stat"><span class="mono-label">Clicked</span> ' + UI.esc(String(s.clicked || 0)) + "</span>");
    return bits.join("");
  }

  function logRowHtml(r) {
    const who = UI.esc(r.staffName || (r.mode === "alert" ? "Sailboat" : (r.mode === "custom" || r.mode === "template" ? "Staff" : "Sailboat"))) + (r.staffEmail ? '<span class="cell-sub">' + UI.esc(r.staffEmail) + "</span>" : "");
    const mode = r.mode || "custom";
    const modeBits = '<span class="pill mail-mode-pill mail-mode-pill--' + UI.esc(mode) + '">' + UI.esc(MODE_LABELS[mode] || mode) + "</span>";
    const tpl = r.templateName ? '<span class="cell-sub">' + UI.esc(r.templateName) + "</span>" : "";
    const list = Array.isArray(r.recipients) ? r.recipients : [];
    let listHtml = '<span class="muted">0 recipients</span>';
    if (list.length) {
      listHtml = '<details class="mail-log-recip"><summary>' + UI.esc(String(r.recipientCount)) + (r.recipientCount === 1 ? " recipient" : " recipients") + "</summary>" +
        '<div class="mail-log-list">' + list.map(function (x) { return "<div>" + UI.esc(x) + "</div>"; }).join("") +
        (r.recipientCount > list.length ? '<div class="muted">+' + UI.esc(String(r.recipientCount - list.length)) + " more</div>" : "") +
        "</div></details>";
    }
    let result = '<span class="mail-result-ok">Sent ' + UI.esc(String(r.sentCount || 0)) + "</span>";
    if (r.queuedCount) result += '<span class="cell-sub">' + UI.esc(String(r.queuedCount)) + " queued</span>";
    if (r.failedCount) result += '<span class="cell-sub mail-result-fail">' + UI.esc(String(r.failedCount)) + " failed</span>";
    if (r.skippedCount) result += '<span class="cell-sub">' + UI.esc(String(r.skippedCount)) + " skipped</span>";
    return "<tr>" +
      "<td>" + UI.esc(A.fmtDateTime(r.createdAt)) + "</td>" +
      "<td>" + who + "</td>" +
      '<td class="wrap"><span class="cell-main">' + UI.esc(r.subject || "—") + "</span>" + tpl + "</td>" +
      '<td class="wrap">' + listHtml + "</td>" +
      '<td class="wrap">' + modeBits + "</td>" +
      '<td class="wrap">' + result + "</td>" +
      '<td class="wrap mail-log-stats-cell"><div class="mail-log-stats">' + eventSummary(r.stats) + '</div><button type="button" class="btn btn--sm" data-log-detail="' + UI.esc(r.id) + '">Details</button></td>' +
    "</tr>";
  }

  function renderLog() {
    const host = root.querySelector("#mail-log-list");
    const countEl = root.querySelector("#mail-log-count");
    if (!host) return;
    if (countEl) countEl.textContent = state.log.length + (state.log.length === 1 ? " send" : " sends");
    if (!state.log.length) {
      host.innerHTML = '<div class="empty"><div class="eyebrow">No sends yet</div><h3>The log is empty.</h3><p>Every custom email, template send, sequence step and alert appears here, newest first.</p></div>';
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table admin-table mail-log-table">' +
      "<thead><tr><th>Time</th><th>By</th><th>Subject</th><th>Recipients</th><th>Mode</th><th>Result</th><th>Delivery</th></tr></thead><tbody>" +
      state.log.map(logRowHtml).join("") +
      "</tbody></table></div>";
  }

  function refreshAll() {
    renderStatus();
    renderPlanOptions();
    renderAccountOptions();
    renderEmailList();
    renderTemplates();
    renderSchedules();
    renderAlerts();
    renderLog();
    updateComposeButtons();
  }

  async function reloadData() {
    const res = await SB.api("GET", "admin/email");
    if (!res.ok) return;
    state.status = res.status || null;
    state.plans = Array.isArray(res.plans) ? res.plans : [];
    state.accounts = Array.isArray(res.accounts) ? res.accounts : [];
    state.templates = Array.isArray(res.templates) ? res.templates : [];
    state.log = Array.isArray(res.log) ? res.log : [];
    state.schedules = Array.isArray(res.schedules) ? res.schedules : [];
    state.alerts = res.alerts || null;
    state.tokens = Array.isArray(res.tokens) ? res.tokens : [];
    state.suppressedSet = {};
    (Array.isArray(res.suppressed) ? res.suppressed : []).forEach(function (e) { state.suppressedSet[String(e || "").toLowerCase()] = true; });
    refreshAll();
  }

  /* ---------------------------- preview requests --------------------------- */

  function schedulePreview() {
    if (state.previewTimer) clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(runPreview, 260);
  }
  async function runPreview() {
    const seq = ++state.previewSeq;
    const res = await SB.api("POST", "admin/email/preview", composePayload());
    if (seq !== state.previewSeq) return;
    if (!res.ok) {
      const needsInput = !state.subject.trim() || !state.body.trim();
      state.preview = {
        subject: "", text: "", html: "", format: "html",
        error: needsInput ? "Start typing a subject and message to see the preview." : (res.error || "Could not render the preview."),
        neutral: needsInput
      };
      renderComposePreview();
      return;
    }
    const p = res.preview || {};
    state.preview = { subject: p.subject || "", text: p.text || "", html: p.html || "", format: p.format || "html", error: "", neutral: false };
    renderComposePreview();
  }

  /* ------------------------------- sending --------------------------------- */

  function notifySendResult(res, kind) {
    const label = kind === "Test" ? "Test" : "Email";
    if (res.failed > 0) {
      const extra = res.sent > 0 ? "Sent " + res.sent + " of " + res.recipientCount + ". " : label + " not sent. ";
      UI.toast(extra + res.failed + " failed.", "error");
      return;
    }
    if (res.queued > 0) {
      const sentPart = res.sent > 0 ? "Sent " + res.sent + " now. " : "";
      UI.toast(sentPart + res.queued + " queued in small batches.");
      return;
    }
    if (res.sent === 0 && res.skipped > 0) {
      UI.toast(res.suppressedCount ? "All recipients are on the do-not-mail list. Nothing was sent." : "Mail is not configured. The " + (kind === "Test" ? "test was" : "send was") + " skipped and logged.");
      return;
    }
    if (res.sent > 0) {
      if (kind === "Test") UI.toast("Test email sent to " + res.to + ".");
      else UI.toast("Email sent to " + res.sent + (res.sent === 1 ? " recipient." : " recipients.") + (res.skipped ? " " + res.skipped + " skipped." : ""));
      return;
    }
    UI.toast("Nothing was sent.", "error");
  }

  async function sendComposeTest() {
    if (state.sending) return;
    readCompose();
    const err = validateCompose();
    if (err) { showComposeError(err); return; }
    showComposeError("");
    state.sending = true;
    updateComposeButtons();
    const res = await SB.api("POST", "admin/email/test", composePayload());
    state.sending = false;
    updateComposeButtons();
    if (!res.ok) { showComposeError(res.error || "Could not send the test."); return; }
    notifySendResult(res, "Test");
    await reloadData();
  }

  function targetTextFor(count) {
    if (state.recipientMode === "one") {
      const acc = accountById(state.accountId);
      return acc ? (acc.name || acc.email) + " <" + acc.email + ">" : "";
    }
    if (state.recipientMode === "all") return "all " + count + " account" + (count === 1 ? "" : "s");
    if (state.recipientMode === "emails") return parseEmailList(state.emailsText).valid.join(", ");
    return count + " account" + (count === 1 ? "" : "s") + " on the " + planName(state.plan) + " plan";
  }

  async function sendCompose() {
    if (state.sending) return;
    readCompose();
    const err = validateCompose();
    if (err) { showComposeError(err); return; }
    const count = recipientCount();
    if (!count) {
      showComposeError(state.recipientMode === "one" ? "Choose an account." : (state.recipientMode === "emails" ? "Enter at least one valid email address." : "No accounts match this choice."));
      return;
    }
    showComposeError("");
    const skip = suppressedCount();
    const ok = await UI.confirm({
      kicker: "Send email",
      title: "Send this email to " + count + " recipient" + (count === 1 ? "" : "s") + "?",
      body: "Subject: \"" + state.subject.trim() + "\". Recipients: " + targetTextFor(count) + "." + (skip ? " " + skip + " suppressed address" + (skip === 1 ? "" : "es") + " will be skipped." : "") + " This cannot be undone.",
      confirmText: "Send to " + count + " recipient" + (count === 1 ? "" : "s"),
      danger: true
    });
    if (!ok) return;
    state.sending = true;
    updateComposeButtons();
    const res = await SB.api("POST", "admin/email/send", Object.assign(composePayload(), recipientPayload()));
    state.sending = false;
    updateComposeButtons();
    if (!res.ok) { showComposeError(res.error || "Could not send the email."); return; }
    notifySendResult(res, "Email");
    await reloadData();
  }

  async function saveDraftOrSchedule(asSchedule) {
    if (state.sending) return;
    readCompose();
    const err = validateCompose();
    if (err) { showComposeError(err); return; }
    if (!recipientCount()) {
      showComposeError(state.recipientMode === "emails" ? "Enter at least one valid email address." : "Choose recipients first.");
      return;
    }
    let scheduledAt = "";
    if (asSchedule) {
      const input = root.querySelector("#mail-schedule-at");
      scheduledAt = localInputToIso(input ? input.value : "");
      if (!scheduledAt) { showComposeError("Choose a date and time to schedule the email."); return; }
    }
    showComposeError("");
    state.sending = true;
    updateComposeButtons();
    const body = Object.assign(composePayload(), recipientPayload(), { action: asSchedule ? "schedule" : "draft" });
    if (state.editingScheduleId) body.id = state.editingScheduleId;
    if (asSchedule) body.scheduledAt = scheduledAt;
    const res = await SB.api("POST", "admin/email/schedules", body);
    state.sending = false;
    updateComposeButtons();
    if (!res.ok) { showComposeError(res.error || "Could not save the email."); return; }
    state.editingScheduleId = "";
    renderEditBanner();
    if (asSchedule) {
      const when = root.querySelector("#mail-schedule-at");
      if (when) when.value = "";
      UI.toast("Email scheduled for " + A.fmtDateTime(scheduledAt) + " (your local time).");
    } else {
      UI.toast("Draft saved.");
    }
    await reloadData();
    renderEditBanner();
  }

  function renderEditBanner() {
    const el = root.querySelector("#mail-edit-banner");
    if (!el) return;
    if (!state.editingScheduleId) { el.hidden = true; el.innerHTML = ""; return; }
    const s = state.schedules.find(function (x) { return x.id === state.editingScheduleId; });
    el.hidden = false;
    el.innerHTML = '<div class="mail-edit-banner-inner"><span><strong>Editing ' + (s && s.status === "scheduled" ? "scheduled email" : "draft") + ':</strong> ' + UI.esc((s && s.subject) || state.subject || "") + '. Save draft or Schedule updates this item.</span><button type="button" class="btn btn--sm" id="mail-edit-new">New email</button></div>';
    const btn = el.querySelector("#mail-edit-new");
    if (btn) btn.addEventListener("click", resetComposeForNew);
  }

  function resetComposeForNew() {
    state.editingScheduleId = "";
    state.subject = ""; state.preheader = ""; state.body = ""; state.buttonText = ""; state.buttonUrl = defaultLink;
    state.emailsText = ""; state.recipientMode = "one";
    state.replyTo = (state.status && state.status.replyTo) || state.replyTo;
    const set = function (sel, val) { const el = root.querySelector(sel); if (el) el.value = val; };
    set("#mail-subject", ""); set("#mail-preheader", ""); set("#mail-body", ""); set("#mail-button-text", "");
    set("#mail-button-url", defaultLink); set("#mail-emails", ""); set("#mail-reply-to", state.replyTo);
    const when = root.querySelector("#mail-schedule-at"); if (when) when.value = "";
    root.querySelectorAll('input[name="mail-recip-mode"]').forEach(function (radio) { radio.checked = radio.value === "one"; });
    root.querySelector("#mail-one-block").hidden = false;
    root.querySelector("#mail-plan-block").hidden = true;
    root.querySelector("#mail-emails-block").hidden = true;
    renderEditBanner();
    renderAccountOptions();
    renderEmailList();
    runPreview();
  }

  function loadScheduleForEdit(id) {
    const s = state.schedules.find(function (x) { return x.id === id; });
    if (!s) return;
    state.editingScheduleId = s.id;
    state.subject = s.subject || "";
    state.preheader = s.preheader || "";
    state.body = s.body || "";
    state.buttonText = s.buttonText || "";
    state.buttonUrl = s.buttonUrl || defaultLink;
    state.replyTo = s.replyTo || (state.status && state.status.replyTo) || "";
    const p = s.recipientPayload || {};
    state.recipientMode = p.recipientMode || s.recipientMode || "one";
    state.accountId = p.accountId || state.accountId;
    state.plan = p.plan || state.plan;
    state.emailsText = Array.isArray(p.emails) ? p.emails.join("\n") : "";
    const set = function (sel, val) { const el = root.querySelector(sel); if (el) el.value = val; };
    set("#mail-subject", state.subject); set("#mail-preheader", state.preheader); set("#mail-body", state.body);
    set("#mail-button-text", state.buttonText); set("#mail-button-url", state.buttonUrl);
    set("#mail-reply-to", state.replyTo); set("#mail-emails", state.emailsText);
    const when = root.querySelector("#mail-schedule-at");
    if (when) when.value = s.scheduledAt ? isoToLocalInput(s.scheduledAt) : "";
    root.querySelectorAll('input[name="mail-recip-mode"]').forEach(function (radio) { radio.checked = radio.value === state.recipientMode; });
    root.querySelector("#mail-one-block").hidden = state.recipientMode !== "one";
    root.querySelector("#mail-plan-block").hidden = state.recipientMode !== "plan";
    root.querySelector("#mail-emails-block").hidden = state.recipientMode !== "emails";
    renderAccountOptions();
    if (state.recipientMode === "plan") { const sel = root.querySelector("#mail-plan"); if (sel) sel.value = state.plan; }
    renderEmailList();
    renderEditBanner();
    runPreview();
    const panel = root.querySelector("#mail-compose-panel");
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function cancelSchedule(id) {
    const s = state.schedules.find(function (x) { return x.id === id; });
    const ok = await UI.confirm({ kicker: "Cancel email", title: "Cancel this " + (s && s.status === "scheduled" ? "scheduled email" : "draft") + "?", body: "Subject: \"" + ((s && s.subject) || "") + "\". It will not be sent.", confirmText: "Cancel email", cancelText: "Keep it", danger: true });
    if (!ok) return;
    const res = await SB.api("POST", "admin/email/schedules/" + encodeURIComponent(id) + "/cancel");
    if (!res.ok) { UI.toast(res.error || "Could not cancel the email.", "error"); return; }
    if (state.editingScheduleId === id) { resetComposeForNew(); }
    UI.toast("Email canceled.");
    await reloadData();
  }

  async function sendScheduleNow(id) {
    const s = state.schedules.find(function (x) { return x.id === id; });
    const ok = await UI.confirm({ kicker: "Send now", title: "Send this email now?", body: "Subject: \"" + ((s && s.subject) || "") + "\". Suppressed addresses are skipped. This cannot be undone.", confirmText: "Send now", danger: true });
    if (!ok) return;
    const res = await SB.api("POST", "admin/email/schedules/" + encodeURIComponent(id) + "/send");
    if (!res.ok) { UI.toast(res.error || "Could not send the email.", "error"); await reloadData(); return; }
    notifySendResult(res, "Email");
    if (state.editingScheduleId === id) resetComposeForNew();
    await reloadData();
  }

  async function sendTemplateTest(key, rowBtn, modalBtn) {
    if (state.sending) return;
    state.sending = true;
    if (rowBtn) rowBtn.disabled = true;
    if (modalBtn) { modalBtn.disabled = true; modalBtn.textContent = "Sending…"; }
    const res = await SB.api("POST", "admin/email/test", { mode: "template", template: key });
    state.sending = false;
    if (rowBtn) rowBtn.disabled = false;
    if (modalBtn) { modalBtn.disabled = false; modalBtn.textContent = "Send test to me"; }
    if (!res.ok) {
      const modalErr = document.getElementById("mail-template-modal-error");
      const modalEl = document.getElementById("mail-template-modal");
      if (modalBtn && modalErr && modalEl && !modalEl.hidden) modalErr.textContent = res.error || "Could not send the test.";
      else UI.toast(res.error || "Could not send the test.", "error");
      return;
    }
    notifySendResult(res, "Test");
    await reloadData();
  }

  /* ---------------------------- template modal ----------------------------- */

  function renderModalPreview() {
    const stage = document.getElementById("mail-template-modal-stage");
    if (!stage) return;
    stage.classList.toggle("is-phone", state.modalWidth === "phone");
    applyPreview(stage, state.modalPreview || {});
    stage.closest(".mail-modal").querySelectorAll("[data-modal-width]").forEach(function (btn) {
      const on = btn.dataset.modalWidth === state.modalWidth;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function closeTemplateModal() {
    const modal = document.getElementById("mail-template-modal");
    if (modal) modal.hidden = true;
    state.modalTemplate = null;
    state.modalPreview = null;
  }
  async function openTemplatePreview(key) {
    const t = state.templates.find(function (x) { return x.key === key; });
    if (!t) return;
    const res = await SB.api("POST", "admin/email/preview", { mode: "template", template: key });
    if (!res.ok) { UI.toast(res.error || "Could not load the preview.", "error"); return; }
    state.modalTemplate = t;
    state.modalPreview = res.preview;
    state.modalWidth = "desktop";
    const modal = document.getElementById("mail-template-modal");
    document.getElementById("mail-template-modal-title").textContent = t.name;
    document.getElementById("mail-template-modal-trigger").textContent = t.trigger;
    document.getElementById("mail-template-modal-subject").textContent = "Subject: " + (res.preview.subject || "");
    document.getElementById("mail-template-modal-error").textContent = "";
    const testBtn = document.getElementById("mail-template-modal-test");
    testBtn.disabled = false;
    testBtn.textContent = "Send test to me";
    renderModalPreview();
    modal.hidden = false;
    document.getElementById("mail-template-modal-close").focus();
  }

  /* --------------------------- template editor ----------------------------- */

  function editorModal() { return document.getElementById("mail-editor-modal"); }
  function renderEditorPreview() {
    const e = state.editor;
    if (!e) return;
    const stage = document.getElementById("mail-editor-stage");
    if (stage) {
      stage.classList.toggle("is-phone", e.width === "phone");
      applyPreview(stage, e.preview || {});
    }
    const subj = document.getElementById("mail-editor-subject-line");
    if (subj) subj.textContent = e.preview && e.preview.subject ? "Subject: " + e.preview.subject : "Subject preview";
    const err = document.getElementById("mail-editor-error");
    if (err) err.textContent = e.error || "";
    const modal = editorModal();
    if (modal) modal.querySelectorAll("[data-editor-width]").forEach(function (btn) {
      const on = btn.dataset.editorWidth === e.width;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function editorFields() {
    const val = function (id) { const el = document.getElementById(id); return el ? el.value : ""; };
    return { subject: val("mail-editor-subject"), preheader: val("mail-editor-preheader"), body: val("mail-editor-body"), buttonText: val("mail-editor-button-text"), buttonLink: val("mail-editor-button-link") };
  }
  function scheduleEditorPreview() {
    if (state.editorTimer) clearTimeout(state.editorTimer);
    state.editorTimer = setTimeout(runEditorPreview, 240);
  }
  async function runEditorPreview() {
    const e = state.editor;
    if (!e) return;
    const seq = ++state.editorSeq;
    const fields = editorFields();
    const res = await SB.api("POST", "admin/email/template/preview", { key: e.key, fields: fields });
    if (!state.editor || seq !== state.editorSeq) return;
    if (!res.ok) { state.editor.error = res.error || "Could not render the preview."; renderEditorPreview(); return; }
    state.editor.error = "";
    state.editor.preview = res.preview || {};
    renderEditorPreview();
  }
  async function openEditor(key) {
    const res = await SB.api("POST", "admin/email/template/get", { key: key });
    if (!res.ok) { UI.toast(res.error || "Could not load the template.", "error"); return; }
    const t = res;
    const cur = t.custom || {};
    const d = t.defaultFields || {};
    const fields = {
      subject: cur.subject || d.subject || "",
      preheader: cur.preheader || d.preheader || "",
      body: cur.body || d.body || "",
      buttonText: cur.buttonText || d.buttonText || "",
      buttonLink: cur.buttonLink || d.buttonLink || ""
    };
    state.editor = { key: t.key, name: t.name, trigger: t.trigger, marketing: !!t.marketing, customized: !!t.custom, fields: fields, preview: t.preview || {}, width: "desktop", error: "", busy: false };
    const modal = editorModal();
    document.getElementById("mail-editor-title").textContent = "Edit template: " + t.name;
    document.getElementById("mail-editor-trigger").textContent = t.trigger + (t.marketing ? " Includes an unsubscribe link." : "");
    document.getElementById("mail-editor-subject").value = fields.subject;
    document.getElementById("mail-editor-preheader").value = fields.preheader;
    document.getElementById("mail-editor-body").value = fields.body;
    document.getElementById("mail-editor-button-text").value = fields.buttonText;
    document.getElementById("mail-editor-button-link").value = fields.buttonLink;
    document.getElementById("mail-editor-error").textContent = "";
    document.getElementById("mail-editor-reset").hidden = !t.custom;
    modal.hidden = false;
    renderEditorPreview();
    document.getElementById("mail-editor-subject").focus();
  }
  function closeEditor() {
    const modal = editorModal();
    if (modal) modal.hidden = true;
    state.editor = null;
  }
  async function saveEditor() {
    const e = state.editor;
    if (!e || e.busy) return;
    e.busy = true;
    const fields = editorFields();
    const res = await SB.api("POST", "admin/email/template/save", Object.assign({ key: e.key }, fields));
    e.busy = false;
    if (!res.ok) { document.getElementById("mail-editor-error").textContent = res.error || "Could not save the template."; return; }
    UI.toast("Template saved.");
    closeEditor();
    await reloadData();
  }
  async function resetEditor() {
    const e = state.editor;
    if (!e || e.busy) return;
    e.busy = true;
    const res = await SB.api("POST", "admin/email/template/reset", { key: e.key });
    e.busy = false;
    if (!res.ok) { document.getElementById("mail-editor-error").textContent = res.error || "Could not reset the template."; return; }
    UI.toast("Template reset to the built-in default.");
    closeEditor();
    await reloadData();
  }

  /* ------------------------------ log detail ------------------------------- */

  function openLogDetail(id) {
    const r = state.log.find(function (x) { return x.id === id; });
    if (!r) return;
    const modal = document.getElementById("mail-detail-modal");
    document.getElementById("mail-detail-title").textContent = "Send details";
    document.getElementById("mail-detail-sub").textContent = (r.subject || "") + " · " + A.fmtDateTime(r.createdAt) + " · " + (MODE_LABELS[r.mode] || r.mode);
    document.getElementById("mail-detail-stats").innerHTML = eventSummary(r.stats);
    document.getElementById("mail-detail-body").innerHTML = '<p class="hint">Loading…</p>';
    document.getElementById("mail-detail-error").textContent = "";
    modal.hidden = false;
    document.getElementById("mail-detail-close").focus();
    SB.api("GET", "admin/email/log/" + encodeURIComponent(id)).then(function (res) {
      if (!res.ok) { document.getElementById("mail-detail-body").innerHTML = '<p class="error">' + UI.esc(res.error || "Could not load the details.") + "</p>"; return; }
      const list = Array.isArray(res.recipients) ? res.recipients : [];
      if (!list.length) { document.getElementById("mail-detail-body").innerHTML = '<p class="hint">No recipient details for this send.</p>'; return; }
      document.getElementById("mail-detail-body").innerHTML = '<div class="table-wrap"><table class="table admin-table mail-detail-table"><thead><tr><th>Address</th><th>Events</th></tr></thead><tbody>' +
        list.map(function (x) {
          const evs = (x.events || []).length
            ? x.events.map(function (ev) { return '<span class="pill mail-event-pill">' + UI.esc(ev.event) + "</span>"; }).join(" ")
            : '<span class="muted">No events yet</span>';
          return "<tr><td class=\"wrap\">" + UI.esc(x.email || "—") + "</td><td class=\"wrap\">" + evs + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    });
  }
  function closeLogDetail() {
    const modal = document.getElementById("mail-detail-modal");
    if (modal) modal.hidden = true;
  }

  /* --------------------------------- shell --------------------------------- */

  function seg(value, label) {
    return '<label class="mail-segment"><input type="radio" name="mail-recip-mode" value="' + value + '"' + (state.recipientMode === value ? " checked" : "") + "><span>" + label + "</span></label>";
  }

  function buildShell() {
    root.innerHTML =
      '<div class="page-head">' +
        "<div><div class=\"eyebrow\">Admin</div><h1>Email</h1>" +
        '<p class="page-sub">Compose a custom email to accounts or to any email address, even one with no Sailboat account. Save drafts and schedule sends in your local time. Edit built-in automatic templates, manage staff alerts, and see every send with delivery stats in one log.</p></div>' +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/accounts/") + '">Accounts</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      '<div id="mail-status"></div>' +
      '<div id="mail-replies-note" style="margin-top:20px"></div>' +
      '<section class="panel" id="mail-compose-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Compose a custom email</h2><span class="mono-label">Plain text · no HTML</span></div>' +
        '<div class="mail-edit-banner" id="mail-edit-banner" hidden></div>' +
        '<div class="mail-compose-grid">' +
          '<form id="mail-compose-form" novalidate>' +
            '<div class="field"><span class="label">Recipients</span>' +
              '<div class="mail-segments" role="radiogroup" aria-label="Recipients">' + seg("one", "One account") + seg("all", "All accounts") + seg("plan", "A plan") + seg("emails", "Email addresses") + "</div>" +
            "</div>" +
            '<div class="mail-recip-block" id="mail-one-block">' +
              '<div class="field"><label class="label" for="mail-account-search">Search an account</label><input class="input" id="mail-account-search" type="search" placeholder="Name or email" autocomplete="off"></div>' +
              '<div class="field"><label class="label" for="mail-account">Account</label><select class="select" id="mail-account"></select></div>' +
            "</div>" +
            '<div class="mail-recip-block" id="mail-plan-block" hidden>' +
              '<div class="field"><label class="label" for="mail-plan">Plan</label><select class="select" id="mail-plan"></select></div>' +
            "</div>" +
            '<div class="mail-recip-block" id="mail-emails-block" hidden>' +
              '<div class="field"><label class="label" for="mail-emails">Email addresses <span class="opt">Any address · no account needed</span></label>' +
                '<textarea class="textarea mail-emails-input" id="mail-emails" rows="4" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="name@example.com, studio@example.com"></textarea>' +
                '<p class="hint">Separate addresses with commas, spaces or new lines. Empty entries and duplicates are dropped. Bad entries stay listed so you can fix them.</p></div>' +
              '<div class="mail-email-feedback" id="mail-email-feedback" aria-live="polite"></div>' +
            "</div>" +
            '<p class="hint mail-recip-summary" id="mail-recip-summary"></p>' +
            '<div class="field"><label class="label" for="mail-subject">Subject</label><input class="input" id="mail-subject" maxlength="200" autocomplete="off" placeholder="What is this email about?"></div>' +
            '<div class="field"><label class="label" for="mail-preheader">Preheader <span class="opt">Optional · preview text in the inbox</span></label><input class="input" id="mail-preheader" maxlength="200" autocomplete="off"></div>' +
            '<div class="field"><label class="label" for="mail-body">Message <span class="opt">Plain text · line breaks are kept</span></label>' +
              '<textarea class="textarea textarea--tall" id="mail-body" maxlength="10000" placeholder="Write your message. Leave a blank line between paragraphs."></textarea>' +
              '<p class="hint">No HTML. Line breaks show as line breaks. A blank line starts a new paragraph.</p>' +
              '<p class="hint mail-token-help">Tokens: ' + (state.tokens.length ? state.tokens.map(function (t) { return "<code>{{" + UI.esc(t) + "}}</code>"; }).join(" ") : "<code>{{name}}</code> <code>{{first_name}}</code> <code>{{email}}</code> <code>{{label}}</code> <code>{{plan}}</code> <code>{{release_title}}</code> <code>{{dashboard_url}}</code>") +
                ". Each recipient gets their own values, escaped. Unknown tokens stay as typed; the preview shows sample values.</p></div>" +
            '<div class="mail-two">' +
              '<div class="field"><label class="label" for="mail-button-text">Button text <span class="opt">Optional</span></label><input class="input" id="mail-button-text" maxlength="80" autocomplete="off" placeholder="Open your dashboard"></div>' +
              '<div class="field"><label class="label" for="mail-button-url">Button link</label><input class="input" id="mail-button-url" type="url" maxlength="500" autocomplete="off"></div>' +
            "</div>" +
            '<div class="field"><label class="label" for="mail-reply-to">Reply-To <span class="opt">Optional · defaults to the server REPLY_TO</span></label><input class="input" id="mail-reply-to" type="email" maxlength="254" autocomplete="off" placeholder="hello@sailboat.us.ci"></div>' +
            '<p class="hint">The button link must start with https:// or http://. If you add button text and leave the link empty, it uses ' + UI.esc(defaultLink) + ". Custom mail carries an unsubscribe link in the footer.</p>" +
            '<p class="error" id="mail-compose-error" role="alert"></p>' +
            '<div class="form-actions mail-send-actions">' +
              '<button type="button" class="btn btn--red" id="mail-send-btn">Send</button>' +
              '<button type="button" class="btn" id="mail-draft-btn">Save draft</button>' +
              '<span class="mail-schedule-row"><input class="input mail-schedule-at" id="mail-schedule-at" type="datetime-local" aria-label="Schedule date and time (your local time)"><button type="button" class="btn btn--ink" id="mail-schedule-btn">Schedule</button></span>' +
              '<button type="button" class="btn" id="mail-test-btn">Send test to me</button>' +
              '<span class="hint" id="mail-send-hint"></span>' +
            "</div>" +
            '<p class="hint">The date and time picker uses your local time and is stored as UTC. Large sends go through a small-batch queue under the daily limit.</p>' +
          "</form>" +
          '<div class="mail-preview-panel">' +
            '<div class="panel-head"><h3 class="panel-title mail-preview-title">Live preview</h3>' +
              '<div class="mail-width-toggle" role="group" aria-label="Preview width">' +
                '<button type="button" class="btn btn--sm is-active" data-preview-width="desktop" aria-pressed="true">Desktop</button>' +
                '<button type="button" class="btn btn--sm" data-preview-width="phone" aria-pressed="false">Phone</button>' +
              "</div>" +
            "</div>" +
            '<div class="mail-preview-subject" id="mail-preview-subject"></div>' +
            '<div class="mail-preview-stage" id="mail-preview-stage">' +
              '<iframe class="mail-preview-frame" id="mail-preview-frame" sandbox="allow-same-origin" title="Email preview"></iframe>' +
              '<pre class="mail-preview-text" id="mail-preview-text" hidden></pre>' +
            "</div>" +
            '<p class="hint mail-preview-error" id="mail-preview-error" role="alert"></p>' +
          "</div>" +
        "</div>" +
      "</section>" +
      '<section class="panel" id="mail-schedules-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Scheduled and drafts</h2><span class="mono-label" id="mail-schedule-count"></span></div>' +
        '<p class="hint mail-section-hint">Saved drafts and scheduled sends. The server tick sends due rows once and writes a log row. Suppressed addresses are skipped at send time. Times show in your local time; the server stores UTC.</p>' +
        '<div id="mail-schedule-list"></div>' +
      "</section>" +
      '<section class="panel" id="mail-templates-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Built-in templates</h2><span class="mono-label" id="mail-template-count"></span></div>' +
        '<p class="hint mail-section-hint">Every automatic email in sailboat, with sample data. Preview switches between desktop and phone width. Edit changes subject, preheader, body, button text and button link; the automatic send uses your edit. Reset to default brings back the built-in text. Tokens like {{first_name}} fill in per recipient. Sequence, presale and win-back mail adds an unsubscribe link.</p>' +
        '<div id="mail-template-list"></div>' +
      "</section>" +
      '<section class="panel" id="mail-alerts-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Staff alerts</h2><span class="mono-label">Discord only</span></div>' +
        '<p class="hint mail-section-hint">One short Discord message for each event, grouped into one message when several arrive within 2 minutes. No alert email is sent.</p>' +
        '<div id="mail-alerts-panel-body"></div>' +
      "</section>" +
      '<section class="panel" id="mail-log-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Email log</h2><span class="mono-label" id="mail-log-count"></span></div>' +
        '<p class="hint mail-section-hint">One row per send, newest first. Open a recipient count for addresses, or Details for delivery events per address.</p>' +
        '<div id="mail-log-list"></div>' +
      "</section>" +
      '<div class="modal-backdrop" id="mail-template-modal" hidden>' +
        '<div class="modal mail-modal" role="dialog" aria-modal="true" aria-labelledby="mail-template-modal-title">' +
          '<div class="modal-kicker">Template preview</div>' +
          '<h2 id="mail-template-modal-title"></h2>' +
          '<p class="hint" id="mail-template-modal-trigger"></p>' +
          '<div class="mail-modal-bar">' +
            '<div class="mail-preview-subject" id="mail-template-modal-subject"></div>' +
            '<div class="mail-width-toggle" role="group" aria-label="Template preview width">' +
              '<button type="button" class="btn btn--sm is-active" data-modal-width="desktop" aria-pressed="true">Desktop</button>' +
              '<button type="button" class="btn btn--sm" data-modal-width="phone" aria-pressed="false">Phone</button>' +
            "</div>" +
          "</div>" +
          '<div class="mail-preview-stage" id="mail-template-modal-stage">' +
            '<iframe class="mail-preview-frame" id="mail-template-modal-frame" sandbox="allow-same-origin" title="Template preview"></iframe>' +
            '<pre class="mail-preview-text" id="mail-template-modal-text" hidden></pre>' +
          "</div>" +
          '<p class="error" id="mail-template-modal-error" role="alert"></p>' +
          '<div class="modal-actions"><button type="button" class="btn" id="mail-template-modal-close">Close</button><button type="button" class="btn btn--red" id="mail-template-modal-test">Send test to me</button></div>' +
        "</div>" +
      "</div>" +
      '<div class="modal-backdrop" id="mail-editor-modal" hidden>' +
        '<div class="modal mail-modal mail-editor-modal" role="dialog" aria-modal="true" aria-labelledby="mail-editor-title">' +
          '<div class="modal-kicker">Edit template</div>' +
          '<h2 id="mail-editor-title"></h2>' +
          '<p class="hint" id="mail-editor-trigger"></p>' +
          '<div class="mail-editor-grid">' +
            '<div class="mail-editor-fields">' +
              '<div class="field"><label class="label" for="mail-editor-subject">Subject</label><input class="input" id="mail-editor-subject" maxlength="200" autocomplete="off"></div>' +
              '<div class="field"><label class="label" for="mail-editor-preheader">Preheader <span class="opt">Optional</span></label><input class="input" id="mail-editor-preheader" maxlength="200" autocomplete="off"></div>' +
              '<div class="field"><label class="label" for="mail-editor-body">Body <span class="opt">Plain text · blank line starts a paragraph</span></label><textarea class="textarea textarea--tall" id="mail-editor-body" maxlength="10000"></textarea>' +
                '<p class="hint">Tokens: <code>{{name}}</code> <code>{{first_name}}</code> <code>{{email}}</code> <code>{{label}}</code> <code>{{plan}}</code> <code>{{release_title}}</code> <code>{{dashboard_url}}</code>. Values are escaped. Unknown tokens stay as typed.</p></div>' +
              '<div class="mail-two">' +
                '<div class="field"><label class="label" for="mail-editor-button-text">Button text</label><input class="input" id="mail-editor-button-text" maxlength="80" autocomplete="off"></div>' +
                '<div class="field"><label class="label" for="mail-editor-button-link">Button link</label><input class="input" id="mail-editor-button-link" type="url" maxlength="500" autocomplete="off"></div>' +
              "</div>" +
              '<p class="error" id="mail-editor-error" role="alert"></p>' +
              '<div class="form-actions"><button type="button" class="btn btn--red" id="mail-editor-save">Save template</button><button type="button" class="btn" id="mail-editor-reset">Reset to default</button><button type="button" class="btn" id="mail-editor-close">Close</button></div>' +
            "</div>" +
            '<div class="mail-editor-preview">' +
              '<div class="mail-modal-bar">' +
                '<div class="mail-preview-subject" id="mail-editor-subject-line"></div>' +
                '<div class="mail-width-toggle" role="group" aria-label="Editor preview width">' +
                  '<button type="button" class="btn btn--sm is-active" data-editor-width="desktop" aria-pressed="true">Desktop</button>' +
                  '<button type="button" class="btn btn--sm" data-editor-width="phone" aria-pressed="false">Phone</button>' +
                "</div>" +
              "</div>" +
              '<div class="mail-preview-stage" id="mail-editor-stage">' +
                '<iframe class="mail-preview-frame" id="mail-editor-frame" sandbox="allow-same-origin" title="Template editor preview"></iframe>' +
              "</div>" +
              '<p class="hint">The preview shows sample values, for example {{first_name}} becomes "Maya".</p>' +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="modal-backdrop" id="mail-detail-modal" hidden>' +
        '<div class="modal mail-modal mail-detail-modal" role="dialog" aria-modal="true" aria-labelledby="mail-detail-title">' +
          '<div class="modal-kicker">Delivery details</div>' +
          '<h2 id="mail-detail-title">Send details</h2>' +
          '<p class="hint" id="mail-detail-sub"></p>' +
          '<div class="mail-detail-stats" id="mail-detail-stats"></div>' +
          '<div id="mail-detail-body"></div>' +
          '<p class="error" id="mail-detail-error" role="alert"></p>' +
          '<div class="modal-actions"><button type="button" class="btn" id="mail-detail-close">Close</button></div>' +
        "</div>" +
      "</div>";
    // Move modals to body so they sit above the sticky site header.
    ["#mail-template-modal", "#mail-editor-modal", "#mail-detail-modal"].forEach(function (sel) {
      const modal = root.querySelector(sel);
      if (modal) document.body.appendChild(modal);
    });
    const reply = root.querySelector("#mail-reply-to");
    if (reply) reply.value = state.replyTo || "";
  }

  function bindEvents() {
    const form = root.querySelector("#mail-compose-form");
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); });

    root.querySelectorAll('input[name="mail-recip-mode"]').forEach(function (radio) {
      radio.addEventListener("change", function () {
        state.recipientMode = radio.value;
        const oneBlock = root.querySelector("#mail-one-block");
        const planBlock = root.querySelector("#mail-plan-block");
        const emailsBlock = root.querySelector("#mail-emails-block");
        if (oneBlock) oneBlock.hidden = state.recipientMode !== "one";
        if (planBlock) planBlock.hidden = state.recipientMode !== "plan";
        if (emailsBlock) emailsBlock.hidden = state.recipientMode !== "emails";
        if (state.recipientMode === "emails") renderEmailList();
        const summary = root.querySelector("#mail-recip-summary");
        if (summary) summary.textContent = recipientSummaryText();
        updateComposeButtons();
      });
    });

    const search = root.querySelector("#mail-account-search");
    if (search) search.addEventListener("input", function () { state.accountQuery = search.value; renderAccountOptions(); });
    const accountSel = root.querySelector("#mail-account");
    if (accountSel) accountSel.addEventListener("change", function () {
      state.accountId = accountSel.value;
      const summary = root.querySelector("#mail-recip-summary");
      if (summary) summary.textContent = recipientSummaryText();
      updateComposeButtons();
    });
    const planSel = root.querySelector("#mail-plan");
    if (planSel) planSel.addEventListener("change", function () {
      state.plan = planSel.value;
      const summary = root.querySelector("#mail-recip-summary");
      if (summary) summary.textContent = recipientSummaryText();
      updateComposeButtons();
    });
    const emailsInput = root.querySelector("#mail-emails");
    if (emailsInput) emailsInput.addEventListener("input", function () { state.emailsText = emailsInput.value; renderEmailList(); });

    ["#mail-subject", "#mail-preheader", "#mail-body", "#mail-button-text", "#mail-button-url", "#mail-reply-to"].forEach(function (sel) {
      const el = root.querySelector(sel);
      if (el) el.addEventListener("input", function () { readCompose(); schedulePreview(); });
    });

    const sendBtn = root.querySelector("#mail-send-btn");
    if (sendBtn) sendBtn.addEventListener("click", sendCompose);
    const testBtn = root.querySelector("#mail-test-btn");
    if (testBtn) testBtn.addEventListener("click", sendComposeTest);
    const draftBtn = root.querySelector("#mail-draft-btn");
    if (draftBtn) draftBtn.addEventListener("click", function () { saveDraftOrSchedule(false); });
    const schedBtn = root.querySelector("#mail-schedule-btn");
    if (schedBtn) schedBtn.addEventListener("click", function () { saveDraftOrSchedule(true); });

    root.querySelectorAll("[data-preview-width]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.previewWidth = btn.dataset.previewWidth;
        renderComposePreview();
        setTimeout(function () { fitFrame(root.querySelector("#mail-preview-frame")); }, 340);
      });
    });
    const frame = root.querySelector("#mail-preview-frame");
    if (frame) frame.addEventListener("load", function () { fitFrame(frame); });
    const modalFrame = document.getElementById("mail-template-modal-frame");
    if (modalFrame) modalFrame.addEventListener("load", function () { fitFrame(modalFrame); });

    const templateHost = root.querySelector("#mail-template-list");
    if (templateHost) templateHost.addEventListener("click", function (e) {
      const previewBtn = e.target.closest("[data-template-preview]");
      if (previewBtn) { openTemplatePreview(previewBtn.dataset.templatePreview); return; }
      const editBtn = e.target.closest("[data-template-edit]");
      if (editBtn) { openEditor(editBtn.dataset.templateEdit); return; }
      const testButton = e.target.closest("[data-template-test]");
      if (testButton) sendTemplateTest(testButton.dataset.templateTest, testButton, null);
    });

    const schedHost = root.querySelector("#mail-schedule-list");
    if (schedHost) schedHost.addEventListener("click", function (e) {
      const edit = e.target.closest("[data-sched-edit]");
      if (edit) { loadScheduleForEdit(edit.dataset.schedEdit); return; }
      const cancel = e.target.closest("[data-sched-cancel]");
      if (cancel) { cancelSchedule(cancel.dataset.schedCancel); return; }
      const sendNow = e.target.closest("[data-sched-send]");
      if (sendNow) sendScheduleNow(sendNow.dataset.schedSend);
    });

    const alertsBody = root.querySelector("#mail-alerts-panel-body");
    if (alertsBody) alertsBody.addEventListener("click", async function (e) {
      if (e.target.closest("#mail-alerts-save")) {
        const alerts = {};
        alertsBody.querySelectorAll("[data-alert-key]").forEach(function (cb) { alerts[cb.dataset.alertKey] = !!cb.checked; });
        const res = await SB.api("POST", "admin/email/alerts/save", { alerts: alerts });
        if (!res.ok) { UI.toast(res.error || "Could not save the alert settings.", "error"); return; }
        state.alerts = res.settings || state.alerts;
        renderAlerts();
        const hint = root.querySelector("#mail-alerts-hint");
        if (hint) hint.textContent = "Saved.";
        UI.toast("Alert settings saved.");
        return;
      }
      if (e.target.closest("#mail-alerts-test")) {
        const btn = e.target.closest("#mail-alerts-test");
        btn.disabled = true;
        const res = await SB.api("POST", "admin/email/alerts/test", {});
        btn.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not send the test alert.", "error"); return; }
        const hint = root.querySelector("#mail-alerts-hint");
        if (res.configured === false) {
          if (hint) hint.textContent = "No DISCORD_WEBHOOK_URL set on Render.";
          UI.toast("No DISCORD_WEBHOOK_URL set on Render. Staff alerts are off.");
        } else if (res.discord) {
          if (hint) hint.textContent = "Posted to Discord.";
          UI.toast("Test alert posted to Discord.");
        } else {
          if (hint) hint.textContent = res.error || "Discord post failed.";
          UI.toast("Could not post to Discord: " + (res.error || "unknown error"), "error");
        }
      }
    });

    const logHost = root.querySelector("#mail-log-list");
    if (logHost) logHost.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-log-detail]");
      if (btn) openLogDetail(btn.dataset.logDetail);
    });

    const modal = document.getElementById("mail-template-modal");
    const modalClose = document.getElementById("mail-template-modal-close");
    if (modalClose) modalClose.addEventListener("click", closeTemplateModal);
    if (modal) modal.addEventListener("click", function (e) { if (e.target === modal) closeTemplateModal(); });
    if (modal) modal.querySelectorAll("[data-modal-width]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.modalWidth = btn.dataset.modalWidth;
        renderModalPreview();
        setTimeout(function () { fitFrame(document.getElementById("mail-template-modal-frame")); }, 340);
      });
    });
    const modalTest = document.getElementById("mail-template-modal-test");
    if (modalTest) modalTest.addEventListener("click", function () {
      if (!state.modalTemplate) return;
      document.getElementById("mail-template-modal-error").textContent = "";
      sendTemplateTest(state.modalTemplate.key, null, modalTest);
    });

    const editModal = editorModal();
    if (editModal) {
      editModal.addEventListener("click", function (e) { if (e.target === editModal) closeEditor(); });
      // Delegated so the live preview works for every editor field.
      editModal.addEventListener("input", function (e) {
        const id = e.target && e.target.id ? e.target.id : "";
        if (["mail-editor-subject", "mail-editor-preheader", "mail-editor-body", "mail-editor-button-text", "mail-editor-button-link"].indexOf(id) !== -1) scheduleEditorPreview();
      });
      editModal.querySelectorAll("[data-editor-width]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!state.editor) return;
          state.editor.width = btn.dataset.editorWidth;
          renderEditorPreview();
          setTimeout(function () { fitFrame(document.getElementById("mail-editor-frame")); }, 340);
        });
      });
      const save = document.getElementById("mail-editor-save");
      if (save) save.addEventListener("click", saveEditor);
      const reset = document.getElementById("mail-editor-reset");
      if (reset) reset.addEventListener("click", resetEditor);
      const close = document.getElementById("mail-editor-close");
      if (close) close.addEventListener("click", closeEditor);
      const eFrame = document.getElementById("mail-editor-frame");
      if (eFrame) eFrame.addEventListener("load", function () { fitFrame(eFrame); });
    }

    const detailModal = document.getElementById("mail-detail-modal");
    if (detailModal) {
      detailModal.addEventListener("click", function (e) { if (e.target === detailModal) closeLogDetail(); });
      const close = document.getElementById("mail-detail-close");
      if (close) close.addEventListener("click", closeLogDetail);
    }

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      const m1 = document.getElementById("mail-template-modal");
      const m2 = document.getElementById("mail-editor-modal");
      const m3 = document.getElementById("mail-detail-modal");
      if (m1 && !m1.hidden) closeTemplateModal();
      if (m2 && !m2.hidden) closeEditor();
      if (m3 && !m3.hidden) closeLogDetail();
    });
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel">' + UI.skeleton(4) + "</div>";
  const probe = await SB.api("GET", "admin/email");
  if (!probe.ok) {
    if (probe.status === 403) { A.denied("admin-email-root"); return; }
    root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load email tools</div><h3>Something went wrong.</h3><p>' + UI.esc(probe.error || "Try again in a moment.") + "</p></div>";
    return;
  }
  state.status = probe.status || null;
  state.plans = Array.isArray(probe.plans) ? probe.plans : [];
  state.accounts = Array.isArray(probe.accounts) ? probe.accounts : [];
  state.templates = Array.isArray(probe.templates) ? probe.templates : [];
  state.log = Array.isArray(probe.log) ? probe.log : [];
  state.schedules = Array.isArray(probe.schedules) ? probe.schedules : [];
  state.alerts = probe.alerts || null;
  state.tokens = Array.isArray(probe.tokens) ? probe.tokens : [];
  state.replyTo = probe.replyTo || (state.status && state.status.replyTo) || "";
  (Array.isArray(probe.suppressed) ? probe.suppressed : []).forEach(function (e) { state.suppressedSet[String(e || "").toLowerCase()] = true; });
  if (probe.defaultButtonUrl) state.buttonUrl = probe.defaultButtonUrl;
  buildShell();
  bindEvents();
  const btnUrl = root.querySelector("#mail-button-url");
  if (btnUrl) btnUrl.value = state.buttonUrl;
  renderRepliesNote();
  refreshAll();
  renderComposePreview();
  runPreview();
  if (window.UI && UI.observeReveals) UI.observeReveals(root);
})();
