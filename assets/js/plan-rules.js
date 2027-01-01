/* Sailboat — plan rules shared by the browser and the server.
 * The server uses these rules as the source of truth before a release is
 * submitted; the wizard and the release page use the same rules for early
 * feedback. Plans and limits come from assets/js/config.js.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.SailboatRules = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // Old plan ids from earlier builds map to the current plans.
  const LEGACY_PLANS = { musician: "artist" };
  const DAY_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function planFor(CFG, user) {
    const id = user && LEGACY_PLANS[user.plan] ? LEGACY_PLANS[user.plan] : (user && user.plan);
    return CFG.plans.find(function (p) { return p.id === id; }) || CFG.plans[0];
  }

  // Numbers used by the wizard and the dashboard. null in config = unlimited.
  function planLimits(plan) {
    return {
      maxTracks: plan.maxTracks == null ? Infinity : plan.maxTracks,
      releaseLimit: plan.releaseLimit == null ? Infinity : plan.releaseLimit,
      artists: plan.artists == null ? Infinity : plan.artists,
      api: !!plan.api,
      windowDays: plan.releaseWindowDays || 5,
      leadDays: plan.releaseLeadDays == null ? 0 : Number(plan.releaseLeadDays)
    };
  }

  // Label name for a release: fixed "Sailboat" on Free/Basic, else the artist name.
  function planLabelName(plan, artist) {
    return plan.customLabel ? (artist || "Artist") : plan.labelName;
  }

  // Short plan rule lines for the wizard header.
  function planSummary(plan) {
    const parts = [plan.name + " plan"];
    if (plan.maxTracks == null && plan.releaseLimit == null) {
      parts.push("unlimited tracks and releases");
    } else {
      if (plan.maxTracks != null) parts.push("up to " + plan.maxTracks + " tracks per release");
      if (plan.releaseLimit != null) {
        parts.push(plan.releaseLimit + " release" + (plan.releaseLimit === 1 ? "" : "s") + " every " + (plan.releaseWindowDays || 5) + " days");
      }
    }
    parts.push(plan.customLabel ? "your own label name" : "label name: " + plan.labelName);
    if (plan.splits) parts.push("royalty splits");
    return parts;
  }

  function fmtDay(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return d.getDate() + " " + DAY_MONTHS[d.getMonth()] + " " + d.getFullYear();
  }

  function pad2(n) { return String(n).padStart(2, "0"); }
  function todayLocalISO() {
    const d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function addDaysISO(days, fromISO) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromISO || ""));
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
    d.setDate(d.getDate() + Number(days || 0));
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  // Short day label for a YYYY-MM-DD string, read in local time (no UTC shift).
  function fmtISODay(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return "";
    return Number(m[3]) + " " + DAY_MONTHS[Number(m[2]) - 1] + " " + m[1];
  }
  // Earliest release date a plan allows when a release is submitted today.
  function earliestReleaseDate(plan, today) {
    const lead = plan && plan.releaseLeadDays != null ? Number(plan.releaseLeadDays) : 0;
    return addDaysISO(lead, today || todayLocalISO());
  }

  function fixedLabelLine(plan, year) {
    return "\u2117 " + (year || new Date().getFullYear()) + " " + plan.labelName;
  }

  // Fields a release needs before it can be submitted. Returns readable names.
  function requiredMissing(rel, today) {
    const missing = [];
    const splits = Array.isArray(rel.splits) ? rel.splits : [];
    const total = splits.reduce(function (a, s) { return a + (Number(s.percent) || 0); }, 0);
    if (!rel.artist) missing.push("artist name");
    if (!rel.title) missing.push("track title");
    if (!rel.genre) missing.push("genre");
    if (!rel.releaseDate) missing.push("release date");
    else if (today && rel.releaseDate < today) missing.push("a release date in the future");
    if (!rel.stores || !rel.stores.length) missing.push("at least one store");
    if (Math.abs(total - 100) > 0.01) missing.push("splits that add up to 100%");
    if (!rel.labelLine) missing.push("label line");
    if (!rel.copyrightLine) missing.push("copyright line");
    return missing;
  }

  // Plan rules checked before a release is submitted:
  // tracks per release, fixed label name, royalty splits and release frequency.
  // `releases` is the list of releases for this user (from the browser cache
  // or from the database on the server).
  // Returns { ok, errors: [{ code, message, nextDate? }], plan }.
  function checkReleaseAllowed(CFG, user, rel, releases) {
    const plan = planFor(CFG, user);
    const errors = [];
    const tracks = (Array.isArray(rel.tracks) && rel.tracks.length ? rel.tracks : (rel.title ? [rel.title] : []))
      .filter(function (t) { return String(t || "").trim(); });

    // 1. Track count
    if (plan.maxTracks != null && tracks.length > plan.maxTracks) {
      const extra = tracks.length - plan.maxTracks;
      errors.push({
        code: "tracks",
        message: "The " + plan.name + " plan allows up to " + plan.maxTracks + " tracks per release. This release has " + tracks.length + ". Remove " + extra + " track" + (extra === 1 ? "" : "s") + " or upgrade your plan."
      });
    }

    // 2. Label name (Free and Basic always release under the "Sailboat" label)
    if (!plan.customLabel) {
      const fixed = plan.labelName;
      const re = new RegExp("(^|[^A-Za-z])" + fixed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^A-Za-z])");
      if (!rel.labelLine || !re.test(String(rel.labelLine))) {
        errors.push({
          code: "label",
          message: "The " + plan.name + " plan uses the fixed label name \u201c" + fixed + "\u201d and you cannot change it. Set the label line to \u201c" + fixedLabelLine(plan) + "\u201d, or upgrade to a plan with a custom label name."
        });
      }
    }

    // 3. Royalty splits (Artist and higher only)
    if (!plan.splits) {
      const collaborators = (Array.isArray(rel.splits) ? rel.splits : []).slice(1)
        .filter(function (s) { return Number(s.percent) > 0; });
      if (collaborators.length) {
        errors.push({
          code: "splits",
          message: "The " + plan.name + " plan does not include royalty splits with collaborators. Remove collaborators so the artist keeps 100%, or upgrade to Artist or higher."
        });
      }
    }

    // 4. Release frequency (rolling window of releaseWindowDays)
    if (plan.releaseLimit != null) {
      const wd = plan.releaseWindowDays || 5;
      const now = Date.now();
      const recent = (releases || []).filter(function (r) {
        if (!r || r.userId !== user.id || r.id === rel.id || !r.submittedAt) return false;
        if (r.status !== "in_review" && r.status !== "approved" && r.status !== "live" && r.status !== "taken_down") return false;
        const t = new Date(r.submittedAt).getTime();
        return isFinite(t) && now - t < wd * 86400000;
      });
      if (recent.length >= plan.releaseLimit) {
        const oldest = Math.min.apply(null, recent.map(function (r) { return new Date(r.submittedAt).getTime(); }));
        const next = new Date(oldest + wd * 86400000);
        errors.push({
          code: "frequency",
          message: "The " + plan.name + " plan allows " + plan.releaseLimit + " release" + (plan.releaseLimit === 1 ? "" : "s") + " every " + wd + " days. You already submitted " + recent.length + " in the last " + wd + " days. You can submit again from " + fmtDay(next) + ".",
          nextDate: next.toISOString()
        });
      }
    }

    // 5. Release date: not in the past, and far enough ahead for the plan.
    if (rel.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(String(rel.releaseDate))) {
      const lead = plan.releaseLeadDays == null ? 0 : Number(plan.releaseLeadDays);
      const today = todayLocalISO();
      const earliest = addDaysISO(lead, today);
      if (rel.releaseDate < today) {
        errors.push({
          code: "date",
          message: "The release date cannot be in the past. Pick a date from " + fmtISODay(earliest) + " onward.",
          earliestDate: earliest
        });
      } else if (rel.releaseDate < earliest) {
        errors.push({
          code: "date",
          message: "The " + plan.name + " plan needs at least " + lead + " day" + (lead === 1 ? "" : "s") + " between submitting a release and its release date. The earliest release date is " + fmtISODay(earliest) + ".",
          earliestDate: earliest
        });
      }
    }

    return { ok: errors.length === 0, errors: errors, plan: plan };
  }

  return {
    LEGACY_PLANS: LEGACY_PLANS,
    planFor: planFor,
    planLimits: planLimits,
    planLabelName: planLabelName,
    planSummary: planSummary,
    fmtDay: fmtDay,
    fmtISODay: fmtISODay,
    earliestReleaseDate: earliestReleaseDate,
    fixedLabelLine: fixedLabelLine,
    requiredMissing: requiredMissing,
    checkReleaseAllowed: checkReleaseAllowed
  };
});
