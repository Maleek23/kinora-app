import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { Resend } from "resend";
import { ONE_TIME, isProductId } from "@shared/tiers";
import { emailFrom, publicUrl, supportEmail } from "../../utils/site";
import { logger } from "../../utils/logger";
import { requireAdmin } from "../growth/routes";
import { channelStore } from "../channels/store";
import { onPayment, onSignup, onStep } from "../channels/hooks";
import { emailStore, type SendRow } from "./sendStore";
import { TEMPLATES, type TemplateId } from "./sequenceTemplates";

/**
 * Automated email sequences, sent through Resend's free tier.
 *
 * Schedules (one row per email per person in email_sends; the dedupe key makes
 * scheduling idempotent and a second send impossible):
 *   waitlist   on joining the iPhone-beta waitlist: W1 now, W2 day 3, W3 day 8
 *   beta       on redeeming a beta invite (the invite itself is B1): B2 day 2, B3 day 6, B4 day 13
 *   pack       on buying a LUT pack (the receipt is P1): P2 day 5
 *   nudge      signed up, no look applied after 2 days ("nudge-look");
 *              applied a look, no export 3 days later ("nudge-export")
 * Each email re-checks its condition when due (e.g. W2 skips anyone who has
 * exported; W2/W3 stop once invited to the beta; nudges skip once done), skips
 * unsubscribed addresses, sends at most one sequence email per address per day
 * (the later one waits a day) and expires if it's more than 3 days late.
 *
 * Who sends: a setInterval worker in the web process (EMAIL_WORKER=off to turn
 * it off; every EMAIL_WORKER_MINUTES, default 5) guarded by a lease in the
 * database so two processes never send the same batch, and/or GET or POST
 * /api/cron/email with CRON_SECRET for a free external cron (cron-job.org,
 * Render cron), which also wakes a sleeping free instance.
 *
 * Transport: Resend when RESEND_API_KEY is set; otherwise every email is only
 * logged (status "logged"). Tests always use a fake transport; nothing leaves.
 *
 * Every email carries a one-click unsubscribe link (HMAC token, no login) and
 * List-Unsubscribe headers, plus POSTAL_ADDRESS in the footer. With a real
 * transport and no POSTAL_ADDRESS, emails wait (CAN-SPAM needs the address).
 */

export type SequenceId = "waitlist" | "beta" | "pack" | "nudge";
const SEQUENCES: Record<Exclude<SequenceId, "nudge">, { template: TemplateId; days: number }[]> = {
  waitlist: [{ template: "waitlist-1", days: 0 }, { template: "waitlist-2", days: 3 }, { template: "waitlist-3", days: 8 }],
  beta: [{ template: "beta-2", days: 2 }, { template: "beta-3", days: 6 }, { template: "beta-4", days: 13 }],
  pack: [{ template: "lutpack-2", days: 5 }],
};
const DAY = 86400000;
const EXPIRE_MS = 3 * DAY;
const STALE_MS = 10 * 60 * 1000;
const normEmail = (e: string) => e.trim().toLowerCase();

// ---------------------------------------------------------------- transport
export interface OutgoingEmail { to: string; subject: string; html: string; text: string; headers: Record<string, string> }
export interface EmailTransport { readonly kind: "resend" | "log" | "fake"; send(m: OutgoingEmail): Promise<{ id?: string }> }

class LogTransport implements EmailTransport {
  readonly kind = "log" as const;
  async send(m: OutgoingEmail) {
    console.log(`[email] (not sent: RESEND_API_KEY is unset) to=${m.to} subject="${m.subject}"`);
    return { id: undefined };
  }
}
class ResendTransport implements EmailTransport {
  readonly kind = "resend" as const;
  private client = new Resend(process.env.RESEND_API_KEY!);
  async send(m: OutgoingEmail) {
    const { data, error } = await this.client.emails.send({ from: emailFrom(), to: [m.to], replyTo: supportEmail(), subject: m.subject, html: m.html, text: m.text, headers: m.headers });
    if (error) throw new Error(error.message);
    return { id: data?.id };
  }
}

let override: EmailTransport | null = null;
/** Tests: capture emails instead of sending. Pass null to go back to the default. */
export function setEmailTransport(t: EmailTransport | null) { override = t; }
function transport(): EmailTransport {
  if (override) return override;
  if (process.env.NODE_ENV === "test" || !process.env.RESEND_API_KEY) return new LogTransport();
  return new ResendTransport();
}

// ---------------------------------------------------------------- unsubscribe tokens
const tokenSecret = () => process.env.EMAIL_TOKEN_SECRET || process.env.SESSION_SECRET || "kinora-dev-email-token";
export function unsubscribeToken(email: string): string {
  return createHmac("sha256", tokenSecret()).update("unsubscribe:" + normEmail(email)).digest("base64url").slice(0, 32);
}
export function unsubscribeUrl(email: string): string {
  return `${publicUrl()}/api/email/unsubscribe?e=${encodeURIComponent(normEmail(email))}&t=${unsubscribeToken(email)}`;
}
function tokenOk(email: string, token: string): boolean {
  const want = Buffer.from(unsubscribeToken(email)), got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ---------------------------------------------------------------- scheduling
export async function scheduleSequence(seq: Exclude<SequenceId, "nudge">, who: { email: string; userId?: number | null; key?: string }, start = new Date()) {
  const email = normEmail(who.email);
  let created = 0;
  for (const s of SEQUENCES[seq]) {
    const r = await emailStore.schedule({
      dedupeKey: `${seq}:${s.template}:${who.key ?? who.userId ?? email}`,
      userId: who.userId ?? null, email, sequence: seq, template: s.template, dueAt: new Date(start.getTime() + s.days * DAY),
    });
    if (r === "created") created++;
  }
  return created;
}

export async function scheduleNudge(kind: "nudge-look" | "nudge-export", user: { id: number; email: string }, start = new Date()) {
  return emailStore.schedule({
    dedupeKey: `nudge:${kind}:${user.id}`, userId: user.id, email: normEmail(user.email), sequence: "nudge", template: kind,
    dueAt: new Date(start.getTime() + (kind === "nudge-look" ? 2 : 3) * DAY),
  });
}

// ---------------------------------------------------------------- conditions
async function userProgress(row: SendRow) {
  const { storage } = await import("../../core/storage");
  const user = row.userId != null ? await storage.getUser(row.userId) : await storage.getUserByEmail(row.email);
  if (!user) return { user: null, look: false, exported: false };
  const [p, v] = await Promise.all([channelStore.progress(user.id), channelStore.visitorForUser(user.id)]);
  return { user, look: !!(p.firstLookAt || v?.firstLookAt), exported: !!(p.firstExportAt || v?.firstExportAt) };
}

/** Null to send, or why this email is skipped. */
async function skipReason(row: SendRow): Promise<string | null> {
  if (await emailStore.isSuppressed(row.email)) return "unsubscribed";
  const t = row.template as TemplateId;
  if (t === "waitlist-2" || t === "waitlist-3") {
    const { growthStore } = await import("../growth/store");
    const w = (await growthStore.waitlist()).find(x => x.email === row.email);
    if (!w) return "left the waitlist";
    if (w.inviteCode) return "invited to the beta";
    if (t === "waitlist-2" && (await userProgress(row)).exported) return "already exported";
    return null;
  }
  if (row.userId != null || t.startsWith("nudge") || t.startsWith("beta")) {
    const p = await userProgress(row);
    if (row.userId != null && !p.user) return "account deleted";
    if (t === "beta-2" && p.look && p.exported) return "already developed and exported";
    if (t === "nudge-look" && p.look) return "already applied a look";
    if (t === "nudge-export" && p.exported) return "already exported";
  }
  return null;
}

// ---------------------------------------------------------------- rendering
const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function withUtm(url: string, template: string) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return url;
    u.searchParams.set("utm_source", "kinora_email"); u.searchParams.set("utm_medium", "email"); u.searchParams.set("utm_campaign", template);
    return u.toString();
  } catch { return url; }
}

export function renderEmail(row: Pick<SendRow, "email" | "template" | "dedupeKey">): OutgoingEmail {
  const tpl = TEMPLATES[row.template as TemplateId];
  if (!tpl) throw new Error(`unknown template ${row.template}`);
  const base = publicUrl();
  const mail = `mailto:${supportEmail()}`;
  const product = row.dedupeKey.split(":").pop() ?? "";
  const unsub = unsubscribeUrl(row.email);
  const vars: Record<string, string> = {
    first_name: "there",
    founder_name: process.env.FOUNDER_NAME?.trim() || "The Kinora team",
    web_app_link: withUtm(`${base}/lab`, row.template),
    app_link: withUtm(process.env.APP_LINK?.trim() || `${base}/lab`, row.template),
    testflight_link: process.env.TESTFLIGHT_LINK?.trim() || withUtm(`${base}/beta`, row.template),
    discord_link: process.env.DISCORD_LINK?.trim() || `${mail}?subject=${encodeURIComponent("Kinora beta")}`,
    feedback_link: process.env.FEEDBACK_FORM_LINK?.trim() || `${mail}?subject=${encodeURIComponent("Kinora feedback")}`,
    feedback_form_link: process.env.FEEDBACK_FORM_LINK?.trim() || `${mail}?subject=${encodeURIComponent("Kinora feedback")}`,
    social_link: process.env.SOCIAL_LINK?.trim() || withUtm(`${base}/welcome`, row.template),
    pack_name: isProductId(product) ? ONE_TIME[product].name : "Kinora LUT pack",
    order_number: "",
    pack_download_link: `${base}/downloads`,
    node_kit_link: process.env.NODE_KIT_LINK?.trim() || `${base}/downloads`,
    refund_policy_link: `${base}/refunds`,
    unsubscribe_link: unsub,
    postal_address: process.env.POSTAL_ADDRESS?.trim() || "(postal address not set)",
  };
  const fill = (s: string, html: boolean) => s.replace(/\{([a-z_]+)\}/g, (m, k: string) => (k in vars ? (html ? escHtml(vars[k]) : vars[k]) : m));
  const subject = fill(tpl.subject, false);
  return {
    to: row.email, subject,
    text: fill(tpl.text, false),
    html: fill(tpl.html.replace("{subject}", escHtml(subject)), true),
    headers: { "List-Unsubscribe": `<${unsub}>, <mailto:${supportEmail()}?subject=unsubscribe>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

// ---------------------------------------------------------------- the worker
export interface TickResult { ran: boolean; claimed: number; sent: number; logged: number; skipped: number; postponed: number; failed: number }
const HOLDER = `${process.pid}-${randomBytes(4).toString("hex")}`;

export async function runEmailTick(now = new Date(), limit = 50): Promise<TickResult> {
  const r: TickResult = { ran: false, claimed: 0, sent: 0, logged: 0, skipped: 0, postponed: 0, failed: 0 };
  if (!(await emailStore.acquireLock("email-worker", HOLDER, 5 * 60 * 1000, now))) return r;
  r.ran = true;
  try {
    const t = transport();
    const rows = await emailStore.claimDue(now, limit, STALE_MS);
    r.claimed = rows.length;
    for (const row of rows) {
      try {
        if (now.getTime() - row.dueAt.getTime() > EXPIRE_MS) { await emailStore.finish(row.id, "skipped", { error: "expired: more than 3 days late" }); r.skipped++; continue; }
        const why = await skipReason(row);
        if (why) { await emailStore.finish(row.id, "skipped", { error: why }); r.skipped++; continue; }
        // One sequence email per address per day: the later one waits.
        const last = await emailStore.lastSentTo(row.email);
        if (last && now.getTime() - last.getTime() < 20 * 3600000) { await emailStore.postpone(row.id, new Date(last.getTime() + DAY), "waiting a day: one email per day"); r.postponed++; continue; }
        if (t.kind === "resend" && !process.env.POSTAL_ADDRESS?.trim()) { await emailStore.postpone(row.id, new Date(now.getTime() + 6 * 3600000), "waiting for POSTAL_ADDRESS"); r.postponed++; continue; }
        const sent = await t.send(renderEmail(row));
        await emailStore.finish(row.id, t.kind === "log" ? "logged" : "sent", { providerId: sent.id ?? null, at: now });
        if (t.kind === "log") r.logged++; else r.sent++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (row.attempts < 3) { await emailStore.postpone(row.id, new Date(now.getTime() + 30 * 60000), `retrying: ${msg}`.slice(0, 300)); r.postponed++; }
        else { await emailStore.finish(row.id, "failed", { error: msg.slice(0, 300) }); r.failed++; }
        logger.error(`[email] ${row.template} to ${row.email} failed`, e);
      }
    }
  } finally {
    await emailStore.releaseLock("email-worker", HOLDER).catch(() => {});
  }
  return r;
}

let timer: NodeJS.Timeout | null = null;
export function startEmailWorker() {
  if (timer || process.env.NODE_ENV === "test" || process.env.EMAIL_WORKER === "off") return;
  const minutes = Math.max(1, Number(process.env.EMAIL_WORKER_MINUTES) || 5);
  timer = setInterval(() => { void runEmailTick().catch(e => logger.error("[email] worker tick failed", e)); }, minutes * 60000);
  timer.unref?.();
  console.log(`[email] sequence worker every ${minutes} min (${process.env.RESEND_API_KEY ? "sending through Resend" : "log only: RESEND_API_KEY is unset"})`);
}

// ---------------------------------------------------------------- listeners
let wired = false;
/** Schedule sequence emails from funnel moments. Called once at start (and by tests). */
export function wireEmailSequences() {
  if (wired) return;
  wired = true;
  onSignup(async ({ user, visitor }) => {
    if (!user.email) return;
    await scheduleNudge("nudge-look", user);
    // Applied a look before signing up but hasn't exported: the export nudge, timed from now.
    if (visitor?.firstLookAt && !visitor.firstExportAt) await scheduleNudge("nudge-export", user);
  });
  onStep(async ({ userId, step }) => {
    if (step !== "look") return;
    const { storage } = await import("../../core/storage");
    const user = await storage.getUser(userId);
    if (user?.email) await scheduleNudge("nudge-export", user);
  });
  onPayment(async (e) => {
    if (e.kind !== "one_time" || !e.product || !isProductId(e.product) || ONE_TIME[e.product].kind !== "pack") return;
    const { storage } = await import("../../core/storage");
    const user = await storage.getUser(e.userId);
    if (user?.email) await scheduleSequence("pack", { email: user.email, userId: user.id, key: `${user.id}:${e.product}` });
  });
}

// ---------------------------------------------------------------- routes
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)} · Kinora</title>
<style>body{margin:0;background:#f3f5f6;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#15212b}main{max-width:480px;margin:10vh auto;background:#fff;border-radius:8px;padding:28px}h1{font-size:20px;margin:0 0 12px}button{background:#15212b;color:#fff;border:0;border-radius:6px;padding:12px 20px;font-weight:600;font-size:15px;cursor:pointer}a{color:#15212b}</style></head>
<body><main><p style="letter-spacing:4px;font-size:13px;font-weight:600">KINORA</p>${body}</main></body></html>`;

const unsubLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const cronLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = (req.get("authorization")?.replace(/^Bearer\s+/i, "") || String(req.query.key ?? "")).trim();
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 *   GET  /api/email/unsubscribe?e=&t=   a page with one "Unsubscribe" button
 *   POST /api/email/unsubscribe?e=&t=   unsubscribe (the button, and mail apps' one-click List-Unsubscribe-Post)
 *   GET|POST /api/cron/email            run the worker once; needs CRON_SECRET (?key= or Authorization: Bearer)
 *   GET  /api/admin/emails              admin: recent sends, counts per email, ?email= one person's log
 */
export function registerEmailSequenceRoutes(app: Express) {
  wireEmailSequences();

  const read = (req: Request) => ({ email: normEmail(String(req.query.e ?? "")), token: String(req.query.t ?? "") });
  app.get("/api/email/unsubscribe", unsubLimiter, (req: Request, res: Response) => {
    const { email, token } = read(req);
    res.set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex");
    if (!email || !tokenOk(email, token)) return res.status(400).type("html").send(page("Link not valid", `<h1>This unsubscribe link isn't valid</h1><p>Reply to any Kinora email with "unsubscribe" and we'll take you off by hand, or write to <a href="mailto:${escHtml(supportEmail())}">${escHtml(supportEmail())}</a>.</p>`));
    const action = `/api/email/unsubscribe?e=${encodeURIComponent(email)}&t=${encodeURIComponent(token)}`;
    res.type("html").send(page("Unsubscribe", `<h1>Stop Kinora emails to ${escHtml(email)}?</h1><p>You'll still get receipts and password resets.</p><form method="post" action="${escHtml(action)}"><button type="submit" data-testid="unsubscribe-confirm">Unsubscribe</button></form>`));
  });
  app.post("/api/email/unsubscribe", unsubLimiter, async (req: Request, res: Response) => {
    const { email, token } = read(req);
    res.set("Cache-Control", "no-store");
    if (!email || !tokenOk(email, token)) return res.status(400).type("html").send(page("Link not valid", `<h1>This unsubscribe link isn't valid</h1>`));
    try {
      await emailStore.suppress(email, "unsubscribe link");
      await emailStore.cancelPending({ email }, "unsubscribed");
    } catch (e) {
      logger.error("[email] unsubscribe failed", e);
      return res.status(500).type("html").send(page("Try again", `<h1>That didn't work just now</h1><p>Try again in a minute, or reply "unsubscribe" to any Kinora email.</p>`));
    }
    res.type("html").send(page("Unsubscribed", `<h1>You're unsubscribed</h1><p>Kinora won't send ${escHtml(email)} any more sequence emails. Receipts and password resets still arrive.</p><p><a href="/">Back to Kinora</a></p>`));
  });

  const cron = async (req: Request, res: Response) => {
    if (!process.env.CRON_SECRET) return res.status(404).json({ error: "Set CRON_SECRET (16+ characters) on the server to use this route." });
    if (!cronAuthorized(req)) return res.status(401).json({ error: "Wrong or missing key." });
    try { res.set("Cache-Control", "no-store").json(await runEmailTick()); }
    catch (e) { logger.error("[email] cron tick failed", e); res.status(500).json({ error: "The email run failed; see the server log." }); }
  };
  app.get("/api/cron/email", cronLimiter, cron);
  app.post("/api/cron/email", cronLimiter, cron);

  app.get("/api/admin/emails", requireAdmin, async (req, res) => {
    const email = typeof req.query.email === "string" && req.query.email.includes("@") ? normEmail(req.query.email) : null;
    const rows = email ? await emailStore.forRecipient({ email }) : await emailStore.recent(100);
    res.set("Cache-Control", "no-store").json({
      transport: transport().kind, postalAddress: !!process.env.POSTAL_ADDRESS?.trim(), cron: !!process.env.CRON_SECRET, worker: process.env.EMAIL_WORKER !== "off",
      counts: await emailStore.counts(),
      sends: rows.map(r => ({ id: r.id, email: r.email, template: r.template, sequence: r.sequence, status: r.status, dueAt: r.dueAt, sentAt: r.sentAt, error: r.error })),
    });
  });
}
