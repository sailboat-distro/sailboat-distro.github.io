/* Sailboat — editable automatic email templates, name tokens and custom message rendering.
 * Every template has a built-in default here. A staff override in email_templates
 * replaces subject, preheader, body, button text and button link. Tokens:
 * {{name}}, {{first_name}}, {{email}}, {{label}}, {{plan}}, {{release_title}},
 * {{dashboard_url}}. Values are escaped by the shared layout. Unknown tokens stay.
 */
"use strict";
const CFG = require("../assets/js/config.js");

const TOKEN_KEYS = ["name", "first_name", "email", "label", "plan", "release_title", "dashboard_url"];

module.exports = function createEmailTemplates(deps) {
  const email = deps.email;
  const siteUrl = String(deps.siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");

  function cleanLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").replace(/\u0000/g, "").trim(); }
  function cleanText(s) { return String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim(); }
  function planById(id) { return CFG.plans.find(function (p) { return p.id === id; }) || null; }
  function tokenValue(key, d) {
    if (key === "first_name" && !d.first_name) {
      const n = cleanLine(d.name || "");
      return n ? n.split(/\s+/)[0] : "there";
    }
    if (key === "dashboard_url" && !d.dashboard_url) return siteUrl + "/dashboard/";
    const v = d[key];
    return v == null ? "" : cleanLine(v);
  }
  // Replaces known tokens with cleaned values. Unknown {{tokens}} stay exactly as typed.
  // HTML escaping happens once in the shared layout, so values cannot inject markup.
  function applyTokens(str, d) {
    return String(str == null ? "" : str).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, function (m, key) {
      if (TOKEN_KEYS.indexOf(key) === -1) return m;
      if (key === "first_name" && !d.first_name) return tokenValue("first_name", d);
      if (key === "dashboard_url" && !d.dashboard_url) return siteUrl + "/dashboard/";
      if (d[key] == null) return m;
      return tokenValue(key, d);
    });
  }

  function defaultData() {
    const artist = planById("artist") || planById("basic") || CFG.plans[CFG.plans.length - 1];
    const free = planById("free") || CFG.plans[0];
    const next = email.nextPlanFor(free.id) || planById("basic") || free;
    return {
      name: "Maya Chen",
      first_name: "Maya",
      email: "maya@example.com",
      label: "Maya & The Tides",
      plan: artist.name,
      planId: artist.id,
      planName: artist.name,
      release_title: "Night Ferry",
      artist: "Maya Chen",
      dashboard_url: siteUrl + "/dashboard/",
      unsubscribe_url: siteUrl + "/unsubscribe?t=SAMPLE",
      plan_end: "2 February 2027",
      release_date: "12 February 2027",
      review_note: "Please upload a higher resolution cover image.",
      release_id: "rel_SAMPLE",
      amount: "24.50",
      payout_method: "PayPal",
      payout_id: "po_SAMPLE",
      reward_type: "free_upgrade",
      reward_code: "SAIL20",
      reward_until: "2 February 2027",
      limit_line: email.planLimitLine(free, ["tracks"]),
      next_plan_name: next ? next.name : "Basic",
      next_plan_price: next ? String(next.price) : "1",
      promo_type: "Playlist pitch",
      promo_budget: "$25.00",
      promo_note: "Please pitch my new single to editorial playlists.",
      listen_url: siteUrl + "/listen/?r=night-ferry",
      cover_url: ""
    };
  }

  // Merges real data over sample defaults. When a caller passes a name but no
  // label or first name, those tokens follow the name (never the sample person).
  function mergeData(data) {
    const d = Object.assign(defaultData(), data || {});
    if (data) {
      const has = function (k) { return Object.prototype.hasOwnProperty.call(data, k); };
      if (has("name")) {
        if (!has("first_name")) d.first_name = data.name ? String(data.name).trim().split(/\s+/)[0] : "";
        if (!has("label")) d.label = data.name || "";
      }
      if (has("email") && !has("name") && !data.name) {
        d.name = ""; d.first_name = data.first_name || ""; d.label = data.label || "";
      }
    }
    return d;
  }

  function welcomeFields(d) {
    return {
      subject: "Welcome to sailboat",
      preheader: "Your account is ready. Start your first release.",
      body: "Hi {{first_name}},\n\n" +
        "Your sailboat account is ready. Here is what to do first:\n" +
        "1. Open your dashboard and check your artist or label name.\n" +
        "2. Create your first release. Add the title, cover art, audio file and release date.\n" +
        "3. Submit it for review. The sailboat team checks it and sends it to your stores.\n\n" +
        "Paid plans start at $1 per month. They give you more tracks, more releases and a higher share of your royalties.",
      buttonText: "Start your first release",
      buttonLink: siteUrl + "/dashboard/new/",
      secondary: { label: "See paid plans", url: siteUrl + "/plans/" },
      reason: "You get this email because you joined sailboat."
    };
  }

  function planRequestFields(d) {
    const plan = planById(d.planId) || planById("artist") || CFG.plans[CFG.plans.length - 1];
    d.plan = plan.name;
    return {
      subject: "We got your plan request: " + plan.name,
      preheader: "We got your request for the " + plan.name + " plan.",
      body: "Hi {{first_name}},\n\n" +
        "We got your request for the " + plan.name + " plan ($" + plan.price + " per month).\n\n" +
        "The sailboat team will activate your plan as soon as your payment is confirmed.\n\n" +
        "Here is what the " + plan.name + " plan includes: " + email.limitsSentence(plan),
      buttonText: "Open your profile",
      buttonLink: siteUrl + "/dashboard/profile/",
      reason: "You get this email because you asked for a plan change on sailboat."
    };
  }

  function planApprovedFields(d) {
    const plan = planById(d.planId) || planById("artist") || CFG.plans[CFG.plans.length - 1];
    d.plan = plan.name;
    return {
      subject: "Your sailboat plan is active: " + plan.name,
      preheader: "Your " + plan.name + " plan is active now.",
      body: "Hi {{first_name}},\n\n" +
        "Your payment for the " + plan.name + " plan ($" + plan.price + " per month) was confirmed. Your plan is active now.\n\n" +
        "Your new limits: " + email.limitsSentence(plan),
      buttonText: "Open your dashboard",
      buttonLink: siteUrl + "/dashboard/",
      reason: "You get this email because your sailboat plan changed."
    };
  }

  function planNotActivatedFields(d) {
    const plan = planById(d.planId) || planById("artist") || CFG.plans[CFG.plans.length - 1];
    d.plan = plan.name;
    return {
      subject: "Your sailboat plan request",
      preheader: "Your request for the " + plan.name + " plan was not activated.",
      body: "Hi {{first_name}},\n\n" +
        "Your request for the " + plan.name + " plan was not activated. Reply to this email if you have questions about payment.\n\n" +
        "See your plan on the profile page in your sailboat dashboard.",
      buttonText: "Open your profile",
      buttonLink: siteUrl + "/dashboard/profile/",
      reason: "You get this email because you asked for a plan change on sailboat."
    };
  }

  function planLimitNudgeFields(d) {
    const plan = planById(d.planId) || planById("free") || CFG.plans[0];
    const next = email.nextPlanFor(plan.id) || planById("basic") || plan;
    const limitLine = String(d.limit_line || "").trim();
    const additions = email.planAdditions(plan, next);
    const addText = additions.length ? "It adds: " + email.joinList(additions) + "." : String(next.tagline || next.short || "");
    d.plan = plan.name;
    return {
      subject: "More room with the " + next.name + " plan",
      preheader: "The next plan up is " + next.name + " at $" + next.price + " per month.",
      body: "Hi {{first_name}},\n\n" +
        (limitLine || "You can do more on sailboat with the " + next.name + " plan.") + "\n\n" +
        "The next plan up is " + next.name + " at $" + next.price + " per month.\n\n" +
        addText,
      buttonText: "Request an upgrade",
      buttonLink: siteUrl + "/dashboard/profile/",
      reason: "You get this email because you are on the " + plan.name + " plan on sailboat."
    };
  }

  function rewardFields(d) {
    const type = String(d.reward_type || "free_upgrade");
    const plan = planById(d.reward_plan || (type === "bonus_month" ? "basic" : "artist")) || planById("artist") || CFG.plans[CFG.plans.length - 1];
    const untilText = String(d.reward_until || "");
    const basePlan = planById(d.reward_base_plan || "free") || planById("free");
    let subject = "You got a reward on sailboat";
    let body = "Hi {{first_name}},\n\n";
    if (type === "discount") {
      const target = d.reward_plan ? "for the " + plan.name + " plan" : "for your next plan";
      subject = "You got a discount code " + target;
      body += "You got a discount code " + target + ": " + String(d.reward_code || "") + ".\n\n" +
        "Request the plan on your profile page and add the code in the note.";
    } else if (type === "bonus_month") {
      subject = "You got a bonus month on " + plan.name;
      body += "You got a bonus month on the " + plan.name + " plan until " + untilText + ".\n\n" +
        "Your plan stays active until then. After that it continues as your normal plan.";
    } else {
      subject = "You got a free upgrade to " + plan.name;
      body += "You got a free upgrade to " + plan.name + " until " + untilText + ".\n\n" +
        "Your new limits: " + email.limitsSentence(plan) + "\n\n" +
        "On " + untilText + " your plan goes back to " + (basePlan ? basePlan.name : "your earlier plan") + ".";
    }
    d.plan = plan.name;
    return {
      subject: subject,
      preheader: body.split("\n\n")[1] || subject,
      body: body,
      buttonText: "Open your dashboard",
      buttonLink: siteUrl + "/dashboard/",
      reason: "You get this email because the sailboat team added a reward to your account."
    };
  }

  function payoutPaidFields(d) {
    return {
      subject: "Your sailboat payout was paid",
      preheader: "Your payout of $" + d.amount + " was sent by " + d.payout_method + ".",
      body: "Hi {{first_name}},\n\n" +
        "Your payout of $" + d.amount + " was sent by " + d.payout_method + ".\n" +
        "Payout ID: " + d.payout_id + "\n\n" +
        "You can see your payout history on the Payouts page in your sailboat dashboard.",
      buttonText: "Open payouts",
      buttonLink: siteUrl + "/dashboard/payouts/",
      reason: "You get this email because your sailboat payout was paid."
    };
  }

  function releaseFields(d) {
    const status = String(d.release_status || "approved");
    const notices = {
      submitted: { subject: "Your release was submitted for review", line: "was submitted for review. The sailboat team checks it and sends it to your stores." },
      approved: { subject: "Your release was approved", line: "was approved. The sailboat team is preparing it for delivery to your stores." },
      live: { subject: "Your release is live", line: "is now live. The sailboat team has delivered it to your selected stores." },
      changes_requested: { subject: "Changes requested for your release", line: "needs a few changes before it can be approved.\n\nReview note:\n" + String(d.review_note || "") + "\n\nOpen the release page in your dashboard, edit the details and submit it again." },
      takedown: { subject: "Your release was taken down", line: "was taken down. The sailboat team removes it from the stores you selected." }
    };
    const n = notices[status] || notices.approved;
    return {
      subject: n.subject,
      preheader: "Release \"" + d.release_title + "\" by " + d.artist + " " + n.line.split("\n")[0],
      body: "Hi {{first_name}},\n\n" +
        "Your release \"" + d.release_title + "\" by " + d.artist + " " + n.line + "\n" +
        "Release date: " + d.release_date + "\n\n" +
        "You can see the release on its page in your sailboat dashboard.",
      buttonText: "Open your release",
      buttonLink: siteUrl + "/dashboard/release/?id=" + encodeURIComponent(String(d.release_id || "")),
      reason: "You get this email because your release status changed on sailboat."
    };
  }

  function promoStaffFields(d) {
    return {
      subject: "New promo request: " + d.promo_type + " — " + d.release_title,
      preheader: "A new promo request arrived on sailboat.",
      body: "Hi team,\n\n" +
        "A new promo request arrived on sailboat.\n\n" +
        "Release: " + d.release_title + " (" + d.release_id + ")\n" +
        "Account: " + d.name + " <" + d.email + ">\n" +
        "Type: " + d.promo_type + "\n" +
        "Budget: " + d.promo_budget + "\n" +
        "Note: " + (d.promo_note || "(none)"),
      buttonText: "Review promo requests",
      buttonLink: siteUrl + "/admin/promo/",
      reason: "You get this email because you are on the sailboat staff."
    };
  }

  function sequenceDay1(d) {
    return {
      subject: "Upload your first release on sailboat",
      preheader: "Three quick tips to get your first release out.",
      body: "Hi {{first_name}},\n\n" +
        "Welcome to sailboat. The fastest way to get started is to upload your first release.\n\n" +
        "1. Open your dashboard and create a release.\n" +
        "2. Add the title, cover art and your audio file.\n" +
        "3. Pick your stores and release date, then submit it for review.\n\n" +
        "The sailboat team checks every release and sends it to your stores.",
      buttonText: "Start your first release",
      buttonLink: siteUrl + "/dashboard/new/",
      reason: "You get this email because you joined sailboat. You can stop these tips at any time."
    };
  }
  function sequenceDay3(d) {
    return {
      subject: "Your dashboard and smart links",
      preheader: "See your releases, status and smart links in one place.",
      body: "Hi {{first_name}},\n\n" +
        "Your dashboard shows your releases, their review status and your earnings.\n\n" +
        "Every release also gets a smart link. Share it with your fans before release day: they can pre-save the release, and the link opens the stores when it is out.\n\n" +
        "Open your dashboard, then open Links to copy the smart link for a release.",
      buttonText: "Open your dashboard",
      buttonLink: "{{dashboard_url}}",
      reason: "You get this email because you joined sailboat. You can stop these tips at any time."
    };
  }
  function sequenceDay7(d) {
    return {
      subject: "Make more room with a paid plan",
      preheader: "Paid plans start at $1 per month.",
      body: "Hi {{first_name}},\n\n" +
        "You have had a week on sailboat. Paid plans start at $1 per month and give you more room:\n\n" +
        "- More tracks per release\n" +
        "- More releases every week\n" +
        "- A higher share of your royalties\n" +
        "- Your own label name on Artist and higher\n\n" +
        "See the plans to pick what fits your music.",
      buttonText: "See paid plans",
      buttonLink: siteUrl + "/plans/",
      reason: "You get this email because you joined sailboat. You can stop these tips at any time."
    };
  }
  function presaleOutNowFields(d) {
    return {
      subject: "{{release_title}} is out now",
      preheader: d.release_title + " by " + d.artist + " is out now. Listen today.",
      body: "Hi {{first_name}},\n\n" +
        d.release_title + " by " + d.artist + " is out now. You pre-saved it, so here is your link to listen.\n\n" +
        "Thank you for supporting the release.",
      buttonText: "Listen now",
      buttonLink: d.listen_url || (siteUrl + "/listen/"),
      imageUrl: d.cover_url || "",
      reason: "You get this email because you pre-saved {{release_title}} on sailboat. You can stop these emails at any time."
    };
  }
  function planExpiringFields(d) {
    return {
      subject: "Your {{plan}} plan ends soon",
      preheader: "Your {{plan}} plan ends on " + d.plan_end + ".",
      body: "Hi {{first_name}},\n\n" +
        "Your {{plan}} plan on sailboat ends on " + d.plan_end + ".\n\n" +
        "Renew or choose a plan on the plans page to keep your tracks, releases and royalty share.",
      buttonText: "See plans",
      buttonLink: siteUrl + "/plans/",
      reason: "You get this email because your sailboat plan has an end date."
    };
  }
  function winbackFields(d) {
    return {
      subject: "Come back to sailboat, {{first_name}}",
      preheader: "Your dashboard is ready when you are.",
      body: "Hi {{first_name}},\n\n" +
        "It has been a while since your last release on sailboat. Your dashboard and smart links are still ready.\n\n" +
        "Upload a new release, check your earnings or pick a plan that fits your next project.",
      buttonText: "Open your dashboard",
      buttonLink: "{{dashboard_url}}",
      reason: "You get this email because you have a sailboat account. You can stop these emails at any time."
    };
  }

  const TEMPLATES = [
    { key: "welcome", name: "Welcome", trigger: "Sent when a new account signs up.", category: "Account", marketing: false, build: welcomeFields },
    { key: "plan_request_received", name: "Plan request received", trigger: "Sent when an artist asks for a paid plan at signup or from the profile page.", category: "Account", marketing: false, build: planRequestFields },
    { key: "plan_approved", name: "Plan approved", trigger: "Sent when staff activate a plan request on the Plans tab.", category: "Account", marketing: false, build: planApprovedFields },
    { key: "plan_not_activated", name: "Plan request not activated", trigger: "Sent when staff close a plan request without activating it.", category: "Account", marketing: false, build: planNotActivatedFields },
    { key: "plan_limit_nudge", name: "Plan limit nudge", trigger: "Sent when a Free or Basic account reaches a track or release limit (at most once every 7 days). Also sent by Send upgrade offer on Accounts.", category: "Account", marketing: false, build: planLimitNudgeFields },
    { key: "reward_free_upgrade", name: "Reward granted — free upgrade", trigger: "Sent when staff grant a free plan upgrade on Accounts.", category: "Account", marketing: false, build: function (d) { d.reward_type = "free_upgrade"; return rewardFields(d); } },
    { key: "reward_bonus_month", name: "Reward granted — bonus month", trigger: "Sent when staff grant a bonus month on a paid plan on Accounts.", category: "Account", marketing: false, build: function (d) { d.reward_type = "bonus_month"; return rewardFields(d); } },
    { key: "reward_discount", name: "Reward granted — discount code", trigger: "Sent when staff grant a discount code on Accounts.", category: "Account", marketing: false, build: function (d) { d.reward_type = "discount"; return rewardFields(d); } },
    { key: "payout_paid", name: "Payout paid", trigger: "Sent when staff mark a payout request paid on Payouts.", category: "Account", marketing: false, build: payoutPaidFields },
    { key: "release_submitted", name: "Release submitted", trigger: "Sent when an artist submits a release for review.", category: "Account", marketing: false, build: function (d) { d.release_status = "submitted"; return releaseFields(d); } },
    { key: "release_approved", name: "Release approved", trigger: "Sent when staff set a release to Approved.", category: "Account", marketing: false, build: function (d) { d.release_status = "approved"; return releaseFields(d); } },
    { key: "release_live", name: "Release live", trigger: "Sent when staff set a release to Live.", category: "Account", marketing: false, build: function (d) { d.release_status = "live"; return releaseFields(d); } },
    { key: "release_changes_requested", name: "Release changes requested", trigger: "Sent when staff request changes to a release. Includes the review note.", category: "Account", marketing: false, build: function (d) { d.release_status = "changes_requested"; return releaseFields(d); } },
    { key: "release_takedown", name: "Release taken down", trigger: "Sent when staff set a release to Takedown.", category: "Account", marketing: false, build: function (d) { d.release_status = "takedown"; return releaseFields(d); } },
    { key: "promo_request_staff", name: "New promo request (staff notice)", trigger: "Sent to every staff account when an artist sends a promo request.", category: "Staff", marketing: false, build: promoStaffFields },
    { key: "sequence_day1", name: "Signup sequence — day 1", trigger: "Sent 1 day after signup to a Free artist: tips to upload a first release. Stops on upgrade or unsubscribe.", category: "Sequence", marketing: true, build: sequenceDay1 },
    { key: "sequence_day3", name: "Signup sequence — day 3", trigger: "Sent 3 days after signup to a Free artist: the dashboard and smart links. Stops on upgrade or unsubscribe.", category: "Sequence", marketing: true, build: sequenceDay3 },
    { key: "sequence_day7", name: "Signup sequence — day 7", trigger: "Sent 7 days after signup to a Free artist: a plan nudge. Stops on upgrade or unsubscribe.", category: "Sequence", marketing: true, build: sequenceDay7 },
    { key: "presale_out_now", name: "Presave — out now", trigger: "Sent to every pre-save email when a release goes from approved or in review to live.", category: "Presales", marketing: true, build: presaleOutNowFields },
    { key: "plan_expiring", name: "Plan ends soon", trigger: "Sent 3 days before a paid plan or reward ends. Links to /plans/.", category: "Account", marketing: false, build: planExpiringFields },
    { key: "winback", name: "Win-back", trigger: "Sent 30 days after a Free artist's last release or signup, at most once every 90 days.", category: "Marketing", marketing: true, build: winbackFields }
  ];
  function find(key) { return TEMPLATES.find(function (t) { return t.key === String(key || ""); }) || null; }

  // Raw editable default fields for the editor (tokens stay as tokens).
  function defaultFields(key, d) {
    const t = find(key);
    if (!t) return null;
    const data = Object.assign(defaultData(), d || {});
    const f = t.build(data);
    return {
      subject: cleanLine(f.subject),
      preheader: cleanLine(f.preheader),
      body: cleanText(f.body),
      buttonText: cleanLine(f.buttonText || ""),
      buttonLink: cleanLine(f.buttonLink || "")
    };
  }

  // Renders one template. override (optional) = { subject, preheader, body, button_text, button_label, button_link }.
  function render(key, data, override) {
    const t = find(key);
    if (!t) return null;
    const d = mergeData(data);
    const def = t.build(d);
    const ov = override || {};
    const ovUsed = !!(cleanLine(ov.subject) || cleanLine(ov.preheader) || cleanText(ov.body) || cleanLine(ov.button_text) || cleanLine(ov.button_label) || cleanLine(ov.button_link));
    const subjRaw = ovUsed && cleanLine(ov.subject) ? cleanLine(ov.subject) : def.subject;
    const preRaw = ovUsed && cleanLine(ov.preheader) ? cleanLine(ov.preheader) : (def.preheader || "");
    const bodyRaw = ovUsed && cleanText(ov.body) ? cleanText(ov.body) : def.body;
    const btnTextRaw = ovUsed && (cleanLine(ov.button_text) || cleanLine(ov.button_label)) ? (cleanLine(ov.button_text) || cleanLine(ov.button_label)) : (def.buttonText || "");
    const btnLinkRaw = ovUsed && cleanLine(ov.button_link) ? cleanLine(ov.button_link) : (def.buttonLink || "");
    const subject = cleanLine(applyTokens(subjRaw, d)).slice(0, 200);
    const preheader = cleanLine(applyTokens(preRaw, d)).slice(0, 200);
    const body = cleanText(applyTokens(bodyRaw, d));
    const buttonText = cleanLine(applyTokens(btnTextRaw, d)).slice(0, 90);
    const buttonLink = cleanLine(applyTokens(btnLinkRaw, d));
    const paragraphs = body.split(/\n{2,}/).map(function (p) { return p.trim(); }).filter(function (p) { return p !== ""; });
    let secondary = def.secondary || null;
    if (secondary) secondary = { label: applyTokens(secondary.label, d), url: applyTokens(secondary.url, d) };
    const msg = email.renderEmail({
      siteUrl: siteUrl,
      heading: subject,
      preheader: preheader,
      paragraphs: paragraphs.length ? paragraphs : [""],
      button: buttonText ? { label: buttonText, url: buttonLink || siteUrl + "/dashboard/" } : null,
      secondary: secondary,
      imageUrl: def.imageUrl || "",
      reason: applyTokens(def.reason || "You get this email because you have a sailboat account.", d),
      unsubscribeUrl: t.marketing ? (d.unsubscribe_url || "") : ""
    });
    return {
      template: t.key, subject: subject, preheader: preheader, text: msg.text, html: msg.html,
      format: "html", buttonText: buttonText, buttonLink: buttonLink, overrideUsed: ovUsed
    };
  }

  // Staff custom message (plain text body, tokens per recipient, unsubscribe footer).
  function renderCustom(fields, data, opts) {
    fields = fields || {};
    const d = mergeData(data);
    const subject = cleanLine(applyTokens(cleanLine(fields.subject), d)).slice(0, 200);
    const preheader = cleanLine(applyTokens(cleanLine(fields.preheader), d)).slice(0, 200);
    const body = cleanText(applyTokens(cleanText(fields.body), d));
    const buttonText = cleanLine(applyTokens(cleanLine(fields.buttonText), d)).slice(0, 80);
    const rawUrl = cleanLine(applyTokens(cleanLine(fields.buttonUrl), d));
    const msg = email.customEmail({
      siteUrl: siteUrl,
      subject: subject,
      body: body,
      preheader: preheader,
      buttonText: buttonText,
      buttonUrl: rawUrl || (buttonText ? siteUrl + "/dashboard/" : ""),
      unsubscribeUrl: (opts && opts.unsubscribeUrl) || d.unsubscribe_url || "",
      reason: (opts && opts.reason) || "You get this email because you have a sailboat account."
    });
    return { subject: subject, text: msg.text, html: msg.html, format: "html" };
  }

  function list() {
    const sample = Object.assign(defaultData());
    return TEMPLATES.map(function (t) {
      const fields = defaultFields(t.key, sample);
      return {
        key: t.key, name: t.name, trigger: t.trigger, category: t.category, marketing: !!t.marketing,
        format: "html", subject: fields.subject, defaultSubject: fields.subject
      };
    });
  }

  return {
    TOKEN_KEYS: TOKEN_KEYS,
    templates: TEMPLATES,
    find: find,
    list: list,
    defaultFields: defaultFields,
    defaultData: defaultData,
    applyTokens: applyTokens,
    render: render,
    renderCustom: renderCustom,
    tokensLine: TOKEN_KEYS.map(function (k) { return "{{" + k + "}}"; }).join(" ")
  };
};
