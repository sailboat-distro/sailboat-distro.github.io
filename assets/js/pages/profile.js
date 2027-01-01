/* Sailboat — profile & account */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  let user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "profile" });

  const root = document.getElementById("profile-root");
  const main = document.getElementById("main");
  let payments = [];
  let billingMeta = { links: {}, autoConfirm: true };
  const firstBilling = await SB.loadBilling();
  if (firstBilling && firstBilling.ok) {
    payments = SB.listPayments();
    billingMeta = { links: firstBilling.links || {}, autoConfirm: firstBilling.autoConfirm !== false };
  }

  function payStatusPill(status) {
    const cls = { paid: "pill--paid", pending: "pill--processing", canceled: "pill--draft" };
    const txt = { paid: "Paid", pending: "Pending", canceled: "Canceled" };
    return '<span class="pill ' + (cls[status] || "pill--draft") + '">' + (txt[status] || UI.esc(status)) + "</span>";
  }

  function billingHtml() {
    const options = CFG.plans.map(function (p) {
      return '<option value="' + UI.esc(p.id) + '"' + (p.id === user.plan ? " selected" : "") + ">" + UI.esc(p.name) + " — " + UI.priceText(p) + (p.price > 0 ? " / mo" : "") + "</option>";
    }).join("");
    const hasLinks = Object.keys(billingMeta.links || {}).some(function (k) { return billingMeta.links[k]; });
    const rows = payments.length
      ? '<div class="split-list">' + payments.map(function (p) {
          const plan = CFG.plans.find(function (x) { return x.id === p.plan; });
          const paid = p.status === "paid";
          const meta = UI.fmtDate(p.createdAt) + " · " + UI.money(p.amount) + " · " + (p.provider === "demo" ? "Demo checkout" : UI.esc(p.provider)) + (paid && p.paidAt ? " · paid " + UI.fmtDate(p.paidAt) : "");
          return '<div class="split-item">' +
            '<div><div class="n">' + UI.esc(plan ? plan.name : p.plan) + " " + payStatusPill(p.status) + '</div><div class="r">' + meta + "</div></div>" +
            '<div class="p">' + UI.money(p.amount) + "</div>" +
            (p.status === "pending"
              ? '<div class="side-actions" style="grid-column:1/-1;margin-top:0"><button type="button" class="btn btn--ink" data-pay="confirm" data-id="' + UI.esc(p.id) + '">Mark as paid</button><button type="button" class="btn" data-pay="cancel" data-id="' + UI.esc(p.id) + '">Cancel</button></div>'
              : "") +
          "</div>";
        }).join("") + "</div>"
      : '<p class="hint">No payments yet.</p>';
    return '<div class="panel" id="billing-panel">' +
      '<div class="panel-head"><h2 class="panel-title">Plan &amp; billing</h2><span class="mono-label">' + (hasLinks ? "Payment links" : "Demo checkout") + "</span></div>" +
      '<p class="subtle" style="margin-bottom:14px">' + (hasLinks
        ? "Paid plans open your payment link. After you pay, press “Mark as paid” if auto-confirm is on, or wait for your provider to confirm."
        : "Demo checkout is on. Pick a paid plan to record a pending payment, then press “Mark as paid” to switch the plan. Add your payment links in <code>assets/js/config.js</code> to charge real payments.") + "</p>" +
      '<div class="field"><label class="label" for="billing-plan">Choose a plan</label><select class="select" id="billing-plan">' + options + "</select></div>" +
      '<p class="error" id="billing-error" role="alert"></p>' +
      '<div class="form-actions"><button type="button" class="btn btn--red" id="billing-go">Continue</button><button type="button" class="btn" id="billing-free"' + (user.plan === "free" ? " disabled" : "") + '>Switch to Free</button></div>' +
      '<div class="panel-head" style="margin-top:18px"><h2 class="panel-title" style="font-size:1.05rem">Payments</h2></div>' +
      rows +
    "</div>";
  }

  function render() {
    const plan = SB.planFor(user);
    const facts = UI.planFacts(plan);
    const email = user.payoutEmail || user.email;

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Account</div><h1>Profile</h1>' +
        '<p class="page-sub">Your artist details and payout settings. Everything here is saved to your Sailboat account.</p></div>' +
      "</div>" +
      UI.demoNotice("Demo account: your details, hashed password and payout settings are stored in the Sailboat demo database. Do not use a real password.") +
      '<div class="dash-cols dash-cols--even">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Artist profile</h2></div>' +
          '<form id="profile-form" class="form-grid" novalidate>' +
            '<div class="field"><label class="label" for="pr-name">Artist or label name</label><input class="input" id="pr-name" type="text" maxlength="80" value="' + UI.esc(user.name) + '" required></div>' +
            '<div class="field"><label class="label" for="pr-legal">Legal name <span class="opt">For payouts</span></label><input class="input" id="pr-legal" type="text" maxlength="80" value="' + UI.esc(user.legalName || "") + '" placeholder="Name on your payout account"></div>' +
            '<div class="field"><label class="label" for="pr-email">Login email</label><input class="input" id="pr-email" type="email" value="' + UI.esc(user.email) + '" required></div>' +
            '<div class="field"><label class="label" for="pr-country">Country</label><select class="select" id="pr-country">' +
              CFG.countries.map(function (c) { return '<option value="' + UI.esc(c) + '"' + (c === user.country ? " selected" : "") + ">" + UI.esc(c) + "</option>"; }).join("") +
            "</select></div>" +
            '<div class="field"><label class="label" for="pr-method">Payout method</label><select class="select" id="pr-method">' +
              CFG.payoutMethods.map(function (m) { return '<option value="' + UI.esc(m) + '"' + (m === (user.payoutMethod || "PayPal") ? " selected" : "") + ">" + UI.esc(m) + "</option>"; }).join("") +
            "</select></div>" +
            '<div class="field"><label class="label" for="pr-payout-email">Payout email</label><input class="input" id="pr-payout-email" type="email" value="' + UI.esc(email) + '"></div>' +
            '<div class="field span-2"><label class="label" for="pr-payout-details">Bank details <span class="opt">For bank transfer</span></label><input class="input" id="pr-payout-details" type="text" maxlength="500" value="' + UI.esc(user.payoutDetails || "") + '" placeholder="Account name, IBAN or account number, bank name"><p class="hint">Only needed when your payout method is a bank transfer. Used for your payout request.</p></div>' +
            '<div class="field span-2"><label class="label" for="pr-bio">Short bio <span class="opt">Optional</span></label><textarea class="textarea" id="pr-bio" maxlength="400" placeholder="A sentence or two about you or your label.">' + UI.esc(user.bio || "") + "</textarea></div>" +
            '<p class="error span-2" id="pr-error" role="alert"></p>' +
            '<div class="form-actions span-2"><button type="submit" class="btn btn--red">Save changes</button><span class="hint">Changes apply right away.</span></div>' +
          "</form>" +
        "</div>" +
        '<div class="stack">' +
          '<div class="panel">' +
            '<div class="panel-head"><h2 class="panel-title">Your plan</h2><span class="mono-label">' + UI.esc(plan.name) + "</span></div>" +
            facts.rows.map(function (r) { return '<div class="side-stat"><span>' + UI.esc(r[0]) + "</span><strong>" + UI.esc(r[1]) + "</strong></div>"; }).join("") +
            (facts.perks.length ? '<p class="hint" style="margin-top:10px">Also included: ' + UI.esc(facts.perks.join(" · ")) + ".</p>" : "") +
            '<div class="side-stat"><span>Member since</span><strong>' + UI.fmtDate(user.createdAt) + "</strong></div>" +
            '<div class="side-actions"><a class="btn" href="' + UI.url("plans/") + '">Compare plans</a><a class="btn" href="' + UI.url("signup/") + '">New account</a></div>' +
            '<p class="hint" style="margin-top:12px">Change plans and see payments in Plan &amp; billing below.</p>' +
          "</div>" +
          billingHtml() +
          '<div class="panel">' +
            '<div class="panel-head"><h2 class="panel-title">Session</h2></div>' +
            '<p class="subtle" style="margin-bottom:14px">Logged in as <strong>' + UI.esc(user.email) + "</strong>. Your session is kept in a secure cookie on this device.</p>" +
            '<div class="side-actions"><button type="button" class="btn" id="logout-btn">Log out</button></div>' +
          "</div>" +
        "</div>" +
      "</div>";

    bind();
    main.hidden = false;
  }

  function bind() {
    const form = document.getElementById("profile-form");
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      const err = document.getElementById("pr-error");
      err.textContent = "";
      const name = document.getElementById("pr-name").value.trim();
      const legalName = document.getElementById("pr-legal").value.trim();
      const email = document.getElementById("pr-email").value.trim();
      const country = document.getElementById("pr-country").value;
      const payoutMethod = document.getElementById("pr-method").value;
      const payoutEmail = document.getElementById("pr-payout-email").value.trim();
      const payoutDetails = document.getElementById("pr-payout-details").value.trim();
      const bio = document.getElementById("pr-bio").value.trim();

      if (name.length < 2) { err.textContent = "Enter your artist or label name."; document.getElementById("pr-name").focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter a valid login email."; document.getElementById("pr-email").focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payoutEmail)) { err.textContent = "Enter a valid payout email."; document.getElementById("pr-payout-email").focus(); return; }

      const res = await SB.updateUser({ name: name, legalName: legalName, email: email, country: country, payoutMethod: payoutMethod, payoutEmail: payoutEmail, payoutDetails: payoutDetails, bio: bio });
      if (!res.ok) { err.textContent = res.error; return; }
      user = res.user;
      UI.init({ dash: "profile" });
      UI.toast("Profile saved.");
      render();
    });

    document.getElementById("logout-btn").addEventListener("click", async function () {
      const ok = await UI.confirm({
        kicker: "Log out",
        title: "Log out of Sailboat?",
        body: "Your account and releases stay on Sailboat. Log back in with your email and password, or use the demo artist account.",
        confirmText: "Log out"
      });
      if (!ok) return;
      await SB.logout();
      location.href = UI.url("");
    });

    async function reloadBilling() {
      const res = await SB.loadBilling();
      if (res && res.ok) {
        payments = SB.listPayments();
        billingMeta = { links: res.links || {}, autoConfirm: res.autoConfirm !== false };
      }
      const fresh = SB.currentUser();
      if (fresh) user = fresh;
      UI.init({ dash: "profile" });
      render();
    }

    const planSel = document.getElementById("billing-plan");
    const goBtn = document.getElementById("billing-go");
    const freeBtn = document.getElementById("billing-free");
    const billErr = document.getElementById("billing-error");

    goBtn.addEventListener("click", async function () {
      billErr.textContent = "";
      const planId = planSel.value;
      if (planId === user.plan) { billErr.textContent = "You are already on this plan."; return; }
      if (planId === "free") { freeBtn.click(); return; }
      goBtn.disabled = true;
      const res = await SB.startCheckout(planId);
      goBtn.disabled = false;
      if (!res.ok) { billErr.textContent = res.error || "Could not start checkout."; return; }
      if (res.url && /^https?:\/\//i.test(res.url)) window.open(res.url, "_blank", "noopener");
      await reloadBilling();
      UI.toast(res.demo ? "Demo checkout started. Press “Mark as paid” to switch the plan." : "Payment page opened. Finish the payment, then mark it as paid.");
    });

    freeBtn.addEventListener("click", async function () {
      if (user.plan === "free") return;
      const ok = await UI.confirm({
        kicker: "Switch plan",
        title: "Switch to the Free plan?",
        body: "Paid features stop right away and pending payments are canceled. Your releases stay on sailboat.",
        confirmText: "Switch to Free",
        danger: true
      });
      if (!ok) return;
      const res = await SB.downgradeToFree();
      if (!res.ok) { UI.toast(res.error || "Could not change the plan.", "error"); return; }
      UI.toast("You are on the Free plan.");
      await reloadBilling();
    });

    root.querySelectorAll("[data-pay]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const id = btn.dataset.id;
        const act = btn.dataset.pay;
        if (act === "confirm") {
          btn.disabled = true;
          const res = await SB.confirmPayment(id);
          if (!res.ok) { btn.disabled = false; UI.toast(res.error || "Could not confirm the payment.", "error"); return; }
          UI.toast("Payment confirmed. You are on the " + SB.planFor(res.user).name + " plan.");
          await reloadBilling();
        } else if (act === "cancel") {
          const res = await SB.cancelPayment(id);
          if (!res.ok) { UI.toast(res.error || "Could not cancel the payment.", "error"); return; }
          UI.toast("Payment canceled.");
          await reloadBilling();
        }
      });
    });
  }

  render();
})();
