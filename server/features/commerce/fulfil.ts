import type Stripe from "stripe";
import { ONE_TIME, LIFETIME_CAP, isProductId, type ProductId } from "@shared/tiers";
import { purchaseStore, forgetLifetime } from "./store";
import { sendPurchaseReceipt } from "../email/transactional";
import { paymentHappened } from "../channels/hooks";

/**
 * Record a completed one-time Checkout (mode "payment") as a purchase.
 * Called from the webhook and, as a fallback, when the buyer lands on the
 * success page before the webhook has arrived. Idempotent on the session id,
 * so either path (or Stripe retrying) records it once and emails once.
 */
export type FulfilResult = { status: "created" | "duplicate"; product: ProductId; userId: number } | { status: "ignored"; reason: string };

export function money(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !currency) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100); }
  catch { return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`; }
}

export async function fulfilCheckoutSession(session: Stripe.Checkout.Session, opts: { email?: boolean } = {}): Promise<FulfilResult> {
  if (session.mode !== "payment") return { status: "ignored", reason: "not a one-time payment" };
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") return { status: "ignored", reason: `payment ${session.payment_status}` };
  const product = session.metadata?.product;
  const userId = Number.parseInt(session.metadata?.userId ?? "", 10);
  if (!isProductId(product)) return { status: "ignored", reason: "no product in metadata" };
  if (!Number.isFinite(userId) || userId <= 0) return { status: "ignored", reason: "no user in metadata" };

  const pi = session.payment_intent;
  const email = session.customer_details?.email ?? session.customer_email ?? null;
  const status = await purchaseStore.record({
    userId, product,
    stripeSessionId: session.id,
    stripePaymentIntentId: typeof pi === "string" ? pi : pi?.id ?? null,
    amountTotal: session.amount_total ?? null,
    currency: session.currency ?? null,
    email,
  });
  // The money ledger behind /admin Channels (revenue, paid conversions); idempotent on the session id.
  await paymentHappened({ userId, kind: "one_time", sourceId: session.id, amountCents: session.amount_total ?? 0, currency: session.currency ?? null, product });
  if (product === "pro_lifetime") {
    forgetLifetime(userId);
    if (status === "created") {
      const n = await purchaseStore.countLifetime().catch(() => 0);
      // Checkout stops new sessions at the cap; a few may still complete from sessions opened just before it.
      if (n > LIFETIME_CAP) console.warn(`[commerce] Founder lifetime sold ${n}, over the ${LIFETIME_CAP} cap (sessions opened before it filled). Honour them.`);
    }
  }
  if (status === "created" && opts.email !== false && email) {
    const p = ONE_TIME[product];
    // TODO(email): set RESEND_API_KEY to send receipts; without it this is skipped and the success page and /downloads carry the links.
    const r = await sendPurchaseReceipt(email, { productName: p.name, order: session.id.slice(-8).toUpperCase(), amount: money(session.amount_total, session.currency), isPack: p.kind === "pack" });
    if (!r.sent) console.log(`[commerce] receipt not emailed: ${r.reason}`);
  }
  return { status, product, userId };
}
