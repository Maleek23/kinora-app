/**
 * In-app purchases in the iPhone app (ios/App/App/KinoraStorePlugin.swift).
 *
 * Buy: StoreKit purchases the product with this account's token; the server
 * confirms the transaction with Apple and sets the plan; only then is the
 * transaction finished. Renewals, refunds and purchases from other devices
 * arrive as "transaction" events and go through the same path. On launch the
 * app re-sends its current subscriptions, so nothing waits on a missed event.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { APPLE_PRODUCTS, appleProductFor, type BillingInterval, type TierType } from "@shared/tiers";
import { queryClient } from "@/lib/queryClient";

export interface StoreProduct { id: string; title: string; displayPrice: string; price: number; period?: string; trial?: string; trialEligible?: boolean }
interface Tx { jws: string; id: string; originalId: string; productId: string; verified: boolean; expires?: number; revoked?: boolean }

interface KinoraStorePlugin {
  products(o: { ids: string[] }): Promise<{ products: StoreProduct[] }>;
  purchase(o: { id: string; accountToken?: string }): Promise<{ status: "purchased" | "cancelled" | "pending" | "unknown"; transaction?: Tx }>;
  entitlements(): Promise<{ transactions: Tx[] }>;
  restore(): Promise<{ transactions: Tx[] }>;
  finish(o: { id: string }): Promise<{ finished: boolean }>;
  manage(): Promise<void>;
  addListener(event: "transaction", fn: (t: Tx) => void): Promise<PluginListenerHandle>;
}

const Store = registerPlugin<KinoraStorePlugin>("KinoraStore");

/** True in the iPhone app with the store plugin (plans are bought with Apple there). */
export const isAppStore = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("KinoraStore");

let productsCache: Promise<Record<string, StoreProduct>> | null = null;
export function storeProducts(): Promise<Record<string, StoreProduct>> {
  productsCache ??= Store.products({ ids: Object.keys(APPLE_PRODUCTS) })
    .then(r => Object.fromEntries(r.products.map(p => [p.id, p])))
    .catch(e => { productsCache = null; throw e; });
  return productsCache;
}

export const productFor = (tier: Exclude<TierType, "free">, interval: BillingInterval) => appleProductFor(tier, interval);

async function api(path: string, body?: unknown) {
  const r = await fetch(path, { method: body ? "POST" : "GET", credentials: "include", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body: j as Record<string, unknown> };
}

/** Send one transaction to the server; finish it once recorded (or once the server says it's not ours to record). */
async function settle(t: Tx): Promise<{ ok: boolean; tier?: string; error?: string }> {
  const r = await api("/api/iap/apple/verify", { transactionId: t.id });
  // 400/409: not a Kinora plan for this account; finishing is right (StoreKit stops re-sending). 5xx/401: keep it for next time.
  if (r.ok || r.status === 400 || r.status === 409) await Store.finish({ id: t.id }).catch(() => undefined);
  if (r.ok) queryClient.invalidateQueries({ queryKey: ["/api/user"] });
  return r.ok ? { ok: true, tier: String(r.body.tier ?? "") } : { ok: false, error: String(r.body.error ?? "Couldn't confirm the purchase.") };
}

export type BuyResult = { status: "done"; tier: string } | { status: "cancelled" | "pending" } | { status: "error"; error: string };

export async function buy(tier: Exclude<TierType, "free">, interval: BillingInterval): Promise<BuyResult> {
  const acct = await api("/api/iap/apple/account");
  if (acct.status === 401) return { status: "error", error: "Log in first, so the plan lands on your Kinora account." };
  try {
    const r = await Store.purchase({ id: productFor(tier, interval), accountToken: String(acct.body.accountToken ?? "") || undefined });
    if (r.status === "cancelled") return { status: "cancelled" };
    if (r.status === "pending" || !r.transaction) return { status: "pending" };
    const s = await settle(r.transaction);
    return s.ok ? { status: "done", tier: s.tier ?? tier } : { status: "error", error: s.error ?? "Couldn't confirm the purchase." };
  } catch (e) {
    return { status: "error", error: (e as Error).message || "The purchase didn't go through." };
  }
}

/** Restore purchases (required by the App Store): re-sends every current subscription to the server. */
export async function restore(): Promise<{ restored: number; error?: string }> {
  try {
    const { transactions } = await Store.restore();
    let n = 0, error: string | undefined;
    for (const t of transactions) { const s = await settle(t); if (s.ok) n++; else error ??= s.error; }
    return { restored: n, error: n ? undefined : error ?? (transactions.length ? undefined : "No App Store subscription on this Apple ID.") };
  } catch (e) {
    return { restored: 0, error: (e as Error).message };
  }
}

export const manageSubscriptions = () => Store.manage();

let started = false;
/** Once per launch, signed in: listen for renewals and refunds, and re-send current subscriptions. */
export function startStoreSync() {
  if (started || !isAppStore()) return;
  started = true;
  Store.addListener("transaction", t => { settle(t).catch(() => undefined); }).catch(() => undefined);
  Store.entitlements().then(({ transactions }) => Promise.all(transactions.map(t => settle(t).catch(() => undefined)))).catch(() => undefined);
}
