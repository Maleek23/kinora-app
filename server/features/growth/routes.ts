import type { Express, Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { ANALYTICS_EVENTS, FUNNEL_EVENTS, analyticsEventSchema, waitlistSignupSchema, type User } from "@shared/schema";
import { EXPERIMENTS, EXPERIMENT_IDS, activeExperiments, compareProportions, isExperimentId, isVariantOf } from "@shared/experiments";
import { isAdminEmail } from "../../core/admins";
import { growthStore, type DayCounts } from "./store";
import { channelStore } from "../channels/store";
import { scheduleSequence } from "../email/sequences";
import { logger } from "../../utils/logger";

/** Do Not Track or Global Privacy Control: the event is dropped, whatever the client did. */
function refusesTracking(req: Request): boolean {
  return req.get("DNT") === "1" || req.get("Sec-GPC") === "1";
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.()) return res.status(401).json({ error: "Log in to see this page." });
  const user = req.user as User | undefined;
  if (!isAdminEmail(user?.email)) return res.status(403).json({ error: "This page is for Kinora admins." });
  next();
}

const eventLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many events." },
});

const waitlistLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-ups from this connection. Try again in 15 minutes." },
});

export const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote everything; neutralise spreadsheet formulas (=, +, -, @) in user-supplied text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
export const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const clampDays = (v: unknown) => Math.min(365, Math.max(1, Number.parseInt(String(v ?? "30"), 10) || 30));

/**
 * First-party analytics and the iPhone beta waitlist.
 *   POST /api/events               anonymous product event (204)
 *   POST /api/waitlist             join the iPhone beta list (201 created, 200 duplicate)
 *   GET  /api/admin/growth         admin: daily event counts and waitlist size
 *   GET  /api/admin/growth.csv     admin: ?kind=events|waitlist CSV export
 *   GET  /api/experiments          which A/B experiments are on (shared/experiments.ts, EXPERIMENTS env)
 *   GET  /api/admin/experiments    admin: exposures, conversions, rate and a z-test per experiment
 */
export const currentExperiments = () => activeExperiments({ EXPERIMENTS: process.env.EXPERIMENTS, EXPERIMENTS_OFF: process.env.EXPERIMENTS_OFF });
export function registerGrowthRoutes(app: Express) {
  app.post("/api/events", eventLimiter, async (req, res) => {
    if (refusesTracking(req)) return res.status(204).end();
    const parsed = analyticsEventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Unknown event." });
    // Exposures only for experiments that are on, with a variant they actually have.
    if (parsed.data.name === "experiment_exposure") {
      const { experiment, variant } = parsed.data;
      if (!isExperimentId(experiment) || !isVariantOf(experiment, variant) || !currentExperiments().includes(experiment)) {
        return res.status(400).json({ error: "Unknown experiment." });
      }
    }
    try {
      await growthStore.addEvent(parsed.data);
      // Activation milestones also feed the Channels table (per anonymous browser id).
      if (parsed.data.name === "first_look_applied") await channelStore.markVisitor(parsed.data.anonId, "look");
      else if (parsed.data.name === "first_export") await channelStore.markVisitor(parsed.data.anonId, "export");
    } catch (error) {
      logger.error("[growth] event not stored", error);
    }
    res.status(204).end();
  });

  app.post("/api/waitlist", waitlistLimiter, async (req, res) => {
    // Honeypot filled in: look successful, store nothing.
    if (typeof req.body?.website === "string" && req.body.website.trim()) return res.status(201).json({ status: "created" });
    const parsed = waitlistSignupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: first?.message ?? "Check the form and try again.", field: first?.path?.[0] });
    }
    try {
      const status = await growthStore.addWaitlist(parsed.data);
      // Waitlist welcome sequence (W1 now, W2 day 3, W3 day 8); idempotent per address.
      if (status === "created") await scheduleSequence("waitlist", { email: parsed.data.email }).catch((e) => logger.error("[growth] waitlist emails not scheduled", e));
      return res.status(status === "created" ? 201 : 200).json({ status });
    } catch (error) {
      logger.error("[growth] waitlist sign-up failed", error);
      return res.status(500).json({ error: "We couldn't save that just now. Try again in a minute." });
    }
  });

  app.get("/api/admin/growth", requireAdmin, async (req, res) => {
    const days = clampDays(req.query.days);
    const [daily, list] = await Promise.all([growthStore.dailyCounts(days), growthStore.waitlist()]);
    const totals = Object.fromEntries(FUNNEL_EVENTS.map((n) => [n, daily.reduce((a, d) => a + d[n], 0)]));
    const byDevice: Record<string, number> = {};
    for (const r of list) byDevice[r.device] = (byDevice[r.device] ?? 0) + 1;
    const since = Date.now() - days * 86400000;
    res.json({
      days,
      events: FUNNEL_EVENTS,
      daily,
      totals,
      waitlist: { count: list.length, inRange: list.filter((r) => r.createdAt.getTime() >= since).length, byDevice },
    });
  });

  app.get("/api/experiments", (_req, res) => {
    // Short cache: turning one on or off takes effect within a minute.
    res.set("Cache-Control", "public, max-age=60").json({ active: currentExperiments() });
  });

  app.get("/api/admin/experiments", requireAdmin, async (_req, res) => {
    const active = currentExperiments();
    const experiments = await Promise.all(EXPERIMENT_IDS.map(async (id) => {
      const def = EXPERIMENTS[id];
      const counts = await growthStore.experimentCounts(id, def.conversion);
      const variants = def.variants.map((v) => {
        const c = counts[v] ?? { exposures: 0, conversions: 0 };
        return { variant: v, isDefault: v === def.variants[0], ...c, rate: c.exposures ? c.conversions / c.exposures : 0 };
      });
      const control = variants[0];
      return {
        id, title: def.title, hypothesis: def.hypothesis, conversion: def.conversion, active: active.includes(id),
        variants: variants.map((v) => ({ ...v, comparison: v.isDefault ? null : compareProportions(control.conversions, control.exposures, v.conversions, v.exposures) })),
      };
    }));
    res.set("Cache-Control", "no-store").json({ experiments });
  });

  app.get("/api/admin/growth.csv", requireAdmin, async (req, res) => {
    const kind = req.query.kind === "waitlist" ? "waitlist" : "events";
    const stamp = new Date().toISOString().slice(0, 10);
    let body: string;
    if (kind === "waitlist") {
      const list = await growthStore.waitlist();
      body = csv([["email", "shoots_on", "handle_without_at", "joined_utc"], ...list.map((r) => [r.email, r.device, (r.handle ?? "").replace(/^@/, ""), r.createdAt.toISOString()])]);
    } else {
      const daily: DayCounts[] = await growthStore.dailyCounts(clampDays(req.query.days ?? 365));
      body = csv([["day", "visitors", ...ANALYTICS_EVENTS], ...daily.map((d) => [d.day, d.visitors, ...ANALYTICS_EVENTS.map((n) => d[n])])]);
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kinora-${kind}-${stamp}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(body);
  });
}
