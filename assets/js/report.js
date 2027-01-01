/* Sailboat — sample royalty report maths shared by the browser and the server.
 * Numbers are demo values built from the seeded release stream counts, the
 * store weights and rates in assets/js/config.js, and the fixed demo month.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.SailboatReport = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const MONTH_END = "2026-12"; // last reporting month in the demo data

  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function pad(n, len) { return String(n).padStart(len, "0"); }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function prevMonth(ym) {
    let p = ym.split("-").map(Number);
    p[1] -= 1;
    if (p[1] < 1) { p[1] = 12; p[0] -= 1; }
    return p[0] + "-" + pad(p[1], 2);
  }
  function monthList(start, end) {
    const out = [];
    let p = start.split("-").map(Number);
    const e = end.split("-").map(Number);
    let guard = 0;
    while ((p[0] < e[0] || (p[0] === e[0] && p[1] <= e[1])) && guard < 240) {
      out.push(p[0] + "-" + pad(p[1], 2));
      p[1] += 1;
      if (p[1] > 12) { p[1] = 1; p[0] += 1; }
      guard++;
    }
    return out;
  }

  const reportCache = new Map();

  /* Sample royalty report for one release. Deterministic for the demo data.
   * Releases without demoStreams show no reports yet (awaiting). */
  function reportFor(rel, CFG) {
    const empty = { awaiting: !!(rel && rel.status === "live"), totalStreams: 0, totalEarnings: 0, byStore: [], monthly: [] };
    if (!rel || !rel.demoStreams || (rel.status !== "live" && rel.status !== "taken_down")) return empty;
    const cacheKey = [rel.id, rel.status, rel.demoStreams, rel.releaseDate, rel.takenDownAt || "", (rel.stores || []).join(",")].join("|");
    if (reportCache.has(cacheKey)) return reportCache.get(cacheKey);

    let end = MONTH_END;
    if (rel.status === "taken_down" && rel.takenDownAt) end = prevMonth(rel.takenDownAt.slice(0, 7));
    const start = rel.releaseDate.slice(0, 7);
    let months = monthList(start, end);
    if (!months.length) months = [start];

    const stores = CFG.stores.filter(function (s) { return (rel.stores || []).includes(s.name) && s.weight > 0 && s.rate > 0; });
    const wSum = stores.reduce(function (a, s) { return a + s.weight; }, 0) || 1;
    const byStore = stores.map(function (s) {
      const streams = Math.round(rel.demoStreams * (s.weight / wSum));
      const variance = 0.9 + (hash(rel.id + "|" + s.name) % 19) / 100;
      return { store: s.name, kind: s.kind, streams: streams, earnings: round2(streams * s.rate * variance) };
    }).sort(function (a, b) { return b.earnings - a.earnings; });

    const totalStreams = byStore.reduce(function (a, s) { return a + s.streams; }, 0);
    const totalEarnings = round2(byStore.reduce(function (a, s) { return a + s.earnings; }, 0));

    const n = months.length;
    const weights = months.map(function (_, i) { return 1 / Math.pow(i + 1, 0.72); });
    const wTot = weights.reduce(function (a, b) { return a + b; }, 0);
    let allocS = 0, allocE = 0;
    const monthly = months.map(function (ym, i) {
      if (i === n - 1) return { month: ym, streams: totalStreams - allocS, earnings: round2(totalEarnings - allocE) };
      const streams = Math.round(totalStreams * weights[i] / wTot);
      const earnings = round2(totalEarnings * weights[i] / wTot);
      allocS += streams; allocE += earnings;
      return { month: ym, streams: streams, earnings: earnings };
    });

    const rep = { awaiting: false, totalStreams: totalStreams, totalEarnings: totalEarnings, byStore: byStore, monthly: monthly };
    reportCache.set(cacheKey, rep);
    return rep;
  }

  /* Account totals from a user's releases and payouts. Used by the browser
   * (dashboard, payouts page) and by the server (payout validation). */
  function summarize(rels, payouts, CFG) {
    const live = (rels || []).filter(function (r) { return r.status === "live" || r.status === "taken_down"; });
    let lifetime = 0, pending = 0, totalStreams = 0;
    live.forEach(function (r) {
      const rep = reportFor(r, CFG);
      lifetime += rep.totalEarnings;
      totalStreams += rep.totalStreams;
      if (r.status === "live") {
        const last = rep.monthly.find(function (m) { return m.month === MONTH_END; });
        if (last) pending += last.earnings;
      }
    });
    lifetime = round2(lifetime);
    pending = round2(pending);
    const list = payouts || [];
    const requested = round2(list.reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0));
    const paidToDate = round2(list.filter(function (p) { return p.status === "paid"; }).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0));
    const available = Math.max(0, round2(lifetime - pending - requested));
    return {
      lifetimeEarnings: lifetime,
      totalStreams: totalStreams,
      pendingClearance: pending,
      available: available,
      requested: requested,
      paidToDate: paidToDate
    };
  }

  return { MONTH_END: MONTH_END, round2: round2, reportFor: reportFor, summarize: summarize };
});
