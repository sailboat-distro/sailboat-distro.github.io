/* Sailboat — plans & pricing page */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  UI.init({ active: "pricing" });

  const cards = document.getElementById("plan-cards");
  if (cards) {
    cards.innerHTML = CFG.plans.map(function (p) {
      return UI.planCard(p, UI.url("signup/?plan=" + encodeURIComponent(p.id)));
    }).join("");
  }

  function cellValue(v) {
    if (v === true) return '<span class="yes" aria-hidden="true">✓</span><span class="sr-only">Included</span>';
    if (v === false) return '<span class="no" aria-hidden="true">—</span><span class="sr-only">Not included</span>';
    return UI.esc(v);
  }

  const matrix = document.getElementById("plan-matrix");
  if (matrix) {
    const plans = CFG.plans;
    const featIdx = plans.findIndex(function (p) { return p.featured; });
    const head = plans.map(function (p, i) {
      return '<th scope="col" class="th-plan c' + (i === featIdx ? " col-featured" : "") + '">' + UI.esc(p.name) +
        " <small>" + UI.priceText(p) + " " + UI.esc(p.priceNote) + "</small></th>";
    }).join("");
    const rows = CFG.planMatrix.map(function (group) {
      const groupRow = '<tr class="group-row"><th colspan="' + (plans.length + 1) + '" scope="colgroup">' + UI.esc(group.group) + "</th></tr>";
      const body = group.rows.map(function (r) {
        return '<tr><th scope="row" class="feat">' + UI.esc(r.feature) + "</th>" +
          plans.map(function (p, i) {
            return '<td class="c' + (i === featIdx ? " col-featured" : "") + '">' + cellValue(r[p.id]) + "</td>";
          }).join("") + "</tr>";
      }).join("");
      return groupRow + body;
    }).join("");
    matrix.innerHTML = '<div class="table-wrap"><table class="table compare">' +
      '<thead><tr><th scope="col" class="feat">Feature</th>' + head + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }
})();
