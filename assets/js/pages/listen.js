/* Sailboat — public smart link page (pre-save / listen). Opened as listen/?r=slug */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  UI.init({ active: "" });

  const root = document.getElementById("listen-root");
  const slug = new URLSearchParams(location.search).get("r") || "";
  const rel = slug ? await SB.loadPublicRelease(slug) : null;

  function message(eyebrow, title, body) {
    document.title = title + " — Sailboat";
    root.innerHTML =
      '<div class="empty" style="margin-top:24px">' +
        '<div class="eyebrow">' + UI.esc(eyebrow) + "</div>" +
        "<h1 class=\"msg-title\">" + UI.esc(title) + "</h1>" +
        "<p>" + UI.esc(body) + "</p>" +
        '<a class="btn btn--ink" href="' + UI.url("") + '">Back to Sailboat</a>' +
        ' <a class="btn" href="' + UI.url("signup/") + '">Create your own smart link</a>' +
      "</div>";
  }

  if (!rel) {
    message("Smart link", "This smart link does not exist.", "Check the address, or ask the artist for a fresh link. In this demo, only releases submitted on Sailboat can be opened.");
    return;
  }
  if (rel.status === "draft") {
    message("Not live yet", "This release is still a draft.", "The artist has not submitted this release yet. Check back soon.");
    return;
  }
  if (rel.status === "taken_down") {
    message("Taken down", "This release is no longer available.", "The artist has taken this release down from stores.");
    return;
  }

  const days = UI.daysUntil(rel.releaseDate);
  const upcoming = days !== null && days > 0;
  const dateStr = UI.fmtDateLong(rel.releaseDate);
  const stores = CFG.stores.filter(function (s) { return (rel.stores || []).indexOf(s.name) !== -1; });
  const headStores = stores.slice(0, 2);
  const restStores = stores.slice(2);
  const verb = upcoming ? "Pre-save on " : "Listen on ";

  document.title = rel.title + " — " + rel.artist + (upcoming ? " · Pre-save" : " · Listen");

  const headButtons = headStores.map(function (s, i) {
    return '<button type="button" class="btn btn--lg ' + (i === 0 ? "btn--red" : "btn--ink") + '" data-store="' + UI.esc(s.name) + '">' + verb + UI.esc(s.name) + "</button>";
  }).join("");

  const restButtons = restStores.map(function (s) {
    return '<button type="button" class="store-btn" data-store="' + UI.esc(s.name) + '">' + UI.esc(s.name) + "</button>";
  }).join("");

  let when = "";
  if (upcoming) when = days + " day" + (days === 1 ? "" : "s") + " to go";
  else when = "Out now";

  const presaveHtml = upcoming
    ? '<div class="presave-box" id="presave-box">' +
        '<div class="mono-label">Pre-save this release</div>' +
        '<div class="presave-countdown" id="presave-countdown" aria-label="Time until release"><div class="cd-cell"><span class="cd-num">' + days + '</span><span class="cd-lbl">' + (days === 1 ? "day" : "days") + '</span></div></div>' +
        '<form class="presave-form" id="presave-form" novalidate>' +
          '<div class="field"><label class="label" for="presave-email">Email address</label><input class="input" id="presave-email" type="email" maxlength="254" placeholder="you@example.com" autocomplete="email" required></div>' +
          '<button type="submit" class="btn btn--red" id="presave-btn">Pre-save</button>' +
        '</form>' +
        '<p class="hint" id="presave-msg" role="status">Get a reminder on release day. We only use your email for this release.</p>' +
      '</div>'
    : "";

  root.innerHTML =
    '<div class="sample-ribbon">Sample smart link · demo</div>' +
    '<div class="listen-card">' +
      UI.cover(rel) +
      '<div class="listen-info">' +
        '<div class="listen-out">' + (upcoming ? "Pre-save · Out " + UI.esc(dateStr) : "Out now · " + UI.esc(dateStr)) + "</div>" +
        "<h1>" + UI.esc(rel.title) + "</h1>" +
        '<div class="listen-artist">' + UI.esc(rel.artist) + (rel.featuring ? " feat. " + UI.esc(rel.featuring) : "") + "</div>" +
        '<p class="listen-sub">' +
          (upcoming
            ? "Be first to hear it. Pre-save “" + UI.esc(rel.title) + "” on your favourite store and it lands in your library on release day."
            : "Stream “" + UI.esc(rel.title) + "” now on your favourite store.") +
          (rel.explicit ? " Explicit lyrics." : "") +
        "</p>" +
        presaveHtml +
        '<div class="listen-actions">' + headButtons + "</div>" +
        (restStores.length
          ? '<div class="listen-stores"><span class="mono-label">' + (upcoming ? "Or pre-save on" : "Or listen on") + " " + restStores.length + ' more stores</span><div class="store-btns">' + restButtons + "</div></div>"
          : "") +
        '<div class="listen-meta">' +
          "<span>" + UI.esc(rel.genre || "Music") + "</span>" +
          "<span>" + UI.esc(when) + "</span>" +
          (rel.status === "in_review" && upcoming ? "<span>Release in review</span>" : "") +
          (rel.explicit ? "<span>Explicit</span>" : "") +
        "</div>" +
      "</div>" +
    "</div>" +
    '<div class="listen-foot">' +
      '<a class="brand" href="' + UI.url("") + '" aria-label="Sailboat home">' + UI.LOGO_SVG +
        '<span class="brand-text"><span class="brand-name">SAILBOAT</span><span class="brand-tag">Music distribution</span></span></a>' +
      "<span>Smart link by Sailboat</span>" +
    "</div>" +
    '<div class="notice" style="margin-top:28px"><span class="notice-tag">Demo</span><div>This is a sample smart link page. Store buttons are not connected yet; clicking one only shows a demo message.</div></div>';

  root.querySelectorAll("[data-store]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      root.querySelectorAll("[data-store]").forEach(function (b) { b.classList.remove("is-done"); });
      btn.classList.add("is-done");
      UI.toast("Demo: this would open " + btn.dataset.store + ". Store links go live after real delivery is connected.");
    });
  });

  if (upcoming) {
    const target = new Date(rel.releaseDate + "T00:00:00").getTime();
    const cd = document.getElementById("presave-countdown");
    function paintCountdown() {
      if (!cd) return;
      const left = target - Date.now();
      if (!isFinite(target) || left <= 0) {
        cd.innerHTML = '<div class="cd-cell"><span class="cd-num">Out now</span><span class="cd-lbl">release day</span></div>';
        clearInterval(timer);
        setTimeout(function () { location.reload(); }, 1500);
        return;
      }
      const sec = Math.floor(left / 1000);
      const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      cd.innerHTML = [[d, d === 1 ? "day" : "days"], [h, h === 1 ? "hour" : "hours"], [m, m === 1 ? "minute" : "minutes"], [s, s === 1 ? "second" : "seconds"]]
        .map(function (p) { return '<div class="cd-cell"><span class="cd-num">' + String(p[0]).padStart(2, "0") + '</span><span class="cd-lbl">' + p[1] + "</span></div>"; }).join("");
    }
    const timer = setInterval(paintCountdown, 1000);
    paintCountdown();

    const form = document.getElementById("presave-form");
    if (form) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const input = document.getElementById("presave-email");
        const btn = document.getElementById("presave-btn");
        const msg = document.getElementById("presave-msg");
        const email = (input.value || "").trim();
        msg.classList.remove("error");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          msg.textContent = "Enter a valid email address.";
          msg.classList.add("error");
          input.focus();
          return;
        }
        btn.disabled = true;
        const res = await SB.api("POST", "public/presave", { slug: rel.slug, email: email });
        btn.disabled = false;
        if (!res.ok) {
          msg.textContent = res.error || "Could not save your pre-save. Try again.";
          msg.classList.add("error");
          return;
        }
        input.disabled = true;
        btn.textContent = "Pre-saved";
        btn.disabled = true;
        const n = Number(res.count) || 0;
        msg.textContent = "You are on the list. " + n + " fan" + (n === 1 ? " has" : "s have") + " pre-saved this release.";
        UI.toast("Pre-save saved.");
      });
    }
  }
})();
