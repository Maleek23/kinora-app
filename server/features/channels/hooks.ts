import type { User } from "@shared/schema";
import { logger } from "../../utils/logger";
import { channelStore, type VisitorRow } from "./store";

/**
 * Funnel moments other features react to (referrals, email sequences), kept
 * here so auth and commerce call one function and don't import every feature.
 * Listeners never throw into the caller: a failed email schedule must not fail
 * a sign-up or a webhook.
 */
export type SignupEvent = { user: Pick<User, "id" | "email">; visitor: VisitorRow | null; anonId: string | null };
export type PaymentEvent = { userId: number; kind: "invoice" | "one_time"; sourceId: string; amountCents: number; currency: string | null; firstInvoice?: boolean; customerId?: string | null; subscriptionId?: string | null; product?: string | null };
export type StepEvent = { userId: number; step: "look" | "export" };

const signup: ((e: SignupEvent) => Promise<void>)[] = [];
const payment: ((e: PaymentEvent) => Promise<void>)[] = [];
const step: ((e: StepEvent) => Promise<void>)[] = [];

export const onSignup = (fn: (e: SignupEvent) => Promise<void>) => { signup.push(fn); };
export const onPayment = (fn: (e: PaymentEvent) => Promise<void>) => { payment.push(fn); };
export const onStep = (fn: (e: StepEvent) => Promise<void>) => { step.push(fn); };

async function run<E>(list: ((e: E) => Promise<void>)[], e: E, what: string) {
  for (const fn of list) {
    try { await fn(e); } catch (err) { logger.error(`[channels] ${what} listener failed`, err); }
  }
}

const ANON_RE = /^[A-Za-z0-9-]{8,64}$/;

/** After an account is created: link the browser's channel to it (or count an unknown sign-up), then tell listeners. */
export async function signupHappened(user: Pick<User, "id" | "email">, anonIdRaw: unknown): Promise<void> {
  const anonId = typeof anonIdRaw === "string" && ANON_RE.test(anonIdRaw) ? anonIdRaw : null;
  let visitor: VisitorRow | null = null;
  try {
    visitor = anonId ? await channelStore.claim(anonId, user.id) : null;
    if (!visitor) await channelStore.unknownSignup();
  } catch (err) {
    logger.error("[channels] sign-up attribution failed", err);
  }
  await run(signup, { user, visitor, anonId }, "sign-up");
}

/**
 * Money received (webhook or checkout confirmation). Recorded once per source
 * id. Listeners run on every delivery (Stripe retries webhooks) and must be
 * idempotent themselves: referral rewards key on the referral's status and
 * Stripe idempotency keys, email schedules on their dedupe keys.
 */
export async function paymentHappened(e: PaymentEvent): Promise<"created" | "duplicate"> {
  let status: "created" | "duplicate" = "duplicate";
  try {
    status = await channelStore.recordPayment({ sourceId: e.sourceId, userId: e.userId, kind: e.kind, amountCents: e.amountCents, currency: e.currency });
  } catch (err) {
    logger.error("[channels] payment not recorded", err);
  }
  await run(payment, e, "payment");
  return status;
}

/** A signed-in account applied its first look or made its first export. */
export async function stepHappened(e: StepEvent): Promise<void> {
  await run(step, e, "step");
}
