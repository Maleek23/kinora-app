// Reference: blueprint:javascript_auth_all_persistance
import fs from "node:fs";
import path from "node:path";
import { type User, type InsertUser, type SavedPreset, type InsertPreset, type PasswordResetToken, type InsertPasswordResetToken, type LookRow, type LookPrefsRow } from "@shared/schema";
import session from "express-session";
import createMemoryStore from "memorystore";
import connectPgSimple from "connect-pg-simple";
import { db } from "./db";
import { users, presets, passwordResetTokens, looks, lookPrefs } from "@shared/schema";
import { eq, and, desc, sql, gt, isNull } from "drizzle-orm";

const MemoryStore = createMemoryStore(session);
const PgSession = connectPgSimple(session);

// File-backed persistence for the memory store: without this, every restart
// wipes accounts, presets and usage counters.
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "storage.json");

const dateReplacer = (_key: string, value: unknown) =>
  value instanceof Date ? { $date: value.toISOString() } : value;

const dateReviver = (_key: string, value: unknown) => {
  if (value && typeof value === "object" && typeof (value as { $date?: unknown }).$date === "string") {
    return new Date((value as { $date: string }).$date);
  }
  return value;
};

/** A saved look as the server keeps it: the exact .kinora text plus sync metadata. */
export interface StoredLook {
  userId: number;
  localId: string;
  name: string;
  category: string | null;
  origin: string | null;
  file: string;
  thumb: string | null;
  refThumbs: string[] | null;
  contentHash: string;
  version: number;
  /** The device's clock when it last changed the look (last writer wins). */
  clientUpdatedAt: Date;
  createdAt: Date;
  /** The server's clock when the row last changed (the sync cursor). */
  updatedAt: Date;
  deletedAt: Date | null;
}

/** Account-level look preferences. */
export interface StoredLookPrefs {
  userId: number;
  hidden: string[];
  favs: string[];
  categories: string[];
  updatedAt: Date;
}

const storedLook = (r: LookRow): StoredLook => ({
  userId: r.userId,
  localId: r.localId,
  name: r.name,
  category: r.category ?? null,
  origin: r.origin ?? null,
  file: r.file,
  thumb: r.thumb ?? null,
  refThumbs: r.refThumbs ?? null,
  contentHash: r.contentHash,
  version: r.version,
  clientUpdatedAt: r.clientUpdatedAt,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  deletedAt: r.deletedAt ?? null,
});

const storedPrefs = (r: LookPrefsRow): StoredLookPrefs => ({
  userId: r.userId,
  hidden: r.hidden ?? [],
  favs: r.favs ?? [],
  categories: r.categories ?? [],
  updatedAt: r.updatedAt,
});

export interface IStorage {
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  /** Case-insensitive: one account per mailbox, whatever capitals were typed. */
  getUserByEmail(email: string): Promise<User | undefined>;
  /** Delete the account, its saved LUTs and reset tokens (account deletion). */
  deleteUser(userId: number): Promise<void>;
  /** Founder overview: accounts by stored tier, how many have a subscription, and how many joined since a date. */
  userSummary(since: Date): Promise<UserSummary>;
  /** Every account, newest first (founder admin only). */
  listUsers(): Promise<User[]>;
  getUserByStripeCustomerId(customerId: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUserTier(userId: number, tier: string, expiresAt: Date | null): Promise<User | undefined>;
  updateUserStripeInfo(userId: number, customerId: string, subscriptionId: string): Promise<User | undefined>;
  updateUserProfile(userId: number, updates: Partial<Pick<User, 'username' | 'occupation' | 'company' | 'yearsExperience' | 'avatarUrl' | 'bannerUrl' | 'bio' | 'website' | 'twitter' | 'instagram' | 'linkedin'>>): Promise<User | undefined>;
  updateUserPassword(userId: number, hashedPassword: string): Promise<void>;
  incrementConversions(userId: number): Promise<void>;
  incrementPreviews(userId: number): Promise<void>;
  resetMonthlyLimits(userId: number): Promise<void>;
  
  // Preset methods
  getUserPresets(userId: number): Promise<SavedPreset[]>;
  getUserPresetCount(userId: number): Promise<number>;
  getPreset(presetId: number, userId: number): Promise<SavedPreset | null>;
  createPreset(preset: InsertPreset): Promise<SavedPreset>;
  updatePresetFolder(presetId: number, userId: number, folder: string | null): Promise<SavedPreset | null>;
  deletePreset(presetId: number, userId: number): Promise<boolean>;

  // Look methods (account sync)
  listLooks(userId: number, since?: Date): Promise<StoredLook[]>;
  /** Live looks only: tombstones do not count against the account limit. */
  countLooks(userId: number): Promise<number>;
  getLook(userId: number, localId: string): Promise<StoredLook | null>;
  upsertLook(look: StoredLook): Promise<StoredLook>;
  deleteLook(userId: number, localId: string, at: Date): Promise<StoredLook | null>;
  getLookPrefs(userId: number): Promise<StoredLookPrefs | null>;
  setLookPrefs(prefs: StoredLookPrefs): Promise<StoredLookPrefs>;
  
  // Password reset methods
  createPasswordResetToken(token: InsertPasswordResetToken): Promise<PasswordResetToken>;
  getPasswordResetToken(token: string): Promise<PasswordResetToken | null>;
  markResetTokenUsed(tokenId: number): Promise<void>;
  
  sessionStore: session.Store;
}

export interface UserSummary { total: number; byTier: Record<string, number>; subscribed: number; newSince: number }

export class MemStorage implements IStorage {
  private users: Map<number, User>;
  private presets: Map<number, SavedPreset>;
  private looks: Map<string, StoredLook>;
  private lookPrefs: Map<number, StoredLookPrefs>;
  private nextId: number;
  private nextPresetId: number;
  public sessionStore: session.Store;
  private ready = false;

  constructor() {
    this.users = this.trackedMap<User>();
    this.presets = this.trackedMap<SavedPreset>();
    this.looks = new Map();
    this.lookPrefs = new Map();
    this.nextId = 1;
    this.nextPresetId = 1;
    this.sessionStore = new MemoryStore({
      checkPeriod: 86400000, // 24 hours
    });
    this.load();
    this.ready = true;
  }

  /** A Map that persists the whole store whenever it changes. */
  private trackedMap<T>(): Map<number, T> {
    const map = new Map<number, T>();
    const set = map.set.bind(map);
    const remove = map.delete.bind(map);
    map.set = (key: number, value: T) => {
      const result = set(key, value);
      if (this.ready) this.flush();
      return result;
    };
    map.delete = (key: number) => {
      const result = remove(key);
      if (this.ready) this.flush();
      return result;
    };
    return map;
  }

  private load(): void {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"), dateReviver) as {
        users?: User[];
        presets?: SavedPreset[];
        looks?: StoredLook[];
        lookPrefs?: StoredLookPrefs[];
        nextId?: number;
        nextPresetId?: number;
      };
      for (const user of raw.users ?? []) this.users.set(user.id, user);
      for (const preset of raw.presets ?? []) this.presets.set(preset.id, preset);
      for (const look of raw.looks ?? []) this.looks.set(`${look.userId}:${look.localId}`, look);
      for (const prefs of raw.lookPrefs ?? []) this.lookPrefs.set(prefs.userId, prefs);
      this.nextId = raw.nextId ?? Math.max(0, ...(raw.users ?? []).map((u) => u.id)) + 1;
      this.nextPresetId = raw.nextPresetId ?? Math.max(0, ...(raw.presets ?? []).map((p) => p.id)) + 1;
      console.log(`[storage] loaded ${this.users.size} user(s), ${this.presets.size} preset(s), ${this.looks.size} look(s)`);
    } catch (error) {
      console.error("[storage] load failed, starting empty:", error);
    }
  }

  private flush(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const body = JSON.stringify(
        {
          users: [...this.users.values()],
          presets: [...this.presets.values()],
          looks: [...this.looks.values()],
          lookPrefs: [...this.lookPrefs.values()],
          nextId: this.nextId,
          nextPresetId: this.nextPresetId,
        },
        dateReplacer
      );
      const tmp = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmp, body, "utf8");
      fs.renameSync(tmp, DATA_FILE);
    } catch (error) {
      console.error("[storage] save failed:", error);
    }
  }

  async getUser(id: number): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(
      (user) => user.username === username,
    );
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const wanted = String(email ?? "").trim().toLowerCase();
    return Array.from(this.users.values()).find(
      (user) => user.email.trim().toLowerCase() === wanted,
    );
  }

  async userSummary(since: Date): Promise<UserSummary> {
    const byTier: Record<string, number> = {};
    let subscribed = 0, newSince = 0;
    for (const u of this.users.values()) {
      byTier[u.tier] = (byTier[u.tier] ?? 0) + 1;
      if (u.stripeSubscriptionId) subscribed++;
      if (u.createdAt && new Date(u.createdAt) >= since) newSince++;
    }
    return { total: this.users.size, byTier, subscribed, newSince };
  }

  async listUsers(): Promise<User[]> {
    return Array.from(this.users.values()).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }

  async deleteUser(userId: number): Promise<void> {
    for (const [id, p] of Array.from(this.presets.entries())) if (p.userId === userId) this.presets.delete(id);
    for (const [key, l] of Array.from(this.looks.entries())) if (l.userId === userId) this.looks.delete(key);
    this.lookPrefs.delete(userId);
    for (const [t, r] of Array.from(this.resetTokens.entries())) if (r.userId === userId) this.resetTokens.delete(t);
    this.users.delete(userId);
  }

  async getUserByStripeCustomerId(customerId: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(
      (user) => user.stripeCustomerId === customerId,
    );
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = this.nextId++;
    const now = new Date();
    const user: User = {
      ...insertUser,
      id,
      tier: insertUser.tier || "free",
      tierExpiresAt: null,
      username: insertUser.username || null,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      totalConversions: 0,
      conversionsThisMonth: 0,
      previewsToday: 0,
      lastResetDate: now,
      createdAt: now,
      avatarUrl: null,
      bannerUrl: null,
      bio: null,
      website: null,
      twitter: null,
      instagram: null,
      linkedin: null,
      occupation: null,
      company: null,
      yearsExperience: null,
    };
    this.users.set(id, user);
    return user;
  }

  async updateUserTier(userId: number, tier: string, expiresAt: Date | null): Promise<User | undefined> {
    const user = this.users.get(userId);
    if (!user) return undefined;
    
    user.tier = tier;
    user.tierExpiresAt = expiresAt;
    this.users.set(userId, user);
    return user;
  }

  async updateUserStripeInfo(userId: number, customerId: string, subscriptionId: string): Promise<User | undefined> {
    const user = this.users.get(userId);
    if (!user) return undefined;
    
    user.stripeCustomerId = customerId;
    user.stripeSubscriptionId = subscriptionId;
    this.users.set(userId, user);
    return user;
  }

  async updateUserProfile(userId: number, updates: Partial<Pick<User, 'username' | 'occupation' | 'company' | 'yearsExperience' | 'avatarUrl' | 'bannerUrl' | 'bio' | 'website' | 'twitter' | 'instagram' | 'linkedin'>>): Promise<User | undefined> {
    const user = this.users.get(userId);
    if (!user) return undefined;
    
    Object.assign(user, updates);
    this.users.set(userId, user);
    return user;
  }

  async incrementConversions(userId: number): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    
    user.totalConversions++;
    user.conversionsThisMonth++;
    this.users.set(userId, user);
  }

  async incrementPreviews(userId: number): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    
    user.previewsToday++;
    this.users.set(userId, user);
  }

  async resetMonthlyLimits(userId: number): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    
    user.conversionsThisMonth = 0;
    user.previewsToday = 0;
    user.lastResetDate = new Date();
    this.users.set(userId, user);
  }

  async getUserPresets(userId: number): Promise<SavedPreset[]> {
    return Array.from(this.presets.values())
      .filter(p => p.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async getUserPresetCount(userId: number): Promise<number> {
    return Array.from(this.presets.values()).filter(p => p.userId === userId).length;
  }

  async getPreset(presetId: number, userId: number): Promise<SavedPreset | null> {
    const preset = this.presets.get(presetId);
    if (!preset || preset.userId !== userId) return null;
    return preset;
  }

  async createPreset(preset: InsertPreset): Promise<SavedPreset> {
    const id = this.nextPresetId++;
    const newPreset: SavedPreset = {
      ...preset,
      id,
      description: preset.description || null,
      folder: preset.folder || null,
      isPublic: preset.isPublic || false,
      createdAt: new Date(),
    };
    this.presets.set(id, newPreset);
    return newPreset;
  }

  async updatePresetFolder(presetId: number, userId: number, folder: string | null): Promise<SavedPreset | null> {
    const preset = this.presets.get(presetId);
    if (!preset || preset.userId !== userId) return null;
    preset.folder = folder;
    this.presets.set(presetId, preset);
    return preset;
  }

  async deletePreset(presetId: number, userId: number): Promise<boolean> {
    const preset = this.presets.get(presetId);
    if (!preset || preset.userId !== userId) return false;
    this.presets.delete(presetId);
    return true;
  }

  // ---------------------------------------------------------------- looks

  async listLooks(userId: number, since?: Date): Promise<StoredLook[]> {
    return Array.from(this.looks.values())
      .filter(l => l.userId === userId && (!since || l.updatedAt.getTime() > since.getTime()))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async countLooks(userId: number): Promise<number> {
    return Array.from(this.looks.values()).filter(l => l.userId === userId && !l.deletedAt).length;
  }

  async getLook(userId: number, localId: string): Promise<StoredLook | null> {
    return this.looks.get(`${userId}:${localId}`) ?? null;
  }

  async upsertLook(look: StoredLook): Promise<StoredLook> {
    this.looks.set(`${look.userId}:${look.localId}`, look);
    this.flush();
    return look;
  }

  async deleteLook(userId: number, localId: string, at: Date): Promise<StoredLook | null> {
    const key = `${userId}:${localId}`;
    const look = this.looks.get(key);
    if (!look) return null;
    const next: StoredLook = { ...look, clientUpdatedAt: at, updatedAt: at, deletedAt: at };
    this.looks.set(key, next);
    this.flush();
    return next;
  }

  async getLookPrefs(userId: number): Promise<StoredLookPrefs | null> {
    return this.lookPrefs.get(userId) ?? null;
  }

  async setLookPrefs(prefs: StoredLookPrefs): Promise<StoredLookPrefs> {
    this.lookPrefs.set(prefs.userId, prefs);
    this.flush();
    return prefs;
  }

  async updateUserPassword(userId: number, hashedPassword: string): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.password = hashedPassword;
    this.users.set(userId, user);
  }

  // Reset tokens (already hashed by core/auth.ts) live in memory only: a restart
  // forgets them, which just means asking for a new link.
  private resetTokens = new Map<string, PasswordResetToken>();
  private nextTokenId = 1;

  async createPasswordResetToken(token: InsertPasswordResetToken): Promise<PasswordResetToken> {
    const row: PasswordResetToken = { id: this.nextTokenId++, userId: token.userId, token: token.token, expiresAt: token.expiresAt, used: token.used ?? false, createdAt: new Date() };
    this.resetTokens.set(row.token, row);
    return row;
  }

  async getPasswordResetToken(token: string): Promise<PasswordResetToken | null> {
    return this.resetTokens.get(token) ?? null;
  }

  async markResetTokenUsed(tokenId: number): Promise<void> {
    for (const r of Array.from(this.resetTokens.values())) if (r.id === tokenId) r.used = true;
  }
}

// PostgreSQL Storage Implementation
export class PostgresStorage implements IStorage {
  public sessionStore: session.Store;

  constructor() {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is required for PostgreSQL storage");
    }
    
    this.sessionStore = new PgSession({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true,
    });
  }

  /**
   * Create the look tables on first use when a deployment hasn't run
   * `npm run db:push`. Same names and columns as shared/schema.ts.
   */
  private looksReady: Promise<void> | null = null;
  private ensureLooks(): Promise<void> {
    if (!this.looksReady) {
      this.looksReady = (async () => {
        await db.execute(sql`CREATE TABLE IF NOT EXISTS looks (
          id serial PRIMARY KEY,
          user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          local_id text NOT NULL,
          name text NOT NULL,
          category text,
          origin text,
          file text NOT NULL,
          thumb text,
          ref_thumbs jsonb,
          content_hash text NOT NULL,
          version integer NOT NULL DEFAULT 1,
          client_updated_at timestamptz NOT NULL,
          created_at timestamptz NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now(),
          deleted_at timestamptz
        )`);
        await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS looks_user_local_idx ON looks (user_id, local_id)`);
        await db.execute(sql`CREATE INDEX IF NOT EXISTS looks_user_updated_idx ON looks (user_id, updated_at)`);
        await db.execute(sql`CREATE TABLE IF NOT EXISTS look_prefs (
          user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          hidden jsonb NOT NULL,
          favs jsonb NOT NULL,
          categories jsonb NOT NULL,
          updated_at timestamptz NOT NULL
        )`);
      })().catch((err) => { this.looksReady = null; throw err; });
    }
    return this.looksReady;
  }

  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const wanted = String(email ?? "").trim().toLowerCase();
    // lower() on both sides: older rows may have been stored with capitals.
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${wanted}`).limit(1);
    return user;
  }

  async userSummary(since: Date): Promise<UserSummary> {
    const rows = await db.select({ tier: users.tier, n: sql<number>`count(*)::int` }).from(users).groupBy(users.tier);
    const [agg] = await db.select({
      total: sql<number>`count(*)::int`,
      subscribed: sql<number>`count(${users.stripeSubscriptionId})::int`,
      newSince: sql<number>`count(*) filter (where ${users.createdAt} >= ${since})::int`,
    }).from(users);
    return { total: agg?.total ?? 0, byTier: Object.fromEntries(rows.map(r => [r.tier, r.n])), subscribed: agg?.subscribed ?? 0, newSince: agg?.newSince ?? 0 };
  }

  async listUsers(): Promise<User[]> {
    return db.select().from(users).orderBy(desc(users.createdAt));
  }

  async deleteUser(userId: number): Promise<void> {
    await this.ensureLooks();
    await db.delete(looks).where(eq(looks.userId, userId));
    await db.delete(lookPrefs).where(eq(lookPrefs.userId, userId));
    await db.delete(presets).where(eq(presets.userId, userId));
    await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
  }

  async getUserByStripeCustomerId(customerId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.stripeCustomerId, customerId));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUserTier(userId: number, tier: string, expiresAt: Date | null): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({ tier, tierExpiresAt: expiresAt })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateUserStripeInfo(userId: number, customerId: string, subscriptionId: string): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({ stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId })
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async updateUserProfile(userId: number, updates: Partial<Pick<User, 'username' | 'occupation' | 'company' | 'yearsExperience' | 'avatarUrl' | 'bannerUrl' | 'bio' | 'website' | 'twitter' | 'instagram' | 'linkedin'>>): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  async incrementConversions(userId: number): Promise<void> {
    const user = await this.getUser(userId);
    if (!user) return;
    
    await db
      .update(users)
      .set({ 
        totalConversions: (user.totalConversions || 0) + 1,
        conversionsThisMonth: (user.conversionsThisMonth || 0) + 1 
      })
      .where(eq(users.id, userId));
  }

  async incrementPreviews(userId: number): Promise<void> {
    const user = await this.getUser(userId);
    if (!user) return;
    
    await db
      .update(users)
      .set({ previewsToday: (user.previewsToday || 0) + 1 })
      .where(eq(users.id, userId));
  }

  async resetMonthlyLimits(userId: number): Promise<void> {
    await db
      .update(users)
      .set({ 
        conversionsThisMonth: 0, 
        previewsToday: 0, 
        lastResetDate: new Date() 
      })
      .where(eq(users.id, userId));
  }

  async getUserPresets(userId: number): Promise<SavedPreset[]> {
    return await db
      .select()
      .from(presets)
      .where(eq(presets.userId, userId))
      .orderBy(desc(presets.createdAt));
  }

  async getUserPresetCount(userId: number): Promise<number> {
    const result = await db
      .select()
      .from(presets)
      .where(eq(presets.userId, userId));
    return result.length;
  }

  async getPreset(presetId: number, userId: number): Promise<SavedPreset | null> {
    const [preset] = await db
      .select()
      .from(presets)
      .where(and(eq(presets.id, presetId), eq(presets.userId, userId)));
    return preset || null;
  }

  async createPreset(preset: InsertPreset): Promise<SavedPreset> {
    const [newPreset] = await db.insert(presets).values(preset).returning();
    return newPreset;
  }

  async updatePresetFolder(presetId: number, userId: number, folder: string | null): Promise<SavedPreset | null> {
    const [updated] = await db
      .update(presets)
      .set({ folder })
      .where(and(eq(presets.id, presetId), eq(presets.userId, userId)))
      .returning();
    return updated || null;
  }

  async deletePreset(presetId: number, userId: number): Promise<boolean> {
    const result = await db
      .delete(presets)
      .where(and(eq(presets.id, presetId), eq(presets.userId, userId)))
      .returning();
    return result.length > 0;
  }

  // ---------------------------------------------------------------- looks

  async listLooks(userId: number, since?: Date): Promise<StoredLook[]> {
    await this.ensureLooks();
    const where = since
      ? and(eq(looks.userId, userId), gt(looks.updatedAt, since))
      : eq(looks.userId, userId);
    const rows = await db.select().from(looks).where(where).orderBy(desc(looks.updatedAt));
    return rows.map(storedLook);
  }

  async countLooks(userId: number): Promise<number> {
    await this.ensureLooks();
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(looks)
      .where(and(eq(looks.userId, userId), isNull(looks.deletedAt)));
    return row?.n ?? 0;
  }

  async getLook(userId: number, localId: string): Promise<StoredLook | null> {
    await this.ensureLooks();
    const [row] = await db
      .select()
      .from(looks)
      .where(and(eq(looks.userId, userId), eq(looks.localId, localId)));
    return row ? storedLook(row) : null;
  }

  async upsertLook(look: StoredLook): Promise<StoredLook> {
    await this.ensureLooks();
    const values = {
      userId: look.userId,
      localId: look.localId,
      name: look.name,
      category: look.category,
      origin: look.origin,
      file: look.file,
      thumb: look.thumb,
      refThumbs: look.refThumbs,
      contentHash: look.contentHash,
      version: look.version,
      clientUpdatedAt: look.clientUpdatedAt,
      createdAt: look.createdAt,
      updatedAt: look.updatedAt,
      deletedAt: look.deletedAt,
    };
    const [row] = await db
      .insert(looks)
      .values(values)
      .onConflictDoUpdate({
        target: [looks.userId, looks.localId],
        set: {
          name: values.name,
          category: values.category,
          origin: values.origin,
          file: values.file,
          thumb: values.thumb,
          refThumbs: values.refThumbs,
          contentHash: values.contentHash,
          version: values.version,
          clientUpdatedAt: values.clientUpdatedAt,
          createdAt: values.createdAt,
          updatedAt: values.updatedAt,
          deletedAt: values.deletedAt,
        },
      })
      .returning();
    return storedLook(row!);
  }

  async deleteLook(userId: number, localId: string, at: Date): Promise<StoredLook | null> {
    await this.ensureLooks();
    const [row] = await db
      .update(looks)
      .set({ clientUpdatedAt: at, updatedAt: at, deletedAt: at })
      .where(and(eq(looks.userId, userId), eq(looks.localId, localId)))
      .returning();
    return row ? storedLook(row) : null;
  }

  async getLookPrefs(userId: number): Promise<StoredLookPrefs | null> {
    await this.ensureLooks();
    const [row] = await db.select().from(lookPrefs).where(eq(lookPrefs.userId, userId));
    return row ? storedPrefs(row) : null;
  }

  async setLookPrefs(prefs: StoredLookPrefs): Promise<StoredLookPrefs> {
    await this.ensureLooks();
    const [row] = await db
      .insert(lookPrefs)
      .values({ userId: prefs.userId, hidden: prefs.hidden, favs: prefs.favs, categories: prefs.categories, updatedAt: prefs.updatedAt })
      .onConflictDoUpdate({
        target: lookPrefs.userId,
        set: { hidden: prefs.hidden, favs: prefs.favs, categories: prefs.categories, updatedAt: prefs.updatedAt },
      })
      .returning();
    return storedPrefs(row!);
  }

  async updateUserPassword(userId: number, hashedPassword: string): Promise<void> {
    await db
      .update(users)
      .set({ password: hashedPassword })
      .where(eq(users.id, userId));
  }

  async createPasswordResetToken(token: InsertPasswordResetToken): Promise<PasswordResetToken> {
    const [newToken] = await db.insert(passwordResetTokens).values(token).returning();
    return newToken;
  }

  async getPasswordResetToken(token: string): Promise<PasswordResetToken | null> {
    const [resetToken] = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.token, token));
    return resetToken || null;
  }

  async markResetTokenUsed(tokenId: number): Promise<void> {
    await db
      .update(passwordResetTokens)
      .set({ used: true })
      .where(eq(passwordResetTokens.id, tokenId));
  }
}

// Use PostgreSQL storage if DATABASE_URL is available, otherwise use in-memory
export const storage = process.env.DATABASE_URL 
  ? new PostgresStorage() 
  : new MemStorage();
