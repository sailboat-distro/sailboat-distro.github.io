/* Sailboat — admin: promo requests */
(async function () {
  "use strict";
  const A = window.SBAdmin;
  const user = await A.start("promo", "admin-promo-root");
  if (!user) return;

  const root = document.getElementById("admin-promo-root");
  const main = document.getElementById("main");
  const state = { requests: [], statuses: ["new", "in_progress", "done", "rejected"], labels: { new: "New", in_progress: "In progress", done: "Done", rejected: "Rejected" } };

  function statusPill(s) {
    return '<span class="pill pill--promo-' + UI.esc(s) + '">' + UI.esc(state.labels[s] || s) + "</span>";
  }

  function listHtml() {
    if (!state.requests.length) {
      return '<div class="empty"><div class="eyebrow">No promo requests</div><h3>Nothing yet.</h3><p>Artist promo requests appear here.</p></div>';
    }
    return state.requests.map(function (r) {
      const relLink = r.releaseId
        ? '<a class="rel-link" href="' + UI.url("admin/release/") + "?id=" + encodeURIComponent(r.releaseId) + '">' + UI.esc(r.releaseTitle || r.releaseId) + "</a>"
        : UI.esc(r.releaseTitle || "—");
      const opts = state.statuses.map(function (s) {
        return '<option value="' + s + '"' + (s === r.status ? " selected" : "") + ">" + UI.esc(state.labels[s] || s) + "</option>";
      }).join("");
      return '<div class="promo-card" data-id="' + UI.esc(r.id) + '">' +
        '<div class="promo-head">' +
          '<div><div class="cell-main" style="font-weight:600">' + UI.esc(r.typeLabel) + " · " + relLink + "</div>" +
          '<div class="promo-meta">' + UI.esc(r.accountName || "—") + " · " + UI.esc(r.accountEmail || "") + " · budget $" + Number(r.budget || 0).toFixed(2) + " · " + UI.esc(A.fmtDateTime(r.createdAt)) + "</div></div>" +
          statusPill(r.status) +
        "</div>" +
        (r.note ? '<div class="promo-note">' + UI.esc(r.note) + "</div>" : "") +
        '<div class="promo-edit">' +
          '<div class="field"><label class="label" for="st-' + UI.esc(r.id) + '">Status</label><select class="select" id="st-' + UI.esc(r.id) + '" data-field="status">' + opts + "</select></div>" +
          '<div class="field"><label class="label" for="note-' + UI.esc(r.id) + '">Staff note</label><input class="input" id="note-' + UI.esc(r.id) + '" type="text" maxlength="4000" data-field="staffNote" value="' + UI.esc(r.staffNote || "") + '" placeholder="Internal note or reply summary"></div>' +
          '<button type="button" class="btn btn--ink" data-save>Save</button>' +
        "</div>" +
      "</div>";
    }).join("");
  }

  function render() {
    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Promo requests</h1>' +
        '<p class="page-sub">Requests from artists for playlist pitches, sped-up edits, cover artwork and other promo work. New requests also go to staff email and Discord.</p></div>' +
      "</div>" +
      '<div id="promo-list">' + listHtml() + "</div>";
    root.querySelectorAll("[data-save]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const card = btn.closest(".promo-card");
        const id = card.dataset.id;
        const status = card.querySelector('[data-field="status"]').value;
        const staffNote = card.querySelector('[data-field="staffNote"]').value.trim();
        btn.disabled = true;
        const res = await SB.api("POST", "admin/promo/" + encodeURIComponent(id), { status: status, staffNote: staffNote });
        btn.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not save the request.", "error"); return; }
        const idx = state.requests.findIndex(function (x) { return x.id === id; });
        if (idx >= 0) state.requests[idx] = res.request;
        UI.toast("Promo request saved.");
        render();
      });
    });
  }

  main.hidden = false;
  const res = await SB.api("GET", "admin/promo");
  if (!res.ok) {
    if (res.status === 403) { A.denied("admin-promo-root"); return; }
    root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load promo requests</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
    return;
  }
  state.requests = Array.isArray(res.requests) ? res.requests : [];
  if (Array.isArray(res.statuses) && res.statuses.length) state.statuses = res.statuses;
  if (res.statusLabels) state.labels = res.statusLabels;
  render();
})();
