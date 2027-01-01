/* Sailboat — promo kit page */
(async function () {
  "use strict";
  await SB.init();
  UI.init({ active: "promo" });

  const btn = document.getElementById("copy-template");
  const tpl = document.getElementById("pitch-template");
  if (btn && tpl) {
    btn.addEventListener("click", async function () {
      const ok = await UI.copy(tpl.textContent);
      UI.toast(ok ? "Pitch template copied. Fill in the brackets." : "Copy failed. Select the text and copy it by hand.", ok ? undefined : "error");
    });
  }
})();
