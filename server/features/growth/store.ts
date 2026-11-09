import fs from "node:fs";
import path from "node:path";
import { sql, eq, and, isNull, gt } from "drizzle-orm";
import { db } from "../../core/db";
import { EXPERIMENTS } from "@shared/experiments";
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
/** Per variant: browsers exposed, and how many of them sent the conversion event at or after exposure. */
export type ExperimentCounts = Record<string, { exposures: number; conversions: number }>;

/** Events that some experiment counts as its conversion (the file store keeps per-browser times only for these). */
const CONVERSION_EVENTS = new Set<string>(Object.values(EXPERIMENTS).map((e) => e.conversion));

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
  /** A/B results for one experiment. Browsers exposed to more than one variant are left out. */
  experimentCounts(experiment: string, conversion: string): Promise<ExperimentCounts>;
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
  /** experiment -> variant -> anonymous ID -> first exposure (ms) */
  exp?: Record<string, Record<string, Record<string, number>>>;
  /** conversion event -> anonymous ID -> latest time sent (ms) */
  conv?: Record<string, Record<string, number>>;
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
    const now = Date.now();
    if (e.name === "experiment_exposure" && e.experiment && e.variant) {
      const byVariant = ((this.data.exp ??= {})[e.experiment] ??= {});
      const seen = (byVariant[e.variant] ??= {});
      seen[e.anonId] ??= now;
    } else if (CONVERSION_EVENTS.has(e.name)) {
      ((this.data.conv ??= {})[e.name] ??= {})[e.anonId] = now;
    }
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

  async experimentCounts(experiment: string, conversion: string) {
    const byVariant = this.data.exp?.[experiment] ?? {};
    const conv = this.data.conv?.[conversion] ?? {};
    const variantsOf = new Map<string, number>();
    for (const seen of Object.values(byVariant)) for (const id of Object.keys(seen)) variantsOf.set(id, (variantsOf.get(id) ?? 0) + 1);
    const out: ExperimentCounts = {};
    for (const [variant, seen] of Object.entries(byVariant)) {
      const row = (out[variant] = { exposures: 0, conversions: 0 });
      for (const [id, t] of Object.entries(seen)) {
        if (variantsOf.get(id) !== 1) continue;
        row.exposures++;
        if (conv[id] != null && conv[id] >= t) row.conversions++;
      }
    }
    return out;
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
      // A/B experiments (added after the table first shipped).
      await db.execute(sql`ALTER TABLE analytics_events ADD COLUMN IF NOT EXISTS experiment text`);
      await db.execute(sql`ALTER TABLE analytics_events ADD COLUMN IF NOT EXISTS variant text`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analytics_events_experiment_idx ON analytics_events (experiment) WHERE experiment IS NOT NULL`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS analytics_events_anon_name_idx ON analytics_events (anon_id, name)`);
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
    await db.insert(analyticsEvents).values({ name: e.name, anonId: e.anonId, path: e.path ?? null, experiment: e.experiment ?? null, variant: e.variant ?? null });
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

  async experimentCounts(experiment: string, conversion: string) {
    await this.ensure();
    const result = await db.execute(sql`
      WITH exp AS (
        SELECT anon_id, min(variant) AS variant, min(created_at) AS t
        FROM analytics_events
        WHERE name = 'experiment_exposure' AND experiment = ${experiment}
        GROUP BY anon_id
        HAVING count(DISTINCT variant) = 1
      )
      SELECT exp.variant, count(*)::int AS exposures,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM analytics_events c WHERE c.anon_id = exp.anon_id AND c.name = ${conversion} AND c.created_at >= exp.t
        ))::int AS conversions
      FROM exp GROUP BY exp.variant`);
    const rows = ((result as { rows?: unknown[] }).rows ?? (result as unknown as unknown[])) as { variant: string; exposures: number; conversions: number }[];
    const out: ExperimentCounts = {};
    for (const r of rows) out[String(r.variant)] = { exposures: Number(r.exposures), conversions: Number(r.conversions) };
    return out;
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
