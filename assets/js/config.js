/* sailboat — central configuration file.
 *
 * Change plan prices, limits, features, stores and demo settings HERE.
 * Every page reads from this object, so one edit updates the whole site.
 */
(function (root) {
  var CFG = {
  brand: {
    name: "sailboat",
    company: "sailboat",
    label: "sailboat",
    supportEmail: "hello@sailboat-distro.github.io",
    siteUrl: "https://sailboat.us.ci",
    copyright: "© 2026 sailboat. Music distribution for independent artists and labels.",
    demoNote: "Demo build: accounts and releases are stored in the sailboat demo database. No real payments and no real store delivery."
  },

  currency: "USD",

  // Payout settings (demo only)
  minPayout: 10,
  payoutSchedule: "Monthly, around the 28th",
  // Demo only: Label+ promises faster payouts. This is the text shown for it.
  fasterPayoutsNote: "Payouts within 7 days",

  // Numbers used in marketing copy
  marketing: {
    storesCount: "150+",
    reviewTime: "2–5 days"
  },

  // Payments (the site owner sets this up).
  // Paste a payment link for each paid plan from your provider (Stripe Payment
  // Links, Lemon Squeezy, Paddle, ...). The customer is sent there to pay.
  // Leave a link empty to use the built-in demo checkout: a pending payment is
  // saved and can be marked as paid in the dashboard, which switches the plan.
  // autoConfirm: true lets the buyer mark a link payment as paid in the demo.
  // Set it to false once your provider confirms payments by webhook.
  payments: {
    provider: "demo",
    links: { basic: "", artist: "", label: "", label_plus: "" },
    autoConfirm: true
  },

  /* ------------------------------------------------------------------ *
   * PLANS — five plans. Prices are in USD per month.
   *
   * Everything the site shows AND enforces comes from this list:
   *   id                 key used in the comparison table and sign-up links
   *   price              USD per month (0 = free)
   *   keep               % of royalties the artist keeps
   *   maxTracks          max tracks per release (null = unlimited)
   *   releaseLimit       max releases per releaseWindowDays (null = unlimited)
   *   releaseWindowDays  length of the release window in days
   *   customLabel        true = artist can use their own label name
   *   labelName          fixed label name when customLabel is false
   *   splits             royalty splits with collaborators
   *   smartLinks         smart link for every release
   *   artists            artist profiles on one account (null = unlimited)
   *   priorityReview     faster review
   *   teamSeats          seats for a team on one account
   *   api                API access
   *   fasterPayouts      faster payout schedule
   *   pitchHelp          playlist pitching help
   *   dedicatedSupport   dedicated support line
   *
   * The landing page preview, pricing page, comparison table, sign-up picker,
   * dashboard plan panel, profile plan panel and the release wizard all read
   * from this list. The release rules are checked in assets/js/store.js
   * (checkReleaseAllowed) before a release can be submitted.
   * ------------------------------------------------------------------ */
  plans: [
    {
      id: "free",
      index: "01",
      name: "Free",
      price: 0,
      priceNote: "per month",
      keep: 50,
      maxTracks: 3,
      releaseLimit: 1,
      releaseWindowDays: 5,
      customLabel: false,
      labelName: "sailboat",
      splits: false,
      smartLinks: true,
      artists: 10,
      priorityReview: false,
      teamSeats: 1,
      api: false,
      fasterPayouts: false,
      pitchHelp: false,
      dedicatedSupport: false,
      short: "50% royalties · 3 tracks · 1 release every 5 days · up to 10 artists · sailboat label",
      tagline: "Try sailboat with one release every 5 days and up to 3 tracks per release.",
      cta: "Start free",
      featured: false,
      highlights: [
        "Keep 50% of your royalties",
        "Up to 3 tracks per release",
        "1 release every 5 days",
        "Up to 10 artists on one account",
        "Standard release and a smart link per release",
        "Fixed “sailboat” label name"
      ]
    },
    {
      id: "basic",
      index: "02",
      name: "Basic",
      price: 1,
      priceNote: "per month",
      keep: 70,
      maxTracks: 10,
      releaseLimit: 5,
      releaseWindowDays: 5,
      customLabel: false,
      labelName: "sailboat",
      splits: false,
      smartLinks: true,
      artists: 25,
      priorityReview: false,
      teamSeats: 1,
      api: false,
      fasterPayouts: false,
      pitchHelp: false,
      dedicatedSupport: false,
      short: "70% royalties · 10 tracks · 5 releases every 5 days · up to 25 artists · sailboat label",
      tagline: "More room to release: up to 10 tracks and 5 releases every 5 days.",
      cta: "Choose Basic",
      featured: false,
      highlights: [
        "Keep 70% of your royalties",
        "Up to 10 tracks per release",
        "5 releases every 5 days",
        "Up to 25 artists on one account",
        "Standard release and a smart link per release",
        "Fixed “sailboat” label name"
      ]
    },
    {
      id: "artist",
      index: "03",
      name: "Artist",
      price: 5,
      priceNote: "per month",
      keep: 80,
      maxTracks: null,
      releaseLimit: null,
      releaseWindowDays: 5,
      customLabel: true,
      labelName: "",
      splits: true,
      smartLinks: true,
      artists: null,
      priorityReview: false,
      teamSeats: 1,
      api: true,
      fasterPayouts: false,
      pitchHelp: false,
      dedicatedSupport: false,
      short: "80% royalties · unlimited releases, tracks and artists · your own label name · API access",
      tagline: "Unlimited releases, unlimited artists on one account, your own label name, royalty splits and API access.",
      cta: "Choose Artist",
      featured: true,
      highlights: [
        "Keep 80% of your royalties",
        "Unlimited releases and tracks per release",
        "Unlimited artists on one account",
        "Use your own label name",
        "Royalty splits with collaborators",
        "API access",
        "A smart link for every release"
      ]
    },
    {
      id: "label",
      index: "04",
      name: "Label",
      price: 10,
      priceNote: "per month",
      keep: 90,
      maxTracks: null,
      releaseLimit: null,
      releaseWindowDays: 5,
      customLabel: true,
      labelName: "",
      splits: true,
      smartLinks: true,
      artists: null,
      priorityReview: true,
      teamSeats: 3,
      api: true,
      fasterPayouts: false,
      pitchHelp: false,
      dedicatedSupport: false,
      short: "90% royalties · unlimited artists · priority review · team seats · API access",
      tagline: "For labels: unlimited artists on one account, priority review, team seats and API access.",
      cta: "Choose Label",
      featured: false,
      highlights: [
        "Keep 90% of your royalties",
        "Unlimited releases and tracks per release",
        "Unlimited artists on one account",
        "Priority review",
        "3 team seats",
        "API access",
        "Royalty splits and your own label name"
      ]
    },
    {
      id: "label_plus",
      index: "05",
      name: "Label+",
      price: 20,
      priceNote: "per month",
      keep: 100,
      maxTracks: null,
      releaseLimit: null,
      releaseWindowDays: 5,
      customLabel: true,
      labelName: "",
      splits: true,
      smartLinks: true,
      artists: null,
      priorityReview: true,
      teamSeats: 3,
      api: true,
      fasterPayouts: true,
      pitchHelp: true,
      dedicatedSupport: true,
      short: "100% royalties · API access · unlimited artists · faster payouts · pitching help · dedicated support",
      tagline: "The full toolkit: 100% royalties, API access, unlimited artists, faster payouts and playlist pitching help.",
      cta: "Choose Label+",
      featured: false,
      highlights: [
        "Keep 100% of your royalties",
        "Everything in Label, plus:",
        "Unlimited artists on one account",
        "API access",
        "Faster payouts",
        "Playlist pitching help",
        "Dedicated support line"
      ]
    }
  ],

  /* Feature comparison table. Column keys MUST match plan ids above.
   * true = included (✓), false = not included (—). */
  planMatrix: [
    {
      group: "Releases",
      rows: [
        { feature: "Tracks per release", free: "Up to 3", basic: "Up to 10", artist: "Unlimited", label: "Unlimited", label_plus: "Unlimited" },
        { feature: "Releases", free: "1 every 5 days", basic: "5 every 5 days", artist: "Unlimited", label: "Unlimited", label_plus: "Unlimited" },
        { feature: "Label name", free: "Fixed to “sailboat”", basic: "Fixed to “sailboat”", artist: "Your own label name", label: "Your own label name", label_plus: "Your own label name" },
        { feature: "Artists on one account", free: "Up to 10", basic: "Up to 25", artist: "Unlimited", label: "Unlimited", label_plus: "Unlimited" },
        { feature: "Stores & platforms", free: "All 150+", basic: "All 150+", artist: "All 150+", label: "All 150+", label_plus: "All 150+" }
      ]
    },
    {
      group: "Money",
      rows: [
        { feature: "Royalty share you keep", free: "50%", basic: "70%", artist: "80%", label: "90%", label_plus: "100%" },
        { feature: "Royalty splits with collaborators", free: false, basic: false, artist: true, label: true, label_plus: true },
        { feature: "Smart link for every release", free: true, basic: true, artist: true, label: true, label_plus: true },
        { feature: "UPC & ISRC codes", free: "Included", basic: "Included", artist: "Included", label: "Included", label_plus: "Included" },
        { feature: "Payout speed", free: "Standard", basic: "Standard", artist: "Standard", label: "Standard", label_plus: "Faster payouts" }
      ]
    },
    {
      group: "Tools & support",
      rows: [
        { feature: "Review speed", free: "Standard", basic: "Standard", artist: "Standard", label: "Priority review", label_plus: "Priority review" },
        { feature: "Team seats", free: "1", basic: "1", artist: "1", label: "3", label_plus: "3" },
        { feature: "API access", free: false, basic: false, artist: true, label: true, label_plus: true },
        { feature: "Playlist pitching help", free: false, basic: false, artist: false, label: false, label_plus: true },
        { feature: "Support", free: "Email", basic: "Email", artist: "Email", label: "Priority email", label_plus: "Dedicated support line" }
      ]
    }
  ],

  /* ------------------------------------------------------------------ *
   * STORES — names shown on the site and in the picker.
   * weight + rate are demo numbers for sample royalty reports.
   *   weight: share of a release's streams (paid stores should add up to 1)
   *   rate:   approximate payout per stream in USD (demo value)
   * Use weight 0 for stores that do not report royalties in this demo.
   * ------------------------------------------------------------------ */
  stores: [
    { name: "Spotify", kind: "Streaming", weight: 0.42, rate: 0.0034 },
    { name: "Apple Music", kind: "Streaming", weight: 0.18, rate: 0.0071 },
    { name: "YouTube Music", kind: "Streaming", weight: 0.10, rate: 0.0013 },
    { name: "Amazon Music", kind: "Streaming", weight: 0.08, rate: 0.0040 },
    { name: "Deezer", kind: "Streaming", weight: 0.06, rate: 0.0044 },
    { name: "Tidal", kind: "Streaming", weight: 0.04, rate: 0.0085 },
    { name: "TikTok", kind: "Social", weight: 0.06, rate: 0.0009 },
    { name: "Beatport", kind: "DJ store", weight: 0.02, rate: 0.0120 },
    { name: "Instagram / Facebook", kind: "Social", weight: 0.04, rate: 0.0008 },
    { name: "Shazam", kind: "Discovery", weight: 0, rate: 0 },
    { name: "Pandora", kind: "Streaming", weight: 0, rate: 0 },
    { name: "iHeartRadio", kind: "Streaming", weight: 0, rate: 0 }
  ],

  genres: [
    "Indie Pop", "Indie Rock", "Pop", "Electronic", "Hip-Hop", "R&B", "Alternative",
    "Folk / Acoustic", "Singer-Songwriter", "Rock", "Metal", "Jazz", "Classical",
    "Country", "Latin", "Lo-fi", "Ambient", "House / Techno", "Other"
  ],

  roles: [
    "Primary artist", "Featured artist", "Producer", "Songwriter", "Composer",
    "Mixing engineer", "Mastering engineer", "Session musician", "Other"
  ],

  countries: [
    "United States", "United Kingdom", "Canada", "Australia", "Germany", "France",
    "Netherlands", "Sweden", "Norway", "Denmark", "Spain", "Italy", "Brazil", "Mexico",
    "Nigeria", "Ghana", "South Africa", "India", "Japan", "South Korea", "Philippines", "Other"
  ],

  payoutMethods: ["PayPal", "Bank transfer (demo)", "Wise (demo)"]
  };

  // API base for the browser. The static site is served from sailboat.us.ci
  // and from GitHub Pages, so every host talks to the Render backend.
  // Change apiBackend here to move the backend. Local dev uses the same origin.
  // Override with window.SAILBOAT_API before this file loads.
  CFG.apiBackend = "https://sailboat-distro-backend-api.onrender.com";
  CFG.apiBase = "";
  if (typeof window !== "undefined") {
    var host = String(location.hostname || "").toLowerCase();
    var isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    CFG.apiBase = String(window.SAILBOAT_API || (isLocal ? "" : CFG.apiBackend)).replace(/\/$/, "");
  }

  // The brand name is always written in lowercase: "sailboat".
  // Some page copy still says "Sailboat" or "SAILBOAT"; this keeps the visible
  // text, titles, meta tags and labels lowercase on every page, including
  // content that scripts render later.
  if (typeof document !== "undefined") {
    (function lowercaseBrand() {
      var TEST = /\b(Sailboat|SAILBOAT)\b/;
      var ALL = /\b(Sailboat|SAILBOAT)\b/g;
      var ATTRS = ["aria-label", "title", "alt", "placeholder", "content"];
      function fix(value) { return value.replace(ALL, "sailboat"); }
      function fixText(node) {
        if (!node || node.nodeValue == null || !TEST.test(node.nodeValue)) return;
        node.nodeValue = fix(node.nodeValue);
      }
      function fixAttr(el, name) {
        if (!el || el.getAttribute == null) return;
        var v = el.getAttribute(name);
        if (v && TEST.test(v)) el.setAttribute(name, fix(v));
      }
      function walk(el) {
        if (!el) return;
        if (el.nodeType === 3) { fixText(el); return; }
        if (el.nodeType !== 1) return;
        var tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA" || tag === "CODE" || tag === "PRE") return;
        for (var i = 0; i < ATTRS.length; i++) fixAttr(el, ATTRS[i]);
        for (var n = el.firstChild; n; n = n.nextSibling) walk(n);
      }
      if (document.title && TEST.test(document.title)) document.title = fix(document.title);
      if (document.head) {
        var head = document.head.querySelectorAll("title, meta[content], [aria-label], [title]");
        for (var i = 0; i < head.length; i++) {
          var h = head[i];
          if (h.tagName === "TITLE") walk(h);
          else { fixAttr(h, "content"); fixAttr(h, "aria-label"); fixAttr(h, "title"); }
        }
      }
      if (document.body) walk(document.body);
      if (window.MutationObserver) {
        new MutationObserver(function (muts) {
          for (var m = 0; m < muts.length; m++) {
            var rec = muts[m];
            if (rec.type === "characterData") { fixText(rec.target); continue; }
            if (rec.type === "attributes") { fixAttr(rec.target, rec.attributeName); continue; }
            for (var k = 0; k < rec.addedNodes.length; k++) walk(rec.addedNodes[k]);
          }
        }).observe(document.documentElement, {
          childList: true, subtree: true, characterData: true,
          attributes: true, attributeFilter: ATTRS
        });
      }
    })();
  }

  // Browser: window.SAILBOAT. Node: module.exports.
  root.SAILBOAT = CFG;
  if (typeof module !== "undefined" && module.exports) module.exports = CFG;
})(typeof window !== "undefined" ? window : globalThis);
