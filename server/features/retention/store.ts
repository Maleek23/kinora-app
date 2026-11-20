import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile, rowsOf } from "../../core/jsonFile";

/**
 * Which days each signed-in person used Kinora (UTC dates, one row per person
 * per day; nothing about what they did). It feeds the retention cohorts in
 * /admin: did people come back in week 1 and week 4. Deleted with the account.
 */

export interface ActiveDay { userId: number; day: string }

export interface ActivityStore {
  /** Records that the person was active on `day` (YYYY-MM-DD); repeats are no-ops. */
  mark(userId: number, day: string): Promise<void>;
  /** Every (person, day) from `fromDay` on. */
  since(fromDay: string): Promise<ActiveDay[]>;
  detachUser(userId: number): Promise<void>;
}

/** The UTC date of a time, as YYYY-MM-DD. */
export const dayOf = (t: number | Date) => new Date(t).toISOString().slice(0, 10);

class FileActivity implements ActivityStore {
  private f = new JsonFile<{ days: Record<string, string[]> }>("activity.json", () => ({ days: {} }));
  async mark(userId: number, day: string) {
    const list = (this.f.data.days[String(userId)] ??= []);
    if (!list.includes(day)) { list.push(day); this.f.save(); }
  }
  async since(fromDay: string) {
    const out: ActiveDay[] = [];
    for (const [id, days] of Object.entries(this.f.data.days)) for (const day of days) if (day >= fromDay) out.push({ userId: Number(id), day });
    return out;
  }
  async detachUser(userId: number) { delete this.f.data.days[String(userId)]; this.f.save(true); }
}

class DbActivity implements ActivityStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS user_active_days (user_id integer NOT NULL, day text NOT NULL, PRIMARY KEY (user_id, day))`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS user_active_days_day ON user_active_days (day)`);
    })());
  }
  async mark(userId: number, day: string) { await this.ensure(); await db.execute(sql`INSERT INTO user_active_days (user_id, day) VALUES (${userId}, ${day}) ON CONFLICT DO NOTHING`); }
  async since(fromDay: string) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT user_id, day FROM user_active_days WHERE day >= ${fromDay}`)).map((x) => ({ userId: Number(x.user_id), day: String(x.day) }));
  }
  async detachUser(userId: number) { await this.ensure(); await db.execute(sql`DELETE FROM user_active_days WHERE user_id = ${userId}`); }
}

export const activityStore: ActivityStore = db ? new DbActivity() : new FileActivity();
