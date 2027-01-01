/* Sailboat — landing page */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  UI.init({ active: "home" });

  // Hero cover art (uses the current theme accent and repaints on theme change)
  const heroCover = document.getElementById("hero-cover");
  function paintHeroCover() {
    if (!heroCover) return;
    const accent = (getComputedStyle(document.documentElement).getPropertyValue("--accent") || "").trim() || "#e0362f";
    heroCover.innerHTML = UI.coverSVG({ title: "Your next release", cover: { pattern: "ferry", bg: "#0a0a0c", accent: accent } });
  }
  paintHeroCover();
  window.addEventListener("sb:theme", paintHeroCover);

  // Store grid
  const grid = document.getElementById("store-grid");
  if (grid) {
    grid.innerHTML = CFG.stores.map(function (s, i) {
      return '<div class="store-tile">' +
        '<div class="store-top"><span class="store-idx">' + String(i + 1).padStart(2, "0") + '</span><span class="store-kind">' + UI.esc(s.kind) + "</span></div>" +
        '<div class="store-name">' + UI.esc(s.name) + "</div>" +
      "</div>";
    }).join("");
  }

  // Ticker (two identical groups so the loop is seamless)
  const ticker = document.getElementById("ticker-track");
  if (ticker) {
    const items = CFG.stores.map(s => s.name).concat(["150+ stores & platforms", "UPC & ISRC included", "Pre-save smart links", "Monthly payouts"]);
    // Ticker items animate as a continuous marquee (see style-1.css).
    const group = '<div class="ticker-group">' + items.map(t => "<span>" + UI.esc(t) + "</span>").join("") + "</div>";
    ticker.innerHTML = group + group;
  }

  // Plan preview
  const plans = document.getElementById("plan-preview");
  if (plans) {
    plans.innerHTML = CFG.plans.map(function (p) {
      return UI.planCard(p, UI.url("signup/?plan=" + encodeURIComponent(p.id)));
    }).join("");
  }
})();
