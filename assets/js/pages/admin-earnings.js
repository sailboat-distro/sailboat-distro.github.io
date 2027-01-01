/* Sailboat — admin: monthly earnings per release */
(async function () {
  "use strict";
  const A = window.SBAdmin;
  const user = await A.start("earnings", "admin-earnings-root");
  if (!user) return;

  const root = document.getElementById("admin-earnings-root");
  const main = document.getElementById("main");
  let releases = [];
  let earnings = [];
  let importResult = null;

  function releaseById(id) { return releases.find(function (r) { return r.id === id; }); }
  function monthNow() { return new Date().toISOString().slice(0, 7); }

  function render() {
    const relOptions = releases.map(function (r) {
      return '<option value="' + UI.esc(r.id) + '">' + UI.esc(r.title + " — " + r.artist + " (" + r.accountName + ")") + "</option>";
    }).join("");

    const rows = earnings.map(function (e) {
      const r = releaseById(e.releaseId) || {};
      return "<tr>" +
        '<td><span class="cell-main">' + UI.esc(r.title || e.releaseId) + '</span><span class="cell-sub">' + UI.esc(r.artist || "") + " · " + UI.esc(r.accountName || "") + " · <code>" + UI.esc(e.releaseId) + "</code></span></td>" +
        "<td>" + UI.esc(e.month) + "</td>" +
        '<td class="num"><strong>' + UI.money(Number(e.amount) || 0) + "</strong></td>" +
        "<td>" + UI.esc(e.updatedBy || "—") + '<span class="cell-sub">' + A.fmtDateTime(e.updatedAt) + "</span></td>" +
      "</tr>";
    }).join("");

    const errors = importResult && importResult.errors && importResult.errors.length
      ? '<div class="import-errors"><strong>Skipped rows</strong><ul>' + importResult.errors.map(function (er) {
          return "<li>Line " + er.line + ": " + UI.esc(er.message) + "</li>";
        }).join("") + "</ul></div>"
      : "";
    const resultNote = importResult
      ? '<div class="import-errors"><strong>Import finished.</strong> ' + importResult.imported + " row" + (importResult.imported === 1 ? "" : "s") + " saved, " + importResult.skipped + " skipped.</div>" + errors
      : "";

    root.innerHTML =
      '<div class="page-head">' +
        '<div><div class="eyebrow">Admin</div><h1>Earnings</h1>' +
        '<p class="page-sub">Enter the monthly artist earnings for each release. Artist balances on the Payouts page are calculated from these rows. Real sales reports come from SpaceMedia later.</p></div>' +
        '<div class="page-actions"><a class="btn" href="' + UI.url("admin/payouts/") + '">Payouts</a><a class="btn" href="' + UI.url("admin/") + '">View releases</a></div>' +
      "</div>" +
      UI.demoNotice("These are manual earnings figures. Enter the amount the artist earns for the month (after sailboat's share). A saved row replaces the old amount for the same release and month.") +
      '<div class="finance-grid">' +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">Enter one month</h2><span class="mono-label">Manual</span></div>' +
          '<form id="earning-form" class="stack" novalidate>' +
            '<div class="field"><label class="label" for="earn-release">Release</label><select class="select" id="earn-release">' + (relOptions || '<option value="">No releases yet</option>') + "</select></div>" +
            '<div class="admin-form-row">' +
              '<div class="field"><label class="label" for="earn-month">Month</label><input class="input" id="earn-month" type="month" value="' + monthNow() + '"></div>' +
              '<div class="field"><label class="label" for="earn-amount">Artist earnings <span class="opt">USD</span></label><input class="input" id="earn-amount" type="number" min="0" step="0.01" placeholder="0.00"></div>' +
            "</div>" +
            '<p class="error" id="earn-error" role="alert"></p>' +
            '<div class="form-actions"><button type="submit" class="btn btn--red" id="earn-save">Save earnings</button><span class="hint">Use whole dollars and cents. Month = the month the streams happened.</span></div>' +
          "</form>" +
        "</div>" +
        '<div class="panel">' +
          '<div class="panel-head"><h2 class="panel-title">CSV import</h2><span class="mono-label">Bulk</span></div>' +
          '<p class="hint" style="margin-bottom:10px">Columns: <code class="mono">release_id,month,amount</code>. One row per release and month. Example:<br><code class="mono">rel_night_ferry,2026-11,240.80</code></p>' +
          '<div class="field"><label class="label" for="csv-file">Pick a CSV file <span class="opt">Optional</span></label><input class="input" id="csv-file" type="file" accept=".csv,text/csv"></div>' +
          '<div class="field"><label class="label" for="csv-text">Or paste CSV rows</label><textarea class="textarea csv-box" id="csv-text" placeholder="release_id,month,amount&#10;rel_night_ferry,2026-11,240.80"></textarea></div>' +
          '<div class="form-actions"><button type="button" class="btn btn--ink" id="csv-import">Import CSV</button><span class="hint">Bad rows are skipped and listed below.</span></div>' +
          resultNote +
        "</div>" +
      "</div>" +
      '<div class="block-title">Recorded earnings (' + earnings.length + ")</div>" +
      (earnings.length
        ? '<div class="table-wrap"><table class="table admin-table"><thead><tr><th>Release</th><th>Month</th><th class="num">Artist earnings</th><th>Last updated</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<div class="empty"><div class="eyebrow">No earnings yet</div><h3>No monthly figures are entered.</h3><p>Use the form or paste CSV rows above. Demo earnings are seeded for the demo artist on a fresh database.</p></div>');

    bind();
  }

  function bind() {
    const form = document.getElementById("earning-form");
    if (form) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const err = document.getElementById("earn-error");
        err.textContent = "";
        const releaseId = document.getElementById("earn-release").value;
        const month = document.getElementById("earn-month").value;
        const amount = document.getElementById("earn-amount").value;
        if (!releaseId) { err.textContent = "Choose a release."; return; }
        if (!/^\d{4}-\d{2}$/.test(month)) { err.textContent = "Pick a month."; return; }
        if (amount === "" || !isFinite(Number(amount)) || Number(amount) < 0) { err.textContent = "Enter an amount of 0 or more."; return; }
        const btn = document.getElementById("earn-save");
        btn.disabled = true;
        const res = await SB.api("POST", "admin/earnings", { releaseId: releaseId, month: month, amount: Number(amount) });
        btn.disabled = false;
        if (!res.ok) { err.textContent = res.error || "Could not save the earnings."; return; }
        UI.toast("Earnings saved.");
        importResult = null;
        await load();
      });
    }
    const file = document.getElementById("csv-file");
    if (file) {
      file.addEventListener("change", function () {
        const f = file.files[0];
        if (!f) return;
        const fr = new FileReader();
        fr.onload = function () { document.getElementById("csv-text").value = String(fr.result || ""); };
        fr.onerror = function () { UI.toast("Could not read that file.", "error"); };
        fr.readAsText(f);
      });
    }
    const imp = document.getElementById("csv-import");
    if (imp) {
      imp.addEventListener("click", async function () {
        const csv = document.getElementById("csv-text").value;
        if (!csv.trim()) { UI.toast("Paste CSV rows or pick a file first.", "error"); return; }
        imp.disabled = true;
        const res = await SB.api("POST", "admin/earnings/import", { csv: csv });
        imp.disabled = false;
        if (!res.ok) { UI.toast(res.error || "Could not import the CSV.", "error"); return; }
        importResult = { imported: res.imported, skipped: res.skipped, errors: res.errors || [] };
        UI.toast(res.imported + " row" + (res.imported === 1 ? "" : "s") + " imported.");
        await load();
      });
    }
  }

  async function load() {
    const res = await SB.api("GET", "admin/earnings");
    if (!res.ok) {
      main.hidden = false;
      if (res.status === 403) { A.denied("admin-earnings-root"); return; }
      root.innerHTML = '<div class="empty"><div class="eyebrow">Could not load earnings</div><h3>Something went wrong.</h3><p>' + UI.esc(res.error || "Try again in a moment.") + "</p></div>";
      return;
    }
    releases = Array.isArray(res.releases) ? res.releases : [];
    earnings = Array.isArray(res.earnings) ? res.earnings : [];
    render();
    main.hidden = false;
  }

  main.hidden = false;
  root.innerHTML = '<div class="panel"><p class="hint">Loading earnings…</p></div>';
  await load();
})();
