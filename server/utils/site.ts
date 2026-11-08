/**
 * Where Kinora lives and how people reach it, from the environment so the app
 * runs the same on any host (Render, Docker, a laptop).
 *
 *   PUBLIC_URL     https://kinorafilm.com   absolute links in emails and sitemaps
 *   SUPPORT_EMAIL  support@kinorafilm.com   the one contact address shown everywhere
 *   EMAIL_FROM     Kinora <noreply@kinorafilm.com>   sender for Resend (verify the domain there)
 *
 * The defaults are placeholders: kinorafilm.com addresses only work once the
 * domain and its mailbox exist.
 */
import { DEFAULT_SUPPORT_EMAIL } from "@shared/site";
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** PUBLIC_URL without a trailing slash, or the local default. */
export function publicUrl(): string {
  const env = process.env.PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (env && /^https?:\/\/[^/\s]+$/.test(env)) return env;
  return `http://localhost:${process.env.PORT || 5000}`;
}

export function supportEmail(): string {
  const env = process.env.SUPPORT_EMAIL?.trim();
  return env && EMAIL_RE.test(env) ? env : DEFAULT_SUPPORT_EMAIL;
}

export function emailFrom(): string {
  return process.env.EMAIL_FROM?.trim() || "Kinora <noreply@kinorafilm.com>";
}
