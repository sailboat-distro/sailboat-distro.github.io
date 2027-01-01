/* Sailboat — royalties overview */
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
  const relsWithData = allRels.filter(function (r) { return r.status === "live" || r.status === "taken_down"; });
  let scope = "all";

  function stat(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + "</div>" +
      (foot ? '<div class="stat-foot">' + foot + "</div>" : "") + "</div>";
  }

  function render() {
    const scoped = scope === "all" ? relsWithData : relsWithData.filter(function (r) { return r.id === scope; });

    // Aggregate
    const storeMap = {};
    const monthMap = {};
    let totalStreams = 0, totalEarnings = 0, pending = 0;
    scoped.forEach(function (r) {
      const rep = SB.reportFor(r);
      totalStreams += rep.totalStreams;
      totalEarnings += rep.totalEarnings;
      rep.byStore.forEach(function (s) {
        if (!storeMap[s.store]) storeMap[s.store] = { store: s.store, kind: s.kind, streams: 0, earnings: 0 };
        storeMap[s.store].streams += s.streams;
        storeMap[s.store].earnings += s.earnings;
      });
      rep.monthly.forEach(function (m) {
        if (!monthMap[m.month]) monthMap[m.month] = { month: m.month, streams: 0, earnings: 0 };
        monthMap[m.month].streams += m.streams;
        monthMap[m.month].earnings += m.earnings;
        if (r.status === "live" && m.month === SB.MONTH_END) pending += m.earnings;
      });
    });
    totalEarnings = SB.round2(totalEarnings);
    pending = SB.round2(pending);
    const byStore = Object.keys(storeMap).map(function (k) {
      return { store: storeMap[k].store, kind: storeMap[k].kind, streams: storeMap[k].streams, earnings: SB.round2(storeMap[k].earnings) };
    }).sort(function (a, b) { return b.earnings - a.earnings; });
    const monthly = Object.keys(monthMap).sort().map(function (k) {
      return { month: k, streams: monthMap[k].streams, earnings: SB.round2(monthMap[k].earnings) };
    });
    const per1k = totalStreams ? (totalEarnings / totalStreams) * 1000 : 0;

    // Store table
    let storeTable = "";
    if (!byStore.length) {
      storeTable = '<div class="empty"><div class="eyebrow">No store data yet</div><h3>No store royalties in this view.</h3><p>Live releases show earnings by store after the first report. Releases outside the demo data start with zero until their first reporting month closes.</p></div>';
    } else {
      const maxEarn = Math.max.apply(null, byStore.map(function (s) { return s.earnings; }).concat([0.01]));
      const rows = byStore.map(function (s) {
        const pct = totalEarnings ? (s.earnings / totalEarnings) * 100 : 0;
        const barW = Math.max(2, Math.round((s.earnings / maxEarn) * 100));
        const per = s.streams ? ((s.earnings / s.streams) * 1000).toFixed(2) : "—";
        return "<tr>" +
          "<td><strong>" + UI.esc(s.store) + "</strong></td>" +
          '<td class="muted">' + UI.esc(s.kind || "Store") + "</td>" +
          '<td class="num">' + UI.num(s.streams) + "</td>" +
          '<td class="num"><strong>' + UI.money(s.earnings) + "</strong></td>" +
          '<td><div style="display:flex;align-items:center;gap:8px"><span class="share share--red" style="flex:1"><span style="width:' + barW + '%"></span></span>' +
            '<span class="mono" style="font-size:11px;white-space:nowrap">' + pct.toFixed(1) + "%</span></div></td>" +
          '<td class="num">' + (per === "—" ? per : "$" + per) + "</td>" +
        "</tr>";
      }).join("");
      storeTable =
        '<div class="table-wrap"><table class="table">' +
          '<thead><tr><th scope="col">Store</th><th scope="col">Type</th><th scope="col" class="num">Streams</th><th scope="col" class="num">Earnings</th><th scope="col">Share of earnings</th><th scope="col" class="num">Per 1,000 streams</th></tr></thead>' +
          "<tbody>" + rows + "</tbody>" +
        "</table></div>";
    }

    // Release table
    let relTable = "";
    if (!scoped.length) {
      relTable = '<div class="empty"><div class="eyebrow">Nothing to report</div><h3>No reported releases yet.</h3><p>When a release is live and its first report closes, it shows up here with streams and earnings.</p><a class="btn btn--red" href="../new/">Create a release</a></div>';
    } else {
      const ordered = scoped.slice().sort(function (a, b) {
        return SB.reportFor(b).totalEarnings - SB.reportFor(a).totalEarnings;
      });
      const rows = ordered.map(function (r) {
        const rep = SB.reportFor(r);
        const last = rep.monthly.filter(function (m) { return m.month === SB.MONTH_END; })[0];
        const per = rep.totalStreams ? ((rep.totalEarnings / rep.totalStreams) * 1000).toFixed(2) : "—";
        return "<tr>" +
          '<td><a class="link" href="../release/?id=' + encodeURIComponent(r.id) + '">' + UI.esc(r.title) + "</a>" +
            '<div class="mono-label" style="margin-top:4px">' + UI.esc(r.artist) + " · " + UI.fmtDate(r.releaseDate) + "</div></td>" +
          "<td>" + UI.statusPill(r.status) + "</td>" +
          '<td class="num">' + (rep.awaiting ? "Pending" : UI.num(rep.totalStreams)) + "</td>" +
          '<td class="num"><strong>' + (rep.awaiting ? "Pending" : UI.money(rep.totalEarnings)) + "</strong></td>" +
          '<td class="num">' + (last ? UI.money(last.earnings) : "—") + "</td>" +
          '<td class="num">' + (per === "—" ? per : "$" + per) + "</td>" +
        "</tr>";
      }).join("");
      relTable =
        '<div class="table-wrap"><table class="table">' +
          '<thead><tr><th scope="col">Release</th><th scope="col">Status</th><th scope="col" class="num">Streams</th><th scope="col" class="num">Earnings</th><th scope="col" class="num">Last month</th><th scope="col" class="num">Per 1,000</th></tr></thead>' +
          "<tbody>" + rows + "</tbody>" +
        "</table></div>";
    }

    const options = ['<option value="all"' + (scope === "all" ? " selected" : "") + ">All releases with reports (" + relsWithData.length + ")</option>"]
      .concat(relsWithData.map(function (r) {
        return '<option value="' + UI.esc(r.id) + '"' + (scope === r.id ? " selected" : "") + ">" + UI.esc(r.title) + " — " + (UI.STATUS[r.status] || r.status) + "</option>";
      })).join("");

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Royalties</div><h1>Royalties</h1>' +
        '<p class="page-sub">Streams and earnings by store, by release and by month. Every number here is sample data for the demo.</p></div>' +
        '<div class="page-actions"><a class="btn" href="payouts/">Go to payouts</a></div>' +
      "</div>" +
      UI.demoNotice("Sample royalty data: streams are demo values and store payout rates are placeholders set in <code>assets/js/config.js</code>. Real reports arrive after delivery.") +
      '<div class="stat-grid">' +
        stat("Total streams", UI.num(totalStreams), scoped.length + " release" + (scoped.length === 1 ? "" : "s") + " in view") +
        stat("Total earnings", UI.money(totalEarnings), "Before payout requests") +
        stat("Average per 1,000 streams", totalStreams ? UI.money(per1k) : "—", "Blended across stores") +
        stat("Pending clearance", UI.money(pending), "This month, not yet payable") +
      "</div>" +
      '<div class="dash-cols">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Earnings by month</h2><span class="mono-label">' + (monthly.length ? monthly.length + " month" + (monthly.length === 1 ? "" : "s") : "No reports") + "</span></div>" +
          UI.barChart(monthly, "Monthly royalty earnings") +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Filter by release</h2></div>' +
          '<div class="field"><label class="label" for="roy-scope">Release</label><select class="select" id="roy-scope">' + options + "</select></div>" +
          '<p class="hint" style="margin-top:12px">Pick one release to see its own stores and months. Taken-down releases keep the royalties they earned before takedown.</p>' +
        "</div>" +
      "</div>" +
      '<div class="block-title">Earnings by store</div>' + storeTable +
      '<div class="block-title">Earnings by release</div>' + relTable +
      '<p class="section-foot">Stores such as Shazam, Pandora and iHeartRadio are delivery targets in this demo and show no royalty data. Taken-down releases stop earning from the month they are removed.</p>';

    const sel = document.getElementById("roy-scope");
    if (sel) sel.addEventListener("change", function () { scope = sel.value; render(); });
  }

  render();
  main.hidden = false;
})();
