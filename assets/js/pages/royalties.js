/* Sailboat — royalties overview (from real monthly earnings reports entered by staff) */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "royalties" });

  const root = document.getElementById("royalties-root");
  const main = document.getElementById("main");
  const allRels = SB.listReleases(user.id);
  let scope = "all";

  function stat(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + "</div>" +
      (foot ? '<div class="stat-foot">' + foot + "</div>" : "") + "</div>";
  }

  function render() {
    const scoped = scope === "all" ? allRels : allRels.filter(function (r) { return r.id === scope; });

    const monthMap = {};
    let totalEarnings = 0;
    scoped.forEach(function (r) {
      const rep = SB.reportFor(r);
      totalEarnings += rep.totalEarnings;
      rep.monthly.forEach(function (m) {
        if (!monthMap[m.month]) monthMap[m.month] = { month: m.month, earnings: 0, streams: 0 };
        monthMap[m.month].earnings += m.earnings;
      });
    });
    totalEarnings = SB.round2(totalEarnings);
    const monthly = Object.keys(monthMap).sort().map(function (k) {
      return { month: k, streams: 0, earnings: SB.round2(monthMap[k].earnings) };
    });
    const sum = SB.accountSummary(user.id);
    const latest = monthly.length ? monthly[monthly.length - 1] : null;
    const reported = scoped.filter(function (r) { return SB.reportFor(r).monthly.length > 0; }).length;

    let relTable = "";
    if (!scoped.length) {
      relTable = '<div class="empty"><div class="eyebrow">Nothing to report</div><h3>No releases yet.</h3><p>Create a release and submit it for review. Its monthly reports show up here after the team enters them.</p><a class="btn btn--red" href="../new/">Create a release</a></div>';
    } else {
      const ordered = scoped.slice().sort(function (a, b) {
        return SB.reportFor(b).totalEarnings - SB.reportFor(a).totalEarnings;
      });
      const rows = ordered.map(function (r) {
        const rep = SB.reportFor(r);
        const last = rep.monthly.length ? rep.monthly[rep.monthly.length - 1] : null;
        return "<tr>" +
          '<td><a class="link" href="../release/?id=' + encodeURIComponent(r.id) + '">' + UI.esc(r.title) + "</a>" +
            '<div class="mono-label" style="margin-top:4px">' + UI.esc(r.artist) + " · " + UI.fmtDate(r.releaseDate) + "</div></td>" +
          "<td>" + UI.statusPill(r.status) + "</td>" +
          '<td class="num">' + rep.monthly.length + "</td>" +
          '<td class="num"><strong>' + UI.money(rep.totalEarnings) + "</strong></td>" +
          '<td class="num">' + (last ? UI.esc(UI.monthLong(last.month)) + " · " + UI.money(last.earnings) : "—") + "</td>" +
        "</tr>";
      }).join("");
      relTable =
        '<div class="table-wrap"><table class="table">' +
          '<thead><tr><th scope="col">Release</th><th scope="col">Status</th><th scope="col" class="num">Reports</th><th scope="col" class="num">Earnings</th><th scope="col" class="num">Last report</th></tr></thead>' +
          "<tbody>" + rows + "</tbody>" +
        "</table></div>";
    }

    const options = ['<option value="all"' + (scope === "all" ? " selected" : "") + ">All releases (" + allRels.length + ")</option>"]
      .concat(allRels.map(function (r) {
        return '<option value="' + UI.esc(r.id) + '"' + (scope === r.id ? " selected" : "") + ">" + UI.esc(r.title) + " — " + (UI.STATUS[r.status] || r.status) + "</option>";
      })).join("");

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Royalties</div><h1>Royalties</h1>' +
        '<p class="page-sub">Earnings by release and by month. Every number comes from the monthly reports the sailboat team enters for your releases.</p></div>' +
        '<div class="page-actions"><a class="btn" href="payouts/">Go to payouts</a></div>' +
      "</div>" +
      '<div class="stat-grid">' +
        stat("Total earnings", UI.money(totalEarnings), "Before payout requests") +
        stat("Monthly reports", UI.num(scoped.reduce(function (a, r) { return a + SB.reportFor(r).monthly.length; }, 0)), reported + " release" + (reported === 1 ? "" : "s") + " with reports") +
        stat("Latest month", latest ? UI.money(latest.earnings) : "—", latest ? UI.monthLong(latest.month) : "No reports yet") +
        stat("Pending clearance", UI.money(sum.pendingClearance), "Latest month, not yet payable") +
      "</div>" +
      '<div class="dash-cols">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Earnings by month</h2><span class="mono-label">' + (monthly.length ? monthly.length + " month" + (monthly.length === 1 ? "" : "s") : "No reports") + "</span></div>" +
          UI.barChart(monthly, "Monthly royalty earnings") +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Filter by release</h2></div>' +
          '<div class="field"><label class="label" for="roy-scope">Release</label><select class="select" id="roy-scope">' + options + "</select></div>" +
          '<p class="hint" style="margin-top:12px">Pick one release to see its own months. Taken-down releases keep the earnings reported before takedown.</p>' +
        "</div>" +
      "</div>" +
      '<div class="block-title">Earnings by release</div>' + relTable +
      '<p class="section-foot">Store-level reports (streams by store) are not connected yet. Staff enter one total per release and month. Monthly reports arrive after delivery; takedown stops new reports.</p>';

    const sel = document.getElementById("roy-scope");
    if (sel) sel.addEventListener("change", function () { scope = sel.value; render(); });
  }

  render();
  main.hidden = false;
})();
