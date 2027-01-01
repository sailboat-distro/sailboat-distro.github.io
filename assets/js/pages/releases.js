/* Sailboat — releases list */
(async function () {
  "use strict";
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "releases" });

  const root = document.getElementById("releases-root");
  const main = document.getElementById("main");
  const FILTERS = [
    ["all", "All"],
    ["draft", "Draft"],
    ["in_review", "In review"],
    ["changes_requested", "Changes requested"],
    ["approved", "Approved"],
    ["live", "Live"],
    ["taken_down", "Taken down"]
  ];
  let filter = "all";
  let query = "";

  root.innerHTML =
    '<div class="page-head">' +
      '<div><div class="eyebrow">Catalog</div><h1>Releases</h1>' +
      '<p class="page-sub">Every release in your account: drafts, tracks in review, live releases and takedowns.</p></div>' +
      '<div class="page-actions"><a class="btn btn--red" href="../new/">+ New release</a></div>' +
    "</div>" +
    '<div class="toolbar">' +
      '<div class="tabs" id="rel-tabs" role="tablist" aria-label="Filter releases"></div>' +
      '<div class="search"><label class="sr-only" for="rel-search">Search releases</label>' +
      '<input class="input" id="rel-search" type="search" placeholder="Search title or artist" autocomplete="off"></div>' +
    "</div>" +
    '<div id="rel-results"></div>';
  main.hidden = false;

  const tabsEl = document.getElementById("rel-tabs");
  const resultsEl = document.getElementById("rel-results");
  const searchEl = document.getElementById("rel-search");

  function all() { return SB.listReleases(user.id); }

  function renderTabs() {
    const rels = all();
    tabsEl.innerHTML = FILTERS.map(function (f) {
      const count = f[0] === "all" ? rels.length : rels.filter(r => r.status === f[0]).length;
      return '<button type="button" class="tab' + (filter === f[0] ? " is-active" : "") + '" data-filter="' + f[0] + '" role="tab" aria-selected="' + (filter === f[0] ? "true" : "false") + '">' +
        f[1] + ' <span class="count">' + count + "</span></button>";
    }).join("");
    tabsEl.querySelectorAll(".tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        filter = btn.dataset.filter;
        render();
      });
    });
  }

  function render() {
    renderTabs();
    const rels = all();
    const q = query.trim().toLowerCase();
    const list = rels.filter(function (r) {
      const okFilter = filter === "all" || r.status === filter;
      const okQuery = !q || (r.title + " " + r.artist + " " + (r.genre || "")).toLowerCase().indexOf(q) !== -1;
      return okFilter && okQuery;
    });

    if (!rels.length) {
      resultsEl.innerHTML =
        '<div class="empty">' +
          '<div class="eyebrow">No releases yet</div>' +
          "<h3>Your catalog is empty.</h3>" +
          "<p>Create your first release and submit it for review. It will show up here as a draft, then in review, then live.</p>" +
          '<a class="btn btn--red" href="../new/">Create your first release</a>' +
        "</div>";
      return;
    }
    if (!list.length) {
      resultsEl.innerHTML =
        '<div class="empty">' +
          '<div class="eyebrow">Nothing here</div>' +
          "<h3>No releases match this view.</h3>" +
          "<p>Try another filter or clear the search.</p>" +
        "</div>";
      return;
    }
    resultsEl.innerHTML = '<div class="rel-list">' + list.map(UI.releaseRow).join("") + "</div>";
  }

  searchEl.addEventListener("input", function () {
    query = searchEl.value;
    render();
  });

  render();
})();
