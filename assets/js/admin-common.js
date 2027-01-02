/* Sailboat — staff admin helpers shared by the admin pages. */
window.SBAdmin = (function () {
  "use strict";

  const STATUSES = ["draft", "in_review", "approved", "changes_requested", "live", "takedown"];
  const STATUS_LABELS = { draft: "Draft", in_review: "In review", approved: "Approved", changes_requested: "Changes requested", live: "Live", takedown: "Takedown", submitted: "Submitted", delivered: "Delivered", rejected: "Rejected" };
  const STORE_STATUSES = ["pending", "delivered", "failed"];
  const STORE_LABELS = { pending: "Pending", delivered: "Delivered", failed: "Failed" };

  function statusPill(s) {
    return '<span class="pill pill--' + UI.esc(s) + '">' + UI.esc(STATUS_LABELS[s] || s) + "</span>";
  }
  function storePill(s) {
    return '<span class="pill pill--store-' + UI.esc(s) + '">' + UI.esc(STORE_LABELS[s] || s) + "</span>";
  }
  function fmtDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    return UI.fmtDate(iso) + ", " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function planName(id) {
    const p = (window.SAILBOAT.plans || []).find(function (x) { return x.id === id; });
    return p ? p.name : (id || "—");
  }
  function renderNav(active) {
    const host = document.getElementById("admin-nav");
    if (!host) return;
    const items = [["releases", "Releases", "admin/"], ["email", "Email", "admin/email/"], ["promo", "Promo", "admin/promo/"], ["payouts", "Payouts", "admin/payouts/"], ["earnings", "Earnings", "admin/earnings/"], ["plans", "Plans", "admin/plans/"], ["accounts", "Accounts", "admin/accounts/"]];
    host.innerHTML = '<div class="dash-nav"><div class="container"><nav class="dash-nav-inner" aria-label="Admin">' +
      items.map(function (i) {
        return '<a href="' + UI.url(i[2]) + '"' + (active === i[0] ? ' class="is-active" aria-current="page"' : "") + ">" + i[1] + "</a>";
      }).join("") + "</nav></div></div>";
  }
  function denied(rootId) {
    const root = document.getElementById(rootId || "admin-root");
    const main = document.getElementById("main");
    if (root) {
      root.innerHTML =
        '<div class="empty" style="margin-top:24px">' +
          '<div class="eyebrow">Staff only</div>' +
          "<h3>You do not have access to the admin area.</h3>" +
          "<p>Only staff accounts can open this page. Go back to your dashboard.</p>" +
          '<a class="btn btn--ink" href="' + UI.url("dashboard/") + '">Back to dashboard</a>' +
        "</div>";
    }
    if (main) main.hidden = false;
  }
  // Loads the session, builds the admin shell, and blocks accounts that are not staff.
  async function start(active, rootId) {
    await SB.init();
    const user = SB.requireAuth();
    if (!user) return null;
    UI.init({ active: "admin" });
    if (!user.isStaff) {
      const host = document.getElementById("admin-nav");
      if (host) host.innerHTML = "";
      denied(rootId);
      return null;
    }
    renderNav(active);
    moveNavIndicator();
    return user;
  }

  // Sliding highlight behind the active admin nav link.
  function moveNavIndicator() {
    if (window.UI && UI.moveNavIndicator) UI.moveNavIndicator(document.querySelector("#admin-nav .dash-nav-inner"));
  }
  window.addEventListener("resize", moveNavIndicator);

  return { STATUSES: STATUSES, STATUS_LABELS: STATUS_LABELS, STORE_STATUSES: STORE_STATUSES, STORE_LABELS: STORE_LABELS, statusPill: statusPill, storePill: storePill, fmtDateTime: fmtDateTime, planName: planName, start: start, denied: denied };
})();
