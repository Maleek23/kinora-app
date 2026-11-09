import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile, rowsOf } from "../../core/jsonFile";
import type { Channel } from "@shared/attribution";

/**
 * Channel attribution, marketing spend, money received and per-account
 * onboarding progress.
 *
 * With DATABASE_URL: the visitors, attribution_unknown, channel_spend,
 * admin_settings, payments and user_progress tables (shared/schema.ts, also
 * created here). Without: data/channels.json.
 *
 * Privacy: a visitor row is keyed by the random id the browser made up for
 * first-party analytics. It holds the channel signals (UTM tags, ref code,
 * referring host, landing path), never an IP or user agent. It is linked to an
 * account only at sign-up. Browsers sending DNT/GPC are only counted per day.
 */

export interface Touch {
  channel: Channel;
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  ref?: string | null;
  referrer?: string | null;
  landing?: string | null;
}

export interface VisitorRow {
  anonId: string;
  firstChannel: string; firstSource: string | null; firstMedium: string | null; firstCampaign: string | null; firstRef: string | null; firstReferrer: string | null; firstLanding: string | null; firstAt: Date;
  lastChannel: string; lastSource: string | null; lastMedium: string | null; lastCampaign: string | null; lastRef: string | null; lastAt: Date;
  userId: number | null; signedUpAt: Date | null; firstLookAt: Date | null; firstExportAt: Date | null;
}

export interface PaymentRow { sourceId: string; userId: number; kind: "invoice" | "one_time"; amountCents: number; currency: string | null; createdAt: Date }
export interface ProgressRow { userId: number; firstLookAt: Date | null; firstExportAt: Date | null; plansSheetAt: Date | null }
export type Step = "look" | "export";
export type ProgressField = "firstLookAt" | "firstExportAt" | "plansSheetAt";

export interface ChannelStore {
  touch(anonId: string, t: Touch, now?: Date): Promise<void>;
  unknownVisit(now?: Date): Promise<void>;
  unknownSignup(now?: Date): Promise<void>;
  /** Link the browser's visitor row to a new account (first claim wins). Null when the browser has no row. */
  claim(anonId: string, userId: number, now?: Date): Promise<VisitorRow | null>;
  getVisitor(anonId: string): Promise<VisitorRow | null>;
  markVisitor(anonId: string, step: Step, now?: Date): Promise<void>;
  markUserVisitor(userId: number, step: Step, now?: Date): Promise<void>;
  visitorForUser(userId: number): Promise<VisitorRow | null>;
  /** Visitors with any milestone (first visit, sign-up, first look, first export) in [from, to). */
  activity(from: Date, to: Date): Promise<VisitorRow[]>;
  visitorsForUsers(userIds: number[]): Promise<VisitorRow[]>;
  unknownTotals(from: Date, to: Date): Promise<{ visits: number; signups: number }>;
  setSpend(month: string, channel: string, cents: number): Promise<void>;
  spend(month: string): Promise<Record<string, number>>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  recordPayment(p: Omit<PaymentRow, "createdAt"> & { createdAt?: Date }): Promise<"created" | "duplicate">;
  payments(from: Date, to: Date): Promise<PaymentRow[]>;
  /** Each user's first payment time, for the given users. */
  firstPayments(userIds: number[]): Promise<Map<number, Date>>;
  progress(userId: number): Promise<ProgressRow>;
  /** Set a progress time. Look/export keep the first time; plansSheetAt is overwritten. Returns the row. */
  markProgress(userId: number, field: ProgressField, now?: Date): Promise<ProgressRow>;
  /** Account deletion: drop the account's progress and unlink its visitor rows. */
  detachUser(userId: number): Promise<void>;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const inRange = (d: Date | null, from: Date, to: Date) => !!d && d >= from && d < to;

// ---------------------------------------------------------------- file fallback
type FV = Omit<VisitorRow, "firstAt" | "lastAt" | "signedUpAt" | "firstLookAt" | "firstExportAt"> & { firstAt: string; lastAt: string; signedUpAt: string | null; firstLookAt: string | null; firstExportAt: string | null };
type FileShape = {
  visitors: Record<string, FV>;
  unknown: Record<string, { visits: number; signups: number }>;
  spend: Record<string, number>; // "month|channel" -> cents
  settings: Record<string, string>;
  payments: (Omit<PaymentRow, "createdAt"> & { createdAt: string })[];
  progress: Record<string, { firstLookAt: string | null; firstExportAt: string | null; plansSheetAt: string | null }>;
};
const d = (v: string | null) => (v ? new Date(v) : null);
const outV = (r: FV): VisitorRow => ({ ...r, firstAt: new Date(r.firstAt), lastAt: new Date(r.lastAt), signedUpAt: d(r.signedUpAt), firstLookAt: d(r.firstLookAt), firstExportAt: d(r.firstExportAt) });

class FileChannelStore implements ChannelStore {
  private f = new JsonFile<FileShape>("channels.json", () => ({ visitors: {}, unknown: {}, spend: {}, settings: {}, payments: [], progress: {} }));
  private get x() { return this.f.data; }

  async touch(anonId: string, t: Touch, now = new Date()) {
    const r = this.x.visitors[anonId];
    const at = now.toISOString();
    if (!r) {
      this.x.visitors[anonId] = {
        anonId, firstChannel: t.channel, firstSource: t.source ?? null, firstMedium: t.medium ?? null, firstCampaign: t.campaign ?? null, firstRef: t.ref ?? null,
        firstReferrer: t.referrer ?? null, firstLanding: t.landing ?? null, firstAt: at,
        lastChannel: t.channel, lastSource: t.source ?? null, lastMedium: t.medium ?? null, lastCampaign: t.campaign ?? null, lastRef: t.ref ?? null, lastAt: at,
        userId: null, signedUpAt: null, firstLookAt: null, firstExportAt: null,
      };
    } else if (t.channel !== "direct") {
      Object.assign(r, { lastChannel: t.channel, lastSource: t.source ?? null, lastMedium: t.medium ?? null, lastCampaign: t.campaign ?? null, lastRef: t.ref ?? null, lastAt: at });
    } else return;
    this.f.save();
  }
  async unknownVisit(now = new Date()) { (this.x.unknown[day(now)] ??= { visits: 0, signups: 0 }).visits++; this.f.save(); }
  async unknownSignup(now = new Date()) { (this.x.unknown[day(now)] ??= { visits: 0, signups: 0 }).signups++; this.f.save(); }
  async claim(anonId: string, userId: number, now = new Date()) {
    const r = this.x.visitors[anonId];
    if (!r) return null;
    if (r.userId == null) { r.userId = userId; r.signedUpAt = now.toISOString(); this.f.save(true); }
    return r.userId === userId ? outV(r) : null;
  }
  async getVisitor(anonId: string) { const r = this.x.visitors[anonId]; return r ? outV(r) : null; }
  async markVisitor(anonId: string, step: Step, now = new Date()) {
    const r = this.x.visitors[anonId];
    if (!r) return;
    const k = step === "look" ? "firstLookAt" : "firstExportAt";
    if (!r[k]) { r[k] = now.toISOString(); this.f.save(); }
  }
  async markUserVisitor(userId: number, step: Step, now = new Date()) {
    const r = Object.values(this.x.visitors).find(v => v.userId === userId);
    if (r) await this.markVisitor(r.anonId, step, now);
  }
  async visitorForUser(userId: number) { const r = Object.values(this.x.visitors).find(v => v.userId === userId); return r ? outV(r) : null; }
  async activity(from: Date, to: Date) {
    return Object.values(this.x.visitors).map(outV).filter(v => inRange(v.firstAt, from, to) || inRange(v.signedUpAt, from, to) || inRange(v.firstLookAt, from, to) || inRange(v.firstExportAt, from, to));
  }
  async visitorsForUsers(userIds: number[]) { const s = new Set(userIds); return Object.values(this.x.visitors).filter(v => v.userId != null && s.has(v.userId)).map(outV); }
  async unknownTotals(from: Date, to: Date) {
    let visits = 0, signups = 0;
    for (const [k, v] of Object.entries(this.x.unknown)) { const t = new Date(k + "T00:00:00Z"); if (t >= from && t < to) { visits += v.visits; signups += v.signups; } }
    return { visits, signups };
  }
  async setSpend(month: string, channel: string, cents: number) { this.x.spend[`${month}|${channel}`] = cents; this.f.save(true); }
  async spend(month: string) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(this.x.spend)) { const [m, ch] = k.split("|"); if (m === month) out[ch] = v; }
    return out;
  }
  async getSetting(key: string) { return this.x.settings[key] ?? null; }
  async setSetting(key: string, value: string) { this.x.settings[key] = value; this.f.save(true); }
  async recordPayment(p: Omit<PaymentRow, "createdAt"> & { createdAt?: Date }) {
    if (this.x.payments.some(r => r.sourceId === p.sourceId)) return "duplicate" as const;
    this.x.payments.push({ ...p, createdAt: (p.createdAt ?? new Date()).toISOString() });
    this.f.save(true);
    return "created" as const;
  }
  async payments(from: Date, to: Date) {
    return this.x.payments.map(r => ({ ...r, createdAt: new Date(r.createdAt) })).filter(r => r.createdAt >= from && r.createdAt < to);
  }
  async firstPayments(userIds: number[]) {
    const s = new Set(userIds), out = new Map<number, Date>();
    for (const r of this.x.payments) if (s.has(r.userId)) { const t = new Date(r.createdAt); const cur = out.get(r.userId); if (!cur || t < cur) out.set(r.userId, t); }
    return out;
  }
  async progress(userId: number): Promise<ProgressRow> {
    const r = this.x.progress[String(userId)];
    return { userId, firstLookAt: d(r?.firstLookAt ?? null), firstExportAt: d(r?.firstExportAt ?? null), plansSheetAt: d(r?.plansSheetAt ?? null) };
  }
  async markProgress(userId: number, field: ProgressField, now = new Date()) {
    const r = (this.x.progress[String(userId)] ??= { firstLookAt: null, firstExportAt: null, plansSheetAt: null });
    if (field === "plansSheetAt" || !r[field]) { r[field] = now.toISOString(); this.f.save(true); }
    return this.progress(userId);
  }
  async detachUser(userId: number) {
    delete this.x.progress[String(userId)];
    for (const v of Object.values(this.x.visitors)) if (v.userId === userId) { v.userId = null; }
    this.f.save(true);
  }
}

// ---------------------------------------------------------------- Postgres
const toV = (r: Record<string, unknown>): VisitorRow => {
  const t = (k: string) => (r[k] == null ? null : new Date(r[k] as string));
  const s = (k: string) => (r[k] == null ? null : String(r[k]));
  return {
    anonId: String(r.anon_id), firstChannel: String(r.first_channel), firstSource: s("first_source"), firstMedium: s("first_medium"), firstCampaign: s("first_campaign"),
    firstRef: s("first_ref"), firstReferrer: s("first_referrer"), firstLanding: s("first_landing"), firstAt: t("first_at")!,
    lastChannel: String(r.last_channel), lastSource: s("last_source"), lastMedium: s("last_medium"), lastCampaign: s("last_campaign"), lastRef: s("last_ref"), lastAt: t("last_at")!,
    userId: r.user_id == null ? null : Number(r.user_id), signedUpAt: t("signed_up_at"), firstLookAt: t("first_look_at"), firstExportAt: t("first_export_at"),
  };
};
const toP = (r: Record<string, unknown>): ProgressRow => ({
  userId: Number(r.user_id),
  firstLookAt: r.first_look_at ? new Date(r.first_look_at as string) : null,
  firstExportAt: r.first_export_at ? new Date(r.first_export_at as string) : null,
  plansSheetAt: r.plans_sheet_at ? new Date(r.plans_sheet_at as string) : null,
});
const idList = (ids: number[]) => sql.join(ids.map(i => sql`${i}`), sql`, `);

class PgChannelStore implements ChannelStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS visitors (
        anon_id text PRIMARY KEY, first_channel text NOT NULL, first_source text, first_medium text, first_campaign text, first_ref text,
        first_referrer text, first_landing text, first_at timestamp NOT NULL DEFAULT now(),
        last_channel text NOT NULL, last_source text, last_medium text, last_campaign text, last_ref text, last_at timestamp NOT NULL DEFAULT now(),
        user_id integer, signed_up_at timestamp, first_look_at timestamp, first_export_at timestamp)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS visitors_user_idx ON visitors (user_id) WHERE user_id IS NOT NULL`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS visitors_first_at_idx ON visitors (first_at)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS attribution_unknown (day text PRIMARY KEY, visits integer NOT NULL DEFAULT 0, signups integer NOT NULL DEFAULT 0)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS channel_spend (key text PRIMARY KEY, month text NOT NULL, channel text NOT NULL, amount_cents integer NOT NULL DEFAULT 0, updated_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS admin_settings (key text PRIMARY KEY, value text NOT NULL)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS payments (
        id serial PRIMARY KEY, source_id text NOT NULL CONSTRAINT payments_source_id_unique UNIQUE, user_id integer NOT NULL, kind text NOT NULL,
        amount_cents integer NOT NULL, currency text, created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS payments_user_idx ON payments (user_id)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS user_progress (user_id integer PRIMARY KEY, first_look_at timestamp, first_export_at timestamp, plans_sheet_at timestamp)`);
    })().catch((e) => { this.ready = null; throw e; }));
  }

  async touch(anonId: string, t: Touch, now = new Date()) {
    await this.ensure();
    const v = [t.source ?? null, t.medium ?? null, t.campaign ?? null, t.ref ?? null];
    await db.execute(sql`INSERT INTO visitors (anon_id, first_channel, first_source, first_medium, first_campaign, first_ref, first_referrer, first_landing, first_at,
        last_channel, last_source, last_medium, last_campaign, last_ref, last_at)
      VALUES (${anonId}, ${t.channel}, ${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${t.referrer ?? null}, ${t.landing ?? null}, ${now},
        ${t.channel}, ${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${now})
      ON CONFLICT (anon_id) DO UPDATE SET last_channel = EXCLUDED.last_channel, last_source = EXCLUDED.last_source, last_medium = EXCLUDED.last_medium,
        last_campaign = EXCLUDED.last_campaign, last_ref = EXCLUDED.last_ref, last_at = EXCLUDED.last_at
      WHERE EXCLUDED.last_channel <> 'direct'`);
  }
  async unknownVisit(now = new Date()) {
    await this.ensure();
    await db.execute(sql`INSERT INTO attribution_unknown (day, visits) VALUES (${day(now)}, 1) ON CONFLICT (day) DO UPDATE SET visits = attribution_unknown.visits + 1`);
  }
  async unknownSignup(now = new Date()) {
    await this.ensure();
    await db.execute(sql`INSERT INTO attribution_unknown (day, signups) VALUES (${day(now)}, 1) ON CONFLICT (day) DO UPDATE SET signups = attribution_unknown.signups + 1`);
  }
  async claim(anonId: string, userId: number, now = new Date()) {
    await this.ensure();
    await db.execute(sql`UPDATE visitors SET user_id = ${userId}, signed_up_at = ${now} WHERE anon_id = ${anonId} AND user_id IS NULL`);
    const v = await this.getVisitor(anonId);
    return v && v.userId === userId ? v : null;
  }
  async getVisitor(anonId: string) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM visitors WHERE anon_id = ${anonId}`));
    return r[0] ? toV(r[0]) : null;
  }
  async markVisitor(anonId: string, step: Step, now = new Date()) {
    await this.ensure();
    if (step === "look") await db.execute(sql`UPDATE visitors SET first_look_at = ${now} WHERE anon_id = ${anonId} AND first_look_at IS NULL`);
    else await db.execute(sql`UPDATE visitors SET first_export_at = ${now} WHERE anon_id = ${anonId} AND first_export_at IS NULL`);
  }
  async markUserVisitor(userId: number, step: Step, now = new Date()) {
    await this.ensure();
    if (step === "look") await db.execute(sql`UPDATE visitors SET first_look_at = ${now} WHERE user_id = ${userId} AND first_look_at IS NULL`);
    else await db.execute(sql`UPDATE visitors SET first_export_at = ${now} WHERE user_id = ${userId} AND first_export_at IS NULL`);
  }
  async visitorForUser(userId: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM visitors WHERE user_id = ${userId} ORDER BY signed_up_at LIMIT 1`));
    return r[0] ? toV(r[0]) : null;
  }
  async activity(from: Date, to: Date) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM visitors WHERE (first_at >= ${from} AND first_at < ${to})
      OR (signed_up_at >= ${from} AND signed_up_at < ${to}) OR (first_look_at >= ${from} AND first_look_at < ${to}) OR (first_export_at >= ${from} AND first_export_at < ${to})`));
    return r.map(toV);
  }
  async visitorsForUsers(userIds: number[]) {
    if (!userIds.length) return [];
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM visitors WHERE user_id IN (${idList(userIds)})`)).map(toV);
  }
  async unknownTotals(from: Date, to: Date) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT coalesce(sum(visits),0)::int AS v, coalesce(sum(signups),0)::int AS s FROM attribution_unknown WHERE day >= ${day(from)} AND day < ${day(to)}`));
    return { visits: Number(r[0]?.v ?? 0), signups: Number(r[0]?.s ?? 0) };
  }
  async setSpend(month: string, channel: string, cents: number) {
    await this.ensure();
    await db.execute(sql`INSERT INTO channel_spend (key, month, channel, amount_cents, updated_at) VALUES (${`${month}|${channel}`}, ${month}, ${channel}, ${cents}, now())
      ON CONFLICT (key) DO UPDATE SET amount_cents = EXCLUDED.amount_cents, updated_at = now()`);
  }
  async spend(month: string) {
    await this.ensure();
    const out: Record<string, number> = {};
    for (const r of rowsOf(await db.execute(sql`SELECT channel, amount_cents FROM channel_spend WHERE month = ${month}`))) out[String(r.channel)] = Number(r.amount_cents);
    return out;
  }
  async getSetting(key: string) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT value FROM admin_settings WHERE key = ${key}`));
    return r[0] ? String(r[0].value) : null;
  }
  async setSetting(key: string, value: string) {
    await this.ensure();
    await db.execute(sql`INSERT INTO admin_settings (key, value) VALUES (${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  }
  async recordPayment(p: Omit<PaymentRow, "createdAt"> & { createdAt?: Date }) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`INSERT INTO payments (source_id, user_id, kind, amount_cents, currency, created_at)
      VALUES (${p.sourceId}, ${p.userId}, ${p.kind}, ${p.amountCents}, ${p.currency}, ${p.createdAt ?? new Date()})
      ON CONFLICT (source_id) DO NOTHING RETURNING id`));
    return r.length ? ("created" as const) : ("duplicate" as const);
  }
  async payments(from: Date, to: Date) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM payments WHERE created_at >= ${from} AND created_at < ${to}`)).map(r => ({
      sourceId: String(r.source_id), userId: Number(r.user_id), kind: r.kind as PaymentRow["kind"], amountCents: Number(r.amount_cents),
      currency: r.currency == null ? null : String(r.currency), createdAt: new Date(r.created_at as string),
    }));
  }
  async firstPayments(userIds: number[]) {
    const out = new Map<number, Date>();
    if (!userIds.length) return out;
    await this.ensure();
    for (const r of rowsOf(await db.execute(sql`SELECT user_id, min(created_at) AS t FROM payments WHERE user_id IN (${idList(userIds)}) GROUP BY user_id`))) out.set(Number(r.user_id), new Date(r.t as string));
    return out;
  }
  async progress(userId: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM user_progress WHERE user_id = ${userId}`));
    return r[0] ? toP(r[0]) : { userId, firstLookAt: null, firstExportAt: null, plansSheetAt: null };
  }
  async markProgress(userId: number, field: ProgressField, now = new Date()) {
    await this.ensure();
    if (field === "plansSheetAt") {
      await db.execute(sql`INSERT INTO user_progress (user_id, plans_sheet_at) VALUES (${userId}, ${now}) ON CONFLICT (user_id) DO UPDATE SET plans_sheet_at = EXCLUDED.plans_sheet_at`);
    } else if (field === "firstLookAt") {
      await db.execute(sql`INSERT INTO user_progress (user_id, first_look_at) VALUES (${userId}, ${now}) ON CONFLICT (user_id) DO UPDATE SET first_look_at = coalesce(user_progress.first_look_at, EXCLUDED.first_look_at)`);
    } else {
      await db.execute(sql`INSERT INTO user_progress (user_id, first_export_at) VALUES (${userId}, ${now}) ON CONFLICT (user_id) DO UPDATE SET first_export_at = coalesce(user_progress.first_export_at, EXCLUDED.first_export_at)`);
    }
    return this.progress(userId);
  }
  async detachUser(userId: number) {
    await this.ensure();
    await db.execute(sql`DELETE FROM user_progress WHERE user_id = ${userId}`);
    await db.execute(sql`UPDATE visitors SET user_id = NULL WHERE user_id = ${userId}`);
  }
}

export const channelStore: ChannelStore = process.env.DATABASE_URL ? new PgChannelStore() : new FileChannelStore();
