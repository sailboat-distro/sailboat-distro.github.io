/* sailboat — API docs page */
(async function () {
  "use strict";
  await SB.init();
  UI.init({ active: "docs" });

  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", async function () {
      const target = document.querySelector(btn.dataset.copy);
      if (!target) return;
      const ok = await UI.copy(target.textContent);
      UI.toast(ok ? "Copied." : "Copy failed. Select the text and copy it by hand.", ok ? undefined : "error");
    });
  });
})();
