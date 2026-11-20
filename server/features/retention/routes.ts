import type { Express } from "express";
import type { User } from "@shared/schema";
import { storage } from "../../core/storage";
import { isAdminEmail } from "../../core/admins";
import { logger } from "../../utils/logger";
import { requireAdmin } from "../growth/routes";
import { channelStore } from "../channels/store";
import { activityStore, dayOf } from "./store";
import { buildRetention, weekOf } from "./cohorts";

/**
 * Records one "active day" per signed-in person per UTC day (at most one
 * write per person per day per server), and serves /api/admin/retention.
 * Mount before setupAuth: it reads req.user when each response finishes.
 */
const seen = new Set<string>();
let seenDay = "";

export function trackActivity(app: Express) {
  // Checked when the response finishes, so it sees the signed-in user on every route (auth routes included)
  app.use((req, res, next) => {
    res.on("finish", () => {
      if (!req.isAuthenticated?.() || res.statusCode >= 500) return;
      const u = req.user as User;
      const day = dayOf(Date.now());
      if (day !== seenDay) { seen.clear(); seenDay = day; }
      const key = `${u.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      void activityStore.mark(u.id, day).catch((e) => { seen.delete(key); logger.error("[retention] couldn't record an active day", e); });
    });
    next();
  });
}

export function registerRetentionRoutes(app: Express) {
  app.get("/api/admin/retention", requireAdmin, async (_req, res) => {
    const now = Date.now();
    const weeks = 12;
    // Admin accounts are left out: testing the app shouldn't count as retention
    const users = (await storage.listUsers()).filter((u) => !isAdminEmail(u.email));
    const since = weekOf(now - (weeks - 1) * 7 * 86400000);
    const recent = users.filter((u) => dayOf(new Date(u.createdAt).getTime()) >= since);
    const cohort = await Promise.all(recent.map(async (u) => {
      const p = await channelStore.progress(u.id);
      return { id: u.id, createdAt: new Date(u.createdAt).getTime(), firstExportAt: p.firstExportAt ? p.firstExportAt.getTime() : null };
    }));
    const admins = new Set((await storage.listUsers()).filter((u) => isAdminEmail(u.email)).map((u) => u.id));
    const activity = (await activityStore.since(since)).filter((a) => !admins.has(a.userId));
    res.json(buildRetention(cohort, activity, now, weeks));
  });
}

/** Account deletion: forget their active days. */
export const detachRetentionUser = (userId: number) => activityStore.detachUser(userId);
