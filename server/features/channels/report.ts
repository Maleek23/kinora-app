import { DEFAULT_SIGNUP_COST_LIMIT, monthRange, signupCost } from "@shared/attribution";
import { channelStore, type PaymentRow, type VisitorRow } from "./store";

/**
 * The /admin Channels table for one calendar month (UTC): what happened that
 * month, credited to each visitor's first-touch channel (or latest touch with
 * model "last").
 *
 *   visits         new browsers first seen this month
 *   signups        accounts created this month
 *   activations    browsers that applied their first look this month
 *   firstExports   browsers that made their first export this month
 *   paid           accounts whose first payment (plan invoice or one-time purchase) was this month
 *   revenueCents   all money received this month
 *   spendCents     what the founder entered for the month
 *   costPerSignup  spend / sign-ups, flagged above the limit ($2.75 by default)
 *
 * "unknown" collects visitors who sent Do Not Track / Global Privacy Control
 * (a daily count only), sign-ups with no browser id, and payers we can't link.
 */
export type Model = "first" | "last";

export interface ChannelRow {
  channel: string;
  visits: number; signups: number; activations: number; firstExports: number; paid: number;
  revenueCents: number; spendCents: number; costPerSignup: number | null; overLimit: boolean;
}
export interface ChannelReport { month: string; model: Model; limit: number; rows: ChannelRow[]; totals: ChannelRow }

export interface ReportInput {
  from: Date; to: Date; model: Model; limit: number;
  visitors: VisitorRow[];
  payments: PaymentRow[];
  /** Visitor rows of every paying user in `payments` (for their channel). */
  payerVisitors: VisitorRow[];
  firstPayments: Map<number, Date>;
  unknown: { visits: number; signups: number };
  spend: Record<string, number>;
}

const blank = (channel: string): ChannelRow => ({ channel, visits: 0, signups: 0, activations: 0, firstExports: 0, paid: 0, revenueCents: 0, spendCents: 0, costPerSignup: null, overLimit: false });
const within = (d: Date | null, from: Date, to: Date) => !!d && d >= from && d < to;

export function buildChannelRows(i: ReportInput): { rows: ChannelRow[]; totals: ChannelRow } {
  const rows = new Map<string, ChannelRow>();
  const row = (ch: string) => { let r = rows.get(ch); if (!r) rows.set(ch, (r = blank(ch))); return r; };
  const chOf = (v: VisitorRow) => (i.model === "last" ? v.lastChannel : v.firstChannel);

  for (const v of i.visitors) {
    const r = row(chOf(v));
    if (within(v.firstAt, i.from, i.to)) r.visits++;
    if (v.userId != null && within(v.signedUpAt, i.from, i.to)) r.signups++;
    if (within(v.firstLookAt, i.from, i.to)) r.activations++;
    if (within(v.firstExportAt, i.from, i.to)) r.firstExports++;
  }
  if (i.unknown.visits || i.unknown.signups) {
    const u = row("unknown");
    u.visits += i.unknown.visits;
    u.signups += i.unknown.signups;
  }

  const userChannel = new Map<number, string>();
  for (const v of i.payerVisitors) if (v.userId != null && !userChannel.has(v.userId)) userChannel.set(v.userId, chOf(v));
  const paidUsers = new Set<number>();
  for (const p of i.payments) {
    const r = row(userChannel.get(p.userId) ?? "unknown");
    r.revenueCents += p.amountCents;
    if (!paidUsers.has(p.userId) && within(i.firstPayments.get(p.userId) ?? null, i.from, i.to)) { paidUsers.add(p.userId); r.paid++; }
  }

  for (const [ch, cents] of Object.entries(i.spend)) if (cents > 0) row(ch).spendCents += cents;

  const totals = blank("total");
  for (const r of rows.values()) {
    Object.assign(r, signupCost(r.spendCents, r.signups, i.limit));
    for (const k of ["visits", "signups", "activations", "firstExports", "paid", "revenueCents", "spendCents"] as const) totals[k] += r[k];
  }
  Object.assign(totals, signupCost(totals.spendCents, totals.signups, i.limit));
  const order = (r: ChannelRow) => (r.channel === "unknown" ? 1 : 0);
  return { rows: [...rows.values()].sort((a, b) => order(a) - order(b) || b.signups - a.signups || b.visits - a.visits || a.channel.localeCompare(b.channel)), totals };
}

export const LIMIT_KEY = "signup_cost_limit";
export async function signupCostLimit(): Promise<number> {
  const stored = Number.parseFloat((await channelStore.getSetting(LIMIT_KEY)) ?? "");
  if (Number.isFinite(stored) && stored > 0) return stored;
  const env = Number.parseFloat(process.env.SIGNUP_COST_LIMIT ?? "");
  return Number.isFinite(env) && env > 0 ? env : DEFAULT_SIGNUP_COST_LIMIT;
}

export async function channelReport(month: string, model: Model): Promise<ChannelReport> {
  const { from, to } = monthRange(month);
  const [visitors, payments, unknown, spend, limit] = await Promise.all([
    channelStore.activity(from, to), channelStore.payments(from, to), channelStore.unknownTotals(from, to), channelStore.spend(month), signupCostLimit(),
  ]);
  const payers = [...new Set(payments.map(p => p.userId))];
  const [payerVisitors, firstPayments] = await Promise.all([channelStore.visitorsForUsers(payers), channelStore.firstPayments(payers)]);
  const { rows, totals } = buildChannelRows({ from, to, model, limit, visitors, payments, payerVisitors, firstPayments, unknown, spend });
  return { month, model, limit, rows, totals };
}
