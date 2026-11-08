import type { User } from "@shared/schema";
import { effectiveTier } from "@shared/tiers";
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
  const tier = effectiveTier(base.tier, { admin: isAdminEmail(user.email), lifetimePro });
  return { ...base, tier, tierExpiresAt: lifetimePro ? null : base.tierExpiresAt, lifetimePro, beta };
}
