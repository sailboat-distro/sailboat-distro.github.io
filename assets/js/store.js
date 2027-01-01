/* Sailboat — browser data layer.
 * Talks to the Sailboat server (/api/*), which stores accounts, sessions,
 * releases and payouts in Postgres. After SB.init() the session user, the
 * user's releases and payouts are kept in a small in-page cache, so pages can
 * read them synchronously. Changes go through async calls that return
 * { ok, ...value, error?, errors? }.
 */
(function () {
  "use strict";
  const CFG = window.SAILBOAT;
  const RULES = window.SailboatRules;
  const REPORT = window.SailboatReport;
  const root = document.documentElement.dataset.root || "";
  const MONTH_END = REPORT.MONTH_END;

  const state = { user: null, releases: [], payouts: [], earnings: [], payments: [], planRequests: [], publicRelease: null, loadError: "" };
  let initPromise = null;

  function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function pad(n, len) { return String(n).padStart(len, "0"); }
  function uid(prefix) { return prefix + "_" + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 5); }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function slugify(s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }
  function todayISO() {
    const d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1, 2) + "-" + pad(d.getDate(), 2);
  }
  function addDays(days, fromISO) {
    const base = fromISO ? new Date(fromISO + "T00:00:00") : new Date();
    base.setDate(base.getDate() + Number(days || 0));
    return base.getFullYear() + "-" + pad(base.getMonth() + 1, 2) + "-" + pad(base.getDate(), 2);
  }

  /* -------------------------------- network ------------------------------- */

  // Full API URL. On GitHub Pages the API lives on the Render backend
  // (CFG.apiBase); in local dev it is the same origin.
  function apiUrl(path) {
    const clean = String(path || "").replace(/^\/+/, "");
    if (CFG.apiBase) return CFG.apiBase + "/api/" + clean;
    return new URL(root + "api/" + clean, location.href).href;
  }

  // Calls the Sailboat API. Never throws: failures come back as { ok:false, error }.
  async function api(method, path, body) {
    try {
      const res = await fetch(apiUrl(path), {
        method: method,
        credentials: CFG.apiBase ? "include" : "same-origin",
        cache: "no-store",
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: (data && data.error) || ("Request failed (" + res.status + "). Try again."),
          errors: (data && data.errors) || null
        };
      }
      return Object.assign({ ok: true }, data || {});
    } catch (e) {
      return { ok: false, status: 0, error: "Could not reach the Sailboat server. Check your connection and try again." };
    }
  }

  async function refresh() {
    const res = await api("GET", "bootstrap");
    if (res.ok) {
      state.user = res.user || null;
      state.releases = Array.isArray(res.releases) ? res.releases : [];
      state.payouts = Array.isArray(res.payouts) ? res.payouts : [];
      state.earnings = Array.isArray(res.earnings) ? res.earnings : [];
      state.planRequests = Array.isArray(res.planRequests) ? res.planRequests : [];
      state.loadError = "";
    } else if (state.loadError !== res.error) {
      state.loadError = res.error;
    }
    return res;
  }

  // Load the session and the user's data once per page. Call at the top of
  // every page script, before reading SB.currentUser() or calling SB.requireAuth().
  function init() {
    if (!initPromise) initPromise = refresh();
    return initPromise;
  }

  /* ----------------------------- users / auth ----------------------------- */

  function currentUser() { return state.user; }

  async function login(email, password) {
    const res = await api("POST", "auth/login", { email: String(email || ""), password: String(password || "") });
    if (!res.ok) return res;
    await refresh();
    return { ok: true, user: state.user };
  }

  async function signup(data) {
    const res = await api("POST", "auth/signup", {
      name: data && data.name, email: data && data.email, password: data && data.password,
      plan: data && data.plan, country: data && data.country
    });
    if (!res.ok) return res;
    await refresh();
    return { ok: true, user: state.user, planRequest: res.planRequest || null };
  }

  async function logout() {
    const res = await api("POST", "auth/logout");
    state.user = null;
    state.releases = [];
    state.payouts = [];
    state.earnings = [];
    state.planRequests = [];
    state.payments = [];
    state.publicRelease = null;
    return res.ok ? { ok: true } : res;
  }

  async function updateUser(patch) {
    const res = await api("PATCH", "profile", patch || {});
    if (res.ok && res.user) state.user = res.user;
    return res;
  }

  function requireAuth() {
    const u = currentUser();
    if (!u) {
      const here = location.pathname + location.search;
      location.replace(root + "login/?next=" + encodeURIComponent(here));
      return null;
    }
    return u;
  }

  /* ------------------------------- plans ---------------------------------- */

  function planFor(user) { return RULES.planFor(CFG, user); }
  function planLimits(plan) { return RULES.planLimits(plan); }
  function planLabelName(plan, artist) { return RULES.planLabelName(plan, artist); }
  function planSummary(plan) { return RULES.planSummary(plan); }
  function earliestReleaseDate(plan, today) { return RULES.earliestReleaseDate(plan, today); }
  function checkReleaseAllowed(user, rel) { return RULES.checkReleaseAllowed(CFG, user, rel, allReleases()); }

  /* ------------------------------ releases -------------------------------- */

  function allReleases() { return state.releases; }
  function listReleases(userId) {
    return allReleases().filter(function (r) { return r.userId === userId; })
      .sort(function (a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); });
  }
  function getRelease(id) { return allReleases().find(function (r) { return r.id === id; }) || null; }
  function findBySlug(slug) {
    return allReleases().find(function (r) { return r.slug === slug; }) ||
      (state.publicRelease && state.publicRelease.slug === slug ? state.publicRelease : null);
  }

  // Loads a public release (any artist) for the smart link page.
  async function loadPublicRelease(slug) {
    state.publicRelease = null;
    if (!slug) return null;
    const res = await api("GET", "public/release?slug=" + encodeURIComponent(slug));
    state.publicRelease = res.ok ? res.release : null;
    return state.publicRelease;
  }

  // Suggested slug for the wizard preview. The server assigns the final slug.
  function uniqueSlug(artist, title, excludeId) {
    const base = slugify((artist || "artist") + " " + (title || "release")) || "release";
    const taken = new Set(allReleases().filter(function (r) { return r.id !== excludeId; }).map(function (r) { return r.slug; }));
    let slug = base, n = 2;
    while (taken.has(slug)) { slug = base + "-" + n; n++; }
    return slug;
  }

  function cacheRelease(rel) {
    const i = state.releases.findIndex(function (r) { return r.id === rel.id; });
    if (i >= 0) state.releases[i] = rel; else state.releases.unshift(rel);
  }

  // Create or update a draft, or submit it for review (rel.status === "in_review").
  async function saveRelease(rel) {
    const payload = clone(rel);
    const res = await api("POST", "releases", payload);
    if (!res.ok) return res;
    cacheRelease(res.release);
    return { ok: true, release: res.release };
  }

  async function deleteRelease(id) {
    const res = await api("DELETE", "releases/" + encodeURIComponent(id));
    if (!res.ok) return res;
    state.releases = state.releases.filter(function (r) { return r.id !== id; });
    return { ok: true };
  }

  // action: "approve" | "takedown" | "relist"
  async function releaseAction(id, action) {
    const res = await api("POST", "releases/" + encodeURIComponent(id) + "/action", { action: action });
    if (!res.ok) return res;
    cacheRelease(res.release);
    return { ok: true, release: res.release };
  }

  function newUPC() {
    let s = "85";
    for (let i = 0; i < 10; i++) s += Math.floor(Math.random() * 10);
    return s;
  }
  function newISRC() {
    const yy = String(new Date().getFullYear()).slice(-2);
    return "QZ-SLB-" + yy + "-" + pad(Math.floor(Math.random() * 100000), 5);
  }

  function coverPresets() {
    return [
      { pattern: "ferry", bg: "#0a0a0c", accent: "#e0362f" },
      { pattern: "waves", bg: "#ffffff", accent: "#e0362f" },
      { pattern: "static", bg: "#e0362f", accent: "#0a0a0c" },
      { pattern: "harbor", bg: "#ffffff", accent: "#e0362f" },
      { pattern: "lantern", bg: "#0a0a0c", accent: "#e0362f" },
      { pattern: "signal", bg: "#0a0a0c", accent: "#e0362f" }
    ];
  }
  function randomCover() {
    const list = coverPresets();
    return clone(list[Math.floor(Math.random() * list.length)]);
  }

  /* ------------------------------- royalties ------------------------------ */

  function reportFor(rel) { return REPORT.reportFor(rel, state.earnings); }
  function earningsFor(relId) {
    return state.earnings.filter(function (e) { return e.releaseId === relId; }).slice().sort(function (a, b) { return String(a.month).localeCompare(String(b.month)); });
  }

  function accountSummary(userId) {
    const rels = listReleases(userId);
    const payouts = state.payouts.filter(function (p) { return p.userId === userId; });
    return REPORT.summarize(rels, payouts, state.earnings);
  }

  function listPayouts(userId) {
    return state.payouts.filter(function (p) { return p.userId === userId; })
      .sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : (a.id < b.id ? 1 : -1)); });
  }

  /* ---------------------------- object storage ---------------------------- */

  // Upload a file to Neon Object Storage (S3) through a short-lived presigned
  // URL from the API, then let the server finish it (WAV -> FLAC for audio).
  // Returns { ok:true, file:{ key, format, size, originalSize, converted, name } }.
  async function uploadFile(kind, blob, filename) {
    if (!blob) return { ok: false, error: "No file selected." };
    const contentType = blob.type || (kind === "audio" ? "audio/wav" : "image/webp");
    const init = await api("POST", "uploads/init", { kind: kind, filename: filename || "file", contentType: contentType, size: blob.size });
    if (!init.ok) return init;
    const target = /^https?:\/\//i.test(init.uploadUrl)
      ? init.uploadUrl
      : init.uploadUrl.charAt(0) === "/"
        ? (CFG.apiBase ? CFG.apiBase + init.uploadUrl : new URL(init.uploadUrl, location.href).href)
        : apiUrl(init.uploadUrl);
    try {
      const put = await fetch(target, {
        method: init.method || "PUT",
        headers: init.headers || { "Content-Type": contentType },
        body: blob,
        credentials: init.mode === "s3" ? "omit" : (CFG.apiBase ? "include" : "same-origin")
      });
      if (!put.ok) {
        let msg = "";
        try { const j = await put.json(); msg = j && j.error ? j.error : ""; } catch (e) { /* not JSON */ }
        return { ok: false, error: msg || ("Upload failed (" + put.status + "). Check the storage CORS rule and try again.") };
      }
    } catch (e) {
      return { ok: false, error: "Could not upload the file. Check your connection and try again." };
    }
    return await api("POST", "uploads/complete", { key: init.key, kind: kind, filename: filename || "file" });
  }

  // Public URL for a stored cover (covers/ prefix). Masters never use this.
  function coverUrl(key) { return apiUrl("files/cover?key=" + encodeURIComponent(key)); }
  // Short-lived audio link for the release owner.
  function audioUrl(releaseId) { return apiUrl("releases/" + encodeURIComponent(releaseId) + "/audio"); }
  // Archive pass for the signed-in user's old or taken-down releases.
  async function archive() { return await api("POST", "archive", {}); }

  async function requestPayout(userId, data) {
    const res = await api("POST", "payouts", { amount: data && data.amount, method: data && data.method });
    if (!res.ok) return res;
    state.payouts.unshift(res.payout);
    return { ok: true, payout: res.payout };
  }

  /* ------------------------------- billing -------------------------------- */

  // Load the signed-in user's plan, plan requests and payment history.
  async function loadBilling() {
    const res = await api("GET", "billing");
    if (res.ok) {
      state.payments = Array.isArray(res.payments) ? res.payments : [];
      state.planRequests = Array.isArray(res.planRequests) ? res.planRequests : [];
    }
    return res;
  }
  function listPayments() {
    return state.payments.slice().sort(function (a, b) { return String(b.createdAt || "").localeCompare(String(a.createdAt || "")); });
  }
  function listPlanRequests() {
    return state.planRequests.slice();
  }
  // Request a paid plan. Opens the payment link when one is configured and
  // saves a plan request. Staff activate the plan after they confirm payment.
  async function startCheckout(plan) {
    const res = await api("POST", "billing/checkout", { plan: plan });
    if (res.ok && res.payment) state.payments.unshift(res.payment);
    if (res.ok && res.planRequest) state.planRequests.unshift(res.planRequest);
    return res;
  }
  async function cancelPayment(id) {
    const res = await api("POST", "billing/cancel", { id: id });
    if (res.ok) await loadBilling();
    return res;
  }
  async function cancelPlanRequest(id) {
    const res = await api("POST", "plan-requests/" + encodeURIComponent(id) + "/cancel", {});
    if (res.ok) await loadBilling();
    return res;
  }
  // Downgrade to Free right away. Paid plans switch after staff confirm payment.
  async function downgradeToFree() {
    const res = await api("POST", "billing/downgrade", {});
    if (res.ok && res.user) {
      state.user = res.user;
      await loadBilling();
    }
    return res;
  }

  window.SB = {
    root: root, MONTH_END: MONTH_END, apiBase: CFG.apiBase || "", apiUrl: apiUrl,
    round2: round2, uid: uid, hash: hash, slugify: slugify, todayISO: todayISO, addDays: addDays,
    init: init, refresh: refresh, api: api, loadError: function () { return state.loadError; },
    currentUser: currentUser, login: login, signup: signup, logout: logout, updateUser: updateUser, requireAuth: requireAuth,
    planFor: planFor, planLimits: planLimits, planLabelName: planLabelName, planSummary: planSummary, earliestReleaseDate: earliestReleaseDate, checkReleaseAllowed: checkReleaseAllowed,
    allReleases: allReleases, listReleases: listReleases, getRelease: getRelease, findBySlug: findBySlug, loadPublicRelease: loadPublicRelease,
    uniqueSlug: uniqueSlug, saveRelease: saveRelease, deleteRelease: deleteRelease, releaseAction: releaseAction,
    newUPC: newUPC, newISRC: newISRC, coverPresets: coverPresets, randomCover: randomCover,
    listPayouts: listPayouts, reportFor: reportFor, accountSummary: accountSummary, requestPayout: requestPayout,
    loadBilling: loadBilling, listPayments: listPayments, listPlanRequests: listPlanRequests, startCheckout: startCheckout,
    cancelPayment: cancelPayment, cancelPlanRequest: cancelPlanRequest, downgradeToFree: downgradeToFree,
    earningsFor: earningsFor, planRequests: function () { return state.planRequests.slice(); },
    uploadFile: uploadFile, coverUrl: coverUrl, audioUrl: audioUrl, archive: archive
  };
})();
