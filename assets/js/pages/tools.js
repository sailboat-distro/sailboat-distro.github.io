/* Sailboat — royalty split calculator */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  UI.init({ active: "calculator" });
  const $ = function (id) { return document.getElementById(id); };

  let splits = [
    { name: "Artist", role: "Primary artist", percent: 60 },
    { name: "Producer", role: "Producer", percent: 40 }
  ];

  function fmtPct(n) { return String(Math.round(Number(n) * 100) / 100); }
  function sum() { return Math.round(splits.reduce(function (a, s) { return a + (Number(s.percent) || 0); }, 0) * 100) / 100; }
  function getAmount() {
    const v = parseFloat($("calc-amount").value);
    return isFinite(v) && v > 0 ? v : 0;
  }

  function renderRows() {
    $("calc-rows").innerHTML = splits.map(function (s, i) {
      return '<div class="split-edit" data-i="' + i + '">' +
        '<input class="input" type="text" data-field="name" maxlength="60" placeholder="Name" value="' + UI.esc(s.name) + '" aria-label="Name ' + (i + 1) + '">' +
        '<select class="select" data-field="role" aria-label="Role">' + CFG.roles.map(function (r) {
          return '<option value="' + UI.esc(r) + '"' + (r === s.role ? " selected" : "") + ">" + UI.esc(r) + "</option>";
        }).join("") + "</select>" +
        '<input class="input pct" type="number" data-field="percent" min="0" max="100" step="0.01" inputmode="decimal" value="' + fmtPct(s.percent) + '" aria-label="Share percent">' +
        '<button type="button" class="icon-btn" data-act="remove" aria-label="Remove row"' + (splits.length <= 1 ? " disabled" : "") + ">×</button>" +
      "</div>";
    }).join("");
  }

  function update() {
    const total = sum();
    const amount = getAmount();
    const el = $("calc-total");
    const ok = Math.abs(total - 100) <= 0.01;
    el.classList.toggle("is-bad", !ok);
    let note = "OK — adds up to 100%";
    if (!ok) note = total < 100 ? fmtPct(100 - total) + "% left to assign" : fmtPct(total - 100) + "% over 100%";
    el.innerHTML = "<span>Total allocated</span><strong>" + fmtPct(total) + "%</strong><span>" + note + "</span>";

    $("calc-amount-note").textContent = UI.money(amount);

    // First row takes the rounding difference so the parts always add up
    let othersSum = 0;
    const amounts = splits.map(function (s, i) {
      if (i === 0) return 0;
      const a = SB.round2(amount * (Number(s.percent) || 0) / 100);
      othersSum += a;
      return a;
    });
    amounts[0] = SB.round2(amount - othersSum);
    const allocated = SB.round2(amounts.reduce(function (a, b) { return a + b; }, 0));

    $("calc-results").innerHTML = splits.map(function (s, i) {
      const pct = Math.max(0, Math.min(100, Number(s.percent) || 0));
      return '<div class="result-item">' +
        '<div class="result-head"><span class="result-name">' + UI.esc(s.name || "Unnamed") + '</span><span class="result-amt">' + UI.money(amounts[i]) + "</span></div>" +
        '<div class="result-sub">' + UI.esc(s.role || "Collaborator") + " · " + fmtPct(pct) + "%</div>" +
        '<span class="share share--red"><span style="width:' + pct + '%"></span></span>' +
      "</div>";
    }).join("") +
    '<div class="result-total"><span>Total for 100%</span><strong>' + UI.money(allocated) + "</strong></div>";
  }

  $("calc-amount").addEventListener("input", update);

  $("calc-rows").addEventListener("input", function (e) {
    const row = e.target.closest(".split-edit");
    if (!row) return;
    const i = Number(row.dataset.i);
    const field = e.target.dataset.field;
    if (field === "percent") {
      let v = parseFloat(e.target.value);
      if (!isFinite(v)) v = 0;
      splits[i].percent = Math.max(0, Math.min(100, v));
    } else if (field === "name" || field === "role") {
      splits[i][field] = e.target.value;
    }
    $("calc-error").textContent = "";
    update();
  });

  $("calc-rows").addEventListener("click", function (e) {
    const btn = e.target.closest('[data-act="remove"]');
    if (!btn) return;
    if (splits.length <= 1) return;
    splits.splice(Number(btn.closest(".split-edit").dataset.i), 1);
    renderRows();
    update();
  });

  $("calc-add").addEventListener("click", function () {
    splits.push({ name: "", role: "Songwriter", percent: 0 });
    renderRows();
    update();
    const inputs = $("calc-rows").querySelectorAll('[data-field="name"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  $("calc-even").addEventListener("click", function () {
    const n = splits.length;
    if (!n) return;
    if (n === 1) { splits[0].percent = 100; }
    else {
      const base = Math.floor((100 / n) * 100) / 100;
      let used = 0;
      for (let i = 1; i < n; i++) { splits[i].percent = base; used += base; }
      splits[0].percent = Math.round((100 - used) * 100) / 100;
    }
    renderRows();
    update();
  });

  function checkReady() {
    const err = $("calc-error");
    err.textContent = "";
    if (!splits.length) { err.textContent = "Add at least one person."; return false; }
    if (splits.some(function (s) { return !s.name.trim(); })) { err.textContent = "Add a name for every row."; return false; }
    if (Math.abs(sum() - 100) > 0.01) { err.textContent = "Shares must add up to 100%. Right now they add up to " + fmtPct(sum()) + "%."; return false; }
    return true;
  }

  $("calc-copy").addEventListener("click", async function () {
    if (!checkReady()) return;
    const amount = getAmount();
    const lines = ["Royalty split — " + UI.money(amount)];
    let othersSum = 0;
    splits.forEach(function (s, i) {
      let a;
      if (i === 0) a = 0;
      else { a = SB.round2(amount * (Number(s.percent) || 0) / 100); othersSum += a; }
      lines.push("• " + s.name.trim() + " (" + (s.role || "Collaborator") + "): " + fmtPct(s.percent) + "% — " + UI.money(i === 0 ? SB.round2(amount - othersSum) : a));
    });
    lines.push("Total: " + fmtPct(sum()) + "%");
    const ok = await UI.copy(lines.join("\n"));
    UI.toast(ok ? "Split summary copied." : "Copy failed. Select the text and copy it by hand.", ok ? undefined : "error");
  });

  $("calc-use").addEventListener("click", function () {
    if (!checkReady()) return;
    try {
      sessionStorage.setItem("sailboat.v1.pendingSplits", JSON.stringify(splits.map(function (s) {
        return { name: s.name.trim(), role: s.role, percent: Number(s.percent) || 0 };
      })));
    } catch (e) { /* ignore */ }
    location.href = UI.url("dashboard/new/");
  });

  renderRows();
  update();
})();
