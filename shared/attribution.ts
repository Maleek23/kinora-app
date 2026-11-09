/**
 * Channel attribution: where a visitor came from, as one short channel name.
 *
 * The browser sends the raw signals once per visit that has one (UTM tags, a
 * `ref=` code, the referring site's host) plus its anonymous id; the server
 * maps them here and keeps the first and the latest touch per anonymous id.
 * Shared so the admin page, the server and the tests agree on the names.
 */

export const CHANNELS = [
  "tiktok", "instagram", "youtube", "reddit", "x", "seo", "producthunt", "hn", "email",
  "referral", "other", "direct",
] as const;
export type BaseChannel = (typeof CHANNELS)[number];
/** A base channel, or `creator:<code>` for a creator/affiliate link. */
export type Channel = BaseChannel | `creator:${string}`;

/** Sign-ups worth about $2.75 each (day-one playbook): flag any channel that costs more. */
export const DEFAULT_SIGNUP_COST_LIMIT = 2.75;

export interface TouchSignals {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  ref?: string | null;
  /** Host of document.referrer when it is another site, e.g. "www.tiktok.com". */
  referrerHost?: string | null;
}

const clean = (v: string | null | undefined, max = 60) => (v ?? "").trim().toLowerCase().slice(0, max);

/** A ref code as stored: lowercase letters, digits, dash and underscore, 2-32 long; anything else is dropped. */
export function normalizeRef(ref: string | null | undefined): string | null {
  const r = clean(ref, 64);
  return /^[a-z0-9_-]{2,32}$/.test(r) ? r : null;
}

/** "www.tiktok.com" -> "tiktok.com"; invalid -> "". */
export function bareHost(host: string | null | undefined): string {
  const h = clean(host, 120).replace(/^www\.|^m\.|^l\.|^lm\.|^old\.|^out\./, "");
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : "";
}

const SOURCE_ALIASES: Record<string, BaseChannel> = {
  tiktok: "tiktok", tt: "tiktok",
  instagram: "instagram", ig: "instagram", insta: "instagram", threads: "instagram",
  youtube: "youtube", yt: "youtube", youtube_shorts: "youtube", shorts: "youtube",
  reddit: "reddit",
  x: "x", twitter: "x",
  google: "seo", bing: "seo", duckduckgo: "seo", seo: "seo", organic: "seo",
  producthunt: "producthunt", product_hunt: "producthunt", ph: "producthunt",
  hn: "hn", hackernews: "hn", hacker_news: "hn", ycombinator: "hn",
  email: "email", newsletter: "email", resend: "email",
  referral: "referral",
};

const HOSTS: [RegExp, BaseChannel][] = [
  // Webmail before search: mail.google.com is email, not Google search.
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|mail\.yahoo\.com|mail\.proton\.me)$/, "email"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)(instagram\.com|threads\.net)$/, "instagram"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)reddit\.com$|(^|\.)redd\.it$/, "reddit"],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, "x"],
  [/(^|\.)google\.[a-z.]+$|(^|\.)bing\.com$|(^|\.)duckduckgo\.com$|(^|\.)search\.yahoo\.com$|(^|\.)ecosia\.org$|(^|\.)search\.brave\.com$|(^|\.)kagi\.com$/, "seo"],
  [/(^|\.)producthunt\.com$/, "producthunt"],
  [/(^|\.)news\.ycombinator\.com$/, "hn"],
];

/**
 * The channel for one touch. Order: a ref code (a member's referral code, or
 * else a creator code), then UTM source/medium, then the referring site; no
 * signal at all is `direct`.
 */
export function channelFor(s: TouchSignals, isReferralCode = false): Channel {
  const ref = normalizeRef(s.ref);
  if (ref) return isReferralCode ? "referral" : (`creator:${ref}` as Channel);
  const source = clean(s.utmSource).replace(/[\s.-]+/g, "_");
  const medium = clean(s.utmMedium);
  if (source) {
    if (SOURCE_ALIASES[source]) return SOURCE_ALIASES[source];
    const viaHost = channelForHost(clean(s.utmSource));
    if (viaHost) return viaHost;
  }
  if (medium === "email" || medium === "newsletter") return "email";
  if (medium === "organic" || medium === "seo") return "seo";
  const host = bareHost(s.referrerHost);
  if (host) return channelForHost(host) ?? "other";
  return source ? "other" : "direct";
}

function channelForHost(host: string): BaseChannel | null {
  const h = bareHost(host) || host;
  for (const [re, ch] of HOSTS) if (re.test(h)) return ch;
  return null;
}

/** Valid channel names, as accepted from the admin page (spend input). */
export function isChannel(v: unknown): v is Channel {
  if (typeof v !== "string") return false;
  if ((CHANNELS as readonly string[]).includes(v) || v === "unknown") return true;
  return /^creator:[a-z0-9_-]{2,32}$/.test(v);
}

export interface CostCheck {
  /** Dollars per sign-up, or null when there's no spend or no sign-ups to divide by. */
  costPerSignup: number | null;
  /** True when spend is above the limit per sign-up (including spend with zero sign-ups). */
  overLimit: boolean;
}

/** Cost per sign-up from spend (cents) and sign-ups, flagged above `limit` dollars. */
export function signupCost(spendCents: number, signups: number, limit = DEFAULT_SIGNUP_COST_LIMIT): CostCheck {
  const spend = Math.max(0, spendCents) / 100;
  if (spend <= 0) return { costPerSignup: signups > 0 ? 0 : null, overLimit: false };
  if (signups <= 0) return { costPerSignup: null, overLimit: true };
  const cps = spend / signups;
  return { costPerSignup: Math.round(cps * 100) / 100, overLimit: cps > limit + 1e-9 };
}

/** "2026-11" for a date (UTC). */
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);
export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function monthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

/** A link with UTM tags for a post (the admin link builder). */
export function buildUtmLink(base: string, o: { source: string; medium?: string; campaign?: string; content?: string; ref?: string }): string {
  const u = new URL(base);
  const set = (k: string, v?: string) => { const t = (v ?? "").trim(); if (t) u.searchParams.set(k, t.toLowerCase().replace(/\s+/g, "-")); };
  set("utm_source", o.source); set("utm_medium", o.medium); set("utm_campaign", o.campaign); set("utm_content", o.content);
  if (o.ref) { const r = normalizeRef(o.ref); if (r) u.searchParams.set("ref", r); }
  return u.toString();
}
