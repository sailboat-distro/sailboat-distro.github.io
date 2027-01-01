/* Sailboat — payouts (balances come from monthly earnings entered by staff) */
(async function () {
  "use strict";
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "payouts" });

  const root = document.getElementById("payouts-root");
  const main = document.getElementById("main");
  let data = null;

  function nextRun() {
    const now = new Date();
    const d = now.getDate() < 28 ? new Date(now.getFullYear(), now.getMonth(), 28) : new Date(now.getFullYear(), now.getMonth() + 1, 28);
    return d.getDate() + " " + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()] + " " + d.getFullYear();
  }
  function stat(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + "</div>" +
      (foot ? '<div class="stat-foot">' + foot + "</div>" : "") + "</div>";
  }
  function statusPill(s) {
    const map = { pending: ["pill--pending", "Pending"], paid: ["pill--paid", "Paid"], rejected: ["pill--rejected", "Rejected"], processing: ["pill--pending", "Pending"] };
    const m = map[s] || ["pill--draft", s || "—"];
    return '<span class="pill ' + m[0] + '">' + UI.esc(m[1]) + "</span>";
  }

  function render() {
    const sum = data;
    const payouts = Array.isArray(data.payouts) ? data.payouts : [];
    const min = Number(data.minPayout) || 10;
    const canRequest = sum.available >= min;
    const method = data.payoutMethod || "PayPal";
    const email = data.payoutEmail || user.email;
    const details = data.payoutDetails || "";
    const methods = Array.isArray(data.payoutMethods) ? data.payoutMethods : ["PayPal"];
    const isPayPal = method === "PayPal";

    const history = payouts.length
      ? '<div class="table-wrap"><table class="table">' +
          '<thead><tr><th scope="col">Date</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col" class="num">Amount</th><th scope="col">Status</th></tr></thead><tbody>' +
          payouts.map(function (p) {
            return "<tr>" +
              "<td>" + UI.fmtDate(p.date) + "</td>" +
              "<td>" + UI.esc(p.method) + "</td>" +
              '<td class="muted">' + UI.esc(p.note || "Royalty payout") + "</td>" +
              '<td class="num"><strong>' + UI.money(p.amount) + "</strong></td>" +
              "<td>" + statusPill(p.status) + "</td>" +
            "</tr>";
          }).join("") +
        "</tbody></table></div>"
      : '<div class="empty"><div class="eyebrow">No payouts yet</div><h3>Your payout history will show here.</h3><p>Once your available balance reaches ' + UI.money(min, 0) + ', you can request your first payout.</p></div>';

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Payouts</div><h1>Payouts</h1>' +
        '<p class="page-sub">See what you have earned, what has cleared and what you have been paid. Balances come from the monthly earnings on your releases.</p></div>' +
        '<div class="page-actions"><a class="btn" href="royalties/">View royalties</a></div>' +
      "</div>" +
      UI.demoNotice("Demo payouts: no payment provider is connected and no money moves. Requests are saved to your account and staff mark them paid or rejected.") +
      '<div class="stat-grid">' +
        stat("Available balance", UI.money(sum.available), canRequest ? "Ready to request" : "Below the " + UI.money(min, 0) + " minimum") +
        stat("Pending balance", UI.money(sum.pendingClearance), (sum.latestMonth ? "From " + sum.latestMonth + ", clears next month" : "No monthly earnings yet")) +
        stat("Paid to date", UI.money(sum.paidToDate), "Across " + payouts.filter(function (p) { return p.status === "paid"; }).length + " completed payout" + (payouts.filter(function (p) { return p.status === "paid"; }).length === 1 ? "" : "s")) +
        stat("Lifetime earnings", UI.money(sum.lifetimeEarnings), "All reported earnings") +
      "</div>" +
      '<div class="dash-cols dash-cols--even">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Request a payout</h2><span class="mono-label">Demo</span></div>' +
          '<form id="payout-form" class="form-grid" novalidate>' +
            '<div class="field"><label class="label" for="po-method">Payout method</label><select class="select" id="po-method">' +
              methods.map(function (m) { return '<option value="' + UI.esc(m) + '"' + (m === method ? " selected" : "") + ">" + UI.esc(m) + "</option>"; }).join("") +
            "</select></div>" +
            '<div class="field" id="po-paypal-field"' + (isPayPal ? "" : " hidden") + '><label class="label" for="po-email">PayPal email</label><input class="input" id="po-email" type="email" value="' + UI.esc(email) + '" placeholder="you@example.com"></div>' +
            '<div class="field" id="po-bank-field"' + (isPayPal ? " hidden" : "") + '><label class="label" for="po-details">Bank details</label><input class="input" id="po-details" type="text" maxlength="500" value="' + UI.esc(details) + '" placeholder="Account name, IBAN or account number, bank name"></div>' +
            '<div class="field"><label class="label" for="po-amount">Amount <span class="opt">USD</span></label><input class="input" id="po-amount" type="number" min="' + min + '" step="0.01" value="' + sum.available.toFixed(2) + '"' + (canRequest ? "" : " disabled") + "></div>" +
            '<div class="field"><span class="label">Summary</span><div class="side-stat" style="padding-top:12px;border-top:1px solid var(--ink)"><span>Available</span><strong>' + UI.money(sum.available) + "</strong></div>" +
              '<p class="hint">Minimum ' + UI.money(min, 0) + " · Paid around the 28th.</p></div>" +
            '<p class="error span-2" id="po-error" role="alert"></p>' +
            '<div class="form-actions span-2">' +
              '<button type="submit" class="btn btn--red" id="po-submit"' + (canRequest ? "" : " disabled") + ">Request payout</button>" +
              '<span class="hint">' + (canRequest ? "Demo: this adds a “pending” entry to your history. Staff mark it paid or rejected." : "Your available balance is below the minimum. Check back after the next monthly earnings report.") + "</span>" +
            "</div>" +
          "</form>" +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Payout details</h2></div>' +
          '<div class="side-stat"><span>Schedule</span><strong>' + UI.esc(data.payoutSchedule || "Monthly") + "</strong></div>" +
          '<div class="side-stat"><span>Next run</span><strong>Around ' + nextRun() + "</strong></div>" +
          '<div class="side-stat"><span>Minimum payout</span><strong>' + UI.money(min) + "</strong></div>" +
          '<div class="side-stat"><span>Method</span><strong>' + UI.esc(method) + "</strong></div>" +
          (isPayPal
            ? '<div class="side-stat"><span>PayPal email</span><strong class="admin-break">' + UI.esc(email) + "</strong></div>"
            : '<div class="side-stat"><span>Bank details</span><strong class="admin-break">' + UI.esc(details || "Not added yet") + "</strong></div>") +
          '<div class="side-actions"><a class="btn" href="profile/">Change in profile</a></div>' +
          '<p class="hint" style="margin-top:14px">Your available balance is paid out on request. Earnings from the newest reported month stay in “pending balance” until the next month closes.</p>' +
        "</div>" +
      "</div>" +
      '<div class="block-title">Payout history</div>' + history;

    bindForm();
  }

  function bindForm() {
    const form = document.getElementById("payout-form");
    if (!form) return;
    const err = document.getElementById("po-error");
    const methodSel = document.getElementById("po-method");
    const paypalField = document.getElementById("po-paypal-field");
    const bankField = document.getElementById("po-bank-field");
    methodSel.addEventListener("change", function () {
      const pp = methodSel.value === "PayPal";
      paypalField.hidden = !pp;
      bankField.hidden = pp;
    });
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      err.textContent = "";
      const amount = parseFloat(document.getElementById("po-amount").value);
      const method = methodSel.value;
      const email = document.getElementById("po-email").value.trim();
      const details = document.getElementById("po-details").value.trim();
      const min = Number(data.minPayout) || 10;
      if (!isFinite(amount) || amount <= 0) { err.textContent = "Enter a valid amount."; return; }
      if (amount < min) { err.textContent = "The minimum payout is " + UI.money(min) + "."; return; }
      if (method === "PayPal" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter a valid PayPal email."; return; }
      if (method !== "PayPal" && !details) { err.textContent = "Enter your bank details for a bank payout."; return; }
      if (amount > Number(data.available) + 0.001) { err.textContent = "You can request up to " + UI.money(data.available) + " right now."; return; }
      const ok = await UI.confirm({
        kicker: "Demo payout request",
        title: "Request " + UI.money(amount) + "?",
        body: "This is a demo. No money moves and no provider is contacted. The request is added to your payout history as “pending” and the amount is taken off your available balance.",
        confirmText: "Request payout"
      });
      if (!ok) return;
      const saved = await SB.updateUser({ payoutMethod: method, payoutEmail: method === "PayPal" ? email : (data.payoutEmail || email), payoutDetails: details });
      if (!saved.ok) { err.textContent = saved.error || "Could not save your payout details."; return; }
      const res = await SB.requestPayout(user.id, { amount: amount, method: method });
      if (!res.ok) { err.textContent = res.error || "Could not request the payout."; return; }
      UI.toast("Payout requested. It shows as pending in your history.");
      await load();
    });
  }

  async function load() {
    const res = await SB.api("GET", "payouts/summary");
    if (!res.ok) {
      main.hidden = false;
      root.innerHTML = '<div class="empty" style="margin-top:20px"><div class="eyebrow">Could not load payouts</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
      return;
    }
    data = res;
    render();
    main.hidden = false;
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel"><p class="hint">Loading payouts…</p></div>';
  await load();
})();
