/* Sailboat — shared UI: header, footer, formatting, cover art, dialogs. */
(function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const root = document.documentElement.dataset.root || "";
  function url(p) { return root + p; }

  /* -------------------------------- themes --------------------------------- */

  const THEMES = [
    { id: "red", label: "Red" },
    { id: "ember", label: "Ember" },
    { id: "ocean", label: "Ocean" },
    { id: "forest", label: "Forest" },
    { id: "grape", label: "Grape" }
  ];
  const THEME_KEY = "sb-theme";

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  function themeId() {
    const t = document.documentElement.dataset.theme || "";
    return THEMES.some(x => x.id === t) ? t : "red";
  }
  function syncThemeButtons() {
    const cur = themeId();
    document.querySelectorAll(".theme-opt").forEach(b => {
      const on = b.dataset.theme === cur;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
  }
  function applyTheme(id, evt) {
    if (!THEMES.some(x => x.id === id)) id = "red";
    try { localStorage.setItem(THEME_KEY, id); } catch (e) { /* private mode */ }
    const run = () => {
      if (id === "red") document.documentElement.removeAttribute("data-theme");
      else document.documentElement.dataset.theme = id;
      syncThemeButtons();
      window.dispatchEvent(new CustomEvent("sb:theme", { detail: { theme: id } }));
    };
    if (evt && document.startViewTransition && !reducedMotion()) {
      const x = evt.clientX != null ? evt.clientX : window.innerWidth / 2;
      const y = evt.clientY != null ? evt.clientY : window.innerHeight * 0.4;
      document.documentElement.style.setProperty("--vt-x", x + "px");
      document.documentElement.style.setProperty("--vt-y", y + "px");
      document.documentElement.style.viewTransitionName = "theme";
      const done = () => { document.documentElement.style.viewTransitionName = ""; };
      const vt = document.startViewTransition(run);
      if (vt && vt.finished) vt.finished.then(done, done); else done();
    } else {
      run();
    }
  }
  (function initTheme() {
    let saved = "";
    try { saved = localStorage.getItem(THEME_KEY) || ""; } catch (e) { /* private mode */ }
    if (saved !== "red" && THEMES.some(x => x.id === saved)) document.documentElement.dataset.theme = saved;
    else document.documentElement.removeAttribute("data-theme");
  })();

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* ------------------------------ formatting ------------------------------ */

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function money(n, digits) {
    const d = digits == null ? 2 : digits;
    return new Intl.NumberFormat("en-US", { style: "currency", currency: CFG.currency || "USD", minimumFractionDigits: d, maximumFractionDigits: d }).format(Number(n) || 0);
  }
  function num(n) { return new Intl.NumberFormat("en-US").format(Number(n) || 0); }
  function toDate(iso) {
    if (!iso) return null;
    const s = String(iso).length <= 10 ? iso + "T00:00:00" : iso;
    const d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function fmtDate(iso) {
    const d = toDate(iso);
    if (!d) return "—";
    return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  }
  function fmtDateLong(iso) {
    const d = toDate(iso);
    if (!d) return "—";
    return d.getDate() + " " + MONTHS_LONG[d.getMonth()] + " " + d.getFullYear();
  }
  function monthShort(ym, withYear) {
    if (!ym) return "";
    const p = ym.split("-");
    const m = MONTHS[Number(p[1]) - 1] || "";
    return withYear ? m + " ’" + p[0].slice(-2) : m;
  }
  function monthLong(ym) {
    if (!ym) return "";
    const p = ym.split("-");
    return (MONTHS_LONG[Number(p[1]) - 1] || "") + " " + p[0];
  }
  function daysUntil(iso) {
    const d = toDate(iso);
    if (!d) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((d - today) / 86400000);
  }
  function fileSize(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "";
    if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + " KB";
    return (b / (1024 * 1024)).toFixed(1) + " MB";
  }

  /* --------------------------------- logo --------------------------------- */

  const LOGO_SVG = '<svg class="logo-mark" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    '<circle cx="8.5" cy="8.5" r="3" fill="var(--accent)"/>' +
    '<path d="M20 5.5v22.5" stroke="var(--ink)" stroke-width="2"/>' +
    '<path d="M22.5 9 32.5 26h-10z" stroke="var(--ink)" stroke-width="2"/>' +
    '<path d="M17.5 14 10 26h7.5z" fill="var(--ink)"/>' +
    '<path d="M5 28h30l-4 6H9z" stroke="var(--ink)" stroke-width="2"/>' +
    '<path d="M13 37h14" stroke="var(--accent)" stroke-width="2"/></svg>';

  /* ------------------------------ header/footer ---------------------------- */

  const NAV = [
    { key: "home", label: "How it works", href: "#how-it-works" },
    { key: "stores", label: "Stores", href: "#stores" },
    { key: "pricing", label: "Pricing", href: "plans/" },
    { key: "promo", label: "Promo kit", href: "promo/" },
    { key: "calculator", label: "Split calculator", href: "tools/split-calculator/" },
    { key: "docs", label: "API docs", href: "docs/api/" }
  ];

  function renderHeader(active) {
    const host = document.getElementById("site-header");
    if (!host) return;
    const user = SB.currentUser();
    const nav = NAV.map(n => {
      const isActive = active === n.key && n.href.indexOf("#") !== 0;
      return '<a href="' + url(n.href) + '"' + (isActive ? ' class="is-active" aria-current="page"' : "") + ">" + n.label + "</a>";
    }).join("");
    const themeOpts = THEMES.map(t => {
      const on = t.id === themeId();
      return '<button class="theme-opt' + (on ? " is-active" : "") + '" type="button" role="menuitemradio" aria-checked="' + (on ? "true" : "false") + '" data-theme="' + t.id + '">' +
        '<span class="theme-swatch" aria-hidden="true"></span>' + t.label + "</button>";
    }).join("");
    host.className = "site-header";
    host.innerHTML =
      '<div class="container header-inner">' +
        '<a class="brand" href="' + url("") + '" aria-label="Sailboat home">' + LOGO_SVG +
          '<span class="brand-text"><span class="brand-name">SAILBOAT</span><span class="brand-tag">Music distribution</span></span>' +
        "</a>" +
        '<nav class="nav" id="primary-nav" aria-label="Primary">' + nav + "</nav>" +
        '<div class="header-actions">' +
          '<div class="theme-pick">' +
            '<button class="theme-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Color theme" title="Color theme"><span class="theme-btn-ring" aria-hidden="true"></span></button>' +
            '<div class="theme-menu" role="menu" aria-label="Color theme">' + themeOpts + "</div>" +
          "</div>" +
          (user
            ? '<a class="header-link" href="' + url("dashboard/") + '">Dashboard</a>'
            : '<a class="header-link" href="' + url("login/") + '">Log in</a>') +
          '<a class="btn btn--sm btn--ink header-cta" href="' + url(user ? "dashboard/new/" : "signup/") + '">' + (user ? "New release" : "Start free") + "</a>" +
          '<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="primary-nav" aria-label="Open menu"><span></span><span></span></button>' +
        "</div>" +
      "</div>";
    bindHeader();
  }

  function bindHeader() {
    const header = document.getElementById("site-header");
    if (!header) return;
    const btn = header.querySelector(".nav-toggle");
    if (!btn) return;
    function setOpen(open) {
      header.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
    if (!header.dataset.stuckBound) {
      header.dataset.stuckBound = "1";
      const onScroll = () => header.classList.toggle("is-stuck", window.scrollY > 8);
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    btn.addEventListener("click", () => setOpen(!header.classList.contains("is-open")));
    header.querySelectorAll(".nav a").forEach(a => a.addEventListener("click", () => setOpen(false)));

    const pick = header.querySelector(".theme-pick");
    if (pick) {
      const pbtn = pick.querySelector(".theme-btn");
      const setPick = open => {
        pick.classList.toggle("is-open", open);
        pbtn.setAttribute("aria-expanded", open ? "true" : "false");
      };
      pbtn.addEventListener("click", e => {
        e.stopPropagation();
        setPick(!pick.classList.contains("is-open"));
      });
      pick.querySelectorAll(".theme-opt").forEach(opt => {
        opt.addEventListener("click", e => {
          applyTheme(opt.dataset.theme, e);
          setPick(false);
        });
      });
      if (!header.dataset.themeBound) {
        header.dataset.themeBound = "1";
        document.addEventListener("click", e => {
          const open = document.querySelector(".theme-pick.is-open");
          if (!open || open.contains(e.target)) return;
          open.classList.remove("is-open");
          const b = open.querySelector(".theme-btn");
          if (b) b.setAttribute("aria-expanded", "false");
        });
      }
    }
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      setOpen(false);
      const open = document.querySelector(".theme-pick.is-open");
      if (open) {
        open.classList.remove("is-open");
        const b = open.querySelector(".theme-btn");
        if (b) b.setAttribute("aria-expanded", "false");
      }
    });
  }

  function renderFooter() {
    const host = document.getElementById("site-footer");
    if (!host) return;
    const me = SB.currentUser ? SB.currentUser() : null;
    const dashLinks = [["Overview", "dashboard/"], ["Releases", "dashboard/releases/"], ["New release", "dashboard/new/"], ["Royalties", "dashboard/royalties/"], ["Payouts", "dashboard/payouts/"], ["Smart links", "dashboard/links/"], ["Profile", "dashboard/profile/"]];
    if (me && me.isStaff) dashLinks.push(["Admin", "admin/"]);
    const cols = [
      { title: "Sailboat", links: [["How it works", "#how-it-works"], ["Stores", "#stores"], ["Plans & pricing", "plans/"], ["Create account", "signup/"], ["Log in", "login/"]] },
      { title: "Dashboard", links: dashLinks },
      { title: "Tools", links: [["Split calculator", "tools/split-calculator/"], ["Promo kit", "promo/"], ["API docs", "docs/api/"]] },
      { title: "Legal", links: [["Terms of service", "terms/"], ["Privacy policy", "privacy/"]] }
    ];
    const colHtml = cols.map(c =>
      '<div class="footer-col"><div class="footer-title">' + c.title + "</div>" +
      c.links.map(l => '<a href="' + url(l[1]) + '">' + l[0] + "</a>").join("") + "</div>"
    ).join("");
    host.className = "site-footer";
    host.innerHTML =
      '<div class="container">' +
        '<div class="footer-grid">' +
          '<div class="footer-brand">' +
            '<a class="brand" href="' + url("") + '" aria-label="Sailboat home">' + LOGO_SVG +
              '<span class="brand-text"><span class="brand-name">SAILBOAT</span><span class="brand-tag">Music distribution</span></span></a>' +
            '<p>Music distribution for independent artists and labels.</p>' +
          "</div>" + colHtml +
        "</div>" +
        '<div class="footer-bottom">' +
          "<span>" + esc(CFG.brand.copyright) + "</span>" +
          '<span>Questions? <a href="mailto:' + esc(CFG.brand.supportEmail) + '">' + esc(CFG.brand.supportEmail) + "</a></span>" +
        "</div>" +
      "</div>";
  }

  function renderDashNav(active) {
    const host = document.getElementById("dash-nav");
    if (!host) return;
    const items = [
      ["overview", "Overview", "dashboard/"],
      ["releases", "Releases", "dashboard/releases/"],
      ["new", "New release", "dashboard/new/"],
      ["royalties", "Royalties", "dashboard/royalties/"],
      ["payouts", "Payouts", "dashboard/payouts/"],
      ["links", "Smart links", "dashboard/links/"],
      ["profile", "Profile", "dashboard/profile/"]
    ];
    host.className = "dash-nav";
    host.innerHTML = '<div class="container"><nav class="dash-nav-inner" aria-label="Dashboard">' +
      items.map(i => '<a href="' + url(i[2]) + '"' + (active === i[0] ? ' class="is-active" aria-current="page"' : "") + ">" + i[1] + "</a>").join("") +
      '</nav></div>';
    moveNavIndicator(host.querySelector(".dash-nav-inner"));
  }

  // Sliding accent bar under the active dashboard or admin nav link.
  function moveNavIndicator(nav) {
    if (!nav) return;
    let ind = nav.querySelector(".dash-ind");
    if (!ind) {
      ind = document.createElement("span");
      ind.className = "dash-ind";
      ind.setAttribute("aria-hidden", "true");
      nav.appendChild(ind);
    }
    const link = nav.querySelector("a.is-active");
    if (!link) { ind.style.width = "0px"; return; }
    const left = link.offsetLeft;
    const width = link.offsetWidth;
    ind.style.width = width + "px";
    ind.style.transform = "translateX(" + left + "px)";
    const show = () => { if (link.classList.contains("is-active")) { ind.style.width = link.offsetWidth + "px"; ind.style.transform = "translateX(" + link.offsetLeft + "px)"; } };
    if (!nav.dataset.indBound) {
      nav.dataset.indBound = "1";
      window.addEventListener("resize", show);
      nav.addEventListener("scroll", show, { passive: true });
    }
  }
  window.addEventListener("resize", function () {
    document.querySelectorAll(".dash-nav-inner").forEach(moveNavIndicator);
  });

  /* ------------------------------ experience ------------------------------- */

  let experienceStarted = false;
  function startExperience() {
    if (experienceStarted) return;
    experienceStarted = true;
    const calm = reducedMotion();

    // Scroll progress line + back-to-top button.
    const bar = document.createElement("div");
    bar.className = "scroll-progress";
    bar.setAttribute("aria-hidden", "true");
    bar.innerHTML = "<span></span>";
    document.body.appendChild(bar);
    const fill = bar.firstChild;
    const topBtn = document.createElement("button");
    topBtn.type = "button";
    topBtn.className = "to-top";
    topBtn.setAttribute("aria-label", "Back to top");
    topBtn.title = "Back to top";
    topBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    document.body.appendChild(topBtn);
    topBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    });
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const h = document.documentElement.scrollHeight - window.innerHeight;
        const p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
        fill.style.transform = "scaleX(" + p + ")";
        topBtn.classList.toggle("is-on", window.scrollY > 520);
      });
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    if (calm) return;
    document.documentElement.classList.add("has-motion");

    // Click ripples on buttons and controls.
    const HOSTS = ".btn, .store-btn, .icon-btn, .back-link, .header-link, .tab, .theme-opt, .nav-toggle, .chip";
    document.addEventListener("pointerdown", e => {
      const host = e.target.closest && e.target.closest(HOSTS);
      if (!host) return;
      const r = host.getBoundingClientRect();
      const d = Math.max(r.width, r.height) * 2.2;
      const s = document.createElement("span");
      s.className = "ripple";
      s.setAttribute("aria-hidden", "true");
      s.style.width = s.style.height = d + "px";
      s.style.left = (e.clientX - r.left - d / 2) + "px";
      s.style.top = (e.clientY - r.top - d / 2) + "px";
      host.appendChild(s);
      setTimeout(() => s.remove(), 650);
    });

    // Living hero: drifting SVG waves and floating shapes (landing page).
    const hero = document.querySelector(".hero");
    if (hero && !hero.querySelector(".hero-waves")) {
      const waves = document.createElement("div");
      waves.className = "hero-waves";
      waves.setAttribute("aria-hidden", "true");
      waves.innerHTML =
        '<svg viewBox="0 0 1440 220" preserveAspectRatio="none" aria-hidden="true">' +
          '<path class="hw-3" d="M0 150 Q180 110 360 150 T720 150 T1080 150 T1440 150 V220 H0Z"/>' +
          '<path class="hw-2" d="M0 120 Q180 80 360 120 T720 120 T1080 120 T1440 120 V220 H0Z"/>' +
          '<path class="hw-1" d="M0 90 Q180 55 360 90 T720 90 T1080 90 T1440 90 V220 H0Z"/>' +
        "</svg>";
      hero.appendChild(waves);
      ["a", "b", "c"].forEach(function (k) {
        const s = document.createElement("span");
        s.className = "hero-shape hero-shape--" + k;
        s.setAttribute("aria-hidden", "true");
        hero.appendChild(s);
      });
    }

    // Connecting line across the three step cards on the home page.
    const stepsGrid = document.querySelector("#how-it-works .grid-lines--3");
    if (stepsGrid && !stepsGrid.querySelector(".steps-connector")) {
      const line = document.createElement("div");
      line.className = "steps-connector";
      line.setAttribute("aria-hidden", "true");
      stepsGrid.appendChild(line);
      if ("IntersectionObserver" in window) {
        const sio = new IntersectionObserver(function (es) {
          es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); sio.disconnect(); } });
        }, { threshold: 0.25 });
        sio.observe(stepsGrid);
      } else line.classList.add("is-in");
    }

    // Gentle parallax on the hero as the page scrolls (transform only).
    if (hero) {
      const hv = hero.querySelector(".hero-visual");
      const hw = hero.querySelector(".hero-waves");
      let pRaf = 0;
      const parallax = () => {
        pRaf = 0;
        const y = window.scrollY || 0;
        if (y > window.innerHeight * 1.3) return;
        if (hv) hv.style.translate = "0 " + (y * -0.05).toFixed(1) + "px";
        if (hw) hw.style.translate = "0 " + (y * 0.12).toFixed(1) + "px";
      };
      window.addEventListener("scroll", () => { if (!pRaf) pRaf = requestAnimationFrame(parallax); }, { passive: true });
      parallax();
    }

    // Count-up numbers. Handles hero stats, dashboard values and admin counts,
    // including ones rendered later.
    const fmtNum = (v, dec, commas) => {
      const s = dec ? v.toFixed(dec) : String(Math.round(v));
      if (!commas) return s;
      const parts = s.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return parts.join(".");
    };
    function setupCountUp(el) {
      if (!el || el.children.length || el.dataset.countDone) return;
      const raw = el.textContent.trim();
      const m = raw.match(/\d[\d,]*(?:\.\d+)?/);
      if (!m) return;
      const numStr = m[0];
      const target = parseFloat(numStr.replace(/,/g, ""));
      if (!isFinite(target) || target === 0) return;
      el.dataset.countDone = "1";
      const dec = numStr.indexOf(".") >= 0 ? numStr.split(".")[1].length : 0;
      const commas = numStr.indexOf(",") >= 0;
      const before = raw.slice(0, m.index);
      const after = raw.slice(m.index + numStr.length);
      const run = () => {
        const start = performance.now();
        const tick = now => {
          const t = Math.min(1, (now - start) / 1000);
          const eased = 1 - Math.pow(1 - t, 3);
          el.textContent = before + fmtNum(target * eased, dec, commas) + after;
          if (t < 1) requestAnimationFrame(tick);
          else el.textContent = raw;
        };
        requestAnimationFrame(tick);
      };
      if (!("IntersectionObserver" in window)) { run(); return; }
      const io = new IntersectionObserver(es => {
        es.forEach(en => { if (en.isIntersecting) { io.disconnect(); run(); } });
      }, { threshold: 0.35 });
      io.observe(el);
    }

    /* ------------ scroll reveal, stagger, bars, counts (dynamic) ------------ */

    const REVEAL_SEL = [
      ".section-head", ".cell", ".plan-card", ".store-tile", ".faq-item", ".stat-grid > .stat",
      ".panel", ".table-wrap", ".rel-list", ".empty", ".auth-panel", ".auth-aside", ".listen-card",
      ".prose", ".cta-band .container > *", ".block-title", ".detail-section",
      ".calc-grid > *", ".promo-grid > *", ".notice", ".rel-list > *", ".link-row", ".promo-card",
      ".admin-table tbody tr", ".admin-history li", ".split-item", ".detail-main .timeline > *",
      ".media-check", ".admin-count", ".quick-list a", ".store-check"
    ].join(",");
    const revealIO = "IntersectionObserver" in window ? new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("is-in");
          revealIO.unobserve(en.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }) : null;
    const barsIO = "IntersectionObserver" in window ? new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("is-in");
          barsIO.unobserve(en.target);
        }
      });
    }, { threshold: 0.25 }) : null;

    function setupReveal(el) {
      if (!el || el.dataset.revealDone || el.closest(".hero, .wiz-panel, .wiz-steps, .toast-wrap, .scroll-progress")) return;
      if (el.classList.contains("wiz-panel") || el.classList.contains("hero-visual") || el.closest(".hero-copy") || el.matches(".wiz-body")) return;
      el.dataset.revealDone = "1";
      if (!revealIO) return;
      const rect = el.getBoundingClientRect();
      const siblings = el.parentElement ? Array.from(el.parentElement.children) : [el];
      const idx = siblings.indexOf(el);
      el.style.setProperty("--d", Math.min(idx, 9) * 55 + "ms");
      if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) return; // already on screen: no flash
      el.classList.add("reveal");
      revealIO.observe(el);
    }

    // Safety net: anything that still has .reveal but no .is-in after 1.2s is shown.
    // This covers elements drawn off screen, inside a just-unhidden view, or never observed.
    let revealSafetyTimer = 0;
    function revealPendingNow() {
      document.querySelectorAll(".reveal:not(.is-in)").forEach(function (el) { el.classList.add("is-in"); });
    }
    function scheduleRevealSafety() {
      clearTimeout(revealSafetyTimer);
      revealSafetyTimer = setTimeout(revealPendingNow, 1200);
    }

    function motionScan(scope) {
      const root = scope && scope.nodeType === 1 ? scope : document.body;
      if (!root) return;
      if (root.matches && root.matches(REVEAL_SEL)) setupReveal(root);
      root.querySelectorAll(REVEAL_SEL).forEach(setupReveal);
      root.querySelectorAll(".s-big, .stat-value, .count-value").forEach(setupCountUp);
      root.querySelectorAll(".bars, .share").forEach(function (el) {
        if (el.dataset.barsDone) return;
        el.dataset.barsDone = "1";
        if (barsIO) barsIO.observe(el); else el.classList.add("is-in");
      });
      scheduleRevealSafety();
    }

    motionScan(document);

    // Run setupReveal again after each re-render (new rows, cards, panels, unhidden views).
    if (window.MutationObserver) {
      let pending = false;
      const mo = new MutationObserver(function (muts) {
        if (pending) return;
        let hasChange = false;
        for (let i = 0; i < muts.length && !hasChange; i++) {
          if (muts[i].type === "attributes") { hasChange = true; break; }
          for (let k = 0; k < muts[i].addedNodes.length; k++) {
            if (muts[i].addedNodes[k].nodeType === 1) { hasChange = true; break; }
          }
        }
        if (!hasChange) return;
        pending = true;
        requestAnimationFrame(function () {
          pending = false;
          motionScan(document);
          document.querySelectorAll(".dash-nav-inner").forEach(moveNavIndicator);
        });
      });
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    }

    // Gentle 3D tilt of the hero mock card with the pointer.
    const visual = document.querySelector(".hero-visual");
    const mock = visual && visual.querySelector(".mock");
    if (visual && mock && window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      visual.style.perspective = "1100px";
      let raf = 0;
      visual.addEventListener("pointermove", e => {
        const r = visual.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          mock.style.transform = "rotateX(" + (-py * 7).toFixed(2) + "deg) rotateY(" + (px * 9).toFixed(2) + "deg)";
        });
      });
      visual.addEventListener("pointerleave", () => {
        cancelAnimationFrame(raf);
        mock.style.transform = "";
      });
    }

    // Spotlight follows the pointer on the featured plan card.
    document.addEventListener("pointermove", e => {
      const card = e.target.closest && e.target.closest(".plan-card--featured");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", (e.clientX - r.left) + "px");
      card.style.setProperty("--my", (e.clientY - r.top) + "px");
    }, { passive: true });

    // Highlight the nav link for the section in the middle of the screen.
    const navLinks = Array.from(document.querySelectorAll("#site-header .nav a")).filter(a => (a.getAttribute("href") || "").indexOf("#") >= 0);
    if (navLinks.length && "IntersectionObserver" in window) {
      const map = {};
      navLinks.forEach(a => {
        const id = (a.getAttribute("href") || "").split("#")[1];
        const sec = id && document.getElementById(id);
        if (sec) map[id] = { link: a, sec: sec };
      });
      const ids = Object.keys(map);
      if (ids.length) {
        const setActive = id => {
          navLinks.forEach(a => a.classList.remove("is-active"));
          if (id && map[id]) map[id].link.classList.add("is-active");
        };
        const io = new IntersectionObserver(es => {
          es.forEach(en => { if (en.isIntersecting) setActive(en.target.id); });
        }, { rootMargin: "-40% 0px -55% 0px" });
        ids.forEach(id => io.observe(map[id].sec));
        window.addEventListener("scroll", () => { if (window.scrollY < 200) setActive(""); }, { passive: true });
      }
    }
  }

  function init(opts) {
    opts = opts || {};
    renderHeader(opts.active || "");
    renderFooter();
    if (opts.dash) renderDashNav(opts.dash);
    startExperience();
  }

  /* ------------------------------- statuses ------------------------------- */

  const STATUS = { draft: "Draft", in_review: "In review", approved: "Approved", changes_requested: "Changes requested", live: "Live", taken_down: "Taken down" };
  function statusPill(s) {
    return '<span class="pill pill--' + esc(s) + '">' + esc(STATUS[s] || s) + "</span>";
  }

  /* ------------------------------- cover art ------------------------------- */

  function isLight(hex) {
    const h = String(hex || "").replace("#", "");
    const n = h.length === 3 ? h.split("").map(c => c + c).join("") : h;
    if (n.length < 6) return false;
    const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150;
  }

  function coverSVG(rel) {
    const c = (rel && rel.cover) || {};
    const pattern = c.pattern || "ferry";
    const bg = c.bg || "#0a0a0c";
    const ac = c.accent || "#e0362f";
    const fg = isLight(bg) ? "#0a0a0c" : "#ffffff";
    let art = "";
    if (pattern === "static") {
      art = '<g fill="none" stroke="' + fg + '" stroke-width="1.8">' +
        '<polyline points="0,22 7,15 14,22 21,15 28,22 35,15 42,22 49,15 56,22 63,15 70,22 77,15 84,22 91,15 98,22 105,15"/>' +
        '<polyline points="0,36 7,29 14,36 21,29 28,36 35,29 42,36 49,29 56,36 63,29 70,36 77,29 84,36 91,29 98,36 105,29"/>' +
        '<polyline points="0,50 7,43 14,50 21,43 28,50 35,43 42,50 49,43 56,50 63,43 70,50 77,43 84,50 91,43 98,50 105,43"/></g>' +
        '<circle cx="50" cy="72" r="16" fill="' + bg + '" stroke="' + fg + '" stroke-width="1.8"/>' +
        '<circle cx="50" cy="72" r="5" fill="#ffffff"/>' +
        '<path d="M0 93 H100" stroke="' + fg + '" stroke-width="1.8"/>';
    } else if (pattern === "waves") {
      art = '<circle cx="73" cy="24" r="11" fill="' + ac + '"/>' +
        '<path d="M0 38 H100" stroke="' + fg + '" stroke-width="1" stroke-opacity=".5"/>' +
        '<g fill="none" stroke="' + fg + '" stroke-width="1.6">' +
        '<path d="M0 52 q12 -10 25 0 t25 0 t25 0 t25 0 t25 0"/>' +
        '<path d="M0 66 q12 -10 25 0 t25 0 t25 0 t25 0 t25 0"/>' +
        '<path d="M0 80 q12 -10 25 0 t25 0 t25 0 t25 0 t25 0"/>' +
        '<path d="M0 94 q12 -10 25 0 t25 0 t25 0 t25 0 t25 0"/></g>';
    } else if (pattern === "lantern") {
      art = '<g fill="none" stroke="' + fg + '" stroke-width="1.2" stroke-opacity=".8"><path d="M20 0 V18 M50 0 V10 M80 0 V26"/></g>' +
        '<g fill="' + fg + '" stroke="' + fg + '" stroke-width="1.3">' +
        '<rect x="10" y="18" width="20" height="26" rx="3" fill-opacity=".14"/>' +
        '<rect x="40" y="10" width="20" height="26" rx="3" fill-opacity=".14"/>' +
        '<rect x="70" y="26" width="20" height="26" rx="3" fill-opacity=".14"/></g>' +
        '<g fill="' + ac + '"><rect x="17" y="27" width="6" height="9" rx="1"/><rect x="47" y="19" width="6" height="9" rx="1"/><rect x="77" y="35" width="6" height="9" rx="1"/></g>' +
        '<path d="M8 88 q10 -8 20 0 t20 0 t20 0 t20 0" fill="none" stroke="' + fg + '" stroke-width="1" stroke-opacity=".5"/>';
    } else if (pattern === "harbor") {
      art = '<g fill="' + fg + '">' +
        '<rect x="8" y="62" width="9" height="38"/><rect x="21" y="48" width="9" height="52"/><rect x="34" y="70" width="9" height="30"/>' +
        '<rect x="60" y="56" width="9" height="44"/><rect x="73" y="66" width="9" height="34"/><rect x="86" y="44" width="9" height="56"/></g>' +
        '<rect x="46" y="46" width="12" height="54" fill="' + ac + '"/>' +
        '<circle cx="24" cy="22" r="8" fill="none" stroke="' + ac + '" stroke-width="2"/>' +
        '<path d="M0 82 H100" stroke="' + fg + '" stroke-width="1" stroke-opacity=".4"/>';
    } else if (pattern === "signal") {
      const bars = [[12, 20], [24, 34], [36, 50], [48, 26], [60, 42], [72, 18], [84, 30]];
      art = '<g fill="' + fg + '">' + bars.map(b => '<rect x="' + b[0] + '" y="' + (82 - b[1]) + '" width="7" height="' + b[1] + '"/>').join("") + "</g>" +
        '<path d="M0 44 H100" stroke="' + ac + '" stroke-width="1.6" stroke-dasharray="4 4"/>' +
        '<circle cx="50" cy="44" r="6" fill="' + ac + '"/>' +
        '<path d="M8 82 H92" stroke="' + fg + '" stroke-width="1.4"/>';
    } else {
      art = '<circle cx="74" cy="24" r="12" fill="' + ac + '"/>' +
        '<path d="M6 80 H94 M14 88 H86 M24 95 H76" stroke="' + fg + '" stroke-opacity=".45" stroke-width="1"/>' +
        '<path d="M50 12 V68" stroke="' + fg + '" stroke-width="1.6"/>' +
        '<path d="M52.5 20 72 66 H52.5 Z" fill="none" stroke="' + fg + '" stroke-width="1.6"/>' +
        '<path d="M47.5 28 33 66 H47.5 Z" fill="' + fg + '"/>' +
        '<path d="M26 69 H76 L67 79 H35 Z" fill="' + ac + '"/>';
    }
    return '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cover art for ' + esc(rel && rel.title || "release") + '">' +
      '<rect width="100" height="100" fill="' + esc(bg) + '"/>' + art + "</svg>";
  }

  function cover(rel, cls) {
    let src = "";
    if (rel.coverKey && window.SB && SB.coverUrl) src = SB.coverUrl(rel.coverKey);
    else if (rel.coverDataUrl) src = rel.coverDataUrl;
    const inner = src
      ? '<img src="' + esc(src) + '" alt="Cover art for ' + esc(rel.title) + '" loading="lazy">'
      : coverSVG(rel);
    return '<div class="cover ' + (cls || "") + '">' + inner + "</div>";
  }

  /* ---------------------------- release helpers ---------------------------- */

  function smartLink(rel) {
    // Resolve against the current page so the link is always a full, correct URL
    // (works for folder pages, GitHub Pages project sites and custom domains).
    return new URL(url("listen/") + "?r=" + encodeURIComponent(rel.slug || rel.id), location.href).href;
  }

  function shortLink(rel) {
    return "…/listen/?r=" + (rel.slug || rel.id);
  }

  function releaseRow(rel) {
    const rep = SB.reportFor(rel);
    const feat = rel.featuring ? " feat. " + esc(rel.featuring) : "";
    const earnTxt = rep.totalEarnings ? money(rep.totalEarnings) : (rep.monthly.length ? money(0) : "—");
    return '<a class="rel-row" href="' + url("dashboard/release/") + "?id=" + encodeURIComponent(rel.id) + '">' +
      cover(rel, "cover--thumb") +
      '<div class="rel-main"><div class="rel-title">' + esc(rel.title) + "</div>" +
        '<div class="rel-meta">' + esc(rel.artist) + feat + " · " + esc(rel.genre || "No genre") + " · " + fmtDate(rel.releaseDate) +
        ((rel.tracks && rel.tracks.length > 1) ? " · " + rel.tracks.length + " tracks" : "") + "</div></div>" +
      '<div class="rel-col"><span class="rel-col-label">Reports</span><span class="rel-col-val">' + (rep.monthly.length ? rep.monthly.length + (rep.monthly.length === 1 ? " month" : " months") : "—") + "</span></div>" +
      '<div class="rel-col"><span class="rel-col-label">Earnings</span><span class="rel-col-val">' + earnTxt + "</span></div>" +
      '<div class="rel-status">' + statusPill(rel.status) + "</div>" +
      '<span class="rel-arrow" aria-hidden="true">→</span>' +
    "</a>";
  }

  function barChart(monthly, label) {
    if (!monthly || !monthly.length) {
      return '<div class="chart-empty">No royalty data yet. Your chart appears here after the first report.</div>';
    }
    const data = monthly.slice(-10);
    const max = Math.max.apply(null, data.map(m => m.earnings).concat([0.01]));
    const bars = data.map((m, i) =>
      '<div class="bar-col" title="' + esc(monthLong(m.month)) + ": " + money(m.earnings) + " · " + num(m.streams) + ' streams">' +
        '<div class="bar' + (i === data.length - 1 ? " is-last" : "") + '" style="height:' + Math.max(2, Math.round(m.earnings / max * 100)) + '%"></div>' +
      "</div>"
    ).join("");
    const labels = data.map((m, i) =>
      "<span>" + esc(monthShort(m.month, i === 0 || m.month.slice(5) === "01")) + "</span>"
    ).join("");
    return '<div class="bars" role="img" aria-label="' + esc(label || "Monthly earnings") + '">' + bars + "</div>" +
      '<div class="bar-labels">' + labels + "</div>";
  }

  /* ------------------------------ small widgets ---------------------------- */

  function note(html, tag, plain) {
    return '<div class="notice' + (plain ? " notice--plain" : "") + '"><span class="notice-tag">' + esc(tag || "Note") + "</span><div>" + html + "</div></div>";
  }
  function skeleton(rows) {
    const n = rows || 3;
    let out = '<div class="skeleton-wrap" aria-hidden="true">';
    for (let i = 0; i < n; i++) out += '<div class="skeleton skeleton--row"></div>';
    return out + "</div>";
  }

  function toast(msg, kind) {
    let wrap = document.getElementById("toast-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "toast-wrap";
      wrap.className = "toast-wrap";
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const t = document.createElement("div");
    t.className = "toast" + (kind === "error" ? " toast--error" : "");
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add("is-out"); setTimeout(() => t.remove(), 250); }, 3600);
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function confirm(opts) {
    return new Promise(resolve => {
      const back = document.createElement("div");
      back.className = "modal-backdrop";
      back.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
        '<div class="modal-kicker">' + esc(opts.kicker || "Please confirm") + "</div>" +
        '<h2 id="modal-title">' + esc(opts.title || "Are you sure?") + "</h2>" +
        "<p>" + esc(opts.body || "") + "</p>" +
        '<div class="modal-actions">' +
          '<button type="button" class="btn" data-act="cancel">' + esc(opts.cancelText || "Cancel") + "</button>" +
          '<button type="button" class="btn ' + (opts.danger ? "btn--red" : "btn--ink") + '" data-act="ok">' + esc(opts.confirmText || "Confirm") + "</button>" +
        "</div></div>";
      function done(v) { back.remove(); document.removeEventListener("keydown", onKey); resolve(v); }
      function onKey(e) { if (e.key === "Escape") done(false); }
      back.addEventListener("click", e => { if (e.target === back) done(false); });
      back.querySelector('[data-act="cancel"]').addEventListener("click", () => done(false));
      back.querySelector('[data-act="ok"]').addEventListener("click", () => done(true));
      document.addEventListener("keydown", onKey);
      document.body.appendChild(back);
      back.querySelector('[data-act="ok"]').focus();
    });
  }

  /* --------------------------------- plans --------------------------------- */

  function priceText(plan) {
    const n = Number(plan.price) || 0;
    if (n === 0) return "$0";
    return "$" + (n % 1 === 0 ? String(n) : n.toFixed(2));
  }

  // Plan facts shown in the dashboard and profile plan panels. Core rules and
  // limits come straight from the plan object in config.js.
  function planFacts(plan) {
    const rows = [
      ["Price", priceText(plan) + (plan.price === 0 ? " · " + plan.priceNote : " " + plan.priceNote)],
      ["Royalty share", plan.keep + "%"],
      ["Tracks per release", plan.maxTracks == null ? "Unlimited" : "Up to " + plan.maxTracks],
      ["Releases", plan.releaseLimit == null ? "Unlimited" : plan.releaseLimit + " every " + (plan.releaseWindowDays || 7) + " days"],
      ["Label name", plan.customLabel ? "Your own label name" : plan.labelName + " (fixed)"]
    ];
    const perks = [];
    if (plan.splits) perks.push("Royalty splits with collaborators");
    if (plan.smartLinks) perks.push("Smart link per release");
    if (plan.artists == null) perks.push("Unlimited artists on one account");
    else if (plan.artists > 1) perks.push("Up to " + plan.artists + " artists on one account");
    if (plan.priorityReview) perks.push("Priority review");
    if (plan.teamSeats > 1) perks.push(plan.teamSeats + " team seats");
    if (plan.api) perks.push("API access");
    if (plan.fasterPayouts) perks.push("Faster payouts");
    if (plan.pitchHelp) perks.push("Playlist pitching help");
    if (plan.dedicatedSupport) perks.push("Dedicated support line");
    return { rows: rows, perks: perks };
  }

  function planCard(plan, ctaHref) {
    return '<article class="plan-card' + (plan.featured ? " plan-card--featured" : "") + '">' +
      '<div class="plan-top"><span>' + esc(plan.index) + " / " + esc(plan.name) + "</span>" +
        (plan.featured ? '<span class="plan-flag">Most popular</span>' : "") + "</div>" +
      '<h3 class="plan-name">' + esc(plan.name) + "</h3>" +
      '<p class="plan-short">' + esc(plan.short) + "</p>" +
      '<div class="plan-price"><strong>' + priceText(plan) + "</strong><small>" + esc(plan.priceNote) + "</small></div>" +
      '<p class="plan-tagline">' + esc(plan.tagline) + "</p>" +
      '<ul class="plan-feats">' + plan.highlights.map(h => "<li>" + esc(h) + "</li>").join("") + "</ul>" +
      '<a class="btn ' + (plan.featured ? "btn--red" : "btn--ink") + ' btn--block plan-cta" href="' + ctaHref + '">' + esc(plan.cta) + "</a>" +
      '<div class="plan-foot">Billed monthly in USD · cancel anytime</div>' +
    "</article>";
  }

  window.UI = {
    url, esc, money, num, fmtDate, fmtDateLong, monthShort, monthLong, daysUntil, fileSize,
    LOGO_SVG, init, statusPill, STATUS, cover, coverSVG, smartLink, shortLink, releaseRow,
    barChart, note, skeleton, toast, copy, confirm, priceText, planFacts, planCard, moveNavIndicator
  };
})();
