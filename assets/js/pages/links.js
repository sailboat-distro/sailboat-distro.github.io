/* Sailboat — smart link generator (one pre-save / listen page per release) */
(async function () {
  "use strict";
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "links" });

  const root = document.getElementById("links-root");
  const main = document.getElementById("main");
  const rels = SB.listReleases(user.id);

  let list = "";
  if (!rels.length) {
    list = '<div class="empty">' +
      '<div class="eyebrow">No links yet</div>' +
      "<h3>Smart links appear here with your first release.</h3>" +
      "<p>Every release gets one link automatically. Use it for pre-saves before release day and for listening after.</p>" +
      '<a class="btn btn--red" href="../new/">Create a release</a>' +
    "</div>";
  } else {
    list = '<div class="rel-list">' + rels.map(function (rel) {
      const link = UI.smartLink(rel);
      const future = (UI.daysUntil(rel.releaseDate) || 0) > 0;
      let note = future ? "Pre-save page" : "Listen page";
      if (rel.status === "draft") note = "Not submitted yet";
      if (rel.status === "changes_requested") note = "Changes requested";
      if (rel.status === "taken_down") note = "Taken down";
      if (rel.status === "in_review") note = "Pre-save page (in review)";
      if (rel.status === "approved") note = "Pre-save page (approved)";
      return '<div class="link-row">' +
        UI.cover(rel, "cover--thumb") +
        '<div class="rel-main">' +
          '<div class="rel-title">' + UI.esc(rel.title) + " " + UI.statusPill(rel.status) + "</div>" +
          '<div class="rel-meta">' + UI.esc(rel.artist) + (rel.featuring ? " feat. " + UI.esc(rel.featuring) : "") + " · " + note + "</div>" +
          '<code class="smart-link" style="margin-top:8px">' + UI.esc(link) + "</code>" +
        "</div>" +
        '<div class="link-actions">' +
          '<button type="button" class="btn btn--sm btn--ink" data-copy="' + UI.esc(link) + '">Copy link</button>' +
          '<a class="btn btn--sm" href="' + UI.url("listen/") + "?r=" + encodeURIComponent(rel.slug || "") + '" target="_blank" rel="noopener">Open page</a>' +
        "</div>" +
      "</div>";
    }).join("") + "</div>";
  }

  root.innerHTML =
    '<div class="page-head">' +
      '<div><div class="eyebrow">Promotion</div><h1>Smart links</h1>' +
      '<p class="page-sub">One link per release. Before release day it is a pre-save page; on release day it becomes a listen page.</p></div>' +
      '<div class="page-actions"><a class="btn btn--red" href="../new/">+ New release</a></div>' +
    "</div>" +
    list +
    '<div class="panel mt-24">' +
      '<div class="panel-head"><h2 class="panel-title">How to use smart links</h2></div>' +
      '<ul class="check-list">' +
        "<li>Post the link in your bio, stories and newsletters. Fans pick their own store.</li>" +
        "<li>Share it with playlist curators and radio together with your press lines.</li>" +
        "<li>Before release day, ask fans to pre-save. On release day, send the same link again.</li>" +
        "<li>Put the link in your promo emails. The <a class=\"link\" href=\"" + UI.url("promo/") + "\">promo kit</a> has a template.</li>" +
      "</ul>" +
    "</div>";

  root.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      const ok = await UI.copy(btn.dataset.copy);
      UI.toast(ok ? "Smart link copied." : "Copy failed. Select the link and copy it by hand.", ok ? undefined : "error");
    });
  });

  main.hidden = false;
})();
