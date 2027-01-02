/* Sailboat — admin: release detail */
(async function () {
  "use strict";
  const A = window.SBAdmin;
  const user = await A.start("releases", "admin-release-root");
  if (!user) return;

  const root = document.getElementById("admin-release-root");
  const main = document.getElementById("main");
  const id = new URLSearchParams(location.search).get("id") || "";
  let data = null;

  function cell(label, value, wide) {
    return '<div class="info-cell' + (wide ? " info-cell--wide" : "") + '"><div class="mono-label">' + label + '</div><div class="v">' + value + "</div></div>";
  }
  function notFound(msg) {
    return '<a class="back-link" href="' + UI.url("admin/") + '">← All releases</a>' +
      '<div class="empty" style="margin-top:20px"><div class="eyebrow">Release not found</div><h3>' + UI.esc(msg || "That release does not exist.") + "</h3><p>Go back to the releases list and try again.</p>" +
      '<a class="btn btn--ink" href="' + UI.url("admin/") + '">All releases</a></div>';
  }
  function statusOptions(current) {
    return A.STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === current ? " selected" : "") + ">" + UI.esc(A.STATUS_LABELS[s]) + "</option>";
    }).join("");
  }
  function storeOptions(current) {
    return A.STORE_STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === current ? " selected" : "") + ">" + UI.esc(A.STORE_LABELS[s]) + "</option>";
    }).join("");
  }

  function render() {
    const rel = data.release || {};
    const acc = data.account || {};
    const adm = data.admin || {};
    const tracks = (rel.tracks && rel.tracks.length) ? rel.tracks : (rel.title ? [rel.title] : []);
    const stores = adm.stores || [];
    const labelName = adm.labelName || "sailboat";

    const storeRows = stores.length
      ? '<div class="admin-store-list">' + stores.map(function (s) {
          const meta = [s.updatedBy, s.updatedAt ? A.fmtDateTime(s.updatedAt) : ""].filter(Boolean).join(" · ");
          return '<div class="admin-store-row">' +
            '<div><div class="admin-store-name">' + UI.esc(s.name) + "</div>" + (meta ? '<span class="cell-sub">' + UI.esc(meta) + "</span>" : "") + "</div>" +
            '<div class="admin-store-controls">' + A.storePill(s.status) +
              '<select class="select" data-store="' + UI.esc(s.name) + '" aria-label="Delivery status for ' + UI.esc(s.name) + '">' + storeOptions(s.status) + "</select>" +
            "</div>" +
          "</div>";
        }).join("") + "</div>"
      : '<p class="hint">No stores are selected on this release yet.</p>';

    const history = (adm.history && adm.history.length)
      ? '<ul class="admin-history">' + adm.history.map(function (h) {
          return "<li>" +
            '<div class="hist-top"><span class="hist-action">' + UI.esc(h.action) + '</span><span class="hist-time">' + A.fmtDateTime(h.createdAt) + "</span></div>" +
            (h.detail ? '<div class="hist-detail">' + UI.esc(h.detail) + "</div>" : "") +
            '<div class="hist-who">' + UI.esc(h.actorName || "Staff") + (h.actorEmail ? " · " + UI.esc(h.actorEmail) : "") + "</div>" +
          "</li>";
        }).join("") + "</ul>"
      : '<p class="hint">No admin changes yet. Status changes, store delivery updates and notes appear here.</p>';

    root.innerHTML =
      '<a class="back-link" href="' + UI.url("admin/") + '">← All releases</a>' +
      '<div class="detail-grid" style="margin-top:20px">' +
        '<aside class="detail-side">' +
          UI.cover(rel) +
          '<div class="side-block">' +
            '<div class="side-label">Account</div>' +
            '<div class="side-stat"><span>Name</span><strong>' + UI.esc(acc.name || "—") + "</strong></div>" +
            '<div class="side-stat"><span>Email</span><strong class="admin-break">' + UI.esc(acc.email || "—") + "</strong></div>" +
            '<div class="side-stat"><span>Plan</span><strong>' + UI.esc(A.planName(acc.plan)) + "</strong></div>" +
            '<div class="side-stat"><span>Format</span><strong>' + UI.esc(adm.format || "—") + "</strong></div>" +
            '<div class="side-stat"><span>Release date</span><strong>' + (rel.releaseDate ? UI.fmtDate(rel.releaseDate) : "—") + "</strong></div>" +
            '<div class="side-stat"><span>Created</span><strong>' + (rel.createdAt ? UI.fmtDate(rel.createdAt) : "—") + "</strong></div>" +
          "</div>" +
        "</aside>" +
        '<div class="detail-main">' +
          '<div class="detail-head">' +
            '<div class="eyebrow">Admin · Release</div>' +
            "<h1>" + UI.esc(rel.title || "Untitled") + "</h1>" +
            '<div class="detail-artist">' + UI.esc(rel.artist || "Unknown artist") + (rel.featuring ? " feat. " + UI.esc(rel.featuring) : "") + "</div>" +
            '<div class="detail-kicker">' + A.statusPill(adm.status) +
              '<span class="mono-label">Release ID ' + UI.esc(rel.id || id) + "</span>" +
            "</div>" +
          "</div>" +

          '<section class="detail-section"><h2>Review &amp; distribution status</h2>' +
            '<div class="admin-status-form">' +
              '<label class="field"><span>Status</span><select class="select" id="admin-status-select">' + statusOptions(adm.status) + "</select></label>" +
              '<button type="button" class="btn btn--ink" id="admin-status-save">Save status</button>' +
            "</div>" +
            '<div class="field" id="admin-review-note-field"' + (adm.status === "changes_requested" ? "" : " hidden") + '><label class="label" for="admin-review-note">Review note for the artist <span class="opt">Sent with “Changes requested”</span></label>' +
              '<textarea class="textarea" id="admin-review-note" maxlength="1000" placeholder="What should the artist change? This note is shown on the release page and sent by email.">' + UI.esc(rel.reviewNote || "") + "</textarea></div>" +
            '<p class="hint">Saving a status updates the release for the artist, sends an email notice and posts a Discord alert. Store delivery is done by hand in the store dashboard, then marked under Stores &amp; delivery.</p>' +
          "</section>" +

          '<section class="detail-section"><h2>Tracks (' + tracks.length + ")</h2>" +
            (tracks.length ? '<ol class="track-list">' + tracks.map(function (t) { return "<li>" + UI.esc(t) + "</li>"; }).join("") + "</ol>" : '<p class="hint">No tracks added.</p>') +
          "</section>" +

          '<section class="detail-section"><h2>Artwork &amp; credits</h2>' +
            '<div class="info-grid">' +
              cell("UPC", rel.upc ? '<span class="mono">' + UI.esc(rel.upc) + "</span>" : '<span class="muted">Not assigned</span>') +
              cell("ISRC", rel.isrc ? '<span class="mono">' + UI.esc(rel.isrc) + "</span>" : '<span class="muted">Not assigned</span>') +
              cell("Label name", UI.esc(labelName)) +
              cell("P-line · sound recording", UI.esc(rel.labelLine || "—"), true) +
              cell("C-line · composition", UI.esc(rel.copyrightLine || "—"), true) +
              cell("YouTube credit", '<code class="mono">' + UI.esc(adm.youtubeCredit || ("Provided to YouTube by " + labelName)) + "</code>", true) +
              cell("Artwork", (rel.coverKey || rel.coverDataUrl) ? "Uploaded cover art" : "Generated cover art") +
              cell("Audio file", rel.audioName ? UI.esc(rel.audioName) + (rel.audioSize ? ' <span class="muted">(' + UI.fileSize(rel.audioSize) + ")</span>" : "") : '<span class="muted">No file attached</span>') +
              cell("Pre-saves", UI.esc(String(Number(adm.presaveCount) || 0)) + " fan" + ((Number(adm.presaveCount) || 0) === 1 ? "" : "s")) +
            "</div>" +
          "</section>" +

          '<section class="detail-section"><h2>Stores &amp; delivery (' + stores.length + ")</h2>" + storeRows + "</section>" +

          ((rel.distributor || rel.externalId || rel.audioUrl || rel.notes) ? '<section class="detail-section"><h2>Source</h2><div class="info-grid">' +
            (rel.distributor ? cell("Distributor", UI.esc(rel.distributor)) : "") +
            (rel.externalId ? cell("External ID", '<span class="mono">' + UI.esc(rel.externalId) + "</span>") : "") +
            (rel.audioUrl ? cell("Source audio URL", /^https?:\/\//i.test(String(rel.audioUrl)) ? '<a href="' + UI.esc(rel.audioUrl) + '" target="_blank" rel="noopener">' + UI.esc(rel.audioUrl) + "</a>" : UI.esc(rel.audioUrl), true) : "") +
            (rel.notes ? cell("Ingest notes", UI.esc(rel.notes), true) : "") +
          "</div></section>" : "") +

          '<section class="detail-section"><h2>Internal notes</h2>' +
            '<label class="field"><span>Only staff can see these notes.</span>' +
              '<textarea class="textarea" id="admin-notes" maxlength="10000" placeholder="Notes for the team, e.g. catalog number, delivery issues, store replies.">' + UI.esc(adm.notes || "") + "</textarea>" +
            "</label>" +
            '<div class="side-actions"><button type="button" class="btn btn--ink" id="admin-notes-save">Save notes</button></div>' +
          "</section>" +

          '<section class="detail-section"><h2>History</h2>' + history + "</section>" +
        "</div>" +
      "</div>";

    bind(adm);
  }

  function bind(adm) {
    const statusSel = root.querySelector("#admin-status-select");
    const noteField = root.querySelector("#admin-review-note-field");
    if (statusSel && noteField) {
      statusSel.addEventListener("change", function () {
        noteField.hidden = statusSel.value !== "changes_requested";
      });
    }
    const statusBtn = root.querySelector("#admin-status-save");
    if (statusBtn) {
      statusBtn.addEventListener("click", async function () {
        const sel = root.querySelector("#admin-status-select");
        const status = sel ? sel.value : "";
        if (!status) return;
        const noteEl = root.querySelector("#admin-review-note");
        const note = noteEl ? noteEl.value.trim() : "";
        if (status === "changes_requested" && !note) {
          UI.toast("Write a short note so the artist knows what to change.", "error");
          if (noteEl) noteEl.focus();
          return;
        }
        statusBtn.disabled = true;
        const res = await SB.api("POST", "admin/releases/" + encodeURIComponent(id) + "/status", { status: status, note: note });
        statusBtn.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not save the status.", "error"); return; }
        UI.toast(res.unchanged ? "Status is already " + A.STATUS_LABELS[status] + "." : "Status changed to " + A.STATUS_LABELS[status] + ". The artist was notified.");
        await load();
      });
    }

    root.querySelectorAll("select[data-store]").forEach(function (sel) {
      sel.addEventListener("change", async function () {
        const store = sel.dataset.store;
        const status = sel.value;
        sel.disabled = true;
        const res = await SB.api("POST", "admin/releases/" + encodeURIComponent(id) + "/store", { store: store, status: status });
        if (!res.ok) {
          sel.disabled = false;
          const cur = (adm.stores || []).find(function (s) { return s.name === store; });
          sel.value = cur ? cur.status : "pending";
          UI.toast(res.error || "Could not save the delivery status.", "error");
          return;
        }
        UI.toast(store + " marked " + A.STORE_LABELS[status].toLowerCase() + ".");
        await load();
      });
    });

    const notesBtn = root.querySelector("#admin-notes-save");
    if (notesBtn) {
      notesBtn.addEventListener("click", async function () {
        const box = root.querySelector("#admin-notes");
        const notes = box ? box.value : "";
        notesBtn.disabled = true;
        const res = await SB.api("POST", "admin/releases/" + encodeURIComponent(id) + "/notes", { notes: notes });
        notesBtn.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not save the notes.", "error"); return; }
        UI.toast(res.unchanged ? "Notes are already saved." : "Notes saved.");
        await load();
      });
    }
  }

  async function load() {
    const res = await SB.api("GET", "admin/releases/" + encodeURIComponent(id));
    if (!res.ok) {
      main.hidden = false;
      if (res.status === 403) { A.denied("admin-release-root"); return; }
      root.innerHTML = notFound(res.error || "");
      return;
    }
    data = res;
    render();
    main.hidden = false;
  }

  main.hidden = false;
  if (!id) { root.innerHTML = notFound("No release ID was given."); return; }
  root.innerHTML = '<div class="panel">' + UI.skeleton(5) + "</div>";
  await load();
})();
