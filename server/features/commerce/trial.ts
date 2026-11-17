import type Stripe from "stripe";

/** Free-trial days on yearly subscriptions (STRIPE_ANNUAL_TRIAL_DAYS; unset = 7, "0" = none, at most 30). */
export function annualTrialDays(): number {
  const raw = process.env.STRIPE_ANNUAL_TRIAL_DAYS;
  const n = parseInt(raw === undefined || raw === "" ? "7" : raw, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 30) : 0;
}

/** One free trial per person: never for an account that has subscribed (or trialled) before. */
export async function trialEligible(user: { stripeSubscriptionId?: string | null; stripeCustomerId?: string | null }, stripeClient: Stripe | null): Promise<boolean> {
  if (user.stripeSubscriptionId) return false;
  if (!stripeClient || !user.stripeCustomerId) return true;
  try {
    const subs = await stripeClient.subscriptions.list({ customer: user.stripeCustomerId, status: "all", limit: 1 });
    return subs.data.length === 0;
  } catch { return false; } // can't tell: no trial rather than a second one
}
