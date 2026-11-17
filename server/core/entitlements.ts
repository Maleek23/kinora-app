import type { User } from "@shared/schema";
import { effectiveTier, tierExpired } from "@shared/tiers";
import { isAdminEmail, withAdminTier } from "./admins";
import { hasLifetimeCached } from "../features/commerce/store";
import { isBetaCached } from "../features/beta/store";

/**
 * The user as every request sees them: admin allowlist and legacy tier names
 * applied (withAdminTier), then a Founder lifetime purchase, which reads as
 * Pro with no expiry whatever the stored tier says, and the beta flag.
 * Stored rows are never rewritten.
 */
export async function withEntitlements<T extends User>(user: T): Promise<T & { lifetimePro: boolean; beta: boolean }> {
  const base = withAdminTier(user);
  const [lifetimePro, beta] = await Promise.all([hasLifetimeCached(user.id), isBetaCached(user.id)]);
  const ent = { admin: isAdminEmail(user.email), lifetimePro };
  // A plan with an end date (App Store subscriptions, referral months) reads as Free once it has passed
  const tier = tierExpired(base.tierExpiresAt, ent) ? "free" : effectiveTier(base.tier, ent);
  return { ...base, tier, tierExpiresAt: lifetimePro ? null : base.tierExpiresAt, lifetimePro, beta };
}
