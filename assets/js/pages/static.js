/* Sailboat — shared init for static pages (terms, privacy) */
(async function () {
  "use strict";
  await SB.init();
  UI.init({ active: "" });
})();
