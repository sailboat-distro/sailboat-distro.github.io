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
        '<span class="brand-text"><span class="brand-name">SAILBOAT</span><span class="brand-tag">By Softmap</span></span></a>' +
      "<span>Smart link by Sailboat · A Softmap product</span>" +
    "</div>" +
    '<div class="notice" style="margin-top:28px"><span class="notice-tag">Demo</span><div>This is a sample smart link page. Store buttons are not connected yet; clicking one only shows a demo message.</div></div>';

  root.querySelectorAll("[data-store]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      root.querySelectorAll("[data-store]").forEach(function (b) { b.classList.remove("is-done"); });
      btn.classList.add("is-done");
      UI.toast("Demo: this would open " + btn.dataset.store + ". Store links go live after real delivery is connected.");
    });
  });
})();
