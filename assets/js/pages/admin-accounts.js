/* Sailboat — admin: accounts */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const A = window.SBAdmin;
  const user = await A.start("accounts", "admin-accounts-root");
  if (!user) return;

  const root = document.getElementById("admin-accounts-root");
  const main = document.getElementById("main");
  let accounts = [];

  function paidPlans() {
    return (CFG.plans || []).filter(function (p) { return p.price > 0; });
  }
  function planOptions() {
    return paidPlans().map(function (p) {
      return '<option value="' + UI.esc(p.id) + '">' + UI.esc(p.name) + " ($" + UI.esc(String(p.price)) + "/mo)</option>";
    }).join("");
  }
  function rewardText(r) {
    if (!r) return "";
    const end = r.expiresAt ? " until " + UI.fmtDate(r.expiresAt) : "";
    if (r.type === "free_upgrade") return "Free upgrade to " + A.planName(r.plan) + end;
    if (r.type === "bonus_month") return "Bonus month on " + A.planName(r.plan) + end;
    if (r.type === "discount") return "Discount code: " + (r.code || "") + (r.plan ? " for " + A.planName(r.plan) : " for the next plan");
    return r.type || "Reward";
  }
  function nextPlanId(account) {
    const idx = (CFG.plans || []).findIndex(function (p) { return p.id === account.plan; });
    if (idx !== -1) {
      const higher = (CFG.plans || []).slice(idx + 1).find(function (p) { return p.price > 0; });
      if (higher) return higher.id;
    }
    const paid = paidPlans();
    return paid.length ? paid[paid.length - 1].id : "";
  }

  function render() {
    const staffCount = accounts.filter(function (a) { return a.isStaff; }).length;
    const rows = accounts.map(function (a) {
      const self = a.id === user.id;
      return "<tr>" +
        '<td><span class="cell-main">' + UI.esc(a.name || "—") + (self ? ' <span class="muted">(you)</span>' : "") + '</span><span class="cell-sub">' + UI.esc(a.email || "") + "</span></td>" +
        "<td>" + UI.esc(A.planName(a.plan)) + (a.planExpiresAt ? '<span class="cell-sub">Until ' + UI.fmtDate(a.planExpiresAt) + "</span>" : "") + "</td>" +
        '<td class="wrap">' + (a.reward ? UI.esc(rewardText(a.reward)) + (a.reward.note ? '<span class="cell-sub">' + UI.esc(a.reward.note) + "</span>" : "") : "—") + "</td>" +
        "<td>" + UI.esc(String(a.artistCount)) + "</td>" +
        "<td>" + UI.esc(String(a.releaseCount)) + "</td>" +
        "<td>" + (a.joinedAt ? UI.fmtDate(a.joinedAt) : "—") + "</td>" +
        '<td><label class="admin-staff-toggle"><input type="checkbox" data-staff="' + UI.esc(a.id) + '"' + (a.isStaff ? " checked" : "") + (self ? " disabled" : "") + ' aria-label="Staff access for ' + UI.esc(a.name || a.email) + '"><span>' + (a.isStaff ? "Staff" : "Not staff") + "</span></label></td>" +
        '<td class="wrap"><div class="payout-actions">' +
          '<button type="button" class="btn btn--sm" data-reward="' + UI.esc(a.id) + '">Grant reward</button>' +
          '<button type="button" class="btn btn--sm" data-offer="' + UI.esc(a.id) + '">Send upgrade offer</button>' +
        "</div></td>" +
      "</tr>";
    }).join("");

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Accounts</h1>' +
        '<p class="page-sub">' + accounts.length + (accounts.length === 1 ? " account" : " accounts") + " · " + staffCount + " staff. Staff accounts can open the admin area and change release status, store delivery and notes. Grant a reward to give a free upgrade, a bonus month or a discount code.</p></div>" +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/plans/") + '">Plan requests</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      (accounts.length
        ? '<div class="table-wrap"><table class="table admin-table"><thead><tr><th>Account</th><th>Plan</th><th>Reward</th><th>Artists</th><th>Releases</th><th>Joined</th><th>Staff access</th><th>Actions</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="empty"><div class="eyebrow">No accounts yet</div><h3>There are no accounts to show.</h3><p>New accounts appear here as soon as someone signs up.</p></div>') +
      '<p class="hint" style="margin-top:14px">You cannot remove your own staff access. Ask another staff member, or run <code class="mono">UPDATE users SET is_staff = false WHERE email = \'...\';</code> in the database.</p>' +
      '<div class="modal-backdrop" id="reward-modal" hidden>' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="reward-title">' +
          '<div class="modal-kicker">Account reward</div>' +
          '<h2 id="reward-title">Grant reward</h2>' +
          '<div class="field" style="margin-top:16px"><label class="label" for="reward-type">Reward type</label>' +
            '<select class="select" id="reward-type">' +
              '<option value="free_upgrade">Free plan upgrade for a set time</option>' +
              '<option value="bonus_month">Bonus month on the current paid plan</option>' +
              '<option value="discount">Discount code for the next plan</option>' +
            "</select>" +
          "</div>" +
          '<div id="reward-upgrade-fields">' +
            '<div class="field"><label class="label" for="reward-plan">Plan to give</label><select class="select" id="reward-plan">' + planOptions() + "</select></div>" +
            '<div class="field"><label class="label" for="reward-months">Length</label><select class="select" id="reward-months">' +
              '<option value="1">1 month</option><option value="3">3 months</option><option value="6">6 months</option><option value="12">1 year (12 months)</option>' +
            "</select></div>" +
          "</div>" +
          '<div id="reward-discount-fields" hidden>' +
            '<div class="field"><label class="label" for="reward-code">Discount code text</label><input class="input" id="reward-code" maxlength="80" placeholder="Example: SAIL20" autocomplete="off"></div>' +
            '<div class="field"><label class="label" for="reward-target">Plan for the code (optional)</label><select class="select" id="reward-target"><option value="">The next plan</option>' + planOptions() + "</select></div>" +
          "</div>" +
          '<p class="hint" id="reward-hint"></p>' +
          '<div class="field"><label class="label" for="reward-note">Note (optional, staff only)</label><input class="input" id="reward-note" maxlength="200" autocomplete="off"></div>' +
          '<p class="error" id="reward-error" role="alert"></p>' +
          '<div class="modal-actions"><button type="button" class="btn" id="reward-cancel">Cancel</button><button type="button" class="btn btn--red" id="reward-save">Grant reward</button></div>' +
        "</div>" +
      "</div>";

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

    const modal = root.querySelector("#reward-modal");
    const typeEl = root.querySelector("#reward-type");
    const upgradeFields = root.querySelector("#reward-upgrade-fields");
    const discountFields = root.querySelector("#reward-discount-fields");
    const planEl = root.querySelector("#reward-plan");
    const monthsEl = root.querySelector("#reward-months");
    const codeEl = root.querySelector("#reward-code");
    const targetEl = root.querySelector("#reward-target");
    const noteEl = root.querySelector("#reward-note");
    const hintEl = root.querySelector("#reward-hint");
    const errEl = root.querySelector("#reward-error");
    const saveBtn = root.querySelector("#reward-save");
    const cancelBtn = root.querySelector("#reward-cancel");
    const titleEl = root.querySelector("#reward-title");
    let rewardAccountId = "";

    function syncRewardFields() {
      const type = typeEl.value;
      upgradeFields.hidden = type !== "free_upgrade";
      discountFields.hidden = type !== "discount";
      if (type === "free_upgrade") hintEl.textContent = "Sets the plan for the chosen time and sends the artist an email with the end date. On expiry the account goes back to its earlier plan (Free if none).";
      else if (type === "bonus_month") hintEl.textContent = "Adds one month to the current paid plan and sends the artist an email with the end date.";
      else hintEl.textContent = "Sends the artist a discount code for the next plan and shows the code on this account.";
    }
    function openReward(id) {
      const acc = accounts.find(function (a) { return a.id === id; });
      if (!acc) return;
      rewardAccountId = id;
      titleEl.textContent = "Grant reward — " + (acc.name || acc.email || "account");
      typeEl.value = "free_upgrade";
      const nextId = nextPlanId(acc);
      if (nextId) planEl.value = nextId;
      monthsEl.value = "1";
      codeEl.value = "";
      targetEl.value = "";
      noteEl.value = "";
      errEl.textContent = "";
      syncRewardFields();
      modal.hidden = false;
      typeEl.focus();
    }
    function closeReward() { modal.hidden = true; rewardAccountId = ""; }

    if (typeEl) {
      typeEl.addEventListener("change", syncRewardFields);
      cancelBtn.addEventListener("click", closeReward);
      modal.addEventListener("click", function (e) { if (e.target === modal) closeReward(); });
      saveBtn.addEventListener("click", async function () {
        if (!rewardAccountId) return;
        errEl.textContent = "";
        const type = typeEl.value;
        const payload = { type: type, note: noteEl.value.trim() };
        if (type === "free_upgrade") {
          payload.plan = planEl.value;
          payload.months = Number(monthsEl.value);
        } else if (type === "discount") {
          payload.code = codeEl.value.trim();
          payload.plan = targetEl.value;
          if (!payload.code) { errEl.textContent = "Enter the discount code text."; codeEl.focus(); return; }
        }
        saveBtn.disabled = true;
        const res = await SB.api("POST", "admin/accounts/" + encodeURIComponent(rewardAccountId) + "/reward", payload);
        saveBtn.disabled = false;
        if (!res.ok) { errEl.textContent = res.error || "Could not grant the reward."; return; }
        modal.hidden = true;
        const mailed = res.mailed || {};
        if (mailed.skipped) UI.toast("Reward saved. The email was skipped (mail is not configured).");
        else if (mailed.error) UI.toast("Reward saved. The email failed: " + mailed.error, "error");
        else UI.toast("Reward saved and email sent.");
        await load();
      });
    }

    root.querySelectorAll("[data-reward]").forEach(function (btn) {
      btn.addEventListener("click", function () { openReward(btn.dataset.reward); });
    });
    root.querySelectorAll("[data-offer]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const id = btn.dataset.offer;
        const acc = accounts.find(function (a) { return a.id === id; });
        if (!acc) return;
        if (!window.confirm("Send an upgrade offer email to " + (acc.name || acc.email) + "?")) return;
        btn.disabled = true;
        const res = await SB.api("POST", "admin/accounts/" + encodeURIComponent(id) + "/upgrade-offer", {});
        btn.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not send the upgrade offer.", "error"); return; }
        const mailed = res.mailed || {};
        if (mailed.skipped) UI.toast("Upgrade offer was saved, but the email was skipped (mail is not configured).", "error");
        else if (mailed.error) UI.toast("Could not send the email: " + mailed.error, "error");
        else UI.toast("Upgrade offer sent to " + (acc.email || "the artist") + ".");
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
