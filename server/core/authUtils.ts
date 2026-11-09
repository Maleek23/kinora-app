import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * Small, pure helpers for sign-up, login and password reset (see core/auth.ts).
 * Kept separate so they can be unit tested without a session store.
 */

/** One spelling per mailbox: trimmed and lower-cased. ADMIN_EMAILS is compared the same way. */
export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length >= 3 && e.length <= 254 ? e : null;
}

const registrationSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email("Please enter a valid email address"),
  password: z.string().min(1).max(200),
  username: z.string().trim().max(60).optional(),
});

/**
 * The only fields a sign-up may set. Everything else on the users row (tier,
 * Stripe ids, expiry, counters) is the server's to decide, so the request body
 * is never spread into the insert.
 */
export function pickRegistration(body: unknown): { ok: true; value: { email: string; password: string; username?: string } } | { ok: false; error: string } {
  const parsed = registrationSchema.safeParse(body ?? {});
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const { email, password, username } = parsed.data;
  return { ok: true, value: { email, password, ...(username ? { username } : {}) } };
}

/** Reset tokens are stored as SHA-256 hashes: a leaked table can't be used to reset passwords. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * A short fingerprint of the stored password hash, kept in the session. When
 * the password changes (reset or change), every session made with the old one
 * no longer matches and is signed out.
 */
export function passwordFingerprint(storedHash: string): string {
  return createHash("sha256").update(storedHash, "utf8").digest("hex").slice(0, 16);
}

/** One message for an unknown email and a wrong password, so login doesn't reveal who has an account. */
export const LOGIN_FAILED = "That email and password don't match. Check them, or reset your password.";
