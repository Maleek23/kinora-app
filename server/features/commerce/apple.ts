import { createHash, sign } from "node:crypto";
import type { Express, Request } from "express";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import type { User } from "@shared/schema";
import { APPLE_PRODUCTS, normalizeTier } from "@shared/tiers";
import { db } from "../../core/db";
import { JsonFile } from "../../core/jsonFile";
import { storage } from "../../core/storage";
import { requireAuth } from "../../middleware/tierGuard";
import { logger } from "../../utils/logger";

/**
 * App Store subscriptions (the iPhone app's in-app purchases).
 *
 * The app sends a transaction id after StoreKit says a purchase succeeded.
 * The server never trusts what the device says: it asks Apple's App Store
 * Server API for that transaction (signed request with the In-App Purchase
 * key), checks the bundle, product, expiry, revocation and that the purchase
 * was made for this Kinora account (appAccountToken), then sets the plan with
 * an end date. App Store Server Notifications V2 keep it current (renewals,
 * expiry, refunds); they're also re-checked with Apple, never trusted as sent.
 *
 * Settings (App Store Connect → Users and Access → Integrations → In-App Purchase):
 *   APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_KEY_P8 (the .p8 text)
 *   APPLE_BUNDLE_ID (default app.kinora.camera)
 */

const BUNDLE = () => process.env.APPLE_BUNDLE_ID || "app.kinora.camera";
/** Days past Apple's expiry before the plan reads as Free (renewal notifications can lag). */
const GRACE_MS = 2 * 86400000;

export function appleConfigured(): boolean {
  return !!(process.env.APPLE_IAP_KEY_ID && process.env.APPLE_IAP_ISSUER_ID && process.env.APPLE_IAP_KEY_P8);
}

/** The account's App Store token: a stable UUID derived from the user id, set on every purchase. */
export function appAccountToken(userId: number): string {
  const h = createHash("sha256").update(`kinora-app-store-account:${userId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** ES256 bearer token for the App Store Server API (valid 20 minutes). */
export function apiToken(now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "ES256", kid: process.env.APPLE_IAP_KEY_ID, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: process.env.APPLE_IAP_ISSUER_ID, iat: now, exp: now + 1200, aud: "appstoreconnect-v1", bid: BUNDLE() }));
  const key = (process.env.APPLE_IAP_KEY_P8 || "").replace(/\\n/g, "\n");
  const sig = sign("sha256", Buffer.from(`${header}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${body}.${b64url(sig)}`;
}

/** The payload of a JWS (no signature check: only for data fetched from Apple over TLS, or to read an id). */
export function jwsPayload<T = Record<string, unknown>>(jws: string): T {
  const part = jws.split(".")[1];
  if (!part) throw new Error("Not a JWS.");
  return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as T;
}

export interface AppleTransaction {
  transactionId: string; originalTransactionId: string; bundleId: string; productId: string;
  expiresDate?: number; revocationDate?: number; appAccountToken?: string; environment?: string; type?: string;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (u, i) => fetch(u, i);
/** Tests only: answer instead of Apple. */
export const setAppleFetcher = (f: Fetcher) => { fetcher = f; };

/** Ask Apple for a transaction: production first, then the sandbox (TestFlight and Xcode builds). */
export async function fetchTransaction(transactionId: string): Promise<AppleTransaction> {
  if (!/^\d{1,20}$/.test(transactionId)) throw new Error("Bad transaction id.");
  for (const host of ["https://api.storekit.itunes.apple.com", "https://api.storekit-sandbox.itunes.apple.com"]) {
    const r = await fetcher(`${host}/inApps/v1/transactions/${transactionId}`, { headers: { Authorization: `Bearer ${apiToken()}` } });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`Apple answered ${r.status}.`);
    const { signedTransactionInfo } = (await r.json()) as { signedTransactionInfo: string };
    return jwsPayload<AppleTransaction>(signedTransactionInfo);
  }
  throw new Error("Apple doesn't know that transaction.");
}

// ---------------------------------------------------------------- records

export interface AppleSub { originalTransactionId: string; userId: number; productId: string; expiresAt: number; revoked: boolean; environment: string; updatedAt: number }

interface SubStore { get(otid: string): Promise<AppleSub | null>; put(s: AppleSub): Promise<void> }

class FileSubs implements SubStore {
  private f = new JsonFile<{ subs: Record<string, AppleSub> }>("apple-subs.json", () => ({ subs: {} }));
  async get(otid: string) { return this.f.data.subs[otid] ?? null; }
  async put(s: AppleSub) { this.f.data.subs[s.originalTransactionId] = s; this.f.save(true); }
}

class DbSubs implements SubStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS apple_subscriptions (original_transaction_id text PRIMARY KEY, user_id integer NOT NULL, product_id text NOT NULL, expires_at bigint NOT NULL, revoked boolean NOT NULL DEFAULT false, environment text, updated_at bigint NOT NULL)`);
    })());
  }
  async get(otid: string) {
    await this.ensure();
    const res = await db.execute(sql`SELECT * FROM apple_subscriptions WHERE original_transaction_id = ${otid}`);
    const rows = (res as unknown as { rows?: Record<string, unknown>[] }).rows ?? (res as unknown as Record<string, unknown>[]);
    const x = rows[0]; if (!x) return null;
    return { originalTransactionId: String(x.original_transaction_id), userId: Number(x.user_id), productId: String(x.product_id), expiresAt: Number(x.expires_at), revoked: !!x.revoked, environment: String(x.environment ?? ""), updatedAt: Number(x.updated_at) };
  }
  async put(s: AppleSub) {
    await this.ensure();
    await db.execute(sql`INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, expires_at, revoked, environment, updated_at)
      VALUES (${s.originalTransactionId}, ${s.userId}, ${s.productId}, ${s.expiresAt}, ${s.revoked}, ${s.environment}, ${s.updatedAt})
      ON CONFLICT (original_transaction_id) DO UPDATE SET product_id = EXCLUDED.product_id, expires_at = EXCLUDED.expires_at, revoked = EXCLUDED.revoked, environment = EXCLUDED.environment, updated_at = EXCLUDED.updated_at`);
  }
}

export const appleSubs: SubStore = db ? new DbSubs() : new FileSubs();

export type ApplyResult = { ok: true; tier: string; expiresAt: string | null } | { ok: false; status: number; error: string };

/**
 * Check a transaction fetched from Apple and set the plan. userId: the account
 * the app says it's for (purchase/restore); null for a server notification,
 * which uses the account already on record.
 */
export async function applyTransaction(t: AppleTransaction, userId: number | null, now = Date.now()): Promise<ApplyResult> {
  if (t.bundleId !== BUNDLE()) return { ok: false, status: 400, error: "That purchase is for a different app." };
  const product = APPLE_PRODUCTS[t.productId];
  if (!product) return { ok: false, status: 400, error: "That isn't a Kinora plan." };
  const existing = await appleSubs.get(t.originalTransactionId);
  let owner = existing?.userId ?? null;
  if (userId !== null) {
    // Made for this account, or already on record as this account's: nobody else can claim it
    const tokenOk = t.appAccountToken ? t.appAccountToken.toLowerCase() === appAccountToken(userId) : false;
    if (existing && existing.userId !== userId) return { ok: false, status: 409, error: "This App Store subscription belongs to another Kinora account. Sign in to that account, or manage it in Settings → Apple ID → Subscriptions." };
    if (!existing && !tokenOk) {
      if (t.appAccountToken) return { ok: false, status: 409, error: "This App Store subscription was bought for another Kinora account." };
      // No token (e.g. bought before sign-in existed): the first account to restore it keeps it
    }
    owner = userId;
  }
  if (owner === null) return { ok: false, status: 404, error: "No Kinora account for that subscription yet." };

  const expiresAt = t.expiresDate ?? 0;
  const revoked = !!t.revocationDate;
  await appleSubs.put({ originalTransactionId: t.originalTransactionId, userId: owner, productId: t.productId, expiresAt, revoked, environment: t.environment ?? "", updatedAt: now });

  const user = await storage.getUser(owner);
  if (!user) return { ok: false, status: 404, error: "That account no longer exists." };
  const live = !revoked && expiresAt + GRACE_MS > now;
  if (live) {
    const until = new Date(expiresAt + GRACE_MS);
    await storage.updateUserTier(owner, product.tier, until);
    return { ok: true, tier: product.tier, expiresAt: until.toISOString() };
  }
  // Ended or refunded: back to Free, unless a web (Stripe) subscription is paying for the plan
  if (!user.stripeSubscriptionId) await storage.updateUserTier(owner, "free", null);
  return { ok: true, tier: user.stripeSubscriptionId ? normalizeTier(user.tier) : "free", expiresAt: null };
}

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: "Too many tries. Wait a few minutes." } });

export function registerAppleRoutes(app: Express) {
  /** The token the app puts on purchases, so they can only land on this account. */
  app.get("/api/iap/apple/account", requireAuth, (req, res) => {
    res.json({ accountToken: appAccountToken((req.user as User).id), configured: appleConfigured() });
  });

  /** After a purchase, restore or renewal on the device: confirm with Apple, then set the plan. */
  app.post("/api/iap/apple/verify", requireAuth, limiter, async (req: Request, res) => {
    if (!appleConfigured()) return res.status(503).json({ error: "In-app purchases aren't set up on Kinora's server yet. You haven't been charged twice: the App Store keeps the purchase and Kinora picks it up later.", code: "apple_not_configured" });
    const id = String(req.body?.transactionId ?? "");
    try {
      const t = await fetchTransaction(id);
      const r = await applyTransaction(t, (req.user as User).id);
      if (!r.ok) return res.status(r.status).json({ error: r.error });
      res.json(r);
    } catch (e) {
      logger.error("Apple verify failed", e);
      res.status(502).json({ error: "Couldn't confirm the purchase with Apple. It's safe: Kinora tries again next time the app opens." });
    }
  });

  /** App Store Server Notifications V2 (set this URL in App Store Connect → App Information). */
  app.post("/api/iap/apple/notifications", async (req, res) => {
    try {
      const outer = jwsPayload<{ notificationType?: string; data?: { signedTransactionInfo?: string; bundleId?: string } }>(String(req.body?.signedPayload ?? ""));
      const inner = outer.data?.signedTransactionInfo;
      if (!inner || !appleConfigured()) return res.sendStatus(200);
      // Only the id is taken from the notification; the facts come from Apple directly
      const { transactionId } = jwsPayload<{ transactionId: string }>(inner);
      const t = await fetchTransaction(String(transactionId));
      const r = await applyTransaction(t, null);
      if (!r.ok && r.status !== 404) console.warn(`[apple] notification ${outer.notificationType} not applied: ${r.error}`);
      res.sendStatus(200);
    } catch (e) {
      logger.error("Apple notification failed", e);
      res.sendStatus(500); // Apple retries
    }
  });
}
