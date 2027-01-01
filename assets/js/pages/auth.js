/* Sailboat — sign-up and login (accounts are stored on the Sailboat server) */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  UI.init({ active: "" });

  function safeNext() {
    const raw = new URLSearchParams(location.search).get("next");
    if (raw && /^\/(?!\/)[A-Za-z0-9_\-.~/%]*(\?[A-Za-z0-9_\-.~%=&]*)?$/.test(raw)) return raw;
    return UI.url("dashboard/");
  }

  // If already logged in, show a small notice but keep the forms usable.
  const notice = document.getElementById("auth-notice");
  const me = SB.currentUser();
  if (notice && me) {
    notice.innerHTML = '<div class="notice notice--plain"><span class="notice-tag">Signed in</span><div>You are logged in as <strong>' +
      UI.esc(me.name) + '</strong> (' + UI.esc(me.email) + '). <a class="link" href="' + UI.url("dashboard/") + '">Open your dashboard</a> or log in with another account below.</div></div>';
  }

  /* --------------------------------- signup -------------------------------- */

  const signupForm = document.getElementById("signup-form");
  if (signupForm) {
    const countrySel = document.getElementById("su-country");
    countrySel.innerHTML = CFG.countries.map(function (c) { return '<option value="' + UI.esc(c) + '">' + UI.esc(c) + "</option>"; }).join("");

    const params = new URLSearchParams(location.search);
    const wanted = params.get("plan");
    const selectedPlan = CFG.plans.some(function (p) { return p.id === wanted; }) ? wanted : "free";
    document.getElementById("plan-choice").innerHTML = CFG.plans.map(function (p) {
      return '<label class="choice">' +
        '<input type="radio" name="plan" value="' + UI.esc(p.id) + '"' + (p.id === selectedPlan ? " checked" : "") + ">" +
        '<span class="choice-name"><span>' + UI.esc(p.name) + '</span> <span class="choice-price">' + UI.priceText(p) + (p.price > 0 ? " / mo" : "") + "</span></span>" +
        '<span class="choice-desc">' + UI.esc(p.short) + "</span></label>";
    }).join("");

    const planNote = document.getElementById("plan-note");
    function syncPlanNote() {
      if (!planNote) return;
      const el = signupForm.querySelector('input[name="plan"]:checked');
      const p = CFG.plans.find(function (x) { return x.id === (el && el.value); });
      planNote.textContent = p && p.price > 0
        ? "The " + p.name + " plan is $ " + p.price + " a month. Your account starts on Free, and the sailboat team activates " + p.name + " as soon as your payment is confirmed.".replace("$ ", "$")
        : "The Free plan starts right away. You can ask for a paid plan at any time from your profile.";
    }
    signupForm.querySelectorAll('input[name="plan"]').forEach(function (r) { r.addEventListener("change", syncPlanNote); });
    syncPlanNote();

    const errorBox = document.getElementById("form-error");
    signupForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      errorBox.textContent = "";
      const name = document.getElementById("su-name").value.trim();
      const email = document.getElementById("su-email").value.trim();
      const pass = document.getElementById("su-pass").value;
      const country = countrySel.value;
      const planEl = signupForm.querySelector('input[name="plan"]:checked');
      if (name.length < 2) { errorBox.textContent = "Enter your artist or label name."; document.getElementById("su-name").focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errorBox.textContent = "Enter a valid email address."; document.getElementById("su-email").focus(); return; }
      if (pass.length < 8) { errorBox.textContent = "Your password needs at least 8 characters."; document.getElementById("su-pass").focus(); signupForm.classList.remove("shake"); void signupForm.offsetWidth; signupForm.classList.add("shake"); return; }
      if (!planEl) { errorBox.textContent = "Pick a plan."; return; }
      const res = await SB.signup({ name: name, email: email, password: pass, country: country, plan: planEl.value });
      if (!res.ok) { errorBox.textContent = res.error; return; }
      const next = safeNext();
      const dest = next === UI.url("dashboard/") ? next + (res.planRequest ? "?welcome=1&plan=" + encodeURIComponent(res.planRequest.plan) : "?welcome=1") : next;
      location.href = dest;
    });
  }

  /* --------------------------------- login --------------------------------- */

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    const errorBox = document.getElementById("form-error");
    loginForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      errorBox.textContent = "";
      const email = document.getElementById("li-email").value.trim();
      const pass = document.getElementById("li-pass").value;
      if (!email || !pass) { errorBox.textContent = "Enter your email and password."; return; }
      const res = await SB.login(email, pass);
      if (!res.ok) { errorBox.textContent = res.error; loginForm.classList.remove("shake"); void loginForm.offsetWidth; loginForm.classList.add("shake"); return; }
      location.href = safeNext();
    });
  }
})();
