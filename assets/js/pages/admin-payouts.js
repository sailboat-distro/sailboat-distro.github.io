/* Sailboat — admin: payout requests */
(async function () {
  "use strict";
  const A = window.SBAdmin;
  const user = await A.start("payouts", "admin-payouts-root");
  if (!user) return;

  const root = document.getElementById("admin-payouts-root");
  const main = document.getElementById("main");
  let payouts = [];
  let history = [];

  function statusPill(s) {
    const map = { pending: ["pill--pending", "Pending"], paid: ["pill--paid", "Paid"], rejected: ["pill--rejected", "Rejected"] };
    const m = map[s] || ["pill--draft", s || "—"];
    return '<span class="pill ' + m[0] + '">' + UI.esc(m[1]) + "</span>";
  }
  function money(a) { return UI.money(Number(a) || 0); }
  function methodDetail(p) {
    const lines = [p.method || "—"];
    if (p.method === "PayPal") lines.push(p.payoutEmail || p.accountEmail || "");
    else if (p.payoutDetails) lines.push(p.payoutDetails);
    return lines.filter(Boolean).map(function (l, i) {
      return i === 0 ? UI.esc(l) : '<span class="payout-detail">' + UI.esc(l) + "</span>";
    }).join("");
  }

  function render() {
    const pending = payouts.filter(function (p) { return p.status === "pending"; });
    const pendingTotal = pending.reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
    const rows = payouts.map(function (p) {
      const canAct = p.status === "pending";
      return "<tr>" +
        '<td><span class="cell-main">' + UI.esc(p.accountName || "—") + '</span><span class="cell-sub">' + UI.esc(p.accountEmail || "") + "</span></td>" +
        '<td class="num"><strong>' + money(p.amount) + "</strong></td>" +
        "<td>" + methodDetail(p) + "</td>" +
        "<td>" + (p.date ? UI.fmtDate(p.date) : "—") + "</td>" +
        "<td>" + statusPill(p.status) + "</td>" +
        '<td>' + (canAct
          ? '<div class="payout-actions">' +
              '<button type="button" class="btn btn--sm btn--ink" data-payout-act="paid" data-id="' + UI.esc(p.id) + '">Mark paid</button>' +
              '<button type="button" class="btn btn--sm" data-payout-act="rejected" data-id="' + UI.esc(p.id) + '">Mark rejected</button>' +
            "</div>"
          : '<span class="muted">' + (p.status === "paid" ? "Paid" : "Rejected") + "</span>") + "</td>" +
      "</tr>";
    }).join("");

    const hist = history.length
      ? '<ul class="admin-history">' + history.map(function (h) {
          return "<li>" +
            '<div class="hist-top"><span class="hist-action">' + UI.esc(h.action) + '</span><span class="hist-time">' + A.fmtDateTime(h.createdAt) + "</span></div>" +
            (h.detail ? '<div class="hist-detail">' + UI.esc(h.detail) + "</div>" : "") +
            '<div class="hist-who">' + UI.esc(h.actorName || "Staff") + (h.actorEmail ? " · " + UI.esc(h.actorEmail) : "") + "</div>" +
          "</li>";
        }).join("") + "</ul>"
      : '<p class="hint">No payout actions yet.</p>';

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Payouts</h1>' +
        '<p class="page-sub">' + payouts.length + (payouts.length === 1 ? " payout request" : " payout requests") + " · " + pending.length + " pending (" + money(pendingTotal) + "). Mark each request paid or rejected after you send or refuse the money.</p></div>" +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/earnings/") + '">Earnings</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      UI.demoNotice("Demo payouts: no payment provider is connected and no money moves from this page. Paying an artist outside sailboat? Mark the request paid here to update the balance and send the email.") +
      (payouts.length
        ? '<div class="table-wrap"><table class="table admin-table"><thead><tr><th>Account</th><th class="num">Amount</th><th>Method</th><th>Date</th><th>Status</th><th>Action</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="empty"><div class="eyebrow">No payout requests</div><h3>No artist has requested a payout yet.</h3><p>Requests appear here as soon as an artist asks for a payout.</p></div>') +
      '<section class="detail-section" style="margin-top:28px"><h2>History</h2>' + hist + "</section>";

    root.querySelectorAll("[data-payout-act]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const id = btn.dataset.id;
        const act = btn.dataset.payoutAct;
        const p = payouts.find(function (x) { return x.id === id; });
        if (!p) return;
        const ok = await UI.confirm({
          kicker: act === "paid" ? "Mark payout paid" : "Reject payout",
          title: act === "paid" ? "Mark " + money(p.amount) + " as paid?" : "Reject " + money(p.amount) + "?",
          body: act === "paid"
            ? "This records the payout as paid to " + (p.accountName || p.accountEmail) + " and sends a payment email. Make sure you have sent the money first."
            : "This marks the request rejected. The amount goes back to the artist's available balance. No email is sent.",
          confirmText: act === "paid" ? "Mark paid" : "Mark rejected",
          danger: act !== "paid"
        });
        if (!ok) return;
        btn.disabled = true;
        const res = await SB.api("POST", "admin/payouts/" + encodeURIComponent(id) + "/status", { status: act });
        if (!res.ok) {
          btn.disabled = false;
          UI.toast(res.error || "Could not update the payout.", "error");
          return;
        }
        UI.toast(act === "paid" ? "Payout marked paid." : "Payout marked rejected.");
        await load();
      });
    });
  }

  async function load() {
    const res = await SB.api("GET", "admin/payouts");
    if (!res.ok) {
      main.hidden = false;
      if (res.status === 403) { A.denied("admin-payouts-root"); return; }
      root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load payouts</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
      return;
    }
    payouts = Array.isArray(res.payouts) ? res.payouts : [];
    history = Array.isArray(res.history) ? res.history : [];
    render();
    main.hidden = false;
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel"><p class="hint">Loading payouts…</p></div>';
  await load();
})();
