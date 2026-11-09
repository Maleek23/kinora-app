import { randomBytes } from "node:crypto";
import { scheduleSequence } from "../email/sequences";
import type { Express, Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { BETA_STEPS, feedbackSchema, type BetaStep } from "@shared/schema";
import { growthStore, inviteState, type WaitlistRow } from "../growth/store";
import { requireAdmin, csv } from "../growth/routes";
import { betaStore, forgetBeta } from "./store";
import { emailConfigured, inviteLink, sendBetaInvite } from "../email/transactional";
import { logger } from "../../utils/logger";

/**
 * Beta onboarding: waitlist -> invite -> first run.
 *
 *   GET  /api/admin/beta                 admin: waitlist with invite status, members, feedback count
 *   POST /api/admin/invites              admin: { email, send? } make a single-use invite (and email it when Resend is set up)
 *   GET  /api/admin/invites.csv          admin: every invite with its link and status
 *   GET  /api/admin/feedback             admin: feedback, newest first (screenshots by link)
 *   GET  /api/admin/feedback.csv         admin: feedback export
 *   GET  /api/admin/feedback/:id/screenshot
 *   GET  /api/beta/invite/:code          is this code usable? (rate limited)
 *   POST /api/beta/redeem                { code } signed in: join the beta (rate limited)
 *   GET  /api/beta/me                    { beta, steps }
 *   POST /api/beta/steps                 { step, done } tick a first-run step
 *   POST /api/feedback                   { message, screenshot?, page? } signed in (rate limited)
 */

const INVITE_DAYS = () => Math.min(90, Math.max(1, Number.parseInt(process.env.BETA_INVITE_DAYS || "14", 10) || 14));
const CODE_RE = /^[A-Za-z0-9_-]{8,64}$/;

const limiter = (limit: number, error: string) => rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { error } });
const checkLimiter = limiter(30, "Too many tries. Wait 15 minutes and try your link again.");
const redeemLimiter = limiter(10, "Too many tries. Wait 15 minutes and try your link again.");
const feedbackLimiter = limiter(10, "That's a lot of feedback at once, thank you. Wait 15 minutes and send the rest.");

function requireLogin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
  next();
}

type InviteStatus = "none" | "ready" | "emailed" | "used" | "expired";
function statusOf(r: WaitlistRow): InviteStatus {
  if (!r.inviteCode) return "none";
  if (r.inviteUsedBy != null) return "used";
  if (r.inviteExpiresAt && r.inviteExpiresAt.getTime() < Date.now()) return "expired";
  return r.inviteEmailedAt ? "emailed" : "ready";
}

export function registerBetaRoutes(app: Express) {
  // ------------------------------------------------------------ admin
  app.get("/api/admin/beta", requireAdmin, async (_req, res) => {
    const [list, members, fb] = await Promise.all([growthStore.waitlist(), betaStore.members(), betaStore.feedbackList(1000)]);
    res.set("Cache-Control", "no-store").json({
      emailEnabled: emailConfigured(),
      inviteDays: INVITE_DAYS(),
      members: members.length,
      feedbackCount: fb.length,
      waitlist: [...list].reverse().map(r => {
        const status = statusOf(r);
        return {
          email: r.email, device: r.device, handle: r.handle, joined: r.createdAt,
          status, invitedAt: r.invitedAt, expiresAt: r.inviteExpiresAt, emailedAt: r.inviteEmailedAt, usedAt: r.inviteUsedAt,
          // Only an unused invite's link is shown: a used or expired one can't be passed on.
          link: status === "ready" || status === "emailed" ? inviteLink(r.inviteCode!) : null,
        };
      }),
    });
  });

  app.post("/api/admin/invites", requireAdmin, async (req, res) => {
    const parsed = z.object({ email: z.string().trim().toLowerCase().email(), send: z.boolean().optional() }).safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Pick someone from the waitlist." });
    const code = randomBytes(16).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITE_DAYS() * 86400000);
    const row = await growthStore.setInvite(parsed.data.email, code, expiresAt);
    if (!row) return res.status(404).json({ error: "That email isn't on the waitlist." });
    let emailed = false, reason: string | null = null;
    if (parsed.data.send !== false) {
      const handle = row.handle?.replace(/^@/, "") || null;
      const r = await sendBetaInvite({ to: row.email, code, firstName: handle, expiresAt });
      if (r.sent) { emailed = true; await growthStore.markInviteEmailed(code); } else reason = r.reason;
    }
    res.status(201).json({ email: row.email, link: inviteLink(code), expiresAt, emailed, reason });
  });

  app.get("/api/admin/invites.csv", requireAdmin, async (_req, res) => {
    const list = (await growthStore.waitlist()).filter(r => r.inviteCode);
    const iso = (d: Date | null) => (d ? d.toISOString() : "");
    const body = csv([["email", "shoots_on", "status", "invite_link", "invited_utc", "expires_utc", "emailed_utc", "used_utc", "used_by_user_id"],
      ...list.map(r => { const s = statusOf(r); return [r.email, r.device, s, s === "ready" || s === "emailed" ? inviteLink(r.inviteCode!) : "", iso(r.invitedAt), iso(r.inviteExpiresAt), iso(r.inviteEmailedAt), iso(r.inviteUsedAt), r.inviteUsedBy ?? ""]; })]);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kinora-invites-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(body);
  });

  app.get("/api/admin/feedback", requireAdmin, async (_req, res) => {
    const rows = await betaStore.feedbackList(500);
    res.set("Cache-Control", "no-store").json({
      feedback: rows.map(({ screenshot, ...r }) => ({ ...r, hasScreenshot: !!screenshot })),
    });
  });

  app.get("/api/admin/feedback.csv", requireAdmin, async (_req, res) => {
    const rows = await betaStore.feedbackList(100000);
    const body = csv([["id", "created_utc", "email", "user_id", "page", "message", "has_screenshot", "user_agent"],
      ...rows.map(r => [r.id, r.createdAt.toISOString(), r.email ?? "", r.userId ?? "", r.page ?? "", r.message, r.screenshot ? "yes" : "no", r.userAgent ?? ""])]);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="kinora-feedback-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(body);
  });

  app.get("/api/admin/feedback/:id/screenshot", requireAdmin, async (req, res) => {
    const row = await betaStore.feedbackById(Number.parseInt(req.params.id, 10));
    const m = row?.screenshot?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!m) return res.status(404).json({ error: "No screenshot." });
    res.setHeader("Content-Type", m[1]);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.send(Buffer.from(m[2], "base64"));
  });

  // ------------------------------------------------------------ invite redeem
  app.get("/api/beta/invite/:code", checkLimiter, async (req, res) => {
    const code = String(req.params.code);
    if (!CODE_RE.test(code)) return res.json({ state: "invalid" });
    const row = await growthStore.inviteByCode(code);
    const state = inviteState(row, req.user?.id ?? null);
    res.set("Cache-Control", "no-store").json({ state, expiresAt: state === "ok" ? row?.inviteExpiresAt : null });
  });

  app.post("/api/beta/redeem", redeemLimiter, requireLogin, async (req, res) => {
    const code = String(req.body?.code ?? "");
    const user = req.user!;
    if (!CODE_RE.test(code)) return res.status(400).json({ state: "invalid", error: "That invite link isn't complete. Open it again from your email." });
    if (user.beta) return res.json({ state: "already_member" });
    const result = await growthStore.useInvite(code, user.id);
    if (result === "ok" || result === "already_yours") {
      await betaStore.join(user.id, code);
      forgetBeta(user.id);
      // Beta onboarding emails B2-B4 (the invite was B1); idempotent per account.
      if (user.email) await scheduleSequence("beta", { email: user.email, userId: user.id }).catch(() => {});
      return res.json({ state: "joined" });
    }
    const msg = {
      used: "This invite has already been used. Invites work once; ask us for a new one.",
      expired: "This invite has expired. Ask us for a new one and we'll send it straight over.",
      invalid: "We don't recognise this invite. Check you opened the whole link from your email.",
    }[result];
    res.status(result === "invalid" ? 404 : 410).json({ state: result, error: msg });
  });

  // ------------------------------------------------------------ first-run checklist
  app.get("/api/beta/me", requireLogin, async (req, res) => {
    const m = await betaStore.member(req.user!.id);
    res.set("Cache-Control", "no-store").json({ beta: !!m, steps: m?.steps ?? [], joinedAt: m?.joinedAt ?? null });
  });

  app.post("/api/beta/steps", requireLogin, async (req, res) => {
    const step = req.body?.step as BetaStep;
    if (!(BETA_STEPS as readonly string[]).includes(step)) return res.status(400).json({ error: "Unknown step." });
    const m = await betaStore.setStep(req.user!.id, step, req.body?.done !== false);
    res.json({ beta: !!m, steps: m?.steps ?? [] });
  });

  // ------------------------------------------------------------ feedback
  app.post("/api/feedback", feedbackLimiter, requireLogin, async (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the form and try again." });
    try {
      const user = req.user!;
      const row = await betaStore.addFeedback({
        userId: user.id, email: user.email, message: parsed.data.message, page: parsed.data.page ?? null,
        screenshot: parsed.data.screenshot ?? null, userAgent: String(req.get("user-agent") ?? "").slice(0, 300),
      });
      await betaStore.setStep(user.id, "feedback", true);
      res.status(201).json({ id: row.id });
    } catch (e) {
      logger.error("[beta] feedback not stored", e);
      res.status(500).json({ error: "We couldn't save that just now. Copy your note, then try again in a minute." });
    }
  });
}
