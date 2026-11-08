import fs from "node:fs";
import path from "node:path";
import { sql, eq, and, isNull, gt } from "drizzle-orm";
import { db } from "../../core/db";
import {
  ANALYTICS_EVENTS,
  analyticsEvents,
  waitlist,
  type AnalyticsEventInput,
  type AnalyticsEventName,
  type WaitlistSignup,
} from "@shared/schema";

/**
 * Growth data: anonymous product events and the iPhone beta waitlist.
 *
 * With DATABASE_URL the rows live in Postgres (tables in shared/schema.ts,
 * created here if `npm run db:push` hasn't run yet). Without a database
 * (development, the Replit-style memory setup) they go to a JSON file next to
 * the memory store's storage.json, so a restart keeps them.
 */

export type DayCounts = { day: string; visitors: number } & Record<AnalyticsEventName, number>;
export type InviteFields = {
  inviteCode: string | null;
  invitedAt: Date | null;
  inviteExpiresAt: Date | null;
  inviteEmailedAt: Date | null;
  inviteUsedBy: number | null;
  inviteUsedAt: Date | null;
};
export type WaitlistRow = { email: string; device: string; handle: string | null; createdAt: Date } & InviteFields;
export type RedeemResult = "ok" | "already_yours" | "used" | "expired" | "invalid";

export interface GrowthStore {
  addEvent(e: AnalyticsEventInput): Promise<void>;
  /** "created", or "duplicate" when the email is already on the list. */
  addWaitlist(w: WaitlistSignup): Promise<"created" | "duplicate">;
  /** Counts per UTC day for the last `days` days, oldest first, zero-filled. */
  dailyCounts(days: number): Promise<DayCounts[]>;
  waitlist(): Promise<WaitlistRow[]>;
  /** Give a waitlist entry a new single-use invite code (replacing an unused one). Null when the email isn't on the list. */
  setInvite(email: string, code: string, expiresAt: Date): Promise<WaitlistRow | null>;
  inviteByCode(code: string): Promise<WaitlistRow | null>;
  /** Mark the code used by this user. Single use: a second user gets "used". */
  useInvite(code: string, userId: number): Promise<RedeemResult>;
  markInviteEmailed(code: string): Promise<void>;
}


/** Why a code can't be redeemed now, or "ok". */
export function inviteState(row: WaitlistRow | null, userId: number | null, now = Date.now()): RedeemResult {
  if (!row || !row.inviteCode) return "invalid";
  if (row.inviteUsedBy != null) return row.inviteUsedBy === userId ? "already_yours" : "used";
  if (row.inviteExpiresAt && row.inviteExpiresAt.getTime() < now) return "expired";
  return "ok";
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

function emptyDays(days: number): DayCounts[] {
  const out: DayCounts[] = [];
  const now = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    const row = { day: dayOf(new Date(now - i * 86400000)), visitors: 0 } as DayCounts;
    for (const n of ANALYTICS_EVENTS) row[n] = 0;
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------- file fallback
type FileShape = {
  /** day -> event -> count */
  counts: Record<string, Partial<Record<AnalyticsEventName, number>>>;
  /** day -> anonymous IDs seen that day (for a visitors count) */
  ids: Record<string, string[]>;
  waitlist: ({ email: string; device: string; handle: string | null; createdAt: string } & Partial<Record<keyof InviteFields, string | number | null>>)[];
};

const dateOrNull = (v: unknown) => (v == null ? null : new Date(String(v)));
function fileRow(r: FileShape["waitlist"][number]): WaitlistRow {
  return {
    email: r.email, device: r.device, handle: r.handle, createdAt: new Date(r.createdAt),
    inviteCode: (r.inviteCode as string) ?? null,
    invitedAt: dateOrNull(r.invitedAt), inviteExpiresAt: dateOrNull(r.inviteExpiresAt), inviteEmailedAt: dateOrNull(r.inviteEmailedAt),
    inviteUsedBy: r.inviteUsedBy == null ? null : Number(r.inviteUsedBy), inviteUsedAt: dateOrNull(r.inviteUsedAt),
  };
}

class FileGrowthStore implements GrowthStore {
  private file: string;
  private data: FileShape = { counts: {}, ids: {}, waitlist: [] };
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
    this.file = path.join(dir, "growth.json");
    try {
      if (fs.existsSync(this.file)) this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, "utf8")) };
    } catch (error) {
      console.error("[growth] load failed, starting empty:", error);
    }
  }

  /** Writes are batched: events can arrive in bursts. */
  private flush(now = false) {
    const write = () => {
      this.timer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.data), "utf8");
        fs.renameSync(this.file + ".tmp", this.file);
      } catch (error) {
        console.error("[growth] save failed:", error);
      }
    };
    if (now) { if (this.timer) clearTimeout(this.timer); write(); return; }
    if (!this.timer) this.timer = setTimeout(write, 500);
  }

  async addEvent(e: AnalyticsEventInput) {
    const day = dayOf(new Date());
    const c = (this.data.counts[day] ??= {});
    c[e.name] = (c[e.name] ?? 0) + 1;
    const ids = (this.data.ids[day] ??= []);
    if (!ids.includes(e.anonId)) ids.push(e.anonId);
    // Keep 400 days; the admin view shows at most 365.
    const days = Object.keys(this.data.counts).sort();
    for (const d of days.slice(0, Math.max(0, days.length - 400))) { delete this.data.counts[d]; delete this.data.ids[d]; }
    this.flush();
  }

  async addWaitlist(w: WaitlistSignup) {
    if (this.data.waitlist.some((r) => r.email === w.email)) return "duplicate" as const;
    this.data.waitlist.push({ email: w.email, device: w.device, handle: w.handle ?? null, createdAt: new Date().toISOString() });
    this.flush(true);
    return "created" as const;
  }

  async dailyCounts(days: number) {
    return emptyDays(days).map((row) => {
      const c = this.data.counts[row.day] ?? {};
      for (const n of ANALYTICS_EVENTS) row[n] = c[n] ?? 0;
      row.visitors = this.data.ids[row.day]?.length ?? 0;
      return row;
    });
  }

  async waitlist() {
    return this.data.waitlist.map(fileRow);
  }

  async setInvite(email: string, code: string, expiresAt: Date) {
    const r = this.data.waitlist.find((w) => w.email === email);
    if (!r) return null;
    Object.assign(r, { inviteCode: code, invitedAt: new Date().toISOString(), inviteExpiresAt: expiresAt.toISOString(), inviteEmailedAt: null, inviteUsedBy: null, inviteUsedAt: null });
    this.flush(true);
    return fileRow(r);
  }

  async inviteByCode(code: string) {
    const r = this.data.waitlist.find((w) => w.inviteCode === code);
    return r ? fileRow(r) : null;
  }

  async useInvite(code: string, userId: number) {
    const r = this.data.waitlist.find((w) => w.inviteCode === code);
    const state = inviteState(r ? fileRow(r) : null, userId);
    if (state !== "ok") return state;
    Object.assign(r!, { inviteUsedBy: userId, inviteUsedAt: new Date().toISOString() });
    this.flush(true);
    return "ok" as const;
  }

  async markInviteEmailed(code: string) {
    const r = this.data.waitlist.find((w) => w.inviteCode === code);
    if (r) { r.inviteEmailedAt = new Date().toISOString(); this.flush(true); }
  }
}

// ---------------------------------------------------------------- Postgres
class PgGrowthStore implements GrowthStore {
  private ready: Promise<void> | null = null;

  /** Same tables as shared/schema.ts; IF NOT EXISTS keeps this a no-op after db:push. */
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS analytics_events (
        id serial PRIMARY KEY, name text NOT NULL, anon_id text NOT NULL, path text,
        created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analytics_events_created_at_idx ON analytics_events (created_at)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS waitlist (
        id serial PRIMARY KEY, email text NOT NULL UNIQUE, device text NOT NULL, handle text,
        created_at timestamp NOT NULL DEFAULT now())`);
      // Beta invite columns (added after the table first shipped).
      for (const col of [sql`invite_code text`, sql`invited_at timestamp`, sql`invite_expires_at timestamp`, sql`invite_emailed_at timestamp`, sql`invite_used_by integer`, sql`invite_used_at timestamp`])
        await db.execute(sql`ALTER TABLE waitlist ADD COLUMN IF NOT EXISTS ${col}`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS waitlist_invite_code_idx ON waitlist (invite_code)`);
    })().catch((e) => { this.ready = null; throw e; }));
  }

  async addEvent(e: AnalyticsEventInput) {
    await this.ensure();
    await db.insert(analyticsEvents).values({ name: e.name, anonId: e.anonId, path: e.path ?? null });
  }

  async addWaitlist(w: WaitlistSignup) {
    await this.ensure();
    const rows = await db.insert(waitlist)
      .values({ email: w.email, device: w.device, handle: w.handle ?? null })
      .onConflictDoNothing({ target: waitlist.email })
      .returning({ id: waitlist.id });
    return rows.length ? ("created" as const) : ("duplicate" as const);
  }

  async dailyCounts(days: number) {
    await this.ensure();
    const since = new Date(Date.now() - (days - 1) * 86400000);
    since.setUTCHours(0, 0, 0, 0);
    const result = await db.execute(sql`
      SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, name, count(*)::int AS n
      FROM analytics_events WHERE created_at >= ${since}
      GROUP BY 1, 2`);
    const visitors = await db.execute(sql`
      SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(DISTINCT anon_id)::int AS v
      FROM analytics_events WHERE created_at >= ${since} GROUP BY 1`);
    const rowsOf = (r: unknown) => ((r as { rows?: unknown[] }).rows ?? (r as unknown[])) as Record<string, unknown>[];
    const out = emptyDays(days);
    const byDay = new Map(out.map((r) => [r.day, r]));
    for (const r of rowsOf(result)) {
      const row = byDay.get(String(r.day));
      if (row && (ANALYTICS_EVENTS as readonly string[]).includes(String(r.name))) row[r.name as AnalyticsEventName] = Number(r.n);
    }
    for (const r of rowsOf(visitors)) { const row = byDay.get(String(r.day)); if (row) row.visitors = Number(r.v); }
    return out;
  }

  async waitlist() {
    await this.ensure();
    const rows = await db.select().from(waitlist).orderBy(waitlist.createdAt);
    return rows.map(pgRow);
  }

  async setInvite(email: string, code: string, expiresAt: Date) {
    await this.ensure();
    const rows = await db.update(waitlist)
      .set({ inviteCode: code, invitedAt: new Date(), inviteExpiresAt: expiresAt, inviteEmailedAt: null, inviteUsedBy: null, inviteUsedAt: null })
      .where(eq(waitlist.email, email)).returning();
    return rows[0] ? pgRow(rows[0]) : null;
  }

  async inviteByCode(code: string) {
    await this.ensure();
    const rows = await db.select().from(waitlist).where(eq(waitlist.inviteCode, code)).limit(1);
    return rows[0] ? pgRow(rows[0]) : null;
  }

  async useInvite(code: string, userId: number) {
    await this.ensure();
    // One statement, so two people redeeming at once can't both win.
    const won = await db.update(waitlist).set({ inviteUsedBy: userId, inviteUsedAt: new Date() })
      .where(and(eq(waitlist.inviteCode, code), isNull(waitlist.inviteUsedBy), gt(waitlist.inviteExpiresAt, new Date())))
      .returning({ id: waitlist.id });
    if (won.length) return "ok" as const;
    return inviteState(await this.inviteByCode(code), userId);
  }

  async markInviteEmailed(code: string) {
    await this.ensure();
    await db.update(waitlist).set({ inviteEmailedAt: new Date() }).where(eq(waitlist.inviteCode, code));
  }
}

function pgRow(r: typeof waitlist.$inferSelect): WaitlistRow {
  return {
    email: r.email, device: r.device, handle: r.handle, createdAt: r.createdAt,
    inviteCode: r.inviteCode ?? null, invitedAt: r.invitedAt ?? null, inviteExpiresAt: r.inviteExpiresAt ?? null,
    inviteEmailedAt: r.inviteEmailedAt ?? null, inviteUsedBy: r.inviteUsedBy ?? null, inviteUsedAt: r.inviteUsedAt ?? null,
  };
}

export const growthStore: GrowthStore = process.env.DATABASE_URL ? new PgGrowthStore() : new FileGrowthStore();
