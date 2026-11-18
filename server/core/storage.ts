// Reference: blueprint:javascript_auth_all_persistance
import fs from "node:fs";
import path from "node:path";
import { type User, type InsertUser, type SavedPreset, type InsertPreset, type PasswordResetToken, type InsertPasswordResetToken } from "@shared/schema";
import session from "express-session";
import createMemoryStore from "memorystore";
import connectPgSimple from "connect-pg-simple";
import { db } from "./db";
import { users, presets, passwordResetTokens } from "@shared/schema";
import { eq, and, desc, sql } from "drizzle-orm";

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
  private nextId: number;
  private nextPresetId: number;
  public sessionStore: session.Store;
  private ready = false;

  constructor() {
    this.users = this.trackedMap<User>();
    this.presets = this.trackedMap<SavedPreset>();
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
        nextId?: number;
        nextPresetId?: number;
      };
      for (const user of raw.users ?? []) this.users.set(user.id, user);
      for (const preset of raw.presets ?? []) this.presets.set(preset.id, preset);
      this.nextId = raw.nextId ?? Math.max(0, ...(raw.users ?? []).map((u) => u.id)) + 1;
      this.nextPresetId = raw.nextPresetId ?? Math.max(0, ...(raw.presets ?? []).map((p) => p.id)) + 1;
      console.log(`[storage] loaded ${this.users.size} user(s), ${this.presets.size} preset(s)`);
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
