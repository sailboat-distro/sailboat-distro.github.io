/* Sailboat — shared email layout and message builders.
 * One HTML template with the sailboat look (white, ink black, red accent),
 * a plain-text fallback, one main button and a footer with the support address
 * and a reason line. Every link uses SITE_URL.
 */
"use strict";
const CFG = require("../assets/js/config.js");

const SUPPORT_EMAIL = "hello@sailboat.us.ci";
const INK = "#0a0a0c";
const RED = "#e0362f";
const MUTED = "#666666";
const LINE = "#e6e2dc";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function safeUrl(u) {
  const s = String(u || "").trim();
  return /^https?:\/\//i.test(s) ? s : "#";
}
function siteBase(siteUrl) {
  return String(siteUrl || CFG.siteUrl || "https://sailboat.us.ci").replace(/\/+$/, "");
}
function formatDay(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "";
  return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
}
function joinList(items) {
  const a = (items || []).filter(Boolean);
  if (a.length <= 1) return a.join("");
  return a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
}
function planById(id) {
  return CFG.plans.find(function (p) { return p.id === id; }) || null;
}
function nextPlanFor(planId) {
  const idx = CFG.plans.findIndex(function (p) { return p.id === planId; });
  if (idx === -1 || idx >= CFG.plans.length - 1) return null;
  return CFG.plans[idx + 1];
}
function limitsSentence(plan) {
  if (!plan) return "";
  const bits = [];
  bits.push("Keep " + plan.keep + "% of your royalties.");
  if (plan.maxTracks == null) bits.push("Unlimited tracks per release.");
  else bits.push("Up to " + plan.maxTracks + " tracks per release.");
  if (plan.releaseLimit == null) bits.push("Unlimited releases.");
  else bits.push(plan.releaseLimit + " release" + (plan.releaseLimit === 1 ? "" : "s") + " every " + (plan.releaseWindowDays || 7) + " days.");
  bits.push(plan.customLabel ? "Use your own label name." : "Fixed \"" + plan.labelName + "\" label name.");
  if (plan.splits) bits.push("Royalty splits with collaborators.");
  if (plan.api) bits.push("API access.");
  return bits.join(" ");
}
function planAdditions(plan, next) {
  if (!plan || !next) return [];
  const add = [];
  if (next.keep > plan.keep) add.push("keep " + next.keep + "% of your royalties");
  if (plan.maxTracks != null && next.maxTracks == null) add.push("unlimited tracks per release");
  else if (plan.maxTracks != null && next.maxTracks != null && next.maxTracks > plan.maxTracks) add.push("up to " + next.maxTracks + " tracks per release");
  if (plan.releaseLimit != null && next.releaseLimit == null) add.push("unlimited releases");
  else if (plan.releaseLimit != null && next.releaseLimit != null && next.releaseLimit > plan.releaseLimit) add.push(next.releaseLimit + " releases every " + (next.releaseWindowDays || 7) + " days");
  if (next.customLabel && !plan.customLabel) add.push("your own label name");
  if (next.splits && !plan.splits) add.push("royalty splits with collaborators");
  if (next.api && !plan.api) add.push("API access");
  if (plan.artists != null && next.artists == null) add.push("unlimited artists on one account");
  else if (plan.artists != null && next.artists != null && next.artists > plan.artists) add.push("up to " + next.artists + " artists on one account");
  if (next.priorityReview && !plan.priorityReview) add.push("priority review");
  if (next.fasterPayouts && !plan.fasterPayouts) add.push("faster payouts");
  if (next.pitchHelp && !plan.pitchHelp) add.push("playlist pitching help");
  if (next.dedicatedSupport && !plan.dedicatedSupport) add.push("a dedicated support line");
  if (!add.length && Array.isArray(next.highlights) && next.highlights.length) add.push(String(next.highlights[0]).toLowerCase());
  return add;
}
function planLimitLine(plan, codes) {
  if (!plan) return "";
  codes = Array.isArray(codes) ? codes : [];
  const hasTracks = codes.indexOf("tracks") !== -1;
  const hasFreq = codes.indexOf("frequency") !== -1;
  const parts = [];
  if (hasTracks && plan.maxTracks != null) parts.push("The " + plan.name + " plan allows up to " + plan.maxTracks + " tracks per release.");
  if (hasFreq && plan.releaseLimit != null) parts.push("The " + plan.name + " plan allows " + plan.releaseLimit + " release" + (plan.releaseLimit === 1 ? "" : "s") + " every " + (plan.releaseWindowDays || 7) + " days.");
  if (!parts.length) {
    if (plan.releaseLimit != null) parts.push("The " + plan.name + " plan allows " + plan.releaseLimit + " release" + (plan.releaseLimit === 1 ? "" : "s") + " every " + (plan.releaseWindowDays || 7) + " days.");
    if (plan.maxTracks != null) parts.push("It allows up to " + plan.maxTracks + " tracks per release.");
  }
  return parts.join(" ");
}

// Shared branded layout. Returns { html, text }.
function renderEmail(opts) {
  opts = opts || {};
  const site = siteBase(opts.siteUrl);
  const heading = String(opts.heading || "");
  const paragraphs = (Array.isArray(opts.paragraphs) ? opts.paragraphs : []).map(function (p) { return String(p == null ? "" : p); }).filter(function (p) { return p.trim() !== ""; });
  const button = opts.button && opts.button.label && opts.button.url ? { label: String(opts.button.label), url: safeUrl(opts.button.url) } : null;
  const secondary = opts.secondary && opts.secondary.label && opts.secondary.url ? { label: String(opts.secondary.label), url: safeUrl(opts.secondary.url) } : null;
  const reason = String(opts.reason || "You get this email because you have a sailboat account.");
  const preheader = String(opts.preheader || paragraphs[0] || heading).replace(/[\r\n]+/g, " ");
  const imageUrl = opts.imageUrl && /^https?:\/\//i.test(String(opts.imageUrl)) ? String(opts.imageUrl) : "";
  const unsubscribeUrl = opts.unsubscribeUrl && /^https?:\/\//i.test(String(opts.unsubscribeUrl)) ? String(opts.unsubscribeUrl) : "";
  const imageHtml = imageUrl
    ? '<img src="' + esc(imageUrl) + '" alt="" width="496" style="display:block;width:100%;max-width:496px;height:auto;border-radius:14px;margin:0 0 16px 0;border:0;">'
    : "";
  const unsubscribeHtml = unsubscribeUrl
    ? '<p style="margin:8px 0 0 0;font-size:12px;line-height:1.6;color:' + MUTED + ';">Don\'t want these emails? <a href="' + esc(unsubscribeUrl) + '" style="color:' + INK + ';">Unsubscribe</a>.</p>'
    : "";

  // Paragraph text is escaped first, then line breaks become <br>. HTML is never accepted.
  const parasHtml = paragraphs.map(function (p) {
    return '<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#333333;">' + esc(p).replace(/\r\n?|\n/g, "<br>") + "</p>";
  }).join("");

  let buttonsHtml = "";
  if (button) {
    buttonsHtml +=
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0 0;">' +
        "<tr><td style=\"border-radius:999px;background:" + RED + ";\">" +
          '<a href="' + esc(button.url) + '" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:999px;">' + esc(button.label) + "</a>" +
        "</td></tr>" +
      "</table>";
  }
  if (secondary) {
    buttonsHtml +=
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 0 0;">' +
        "<tr><td style=\"border-radius:999px;border:1px solid " + INK + ";\">" +
          '<a href="' + esc(secondary.url) + '" style="display:inline-block;padding:10px 20px;font-size:14px;font-weight:600;line-height:1.2;color:' + INK + ';text-decoration:none;border-radius:999px;">' + esc(secondary.label) + "</a>" +
        "</td></tr>" +
      "</table>";
  }

  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>" + esc(heading || "sailboat") + "</title></head>" +
    '<body style="margin:0;padding:0;background:#f4f2ee;color:' + INK + ';font-family:Inter,Helvetica,Arial,sans-serif;">' +
      '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' + esc(preheader) + "</div>" +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f2ee;">' +
        '<tr><td align="center" style="padding:28px 16px;">' +
          '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid ' + LINE + ';border-radius:18px;">' +
            "<tr><td style=\"padding:28px 32px 0 32px;\">" +
              '<span style="font-size:24px;font-weight:700;letter-spacing:-0.04em;color:' + INK + ';">sailboat</span>' +
              '<div style="width:34px;height:3px;background:' + RED + ';margin-top:8px;border-radius:2px;"></div>' +
            "</td></tr>" +
            "<tr><td style=\"padding:22px 32px 8px 32px;\">" +
              '<h1 style="margin:0 0 14px 0;font-size:24px;line-height:1.2;letter-spacing:-0.03em;color:' + INK + ';">' + esc(heading) + "</h1>" +
              imageHtml +
              parasHtml +
              buttonsHtml +
            "</td></tr>" +
            "<tr><td style=\"padding:18px 32px 26px 32px;border-top:1px solid " + LINE + ";\">" +
              '<p style="margin:0 0 4px 0;font-size:12px;line-height:1.6;color:' + MUTED + ';">Questions? Write to <a href="mailto:' + SUPPORT_EMAIL + '" style="color:' + INK + ';">' + SUPPORT_EMAIL + "</a>.</p>" +
              '<p style="margin:0;font-size:12px;line-height:1.6;color:' + MUTED + ';">' + esc(reason) + "</p>" +
              unsubscribeHtml +
            "</td></tr>" +
          "</table>" +
        "</td></tr>" +
      "</table>" +
    "</body></html>";

  const textLines = [];
  if (heading) textLines.push(heading, "");
  paragraphs.forEach(function (p) { textLines.push(p, ""); });
  if (button) textLines.push(button.label + ": " + button.url, "");
  if (secondary) textLines.push(secondary.label + ": " + secondary.url, "");
  if (imageUrl) textLines.push("Cover: " + imageUrl, "");
  textLines.push("Questions? Write to " + SUPPORT_EMAIL + ".");
  textLines.push(reason);
  if (unsubscribeUrl) textLines.push("Unsubscribe: " + unsubscribeUrl);
  textLines.push("", "sailboat");
  const text = textLines.join("\n");

  return { html: html, text: text };
}

function greetingName(name) {
  const n = String(name || "").replace(/[\r\n]+/g, " ").trim();
  return n || "there";
}

function welcomeEmail(opts) {
  opts = opts || {};
  const site = siteBase(opts.siteUrl);
  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: "Your account is ready. Start your first release.",
    heading: "Welcome to sailboat",
    paragraphs: [
      "Hi " + greetingName(opts.name) + ",",
      "Your sailboat account is ready. Here is what to do first:",
      "1. Open your dashboard and check your artist or label name.",
      "2. Create your first release. Add the title, cover art, audio file and release date.",
      "3. Submit it for review. The sailboat team checks it and sends it to your stores.",
      "Paid plans start at $1 per month. They give you more tracks, more releases and a higher share of your royalties."
    ],
    button: { label: "Start your first release", url: site + "/dashboard/new/" },
    secondary: { label: "See paid plans", url: site + "/plans/" },
    reason: "You get this email because you joined sailboat."
  });
  return { subject: "Welcome to sailboat", text: msg.text, html: msg.html };
}

function planRequestReceivedEmail(opts) {
  opts = opts || {};
  const plan = opts.plan;
  const site = siteBase(opts.siteUrl);
  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: "We got your request for the " + plan.name + " plan.",
    heading: "We got your plan request",
    paragraphs: [
      "Hi " + greetingName(opts.name) + ",",
      "We got your request for the " + plan.name + " plan ($" + plan.price + " per month).",
      "The sailboat team will activate your plan as soon as your payment is confirmed.",
      "Here is what the " + plan.name + " plan includes: " + limitsSentence(plan)
    ],
    button: { label: "Open your profile", url: site + "/dashboard/profile/" },
    reason: "You get this email because you asked for a plan change on sailboat."
  });
  return { subject: "We got your plan request: " + plan.name, text: msg.text, html: msg.html };
}

function planApprovedEmail(opts) {
  opts = opts || {};
  const plan = opts.plan;
  const site = siteBase(opts.siteUrl);
  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: "Your " + plan.name + " plan is active now.",
    heading: "Your " + plan.name + " plan is active",
    paragraphs: [
      "Hi " + greetingName(opts.name) + ",",
      "Your payment for the " + plan.name + " plan ($" + plan.price + " per month) was confirmed. Your plan is active now.",
      "Your new limits: " + limitsSentence(plan)
    ],
    button: { label: "Open your dashboard", url: site + "/dashboard/" },
    reason: "You get this email because your sailboat plan changed."
  });
  return { subject: "Your sailboat plan is active: " + plan.name, text: msg.text, html: msg.html };
}

function planLimitNudgeEmail(opts) {
  opts = opts || {};
  const plan = opts.plan;
  const next = opts.nextPlan;
  const site = siteBase(opts.siteUrl);
  const limitLine = String(opts.limitLine || "").trim();
  const additions = planAdditions(plan, next);
  const addText = additions.length ? "It adds: " + joinList(additions) + "." : String(next.tagline || next.short || "");
  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: "The next plan up is " + next.name + " at $" + next.price + " per month.",
    heading: limitLine ? "You reached a plan limit" : "Get more with " + next.name,
    paragraphs: [
      "Hi " + greetingName(opts.name) + ",",
      limitLine || "You can do more on sailboat with the " + next.name + " plan.",
      "The next plan up is " + next.name + " at $" + next.price + " per month.",
      addText
    ],
    button: { label: "Request an upgrade", url: site + "/dashboard/profile/" },
    reason: "You get this email because you are on the " + plan.name + " plan on sailboat."
  });
  return { subject: "More room with the " + next.name + " plan", text: msg.text, html: msg.html };
}

// Staff custom email. The body is plain text: blank lines start a new paragraph
// and single line breaks stay as line breaks. All text is escaped, never HTML.
function customEmail(opts) {
  opts = opts || {};
  const site = siteBase(opts.siteUrl);
  const subject = String(opts.subject || "").replace(/[\r\n]+/g, " ").trim();
  const body = String(opts.body || "").replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim();
  const paragraphs = body.split(/\n{2,}/).map(function (p) { return p.trim(); }).filter(function (p) { return p !== ""; });
  const buttonText = String(opts.buttonText || "").replace(/[\r\n]+/g, " ").trim();
  const rawUrl = String(opts.buttonUrl || "").trim();
  const buttonUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : site + "/dashboard/";
  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: String(opts.preheader || "").replace(/[\r\n]+/g, " ").trim(),
    heading: subject,
    imageUrl: opts.imageUrl || "",
    paragraphs: paragraphs.length ? paragraphs : [""],
    button: buttonText ? { label: buttonText, url: buttonUrl } : null,
    reason: String(opts.reason || "You get this email because you have a sailboat account."),
    unsubscribeUrl: opts.unsubscribeUrl || ""
  });
  return { subject: subject, text: msg.text, html: msg.html };
}

function rewardEmail(opts) {
  opts = opts || {};
  const site = siteBase(opts.siteUrl);
  const type = String(opts.type || "");
  const plan = opts.plan || null;
  const untilText = String(opts.untilText || "");
  let subject = "You got a reward on sailboat";
  let heading = "You got a reward";
  let paragraphs = ["Hi " + greetingName(opts.name) + ","];

  if (type === "discount") {
    const target = plan ? "for the " + plan.name + " plan" : "for your next plan";
    subject = "You got a discount code " + target;
    heading = "You got a discount code";
    paragraphs.push("You got a discount code " + target + ": " + String(opts.code || "") + ".");
    paragraphs.push("Request the plan on your profile page and add the code in the note.");
  } else if (type === "bonus_month") {
    subject = "You got a bonus month on " + plan.name;
    heading = "You got a bonus month";
    paragraphs.push("You got a bonus month on the " + plan.name + " plan until " + untilText + ".");
    paragraphs.push("Your plan stays active until then. After that it continues as your normal plan.");
  } else {
    subject = "You got a free upgrade to " + plan.name;
    heading = "You got a free upgrade";
    paragraphs.push("You got a free upgrade to " + plan.name + " until " + untilText + ".");
    paragraphs.push("Your new limits: " + limitsSentence(plan));
    paragraphs.push("On " + untilText + " your plan goes back to " + (opts.basePlan ? opts.basePlan.name : "your earlier plan") + ".");
  }

  const msg = renderEmail({
    siteUrl: opts.siteUrl,
    preheader: paragraphs[1] || subject,
    heading: heading,
    paragraphs: paragraphs,
    button: { label: "Open your dashboard", url: site + "/dashboard/" },
    reason: "You get this email because the sailboat team added a reward to your account."
  });
  return { subject: subject, text: msg.text, html: msg.html };
}

module.exports = {
  SUPPORT_EMAIL: SUPPORT_EMAIL,
  joinList: joinList,
  renderEmail: renderEmail,
  formatDay: formatDay,
  planById: planById,
  nextPlanFor: nextPlanFor,
  limitsSentence: limitsSentence,
  planAdditions: planAdditions,
  planLimitLine: planLimitLine,
  welcomeEmail: welcomeEmail,
  planRequestReceivedEmail: planRequestReceivedEmail,
  planApprovedEmail: planApprovedEmail,
  planLimitNudgeEmail: planLimitNudgeEmail,
  rewardEmail: rewardEmail,
  customEmail: customEmail
};
