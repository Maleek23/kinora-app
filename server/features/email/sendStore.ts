import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile, rowsOf } from "../../core/jsonFile";

/**
 * The email send log and schedule: one row per (sequence email, recipient),
 * unique on dedupe_key, so scheduling the same email twice is a no-op and it
 * can never be sent twice. Plus unsubscribes and the worker lease.
 *
 * Postgres: email_sends, email_suppressions, worker_locks (shared/schema.ts).
 * No database: data/emails.json.
 */
export type SendStatus = "pending" | "sending" | "sent" | "logged" | "skipped" | "failed";
export interface SendRow {
  id: number; dedupeKey: string; userId: number | null; email: string; sequence: string; template: string;
  dueAt: Date; status: SendStatus; attempts: number; lockedAt: Date | null; sentAt: Date | null; providerId: string | null; error: string | null; createdAt: Date;
}
export type NewSend = Pick<SendRow, "dedupeKey" | "userId" | "email" | "sequence" | "template" | "dueAt">;

export interface EmailStore {
  schedule(s: NewSend): Promise<"created" | "duplicate">;
  /** Atomically move due pending rows (and "sending" rows stuck longer than staleMs) to "sending" and return them. */
  claimDue(now: Date, limit: number, staleMs: number): Promise<SendRow[]>;
  finish(id: number, status: Exclude<SendStatus, "pending" | "sending">, o?: { providerId?: string | null; error?: string | null; at?: Date }): Promise<void>;
  /** Back to pending, due at `dueAt` (e.g. a day later: one email per person per day). */
  postpone(id: number, dueAt: Date, note?: string): Promise<void>;
  /** Pending rows of a user (or of an address) are skipped with this reason. */
  cancelPending(where: { userId?: number; email?: string; sequence?: string }, reason: string): Promise<number>;
  lastSentTo(email: string): Promise<Date | null>;
  forRecipient(where: { userId?: number; email?: string }): Promise<SendRow[]>;
  recent(limit: number): Promise<SendRow[]>;
  counts(): Promise<Record<string, Record<string, number>>>;
  suppress(email: string, reason: string): Promise<void>;
  isSuppressed(email: string): Promise<boolean>;
  /** A lease: true when this holder now has the lock until now + ms. */
  acquireLock(name: string, holder: string, ms: number, now?: Date): Promise<boolean>;
  releaseLock(name: string, holder: string): Promise<void>;
}

// ---------------------------------------------------------------- file fallback
type FRow = Omit<SendRow, "dueAt" | "lockedAt" | "sentAt" | "createdAt"> & { dueAt: string; lockedAt: string | null; sentAt: string | null; createdAt: string };
type FShape = { sends: FRow[]; suppressed: Record<string, { reason: string; at: string }>; locks: Record<string, { holder: string; until: string }> };
const dd = (v: string | null) => (v ? new Date(v) : null);
const out = (r: FRow): SendRow => ({ ...r, dueAt: new Date(r.dueAt), lockedAt: dd(r.lockedAt), sentAt: dd(r.sentAt), createdAt: new Date(r.createdAt) });

class FileEmailStore implements EmailStore {
  private f = new JsonFile<FShape>("emails.json", () => ({ sends: [], suppressed: {}, locks: {} }));
  private get x() { return this.f.data; }
  async schedule(s: NewSend) {
    if (this.x.sends.some(r => r.dedupeKey === s.dedupeKey)) return "duplicate" as const;
    const id = this.x.sends.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    this.x.sends.push({ ...s, id, dueAt: s.dueAt.toISOString(), status: "pending", attempts: 0, lockedAt: null, sentAt: null, providerId: null, error: null, createdAt: new Date().toISOString() });
    this.f.save(true);
    return "created" as const;
  }
  async claimDue(now: Date, limit: number, staleMs: number) {
    const picked: FRow[] = [];
    for (const r of [...this.x.sends].sort((a, b) => a.dueAt.localeCompare(b.dueAt))) {
      if (picked.length >= limit) break;
      const due = r.status === "pending" && new Date(r.dueAt) <= now;
      const stale = r.status === "sending" && r.lockedAt && now.getTime() - new Date(r.lockedAt).getTime() > staleMs;
      if (due || stale) { r.status = "sending"; r.lockedAt = now.toISOString(); r.attempts++; picked.push(r); }
    }
    if (picked.length) this.f.save(true);
    return picked.map(out);
  }
  async finish(id: number, status: Exclude<SendStatus, "pending" | "sending">, o: { providerId?: string | null; error?: string | null; at?: Date } = {}) {
    const r = this.x.sends.find(s => s.id === id);
    if (!r) return;
    Object.assign(r, { status, lockedAt: null, providerId: o.providerId ?? r.providerId, error: o.error ?? null, sentAt: status === "sent" || status === "logged" ? (o.at ?? new Date()).toISOString() : r.sentAt });
    this.f.save(true);
  }
  async postpone(id: number, dueAt: Date, note?: string) {
    const r = this.x.sends.find(s => s.id === id);
    if (r) { Object.assign(r, { status: "pending", lockedAt: null, dueAt: dueAt.toISOString(), error: note ?? null }); this.f.save(true); }
  }
  async cancelPending(w: { userId?: number; email?: string; sequence?: string }, reason: string) {
    let n = 0;
    for (const r of this.x.sends) {
      if (r.status !== "pending") continue;
      if (w.userId != null && r.userId !== w.userId) continue;
      if (w.email && r.email !== w.email) continue;
      if (w.sequence && r.sequence !== w.sequence) continue;
      r.status = "skipped"; r.error = reason; n++;
    }
    if (n) this.f.save(true);
    return n;
  }
  async lastSentTo(email: string) {
    let last: Date | null = null;
    for (const r of this.x.sends) if (r.email === email && r.sentAt && (r.status === "sent" || r.status === "logged")) { const t = new Date(r.sentAt); if (!last || t > last) last = t; }
    return last;
  }
  async forRecipient(w: { userId?: number; email?: string }) {
    return this.x.sends.filter(r => (w.userId != null && r.userId === w.userId) || (w.email && r.email === w.email)).map(out);
  }
  async recent(limit: number) { return [...this.x.sends].sort((a, b) => b.id - a.id).slice(0, limit).map(out); }
  async counts() {
    const c: Record<string, Record<string, number>> = {};
    for (const r of this.x.sends) { const t = (c[r.template] ??= {}); t[r.status] = (t[r.status] ?? 0) + 1; }
    return c;
  }
  async suppress(email: string, reason: string) { this.x.suppressed[email] ??= { reason, at: new Date().toISOString() }; this.f.save(true); }
  async isSuppressed(email: string) { return !!this.x.suppressed[email]; }
  async acquireLock(name: string, holder: string, ms: number, now = new Date()) {
    const l = this.x.locks[name];
    if (l && l.holder !== holder && new Date(l.until) > now) return false;
    this.x.locks[name] = { holder, until: new Date(now.getTime() + ms).toISOString() };
    this.f.save(true);
    return true;
  }
  async releaseLock(name: string, holder: string) {
    if (this.x.locks[name]?.holder === holder) { delete this.x.locks[name]; this.f.save(true); }
  }
}

// ---------------------------------------------------------------- Postgres
const toRow = (r: Record<string, unknown>): SendRow => {
  const t = (k: string) => (r[k] == null ? null : new Date(r[k] as string));
  return {
    id: Number(r.id), dedupeKey: String(r.dedupe_key), userId: r.user_id == null ? null : Number(r.user_id), email: String(r.email),
    sequence: String(r.sequence), template: String(r.template), dueAt: t("due_at")!, status: r.status as SendStatus, attempts: Number(r.attempts),
    lockedAt: t("locked_at"), sentAt: t("sent_at"), providerId: r.provider_id == null ? null : String(r.provider_id), error: r.error == null ? null : String(r.error), createdAt: t("created_at")!,
  };
};

class PgEmailStore implements EmailStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS email_sends (
        id serial PRIMARY KEY, dedupe_key text NOT NULL CONSTRAINT email_sends_dedupe_key_unique UNIQUE, user_id integer, email text NOT NULL,
        sequence text NOT NULL, template text NOT NULL, due_at timestamp NOT NULL, status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0,
        locked_at timestamp, sent_at timestamp, provider_id text, error text, created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS email_sends_due_idx ON email_sends (due_at) WHERE status IN ('pending', 'sending')`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS email_sends_email_idx ON email_sends (email)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS email_suppressions (email text PRIMARY KEY, reason text NOT NULL, created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS worker_locks (name text PRIMARY KEY, holder text NOT NULL, until timestamp NOT NULL)`);
    })().catch((e) => { this.ready = null; throw e; }));
  }
  async schedule(s: NewSend) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`INSERT INTO email_sends (dedupe_key, user_id, email, sequence, template, due_at)
      VALUES (${s.dedupeKey}, ${s.userId}, ${s.email}, ${s.sequence}, ${s.template}, ${s.dueAt}) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`));
    return r.length ? ("created" as const) : ("duplicate" as const);
  }
  async claimDue(now: Date, limit: number, staleMs: number) {
    await this.ensure();
    const stale = new Date(now.getTime() - staleMs);
    // One statement: two workers can't claim the same row (SKIP LOCKED), and it works over Neon's HTTP driver too.
    return rowsOf(await db.execute(sql`UPDATE email_sends SET status = 'sending', locked_at = ${now}, attempts = attempts + 1
      WHERE id IN (SELECT id FROM email_sends WHERE (status = 'pending' AND due_at <= ${now}) OR (status = 'sending' AND locked_at < ${stale})
        ORDER BY due_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)
      RETURNING *`)).map(toRow);
  }
  async finish(id: number, status: Exclude<SendStatus, "pending" | "sending">, o: { providerId?: string | null; error?: string | null; at?: Date } = {}) {
    await this.ensure();
    const sentAt = status === "sent" || status === "logged" ? (o.at ?? new Date()) : null;
    await db.execute(sql`UPDATE email_sends SET status = ${status}, locked_at = NULL, provider_id = coalesce(${o.providerId ?? null}, provider_id),
      error = ${o.error ?? null}, sent_at = coalesce(${sentAt}, sent_at) WHERE id = ${id}`);
  }
  async postpone(id: number, dueAt: Date, note?: string) {
    await this.ensure();
    await db.execute(sql`UPDATE email_sends SET status = 'pending', locked_at = NULL, due_at = ${dueAt}, error = ${note ?? null} WHERE id = ${id}`);
  }
  async cancelPending(w: { userId?: number; email?: string; sequence?: string }, reason: string) {
    await this.ensure();
    const conds = [sql`status = 'pending'`];
    if (w.userId != null) conds.push(sql`user_id = ${w.userId}`);
    if (w.email) conds.push(sql`email = ${w.email}`);
    if (w.sequence) conds.push(sql`sequence = ${w.sequence}`);
    return rowsOf(await db.execute(sql`UPDATE email_sends SET status = 'skipped', error = ${reason} WHERE ${sql.join(conds, sql` AND `)} RETURNING id`)).length;
  }
  async lastSentTo(email: string) {
    await this.ensure();
    const r = rowsOf(await db.execute(sql`SELECT max(sent_at) AS t FROM email_sends WHERE email = ${email} AND status IN ('sent', 'logged')`));
    return r[0]?.t ? new Date(r[0].t as string) : null;
  }
  async forRecipient(w: { userId?: number; email?: string }) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM email_sends WHERE ${w.userId != null ? sql`user_id = ${w.userId}` : sql`false`} OR ${w.email ? sql`email = ${w.email}` : sql`false`} ORDER BY id`)).map(toRow);
  }
  async recent(limit: number) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT * FROM email_sends ORDER BY id DESC LIMIT ${limit}`)).map(toRow);
  }
  async counts() {
    await this.ensure();
    const c: Record<string, Record<string, number>> = {};
    for (const r of rowsOf(await db.execute(sql`SELECT template, status, count(*)::int AS n FROM email_sends GROUP BY 1, 2`))) (c[String(r.template)] ??= {})[String(r.status)] = Number(r.n);
    return c;
  }
  async suppress(email: string, reason: string) {
    await this.ensure();
    await db.execute(sql`INSERT INTO email_suppressions (email, reason) VALUES (${email}, ${reason}) ON CONFLICT (email) DO NOTHING`);
  }
  async isSuppressed(email: string) {
    await this.ensure();
    return rowsOf(await db.execute(sql`SELECT 1 FROM email_suppressions WHERE email = ${email}`)).length > 0;
  }
  async acquireLock(name: string, holder: string, ms: number, now = new Date()) {
    await this.ensure();
    const until = new Date(now.getTime() + ms);
    const r = rowsOf(await db.execute(sql`INSERT INTO worker_locks (name, holder, until) VALUES (${name}, ${holder}, ${until})
      ON CONFLICT (name) DO UPDATE SET holder = EXCLUDED.holder, until = EXCLUDED.until
      WHERE worker_locks.until < ${now} OR worker_locks.holder = EXCLUDED.holder RETURNING name`));
    return r.length > 0;
  }
  async releaseLock(name: string, holder: string) {
    await this.ensure();
    await db.execute(sql`DELETE FROM worker_locks WHERE name = ${name} AND holder = ${holder}`);
  }
}

export const emailStore: EmailStore = process.env.DATABASE_URL ? new PgEmailStore() : new FileEmailStore();
