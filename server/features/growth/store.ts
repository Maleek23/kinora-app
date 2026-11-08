import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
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
export type WaitlistRow = { email: string; device: string; handle: string | null; createdAt: Date };

export interface GrowthStore {
  addEvent(e: AnalyticsEventInput): Promise<void>;
  /** "created", or "duplicate" when the email is already on the list. */
  addWaitlist(w: WaitlistSignup): Promise<"created" | "duplicate">;
  /** Counts per UTC day for the last `days` days, oldest first, zero-filled. */
  dailyCounts(days: number): Promise<DayCounts[]>;
  waitlist(): Promise<WaitlistRow[]>;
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
  waitlist: { email: string; device: string; handle: string | null; createdAt: string }[];
};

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
    return this.data.waitlist.map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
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
    return rows.map((r: typeof waitlist.$inferSelect) => ({ email: r.email, device: r.device, handle: r.handle, createdAt: r.createdAt }));
  }
}

export const growthStore: GrowthStore = process.env.DATABASE_URL ? new PgGrowthStore() : new FileGrowthStore();
