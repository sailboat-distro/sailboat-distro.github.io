/* Sailboat — dashboard overview */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "overview" });

  const root = document.getElementById("dash-root");
  const main = document.getElementById("main");
  const rels = SB.listReleases(user.id);
  const sum = SB.accountSummary(user.id);
  const liveCount = rels.filter(r => r.status === "live").length;
  const reviewCount = rels.filter(r => r.status === "in_review").length;
  const draftCount = rels.filter(r => r.status === "draft").length;
  const changesCount = rels.filter(r => r.status === "changes_requested").length;
  const pendingPlans = (SB.planRequests() || []).filter(function (r) { return r.status === "pending"; });
  const planNotice = pendingPlans.length
    ? UI.note('Plan request pending: <strong>' + UI.esc(pendingPlans[0].planName) + '</strong>. The sailboat team activates it as soon as your payment is confirmed. <a class="link" href="profile/">See your plan and payment details</a>.', "Plan request", true)
    : "";
  const plan = SB.planFor(user);
  const facts = UI.planFacts(plan);
  const planPanel =
    '<div class="panel">' +
      '<div class="panel-head"><h2 class="panel-title">Your plan</h2><span class="mono-label">' + UI.esc(plan.name) + "</span></div>" +
      facts.rows.map(function (r) { return '<div class="side-stat"><span>' + UI.esc(r[0]) + "</span><strong>" + UI.esc(r[1]) + "</strong></div>"; }).join("") +
      (facts.perks.length ? '<p class="hint" style="margin-top:10px">Also included: ' + UI.esc(facts.perks.join(" · ")) + ".</p>" : "") +
      '<div class="side-stat"><span>Member since</span><strong>' + UI.fmtDate(user.createdAt) + "</strong></div>" +
      '<div class="side-actions"><a class="btn" href="profile/">Profile</a><a class="btn" href="' + UI.url("plans/") + '">Compare plans</a></div>' +
    "</div>";
  const payoutPanel =
    '<div class="panel">' +
      '<div class="panel-head"><h2 class="panel-title">Payouts</h2><span class="mono-label">' + UI.esc(plan.fasterPayouts ? CFG.fasterPayoutsNote : CFG.payoutSchedule) + "</span></div>" +
      '<div class="side-stat"><span>Method</span><strong>' + UI.esc(user.payoutMethod || "PayPal") + "</strong></div>" +
      '<div class="side-stat"><span>Available</span><strong>' + UI.money(sum.available) + "</strong></div>" +
      '<div class="side-stat"><span>Pending clearance</span><strong>' + UI.money(sum.pendingClearance) + "</strong></div>" +
      '<div class="side-actions"><a class="btn" href="payouts/">Payout settings</a></div>' +
    "</div>";

  // Monthly royalties summed across all releases from real staff reports
  const monthlyMap = {};
  rels.forEach(function (r) {
    SB.reportFor(r).monthly.forEach(function (m) {
      if (!monthlyMap[m.month]) monthlyMap[m.month] = { month: m.month, streams: 0, earnings: 0 };
      monthlyMap[m.month].streams += m.streams;
      monthlyMap[m.month].earnings += m.earnings;
    });
  });
  const monthly = Object.keys(monthlyMap).sort().map(function (k) {
    return { month: k, streams: monthlyMap[k].streams, earnings: SB.round2(monthlyMap[k].earnings) };
  });

  function stat(label, value, foot) {
    return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + "</div>" +
      (foot ? '<div class="stat-foot">' + foot + "</div>" : "") + "</div>";
  }

  let body = "";
  if (!rels.length) {
    body =
      '<div class="empty">' +
        '<div class="eyebrow">No releases yet</div>' +
        "<h3>Let's get your first release out.</h3>" +
        "<p>Create a release, add your audio and cover, pick your stores and submit it for review. It takes about three minutes.</p>" +
        '<a class="btn btn--red" href="new/">Create your first release</a>' +
        '<a class="btn" href="profile/">Complete your profile</a>' +
      "</div>" +
      '<div class="dash-cols">' +
        '<div class="stack">' +
          '<div class="panel">' +
            '<div class="panel-head"><h2 class="panel-title">Helpful tools</h2></div>' +
            '<div class="quick-list">' +
              '<a href="' + UI.url("tools/split-calculator/") + '">Plan royalties with the split calculator <span class="arrow">→</span></a>' +
              '<a href="' + UI.url("promo/") + '">Read the promo kit and playlist pitch guide <span class="arrow">→</span></a>' +
              '<a href="' + UI.url("plans/") + '">Compare plans and prices <span class="arrow">→</span></a>' +
            "</div>" +
          "</div>" +
          '<div class="panel">' +
            '<div class="panel-head"><h2 class="panel-title">How a release works</h2></div>' +
            '<div class="quick-list quick-list--plain">' +
              "<span>1. Name your tracks and add the artist name</span>" +
              "<span>2. Attach audio and cover art</span>" +
              "<span>3. Pick a release date and stores</span>" +
              "<span>4. Set royalty splits, check the details and submit</span>" +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="stack">' + planPanel + payoutPanel + "</div>" +
      "</div>";
  } else {
    body =
      '<div class="dash-cols">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Royalties by month</h2><span class="mono-label">' +
            (monthly.length ? "Last " + Math.min(monthly.length, 10) + " months" : "No reports yet") + "</span></div>" +
          UI.barChart(monthly, "Monthly royalty earnings") +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Quick actions</h2></div>' +
          '<div class="quick-list">' +
            '<a href="new/">Start a new release <span class="arrow">→</span></a>' +
            '<a href="releases/">Manage releases <span class="arrow">→</span></a>' +
            '<a href="royalties/">See royalties by store <span class="arrow">→</span></a>' +
            '<a href="links/">Copy a smart link <span class="arrow">→</span></a>' +
            '<a href="payouts/">Request a payout <span class="arrow">→</span></a>' +
            '<a href="' + UI.url("tools/split-calculator/") + '">Open the split calculator <span class="arrow">→</span></a>' +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="dash-cols">' +
        "<div>" +
          '<div class="block-title">Recent releases <a href="releases/">All releases →</a></div>' +
          '<div class="rel-list">' + rels.slice(0, 5).map(UI.releaseRow).join("") + "</div>" +
        "</div>" +
        '<div class="stack">' + planPanel + payoutPanel + "</div>" +
      "</div>";
  }

  root.innerHTML =
    '<div class="page-head">' +
      "<div><div class=\"eyebrow\">Dashboard</div><h1>Overview</h1>" +
      '<p class="page-sub">Welcome back, ' + UI.esc(user.name) + ". Here is how your catalog is doing.</p></div>" +
      '<div class="page-actions"><a class="btn btn--red" href="new/">+ New release</a><a class="btn" href="royalties/">View royalties</a></div>' +
    "</div>" +
    planNotice +
    (changesCount ? UI.note(changesCount + " release" + (changesCount === 1 ? " needs" : "s need") + " changes before it can go live. <a class=\"link\" href=\"releases/\">Open releases</a>.", "Changes requested") : "") +
    '<div class="stat-grid stat-grid--5">' +
      stat("Live releases", UI.num(liveCount), draftCount + " draft" + (draftCount === 1 ? "" : "s") + " · " + reviewCount + " in review") +
      stat("Releases in review", UI.num(reviewCount), "Checked by the sailboat team") +
      stat("Lifetime earnings", UI.money(sum.lifetimeEarnings), "From your monthly reports") +
      stat("Pending clearance", UI.money(sum.pendingClearance), sum.latestMonth ? "From " + sum.latestMonth + " reports" : "No reports yet") +
      stat("Available balance", UI.money(sum.available), "Ready to request") +
    "</div>" +
    body;

  main.hidden = false;

  const q = new URLSearchParams(location.search);
  if (q.get("welcome")) {
    UI.toast("Welcome to sailboat, " + user.name + ". Your account is ready.");
  }
  if (q.get("plan")) {
    const p = CFG.plans.find(function (x) { return x.id === q.get("plan"); });
    if (p) UI.toast("Plan request sent for " + p.name + ". Your account stays on Free until the team confirms your payment.");
  }
})();
