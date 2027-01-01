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
            '<p class="hint" style="margin-top:12px">Plan changes are not connected in the demo. To try another plan, create a new account with it.</p>' +
          "</div>" +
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
      const bio = document.getElementById("pr-bio").value.trim();

      if (name.length < 2) { err.textContent = "Enter your artist or label name."; document.getElementById("pr-name").focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter a valid login email."; document.getElementById("pr-email").focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payoutEmail)) { err.textContent = "Enter a valid payout email."; document.getElementById("pr-payout-email").focus(); return; }

      const res = await SB.updateUser({ name: name, legalName: legalName, email: email, country: country, payoutMethod: payoutMethod, payoutEmail: payoutEmail, bio: bio });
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
  }

  render();
})();
