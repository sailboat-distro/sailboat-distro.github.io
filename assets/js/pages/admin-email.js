/* Sailboat — admin: Email tab (compose, templates, test sends, log) */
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
    preview: { subject: "", text: "", html: "", format: "html", error: "" },
    previewWidth: "desktop",
    modalTemplate: null,
    modalPreview: null,
    modalWidth: "desktop",
    sending: false,
    previewSeq: 0,
    previewTimer: null
  };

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
  // Splits a plain address list typed or pasted by staff. Keeps valid addresses
  // only, drops empty entries and duplicates, and reports invalid entries.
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
  function recipientCount() {
    if (state.recipientMode === "one") return accountById(state.accountId) ? 1 : 0;
    if (state.recipientMode === "all") return state.accounts.length;
    if (state.recipientMode === "plan") return state.accounts.filter(function (a) { return a.plan === state.plan; }).length;
    if (state.recipientMode === "emails") return parseEmailList(state.emailsText).valid.length;
    return 0;
  }
  function composePayload() {
    return {
      mode: "custom",
      subject: state.subject,
      preheader: state.preheader,
      body: state.body,
      buttonText: state.buttonText,
      buttonUrl: state.buttonUrl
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
  }
  function validateCompose() {
    if (!state.subject.trim()) return "Enter a subject.";
    if (!state.body.trim()) return "Enter a message.";
    const url = state.buttonUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) return "The button link must start with https:// or http://.";
    return "";
  }
  function showComposeError(msg) {
    const el = root.querySelector("#mail-compose-error");
    if (el) el.textContent = msg || "";
  }
  function updateComposeButtons() {
    const sendBtn = root.querySelector("#mail-send-btn");
    const testBtn = root.querySelector("#mail-test-btn");
    const hint = root.querySelector("#mail-send-hint");
    if (sendBtn) sendBtn.disabled = state.sending || recipientCount() === 0;
    if (testBtn) testBtn.disabled = state.sending;
    if (hint) hint.textContent = state.sending ? "Sending…" : "";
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
        '<p class="hint mail-status-note">' + (st.configured
          ? "Read from the server environment. Key values are never shown."
          : "No mail sender is configured. Sends are skipped and logged. Set Brevo SMTP or Resend on the server.") + "</p>" +
      "</section>";
  }

  function renderAccountOptions() {
    const sel = root.querySelector("#mail-account");
    const summary = root.querySelector("#mail-recip-summary");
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
    if (state.recipientMode === "one") {
      const acc = accountById(state.accountId);
      return acc ? "1 recipient: " + (acc.name || acc.email) + " <" + acc.email + ">" : "Choose an account.";
    }
    if (state.recipientMode === "all") {
      const n = state.accounts.length;
      return n ? n + (n === 1 ? " recipient" : " recipients") + ": all accounts" : "No accounts yet.";
    }
    if (state.recipientMode === "emails") {
      const n = parseEmailList(state.emailsText).valid.length;
      return n ? n + (n === 1 ? " recipient" : " recipients") + ": typed email addresses" : "No valid email addresses yet.";
    }
    const n = state.accounts.filter(function (a) { return a.plan === state.plan; }).length;
    const name = state.plan ? planName(state.plan) : "";
    return n ? n + (n === 1 ? " recipient" : " recipients") + " on the " + name + " plan" : "No accounts on the " + (name || "chosen") + " plan.";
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
        '<div class="mail-email-chips">' + parsed.valid.map(function (a) { return '<span class="mail-email-chip">' + UI.esc(a) + "</span>"; }).join("") + "</div></div>";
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
    if (frame) {
      frame.hidden = false;
      frame.srcdoc = p.html || "";
    }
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
    if (!state.templates.length) {
      host.innerHTML = '<p class="hint">No templates found.</p>';
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table admin-table mail-template-table">' +
      "<thead><tr><th>Email</th><th>When it sends</th><th>Format</th><th>Actions</th></tr></thead><tbody>" +
      state.templates.map(function (t) {
        return '<tr data-template-row="' + UI.esc(t.key) + '">' +
          '<td><span class="cell-main">' + UI.esc(t.name) + '</span><span class="cell-sub">' + UI.esc(t.subject || "") + "</span></td>" +
          '<td class="wrap">' + UI.esc(t.trigger) + "</td>" +
          '<td><span class="pill mail-format-pill">' + (t.format === "text" ? "Plain text" : "Branded layout") + "</span></td>" +
          '<td class="wrap"><div class="payout-actions">' +
            '<button type="button" class="btn btn--sm" data-template-preview="' + UI.esc(t.key) + '">Preview</button>' +
            '<button type="button" class="btn btn--sm btn--ink" data-template-test="' + UI.esc(t.key) + '">Send test to me</button>' +
          "</div></td>" +
        "</tr>";
      }).join("") +
      "</tbody></table></div>";
  }

  function logRowHtml(r) {
    const who = UI.esc(r.staffName || "Staff") + (r.staffEmail ? '<span class="cell-sub">' + UI.esc(r.staffEmail) + "</span>" : "");
    const modeBits = (r.mode === "template"
      ? '<span class="pill mail-mode-pill mail-mode-pill--tpl">Template</span>'
      : '<span class="pill mail-mode-pill">Custom</span>') +
      (r.isTest ? ' <span class="pill mail-test-pill">Test</span>' : "");
    const tpl = r.mode === "template" ? '<span class="cell-sub">' + UI.esc(r.templateName || r.template || "") + "</span>" : "";
    const list = Array.isArray(r.recipients) ? r.recipients : [];
    let listHtml = '<span class="muted">0 recipients</span>';
    if (list.length) {
      listHtml = '<details class="mail-log-recip"><summary>' + UI.esc(String(r.recipientCount)) + (r.recipientCount === 1 ? " recipient" : " recipients") + "</summary>" +
        '<div class="mail-log-list">' + list.map(function (x) { return "<div>" + UI.esc(x) + "</div>"; }).join("") +
        (r.recipientCount > list.length ? '<div class="muted">+' + UI.esc(String(r.recipientCount - list.length)) + " more</div>" : "") +
        "</div></details>";
    }
    let result = '<span class="mail-result-ok">Sent ' + UI.esc(String(r.sentCount || 0)) + "</span>";
    if (r.failedCount) result += '<span class="cell-sub mail-result-fail">' + UI.esc(String(r.failedCount)) + " failed</span>";
    if (r.skippedCount) result += '<span class="cell-sub">' + UI.esc(String(r.skippedCount)) + " skipped</span>";
    return "<tr>" +
      "<td>" + UI.esc(A.fmtDateTime(r.createdAt)) + "</td>" +
      "<td>" + who + "</td>" +
      '<td class="wrap"><span class="cell-main">' + UI.esc(r.subject || "—") + "</span>" + tpl + "</td>" +
      '<td class="wrap">' + listHtml + "</td>" +
      '<td class="wrap">' + modeBits + "</td>" +
      '<td class="wrap">' + result + "</td>" +
    "</tr>";
  }

  function renderLog() {
    const host = root.querySelector("#mail-log-list");
    const countEl = root.querySelector("#mail-log-count");
    if (!host) return;
    if (countEl) countEl.textContent = state.log.length + (state.log.length === 1 ? " send" : " sends");
    if (!state.log.length) {
      host.innerHTML = '<div class="empty"><div class="eyebrow">No sends yet</div><h3>The log is empty.</h3><p>Every custom email and template test you send appears here, newest first.</p></div>';
      return;
    }
    host.innerHTML = '<div class="table-wrap"><table class="table admin-table mail-log-table">' +
      "<thead><tr><th>Time</th><th>Staff</th><th>Subject</th><th>Recipients</th><th>Mode</th><th>Result</th></tr></thead><tbody>" +
      state.log.map(logRowHtml).join("") +
      "</tbody></table></div>";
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
      const extra = res.sent > 0 ? "Sent " + res.sent + " of " + res.recipientCount + "." : label + " not sent.";
      UI.toast(extra + " " + res.failed + " failed.", "error");
      return;
    }
    if (res.sent === 0 && res.skipped > 0) {
      UI.toast("Mail is not configured. The " + (kind === "Test" ? "test was" : "send was") + " skipped and logged.");
      return;
    }
    if (res.sent > 0) {
      if (kind === "Test") UI.toast("Test email sent to " + res.to + ".");
      else UI.toast("Email sent to " + res.sent + (res.sent === 1 ? " recipient." : " recipients."));
      return;
    }
    UI.toast("Nothing was sent.", "error");
  }

  async function reloadLog() {
    const res = await SB.api("GET", "admin/email");
    if (!res.ok) return;
    state.log = Array.isArray(res.log) ? res.log : [];
    renderLog();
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
    await reloadLog();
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
    let targetText;
    if (state.recipientMode === "one") {
      const acc = accountById(state.accountId);
      targetText = (acc.name || acc.email) + " <" + acc.email + ">";
    } else if (state.recipientMode === "all") {
      targetText = "all " + count + " account" + (count === 1 ? "" : "s");
    } else if (state.recipientMode === "emails") {
      targetText = parseEmailList(state.emailsText).valid.join(", ");
    } else {
      targetText = count + " account" + (count === 1 ? "" : "s") + " on the " + planName(state.plan) + " plan";
    }
    const ok = await UI.confirm({
      kicker: "Send email",
      title: "Send this email to " + count + " recipient" + (count === 1 ? "" : "s") + "?",
      body: "Subject: \"" + state.subject.trim() + "\". Recipients: " + targetText + ". This cannot be undone.",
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
    await reloadLog();
  }

  async function sendTemplateTest(key, rowBtn, modalBtn) {
    if (state.sending) return;
    const t = state.templates.find(function (x) { return x.key === key; });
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
    if (t) notifySendResult(res, "Test");
    await reloadLog();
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

  /* --------------------------------- shell --------------------------------- */

  function seg(value, label) {
    return '<label class="mail-segment"><input type="radio" name="mail-recip-mode" value="' + value + '"' + (state.recipientMode === value ? " checked" : "") + "><span>" + label + "</span></label>";
  }

  function buildShell() {
    root.innerHTML =
      '<div class="page-head">' +
        "<div><div class=\"eyebrow\">Admin</div><h1>Email</h1>" +
        '<p class="page-sub">Compose a custom email to accounts or to any email address, even one with no Sailboat account. Preview and test every automatic email, and see every send in one log. Custom messages are plain text with line breaks, shown in the shared sailboat layout.</p></div>' +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/accounts/") + '">Accounts</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      '<div id="mail-status"></div>' +
      '<section class="panel" id="mail-compose-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Compose a custom email</h2><span class="mono-label">Plain text · no HTML</span></div>' +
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
              '<p class="hint">No HTML. Line breaks show as line breaks. A blank line starts a new paragraph.</p></div>' +
            '<div class="mail-two">' +
              '<div class="field"><label class="label" for="mail-button-text">Button text <span class="opt">Optional</span></label><input class="input" id="mail-button-text" maxlength="80" autocomplete="off" placeholder="Open your dashboard"></div>' +
              '<div class="field"><label class="label" for="mail-button-url">Button link</label><input class="input" id="mail-button-url" type="url" maxlength="500" autocomplete="off"></div>' +
            "</div>" +
            '<p class="hint">The button link must start with https:// or http://. If you add button text and leave the link empty, it uses ' + UI.esc(defaultLink) + ".</p>" +
            '<p class="error" id="mail-compose-error" role="alert"></p>' +
            '<div class="form-actions"><button type="button" class="btn btn--red" id="mail-send-btn">Send</button><button type="button" class="btn" id="mail-test-btn">Send test to me</button><span class="hint" id="mail-send-hint"></span></div>' +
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
      '<section class="panel" id="mail-templates-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Built-in templates</h2><span class="mono-label" id="mail-template-count"></span></div>' +
        '<p class="hint mail-section-hint">Every automatic email in sailboat, with sample data. Preview switches between desktop and phone width. Send test to me sends one real copy to your staff inbox. Automatic sends stay as they are now; Grant reward and Send upgrade offer stay on Accounts.</p>' +
        '<div id="mail-template-list"></div>' +
      "</section>" +
      '<section class="panel" id="mail-log-panel" style="margin-top:20px">' +
        '<div class="panel-head"><h2 class="panel-title">Email log</h2><span class="mono-label" id="mail-log-count"></span></div>' +
        '<p class="hint mail-section-hint">One row per send, newest first. Open a recipient count to see the full list of addresses.</p>' +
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
      "</div>";
    // Move the template modal to body so it sits above the sticky site header.
    const modal = root.querySelector("#mail-template-modal");
    if (modal) document.body.appendChild(modal);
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
    if (search) search.addEventListener("input", function () {
      state.accountQuery = search.value;
      renderAccountOptions();
    });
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
    if (emailsInput) emailsInput.addEventListener("input", function () {
      state.emailsText = emailsInput.value;
      renderEmailList();
    });

    ["#mail-subject", "#mail-preheader", "#mail-body", "#mail-button-text", "#mail-button-url"].forEach(function (sel) {
      const el = root.querySelector(sel);
      if (el) el.addEventListener("input", function () {
        readCompose();
        schedulePreview();
      });
    });

    const sendBtn = root.querySelector("#mail-send-btn");
    if (sendBtn) sendBtn.addEventListener("click", sendCompose);
    const testBtn = root.querySelector("#mail-test-btn");
    if (testBtn) testBtn.addEventListener("click", sendComposeTest);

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
      const testButton = e.target.closest("[data-template-test]");
      if (testButton) sendTemplateTest(testButton.dataset.templateTest, testButton, null);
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
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal && !modal.hidden) closeTemplateModal();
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
  if (probe.defaultButtonUrl) state.buttonUrl = probe.defaultButtonUrl;
  buildShell();
  bindEvents();
  const btnUrl = root.querySelector("#mail-button-url");
  if (btnUrl) btnUrl.value = state.buttonUrl;
  renderStatus();
  renderPlanOptions();
  renderAccountOptions();
  renderEmailList();
  renderComposePreview();
  renderTemplates();
  renderLog();
  updateComposeButtons();
  runPreview();
  if (window.UI && UI.observeReveals) UI.observeReveals(root);
})();
