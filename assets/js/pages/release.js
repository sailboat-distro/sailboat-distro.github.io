/* Sailboat — release detail */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "releases" });

  const root = document.getElementById("release-root");
  const main = document.getElementById("main");
  const params = new URLSearchParams(location.search);
  let rel = SB.getRelease(params.get("id") || "");

  if (!rel || rel.userId !== user.id) {
    root.innerHTML =
      '<div class="empty" style="margin-top:20px">' +
        '<div class="eyebrow">Not found</div>' +
        "<h3>We could not find that release.</h3>" +
        "<p>It may have been deleted, or it belongs to another account.</p>" +
        '<a class="btn btn--ink" href="../releases/">Back to releases</a>' +
      "</div>";
    main.hidden = false;
    return;
  }

  const msg = params.get("msg");
  if (msg === "draft") UI.toast("Draft saved.");
  if (msg === "submitted") UI.toast("Release submitted for review.");
  if (msg) {
    params.delete("msg");
    const q = params.toString();
    try { history.replaceState(null, "", location.pathname + (q ? "?" + q : "")); } catch (e) { /* ignore */ }
  }

  function splitTotal(r) {
    return (r.splits || []).reduce(function (a, s) { return a + (Number(s.percent) || 0); }, 0);
  }

  function missingForSubmit(r) {
    const missing = [];
    if (!r.artist) missing.push("artist name");
    if (!r.title) missing.push("track title");
    if (!r.genre) missing.push("genre");
    if (!r.releaseDate) missing.push("release date");
    else if (r.releaseDate < SB.todayISO()) missing.push("a release date in the future");
    if (!r.stores || !r.stores.length) missing.push("at least one store");
    if (Math.abs(splitTotal(r) - 100) > 0.01) missing.push("splits that add up to 100%");
    if (!r.labelLine) missing.push("label line");
    if (!r.copyrightLine) missing.push("copyright line");
    return missing;
  }

  function timelineHtml(r) {
    const items = [];
    items.push({ title: "Draft created", date: r.createdAt, state: "done", text: "Release started in Sailboat." });
    if (r.submittedAt) items.push({ title: "Submitted for review", date: r.submittedAt, state: "done", text: "Track, metadata and artwork sent to review." });
    if (r.status === "draft") {
      items.push({ title: "Not submitted yet", date: "", state: "", text: "Submit this draft for review when the details are complete." });
    } else if (r.status === "in_review") {
      items.push({ title: "In review", date: r.submittedAt, state: "current", text: "The sailboat team is checking your release. Typical review time is 2–5 days. You get an email when it is approved or needs changes." });
      items.push({ title: "Go live", date: "", state: "", text: "Planned for " + UI.fmtDate(r.releaseDate) + " once approved and delivered." });
    } else if (r.status === "changes_requested") {
      items.push({ title: "Changes requested", date: r.reviewAt || r.submittedAt, state: "current", text: r.reviewNote || "The sailboat team asked for changes. Edit the release and submit it again." });
      items.push({ title: "Resubmit for review", date: "", state: "", text: "Edit the release page details, then submit it for review again." });
    } else if (r.status === "approved") {
      items.push({ title: "Approved", date: r.reviewAt || r.submittedAt, state: "done", text: "Review passed. The sailboat team is preparing delivery to your stores." });
      items.push({ title: "Go live", date: r.releaseDate, state: "current", text: "Delivery starts for " + UI.fmtDate(r.releaseDate) + "." });
    } else if (r.status === "live" || r.status === "taken_down") {
      items.push({ title: "Approved and delivered", date: r.liveAt, state: "done", text: "Delivered by the sailboat team to " + (r.stores || []).length + " stores. Release date: " + UI.fmtDate(r.releaseDate) + "." });
    }
    if (r.takenDownAt && r.status === "taken_down") {
      items.push({ title: "Taken down", date: r.takenDownAt, state: "current", text: "Removed from stores on request. Relist the release to send it back to review." });
    } else if (r.liveAt && r.status === "live") {
      items.push({ title: "Live on stores", date: r.liveAt, state: "done", text: "Earnings appear in Royalties after the sailboat team enters each monthly report." });
    }
    return '<div class="timeline">' + items.map(function (it) {
      return '<div class="tl-item' + (it.state ? " is-" + it.state : "") + '">' +
        '<div class="tl-title">' + UI.esc(it.title) + "</div>" +
        (it.date ? '<div class="tl-date">' + UI.fmtDate(it.date) + "</div>" : "") +
        '<div class="tl-text">' + UI.esc(it.text) + "</div>" +
      "</div>";
    }).join("") + "</div>";
  }

  function cell(label, value, wide) {
    return '<div class="info-cell' + (wide ? " info-cell--wide" : "") + '"><span class="mono-label">' + label + '</span><div class="v">' + value + "</div></div>";
  }

  function deliveryLabel(r) {
    const plan = SB.planFor(user);
    return SB.planLabelName(plan, r.artist || user.name || "Artist");
  }

  function deliveryHtml(r) {
    const stores = r.stores || [];
    const label = deliveryLabel(r);
    const year = String(r.releaseDate || r.liveAt || "").slice(0, 4) || String(new Date().getFullYear());
    const yt = "Provided to YouTube by " + label;
    const pLine = "℗ " + year + " " + label;
    const cLine = "© " + year + " " + label + ". All rights reserved.";
    const delivered = r.status === "live";
    const pending = r.status === "in_review" || r.status === "approved";
    const removed = r.status === "taken_down";
    const word = delivered ? "Delivered" : pending ? "Pending" : removed ? "Removed" : "Not submitted";
    const chips = stores.map(function (name) {
      return '<span class="chip' + (delivered ? "" : " chip--muted") + '">' + UI.esc(name) + " · " + word + "</span>";
    }).join("");
    let note = "Submit the draft to start delivery.";
    if (delivered) note = "Delivered to " + stores.length + (stores.length === 1 ? " store" : " stores") + " on " + UI.fmtDate(r.liveAt) + ".";
    else if (pending) note = r.status === "approved" ? "Approved. The sailboat team delivers it to your stores by hand." : "Waiting for review. Delivery starts after approval.";
    else if (removed) note = "Removed from stores on " + UI.fmtDate(r.takenDownAt || r.liveAt) + ".";
    return '<p class="hint" style="margin-bottom:12px">' + note + "</p>" +
      '<div class="chips" style="margin-bottom:16px">' + (chips || '<span class="chip chip--muted">No stores selected</span>') + "</div>" +
      '<div class="info-grid">' +
        cell("YouTube credit", '<code class="mono">' + UI.esc(yt) + "</code>", true) +
        cell("P-line · sound recording", UI.esc(pLine), true) +
        cell("C-line · composition", UI.esc(cLine), true) +
        cell("Label name", UI.esc(label)) +
        cell("UPC", r.upc ? '<span class="mono">' + UI.esc(r.upc) + "</span>" : '<span class="muted">Generated on submit</span>') +
        cell("ISRC", r.isrc ? '<span class="mono">' + UI.esc(r.isrc) + "</span>" : '<span class="muted">Generated on submit</span>') +
        cell("Credits note", UI.esc("YouTube Music shows this credit when the label metadata is sent to YouTube."), true) +
      "</div>" +
      '<div class="side-actions"><button type="button" class="btn" data-act="copy-yt">Copy YouTube credit</button></div>';
  }

  function render() {
    const rep = SB.reportFor(rel);
    const link = UI.smartLink(rel);
    const tracks = (rel.tracks && rel.tracks.length) ? rel.tracks : [rel.title || "Untitled"];
    const future = (UI.daysUntil(rel.releaseDate) || 0) > 0;
    const stores = rel.stores || [];
    const statusLabel = UI.STATUS[rel.status] || rel.status;
    const feat = rel.featuring ? " feat. " + rel.featuring : "";

    let actions = "";
    if (rel.status === "draft") {
      actions = '<button type="button" class="btn btn--red" data-act="submit">Submit for review</button>' +
        '<a class="btn" href="../new/?id=' + encodeURIComponent(rel.id) + '">Edit draft</a>' +
        '<button type="button" class="btn" data-act="delete">Delete draft</button>';
    } else if (rel.status === "changes_requested") {
      actions = '<a class="btn btn--red" href="../new/?id=' + encodeURIComponent(rel.id) + '">Edit and resubmit</a>';
    } else if (rel.status === "in_review" || rel.status === "approved") {
      actions = "";
    } else if (rel.status === "live") {
      actions = '<button type="button" class="btn" data-act="takedown">Take down</button>';
    } else {
      actions = '<button type="button" class="btn btn--ink" data-act="relist">Relist release</button>';
    }
    actions += '<button type="button" class="btn" data-act="promo">Request promo</button>';

    const earnTxt = rep.totalEarnings ? UI.money(rep.totalEarnings) : (rep.awaiting ? "Awaiting report" : "—");
    let repHint = "No earnings reported yet.";
    if (rep.awaiting) repHint = "Earnings appear here after the team enters your first monthly report.";
    else if (rep.monthly.length) repHint = "From " + rep.monthly.length + " monthly report" + (rep.monthly.length === 1 ? "" : "s") + ".";

    const chips = CFG.stores.map(function (s) {
      const on = stores.indexOf(s.name) !== -1;
      return '<span class="chip' + (on ? "" : " chip--muted") + '">' + UI.esc(s.name) + "</span>";
    }).join("");

    const splits = (rel.splits || []).length
      ? '<div class="split-list">' + rel.splits.map(function (s) {
          const pct = Number(s.percent) || 0;
          return '<div class="split-item"><div><div class="n">' + UI.esc(s.name) + '</div><div class="r">' + UI.esc(s.role || "Collaborator") + "</div></div>" +
            '<div class="p">' + pct.toFixed(pct % 1 === 0 ? 0 : 2) + "%</div>" +
            '<span class="share share--red"><span style="width:' + Math.max(0, Math.min(100, pct)) + '%"></span></span></div>';
        }).join("") + "</div>"
      : '<p class="hint">No splits yet. The primary artist keeps 100% by default.</p>';

    root.innerHTML =
      '<a class="back-link" href="../releases/">← All releases</a>' +
      (rel.status === "changes_requested" ? UI.note('<strong>Changes requested by the sailboat team.</strong> ' + UI.esc(rel.reviewNote || "Please check the release details and submit it again.") + (rel.reviewAt ? ' <span class="muted">(' + UI.fmtDate(rel.reviewAt) + ')</span>' : ''), "Review", false) : "") +
      '<div class="detail-grid">' +
        '<aside class="detail-side">' +
          UI.cover(rel) +
          '<div class="side-block">' +
            '<div class="side-label">Smart link</div>' +
            '<code class="smart-link">' + UI.esc(link) + "</code>" +
            '<div class="side-actions">' +
              '<button type="button" class="btn btn--ink" data-act="copy-link">Copy link</button>' +
              '<a class="btn" href="' + UI.url("listen/") + "?r=" + encodeURIComponent(rel.slug || "") + '" target="_blank" rel="noopener">Open page</a>' +
            "</div>" +
            '<div class="side-stat"><span>Pre-saves</span><strong id="pre-save-count">…</strong></div>' +
            '<p class="hint">' + (future ? "Fans can pre-save before release day." : "Share this link with fans, curators and press.") + "</p>" +
          "</div>" +
          '<div class="side-block">' +
            '<div class="side-label">Royalties</div>' +
            '<div class="side-stat"><span>Monthly reports</span><strong>' + (rep.monthly.length ? rep.monthly.length : "—") + "</strong></div>" +
            '<div class="side-stat"><span>Earnings</span><strong>' + earnTxt + "</strong></div>" +
            '<div class="side-stat"><span>Status</span><strong>' + (rel.status === "live" ? "Live" : rel.status === "taken_down" ? "Stopped" : rel.status === "approved" ? "Approved" : rel.status === "changes_requested" ? "Changes requested" : rel.status === "in_review" ? "In review" : "Not submitted") + "</strong></div>" +
            '<p class="hint">' + repHint + ' <a class="link" href="../royalties/">Royalties</a></p>' +
          "</div>" +
        "</aside>" +
        '<div class="detail-main">' +
          '<div class="detail-head">' +
            '<div class="eyebrow">' + UI.esc(rel.genre || "Release") + " · " + UI.esc(statusLabel) + "</div>" +
            "<h1>" + UI.esc(rel.title) + "</h1>" +
            '<div class="detail-artist">' + UI.esc(rel.artist) + UI.esc(feat) + "</div>" +
            '<div class="detail-kicker">' + UI.statusPill(rel.status) +
              '<span class="mono-label">Release date ' + UI.fmtDate(rel.releaseDate) + "</span>" +
              (rel.explicit ? '<span class="mono-label">Explicit</span>' : "") +
            "</div>" +
            '<div class="detail-actions">' + actions + "</div>" +
          "</div>" +

          '<section class="detail-section"><h2>Tracks (' + tracks.length + ")</h2>" +
            '<ol class="track-list">' + tracks.map(function (t) { return "<li>" + UI.esc(t) + "</li>"; }).join("") + "</ol>" +
          "</section>" +

          '<section class="detail-section"><h2>Release info</h2>' +
            '<div class="info-grid">' +
              cell("Genre", UI.esc(rel.genre || "—")) +
              cell("Tracks on release", tracks.length + (tracks.length === 1 ? " track" : " tracks")) +
              cell("Release date", UI.fmtDate(rel.releaseDate)) +
              cell("Explicit lyrics", rel.explicit ? "Yes" : "No") +
              cell("Audio file", rel.audioName ? UI.esc(rel.audioName) + (rel.audioSize ? ' <span class="muted">(' + UI.fileSize(rel.audioSize) + ")</span>" : "") + (rel.audioKey ? ' <a class="link" href="' + UI.esc(SB.audioUrl(rel.id)) + '" target="_blank" rel="noopener">Play master</a>' : "") : '<span class="muted">Not attached</span>') +
              cell("UPC", rel.upc ? '<span class="mono">' + UI.esc(rel.upc) + "</span>" : '<span class="muted">Generated when you submit</span>') +
              cell("ISRC", rel.isrc ? '<span class="mono">' + UI.esc(rel.isrc) + "</span>" : '<span class="muted">Generated when you submit</span>') +
              cell("Label line", UI.esc(rel.labelLine || "—"), true) +
              cell("Copyright line", UI.esc(rel.copyrightLine || "—"), true) +
              cell("Submitted", rel.submittedAt ? UI.fmtDate(rel.submittedAt) : "—") +
              cell("Went live", rel.liveAt ? UI.fmtDate(rel.liveAt) : "—") +
            "</div>" +
          "</section>" +

          '<section class="detail-section"><h2>Stores (' + stores.length + " of " + CFG.stores.length + ")</h2>" +
            (stores.length ? "" : '<p class="hint" style="margin-bottom:12px">No stores selected yet. Edit the draft and pick at least one store.</p>') +
            '<div class="chips">' + chips + "</div>" +
          "</section>" +

          '<section class="detail-section"><h2>Delivery &amp; credits</h2>' + deliveryHtml(rel) + "</section>" +

          '<section class="detail-section"><h2>Royalty splits</h2>' + splits + "</section>" +

          '<section class="detail-section"><h2>Lyrics</h2>' +
            (rel.lyrics ? '<div class="lyrics">' + UI.esc(rel.lyrics) + "</div>" : '<div class="lyrics lyrics--empty">No lyrics added yet.</div>') +
          "</section>" +

          '<section class="detail-section"><h2>Activity</h2>' + timelineHtml(rel) + "</section>" +
        "</div>" +
      "</div>";

    bind();
    loadPresaveCount(rel.id);
  }

  async function loadPresaveCount(id) {
    const el = document.getElementById("pre-save-count");
    if (!el) return;
    const res = await SB.api("GET", "releases/" + encodeURIComponent(id) + "/presaves");
    if (!res.ok) { el.textContent = "—"; return; }
    const n = Number(res.count) || 0;
    el.textContent = String(n) + (n === 1 ? " fan" : " fans");
  }

  function openPromo() {
    const back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="promo-title">' +
      '<div class="modal-kicker">Promo request</div>' +
      '<h2 id="promo-title">Request promo for “' + UI.esc(rel.title) + '”</h2>' +
      '<p>Tell the sailboat team what you need. They will reply by email.</p>' +
      '<form id="promo-form" novalidate>' +
        '<div class="field"><label class="label" for="promo-type">What do you want?</label>' +
          '<select class="select" id="promo-type">' +
            '<option value="playlist pitch">Playlist pitch</option>' +
            '<option value="sped-up edit">Sped-up edit</option>' +
            '<option value="cover artwork">Cover artwork</option>' +
            '<option value="other">Other</option>' +
          "</select></div>" +
        '<div class="field"><label class="label" for="promo-budget">Budget (USD) <span class="opt">Optional</span></label>' +
          '<input class="input" id="promo-budget" type="number" min="0" step="0.01" inputmode="decimal" placeholder="e.g. 50"></div>' +
        '<div class="field"><label class="label" for="promo-note">Note</label>' +
          '<textarea class="textarea" id="promo-note" maxlength="2000" placeholder="Add details, links or a deadline."></textarea></div>' +
        '<p class="error" id="promo-error" role="alert"></p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn" data-act="cancel">Cancel</button>' +
          '<button type="submit" class="btn btn--red" id="promo-send">Send request</button>' +
        "</div>" +
      "</form></div>";
    function close() { back.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    back.querySelector('[data-act="cancel"]').addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(back);
    back.querySelector("#promo-type").focus();
    back.querySelector("#promo-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const err = back.querySelector("#promo-error");
      const sendBtn = back.querySelector("#promo-send");
      err.textContent = "";
      const budgetRaw = back.querySelector("#promo-budget").value.trim();
      const budget = budgetRaw === "" ? 0 : Number(budgetRaw);
      if (!isFinite(budget) || budget < 0) { err.textContent = "Enter a budget of 0 or more."; return; }
      sendBtn.disabled = true;
      const res = await SB.api("POST", "releases/" + encodeURIComponent(rel.id) + "/promo", {
        type: back.querySelector("#promo-type").value,
        note: back.querySelector("#promo-note").value.trim(),
        budget: budget
      });
      sendBtn.disabled = false;
      if (!res.ok) { err.textContent = res.error || "Could not send the request. Try again."; return; }
      close();
      UI.toast("Promo request sent. The team will email you.");
    });
  }

  function bind() {
    root.querySelectorAll("[data-act]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const act = btn.dataset.act;

        if (act === "promo") {
          openPromo();
          return;
        }
        if (act === "copy-link") {
          const ok = await UI.copy(UI.smartLink(rel));
          UI.toast(ok ? "Smart link copied." : "Copy failed. Select the link and copy it by hand.", ok ? undefined : "error");
          return;
        }
        if (act === "copy-yt") {
          const ok = await UI.copy("Provided to YouTube by " + deliveryLabel(rel));
          UI.toast(ok ? "YouTube credit copied." : "Copy failed. Select the credit and copy it by hand.", ok ? undefined : "error");
          return;
        }
        if (act === "submit") {
          const missing = missingForSubmit(rel);
          if (missing.length) {
            UI.toast("Before you submit, add: " + missing.join(", ") + ". Use “Edit draft”.", "error");
            return;
          }
          // Plan rules: tracks per release, fixed label name, splits and release frequency.
          const check = SB.checkReleaseAllowed(user, rel);
          if (!check.ok) {
            UI.toast(check.errors.map(function (e) { return e.message; }).join(" "), "error");
            return;
          }
          const ok = await UI.confirm({
            kicker: "Submit for review",
            title: "Submit “" + rel.title + "” for review?",
            body: "The sailboat team checks your metadata and artwork. You get an email and a status update on this page when it is approved or needs changes.",
            confirmText: "Submit for review"
          });
          if (!ok) return;
          const res = await SB.saveRelease(Object.assign({}, rel, {
            status: "in_review",
            submittedAt: new Date().toISOString(),
            upc: rel.upc || SB.newUPC(),
            isrc: rel.isrc || SB.newISRC(),
            slug: rel.slug || SB.uniqueSlug(rel.artist, rel.title, rel.id)
          }));
          if (!res.ok) { UI.toast(res.error || "Could not submit the release. Try again.", "error"); return; }
          rel = res.release;
          UI.toast("Submitted for review.");
          render();
          return;
        }
        if (act === "takedown") {
          const ok = await UI.confirm({
            kicker: "Take down",
            title: "Take down “" + rel.title + "”?",
            body: "The release is removed from your selected stores and stops earning. The sailboat team is notified and you can relist it later.",
            confirmText: "Take down",
            danger: true
          });
          if (!ok) return;
          const res = await SB.releaseAction(rel.id, "takedown");
          if (!res.ok) { UI.toast(res.error || "Could not take down the release. Try again.", "error"); return; }
          rel = res.release;
          UI.toast("Takedown started. The sailboat team removes the release from your stores.");
          render();
          return;
        }
        if (act === "relist") {
          const ok = await UI.confirm({
            kicker: "Relist",
            title: "Relist “" + rel.title + "”?",
            body: "The release goes back to review so the sailboat team can deliver it to your selected stores again with the same release date and codes.",
            confirmText: "Relist"
          });
          if (!ok) return;
          const res = await SB.releaseAction(rel.id, "relist");
          if (!res.ok) { UI.toast(res.error || "Could not relist the release. Try again.", "error"); return; }
          rel = res.release;
          UI.toast("Relist sent for review.");
          render();
          return;
        }
        if (act === "delete") {
          const ok = await UI.confirm({
            kicker: "Delete draft",
            title: "Delete this draft?",
            body: "The draft is removed from your account. This cannot be undone.",
            confirmText: "Delete draft",
            danger: true
          });
          if (!ok) return;
          const res = await SB.deleteRelease(rel.id);
          if (!res.ok) { UI.toast(res.error || "Could not delete the draft. Try again.", "error"); return; }
          location.href = "../releases/";
        }
      });
    });
  }

  render();
  main.hidden = false;
})();
