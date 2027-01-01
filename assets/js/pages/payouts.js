/* Sailboat — payouts (demo only: no money moves) */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "payouts" });

  const root = document.getElementById("payouts-root");
  const main = document.getElementById("main");

  function nextRun() {
    const now = new Date();
    const d = now.getDate() < 28 ? new Date(now.getFullYear(), now.getMonth(), 28) : new Date(now.getFullYear(), now.getMonth() + 1, 28);
    return d.getDate() + " " + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()] + " " + d.getFullYear();
  }

  function stat(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + "</div>" +
      (foot ? '<div class="stat-foot">' + foot + "</div>" : "") + "</div>";
  }

  function render() {
    const sum = SB.accountSummary(user.id);
    const payouts = SB.listPayouts(user.id);
    const canRequest = sum.available >= CFG.minPayout;
    const method = user.payoutMethod || "PayPal";
    const email = user.payoutEmail || user.email;

    const history = payouts.length
      ? '<div class="table-wrap"><table class="table">' +
          '<thead><tr><th scope="col">Date</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col" class="num">Amount</th><th scope="col">Status</th></tr></thead><tbody>' +
          payouts.map(function (p) {
            return "<tr>" +
              "<td>" + UI.fmtDate(p.date) + "</td>" +
              "<td>" + UI.esc(p.method) + "</td>" +
              '<td class="muted">' + UI.esc(p.note || "Royalty payout") + "</td>" +
              '<td class="num"><strong>' + UI.money(p.amount) + "</strong></td>" +
              "<td>" + (p.status === "paid"
                ? '<span class="pill pill--paid">Paid</span>'
                : '<span class="pill pill--processing">Processing</span>') + "</td>" +
            "</tr>";
          }).join("") +
        "</tbody></table></div>"
      : '<div class="empty"><div class="eyebrow">No payouts yet</div><h3>Your payout history will show here.</h3><p>Once your cleared balance reaches ' + UI.money(CFG.minPayout, 0) + ', you can request your first payout.</p></div>';

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Payouts</div><h1>Payouts</h1>' +
        '<p class="page-sub">See what you have earned, what has cleared and what you have been paid. Payout requests are recorded in the demo database.</p></div>' +
        '<div class="page-actions"><a class="btn" href="royalties/">View royalties</a></div>' +
      "</div>" +
      UI.demoNotice("Demo payouts: no payment provider is connected and no money moves. Requests are saved to your account so you can see the flow.") +
      '<div class="stat-grid">' +
        stat("Available balance", UI.money(sum.available), canRequest ? "Ready to request" : "Below the " + UI.money(CFG.minPayout, 0) + " minimum") +
        stat("Pending clearance", UI.money(sum.pendingClearance), "This month, clears next month") +
        stat("Paid to date", UI.money(sum.paidToDate), "Across " + payouts.filter(function (p) { return p.status === "paid"; }).length + " completed payout" + (payouts.filter(function (p) { return p.status === "paid"; }).length === 1 ? "" : "s")) +
        stat("Lifetime earnings", UI.money(sum.lifetimeEarnings), "All reported royalties") +
      "</div>" +
      '<div class="dash-cols dash-cols--even">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Request a payout</h2><span class="mono-label">Demo</span></div>' +
          '<form id="payout-form" class="form-grid" novalidate>' +
            '<div class="field"><label class="label" for="po-method">Payout method</label><select class="select" id="po-method">' +
              CFG.payoutMethods.map(function (m) { return '<option value="' + UI.esc(m) + '"' + (m === method ? " selected" : "") + ">" + UI.esc(m) + "</option>"; }).join("") +
            "</select></div>" +
            '<div class="field"><label class="label" for="po-email">Payout email</label><input class="input" id="po-email" type="email" value="' + UI.esc(email) + '" placeholder="you@example.com"></div>' +
            '<div class="field"><label class="label" for="po-amount">Amount <span class="opt">USD</span></label><input class="input" id="po-amount" type="number" min="' + CFG.minPayout + '" step="0.01" value="' + sum.available.toFixed(2) + '"' + (canRequest ? "" : " disabled") + "></div>" +
            '<div class="field"><span class="label">Summary</span><div class="side-stat" style="padding-top:12px;border-top:1px solid var(--ink)"><span>Available</span><strong>' + UI.money(sum.available) + "</strong></div>" +
              '<p class="hint">Minimum ' + UI.money(CFG.minPayout, 0) + " · Paid around the 28th.</p></div>" +
            '<p class="error span-2" id="po-error" role="alert"></p>' +
            '<div class="form-actions span-2">' +
              '<button type="submit" class="btn btn--red" id="po-submit"' + (canRequest ? "" : " disabled") + ">Request payout</button>" +
              '<span class="hint">' + (canRequest ? "Demo: this adds a “processing” entry to your history." : "Your available balance is below the minimum. Check back after the next report.") + "</span>" +
            "</div>" +
          "</form>" +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Payout details</h2></div>' +
          '<div class="side-stat"><span>Schedule</span><strong>' + UI.esc(CFG.payoutSchedule) + "</strong></div>" +
          '<div class="side-stat"><span>Next run</span><strong>Around ' + nextRun() + "</strong></div>" +
          '<div class="side-stat"><span>Minimum payout</span><strong>' + UI.money(CFG.minPayout) + "</strong></div>" +
          '<div class="side-stat"><span>Method</span><strong>' + UI.esc(method) + "</strong></div>" +
          '<div class="side-stat"><span>Payout email</span><strong>' + UI.esc(email) + "</strong></div>" +
          '<div class="side-actions"><a class="btn" href="profile/">Change in profile</a></div>' +
          '<p class="hint" style="margin-top:14px">Your cleared balance is paid out on request. Royalties from the current month stay in “pending clearance” until the month closes.</p>' +
        "</div>" +
      "</div>" +
      '<div class="block-title">Payout history</div>' + history;

    bindForm();
  }

  function bindForm() {
    const form = document.getElementById("payout-form");
    if (!form) return;
    const err = document.getElementById("po-error");
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      err.textContent = "";
      const amount = parseFloat(document.getElementById("po-amount").value);
      const method = document.getElementById("po-method").value;
      const email = document.getElementById("po-email").value.trim();
      if (!isFinite(amount) || amount <= 0) { err.textContent = "Enter a valid amount."; return; }
      if (amount < CFG.minPayout) { err.textContent = "The minimum payout is " + UI.money(CFG.minPayout) + "."; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter a valid payout email."; return; }
      const ok = await UI.confirm({
        kicker: "Demo payout request",
        title: "Request " + UI.money(amount) + "?",
        body: "This is a demo. No money moves and no provider is contacted. The request is added to your payout history as “processing” and the amount is taken off your available balance.",
        confirmText: "Request payout"
      });
      if (!ok) return;
      const res = await SB.requestPayout(user.id, { amount: amount, method: method });
      if (!res.ok) { err.textContent = res.error; return; }
      const saved = await SB.updateUser({ payoutMethod: method, payoutEmail: email });
      if (!saved.ok) UI.toast(saved.error || "Payout requested, but the payout details were not saved.", "error");
      UI.toast("Payout requested. It shows as processing in your history.");
      render();
    });
  }

  render();
  main.hidden = false;
})();
