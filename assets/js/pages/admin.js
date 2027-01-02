/* Sailboat — admin: all releases */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const A = window.SBAdmin;
  const user = await A.start("releases", "admin-root");
  if (!user) return;

  const root = document.getElementById("admin-root");
  const main = document.getElementById("main");
  const state = { releases: [], q: "", status: "", plan: "", sort: "newest" };

  function countsByStatus() {
    const counts = {};
    A.STATUSES.forEach(function (s) { counts[s] = 0; });
    state.releases.forEach(function (r) { if (counts[r.status] != null) counts[r.status] += 1; });
    return counts;
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    const list = state.releases.filter(function (r) {
      if (state.status && r.status !== state.status) return false;
      if (state.plan && r.plan !== state.plan) return false;
      if (q) {
        const hay = [r.title, r.artist, r.accountName, r.accountEmail, r.distributor, r.externalId].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    return list.slice().sort(function (a, b) {
      const da = new Date(a.createdAt || 0).getTime();
      const db = new Date(b.createdAt || 0).getTime();
      return state.sort === "oldest" ? da - db : db - da;
    });
  }

  function countsHtml() {
    const counts = countsByStatus();
    return A.STATUSES.map(function (s) {
      const on = state.status === s;
      return '<button type="button" class="admin-count' + (on ? " is-active" : "") + '" data-count-status="' + s + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        '<span class="count-label">' + UI.esc(A.STATUS_LABELS[s]) + '</span><span class="count-value">' + counts[s] + "</span></button>";
    }).join("");
  }

  function tableHtml() {
    const list = filtered();
    if (!list.length) {
      return '<div class="empty"><div class="eyebrow">No matching releases</div><h3>Nothing to show.</h3><p>Change the search or the filters to see more releases.</p></div>';
    }
    return '<div class="table-wrap"><table class="table admin-table">' +
      "<thead><tr><th>Account</th><th>Artist</th><th>Release</th><th>Format</th><th>Tracks</th><th>Label</th><th>Release date</th><th>Plan</th><th>Status</th></tr></thead><tbody>" +
      list.map(function (r) {
        const href = UI.url("admin/release/") + "?id=" + encodeURIComponent(r.id);
        return '<tr data-href="' + UI.esc(href) + '">' +
          '<td><span class="cell-main">' + UI.esc(r.accountName || "—") + '</span><span class="cell-sub">' + UI.esc(r.accountEmail || "") + "</span></td>" +
          "<td>" + UI.esc(r.artist || "—") + "</td>" +
          '<td><a class="rel-link" href="' + UI.esc(href) + '">' + UI.esc(r.title || "Untitled") + "</a>" + (r.distributor ? '<span class="cell-sub">' + UI.esc(r.distributor) + (r.externalId ? " · " + UI.esc(r.externalId) : "") + "</span>" : "") + "</td>" +
          "<td>" + UI.esc(r.format || "—") + "</td>" +
          "<td>" + UI.esc(String(r.trackCount)) + "</td>" +
          '<td class="wrap">' + UI.esc(r.labelName || "—") + "</td>" +
          "<td>" + (r.releaseDate ? UI.fmtDate(r.releaseDate) : "—") + "</td>" +
          "<td>" + UI.esc(A.planName(r.plan)) + "</td>" +
          "<td>" + A.statusPill(r.status) + "</td>" +
        "</tr>";
      }).join("") +
      "</tbody></table></div>";
  }

  function buildShell() {
    const statusOpts = A.STATUSES.map(function (s) { return '<option value="' + s + '">' + UI.esc(A.STATUS_LABELS[s]) + "</option>"; }).join("");
    const planOpts = (CFG.plans || []).map(function (p) { return '<option value="' + UI.esc(p.id) + '">' + UI.esc(p.name) + "</option>"; }).join("");
    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Releases</h1>' +
        '<p class="page-sub">Every release from every account, newest first. Review decisions here set the artist\'s release status, send the email notice and post a Discord alert. Store delivery is done by hand in the store dashboard and marked on each release.</p></div>' +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/plans/") + '">Plan requests</a><a class="btn" href="' + UI.url("admin/accounts/") + '">View accounts</a></div>' +
      "</div>" +
      '<div class="panel" style="margin-bottom:20px" id="discord-panel">' +
        '<div class="panel-head"><h2 class="panel-title">Discord alerts</h2><span class="mono-label" id="discord-state">Loading…</span></div>' +
        '<p class="subtle" style="margin-bottom:14px">Post short alerts to a Discord channel when a release is submitted, approved, live or rejected, a payout is requested, a new account signs up, or a promo request arrives. Leave empty to turn alerts off.</p>' +
        '<div class="field"><label class="label" for="discord-webhook">Discord webhook URL</label><input class="input" id="discord-webhook" type="url" maxlength="500" placeholder="https://discord.com/api/webhooks/…" autocomplete="off"></div>' +
        '<div class="field"><label class="label" for="discord-mode">Alert message</label><select class="select" id="discord-mode"><option value="default">Default message (built-in alerts)</option><option value="custom">Custom message</option></select></div>' +
        '<div class="field" id="discord-custom-field" hidden><label class="label" for="discord-custom">Custom message</label><textarea class="textarea" id="discord-custom" maxlength="1000" placeholder="Write the message that posts to Discord for each alert."></textarea><p class="hint">Each alert posts this text instead of the default message. The alert details and links are not added.</p></div>' +
        '<p class="error" id="discord-error" role="alert"></p>' +
        '<div class="form-actions"><button type="button" class="btn btn--red" id="discord-save">Save webhook</button><button type="button" class="btn" id="discord-test">Send test message</button><span class="hint" id="discord-hint"></span></div>' +
      "</div>" +
      '<div class="admin-counts" id="admin-counts" role="group" aria-label="Releases by status"></div>' +
      '<div class="panel" style="margin-bottom:20px">' +
        '<div class="admin-filters">' +
          '<label class="field"><span>Search account, title or artist</span><input class="input" id="admin-q" type="search" placeholder="Search by name, title or email" autocomplete="off"></label>' +
          '<label class="field"><span>Status</span><select class="select" id="admin-status"><option value="">All statuses</option>' + statusOpts + "</select></label>" +
          '<label class="field"><span>Plan</span><select class="select" id="admin-plan"><option value="">All plans</option>' + planOpts + "</select></label>" +
          '<label class="field"><span>Sort by date</span><select class="select" id="admin-sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>' +
        "</div>" +
      "</div>" +
      '<div id="admin-list"></div>';

    root.querySelector("#admin-q").addEventListener("input", function (e) { state.q = e.target.value; renderList(); });
    root.querySelector("#admin-status").addEventListener("change", function (e) { state.status = e.target.value; renderList(); });
    root.querySelector("#admin-plan").addEventListener("change", function (e) { state.plan = e.target.value; renderList(); });
    root.querySelector("#admin-sort").addEventListener("change", function (e) { state.sort = e.target.value; renderList(); });
    loadDiscordSettings();
  }

  function syncDiscordMode() {
    const modeEl = root.querySelector("#discord-mode");
    const fieldEl = root.querySelector("#discord-custom-field");
    if (modeEl && fieldEl) fieldEl.hidden = modeEl.value !== "custom";
  }

  async function loadDiscordSettings() {
    const input = root.querySelector("#discord-webhook");
    const modeEl = root.querySelector("#discord-mode");
    const customEl = root.querySelector("#discord-custom");
    const stateEl = root.querySelector("#discord-state");
    if (!input) return;
    const res = await SB.api("GET", "admin/settings");
    if (!res.ok) {
      if (res.status === 403) { A.denied("admin-root"); return; }
      if (stateEl) stateEl.textContent = "Could not load";
      return;
    }
    input.value = res.discordWebhook || "";
    if (modeEl) modeEl.value = res.messageMode === "custom" ? "custom" : "default";
    if (customEl) customEl.value = res.customMessage || "";
    syncDiscordMode();
    if (stateEl) stateEl.textContent = res.discordWebhook ? "Connected" : "Not set";
  }

  function bindDiscordSettings() {
    const input = root.querySelector("#discord-webhook");
    const modeEl = root.querySelector("#discord-mode");
    const customEl = root.querySelector("#discord-custom");
    const err = root.querySelector("#discord-error");
    const stateEl = root.querySelector("#discord-state");
    const saveBtn = root.querySelector("#discord-save");
    const testBtn = root.querySelector("#discord-test");
    if (!input || !saveBtn || !testBtn) return;
    if (modeEl) modeEl.addEventListener("change", syncDiscordMode);
    function discordPayload() {
      const mode = modeEl ? modeEl.value : "default";
      const customMessage = customEl ? customEl.value.trim() : "";
      if (mode === "custom" && !customMessage) {
        err.textContent = "Write a custom message or choose the default message.";
        if (customEl) customEl.focus();
        return null;
      }
      return { messageMode: mode, customMessage: customMessage };
    }
    saveBtn.addEventListener("click", async function () {
      err.textContent = "";
      const msg = discordPayload();
      if (!msg) return;
      saveBtn.disabled = true;
      const res = await SB.api("POST", "admin/settings", { discordWebhook: input.value.trim(), messageMode: msg.messageMode, customMessage: msg.customMessage });
      saveBtn.disabled = false;
      if (!res.ok) { err.textContent = res.error || "Could not save the webhook."; return; }
      input.value = res.discordWebhook || "";
      if (modeEl) modeEl.value = res.messageMode === "custom" ? "custom" : "default";
      if (customEl) customEl.value = res.customMessage || "";
      syncDiscordMode();
      stateEl.textContent = res.discordWebhook ? "Connected" : "Not set";
      UI.toast(res.discordWebhook ? "Discord webhook saved." : "Discord alerts turned off.");
    });
    testBtn.addEventListener("click", async function () {
      err.textContent = "";
      if (!input.value.trim()) { err.textContent = "Add and save a Discord webhook URL first."; input.focus(); return; }
      const msg = discordPayload();
      if (!msg) return;
      testBtn.disabled = true;
      const res = await SB.api("POST", "admin/discord/test", { webhook: input.value.trim(), messageMode: msg.messageMode, customMessage: msg.customMessage });
      testBtn.disabled = false;
      if (!res.ok) { err.textContent = res.error || "Discord did not accept the test message."; return; }
      UI.toast("Test message sent to Discord.");
    });
  }

  function renderList() {
    const countsHost = root.querySelector("#admin-counts");
    if (countsHost) {
      countsHost.innerHTML = countsHtml();
      countsHost.querySelectorAll("[data-count-status]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const s = btn.dataset.countStatus;
          state.status = state.status === s ? "" : s;
          renderList();
        });
      });
    }
    const listHost = root.querySelector("#admin-list");
    if (listHost) {
      listHost.innerHTML = tableHtml();
      listHost.querySelectorAll("tr[data-href]").forEach(function (tr) {
        tr.addEventListener("click", function (e) {
          if (e.target.closest("a")) return;
          location.href = tr.dataset.href;
        });
      });
    }
    const st = root.querySelector("#admin-status"); if (st) st.value = state.status;
    const pl = root.querySelector("#admin-plan"); if (pl) pl.value = state.plan;
    const so = root.querySelector("#admin-sort"); if (so) so.value = state.sort;
  }

  main.hidden = false;
  buildShell();
  bindDiscordSettings();
  const res = await SB.api("GET", "admin/releases");
  if (!res.ok) {
    if (res.status === 403) { A.denied("admin-root"); return; }
    root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load releases</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
    return;
  }
  state.releases = Array.isArray(res.releases) ? res.releases : [];
  renderList();
  if (window.UI && UI.observeReveals) UI.observeReveals(root);
})();
