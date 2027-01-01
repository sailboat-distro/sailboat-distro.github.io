/* Sailboat — royalty report maths.
 * Every number comes from real monthly earnings rows that staff enter for a
 * release (table release_earnings). A release with no rows shows no earnings
 * yet. There are no sample or placeholder values.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.SailboatReport = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const MONTH_END = new Date().toISOString().slice(0, 7);

  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function rowsFor(rel, earnings) {
    return (earnings || []).filter(function (e) { return e && e.releaseId === rel.id; });
  }

  /* Report for one release from its real earnings rows.
   * monthly: [{ month, earnings, streams: null }], byStore stays empty until a
   * store-level report import is connected. */
  function reportFor(rel, earnings) {
    const empty = { awaiting: !!(rel && rel.status === "live"), totalStreams: 0, totalEarnings: 0, byStore: [], monthly: [] };
    if (!rel) return empty;
    const rows = rowsFor(rel, earnings).slice().sort(function (a, b) { return String(a.month).localeCompare(String(b.month)); });
    if (!rows.length) return empty;
    const monthly = rows.map(function (r) { return { month: r.month, earnings: round2(Number(r.amount) || 0), streams: 0 }; });
    const totalEarnings = round2(monthly.reduce(function (a, m) { return a + m.earnings; }, 0));
    return { awaiting: false, totalStreams: 0, totalEarnings: totalEarnings, byStore: [], monthly: monthly };
  }

  /* Account totals from a user's releases, real earnings rows and payouts. */
  function summarize(rels, payouts, earnings) {
    const ids = {};
    (rels || []).forEach(function (r) { ids[r.id] = true; });
    const live = (rels || []).filter(function (r) { return r.status === "live" || r.status === "taken_down"; });
    const byRel = {};
    (earnings || []).forEach(function (e) {
      if (!e || !ids[e.releaseId]) return;
      if (!byRel[e.releaseId]) byRel[e.releaseId] = [];
      byRel[e.releaseId].push(e);
    });
    const allRows = [];
    (rels || []).forEach(function (r) {
      (byRel[r.id] || []).forEach(function (e) { allRows.push({ month: e.month, amount: Number(e.amount) || 0, live: r.status === "live" }); });
    });
    const lifetime = round2(allRows.reduce(function (a, e) { return a + e.amount; }, 0));
    const latestMonth = allRows.map(function (e) { return e.month; }).sort().pop() || "";
    const pending = round2(allRows.filter(function (e) { return e.month === latestMonth && e.live; }).reduce(function (a, e) { return a + e.amount; }, 0));
    const list = payouts || [];
    const requested = round2(list.reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0));
    const paidToDate = round2(list.filter(function (p) { return p.status === "paid"; }).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0));
    const available = Math.max(0, round2(lifetime - pending - requested));
    return {
      lifetimeEarnings: lifetime,
      totalStreams: 0,
      pendingClearance: pending,
      latestMonth: latestMonth,
      available: available,
      requested: requested,
      paidToDate: paidToDate
    };
  }

  return { MONTH_END: MONTH_END, round2: round2, reportFor: reportFor, summarize: summarize };
});
