import fs from "node:fs";
import path from "node:path";
import { sql, eq, and } from "drizzle-orm";
import { db } from "../../core/db";
import { purchases, type Purchase } from "@shared/schema";
import type { ProductId } from "@shared/tiers";

/**
 * One-time purchases (LUT packs, Founder lifetime).
 *
 * With DATABASE_URL: the `purchases` table (shared/schema.ts), created here if
 * `npm run db:push` hasn't run yet. Without a database: data/commerce.json next
 * to the other local stores. Both are idempotent on the Stripe session id.
 */

export interface NewPurchase {
  userId: number;
  product: ProductId;
  stripeSessionId: string;
  stripePaymentIntentId?: string | null;
  amountTotal?: number | null;
  currency?: string | null;
  email?: string | null;
}

export interface PurchaseStore {
  /** "created", or "duplicate" when this Stripe session was already recorded. */
  record(p: NewPurchase): Promise<"created" | "duplicate">;
  forUser(userId: number): Promise<Purchase[]>;
  /** Completed Founder lifetime purchases, for the 250 cap. */
  countLifetime(): Promise<number>;
  hasLifetime(userId: number): Promise<boolean>;
  all(): Promise<Purchase[]>;
  /**
   * Account deletion: keep the order (accounting, and the lifetime count) but
   * cut it from the person. The user id is negated so it can never match a
   * future account, and the email is removed.
   */
  detachUser(userId: number): Promise<void>;
}

const LIFETIME: ProductId = "pro_lifetime";

class FilePurchaseStore implements PurchaseStore {
  private file: string;
  private rows: (Omit<Purchase, "createdAt"> & { createdAt: string })[] = [];

  constructor() {
    const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
    this.file = path.join(dir, "commerce.json");
    try {
      if (fs.existsSync(this.file)) this.rows = JSON.parse(fs.readFileSync(this.file, "utf8")).purchases ?? [];
    } catch (error) {
      console.error("[commerce] load failed, starting empty:", error);
    }
  }

  private flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + ".tmp", JSON.stringify({ purchases: this.rows }), "utf8");
    fs.renameSync(this.file + ".tmp", this.file);
  }

  private out = (r: (typeof this.rows)[number]): Purchase => ({ ...r, createdAt: new Date(r.createdAt) });

  async record(p: NewPurchase) {
    if (this.rows.some(r => r.stripeSessionId === p.stripeSessionId)) return "duplicate" as const;
    const id = this.rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    this.rows.push({
      id, userId: p.userId, product: p.product, stripeSessionId: p.stripeSessionId,
      stripePaymentIntentId: p.stripePaymentIntentId ?? null, amountTotal: p.amountTotal ?? null,
      currency: p.currency ?? null, email: p.email ?? null, status: "completed", createdAt: new Date().toISOString(),
    });
    this.flush();
    return "created" as const;
  }
  async forUser(userId: number) { return this.rows.filter(r => r.userId === userId && r.status === "completed").map(this.out); }
  async countLifetime() { return this.rows.filter(r => r.product === LIFETIME && r.status === "completed").length; }
  async hasLifetime(userId: number) { return this.rows.some(r => r.userId === userId && r.product === LIFETIME && r.status === "completed"); }
  async all() { return this.rows.map(this.out); }
  async detachUser(userId: number) {
    let changed = false;
    for (const r of this.rows) if (r.userId === userId) { r.userId = -Math.abs(userId); r.email = null; changed = true; }
    if (changed) this.flush();
  }
}

class PgPurchaseStore implements PurchaseStore {
  private ready: Promise<void> | null = null;

  /** Same table as shared/schema.ts; IF NOT EXISTS keeps this a no-op after db:push. */
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS purchases (
        id serial PRIMARY KEY, user_id integer NOT NULL, product text NOT NULL,
        stripe_session_id text NOT NULL UNIQUE, stripe_payment_intent_id text,
        amount_total integer, currency text, email text,
        status text NOT NULL DEFAULT 'completed', created_at timestamp NOT NULL DEFAULT now())`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS purchases_user_idx ON purchases (user_id)`);
    })().catch((e) => { this.ready = null; throw e; }));
  }

  async record(p: NewPurchase) {
    await this.ensure();
    const rows = await db.insert(purchases).values({
      userId: p.userId, product: p.product, stripeSessionId: p.stripeSessionId,
      stripePaymentIntentId: p.stripePaymentIntentId ?? null, amountTotal: p.amountTotal ?? null,
      currency: p.currency ?? null, email: p.email ?? null,
    }).onConflictDoNothing({ target: purchases.stripeSessionId }).returning({ id: purchases.id });
    return rows.length ? ("created" as const) : ("duplicate" as const);
  }
  async forUser(userId: number) {
    await this.ensure();
    return db.select().from(purchases).where(and(eq(purchases.userId, userId), eq(purchases.status, "completed")));
  }
  async countLifetime() {
    await this.ensure();
    const r = await db.execute(sql`SELECT count(*)::int AS n FROM purchases WHERE product = ${LIFETIME} AND status = 'completed'`);
    const rows = ((r as unknown as { rows?: unknown[] }).rows ?? (r as unknown as unknown[])) as { n: number }[];
    return Number(rows[0]?.n ?? 0);
  }
  async hasLifetime(userId: number) {
    await this.ensure();
    const rows = await db.select({ id: purchases.id }).from(purchases)
      .where(and(eq(purchases.userId, userId), eq(purchases.product, LIFETIME), eq(purchases.status, "completed"))).limit(1);
    return rows.length > 0;
  }
  async detachUser(userId: number) {
    await this.ensure();
    await db.update(purchases).set({ userId: -Math.abs(userId), email: null }).where(eq(purchases.userId, userId));
  }
  async all() {
    await this.ensure();
    return db.select().from(purchases).orderBy(purchases.createdAt);
  }
}

export const purchaseStore: PurchaseStore = process.env.DATABASE_URL ? new PgPurchaseStore() : new FilePurchaseStore();

// Lifetime lookups happen on every authenticated request, so cache them briefly.
// A purchase recorded by this process clears the user's entry at once.
const lifetimeCache = new Map<number, { v: boolean; at: number }>();
const TTL = 30_000;
export async function hasLifetimeCached(userId: number): Promise<boolean> {
  const hit = lifetimeCache.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  let v = false;
  try { v = await purchaseStore.hasLifetime(userId); } catch (e) { console.error("[commerce] lifetime lookup failed", e); return hit?.v ?? false; }
  lifetimeCache.set(userId, { v, at: Date.now() });
  return v;
}
export function forgetLifetime(userId: number) { lifetimeCache.delete(userId); }
