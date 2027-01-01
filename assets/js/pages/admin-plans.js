/* Sailboat — admin: paid plan requests. Staff confirm payment, then activate the plan. */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const A = window.SBAdmin;
  const user = await A.start("plans", "admin-plans-root");
  if (!user) return;

  const root = document.getElementById("admin-plans-root");
  const main = document.getElementById("main");
  let requests = [];

  function planInfo(id) { return CFG.plans.find(function (p) { return p.id === id; }); }
  function statusPill(s) {
    const map = { pending: ["pill--processing", "Pending"], approved: ["pill--live", "Activated"], rejected: ["pill--rejected", "Not activated"], canceled: ["pill--draft", "Canceled"] };
    const m = map[s] || ["pill--draft", s || "—"];
    return '<span class="pill ' + m[0] + '">' + UI.esc(m[1]) + "</span>";
  }

  function render() {
    const pending = requests.filter(function (r) { return r.status === "pending"; });
    const rows = requests.map(function (r) {
      const plan = planInfo(r.plan);
      const canAct = r.status === "pending";
      return "<tr>" +
        '<td><span class="cell-main">' + UI.esc(r.accountName || "—") + '</span><span class="cell-sub">' + UI.esc(r.accountEmail || "") + "</span></td>" +
        "<td>" + UI.esc(r.planName || r.plan) + '<span class="cell-sub">' + (plan ? UI.esc(UI.priceText(plan)) + " / mo" : "") + "</span></td>" +
        "<td>" + UI.esc(A.planName(r.accountPlan || "free")) + "</td>" +
        "<td>" + (r.createdAt ? A.fmtDateTime(r.createdAt) : "—") + "</td>" +
        "<td>" + statusPill(r.status) + "</td>" +
        "<td>" + (canAct
          ? '<div class="payout-actions">' +
              '<button type="button" class="btn btn--sm btn--ink" data-plan-act="approved" data-id="' + UI.esc(r.id) + '">Activate plan</button>' +
              '<button type="button" class="btn btn--sm" data-plan-act="rejected" data-id="' + UI.esc(r.id) + '">Not activated</button>' +
            "</div>"
          : '<span class="muted">' + (r.updatedBy ? "by " + UI.esc(r.updatedBy) : "Done") + "</span>") + "</td>" +
      "</tr>";
    }).join("");

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Plan requests</h1>' +
        '<p class="page-sub">' + requests.length + (requests.length === 1 ? " request" : " requests") + " · " + pending.length + " pending. Paid plans are never granted for free. Confirm the payment, then activate the plan here; the artist gets an email and the plan applies right away.</p></div>" +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/accounts/") + '">Accounts</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      (requests.length
        ? '<div class="table-wrap"><table class="table admin-table"><thead><tr><th>Account</th><th>Requested plan</th><th>Current plan</th><th>Requested</th><th>Status</th><th>Action</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="empty"><div class="eyebrow">No plan requests</div><h3>No one has asked for a paid plan yet.</h3><p>Requests appear here when someone signs up for a paid plan or asks for an upgrade from their profile.</p></div>');

    root.querySelectorAll("[data-plan-act]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const id = btn.dataset.id;
        const act = btn.dataset.planAct;
        const r = requests.find(function (x) { return x.id === id; });
        if (!r) return;
        const plan = planInfo(r.plan);
        const ok = await UI.confirm({
          kicker: act === "approved" ? "Activate plan" : "Close request",
          title: act === "approved"
            ? "Activate " + (r.planName || r.plan) + " for " + (r.accountName || r.accountEmail) + "?"
            : "Mark this request as not activated?",
          body: act === "approved"
            ? "Only do this after you confirm the payment of " + (plan ? UI.priceText(plan) + " a month" : "the plan") + ". The plan applies right away and the artist gets an email."
            : "The account stays on its current plan and the artist gets an email. They can send a new request later.",
          confirmText: act === "approved" ? "Activate plan" : "Close request",
          danger: act !== "approved"
        });
        if (!ok) return;
        btn.disabled = true;
        const res = await SB.api("POST", "admin/plans/" + encodeURIComponent(id) + "/status", { status: act });
        if (!res.ok) { btn.disabled = false; UI.toast(res.error || "Could not update the plan request.", "error"); return; }
        UI.toast(act === "approved" ? "Plan activated. The artist was notified." : "Plan request closed.");
        await load();
      });
    });
  }

  async function load() {
    const res = await SB.api("GET", "admin/plans");
    if (!res.ok) {
      main.hidden = false;
      if (res.status === 403) { A.denied("admin-plans-root"); return; }
      root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load plan requests</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
      return;
    }
    requests = Array.isArray(res.requests) ? res.requests : [];
    render();
    main.hidden = false;
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel">' + UI.skeleton(4) + "</div>";
  await load();
})();
