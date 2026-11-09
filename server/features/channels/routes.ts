import type { Express, Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { CHANNELS, bareHost, channelFor, isChannel, isMonth, monthOf, normalizeRef } from "@shared/attribution";
import { requireAdmin, csv } from "../growth/routes";
import { logger } from "../../utils/logger";
import { channelStore } from "./store";
import { channelReport, LIMIT_KEY, type Model } from "./report";
import { stepHappened } from "./hooks";

/**
 * Channel attribution, onboarding progress and the admin Channels table.
 *
 *   POST /api/attribution/touch          { anonId, utmSource?, utmMedium?, utmCampaign?, ref?, referrerHost?, landing? } (204)
 *                                        DNT/GPC (header) or { unknown: true }: only today's "unknown" count goes up, no id is kept
 *   GET  /api/progress                   signed in: first look / first export times, and whether the Plans sheet may show
 *   POST /api/progress                   signed in: { step: "look" | "export" }
 *   POST /api/progress/plans-sheet       signed in: the Plans sheet was shown (it then waits 14 days)
 *   GET  /api/admin/channels             admin: ?month=YYYY-MM&model=first|last
 *   GET  /api/admin/channels.csv         admin: the same as CSV
 *   POST /api/admin/channels/spend       admin: { month, channel, amount } (dollars)
 *   POST /api/admin/channels/settings    admin: { signupCostLimit } (dollars)
 */

/** Set by the referral feature: is this ref code a member's referral code (rather than a creator code)? */
let referralCodeCheck: (code: string) => Promise<boolean> = async () => false;
export function setReferralCodeCheck(fn: (code: string) => Promise<boolean>) { referralCodeCheck = fn; }

export const PLANS_SHEET_GAP_DAYS = 14;

const refusesTracking = (req: Request) => req.get("DNT") === "1" || req.get("Sec-GPC") === "1";

const touchLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests." } });

const tag = z.string().trim().max(100).optional().nullable();
const touchSchema = z.object({
  anonId: z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/),
  utmSource: tag, utmMedium: tag, utmCampaign: tag,
  ref: z.string().trim().max(64).optional().nullable(),
  referrerHost: z.string().trim().max(200).optional().nullable(),
  landing: z.string().max(200).optional().nullable(),
});

const short = (v: string | null | undefined, n = 60) => {
  const t = (v ?? "").trim().toLowerCase().replace(/[^a-z0-9 _.+:/-]/g, "").slice(0, n);
  return t || null;
};

export function registerChannelRoutes(app: Express) {
  app.post("/api/attribution/touch", touchLimiter, async (req, res) => {
    try {
      if (refusesTracking(req) || req.body?.unknown === true) {
        await channelStore.unknownVisit();
        return res.status(204).end();
      }
      const p = touchSchema.safeParse(req.body ?? {});
      if (!p.success) return res.status(400).json({ error: "Bad touch." });
      const t = p.data;
      const ref = normalizeRef(t.ref);
      const referralCode = ref ? await referralCodeCheck(ref) : false;
      // Our own site as the referrer is just navigation, not a channel.
      const ownHost = bareHost(req.get("host")?.split(":")[0]);
      const refHost = bareHost(t.referrerHost);
      const referrerHost = refHost && refHost !== ownHost ? refHost : null;
      const channel = channelFor({ utmSource: t.utmSource, utmMedium: t.utmMedium, ref, referrerHost }, referralCode);
      const landing = t.landing && /^\/[A-Za-z0-9/_.\-]*$/.test(t.landing) ? t.landing.slice(0, 80) : null;
      await channelStore.touch(t.anonId, {
        channel, source: short(t.utmSource), medium: short(t.utmMedium), campaign: short(t.utmCampaign, 80), ref, referrer: referrerHost, landing,
      });
      res.status(204).end();
    } catch (error) {
      logger.error("[channels] touch not stored", error);
      res.status(204).end();
    }
  });

  app.get("/api/progress", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
    const p = await channelStore.progress(req.user.id);
    const gap = PLANS_SHEET_GAP_DAYS * 86400000;
    res.set("Cache-Control", "no-store").json({
      firstLookAt: p.firstLookAt, firstExportAt: p.firstExportAt, plansSheetAt: p.plansSheetAt,
      plansSheetDue: !p.plansSheetAt || Date.now() - p.plansSheetAt.getTime() >= gap,
    });
  });

  app.post("/api/progress", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
    const step = req.body?.step;
    if (step !== "look" && step !== "export") return res.status(400).json({ error: "Unknown step." });
    const userId = req.user.id;
    const before = await channelStore.progress(userId);
    const field = step === "look" ? "firstLookAt" : "firstExportAt";
    const p = await channelStore.markProgress(userId, field);
    await channelStore.markUserVisitor(userId, step).catch(() => {});
    if (!before[field]) void stepHappened({ userId, step });
    res.json({ firstLookAt: p.firstLookAt, firstExportAt: p.firstExportAt, plansSheetAt: p.plansSheetAt });
  });

  app.post("/api/progress/plans-sheet", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
    const p = await channelStore.markProgress(req.user.id, "plansSheetAt");
    res.json({ plansSheetAt: p.plansSheetAt });
  });

  const params = (req: Request) => {
    const month = isMonth(req.query.month) ? req.query.month : monthOf(new Date());
    const model: Model = req.query.model === "last" ? "last" : "first";
    return { month, model };
  };

  app.get("/api/admin/channels", requireAdmin, async (req, res) => {
    const { month, model } = params(req);
    try {
      res.set("Cache-Control", "no-store").json({ ...(await channelReport(month, model)), channels: [...CHANNELS] });
    } catch (error) {
      logger.error("[channels] report failed", error);
      res.status(500).json({ error: "We couldn't build the channel numbers just now." });
    }
  });

  app.get("/api/admin/channels.csv", requireAdmin, async (req, res) => {
    const { month, model } = params(req);
    const r = await channelReport(month, model);
    const body = csv([
      ["channel", "visits", "signups", "activations_first_look", "first_exports", "paid_conversions", "revenue_usd", "spend_usd", "cost_per_signup_usd", "over_limit"],
      ...[...r.rows, r.totals].map(x => [x.channel, x.visits, x.signups, x.activations, x.firstExports, x.paid, (x.revenueCents / 100).toFixed(2), (x.spendCents / 100).toFixed(2), x.costPerSignup ?? "", x.overLimit ? "yes" : ""]),
    ]);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kinora-channels-${month}-${model}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(body);
  });

  app.post("/api/admin/channels/spend", requireAdmin, async (req, res) => {
    const { month, channel } = req.body ?? {};
    const amount = Number(req.body?.amount);
    if (!isMonth(month)) return res.status(400).json({ error: "Month must look like 2026-11." });
    if (!isChannel(channel)) return res.status(400).json({ error: "Unknown channel. Use one from the table, or creator:<code>." });
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) return res.status(400).json({ error: "Enter the amount in dollars, 0 or more." });
    await channelStore.setSpend(month, channel, Math.round(amount * 100));
    res.json({ ok: true });
  });

  app.post("/api/admin/channels/settings", requireAdmin, async (req, res) => {
    const v = Number(req.body?.signupCostLimit);
    if (!Number.isFinite(v) || v <= 0 || v > 1000) return res.status(400).json({ error: "The limit is dollars per sign-up, above 0." });
    await channelStore.setSetting(LIMIT_KEY, String(Math.round(v * 100) / 100));
    res.json({ ok: true, signupCostLimit: Math.round(v * 100) / 100 });
  });
}
