import { useQuery } from "@tanstack/react-query";
import type { LifetimeState, ProductId } from "@shared/tiers";
import { track } from "@/lib/analytics";

/** GET /api/shop: what can be bought now, lifetime seats left, what this account owns. */
export interface Shop {
  checkoutEnabled: boolean;
  products: { id: ProductId; price: number; available: boolean; owned: boolean }[];
  lifetime: { state: LifetimeState; left: number; sold: number; cap: number; ends: string };
  owned: ProductId[];
  lifetimePro: boolean;
}

async function getShop(): Promise<Shop | null> {
  try {
    const r = await fetch("/api/shop", { credentials: "include" });
    if (!r.ok) return null; // the offline preview answers 404: show the cards without live state
    return await r.json();
  } catch {
    return null;
  }
}

/** Live shop state; the lifetime count refreshes every minute while the page is open. */
export function useShop() {
  return useQuery<Shop | null>({ queryKey: ["/api/shop"], queryFn: getShop, refetchInterval: 60_000 });
}

export type CheckoutResult = { ok: true } | { ok: false; error: string; code?: string };

/** Start Stripe Checkout for a pack or the Founder deal. On success the browser leaves for Stripe. */
export async function startOneTimeCheckout(product: ProductId): Promise<CheckoutResult> {
  track("checkout_start");
  try {
    const r = await fetch("/api/checkout/one-time", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product }),
    });
    const data = await r.json().catch(() => ({}));
    if (r.ok && data.url) { window.location.href = data.url; return { ok: true }; }
    return { ok: false, error: data.error || "Checkout couldn't start. No payment was taken. Please try again.", code: data.code };
  } catch {
    return { ok: false, error: "We couldn't reach the server. Check your connection and try again. No payment was taken." };
  }
}

export const money = (v: number) => (Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`);
export const mb = (bytes: number | null | undefined, approx: number) =>
  bytes ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `about ${approx} MB`;
