import type { User } from "@shared/schema";
import { normalizeTier } from "@shared/tiers";

/**
 * Operator allowlist for this instance.
 *
 * Emails listed in ADMIN_EMAILS always run with Pro permissions, whatever the
 * stored tier says. This is deliberately an environment setting rather than a
 * database column: it cannot be granted from the client, and losing the
 * database does not lose access.
 *
 *   ADMIN_EMAILS=you@studio.com,colorist@studio.com
 */
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((entry) => entry.trim().toLowerCase())
  .filter(Boolean);

/** The configured admin emails (normalised). */
export const adminEmails = (): readonly string[] => ADMIN_EMAILS;

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

/** Admins run as Pro, the highest plan. */
export const ADMIN_TIER = "pro";

/**
 * Return the user with the effective tier applied. Stored rows are never
 * rewritten, so removing an email from ADMIN_EMAILS takes effect on restart.
 *
 * Older rows may say "creator" or "studio"; normalizeTier() maps them to the
 * current plans (creator -> plus, studio -> pro), so every request sees one of
 * free | plus | pro.
 */
export function withAdminTier<T extends User>(user: T): T {
  if (isAdminEmail(user.email)) return { ...user, tier: ADMIN_TIER };
  const tier = normalizeTier(user.tier);
  return tier === user.tier ? user : { ...user, tier };
}
