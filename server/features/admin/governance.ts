import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import type { User } from "@shared/schema";
import { TIER_CONFIG, normalizeTier } from "@shared/tiers";
import { db } from "../../core/db";
import { JsonFile } from "../../core/jsonFile";
import { adminEmails, isAdminEmail } from "../../core/admins";
import { storage } from "../../core/storage";
import { channelStore } from "../channels/store";
import { communityStore } from "../community/store";
import { csv } from "../growth/routes";
import { emailConfigured, sendAdminCode } from "../email/transactional";
import { annualTrialDays } from "../commerce/trial";
import { logger } from "../../utils/logger";

/**
 * Admin governance (founder-only):
 *  - Access: an email in ADMIN_EMAILS (server setting; can't be granted from the app).
 *  - Second check: before /api/admin opens, a 6-digit code is emailed to that
 *    address (10 minutes, 5 tries). This also proves the inbox, which sign-up
 *    doesn't. A verified session stays open for 12 hours.
 *  - Audit: every /api/admin request is logged (who, what, when, result),
 *    and the log can't be edited or cleared from the app.
 *  - Report: who is admin, whether each admin address is registered, and
 *    warnings for anything weak in this instance's setup.
 */

export const STEPUP_TTL_MS = 12 * 60 * 60 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;

type StepState = { h?: string; exp?: number; tries?: number; okUntil?: number; okFor?: number };
const stateOf = (req: Request): StepState => {
  const s = req.session as unknown as { adminStep?: StepState };
  return (s.adminStep ??= {});
};

/** The second check is on when email can be sent; off in development without email (it says so in the report). */
export function stepupRequired(): boolean {
  if (process.env.ADMIN_STEPUP === "off") return false;
  if (process.env.ADMIN_STEPUP === "on") return true;
  return emailConfigured();
}

let codeSender: (to: string, code: string) => Promise<{ sent: boolean; reason?: string }> = sendAdminCode;
/** Tests only: capture codes instead of emailing them. */
export const setAdminCodeSender = (f: typeof codeSender) => { codeSender = f; };

export function stepupOk(req: Request, now = Date.now()): boolean {
  if (!stepupRequired()) return true;
  const st = stateOf(req), user = req.user as User | undefined;
  return !!user && st.okFor === user.id && (st.okUntil ?? 0) > now;
}

const hash = (code: string, userId: number) => createHash("sha256").update(`${userId}:${code}:${process.env.SESSION_SECRET ?? ""}`).digest("hex");

// ---------------------------------------------------------------- audit log

export interface AuditRow { at: Date; userId: number | null; email: string | null; method: string; path: string; status: number; ipHash: string | null }

interface AuditStore { add(r: AuditRow): Promise<void>; recent(limit: number): Promise<AuditRow[]> }

class FileAudit implements AuditStore {
  private f = new JsonFile<{ rows: (Omit<AuditRow, "at"> & { at: string })[] }>("admin-audit.json", () => ({ rows: [] }));
  async add(r: AuditRow) { this.f.data.rows.push({ ...r, at: r.at.toISOString() }); if (this.f.data.rows.length > 5000) this.f.data.rows.splice(0, this.f.data.rows.length - 5000); this.f.save(); }
  async recent(limit: number) { return this.f.data.rows.slice(-limit).reverse().map(r => ({ ...r, at: new Date(r.at) })); }
}

class DbAudit implements AuditStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS admin_audit (id serial PRIMARY KEY, at timestamp NOT NULL DEFAULT now(), user_id integer, email text, method text NOT NULL, path text NOT NULL, status integer NOT NULL, ip_hash text)`);
    })());
  }
  async add(r: AuditRow) {
    await this.ensure();
    await db.execute(sql`INSERT INTO admin_audit (at, user_id, email, method, path, status, ip_hash) VALUES (${r.at}, ${r.userId}, ${r.email}, ${r.method}, ${r.path}, ${r.status}, ${r.ipHash})`);
  }
  async recent(limit: number) {
    await this.ensure();
    const res = await db.execute(sql`SELECT at, user_id, email, method, path, status, ip_hash FROM admin_audit ORDER BY id DESC LIMIT ${limit}`);
    const rows = (res as unknown as { rows?: Record<string, unknown>[] }).rows ?? (res as unknown as Record<string, unknown>[]);
    return rows.map(x => ({ at: new Date(String(x.at)), userId: (x.user_id as number) ?? null, email: (x.email as string) ?? null, method: String(x.method), path: String(x.path), status: Number(x.status), ipHash: (x.ip_hash as string) ?? null }));
  }
}

export const auditStore: AuditStore = db ? new DbAudit() : new FileAudit();

const ipHash = (req: Request) => (req.ip ? createHash("sha256").update(`${req.ip}:${process.env.SESSION_SECRET ?? ""}`).digest("hex").slice(0, 12) : null);

/** Logs every /api/admin request once it has answered (denials included). */
function audit(req: Request, res: Response, next: NextFunction) {
  res.on("finish", () => {
    const u = req.user as User | undefined;
    auditStore.add({ at: new Date(), userId: u?.id ?? null, email: u?.email ?? null, method: req.method, path: req.originalUrl.split("?")[0], status: res.statusCode, ipHash: ipHash(req) })
      .catch(e => logger.error("admin audit write failed", e));
  });
  next();
}

/** Every /api/admin route: admin email, then the emailed second check (except the check's own routes). */
function gate(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.()) return res.status(401).json({ error: "Log in to see this page." });
  const user = req.user as User | undefined;
  if (!isAdminEmail(user?.email)) return res.status(403).json({ error: "This page is for Kinora admins." });
  if (req.path.startsWith("/stepup")) return next();
  if (!stepupOk(req)) return res.status(428).json({ error: "Enter the code we emailed you to open admin.", code: "stepup_required" });
  next();
}

const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 6, standardHeaders: true, legacyHeaders: false, message: { error: "Too many codes. Wait 15 minutes." } });

/** Mount before any other /api/admin route so the gate and audit cover them all. */
export function registerAdminGovernance(app: Express) {
  app.use("/api/admin", audit, gate);

  app.get("/api/admin/stepup", (req, res) => {
    const st = stateOf(req);
    res.json({ required: stepupRequired(), ok: stepupOk(req), until: stepupOk(req) && st.okUntil ? new Date(st.okUntil).toISOString() : null });
  });

  app.post("/api/admin/stepup/send", codeLimiter, async (req, res) => {
    const user = req.user as User;
    if (!stepupRequired()) return res.json({ sent: false, reason: "The second check is off: email isn't set up on this server." });
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const st = stateOf(req);
    st.h = hash(code, user.id); st.exp = Date.now() + CODE_TTL_MS; st.tries = 0;
    const r = await codeSender(user.email, code);
    if (!r.sent) return res.status(502).json({ error: `The code couldn't be emailed: ${r.reason ?? "unknown error"}` });
    res.json({ sent: true });
  });

  app.post("/api/admin/stepup/verify", async (req, res) => {
    const user = req.user as User;
    const st = stateOf(req);
    const code = String(req.body?.code ?? "").replace(/\D/g, "");
    if (!st.h || !st.exp || st.exp < Date.now()) return res.status(400).json({ error: "That code has expired. Send a new one." });
    if ((st.tries ?? 0) >= MAX_TRIES) return res.status(429).json({ error: "Too many tries. Send a new code." });
    st.tries = (st.tries ?? 0) + 1;
    const a = Buffer.from(hash(code, user.id)), b = Buffer.from(st.h);
    if (code.length !== 6 || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(400).json({ error: "That code isn't right." });
    st.h = undefined; st.exp = undefined; st.okUntil = Date.now() + STEPUP_TTL_MS; st.okFor = user.id;
    res.json({ ok: true, until: new Date(st.okUntil).toISOString() });
  });

  app.post("/api/admin/stepup/end", (req, res) => {
    const st = stateOf(req); st.okUntil = 0; st.okFor = undefined;
    res.json({ ok: true });
  });

  /** Founder overview: accounts, plans, money in this month and last, trials. */
  app.get("/api/admin/overview", async (_req, res) => {
    try {
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const lastStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const [summary, thisMonth, lastMonth, week] = await Promise.all([
        storage.userSummary(new Date(Date.now() - 30 * 86400000)),
        channelStore.payments(monthStart, now),
        channelStore.payments(lastStart, monthStart),
        storage.userSummary(new Date(Date.now() - 7 * 86400000)),
      ]);
      const byTier: Record<string, number> = {};
      for (const [t, n] of Object.entries(summary.byTier)) { const k = normalizeTier(t); byTier[k] = (byTier[k] ?? 0) + n; }
      const sum = (rows: { amountCents: number }[]) => rows.reduce((a, r) => a + r.amountCents, 0);
      res.json({
        accounts: { total: summary.total, new30: summary.newSince, new7: week.newSince, byTier, subscribed: summary.subscribed },
        money: { thisMonthCents: sum(thisMonth), lastMonthCents: sum(lastMonth), paymentsThisMonth: thisMonth.length },
        prices: { plus: [TIER_CONFIG.plus.priceMonthly, TIER_CONFIG.plus.priceYearly], pro: [TIER_CONFIG.pro.priceMonthly, TIER_CONFIG.pro.priceYearly] },
        trialDays: annualTrialDays(),
      });
    } catch (e) {
      logger.error("admin overview failed", e);
      res.status(500).json({ error: "Couldn't load the overview." });
    }
  });

  /**
   * Every account, for the founder: email, public handle, plan and how it's paid.
   * Never passwords or private profile fields (phone). CSV for spreadsheets.
   */
  app.get("/api/admin/accounts", async (_req, res) => {
    try { res.set("Cache-Control", "no-store").json({ accounts: await accountRows() }); }
    catch (e) { logger.error("admin accounts failed", e); res.status(500).json({ error: "Couldn't load the accounts." }); }
  });
  app.get("/api/admin/accounts.csv", async (_req, res) => {
    try {
      const rows = await accountRows();
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="kinora-accounts-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(csv([["id", "email", "handle", "plan", "admin", "paid_via", "plan_ends_utc", "joined_utc", "exports_total"],
        ...rows.map(r => [r.id, r.email, r.handle ?? "", r.plan, r.admin ? "yes" : "", r.paidVia, r.planEnds ?? "", r.joined, r.exports])]));
    } catch (e) { logger.error("admin accounts csv failed", e); res.status(500).json({ error: "Couldn't export the accounts." }); }
  });

  /** Governance report: admins, the second check, warnings, and the audit log. */
  app.get("/api/admin/governance", async (req, res) => {
    const admins = await Promise.all(adminEmails().map(async e => ({ email: e, registered: !!(await storage.getUserByEmail(e)) })));
    res.json({
      admins,
      stepup: { required: stepupRequired(), hoursOpen: STEPUP_TTL_MS / 3600000 },
      warnings: governanceWarnings({ admins, emailOn: emailConfigured(), prod: process.env.NODE_ENV === "production", db: !!db, stepupOff: process.env.ADMIN_STEPUP === "off" }),
      audit: await auditStore.recent(Math.min(500, Number(req.query.limit) || 100)),
    });
  });
}

/** What to fix in this instance's admin setup, most serious first. */
export function governanceWarnings(o: { admins: { email: string; registered: boolean }[]; emailOn: boolean; prod: boolean; db: boolean; stepupOff: boolean }): string[] {
  const w: string[] = [];
  const free = o.admins.filter(a => !a.registered);
  if (free.length) w.push(`${free.length} admin address${free.length > 1 ? "es aren't" : " isn't"} registered yet (${free.map(a => a.email).join(", ")}). Register ${free.length > 1 ? "them" : "it"} now: until then anyone could claim it.`);
  if (o.stepupOff) w.push("The emailed second check is turned off (ADMIN_STEPUP=off). Anyone with an admin password can open admin.");
  else if (!o.emailOn) w.push(o.prod ? "Email isn't set up (RESEND_API_KEY), so admin has no second check and admin addresses can't be proved." : "Development: email isn't set up, so the second check is off here.");
  if (o.admins.length > 1) w.push(`${o.admins.length} people are admins. Keep ADMIN_EMAILS to the founder unless someone needs it.`);
  if (o.prod && !o.db) w.push("No database (DATABASE_URL): accounts and the audit log live in files on this server and can be lost on redeploy.");
  return w;
}

export interface AccountRow { id: number; email: string; handle: string | null; plan: string; admin: boolean; paidVia: "Stripe" | "App Store" | "Admin" | ""; planEnds: string | null; joined: string; exports: number }

/** The founder's account list: plan as the app applies it (admins run as Pro). */
export async function accountRows(): Promise<AccountRow[]> {
  const list = await storage.listUsers();
  const handles = await Promise.all(list.map(u => communityStore.profileByUser(u.id).then(p => p?.handle ?? null).catch(() => null)));
  return list.map((u, i) => {
    const admin = isAdminEmail(u.email);
    const stored = normalizeTier(u.tier);
    const paidVia: AccountRow["paidVia"] = u.stripeSubscriptionId ? "Stripe" : stored !== "free" ? "App Store" : admin ? "Admin" : "";
    const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
    return { id: u.id, email: u.email, handle: handles[i], plan: admin ? "pro" : stored, admin, paidVia, planEnds: iso(u.tierExpiresAt), joined: iso(u.createdAt) ?? "", exports: u.totalConversions ?? 0 };
  });
}
