import type { User } from "@shared/schema";
import { effectiveTier } from "@shared/tiers";
import { isAdminEmail, withAdminTier } from "./admins";
import { hasLifetimeCached } from "../features/commerce/store";

/**
 * The user as every request sees them: admin allowlist and legacy tier names
 * applied (withAdminTier), then a Founder lifetime purchase, which reads as
 * Pro with no expiry whatever the stored tier says. Stored rows are never
 * rewritten.
 */
export async function withEntitlements<T extends User>(user: T): Promise<T & { lifetimePro: boolean }> {
  const base = withAdminTier(user);
  const lifetimePro = await hasLifetimeCached(user.id);
  const tier = effectiveTier(base.tier, { admin: isAdminEmail(user.email), lifetimePro });
  return { ...base, tier, tierExpiresAt: lifetimePro ? null : base.tierExpiresAt, lifetimePro };
}
