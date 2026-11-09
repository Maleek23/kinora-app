import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile, rowsOf } from "../../core/jsonFile";

/**
 * Referral codes and referrals ("give a month, get a month").
 * Postgres: referral_codes, referrals (shared/schema.ts). No database: data/referrals.json.
 *
 * Status of a referral: signed_up (friend joined with the code) → rewarding
 * (claimed by one webhook delivery) → rewarded | capped (friend rewarded, the
 * referrer was at the yearly cap) | reward_failed (retry from /admin);
 * blocked (self-referral) never pays.
 */
export type ReferralStatus = "signed_up" | "rewarding" | "rewarded" | "capped" | "reward_failed" | "blocked";
export interface ReferralRow { id: number; referrerId: number; referredId: number; code: string; status: ReferralStatus; createdAt: Date; paidAt: Date | null; rewardedAt: Date | null; invoiceId: string | null; note: string | null }

export interface ReferralStore {
  codeFor(userId: number): Promise<string>;
  existingCode(userId: number): Promise<string | null>;
  userForCode(code: string): Promise<number | null>;
  create(r: { referrerId: number; referredId: number; code: string; status?: ReferralStatus; note?: string | null }): Promise<"created" | "duplicate">;
  forReferred(referredId: number): Promise<ReferralRow | null>;
  get(id: number): Promise<ReferralRow | null>;
  /** One delivery wins: signed_up/reward_failed → rewarding. Null if it was already claimed (or isn't eligible). */
  claimReward(referredId: number, invoiceId: string, now?: Date): Promise<ReferralRow | null>;
  /** Retry from /admin: reward_failed → rewarding. */
  claimRetry(id: number): Promise<ReferralRow | null>;
  finish(id: number, status: ReferralStatus, note: string | null, now?: Date): Promise<void>;
  /** Months the referrer has earned since `since` (status rewarded). */
  rewardedSince(referrerId: number, since: Date): Promise<number>;
  all(): Promise<ReferralRow[]>;
  forReferrer(referrerId: number): Promise<ReferralRow[]>;
  detachUser(userId: number): Promise<void>;
}

/** 8 characters, lowercase letters and digits without look-alikes. */
export function newCode(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(8);
  return Array.from(b, x => abc[x % abc.length]).join("");
}

type FR = Omit<ReferralRow, "createdAt" | "paidAt" | "rewardedAt"> & { createdAt: string; paidAt: string | null; rewardedAt: string | null };
type FShape = { codes: Record<string, string>; referrals: FR[] }; // codes: userId -> code
const dd = (v: string | null) => (v ? new Date(v) : null);
const outF = (r: FR): ReferralRow => ({ ...r, createdAt: new Date(r.createdAt), paidAt: dd(r.paidAt), rewardedAt: dd(r.rewardedAt) });

class FileReferralStore implements ReferralStore {
  private f = new JsonFile<FShape>("referrals.json", () => ({ codes: {}, referrals: [] }));
  private get x() { return this.f.data; }
  async codeFor(userId: number) {
    const have = this.x.codes[String(userId)];
    if (have) return have;
    let c = newCode();
    while (Object.values(this.x.codes).includes(c)) c = newCode();
    this.x.codes[String(userId)] = c;
    this.f.save(true);
    return c;
  }
  async existingCode(userId: number) { return this.x.codes[String(userId)] ?? null; }
  async userForCode(code: string) {
    const hit = Object.entries(this.x.codes).find(([, c]) => c === code);
    return hit ? Number(hit[0]) : null;
  }
  async create(r: { referrerId: number; referredId: number; code: string; status?: ReferralStatus; note?: string | null }) {
    if (this.x.referrals.some(x => x.referredId === r.referredId)) return "duplicate" as const;
    const id = this.x.referrals.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    this.x.referrals.push({ id, referrerId: r.referrerId, referredId: r.referredId, code: r.code, status: r.status ?? "signed_up", note: r.note ?? null, createdAt: new Date().toISOString(), paidAt: null, rewardedAt: null, invoiceId: null });
    this.f.save(true);
    return "created" as const;
  }
  async forReferred(referredId: number) { const r = this.x.referrals.find(x => x.referredId === referredId); return r ? outF(r) : null; }
  async get(id: number) { const r = this.x.referrals.find(x => x.id === id); return r ? outF(r) : null; }
  async claimReward(referredId: number, invoiceId: string, now = new Date()) {
    const r = this.x.referrals.find(x => x.referredId === referredId);
    if (!r || !(r.status === "signed_up" || r.status === "reward_failed")) return null;
    Object.assign(r, { status: "rewarding", invoiceId: r.invoiceId ?? invoiceId, paidAt: r.paidAt ?? now.toISOString() });
    this.f.save(true);
    return outF(r);
  }
  async claimRetry(id: number) {
    const r = this.x.referrals.find(x => x.id === id);
    if (!r || r.status !== "reward_failed") return null;
    r.status = "rewarding"; this.f.save(true);
    return outF(r);
  }
  async finish(id: number, status: ReferralStatus, note: string | null, now = new Date()) {
    const r = this.x.referrals.find(x => x.id === id);
    if (!r) return;
    Object.assign(r, { status, note, rewardedAt: status === "rewarded" || status === "capped" ? now.toISOString() : r.rewardedAt });
    this.f.save(true);
  }
  async rewardedSince(referrerId: number, since: Date) {
    return this.x.referrals.filter(x => x.referrerId === referrerId && x.status === "rewarded" && x.rewardedAt && new Date(x.rewardedAt) >= since).length;
  }
  async all() { return this.x.referrals.map(outF); }
  async forReferrer(referrerId: number) { return this.x.referrals.filter(x => x.referrerId === referrerId).map(outF); }
  async detachUser(userId: number) {
    delete this.x.codes[String(userId)];
    for (const r of this.x.referrals) { if (r.referrerId === userId) r.referrerId = -Math.abs(userId); if (r.referredId === userId) r.referredId = -Math.abs(userId); }
    this.f.save(true);
  }
}

const toRow = (r: Record<string, unknown>): ReferralRow => {
  const t = (k: string) => (r[k] == null ? null : new Date(r[k] as string));
  return {
    id: Number(r.id), referrerId: Number(r.referrer_id), referredId: Number(r.referred_id), code: String(r.code), status: r.status as ReferralStatus,
    createdAt: t("created_at")!, paidAt: t("paid_at"), rewardedAt: t("rewarded_at"), invoiceId: r.invoice_id == null ? null : String(r.invoice_id), note: r.note == null ? null : String(r.note),
  };
};

class PgReferralStore implements ReferralStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS referral_codes (user_id integer PRIMARY KEY, code text NOT NULL CONSTRAINT referral_codes_code_unique UNIQUE, created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS referrals (
        id serial PRIMARY KEY, referrer_id integer NOT NULL, referred_id integer NOT NULL CONSTRAINT referrals_referred_id_unique UNIQUE, code text NOT NULL,
        status text NOT NULL DEFAULT 'signed_up', created_at timestamp NOT NULL DEFAULT now(), paid_at timestamp, rewarded_at timestamp, invoice_id text, note text)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_id)`);
    })().catch((e) => { this.ready = null; throw e; }));
  }
  async codeFor(userId: number) {
    await this.ensure();
    for (let i = 0; i < 5; i++) {
      const have = await this.existingCode(userId);
      if (have) return have;
      await db.execute(sql`INSERT INTO referral_codes (user_id, code) VALUES (${userId}, ${newCode()}) ON CONFLICT DO NOTHING`);
    }
    throw new Error("couldn't make a referral code");
  }
  async existingCode(userId: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT code FROM referral_codes WHERE user_id = ${userId}`));
    return r[0] ? String(r[0].code) : null;
  }
  async userForCode(code: string) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT user_id FROM referral_codes WHERE code = ${code}`));
    return r[0] ? Number(r[0].user_id) : null;
  }
  async create(r: { referrerId: number; referredId: number; code: string; status?: ReferralStatus; note?: string | null }) {
    await this.ensure();
    const x = rowsOf(await db.execute(sql`INSERT INTO referrals (referrer_id, referred_id, code, status, note) VALUES (${r.referrerId}, ${r.referredId}, ${r.code}, ${r.status ?? "signed_up"}, ${r.note ?? null})
      ON CONFLICT (referred_id) DO NOTHING RETURNING id`));
    return x.length ? ("created" as const) : ("duplicate" as const);
  }
  async forReferred(referredId: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM referrals WHERE referred_id = ${referredId}`));
    return r[0] ? toRow(r[0]) : null;
  }
  async get(id: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT * FROM referrals WHERE id = ${id}`));
    return r[0] ? toRow(r[0]) : null;
  }
  async claimReward(referredId: number, invoiceId: string, now = new Date()) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`UPDATE referrals SET status = 'rewarding', invoice_id = coalesce(invoice_id, ${invoiceId}), paid_at = coalesce(paid_at, ${now})
      WHERE referred_id = ${referredId} AND status IN ('signed_up', 'reward_failed') RETURNING *`));
    return r[0] ? toRow(r[0]) : null;
  }
  async claimRetry(id: number) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`UPDATE referrals SET status = 'rewarding' WHERE id = ${id} AND status = 'reward_failed' RETURNING *`));
    return r[0] ? toRow(r[0]) : null;
  }
  async finish(id: number, status: ReferralStatus, note: string | null, now = new Date()) {
    await this.ensure();
    const rewarded = status === "rewarded" || status === "capped" ? now : null;
    await db.execute(sql`UPDATE referrals SET status = ${status}, note = ${note}, rewarded_at = coalesce(${rewarded}, rewarded_at) WHERE id = ${id}`);
  }
  async rewardedSince(referrerId: number, since: Date) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM referrals WHERE referrer_id = ${referrerId} AND status = 'rewarded' AND rewarded_at >= ${since}`));
    return Number(r[0]?.n ?? 0);
  }
  async all() {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM referrals ORDER BY id`)).map(toRow);
  }
  async forReferrer(referrerId: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM referrals WHERE referrer_id = ${referrerId} ORDER BY id`)).map(toRow);
  }
  async detachUser(userId: number) {
    await this.ensure();
    const neg = -Math.abs(userId);
    await db.execute(sql`DELETE FROM referral_codes WHERE user_id = ${userId}`);
    await db.execute(sql`UPDATE referrals SET referrer_id = ${neg} WHERE referrer_id = ${userId}`);
    await db.execute(sql`UPDATE referrals SET referred_id = ${neg} WHERE referred_id = ${userId}`);
  }
}

export const referralStore: ReferralStore = process.env.DATABASE_URL ? new PgReferralStore() : new FileReferralStore();
