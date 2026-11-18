import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { JsonFile } from "../../core/jsonFile";

/**
 * Community data: public profiles (handle and display name; phone and email
 * stay private), posts (an edit someone chose to share, with its look), likes,
 * reports, blocks. Postgres when DATABASE_URL is set (tables created here),
 * else a JSON file (development and tests).
 */

export interface Profile {
  userId: number;
  handle: string;
  displayName: string | null;
  /** Private: only the person and admins see it. */
  phone: string | null;
  location: string | null;
  tiktok: string | null;
  guidelinesAt: number | null;
  banned: boolean;
  createdAt: number;
}

export type PostStatus = "live" | "hidden" | "removed";
export interface Post {
  id: string;
  userId: number;
  caption: string;
  look: string | null;
  lookName: string | null;
  recipe: string | null;
  afterKey: string;
  beforeKey: string | null;
  width: number;
  height: number;
  createdAt: number;
  status: PostStatus;
  likes: number;
  reports: number;
}

export interface Report { postId: string; reporterId: number; reason: string; createdAt: number; open: boolean }

export interface FeedQuery { sort: "new" | "top"; before?: number; limit: number; authorId?: number; hideAuthors?: number[]; includeHidden?: boolean; sinceDays?: number }

export interface CommunityStore {
  profileByUser(userId: number): Promise<Profile | null>;
  profileByHandle(handle: string): Promise<Profile | null>;
  saveProfile(p: Profile): Promise<void>;
  createPost(p: Omit<Post, "id" | "createdAt" | "status" | "likes" | "reports">): Promise<Post>;
  getPost(id: string): Promise<Post | null>;
  feed(q: FeedQuery): Promise<Post[]>;
  setStatus(id: string, status: PostStatus): Promise<void>;
  deletePost(id: string): Promise<void>;
  toggleLike(postId: string, userId: number): Promise<{ liked: boolean; likes: number }>;
  likedBy(userId: number, postIds: string[]): Promise<Set<string>>;
  report(r: Omit<Report, "createdAt" | "open">): Promise<{ count: number; duplicate: boolean }>;
  openReports(): Promise<{ post: Post; reports: Report[] }[]>;
  resolveReports(postId: string): Promise<void>;
  block(blockerId: number, blockedId: number, on: boolean): Promise<void>;
  blockedBy(blockerId: number): Promise<number[]>;
  postCount(userId: number): Promise<number>;
  /** Account deletion: the profile, posts (returns their media keys), likes, reports and blocks. */
  detachUser(userId: number): Promise<string[]>;
  /** Users with these handles' display info, for the feed. */
  profilesFor(userIds: number[]): Promise<Map<number, Profile>>;
}

export const newPostId = () => randomBytes(9).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x");

// ---------------------------------------------------------------- file store

type FileShape = { profiles: Profile[]; posts: Post[]; likes: [string, number][]; reports: Report[]; blocks: [number, number][] };

class FileCommunity implements CommunityStore {
  private f = new JsonFile<FileShape>("community.json", () => ({ profiles: [], posts: [], likes: [], reports: [], blocks: [] }));
  private get d() { return this.f.data; }
  async profileByUser(userId: number) { return this.d.profiles.find((p) => p.userId === userId) ?? null; }
  async profileByHandle(handle: string) { return this.d.profiles.find((p) => p.handle === handle.toLowerCase()) ?? null; }
  async saveProfile(p: Profile) { const i = this.d.profiles.findIndex((x) => x.userId === p.userId); if (i >= 0) this.d.profiles[i] = p; else this.d.profiles.push(p); this.f.save(); }
  async createPost(p: Omit<Post, "id" | "createdAt" | "status" | "likes" | "reports">) { const post: Post = { ...p, id: newPostId(), createdAt: Date.now(), status: "live", likes: 0, reports: 0 }; this.d.posts.push(post); this.f.save(); return post; }
  async getPost(id: string) { return this.d.posts.find((p) => p.id === id) ?? null; }
  async feed(q: FeedQuery) {
    const hide = new Set(q.hideAuthors ?? []);
    const since = q.sinceDays ? Date.now() - q.sinceDays * 86400000 : 0;
    let list = this.d.posts.filter((p) => (q.includeHidden ? p.status !== "removed" : p.status === "live") && !hide.has(p.userId) && (q.authorId === undefined || p.userId === q.authorId) && p.createdAt >= since);
    if (q.before) list = list.filter((p) => p.createdAt < q.before!);
    list.sort((a, b) => (q.sort === "top" ? b.likes - a.likes || b.createdAt - a.createdAt : b.createdAt - a.createdAt));
    return list.slice(0, q.limit);
  }
  async setStatus(id: string, status: PostStatus) { const p = this.d.posts.find((x) => x.id === id); if (p) { p.status = status; this.f.save(); } }
  async deletePost(id: string) { this.d.posts = this.d.posts.filter((p) => p.id !== id); this.d.likes = this.d.likes.filter(([pid]) => pid !== id); this.d.reports = this.d.reports.filter((r) => r.postId !== id); this.f.save(); }
  async toggleLike(postId: string, userId: number) {
    const i = this.d.likes.findIndex(([p, u]) => p === postId && u === userId);
    const post = this.d.posts.find((p) => p.id === postId);
    if (i >= 0) this.d.likes.splice(i, 1); else this.d.likes.push([postId, userId]);
    const likes = this.d.likes.filter(([p]) => p === postId).length;
    if (post) post.likes = likes;
    this.f.save();
    return { liked: i < 0, likes };
  }
  async likedBy(userId: number, postIds: string[]) { const want = new Set(postIds); return new Set(this.d.likes.filter(([p, u]) => u === userId && want.has(p)).map(([p]) => p)); }
  async report(r: Omit<Report, "createdAt" | "open">) {
    const dup = this.d.reports.some((x) => x.postId === r.postId && x.reporterId === r.reporterId);
    if (!dup) this.d.reports.push({ ...r, createdAt: Date.now(), open: true });
    const count = new Set(this.d.reports.filter((x) => x.postId === r.postId && x.open).map((x) => x.reporterId)).size;
    const post = this.d.posts.find((p) => p.id === r.postId); if (post) post.reports = count;
    this.f.save();
    return { count, duplicate: dup };
  }
  async openReports() {
    const ids = [...new Set(this.d.reports.filter((r) => r.open).map((r) => r.postId))];
    return ids.map((id) => ({ post: this.d.posts.find((p) => p.id === id)!, reports: this.d.reports.filter((r) => r.postId === id && r.open) })).filter((x) => x.post);
  }
  async resolveReports(postId: string) { for (const r of this.d.reports) if (r.postId === postId) r.open = false; const p = this.d.posts.find((x) => x.id === postId); if (p) p.reports = 0; this.f.save(); }
  async block(a: number, b: number, on: boolean) { this.d.blocks = this.d.blocks.filter(([x, y]) => !(x === a && y === b)); if (on) this.d.blocks.push([a, b]); this.f.save(); }
  async blockedBy(a: number) { return this.d.blocks.filter(([x]) => x === a).map(([, y]) => y); }
  async postCount(userId: number) { return this.d.posts.filter((p) => p.userId === userId && p.status === "live").length; }
  async detachUser(userId: number) {
    const mine = this.d.posts.filter((p) => p.userId === userId);
    const keys = mine.flatMap((p) => [p.afterKey, p.beforeKey].filter(Boolean) as string[]);
    const ids = new Set(mine.map((p) => p.id));
    this.d.posts = this.d.posts.filter((p) => !ids.has(p.id));
    this.d.likes = this.d.likes.filter(([p, u]) => u !== userId && !ids.has(p));
    this.d.reports = this.d.reports.filter((r) => r.reporterId !== userId && !ids.has(r.postId));
    this.d.blocks = this.d.blocks.filter(([a, b]) => a !== userId && b !== userId);
    this.d.profiles = this.d.profiles.filter((p) => p.userId !== userId);
    for (const p of this.d.posts) p.likes = this.d.likes.filter(([pid]) => pid === p.id).length;
    this.f.save(true);
    return keys;
  }
  async profilesFor(userIds: number[]) { const want = new Set(userIds); return new Map(this.d.profiles.filter((p) => want.has(p.userId)).map((p) => [p.userId, p])); }
}

// ---------------------------------------------------------------- Postgres store

const list = (xs: (string | number)[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
const rowsOf = (res: unknown) => ((res as { rows?: Record<string, unknown>[] }).rows ?? (res as Record<string, unknown>[]));
const toProfile = (x: Record<string, unknown>): Profile => ({
  userId: Number(x.user_id), handle: String(x.handle), displayName: (x.display_name as string) ?? null, phone: (x.phone as string) ?? null,
  location: (x.location as string) ?? null, tiktok: (x.tiktok as string) ?? null, guidelinesAt: x.guidelines_at == null ? null : Number(x.guidelines_at),
  banned: !!x.banned, createdAt: Number(x.created_at),
});
const toPost = (x: Record<string, unknown>): Post => ({
  id: String(x.id), userId: Number(x.user_id), caption: String(x.caption ?? ""), look: (x.look as string) ?? null, lookName: (x.look_name as string) ?? null,
  recipe: (x.recipe as string) ?? null, afterKey: String(x.after_key), beforeKey: (x.before_key as string) ?? null, width: Number(x.width), height: Number(x.height),
  createdAt: Number(x.created_at), status: String(x.status) as PostStatus, likes: Number(x.likes), reports: Number(x.reports),
});

class DbCommunity implements CommunityStore {
  private ready: Promise<void> | null = null;
  private ensure() {
    return (this.ready ??= (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS community_profiles (user_id integer PRIMARY KEY, handle text NOT NULL UNIQUE, display_name text, phone text, location text, tiktok text, guidelines_at bigint, banned boolean NOT NULL DEFAULT false, created_at bigint NOT NULL)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS community_posts (id text PRIMARY KEY, user_id integer NOT NULL, caption text NOT NULL DEFAULT '', look text, look_name text, recipe text, after_key text NOT NULL, before_key text, width integer NOT NULL, height integer NOT NULL, created_at bigint NOT NULL, status text NOT NULL DEFAULT 'live', likes integer NOT NULL DEFAULT 0, reports integer NOT NULL DEFAULT 0)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS community_posts_feed ON community_posts (status, created_at DESC)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS community_likes (post_id text NOT NULL, user_id integer NOT NULL, PRIMARY KEY (post_id, user_id))`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS community_reports (post_id text NOT NULL, reporter_id integer NOT NULL, reason text NOT NULL, created_at bigint NOT NULL, open boolean NOT NULL DEFAULT true, PRIMARY KEY (post_id, reporter_id))`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS community_blocks (blocker_id integer NOT NULL, blocked_id integer NOT NULL, PRIMARY KEY (blocker_id, blocked_id))`);
    })());
  }
  async profileByUser(userId: number) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM community_profiles WHERE user_id = ${userId}`)); return r[0] ? toProfile(r[0]) : null; }
  async profileByHandle(handle: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM community_profiles WHERE handle = ${handle.toLowerCase()}`)); return r[0] ? toProfile(r[0]) : null; }
  async saveProfile(p: Profile) {
    await this.ensure();
    await db.execute(sql`INSERT INTO community_profiles (user_id, handle, display_name, phone, location, tiktok, guidelines_at, banned, created_at)
      VALUES (${p.userId}, ${p.handle}, ${p.displayName}, ${p.phone}, ${p.location}, ${p.tiktok}, ${p.guidelinesAt}, ${p.banned}, ${p.createdAt})
      ON CONFLICT (user_id) DO UPDATE SET handle = EXCLUDED.handle, display_name = EXCLUDED.display_name, phone = EXCLUDED.phone, location = EXCLUDED.location, tiktok = EXCLUDED.tiktok, guidelines_at = EXCLUDED.guidelines_at, banned = EXCLUDED.banned`);
  }
  async createPost(p: Omit<Post, "id" | "createdAt" | "status" | "likes" | "reports">) {
    await this.ensure();
    const post: Post = { ...p, id: newPostId(), createdAt: Date.now(), status: "live", likes: 0, reports: 0 };
    await db.execute(sql`INSERT INTO community_posts (id, user_id, caption, look, look_name, recipe, after_key, before_key, width, height, created_at)
      VALUES (${post.id}, ${post.userId}, ${post.caption}, ${post.look}, ${post.lookName}, ${post.recipe}, ${post.afterKey}, ${post.beforeKey}, ${post.width}, ${post.height}, ${post.createdAt})`);
    return post;
  }
  async getPost(id: string) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT * FROM community_posts WHERE id = ${id}`)); return r[0] ? toPost(r[0]) : null; }
  async feed(q: FeedQuery) {
    await this.ensure();
    const hide = q.hideAuthors?.length ? q.hideAuthors : [-1];
    const since = q.sinceDays ? Date.now() - q.sinceDays * 86400000 : 0;
    const before = q.before ?? Number.MAX_SAFE_INTEGER;
    const statusOk = q.includeHidden ? sql`status <> 'removed'` : sql`status = 'live'`;
    const author = q.authorId === undefined ? sql`TRUE` : sql`user_id = ${q.authorId}`;
    const order = q.sort === "top" ? sql`likes DESC, created_at DESC` : sql`created_at DESC`;
    const r = rowsOf(await db.execute(sql`SELECT * FROM community_posts WHERE ${statusOk} AND ${author} AND user_id NOT IN (${list(hide)}) AND created_at >= ${since} AND created_at < ${before} ORDER BY ${order} LIMIT ${q.limit}`));
    return r.map(toPost);
  }
  async setStatus(id: string, status: PostStatus) { await this.ensure(); await db.execute(sql`UPDATE community_posts SET status = ${status} WHERE id = ${id}`); }
  async deletePost(id: string) { await this.ensure(); await db.execute(sql`DELETE FROM community_likes WHERE post_id = ${id}`); await db.execute(sql`DELETE FROM community_reports WHERE post_id = ${id}`); await db.execute(sql`DELETE FROM community_posts WHERE id = ${id}`); }
  async toggleLike(postId: string, userId: number) {
    await this.ensure();
    const del = rowsOf(await db.execute(sql`DELETE FROM community_likes WHERE post_id = ${postId} AND user_id = ${userId} RETURNING post_id`));
    if (!del.length) await db.execute(sql`INSERT INTO community_likes (post_id, user_id) VALUES (${postId}, ${userId}) ON CONFLICT DO NOTHING`);
    const c = rowsOf(await db.execute(sql`UPDATE community_posts SET likes = (SELECT count(*) FROM community_likes WHERE post_id = ${postId}) WHERE id = ${postId} RETURNING likes`));
    return { liked: !del.length, likes: Number(c[0]?.likes ?? 0) };
  }
  async likedBy(userId: number, postIds: string[]) {
    await this.ensure(); if (!postIds.length) return new Set<string>();
    const r = rowsOf(await db.execute(sql`SELECT post_id FROM community_likes WHERE user_id = ${userId} AND post_id IN (${list(postIds)})`));
    return new Set(r.map((x) => String(x.post_id)));
  }
  async report(r: Omit<Report, "createdAt" | "open">) {
    await this.ensure();
    const ins = rowsOf(await db.execute(sql`INSERT INTO community_reports (post_id, reporter_id, reason, created_at) VALUES (${r.postId}, ${r.reporterId}, ${r.reason}, ${Date.now()}) ON CONFLICT DO NOTHING RETURNING post_id`));
    const c = rowsOf(await db.execute(sql`UPDATE community_posts SET reports = (SELECT count(*) FROM community_reports WHERE post_id = ${r.postId} AND open) WHERE id = ${r.postId} RETURNING reports`));
    return { count: Number(c[0]?.reports ?? 0), duplicate: !ins.length };
  }
  async openReports() {
    await this.ensure();
    const reps = rowsOf(await db.execute(sql`SELECT * FROM community_reports WHERE open ORDER BY created_at DESC LIMIT 500`)).map((x) => ({ postId: String(x.post_id), reporterId: Number(x.reporter_id), reason: String(x.reason), createdAt: Number(x.created_at), open: true }));
    const ids = [...new Set(reps.map((r) => r.postId))];
    const out: { post: Post; reports: Report[] }[] = [];
    for (const id of ids) { const p = await this.getPost(id); if (p) out.push({ post: p, reports: reps.filter((r) => r.postId === id) }); }
    return out;
  }
  async resolveReports(postId: string) { await this.ensure(); await db.execute(sql`UPDATE community_reports SET open = false WHERE post_id = ${postId}`); await db.execute(sql`UPDATE community_posts SET reports = 0 WHERE id = ${postId}`); }
  async block(a: number, b: number, on: boolean) { await this.ensure(); if (on) await db.execute(sql`INSERT INTO community_blocks (blocker_id, blocked_id) VALUES (${a}, ${b}) ON CONFLICT DO NOTHING`); else await db.execute(sql`DELETE FROM community_blocks WHERE blocker_id = ${a} AND blocked_id = ${b}`); }
  async blockedBy(a: number) { await this.ensure(); return rowsOf(await db.execute(sql`SELECT blocked_id FROM community_blocks WHERE blocker_id = ${a}`)).map((x) => Number(x.blocked_id)); }
  async postCount(userId: number) { await this.ensure(); const r = rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM community_posts WHERE user_id = ${userId} AND status = 'live'`)); return Number(r[0]?.n ?? 0); }
  async detachUser(userId: number) {
    await this.ensure();
    const mine = rowsOf(await db.execute(sql`SELECT id, after_key, before_key FROM community_posts WHERE user_id = ${userId}`));
    const keys = mine.flatMap((x) => [x.after_key, x.before_key].filter(Boolean).map(String));
    for (const x of mine) await this.deletePost(String(x.id));
    await db.execute(sql`DELETE FROM community_likes WHERE user_id = ${userId}`);
    await db.execute(sql`UPDATE community_posts p SET likes = (SELECT count(*) FROM community_likes l WHERE l.post_id = p.id)`);
    await db.execute(sql`DELETE FROM community_reports WHERE reporter_id = ${userId}`);
    await db.execute(sql`DELETE FROM community_blocks WHERE blocker_id = ${userId} OR blocked_id = ${userId}`);
    await db.execute(sql`DELETE FROM community_profiles WHERE user_id = ${userId}`);
    return keys;
  }
  async profilesFor(userIds: number[]) {
    await this.ensure(); if (!userIds.length) return new Map<number, Profile>();
    const r = rowsOf(await db.execute(sql`SELECT * FROM community_profiles WHERE user_id IN (${list(userIds)})`));
    return new Map(r.map((x) => { const p = toProfile(x); return [p.userId, p] as const; }));
  }
}

export const communityStore: CommunityStore = db ? new DbCommunity() : new FileCommunity();
