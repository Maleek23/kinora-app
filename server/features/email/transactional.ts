import { Resend } from "resend";
import { emailFrom, publicUrl, supportEmail } from "../../utils/site";

/**
 * Beta invites and purchase receipts, sent through Resend when RESEND_API_KEY
 * is set. Without a key (or under NODE_ENV=test) nothing is sent and the
 * caller gets { sent: false, reason }, so /admin can show the invite link to
 * copy and send by hand.
 *
 * Copy adapted from the founder's drafted sequences (beta invite email 1 and
 * the LUT-pack delivery email). Optional settings:
 *   FOUNDER_NAME      sign-off (default "The Kinora team")
 *   TESTFLIGHT_LINK   public TestFlight link, added to the invite when set
 *   POSTAL_ADDRESS    shown in the footer when set
 */

export type SendResult = { sent: true; id?: string } | { sent: false; reason: string };

let client: Resend | null = null;
export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "test";
}
function resend(): Resend | null {
  if (!emailConfigured()) return null;
  return (client ??= new Resend(process.env.RESEND_API_KEY!));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const founder = () => process.env.FOUNDER_NAME?.trim() || "The Kinora team";

/** The founder's email layout: white card, small KINORA mark, one dark button. */
function layout(preview: string, bodyHtml: string, footer: string): string {
  const addr = process.env.POSTAL_ADDRESS?.trim();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f3f5f6;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#15212b">
<div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px">
<tr><td style="padding:28px 28px 8px;font-size:13px;letter-spacing:4px;font-weight:600">KINORA</td></tr>
<tr><td style="padding:8px 28px 28px;font-size:16px;line-height:1.55">${bodyHtml}</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:12px;line-height:1.5;color:#5b6873;border-top:1px solid #d6dde2">${esc(footer)}${addr ? `<br>Kinora · ${esc(addr)}` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}
const p = (s: string) => `<p style="margin:0 0 14px">${s}</p>`;
const h = (s: string) => `<h2 style="font-size:17px;margin:24px 0 8px">${s}</h2>`;
const ul = (items: string[]) => `<ul style="margin:0 0 16px;padding-left:20px">${items.map(i => `<li style="margin:0 0 6px">${i}</li>`).join("")}</ul>`;
const button = (href: string, label: string) => `<p style="margin:24px 0"><a href="${esc(href)}" style="background:#15212b;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block">${esc(label)}</a></p>`;

export function inviteLink(code: string): string {
  return `${publicUrl()}/beta?code=${encodeURIComponent(code)}`;
}

export function betaInviteEmail(opts: { to: string; code: string; firstName?: string | null; expiresAt: Date }) {
  const link = inviteLink(opts.code);
  const tf = process.env.TESTFLIGHT_LINK?.trim();
  const name = opts.firstName?.trim() || "there";
  const expires = opts.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const subject = "You're in: the Kinora beta";
  const preview = "Your invite link, what works, what doesn't yet, and the one thing I'd love you to try.";
  const html = layout(preview, [
    p(`Hi ${esc(name)},`),
    p("You're in. Thanks for helping, and please be blunt."),
    h("Join the beta"),
    p(`This link is just for you and works once, until ${esc(expires)}. Sign up or log in with it and your account joins the beta.`),
    button(link, "Join the Kinora beta"),
    tf ? h("On iPhone") + ul(["Install Apple's <strong>TestFlight</strong> app from the App Store.", "Open the TestFlight link on your iPhone and tap <strong>Accept</strong>, then <strong>Install</strong>."]) + button(tf, "Install with TestFlight") : "",
    h("What works"),
    ul(["Develop photos and RAW files with a film look, in your browser or on iPhone.", "Export the look as a .cube LUT for Resolve or CapCut."]),
    h("What doesn't yet"),
    ul(["It's a beta: expect bugs, and the odd crash on very large RAW files.", "The film looks are <strong>modelled</strong>, not yet checked against real film rolls."]),
    h("The one thing I'd love you to do this week"),
    p("Develop three of your own shots. Tell me which look felt most like film to you, and where any look felt wrong (skin, highlights, night lights)."),
    p(`Reply to this email, or use <strong>Send feedback</strong> on your Home page in Kinora.`),
    p(esc(founder())),
  ].join(""), "You're getting this because you joined the Kinora beta waitlist. Reply \"stop\" and we won't email you again.");
  const text = [
    `Hi ${name},`, "", "You're in. Thanks for helping, and please be blunt.", "",
    "JOIN THE BETA", "", `This link is just for you and works once, until ${expires}. Sign up or log in with it and your account joins the beta.`, "",
    `Join the Kinora beta: ${link}`, "",
    ...(tf ? ["ON IPHONE", "", "- Install Apple's TestFlight app from the App Store.", "- Open the link below on your iPhone and tap Accept, then Install.", "", `Install with TestFlight: ${tf}`, ""] : []),
    "WHAT WORKS", "", "- Develop photos and RAW files with a film look, in your browser or on iPhone.", "- Export the look as a .cube LUT for Resolve or CapCut.", "",
    "WHAT DOESN'T YET", "", "- It's a beta: expect bugs, and the odd crash on very large RAW files.", "- The film looks are modelled, not yet checked against real film rolls.", "",
    "THE ONE THING I'D LOVE YOU TO DO THIS WEEK", "", "Develop three of your own shots. Tell me which look felt most like film to you, and where any look felt wrong (skin, highlights, night lights).", "",
    "Reply to this email, or use Send feedback on your Home page in Kinora.", "", founder(), "", "--",
    "You're getting this because you joined the Kinora beta waitlist. Reply \"stop\" and we won't email you again.",
  ].join("\n");
  return { subject, html, text, link };
}

export function receiptEmail(opts: { productName: string; order: string; amount: string; isPack: boolean }) {
  const downloads = `${publicUrl()}/downloads`;
  const subject = opts.isPack ? `Your Kinora pack: download and install` : `Your Founder Pro lifetime is active`;
  const preview = opts.isPack ? "Your download link, which folder to use for your camera, and a 2-minute install." : "Pro is yours for the life of Kinora. Both LUT packs are in Your downloads.";
  const body = opts.isPack ? [
    p(`Thanks for buying the ${esc(opts.productName)} (order ${esc(opts.order)}, ${esc(opts.amount)}). Here it is:`),
    button(downloads, "Download your pack"),
    h("Pick the right folder"),
    p("The pack is sorted by what you shoot. Use the folder that matches your footage. Use the 65-point files for grading and the 33-point ones for monitoring or editors that prefer smaller files."),
    h("Install in Resolve (free)"),
    p("Project Settings → Color Management → Open LUT Folder. Copy the folder in, then Update Lists. On the Color page: right-click a node → LUT."),
    h("Install in CapCut"),
    p("Adjust → LUT → Import → choose the .cube."),
    p("The LUTs carry colour only. Grain and halation go on top in your editor. The READ ME in the pack has the details."),
  ] : [
    p(`Thanks for buying ${esc(opts.productName)} (order ${esc(opts.order)}, ${esc(opts.amount)}). Your account now has Pro for the life of Kinora, with nothing to renew.`),
    p("Both LUT packs are included. Download them any time:"),
    button(downloads, "Open Your downloads"),
  ];
  const html = layout(preview, [p("Hi,"), ...body,
    p(`Something not working? Reply here or write to ${esc(supportEmail())}. Refunds follow our refund policy: ${esc(publicUrl())}/refunds.`),
    p(esc(founder()))].join(""), "You're getting this because you bought something from Kinora. This is a receipt, not marketing.");
  const text = [`Hi,`, "", opts.isPack
    ? `Thanks for buying the ${opts.productName} (order ${opts.order}, ${opts.amount}).\n\nDownload your pack: ${downloads}\n\nInstall in Resolve (free): Project Settings → Color Management → Open LUT Folder. Copy the folder in, then Update Lists. On the Color page: right-click a node → LUT.\nInstall in CapCut: Adjust → LUT → Import → choose the .cube.\n\nThe LUTs carry colour only. Grain and halation go on top in your editor.`
    : `Thanks for buying ${opts.productName} (order ${opts.order}, ${opts.amount}). Your account now has Pro for the life of Kinora.\n\nBoth LUT packs are included: ${downloads}`,
    "", `Something not working? Reply here or write to ${supportEmail()}. Refund policy: ${publicUrl()}/refunds`, "", founder()].join("\n");
  return { subject, html, text };
}

async function send(to: string, m: { subject: string; html: string; text: string }): Promise<SendResult> {
  const r = resend();
  if (!r) return { sent: false, reason: process.env.NODE_ENV === "test" ? "Email is off in tests." : "Email isn't set up (RESEND_API_KEY is unset)." };
  try {
    const { data, error } = await r.emails.send({ from: emailFrom(), to: [to], replyTo: supportEmail(), subject: m.subject, html: m.html, text: m.text });
    if (error) return { sent: false, reason: error.message };
    return { sent: true, id: data?.id };
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message : "Sending failed." };
  }
}

export function sendBetaInvite(opts: { to: string; code: string; firstName?: string | null; expiresAt: Date }): Promise<SendResult> {
  return send(opts.to, betaInviteEmail(opts));
}

export function sendPurchaseReceipt(to: string, opts: Parameters<typeof receiptEmail>[0]): Promise<SendResult> {
  return send(to, receiptEmail(opts));
}

/**
 * The trial reminder: sent when Stripe says a trial ends in 3 days, so nobody
 * is charged by surprise. Plain about the date, the amount and how to cancel.
 */
export function trialEndingEmail(opts: { plan: string; endsAt: Date; amount: string; manageUrl: string }) {
  const when = opts.endsAt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const subject = `Your ${opts.plan} trial ends on ${when}`;
  const preview = `Then ${opts.amount}. Cancel before then and you won't be charged.`;
  const html = layout(preview, [
    p("Hi,"),
    p(`Your free ${esc(opts.plan)} trial ends on <b>${esc(when)}</b>. Then your card is charged <b>${esc(opts.amount)}</b> and ${esc(opts.plan)} carries on.`),
    p("Want to keep it? You don't need to do anything. Not for you? Cancel before then and you won't be charged. Your edits and photos stay either way."),
    button(opts.manageUrl, "Manage or cancel"),
    p(esc(founder())),
  ].join(""), "You're getting this because you started a Kinora trial. It's a billing notice, not marketing.");
  const text = [`Hi,`, "", `Your free ${opts.plan} trial ends on ${when}. Then your card is charged ${opts.amount} and ${opts.plan} carries on.`, "",
    "Want to keep it? You don't need to do anything. Not for you? Cancel before then and you won't be charged. Your edits and photos stay either way.", "",
    `Manage or cancel: ${opts.manageUrl}`, "", founder()].join("\n");
  return { subject, html, text };
}

export function sendTrialEnding(to: string, opts: Parameters<typeof trialEndingEmail>[0]): Promise<SendResult> {
  return send(to, trialEndingEmail(opts));
}

/** The admin sign-in code: proves the admin owns the inbox before /admin opens. */
export function sendAdminCode(to: string, code: string): Promise<SendResult> {
  const subject = `Kinora admin code: ${code}`;
  const html = layout(`Your admin code is ${code}`, [
    p("Hi,"),
    p(`Your code to open Kinora admin is <b style="font-size:22px;letter-spacing:4px">${esc(code)}</b>. It works for 10 minutes.`),
    p("Didn't ask for it? Someone may know your password: change it, and nothing else is needed. The code alone opens nothing."),
    p(esc(founder())),
  ].join(""), "Security notice for a Kinora admin account.");
  const text = [`Your code to open Kinora admin is ${code}. It works for 10 minutes.`, "", "Didn't ask for it? Change your password. The code alone opens nothing.", "", founder()].join("\n");
  return send(to, { subject, html, text });
}

/**
 * A shared roll developed: sent once to everyone on the roll (except a host
 * who developed it themselves). It names the roll and the counts, never the
 * other people's emails.
 */
export function rollDevelopedEmail(opts: { rollName: string; frames: number; people: number; url: string }) {
  const subject = `"${opts.rollName}" developed`;
  const counts = `${opts.frames} frame${opts.frames === 1 ? "" : "s"} by ${opts.people} ${opts.people === 1 ? "person" : "people"}`;
  const preview = `${counts}. Nobody has seen them until now.`;
  const html = layout(preview, [
    p(`Your shared roll <b>${esc(opts.rollName)}</b> is back from the lab: ${esc(counts)}.`),
    p("Every frame is printed through the roll's look. Open it to see what everyone shot, then save the contact sheet or the reveal video."),
    button(opts.url, "See the roll"),
    p(esc(founder())),
  ].join(""), "You're getting this because you're on this shared roll in Kinora.");
  const text = [`Your shared roll "${opts.rollName}" is back from the lab: ${counts}.`, "", "Every frame is printed through the roll's look. See it here:", opts.url, "", founder()].join("\n");
  return { subject, html, text };
}

export function sendRollDeveloped(to: string, opts: Parameters<typeof rollDevelopedEmail>[0]): Promise<SendResult> {
  return send(to, rollDevelopedEmail(opts));
}

/** "Roll again with the same people": someone from a roll you were on started the next one. */
export function rollAgainEmail(opts: { by: string | null; rollName: string; fromRoll: string; url: string }) {
  const who = opts.by || "A friend";
  const subject = `${who} started "${opts.rollName}" with your group`;
  const preview = `Same people as "${opts.fromRoll}". Join to add your frames before it develops.`;
  const html = layout(preview, [
    p(`${esc(who)} started a new shared roll, <b>${esc(opts.rollName)}</b>, with everyone from <b>${esc(opts.fromRoll)}</b>.`),
    p("Join to add your frames. Like last time, nobody sees anything until it develops."),
    button(opts.url, "See the invite"),
    p(esc(founder())),
  ].join(""), "You're getting this because you were on the earlier roll in Kinora. Declining the invite stops messages about this roll.");
  const text = [`${who} started a new shared roll, "${opts.rollName}", with everyone from "${opts.fromRoll}".`, "", "Join to add your frames:", opts.url, "", founder()].join("\n");
  return { subject, html, text };
}

export function sendRollAgain(to: string, opts: Parameters<typeof rollAgainEmail>[0]): Promise<SendResult> {
  return send(to, rollAgainEmail(opts));
}
