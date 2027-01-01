/* Sailboat — admin: accounts */
(async function () {
  "use strict";
  const A = window.SBAdmin;
  const user = await A.start("accounts", "admin-accounts-root");
  if (!user) return;

  const root = document.getElementById("admin-accounts-root");
  const main = document.getElementById("main");
  let accounts = [];

  function render() {
    const staffCount = accounts.filter(function (a) { return a.isStaff; }).length;
    const rows = accounts.map(function (a) {
      const self = a.id === user.id;
      return "<tr>" +
        '<td><span class="cell-main">' + UI.esc(a.name || "—") + (self ? ' <span class="muted">(you)</span>' : "") + '</span><span class="cell-sub">' + UI.esc(a.email || "") + "</span></td>" +
        "<td>" + UI.esc(A.planName(a.plan)) + "</td>" +
        "<td>" + UI.esc(String(a.artistCount)) + "</td>" +
        "<td>" + UI.esc(String(a.releaseCount)) + "</td>" +
        "<td>" + (a.joinedAt ? UI.fmtDate(a.joinedAt) : "—") + "</td>" +
        '<td><label class="admin-staff-toggle"><input type="checkbox" data-staff="' + UI.esc(a.id) + '"' + (a.isStaff ? " checked" : "") + (self ? " disabled" : "") + ' aria-label="Staff access for ' + UI.esc(a.name || a.email) + '"><span>' + (a.isStaff ? "Staff" : "Not staff") + "</span></label></td>" +
      "</tr>";
    }).join("");

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Accounts</h1>' +
        '<p class="page-sub">' + accounts.length + (accounts.length === 1 ? " account" : " accounts") + " · " + staffCount + " staff. Staff accounts can open the admin area and change release status, store delivery and notes.</p></div>" +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/plans/") + '">Plan requests</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      (accounts.length
        ? '<div class="table-wrap"><table class="table admin-table"><thead><tr><th>Account</th><th>Plan</th><th>Artists</th><th>Releases</th><th>Joined</th><th>Staff access</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="empty"><div class="eyebrow">No accounts yet</div><h3>There are no accounts to show.</h3><p>New accounts appear here as soon as someone signs up.</p></div>') +
      '<p class="hint" style="margin-top:14px">You cannot remove your own staff access. Ask another staff member, or run <code class="mono">UPDATE users SET is_staff = false WHERE email = \'...\';</code> in the database.</p>';

    root.querySelectorAll("input[data-staff]").forEach(function (box) {
      box.addEventListener("change", async function () {
        const id = box.dataset.staff;
        const want = box.checked;
        box.disabled = true;
        const res = await SB.api("POST", "admin/accounts/" + encodeURIComponent(id) + "/staff", { isStaff: want });
        if (!res.ok) {
          box.checked = !want;
          box.disabled = false;
          UI.toast(res.error || "Could not change staff access.", "error");
          return;
        }
        const acc = accounts.find(function (a) { return a.id === id; });
        if (acc) acc.isStaff = !!res.account.isStaff;
        UI.toast((acc ? acc.name : "Account") + (want ? " is now staff." : " is no longer staff."));
        render();
      });
    });
  }

  async function load() {
    const res = await SB.api("GET", "admin/accounts");
    if (!res.ok) {
      main.hidden = false;
      if (res.status === 403) { A.denied("admin-accounts-root"); return; }
      root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load accounts</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
      return;
    }
    accounts = Array.isArray(res.accounts) ? res.accounts : [];
    render();
    main.hidden = false;
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel">' + UI.skeleton(4) + "</div>";
  await load();
})();
