import fs from "node:fs";
import path from "node:path";
import { sql, eq, desc } from "drizzle-orm";
import { db } from "../../core/db";
import { BETA_STEPS, betaMembers, feedback, type BetaStep, type FeedbackRow } from "@shared/schema";

/**
 * Beta members (the account's beta flag plus first-run checklist ticks) and
 * in-app feedback. Postgres tables `beta_members` and `feedback` (created here
 * if `npm run db:push` hasn't run), or data/beta.json without a database.
 * Invite codes live on the waitlist entry (see growth/store.ts).
 */

export interface BetaMember { userId: number; inviteCode: string | null; steps: BetaStep[]; joinedAt: Date }
export interface NewFeedback { userId: number | null; email: string | null; message: string; page?: string | null; screenshot?: string | null; userAgent?: string | null }

export interface BetaStore {
  member(userId: number): Promise<BetaMember | null>;
  /** Make the user a beta member (idempotent). */
  join(userId: number, inviteCode: string | null): Promise<BetaMember>;
  /** Tick (or untick) a checklist step. Null when the user isn't a beta member. */
  setStep(userId: number, step: BetaStep, done: boolean): Promise<BetaMember | null>;
  members(): Promise<BetaMember[]>;
  addFeedback(f: NewFeedback): Promise<FeedbackRow>;
  /** Newest first. */
  feedbackList(limit?: number): Promise<FeedbackRow[]>;
  feedbackById(id: number): Promise<FeedbackRow | null>;
  /** Account deletion: drop the membership and remove the person's id and email from their feedback. */
  forgetUser(userId: number): Promise<void>;
}

const cleanSteps = (v: unknown): BetaStep[] => {
  let arr: unknown = v;
  if (typeof v === "string") { try { arr = JSON.parse(v); } catch { arr = []; } }
  return Array.isArray(arr) ? BETA_STEPS.filter(s => (arr as unknown[]).includes(s)) : [];
};

type FileShape = {
  members: { userId: number; inviteCode: string | null; steps: BetaStep[]; joinedAt: string }[];
  feedback: (Omit<FeedbackRow, "createdAt"> & { createdAt: string })[];
};

class FileBetaStore implements BetaStore {
  private file: string;
  private data: FileShape = { members: [], feedback: [] };

  constructor() {
    const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
    this.file = path.join(dir, "beta.json");
    try {
      if (fs.existsSync(this.file)) this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, "utf8")) };
    } catch (error) {
      console.error("[beta] load failed, starting empty:", error);
    }
  }
  private flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.data), "utf8");
    fs.renameSync(this.file + ".tmp", this.file);
  }
  private m = (r: FileShape["members"][number]): BetaMember => ({ ...r, steps: cleanSteps(r.steps), joinedAt: new Date(r.joinedAt) });
  private f = (r: FileShape["feedback"][number]): FeedbackRow => ({ ...r, createdAt: new Date(r.createdAt) });

  async member(userId: number) { const r = this.data.members.find(x => x.userId === userId); return r ? this.m(r) : null; }
  async join(userId: number, inviteCode: string | null) {
    let r = this.data.members.find(x => x.userId === userId);
    if (!r) { r = { userId, inviteCode, steps: [], joinedAt: new Date().toISOString() }; this.data.members.push(r); this.flush(); }
    return this.m(r);
  }
  async setStep(userId: number, step: BetaStep, done: boolean) {
    const r = this.data.members.find(x => x.userId === userId);
    if (!r) return null;
    const set = new Set(cleanSteps(r.steps));
    if (done) set.add(step); else set.delete(step);
    r.steps = BETA_STEPS.filter(s => set.has(s));
    this.flush();
    return this.m(r);
  }
  async members() { return this.data.members.map(this.m); }
  async addFeedback(fb: NewFeedback) {
    const id = this.data.feedback.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    const row = { id, userId: fb.userId, email: fb.email, message: fb.message, page: fb.page ?? null, screenshot: fb.screenshot ?? null, userAgent: fb.userAgent ?? null, createdAt: new Date().toISOString() };
    this.data.feedback.push(row);
    this.flush();
    return this.f(row);
  }
  async feedbackList(limit = 500) { return [...this.data.feedback].reverse().slice(0, limit).map(this.f); }
  async feedbackById(id: number) { const r = this.data.feedback.find(x => x.id === id); return r ? this.f(r) : null; }
  async forgetUser(userId: number) {
    this.data.members = this.data.members.filter(m => m.userId !== userId);
    for (const r of this.data.feedback) if (r.userId === userId) { r.userId = null; r.email = null; }
    this.flush();
  }
}

class PgBetaStore implements BetaStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS beta_members (
        user_id integer PRIMARY KEY, invite_code text, steps text NOT NULL DEFAULT '[]',
        joined_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS feedback (
        id serial PRIMARY KEY, user_id integer, email text, message text NOT NULL, page text,
        screenshot text, user_agent text, created_at timestamp NOT NULL DEFAULT now())`);
    })().catch((e) => { this.ready = null; throw e; }));
  }
  private m = (r: typeof betaMembers.$inferSelect): BetaMember => ({ userId: r.userId, inviteCode: r.inviteCode, steps: cleanSteps(r.steps), joinedAt: r.joinedAt });

  async member(userId: number) {
    await this.ensure();
    const rows = await db.select().from(betaMembers).where(eq(betaMembers.userId, userId)).limit(1);
    return rows[0] ? this.m(rows[0]) : null;
  }
  async join(userId: number, inviteCode: string | null) {
    await this.ensure();
    await db.insert(betaMembers).values({ userId, inviteCode }).onConflictDoNothing({ target: betaMembers.userId });
    return (await this.member(userId))!;
  }
  async setStep(userId: number, step: BetaStep, done: boolean) {
    const cur = await this.member(userId);
    if (!cur) return null;
    const set = new Set(cur.steps);
    if (done) set.add(step); else set.delete(step);
    const steps = BETA_STEPS.filter(s => set.has(s));
    await db.update(betaMembers).set({ steps: JSON.stringify(steps) }).where(eq(betaMembers.userId, userId));
    return { ...cur, steps };
  }
  async members() {
    await this.ensure();
    return (await db.select().from(betaMembers)).map(this.m);
  }
  async addFeedback(fb: NewFeedback) {
    await this.ensure();
    const [row] = await db.insert(feedback).values({ userId: fb.userId, email: fb.email, message: fb.message, page: fb.page ?? null, screenshot: fb.screenshot ?? null, userAgent: fb.userAgent ?? null }).returning();
    return row;
  }
  async feedbackList(limit = 500) {
    await this.ensure();
    return db.select().from(feedback).orderBy(desc(feedback.createdAt)).limit(limit);
  }
  async feedbackById(id: number) {
    await this.ensure();
    const rows = await db.select().from(feedback).where(eq(feedback.id, id)).limit(1);
    return rows[0] ?? null;
  }
  async forgetUser(userId: number) {
    await this.ensure();
    await db.delete(betaMembers).where(eq(betaMembers.userId, userId));
    await db.update(feedback).set({ userId: null, email: null }).where(eq(feedback.userId, userId));
  }
}

export const betaStore: BetaStore = process.env.DATABASE_URL ? new PgBetaStore() : new FileBetaStore();

// The beta flag is read on every authenticated request; cache it briefly.
const cache = new Map<number, { v: boolean; at: number }>();
export async function isBetaCached(userId: number): Promise<boolean> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  let v = false;
  try { v = !!(await betaStore.member(userId)); } catch (e) { console.error("[beta] lookup failed", e); return hit?.v ?? false; }
  cache.set(userId, { v, at: Date.now() });
  return v;
}
export function forgetBeta(userId: number) { cache.delete(userId); }
