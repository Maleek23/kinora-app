import type { Express } from "express";
import type Stripe from "stripe";
import { normalizeRef } from "@shared/attribution";
import { publicUrl } from "../../utils/site";
import { logger } from "../../utils/logger";
import { requireAdmin } from "../growth/routes";
import { channelStore } from "../channels/store";
import { onPayment, onSignup, type PaymentEvent } from "../channels/hooks";
import { setReferralCodeCheck } from "../channels/routes";
import { monthRange, monthOf } from "@shared/attribution";
import { referralStore, type ReferralRow } from "./store";

/**
 * "Give a month, get a month", rewarded only when the friend pays.
 *
 *  - Every member has a code and a link (/welcome?ref=<code>) in Settings.
 *  - A visit with ?ref=<code> is attributed by the channel tracker; when that
 *    browser signs up, a referral row links the friend to the member.
 *  - On the friend's first paid plan invoice (Stripe invoice.paid), both get
 *    one month: a Stripe customer-balance credit worth one month of their own
 *    plan (applied to their next invoice), or, for a member without a paid
 *    plan, a month of Plus. Exactly once: the referral row is claimed in one
 *    statement and Stripe calls carry idempotency keys.
 *  - Caps: a member earns at most 12 months in any 365 days (the friend still
 *    gets theirs). Self-referrals (same browser, same email once dots and
 *    +tags are removed) are recorded as blocked and never pay.
 *  - REFERRALS_ON=true turns it on (off by default). Hidden in the iPhone app.
 *
 * Measured K (shown in /admin): referred sign-ups ÷ all sign-ups over the last
 * 8 weeks. The plan keeps the program if K ≥ 0.04 after 8 weeks.
 */

export const referralsOn = () => process.env.REFERRALS_ON?.trim().toLowerCase() === "true";
export const YEARLY_CAP = 12;
const DAY = 86400000;

export const referralLink = (code: string) => `${publicUrl()}/welcome?ref=${encodeURIComponent(code)}`;

/** Gmail ignores dots and +tags; most providers ignore +tags. Same person, same key. */
export function emailKey(email: string): string {
  const [local, domain] = email.trim().toLowerCase().split("@");
  if (!domain) return email.trim().toLowerCase();
  let l = local.split("+")[0];
  const d = domain === "googlemail.com" ? "gmail.com" : domain;
  if (d === "gmail.com") l = l.replace(/\./g, "");
  return `${l}@${d}`;
}

/** One month of a subscription's price, in its currency, or null (no live plan). */
async function oneMonthOf(stripe: Stripe, subscriptionId: string | null | undefined): Promise<{ cents: number; currency: string } | null> {
  if (!subscriptionId) return null;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (!(sub.status === "active" || sub.status === "trialing" || sub.status === "past_due")) return null;
  const price = sub.items?.data?.[0]?.price;
  if (!price?.unit_amount || !price.recurring) return null;
  const n = price.recurring.interval_count || 1;
  const perMonth = price.recurring.interval === "year" ? price.unit_amount / (12 * n)
    : price.recurring.interval === "month" ? price.unit_amount / n
    : price.recurring.interval === "week" ? (price.unit_amount * 52) / (12 * n)
    : price.unit_amount * 30 / n;
  return { cents: Math.round(perMonth), currency: price.currency };
}

async function creditMonth(stripe: Stripe, customerId: string, subscriptionId: string | null | undefined, key: string, description: string): Promise<string | null> {
  const m = await oneMonthOf(stripe, subscriptionId);
  if (!m || m.cents <= 0) return null;
  // Negative amount = credit, applied automatically to the customer's next invoice(s).
  await stripe.customers.createBalanceTransaction(customerId, { amount: -m.cents, currency: m.currency, description }, { idempotencyKey: key });
  return `${(m.cents / 100).toFixed(2)} ${m.currency.toUpperCase()} credit`;
}

/** A month of Plus for a member without a paid plan (extends an earlier free month). */
async function grantPlusMonth(userId: number): Promise<string> {
  const { storage } = await import("../../core/storage");
  const u = await storage.getUser(userId);
  if (!u) return "account gone";
  const tier = (u.tier || "free").toLowerCase();
  const until = u.tierExpiresAt && new Date(u.tierExpiresAt).getTime() > Date.now() ? new Date(u.tierExpiresAt).getTime() : Date.now();
  if (tier !== "free" && !u.tierExpiresAt) return "already on a plan with no expiry";
  await storage.updateUserTier(userId, tier === "free" ? "plus" : u.tier, new Date(until + 30 * DAY));
  return "a month of Plus";
}

export async function rewardReferral(stripe: Stripe | null, r: ReferralRow, friendCustomerId: string | null, friendSubscriptionId: string | null = null): Promise<void> {
  const { storage } = await import("../../core/storage");
  const notes: string[] = [];
  try {
    if (!stripe) throw new Error("Stripe isn't configured");
    const friend = await storage.getUser(r.referredId);
    const customer = friendCustomerId ?? friend?.stripeCustomerId ?? null;
    if (!friend || !customer) throw new Error("friend has no Stripe customer");
    const f = await creditMonth(stripe, customer, friendSubscriptionId || friend.stripeSubscriptionId, `kinora-referral-${r.id}-friend`, "Kinora referral: a free month for joining with a friend's link");
    notes.push(`friend: ${f ?? "no live plan to credit"}`);

    const year = await referralStore.rewardedSince(r.referrerId, new Date(Date.now() - 365 * DAY));
    if (year >= YEARLY_CAP) {
      notes.push(`referrer: at the ${YEARLY_CAP}-month yearly cap`);
      await referralStore.finish(r.id, "capped", notes.join("; "));
      return;
    }
    const referrer = await storage.getUser(r.referrerId);
    if (!referrer) notes.push("referrer: account gone");
    else {
      const paid = referrer.stripeCustomerId && referrer.stripeSubscriptionId
        ? await creditMonth(stripe, referrer.stripeCustomerId, referrer.stripeSubscriptionId, `kinora-referral-${r.id}-referrer`, "Kinora referral: a free month for inviting a friend")
        : null;
      notes.push(`referrer: ${paid ?? await grantPlusMonth(referrer.id)}`);
    }
    await referralStore.finish(r.id, "rewarded", notes.join("; "));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error(`[referrals] reward for referral ${r.id} failed`, e);
    await referralStore.finish(r.id, "reward_failed", [...notes, `error: ${msg}`].join("; ").slice(0, 500));
  }
}

let wired = false;
export function wireReferrals(getStripe: () => Stripe | null) {
  if (wired) return;
  wired = true;
  setReferralCodeCheck(async (code) => (await referralStore.userForCode(code)) != null);

  onSignup(async ({ user, visitor, anonId }) => {
    if (!referralsOn() || !visitor) return;
    const code = normalizeRef(visitor.lastRef) ?? normalizeRef(visitor.firstRef);
    if (!code) return;
    const referrerId = await referralStore.userForCode(code);
    if (referrerId == null) return; // a creator code, not a member's
    const { storage } = await import("../../core/storage");
    const referrer = await storage.getUser(referrerId);
    let blocked: string | null = null;
    if (!referrer) blocked = "referrer account gone";
    else if (referrerId === user.id) blocked = "self-referral: same account";
    else if (emailKey(referrer.email) === emailKey(user.email)) blocked = "self-referral: same email";
    else {
      const theirs = await channelStore.visitorForUser(referrerId);
      if (theirs && anonId && theirs.anonId === anonId) blocked = "self-referral: same browser";
    }
    await referralStore.create({ referrerId, referredId: user.id, code, status: blocked ? "blocked" : "signed_up", note: blocked });
  });

  onPayment(async (e: PaymentEvent) => {
    // Only a paid plan invoice counts; packs and the lifetime deal don't trigger rewards.
    if (!referralsOn() || e.kind !== "invoice" || e.amountCents <= 0) return;
    const claimed = await referralStore.claimReward(e.userId, e.sourceId);
    if (!claimed) return; // no referral, blocked, or already rewarded (a retried webhook)
    await rewardReferral(getStripe(), claimed, e.customerId ?? null, e.subscriptionId ?? null);
  });
}

/**
 *   GET  /api/referrals/me                 signed in: { enabled, code, link, joined, paid, monthsThisYear, cap }
 *   GET  /api/admin/referrals              admin: referrals, paid conversions, measured K
 *   POST /api/admin/referrals/:id/retry    admin: retry a failed reward
 */
export function registerReferralRoutes(app: Express, stripe: Stripe | null) {
  wireReferrals(() => stripe);

  app.get("/api/referrals/me", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
    if (!referralsOn()) return res.json({ enabled: false });
    const code = await referralStore.codeFor(req.user.id);
    const mine = await referralStore.forReferrer(req.user.id);
    res.set("Cache-Control", "no-store").json({
      enabled: true, code, link: referralLink(code),
      joined: mine.filter(r => r.status !== "blocked").length,
      paid: mine.filter(r => r.paidAt).length,
      monthsThisYear: await referralStore.rewardedSince(req.user.id, new Date(Date.now() - 365 * DAY)),
      cap: YEARLY_CAP,
    });
  });

  app.get("/api/admin/referrals", requireAdmin, async (_req, res) => {
    const rows = await referralStore.all();
    const since = new Date(Date.now() - 56 * DAY);
    const recent = rows.filter(r => r.createdAt >= since && r.status !== "blocked");
    // All sign-ups in the window: linked visitors plus unknown sign-ups, month by month.
    let signups = 0;
    for (let t = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), 1)); t <= new Date(); t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) {
      const { from, to } = monthRange(monthOf(t));
      const lo = from < since ? since : from;
      const vs = await channelStore.activity(lo, to);
      signups += vs.filter(v => v.userId != null && v.signedUpAt && v.signedUpAt >= lo && v.signedUpAt < to).length;
      if (from >= since) signups += (await channelStore.unknownTotals(from, to)).signups;
    }
    const count = (s: string[]) => rows.filter(r => s.includes(r.status)).length;
    res.set("Cache-Control", "no-store").json({
      enabled: referralsOn(), cap: YEARLY_CAP,
      totals: { referrals: rows.length - count(["blocked"]), blocked: count(["blocked"]), paid: rows.filter(r => r.paidAt).length, rewarded: count(["rewarded"]), capped: count(["capped"]), failed: count(["reward_failed"]) },
      k: { windowDays: 56, signups, referredSignups: recent.length, referredPaid: recent.filter(r => r.paidAt).length, signupK: signups ? recent.length / signups : null, paidK: signups ? recent.filter(r => r.paidAt).length / signups : null, keepAbove: 0.04 },
      referrals: rows.slice(-100).reverse().map(r => ({ id: r.id, referrerId: r.referrerId, referredId: r.referredId, status: r.status, createdAt: r.createdAt, paidAt: r.paidAt, rewardedAt: r.rewardedAt, note: r.note })),
    });
  });

  app.post("/api/admin/referrals/:id/retry", requireAdmin, async (req, res) => {
    const r = await referralStore.claimRetry(Number(req.params.id));
    if (!r) return res.status(409).json({ error: "Only a failed reward can be retried." });
    await rewardReferral(stripe, r, null);
    res.json({ referral: await referralStore.get(r.id) });
  });
}
